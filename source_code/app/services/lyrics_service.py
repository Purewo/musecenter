"""Shared lyric normalization and read-only lookup for one authorized song.

Never reads source audio, adapters or private storage. Authorization belongs to
the caller. Uses the existing manual cache and public lyric provider fallback.
"""
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from flask import current_app, has_app_context

from opencc import OpenCC
import syncedlyrics

from app.services import kugou_client
from app.services.kugou_access import owner_id, worker_actor
from app.utils.cache import read_lyrics_file

cc = OpenCC('t2s')
PROVIDERS = ['NetEase', 'LRCLIB']
UNKNOWN_ARTISTS = {'', 'unknown', 'unknown artist', '未知歌手', '群星', 'various artists'}
MAX_SHARE_LYRIC_BYTES = 1024 * 1024
TIMESTAMP = re.compile(r'\[\d{2,}:\d{2}(?:[.:]\d+)?\]')


def clean_lrc(lrc_text):
    """Preserve the main application's existing timestamp/ad filtering."""
    if not lrc_text:
        return ''
    blacklist = ['更多歌词', '搜索公众号', '制作：', 'QQ：', 'www.', 'hifi', '求谱']
    return '\n'.join(
        line.strip() for line in lrc_text.split('\n')
        if line.strip() and re.search(r'\[\d{2}:\d{2}', line)
        and not any(word in line for word in blacklist)
    )


def process_lyrics_result(lrc_content):
    if not lrc_content:
        return None
    return clean_lrc(cc.convert(lrc_content))


def _bounded_text(value):
    if value is None:
        return ''
    if not isinstance(value, str) or len(value.encode('utf-8')) > MAX_SHARE_LYRIC_BYTES:
        raise ValueError('Invalid lyric content')
    return value.strip()


def lyrics_version(song):
    return tuple(str(getattr(song, field, '') or '') for field in
                 ('id', 'source_id', 'file_path', 'file_size', 'title', 'artist', 'duration', 'kugou_hash', 'manual_lyrics_id'))


def read_song_lyrics(song, *, private_provider=False):
    """Bound-song lookup; distinguish absence, plain text and timed LRC.

    Errors propagate to the route's sanitized boundary. Corrupt/unreadable manual
    files are failures; a missing manual file falls back as in the existing API.
    """
    content = ''
    source = None
    if song.manual_lyrics_id:
        if re.fullmatch(r'(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})', song.manual_lyrics_id) is None:
            raise ValueError('Invalid lyric cache identifier')
        content = read_lyrics_file(song.manual_lyrics_id, max_bytes=MAX_SHARE_LYRIC_BYTES) or ''
        # Manual text bypasses online cleanup and retains whitespace/legal lines.
        if not content.strip():
            content = ''
        if content:
            source = 'Manual'

    if not content:
        key = lyrics_version(song)
        duration = int(getattr(song, 'duration', 0) or 0)
        song_hash = str(getattr(song, 'kugou_hash', '') or '')
        scope = _private_scope() if private_provider else None
        inputs = (song.title or '', song.artist or '', duration, song_hash)
        if scope:
            content, source = _coordinator().read(('kugou', scope, key), *inputs, actor=scope[0])
        if not scope or _private_scope() != scope:
            content, source = _coordinator().read(key, *inputs)

    return {
        'status': 'found' if content else 'not_found',
        'trackId': str(song.id),
        'lrcContent': content or None,
        'source': source,
        'format': ('lrc' if TIMESTAMP.search(content) else 'text') if content else 'none',
        'timeUnit': 'seconds',
    }


class LyricsPending(Exception):
    """Lookup still running; retry reuses the same bounded job."""


class LyricsBusy(Exception):
    """All provider slots are occupied; no queued work was admitted."""


def _normalize_provider_lyrics(raw):
    text = _bounded_text((raw or '').lstrip('\ufeff'))
    if not text:
        return ''
    normalized = process_lyrics_result(text) if TIMESTAMP.search(text) else cc.convert(text)
    return _bounded_text(normalized)


def _private_scope():
    actor = owner_id()
    binding = kugou_client.get_kugou_binding() if actor else None
    if binding and binding["enabled"]:
        return actor, binding["baseUrl"], binding["updatedAt"], binding["cookiesFile"]
    return None


def _lookup(title, artist, duration=0, song_hash=''):
    # Immutable strings only: workers never retain ORM/session/request state.
    clean_title = (title or '').strip()
    clean_artist = (artist or '').strip()
    usable_artist = '' if clean_artist.lower() in UNKNOWN_ARTISTS else clean_artist

    if (clean_title or song_hash) and kugou_client.is_kugou_enabled():
        try:
            kw = f'{usable_artist} - {clean_title}' if (usable_artist and clean_title) else clean_title
            kg_raw = kugou_client.fetch_kugou_lyrics(
                song_hash=song_hash,
                keyword=kw,
                duration_sec=duration,
            )
            if kg_raw:
                content = _normalize_provider_lyrics(kg_raw)
                if content:
                    return content, 'KuGou'
        except Exception:
            pass

    if clean_title:
        raw = _bounded_text(syncedlyrics.search(f'{clean_title} {usable_artist}'.strip(), providers=PROVIDERS))
        if not raw and usable_artist:
            raw = _bounded_text(syncedlyrics.search(clean_title, providers=PROVIDERS))
        if raw:
            content = _normalize_provider_lyrics(raw)
            if content:
                return content, 'Aggregated'
    return '', None


def _lookup_in_app(app, title, artist, duration, song_hash, actor):
    if app is None:
        return _lookup(title, artist, duration, song_hash)
    with app.app_context(), worker_actor(actor):
        return _lookup(title, artist, duration, song_hash)


class LyricsCoordinator:
    """Per-app, per-process single flight, four running jobs and no queue.

    Successful results: LRU 32 entries, TTL 15 minutes (at most 32 MiB text).
    Absence and exceptions are never cached. A stuck upstream keeps its slot
    until it actually exits, including after HTTP timeout/disconnect.
    """
    def __init__(self, capacity=4, wait_seconds=8, ttl=900):
        self.capacity, self.wait_seconds, self.ttl = capacity, wait_seconds, ttl
        self.pool = ThreadPoolExecutor(max_workers=capacity, thread_name_prefix='lyric-source')
        self.lock = threading.RLock()
        self.jobs, self.cache = {}, OrderedDict()

    def read(self, key, title, artist, duration=0, song_hash='', *, actor=None):
        with self.lock:
            cached = self.cache.get(key)
            if cached and cached[0] > time.monotonic():
                self.cache.move_to_end(key)
                return cached[1]
            self.cache.pop(key, None)
            future = self.jobs.get(key)
            if future is None:
                if len(self.jobs) >= self.capacity:
                    raise LyricsBusy()
                app = current_app._get_current_object() if has_app_context() else None
                future = self.pool.submit(_lookup_in_app, app, title, artist, duration, song_hash, actor)
                self.jobs[key] = future
                future.add_done_callback(lambda job: self._done(key, job))
        try:
            return future.result(timeout=self.wait_seconds)
        except TimeoutError:
            raise LyricsPending() from None

    def _done(self, key, job):
        with self.lock:
            try:
                result = job.result()
                if result[0]:
                    self.cache[key] = (time.monotonic() + self.ttl, result)
                    while len(self.cache) > 32:
                        self.cache.popitem(last=False)
            except Exception:
                pass
            finally:
                self.jobs.pop(key, None)


_initialization_lock = threading.Lock()


def _coordinator():
    with _initialization_lock:
        if 'lyrics_coordinator' not in current_app.extensions:
            current_app.extensions['lyrics_coordinator'] = LyricsCoordinator()
        return current_app.extensions['lyrics_coordinator']

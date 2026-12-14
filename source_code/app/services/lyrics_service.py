"""Shared lyric normalization and read-only lookup for one authorized song.

Never reads source audio, adapters or private storage. Authorization belongs to
the caller. Uses the existing manual cache and public lyric provider fallback.
"""
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from flask import current_app

from opencc import OpenCC
import syncedlyrics

from app.utils.cache import read_lyrics_file

cc = OpenCC('t2s')
PROVIDERS = ['NetEase', 'Musixmatch', 'LRCLIB']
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
                 ('id', 'source_id', 'file_path', 'file_size', 'title', 'artist', 'manual_lyrics_id'))


def read_song_lyrics(song):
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
        result = _coordinator().read(key, song.title or '', song.artist or '')
        content, source = result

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


def _lookup(title, artist):
    # Immutable strings only: workers never retain ORM/session/request state.
    content, source = '', None
    # No recipient query/title/artist is accepted by the scoped route.
    if title.strip():
        raw = _bounded_text(syncedlyrics.search(f'{title} {artist}', providers=PROVIDERS))
        if not raw:
            raw = _bounded_text(syncedlyrics.search(title, providers=PROVIDERS))
        if raw:
            # Reuse existing normalization for timed provider results;
            # keep plain lyrics readable instead of discarding them.
            content = process_lyrics_result(raw) if TIMESTAMP.search(raw) else cc.convert(raw)
            content = _bounded_text(content)
            if content:
                source = 'Aggregated'

    return content, source


class LyricsCoordinator:
    """Per-app, per-process single flight, four running jobs and no queue.

    Successful results: LRU 32 entries, TTL 15 minutes (at most 32 MiB text).
    Absence and exceptions are never cached. A stuck upstream keeps its slot
    until it actually exits, including after HTTP timeout/disconnect.
    """
    def __init__(self, capacity=4, wait_seconds=6, ttl=900):
        self.capacity, self.wait_seconds, self.ttl = capacity, wait_seconds, ttl
        self.pool = ThreadPoolExecutor(max_workers=capacity, thread_name_prefix='lyric-source')
        self.lock = threading.RLock()
        self.jobs, self.cache = {}, OrderedDict()

    def read(self, key, title, artist):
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
                future = self.pool.submit(_lookup, title, artist)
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

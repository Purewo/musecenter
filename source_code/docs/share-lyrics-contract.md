# Share lyrics API — share-lyrics-1.0.0

Backend candidate only. No live deployment, browser acceptance or private-source
I/O is performed by this step. The downstream integration step owns release.

## Request and authorization

`GET /api/shares/{shareToken}/lyrics[?songId={boundSongId}]`

No login header is needed. Use the **share** token returned by the existing
authenticated `POST /api/shares` (`{"songId":"1"}`), never a login JWT.
`songId` is an optional consistency assertion, not a selector. Unknown query
arguments and duplicate `songId` are rejected. No title, artist, path, source,
provider or URL override is allowed. There is no arbitrary-library lookup.

The route calls the same `resolve_song_share` used by metadata/media before
lookup and again after lookup, including failure. It checks signature, stored
grant, song binding, creator availability, source availability and expiry.
`expiresAt = createdAt + 86400` (integer server epoch **seconds**); validity is
`createdAt <= now < expiresAt`. Reads never create grants or extend their time.
Expiry/revocation during a slow lookup overrides its lyric success/error.
Existing share-info JSON and media/Range behavior are unchanged.

## Successful JSON

Success requires HTTP **200 AND code 20000**. Existing envelope is preserved:

```json
{"code":20000,"message":"success","data":{"status":"found","trackId":"1","lrcContent":"[00:00.00] 起点\n[00:05.20] 第二行","source":"Manual","format":"lrc","timeUnit":"seconds"}}
```

- `trackId`: decimal string of the grant's song, also when no lyrics exist.
- `status`: `found` or `not_found`.
- `lrcContent`: UTF-8 text or null. `format`: `lrc`, `text` or `none`.
- `source`: `Manual`, `Aggregated` or null.
- `timeUnit`: `seconds` describes parsed lyric positions, not epoch time. A
  timestamp `[00:05.20]` means 5.2 seconds; raw LRC is not an array or milliseconds.
- Manual LRC preserves timestamps/multiple tags/metadata and words, with leading
  and trailing whitespace removed and CRLF/CR normalized to LF. Existing public
  provider normalization converts Traditional Chinese to Simplified and filters
  timestamped advertising lines. Plain provider text is retained and converted.
- `text` has no synchronized timing: show its actual words without fabricated
  timestamps. Feed `lrc` into the existing shared parser/sync logic and current
  media time, including seeks. Render text as text, never injected HTML.

No lyrics is a normal HTTP200 response, not a failure:

```json
{"code":20000,"message":"success","data":{"status":"not_found","trackId":"1","lrcContent":null,"source":null,"format":"none","timeUnit":"seconds"}}
```

Plain text example:

```json
{"code":20000,"message":"success","data":{"status":"found","trackId":"1","lrcContent":"没有时间戳\n真实歌词文字","source":"Manual","format":"text","timeUnit":"seconds"}}
```

## Read sources and bounds

First read this song's existing `manual_lyrics_id` via the managed manual-lyrics
cache. Only 32/64-digit hex cache IDs are accepted; no path/URL is accepted.
Missing/empty cached text falls back to the existing `syncedlyrics` providers
NetEase, Musixmatch and LRCLIB using this bound song's server title/artist, then
title if no result. Empty song title skips provider lookup. No source adapter,
audio download, scanning or embedded-tag extraction is invoked. No static/demo
lyrics are returned. Provider matching retains the main application's existing
metadata-search semantics; no independent audio-fingerprint accuracy is claimed.

Manual and provider text is bounded to 1,048,576 UTF-8 bytes before processing.
Manual read is bounded on disk. Invalid encoding/type, excessive content,
unreadable cache or provider exception is HTTP502, not fabricated `not_found`.
This byte limit describes lyric content, not escaped JSON wire size. Existing
non-share API signatures remain compatible; the cache reader's optional limit
defaults to its old behavior. No dependencies, schema/migrations, persisted
rows, signing algorithm or media implementation are changed.

## Errors and cache

Every JSON error has `data:null` and a non-success business code:

| HTTP | code | Meaning |
|---|---|---|
| 400 | 40000 | Bad/duplicate/unknown parameters or invalid songId |
| 403 | 41003 | Forged/tampered token, mismatched song or replaced binding |
| 404 | 40400 | Signed but unknown share |
| 404 | 40401 | Song deleted/unavailable |
| 410 | 41000 | Expired share or inactive/missing creator |
| 503 | 50300 | Source unavailable/unsupported |
| 502 | 50201 | Lyric read/provider failed; `message:"歌词暂不可用"` |
| 500 | 50000 | Unexpected server/database failure; `message:"分享暂不可用"` |

Lyrics do not expose manual cache IDs, private source locations/configuration,
login tokens, exception details or storage credentials. Responses have
`Cache-Control:no-store`, `Referrer-Policy:no-referrer`, and
`X-Content-Type-Options:nosniff`. Do not cache a successful lyric response beyond
grant expiry. Clear lyric state and ignore stale responses on token/song changes.
The share-info endpoint does not gain a `lyricsUrl` field: derive this endpoint
from the same token and existing project deployment-prefix-aware API builder.
Do not call `/api/lyrics/fetch` or `/api/lyrics/search` as an anonymous fallback.

Request lyrics independently of playback. A lyric failure must leave the valid
stream/play button usable. On share expiry, the existing server authorization
also rejects info/stream; reopening/refetching never renews it. Preserve retry,
manual play after autoplay restrictions, Range and existing share-link creation.

## Reproduction and acceptance boundary

Run `python -m pytest tests/test_share_lyrics.py -q` and
`python scripts/check_share_lyrics.py` in the product-managed project Python
environment. The latter writes `share-lyrics-evidence.json`, capturing real
in-process WSGI HTTP statuses, headers, serialized JSON and wire SHA256 for 19
exchanges. It uses temporary SQLite, synthetic lyric cache/WAV, fixed clock,
mock providers and forbidden outbound sockets. It proves Range206 after a
lyric502 and consistent info/lyrics/media expiry. It is not a TCP/proxy/live
service or browser check. External provider availability is not tested.

The handoff JSON contains exact candidate/base commits, a recoverable embedded
delta Git bundle, contract and actual evidence. Downstream consumers must check
the version/commit and bundle hash, integrate within their own assigned copy,
then run their non-browser client/build/cross-layer checks. No preview URL or
deployment claim is made here. 已交付，待用户浏览器验收。

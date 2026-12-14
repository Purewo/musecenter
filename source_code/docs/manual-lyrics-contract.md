# Manual song lyrics contract v1

## Write and delete (existing routes)

Administrator Bearer JWT required. POST /api/library/songs/{id}/lyrics accepts either application/json {"lrcContent":"[00:01.00]line\nplain line"} or multipart/form-data with file field `lyrics`, filename ending .lrc or .txt (case insensitive). No other fields are needed. The same route with DELETE removes the manual association. No audio, storage source or song identity is modified.

Both paths allow at most 512000 UTF-8 bytes inclusive. File reads stop at limit+1; multipart envelope is not included. Files must decode strictly as UTF-8 (UTF-8 BOM accepted and removed; raw file limit includes BOM). JSON must be an object containing a string. Empty/whitespace-only text, NUL, unpaired Unicode surrogates, non-UTF-8 and wrong extensions are rejected. Non-timed text is supported. Manual content bypasses online cleanup, script conversion and ad-line filtering; leading/trailing whitespace is retained. Existing universal newline read normalization converts CRLF/CR to LF.

POST success HTTP 200: {"code":20000,"message":"success","data":{"lyricsSource":"manual","lyricsId":"<32 hex content MD5>"}}. Success requires completed file write and committed song association. The ID may change on replacement; the song ID stays stable. History is best effort after the data commit: history failure does not undo a successful save.

DELETE success HTTP 200: {"code":20000,"message":"success","data":{"removedManualLyrics":true,"lyricsSource":"none"}}. Repeated delete succeeds with removedManualLyrics=false. It removes the association, not potentially shared content files; subsequent fetch may search online.

Errors use {"code":number,"message":string,"data":null}. Validation: HTTP 400/code 40001, with descriptive message (type, empty, extension, UTF-8, NUL or max 500 KiB UTF-8). Unknown song: 404/40002. Missing/invalid/expired authentication: 401/41001; authenticated non-admin: 403/41003. Storage or DB save/delete failure: 500/50000, sanitized message `Lyrics could not be saved` or `Lyrics could not be removed`. Failed validation/write/commit preserves the previous association and readable lyrics. No error includes filesystem or DB details.

## Read (existing route)

GET /api/lyrics/fetch?trackId={id} (track_id alias retained) uses the current song's manual_lyrics_id first, before provider/cache lookup. The route retains existing public read semantics; writes remain admin only. Response Cache-Control: no-store.

HTTP 200: {"code":20000,"message":"success","data":{"status":"found","trackId":"123","lrcContent":"[00:01.00]line","source":"Manual","format":"lrc","timeUnit":"seconds","trackName":"Song","artist":"Artist"}}. Untimed content has format=text; the client must display it statically without fabricated timestamps. Absence: status=not_found, lrcContent/source=null, format=none. No online operation is required when a readable nonempty manual file exists. Missing old manual files retain the existing online fallback. Corrupt/unreadable files fail through the existing sanitized read boundary.

Missing trackId: 400/50000; unknown track: 404/50000 (legacy fetch codes retained). Song version changes while reading: 409/40901, retry with current ID. Pending provider: 504/50401; capacity exhausted: 503/50301; both Retry-After: 1. Read failures: 502/50201. The existing version recheck includes manual_lyrics_id, preventing an in-flight old provider response from silently superseding a new manual association at the server. Frontend must also guard responses by song/session and invalidate its own lyricsCache after a successful mutation.

## Persistence, compatibility and rollback

Existing MediaFile.manual_lyrics_id and lyrics_source columns are reused; no migration, new API or parallel lyric library. UTF-8 content is written as CACHE_DIR/lyrics/manual/{MD5}.lrc, including plain text. CACHE_DIR uses the existing config/environment/default; it must persist together with the existing database across restarts. Same-directory temporary file, flush/fsync and atomic replacement prevent partial visible files. Database association is committed after file persistence. A failed DB commit can leave an unreferenced complete content file; it cannot report success or remove the prior content. Replaced/deleted content files are intentionally retained since identical content may be shared by songs; no destructive garbage collection is included. Online lyrics are process cached separately and never write a manual association. Existing manual files up to the legacy 1 MiB read bound remain readable, while new writes enforce 500 KiB.

Rollback the code commit without DB migration; preserve DB and CACHE_DIR. Files use the same MD5 IDs/layout as the baseline. Do not delete cache/manual data when deploying or rolling back. No private storage or live data was used for checks.

## Frontend handover

Reuse uploadSongLyrics and existing fetch/parseLrc. Await code=20000, then invalidate only that song's client cache and refresh its lyrics without resetting audio, progress or queue. On errors keep the dialog input and previous lyrics. Confirm replacement in UI before submitting. Bind target song ID at open/save; guard late responses by song and auth session. Use format=text for the unsynchronized text hint. Desktop/mobile UI, concurrency guards, concentrated integration checks/build and controlled publication belong to downstream roles.

User manual acceptance after integration: admin uploads LRC and pastes plain text on desktop/mobile; checks replacement confirmation, immediate refresh without audio interruption, timed seek behavior, static text hint, failed save retry, reload/re-entry, and absence of writable controls for ordinary users. Browser acceptance remains unperformed by this backend role.

# share-cover-1.0.0

Backend candidate only. No preview restart/release/live-data access was performed.
The supplied screenshot was inspected: song/sharer text is visible, the circular
record center is empty and lyrics show loading. That static image does not prove
a failed URL, network delay, image decode failure or any particular root cause.

## Confirmed mechanisms and changes

1. Legacy image lookup walked the entire cover tree on every lookup. Probe the
   existing embedded/manual/remote/folder songs and root scopes first, retain
   recursive compatibility for other historical layouts, and retain at most512
   positive `(cache root, image hash) -> path` entries. Recheck file existence on
   every hit; no negative or image-byte cache. No authorization is cached.
2. Share metadata previously materialized SongCoverAsset.data just to decide
   whether a URL exists. Use an indexed ID/legacy-ID existence projection; image
   bytes are read only on the authorized image request.
3. preview:asgi_app used default asgiref WsgiToAsgi, which serializes sync WSGI
   responses, including slow providers/stream iterators. ShareArtworkASGI routes
   only GET/HEAD share detail, cover and avatar through a separate executor with
   max4 workers and4 active ASGI slots. Other methods/routes keep the existing
   adapter; audio/Range/recovery logic is not rewritten. Reuse the exact original
   asgiref3.8.1 synchronous request/response implementation. Additional artwork
   requests await slots; this does not guarantee latency under lane saturation.
4. Image responses recheck the existing persisted grant after resolving/opening
   the image, remove Last-Modified, and disable conditional/ETag responses so an
   old If-Modified-Since cannot preserve stale bytes after a replacement.

## API and authorization

- Authenticated `POST /api/shares` and anonymous `GET /api/shares/{token}` retain
  their JSON shape: HTTP200/code20000 with data.song.coverUrl string or null.
  This is a relative API URL; use the existing deployment-prefix-aware builder.
  No login token, storage URL/path/configuration or credentials are returned.
- Anonymous `GET|HEAD /api/shares/{token}/cover` returns existing DB image bytes
  or managed local cached image. PNG/JPEG MIME is preserved; DB asset MIME may
  also reflect other already-supported validated formats. No audio/source read,
  extraction, scan, upstream fetch, transformation or placeholder is attempted.
- Optional single `songId` is now accepted as a consistency assertion; mismatched
  song returns403/code41003. Other arguments, duplicate or invalid songId return
  400/code40000. Do not append arbitrary cache-busting query parameters.
- Successful GET is HTTP200 image bytes; HEAD is HTTP200 with no body. No JSON
  wrapper for images. Cache-Control:no-store, Referrer-Policy:no-referrer,
  X-Content-Type-Options:nosniff. No ETag/Last-Modified or image304 bypass.
- Missing image:404/code40400/data null. Invalid signature/binding/mismatched
  song:403/41003. Signed absent/deleted share:404/40400. Expired or unavailable
  creator:410/41000. Missing song:404/40401. Source unavailable:503/50300.
  Unexpected server/image I/O failure:500/50000 with sanitized error. Existing
  avatar endpoint still rejects query arguments. JSON errors use the existing
  `{code,message,data:null}` envelope and real non-success HTTP status.
- Same resolve_song_share checks as media/info before access and after image
  resolution. Fixed expiresAt=createdAt+86400 server epoch seconds, valid strictly
  before expiry. Opening/refreshing never renews. Deleting the persisted grant,
  disabling creator, changing source/song binding or expiry also rejects warm
  cache requests and HEAD. Cache entries locate files only; they grant no access.

## Updating and client handoff

URL identity remains stable for a grant. Each fresh request reads current
effective artwork; replacing/clearing artwork updates subsequent responses and
detail.coverUrl, with no stale image-byte or negative cache. If a missing image
appears at the same hash, a new request sees it immediately. A removed cached
file is checked again and can yield404. This is request-based freshness, not a
push notification or a guarantee of consistency during concurrent replacement.

Core should start an independent image request immediately when valid detail is
available (or when its validated scoped target is known); do not await lyrics,
media preparation, playback or an animation. Preserve auth denial/expiry state.
Distinguish null/404, loading, decode/onerror and transport failure. Retry via a
fresh authorized fetch (cache:no-store); clear stale state on token/song changes.
Do not append unsupported query flags. If using object URLs, bound/revoke them,
drop them on replacement, route change and expiry; never let a retained blob
bypass server authorization or outlive its grant. No private-library fallback.
Client decode/display timing and any existing failed-src state are unmeasured
here and belong to core's non-browser fixtures plus user browser acceptance.

## Measurement and limits

tests/share-cover-timing.json records three before/after lookup samples (one
empty application location cache and two warm) and actual production WSGI detail
and image timings. The fixture injects1ms per directory over40 synthetic dirs;
this models a slow directory walk. Cold means application cache only, not OS,
disk, browser or external network coldness. It is not a production latency SLA.

tests/share-cover-asgi-{lyrics,stream}.json compares actual asgiref adapters using
controlled100ms blocking tasks and synthetic WSGI data. cover_response_ms is
measured at response completion; elapsed_ms includes the entire hold scenario.
The old adapter completes only after release; the new lane completes while the
task remains held. Separate tests cover actual Flask image+expiry through the
new adapter, max4 concurrency, DB projection, valid bytes, replacements,
missing/appearing/deleted images, authorization and512-entry eviction.
No live proxy, browser, external provider, real storage or production screenshot
cause was measured. Rendering layers/animation restoration belong to experience.

No dependencies/models/migrations changed. Runtime preview.py wiring must be
included by integration; changing only route code will not fix adapter queuing.
The candidate retains prior artist-search candidate1545216 as parent. The bundle
contains both commits above shared main02c3bf6; consumers must check versions and
integrate actual deltas, preserving parallel work. 已交付，待用户浏览器验收。

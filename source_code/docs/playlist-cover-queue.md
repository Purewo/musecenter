# Ordinary playlist cover scheduling candidate

Task: fbd1358e-6f90-4079-83af-6029ff04537e, backend_business.
Base: a6e2599da091095a5da0c5ae1d3f65066878c6c1 (main fetched and re-read).
Candidate only; no shared publication, preview start/restart or runtime-data edit.

## Scope and evidence

The admitted preview profile loads `preview:asgi_app`, which already constructs
`ShareArtworkASGI(app)`. Previously only share detail/cover/avatar GET/HEAD used
its four-worker lane. Ordinary `/api/library/covers/<id>` went through default
asgiref 3.8.1 `WsgiToAsgi`, whose thread-sensitive executor runs the complete WSGI
response iteration on one worker. A blocked media iteration therefore queues an
ordinary image before its Flask route executes. This mechanism was reproduced
with actual uvicorn/h11 HTTP, an isolated file SQLite database, generated PNG/WAV
and a test-owned HTTP source that sends 65536 audio bytes and then waits on an
event. It is not evidence that every live modal spinner has this unique cause.

`tests/playlist-cover-queue-http.json` contains the measured response status,
elapsed milliseconds, selected real headers and body SHA256 for each case.
The baseline subclass changes only ordinary-cover dispatch back to the former
standard lane, keeping the independent share lane as the control. The baseline
normal image succeeds; while audio is held the image times out at a 300 ms client
read deadline (no status/body), while the actual share image still succeeds.
With the candidate, DB and file PNGs, missing404, 304, HEAD and image Range206
complete under the declared 1000 ms deadline while the same audio remains held.
After release all 160044 WAV bytes are verified unchanged. The source responses
are closed, both fixture listeners stop, and the SQLite engine is disposed.

The test defines cold as a cleared application path-location cache, not an OS
disk-cache flush. Warm is a repeat of the same address. No external-network or
one-second universal latency promise follows from these local measurements.

## Minimal runtime change

Only `app/utils/share_artwork_asgi.py` changes runtime behavior:

* Ordinary cover GET/HEAD (including the existing optional trailing slash) use
  a separate four-worker `library-cover` executor and a four-slot semaphore.
* Existing share detail/cover/avatar GET/HEAD retain their own four-worker lane.
  Saturating ordinary covers does not consume share artwork capacity.
* Every other route/method, including media, lyrics, mutations, health and search,
  retains the existing standard adapter. This is deliberately not a fabricated
  independent health check or a general WSGI concurrency migration.
* Both artwork lanes still invoke Flask's full application, hooks and route.
  They reuse asgiref's original synchronous WSGI implementation for environ,
  iteration and Content-Length. No media transfer code is copied or rewritten.
* The returned WSGI iterable is explicitly closed in `finally` on its worker,
  on completion, Content-Length truncation, iteration failure or send failure.
  Each response has a new adapter instance, preserving request context isolation.
* Admitted tasks are shielded and strongly retained until cleanup ends. Cancelling
  their ASGI caller does not free the slot while its synchronous worker still
  holds resources, preventing repeated cancellations from growing the executor
  submission queue. A queued caller cancelled before admission starts no worker.

There are at most four running/submitted artwork jobs per lane for the one
production adapter instance, eight across artwork lanes. The two process-owned
executors reuse threads and are shut down by Python's executor exit handling;
they are not created per image. Waiting ASGI callers are not a bounded admission
queue and have no new timeout/503 behavior. Four slow DB/file operations can still
saturate their own lane; the measured deadline applies to the isolated media
interference case, not arbitrary load, locked DB, slow disks or hung image work.
Cancellation does not force-abort synchronous I/O. No new threads are allocated
per queued request. Multi-process deployments multiply the per-process capacity.

No changes to `preview.py`, `app/api/library.py`, media modules, migrations,
dependencies, public URLs, ports or proxy configuration are necessary.

## Unchanged HTTP contract

`GET|HEAD /api/library/covers/<cover_id>` still calls `library.get_cover_image`.
It first reads `SongCoverAsset` bytes, then the existing cached-file resolver.
Existing ordinary covers are public reads (no require_auth decorator); the full
identity hook still processes supplied JWTs. This change adds no authentication
bypass or new data scope. Playlist editing/upload permission rules remain intact.

* Found: 200 image bytes; Content-Type and exact Content-Length retained.
* Cache-Control max-age=2592000 and existing ETag remain; If-None-Match yields 304
  with no body. HEAD retains representation length and no body.
* Existing `Range: bytes=0-7` produces 206, 8 bytes, and correct Content-Range.
* Missing: 404 literal `Cover not found` (not a JSON success envelope).
* Replacement remains content-addressed: fetch the new returned cover URL.
  Old content IDs retain old bytes; this candidate adds no bytes/auth cache.
  Deleting a cached file gives 404 on the next read, with no open handle retained.

Share URLs/authorization/cache behavior are unchanged: valid bound cover200,
wrong-song/forged403, exact expiry410, and `Cache-Control: no-store`. The same
grant and persisted server expiry apply. Existing regression tests also cover
deleted grants, binding changes, inactive creators and late expiry checks.
No token, source URL, private path or credential is added to image responses.

## Checks and test isolation

The new test file covers the real HTTP case plus worker close-on-error, original
Content-Length truncation, cancellation, four-worker cap, independent share lane,
slot recovery and route/method exclusions. Existing backend tests cover playlist
save/cancel/upload/member/owner checks, sharing, media Range/failure, metadata,
search ranking and artist matching. `pytest.ini` continues to exclude the old
provider-network lyric conversion script. No browser suite runs.

The initial HTTP fixture sometimes reused a connection after receiving its final
Content-Length byte but before the previous ASGI application returned. A trace
showed the next media ASGI scope entered without reaching the storage adapter.
The fixture now waits for the preceding request's observed ASGI completion before
connection reuse; no fixed delay, production header or port change was used.
This setup correction is not a claimed live transport diagnosis or fix.

The first full regression run had 569 passes and one setup database-lock error:
the pre-existing permission matrix started an asynchronous scanner, racing its
next in-memory database reset. `tests/test_require_auth.py` now submits an invalid
single-file scan payload with no source ID. The real role guard must still reject
anonymous/ordinary users; admin reaches parameter validation without creating a
scan worker. This changes only test isolation. Dedicated scanner tests retain
their existing controlled fixtures.

Final counts and timings are recorded in the handoff from JUnit XML and HTTP JSON.
Source compilation is performed without importing preview.py (which would open
its runtime database). Dirty prior evidence and the pre-existing private-copy DB
are excluded from the candidate commit.

## Integration and startup

Consume the exact candidate commit/bundle in the handoff on the stated base;
merge the parallel desktop candidate without reverting either scope. The existing
profile continues to load `preview:asgi_app` with the registered Python environment
and asgiref3.8.1. Serving only `preview:app` through a different WSGI wrapper would
bypass this change. No new launch command or environment variable is required.

Integration owns the controlled publication, five-hour preview, actual selected
ports/proxy, same-version health and frontend-entry API checks. Ordinary health
and search still share the standard executor, so a later real timeout must be
reported honestly rather than inferred healthy from a share403 or homepage200.
This backend candidate is not published or deployed and provides no new live URL
or preview expiry. Runtime accounts, configuration, uploads and private media are
not read or modified by the checks.

Manual acceptance after integration: while playing, open an existing covered
playlist's editor on desktop/mobile; verify its saved image appears and loading
ends; try upload/select, save, reopen/refresh, and cancel; verify detail/list agree
and missing/error/retry behavior. Confirm existing sharing/lyrics/vinyl playback
remains usable. 已交付，待用户浏览器验收。

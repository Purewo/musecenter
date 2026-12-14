# Refresh concurrency backend candidate

Base: `7d8e8c9bc802409ed90dfc1e39a9602a2d36ae09` (main fetched for this task).
Task: `59604acf-b279-4b23-860a-d6ea737743ad`. Backend candidate only, not deployed.

## Actual entry and change

The existing admitted profile loads `preview:asgi_app`, constructed with
`ShareArtworkASGI(app)`. No preview import is used in tests, because that imports
the runtime database. No startup/profile/port/dependency/model change is needed.
Only the adapter changes runtime behavior. Flask business and media functions,
full cache support, source adapters, original routes, authentication and database
policies are retained. The prior default WsgiToAsgi thread-sensitive executor
serialized complete WSGI iteration, so one held stream blocked subsequent real
business requests. No fake health endpoint is added.

All HTTP requests now pass through the real Flask application on one of five
independent bounded pools. Classification uses path, not song IDs or query text:

| Lane | Methods/path | Workers | Pending queue | Response budget |
|---|---|---:|---:|---:|
| business | all remaining paths/methods | 8 | 0 | 30 seconds |
| media | GET/HEAD `/api/player/stream`, `/api/shares/{token}/stream` | 4 | 0 | 21600 seconds |
| lyrics | GET/HEAD `/api/lyrics/fetch`, `/api/lyrics/search`, `/api/shares/{token}/lyrics` | 4 | 0 | 30 seconds |
| share | GET/HEAD share detail, cover, avatar | 4 | 0 | 30 seconds |
| cover | GET/HEAD `/api/library/covers/{id}` | 4 | 0 | 30 seconds |

Optional trailing slash follows the existing routes. `mode`, `complete=1`, Range,
HEAD and ordinary/shared media are handled by their existing business functions;
the complete-cache URL is not removed. Normal playback GET/HEAD belongs to the
same media lane as complete transfers; capacity is four concurrent media requests
per adapter, not four per URL. Long lyrics do not consume artwork/business slots.

For the single production adapter this caps WSGI workers at 24, with no executor
backlog: admission checks/reservations happen atomically on its ASGI event loop.
Excess requests immediately get HTTP503, JSON
`{"code":50300,"message":"Server busy; retry later","data":null}`,
`Retry-After: 1`, `Cache-Control: no-store`, exact Content-Length. HEAD suppresses
the body while retaining representation length. No client retry storm is created
by the backend. Normal six-request refresh rounds fit within business capacity.
The pools are process-owned for the adapter lifetime, lazily create workers and
use Python executor exit cleanup. Multiple adapters/processes multiply capacity.

Input reception has a ten-second idle wait per body message; the lane response
budget also includes input, worker execution and response sends. If the budget
expires before headers, HTTP504 returns
`{"code":50400,"message":"Request timed out","data":null}` and no-store.
After headers, expiry aborts the ASGI request rather than emitting a successful
partial EOF. Media has a six-hour response budget to allow legitimate long
transfers, independently of shorter existing source connection/read timeouts.

Python cannot safely kill arbitrary synchronous I/O. A timed-out or disconnected
request marks a thread-safe stop flag and stops further delivery. Its shielded,
strongly retained task keeps its capacity reservation until actual worker return
and iterable cleanup. A permanently stuck provider can therefore exhaust its own
lane until it returns; it cannot grow threads, queue work or occupy business/
artwork capacity. The response budget bounds client waiting, not forced thread
termination. This is an explicit limit, not a claim of hard OS isolation.

## Context, disconnect and close semantics

Each request uses its own WsgiToAsgiInstance. The existing asgiref3.8.1 synchronous
implementation constructs WSGI environ, calls Flask and handles Content-Length.
The adapter wraps iteration only to check disconnect, with a `finally` closing
the original response on the same worker, including truncation and exceptions.
No media byte copying, retry or padding implementation is added. A disconnect
monitor consumes ASGI disconnect only after the request body has been received,
avoiding concurrent reads from receive. Outer cancellation signals disconnect
without cancelling the underlying synchronous task or releasing its slot early.

Flask's hooks, ContextVars and scoped SQLAlchemy request sessions remain in place.
Real concurrent file-SQLite reads are checked with SQL execution observations and
two-account user/playlist assertions. This does not guarantee zero SQLite write
contention; existing write transactions, busy limits and error semantics remain.
No shared ORM session or new database connection is passed between requests.

## Reproduction and evidence

`tests/test_refresh_isolation.py` uses real requests -> uvicorn/h11 -> current
adapter -> actual Flask routes -> isolated file SQLite. Test-owned loopback ports
24687/24688 serve only generated WAV and a controlled lyric HTTP provider. No
private sources, browsers, scans, downloads of real songs or preview data.

The negative control serves the same Flask app with default WsgiToAsgi. While a
synthetic stream is held, `/api/home/new` times out at a 300ms client read limit,
without an HTTP status/body. The candidate simultaneously holds ordinary audio,
ordinary complete=1 cache, shared audio and four ordinary/shared lyric requests.
Three rounds at approximately 0, 5.1 and 10.2 seconds each request home/new,
library/songs, playlists, auth/me, health and search/suggest concurrently. All
long jobs must still be unfinished in each round; all business requests must be
200/code20000 with expected real fixture data in under 2000ms. SQL SELECT counts,
body digests, per-request elapsed times and actual round times are written to
`tests/refresh-concurrency-http.json`, copied verbatim into the handoff.

The test also verifies lyrics503, media503 after the fourth admitted transfer,
business/share metadata/cover responses while both long lanes are saturated,
original WAV byte equality on completion, Range200/206/416, ordinary/share HEAD
lengths, three disconnect/reconnect cycles, correct second-account login data,
share exact-expiry410 and deleted-grant404, all task/slot recovery and upstream
resource closure by distinct resource ID (close may be called idempotently more
than once). A separate deadline test holds all eight business workers, verifies
504 without freeing them, 503 for overflow, and release only after actual work
ends. Existing lifecycle tests retain close-on-send/iteration-error, truncation
and cancellation checks, updated for immediate overload instead of queued work.

The full backend suite passed 572 tests; enhanced HTTP assertions passed in a
separate final two-test run. Python compilation passed without importing preview.
Existing pytest.ini excludes the old live-provider conversion script. Test scripts
were inspected and do not launch browser suites. The first fixture run used an
incorrect auth response nesting and an old negative-control subclass that no
longer routed media to the former executor; these fixture errors were corrected
to the actual contract and explicit former dispatch before successful checks.
Old generated evidence and the already-dirty private-copy DB are not included.

## Delivery boundary

The handoff embeds a verified Git delta bundle on the stated shared base, with
candidate commit/ref, SHA256 and recovery steps. Integration must consume this
candidate and current shared changes, preserve all existing frontend/lyrics/
artwork functionality and run controlled publication and actual same-version
health/proxy checks. This step does not publish, restart, stop existing playback
or provide an unstarted preview address/expiry. No claim is made that old live
200/206 logs prove this round or that this is every historical timeout's cause.

After integration, manually check refresh/re-enter/multiple tabs while playing
and caching, lyrics, Range seeking, login/account separation, playlists and
ordinary/share covers. 已交付，待用户浏览器验收。

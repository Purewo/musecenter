# Share response contract 1.0.0

Verified against base `7393e7f81ef994d577d7d378b7e9b43259b584d8`.
Run `python scripts/check_share_response.py` in the controlled Python environment
with local configuration ignored and health monitor disabled. It uses real Flask
WSGI requests in process, without TCP listener, browser or live preview requests.
Generated WAV/PNG, temporary SQLite, synthetic account/key only.

## Wire contract

- POST `/api/shares` needs the existing active account JWT. JSON is exactly
  `{"songId":"1"}` (server accepts positive string/integer IDs, not bool).
- GET `/api/shares/{token}` is anonymous. Optional `?songId=1` asserts the bound
  song; it never selects another song. Both return JSON envelopes with numeric
  `code`, string `message`, and `data`. Success is HTTP 200 **and** `code=20000`.
  Do not treat HTTP status alone, HTML, missing data, or `code=200` as success.
- Successful `data` contains `shareId` (32 lowercase hex), `createdAt` and
  `expiresAt` (integer Unix **seconds**, exact difference 86400),
  `sharer:{nickname:string|null,avatarUrl:string|null}`,
  `song:{id:string,title:string,artist:string,duration:number,coverUrl:string|null}`.
  Duration is seconds, may be zero. Null artwork is valid, not a loading/error
  state. Nickname belongs to the authenticated server-side creator, never the
  recipient or a client-supplied field. No login token/source config is returned.
- Only POST additionally returns `shareToken:string` and
  `pagePath:"share/"+shareToken`, **without a leading slash**. GET does not return
  those fields. There is no `streamUrl`, full site URL or login token field.
- Build the full page URL using the existing configured public site base or
  actual access origin/application base. Preserve protocol, host, port and base
  path; do not invent a host or use a backend stream URL as the share page URL.
- Playback URL: resolve `/api/shares/{token}/stream?songId={boundSongId}` via the
  actual configured API base/proxy. GET/HEAD are anonymous; Range is supported.
  Successful media is binary (200/206), **not** a JSON success envelope.
  HEAD success has empty body. Never parse audio/HEAD as detail JSON.
- Available cover/local avatar paths are `/api/shares/{token}/cover` and
  `/api/shares/{token}/avatar`. A configured vetted HTTPS avatar may be absolute.
  Missing optional images are null in detail; requesting an absent scoped image
  returns 404/40400. Do not fail the whole page for an absent optional image.
- Responses use no-store. All detail/asset/media accesses use the same grant
  validator; each checks fixed expiration, signature, bound song and availability.
  Reads/refresh/HEAD/Range do not create shares or renew expiration. Repeated POST
  intentionally creates a **new** grant; caching a generated result is the client
  flow's responsibility, not server deduplication or a changed TTL policy.

## Error envelope and media boundary

Errors use `{code:number,message:string,data:null}` with non-success HTTP status:

| HTTP | Business code | Meaning |
|---|---|---|
|400|40000|Bad fields/query/song ID|
|401|41001|Creating without active login|
|403|41003|Forged/invalid token, binding or song mismatch|
|404|40400|Signed grant unknown, or scoped image absent (route context matters)|
|404|40401|Song/file unavailable|
|410|41000|Expired/revoked creator grant|
|503|50300|Offline/missing/unsupported source|
|502|50200|Restricted media upstream unavailable|
|500|50000|Generic internal share failure|

Media invalid/unsatisfiable byte range also has HTTP 416 with `Content-Range`;
inspect its media response, do not assume every 416 is JSON. Existing media
service owns adapters, proxying, redirect sanitization and byte ranges. This
candidate changes none of those services or authorization/model/migration code.

## Findings and downstream work

The recorded valid responses satisfy the current `shareClient.ts` wire checks:
POST passes through `apiClient.apiFetch` (already unwraps data); anonymous GET
uses fetch and unwraps its own envelope once. A GET envelope must not be passed
directly to `validatePublicShare`, and a POST result must not be unwrapped twice.
Current shareClient derives stream URL; its absence from JSON is intentional.
No synthetic response with HTTP 200/business-error code was observed. All recorded
valid 200 JSON responses have code 20000; failures are distinct HTTP statuses.

Source inspection proves the initial blank-link behavior: `useCreateSongShare`
does not POST on mount, and ShareModal.copy invokes createAndCopyShare. Core and
experience must create once on open, show creating/error-with-retry, and copy the
ready URL without creating a new grant on each copy. Preserve the original expiry.

The live user's `暂时无法连接` symptom was **not reproduced by this backend step**.
No live response body or browser playback initialization trace was supplied.
Current `toSongShareError` maps an unrecognized exception without HTTP status to
`network`; therefore that message alone is not port evidence. Core must replay
the recorded actual JSON through its real client and playback controller, then
distinguish response parse, URL/artwork resolution, audio construction/src setup,
autoplay rejection and media probe errors with non-browser tests. This step ran
Python wire assertions and actual media HTTP, not TS execution or native audio.
Normal autoplay rejection should leave a usable play button; it is not an auth
or network failure. UI interaction/visual acceptance belongs to the user.

Preserve published metadata/song/playlist covers and profile work. Keep share
artwork scoped, including durable DB images and explicit cleared state. Never
fall back to unrestricted player URLs, disclose source addresses or accept
another song through the share query. Integration alone performs the later
controlled release, selected-port/proxy/version/health checks. No publication,
restart, live DB/account/source change or private storage operation occurred here.

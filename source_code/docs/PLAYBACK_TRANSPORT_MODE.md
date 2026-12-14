# Playback transport mode contract

GET /api/player/transport?id=<songId>&mode=proxy|redirect

Omitted mode defaults to proxy, preserving the existing transport client's relay behavior.
Invalid/duplicate modes or unknown query parameters return HTTP 400/code 40000 before storage I/O.
The response retains songId/playbackUrl/completeUrl/maxCacheBytes/expiresAt/resolution and adds:
requestedMode (proxy|redirect), actualMode (null until stream request), fallbackMode (proxy).
Each resolution has a fresh request nonce; it is a cache identity, never an authorization grant.

playbackUrl always points to the application stream endpoint and carries the selected mode.
completeUrl always uses proxy&complete=1, including when redirect was selected.
The application cannot promise direct availability at resolution time; it opens the source on each stream request.

GET/HEAD /api/player/stream?id=<songId>&mode=proxy|redirect[&request=<nonce>][&complete=1]

The default is proxy. Existing explicit proxy clients remain compatible. The old unsafe implicit
redirect path is replaced by the shared guarded implementation. The internal player_service
facade uses the same default and implementation. No system HTTP proxy setting is changed.

proxy actually reads and streams the storage bytes through MuseCenter. redirect prefers a
WebDAV-provided redirect to a different host, ending at public HTTPS, verified by a separate
streaming GET without storage/browser authorization, environment/netrc, or carried cookies.
Redirect targets retain the existing scheme/userinfo/fragment/downgrade/public-address validation;
all hops are followed explicitly (at most three). Source URLs, same-host URLs, known configured
credential strings, and local/SMB/FTP/SFTP sources are never exported as direct links.
Signed CDN URLs are bearer playback capabilities and are visible to the browser only when direct
is selected. They are not written to logs. Browser media redirects need no custom auth headers.

Successful stream responses include X-Playback-Mode: proxy|redirect. A proxy fallback for a
redirect request adds X-Playback-Fallback: direct-unavailable (no eligible direct capability),
or complete-requires-proxy (complete=1). An eligible direct response is HTTP 302 with Location.
Invalid upstream redirects, expired links, or failed verification return a sanitized error rather
than redirecting to an unchecked target. There is no automatic retry of a failing storage URL.

Range: normal proxy requests retain validated 200/206/416 handling. Invalid/multiple ranges use
full retrieval as before; oversized Range returns 400. Direct verification forwards Range, validates
206 metadata and probes the first body chunk; the browser then requests the target itself.
HEAD ignores Range and returns GET representation headers without the body; upstream verification
still opens a GET because that is the adapter contract. Verification resources are closed.
Complete retrieval forbids Range (400), requires known positive full length (422), and caps at
268435456 bytes (413). Truncated transfers terminate; no error text is injected into audio.
Unavailable songs/sources and upstream failures retain 404/503/502 sanitized responses.

Library read policy is already public/shared: transport and stream do not require login, including
when a bearer header is absent or invalid. This feature adds no grant and changes no database or
share policy. Signed anonymous share routes remain proxy-only, with their existing signature,
expiry and binding checks. Playback history still requires authentication.

Cache-Control: no-store, Referrer-Policy: no-referrer, and nosniff apply to transport/stream,
including 302 and failures. Do not persist returned playback URLs or assume actualMode at resolve
time. Browser caches/preloads/complete-audio blobs must be keyed by song AND requested mode;
on a preference change discard pending old-mode resolutions/preloads without replacing the
current playing source. Use the new preference on the next resolution. A complete blob is an
explicit application relay cache; reusing it for a different preference would mask the mode.

Limits: no universal direct URL API exists for arbitrary storage. Public HTTPS DNS checks occur
at request time and cannot pin the browser's subsequent DNS, prevent expiry between verification
and playback, guarantee browser codec/CORS support, or revoke an already issued CDN capability.
Source/CDN operators remain trusted for media URLs; DNS rebinding limitations of the existing
requests transport are unchanged. Do not describe a fallback as direct playback. No private
storage, scan, production server, browser acceptance, full build or full regression was performed.
Downstream integration owns consolidated checks/build/publication; user owns browser acceptance.

# Collection API contract v1

Baseline: `9672c6f78a34524a408cb083966219f52d0ba28e`. This is an additive API change except for deliberate rejection of ambiguous legacy calls and invalid pagination. No database migration, persistent identity table, permission, account, storage, share-page, or UI change.

## Identity and fields

An album collection remains all media rows with exactly the same album tag (SQLite binary equality, case/whitespace preserved). This preserves existing grouping; different artists' identically titled albums still belong to that one album-tag collection. Artist and album namespaces are now independent, even when their names are identical. This is tag identity, not MusicBrainz/release/performer identity; no unsupported metadata is inferred.

An artist identity is `split_artists` token, stripped and Python `casefold()` normalized. Existing punctuation `; , 、 ， ；`, spaced `/` and `&`, spaced feat/ft/with split members. Unspaced AC/DC and Simon&Garfunkel stay intact. Duplicate credits count once per media row; Chinese, Unicode casefold (Straße/STRASSE), literal percent/underscore and other characters never act as LIKE wildcards. Null, blank, unknown artist tokens produce no artist member. Display spelling is SQLite binary MIN of the token spellings for that identity, deterministic across insertion order. No Unicode NFC/NFKC transliteration is added.

List objects preserve `id` (legacy display/tag name), `title`, `artist`, `songCount`, `coverUrl`; add `collectionId` and `collectionType` (`artist` or `album`). Use **collectionId**, not id/title/artist text, for new navigation, selection, cache keys and deduplication. Do not decode or regenerate keys on the frontend. Artist `artist` remains `N Songs` in cards; album `artist` remains MIN of member artist tags. Detail artist remains first ordered track artist.

`collectionId = "v1." + base64url(UTF-8 JSON [kind, identity])` without padding. JSON is compact with no ASCII escaping. Album identity is its exact tag; artist identity is its casefold key. Characters in key are URL-safe ASCII (no slash); version/payload/canonical encoding are validated, length <=16384. Keys carry no authorization. Do not interpret them as persistent database IDs across tag edits.

## Endpoints and wire envelopes

- `GET /api/albums/?page=1&pageSize=20`: albums.
- `GET /api/albums/featured?page=1&pageSize=10`: artist collections (historical endpoint naming retained).
- `GET /api/albums/by-id/{collectionId}`: explicit collection detail. New clients must use this endpoint.
- `GET /api/albums/{legacyName}`: compatibility detail, URL-encode the name. Matches an exact album tag or exact normalized artist token. It never performs substring matching.

Both lists return HTTP 200 `{code:20000,message:"success",data:{list:[{id,title,artist,songCount,coverUrl,collectionId,collectionType}],pagination:{page,pageSize,total,totalPages,hasNextPage}}}`. `coverUrl` is a relative string or null. Detail returns HTTP 200 `{code:20000,message:"success",data:{info:{id,title,artist,songCount,coverUrl,collectionId,collectionType,description},tracks:[existing MediaFile.to_dict output]}}`. No track schema changes.

Pagination integers: page >=1 and <=2147483647; pageSize 1..200. Missing values use defaults; invalid/blank/noninteger/out-of-range returns HTTP 400 code 40001. Out-of-range valid page returns empty list with correct total/pages and hasNextPage=false. Empty library total/pages=0. Previous negative/zero pagination behavior was accidental and is not retained.

Album ordering: COUNT(DISTINCT title) DESC, exact album name ASC in SQLite before LIMIT/OFFSET; distinct-title count excludes null as before. Detail includes every member media row, so detail songCount can exceed the list's distinct-title count (existing behavior retained). Artist ordering: media membership count DESC, casefold identity ASC, before LIMIT/OFFSET. Detail order: album track_number ASC then media id ASC; artist title ASC then media id ASC. SQLite nulls sort first. Concurrent metadata edits between requests can change offsets; this is not a snapshot cursor API.

Malformed typed key: HTTP 400/code 40001. Missing collection: existing HTTP 200/code 404 with null data, including missing typed keys. Legacy name matching only one namespace: success, canonical key/type included. Matching both namespaces: HTTP 409/code 40901, message `Ambiguous collection; use collectionId`, data `{candidates:[{collectionType:"artist",collectionId:...},{collectionType:"album",collectionId:...}]}`. It no longer silently chooses artist first. Clients must handle this error and offer explicit choice or refresh their source list. Existing `/featured` remains a reserved list route; artists/albums named featured are always reachable via typed keys. Raw names including slash can use the path legacy route, but new callers should always use typed keys (including by-id-like names).

## Examples and migration

For a singer 冷漠 and an album 冷漠, both cards keep id/title=冷漠 but have different keys. Fetch each card's `/api/albums/by-id/` + encodeURIComponent(collectionId); the singer returns only complete-token members, the album returns only exact album-tag members. `/api/albums/冷漠` returns 409 with the two keys. For AC/DC, `%`, `?`, `#`, Chinese or collaborator names, pass the opaque ASCII key, not a display label in the path. A multi-artist track participates in each artist token once.

Frontend_core owns adding optional collectionId/collectionType to client types, preserving these fields in normalization, using typed keys when present and treating 409 explicitly on old records. Existing stored raw-name links remain usable when unambiguous. Do not fall back from a typed 404 to a name guess. Server-first rollout is compatible with old clients for unambiguous names; ambiguous names deliberately need client handling. Rolling back the backend before the new frontend requires reverting typed routing on the frontend as well.

## Cover rule

List and detail share membership. From each member's existing effective_cover_id (manual/original precedence, cleared excluded), choose lexicographically greatest available ID. Availability means existing SongCoverAsset ID/legacy alias or local cover cache path, exactly as before. Missing candidates are skipped; no usable cover returns null. No storage scan, source read, download, image generation or metadata mutation. List batches distinct group/cover pairs for the current page and asset ID/alias availability in chunks of 400; detail retains the existing selector. All 24 cover cases now compare legacy and typed detail with the list.

## Query and scaling limits

Album list does grouped count, globally ordered page, one batched page-cover query, then at most ceil(C/400) asset availability queries for C distinct nonempty cover IDs on the page. Featured does SQL token expansion/membership aggregation, count, ordered page, one batched page-member-cover query and the same cover-availability batch. No per-card count or per-card cover SQL remains. Missing legacy cache files can still require one local cache lookup per candidate ID. Page cover pairs can grow with the number of distinct covers in page members; batching is not a hard memory bound for a giant collection.

SQL still scans/group-sorts the relevant library and expands every artist credit per query; the existing flat tag model has no indexed membership table. Artist work is O(total artist tokens) plus grouping/sorting; count/page/cover statements may repeat that expansion. Album count/page still group all relevant rows in SQLite, but Python no longer receives the entire group result. Offset pagination cost grows with offset. Details still return all member tracks, serialize their existing fields and use the old cover selector; this change does not claim to optimize detail serialization. No wall-clock performance claim is made.

Query evidence uses 100 and 1000 isolated synthetic media rows, distinct albums and 40 artists, pageSize=10, both no covers and a shared real PNG asset. The exact baseline API function source and candidate functions run against the same rows under Flask request contexts, with SQLAlchemy SELECT instrumentation. query_all_rows measures only explicit Query.all() materialization, not cursor iteration, internal SQLite work or total bytes. Query evidence and SQL text are embedded in the delivery report. No production library or private storage is accessed. No schema/index migration; upgrade is code-only, rollback is reverting this candidate and coordinating the frontend contract, preserving data.

Integration owns merging this candidate, frontend contract alignment, affected cross-module checks, complete build and controlled release. This module does not publish or deploy. User browser acceptance remains unperformed: select homonymous singer/album independently, check nearby singer exclusion, multiple-artist membership, page changes and covers on desktop/mobile. 已交付，待用户浏览器验收。

Concrete homonym keys: artist=v1.WyJhcnRpc3QiLCLlhrfmvKAiXQ ; album=v1.WyJhbGJ1bSIsIuWGt-a8oCJd . Example URLs: /api/albums/by-id/v1.WyJhcnRpc3QiLCLlhrfmvKAiXQ and /api/albums/by-id/v1.WyJhbGJ1bSIsIuWGt-a8oCJd .

# artist-suggest-1.0.0

Backend candidate; frontend consumption and controlled release are downstream.

## Source and grammar

The old suggest union generated song labels from title/artist/album/filename
matches and returned whole artist strings. Song suggestions now match only the
displayed title (filename fallback when title is empty). Artist suggestions use
individual credits from actual MediaFile rows. Source artist metadata is read
only. Explicit full-text searches without the new filter retain the original
title/artist/album/filename song matching and rank rules.

The existing album.split_artists grammar is moved into artist_names.py and shared
with search. Explicit separators are comma, semicolon, `、`, `，`, `；`, spaced
` / ` and ` & `, and whitespace-delimited feat/feat./ft/ft./with (case-insensitive).
Unspaced slash and ampersand are deliberately preserved: AC/DC and
Simon&Garfunkel stay whole. Spaces, hyphens, dots, plus and Chinese conjunctions
are not arbitrary delimiters. Trim each credit, discard empty/Unknown Artist,
deduplicate by Unicode casefold. Labels preserve source spelling; SQL MIN chooses
a stable representative spelling across records. No transliteration or NFKC.
Flat tags cannot disambiguate a legal name containing an explicit comma or
collaboration marker; these follow the declared tag grammar, with no hardcoded
artist-name exceptions. Album featured browsing reuses the safer splitter; its
other legacy count/query behavior is unchanged.

## Suggest response and click targets

`GET /api/search/suggest?q=猫` (Unicode, trim, max256; single character valid):

```json
{"code":20000,"message":"success","data":{"keywords":["学猫叫","檐上猫","老猫"],"suggestions":[{"type":"song","key":"song:学猫叫","label":"学猫叫","target":{"kind":"search","q":"学猫叫"}},{"type":"song","key":"song:檐上猫","label":"檐上猫","target":{"kind":"search","q":"檐上猫"}},{"type":"artist","key":"artist:老猫","label":"老猫","target":{"kind":"artist","q":"老猫","artist":"老猫"}}]}}
```

This is an illustrative shape; actual fixture wire bodies are included in the
handoff and tests/artist-suggest-evidence.json. Preserve the server's actual order.
`keywords:string[]` remains for legacy consumers; it cannot convey click type.
Core must consume `suggestions` with stable `key`, `type`, `label`, and `target`.
Do not turn artist targets into a song selection or discard `target.artist`.
Same text may appear once per type (song and artist); keywords deduplicates labels.

Server SQL sorts before LIMIT8: strongest exact/prefix/substring relevance DESC,
current account valid play count sum DESC, casefold identity ASC, type ASC.
Only matching candidates enter. Frequency is summed once per contributing
song/type/identity, never repeated credits or deduplicated history length.
Anonymous/no events means zero. No new play events or historical backfill.
Empty/whitespace/no match returns both arrays empty, HTTP200/code20000.
Keyword too long: HTTP400/code40000; server failure: HTTP500/code50000/data null.

## Artist search and pagination

An artist click calls `GET /api/search/?q=老猫&artist=老猫&page=1&pageSize=10`.
Both q and artist must be URL encoded. `artist` selects exact casefolded credit
membership, so direct and collaboration songs qualify, while 老猫咪 does not.
For this explicit mode, q remains the display/category query; it does not impose
a second raw-string substring condition on the selected artist's songs.
All selected songs have the same artist relevance; sort by current account
frequency DESC, MediaFile.id ASC before SQL pagination. Do not synthesize a new
artist string or modify MediaFile.artist. Existing response songs/pagination shape
is unchanged; pagination.songs.total counts all matching members.

Without artist, q and the normal full-text song query are unchanged. Complete
search artist groups now use independent credits, unique contributing songs,
strongest name relevance then current-account frequency and stable identity;
songCount counts the same credit-membership domain as artist clicks. Category
page/pageSize totals are computed in SQL before offset/limit. Album/playlists
remain under the previous contract, including account playlist restrictions.

q is required as before (blank formal query retains legacy HTTP200/code400).
page>=1 and pageSize1..100 remain unchanged. Empty/duplicate artist or length>256:
HTTP400/code40000. Unknown artist is a real empty song result with total0.
Success requires HTTP200 **and code20000**. All search responses retain
`Cache-Control: private, no-store` and `Vary: Authorization`.

## Implementation and consumption

SQLite JSON1 json_each expands deterministic muse_artist_tokens on each DB
connection, registered at module import before app DB creation. muse_artist_key
provides Unicode casefold. SQL performs joins, grouping, ordering, totals and
limits; no whole-library Python sort or client-side enumeration. Tokenization is
per-row server scalar work; substring search/token expansion can scan the table,
and no FTS or index speedup is claimed. Current project SQLite is supported;
another database dialect needs its own table-valued equivalent. No schema,
migration or dependency changes. No private storage/audio I/O is used.

Core must retain IME/composition, cancellation/stale-query guards, account cache
isolation and explicit Enter full-text semantics. Clear artist mode when a user
submits a new full-text query; preserve it while paging selected artist results.
Desktop/shared mobile entry must use the typed target, not label-only callbacks.
Browser acceptance and integration release/health/proxy/address/expiry checks are
not performed by this backend step. 已交付，待用户浏览器验收。

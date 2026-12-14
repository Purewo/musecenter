# Frontend state contract

Baseline: `6ff2380f1744201312e507a153312024ce3311c7`. No new dependency, API, storage, share-page or audio-engine implementation.

## Player ownership and subscriptions

`usePlayer` remains the sole audio owner: dual audio refs/events, switching, preload, buffer recovery, effective play counting, account cleanup and metadata reconciliation are unchanged. `PlayerProvider` owns that hook and its original two audio elements. A per-provider `createPlayerSubscriptions` bridge publishes **committed** hook values in a layout effect. It never starts media, timers or requests. Discarded renders cannot replace action implementations. All channel snapshots are replaced before any notification; `useSyncExternalStore` checks for changes between render and subscription.

| Hook | Subscription and stability |
| --- | --- |
| `usePlayerActions` | Stable action object and stable functions; no channel subscription. Each wrapper invokes the latest committed implementation, preserving arguments and return value. |
| `usePlayerProgress` | `currentTime`, `duration`; cached snapshot changes only when either value changes. |
| `usePlayerState` | Song, playing, volume, mode, buffering, buffer status, analyser; shallow reference/value equality. Immutable engine updates are required. |
| `usePlayerQueue` | Queue reference only; queue replacement notifies independently of time updates. |
| `usePlayerShell` | Memoized state + actions; excludes progress and queue. |
| `usePlayerReader` | Stable imperative proxy for event handlers, notably existing keyboard shortcuts. Reads latest committed values without subscribing. Do not use this proxy for render output. |
| `usePlayerContext` | Compatibility leaf hook retains the original return shape and subscribes to all channels. Existing background effects use it; shells no longer do. New consumers should select narrow hooks. |

Actions retain their original names. `setIsPlaying` retains functional updates and async actions retain promises. The bridge does not copy queue or song objects. No module-global player store or persistence exists. Provider unmount lets its store/subscriptions be collected; React subscription cleanup removes listeners. The engine retains its existing media cleanup.

## Consumer migration

- `App`, `MainLayout`, `ViewContainer`, `MobileLayout`: state/actions only. App supplies the imperative reader to existing keyboard handlers so relative seek sees the latest time without App progress renders.
- `SubscribedPlayerControl`: progress at the playback bar leaf.
- `SubscribedNowPlaying`: progress and queue at the fullscreen lyrics leaf.
- `SubscribedMobilePlayer`: progress and queue at the mobile fullscreen leaf. Its queue-play callback reads the latest queue through the imperative reader.
- `SubscribedPlaybackQueue`: queue only; receives low-frequency song/mode/playing state and existing actions from its layout.
- Original prop-driven components remain exported for callers/fixtures; layout imports use the subscribed adapters. No styles or DOM layout changed.

Provider still renders on engine progress, but its context store reference and child element identity stay stable. Pure progress does not notify shell/state/queue subscribers. This is a notification guarantee, not a claim that unrelated parent changes can never render a child. Buffer status and track/mode/volume changes legitimately notify low-frequency consumers. Existing legacy background leaf subscriptions can still update on progress; they do not route progress back through App.

## Application coordination

`useAppNavigation` owns navigation/search/overlay-navigation state and the shared suggestion event listener. Its bound services invalidate pending collection requests before view/playlist/search transitions; current playlist/history manager behavior is preserved.

`useCollectionDetail` owns active detail, the opaque typed identity target and request guard. Every new request increments its generation, including metadata refresh. Account context, navigation away, account reset and unmount reject late results. Detail keeps server identity fields, preview cover matching, cleared-cover suppression, fallback candidates and legacy ambiguity refresh/prompt. Metadata saves first reconcile visible tracks/covers, then request the canonical target again. The hook never guesses a name after a typed failure.

`useAppOverlays` owns context menu/info/share/metadata state, reconciles saved metadata and clears account-bound data on reset/generation change. `AppOverlays` is one shared JSX renderer used in the same position in both responsive branches; only `isMobile` varies. Menu actions, close behavior, download/remove/favorite/share/edit callbacks and account/song keys remain. Playlist create/edit keeps its existing single editor/manager; delete confirmation now renders through `AppOverlays`.

## Focused checks and handover

From frontend with the ready project Node environment and its complete process environment:

```text
node scripts/run-checks.mjs --run tests-player-subscriptions
node scripts/run-checks.mjs --run tests-app-shell
node scripts/run-checks.mjs --run tests-collection-identity
node scripts/run-checks.mjs --run tests-album-cover
```

The store test executes production subscription code, counts 100 time updates, verifies zero state/queue notices and stable actions, then checks track/queue delivery, atomic reset and unsubscribe. App-shell tests run actual extracted hooks with deterministic hook/API fixtures, race requests and metadata resets, plus actual overlay JSX in static SSR with leaf-component fixtures. They do not claim real React DOM scheduling, UI interaction, image decoding or native browser audio acceptance. Existing audio-recovery tests belong to integration's affected consolidated validation; engine code is unchanged.

Integration owns full TypeScript checking, complete build, affected audio/lyrics/keyboard/collection cross-module checks and controlled release. No backend regression needs rerun merely because of this frontend extraction. User owns browser acceptance: desktop/mobile play/pause and next/previous; seek/volume/mode/queue; fullscreen/immersive lyrics and backgrounds; context menu and info/share/edit/create/delete dialogs; search/playlist/collection navigation including homonyms; metadata clear/fallback; account switch and rapid A/B navigation. 已交付，待用户浏览器验收。


## Playback boundary repair (2026-11-12)

- Favorite responses use a functional current-song update, compare the latest id,
  and merge only isFavorite. The captured verified accountSession snapshot must
  remain current both after await and when React evaluates the updater. Existing
  useFavorites backend/token/generation guards remain in force. No old full Song
  object is written back into the player.
- PlaySong carries (song, openPlayer?, context?). Context menus preserve the same
  ordered source as normal play: desktop/mobile search results, sorted playlist
  detail, profile lists and cloud lists. Missing/null context uses the visible
  sorted list; explicit [] resolves to [song] so the engine cannot reuse an
  unrelated queue. Nonempty lists retain order; the shared engine is unchanged.
- Desktop ViewContainer uses the low-frequency player shell for currentSong and
  isPlaying in playlist, fresh arrivals, cloud and search. Mobile playlist/profile
  lists retain the same shell. Mobile search reads low-frequency state and exposes
  aria-current/data-playback on existing rows without changing layout.
- BackgroundRenderer uses usePlayerBackground, selecting analyser/currentSong/
  bufferState from the state channel; progress, queue and volume do not notify
  this subscriber. Audio refs are read through the stable reader inside the media
  readiness effect. Required state changes still invalidate the snapshot.
- PlaybackCollectionDetail describes the resolved album/layout boundary, retaining
  collectionId, cover candidates and existing artist/album identity behavior.

Focused evidence: tests/playbackQuality.test.mjs calls production helpers and the
subscription store, and renders production ViewContainer/AppOverlays with real
React static SSR and leaf/provider fixtures. This proves prop/callback wiring,
not mounted effects, actual media, browser interactions or visual appearance.
Integration owns consolidated regression, full typecheck/build and controlled
release. User owns desktop/mobile manual acceptance: switch A to B while liking A;
edit same-track metadata while liking; switch accounts before response; play from
search/playlist context menus and check next-track order; pause/resume list rows;
check vinyl readiness and visualizers in background modes.

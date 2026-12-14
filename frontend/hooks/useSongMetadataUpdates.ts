import { useEffect, useRef } from 'react';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import type { SongMetadataUpdate } from '../utils/songMetadataUpdates';

/** Existing view owners reconcile their local lists/details on a saved event.
 * No account requests or duplicate playlist/player state are created here. */
export function useSongMetadataUpdates(onUpdate: (event: SongMetadataUpdate) => void) {
    const callback = useRef(onUpdate); callback.current = onUpdate;
    useEffect(() => songMetadataUpdates.subscribe(event => callback.current(event)), []);
    return songMetadataUpdates;
}

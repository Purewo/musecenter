
import React, { createContext, useContext, useRef, useLayoutEffect } from 'react';
import { usePlayer as usePlayerHook } from '../hooks/usePlayer';
import { createPlayerSubscriptions, type PlayerSubscriptions } from '../utils/playerSubscriptions';
import { usePlayerShell, usePlayerProgress, usePlayerQueue, usePlayerReader } from '../hooks/usePlayerSubscriptions';

// Sleep timer state/actions flow through the same subscription bridge as playback.
// Define the shape of the context based on usePlayer return type
type PlayerContextType = ReturnType<typeof usePlayerHook>;

const PlayerContext = createContext<PlayerSubscriptions | undefined>(undefined);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const player = usePlayerHook();
  const store = useRef<PlayerSubscriptions | null>(null);
  if (!store.current) store.current = createPlayerSubscriptions(player);
  useLayoutEffect(() => { store.current!.publish(player); });

  return (
    <PlayerContext.Provider value={store.current}>
      {children}
      {/* Hidden Audio Elements managed by the hook */}
      {/* Removed crossOrigin="anonymous" to prevent playback blocking on non-CORS servers. 
          Visualizer will degrade gracefully (flat line) for sources that don't support CORS. */}
      <audio 
          ref={player.audioRefA}
          {...({ referrerPolicy: "no-referrer" } as any)}
          {...player.audioEventsA}
      />
      <audio 
          ref={player.audioRefB}
          {...({ referrerPolicy: "no-referrer" } as any)}
          {...player.audioEventsB}
      />
    </PlayerContext.Provider>
  );
};

export const usePlayerStore = () => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error('usePlayerContext must be used within a PlayerProvider');
  }
  return context;
};

// Compatibility for unmigrated leaf consumers; shell owners use narrow hooks.
export const usePlayerContext = (): PlayerContextType => {
  const shell = usePlayerShell(), progress = usePlayerProgress(), queue = usePlayerQueue(), reader = usePlayerReader();
  return { ...shell, ...progress, ...queue, audioRefA: reader.audioRefA, audioRefB: reader.audioRefB, audioEventsA: reader.audioEventsA, audioEventsB: reader.audioEventsB };
};


import React, { createContext, useContext, useRef } from 'react';
import { usePlayer as usePlayerHook } from '../hooks/usePlayer';
import { Song, PlayMode } from '../types';

// Define the shape of the context based on usePlayer return type
type PlayerContextType = ReturnType<typeof usePlayerHook>;

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const player = usePlayerHook();

  return (
    <PlayerContext.Provider value={player}>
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

export const usePlayerContext = () => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error('usePlayerContext must be used within a PlayerProvider');
  }
  return context;
};

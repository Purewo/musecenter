
import { useState, useEffect, useMemo } from 'react';
import { Song } from '../types';

export type SortType = 'default' | 'title' | 'artist' | 'duration' | 'playCount' | 'size' | 'random';
export type SortDirection = 'asc' | 'desc';

// Helper to parse duration strings like "03:45", "01:20:30", or seconds
const parseDurationToSeconds = (timeStr: string | undefined): number => {
    if (!timeStr) return 0;
    // If it's already a number in string form
    if (!timeStr.includes(':')) {
        const num = parseFloat(timeStr);
        return isNaN(num) ? 0 : num;
    }
    
    const parts = timeStr.split(':').map(p => parseInt(p, 10));
    if (parts.some(isNaN)) return 0;
    
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0];
};

// Helper to parse size strings like "5.2 MB", "800 KB"
const parseSizeToBytes = (sizeStr: string | undefined): number => {
    if (!sizeStr) return 0;
    const parts = sizeStr.trim().split(' ');
    if (parts.length < 2) return 0;
    
    const val = parseFloat(parts[0]);
    const unit = parts[1].toUpperCase();
    const multipliers: {[key:string]: number} = { 
        'B': 1, 
        'KB': 1024, 
        'MB': 1024*1024, 
        'GB': 1024*1024*1024, 
        'TB': 1024*1024*1024*1024 
    };
    
    return val * (multipliers[unit] || 1);
};

export const useSongSort = (songs: Song[]) => {
  const [sortType, setSortType] = useState<SortType>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  
  // We use useMemo instead of local state + useEffect to ensure the sort is derived 
  // directly from the current props and sort configuration. 
  // This prevents desynchronization issues and simplifies "append" logic handling.
  const sortedSongs = useMemo(() => {
      // 1. If default, return original order
      if (sortType === 'default') {
          return songs;
      }

      // 2. Clone array to sort
      const list = [...songs];

      // 3. Random Shuffle
      if (sortType === 'random') {
          // Deterministic shuffle based on current list length to avoid jitter on re-renders? 
          // No, true random is expected. But useMemo ensures it's stable until dependencies change.
          return list.sort(() => Math.random() - 0.5);
      }

      // 4. Standard Sorts
      const dir = sortDirection === 'asc' ? 1 : -1;
      
      return list.sort((a, b) => {
          switch (sortType) {
              case 'title':
                  return (a.title || '').localeCompare(b.title || '', undefined, { numeric: true }) * dir;
              case 'artist':
                  // Fallback to title if artists are same/empty
                  const artA = a.artist || '';
                  const artB = b.artist || '';
                  const cmp = artA.localeCompare(artB, undefined, { numeric: true });
                  return cmp !== 0 ? cmp * dir : (a.title || '').localeCompare(b.title || '') * dir;
              case 'duration':
                  const durA = parseDurationToSeconds(a.duration);
                  const durB = parseDurationToSeconds(b.duration);
                  return (durA - durB) * dir;
              case 'size':
                  const sizeA = parseSizeToBytes(a.fileSize);
                  const sizeB = parseSizeToBytes(b.fileSize);
                  return (sizeA - sizeB) * dir;
              case 'playCount':
                  const pcA = a.playCount || 0;
                  const pcB = b.playCount || 0;
                  return (pcA - pcB) * dir;
              default:
                  return 0;
          }
      });

  }, [songs, sortType, sortDirection]); 
  // Dependency on 'songs' means if new songs are loaded (pagination), they get sorted immediately.

  const toggleSort = (type: SortType) => {
    if (type === 'random') {
        // Always trigger a new random sort
        setSortType('random');
    } else if (sortType === type) {
        // Toggle direction
        setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
        // New sort type -> Default to Ascending (or Descending for numbers?)
        setSortType(type);
        setSortDirection('asc'); 
    }
  };

  return {
      sortType,
      sortDirection,
      toggleSort,
      sortedSongs,
  };
};

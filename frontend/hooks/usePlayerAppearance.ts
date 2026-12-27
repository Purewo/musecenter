import { useSyncExternalStore } from 'react';
import { playerBackground, progressSpectrum } from '../utils/playerAppearance';

export function usePlayerBackground() {
    return [useSyncExternalStore(playerBackground.subscribe, playerBackground.get, playerBackground.getServer), playerBackground.set] as const;
}

export function useProgressSpectrumPreference() {
    return [useSyncExternalStore(progressSpectrum.subscribe, progressSpectrum.get, progressSpectrum.getServer), progressSpectrum.set] as const;
}

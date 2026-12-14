import { createContext, useContext } from 'react';
export interface SettingsNavigation {
    isSettingsOpen: boolean;
    onOpenSettings: () => void;
    onCloseSettings: () => void;
}
export const SettingsNavigationContext = createContext<SettingsNavigation | null>(null);
export function useSettingsNavigation(): SettingsNavigation {
    const value = useContext(SettingsNavigationContext);
    if (!value) throw new Error('Settings navigation requires App provider');
    return value;
}

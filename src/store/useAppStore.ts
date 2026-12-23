import { create } from 'zustand';

interface AppState {
  isReady: boolean;
  setReady: (ready: boolean) => void;
}

export const useAppStore = create<AppState>(set => ({
  isReady: true,
  setReady: (ready: boolean) => set({ isReady: ready }),
}));


import React, { useEffect } from 'react';
import { NativeModules, StatusBar } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FloatingNancyOverlay } from './src/components/FloatingNancyOverlay';
import { RootNavigator } from './src/navigation/RootNavigator';
import { usePlayerStore } from './src/store/usePlayerStore';
import { useUiStore } from './src/store/useUiStore';
import { useVoiceStore } from './src/store/useVoiceStore';

function App(): React.JSX.Element {
  const initPlayer = usePlayerStore(state => state.initPlayer);
  const initVoiceAssistant = useVoiceStore(state => state.initVoiceAssistant);
  const currentTrack = usePlayerStore(state => state.currentTrack);
  const currentArtwork = currentTrack?.artwork;
  const isPlaying = usePlayerStore(state => state.isPlaying);
  const accentTheme = useUiStore(state => state.accentTheme);
  const loadUiPreferences = useUiStore(state => state.loadUiPreferences);
  const updateDynamicAccentForArtwork = useUiStore(
    state => state.updateDynamicAccentForArtwork,
  );

  useEffect(() => {
    void initPlayer();
    void initVoiceAssistant();
    void loadUiPreferences();
  }, [initPlayer, initVoiceAssistant, loadUiPreferences]);

  useEffect(() => {
    if (accentTheme === 'dynamic') {
      void updateDynamicAccentForArtwork(currentArtwork);
    }
  }, [accentTheme, currentArtwork, updateDynamicAccentForArtwork]);

  useEffect(() => {
    const mod = NativeModules.MediaScanner as
      | {
          updateWidget?: (
            title: string,
            artist: string,
            isPlaying: boolean,
            artworkUri: string,
          ) => void;
        }
      | undefined;
    mod?.updateWidget?.(
      currentTrack?.title ?? 'Isai Music',
      currentTrack?.artist ?? 'Tap Play or Nancy',
      isPlaying,
      typeof currentArtwork === 'string' ? currentArtwork : '',
    );
  }, [currentTrack?.title, currentTrack?.artist, isPlaying, currentArtwork]);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>
      <FloatingNancyOverlay />
    </SafeAreaProvider>
  );
}

export default App;

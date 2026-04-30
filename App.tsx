/**
 * App.tsx - Root application component
 *
 * Simple state-machine navigation:
 *   HOME → CAMERA → RESULTS → HOME
 *
 * No navigation library needed for this 3-screen flow.
 */

import React, { useState, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { HomeScreen } from './src/screens/HomeScreen';
import { CameraScreen } from './src/screens/CameraScreen';
import { ResultsScreen } from './src/screens/ResultsScreen';

type Screen = 'home' | 'camera' | 'results';

interface AppState {
  screen: Screen;
  markerType: 1 | 2;
  capturedImages: string[];
  elapsedMs: number;
}

export default function App() {
  const [state, setState] = useState<AppState>({
    screen: 'home',
    markerType: 1,
    capturedImages: [],
    elapsedMs: 0,
  });

  const handleSelectMarker = useCallback((type: 1 | 2) => {
    setState(s => ({ ...s, screen: 'camera', markerType: type }));
  }, []);

  const handleCaptureComplete = useCallback((images: string[], elapsedMs: number) => {
    setState(s => ({
      ...s,
      screen: 'results',
      capturedImages: images,
      elapsedMs,
    }));
  }, []);

  const handleReset = useCallback(() => {
    setState(s => ({
      ...s,
      screen: 'home',
      capturedImages: [],
      elapsedMs: 0,
    }));
  }, []);

  return (
    <View style={styles.root}>
      {state.screen === 'home' && (
        <HomeScreen onSelectMarker={handleSelectMarker} />
      )}
      {state.screen === 'camera' && (
        <CameraScreen
          markerType={state.markerType}
          onComplete={handleCaptureComplete}
        />
      )}
      {state.screen === 'results' && (
        <ResultsScreen
          images={state.capturedImages}
          markerType={state.markerType}
          elapsedMs={state.elapsedMs}
          onReset={handleReset}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0A0A0F',
  },
});

/**
 * CameraOverlay.tsx
 * Renders the detection UI overlay on top of the live camera feed.
 * Shows: scan frame, progress counter, status indicator.
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
} from 'react-native';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

interface CameraOverlayProps {
  captureCount: number;
  targetCount: number;
  isDetecting: boolean;
  markerType: 1 | 2;
}

export function CameraOverlay({
  captureCount,
  targetCount,
  isDetecting,
  markerType,
}: CameraOverlayProps) {
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const cornerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isDetecting) {
      // Pulse on detection
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.05, duration: 120, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 120, useNativeDriver: true }),
      ]).start();

      Animated.timing(cornerAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: false,
      }).start(() => {
        Animated.timing(cornerAnim, {
          toValue: 0,
          duration: 400,
          useNativeDriver: false,
        }).start();
      });
    }
  }, [captureCount, isDetecting]);

  const cornerColor = cornerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#00FF88', '#FFFFFF'],
  });

  const BOX = SCREEN_W * 0.72;

  return (
    <View style={styles.container} pointerEvents="none">
      {/* Dark vignette top */}
      <View style={[styles.mask, { height: (SCREEN_H - BOX) / 2 }]} />

      {/* Middle row */}
      <View style={styles.row}>
        <View style={[styles.mask, { width: (SCREEN_W - BOX) / 2 }]} />

        {/* Scanner box */}
        <Animated.View
          style={[styles.scanBox, { width: BOX, height: BOX, transform: [{ scale: pulseAnim }] }]}
        >
          {/* Animated corner brackets */}
          {(['TL', 'TR', 'BL', 'BR'] as const).map(pos => (
            <Animated.View
              key={pos}
              style={[
                styles.corner,
                styles[`corner${pos}`],
                { borderColor: cornerColor },
              ]}
            />
          ))}
        </Animated.View>

        <View style={[styles.mask, { width: (SCREEN_W - BOX) / 2 }]} />
      </View>

      {/* Dark vignette bottom */}
      <View style={[styles.mask, { flex: 1 }]}>
        {/* Status text */}
        <View style={styles.statusArea}>
          <Text style={styles.statusText}>
            {isDetecting ? '✓  MARKER FOUND' : 'AIM AT MARKER'}
          </Text>
          <Text style={styles.markerLabel}>
            Marker {markerType} • {captureCount}/{targetCount} captured
          </Text>

          {/* Progress bar */}
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${(captureCount / targetCount) * 100}%` },
              ]}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const CORNER_SIZE = 28;
const CORNER_WIDTH = 4;

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'column',
  },
  mask: {
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  row: {
    flexDirection: 'row',
  },
  scanBox: {
    borderWidth: 0,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: CORNER_SIZE,
    height: CORNER_SIZE,
    borderWidth: CORNER_WIDTH,
    borderColor: '#00FF88',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderLeftWidth: 0,
    borderTopWidth: 0,
  },
  statusArea: {
    alignItems: 'center',
    paddingTop: 28,
    paddingHorizontal: 24,
  },
  statusText: {
    color: '#00FF88',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  markerLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    letterSpacing: 0.5,
    marginBottom: 14,
  },
  progressTrack: {
    width: 220,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#00FF88',
    borderRadius: 2,
  },
});

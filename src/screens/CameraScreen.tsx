/**
 * CameraScreen.tsx
 *
 * Main camera scanning screen.
 * Uses react-native-vision-camera with frame processor for real-time detection.
 *
 * Camera is configured to:
 *  - Use back camera
 *  - Capture at ~2500×2500 (satisfies 2000–3000 px constraint)
 *  - 30fps for smooth preview
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  AppState,
  Dimensions,
  StatusBar,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useCameraFormat,
} from 'react-native-vision-camera';
import { useSharedValue } from 'react-native-reanimated';

import { CameraOverlay } from '../components/CameraOverlay';
import { useMarkerFrameProcessor } from '../hooks/useMarkerFrameProcessor';
import { toGrayscale } from '../utils/MarkerDetector';

const { width: SCREEN_W } = Dimensions.get('window');
const TARGET_COUNT = 20;

interface CameraScreenProps {
  markerType: 1 | 2;
  onComplete: (images: string[], elapsedMs: number) => void;
}

export function CameraScreen({ markerType, onComplete }: CameraScreenProps) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');

  const [capturedImages, setCapturedImages] = useState<string[]>([]);
  const [isDetecting, setIsDetecting] = useState(false);
  const startTimeRef = useRef<number>(Date.now());
  const captureCountRef = useRef(0);

  // Shared values for worklet (must not be state)
  const lastDetectionTs = useSharedValue(0);

  // Request camera permission on mount
  useEffect(() => {
    if (!hasPermission) {
      requestPermission().then(granted => {
        if (!granted) Alert.alert('Permission Required', 'Camera access is needed to scan markers.');
      });
    }
  }, [hasPermission, requestPermission]);

  // Reset start time when screen mounts
  useEffect(() => {
    startTimeRef.current = Date.now();
    setCapturedImages([]);
    captureCountRef.current = 0;
  }, []);

  // Camera format: pick resolution closest to 2500×2500
  const format = useCameraFormat(device, [
    {
      videoResolution: { width: 2560, height: 2560 },
    },
    {
      videoResolution: { width: 2048, height: 2048 },
    },
    {
      videoResolution: { width: 3000, height: 3000 },
    },
  ]);

  const handleDetected = useCallback(
    (pngBase64: string) => {
      if (captureCountRef.current >= TARGET_COUNT) return;

      setIsDetecting(true);
      setTimeout(() => setIsDetecting(false), 300);

      setCapturedImages(prev => {
        const next = [...prev, pngBase64];
        captureCountRef.current = next.length;

        if (next.length >= TARGET_COUNT) {
          const elapsed = Date.now() - startTimeRef.current;
          // Small delay to let state settle
          setTimeout(() => onComplete(next, elapsed), 200);
        }

        return next;
      });
    },
    [onComplete]
  );

  const { frameProcessor } = useMarkerFrameProcessor({
    markerType,
    onDetected: handleDetected,
    captureCount: capturedImages.length,
    targetCount: TARGET_COUNT,
    isCapturing: capturedImages.length < TARGET_COUNT,
  });

  if (!hasPermission) {
    return (
      <View style={styles.centered}>
        <Text style={styles.permText}>Camera permission required.</Text>
        <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
          <Text style={styles.permBtnText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.centered}>
        <Text style={styles.permText}>No camera device found.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar hidden />

      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={capturedImages.length < TARGET_COUNT}
        frameProcessor={frameProcessor}
        format={format}
        fps={30}
        enableZoomGesture
        photoQualityBalance="quality"
      />

      <CameraOverlay
        captureCount={capturedImages.length}
        targetCount={TARGET_COUNT}
        isDetecting={isDetecting}
        markerType={markerType}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0A0A0F',
  },
  permText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 16,
    marginBottom: 20,
    textAlign: 'center',
    paddingHorizontal: 40,
  },
  permBtn: {
    backgroundColor: '#00FF88',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 10,
  },
  permBtnText: {
    color: '#000',
    fontWeight: '700',
    fontSize: 15,
  },
});

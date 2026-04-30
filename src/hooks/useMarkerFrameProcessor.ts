/**
 * useMarkerFrameProcessor.ts
 *
 * React Native Vision Camera frame processor hook.
 * Runs marker detection logic on every camera frame using worklets.
 *
 * Architecture:
 *  - Frame processor runs on a dedicated high-priority thread (VisionCamera worklet)
 *  - Detection result is passed to JS thread via runOnJS
 *  - JS thread handles image extraction and UI updates
 */

import { useCallback, useRef } from 'react';
import {
  useFrameProcessor,
  Frame,
} from 'react-native-vision-camera';
import { runOnJS } from 'react-native-reanimated';
import { useResizePlugin } from 'vision-camera-resize-plugin';

import {
  detectMarker,
  DetectionResult,
} from '../utils/MarkerDetector';
import {
  extractAndNormalize,
  toGrayscale,
  grayToPngBase64,
} from '../utils/ImageProcessor';
import { toGrayscale as toGrayWorklet } from '../utils/MarkerDetector';

interface UseMarkerFrameProcessorOptions {
  markerType: 1 | 2;
  onDetected: (pngBase64: string) => void;
  captureCount: number;
  targetCount: number;
  isCapturing: boolean;
}

// Throttle — max one detection attempt per N ms
const DETECTION_INTERVAL_MS = 150;

export function useMarkerFrameProcessor({
  markerType,
  onDetected,
  captureCount,
  targetCount,
  isCapturing,
}: UseMarkerFrameProcessorOptions) {
  const { resize } = useResizePlugin();
  const lastDetectionTime = useRef(0);

  const handleDetection = useCallback(
    (result: DetectionResult, frameData: Uint8Array, width: number, height: number) => {
      if (!result.found || !result.quad) return;

      // Extract and normalize marker to 300×300
      const gray = toGrayWorklet(frameData, width, height);
      const normalized = extractAndNormalize(
        gray,
        width,
        height,
        result.quad,
        result.rotationDeg ?? 0
      );

      // Convert to PNG base64 for display
      const pngBase64 = grayToPngBase64(normalized, 300);
      onDetected(pngBase64);
    },
    [onDetected]
  );

  const frameProcessor = useFrameProcessor(
    (frame: Frame) => {
      'worklet';

      if (!isCapturing || captureCount >= targetCount) return;

      const now = Date.now();
      if (now - lastDetectionTime.value < DETECTION_INTERVAL_MS) return;
      lastDetectionTime.value = now;

      // Resize frame to processing resolution (downscale for speed)
      // Target ~800×800 for balance of speed and accuracy
      const resized = resize(frame, {
        scale: {
          width: 800,
          height: 800,
        },
        pixelFormat: 'rgba',
        dataType: 'uint8',
      });

      const width = resized.width;
      const height = resized.height;
      const data = resized.buffer as unknown as Uint8Array;

      // Run detection
      const result = detectMarker(data, width, height, markerType);

      if (result.found) {
        runOnJS(handleDetection)(result, data, width, height);
      }
    },
    [isCapturing, captureCount, targetCount, markerType, handleDetection]
  );

  return { frameProcessor };
}

// ─── Exported ref for worklet ─────────────────────────────────────────────────
// We need a Reanimated shared value for the timestamp inside the worklet
// This is exported so the hook can initialize it properly
export { useRef as useWorkletRef };

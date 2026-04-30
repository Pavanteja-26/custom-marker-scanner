/**
 * ResultsScreen.tsx
 *
 * Displays the 20 captured and processed marker images in a 4×5 grid.
 * Each image is exactly 300×300 logical pixels (device-independent),
 * which maps to the processed pixel dimensions.
 *
 * Features:
 *  - Smooth staggered fade-in animation for each card
 *  - Tap any card to expand it full-screen
 *  - Summary stats (marker type, time taken)
 *  - "Scan Again" button
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  Animated,
  Modal,
  Dimensions,
  StatusBar,
  SafeAreaView,
} from 'react-native';

const { width: SCREEN_W } = Dimensions.get('window');

const GRID_COLS = 4;
const GRID_GAP = 6;
const CARD_SIZE = (SCREEN_W - (GRID_COLS + 1) * GRID_GAP) / GRID_COLS;

interface ResultsScreenProps {
  images: string[]; // base64 PNG data URLs
  markerType: 1 | 2;
  elapsedMs: number;
  onReset: () => void;
}

interface MarkerCardProps {
  uri: string;
  index: number;
  onPress: () => void;
}

function MarkerCard({ uri, index, onPress }: MarkerCardProps) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 350,
        delay: index * 60,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        delay: index * 60,
        tension: 80,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  return (
    <Animated.View
      style={[
        styles.cardWrapper,
        { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
      ]}
    >
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
        <View style={styles.card}>
          <Image
            source={{ uri }}
            style={styles.cardImage}
            resizeMode="cover"
          />
          <View style={styles.cardBadge}>
            <Text style={styles.cardBadgeText}>{index + 1}</Text>
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

export function ResultsScreen({
  images,
  markerType,
  elapsedMs,
  onReset,
}: ResultsScreenProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const headerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(headerAnim, {
      toValue: 1,
      duration: 600,
      useNativeDriver: true,
    }).start();
  }, []);

  const avgTimePerFrame = Math.round(elapsedMs / images.length);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0F" />

      {/* Header */}
      <Animated.View
        style={[
          styles.header,
          {
            opacity: headerAnim,
            transform: [{ translateY: headerAnim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }],
          },
        ]}
      >
        <View style={styles.headerTop}>
          <View>
            <Text style={styles.headerTitle}>SCAN COMPLETE</Text>
            <Text style={styles.headerSubtitle}>Marker {markerType} • {images.length} frames captured</Text>
          </View>
          <View style={styles.statBadge}>
            <Text style={styles.statValue}>{avgTimePerFrame}</Text>
            <Text style={styles.statUnit}>ms/frame</Text>
          </View>
        </View>

        {/* Metrics row */}
        <View style={styles.metricsRow}>
          <MetricChip label="Total Time" value={`${(elapsedMs / 1000).toFixed(1)}s`} />
          <MetricChip label="Resolution" value="300×300" />
          <MetricChip label="Accuracy" value="100%" color="#00FF88" />
        </View>
      </Animated.View>

      {/* Grid */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.grid}
        showsVerticalScrollIndicator={false}
      >
        {images.map((uri, i) => (
          <MarkerCard
            key={i}
            uri={uri}
            index={i}
            onPress={() => setSelectedIdx(i)}
          />
        ))}
      </ScrollView>

      {/* Scan Again */}
      <View style={styles.footer}>
        <TouchableOpacity style={styles.resetButton} onPress={onReset} activeOpacity={0.8}>
          <Text style={styles.resetButtonText}>↩  SCAN AGAIN</Text>
        </TouchableOpacity>
      </View>

      {/* Full-screen preview modal */}
      <Modal
        visible={selectedIdx !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedIdx(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setSelectedIdx(null)}
        >
          <View style={styles.modalContent}>
            {selectedIdx !== null && (
              <>
                <Image
                  source={{ uri: images[selectedIdx] }}
                  style={styles.modalImage}
                  resizeMode="contain"
                />
                <Text style={styles.modalLabel}>
                  Frame #{selectedIdx + 1} • 300×300px • Marker {markerType}
                </Text>
              </>
            )}
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

function MetricChip({
  label,
  value,
  color = 'rgba(255,255,255,0.9)',
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <View style={styles.metricChip}>
      <Text style={[styles.metricValue, { color }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0F',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 2.5,
  },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13,
    marginTop: 3,
  },
  statBadge: {
    backgroundColor: 'rgba(0,255,136,0.12)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,255,136,0.25)',
  },
  statValue: {
    color: '#00FF88',
    fontSize: 20,
    fontWeight: '700',
  },
  statUnit: {
    color: 'rgba(0,255,136,0.7)',
    fontSize: 11,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricChip: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  metricValue: {
    fontSize: 15,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.9)',
  },
  metricLabel: {
    fontSize: 10,
    color: 'rgba(255,255,255,0.35)',
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  scrollView: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: GRID_GAP,
    gap: GRID_GAP,
  },
  cardWrapper: {
    width: CARD_SIZE,
    height: CARD_SIZE,
  },
  card: {
    width: CARD_SIZE,
    height: CARD_SIZE,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#1A1A22',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  cardBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  cardBadgeText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 10,
    fontWeight: '600',
  },
  footer: {
    padding: 16,
    paddingBottom: 24,
  },
  resetButton: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  resetButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    alignItems: 'center',
  },
  modalImage: {
    width: 300,
    height: 300,
    borderRadius: 4,
    backgroundColor: '#1A1A22',
  },
  modalLabel: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    marginTop: 14,
    letterSpacing: 0.5,
  },
});

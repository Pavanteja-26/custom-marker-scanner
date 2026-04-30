/**
 * HomeScreen.tsx
 * Welcome screen where user selects which marker to scan.
 */

import React, { useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  SafeAreaView,
  StatusBar,
  Dimensions,
} from 'react-native';
import Svg, { Rect, Line, Defs, Pattern } from 'react-native-svg';

const { width: SCREEN_W } = Dimensions.get('window');

interface HomeScreenProps {
  onSelectMarker: (type: 1 | 2) => void;
}

function Marker1Preview() {
  return (
    <Svg width={90} height={90} viewBox="0 0 140 140">
      {/* Outer border */}
      <Rect x="0" y="0" width="140" height="140" fill="black" />
      {/* Inner white area */}
      <Rect x="20" y="20" width="100" height="100" fill="white" />
      {/* Corner orientation square */}
      <Rect x="20" y="20" width="20" height="20" fill="black" />
    </Svg>
  );
}

function Marker2Preview() {
  return (
    <Svg width={90} height={90} viewBox="0 0 160 160">
      {/* Solid left side */}
      <Rect x="0" y="0" width="16" height="160" fill="black" />
      {/* Solid bottom side */}
      <Rect x="0" y="144" width="160" height="16" fill="black" />
      {/* Dashed top side */}
      {Array.from({ length: 8 }, (_, i) => (
        <Rect key={i} x={i * 20 + 16} y="0" width="12" height="14" fill="black" />
      ))}
      {/* Dashed right side */}
      {Array.from({ length: 7 }, (_, i) => (
        <Rect key={i} x="146" y={i * 20 + 4} width="14" height="12" fill="black" />
      ))}
    </Svg>
  );
}

interface MarkerCardProps {
  type: 1 | 2;
  title: string;
  description: string;
  dimensions: string;
  onPress: () => void;
  delay: number;
}

function MarkerCard({ type, title, description, dimensions, onPress, delay }: MarkerCardProps) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: 1,
      delay,
      tension: 60,
      friction: 9,
      useNativeDriver: true,
    }).start();
  }, []);

  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }],
      }}
    >
      <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.8}>
        <View style={styles.cardPreview}>
          {type === 1 ? <Marker1Preview /> : <Marker2Preview />}
        </View>
        <View style={styles.cardInfo}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cardTitle}>{title}</Text>
            <View style={styles.dimBadge}>
              <Text style={styles.dimText}>{dimensions}</Text>
            </View>
          </View>
          <Text style={styles.cardDesc}>{description}</Text>
          <View style={styles.cardAction}>
            <Text style={styles.cardActionText}>SELECT →</Text>
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

export function HomeScreen({ onSelectMarker }: HomeScreenProps) {
  const heroAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(heroAnim, {
      toValue: 1,
      duration: 800,
      useNativeDriver: true,
    }).start();
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0F" />

      <Animated.View
        style={[
          styles.hero,
          {
            opacity: heroAnim,
            transform: [{ translateY: heroAnim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }],
          },
        ]}
      >
        <View style={styles.badge}>
          <Text style={styles.badgeText}>MARKER DETECTOR</Text>
        </View>
        <Text style={styles.heroTitle}>Custom Visual{'\n'}Marker Scanner</Text>
        <Text style={styles.heroSubtitle}>
          Select a marker type to begin scanning.{'\n'}
          20 frames will be captured and processed.
        </Text>
      </Animated.View>

      <View style={styles.cards}>
        <MarkerCard
          type={1}
          title="Marker 1"
          description="Solid square border with orientation corner square"
          dimensions="140 × 140"
          onPress={() => onSelectMarker(1)}
          delay={200}
        />
        <MarkerCard
          type={2}
          title="Marker 2"
          description="Mixed solid/dashed border for orientation detection"
          dimensions="160 × 160"
          onPress={() => onSelectMarker(2)}
          delay={350}
        />
      </View>

      <Animated.View style={[styles.footer, { opacity: heroAnim }]}>
        <Text style={styles.footerText}>
          Output: 20 × 300×300px processed images
        </Text>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0F',
  },
  hero: {
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 24,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0,255,136,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0,255,136,0.3)',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 16,
  },
  badgeText: {
    color: '#00FF88',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
    lineHeight: 38,
    marginBottom: 12,
    letterSpacing: -0.5,
  },
  heroSubtitle: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 14,
    lineHeight: 21,
  },
  cards: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 12,
    paddingTop: 8,
  },
  card: {
    backgroundColor: '#141420',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    flexDirection: 'row',
    overflow: 'hidden',
  },
  cardPreview: {
    width: 110,
    backgroundColor: '#F5F5F0',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 10,
  },
  cardInfo: {
    flex: 1,
    padding: 16,
    justifyContent: 'space-between',
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  cardTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  dimBadge: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  dimText: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
    fontWeight: '500',
  },
  cardDesc: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  cardAction: {
    alignSelf: 'flex-start',
  },
  cardActionText: {
    color: '#00FF88',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  footer: {
    padding: 20,
    alignItems: 'center',
  },
  footerText: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 12,
    letterSpacing: 0.3,
  },
});

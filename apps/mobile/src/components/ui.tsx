import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextProps,
  type ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radius, shadow, space, type } from '@/theme/tokens';

type Variant = keyof typeof type;

export function Txt({ variant = 'body', style, ...rest }: TextProps & { variant?: Variant }) {
  return <Text {...rest} style={[type[variant], style]} />;
}

export function Screen({
  title,
  subtitle,
  left,
  children,
}: {
  title: string;
  subtitle?: string;
  /** a button at the top left, before the title (the top right is where Expo Go puts its own tools button) */
  left?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          {left}
          <View style={{ flex: 1 }}>
            <Txt variant="caption" style={styles.wordmark} accessibilityRole="text">
              HumanTwin AI
            </Txt>
            <Txt variant="title" accessibilityRole="header">
              {title}
            </Txt>
            {subtitle ? <Txt variant="bodySmall">{subtitle}</Txt> : null}
          </View>
        </View>
        <View style={styles.body}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A pushed screen under a navigation header: no wordmark or big title, just scrolling content. */
export function Page({ intro, children }: { intro?: string; children?: ReactNode }) {
  return (
    <ScrollView
      style={styles.safe}
      contentContainerStyle={[styles.scroll, { gap: space.md }]}
      keyboardShouldPersistTaps="handled">
      {intro ? <Txt variant="bodySmall">{intro}</Txt> : null}
      {children}
    </ScrollView>
  );
}

export function Card({ style, children, ...rest }: ViewProps) {
  return (
    <View {...rest} style={[styles.card, style]}>
      {children}
    </View>
  );
}

/**
 * Grey bars in the shape of what is coming, so a screen does not jump when it arrives. It pulses gently unless the
 * phone asks for reduced motion, and a screen reader hears "Loading".
 */
export function Skeleton({ rows = 3, testID = 'skeleton' }: { rows?: number; testID?: string }) {
  const [pulse] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (still) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [pulse]);
  return (
    <Animated.View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[styles.card, { gap: space.sm, opacity: pulse }]}>
      <View style={[styles.bone, { width: '45%', height: 18 }]} />
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[styles.bone, { width: i === rows - 1 ? '60%' : '100%' }]} />
      ))}
    </Animated.View>
  );
}

/** Placeholder for a screen that later increments build. Says what will come, not invented content. */
export function ComingSoon({ what, increment }: { what: string; increment: string }) {
  return (
    <Card style={styles.dashed}>
      <Txt variant="heading">{what}</Txt>
      <Txt variant="bodySmall">Arrives in {increment}.</Txt>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  bone: { height: 14, borderRadius: 7, backgroundColor: colors.surfaceAlt },
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: space.md, paddingBottom: space.xxl, gap: space.xs },
  wordmark: { color: colors.twinText, letterSpacing: 1, textTransform: 'uppercase' },
  body: { marginTop: space.md, gap: space.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md, gap: space.sm, ...shadow },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.twin, shadowOpacity: 0, elevation: 0 },
});

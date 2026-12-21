/**
 * Visual building blocks of the hologram design: nutrient rings, stat tiles, action tiles and section labels.
 * A ring is drawn only against a reference that has a source (a Dietary Reference Intake or the person's own goal);
 * a missing value is shown as unknown, never as an empty ring that reads as zero.
 */
import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { Txt } from '@/components/ui';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

export type RingSpec = {
  key: string;
  label: string;
  /** today's amount; null when unknown */
  value: number | null;
  /** true when some food had no value for it: the amount is then a lower bound ("at least") */
  partial?: boolean;
  unit: string;
  /** the reference the ring fills towards: a lower target (reach it) or an upper limit (stay under it) */
  reference: { amount: number; kind: 'atLeast' | 'atMost' | 'range'; upper?: number } | null;
  color: string;
};

/** How full a ring is (0..1) and whether the amount is past an upper limit. */
export function ringFill(r: RingSpec): { fill: number; over: boolean } {
  if (r.value == null || !r.reference) return { fill: 0, over: false };
  const top = r.reference.kind === 'range' ? (r.reference.upper ?? r.reference.amount) : r.reference.amount;
  const over = r.reference.kind !== 'atLeast' && r.value > top;
  return { fill: Math.min(1, Math.max(0, r.value / r.reference.amount)), over };
}

/** Three to four concentric rings, outermost first. */
export function RingStack({ rings, size = 132 }: { rings: RingSpec[]; size?: number }) {
  const stroke = 10;
  const gap = 4;
  return (
    <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {rings.map((r, i) => {
        const radiusR = size / 2 - stroke / 2 - i * (stroke + gap);
        if (radiusR <= stroke) return null;
        const length = 2 * Math.PI * radiusR;
        const { fill, over } = ringFill(r);
        return (
          <G key={r.key}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radiusR}
              stroke={colors.surfaceAlt}
              strokeWidth={stroke}
              fill="none"
            />
            {fill > 0 ? (
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radiusR}
                stroke={over ? colors.safety : r.color}
                strokeWidth={stroke}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${length} ${length}`}
                strokeDashoffset={length * (1 - fill)}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            ) : null}
          </G>
        );
      })}
    </Svg>
  );
}

/** The legend beside the rings: each line names the nutrient, today's amount and the reference it is drawn against. */
export function RingLegend({ rings, missing = 'unknown' }: { rings: RingSpec[]; missing?: string }) {
  return (
    <View style={{ gap: space.sm, flex: 1 }}>
      {rings.map((r) => {
        const { over } = ringFill(r);
        const amount =
          r.value == null
            ? missing
            : `${r.partial ? 'at least ' : ''}${Math.round(r.value).toLocaleString('en-US')} ${r.unit}`;
        const ref = !r.reference
          ? 'no reference'
          : r.reference.kind === 'atLeast'
            ? `aim ${r.reference.amount.toLocaleString('en-US')}+`
            : r.reference.kind === 'atMost'
              ? `limit ${r.reference.amount.toLocaleString('en-US')}`
              : `${r.reference.amount.toLocaleString('en-US')}–${(r.reference.upper ?? 0).toLocaleString('en-US')}`;
        return (
          <View
            key={r.key}
            testID={`ring-${r.key}`}
            accessible
            accessibilityLabel={`${r.label}: ${amount}, ${ref}${over ? ', over the limit' : ''}`}
            style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: over ? colors.safety : r.color }]} />
            <View style={{ flex: 1 }}>
              <Txt variant="caption">{r.label}</Txt>
              <Txt
                variant="body"
                style={[{ fontFamily: fonts.bodySemi }, r.value == null && { color: colors.inkSoft }]}>
                {amount}
              </Txt>
            </View>
            <Txt variant="caption" style={over ? { color: colors.safetyText } : undefined}>
              {ref}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

/** A small square with an icon, one number and a label. A missing value says "not recorded". */
export function StatTile({
  icon: Icon,
  color,
  value,
  label,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  color: string;
  value: string | null;
  label: string;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value ?? 'not recorded'}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.8 }]}>
      <Icon color={color} size={20} strokeWidth={2} />
      <Txt variant="heading" style={value == null ? { color: colors.inkSoft } : undefined}>
        {value ?? '—'}
      </Txt>
      <Txt variant="caption">{value == null ? `${label} · not recorded` : label}</Txt>
    </Pressable>
  );
}

/** A big square action: icon over a short verb. The primary one is filled teal. */
export function ActionTile({
  icon: Icon,
  label,
  onPress,
  primary = false,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  primary?: boolean;
  testID?: string;
}) {
  const fg = primary ? colors.surface : colors.twinText;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.action, primary && styles.actionPrimary, pressed && { opacity: 0.85 }]}>
      <Icon color={fg} size={22} strokeWidth={2} />
      <Txt variant="caption" style={{ color: fg, fontFamily: fonts.bodySemi }}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Small spaced capitals above a block, like an instrument label. */
export function Label({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <Txt variant="caption" style={[styles.label, color ? { color } : null]}>
      {children}
    </Txt>
  );
}

const styles = StyleSheet.create({
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  tile: {
    flex: 1,
    minHeight: 96,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md - 4,
    gap: 2,
  },
  action: {
    flex: 1,
    minHeight: minTouch + 28,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  actionPrimary: { backgroundColor: colors.twinText, borderColor: colors.twinText },
  label: { letterSpacing: 1.2, textTransform: 'uppercase', fontSize: 11 },
});

/** "Why", drawn as a small map: your record → the food → the check → the source. Tap a step to read it. */
import type { RecommendationCheck } from '@humantwin/api-client';
import { BookOpen, ShieldCheck, UserRound, UtensilsCrossed, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { SourceLink } from '@/components/meal';
import { Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useMedications, useProfile } from '@/lib/queries';
import { CHECK_LABEL } from '@/lib/recommend';
import { summary } from '@/lib/twinSummary';
import { drawable, firstCheck, mapSteps, type MapItem, type MapStep, type Mine } from '@/lib/whyMap';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const ICON: Record<MapStep['key'], LucideIcon> = {
  you: UserRound,
  food: UtensilsCrossed,
  check: ShieldCheck,
  source: BookOpen,
};
const NODE = 48;
const LINK = 28;
const SWAY = 28; // the path swings right for every second step, so it reads as a path and not as a list
const line = (t: MapStep['tone']) => (t === 'warn' ? colors.safety : colors.twin);

function Bend({ right, tone }: { right: boolean; tone: MapStep['tone'] }) {
  const a = NODE / 2 + (right ? 0 : SWAY);
  const b = NODE / 2 + (right ? SWAY : 0);
  return (
    <Svg width={NODE + SWAY} height={LINK} accessible={false}>
      <Path
        d={`M ${a} 0 C ${a} ${LINK * 0.6}, ${b} ${LINK * 0.4}, ${b} ${LINK}`}
        stroke={line(tone)}
        strokeWidth={2}
        strokeDasharray="2 5"
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx={b} cy={LINK - 2} r={2.5} fill={line(tone)} />
    </Svg>
  );
}

export function WhyMap({
  checks,
  items,
  twinVersion,
}: {
  checks: RecommendationCheck[];
  items: MapItem[];
  twinVersion: number;
}) {
  const profile = useProfile();
  const meds = useMedications();
  const [type, setType] = useState(firstCheck(checks)?.check_type);
  const [open, setOpen] = useState<MapStep['key'] | null>('check');
  const check = checks.find((c) => c.check_type === type);
  if (!check) return null;

  const p = profile.data;
  // the record is shown only while the twin is still on the version the check used
  const mine: Mine =
    p && p.twin.current_version === twinVersion
      ? {
          allergies: summary(p).allergies,
          medicines: meds.data
            ? meds.data
                .filter((m) => m.active)
                .map((m) => m.name)
                .join(', ') || 'None recorded'
            : 'Not loaded',
          day: 'Your age, your goal and the meals you logged that day',
        }
      : null;
  const steps = mapSteps(check, items, twinVersion, mine);

  return (
    <View testID="why-map" style={{ gap: space.md }}>
      <View style={styles.tabs}>
        {drawable(checks).map((c) => (
          <Pressable
            key={c.check_type}
            testID={`map-${c.check_type}`}
            accessibilityRole="button"
            accessibilityState={{ selected: c.check_type === type }}
            onPress={() => {
              haptic.choose();
              setType(c.check_type);
              setOpen('check');
            }}
            style={[styles.tab, c.check_type === type && styles.tabOn]}>
            <Txt variant="caption" style={{ color: c.check_type === type ? colors.surface : colors.ink }}>
              {CHECK_LABEL[c.check_type]}
            </Txt>
          </Pressable>
        ))}
      </View>
      <View>
        {steps.map((s, i) => {
          const Icon = ICON[s.key];
          const right = i % 2 === 1;
          const on = open === s.key;
          return (
            <View key={s.key}>
              {i ? <Bend right={right} tone={s.tone} /> : null}
              <Pressable
                testID={`step-${s.key}`}
                accessibilityRole="button"
                accessibilityState={{ expanded: on }}
                accessibilityLabel={`Step ${i + 1}, ${s.title}`}
                onPress={() => {
                  haptic.choose();
                  setOpen(on ? null : s.key);
                }}
                style={[styles.step, { paddingLeft: right ? SWAY : 0 }]}>
                <View
                  style={[
                    styles.node,
                    { borderColor: line(s.tone) },
                    s.tone === 'warn' && { backgroundColor: colors.safetySoft },
                  ]}>
                  <Icon color={s.tone === 'warn' ? colors.safetyText : colors.twinText} size={22} />
                </View>
                <Txt variant="bodySmall" style={styles.title}>
                  {s.title}
                </Txt>
              </Pressable>
              {on ? (
                <View style={styles.open}>
                  <View
                    style={[
                      styles.rail,
                      { marginLeft: NODE / 2 - 1 + (right ? SWAY : 0), marginRight: NODE / 2 + (right ? 0 : SWAY) },
                      i < steps.length - 1 && { borderColor: line(steps[i + 1].tone) },
                    ]}
                  />
                  <View testID={`detail-${s.key}`} style={styles.detail}>
                    <Txt variant="bodySmall">{s.detail}</Txt>
                    {s.links.map((l) => (
                      <SourceLink key={l.name + l.url} url={l.url} label={l.name} />
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <Txt variant="caption">Tap a step to read it.</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tab: {
    minHeight: minTouch,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.chip,
    backgroundColor: colors.surfaceAlt,
  },
  tabOn: { backgroundColor: colors.twin },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: NODE },
  node: {
    width: NODE,
    height: NODE,
    borderRadius: NODE / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  title: { flex: 1, color: colors.ink, fontFamily: fonts.bodySemi },
  open: { flexDirection: 'row' },
  // the path goes on beside an open step
  rail: { width: 0, borderLeftWidth: 2, borderStyle: 'dotted', borderColor: 'transparent' },
  detail: { flex: 1, gap: space.xs, padding: space.md, borderRadius: radius.button, backgroundColor: colors.bg },
});

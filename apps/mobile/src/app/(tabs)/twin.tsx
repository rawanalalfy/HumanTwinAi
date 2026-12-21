/**
 * The Twin tab: the hologram body and everything that goes into the twin, each part one tap from where it is edited.
 * "Complete" counts only the seven questions the server reports as unknown until answered; an unanswered one stays
 * unknown (never "none") and is listed so it can be answered.
 */
import { useRouter, type Href } from 'expo-router';
import {
  Activity,
  History,
  Dna,
  HeartPulse,
  Pill as PillIcon,
  Ruler,
  Salad,
  ShieldAlert,
  Target,
  TestTube,
  Users,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { BodyTwin } from '@/components/BodyTwin';
import { Card, Screen, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import { useMedications, useProfile } from '@/lib/queries';
import { useSharing } from '@/lib/sharing';
import { QUESTIONS, QUESTION_HREF, QUESTION_LABEL, sharingDetail, summary } from '@/lib/twinSummary';
import { colors, fonts, radius, space } from '@/theme/tokens';

type Tile = {
  id: string;
  icon: LucideIcon;
  color: string;
  title: string;
  detail?: string;
  href: Href;
  unknown?: boolean;
};

export default function TwinScreen() {
  const router = useRouter();
  const profile = useProfile();
  const meds = useMedications();
  const sharing = useSharing();
  const p = profile.data;
  const s = summary(p);
  const missing = p ? QUESTIONS.filter((q) => p.unknown.includes(q)) : [];
  const answered = QUESTIONS.length - missing.length;

  const tiles: Tile[] = [
    { id: 'body', icon: Ruler, color: colors.twin, title: 'Body', detail: s.about, href: '/profile/about' },
    {
      id: 'allergies',
      icon: ShieldAlert,
      color: colors.safety,
      title: 'Allergies',
      detail: s.allergies,
      href: '/profile/allergies',
      unknown: p?.allergies_declared === 'unknown',
    },
    {
      id: 'conditions',
      icon: HeartPulse,
      color: colors.safety,
      title: 'Conditions',
      detail: s.conditions,
      href: '/profile/conditions',
      unknown: p?.conditions_declared === 'unknown',
    },
    {
      id: 'meds',
      icon: PillIcon,
      color: colors.sleep,
      title: 'Medicines',
      detail: meds.data ? (meds.data.length ? meds.data.map((m) => m.name).join(', ') : 'None recorded') : undefined,
      href: '/medications',
    },
    { id: 'goals', icon: Target, color: colors.twin, title: 'Goal', detail: s.goals, href: '/profile/goals' },
    { id: 'labs', icon: TestTube, color: colors.food, title: 'Lab results', detail: s.labs, href: '/profile/labs' },
    {
      id: 'food',
      icon: Salad,
      color: colors.food,
      title: 'Food rules',
      detail: s.preferences,
      href: '/profile/preferences',
    },
    {
      id: 'daily',
      icon: Activity,
      color: colors.sleep,
      title: 'Phone health',
      detail: 'Steps, sleep, workouts',
      href: '/phone-health',
    },
    {
      id: 'shared',
      icon: Users,
      color: colors.twin,
      title: 'Shared',
      detail: sharingDetail(sharing.data),
      href: '/sharing',
    },
    { id: 'history', icon: Dna, color: colors.twin, title: 'Time machine', detail: s.twin, href: '/twin/history' },
  ];

  return (
    <Screen title="Your twin" subtitle={p?.twin.current_version ? `Version ${p.twin.current_version}` : undefined}>
      <BodyTwin />
      <Pressable
        testID="open-time-machine"
        accessibilityRole="button"
        onPress={() => router.push('/twin/history')}
        style={({ pressed }) => [styles.machine, pressed && { opacity: 0.85 }]}>
        <History color={colors.twinText} size={22} />
        <View style={{ flex: 1 }}>
          <Txt variant="body" style={{ fontFamily: fonts.bodySemi }}>
            Time machine
          </Txt>
          <Txt variant="caption">Slide through every version of your twin and see what changed</Txt>
        </View>
      </Pressable>

      {profile.isLoading ? <Skeleton rows={2} /> : null}
      {p ? (
        <Card testID="twin-complete">
          <Label>Twin questions answered</Label>
          <View style={styles.meterRow}>
            <Txt variant="title">
              {answered} of {QUESTIONS.length}
            </Txt>
          </View>
          <View
            style={styles.track}
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: QUESTIONS.length, now: answered }}>
            <View style={[styles.bar, { width: `${(answered / QUESTIONS.length) * 100}%` }]} />
          </View>
          {missing.length ? (
            <View style={{ gap: space.xs }}>
              <Txt variant="caption">Still unknown. Unknown is never treated as none or zero.</Txt>
              <View style={styles.missing}>
                {missing.map((q) => (
                  <Pressable
                    key={q}
                    testID={`missing-${q}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Answer: ${QUESTION_LABEL[q]}`}
                    onPress={() => router.push(QUESTION_HREF[q])}
                    style={styles.missingChip}>
                    <Txt variant="caption" style={{ color: colors.safetyText, fontFamily: fonts.bodySemi }}>
                      {QUESTION_LABEL[q]}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <Txt variant="caption">Every question is answered.</Txt>
          )}
        </Card>
      ) : null}

      <Label>What your twin holds</Label>
      <View style={styles.grid}>
        {tiles.map((t) => (
          <Pressable
            key={t.id}
            testID={`tile-${t.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${t.title}: ${t.detail ?? 'loading'}`}
            onPress={() => router.push(t.href)}
            style={({ pressed }) => [styles.tile, t.unknown && styles.tileUnknown, pressed && { opacity: 0.8 }]}>
            <t.icon color={t.unknown ? colors.grey : t.color} size={20} strokeWidth={2} />
            <Txt variant="body" style={{ fontFamily: fonts.bodySemi }}>
              {t.title}
            </Txt>
            <Txt variant="caption" numberOfLines={2} style={t.unknown ? { color: colors.safetyText } : undefined}>
              {t.detail ?? ' '}
            </Txt>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  meterRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.twin },
  missing: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  missingChip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space.md - 4,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.safety,
    backgroundColor: colors.safetySoft,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '48.5%',
    minHeight: 104,
    padding: space.md - 4,
    gap: 4,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  machine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.twin,
    backgroundColor: colors.surface,
  },
  tileUnknown: { borderStyle: 'dashed', borderColor: colors.grey },
});

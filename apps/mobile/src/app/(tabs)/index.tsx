/**
 * Today: the day at a glance. Rings fill only towards a cited reference (Dietary Reference Intakes, via GET /progress);
 * a nutrient without one shows "no reference". Nothing recorded stays "not recorded", never zero.
 * The next-meal card shows which checks passed for the latest suggestion; there is no overall verdict.
 */
import type { Progress, Recommendation } from '@humantwin/api-client';
import { useRouter } from 'expo-router';
import {
  CalendarDays,
  Camera,
  ChefHat,
  ChevronRight,
  FileText,
  Footprints,
  Leaf,
  MessageCircle,
  Moon,
  Plus,
  Scale,
  Sparkles,
  UserRound,
  UtensilsCrossed,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ApiStatusCard } from '@/components/ApiStatusCard';
import { Button } from '@/components/form';
import { QuickAdd, RecordRow } from '@/components/records';
import { Card, Screen, Skeleton, Txt } from '@/components/ui';
import { TodayMeals } from '@/components/todayMeals';
import { ActionTile, Label, RingLegend, RingStack, StatTile, type RingSpec } from '@/components/viz';
import { useHealth } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { findNutrient, localDate } from '@/lib/meals';
import { useDailyRecords, useLatestRecommendation, useMeals, useProfile, useProgress } from '@/lib/queries';
import { CHECK_LABEL, RESULT_LABEL, STATE_TITLE, isWorking, resultTone } from '@/lib/recommend';
import { formatMinutes } from '@/lib/records';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

type ProgressTarget = Progress['targets'][number];

const RINGS: { key: string; label: string; unit: string; color: string }[] = [
  { key: 'energy_kcal', label: 'Energy', unit: 'kcal', color: colors.twin },
  { key: 'protein', label: 'Protein', unit: 'g', color: colors.food },
  { key: 'fibre', label: 'Fibre', unit: 'g', color: colors.sleep },
  { key: 'sodium', label: 'Sodium', unit: 'mg', color: colors.safety },
];

/** A target from the reference table, read as what the ring fills towards. */
export function referenceOf(t: ProgressTarget | undefined): RingSpec['reference'] {
  if (!t) return null;
  if (t.lower !== null && t.upper !== null) return { amount: t.lower, kind: 'range', upper: t.upper };
  if (t.upper !== null) return { amount: t.upper, kind: 'atMost' };
  return t.lower !== null ? { amount: t.lower, kind: 'atLeast' } : null;
}

function NextMeal({ rec, loading }: { rec: Recommendation | null | undefined; loading: boolean }) {
  const router = useRouter();
  const working = isWorking(rec);
  const title =
    rec?.status === 'RELEASED' && rec.meal
      ? rec.meal.name
      : rec && !working && rec.status !== 'RELEASED'
        ? STATE_TITLE[rec.status as keyof typeof STATE_TITLE]
        : working
          ? 'Checking a suggestion…'
          : 'What should I eat next?';
  return (
    <Pressable
      testID="next-meal"
      accessibilityRole="button"
      accessibilityHint="Opens meal suggestions"
      onPress={() => router.push('/suggest')}
      style={({ pressed }) => [styles.next, pressed && { opacity: 0.85 }]}>
      <View style={styles.nextHead}>
        <Label color={colors.twinText}>Next meal</Label>
        <ChevronRight color={colors.twinText} size={20} />
      </View>
      {loading ? <Skeleton rows={1} /> : null}
      <Txt variant="heading">{title}</Txt>
      {rec?.status === 'RELEASED' ? (
        <>
          <View style={styles.chips}>
            {rec.checks.map((c) => {
              const tone = resultTone(c.result);
              return (
                <View
                  key={c.check_type}
                  accessible
                  accessibilityLabel={`${CHECK_LABEL[c.check_type]}: ${RESULT_LABEL[c.result]}`}
                  style={[styles.chip, tone === 'warn' && styles.chipWarn, tone === 'neutral' && styles.chipNeutral]}>
                  <Txt
                    variant="caption"
                    style={{
                      fontFamily: fonts.bodySemi,
                      color: tone === 'ok' ? colors.twinText : tone === 'warn' ? colors.safetyText : colors.inkSoft,
                    }}>
                    {CHECK_LABEL[c.check_type]} · {RESULT_LABEL[c.result].toLowerCase()}
                  </Txt>
                </View>
              );
            })}
          </View>
          <Txt variant="caption">Checked on twin version {rec.twin_version}</Txt>
        </>
      ) : !rec && !loading ? (
        <Txt variant="bodySmall">A meal from the catalogue, shown only when it passes every check.</Txt>
      ) : null}
    </Pressable>
  );
}

export default function TodayScreen() {
  const router = useRouter();
  const health = useHealth();
  const { user } = useAuth();
  const profile = useProfile();
  const [now] = useState(() => new Date());
  const today = localDate(now);
  const week = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
  const progress = useProgress(week, today);
  const records = useDailyRecords(today, today);
  const meals = useMeals(today, today);
  const rec = useLatestRecommendation();

  const p = progress.data;
  const day = p?.days.find((d) => d.date === today);
  const rings: RingSpec[] = RINGS.map((r) => {
    const n = findNutrient(day?.nutrition?.nutrients, r.key);
    return {
      ...r,
      value: n?.value ?? null,
      partial: n ? !n.complete : false,
      reference: referenceOf(p?.targets.find((t) => t.key === r.key)),
    };
  });
  const lastWeight = p?.weights.at(-1);
  const firstWeight = p?.weights[0];
  const change =
    lastWeight && firstWeight && lastWeight !== firstWeight ? lastWeight.value_kg - firstWeight.value_kg : null;
  const setup = profile.data?.twin.current_version === 0;

  return (
    <Screen
      title={user ? `Hello, ${user.name.split(' ')[0]}` : 'Today'}
      subtitle={now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
      left={
        <Pressable
          testID="open-me"
          accessibilityRole="button"
          accessibilityLabel="You: account, privacy and sharing"
          onPress={() => router.push('/me')}
          style={styles.profile}>
          <UserRound color={colors.twinText} size={22} />
        </Pressable>
      }>
      {setup ? (
        <Card testID="twin-setup">
          <Txt variant="heading">Set up your twin</Txt>
          <Txt variant="bodySmall">
            A few questions about you, your allergies and your goal. You can skip any of them.
          </Txt>
          <Button title="Start" onPress={() => router.push('/onboarding')} />
        </Card>
      ) : null}

      <View style={styles.actions}>
        <ActionTile
          testID="act-photo"
          icon={Camera}
          label="Photo"
          primary
          onPress={() => router.push('/meals/photo')}
        />
        <ActionTile testID="act-add" icon={Plus} label="Add meal" onPress={() => router.push('/meals/add')} />
        <ActionTile testID="act-ask" icon={MessageCircle} label="Ask" onPress={() => router.push('/assistant')} />
      </View>

      <Card testID="today-totals">
        <Label>Eaten today</Label>
        {progress.isLoading ? <Skeleton rows={2} /> : null}
        {p ? (
          <>
            <View style={styles.rings}>
              <RingStack rings={rings} />
              <RingLegend rings={rings} missing={day?.meals ? 'unknown' : 'not logged'} />
            </View>
            <Txt variant="caption">
              {day?.meals
                ? `${day.meals} ${day.meals === 1 ? 'meal' : 'meals'} · references from the Dietary Reference Intakes`
                : 'No meals entered today.'}
            </Txt>
            <TodayMeals meals={meals.data ?? []} />
          </>
        ) : null}
        {progress.error ? <Txt variant="bodySmall">{progress.error.message}</Txt> : null}
      </Card>

      <NextMeal rec={rec.data} loading={rec.isLoading} />

      <View testID="tools" style={{ gap: space.sm }}>
        <Label>Tools</Label>
        <View style={styles.actions}>
          <ActionTile testID="tool-plan" icon={CalendarDays} label="Week plan" onPress={() => router.push('/plan')} />
          <ActionTile
            testID="tool-menu"
            icon={UtensilsCrossed}
            label="Menu check"
            onPress={() => router.push('/menu')}
          />
        </View>
        <View style={styles.actions}>
          <ActionTile testID="tool-vk" icon={Leaf} label="Vitamin K" onPress={() => router.push('/vitamin-k')} />
          <ActionTile
            testID="tool-report"
            icon={FileText}
            label="Weekly report"
            onPress={() => router.push('/report')}
          />
        </View>
        <View style={styles.actions}>
          <ActionTile testID="tool-cook" icon={ChefHat} label="Cook now" onPress={() => router.push('/cook')} />
          <ActionTile testID="tool-story" icon={Sparkles} label="My week" onPress={() => router.push('/story')} />
        </View>
      </View>

      <View style={styles.tiles}>
        <StatTile
          testID="stat-sleep"
          icon={Moon}
          color={colors.sleep}
          label="Sleep"
          value={day?.sleep_min != null ? formatMinutes(day.sleep_min) : null}
          onPress={() => router.push('/progress')}
        />
        <StatTile
          testID="stat-steps"
          icon={Footprints}
          color={colors.food}
          label="Steps"
          value={day?.steps != null ? day.steps.toLocaleString('en-US') : null}
          onPress={() => router.push('/progress')}
        />
        <StatTile
          testID="stat-weight"
          icon={Scale}
          color={colors.twin}
          label={change === null ? 'Weight' : `${change > 0 ? '+' : ''}${change.toFixed(1)} kg, 7 days`}
          value={lastWeight ? `${lastWeight.value_kg} kg` : null}
          onPress={() => router.push('/progress')}
        />
      </View>

      <QuickAdd />

      {records.data?.length ? (
        <Card testID="today-records">
          <Label>Recorded today</Label>
          {records.data.map((r) => (
            <RecordRow
              key={r.record_id}
              record={r}
              onPress={() => router.push({ pathname: '/records/[id]', params: { id: r.record_id } })}
            />
          ))}
        </Card>
      ) : null}

      {health.isError ? (
        <ApiStatusCard
          health={health.data}
          isLoading={health.isLoading}
          isError={health.isError}
          onRetry={() => health.refetch()}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    width: minTouch,
    height: minTouch,
    borderRadius: minTouch / 2,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: space.sm },
  rings: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tiles: { flexDirection: 'row', gap: space.sm },
  next: {
    padding: space.md,
    gap: space.sm,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.twin,
    backgroundColor: colors.surface,
  },
  nextHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: {
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.twin,
  },
  chipWarn: { borderColor: colors.safety, backgroundColor: colors.safetySoft },
  chipNeutral: { borderColor: colors.grey },
});

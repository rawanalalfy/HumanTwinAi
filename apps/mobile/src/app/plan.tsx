import type { MealPlan, PlanSlot } from '@humantwin/api-client';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button, Choice, FormError, Notice, Pill } from '@/components/form';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import type { ApiFailure } from '@/lib/api';
import { formatGrams, plannedCount, shoppingGroups, useLatestPlan, useMakePlan } from '@/lib/extras';
import { describeNutrient, findNutrient, localIso, mealTypeLabel, shortName } from '@/lib/meals';
import { useIdempotencyKey } from '@/lib/queries';
import { CHECK_LABEL, FIX, RESULT_LABEL, resultTone } from '@/lib/recommend';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const LENGTHS = [
  { value: '3', label: '3 days' },
  { value: '7', label: '7 days' },
] as const;

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

export default function WeekPlanScreen() {
  const latest = useLatestPlan();
  const make = useMakePlan();
  const k = useIdempotencyKey();
  const [days, setDays] = useState<'3' | '7'>('7');
  const [tab, setTab] = useState<'meals' | 'shopping'>('meals');
  const plan = make.data?.plan_id === latest.data?.plan_id ? (latest.data ?? make.data) : (latest.data ?? null);
  const working = make.isPending || plan?.status === 'queued';
  const error = make.error as ApiFailure | null;

  const start = () =>
    make.mutate(
      { body: { local_time: localIso(new Date()), days: Number(days) }, key: k.key },
      { onSuccess: () => k.renew() },
    );

  return (
    <Page intro="Up to a week of catalogue meals, starting tomorrow. Every meal goes through the same checks as a single suggestion, against today's twin.">
      <Card>
        <Choice label="Plan for" options={[...LENGTHS]} value={days} onChange={(v) => v && setDays(v)} />
        <Button testID="make-plan" title={plan ? 'Make a new plan' : 'Make my plan'} onPress={start} busy={working} />
        <FormError message={error?.message} />
      </Card>

      {latest.isLoading ? <Skeleton /> : null}
      {working ? (
        <Card testID="plan-working">
          <ActivityIndicator color={colors.twin} />
          <Txt variant="bodySmall" accessibilityLiveRegion="polite">
            Checking every meal against your allergies, medicines, rules and each day’s limits…
          </Txt>
        </Card>
      ) : plan ? (
        <PlanView plan={plan} tab={tab} setTab={setTab} onRemake={start} />
      ) : null}
    </Page>
  );
}

function PlanView({
  plan,
  tab,
  setTab,
  onRemake,
}: {
  plan: MealPlan;
  tab: 'meals' | 'shopping';
  setTab: (t: 'meals' | 'shopping') => void;
  onRemake: () => void;
}) {
  const router = useRouter();
  if (plan.status === 'needs_information' || plan.status === 'failed') {
    const fix = plan.fix && plan.fix in FIX ? FIX[plan.fix as keyof typeof FIX] : null;
    return (
      <Card testID={`plan-${plan.status}`}>
        <Txt variant="heading">
          {plan.status === 'failed' ? 'The plan did not finish' : 'Some information is missing'}
        </Txt>
        <Notice tone="warn">{plan.message ?? ''}</Notice>
        {fix ? <Button kind="secondary" title={fix.label} onPress={() => router.push(fix.href)} /> : null}
      </Card>
    );
  }
  const { planned, slots } = plannedCount(plan);
  return (
    <>
      {plan.outdated ? (
        <Card testID="plan-outdated">
          <Notice tone="warn">
            {`This plan was made on twin version ${plan.twin_version}; your twin is now version ${plan.current_twin_version}. Make a new plan so every meal is checked again.`}
          </Notice>
          <Button kind="secondary" title="Make a new plan" onPress={onRemake} />
        </Card>
      ) : null}
      <Card testID="plan-summary">
        <Label>Your plan</Label>
        <Txt variant="heading">{`${planned} of ${slots} meals planned`}</Txt>
        <Txt variant="caption">{`From ${weekday(plan.start_date)} · checked on twin version ${plan.twin_version}`}</Txt>
        {plan.message ? <Txt variant="bodySmall">{plan.message}</Txt> : null}
        <View style={styles.tabs} accessibilityRole="tablist">
          {(['meals', 'shopping'] as const).map((t) => (
            <Pressable
              key={t}
              testID={`plan-tab-${t}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              style={[styles.tab, tab === t && styles.tabOn]}>
              <Txt
                variant="bodySmall"
                style={{ color: tab === t ? colors.surface : colors.ink, fontFamily: fonts.bodySemi }}>
                {t === 'meals' ? 'Meals' : `Shopping list (${plan.shopping.length})`}
              </Txt>
            </Pressable>
          ))}
        </View>
      </Card>

      {tab === 'meals' ? (
        plan.days.map((d) => (
          <Card key={d.date} testID={`plan-day-${d.date}`}>
            <Txt variant="heading">{weekday(d.date)}</Txt>
            {d.slots.map((s) => (
              <SlotRow key={s.meal_type} slot={s} />
            ))}
            <Txt variant="caption">
              {['energy_kcal', 'protein', 'fibre', 'sodium']
                .map((key) => findNutrient(d.nutrients, key))
                .filter((n) => n !== undefined)
                .map((n) => `${n.label} ${describeNutrient(n)}`)
                .join(' · ')}
              {' · planned meals only: snacks and drinks are not planned'}
            </Txt>
          </Card>
        ))
      ) : (
        <Card testID="shopping">
          {shoppingGroups(plan.shopping).map((g) => (
            <View key={g.category} style={{ gap: space.xs }}>
              <Label>{g.category}</Label>
              {g.rows.map((r) => (
                <View
                  key={r.food_id}
                  style={styles.shopRow}
                  accessible
                  accessibilityLabel={`${r.name}, ${formatGrams(r.grams)}`}>
                  <Txt variant="bodySmall" style={{ flex: 1 }}>
                    {shortName(r.name)}
                  </Txt>
                  <Txt variant="bodySmall" style={{ fontFamily: fonts.bodySemi }}>
                    {formatGrams(r.grams)}
                  </Txt>
                </View>
              ))}
            </View>
          ))}
          <Txt variant="caption">
            Grams are the amounts in the meals as eaten; some foods are cooked weights, so buy a little less raw rice or
            pasta than shown.
          </Txt>
        </Card>
      )}
    </>
  );
}

function SlotRow({ slot }: { slot: PlanSlot }) {
  const [open, setOpen] = useState(false);
  const energy = slot.meal ? findNutrient(slot.meal.nutrients, 'energy_kcal') : undefined;
  return (
    <Pressable
      testID={`slot-${slot.meal_type}`}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen(!open)}
      style={styles.slot}>
      <Txt variant="caption" style={styles.slotType}>
        {mealTypeLabel(slot.meal_type)}
      </Txt>
      {slot.meal ? (
        <>
          <Txt variant="body" style={{ fontFamily: fonts.bodySemi }}>
            {slot.meal.name}
          </Txt>
          <Txt variant="caption">
            {`${energy ? describeNutrient(energy) : 'energy unknown'} · ${slot.meal.items.length} foods${
              slot.meal.reviewed ? '' : ' · recipe not reviewed by a dietitian'
            }`}
          </Txt>
        </>
      ) : (
        <Txt variant="bodySmall" style={{ color: colors.safetyText }}>
          {slot.message ?? 'No meal passed every check.'}
        </Txt>
      )}
      {open ? (
        <View style={{ gap: space.xs }}>
          <View style={styles.pills}>
            {slot.checks.map((c) => (
              <Pill
                key={c.check_type}
                text={`${CHECK_LABEL[c.check_type as keyof typeof CHECK_LABEL] ?? c.check_type}: ${RESULT_LABEL[c.result]}`}
                tone={resultTone(c.result)}
              />
            ))}
          </View>
          {slot.meal?.items.map((i) => (
            <Txt key={i.food_id} variant="caption">{`${shortName(i.name)} · ${formatGrams(i.grams)}`}</Txt>
          ))}
          {slot.reasons.map((r) => (
            <Txt key={r} variant="caption">
              {r}
            </Txt>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: space.sm },
  tab: {
    flex: 1,
    minHeight: minTouch,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabOn: { backgroundColor: colors.twin, borderColor: colors.twin },
  slot: { gap: 2, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border, minHeight: minTouch },
  slotType: { textTransform: 'uppercase', letterSpacing: 1, color: colors.twinText },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  shopRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
});

/**
 * The day's meals under the rings: one row per meal type, so the person sees where the totals came from.
 * A type with nothing logged says so; it is never shown as 0 kcal (unknown is not zero).
 */
import type { Meal } from '@humantwin/api-client';
import { useRouter } from 'expo-router';
import { Apple, Coffee, Plus, Salad, Soup, UtensilsCrossed, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Txt } from '@/components/ui';
import { describeNutrient, findNutrient, mealClock, shortName, type MealType } from '@/lib/meals';
import { colors, fonts, minTouch, space } from '@/theme/tokens';

type Slot = { type: MealType | null; label: string; icon: LucideIcon };

export const SLOTS: Slot[] = [
  { type: 'breakfast', label: 'Breakfast', icon: Coffee },
  { type: 'lunch', label: 'Lunch', icon: Salad },
  { type: 'dinner', label: 'Dinner', icon: Soup },
  { type: 'snack', label: 'Snack', icon: Apple },
];
const OTHER: Slot = { type: null, label: 'Other', icon: UtensilsCrossed };

/** The meals of each slot in time order; "Other" only when a meal has no type. */
export function bySlot(meals: Meal[]): { slot: Slot; meals: Meal[] }[] {
  const sorted = [...meals].sort((a, b) => a.meal_time.localeCompare(b.meal_time));
  const known = new Set<string>(SLOTS.map((s) => s.type as string));
  const rows = SLOTS.map((slot) => ({ slot, meals: sorted.filter((m) => m.meal_type === slot.type) }));
  const other = sorted.filter((m) => !m.meal_type || !known.has(m.meal_type));
  return other.length ? [...rows, { slot: OTHER, meals: other }] : rows;
}

const mealLine = (m: Meal) => {
  const names = m.items.map((i) => shortName(i.name));
  const foods = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  const energy = findNutrient(m.totals.nutrients, 'energy_kcal');
  return { foods: foods || 'No foods', energy: energy ? describeNutrient(energy) : 'energy unknown' };
};

export function TodayMeals({ meals }: { meals: Meal[] }) {
  const router = useRouter();
  return (
    <View testID="today-meals" style={styles.list}>
      {bySlot(meals).map(({ slot, meals: mine }) => {
        const Icon = slot.icon;
        const done = mine.length > 0;
        return (
          <View key={slot.label} testID={`slot-${slot.label.toLowerCase()}`} style={styles.row}>
            <View style={[styles.badge, done && styles.badgeDone]}>
              <Icon color={done ? colors.surface : colors.twinText} size={18} strokeWidth={2} />
            </View>
            <View style={styles.body}>
              <Txt variant="bodySmall" style={styles.title}>
                {slot.label}
              </Txt>
              {done ? (
                mine.map((m) => {
                  const line = mealLine(m);
                  return (
                    <Pressable
                      key={m.meal_id}
                      testID={`today-meal-${m.meal_id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${slot.label} at ${mealClock(m)}: ${line.foods}, ${line.energy}`}
                      onPress={() => router.push({ pathname: '/meals/[id]', params: { id: m.meal_id } })}
                      style={styles.meal}>
                      <Txt variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                        {`${mealClock(m)} · ${line.foods}`}
                      </Txt>
                      <Txt variant="caption" style={styles.kcal}>
                        {line.energy}
                      </Txt>
                    </Pressable>
                  );
                })
              ) : (
                <Txt variant="caption">Not logged yet</Txt>
              )}
            </View>
            {slot.type ? (
              <Pressable
                testID={`add-${slot.type}`}
                accessibilityRole="button"
                accessibilityLabel={`Add ${slot.label.toLowerCase()}`}
                hitSlop={8}
                onPress={() => router.push({ pathname: '/meals/add', params: { meal_type: slot.type as string } })}
                style={({ pressed }) => [styles.add, pressed && { opacity: 0.7 }]}>
                <Plus color={colors.twinText} size={18} strokeWidth={2.4} />
              </Pressable>
            ) : (
              <View style={styles.addSpace} />
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: minTouch },
  badge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  badgeDone: { backgroundColor: colors.twin, borderColor: colors.twin },
  body: { flex: 1, gap: 2 },
  title: { color: colors.ink, fontFamily: fonts.bodySemi },
  meal: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 24 },
  kcal: { color: colors.twinText, fontFamily: fonts.bodySemi },
  add: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.twin,
  },
  addSpace: { width: 36 },
});

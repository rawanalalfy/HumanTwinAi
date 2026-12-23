/**
 * Cook with what I have: tick the kitchen, see the catalogue meals it is enough for and those one ingredient short.
 * Only meals that pass every check are offered; the others are listed with their reason and a way to fix the plate.
 */
import type { CookMeal, Profile } from '@humantwin/api-client';
import { useRouter } from 'expo-router';
import { Check, ShoppingBasket } from 'lucide-react-native';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { Button, Field, FormError, Notice, SavedNote } from '@/components/form';
import { TotalsSummary } from '@/components/meal';
import { CheckChips, FixLink, Section } from '@/components/recommendation';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import { setMealDraft } from '@/lib/draft';
import { haptic } from '@/lib/haptics';
import {
  MAX_LISTED,
  buyOne,
  listedShelves,
  plainName,
  rememberFoods,
  shelfGroups,
  shelves,
  useCook,
  useKitchen,
  type Shelf,
} from '@/lib/plate';
import { useProfile, useSaveProfile } from '@/lib/queries';
import { FIX } from '@/lib/recommend';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Meal({ meal, version }: { meal: CookMeal; version: number }) {
  const router = useRouter();
  const cook = () => {
    setMealDraft({
      meal_type: null,
      when: new Date(),
      by: 'Cook with what I have',
      items: meal.items.map((i) => ({ food_id: i.food_id, name: i.name, fdc_id: i.fdc_id, grams: i.grams })),
    });
    router.push('/meals/add');
  };
  return (
    <Section title={meal.name} testID="cook-meal">
      {meal.name_ar ? <Txt variant="caption">{meal.name_ar}</Txt> : null}
      <Txt variant="bodySmall">{meal.items.map((i) => `${plainName(i.name)} ${i.grams} g`).join(' · ')}</Txt>
      <TotalsSummary totals={meal.totals} />
      <CheckChips checks={meal.checks} />
      <Txt variant="caption">{`Checked on version ${version} of your twin`}</Txt>
      <Button kind="secondary" title="I made it: log this meal" onPress={cook} />
    </Section>
  );
}

/** One group of the kitchen, folded until it is opened or searched. */
function Group({
  title,
  shelves: list,
  have,
  open,
  onToggle,
}: {
  title: string;
  shelves: Shelf[];
  have: Set<string>;
  open: boolean;
  onToggle: (name: string) => void;
}) {
  const chips = (
    <View style={styles.chips}>
      {list.map((s) => {
        const on = have.has(s.name);
        return (
          <Pressable
            key={s.name}
            testID={`food-${s.name}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={s.name}
            onPress={() => onToggle(s.name)}
            style={[styles.chip, on && styles.chipOn]}>
            {on ? <Check color={colors.surface} size={16} strokeWidth={3} /> : null}
            <Txt variant="caption" style={{ color: on ? colors.surface : colors.ink, fontFamily: fonts.bodySemi }}>
              {s.name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
  const ticked = list.filter((s) => have.has(s.name)).length;
  if (open)
    return (
      <View style={{ gap: space.xs }}>
        <Txt variant="caption">{title}</Txt>
        {chips}
      </View>
    );
  return (
    <Section title={ticked ? `${title} · ${ticked} ticked` : title} testID={`group-${title}`}>
      {chips}
    </Section>
  );
}

function KitchenPicker({ all, profile }: { all: Shelf[]; profile: Profile }) {
  const router = useRouter();
  const cook = useCook();
  const listed = (profile.preferences.availability ?? []).map((x) => x.value);
  const save = useSaveProfile();
  const [have, setHave] = useState(() => new Set(listedShelves(all, listed)));
  const [search, setSearch] = useState('');
  const [version, setVersion] = useState<number | null | undefined>(undefined);
  const out = cook.data;

  const toggle = (name: string) => {
    haptic.choose();
    const next = new Set(have);
    if (!next.delete(name)) next.add(name);
    setHave(next);
    setVersion(undefined);
    cook.reset(); // the answer below belonged to the kitchen as it was
  };
  const mine = all.filter((s) => have.has(s.name));
  const remembered = rememberFoods(
    listed,
    mine.map((s) => s.name),
  );

  return (
    <>
      <Card>
        <Label>{`In my kitchen · ${have.size}`}</Label>
        <Field label="Find an ingredient" testID="kitchen-search" value={search} onChangeText={setSearch} />
        {shelfGroups(all, search).map((g) => (
          <Group
            key={g.group}
            title={g.group}
            shelves={g.shelves}
            have={have}
            open={Boolean(search.trim())}
            onToggle={toggle}
          />
        ))}
        <Txt variant="caption">Tick oil and spices too if you have them: nothing is assumed.</Txt>
        <Button
          testID="cook-go"
          title="What can I cook?"
          busy={cook.isPending}
          disabled={!have.size}
          onPress={() => {
            Keyboard.dismiss();
            cook.mutate(mine.flatMap((s) => s.ids));
          }}
        />
        <FormError message={cook.error?.message} />
        {remembered.length > listed.length ? (
          <Button
            testID="cook-remember"
            kind="quiet"
            title="Remember these foods"
            busy={save.isPending}
            disabled={remembered.length > MAX_LISTED}
            onPress={() =>
              save
                .mutateAsync({ preferences: { availability: remembered } })
                .then((r) => setVersion(r.twin_version))
                .catch(() => undefined)
            }
          />
        ) : null}
        {remembered.length > MAX_LISTED ? (
          <Txt variant="caption">{`Your profile keeps up to ${MAX_LISTED} foods, so this list is too long to save.`}</Txt>
        ) : null}
        <FormError message={save.error?.message} />
        <SavedNote version={version} />
      </Card>

      {out?.message ? (
        <Card testID="cook-message">
          <Notice tone="warn">{out.message}</Notice>
          {out.fix ? <Button title={FIX[out.fix].label} onPress={() => router.push(FIX[out.fix!].href)} /> : null}
        </Card>
      ) : null}
      {out && !out.message ? (
        <>
          <Card testID="cook-ready">
            <Txt variant="heading">
              {out.ready.length ? `You can cook ${count(out.ready.length, 'meal')} now` : 'No complete meal yet'}
            </Txt>
            {out.ready.length ? null : (
              <Txt variant="bodySmall">
                {out.almost.length
                  ? 'But you are one ingredient away from the meals below.'
                  : 'Tick a few more ingredients and try again.'}
              </Txt>
            )}
            {out.ready.map((m) => (
              <Meal key={m.catalogue_meal_id} meal={m} version={out.twin_version} />
            ))}
          </Card>
          {out.almost.length ? (
            <Card testID="cook-almost">
              <Txt variant="heading">One ingredient away</Txt>
              {buyOne(out.almost).map((b) => (
                <View key={b.name} style={styles.buy}>
                  <View style={styles.buyHead}>
                    <ShoppingBasket color={colors.food} size={20} />
                    <Txt variant="bodySmall" style={{ color: colors.ink, fontFamily: fonts.bodySemi, flex: 1 }}>
                      {`Get ${b.name.toLowerCase()}: ${count(b.meals.length, 'more meal')}`}
                    </Txt>
                  </View>
                  {b.meals.map((m) => (
                    <Meal key={m.catalogue_meal_id} meal={m} version={out.twin_version} />
                  ))}
                </View>
              ))}
            </Card>
          ) : null}
          {out.blocked.length ? (
            <Card testID="cook-blocked">
              <Section title={`Not offered, because of a check (${out.blocked.length})`} testID="cook-blocked-open">
                {out.blocked.map((m) => (
                  <View key={m.catalogue_meal_id} style={{ gap: space.xs }}>
                    <Txt variant="bodySmall" style={{ color: colors.ink }}>
                      {m.name}
                    </Txt>
                    <Txt variant="caption">{m.reason}</Txt>
                    <FixLink mealId={m.catalogue_meal_id} />
                  </View>
                ))}
              </Section>
            </Card>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export default function CookScreen() {
  const kitchen = useKitchen();
  const profile = useProfile();
  const error = kitchen.error ?? profile.error;
  return (
    <Page intro="Tick what is in your kitchen. You will see the meals it is enough for, and what one more ingredient would open.">
      {kitchen.isLoading || profile.isLoading ? <Skeleton rows={6} /> : null}
      {error ? (
        <Card>
          <FormError message={error.message} />
          <Button
            kind="secondary"
            title="Try again"
            onPress={() => {
              void kitchen.refetch();
              void profile.refetch();
            }}
          />
        </Card>
      ) : null}
      {kitchen.data && profile.data ? <KitchenPicker all={shelves(kitchen.data.foods)} profile={profile.data} /> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    borderRadius: radius.chip,
    backgroundColor: colors.surfaceAlt,
  },
  chipOn: { backgroundColor: colors.twin },
  buy: { gap: space.xs, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border },
  buyHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});

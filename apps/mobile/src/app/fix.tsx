/**
 * Fix my plate: the smallest change of amounts with which a meal passes every check. The server tries the changes and
 * runs the same checks as a suggestion on each one; this screen only shows the answer, and says so when there is none.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, FormError, Notice, Pill } from '@/components/form';
import { TotalsSummary } from '@/components/meal';
import { CheckChips, Section } from '@/components/recommendation';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import { WhyMap } from '@/components/whyMap';
import { setMealDraft } from '@/lib/draft';
import { plateRows, useFixPlate, type PlateRow } from '@/lib/plate';
import { colors, fonts, radius, space } from '@/theme/tokens';

function Row({ row }: { row: PlateRow }) {
  const gone = row.after === 0;
  const same = row.after === row.before;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={
        same
          ? `${row.name}: ${row.before} grams, unchanged`
          : gone
            ? `${row.name}: left out`
            : `${row.name}: ${row.after} grams instead of ${row.before}`
      }>
      <View style={styles.rowHead}>
        <Txt
          variant="bodySmall"
          style={[
            { color: colors.ink, flex: 1 },
            gone && { textDecorationLine: 'line-through', color: colors.inkSoft },
          ]}>
          {row.name}
        </Txt>
        <Txt variant="bodySmall" style={!same && { color: colors.twinText, fontFamily: fonts.bodySemi }}>
          {same ? `${row.before} g` : gone ? 'left out' : `${row.before} → ${row.after} g`}
        </Txt>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${row.share * 100}%` }, same && { backgroundColor: colors.border }]} />
      </View>
    </View>
  );
}

export default function FixPlateScreen() {
  const router = useRouter();
  const id = useLocalSearchParams<{ meal?: string }>().meal;
  const fix = useFixPlate(id);
  const r = fix.data;
  const log = () => {
    if (!r) return;
    setMealDraft({
      meal_type: null,
      when: new Date(),
      by: 'Fix my plate',
      items: r.changed_items.map((i) => ({ food_id: i.food_id, name: i.name, fdc_id: i.fdc_id, grams: i.grams })),
    });
    router.push('/meals/add');
  };

  return (
    <Page intro="The smallest change that makes this meal pass. Every change is calculated and checked again; nothing is guessed.">
      {fix.isLoading ? (
        <Card testID="fix-loading">
          <Txt variant="bodySmall">Trying changes, smallest first…</Txt>
          <Skeleton rows={4} />
        </Card>
      ) : null}
      {fix.error || !id ? (
        <Card>
          <FormError message={fix.error?.message ?? 'Choose a meal first.'} />
          {id ? <Button kind="secondary" title="Try again" onPress={() => void fix.refetch()} /> : null}
        </Card>
      ) : null}
      {r ? (
        <>
          <Card testID={`fix-${r.status}`}>
            <Label>{r.meal}</Label>
            <Txt variant="heading">{r.message}</Txt>
            {r.status === 'fixed' ? (
              <>
                <View style={{ gap: space.sm }}>
                  {plateRows(r.items, r.changed_items).map((row, i) => (
                    <Row key={`${row.name}-${i}`} row={row} />
                  ))}
                </View>
                <TotalsSummary totals={r.changed_totals ?? undefined} />
                <CheckChips checks={r.changed_checks} />
                <Txt variant="caption">
                  {`Checked on version ${r.twin_version} of your twin. ${r.tried} change${r.tried === 1 ? '' : 's'} tried, smallest first.`}
                </Txt>
                {r.notes.map((n) => (
                  <Txt key={n} variant="caption">
                    {n}
                  </Txt>
                ))}
                <Button testID="fix-log" title="Log it like this" onPress={log} />
              </>
            ) : (
              <Button kind="secondary" title="Find another meal" onPress={() => router.push('/suggest')} />
            )}
          </Card>
          {r.problems.length ? (
            <Card testID="fix-why">
              <Pill text="As the recipe is" tone="warn" />
              {r.problems.map((p) => (
                <Notice key={p} tone="warn">
                  {p}
                </Notice>
              ))}
              <Section title="See why, as a picture" testID="fix-picture">
                <WhyMap checks={r.checks} items={r.items} twinVersion={r.twin_version} />
              </Section>
            </Card>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.xs },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { height: 8, borderRadius: radius.chip, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.chip, backgroundColor: colors.twin },
});

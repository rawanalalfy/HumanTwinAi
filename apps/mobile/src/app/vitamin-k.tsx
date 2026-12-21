import { useRouter } from 'expo-router';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react-native';
import { View } from 'react-native';

import { DayBars } from '@/components/charts';
import { Button, FormError, Notice, Pill } from '@/components/form';
import { SourceLink } from '@/components/meal';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label, StatTile } from '@/components/viz';
import { useVitaminK } from '@/lib/extras';
import { mealTypeLabel } from '@/lib/meals';
import { colors, space } from '@/theme/tokens';

const day = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });

export default function VitaminKScreen() {
  const router = useRouter();
  const q = useVitaminK(14);
  const v = q.data;
  const fmt = (n: number) => `${Math.round(n)} ${v?.unit ?? 'µg'}`;

  return (
    <Page intro="Some medicine labels say that vitamin K in food may affect the medicine. This page shows how much vitamin K your logged meals had each day, so you and your doctor can see how steady it is.">
      {q.isLoading ? <Skeleton /> : null}
      {q.isError ? (
        <Card>
          <FormError message="The vitamin K page could not be loaded." />
          <Button kind="secondary" title="Try again" onPress={() => void q.refetch()} />
        </Card>
      ) : null}
      {v && !v.applies ? (
        <Card testID="vk-not-applies">
          <Txt variant="heading">Not needed for you now</Txt>
          <Txt variant="bodySmall">{v.reason ?? ''}</Txt>
          <Button kind="secondary" title="Open your medicines" onPress={() => router.push('/medications')} />
        </Card>
      ) : null}
      {v?.applies ? (
        <>
          <Card testID="vk-labels">
            <Label>What the label says</Label>
            {v.labels.map((l) => (
              <View key={l.medication} style={{ gap: space.xs }}>
                <Txt variant="bodySmall">{`${l.medication}: “${l.text}”`}</Txt>
                <SourceLink url={l.source_url} label={`DailyMed label: ${l.medication}`} />
              </View>
            ))}
            <Txt variant="caption">
              The app gives no target and never says to change a medicine. Talk to your doctor or pharmacist about your
              diet.
            </Txt>
          </Card>

          <Card testID="vk-chart">
            <DayBars
              title="Vitamin K per day"
              bars={v.days.map((d) => ({ day: d.date, value: d.value, complete: d.complete }))}
              format={fmt}
            />
            <Txt variant="caption">
              A hollow bar means some foods have no vitamin K value, so the day had at least that much. A dash is a day
              with no meals logged: unknown, not zero.
            </Txt>
          </Card>

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <StatTile
              testID="vk-lowest"
              icon={ArrowDown}
              label="Lowest day"
              value={v.spread.lowest === null ? null : fmt(v.spread.lowest)}
              color={colors.food}
            />
            <StatTile
              testID="vk-median"
              icon={Minus}
              label="Middle day"
              value={v.spread.median === null ? null : fmt(v.spread.median)}
              color={colors.twin}
            />
            <StatTile
              testID="vk-highest"
              icon={ArrowUp}
              label="Highest day"
              value={v.spread.highest === null ? null : fmt(v.spread.highest)}
              color={colors.safety}
            />
          </View>
          <Txt variant="caption">{`From ${v.spread.days_counted} day${v.spread.days_counted === 1 ? '' : 's'} whose vitamin K is fully known, out of 14.`}</Txt>

          {v.level ? (
            <Card testID="vk-high-meals">
              <Label>Meals high in vitamin K</Label>
              <Txt variant="caption">
                {`“High” is the food-label level: ${fmt(v.level.high)} or more in one meal (${v.level.name}). It is not a limit for you.`}
              </Txt>
              {v.days.flatMap((d) => d.meals.filter((m) => m.high).map((m) => ({ d, m }))).length === 0 ? (
                <Txt variant="bodySmall">None in the last 14 days.</Txt>
              ) : (
                v.days.flatMap((d) =>
                  d.meals
                    .filter((m) => m.high)
                    .map((m) => (
                      <View key={m.meal_id} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                        <Pill text={fmt(m.value ?? 0)} tone="warn" />
                        <Txt variant="bodySmall" style={{ flex: 1 }}>
                          {`${day(d.date)} · ${mealTypeLabel(m.meal_type)}${m.top_food ? ` · mostly ${m.top_food.split(',')[0]}` : ''}`}
                        </Txt>
                      </View>
                    )),
                )
              )}
              <Notice>Only meals you logged are counted.</Notice>
            </Card>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

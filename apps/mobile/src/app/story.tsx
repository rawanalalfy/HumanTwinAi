/** The week as a story: full-screen cards over the hologram. Tap right or left, or swipe. It never moves by itself. */
import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, FormError } from '@/components/form';
import { HoloFigure } from '@/components/HoloPair';
import { Skeleton, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { weekRange } from '@/lib/extras';
import { haptic } from '@/lib/haptics';
import { useMeals, useProgress, useTwinVersions } from '@/lib/queries';
import { storyCards } from '@/lib/story';
import { colors, minTouch, space } from '@/theme/tokens';

const SWIPE = 40;

export default function StoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [{ start, end }] = useState(() => weekRange(new Date()));
  const progress = useProgress(start, end);
  const meals = useMeals(start, end);
  const versions = useTwinVersions();
  const [at, setAt] = useState(0);
  const [width, setWidth] = useState(1);
  const from = useRef(0);

  const failed = progress.isError || meals.isError || versions.isError;
  const cards =
    progress.data && meals.data && versions.data
      ? storyCards({
          name: user?.name ?? null,
          start,
          end,
          progress: progress.data,
          meals: meals.data,
          versions: versions.data,
        })
      : null;
  const card = cards?.[Math.min(at, cards.length - 1)];

  const go = (by: 1 | -1) => {
    if (!cards) return;
    const next = Math.max(0, Math.min(cards.length - 1, at + by));
    if (next !== at) haptic.choose();
    setAt(next);
  };
  const release = (e: GestureResponderEvent) => {
    const moved = e.nativeEvent.pageX - from.current;
    if (Math.abs(moved) > SWIPE) go(moved < 0 ? 1 : -1);
    else go(e.nativeEvent.pageX > width / 3 ? 1 : -1);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.bars} accessible accessibilityLabel={cards ? `Card ${at + 1} of ${cards.length}` : 'Loading'}>
        {(cards ?? []).map((c, i) => (
          <View key={c.key} style={[styles.bar, i <= at && { backgroundColor: colors.twin }]} />
        ))}
      </View>
      <Pressable
        testID="story-close"
        accessibilityRole="button"
        accessibilityLabel="Close the story"
        onPress={() => router.back()}
        style={styles.close}>
        <X color={colors.ink} size={24} />
      </Pressable>

      {failed ? (
        <View style={styles.words}>
          <FormError message="Your week could not be loaded. Try again in a moment." />
        </View>
      ) : !card ? (
        <View style={styles.words}>
          <Skeleton rows={4} />
        </View>
      ) : (
        <>
          <View
            testID="story-stage"
            style={{ flex: 1 }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              from.current = e.nativeEvent.pageX;
            }}
            onResponderRelease={release}>
            <View style={styles.figure} pointerEvents="none">
              <HoloFigure lit={card.lit} emphasis height={340} />
            </View>
            <View style={styles.words} pointerEvents="none" testID={`story-${card.key}`}>
              <Txt variant="caption" style={{ color: colors.twinText }}>
                {card.label}
              </Txt>
              <Txt variant="display" accessibilityLiveRegion="polite">
                {card.big}
              </Txt>
              <Txt variant="body">{card.text}</Txt>
              {card.note ? <Txt variant="caption">{card.note}</Txt> : null}
            </View>
          </View>
          <View style={styles.nav}>
            <View style={{ flex: 1 }}>
              <Button testID="story-back" kind="quiet" title="Back" disabled={at === 0} onPress={() => go(-1)} />
            </View>
            <View style={{ flex: 2 }}>
              {card.key === 'end' ? (
                <Button testID="story-report" title="Open the report" onPress={() => router.replace('/report')} />
              ) : (
                <Button testID="story-next" title="Next" onPress={() => go(1)} />
              )}
            </View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  bars: { flexDirection: 'row', gap: space.xs, paddingHorizontal: space.md, paddingTop: space.sm },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt },
  close: {
    width: minTouch,
    height: minTouch,
    marginLeft: space.sm, // the top right is where Expo Go puts its own button
    alignItems: 'center',
    justifyContent: 'center',
  },
  figure: { alignItems: 'center' },
  words: { gap: space.sm, paddingHorizontal: space.lg },
  nav: { flexDirection: 'row', gap: space.sm, padding: space.md },
});

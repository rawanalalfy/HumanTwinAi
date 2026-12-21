/**
 * Twin time machine (FR35): slide through every version of the twin. The hologram lights the parts that version
 * changed (stomach: meals, arms: lab results, head: sleep and stress, legs: steps and exercise, whole body: the
 * person's profile, allergies, medicines and goals). The figure never changes shape; the list below says exactly what
 * changed, with links to the records behind it. Older versions never change.
 */
import type { TwinVersion } from '@humantwin/api-client';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { FormError } from '@/components/form';
import { HoloFigure } from '@/components/HoloPair';
import { VersionCard } from '@/components/twin';
import { Card, Page, Skeleton, Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import { PARTS, type PartId } from '@/lib/body/parts';
import { litParts } from '@/lib/body/timeline';
import { haptic } from '@/lib/haptics';
import { useTwinVersions } from '@/lib/queries';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const PART_NAME: Record<PartId, string> = {
  head: 'Head · sleep and stress',
  torso: 'Stomach · meals',
  arms: 'Arms · lab results',
  legs: 'Legs · steps and exercise',
  body: 'Whole body · you, allergies, medicines, goals',
};
const STEP_MS = 900;

export default function TwinTimeMachineScreen() {
  const versions = useTwinVersions();
  // the server lists the newest first; the slider runs from the first version to the current one
  const list: TwinVersion[] = [...(versions.data ?? [])].reverse();
  return (
    <Page>
      {versions.isLoading ? <Skeleton rows={4} /> : null}
      <FormError message={versions.error?.message} />
      {versions.data?.length === 0 ? (
        <Txt variant="body">No versions yet. Save your profile to create version 1.</Txt>
      ) : null}
      {list.length ? <TimeMachine list={list} /> : null}
    </Page>
  );
}

function TimeMachine({ list }: { list: TwinVersion[] }) {
  const last = list.length - 1;
  const [at, setAt] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [width, setWidth] = useState(1);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const v = list[Math.min(at, last)];
  const lit = litParts(v);

  const go = (i: number) => {
    const next = Math.max(0, Math.min(last, i));
    if (next !== at) haptic.choose();
    setAt(next);
  };
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setPlaying(false);
  };
  const play = () => {
    if (playing) return stop();
    setPlaying(true);
    let i = at >= last ? 0 : at;
    setAt(i);
    timer.current = setInterval(() => {
      i += 1;
      if (i > last) return stop();
      setAt(i);
    }, STEP_MS);
  };
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  const scrub = (e: GestureResponderEvent) => {
    stop();
    go(Math.round((e.nativeEvent.locationX / width) * last));
  };
  const share = last ? (at / last) * 100 : 100;

  return (
    <View style={{ gap: space.md }}>
      <Card style={{ alignItems: 'center' }}>
        <HoloFigure lit={lit} emphasis height={300} />
        <Txt variant="title" testID="tm-version" accessibilityLiveRegion="polite">
          Version {v.version}
          {at === last ? ' · now' : ''}
        </Txt>
        <Txt variant="caption">
          {new Date(v.created_at).toLocaleString(undefined, {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}{' '}
          · {v.reason ?? 'Change'}
        </Txt>
      </Card>

      <View style={{ gap: space.sm }}>
        <View
          testID="tm-track"
          style={styles.track}
          onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => true}
          onResponderGrant={scrub}
          onResponderMove={scrub}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Twin version"
          accessibilityValue={{ text: `Version ${v.version}, ${at + 1} of ${list.length}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => go(at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}>
          <View style={styles.rail} />
          <View style={[styles.railOn, { width: `${share}%` }]} />
          <View style={[styles.knob, { left: `${share}%` }]} />
        </View>
        <View style={styles.ends}>
          <Txt variant="caption">Version {list[0].version}</Txt>
          <Txt variant="caption">Version {list[last].version}</Txt>
        </View>
        <View style={styles.controls}>
          <Round
            testID="tm-prev"
            label="Previous version"
            disabled={at === 0}
            onPress={() => {
              stop();
              go(at - 1);
            }}>
            <ChevronLeft color={at === 0 ? colors.grey : colors.twinText} size={24} />
          </Round>
          <Round testID="tm-play" label={playing ? 'Pause' : 'Play every version'} primary onPress={play}>
            {playing ? <Pause color={colors.surface} size={24} /> : <Play color={colors.surface} size={24} />}
          </Round>
          <Round
            testID="tm-next"
            label="Next version"
            disabled={at === last}
            onPress={() => {
              stop();
              go(at + 1);
            }}>
            <ChevronRight color={at === last ? colors.grey : colors.twinText} size={24} />
          </Round>
        </View>
      </View>

      <Card testID="tm-parts">
        <Label>Lit in this version</Label>
        {PARTS.filter((p) => lit[p]).map((p) => (
          <View key={p} style={styles.partRow}>
            <View style={styles.dot} />
            <Txt variant="bodySmall" style={{ color: colors.ink, fontFamily: fonts.bodyMedium }}>
              {PART_NAME[p]}
            </Txt>
          </View>
        ))}
        {!PARTS.some((p) => lit[p]) ? <Txt variant="bodySmall">Nothing recorded changed in this version.</Txt> : null}
        <Txt variant="caption">
          The figure is the same for everybody and never changes shape. Lit parts only show where this version’s changes
          belong.
        </Txt>
      </Card>

      <VersionCard version={v} current={at === last} />
    </View>
  );
}

function Round({
  children,
  label,
  onPress,
  disabled = false,
  primary = false,
  testID,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.round, primary && styles.roundPrimary, pressed && { opacity: 0.8 }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { height: minTouch, justifyContent: 'center', marginHorizontal: 13 },
  rail: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt },
  railOn: { position: 'absolute', height: 6, borderRadius: 3, backgroundColor: colors.twin },
  knob: {
    position: 'absolute',
    width: 26,
    height: 26,
    marginLeft: -13,
    borderRadius: 13,
    backgroundColor: colors.ink,
    borderWidth: 3,
    borderColor: colors.twin,
  },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: space.lg },
  round: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundPrimary: { backgroundColor: colors.twinText, borderColor: colors.twinText },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: radius.chip, backgroundColor: colors.twin },
});

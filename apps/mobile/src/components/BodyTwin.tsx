/**
 * The hologram twin at the top of the Twin tab (INC-08 part 1). Drag to turn it, tap a part to see your own records for
 * that part. The shape is the same for everybody and never changes with data: colour says only whether a part has
 * records. Buttons under the body do the same as tapping, for screen readers and for anyone who prefers them.
 */
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import * as THREE from 'three';

import { Button, Pill } from '@/components/form';
import { Txt } from '@/components/ui';
import { PARTS, badges, buildParts, type PartId } from '@/lib/body/parts';
import { buildBody, dispose, paint, pick, tick, type BodyScene } from '@/lib/body/scene';
import { haptic } from '@/lib/haptics';
import { localDate } from '@/lib/meals';
import { useMedications, useProfile, useProgress } from '@/lib/queries';
import { colors, fonts, minTouch, radius, space } from '@/theme/tokens';

const HEIGHT = 380;
const FRAME_MS = 1000 / 30; // 30 frames a second is smooth enough and kinder to the battery

/** three.js asks for a canvas; on the phone there is only the GL context, so it gets a stand-in. */
function canvasFor(gl: ExpoWebGLRenderingContext) {
  return {
    width: gl.drawingBufferWidth,
    height: gl.drawingBufferHeight,
    style: {},
    clientHeight: gl.drawingBufferHeight,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    getContext: () => gl,
  } as unknown as HTMLCanvasElement;
}

export function BodyTwin() {
  const router = useRouter();
  const [today] = useState(() => new Date());
  const end = localDate(today);
  const start = localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6));
  const progress = useProgress(start, end);
  const profile = useProfile();
  const meds = useMedications();
  const data = { today: end, progress: progress.data, profile: profile.data, medications: meds.data };
  const parts = useMemo(() => buildParts(data), [data.progress, data.profile, end]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks = badges(data);
  const [selected, setSelected] = useState<PartId | null>(null);

  const scene = useRef<BodyScene | null>(null);
  const live = useRef({ active: true, still: false, turn: 0.4, spinUntil: 0, size: { w: 1, h: 1 } });
  const touch = useRef({ x: 0, y: 0, moved: 0, startTurn: 0 });

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((on) => (live.current.still = on));
  }, []);
  useFocusEffect(
    useCallback(() => {
      live.current.active = true;
      return () => {
        live.current.active = false; // nothing is drawn while another screen is open
      };
    }, []),
  );
  const recorded = Object.fromEntries(PARTS.map((p) => [p, parts[p].recorded])) as Record<PartId, boolean>;
  useEffect(() => {
    if (scene.current) paint(scene.current, recorded, selected);
  });

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    const renderer = new THREE.WebGLRenderer({ canvas: canvasFor(gl), context: gl, alpha: true });
    renderer.setPixelRatio(1);
    renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
    renderer.setClearColor(0x000000, 0);
    const b = buildBody(gl.drawingBufferWidth / gl.drawingBufferHeight);
    scene.current = b;
    paint(b, recorded, selected);
    const t0 = Date.now();
    let last = 0;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const now = Date.now();
      if (!live.current.active || now - last < FRAME_MS) return;
      last = now;
      const t = (now - t0) / 1000;
      if (!live.current.still && now > live.current.spinUntil) live.current.turn += 0.006;
      tick(b, live.current.still ? 0 : t, live.current.turn);
      renderer.render(b.scene, b.camera);
      gl.endFrameEXP();
    };
    loop();
    cleanup.current = () => {
      cancelAnimationFrame(frame);
      dispose(b);
      renderer.dispose();
      scene.current = null;
    };
  };
  const cleanup = useRef<() => void>(() => undefined);
  useEffect(() => () => cleanup.current(), []);

  const grant = (e: GestureResponderEvent) => {
    touch.current = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, moved: 0, startTurn: live.current.turn };
  };
  const move = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.locationX - touch.current.x;
    touch.current.moved = Math.max(
      touch.current.moved,
      Math.abs(dx),
      Math.abs(e.nativeEvent.locationY - touch.current.y),
    );
    live.current.turn = touch.current.startTurn + dx * 0.012;
    live.current.spinUntil = Date.now() + 5000; // stay where the person turned it for a while
  };
  const release = (e: GestureResponderEvent) => {
    if (touch.current.moved > 8 || !scene.current) return;
    const { w, h } = live.current.size;
    const hit = pick(scene.current, (e.nativeEvent.locationX / w) * 2 - 1, -((e.nativeEvent.locationY / h) * 2 - 1));
    if (hit) haptic.choose();
    setSelected(hit === selected ? null : hit);
  };

  const info = selected ? parts[selected] : null;
  return (
    <View style={{ gap: space.md }}>
      <View
        style={styles.stage}
        testID="body-twin"
        onLayout={(e) => (live.current.size = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        accessible={false}>
        <View
          style={StyleSheet.absoluteFill}
          onStartShouldSetResponder={() => true}
          onResponderTerminationRequest={() => true}
          onResponderGrant={grant}
          onResponderMove={move}
          onResponderRelease={release}
          importantForAccessibility="no-hide-descendants">
          <GLView style={StyleSheet.absoluteFill} onContextCreate={onContextCreate} />
        </View>
        <View style={styles.marks} pointerEvents="box-none">
          {marks.allergies ? (
            <Pressable accessibilityRole="button" onPress={() => router.push('/profile/allergies')} style={styles.mark}>
              <Txt variant="caption" style={styles.markText}>
                {marks.allergies}
              </Txt>
            </Pressable>
          ) : null}
          {marks.medicines ? (
            <Pressable accessibilityRole="button" onPress={() => router.push('/medications')} style={styles.mark}>
              <Txt variant="caption" style={styles.markText}>
                {marks.medicines}
              </Txt>
            </Pressable>
          ) : null}
        </View>
        <Txt variant="caption" style={styles.hint} pointerEvents="none">
          Drag to turn · tap a part
        </Txt>
      </View>

      <View style={styles.choices} accessibilityRole="tablist">
        {PARTS.map((p) => (
          <Pressable
            key={p}
            testID={`part-${p}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: selected === p }}
            accessibilityLabel={`${parts[p].title}: ${parts[p].recorded ? 'has records' : 'not recorded'}`}
            onPress={() => setSelected(selected === p ? null : p)}
            style={[styles.choice, selected === p && styles.choiceOn]}>
            <View style={[styles.dot, { backgroundColor: parts[p].recorded ? colors.twin : colors.border }]} />
            <Txt variant="caption" style={{ color: colors.ink, fontFamily: fonts.bodySemi }}>
              {parts[p].title}
            </Txt>
          </Pressable>
        ))}
      </View>

      {info ? (
        <View style={styles.info} testID={`part-info-${info.id}`} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt variant="heading">{info.title}</Txt>
            <Pill text={info.recorded ? 'Recorded' : 'Not recorded'} tone={info.recorded ? 'ok' : 'neutral'} />
          </View>
          <Txt variant="caption">{info.about}</Txt>
          {info.lines.map((l) => (
            <Txt key={l} variant="body">
              {l}
            </Txt>
          ))}
          <Button title={info.link.label} kind="secondary" onPress={() => router.push(info.link.href)} />
        </View>
      ) : (
        <Txt variant="caption" testID="body-legend">
          Teal parts have your records, grey parts have none yet. The figure is the same for everybody: it does not show
          your shape or your health.
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    height: HEIGHT,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: '#072A33',
  },
  marks: { position: 'absolute', top: space.sm, left: space.sm, right: space.sm, gap: space.xs },
  mark: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    borderRadius: radius.chip,
    backgroundColor: 'rgba(20,163,160,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(63,217,210,0.45)',
  },
  markText: { color: '#CFF7F4', fontFamily: fonts.bodyMedium },
  hint: { position: 'absolute', bottom: space.sm, alignSelf: 'center', color: 'rgba(207,247,244,0.7)' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: minTouch,
    paddingHorizontal: space.md,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceOn: { borderColor: colors.twin, backgroundColor: colors.surfaceAlt },
  dot: { width: 10, height: 10, borderRadius: 5 },
  info: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
});

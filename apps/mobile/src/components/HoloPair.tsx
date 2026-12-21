/**
 * What if, drawn on the twin: the same hologram twice, "Now" and "After N weeks". The shape never changes (the model
 * estimates kilograms, not a body shape). On the second figure a level of light rises from the feet: one fifth of the
 * figure for each kilogram of estimated difference (two kilograms fill it), solid up to the estimate and a soft glow across its range.
 * The numbers are always written beside it; the light is only a picture of them.
 */
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import * as THREE from 'three';

import { Txt } from '@/components/ui';
import { Label } from '@/components/viz';
import type { PartId } from '@/lib/body/parts';
import { buildBody, dispose, fill, highlight, paint, tick, type BodyScene } from '@/lib/body/scene';
import { colors, radius, space } from '@/theme/tokens';

/** Kilograms of difference that fill the whole figure. */
export const KG_PER_FIGURE = 2;
const FRAME_MS = 1000 / 30;
const ALL: Record<PartId, boolean> = { head: true, torso: true, arms: true, legs: true, body: true };

export type Difference = { kg: number; low: number; high: number };

/** How high the light goes (0..1 of the figure) for an estimated difference and its range. */
export function fillFor(d: Difference): { level: number; low: number; high: number } {
  const level = Math.abs(d.kg) / KG_PER_FIGURE;
  const crosses = d.low < 0 && d.high > 0;
  const near = crosses ? 0 : Math.min(Math.abs(d.low), Math.abs(d.high)) / KG_PER_FIGURE;
  const far = Math.max(Math.abs(d.low), Math.abs(d.high)) / KG_PER_FIGURE;
  return { level: Math.min(1, level), low: Math.min(1, near), high: Math.min(1, far) };
}

const kg = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${Math.abs(n).toFixed(1)}`;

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

/**
 * One hologram, turning slowly: `lit` parts glow teal and the others stay grey; `target` lights it from the feet up.
 * Used by What if (two of them) and by the twin time machine.
 */
export function HoloFigure({
  target = null,
  lit = ALL,
  emphasis = false,
  height = 240,
}: {
  target?: ReturnType<typeof fillFor> | null;
  lit?: Record<PartId, boolean>;
  /** light the lit parts brightly and dim the others, instead of the usual teal-or-grey */
  emphasis?: boolean;
  height?: number;
}) {
  const color = (b: BodyScene) => (emphasis ? highlight(b, lit) : paint(b, lit, null));
  const scene = useRef<BodyScene | null>(null);
  const live = useRef({ active: true, still: false, shown: 0, target });
  useEffect(() => {
    live.current.target = target;
    if (scene.current) color(scene.current);
  });
  const cleanup = useRef<() => void>(() => undefined);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((on) => (live.current.still = on));
    return () => cleanup.current();
  }, []);
  useFocusEffect(
    useCallback(() => {
      live.current.active = true;
      return () => {
        live.current.active = false;
      };
    }, []),
  );

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    const renderer = new THREE.WebGLRenderer({ canvas: canvasFor(gl), context: gl, alpha: true });
    renderer.setPixelRatio(1);
    renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
    renderer.setClearColor(0x000000, 0);
    const b = buildBody(gl.drawingBufferWidth / gl.drawingBufferHeight);
    scene.current = b;
    color(b);
    const t0 = Date.now();
    let last = 0;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const now = Date.now();
      if (!live.current.active || now - last < FRAME_MS) return;
      last = now;
      const t = (now - t0) / 1000;
      const goal = live.current.target;
      // the light rises to the estimate over about a second; at once when the phone asks for less motion
      live.current.shown = live.current.still
        ? (goal?.level ?? 0)
        : live.current.shown + ((goal?.level ?? 0) - live.current.shown) * 0.08;
      if (goal) {
        const k = goal.level ? live.current.shown / goal.level : 1;
        fill(b, { level: live.current.shown, low: goal.low * k, high: goal.high * k });
      } else fill(b, null);
      tick(b, live.current.still ? 0 : t, 0.35 + (live.current.still ? 0 : t * 0.15));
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

  return (
    <View style={[styles.stage, { height }]} accessible={false} importantForAccessibility="no-hide-descendants">
      <GLView style={StyleSheet.absoluteFill} onContextCreate={onContextCreate} />
    </View>
  );
}

export function HoloPair({ weeks, difference }: { weeks: number; difference: Difference | null }) {
  const target = difference ? fillFor(difference) : null;
  const same = !!difference && Math.abs(difference.low) < 0.05 && Math.abs(difference.high) < 0.05;
  return (
    <View testID="holo-pair" style={{ gap: space.sm }}>
      <View style={styles.row}>
        <View style={styles.side}>
          <Label>Now</Label>
          <HoloFigure />
          <Txt variant="caption">Today’s pattern</Txt>
        </View>
        <View style={styles.side}>
          <Label color={colors.twinText}>After {weeks} weeks</Label>
          <HoloFigure target={target} />
          {difference ? (
            <View
              accessible
              testID="holo-readout"
              accessibilityLabel={`After ${weeks} weeks with the swap: ${kg(difference.kg)} kilograms, range ${kg(
                difference.low,
              )} to ${kg(difference.high)}`}>
              <Txt variant="heading" style={{ color: colors.twinText, textAlign: 'center' }}>
                {same ? 'about the same' : `${kg(difference.kg)} kg`}
              </Txt>
              <Txt variant="caption" style={{ textAlign: 'center' }}>
                {kg(difference.low) === kg(difference.high)
                  ? 'narrow range'
                  : `range ${kg(difference.low)} to ${kg(difference.high)} kg`}
              </Txt>
            </View>
          ) : (
            <Txt variant="caption">Not estimated</Txt>
          )}
        </View>
      </View>
      <Txt variant="caption">
        Same figure, same shape: the model estimates kilograms, not how a body looks. The light rises half the figure
        per kilogram of difference; the soft glow is the range.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm },
  side: {
    flex: 1,
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#04252B',
  },
  stage: { width: '100%', height: 240 },
});

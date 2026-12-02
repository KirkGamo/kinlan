import { Fragment, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Pressable, View, type HostInstance } from 'react-native';

import { moveFocus } from './a11y';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Line, Text as SvgText, TSpan } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import type { DeviceType } from '@/api/overview';
import { decorative, IconGlyph, type IconName } from '@/components/ui';
import { initials } from '@/features/account/avatar';
import { FONT_FAMILY, makeStyles, motion, touch, useTheme } from '@/theme';

import { DEVICE_ICONS } from '../icons';
import type { ViewPoint } from './handoff';
import { GEO, type Box, type MapLayout, type PlacedCluster } from './layout';

/** Zoom range over the fitted map. */
export const MAX_ZOOM = 3;
/** How long a node waits for a second tap in the card (a double-tap zooms instead of opening it). */
const TAP_WAIT = 260;
/** Full screen fits a small map larger than 1:1, up to this. */
const MAX_FIT = 1.5;
/** One dash and gap of the "measuring" line, and how long it takes to move along by one. */
const MEASURE_DASH = 12;
const MEASURE_MS = 700;

/** The drift starts again this long after the last touch. */
const RESUME_MS = 3_000;

const AnimatedLine = Animated.createAnimatedComponent(Line);

/**
 * One node's float: a vertical bob of 2 to 3 px on screen, a 3 to 5 s period and its own phase,
 * all from its id, so a node keeps the same rhythm across renders.
 */
type Float = { amp: number; period: number; phase: number };
function floatOf(id: string): Float {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const part = (shift: number) => ((h >>> shift) & 0xff) / 255;
  return { amp: 2 + part(0), period: 3 + 2 * part(8), phase: 2 * Math.PI * part(16) };
}

/** What a drifting node and its link share: the clock and the zoom, read on the UI thread. */
type Drift = { clock: SharedValue<number>; z: SharedValue<number>; k0: number };

/** A node's offset now, in map units (the world is scaled, so divide by it for px on screen). */
function bob(f: Float, d: Drift): number {
  'worklet';
  return (f.amp / (d.k0 * d.z.get())) * Math.sin((d.clock.get() * 2 * Math.PI) / f.period + f.phase);
}

export type LinkStyle = { color: string; width: number; dashed: boolean };
export type NodeLook = {
  id: string;
  name: string;
  type: DeviceType;
  ring: string;
  opacity: number;
  badge: { icon: IconName; color: string; word: string } | null;
  link: LinkStyle;
  /** "{name}, {owner}, {status}" for screen readers. */
  a11y: string;
  selected: boolean;
  /** A ping test is running: the link is drawn as a moving dashed line. */
  measuring?: boolean;
  /** Said beside the link ("measuring…", "12 ms"). */
  linkText?: string;
};
export type ClusterLook = { title: string; me: boolean; selected: boolean; opacity: number; a11y: string };
export type CentreLook = {
  ring: string;
  opacity: number;
  /** The link to the router, and its measured value. */
  link?: LinkStyle & { text: string; textColor: string };
  a11y?: string;
  selected?: boolean;
};
export type MapViewHandle = {
  fit: () => void;
  focus: (box: Box) => void;
  /** Back to the fitted map at once (no animation). */
  reset: () => void;
  /** Where the view is now, to carry into another view of the same map. */
  view: () => ViewPoint;
  /** Moves the screen reader's focus to a node's button. */
  focusNode: (id: string) => void;
  /** Something changed on purpose (a focus, a filter): the drift stops, then resumes 3 s later. */
  nudge: () => void;
};

/** A fitted axis: centred when it's smaller than the view, otherwise kept covering it. */
function clampAxis(t: number, size: number, view: number): number {
  'worklet';
  if (size <= view) return (view - size) / 2;
  return Math.min(0, Math.max(view - size, t));
}

/**
 * The map's drawing and gestures, in a card (`height` left out) or full screen (`height` given).
 *
 * In the card the whole map is scaled to fit the width (zoom 1); pinch zooms to 3x around the
 * fingers, one finger pans once zoomed in (at 1x a finger scrolls the page, and two fingers move
 * the map as part of the pinch), and a double-tap zooms onto the nearest cluster, or back out. A
 * node's tap waits briefly so a double-tap on it zooms instead.
 *
 * Full screen fits both sides, one finger pans at every zoom (nothing scrolls behind it), a tap
 * on a node opens it at once, and a double-tap zooms only on empty space. Under Reduce Motion,
 * Fit and double-tap jump instead of animating.
 *
 * A single tap on empty space calls `onEmptyTap` (the card opens full screen; full screen closes
 * the peek).
 *
 * `drift` (full screen only, never under Reduce Motion or while the agent is offline) makes each
 * device float: it bobs a few px over a soft shadow, and its link follows. It runs on the UI
 * thread (one frame clock, shared values, no React state per frame), stops the moment a finger
 * lands or while `still` (a peek is open), and resumes 3 s after the last touch. Nodes are drawn in SVG; a transparent button sits over each one, so every device is
 * its own screen-reader button with a touch area of at least 48 dp where neighbours allow.
 */
export function MapView({
  ref,
  layout,
  width,
  height,
  nodes,
  clusters,
  router,
  internet,
  pc,
  initial,
  drift = false,
  still = false,
  onNode,
  onCluster,
  onEmptyTap,
}: {
  ref?: Ref<MapViewHandle>;
  layout: MapLayout;
  /** The view's width. */
  width: number;
  /** Full screen: the view's height. In the card it follows the fitted map. */
  height?: number;
  nodes: Record<string, NodeLook>;
  clusters: Record<string, ClusterLook>;
  router: CentreLook;
  internet: CentreLook;
  pc: CentreLook;
  /** Where to start (read once): the view another map of the same site was showing. */
  initial?: ViewPoint | null;
  /** Let the nodes float (full screen only). */
  drift?: boolean;
  /** Hold the drift (a peek is open). */
  still?: boolean;
  onNode: (id: string) => void;
  onCluster: (key: string) => void;
  onEmptyTap?: () => void;
}) {
  const styles = useStyles();
  const { colors, dark } = useTheme();
  const reduce = useReducedMotion();
  const full = height != null;
  // A shadow is black in both appearances (DESIGN.md "Materials and depth").
  const shadow = dark ? colors.systemBackground : colors.label;
  const W = layout.width;
  const H = layout.height;
  const k0 = full ? Math.min(MAX_FIT, width / W, height / H) : Math.min(1, width / W);
  const vw = width;
  const vh = full ? height : Math.ceil(H * k0);

  const z = useSharedValue(1);
  const tx = useSharedValue(clampAxis(0, W * k0, vw));
  const ty = useSharedValue(clampAxis(0, H * k0, vh));
  // Where a gesture started.
  const sz = useSharedValue(1);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const fx = useSharedValue(0);
  const fy = useSharedValue(0);
  const pinching = useSharedValue(false);

  // Labels follow the zoom in quarter steps (a re-render per step, not per frame).
  const [zoom, setZoom] = useState(1);
  useAnimatedReaction(
    () => (z.get() <= 1.001 ? 1 : Math.max(1.25, Math.round(z.get() * 4) / 4)),
    (step, prev) => {
      if (step !== prev) scheduleOnRN(setZoom, step);
    },
  );

  const place = (nz: number, cx: number, cy: number) => {
    'worklet';
    const k = k0 * nz;
    z.set(nz);
    tx.set(clampAxis(vw / 2 - k * cx, k * W, vw));
    ty.set(clampAxis(vh / 2 - k * cy, k * H, vh));
  };

  // The first layout starts where `initial` says; a new size after that (a device joined, the
  // phone turned) goes back to the fitted map.
  const start = useRef(initial ?? null);
  useEffect(() => {
    const v = start.current;
    start.current = null;
    if (v) place(Math.min(MAX_ZOOM, Math.max(1, v.zoom)), v.cx, v.cy);
    else place(1, W / 2, H / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `place` reads these same values
  }, [W, H, k0, vw, vh]);

  const go = (nz: number, cx: number, cy: number) => {
    'worklet';
    if (reduce) {
      place(nz, cx, cy);
      return;
    }
    const k = k0 * nz;
    const x = clampAxis(vw / 2 - k * cx, k * W, vw);
    const y = clampAxis(vh / 2 - k * cy, k * H, vh);
    const cfg = { duration: motion.screen, easing: motion.easing.standard };
    z.set(withTiming(nz, cfg));
    tx.set(withTiming(x, cfg));
    ty.set(withTiming(y, cfg));
  };
  const focus = (b: Box) => {
    'worklet';
    const fit = Math.min(vw / ((b.x1 - b.x0) * k0), vh / ((b.y1 - b.y0) * k0));
    go(Math.min(MAX_ZOOM, Math.max(1, fit)), (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
  };

  // The drift's clock: it only moves while nothing holds it, so a held node stays where it is.
  const clock = useSharedValue(0);
  const held = useSharedValue(false);
  const touching = useSharedValue(0);
  const frame = useFrameCallback((f) => {
    'worklet';
    if (held.get()) return;
    clock.set(clock.get() + (f.timeSincePreviousFrame ?? 0) / 1000);
  }, false);
  useEffect(() => {
    frame.setActive(drift);
    return () => frame.setActive(false);
  }, [drift, frame]);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepStill = useRef(still);
  const stopResume = () => {
    if (resume.current) clearTimeout(resume.current);
    resume.current = null;
  };
  const holdDrift = () => {
    stopResume();
    held.set(true);
  };
  const releaseDrift = () => {
    stopResume();
    resume.current = setTimeout(() => {
      resume.current = null;
      if (!keepStill.current) held.set(false);
    }, RESUME_MS);
  };
  useEffect(() => {
    keepStill.current = still;
    if (still) holdDrift();
    else releaseDrift();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of `still` holds or releases
  }, [still]);
  useEffect(() => stopResume, []);
  // Any finger on the map holds the drift at once; it resumes 3 s after the last one lifts.
  const touchStart = () => {
    'worklet';
    touching.set(touching.get() + 1);
    held.set(true);
    scheduleOnRN(stopResume);
  };
  const touchEnd = () => {
    'worklet';
    const n = Math.max(0, touching.get() - 1);
    touching.set(n);
    if (n === 0) scheduleOnRN(releaseDrift);
  };
  const drifting: Drift | null = drift ? { clock, z, k0 } : null;

  // The buttons over the nodes, so the screen reader's focus can come back to one.
  const hitRefs = useRef(new Map<string, HostInstance>());
  const hitRef = (id: string) => (v: HostInstance | null) => {
    if (v) hitRefs.current.set(id, v);
    else hitRefs.current.delete(id);
  };

  useImperativeHandle(ref, () => ({
    fit: () => go(1, W / 2, H / 2),
    focus,
    reset: () => place(1, W / 2, H / 2),
    view: () => {
      const k = k0 * z.get();
      return { zoom: z.get(), cx: (vw / 2 - tx.get()) / k, cy: (vh / 2 - ty.get()) / k };
    },
    focusNode: (id: string) => {
      const v = hitRefs.current.get(id);
      moveFocus(v);
    },
    nudge: () => {
      holdDrift();
      if (!keepStill.current) releaseDrift();
    },
  }));

  // In the card a node's tap waits briefly, so a double-tap on it zooms rather than opening its
  // sheet. Full screen opens it at once.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPending = () => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  };
  const later = (fn: () => void) => {
    cancelPending();
    if (full) {
      fn();
      return;
    }
    pending.current = setTimeout(() => {
      pending.current = null;
      fn();
    }, TAP_WAIT);
  };
  useEffect(() => cancelPending, []);

  // Everything with a button, for telling a tap on a node from a tap on empty space.
  const hx: number[] = [];
  const hy: number[] = [];
  const hr: number[] = [];
  const hit = (x: number, y: number, r: number) => {
    hx.push(x);
    hy.push(y);
    hr.push(r);
  };
  for (const n of layout.nodes) hit(n.x, n.y, GEO.node + 4);
  for (const c of layout.clusters) hit(c.x, c.y, GEO.avatar + 4);
  if (layout.router.id) hit(layout.router.x, layout.router.y, GEO.router + 4);
  if (layout.pc.id) hit(layout.pc.x, layout.pc.y, GEO.node + 4);
  const onSomething = (x: number, y: number) => {
    'worklet';
    const k = k0 * z.get();
    const wx = (x - tx.get()) / k;
    const wy = (y - ty.get()) / k;
    const least = touch.min / 2 / k;
    for (let i = 0; i < hx.length; i++) {
      const r = Math.max(hr[i], least);
      const dx = wx - hx[i];
      const dy = wy - hy[i];
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return false;
  };

  const boxes = layout.clusters.map((c) => c.box);
  const pinch = usePinchGesture({
    onBegin: touchStart,
    onActivate: (e) => {
      'worklet';
      pinching.set(true);
      sz.set(z.get());
      sx.set(tx.get());
      sy.set(ty.get());
      fx.set(e.focalX);
      fy.set(e.focalY);
    },
    onUpdate: (e) => {
      'worklet';
      const nz = Math.min(MAX_ZOOM, Math.max(1, sz.get() * e.scale));
      const k1 = k0 * sz.get();
      const k2 = k0 * nz;
      // The map point first under the fingers stays under them as they move and spread.
      const wx = (fx.get() - sx.get()) / k1;
      const wy = (fy.get() - sy.get()) / k1;
      z.set(nz);
      tx.set(clampAxis(e.focalX - k2 * wx, k2 * W, vw));
      ty.set(clampAxis(e.focalY - k2 * wy, k2 * H, vh));
    },
    onFinalize: () => {
      'worklet';
      pinching.set(false);
      touchEnd();
    },
  });
  const pan = usePanGesture({
    enabled: full || zoom > 1,
    maxPointers: 1,
    onBegin: touchStart,
    onFinalize: touchEnd,
    onActivate: () => {
      'worklet';
      sx.set(tx.get());
      sy.set(ty.get());
    },
    onUpdate: (e) => {
      'worklet';
      if (pinching.get()) return;
      const k = k0 * z.get();
      tx.set(clampAxis(sx.get() + e.translationX, k * W, vw));
      ty.set(clampAxis(sy.get() + e.translationY, k * H, vh));
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    cancelsJSResponder: false,
    onBegin: touchStart,
    onFinalize: touchEnd,
    onActivate: (e) => {
      'worklet';
      if (full && onSomething(e.x, e.y)) return; // full screen: a node's taps only open it
      if (!full) scheduleOnRN(cancelPending);
      if (z.get() > 1.4) {
        go(1, W / 2, H / 2);
        return;
      }
      const k = k0 * z.get();
      const wx = (e.x - tx.get()) / k;
      const wy = (e.y - ty.get()) / k;
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const dx = Math.max(b.x0 - wx, 0, wx - b.x1);
        const dy = Math.max(b.y0 - wy, 0, wy - b.y1);
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) focus(boxes[best]);
      else go(2, wx, wy);
    },
  });
  // A single tap on empty space, once it's clear it isn't the first of a double-tap.
  const singleTap = useTapGesture({
    numberOfTaps: 1,
    enabled: !!onEmptyTap,
    cancelsJSResponder: false,
    onActivate: (e) => {
      'worklet';
      if (onEmptyTap && !onSomething(e.x, e.y)) scheduleOnRN(onEmptyTap);
    },
  });
  const taps = useExclusiveGestures(doubleTap, singleTap);
  const gestures = useSimultaneousGestures(pinch, pan, taps);

  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: k0 * z.get() }],
  }));

  // Text keeps about the same size on screen at any zoom.
  const k = k0 * zoom;
  const fs = 11 / k;
  const byCluster = new Map(layout.clusters.map((c) => [c.key, c]));
  const hitFor = (pitch: number) => Math.max(GEO.node * 2, Math.min(pitch, touch.min / k));

  const { router: r, internet: inet, pc: p } = layout;
  const centreLink = (to: { x: number; y: number }, look: CentreLook, key: string) =>
    look.link ? (
      // Faded with its ends: a filter that dims the router or the far node dims their link too.
      <G key={key} opacity={Math.min(look.opacity, router.opacity)}>
        <Line
          x1={r.x}
          y1={r.y}
          x2={to.x}
          y2={to.y}
          stroke={look.link.color}
          strokeWidth={look.link.width}
          strokeDasharray={look.link.dashed ? '6 6' : undefined}
        />
        {/* Left of the line, where no cluster's hub sits, so the value reads as this link's. */}
        <SvgText
          x={r.x - 8 / k}
          y={(r.y + to.y) / 2 + fs / 3}
          textAnchor="end"
          fill={look.link.textColor}
          fontSize={fs}
          fontWeight="700"
          fontFamily={FONT_FAMILY}>
          {look.link.text}
        </SvgText>
      </G>
    ) : null;

  return (
    <GestureDetector gesture={gestures}>
      <View style={[styles.view, { width: vw, height: vh }]}>
        <Animated.View style={[styles.world, { width: W, height: H }, moved]}>
          <Svg width={W} height={H} {...decorative}>
            {/* Links first, so nodes sit on top. Trunks group devices by person; they aren't measured. */}
            {layout.clusters.map((c) => (
              <Line
                key={`t-${c.key}`}
                x1={r.x}
                y1={r.y}
                x2={c.x}
                y2={c.y}
                stroke={colors.separator}
                strokeWidth={1.5}
                strokeDasharray="2 5"
                opacity={clusters[c.key]?.opacity ?? 1}
              />
            ))}
            {layout.nodes.map((n) => {
              const look = nodes[n.id];
              const c = byCluster.get(n.cluster);
              if (!look || !c) return null;
              const stroke = look.measuring || look.selected ? colors.accent : look.link.color;
              const strokeWidth = look.measuring || look.selected ? 2.5 : look.link.width;
              return look.measuring || drifting ? (
                <LivingLink
                  key={`l-${n.id}`}
                  x1={c.x}
                  y1={c.y}
                  x2={n.x}
                  y2={n.y}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  dashed={look.link.dashed}
                  opacity={look.opacity}
                  measuring={!!look.measuring}
                  drift={drifting}
                  float={floatOf(n.id)}
                />
              ) : (
                <Line
                  key={`l-${n.id}`}
                  x1={c.x}
                  y1={c.y}
                  x2={n.x}
                  y2={n.y}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={look.link.dashed ? '5 4' : undefined}
                  opacity={look.opacity}
                />
              );
            })}
            {/* Floating nodes cast a soft shadow on the map beneath them. */}
            {drifting
              ? layout.nodes.map((n) => {
                  const look = nodes[n.id];
                  return look ? (
                    <Ellipse
                      key={`s-${n.id}`}
                      cx={n.x}
                      cy={n.y + GEO.node + 2}
                      rx={GEO.node * 0.8}
                      ry={2.5}
                      fill={shadow}
                      opacity={look.opacity * (dark ? 0.5 : 0.12)}
                    />
                  ) : null;
                })
              : null}
            {centreLink(inet, internet, 'li')}
            {centreLink(p, pc, 'lp')}

            {layout.clusters.map((c) => (
              <ClusterMark key={c.key} c={c} look={clusters[c.key]} k={k} />
            ))}
            <CentreNode x={inet.x} y={inet.y} type="internet" look={internet} label="Internet" above fs={fs} />
            <CentreNode x={r.x} y={r.y} type="router" look={router} big fs={fs} />
            <CentreNode x={p.x} y={p.y} type="computer" look={pc} label="Agent PC" fs={fs} />
            {drifting
              ? null
              : layout.nodes.map((n) => {
                  const look = nodes[n.id];
                  const c = byCluster.get(n.cluster);
                  return look && c ? <DeviceNode key={n.id} x={n.x} y={n.y} look={look} pitch={c.pitch} k={k} /> : null;
                })}
            {/* What a link measured (or that it's measuring), beside the link's middle. */}
            {layout.nodes.map((n) => {
              const look = nodes[n.id];
              const c = byCluster.get(n.cluster);
              return look?.linkText && c ? (
                <SvgText
                  key={`m-${n.id}`}
                  x={(c.x + n.x) / 2 + 6 / k}
                  y={(c.y + n.y) / 2 - 4 / k}
                  fill={colors.text}
                  fontSize={fs}
                  fontWeight="700"
                  fontFamily={FONT_FAMILY}>
                  {look.linkText}
                </SvgText>
              ) : null;
            })}
          </Svg>

          {/* Floating: each device in its own layer, moved by a transform on the UI thread. */}
          {drifting
            ? layout.nodes.map((n) => {
                const look = nodes[n.id];
                const c = byCluster.get(n.cluster);
                return look && c ? <FloatingNode key={`f-${n.id}`} x={n.x} y={n.y} look={look} pitch={c.pitch} k={k} drift={drifting} float={floatOf(n.id)} /> : null;
              })
            : null}

          {/* The buttons: one per device, avatar, router and PC. */}
          {layout.clusters.map((c) => {
            const look = clusters[c.key];
            const size = Math.max(GEO.avatar * 2 + 8, touch.min / k);
            return look ? (
              <Pressable
                key={`b-${c.key}`}
                onPress={() => later(() => onCluster(c.key))}
                accessibilityRole="button"
                accessibilityLabel={look.a11y}
                accessibilityState={{ selected: look.selected }}
                style={[styles.hit, { left: c.x - size / 2, top: c.y - size / 2, width: size, height: size, borderRadius: size / 2 }]}
              />
            ) : null;
          })}
          {[
            { id: r.id, x: r.x, y: r.y, look: router },
            { id: p.id, x: p.x, y: p.y, look: pc },
          ].map((b) => {
            const size = Math.max(GEO.router * 2, touch.min / k);
            return b.id && b.look.a11y ? (
              <Pressable
                key={`b-${b.id}`}
                ref={hitRef(b.id)}
                onPress={() => later(() => onNode(b.id!))}
                accessibilityRole="button"
                accessibilityLabel={b.look.a11y}
                accessibilityState={{ selected: !!b.look.selected }}
                style={[styles.hit, { left: b.x - size / 2, top: b.y - size / 2, width: size, height: size, borderRadius: size / 2 }]}
              />
            ) : null;
          })}
          {layout.nodes.map((n) => {
            const look = nodes[n.id];
            const c = byCluster.get(n.cluster);
            if (!look || !c) return null;
            const size = hitFor(c.pitch);
            return (
              <Pressable
                key={`b-${n.id}`}
                ref={hitRef(n.id)}
                onPress={() => later(() => onNode(n.id))}
                accessibilityRole="button"
                accessibilityLabel={look.a11y}
                accessibilityHint={full ? 'Shows the device below the map' : 'Opens the device'}
                accessibilityState={{ selected: look.selected }}
                style={[styles.hit, { left: n.x - size / 2, top: n.y - size / 2, width: size, height: size, borderRadius: size / 2 }]}
              />
            );
          })}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/**
 * A device's link when something moves on it. Measuring (its ping test is running): dashes in
 * `accent` that run from the avatar towards the device (still under Reduce Motion: the dashes alone
 * say it's measuring). Drifting: its device end follows the node's bob.
 */
function LivingLink({
  x1,
  y1,
  x2,
  y2,
  stroke,
  strokeWidth,
  dashed,
  opacity,
  measuring,
  drift,
  float,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  dashed: boolean;
  opacity: number;
  measuring: boolean;
  drift: Drift | null;
  float: Float;
}) {
  const reduce = useReducedMotion();
  const offset = useSharedValue(0);
  useEffect(() => {
    if (!measuring || reduce) return;
    offset.set(withRepeat(withTiming(-MEASURE_DASH, { duration: MEASURE_MS, easing: Easing.linear }), -1, false));
    return () => {
      cancelAnimation(offset);
      offset.set(0);
    };
  }, [measuring, reduce, offset]);
  const live = useAnimatedProps(() => ({
    strokeDashoffset: offset.get(),
    y2: drift ? y2 + bob(float, drift) : y2,
  }));
  return (
    <AnimatedLine
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeDasharray={measuring ? `${MEASURE_DASH / 2} ${MEASURE_DASH / 2}` : dashed ? '5 4' : undefined}
      opacity={opacity}
      animatedProps={live}
    />
  );
}

/**
 * A floating device node: the same drawing as `DeviceNode`, in its own small layer that bobs by a
 * transform (UI thread), with room around it for the badge and the label.
 */
function FloatingNode({
  x,
  y,
  look,
  pitch,
  k,
  drift,
  float,
}: {
  x: number;
  y: number;
  look: NodeLook;
  pitch: number;
  k: number;
  drift: Drift;
  float: Float;
}) {
  const styles = useStyles();
  const R = GEO.node;
  const room = Math.max(Math.floor((pitch * k - 8) / 6.5), look.selected ? 14 : 0);
  const w = Math.max(2 * (R + 10), ((room + 2) * 7) / k);
  const half = R + 10 + 16 / k;
  const bobbing = useAnimatedStyle(() => ({ transform: [{ translateY: bob(float, drift) }] }));
  return (
    <Animated.View pointerEvents="none" style={[styles.float, { left: x - w / 2, top: y - half, width: w, height: 2 * half }, bobbing]}>
      <Svg width={w} height={2 * half} viewBox={`${x - w / 2} ${y - half} ${w} ${2 * half}`} {...decorative}>
        <DeviceNode x={x} y={y} look={look} pitch={pitch} k={k} />
      </Svg>
    </Animated.View>
  );
}

function DeviceNode({ x, y, look, pitch, k }: { x: number; y: number; look: NodeLook; pitch: number; k: number }) {
  const { colors } = useTheme();
  const R = GEO.node;
  const icon = 18;
  // A label shows once its neighbours are far enough apart on screen, cut to the room it has.
  const chars = Math.floor((pitch * k - 8) / 6.5);
  const show = chars >= 5 || look.selected;
  const room = Math.max(chars, look.selected ? 14 : 0);
  const fs = 11 / k;
  const word = look.badge && look.badge.word.length + 4 <= room ? look.badge.word : null;
  const nameRoom = room - (word ? word.length + 3 : 0);
  const name = look.name.length > nameRoom ? `${look.name.slice(0, Math.max(1, nameRoom - 1))}…` : look.name;
  return (
    <G>
      {/* A solid disc under the (possibly faded) node, so links never show through it. */}
      <Circle cx={x} cy={y} r={R} fill={colors.tertiaryGroupedBackground} />
      <G opacity={look.opacity}>
      {look.selected ? <Circle cx={x} cy={y} r={R + 5} fill="none" stroke={colors.accent} strokeWidth={3} /> : null}
      <Circle cx={x} cy={y} r={R} fill={colors.tertiaryGroupedBackground} stroke={look.ring} strokeWidth={2.5} />
      <G transform={`translate(${x - icon / 2} ${y - icon / 2}) scale(${icon / 24})`}>
        <IconGlyph name={DEVICE_ICONS[look.type]} color={colors.text} weight={1.75} />
      </G>
      {look.badge ? (
        <>
          <Circle cx={x + R * 0.8} cy={y - R * 0.8} r={8} fill={look.badge.color} stroke={colors.secondaryGroupedBackground} strokeWidth={1.5} />
          <G transform={`translate(${x + R * 0.8 - 5.5} ${y - R * 0.8 - 5.5}) scale(${11 / 24})`}>
            <IconGlyph name={look.badge.icon} color={colors.secondaryGroupedBackground} weight={3} />
          </G>
        </>
      ) : null}
      {show ? (
        <SvgText x={x} y={y + R + 3 + fs} fontSize={fs} fontWeight="600" fontFamily={FONT_FAMILY} textAnchor="middle" fill={colors.text2}>
          {word ? <TSpan fill={look.badge!.color}>{`${word} · `}</TSpan> : null}
          <TSpan>{name}</TSpan>
        </SvgText>
      ) : null}
      </G>
    </G>
  );
}

function ClusterMark({ c, look, k }: { c: PlacedCluster; look: ClusterLook | undefined; k: number }) {
  const { colors } = useTheme();
  if (!look) return null;
  const fs = 12 / k;
  const room = Math.floor(((c.box.x1 - c.box.x0) * k) / 7);
  const title = look.title.length > room ? `${look.title.slice(0, Math.max(1, room - 1))}…` : look.title;
  return (
    <G opacity={look.opacity}>
      {room >= 3 ? (
        <SvgText x={(c.box.x0 + c.box.x1) / 2} y={c.titleY} fontSize={fs} fontWeight="600" fontFamily={FONT_FAMILY} textAnchor="middle" fill={colors.text}>
          {title}
        </SvgText>
      ) : null}
      {look.selected ? <Circle cx={c.x} cy={c.y} r={GEO.avatar + 5} fill="none" stroke={colors.accent} strokeWidth={3} /> : null}
      {/* An avatar (DESIGN.md): yellow for you, grey for everyone else, never a status colour. */}
      <Circle
        cx={c.x}
        cy={c.y}
        r={GEO.avatar}
        fill={look.me ? colors.yellow : colors.tertiaryGroupedBackground}
        stroke={look.me ? colors.yellow : colors.opaqueSeparator}
        strokeWidth={1}
      />
      {c.kind === 'member' ? (
        <SvgText x={c.x} y={c.y + 4.5} fontSize={12} fontWeight="600" fontFamily={FONT_FAMILY} textAnchor="middle" fill={look.me ? colors.onYellow : colors.text}>
          {initials(c.name)}
        </SvgText>
      ) : (
        <G transform={`translate(${c.x - 9} ${c.y - 9}) scale(${18 / 24})`}>
          <IconGlyph name={c.kind === 'shared' ? 'devices' : 'question'} color={colors.text} weight={1.75} />
        </G>
      )}
    </G>
  );
}

function CentreNode({
  x,
  y,
  type,
  look,
  label,
  above,
  big,
  fs,
}: {
  x: number;
  y: number;
  type: DeviceType | 'internet';
  look: CentreLook;
  label?: string;
  above?: boolean;
  big?: boolean;
  fs: number;
}) {
  const { colors } = useTheme();
  const R = big ? GEO.router : GEO.node;
  const icon = big ? 26 : 18;
  return (
    <G>
      {/* A solid disc under the (possibly faded) node, so links never show through it. */}
      <Circle cx={x} cy={y} r={R} fill={colors.tertiaryGroupedBackground} />
      <G opacity={look.opacity}>
      {look.selected ? <Circle cx={x} cy={y} r={R + 5} fill="none" stroke={colors.accent} strokeWidth={3} /> : null}
      <Circle cx={x} cy={y} r={R} fill={colors.tertiaryGroupedBackground} stroke={look.ring} strokeWidth={2.5} />
      <G transform={`translate(${x - icon / 2} ${y - icon / 2}) scale(${icon / 24})`}>
        <IconGlyph name={DEVICE_ICONS[type]} color={colors.text} weight={1.75} />
      </G>
      {label ? (
        <SvgText
          x={x}
          y={above ? y - R - 5 : y + R + 3 + fs}
          fontSize={fs}
          fontWeight="600"
          fontFamily={FONT_FAMILY}
          textAnchor="middle"
          fill={colors.text2}>
          {label}
        </SvgText>
      ) : null}
      </G>
    </G>
  );
}

const useStyles = makeStyles(() => ({
  view: { overflow: 'hidden' },
  world: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left top' },
  hit: { position: 'absolute' },
  float: { position: 'absolute' },
}));

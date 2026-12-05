"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import styles from "./dive.module.css";
import {
  DEPTH_MAX,
  DEPTH_MIN,
  SECTION_LABELS,
  SECTION_ORDER,
  depthMeters,
  formatDepth,
  markPlace,
  monoPlace,
  ringPlace,
  wallX,
  worldTransform,
  type Section,
} from "./sections";
import { getSectionContent } from "./sectionContent";
import { useDescent } from "./useDescent";
import Backdrop, { type BackdropHandle } from "./Backdrop";
import { FIRST_HOLE_FLOOR, FIRST_SPACE_FLOOR, FLOOR_FOCUS, clamp, holeR, sm } from "./descentPath";
import { STAGE_GAUGE, holeGauge } from "@/lib/descentStages";

/** Gap between one monolith's reveal/burst and the next one's. Six of them
 * at 60ms is a 300ms spread - long enough that they visibly peel off the
 * stack one at a time, short enough that the last one is airborne before
 * the first has finished landing, so it still reads as one burst. */
const STAGGER_MS = 60;

/** The floor dots past the water take the colour of what is on screen there:
 * open space, the disk, the inside of the horizon. */
const DOT_TINT: Partial<Record<Section, string>> = {
  certifications: "#8ea2ff",
  early: "#8ea2ff",
  projects: "#ffb454",
  skills: "#ffb454",
  contact: "#bfe3ff",
};

/** Mirrors `on` into local state after `delay` ms via a real setTimeout ->
 * setState, so each monolith toggles its own class on its own beat. Never
 * schedules anything if it starts already-on (the reduced-motion case) or is
 * already through. */
function useStaggered(on: boolean, delay: number): boolean {
  const [state, setState] = useState(on);
  useEffect(() => {
    if (!on || state) return;
    const t = setTimeout(() => setState(true), delay);
    return () => clearTimeout(t);
  }, [on, state, delay]);
  return state;
}

// The shaft's two grid walls, in CSS px: a wall's size (the same numbers as .shaftWall in dive.module.css), its
// grid's cell, the colour of the grid's lines, and how much of the grid shows at the wall's near edge (it fades to
// nothing at the far one).
const WALL_W = 608;
const WALL_H = 4200;
const WALL_CELL = 120;
const WALL_LINE = "rgba(103,232,249,0.22)";
const WALL_NEAR = 0.85;

/** Draws a wall's grid into its canvas: a 1px line along the top and the left of every cell, fading out across the
 * wall's width. `scale` is canvas pixels per CSS px. */
function drawShaftWall(canvas: HTMLCanvasElement, scale: number) {
  // sizing a canvas also wipes it, so drawing again starts clean
  canvas.width = Math.round(WALL_W * scale);
  canvas.height = Math.round(WALL_H * scale);
  const g = canvas.getContext("2d");
  if (!g) return;
  // a canvas pixel is on a line when its centre falls inside the line's one CSS px
  const band = (at: number): [number, number] => {
    const from = Math.ceil(at * scale - 0.5);
    return [from, Math.max(Math.ceil((at + 1) * scale - 0.5) - from, 1)];
  };
  g.fillStyle = WALL_LINE;
  for (let y = 0; y < WALL_H; y += WALL_CELL) {
    const [from, n] = band(y);
    g.fillRect(0, from, canvas.width, n);
  }
  for (let x = 0; x < WALL_W; x += WALL_CELL) {
    const [from, n] = band(x);
    g.fillRect(from, 0, n, canvas.height);
  }
  g.globalCompositeOperation = "destination-in";
  const fade = g.createLinearGradient(0, 0, canvas.width, 0);
  fade.addColorStop(0, `rgba(0,0,0,${WALL_NEAR})`);
  fade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, canvas.width, canvas.height);
}

/**
 * One of the shaft's two grid walls, standing `x` px off the centre line.
 *
 * The grid is a picture drawn once into a canvas, not a CSS background. As a background the browser redrew the
 * whole wall, at a new size, again and again while the camera moved, and from nothing each time the shaft came
 * back into view: that was the stutter on the climb from Education back to the overview (four to six frames of
 * 33 to 116 ms on the test machine; none with this). A canvas is handed to the screen as it is and only ever moved.
 *
 * It is drawn at the screen's own pixel size up to 2x, which is as sharp as the background came out, and again
 * if that size changes (the page is zoomed, the window moves to another screen). A phone gets 1x: at 2x the two
 * walls would hold about 80 MB between them.
 */
function ShaftWall({ x, mobile }: { x: number; mobile: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let drawn = 0;
    const draw = () => {
      const scale = mobile ? 1 : clamp(window.devicePixelRatio || 1, 1, 2);
      if (scale === drawn) return;
      drawn = scale;
      drawShaftWall(canvas, scale);
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [mobile]);
  return <canvas ref={ref} className={styles.shaftWall} aria-hidden="true" style={{ transform: `translate3d(${x}px, 0px, 400px) rotateY(90deg)` }} />;
}

type TiltHandle = {
  /** Tilt toward where the pointer is: -0.5 to 0.5 across the world and down it, from its centre. */
  set(dx: number, dy: number): void;
};

/**
 * The stage's mouse-follow tilt: the element that carries it, holding the tilt as its own state.
 *
 * The tilt used to be state of the page, so every step of the mouse at the overview re-rendered the page, the nav
 * and the whole world to change this one transform. Here a step re-renders this element alone: what is inside it
 * comes in as `children`, which React leaves untouched while only the tilt changes. The transform written, and the
 * update that writes it, are the ones the page made.
 *
 * `initial` and `onChange` are the page's. The last tilt outlives the world there, so a second dive opens tilted
 * the way the first was left, as it always has.
 */
const TiltLayer = forwardRef<TiltHandle, { initial: () => string; onChange: (tilt: string) => void; still: boolean; children: React.ReactNode }>(
  function TiltLayer({ initial, onChange, still, children }, ref) {
    const [tilt, setTilt] = useState(initial);
    useImperativeHandle(
      ref,
      () => ({
        set(dx, dy) {
          const next = `rotateY(${(dx * 4).toFixed(2)}deg) rotateX(${(-dy * 2.5).toFixed(2)}deg)`;
          onChange(next);
          setTilt(next);
        },
      }),
      [onChange]
    );
    return (
      <div className={styles.tilt} style={{ transform: tilt, ...(still ? { transition: "none" } : undefined) }}>
        {children}
      </div>
    );
  }
);

export type WorldHandle = {
  /** Glide the camera to a floor (index into SECTION_ORDER). */
  goTo(floor: number): void;
};

/**
 * The descent. It opens on the overview: the sunken city, with every section
 * as a monolith down a shaft of grid walls. Scrolling sinks the camera off
 * that and through the floors, one per section.
 *
 * Nothing per-frame goes through React. `useDescent` owns the depth value and
 * calls `onFrame` every animation frame, which writes transform/opacity
 * straight onto refs - the world's camera transform, each monolith's fog,
 * each floor's fade/lift, the gauges, and the WebGL backdrop's descent.
 *
 * The shaft and its monoliths are the overview's: they fade out as the camera
 * leaves it. Every floor below is laid out flat over the backdrop - its
 * number and name top left, and its section's own content:
 *  - Education and Experience are down in the steel structure under the city
 *    (backdropScene.ts). Their words sit straight on the scene, top left,
 *    with no plate behind them.
 *  - From Certifications down the water has given way to space
 *    (descentPath.ts): the content is on a plate to the right, and the gauge
 *    reads the distance to the black hole.
 */
const World = forwardRef<
  WorldHandle,
  {
    spaceClass: string;
    /** The floor currently in focus, or null between floors / at the overview. */
    floor: Section | null;
    hint: boolean;
    /** The stage's mouse-follow tilt as it was last left (a CSS transform), and where to keep it: see TiltLayer. */
    readTilt: () => string;
    saveTilt: (tilt: string) => void;
    reducedMotion: boolean;
    /** Phone composition: everything on the center line, panel under its monolith. */
    mobile: boolean;
    /** Holds the entrance choreography until true. Flipped the moment the
     * boot loading screen starts its fade-out (not after it), so the water
     * and city rise underneath the departing panel as one crossfade instead
     * of the panel fading to black and the world then popping on. */
    start: boolean;
    onFloorChange: (section: Section | null) => void;
    onReady?: () => void;
    /** True while the camera is between two floors out in space - the nav steps back with the floor dots. */
    onTravel?: (travelling: boolean) => void;
  }
>(function World({ spaceClass, floor, hint, readTilt, saveTilt, reducedMotion, mobile, start, onFloorChange, onReady, onTravel }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<TiltHandle>(null);
  const onTilt = useCallback((dx: number, dy: number) => tiltRef.current?.set(dx, dy), []);
  const worldRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const labelNumRef = useRef<HTMLParagraphElement>(null);
  const holeLabelRef = useRef<HTMLSpanElement>(null);
  const holeValueRef = useRef<HTMLSpanElement>(null);
  const monoRefs = useRef<(HTMLDivElement | null)[]>([]);
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const gaugeRef = useRef<HTMLSpanElement>(null);
  const topDotRef = useRef<HTMLButtonElement>(null);
  const backdropRef = useRef<BackdropHandle>(null);
  const depthRef = useRef(DEPTH_MIN);
  // last values actually written per floor during a glide, so a floor that's
  // already fully settled (e.g. clamped at min fog, or faded to 0 and off
  // camera) isn't re-styled every single animation frame of the glide - only
  // the floor(s) actually changing pay for a style write. Flat number arrays
  // rather than a cache of {o, y} objects, since a glide allocates a couple
  // of these every frame otherwise - pure GC pressure a weak device's nursery
  // collector would otherwise have to chew through mid-scroll.
  const lastFogRef = useRef<number[]>([]);
  const lastPanelO = useRef<number[]>([]);
  // which floors' open text has been set going (.arrived in the stylesheet)
  const arrived = useRef<boolean[]>([]);
  const lastPanelY = useRef<number[]>([]);
  // the gauge's text only actually changes once per whole meter (40m/floor),
  // so most frames of a glide would otherwise rewrite the identical string
  const lastMetersRef = useRef(-1);
  // the same idea for everything past the water: the stage's fade, the label,
  // the hole gauge's text and the HUD's state classes are only written when
  // they actually change
  const lastStageO = useRef(-1);
  const lastLabelO = useRef(-1);
  const lastNear = useRef(-99);
  const lastGaugeKey = useRef("");
  const lastHud = useRef(-1);
  const lastTravel = useRef<boolean | null>(null);
  const travelRef = useRef(onTravel);
  useEffect(() => {
    travelRef.current = onTravel;
  }, [onTravel]);

  // stable per-floor callbacks: SECTION_ORDER's length never changes, so
  // these never need to resize. Built once instead of as fresh inline
  // arrows on every render, which previously made React detach and
  // reattach all 12 monolith/panel refs (old callback called with null,
  // new one with the element) on every render.
  const monoRefCbs = useMemo(
    () => SECTION_ORDER.map((_, i) => (el: HTMLDivElement | null) => { monoRefs.current[i] = el; }),
    []
  );
  const panelRefCbs = useMemo(
    () => SECTION_ORDER.map((_, i) => (el: HTMLDivElement | null) => { panelRefs.current[i] = el; }),
    []
  );

  // Drives the entrance choreography entirely from React state instead of
  // self-scheduled CSS `animation-delay`. On integrated graphics, `@keyframes`
  // animations several levels deep inside nested `transform-style:
  // preserve-3d` elements that were only ever scheduled from the moment the
  // element was first created could fail to ever start (confirmed via the Web
  // Animations API reporting them permanently stuck at currentTime 0 well
  // after they should have finished) - every monolith stayed solid black.
  // Toggling a class via a real, later setState call - the same mechanism
  // `:hover`/`.active` already use reliably elsewhere in this component -
  // forces an actual style recalculation at a moment the browser is already
  // processing, which is a far more reliable trigger than a self-scheduled
  // timeline.
  //
  // Three beats, in order: the grid floor grows out from the near edge to the
  // horizon and the shaft walls light up (`assembled`); all monoliths spawn in
  // stacked on top of each other at the center (`spawned`); they then burst
  // down the shaft to their floors (`distributed`). The last two are the
  // moment each beat BEGINS - every Monolith follows it on its own short
  // per-floor timer (see useStaggered) so the six cascade rather than all
  // popping in one frame.
  const [assembled, setAssembled] = useState(reducedMotion);
  const [spawned, setSpawned] = useState(reducedMotion);
  const [distributed, setDistributed] = useState(reducedMotion);

  useEffect(() => {
    // the initial useState value above already covers the reducedMotion case
    // (everything starts fully-on immediately) - nothing to schedule. And
    // don't start building until told to (see the `start` prop) - the world
    // is already mounted at this point, just sitting invisible, so the boot
    // loading screen gets to finish its own beat uninterrupted first.
    if (reducedMotion || !start) return;

    // the shaft walls take ~1.5s to light up (see .shaftWall in
    // dive.module.css) - let that beat land before the monoliths spawn in
    const assembleTimer = setTimeout(() => setAssembled(true), 20);
    const spawnTimer = setTimeout(() => setSpawned(true), 1550);
    const distributeTimer = setTimeout(() => setDistributed(true), 2150);
    // safety net: on a slow/throttled device the timers above can all land
    // late, but they should never land NEVER - this is a hard guarantee that
    // the scene reaches its fully-lit, fully-distributed state within 4s
    // (plus the monoliths' own ~300ms stagger tail) no matter what, so a bad
    // frame or a delayed timer can't leave the world permanently stuck
    // looking unrendered.
    const forceTimer = setTimeout(() => {
      setAssembled(true);
      setSpawned(true);
      setDistributed(true);
    }, 4000);

    return () => {
      clearTimeout(assembleTimer);
      clearTimeout(spawnTimer);
      clearTimeout(distributeTimer);
      clearTimeout(forceTimer);
    };
  }, [reducedMotion, start]);

  // tells the boot loading screen (in page.tsx) it's safe to leave - it waits
  // on this instead of a fixed guess, so a slow device gets a longer loading
  // screen instead of dismissing early onto a still-assembling scene, and a
  // fast one isn't held up waiting on a duration sized for the slow case.
  // Fired once, when the scene finishes distributing - NOT keyed on the
  // `onReady` prop itself: the page passes a fresh inline function every
  // render, and re-running the boot-done callback on every re-render kept
  // re-showing the "scroll to descend" hint after a floor had been picked.
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    if (distributed) readyRef.current?.();
  }, [distributed]);

  const onFrame = useCallback((d: number, jumped: boolean) => {
    depthRef.current = d;
    // a panel rises into place as its floor approaches and falls away past it.
    // Skips the actual DOM write once a floor's computed values stop moving
    // (e.g. it's several floors away and already pinned at its minimum/zero) -
    // during a glide every floor gets recomputed each frame, but only the
    // ones whose fog/opacity/offset are still genuinely changing need to
    // touch the DOM; the rest would just be re-writing the same string.
    // the shaft (walls, rings, depth marks, monoliths) is the overview's: it
    // goes as the camera sinks off it toward the first floor, from the first
    // moment of the move (so the move answers the scroll at once) and ahead
    // of the city behind it (backdropRenderer.ts)
    const shaft = 1 - sm(DEPTH_MIN, -0.62, d);
    // and while it is gone nothing of it is written: the stage is put away below the overview, and moving it and
    // re-fogging its monoliths on every frame of a glide down there was most of the page's own work per frame.
    // The first frame it shows again writes both afresh (the fog is compared against what was last written)
    const stageShown = shaft >= 0.004;
    if (stageShown && worldRef.current) worldRef.current.style.transform = worldTransform(d, mobile);
    // each floor's content: it fades in and lifts into place as its floor
    // arrives, and nothing at all is written for one that is out of view and
    // staying there. The plates past the water are centred on the screen's
    // height; the open text of the two floors under the city hangs from the top
    const placePlate = (plate: HTMLDivElement | null, i: number) => {
      if (!plate) return;
      const o = clamp(1 - Math.abs(d - i) * 3.2, 0, 1);
      const y = (i - d) * 26;
      const lo = lastPanelO.current[i];
      const ly = lastPanelY.current[i];
      if (lo !== undefined && ((o === 0 && lo === 0) || (Math.abs(lo - o) < 0.001 && Math.abs(ly - y) < 0.05))) return;
      lastPanelO.current[i] = o;
      lastPanelY.current[i] = y;
      plate.style.opacity = o.toFixed(3);
      if (i < FIRST_SPACE_FLOOR) {
        // the open text lifts into place with the floor (--o), and its words are uncovered once the camera is
        // most of the way there; they stay uncovered until the floor is out of sight, then reset for next time
        plate.style.setProperty("--o", o.toFixed(3));
        const was = arrived.current[i] ?? false;
        const is = was ? o > 0.02 : o > 0.5;
        if (is !== was) {
          arrived.current[i] = is;
          plate.classList.toggle(styles.arrived, is);
        }
      }
      plate.style.transform = mobile || i < FIRST_SPACE_FLOOR ? `translateY(${y.toFixed(1)}px)` : `translateY(calc(-50% + ${y.toFixed(1)}px))`;
      plate.style.pointerEvents = o > 0.6 ? "auto" : "none";
      plate.style.visibility = o < 0.02 ? "hidden" : "visible";
    };
    for (let i = 0; i < SECTION_ORDER.length; i++) {
      const dist = Math.abs(d - i);
      // farther floors sink into the fog; the column is still readable from
      // the surface
      const mono = monoRefs.current[i];
      const fog = Math.max(0.12, 1 - dist * 0.22);
      if (stageShown && mono && Math.abs((lastFogRef.current[i] ?? -1) - fog) >= 0.001) {
        lastFogRef.current[i] = fog;
        mono.style.setProperty("--fog", fog.toFixed(3));
      }
      placePlate(panelRefs.current[i], i);
    }
    backdropRef.current?.setDescent((d - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN), jumped);
    const m = depthMeters(d);
    if (m !== lastMetersRef.current) {
      lastMetersRef.current = m;
      if (gaugeRef.current) gaugeRef.current.textContent = formatDepth(d);
    }
    // the square above the floor dots lights up while the camera is up at
    // the overview (no floor reports "active" there, so it's depth-driven),
    // and stays lit until the first floor comes into focus and its own dot
    // takes over: on the way down there is never a moment with no dot lit
    topDotRef.current?.classList.toggle(styles.dotActive, d <= -FLOOR_FOCUS);

    // ---- below the overview ----
    // the shaft's pieces each fade on their own layer through --shaft (see
    // .leaving in dive.module.css). Fading the stage as one group instead
    // makes the browser draw the whole 3D world offscreen first, every frame,
    // and that drops frames. Once gone, the stage is taken out of hit-testing
    // as well.
    if (shaft !== lastStageO.current && (shaft === 0 || shaft === 1 || Math.abs(lastStageO.current - shaft) >= 0.001)) {
      lastStageO.current = shaft;
      const stage = stageRef.current;
      if (stage) {
        stage.style.setProperty("--shaft", (stageShown ? shaft : 0).toFixed(3));
        stage.classList.toggle(styles.leaving, shaft < 1);
        // Gone, the stage is put away, not hidden. `visibility: hidden` makes the browser throw away what it has
        // drawn of the shaft, and drawing the nearest monoliths again from nothing (their glow is costly) held
        // one frame of the climb back for 80 to 130 ms on the test machine, in the middle of the city's return.
        // With every piece at opacity 0 (--shaft) the browser skips the stage just the same but keeps it ready:
        // no frame over 17 ms in the same test. `inert` takes it out of clicks and away from screen readers, as
        // hiding did; the pointer-events line is for browsers without `inert`.
        stage.inert = !stageShown;
        stage.style.pointerEvents = stageShown ? "" : "none";
      }
    }
    const near = Math.round(clamp(d, DEPTH_MIN, DEPTH_MAX));
    const onFloor = near >= 0;
    const inSpace = near >= FIRST_SPACE_FLOOR;
    const nearHole = near >= FIRST_HOLE_FLOOR;
    // the label names the floor (its number and section), and fades between floors
    const labelO = onFloor ? clamp(1 - Math.abs(d - near) * 3, 0, 1) : 0;
    if (Math.abs(lastLabelO.current - labelO) >= 0.001) {
      lastLabelO.current = labelO;
      if (labelRef.current) {
        labelRef.current.style.opacity = labelO.toFixed(3);
        // faded out it still holds the last floor's words: keep those from screen readers too
        labelRef.current.style.visibility = labelO < 0.02 ? "hidden" : "visible";
      }
    }
    if (near !== lastNear.current) {
      lastNear.current = near;
      if (onFloor) {
        const total = String(SECTION_ORDER.length).padStart(2, "0");
        if (labelNumRef.current) labelNumRef.current.textContent = `[${String(near + 1).padStart(2, "0")}/${total}]  ${SECTION_LABELS[SECTION_ORDER[near]]}`;
      }
    }
    // the gauge out here: a fixed figure at Certifications, then the live
    // distance to the hole's centre
    const radius = nearHole ? holeR(d) : Infinity;
    if (inSpace) {
      const reading = STAGE_GAUGE[SECTION_ORDER[near]] ?? holeGauge(radius);
      const key = reading.label + reading.value;
      if (key !== lastGaugeKey.current) {
        lastGaugeKey.current = key;
        if (holeLabelRef.current) holeLabelRef.current.textContent = reading.label;
        if (holeValueRef.current) holeValueRef.current.textContent = reading.value;
      }
    }
    // firmer plates behind the label and the gauge near the bright disk; and
    // between floors out here the floor dots and the nav links step back
    const travelling = d > FIRST_SPACE_FLOOR + 0.04 && d < DEPTH_MAX && Math.abs(d - near) > 0.35;
    // the scroll hint shows whenever no floor is in focus, which past the
    // city would leave it on screen for the whole of a paced crossing. Up to
    // Experience it behaves as it always has.
    const pastCity = d > FIRST_SPACE_FLOOR - 1;
    // down in the structure under the city: the shade that keeps the open text readable is up
    const under = d > -0.5 && d < FIRST_SPACE_FLOOR - 0.5;
    // on the way between the overview and the first floor, which keeps its own pace: the scroll hint steps
    // back for it too, or it would sit over the whole move asking for the scroll that started it
    const topStretch = d > DEPTH_MIN + 0.02 && d < 0;
    const hud =
      (inSpace ? 1 : 0) + (nearHole ? 2 : 0) + (travelling ? 4 : 0) + (radius < 1 ? 8 : 0) + (pastCity ? 16 : 0) + (under ? 32 : 0) + (topStretch ? 64 : 0);
    if (hud !== lastHud.current) {
      lastHud.current = hud;
      const el = hudRef.current;
      if (el) {
        el.classList.toggle(styles.inSpace, inSpace);
        el.classList.toggle(styles.nearHole, nearHole);
        el.classList.toggle(styles.travel, travelling);
        el.classList.toggle(styles.insideHorizon, radius < 1);
        el.classList.toggle(styles.pastCity, pastCity);
        el.classList.toggle(styles.under, under);
        el.classList.toggle(styles.topStretch, topStretch);
      }
    }
    if (travelling !== lastTravel.current) {
      lastTravel.current = travelling;
      travelRef.current?.(travelling);
    }
  }, [mobile]);

  // a phone turned on its side, or a window dragged across the breakpoint,
  // changes where everything sits: forget what was last written and place it
  // all again, or a plate at rest keeps the other layout's transform
  useEffect(() => {
    lastPanelO.current = [];
    lastPanelY.current = [];
    onFrame(depthRef.current, false);
  }, [onFrame]);

  // a jump across a stretch that keeps its own pace dips the view to black
  // instead of playing it (see useDescent.ts)
  const handleDip = useCallback((on: boolean) => {
    hudRef.current?.classList.toggle(styles.dip, on);
  }, []);

  const handleFloorChange = useCallback(
    (f: number | null) => {
      // the mouse-follow tilt only runs at the overview - reset it as the
      // camera settles on a floor so the scene holds dead still for reading
      if (f !== null) onTilt(0, 0);
      onFloorChange(f === null ? null : SECTION_ORDER[f]);
    },
    [onFloorChange, onTilt]
  );

  const { goTo } = useDescent({
    containerRef,
    enabled: distributed,
    min: DEPTH_MIN,
    max: DEPTH_MAX,
    reducedMotion,
    onFrame,
    onFloorChange: handleFloorChange,
    onDip: handleDip,
  });

  useImperativeHandle(ref, () => ({ goTo }), [goTo]);

  // same stable-callback reasoning as monoRefCbs/panelRefCbs above; goTo
  // itself is already stable (useDescent's own useCallback), so this array
  // only ever gets rebuilt if goTo's identity actually changes.
  const selectCbs = useMemo(() => SECTION_ORDER.map((_, i) => () => goTo(i)), [goTo]);

  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // the mouse-follow tilt is an overview-only flourish: once the camera is
      // on a floor it holds still - otherwise the whole scene shifts under the
      // cursor while reading/hovering panel content, fighting link :hover
      // states and reading as a flicker
      if (reducedMotion || depthRef.current > -0.5) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (!r.width || !r.height) return;
      onTilt((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
    },
    [onTilt, reducedMotion]
  );

  const worldTransition = reducedMotion ? { transition: "none" } : undefined;
  const activeIndex = floor === null ? -1 : SECTION_ORDER.indexOf(floor);

  // getSectionContent is a pure function of (section, renderPdf), and
  // renderPdf here is exactly `activeIndex === i` - so the six panels' whole
  // element trees (the Skills panel alone builds ~40 links) only need
  // rebuilding when activeIndex changes, not on every World render.
  const panelContent = useMemo(
    () => SECTION_ORDER.map((section, i) => getSectionContent(section, activeIndex === i)),
    [activeIndex]
  );

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMove}
      className={`${assembled ? styles.assembled : ""} ${spaceClass} absolute inset-0`}
      style={{ transformOrigin: "50% 50%", touchAction: "none" }}
    >
      <div className={styles.stars} />
      <div className={styles.horizon} />
      <Backdrop ref={backdropRef} start={start} reducedMotion={reducedMotion} />
      <div ref={stageRef} className={styles.stage}>
        <TiltLayer ref={tiltRef} initial={readTilt} onChange={saveTilt} still={reducedMotion}>
          <div className={styles.rig} style={worldTransition}>
            <div ref={worldRef} className={styles.world} style={{ transform: worldTransform(DEPTH_MIN, mobile) }}>
              <ShaftWall x={-wallX(mobile)} mobile={mobile} />
              <ShaftWall x={wallX(mobile)} mobile={mobile} />

              {SECTION_ORDER.map((section, i) => (
                <div key={`ring-${section}`} className={styles.ring} style={{ "--ringPlace": ringPlace(i, mobile) } as React.CSSProperties} />
              ))}

              {SECTION_ORDER.map((section, i) => (
                <div key={`mark-${section}`} className={styles.depthMark} style={{ transform: markPlace(i, mobile) }}>
                  <span className={styles.markNum}>{String(i + 1).padStart(2, "0")}</span>
                  <span className={styles.markLbl}>
                    {SECTION_LABELS[section]} &middot; &minus;{depthMeters(i)} m
                  </span>
                </div>
              ))}

              {SECTION_ORDER.map((section, i) => (
                <Monolith
                  key={section}
                  section={section}
                  index={i}
                  isActive={activeIndex === i}
                  spawned={spawned}
                  distributed={distributed}
                  reducedMotion={reducedMotion}
                  mobile={mobile}
                  innerRef={monoRefCbs[i]}
                  onSelect={selectCbs[i]}
                />
              ))}
            </div>
          </div>
        </TiltLayer>
      </div>

      {/* Everything flat on top of the scene. Its own element, with a class
          list React never rewrites, so the descent can toggle state classes on
          it straight from the frame callback. */}
      <div ref={hudRef} className={styles.hud}>
        <div className={styles.dipCover} aria-hidden="true" />
        <div className={styles.underShade} aria-hidden="true" />
        <div ref={labelRef} className={styles.stageLabel}>
          <p ref={labelNumRef} className={styles.stageNum} />
        </div>
        {SECTION_ORDER.map((section, i) => (
          <div
            key={`plate-${section}`}
            ref={panelRefCbs[i]}
            role="region"
            aria-label={SECTION_LABELS[section]}
            data-scrollpanel=""
            className={`${styles.plate} ${i < FIRST_SPACE_FLOOR ? styles.open : ""} ${i >= FIRST_HOLE_FLOOR ? styles.plateFirm : ""}`}
          >
            {panelContent[i]}
          </div>
        ))}
        <div className={styles.floorDots}>
          <button
            ref={topDotRef}
            type="button"
            title="Overview"
            aria-label="Back up to the overview"
            className={`${styles.dot} ${styles.dotTop}`}
            onClick={() => goTo(DEPTH_MIN)}
          />
          {SECTION_ORDER.map((section, i) => (
            <button
              key={section}
              type="button"
              title={SECTION_LABELS[section]}
              aria-label={`Go to ${SECTION_LABELS[section]}`}
              className={`${styles.dot} ${DOT_TINT[section] ? styles.dotTinted : ""} ${activeIndex === i ? styles.dotActive : ""}`}
              style={DOT_TINT[section] ? ({ "--c": DOT_TINT[section] } as React.CSSProperties) : undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
        <div className={styles.gauge}>
          <div className={styles.gaugeDepth}>
            depth <span ref={gaugeRef}>{formatDepth(DEPTH_MIN)}</span>
          </div>
        </div>
        <div className={styles.holeGauge}>
          <span ref={holeLabelRef} className={styles.holeGaugeLabel} />
          <span ref={holeValueRef} className={styles.holeGaugeValue} />
        </div>
        <div className={`${styles.hint} ${hint ? styles.show : ""}`}>Scroll to descend &mdash; or pick a floor above</div>
      </div>
    </div>
  );
});

export default World;

function Monolith({
  section,
  index,
  isActive,
  spawned,
  distributed,
  reducedMotion,
  mobile,
  innerRef,
  onSelect,
}: {
  section: Section;
  index: number;
  isActive: boolean;
  spawned: boolean;
  distributed: boolean;
  reducedMotion: boolean;
  mobile: boolean;
  innerRef: (el: HTMLDivElement | null) => void;
  onSelect: () => void;
}) {
  // Deepest floor first. All six sit on the exact same point while stacked,
  // painted in DOM order (the deepest floor on top) - so peeling from the
  // deepest means the card you can actually see is always the one that
  // leaves. It also front-loads the longest, fastest shots and ends with the
  // nearest floor easing into the foreground, which settles the burst rather
  // than whipping the farthest one away last.
  const delay = reducedMotion ? 0 : (SECTION_ORDER.length - 1 - index) * STAGGER_MS;
  const revealed = useStaggered(spawned, delay);
  const placed = useStaggered(distributed, delay);
  return (
    <div
      ref={innerRef}
      className={`${styles.mono} ${isActive ? styles.active : ""} ${revealed ? styles.revealed : ""} ${
        placed ? styles.distributed : ""
      }`}
      onClick={onSelect}
      style={{ "--fog": 1, "--place": monoPlace(index, mobile) } as React.CSSProperties}
    >
      <div className={styles.slab} />
      {/* nothing would ever fade this dim overlay away for reduced motion (it
          starts revealed already), so skip rendering it entirely */}
      {!reducedMotion && <div className={styles.slabDim} />}
      <div className={styles.lbl}>{SECTION_LABELS[section]}</div>
    </div>
  );
}

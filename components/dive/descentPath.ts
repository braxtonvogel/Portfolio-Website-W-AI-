/**
 * The numbers the descent shares between its scroll engine (useDescent.ts),
 * its WebGL backdrop (backdropRenderer.ts, spacePass.ts) and its HUD
 * (World.tsx).
 *
 * Depth runs from -1 (the overview) to 6 (Contact). The first two floors are
 * the sunken city. Past Experience the water gives way to space, and the last
 * four floors are the approach to a black hole and the fall through its
 * horizon. Distances out there are in horizon radii (Rs): the event horizon is
 * at 1, light can circle at 1.5, and the disk's inner edge, the last stable
 * orbit, is at 3.
 */

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** GLSL's smoothstep. */
export const sm = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Straight-line interpolation through [x, value] keys, held flat past both ends. */
export function keyed(keys: readonly (readonly [number, number])[], x: number) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (x <= keys[i][0]) {
      const a = keys[i - 1];
      const b = keys[i];
      return lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
    }
  }
  return keys[keys.length - 1][1];
}

/** The space pass draws from this depth on; the water and the city until WATER_UNTIL. */
export const SPACE_FROM = 1.5;
export const WATER_UNTIL = 1.96;
/** The first floor with no water left (Certifications), and the first with the black hole in view (Early Dev). */
export const FIRST_SPACE_FLOOR = 2;
export const FIRST_HOLE_FLOOR = 3;

/**
 * Four stretches keep their own pace however hard the visitor scrolls, in
 * floors per second: the sink from the overview into the structure under the
 * city (so the city is seen going into the haze before the steel comes out of
 * it; quicker coming back up), the change from water to space (so the city is
 * seen burning off), the trip out to the hole, and the fall through its
 * horizon (twice as fast coming back up).
 */
const PACED: readonly { from: number; to: number; down: number; up: number }[] = [
  { from: -1, to: 0, down: 0.75, up: 1.1 },
  { from: 1, to: 2, down: 0.5, up: 0.5 },
  { from: 2, to: 3, down: 0.6, up: 0.6 },
  { from: 5, to: 6, down: 0.4, up: 0.8 },
];
/** A floor is in focus (reported as the current one, its dot and nav link lit) within this much of it. */
export const FLOOR_FOCUS = 0.35;
/** How close to the far floor a paced stretch hands back to the ordinary ease. */
const PACE_RELEASE = 0.04;

/**
 * The speed limit at `depth` when moving in direction `dir` (positive = down)
 * toward `target`, or 0 where there is none. A stretch is capped from the
 * floor it starts at. When the camera is landing on the floor the stretch
 * leads to, the last PACE_RELEASE goes back to the ordinary ease so it settles
 * as softly as anywhere else. When it is passing through, the limit holds all
 * the way to that floor: handing back early would let one eased step, sized
 * by a target several floors off, skip half the next floor in a single frame.
 */
export function paceCap(depth: number, dir: number, target: number) {
  for (const s of PACED) {
    if (dir > 0) {
      const end = target > s.to + 1e-9 ? s.to : s.to - PACE_RELEASE;
      if (depth >= s.from - 1e-9 && depth < end) return s.down;
    } else if (dir < 0) {
      const end = target < s.from - 1e-9 ? s.from : s.from + PACE_RELEASE;
      if (depth > end && depth <= s.to + 1e-9) return s.up;
    }
  }
  return 0;
}

/**
 * Where there is no limit, an eased step may still not carry into a paced
 * stretch: it stops on the floor that stretch starts from (the nearest one in
 * the way), so the stretch is always played from its beginning rather than
 * joined part-way. Returns the step to take.
 */
export function stopAtPaced(depth: number, step: number) {
  let out = step;
  for (const s of PACED) {
    if (step > 0 && depth < s.from - 1e-9 && depth + out > s.from) out = s.from - depth;
    if (step < 0 && depth > s.to + 1e-9 && depth + out < s.to) out = s.to - depth;
  }
  return out;
}

/**
 * A jump of more than one floor that would cross a paced stretch does not
 * play it: the view dips to black and comes back at the destination. A single
 * step always plays its own transition.
 */
export function skipsPacedStretch(from: number, to: number) {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return hi - lo > 1.2 && PACED.some((s) => lo < s.to - PACE_RELEASE && hi > s.from + PACE_RELEASE);
}
/** How long the dip to black holds before the view reappears at the destination. */
export const DIP_MS = 300;

/* ---------- the way in to the black hole, as a function of depth ---------- */

/** Light aimed closer to the centre than this many horizon radii falls in. */
export const B_CRIT = 1.5 * Math.sqrt(3);

const HOLE_R: readonly (readonly [number, number])[] = [
  [2.3, Math.log(3000)],
  [3, Math.log(110)],
  [4, Math.log(22)],
  [5, Math.log(3)],
  [6, Math.log(0.25)],
];
/** The camera's distance from the hole's centre, in horizon radii. */
export const holeR = (depth: number) => Math.exp(keyed(HOLE_R, depth));
/** 0: the camera hovers in place. 1: it is in free fall. */
export const holeFall = (depth: number) => sm(4.2, 5, depth);

/**
 * The two numbers the shader needs about the viewer's motion at radius r (see
 * hole() in spacePass.ts): hovering in place is (sqrt(1 - 1/r), 0); falling
 * freely from far away is (1, sqrt(1/r)), which stays valid inside the
 * horizon, where nothing can hover. `fall` blends between the two.
 */
export function observer(r: number, fall: number): [number, number] {
  if (fall >= 0.999) return [1, 1 / Math.sqrt(r)];
  return [Math.sqrt((1 - 1 / r) / (1 - (fall * fall) / r)), fall / Math.sqrt(r)];
}

/**
 * How far from the hole's centre its shadow reaches, in radians, for a viewer
 * at radius r moving as (A, v): the angle at which a ray's impact parameter
 * equals B_CRIT, found by bisection on the same relation the shader uses.
 */
export function shadowEdge(r: number, A: number, v: number) {
  const f = (th: number) => r * Math.sin(th) - B_CRIT * A * (1 + v * Math.cos(th));
  let lo = r >= 1.5 ? Math.PI : 0;
  let hi = v > 0 ? Math.PI - Math.atan(r / (B_CRIT * A * v)) : Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return Math.PI - (lo + hi) / 2;
}

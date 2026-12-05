import * as THREE from "three";
import { clamp, lerp, sm } from "./descentPath";
import { holeScreen } from "./spacePass";

/**
 * The astronaut on the Early Dev floor: a figure floating beside the far-off
 * black hole, on a white tether that snakes away to a ship off the left of
 * the frame.
 *
 * Two draws on top of the space pass, both in screen space:
 *  - the tether, a ribbon shaded as the round hose it stands for;
 *  - the figure, one small quad whose every pixel walks a ray through a
 *    distance field of the suit (rounded boxes, capsules and spheres blended
 *    into one skin), so its edges and folds stay smooth at any size.
 *
 * It is lit from three sides: the ship's floodlights from the left, the warm
 * glow of the disk from behind on the right, and a little blue from the sky.
 * The camera is travelling toward the hole, so on the way in to this floor
 * the figure grows out from beside it, and on the way on it sweeps out past
 * the edge of the frame.
 */

/** The floor it belongs to (Early Dev). */
const FLOOR = 3;
/** Half the figure's quad, in the suit's own units, and how far back its camera stands. */
const EXT = 1.62;
const CAM = 9;
/** Points along the tether. */
const SEGMENTS = 120;

const QUAD_VERT = /* glsl */ `
  uniform vec2 uCenter, uHalf;
  varying vec2 vUv;
  void main() { vUv = position.xy; gl_Position = vec4(uCenter + position.xy * uHalf, 0.0, 1.0); }
`;

// the light the figure and its tether share. Directions are in view space (x right, y up, z toward the viewer).
const LIGHT_GLSL = /* glsl */ `
  const vec3 L_SHIP = vec3(-0.758, 0.182, 0.627);   // the ship's floods: off the left of the frame, a little toward the viewer
  const vec3 L_DISK = vec3(0.581, 0.140, -0.802);   // the disk's glow: to the right and far behind, so it only catches edges
  const vec3 L_SKY = vec3(0.207, 0.830, 0.518);
  vec3 lightOn(vec3 n) {
    vec3 l = vec3(0.016, 0.022, 0.04);
    l += vec3(0.80, 0.90, 1.00) * 1.05 * max(dot(n, L_SHIP), 0.0);
    l += vec3(1.00, 0.66, 0.34) * 1.5 * max(dot(n, L_DISK), 0.0);
    l += vec3(0.20, 0.30, 0.60) * 0.35 * max(dot(n, L_SKY), 0.0);
    return l;
  }
`;

const BODY_FRAG = /* glsl */ `
  uniform mat3 uRot;                 // the suit's own frame to view space
  uniform float uT, uAlpha, uPx;     // uPx: one screen pixel, in the suit's units
  varying vec2 vUv;
  ${LIGHT_GLSL}

  const vec3 HEAD = vec3(0.0, 0.74, 0.04);
  const vec3 SR = vec3(0.34, 0.27, 0.0), ER = vec3(0.66, 0.06, 0.12), WR = vec3(0.82, 0.36, 0.34);
  const vec3 SL = vec3(-0.34, 0.27, 0.0), EL = vec3(-0.64, -0.06, 0.10), WL = vec3(-0.72, -0.40, 0.30);
  const vec3 HR = vec3(0.16, -0.48, 0.0), KR = vec3(0.25, -0.92, 0.18), AR = vec3(0.30, -1.32, -0.04);
  const vec3 HL = vec3(-0.16, -0.48, 0.0), KL = vec3(-0.21, -0.95, 0.12), AL = vec3(-0.19, -1.36, -0.12);
  const vec3 PACK = vec3(0.0, 0.10, -0.31);
  const vec3 CHEST = vec3(0.0, 0.03, 0.225);

  float sdSphere(vec3 p, float r) { return length(p) - r; }
  float sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r; }
  float sdBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
  float sdRing(vec3 p, float R, float r) { return length(vec2(length(p.xz) - R, p.y)) - r; }
  float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
  // how far along a limb a point is (x) and how far from its axis (y)
  vec2 along(vec3 p, vec3 a, vec3 b) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return vec2(h, length(pa - ba * h)); }
  // the visor's outline on the front of the helmet: below 1 is glass
  float visor(vec3 q) { return q.z > 0.0 ? pow(abs(q.x) / 0.80, 4.0) + pow(abs(q.y - 0.03) / 0.56, 4.0) : 9.0; }

  // distance to the suit (x) and which part is nearest (y)
  vec2 map(vec3 p) {
    // the suit itself: torso, hips and limbs blended into one inflated skin
    float suit = sdBox(p - vec3(0.0, 0.02, 0.0), vec3(0.31, 0.37, 0.21), 0.14);
    suit = smin(suit, sdBox(p - vec3(0.0, -0.42, 0.0), vec3(0.26, 0.15, 0.18), 0.12), 0.1);
    suit = smin(suit, sdCapsule(p, SR, ER, 0.125), 0.07);
    suit = smin(suit, sdCapsule(p, ER, WR, 0.108), 0.05);
    suit = smin(suit, sdCapsule(p, SL, EL, 0.125), 0.07);
    suit = smin(suit, sdCapsule(p, EL, WL, 0.108), 0.05);
    suit = smin(suit, sdCapsule(p, HR, KR, 0.15), 0.08);
    suit = smin(suit, sdCapsule(p, KR, AR, 0.128), 0.05);
    suit = smin(suit, sdCapsule(p, HL, KL, 0.15), 0.08);
    suit = smin(suit, sdCapsule(p, KL, AL, 0.128), 0.05);
    vec2 res = vec2(suit, 0.0);

    // helmet, with the visor set a little into it
    vec3 hq = (p - HEAD) / 0.345;
    float helm = sdSphere(p - HEAD, 0.345) + 0.014 * smoothstep(1.1, 0.98, visor(hq));
    if (helm < res.x) res = vec2(helm, 1.0);

    float pack = sdBox(p - PACK, vec3(0.30, 0.43, 0.14), 0.07);
    if (pack < res.x) res = vec2(pack, 2.0);

    // metal: the neck ring, and the cuffs at wrists and ankles
    float metal = sdRing(p - vec3(0.0, 0.445, 0.02), 0.215, 0.05);
    metal = min(metal, sdCapsule(p, mix(ER, WR, 0.84), mix(ER, WR, 0.93), 0.127));
    metal = min(metal, sdCapsule(p, mix(EL, WL, 0.84), mix(EL, WL, 0.93), 0.127));
    metal = min(metal, sdCapsule(p, mix(KR, AR, 0.82), mix(KR, AR, 0.91), 0.146));
    metal = min(metal, sdCapsule(p, mix(KL, AL, 0.82), mix(KL, AL, 0.91), 0.146));
    if (metal < res.x) res = vec2(metal, 3.0);

    // gloves and boots
    vec3 dR = normalize(WR - ER), dL = normalize(WL - EL);
    vec3 bR = normalize(normalize(AR - KR) * 0.45 + vec3(0.0, 0.0, 0.9)), bL = normalize(normalize(AL - KL) * 0.45 + vec3(0.0, 0.0, 0.9));
    float soft = sdSphere(p - (WR + dR * 0.085), 0.118);
    soft = min(soft, sdSphere(p - (WL + dL * 0.085), 0.118));
    soft = min(soft, sdCapsule(p, AR + normalize(AR - KR) * 0.04, AR + normalize(AR - KR) * 0.07 + bR * 0.17, 0.125));
    soft = min(soft, sdCapsule(p, AL + normalize(AL - KL) * 0.04, AL + normalize(AL - KL) * 0.07 + bL * 0.17, 0.125));
    if (soft < res.x) res = vec2(soft, 4.0);

    float chest = sdBox(p - CHEST, vec3(0.17, 0.115, 0.05), 0.03);
    if (chest < res.x) res = vec2(chest, 5.0);

    float lamp = min(sdSphere(p - (HEAD + vec3(0.335, 0.06, 0.06)), 0.055), sdSphere(p - (HEAD + vec3(-0.335, 0.06, 0.06)), 0.055));
    if (lamp < res.x) res = vec2(lamp, 6.0);
    return res;
  }

  vec3 normalAt(vec3 p) {
    const vec2 e = vec2(0.0018, -0.0018);
    return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
  }

  // how boxed-in a point is by the suit around it: the folds at the joints and under the pack stay dark
  float occlusion(vec3 p, vec3 n) {
    float o = 0.0, w = 1.0;
    for (int i = 1; i <= 4; i++) {
      float h = 0.035 * float(i);
      o += (h - map(p + n * h).x) * w;
      w *= 0.6;
    }
    return clamp(1.0 - 3.2 * o, 0.0, 1.0);
  }

  float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }

  // what the gold visor mirrors: dark sky, a few stars, the ship's two floods, and the hole in its ring of light
  vec3 mirrored(vec3 r) {
    vec3 c = vec3(0.012, 0.02, 0.045);
    c += vec3(0.25, 0.35, 0.6) * pow(max(dot(r, normalize(vec3(-0.3, 0.5, 0.8))), 0.0), 5.0) * 0.5;
    vec3 cell = r * 22.0;
    c += vec3(0.9, 0.95, 1.0) * step(0.93, h31(floor(cell))) * smoothstep(0.2, 0.05, length(fract(cell) - 0.5)) * 1.2;
    c += vec3(0.9, 0.97, 1.0) * smoothstep(0.975, 0.992, dot(r, normalize(vec3(-0.80, 0.22, 0.56)))) * 3.0;
    c += vec3(0.9, 0.97, 1.0) * smoothstep(0.988, 0.996, dot(r, normalize(vec3(-0.66, 0.02, 0.75)))) * 2.2;
    float a = acos(clamp(dot(r, normalize(vec3(0.42, 0.16, 0.89))), -1.0, 1.0));
    c += vec3(1.0, 0.62, 0.25) * (smoothstep(0.05, 0.015, abs(a - 0.17)) * 2.4 + exp(-a * a * 18.0) * 0.35 * smoothstep(0.1, 0.16, a));
    c *= 1.0 - smoothstep(0.13, 0.1, a) * 0.9;
    return c;
  }

  float band(float h, float c, float w) { return smoothstep(w, w * 0.7, abs(h - c)); }

  void main() {
    vec3 rd = normalize(vec3(vUv * ${EXT.toFixed(2)}, -${CAM.toFixed(1)}));
    // the ray in the suit's own frame (v * M is the transpose of M applied to v)
    vec3 rob = vec3(0.0, 0.0, ${CAM.toFixed(1)}) * uRot, rdb = rd * uRot;
    float t = ${(CAM - 1.95).toFixed(2)}, near = 1e3, tNear = t, part = 0.0;
    bool hit = false;
    for (int i = 0; i < 72; i++) {
      vec2 h = map(rob + rdb * t);
      if (h.x < near) { near = h.x; tNear = t; part = h.y; }
      if (h.x < 0.0012) { hit = true; break; }
      t += h.x * 0.9;
      if (t > ${(CAM + 1.95).toFixed(2)}) break;
    }
    // a ray that only just misses still gets a share of the surface it passed: that is the smooth edge
    float cover = hit ? 1.0 : 1.0 - smoothstep(0.0, uPx * 1.4, near);
    if (cover < 0.004) discard;
    vec3 p = rob + rdb * tNear;
    vec3 nb = normalAt(p);
    vec3 n = uRot * nb;
    vec3 v = -rd;
    float ao = occlusion(p, nb);

    vec3 alb = vec3(0.86, 0.87, 0.90);
    vec3 glow = vec3(0.0);
    float gloss = 0.22, shine = 22.0;
    bool glass = false;
    if (part < 0.5) {
      // a stripe round each upper arm and thigh, and darker ribbed folds at the elbows and knees
      float stripe = 0.0;
      vec2 q = along(p, SR, ER); if (q.y < 0.16) stripe = max(stripe, band(q.x, 0.5, 0.075));
      q = along(p, SL, EL); if (q.y < 0.16) stripe = max(stripe, band(q.x, 0.5, 0.075));
      q = along(p, HR, KR); if (q.y < 0.19) stripe = max(stripe, band(q.x, 0.62, 0.05));
      q = along(p, HL, KL); if (q.y < 0.19) stripe = max(stripe, band(q.x, 0.62, 0.05));
      alb = mix(alb, vec3(0.10, 0.62, 0.78), stripe);
      float e = min(min(length(p - ER), length(p - EL)), min(length(p - KR), length(p - KL)));
      alb *= 1.0 - smoothstep(0.19, 0.11, e) * (0.2 + 0.12 * sin(e * 150.0));
      // the weave: a little unevenness so the white is cloth and not plastic
      alb *= 0.94 + 0.06 * sin(p.x * 61.0) * sin(p.y * 67.0 + p.z * 59.0);
    } else if (part < 1.5) {
      float f = visor((p - HEAD) / 0.345);
      float rim = smoothstep(1.26, 1.16, f) * smoothstep(0.96, 1.02, f);
      alb = mix(vec3(0.84, 0.86, 0.89), vec3(0.06, 0.07, 0.09), rim);
      gloss = 0.5; shine = 70.0;
      glass = f < 0.99;
    } else if (part < 2.5) {
      alb = vec3(0.56, 0.59, 0.64);
      vec3 q = p - PACK;
      float seam = smoothstep(0.012, 0.004, abs(abs(q.y) - 0.2)) + smoothstep(0.012, 0.004, abs(q.x));
      alb *= 1.0 - 0.5 * clamp(seam, 0.0, 1.0);
      // a red beacon on the pack's shoulder, blinking
      float b = smoothstep(0.07, 0.035, length(p - vec3(0.2, 0.5, -0.36)));
      glow += vec3(1.0, 0.14, 0.08) * b * (0.3 + 1.7 * step(0.72, fract(uT * 0.7)));
    } else if (part < 3.5) {
      alb = vec3(0.30, 0.33, 0.38); gloss = 0.7; shine = 46.0;
    } else if (part < 4.5) {
      alb = vec3(0.17, 0.19, 0.23); gloss = 0.12;
    } else if (part < 5.5) {
      alb = vec3(0.08, 0.09, 0.11); gloss = 0.4; shine = 50.0;
      vec3 q = p - CHEST;
      float face = step(0.03, q.z);
      float screen = step(abs(q.x + 0.045), 0.08) * step(abs(q.y - 0.02), 0.05) * face;
      glow += vec3(0.25, 0.9, 1.0) * screen * (0.6 + 0.25 * sin(q.y * 260.0 + uT * 2.0)) * 1.1;
      glow += vec3(1.0, 0.7, 0.3) * smoothstep(0.02, 0.01, length(q.xy - vec2(0.105, 0.05))) * face * 1.6;
      glow += vec3(0.5, 1.0, 0.7) * smoothstep(0.02, 0.01, length(q.xy - vec2(0.105, -0.01))) * face * 1.4;
    } else {
      alb = vec3(0.9); glow += vec3(1.0, 0.98, 0.92) * 1.6;
    }

    vec3 col = alb * lightOn(n) * ao;
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    // the disk behind catches every edge that faces it
    col += vec3(1.0, 0.68, 0.38) * fres * (0.2 + 0.8 * max(dot(n, L_DISK) * 0.5 + 0.5, 0.0)) * 0.55 * ao;
    col += gloss * ao * (vec3(0.8, 0.9, 1.0) * pow(max(dot(n, normalize(L_SHIP + v)), 0.0), shine) + vec3(1.0, 0.7, 0.4) * pow(max(dot(n, normalize(L_DISK + v)), 0.0), shine));
    if (glass) {
      // a gold film: it mirrors what is in front of it tinted gold, and carries a warm sheen of its own that is
      // strongest up and to the left, toward the ship's floods, so the visor reads as gold even against black sky
      vec3 seen = mirrored(reflect(rd, n));
      float sheen = 0.5 + 0.5 * dot(n, normalize(vec3(-0.40, 0.55, 0.73)));
      col = seen * vec3(1.0, 0.80, 0.42) * 1.2
        + vec3(0.95, 0.60, 0.18) * (0.07 + 0.42 * sheen * sheen * sheen)
        + vec3(1.0, 0.84, 0.52) * fres * 0.8
        + vec3(1.0, 0.93, 0.78) * pow(max(dot(n, normalize(L_SHIP + v)), 0.0), 48.0) * 1.3
        + col * 0.1;
    }
    col += glow;
    col = 1.0 - exp(-col * 1.35);
    gl_FragColor = vec4(col, cover * uAlpha);
  }
`;

const TETHER_VERT = /* glsl */ `
  attribute vec2 aSide;   // which way "across" points on screen
  attribute vec2 aAt;     // x: -1..1 across the hose, y: how far along it, in pixels
  varying vec2 vSide, vAt;
  void main() { vSide = aSide; vAt = aAt; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const TETHER_FRAG = /* glsl */ `
  uniform float uAlpha;
  varying vec2 vSide, vAt;
  ${LIGHT_GLSL}
  void main() {
    float u = vAt.x;
    float a = smoothstep(1.0, 1.0 - fwidth(u) * 1.5, abs(u));
    if (a < 0.004) discard;
    // a flat ribbon shaded as the round hose it stands for
    vec3 n = normalize(vec3(vSide * u, sqrt(max(1.0 - u * u, 0.0))));
    vec3 alb = vec3(0.94, 0.95, 0.97) * (0.9 + 0.1 * step(0.5, fract(vAt.y / 11.0)));
    vec3 col = alb * (lightOn(n) + 0.22);
    col += vec3(1.0, 0.68, 0.38) * pow(1.0 - n.z, 3.0) * (0.2 + 0.8 * max(dot(n, L_DISK) * 0.5 + 0.5, 0.0)) * 0.4;
    col = 1.0 - exp(-col * 1.35);
    gl_FragColor = vec4(col, a * uAlpha);
  }
`;

export type AstronautView = {
  /** Raw depth, -1 to 6. */
  depth: number;
  /** Seconds. Held at 0 under reduced motion. */
  time: number;
  aspect: number;
  narrow: boolean;
  /** The drawing buffer, in pixels. */
  bufferWidth: number;
  bufferHeight: number;
  /** Pointer, -0.5 to 0.5 from the centre, y up. */
  pointerX: number;
  pointerY: number;
};

type V2 = [number, number];
const bez = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** Is the figure on screen at this depth at all? */
export const astronautShows = (depth: number) => Math.abs(depth - FLOOR) < 0.52;

export function createAstronaut() {
  const bodyU = {
    uCenter: { value: new THREE.Vector2() },
    uHalf: { value: new THREE.Vector2(1, 1) },
    uRot: { value: new THREE.Matrix3() },
    uT: { value: 0 },
    uAlpha: { value: 0 },
    uPx: { value: 0.01 },
  };
  const bodyMat = new THREE.ShaderMaterial({ uniforms: bodyU, vertexShader: QUAD_VERT, fragmentShader: BODY_FRAG, transparent: true, depthTest: false, depthWrite: false });
  const body = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bodyMat);
  body.frustumCulled = false;
  body.renderOrder = -1.7;
  body.visible = false;

  const count = (SEGMENTS + 1) * 2;
  const pos = new Float32Array(count * 3);
  const side = new Float32Array(count * 2);
  const at = new Float32Array(count * 2);
  const index = new Uint16Array(SEGMENTS * 6);
  for (let i = 0; i < SEGMENTS; i++) {
    const a = i * 2;
    index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  const tetherGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const sideAttr = new THREE.BufferAttribute(side, 2);
  const atAttr = new THREE.BufferAttribute(at, 2);
  for (const a of [posAttr, sideAttr, atAttr]) a.setUsage(THREE.DynamicDrawUsage);
  tetherGeo.setAttribute("position", posAttr);
  tetherGeo.setAttribute("aSide", sideAttr);
  tetherGeo.setAttribute("aAt", atAttr);
  tetherGeo.setIndex(new THREE.BufferAttribute(index, 1));
  const tetherU = { uAlpha: { value: 0 } };
  const tetherMat = new THREE.ShaderMaterial({ uniforms: tetherU, vertexShader: TETHER_VERT, fragmentShader: TETHER_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const tether = new THREE.Mesh(tetherGeo, tetherMat);
  tether.frustumCulled = false;
  tether.renderOrder = -1.8;
  tether.visible = false;

  // the centre line of the tether, in screen heights from the centre of the screen (y up)
  const line = new Float32Array((SEGMENTS + 1) * 2);
  const snake = new Float32Array((SEGMENTS + 1) * 2);

  /** Places everything for this frame. Returns whether there is anything to draw. */
  function update(view: AstronautView): boolean {
    const x = view.depth - FLOOR;
    const alpha = sm(-0.5, -0.18, x) * (1 - sm(0.2, 0.5, x));
    const shown = alpha > 0.003;
    body.visible = shown;
    tether.visible = shown;
    if (!shown) return false;

    const { aspect, narrow, time: t } = view;
    // everything in screen heights from the centre, so nothing stretches with the window's shape
    const hole = holeScreen(narrow);
    const hc: V2 = [(hole.x + view.pointerX * 0.02) * aspect, hole.y + view.pointerY * 0.02];
    // where the figure rests: left of the hole beside the panel; up and to the left of it above the panel on a phone
    const rest: V2 = narrow ? [-0.295 * aspect, 0.268] : [-0.33 * aspect, -0.07];
    const half0 = narrow ? 0.095 : 0.245;
    // the camera is travelling toward the hole: things beside the path grow out from it and sweep off past the frame.
    // Flat through the floor itself, so the figure comes to rest as the camera does
    const k = Math.exp(3 * x * Math.abs(x));
    const toScreen = (p: V2): V2 => [hc[0] + (p[0] - hc[0]) * k, hc[1] + (p[1] - hc[1]) * k];
    // nearer than the hole, so it slides further with the pointer; and it bobs
    const bobX = Math.sin(t * 0.43 + 0.7) * 0.004;
    const bobY = Math.sin(t * 0.61) * 0.011;
    const c = toScreen([rest[0] + view.pointerX * 0.03 * aspect + bobX, rest[1] + view.pointerY * 0.03 + bobY]);
    const half = half0 * k;

    // a slow tumble about a three-quarter view: turned toward the hole, leaning back a little
    const yaw = 0.62 + Math.sin(t * 0.21) * 0.16;
    const pitch = 0.1 + Math.sin(t * 0.17 + 1.1) * 0.07;
    const roll = -0.3 + Math.sin(t * 0.13 + 2.3) * 0.09;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch), cz = Math.cos(roll), sz = Math.sin(roll);
    // R = Ry(yaw) Rx(pitch) Rz(roll), row by row
    const r00 = cy * cz + sy * sx * sz, r01 = -cy * sz + sy * sx * cz, r02 = sy * cx;
    const r10 = cx * sz, r11 = cx * cz, r12 = -sx;
    const r20 = -sy * cz + cy * sx * sz, r21 = sy * sz + cy * sx * cz, r22 = cy * cx;
    bodyU.uRot.value.set(r00, r01, r02, r10, r11, r12, r20, r21, r22);
    bodyU.uCenter.value.set((c[0] * 2) / aspect, c[1] * 2);
    bodyU.uHalf.value.set((half * 2) / aspect, half * 2);
    bodyU.uT.value = t;
    bodyU.uAlpha.value = alpha;
    bodyU.uPx.value = EXT / Math.max(1, half * view.bufferHeight);
    tetherU.uAlpha.value = alpha;

    // the tether: from the foot of the pack, down and round in an S, and away off the left of the frame to the ship
    const unit = half / EXT; // one of the suit's units on screen
    const ax = -0.2, ay = -0.3, az = -0.42; // where it plugs in, in the suit's frame
    const a: V2 = [c[0] + (r00 * ax + r01 * ay + r02 * az) * unit, c[1] + (r10 * ax + r11 * ay + r12 * az) * unit];
    const end = toScreen([-0.5 * aspect - 0.7, rest[1] + (narrow ? -0.1 : 0.17)]);
    const s0 = half / 0.2;
    const b1: V2 = [a[0] - 0.03 * s0, a[1] - 0.24 * s0];
    const b2: V2 = [lerp(a[0], end[0], 0.5), lerp(a[1], end[1], 0.5) + 0.26 * s0];
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = i / SEGMENTS;
      line[i * 2] = bez(a[0], b1[0], b2[0], end[0], s);
      line[i * 2 + 1] = bez(a[1], b1[1], b2[1], end[1], s);
    }
    // it snakes: slack line in no gravity. Wide slow bends run along it toward the ship, with a finer ripple on
    // top; none at the plug, where the suit holds it
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = i / SEGMENTS;
      const i0 = Math.max(0, i - 1), i1 = Math.min(SEGMENTS, i + 1);
      const tx = line[i1 * 2] - line[i0 * 2], ty = line[i1 * 2 + 1] - line[i0 * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      const wave =
        sm(0, 0.3, s) * s0 * (0.048 * Math.sin(s * 11.5 - t * 0.38) + 0.017 * Math.sin(s * 23.0 + t * 0.55 + 1.3) + 0.006 * Math.sin(s * 47.0 - t * 0.9));
      snake[i * 2] = line[i * 2] + (-ty / tl) * wave;
      snake[i * 2 + 1] = line[i * 2 + 1] + (tx / tl) * wave;
    }
    const px = view.bufferHeight; // pixels per screen height
    let run = 0;
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = i / SEGMENTS;
      const i0 = Math.max(0, i - 1), i1 = Math.min(SEGMENTS, i + 1);
      let tx = snake[i1 * 2] - snake[i0 * 2], ty = snake[i1 * 2 + 1] - snake[i0 * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const nx = -ty, ny = tx;
      const mx = snake[i * 2], my = snake[i * 2 + 1];
      // half its width, in screen heights. Thicker toward the near end: the ship is closer to the viewer than the figure
      const w = (lerp(2.3, 5.6, Math.pow(s, 1.2)) * clamp(s0, 0.45, 2.4)) / 720;
      if (i > 0) run += tl * 0.5 * px;
      for (let j = 0; j < 2; j++) {
        const sgn = j === 0 ? -1 : 1;
        const o = (i * 2 + j) * 3;
        pos[o] = ((mx + nx * w * sgn) * 2) / aspect;
        pos[o + 1] = (my + ny * w * sgn) * 2;
        pos[o + 2] = 0;
        const q = (i * 2 + j) * 2;
        side[q] = nx;
        side[q + 1] = ny;
        at[q] = sgn;
        at[q + 1] = run;
      }
    }
    posAttr.needsUpdate = true;
    sideAttr.needsUpdate = true;
    atAttr.needsUpdate = true;
    return true;
  }

  return {
    objects: [tether, body] as THREE.Object3D[],
    update,
    dispose() {
      body.geometry.dispose();
      bodyMat.dispose();
      tetherGeo.dispose();
      tetherMat.dispose();
    },
  };
}

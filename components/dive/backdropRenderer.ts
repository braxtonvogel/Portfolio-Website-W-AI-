import * as THREE from "three";
import { buildScene, makeNoiseTexture, halfHeightAt, FOV, MOTE_DEPTH, BUILD_DURATION, RIG_LEVEL, type SceneData } from "./backdropScene";
import { DEPTH_MAX, DEPTH_MIN } from "./sections";
import { SPACE_FROM, WATER_UNTIL, clamp, lerp, sm } from "./descentPath";
import { SPACE_FRAG, SPACE_VERT, applySpaceState, spaceState, spaceUniforms } from "./spacePass";
import { astronautShows, createAstronaut } from "./astronaut";

/**
 * Owns the WebGL side of the backdrop: one canvas, four draw calls (water
 * background, dissolving city, mast beacons, marine snow), one clock - and,
 * past the second floor, a fifth: the full-screen space pass (spacePass.ts)
 * that the water thins out over.
 *
 * Up at the overview this is the city-only renderer: everything the floors
 * below add sits where it does nothing. Descending from there the camera
 * sinks into the steel structure under the city (buildRig in
 * backdropScene.ts), in two beats that follow the depth and nothing else:
 * first the city goes back into the water while the water turns to one thick
 * teal haze, then the structure comes out of that haze, nearest steel first
 * (see uRigIn). Dark silt hangs in the haze (one more small draw, only down
 * there). Education is one
 * level of that structure down, Experience two. On both the pointer turns
 * the camera's head (see LOOK_* below) instead of sliding it. Past
 * Experience the structure burns off top first (1.2 to 1.78) and the water
 * thins to stars (1.6 to 1.96).
 *
 * The city is revealed by a noise dissolve: every surface compares a baked
 * noise field against a rising per-structure threshold, so it emerges as
 * irregular patches that spread and merge, with a bright "burning" rim
 * tracing the edge of each patch. Once the threshold passes the top of the
 * noise range the rim is gone and only the dark structure remains.
 *
 * Loaded via a dynamic import from Backdrop.tsx so three.js only ships to the
 * desktop dive world. Kept cheap for integrated graphics: no post-processing,
 * one texture lookup or two per pixel, device pixel ratio capped, half rate
 * once idle, and the loop stops entirely while faded out behind a section.
 */

export type BackdropController = {
  setStart(v: boolean): void;
  /** 0 = overview, 1 = deepest floor. `snap` skips the backdrop's own lag (a jump that reappears at its destination). */
  setDescent(t: number, snap?: boolean): void;
  dispose(): void;
};

// how far the camera sinks over the whole descent (world units) - the city
// rises past the viewer as they go down
const DESCENT_Y = 14;
// Among the structure under the city the pointer does not slide the camera
// (that is the overview's parallax): it turns its head. The turn follows the
// pointer's movement, not where it is: the view swings toward wherever the
// pointer travels, and once the pointer has rested it drifts back to straight
// ahead. Nothing slides against anything else, the whole view turns as one.
// The amounts are how far the middle of the picture shifts for the pointer
// crossing half the window, as a share of the window's width (yaw) or height
// (pitch); LOOK_MAX caps how much travel can pile up, in half-windows.
const LOOK_YAW = 0.035;
const LOOK_PITCH = 0.052;
const LOOK_MAX = 1.5;
// the head has weight: it follows its turn as a critically damped spring with this time constant (seconds), so
// it starts gently, never overshoots, and carries on a moment after the pointer has stopped
const LOOK_TAU = 0.2;
// how long the pointer has to be still before the view starts home, and how fast the turn then drains away
const LOOK_REST_MS = 500;
const LOOK_DRAIN_TAU = 0.12;
// how thick the haze is down there: the share of a thing's own colour lost
// per world unit of distance
const RIG_FOG = 0.0066;
// The structure is not switched on, it comes out of the haze: on the way down
// from the overview the haze starts at this many times RIG_FOG, far too thick
// to show even the nearest steel, and thins to it. Because haze hides by
// distance, the tower beside the camera shows first and the wall of trusses
// behind everything last. RIG_IN_FROM is the depth where the thinning starts:
// before the last of the city has gone into the water (see cityFade), because
// the first steel only becomes visible some way into it, and a longer wait
// leaves the screen empty for a beat too long. RIG_IN_TO is where it ends: a
// little above the Education floor, so the whole structure is there before
// the camera settles and the headline comes in.
const RIG_THICK = 8;
const RIG_IN_FROM = -0.7;
const RIG_IN_TO = -0.12;

// the backdrop is fogged, grainy and soft by design - at 1.25x it is
// indistinguishable from native resolution and shades a third fewer pixels
// than 1.5x on a 2x display; the CSS world on top stays fully sharp regardless
const MAX_DPR = 1.25;
// once the city has revealed only the snow, grain and beacons move - 24fps is
// plenty for a slow drift and leaves the CSS compositor the headroom it needs
const IDLE_FRAME_MS = 1000 / 24;
const PARALLAX_X = 3.2;
const PARALLAX_Y = 2.0;

// the space floors always have something moving (the disk, the stars), so
// their idle rate is a little higher than the water's
const SPACE_IDLE_FRAME_MS = 1000 / 30;
// how far the camera sinks on top of DESCENT_Y between Experience and
// Certifications, so the last of the city drops away below the frame
const CROSSING_Y = 22;
// The water and the city always render at full resolution. Only once the
// water is gone, if frames run slow while the view is moving, do the space
// floors give up resolution a step at a time, down to half. Every step has to
// buy a faster frame: if it does not, the GPU was never the limit (a
// throttled tab looks exactly like a slow GPU from in here), so the step is
// undone after one sample and the scaler stops for good.
const SLOW_FRAME_MS = 24;
const SAMPLE_FRAMES = 45;

// the water: a depth gradient (lighter toward the surface) with the soft glow
// of light filtering down from above - shared by the background and by the
// fog so distant structures sink into exactly the water behind them
const WATER_GLSL = /* glsl */ `
  uniform float uAspect;
  uniform float uDepth;
  uniform float uTime;
  uniform float uMurk;  // 0 at the overview, 1 down among the structure under the city
  uniform float uLevel; // 0 at its first level, 1 at its second
  uniform vec2 uLook;   // how far the view has turned down there, as a share of the frame: the light turns with it
  // volumetric light: three shafts fanning down from above the frame, slowly
  // swaying and breathing, brightest near the top and fading toward the floor
  // and with depth. Screen-space, so they fall over the city as well as the
  // water behind it.
  float rays(vec2 s) {
    s += uLook;
    float t = max(uTime, 0.0);
    float r = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float x0 = 0.24 + fi * 0.26 + sin(t * (0.11 + fi * 0.03) + fi * 2.1) * 0.05;
      float slope = (fi - 1.0) * 0.16;
      float cx = x0 + (1.0 - s.y) * slope;
      float wdt = 0.04 + fi * 0.012 + (1.0 - s.y) * 0.035;
      float d = (s.x - cx) / wdt;
      r += exp(-d * d) * (0.6 + 0.4 * sin(t * 0.6 + fi * 1.9));
    }
    r *= smoothstep(0.0, 0.8, s.y);
    return r * (1.0 - 0.65 * uDepth);
  }
  vec3 water(vec2 s) {
    // the deeper the descent, the darker the water and the fainter the light
    // filtering down from the surface
    vec3 deep = mix(vec3(0.022, 0.105, 0.135), vec3(0.006, 0.028, 0.042), uDepth);
    vec3 shallow = mix(vec3(0.078, 0.31, 0.355), vec3(0.024, 0.11, 0.14), uDepth);
    vec3 c = mix(deep, shallow, smoothstep(0.0, 1.0, s.y));
    vec2 p = (s - vec2(0.5, 1.12)) * vec2(uAspect, 1.0);
    c += vec3(0.55, 0.78, 0.72) * exp(-dot(p, p) * 3.2) * 0.34 * (1.0 - 0.75 * uDepth);
    // down among the structure the water is one thick teal haze: far lighter low in the frame than the open
    // sea above it, and brightest up and to the right, where the light comes in
    vec3 murk = mix(vec3(0.058, 0.222, 0.250), vec3(0.092, 0.300, 0.328), smoothstep(0.0, 1.0, s.y));
    // the light and the clouds are out in the water, not on the lens: they turn with the view
    vec2 sl = s + uLook;
    vec2 q = (sl - vec2(0.82, 1.05)) * vec2(uAspect, 1.0);
    murk += vec3(0.16, 0.25, 0.24) * exp(-dot(q, q) * 1.5) * 0.26;
    // slow clouds of brighter and darker water passing through: with the pointer still, the only thing
    // down here that moves besides the snow. Half a minute or so from one to the next.
    float wt = max(uTime, 0.0);
    float cloud = 0.5 * sin(sl.x * 2.7 + wt * 0.21 + 1.6 * sin(sl.y * 2.1 - wt * 0.13))
      + 0.5 * sin(sl.x * 1.3 - sl.y * 1.9 - wt * 0.17 + 2.0);
    murk *= 1.0 + 0.10 * cloud;
    murk *= 1.0 - 0.2 * uLevel;
    return mix(c, murk, uMurk);
  }
  float grain(vec2 fragCoord, float t) {
    return fract(sin(dot(fragCoord + mod(t, 10.0) * 37.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  }
`;

const BG_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;
const BG_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uAlpha; // the water-to-space fade, 1 = untouched
  ${WATER_GLSL}
  void main() {
    vec3 c = water(vUv);
    // the shafts of light are fainter down in the haze
    c += vec3(0.5, 0.86, 0.92) * rays(vUv) * 0.3 * (1.0 - 0.45 * uMurk);
    c += grain(gl_FragCoord.xy, uTime) * 0.035;
    gl_FragColor = vec4(c, uAlpha);
  }
`;

const CITY_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aColor;
  attribute float aRel;
  attribute vec2 aTiming;
  attribute float aEmissive;
  attribute float aRig;
  varying float vRig;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vProg;
  varying float vRel;
  varying float vEmis;
  varying float vDist;
  void main() {
    vWorld = position;
    vNormal = normal;
    vColor = aColor;
    vRel = aRel;
    vEmis = aEmissive;
    vRig = aRig;
    // the city builds in on the clock; the structure under it takes no part in that dissolve (it is always
    // whole, and shows or not by the haze: see uRigIn in the fragment shader)
    vProg = mix(clamp((uTime - aTiming.x) / aTiming.y, 0.0, 1.0), 1.0, aRig);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const CITY_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uFade;
  uniform vec2 uRes;
  uniform float uOut;   // the dissolve run backwards as the city is left behind, 0 = untouched
  uniform float uAlpha; // the water-to-space fade, 1 = untouched
  uniform float uRigFog;
  uniform float uRigHaze; // how much thicker than uRigFog the haze still is: the structure is coming out of it. 0 at rest
  uniform float uRigIn;   // 0 up at the overview, where none of the structure may show; 1 from early on the way down
  varying float vRig;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vProg;
  varying float vRel;
  varying float vEmis;
  varying float vDist;
  ${WATER_GLSL}
  void main() {
    if (vProg <= 0.0) discard;
    // the city sinks back into the water as the camera goes under it (uFade), and the structure down there
    // comes out of the haze after it: what shows of a piece is what the extra haze lets through over its
    // distance, so the nearest steel leads and the farthest comes last. Whichever of the two is all water is
    // dropped outright, or it would still hide what stands behind it
    float fade = mix(uFade, uRigIn * exp(-pow(max(vDist * uRigHaze, 1e-6), 1.4)), vRig);
    if (fade < 0.004) discard;
    // project the noise onto the surface along its dominant axis so patches
    // stay coherent across the front and side faces of a box
    vec3 an = abs(vNormal);
    vec2 uv = an.z > 0.5 ? vWorld.xy : (an.x > 0.5 ? vWorld.zy : vWorld.xz);
    float n = texture2D(uNoise, uv / 34.0).r;
    // rising threshold, biased a little so the lower floors lead
    float thr = vProg * 1.35 - 0.2 * vRel;
    float d = thr - n;
    if (d < 0.0) discard;
    float rim = 1.0 - smoothstep(0.0, 0.08, d);
    float core = 1.0 - smoothstep(0.0, 0.022, d);
    // leaving the city: the same dissolve run backwards with the same burning
    // rim, top of each structure first - tops go during the first half, bases
    // during the second, all gone at uOut = 1
    if (uOut > 0.0) {
      float n2 = texture2D(uNoise, uv / 34.0 + vec2(0.43, 0.71)).r;
      float d2 = n2 - (uOut * 1.5 - 0.45 * (1.0 - vRel));
      if (d2 < 0.0) discard;
      float on = smoothstep(0.0, 0.06, uOut);
      rim = max(rim, (1.0 - smoothstep(0.0, 0.08, d2)) * on);
      core = max(core, (1.0 - smoothstep(0.0, 0.022, d2)) * on);
    }

    float light = 0.74 + 0.36 * max(vNormal.y, 0.0) + 0.12 * max(vNormal.z, 0.0);
    // the steel under the city is lit from up and to the right, where the water is brightest: faces turned that
    // way are plainly lighter than the ones turned away, so a beam reads as a solid, not as a cut-out
    light = mix(light, 0.80 + 0.55 * max(dot(vNormal, vec3(0.42, 0.78, 0.46)), 0.0), vRig);
    float grime = texture2D(uNoise, uv / 9.0 + vec2(0.37, 0.11)).g;
    // caustic light dancing on the upward faces: two drifting noise reads,
    // sharpened, so the rooftops and ledges flicker like a pool floor
    float t = max(uTime, 0.0);
    float ca = texture2D(uNoise, uv * 0.045 + vec2(t * 0.02, t * 0.013)).r;
    float cb = texture2D(uNoise, uv * 0.03 - vec2(t * 0.017, t * 0.006)).g;
    float caustic = smoothstep(0.52, 0.9, ca * 0.55 + cb * 0.55) * max(vNormal.y, 0.0) * (1.0 - 0.6 * uDepth);
    vec3 base = vColor * mix(light * mix(0.8, 1.2, grime), 1.0, vEmis) * (1.0 + caustic * 1.4);

    vec2 s = gl_FragCoord.xy / uRes;
    vec3 fogCol = water(s);
    // fog closes in with depth so distant structures sink away as you go down
    float fog = smoothstep(55.0 - 20.0 * uDepth, 235.0 - 80.0 * uDepth, vDist) * 0.92;
    // under the city the haze is thick, and thickens faster than the distance: the nearest steel keeps most of
    // its own grey, the far towers are little more than a darker patch of water
    fog = mix(fog, (1.0 - exp(-pow(vDist * uRigFog, 1.4))) * 0.965, vRig);
    vec3 col = mix(base, fogCol, fog);
    col += vec3(0.6, 0.98, 1.0) * (rim * 0.45 + core * 1.25) * (1.0 - fog * 0.6);
    // the light shafts fall over the buildings too, fainter where they're near
    float shafts = rays(s);
    col += vec3(0.5, 0.86, 0.92) * shafts * 0.22 * (0.5 + 0.5 * fog);
    // fading out = sinking back into the water rather than going transparent: into exactly what the
    // background draws behind it (BG_FRAG), light shafts included, so nothing is left as a paler or darker
    // ghost where a shaft crosses it
    vec3 behind = fogCol + vec3(0.5, 0.86, 0.92) * shafts * 0.3 * (1.0 - 0.45 * uMurk);
    col = mix(behind, col, fade);
    col += grain(gl_FragCoord.xy, uTime) * 0.04;
    gl_FragColor = vec4(col, uAlpha);
  }
`;

const LIGHT_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform float uDpr;
  attribute vec2 aTiming;
  attribute float aPhase;
  varying vec4 vColor;
  void main() {
    float p = clamp((uTime - aTiming.x) / aTiming.y, 0.0, 1.0);
    float on = smoothstep(0.85, 1.0, p);
    float blink = 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * 4.0 + aPhase));
    vColor = vec4(0.85, 0.98, 1.0, on * blink * uFade * 0.8);
    gl_PointSize = 4.0 * uDpr;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOTE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uFade;
  uniform float uDpr;
  uniform vec2 uHalf;
  uniform float uDist;
  uniform float uMurk;
  attribute vec2 aNorm;
  attribute vec3 aA;    // r, vy, f
  attribute vec3 aB;    // p, a, tw
  varying vec4 vColor;
  void main() {
    float appear = clamp((uTime - 0.2) / 1.5, 0.0, 1.0);
    float y = fract(aNorm.y - uTime * aA.y);
    float x = aNorm.x + sin(uTime * aA.z + aB.x) * 0.01;
    vec3 p = vec3((x - 0.5) * 2.0 * uHalf.x, (0.5 - y) * 2.0 * uHalf.y, -uDist);
    float a = clamp(appear * aB.y * (0.65 + 0.35 * sin(uTime * aB.z + aB.x)), 0.0, 1.0);
    // the snow thins to a third once the camera is down on a floor, and among the structure under the city
    // these pale flecks are gone: the dark silt (SILT_VERT) is what hangs in the water there
    vColor = vec4(0.72, 0.93, 0.93, a * mix(0.3, 1.0, uFade) * (1.0 - uMurk));
    gl_PointSize = aA.x * 2.2 * uDpr;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

// Silt hanging in the water among the structure under the city: small soft specks, darker than the water behind
// them and never lit, there to keep the open water from looking empty. They live in the world, not on the screen,
// so they slide past as the camera sinks and turn with its head. Each one wraps round a box of its own that
// follows the camera and is sized to the view at its distance, so there are as many in view at any level, and
// it comes back somewhere else across the view each time round.
const SILT_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uDpr;
  uniform float uMurk;
  uniform float uCamY;
  uniform float uAspect;
  uniform vec2 uRes;
  attribute vec3 aBase;  // across (0 to 1), height, distance (negative z)
  attribute vec4 aKind;  // size (world), rise (world units a second), phase, darkness
  varying vec4 vColor;
  void main() {
    float t = max(uTime, 0.0);
    float tanHalf = ${Math.tan((FOV * Math.PI) / 360).toFixed(5)};
    float depth = -aBase.z;
    // its box: the view at its distance and a margin for the head turning, top to bottom and side to side
    float span = 2.0 * (depth * tanHalf * 1.35 + 2.0);
    float halfW = depth * tanHalf * uAspect * 1.25 + 2.0;
    float k = (aBase.y + t * aKind.y - uCamY) / span + 0.5;
    float lap = floor(k);
    float up = fract(k) - 0.5;
    vec3 p = vec3(
      (fract(aBase.x + lap * 0.61803) * 2.0 - 1.0) * halfW + sin(t * 0.17 + aKind.z) * 0.9,
      uCamY + up * span,
      aBase.z + cos(t * 0.13 + aKind.z * 1.7) * 0.8
    );
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = max(-mv.z, 1.0);
    float px = aKind.x * uRes.y / (2.0 * tanHalf * dist);
    float least = 2.5 * uDpr;
    float most = 0.03 * uRes.y;
    gl_PointSize = clamp(px, least, most);
    // lost to the haze with distance, and nothing right against the lens
    float a = aKind.w * uMurk * exp(-dist * 0.009) * smoothstep(3.5, 9.0, dist);
    // the nearest are the largest and the least in focus: wide and faint
    a *= mix(1.0, 0.5, smoothstep(least * 1.5, most, px));
    // nothing at the very edge of its box, so one never pops as it wraps
    a *= 1.0 - smoothstep(0.44, 0.5, abs(up));
    // one too small for its pixel fades instead of flickering
    a *= clamp(px / least, 0.35, 1.0);
    vColor = vec4(0.014, 0.062, 0.076, a);
    gl_Position = projectionMatrix * mv;
  }
`;

const SOFT_FRAG = /* glsl */ `
  varying vec4 vColor;
  uniform float uAlpha; // the water-to-space fade, 1 = untouched
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = vColor.a * smoothstep(0.5, 0.12, r) * uAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb, a);
  }
`;

function attr(arr: Float32Array, size: number) {
  return new THREE.BufferAttribute(arr, size);
}

export function mountBackdrop(
  canvas: HTMLCanvasElement,
  opts: { reducedMotion: boolean; start: boolean; descent: number }
): BackdropController | null {
  let renderer: THREE.WebGLRenderer;
  try {
    // antialiased: down among the structure under the city the rails and screens are a pixel or two wide
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  } catch {
    // no WebGL - the CSS scene stands on its own, exactly as before
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  camera.position.set(0, 0, 0);

  const noiseData = makeNoiseTexture(256);
  const noise = new THREE.DataTexture(noiseData, 256, 256, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.minFilter = THREE.LinearFilter;
  noise.magFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  // the city reads the noise exactly as before (linear, no mips); the space
  // pass reads a mip-mapped copy of the same field
  const spaceNoise = new THREE.DataTexture(noiseData, 256, 256, THREE.RGBAFormat);
  spaceNoise.wrapS = spaceNoise.wrapT = THREE.RepeatWrapping;
  spaceNoise.minFilter = THREE.LinearMipmapLinearFilter;
  spaceNoise.magFilter = THREE.LinearFilter;
  spaceNoise.generateMipmaps = true;
  spaceNoise.needsUpdate = true;

  const uniforms = {
    uTime: { value: -1 },
    uFade: { value: 1 },
    uDpr: { value: 1 },
    uAspect: { value: 1 },
    uDepth: { value: opts.descent },
    uRes: { value: new THREE.Vector2(1, 1) },
    uHalf: { value: new THREE.Vector2(1, 1) },
    uDist: { value: MOTE_DEPTH },
    uNoise: { value: noise },
    uOut: { value: 0 },
    uAlpha: { value: 1 },
    uRigFog: { value: RIG_FOG },
    uRigHaze: { value: 0 },
    uRigIn: { value: 0 },
    uMurk: { value: 0 },
    uLevel: { value: 0 },
    uCamY: { value: 0 },
    uLook: { value: new THREE.Vector2(0, 0) },
  };

  const bgMat = new THREE.ShaderMaterial({ uniforms, vertexShader: BG_VERT, fragmentShader: BG_FRAG, depthTest: false, depthWrite: false });
  const cityMat = new THREE.ShaderMaterial({ uniforms, vertexShader: CITY_VERT, fragmentShader: CITY_FRAG, side: THREE.FrontSide, depthTest: true, depthWrite: true });
  const lightMat = new THREE.ShaderMaterial({ uniforms, vertexShader: LIGHT_VERT, fragmentShader: SOFT_FRAG, transparent: true, depthTest: false, depthWrite: false });
  const moteMat = new THREE.ShaderMaterial({ uniforms, vertexShader: MOTE_VERT, fragmentShader: SOFT_FRAG, transparent: true, depthTest: false, depthWrite: false });
  // the silt is in among the steel: whatever stands in front of a speck hides it
  const siltMat = new THREE.ShaderMaterial({ uniforms, vertexShader: SILT_VERT, fragmentShader: SOFT_FRAG, transparent: true, depthTest: true, depthWrite: false });

  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bg.frustumCulled = false;
  bg.renderOrder = -1;
  scene.add(bg);

  // everything past the water: drawn first, under the four draw calls above,
  // which blend over it while the water thins out
  const spaceU = spaceUniforms(spaceNoise);
  const spaceMat = new THREE.ShaderMaterial({ uniforms: spaceU, vertexShader: SPACE_VERT, fragmentShader: SPACE_FRAG, depthTest: false, depthWrite: false });
  const space = new THREE.Mesh(bg.geometry, spaceMat);
  space.frustumCulled = false;
  space.renderOrder = -2;
  space.visible = false;
  // the astronaut on the Early Dev floor rides with it: drawn straight after, on top
  const astronaut = createAstronaut();
  const past = new THREE.Group();
  past.add(space, ...astronaut.objects);
  // Its shader is by far the largest here. It is compiled off the main thread
  // where the browser can (compileAsync) and only joins the scene once ready,
  // so the city's own warm-up below, and the entrance it protects, run exactly
  // as they did before the space pass existed.
  let spaceReady = false;
  let spaceWarm = false;
  function addSpace() {
    if (spaceReady) return;
    spaceReady = true;
    scene.add(past);
  }

  let objects: THREE.Object3D[] = [];
  let geometries: THREE.BufferGeometry[] = [];
  let city: THREE.Mesh | null = null;
  let silt: THREE.Points | null = null;

  function build(data: SceneData) {
    for (const o of objects) scene.remove(o);
    for (const g of geometries) g.dispose();
    objects = [];
    geometries = [];

    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", attr(data.mesh.position, 3));
    cg.setAttribute("normal", attr(data.mesh.normal, 3));
    cg.setAttribute("aColor", attr(data.mesh.color, 3));
    cg.setAttribute("aRel", attr(data.mesh.rel, 1));
    cg.setAttribute("aTiming", attr(data.mesh.timing, 2));
    cg.setAttribute("aEmissive", attr(data.mesh.emissive, 1));
    cg.setAttribute("aRig", attr(data.mesh.rig, 1));
    cg.setIndex(new THREE.BufferAttribute(data.mesh.index, 1));
    city = new THREE.Mesh(cg, cityMat);
    city.renderOrder = 0;

    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", attr(data.lights.position, 3));
    lg.setAttribute("aTiming", attr(data.lights.timing, 2));
    lg.setAttribute("aPhase", attr(data.lights.phase, 1));
    const lights = new THREE.Points(lg, lightMat);
    lights.renderOrder = 1;

    const og = new THREE.BufferGeometry();
    // the vertex shader positions motes itself - this only sizes the draw
    og.setAttribute("position", attr(new Float32Array(data.motes.norm.length * 1.5), 3));
    og.setAttribute("aNorm", attr(data.motes.norm, 2));
    og.setAttribute("aA", attr(data.motes.a, 3));
    og.setAttribute("aB", attr(data.motes.b, 3));
    const motes = new THREE.Points(og, moteMat);
    motes.renderOrder = 2;

    const sg = new THREE.BufferGeometry();
    // placed by its vertex shader, like the snow
    sg.setAttribute("position", attr(new Float32Array(data.silt.base.length), 3));
    sg.setAttribute("aBase", attr(data.silt.base, 3));
    sg.setAttribute("aKind", attr(data.silt.kind, 4));
    silt = new THREE.Points(sg, siltMat);
    silt.renderOrder = 3;

    for (const o of [city, lights, motes, silt]) {
      o.frustumCulled = false;
      scene.add(o);
      objects.push(o);
    }
    geometries.push(cg, lg, og, sg);
    warmUp();
  }

  // Compiles every shader and pushes one real draw through the pipeline
  // while the loading screen is still up, so the first visible frame of the
  // reveal doesn't stall on shader compilation (a 50-200ms hitch on
  // integrated graphics, landing right as the floor grid starts to grow).
  // The draw is confined to a single pixel and cleared straight after, so
  // nothing of it is ever seen.
  function warmUp() {
    if (t0 !== null) return; // already running for real - nothing to hide
    renderer.compile(scene, camera);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    uniforms.uTime.value = 0.01;
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
    uniforms.uTime.value = -1;
    renderer.clear();
  }

  // ---- sizing ----
  let aspect = 0;
  let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  // resolution scale: always 1 while there is water on screen, qSpace past it
  let q = 1;
  let qSpace = 1;
  let qLock = false;
  let qTrial: { q: number; ms: number; overHole: boolean } | null = null;
  let accMs = 0;
  let accN = 0;
  const qFor = (depth: number) => (depth < WATER_UNTIL ? 1 : qSpace);
  function fit() {
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    // phones render at 1x: their screens are dense and their GPUs are not
    q = qFor(depthNow);
    const dpr = Math.min(window.devicePixelRatio || 1, (window.innerWidth || 1) < 768 ? 1 : MAX_DPR) * q;
    // setPixelRatio always calls setSize internally, which reassigns
    // canvas.width/height and reinitializes the WebGL drawing buffer even
    // when the value is unchanged - skipping it when the ratio is already
    // current avoids reallocating the whole framebuffer twice on every
    // resize (a mobile browser's URL bar collapsing during scroll fires
    // this often, and backbuffer reallocation is expensive on weak GPUs)
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    uniforms.uDpr.value = dpr;
    uniforms.uAspect.value = camera.aspect;
    uniforms.uRes.value.set(w * dpr, h * dpr);
    const hh = halfHeightAt(MOTE_DEPTH);
    uniforms.uHalf.value.set(hh * camera.aspect, hh);
    renderer.getDrawingBufferSize(spaceU.uRes.value);
    narrow = (window.innerWidth || 1) < 768;

    const next = w / h;
    if (aspect === 0) {
      aspect = next;
      build(buildScene(aspect));
    } else if (Math.abs(next - aspect) / aspect > 0.01) {
      // the layout is authored in screen space - a real aspect change means
      // re-laying it out, but not on every intermediate frame of a drag-resize
      if (rebuildTimer) clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(() => {
        rebuildTimer = null;
        aspect = canvas.clientWidth / (canvas.clientHeight || 1);
        build(buildScene(aspect));
        requestRender();
      }, 200);
    }
    // the drawing buffer was just reallocated - the next frame must draw
    lastRender = 0;
    requestRender();
  }
  const ro = new ResizeObserver(() => fit());
  ro.observe(canvas);

  // ---- clock / fade / parallax state ----
  const { reducedMotion } = opts;
  let t0: number | null = null; // declared ahead of build()/warmUp() which read it
  // the city goes back into the water as the camera sinks under it: all of it there at the overview, the last
  // trace of it going as the first of the structure below can be made out (see RIG_IN_FROM). It follows the depth
  // itself, with no lag of its own: a city still fading while the steel arrives reads as two pictures at once
  const cityFade = (depth: number) => 1 - sm(DEPTH_MIN, -0.52, depth);
  let px = 0,
    py = 0,
    tx = 0,
    ty = 0;
  // the look-around among the structure (see LOOK_*): where the head is turned to and where it is heading, in
  // half-windows of pointer travel; the pointer's last place (to tell how far it moved); and when it last moved
  let lookX = 0,
    lookY = 0,
    lookVX = 0,
    lookVY = 0,
    lookTX = 0,
    lookTY = 0,
    lastNX: number | null = null,
    lastNY = 0,
    lastMoveAt = -1e9;
  // descent: the eased value lags the target the same way the parallax does
  let descent = opts.descent,
    descentTarget = descent;
  // the raw depth (-1 to 6) behind descentTarget: it decides which passes
  // draw and drives the space pass directly, with no lag of its own
  const toDepth = (t01: number) => DEPTH_MIN + t01 * (DEPTH_MAX - DEPTH_MIN);
  // How far the camera has sunk at a depth. From the overview it eases away (so the first moment of a descent
  // is gentle), then drops one level of the structure per floor down to Experience. Past that it only drifts,
  // as it always has: the crossing to space adds its own drop on top.
  const sinkAt = (depth: number) => {
    if (depth <= -0.5) {
      const t = clamp((depth + 1) / 0.5, 0, 1);
      return RIG_LEVEL * (t * t - 0.5 * t * t * t);
    }
    if (depth <= 1) return RIG_LEVEL * (depth + 1);
    return RIG_LEVEL * 2 + (depth - 1) * (DESCENT_Y / (DEPTH_MAX - DEPTH_MIN));
  };
  let depthNow = toDepth(descent);
  let depthPrev = depthNow;
  let speed = 0; // floors per second, for the star streaks
  let narrow = false;
  // pointer, -0.5 to 0.5, target and eased: in space it slides the black hole a little against the sky
  let mxT = 0,
    myT = 0,
    mxs = 0,
    mys = 0;
  let raf = 0;
  let lastRender = 0;
  let lastFrame = 0;
  let drewPrev = false;
  let disposed = false;

  function currentTime(now: number) {
    if (reducedMotion) return t0 === null ? -1 : 1000;
    return t0 === null ? -1 : (now - t0) / 1000;
  }

  function spaceView(depth: number, time: number, v: number) {
    return {
      depth,
      time,
      speed: v,
      aspect: camera.aspect,
      narrow,
      bufferHeight: spaceU.uRes.value.y,
      pointerX: mxs,
      pointerY: mys,
      reducedMotion,
    };
  }

  function astronautView(depth: number, time: number) {
    return {
      depth,
      time,
      aspect: camera.aspect,
      narrow,
      bufferWidth: spaceU.uRes.value.x,
      bufferHeight: spaceU.uRes.value.y,
      pointerX: mxs,
      pointerY: mys,
    };
  }

  // One draw of the space pass, confined to a single pixel, so the driver
  // finishes building its shader before the visitor ever scrolls that far and
  // not in the middle of the crossing. While nothing is on screen yet the
  // pixel is cleared straight after; once the world is showing, render() does
  // this at the start of a frame it is about to redraw in full anyway.
  function warmSpace() {
    spaceWarm = true;
    applySpaceState(spaceU, spaceState(spaceView(5, 0, 0)));
    astronaut.update(astronautView(3, 0));
    space.visible = true;
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    renderer.render(past, camera);
    renderer.setScissorTest(false);
    space.visible = false;
    for (const o of astronaut.objects) o.visible = false;
  }
  // three.js polls the program on a timer until it is ready; if the backdrop
  // is torn down first, releasing the renderer waits for that poll to finish
  let compiling = true;
  renderer
    .compileAsync(past, camera, scene)
    .then(() => {
      if (disposed) return;
      addSpace();
      if (t0 === null && !reducedMotion && !spaceWarm) {
        warmSpace();
        renderer.clear();
      }
    })
    .catch(() => {})
    .finally(() => {
      compiling = false;
      if (disposed) renderer.dispose();
    });

  function render(now: number) {
    const t = currentTime(now);
    const p = depthNow;
    const spaceOn = p > SPACE_FROM;
    const waterOn = p < WATER_UNTIL;
    // never in the middle of the city's build-in: that entrance is left exactly as it was
    if (spaceReady && !spaceWarm && !(t >= 0 && t < BUILD_DURATION + 0.3)) warmSpace();

    uniforms.uTime.value = t;
    uniforms.uFade.value = cityFade(p);
    // down among the structure under the city: the water turns to haze as the city goes into it, the
    // structure then comes out of that haze as it thins from RIG_THICK times its resting thickness (nearest
    // steel first), and the haze hands back to the abyss before the water thins
    const lagged = toDepth(descent);
    const under = sm(DEPTH_MIN, -0.45, p);
    const rigIn = clamp((p - RIG_IN_FROM) / (RIG_IN_TO - RIG_IN_FROM), 0, 1);
    uniforms.uRigHaze.value = RIG_FOG * (Math.pow(RIG_THICK, 1 - rigIn) - 1);
    // at its thickest the haze still lets a trace of the nearest steel through: this takes the structure all
    // the way to nothing at the start, so that none of it stands in front of the city up at the overview
    uniforms.uRigIn.value = sm(0, 0.25, rigIn);
    uniforms.uMurk.value = under * (1 - sm(1.05, 1.6, p));
    uniforms.uLevel.value = clamp(lagged, 0, 1);
    // the real mapping for the first two floors; past Experience the water runs on to the abyss
    uniforms.uDepth.value = p <= 1 ? descent : lerp(descent, 1, sm(1.05, 1.6, p));
    // the change to space, in order: the city burns off top first, then the water thins to stars
    const out = clamp((p - 1.2) / 0.58, 0, 1);
    const alpha = 1 - sm(1.6, WATER_UNTIL, p);
    uniforms.uOut.value = out;
    uniforms.uAlpha.value = alpha;
    // only while it is thinning does the water need blending over the space pass
    const blend = alpha < 1;
    if (bgMat.transparent !== blend) {
      bgMat.transparent = blend;
      cityMat.transparent = blend;
    }
    bg.visible = waterOn;
    for (const o of objects) o.visible = waterOn;
    if (city) city.visible = waterOn && out < 1;
    if (silt) silt.visible = waterOn && uniforms.uMurk.value > 0.002;
    // the pointer slides the camera at the overview only; down among the structure it turns its head instead,
    // and that hands back to nothing as the structure burns off
    const reach = 1 - under;
    camera.position.set(px * reach, py * reach - sinkAt(lagged) - sm(1, 2, p) * CROSSING_Y, 0);
    uniforms.uCamY.value = camera.position.y;
    const look = under * (1 - sm(1.05, 1.6, p));
    const tanHalf = Math.tan((FOV * Math.PI) / 360);
    // toward the pointer's travel: the picture moves against it
    camera.rotation.set(lookY * LOOK_PITCH * 2 * tanHalf * look, -lookX * LOOK_YAW * 2 * camera.aspect * tanHalf * look, 0);
    uniforms.uLook.value.set(lookX * LOOK_YAW * look, lookY * LOOK_PITCH * look);

    if (spaceOn) {
      // scrolled here before the background compile finished: compile on the spot
      if (!spaceReady) addSpace();
      applySpaceState(spaceU, spaceState(spaceView(p, reducedMotion ? 0 : now / 1000, speed)));
    }
    space.visible = spaceOn;
    if (spaceOn && astronautShows(p)) astronaut.update(astronautView(p, reducedMotion ? 0 : now / 1000));
    else for (const o of astronaut.objects) o.visible = false;
    renderer.render(scene, camera);
    lastRender = now;
  }

  // Frame-to-frame gaps between two real draws are the only thing in here
  // that says anything about the GPU.
  function watchFrames(rawMs: number) {
    if (qLock || document.hidden || depthNow < WATER_UNTIL || rawMs > 250) return;
    accMs += rawMs;
    if (++accN < SAMPLE_FRAMES) return;
    const frameMs = accMs / accN;
    accMs = 0;
    accN = 0;
    const overHole = depthNow >= 3.5;
    if (qTrial) {
      const trial = qTrial;
      qTrial = null;
      // judge a step only against the same kind of scene it was taken in: the black hole up close costs far more than open sky
      if (trial.overHole === overHole && frameMs > trial.ms * 0.88) {
        qSpace = trial.q;
        qLock = true;
        return;
      }
    }
    if (frameMs > SLOW_FRAME_MS && qSpace > 0.5) {
      qTrial = { q: qSpace, ms: frameMs, overHole };
      qSpace = Math.max(0.5, Math.round(qSpace * 80) / 100);
    }
  }

  function frame(now: number) {
    raf = 0;
    if (disposed) return;
    const t = currentTime(now);
    const rawMs = lastFrame ? now - lastFrame : 16;
    lastFrame = now;
    speed = (depthNow - depthPrev) / Math.max(Math.min(50, rawMs) / 1000, 0.001);
    depthPrev = depthNow;

    px += (tx - px) * 0.08;
    py += (ty - py) * 0.08;
    // the look-around: once the pointer has rested, what it had turned the head by drains away; the head
    // follows its turn as a critically damped spring (the exact step for a frame of any length)
    const lookDt = Math.min(rawMs, 50) / 1000;
    if (now - lastMoveAt > LOOK_REST_MS) {
      const drain = Math.exp(-lookDt / LOOK_DRAIN_TAU);
      lookTX *= drain;
      lookTY *= drain;
    }
    const lookW = 1 / LOOK_TAU;
    const lookE = Math.exp(-lookW * lookDt);
    const stepX = (lookVX + lookW * (lookX - lookTX)) * lookDt;
    lookVX = (lookVX - lookW * stepX) * lookE;
    lookX = lookTX + (lookX - lookTX + stepX) * lookE;
    const stepY = (lookVY + lookW * (lookY - lookTY)) * lookDt;
    lookVY = (lookVY - lookW * stepY) * lookE;
    lookY = lookTY + (lookY - lookTY + stepY) * lookE;
    mxs += (mxT - mxs) * 0.06;
    mys += (myT - mys) * 0.06;
    descent += (descentTarget - descent) * 0.12;
    const descentSettled = Math.abs(descentTarget - descent) < 0.0015;
    if (descentSettled) descent = descentTarget;
    const parallaxSettled = Math.abs(tx - px) < 0.002 && Math.abs(ty - py) < 0.002 && descentSettled;
    if (parallaxSettled) {
      px = tx;
      py = ty;
    }

    // the space floors may run below full resolution: see watchFrames()
    if (qFor(depthNow) !== q) fit();

    const building = t >= 0 && t < BUILD_DURATION + 0.3;
    const moving = Math.abs(speed) >= 0.002;
    // once revealed and settled only the beacons, the snow and the grain are
    // moving - half rate is plenty for those and leaves headroom for the CSS
    // world's own compositing
    // down among the structure the head may still be turning (see LOOK_*): full rate until it is back at rest
    const turning =
      depthNow > -0.9 &&
      depthNow < WATER_UNTIL &&
      Math.abs(lookX) + Math.abs(lookY) + Math.abs(lookTX) + Math.abs(lookTY) + Math.abs(lookVX) + Math.abs(lookVY) > 0.0005;
    const idle = !building && parallaxSettled && !moving && !turning;
    // a few milliseconds of slack: frames never land exactly on the display's beat, and without it an idle rate
    // that is a whole number of display frames (30 on a 60Hz screen) keeps slipping to the next one down
    const drew = !idle || now - lastRender >= (depthNow > SPACE_FROM ? SPACE_IDLE_FRAME_MS : IDLE_FRAME_MS) - 4;
    if (drew) render(now);
    if (drew && drewPrev) watchFrames(rawMs);
    drewPrev = drew;

    if (reducedMotion && parallaxSettled && !moving) {
      // static image - nothing to animate
      lastFrame = 0;
      return;
    }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function requestRender() {
    if (disposed || raf) return;
    if (t0 === null && !reducedMotion) {
      // nothing on screen yet - keep the canvas clear so the CSS stars show
      renderer.clear();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function onMove(e: MouseEvent) {
    if (reducedMotion) return;
    const w = window.innerWidth || 1,
      h = window.innerHeight || 1;
    mxT = e.clientX / w - 0.5;
    myT = 0.5 - e.clientY / h;
    // how far it just travelled, in half-windows: that is what turns the head among the structure
    if (lastNX !== null && depthNow > DEPTH_MIN && depthNow < WATER_UNTIL) {
      lookTX = clamp(lookTX + (mxT - lastNX) * 2, -LOOK_MAX, LOOK_MAX);
      lookTY = clamp(lookTY + (myT - lastNY) * 2, -LOOK_MAX, LOOK_MAX);
      lastMoveAt = performance.now();
    }
    lastNX = mxT;
    lastNY = myT;
    // the camera's own slide: while there is still water to see
    if (depthNow > 2) return;
    tx = (e.clientX / w - 0.5) * PARALLAX_X;
    ty = -(e.clientY / h - 0.5) * PARALLAX_Y;
    requestRender();
  }
  window.addEventListener("mousemove", onMove, { passive: true });

  const controller: BackdropController = {
    setStart(v) {
      if (v && t0 === null) {
        t0 = performance.now();
        requestRender();
      } else if (!v) {
        t0 = null;
      }
    },
    setDescent(t, snap) {
      descentTarget = Math.min(1, Math.max(0, t));
      depthNow = toDepth(descentTarget);
      if (reducedMotion || snap) {
        descent = descentTarget;
        depthPrev = depthNow;
        // nothing glides after this, so nothing else will ask for a draw: the next frame has to draw where it
        // landed, however recent the last draw was
        lastRender = 0;
      }
      requestRender();
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      if (rebuildTimer) clearTimeout(rebuildTimer);
      ro.disconnect();
      window.removeEventListener("mousemove", onMove);
      for (const g of geometries) g.dispose();
      bg.geometry.dispose();
      bgMat.dispose();
      cityMat.dispose();
      lightMat.dispose();
      moteMat.dispose();
      siltMat.dispose();
      spaceMat.dispose();
      astronaut.dispose();
      noise.dispose();
      spaceNoise.dispose();
      if (!compiling) renderer.dispose();
    },
  };

  if (opts.start) controller.setStart(true);
  fit();
  return controller;
}

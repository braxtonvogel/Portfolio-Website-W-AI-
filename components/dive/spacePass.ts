import * as THREE from "three";
import { FOV } from "./backdropScene";
import { clamp, holeFall, holeR, keyed, lerp, observer, shadowEdge, sm } from "./descentPath";

/**
 * Everything past the water, as one full-screen pass drawn under the city's
 * own four draw calls: the stars and the galactic band, the Earth falling
 * away, and the black hole with its disk.
 *
 * Nothing here is a texture of a black hole. Each pixel's ray is walked
 * backwards along its curved path around a non-spinning hole until it either
 * falls in or gets away, and the sky is then looked up where the ray ends.
 * What is physics and what is licence:
 *  - The bending, the shadow's size at every depth, the photon ring's place,
 *    and how the view changes for a viewer who hovers or falls are computed.
 *  - The disk's colours and brightness, its Doppler shift (approximate), the
 *    ring's brightness, the star field and the camera path are chosen.
 *  - The way through on the last floor (throat() below) is drawn, not
 *    computed: nothing can be seen ahead from inside a real horizon.
 */

export const SPACE_VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const SPACE_FRAG = /* glsl */ `
  uniform vec2 uRes;
  uniform float uT, uTan, uPx, uStarA, uStreak;
  uniform mat3 uSky, uSkyStars;
  uniform vec3 uGalN, uGalC;
  uniform vec3 uEC, uESun; uniform float uEarthA, uEL;
  uniform vec3 uHC, uDN, uDU, uDV; uniform float uHoleA, uObsA, uObsV, uEdge, uRing, uFlow, uHaze, uGain, uVig;
  uniform vec2 uThC; uniform float uTh, uThF, uThX, uDark;
  uniform sampler2D uNoise;

  float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

  // noise over the whole sphere with no seam: three flat lookups, blended by how squarely the direction faces each axis.
  // gx and gy are how d changes from one pixel to the next: handed in, so the lookups need no screen derivatives of their own and the whole
  // sky can sit inside a branch that is really skipped where nothing of it shows
  vec2 tri(vec3 d, float k, vec2 o, vec3 gx, vec3 gy) {
    vec3 w = d * d;
    return textureGrad(uNoise, d.yz * k + o, gx.yz * k, gy.yz * k).rg * w.x + textureGrad(uNoise, d.zx * k + o + 0.37, gx.zx * k, gy.zx * k).rg * w.y
      + textureGrad(uNoise, d.xy * k + o + 0.71, gx.xy * k, gy.xy * k).rg * w.z;
  }

  // Stars and the galactic band as a function of direction, so a bent ray simply looks the sky up where it ends.
  // db is the direction for the band, ds for the stars (the stars drift slowly, the band holds still), and fw is how much sky one pixel covers
  // along this ray: where the lens squeezes a lot of sky into a pixel, stars widen and fade instead of sparkling.
  vec3 sky(vec3 db, vec3 ds, float fw, vec3 gx, vec3 gy) {
    // stars live on the six faces of a cube around the viewer, so there is no pole and no seam to pinch them
    vec3 a = abs(ds), n, e1, e2;
    if (a.x >= a.y && a.x >= a.z) { n = vec3(ds.x > 0.0 ? 1.0 : -1.0, 0.0, 0.0); e1 = vec3(0.0, 1.0, 0.0); e2 = vec3(0.0, 0.0, 1.0); }
    else if (a.y >= a.z) { n = vec3(0.0, ds.y > 0.0 ? 1.0 : -1.0, 0.0); e1 = vec3(1.0, 0.0, 0.0); e2 = vec3(0.0, 0.0, 1.0); }
    else { n = vec3(0.0, 0.0, ds.z > 0.0 ? 1.0 : -1.0); e1 = vec3(1.0, 0.0, 0.0); e2 = vec3(0.0, 1.0, 0.0); }
    vec2 uv = vec2(dot(ds, e1), dot(ds, e2)) / dot(ds, n);
    float face = dot(n, vec3(1.0, 3.0, 5.0));
    float gc = dot(db, uGalN);
    float band = exp(-gc * gc * 7.0);
    vec3 spin = uSkyStars[0];
    vec3 c = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float sc = i == 0 ? 20.0 : (i == 1 ? 46.0 : 98.0);
      vec2 off = vec2(face * 7.31 + float(i) * 13.7);
      vec2 id = floor(uv * sc + off);
      float h = h21(id);
      vec2 cu = (id + 0.5 + (vec2(h21(id + 17.3), h21(id + 41.9)) - 0.5) * 0.7 - off) / sc;
      // a cube face packs more cells into the same patch of sky toward its corners: thin them there so the density is even
      float even = pow(1.0 + dot(cu, cu), -1.5);
      float keep = step(1.0 - (0.26 + 0.34 * band) * even, h21(id + 91.7));
      vec3 cd = normalize(n + e1 * cu.x + e2 * cu.y);
      vec3 dl = ds - cd;
      // stretch along the way the sky is sliding
      vec3 ax = normalize(cross(spin, cd) + 1e-5);
      float al = dot(dl, ax), k = 1.0 + uStreak * (0.4 + h);
      float dist = sqrt(max(dot(dl, dl) - al * al, 0.0) + al * al / (k * k));
      // most stars are faint points about a pixel wide; a few are bright, and the nearer layers are a little larger
      float big = step(0.985, h);
      float r0 = uPx * ((i == 0 ? 1.7 : (i == 1 ? 1.35 : 1.1)) + 1.1 * big);
      float r = clamp(fw * 0.8, r0, max(r0, 0.3 / sc));
      float m = smoothstep(r, r * 0.2, dist);
      float b = (0.03 + 1.3 * pow(h, 16.0) + 0.5 * big) * (r0 * r0) / (r * r) * smoothstep(0.7 / sc, 0.3 / sc, fw);
      vec3 tint = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.88, 0.74), h21(id + 5.5));
      float tw = 0.82 + 0.18 * sin(uT * (0.8 + 3.0 * h) + h * 50.0);
      c += tint * (m * b * keep * tw);
    }
    // the band: blue haze, a warm bright centre, and dark dust lanes along its middle
    vec2 n1 = tri(db, 0.55, vec2(0.3, 0.1), gx, gy);
    vec2 n2 = tri(db, 1.9, vec2(0.6, 0.7), gx, gy);
    float cloud = smoothstep(0.36, 0.66, n1.r);
    float core = pow(max(dot(db, uGalC), 0.0), 22.0) * exp(-gc * gc * 26.0);
    float dust = smoothstep(0.46, 0.7, n2.r * 0.55 + n2.g * 0.45) * exp(-gc * gc * 60.0);
    vec3 glow = (vec3(0.09, 0.13, 0.32) + vec3(0.2, 0.1, 0.18) * n2.g) * band * cloud * cloud * 0.34;
    glow += vec3(0.3, 0.25, 0.22) * core * (0.35 + 0.65 * n2.r);
    c += glow * (1.0 - 0.72 * dust);
    return c;
  }

  // what the viewer's own fall does to starlight: bluer and brighter where the light is met head on, redder and dimmer looking back out
  vec3 shifted(vec3 c, float g) {
    float x = log2(max(g, 0.001));
    vec3 tint = x > 0.0 ? mix(vec3(1.0), vec3(0.72, 0.86, 1.22), min(x / 3.0, 1.0)) : mix(vec3(1.0), vec3(1.3, 0.62, 0.36), min(-x / 2.0, 1.0));
    return c * tint * pow(min(g, 8.0), uGain);
  }

  // Earth: unit sphere centred at uEC. Night side, city lights, a lit crescent and an atmosphere that glows where the sun hides
  void earth(vec3 rd, inout vec3 col) {
    vec3 c = uEC;
    float b = dot(rd, c), c2 = dot(c, c);
    float disc = b * b - c2 + 1.0;
    float t = b - sqrt(max(disc, 0.0));
    vec3 n = normalize(rd * t - c);
    vec3 nf = vec3(n.x, 0.7071 * (n.y + n.z), 0.7071 * (n.z - n.y));
    vec2 e = nf.xy / (1.0 + max(nf.z, -0.5));
    // bend the lookups with a slow, large noise so coasts and cloud bands curl instead of following the texture's grid
    vec2 wv = texture2D(uNoise, e * 0.37 + vec2(0.31, 0.17)).rg - 0.5;
    float landN = texture2D(uNoise, (e + wv * 0.3) * 0.8 + vec2(0.13, 0.4)).r;
    vec2 ce = e + wv * 0.5;
    float cl = texture2D(uNoise, ce * 1.3 + vec2(uT * 0.0015, 0.2)).r * 0.65 + texture2D(uNoise, ce * 3.3 + 0.5).g * 0.45;
    float cityN = texture2D(uNoise, e * 11.0 + 0.7).r;
    float miss = sqrt(max(c2 - b * b, 0.0));
    float ahead = step(0.0, b);
    // the dawn is a small bright point on the limb, not a wash: a narrow blue lobe and a narrower warm core
    float sunDot = max(dot(rd, uESun), 0.0);
    float sunNear = pow(sunDot, 90.0);
    vec3 air = vec3(0.2, 0.55, 1.0) * (0.42 + 1.5 * sunNear) + vec3(1.0, 0.82, 0.6) * pow(sunDot, 700.0) * 1.6;
    float halo = exp(-max(miss - 1.0, 0.0) / 0.02) * ahead;
    float aa = uPx * sqrt(max(c2 - 1.0, 0.0)) * 1.5 + 1e-5;
    float cov = smoothstep(1.0 + aa, 1.0 - aa, miss) * ahead;
    vec3 outc = col + air * halo * 0.9;
    float ndl = dot(n, uESun), ndv = max(dot(n, -rd), 0.0);
    float day = smoothstep(-0.08, 0.25, ndl);
    float land = smoothstep(0.53, 0.62, landN);
    float cloud = smoothstep(0.44, 0.78, cl);
    vec3 dayc = mix(vec3(0.03, 0.15, 0.4), mix(vec3(0.08, 0.15, 0.07), vec3(0.2, 0.17, 0.1), cityN), land);
    dayc = mix(dayc, vec3(0.88), cloud * 0.8) * (0.3 + 1.2 * max(ndl, 0.0));
    // city lights: clusters broken into fine specks, so from low orbit they read as towns and not as a smear
    float spark = texture2D(uNoise, e * 47.0 + 0.3).g;
    float lights = smoothstep(0.56, 0.8, cityN) * smoothstep(0.5, 0.72, spark) * land * (1.0 - 0.7 * cloud) * uEL;
    vec3 night = vec3(0.004, 0.008, 0.02) + vec3(0.01, 0.016, 0.03) * cloud + vec3(1.0, 0.72, 0.38) * lights * 0.9;
    vec3 surf = mix(night, dayc, day) + air * 0.8 * pow(1.0 - ndv, 3.5);
    col = mix(col, mix(outc, surf, cov), uEarthA);
  }

  // one copy of the disk's pattern at (turns around, radius)
  float gas(vec2 q, float lod) {
    return textureLod(uNoise, vec2(q.x * 3.0, q.y * 0.31), 0.0).r * textureLod(uNoise, vec2(q.x * 7.0 + 0.37, q.y * 0.83 + 0.5), 0.0).g
      * (0.55 + 0.9 * textureLod(uNoise, vec2(q.x * 29.0, q.y * 2.3 + 0.2), lod).r);
  }

  // Black hole. The event horizon is a sphere of radius 1 at uHC. Light does not travel straight near it, so each pixel's ray is walked backwards
  // along its curved path until it either falls in or gets away. The path obeys u'' + u = 1.5 u^2 (u = 1 / radius), the orbit equation for light
  // around a non-spinning hole, which is what the pull -1.5 h2 pos / r^5 in the loop produces.
  // The viewer may be moving: uObsV is its inward speed and uObsA the factor that goes with it. Hovering in place is (sqrt(1 - 1/r), 0);
  // falling freely from far away is (1, sqrt(1/r)), which stays valid inside the horizon, where nothing can hover.
  // Out: sd, the direction the ray ends up travelling; emis, light picked up from the disk; T, how much sky still shows through; g, how much the
  // viewer's motion and depth shift the light's energy.
  void hole(vec3 rd, out vec3 sd, out vec3 emis, out float T, out float g) {
    vec3 pos = -uHC;
    float r0 = length(pos);
    vec3 er = pos / r0;
    float ct = dot(rd, er);
    vec3 tv = rd - ct * er;
    float st = length(tv);
    tv /= max(st, 1e-6);
    sd = rd; emis = vec3(0.0); T = 1.0; g = 1.0;
    float den = uObsA * (1.0 + uObsV * ct);
    if (den < 0.001) { T = 0.0; return; }   // inside the horizon: directions that only ever look at the hole
    g = 1.0 / den;
    float b = r0 * st * g;                                   // the ray's impact parameter
    // which rays the hole swallows is known exactly: the shadow's edge is where b = 2.598, on the inward-looking side of the view outside
    // the radius where light can circle (1.5) and on the outward-looking side within it.
    // Within 3 radii a swallowed ray cannot meet the disk on its way, so it is simply black
    bool inward = ct + uObsV < 0.0;
    if (r0 <= 3.0 && (r0 >= 1.5 ? (inward && b < 2.598076) : (inward || b >= 2.598076))) { T = 0.0; return; }
    float s2 = b * b * r0 / (r0 * r0 * r0 + b * b);           // sin^2 of its angle to the radial line, in the hole's own coordinates
    vec3 vel = sqrt(max(1.0 - s2, 0.0)) * (inward ? -1.0 : 1.0) * er + sqrt(s2) * tv;
    float h2 = r0 * r0 * s2, hh = sqrt(h2), e2 = 1.0 - s2 / r0;   // the path's two constants: its turning (h) and its energy (e2)
    float esc = max(r0 * 1.03, 16.0);
    esc *= esc;
    float glow = 0.0, len = 0.0;
    float sPrev = dot(pos, uDN);
    float fa = fract(uFlow), fb = fract(uFlow + 0.5), wA = 1.0 - abs(2.0 * fa - 1.0);
    bool away = false;
    vec3 acc = -1.5 * h2 * pos / (r0 * r0 * r0 * r0 * r0);
    for (int i = 0; i < 180; i++) {
      float r2 = dot(pos, pos), rv = dot(pos, vel);
      if (r2 < 1.0 && rv < 0.0) { T = 0.0; break; }
      if (r2 > esc && rv > 0.0) { away = true; break; }
      float r = sqrt(r2);
      // the step is a length, not a time: a ray climbing out from deep inside moves slowly in this bookkeeping, and equal time steps would stall it
      float ds = r < 0.5 ? 0.1 * r : max(0.2 * abs(r - 0.75), 0.03);
      float dt = ds / max(length(vel), 0.001);
      // half a kick, a full step, half a kick: the same cost as plain stepping, and the bend no longer depends on where the steps fall
      vec3 vh = vel + acc * (0.5 * dt);
      vec3 np = pos + vh * dt;
      float n2 = dot(np, np);
      acc = -1.5 * h2 * np / (n2 * n2 * sqrt(n2));
      vel = vh + acc * (0.5 * dt);
      // hold the ray to its two exact constants, so stepping error can only shift how far along the path it is, never which path it is on.
      // Without this, rays launched from inside the horizon, where the constants nearly cancel, turn back when they should get out
      // Near a ray's closest approach its radial speed passes through zero and the stepped value is kept, so the correction never jumps
      float nr = sqrt(n2); vec3 en = np / nr; float vr = dot(vel, en); vec3 vt = vel - vr * en;
      float kt = h2 / n2, vr2 = e2 + h2 * (1.0 - nr) / (n2 * nr);
      vr = mix(vr, (vr < 0.0 ? -1.0 : 1.0) * sqrt(max(vr2, 0.0)), smoothstep(0.0, 0.04 * (kt + abs(vr2)) + 1e-9, vr2));
      vel = vt * (hh / (nr * max(length(vt), 1e-6))) + en * vr;
      float s = dot(np, uDN);
      if (s * sPrev < 0.0 && T > 0.01) {
        float f = sPrev / (sPrev - s);
        vec3 hp = mix(pos, np, f);
        float rr = length(hp);
        if (rr > 3.0 && rr < 9.0) {
          float x = (rr - 3.0) / 6.0;
          float edge = smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.5, 1.0, x));
          float turn = atan(dot(hp, uDV), dot(hp, uDU)) / 6.2831853;
          // gas closer in orbits faster, so the pattern shears as it turns. Two copies half a cycle apart are cross-faded, so the shear
          // never has to snap back in view
          float om = 0.045 * pow(3.0 / rr, 1.5) * 20.0;
          float lod = log2(max(uPx * (len + ds * f) * 1200.0, 1.0));
          float nA = gas(vec2(turn - om * (fa - 0.5), rr), lod);
          float nB = gas(vec2(turn - om * (fb - 0.5) + 0.41, rr + 1.7), lod);
          float streak = 0.3 + 2.6 * mix(nB, nA, wA);
          float tmp = pow(3.0 / rr, 1.5);
          vec3 hot = mix(vec3(1.0, 0.4, 0.1), vec3(1.0, 0.86, 0.62), tmp);
          hot = mix(vec3(0.7, 0.14, 0.04), hot, smoothstep(0.0, 0.45, tmp));
          // the side of the disk turning toward the viewer is brighter and bluer, the side turning away dimmer and redder
          vec3 tang = normalize(cross(uDN, hp));
          float beta = sqrt(0.5 / rr);
          float dop = sqrt(1.0 - beta * beta) / (1.0 - beta * dot(tang, -normalize(vel)));
          float sh = dop * g;
          hot *= mix(vec3(1.0, 0.7, 0.5), vec3(0.9, 0.97, 1.2), smoothstep(0.7, 1.5, sh));
          hot = mix(hot, vec3(0.72, 0.86, 1.3) * dot(hot, vec3(0.4)), smoothstep(1.6, 4.5, sh) * 0.7);
          float a = edge * clamp(0.35 + 0.75 * streak * tmp, 0.0, 0.95);
          emis += T * a * hot * streak * tmp * dop * dop * dop * min(g, 6.0) * sqrt(1.0 - 1.0 / rr) * 3.0;
          T *= 1.0 - a;
        }
      }
      glow += ds / (r2 * r2 + 5.0);
      len += ds;
      sPrev = s;
      pos = np;
    }
    if (!away) T = 0.0;
    // thin hot gas close to the hole: a soft glow around the shadow, none over it
    else emis += vec3(1.0, 0.6, 0.28) * glow * 0.9 * uHaze;
    sd = normalize(vel);
  }

  // The way through, seen from inside the dark: the light that fell in with the camera, dragged round the walls of the throat and streaming
  // out past it as it goes down, and the far mouth as a point of light ahead. Laid out around the way ahead (uThC) on rings of equal ratio, so
  // the walls slide outward at the same rate near and far; uThF is how far down the camera has come, uThX how near the mouth is.
  vec3 throat(vec2 uv) {
    vec2 q = (uv - uThC) * 2.0;
    float r = length(q) + 1e-4;
    float lr = log(r);
    float turn = atan(q.y, q.x) / 6.2831853 + 0.11 * lr;
    float d = lr - uThF;
    // toward the centre one pixel covers more and more of the pattern: blur it there, so it fades into the distance and does not shimmer
    float fp = 81.5 / (uRes.y * r);
    float sheets = textureLod(uNoise, vec2(turn, d * 0.11 + 0.2), log2(max(fp, 1.0))).r;
    float bands = textureLod(uNoise, vec2(turn * 4.0 + 0.31, d * 0.12 + 0.6), log2(max(fp * 4.0, 1.0))).g;
    float threads = textureLod(uNoise, vec2(turn * 12.0 + 0.7, d * 0.2 + 0.1), log2(max(fp * 12.0, 1.0))).r;
    float hairs = textureLod(uNoise, vec2(turn * 29.0 + 0.13, d * 0.31 + 0.47), log2(max(fp * 29.0, 1.0))).g;
    float tint = textureLod(uNoise, vec2(turn * 2.0 + 0.55, d * 0.09 + 0.83), log2(max(fp * 2.0, 1.0))).g;
    float lit = smoothstep(0.36, 0.68, sheets);
    float wall = lit * (0.1 + 0.8 * smoothstep(0.46, 0.76, bands))
      + 0.85 * smoothstep(0.55, 0.8, threads) * (0.22 + 0.78 * lit)
      + 0.5 * smoothstep(0.6, 0.82, hairs) * (0.15 + 0.85 * lit);
    // ribs: rings a fixed ratio apart that ride out with the walls, so the way down has a scale to it
    wall *= 0.86 + 0.3 * smoothstep(0.55, 1.0, sin(d * 8.5));
    vec3 c = mix(vec3(0.5, 0.7, 1.0), vec3(1.0, 0.66, 0.36), smoothstep(0.4, 0.62, tint));
    // lost in the distance toward the centre, and eased off again at the very edge of a wide screen
    vec3 light = c * wall * smoothstep(0.03, 0.5, r) * (1.0 - 0.4 * smoothstep(1.2, 2.6, r)) * 0.66;
    // the far mouth: an opening full of light dead ahead, a hairline round its rim, and its glow on the walls close by. On an upright
    // screen it is sized by the width, so it stays a small thing in the distance
    float m0 = (0.016 + 0.062 * uThX) * clamp(uRes.x / uRes.y * 1.3, 0.6, 1.0);
    float rim = exp(-pow((r - m0) / (0.1 * m0 + 0.004), 2.0));
    float open = smoothstep(m0, m0 * 0.72, r);
    float glow = exp(-r * 5.5) * 0.5 + exp(-r * r / (m0 * m0 * 9.0)) * 0.7;
    light *= 1.0 - open;
    light += vec3(0.8, 0.9, 1.0) * (rim * 1.1 + open * (0.75 + 0.9 * exp(-r * r / (m0 * m0 * 0.18))) + glow * (0.3 + 1.1 * wall) * (1.0 - open)) * uThX;
    return light;
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    vec3 rdc = normalize(vec3(uv * 2.0 * uTan, -1.0));
    vec3 sd = rdc;
    vec3 emis = vec3(0.0);
    float T = 1.0, g = 1.0;
    // once the whole view is inside the dark (uDark) there is no ray to walk: every one of them ends in the hole
    if (uDark > 0.5) T = 0.0;
    else if (uHoleA > 0.001) hole(rdc, sd, emis, T, g);
    // the photon ring: light that circled the hole before leaving piles up in a hairline just outside the shadow's edge.
    // Where it sits is exact (uEdge is the cosine of the shadow's half-angle, worked out in spaceState); how bright it is drawn is a choice
    float cH = dot(rdc, normalize(uHC));
    float xr = (uEdge - cH) / (fwidth(cH) + 1e-7);          // pixels outside the edge; negative inside the shadow
    emis += vec3(1.0, 0.93, 0.8) * (uRing * exp(min(xr, 0.0) / 0.5 - max(xr, 0.0) / 1.4));
    vec3 db = uSky * sd, ds = uSkyStars * sd;
    float fw = max(length(dFdx(ds)), length(dFdy(ds)));
    vec3 gx = dFdx(db), gy = dFdy(db);
    float gs = mix(1.0, g, uHoleA);
    // the sky is only worked out where some of it gets through: not over the hole's shadow, and not at all once the view is inside it
    float through = mix(1.0, T, uHoleA);
    vec3 col = vec3(0.0);
    if (through > 0.0005) {
      col = shifted(sky(db, ds, fw, gx, gy), gs) * uStarA;
      // the summed light of every star too faint to draw: invisible until the fall squeezes the sky toward the edge of the dark and shifts it
      // blue. Brightness climbs steeply with the shift (the true law is the fourth power), so it shows only as a glow hugging that edge
      float gq = min(gs, 14.0);
      col += vec3(0.62, 0.8, 1.0) * (0.0012 * pow(gq, 3.2) + 0.003 * max(gq * gq - 1.0, 0.0)) * uStarA;
    }
    // Earth is drawn along the bent ray too, as if it sat far behind the hole. The crossing keeps the two apart on screen: Earth is leaving
    // through the top while the hole fades in
    if (uEarthA > 0.001) earth(sd, col);
    col *= through;
    // the sky and the disk are brought into the screen's range separately, so the disk tops out at a warm white and never at pure white
    vec3 lo = 1.0 - exp(-col * 1.25), hi = (1.0 - exp(-emis * uHoleA * 1.25)) * vec3(1.0, 0.957, 0.84);
    col = lo + hi - lo * hi;
    // the way through shows only inside the dark, so it opens up within the hole before the edge of the dark has swept past
    if (uTh > 0.001) {
      vec3 th = 1.0 - exp(-throat(uv) * (uTh * clamp(-xr * 0.5, 0.0, 1.0) * 1.25));
      col = col + th - col * th;
    }
    // finish: darker corners on the black hole floors, and the site's own near-black (#00030a) wherever there is no light at all
    col *= 1.0 - 0.3 * uVig * smoothstep(0.6, 1.0, length(gl_FragCoord.xy / uRes - 0.5) * 1.4142);
    col += vec3(0.0, 0.0118, 0.0392) * (1.0 - col);
    // grain only where there is light to dither: on empty sky it does nothing for banding and shows as a pattern when the canvas is scaled
    float lum = max(col.r, max(col.g, col.b));
    col += (h21(gl_FragCoord.xy + mod(uT, 10.0) * 37.0) - 0.5) * 0.03 * smoothstep(0.0, 0.1, lum);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ---------- where everything in space is, as a function of depth ---------- */

type V3 = [number, number, number];
const D2R = Math.PI / 180;
const TAN_HALF = Math.tan((FOV / 2) * D2R);
const nrm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mul = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];
const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const slerp = (a: V3, b: V3, t: number): V3 => {
  const th = Math.acos(clamp(dot3(a, b), -1, 1));
  if (th < 1e-4) return a;
  const s = Math.sin(th);
  const k0 = Math.sin((1 - t) * th) / s;
  const k1 = Math.sin(t * th) / s;
  return [a[0] * k0 + b[0] * k1, a[1] * k0 + b[1] * k1, a[2] * k0 + b[2] * k1];
};
const rotX = (v: V3, a: number): V3 => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
};
const rotAxis = (v: V3, k: V3, a: number): V3 => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const d = dot3(k, v) * (1 - c);
  const x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
};
const elevDir = (e: number): V3 => [0, Math.sin(e), -Math.cos(e)];

/** Brightness of the hairline at the shadow's edge. Where it sits is exact; how bright it is drawn is a choice. */
const RING_GAIN = 0.55;
/**
 * The last floor goes through. From PLUNGE_FROM the camera turns to face the hole and falls at it, and the lens closes in as it goes so that
 * the edge of the dark sweeps out past every corner of the screen: by SWALLOW_AT, where the camera crosses the horizon (holeR is 1 there),
 * the edge is SWALLOW_RING times as far from the hole's centre as the farthest corner, and nothing of the sky is left. The way through
 * (throat() in the shader) opens up inside the dark over THROAT_IN, before the edge has gone, and the far mouth comes into view over
 * MOUTH_IN. The walls stream past by THROAT_RUSH (in doublings of their size, more or less) over the fall, and keep drifting at THROAT_DRIFT
 * a second once the camera is at rest, so the last floor never stops going through.
 */
const PLUNGE_FROM = 5;
const SWALLOW_AT = 5.45;
const SWALLOW_RING = 1.5;
const THROAT_IN: readonly [number, number] = [5.22, 5.7];
const MOUTH_IN: readonly [number, number] = [5.5, 6];
/** Where the way ahead comes to rest on screen once the panel is in (as holeScreen: from the centre, x across and y up): in the open
 * space beside the panel, or above it on a phone. The view eases over to it across THROAT_SETTLE. */
const throatRest = (narrow: boolean) => (narrow ? { x: 0, y: 0.2 } : { x: -0.25, y: 0 });
const THROAT_SETTLE: readonly [number, number] = [5.55, 6];
const THROAT_RUSH = 3.4;
const THROAT_DRIFT = 0.085;
/** The galactic band is laid out for the view between Projects and Skills. */
const GAL_REF = -0.25;
/** The sun that lights the far Earth: low, behind and to the right. */
const SUN = nrm([0.68, 0.34, 0.42]);
/** The stars turn slowly about this, as if the camera were on a wide, slow orbit. */
const ORB_AX = nrm([0.2, 0.96, 0.16]);
/** The lens the close floors widen to, in degrees: beside a panel, and above one on a phone. */
const WIDE_FOV = 74;
const WIDE_FOV_NARROW = 100;

// Earth: an overhead limb at Certifications that pulls back into a whole globe. It stays a planet on its way out: it
// stops shrinking fast once the globe is whole
const EARTH_SIZE: readonly (readonly [number, number])[] = [
  [1.6, Math.log(64)],
  [2.0, Math.log(57)],
  [2.35, Math.log(13)],
  [2.5, Math.log(10)],
  [2.75, Math.log(8)],
];
// it slides a little way down the sky, and stops where the globe is whole: from there it is the tilt that moves it
const EARTH_SLIDE: readonly (readonly [number, number])[] = [
  [2.05, 0],
  [2.3, 0.3],
];
/*
 * The crossing from Certifications to Early Dev. Once Earth is a whole globe, and as the hole comes into view, the
 * camera tilts away from it: Earth leaves through the top of the frame as a planet, and the hole grows out of clear
 * sky. The galactic band takes no part in the tilt, so both resting floors keep their picture.
 */
// how far the camera tilts, in degrees, and the depths it starts and ends at
const AWAY_TILT = 30;
const AWAY_FROM = 2.3;
const AWAY_TO = 2.72;
// the stars stretch along the way the sky is sliding. The tilt adds to that stretch in step with how fast it is turning
// at that moment (this much per radian per floor), so the stars are longest mid-turn and back to normal as it ends
const AWAY_STREAK = 1.6;
// the hole waits until Earth is on its way out: sooner, and it would bend the edge of the globe passing in front of it
const AWAY_HOLE_IN: readonly [number, number] = [2.5, 2.72];

// the disk: how far above its plane the camera sits, and how much the picture is rolled, in degrees
const DISK_INCLINE: readonly (readonly [number, number])[] = [
  [3, 15],
  [4, 9],
  [5, 13],
  [6, 13],
];
const DISK_ROLL: readonly (readonly [number, number])[] = [
  [3, 14],
  [4, 12.5],
  [5, 6],
  [6, 0],
];

/** Where the hole sits on screen on the floors before the plunge, from the centre (x across, y up, as shares of the screen): 35% across and
 * 52% down beside a panel, 30% down above one on a phone. */
export const holeScreen = (narrow: boolean) => (narrow ? { x: 0, y: 0.2 } : { x: -0.15, y: -0.02 });

export type SpaceView = {
  /** Raw depth, -1 to 6. */
  depth: number;
  /** Seconds, for the slow drifts. Held at 0 under reduced motion. */
  time: number;
  /** Floors per second, signed. Stretches the stars while the view is moving. */
  speed: number;
  aspect: number;
  /** Phone composition: the hole sits above the panel instead of beside it. */
  narrow: boolean;
  /** Height of the drawing buffer in pixels. */
  bufferHeight: number;
  /** Pointer, -0.5 to 0.5 from the centre, y up. Slides the hole a little against the sky. */
  pointerX: number;
  pointerY: number;
  reducedMotion: boolean;
};

export type SpaceState = Record<
  "uT" | "uTan" | "uPx" | "uStarA" | "uStreak" | "uEarthA" | "uEL" | "uHoleA" | "uObsA" | "uObsV" | "uEdge" | "uRing" | "uFlow" | "uHaze" | "uGain" | "uVig" | "uTh" | "uThF" | "uThX" | "uDark",
  number
> &
  Record<"uSky" | "uSkyStars" | "uGalN" | "uGalC" | "uEC" | "uESun" | "uHC" | "uDN" | "uDU" | "uDV" | "uThC", number[]>;

export function spaceState(view: SpaceView): SpaceState {
  const { depth: p, time: t, aspect, narrow, reducedMotion } = view;
  // a screen position (-0.5..0.5 from the centre, y up) as a view direction, through a lens of the given half-angle tangent
  const scrT = (x: number, y: number, tan: number): V3 => nrm([x * aspect * 2 * tan, y * 2 * tan, -1]);
  const scr = (x: number, y: number) => scrT(x, y, TAN_HALF);
  // the lens widens for the close floors, and again for the plunge: there it is whatever puts the edge of the dark where the plunge wants it
  const wideFov = narrow ? WIDE_FOV_NARROW : WIDE_FOV;
  const edgeTan = (x: number) => Math.tan(shadowEdge(holeR(x), ...observer(holeR(x), holeFall(x))));
  // the radius of the dark on screen, in half-heights: as the lens leaves it at PLUNGE_FROM, and once it has swallowed the screen (measured
  // from where the hole ends up: dead ahead, or above the panel on a phone). It grows by ratio, slowly at first and then faster.
  const ringFrom = edgeTan(PLUNGE_FROM) / Math.tan((wideFov * D2R) / 2);
  const { x: holeX, y: holeY } = holeScreen(narrow);
  const ringOut = SWALLOW_RING * Math.hypot(aspect, 1 + (narrow ? 2 * Math.abs(holeY) : 0));
  const holeTan = (x: number) => {
    if (x <= PLUNGE_FROM) return Math.tan((lerp(FOV, wideFov, sm(4.15, 5, x)) * D2R) / 2);
    const k = clamp((x - PLUNGE_FROM) / (SWALLOW_AT - PLUNGE_FROM), 0, 1);
    return edgeTan(x) / (ringFrom * Math.pow(ringOut / ringFrom, k * k * (1.6 - 0.6 * k)));
  };

  const starRot = -0.1 * (p - 2);
  const tan = holeTan(p);

  // the tilt away from Earth on the way to Early Dev: how far the camera has turned, in radians, and how fast it is
  // turning, in radians per floor
  const tiltK = clamp((p - AWAY_FROM) / (AWAY_TO - AWAY_FROM), 0, 1);
  const tilt = AWAY_TILT * D2R * tiltK * tiltK * (3 - 2 * tiltK);
  const tiltRate = (AWAY_TILT * D2R * 6 * tiltK * (1 - tiltK)) / (AWAY_TO - AWAY_FROM);

  const eA = Math.exp(keyed(EARTH_SIZE, p)) * D2R;
  const eL = lerp(33, 4, sm(1.5, 2.0, p)) * D2R;
  // where Earth is before the tilt, and the sun that lights it; the tilt then turns the two together, so the lit side does not swim
  const eBase = slerp(elevDir(eL + eA), scr(holeX, holeY), keyed(EARTH_SLIDE, p));
  const eDir = rotX(eBase, tilt);
  const fwd = nrm([-0.1, 0, -1]);
  const dp = dot3(fwd, eBase);
  const perp = nrm([fwd[0] - eBase[0] * dp, fwd[1] - eBase[1] * dp, fwd[2] - eBase[2] * dp]);
  const gA = eA * 0.96;
  const sunBehind = add3(mul(eBase, Math.cos(gA)), mul(perp, Math.sin(gA)));

  // the black hole: a speck that grows out of the stars on the way to Early Dev, then the approach, then the fall
  const r = holeR(p);
  const [obsA, obsV] = observer(r, holeFall(p));
  // for the plunge the camera turns until the hole is dead ahead (a phone keeps it above the panel)
  const turn = sm(PLUNGE_FROM, 5.4, p);
  const hx = lerp(holeX, 0, turn);
  const hy = narrow ? holeY : lerp(holeY, 0, turn);
  // the way through is drawn around the hole's centre, and once the panel is on its way in it eases over to the open space beside it.
  // Only the drawing moves: the camera goes on facing the hole, so the dark still covers the whole screen
  const rest = throatRest(narrow);
  const settle = sm(THROAT_SETTLE[0], THROAT_SETTLE[1], p);
  const tx = lerp(hx, rest.x, settle);
  const ty = lerp(hy, rest.y, settle);
  const h0 = scrT(hx + view.pointerX * 0.02, hy + view.pointerY * 0.02, tan);
  const inc = keyed(DISK_INCLINE, p) * D2R;
  const roll = keyed(DISK_ROLL, p) * D2R;
  const w = mul(h0, -1);
  const u0 = nrm(sub3([0, 1, 0], mul(w, w[1])));
  const rgt = cross(u0, w);
  const N0 = nrm(add3(mul(w, Math.sin(inc)), mul(add3(mul(u0, Math.cos(roll)), mul(rgt, Math.sin(roll))), Math.cos(inc))));
  const U0 = nrm(cross(N0, [0, 0, 1]));
  const V0 = cross(N0, U0);
  // the sky: it slides up as you descend, and the stars drift slowly round. The band holds still so its bright centre stays near the hole
  const cols = (f: (v: V3) => V3) => [...f([1, 0, 0]), ...f([0, 1, 0]), ...f([0, 0, 1])];
  const orb = reducedMotion ? 0 : t * 0.008;
  const hb = scr(holeX, hy);
  let tb: V3 = [Math.cos(35 * D2R), Math.sin(35 * D2R), 0];
  tb = nrm(sub3(tb, mul(hb, dot3(hb, tb))));

  return {
    uT: t,
    uTan: tan,
    uPx: (2 * tan) / view.bufferHeight,
    uStarA: sm(1.55, 1.92, p),
    uStreak: reducedMotion ? 0 : Math.min(3, Math.abs(view.speed) * (1.1 + AWAY_STREAK * tiltRate)),
    uSky: cols((v) => rotX(v, starRot)),
    uSkyStars: cols((v) => rotX(rotAxis(v, ORB_AX, -orb), starRot - tilt)),
    uGalN: rotX(cross(hb, tb), GAL_REF),
    uGalC: rotX(nrm(add3(mul(hb, Math.cos(0.16)), mul(tb, Math.sin(0.16)))), GAL_REF),
    uEC: mul(eDir, 1 / Math.sin(eA)),
    uESun: rotX(nrm(mix3(sunBehind, SUN, sm(2.15, 2.6, p))), tilt),
    uEarthA: sm(1.6, 1.94, p) * (1 - sm(2.64, 2.76, p)),
    uEL: sm(8 * D2R, 30 * D2R, eA),
    uHC: mul(h0, r),
    uDN: N0,
    uDU: U0,
    uDV: V0,
    uHoleA: sm(AWAY_HOLE_IN[0], AWAY_HOLE_IN[1], p),
    uObsA: obsA,
    uObsV: obsV,
    uEdge: Math.cos(shadowEdge(r, obsA, obsV)),
    uRing: RING_GAIN,
    uFlow: t / 20,
    uHaze: sm(1.5, 5, r),
    uGain: 1.6,
    uVig: sm(2.3, 3, p),
    // the way ahead on screen, as the shader measures it: heights from the centre, x across and y up
    uThC: [(tx + view.pointerX * 0.02) * aspect, ty + view.pointerY * 0.02],
    uTh: sm(THROAT_IN[0], THROAT_IN[1], p),
    uThF: clamp(p - PLUNGE_FROM, 0, 1) * THROAT_RUSH + t * THROAT_DRIFT,
    uThX: sm(MOUTH_IN[0], MOUTH_IN[1], p),
    // a little past the point where the edge of the dark has left the screen: from there the shader skips the sky and the hole outright
    uDark: p > SWALLOW_AT + 0.02 ? 1 : 0,
  };
}

export function spaceUniforms(noise: THREE.Texture) {
  const f = () => ({ value: 0 });
  const v3 = () => ({ value: new THREE.Vector3() });
  return {
    uRes: { value: new THREE.Vector2(1, 1) },
    uNoise: { value: noise },
    uT: f(), uTan: f(), uPx: f(), uStarA: f(), uStreak: f(), uEarthA: f(), uEL: f(),
    uHoleA: f(), uObsA: f(), uObsV: f(), uEdge: f(), uRing: f(), uFlow: f(), uHaze: f(), uGain: f(), uVig: f(),
    uSky: { value: new THREE.Matrix3() }, uSkyStars: { value: new THREE.Matrix3() },
    uGalN: v3(), uGalC: v3(), uEC: v3(), uESun: v3(), uHC: v3(), uDN: v3(), uDU: v3(), uDV: v3(),
    uTh: f(), uThF: f(), uThX: f(), uDark: f(), uThC: { value: new THREE.Vector2() },
  };
}

/** Copies a state into the uniforms: numbers as they are, vectors and matrices (column by column) from their arrays. */
export function applySpaceState(uniforms: ReturnType<typeof spaceUniforms>, state: SpaceState) {
  const u = uniforms as unknown as Record<string, { value: number | { fromArray(a: number[]): unknown } }>;
  for (const k in state) {
    const v = (state as Record<string, number | number[]>)[k];
    const slot = u[k];
    if (typeof v === "number") slot.value = v;
    else (slot.value as { fromArray(a: number[]): unknown }).fromArray(v);
  }
}

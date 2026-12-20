/**
 * Builds the hologram body once and writes src/lib/body/mesh.ts (INC-08 part 1).
 *
 * The body is one smooth surface: rounded shapes for head, chest, belly, hips, arms and legs are blended with a smooth
 * minimum, and the surface is cut out with marching cubes (three.js). Every vertex is labelled with the body part it is
 * nearest to, so a tap can say which part was touched. Made here from numbers, so there is no model file and no licence.
 *
 *   node scripts/make-body.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const RES = 128; // grid cells per side
const HEIGHT = 1.78; // metres, feet at 0
const PARTS = ['head', 'torso', 'arms', 'legs'];

// ---- shapes (signed distances, metres) --------------------------------------------------------------------------
const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const ellipsoid = (c, r) => (p) => {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = len(x, y, z);
  const k1 = len(x / r[0], y / r[1], z / r[2]);
  return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};
/** A rounded cone from a (radius ra) to b (radius rb): Inigo Quilez's sdRoundCone, two-point form. */
const limb = (a, b, ra, rb) => (p) => {
  const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2;
  const rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const y = pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2];
  const z = y - l2;
  const xv = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y];
  const x2 = xv[0] ** 2 + xv[1] ** 2 + xv[2] ** 2;
  const y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - ra;
};
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

// A neutral adult, about 1.78 m, arms a little away from the body
const S = [-1, 1];
const shapes = [
  // head, jaw, neck
  ['head', ellipsoid([0, 1.655, 0.0], [0.078, 0.105, 0.095]), 0.02],
  ['head', ellipsoid([0, 1.6, 0.03], [0.058, 0.05, 0.06]), 0.04],
  ['head', limb([0, 1.57, -0.005], [0, 1.46, -0.01], 0.052, 0.06), 0.04],
  // chest, belly, hips
  ['torso', ellipsoid([0, 1.33, 0.0], [0.165, 0.15, 0.11]), 0.06],
  ['torso', ellipsoid([0, 1.17, 0.01], [0.14, 0.13, 0.1]), 0.08],
  ['torso', ellipsoid([0, 1.0, 0.0], [0.165, 0.11, 0.105]), 0.08],
  ...S.map((s) => ['torso', limb([0.05 * s, 1.43, -0.01], [0.17 * s, 1.43, -0.01], 0.05, 0.055), 0.06]),
  // shoulders, arms, hands
  ...S.flatMap((s) => [
    ['arms', ellipsoid([0.19 * s, 1.41, -0.005], [0.065, 0.06, 0.06]), 0.05],
    ['arms', limb([0.2 * s, 1.4, -0.01], [0.245 * s, 1.14, -0.02], 0.05, 0.038), 0.04],
    ['arms', limb([0.245 * s, 1.14, -0.02], [0.28 * s, 0.9, 0.02], 0.036, 0.026), 0.03],
    ['arms', ellipsoid([0.29 * s, 0.83, 0.03], [0.022, 0.055, 0.04]), 0.03],
  ]),
  // legs, feet
  ...S.flatMap((s) => [
    ['legs', limb([0.085 * s, 0.97, 0.0], [0.1 * s, 0.53, 0.005], 0.085, 0.05), 0.07],
    ['legs', limb([0.1 * s, 0.53, 0.005], [0.105 * s, 0.1, -0.015], 0.05, 0.032), 0.04],
    ['legs', limb([0.105 * s, 0.045, -0.03], [0.115 * s, 0.03, 0.11], 0.032, 0.028), 0.03],
  ]),
];

function field(p) {
  let d = Infinity;
  for (const [, f, k] of shapes) d = d === Infinity ? f(p) : smin(d, f(p), k);
  return d;
}
function partAt(p) {
  let best = 0, bestD = Infinity;
  for (const [part, f] of shapes) {
    const d = f(p);
    if (d < bestD) [bestD, best] = [d, PARTS.indexOf(part)];
  }
  return best;
}

// ---- marching cubes over a cube 2 m wide centred on the body -----------------------------------------------------
const SIDE = 2.0;
const centre = [0, HEIGHT / 2, 0];
const mc = new MarchingCubes(RES, new THREE.MeshBasicMaterial(), false, false, 400000);
mc.isolation = 0;
for (let z = 0; z < RES; z++)
  for (let y = 0; y < RES; y++)
    for (let x = 0; x < RES; x++) {
      const p = [((x - RES / 2) / (RES / 2)) * (SIDE / 2) + centre[0], ((y - RES / 2) / (RES / 2)) * (SIDE / 2) + centre[1], ((z - RES / 2) / (RES / 2)) * (SIDE / 2) + centre[2]];
      mc.field[x + y * RES + z * RES * RES] = -field(p);
    }
mc.update();

const raw = new THREE.BufferGeometry();
const count = mc.count;
const pos = mc.positionArray.slice(0, count * 3);
for (let i = 0; i < pos.length; i += 3) {
  pos[i] = pos[i] * (SIDE / 2) + centre[0];
  pos[i + 1] = pos[i + 1] * (SIDE / 2) + centre[1];
  pos[i + 2] = pos[i + 2] * (SIDE / 2) + centre[2];
}
raw.setAttribute('position', new THREE.BufferAttribute(pos, 3));
const g = mergeVertices(raw, 1e-5);
g.computeBoundingBox();
const box = g.boundingBox;
const P = g.attributes.position;
const index = g.index.array;

// quantise positions to 16 bits inside the bounding box; label every vertex with its part
const q = new Uint16Array(P.count * 3);
const parts = new Uint8Array(P.count);
const size = box.max.clone().sub(box.min);
for (let i = 0; i < P.count; i++) {
  const v = [P.getX(i), P.getY(i), P.getZ(i)];
  for (let k = 0; k < 3; k++) q[i * 3 + k] = Math.round(((v[k] - box.min.getComponent(k)) / size.getComponent(k)) * 65535);
  parts[i] = partAt(v);
}
const idx = P.count < 65536 ? new Uint16Array(index) : new Uint32Array(index);
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');

const out = `/* Generated by scripts/make-body.mjs (${RES}^3 grid). Do not edit by hand. */
export const BODY_MESH = {
  vertices: ${P.count},
  triangles: ${idx.length / 3},
  min: [${box.min.toArray().map((n) => n.toFixed(5)).join(', ')}] as const,
  size: [${size.toArray().map((n) => n.toFixed(5)).join(', ')}] as const,
  parts: ${JSON.stringify(PARTS)} as const,
  index32: ${idx instanceof Uint32Array},
  position: '${b64(q)}',
  index: '${b64(idx)}',
  part: '${b64(parts)}',
};
`;
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'body', 'mesh.ts');
writeFileSync(target, out);
console.log(`${P.count} vertices, ${idx.length / 3} triangles, ${(out.length / 1024).toFixed(0)} KB -> ${target}`);

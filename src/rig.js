// rig.js: 10-bone biomechanical shoulder/neck/arm/rib-breathing rig, 7 pinch tunnels, live animations,
// thoracic-ellipsoid scapula glide clamp, true Median vs Ulnar nerve stretch, and muscle recruitment vs overload.
import * as THREE from 'three';
import { BONE_COUNT } from './shaders.js';

const DEG = Math.PI / 180;
const X_AX = new THREE.Vector3(1, 0, 0);
const Y_AX = new THREE.Vector3(0, 1, 0);
const Z_AX = new THREE.Vector3(0, 0, 1);

const CERV_PIVOTS = [0.2, 1.0, 3.8, 6.8, 11.1];
const CERV_BONES = [0, 5, 6, 7, 8];

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _mRot = new THREE.Matrix4();
const _mPre = new THREE.Matrix4();
const _mPost = new THREE.Matrix4();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Smooth 2-bone linear interpolation across sorted pivot heights
function interpTwoBone(y, pivots, bones) {
  const last = pivots.length - 1;
  if (y <= pivots[0]) return [bones[0], 1, bones[0], 0];
  if (y >= pivots[last]) return [bones[last], 1, bones[last], 0];
  for (let i = 0; i < last; i++) {
    if (y <= pivots[i + 1]) {
      const t = (y - pivots[i]) / Math.max(1e-5, pivots[i + 1] - pivots[i]);
      return [bones[i], 1 - t, bones[i + 1], t];
    }
  }
  return [bones[last], 1, bones[last], 0];
}

// Write top-4 normalized bone weights (Uint8 summing to exactly 255) into si/sw at vertex i
function writeTop4WeightsU8(si, sw, i, W) {
  const pairs = [];
  for (let g = 0; g < BONE_COUNT; g++) {
    if (W[g] > 1e-4) pairs.push([g, W[g]]);
  }
  if (!pairs.length) {
    si[i * 4] = 0; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0;
    sw[i * 4] = 255; sw[i * 4 + 1] = 0; sw[i * 4 + 2] = 0; sw[i * 4 + 3] = 0;
    return;
  }
  pairs.sort((a, b) => b[1] - a[1]);
  const top = pairs.slice(0, 4);
  let sum = 0;
  for (let k = 0; k < top.length; k++) sum += top[k][1];
  const inv = sum > 0 ? 255 / sum : 1;
  let intSum = 0;
  for (let k = 0; k < 4; k++) {
    if (k < top.length) {
      const w = Math.round(top[k][1] * inv);
      si[i * 4 + k] = top[k][0];
      sw[i * 4 + k] = w;
      intSum += w;
    } else {
      si[i * 4 + k] = 0;
      sw[i * 4 + k] = 0;
    }
  }
  if (intSum !== 255) sw[i * 4] = clamp(sw[i * 4] + (255 - intSum), 0, 255);
}

function pivotTransform(pivot, quat, parentMat, out) {
  _mPost.makeTranslation(-pivot.x, -pivot.y, -pivot.z);
  _mRot.makeRotationFromQuaternion(quat);
  _mPre.makeTranslation(pivot.x, pivot.y, pivot.z);
  out.copy(parentMat).multiply(_mPre).multiply(_mRot).multiply(_mPost);
  return out;
}

function decodePartVerts(part, raw, mn, mx) {
  const [vo, nv] = part.v;
  const q = new Int16Array(raw, vo, nv * 3);
  const out = new Float32Array(nv * 3);
  const sx = (mx[0] - mn[0]) / 65535;
  const sy = (mx[1] - mn[1]) / 65535;
  const sz = (mx[2] - mn[2]) / 65535;
  for (let i = 0; i < nv; i++) {
    out[i * 3]     = (q[i * 3]     + 32768) * sx + mn[0];
    out[i * 3 + 1] = (q[i * 3 + 1] + 32768) * sy + mn[1];
    out[i * 3 + 2] = (q[i * 3 + 2] + 32768) * sz + mn[2];
  }
  return out;
}

function decodePartWeights(part, raw) {
  const nv = part.v[1];
  return {
    si: new Uint8Array(new Uint8Array(raw, part.s, nv * 4)),
    sw: new Uint8Array(new Uint8Array(raw, part.w, nv * 4))
  };
}

function subsampleVerts(V, pred, maxPts = 130) {
  const hits = [];
  for (let i = 0; i < V.length; i += 3) {
    const x = V[i], y = V[i + 1], z = V[i + 2];
    if (pred(x, y, z)) hits.push(x, y, z);
  }
  const count = hits.length / 3;
  if (count <= maxPts) return new Float32Array(hits);
  const step = Math.ceil(count / maxPts);
  const out = [];
  for (let i = 0; i < count; i += step) {
    out.push(hits[i * 3], hits[i * 3 + 1], hits[i * 3 + 2]);
  }
  return new Float32Array(out);
}

function minDistTransformed(ptsA, matA, ptsB, matB, outA, outB) {
  const eA = matA.elements, eB = matB.elements;
  const nA = ptsA.length / 3, nB = ptsB.length / 3;
  const tB = new Float32Array(ptsB.length);
  for (let j = 0; j < nB; j++) {
    const x = ptsB[j * 3], y = ptsB[j * 3 + 1], z = ptsB[j * 3 + 2];
    tB[j * 3]     = eB[0] * x + eB[4] * y + eB[8]  * z + eB[12];
    tB[j * 3 + 1] = eB[1] * x + eB[5] * y + eB[9]  * z + eB[13];
    tB[j * 3 + 2] = eB[2] * x + eB[6] * y + eB[10] * z + eB[14];
  }
  let bestD2 = Infinity;
  let bxA = 0, byA = 0, bzA = 0, bxB = 0, byB = 0, bzB = 0;
  for (let i = 0; i < nA; i++) {
    const x = ptsA[i * 3], y = ptsA[i * 3 + 1], z = ptsA[i * 3 + 2];
    const ax = eA[0] * x + eA[4] * y + eA[8]  * z + eA[12];
    const ay = eA[1] * x + eA[5] * y + eA[9]  * z + eA[13];
    const az = eA[2] * x + eA[6] * y + eA[10] * z + eA[14];
    for (let j = 0; j < nB; j++) {
      const dx = ax - tB[j * 3], dy = ay - tB[j * 3 + 1], dz = az - tB[j * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bxA = ax; byA = ay; bzA = az;
        bxB = tB[j * 3]; byB = tB[j * 3 + 1]; bzB = tB[j * 3 + 2];
      }
    }
  }
  if (outA) outA.set(bxA, byA, bzA);
  if (outB) outB.set(bxB, byB, bzB);
  return Math.sqrt(bestD2);
}

// Smooth connected nerve/cord vertex bone weights via iterative Laplacian diffusion
export function smoothNerveWeights(part, idxArr, siF, swF, iters = 12) {
  const n = part.n.toLowerCase();
  if (part.c !== 'nerve' && part.c !== 'cord') return;
  const passes = /cord|median|ulnar|radial|trunk/.test(n) ? iters : 4;
  const nv = siF.length / 4;
  const adj = Array.from({ length: nv }, () => []);
  for (let i = 0; i < idxArr.length; i += 3) {
    const a = idxArr[i], b = idxArr[i + 1], c = idxArr[i + 2];
    adj[a].push(b, c);
    adj[b].push(a, c);
    adj[c].push(a, b);
  }
  const W = new Float32Array(nv * BONE_COUNT);
  const Wnext = new Float32Array(nv * BONE_COUNT);
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 4; k++) {
      const g = Math.round(siF[i * 4 + k]);
      if (g >= 0 && g < BONE_COUNT) W[i * BONE_COUNT + g] += swF[i * 4 + k];
    }
  }
  for (let it = 0; it < passes; it++) {
    for (let i = 0; i < nv; i++) {
      const nb = adj[i];
      if (!nb.length) {
        for (let g = 0; g < BONE_COUNT; g++) Wnext[i * BONE_COUNT + g] = W[i * BONE_COUNT + g];
        continue;
      }
      const inv = 1 / nb.length;
      for (let g = 0; g < BONE_COUNT; g++) {
        let avg = 0;
        for (let j = 0; j < nb.length; j++) avg += W[nb[j] * BONE_COUNT + g];
        avg *= inv;
        Wnext[i * BONE_COUNT + g] = W[i * BONE_COUNT + g] * 0.45 + avg * 0.55;
      }
    }
    W.set(Wnext);
  }
  // Keep top 4 bones per vertex, renormalized
  for (let i = 0; i < nv; i++) {
    const base = i * BONE_COUNT;
    const pairs = [];
    for (let g = 0; g < BONE_COUNT; g++) {
      if (W[base + g] > 1e-4) pairs.push([g, W[base + g]]);
    }
    pairs.sort((a, b) => b[1] - a[1]);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const p = pairs[k];
      siF[i * 4 + k] = p ? p[0] : 0;
      swF[i * 4 + k] = p ? p[1] : 0;
      sum += p ? p[1] : 0;
    }
    const inv = sum > 0 ? 1 / sum : 1;
    for (let k = 0; k < 4; k++) swF[i * 4 + k] *= inv;
  }
}

function skinPoint(p, si, sw, mats, out) {
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < 4; k++) {
    const w = sw[k];
    if (w <= 0) continue;
    const e = mats[si[k]].elements;
    x += (e[0] * p[0] + e[4] * p[1] + e[8]  * p[2] + e[12]) * w;
    y += (e[1] * p[0] + e[5] * p[1] + e[9]  * p[2] + e[13]) * w;
    z += (e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]) * w;
  }
  return out.set(x, y, z);
}

// Extract an ordered Y-binned centerline with normalized top-4 bone weights from a nerve mesh
function extractNerveCenterline(part, V, si, sw, numBins = 24) {
  const nv = V.length / 3;
  let yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < nv; i++) {
    const y = V[i * 3 + 1];
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const span = Math.max(1e-4, yMax - yMin);
  const accP = Array.from({ length: numBins }, () => [0, 0, 0]);
  const accW = Array.from({ length: numBins }, () => new Float32Array(BONE_COUNT));
  const cnt = new Int32Array(numBins);

  for (let i = 0; i < nv; i++) {
    const b = clamp(Math.floor(((yMax - V[i * 3 + 1]) / span) * numBins), 0, numBins - 1);
    accP[b][0] += V[i * 3];
    accP[b][1] += V[i * 3 + 1];
    accP[b][2] += V[i * 3 + 2];
    for (let k = 0; k < 4; k++) {
      const w = sw[i * 4 + k] / 255;
      if (w > 0) accW[b][si[i * 4 + k]] += w;
    }
    cnt[b]++;
  }

  const nodes = [];
  for (let b = 0; b < numBins; b++) {
    if (!cnt[b]) continue;
    const inv = 1 / cnt[b];
    const p = [accP[b][0] * inv, accP[b][1] * inv, accP[b][2] * inv];
    const W = new Float32Array(BONE_COUNT);
    for (let g = 0; g < BONE_COUNT; g++) {
      if (accW[b][g] > 1e-4) W[g] = accW[b][g] * inv;
    }
    nodes.push({ p, W });
  }
  // Smooth bone weights along the 1D centerline to remove raw b0<->b2<->b3 zig-zag spikes
  if (nodes.length > 2) {
    for (let it = 0; it < 10; it++) {
      const next = nodes.map(nd => new Float32Array(nd.W));
      for (let i = 1; i < nodes.length - 1; i++) {
        for (let g = 0; g < BONE_COUNT; g++) {
          next[i][g] = nodes[i].W[g] * 0.4 + (nodes[i - 1].W[g] + nodes[i + 1].W[g]) * 0.3;
        }
      }
      for (let i = 1; i < nodes.length - 1; i++) nodes[i].W = next[i];
    }
  }
  return nodes.map(nd => {
    const pairs = [];
    for (let g = 0; g < BONE_COUNT; g++) {
      if (nd.W[g] > 1e-4) pairs.push([g, nd.W[g]]);
    }
    pairs.sort((a, b) => b[1] - a[1]);
    const top = pairs.slice(0, 4);
    let sum = 0;
    for (const pr of top) sum += pr[1];
    const wInv = sum > 0 ? 1 / sum : 1;
    const nSI = [0, 0, 0, 0], nSW = [0, 0, 0, 0];
    for (let k = 0; k < top.length; k++) {
      nSI[k] = top[k][0];
      nSW[k] = top[k][1] * wInv;
    }
    if (!top.length) nSW[0] = 1;
    return { p: nd.p, si: nSI, sw: nSW };
  });
}

// Smooth bone weights across a full multi-part nerve tract (e.g. Upper trunk -> Median nerve)
function smoothTractWeights(nodes, iters = 10) {
  if (nodes.length < 3) return nodes;
  const W = nodes.map(nd => {
    const arr = new Float32Array(BONE_COUNT);
    for (let k = 0; k < 4; k++) if (nd.sw[k] > 0) arr[nd.si[k]] += nd.sw[k];
    return arr;
  });
  for (let it = 0; it < iters; it++) {
    const next = W.map(arr => new Float32Array(arr));
    for (let i = 1; i < W.length - 1; i++) {
      for (let g = 0; g < BONE_COUNT; g++) {
        next[i][g] = W[i][g] * 0.4 + (W[i - 1][g] + W[i + 1][g]) * 0.3;
      }
    }
    for (let i = 1; i < W.length - 1; i++) W[i] = next[i];
  }
  return nodes.map((nd, i) => {
    const pairs = [];
    for (let g = 0; g < BONE_COUNT; g++) if (W[i][g] > 1e-4) pairs.push([g, W[i][g]]);
    pairs.sort((a, b) => b[1] - a[1]);
    const top = pairs.slice(0, 4);
    let sum = 0;
    for (const pr of top) sum += pr[1];
    const inv = sum > 0 ? 1 / sum : 1;
    const si = [0, 0, 0, 0], sw = [0, 0, 0, 0];
    for (let k = 0; k < top.length; k++) { si[k] = top[k][0]; sw[k] = top[k][1] * inv; }
    if (!top.length) sw[0] = 1;
    return { p: nd.p, si, sw };
  });
}

// Measure deformed polyline length split cleanly into proximal (neck/outlet) & distal (elbow) spans
function measureTractRegions(nodes, mats) {
  let proxLen = 0, elbowLen = 0, totalLen = 0;
  for (let i = 0; i < nodes.length; i++) {
    skinPoint(nodes[i].p, nodes[i].si, nodes[i].sw, mats, _vB);
    if (i > 0) {
      const d = _vB.distanceTo(_vA);
      const yMid = 0.5 * (nodes[i - 1].p[1] + nodes[i].p[1]);
      totalLen += d;
      if (yMid > -8.5) proxLen += d;
      else if (yMid < -26.0 && yMid > -40.0) elbowLen += d;
    }
    _vA.copy(_vB);
  }
  return { proxLen, elbowLen, totalLen };
}

export class ShoulderRig {
  constructor(model, raw) {
    this.model = model;
    this.boneMats = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix4());
    this.boneNormMats = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix3());

    // Exact BodyParts3D joint pivots
    this.SC = new THREE.Vector3().fromArray(model.piv.SC);
    this.AC = new THREE.Vector3().fromArray(model.piv.AC);
    this.GH = new THREE.Vector3().fromArray(model.piv.GH);
    this.EL = new THREE.Vector3().fromArray(model.piv.EL);
    this.ELax = new THREE.Vector3().fromArray(model.piv.ELax).normalize();
    this.clavAx = this.AC.clone().sub(this.SC).normalize();

    // Exact Rib 1 T1 costovertebral hinge pivot & axis (verified +theta lifts anterior rib +Y)
    this.R1Piv = new THREE.Vector3(-2.218, 0.210, 1.009);
    this.R1Axis = new THREE.Vector3(-0.8136, 0.3108, -0.4913).normalize();
    this.R1AntRest = new THREE.Vector3(-5.6, -3.1, 4.3);

    // Cervical spine articulated pivots (C7/T1 -> C6/C5 -> C4/C3 -> C1/occiput)
    this.N5 = new THREE.Vector3(0.08, 1.0,  0.25);
    this.N6 = new THREE.Vector3(0.10, 3.8,  1.05);
    this.N7 = new THREE.Vector3(0.12, 6.8,  0.90);
    this.N8 = new THREE.Vector3(0.06, 11.1, 0.55);

    const mn = model.min, mx = model.max;
    const findPart = name => model.parts.find(p => p.n.toLowerCase() === name.toLowerCase());
    const clavV = decodePartVerts(findPart('Right clavicle'), raw, mn, mx);
    const rib1V = decodePartVerts(findPart('Right first rib'), raw, mn, mx);
    const scapV = decodePartVerts(findPart('Right scapula'), raw, mn, mx);
    const humV  = decodePartVerts(findPart('Right humerus'), raw, mn, mx);

    // Exact vertex clouds for live 3D gap measurements
    this.ccClavPts = subsampleVerts(clavV, (x, y, z) => x < -4.9 && x > -8.6 && y < -2.3, 140);
    this.ccRibPts  = subsampleVerts(rib1V, (x, y, z) => x < -4.6 && z > 2.4, 140);
    this.saAcrPts  = subsampleVerts(scapV, (x, y, z) => x < -14.2 && y > -2.7 && z < 1.3, 140);
    // Strict greater tuberosity filter (fallback if < 15 vertices)
    const strictTub = subsampleVerts(humV, (x, y, z) => x < -17.3 && z > 0.3 && y > -5.4 && y < -2.4, 140);
    this.saTubPts = strictTub.length >= 15 * 3
      ? strictTub
      : subsampleVerts(humV, (x, y, z) => y > -5.5 && x < -15.4, 140);

    // Extract 3 costal landmark points on Right scapula for thoracic-ellipsoid glide clamp
    let inf = new THREE.Vector3(0, Infinity, 0);
    let sup = new THREE.Vector3(0, -Infinity, 0);
    let root = new THREE.Vector3(-Infinity, 0, 0);
    for (let i = 0; i < scapV.length; i += 3) {
      const x = scapV[i], y = scapV[i + 1], z = scapV[i + 2];
      if (y < inf.y) inf.set(x, y, z);
      if (y > sup.y && x > -12) sup.set(x, y, z);
      if (y > -7.5 && y < -4.0 && x > root.x) root.set(x, y, z);
    }
    this.scapCostalPts = { inf, root, sup };

    // Fit snug thoracic ellipsoid from Right ribs 2–7 (fallback if absent)
    this.thoraxCenter = new THREE.Vector3(0, -14.0, 1.5);
    this.thoraxRadii = new THREE.Vector3(13.8, 16.5, 9.8);
    this._fitThoraxEllipsoid(findPart, raw, mn, mx);

    // Rest anchors for all 7 double-crush tunnels
    this.isRestCenter = new THREE.Vector3(-4.2, 0.9, 2.55);
    this.pmRestCenter = new THREE.Vector3(-12.2, -4.6, 3.8);
    this.ssRestCenter = new THREE.Vector3(-12.01, -2.18, 1.56);
    this.cuRestCenter = new THREE.Vector3(this.EL.x + 2.0, this.EL.y + 0.1, this.EL.z - 0.85);

    const retinPart = findPart('Flexor retinaculum of right wrist') || findPart('Right pisiform');
    if (retinPart) {
      const rv = decodePartVerts(retinPart, raw, mn, mx);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < rv.length; i += 3) { cx += rv[i]; cy += rv[i + 1]; cz += rv[i + 2]; }
      const cnt = rv.length / 3;
      this.ctRestCenter = new THREE.Vector3(cx / cnt, cy / cnt, cz / cnt);
    } else {
      this.ctRestCenter = new THREE.Vector3(-21.0, -55.0, 6.2);
    }

    // Build smooth cervical-weighted nerve centerline tracts for live Median vs Ulnar stretch
    const makeTract = (names, rootAnchor) => {
      const nodes = rootAnchor ? [rootAnchor] : [];
      for (const nm of names) {
        const pt = findPart(nm);
        if (!pt) continue;
        const V = decodePartVerts(pt, raw, mn, mx);
        const { si, sw } = decodePartWeights(pt, raw);
        this.assignExtraWeights(pt, V, si, sw);
        const bins = /trunk/i.test(nm) ? 10 : 28;
        nodes.push(...extractNerveCenterline(pt, V, si, sw, bins));
      }
      return smoothTractWeights(nodes, 12);
    };
    this.medianTract = makeTract(['Upper trunk', 'Median nerve'], {
      p: [-2.5, 2.8, 1.2],
      si: [5, 6, 0, 0],
      sw: [0.6, 0.4, 0, 0]
    });
    this.ulnarTract = makeTract(['Lower trunk', 'Ulnar nerve'], {
      p: [-2.4, 0.6, 0.8],
      si: [0, 5, 0, 0],
      sw: [0.5, 0.5, 0, 0]
    });

    // Keep full touch path for global arc-length fallback/telemetry
    const touchP = model.paths.touch;
    const nT = touchP.p.length / 3;
    this.nervePts = [];
    this.nerveSI = [];
    this.nerveSW = [];
    for (let i = 0; i < nT; i++) {
      const p = [touchP.p[i * 3], touchP.p[i * 3 + 1], touchP.p[i * 3 + 2]];
      const siRaw = [touchP.s[i * 4], touchP.s[i * 4 + 1], touchP.s[i * 4 + 2], touchP.s[i * 4 + 3]];
      const swRaw = [touchP.w[i * 4], touchP.w[i * 4 + 1], touchP.w[i * 4 + 2], touchP.w[i * 4 + 3]];
      const W = new Float32Array(BONE_COUNT);
      for (let k = 0; k < 4; k++) {
        const w = swRaw[k] / 255;
        if (w > 0) W[siRaw[k]] += w;
      }
      if (p[1] > CERV_PIVOTS[0] && W[0] > 0) {
        const [bA, wA, bB, wB] = interpTwoBone(p[1], CERV_PIVOTS, CERV_BONES);
        const w0 = W[0];
        W[0] = 0;
        W[bA] += w0 * wA;
        W[bB] += w0 * wB;
      }
      const pairs = [];
      for (let g = 0; g < BONE_COUNT; g++) if (W[g] > 1e-4) pairs.push([g, W[g]]);
      pairs.sort((a, b) => b[1] - a[1]);
      const top = pairs.slice(0, 4);
      let sum = 0;
      for (const pr of top) sum += pr[1];
      const inv = sum > 0 ? 1 / sum : 1;
      const fSI = [0, 0, 0, 0], fSW = [0, 0, 0, 0];
      for (let k = 0; k < top.length; k++) {
        fSI[k] = top[k][0];
        fSW[k] = top[k][1] * inv;
      }
      this.nervePts.push(p);
      this.nerveSI.push(fSI);
      this.nerveSW.push(fSW);
    }

    // Precompute rest origin/insertion fiber lines for every muscle part (exact Poisson strain!)
    this.muscleLines = new Map();
    this._buildMuscleLines(raw, mn, mx);

    this.ccP0 = new THREE.Vector3(); this.ccP1 = new THREE.Vector3();
    this.saP0 = new THREE.Vector3(); this.saP1 = new THREE.Vector3();
    this.ccCenter = new THREE.Vector3();
    this.saCenter = new THREE.Vector3();
    this.isCenter = new THREE.Vector3();
    this.pmCenter = new THREE.Vector3();
    this.ssCenter = new THREE.Vector3();
    this.cuCenter = new THREE.Vector3();
    this.ctCenter = new THREE.Vector3();
    this.baseline = {
      ccMm: 6.5, saMm: 6.8, nerveLenCm: 1,
      medianProxCm: 1, medianElbowCm: 1,
      ulnarProxCm: 1, ulnarElbowCm: 1
    };

    const neutralPose = { elev: 1.5, prot: 0, ir: 0, tilt: 0, ur: 2, abd: 5, flex: 0, rot: 4, elbow: 12, neckFlex: 0, neckSide: 0 };
    this.applyPose(neutralPose, true);
    this.baseline.ccMm = this._ccRawCm * 10;
    this.baseline.saMm = this._saRawCm * 10;
    this.baseline.nerveLenCm = this._nerveLenCm;
    this.baseline.medianProxCm = this._medianReg.proxLen;
    this.baseline.medianElbowCm = this._medianReg.elbowLen;
    this.baseline.ulnarProxCm = this._ulnarReg.proxLen;
    this.baseline.ulnarElbowCm = this._ulnarReg.elbowLen;
  }

  _fitThoraxEllipsoid(findPart, raw, mn, mx) {
    const ribNames = [
      'Right second rib',
      'Right third rib',
      'Right fourth rib',
      'Right fifth rib',
      'Right sixth rib',
      'Right seventh rib'
    ];
    const pts = [];
    let xMin = Infinity, yMin = Infinity, yMax = -Infinity, zMin = Infinity, zMax = -Infinity;
    for (const rn of ribNames) {
      const part = findPart(rn);
      if (!part) continue;
      const V = decodePartVerts(part, raw, mn, mx);
      const step = Math.max(3, Math.floor(V.length / 360) * 3);
      for (let i = 0; i < V.length; i += step) {
        const x = V[i], y = V[i + 1], z = V[i + 2];
        pts.push([x, y, z]);
        if (x < xMin) xMin = x;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
    }
    if (pts.length < 30) return;

    const cx = 0;
    const cy = (yMin + yMax) * 0.52;
    const cz = 2.0;
    const rx = clamp(Math.abs(xMin - cx) * 0.96, 11.8, 14.0);
    const ry = clamp((yMax - yMin) * 0.62, 14.0, 17.0);
    const rzBase = clamp(Math.abs(zMin - cz) * 0.94, 6.2, 10.2);

    this.thoraxCenter.set(cx, cy, cz);
    this.thoraxRadii.set(rx, ry, rzBase);

    // Ensure the resting neutral scapula costal points sit cleanly outside phi >= 0.05
    // so there is zero artificial clamping at neutral rest!
    const { inf, root, sup } = this.scapCostalPts;
    let minRestR = Infinity;
    for (const p of [inf, root, sup]) {
      const r = Math.hypot(
        (p.x - cx) / rx,
        (p.y - cy) / ry,
        (p.z - cz) / rzBase
      );
      if (r < minRestR) minRestR = r;
    }
    if (minRestR > 0.4 && minRestR < 1.05) {
      const shrink = minRestR / 1.05;
      this.thoraxRadii.multiplyScalar(shrink);
    }
  }

  _buildMuscleLines(raw, mn, mx) {
    for (const p of this.model.parts) {
      if (p.c !== 'muscle') continue;
      const V = decodePartVerts(p, raw, mn, mx);
      const { si, sw } = decodePartWeights(p, raw);
      this.assignExtraWeights(p, V, si, sw);
      const nv = V.length / 3;
      if (nv < 6) continue;

      const ax = p.ax ? new THREE.Vector3().fromArray(p.ax).normalize() : new THREE.Vector3(0, 1, 0);
      const projs = new Float32Array(nv);
      let pMin = Infinity, pMax = -Infinity;
      for (let i = 0; i < nv; i++) {
        const d = V[i * 3] * ax.x + V[i * 3 + 1] * ax.y + V[i * 3 + 2] * ax.z;
        projs[i] = d;
        if (d < pMin) pMin = d;
        if (d > pMax) pMax = d;
      }
      const band = Math.max(0.15, (pMax - pMin) * 0.14);
      const oP = [0, 0, 0], iP = [0, 0, 0];
      const oW = new Float32Array(BONE_COUNT), iW = new Float32Array(BONE_COUNT);
      let oC = 0, iC = 0;
      for (let i = 0; i < nv; i++) {
        const d = projs[i];
        if (d <= pMin + band) {
          oP[0] += V[i * 3]; oP[1] += V[i * 3 + 1]; oP[2] += V[i * 3 + 2];
          for (let k = 0; k < 4; k++) oW[si[i * 4 + k]] += sw[i * 4 + k] / 255;
          oC++;
        }
        if (d >= pMax - band) {
          iP[0] += V[i * 3]; iP[1] += V[i * 3 + 1]; iP[2] += V[i * 3 + 2];
          for (let k = 0; k < 4; k++) iW[si[i * 4 + k]] += sw[i * 4 + k] / 255;
          iC++;
        }
      }
      if (!oC || !iC) continue;
      const o = [oP[0] / oC, oP[1] / oC, oP[2] / oC];
      const ins = [iP[0] / iC, iP[1] / iC, iP[2] / iC];
      const packTop4 = (arr, count) => {
        const pairs = [];
        for (let g = 0; g < BONE_COUNT; g++) if (arr[g] > 1e-4) pairs.push([g, arr[g] / count]);
        pairs.sort((a, b) => b[1] - a[1]);
        const top = pairs.slice(0, 4);
        let sum = 0;
        for (const pr of top) sum += pr[1];
        const inv = sum > 0 ? 1 / sum : 1;
        const idx = [0, 0, 0, 0], wgt = [0, 0, 0, 0];
        for (let k = 0; k < top.length; k++) { idx[k] = top[k][0]; wgt[k] = top[k][1] * inv; }
        if (!top.length) wgt[0] = 1;
        return { idx, wgt };
      };
      const oB = packTop4(oW, oC);
      const iB = packTop4(iW, iC);
      const restLen = Math.hypot(ins[0] - o[0], ins[1] - o[1], ins[2] - o[2]);
      this.muscleLines.set(p.n.toLowerCase(), {
        o, i: ins,
        oSI: oB.idx, oSW: oB.wgt,
        iSI: iB.idx, iSW: iB.wgt,
        restLen: Math.max(0.5, restLen)
      });
    }
  }

  // Compute live origin-to-insertion fiber strain epsilon = (L - L0) / L0 for Poisson bulge
  // Negative = shortened (bulge outward); positive = lengthened (thin inward).
  computeStrain(mInfo) {
    if (!mInfo) return 0;
    let line = null;
    if (typeof mInfo === 'string') {
      line = this.muscleLines.get(mInfo.toLowerCase());
    } else if (mInfo.o && mInfo.i && mInfo.oSI && mInfo.iSI) {
      line = mInfo;
    } else if (mInfo.p0 && mInfo.p1 && mInfo.si0 && mInfo.si1) {
      const rest = mInfo.restLen || Math.hypot(
        mInfo.p1[0] - mInfo.p0[0], mInfo.p1[1] - mInfo.p0[1], mInfo.p1[2] - mInfo.p0[2]
      );
      line = { o: mInfo.p0, i: mInfo.p1, oSI: mInfo.si0, oSW: mInfo.sw0, iSI: mInfo.si1, iSW: mInfo.sw1, restLen: Math.max(0.5, rest) };
    } else if (mInfo.p0 && mInfo.p1 && mInfo.b0 !== undefined && mInfo.b1 !== undefined) {
      const rest = mInfo.restLen || Math.hypot(
        mInfo.p1[0] - mInfo.p0[0], mInfo.p1[1] - mInfo.p0[1], mInfo.p1[2] - mInfo.p0[2]
      );
      line = { o: mInfo.p0, i: mInfo.p1, oSI: [mInfo.b0, 0, 0, 0], oSW: [1, 0, 0, 0], iSI: [mInfo.b1, 0, 0, 0], iSW: [1, 0, 0, 0], restLen: Math.max(0.5, rest) };
    } else {
      const name = (mInfo.meta && mInfo.meta.n) || mInfo.name || mInfo.n || '';
      line = this.muscleLines.get(name.toLowerCase());
    }
    if (!line || line.restLen <= 0) return 0;
    skinPoint(line.o, line.oSI, line.oSW, this.boneMats, _vA);
    skinPoint(line.i, line.iSI, line.iSW, this.boneMats, _vB);
    const curLen = _vA.distanceTo(_vB);
    return clamp((curLen - line.restLen) / line.restLen, -0.45, 0.45);
  }

  // Ellipsoid signed normalized radial distance: phi = 0 on surface, < 0 inside ribs, > 0 outside
  _thoraxPhi(worldPt) {
    const c = this.thoraxCenter, r = this.thoraxRadii;
    return Math.hypot(
      (worldPt.x - c.x) / r.x,
      (worldPt.y - c.y) / r.y,
      (worldPt.z - c.z) / r.z
    ) - 1;
  }

  // Assign continuous cervical neck weights (5..8) AND exact right rib-1 breathing weights (9)
  assignExtraWeights(part, V, si, sw) {
    const n = part.n.toLowerCase();
    const nv = V.length / 3;
    const isBone = part.c === 'bone' || part.c === 'boneL';
    const isBrain = part.c === 'brain';

    if (isBrain) {
      for (let i = 0; i < nv; i++) {
        si[i * 4] = 8; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0;
        sw[i * 4] = 255; sw[i * 4 + 1] = 0; sw[i * 4 + 2] = 0; sw[i * 4 + 3] = 0;
      }
      return;
    }

    if (isBone) {
      // Left first rib & cartilage stay rigidly on bone 0 (do NOT share right-side bone 9 hinge!)
      if (/left first rib|left first costal cartilage/.test(n)) {
        for (let i = 0; i < nv; i++) {
          si[i * 4] = 0; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0;
          sw[i * 4] = 255; sw[i * 4 + 1] = 0; sw[i * 4 + 2] = 0; sw[i * 4 + 3] = 0;
        }
        return;
      }
      // Right first rib moves rigidly on bone 9 around T1 costovertebral hinge
      if (/right first rib/.test(n)) {
        for (let i = 0; i < nv; i++) {
          si[i * 4] = 9; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0;
          sw[i * 4] = 255; sw[i * 4 + 1] = 0; sw[i * 4 + 2] = 0; sw[i * 4 + 3] = 0;
        }
        return;
      }
      // Right first costal cartilage flexes smoothly into the manubrium (0.12 midline -> 1.0 costochondral)
      if (/right first costal cartilage/.test(n)) {
        for (let i = 0; i < nv; i++) {
          const ax = Math.abs(V[i * 3]);
          const t = clamp((ax - 1.9) / 2.0, 0, 1);
          const w9 = Math.round((0.12 + 0.88 * t) * 255);
          const w0 = 255 - w9;
          si[i * 4] = 9; sw[i * 4] = w9;
          si[i * 4 + 1] = 0; sw[i * 4 + 1] = w0;
          si[i * 4 + 2] = 0; sw[i * 4 + 2] = 0;
          si[i * 4 + 3] = 0; sw[i * 4 + 3] = 0;
        }
        return;
      }
      // Individual skull bones, cervical vertebrae, and intervertebral disks remain rigid
      let g = -1;
      if (/occipital|parietal|temporal|frontal|sphenoid|mandible|maxilla|zygomatic|nasal|hyoid/.test(n)) g = 8;
      else if (/atlas|axis|third cervical/.test(n)) g = 7;
      else if (/fourth cervical|fifth cervical/.test(n)) g = 6;
      else if (/sixth cervical|seventh cervical/.test(n)) g = 5;
      else if (/intervertebral disk of axis|intervertebral disk of third cervical/.test(n)) g = 7;
      else if (/intervertebral disk of fourth cervical|intervertebral disk of fifth cervical/.test(n)) g = 6;
      else if (/intervertebral disk of sixth cervical|intervertebral disk of seventh cervical/.test(n)) g = 5;
      if (g >= 0) {
        for (let i = 0; i < nv; i++) {
          si[i * 4] = g; si[i * 4 + 1] = 0; si[i * 4 + 2] = 0; si[i * 4 + 3] = 0;
          sw[i * 4] = 255; sw[i * 4 + 1] = 0; sw[i * 4 + 2] = 0; sw[i * 4 + 3] = 0;
        }
      }
      return;
    }

    // Scalenes: smooth 2-bone linear interpolation [yMin, 1.0, 3.8, 6.8] -> [9 (or 0 left), 5, 6, 7]
    if (/scalenus/.test(n)) {
      let yMin = Infinity;
      for (let i = 0; i < nv; i++) if (V[i * 3 + 1] < yMin) yMin = V[i * 3 + 1];
      const baseBone = /left/.test(n) ? 0 : 9;
      const scalPivots = [Math.min(yMin, 0.2), 1.0, 3.8, 6.8];
      const scalBones = [baseBone, 5, 6, 7];
      for (let i = 0; i < nv; i++) {
        const y = V[i * 3 + 1];
        const [bA, wA, bB, wB] = interpTwoBone(y, scalPivots, scalBones);
        const W = new Float32Array(BONE_COUNT);
        W[bA] += wA;
        W[bB] += wB;
        writeTop4WeightsU8(si, sw, i, W);
      }
      return;
    }

    // Omohyoid: smooth blend scapula (2) -> clavicle sling (1) + C-spine (6) -> hyoid bone (8)
    // Keeps superior belly attached to Hyoid bone (bone 8) in neck-flexed poses (e.g. desk)
    if (/omohyoid/.test(n)) {
      let yMin = Infinity, yMax = -Infinity;
      for (let i = 0; i < nv; i++) {
        const y = V[i * 3 + 1];
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
      }
      const span = Math.max(1e-4, yMax - yMin);
      const isLeft = /left/.test(n);
      const scapBone = isLeft ? 0 : 2;
      const clavBone = isLeft ? 0 : 1;
      const W = new Float32Array(BONE_COUNT);
      for (let i = 0; i < nv; i++) {
        const t = clamp((V[i * 3 + 1] - yMin) / span, 0, 1);
        W.fill(0);
        const wScap = 1.0 - smoothstep(0.0, 0.42, t);
        const wMid = smoothstep(0.08, 0.42, t) * (1.0 - smoothstep(0.48, 0.86, t));
        const wHyoid = smoothstep(0.45, 0.86, t);
        W[scapBone] += wScap;
        W[clavBone] += wMid * 0.5;
        W[6] += wMid * 0.5;
        W[8] += wHyoid;
        writeTop4WeightsU8(si, sw, i, W);
      }
      return;
    }

    // Skip distal arm structures (except skin envelope)
    const isArm = /humerus|radius|ulna|carpal|hand|finger|thumb|index|middle|ring|little|median|ulnar|radial|brachial|basilic|cephalic/.test(n);
    if (isArm && part.c !== 'skin') return;

    // Soft tissues, skin, muscles, nerves & cord: continuous 2-bone linear interpolation
    // across pivots [0.2, 1.0, 3.8, 6.8, 11.1] -> [0, 5, 6, 7, 8]
    const W = new Float32Array(BONE_COUNT);
    for (let i = 0; i < nv; i++) {
      const x = V[i * 3], y = V[i * 3 + 1];
      if (y <= CERV_PIVOTS[0]) continue;
      if (part.c === 'skin' && Math.abs(x) > 12.5) continue;

      let w0 = 0;
      W.fill(0);
      for (let k = 0; k < 4; k++) {
        const wt = sw[i * 4 + k] / 255;
        if (wt <= 0) continue;
        const g = si[i * 4 + k];
        if (g === 0) w0 += wt;
        else W[g] += wt;
      }
      if (w0 <= 1e-4) continue;

      const [bA, wA, bB, wB] = interpTwoBone(y, CERV_PIVOTS, CERV_BONES);
      W[bA] += w0 * wA;
      W[bB] += w0 * wB;
      writeTop4WeightsU8(si, sw, i, W);
    }
  }

  // Zero-snap live animations: at tSec = 0, animatePose(basePose, animKey, 0) EQUALS basePose cleanly!
  static animatePose(basePose, animKey, tSec) {
    if (!animKey || tSec === 0) return basePose;
    const w = 0.5 - 0.5 * Math.cos(tSec * 2.1); // smooth 0 -> 1 -> 0 starting at 0
    const s = Math.sin(tSec * 2.1);             // smooth 0 -> +1 -> 0 -> -1 -> 0 starting at 0
    if (animKey === 'roos') {
      // EAST test: 90° goalpost arms pulsing gentle depression/retraction & fist bend
      return {
        ...basePose,
        elev: basePose.elev - w * 2.2,
        prot: basePose.prot - w * 3.0,
        elbow: basePose.elbow + w * 8
      };
    }
    if (animKey === 'hawkins') {
      // Hawkins-Kennedy impingement: oscillates humerus deeper into internal rotation
      return {
        ...basePose,
        rot: basePose.rot - w * 20,
        abd: basePose.abd + w * 8
      };
    }
    if (animKey === 'ultt1') {
      // ULTT1 median nerve tension: alternates elbow extension & neck side-bend from basePose
      return {
        ...basePose,
        elbow: basePose.elbow + w * 48,
        neckSide: basePose.neckSide - w * 10
      };
    }
    if (animKey === 'chintuck') {
      // Deep neck flexor chin tuck: glides between tucked basePose and gentle forward head
      return {
        ...basePose,
        neckFlex: basePose.neckFlex + w * 16,
        elev: basePose.elev - w * 2.5,
        prot: basePose.prot + w * 6,
        tilt: basePose.tilt + w * 5
      };
    }
    if (animKey === 'wallslide') {
      // Serratus wall slide: smooth upward scapular glide with overhead arm lift
      return {
        ...basePose,
        abd: basePose.abd + w * 36,
        flex: basePose.flex + w * 16,
        ur: basePose.ur + w * 14,
        tilt: basePose.tilt - w * 3,
        elev: basePose.elev + w * 6,
        rot: basePose.rot + w * 12
      };
    }
    if (animKey === 'nerveglide') {
      // True median/ulnar nerve slider (flossing) starting cleanly at basePose (t=0):
      // neck toward shoulder (-neckSide) <-> elbow straight (-elbow)
      // neck away (+neckSide) <-> elbow bent (+elbow)
      return {
        ...basePose,
        neckSide: basePose.neckSide + s * 9 + w * 4,
        elbow: clamp(basePose.elbow + s * 44, 6, 112)
      };
    }
    return basePose;
  }

  static withRhythm(pose) {
    const abd = Math.max(0, pose.abd);
    const flex = Math.max(0, pose.flex);
    const lift = Math.max(abd, flex * 0.85);
    if (lift < 20) return pose;
    const t = Math.min(1, (lift - 20) / 120);
    return {
      ...pose,
      elev: pose.elev + t * 12,
      ur: pose.ur + t * 32,
      tilt: pose.tilt - t * 6
    };
  }

  applyPose(P, skipMetrics = false, extras = {}) {
    const M = this.boneMats;
    const breathMode = extras.breathMode || 'belly'; // 'belly' | 'chest'
    const breathPhase = extras.breathPhase || 0;
    const breathWave = 0.5 - 0.5 * Math.cos(breathPhase); // smooth 0..1 inhale..exhale

    M[0].identity();

    // Bone 9: Exact Rib 1 T1 costovertebral hinge rotation (no detachment!)
    const ribAngle = (breathMode === 'chest' ? 5.7 : 0.65) * DEG * breathWave;
    _q.setFromAxisAngle(this.R1Axis, ribAngle);
    pivotTransform(this.R1Piv, _q, M[0], M[9]);
    const ribLiftCm = _vA.copy(this.R1AntRest).applyMatrix4(M[9]).y - this.R1AntRest.y;

    // Clavicle (Bone 1): protraction + elevation + posterior axial roll
    const clavRoll = clamp((P.ur - 4) * 0.65 + Math.max(0, P.abd - 45) * 0.18, -8, 30) * DEG;
    const qC = new THREE.Quaternion()
      .setFromAxisAngle(Y_AX, P.prot * DEG)
      .multiply(_q.setFromAxisAngle(Z_AX, -P.elev * DEG))
      .multiply(_q2.setFromAxisAngle(this.clavAx, clavRoll));
    pivotTransform(this.SC, qC, M[0], M[1]);

    // Scapula (Bone 2) with thoracic-ellipsoid glide clamp (zero ribcage penetration!)
    const acWorld = this.AC.clone().applyMatrix4(M[1]);
    let corrIr = 0;
    let corrTilt = 0;
    let minPhi = 1;
    const qS = new THREE.Quaternion();
    const { inf, root, sup } = this.scapCostalPts;

    const buildScapMat = (irDeg, tiltDeg) => {
      const qS_rel = _q3.setFromAxisAngle(Y_AX, irDeg * DEG)
        .multiply(_q.setFromAxisAngle(X_AX, tiltDeg * DEG))
        .multiply(_q2.setFromAxisAngle(Z_AX, -P.ur * DEG));
      qS.copy(qC).multiply(qS_rel);
      _mPost.makeTranslation(-this.AC.x, -this.AC.y, -this.AC.z);
      _mRot.makeRotationFromQuaternion(qS);
      _mPre.makeTranslation(acWorld.x, acWorld.y, acWorld.z);
      M[2].copy(_mPre).multiply(_mRot).multiply(_mPost);
    };

    for (let iter = 0; iter < 8; iter++) {
      buildScapMat(P.ir + corrIr, P.tilt + corrTilt);
      const pInf = this._thoraxPhi(_vA.copy(inf).applyMatrix4(M[2]));
      const pRoot = this._thoraxPhi(_vA.copy(root).applyMatrix4(M[2]));
      const pSup = this._thoraxPhi(_vA.copy(sup).applyMatrix4(M[2]));
      minPhi = Math.min(pInf, pRoot, pSup);
      if (minPhi >= 0.03) break;
      if (pInf < 0.03) corrTilt = clamp(corrTilt + (0.03 - pInf) * 28 + 0.35, 0, 22);
      if (pRoot < 0.03 || pSup < 0.03) {
        const pen = Math.max(0.03 - pRoot, 0.03 - pSup);
        corrIr = clamp(corrIr + pen * 34 + 0.45, 0, 22);
      }
    }
    this._scapCorrIr = corrIr;
    this._scapCorrTilt = corrTilt;
    this._scapMinPhi = minPhi;

    // Humerus (Bone 3): continuous ISB Y-X'-Y'' plane-of-elevation rotation (ZERO jump at abd = 40°!)
    const ghWorld = this.GH.clone().applyMatrix4(M[2]);
    const hx = Math.max(0, P.abd);
    const hz = P.flex;
    const elevRad = Math.hypot(hx, hz) * DEG;
    const planeRad = Math.atan2(hz, hx + 1e-6);
    const qArmBase = new THREE.Quaternion()
      .setFromAxisAngle(Y_AX, planeRad)
      .multiply(_q.setFromAxisAngle(Z_AX, -elevRad))
      .multiply(_q2.setFromAxisAngle(Y_AX, -planeRad - P.rot * DEG));
    _mPost.makeTranslation(-this.GH.x, -this.GH.y, -this.GH.z);
    _mRot.makeRotationFromQuaternion(qArmBase);
    _mPre.makeTranslation(ghWorld.x, ghWorld.y, ghWorld.z);
    M[3].copy(_mPre).multiply(_mRot).multiply(_mPost);

    // Forearm (Bone 4)
    const qEL = new THREE.Quaternion().setFromAxisAngle(this.ELax, -P.elbow * DEG);
    pivotTransform(this.EL, qEL, M[3], M[4]);

    // Articulated cervical spine (Bones 5..8)
    const nf = P.neckFlex * DEG;
    const ns = -P.neckSide * DEG;
    const qN5 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.50).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.30));
    const qN6 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.42).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.32));
    const qN7 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.25).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.24));
    const qN8 = new THREE.Quaternion().setFromAxisAngle(X_AX, -nf * 0.58).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.14));

    pivotTransform(this.N5, qN5, M[0], M[5]);
    pivotTransform(this.N6, qN6, M[5], M[6]);
    pivotTransform(this.N7, qN7, M[6], M[7]);
    pivotTransform(this.N8, qN8, M[7], M[8]);

    for (let i = 0; i < BONE_COUNT; i++) {
      this.boneNormMats[i].getNormalMatrix(M[i]);
    }

    // Live exact 3D bone clearances (using bone 9 hinged rib 1!)
    this._ccRawCm = minDistTransformed(this.ccClavPts, M[1], this.ccRibPts, M[9], this.ccP0, this.ccP1);
    this._saRawCm = minDistTransformed(this.saAcrPts, M[2], this.saTubPts, M[3], this.saP0, this.saP1);

    this.ccCenter.copy(this.ccP0).add(this.ccP1).multiplyScalar(0.5);
    this.saCenter.copy(this.saP0).add(this.saP1).multiplyScalar(0.5);
    this.isCenter.copy(this.isRestCenter).applyMatrix4(M[5]);
    this.pmCenter.copy(this.pmRestCenter).applyMatrix4(M[2]);
    this.ssCenter.copy(this.ssRestCenter).applyMatrix4(M[2]);
    this.cuCenter.copy(this.cuRestCenter).applyMatrix4(M[3]);
    this.ctCenter.copy(this.ctRestCenter).applyMatrix4(M[4]);

    // Live deformed nerve arc lengths: separate Median vs Ulnar tracts (proximal outlet + distal elbow)
    this._medianReg = measureTractRegions(this.medianTract, M);
    this._ulnarReg = measureTractRegions(this.ulnarTract, M);

    const nT = this.nervePts.length;
    let totalLen = 0;
    for (let i = 0; i < nT; i++) {
      skinPoint(this.nervePts[i], this.nerveSI[i], this.nerveSW[i], M, _vB);
      if (i > 0 && this.nervePts[i][1] < 10.0) {
        totalLen += _vB.distanceTo(_vA);
      }
      _vA.copy(_vB);
    }
    this._nerveLenCm = totalLen;
    if (skipMetrics) return null;

    // Pure geometric 7-tunnel clearances (NO double-subtracted ccBonus / ribPenaltyMm!)
    const ccMm = clamp(this._ccRawCm * 10, 1.4, 22);
    const saMm = clamp(this._saRawCm * 10, 1.3, 22);
    const isMm = clamp(
      10.5 - Math.max(0, P.neckFlex) * 0.16 - Math.abs(P.neckSide) * 0.14 - Math.max(0, -P.elev) * 0.18 - ribLiftCm * 3.2,
      2.8, 14.0
    );

    // Separate live deformed nerve stretch from smoothed Median & Ulnar centerlines:
    // Sum proximal (neck/outlet) + distal (elbow) geometric delta (ZERO hardcoded floss cheat, ZERO backwards elbow bonus!)
    const medProxMm = (this._medianReg.proxLen - this.baseline.medianProxCm) * 10;
    const medElbowMm = (this._medianReg.elbowLen - this.baseline.medianElbowCm) * 10;
    const ulnProxMm = (this._ulnarReg.proxLen - this.baseline.ulnarProxCm) * 10;
    const ulnElbowMm = (this._ulnarReg.elbowLen - this.baseline.ulnarElbowCm) * 10;

    // ~55% of raw geometric bed excursion is absorbed by nerve-bed gliding; net tension = remainder + root traction
    const medianRawMm = clamp((medProxMm * 0.45 + medElbowMm * 0.65) + Math.max(0, P.neckSide) * 0.25 + Math.max(0, -P.elev) * 0.22, 0, 28);
    const ulnarRawMm = clamp((ulnProxMm * 0.45 + ulnElbowMm * 0.65) + Math.max(0, P.neckSide) * 0.18 + Math.max(0, -P.elev) * 0.26, 0, 28);
    const medianStretchNorm = clamp(medianRawMm / 18, 0, 1);
    const ulnarStretchNorm = clamp(ulnarRawMm / 18, 0, 1);
    const bioStretchMm = Math.max(medianRawMm, ulnarRawMm);
    const stretchNorm = clamp(bioStretchMm / 18, 0, 1);

    // Tunnel severities — smoothstep gates subacromial impingement cleanly!
    const effIr = P.ir + corrIr;
    const effTilt = P.tilt + corrTilt;
    const saGate = smoothstep(45, 72, Math.max(P.abd, P.flex));
    const ccSev = clamp((6.8 - ccMm) / 4.2, 0, 1);
    const saSev = clamp((7.5 - saMm) / 4.5, 0, 1) * saGate;
    const isSev = clamp((8.2 - isMm) / 4.2, 0, 1);
    const pmSev = clamp(
      (Math.max(0, P.abd - 70) / 55) * 0.65 + (Math.max(0, P.prot - 6) / 14) * 0.55 + (Math.max(0, effTilt - 6) / 14) * 0.50,
      0, 1
    );
    const ssSev = clamp(
      (Math.max(0, P.prot - 5) / 15) * 0.55 + (Math.max(0, -P.elev - 2) / 10) * 0.50 + (Math.max(0, effTilt - 5) / 14) * 0.35,
      0, 1
    );
    const cuSev = clamp((P.elbow - 62) / 52, 0, 1);
    const ctSev = clamp(
      (P.elbow > 75 && P.flex > 25 ? 0.55 : 0) + (P.prot > 10 && P.neckFlex > 14 ? 0.38 : 0) + (extras.animKey === 'roos' ? 0.35 : 0),
      0, 1
    );

    const irr = clamp(Math.max(ccSev, saSev * 0.85, isSev * 0.9, pmSev * 0.75, cuSev * 0.65, stretchNorm * 0.85), 0, 1);

    // Biomechanical loading factors
    const wing = clamp((effTilt + effIr * 0.7) / 22, 0, 1);
    const droop = clamp((-P.elev) / 10, 0, 1);
    const retract = clamp((-P.prot) / 16, 0, 1);
    const protract = clamp(P.prot / 16, 0, 1);
    const fHead = clamp(P.neckFlex / 24, 0, 1);
    const tuck = clamp(-P.neckFlex / 7, 0, 1);
    const sideBend = clamp(P.neckSide / 22, 0, 1);
    const ipsiCrunch = clamp(-P.neckSide / 18, 0, 1);
    const shrugHike = clamp((P.elev - 4) / 10, 0, 1);
    const trueArmElev = Math.hypot(Math.max(0, P.abd), Math.max(0, P.flex) * 0.72);
    const armLoad = clamp(Math.sin(Math.min(90, trueArmElev) * DEG), 0, 1);
    const armTorqueOverload = smoothstep(42, 95, Math.max(P.abd, P.flex));
    const setFlat = clamp(1 - wing * 1.15 - droop * 0.8 - retract * 0.8 - fHead * 0.7 - ipsiCrunch * 0.6 - shrugHike * 0.6, 0, 1);
    const breathLoad = breathMode === 'chest' ? breathWave * 0.36 : 0;

    // Healthy recruitment (0..1): stabilizers (serratus, lowerTrap, deepNeckFlex) read HIGH when working well!
    const muscles = {
      upperTrap:    clamp(0.18 + wing * 0.44 + droop * 0.24 + fHead * 0.38 + armLoad * 0.28 + sideBend * 0.26 + ipsiCrunch * 0.56 + shrugHike * 0.62 + breathLoad * 0.50, 0.10, 1),
      levator:      clamp(0.16 + wing * 0.48 + droop * 0.22 + fHead * 0.42 + sideBend * 0.30 + ipsiCrunch * 0.58 + shrugHike * 0.55, 0.08, 1),
      scalenes:     clamp(0.14 + fHead * 0.50 + droop * 0.20 + sideBend * 0.42 + ipsiCrunch * 0.54 + shrugHike * 0.42 + protract * 0.20 + breathLoad * 1.15, 0.08, 1),
      scm:          clamp(0.15 + fHead * 0.54 + sideBend * 0.20 + ipsiCrunch * 0.38 + breathLoad * 0.75, 0.10, 1),
      midTrap:      clamp(0.24 + retract * 0.62 + setFlat * 0.34 - wing * 0.18, 0.10, 1),
      lowerTrap:    clamp(0.14 + setFlat * 0.58 + retract * 0.32 + armLoad * 0.26 - wing * 0.14, 0.06, 1),
      rhomboids:    clamp(0.20 + retract * 0.68 + droop * 0.18 + setFlat * 0.16, 0.10, 1),
      serratus:     clamp(0.16 + setFlat * 0.60 + armLoad * 0.30 - wing * 0.14 - retract * 0.22, 0.06, 1),
      pecMinor:     clamp(0.14 + protract * 0.52 + wing * 0.36 + fHead * 0.22 - retract * 0.16, 0.08, 1),
      pecMajor:     clamp(0.18 + protract * 0.30 + clamp(P.flex / 85, 0, 1) * 0.30, 0.12, 0.85),
      delt:         clamp(0.16 + armLoad * 0.68, 0.12, 1),
      cuff:         clamp(0.20 + armLoad * 0.54 + saSev * 0.28, 0.14, 1),
      lats:         clamp(0.20 + droop * 0.28 + retract * 0.22, 0.12, 0.80),
      biceps:       clamp(0.18 + clamp(P.elbow / 105, 0, 1) * 0.32 + clamp(P.flex / 90, 0, 1) * 0.24, 0.12, 0.85),
      triceps:      clamp(0.18 + clamp((25 - P.elbow) / 40, 0, 1) * 0.20 + armLoad * 0.18, 0.12, 0.75),
      forearm:      clamp(0.20 + clamp(P.elbow / 110, 0, 1) * 0.26 + protract * 0.12 + (extras.animKey === 'roos' ? 0.34 : 0), 0.14, 0.90),
      subclavius:   clamp(0.14 + droop * 0.58 + retract * 0.42 + ccSev * 0.40, 0.10, 1),
      deepNeckFlex: clamp(0.20 + tuck * 0.64 + setFlat * 0.36 - fHead * 0.32, 0.08, 0.95)
    };

    // Spasm / ischemic overload (0..1): healthy stabilizers in "Blade set flat" stay LOW (0.05–0.15)!
    const muscleOverload = {
      upperTrap:    clamp(0.05 + wing * 0.45 + droop * 0.30 + fHead * 0.40 + sideBend * 0.24 + ipsiCrunch * 0.72 + shrugHike * 0.74 + breathLoad * 0.45, 0.04, 1),
      levator:      clamp(0.05 + wing * 0.48 + droop * 0.26 + fHead * 0.44 + sideBend * 0.26 + ipsiCrunch * 0.75 + shrugHike * 0.62, 0.04, 1),
      scalenes:     clamp(0.05 + fHead * 0.48 + droop * 0.24 + sideBend * 0.40 + ipsiCrunch * 0.68 + shrugHike * 0.46 + breathLoad * 1.10, 0.04, 1),
      scm:          clamp(0.05 + fHead * 0.50 + sideBend * 0.16 + ipsiCrunch * 0.44 + breathLoad * 0.70, 0.04, 1),
      midTrap:      clamp(0.05 + retract * 0.68 + wing * 0.10, 0.04, 1),
      lowerTrap:    clamp(0.05 + retract * 0.36 + droop * 0.18 + shrugHike * 0.12 - setFlat * 0.02, 0.04, 0.85),
      rhomboids:    clamp(0.06 + retract * 0.76 + droop * 0.24 + shrugHike * 0.14, 0.04, 1),
      serratus:     clamp(0.05 + wing * 0.22 + retract * 0.14 - setFlat * 0.01, 0.04, 0.75),
      pecMinor:     clamp(0.06 + protract * 0.56 + wing * 0.42 + fHead * 0.24, 0.04, 1),
      pecMajor:     clamp(0.05 + protract * 0.28 + Math.max(0, P.flex - 60) / 80 * 0.22, 0.04, 0.75),
      delt:         clamp(0.04 + armTorqueOverload * 0.68 + (extras.animKey === 'roos' ? 0.26 : 0), 0.04, 1),
      cuff:         clamp(0.05 + armTorqueOverload * 0.42 + saSev * 0.65, 0.04, 1),
      lats:         clamp(0.05 + droop * 0.30 + retract * 0.26, 0.04, 0.70),
      biceps:       clamp(0.05 + clamp((P.elbow - 85) / 45, 0, 1) * 0.28 + armTorqueOverload * 0.20, 0.04, 0.75),
      triceps:      clamp(0.05 + clamp((8 - P.elbow) / 20, 0, 1) * 0.16 + armTorqueOverload * 0.14, 0.04, 0.65),
      forearm:      clamp(0.05 + clamp((P.elbow - 85) / 45, 0, 1) * 0.28 + (extras.animKey === 'roos' ? 0.42 : 0), 0.04, 0.90),
      subclavius:   clamp(0.05 + droop * 0.62 + retract * 0.52 + ccSev * 0.55, 0.04, 1),
      deepNeckFlex: clamp(0.04 + fHead * 0.18 - tuck * 0.03, 0.03, 0.40)
    };

    const neckEffort = (muscles.upperTrap + muscles.levator + muscles.scalenes) / 3;

    const sites = [];
    if (ccSev > 0.28) sites.push({ id: 'cc', label: 'Costoclavicular pinch', sev: ccSev });
    if (saSev > 0.28) sites.push({ id: 'sa', label: 'Subacromial impingement', sev: saSev });
    if (isSev > 0.28) sites.push({ id: 'is', label: 'Interscalene narrowing', sev: isSev });
    if (pmSev > 0.32) sites.push({ id: 'pm', label: 'Pec minor squeeze', sev: pmSev });
    if (ssSev > 0.32) sites.push({ id: 'ss', label: 'Suprascapular notch', sev: ssSev });
    if (cuSev > 0.32) sites.push({ id: 'cu', label: 'Cubital tunnel (elbow)', sev: cuSev });
    if (ctSev > 0.32) sites.push({ id: 'ct', label: 'Carpal tunnel (wrist)', sev: ctSev });
    if (stretchNorm > 0.35) sites.push({ id: 'tr', label: 'Brachial plexus stretch', sev: stretchNorm });
    sites.sort((a, b) => b.sev - a.sev);

    const tunnelCount = [ccSev, isSev, pmSev, ssSev, cuSev, ctSev].filter(v => v > 0.32).length;

    return {
      ccMm, saMm, isMm,
      stretchMm: bioStretchMm,
      medianStretchMm: medianRawMm,
      ulnarStretchMm: ulnarRawMm,
      medianStretchNorm,
      ulnarStretchNorm,
      neckEffort,
      ribLiftCm,
      ccSev, saSev, isSev, pmSev, ssSev, cuSev, ctSev,
      stretchNorm, irr,
      muscles,
      muscleOverload,
      sites,
      doubleCrush: tunnelCount >= 2,
      tunnelCount,
      ccCenter: this.ccCenter, saCenter: this.saCenter, isCenter: this.isCenter,
      pmCenter: this.pmCenter, ssCenter: this.ssCenter, cuCenter: this.cuCenter, ctCenter: this.ctCenter,
      ccLine: [this.ccP0, this.ccP1], saLine: [this.saP0, this.saP1]
    };
  }
}

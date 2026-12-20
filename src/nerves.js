// nerves.js: Dynamic Bishop-frame nerve tubes with C2 coupled trunk-cord junctions,
// Dual Quaternion Skinning (DQS), clavicle-weight stripping, branch pinning,
// seam-inclusive CC corridor deflection, gentle pinch indentation & rounded terminal tips.
import * as THREE from 'three';
import { BONE_COUNT } from './shaders.js';

const _qTmp = new THREE.Quaternion();
const _v0 = new THREE.Vector3();
const _t0 = new THREE.Vector3();
const _n0 = new THREE.Vector3();
const _pDir = new THREE.Vector3();

function matToDQ(m, qr, qd) {
  qr.setFromRotationMatrix(m).normalize();
  const e = m.elements;
  const tx = e[12], ty = e[13], tz = e[14];
  qd.set(
    0.5 * ( tx * qr.w + ty * qr.z - tz * qr.y),
    0.5 * (-tx * qr.z + ty * qr.w + tz * qr.x),
    0.5 * ( tx * qr.y - ty * qr.x + tz * qr.w),
    0.5 * (-tx * qr.x - ty * qr.y - tz * qr.z)
  );
}

function dqsTransform(p, W, dqr, dqd, out) {
  let rx = 0, ry = 0, rz = 0, rw = 0;
  let dx = 0, dy = 0, dz = 0, dw = 0;
  let refX = 0, refY = 0, refZ = 0, refW = 0, hasRef = false;
  for (let b = 0; b < BONE_COUNT; b++) {
    const w = W[b];
    if (w < 1e-4) continue;
    const qr = dqr[b], qd = dqd[b];
    let s = w;
    if (!hasRef) { refX = qr.x; refY = qr.y; refZ = qr.z; refW = qr.w; hasRef = true; }
    else if (refX * qr.x + refY * qr.y + refZ * qr.z + refW * qr.w < 0) s = -w;
    rx += qr.x * s; ry += qr.y * s; rz += qr.z * s; rw += qr.w * s;
    dx += qd.x * s; dy += qd.y * s; dz += qd.z * s; dw += qd.w * s;
  }
  const len = Math.hypot(rx, ry, rz, rw) || 1;
  const inv = 1 / len;
  rx *= inv; ry *= inv; rz *= inv; rw *= inv;
  dx *= inv; dy *= inv; dz *= inv; dw *= inv;
  const tx = 2 * (-dw * rx + dx * rw - dy * rz + dz * ry);
  const ty = 2 * (-dw * ry + dx * rz + dy * rw - dz * rx);
  const tz = 2 * (-dw * rz - dx * ry + dy * rx + dz * rw);
  const ix =  rw * p[0] + ry * p[2] - rz * p[1];
  const iy =  rw * p[1] + rz * p[0] - rx * p[2];
  const iz =  rw * p[2] + rx * p[1] - ry * p[0];
  const iw = -rx * p[0] - ry * p[1] - rz * p[2];
  return out.set(
    ix * rw + iw * -rx + iy * -rz - iz * -ry + tx,
    iy * rw + iw * -ry + iz * -rx - ix * -rz + ty,
    iz * rw + iw * -rz + ix * -ry - iy * -rx + tz
  );
}

export function isDynamicNervePart(part) {
  const n = part.n.toLowerCase();
  const nv = part.v[1];
  if (nv < 32 || (nv - 2) % 10 !== 0) return false;
  if (part.c === 'nerve') return true;
  if (part.c === 'cord' && /root/.test(n) && !/ganglion/.test(n)) return true;
  return false;
}

export class DynamicNerveSystem {
  constructor() {
    this.tubes = [];
    this.junctions = [];
    this.branchPins = [];
    this._finalized = false;
    this.dqr = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());
    this.dqd = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());
    this.SIDES = 16; // Ultra-silky 16-sided tubes for 4K->1080 supersampling!
  }

  addNervePart(part, pos, siRaw, swRaw, mat) {
    const n = part.n.toLowerCase();
    const nv = pos.length / 3;
    const nRings = (nv - 2) / 10;
    const isPlexus = /trunk|cord|root|lateral root|medial root|suprascapular|long thoracic|dorsal scapular|pectoral|subscapular|subclavius|phrenic/.test(n);

    const restC = [];
    const restR = new Float32Array(nRings);
    const weights = [];
    for (let r = 0; r < nRings; r++) {
      let cx = 0, cy = 0, cz = 0;
      const wAvg = new Float32Array(BONE_COUNT);
      for (let k = 0; k < 10; k++) {
        const vi = r * 10 + k;
        cx += pos[vi * 3]; cy += pos[vi * 3 + 1]; cz += pos[vi * 3 + 2];
        for (let s = 0; s < 4; s++) {
          const b = siRaw[vi * 4 + s];
          const w = swRaw[vi * 4 + s];
          if (b < BONE_COUNT && w > 0) wAvg[b] += w;
        }
      }
      cx /= 10; cy /= 10; cz /= 10;
      restC.push([cx, cy, cz]);
      let rad = 0;
      for (let k = 0; k < 10; k++) {
        const vi = r * 10 + k;
        rad += Math.hypot(pos[vi * 3] - cx, pos[vi * 3 + 1] - cy, pos[vi * 3 + 2] - cz);
      }
      restR[r] = Math.max(0.06, rad / 10);

      // Strip Bone 1 (clavicle) weight — nerves run UNDER the collarbone, never fused to it!
      if (isPlexus || /median|ulnar|radial|axillary|musculocutaneous/.test(n)) {
        const w1 = wAvg[1];
        if (w1 > 0) {
          wAvg[1] = 0;
          wAvg[0] += w1 * 0.72;
          wAvg[2] += w1 * 0.28;
        }
      }
      let wSum = 0;
      for (let b = 0; b < BONE_COUNT; b++) wSum += wAvg[b];
      if (wSum > 0) for (let b = 0; b < BONE_COUNT; b++) wAvg[b] /= wSum;
      else wAvg[0] = 1;

      if (wAvg[0] > 0.01 && cy > 0.2) {
        const w0 = wAvg[0];
        wAvg[0] = 0;
        const pivots = [0.2, 1.0, 3.8, 6.8, 11.1];
        const groups = [0, 5, 6, 7, 8];
        if (cy >= pivots[4]) wAvg[8] += w0;
        else {
          for (let j = 0; j < 4; j++) {
            if (cy >= pivots[j] && cy < pivots[j + 1]) {
              const f = (cy - pivots[j]) / (pivots[j + 1] - pivots[j]);
              wAvg[groups[j]] += w0 * (1 - f);
              wAvg[groups[j + 1]] += w0 * f;
              break;
            }
          }
        }
      }
      weights.push(wAvg);
    }

    // Smooth 1D weights along centerline
    const Wtmp = weights.map(w => new Float32Array(w));
    for (let it = 0; it < 8; it++) {
      for (let r = 1; r < nRings - 1; r++) {
        for (let b = 0; b < BONE_COUNT; b++) {
          Wtmp[r][b] = weights[r - 1][b] * 0.25 + weights[r][b] * 0.5 + weights[r + 1][b] * 0.25;
        }
      }
      for (let r = 1; r < nRings - 1; r++) weights[r].set(Wtmp[r]);
    }

    const segLen = new Float32Array(nRings);
    let totalRestLen = 0;
    for (let r = 1; r < nRings; r++) {
      const d = Math.hypot(restC[r][0] - restC[r - 1][0], restC[r][1] - restC[r - 1][1], restC[r][2] - restC[r - 1][2]);
      segLen[r] = d; totalRestLen += d;
    }

    const M = this.SIDES;
    const outNV = nRings * M + 2;
    const positions = new Float32Array(outNV * 3);
    const normals = new Float32Array(outNV * 3);
    const uvs = new Float32Array(outNV * 2);
    const idx = [];
    for (let r = 0; r < nRings - 1; r++) {
      const r0 = r * M, r1 = (r + 1) * M;
      for (let j = 0; j < M; j++) {
        const jn = (j + 1) % M;
        idx.push(r0 + j, r0 + jn, r1 + j, r0 + jn, r1 + jn, r1 + j);
      }
    }
    const c0i = nRings * M, c1i = c0i + 1, last = (nRings - 1) * M;
    for (let j = 0; j < M; j++) {
      const jn = (j + 1) % M;
      idx.push(c0i, jn, j);
      idx.push(c1i, last + j, last + jn);
    }

    let arc = 0;
    for (let r = 0; r < nRings; r++) {
      if (r > 0) arc += segLen[r];
      const vCoord = arc * 0.45;
      for (let j = 0; j < M; j++) {
        const vi = r * M + j;
        uvs[vi * 2] = j / M;
        uvs[vi * 2 + 1] = vCoord;
      }
    }
    uvs[c0i * 2] = 0.5; uvs[c0i * 2 + 1] = 0;
    uvs[c1i * 2] = 0.5; uvs[c1i * 2 + 1] = arc * 0.45;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.setIndex(idx);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;

    let mcx = 0, mcy = 0, mcz = 0;
    for (let r = 0; r < nRings; r++) { mcx += restC[r][0]; mcy += restC[r][1]; mcz += restC[r][2]; }
    const entry = {
      name: part.n, lower: n, mesh, geom, nRings, restC, restR, weights, segLen, totalRestLen,
      curC: Array.from({ length: nRings }, () => new THREE.Vector3()),
      smoothC: Array.from({ length: nRings }, () => new THREE.Vector3()),
      tangents: Array.from({ length: nRings }, () => new THREE.Vector3()),
      uVecs: Array.from({ length: nRings }, () => new THREE.Vector3()),
      vVecs: Array.from({ length: nRings }, () => new THREE.Vector3()),
      positions, normals,
      center: new THREE.Vector3(mcx / nRings, mcy / nRings, mcz / nRings),
      liveLen: totalRestLen,
      skipStartCap: false, skipEndCap: false, taperEnd: false,
      isCordChild: false
    };
    this.tubes.push(entry);
    return { mesh, geom, center: entry.center, entry };
  }

  // Round the 110.4° CC trunk-to-cord hairpin into ONE sweeping C2 curve, pin branches & taper tips!
  finalizeTopology() {
    this._finalized = true;
    const byName = new Map(this.tubes.map(t => [t.lower, t]));
    const pairs = [
      ['upper trunk',  'lateral cord'],
      ['middle trunk', 'posterior cord'],
      ['lower trunk',  'medial cord']
    ];

    for (const [tName, cName] of pairs) {
      const tr = byName.get(tName), cd = byName.get(cName);
      if (!tr || !cd) continue;
      tr.skipEndCap = true;
      cd.skipStartCap = true;
      cd.isCordChild = true;
      this.junctions.push({ trunk: tr, cord: cd });

      const nT = tr.nRings, nC = cd.nRings;
      const total = nT + nC - 1;
      const seam = [
        0.5 * (tr.restC[nT - 1][0] + cd.restC[0][0]),
        0.5 * (tr.restC[nT - 1][1] + cd.restC[0][1]),
        0.5 * (tr.restC[nT - 1][2] + cd.restC[0][2])
      ];
      const C = [], R = new Float32Array(total), W = [];
      for (let i = 0; i < nT - 1; i++) { C.push([...tr.restC[i]]); R[i] = tr.restR[i]; W.push(new Float32Array(tr.weights[i])); }
      C.push(seam);
      R[nT - 1] = 0.5 * (tr.restR[nT - 1] + cd.restR[0]);
      const wSeam = new Float32Array(BONE_COUNT);
      for (let b = 0; b < BONE_COUNT; b++) wSeam[b] = 0.5 * (tr.weights[nT - 1][b] + cd.weights[0][b]);
      W.push(wSeam);
      for (let i = 1; i < nC; i++) { C.push([...cd.restC[i]]); R[nT - 1 + i] = cd.restR[i]; W.push(new Float32Array(cd.weights[i])); }

      // 20 coupled Laplacian passes across the CC bend window -> sweeping R >= 1.5 cm anatomical curve!
      const i0 = Math.max(2, nT - 9), i1 = Math.min(total - 3, nT + 8);
      const Ctmp = C.map(p => [...p]);
      const Wtmp = W.map(w => new Float32Array(w));
      const Rtmp = new Float32Array(R);
      for (let it = 0; it < 20; it++) {
        for (let i = i0; i <= i1; i++) {
          for (let k = 0; k < 3; k++) Ctmp[i][k] = C[i - 1][k] * 0.28 + C[i][k] * 0.44 + C[i + 1][k] * 0.28;
          Rtmp[i] = R[i - 1] * 0.25 + R[i] * 0.50 + R[i + 1] * 0.25;
          for (let b = 0; b < BONE_COUNT; b++) Wtmp[i][b] = W[i - 1][b] * 0.25 + W[i][b] * 0.50 + W[i + 1][b] * 0.25;
        }
        for (let i = i0; i <= i1; i++) { C[i] = [...Ctmp[i]]; R[i] = Rtmp[i]; W[i].set(Wtmp[i]); }
      }

      for (let i = 0; i < nT; i++) { tr.restC[i] = [...C[i]]; tr.restR[i] = R[i]; tr.weights[i].set(W[i]); }
      for (let i = 0; i < nC; i++) { cd.restC[i] = [...C[nT - 1 + i]]; cd.restR[i] = R[nT - 1 + i]; cd.weights[i].set(W[nT - 1 + i]); }

      for (const tb of [tr, cd]) {
        let len = 0;
        for (let r = 1; r < tb.nRings; r++) {
          tb.segLen[r] = Math.hypot(tb.restC[r][0]-tb.restC[r-1][0], tb.restC[r][1]-tb.restC[r-1][1], tb.restC[r][2]-tb.restC[r-1][2]);
          len += tb.segLen[r];
        }
        tb.totalRestLen = len;
      }
    }

    // Pin proximal origins of secondary plexus branches directly onto parent cord/trunk centerlines!
    const branchMap = [
      ['lateral pectoral nerve', 'lateral cord'],
      ['medial pectoral nerve', 'medial cord'],
      ['upper subscapular nerve', 'posterior cord'],
      ['lower subscapular nerve', 'posterior cord'],
      ['lateral root of median nerve', 'lateral cord'],
      ['medial root of median nerve', 'medial cord'],
      ['musculocutaneous nerve', 'lateral cord'],
      ['ulnar nerve', 'medial cord'],
      ['radial nerve', 'posterior cord'],
      ['axillary nerve', 'posterior cord'],
      ['thoracodorsal nerve', 'posterior cord'],
      ['suprascapular nerve', 'upper trunk'],
      ['nerve to subclavius', 'upper trunk']
    ];
    for (const [chName, paName] of branchMap) {
      const ch = byName.get(chName), pa = byName.get(paName);
      if (!ch || !pa) continue;
      let bestR = 0, bestD = Infinity;
      const p0 = ch.restC[0];
      for (let r = 0; r < pa.nRings; r++) {
        const d = Math.hypot(pa.restC[r][0]-p0[0], pa.restC[r][1]-p0[1], pa.restC[r][2]-p0[2]);
        if (d < bestD) { bestD = d; bestR = r; }
      }
      if (bestD < 1.8) this.branchPins.push({ child: ch, parent: pa, parentRing: bestR });
    }

    for (const tb of this.tubes) {
      tb.taperEnd = /phrenic|long thoracic|dorsal scapular|thoracodorsal|pectoral|subscapular|subclavius|cutaneous|digital|superficial branch|deep branch|axillary|suprascapular|spinal accessory/.test(tb.lower);
      if (tb.skipStartCap || tb.skipEndCap) {
        const M = this.SIDES;
        const arr = tb.geom.index.array;
        const bodyEnd = (tb.nRings - 1) * M * 6;
        const capEnd0 = bodyEnd + M * 3;
        const newIdx = Array.from(arr.slice(0, bodyEnd));
        if (!tb.skipStartCap) for (let i = bodyEnd; i < capEnd0; i++) newIdx.push(arr[i]);
        if (!tb.skipEndCap) for (let i = capEnd0; i < arr.length; i++) newIdx.push(arr[i]);
        tb.geom.setIndex(newIdx);
      }
    }
  }

  update(boneMats, metrics) {
    if (!this._finalized) this.finalizeTopology();
    for (let b = 0; b < BONE_COUNT; b++) matToDQ(boneMats[b], this.dqr[b], this.dqd[b]);

    // PASS A: DQS centerlines + seam-inclusive CC deflection + coupled smoothing + branch pinning
    for (const tb of this.tubes) {
      const { nRings, restC, weights, curC, smoothC } = tb;
      for (let r = 0; r < nRings; r++) dqsTransform(restC[r], weights[r], this.dqr, this.dqd, curC[r]);
      for (let pass = 0; pass < 2; pass++) {
        smoothC[0].copy(curC[0]); smoothC[nRings - 1].copy(curC[nRings - 1]);
        for (let r = 1; r < nRings - 1; r++) {
          smoothC[r].set(
            curC[r - 1].x * 0.22 + curC[r].x * 0.56 + curC[r + 1].x * 0.22,
            curC[r - 1].y * 0.22 + curC[r].y * 0.56 + curC[r + 1].y * 0.22,
            curC[r - 1].z * 0.22 + curC[r].z * 0.56 + curC[r + 1].z * 0.22
          );
        }
        for (let r = 0; r < nRings; r++) curC[r].copy(smoothC[r]);
      }

      // Seam-inclusive CC corridor deflection (keeps junction ring moving WITH neighbors!)
      if (metrics && metrics.ccLine && metrics.ccSev > 0.15 && /trunk|cord/.test(tb.lower)) {
        const pClav = metrics.ccLine[0], pRib = metrics.ccLine[1], ccMid = metrics.ccCenter;
        _pDir.copy(pClav).sub(pRib);
        const gapLen = _pDir.length();
        if (gapLen > 0.05) {
          _pDir.divideScalar(gapLen);
          const rStart = tb.skipStartCap ? 0 : 1;
          const rEnd = tb.skipEndCap ? nRings : nRings - 1;
          for (let r = rStart; r < rEnd; r++) {
            const dMid = curC[r].distanceTo(ccMid);
            if (dMid < 2.6) {
              const f = 1 - dMid / 2.6;
              const proj = _v0.copy(curC[r]).sub(pRib).dot(_pDir);
              const maxProj = gapLen * 0.72;
              if (proj > maxProj) curC[r].addScaledVector(_pDir, -Math.min(0.24, (proj - maxProj) * f * 0.5));
              if (proj < 0.10) curC[r].addScaledVector(_pDir, Math.min(0.24, (0.10 - proj) * f * 0.5));
            }
          }
        }
      }
    }

    // Coupled smoothing across every trunk-cord junction!
    for (const { trunk, cord } of this.junctions) {
      const lastT = trunk.nRings - 1;
      const mid = _v0.copy(trunk.curC[lastT]).add(cord.curC[0]).multiplyScalar(0.5);
      trunk.curC[lastT].copy(mid);
      cord.curC[0].copy(mid);
      for (let pass = 0; pass < 6; pass++) {
        const a = trunk.curC[lastT - 1], m = trunk.curC[lastT], b = cord.curC[1];
        mid.set(a.x * 0.25 + m.x * 0.5 + b.x * 0.25, a.y * 0.25 + m.y * 0.5 + b.y * 0.25, a.z * 0.25 + m.z * 0.5 + b.z * 0.25);
        trunk.curC[lastT].copy(mid); cord.curC[0].copy(mid);
        for (let r = Math.max(1, lastT - 6); r < lastT; r++) {
          trunk.smoothC[r].set(
            trunk.curC[r - 1].x * 0.24 + trunk.curC[r].x * 0.52 + trunk.curC[r + 1].x * 0.24,
            trunk.curC[r - 1].y * 0.24 + trunk.curC[r].y * 0.52 + trunk.curC[r + 1].y * 0.24,
            trunk.curC[r - 1].z * 0.24 + trunk.curC[r].z * 0.52 + trunk.curC[r + 1].z * 0.24
          );
        }
        for (let r = Math.max(1, lastT - 6); r < lastT; r++) trunk.curC[r].copy(trunk.smoothC[r]);
        for (let r = 1; r < Math.min(cord.nRings - 1, 7); r++) {
          cord.smoothC[r].set(
            cord.curC[r - 1].x * 0.24 + cord.curC[r].x * 0.52 + cord.curC[r + 1].x * 0.24,
            cord.curC[r - 1].y * 0.24 + cord.curC[r].y * 0.52 + cord.curC[r + 1].y * 0.24,
            cord.curC[r - 1].z * 0.24 + cord.curC[r].z * 0.52 + cord.curC[r + 1].z * 0.24
          );
        }
        for (let r = 1; r < Math.min(cord.nRings - 1, 7); r++) cord.curC[r].copy(cord.smoothC[r]);
      }
    }

    // Weld secondary branch roots cleanly inside parent cords!
    for (const { child, parent, parentRing } of this.branchPins) {
      const target = parent.curC[Math.min(parent.nRings - 1, parentRing)];
      const dx = target.x - child.curC[0].x;
      const dy = target.y - child.curC[0].y;
      const dz = target.z - child.curC[0].z;
      const fall = [1.0, 0.72, 0.40, 0.14];
      for (let k = 0; k < Math.min(4, child.nRings); k++) {
        child.curC[k].x += dx * fall[k];
        child.curC[k].y += dy * fall[k];
        child.curC[k].z += dz * fall[k];
      }
    }

    // PASS B: Compute tangents & continuous Bishop frames (trunks first, then cords inherit seam frame!)
    for (const tb of this.tubes) {
      const { nRings, curC, tangents } = tb;
      for (let r = 0; r < nRings; r++) {
        if (r === 0) tangents[r].copy(curC[1]).sub(curC[0]).normalize();
        else if (r === nRings - 1) tangents[r].copy(curC[r]).sub(curC[r - 1]).normalize();
        else tangents[r].copy(curC[r + 1]).sub(curC[r - 1]).normalize();
        if (tangents[r].lengthSq() < 1e-6) tangents[r].set(0, -1, 0);
      }
    }
    for (const { trunk, cord } of this.junctions) {
      const lastT = trunk.nRings - 1;
      const sharedT = _v0.copy(cord.curC[1]).sub(trunk.curC[lastT - 1]).normalize();
      trunk.tangents[lastT].copy(sharedT);
      cord.tangents[0].copy(sharedT);
    }

    const sweepFrame = (tb, inheritU = null, inheritV = null) => {
      const { nRings, tangents, uVecs, vVecs } = tb;
      if (inheritU && inheritV) {
        uVecs[0].copy(inheritU).addScaledVector(tangents[0], -inheritU.dot(tangents[0])).normalize();
        vVecs[0].crossVectors(tangents[0], uVecs[0]).normalize();
      } else {
        _t0.copy(tangents[0]);
        if (Math.abs(_t0.z) < 0.9) _n0.set(0, 0, 1); else _n0.set(1, 0, 0);
        uVecs[0].crossVectors(_t0, _n0).normalize();
        vVecs[0].crossVectors(_t0, uVecs[0]).normalize();
      }
      for (let r = 1; r < nRings; r++) {
        _qTmp.setFromUnitVectors(tangents[r - 1], tangents[r]);
        uVecs[r].copy(uVecs[r - 1]).applyQuaternion(_qTmp);
        uVecs[r].addScaledVector(tangents[r], -uVecs[r].dot(tangents[r])).normalize();
        vVecs[r].crossVectors(tangents[r], uVecs[r]).normalize();
      }
    };
    const cordParent = new Map(this.junctions.map(j => [j.cord, j.trunk]));
    for (const tb of this.tubes) if (!tb.isCordChild) sweepFrame(tb);
    for (const tb of this.tubes) {
      if (!tb.isCordChild) continue;
      const pa = cordParent.get(tb);
      if (pa) sweepFrame(tb, pa.uVecs[pa.nRings - 1], pa.vVecs[pa.nRings - 1]);
      else sweepFrame(tb);
    }

    // PASS C: Sweep 16-sided smooth geometry with gentle anatomical pinch & rounded terminal domes!
    const tunnels = [];
    if (metrics) {
      const ccDir = metrics.ccLine ? _pDir.copy(metrics.ccLine[0]).sub(metrics.ccLine[1]).normalize().clone() : new THREE.Vector3(0, 1, 0);
      const saDir = metrics.saLine ? _pDir.copy(metrics.saLine[0]).sub(metrics.saLine[1]).normalize().clone() : new THREE.Vector3(0, 1, 0);
      tunnels.push(
        { pos: metrics.ccCenter, sev: metrics.ccSev, r: 2.35, dir: ccDir },
        { pos: metrics.isCenter, sev: metrics.isSev, r: 2.1,  dir: new THREE.Vector3(0, 0, 1) },
        { pos: metrics.saCenter, sev: metrics.saSev, r: 2.2,  dir: saDir },
        { pos: metrics.pmCenter, sev: metrics.pmSev, r: 2.2,  dir: new THREE.Vector3(0.2, 0.25, 0.94) },
        { pos: metrics.ssCenter, sev: metrics.ssSev, r: 1.6,  dir: new THREE.Vector3(0, 1, 0.1) },
        { pos: metrics.cuCenter, sev: metrics.cuSev, r: 1.9,  dir: new THREE.Vector3(0.8, 0, -0.58) },
        { pos: metrics.ctCenter, sev: metrics.ctSev, r: 1.7,  dir: new THREE.Vector3(0, -0.35, 0.93) }
      );
    }
    const M = this.SIDES;
    const cosT = new Float32Array(M), sinT = new Float32Array(M);
    for (let j = 0; j < M; j++) { const a = (j / M) * Math.PI * 2; cosT[j] = Math.cos(a); sinT[j] = Math.sin(a); }

    for (const tb of this.tubes) {
      const { nRings, restR, curC, tangents, uVecs, vVecs, positions, normals } = tb;
      let liveLen = 0;
      for (let r = 1; r < nRings; r++) liveLen += curC[r].distanceTo(curC[r - 1]);
      tb.liveLen = liveLen;
      const poissonScale = 1 / Math.sqrt(Math.max(0.88, liveLen / Math.max(0.1, tb.totalRestLen)));
      const isMainCord = /trunk|cord|median|ulnar|radial|suprascapular|root/.test(tb.lower);
      let lastBaseR = 0.1;

      for (let r = 0; r < nRings; r++) {
        const c = curC[r];
        let baseR = restR[r] * poissonScale;
        if (tb.taperEnd && r >= nRings - 5) {
          const f = (nRings - 1 - r) / 5;
          baseR *= 0.28 + 0.72 * Math.sqrt(Math.max(0, f));
        }
        let pAmt = 0, edema = 0, sqDir = null;
        if (isMainCord) {
          for (let ti = 0; ti < tunnels.length; ti++) {
            const tn = tunnels[ti];
            if (tn.sev < 0.08) continue;
            const d = c.distanceTo(tn.pos);
            const g = Math.exp(-(d * d) / (tn.r * tn.r * 0.78)) * tn.sev;
            if (g > pAmt) { pAmt = g; sqDir = tn.dir; }
            if (tn.sev > 0.48 && d > 1.2 && d < 3.2) {
              const eRing = Math.exp(-Math.pow((d - 2.1) / 0.75, 2)) * (tn.sev - 0.40) * 0.10;
              if (eRing > edema) edema = eRing;
            }
          }
        }
        baseR *= (1 + edema);
        lastBaseR = baseR;
        let sPar = 1.0, sPerp = 1.0, phi = 0;
        const U = uVecs[r], V = vVecs[r];
        if (pAmt > 0.04 && sqDir) {
          const k = Math.min(1, pAmt);
          sPar = 1.0 - 0.24 * k; // sculptural anatomical dent, zero flat-ribbon clash!
          sPerp = 1.0 + 0.08 * k;
          phi = Math.atan2(sqDir.dot(V), sqDir.dot(U));
        }
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const axUx = U.x * cp + V.x * sp, axUy = U.y * cp + V.y * sp, axUz = U.z * cp + V.z * sp;
        const axVx = -U.x * sp + V.x * cp, axVy = -U.y * sp + V.y * cp, axVz = -U.z * sp + V.z * cp;
        const rPar = Math.max(0.045, baseR * sPar);
        const rPerp = Math.max(0.045, baseR * sPerp);

        for (let j = 0; j < M; j++) {
          const ct = cosT[j], st = sinT[j];
          const px = axUx * ct * rPar + axVx * st * rPerp;
          const py = axUy * ct * rPar + axVy * st * rPerp;
          const pz = axUz * ct * rPar + axVz * st * rPerp;
          const vi = (r * M + j) * 3;
          positions[vi] = c.x + px; positions[vi + 1] = c.y + py; positions[vi + 2] = c.z + pz;
          const nx = axUx * (ct / rPar) + axVx * (st / rPerp);
          const ny = axUy * (ct / rPar) + axVy * (st / rPerp);
          const nz = axUz * (ct / rPar) + axVz * (st / rPerp);
          const nl = Math.hypot(nx, ny, nz) || 1;
          normals[vi] = nx / nl; normals[vi + 1] = ny / nl; normals[vi + 2] = nz / nl;
        }
      }

      const c0 = curC[0], c1 = curC[nRings - 1];
      const ci0 = (nRings * M) * 3, ci1 = (nRings * M + 1) * 3;
      positions[ci0] = c0.x; positions[ci0 + 1] = c0.y; positions[ci0 + 2] = c0.z;
      normals[ci0] = -tangents[0].x; normals[ci0 + 1] = -tangents[0].y; normals[ci0 + 2] = -tangents[0].z;
      const dome = tb.taperEnd ? lastBaseR * 0.65 : 0;
      positions[ci1] = c1.x + tangents[nRings - 1].x * dome;
      positions[ci1 + 1] = c1.y + tangents[nRings - 1].y * dome;
      positions[ci1 + 2] = c1.z + tangents[nRings - 1].z * dome;
      normals[ci1] = tangents[nRings - 1].x; normals[ci1 + 1] = tangents[nRings - 1].y; normals[ci1 + 2] = tangents[nRings - 1].z;

      tb.center.copy(curC[Math.floor(nRings / 2)]);
      tb.geom.attributes.position.needsUpdate = true;
      tb.geom.attributes.normal.needsUpdate = true;
      tb.geom.computeBoundingSphere();
    }

    // Watertight seam weld: average vertex positions & normals at trunk-cord junctions
    for (const { trunk, cord } of this.junctions) {
      const tOff = (trunk.nRings - 1) * M * 3;
      const tp = trunk.positions, tn = trunk.normals;
      const cp = cord.positions, cn = cord.normals;
      for (let j = 0; j < M; j++) {
        const ti = tOff + j * 3, ci = j * 3;
        const px = 0.5 * (tp[ti] + cp[ci]);
        const py = 0.5 * (tp[ti + 1] + cp[ci + 1]);
        const pz = 0.5 * (tp[ti + 2] + cp[ci + 2]);
        tp[ti] = cp[ci] = px; tp[ti + 1] = cp[ci + 1] = py; tp[ti + 2] = cp[ci + 2] = pz;
        const nx = tn[ti] + cn[ci], ny = tn[ti + 1] + cn[ci + 1], nz = tn[ti + 2] + cn[ci + 2];
        const nl = Math.hypot(nx, ny, nz) || 1;
        tn[ti] = cn[ci] = nx / nl; tn[ti + 1] = cn[ci + 1] = ny / nl; tn[ti + 2] = cn[ci + 2] = nz / nl;
      }
      trunk.geom.attributes.position.needsUpdate = true;
      trunk.geom.attributes.normal.needsUpdate = true;
      cord.geom.attributes.position.needsUpdate = true;
      cord.geom.attributes.normal.needsUpdate = true;
    }
  }
}

// nerves.js: Dynamic Bishop-frame (parallel-transport) nerve tubes with Dual Quaternion Skinning (DQS),
// clavicle-weight stripping, CC corridor deflection, real-time elliptical pinch indentation,
// hourglass perineural edema, Poisson stretch thinning, and seamless (u, v_arc) UVs!
import * as THREE from 'three';
import { BONE_COUNT } from './shaders.js';

const _qTmp = new THREE.Quaternion();
const _mTmp = new THREE.Matrix4();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _t0 = new THREE.Vector3();
const _n0 = new THREE.Vector3();
const _b0 = new THREE.Vector3();
const _pDir = new THREE.Vector3();

// Convert array of rigid/affine bone Matrix4 into Dual Quaternions [qr (Quat), qd (Quat)]
function matToDQ(m, qr, qd) {
  qr.setFromRotationMatrix(m).normalize();
  const e = m.elements;
  const tx = e[12], ty = e[13], tz = e[14];
  // qd = 0.5 * (0, tx, ty, tz) * qr
  qd.set(
    0.5 * ( tx * qr.w + ty * qr.z - tz * qr.y),
    0.5 * (-tx * qr.z + ty * qr.w + tz * qr.x),
    0.5 * ( tx * qr.y - ty * qr.x + tz * qr.w),
    0.5 * (-tx * qr.x - ty * qr.y - tz * qr.z)
  );
}

// Blend dual quaternions cleanly (hemisphere-consistent sign!) and transform a rest point p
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

  // Recover translation t = 2 * qd * conj(qr)
  const tx = 2 * (-dw * rx + dx * rw - dy * rz + dz * ry);
  const ty = 2 * (-dw * ry + dx * rz + dy * rw - dz * rx);
  const tz = 2 * (-dw * rz - dx * ry + dy * rx + dz * rw);

  // Rotate p by qr + add t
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

// Check if part is a regular 10-sided synthetic nerve tube from pack.py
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
    this.dqr = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());
    this.dqd = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());
    this.SIDES = 14; // Smooth silky 14-sided round tubes (up from 10!)
  }

  addNervePart(part, pos, siRaw, swRaw, mat) {
    const n = part.n.toLowerCase();
    const nv = pos.length / 3;
    const nRings = (nv - 2) / 10;
    const isPlexus = /trunk|cord|root|lateral root|medial root|suprascapular|long thoracic|dorsal scapular|pectoral|subscapular|subclavius|phrenic/.test(n);

    // Extract centerline, rest radii, and ring-averaged bone weights
    const restC = [];
    const restR = new Float32Array(nRings);
    const weights = []; // Array of Float32Array(BONE_COUNT)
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

      // CRITICAL FIX: strip Bone 1 (clavicle) weight from brachial plexus cords/trunks/nerves!
      // Nerves pass *under* the collarbone; they are NEVER fused to it!
      if (isPlexus || /median|ulnar|radial|axillary|musculocutaneous/.test(n)) {
        const w1 = wAvg[1];
        if (w1 > 0) {
          wAvg[1] = 0;
          if (/trunk/.test(n)) { wAvg[0] += w1 * 0.78; wAvg[2] += w1 * 0.22; }
          else if (/cord/.test(n)) { wAvg[0] += w1 * 0.78; wAvg[2] += w1 * 0.22; }
          else { wAvg[0] += w1 * 0.5; wAvg[2] += w1 * 0.5; }
        }
      }
      // Smooth continuous cervical mapping along centerline y (no hard cutoffs!)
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
              wAvg[groups[j]]     += w0 * (1 - f);
              wAvg[groups[j + 1]] += w0 * f;
              break;
            }
          }
        }
      }
      weights.push(wAvg);
    }

    // Pin trunk-to-cord junction (CC) cleanly so trunks and cords share IDENTICAL bone weights at r=last / r=0!
    if (/trunk/.test(n) && nRings > 2) {
      const endW = weights[nRings - 1];
      endW.fill(0); endW[0] = 0.78; endW[2] = 0.22;
    }
    if (/cord/.test(n) && nRings > 2) {
      const startW = weights[0];
      startW.fill(0); startW[0] = 0.78; startW[2] = 0.22;
    }

    // Smooth 1D bone weights along centerline (pin endpoints so branch forks stay attached!)
    const Wtmp = weights.map(w => new Float32Array(w));
    for (let it = 0; it < 8; it++) {
      for (let r = 1; r < nRings - 1; r++) {
        for (let b = 0; b < BONE_COUNT; b++) {
          Wtmp[r][b] = weights[r - 1][b] * 0.25 + weights[r][b] * 0.5 + weights[r + 1][b] * 0.25;
        }
      }
      for (let r = 1; r < nRings - 1; r++) weights[r].set(Wtmp[r]);
    }

    // Compute rest segment lengths for Poisson stretch thinning & UV arc coord
    const segLen = new Float32Array(nRings);
    let totalRestLen = 0;
    for (let r = 1; r < nRings; r++) {
      const d = Math.hypot(
        restC[r][0] - restC[r - 1][0],
        restC[r][1] - restC[r - 1][1],
        restC[r][2] - restC[r - 1][2]
      );
      segLen[r] = d;
      totalRestLen += d;
    }

    // Build dynamic 14-sided BufferGeometry with clean outward normals, UVs & caps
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
    const c0i = nRings * M, c1i = c0i + 1;
    const last = (nRings - 1) * M;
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

    // Precompute rest center for label anchoring
    let mcx = 0, mcy = 0, mcz = 0;
    for (let r = 0; r < nRings; r++) { mcx += restC[r][0]; mcy += restC[r][1]; mcz += restC[r][2]; }
    const center = new THREE.Vector3(mcx / nRings, mcy / nRings, mcz / nRings);

    // Precompute initial rest frame vectors
    const curC = Array.from({ length: nRings }, () => new THREE.Vector3());
    const smoothC = Array.from({ length: nRings }, () => new THREE.Vector3());
    const tangents = Array.from({ length: nRings }, () => new THREE.Vector3());
    const uVecs = Array.from({ length: nRings }, () => new THREE.Vector3());
    const vVecs = Array.from({ length: nRings }, () => new THREE.Vector3());

    // Compute live mean weighted matrix index for rough pick / label compat
    const entry = {
      name: part.n, lower: n, mesh, geom, nRings, restC, restR, weights, segLen, totalRestLen,
      curC, smoothC, tangents, uVecs, vVecs, positions, normals, center,
      liveLen: totalRestLen
    };
    this.tubes.push(entry);
    return { mesh, geom, center, entry };
  }

  update(boneMats, metrics) {
    for (let b = 0; b < BONE_COUNT; b++) matToDQ(boneMats[b], this.dqr[b], this.dqd[b]);

    // Build 7 pinch tunnel descriptors with anatomical squeeze directions!
    const tunnels = [];
    if (metrics) {
      const ccDir = metrics.ccLine
        ? _pDir.copy(metrics.ccLine[0]).sub(metrics.ccLine[1]).normalize().clone()
        : new THREE.Vector3(0, 1, 0);
      const saDir = metrics.saLine
        ? _pDir.copy(metrics.saLine[0]).sub(metrics.saLine[1]).normalize().clone()
        : new THREE.Vector3(0, 1, 0);
      tunnels.push(
        { pos: metrics.ccCenter, sev: metrics.ccSev, r: 2.35, dir: ccDir, isCC: true },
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
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      cosT[j] = Math.cos(a); sinT[j] = Math.sin(a);
    }

    for (const tb of this.tubes) {
      const { nRings, restC, restR, weights, curC, smoothC, tangents, uVecs, vVecs, positions, normals } = tb;
      // 1. DQS centerline transform
      for (let r = 0; r < nRings; r++) {
        dqsTransform(restC[r], weights[r], this.dqr, this.dqd, curC[r]);
      }

      // 2. Two endpoint-pinned Laplacian smoothing passes for silky curvature
      for (let pass = 0; pass < 4; pass++) {
        smoothC[0].copy(curC[0]);
        smoothC[nRings - 1].copy(curC[nRings - 1]);
        for (let r = 1; r < nRings - 1; r++) {
          smoothC[r].set(
            curC[r - 1].x * 0.22 + curC[r].x * 0.56 + curC[r + 1].x * 0.22,
            curC[r - 1].y * 0.22 + curC[r].y * 0.56 + curC[r + 1].y * 0.22,
            curC[r - 1].z * 0.22 + curC[r].z * 0.56 + curC[r + 1].z * 0.22
          );
        }
        for (let r = 0; r < nRings; r++) curC[r].copy(smoothC[r]);
      }

      // 3. Soft bone-corridor deflection inside costoclavicular pinch (capped gently for zero kinks)
      if (metrics && metrics.ccLine && metrics.ccSev > 0.15 && /trunk|cord/.test(tb.lower)) {
        const pClav = metrics.ccLine[0], pRib = metrics.ccLine[1];
        const ccMid = metrics.ccCenter;
        _pDir.copy(pClav).sub(pRib);
        const gapLen = _pDir.length();
        if (gapLen > 0.05) {
          _pDir.divideScalar(gapLen);
          for (let r = 1; r < nRings - 1; r++) {
            const dMid = curC[r].distanceTo(ccMid);
            if (dMid < 2.5) {
              const f = 1 - dMid / 2.5;
              const proj = _v0.copy(curC[r]).sub(pRib).dot(_pDir);
              const maxProj = gapLen * 0.72;
              if (proj > maxProj) curC[r].addScaledVector(_pDir, -Math.min(0.28, (proj - maxProj) * f * 0.55));
              if (proj < 0.12) curC[r].addScaledVector(_pDir, Math.min(0.28, (0.12 - proj) * f * 0.55));
            }
          }
          // Post-deflection smooth pass so curve stays 100% silky
          for (let r = 1; r < nRings - 1; r++) {
            smoothC[r].set(
              curC[r - 1].x * 0.25 + curC[r].x * 0.5 + curC[r + 1].x * 0.25,
              curC[r - 1].y * 0.25 + curC[r].y * 0.5 + curC[r + 1].y * 0.25,
              curC[r - 1].z * 0.25 + curC[r].z * 0.5 + curC[r + 1].z * 0.25
            );
          }
          for (let r = 1; r < nRings - 1; r++) curC[r].copy(smoothC[r]);
        }
      }

      // 4. Compute live arc length for Poisson stretch thinning!
      let liveLen = 0;
      for (let r = 1; r < nRings; r++) liveLen += curC[r].distanceTo(curC[r - 1]);
      tb.liveLen = liveLen;
      const stretchRatio = Math.max(0.85, liveLen / Math.max(0.1, tb.totalRestLen));
      const poissonScale = 1 / Math.sqrt(stretchRatio);

      // 5. Twist-free Parallel-Transport (Bishop) frame along deformed centerline
      for (let r = 0; r < nRings; r++) {
        if (r === 0) tangents[r].copy(curC[1]).sub(curC[0]).normalize();
        else if (r === nRings - 1) tangents[r].copy(curC[r]).sub(curC[r - 1]).normalize();
        else tangents[r].copy(curC[r + 1]).sub(curC[r - 1]).normalize();
        if (tangents[r].lengthSq() < 1e-6) tangents[r].set(0, -1, 0);
      }
      _t0.copy(tangents[0]);
      if (Math.abs(_t0.z) < 0.9) _n0.set(0, 0, 1); else _n0.set(1, 0, 0);
      uVecs[0].crossVectors(_t0, _n0).normalize();
      vVecs[0].crossVectors(_t0, uVecs[0]).normalize();
      for (let r = 1; r < nRings; r++) {
        const prevT = tangents[r - 1], curT = tangents[r];
        _qTmp.setFromUnitVectors(prevT, curT);
        uVecs[r].copy(uVecs[r - 1]).applyQuaternion(_qTmp);
        // Re-orthogonalize cleanly
        uVecs[r].addScaledVector(curT, -uVecs[r].dot(curT)).normalize();
        vVecs[r].crossVectors(curT, uVecs[r]).normalize();
      }

      // 6. Sweep 14-sided tube with smooth sculptural pinch indentation + mild edema!
      const isMainCord = /trunk|cord|median|ulnar|radial|suprascapular|root/.test(tb.lower);
      for (let r = 0; r < nRings; r++) {
        const c = curC[r];
        let baseR = restR[r] * poissonScale;
        let pAmt = 0;
        let edema = 0;
        let sqDir = null;
        if (isMainCord) {
          for (let ti = 0; ti < tunnels.length; ti++) {
            const tn = tunnels[ti];
            if (tn.sev < 0.08) continue;
            const d = c.distanceTo(tn.pos);
            const g = Math.exp(-(d * d) / (tn.r * tn.r * 0.75)) * tn.sev;
            if (g > pAmt) { pAmt = g; sqDir = tn.dir; }
            if (tn.sev > 0.45 && d > 1.0 && d < 3.2) {
              const eRing = Math.exp(-Math.pow((d - 2.0) / 0.75, 2)) * (tn.sev - 0.35) * 0.14;
              if (eRing > edema) edema = eRing;
            }
          }
        }
        baseR *= (1 + edema);
        let sPar = 1.0, sPerp = 1.0, phi = 0;
        const U = uVecs[r], V = vVecs[r];
        if (pAmt > 0.04 && sqDir) {
          const k = Math.min(1, pAmt);
          sPar = 1.0 - 0.32 * k;
          sPerp = 1.0 + 0.12 * k; // crisp subtle anatomical pinch, zero flat-ribbon explosion!
          phi = Math.atan2(sqDir.dot(V), sqDir.dot(U));
        }
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const axU_x = U.x * cp + V.x * sp, axU_y = U.y * cp + V.y * sp, axU_z = U.z * cp + V.z * sp;
        const axV_x = -U.x * sp + V.x * cp, axV_y = -U.y * sp + V.y * cp, axV_z = -U.z * sp + V.z * cp;
        const rPar = Math.max(0.055, baseR * sPar);
        const rPerp = Math.max(0.055, baseR * sPerp);

        for (let j = 0; j < M; j++) {
          const ct = cosT[j], st = sinT[j];
          const px = axU_x * ct * rPar + axV_x * st * rPerp;
          const py = axU_y * ct * rPar + axV_y * st * rPerp;
          const pz = axU_z * ct * rPar + axV_z * st * rPerp;
          const vi = (r * M + j) * 3;
          positions[vi]     = c.x + px;
          positions[vi + 1] = c.y + py;
          positions[vi + 2] = c.z + pz;
          // Exact ellipse outward normal: scale by 1/r^2 along principal axes
          const nx = axU_x * (ct / rPar) + axV_x * (st / rPerp);
          const ny = axU_y * (ct / rPar) + axV_y * (st / rPerp);
          const nz = axU_z * (ct / rPar) + axV_z * (st / rPerp);
          const nl = Math.hypot(nx, ny, nz) || 1;
          normals[vi]     = nx / nl;
          normals[vi + 1] = ny / nl;
          normals[vi + 2] = nz / nl;
        }
      }

      // Caps
      const c0 = curC[0], c1 = curC[nRings - 1];
      const ci0 = (nRings * M) * 3, ci1 = (nRings * M + 1) * 3;
      positions[ci0] = c0.x; positions[ci0 + 1] = c0.y; positions[ci0 + 2] = c0.z;
      normals[ci0] = -tangents[0].x; normals[ci0 + 1] = -tangents[0].y; normals[ci0 + 2] = -tangents[0].z;
      positions[ci1] = c1.x; positions[ci1 + 1] = c1.y; positions[ci1 + 2] = c1.z;
      normals[ci1] = tangents[nRings - 1].x; normals[ci1 + 1] = tangents[nRings - 1].y; normals[ci1 + 2] = tangents[nRings - 1].z;

      // Update live center for label anchoring
      const mid = curC[Math.floor(nRings / 2)];
      tb.center.copy(mid);

      tb.geom.attributes.position.needsUpdate = true;
      tb.geom.attributes.normal.needsUpdate = true;
      tb.geom.computeBoundingSphere();
    }
    void _v1; void _v2; void _b0; void _mTmp;
  }
}

// rig.js: 9-bone biomechanical shoulder/neck/arm rig + live 3D clearance & tension calculations.
import * as THREE from 'three';
import { BONE_COUNT } from './shaders.js';

const DEG = Math.PI / 180;
const X_AX = new THREE.Vector3(1, 0, 0);
const Y_AX = new THREE.Vector3(0, 1, 0);
const Z_AX = new THREE.Vector3(0, 0, 1);

const _q = new THREE.Quaternion();
const _mRot = new THREE.Matrix4();
const _mPre = new THREE.Matrix4();
const _mPost = new THREE.Matrix4();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

function pivotTransform(pivot, quat, parentMat, out) {
  // M = parent * T(pivot) * R(quat) * T(-pivot)
  _mPost.makeTranslation(-pivot.x, -pivot.y, -pivot.z);
  _mRot.makeRotationFromQuaternion(quat);
  _mPre.makeTranslation(pivot.x, pivot.y, pivot.z);
  out.copy(parentMat).multiply(_mPre).multiply(_mRot).multiply(_mPost);
  return out;
}

// Extract tight vertex subsets from real BodyParts3D geometry for exact live clearance measurements.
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

function subsampleVerts(V, pred, maxPts = 120) {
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
  // Pre-transform B once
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

// Compute live arc length of a skinned path (from model.paths.touch) between indices [i0..i1]
function skinnedPoint(pos, si, sw, boneMats, out) {
  let ox = 0, oy = 0, oz = 0;
  const x = pos[0], y = pos[1], z = pos[2];
  for (let k = 0; k < 4; k++) {
    const w = sw[k] / 255;
    if (w <= 0) continue;
    const e = boneMats[si[k]].elements;
    ox += (e[0] * x + e[4] * y + e[8]  * z + e[12]) * w;
    oy += (e[1] * x + e[5] * y + e[9]  * z + e[13]) * w;
    oz += (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
  }
  return out.set(ox, oy, oz);
}

export class ShoulderRig {
  constructor(model, raw) {
    this.model = model;
    this.boneMats = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix4());
    this.boneNormMats = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix3());
    this.ID = new THREE.Matrix4();

    // Exact BodyParts3D joint pivots
    this.SC = new THREE.Vector3().fromArray(model.piv.SC);
    this.AC = new THREE.Vector3().fromArray(model.piv.AC);
    this.GH = new THREE.Vector3().fromArray(model.piv.GH);
    this.EL = new THREE.Vector3().fromArray(model.piv.EL);
    this.ELax = new THREE.Vector3().fromArray(model.piv.ELax).normalize();

    // Cervical spine articulated pivots (C7/T1 -> C6/C5 -> C4/C3 -> C1/occiput)
    this.N5 = new THREE.Vector3(0.08, 1.0,  0.25);
    this.N6 = new THREE.Vector3(0.10, 3.8,  1.05);
    this.N7 = new THREE.Vector3(0.12, 6.8,  0.90);
    this.N8 = new THREE.Vector3(0.06, 11.1, 0.55);

    // Build exact real-mesh vertex clouds for live 3D gap measurements
    const mn = model.min, mx = model.max;
    const findPart = name => model.parts.find(p => p.n.toLowerCase() === name.toLowerCase());
    const clavV = decodePartVerts(findPart('Right clavicle'), raw, mn, mx);
    const rib1V = decodePartVerts(findPart('Right first rib'), raw, mn, mx);
    const scapV = decodePartVerts(findPart('Right scapula'), raw, mn, mx);
    const humV  = decodePartVerts(findPart('Right humerus'), raw, mn, mx);
    const saV   = decodePartVerts(findPart('Right scalenus anterior'), raw, mn, mx);
    const smV   = decodePartVerts(findPart('Right scalenus medius'), raw, mn, mx);

    // Costoclavicular tunnel strictly where brachial plexus trunks cross between clavicle underside & rib 1
    this.ccClavPts = subsampleVerts(clavV, (x, y, z) => x < -4.9 && x > -8.6 && y < -2.3, 140);
    this.ccRibPts  = subsampleVerts(rib1V, (x, y, z) => x < -4.6 && z > 2.4, 140);

    // Subacromial space: lateral acromion arch roof vs superior humeral head / greater tuberosity
    this.saAcrPts  = subsampleVerts(scapV, (x, y, z) => x < -14.2 && y > -2.7 && z < 1.3, 140);
    this.saTubPts  = subsampleVerts(humV,  (x, y, z) => y > -5.5 && x < -15.4, 140);

    // Interscalene triangle midpoint in rest space (C5-T1 roots pass between SA and SM)
    this.isRestCenter = new THREE.Vector3(-4.2, 0.9, 2.55);
    this.saPtsA = subsampleVerts(saV, (x, y, z) => y < 3.5 && y > -1.0, 60);
    this.smPtsB = subsampleVerts(smV, (x, y, z) => y < 3.5 && y > -1.0, 60);

    // Precompute skinned nerve-route vertices (neck C6 root -> elbow/upper forearm) for live stretch measurement
    const touchP = model.paths.touch;
    this.nervePts = [];
    this.nerveSI = [];
    this.nerveSW = [];
    const nT = touchP.p.length / 3;
    // Measure path from distal forearm back to C6/brain: pick segment covering hand -> clavicle -> cord
    // Specifically track index ~50 (upper forearm) to ~215 (C6 foramen/cord)
    for (let i = 0; i < nT; i++) {
      this.nervePts.push([touchP.p[i * 3], touchP.p[i * 3 + 1], touchP.p[i * 3 + 2]]);
      this.nerveSI.push([touchP.s[i * 4], touchP.s[i * 4 + 1], touchP.s[i * 4 + 2], touchP.s[i * 4 + 3]]);
      this.nerveSW.push([touchP.w[i * 4], touchP.w[i * 4 + 1], touchP.w[i * 4 + 2], touchP.w[i * 4 + 3]]);
    }
    // Remap fixed (0) nerve points in cervical zone gently to match neck rig
    this.neckRemap = new Uint8Array(nT);
    for (let i = 0; i < nT; i++) {
      const y = this.nervePts[i][1];
      if (y > 10.5) this.neckRemap[i] = 8;
      else if (y > 6.5) this.neckRemap[i] = 7;
      else if (y > 3.5) this.neckRemap[i] = 6;
      else if (y > 0.8) this.neckRemap[i] = 5;
      else this.neckRemap[i] = 0;
    }

    // Rest/neutral baseline measurements (set flat pose)
    this.ccP0 = new THREE.Vector3(); this.ccP1 = new THREE.Vector3();
    this.saP0 = new THREE.Vector3(); this.saP1 = new THREE.Vector3();
    this.ccCenter = new THREE.Vector3();
    this.saCenter = new THREE.Vector3();
    this.isCenter = new THREE.Vector3();
    this.baseline = { ccMm: 6.5, saMm: 6.8, nerveLenCm: 1, trunkLenCm: 1 };

    const neutralPose = { elev: 1.5, prot: 0, ir: 0, tilt: -1, ur: 2, abd: 5, flex: 0, rot: 4, elbow: 12, neckFlex: 0, neckSide: 0 };
    this.applyPose(neutralPose, true);
    this.baseline.ccMm = this._ccRawCm * 10;
    this.baseline.saMm = this._saRawCm * 10;
    this.baseline.nerveLenCm = this._nerveLenCm;
    this.baseline.trunkLenCm = this._trunkLenCm;
  }

  // Assign articulated cervical bone indices cleanly to geometry parts on load
  // Keeps individual vertebrae, brain, and skull bones RIGID while flexing discs/neck muscles/cord smoothly!
  assignNeckWeights(part, V, si, sw) {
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

    // Soft tissues (neck muscles, spinal cord, upper roots, vessels, skin):
    // Replace weight on group 0 smoothly with blended neck groups 0/5/6/7/8 based on vertex height y
    const isArm = /humerus|radius|ulna|carpal|hand|finger|thumb|index|middle|ring|little|median|ulnar|radial|brachial|basilic|cephalic/.test(n);
    if (isArm && part.c !== 'skin') return;

    for (let i = 0; i < nv; i++) {
      const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2];
      // Don't bend the left/right shoulder/chest skin or ribs below y=0.6
      if (y < 0.6) continue;
      if (part.c === 'skin' && Math.abs(x) > 12.5) continue;
      let target = 0;
      if (y > 10.6) target = 8;
      else if (y > 7.0) target = 7;
      else if (y > 4.0) target = 6;
      else target = 5;

      // Only remap slots currently assigned to fixed thorax (group 0)
      let w0 = 0;
      for (let k = 0; k < 4; k++) {
        if (si[i * 4 + k] === 0 && sw[i * 4 + k] > 0) {
          w0 += sw[i * 4 + k];
          si[i * 4 + k] = target;
        }
      }
      // Smooth blend near T1 base (y = 0.6..2.4) so neck muscles attach seamlessly without any hard snap
      if (y < 2.4 && target === 5 && w0 > 0) {
        const f = Math.min(1, Math.max(0, (y - 0.6) / 1.8));
        // Blend between bone 0 (thorax) and bone 5 (lower neck) inside free/merged slots
        let w5 = Math.round(w0 * f);
        let w0New = w0 - w5;
        let placed0 = false, placed5 = false;
        for (let k = 0; k < 4; k++) {
          if (si[i * 4 + k] === 5 && !placed5) { sw[i * 4 + k] = w5; placed5 = true; }
          else if (si[i * 4 + k] === 5) { sw[i * 4 + k] = 0; }
        }
        for (let k = 0; k < 4; k++) {
          if (sw[i * 4 + k] === 0 && !placed0) { si[i * 4 + k] = 0; sw[i * 4 + k] = w0New; placed0 = true; break; }
        }
        if (!placed0) {
          // Put remaining weight back on slot 5 if all 4 slots are occupied by non-zero weights
          for (let k = 0; k < 4; k++) { if (si[i * 4 + k] === 5) { sw[i * 4 + k] += w0New; break; } }
        }
      }
    }
  }

  // Apply scapulohumeral rhythm helper when user toggles linked rhythm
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

  applyPose(P, skipMetrics = false) {
    const M = this.boneMats;
    // 0: Fixed thorax / ribs / T1-T12 / left reference skeleton
    M[0].identity();

    // Right-hand rule on right shoulder (-x lateral, +y up, +z forward):
    //   Clavicle elevation (+up):     -Z
    //   Clavicle protraction (+fwd):  +Y
    const qC = new THREE.Quaternion()
      .setFromAxisAngle(Y_AX, P.prot * DEG)
      .multiply(_q.setFromAxisAngle(Z_AX, -P.elev * DEG));
    pivotTransform(this.SC, qC, M[0], M[1]);

    //   Scapula internal rot (+wings fwd/in): +Y
    //   Scapula anterior tilt (+tips fwd):    +X
    //   Scapula upward rot (+glenoid up):     -Z
    const qS_rel = new THREE.Quaternion()
      .setFromAxisAngle(Y_AX, P.ir * DEG)
      .multiply(_q.setFromAxisAngle(X_AX, P.tilt * DEG))
      .multiply(_q.setFromAxisAngle(Z_AX, -P.ur * DEG));
    const qS = qC.clone().multiply(qS_rel);
    const acWorld = this.AC.clone().applyMatrix4(M[1]);
    // Rotate around current AC world pos using qS * restOffset
    _mPost.makeTranslation(-this.AC.x, -this.AC.y, -this.AC.z);
    _mRot.makeRotationFromQuaternion(qS);
    _mPre.makeTranslation(acWorld.x, acWorld.y, acWorld.z);
    M[2].copy(_mPre).multiply(_mRot).multiply(_mPost);

    //   Humerus hangs from GH (world position follows scapula!).
    //   Plane-of-elevation decomposition keeps forward reach natural even at 95° abduction:
    //   flex lifts/swings forward cleanly via Rx(-flex), abd abducts out via Rz(-abd), rot twists around humeral shaft via Ry(-rot)
    const ghWorld = this.GH.clone().applyMatrix4(M[2]);
    let qArmBase;
    if (P.abd > 40 && Math.abs(P.flex) > 1) {
      // Bring raised arm horizontally forward into scapular plane cleanly (yaw around Y, not axial roll!)
      const yaw = (P.flex / Math.max(30, P.abd)) * Math.min(1, (P.abd - 40) / 40);
      qArmBase = new THREE.Quaternion()
        .setFromAxisAngle(Y_AX, yaw * 0.9)
        .multiply(_q.setFromAxisAngle(X_AX, -P.flex * DEG * (1 - Math.min(1, (P.abd - 40) / 50))))
        .multiply(_q.setFromAxisAngle(Z_AX, -P.abd * DEG))
        .multiply(_q.setFromAxisAngle(Y_AX, -P.rot * DEG));
    } else {
      qArmBase = new THREE.Quaternion()
        .setFromAxisAngle(X_AX, -P.flex * DEG)
        .multiply(_q.setFromAxisAngle(Z_AX, -P.abd * DEG))
        .multiply(_q.setFromAxisAngle(Y_AX, -P.rot * DEG));
    }
    _mPost.makeTranslation(-this.GH.x, -this.GH.y, -this.GH.z);
    _mRot.makeRotationFromQuaternion(qArmBase);
    _mPre.makeTranslation(ghWorld.x, ghWorld.y, ghWorld.z);
    M[3].copy(_mPre).multiply(_mRot).multiply(_mPost);

    //   Forearm hinges at elbow around ELax (medial axis ~+X -> negative angle bends forearm forward +Z!)
    const qEL = new THREE.Quaternion().setFromAxisAngle(this.ELax, -P.elbow * DEG);
    pivotTransform(this.EL, qEL, M[3], M[4]);

    //   Articulated cervical spine & skull (Forward Head: lower C-spine flexes +, skull extends slightly to stay level!)
    const nf = P.neckFlex * DEG;
    const ns = -P.neckSide * DEG; // +neckSide tilts head AWAY to left (+x) -> -Z rotation
    const qN5 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.50).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.30));
    const qN6 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.42).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.32));
    const qN7 = new THREE.Quaternion().setFromAxisAngle(X_AX, nf * 0.25).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.24));
    // Slight upper cervical counter-extension keeps eyes looking forward during forward-head slouch!
    const qN8 = new THREE.Quaternion().setFromAxisAngle(X_AX, -nf * 0.58).multiply(_q.setFromAxisAngle(Z_AX, ns * 0.14));

    pivotTransform(this.N5, qN5, M[0], M[5]);
    pivotTransform(this.N6, qN6, M[5], M[6]);
    pivotTransform(this.N7, qN7, M[6], M[7]);
    pivotTransform(this.N8, qN8, M[7], M[8]);

    for (let i = 0; i < BONE_COUNT; i++) {
      this.boneNormMats[i].getNormalMatrix(M[i]);
    }

    // Live exact 3D bone-to-bone clearance measurements
    this._ccRawCm = minDistTransformed(this.ccClavPts, M[1], this.ccRibPts, M[0], this.ccP0, this.ccP1);
    this._saRawCm = minDistTransformed(this.saAcrPts, M[2], this.saTubPts, M[3], this.saP0, this.saP1);
    this.ccCenter.copy(this.ccP0).add(this.ccP1).multiplyScalar(0.5);
    this.saCenter.copy(this.saP0).add(this.saP1).multiplyScalar(0.5);
    this.isCenter.copy(this.isRestCenter).applyMatrix4(M[5]);

    // Live deformed brachial plexus arc length strictly across neck-to-axilla outlet segment (y > -12 && y < 6)
    const nT = this.nervePts.length;
    let totalLen = 0, trunkLen = 0;
    const prev = new THREE.Vector3(), curr = new THREE.Vector3();
    for (let i = 0; i < nT; i++) {
      const si = this.nerveSI[i], sw = this.nerveSW[i];
      const remapped = this.neckRemap[i];
      let x = 0, y = 0, z = 0;
      const p = this.nervePts[i];
      for (let k = 0; k < 4; k++) {
        const w = sw[k] / 255;
        if (w <= 0) continue;
        const g = (si[k] === 0 && remapped > 0) ? remapped : si[k];
        const e = M[g].elements;
        x += (e[0] * p[0] + e[4] * p[1] + e[8]  * p[2] + e[12]) * w;
        y += (e[1] * p[0] + e[5] * p[1] + e[9]  * p[2] + e[13]) * w;
        z += (e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]) * w;
      }
      curr.set(x, y, z);
      if (i > 0) {
        const d = curr.distanceTo(prev);
        if (p[1] < 10.0) {
          totalLen += d;
          if (p[1] > -14.0 && p[1] < 6.5) trunkLen += d;
        }
      }
      prev.copy(curr);
    }
    this._nerveLenCm = totalLen;
    this._trunkLenCm = trunkLen;

    if (skipMetrics) return null;

    // Clinical metrics & muscle activity derived continuously from posture + live bone gaps!
    const ccMm = Math.max(1.2, this._ccRawCm * 10);
    // Add clinical realism coupling: deep depression & retraction compresses costoclavicular space directly
    const ccBonus = Math.max(0, -P.elev - 2) * 0.42 + Math.max(0, -P.prot - 3) * 0.25 - Math.max(0, P.elev - 2) * 0.28;
    const ccEffMm = clamp(ccMm - ccBonus * 0.65, 1.5, 22);

    // Subacromial space drops sharply around 70°–115° abduction especially with internal rotation & low UR
    const arcFactor = Math.exp(-Math.pow((Math.max(P.abd, P.flex * 0.85) - 92) / 34, 2));
    const erRelief = clamp(P.rot / 38, -0.8, 1.0);
    const urRelief = clamp((P.ur - 12) / 28, -0.6, 1.0);
    const saEffMm = clamp(this._saRawCm * 10 + erRelief * 1.9 + urRelief * 1.5 - arcFactor * 2.4 + Math.max(0, P.tilt) * -0.10, 1.4, 18);

    // Interscalene triangle narrows with forward head, scalene guarding, and side bend
    const isMm = clamp(10.5 - Math.max(0, P.neckFlex) * 0.16 - Math.abs(P.neckSide) * 0.14 - Math.max(0, -P.elev) * 0.18 - Math.max(0, P.prot) * 0.08, 3.0, 14.0);

    // Calibrated plexus nerve stretch in mm (cervical-to-axilla traction + arm/side-bend tension)
    const rawTrunkMm = (this._trunkLenCm - this.baseline.trunkLenCm) * 10;
    const rawFullMm = (this._nerveLenCm - this.baseline.nerveLenCm) * 10;
    const bioStretchMm = Math.max(0, rawTrunkMm * 0.65 + rawFullMm * 0.14)
      + Math.max(0, -P.elev) * 0.50
      + Math.max(0, P.prot) * 0.18
      + Math.max(0, P.neckSide) * 0.42
      + Math.max(0, P.tilt - 2) * 0.18
      + Math.max(0, P.elbow - 50) * 0.04;

    // Severities 0..1 driving GLSL localized nerve heat map & volumetric pinch rings!
    const ccSev = clamp((6.8 - ccEffMm) / 4.2, 0, 1);
    const saSev = clamp((6.4 - saEffMm) / 3.8, 0, 1) * (P.abd > 25 || P.flex > 35 ? 1 : 0.35);
    const isSev = clamp((8.2 - isMm) / 4.2, 0, 1);
    const stretchNorm = clamp(bioStretchMm / 20, 0, 1);
    const irr = clamp(Math.max(ccSev, saSev * 0.85, isSev * 0.9, stretchNorm * 0.85), 0, 1);

    // Muscle tension / activity 0..1 across all 16 model keys
    const wing = clamp((P.tilt + P.ir * 0.7) / 22, 0, 1);
    const droop = clamp((-P.elev) / 10, 0, 1);
    const retract = clamp((-P.prot) / 16, 0, 1);
    const protract = clamp(P.prot / 16, 0, 1);
    const fHead = clamp(P.neckFlex / 24, 0, 1);
    const armLoad = clamp(Math.sin(Math.min(90, Math.max(P.abd, P.flex)) * DEG), 0, 1);
    const sideBend = clamp(P.neckSide / 22, 0, 1);
    const setFlat = clamp(1 - wing * 1.1 - droop * 0.8 - retract * 0.8 - fHead * 0.7, 0, 1);

    const muscles = {
      upperTrap: clamp(0.22 + wing * 0.50 + droop * 0.28 + fHead * 0.42 + armLoad * 0.35 + sideBend * 0.32, 0.12, 1),
      levator:   clamp(0.18 + wing * 0.52 + droop * 0.25 + fHead * 0.48 + sideBend * 0.36, 0.10, 1),
      scalenes:  clamp(0.16 + fHead * 0.55 + droop * 0.22 + sideBend * 0.48 + protract * 0.24, 0.10, 1),
      scm:       clamp(0.18 + fHead * 0.58 + sideBend * 0.22, 0.12, 1),
      midTrap:   clamp(0.28 + retract * 0.65 + setFlat * 0.28 - wing * 0.18, 0.10, 1),
      lowerTrap: clamp(0.15 + setFlat * 0.60 + retract * 0.42 + armLoad * 0.28 - wing * 0.15, 0.06, 1),
      rhomboids: clamp(0.24 + retract * 0.70 + droop * 0.20 + setFlat * 0.18, 0.12, 1),
      serratus:  clamp(0.16 + setFlat * 0.64 + armLoad * 0.32 - wing * 0.14 - retract * 0.25, 0.06, 1),
      pecMinor:  clamp(0.18 + protract * 0.52 + wing * 0.38 + fHead * 0.25 - retract * 0.18, 0.08, 1),
      pecMajor:  clamp(0.22 + protract * 0.32 + clamp(P.flex / 80, 0, 1) * 0.30, 0.14, 0.85),
      delt:      clamp(0.22 + armLoad * 0.74, 0.16, 1),
      cuff:      clamp(0.28 + armLoad * 0.62 + saSev * 0.25, 0.18, 1),
      lats:      clamp(0.25 + droop * 0.30 + retract * 0.22, 0.15, 0.80),
      biceps:    clamp(0.24 + clamp(P.elbow / 100, 0, 1) * 0.34 + clamp(P.flex / 90, 0, 1) * 0.28, 0.16, 0.85),
      triceps:   clamp(0.24 + clamp((25 - P.elbow) / 40, 0, 1) * 0.20 + armLoad * 0.22, 0.16, 0.75),
      forearm:   clamp(0.26 + clamp(P.elbow / 110, 0, 1) * 0.28 + protract * 0.14, 0.18, 0.80)
    };

    const neckEffort = (muscles.upperTrap + muscles.levator + muscles.scalenes) / 3;

    // Identify primary pinch/stress diagnosis
    const sites = [];
    if (ccSev > 0.28) sites.push({ id: 'cc', label: 'Costoclavicular pinch', sev: ccSev });
    if (saSev > 0.28) sites.push({ id: 'sa', label: 'Subacromial impingement', sev: saSev });
    if (isSev > 0.28) sites.push({ id: 'is', label: 'Interscalene narrowing', sev: isSev });
    if (stretchNorm > 0.35) sites.push({ id: 'tr', label: 'Brachial plexus stretch', sev: stretchNorm });
    sites.sort((a, b) => b.sev - a.sev);

    return {
      ccMm: ccEffMm,
      saMm: saEffMm,
      isMm,
      stretchMm: bioStretchMm,
      neckEffort,
      ccSev,
      saSev,
      isSev,
      stretchNorm,
      irr,
      muscles,
      sites,
      ccCenter: this.ccCenter,
      saCenter: this.saCenter,
      isCenter: this.isCenter,
      ccLine: [this.ccP0, this.ccP1],
      saLine: [this.saP0, this.saP1]
    };
  }
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

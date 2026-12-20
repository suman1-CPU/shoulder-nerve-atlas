// ligaments.js: GPU-skinned anatomical shoulder ligaments, labrum, joint capsule,
// subacromial bursa & volumetric 3D pinch-zone indicators anchored to BodyParts3D geometry.
import * as THREE from 'three';

const BONE_COUNT = 10;

// -----------------------------------------------------------------------------
// GPU 10-bone Linear Blend Skinning shader chunks (matches src/shaders.js)
// -----------------------------------------------------------------------------
const SKIN_DECL = /* glsl */ `
attribute vec4 aSkinIdx;
attribute vec4 aSkinWgt;
uniform mat4 uBone[${BONE_COUNT}];
uniform mat3 uBoneN[${BONE_COUNT}];
varying vec3 vRestPos;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec2 vLigUv;
`;

const SKIN_VERT_NORM = /* glsl */ `
vec3 origN = objectNormal;
mat4 skinM = uBone[int(aSkinIdx.x + 0.5)] * aSkinWgt.x
           + uBone[int(aSkinIdx.y + 0.5)] * aSkinWgt.y
           + uBone[int(aSkinIdx.z + 0.5)] * aSkinWgt.z
           + uBone[int(aSkinIdx.w + 0.5)] * aSkinWgt.w;
mat3 skinN = uBoneN[int(aSkinIdx.x + 0.5)] * aSkinWgt.x
           + uBoneN[int(aSkinIdx.y + 0.5)] * aSkinWgt.y
           + uBoneN[int(aSkinIdx.z + 0.5)] * aSkinWgt.z
           + uBoneN[int(aSkinIdx.w + 0.5)] * aSkinWgt.w;
vRestPos = position;
vLigUv = uv;
objectNormal = normalize(skinN * origN + vec3(1e-6));
`;

const SKIN_VERT_POS = /* glsl */ `
vec4 skinnedP = skinM * vec4(transformed, 1.0);
transformed = skinnedP.xyz;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal + vec3(1e-6));
`;

const BUMP_HELPER = /* glsl */ `
vec3 perturbBump(vec3 n, vec3 vp, float h, float scale) {
  vec3 p = -vp;
  vec3 dx = dFdx(p);
  vec3 dy = dFdy(p);
  float hx = clamp(dFdx(h), -0.10, 0.10);
  float hy = clamp(dFdy(h), -0.10, 0.10);
  vec3 r1 = cross(dy, n);
  vec3 r2 = cross(n, dx);
  float det = dot(dx, r1);
  if (abs(det) < 1e-8) return n;
  vec3 surfGrad = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * n - surfGrad * scale);
}
`;

function attachSkinVertex(shader, uniforms, { extraVertDecl = '', preSkinPos = '' } = {}) {
  shader.uniforms.uBone = uniforms.uBone;
  shader.uniforms.uBoneN = uniforms.uBoneN;
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uPulse = uniforms.uPulse;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${SKIN_DECL}\n${extraVertDecl}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SKIN_VERT_NORM}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${preSkinPos}\n${SKIN_VERT_POS}`);
}

function smooth01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

// -----------------------------------------------------------------------------
// Materials
// -----------------------------------------------------------------------------
function createLigamentMaterial(shared, tex, {
  opacity = 0.96,
  transparent = false,
  depthWrite = true,
  tint = 0xf4eee0,
  uvScale = [1.2, 1.0],
  isCapsule = false,
  isLabrum = false,
  side = THREE.DoubleSide,
  polygonOffset = false,
  polygonOffsetFactor = 0,
  polygonOffsetUnits = 0
} = {}) {
  const localU = {
    uBone: shared.uBone,
    uBoneN: shared.uBoneN,
    uTime: shared.uTime,
    uPulse: shared.uPulse,
    uLookMode: shared.uLookMode || { value: 0 },
    uTex: { value: tex.ligamentTex },
    uTint: { value: new THREE.Color(tint) },
    uUvScale: { value: new THREE.Vector2(uvScale[0], uvScale[1]) },
    uAlpha: { value: opacity }
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: isCapsule ? 0.26 : isLabrum ? 0.30 : 0.28,
    metalness: 0.0,
    clearcoat: isCapsule ? 0.62 : 0.62,
    clearcoatRoughness: isCapsule ? 0.20 : 0.22,
    sheen: 0.72,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color(isLabrum ? 0xddeeff : 0xfff8eb),
    transparent,
    opacity,
    depthWrite,
    side,
    polygonOffset,
    polygonOffsetFactor,
    polygonOffsetUnits
  });

  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uTint: localU.uTint,
      uUvScale: localU.uUvScale,
      uAlpha: localU.uAlpha,
      uLookMode: localU.uLookMode
    });

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform vec3 uTint;
uniform vec2 uUvScale;
uniform float uAlpha;
uniform float uLookMode;
varying vec3 vRestPos;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec2 vLigUv;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 ls = texture2D(uTex, vLigUv * uUvScale).rgb;
  float fiber = ls.r;
  float sheen = ls.g;
  float org = ls.b;
  float lightAmt = smoothstep(0.5, 1.0, uLookMode) * (1.0 - smoothstep(1.5, 2.0, uLookMode));
  float xrayAmt = smoothstep(1.5, 2.0, uLookMode);
  vec3 cGroove = ${isLabrum ? 'vec3(0.24, 0.33, 0.40)' : isCapsule ? 'vec3(0.32, 0.30, 0.25)' : 'vec3(0.33, 0.29, 0.22)'};
  vec3 cCrest  = ${isLabrum ? 'vec3(0.52, 0.62, 0.68)' : isCapsule ? 'vec3(0.62, 0.58, 0.50)' : 'vec3(0.66, 0.60, 0.49)'};
  vec3 col = mix(cGroove, cCrest, smoothstep(0.18, 0.88, fiber)) * uTint;
  col *= mix(0.91, 1.07, org);
  col = mix(col, vec3(0.76, 0.72, 0.64), sheen * 0.22);
  // Atlas Light (uLookMode == 1): slightly deeper contrast so bands read crisply on parchment
  vec3 colLight = mix(cGroove * 0.56, cCrest * 0.80, smoothstep(0.14, 0.90, fiber)) * uTint;
  colLight *= mix(0.90, 1.06, org);
  col = mix(col, colLight, lightAmt);
  // X-Ray (uLookMode == 2): cool translucent cyan-slate radiographic tissue
  vec3 colXray = mix(vec3(0.06, 0.22, 0.32), vec3(0.28, 0.72, 0.88), smoothstep(0.18, 0.88, fiber));
  col = mix(col, colXray, xrayAmt);
  ${isCapsule ? `
  float band = smoothstep(0.60, 0.96, abs(sin(vLigUv.x * 6.28318 * 1.5 + 0.45))) * 0.22;
  vec3 Vc = normalize(cameraPosition - vWPos);
  float fresC = pow(clamp(1.0 - max(abs(dot(normalize(vWNorm), Vc)), 0.0), 0.0, 1.0), 2.0);
  vec3 capRim = mix(vec3(0.76, 0.70, 0.60), vec3(0.32, 0.84, 1.0), xrayAmt);
  vec3 smoothCol = mix(mix(cGroove, cCrest, smoothstep(0.28, 0.78, fiber)) * uTint, colLight, lightAmt);
  smoothCol = mix(smoothCol, colXray, xrayAmt);
  diffuseColor.rgb = mix(smoothCol, capRim, band * 0.42 + fresC * 0.28);
  diffuseColor.a *= clamp(uAlpha * (0.64 + 0.86 * fresC + band * 0.42 + 0.10 * lightAmt), 0.08, 0.78);
  ` : `
  vec3 Vl = normalize(cameraPosition - vWPos);
  float fresLx = pow(clamp(1.0 - max(abs(dot(normalize(vWNorm), Vl)), 0.0), 0.0, 1.0), 1.8);
  float endFade = ${isLabrum ? '1.0' : 'smoothstep(0.0, 0.18, vLigUv.y) * smoothstep(1.0, 0.82, vLigUv.y)'};
  float xrayAlphaL = (0.07 + 0.26 * fresLx) * endFade;
  diffuseColor.rgb = col;
  diffuseColor.a *= mix(uAlpha, xrayAlphaL, xrayAmt);
  `}
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  vec3 lr = texture2D(uTex, vLigUv * uUvScale).rgb;
  roughnessFactor = mix(${isCapsule ? '0.32' : '0.40'}, ${isCapsule ? '0.16' : '0.16'}, lr.g);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  float lh = texture2D(uTex, vLigUv * uUvScale).r;
  float uvDamp = smoothstep(0.14, 0.015, length(fwidth(vLigUv)));
  normal = perturbBump(normal, vViewPosition, lh, ${isCapsule ? '0.018' : '0.055'} * uvDamp);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(abs(dot(normalize(vWNorm), Vw)), 0.0), 0.0, 1.0), 2.4);
  float lightAmtE = smoothstep(0.5, 1.0, uLookMode) * (1.0 - smoothstep(1.5, 2.0, uLookMode));
  float xrayAmtE = smoothstep(1.5, 2.0, uLookMode);
  vec3 baseEm = diffuseColor.rgb * (${isCapsule ? '0.07 + 0.18 * fres' : '0.055 + 0.14 * fres'});
  float endFadeE = ${isLabrum || isCapsule ? '1.0' : 'smoothstep(0.0, 0.18, vLigUv.y) * smoothstep(1.0, 0.82, vLigUv.y)'};
  vec3 xrayEm = vec3(0.14, 0.78, 1.0) * (0.05 + 0.52 * pow(fres, 1.75)) * endFadeE;
  totalEmissiveRadiance += mix(baseEm, baseEm * 0.35, lightAmtE) + xrayEm * xrayAmtE;
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_lig_v4_${isCapsule ? 'cap' : isLabrum ? 'lab' : 'bnd'}_${side === THREE.FrontSide ? 'fs' : 'ds'}`;
  return mat;
}

function createBursaMaterial(shared, tex) {
  const localU = {
    uBone: shared.uBone,
    uBoneN: shared.uBoneN,
    uTime: shared.uTime,
    uPulse: shared.uPulse,
    uLookMode: shared.uLookMode || { value: 0 },
    uTex: { value: tex.ligamentTex },
    uInflame: { value: 0.0 }
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.18,
    metalness: 0.0,
    clearcoat: 0.90,
    clearcoatRoughness: 0.12,
    sheen: 0.50,
    sheenColor: new THREE.Color(0xc8f6ff),
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU, {
      extraVertDecl: /* glsl */ `
uniform float uTime;
uniform float uInflame;`,
      preSkinPos: /* glsl */ `
float bPulse = 1.0 + sin(uTime * 5.2) * 0.035 * uInflame;
vec3 bDelta = transformed - vec3(-16.42, -2.56, 1.02);
bDelta.y *= mix(1.0, 0.72, uInflame) * bPulse;
bDelta.xz *= mix(1.0, 1.12, uInflame) * bPulse;
transformed = vec3(-16.42, -2.56, 1.02) + bDelta;`
    });
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uInflame: localU.uInflame,
      uLookMode: localU.uLookMode
    });

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uInflame;
uniform float uTime;
uniform float uPulse;
uniform float uLookMode;
varying vec3 vRestPos;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec2 vLigUv;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(abs(dot(normalize(vWNorm), Vw)), 0.0), 0.0, 1.0), 1.85);
  float lightAmt = smoothstep(0.5, 1.0, uLookMode) * (1.0 - smoothstep(1.5, 2.0, uLookMode));
  float xrayAmt = smoothstep(1.5, 2.0, uLookMode);
  // Smooth glassy translucent synovial sac: cyan -> amber -> crimson (no noisy stipple)
  vec3 cCalm = mix(vec3(0.08, 0.44, 0.62), vec3(0.24, 0.78, 0.94), fres);
  vec3 cWarn = mix(vec3(0.78, 0.34, 0.04), vec3(0.96, 0.58, 0.14), fres * 0.82);
  vec3 cHot  = mix(vec3(0.76, 0.06, 0.05), vec3(0.98, 0.24, 0.08), fres * 0.84);
  vec3 col = mix(cCalm, cWarn, smoothstep(0.05, 0.52, uInflame));
  col = mix(col, cHot, smoothstep(0.48, 0.96, uInflame));
  // Darken contrast slightly on Atlas Light parchment
  col = mix(col, col * vec3(0.66, 0.72, 0.78), lightAmt);
  // Cool cyan edge emphasis in X-Ray mode (keeps inflammation highlight readable)
  vec3 colXray = mix(vec3(0.08, 0.52, 0.76), vec3(0.32, 0.88, 1.0), fres * 0.85);
  col = mix(col, mix(colXray, col, smoothstep(0.15, 0.75, uInflame)), xrayAmt);
  diffuseColor.rgb = col;
  float alphaBase = mix(0.30, 0.62, uInflame) + 0.08 * lightAmt;
  diffuseColor.a = clamp(alphaBase * (0.56 + 0.92 * fres), 0.14, 0.84);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(abs(dot(normalize(vWNorm), Vw)), 0.0), 0.0, 1.0), 2.1);
  float lightAmtE = smoothstep(0.5, 1.0, uLookMode) * (1.0 - smoothstep(1.5, 2.0, uLookMode));
  float xrayAmtE = smoothstep(1.5, 2.0, uLookMode);
  float throb = 0.72 + 0.28 * sin(uTime * 6.0);
  vec3 baseEm = diffuseColor.rgb * (0.14 + 0.34 * fres);
  vec3 xrayEm = vec3(0.12, 0.84, 1.0) * (0.12 + 0.66 * pow(fres, 1.6));
  totalEmissiveRadiance += mix(baseEm, baseEm * 0.35, lightAmtE) + xrayEm * xrayAmtE;
  totalEmissiveRadiance += vec3(1.0, 0.26, 0.08) * uInflame * (0.28 + 0.42 * uPulse * throb) * mix(1.0, 0.62, lightAmtE);
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_bursa_v4';
  return mat;
}

// -----------------------------------------------------------------------------
// Geometry builders with normalized 4-component aSkinIdx / aSkinWgt
// -----------------------------------------------------------------------------
function setSkinAttrs(geo, idxArr, wgtArr) {
  geo.setAttribute('aSkinIdx', new THREE.Float32BufferAttribute(idxArr, 4));
  geo.setAttribute('aSkinWgt', new THREE.Float32BufferAttribute(wgtArr, 4));
}

// Closed rounded fibrous band between edgeA(s) and edgeB(s)
// UV: u = across width [0..1], v = along fibers [0..1]
function createFibrousBand({
  a0, a1, b0, b1,
  boneA = 2, boneB = 2,
  arch = [0, 0, 0],
  thick = 0.14,
  waist = 0.10,
  segW = 10,
  segL = 16,
  segC = 10,
  wBlend = t => smooth01(t)
}) {
  const A0 = new THREE.Vector3().fromArray(a0);
  const A1 = new THREE.Vector3().fromArray(a1);
  const B0 = new THREE.Vector3().fromArray(b0);
  const B1 = new THREE.Vector3().fromArray(b1);
  const ARCH = new THREE.Vector3().fromArray(arch);

  const pos = [];
  const uv = [];
  const si = [];
  const sw = [];
  const idx = [];

  const ringN = segC;
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pMid = new THREE.Vector3();
  const pL = new THREE.Vector3();
  const pR = new THREE.Vector3();
  const dW = new THREE.Vector3();
  const dL = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const vOut = new THREE.Vector3();

  // Parametric closed cross-section at each t in [0..1]
  for (let il = 0; il <= segL; il++) {
    const t = il / segL;
    const archFac = Math.sin(t * Math.PI);
    const wb = wBlend(t);
    const wa = 1 - wb;
    const pinch = 1 - waist * archFac;
    // Bevel-taper insertion tips for seamless bone footprint blending
    const tipTaper = smooth01(Math.min(t, 1 - t) / 0.12);
    const halfThick = thick * 0.5 * (0.30 + 0.70 * tipTaper);

    // Sample centerline endpoints for local frame
    pA.lerpVectors(A0, A1, 0.5);
    pB.lerpVectors(B0, B1, 0.5);
    pMid.lerpVectors(pA, pB, t).addScaledVector(ARCH, archFac);

    pL.lerpVectors(A0, B0, t);
    pR.lerpVectors(A1, B1, t);
    dW.subVectors(pR, pL);
    const halfWidth = dW.length() * 0.5 * pinch;
    dW.normalize();

    dL.subVectors(pB, pA).normalize();
    nrm.crossVectors(dW, dL);
    if (nrm.lengthSq() < 1e-6) nrm.set(0, 1, 0);
    else nrm.normalize();

    for (let ic = 0; ic <= ringN; ic++) {
      const ang = (ic / ringN) * Math.PI * 2;
      const cw = Math.cos(ang);
      const cn = Math.sin(ang);
      // Super-elliptical flat fibrous strap profile
      const ew = Math.sign(cw) * Math.pow(Math.abs(cw), 0.72);
      const en = Math.sign(cn) * Math.pow(Math.abs(cn), 0.92);

      vOut.copy(pMid)
        .addScaledVector(dW, ew * halfWidth)
        .addScaledVector(nrm, en * halfThick);

      pos.push(vOut.x, vOut.y, vOut.z);
      uv.push(0.5 + ew * 0.5, t);
      si.push(boneA, boneB, 0, 0);
      sw.push(wa, wb, 0, 0);
    }
  }

  const stride = ringN + 1;
  for (let il = 0; il < segL; il++) {
    for (let ic = 0; ic < ringN; ic++) {
      const i0 = il * stride + ic;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }

  // Cap both ends cleanly
  for (const end of [0, 1]) {
    const t = end;
    const wb = wBlend(t);
    const wa = 1 - wb;
    const center = new THREE.Vector3().lerpVectors(
      new THREE.Vector3().lerpVectors(A0, A1, 0.5),
      new THREE.Vector3().lerpVectors(B0, B1, 0.5),
      t
    );
    const cIdx = pos.length / 3;
    pos.push(center.x, center.y, center.z);
    uv.push(0.5, t);
    si.push(boneA, boneB, 0, 0);
    sw.push(wa, wb, 0, 0);
    const row = end === 0 ? 0 : segL * stride;
    for (let ic = 0; ic < ringN; ic++) {
      if (end === 0) idx.push(cIdx, row + ic, row + ic + 1);
      else idx.push(cIdx, row + ic + 1, row + ic);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  setSkinAttrs(geo, si, sw);
  geo.computeVertexNormals();
  return geo;
}

// Orthonormal basis perpendicular to axis normal
function makeOrthoFrame(normal) {
  const n = normal.clone().normalize();
  const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const u = new THREE.Vector3().crossVectors(ref, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { n, u, v };
}

// Closed fibrous sleeve / joint capsule between two elliptical rings on bones A and B
function createJointSleeve({
  centerA, normalA, rxA, ryA,
  centerB, normalB, rxB, ryB,
  boneA, boneB,
  bulge = 0.25,
  segR = 32,
  segL = 14,
  wBlend = t => smooth01(t),
  radiusMod = null
}) {
  const cA = new THREE.Vector3().fromArray(centerA);
  const cB = new THREE.Vector3().fromArray(centerB);
  const fA = makeOrthoFrame(new THREE.Vector3().fromArray(normalA));
  const fB = makeOrthoFrame(new THREE.Vector3().fromArray(normalB));

  // Align B's u/v basis with A's so sleeve never twists unnaturally
  if (fB.u.dot(fA.u) < 0) fB.u.negate();
  fB.v.crossVectors(fB.n, fB.u).normalize();

  const pos = [];
  const uv = [];
  const si = [];
  const sw = [];
  const idx = [];

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const p = new THREE.Vector3();
  const nMix = new THREE.Vector3();
  const dir = new THREE.Vector3();

  for (let il = 0; il <= segL; il++) {
    const t = il / segL;
    const wb = wBlend(t);
    const wa = 1 - wb;
    const bell = Math.sin(t * Math.PI);

    for (let ir = 0; ir <= segR; ir++) {
      const u = ir / segR;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      pA.copy(cA).addScaledVector(fA.u, ca * rxA).addScaledVector(fA.v, sa * ryA);
      pB.copy(cB).addScaledVector(fB.u, ca * rxB).addScaledVector(fB.v, sa * ryB);
      p.lerpVectors(pA, pB, t);

      // Smooth radial outward bow representing synovial cavity + capsule slack
      nMix.lerpVectors(cA, cB, t);
      dir.subVectors(p, nMix);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize();
        const mod = radiusMod ? radiusMod(ang, t) : 0;
        p.addScaledVector(dir, bulge * bell + mod);
      }

      pos.push(p.x, p.y, p.z);
      uv.push(u * 2.0, t);
      si.push(boneA, boneB, 0, 0);
      sw.push(wa, wb, 0, 0);
    }
  }

  const stride = segR + 1;
  // Guarantee outward winding regardless of whether (cB - cA) aligns with or opposes normalA
  const flipWinding = new THREE.Vector3().subVectors(cB, cA).dot(fA.n) < 0;
  for (let il = 0; il < segL; il++) {
    for (let ir = 0; ir < segR; ir++) {
      const i0 = il * stride + ir;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      if (flipWinding) idx.push(i0, i2, i1, i1, i2, i3);
      else idx.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  setSkinAttrs(geo, si, sw);
  geo.computeVertexNormals();
  return geo;
}

// Elliptical glenoid labrum fibrocartilage ring (rigidly skinned to scapula)
function createLabrumRing({ center, normal, rx, ry, tube = 0.20, bone = 2, segR = 40, segT = 14 }) {
  const c = new THREE.Vector3().fromArray(center);
  const { n, u, v } = makeOrthoFrame(new THREE.Vector3().fromArray(normal));

  const pos = [];
  const uv = [];
  const si = [];
  const sw = [];
  const idx = [];

  const cp = new THREE.Vector3();
  const radDir = new THREE.Vector3();
  const vp = new THREE.Vector3();

  for (let ir = 0; ir <= segR; ir++) {
    const su = ir / segR;
    const ang = su * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    // Subtle pear-shaped wider inferior aspect (classic glenoid anatomy)
    const pear = 1.0 - 0.12 * Math.max(0, sa);
    cp.copy(c).addScaledVector(u, ca * rx).addScaledVector(v, sa * ry * pear);
    radDir.subVectors(cp, c).normalize();

    for (let it = 0; it <= segT; it++) {
      const sv = it / segT;
      const tang = sv * Math.PI * 2;
      const ct = Math.cos(tang), st = Math.sin(tang);
      // Slightly triangular cross-section lip cradling humeral head
      const tri = tube * (1.0 + 0.18 * Math.cos(tang * 1.0 - 0.4));
      vp.copy(cp).addScaledVector(radDir, ct * tri * 0.85).addScaledVector(n, st * tri * 1.08);
      pos.push(vp.x, vp.y, vp.z);
      uv.push(su * 3.0, sv);
      si.push(bone, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
  }

  const stride = segT + 1;
  for (let ir = 0; ir < segR; ir++) {
    for (let it = 0; it < segT; it++) {
      const i0 = ir * stride + it;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  setSkinAttrs(geo, si, sw);
  geo.computeVertexNormals();
  return geo;
}

// Organic curved cushion for subacromial bursa tucked inside the subacromial roof
function createSubacromialBursaGeo() {
  const geo = new THREE.SphereGeometry(1, 32, 20);
  const p = geo.attributes.position;
  const si = [];
  const sw = [];

  const center = new THREE.Vector3(-16.42, -2.56, 1.02);
  // Orient slightly along the downward-lateral slope of the acromial arch
  const rot = new THREE.Euler(0.10, -0.18, 0.22, 'XYZ');
  const v = new THREE.Vector3();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Smooth glassy kidney-pillow shaping + gentle concave drape over humeral head
    const domeDrop = -(x * x * 0.14 + z * z * 0.12);
    v.set(
      x * 1.62,
      y * 0.30 + domeDrop * 0.45,
      z * 1.44
    );
    v.applyEuler(rot).add(center);
    p.setXYZ(i, v.x, v.y, v.z);

    // Roof follows scapula (2); slight lower blend with humerus (3) gives natural squeeze on lift
    const roofFrac = smooth01((y + 1.0) * 0.5);
    const wScap = 0.68 + 0.28 * roofFrac;
    const wHum = 1.0 - wScap;
    si.push(2, 3, 0, 0);
    sw.push(wScap, wHum, 0, 0);
  }

  setSkinAttrs(geo, si, sw);
  geo.computeVertexNormals();
  return geo;
}

// -----------------------------------------------------------------------------
// Volumetric 3D pinch-zone indicators (cc, is, sa, pm, ss, cu, ct)
// -----------------------------------------------------------------------------
const PINCH_CONFIG = [
  { key: 'cc', uniform: 'uPinchCC', radius: 1.15, phase: 0.0, fallback: { x: -6.4,  y: -3.8,  z: 5.8, w: 0 } },
  { key: 'is', uniform: 'uPinchIS', radius: 1.02, phase: 2.7, fallback: { x: -4.5,  y:  0.6,  z: 2.3, w: 0 } },
  { key: 'sa', uniform: 'uPinchSA', radius: 1.20, phase: 1.4, fallback: { x: -16.0, y: -2.5,  z: 0.8, w: 0 } },
  { key: 'pm', uniform: 'uPinchPM', radius: 1.10, phase: 0.9, fallback: { x: -12.2, y: -5.0,  z: 3.6, w: 0 } },
  { key: 'ss', uniform: 'uPinchSS', radius: 0.78, phase: 3.6, fallback: { x: -12.0, y: -2.7,  z: 1.6, w: 0 } },
  { key: 'cu', uniform: 'uPinchCU', radius: 0.92, phase: 2.1, fallback: { x: -17.2, y: -31.0, z: 1.5, w: 0 } },
  { key: 'ct', uniform: 'uPinchCT', radius: 0.85, phase: 4.3, fallback: { x: -19.5, y: -55.0, z: 5.0, w: 0 } }
];

function createPinchIndicator(name, glowSprite, baseRadius = 1.05, phase = 0) {
  const g = new THREE.Group();
  g.name = `pinch_${name}`;
  g.visible = false;
  g.renderOrder = 20;

  const ringMatA = new THREE.MeshBasicMaterial({
    color: 0xff6b24,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const ringMatB = new THREE.MeshBasicMaterial({
    color: 0xffaa38,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });

  const tubeA = Math.max(0.028, baseRadius * 0.038);
  const tubeB = Math.max(0.022, baseRadius * 0.029);
  const ringGeoA = new THREE.TorusGeometry(baseRadius, tubeA, 12, 48);
  const ringGeoB = new THREE.TorusGeometry(baseRadius * 0.72, tubeB, 12, 40);

  const ringA = new THREE.Mesh(ringGeoA, ringMatA);
  const ringB = new THREE.Mesh(ringGeoB, ringMatB);
  ringB.rotation.set(Math.PI * 0.36, 0.55, 0.18);

  const spriteMat = new THREE.SpriteMaterial({
    map: glowSprite,
    color: 0xff4c1e,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const core = new THREE.Sprite(spriteMat);
  core.scale.setScalar(baseRadius * 2.15);

  g.add(ringA, ringB, core);
  g.userData = { ringA, ringB, core, ringMatA, ringMatB, spriteMat, baseRadius, phase };
  return g;
}

const _cAmber = new THREE.Color(0xff9f24);
const _cCrimson = new THREE.Color(0xff1d18);
const _cHot = new THREE.Color(0xffdd78);
const _cAmberDark = new THREE.Color(0xc85c08);
const _cCrimsonDark = new THREE.Color(0xb80e16);
const _cHotDark = new THREE.Color(0xe67a1e);
const _tmpCol = new THREE.Color();

function readPinchArg(arg, fallbackVec4, defaultObj) {
  const fb = fallbackVec4 || defaultObj || { x: 0, y: 0, z: 0, w: 0 };
  if (!arg) {
    return { x: fb.x ?? 0, y: fb.y ?? 0, z: fb.z ?? 0, sev: fb.w ?? 0 };
  }
  if (typeof arg.w === 'number') {
    return { x: arg.x, y: arg.y, z: arg.z, sev: arg.w };
  }
  const p = arg.pos || arg.center || fb;
  const sev = arg.sev ?? arg.severity ?? fb.w ?? 0;
  return { x: p.x ?? 0, y: p.y ?? 0, z: p.z ?? 0, sev };
}

// -----------------------------------------------------------------------------
// Main builder exported for viewer.js
// -----------------------------------------------------------------------------
export function buildLigamentsAndBursa(model, raw, sharedUniforms, tex) {
  const group = new THREE.Group();
  group.name = 'shoulder_ligaments_and_bursa';

  const mats = [];
  const geos = [];

  const track = (geo, mat, name, renderOrder = 0) => {
    geos.push(geo);
    mats.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.frustumCulled = false; // GPU skinning moves vertices away from rest bounds
    mesh.renderOrder = renderOrder;
    group.add(mesh);
    return mesh;
  };

  const ligMatSolid = createLigamentMaterial(sharedUniforms, tex, {
    opacity: 0.96,
    transparent: false,
    depthWrite: true,
    tint: 0xf6f1e4,
    uvScale: [1.3, 1.0],
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5
  });
  const ligMatThin = createLigamentMaterial(sharedUniforms, tex, {
    opacity: 0.94,
    transparent: false,
    depthWrite: true,
    tint: 0xefeadd,
    uvScale: [1.1, 1.0],
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5
  });
  const labrumMat = createLigamentMaterial(sharedUniforms, tex, {
    opacity: 0.92,
    transparent: true,
    depthWrite: true,
    tint: 0xeaf2f7,
    uvScale: [1.0, 1.0],
    isLabrum: true
  });
  const capsuleMat = createLigamentMaterial(sharedUniforms, tex, {
    opacity: 0.28,
    transparent: true,
    depthWrite: false,
    tint: 0xf7f2e8,
    uvScale: [2.2, 1.2],
    isCapsule: true
  });
  const bursaMat = createBursaMaterial(sharedUniforms, tex);

  // 1. Coracoacromial ligament (broad pearlescent roof over supraspinatus tendon)
  // Anchored to exact BodyParts3D right scapula coracoid lateral border -> acromion ant-med tip
  track(createFibrousBand({
    a0: [-13.24, -3.72, 4.18],
    a1: [-13.32, -3.48, 3.05],
    b0: [-15.56, -1.62, 1.76],
    b1: [-14.58, -1.70, 0.90],
    boneA: 2, boneB: 2,
    arch: [-0.08, 0.26, 0.06],
    thick: 0.17,
    waist: 0.18,
    segL: 16, segC: 12
  }), ligMatSolid, 'Coracoacromial ligament');

  // 2a. Coracoclavicular — Conoid ligament (posterior-medial cone: coracoid base -> clavicle underside)
  track(createFibrousBand({
    a0: [-11.82, -2.52, 1.94],
    a1: [-11.98, -2.48, 1.70],
    b0: [-11.35, -1.64, 1.92],
    b1: [-12.06, -1.50, 1.74],
    boneA: 2, boneB: 1,
    arch: [0.02, 0.0, -0.05],
    thick: 0.20,
    waist: 0.10,
    segL: 12, segC: 12
  }), ligMatSolid, 'Conoid ligament');

  // 2b. Coracoclavicular — Trapezoid ligament (broad anterolateral sheet: coracoid -> clavicle)
  track(createFibrousBand({
    a0: [-12.38, -2.68, 2.38],
    a1: [-13.02, -3.02, 3.12],
    b0: [-12.14, -1.46, 1.82],
    b1: [-13.18, -1.42, 1.56],
    boneA: 2, boneB: 1,
    arch: [-0.04, 0.04, 0.10],
    thick: 0.18,
    waist: 0.12,
    segL: 14, segC: 12
  }), ligMatSolid, 'Trapezoid ligament');

  // 3a. Acromioclavicular (AC) joint capsule collar (clavicle bone 1 <-> scapula bone 2)
  track(createJointSleeve({
    centerA: [-13.86, -1.32, 0.90],
    normalA: [-0.86, -0.36, 0.04],
    rxA: 0.72, ryA: 1.22,
    centerB: [-14.72, -1.66, 0.94],
    normalB: [-0.86, -0.36, 0.04],
    rxB: 0.68, ryB: 1.16,
    boneA: 1, boneB: 2,
    bulge: 0.12,
    segR: 28, segL: 10
  }), ligMatThin, 'Acromioclavicular capsule');

  // 3b. Superior AC reinforcing ligament strap
  track(createFibrousBand({
    a0: [-13.78, -0.82, 1.38],
    a1: [-13.78, -0.86, 0.42],
    b0: [-14.82, -1.26, 1.40],
    b1: [-14.82, -1.30, 0.40],
    boneA: 1, boneB: 2,
    arch: [0.0, 0.10, 0.0],
    thick: 0.11,
    waist: 0.06,
    segL: 10, segC: 10
  }), ligMatSolid, 'Superior acromioclavicular ligament');

  // 4. Costoclavicular ligament (anterior + posterior laminae: rib1 bone 9 <-> medial clavicle 1)
  track(createFibrousBand({
    a0: [-2.65, -4.98, 7.90],
    a1: [-4.12, -4.32, 6.82],
    b0: [-2.52, -4.52, 8.00],
    b1: [-4.02, -3.76, 7.24],
    boneA: 9, boneB: 1,
    arch: [0.0, 0.0, 0.14],
    thick: 0.16,
    waist: 0.10,
    segL: 10, segC: 10
  }), ligMatSolid, 'Costoclavicular ligament (anterior)');

  track(createFibrousBand({
    a0: [-2.85, -4.95, 7.55],
    a1: [-4.38, -4.28, 6.45],
    b0: [-2.75, -4.48, 7.62],
    b1: [-4.32, -3.72, 6.86],
    boneA: 9, boneB: 1,
    arch: [0.0, 0.0, -0.10],
    thick: 0.15,
    waist: 0.08,
    segL: 10, segC: 10
  }), ligMatThin, 'Costoclavicular ligament (posterior)');

  // 5. Superior transverse scapular ligament bridging suprascapular notch right OVER the suprascapular nerve
  track(createFibrousBand({
    a0: [-11.46, -2.48, 1.30],
    a1: [-11.54, -2.46, 1.56],
    b0: [-12.48, -2.58, 1.72],
    b1: [-12.56, -2.62, 1.98],
    boneA: 2, boneB: 2,
    arch: [0.0, 0.52, -0.08],
    thick: 0.095,
    waist: 0.14,
    segL: 14, segC: 10
  }), ligMatSolid, 'Transverse scapular ligament');

  // 6a. Glenoid labrum rim (fibrocartilage lip seated around right glenoid fossa on scapula bone 2)
  const glCenter = [-14.21, -5.22, 0.72];
  const glNormal = [-0.895, 0.219, 0.388];
  track(createLabrumRing({
    center: glCenter,
    normal: glNormal,
    rx: 1.62, ry: 1.24,
    tube: 0.20,
    bone: 2,
    segR: 40, segT: 14
  }), labrumMat, 'Glenoid labrum', 2);

  // 6b. Glenohumeral joint capsule sleeve (translucent ~0.28: scapula glenoid 2 <-> humeral neck 3)
  track(createJointSleeve({
    centerA: [-14.12, -5.24, 0.68],
    normalA: glNormal,
    rxA: 1.68, ryA: 1.28,
    centerB: [-17.32, -5.65, 1.65],
    normalB: [-0.78, -0.60, 0.14],
    rxB: 2.26, ryB: 2.16,
    boneA: 2, boneB: 3,
    bulge: 0.56,
    segR: 36, segL: 16,
    wBlend: t => smooth01(Math.max(0, Math.min(1, (t - 0.06) / 0.88))),
    radiusMod: (ang, t) => {
      // Subtle IGHL/MGHL anterior-inferior thickening contour
      const bell = Math.sin(t * Math.PI);
      const antInf = Math.max(0, Math.sin(ang + 0.9)) * Math.max(0, Math.cos(ang - 0.2));
      return bell * antInf * 0.12;
    }
  }), capsuleMat, 'Glenohumeral joint capsule', 4);

  // 7. Subacromial bursa (glistening cyan synovial sac tucked beneath CA arch & acromion)
  const bursaMesh = track(
    createSubacromialBursaGeo(),
    bursaMat,
    'Subacromial bursa',
    6
  );

  // 8. Volumetric 3D pinch-zone indicators (cc, is, sa, pm, ss, cu, ct)
  const pinchGroup = new THREE.Group();
  pinchGroup.name = 'pinch_zone_indicators';
  const pinchRings = {};
  for (const cfg of PINCH_CONFIG) {
    const ind = createPinchIndicator(cfg.key, tex.glowSprite, cfg.radius, cfg.phase);
    pinchRings[cfg.key] = ind;
    pinchGroup.add(ind);
  }
  group.add(pinchGroup);

  let lastLightBlend = false;
  let lastXrayBlend = false;

  function updatePinch(key, data, time, pulse, show, isLight) {
    const g = pinchRings[key];
    if (!g) return;
    const sev = Math.max(0, Math.min(1, data.sev || 0));
    if (!show || sev < 0.12) {
      g.visible = false;
      return;
    }
    g.visible = true;
    g.position.set(data.x, data.y, data.z);

    const { ringA, ringB, core, ringMatA, ringMatB, spriteMat, baseRadius, phase } = g.userData;
    const tNorm = Math.max(0, Math.min(1, (sev - 0.12) / 0.88));
    const wave = 0.5 + 0.5 * Math.sin(time * (4.2 + sev * 4.5) + phase);
    const breathe = 0.90 + 0.24 * wave * pulse + tNorm * 0.18;

    g.scale.setScalar(breathe);
    ringA.rotation.x = Math.sin(time * 0.9 + phase * 0.55) * 0.35 + 0.45;
    ringA.rotation.y = time * (0.55 + sev * 0.45) + phase * 0.3;
    ringB.rotation.z = -time * (0.72 + sev * 0.55) - phase * 0.4;

    if (isLight) {
      _tmpCol.copy(_cAmberDark).lerp(_cCrimsonDark, Math.pow(tNorm, 0.85));
      ringMatA.color.copy(_tmpCol);
      ringMatB.color.copy(_tmpCol).lerp(_cHotDark, 0.35);
      spriteMat.color.copy(_tmpCol);
    } else {
      _tmpCol.copy(_cAmber).lerp(_cCrimson, Math.pow(tNorm, 0.85));
      ringMatA.color.copy(_tmpCol);
      ringMatB.color.copy(_tmpCol).lerp(_cHot, 0.35);
      spriteMat.color.copy(_tmpCol);
    }

    const alphaBoost = 0.30 + 0.56 * tNorm + 0.18 * wave * pulse;
    const lightFade = isLight ? 0.82 : 1.0;
    ringMatA.opacity = Math.min(0.95, alphaBoost * 0.92 * lightFade);
    ringMatB.opacity = Math.min(0.82, alphaBoost * 0.65 * lightFade);
    spriteMat.opacity = Math.min(0.72, (0.20 + 0.42 * tNorm) * (0.75 + 0.25 * wave * pulse) * (isLight ? 0.52 : 1.0));
    core.scale.setScalar(baseRadius * (1.85 + 0.65 * tNorm));
  }

  function update(state = {}) {
    const time = state.time ?? sharedUniforms.uTime?.value ?? 0;
    const pulse = state.pulse ?? sharedUniforms.uPulse?.value ?? 0.7;
    const showPinchZones = state.showPinchZones !== false;
    const lookMode = state.lookMode ?? sharedUniforms.uLookMode?.value ?? 0;
    const isLight = Math.abs(lookMode - 1) < 0.4;
    const isXray = lookMode >= 1.5;

    if (isXray !== lastXrayBlend) {
      lastXrayBlend = isXray;
      ligMatSolid.transparent = isXray;
      ligMatSolid.depthWrite = !isXray;
      ligMatSolid.needsUpdate = true;
      ligMatThin.transparent = isXray;
      ligMatThin.depthWrite = !isXray;
      ligMatThin.needsUpdate = true;
    }

    if (isLight !== lastLightBlend) {
      lastLightBlend = isLight;
      const blendMode = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
      for (const cfg of PINCH_CONFIG) {
        const ud = pinchRings[cfg.key].userData;
        ud.ringMatA.blending = blendMode;
        ud.ringMatB.blending = blendMode;
        ud.spriteMat.blending = blendMode;
        ud.ringMatA.needsUpdate = true;
        ud.ringMatB.needsUpdate = true;
        ud.spriteMat.needsUpdate = true;
      }
    }

    let saSevFallback = 0;
    for (const cfg of PINCH_CONFIG) {
      const fb = sharedUniforms[cfg.uniform]?.value || cfg.fallback;
      const resolved = readPinchArg(state[cfg.key], fb, cfg.fallback);
      if (cfg.key === 'sa') saSevFallback = resolved.sev;
      updatePinch(cfg.key, resolved, time, pulse, showPinchZones, isLight);
    }

    // Subacromial bursa inflammation follows saSev
    const saInflame = Math.max(0, Math.min(1, state.saSev ?? saSevFallback ?? 0));
    bursaMat.userData.u.uInflame.value = saInflame;
  }

  group.userData.dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const cfg of PINCH_CONFIG) {
      const ud = pinchRings[cfg.key].userData;
      ud.ringA.geometry.dispose();
      ud.ringB.geometry.dispose();
      ud.ringMatA.dispose();
      ud.ringMatB.dispose();
      ud.spriteMat.dispose();
    }
  };

  return { group, bursaMesh, pinchRings, update };
}

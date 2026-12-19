// shaders.js: GPU 9-bone Linear Blend Skinning + deep linear PBR anatomical materials.
import * as THREE from 'three';

export const BONE_COUNT = 9; // 0 thorax, 1 clav, 2 scap, 3 hum, 4 forearm/hand, 5 C7-C6, 6 C5-C4, 7 C3-C1, 8 skull/brain

const SKIN_DECL = /* glsl */ `
attribute vec4 aSkinIdx;
attribute vec4 aSkinWgt;
uniform mat4 uBone[${BONE_COUNT}];
uniform mat3 uBoneN[${BONE_COUNT}];
uniform float uBulge;
uniform vec3 uFiberAxis;
uniform vec3 uPartCenter;
uniform float uPartSpan;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
varying float vMidMask;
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
vRestNorm = normalize(origN + vec3(1e-6));
float axDist = abs(dot(position - uPartCenter, uFiberAxis)) / max(uPartSpan, 0.5);
vMidMask = smoothstep(1.0, 0.25, axDist);
objectNormal = normalize(skinN * origN + vec3(1e-6));
`;

const SKIN_VERT_POS = /* glsl */ `
vec3 restP = transformed + vRestNorm * (uBulge * vMidMask);
vec4 skinnedP = skinM * vec4(restP, 1.0);
transformed = skinnedP.xyz;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal + vec3(1e-6));
`;

// Derivative bump perturbation helper (WebGL2/GLSL safe, negated vViewPosition for true tangent space)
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

vec3 triplanar(sampler2D tex, vec3 p, vec3 n, float freq) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= max(dot(w, vec3(1.0)), 1e-5);
  return texture2D(tex, p.yz * freq).rgb * w.x
       + texture2D(tex, p.xz * freq).rgb * w.y
       + texture2D(tex, p.xy * freq).rgb * w.z;
}

vec3 fiberSample(sampler2D tex, vec3 p, vec3 n, vec3 ax, float fAcross, float fAlong) {
  vec3 ref = abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(ax, ref));
  vec3 t2 = normalize(cross(ax, t1));
  float u1 = dot(p, t1) * fAcross;
  float u2 = dot(p, t2) * fAcross;
  float v = dot(p, ax) * fAlong;
  float w1 = abs(dot(n, t1));
  float w2 = abs(dot(n, t2));
  float wSum = max(w1 + w2, 1e-4);
  return (texture2D(tex, vec2(u2, v)).rgb * w1 + texture2D(tex, vec2(u1, v)).rgb * w2) / wSum;
}
`;

export function makeSharedUniforms(boneMats, boneNormMats) {
  return {
    uBone: { value: boneMats },
    uBoneN: { value: boneNormMats },
    uTime: { value: 0 },
    uPulse: { value: 0.7 },
    uPinchCC: { value: new THREE.Vector4(-6.4, -3.8, 5.8, 0) },
    uPinchIS: { value: new THREE.Vector4(-4.5, 0.6, 2.3, 0) },
    uPinchSA: { value: new THREE.Vector4(-16.0, -2.5, 0.8, 0) },
    uBrainGlow: { value: new THREE.Vector3(0, 0, 0) },
    uS1Pos: { value: new THREE.Vector3(5.6, 23.4, 0.6) },
    uM1Pos: { value: new THREE.Vector3(5.0, 23.6, 2.0) },
    uThlPos: { value: new THREE.Vector3(1.3, 19.1, 1.9) }
  };
}

function attachSkinVertex(shader, uniforms) {
  shader.uniforms.uBone = uniforms.uBone;
  shader.uniforms.uBoneN = uniforms.uBoneN;
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uPulse = uniforms.uPulse;
  shader.uniforms.uBulge = uniforms.uBulge;
  shader.uniforms.uFiberAxis = uniforms.uFiberAxis;
  shader.uniforms.uPartCenter = uniforms.uPartCenter;
  shader.uniforms.uPartSpan = uniforms.uPartSpan;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${SKIN_DECL}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SKIN_VERT_NORM}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SKIN_VERT_POS}`);
}

export function createBoneMaterial(shared, tex, { faded = false } = {}) {
  const localU = {
    ...shared,
    uTex: { value: tex.boneTex },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: faded ? 0.14 : 1.0 },
    uHighlight: { value: 0 },
    uIsCartilage: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: faded ? 0.72 : 0.56,
    metalness: 0.0,
    clearcoat: faded ? 0 : 0.16,
    clearcoatRoughness: 0.48,
    transparent: faded,
    opacity: faded ? 0.14 : 1.0,
    depthWrite: !faded,
    side: THREE.FrontSide
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, {
      uTex: localU.uTex, uAlpha: localU.uAlpha, uHighlight: localU.uHighlight, uIsCartilage: localU.uIsCartilage
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uHighlight;
uniform float uIsCartilage;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 bs = triplanar(uTex, vRestPos, vRestNorm, 0.20);
  vec3 bf = triplanar(uTex, vRestPos, vRestNorm, 0.62);
  float hBone = bs.r * 0.68 + bf.r * 0.32;
  float pore = bs.g * 0.6 + bf.g * 0.4;
  float stain = bs.b;
  // Deep linear-space aged anatomical ivory with warm trabecular ochre recesses
  vec3 cBone = mix(vec3(0.28, 0.21, 0.14), vec3(0.64, 0.54, 0.41), hBone);
  cBone = mix(cBone, vec3(0.38, 0.29, 0.19), stain * 0.35);
  cBone *= (1.0 - pore * 0.32);
  // Subtle blue-grey hyaline cartilage for costal cartilage & intervertebral discs
  vec3 cCart = mix(vec3(0.18, 0.27, 0.33), vec3(0.46, 0.56, 0.62), hBone);
  diffuseColor.rgb = mix(cBone, cCart, uIsCartilage);
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  float bR = triplanar(uTex, vRestPos, vRestNorm, 0.26).r;
  roughnessFactor = mix(mix(0.44, 0.72, 1.0 - bR), 0.26, uIsCartilage);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  float bh = triplanar(uTex, vRestPos, vRestNorm, 0.28).r * 0.7 + triplanar(uTex, vRestPos, vRestNorm, 0.75).r * 0.3;
  normal = perturbBump(normal, vViewPosition, bh, 0.048);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * (0.025 + 0.055 * fres);
  totalEmissiveRadiance += vec3(0.95, 0.70, 0.28) * uHighlight * (0.20 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_bone_v2_${faded ? 'f' : 's'}`;
  return mat;
}

export function createMuscleMaterial(shared, tex, { fiberAxis, center, span, superficial = false }) {
  const localU = {
    ...shared,
    uTex: { value: tex.muscleTex },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3().fromArray(fiberAxis || [0, 1, 0]).normalize() },
    uPartCenter: { value: center.clone() },
    uPartSpan: { value: Math.max(span, 1.5) },
    uActive: { value: 0.35 },
    uAlpha: { value: 1.0 },
    uHighlight: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: 0.26,
    clearcoatRoughness: 0.38,
    sheen: 0.16,
    sheenRoughness: 0.62,
    sheenColor: new THREE.Color(0xc96862),
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
    side: THREE.DoubleSide
  });
  mat.userData.u = localU;
  mat.userData.superficial = superficial;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, {
      uTex: localU.uTex, uActive: localU.uActive, uAlpha: localU.uAlpha, uHighlight: localU.uHighlight
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uActive;
uniform float uPulse;
uniform float uTime;
uniform float uAlpha;
uniform float uHighlight;
uniform vec3 uFiberAxis;
uniform vec3 uPartCenter;
uniform float uPartSpan;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  // Silky sculptural muscle striations aligned cleanly along real SVD fiber axis
  vec3 mf = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.30, 0.11);
  vec3 mf2 = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.62, 0.22);
  float striation = mf.r * 0.72 + mf2.r * 0.28;
  float fascia = mf.g * 0.68 + mf2.g * 0.32;
  float mottle = mf.b;

  // Tendon/aponeurosis blend toward muscle origin & insertion ends
  float endT = abs(dot(vRestPos - uPartCenter, uFiberAxis)) / max(uPartSpan, 0.5);
  float tendon = smoothstep(0.70, 0.99, endT) * 0.68;

  // Deep linear-space anatomical skeletal muscle colors:
  //   underactive (<0.24): muted desaturated plum-rose
  //   calm/relaxed (~0.35): rich healthy ruby-terracotta
  //   working hard (>0.65): vivid saturated arterial crimson
  vec3 cOff  = mix(vec3(0.085, 0.052, 0.058), vec3(0.21, 0.135, 0.14), striation);
  vec3 cCalm = mix(vec3(0.11, 0.016, 0.016),  vec3(0.32, 0.068, 0.056), striation);
  vec3 cHot  = mix(vec3(0.22, 0.008, 0.010),  vec3(0.58, 0.036, 0.028), striation);

  float tCalm = smoothstep(0.08, 0.40, uActive);
  float tHot = smoothstep(0.46, 0.92, uActive);
  vec3 mCol = mix(cOff, cCalm, tCalm);
  mCol = mix(mCol, cHot, tHot);
  // Subtle silvery epimysium collagen streaks between fascicle bundles
  mCol = mix(mCol, vec3(0.42, 0.28, 0.25), fascia * (0.28 - 0.12 * tHot));
  mCol *= mix(0.84, 1.12, mottle);
  // Pearlescent warm ivory tendon ends
  vec3 cTendon = mix(vec3(0.38, 0.31, 0.24), vec3(0.66, 0.57, 0.46), striation);
  diffuseColor.rgb = mix(mCol, cTendon, tendon);
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  vec3 mr = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.32, 0.11);
  float endTR = abs(dot(vRestPos - uPartCenter, uFiberAxis)) / max(uPartSpan, 0.5);
  float tendonR = smoothstep(0.70, 0.99, endTR);
  float wet = mix(0.54, 0.30, uActive * 0.65 + mr.g * 0.35);
  roughnessFactor = mix(wet, 0.28, tendonR * 0.6);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  float mh = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.32, 0.11).r * 0.72
           + fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.68, 0.24).r * 0.28;
  normal = perturbBump(normal, vViewPosition, mh, 0.045);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 2.6);
  float sss = pow(max(0.0, dot(normalize(vWNorm), vec3(-0.35, 0.25, 0.9)) * 0.5 + 0.5), 2.2);
  totalEmissiveRadiance += diffuseColor.rgb * (0.04 + 0.11 * fres + 0.04 * sss);
  float heat = smoothstep(0.52, 1.0, uActive);
  float wave = 0.72 + 0.28 * sin(uTime * 3.8 + dot(vRestPos, uFiberAxis) * 0.55);
  totalEmissiveRadiance += vec3(0.68, 0.04, 0.03) * heat * heat * (0.28 + 0.28 * uPulse * wave);
  totalEmissiveRadiance += vec3(0.95, 0.68, 0.24) * uHighlight * (0.22 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_muscle_v2';
  return mat;
}

export function createNerveMaterial(shared, tex, { isCord = false } = {}) {
  const localU = {
    ...shared,
    uTex: { value: tex.nerveTex },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uStretch: { value: 0 },
    uAlpha: { value: 1.0 },
    uHighlight: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.28,
    metalness: 0.0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    sheen: 0.22,
    sheenColor: new THREE.Color(0xffe088),
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
    side: THREE.FrontSide
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, {
      uTex: localU.uTex, uStretch: localU.uStretch, uAlpha: localU.uAlpha, uHighlight: localU.uHighlight,
      uPinchCC: localU.uPinchCC, uPinchIS: localU.uPinchIS, uPinchSA: localU.uPinchSA
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uTime;
uniform float uPulse;
uniform float uStretch;
uniform float uAlpha;
uniform float uHighlight;
uniform vec4 uPinchCC;
uniform vec4 uPinchIS;
uniform vec4 uPinchSA;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 nf = triplanar(uTex, vRestPos, vRestNorm, 0.52);
  float fasc = nf.r;
  float dCC = length(vWPos - uPinchCC.xyz);
  float dIS = length(vWPos - uPinchIS.xyz);
  float dSA = length(vWPos - uPinchSA.xyz);
  float pCC = exp(-dCC * dCC / 7.5) * uPinchCC.w;
  float pIS = exp(-dIS * dIS / 6.0) * uPinchIS.w;
  float pSA = exp(-dSA * dSA / 6.5) * uPinchSA.w;
  float localPinch = clamp(pCC + pIS + pSA, 0.0, 1.0);
  float armMask = smoothstep(8.0, -5.0, vRestPos.y) * smoothstep(-2.5, -6.0, vRestPos.x);
  float irr = clamp(localPinch + uStretch * 0.65 * armMask, 0.0, 1.0);

  vec3 cCalm = ${isCord ? 'mix(vec3(0.38, 0.33, 0.21), vec3(0.72, 0.64, 0.45), fasc)' : 'mix(vec3(0.45, 0.30, 0.025), vec3(0.88, 0.65, 0.10), fasc)'};
  vec3 cHot = mix(vec3(0.82, 0.12, 0.02), vec3(1.0, 0.34, 0.04), fasc);
  vec3 cCrit = vec3(1.0, 0.06, 0.04);
  vec3 col = mix(cCalm, cHot, smoothstep(0.08, 0.72, irr));
  col = mix(col, cCrit, smoothstep(0.45, 1.0, localPinch));
  diffuseColor.rgb = col;
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  float nh = triplanar(uTex, vRestPos, vRestNorm, 0.65).r;
  normal = perturbBump(normal, vViewPosition, nh, 0.05);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 2.2);
  float dCC = length(vWPos - uPinchCC.xyz);
  float dIS = length(vWPos - uPinchIS.xyz);
  float dSA = length(vWPos - uPinchSA.xyz);
  float localPinch = clamp(
    exp(-dCC * dCC / 6.5) * uPinchCC.w +
    exp(-dIS * dIS / 5.5) * uPinchIS.w +
    exp(-dSA * dSA / 6.0) * uPinchSA.w, 0.0, 1.0);
  float armMask = smoothstep(8.0, -5.0, vRestPos.y) * smoothstep(-2.5, -6.0, vRestPos.x);
  float tingle = 0.5 + 0.5 * sin(vRestPos.y * 1.4 + uTime * 9.5 - vRestPos.x * 0.9);
  totalEmissiveRadiance += diffuseColor.rgb * (0.18 + 0.24 * fres);
  totalEmissiveRadiance += vec3(1.15, 0.22, 0.04) * localPinch * (0.75 + 0.55 * uPulse + 0.35 * tingle);
  totalEmissiveRadiance += vec3(0.95, 0.36, 0.04) * uStretch * armMask * (0.20 + 0.30 * tingle);
  totalEmissiveRadiance += vec3(1.0, 0.92, 0.55) * uHighlight * (0.35 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_nerve_v2_${isCord ? 'c' : 'n'}`;
  return mat;
}

export function createVesselMaterial(shared, tex, { isVein = false } = {}) {
  const localU = {
    ...shared,
    uTex: { value: tex.nerveTex },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: 1.0 },
    uHighlight: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.0,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    transparent: false,
    opacity: 1.0,
    depthWrite: true
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, { uTex: localU.uTex, uAlpha: localU.uAlpha, uHighlight: localU.uHighlight });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uTime;
uniform float uAlpha;
uniform float uHighlight;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 vt = triplanar(uTex, vRestPos, vRestNorm, 0.42);
  vec3 cArt = mix(vec3(0.22, 0.006, 0.009), vec3(0.56, 0.025, 0.024), vt.r);
  vec3 cVein = mix(vec3(0.014, 0.052, 0.21), vec3(0.055, 0.165, 0.44), vt.r);
  diffuseColor.rgb = ${isVein ? 'cVein' : 'cArt'};
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 2.4);
  ${isVein ? 'float beat = 0.0;' : 'float beat = pow(max(0.0, sin(uTime * 6.4 + vRestPos.y * 0.25)), 6.0) * 0.16;'}
  totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.14 * fres + beat);
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.42) * uHighlight * 0.35;
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_vessel_v2_${isVein ? 'v' : 'a'}`;
  return mat;
}

export function createBrainMaterial(shared, tex) {
  const localU = {
    ...shared,
    uTex: { value: tex.boneTex },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: 0.78 },
    uHighlight: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.0,
    clearcoat: 0.28,
    clearcoatRoughness: 0.35,
    transparent: true,
    opacity: 0.78,
    depthWrite: true
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, {
      uTex: localU.uTex, uAlpha: localU.uAlpha, uHighlight: localU.uHighlight,
      uBrainGlow: localU.uBrainGlow, uS1Pos: localU.uS1Pos, uM1Pos: localU.uM1Pos, uThlPos: localU.uThlPos
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uHighlight;
uniform vec3 uBrainGlow;
uniform vec3 uS1Pos;
uniform vec3 uM1Pos;
uniform vec3 uThlPos;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 bn = triplanar(uTex, vRestPos, vRestNorm, 0.35);
  float sulc = smoothstep(0.30, 0.72, bn.b);
  diffuseColor.rgb = mix(vec3(0.24, 0.11, 0.12), vec3(0.55, 0.34, 0.33), sulc);
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 2.5);
  float dS1 = length(vRestPos - uS1Pos);
  float dM1 = length(vRestPos - uM1Pos);
  float dThl = length(vRestPos - uThlPos);
  totalEmissiveRadiance += diffuseColor.rgb * (0.04 + 0.10 * fres);
  totalEmissiveRadiance += vec3(0.14, 0.78, 1.0) * exp(-dS1 * dS1 / 4.2) * uBrainGlow.x * 1.1;
  totalEmissiveRadiance += vec3(1.0, 0.24, 0.08) * exp(-dS1 * dS1 / 5.0) * uBrainGlow.y * 1.3;
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.22) * exp(-dM1 * dM1 / 4.2) * uBrainGlow.z * 1.0;
  totalEmissiveRadiance += vec3(0.60, 0.36, 1.0) * exp(-dThl * dThl / 3.8) * max(uBrainGlow.x, uBrainGlow.y) * 0.7;
  totalEmissiveRadiance += vec3(1.0, 0.78, 0.35) * uHighlight * 0.35;
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_brain_v2';
  return mat;
}

export function createSkinMaterial(shared) {
  const localU = {
    ...shared,
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: 0.10 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xdcb4a4),
    roughness: 0.55,
    metalness: 0.0,
    transparent: true,
    opacity: 0.10,
    depthWrite: false,
    side: THREE.FrontSide
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    attachSkinVertex(shader, localU);
    Object.assign(shader.uniforms, { uAlpha: localU.uAlpha });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform float uAlpha;
varying vec3 vRestPos;
varying vec3 vWPos;
varying vec3 vWNorm;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 2.5);
  diffuseColor.rgb = mix(vec3(0.55, 0.38, 0.34), vec3(0.85, 0.72, 0.66), fres);
  diffuseColor.a = uAlpha * (0.14 + 0.92 * fres);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 3.0);
  totalEmissiveRadiance += vec3(0.82, 0.66, 0.60) * fres * uAlpha * 0.55;
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_skin_v2';
  return mat;
}

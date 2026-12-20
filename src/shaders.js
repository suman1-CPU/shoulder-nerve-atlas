// shaders.js: GPU 10-bone Linear Blend Skinning + deep linear PBR anatomical materials
// with 7 double-crush tunnels, Studio/Atlas/X-Ray look modes, TOS modes, and 3D dermatomes.
import * as THREE from 'three';

export const BONE_COUNT = 10; // 0 thorax, 1 clav, 2 scap, 3 hum, 4 forearm/hand, 5 C7-C6, 6 C5-C4, 7 C3-C1, 8 skull/brain, 9 upper rib-1

const SKIN_DECL = /* glsl */ `
attribute vec4 aSkinIdx;
attribute vec4 aSkinWgt;
uniform mat4 uBone[${BONE_COUNT}];
uniform mat3 uBoneN[${BONE_COUNT}];
uniform float uTime;
uniform float uPulse;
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
vMidMask = smoothstep(0.84, 0.22, axDist);
objectNormal = normalize(skinN * origN + vec3(1e-6));
`;

const SKIN_VERT_POS_BASE = /* glsl */ `
vec3 restP = transformed + vRestNorm * (uBulge * vMidMask);
`;

const SKIN_VERT_POS_END = /* glsl */ `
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

// Whiteout triplanar tangent-space normal blending (rest/object space, zero dFdx/dFdy blocks)
vec3 triplanarNormal(sampler2D nTex, vec3 p, vec3 n, float freq, float strength) {
  vec3 nn = normalize(n + vec3(1e-6));
  vec3 w = pow(abs(nn), vec3(4.0));
  w /= max(dot(w, vec3(1.0)), 1e-5);
  vec3 tX = texture2D(nTex, p.yz * freq).xyz * 2.0 - 1.0;
  vec3 tY = texture2D(nTex, p.xz * freq).xyz * 2.0 - 1.0;
  vec3 tZ = texture2D(nTex, p.xy * freq).xyz * 2.0 - 1.0;
  tX.xy *= strength;
  tY.xy *= strength;
  tZ.xy *= strength;
  vec3 nX = vec3(tX.xy + nn.yz, abs(tX.z) * nn.x);
  vec3 nY = vec3(tY.xy + nn.xz, abs(tY.z) * nn.y);
  vec3 nZ = vec3(tZ.xy + nn.xy, abs(tZ.z) * nn.z);
  return normalize(nX.zxy * w.x + nY.xzy * w.y + nZ.xyz * w.z + vec3(1e-6));
}

// Fiber-aligned Whiteout triplanar normal blending for skeletal muscle fascicles
vec3 fiberNormal(sampler2D nTex, vec3 p, vec3 n, vec3 ax, float fAcross, float fAlong, float strength) {
  vec3 nn = normalize(n + vec3(1e-6));
  vec3 ref = abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(ax, ref));
  vec3 t2 = normalize(cross(ax, t1));
  vec3 pf = vec3(dot(p, t1), dot(p, t2), dot(p, ax));
  vec3 nf = vec3(dot(nn, t1), dot(nn, t2), dot(nn, ax));
  vec3 w = pow(abs(nf), vec3(4.0));
  w /= max(dot(w, vec3(1.0)), 1e-5);
  vec3 tX = texture2D(nTex, vec2(pf.y * fAcross, pf.z * fAlong)).xyz * 2.0 - 1.0;
  vec3 tY = texture2D(nTex, vec2(pf.x * fAcross, pf.z * fAlong)).xyz * 2.0 - 1.0;
  vec3 tZ = texture2D(nTex, vec2(pf.x * fAcross, pf.y * fAcross)).xyz * 2.0 - 1.0;
  tX.xy *= strength;
  tY.xy *= strength;
  tZ.xy *= strength;
  vec3 nX = vec3(tX.xy + nf.yz, abs(tX.z) * nf.x);
  vec3 nY = vec3(tY.xy + nf.xz, abs(tY.z) * nf.y);
  vec3 nZ = vec3(tZ.xy + nf.xy, abs(tZ.z) * nf.z);
  vec3 no = normalize(nX.zxy * w.x + nY.xzy * w.y + nZ.xyz * w.z + vec3(1e-6));
  return normalize(t1 * no.x + t2 * no.y + ax * no.z + vec3(1e-6));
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
    // 7 double-crush nerve/outlet tunnels (xyz world rest/live position, w compression 0..1)
    uPinchCC: { value: new THREE.Vector4(-6.4, -3.8, 5.8, 0) },   // Costoclavicular space
    uPinchIS: { value: new THREE.Vector4(-4.5, 0.6, 2.3, 0) },    // Interscalene triangle
    uPinchSA: { value: new THREE.Vector4(-16.0, -2.5, 0.8, 0) },  // Subacromial space
    uPinchPM: { value: new THREE.Vector4(-12.5, -4.5, 4.0, 0) },  // Subcoracoid / pectoralis minor space
    uPinchSS: { value: new THREE.Vector4(-12.0, -2.2, 1.5, 0) },  // Suprascapular notch
    uPinchCU: { value: new THREE.Vector4(-19.5, -32.4, -0.2, 0) }, // Cubital tunnel (elbow)
    uPinchCT: { value: new THREE.Vector4(-21.0, -55.0, 6.0, 0) }, // Carpal tunnel (wrist)
    // Brain somatotopy hotspots
    uBrainGlow: { value: new THREE.Vector3(0, 0, 0) },
    uS1Pos: { value: new THREE.Vector3(5.6, 23.4, 0.6) },
    uM1Pos: { value: new THREE.Vector3(5.0, 23.6, 2.0) },
    uThlPos: { value: new THREE.Vector3(1.3, 19.1, 1.9) },
    // Visual look & diagnostic modes
    uLookMode: { value: 0 },    // 0 Studio Dark, 1 Atlas Light parchment, 2 Diagnostic X-Ray
    uTosMode: { value: 0 },     // 0 Neurogenic, 1 Venous congestion, 2 Arterial drop
    uDermMode: { value: 0 },    // 0 off, 1 C5, 2 C6, 3 C7, 4 C8, 5 T1, 6 Median, 7 Ulnar, 8 Radial
    uRefZone: { value: new THREE.Vector4(0, 0, 0, 0) }, // xyz rest pos, w radius cm
    uArmSideHint: { value: 0 }  // 0..1 congestion/pallor tint intensity on arm skin
  };
}

function attachSkinVertex(shader, uniforms, { extraVertDecl = '', extraVertPos = '', afterSkinPos = '' } = {}) {
  shader.uniforms.uBone = uniforms.uBone;
  shader.uniforms.uBoneN = uniforms.uBoneN;
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uPulse = uniforms.uPulse;
  shader.uniforms.uBulge = uniforms.uBulge;
  shader.uniforms.uFiberAxis = uniforms.uFiberAxis;
  shader.uniforms.uPartCenter = uniforms.uPartCenter;
  shader.uniforms.uPartSpan = uniforms.uPartSpan;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${SKIN_DECL}\n${extraVertDecl}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SKIN_VERT_NORM}`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${SKIN_VERT_POS_BASE}\n${extraVertPos}\n${SKIN_VERT_POS_END}\n${afterSkinPos}`
    );
}

export function createBoneMaterial(shared, tex, { faded = false } = {}) {
  const localU = {
    ...shared,
    uTex: { value: tex.boneTex },
    uNormalTex: { value: tex.boneNormal },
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
    attachSkinVertex(shader, localU, {
      extraVertDecl: /* glsl */ `
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;`,
      afterSkinPos: /* glsl */ `{
  mat3 skinToView = normalMatrix * skinN;
  vSkinVX = skinToView[0];
  vSkinVY = skinToView[1];
  vSkinVZ = skinToView[2];
}`
    });
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uNormalTex: localU.uNormalTex,
      uAlpha: localU.uAlpha,
      uHighlight: localU.uHighlight,
      uIsCartilage: localU.uIsCartilage,
      uLookMode: localU.uLookMode
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform sampler2D uNormalTex;
uniform float uAlpha;
uniform float uHighlight;
uniform float uIsCartilage;
uniform float uLookMode;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 bs = triplanar(uTex, vRestPos, vRestNorm, 0.20);
  vec3 bf = triplanar(uTex, vRestPos, vRestNorm, 0.62);
  float hBone = bs.r * 0.68 + bf.r * 0.32;
  float pore = bs.g * 0.6 + bf.g * 0.4;
  float stain = bs.b;

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);

  // Studio Dark: deep linear-space aged anatomical ivory with warm trabecular ochre recesses
  vec3 cBoneDark = mix(vec3(0.28, 0.21, 0.14), vec3(0.64, 0.54, 0.41), hBone);
  cBoneDark = mix(cBoneDark, vec3(0.38, 0.29, 0.19), stain * 0.35);
  cBoneDark *= (1.0 - pore * 0.32);

  // Atlas Light: crisp warm museum ivory with deeper recess contrast for parchment backdrop
  vec3 cBoneLight = mix(vec3(0.29, 0.21, 0.13), vec3(0.76, 0.67, 0.54), hBone);
  cBoneLight = mix(cBoneLight, vec3(0.32, 0.23, 0.14), stain * 0.45);
  cBoneLight *= (1.0 - pore * 0.42);

  // Diagnostic X-Ray: dark radiographic trabecular interior (cortical rim lit in emissive)
  vec3 cBoneXray = mix(vec3(0.035, 0.08, 0.12), vec3(0.16, 0.28, 0.36), hBone);
  cBoneXray *= (1.0 - pore * 0.25);

  vec3 cBone = mix(mix(cBoneDark, cBoneLight, isLight), cBoneXray, isXray);

  // Hyaline cartilage (costal cartilage & intervertebral discs)
  vec3 cCartBase = mix(vec3(0.18, 0.27, 0.33), vec3(0.46, 0.56, 0.62), hBone);
  vec3 cCartLight = mix(vec3(0.22, 0.34, 0.42), vec3(0.56, 0.67, 0.74), hBone);
  vec3 cCartXray = mix(vec3(0.02, 0.06, 0.09), vec3(0.09, 0.18, 0.24), hBone);
  vec3 cCart = mix(mix(cCartBase, cCartLight, isLight), cCartXray, isXray);

  vec3 VwC = normalize(cameraPosition - vWPos);
  float ndvC = max(dot(normalize(vWNorm), VwC), 0.0);
  float fresXC = pow(clamp(1.0 - ndvC, 0.0, 1.0), 1.65);
  float xrayAlpha = ${faded ? 'mix(0.06, 0.28, fresXC)' : 'mix(0.20, 0.88, fresXC)'};

  diffuseColor.rgb = mix(cBone, cCart, uIsCartilage);
  diffuseColor.a = mix(diffuseColor.a * uAlpha, xrayAlpha, isXray);
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  float bR = triplanar(uTex, vRestPos, vRestNorm, 0.26).r;
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float rBone = mix(0.44, 0.72, 1.0 - bR);
  rBone = mix(rBone, mix(0.50, 0.78, 1.0 - bR), isLight);
  rBone = mix(rBone, 0.32, isXray);
  roughnessFactor = mix(rBone, mix(0.26, 0.22, isXray), uIsCartilage);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  vec3 nObj = triplanarNormal(uNormalTex, vRestPos, vRestNorm, 0.24, 0.38);
  vec3 nView = normalize(mat3(vSkinVX, vSkinVY, vSkinVZ) * nObj + vec3(1e-6));
  #ifdef DOUBLE_SIDED
    nView *= faceDirection;
  #endif
  normal = nView;
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float ndv = max(dot(normalize(vWNorm), Vw), 0.0);
  float fres = pow(clamp(1.0 - ndv, 0.0, 1.0), 3.0);
  float fresX = pow(clamp(1.0 - ndv, 0.0, 1.0), 1.65);

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);

  vec3 emStd = diffuseColor.rgb * (0.025 + 0.055 * fres);
  vec3 emLight = diffuseColor.rgb * (0.01 + 0.015 * fres);
  // Radiographic glowing bone silhouette: ghostly blue-white cortical edges over dark interior
  float trab = triplanar(uTex, vRestPos, vRestNorm, 0.24).r;
  float xFade = ${faded ? '0.45' : '1.0'};
  vec3 xCore = vec3(0.18, 0.38, 0.50) * (0.08 + 0.14 * trab) * (1.0 - uIsCartilage * 0.45);
  vec3 xEdge = vec3(0.62, 0.88, 1.0) * (0.12 + 0.88 * fresX) * (1.0 - uIsCartilage * 0.30);
  vec3 emXray = (xCore + xEdge) * xFade;

  totalEmissiveRadiance += mix(mix(emStd, emLight, isLight), emXray, isXray);
  totalEmissiveRadiance += vec3(0.95, 0.70, 0.28) * uHighlight * (0.20 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_bone_v5_${faded ? 'f' : 's'}`;
  return mat;
}

export function createMuscleMaterial(shared, tex, { fiberAxis, center, span, superficial = false }) {
  const localU = {
    ...shared,
    uTex: { value: tex.muscleTex },
    uNormalTex: { value: tex.muscleNormal },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3().fromArray(fiberAxis || [0, 1, 0]).normalize() },
    uPartCenter: { value: center.clone() },
    uPartSpan: { value: Math.max(span, 1.5) },
    uActive: { value: 0.35 },
    uOverload: { value: 0 },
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
    attachSkinVertex(shader, localU, {
      extraVertDecl: /* glsl */ `
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;`,
      afterSkinPos: /* glsl */ `{
  mat3 skinToView = normalMatrix * skinN;
  vSkinVX = skinToView[0];
  vSkinVY = skinToView[1];
  vSkinVZ = skinToView[2];
}`
    });
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uNormalTex: localU.uNormalTex,
      uActive: localU.uActive,
      uOverload: localU.uOverload,
      uAlpha: localU.uAlpha,
      uHighlight: localU.uHighlight,
      uLookMode: localU.uLookMode
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform sampler2D uNormalTex;
uniform float uActive;
uniform float uOverload;
uniform float uPulse;
uniform float uTime;
uniform float uAlpha;
uniform float uHighlight;
uniform float uLookMode;
uniform vec3 uFiberAxis;
uniform vec3 uPartCenter;
uniform float uPartSpan;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  // Silky sculptural muscle striations aligned cleanly along real SVD fiber axis
  vec3 mf = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.30, 0.11);
  vec3 mf2 = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.62, 0.22);
  float striation = mf.r * 0.72 + mf2.r * 0.28;
  float fascia = mf.g * 0.68 + mf2.g * 0.32;
  float mottle = mf.b;

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);

  // Tendon/aponeurosis blend toward muscle origin & insertion ends
  float endT = abs(dot(vRestPos - uPartCenter, uFiberAxis)) / max(uPartSpan, 0.5);
  float tendon = smoothstep(0.70, 0.99, endT) * 0.68;

  // Separate healthy recruitment (uActive) from spasm/ischemic stress (uOverload)
  // Underactive (uActive < 0.25): cool muted plum-taupe
  vec3 cOff   = mix(vec3(0.085, 0.056, 0.068), vec3(0.20, 0.145, 0.165), striation);
  // Healthy active support (uActive 0.55..0.85, uOverload < 0.25): deep oxygenated mahogany-red
  vec3 cMahog = mix(vec3(0.14, 0.022, 0.018),  vec3(0.36, 0.068, 0.048), striation);
  // Overload / spasm (uOverload > 0.35): vivid ischemic arterial crimson
  vec3 cOver  = mix(vec3(0.28, 0.010, 0.012),  vec3(0.68, 0.042, 0.028), striation);

  float tActive = smoothstep(0.12, 0.65, uActive);
  float tOver = smoothstep(0.22, 0.78, uOverload);
  vec3 mCol = mix(cOff, cMahog, tActive);
  mCol = mix(mCol, cOver, tOver);
  mCol = mix(mCol, vec3(0.42, 0.28, 0.25), fascia * (0.28 - 0.10 * tOver));
  mCol *= mix(0.84, 1.12, mottle);

  // Pearlescent warm ivory tendon ends
  vec3 cTendon = mix(vec3(0.38, 0.31, 0.24), vec3(0.66, 0.57, 0.46), striation);
  vec3 cStd = mix(mCol, cTendon, tendon);

  // Atlas Light: slightly richer textbook contrast against warm parchment
  vec3 cLight = mix(cStd * 0.90, mix(vec3(0.48, 0.41, 0.33), vec3(0.76, 0.68, 0.56), striation), tendon * 0.25);

  // Diagnostic X-Ray: dark smoky icy slate-blue so bones, nerves & vessels shine through
  vec3 cXray = mix(vec3(0.024, 0.052, 0.088), vec3(0.068, 0.122, 0.176), striation * 0.65 + fascia * 0.35);
  cXray = mix(cXray, vec3(0.08, 0.14, 0.19), tendon * 0.35);

  diffuseColor.rgb = mix(mix(cStd, cLight, isLight), cXray, isXray);
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  vec3 mr = fiberSample(uTex, vRestPos, vRestNorm, uFiberAxis, 0.32, 0.11);
  float endTR = abs(dot(vRestPos - uPartCenter, uFiberAxis)) / max(uPartSpan, 0.5);
  float tendonR = smoothstep(0.70, 0.99, endTR);
  float isXray = step(1.5, uLookMode);
  float wet = mix(0.54, 0.32, uActive * 0.45 + uOverload * 0.25 + mr.g * 0.30);
  float rStd = mix(wet, 0.28, tendonR * 0.6);
  roughnessFactor = mix(rStd, 0.72, isXray);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  vec3 nObj = fiberNormal(uNormalTex, vRestPos, vRestNorm, uFiberAxis, 0.32, 0.11, 0.45);
  vec3 nView = normalize(mat3(vSkinVX, vSkinVY, vSkinVZ) * nObj + vec3(1e-6));
  #ifdef DOUBLE_SIDED
    nView *= faceDirection;
  #endif
  normal = nView;
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 2.6);
  float sss = pow(max(0.0, dot(normalize(vWNorm), vec3(-0.35, 0.25, 0.9)) * 0.5 + 0.5), 2.2);

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);

  // Subtle pulsing heat glow ONLY on overload/spasm (zero angry lava pulse on healthy recruitment!)
  vec3 emStd = diffuseColor.rgb * (0.04 + 0.11 * fres + 0.04 * sss);
  float heat = smoothstep(0.25, 1.0, uOverload);
  float wave = 0.72 + 0.28 * sin(uTime * 3.8 + dot(vRestPos, uFiberAxis) * 0.55);
  emStd += vec3(0.68, 0.04, 0.03) * heat * heat * (0.24 + 0.26 * uPulse * wave);

  vec3 emLight = diffuseColor.rgb * (0.015 + 0.025 * fres)
               + vec3(0.58, 0.04, 0.03) * heat * heat * (0.14 + 0.12 * uPulse * wave);

  // Smoky subtle icy slate-blue rim only in X-Ray mode (heat glow completely suppressed)
  vec3 emXray = vec3(0.04, 0.11, 0.17) * (0.03 + 0.16 * fres);

  totalEmissiveRadiance += mix(mix(emStd, emLight, isLight), emXray, isXray);
  totalEmissiveRadiance += vec3(0.95, 0.68, 0.24) * uHighlight * (0.22 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_muscle_v5';
  return mat;
}

export function createNerveMaterial(shared, tex, { isCord = false, hasUv = false } = {}) {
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
    if (hasUv) {
      // Dynamic Bishop-frame nerve tubes: vertices are already swept live in world space (skip LBS)
      shader.uniforms.uTime = localU.uTime;
      shader.uniforms.uPulse = localU.uPulse;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */ `#include <common>
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec2 vNerveUv;`)
        .replace('#include <beginnormal_vertex>', /* glsl */ `#include <beginnormal_vertex>
vRestPos = position;
vRestNorm = normalize(objectNormal + vec3(1e-6));
vNerveUv = uv;`)
        .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal + vec3(1e-6));`);
    } else {
      attachSkinVertex(shader, localU);
    }
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uStretch: localU.uStretch,
      uAlpha: localU.uAlpha,
      uHighlight: localU.uHighlight,
      uLookMode: localU.uLookMode,
      uTosMode: localU.uTosMode,
      uPinchCC: localU.uPinchCC,
      uPinchIS: localU.uPinchIS,
      uPinchSA: localU.uPinchSA,
      uPinchPM: localU.uPinchPM,
      uPinchSS: localU.uPinchSS,
      uPinchCU: localU.uPinchCU,
      uPinchCT: localU.uPinchCT
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uTime;
uniform float uPulse;
uniform float uStretch;
uniform float uAlpha;
uniform float uHighlight;
uniform float uLookMode;
uniform float uTosMode;
uniform vec4 uPinchCC;
uniform vec4 uPinchIS;
uniform vec4 uPinchSA;
uniform vec4 uPinchPM;
uniform vec4 uPinchSS;
uniform vec4 uPinchCU;
uniform vec4 uPinchCT;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
${hasUv ? 'varying vec2 vNerveUv;' : ''}
${BUMP_HELPER}
float evalSevenPinch(vec3 wp) {
  float dCC = length(wp - uPinchCC.xyz);
  float dIS = length(wp - uPinchIS.xyz);
  float dSA = length(wp - uPinchSA.xyz);
  float dPM = length(wp - uPinchPM.xyz);
  float dSS = length(wp - uPinchSS.xyz);
  float dCU = length(wp - uPinchCU.xyz);
  float dCT = length(wp - uPinchCT.xyz);
  return clamp(
    exp(-dCC * dCC / 6.5) * uPinchCC.w +
    exp(-dIS * dIS / 5.5) * uPinchIS.w +
    exp(-dSA * dSA / 6.0) * uPinchSA.w +
    exp(-dPM * dPM / 5.8) * uPinchPM.w +
    exp(-dSS * dSS / 4.2) * uPinchSS.w +
    exp(-dCU * dCU / 4.5) * uPinchCU.w +
    exp(-dCT * dCT / 3.8) * uPinchCT.w,
    0.0, 1.0
  );
}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  ${hasUv
    ? 'vec3 nf = texture2D(uTex, vNerveUv).rgb;'
    : 'vec3 nf = triplanar(uTex, vRestPos, vRestNorm, 0.52);'}
  float fasc = nf.r;
  float ranvier = nf.g;
  float vasa = nf.b;
  float localPinch = evalSevenPinch(vWPos);
  float armMask = smoothstep(8.0, -5.0, vRestPos.y) * smoothstep(-2.5, -6.0, vRestPos.x);

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float isVascTos = step(0.5, uTosMode);

  // Subtle dim of non-compressed nerve alert glow in Venous/Arterial TOS
  float stretchAtten = mix(1.0, 0.25 + 0.75 * smoothstep(0.08, 0.45, localPinch), isVascTos);
  float irr = clamp(localPinch + uStretch * 0.65 * armMask * stretchAtten, 0.0, 1.0);

  vec3 cCalmStd = ${isCord
    ? 'mix(vec3(0.38, 0.33, 0.21), vec3(0.72, 0.64, 0.45), fasc)'
    : 'mix(vec3(0.45, 0.30, 0.025), vec3(0.88, 0.65, 0.10), fasc)'};
  vec3 cCalmLight = ${isCord
    ? 'mix(vec3(0.32, 0.27, 0.15), vec3(0.64, 0.55, 0.34), fasc)'
    : 'mix(vec3(0.42, 0.26, 0.015), vec3(0.82, 0.56, 0.04), fasc)'};
  vec3 cCalmXray = ${isCord
    ? 'mix(vec3(0.72, 0.56, 0.18), vec3(1.0, 0.88, 0.46), fasc)'
    : 'mix(vec3(0.85, 0.54, 0.04), vec3(1.0, 0.86, 0.24), fasc)'};

  vec3 cCalm = mix(mix(cCalmStd, cCalmLight, isLight), cCalmXray, isXray);
  ${hasUv ? /* glsl */ `
  // Nodes of Ranvier delicate pearlescent shimmer bands along dynamic tube UV
  float nodeBand = smoothstep(0.52, 0.94, ranvier);
  cCalm += mix(vec3(0.14, 0.11, 0.05), vec3(0.24, 0.20, 0.08), isXray) * nodeBand;
  // Subtle baseline vasa nervorum capillary tint
  cCalm = mix(cCalm, vec3(0.52, 0.14, 0.06), smoothstep(0.44, 0.92, vasa) * 0.16);
  ` : ''}
  vec3 cHot = mix(vec3(0.82, 0.12, 0.02), vec3(1.0, 0.34, 0.04), fasc);
  vec3 cCrit = mix(vec3(1.0, 0.06, 0.04), vec3(1.0, 0.14, 0.03), isXray);
  cCrit = mix(cCrit, vec3(1.0, 0.88, 0.76), smoothstep(0.65, 1.0, localPinch) * 0.55);

  vec3 col = mix(cCalm, cHot, smoothstep(0.08, 0.72, irr));
  col = mix(col, cCrit, smoothstep(0.42, 1.0, localPinch));
  ${hasUv ? /* glsl */ `
  // Vasa nervorum capillaries engorge crimson where localPinch > 0.22
  float vasaEngorge = smoothstep(0.22, 0.65, localPinch) * smoothstep(0.28, 0.78, vasa);
  col = mix(col, vec3(0.88, 0.04, 0.03), vasaEngorge * 0.85);
  ` : ''}
  diffuseColor.rgb = col;
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  ${hasUv
    ? 'float nr = texture2D(uTex, vNerveUv).r;'
    : 'float nr = triplanar(uTex, vRestPos, vRestNorm, 0.58).r;'}
  float isXray = step(1.5, uLookMode);
  roughnessFactor = mix(mix(0.24, 0.36, nr), 0.18, isXray);
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  ${hasUv ? /* glsl */ `
  float nh = texture2D(uTex, vNerveUv).r;
  float uvDamp = smoothstep(0.18, 0.015, length(fwidth(vNerveUv)));
  normal = perturbBump(normal, vViewPosition, nh, 0.042 * uvDamp);` : /* glsl */ `
  float nh = triplanar(uTex, vRestPos, vRestNorm, 0.65).r;
  normal = perturbBump(normal, vViewPosition, nh, 0.045);`}
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 2.2);
  float localPinch = evalSevenPinch(vWPos);
  float armMask = smoothstep(8.0, -5.0, vRestPos.y) * smoothstep(-2.5, -6.0, vRestPos.x);
  float tingle = 0.5 + 0.5 * sin(vRestPos.y * 1.4 + uTime * 9.5 - vRestPos.x * 0.9);

  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float isVascTos = step(0.5, uTosMode);

  float vascDim = mix(1.0, mix(0.60, 1.0, smoothstep(0.08, 0.50, localPinch)), isVascTos);
  float stretchDim = mix(1.0, 0.25, isVascTos);

  // Vivid electric gold-amber pop in Diagnostic X-Ray, molten red at pinch zones
  float baseGain = mix(mix(0.18, 0.06, isLight), 0.52, isXray) * vascDim;
  float fresGain = mix(mix(0.24, 0.09, isLight), 0.68, isXray) * vascDim;
  vec3 pinchCol = mix(vec3(1.15, 0.22, 0.04), vec3(1.55, 0.16, 0.03), isXray);

  totalEmissiveRadiance += diffuseColor.rgb * (baseGain + fresGain * fres);
  ${hasUv ? /* glsl */ `
  vec3 nfE = texture2D(uTex, vNerveUv).rgb;
  float ranvPulse = smoothstep(0.55, 0.95, nfE.g) * (0.35 + 0.65 * (0.5 + 0.5 * sin(vNerveUv.y * 6.0 - uTime * 7.5)));
  totalEmissiveRadiance += vec3(1.0, 0.88, 0.42) * ranvPulse * mix(0.10, 0.26, isXray) * (1.0 - isLight * 0.72);
  float vasaEm = smoothstep(0.22, 0.65, localPinch) * smoothstep(0.28, 0.78, nfE.b);
  totalEmissiveRadiance += vec3(1.20, 0.08, 0.04) * vasaEm * (0.45 + 0.45 * uPulse);
  ` : ''}
  totalEmissiveRadiance += pinchCol * localPinch * (0.75 + 0.55 * uPulse + 0.35 * tingle);
  totalEmissiveRadiance += vec3(0.95, 0.36, 0.04) * uStretch * armMask * stretchDim * (0.20 + 0.30 * tingle);
  totalEmissiveRadiance += vec3(1.0, 0.92, 0.55) * uHighlight * (0.35 + 0.45 * fres);
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_nerve_v5_${isCord ? 'c' : 'n'}_${hasUv ? 'uv' : 'tri'}`;
  return mat;
}

export function createVesselMaterial(shared, tex, { isVein = false } = {}) {
  const localU = {
    ...shared,
    uTex: { value: tex.vesselTex },
    uNormalTex: { value: tex.vesselNormal },
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: 1.0 },
    uHighlight: { value: 0 }
  };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.18,
    metalness: 0.0,
    clearcoat: 0.88,
    clearcoatRoughness: 0.11,
    transparent: false,
    opacity: 1.0,
    depthWrite: true
  });
  mat.userData.u = localU;
  mat.onBeforeCompile = shader => {
    const extraVertDecl = (isVein
      ? 'uniform float uTosMode;\nuniform vec4 uPinchCC;'
      : 'uniform vec4 uPinchCC;') + /* glsl */ `
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;`;
    const extraVertPos = isVein ? /* glsl */ `{
  if (abs(uTosMode - 1.0) < 0.5) {
    float vDistal = smoothstep(-4.0, -9.5, restP.x) * smoothstep(2.0, -4.5, restP.y);
    float vSwell = vDistal * (0.065 + 0.075 * smoothstep(-60.0, -10.0, restP.y));
    float vThrob = 1.0 + 0.18 * sin(uTime * 2.4 + restP.y * 0.18);
    restP += vRestNorm * (vSwell * vThrob);
  }
}` : '';
    const afterSkinPos = /* glsl */ `{
  if (uPinchCC.w > 0.25) {
    float dCC = length(vWPos - uPinchCC.xyz);
    float ccMask = exp(-dCC * dCC / 5.5) * smoothstep(0.25, 0.90, uPinchCC.w);
    float stenAmt = ${isVein ? '0.16' : '0.12'};
    // Luminal narrowing (stenosis) inside costoclavicular pinch tunnel
    transformed -= objectNormal * (ccMask * stenAmt);
    vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  }
  mat3 skinToView = normalMatrix * skinN;
  vSkinVX = skinToView[0];
  vSkinVY = skinToView[1];
  vSkinVZ = skinToView[2];
}`;
    attachSkinVertex(shader, localU, { extraVertDecl, extraVertPos, afterSkinPos });
    Object.assign(shader.uniforms, {
      uTex: localU.uTex,
      uNormalTex: localU.uNormalTex,
      uAlpha: localU.uAlpha,
      uHighlight: localU.uHighlight,
      uLookMode: localU.uLookMode,
      uTosMode: localU.uTosMode,
      uPinchCC: localU.uPinchCC
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform sampler2D uNormalTex;
uniform float uTime;
uniform float uAlpha;
uniform float uHighlight;
uniform float uLookMode;
uniform float uTosMode;
uniform vec4 uPinchCC;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;
varying vec3 vSkinVX;
varying vec3 vSkinVY;
varying vec3 vSkinVZ;
${BUMP_HELPER}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  float vtS = smoothstep(0.22, 0.78, triplanar(uTex, vRestPos, vRestNorm, 0.24).r);
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float isVenous = step(0.5, uTosMode) * step(uTosMode, 1.5);
  float isArterial = step(1.5, uTosMode);
  float distalCC = smoothstep(-5.4, -9.6, vRestPos.x) * smoothstep(2.2, -4.5, vRestPos.y);
  float dCCFrag = length(vWPos - uPinchCC.xyz);
  float ccSten = exp(-dCCFrag * dCCFrag / 5.5) * smoothstep(0.25, 0.90, uPinchCC.w);

  ${isVein ? /* glsl */ `
  vec3 vBase = mix(vec3(0.018, 0.068, 0.26), vec3(0.045, 0.145, 0.42), vtS);
  vec3 vXray = mix(vec3(0.055, 0.25, 0.58), vec3(0.13, 0.44, 0.78), vtS);
  vec3 vCong = mix(vec3(0.025, 0.14, 0.48), vec3(0.08, 0.48, 0.96), vtS);
  vec3 cCol = mix(vBase, vBase * 0.92, isLight);
  cCol = mix(cCol, vXray, isXray);
  cCol = mix(cCol, vCong, isVenous * mix(0.45, 1.0, distalCC));
  cCol *= (1.0 - ccSten * 0.30);
  diffuseColor.rgb = cCol;
  ` : /* glsl */ `
  vec3 aBase = mix(vec3(0.26, 0.008, 0.011), vec3(0.52, 0.024, 0.022), vtS);
  vec3 aXray = mix(vec3(0.52, 0.065, 0.085), vec3(0.82, 0.16, 0.15), vtS);
  vec3 aProx = mix(vec3(0.44, 0.014, 0.014), vec3(0.92, 0.055, 0.040), vtS);
  vec3 aPale = mix(vec3(0.19, 0.095, 0.11), vec3(0.38, 0.21, 0.23), vtS);
  vec3 cCol = mix(aBase, aBase * 0.94, isLight);
  cCol = mix(cCol, aXray, isXray);
  cCol = mix(cCol, mix(aProx, aPale, distalCC), isArterial);
  cCol *= (1.0 - ccSten * 0.28);
  diffuseColor.rgb = cCol;
  `}
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  float vtS = smoothstep(0.22, 0.78, triplanar(uTex, vRestPos, vRestNorm, 0.24).r);
  float isVenous = step(0.5, uTosMode) * step(uTosMode, 1.5);
  float rBase = mix(0.14, 0.22, vtS);
  ${isVein ? 'roughnessFactor = mix(rBase, 0.14, isVenous);' : 'roughnessFactor = rBase;'}
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  vec3 nObj = triplanarNormal(uNormalTex, vRestPos, vRestNorm, 0.24, 0.14);
  vec3 nView = normalize(mat3(vSkinVX, vSkinVY, vSkinVZ) * nObj + vec3(1e-6));
  #ifdef DOUBLE_SIDED
    nView *= faceDirection;
  #endif
  normal = nView;
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 2.4);
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float isVenous = step(0.5, uTosMode) * step(uTosMode, 1.5);
  float isArterial = step(1.5, uTosMode);
  float distalCC = smoothstep(-5.4, -9.6, vRestPos.x) * smoothstep(2.2, -4.5, vRestPos.y);

  ${isVein ? /* glsl */ `
  float slowWave = 0.45 + 0.55 * sin(uTime * 2.2 + vRestPos.y * 0.14);
  float baseG = mix(mix(0.05, 0.02, isLight), 0.28, isXray);
  float fresG = mix(mix(0.14, 0.05, isLight), 0.42, isXray);
  totalEmissiveRadiance += diffuseColor.rgb * (baseG + fresG * fres);
  totalEmissiveRadiance += pow(fres, 2.2) * vec3(0.22, 0.68, 1.0) * 0.42 * isXray;
  totalEmissiveRadiance += vec3(0.06, 0.42, 0.98) * isVenous * (0.28 + 0.42 * distalCC) * (0.55 + 0.55 * slowWave + 0.35 * fres);
  ` : /* glsl */ `
  float beatNorm = pow(max(0.0, sin(uTime * 6.4 + vRestPos.y * 0.25)), 6.0) * 0.16;
  float beatProx = pow(max(0.0, sin(uTime * 7.8 + vRestPos.y * 0.28)), 4.0) * 0.72;
  float beat = mix(beatNorm, beatProx * (1.0 - distalCC) + beatNorm * 0.12 * distalCC, isArterial);
  float baseG = mix(mix(0.05, 0.02, isLight), 0.26, isXray);
  float fresG = mix(mix(0.14, 0.05, isLight), 0.38, isXray);
  float distalDim = mix(1.0, mix(1.18, 0.28, distalCC), isArterial);
  totalEmissiveRadiance += diffuseColor.rgb * ((baseG + fresG * fres) * distalDim + beat);
  totalEmissiveRadiance += pow(fres, 2.2) * vec3(1.0, 0.34, 0.28) * 0.38 * isXray;
  totalEmissiveRadiance += vec3(1.0, 0.16, 0.10) * isArterial * (1.0 - distalCC) * beatProx * 0.55;
  `}
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.42) * uHighlight * 0.35;
}`);
  };
  mat.customProgramCacheKey = () => `bp3d_vessel_v5_${isVein ? 'v' : 'a'}`;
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
      uTex: localU.uTex,
      uAlpha: localU.uAlpha,
      uHighlight: localU.uHighlight,
      uLookMode: localU.uLookMode,
      uBrainGlow: localU.uBrainGlow,
      uS1Pos: localU.uS1Pos,
      uM1Pos: localU.uM1Pos,
      uThlPos: localU.uThlPos
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uHighlight;
uniform float uLookMode;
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
  float isXray = step(1.5, uLookMode);
  vec3 cStd = mix(vec3(0.24, 0.11, 0.12), vec3(0.55, 0.34, 0.33), sulc);
  vec3 cXray = mix(vec3(0.05, 0.12, 0.18), vec3(0.16, 0.32, 0.44), sulc);
  diffuseColor.rgb = mix(cStd, cXray, isXray);
  diffuseColor.a *= uAlpha;
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  float brR = triplanar(uTex, vRestPos, vRestNorm, 0.35).b;
  roughnessFactor = mix(0.28, 0.48, smoothstep(0.25, 0.75, brR));
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
{
  float brH = triplanar(uTex, vRestPos, vRestNorm, 0.35).b;
  normal = perturbBump(normal, vViewPosition, brH, 0.052);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 2.5);
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float dS1 = length(vRestPos - uS1Pos);
  float dM1 = length(vRestPos - uM1Pos);
  float dThl = length(vRestPos - uThlPos);
  vec3 baseEm = diffuseColor.rgb * (mix(0.04, 0.015, isLight) + mix(0.10, 0.03, isLight) * fres);
  vec3 xrayEm = vec3(0.22, 0.56, 0.78) * (0.06 + 0.32 * fres);
  totalEmissiveRadiance += mix(baseEm, xrayEm, isXray);
  totalEmissiveRadiance += vec3(0.14, 0.78, 1.0) * exp(-dS1 * dS1 / 4.2) * uBrainGlow.x * 1.1;
  totalEmissiveRadiance += vec3(1.0, 0.24, 0.08) * exp(-dS1 * dS1 / 5.0) * uBrainGlow.y * 1.3;
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.22) * exp(-dM1 * dM1 / 4.2) * uBrainGlow.z * 1.0;
  totalEmissiveRadiance += vec3(0.60, 0.36, 1.0) * exp(-dThl * dThl / 3.8) * max(uBrainGlow.x, uBrainGlow.y) * 0.7;
  totalEmissiveRadiance += vec3(1.0, 0.78, 0.35) * uHighlight * 0.35;
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_brain_v5';
  return mat;
}

export function createSkinMaterial(shared) {
  const localU = {
    ...shared,
    uBulge: { value: 0 },
    uFiberAxis: { value: new THREE.Vector3(0, 1, 0) },
    uPartCenter: { value: new THREE.Vector3() },
    uPartSpan: { value: 1 },
    uAlpha: { value: 0.10 },
    uDermOpacity: { value: 1.0 }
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
    Object.assign(shader.uniforms, {
      uAlpha: localU.uAlpha,
      uDermOpacity: localU.uDermOpacity,
      uLookMode: localU.uLookMode,
      uTosMode: localU.uTosMode,
      uDermMode: localU.uDermMode,
      uRefZone: localU.uRefZone,
      uArmSideHint: localU.uArmSideHint
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
uniform float uAlpha;
uniform float uDermOpacity;
uniform float uTime;
uniform float uPulse;
uniform float uLookMode;
uniform float uTosMode;
uniform float uDermMode;
uniform vec4 uRefZone;
uniform float uArmSideHint;
varying vec3 vRestPos;
varying vec3 vRestNorm;
varying vec3 vWPos;
varying vec3 vWNorm;

// Returns (mask 0..1, rgb color) for 3D right-arm dermatome & peripheral nerve overlays
// Calibrated to BodyParts3D right-arm rest coords (model.json: EL -20.9,-32.4,0.8; tips thumb -32.1 .. little -22.0)
vec4 evalDermatome(vec3 p, vec3 n, float mode) {
  if (mode < 0.5) return vec4(0.0);

  // Forearm/hand centerline from elbow to mid-hand (tips z ≈ 11..13.4, x ≈ -32.1..-22.0)
  float tFA = clamp((-p.y - 31.0) / 36.0, 0.0, 1.0);
  float armCX = mix(-20.4, -27.3, tFA);
  float dxArm = p.x - armCX; // negative = lateral (thumb/radial), positive = medial (little/ulnar)
  // Palmar vs dorsal orientation on tilted hand/forearm
  float palmDot = dot(normalize(n + vec3(1e-6)), normalize(vec3(0.08, -0.38, 0.92)));
  float isPalm = smoothstep(-0.18, 0.25, palmDot);
  float isDors = 1.0 - smoothstep(-0.25, 0.18, palmDot);

  float m = 0.0;
  vec3 col = vec3(0.0);

  if (mode < 1.5) {
    // 1: C5 — outer shoulder cap (y in [-16, -2], x < -14)
    float my = smoothstep(-18.0, -14.5, p.y) * smoothstep(0.0, -3.2, p.y);
    float mx = smoothstep(-12.5, -15.4, p.x);
    m = my * mx;
    col = vec3(0.16, 0.72, 1.0);
  } else if (mode < 2.5) {
    // 2: C6 — lateral forearm + thumb + index finger
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-28.0, -32.5, p.y);
    float mx = smoothstep(-0.5, -2.0, dxArm);
    float mz = smoothstep(-1.5, 2.0, p.z);
    m = my * mx * mix(0.75, 1.0, mz);
    col = vec3(0.08, 0.92, 0.68);
  } else if (mode < 3.5) {
    // 3: C7 — middle finger + central hand/forearm
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-32.0, -38.0, p.y);
    float width = mix(1.5, 1.85, smoothstep(-50.0, -62.0, p.y));
    float mx = smoothstep(width + 1.0, width - 0.5, abs(dxArm + 0.25));
    m = my * mx;
    col = vec3(1.0, 0.74, 0.12);
  } else if (mode < 4.5) {
    // 4: C8 — ring/little finger + ulnar hand & medial forearm
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-30.0, -36.0, p.y);
    float mx = smoothstep(0.7, 2.2, dxArm);
    m = my * mx * smoothstep(-14.0, -19.5, p.x);
    col = vec3(1.0, 0.26, 0.56);
  } else if (mode < 5.5) {
    // 5: T1 — inner upper arm & proximal medial forearm
    float my = smoothstep(-47.0, -42.0, p.y) * smoothstep(-12.0, -16.5, p.y);
    float mx = smoothstep(-21.2, -17.8, p.x) * smoothstep(-10.0, -13.8, p.x);
    m = my * mx;
    col = vec3(0.66, 0.34, 1.0);
  } else if (mode < 6.5) {
    // 6: Median nerve — palmar thumb, index, middle, radial ring + wrist
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-50.5, -55.0, p.y);
    float mx = smoothstep(2.6, 0.9, dxArm);
    m = my * mx * isPalm;
    col = vec3(1.0, 0.85, 0.14);
  } else if (mode < 7.5) {
    // 7: Ulnar nerve — medial hand (little + ulnar half of ring, palmar & dorsal)
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-50.5, -55.0, p.y);
    float mx = smoothstep(1.1, 2.5, dxArm);
    m = my * mx;
    col = vec3(0.10, 0.78, 1.0);
  } else {
    // 8: Radial nerve — dorsum/back of hand (radial to mid-dorsum)
    float my = smoothstep(-72.0, -69.5, p.y) * smoothstep(-50.0, -54.5, p.y);
    float mx = smoothstep(2.5, 0.6, dxArm);
    m = my * mx * isDors;
    col = vec3(1.0, 0.45, 0.12);
  }
  return vec4(col, clamp(m, 0.0, 1.0));
}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 2.5);
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);
  float isVenous = step(0.5, uTosMode) * step(uTosMode, 1.5);
  float isArterial = step(1.5, uTosMode);

  // Base skin silhouette color per look mode
  vec3 cStd = mix(vec3(0.55, 0.38, 0.34), vec3(0.85, 0.72, 0.66), fres);
  vec3 cLight = mix(vec3(0.52, 0.54, 0.58), vec3(0.18, 0.21, 0.26), smoothstep(0.15, 0.85, fres));
  vec3 cXray = mix(vec3(0.08, 0.22, 0.34), vec3(0.36, 0.78, 0.96), fres);
  vec3 col = mix(mix(cStd, cLight, isLight), cXray, isXray);
  float alpha = uAlpha * (0.14 + 0.92 * fres);

  // Subtle right-arm TOS vascular skin tint
  float rArm = smoothstep(-5.5, -12.5, vRestPos.x) * smoothstep(4.5, -3.5, vRestPos.y);
  float tosGain = mix(0.62, 1.0, clamp(uArmSideHint, 0.0, 1.0));
  vec3 venousTint = vec3(0.22, 0.38, 0.78);
  vec3 arterialTint = vec3(0.72, 0.76, 0.80);
  col = mix(col, venousTint, rArm * isVenous * 0.46 * tosGain);
  col = mix(col, arterialTint, rArm * isArterial * 0.48 * tosGain);
  alpha = max(alpha, rArm * max(isVenous, isArterial) * (0.09 + 0.14 * fres) * tosGain);

  // 3D Dermatome / peripheral nerve overlay with distal tingling wave (clear ruby-glass Fresnel)
  vec4 derm = evalDermatome(vRestPos, vRestNorm, uDermMode);
  derm.a *= uDermOpacity;
  if (derm.a > 0.01) {
    float band = 0.58 + 0.42 * sin(vRestPos.y * 0.9 + uTime * 6.5);
    vec3 dCol = derm.rgb * vec3(0.86, 0.56, 0.72);
    col = mix(col, dCol * (0.78 + 0.32 * band), derm.a * 0.88);
    alpha = max(alpha, derm.a * (0.09 + 0.07 * band + 0.28 * pow(fres, 1.45)));
  }

  // Trigger-point referred-pain soft pulsing zone
  if (uRefZone.w > 0.1) {
    float dRef = length(vRestPos - uRefZone.xyz);
    float refN = dRef / max(uRefZone.w, 0.1);
    float refM = smoothstep(1.22, 0.10, refN);
    float refPulse = 0.62 + 0.38 * sin(uTime * 5.2 - refN * 3.8);
    vec3 refCol = mix(vec3(1.0, 0.48, 0.10), vec3(1.0, 0.14, 0.08), smoothstep(0.65, 0.0, refN));
    col = mix(col, refCol, refM * 0.82);
    alpha = max(alpha, refM * (0.22 + 0.30 * refPulse));
  }

  diffuseColor.rgb = col;
  diffuseColor.a = clamp(alpha, 0.0, 0.92);
}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
{
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  roughnessFactor = mix(0.55, 0.86, isLight);
}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  float fres = pow(clamp(1.0 - max(dot(normalize(vWNorm), Vw), 0.0), 0.0, 1.0), 3.0);
  float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);
  float isXray = step(1.5, uLookMode);

  // Atlas Light suppresses warm glow so graphite contour reads cleanly on parchment
  vec3 rimStd = vec3(0.82, 0.66, 0.60) * fres * uAlpha * 0.55;
  vec3 rimLight = vec3(0.0);
  vec3 rimXray = vec3(0.24, 0.72, 0.98) * fres * max(uAlpha, 0.12) * 0.95;
  totalEmissiveRadiance += mix(mix(rimStd, rimLight, isLight), rimXray, isXray);

  // Fresnel-weighted emissive lift for active dermatome tingling ripple
  vec4 derm = evalDermatome(vRestPos, vRestNorm, uDermMode);
  derm.a *= uDermOpacity;
  if (derm.a > 0.01) {
    float band = 0.55 + 0.45 * sin(vRestPos.y * 0.9 + uTime * 6.5);
    vec3 dCol = derm.rgb * vec3(0.86, 0.56, 0.72);
    float dGlow = 0.12 + 0.52 * pow(fres, 1.5) + 0.18 * band;
    float dGain = mix(dGlow * 0.56, dGlow * 0.18, isLight);
    totalEmissiveRadiance += dCol * derm.a * dGain;
  }

  // Soft pulsing glow for trigger-point referred pain zone
  if (uRefZone.w > 0.1) {
    float dRef = length(vRestPos - uRefZone.xyz);
    float refN = dRef / max(uRefZone.w, 0.1);
    float refM = smoothstep(1.22, 0.10, refN);
    float refPulse = 0.60 + 0.40 * sin(uTime * 5.2 - refN * 3.8);
    vec3 refCol = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.14, 0.08), smoothstep(0.65, 0.0, refN));
    float rGain = mix(0.55 + 0.45 * refPulse, 0.18 + 0.16 * refPulse, isLight);
    totalEmissiveRadiance += refCol * refM * rGain;
  }
}`);
  };
  mat.customProgramCacheKey = () => 'bp3d_skin_v5';
  return mat;
}

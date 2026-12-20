// viewer.js: Ultra-realistic Three.js BodyParts3D v3 renderer integrating:
// - 10-bone biomechanical rig + T1-locked Rib 1 breathing + scapula ellipsoid glide
// - Dynamic Bishop-frame DQS nerve tubes (real elliptical pinch flattening + edema + Nodes of Ranvier!)
// - Physiological glowing tubular comet flow ribbons (cardiac jet, venous stasis, ectopic pain sparks!)
// - 2-pass Front-Surface Depth Prepass for single-wall manifold Skin + refined dermatome Fresnel glow
// - Whiteout triplanar normal maps + healthy mahogany vs spasm overload muscle colors + Poisson bulge
// - Translucent X-Ray cortical bone glass & smoky muscles + camera-Z sorted transparent peeling!
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createAnatomyTextures } from './textures.js';
import {
  makeSharedUniforms,
  createBoneMaterial,
  createMuscleMaterial,
  createNerveMaterial,
  createVesselMaterial,
  createBrainMaterial,
  createSkinMaterial
} from './shaders.js';
import { buildLigamentsAndBursa } from './ligaments.js';
import { ShoulderRig } from './rig.js';
import { DynamicNerveSystem, isDynamicNervePart } from './nerves.js';
import { FlowRibbons } from './flows.js';
import { PRESETS, VIEWS, LABELS, SYMPTOM_ZONES, TRIGGER_REFERRALS, getClinicalNote } from './data.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

function makeBackdropTex(stops) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(240, 200, 12, 256, 256, 360);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ShoulderViewer {
  constructor(canvas, stageEl, labelsEl, callbacks = {}) {
    this.canvas = canvas;
    this.stageEl = stageEl;
    this.labelsEl = labelsEl;
    this.cb = callbacks;

    this.layers = {
      skin: 0.10,
      peel: 0.0,
      bones: true,
      leftRef: true,
      musclesSup: true,
      musclesDeep: true,
      ligaments: true,
      vessels: true,
      nerves: true,
      brain: true,
      labels: true,
      signals: true,
      blood: true,
      pinchZones: true
    };
    this.rhythmOn = true;
    this.playMotion = true;
    this.breathMode = 'belly';
    this.lookMode = 0;
    this.tosMode = 'neuro';
    this.activeSymptom = null;
    this.turntable = false;
    this.demoOn = false;
    this.demoIdx = 0;
    this.demoLast = 0;
    this.currentViewKey = 'back';

    this.currentPose = { ...PRESETS.off.pose };
    this.animKey = null;
    this.animBasePose = null;
    this.animT0 = 0;
    this.targetPose = null;
    this.fromPose = null;
    this.poseT0 = 0;
    this.poseDur = 1000;

    this.selected = null;
    this.isolated = false;
    this.activePreset = 'off';
    this.metrics = null;
    this.parts = [];
    this.labelItems = [];
    this.camAnim = null;
    this.dirtyPose = true;
    this.lastMetricsUi = 0;

    this._initRenderer();
    this._initScene();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    this.scene = new THREE.Scene();
    this.backdrops = [
      makeBackdropTex([[0, '#342c38'], [0.55, '#1b202d'], [1, '#0e131d']]),
      makeBackdropTex([[0, '#fcf8f2'], [0.65, '#efe6da'], [1, '#dfd2c0']]),
      makeBackdropTex([[0, '#0f3045'], [0.55, '#071a28'], [1, '#040c14']])
    ];
    this.scene.background = this.backdrops[0];

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 450);
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.08,
      minDistance: 10,
      maxDistance: 210,
      rotateSpeed: 0.85,
      zoomSpeed: 0.95,
      autoRotate: false,
      autoRotateSpeed: 0.85
    });
    this.controls.addEventListener('start', () => {
      this.camAnim = null;
      if (this.turntable) {
        this.turntable = false;
        this.controls.autoRotate = false;
        if (this.cb.onTurntableChange) this.cb.onTurntableChange(false);
      }
    });

    try {
      const w = Math.max(1, this.stageEl.clientWidth);
      const h = Math.max(1, this.stageEl.clientHeight);
      const pr = this.renderer.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 ? 4 : 0
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.44, 0.88);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
    }
  }

  _initScene() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.50;

    this.envReady = new Promise(resolve => {
      new RGBELoader().load(
        './assets/studio.hdr',
        hdr => {
          const envTex = pmrem.fromEquirectangular(hdr).texture;
          this.scene.environment = envTex;
          if ('environmentIntensity' in this.scene) {
            this.scene.environmentIntensity = this.lookMode === 1 ? 0.56 : this.lookMode === 2 ? 0.28 : 0.50;
          }
          hdr.dispose();
          pmrem.dispose();
          resolve(true);
        },
        undefined,
        () => { pmrem.dispose(); resolve(false); }
      );
    });

    this.hemiLight = new THREE.HemisphereLight(0xffe8d6, 0x160f14, 0.30);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1e0, 1.68);
    this.keyLight.position.set(-28, 38, 46);
    this.camera.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x7aa0dc, 0.36);
    this.fillLight.position.set(42, 12, 22);
    this.camera.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffc9b0, 1.45);
    this.rimLight.position.set(34, 26, -38);
    this.camera.add(this.rimLight);

    const bgCv = document.createElement('canvas');
    bgCv.width = bgCv.height = 512;
    const bx = bgCv.getContext('2d');
    const rg = bx.createRadialGradient(256, 256, 10, 256, 256, 256);
    rg.addColorStop(0, 'rgba(66, 44, 52, 0.50)');
    rg.addColorStop(0.55, 'rgba(26, 18, 22, 0.20)');
    rg.addColorStop(1, 'rgba(13, 9, 11, 0.0)');
    bx.fillStyle = rg;
    bx.fillRect(0, 0, 512, 512);
    this.pedestal = new THREE.Mesh(
      new THREE.PlaneGeometry(118, 118),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bgCv), transparent: true, depthWrite: false })
    );
    this.pedestal.rotation.x = -Math.PI / 2;
    this.pedestal.position.set(-8, -73, 2);
    this.scene.add(this.pedestal);

    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x8f747d, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(24, 24.3, 96), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(-8, -72.9, 2);
    this.ring = ring;
    this.scene.add(ring);
  }

  async load(onProgress = () => {}) {
    onProgress(0.10, 'Loading anatomy manifest...');
    const mRes = await fetch('./data/out/model.json');
    if (!mRes.ok) throw new Error('Could not load model.json');
    const model = await mRes.json();

    onProgress(0.28, 'Downloading BodyParts3D geometry (8.7 MB)...');
    const bRes = await fetch('./data/out/model.bin');
    if (!bRes.ok) throw new Error('Could not load model.bin');
    const raw = await bRes.arrayBuffer();

    onProgress(0.58, 'Building 10-bone physics rig & 7 tunnels...');
    this.model = model;
    this.raw = raw;
    this.rig = new ShoulderRig(model, raw);
    this.tex = createAnatomyTextures();
    this.sharedU = makeSharedUniforms(this.rig.boneMats, this.rig.boneNormMats);
    if (model.brain) {
      this.sharedU.uS1Pos.value.fromArray(model.brain.S1);
      this.sharedU.uM1Pos.value.fromArray(model.brain.M1);
      this.sharedU.uThlPos.value.fromArray(model.brain.THL);
    }
    this.sharedU.uLookMode.value = this.lookMode;
    this.sharedU.uTosMode.value = this.tosMode === 'venous' ? 1 : this.tosMode === 'arterial' ? 2 : 0;

    onProgress(0.75, 'Building dynamic DQS nerves & whiteout PBR...');
    await new Promise(r => requestAnimationFrame(r));
    this.nerveSys = new DynamicNerveSystem();
    this._buildMeshes(model, raw);

    onProgress(0.88, 'Adding ligaments, bursa & comet flow ribbons...');
    this.lig = buildLigamentsAndBursa(model, raw, this.sharedU, this.tex);
    this.scene.add(this.lig.group);

    this.flows = new FlowRibbons(model.paths || {});
    this.scene.add(this.flows.signalGroup, this.flows.bloodGroup);

    this._buildLabels();
    this._bindPointer();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.stageEl);
    this.resize();
    this.setView('back', true);
    this.applyPoseNow(this.currentPose, 0);
    this._applyLayerState();

    onProgress(1.0, 'Ready');
    this._startLoop();
  }

  _buildMeshes(model, raw) {
    const mn = model.min, mx = model.max;
    const sx = (mx[0] - mn[0]) / 65535;
    const sy = (mx[1] - mn[1]) / 65535;
    const sz = (mx[2] - mn[2]) / 65535;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    const matBone = createBoneMaterial(this.sharedU, this.tex, { faded: false });
    const matBoneCart = createBoneMaterial(this.sharedU, this.tex, { faded: false });
    matBoneCart.userData.u.uIsCartilage.value = 1.0;
    const matBoneL = createBoneMaterial(this.sharedU, this.tex, { faded: true });
    const matArt = createVesselMaterial(this.sharedU, this.tex, { isVein: false });
    const matVein = createVesselMaterial(this.sharedU, this.tex, { isVein: true });
    const matNerveDyn = createNerveMaterial(this.sharedU, this.tex, { isCord: false, hasUv: true });
    const matCordDyn = createNerveMaterial(this.sharedU, this.tex, { isCord: true, hasUv: true });
    const matCordLbs = createNerveMaterial(this.sharedU, this.tex, { isCord: true, hasUv: false });
    const matBrain = createBrainMaterial(this.sharedU, this.tex);
    const matSkin = createSkinMaterial(this.sharedU);
    matSkin.depthFunc = THREE.LessEqualDepth;
    matSkin.polygonOffset = true;
    matSkin.polygonOffsetFactor = -0.5;
    matSkin.polygonOffsetUnits = -0.5;

    // Depth prepass skin material (writes only front-most skin Z -> zero double-overlap origami!)
    const matSkinDepth = createSkinMaterial(this.sharedU);
    matSkinDepth.colorWrite = false;
    matSkinDepth.depthWrite = true;
    matSkinDepth.transparent = true;

    this.baseMats = { matBone, matBoneCart, matBoneL, matArt, matVein, matNerveDyn, matCordDyn, matCordLbs, matBrain, matSkin, matSkinDepth };
    this.pickables = [];
    this.partByName = new Map();
    this.skinDepthMesh = null;

    for (const p of model.parts) {
      const [vo, nv] = p.v;
      const [io, ni, isz] = p.i;
      const q = new Int16Array(raw, vo, nv * 3);
      const pos = new Float32Array(nv * 3);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < nv; i++) {
        const x = (q[i * 3]     + 32768) * sx + mn[0];
        const y = (q[i * 3 + 1] + 32768) * sy + mn[1];
        const z = (q[i * 3 + 2] + 32768) * sz + mn[2];
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
        cx += x; cy += y; cz += z;
      }
      const center = new THREE.Vector3(cx / nv, cy / nv, cz / nv);
      const siCopy = new Uint8Array(new Uint8Array(raw, p.s, nv * 4));
      const swCopy = new Uint8Array(new Uint8Array(raw, p.w, nv * 4));

      // Dynamic Bishop-frame world-space tubes for ALL 39+ nerves & dorsal/ventral roots!
      if (isDynamicNervePart(p)) {
        const mat = p.c === 'cord' ? matCordDyn : matNerveDyn;
        const { mesh, center: nCen, entry } = this.nerveSys.addNervePart(p, pos, siCopy, swCopy, mat);
        mesh.renderOrder = 3;
        const rec = {
          meta: p, mesh, baseMat: mat, customMat: null,
          cat: p.c, L: p.L, mKey: '', isCart: false, isDynamicNerve: true, nerveEntry: entry,
          center: nCen, domBone: 0
        };
        mesh.userData.part = rec;
        this.root.add(mesh);
        this.parts.push(rec);
        this.partByName.set(p.n.toLowerCase(), rec);
        this.pickables.push(mesh);
        continue;
      }

      this.rig.assignExtraWeights(p, pos, siCopy, swCopy);
      const idxArr = isz === 2 ? new Uint16Array(raw, io, ni) : new Uint32Array(raw, io, ni);
      const siF = new Float32Array(nv * 4);
      const swF = new Float32Array(nv * 4);
      const gSum = new Float32Array(10);
      for (let i = 0; i < nv; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const g = siCopy[i * 4 + k];
          const w = swCopy[i * 4 + k];
          siF[i * 4 + k] = g;
          swF[i * 4 + k] = w;
          sum += w;
          if (g < 10) gSum[g] += w;
        }
        const inv = sum > 0 ? 1 / sum : 1;
        for (let k = 0; k < 4; k++) swF[i * 4 + k] *= inv;
      }
      let domBone = 0, bestG = -1;
      for (let g = 0; g < 10; g++) { if (gSum[g] > bestG) { bestG = gSum[g]; domBone = g; } }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geom.setAttribute('aSkinIdx', new THREE.BufferAttribute(siF, 4));
      geom.setAttribute('aSkinWgt', new THREE.BufferAttribute(swF, 4));
      geom.setIndex(new THREE.BufferAttribute(idxArr, 1));
      geom.computeVertexNormals();
      geom.computeBoundingSphere();

      let span = 2.0;
      const ax = p.ax ? new THREE.Vector3().fromArray(p.ax).normalize() : new THREE.Vector3(0, 1, 0);
      if (p.c === 'muscle') {
        let dMax = 0.5;
        for (let i = 0; i < nv; i += Math.max(1, Math.floor(nv / 120))) {
          const d = Math.abs((pos[i * 3] - center.x) * ax.x + (pos[i * 3 + 1] - center.y) * ax.y + (pos[i * 3 + 2] - center.z) * ax.z);
          if (d > dMax) dMax = d;
        }
        span = dMax;
      }

      let mat, isCart = false;
      const nl = p.n.toLowerCase();
      if (p.c === 'muscle') {
        mat = createMuscleMaterial(this.sharedU, this.tex, { fiberAxis: p.ax, center, span, superficial: p.L === 1 });
      } else if (p.c === 'bone') {
        isCart = /costal cartilage|intervertebral dis/.test(nl);
        mat = isCart ? matBoneCart : matBone;
      } else if (p.c === 'boneL') mat = matBoneL;
      else if (p.c === 'vessel') mat = p.vt === 'v' ? matVein : matArt;
      else if (p.c === 'cord') mat = matCordLbs;
      else if (p.c === 'brain') mat = matBrain;
      else mat = matSkin;

      // Map extra clinical muscle keys (subclavius, deepNeckFlex) so every key muscle reacts!
      let mKey = p.k || '';
      if (p.c === 'muscle' && !mKey) {
        if (nl.includes('subclavius')) mKey = 'subclavius';
        else if (nl.includes('longus capitis') || nl.includes('longus colli')) mKey = 'deepNeckFlex';
      }

      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false;
      const rec = {
        meta: p, mesh, baseMat: mat, customMat: null,
        cat: p.c, L: p.L, mKey, isCart, isDynamicNerve: false,
        center, domBone,
        baseOrder: p.c === 'skin' ? 30 : p.c === 'bone' ? 1 : p.c === 'boneL' ? 0 : p.c === 'brain' ? 18 : p.c === 'vessel' ? 3 : p.c === 'cord' ? 3 : (p.L === 1 ? 14 : 10)
      };
      mesh.renderOrder = rec.baseOrder;
      mesh.userData.part = rec;
      this.root.add(mesh);
      this.parts.push(rec);
      this.partByName.set(nl, rec);
      if (p.c !== 'skin' && p.c !== 'boneL') this.pickables.push(mesh);

      // 2-pass Front-Surface Depth Prepass twin for Skin!
      if (p.c === 'skin') {
        this.skinDepthMesh = new THREE.Mesh(geom, matSkinDepth);
        this.skinDepthMesh.frustumCulled = false;
        this.skinDepthMesh.renderOrder = 29;
        this.root.add(this.skinDepthMesh);
      }
    }
  }

  _buildLabels() {
    this.labelsEl.innerHTML = '';
    this.labelItems = LABELS.map(cfg => {
      const part = this.partByName.get(cfg.part.toLowerCase());
      const el = document.createElement('div');
      el.className = 'lab' + (cfg.layer === 'nerves' ? ' nerve' : '');
      const b = document.createElement('b');
      b.textContent = cfg.name;
      const sp = document.createElement('span');
      el.append(b, sp);
      this.labelsEl.appendChild(el);
      return { ...cfg, part, el, sp, nvRest: new THREE.Vector3().fromArray(cfg.normal).normalize(), nvW: new THREE.Vector3(), anchorW: new THREE.Vector3() };
    });
  }

  _bindPointer() {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const invM = new THREE.Matrix4();
    let downX = 0, downY = 0;

    const hitPart = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, this.camera);

      let bestDist = Infinity, bestRec = null;
      const localRay = new THREE.Ray();
      const sphere = new THREE.Sphere();
      for (const mesh of this.pickables) {
        if (!mesh.visible) continue;
        const rec = mesh.userData.part;
        const mat = mesh.material;
        if (mat.userData.u && mat.userData.u.uAlpha && mat.userData.u.uAlpha.value < 0.08) continue;
        if (rec.isDynamicNerve) {
          // Dynamic tubes are ALREADY in live world space!
          if (!mesh.geometry.boundingSphere || !raycaster.ray.intersectsSphere(mesh.geometry.boundingSphere)) continue;
          const hits = raycaster.intersectObject(mesh, false);
          if (hits.length && hits[0].distance < bestDist) { bestDist = hits[0].distance; bestRec = rec; }
          continue;
        }
        invM.copy(this.rig.boneMats[rec.domBone]).invert();
        localRay.copy(raycaster.ray).applyMatrix4(invM);
        sphere.copy(mesh.geometry.boundingSphere);
        if (!localRay.intersectsSphere(sphere)) continue;
        const oldRay = raycaster.ray.clone();
        raycaster.ray.copy(localRay);
        const hits = raycaster.intersectObject(mesh, false);
        raycaster.ray.copy(oldRay);
        if (hits.length && hits[0].distance < bestDist) { bestDist = hits[0].distance; bestRec = rec; }
      }
      return bestRec;
    };

    this.canvas.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; });
    this.canvas.addEventListener('pointerup', e => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      this.selectPart(hitPart(e.clientX, e.clientY));
    });
    this.canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) { if (this.cb.onHover) this.cb.onHover(null, 0, 0); return; }
      const rect = this.stageEl.getBoundingClientRect();
      const rec = hitPart(e.clientX, e.clientY);
      this.canvas.style.cursor = rec ? 'pointer' : 'grab';
      if (this.cb.onHover) this.cb.onHover(rec, e.clientX - rect.left, e.clientY - rect.top);
    });
    this.canvas.addEventListener('pointerleave', () => { if (this.cb.onHover) this.cb.onHover(null, 0, 0); });
  }

  _ensureOwnMat(rec) {
    if (rec.customMat) return rec.customMat;
    if (rec.cat === 'muscle') return rec.baseMat;
    let m;
    const u = rec.baseMat.userData.u;
    if (rec.cat === 'bone') m = createBoneMaterial(this.sharedU, this.tex, { faded: false });
    else if (rec.cat === 'vessel') m = createVesselMaterial(this.sharedU, this.tex, { isVein: rec.meta.vt === 'v' });
    else if (rec.cat === 'nerve') m = createNerveMaterial(this.sharedU, this.tex, { isCord: false, hasUv: !!rec.isDynamicNerve });
    else if (rec.cat === 'cord') m = createNerveMaterial(this.sharedU, this.tex, { isCord: true, hasUv: !!rec.isDynamicNerve });
    else if (rec.cat === 'brain') m = createBrainMaterial(this.sharedU, this.tex);
    else return rec.baseMat;
    if (rec.isCart) m.userData.u.uIsCartilage.value = 1.0;
    if (u && u.uAlpha) m.userData.u.uAlpha.value = u.uAlpha.value;
    rec.customMat = m;
    rec.mesh.material = m;
    return m;
  }

  _clearAllHighlights() {
    for (const r of this.parts) {
      const m = r.customMat || r.baseMat;
      if (m.userData.u && m.userData.u.uHighlight) m.userData.u.uHighlight.value = 0;
    }
  }

  selectPart(rec) {
    this._clearAllHighlights();
    this.selected = rec || null;
    this.activeSymptom = null;
    let refInfo = null;
    if (rec) {
      const m = this._ensureOwnMat(rec);
      if (m.userData.u && m.userData.u.uHighlight) m.userData.u.uHighlight.value = 1.0;
      const n = rec.meta.n.toLowerCase();
      const rk = n.includes('infraspinatus') ? 'infraspinatus' : n.includes('supraspinatus') ? 'supraspinatus' : rec.mKey;
      refInfo = TRIGGER_REFERRALS[rk] || null;
      if (refInfo) {
        this.sharedU.uRefZone.value.set(refInfo.pos[0], refInfo.pos[1], refInfo.pos[2], refInfo.radius);
        this.sharedU.uDermMode.value = 0;
        if (this.layers.skin < 0.16) this.layers.skin = 0.22;
      } else {
        this.sharedU.uRefZone.value.set(0, 0, 0, 0);
      }
    } else {
      this.isolated = false;
      this.sharedU.uRefZone.value.set(0, 0, 0, 0);
    }
    this._applyLayerState();
    if (this.cb.onSelect) {
      this.cb.onSelect(rec ? {
        name: rec.meta.n,
        cat: rec.cat,
        mKey: rec.mKey,
        note: getClinicalNote(rec.meta.n, rec.cat, rec.mKey),
        referral: refInfo ? refInfo.explain : null,
        tension: rec.mKey && this.metrics ? this.metrics.muscles[rec.mKey] : null,
        overload: rec.mKey && this.metrics ? this.metrics.muscleOverload[rec.mKey] : null,
        isolated: this.isolated
      } : null);
    }
  }

  selectMuscleByKey(mKey) {
    const rec = this.parts.find(r => r.cat === 'muscle' && r.mKey === mKey);
    if (rec) this.selectPart(rec);
  }

  setSymptomZone(zoneId) {
    this._clearAllHighlights();
    this.selected = null;
    this.isolated = false;
    if (!zoneId) {
      this.activeSymptom = null;
      if (this.sharedU) {
        this.sharedU.uDermMode.value = 0;
        this.sharedU.uRefZone.value.set(0, 0, 0, 0);
      }
      this._applyLayerState();
      return null;
    }
    const z = SYMPTOM_ZONES.find(s => s.id === zoneId);
    if (!z) return null;
    this.activeSymptom = z;
    if (this.sharedU) {
      this.sharedU.uDermMode.value = z.dermMode || 0;
      if (!z.dermMode && z.referralMuscleKeys && z.referralMuscleKeys.length) {
        const ref = TRIGGER_REFERRALS[z.referralMuscleKeys[0]];
        if (ref) this.sharedU.uRefZone.value.set(ref.pos[0], ref.pos[1], ref.pos[2], ref.radius);
        else this.sharedU.uRefZone.value.set(0, 0, 0, 0);
      } else {
        this.sharedU.uRefZone.value.set(0, 0, 0, 0);
      }
    }
    for (const r of this.parts) {
      const n = r.meta.n.toLowerCase();
      if (z.highlightParts.some(sub => n.includes(sub))) {
        const m = this._ensureOwnMat(r);
        if (m.userData.u && m.userData.u.uHighlight) m.userData.u.uHighlight.value = 1.0;
      }
    }
    if (this.layers.skin < 0.24) this.layers.skin = 0.28;
    if (z.viewKey) this.setView(z.viewKey);
    this._applyLayerState();
    return z;
  }

  setLookMode(mode) {
    this.lookMode = mode;
    if (this.sharedU) this.sharedU.uLookMode.value = mode;
    this.scene.background = this.backdrops[mode] || this.backdrops[0];
    document.body.classList.toggle('mood-light', mode === 1);
    document.body.classList.toggle('mood-xray', mode === 2);
    if (mode === 1) {
      this.hemiLight.intensity = 0.50;
      this.keyLight.intensity = 1.48;
      this.fillLight.intensity = 0.54;
      this.rimLight.intensity = 0.78;
      this.renderer.toneMappingExposure = 0.96;
      this.pedestal.visible = false;
      this.ringMat.color.set(0x7c6f60);
      this.ringMat.opacity = 0.16;
      if (this.bloom) {
        this.bloom.strength = 0.03;
        this.bloom.radius = 0.32;
        this.bloom.threshold = 0.96;
      }
    } else if (mode === 2) {
      this.hemiLight.intensity = 0.14;
      this.keyLight.intensity = 0.72;
      this.fillLight.intensity = 0.34;
      this.rimLight.intensity = 1.28;
      this.renderer.toneMappingExposure = 1.02;
      this.pedestal.visible = false;
      this.ringMat.color.set(0x2898c8);
      this.ringMat.opacity = 0.28;
      if (this.bloom) {
        this.bloom.strength = 0.26;
        this.bloom.radius = 0.52;
        this.bloom.threshold = 0.82;
      }
    } else {
      this.hemiLight.intensity = 0.30;
      this.keyLight.intensity = 1.68;
      this.fillLight.intensity = 0.36;
      this.rimLight.intensity = 1.45;
      this.renderer.toneMappingExposure = 0.96;
      this.pedestal.visible = true;
      this.ringMat.color.set(0x8f747d);
      this.ringMat.opacity = 0.22;
      if (this.bloom) {
        this.bloom.strength = 0.16;
        this.bloom.radius = 0.44;
        this.bloom.threshold = 0.88;
      }
    }
    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = mode === 1 ? 0.56 : mode === 2 ? 0.28 : 0.50;
    }
    this._applyLayerState(); // CRITICAL: flips X-Ray bone/muscle translucency immediately!
  }

  setDermOpacity(val) {
    const u = this.baseMats?.matSkin?.userData?.u;
    if (u && u.uDermOpacity) u.uDermOpacity.value = val;
  }

  setFloorVisible(on) {
    const vis = !!on;
    if (this.pedestal) this.pedestal.visible = vis;
    if (this.ring) this.ring.visible = vis;
  }

  setDeterministicMode(on) {
    this.deterministicMode = !!on;
    if (this.deterministicMode) {
      if (this._raf) {
        cancelAnimationFrame(this._raf);
        this._raf = null;
      }
      this.controls.enableDamping = false;
      this.camAnim = null;
      this.demoOn = false;
    } else {
      this.controls.enableDamping = true;
      if (!this._raf && this.rig) this._startLoop();
    }
  }

  renderFrameAt(sec) {
    if (!this.rig) return;
    this.applyPoseNow(this.currentPose, sec, true);
    const pulse = RM ? 0.8 : 0.62 + 0.38 * Math.sin(sec * 5.2);
    this.sharedU.uTime.value = sec;
    this.sharedU.uPulse.value = pulse;

    if (this.layers.signals && this.metrics) {
      const painAmt = this.tosMode === 'neuro' ? clamp((this.metrics.irr - 0.18) / 0.75, 0, 1) : 0;
      this.sharedU.uBrainGlow.value.set(
        0.35 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(sec * 3.8), 2),
        painAmt * (0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(sec * 7.2), 2)),
        0.30 + 0.40 * Math.pow(0.5 + 0.5 * Math.sin(sec * 2.9 + 1.0), 2)
      );
    } else {
      this.sharedU.uBrainGlow.value.set(0, 0, 0);
    }

    if (this.flows) {
      this.flows.updateUniforms(sec, this.metrics, this.tosMode, this.lookMode, this.layers.signals, this.layers.blood);
    }

    if (this.lig && this.metrics) {
      const m = this.metrics;
      this.lig.update({
        cc: { pos: m.ccCenter, sev: m.ccSev, line: m.ccLine },
        is: { pos: m.isCenter, sev: m.isSev },
        sa: { pos: m.saCenter, sev: m.saSev, line: m.saLine },
        pm: { pos: m.pmCenter, sev: m.pmSev },
        ss: { pos: m.ssCenter, sev: m.ssSev },
        cu: { pos: m.cuCenter, sev: m.cuSev },
        ct: { pos: m.ctCenter, sev: m.ctSev },
        saSev: m.saSev,
        time: sec,
        pulse,
        showPinchZones: this.layers.pinchZones
      });
    }

    this.camera.lookAt(this.controls.target);
    this.camera.updateMatrixWorld(true);
    this._sortTransparentMuscles();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this._updateLabels();
  }

  setTosMode(modeId) {
    this.tosMode = modeId;
    if (this.sharedU) this.sharedU.uTosMode.value = modeId === 'venous' ? 1 : modeId === 'arterial' ? 2 : 0;
  }

  setBreathMode(mode) { this.breathMode = mode === 'chest' ? 'chest' : 'belly'; this.dirtyPose = true; }
  setPlayMotion(on) { this.playMotion = !!on; }
  setTurntable(on) { this.turntable = !!on; this.controls.autoRotate = this.turntable; }
  setIsolate(flag) { this.isolated = !!(flag && this.selected); this._applyLayerState(); }
  setLayer(key, val) { this.layers[key] = val; this._applyLayerState(); }

  _applyLayerState() {
    if (!this.parts.length) return;
    const peel = this.layers.peel;
    const supAlpha = clamp(1 - peel * 2.0, 0, 1);
    const deepAlpha = clamp(1 - (peel - 0.5) * 2.0, 0, 1);
    const iso = this.isolated && this.selected;
    const isXray = this.lookMode === 2;

    // Flip shared bone translucency cleanly in X-Ray mode!
    for (const bm of [this.baseMats.matBone, this.baseMats.matBoneCart]) {
      const wantTrans = isXray;
      if (bm.transparent !== wantTrans) {
        bm.transparent = wantTrans;
        bm.depthWrite = !wantTrans;
        bm.needsUpdate = true;
      }
    }

    for (const r of this.parts) {
      let vis = true;
      let alpha = 1.0;
      if (r.cat === 'skin') {
        alpha = this.layers.skin;
        vis = alpha > 0.01;
        if (this.skinDepthMesh) this.skinDepthMesh.visible = vis;
      } else if (r.cat === 'bone') {
        vis = this.layers.bones;
      } else if (r.cat === 'boneL') {
        vis = this.layers.bones && this.layers.leftRef;
        alpha = 0.14;
      } else if (r.cat === 'vessel') {
        vis = this.layers.vessels;
      } else if (r.cat === 'nerve' || r.cat === 'cord') {
        vis = this.layers.nerves;
      } else if (r.cat === 'brain') {
        vis = this.layers.brain;
        alpha = 0.78;
      } else if (r.cat === 'muscle') {
        if (r.L === 1) { vis = this.layers.musclesSup && supAlpha > 0.03; alpha = supAlpha; }
        else { vis = this.layers.musclesDeep && deepAlpha > 0.03; alpha = deepAlpha; }
        // In X-Ray mode, turn muscles into translucent smoky glass so bones & pinched nerves shine right through!
        if (isXray) alpha *= (r.L === 1 ? 0.13 : 0.22);
      }

      if (iso && r !== this.selected) {
        if (r.cat === 'bone') { alpha = Math.min(alpha, 0.22); vis = true; }
        else if (r.cat === 'nerve' || r.cat === 'cord') alpha = Math.min(alpha, 0.28);
        else if (r.cat === 'skin') { vis = false; if (this.skinDepthMesh) this.skinDepthMesh.visible = false; }
        else { alpha = Math.min(alpha, 0.08); if (r.cat === 'muscle') vis = alpha > 0.025; }
      }

      const mat = r.mesh.material;
      if (r.cat === 'muscle' || (iso && r.customMat)) {
        const useTrans = alpha < 0.99;
        mat.userData.u.uAlpha.value = alpha;
        if (mat.transparent !== useTrans) {
          mat.transparent = useTrans;
          mat.depthWrite = !useTrans;
          if (r.cat === 'muscle') mat.side = useTrans ? THREE.FrontSide : THREE.DoubleSide;
          mat.needsUpdate = true;
        }
      } else if (r.cat === 'skin') {
        mat.userData.u.uAlpha.value = alpha;
      } else if (r.cat === 'bone' && r.customMat) {
        const useTrans = isXray || (iso && r !== this.selected);
        r.customMat.userData.u.uAlpha.value = alpha;
        if (r.customMat.transparent !== useTrans) {
          r.customMat.transparent = useTrans;
          r.customMat.depthWrite = !useTrans;
          r.customMat.needsUpdate = true;
        }
      } else if (iso && r !== this.selected && r.cat !== 'boneL') {
        const m = this._ensureOwnMat(r);
        m.userData.u.uAlpha.value = alpha;
        if (!m.transparent) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; }
      } else if (!iso && r.customMat && r !== this.selected && !(this.activeSymptom && mat.userData.u?.uHighlight?.value > 0.5)) {
        r.mesh.material = r.baseMat;
      }
      r.mesh.visible = vis;
    }

    if (this.lig) {
      this.lig.group.visible = true;
      for (const ch of this.lig.group.children) {
        if (ch.name === 'pinch_zone_indicators') ch.visible = this.layers.pinchZones;
        else ch.visible = this.layers.ligaments;
      }
    }
    if (this.flows) {
      this.flows.signalGroup.visible = this.layers.signals;
      this.flows.bloodGroup.visible = this.layers.blood;
    }
  }

  _sortTransparentMuscles() {
    if (this.layers.peel < 0.01 && this.lookMode !== 2) return;
    const camP = this.camera.position;
    const tmp = new THREE.Vector3();
    for (const r of this.parts) {
      if (r.cat !== 'muscle' || !r.mesh.visible) continue;
      tmp.copy(r.center).applyMatrix4(this.rig.boneMats[r.domBone]);
      const d = tmp.distanceTo(camP);
      // Higher renderOrder = drawn later (closer to camera!). Keep deep L=2 behind sup L=1.
      const band = r.L === 1 ? 14 : 10;
      r.mesh.renderOrder = band + clamp(Math.round((120 - d) / 30), 0, 3);
    }
  }

  setPreset(id, instant = false) {
    const p = PRESETS[id];
    if (!p) return;
    this.activePreset = id;
    this.animKey = p.anim || null;
    this.animBasePose = { ...p.pose };
    this.animT0 = performance.now();
    if (instant || RM) {
      this.fromPose = null;
      this.targetPose = null;
      this.currentPose = { ...p.pose };
      this.applyPoseNow(this.currentPose, 0);
    } else {
      this.fromPose = { ...this.currentPose };
      this.targetPose = { ...p.pose };
      this.poseT0 = performance.now();
      this.poseDur = 950;
    }
  }

  setPoseDirect(pose, fromUser = true) {
    if (fromUser) {
      this.fromPose = null;
      this.targetPose = null;
      this.activePreset = null;
      this.animKey = null;
      this.demoOn = false;
    }
    this.currentPose = { ...pose };
    this.dirtyPose = true;
  }

  setRhythm(on) { this.rhythmOn = !!on; this.dirtyPose = true; }
  setDemo(on) { this.demoOn = !!on; this.demoLast = performance.now(); }

  applyPoseNow(pose, sec = 0, forceUi = false) {
    if (!this.rig) return;
    const effPose = this.rhythmOn && this.activePreset === null ? ShoulderRig.withRhythm(pose) : pose;
    const breathSpeed = this.breathMode === 'chest' ? 2.4 : 1.05;
    const breathPhase = this.playMotion && !RM ? sec * breathSpeed : (this.breathMode === 'chest' ? Math.PI : 0);

    const m = this.rig.applyPose(effPose, false, {
      breathMode: this.breathMode,
      breathPhase,
      animKey: this.animKey
    });
    this.metrics = m;

    // Update dynamic Bishop-frame nerve tubes with REAL elliptical pinch compression & edema!
    if (this.nerveSys) this.nerveSys.update(this.rig.boneMats, m);
    // Update glowing physiological tubular flow ribbons!
    if (this.flows) this.flows.updateGeometry(this.rig.boneMats, m);

    // Update ALL 7 pinch tunnel uniforms in GLSL
    this.sharedU.uPinchCC.value.set(m.ccCenter.x, m.ccCenter.y, m.ccCenter.z, m.ccSev);
    this.sharedU.uPinchIS.value.set(m.isCenter.x, m.isCenter.y, m.isCenter.z, m.isSev);
    this.sharedU.uPinchSA.value.set(m.saCenter.x, m.saCenter.y, m.saCenter.z, m.saSev);
    this.sharedU.uPinchPM.value.set(m.pmCenter.x, m.pmCenter.y, m.pmCenter.z, m.pmSev);
    this.sharedU.uPinchSS.value.set(m.ssCenter.x, m.ssCenter.y, m.ssCenter.z, m.ssSev);
    this.sharedU.uPinchCU.value.set(m.cuCenter.x, m.cuCenter.y, m.cuCenter.z, m.cuSev);
    this.sharedU.uPinchCT.value.set(m.ctCenter.x, m.ctCenter.y, m.ctCenter.z, m.ctSev);

    this.baseMats.matNerveDyn.userData.u.uStretch.value = m.stretchNorm;
    this.baseMats.matCordDyn.userData.u.uStretch.value = m.stretchNorm * 0.45;
    this.baseMats.matCordLbs.userData.u.uStretch.value = m.stretchNorm * 0.35;

    for (const r of this.parts) {
      if ((r.cat === 'nerve' || r.cat === 'cord') && r.customMat) {
        r.customMat.userData.u.uStretch.value = r.cat === 'cord' ? m.stretchNorm * 0.4 : m.stretchNorm;
      }
      if (r.cat === 'muscle') {
        const act = m.muscles[r.mKey] ?? 0.30;
        const ovl = m.muscleOverload?.[r.mKey] ?? Math.max(0, (act - 0.58) / 0.42);
        const u = r.mesh.material.userData.u;
        u.uActive.value = act;
        if (u.uOverload) u.uOverload.value = ovl;
        // True origin-to-insertion fiber strain -> Poisson radial deformation (shorten = bulge, lengthen = thin!)
        let strain = 0;
        try { strain = this.rig.computeStrain(r.meta.n) || 0; } catch { strain = 0; }
        const bulge = clamp(-0.55 * strain + (ovl - 0.25) * 0.06, -0.14, 0.22);
        u.uBulge.value = bulge;
      }
    }

    const nowMs = performance.now();
    if (this.cb.onMetrics && (forceUi || sec === 0 || nowMs - this.lastMetricsUi > 85)) {
      this.lastMetricsUi = nowMs;
      this.cb.onMetrics(m, effPose);
    }
  }

  setView(key, instant = false) {
    const v = VIEWS[key];
    if (!v) return;
    this.currentViewKey = key;
    const tg = new THREE.Vector3().fromArray(v.target);
    const p = new THREE.Vector3().fromArray(v.pos);
    const offset = p.clone().sub(tg);
    if (this.rig) {
      if (key === 'elbow') tg.copy(this.rig.cuCenter);
      else if (key === 'wrist') tg.copy(this.rig.ctCenter);
      else if (key === 'hand') tg.copy(new THREE.Vector3().fromArray(v.target).applyMatrix4(this.rig.boneMats[4]));
    }
    const aspectScale = this.camera.aspect < 1 ? Math.pow(this.camera.aspect, -0.65) : 1;
    const pos = offset.multiplyScalar(aspectScale).add(tg);
    if (instant || RM) {
      this.camera.position.copy(pos);
      this.controls.target.copy(tg);
      this.camAnim = null;
    } else {
      this.camAnim = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos, t1: tg, s: performance.now(), d: 780 };
    }
  }

  focusTunnel(siteId, instant = false) {
    if (!this.metrics) return;
    const m = this.metrics;
    const map = {
      cc: { tg: m.ccCenter, off: [-8, 3.5, 20] },
      is: { tg: m.isCenter, off: [-14, 3, 18] },
      sa: { tg: m.saCenter, off: [-16, 4, 14] },
      pm: { tg: m.pmCenter, off: [-9, 2, 22] },
      ss: { tg: m.ssCenter, off: [-8, 5, -20] },
      cu: { tg: m.cuCenter, off: [4, 2, -24] },
      ct: { tg: m.ctCenter, off: [-5, 3, 24] },
      tr: { tg: m.ccCenter, off: [-13, 3, 26] }
    };
    const cfg = map[siteId] || map.cc;
    const tg = cfg.tg.clone();
    const pos = tg.clone().add(new THREE.Vector3(...cfg.off));
    if (instant || RM) {
      this.camera.position.copy(pos);
      this.controls.target.copy(tg);
      this.camAnim = null;
    } else {
      this.camAnim = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos, t1: tg, s: performance.now(), d: 780 };
    }
  }

  resize() {
    const w = Math.max(1, this.stageEl.clientWidth);
    const h = Math.max(1, this.stageEl.clientHeight);
    const pr = Math.min(2, devicePixelRatio || 1);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
  }

  _updateLabels() {
    const w = this.stageEl.clientWidth, h = this.stageEl.clientHeight;
    if (!this.layers.labels || !this.metrics) {
      for (const L of this.labelItems) L.el.style.visibility = 'hidden';
      return;
    }
    const used = [];
    const pd = new THREE.Vector3();
    const m = this.metrics;
    const peel = this.layers.peel;

    for (const L of this.labelItems) {
      let show = !!L.part && L.part.mesh.visible;
      if (show && L.layer === 'muscles' && peel > 0.85) show = false;
      if (show && L.layer === 'bones' && !this.layers.bones) show = false;
      if (show && L.layer === 'nerves' && !this.layers.nerves) show = false;
      if (show && L.layer === 'brain' && !this.layers.brain) show = false;
      if (show) {
        if (L.part.isDynamicNerve) {
          L.anchorW.copy(L.part.center);
          L.nvW.copy(L.nvRest);
        } else {
          L.anchorW.copy(L.part.center).applyMatrix4(this.rig.boneMats[L.part.domBone]);
          L.nvW.copy(L.nvRest).applyMatrix3(this.rig.boneNormMats[L.part.domBone]).normalize();
        }
        pd.copy(this.camera.position).sub(L.anchorW).normalize();
        show = pd.dot(L.nvW) > 0.08;
      }
      if (show) {
        let status = '', cls = '';
        if (L.role === 'cubital') {
          status = m.cuSev > 0.35 ? 'pinching ulnar nerve' : 'ulnar nerve groove';
          cls = m.cuSev > 0.35 ? 'hot' : '';
        } else if (L.role === 'carpal') {
          status = m.ctSev > 0.35 ? 'tight tunnel' : 'median nerve roof';
          cls = m.ctSev > 0.35 ? 'hot' : '';
        } else if (L.staticText) {
          status = L.staticText;
        } else if (L.mKey) {
          const v = m.muscles[L.mKey] ?? 0.3;
          const ov = m.muscleOverload?.[L.mKey] ?? 0;
          const isStab = L.mKey === 'serratus' || L.mKey === 'lowerTrap';
          if (ov > 0.45) { status = 'overloaded'; cls = 'hot'; }
          else if (isStab && v < 0.24) { status = 'underactive'; cls = 'hot'; }
          else if (v > 0.48) { status = 'supporting'; cls = 'calm'; }
          else { status = 'relaxed'; cls = 'calm'; }
        } else if (L.role === 'plexus') {
          if (m.ccSev > 0.45) { status = 'squeezed at collarbone'; cls = 'hot'; }
          else if (m.isSev > 0.45) { status = 'narrowed at scalenes'; cls = 'hot'; }
          else if (m.stretchNorm > 0.4) { status = 'under traction'; cls = 'hot'; }
          else { status = 'slack'; cls = 'calm'; }
        } else if (L.role === 'cc' && m.ccSev > 0.4) {
          status = `gap ${m.ccMm.toFixed(1)} mm`; cls = 'hot';
        } else if (L.role === 'rib1') {
          status = m.ccSev > 0.4 ? 'nerve floor (pinching)' : (this.breathMode === 'chest' ? 'lifting on inhale' : 'outlet floor');
          cls = m.ccSev > 0.4 ? 'hot' : '';
        } else if (L.role === 'scap') {
          status = this.currentPose.tilt > 8 ? 'tipped forward' : this.currentPose.prot < -10 ? 'pinned back' : 'flat on ribs';
          cls = status === 'flat on ribs' ? 'calm' : 'hot';
        }
        L.sp.textContent = status;
        L.sp.hidden = !status;
        L.el.classList.toggle('hot', cls === 'hot');
        L.el.classList.toggle('calm', cls === 'calm');
        const lw = Math.max(L.name.length, status.length) * 6.4 + 22;
        const lh = status ? 36 : 24;
        pd.copy(L.anchorW).project(this.camera);
        const x = (pd.x + 1) * 0.5 * w, y = (1 - pd.y) * 0.5 * h;
        show = pd.z < 1 && x > 14 && x < w - 14 && y > 96 && y < h - 86;
        const flip = x + 12 + lw > w - 8;
        const bx = flip ? x - 12 - lw : x + 12;
        const rect = [bx, y - lh / 2, bx + lw, y + lh / 2];
        if (show && (rect[0] < 6 || used.some(u => rect[0] < u[2] && rect[2] > u[0] && rect[1] < u[3] && rect[3] > u[1]))) show = false;
        if (show) {
          used.push(rect);
          L.el.classList.toggle('flip', flip);
          L.el.style.transform = `translate(${Math.round(bx)}px, ${Math.round(y)}px) translateY(-50%)`;
        }
      }
      L.el.style.visibility = show ? 'visible' : 'hidden';
    }
  }

  _startLoop() {
    if (this.deterministicMode) return;
    const order = ['off', 'set', 'forced', 'overhead', 'desk', 'stretch', 'tote', 'phone', 'roos', 'chintuck', 'wallslide', 'nerveglide'];
    const tick = t => {
      if (this.deterministicMode) { this._raf = null; return; }
      this._raf = requestAnimationFrame(tick);
      const sec = t * 0.001;

      if (this.demoOn && t - this.demoLast > 3800) {
        this.demoLast = t;
        this.demoIdx = (this.demoIdx + 1) % order.length;
        const id = order[this.demoIdx];
        this.setPreset(id, false);
        if (this.cb.onPresetAuto) this.cb.onPresetAuto(id);
      }

      if (this.targetPose && this.fromPose) {
        const u = RM ? 1 : clamp((t - this.poseT0) / this.poseDur, 0, 1);
        const e = ease(u);
        for (const k in this.targetPose) {
          this.currentPose[k] = this.fromPose[k] + (this.targetPose[k] - this.fromPose[k]) * e;
        }
        this.dirtyPose = true;
        if (u >= 1) { this.targetPose = null; this.fromPose = null; }
      } else if (this.animKey && this.animBasePose && this.playMotion && !RM) {
        const aSec = (t - this.animT0) * 0.001;
        this.currentPose = ShoulderRig.animatePose(this.animBasePose, this.animKey, aSec);
        this.dirtyPose = true;
      }

      // Live breathing runs continuously in BOTH Belly (gentle 0.65°) & Chest (5.7°) modes!
      if (this.playMotion && !RM) this.dirtyPose = true;

      if (this.dirtyPose) {
        this.applyPoseNow(this.currentPose, sec);
        this.dirtyPose = false;
      }

      const pulse = RM ? 0.8 : 0.62 + 0.38 * Math.sin(sec * 5.2);
      this.sharedU.uTime.value = sec;
      this.sharedU.uPulse.value = pulse;

      // Brain cortical arrival glows synchronized with flow ribbon wave
      if (this.layers.signals && this.metrics) {
        const painAmt = this.tosMode === 'neuro' ? clamp((this.metrics.irr - 0.18) / 0.75, 0, 1) : 0;
        this.sharedU.uBrainGlow.value.set(
          0.35 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(sec * 3.8), 2),
          painAmt * (0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(sec * 7.2), 2)),
          0.30 + 0.40 * Math.pow(0.5 + 0.5 * Math.sin(sec * 2.9 + 1.0), 2)
        );
      } else {
        this.sharedU.uBrainGlow.value.set(0, 0, 0);
      }

      if (this.flows) {
        this.flows.updateUniforms(sec, this.metrics, this.tosMode, this.lookMode, this.layers.signals, this.layers.blood);
      }

      if (this.lig && this.metrics) {
        const m = this.metrics;
        this.lig.update({
          cc: { pos: m.ccCenter, sev: m.ccSev, line: m.ccLine },
          is: { pos: m.isCenter, sev: m.isSev },
          sa: { pos: m.saCenter, sev: m.saSev, line: m.saLine },
          pm: { pos: m.pmCenter, sev: m.pmSev },
          ss: { pos: m.ssCenter, sev: m.ssSev },
          cu: { pos: m.cuCenter, sev: m.cuSev },
          ct: { pos: m.ctCenter, sev: m.ctSev },
          saSev: m.saSev,
          time: sec,
          pulse,
          showPinchZones: this.layers.pinchZones
        });
      }

      if (this.camAnim) {
        const u = clamp((t - this.camAnim.s) / this.camAnim.d, 0, 1);
        const e = ease(u);
        this.camera.position.lerpVectors(this.camAnim.p0, this.camAnim.p1, e);
        this.controls.target.lerpVectors(this.camAnim.t0, this.camAnim.t1, e);
        if (u >= 1) this.camAnim = null;
      }

      this.controls.update();
      this._sortTransparentMuscles();
      if (this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
      this._updateLabels();
    };
    this._raf = requestAnimationFrame(tick);
  }
}

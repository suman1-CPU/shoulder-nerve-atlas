// viewer.js: Three.js BodyParts3D ultra-realistic shoulder & nerve renderer.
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
import { PRESETS, VIEWS, LABELS, getClinicalNote } from './data.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export class ShoulderViewer {
  constructor(canvas, stageEl, labelsEl, callbacks = {}) {
    this.canvas = canvas;
    this.stageEl = stageEl;
    this.labelsEl = labelsEl;
    this.cb = callbacks;

    this.layers = {
      skin: 0.10,
      peel: 0.0,         // 0 = full muscles, 0.5 = outer peeled (deep cuff/scalenes shown), 1.0 = no muscles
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
    this.demoOn = false;
    this.demoIdx = 0;
    this.demoLast = 0;

    this.currentPose = { ...PRESETS.off.pose };
    this.targetPose = null;
    this.fromPose = null;
    this.poseT0 = 0;
    this.poseDur = 1100;

    this.selected = null;
    this.isolated = false;
    this.hovered = null;
    this.activePreset = 'off';
    this.metrics = null;
    this.parts = [];
    this.labelItems = [];
    this.camAnim = null;
    this.dirtyPose = true;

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
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.setClearColor(0x030203, 1);

    this.scene = new THREE.Scene();
    // Subtle dark obsidian-burgundy radial studio backdrop (museum anatomy photography feel)
    const skyCv = document.createElement('canvas');
    skyCv.width = skyCv.height = 512;
    const sx = skyCv.getContext('2d');
    const sg = sx.createRadialGradient(240, 200, 12, 256, 256, 360);
    sg.addColorStop(0, '#2a1d22');
    sg.addColorStop(0.52, '#140e12');
    sg.addColorStop(1, '#080608');
    sx.fillStyle = sg;
    sx.fillRect(0, 0, 512, 512);
    const skyTex = new THREE.CanvasTexture(skyCv);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = skyTex;
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 450);
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.08,
      minDistance: 12,
      maxDistance: 190,
      rotateSpeed: 0.85,
      zoomSpeed: 0.95
    });
    // Cancel camera tween if user drags
    this.controls.addEventListener('start', () => { this.camAnim = null; });

    // Subtle selective bloom: only fiery nerve pinch halos & signal sparks bloom softly
    try {
      const w = Math.max(1, this.stageEl.clientWidth);
      const h = Math.max(1, this.stageEl.clientHeight);
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.38, 0.96);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
    }
  }

  _initScene() {
    // Photographic 3-point + studio HDRI lighting
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envFallback = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envFallback;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.36;

    // Upgrade to real CC0 Poly Haven HDRI softbox reflections if available
    new RGBELoader().load(
      './assets/studio.hdr',
      hdr => {
        const envTex = pmrem.fromEquirectangular(hdr).texture;
        this.scene.environment = envTex;
        if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.42;
        hdr.dispose();
        pmrem.dispose();
      },
      undefined,
      () => { pmrem.dispose(); }
    );

    // Rich dark studio hemisphere + warm sculpted key + cool fill + strong rim light
    this.scene.add(new THREE.HemisphereLight(0xffe8d6, 0x160f14, 0.32));

    const key = new THREE.DirectionalLight(0xfff1e0, 1.45);
    key.position.set(-28, 38, 46);
    this.camera.add(key);

    const fill = new THREE.DirectionalLight(0x7aa0dc, 0.38);
    fill.position.set(42, 12, 22);
    this.camera.add(fill);

    const rim = new THREE.DirectionalLight(0xffc9b0, 1.15);
    rim.position.set(16, 22, -48);
    this.scene.add(rim);

    // Soft radial anatomical studio backdrop disc far below feet/arm
    const bgCv = document.createElement('canvas');
    bgCv.width = bgCv.height = 512;
    const bx = bgCv.getContext('2d');
    const rg = bx.createRadialGradient(256, 256, 10, 256, 256, 256);
    rg.addColorStop(0, 'rgba(62, 42, 49, 0.55)');
    rg.addColorStop(0.55, 'rgba(26, 18, 22, 0.25)');
    rg.addColorStop(1, 'rgba(13, 9, 11, 0.0)');
    bx.fillStyle = rg;
    bx.fillRect(0, 0, 512, 512);
    const bgTex = new THREE.CanvasTexture(bgCv);
    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 110),
      new THREE.MeshBasicMaterial({ map: bgTex, transparent: true, depthWrite: false })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(-8, -73, 2);
    this.scene.add(disc);

    // Subtle concentric studio compass ring under the model
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(24, 24.25, 96),
      new THREE.MeshBasicMaterial({ color: 0x8f747d, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(-8, -72.9, 2);
    this.scene.add(ring);
  }

  async load(onProgress = () => {}) {
    onProgress(0.12, 'Loading anatomy manifest...');
    const mRes = await fetch('./data/out/model.json');
    if (!mRes.ok) throw new Error('Could not load model.json');
    const model = await mRes.json();

    onProgress(0.32, 'Downloading 3D BodyParts3D geometry (8.8 MB)...');
    const bRes = await fetch('./data/out/model.bin');
    if (!bRes.ok) throw new Error('Could not load model.bin');
    const raw = await bRes.arrayBuffer();

    onProgress(0.62, 'Building biomechanical rig & PBR textures...');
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

    onProgress(0.76, 'Preparing 391 anatomical structures...');
    await new Promise(r => requestAnimationFrame(r));
    this._buildMeshes(model, raw);

    onProgress(0.88, 'Adding ligaments, bursa & nerve pathways...');
    this.lig = buildLigamentsAndBursa(model, raw, this.sharedU, this.tex);
    this.scene.add(this.lig.group);

    this._buildSignals(model);
    this._buildLabels();
    this._bindPointer();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.stageEl);
    this.resize();
    this.setView('back', true);
    this.applyPoseNow(this.currentPose);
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

    // Shared materials where per-part uniforms aren't required
    const matBone = createBoneMaterial(this.sharedU, this.tex, { faded: false });
    const matBoneL = createBoneMaterial(this.sharedU, this.tex, { faded: true });
    const matArt = createVesselMaterial(this.sharedU, this.tex, { isVein: false });
    const matVein = createVesselMaterial(this.sharedU, this.tex, { isVein: true });
    const matNerve = createNerveMaterial(this.sharedU, this.tex, { isCord: false });
    const matCord = createNerveMaterial(this.sharedU, this.tex, { isCord: true });
    const matBrain = createBrainMaterial(this.sharedU, this.tex);
    const matSkin = createSkinMaterial(this.sharedU);

    // Notice: per-part highlight uses dedicated materials only for muscles & selectable cloning on demand
    this.baseMats = { matBone, matBoneL, matArt, matVein, matNerve, matCord, matBrain, matSkin };
    this.pickables = [];
    this.partByName = new Map();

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

      const siRaw = new Uint8Array(raw, p.s, nv * 4);
      const swRaw = new Uint8Array(raw, p.w, nv * 4);
      const siCopy = new Uint8Array(siRaw);
      const swCopy = new Uint8Array(swRaw);
      this.rig.assignNeckWeights(p, pos, siCopy, swCopy);

      const siF = new Float32Array(nv * 4);
      const swF = new Float32Array(nv * 4);
      const gSum = new Float32Array(9);
      for (let i = 0; i < nv; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const g = siCopy[i * 4 + k];
          const w = swCopy[i * 4 + k];
          siF[i * 4 + k] = g;
          swF[i * 4 + k] = w;
          sum += w;
          gSum[g] += w;
        }
        const inv = sum > 0 ? 1 / sum : 1;
        for (let k = 0; k < 4; k++) swF[i * 4 + k] *= inv;
      }
      let domBone = 0, bestG = -1;
      for (let g = 0; g < 9; g++) {
        if (gSum[g] > bestG) { bestG = gSum[g]; domBone = g; }
      }

      const idxArr = isz === 2 ? new Uint16Array(raw, io, ni) : new Uint32Array(raw, io, ni);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geom.setAttribute('aSkinIdx', new THREE.BufferAttribute(siF, 4));
      geom.setAttribute('aSkinWgt', new THREE.BufferAttribute(swF, 4));
      geom.setIndex(new THREE.BufferAttribute(idxArr, 1));
      geom.computeVertexNormals();
      geom.computeBoundingSphere();

      // Compute span along fiber axis (for tendon end blending & mid-belly bulge)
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

      let mat;
      let isCart = false;
      if (p.c === 'muscle') {
        mat = createMuscleMaterial(this.sharedU, this.tex, {
          fiberAxis: p.ax, center, span, superficial: p.L === 1
        });
      } else if (p.c === 'bone') {
        isCart = /costal cartilage|intervertebral dis/.test(p.n.toLowerCase());
        mat = isCart ? createBoneMaterial(this.sharedU, this.tex, { faded: false }) : matBone;
        if (isCart) mat.userData.u.uIsCartilage.value = 1.0;
      } else if (p.c === 'boneL') {
        mat = matBoneL;
      } else if (p.c === 'vessel') {
        mat = p.vt === 'v' ? matVein : matArt;
      } else if (p.c === 'nerve') {
        mat = matNerve;
      } else if (p.c === 'cord') {
        mat = matCord;
      } else if (p.c === 'brain') {
        mat = matBrain;
      } else {
        mat = matSkin;
      }

      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false; // GPU skinning moves vertices beyond rest bounding box
      const rec = {
        meta: p, mesh, baseMat: mat, customMat: null,
        cat: p.c, L: p.L, mKey: p.k || '', isCart,
        center, domBone,
        orderHint: p.c === 'skin' ? 30 : p.c === 'boneL' ? 5 : p.c === 'brain' ? 10 : 0
      };
      mesh.renderOrder = rec.orderHint;
      mesh.userData.part = rec;
      this.root.add(mesh);
      this.parts.push(rec);
      this.partByName.set(p.n.toLowerCase(), rec);
      if (p.c !== 'skin' && p.c !== 'boneL') this.pickables.push(mesh);
    }
  }

  _buildSignals(model) {
    this.signalGroup = new THREE.Group();
    this.bloodGroup = new THREE.Group();
    this.scene.add(this.signalGroup, this.bloodGroup);

    this.pathData = {};
    for (const [k, rawP] of Object.entries(model.paths || {})) {
      const n = rawP.p.length / 3;
      const pts = [];
      const si = [];
      const sw = [];
      const neckR = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const y = rawP.p[i * 3 + 1];
        pts.push([rawP.p[i * 3], y, rawP.p[i * 3 + 2]]);
        si.push([rawP.s[i * 4], rawP.s[i * 4 + 1], rawP.s[i * 4 + 2], rawP.s[i * 4 + 3]]);
        sw.push([rawP.w[i * 4], rawP.w[i * 4 + 1], rawP.w[i * 4 + 2], rawP.w[i * 4 + 3]]);
        neckR[i] = y > 10.5 ? 8 : y > 6.5 ? 7 : y > 3.5 ? 6 : y > 0.8 ? 5 : 0;
      }
      this.pathData[k] = {
        n, pts, si, sw, neckR,
        cur: Array.from({ length: n }, () => new THREE.Vector3())
      };
    }

    const mkDroplets = (parent, count, colorHex, size) => {
      const out = [];
      for (let i = 0; i < count; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.tex.glowSprite,
          color: colorHex,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: false
        }));
        sp.scale.set(size, size, 1);
        sp.renderOrder = 40;
        parent.add(sp);
        out.push(sp);
      }
      return out;
    };

    this.sigDrops = {
      touch: mkDroplets(this.signalGroup, 10, 0x4fd8ff, 1.5),
      pain:  mkDroplets(this.signalGroup, 14, 0xff4928, 2.0),
      motor: mkDroplets(this.signalGroup, 8,  0xffe27a, 1.5)
    };
    this.bloodDrops = {
      art:  mkDroplets(this.bloodGroup, 12, 0xff3b48, 1.25),
      art2: mkDroplets(this.bloodGroup, 8,  0xff3b48, 1.15),
      vein: mkDroplets(this.bloodGroup, 10, 0x4a93ff, 1.15)
    };
  }

  _updatePaths() {
    const M = this.rig.boneMats;
    for (const pd of Object.values(this.pathData)) {
      for (let i = 0; i < pd.n; i++) {
        const p = pd.pts[i], si = pd.si[i], sw = pd.sw[i], rem = pd.neckR[i];
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw[k] / 255;
          if (w <= 0) continue;
          const g = (si[k] === 0 && rem > 0) ? rem : si[k];
          const e = M[g].elements;
          x += (e[0] * p[0] + e[4] * p[1] + e[8]  * p[2] + e[12]) * w;
          y += (e[1] * p[0] + e[5] * p[1] + e[9]  * p[2] + e[13]) * w;
          z += (e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]) * w;
        }
        pd.cur[i].set(x, y, z);
      }
    }
  }

  _samplePath(key, u, out) {
    const pd = this.pathData[key];
    if (!pd || pd.n < 2) return false;
    const f = clamp(u, 0, 1) * (pd.n - 1);
    const i = Math.min(pd.n - 2, Math.floor(f));
    const t = f - i;
    out.lerpVectors(pd.cur[i], pd.cur[i + 1], t);
    return true;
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
      return {
        ...cfg, part, el, sp,
        nv: new THREE.Vector3().fromArray(cfg.normal).normalize(),
        anchorW: new THREE.Vector3(),
        w: 110, h: 36
      };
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

      // Transform the ray by inverse of each part's dominant bone matrix -> accurate GPU-skinned pick!
      let bestDist = Infinity, bestRec = null;
      const localRay = new THREE.Ray();
      const sphere = new THREE.Sphere();
      for (const mesh of this.pickables) {
        if (!mesh.visible) continue;
        const rec = mesh.userData.part;
        const mat = mesh.material;
        if (mat.userData.u && mat.userData.u.uAlpha && mat.userData.u.uAlpha.value < 0.08) continue;

        invM.copy(this.rig.boneMats[rec.domBone]).invert();
        localRay.copy(raycaster.ray).applyMatrix4(invM);
        sphere.copy(mesh.geometry.boundingSphere);
        if (!localRay.intersectsSphere(sphere)) continue;

        const oldRay = raycaster.ray.clone();
        raycaster.ray.copy(localRay);
        const hits = raycaster.intersectObject(mesh, false);
        raycaster.ray.copy(oldRay);
        if (hits.length && hits[0].distance < bestDist) {
          bestDist = hits[0].distance;
          bestRec = rec;
        }
      }
      return bestRec;
    };

    this.canvas.addEventListener('pointerdown', e => {
      downX = e.clientX; downY = e.clientY;
    });
    this.canvas.addEventListener('pointerup', e => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rec = hitPart(e.clientX, e.clientY);
      this.selectPart(rec);
    });
    this.canvas.addEventListener('pointermove', e => {
      if (e.buttons > 0) { if (this.cb.onHover) this.cb.onHover(null, 0, 0); return; }
      const rect = this.stageEl.getBoundingClientRect();
      const rec = hitPart(e.clientX, e.clientY);
      this.hovered = rec;
      this.canvas.style.cursor = rec ? 'pointer' : 'grab';
      if (this.cb.onHover) this.cb.onHover(rec, e.clientX - rect.left, e.clientY - rect.top);
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.hovered = null;
      if (this.cb.onHover) this.cb.onHover(null, 0, 0);
    });
  }

  _ensureOwnMat(rec) {
    if (rec.customMat) return rec.customMat;
    let m;
    const u = rec.baseMat.userData.u;
    if (rec.cat === 'muscle') return rec.baseMat;
    if (rec.cat === 'bone') m = createBoneMaterial(this.sharedU, this.tex, { faded: false });
    else if (rec.cat === 'vessel') m = createVesselMaterial(this.sharedU, this.tex, { isVein: rec.meta.vt === 'v' });
    else if (rec.cat === 'nerve') m = createNerveMaterial(this.sharedU, this.tex, { isCord: false });
    else if (rec.cat === 'cord') m = createNerveMaterial(this.sharedU, this.tex, { isCord: true });
    else if (rec.cat === 'brain') m = createBrainMaterial(this.sharedU, this.tex);
    else return rec.baseMat;
    if (rec.isCart) m.userData.u.uIsCartilage.value = 1.0;
    if (u && u.uAlpha) m.userData.u.uAlpha.value = u.uAlpha.value;
    rec.customMat = m;
    rec.mesh.material = m;
    return m;
  }

  selectPart(rec) {
    // Clear previous highlight
    if (this.selected) {
      const prev = this.selected;
      const pm = prev.customMat || prev.baseMat;
      if (pm.userData.u && pm.userData.u.uHighlight) pm.userData.u.uHighlight.value = 0;
    }
    this.selected = rec || null;
    if (rec) {
      const m = this._ensureOwnMat(rec);
      if (m.userData.u && m.userData.u.uHighlight) m.userData.u.uHighlight.value = 1.0;
    } else {
      this.isolated = false;
    }
    this._applyLayerState();
    if (this.cb.onSelect) {
      this.cb.onSelect(rec ? {
        name: rec.meta.n,
        cat: rec.cat,
        mKey: rec.mKey,
        note: getClinicalNote(rec.meta.n, rec.cat, rec.mKey),
        tension: rec.mKey && this.metrics ? this.metrics.muscles[rec.mKey] : null,
        isolated: this.isolated
      } : null);
    }
  }

  setIsolate(flag) {
    this.isolated = !!(flag && this.selected);
    this._applyLayerState();
  }

  setLayer(key, val) {
    this.layers[key] = val;
    this._applyLayerState();
  }

  _applyLayerState() {
    if (!this.parts.length) return;
    const peel = this.layers.peel; // 0..1
    const supAlpha = clamp(1 - peel * 2.0, 0, 1);         // fades out 0 -> 0.5
    const deepAlpha = clamp(1 - (peel - 0.5) * 2.0, 0, 1);// fades out 0.5 -> 1.0
    const iso = this.isolated && this.selected;

    for (const r of this.parts) {
      let vis = true;
      let alpha = 1.0;
      if (r.cat === 'skin') {
        alpha = this.layers.skin;
        vis = alpha > 0.01;
      } else if (r.cat === 'bone') {
        vis = this.layers.bones;
      } else if (r.cat === 'boneL') {
        vis = this.layers.bones && this.layers.leftRef;
        alpha = 0.16;
      } else if (r.cat === 'vessel') {
        vis = this.layers.vessels;
      } else if (r.cat === 'nerve' || r.cat === 'cord') {
        vis = this.layers.nerves;
      } else if (r.cat === 'brain') {
        vis = this.layers.brain;
        alpha = 0.72;
      } else if (r.cat === 'muscle') {
        if (r.L === 1) {
          vis = this.layers.musclesSup && supAlpha > 0.03;
          alpha = supAlpha;
        } else {
          vis = this.layers.musclesDeep && deepAlpha > 0.03;
          alpha = deepAlpha;
        }
      }

      if (iso && r !== this.selected) {
        if (r.cat === 'bone') {
          alpha = Math.min(alpha, 0.22);
          vis = true;
        } else if (r.cat === 'nerve' || r.cat === 'cord') {
          alpha = Math.min(alpha, 0.28);
        } else if (r.cat === 'skin') {
          vis = false;
        } else {
          alpha = Math.min(alpha, 0.08);
          if (r.cat === 'muscle') vis = alpha > 0.03;
        }
      }

      // Apply opacity cleanly on muscle or cloned materials (use FrontSide while transparent for cleaner peeling!)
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
      } else if (iso && r !== this.selected && r.cat !== 'boneL') {
        const m = this._ensureOwnMat(r);
        m.userData.u.uAlpha.value = alpha;
        if (!m.transparent) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; }
      } else if (!iso && r.customMat && r !== this.selected) {
        r.mesh.material = r.baseMat;
      }
      r.mesh.visible = vis;
    }

    if (this.lig) {
      this.lig.group.visible = true;
      for (const ch of this.lig.group.children) {
        if (ch.name === 'pinch_zone_indicators') {
          ch.visible = this.layers.pinchZones;
        } else {
          ch.visible = this.layers.ligaments;
        }
      }
    }
    if (this.signalGroup) this.signalGroup.visible = this.layers.signals;
    if (this.bloodGroup) this.bloodGroup.visible = this.layers.blood;
  }

  setPreset(id, instant = false) {
    const p = PRESETS[id];
    if (!p) return;
    this.activePreset = id;
    if (instant || RM) {
      this.fromPose = null;
      this.targetPose = null;
      this.currentPose = { ...p.pose };
      this.applyPoseNow(this.currentPose);
    } else {
      this.fromPose = { ...this.currentPose };
      this.targetPose = { ...p.pose };
      this.poseT0 = performance.now();
      this.poseDur = 1100;
    }
  }

  setPoseDirect(pose, fromSlider = true) {
    if (fromSlider) {
      this.fromPose = null;
      this.targetPose = null;
      this.activePreset = null;
      this.demoOn = false;
    }
    this.currentPose = { ...pose };
    this.dirtyPose = true;
  }

  setRhythm(on) {
    this.rhythmOn = !!on;
    this.dirtyPose = true;
  }

  setDemo(on) {
    this.demoOn = !!on;
    this.demoLast = performance.now();
  }

  applyPoseNow(pose) {
    if (!this.rig) return;
    const effPose = this.rhythmOn && this.activePreset === null ? ShoulderRig.withRhythm(pose) : pose;
    const m = this.rig.applyPose(effPose, false);
    this.metrics = m;
    this._updatePaths();

    // Update localized nerve pinch heat uniforms directly in GLSL!
    this.sharedU.uPinchCC.value.set(m.ccCenter.x, m.ccCenter.y, m.ccCenter.z, m.ccSev);
    this.sharedU.uPinchIS.value.set(m.isCenter.x, m.isCenter.y, m.isCenter.z, m.isSev);
    this.sharedU.uPinchSA.value.set(m.saCenter.x, m.saCenter.y, m.saCenter.z, m.saSev);

    // Update nerve stretch uniform on base AND any selected/cloned nerve or cord material
    this.baseMats.matNerve.userData.u.uStretch.value = m.stretchNorm;
    this.baseMats.matCord.userData.u.uStretch.value = m.stretchNorm * 0.35;
    for (const r of this.parts) {
      if ((r.cat === 'nerve' || r.cat === 'cord') && r.customMat) {
        r.customMat.userData.u.uStretch.value = r.cat === 'cord' ? m.stretchNorm * 0.35 : m.stretchNorm;
      }
    }

    // Update every muscle's live tension & subtle radial fiber bulge
    for (const r of this.parts) {
      if (r.cat !== 'muscle') continue;
      const act = m.muscles[r.mKey] ?? 0.30;
      r.mesh.material.userData.u.uActive.value = act;
      r.mesh.material.userData.u.uBulge.value = Math.max(0, act - 0.35) * 0.20;
    }

    if (this.cb.onMetrics) this.cb.onMetrics(m, effPose);
  }

  setView(key, instant = false) {
    const v = VIEWS[key];
    if (!v) return;
    const tg = new THREE.Vector3().fromArray(v.target);
    const p = new THREE.Vector3().fromArray(v.pos);
    const aspectScale = this.camera.aspect < 1 ? Math.pow(this.camera.aspect, -0.65) : 1;
    const pos = p.sub(tg).multiplyScalar(aspectScale).add(tg);
    if (instant || RM) {
      this.camera.position.copy(pos);
      this.controls.target.copy(tg);
      this.camAnim = null;
    } else {
      this.camAnim = {
        p0: this.camera.position.clone(),
        t0: this.controls.target.clone(),
        p1: pos, t1: tg, s: performance.now(), d: 850
      };
    }
  }

  resize() {
    const w = Math.max(1, this.stageEl.clientWidth);
    const h = Math.max(1, this.stageEl.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setSize(w, h);
      this.bloom.setSize(w, h);
    }
  }

  _updateLabels() {
    const w = this.stageEl.clientWidth;
    const h = this.stageEl.clientHeight;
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
        L.anchorW.copy(L.part.center).applyMatrix4(this.rig.boneMats[L.part.domBone]);
        pd.copy(this.camera.position).sub(L.anchorW).normalize();
        show = pd.dot(L.nv) > 0.08;
      }
      if (show) {
        let status = '', cls = '';
        if (L.staticText) {
          status = L.staticText;
        } else if (L.mKey) {
          const v = m.muscles[L.mKey] ?? 0.3;
          const isStabilizer = L.mKey === 'serratus' || L.mKey === 'lowerTrap';
          if (v > 0.68) { status = isStabilizer ? 'supporting hard' : 'working hard'; cls = isStabilizer ? 'calm' : 'hot'; }
          else if (isStabilizer && v < 0.24) { status = 'underactive'; cls = 'hot'; }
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
          status = m.ccSev > 0.4 ? 'nerve floor (pinching)' : 'outlet floor'; cls = m.ccSev > 0.4 ? 'hot' : '';
        } else if (L.role === 'scap') {
          status = this.currentPose.tilt > 8 ? 'tipped forward' : this.currentPose.prot < -10 ? 'pinned back' : 'flat on ribs';
          cls = status === 'flat on ribs' ? 'calm' : 'hot';
        }
        L.sp.textContent = status;
        L.sp.hidden = !status;
        L.el.classList.toggle('hot', cls === 'hot');
        L.el.classList.toggle('calm', cls === 'calm');
        const lw = Math.max(L.name.length, status.length) * 6.5 + 22;
        const lh = status ? 38 : 24;

        pd.copy(L.anchorW).project(this.camera);
        const x = (pd.x + 1) * 0.5 * w;
        const y = (1 - pd.y) * 0.5 * h;
        show = pd.z < 1 && x > 14 && x < w - 14 && y > 62 && y < h - 46;
        const flip = x + 12 + lw > w - 8;
        const bx = flip ? x - 12 - lw : x + 12;
        const rect = [bx, y - lh / 2, bx + lw, y + lh / 2];
        if (show && (rect[0] < 6 || used.some(u => rect[0] < u[2] && rect[2] > u[0] && rect[1] < u[3] && rect[3] > u[1]))) {
          show = false;
        }
        if (show) {
          used.push(rect);
          L.el.classList.toggle('flip', flip);
          L.el.style.transform = `translate(${Math.round(bx)}px, ${Math.round(y)}px) translateY(-50%)`;
        }
      }
      L.el.style.visibility = show ? 'visible' : 'hidden';
    }
  }

  _updateSignals(t) {
    if (!this.metrics) return;
    const m = this.metrics;
    const sec = t * 0.001;
    const tmp = new THREE.Vector3();

    if (this.layers.signals) {
      // Touch: steady cyan pulses fingertip -> S1
      let s1Touch = 0;
      this.sigDrops.touch.forEach((sp, i) => {
        const u = (sec * 0.28 + i / this.sigDrops.touch.length) % 1;
        this._samplePath('touch', u, sp.position);
        sp.material.opacity = 0.72;
        if (u > 0.90) s1Touch = Math.max(s1Touch, Math.sin((u - 0.90) / 0.10 * Math.PI));
      });
      // Pain / tingle sparks: appear & accelerate whenever pinched or stretched!
      const painAmt = clamp((m.irr - 0.20) / 0.75, 0, 1);
      let s1Pain = 0;
      this.sigDrops.pain.forEach((sp, i) => {
        sp.visible = painAmt > 0.05;
        if (!sp.visible) return;
        const u = (sec * (0.34 + 0.45 * painAmt) + i / this.sigDrops.pain.length) % 1;
        this._samplePath('pain', u, sp.position);
        const s = 1.3 + 1.2 * painAmt * (0.7 + 0.3 * Math.sin(sec * 10 + i));
        sp.scale.set(s, s, 1);
        sp.material.opacity = painAmt * 0.95;
        if (u > 0.88) s1Pain = Math.max(s1Pain, painAmt * Math.sin((u - 0.88) / 0.12 * Math.PI));
      });
      // Motor: gold pulses M1 -> muscles
      let m1Pulse = 0;
      this.sigDrops.motor.forEach((sp, i) => {
        const u = (sec * 0.24 + i / this.sigDrops.motor.length) % 1;
        this._samplePath('motor', u, sp.position);
        sp.material.opacity = 0.65;
        if (u < 0.14) m1Pulse = Math.max(m1Pulse, Math.sin(u / 0.14 * Math.PI));
      });
      this.sharedU.uBrainGlow.value.set(s1Touch * 0.85, s1Pain, m1Pulse * 0.75);
    } else {
      this.sharedU.uBrainGlow.value.set(0, 0, 0);
    }

    if (this.layers.blood) {
      const flowFactor = 1.0 - 0.55 * m.ccSev; // compressed subclavian slows flow visibly
      const beatSpeed = 0.34 * flowFactor;
      this.bloodDrops.art.forEach((sp, i) => {
        const u = (sec * beatSpeed + i / this.bloodDrops.art.length) % 1;
        this._samplePath('art', u, sp.position);
        sp.material.opacity = 0.75 * (0.55 + 0.45 * flowFactor);
      });
      this.bloodDrops.art2.forEach((sp, i) => {
        const u = (sec * beatSpeed + i / this.bloodDrops.art2.length) % 1;
        this._samplePath('art2', u, sp.position);
        sp.material.opacity = 0.65 * (0.55 + 0.45 * flowFactor);
      });
      this.bloodDrops.vein.forEach((sp, i) => {
        const u = (sec * 0.22 * flowFactor + i / this.bloodDrops.vein.length) % 1;
        this._samplePath('vein', u, sp.position);
        sp.material.opacity = 0.62;
      });
    }
    void tmp;
  }

  _startLoop() {
    const order = ['off', 'set', 'forced', 'overhead', 'desk', 'stretch'];
    const tick = t => {
      this._raf = requestAnimationFrame(tick);
      if (this.demoOn && t - this.demoLast > 3600) {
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
      }

      if (this.dirtyPose) {
        this.applyPoseNow(this.currentPose);
        this.dirtyPose = false;
      }

      const sec = t * 0.001;
      const pulse = RM ? 0.8 : 0.62 + 0.38 * Math.sin(sec * 5.2);
      this.sharedU.uTime.value = sec;
      this.sharedU.uPulse.value = pulse;

      if (this.lig && this.metrics) {
        this.lig.update({
          cc: { pos: this.metrics.ccCenter, sev: this.metrics.ccSev, line: this.metrics.ccLine },
          is: { pos: this.metrics.isCenter, sev: this.metrics.isSev },
          sa: { pos: this.metrics.saCenter, sev: this.metrics.saSev, line: this.metrics.saLine },
          saSev: this.metrics.saSev,
          time: sec,
          pulse,
          showPinchZones: this.layers.pinchZones
        });
      }

      this._updateSignals(t);

      if (this.camAnim) {
        const u = clamp((t - this.camAnim.s) / this.camAnim.d, 0, 1);
        const e = ease(u);
        this.camera.position.lerpVectors(this.camAnim.p0, this.camAnim.p1, e);
        this.controls.target.lerpVectors(this.camAnim.t0, this.camAnim.t1, e);
        if (u >= 1) this.camAnim = null;
      }

      this.controls.update();
      if (this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
      this._updateLabels();
    };
    this._raf = requestAnimationFrame(tick);
  }
}

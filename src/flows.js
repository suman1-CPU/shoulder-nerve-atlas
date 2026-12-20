// flows.js: Physiological tubular comet flow ribbons replacing polka-dot sprites!
// Implements 72 bpm systolic-diastolic arterial wave, Venturi pinch jet, post-stenotic trickle,
// venous stasis pooling, touch conduction block, and ectopic bidirectional pain sparks AT the pinch site.
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _ref = new THREE.Vector3();

function makeRibbonMaterial(kind, colorA, colorB) {
  const isArt = kind === 'art' || kind === 'art2';
  const isVein = kind === 'vein';
  const isPain = kind === 'pain';
  const isTouch = kind === 'touch';
  const isMotor = kind === 'motor';

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPinchU: { value: 0.45 },
      uPinchSev: { value: 0 },
      uTosMode: { value: 0 },
      uLookMode: { value: 0 },
      uColA: { value: new THREE.Color(colorA) },
      uColB: { value: new THREE.Color(colorB) }
    },
    vertexShader: /* glsl */ `
      varying float vArcU;
      varying vec3 vWNorm;
      varying vec3 vWPos;
      void main() {
        vArcU = uv.y;
        vWNorm = normalize(normalMatrix * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPinchU;
      uniform float uPinchSev;
      uniform float uTosMode;
      uniform float uLookMode;
      uniform vec3 uColA;
      uniform vec3 uColB;
      varying float vArcU;
      varying vec3 vWNorm;
      varying vec3 vWPos;

      float comet(float x, float freq, float phase, float sharp) {
        float w = fract(x * freq - phase);
        // Sharp bright leading head, exponential glowing tail
        float tail = exp(-w * sharp);
        float dw = (w - 0.025) / 0.025;
        float head = exp(-(dw * dw)) * 0.9;
        return tail + head;
      }

      void main() {
        float u = vArcU;
        float t = uTime;
        float intensity = 0.0;
        vec3 col = uColA;
        float distal = smoothstep(uPinchU - 0.03, uPinchU + 0.06, u);
        float du = (u - uPinchU) / 0.045;
        float atPinch = exp(-(du * du));
        float isVen = step(0.5, uTosMode) * step(uTosMode, 1.5);
        float isArtTos = step(1.5, uTosMode);
        float isXray = step(1.5, uLookMode);
        float isLight = step(0.5, uLookMode) * step(uLookMode, 1.5);

        ${isArt ? /* glsl */ `
          // True 72 bpm systolic-diastolic cardiac wave (~1.2 Hz)
          float omega = t * 7.54;
          float card = t * 1.2 + 0.14 * sin(omega) + 0.04 * sin(omega * 2.0);
          float speedBoost = 1.0 + atPinch * uPinchSev * 1.4;
          float c = comet(u, 4.2, card * 0.62 * speedBoost, 10.5);
          // Distal tardus-parvus attenuation when pinched or in Arterial TOS
          float block = max(isArtTos * 0.82, uPinchSev * 0.52);
          float atten = mix(1.0, 1.0 - block, distal);
          // Venturi bright jet flash right inside stenosis!
          float jet = atPinch * max(uPinchSev, isArtTos * 0.9) * (0.45 + 0.55 * sin(omega));
          intensity = (c * atten * 0.85 + jet * 0.95) * (1.0 - isVen * 0.45);
          col = mix(uColA, uColB, clamp(c * 0.45 + jet, 0.0, 1.0));
        ` : ''}

        ${isVein ? /* glsl */ `
          // Venous return flows arm (0) -> heart/SVC (1)
          float cong = max(isVen * 0.95, uPinchSev * 0.55);
          float vSpeed = mix(0.42, 0.14, cong);
          float prox = smoothstep(uPinchU - 0.05, uPinchU + 0.06, u);
          float c = comet(u, mix(3.4, 5.2, cong * (1.0 - prox)), t * vSpeed, mix(8.5, 4.2, cong * (1.0 - prox)));
          // Venous stasis pooling brightens distal to pinch & dims proximal escape
          float stasis = mix(1.0 + cong * 0.95, 1.0 - cong * 0.65, prox);
          intensity = c * stasis * (0.58 + isVen * 0.45);
          col = mix(uColA, uColB, clamp(cong * (1.0 - prox) * 0.65, 0.0, 1.0));
        ` : ''}

        ${isTouch ? /* glsl */ `
          float block = uPinchSev * 0.55;
          float c = comet(u, 3.8, t * mix(0.75, 0.35, block * distal), 12.0);
          float atten = mix(1.0, 1.0 - block * 0.65, distal);
          float mute = (isVen + isArtTos) > 0.5 ? 0.32 : 1.0;
          intensity = c * atten * mute * 0.72;
          col = mix(uColA, uColB, clamp(c * 0.6, 0.0, 1.0));
        ` : ''}

        ${isMotor ? /* glsl */ `
          // Motor travels brain (0) -> muscles (1)
          float c = comet(u, 3.4, t * 0.62, 11.0);
          float mute = (isVen + isArtTos) > 0.5 ? 0.32 : 1.0;
          intensity = c * mute * 0.68;
          col = mix(uColA, uColB, clamp(c * 0.55, 0.0, 1.0));
        ` : ''}

        ${isPain ? /* glsl */ `
          // Ectopic bidirectional bursts originating RIGHT AT uPinchU!
          float pSev = uPinchSev * (1.0 - (isVen + isArtTos) * 0.65);
          float dU = u - uPinchU;
          float ortho = step(0.0, dU) * comet(dU, 5.2, t * (1.1 + pSev * 0.7), 13.0);
          float anti  = step(dU, 0.0) * comet(-dU, 4.6, t * (0.95 + pSev * 0.6), 12.0);
          float crack = atPinch * (0.65 + 0.35 * sin(t * 28.0 + u * 40.0));
          intensity = (ortho * 0.92 + anti * 0.75 + crack * 1.1) * smoothstep(0.14, 0.78, pSev);
          col = mix(uColA, uColB, clamp(crack + (ortho + anti) * 0.4, 0.0, 1.0));
        ` : ''}

        // Crisp core + gentle X-Ray boost / Atlas Light softening
        intensity *= mix(0.88, 1.32, isXray);
        intensity *= mix(1.0, 0.65, isLight);
        if (intensity < 0.015) discard;
        gl_FragColor = vec4(col * intensity, clamp(intensity * 0.85, 0.0, 0.95));
      }
    `
  });
}

export class FlowRibbons {
  constructor(modelPaths) {
    this.signalGroup = new THREE.Group();
    this.bloodGroup = new THREE.Group();
    this.ribbons = {};
    this.SIDES = 6;

    const specs = {
      touch: { group: this.signalGroup, r: 0.14, colA: 0x0088cc, colB: 0x7ef2ff },
      motor: { group: this.signalGroup, r: 0.14, colA: 0xd99b00, colB: 0xfff3aa },
      pain:  { group: this.signalGroup, r: 0.19, colA: 0xff2b10, colB: 0xffc864 },
      art:   { group: this.bloodGroup,  r: 0.19, colA: 0xc2081c, colB: 0xff6e73 },
      art2:  { group: this.bloodGroup,  r: 0.16, colA: 0xc2081c, colB: 0xff6e73 },
      vein:  { group: this.bloodGroup,  r: 0.21, colA: 0x0b4bd6, colB: 0x62b8ff }
    };

    for (const [key, sp] of Object.entries(specs)) {
      const rawP = modelPaths[key];
      if (!rawP) continue;
      const n = rawP.p.length / 3;
      const pts = [], si = [], sw = [], neckR = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const y = rawP.p[i * 3 + 1];
        pts.push([rawP.p[i * 3], y, rawP.p[i * 3 + 2]]);
        si.push([rawP.s[i * 4], rawP.s[i * 4 + 1], rawP.s[i * 4 + 2], rawP.s[i * 4 + 3]]);
        sw.push([rawP.w[i * 4], rawP.w[i * 4 + 1], rawP.w[i * 4 + 2], rawP.w[i * 4 + 3]]);
        neckR[i] = y > 10.5 ? 8 : y > 6.5 ? 7 : y > 3.5 ? 6 : y > 0.8 ? 5 : 0;
      }

      // Build dynamic 6-sided tube ribbon
      const M = this.SIDES;
      const positions = new Float32Array(n * M * 3);
      const normals = new Float32Array(n * M * 3);
      const uvs = new Float32Array(n * M * 2);
      const idx = [];
      for (let r = 0; r < n - 1; r++) {
        const r0 = r * M, r1 = (r + 1) * M;
        for (let j = 0; j < M; j++) {
          const jn = (j + 1) % M;
          idx.push(r0 + j, r0 + jn, r1 + j, r0 + jn, r1 + jn, r1 + j);
        }
      }
      for (let r = 0; r < n; r++) {
        const vCoord = r / Math.max(1, n - 1);
        for (let j = 0; j < M; j++) {
          uvs[(r * M + j) * 2] = j / M;
          uvs[(r * M + j) * 2 + 1] = vCoord;
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(idx);

      const mat = makeRibbonMaterial(key, sp.colA, sp.colB);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = key === 'pain' ? 24 : 22;
      sp.group.add(mesh);

      this.ribbons[key] = {
        key, n, pts, si, sw, neckR, rBase: sp.r, geom, mat, mesh,
        cur: Array.from({ length: n }, () => new THREE.Vector3()),
        positions, normals,
        pinchU: 0.45
      };
    }
  }

  updateGeometry(boneMats, metrics) {
    const M = this.SIDES;
    const cosT = new Float32Array(M), sinT = new Float32Array(M);
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      cosT[j] = Math.cos(a); sinT[j] = Math.sin(a);
    }

    const domPos = metrics && metrics.ccCenter ? metrics.ccCenter : null;
    for (const rb of Object.values(this.ribbons)) {
      const { n, pts, si, sw, neckR, cur, positions, normals, rBase } = rb;
      let bestD2 = Infinity, bestI = Math.floor(n * 0.45);
      for (let i = 0; i < n; i++) {
        const p = pts[i], s = si[i], w = sw[i], rem = neckR[i];
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 4; k++) {
          const wk = w[k] / 255;
          if (wk <= 0) continue;
          const g = (s[k] === 0 && rem > 0) ? rem : s[k];
          const e = boneMats[g].elements;
          x += (e[0] * p[0] + e[4] * p[1] + e[8]  * p[2] + e[12]) * wk;
          y += (e[1] * p[0] + e[5] * p[1] + e[9]  * p[2] + e[13]) * wk;
          z += (e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]) * wk;
        }
        cur[i].set(x, y, z);
        if (domPos) {
          const d2 = cur[i].distanceToSquared(domPos);
          if (d2 < bestD2) { bestD2 = d2; bestI = i; }
        }
      }
      rb.pinchU = bestI / Math.max(1, n - 1);

      // Gentle 1-pass smooth to prevent any polyline kink
      for (let i = 1; i < n - 1; i++) {
        cur[i].x = cur[i - 1].x * 0.2 + cur[i].x * 0.6 + cur[i + 1].x * 0.2;
        cur[i].y = cur[i - 1].y * 0.2 + cur[i].y * 0.6 + cur[i + 1].y * 0.2;
        cur[i].z = cur[i - 1].z * 0.2 + cur[i].z * 0.6 + cur[i + 1].z * 0.2;
      }

      // Sweep parallel-transport 6-sided glowing ribbon
      for (let i = 0; i < n; i++) {
        if (i === 0) _t.copy(cur[1]).sub(cur[0]).normalize();
        else if (i === n - 1) _t.copy(cur[i]).sub(cur[i - 1]).normalize();
        else _t.copy(cur[i + 1]).sub(cur[i - 1]).normalize();
        if (_t.lengthSq() < 1e-6) _t.set(0, -1, 0);
        if (i === 0) {
          if (Math.abs(_t.z) < 0.9) _ref.set(0, 0, 1); else _ref.set(1, 0, 0);
          _u.crossVectors(_t, _ref).normalize();
          _v.crossVectors(_t, _u).normalize();
        } else {
          _q.setFromUnitVectors(_ref, _t);
          _u.applyQuaternion(_q);
          _u.addScaledVector(_t, -_u.dot(_t)).normalize();
          _v.crossVectors(_t, _u).normalize();
        }
        _ref.copy(_t);

        const c = cur[i];
        const r = rBase * (i === 0 || i === n - 1 ? 0.3 : 1.0);
        for (let j = 0; j < M; j++) {
          const nx = _u.x * cosT[j] + _v.x * sinT[j];
          const ny = _u.y * cosT[j] + _v.y * sinT[j];
          const nz = _u.z * cosT[j] + _v.z * sinT[j];
          const vi = (i * M + j) * 3;
          positions[vi]     = c.x + nx * r;
          positions[vi + 1] = c.y + ny * r;
          positions[vi + 2] = c.z + nz * r;
          normals[vi]     = nx;
          normals[vi + 1] = ny;
          normals[vi + 2] = nz;
        }
      }
      rb.geom.attributes.position.needsUpdate = true;
      rb.geom.attributes.normal.needsUpdate = true;
    }
  }

  updateUniforms(sec, metrics, tosModeId, lookMode, showSignals, showBlood) {
    const tosF = tosModeId === 'venous' ? 1 : tosModeId === 'arterial' ? 2 : 0;
    const blend = lookMode === 1 ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.signalGroup.visible = showSignals;
    this.bloodGroup.visible = showBlood;

    for (const rb of Object.values(this.ribbons)) {
      const u = rb.mat.uniforms;
      u.uTime.value = sec;
      u.uPinchU.value = rb.pinchU;
      u.uTosMode.value = tosF;
      u.uLookMode.value = lookMode;
      u.uPinchSev.value = metrics
        ? (rb.key === 'pain' ? metrics.irr : metrics.ccSev)
        : 0;
      if (rb.mat.blending !== blend) {
        rb.mat.blending = blend;
        rb.mat.needsUpdate = true;
      }
    }
  }

  getPathEnd(key, idxFrac = 1) {
    const rb = this.ribbons[key];
    if (!rb) return null;
    const i = Math.min(rb.n - 1, Math.max(0, Math.round(idxFrac * (rb.n - 1))));
    return rb.cur[i];
  }
}

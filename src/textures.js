// textures.js: crisp 512x512 procedural CanvasTextures + normal maps for anatomical PBR shading.
import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Fast tileable sin LUT (1024 entries covers [0, 2*PI))
const SIN_SIZE = 1024;
const SIN_MASK = SIN_SIZE - 1;
const SIN_LUT = new Float32Array(SIN_SIZE);
for (let i = 0; i < SIN_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i / SIN_SIZE) * Math.PI * 2);
}
function fastSin01(t) {
  return SIN_LUT[((t * SIN_SIZE) | 0) & SIN_MASK];
}

// Fast power-of-2 tileable value noise using bitmask wrapping (no modulo in inner loop)
function addTileNoisePow2(out, size, seed, freqPow2, amp) {
  const rng = mulberry32(seed);
  const mask = freqPow2 - 1;
  const grid = new Float32Array(freqPow2 * freqPow2);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();

  const scale = freqPow2 / size;
  const rowX0 = new Int32Array(size);
  const rowX1 = new Int32Array(size);
  const rowSX = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const gx = x * scale;
    const x0 = gx | 0;
    const fx = gx - x0;
    rowX0[x] = x0 & mask;
    rowX1[x] = (x0 + 1) & mask;
    rowSX[x] = fx * fx * (3 - 2 * fx);
  }

  for (let y = 0; y < size; y++) {
    const gy = y * scale;
    const y0 = gy | 0;
    const fy = gy - y0;
    const sy = fy * fy * (3 - 2 * fy);
    const o0 = (y0 & mask) * freqPow2;
    const o1 = ((y0 + 1) & mask) * freqPow2;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const ix0 = rowX0[x], ix1 = rowX1[x], sx = rowSX[x];
      const a = grid[o0 + ix0];
      const b = grid[o0 + ix1];
      const c = grid[o1 + ix0];
      const d = grid[o1 + ix1];
      const top = a + (b - a) * sx;
      const bot = c + (d - c) * sx;
      out[row + x] += (top + (bot - top) * sy) * amp;
    }
  }
}

function fbmTilePow2(size, seed, octaves = [
  [4, 0.44], [8, 0.26], [16, 0.16], [32, 0.09], [64, 0.05]
]) {
  const out = new Float32Array(size * size);
  for (let i = 0; i < octaves.length; i++) {
    addTileNoisePow2(out, size, seed + i * 37 + 11, octaves[i][0], octaves[i][1]);
  }
  return out;
}

// Fast tileable directional anisotropic noise (stretched along V for organic fibers/streaks)
function makeStreakNoise(size, seed, fxPow2, fyPow2) {
  const rng = mulberry32(seed);
  const mx = fxPow2 - 1, my = fyPow2 - 1;
  const grid = new Float32Array(fxPow2 * fyPow2);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const out = new Float32Array(size * size);
  const sxScale = fxPow2 / size, syScale = fyPow2 / size;
  const rx0 = new Int32Array(size), rx1 = new Int32Array(size), rsx = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const gx = x * sxScale, x0 = gx | 0, fx = gx - x0;
    rx0[x] = x0 & mx; rx1[x] = (x0 + 1) & mx; rsx[x] = fx * fx * (3 - 2 * fx);
  }
  for (let y = 0; y < size; y++) {
    const gy = y * syScale, y0 = gy | 0, fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
    const o0 = (y0 & my) * fxPow2, o1 = ((y0 + 1) & my) * fxPow2;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const ix0 = rx0[x], ix1 = rx1[x], s = rsx[x];
      const a = grid[o0 + ix0], b = grid[o0 + ix1];
      const c = grid[o1 + ix0], d = grid[o1 + ix1];
      const t = a + (b - a) * s;
      out[row + x] = t + ((c + (d - c) * s) - t) * sy;
    }
  }
  return out;
}

function createCanvasTex(size, painter, srgb = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  painter(img.data, size);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Fast tileable tangent-space normal map from scalar height field [0..1]
function createNormalFromHeight(height, size, strength) {
  const mask = size - 1;
  return createCanvasTex(size, (d, n) => {
    for (let y = 0; y < n; y++) {
      const ym = ((y - 1) & mask) * n;
      const yc = y * n;
      const yp = ((y + 1) & mask) * n;
      for (let x = 0; x < n; x++) {
        const xm = (x - 1) & mask;
        const xp = (x + 1) & mask;
        // 3x3 Sobel derivative for crisp anti-aliased slopes
        const tl = height[ym + xm], t = height[ym + x], tr = height[ym + xp];
        const l  = height[yc + xm],                    r  = height[yc + xp];
        const bl = height[yp + xm], b = height[yp + x], br = height[yp + xp];
        const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);
        const nx = -gx * strength;
        const ny = -gy * strength;
        const nz = 1.0;
        const inv = 127.5 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const idx = (yc + x) * 4;
        d[idx]     = (nx * inv + 127.5) | 0;
        d[idx + 1] = (ny * inv + 127.5) | 0;
        d[idx + 2] = (nz * inv + 127.5) | 0;
        d[idx + 3] = 255;
      }
    }
  }, false);
}

export function createAnatomyTextures() {
  const S = 512;
  const invS = 1 / S;

  // ---------------------------------------------------------------------------
  // 1. MUSCLE (512x512)
  //    R = multi-scale longitudinal fascicle ridges + subtle sarcomere cross-bands
  //    G = pale branching perimysium/endomysium connective streaks
  //    B = organic macro muscle mottling
  // ---------------------------------------------------------------------------
  const mMacro = fbmTilePow2(S, 101, [[4, 0.48], [8, 0.27], [16, 0.15], [32, 0.10]]);
  const mFine  = makeStreakNoise(S, 211, 64, 16);
  const mEndo  = makeStreakNoise(S, 263, 32, 8);
  const mHeight = new Float32Array(S * S);

  const muscleTex = createCanvasTex(S, (d, n) => {
    for (let y = 0; y < n; y++) {
      const v = y * invS;
      const row = y * n;
      for (let x = 0; x < n; x++) {
        const u = x * invS;
        const i = row + x;
        const mac = mMacro[i];
        const fin = mFine[i];
        const endo = mEndo[i];
        const warp = (mac - 0.5) * 0.085 + (endo - 0.5) * 0.028;

        // Multi-scale fascicle ridges along V (u varies across bundles)
        const b1 = fastSin01((u + warp) * 14);
        const b2 = fastSin01((u + warp * 1.35) * 42 + 0.21);
        const b3 = fastSin01((u - warp * 0.65) * 96 + 0.07);
        const fascicle = 0.50 + 0.26 * b1 + 0.15 * b2 + 0.09 * b3;

        // Subtle sarcomere Z-disc transverse cross-bands (shifted slightly per bundle)
        const sarco = 0.5 + 0.5 * fastSin01((v + mac * 0.025 + b1 * 0.004) * 52);
        const sarcoFine = 0.5 + 0.5 * fastSin01((v + fin * 0.012) * 104);
        const cross = sarco * 0.65 + sarcoFine * 0.35;

        // Branching perimysium & endomysium pale connective streaks in bundle valleys
        const g1 = 1 - Math.abs(b1);
        const peri = g1 * g1 * g1 * g1 * (0.35 + 0.65 * mac);
        const g2 = 1 - Math.abs(b2);
        const endoLine = g2 * g2 * g2 * 0.42 * (0.4 + 0.6 * endo);
        // Subtle branching anastomosing web crossing obliquely
        const diag = 1 - Math.abs(fastSin01(u * 10 + v * 3 + mac * 0.85));
        const branch = diag * diag * diag * diag * 0.38 * Math.max(0, mac - 0.32);
        const sheath = Math.min(1, peri * 1.15 + endoLine + branch);

        // Micro fiber roughness & height
        const h = Math.min(1, Math.max(0,
          fascicle * 0.72 + cross * 0.08 + fin * 0.10 + mac * 0.10 - peri * 0.14
        ));
        mHeight[i] = h;

        const idx = i * 4;
        d[idx]     = (h * 255) | 0;       // R: fascicle ridges + cross-bands
        d[idx + 1] = (sheath * 255) | 0;  // G: branching perimysium/endomysium
        d[idx + 2] = (mac * 255) | 0;     // B: organic macro mottling
        d[idx + 3] = 255;
      }
    }
  });
  const muscleNormal = createNormalFromHeight(mHeight, S, 2.2);

  // ---------------------------------------------------------------------------
  // 2. BONE (512x512)
  //    R = aged cortical ivory grain + osteon longitudinal streaks + Haversian pores
  //    G = deep nutrient pore cavity mask
  //    B = warm organic mineral mottling
  // ---------------------------------------------------------------------------
  const bMacro  = fbmTilePow2(S, 307, [[4, 0.46], [8, 0.28], [16, 0.16], [32, 0.10]]);
  const bOsteon = makeStreakNoise(S, 409, 64, 8);
  const bGrain  = makeStreakNoise(S, 467, 128, 32);
  const bRng = mulberry32(555);
  const poreMap = new Float32Array(S * S);
  const rimMap = new Float32Array(S * S);
  const maskS = S - 1;

  // Multi-scale Haversian micro-pores + larger nutrient foramina
  const numPores = 680;
  for (let k = 0; k < numPores; k++) {
    const isForamen = k < 42;
    const px0 = bRng() * S;
    const py0 = bRng() * S;
    const rx = isForamen ? (2.2 + bRng() * 2.8) : (0.9 + bRng() * 1.9);
    const ry = rx * (isForamen ? (1.3 + bRng() * 0.9) : (1.1 + bRng() * 0.7)); // slightly elongated osteon pore
    const amp = isForamen ? (0.72 + bRng() * 0.28) : (0.28 + bRng() * 0.44);
    const riX = Math.ceil(rx * 1.45);
    const riY = Math.ceil(ry * 1.45);
    const ix0 = px0 | 0, iy0 = py0 | 0;
    const invRx2 = 1 / (rx * rx), invRy2 = 1 / (ry * ry);
    for (let dy = -riY; dy <= riY; dy++) {
      const py = (iy0 + dy) & maskS;
      const row = py * S;
      const ny2 = dy * dy * invRy2;
      for (let dx = -riX; dx <= riX; dx++) {
        const dd = dx * dx * invRx2 + ny2;
        if (dd <= 1.0) {
          const px = (ix0 + dx) & maskS;
          const pit = (1 - dd) * (1 - dd * 0.35) * amp;
          if (pit > poreMap[row + px]) poreMap[row + px] = pit;
        } else if (dd <= 1.95 && isForamen) {
          const px = (ix0 + dx) & maskS;
          const rim = (1 - Math.abs(dd - 1.35) / 0.6) * 0.14;
          if (rim > rimMap[row + px]) rimMap[row + px] = rim;
        }
      }
    }
  }

  const bHeight = new Float32Array(S * S);
  const boneTex = createCanvasTex(S, (d, n) => {
    for (let y = 0; y < n; y++) {
      const row = y * n;
      for (let x = 0; x < n; x++) {
        const u = x * invS;
        const i = row + x;
        const mac = bMacro[i];
        const ost = bOsteon[i];
        const grn = bGrain[i];
        // Longitudinal osteon lamellae streaks with slight organic weave
        const l1 = fastSin01((u + mac * 0.11 + ost * 0.03) * 18);
        const l2 = fastSin01((u - grn * 0.04) * 56 + 0.15);
        const lamellae = 0.5 + 0.28 * l1 + 0.14 * l2 + 0.08 * (ost - 0.5);
        const pit = poreMap[i];
        const rim = rimMap[i];

        const h = Math.min(1, Math.max(0,
          0.54 + (mac - 0.5) * 0.30 + (lamellae - 0.5) * 0.20 + (ost - 0.5) * 0.15
          + (grn - 0.5) * 0.10 + rim - pit * 0.68
        ));
        bHeight[i] = h;
        const mottle = Math.min(1, Math.max(0, mac * 0.72 + ost * 0.28));

        const idx = i * 4;
        d[idx]     = (h * 255) | 0;        // R: ivory cortical grain + osteons + pores
        d[idx + 1] = (Math.min(1, pit) * 255) | 0; // G: deep nutrient pore mask
        d[idx + 2] = (mottle * 255) | 0;   // B: warm mineral mottling
        d[idx + 3] = 255;
      }
    }
  });
  const boneNormal = createNormalFromHeight(bHeight, S, 2.8);

  // ---------------------------------------------------------------------------
  // 3. NERVE (512x512)
  //    R = silky braided longitudinal myelin fascicles
  //    G = subtle nodes-of-Ranvier transverse shimmer bands
  //    B = micro vasa nervorum vessel network
  // ---------------------------------------------------------------------------
  const nMacro = fbmTilePow2(S, 701, [[4, 0.48], [8, 0.30], [16, 0.22]]);
  const nFine  = makeStreakNoise(S, 733, 64, 16);
  const vasaMap = new Float32Array(S * S);

  // Draw crisp branching micro vasa nervorum capillary threads onto tileable buffer
  const vRng = mulberry32(829);
  const drawVessel = (x0, y0, angle, len, width, depth) => {
    let x = x0, y = y0, ang = angle;
    const steps = Math.max(12, len | 0);
    for (let s = 0; s < steps; s++) {
      ang += (vRng() - 0.5) * 0.16 + Math.sin(s * 0.14) * 0.03;
      // Bias slightly along longitudinal axis (V)
      ang = ang * 0.94 + Math.PI * 0.5 * 0.06;
      const nx = x + Math.cos(ang) * 1.15;
      const ny = y + Math.sin(ang) * 1.15;
      const r = width * (1 - (s / steps) * 0.45);
      const ri = Math.ceil(r + 0.8);
      const ix = ((x | 0) & maskS), iy = ((y | 0) & maskS);
      for (let dy = -ri; dy <= ri; dy++) {
        const py = ((iy + dy) & maskS) * S;
        for (let dx = -ri; dx <= ri; dx++) {
          const dd = Math.sqrt(dx * dx + dy * dy);
          if (dd <= r + 0.8) {
            const val = Math.max(0, 1 - dd / (r + 0.8));
            const px = (ix + dx) & maskS;
            if (val > vasaMap[py + px]) vasaMap[py + px] = val;
          }
        }
      }
      if (depth > 0 && s > 18 && s < steps - 16 && vRng() < 0.022) {
        const side = vRng() < 0.5 ? -1 : 1;
        drawVessel(nx, ny, ang + side * (0.48 + vRng() * 0.55), len * (0.35 + vRng() * 0.25), width * 0.65, depth - 1);
      }
      x = nx; y = ny;
    }
  };
  for (let k = 0; k < 10; k++) {
    drawVessel(vRng() * S, vRng() * S, Math.PI * 0.5 + (vRng() - 0.5) * 0.35, 160 + vRng() * 240, 1.35 + vRng() * 0.9, 2);
  }

  const nHeight = new Float32Array(S * S);
  const nerveTex = createCanvasTex(S, (d, n) => {
    for (let y = 0; y < n; y++) {
      const v = y * invS;
      const row = y * n;
      for (let x = 0; x < n; x++) {
        const u = x * invS;
        const i = row + x;
        const mac = nMacro[i];
        const fin = nFine[i];
        const warp = (mac - 0.5) * 0.05;

        // Helical braided longitudinal myelin fascicles
        const f1 = fastSin01((u + warp + fastSin01(v * 2) * 0.022) * 12);
        const f2 = fastSin01((u + v * 0.25 + warp) * 32 + 0.11);
        const f3 = fastSin01((u - v * 0.18 + fin * 0.02) * 64);
        const fasc = 0.50 + 0.30 * f1 + 0.18 * f2 + 0.02 * f3;

        // Nodes of Ranvier: delicate staggered transverse shimmer bands
        const nodePhase = v * 20 + Math.floor((u + warp) * 12) * 0.37 + mac * 0.22;
        const nWave = 0.5 + 0.5 * fastSin01(nodePhase);
        const pinch = Math.pow(nWave, 6.0); // narrow bright transverse constriction line
        const internode = 0.5 + 0.5 * fastSin01(v * 20 + mac * 0.18);
        const ranvier = Math.min(1, internode * 0.35 + pinch * 0.65);

        const vessel = vasaMap[i];
        const h = Math.min(1, Math.max(0,
          fasc * 0.80 + (0.5 - pinch) * 0.08 + fin * 0.08 + vessel * 0.06
        ));
        nHeight[i] = h;

        const idx = i * 4;
        d[idx]     = (h * 255) | 0;        // R: silky braided myelin fascicles
        d[idx + 1] = (ranvier * 255) | 0;  // G: nodes-of-Ranvier transverse shimmer
        d[idx + 2] = (Math.min(1, vessel * 0.9 + mac * 0.22) * 255) | 0; // B: vasa nervorum
        d[idx + 3] = 255;
      }
    }
  });
  const nerveNormal = createNormalFromHeight(nHeight, S, 1.9);

  // ---------------------------------------------------------------------------
  // 4. LIGAMENT / TENDON (512x512)
  //    R = dense pearlescent crimped collagen bundles (parallel wavy fibers)
  //    G = anisotropic satin sheen mask
  //    B = subtle organic variation
  // ---------------------------------------------------------------------------
  const lMacro = fbmTilePow2(S, 907, [[4, 0.50], [8, 0.30], [16, 0.20]]);
  const lFine  = makeStreakNoise(S, 941, 64, 16);

  const ligamentTex = createCanvasTex(S, (d, n) => {
    for (let y = 0; y < n; y++) {
      const v = y * invS;
      const row = y * n;
      for (let x = 0; x < n; x++) {
        const u = x * invS;
        const i = row + x;
        const mac = lMacro[i];
        const fin = lFine[i];

        // Parallel collagen fiber bundles + characteristic wavy micro-crimp (Nyquist-safe)
        const crimp = fastSin01((v + mac * 0.035 + u * 0.12) * 26) * 0.014;
        const b1 = fastSin01((u + crimp + (mac - 0.5) * 0.035) * 14);
        const b2 = fastSin01((u - crimp * 0.6 + fin * 0.015) * 36 + 0.14);
        const ridge = 0.50 + 0.34 * b1 + 0.16 * b2;

        // Subtle pearlescent crimp band optical reflection (alternating dark/bright collagen wave)
        const crimpBand = 0.5 + 0.5 * fastSin01((v + (mac - 0.5) * 0.06) * 26 + b1 * 0.08);
        const h = Math.min(1, Math.max(0, ridge * 0.78 + crimpBand * 0.12 + fin * 0.10));

        // Sheen peaks on rounded convex crests of crimped collagen ropes
        const sheen = Math.min(1, Math.max(0, (b1 * 0.5 + 0.5) * 0.55 + crimpBand * 0.35 + fin * 0.10));
        const org = Math.min(1, Math.max(0, mac * 0.72 + fin * 0.28));

        const idx = i * 4;
        d[idx]     = (h * 255) | 0;      // R: crimped collagen bundle height
        d[idx + 1] = (sheen * 255) | 0;  // G: pearlescent sheen mask
        d[idx + 2] = (org * 255) | 0;    // B: subtle organic variation
        d[idx + 3] = 255;
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 5. VESSEL (256x256)
  //    Smooth organic pure fBm with zero sine stripes for silky glass arteries/veins
  // ---------------------------------------------------------------------------
  const VS = 256;
  const vHeight = fbmTilePow2(VS, 1103, [[4, 0.54], [8, 0.30], [16, 0.16]]);
  const vesselTex = createCanvasTex(VS, (d, n) => {
    for (let i = 0; i < n * n; i++) {
      const c = (Math.min(1, Math.max(0, vHeight[i])) * 255) | 0;
      const idx = i * 4;
      d[idx]     = c;
      d[idx + 1] = c;
      d[idx + 2] = c;
      d[idx + 3] = 255;
    }
  });
  const vesselNormal = createNormalFromHeight(vHeight, VS, 0.65);

  // ---------------------------------------------------------------------------
  // 6. GLOW SPRITE (128x128)
  //    Clean radial halo, crisp hot core, smooth zero-banding falloff
  // ---------------------------------------------------------------------------
  const gS = 128;
  const gRng = mulberry32(1337);
  const glowSprite = createCanvasTex(gS, (d, n) => {
    const c = (n - 1) * 0.5;
    for (let y = 0; y < n; y++) {
      const dy = (y - c) / c;
      const row = y * n;
      for (let x = 0; x < n; x++) {
        const dx = (x - c) / c;
        const r = Math.min(1, Math.sqrt(dx * dx + dy * dy));
        // Smooth cosine boundary window guarantees alpha === 0 exactly at edge
        const win = 0.5 + 0.5 * Math.cos(r * Math.PI);
        const win2 = win * win;
        // Crisp Gaussian hot core + silky wide exponential halo
        const hot = Math.exp(-r * r * 18.0);
        const mid = Math.exp(-r * r * 4.8);
        const halo = Math.exp(-r * 3.1) * win2;
        const aRaw = (hot * 0.62 + mid * 0.42 + halo * 0.34) * win;
        // Sub-LSB triangular dithering prevents 8-bit concentric ring banding
        const dither = (gRng() - gRng()) * (0.75 / 255);
        const a = Math.min(1, Math.max(0, aRaw + dither));
        const rgb = Math.min(1, Math.max(0, 0.88 + hot * 0.12 + dither * 0.4));
        const idx = (row + x) * 4;
        d[idx]     = Math.round(rgb * 255);
        d[idx + 1] = Math.round(rgb * 255);
        d[idx + 2] = Math.round(rgb * 255);
        d[idx + 3] = Math.round(a * 255);
      }
    }
  }, true);
  glowSprite.wrapS = glowSprite.wrapT = THREE.ClampToEdgeWrapping;

  return {
    muscleTex,
    boneTex,
    nerveTex,
    vesselTex,
    ligamentTex,
    muscleNormal,
    boneNormal,
    nerveNormal,
    vesselNormal,
    glowSprite
  };
}

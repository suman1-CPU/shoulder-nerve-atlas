// symptoms_ui.js: interactive medical-atlas SVG symptom & dermatome picker.
// Zero dependencies, zero external assets — pure inline SVG + 3-mood adaptive glass DOM.

const ZONE_ORDER = [
  'neck_top',
  'front_shoulder',
  'outer_shoulder',
  'inner_arm',
  'thumb_index',
  'middle',
  'ring_little',
  'back_hand'
];

const ZONE_DEFAULTS = {
  neck_top: {
    label: 'Neck / upper trap',
    short: 'Neck / trap',
    root: 'C4–C5',
    nerve: 'Cervical / accessory',
    color: '#f59e0b'
  },
  front_shoulder: {
    label: 'Front of shoulder',
    short: 'Front sh.',
    root: 'C5–C6',
    nerve: 'Pec minor / coracoid',
    color: '#fb7185'
  },
  outer_shoulder: {
    label: 'Outer shoulder',
    short: 'Outer sh.',
    root: 'C5',
    nerve: 'Axillary nerve',
    color: '#a78bfa'
  },
  inner_arm: {
    label: 'Inner arm / forearm',
    short: 'Inner arm',
    root: 'C8–T1',
    nerve: 'Lower trunk / ulnar',
    color: '#f97316'
  },
  thumb_index: {
    label: 'Thumb & index',
    short: 'Thumb / idx',
    root: 'C6',
    nerve: 'Median nerve',
    color: '#38bdf8'
  },
  middle: {
    label: 'Middle finger',
    short: 'Middle',
    root: 'C7',
    nerve: 'Median nerve',
    color: '#34d399'
  },
  ring_little: {
    label: 'Ring & little fingers',
    short: 'Ring / little',
    root: 'C8–T1',
    nerve: 'Ulnar nerve',
    color: '#f43f5e'
  },
  back_hand: {
    label: 'Back of hand',
    short: 'Back hand',
    root: 'C6–C7',
    nerve: 'Radial nerve',
    color: '#facc15'
  }
};

// Anatomical right-hand palmar silhouette (thumb lateral / viewer-left).
const RIGHT_HAND_PATH = [
  'M182.5,194',
  'L182.5,172',
  'C176,162 167,151 161.5,134',
  'L155,114',
  'C152.5,105 156.5,99 162,100',
  'C165.5,101 168.5,108 172,118',
  'L175.5,112',
  'L175.5,67',
  'C175.5,58 178.5,54 183,54',
  'C187.5,54 189.5,58 189.5,66',
  'L189.5,98',
  'L191,51',
  'C191.5,43 194.5,40 198.5,40',
  'C202.5,40 205,43 205,52',
  'L204.5,98',
  'L207.5,57',
  'C208,49 211,46 215,47',
  'C219,48 221,52 220,60',
  'L217.5,103',
  'L223,74',
  'C224.5,67 227.5,65 231,66.5',
  'C234.5,68 235.5,72 234,79',
  'L228,118',
  'C229,141 224.5,159 220,172',
  'L220,194',
  'Z'
].join(' ');

// Anterior right shoulder, neck & arm silhouette (midline at x=126, right arm viewer-left).
const RIGHT_ARM_PATH = [
  'M126,34',
  'L105,34',
  'C104,45 103,54 99,59',
  'C88,65 73,68 58,72',
  'C41,76 34,88 33,107',
  'L32,140',
  'L29,174',
  'L27,194',
  'L47,194',
  'L49,173',
  'L54,143',
  'L58,118',
  'C60,111 63,110 66,115',
  'C70,132 72,163 74,194',
  'L126,194',
  'Z'
].join(' ');

// Exact zone geometry + anchor dot for active badge highlight.
const ZONE_ANCHORS = {
  neck_top:       { cx: 108, cy: 55 },
  front_shoulder: { cx: 88,  cy: 90 },
  outer_shoulder: { cx: 46,  cy: 99 },
  inner_arm:      { cx: 45,  cy: 152 },
  thumb_index:    { cx: 173, cy: 112 },
  middle:         { cx: 197, cy: 88 },
  ring_little:    { cx: 218, cy: 108 },
  back_hand:      { cx: 302, cy: 122 }
};

function injectStyles() {
  const styleId = 'shoulder-sym-ui-style';
  if (document.getElementById(styleId)) return;
  const st = document.createElement('style');
  st.id = styleId;
  st.textContent = `
.sym-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-family: inherit;
}
.sym-stage {
  position: relative;
  border-radius: 14px;
  background: linear-gradient(165deg, rgba(31, 24, 29, 0.92), rgba(16, 12, 15, 0.96));
  border: 1px solid var(--line-strong, rgba(245, 239, 235, 0.20));
  box-shadow: inset 0 1px 0 var(--glass-sheen, rgba(255, 255, 255, 0.06)), var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.32));
  padding: 6px;
  overflow: hidden;
  transition: background 0.24s ease, border-color 0.24s ease;
}
body.mood-light .sym-stage {
  background: linear-gradient(165deg, #fffdf9, #f3ece0);
  border-color: var(--line-strong, rgba(48, 36, 26, 0.18));
}
body.mood-xray .sym-stage {
  background: linear-gradient(165deg, #0b1b29, #050f18);
  border-color: var(--line-strong, rgba(76, 212, 255, 0.26));
}
.sym-svg {
  display: block;
  width: 100%;
  height: auto;
  user-select: none;
  -webkit-user-select: none;
}
.sym-subcard {
  fill: rgba(255, 244, 238, 0.035);
  stroke: rgba(245, 239, 235, 0.10);
}
body.mood-light .sym-subcard {
  fill: rgba(255, 255, 255, 0.72);
  stroke: rgba(48, 36, 26, 0.11);
}
body.mood-xray .sym-subcard {
  fill: rgba(76, 212, 255, 0.035);
  stroke: rgba(76, 212, 255, 0.18);
}
.sym-body-shape {
  fill: rgba(54, 42, 48, 0.92);
  stroke: rgba(245, 232, 226, 0.28);
  stroke-width: 1.25;
  stroke-linejoin: round;
}
body.mood-light .sym-body-shape {
  fill: #e8ddd0;
  stroke: rgba(78, 58, 42, 0.36);
}
body.mood-xray .sym-body-shape {
  fill: #0d2536;
  stroke: rgba(76, 212, 255, 0.38);
}
.sym-body-outline {
  fill: none;
  stroke: rgba(245, 232, 226, 0.34);
  stroke-width: 1.2;
  stroke-linejoin: round;
}
body.mood-light .sym-body-outline { stroke: rgba(68, 48, 34, 0.42); }
body.mood-xray .sym-body-outline { stroke: rgba(76, 212, 255, 0.48); }
.sym-title-txt {
  fill: rgba(232, 218, 224, 0.72);
  font-size: 8.2px;
  font-weight: 700;
  letter-spacing: 0.09em;
  text-anchor: middle;
}
body.mood-light .sym-title-txt { fill: rgba(62, 48, 38, 0.78); }
body.mood-xray .sym-title-txt { fill: rgba(126, 224, 255, 0.80); }
.sym-hint-txt {
  fill: rgba(184, 170, 176, 0.56);
  font-size: 6.8px;
  font-weight: 600;
  letter-spacing: 0.06em;
}
body.mood-light .sym-hint-txt { fill: rgba(98, 84, 72, 0.65); }
body.mood-xray .sym-hint-txt { fill: rgba(110, 168, 194, 0.68); }
.sym-guide {
  fill: none;
  stroke: rgba(255, 244, 236, 0.22);
  stroke-width: 0.85;
  stroke-linecap: round;
}
body.mood-light .sym-guide { stroke: rgba(78, 58, 42, 0.24); }
body.mood-xray .sym-guide { stroke: rgba(76, 212, 255, 0.28); }
.sym-zone {
  cursor: pointer;
  outline: none;
  transition: opacity 0.16s ease, filter 0.16s ease;
}
.sym-zone .sym-fill {
  fill-opacity: 0.28;
  stroke-opacity: 0.72;
  stroke-width: 1.05;
  transition: fill-opacity 0.18s ease, stroke-opacity 0.18s ease, stroke-width 0.18s ease;
}
body.mood-light .sym-zone .sym-fill {
  fill-opacity: 0.34;
  stroke-opacity: 0.82;
}
.sym-zone:hover .sym-fill,
.sym-zone:focus-visible .sym-fill {
  fill-opacity: 0.52;
  stroke-opacity: 1;
  stroke-width: 1.5;
}
.sym-zone.is-active .sym-fill {
  fill-opacity: 0.74;
  stroke: #fff7ea;
  stroke-opacity: 1;
  stroke-width: 1.75;
}
body.mood-light .sym-zone.is-active .sym-fill { stroke: #1d1815; }
.sym-beacon[hidden] {
  display: none;
}
.sym-pulse-ring {
  transform-box: fill-box;
  transform-origin: center;
  animation: symPulse 1.55s ease-out infinite;
  pointer-events: none;
}
@keyframes symPulse {
  0%   { transform: scale(0.75); opacity: 0.95; }
  100% { transform: scale(2.15); opacity: 0; }
}
.sym-readout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 32px;
  padding: 5px 8px 5px 10px;
  border-radius: 10px;
  background: var(--card, rgba(24, 18, 22, 0.88));
  border: 1px solid var(--line, rgba(245, 239, 235, 0.12));
  font-size: 11.4px;
  line-height: 1.25;
}
.sym-readout-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink, #f5efeb);
  font-weight: 640;
  min-width: 0;
}
.sym-readout-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sym-readout-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--line-strong, rgba(245, 239, 235, 0.24));
  box-shadow: none;
  transition: background-color 0.16s, box-shadow 0.16s;
}
.sym-readout-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.sym-readout-sub {
  color: var(--muted, #b8aab0);
  font-size: 10.2px;
  font-weight: 580;
  white-space: nowrap;
}
.sym-readout-clear {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 21px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--line-strong, rgba(245, 239, 235, 0.22));
  background: var(--card-2, rgba(42, 33, 39, 0.90));
  color: var(--ink-soft, #f5efeb);
  font: 640 10px/1 inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s, color 0.14s, border-color 0.14s;
}
.sym-readout-clear[hidden] {
  display: none !important;
}
.sym-readout-clear:hover {
  background: var(--accent, #f5efeb);
  color: var(--accent-ink, #161013);
  border-color: transparent;
}
.sym-chips {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.sym-chip {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  min-height: 30px;
  padding: 5px 8px;
  border-radius: 9px;
  border: 1px solid var(--line, rgba(245, 239, 235, 0.12));
  background: var(--card, rgba(28, 22, 26, 0.90));
  color: var(--ink-soft, #c8bac0);
  font: 600 10.6px/1.18 inherit;
  text-align: left;
  letter-spacing: -0.005em;
  white-space: normal;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s;
}
.sym-chip:hover {
  background: var(--card-2, rgba(42, 33, 39, 0.96));
  color: var(--ink, #f5efeb);
  border-color: var(--line-strong, rgba(245, 239, 235, 0.25));
}
.sym-chip[aria-pressed="true"] {
  color: var(--ink, #fff9f2);
  background: color-mix(in srgb, var(--chip-col, #f2c94c) 14%, var(--card-2, #2a2026));
  border-color: var(--chip-col, #f2c94c);
  box-shadow: 0 0 0 1px var(--chip-col, #f2c94c), 0 0 10px color-mix(in srgb, var(--chip-col, #f2c94c) 30%, transparent);
}
.sym-chip-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--chip-col, #f2c94c);
  box-shadow: 0 0 6px color-mix(in srgb, var(--chip-col, #f2c94c) 65%, transparent);
}
.sym-chip-label {
  flex: 1 1 auto;
  min-width: 0;
  white-space: normal;
  overflow-wrap: break-word;
}
.sym-chip:focus-visible,
.sym-readout-clear:focus-visible {
  outline: 2px solid var(--gold, #f2c94c);
  outline-offset: 1px;
}
`;
  document.head.appendChild(st);
}

function normalizeZones(symptomZones) {
  const byId = {};
  if (Array.isArray(symptomZones)) {
    for (const z of symptomZones) {
      if (z && z.id) byId[z.id] = z;
    }
  } else if (symptomZones && typeof symptomZones === 'object') {
    for (const [k, z] of Object.entries(symptomZones)) {
      if (z && typeof z === 'object') byId[z.id || k] = z;
    }
  }

  const orderedIds = [...ZONE_ORDER];
  for (const id of Object.keys(byId)) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }

  const map = {};
  for (const id of orderedIds) {
    const def = ZONE_DEFAULTS[id] || {
      label: id.replace(/_/g, ' '),
      short: id.replace(/_/g, ' '),
      root: '',
      nerve: '',
      color: '#f2c94c'
    };
    const src = byId[id] || {};
    map[id] = {
      id,
      label: src.label || src.name || src.title || def.label,
      short: src.short || src.chip || def.short,
      root: src.root || src.dermatome || def.root,
      nerve: src.nerve || def.nerve,
      color: src.color || def.color
    };
  }
  return { orderedIds, map };
}

function escAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function makeUid() {
  return `sym_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Mounts an interactive dark-glass SVG symptom / dermatome picker inside containerEl.
 * @param {HTMLElement} containerEl
 * @param {Array|Object} symptomZones - SYMPTOM_ZONES list or keyed map
 * @param {Function} onPick - callback(zoneId)
 * @returns {{ setActive(id: string|null): void }}
 */
export function mountSymptomPicker(containerEl, symptomZones, onPick = () => {}) {
  if (!containerEl) {
    return { setActive() {} };
  }

  injectStyles();
  const uid = makeUid();
  const { orderedIds, map } = normalizeZones(symptomZones);
  const c = id => map[id]?.color || ZONE_DEFAULTS[id]?.color || '#f2c94c';
  const lbl = id => map[id]?.label || id;
  const aria = id => {
    const z = map[id];
    if (!z) return id;
    return `${z.label}${z.root ? ` (${z.root})` : ''}`;
  };

  const zoneAttrs = id =>
    `class="sym-zone" data-zone="${escAttr(id)}" role="button" tabindex="0" aria-label="${escAttr(aria(id))}" aria-pressed="false"`;

  // Mirror right-hand palm path cleanly across card centers (194 <-> 304 => x' = 498 - x)
  const backTransform = 'translate(498, 0) scale(-1, 1)';

  containerEl.innerHTML = `
<div class="sym-picker">
  <div class="sym-stage">
    <svg class="sym-svg" viewBox="0 0 360 218" role="group" aria-label="Interactive right shoulder, arm, palm, and back-of-hand symptom map">
      <defs>
        <filter id="${uid}-glow" x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="3.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id="${uid}-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3c2f36" />
          <stop offset="55%" stop-color="#2c2228" />
          <stop offset="100%" stop-color="#20181d" />
        </linearGradient>
        <linearGradient id="${uid}-card" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(255,244,238,0.055)" />
          <stop offset="100%" stop-color="rgba(255,244,238,0.015)" />
        </linearGradient>
        <clipPath id="${uid}-clip-arm">
          <path d="${RIGHT_ARM_PATH}" />
        </clipPath>
        <clipPath id="${uid}-clip-palm">
          <path d="${RIGHT_HAND_PATH}" />
        </clipPath>
        <clipPath id="${uid}-clip-back">
          <path d="${RIGHT_HAND_PATH}" transform="${backTransform}" />
        </clipPath>
      </defs>

      <!-- Subtle adaptive sub-panel cards -->
      <rect class="sym-subcard" x="4"   y="4" width="132" height="210" rx="11" />
      <rect class="sym-subcard" x="142" y="4" width="104" height="210" rx="11" />
      <rect class="sym-subcard" x="252" y="4" width="104" height="210" rx="11" />

      <!-- Atlas panel titles -->
      <g class="sym-title-txt">
        <text x="70"  y="19">R. SHOULDER &amp; ARM</text>
        <text x="194" y="19">RIGHT PALM</text>
        <text x="304" y="19">BACK OF HAND</text>
      </g>

      <!-- Subtle orient micro-hints -->
      <g class="sym-hint-txt">
        <text x="122" y="206" text-anchor="end">FRONT</text>
        <text x="150" y="206">THUMB</text>
        <text x="239" y="206" text-anchor="end">LITTLE</text>
        <text x="260" y="206">LITTLE</text>
        <text x="348" y="206" text-anchor="end">THUMB</text>
      </g>

      <!-- ==================== PANEL 1: SHOULDER & ARM ==================== -->
      <path class="sym-body-shape" d="${RIGHT_ARM_PATH}" />

      <g clip-path="url(#${uid}-clip-arm)">
        <!-- neck_top: side of neck + upper trapezius slope -->
        <g ${zoneAttrs('neck_top')}>
          <title>${escAttr(lbl('neck_top'))}</title>
          <path class="sym-fill" fill="${c('neck_top')}" stroke="${c('neck_top')}"
            d="M101,34 L126,34 L126,68 Q99,66 64,71 Q70,63 83,59 Q98,56 101,34 Z" />
        </g>

        <!-- front_shoulder: anterior deltopectoral / coracoid / pec minor zone -->
        <g ${zoneAttrs('front_shoulder')}>
          <title>${escAttr(lbl('front_shoulder'))}</title>
          <path class="sym-fill" fill="${c('front_shoulder')}" stroke="${c('front_shoulder')}"
            d="M64,72 Q94,66 122,70 L122,110 Q95,114 70,111 Q62,107 60,97 Q60,82 64,72 Z" />
        </g>

        <!-- outer_shoulder: lateral deltoid cap (C5 regimental badge) -->
        <g ${zoneAttrs('outer_shoulder')}>
          <title>${escAttr(lbl('outer_shoulder'))}</title>
          <path class="sym-fill" fill="${c('outer_shoulder')}" stroke="${c('outer_shoulder')}"
            d="M62,71 Q40,74 34,97 Q32,114 35,127 Q47,129 56,119 Q61,104 62,71 Z" />
        </g>

        <!-- inner_arm: medial upper arm + inner elbow + medial forearm (C8-T1) -->
        <g ${zoneAttrs('inner_arm')}>
          <title>${escAttr(lbl('inner_arm'))}</title>
          <path class="sym-fill" fill="${c('inner_arm')}" stroke="${c('inner_arm')}"
            d="M62,111 L54,143 L48,191 L36,191 L40,145 L49,117 Q56,112 62,111 Z" />
        </g>

        <!-- Fine anatomical landmark guide lines (clavicle, deltopectoral groove, elbow) -->
        <g class="sym-guide" pointer-events="none">
          <path d="M123,69 Q95,65 62,72" />
          <path d="M65,75 Q62,93 60,110" />
          <path d="M33,144 Q43,148 53,144" />
          <line x1="125" y1="36" x2="125" y2="192" stroke-dasharray="2.5 3" stroke-opacity="0.6" />
        </g>
      </g>
      <path class="sym-body-outline" d="${RIGHT_ARM_PATH}" pointer-events="none" />

      <!-- ==================== PANEL 2: RIGHT PALM ==================== -->
      <path class="sym-body-shape" d="${RIGHT_HAND_PATH}" />

      <g clip-path="url(#${uid}-clip-palm)">
        <!-- thumb_index: thumb + index finger + lateral thenar palm -->
        <g ${zoneAttrs('thumb_index')}>
          <title>${escAttr(lbl('thumb_index'))}</title>
          <path class="sym-fill" fill="${c('thumb_index')}" stroke="${c('thumb_index')}"
            d="M148,96 L190,96 L190,104 Q187,138 190,174 L190,196 L148,196 Z M170,50 L190.5,50 L190.5,104 L170,104 Z" />
        </g>

        <!-- middle: middle finger + central palm strip -->
        <g ${zoneAttrs('middle')}>
          <title>${escAttr(lbl('middle'))}</title>
          <path class="sym-fill" fill="${c('middle')}" stroke="${c('middle')}"
            d="M190,38 L206,38 L206,102 Q204,138 205,196 L190,196 Q189,138 190,102 Z" />
        </g>

        <!-- ring_little: ring + little fingers + hypothenar palm -->
        <g ${zoneAttrs('ring_little')}>
          <title>${escAttr(lbl('ring_little'))}</title>
          <path class="sym-fill" fill="${c('ring_little')}" stroke="${c('ring_little')}"
            d="M206,44 L238,44 L238,196 L205,196 Q204,138 206,102 Z" />
        </g>

        <!-- Palmar skin creases -->
        <g class="sym-guide" pointer-events="none">
          <path d="M174,116 Q186,120 198,117 Q211,115 224,119" />
          <path d="M175,134 Q194,139 216,133" />
          <path d="M173,125 Q186,143 185,168" />
          <path d="M183,172 Q201,175 219,172" />
        </g>
      </g>
      <path class="sym-body-outline" d="${RIGHT_HAND_PATH}" pointer-events="none" />

      <!-- ==================== PANEL 3: BACK OF HAND ==================== -->
      <path class="sym-body-shape" d="${RIGHT_HAND_PATH}" transform="${backTransform}" />

      <g clip-path="url(#${uid}-clip-back)">
        <!-- back_hand: radial/central dorsum clickable across entire back of hand -->
        <g ${zoneAttrs('back_hand')}>
          <title>${escAttr(lbl('back_hand'))}</title>
          <!-- Subtle full-dorsum translucent hit field so anywhere on back of hand works -->
          <rect x="260" y="38" width="90" height="158" fill="${c('back_hand')}" fill-opacity="0.06" stroke="none" />
          <path class="sym-fill" fill="${c('back_hand')}" stroke="${c('back_hand')}"
            d="M277,50 L346,50 L346,174 Q316,178 286,173 Q279,144 277,114 Z" />
        </g>

        <!-- Dorsal extensor tendons, knuckle arcs & faint fingernails -->
        <g class="sym-guide" pointer-events="none">
          <path d="M294,166 L289,112" />
          <path d="M300,166 L299,106" />
          <path d="M306,166 L312,107" />
          <path d="M313,164 L322,124" />
          <path d="M275,113 Q298,104 323,113" />
          <path d="M279,172 Q297,175 316,172" />
          <!-- Faint fingertip nail arcs (back of hand cue) -->
          <path d="M296,43.5 Q300,46.5 304,43.5" />
          <path d="M311.5,57 Q315.5,60 319.5,57" />
          <path d="M280.5,50 Q284,53 287.5,50" />
          <path d="M266.5,70 Q269.5,72.5 272.5,70" />
          <path d="M336,102.5 Q339.5,105 341,108" />
        </g>
      </g>
      <path class="sym-body-outline" d="${RIGHT_HAND_PATH}" transform="${backTransform}" pointer-events="none" />

      <!-- Active zone glow ring & center beacon -->
      <g class="sym-beacon" hidden pointer-events="none">
        <circle class="sym-pulse-ring" r="7" fill="none" stroke="#fff7ea" stroke-width="1.6" />
        <circle class="sym-core-dot" r="3.4" fill="#fff7ea" filter="url(#${uid}-glow)" />
      </g>
    </svg>
  </div>

  <div class="sym-readout" aria-live="polite">
    <span class="sym-readout-main">
      <i class="sym-readout-dot"></i>
      <span class="sym-readout-text">Tap where you feel symptoms</span>
    </span>
    <span class="sym-readout-right">
      <span class="sym-readout-sub">${orderedIds.length} zones</span>
      <button type="button" class="sym-readout-clear" id="btn-sym-clear" hidden aria-label="Clear symptom overlay">× Clear</button>
    </span>
  </div>

  <div class="sym-chips" role="group" aria-label="Symptom zone buttons">
    ${orderedIds.map(id => {
      const z = map[id];
      return `<button type="button" class="sym-chip" data-zone="${escAttr(id)}" aria-pressed="false" style="--chip-col:${escAttr(z.color)}" title="${escAttr(aria(id))}"><i class="sym-chip-dot"></i><span class="sym-chip-label">${escAttr(z.short)}</span></button>`;
    }).join('')}
  </div>
</div>`;

  const svgZones = Array.from(containerEl.querySelectorAll('.sym-zone'));
  const chipBtns = Array.from(containerEl.querySelectorAll('.sym-chip'));
  const beacon = containerEl.querySelector('.sym-beacon');
  const pulseRing = containerEl.querySelector('.sym-pulse-ring');
  const coreDot = containerEl.querySelector('.sym-core-dot');
  const readoutDot = containerEl.querySelector('.sym-readout-dot');
  const readoutText = containerEl.querySelector('.sym-readout-text');
  const readoutSub = containerEl.querySelector('.sym-readout-sub');
  const readoutClear = containerEl.querySelector('.sym-readout-clear');

  const glowFilter = `url(#${uid}-glow)`;
  let currentId = null;

  function applyActive(id) {
    currentId = id && map[id] ? id : null;
    const z = currentId ? map[currentId] : null;

    for (const el of svgZones) {
      const match = el.dataset.zone === currentId;
      el.classList.toggle('is-active', match);
      el.setAttribute('aria-pressed', String(match));
      if (match) {
        el.setAttribute('filter', glowFilter);
      } else {
        el.removeAttribute('filter');
      }
    }

    for (const btn of chipBtns) {
      const match = btn.dataset.zone === currentId;
      btn.setAttribute('aria-pressed', String(match));
    }

    if (z && ZONE_ANCHORS[currentId]) {
      const a = ZONE_ANCHORS[currentId];
      beacon.removeAttribute('hidden');
      beacon.style.display = '';
      beacon.setAttribute('transform', `translate(${a.cx}, ${a.cy})`);
      pulseRing.setAttribute('stroke', z.color);
      coreDot.setAttribute('fill', '#fff9f2');
      readoutDot.style.background = z.color;
      readoutDot.style.boxShadow = `0 0 9px ${z.color}`;
      readoutText.textContent = z.label;
      readoutSub.textContent = z.root || z.nerve || '';
      if (readoutClear) readoutClear.hidden = false;
    } else if (z) {
      beacon.setAttribute('hidden', '');
      beacon.style.display = 'none';
      readoutDot.style.background = z.color;
      readoutDot.style.boxShadow = `0 0 9px ${z.color}`;
      readoutText.textContent = z.label;
      readoutSub.textContent = z.root || z.nerve || '';
      if (readoutClear) readoutClear.hidden = false;
    } else {
      beacon.setAttribute('hidden', '');
      beacon.style.display = 'none';
      readoutDot.style.background = 'var(--line-strong, rgba(245, 239, 235, 0.24))';
      readoutDot.style.boxShadow = 'none';
      readoutText.textContent = 'Tap where you feel symptoms';
      readoutSub.textContent = `${orderedIds.length} zones`;
      if (readoutClear) readoutClear.hidden = true;
    }
  }

  function handlePick(id) {
    applyActive(id);
    if (typeof onPick === 'function') {
      onPick(id);
    }
  }

  for (const el of svgZones) {
    const id = el.dataset.zone;
    el.addEventListener('click', () => handlePick(id));
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handlePick(id);
      }
    });
  }

  for (const btn of chipBtns) {
    const id = btn.dataset.zone;
    btn.addEventListener('click', () => handlePick(id));
  }

  if (readoutClear) {
    readoutClear.addEventListener('click', () => handlePick(null));
  }

  return {
    setActive(id) {
      applyActive(id);
    }
  };
}

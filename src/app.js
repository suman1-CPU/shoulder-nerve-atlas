// app.js: wires ShoulderViewer to the Apple-Design-Award UI, VisionOS Telemetry HUD,
// A↔B Morph scrubber, 8-muscle mini-heatmap, clickable pinch focus, URL share links & moods.
import { ShoulderViewer } from './viewer.js';
import { PRESETS, VIEWS, SLIDERS, SYMPTOM_ZONES, TOS_TYPES, RED_FLAGS } from './data.js';
import { mountSymptomPicker } from './symptoms_ui.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), canvas = $('view'), labelsEl = $('labels');
const loading = $('loading'), loadText = $('load-text'), loadFill = $('load-fill'), hoverTip = $('hover-tip');

if (location.protocol === 'file:') {
  loadText.textContent = 'Open via start.command (local server required).';
  throw new Error('Must be served over HTTP');
}

let beforeSnap = null;
let currentSymptomObj = null;
let activeCat = 'core';
let cycleIdx = 0;
let morphA = { id: 'forced', pose: { ...PRESETS.forced.pose }, m: null };
let morphB = { id: 'set',    pose: { ...PRESETS.set.pose }, m: null };
let morphLoop = false;
let morphDir = 1;
let morphVal = 0;
let morphRaf = 0;
let morphLastT = 0;
let heatmapCells = {};

const viewer = new ShoulderViewer(canvas, stage, labelsEl, {
  onMetrics: updateMeters,
  onHover: (rec, x, y) => {
    if (!rec) { hoverTip.hidden = true; return; }
    hoverTip.hidden = false;
    hoverTip.textContent = rec.meta.n;
    hoverTip.style.left = `${Math.round(x)}px`;
    hoverTip.style.top = `${Math.round(y)}px`;
  },
  onSelect: info => updateInspect(info),
  onPresetAuto: id => syncPresetButtons(id),
  onTurntableChange: on => {
    $('btn-turntable').setAttribute('aria-pressed', on);
    $('btn-turntable').classList.toggle('active', on);
  }
});

// Debug handle for automated visual verification & viral Twitter recording
window.__SHOULDER_DEBUG__ = {
  viewer,
  setPreset: (id, instant = true) => { if (PRESETS[id]) { activeCat = PRESETS[id].group; renderCatPresets(activeCat); } syncPresetButtons(id); viewer.setPreset(id, instant); if (PRESETS[id]) syncSliders(PRESETS[id].pose); },
  setView: (k, instant = true) => { syncViewButtons(k); viewer.setView(k, instant); },
  focusTunnel: (id, instant = true) => viewer.focusTunnel(id, instant),
  setLayer: (k, v) => viewer.setLayer(k, v),
  setLookMode: m => setMood(m),
  setTosMode: t => setTos(t),
  setBreathMode: b => setBreath(b),
  setSymptom: id => pickSymptom(id),
  setTab: t => openTab(t),
  openSafety: flag => { $('safety-modal').hidden = !flag; },
  setMax3D: flag => setMax3D(flag),
  setDeterministicMode: on => viewer.setDeterministicMode(on),
  renderFrameAt: sec => viewer.renderFrameAt(sec),
  whenEnvReady: () => viewer.envReady,
  setDermOpacity: v => viewer.setDermOpacity(v),
  setFloorVisible: on => viewer.setFloorVisible(on),
  getMetrics: () => viewer.metrics,
  getStats: () => ({ parts: viewer.parts.length, activePreset: viewer.activePreset })
};

// ---------------- CAMERA CAPSULE (5 primary + Arm-Hand dropdown) ----------------
const PRIMARY_VIEWS = ['back', 'outlet', 'front', 'side', 'brain'];
const DISTAL_VIEWS = ['arm', 'elbow', 'wrist', 'hand'];
const ALL_VIEWS = [...PRIMARY_VIEWS, ...DISTAL_VIEWS];

const viewsEl = $('views');
for (const k of PRIMARY_VIEWS) {
  const b = document.createElement('button');
  b.dataset.view = k;
  b.textContent = VIEWS[k].label;
  b.setAttribute('aria-pressed', k === 'back');
  b.addEventListener('click', () => { syncViewButtons(k); viewer.setView(k); });
  viewsEl.appendChild(b);
}
const distalBtn = $('distal-btn'), distalMenu = $('distal-menu'), distalLabel = $('distal-label');
distalBtn.addEventListener('click', e => {
  e.stopPropagation();
  const open = !distalMenu.hidden;
  distalMenu.hidden = open;
  distalBtn.setAttribute('aria-expanded', !open);
});
distalMenu.querySelectorAll('button[data-view]').forEach(b => {
  b.addEventListener('click', () => {
    const k = b.dataset.view;
    distalMenu.hidden = true;
    distalBtn.setAttribute('aria-expanded', 'false');
    syncViewButtons(k);
    viewer.setView(k);
  });
});
document.addEventListener('click', e => {
  if (!distalMenu.hidden && !$('distal-wrap').contains(e.target)) {
    distalMenu.hidden = true;
    distalBtn.setAttribute('aria-expanded', 'false');
  }
  if (!$('help-pop').hidden && !$('help-wrap').contains(e.target)) {
    $('help-pop').hidden = true;
    $('btn-help').setAttribute('aria-expanded', 'false');
  }
});
function syncViewButtons(active) {
  viewsEl.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === active));
  const isDistal = DISTAL_VIEWS.includes(active);
  distalBtn.classList.toggle('has-active', isDistal);
  distalLabel.textContent = isDistal ? VIEWS[active].label : 'Arm–Hand';
  distalMenu.querySelectorAll('button[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === active));
}

// ---------------- HELP POPOVER ----------------
$('btn-help').addEventListener('click', e => {
  e.stopPropagation();
  const open = !$('help-pop').hidden;
  $('help-pop').hidden = open;
  $('btn-help').setAttribute('aria-expanded', !open);
});

// ---------------- TABS ----------------
const tabBtns = document.querySelectorAll('#tabs button');
function openTab(tab) {
  tabBtns.forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach(p => { p.hidden = p.id !== `tab-${tab}`; });
}
tabBtns.forEach(btn => btn.addEventListener('click', () => openTab(btn.dataset.tab)));

// ---------------- 3-MOOD LIQUID THUMB ----------------
function setMood(m) {
  viewer.setLookMode(m);
  $('mood-group').dataset.active = String(m);
  $('mood-group').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.mood) === m));
}
$('mood-group').querySelectorAll('button').forEach(b => b.addEventListener('click', () => setMood(Number(b.dataset.mood))));

// ---------------- ORBIT, FULL 3D, SHARE ----------------
$('btn-turntable').addEventListener('click', () => {
  const next = !viewer.turntable;
  viewer.setTurntable(next);
  $('btn-turntable').setAttribute('aria-pressed', next);
  $('btn-turntable').classList.toggle('active', next);
});
function setMax3D(on) {
  $('app-shell').classList.toggle('max-3d', on);
  $('btn-max3d').setAttribute('aria-pressed', on);
  const sp = $('btn-max3d').querySelector('span');
  if (sp) sp.textContent = on ? 'Panel' : 'Full 3D';
  setTimeout(() => viewer.resize(), 260);
}
$('btn-max3d').addEventListener('click', () => setMax3D(!$('app-shell').classList.contains('max-3d')));

$('btn-share').addEventListener('click', async () => {
  const q = new URLSearchParams();
  if (viewer.activePreset) q.set('p', viewer.activePreset);
  q.set('m', String(viewer.lookMode));
  q.set('v', viewer.currentViewKey || 'back');
  q.set('b', viewer.breathMode);
  q.set('tos', viewer.tosMode);
  q.set('peel', viewer.layers.peel.toFixed(2));
  if (currentSymptomObj) q.set('sym', currentSymptomObj.id);
  const url = `${location.origin}${location.pathname}#${q.toString()}`;
  history.replaceState(null, '', `#${q.toString()}`);
  try { await navigator.clipboard.writeText(url); } catch {}
  const sp = $('btn-share').querySelector('span');
  $('btn-share').classList.add('copied');
  if (sp) sp.textContent = 'Copied ✓';
  setTimeout(() => {
    $('btn-share').classList.remove('copied');
    if (sp) sp.textContent = 'Share';
  }, 1800);
});

// ---------------- BREATHING & SAFETY ----------------
function setBreath(mode) {
  viewer.setBreathMode(mode);
  const chest = mode === 'chest';
  $('btn-breath').setAttribute('aria-pressed', chest);
  $('btn-breath').classList.toggle('active', chest);
  const bt = $('breath-text');
  if (bt) bt.textContent = chest ? 'Breath: Shallow chest' : 'Breath: Belly';
}
$('btn-breath').addEventListener('click', () => setBreath(viewer.breathMode === 'chest' ? 'belly' : 'chest'));

const rfList = $('rf-list');
for (const rf of RED_FLAGS) {
  const d = document.createElement('div');
  d.className = 'rf-item';
  d.innerHTML = `<b>${rf.title}</b><span>${rf.action}</span>`;
  rfList.appendChild(d);
}
$('btn-safety').addEventListener('click', () => { $('safety-modal').hidden = false; });
$('btn-rf-close').addEventListener('click', () => { $('safety-modal').hidden = true; });
$('safety-modal').addEventListener('click', e => { if (e.target === $('safety-modal')) $('safety-modal').hidden = true; });

// ---------------- COMPACT CATEGORY PRESETS ----------------
const presetGrid = $('preset-grid');
const catBtns = $('preset-cats').querySelectorAll('button[data-cat]');
catBtns.forEach(b => b.addEventListener('click', () => {
  activeCat = b.dataset.cat;
  renderCatPresets(activeCat);
}));

function renderCatPresets(cat) {
  catBtns.forEach(b => b.setAttribute('aria-selected', b.dataset.cat === cat));
  presetGrid.innerHTML = '';
  const items = Object.values(PRESETS).filter(p => p.group === cat);
  for (const p of items) {
    const b = document.createElement('button');
    const toneCls = p.group === 'relief' ? 'relief-tone is-tone-good' : (p.tone === 'good' ? 'is-tone-good' : p.tone === 'warn' ? 'is-tone-warn' : 'is-tone-danger');
    b.className = `preset-btn ${toneCls}`;
    b.dataset.preset = p.id;
    b.setAttribute('aria-pressed', viewer.activePreset === p.id);
    b.textContent = p.short;
    b.addEventListener('click', () => {
      stopMorphLoop();
      viewer.setDemo(false);
      $('btn-demo').classList.remove('active');
      $('btn-demo').textContent = 'Auto cycle';
      syncPresetButtons(p.id);
      viewer.setPreset(p.id);
      syncSliders(p.pose);
    });
    presetGrid.appendChild(b);
  }
}
function syncPresetButtons(id) {
  presetGrid.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.preset === id));
  const p = PRESETS[id];
  if (p) {
    $('story-title').textContent = p.title;
    $('story-summary').textContent = p.summary;
    $('story-why').textContent = p.pinchWhy;
    $('story-tip').textContent = 'Try: ' + p.tip;
  } else {
    $('story-title').textContent = 'Custom / morphed posture';
    $('story-summary').textContent = 'Scrub A↔B morph or dial any shoulder, arm, elbow, or neck angle.';
    $('story-why').textContent = 'Watch all 7 nerve tunnels, muscle colors, and live mm gaps respond immediately.';
    $('story-tip').textContent = 'Click any tight tunnel pill or Telemetry gauge to fly straight to it.';
  }
}
renderCatPresets('core');
syncPresetButtons('off');

// ---------------- A↔B LIVE POSTURE MORPH SCRUBBER ----------------
function lerpPose(a, b, t) {
  const out = {};
  for (const k in a) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
function applyMorphT(t) {
  morphVal = Math.max(0, Math.min(1, t));
  $('sl-morph').value = String(morphVal);
  const pose = lerpPose(morphA.pose, morphB.pose, morphVal);
  viewer.setPoseDirect(pose, true);
  syncPresetButtons(null);
  syncSliders(pose);
  // Show real deltas relative to A!
  if (morphA.m && viewer.metrics) {
    const ccD = viewer.metrics.ccMm - morphA.m.ccMm;
    const stD = viewer.metrics.stretchMm - morphA.m.stretchMm;
    $('morph-deltas').innerHTML =
      `<span class="mdelta ${ccD >= 0.2 ? 'good' : ccD <= -0.2 ? 'bad' : ''}">CC ${ccD >= 0 ? '+' : ''}${ccD.toFixed(1)} mm</span>` +
      `<span class="mdelta ${stD <= -0.3 ? 'good' : stD >= 0.3 ? 'bad' : ''}">Stretch ${stD >= 0 ? '+' : ''}${stD.toFixed(1)} mm</span>`;
  }
}
$('sl-morph').addEventListener('input', e => {
  stopMorphLoop();
  applyMorphT(parseFloat(e.target.value));
});
$('btn-pin-a').addEventListener('click', () => {
  morphA = { id: viewer.activePreset || 'custom', pose: { ...viewer.currentPose }, m: viewer.metrics ? { ...viewer.metrics } : null };
  $('morph-a-lbl').textContent = PRESETS[morphA.id]?.short || 'Custom A';
  applyMorphT(0);
});
$('btn-pin-b').addEventListener('click', () => {
  morphB = { id: viewer.activePreset || 'custom', pose: { ...viewer.currentPose }, m: viewer.metrics ? { ...viewer.metrics } : null };
  $('morph-b-lbl').textContent = PRESETS[morphB.id]?.short || 'Custom B';
  applyMorphT(1);
});
function stopMorphLoop() {
  morphLoop = false;
  cancelAnimationFrame(morphRaf);
  $('btn-morph').setAttribute('aria-pressed', 'false');
  $('btn-morph').classList.remove('active');
  $('btn-morph').textContent = '▶ Morph';
}
function tickMorph(t) {
  if (!morphLoop) return;
  const dt = Math.min(0.05, (t - morphLastT) / 1000);
  morphLastT = t;
  let next = morphVal + morphDir * dt * 0.42;
  if (next >= 1) { next = 1; morphDir = -1; }
  if (next <= 0) { next = 0; morphDir = 1; }
  applyMorphT(next);
  morphRaf = requestAnimationFrame(tickMorph);
}
$('btn-morph').addEventListener('click', () => {
  if (morphLoop) { stopMorphLoop(); return; }
  morphLoop = true;
  morphLastT = performance.now();
  $('btn-morph').setAttribute('aria-pressed', 'true');
  $('btn-morph').classList.add('active');
  $('btn-morph').textContent = '⏸ Stop';
  morphRaf = requestAnimationFrame(tickMorph);
});

// ---------------- INTERACTIVE 8-MUSCLE MINI-HEATMAP ----------------
const HM_SPECS = [
  { key: 'upperTrap', label: 'Upper Trap' }, { key: 'levator', label: 'Levator' },
  { key: 'scalenes', label: 'Scalenes' },    { key: 'pecMinor', label: 'Pec Minor' },
  { key: 'serratus', label: 'Serratus' },    { key: 'lowerTrap', label: 'Lower Trap' },
  { key: 'rhomboids', label: 'Rhomboids' },  { key: 'cuff', label: 'Rotator Cuff' }
];
const hmEl = $('muscle-heatmap');
for (const h of HM_SPECS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hm-cell';
  b.innerHTML = `<span class="hm-name">${h.label}</span><span class="hm-val">—</span>`;
  b.addEventListener('click', () => viewer.selectMuscleByKey(h.key));
  hmEl.appendChild(b);
  heatmapCells[h.key] = b;
}

// ---------------- BEFORE / AFTER SNAPSHOT ----------------
function saveSnapshot() {
  if (!viewer.metrics) return;
  const m = viewer.metrics;
  const p = PRESETS[viewer.activePreset];
  beforeSnap = { label: p ? p.short : 'Custom', ccMm: m.ccMm, saMm: m.saMm, isMm: m.isMm, stretchMm: m.stretchMm, neck: m.neckEffort };
  $('btn-clear-snap').hidden = false;
  $('compare-box').hidden = false;
  $('btn-snap').textContent = `Update "${beforeSnap.label}"`;
  renderCompare(m);
}
function renderCompare(m) {
  if (!beforeSnap) return;
  const fmt = (now, prev, unit, hiBetter) => {
    const d = now - prev;
    const good = hiBetter ? d >= 0 : d <= 0;
    const col = Math.abs(d) < 0.25 ? 'var(--muted)' : good ? 'var(--good)' : 'var(--red)';
    return `<span style="color:${col}">${now.toFixed(1)}${unit} <small>(${d >= 0 ? '+' : ''}${d.toFixed(1)})</small></span>`;
  };
  $('compare-grid').innerHTML = `
    <div class="cmp-cell"><b>Collarbone gap</b>${fmt(m.ccMm, beforeSnap.ccMm, ' mm', true)}</div>
    <div class="cmp-cell"><b>Subacromial gap</b>${fmt(m.saMm, beforeSnap.saMm, ' mm', true)}</div>
    <div class="cmp-cell"><b>Nerve stretch</b>${fmt(m.stretchMm, beforeSnap.stretchMm, ' mm', false)}</div>
    <div class="cmp-cell"><b>Neck load</b>${fmt(m.neckEffort * 100, beforeSnap.neck * 100, '%', false)}</div>`;
}
$('btn-snap').addEventListener('click', saveSnapshot);
$('btn-clear-snap').addEventListener('click', () => {
  beforeSnap = null;
  $('compare-box').hidden = true;
  $('btn-clear-snap').hidden = true;
  $('btn-snap').textContent = 'Save "before" snapshot';
});

// ---------------- CLICKABLE TUNNEL FOCUS (Alert + Telemetry HUD) ----------------
function cycleTightTunnel() {
  const m = viewer.metrics;
  if (!m || !m.sites.length) { viewer.setView('outlet'); return; }
  const s = m.sites[cycleIdx % m.sites.length];
  cycleIdx++;
  viewer.focusTunnel(s.id);
}
$('alert-pill').addEventListener('click', cycleTightTunnel);
document.querySelectorAll('#telemetry-hud .thud-item').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = btn.dataset.focus;
    if (f === 'cycle') cycleTightTunnel();
    else viewer.focusTunnel(f);
  });
});

// ---------------- SYMPTOMS SVG PICKER ----------------
const symPicker = mountSymptomPicker($('symptom-picker'), SYMPTOM_ZONES, id => pickSymptom(id));
function pickSymptom(id) {
  const z = viewer.setSymptomZone(id);
  symPicker.setActive(id);
  currentSymptomObj = z;
  if (!z) { $('symptom-detail').hidden = true; return; }
  $('symptom-detail').hidden = false;
  $('sym-title').textContent = z.label;
  $('sym-nerve').textContent = z.nerveLabel;
  $('sym-explain').textContent = z.explain;
  $('sl-skin').value = viewer.layers.skin;
  $('out-skin').textContent = `${Math.round(viewer.layers.skin * 100)}%`;
}
$('btn-sym-trigger').addEventListener('click', () => {
  if (!currentSymptomObj?.likelyPresets?.length) return;
  const id = currentSymptomObj.likelyPresets[0];
  activeCat = PRESETS[id].group; renderCatPresets(activeCat);
  syncPresetButtons(id); viewer.setPreset(id); syncSliders(PRESETS[id].pose);
});
$('btn-sym-relief').addEventListener('click', () => {
  if (!currentSymptomObj?.reliefId) return;
  const id = currentSymptomObj.reliefId;
  activeCat = PRESETS[id].group; renderCatPresets(activeCat);
  syncPresetButtons(id); viewer.setPreset(id); syncSliders(PRESETS[id].pose);
});
$('btn-sym-focus').addEventListener('click', () => {
  if (!currentSymptomObj) return;
  const sid = currentSymptomObj.id;
  if (sid === 'ring_little') viewer.focusTunnel('cc');
  else if (sid === 'thumb_index' || sid === 'middle') viewer.focusTunnel('ct');
  else if (sid === 'outer_shoulder') viewer.focusTunnel('sa');
  else if (sid === 'front_shoulder') viewer.focusTunnel('pm');
  else if (sid === 'inner_arm') viewer.focusTunnel('cc');
  else viewer.focusTunnel('is');
  if (viewer.layers.peel < 0.4) {
    viewer.setLayer('peel', 0.55);
    $('sl-peel').value = '0.55';
    $('out-peel').textContent = 'Deep peeled';
  }
});

// ---------------- TOS SUBTYPE ----------------
function setTos(modeId) {
  viewer.setTosMode(modeId);
  const info = TOS_TYPES[modeId];
  $('tos-group').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tos === modeId));
  if (info) {
    $('tos-title').textContent = `${info.title} (${info.incidence})`;
    $('tos-desc').textContent = info.onScreen;
    $('tos-signs').textContent = 'Signs: ' + (Array.isArray(info.signs) ? info.signs.join(' · ') : info.signs);
  }
}
$('tos-group').querySelectorAll('button').forEach(b => b.addEventListener('click', () => setTos(b.dataset.tos)));
setTos('neuro');

// ---------------- ANGLE SLIDERS & LAYERS ----------------
const sliderList = $('slider-list');
const sliderEls = {};
for (const s of SLIDERS) {
  const wrap = document.createElement('div');
  wrap.className = 'slider-item';
  wrap.innerHTML = `
    <div class="slider-top"><label for="sl-${s.key}">${s.label}</label><output id="out-${s.key}">${PRESETS.off.pose[s.key]}${s.unit}</output></div>
    <input type="range" id="sl-${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${PRESETS.off.pose[s.key]}">
    <div class="slider-hint">${s.hint}</div>`;
  const inp = wrap.querySelector('input'), out = wrap.querySelector('output');
  inp.addEventListener('input', () => {
    stopMorphLoop();
    const v = parseFloat(inp.value);
    out.textContent = `${v}${s.unit}`;
    viewer.setPoseDirect({ ...viewer.currentPose, [s.key]: v }, true);
    syncPresetButtons(null);
  });
  sliderList.appendChild(wrap);
  sliderEls[s.key] = { inp, out, unit: s.unit };
}
function syncSliders(pose) {
  for (const [k, el] of Object.entries(sliderEls)) {
    if (pose[k] === undefined) continue;
    el.inp.value = pose[k];
    el.out.textContent = `${Math.round(pose[k] * 2) / 2}${el.unit}`;
  }
}

$('btn-reset').addEventListener('click', () => {
  stopMorphLoop();
  viewer.setDemo(false);
  $('btn-demo').classList.remove('active'); $('btn-demo').textContent = 'Auto cycle';
  activeCat = 'core'; renderCatPresets('core'); syncPresetButtons('set');
  viewer.setPreset('set'); syncSliders(PRESETS.set.pose);
});
$('btn-demo').addEventListener('click', e => {
  stopMorphLoop();
  const on = !viewer.demoOn;
  viewer.setDemo(on);
  e.target.classList.toggle('active', on);
  e.target.textContent = on ? 'Stop cycle' : 'Auto cycle';
});
$('chk-rhythm').addEventListener('change', e => viewer.setRhythm(e.target.checked));
$('chk-play').addEventListener('change', e => viewer.setPlayMotion(e.target.checked));

$('sl-peel').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  $('out-peel').textContent = v < 0.05 ? 'Full' : v < 0.52 ? 'Outer peeled' : v < 0.95 ? 'Deep peeled' : 'Bones & nerves';
  viewer.setLayer('peel', v);
});
$('sl-skin').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  $('out-skin').textContent = `${Math.round(v * 100)}%`;
  viewer.setLayer('skin', v);
});
const toggleMap = {
  'ly-bones': 'bones', 'ly-left': 'leftRef', 'ly-msup': 'musclesSup', 'ly-mdeep': 'musclesDeep',
  'ly-lig': 'ligaments', 'ly-vessels': 'vessels', 'ly-nerves': 'nerves', 'ly-brain': 'brain',
  'ly-labels': 'labels', 'ly-signals': 'signals', 'ly-blood': 'blood', 'ly-pinch': 'pinchZones'
};
for (const [id, key] of Object.entries(toggleMap)) {
  $(id).addEventListener('change', e => viewer.setLayer(key, e.target.checked));
}

// ---------------- LIVE METERS, TELEMETRY HUD, HEATMAP, CLICKABLE PILLS ----------------
function setBar(barId, valId, pct, text, tone) {
  const bar = $(barId), val = $(valId);
  if (!bar || !val) return;
  bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  bar.parentElement.className = bar.parentElement.classList.contains('thud-bar') ? `thud-bar ${tone}` : `bar ${tone}`;
  val.textContent = text;
  val.className = tone;
}

function updateMeters(m) {
  const ccTone = m.ccMm < 4.5 ? 'danger' : m.ccMm < 6.4 ? 'warn' : 'good';
  const saTone = m.saMm < 4.5 ? 'danger' : m.saMm < 6.4 ? 'warn' : 'good';
  const isTone = m.isMm < 5.5 ? 'danger' : m.isMm < 7.8 ? 'warn' : 'good';
  const stTone = m.stretchMm > 10 ? 'danger' : m.stretchMm > 4.5 ? 'warn' : 'good';
  const nTone = m.neckEffort > 0.65 ? 'danger' : m.neckEffort > 0.42 ? 'warn' : 'good';
  const stText = m.stretchMm < 0.8 ? 'slack' : `+${m.stretchMm.toFixed(1)} mm`;

  setBar('b-cc', 'v-cc', (m.ccMm / 12) * 100, `${m.ccMm.toFixed(1)} mm`, ccTone);
  setBar('b-sa', 'v-sa', (m.saMm / 12) * 100, `${m.saMm.toFixed(1)} mm`, saTone);
  setBar('b-is', 'v-is', (m.isMm / 12) * 100, `${m.isMm.toFixed(1)} mm`, isTone);
  setBar('b-stretch', 'v-stretch', (m.stretchMm / 20) * 100, stText, stTone);
  setBar('b-neck', 'v-neck', m.neckEffort * 100, m.neckEffort > 0.68 ? 'overloaded' : m.neckEffort > 0.42 ? 'working' : 'relaxed', nTone);

  // Floating VisionOS Telemetry HUD (visible even in Full 3D!)
  setBar('hud-b-cc', 'hud-cc', (m.ccMm / 12) * 100, `${m.ccMm.toFixed(1)} mm`, ccTone);
  setBar('hud-b-sa', 'hud-sa', (m.saMm / 12) * 100, `${m.saMm.toFixed(1)} mm`, saTone);
  setBar('hud-b-st', 'hud-st', (m.stretchMm / 20) * 100, stText, stTone);
  const tcTone = m.tunnelCount >= 2 ? 'danger' : m.tunnelCount === 1 ? 'warn' : 'good';
  $('hud-tc-dot').className = tcTone;
  $('hud-tc').textContent = `${m.tunnelCount}/7`;
  $('hud-tc-sub').textContent = m.tunnelCount >= 2 ? 'double crush' : m.tunnelCount === 1 ? 'tight' : 'clear';

  // Alert pill
  const pill = $('alert-pill'), txt = $('alert-text');
  if (!m.sites.length) {
    pill.className = 'alert-pill';
    txt.textContent = 'All 7 tunnels clear';
  } else if (m.doubleCrush) {
    pill.className = 'alert-pill danger double';
    txt.textContent = `Double crush · ${m.tunnelCount} tight ⌖`;
  } else {
    pill.className = `alert-pill ${m.sites[0].sev > 0.5 ? 'danger' : 'warn'}`;
    txt.textContent = `${m.sites[0].label} ⌖`;
  }

  // Clickable tunnel pills
  const sitesEl = $('site-pills');
  if (!m.sites.length) {
    sitesEl.innerHTML = '<span class="site-pill clear">All 7 tunnels clear</span>';
  } else {
    const dc = m.doubleCrush ? `<span class="site-pill dc">Double crush (${m.tunnelCount})</span>` : '';
    sitesEl.innerHTML = dc + m.sites.map(s => `<button type="button" class="site-pill" data-site="${s.id}">⌖ ${s.label}</button>`).join('');
    sitesEl.querySelectorAll('button[data-site]').forEach(b => b.addEventListener('click', () => {
      viewer.focusTunnel(b.dataset.site);
      if (viewer.layers.peel < 0.35 && ['cc', 'is', 'pm', 'ss'].includes(b.dataset.site)) {
        viewer.setLayer('peel', 0.55);
        $('sl-peel').value = '0.55'; $('out-peel').textContent = 'Deep peeled';
      }
    }));
  }

  // 8-muscle mini-heatmap
  for (const h of HM_SPECS) {
    const cell = heatmapCells[h.key];
    if (!cell) continue;
    const act = m.muscles[h.key] ?? 0;
    const ov = m.muscleOverload?.[h.key] ?? 0;
    const isStab = h.key === 'serratus' || h.key === 'lowerTrap';
    const cls = ov > 0.45 ? 'danger t-high' : (isStab && act < 0.24 ? 'warn t-mid' : 'good t-low');
    cell.className = `hm-cell ${cls}`;
    cell.querySelector('.hm-val').textContent = `${Math.round(act * 100)}%`;
  }
  renderCompare(m);
}

// Inspect panel
function updateInspect(info) {
  const empty = $('inspect-empty'), card = $('inspect-card');
  if (!info) { empty.hidden = false; card.hidden = true; return; }
  empty.hidden = true; card.hidden = false;
  $('ins-cat').textContent = info.cat === 'boneL' ? 'Reference bone' : info.cat;
  $('ins-name').textContent = info.name;
  $('ins-note').textContent = info.note;
  if (info.referral) { $('ins-ref').hidden = false; $('ins-ref').textContent = 'Referred pain pattern: ' + info.referral; }
  else $('ins-ref').hidden = true;
  const tw = $('ins-tens-wrap');
  if (info.tension !== null && info.tension !== undefined) {
    tw.hidden = false;
    const ov = info.overload ?? 0;
    const lbl = ov > 0.45 ? 'overloaded' : info.tension > 0.48 ? 'supporting' : info.tension < 0.24 ? 'low activity' : 'relaxed';
    setBar('ins-bar', 'ins-val', info.tension * 100, lbl, ov > 0.45 ? 'danger' : info.tension < 0.24 ? 'warn' : 'good');
  } else tw.hidden = true;
  $('btn-isolate').classList.toggle('active', !!info.isolated);
  $('btn-isolate').textContent = info.isolated ? 'Show all' : 'Isolate (X-ray)';
  openTab('inspect');
}
$('btn-isolate').addEventListener('click', () => {
  const next = !viewer.isolated;
  viewer.setIsolate(next);
  $('btn-isolate').classList.toggle('active', next);
  $('btn-isolate').textContent = next ? 'Show all' : 'Isolate (X-ray)';
});
$('btn-clear-sel').addEventListener('click', () => viewer.selectPart(null));

// ---------------- KEYBOARD SHORTCUTS ----------------
document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { $('safety-modal').hidden = true; distalMenu.hidden = true; $('help-pop').hidden = true; return; }
  if (k >= '1' && k <= '9') {
    const vk = ALL_VIEWS[Number(k) - 1];
    if (vk) { syncViewButtons(vk); viewer.setView(vk); }
  } else if (k === 'r') { syncViewButtons('back'); viewer.setView('back'); }
  else if (k === 'c') { $('btn-turntable').click(); }
  else if (k === 'm') { setMood((viewer.lookMode + 1) % 3); }
  else if (k === 'l') { const cb = $('ly-labels'); cb.checked = !cb.checked; viewer.setLayer('labels', cb.checked); }
  else if (k === ' ') { e.preventDefault(); const cb = $('chk-play'); cb.checked = !cb.checked; viewer.setPlayMotion(cb.checked); }
});

// ---------------- URL HASH HYDRATION ----------------
function hydrateFromHash() {
  if (!location.hash || location.hash.length < 2) return;
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.has('m')) setMood(Math.max(0, Math.min(2, Number(q.get('m')) || 0)));
  if (q.has('b')) setBreath(q.get('b'));
  if (q.has('tos')) setTos(q.get('tos'));
  if (q.has('p') && PRESETS[q.get('p')]) {
    const id = q.get('p');
    activeCat = PRESETS[id].group; renderCatPresets(activeCat); syncPresetButtons(id);
    viewer.setPreset(id, true); syncSliders(PRESETS[id].pose);
  }
  if (q.has('peel')) {
    const pv = Math.max(0, Math.min(1, parseFloat(q.get('peel')) || 0));
    viewer.setLayer('peel', pv); $('sl-peel').value = String(pv);
  }
  if (q.has('v') && VIEWS[q.get('v')]) { syncViewButtons(q.get('v')); viewer.setView(q.get('v'), true); }
  if (q.has('sym')) { openTab('symptoms'); pickSymptom(q.get('sym')); }
}

// ---------------- BOOT ----------------
viewer.load((pct, msg) => {
  loadFill.style.width = `${Math.round(pct * 100)}%`;
  loadText.textContent = msg;
  if (pct >= 1) {
    // Capture default A/B metrics snapshot cleanly once loaded
    viewer.applyPoseNow(PRESETS.forced.pose, 0);
    morphA.m = viewer.metrics ? { ...viewer.metrics } : null;
    viewer.applyPoseNow(PRESETS.off.pose, 0);
    hydrateFromHash();
    setTimeout(() => loading.classList.add('done'), 160);
  }
}).catch(err => {
  console.error(err);
  loadText.textContent = `Load error: ${err.message}`;
});

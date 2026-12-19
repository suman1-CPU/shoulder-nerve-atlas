// app.js: wires the 3D ShoulderViewer to tabs, presets, live angle sliders, layers, and inspection.
import { ShoulderViewer } from './viewer.js';
import { PRESETS, VIEWS, SLIDERS } from './data.js';

const $ = id => document.getElementById(id);
const stage = $('stage');
const canvas = $('view');
const labelsEl = $('labels');
const loading = $('loading');
const loadText = $('load-text');
const loadFill = $('load-fill');
const hoverTip = $('hover-tip');

if (location.protocol === 'file:') {
  loadText.textContent = 'Open via start.command (local server required for 3D model loading).';
  throw new Error('Must be served over HTTP');
}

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
  onPresetAuto: id => syncPresetButtons(id)
});

// Expose debug handle for automated visual verification
window.__SHOULDER_DEBUG__ = {
  viewer,
  setPreset: (id, instant = true) => { syncPresetButtons(id); viewer.setPreset(id, instant); },
  setView: (k, instant = true) => { syncViewButtons(k); viewer.setView(k, instant); },
  setLayer: (k, v) => viewer.setLayer(k, v),
  setAngles: obj => { viewer.setPoseDirect({ ...viewer.currentPose, ...obj }); viewer.applyPoseNow(viewer.currentPose); syncSliders(viewer.currentPose); },
  getMetrics: () => viewer.metrics,
  getStats: () => ({ parts: viewer.parts.length, activePreset: viewer.activePreset })
};

// Build camera view buttons
const viewsEl = $('views');
for (const [k, v] of Object.entries(VIEWS)) {
  const b = document.createElement('button');
  b.dataset.view = k;
  b.textContent = v.label;
  b.setAttribute('aria-pressed', k === 'back');
  b.addEventListener('click', () => { syncViewButtons(k); viewer.setView(k); });
  viewsEl.appendChild(b);
}
function syncViewButtons(active) {
  viewsEl.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === active));
}

// Build tabs
const tabBtns = document.querySelectorAll('#tabs button');
tabBtns.forEach(btn => btn.addEventListener('click', () => {
  const tab = btn.dataset.tab;
  tabBtns.forEach(b => b.setAttribute('aria-selected', b === btn));
  document.querySelectorAll('.tab-pane').forEach(p => { p.hidden = p.id !== `tab-${tab}`; });
}));

// Build posture presets
const presetGrid = $('preset-grid');
for (const p of Object.values(PRESETS)) {
  const b = document.createElement('button');
  b.className = 'preset-btn';
  b.dataset.preset = p.id;
  b.setAttribute('aria-pressed', p.id === 'off');
  b.innerHTML = `${p.short}<span class="ptag">${p.tone === 'good' ? 'Low stress' : p.tone === 'warn' ? 'Tension pull' : 'Pinch / overload'}</span>`;
  b.addEventListener('click', () => {
    viewer.setDemo(false);
    $('btn-demo').classList.remove('active');
    $('btn-demo').textContent = 'Auto cycle';
    syncPresetButtons(p.id);
    viewer.setPreset(p.id);
    syncSliders(p.pose);
  });
  presetGrid.appendChild(b);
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
    $('story-title').textContent = 'Custom angle';
    $('story-summary').textContent = 'Move the sliders to test any shoulder, arm, elbow, or head posture in real time.';
    $('story-why').textContent = 'Watch the live gap millimeters, muscle heat colors, and fiery pinch zones on the nerves.';
    $('story-tip').textContent = 'Switch back to Postures tab to jump to any clinical preset.';
  }
}
syncPresetButtons('off');

// Build angle sliders
const sliderList = $('slider-list');
const sliderEls = {};
for (const s of SLIDERS) {
  const wrap = document.createElement('div');
  wrap.className = 'slider-item';
  wrap.innerHTML = `
    <div class="slider-top">
      <label for="sl-${s.key}">${s.label}</label>
      <output id="out-${s.key}">${PRESETS.off.pose[s.key]}${s.unit}</output>
    </div>
    <input type="range" id="sl-${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${PRESETS.off.pose[s.key]}">
    <div class="slider-hint">${s.hint}</div>`;
  const inp = wrap.querySelector('input');
  const out = wrap.querySelector('output');
  inp.addEventListener('input', () => {
    const v = parseFloat(inp.value);
    out.textContent = `${v}${s.unit}`;
    const next = { ...viewer.currentPose, [s.key]: v };
    viewer.setPoseDirect(next, true);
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
  viewer.setDemo(false);
  $('btn-demo').classList.remove('active');
  $('btn-demo').textContent = 'Auto cycle';
  syncPresetButtons('set');
  viewer.setPreset('set');
  syncSliders(PRESETS.set.pose);
});

$('btn-demo').addEventListener('click', e => {
  const on = !viewer.demoOn;
  viewer.setDemo(on);
  e.target.classList.toggle('active', on);
  e.target.textContent = on ? 'Stop cycle' : 'Auto cycle';
});

$('chk-rhythm').addEventListener('change', e => viewer.setRhythm(e.target.checked));

// Layer sliders & toggles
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
  'ly-bones': 'bones',
  'ly-left': 'leftRef',
  'ly-msup': 'musclesSup',
  'ly-mdeep': 'musclesDeep',
  'ly-lig': 'ligaments',
  'ly-vessels': 'vessels',
  'ly-nerves': 'nerves',
  'ly-brain': 'brain',
  'ly-labels': 'labels',
  'ly-signals': 'signals',
  'ly-blood': 'blood',
  'ly-pinch': 'pinchZones'
};
for (const [id, key] of Object.entries(toggleMap)) {
  $(id).addEventListener('change', e => viewer.setLayer(key, e.target.checked));
}

// Meters updater
function setBar(barId, valId, pct, text, tone) {
  const bar = $(barId);
  const val = $(valId);
  bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  bar.parentElement.className = `bar ${tone}`;
  val.textContent = text;
  val.className = tone;
}

function updateMeters(m) {
  const ccTone = m.ccMm < 4.5 ? 'danger' : m.ccMm < 6.4 ? 'warn' : 'good';
  setBar('b-cc', 'v-cc', (m.ccMm / 12) * 100, `${m.ccMm.toFixed(1)} mm`, ccTone);

  const saTone = m.saMm < 4.5 ? 'danger' : m.saMm < 6.4 ? 'warn' : 'good';
  setBar('b-sa', 'v-sa', (m.saMm / 12) * 100, `${m.saMm.toFixed(1)} mm`, saTone);

  const stTone = m.stretchMm > 9 ? 'danger' : m.stretchMm > 4 ? 'warn' : 'good';
  setBar('b-stretch', 'v-stretch', (m.stretchMm / 18) * 100, m.stretchMm < 0.8 ? 'slack' : `+${m.stretchMm.toFixed(1)} mm`, stTone);

  const nTone = m.neckEffort > 0.65 ? 'danger' : m.neckEffort > 0.42 ? 'warn' : 'good';
  const nLabel = m.neckEffort > 0.68 ? 'overloaded' : m.neckEffort > 0.42 ? 'working' : 'relaxed';
  setBar('b-neck', 'v-neck', m.neckEffort * 100, nLabel, nTone);

  // Floating alert pill on viewport
  const pill = $('alert-pill');
  const txt = $('alert-text');
  if (m.sites.length === 0) {
    pill.className = 'alert-pill';
    txt.textContent = 'No active nerve pinch';
  } else {
    const top = m.sites[0];
    pill.className = `alert-pill ${top.sev > 0.5 ? 'danger' : 'warn'}`;
    txt.textContent = top.label;
  }

  // Site pills inside Postures tab
  const sitesEl = $('site-pills');
  if (m.sites.length === 0) {
    sitesEl.innerHTML = '<span class="site-pill clear">Outlet & cuff clear</span>';
  } else {
    sitesEl.innerHTML = m.sites.map(s => `<span class="site-pill">${s.label}</span>`).join('');
  }
}

// Inspect panel updater
function updateInspect(info) {
  const empty = $('inspect-empty');
  const card = $('inspect-card');
  if (!info) {
    empty.hidden = false;
    card.hidden = true;
    return;
  }
  empty.hidden = true;
  card.hidden = false;
  $('ins-cat').textContent = info.cat === 'boneL' ? 'Reference bone' : info.cat;
  $('ins-name').textContent = info.name;
  $('ins-note').textContent = info.note;
  const tensWrap = $('ins-tens-wrap');
  if (info.tension !== null && info.tension !== undefined) {
    tensWrap.hidden = false;
    const lbl = info.tension > 0.68 ? 'working hard' : info.tension < 0.24 ? 'underactive' : 'relaxed';
    setBar('ins-bar', 'ins-val', info.tension * 100, lbl, info.tension > 0.68 ? 'danger' : info.tension < 0.24 ? 'warn' : 'good');
  } else {
    tensWrap.hidden = true;
  }
  $('btn-isolate').classList.toggle('active', !!info.isolated);
  $('btn-isolate').textContent = info.isolated ? 'Show all' : 'Isolate (X-ray)';

  // Auto-switch to Inspect tab when user clicks a structure
  const insBtn = document.querySelector('#tabs button[data-tab="inspect"]');
  if (insBtn && insBtn.getAttribute('aria-selected') !== 'true') insBtn.click();
}

$('btn-isolate').addEventListener('click', () => {
  const next = !viewer.isolated;
  viewer.setIsolate(next);
  $('btn-isolate').classList.toggle('active', next);
  $('btn-isolate').textContent = next ? 'Show all' : 'Isolate (X-ray)';
});
$('btn-clear-sel').addEventListener('click', () => viewer.selectPart(null));

// Boot
viewer.load((pct, msg) => {
  loadFill.style.width = `${Math.round(pct * 100)}%`;
  loadText.textContent = msg;
  if (pct >= 1) {
    setTimeout(() => loading.classList.add('done'), 180);
  }
}).catch(err => {
  console.error(err);
  loadText.textContent = `Load error: ${err.message}`;
});

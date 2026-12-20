// data.js: clinical posture presets, camera views, labels, symptom zones,
// trigger-point referrals, TOS types, red flags, and anatomical glossary.

// Angle conventions (degrees):
//   elev:     clavicle elevation (+ shrug up, - depressed down)
//   prot:     clavicle protraction (+ forward/round, - retracted back)
//   ir:       scapula internal rotation (+ inner edge wings forward/out, - squeezed flat)
//   tilt:     scapula anterior tilt (+ top tips forward / bottom lifts off ribs, - posterior tilt flat)
//   ur:       scapula upward rotation (+ glenoid turns up for overhead reach, - downward droop)
//   abd:      arm abduction (0 hanging, +90 horizontal out, +145 overhead)
//   flex:     arm flexion (+90 forward reach, -30 behind body)
//   rot:      arm axial rotation (+ external rotation, - internal rotation)
//   elbow:    elbow flexion (0 straight, +125 bent)
//   neckFlex: forward head & lower cervical flexion (+ chin pokes forward/down, - upright/tucked)
//   neckSide: lateral neck bend (+ bends away to left, stretching right brachial plexus; - bends right)
export const PRESETS = {
  // --- Core (6) ---
  off: {
    id: 'off',
    group: 'core',
    anim: null,
    short: 'Blade off ribs',
    title: 'Blade off the ribs (winging & drop)',
    badge: 'Traction pull + neck overload',
    tone: 'warn',
    pose: { elev: -5.5, prot: 12, ir: 12, tilt: 15, ur: -8, abd: 8, flex: 6, rot: -18, elbow: 22, neckFlex: 10, neckSide: 0 },
    summary: 'The shoulder blade tips forward and its inner edge lifts off the ribs. Serratus anterior and lower trapezius do little, so the arm hangs off the neck instead.',
    pinchWhy: 'Upper trapezius, levator scapulae, and the scalenes stay switched on all day. The dropped, forward shoulder puts steady traction pull across the C5–T1 nerve trunks.',
    tip: 'Wide collarbones, gently push ribs sideways into the blade, and lengthen the back of the neck.'
  },
  set: {
    id: 'set',
    group: 'core',
    anim: null,
    short: 'Blade set flat',
    title: 'Blade set flat on the ribs (neutral)',
    badge: 'Balanced · low nerve stress',
    tone: 'good',
    pose: { elev: 1.5, prot: 0, ir: 0, tilt: 0, ur: 2, abd: 5, flex: 0, rot: 4, elbow: 12, neckFlex: 0, neckSide: 0 },
    summary: 'Serratus anterior wraps the shoulder blade smoothly against the ribcage. Middle and lower trapezius share the load underneath.',
    pinchWhy: 'Upper trapezius, levator, and scalenes can let go. Both the costoclavicular gap under the collarbone and the subacromial space stay open, so nerves have slack.',
    tip: 'Think "blade wide and heavy on the ribs" — not jammed back and down.'
  },
  forced: {
    id: 'forced',
    group: 'core',
    anim: null,
    short: 'Forced back & down',
    title: 'Forced back and down (costoclavicular pinch)',
    badge: 'Costoclavicular squeeze!',
    tone: 'danger',
    pose: { elev: -10.5, prot: -14, ir: 5, tilt: 5, ur: -3, abd: 4, flex: -8, rot: 12, elbow: 18, neckFlex: -3, neckSide: 0 },
    summary: 'Pinching the shoulders hard back and down slams the collarbone downward toward the first rib.',
    pinchWhy: 'The brachial plexus trunks and subclavian artery squeeze directly between the collarbone and first rib. Stiff "military good posture" often triggers pins and needles down the ring and little fingers.',
    tip: 'Let the shoulders float slightly up (10–20% shrug) and wide instead of pinning them down.'
  },
  overhead: {
    id: 'overhead',
    group: 'core',
    anim: null,
    short: 'Arm raised 95°',
    title: 'Arm raised 95° (subacromial + pec minor zone)',
    badge: 'Subacromial impingement risk',
    tone: 'danger',
    pose: { elev: 8, prot: 2, ir: 2, tilt: 4, ur: 22, abd: 95, flex: 12, rot: -22, elbow: 40, neckFlex: 2, neckSide: 0 },
    summary: 'Raising the arm out to the side with inward rotation brings the top of the upper arm bone close under the acromion roof.',
    pinchWhy: 'The supraspinatus tendon and bursa compress in the subacromial gap. If the blade lags behind, the lower arm cords also stretch tightly under pectoralis minor.',
    tip: 'Turn the thumb outward (external rotation) and let the blade rotate upward smoothly as you lift.'
  },
  desk: {
    id: 'desk',
    group: 'core',
    anim: null,
    short: 'Desk hunch',
    title: 'Desk hunch & forward head (interscalene + neck)',
    badge: 'Neck tension + interscalene pinch',
    tone: 'danger',
    pose: { elev: -3, prot: 15, ir: 10, tilt: 13, ur: -6, abd: 16, flex: 38, rot: -26, elbow: 92, neckFlex: 24, neckSide: 4 },
    summary: 'Looking forward and down at a screen rounds the shoulders forward while the lower neck bends and upper neck tilts back.',
    pinchWhy: 'Scalenes tighten around the C5–T1 roots, upper traps and levator work overtime to hold the heavy head, and pectoralis minor shortens over the cords.',
    tip: 'Raise the screen, glide the chin gently back, and rest the elbows supported at rib height.'
  },
  stretch: {
    id: 'stretch',
    group: 'core',
    anim: null,
    short: 'Side bend + reach',
    title: 'Head bent away + arm down (max nerve tension)',
    badge: 'Severe brachial plexus traction',
    tone: 'danger',
    pose: { elev: -7.5, prot: 6, ir: 6, tilt: 8, ur: -5, abd: 22, flex: -12, rot: -15, elbow: 10, neckFlex: 8, neckSide: 22 },
    summary: 'Tilting the head away from a depressed, slightly pulled-back shoulder pulls the two ends of the brachial plexus straight apart.',
    pinchWhy: 'This is the exact nerve-tension test position: interscalene stretch meets traction across the first rib and costoclavicular tunnel, firing tingling into the forearm and hand.',
    tip: 'Avoid carrying heavy bags on one side or holding a phone between ear and shoulder.'
  },

  // --- Daily triggers (4) ---
  tote: {
    id: 'tote',
    group: 'trigger',
    anim: null,
    short: 'Heavy tote bag',
    title: 'Heavy tote bag strap pulling clavicle down',
    badge: 'Costoclavicular crush + traction',
    tone: 'danger',
    pose: { elev: -9, prot: 4, ir: 5, tilt: 7, ur: -7, abd: 6, flex: 2, rot: -12, elbow: 16, neckFlex: 6, neckSide: 10 },
    summary: 'A loaded shoulder strap drags the collarbone straight down onto the first rib while the head leans away to keep balance.',
    pinchWhy: 'Direct downward strap pressure combines with brachial plexus traction across the first rib, pinching C5–T1 trunks and compressing the subclavian vessels.',
    tip: 'Switch to a two-strap backpack with chest strap or lighten the bag below 10% of body weight.'
  },
  phone: {
    id: 'phone',
    group: 'trigger',
    anim: null,
    short: 'Phone at ear',
    title: 'Phone pinned between ear and shoulder',
    badge: 'Upper trap clamp + root compression',
    tone: 'warn',
    pose: { elev: 13.5, prot: 8, ir: 4, tilt: 6, ur: 4, abd: 10, flex: 20, rot: -20, elbow: 112, neckFlex: 12, neckSide: -15 },
    summary: 'Hiking the shoulder hard up while tipping the head toward it locks upper trapezius, levator scapulae, and the scalenes in sustained spasm.',
    pinchWhy: 'Cramming the right side of the neck narrows the nerve exit holes (foramina) and overloads neck trigger points; holding the elbow sharply bent also tensions the ulnar nerve.',
    tip: 'Use headphones, speakerphone, or hold the phone at eye height with a relaxed shoulder.'
  },
  laptop: {
    id: 'laptop',
    group: 'trigger',
    anim: null,
    short: 'Laptop in bed',
    title: 'Laptop in bed (slumped forward head)',
    badge: 'Interscalene + pec minor squeeze',
    tone: 'danger',
    pose: { elev: -4.5, prot: 17, ir: 12, tilt: 16, ur: -8, abd: 14, flex: 44, rot: -28, elbow: 106, neckFlex: 28, neckSide: 2 },
    summary: 'Propping up on pillows rounds the ribcage, tips both shoulder blades sharply forward, and drops the chin deep toward the chest.',
    pinchWhy: 'Maximum forward head bends the lower neck over tight scalenes while pectoralis minor drapes firmly across the axillary cords; deeply bent elbows compress the cubital tunnel too.',
    tip: 'Move work to a chair or lap desk with elbows supported and the screen raised closer to eye level.'
  },
  sleep: {
    id: 'sleep',
    group: 'trigger',
    anim: null,
    short: 'Side sleep arm up',
    title: 'Side sleeping with arm tucked overhead',
    badge: 'Night impingement + cubital bend',
    tone: 'warn',
    pose: { elev: 11, prot: 10, ir: 6, tilt: 8, ur: 30, abd: 126, flex: 24, rot: -26, elbow: 108, neckFlex: 8, neckSide: -8 },
    summary: 'Tucking the arm above shoulder height under a pillow holds the cords under pectoralis minor and narrows the subacromial space for hours.',
    pinchWhy: 'Overnight swelling pools around compressed rotator cuff tendons and bent ulnar/median nerves — a classic reason hands wake up numb at 3 AM.',
    tip: 'Hug a thick pillow in front of the chest so the arm stays below 60° lift with a gentler elbow bend.'
  },

  // --- Bedside tests (3, animated) ---
  roos: {
    id: 'roos',
    group: 'test',
    anim: 'roos',
    short: 'Roos / EAST test',
    title: 'Roos / EAST test (elevated arm stress)',
    badge: 'Dynamic TOS provocation test',
    tone: 'danger',
    pose: { elev: 4, prot: -4, ir: 0, tilt: 0, ur: 22, abd: 90, flex: -4, rot: 82, elbow: 90, neckFlex: 2, neckSide: 0 },
    summary: 'Goalpost posture: arms raised 90° out to the side, elbows bent 90°, shoulders gently back while opening and closing the fists slowly.',
    pinchWhy: 'Tests all three thoracic outlet tunnels at once (interscalene, costoclavicular, and pec minor). Reproducing familiar tingling, heaviness, or hand color change within 3 minutes suggests TOS.',
    tip: 'Diagnostic test only — stop as soon as symptoms start; do not hold this as a daily stretch.'
  },
  hawkins: {
    id: 'hawkins',
    group: 'test',
    anim: 'hawkins',
    short: 'Hawkins-Kennedy',
    title: 'Hawkins-Kennedy impingement test',
    badge: 'Subacromial cuff compression test',
    tone: 'danger',
    pose: { elev: 2, prot: 4, ir: 4, tilt: 4, ur: 14, abd: 16, flex: 90, rot: -42, elbow: 90, neckFlex: 2, neckSide: 0 },
    summary: 'Arm raised forward to 90° with the elbow bent 90°, then rotated sharply inward (forearm tipping down).',
    pinchWhy: 'Drives the greater tuberosity and supraspinatus tendon directly beneath the coracoacromial arch. Sharp outer-shoulder pinch points to cuff impingement rather than nerve root compression.',
    tip: 'Clinicians compare this against neck and nerve-tension tests to separate tendon pain from TOS.'
  },
  ultt1: {
    id: 'ultt1',
    group: 'test',
    anim: 'ultt1',
    short: 'ULTT1 nerve test',
    title: 'ULTT1 (median nerve tension test)',
    badge: 'Brachial plexus + median tension',
    tone: 'danger',
    pose: { elev: -4, prot: -2, ir: 0, tilt: 2, ur: 22, abd: 105, flex: -6, rot: 48, elbow: 12, neckFlex: 2, neckSide: 20 },
    summary: 'Shoulder held down and lifted ~105°, turned outward, elbow slowly straightening as the head tilts away from the tested arm.',
    pinchWhy: 'Loads the C5–C7 roots, lateral cord, and median nerve continuously from neck to palm. Tingling in the thumb, index, or middle finger confirms heightened neural sensitivity.',
    tip: 'Keep nerve checks gentle and brief — forceful stretching flares irritated nerves for days.'
  },

  // --- Relief & rehab (3, animated) ---
  chintuck: {
    id: 'chintuck',
    group: 'relief',
    anim: 'chintuck',
    short: 'Chin tuck',
    title: 'Deep neck flexor chin tuck (axial length)',
    badge: 'Unloads scalenes & C5–T1 roots',
    tone: 'good',
    pose: { elev: 2, prot: -1, ir: 0, tilt: -2, ur: 2, abd: 5, flex: 0, rot: 6, elbow: 14, neckFlex: -6, neckSide: 0 },
    summary: 'Gently glide the head straight back over the ribcage as if making a light double chin, keeping the eyes level and jaw relaxed.',
    pinchWhy: 'Switches on deep neck flexors so overworking scalenes, levator scapulae, and upper traps can release — easing forward-head load and opening the back of the neck.',
    tip: 'Aim for 20% gentle effort (tall through the crown), hold 5 seconds, repeat 5–8 times without shrugging.'
  },
  wallslide: {
    id: 'wallslide',
    group: 'relief',
    anim: 'wallslide',
    short: 'Serratus wall slide',
    title: 'Serratus wall slide (upward rotation)',
    badge: 'Activates serratus & lower trap',
    tone: 'good',
    pose: { elev: 7, prot: 6, ir: -3, tilt: -5, ur: 28, abd: 20, flex: 84, rot: 22, elbow: 58, neckFlex: -2, neckSide: 0 },
    summary: 'Forearms glide smoothly up a wall in the scapular plane while lightly pressing the wall away so the blades wrap flat and turn upward.',
    pinchWhy: 'Trains serratus anterior and lower trapezius to rotate the blade cleanly out of the way during lifting, protecting the subacromial space and reducing neck muscle takeover.',
    tip: 'Keep the ribs heavy (no lower-back arch) and shoulders wide instead of pinching them down.'
  },
  nerveglide: {
    id: 'nerveglide',
    group: 'relief',
    anim: 'nerveglide',
    short: 'Nerve flossing',
    title: 'Gentle median nerve slider (flossing)',
    badge: 'Low-tension neural gliding',
    tone: 'good',
    pose: { elev: 1.5, prot: 0, ir: 0, tilt: -1, ur: 4, abd: 58, flex: 8, rot: 24, elbow: 62, neckFlex: 0, neckSide: -6 },
    summary: 'Head tilts toward the arm as the wrist/elbow open, then tilts away as the elbow bends — sliding the nerve smoothly back and forth without pulling both ends.',
    pinchWhy: 'Unlike static stretching, a slider moves the nerve through the interscalene, costoclavicular, and carpal tunnels while keeping total strain low, improving blood flow and glide.',
    tip: 'Stay completely pain-free: 6–10 slow, rhythmic reps once or twice a day. Stop if tingling lingers.'
  }
};

export const VIEWS = {
  back:   { label: 'Back',   pos: [-16, 4, -74],      target: [-9.5, -5.5, -1] },
  outlet: { label: 'Outlet', pos: [-14, 1.5, 24],     target: [-6.5, -2.5, 4.2] },
  front:  { label: 'Front',  pos: [-17, 2, 74],       target: [-10, -4.5, 3] },
  side:   { label: 'Side',   pos: [-74, 2, 14],       target: [-8.5, -4, 1.5] },
  arm:    { label: 'Arm',    pos: [-68, -22, 70],     target: [-17, -34, 4] },
  elbow:  { label: 'Elbow',  pos: [-16.5, -31, -25],  target: [-19.8, -33.0, 0.8] },
  wrist:  { label: 'Wrist',  pos: [-26, -54, 30],     target: [-25.0, -56.8, 7.2] },
  hand:   { label: 'Hand',   pos: [-28, -62, 38],     target: [-26.8, -64.5, 9.2] },
  brain:  { label: 'Full',   pos: [-30, 14, 134],     target: [-8, -14, 2] }
};

export const SLIDERS = [
  { key: 'elev',     label: 'Shoulder shrug (elevate / drop)',  min: -14, max: 18,  step: 0.5, unit: '°', hint: 'Negative drops collarbone onto 1st rib' },
  { key: 'prot',     label: 'Round forward / pull back',        min: -18, max: 20,  step: 0.5, unit: '°', hint: 'Negative retracts & narrows outlet' },
  { key: 'tilt',     label: 'Blade anterior tilt (winging)',    min: -10, max: 20,  step: 0.5, unit: '°', hint: 'Positive lifts bottom edge off ribs' },
  { key: 'ir',       label: 'Blade inner-edge winging (IR)',    min: -10, max: 18,  step: 0.5, unit: '°', hint: 'Positive lifts medial border' },
  { key: 'ur',       label: 'Blade upward rotation',            min: -12, max: 42,  step: 0.5, unit: '°', hint: 'Turns socket up for overhead arm lift' },
  { key: 'abd',      label: 'Arm lift out to side (abduction)', min: 0,   max: 145, step: 1,   unit: '°', hint: 'Peak impingement zone ~70°–115°' },
  { key: 'flex',     label: 'Arm reach forward (flexion)',      min: -30, max: 120, step: 1,   unit: '°', hint: 'Typing / reaching forward' },
  { key: 'rot',      label: 'Arm rotation (IR / ER)',           min: -45, max: 55,  step: 1,   unit: '°', hint: 'ER clears the tuberosity under acromion' },
  { key: 'elbow',    label: 'Elbow bend',                       min: 0,   max: 125, step: 1,   unit: '°', hint: 'Hinges forearm & tenses ulnar nerve' },
  { key: 'neckFlex', label: 'Forward head / neck bend',         min: -8,  max: 30,  step: 0.5, unit: '°', hint: 'Loads traps, levator & scalenes' },
  { key: 'neckSide', label: 'Head tilt away (side bend)',       min: -15, max: 26,  step: 0.5, unit: '°', hint: 'Stretches right C5–T1 nerve roots' }
];

// Smart 2D callout labels anchored directly onto real BodyParts3D mesh centroids/landmarks
// Every `part` string is verified verbatim against data/out/model.json.
export const LABELS = [
  { id: 'upperTrap', part: 'Descending part of right trapezius', name: 'Upper trapezius',     layer: 'muscles', normal: [-0.35, 0.55, -0.75], mKey: 'upperTrap' },
  { id: 'levator',   part: 'Right levator scapulae',             name: 'Levator scapulae',    layer: 'muscles', normal: [-0.78, 0.25, -0.58], mKey: 'levator' },
  { id: 'serratus',  part: 'Right serratus anterior',            name: 'Serratus anterior',   layer: 'muscles', normal: [-0.95, -0.05, 0.3],  mKey: 'serratus' },
  { id: 'lowerTrap', part: 'Ascending part of right trapezius',  name: 'Lower trapezius',     layer: 'muscles', normal: [0.05, -0.25, -0.96], mKey: 'lowerTrap' },
  { id: 'rhomboids', part: 'Right rhomboid major',               name: 'Rhomboids',           layer: 'muscles', normal: [0.15, 0.05, -0.98],  mKey: 'rhomboids' },
  { id: 'pecMinor',  part: 'Right pectoralis minor',             name: 'Pectoralis minor',    layer: 'muscles', normal: [-0.25, 0.05, 0.96],  mKey: 'pecMinor', role: 'pecMinor' },
  { id: 'scalenes',  part: 'Right scalenus anterior',            name: 'Scalenes',            layer: 'muscles', normal: [-0.55, 0.25, 0.80],  mKey: 'scalenes' },
  { id: 'cuff',      part: 'Right supraspinatus',                name: 'Supraspinatus',       layer: 'muscles', normal: [-0.35, 0.72, -0.58], mKey: 'cuff' },
  { id: 'clav',      part: 'Right clavicle',                     name: 'Collarbone',          layer: 'bones',   normal: [0.0, 0.55, 0.84],    role: 'cc' },
  { id: 'rib1',      part: 'Right first rib',                    name: 'First rib',           layer: 'bones',   normal: [-0.3, 0.35, 0.88],   role: 'rib1' },
  { id: 'scap',      part: 'Right scapula',                      name: 'Shoulder blade',      layer: 'bones',   normal: [-0.2, -0.05, -0.98], role: 'scap' },
  { id: 'cubital',   part: 'Right ulna',                         name: 'Cubital tunnel',      layer: 'bones',   normal: [0.25, 0.05, -0.96],  role: 'cubital', staticText: 'ulnar nerve groove' },
  { id: 'carpal',    part: 'Flexor retinaculum of right wrist',  name: 'Carpal tunnel',       layer: 'muscles', normal: [-0.2, 0.15, 0.97],   role: 'carpal',  staticText: 'median nerve roof' },
  { id: 'ut',        part: 'Upper trunk',                        name: 'Brachial plexus',     layer: 'nerves',  normal: [-0.55, 0.25, 0.8],   role: 'plexus' },
  { id: 'median',    part: 'Median nerve',                       name: 'Median nerve',        layer: 'nerves',  normal: [-0.5, 0, 0.86],      staticText: 'thumb, index, middle' },
  { id: 'ulnar',     part: 'Ulnar nerve',                        name: 'Ulnar nerve',         layer: 'nerves',  normal: [-0.1, 0, 0.98],      staticText: 'ring & little finger' },
  { id: 'radial',    part: 'Radial nerve',                       name: 'Radial nerve',        layer: 'nerves',  normal: [-0.9, 0, -0.4],      staticText: 'back of wrist & hand' },
  { id: 's1',        part: 'Left postcentral gyrus',             name: 'Sensory cortex (S1)', layer: 'brain',   normal: [0.2, 0.6, 0.75],     staticText: 'feels touch & tingling' }
];

// Interactive "Where do you tingle?" symptom zones (8)
export const SYMPTOM_ZONES = [
  {
    id: 'thumb_index',
    label: 'Thumb & index finger',
    short: 'Thumb / index',
    nerveLabel: 'C6 / Median nerve',
    dermMode: 2,
    referralMuscleKeys: ['scalenes', 'pecMinor'],
    highlightParts: [
      'c6 root',
      'upper trunk',
      'lateral cord',
      'median nerve',
      'median digital nerve, thumb',
      'median digital nerve, index',
      'flexor retinaculum'
    ],
    viewKey: 'wrist',
    likelyPresets: ['desk', 'laptop', 'ultt1'],
    reliefId: 'nerveglide',
    explain: 'Pins and needles in the thumb and index finger follow the C6 root, upper trunk, lateral cord, and median nerve. Check for "double crush": neck/scalene narrowing plus carpal tunnel pressure at the wrist.'
  },
  {
    id: 'middle',
    label: 'Middle finger',
    short: 'Middle finger',
    nerveLabel: 'C7 / Median nerve',
    dermMode: 3,
    referralMuscleKeys: ['scalenes', 'pecMinor'],
    highlightParts: [
      'c7 root',
      'middle trunk',
      'lateral cord',
      'median nerve',
      'median digital nerve, middle',
      'flexor retinaculum'
    ],
    viewKey: 'hand',
    likelyPresets: ['desk', 'ultt1', 'laptop'],
    reliefId: 'nerveglide',
    explain: 'The middle finger maps strongly to the C7 nerve root and median nerve. Forward-head posture, tight scalenes, or typing with bent wrists can sensitize this exact line.'
  },
  {
    id: 'ring_little',
    label: 'Ring & little finger',
    short: 'Ring / little',
    nerveLabel: 'C8 / Ulnar nerve',
    dermMode: 4,
    referralMuscleKeys: ['scalenes', 'pecMinor'],
    highlightParts: [
      'c8 root',
      'lower trunk',
      'medial cord',
      'ulnar nerve',
      'ulnar digital nerve'
    ],
    viewKey: 'elbow',
    likelyPresets: ['forced', 'tote', 'sleep', 'phone'],
    reliefId: 'chintuck',
    explain: 'Classic thoracic outlet pattern: C8–T1 / lower trunk pinched between collarbone and first rib, or ulnar nerve squeezed inside the bent elbow (cubital tunnel) — often both together.'
  },
  {
    id: 'inner_arm',
    label: 'Inner forearm & armpit',
    short: 'Inner arm',
    nerveLabel: 'T1 / Lower trunk & Medial cord',
    dermMode: 5,
    referralMuscleKeys: ['pecMinor', 'scalenes'],
    highlightParts: [
      't1 root',
      'lower trunk',
      'medial cord',
      'medial cutaneous nerve of forearm',
      'right pectoralis minor'
    ],
    viewKey: 'outlet',
    likelyPresets: ['forced', 'tote', 'roos', 'off'],
    reliefId: 'chintuck',
    explain: 'Tingling down the inner upper arm and forearm tracks the T1 fibres inside the lower trunk and medial cord. This is a hallmark of costoclavicular or pectoralis minor compression (unlike carpal tunnel).'
  },
  {
    id: 'outer_shoulder',
    label: 'Outer shoulder cap',
    short: 'Outer shoulder',
    nerveLabel: 'C5 / Axillary & Suprascapular',
    dermMode: 1,
    referralMuscleKeys: ['supraspinatus', 'infraspinatus', 'levator'],
    highlightParts: [
      'c5 root',
      'upper trunk',
      'posterior cord',
      'axillary nerve',
      'suprascapular nerve',
      'right supraspinatus',
      'right deltoid'
    ],
    viewKey: 'side',
    likelyPresets: ['overhead', 'hawkins', 'sleep'],
    reliefId: 'wallslide',
    explain: 'Outer-shoulder ache or patchy numbness can stem from supraspinatus tendon pinching under the acromion roof, infraspinatus trigger referral, or C5 / axillary / suprascapular nerve pull.'
  },
  {
    id: 'back_hand',
    label: 'Back of forearm & hand',
    short: 'Back of hand',
    nerveLabel: 'Radial nerve',
    dermMode: 8,
    referralMuscleKeys: ['infraspinatus', 'scalenes'],
    highlightParts: [
      'c7 root',
      'middle trunk',
      'posterior cord',
      'radial nerve',
      'superficial branch of radial nerve',
      'deep branch of radial nerve'
    ],
    viewKey: 'arm',
    likelyPresets: ['stretch', 'desk', 'off'],
    reliefId: 'wallslide',
    explain: 'Sensory changes across the back of the thumb-side wrist and hand travel through the radial nerve and posterior cord. Note whether wrist lift feels weak or if forearm extensors feel tight.'
  },
  {
    id: 'neck_top',
    label: 'Top of shoulder & neck base',
    short: 'Neck & top',
    nerveLabel: 'Upper trap / Levator / Scalenes',
    dermMode: 0,
    referralMuscleKeys: ['upperTrap', 'levator', 'scalenes'],
    highlightParts: [
      'descending part of right trapezius',
      'right levator scapulae',
      'right scalenus',
      'dorsal scapular nerve',
      'spinal accessory nerve'
    ],
    viewKey: 'back',
    likelyPresets: ['off', 'desk', 'phone', 'laptop'],
    reliefId: 'chintuck',
    explain: 'Deep aching or burning across the neck base and shoulder ridge usually comes from overloaded upper trapezius, levator scapulae, and scalenes holding up a winged blade or forward head.'
  },
  {
    id: 'front_shoulder',
    label: 'Front shoulder & chest crease',
    short: 'Front shoulder',
    nerveLabel: 'Pec minor / Subacromial / Infraspinatus',
    dermMode: 0,
    referralMuscleKeys: ['pecMinor', 'infraspinatus', 'supraspinatus'],
    highlightParts: [
      'right pectoralis minor',
      'right infraspinatus',
      'right supraspinatus',
      'lateral cord',
      'medial cord',
      'posterior cord',
      'right subclavius'
    ],
    viewKey: 'front',
    likelyPresets: ['desk', 'laptop', 'overhead', 'hawkins'],
    reliefId: 'wallslide',
    explain: 'Front-of-shoulder pain is often referred straight from tight pectoralis minor, subacromial tendon irritation, or surprisingly from a trigger point in infraspinatus on the back of the blade.'
  }
];

// Myofascial trigger-point referral anchors in rest coordinates (cm: right shoulder -x, up +y, fwd +z)
// Every coordinate sits verified inside data/out/model.json Skin bounds and directly on its muscle belly.
export const TRIGGER_REFERRALS = {
  upperTrap: {
    label: 'Upper trapezius',
    pos: [-5.8, 2.2, -2.5],
    radius: 3.2,
    explain: 'Classic "question-mark" ache curling up the side of the neck, behind the ear, and toward the temple.'
  },
  levator: {
    label: 'Levator scapulae',
    pos: [-5.2, 1.6, -2.0],
    radius: 2.8,
    explain: 'Sharp stiff-neck knot at the upper inner corner of the shoulder blade; worse when turning the head toward that side.'
  },
  scalenes: {
    label: 'Scalenes',
    pos: [-3.8, 1.8, 2.5],
    radius: 2.6,
    explain: 'Refers deep ache over the chest, inner edge of the blade, outer arm, and down toward the thumb and index finger.'
  },
  infraspinatus: {
    label: 'Infraspinatus',
    pos: [-11.8, -7.2, -3.5],
    radius: 3.4,
    explain: 'The great masquerader: sits on the back of the blade yet refers deep throbbing straight into the front of the shoulder.'
  },
  supraspinatus: {
    label: 'Supraspinatus',
    pos: [-12.0, -3.2, -1.6],
    radius: 2.8,
    explain: 'Dull deep ache right over the outer shoulder cap (deltoid) and down the outer upper arm when lifting overhead.'
  },
  pecMinor: {
    label: 'Pectoralis minor',
    pos: [-10.4, -8.2, 7.2],
    radius: 3.0,
    explain: 'Pulls the blade tipped forward and refers ache into the front chest crease, inner arm, and ring/little fingers.'
  },
  serratus: {
    label: 'Serratus anterior',
    pos: [-12.8, -14.5, 1.2],
    radius: 3.4,
    explain: 'Produces a "side-stitch" ache along the outer ribs and lower edge of the shoulder blade when breathing or reaching.'
  }
};

// Three clinical types of thoracic outlet syndrome (plain-English cards)
export const TOS_TYPES = {
  neuro: {
    id: 'neuro',
    title: 'Neurogenic TOS (nTOS)',
    incidence: '~90–95% of cases',
    tone: 'warn',
    signs: [
      'Tingling, numbness, or aching down the inner arm, ring, and little fingers',
      'Worse with overhead reaching, heavy bags, typing, or "forced back & down" posture',
      'Often paired with tight neck muscles, headaches, or arm fatigue during tasks'
    ],
    onScreen: 'Watch the yellow C5–T1 roots, trunks, and cords glow orange/red inside the interscalene, costoclavicular, or pec minor gaps.'
  },
  venous: {
    id: 'venous',
    title: 'Venous TOS (vTOS)',
    incidence: '~3–5% of cases',
    tone: 'danger',
    signs: [
      'Whole arm swells, feels tight, heavy, or deep-aching after use',
      'Dusky blue, purple, or blotchy color change compared with the other arm',
      'New enlarged veins appearing across the front of the shoulder or upper chest'
    ],
    onScreen: 'Follow the blue subclavian vein passing right in front of anterior scalene and tightly under the collarbone over the first rib.'
  },
  arterial: {
    id: 'arterial',
    title: 'Arterial TOS (aTOS)',
    incidence: '~1–2% of cases',
    tone: 'danger',
    signs: [
      'Cool, pale, or white hand and fingers that cramp quickly with overhead work',
      'Weak or disappearing wrist pulse when the arm is raised',
      'Slow-healing spots or pinpoint blue marks at the fingertips (urgent medical sign)'
    ],
    onScreen: 'Follow the red subclavian artery arching through the interscalene triangle and directly over the hard bony floor of the first rib.'
  }
};

// Six urgent red flags for the Safety drawer
export const RED_FLAGS = [
  {
    title: 'Sudden arm swelling, blue/purple color, or chest veins',
    action: 'Seek urgent same-day care to rule out a subclavian vein clot (effort thrombosis / venous TOS).'
  },
  {
    title: 'Cold, pale, white, or mottled fingers with cramping pain',
    action: 'Needs urgent vascular assessment to check arterial blood flow to the arm and hand.'
  },
  {
    title: 'Rapidly worsening hand weakness or dropping objects',
    action: 'Progressive loss of grip, pinching, or thumb/finger muscle bulk needs prompt specialist review.'
  },
  {
    title: 'Chest pain, shortness of breath, jaw or left-arm pain',
    action: 'Call emergency services immediately — heart and lung conditions can mimic shoulder/arm pain.'
  },
  {
    title: 'Leg weakness, unsteady walking, or bowel/bladder changes',
    action: 'Urgent emergency assessment to rule out spinal cord compression in the neck.'
  },
  {
    title: 'Unrelenting night pain, fever, or unexplained weight loss',
    action: 'See a doctor promptly to rule out infection, fracture, or systemic illness.'
  }
];

// Rich clinical notes shown when clicking any structure in 3D
export function getClinicalNote(name, cat, mKey) {
  const n = name.toLowerCase();
  if (n.includes('descending part of right trapezius'))
    return 'Hangs the collarbone and blade from the skull/neck. Gets chronically tight and knotted when serratus anterior and lower trapezius stop sharing the load.';
  if (n.includes('transverse part of right trapezius'))
    return 'Draws the shoulder blade inward toward the spine. Works hard in forced military posture, often over-pinching the outlet.';
  if (n.includes('ascending part of right trapezius'))
    return 'Pulls the inner spine of the blade downward and back, creating smooth upward rotation and taking load off the upper neck.';
  if (n.includes('levator scapulae'))
    return 'Connects C1–C4 neck vertebrae to the top inner corner of the shoulder blade. Causes classic "stiff base of neck" ache when the blade tips forward.';
  if (n.includes('serratus anterior'))
    return 'Wraps from ribs 1–9 around to the underside inner edge of the blade. The #1 muscle that glues the blade flat onto the ribcage.';
  if (n.includes('pectoralis minor'))
    return 'Pulls the coracoid hook forward and down (tipping the blade off the ribs). The brachial plexus and axillary artery run directly underneath it.';
  if (n.includes('scalenus'))
    return 'Neck stabilizers attaching to ribs 1 and 2. The C5–T1 nerve roots emerge right through the gap between anterior and middle scalene — the interscalene triangle.';
  if (n.includes('rhomboid'))
    return 'Reaches from C7–T5 to the inner edge of the blade. Over-squeezing them rigidly pulls the shoulder down and back, narrowing the collarbone gap.';
  if (n.includes('supraspinatus'))
    return 'Top rotator cuff tendon running straight under the acromion roof. Gets pinched during arm elevation above 70° without external rotation or blade upward rotation.';
  if (n.includes('infraspinatus') || n.includes('teres minor') || n.includes('subscapularis'))
    return 'Deep rotator cuff stabilizer that keeps the humeral ball centered in the socket so the arm head does not drift up and pinch.';
  if (n.includes('subclavius'))
    return 'Tiny cushion muscle tucked directly beneath the collarbone. Shields the brachial plexus trunks, though tension here narrows the costoclavicular space.';
  if (n.includes('longus capitis') || n.includes('deep neck flexor'))
    return 'Deep front-of-neck stabilizer running from C3–C6 to the base of the skull. Gentle chin tucks switch it on so overworking scalenes and upper trapezius can let go.';
  if (n.includes('sternocleidomastoid'))
    return 'Thick strap turning and flexing the head forward. Tightens sharply during forward-head desk posture.';
  if (n.includes('flexor retinaculum'))
    return 'Thick fibrous roof of the carpal tunnel at the palm side of the wrist. Compressing the median nerve here causes classic thumb, index, and middle finger tingling.';
  if (n.includes('clavicle'))
    return 'The strut linking the breastbone to the shoulder blade. Dropping or pinching it back lowers its underside straight toward the first rib.';
  if (n.includes('first rib'))
    return 'Forms the hard bony floor of the thoracic outlet. Both the brachial plexus and subclavian artery arch directly over it.';
  if (n.includes('scapula'))
    return 'Floating shoulder blade designed to glide wide, flat, and smoothly upward over the rounded ribcage.';
  if (n.includes('humerus'))
    return 'Upper arm bone. Rotating it outward (thumb out) turns its greater tuberosity clear of the acromion roof during lifting.';
  if (n.includes('ulna'))
    return 'Inner forearm bone forming the elbow hinge. The ulnar nerve wraps right behind its upper inner ridge inside the cubital tunnel — deep elbow bending tightens this groove.';
  if (n.includes('trunk') || n.includes('cord') || n.includes('root'))
    return 'Part of the C5–T1 brachial plexus wiring neck signals to the whole arm and hand. Vulnerable to traction (pulling) and compression (pinching).';
  if (n.includes('median nerve'))
    return 'Carries sensation to the thumb, index, middle, and thumb side of ring finger. Irritated by plexus tension or carpal tunnel pressure.';
  if (n.includes('ulnar nerve'))
    return 'Carries sensation to the ring and little fingers. Commonly tingles when the lower trunk (C8–T1) squeezes under the collarbone or bends hard at the elbow.';
  if (n.includes('radial nerve'))
    return 'Wraps around the back groove of the humerus and supplies wrist/finger extension.';
  if (n.includes('suprascapular nerve'))
    return 'Runs through the upper notch of the shoulder blade to power supraspinatus and infraspinatus. Traction from a drooping blade tugs directly on it.';
  if (n.includes('long thoracic nerve'))
    return 'Runs along the outer ribs to power serratus anterior. Irritation leads to scapular winging.';
  if (n.includes('spinal accessory'))
    return 'Cranial nerve XI powering trapezius and sternocleidomastoid.';
  if (n.includes('subclavian') || n.includes('axillary'))
    return 'Main blood vessel running right alongside the brachial plexus through the interscalene and costoclavicular tunnels.';
  if (cat === 'brain')
    return 'Opposite-side brain region receiving right-arm touch/pain signals (S1 cortex) and sending motor commands down the spinal cord (M1 cortex).';
  if (cat === 'bone' || cat === 'boneL')
    return 'Real BodyParts3D 4.0 skeletal structure contributing to joint mechanics and bony outlet clearance.';
  if (cat === 'vessel')
    return 'Major blood vessel supplying or draining the shoulder girdle, arm, and hand.';
  if (mKey === 'delt')
    return 'Outer shoulder cap lifting the arm. Takes heavy leverage torque above 45° elevation.';
  return 'Real BodyParts3D 4.0 anatomical structure driven by the live 10-bone biomechanical rig.';
}

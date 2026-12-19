// data.js: clinical posture presets, camera views, labels, and anatomical glossary.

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
//   neckSide: lateral neck bend (+ bends away to left, stretching right brachial plexus!)
export const PRESETS = {
  off: {
    id: 'off',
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
    short: 'Blade set flat',
    title: 'Blade set flat on the ribs (neutral)',
    badge: 'Balanced · low nerve stress',
    tone: 'good',
    pose: { elev: 1.5, prot: 0, ir: 0, tilt: -1, ur: 2, abd: 5, flex: 0, rot: 4, elbow: 12, neckFlex: 0, neckSide: 0 },
    summary: 'Serratus anterior wraps the shoulder blade smoothly against the ribcage. Middle and lower trapezius share the load underneath.',
    pinchWhy: 'Upper trapezius, levator, and scalenes can let go. Both the costoclavicular gap under the collarbone and the subacromial space stay open, so nerves have slack.',
    tip: 'Think "blade wide and heavy on the ribs" — not jammed back and down.'
  },
  forced: {
    id: 'forced',
    short: 'Forced back & down',
    title: 'Forced back and down (costoclavicular pinch)',
    badge: 'Costoclavicular squeeze!',
    tone: 'danger',
    pose: { elev: -10.5, prot: -16, ir: -6, tilt: -5, ur: -4, abd: 4, flex: -8, rot: 12, elbow: 18, neckFlex: -3, neckSide: 0 },
    summary: 'Pinching the shoulders hard back and down slams the collarbone downward toward the first rib.',
    pinchWhy: 'The brachial plexus trunks and subclavian artery squeeze directly between the collarbone and first rib. Stiff "military good posture" often triggers pins and needles down the ring and little fingers.',
    tip: 'Let the shoulders float slightly up (10–20% shrug) and wide instead of pinning them down.'
  },
  overhead: {
    id: 'overhead',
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
    short: 'Side bend + reach',
    title: 'Head bent away + arm down (max nerve tension)',
    badge: 'Severe brachial plexus traction',
    tone: 'danger',
    pose: { elev: -7.5, prot: 6, ir: 6, tilt: 8, ur: -5, abd: 22, flex: -12, rot: -15, elbow: 10, neckFlex: 8, neckSide: 22 },
    summary: 'Tilting the head away from a depressed, slightly pulled-back shoulder pulls the two ends of the brachial plexus straight apart.',
    pinchWhy: 'This is the exact nerve-tension test position: interscalene stretch meets traction across the first rib and costoclavicular tunnel, firing tingling into the forearm and hand.',
    tip: 'Avoid carrying heavy bags on one side or holding a phone between ear and shoulder.'
  }
};

export const VIEWS = {
  back:   { label: 'Back',   pos: [-16, 4, -74],    target: [-9.5, -5.5, -1] },
  outlet: { label: 'Outlet', pos: [-14, 1.5, 24],   target: [-6.5, -2.5, 4.2] },
  front:  { label: 'Front',  pos: [-17, 2, 74],     target: [-10, -4.5, 3] },
  side:   { label: 'Side',   pos: [-74, 2, 14],     target: [-8.5, -4, 1.5] },
  arm:    { label: 'Arm',    pos: [-68, -22, 70],   target: [-17, -34, 4] },
  brain:  { label: 'Full',   pos: [-30, 14, 134],   target: [-8, -14, 2] }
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
export const LABELS = [
  { id: 'upperTrap', part: 'Descending part of right trapezius', name: 'Upper trapezius', layer: 'muscles', normal: [-0.35, 0.55, -0.75], mKey: 'upperTrap' },
  { id: 'levator',   part: 'Right levator scapulae',             name: 'Levator scapulae', layer: 'muscles', normal: [-0.78, 0.25, -0.58], mKey: 'levator' },
  { id: 'serratus',  part: 'Right serratus anterior',            name: 'Serratus anterior', layer: 'muscles', normal: [-0.95, -0.05, 0.3], mKey: 'serratus' },
  { id: 'lowerTrap', part: 'Ascending part of right trapezius',  name: 'Lower trapezius', layer: 'muscles', normal: [0.05, -0.25, -0.96], mKey: 'lowerTrap' },
  { id: 'rhomboids', part: 'Right rhomboid major',               name: 'Rhomboids', layer: 'muscles', normal: [0.15, 0.05, -0.98], mKey: 'rhomboids' },
  { id: 'pecMinor',  part: 'Right pectoralis minor',             name: 'Pectoralis minor', layer: 'muscles', normal: [-0.25, 0.05, 0.96], mKey: 'pecMinor' },
  { id: 'scalenes',  part: 'Right scalenus anterior',            name: 'Scalenes', layer: 'muscles', normal: [-0.55, 0.25, 0.80], mKey: 'scalenes' },
  { id: 'cuff',      part: 'Right supraspinatus',                name: 'Supraspinatus', layer: 'muscles', normal: [-0.35, 0.72, -0.58], mKey: 'cuff' },
  { id: 'clav',      part: 'Right clavicle',                     name: 'Collarbone', layer: 'bones', normal: [0.0, 0.55, 0.84], role: 'cc' },
  { id: 'rib1',      part: 'Right first rib',                    name: 'First rib', layer: 'bones', normal: [-0.3, 0.35, 0.88], role: 'rib1' },
  { id: 'scap',      part: 'Right scapula',                      name: 'Shoulder blade', layer: 'bones', normal: [-0.2, -0.05, -0.98], role: 'scap' },
  { id: 'ut',        part: 'Upper trunk',                        name: 'Brachial plexus', layer: 'nerves', normal: [-0.55, 0.25, 0.8], role: 'plexus' },
  { id: 'median',    part: 'Median nerve',                       name: 'Median nerve', layer: 'nerves', normal: [-0.5, 0, 0.86], staticText: 'thumb, index, middle' },
  { id: 'ulnar',     part: 'Ulnar nerve',                        name: 'Ulnar nerve', layer: 'nerves', normal: [-0.1, 0, 0.98], staticText: 'ring & little finger' },
  { id: 'radial',    part: 'Radial nerve',                       name: 'Radial nerve', layer: 'nerves', normal: [-0.9, 0, -0.4], staticText: 'back of wrist & hand' },
  { id: 's1',        part: 'Left postcentral gyrus',             name: 'Sensory cortex (S1)', layer: 'brain', normal: [0.2, 0.6, 0.75], staticText: 'feels touch & tingling' }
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
  if (n.includes('sternocleidomastoid'))
    return 'Thick strap turning and flexing the head forward. Tightens sharply during forward-head desk posture.';
  if (n.includes('clavicle'))
    return 'The strut linking the breastbone to the shoulder blade. Dropping or pinching it back lowers its underside straight toward the first rib.';
  if (n.includes('first rib'))
    return 'Forms the hard bony floor of the thoracic outlet. Both the brachial plexus and subclavian artery arch directly over it.';
  if (n.includes('scapula'))
    return 'Floating shoulder blade designed to glide wide, flat, and smoothly upward over the rounded ribcage.';
  if (n.includes('humerus'))
    return 'Upper arm bone. Rotating it outward (thumb out) turns its greater tuberosity clear of the acromion roof during lifting.';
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
  return 'Real BodyParts3D 4.0 anatomical structure driven by the live 9-bone biomechanical rig.';
}

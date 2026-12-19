# Stream through the BodyParts3D zip (entries use data descriptors), keep the parts the model needs.
# Usage: python3 -I bp3d_extract.py <zip> <out.npz>
import sys, struct, zlib, re, json
import numpy as np

zp, outp = sys.argv[1], sys.argv[2]
W = lambda *k: re.compile(r'\b(' + '|'.join(k) + r')', re.I)
BONE = W('vertebra', 'atlas$', 'axis$', 'rib$', 'costal cartilage', 'manubrium', 'body of sternum', 'xiphoid', 'clavicle',
         'scapula', 'humerus', 'radius$', 'ulna$', 'scaphoid', 'lunate', 'triquetr', 'pisiform', 'trapezium', 'trapezoid',
         'capitate', 'hamate', 'metacarpal', 'phalanx', 'intervertebral dis', 'occipital bone', 'parietal bone',
         'temporal bone', 'frontal bone', 'sphenoid', 'mandible', 'maxilla', 'zygomatic bone', 'nasal bone', 'hyoid')
MUSC = W('trapezius', 'levator scapulae', 'rhomboid', 'serratus anterior', 'pectoralis', 'subclavius', 'scalenus',
         'sternocleidomastoid', 'deltoid', 'supraspinatus', 'infraspinatus', 'teres', 'subscapularis', 'latissimus',
         'coracobrachialis', 'biceps brachii', 'brachialis', 'triceps', 'anconeus', 'brachioradialis', 'pronator',
         'supinator', 'flexor', 'extensor', 'palmaris', 'abductor pollicis', 'adductor pollicis', 'opponens',
         'interosse', 'lumbrical', 'abductor digiti minimi', 'splenius', 'semispinalis', 'omohyoid', 'longus colli',
         'longus capitis', 'iliocostalis cervicis', 'iliocostalis thoracis', 'longissimus cervicis', 'longissimus capitis',
         'longissimus thoracis', 'spinalis', 'multifidus', 'intercostal')
VESS = W('subclavian', 'axillary', 'brachial', 'radial artery', 'ulnar artery', 'vertebral artery', 'common carotid',
         'internal jugular', 'external jugular', 'brachiocephalic', 'cephalic vein', 'basilic', 'median cubital',
         'median antebrachial', 'palmar arch', 'thoraco-acromial', 'suprascapular', 'dorsal scapular', 'transverse cervical',
         'circumflex', 'subscapular', 'thoracodorsal', 'lateral thoracic', 'internal thoracic', 'arch of aorta',
         'ascending aorta', 'superior vena cava', 'radial vein', 'ulnar vein')
BRAIN = W('brain', 'cerebr', 'cerebell', 'pons', 'medulla oblongata', 'midbrain', 'thalam', 'gyrus', 'lobe of',
          'insula', 'occipital lobe', 'parietal lobule', 'cuneus', 'precuneus', 'corpus callosum', 'hippocamp', 'putamen', 'caudate', 'spinal cord', 'mesencephalon')
LEG = W('hallucis', 'toe', 'foot', 'pedis', 'tibial', 'fibular', 'peroneus', 'plantar', 'femor', 'glute', 'leg',
        'popliteus', 'gastrocnemius', 'soleus', 'digitorum longus', 'digitorum brevis', 'adductor (longus|brevis|magnus|minimus|hallucis)',
        'sartorius', 'gracilis', 'iliacus', 'psoas', 'pectineus', 'obturator', 'gemell', 'piriformis', 'tensor', 'vastus',
        'semitendinosus', 'semimembranosus', 'tarsal', 'tibia', 'fibula', 'patella', 'femur', 'talus', 'calcane', 'cuneiform',
        'cuboid', 'navicular', 'abdominis', 'oblique', 'quadratus lumborum', 'cremaster', 'pelvi', 'perine', 'anal', 'coccyg')
ARM = W('humerus', 'metacarpal', 'radius$', 'ulna$', 'carp', 'scaphoid', 'lunate', 'triquetr', 'pisiform', 'trapezium', 'trapezoid',
        'capitate', 'hamate', 'phalanx', 'biceps', 'brachialis', 'triceps', 'anconeus', 'brachioradialis', 'pronator',
        'supinator', 'flexor', 'extensor', 'palmaris', 'pollicis', 'opponens', 'interosse', 'lumbrical', 'digiti',
        'brachial', 'radial', 'ulnar', 'basilic', 'cephalic', 'median cubital', 'antebrachial', 'palmar')

def classify(name, lo, hi):
    n = name.lower(); cz = (lo[2] + hi[2]) / 2
    left, right = ' left' in ' ' + n, ' right' in ' ' + n
    if n == 'skin': return 'skin'
    if re.search(r'liver|hepatic|thymus|tentorium|gland|biliary', n): return None
    vess = re.search(r'arter|vein|vena|aorta|arch of', n)
    if BRAIN.search(n) and not vess and not re.search(r'sinus|aqueduct|canal|ventricle|plexus|nerve|ganglion', n): return 'brain'
    if left: return 'boneL' if (not vess and BONE.search(n) and re.search(r'\brib|costal|clavicle|scapula$', n)) else None
    if LEG.search(n): return None
    arm = bool(ARM.search(n))
    if (not arm and cz < 1000) or cz < 550: return None
    if vess: return 'vessel' if (VESS.search(n) or arm) else None
    if MUSC.search(n) and right: return 'muscle'
    if BONE.search(n): return 'bone'
    return None

def entries(path):
    f = open(path, 'rb'); pos = 0
    while True:
        f.seek(pos); h = f.read(30)
        if len(h) < 30 or h[:4] != b'PK\x03\x04': return
        _, flag, meth, _, _, _, csz, _, nl, el = struct.unpack('<HHHHHIIIHH', h[4:30])
        name = f.read(nl).decode(); f.read(el); start = f.tell()
        if meth == 0 and csz == 0 and name.endswith('/'): pos = start; continue
        dz = zlib.decompressobj(-15); out = []; f.seek(start)
        try:
            while not dz.eof:
                b = f.read(1 << 18)
                if not b: return
                out.append(dz.decompress(b))
        except zlib.error: return
        used = f.tell() - len(dz.unused_data) - start
        pos = start + used + (16 if flag & 8 else 0)
        yield name, b''.join(out)

keep, meta, stats, brainnames = {}, [], {}, []
for fn, data in entries(zp):
    if not fn.endswith('.obj'): continue
    head = data[:1500].decode('utf8', 'replace')
    m = re.search(r'English name\s*:\s*(.+)', head); b = re.search(r'Bounds\(mm\): \(([^)]*)\)-\(([^)]*)\)', head)
    if not m or not b: continue
    name = m.group(1).strip(); lo = [float(v) for v in b.group(1).split(',')]; hi = [float(v) for v in b.group(2).split(',')]
    cat = classify(name, lo, hi)
    if cat == 'brain': brainnames.append(name)
    if not cat: continue
    txt = data.decode('utf8', 'replace').split('\n')
    V = np.array([l.split()[1:4] for l in txt if l.startswith('v ')], dtype=np.float32)
    F = np.array([[int(t.split('/')[0]) - 1 for t in l.split()[1:4]] for l in txt if l.startswith('f ')], dtype=np.int32)
    key = fn.split('/')[-1][:-4]
    keep[key + '_v'] = V; keep[key + '_f'] = F
    meta.append({'id': key, 'name': name, 'cat': cat, 'lo': lo, 'hi': hi, 'nv': len(V), 'nf': len(F)})
    stats[cat] = stats.get(cat, 0) + len(F)

np.savez_compressed(outp, **keep)
json.dump(meta, open(outp[:-4] + '.json', 'w'))
print('parts', len(meta), 'triangles by category', stats)
print('brain-like names:', sorted(set(brainnames))[:80])
for k in ('right scapula', 'right clavicle', 'right humerus', 'skin', 'first thoracic vertebra'):
    for p in meta:
        if p['name'].lower() == k: print(k, [round(v) for v in p['lo']], [round(v) for v in p['hi']])

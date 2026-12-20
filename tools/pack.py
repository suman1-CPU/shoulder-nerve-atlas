# pack.py: BodyParts3D parts -> one binary + manifest, with skin weights, nerves, spinal cord and signal/blood paths.
# Usage: python3 -I pack.py <parts.npz> <outdir>
import sys, json, re, numpy as np
from scipy.spatial import cKDTree
src, outdir = sys.argv[1], sys.argv[2]
Z = np.load(src); META = json.load(open(src[:-4] + '.json'))
lo = lambda s: s.lower()
scap = next(p for p in META if lo(p['name']) == 'right scapula')
sx = -1.0 if (scap['lo'][0] + scap['hi'][0]) / 2 > 0 else 1.0
conv = lambda V: np.stack([sx * V[:, 0], V[:, 2], -V[:, 1]], 1) / 10.0
O = conv(Z[next(p for p in META if lo(p['name']) == 'first thoracic vertebra')['id'] + '_v']).mean(0)

def cluster(V, F, cell):
    q = np.floor(V / cell).astype(np.int64)
    _, inv, cnt = np.unique(q, axis=0, return_inverse=True, return_counts=True); inv = inv.ravel()
    NV = np.zeros((len(cnt), 3)); np.add.at(NV, inv, V); NV /= cnt[:, None]
    G = inv[F]; G = G[(G[:, 0] != G[:, 1]) & (G[:, 1] != G[:, 2]) & (G[:, 0] != G[:, 2])]
    _, u = np.unique(np.sort(G, 1), axis=0, return_index=True); G = G[np.sort(u)]
    used = np.unique(G); rm = -np.ones(len(NV), np.int64); rm[used] = np.arange(len(used))
    return NV[used].astype(np.float32), rm[G]

CELL = {'brain': .3, 'muscle': .17, 'skin': .28, 'vessel': .1, 'bone': .1, 'boneL': .3}
parts = []; seen = set()
for p in META:
    if p['name'] in seen: continue
    seen.add(p['name'])
    V = conv(Z[p['id'] + '_v']) - O; F = Z[p['id'] + '_f'].astype(np.int64)
    if sx < 0: F = F[:, [0, 2, 1]]
    if len(F) > 500: V, F = cluster(V, F, CELL[p['cat']])
    parts.append(dict(name=p['name'], cat=p['cat'], V=V.astype(np.float32), F=F))

def find(*subs, cat=None, exact=None):
    for p in parts:
        n = lo(p['name'])
        if (exact and n == exact) or (not exact and all(s in n for s in subs)):
            if cat is None or p['cat'] == cat: return p
    raise KeyError(' '.join(subs) or exact)
Vn = lambda *s, **k: find(*s, **k)['V']
cen = lambda *s, **k: Vn(*s, **k).mean(0)
def ext(V, ax, sg, fr=.06):
    v = V[:, ax] * sg; return V[v >= np.quantile(v, 1 - fr)].mean(0)
def near(V, p): return V[np.argmin(((V - p) ** 2).sum(1))]
A = lambda *v: np.array(v, float)

# bone groups: 0 fixed, 1 clavicle, 2 scapula, 3 humerus, 4 forearm and hand
FORE = re.compile(r'radius$|ulna$|scaphoid|lunate|triquetr|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal|phalanx')
def group(p):
    n = lo(p['name'])
    if p['cat'] not in ('bone',) or 'right' not in n: return 0
    if 'clavicle' in n: return 1
    if 'scapula' in n: return 2
    if 'humerus' in n: return 3
    if FORE.search(n): return 4
    return 0
for p in parts: p['g'] = group(p) if p['cat'] in ('bone', 'boneL') else -1
trees = [cKDTree(np.vstack([p['V'] for p in parts if p['g'] == g])) for g in range(5)]
def weights(V):
    D = np.stack([trees[g].query(V)[0] for g in range(5)], 1)
    W = 1.0 / (D ** 4 + .05); W[:, 1:] *= (D[:, 1:] < 9)
    idx = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, idx, 1); w /= w.sum(1, keepdims=True)
    return idx.astype(np.uint8), np.round(w * 255).astype(np.uint8)

# skin: keep ONLY the outer manifold connected shell (signed_vol > 0), drop inner wall before clustering!
def keep_outer_shell(V, F):
    from collections import deque
    n = len(V); nf = len(F)
    adj = [[] for _ in range(n)]
    for fi in range(nf):
        a, b, c = int(F[fi, 0]), int(F[fi, 1]), int(F[fi, 2])
        adj[a].append(fi); adj[b].append(fi); adj[c].append(fi)
    seen = np.zeros(nf, dtype=bool)
    best_vol, best_tris = -1.0, None
    for s in range(nf):
        if seen[s]: continue
        q = deque([s]); seen[s] = True; comp = [s]
        while q:
            fi = q.popleft()
            for v in F[fi]:
                for nb in adj[int(v)]:
                    if not seen[nb]:
                        seen[nb] = True; q.append(nb); comp.append(nb)
        if len(comp) < 500: continue
        Fc = F[comp]
        t = V[Fc]
        vol = float(np.sum(np.cross(t[:, 0], t[:, 1]) * t[:, 2]) / 6.0)
        if vol > best_vol:
            best_vol = vol; best_tris = Fc
    print('skin outer shell vol:', round(best_vol, 1), 'tris:', len(best_tris), 'from', nf)
    used = np.unique(best_tris); rm = -np.ones(n, np.int64); rm[used] = np.arange(len(used))
    return V[used].astype(np.float32), rm[best_tris]

for p in parts:
    if p['cat'] == 'skin':
        # Re-read unclustered raw skin to strip inner shell BEFORE voxel clustering!
        raw_sk = next(m for m in META if lo(m['name']) == 'skin')
        Vs = conv(Z[raw_sk['id'] + '_v']) - O; Fs = Z[raw_sk['id'] + '_f'].astype(np.int64)
        if sx < 0: Fs = Fs[:, [0, 2, 1]]
        Vs, Fs = keep_outer_shell(Vs, Fs)
        Vs, Fs = cluster(Vs, Fs, CELL['skin'])
        p['V'], p['F'] = Vs, Fs

# skin: keep the right upper quadrant and the arm
sk = find(exact='skin'); C = sk['V'][sk['F']].mean(1)
armT = cKDTree(np.vstack([p['V'] for p in parts if p['g'] in (3, 4)]))
keepF = ((C[:, 0] < 5) & (C[:, 1] > -38) & (C[:, 1] < 11)) | (armT.query(C)[0] < 4.5)
F = sk['F'][keepF]; used = np.unique(F); rm = -np.ones(len(sk['V']), np.int64); rm[used] = np.arange(len(used))
sk['V'], sk['F'] = sk['V'][used], rm[F]

# ---------------- landmarks ----------------
def cline(V, k=12, key=None):
    c = V.mean(0); a = np.linalg.svd(V - c, full_matrices=False)[2][0]; t = (V - c) @ a
    e = np.linspace(t.min(), t.max(), k + 1)
    P = np.array([V[(t >= e[i]) & (t <= e[i + 1])].mean(0) for i in range(k) if ((t >= e[i]) & (t <= e[i + 1])).sum() > 2])
    return P
def orient(P, start):
    return P if np.linalg.norm(P[0] - start) <= np.linalg.norm(P[-1] - start) else P[::-1]
def at(P, f):
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; s = f * L[-1]
    i = min(len(P) - 2, np.searchsorted(L, s) - 1 if s > 0 else 0); u = (s - L[i]) / max(1e-9, L[i + 1] - L[i])
    return P[i] + (P[i + 1] - P[i]) * u

VN = ['atlas', 'axis', 'third cervical vertebra', 'fourth cervical vertebra', 'fifth cervical vertebra', 'sixth cervical vertebra',
      'seventh cervical vertebra', 'first thoracic vertebra', 'second thoracic vertebra', 'third thoracic vertebra',
      'fourth thoracic vertebra', 'fifth thoracic vertebra', 'sixth thoracic vertebra']
def canal(V):
    m = V[np.abs(V[:, 0]) < .35]; z = np.sort(m[:, 2]); g = np.diff(z)
    k = np.argmax(g); zc = (z[k] + z[k + 1]) / 2
    return A(0, m[m[:, 2] > zc, 1].mean(), zc)
CAN = [canal(Vn(exact=n)) for n in VN]
def foramen(i, j, dx=-1.9, dz=.45):
    c = (CAN[i] + CAN[j]) / 2; return c + A(dx, 0, dz)
F5, F6, F7, F8, F9 = foramen(3, 4), foramen(4, 5), foramen(5, 6), foramen(6, 7), foramen(7, 8, -1.8, .3)
SA, SM = Vn('right scalenus anterior'), Vn('right scalenus medius')
def slab(V, y, h=1.0):
    m = V[np.abs(V[:, 1] - y) < h]; return m.mean(0) if len(m) else near(V, A(V[:, 0].mean(), y, V[:, 2].mean()))
gap = lambda y: (slab(SA, y) + slab(SM, y)) / 2
R1 = Vn('right first rib'); CLV = Vn('right clavicle'); SCP = Vn('right scapula'); HUM = Vn('right humerus')
SC, AC = ext(CLV, 0, 1), ext(CLV, 0, -1)
LTp = gap(F9[1]) + A(-.8, -.3, 0)
cross = near(R1, LTp + A(-1.0, -1.5, .3)) + A(0, .6, 0)
cm = near(CLV, SC + .42 * (AC - SC)); cl = CLV[np.linalg.norm(CLV - cm, axis=1) < 1.3]; cl = cl[np.argmin(cl[:, 1])]
rb = R1[np.argmin((R1[:, 0] - cl[0]) ** 2 + (R1[:, 2] - cl[2]) ** 2)]; CC = (cl + rb) / 2
CT = ext(SCP, 2, 1, .02)
hd = HUM[HUM[:, 1] > np.quantile(HUM[:, 1], .9)]
Am = np.c_[2 * hd, np.ones(len(hd))]; sol = np.linalg.lstsq(Am, (hd ** 2).sum(1), rcond=None)[0]; GH = sol[:3]
db = HUM[HUM[:, 1] < np.quantile(HUM[:, 1], .07)]; ME, LE = db[np.argmax(db[:, 0])], db[np.argmin(db[:, 0])]
EL = (ME + LE) / 2; ELax = (ME - LE) / np.linalg.norm(ME - LE)
HC = orient(cline(HUM, 14), GH)
AXA = orient(cline(Vn('right axillary artery'), 10), CC)
BRA = orient(cline(Vn('right brachial artery'), 14), GH)
RA = orient(cline(Vn('right radial artery'), 12), EL); UA = orient(cline(Vn('right ulnar artery'), 12), EL)
tip = lambda f: ext(Vn('distal phalanx', f), 1, -1, .1)
TIPS = {f: tip(f) for f in ('thumb', 'index', 'middle', 'ring', 'little')}
PIS = cen('right pisiform'); TRAP = cen('right trapezium'); HAM = cen('right hamate'); SCA = cen('right scaphoid')
CTn = (PIS + TRAP + HAM + SCA) / 4 + A(0, 0, .7)
RST = ext(Vn('right radius'), 1, -1, .05)
UTp, MTp = gap(F6[1] - 1.4) + A(-1.0, -.8, 0), gap(F7[1] - 1.4) + A(-1.0, -.8, 0)
med = Vn('medulla oblongata'); MB = ext(med, 1, -1, .04)

def hand_area(name):
    V = Vn(exact=name); y0, y1 = np.quantile(V[:, 1], [.35, .65]); m = V[(V[:, 1] > y0) & (V[:, 1] < y1)]
    return m[m[:, 0] > np.quantile(m[:, 0], .7)].mean(0)
S1, M1, THL = hand_area('left postcentral gyrus'), hand_area('left precentral gyrus'), cen(exact='left thalamus')
PONS, MID = cen(exact='pons'), cen(exact='midbrain'); MED = med.mean(0)

# ---------------- nerves ----------------
def smooth(P, n):
    P = np.asarray(P, float)
    if len(P) == 2: P = np.vstack([P[0], P.mean(0), P[1]])
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); s = len(P) - 1; out = []
    for i in range(n + 1):
        t = i / n * s; k = min(s - 1, int(t)); u = t - k; p0, p1, p2, p3 = Q[k:k + 4]
        out.append(.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3))
    return np.array(out)
def tube(P, r, m=10, side=(0., 0., 1.)):
    L = np.linalg.norm(np.diff(np.asarray(P, float), axis=0), axis=1).sum(); n = max(8, int(L / .3))
    C = smooth(P, n); T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    N = np.zeros_like(C); v = np.cross(T[0], side)
    if np.linalg.norm(v) < 1e-3: v = np.cross(T[0], [1, 0, 0])
    N[0] = v / np.linalg.norm(v)
    for i in range(1, len(C)):
        v = N[i - 1] - (N[i - 1] @ T[i]) * T[i]; N[i] = v / (np.linalg.norm(v) + 1e-9)
    B = np.cross(T, N); a = np.linspace(0, 2 * np.pi, m, endpoint=False); u = np.linspace(0, 1, len(C))
    rr = np.array([r(x) if callable(r) else r for x in u])
    V = (C[:, None] + rr[:, None, None] * (np.cos(a)[None, :, None] * N[:, None] + np.sin(a)[None, :, None] * B[:, None])).reshape(-1, 3)
    i = np.arange(len(C) - 1)[:, None] * m; j = np.arange(m)[None]; a0 = i + j; a1 = i + (j + 1) % m
    F = np.stack([np.stack([a0, a1, a0 + m], -1), np.stack([a1, a1 + m, a0 + m], -1)], 2).reshape(-1, 3)
    c0, c1, k = len(V), len(V) + 1, (len(C) - 1) * m
    cap = [[c0, (jj + 1) % m, jj] for jj in range(m)] + [[c1, k + jj, k + (jj + 1) % m] for jj in range(m)]
    return np.vstack([V, C[0], C[-1]]).astype(np.float32), np.vstack([F, cap]).astype(np.int64), C
NERV, CL = [], {}
def nerve(name, P, r=.22, cat='nerve', info=''):
    V, F, C = tube(P, r); NERV.append(dict(name=name, cat=cat, V=V, F=F, g=-1, info=info)); CL[name] = C; return C
taper = lambda a, b: (lambda u: a + (b - a) * u)
ROOTS = {'C5': F5, 'C6': F6, 'C7': F7, 'C8': F8, 'T1': F9}
nerve('C5 root', [F5, F5 + A(-1.2, -.5, .4), UTp], .26)
nerve('C6 root', [F6, F6 + A(-1.2, -.4, .4), UTp], .28)
nerve('C7 root', [F7, F7 + A(-1.2, -.3, .3), MTp], .28)
nerve('C8 root', [F8, F8 + A(-1.2, -.3, .2), LTp], .27)
nerve('T1 root', [F9, F9 + A(-1.0, .3, .2), LTp], .24)
nerve('Upper trunk', [UTp, cross + A(0, 1.6, 0), CC + A(0, .5, 0)], .34)
nerve('Middle trunk', [MTp, cross + A(0, 1.0, 0), CC], .3)
nerve('Lower trunk', [LTp, cross + A(0, .4, -.3), CC + A(0, -.4, -.3)], .32)
ax = AXA[2:8]
LCc = nerve('Lateral cord', [CC + A(-.3, .4, 0)] + [p + A(-.8, .3, .2) for p in ax], .3)
MCc = nerve('Medial cord', [CC + A(.2, -.5, -.2)] + [p + A(.7, -.6, -.2) for p in ax], .3)
PCc = nerve('Posterior cord', [CC + A(0, 0, -.5)] + [p + A(0, -.2, -.9) for p in ax], .32)
J = AXA[8] + A(0, 0, .7)
nerve('Lateral root of median nerve', [LCc[-1], J], .22); nerve('Medial root of median nerve', [MCc[-1], J], .22)
nb = len(BRA)
medP = [J] + [b + A(-.6 + 1.2 * i / (nb - 1), 0, .45) for i, b in enumerate(BRA)] + [BRA[-1] + A(.5, -.8, .3)] + \
       [(at(RA, f) + at(UA, f)) / 2 + A(0, 0, -.3) for f in (.2, .4, .6, .8)] + [CTn]
MEDc = nerve('Median nerve', medP, taper(.3, .22))
for f in ('thumb', 'index', 'middle'): CL['dig_' + f] = nerve('Median digital nerve, ' + f, [CTn, CTn + (TIPS[f] - CTn) * .45 + A(0, 0, .5), TIPS[f] + A(0, .2, .35)], .1)
nerve('Median digital nerve, ring (thumb side)', [CTn, CTn + (TIPS['ring'] - CTn) * .45 + A(0, 0, .5), TIPS['ring'] + A(-.2, .2, .35)], .09)
ulP = [MCc[-1]] + [b + A(1.0, 0, -.2) for b in BRA[:nb // 2]] + [ME + A(0, 2.5, -1.0), ME + A(0, 0, -.8), ME + A(-.3, -2, -.5)] + \
      [at(UA, f) + A(.4, 0, -.1) for f in (.3, .5, .7, .85)] + [PIS + A(-.5, 0, .5)]
ULc = nerve('Ulnar nerve', ulP, taper(.28, .2))
for f in ('ring', 'little'): nerve('Ulnar digital nerve, ' + f, [ulP[-1], ulP[-1] + (TIPS[f] - ulP[-1]) * .45 + A(0, 0, .45), TIPS[f] + A(0, .2, .35)], .09)
radP = [PCc[-1], AXA[9] + A(0, -1, -1.0)] + [at(HC, f) + o for f, o in ((.3, A(.6, 0, -1.4)), (.42, A(0, 0, -1.6)), (.54, A(-.8, 0, -1.3)), (.64, A(-1.4, 0, -.4)))] + \
       [LE + A(-.2, 2.0, .9), LE + A(.2, -1.0, 1.2)]
RADc = nerve('Radial nerve', radP, .27)
MC12 = (cen('right first metacarpal') + cen('right second metacarpal')) / 2
nerve('Superficial branch of radial nerve', [radP[-1]] + [at(RA, f) + A(-.6, 0, 0) for f in (.15, .45, .75)] + [RST + A(-.3, -1.2, -.6), MC12 + A(0, 0, -.8)], .12)
nerve('Deep branch of radial nerve (posterior interosseous)', [radP[-1], cen('right supinator')] + [(at(RA, f) + at(UA, f)) / 2 + A(0, 0, -1.0) for f in (.35, .6)], .15)
bic = (cen('long head of right biceps') + cen('short head of right biceps')) / 2
nerve('Musculocutaneous nerve', [LCc[-1], cen('right coracobrachialis'), (bic + cen('right brachialis')) / 2, BRA[-1] + A(-1.5, 0, .6), at(RA, .35) + A(-1.0, 0, .3), at(RA, .65) + A(-1.2, 0, .3)], .2)
nerve('Axillary nerve', [PCc[-1], GH + A(.3, -3.8, -1.8), GH + A(-1.2, -4.2, -2.2), GH + A(-2.6, -3.6, -1.0)], .22)
ribs = ['second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
nerve('Long thoracic nerve', [F6 + A(-.8, -.3, -.6), slab(SM, F8[1] - 1.5)] + [ext(Vn('right ' + r + ' rib'), 0, -1, .04) + A(-.5, 0, 0) for r in ribs], .16)
mb = [SCP[SCP[:, 0] > np.quantile(SCP[:, 0], .9)]]; mb = mb[0][np.argsort(-mb[0][:, 1])]
nerve('Dorsal scapular nerve', [F5 + A(-.8, 0, -.5), slab(SM, F6[1] - 1)] + [mb[int(i)] + A(.6, 0, -.3) for i in np.linspace(0, len(mb) - 1, 5)], .14)
sn = SCP[np.abs(SCP[:, 0] - (CT[0] + 1.0)) < .6]; notch = sn[np.argmax(sn[:, 1])] + A(0, .3, 0)
nerve('Suprascapular nerve', [UTp, UTp + A(-1.5, -.5, -2.0), notch, near(SCP, cen('right supraspinatus')) + A(0, .3, -.3),
      near(SCP, GH + A(.8, -.5, -1.5)) + A(0, 0, -.3), near(SCP, cen('right infraspinatus')) + A(0, 0, -.3)], .18)
utr = Vn('descending part of right trapezius'); scm = cen('right sternocleidomastoid')
xi0 = CAN[0] + A(-2.8, 2.0, 1.5)
nerve('Spinal accessory nerve (cranial nerve XI)', [xi0, scm + A(0, 0, -.8), (scm + utr.mean(0)) / 2 + A(-.5, -1, 0)] +
      [near(utr, A(-4 - k, 2 - 3 * k, -3)) + A(0, 0, .5) for k in range(3)], .14)
sa_f = SA[np.argsort(-SA[:, 1])]; saf = [sa_f[int(i)] for i in np.linspace(0, len(sa_f) - 1, 4)]
nerve('Phrenic nerve', [F5 + A(-.6, .6, .6)] + [p + A(.3, 0, .5) for p in saf] + [A(-3.5, -12, 3.5), A(-4.5, -20, 3)], .12)
nerve('Lateral pectoral nerve', [LCc[2], cen('clavicular part of right pectoralis major') + A(0, 0, -.6)], .12)
nerve('Medial pectoral nerve', [MCc[3], cen('right pectoralis minor'), cen('sternocostal part of right pectoralis major') + A(0, 0, -.8)], .12)
tm = cen('right teres major'); nerve('Thoracodorsal nerve', [PCc[-1], AXA[9] + A(1, -3, -2), tm + A(1.5, -3, .5), tm + A(2.5, -9, 1.5)], .13)
nerve('Upper subscapular nerve', [PCc[2], cen('right subscapularis')], .1)
nerve('Lower subscapular nerve', [PCc[-1], cen('right teres major')], .1)
nerve('Medial cutaneous nerve of forearm', [MCc[-1]] + [b + A(1.3, 0, .3) for b in BRA[::3]] + [ME + A(1.0, 0, 1.0), at(UA, .5) + A(1.2, 0, .6)], .09)
nerve('Nerve to subclavius', [UTp, cen('right subclavius')], .08)

# spinal cord, roots and ganglia (no cord in BodyParts3D: built along the vertebral canal)
cordP = [MB] + sorted(CAN, key=lambda c: -c[1])
cy = np.array([c[1] for c in cordP])
def cord_r(u):
    y = cy[0] + (cy[-1] - cy[0]) * u; return .48 + .17 * np.exp(-((y - F7[1]) / 4.5) ** 2)
V, F, Cc = tube(cordP, cord_r, m=14, side=(1., 0, 0)); NERV.append(dict(name='Spinal cord', cat='cord', V=V, F=F, g=-1)); CL['cord'] = Cc
for k, Fk in ROOTS.items():
    c = Fk - A(-1.9, 0, .45) if k != 'T1' else Fk - A(-1.8, 0, .3)
    drg = Fk + A(.55, 0, -.1)
    nerve(k + ' dorsal root', [c + A(-.42, .5, -.25), (c + drg) / 2 + A(0, .2, -.2), drg], .1, 'cord')
    nerve(k + ' ventral root', [c + A(-.42, .5, .25), (c + Fk) / 2 + A(0, .2, .2), Fk + A(.3, 0, .2)], .1, 'cord')
    nerve(k + ' dorsal root ganglion', [drg + A(.25, .05, 0), drg + A(-.35, -.05, .05)], lambda u: .1 + .2 * np.sin(np.pi * u), 'cord')
    CL[k + '_drg'] = np.array([drg])
parts += NERV

# ---------------- paths ----------------
def rev(P): return np.asarray(P)[::-1]
def chain(*segs):
    out = [np.asarray(segs[0], float)]
    for s in segs[1:]:
        s = np.asarray(s, float); s = s if np.linalg.norm(s[0] - out[-1][-1]) <= np.linalg.norm(s[-1] - out[-1][-1]) else s[::-1]
        out.append(s)
    return np.vstack(out)
canal_side = lambda dx, dz: [c + A(dx, 0, dz) for c in sorted(CAN, key=lambda c: c[1])]
c6 = (CAN[4] + CAN[5]) / 2
up6 = [c + A(-.28, 0, -.3) for c in sorted(CAN, key=lambda c: c[1]) if c[1] > c6[1]]
touch = chain(CL['dig_index'][::-1], rev(MEDc)[1:], [LCc[-1]], rev(LCc), rev(CL['Upper trunk']), rev(CL['C6 root']),
              CL['C6_drg'], rev(CL['C6 dorsal root']), up6, [MB + A(-.3, .8, -.4), MED + A(.2, .3, 0), PONS + A(.35, 0, 0),
              MID + A(.35, 0, 0), THL, THL + .35 * (S1 - THL) + A(.5, .8, 0), S1])
pain = chain(CL['dig_index'][::-1], rev(MEDc)[1:], rev(LCc), rev(CL['Upper trunk']), rev(CL['C6 root']), CL['C6_drg'],
             rev(CL['C6 dorsal root']), [c6 + A(0, -.6, .15)], [c + A(.4, 0, .2) for c in sorted(CAN, key=lambda c: c[1]) if c[1] > c6[1] - .6],
             [MB + A(.4, .6, .1), MED + A(.5, .3, 0), PONS + A(.55, 0, -.1), MID + A(.45, 0, -.1), THL, THL + .35 * (S1 - THL) + A(.5, .8, 0), S1])
motor = chain([M1, THL + .35 * (M1 - THL) + A(.3, .6, 0), MID + A(.35, 0, .6), PONS + A(.3, 0, .7), MED + A(.25, 0, .5), MB + A(0, .3, .3)],
              [c + A(-.35, 0, -.15) for c in sorted(CAN, key=lambda c: -c[1]) if c[1] > c6[1] - .3], [c6 + A(-.3, 0, .25)],
              CL['C6 ventral root'], rev(CL['C6 root'])[::-1][:3], CL['Long thoracic nerve'])
art = chain(orient(cline(Vn('brachiocephalic artery'), 6), A(0, -10, 3)), orient(cline(Vn('right subclavian artery'), 8), A(-1, -4, 3)),
            AXA, BRA, RA)
art2 = chain(BRA, UA)
def vein_chain():
    segs = []
    for n in ('right basilic vein', 'right axillary vein', 'right subclavian vein', 'right brachiocephalic vein', 'superior vena cava'):
        try: segs.append(cline(Vn(n), 10))
        except KeyError: pass
    s0 = segs[0]; segs[0] = s0 if s0[0][1] < s0[-1][1] else s0[::-1]
    return chain(*segs)
PATHS = dict(touch=touch, pain=pain, motor=motor, art=art, art2=art2)
try: PATHS['vein'] = vein_chain()
except Exception as e: print('vein path skipped', e)

# ---------------- write ----------------
SUP = re.compile(r'trapezius|deltoid|pectoralis major|latissimus|sternocleidomastoid|biceps|triceps|brachioradialis|flexor carpi|palmaris longus|extensor carpi|extensor digitorum|pronator teres')
KEYS = [('upperTrap', r'descending part of right trapezius'), ('midTrap', r'transverse part of right trapezius'), ('lowerTrap', r'ascending part of right trapezius'),
        ('levator', r'levator scapulae'), ('rhomboids', r'rhomboid'), ('serratus', r'serratus anterior'), ('pecMinor', r'pectoralis minor'),
        ('pecMajor', r'pectoralis major'), ('delt', r'deltoid'), ('cuff', r'supraspinatus|infraspinatus|teres minor|subscapularis'),
        ('lats', r'latissimus|teres major'), ('biceps', r'biceps|brachialis|coracobrachialis'), ('triceps', r'triceps|anconeus'),
        ('scalenes', r'scalenus'), ('scm', r'sternocleidomastoid'), ('forearm', r'flexor|palmaris|pronator|brachioradialis|extensor|supinator|pollicis|digiti|interosse|lumbrical|opponens')]
allV = np.vstack([p['V'] for p in parts]); mn, mx = allV.min(0) - .01, allV.max(0) + .01
buf = bytearray(); man = []
def put(arr):
    global buf
    off = len(buf); buf += arr.tobytes(); buf += b'\0' * (-len(buf) % 4); return off
for p in parts:
    V = p['V']; n = lo(p['name'])
    q = np.round((V - mn) / (mx - mn) * 65535 - 32768).astype(np.int16)
    if p['g'] >= 0: si = np.tile(np.array([p['g'], 0, 0, 0], np.uint8), (len(V), 1)); sw = np.tile(np.array([255, 0, 0, 0], np.uint8), (len(V), 1))
    elif p['cat'] in ('brain',): si = np.zeros((len(V), 4), np.uint8); sw = si.copy(); sw[:, 0] = 255
    else: si, sw = weights(V)
    I = p['F'].astype(np.uint16 if len(V) < 65536 else np.uint32)
    cat = p['cat']; L = {'skin': 0, 'brain': 5, 'bone': 4, 'boneL': 4, 'vessel': 3, 'nerve': 3, 'cord': 3}.get(cat, 1 if SUP.search(n) else 2)
    key = next((k for k, r in KEYS if cat == 'muscle' and re.search(r, n)), '')
    e = dict(n=p['name'], c=cat, L=L, k=key, v=[put(q), len(V)], s=put(si), w=put(sw), i=[put(I), I.size, I.itemsize])
    if cat == 'muscle': e['ax'] = np.round(np.linalg.svd(V - V.mean(0), full_matrices=False)[2][0], 3).tolist()
    if cat == 'vessel': e['vt'] = 'v' if 'vein' in n or 'vena' in n else 'a'
    man.append(e)
paths = {}
for k, P in PATHS.items():
    P = smooth(P, max(40, int(np.linalg.norm(np.diff(P, axis=0), axis=1).sum() / .5)))
    si, sw = weights(P); paths[k] = dict(p=np.round(P, 3).ravel().tolist(), s=si.ravel().tolist(), w=sw.ravel().tolist())
gap_c = (cl, rb); sub = (ext(SCP, 1, 1, .02), GH + A(-1.6, 1.2, 0))
piv = dict(SC=SC, AC=AC, GH=GH, EL=EL, ELax=ELax, cc_clav=cl, cc_rib=rb, acro=ext(Vn('right scapula'), 0, -1, .02), tub=GH + A(-2.2, .6, .4))
for k in ('cc_clav', 'cc_rib', 'acro', 'tub'):
    si, sw = weights(np.array([piv[k]])); piv[k + '_s'] = si[0].tolist(); piv[k + '_w'] = sw[0].tolist()
out = dict(min=mn.tolist(), max=mx.tolist(), parts=man, paths=paths, piv={k: (np.round(v, 3).tolist() if isinstance(v, np.ndarray) else v) for k, v in piv.items()},
           brain=dict(S1=S1.tolist(), M1=M1.tolist(), THL=THL.tolist()), tips={k: v.tolist() for k, v in TIPS.items()})
open(outdir + '/model.bin', 'wb').write(bytes(buf)); json.dump(out, open(outdir + '/model.json', 'w'), separators=(',', ':'))
tri = {}
for p in parts: tri[p['cat']] = tri.get(p['cat'], 0) + len(p['F'])
print('parts', len(parts), 'bin MB', round(len(buf) / 1e6, 2), 'tris', tri)
print('SC', SC.round(1), 'AC', AC.round(1), 'GH', GH.round(1), 'EL', EL.round(1), 'CC', CC.round(1), 'F5', F5.round(1), 'F9', F9.round(1))
print('canal y', [round(c[1], 1) for c in CAN], 'S1', S1.round(1), 'THL', THL.round(1), 'MB', MB.round(1), 'tips index', TIPS['index'].round(1))

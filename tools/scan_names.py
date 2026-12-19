# Usage: python3 -I scan_names.py <zip> <regex>: list English names (with z centre in mm) matching the regex
import sys, struct, zlib, re
zp, rx = sys.argv[1], re.compile(sys.argv[2], re.I)
f = open(zp, 'rb'); pos = 0; seen = set()
while True:
    f.seek(pos); h = f.read(30)
    if len(h) < 30 or h[:4] != b'PK\x03\x04': break
    _, flag, meth, _, _, _, csz, _, nl, el = struct.unpack('<HHHHHIIIHH', h[4:30])
    name = f.read(nl).decode(); f.read(el); start = f.tell()
    if meth == 0 and name.endswith('/'): pos = start; continue
    dz = zlib.decompressobj(-15); out = b''; f.seek(start)
    chunks = []
    while not dz.eof:
        b = f.read(1 << 18)
        if not b: break
        chunks.append(dz.decompress(b))
    out = b''.join(chunks)
    if not dz.eof: break
    pos = start + (f.tell() - len(dz.unused_data) - start) + (16 if flag & 8 else 0)
    head = out[:1500].decode('utf8', 'replace')
    m = re.search(r'English name\s*:\s*(.+)', head); b = re.search(r'Bounds\(mm\): \(([^)]*)\)-\(([^)]*)\)', head)
    if m and rx.search(m.group(1)):
        lo = [float(v) for v in b.group(1).split(',')]; hi = [float(v) for v in b.group(2).split(',')]
        k = m.group(1).strip()
        if k not in seen: seen.add(k); print(k, round((lo[2] + hi[2]) / 2))

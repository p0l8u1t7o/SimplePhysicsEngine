# 單件的加工特徵（從實體抽取，不靠設計參數）：外形尺寸、階面、圓孔（含沉頭）、長孔、方孔、斜面、淺刻。
# 尺寸草圖用它決定要標什麼；檢查時再從輸出的 STEP 讀回來抽一次，和草圖上實際標的比對（drawcheck.py），漏標就抓得到。
# 座標：零件自己的局部座標（軸 0、1、2 ＝ x、y、z），長度 mm。
import math
from build123d import GeomType

MARK = 1.5       # 寬或深小於 1.5 mm 的面當淺刻（刻度），不逐一標


def _t(v):
    return (v.X, v.Y, v.Z)


def _bb(o):
    b = o.bounding_box()
    return [_t(b.min), _t(b.max)]


def _axis(v, tol=1e-4):
    """單位向量是不是沿某一軸：回傳軸號，否則 None"""
    for i in range(3):
        if abs(abs(v[i]) - 1) < tol:
            return i
    return None


def _inside(b, box, tol=.05):
    return all(b[0][i] >= box[0][i] - tol and b[1][i] <= box[1][i] + tol for i in range(3))


def _seg_gap(a, b):
    """平面上兩條線段的最短距離（端點對線段；相交是 0）"""
    def pt(p, s):
        (x0, y0), (x1, y1) = s
        d = (x1 - x0) ** 2 + (y1 - y0) ** 2
        t = 0 if d == 0 else max(0, min(1, ((p[0] - x0) * (x1 - x0) + (p[1] - y0) * (y1 - y0)) / d))
        return math.hypot(p[0] - x0 - t * (x1 - x0), p[1] - y0 - t * (y1 - y0))
    side = lambda p, s: (s[1][0] - s[0][0]) * (p[1] - s[0][1]) - (s[1][1] - s[0][1]) * (p[0] - s[0][0])
    if side(a[0], b) * side(a[1], b) < 0 and side(b[0], a) * side(b[1], a) < 0:
        return 0
    return min(pt(a[0], b), pt(a[1], b), pt(b[0], a), pt(b[1], a))


def broken_holes(feat, wall=.5):
    """同方向的孔、長孔、方孔互相切到（壁厚不到 wall）或破到外緣：[(甲, 乙, 壁厚)]"""
    lo, hi = feat['bbox']
    F = []
    for h in feat['holes']:
        F.append((h['axis'], (tuple(h['c']),) * 2, (h.get('cbore') or [h['d']])[0] / 2, f"Ø{h['d']:g}" + (f"（沉頭 Ø{h['cbore'][0]:g}）" if h.get('cbore') else '')))
    for s in feat['slots']:
        e = (s['l'] - s['w']) / 2
        d = (e, 0) if s['along'] == 0 else (0, e)
        F.append((s['axis'], ((s['c'][0] - d[0], s['c'][1] - d[1]), (s['c'][0] + d[0], s['c'][1] + d[1])), s['w'] / 2, f"長孔 {s['w']:g} × {s['l']:g}"))
    for w in feat['cutouts']:
        a, b = w['size']
        r, e = min(a, b) / 2, abs(a - b) / 2
        d = (e, 0) if a > b else (0, e)
        F.append((w['axis'], ((w['c'][0] - d[0], w['c'][1] - d[1]), (w['c'][0] + d[0], w['c'][1] + d[1])), r, f'方孔 {a:g} × {b:g}'))
    out = []
    for h in feat.get('partial', []):
        j, k = [x for x in range(3) if x != h['axis']]
        edge = min(h['c'][0] - lo[j], hi[j] - h['c'][0], h['c'][1] - lo[k], hi[k] - h['c'][1]) - h['d'] / 2
        if edge < 0:
            out.append((f"Ø{h['d']:g}", '零件外緣', edge))
    for i, (ax, s, r, n) in enumerate(F):
        j, k = [x for x in range(3) if x != ax]
        edge = min(min(p[0] - lo[j], hi[j] - p[0], p[1] - lo[k], hi[k] - p[1]) for p in s) - r
        if edge < wall:
            out.append((n, '零件外緣', edge))
        for ax2, s2, r2, n2 in F[i + 1:]:
            g = _seg_gap(s, s2) - r - r2
            if ax2 == ax and g < wall:
                out.append((n, n2, g))
    return out


def extract(shape, section=False):
    """section=True：型材（鋁擠型），只要外形尺寸，T 槽與中心孔屬於市購斷面"""
    lo, hi = _bb(shape)
    out = {'bbox': [[round(v, 3) for v in lo], [round(v, 3) for v in hi]], 'steps': [], 'holes': [], 'slots': [], 'cutouts': [], 'slants': [], 'partial': [], 'marks': 0, 'other': 0}
    if section:
        return out
    faces, solids = list(shape.faces()), list(shape.solids())
    solid_at = lambda p: any(s.is_inside(p) for s in solids)
    cyl, planes = {}, []
    for f in faces:
        b = _bb(f)
        if f.geom_type == GeomType.CYLINDER:
            ax = f.axis_of_rotation
            i = _axis(_t(ax.direction))
            if i is None:
                out['other'] += 1
                continue
            j, k = [x for x in range(3) if x != i]
            p, c = _t(ax.position), _t(f.center())
            r, L = f.radius, b[1][i] - b[0][i]
            n = _t(f.normal_at(f.position_at(.5, .5)))
            q = _t(f.position_at(.5, .5))
            concave = (q[j] - p[j]) * n[j] + (q[k] - p[k]) * n[k] < 0
            cyl.setdefault((i, round(p[j], 2), round(p[k], 2)), []).append(
                {'r': r, 'lo': b[0][i], 'hi': b[1][i], 'cov': f.area / (r * L) if L > 1e-6 else 0, 'dir': (c[j] - p[j], c[k] - p[k]), 'concave': concave})
        elif f.geom_type == GeomType.PLANE:
            planes.append((_t(f.normal_at()), b, f))
        else:
            out['other'] += 1
    covered = []            # 已經被孔、長孔、方孔用掉的範圍：裡面的平面不算階面

    def span(i, u, v, ru, rv, a, b):
        j, k = [x for x in range(3) if x != i]
        A, B = [0, 0, 0], [0, 0, 0]
        A[i], B[i], A[j], B[j], A[k], B[k] = a, b, u - ru, u + ru, v - rv, v + rv
        return [A, B]

    ends = []
    for (i, u, v), cs in cyl.items():
        full = [c for c in cs if c['concave'] and c['cov'] > 1.25 * math.pi]
        half = [c for c in cs if c['concave'] and c['cov'] <= 1.25 * math.pi]
        by_r = {}
        for c in full:
            by_r.setdefault(round(c['r'], 2), []).append(c)
        if by_r:
            r0 = min(by_r)
            a, b = min(c['lo'] for c in full), max(c['hi'] for c in full)
            h = {'axis': i, 'c': [u, v], 'd': round(2 * r0, 2), 'depth': None if a <= lo[i] + .05 and b >= hi[i] - .05 else round(b - a, 2)}
            if h['depth'] is not None:              # 兩端外面都沒有料：鑽穿該處的板厚（例如 L 形件的其中一片）
                j, k = [x for x in range(3) if x != i]
                q = [0, 0, 0]
                q[j], q[k] = u, v
                h['through'] = not any(solid_at(tuple(e if x == i else q[x] for x in range(3))) for e in (a - .1, b + .1))
            R = max(by_r)
            if R > r0 + .05:
                w = by_r[R]
                h['cbore'] = [round(2 * R, 2), round(max(c['hi'] for c in w) - min(c['lo'] for c in w), 2)]
                h['open'] = 1 if max(c['hi'] for c in w) >= b - .05 else -1
            out['holes'].append(h)
            covered.append(span(i, u, v, R, R, a, b))
        for c in half:
            ends.append({**c, 'axis': i, 'c': (u, v)})
        if any(not c['concave'] for c in cs):
            out['other'] += 1
    # 長孔：同半徑、相對的兩個半圓端
    used = set()
    for a in range(len(ends)):
        if a in used:
            continue
        ea, best = ends[a], None
        for b in range(len(ends)):
            eb = ends[b]
            if b == a or b in used or eb['axis'] != ea['axis'] or abs(eb['r'] - ea['r']) > .02 or abs(eb['lo'] - ea['lo']) > .1:
                continue
            d = (eb['c'][0] - ea['c'][0], eb['c'][1] - ea['c'][1])
            L = math.hypot(*d)
            if L < .1 or ea['dir'][0] * d[0] + ea['dir'][1] * d[1] > -.5 * L * math.hypot(*ea['dir']) or eb['dir'][0] * d[0] + eb['dir'][1] * d[1] < .5 * L * math.hypot(*eb['dir']):
                continue
            if best is None or L < best[1]:
                best = (b, L, d)
        if best is None:
            out['other'] += 1
            if ea['cov'] > math.pi / 2:      # 不是長孔的一端、又缺了一塊的圓孔：多半是孔破到零件外緣
                out['partial'].append({'axis': ea['axis'], 'c': list(ea['c']), 'd': round(2 * ea['r'], 2)})
            continue
        b, L, d = best
        used |= {a, b}
        u, v = (ea['c'][0] + d[0] / 2, ea['c'][1] + d[1] / 2)
        al = 0 if abs(d[0]) > abs(d[1]) else 1
        slot = {'axis': ea['axis'], 'c': [round(u, 2), round(v, 2)], 'w': round(2 * ea['r'], 2), 'l': round(L + 2 * ea['r'], 2), 'along': al}
        if slot not in out['slots']:         # 兩片耳片上對齊的同一條長孔（一刀銑穿）只算一條，和同軸的圓孔一致
            out['slots'].append(slot)
        ru, rv = (L / 2 + ea['r'], ea['r']) if al == 0 else (ea['r'], L / 2 + ea['r'])
        covered.append(span(ea['axis'], u, v, ru, rv, ea['lo'], ea['hi']))
    # 方孔：外表面上只有直線的內圈
    seen = set()
    for n, b, f in planes:
        i = _axis(n)
        if i is None or (abs(b[0][i] - lo[i]) > .05 and abs(b[0][i] - hi[i]) > .05):
            continue
        for w in f.inner_wires():
            es = list(w.edges())
            if len(es) != 4 or any(e.geom_type != GeomType.LINE for e in es):
                continue
            q = _bb(w)
            j, k = [x for x in range(3) if x != i]
            c = [round((q[0][j] + q[1][j]) / 2, 2), round((q[0][k] + q[1][k]) / 2, 2)]
            size = [round(q[1][j] - q[0][j], 2), round(q[1][k] - q[0][k], 2)]
            if (i, *c) in seen or min(size) < MARK:
                continue
            seen.add((i, *c))
            out['cutouts'].append({'axis': i, 'c': c, 'size': size})
            covered.append(span(i, c[0], c[1], size[0] / 2, size[1] / 2, lo[i], hi[i]))
    # 階面、斜面、淺刻
    steps, slants = [set(), set(), set()], set()
    for n, b, f in planes:
        ext = sorted(b[1][i] - b[0][i] for i in range(3))
        if any(_inside(b, c) for c in covered):
            continue
        i = _axis(n)
        if i is None:
            m = max(range(3), key=lambda x: abs(n[x]))
            slants.add((m, round(math.degrees(math.acos(min(1, abs(n[m])))), 1)))
            continue
        if abs(b[0][i] - lo[i]) < .05 or abs(b[0][i] - hi[i]) < .05:
            continue
        if ext[1] < MARK:
            out['marks'] += 1
            continue
        steps[i].add(round(b[0][i], 2))
    out['steps'] = [{'axis': i, 'at': v} for i in range(3) for v in sorted(steps[i])]
    out['slants'] = [{'axis': a, 'deg': d} for a, d in sorted(slants)]
    return out

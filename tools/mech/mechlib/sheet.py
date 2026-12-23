# 尺寸草圖（A3 橫式，第三角法）：三視圖＋等角圖、外形與階面尺寸、孔位表、說明欄。
# 先排成圖元清單（線、文字；單位 mm，原點在圖紙左下角），drawcheck.py 檢查清單，再由 render() 寫成 PDF。只出草稿，每張都有浮水印。
# 孔位用表列（標記＋座標，基準是該視圖的左下角），孔多時不會尺寸線互相壓到。
import logging
import math
import re
from .features import extract
import matplotlib
matplotlib.use('Agg')
logging.getLogger('matplotlib').setLevel(logging.ERROR)
from matplotlib.font_manager import FontProperties   # noqa: E402
from matplotlib.textpath import TextPath             # noqa: E402

matplotlib.rcParams['pdf.fonttype'] = 42             # 嵌入 TrueType：文字可以選取、搜尋
PAGE = (420, 297)
MARGIN = 10
COL = 278                                            # 右欄（表格、說明、圖框）的左緣
FONT = FontProperties(family=['Microsoft JhengHei', 'Noto Sans CJK TC', 'Noto Sans TC', 'sans-serif'])
SCALES = [(5, '5:1'), (2, '2:1'), (1, '1:1'), (.5, '1:2'), (1 / 3, '1:3'), (.25, '1:4'), (.2, '1:5'), (.1, '1:10'), (.05, '1:20')]
WATERMARK = '草稿，未發行'
ISO = 62                                             # 等角圖的方框邊長
_cache = {}


def text_size(s, em):
    """文字外框（相對基線左端）：(x0, y0, x1, y1)，em 是字級（mm）"""
    if s not in _cache:
        b = TextPath((0, 0), s, size=100, prop=FONT).get_extents()
        _cache[s] = (b.x0 / 100, b.y0 / 100, b.x1 / 100, b.y1 / 100)
    return tuple(v * em for v in _cache[s])


def fmt(v):
    v = round(v, 2)
    return str(int(v)) if v == int(v) else str(v)


class Sheet:
    def __init__(self):
        self.lines, self.texts, self.dims, self.rows, self.meta = [], [], [], [], {}

    def line(self, pts, layer, group=None):
        self.lines.append({'pts': [(float(x), float(y)) for x, y in pts], 'layer': layer, 'group': group})

    def text(self, x, y, s, em=3.2, ha='left', va='baseline', rot=0, layer='text', group=None, bold=False):
        """(x, y) 是對齊點；存成基線左端＋旋轉後的外框"""
        x0, y0, x1, y1 = text_size(s, em)
        dx = {'left': 0, 'center': -(x0 + x1) / 2, 'right': -x1}[ha]
        dy = {'baseline': 0, 'center': -(y0 + y1) / 2, 'top': -.86 * em, 'bottom': -y0}[va]
        a = math.radians(rot)
        c, s_ = math.cos(a), math.sin(a)
        P = [((dx + px) * c - (dy + py) * s_ + x, (dx + px) * s_ + (dy + py) * c + y) for px in (x0, x1) for py in (y0, y1)]
        t = {'s': s, 'em': em, 'rot': rot, 'layer': layer, 'group': group, 'bold': bold, 'x': dx * c - dy * s_ + x, 'y': dx * s_ + dy * c + y,
             'box': (min(p[0] for p in P), min(p[1] for p in P), max(p[0] for p in P), max(p[1] for p in P))}
        self.texts.append(t)
        return t

    def arrow(self, tip, ang, layer, group):
        for d in (-1, 1):
            a = math.radians(ang + d * 14)
            self.line([tip, (tip[0] + 2.4 * math.cos(a), tip[1] + 2.4 * math.sin(a))], layer, group)

    def dim(self, view, axis, a, b, base, pa, pb, at, value, kind, cross=()):
        """水平（axis 'u'）或垂直（'v'）尺寸：pa、pb 是圖紙上的兩端，base 是輪廓邊，at 是尺寸線位置；cross 是外側尺寸的延伸線會穿過的位置，數字要避開"""
        g = f'dim{len(self.dims)}'
        lab, em = fmt(value), 3.2
        self.dims.append({'view': view, 'axis': axis, 'from': round(a, 3), 'to': round(b, 3), 'value': round(value, 3), 'text': lab, 'kind': kind, 'group': g})
        w = text_size(lab, em)[2]
        sgn = -1 if at < base else 1
        out = pb - pa < w + 6                      # 兩端太近：箭頭與數字放外側
        H = (lambda x, y: (x, y)) if axis == 'u' else (lambda x, y: (y, x))
        for p in (pa, pb):
            self.line([H(p, base + sgn * 1), H(p, at + sgn * 1.5)], 'dim', g)
        free = lambda s: all(p < s - .6 or p > s + w + .6 for p in cross)
        start = [pb + 3 + k for k in range(0, 12)] + [pa - 3 - w - k for k in range(0, 12)] if out else [(pa + pb - w) / 2 + k * q for k in range(0, int(max(0, (pb - pa - w) / 2 - 1)) + 1) for q in (1, -1)]
        t0 = next((s for s in start if free(s)), start[0])          # 數字起點：離原位最近、不被延伸線穿過
        self.line([H(min(pa - (6 if out else 0), t0 - 1 if out else pa), at), H(max(pb + (6 if out else 0), t0 + w + 2 if out else pb), at)], 'dim', g)
        rot = 0 if axis == 'u' else 90
        self.arrow(H(pa, at), (180 if out else 0) + (0 if axis == 'u' else (90 if not out else 90)), 'dim', g)
        self.arrow(H(pb, at), (0 if out else 180) + (0 if axis == 'u' else 90), 'dim', g)
        if axis == 'u':
            self.text(t0, at + .9, lab, em, 'left', 'bottom', 0, 'dimtext', g)
        else:
            self.text(at - .9, t0, lab, em, 'left', 'bottom', rot, 'dimtext', g)


def view_frame(feat):
    """主視圖的三軸（帶正負號的局部軸）：看最薄的方向或孔最多的方向；沉頭那一面朝向讀者，長邊放水平"""
    lo, hi = feat['bbox']
    L = [hi[i] - lo[i] for i in range(3)]
    n_of = lambda i: sum(len([f for f in feat[k] if f['axis'] == i]) for k in ('holes', 'slots', 'cutouts'))
    o = sorted(range(3), key=lambda i: L[i])
    n = o[0] if L[o[0]] < .5 * L[o[1]] and (n_of(o[0]) or not any(n_of(i) for i in range(3))) else max(range(3), key=lambda i: (n_of(i), -L[i]))
    if L[o[2]] > 2.5 * L[o[1]] and n == o[2]:
        n = o[0]
    opens = sum(h.get('open', 0) for h in feat['holes'] if h['axis'] == n)
    sn = -1 if opens < 0 else 1
    u, v = sorted([i for i in range(3) if i != n], key=lambda i: -L[i])
    e = lambda i, s=1: tuple(s if k == i else 0 for k in range(3))
    en, eu = e(n, sn), e(u)
    ev = (en[1] * eu[2] - en[2] * eu[1], en[2] * eu[0] - en[0] * eu[2], en[0] * eu[1] - en[1] * eu[0])
    return eu, ev, en


def neg(a):
    return tuple(-x for x in a)


def views_of(eu, ev, en):
    """視圖：名稱、右方向、上方向、朝向讀者的方向（第三角法）"""
    return {'前視': (eu, ev, en), '俯視': (eu, neg(en), ev), '右視': (neg(en), ev, eu)}


def project(shape, right, up, toward):
    """可見線與隱藏線（視圖座標 mm，原點是零件局部原點）；每條線回傳 (種類, 點列, 圓弧資料)"""
    out = []
    dv = shape.drawing_view(tuple(1000 * x for x in toward), up, (0, 0, 0))
    vis, hid = dv[0], dv[1]
    for layer, es in (('outline', vis), ('hidden', hid)):
        for e in es:
            t = e.geom_type.name
            n = 1 if t == 'LINE' else 48 if e.is_closed else 20
            pts = [((e @ (k / n)).X, (e @ (k / n)).Y) for k in range(n + 1)]
            circ = None
            if t == 'CIRCLE':
                c = e.arc_center
                circ = (c.X, c.Y, e.radius, e.is_closed)
            out.append((layer, pts, circ))
    return out


def axis_at(feat, vec, val):
    """局部座標 val（沿 vec 的軸）→ 視圖中離左／下邊的距離"""
    i = next(k for k in range(3) if vec[k])
    lo, hi = feat['bbox'][0][i], feat['bbox'][1][i]
    return val - lo if vec[i] > 0 else hi - val


def expected(feat, frame):
    """照實體的特徵，草圖上應該要有的尺寸與孔位（檢查與出圖共用同一個換算，實體則各讀各的）"""
    vs = views_of(*frame)
    lo, hi = feat['bbox']
    L = lambda vec: next(hi[k] - lo[k] for k in range(3) if vec[k])
    ax = lambda vec: next(k for k in range(3) if vec[k])
    eu, ev, en = frame
    dims = [{'view': '前視', 'axis': 'u', 'value': L(eu), 'kind': 'overall'}, {'view': '前視', 'axis': 'v', 'value': L(ev), 'kind': 'overall'}, {'view': '右視', 'axis': 'u', 'value': L(en), 'kind': 'overall'}]
    for s in feat['steps']:
        name, a, vec = ('前視', 'u', eu) if s['axis'] == ax(eu) else ('前視', 'v', ev) if s['axis'] == ax(ev) else ('右視', 'u', neg(en))
        T, p = L(vec), axis_at(feat, vec, s['at'])
        near = p <= T / 2                             # 從近的那一邊量：板厚直接標板厚
        dims.append({'view': name, 'axis': a, 'from': 0 if near else p, 'value': p if near else T - p, 'kind': 'step'})
    for d in dims:
        d.setdefault('from', 0)
    rows = []
    by_axis = {ax(en): '前視', ax(ev): '俯視', ax(eu): '右視'}
    for kind, tag in (('holes', 'H'), ('slots', 'S'), ('cutouts', 'W')):
        for f in feat[kind]:
            name = by_axis[f['axis']]
            r, up, _ = vs[name]
            j, k = [x for x in range(3) if x != f['axis']]
            pos = {j: f['c'][0], k: f['c'][1]}
            x, y = axis_at(feat, r, pos[ax(r)]), axis_at(feat, up, pos[ax(up)])
            if kind == 'holes':
                spec = f"Ø{fmt(f['d'])} " + ('貫穿' if f['depth'] is None else f"貫穿（厚 {fmt(f['depth'])}）" if f.get('through') else f"深 {fmt(f['depth'])}")
                if f.get('cbore'):
                    spec += f"，沉頭 Ø{fmt(f['cbore'][0])} 深 {fmt(f['cbore'][1])}"
                size = (f['d'] / 2, f['d'] / 2)
                vals = [('孔徑', f['d'])] + ([] if f['depth'] is None or f.get('through') else [('孔深', f['depth'])]) + ([('沉頭孔徑', f['cbore'][0]), ('沉頭深', f['cbore'][1])] if f.get('cbore') else [])
            elif kind == 'slots':
                hor = [j, k][f['along']] == ax(r)
                spec = f"長孔 {fmt(f['w'])} × {fmt(f['l'])}（{'水平' if hor else '垂直'}）"
                size = (f['l'] / 2, f['w'] / 2) if hor else (f['w'] / 2, f['l'] / 2)
                vals = [('長孔寬', f['w']), ('長孔長', f['l'])]
            else:
                sz = {j: f['size'][0], k: f['size'][1]}
                spec = f"方孔 {fmt(sz[ax(r)])} × {fmt(sz[ax(up)])}"
                size = (sz[ax(r)] / 2, sz[ax(up)] / 2)
                vals = [('方孔寬（水平）', sz[ax(r)]), ('方孔高（垂直）', sz[ax(up)])]
            rows.append({'type': tag, 'view': name, 'x': round(x, 2), 'y': round(y, 2), 'spec': spec, 'size': size, 'vals': vals})
    for s in feat['slants']:
        rows.append({'type': 'A', 'view': '—', 'x': None, 'y': None, 'spec': f"斜面 {fmt(s['deg'])}°（對 {'XYZ'[s['axis']]} 向端面）", 'size': None, 'vals': [('斜面角度', s['deg'])]})
    order = {'前視': 0, '俯視': 1, '右視': 2, '—': 3}
    rows.sort(key=lambda r: (order[r['view']], r['type'], r['y'] or 0, r['x'] or 0))
    n = {}
    for r in rows:
        n[r['type']] = n.get(r['type'], 0) + 1
        r['tag'] = f"{r['type']}{n[r['type']]}"
    return dims, rows


def measures(dims, rows):
    """草圖上的每個數字 → 量測表的一列；need：預先勾選要量的（孔位，安裝對不對得上看它）"""
    d_ = lambda v: float(fmt(v))
    out = [{'item': f"{d['view']}{'水平' if d['axis'] == 'u' else '垂直'} {'外形' if d['kind'] == 'overall' else '階面'}" + (f"（從 {fmt(d['from'])} 起）" if d['from'] else ''), 'value': d_(d['value']), 'unit': 'mm', 'need': False} for d in dims]
    for r in rows:
        if r['x'] is not None:
            out += [{'item': f"{r['tag']} {a}（{r['view']}）", 'value': d_(r[k]), 'unit': 'mm', 'need': True} for a, k in (('X', 'x'), ('Y', 'y'))]
        out += [{'item': f"{r['tag']} {n}", 'value': d_(v), 'unit': '°' if '角度' in n else 'mm', 'need': False} for n, v in r['vals']]
    return out


def wrap(s, width, em):
    """依實際字寬折行；標點不放行首"""
    out, cur = [], ''
    for tok in re.findall(r'[A-Za-z0-9.±°Ø/_-]+|.', s):       # 英數字詞不從中間斷開
        if cur and tok not in '，。；、）：' and text_size(cur + tok, em)[2] > width:
            out.append(cur)
            cur = tok.lstrip()
        else:
            cur += tok
    return out + ([cur] if cur else [])


def hits(box, sheet, layers=('outline', 'hidden', 'dim', 'frame', 'leader'), pad=.4, skip=None):
    from .drawcheck import seg_box
    b = (box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad)
    for t in sheet.texts:
        q = t['box']
        if t['layer'] != 'watermark' and b[0] < q[2] and b[2] > q[0] and b[1] < q[3] and b[3] > q[1]:
            return True
    for ln in sheet.lines:
        if ln['layer'] in layers and (skip is None or ln['group'] != skip):
            P = ln['pts']
            if any(seg_box(P[i], P[i + 1], b) for i in range(len(P) - 1)):
                return True
    return False


def layout(shape, part, project_info):
    """一張草圖。part：{ no, name, material, finish, process, qty, note, section }；回傳 (Sheet, 前視圖的圖元＝DXF 用)"""
    feat = extract(shape, part.get('section', False))
    frame = view_frame(feat)
    dims, rows = expected(feat, frame)
    eu, ev, en = frame
    W, H, D = (next(feat['bbox'][1][k] - feat['bbox'][0][k] for k in range(3) if vec[k]) for vec in frame)
    sh = Sheet()
    nd = lambda v, a: sum(1 for d in dims if d['view'] == v and d['axis'] == a)
    left, bottom = 10 + 7 * nd('前視', 'v') + 4, 10 + 7 * max(nd('前視', 'u'), nd('右視', 'u')) + 6
    gap = 22
    AW, AH = COL - MARGIN - 6, PAGE[1] - 2 * MARGIN - 6
    for s, sname in SCALES:
        side = max(D * s + 18, ISO)
        if left + W * s + gap + side <= AW and bottom + H * s + gap + side <= AH:
            break
    x0 = MARGIN + 3 + left + max(0, (AW - left - W * s - gap - side) / 2)
    y0 = MARGIN + 3 + bottom + max(0, (AH - bottom - H * s - gap - side) / 2)
    org = {'前視': (x0, y0), '俯視': (x0, y0 + H * s + gap), '右視': (x0 + W * s + gap, y0)}
    size = {'前視': (W, H), '俯視': (W, D), '右視': (D, H)}
    vs = views_of(*frame)
    lo, hi = feat['bbox']
    front = None
    for name, (r, up, tw) in vs.items():
        mr = min(r[k] * q[k] for q in (lo, hi) for k in range(3) if r[k])
        mu = min(up[k] * q[k] for q in (lo, hi) for k in range(3) if up[k])
        prims = [(ly, [(x - mr, y - mu) for x, y in pts], None if c is None else (c[0] - mr, c[1] - mu, c[2], c[3])) for ly, pts, c in project(shape, r, up, tw)]
        if name == '前視':
            front = prims
        ox, oy = org[name]
        for ly, pts, _ in prims:
            sh.line([(ox + x * s, oy + y * s) for x, y in pts], ly)
    # 等角圖：放在俯視右方、右視上方的空角
    iso = [a + .8 * b + .7 * c for a, b, c in zip(en, eu, ev)]
    try:
        pi = project(shape, None, ev, iso)
        P = [p for ly, pts, _ in pi if ly == 'outline' for p in pts]
        bx = (min(p[0] for p in P), min(p[1] for p in P), max(p[0] for p in P), max(p[1] for p in P))
        k = min((ISO - 6) / max(bx[2] - bx[0], bx[3] - bx[1]), s)
        cx, cy = org['右視'][0] + max(D * s, ISO) / 2, org['俯視'][1] + max(D * s, ISO) / 2
        for ly, pts, _ in pi:
            if ly == 'outline':
                sh.line([(cx + (x - (bx[0] + bx[2]) / 2) * k, cy + (y - (bx[1] + bx[3]) / 2) * k) for x, y in pts], 'iso')
    except Exception as ex:                          # 等角圖只供參考，投影失敗不影響尺寸
        sh.meta['iso'] = str(ex)
    # 尺寸：由短到長往外排
    for name in ('前視', '右視'):
        for a in ('u', 'v'):
            ds = sorted([d for d in dims if d['view'] == name and d['axis'] == a], key=lambda d: d['value'])
            ox, oy = org[name]
            for i, d in enumerate(ds):
                base = oy if a == 'u' else ox
                o = ox if a == 'u' else oy
                sh.dim(name, a, d['from'], d['from'] + d['value'], base, o + d['from'] * s, o + (d['from'] + d['value']) * s, base - 10 - 7 * i, d['value'], d['kind'], [o + q * s for e in ds[i + 1:] for q in (e['from'], e['from'] + e['value'])])
    # 圖框、表格、說明（先放，標記才避得開）
    column(sh, part, rows, project_info, sname, feat)
    for name in vs:
        ox, oy = org[name]
        w, h = size[name]
        sh.text(ox, oy + h * s + (9 if name != '俯視' else 5), name, 3, layer='viewname')
    # 孔的中心線與標記：在孔的周圍找不壓到線與字的位置
    at = []
    for r in rows:
        sh.rows.append({k: r[k] for k in ('tag', 'type', 'view', 'x', 'y', 'spec')})
        if r['view'] in org:
            ox, oy = org[r['view']]
            px, py, rx, ry = ox + r['x'] * s, oy + r['y'] * s, r['size'][0] * s, r['size'][1] * s
            sh.line([(px - rx - 1.5, py), (px + rx + 1.5, py)], 'center', r['tag'])
            sh.line([(px, py - ry - 1.5), (px, py + ry + 1.5)], 'center', r['tag'])
            at.append((r, px, py, rx, ry))
    for r, px, py, rx, ry in at:
        x0t, y0t, x1t, y1t = text_size(r['tag'], 2.8)
        tw_, th = x1t - x0t, y1t - y0t
        best = None
        for dist in (1, 2.5, 4, 6, 8, 11, 14, 18, 22, 27, 33):
            for ang in (45, 135, 315, 225, 0, 180, 90, 270, 20, 70, 110, 160, 200, 250, 290, 340):
                c, n_ = math.cos(math.radians(ang)), math.sin(math.radians(ang))
                qx, qy = px + c * (rx + dist + tw_ / 2), py + n_ * (ry + dist + th / 2)
                if not hits((qx - tw_ / 2, qy - th / 2, qx + tw_ / 2, qy + th / 2), sh, ('outline', 'hidden', 'dim', 'frame', 'leader', 'center')):
                    best = (qx, qy, dist, c, n_)
                    break
            if best:
                break
        qx, qy, dist, c, n_ = best or (px, py, 0, 0, 0)
        if dist > 4:
            sh.line([(px + c * rx, py + n_ * ry), (qx - c * (tw_ / 2 + .6), qy - n_ * (th / 2 + .6))], 'leader', r['tag'])
        sh.text(qx, qy, r['tag'], 2.8, 'center', 'center', layer='tag', group=r['tag'])
    sh.text((MARGIN + COL) / 2, PAGE[1] / 2, WATERMARK, 30, 'center', 'center', 30, 'watermark')
    sh.meta.update({'scale': sname, 'k': s, 'views': {n: [*org[n], org[n][0] + size[n][0] * s, org[n][1] + size[n][1] * s] for n in org}, 'frame': [list(f) for f in frame]})
    return sh, front


def column(sh, part, rows, info, scale, feat):
    X0, X1, Y1 = COL, PAGE[0] - MARGIN, PAGE[1] - MARGIN
    rect = lambda a, b, c, d: sh.line([(a, b), (c, b), (c, d), (a, d), (a, b)], 'frame')
    rect(MARGIN, MARGIN, X1, Y1)
    sh.line([(X0, MARGIN), (X0, Y1)], 'frame')
    # 圖框欄（右下）：標題與數值
    cells = [('件號', part['no']), ('品名', part['name']), ('材質', part['material'] or '未指定（待工程師確認）'), ('表面處理', part['finish'] or '未指定（待工程師確認）'), ('加工方式', part['process']),
             ('數量', f"{part['qty']} 件"), ('比例', f'{scale}（A3）'), ('投影', '第三角法，單位 mm'), ('公差', '未標註：由工程師審圖時決定'), ('設計版本', info['version']), ('審核', '未審核，不可發包')]
    y = MARGIN
    for lab, val in reversed(cells):
        ls = wrap(val, X1 - X0 - 26, 3)
        h = 4.6 * len(ls) + 1.8
        sh.line([(X0, y + h), (X1, y + h)], 'frame')
        sh.text(X0 + 2, y + h - 1.6, lab, 2.8, va='top', layer='table')
        for i, t in enumerate(ls):
            sh.text(X0 + 24, y + h - 1.6 - 4.6 * i, t, 3, va='top', layer='table')
        y += h
    sh.line([(X0 + 22, MARGIN), (X0 + 22, y)], 'frame')
    bottom = y
    # 孔位表（上方）
    y = Y1
    sh.text(X0 + 2, y - 2, f"{info['title']}　尺寸草圖", 3.4, va='top', layer='table', bold=True)
    y -= 8
    cw = [0, 13, 27, 43, 59]
    if rows:
        head = ['標記', '視圖', 'X', 'Y', '規格']
        sh.line([(X0, y), (X1, y)], 'frame')
        for c, t in zip(cw, head):
            sh.text(X0 + c + 1.5, y - 1.3, t, 2.8, va='top', layer='table')
        y -= 5.6
        for r in rows:
            sh.line([(X0, y), (X1, y)], 'frame')
            ls = wrap(r['spec'], X1 - X0 - cw[4] - 3, 2.8)
            for c, t in zip(cw, [r['tag'], r['view'], '—' if r['x'] is None else fmt(r['x']), '—' if r['y'] is None else fmt(r['y'])]):
                sh.text(X0 + c + 1.5, y - 1.3, t, 2.8, va='top', layer='table')
            for i, t in enumerate(ls):
                sh.text(X0 + cw[4] + 1.5, y - 1.3 - 4.4 * i, t, 2.8, va='top', layer='table')
            y -= 4.4 * len(ls) + 1.2
        sh.line([(X0, y), (X1, y)], 'frame')
    notes = ([part['note']] if part.get('note') else []) + (['X、Y 是孔中心到該視圖左下角的距離。'] if rows else [])
    if part.get('section'):
        notes.append('市購型材：斷面照廠商型錄，圖上只標外形與長度；端面攻牙與孔加工照說明。')
    if feat['marks']:
        notes.append('刻度等淺刻（小於 1.5 mm）沒有逐一標註，以 STEP 為準。')
    if feat['other'] or feat['slants']:
        notes.append('斜面、不完整的圓孔等特徵以 STEP 為準，審圖時確認。')
    y -= 2.5
    for n in notes:
        for i, t in enumerate(wrap(n, X1 - X0 - 9, 2.9)):
            if i == 0:
                sh.text(X0 + 2.5, y, '•', 2.9, va='top', layer='table')
            sh.text(X0 + 6, y, t, 2.9, va='top', layer='table')
            y -= 4.6
    sh.meta['overflow'] = round(bottom - y, 1) if y < bottom else 0


STYLE = {'outline': ('#111', .5, '-'), 'hidden': ('#777', .25, (0, (4, 2.5))), 'iso': ('#444', .3, '-'), 'dim': ('#1f4e9e', .25, '-'), 'leader': ('#b5541c', .25, '-'), 'center': ('#b5541c', .18, (0, (8, 2, 2, 2))), 'frame': ('#333', .3, '-')}


def render(sheets, path, png=None):
    """圖元 → PDF（每張一頁）；png 給預覽"""
    import matplotlib.pyplot as plt
    from matplotlib.backends.backend_pdf import PdfPages
    meta = {'Creator': 'tools/mech', 'Producer': 'matplotlib', 'CreationDate': None, 'Title': WATERMARK}
    with PdfPages(path, metadata=meta) as pdf:
        for sh in sheets:
            fig = plt.figure(figsize=(PAGE[0] / 25.4, PAGE[1] / 25.4))
            ax = fig.add_axes((0, 0, 1, 1))
            ax.set_xlim(0, PAGE[0])
            ax.set_ylim(0, PAGE[1])
            ax.axis('off')
            for t in sh.texts:
                wm = t['layer'] == 'watermark'
                col = '#e3e3e3' if wm else {'dimtext': '#1f4e9e', 'tag': '#b5541c'}.get(t['layer'], '#111')
                ax.text(t['x'], t['y'], t['s'], fontsize=t['em'] * 72 / 25.4, fontproperties=None, family=FONT.get_family(), rotation=t['rot'], rotation_mode='anchor', ha='left', va='baseline', color=col, weight='bold' if t['bold'] else 'normal', zorder=0 if wm else 3)
            for ln in sh.lines:
                c, w, st = STYLE[ln['layer']]
                ax.plot([p[0] for p in ln['pts']], [p[1] for p in ln['pts']], color=c, lw=w * 72 / 25.4, ls=st, zorder=2, solid_capstyle='round')
            pdf.savefig(fig)
            if png:
                fig.savefig(png, dpi=130)
            plt.close(fig)


def write_dxf(front, path):
    """前視圖 1:1 輪廓（左下角為原點）：可見線在 OUTLINE、隱藏線在 HIDDEN；圓與圓弧保留成圓弧，不拆成線段"""
    import ezdxf
    ezdxf.options.write_fixed_meta_data_for_testing = True      # 檔頭不寫時間與隨機識別碼：內容沒變，雜湊就不變
    doc = ezdxf.new('R2010', setup=True)
    doc.units = ezdxf.units.MM
    doc.layers.add('OUTLINE', color=7)
    doc.layers.add('HIDDEN', color=8, linetype='DASHED')
    ms = doc.modelspace()
    for ly, pts, c in front:
        at = {'layer': 'OUTLINE' if ly == 'outline' else 'HIDDEN'}
        if c and c[3]:
            ms.add_circle((c[0], c[1]), c[2], dxfattribs=at)
        elif c:
            a0, a1, am = (math.degrees(math.atan2(p[1] - c[1], p[0] - c[0])) for p in (pts[0], pts[-1], pts[len(pts) // 2]))
            ccw = (am - a0) % 360 < (a1 - a0) % 360
            ms.add_arc((c[0], c[1]), c[2], a0 if ccw else a1, a1 if ccw else a0, dxfattribs=at)
        elif len(pts) == 2:
            ms.add_line(pts[0], pts[1], dxfattribs=at)
        else:
            ms.add_lwpolyline(pts, dxfattribs=at)
    doc.saveas(path)

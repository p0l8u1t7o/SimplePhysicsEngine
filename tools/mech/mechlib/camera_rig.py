# 樣板 camera-rig：相機＋光源的可調固定機構（概念設計）。
# 2026-12-23 第二版：每一個調整與鎖附都做得出來、鎖得到（第一版有 Y 推頂座懸空、角座裝不上、長孔不在 T 槽上等問題）。
#
# 結構（每組，由下往上）：
#   底板（同一個 base 的組共用一片；台面 M8 沉頭＋定位銷）
#   → 傾斜安裝時（lean）：傾斜座＝兩片斜頂側板＋肋板＋垂直光軸的安裝板
#   → X 滑板（四角 M6 長孔沿 X 鎖安裝面，螺絲在 Y 滑板外側）→ Y 滑板（M6 長孔沿 Y 鎖 X 滑板）→ 主立柱 40×40（端面 M8＋兩側角座）
#   → ㄇ形 Z 滑塊（兩側耳片的長孔對準立柱側面 T 槽，±Z）＋下方頂升塊 → 相機轉接板 → 相機
#   光源：同軸光、沒有鏡頭環形光的條形光裝在光源板（ㄇ形套在主立柱上，M6 鎖側面 T 槽）；立柱正後方的條形光用 L 形懸臂；其餘用 20×20 立柱。
# 主立柱方向（垂直光軸平面內每 30°）、條形光立柱往外的距離用窮舉挑：和周邊固定設備、前面已排好的組的間隙夠大、離手臂方向遠。
#
# 資料（fixtures-data 的一個 assembly，座標都是 CAD 座標）：
#   { template: 'camera-rig', id, base: 'B4', rig: {…相機與光源位姿…}, robot: [x, y, z], exclude: 60,
#     labels: { camera, lens, lensRing, coaxial }（零件名稱裡的元件編號與型號） }
#     base：共用底板的名稱（省略＝自己一片，名稱用 id）。exclude：主立柱不能朝手臂方向 ± 幾度
#   共用：data.table（台面高）、data.dims（尺寸，見 DIMS）、data.obstacles（周邊固定設備的 OBB）
import math
from build123d import Pos, Rot, Box, Cylinder, Plane, Compound, Keep, split
from .geom import V, unit, perp, basis, hole_x, hole_y, hole_z, slot_z, extrusion, obb_gap
from . import catalog as cat

DIMS = {
    'baseT': 15,      # 底板、傾斜安裝板厚
    'xyT': 10,        # X、Y 滑板厚
    'xy': 100,        # Y 滑板邊長、X 滑板短邊
    'xLong': 146,     # X 滑板長邊（兩端露在 Y 滑板外面鎖螺絲）
    'post': 40,       # 主立柱鋁擠型
    'lpost': 20,      # 光源立柱鋁擠型
    'plateT': 8,      # 相機轉接板厚
    'slT': 10,        # Z 滑塊背板厚
    'zTravel': 25,    # Z 行程 ±
    'xyTravel': 10,   # X、Y 行程 ±
    'cable': 45,      # 相機背面接頭以外的線材讓位
}
EAR = 9.8             # ㄇ形零件的耳片厚；內寬比立柱多 0.4
AL, HARD, STEEL = 'A6061-T6 黑色陽極', 'A6061-T6 硬陽極', 'S45C 黑染'


def slot_y(x, z, w, l, y0, depth):
    """沿局部 y 貫穿的長孔（寬 w、中心距 l，長邊沿 z）"""
    c = Pos(x, y0, z)
    r = Rot(90, 0, 0)
    return c * Box(w, depth, l) + c * Pos(0, 0, l / 2) * r * Cylinder(w / 2, depth) + c * Pos(0, 0, -l / 2) * r * Cylinder(w / 2, depth)


def dims_text(*size):
    return ' × '.join(f'{round(x, 1):g}' for x in size)


class Mount:
    """一個安裝面（底板頂面或傾斜安裝板頂面）：要攻的牙孔與佔用的範圍，最後一起做成板子"""

    def __init__(self, origin, u, n):
        self.o, self.u, self.n = origin, unit(u), unit(n)
        self.w = self.n.cross(self.u)
        self.holes, self.rects = [], []           # holes：(x, y, 半徑, 深)；rects：(中心, 軸, 半長, 半寬)，都在板子平面座標

    def uv(self, p):
        q = p - self.o
        return q.dot(self.u), q.dot(self.w)

    def at(self, x, y, z=0):
        return self.o + self.u * x + self.w * y + self.n * z

    def on(self, p, a):
        """從 p 沿 −a 走到安裝面"""
        return p - a * ((p - self.o).dot(self.n) / a.dot(self.n))

    def tap(self, p, r, depth):
        self.holes.append((*self.uv(p), r, depth))

    def rect(self, c, ax, hx, hy):
        self.rects.append((self.uv(c), (ax.dot(self.u), ax.dot(self.w)), hx, hy))

    def bounds(self):
        xs, ys = [], []
        for (cx, cy), (a, b), hx, hy in self.rects:
            for i in (-1, 1):
                for j in (-1, 1):
                    xs.append(cx + a * hx * i - b * hy * j)
                    ys.append(cy + b * hx * i + a * hy * j)
        return min(xs), max(xs), min(ys), max(ys)

    def clear(self, x, y, r):
        """(x, y) 半徑 r 的圓離所有佔用範圍與牙孔的距離"""
        g = 1e9
        for (cx, cy), (a, b), hx, hy in self.rects:
            dx, dy = x - cx, y - cy
            p, q = abs(dx * a + dy * b) - hx, abs(-dx * b + dy * a) - hy
            g = min(g, math.hypot(max(p, 0), max(q, 0)) + min(max(p, q), 0))
        for (hx, hy, hr, _) in self.holes:
            g = min(g, math.hypot(x - hx, y - hy) - hr)
        return g - r

    def spot(self, tx, ty, r, box, used=(), gap=1.0):
        """離目標點最近、不碰任何東西的位置（2 mm 一格）；used 是已經用掉的 (x, y, 半徑)"""
        x0, x1, y0, y1 = box
        best = None
        for i in range(int((x1 - x0) // 2) + 1):
            for j in range(int((y1 - y0) // 2) + 1):
                x, y = x0 + 2 * i, y0 + 2 * j
                far = math.hypot(x - tx, y - ty)
                if best and far >= best[0]:
                    continue
                if self.clear(x, y, r) < gap or any(math.hypot(x - a, y - b) - r - c < 3 for a, b, c in used):
                    continue
                best = (far, x, y)
        return best and best[1:]


class CameraRig:
    def __init__(self, ctx, data):
        self.ctx = ctx
        self.table = data['table']
        for k, v in {**DIMS, **(data.get('dims') or {})}.items():
            setattr(self, k, v)
        self.obst = list(data.get('obstacles') or [])
        self.postOff = 0
        self.postTop = -10                        # 主立柱頂端（沿光軸，從鏡頭前端起算）
        self.bolts = []                           # 鎖主立柱 T 槽的螺絲：(說明, 零件, [沿光軸的位置])

    # ------------------------------------------------------------ 間隙
    def static_gap(self, obbs):
        g, who = 1e9, ''
        for a in obbs:
            ca = V(a['c'])
            ra = math.hypot(*a['h'])
            for b in self.obst:
                if (V(b['c']) - ca).length - ra - math.hypot(*b['h']) > 60:
                    continue
                x = obb_gap(a, b)
                if x < g:
                    g, who = x, f"{a['name']} ↔ {b['name']}"
        return g, who

    @staticmethod
    def module(n):
        """內部間隙用的群組：相機與主立柱、每支條形光的燈與獨立立柱各一群；共用的板子不算"""
        import re as _re
        if any(k in n for k in ('base-plate', 'tilt-', 'light-deck', 'light-arm')):
            return None
        m = _re.search(r'bar-(?:light-)?([0-9]+)', n)
        return 'bar' + m.group(1) if m else 'coax' if 'coaxial' in n else 'cam'

    def internal_gap(self, obbs):
        g, who = 1e9, ''
        for i, a in enumerate(obbs):
            ma = self.module(a['name'])
            for b in obbs[i + 1:] if ma else ():
                mb = self.module(b['name'])
                if not mb or ma == mb or (V(a['c']) - V(b['c'])).length - math.hypot(*a['h']) - math.hypot(*b['h']) > 30:
                    continue
                x = obb_gap(a, b)
                if x < g:
                    g, who = x, f"{a['name']} ↔ {b['name']}"
        return g, who

    def made(self, name, material, size, note):
        if not self.ctx.fast:
            self.ctx.add_made(name, material, size, note)

    # ------------------------------------------------------------ 立柱角座
    def brackets(self, p, A, side, s, name, mount=None):
        """立柱兩側的 L 形角座：立片以 T 型螺帽鎖立柱側面、底片鎖安裝面；法蘭朝外。p：立柱軸與安裝面的交點；side：其中一側的方向"""
        ctx = self.ctx
        W, F, H, t, hl, hf = (40, 30, 36, 5, 22, 16) if s >= 40 else (20, 20, 25, 4, 16, 12)      # 寬、底片長、立片高、板厚、立片孔高、底片孔距立柱面
        dl, df = (8.5, 6.6) if s >= 40 else (5.5, 5.5)
        out = []
        for k, q in enumerate((side, -side)):
            def solid():
                return Box(W, t, H).moved(Pos(0, t / 2, H / 2)) + Pos(0, F / 2, t / 2) * Box(W, F, t) - hole_y(0, hl, dl / 2, t + 2, t + 1) - hole_z(0, hf, df / 2, t + 2, t + 1)
            out.append(ctx.place(solid, p + q * (s / 2), q.cross(A), A, f'{name}-bracket-{k}', boxes=[('', (0, t / 2, H / 2), (W, t, H)), ('-foot', (0, (F + t) / 2, t / 2), (W, F - t, t))]))
            if mount:
                mount.tap(p + q * (s / 2 + hf), 2.1, self.baseT - 3)
        if mount:
            mount.rect(p, side, s / 2 + F, W / 2)
        self.made(f'{name}-bracket', AL, f'L {F} × {H} × {t}，長 {W}', f'立柱角座（可用同尺寸市購角座代替）：立片 {"M8" if s >= 40 else "M5"}＋T 型螺帽鎖立柱側面 T 槽，底片 {"M6" if s >= 40 else "M5"} 鎖{"安裝面" if mount else " Y 滑板"}；每支立柱 2 件，法蘭朝外')
        return out

    # ------------------------------------------------------------ 相機到 Z 滑塊
    def side_plate(self, camC, A, d, cam, rid, top, h):
        """相機轉接板：從立柱側鎖相機底面 M3（沉頭），相機側鎖 Z 滑塊 M5 ×4"""
        t, w = self.plateT, 60
        zc = top - h / 2

        def solid():
            b = Box(t, w, h)
            for (y, z) in cat.cam_holes(cam):
                b = b - hole_x(y, z - zc, 1.7, t + 2, t / 2 + 1) - hole_x(y, z - zc, 3.0, 3.5, t / 2 + .5)
            for y in (-23, 23):
                for z in (h / 2 - 8, -h / 2 + 8):
                    b = b - hole_x(y, z, 2.75, t + 2, t / 2 + 1)
            return b
        self.made(f'{rid}-cam-side-plate', AL, dims_text(t, w, h), f'相機轉接板：{cam.get("camModel") or "相機"} 底面 M3 ×{len(cam["holes"]["pts"])}（Ø3.4 通孔＋沉頭，平頭螺絲鎖入 ≤ 3 mm），孔位依外形圖判讀、到貨以實品確認；M5 ×4 從相機側鎖 Z 滑塊；相機背面留 {self.cable} mm 給 USB3 鎖附線與 I/O 線')
        return self.ctx.place(solid, camC + d * (cam['bodyH'] / 2 + t / 2) + A * zc, d, A, f'{rid}-cam-side-plate', (t, w, h))

    def z_slider(self, c, A, d, rid, h, ph):
        """ㄇ形 Z 滑塊：背板貼立柱前面，兩側耳片的長孔對準立柱側面 T 槽；c 是背板中心，ph 轉接板長（M5 牙孔對齊）"""
        t, w, Z, s = self.slT, self.post + .4 + 2 * EAR, self.zTravel, self.post
        E, ex, ey = 28, t / 2 + 14, w / 2 - EAR / 2
        off = -(h - ph) / 2                                   # 轉接板與滑塊下緣對齊，滑塊可以往上多伸

        def solid():
            b = Box(t, w, h)
            for y in (-1, 1):
                b = b + Pos(ex, y * ey, 0) * Box(E, EAR, h)
                b = b - slot_y(t / 2 + s / 2, 0, 6.6, 2 * Z, y * ey, EAR + 2)
                for z in (ph / 2 - 8, -ph / 2 + 8):
                    b = b - hole_x(y * 23, off + z, 2.1, t, t / 2)
            for k in range(11):
                b = b - Pos(t / 2 + 1.5, w / 2, -Z + k * 5) * Box(3, 1.2, .6)      # 刻度（5 mm）
            return b
        self.made(f'{rid}-z-slider', HARD, dims_text(t + E, w, h), f'Z 向調整：ㄇ形套在主立柱上，兩側耳片長孔各 M6 ×1＋T 型螺帽鎖立柱側面，±{Z} mm，刻度 5 mm；背板 M5 牙孔 ×4 接相機轉接板')
        return self.ctx.place(solid, c, d, A, f'{rid}-z-slider', boxes=[('', (0, 0, 0), (t, w, h)), ('-ear-p', (ex, ey, 0), (E, EAR, h)), ('-ear-n', (ex, -ey, 0), (E, EAR, h))])

    def z_jack(self, c, A, d, rid):
        """Z 頂升塊：鎖在主立柱前面 T 槽、Z 滑塊正下方，兩支 M5 螺絲往上頂"""
        t, w, h = self.slT, 40, 28

        def solid():
            b = Box(t, w, h)
            for z in (-7, 7):
                b = b - hole_x(0, z, 3.3, t + 2, t / 2 + 1)
            for y in (-14, 14):
                b = b - hole_z(0, y, 2.1, h + 2, h / 2 + 1)
            return b
        self.made(f'{rid}-z-jack', STEEL, dims_text(t, w, h), 'Z 頂升塊：M6 ×2＋T 型螺帽鎖主立柱前面 T 槽，M5 頂升螺絲 ×2 往上頂 Z 滑塊，調好後背帽鎖緊、再鎖滑塊')
        return self.ctx.place(solid, c, d, A, f'{rid}-z-jack', (t, w, h))

    # ------------------------------------------------------------ XY 平台
    def xy_platform(self, P, A, d, rid, mount):
        """P：立柱軸與安裝面的交點。X 滑板的固定螺絲在 Y 滑板外側，Y 滑板的固定螺絲在立柱與角座外側，都從上面鎖得到"""
        ctx, S, L, T, XT = self.ctx, self.xy, self.xLong, self.xyT, self.xyTravel
        v = A.cross(d)
        out = []
        sx, sy = 34, L / 2 - 7                                 # X 滑板固定螺絲（M6）
        lx, ly = 37, 22                                        # Y 滑板固定螺絲（M6）
        pb = S / 2 + XT + 1 + 6                                # 推頂座中心（厚 12，內側離滑板最遠行程 1 mm）

        def xs():
            b = Box(S, L, T)
            for x in (-1, 1):
                for y in (-1, 1):
                    b = b - slot_z(x * sx, y * sy, 6.6, 2 * XT, 'x', T + 2) - hole_z(x * lx, y * ly, 2.5, T + 2, T / 2 + 1)
                for y in (-pb, pb):
                    b = b - hole_z(x * 9, y, 1.65, T + 2, T / 2 + 1)
            for k in range(5):
                b = b - Pos(-S / 2 + 2, -10 + k * 5, T / 2) * Box(4, .6, 1.2)
            return b
        out.append(ctx.place(xs, P + A * (T / 2), d, A, f'{rid}-x-slide', (S, L, T)))
        self.made(f'{rid}-x-slide', HARD, dims_text(S, L, T), f'X 向調整：M6 長孔 ×4 鎖安裝面（在 Y 滑板外側，上面鎖得到），±{XT} mm；M6 牙孔 ×4 接 Y 滑板、M4 牙孔 ×4 接 Y 推頂座；刻度 5 mm')

        def ys():
            b = Box(S, S, T)
            for x in (-1, 1):
                for y in (-1, 1):
                    b = b - slot_z(x * lx, y * ly, 6.6, 2 * XT, 'y', T + 2)
            for y in (-1, 1):
                b = b - hole_z(0, y * (self.post / 2 + 16), 2.5, T + 2, T / 2 + 1)
            return b - hole_z(0, 0, 4.5, T + 2, T / 2 + 1) - hole_z(0, 0, 7.5, 6.5, -T / 2 + 5.5)
        out.append(ctx.place(ys, P + A * (T * 1.5), d, A, f'{rid}-y-slide', (S, S, T)))
        self.made(f'{rid}-y-slide', HARD, dims_text(S, S, T), f'Y 向調整：M6 長孔 ×4 鎖 X 滑板（螺絲長度不可凸出 X 滑板底面），±{XT} mm；中心 M8 由下面沉頭（Ø15 深 5.5，用薄頭內六角）鎖主立柱端面；M6 牙孔 ×2 接角座')
        for k, sg in (('p', 1), ('n', -1)):
            def push():
                b = Box(28, 12, 12) - hole_y(0, -1, 2.1, 14, 7)
                for x in (-9, 9):
                    b = b - hole_z(x, 0, 2.25, 14, 7)
                return b
            # 局部 y 是頂推方向；螺絲軸在底面上 5 mm＝滑板厚的一半
            c = P + d * (sg * pb) + A * 6
            out.append(ctx.place(push, c, v, A, f'{rid}-x-push-{k}', (28, 12, 12)))
            out.append(ctx.place(push, P + v * (sg * pb) + A * (T + 6), d, A, f'{rid}-y-push-{k}', (28, 12, 12)))
            for y in (-9, 9):
                mount.tap(P + d * (sg * pb) + v * y, 1.65, 10)
        self.made(f'{rid}-push', STEEL, dims_text(28, 12, 12), 'X、Y 推頂座：M4 ×2 從上面鎖，M5 細牙推頂螺絲＋背帽頂滑板側面（螺絲軸對準滑板厚度中心）；每組 4 件')
        for x in (-1, 1):
            for y in (-1, 1):
                mount.tap(P + d * (x * sx) + v * (y * sy), 2.5, self.baseT - 3)
        mount.rect(P, d, S / 2 + XT, L / 2)
        for sg in (-1, 1):
            mount.rect(P + d * (sg * pb), d, 6, 14)
        return out

    # ------------------------------------------------------------ 光源
    def tilt_bracket(self, o, lx, A, out, rid, n, ln, holes):
        """條形光的傾角支架（一件式）：底片＋兩端耳片，M4 從端面鎖燈；holes：底片上的 M5 孔 [(x, y)]，y 朝 out"""
        ctx = self.ctx
        px = lx if A.cross(lx).dot(out) > 0 else -lx                  # 局部 y 朝外
        W, D, T, up = ln + 21, 26, 6, 35
        z0 = -33                                                       # 底片底面在燈中心下方 33 mm
        ex = ln / 2 + 8.5

        def solid():
            b = Pos(0, 0, z0 + T / 2) * Box(W, D, T)
            for sx in (-1, 1):
                b = b + Pos(sx * ex, 0, z0 + T + up / 2) * Box(4, 24, up) - hole_x(0, 0, 2.25, 6, sx * ex + 3)
            for (x, y) in holes:
                b = b - hole_z(x, y, 2.75, T + 2, z0 + T + 1)
            return b
        boxes = [('', (0, 0, z0 + T / 2), (W, D, T))] + [(f'-ear-{k}', (sx * ex, 0, z0 + T + up / 2), (4, 24, up)) for k, sx in (('p', 1), ('n', -1))]
        self.made(f'{rid}-bar-{n}-tilt-bracket', AL, dims_text(W, D, T + up), '條形光傾角支架（一件式）：兩端耳片各 M4 ×1 鎖燈的端面中心，鬆開可轉角度、調好鎖緊；底片 M5 ×2；燈的端面牙孔與出線位置以實品確認')
        return ctx.place(solid, o, px, A, f'{rid}-bar-{n}-tilt-bracket', boxes=boxes), px

    def deck(self, C, A, d, rid, top, x0, x1, y0, y1, holes, note, opening):
        """光源板：垂直光軸的板子，ㄇ形缺口套住主立柱，兩側耳片各 M6 ×2 鎖立柱側面 T 槽；座標原點 C（光軸上），top 是板頂沿光軸的位置"""
        T, s, H = 8, self.post, 34
        px, ey, hz = self.postOff, s / 2 + .2 + EAR / 2, top - H / 2
        x1, y0, y1 = max(x1, px + s / 2 + 2), min(y0, -30), max(y1, 30)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2

        def solid():
            b = Pos(cx, cy, top - T / 2) * Box(x1 - x0, y1 - y0, T)
            b = b - Pos(px - s / 2 - .2 + 50, 0, top) * Box(100, s + .4, 60)
            for y in (-1, 1):
                b = b + Pos(px, y * ey, hz) * Box(s, EAR, H)
                for z in (top - 13, top - 26):
                    b = b - hole_y(px, z, 3.3, EAR + 2, y * ey + EAR / 2 + 1)
            b = b - Pos(0, 0, top - T / 2) * Cylinder(opening, T + 2)
            for (x, y, r) in holes:
                b = b - hole_z(x, y, r, T + 2, top + 1)
            return b
        xn, hy = px - s / 2 - .2, s / 2 + .2                     # 缺口：外形分成立柱前面一塊、兩側各一條
        boxes = [('', ((x0 + xn) / 2, cy, top - T / 2), (xn - x0, y1 - y0, T))] + [(f'-side-{k}', ((xn + x1) / 2, (a + b) / 2, top - T / 2), (x1 - xn, b - a, T)) for k, a, b in (('p', hy, y1), ('n', y0, -hy))] + [(f'-ear-{k}', (px, y * ey, hz), (s, EAR, H)) for k, y in (('p', 1), ('n', -1))]
        self.bolts.append(('光源板', f'{rid}-light-deck', [top - 13, top - 26]))
        self.made(f'{rid}-light-deck', AL, dims_text(x1 - x0, y1 - y0, H), f'光源板（一件式）：缺口套住主立柱，兩側耳片各 M6 ×2＋T 型螺帽鎖立柱側面，沿立柱調高度；中央 Ø{2 * opening:g} 是相機視野；{note}')
        return self.ctx.place(solid, C, d, A, f'{rid}-light-deck', boxes=boxes)

    def arm(self, C, A, d, rid, n, top, reach, y, holes):
        """L 形懸臂：立片以 M6 ×2 鎖主立柱背面 T 槽，平片托住立柱正後方的條形光"""
        px = self.postOff + self.post / 2 + .2
        H, T, W, L = max(60, top - self.postTop + 44), 10, 50, reach - px      # 立片往下伸到兩顆 M6 都鎖得到立柱

        def solid():
            b = Pos(px + T / 2, y, top - H / 2) * Box(T, W, H) + Pos(px + L / 2, y, top - T / 2) * Box(L, W, T)
            for z in (top - H + 10, top - H + 26):
                b = b - hole_x(0, z, 3.3, T + 2, px + T + 1)
            for (hx, hy) in holes:
                b = b - hole_z(hx, hy, 2.1, T + 2, top + 1)
            return b
        self.bolts.append(('條形光懸臂', f'{rid}-bar-{n}-light-arm', [top - H + 10, top - H + 26]))
        self.made(f'{rid}-bar-{n}-light-arm', AL, dims_text(L, W, H), '條形光懸臂（一件式）：立片 M6 ×2＋T 型螺帽鎖主立柱背面 T 槽，沿立柱調高度；平片 M5 牙孔 ×2 接傾角支架')
        return self.ctx.place(solid, C, d, A, f'{rid}-bar-{n}-light-arm', boxes=[('', (px + T / 2, y, top - H / 2), (T, W, H)), ('-top', (px + L / 2, y, top - T / 2), (L, W, T))])

    # ------------------------------------------------------------ 一組支架
    def rig(self, item, dang, bside, mount):
        """dang：主立柱方向（垂直光軸平面內的角度，°）；bside：獨立立柱的條形光往外的距離要不要加大；mount：安裝面"""
        ctx = self.ctx
        r, lab = item['rig'], item.get('labels') or {}
        rid, cam = r['id'], r['camera']
        A, C0 = -V(cam['ey']), V(cam['o'])                 # 相機光軸（朝工件）、鏡頭前端
        e1, e2 = basis(A)
        d = e1 * math.cos(math.radians(dang)) + e2 * math.sin(math.radians(dang))   # 主立柱方向
        v = A.cross(d)
        tilt = bool((r.get('lean') or {}).get('deg'))
        parts = []
        bh, bl, lr, ll = cam['bodyH'], cam['bodyL'], cam['lensR'], cam['lensL']       # ll：鏡頭前緣到機身前面（含 C-mount 凸台）
        camC = C0 - A * (ll + bl / 2)
        parts.append(cat.camera_body(ctx, camC, A, d, cam, rid, lab.get('camera', 'camera')))
        ctx.obbs.append(cat.cable_zone(camC, A, d, cam, rid, self.cable))
        parts.append(cat.lens_body(ctx, C0, A, -d, lr, ll - cam['mountL'], rid, lab.get('lens', 'lens')))      # 鎖緊螺絲朝立柱反方向
        RG = cam.get('ring')
        if RG:   # 鏡頭前環形光：從鏡頭前緣往前（保護濾鏡在內孔裡）
            parts.append(cat.lens_ring_light(ctx, C0 + A * (RG['h'] / 2 + 2), A, d, RG['od'] / 2, RG['id'] / 2, rid, lab.get('lensRing', 'ring'), self.static_gap, RG['h']))
        if cam.get('lensFilter'):       # 保護窗：有濾鏡牙的鏡頭直接鎖保護濾鏡；沒有的用框式保護窗
            parts.extend(cat.filter_window(ctx, C0 + A * 2.5, A, d, lr, rid, cam.get('lensFilterThread') or 'M30.5'))
        else:
            parts.extend(cat.window(ctx, C0 + A * 6, A, d, lr + 8, rid))

        # 相機轉接板 → Z 滑塊 → 頂升塊；傾斜的組把滑塊往上移，省下方高度
        top, h = bl / 2 + 5, 2 * self.zTravel + 21.5
        ph = h - 17.5 if tilt else h
        low = top - ph                                         # 轉接板與滑塊的下緣（相對機身中心）
        parts.append(self.side_plate(camC, A, d, cam, rid, top, ph))
        slx = bh / 2 + self.plateT + self.slT / 2
        parts.append(self.z_slider(camC + d * slx + A * (low + h / 2), A, d, rid, h, ph))
        jack = low - 5 - 14
        z0 = -(ll + bl / 2)                                    # 機身中心沿光軸的位置
        self.bolts = [('Z 滑塊', f'{rid}-z-slider', [z0 + low + h / 2]), ('Z 頂升塊', f'{rid}-z-jack', [z0 + jack - 7, z0 + jack + 7])]
        parts.append(self.z_jack(camC + d * slx + A * jack, A, d, rid))
        P = mount.on(C0 + d * self.postOff, A)
        room = (camC - P).dot(A) + jack - 14 - self.zTravel - 2 * self.xyT
        if room < 0 and not ctx.fast:
            ctx.problems.append({'kind': 'travel', 'part': f'{rid}-z-jack', 'message': f'Z 滑塊降到最低時頂升塊會碰到 Y 滑板（差 {-room:.1f} mm）'})

        # 光源
        decks, postTop = [], -10
        self.postTop = min([-10] + [(V(L['o']) - C0).dot(A) - L['size'][1] / 2 - 3 for L in r['lights'] if L['kind'] == 'coaxial'])
        bars = [L for L in r['lights'] if L['kind'] == 'bar']
        post2 = self.post / 2
        for L in r['lights']:
            o, ly = V(L['o']), V(L['ey'])
            if L['kind'] == 'coaxial':
                sz = L['size']
                parts.extend(cat.coaxial_light(ctx, o, V(L['ex']), -ly, sz, rid, lab.get('coaxial', 'coaxial'), side=-d, led=L.get('led', 40), emit=L.get('emit', (50, 50)), port=L.get('port', 20)))
                t_ = (o - C0).dot(A) - sz[1] / 2
                hx, hy = sz[0] / 2 - 6, sz[2] / 2 - 6
                parts.append(self.deck(C0, A, d, rid, t_, -sz[0] / 2, 0, -30, 30, [(x, y, 2.75) for x in (-hx, hx) for y in (-hy, hy)], '同軸光從下面 M5 ×4 鎖附（鎖入 ≤ 4 mm）', 20))
                postTop = t_ - 3
            elif L['kind'] == 'bar':
                n, ln, lx = int(L['name'].split('-')[-1]), L['length'], V(L['ez'])       # ln：外長（含端蓋）；場景的條形光長邊沿本地 Z
                q = o - C0
                pos, along = perp(q, A) * (q - A * q.dot(A)).length, q.dot(A)
                if (r.get('lightCfg') or {}).get('kind') == 'sectorBars' and lx.dot(pos) > 0:
                    lx = -lx                                                             # 扇區條形光：出線端朝內側
                parts.append(cat.bar_light(ctx, o, lx, ly, ln, rid, n, L.get('part') or 'bar', L.get('emit')))
                lxh, out = perp(lx, A), perp(q, A)
                x, y = pos.dot(d), pos.dot(v)
                if not RG:                                                               # 沒有鏡頭環形光：裝在光源板上
                    b, px = self.tilt_bracket(o, lxh, A, out, rid, n, ln, [(-15, 0), (15, 0)])
                    parts.append(b)
                    decks.append((along - 33, x, y, px.dot(d), px.dot(v)))
                elif x > self.postOff + post2 + 12 and abs(y) < 12:                      # 立柱正後方：懸臂
                    b, px = self.tilt_bracket(o, lxh, A, out, rid, n, ln, [(-15, 0), (15, 0)])
                    parts.append(b)
                    parts.append(self.arm(C0, A, d, rid, n, along - 33, x + 13, y, [(x + px.dot(d) * s, y + px.dot(v) * s) for s in (-15, 15)]))
                else:                                                                    # 自己的立柱
                    off = 45 if n < len(bside) and bside[n] else 25                      # 立柱軸在燈中心外側
                    parts.extend(self.bar_post(o, lxh, A, out, off, rid, n, ln, mount))
        if decks:
            t_ = decks[0][0]
            holes = [(x + a * s, y + b * s, 2.1) for _, x, y, a, b in decks for s in (-15, 15)]
            xs = [x + a * s + c * 13 for _, x, y, a, b in decks for s in (-23, 23) for c in (-1, 1)]
            ys = [y + b * s + c * 13 for _, x, y, a, b in decks for s in (-23, 23) for c in (-1, 1)]
            parts.append(self.deck(C0, A, d, rid, t_, min(*xs, -45), max(xs), min(*ys, -45), max(ys), holes, f'M5 牙孔 ×{len(holes)} 接 {len(decks)} 支條形光的傾角支架', 38))
            postTop = t_ - 1
        if RG:
            postTop = min(postTop, -10)                                                  # 鏡頭環形光比立柱寬，立柱要在它下面

        # 主立柱（T 槽，平行光軸）與 XY 平台
        top_ = C0 + d * self.postOff + A * postTop
        foot = P + A * (2 * self.xyT)
        z0 = (foot - C0).dot(A)
        for what, part, zs in self.bolts if not ctx.fast else ():
            bad = [z for z in zs if z < z0 + 6 or z > postTop - 6]
            if bad:
                ctx.problems.append({'kind': 'fastening', 'part': part, 'message': f'{what}有 {len(bad)} 顆螺絲鎖不到主立柱（立柱沿光軸 {z0:.0f}～{postTop:.0f}，螺絲在 {"、".join(f"{z:.0f}" for z in bad)}）'})
        parts.append(extrusion(ctx, foot, top_, self.post, d, f'{rid}-main-post'))
        self.made(f'{rid}-main-post', f'鋁擠型 {self.post}×{self.post}（市購裁切）', f'長 {round((top_ - foot).length, 1):g}', '主立柱：底端面 M8 攻牙，由 Y 滑板下面鎖；四面 T 槽鎖 Z 滑塊、頂升塊、角座與光源架')
        parts.extend(self.brackets(foot, A, v, self.post, f'{rid}-main'))
        parts.extend(self.xy_platform(P, A, d, rid, mount))
        return parts, d, A

    def bar_post(self, o, lxh, A, out, off, rid, n, ln, mount):
        """獨立立柱的條形光：20×20 立柱在燈外側，L 形托架貼立柱內側面上下調整"""
        ctx, s = self.ctx, self.lpost
        b, px = self.tilt_bracket(o, lxh, A, out, rid, n, ln, [(-15, 0), (15, 0)])
        T, W, H = 6, 46, 60                                   # 托架：平片在傾角支架下面、立片貼立柱內側面往下
        face = off - s / 2 - .2
        L = face + 13
        z = -33                                               # 平片頂面

        def solid():
            c = Pos(0, face - L / 2, z - T / 2) * Box(W, L, T) + Pos(0, face - T / 2, z - H / 2) * Box(20, T, H)
            for x in (-15, 15):
                c = c - hole_z(x, 0, 2.1, T + 2, z + 1)
            for k in (z - H + 8, z - H + 22):
                c = c - hole_y(0, k, 2.75, T + 2, face + 1)
            return c
        self.made(f'{rid}-bar-{n}-post-clip', AL, dims_text(W, L, H), '條形光托架（一件式）：平片 M5 牙孔 ×2 接傾角支架，立片 M5 ×2＋T 型螺帽鎖 20×20 立柱，上下 ±15 mm')
        clip = ctx.place(solid, o, px, A, f'{rid}-bar-{n}-post-clip', boxes=[('', (0, face - L / 2, z - T / 2), (W, L, T)), ('-leg', (0, face - T / 2, z - H / 2), (20, T, H))])
        axis = o + out * off
        head = axis + A * (z - 15)                            # 立柱頂比平片低，托架可以再往下 15 mm 不頂到燈
        foot = mount.on(axis, A)
        low = (foot - o).dot(A) + 6 + 15 - (z - H + 8)       # 托架往下調 15 mm 時最下面那顆 M5 還要在立柱上
        if low > 0 and not ctx.fast:
            ctx.problems.append({'kind': 'fastening', 'part': f'{rid}-bar-{n}-post-clip', 'message': f'條形光托架往下調時會離開立柱（差 {low:.1f} mm）'})
        post = extrusion(ctx, foot, head, s, out, f'{rid}-bar-{n}-post')
        self.made(f'{rid}-bar-{n}-post', f'鋁擠型 {s}×{s}（市購裁切）', f'長 {round((head - foot).length, 1):g}', '光源立柱：底端兩側角座 M5 鎖底板')
        return [b, clip, post, *self.brackets(foot, A, A.cross(out), s, f'{rid}-bar-{n}', mount)]

    # ------------------------------------------------------------ 傾斜座
    def tilt_stand(self, item, tm, base):
        """傾斜安裝：安裝板＋兩片斜頂側板＋肋板；tm：安裝板頂面，base：底板頂面"""
        ctx, T, rid = self.ctx, self.baseT, item['rig']['id']
        deg = item['rig']['lean']['deg']
        x0, x1, y0, y1 = tm.bounds()
        x0, x1, y0, y1 = x0 - 4, x1 + 4, y0 - 4, y1 + 4
        w, h, G = x1 - x0, y1 - y0, 12
        c = tm.at((x0 + x1) / 2, (y0 + y1) / 2, -T / 2)
        gx = [x0 + G / 2 + 1.5, x1 - G / 2 - 1.5]
        box = lambda x: (x, x, y0 + 9, y1 - 9)
        screws, used = [], []
        for x in gx:
            for ty in (y0 + 12, y1 - 12):
                s = tm.spot(x, ty, 5.5, box(x), used, .4)
                if s:
                    screws.append(s)
                    used.append((*s, 5.5))
        if len(screws) < 4:
            ctx.problems.append({'kind': 'missing-hole', 'part': f'{rid}-tilt-plate', 'message': f'傾斜安裝板鎖側板的 M6 只放得下 {len(screws)} 個'})
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2

        def plate():
            b = Box(w, h, T)
            for (x, y) in screws:
                b = b - hole_z(x - mx, y - my, 3.3, T + 2, T / 2 + 1) - hole_z(x - mx, y - my, 5.5, 7.5, T / 2 + 1)
            for (x, y, r, dep) in tm.holes:
                b = b - hole_z(x - mx, y - my, r, dep, T / 2)
            return b
        out = [ctx.place(plate, c, tm.u, tm.n, f'{rid}-tilt-plate', (w, h, T))]
        toward = item['rig']['lean'].get('towardLabel')
        self.made(f'{rid}-tilt-plate', AL, dims_text(w, h, T), f'垂直光軸的安裝板（整組{"往 " + toward + " " if toward else ""}傾 {deg}°）：M6 沉頭 ×{len(screws)} 鎖側板頂面；牙孔接 X 滑板與 X 推頂座')
        # 側板：鉛直、斜頂貼安裝板底面；底面由底板下面 M6 鎖
        Z = V((0, 0, 1))
        hd = unit(tm.w - Z * tm.w.Z)                              # 傾斜方向的水平分量
        zb = base.o.Z
        ys = (y0 + 2, y1 - 2)
        for k, x in enumerate(gx):
            a, b_ = tm.at(x, ys[0], -T), tm.at(x, ys[1], -T)       # 斜頂兩端
            la, lb = 0, (b_ - a).dot(hd)
            zmax, zmin = max(a.Z, b_.Z) - zb, min(a.Z, b_.Z) - zb
            o_ = V((a.X, a.Y, zb)) + hd * (lb / 2) + Z * (zmax / 2)

            def gusset(x=x, o_=o_):
                fr = Plane(origin=o_, x_dir=hd, z_dir=Z)            # 局部 x 沿傾斜方向、y 是板厚、z 朝上
                inv = fr.location.inverse()
                cut = Plane(origin=tm.at(x, my, -T), x_dir=tm.w, z_dir=tm.n)
                blk = split(fr * Box(lb, G, zmax), bisect_by=cut, keep=Keep.BOTTOM)
                for (sx, sy) in screws:
                    if sx == x:
                        blk = blk - Plane(origin=tm.at(sx, sy, -T), x_dir=tm.w, z_dir=tm.n) * Pos(0, 0, -8) * Cylinder(2.5, 18)
                b = blk.moved(inv)
                for s in (-1, 1):
                    b = b - hole_z(s * (lb / 2 - 22), 0, 2.5, 18, -zmax / 2 + 18)
                for z in (-14, 14):
                    b = b - hole_y(rx, rz + z - zmax / 2, 3.3, G + 2, G / 2 + 1)
                return b
            hr = zmin + (zmax - zmin) * .5 - 14                    # 肋板高度：中間斜頂以下
            rx, rz = 0, hr / 2
            boxes = []
            for i in range(3):                                     # 給場景與間隙用：斜頂切成三段
                fx = -lb / 2 + lb * (i + .5) / 3
                zt = min(a.Z + (b_.Z - a.Z) * i / 3, a.Z + (b_.Z - a.Z) * (i + 1) / 3) - zb
                boxes.append((f'-{i}', (fx, 0, zt / 2 - zmax / 2), (lb / 3, G, zt)))
            out.append(ctx.place(gusset, o_, hd, Z, f'{rid}-tilt-gusset-{k}', boxes=boxes))
            for s in (-1, 1):
                base.through.append((*base.uv(o_ + hd * (s * (lb / 2 - 22))), rid))
            base.rect(V((o_.X, o_.Y, zb)), hd, lb / 2, G / 2)
        self.made(f'{rid}-tilt-gusset', AL, dims_text(lb, G, zmax), f'傾斜座側板 ×2（左右對稱）：頂面 {deg}° 斜面貼安裝板、公差 ±0.1°，M6 牙孔接安裝板；底面 M6 牙孔 ×2 由底板下面鎖；側面 Ø6.6 ×2 接肋板')
        rib = abs(gx[1] - gx[0]) - G
        mid = tm.at(mx, my, -T)
        cr = V((mid.X, mid.Y, zb + hr / 2))
        side = Z.cross(hd)

        def ribs():
            b = Box(rib, G, hr)
            for s in (-1, 1):
                for z in (-14, 14):
                    b = b - hole_x(0, z, 2.5, 18, s * rib / 2 + (0 if s > 0 else 18))
            return b
        out.append(ctx.place(ribs, cr, side, Z, f'{rid}-tilt-rib', (rib, G, hr)))
        self.made(f'{rid}-tilt-rib', AL, dims_text(rib, G, hr), '傾斜座肋板：兩端 M6 牙孔 ×2 由側板外面鎖')
        base.rect(V((cr.X, cr.Y, zb)), side, rib / 2, G / 2)
        lo, hi = sorted((tm.at(mx, y0, -T), tm.at(mx, y1, -T)), key=lambda p: p.Z)
        f = min(1, max(0, (zb + 70 - lo.Z) / (hi.Z - lo.Z)))              # 低的一端到 70 mm 高為止
        q = lo + (hi - lo) * f
        base.block = [*getattr(base, 'block', []), (V(((lo.X + q.X) / 2, (lo.Y + q.Y) / 2, zb)), side, w / 2, (q - lo).dot(hd) / 2 if hi.Z > lo.Z else 0)] if f > 0 else getattr(base, 'block', [])
        return out

    # ------------------------------------------------------------ 底板
    def base_plate(self, base, name, rids):
        ctx, T = self.ctx, self.baseT
        bounds = base.bounds()
        blocked = Mount(base.o, base.u, base.n)                        # 台面螺絲要避開的範圍：多了傾斜安裝板底下、高度不到 70 mm 的部分（短腳內六角扳手伸不進去）
        blocked.holes, blocked.rects = base.holes, list(base.rects)
        for (p, u, hx, hy) in getattr(base, 'block', []):
            blocked.rect(p, u, hx, hy)

        def layout(mx, my):
            """外框每邊留 mx、my：台面 M8 沉頭（四角，長邊超過 260 中間再加）與定位銷的位置"""
            x0, x1, y0, y1 = math.floor(bounds[0] - mx), math.ceil(bounds[1] + mx), math.floor(bounds[2] - my), math.ceil(bounds[3] + my)
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            used, bolts, pins, miss = [(x, y, 5.5) for x, y, _ in base.through], [], [], []
            mid = ([(cx, y0), (cx, y1)] if x1 - x0 > 260 else []) + ([(x0, cy), (x1, cy)] if y1 - y0 > 260 else [])
            for i, (tx, ty) in enumerate([(x0, y0), (x1, y0), (x0, y1), (x1, y1)] + mid):
                s = blocked.spot(tx, ty, 7, (x0 + 10.5, x1 - 10.5, y0 + 10.5, y1 - 10.5), used)
                if s and math.hypot(s[0] - tx, s[1] - ty) < 60:
                    bolts.append(s)
                    used.append((*s, 7))
                elif i < 4:
                    miss.append((tx, ty))
            for (tx, ty) in ((x0, cy), (x1, cy)):
                s = blocked.spot(tx, ty, 3, (x0 + 6, x1 - 6, y0 + 6, y1 - 6), used)
                if s:
                    pins.append(s)
                    used.append((*s, 3))
            return x0, x1, y0, y1, bolts, pins, miss
        tries = [layout(mx, my) for mx, my in ((2, 4), (4, 4), (8, 4), (4, 8), (8, 8))]
        x0, x1, y0, y1, bolts, pins, miss = min(tries, key=lambda t: (len(t[6]) + max(0, 2 - len(t[5])), (t[1] - t[0]) * (t[3] - t[2])))
        for (tx, ty) in miss:
            ctx.problems.append({'kind': 'missing-hole', 'part': name, 'message': f'底板角落（{tx:.0f}, {ty:.0f}）附近放不下台面 M8 螺絲'})
        w, h, cx, cy = x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2

        def solid():
            b = Box(w, h, T)
            for (x, y) in bolts:
                b = b - hole_z(x - cx, y - cy, 4.5, T + 2, T / 2 + 1) - hole_z(x - cx, y - cy, 7, 10, T / 2 + 1)
            for (x, y) in pins:
                b = b - hole_z(x - cx, y - cy, 3, T + 2, T / 2 + 1)
            for (x, y, _) in base.through:                             # 傾斜座側板：由下面沉頭
                b = b - hole_z(x - cx, y - cy, 3.3, T + 2, T / 2 + 1) - hole_z(x - cx, y - cy, 5.5, 8, -T / 2 + 7)
            for (x, y, r, dep) in base.holes:
                b = b - hole_z(x - cx, y - cy, r, dep, T / 2)
            return b
        note = f'{"、".join(rids)} 共用底板' if len(rids) > 1 else '底板'
        ctx.add_made(name, AL, dims_text(w, h, T), f'{note}：台面 M8 沉頭 ×{len(bolts)}（台面鑽攻）、定位銷 Ø6 ×{len(pins)} 回復位置；牙孔接 X 滑板（M6）、X 推頂座（M4）與光源立柱角座（M5）' + (f'；下面 M6 沉頭 ×{len(base.through)} 鎖傾斜座側板，要先鎖好再上台面；傾斜板下方的 M8 用短腳內六角扳手' if base.through else ''))
        return ctx.place(solid, base.at(cx, cy, -T / 2), base.u, base.n, name, (w, h, T))


def build(ctx, data, items, log=print, debug=False):
    """產生 camera-rig 樣板的每一組；回傳 [{ id, label, compound, parts, summary, choice, az }] 與共用結果"""
    R = CameraRig(ctx, data)
    prefix = data.get('prefix', 'MECH')
    Z, X = V((0, 0, 1)), V((1, 0, 0))
    out, all_obbs, groups = [], [], {}
    for item in items:
        groups.setdefault(item.get('base') or item['id'], []).append(item)
    top = R.table + R.baseT
    for gname, members in groups.items():
        base = Mount(V((0, 0, top)), X, Z)
        base.through = []
        rows = []
        for item in members:
            r, cam = item['rig'], item['rig']['camera']
            rid, A, C0 = r['id'], -V(cam['ey']), V(cam['o'])
            tilt = bool((r.get('lean') or {}).get('deg'))
            R.postOff = cam['bodyH'] / 2 + R.plateT + R.slT + R.post / 2

            def surface():
                if not tilt:
                    m = Mount(base.o, base.u, base.n)
                    m.through = []
                    return m
                # 傾斜安裝板頂面：Z 滑塊降到最低時頂升塊剛好在 Y 滑板上方 2 mm，也要留得下線材
                low = cam['bodyL'] / 2 + 5 - (2 * R.zTravel + 4) - 5 - 28 - R.zTravel - 2 * R.xyT - 2
                down = max(cam['lensL'] + cam['bodyL'] / 2 - low, cam['lensL'] + cam['bodyL'] + cam['connL'] + R.cable + 12)
                return Mount(C0 - A * down, unit(Z.cross(A)), A)
            e1, e2 = basis(A)
            tr = perp(V(item['robot']) - C0, A) if item.get('robot') else None
            ra = math.degrees(math.atan2(tr.dot(e2), tr.dot(e1))) if tr else None
            nbar = sum(1 for L in r['lights'] if L['kind'] == 'bar')

            def trial(dang, bside):
                ctx.obbs = []
                m = surface()
                parts, d, _ = R.rig(item, dang, bside, m)
                x0, x1, y0, y1 = m.bounds()
                ctx.obbs.append({'name': f'{rid}-tilt-plate' if tilt else f'{gname}-base-plate', 'c': list(m.at((x0 + x1) / 2, (y0 + y1) / 2, -R.baseT / 2)), 'ax': [list(m.u), list(m.w), list(m.n)], 'h': [(x1 - x0) / 2 + 4, (y1 - y0) / 2 + 4, R.baseT / 2]})
                return m, parts, d
            cached = ctx.choices.get(rid)
            best = (cached['gap'], cached['dang'], cached['with'], cached['barPostInward'], 0) if cached else None
            ctx.fast = True
            for dang in () if cached else range(0, 360, 30):
                off = abs((dang - ra + 180) % 360 - 180) if ra is not None else 180
                if off < item.get('exclude', 60):
                    continue
                seen = set()
                for bside in (tuple(bool(k >> i & 1) for i in range(nbar)) for k in range(2 ** nbar)):
                    trial(dang, bside)
                    sig = tuple(round(x, 1) for o in ctx.obbs for x in o['c'])
                    if sig in seen:                      # 這個方向沒有獨立立柱：內外側沒有差別
                        continue
                    seen.add(sig)
                    g, who = R.static_gap(ctx.obbs)
                    gi, wi = R.internal_gap(ctx.obbs)
                    if gi < g:
                        g, who = gi, '內部 ' + wi
                    score = min(g, 15) + off / 180 * 5   # 間隙 15 mm 以上就夠，之後比誰離手臂遠
                    if debug:
                        log(rid, dang, bside, round(g, 1), round(score, 1), who)
                    if best is None or score > best[4]:
                        best = (g, dang, who, list(bside), score)
            ctx.fast = False
            m, parts, d = trial(best[1], tuple(best[3]))
            ctx.obbs.pop()
            choice = {'gap': round(best[0], 1), 'dang': best[1], 'with': best[2], 'barPostInward': list(best[3]), 'postDirWorld': [round(d.X, 4), round(d.Z, 4), round(-d.Y, 4)]}
            if tilt:
                parts[0:0] = R.tilt_stand(item, m, base)
            else:
                base.holes += m.holes
                base.rects += m.rects
            rows.append((item, parts, d, choice, ctx.obbs))
            R.obst += [o for o in ctx.obbs]                # 後面的組要讓開這一組
        ctx.obbs = []
        name = f'{gname}-base-plate'
        plate = R.base_plate(base, name, [i['id'] for i in members])
        shared = list(ctx.obbs)
        for k, (item, parts, d, choice, obbs) in enumerate(rows):
            rid = item['id']
            own = {id(o) for o in obbs}
            keep, R.obst = R.obst, [o for o in R.obst if id(o) not in own]
            sg = R.static_gap(obbs)
            R.obst = list(data.get('obstacles') or [])
            sb = R.static_gap(shared)
            R.obst = keep
            sg = min(sg, sb, key=lambda t: t[0])
            choice['final'], choice['finalWith'] = round(sg[0], 1), sg[1]
            gi, wi = R.internal_gap(obbs)
            choice['internal'], choice['internalWith'] = (round(gi, 1), wi) if gi < 1e8 else (None, '')   # 沒有不同群組的零件靠近：None
            cz = next(o for o in obbs if o['name'].endswith('cable-zone'))
            choice['cableToBase'] = round(min(obb_gap(cz, o) for o in shared + obbs if any(s in o['name'] for s in ('base-plate', 'tilt-', '-push', 'x-slide'))), 1)
            if len(members) > 1:
                choice['base'] = gname
            lt = [q for q in parts if 'bar-light' in q.label]
            if len(lt) > 1:
                choice['lightSolidGap'] = round(min(lt[i].distance_to(lt[j]) for i in range(len(lt)) for j in range(i + 1, len(lt))), 1)
            if k == 0:                                     # 共用底板放在第一組的組合件裡
                parts.insert(0, plate)
            label = f'{prefix}-{rid}-fixture'
            asm = Compound(children=parts, label=label)
            bb = asm.bounding_box()
            out.append({'id': rid, 'label': label, 'compound': asm, 'choice': choice, 'az': math.degrees(math.atan2(d.Y, d.X)),
                        'summary': {'parts': [p.label for p in parts], 'bbox': [[round(x, 1) for x in bb.min], [round(x, 1) for x in bb.max]], 'postDirWorld': choice['postDirWorld']}})
            all_obbs += (shared if k == 0 else []) + obbs
    order = {i['id']: n for n, i in enumerate(items)}
    out.sort(key=lambda r: order[r['id']])
    return out, {'obbs': all_obbs, 'sceneExtra': []}


# 場景要畫的加工件（市購品由場景自己的模型畫）：名稱符合這些關鍵字的 OBB
SCENE_PARTS = r'base-plate|x-slide|y-slide|push|main-post|z-jack|z-slider|side-plate|tilt-|bar-[0-9]+-post|light-deck|light-arm|bracket'

# 製造包（package.py）：市購品只列進 BOM，不出圖
MARKET_PARTS = r'-(camera|lens|lens-ring-light|bar-light|coaxial-light|coaxial-half-mirror|protect-(window|filter))-?'
# 零件名稱 → 加工件表的名稱（表裡合併成一列的）；第三欄：表上的尺寸能不能和這個零件的外形比對
MADE_ALIAS = [(r'-[xy]-push-[pn]$', '-push', True), (r'-bracket-[01]$', '-bracket', True), (r'-tilt-gusset-[01]$', '-tilt-gusset', True)]

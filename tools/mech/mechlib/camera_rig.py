# 樣板 camera-rig：相機＋光源的可調固定機構（概念設計）。
# 由 MotorBodyAOI-1st 的支架腳本（2026-12 版）提升：演算法不變，站的常數（元件編號、手臂位置、排除角度、檔名前綴）改由資料給。
#
# 結構（每組）：相機轉接板 → Z 滑塊（長孔沿立柱 T 槽）→ 40×40 主立柱 → XY 可調平台（X、Y 滑板＋推頂螺絲座）→ 底板（台面 M8 沉頭＋定位銷）；
#   光源：同軸光支架（接主立柱）、條形光傾角支架＋20×20 立柱、分區環形光吊耳＋立柱；傾斜安裝（lean）時多一塊垂直光軸的安裝板、角度轉接塊與支撐立柱。
# 主立柱方向（垂直光軸平面內每 30°）、條形光立柱放內側或外側、環形光吊臂方向用窮舉挑：和周邊固定設備（obstacles）的靜態間隙最大、
#   且不朝手臂（robot）方向 ± exclude°。
#
# 資料（fixtures-data 的一個 assembly，座標都是 CAD 座標）：
#   { template: 'camera-rig', id, rig: {…相機與光源位姿…}, robot: [x, y, z], exclude: 60,
#     labels: { camera, lens, lensRing, coaxial, ring4 }（零件名稱裡的元件編號與型號） }
#   共用：data.table（台面高）、data.dims（尺寸，見 DIMS）、data.obstacles（周邊固定設備的 OBB）
import math
from build123d import Pos, Rot, Box, Cylinder, Plane, Compound, split, Keep
from .geom import V, unit, perp, basis, hole_x, hole_y, hole_z, slot_z, cbore, extrusion, post_bracket, obb_gap
from . import catalog as cat

DIMS = {
    'baseT': 15,      # 底板厚
    'xyT': 10,        # X、Y 滑板厚
    'xy': 100,        # 滑板邊長
    'xyOut': 15,      # XY 平台往立柱外側偏（相機正下方留給尾端直角接頭）
    'post': 40,       # 主立柱鋁擠型
    'lpost': 20,      # 光源立柱鋁擠型
    'plateT': 8,      # 相機側板厚
    'slT': 10,        # Z 滑塊厚
    'zTravel': 25,    # Z 行程 ±
    'xyTravel': 10,   # X、Y 行程 ±
    'cable': 45,      # 相機背面接頭以外的線材讓位
}


class CameraRig:
    def __init__(self, ctx, data):
        self.ctx = ctx
        self.table = data['table']
        d = {**DIMS, **(data.get('dims') or {})}
        self.baseT, self.xyT, self.xy, self.xyOut = d['baseT'], d['xyT'], d['xy'], d['xyOut']
        self.post, self.lpost, self.plateT, self.slT = d['post'], d['lpost'], d['plateT'], d['slT']
        self.zTravel, self.xyTravel, self.cable = d['zTravel'], d['xyTravel'], d['cable']
        self.obst = data.get('obstacles') or []
        self.feet = []
        self.tp = None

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
        """內部間隙用的群組：相機本體、每支條形光、環形光各一群；底板等共用件不算"""
        import re as _re
        if any(k in n for k in ('base-plate', 'tilt-plate', 'support-post', 'adapter', 'bridge')):
            return None
        m = _re.search(r'bar-(?:light-)?([0-9]+)', n)
        if m:
            return 'bar' + m.group(1)
        if 'ring4' in n:
            return 'ring4'
        return 'cam'

    def internal_gap(self, obbs):
        g, who = 1e9, ''
        for i, a in enumerate(obbs):
            ma = self.module(a['name'])
            if not ma:
                continue
            for b in obbs[i + 1:]:
                mb = self.module(b['name'])
                if not mb or ma == mb:
                    continue
                if (V(a['c']) - V(b['c'])).length - math.hypot(*a['h']) - math.hypot(*b['h']) > 30:
                    continue
                x = obb_gap(a, b)
                if x < g:
                    g, who = x, f"{a['name']} ↔ {b['name']}"
        return g, who

    # ------------------------------------------------------------ 加工件
    def side_plate(self, c, A, d, bw, bl, rid, cam):
        """相機轉接板：鎖相機底面 M3（平頭沉頭從立柱側鎖入，先鎖相機再把板子鎖上 Z 滑塊）＋接 Z 滑塊 M5 ×4"""
        ctx, t = self.ctx, self.plateT
        w, h = max(bw + 20, 50), bl + 25
        zc = -12.5                                        # 板子前端和機身前面齊平（不碰鏡頭），往後多 25 mm 接 Z 滑塊
        b = Box(t, w, h)
        for (y, z) in cat.cam_holes(cam):
            z = z - zc
            b = b - hole_x(y, z, 1.7, t + 2, t / 2 + 1) - hole_x(y, z, 3.0, 3.5, t / 2 + 0.5)
        for (y, z) in ((-22, -h / 2 + 8), (22, -h / 2 + 8), (-22, h / 2 - 8), (22, h / 2 - 8)):
            b = b - hole_x(y, z, 2.75, t + 2, t / 2 + 1)
        ctx.add_made(f'{rid}-cam-side-plate', 'A6061-T6 黑色陽極', f'{t} × {w} × {h}',
                     f'相機轉接板：{cam.get("camModel") or "相機"} 底面 M3 ×{len(cam["holes"]["pts"])}（Ø3.4 通孔＋沉頭，M3 平頭螺絲鎖入 ≤ 3 mm），孔位依外形圖判讀、到貨以實品確認；M5 ×4 接 Z 滑塊；相機背面留 {self.cable} mm 給 USB3 鎖附線與 I/O 線')
        return ctx.place(b, c + A * zc, d, A, f'{rid}-cam-side-plate', (t, w, h))

    def z_slider(self, c, A, d, bl, rid, t):
        """Z 滑塊：兩條長孔（M6，沿立柱 T 槽上下）＋M5 ×4 接側板＋刻度溝"""
        ctx, ZT = self.ctx, self.zTravel
        w, h = 60, bl + 40
        b = Box(t, w, h)
        for y in (-18, 18):
            b = b - Pos(0, y, 0) * Rot(0, 90, 0) * (Box(2 * ZT, 6.6, t + 2) + Pos(-ZT, 0, 0) * Cylinder(3.3, t + 2) + Pos(ZT, 0, 0) * Cylinder(3.3, t + 2))
        for (y, z) in ((-22, -(bl + 25) / 2 + 8), (22, -(bl + 25) / 2 + 8), (-22, (bl + 25) / 2 - 8), (22, (bl + 25) / 2 - 8)):   # 對齊轉接板的 M5 ×4
            b = b - hole_x(y, z, 2.1, t + 2, t / 2 + 1)
        for k in range(0 if ctx.fast else 11):
            b = b - Pos(t / 2, w / 2 - 3, -ZT + k * 5) * Box(1.2, 6, .6)             # 刻度（5 mm）
        ctx.add_made(f'{rid}-z-slider', 'A6061-T6 硬陽極', f'{t} × {w} × {h}', f'Z 向調整：M6 長孔 ×2 沿主立柱 T 槽上下 ±{ZT} mm、刻度 5 mm，頂部微調螺絲推頂後鎖緊')
        return ctx.place(b, c, d, A, f'{rid}-z-slider', (t, w, h))

    def z_stop(self, c, A, d, rid, t):
        """Z 微調塊：鎖在主立柱 T 槽、Z 滑塊正上方，M5 細牙推頂螺絲往下頂住滑塊，調好後背帽鎖緊"""
        ctx = self.ctx
        w, h = 60, 12
        b = Box(t, w, h) - hole_z(0, 0, 2.1, h + 2, h / 2 + 1)
        for y in (-18, 18):
            b = b - hole_x(y, 0, 3.3, t + 2, t / 2 + 1)
        ctx.add_made(f'{rid}-z-stop', 'S45C 黑染', f'{t} × {w} × {h}', 'Z 微調塊：M6 ×2 鎖主立柱 T 槽（Z 滑塊正上方），M5 細牙推頂螺絲＋背帽')
        return ctx.place(b, c, d, A, f'{rid}-z-stop', (t, w, h))

    def xy_platform(self, foot, A, d, rid):
        """XY 可調平台：X 滑板（M6 長孔沿 X）＋Y 滑板（長孔沿 Y）＋推頂螺絲座 ×4；主立柱底端 M8 鎖在 Y 滑板中心"""
        ctx, XY, XY_T, XY_OUT, XT = self.ctx, self.xy, self.xyT, self.xyOut, self.xyTravel
        v = unit(A.cross(d))
        pc = foot + d * XY_OUT                                       # 平台中心（往立柱外側偏）
        parts = []
        xb = Box(XY, XY + 30, XY_T)
        for (x, y) in ((-32, -32), (32, -32), (-32, 32), (32, 32)):
            xb = xb - slot_z(x, y, 6.6, 2 * XT, 'x', XY_T + 2)
        for (x, y) in ((-25, -57), (25, -57), (-25, 57), (25, 57)):
            xb = xb - hole_z(x, y, 2.1, XY_T + 2, XY_T / 2 + 1)                            # Y 推頂座 M5
        for (x, y) in ((-22, 0), (22, 0)):
            xb = xb - hole_z(x, y, 2.75, XY_T + 2, XY_T / 2 + 1)                           # 接 Y 滑板 M6（Y 長孔對應）
        for k in range(5):
            xb = xb - Pos(-XY / 2 + 2, -10 + k * 5, XY_T / 2) * Box(4, .6, 1.2)            # 刻度
        parts.append(ctx.place(xb, pc - A * (XY_T * 1.5), d, A, f'{rid}-x-slide', (XY, XY + 30, XY_T)))
        yb = Box(XY, XY, XY_T)
        for (x, y) in ((-22, 0), (22, 0)):
            yb = yb - slot_z(x, y, 6.6, 2 * XT, 'y', XY_T + 2)
        yb = yb - hole_z(-XY_OUT, 0, 4.5, XY_T + 2, XY_T / 2 + 1) - hole_z(-XY_OUT, 0, 7.5, 6, XY_T / 2 + 1)   # 主立柱 M8 沉頭（從下方鎖）
        for (x, y) in ((-XY_OUT - 14, -14), (-XY_OUT + 14, 14)):
            yb = yb - hole_z(x, y, 3.0, XY_T + 2, XY_T / 2 + 1)                            # 立柱角座 M6 ×2
        parts.append(ctx.place(yb, pc - A * (XY_T * .5), d, A, f'{rid}-y-slide', (XY, XY, XY_T)))
        for s in (-1, 1):
            blk = Box(16, 40, 22) - hole_x(0, 3, 2.1, 18, 9) - hole_z(0, -12, 2.75, 24, 12) - hole_z(0, 12, 2.75, 24, 12)
            parts.append(ctx.place(blk, pc + d * (s * (XY / 2 + 12)) - v * 40 - A * (2 * XY_T - 11), d * s * -1, A, f'{rid}-x-push-{"p" if s > 0 else "n"}', (16, 40, 22)))
            blk2 = Box(40, 16, 12) - hole_y(0, 0, 2.1, 18, 9)
            parts.append(ctx.place(blk2, pc + v * (s * (XY / 2 + 8)) - A * (XY_T - 6 - XY_T), d, A, f'{rid}-y-push-{"p" if s > 0 else "n"}', (40, 16, 12)))
        ctx.add_made(f'{rid}-x-slide', 'A6061-T6 硬陽極', f'{XY_T} × {XY} × {XY + 40}', f'X 向調整：M6 長孔 ×4 鎖底板，±{XT} mm，推頂螺絲座 ×2（M5）微調、刻度 5 mm')
        ctx.add_made(f'{rid}-y-slide', 'A6061-T6 硬陽極', f'{XY_T} × {XY} × {XY}', f'Y 向調整：M6 長孔 ×2 鎖 X 滑板，±{XT} mm，推頂螺絲座 ×2；中心 M8 沉頭鎖主立柱、角座 M6 ×2')
        ctx.add_made(f'{rid}-x-push / y-push', 'S45C 黑染', '16 × 40 × 22／40 × 16 × 12', '推頂螺絲座（M5 細牙推頂螺絲＋背帽）')
        corners = [pc + d * (a * (XY / 2 + 20)) + v * (b * (XY / 2 + 15)) for a in (-1, 1) for b in (-1, 1)]
        return parts, corners

    # ------------------------------------------------------------ 一組支架
    def rig(self, item, dang, hang=0, bside=()):
        """dang：主立柱方向（垂直光軸平面內的角度，°）；hang：分區環形光吊臂方向（°）；bside：每支條形光的立柱是否放內側"""
        ctx = self.ctx
        ctx.obbs, self.feet = [], []
        r, lab = item['rig'], item.get('labels') or {}
        rid = r['id']
        cam = r['camera']
        A = -V(cam['ey'])                     # 相機光軸（朝工件）
        C0 = V(cam['o'])                      # 鏡頭前端
        lean = r.get('lean')
        e1, e2 = basis(A)
        d = e1 * math.cos(math.radians(dang)) + e2 * math.sin(math.radians(dang))   # 主立柱方向
        parts = []
        tilt = lean and lean.get('deg')
        TABLE, BASE_T, XY_T, POST, LPOST, PLATE_T = self.table, self.baseT, self.xyT, self.post, self.lpost, self.plateT
        PLATFORM_Z = TABLE + BASE_T + 2 * XY_T
        TP = self.tp

        def foot(p, a=A, top=False):
            """從 p 沿 −a 走到支架底面（直立：底板頂面，主立柱是 XY 平台頂面；傾斜：安裝板頂面）"""
            if not tilt:
                z = PLATFORM_Z if top else TABLE + BASE_T
                q = p - a * ((p.Z - z) / a.Z)
            else:
                q = p - a * ((p - TP).dot(A) / a.dot(A) - (2 * XY_T if top else 0))
            if not top:
                self.feet.append(q)
            return q

        bw, bh, bl, lr, ll = cam['bodyW'], cam['bodyH'], cam['bodyL'], cam['lensR'], cam['lensL']   # ll：鏡頭前緣到機身前面（含 C-mount 凸台）
        camC = C0 - A * (ll + bl / 2)
        parts.append(cat.camera_body(ctx, camC, A, d, cam, rid, lab.get('camera', 'camera')))
        ctx.obbs.append(cat.cable_zone(camC, A, d, cam, rid, self.cable))
        parts.append(cat.lens_body(ctx, C0, A, d, lr, ll - cam['mountL'], rid, lab.get('lens', 'lens')))
        RG = cam.get('ring')
        if RG:   # 鏡頭前環形光：從鏡頭前緣往前（保護濾鏡在內孔裡）
            parts.append(cat.lens_ring_light(ctx, C0 + A * (RG['h'] / 2 + 2), A, d, RG['od'] / 2, RG['id'] / 2, rid, lab.get('lensRing', 'ring'), self.static_gap, RG['h']))
        parts.append(self.side_plate(camC + d * (bh / 2 + PLATE_T / 2), A, d, bw, bl, rid, cam))
        # 有同軸光時主立柱要在光箱外（光箱半寬 + 8 mm）：Z 滑塊加厚
        coax = [L for L in r['lights'] if L['kind'] == 'coaxial']
        slT = max(self.slT, (coax[0]['size'][0] / 2 + 8 - bh / 2 - PLATE_T) if coax else 0)
        parts.append(self.z_slider(camC - A * 12.5 + d * (bh / 2 + PLATE_T + slT / 2), A, d, bl, rid, slT))   # 和轉接板同中心（後移 12.5）
        postOff = bh / 2 + PLATE_T + slT + POST / 2
        postAxisTop = C0 + d * postOff

        barPost = {}
        postTopA = -10   # 主立柱頂端在鏡頭前端下方 10 mm（鏡頭環形光在鏡頭前端之上，不能碰）
        for L in r['lights']:
            o, lx, ly = V(L['o']), V(L['ex']), V(L['ey'])
            if L['kind'] == 'coaxial':
                sz = L['size']
                parts.extend(cat.coaxial_light(ctx, o, lx, -ly, sz, rid, lab.get('coaxial', 'coaxial'), side=-d, led=L.get('led', 40), emit=L.get('emit', (50, 50)), port=L.get('port', 20)))
                near = o + d * (sz[0] / 2 + 1)
                far = C0 + d * (postOff - POST / 2) + A * (o - C0).dot(A)
                ln_ = (far - near).length
                br = Box(10, 60, ln_)
                for z in (-ln_ / 2 + 12, ln_ / 2 - 12):
                    br = br - Pos(0, 0, z) * Rot(0, 90, 0) * (Box(20, 6.6, 12) + Pos(-10, 0, 0) * Cylinder(3.3, 12) + Pos(10, 0, 0) * Cylinder(3.3, 12))
                parts.append(ctx.place(br, (near + far) / 2, perp(A, unit(far - near)), unit(far - near), f'{rid}-coaxial-bracket', (10, 60, ln_)))
                ctx.add_made(f'{rid}-coaxial-bracket', 'A6061-T6 黑色陽極', f'10 × 60 × {round(ln_) + 40}', '同軸光箱 M5 ×4 鎖附；兩端 M6 長孔沿光軸調 ±10 mm，接主立柱 T 槽')
                postTopA = max(postTopA, (o - C0).dot(A) + 35)
            elif L['kind'] == 'bar':
                n = L['name'].split('-')[-1]
                ln = L['length']                                     # 外長（含端蓋）
                lx = V(L['ez'])                                      # 場景的條形光長邊沿本地 Z
                LC = r.get('lightCfg') or {}
                if LC.get('kind') == 'sectorBars' and int(n) < len(LC.get('bars', [])) and lx.dot(perp(o - C0, A)) > 0:
                    lx = -lx                                         # 扇區條形光：出線端朝內側（遠離外側的徑向條形光）
                parts.append(cat.bar_light(ctx, o, lx, ly, ln, rid, n, L.get('part') or 'bar', L.get('emit')))
                out = perp(o - C0, A)
                lxh = perp(lx, A)                                    # 燈長方向（投影到垂直光軸平面）
                aux = LC.get('aux') or {}
                bridge = aux.get('kind') == 'radialBar' and int(n) == len(LC['bars'])
                off = 35 if int(n) < len(bside) and bside[int(n)] else 18   # 立柱往外偏 18 或 35 mm（讓開 XY 平台）
                if bridge:
                    off = -5                                         # 掛在連接板上：底板就在燈正下方（寬 26）
                pcen = o - A * 30 + out * off                        # 立柱軸：燈下方 30 mm、往外 off
                pw = 26 if bridge else off + 8                       # 底板從燈中心外 5 mm 到立柱外 13 mm（掛燈：燈正下方寬 26）
                plate = Box(ln + 22, pw, 6) - hole_z(0, 0 if bridge else pw / 2 - 13, 2.75, 8, 4)
                for sx in (-1, 1):
                    plate = plate - hole_z(sx * (ln / 2 + 7), -pw / 2 + 7, 2.1, 8, 4)
                px_ = lxh if A.cross(lxh).dot(out) > 0 else -lxh          # 底板局部 y 朝外
                parts.append(ctx.place(plate, o - A * 30 + (out * ((off + 18) / 2) if not bridge else out * 0), px_, A, f'{rid}-bar-{n}-tilt-bracket', (ln + 22, pw, 6)))
                for sx in (-1, 1):
                    e = Box(4, 24, 36) - Pos(0, 0, 8) * Rot(0, 90, 0) * (Box(10, 4.4, 6) + Pos(-5, 0, 0) * Cylinder(2.2, 6) + Pos(5, 0, 0) * Cylinder(2.2, 6))   # 弧形長孔（示意，調角 ±30°）
                    parts.append(ctx.place(e, o + lxh * (sx * (ln / 2 + 8)) - A * 12, lxh, A, f'{rid}-bar-{n}-tilt-ear-{"p" if sx > 0 else "n"}', (4, 24, 36)))
                barPost[int(n)] = pcen
                if bridge and all(k in barPost for k in range(int(n))):
                    # 徑向條形光：下方是機架，不另立立柱；兩支 8 × 30 連接板鎖在兩支扇區條形光立柱頂端側面（三支燈共用ㄇ形框）
                    for k in range(int(n)):
                        q = barPost[k] - A * 7
                        s0 = pcen - A * 7
                        dv_ = perp(q - s0, A)
                        e_ = q - dv_ * (LPOST / 2 + .5)
                        ln_b = (e_ - s0).length
                        bb_ = Box(ln_b, 30, 8) - hole_z(-ln_b / 2 + 8, 0, 2.75, 10, 5)
                        bb_ = bb_ + Pos(ln_b / 2 - 2, 0, -12) * Box(4, 30, 24)                            # 端部耳片：往下貼立柱側面
                        for y in (-8, 8):
                            bb_ = bb_ - hole_x(y, -16, 3.3, 8, ln_b / 2 + 1)                                # M6 ×2＋T 型螺帽
                        parts.append(ctx.place(bb_, (s0 + e_) / 2, dv_, A, f'{rid}-bar-{n}-bridge-{k}', (ln_b, 30, 8)))
                    ctx.add_made(f'{rid}-bar-{n}-bridge', 'A6061-T6 黑色陽極', '8 × 30 × 長依位置（2 片）', '徑向條形光的連接板：一端 M6 鎖燈的傾角支架，另一端 M6 ×2＋T 型螺帽鎖扇區條形光立柱頂端側面（下方是機架，不另立立柱）')
                    ctx.add_made(f'{rid}-bar-{n}-tilt-bracket', 'A6061-T6 黑色陽極', f'6 × 24 × {ln + 16}（耳片 2 片）', '條形光兩端 M4 鎖耳片，弧形長孔調角 ±30°；中心 M6 鎖連接板')
                    continue
                arm0 = pcen - A * 3
                pf = foot(arm0)
                parts.append(extrusion(ctx, pf, arm0, LPOST, out, f'{rid}-bar-{n}-post'))
                parts.extend(post_bracket(ctx, pf, A, out, rid, f'bar-{n}', LPOST))
                ctx.add_made(f'{rid}-bar-{n}-tilt-bracket', 'A6061-T6 黑色陽極', f'6 × 24 × {ln + 16}（耳片 2 片）', f'條形光兩端 M4 鎖耳片，弧形長孔調角 ±30°；中心 M6＋T 型螺帽鎖 {LPOST}×{LPOST} 立柱（立柱上下 ±20 mm）')
                ctx.add_made(f'{rid}-bar-{n}-post', f'鋁擠型 {LPOST}×{LPOST}（市購裁切）', f'長 {round((arm0 - pf).length) + 6}', '光源立柱，底端 L 形角座 ×2 鎖底板（M5）')
            elif L['kind'] == 'ring4':
                rr = L['r']
                ax = V(L['ey'])
                parts.append(cat.ring4_light(ctx, o, ax, rr, rid, lab.get('ring4', 'ring4')))
                hdir = e1 * math.cos(math.radians(hang)) + e2 * math.sin(math.radians(hang))
                for sgn in (1, -1):
                    hx = perp(hdir, ax) * sgn
                    h0 = o + hx * (rr + 12)
                    h1 = h0 + hx * 30
                    hb = Box(8, 30, 40) - Pos(0, 0, 0) * Rot(0, 90, 0) * (Box(30, 6.6, 10) + Pos(-15, 0, 0) * Cylinder(3.3, 10) + Pos(15, 0, 0) * Cylinder(3.3, 10))
                    parts.append(ctx.place(hb, (h0 + h1) / 2, perp(A, hx), hx, f'{rid}-ring4-hanger-{"p" if sgn > 0 else "n"}', (8, 30, 40)))
                    pf = foot(h1 + hx * 10)
                    parts.append(extrusion(ctx, pf, h1 + hx * 10 + A * 4, LPOST, hx, f'{rid}-ring4-post-{"p" if sgn > 0 else "n"}'))
                    parts.extend(post_bracket(ctx, pf, A, hx, rid, f'ring4-{"p" if sgn > 0 else "n"}', LPOST))
                    ctx.add_made(f'{rid}-ring4-hanger-{"p" if sgn > 0 else "n"}', 'A6061-T6 黑色陽極', '8 × 30 × 40', '環形光吊耳，M6 長孔沿光軸調高 ±15 mm')
                    ctx.add_made(f'{rid}-ring4-post-{"p" if sgn > 0 else "n"}', f'鋁擠型 {LPOST}×{LPOST}（市購裁切）', f'長 {round((h1 - pf).length) + 14}', '環形光立柱，底端 L 形角座')

        # 保護窗：有濾鏡牙的鏡頭直接鎖保護濾鏡；沒有的用框式保護窗
        if cam.get('lensFilter'):
            parts.extend(cat.filter_window(ctx, C0 + A * 2.5, A, d, lr, rid, cam.get('lensFilterThread') or 'M30.5'))
        else:
            parts.extend(cat.window(ctx, C0 + A * 6, A, d, lr + 8, rid))

        # 主立柱（T 槽，平行光軸）：XY 平台頂面 → 頂端
        top = postAxisTop + A * postTopA
        pf = foot(top - A * 1, top=True)
        parts.append(extrusion(ctx, pf, top, POST, d, f'{rid}-main-post'))
        parts.append(self.z_stop(camC + A * ((bl + 40) / 2 + 2 + 6 - 12.5) + d * (bh / 2 + PLATE_T + slT / 2), A, d, rid, slT))
        parts.extend(post_bracket(ctx, pf, A, d, rid, 'main', POST))
        ctx.add_made(f'{rid}-main-post', f'鋁擠型 {POST}×{POST}（市購裁切）', f'長 {round((top - pf).length)}', '主立柱，端面 M8 攻牙接 Y 滑板；Z 滑塊以 T 型螺帽鎖在側面 T 槽')
        xyp, corners = self.xy_platform(pf, A, d, rid)
        parts.extend(xyp)
        for c in corners:
            self.feet.append(c - A * (2 * XY_T))
        return parts, d, A

    def tilt_frame(self, A, d):
        u, v = d, unit(A.cross(d))
        TP = self.tp
        cs = [((f - TP).dot(u), (f - TP).dot(v)) for f in self.feet]
        u0, u1 = min(c[0] for c in cs) - 30, max(c[0] for c in cs) + 30
        v0, v1 = min(c[1] for c in cs) - 30, max(c[1] for c in cs) + 30
        Cp = TP + u * ((u0 + u1) / 2) + v * ((v0 + v1) / 2)
        return u, v, Cp, (u1 - u0) / 2, (v1 - v0) / 2


def build(ctx, data, items, log=print, debug=False):
    """產生 camera-rig 樣板的每一組；回傳 [{ id, label, compound, parts, summary, choice, az }] 與共用結果"""
    R = CameraRig(ctx, data)
    TABLE, BASE_T, CABLE = R.table, R.baseT, R.cable
    prefix = data.get('prefix', 'MECH')
    out, all_obbs, tilt_fix = [], [], []
    for item in items:
        r = item['rig']
        rid = r['id']
        cam = r['camera']
        A = -V(cam['ey'])
        C0 = V(cam['o'])
        tilt = r.get('lean') and r['lean'].get('deg')
        R.tp = C0 - A * (cam['lensL'] + cam['bodyL'] + cam['connL'] + CABLE) if tilt else None   # 安裝板頂面：相機背面＋線材讓位
        robot = V(item.get('robot') or (0, 0, 0))
        e1, e2 = basis(A)
        tr = perp(robot - C0, A)
        ra = math.degrees(math.atan2(tr.dot(e2), tr.dot(e1)))
        ring = any(L['kind'] == 'ring4' for L in r['lights'])
        excl = item.get('exclude', 60)
        best = None
        cached = ctx.choices.get(rid)
        for dang in () if cached else range(0, 360, 30):
            if item.get('robot') and abs((dang - ra + 180) % 360 - 180) < excl:
                continue
            nbar = sum(1 for L in r['lights'] if L['kind'] == 'bar')
            for hang, bside in [(h_, tuple(bool(m >> i & 1) for i in range(nbar))) for h_ in (range(0, 180, 30) if ring else [0]) for m in range(2 ** nbar)]:
                ctx.fast = True
                made_n = len(ctx.made)
                R.rig(item, dang, hang, bside)
                del ctx.made[made_n:]
                ctx.fast = False
                ob = list(ctx.obbs)
                if not tilt:
                    xs = [p.X for p in R.feet]
                    ys = [p.Y for p in R.feet]
                    x0, x1, y0, y1 = min(xs) - 25, max(xs) + 25, min(ys) - 25, max(ys) + 25
                    w, h = max(x1 - x0, 150), max(y1 - y0, 150)
                    ob.append({'name': f'{rid}-base-plate', 'c': [(x0 + x1) / 2, (y0 + y1) / 2, TABLE + BASE_T / 2], 'ax': [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 'h': [w / 2, h / 2, BASE_T / 2]})
                g, who = R.static_gap(ob)
                gi, wi = R.internal_gap(ctx.obbs)
                if gi < g:
                    g, who = gi, '內部 ' + wi
                if debug:
                    log(rid, dang, bside, round(g, 1), who)
                if best is None or g > best[0]:
                    best = (g, dang, hang, who, bside)
        if cached:
            best = (cached['gap'], cached['dang'], cached['hang'], cached['with'], cached['barPostInward'])
        choice = {'gap': round(best[0], 1), 'dang': best[1], 'hang': best[2], 'with': best[3], 'barPostInward': list(best[4])}
        parts, d, A = R.rig(item, best[1], best[2], best[4])
        choice['postDirWorld'] = [round(d.X, 4), round(d.Z, 4), round(-d.Y, 4)]
        TP = R.tp
        if tilt:
            u, v, Cp, hu, hv = R.tilt_frame(A, d)
            p0 = Cp - A * BASE_T
            sx, sy = p0.X, p0.Y - 80
            pb = V((sx, sy, p0.Z - (A.X * (sx - p0.X) + A.Y * (sy - p0.Y)) / A.Z))
            ztop = pb.Z - 30
            sp = Box(80, 40, ztop - TABLE - BASE_T)
            for x in (-20, 20):
                sp = sp - Pos(x, 20, 0) * Box(8, 14, ztop - TABLE - BASE_T + 2) - Pos(x, -20, 0) * Box(8, 14, ztop - TABLE - BASE_T + 2)
            sup = Pos(pb.X, pb.Y, (TABLE + BASE_T + ztop) / 2) * sp
            sup.label = f'{rid}-support-post'
            blk = Pos(pb.X, pb.Y, ztop + 35) * Box(90, 90, 70)
            adapter = split(blk, bisect_by=Plane(origin=pb, x_dir=u, z_dir=A), keep=Keep.BOTTOM)
            for (x, y) in ((-30, -30), (30, -30), (-30, 30), (30, 30)):
                adapter = adapter - Pos(pb.X + x, pb.Y + y, ztop) * Cylinder(2.75, 20)
            adapter.label = f'{rid}-angle-adapter-{tilt}deg'
            tpb = Box(2 * hu, 2 * hv, BASE_T)
            for (x, y) in ((-hu + 15, -hv + 15), (hu - 15, -hv + 15), (-hu + 15, hv - 15), (hu - 15, hv - 15)):
                tpb = tpb - cbore(x, y, BASE_T / 2, 6.6, 11, 6.5, BASE_T)
            tplate = Plane(origin=Cp - A * (BASE_T / 2), x_dir=u, z_dir=A) * tpb
            tob = {'name': f'{rid}-tilt-plate', 'c': list(Cp - A * (BASE_T / 2)), 'ax': [list(u), list(v), list(A)], 'h': [hu, hv, BASE_T / 2]}
            notch = []
            for b in R.obst:
                if obb_gap(tob, b) < 15:
                    nb = Plane(origin=V(b['c']), x_dir=V(b['ax'][0]), z_dir=V(b['ax'][2])) * Box(*(2 * x + 30 for x in b['h']))
                    tplate = tplate - nb
                    notch.append(b['name'])
            tplate.label = f'{rid}-tilt-plate'
            ctx.frames[tplate.label] = Plane(origin=Cp - A * (BASE_T / 2), x_dir=u, z_dir=A)
            # 缺口投影到安裝板平面（u、v）取外框，板子扣掉缺口後切成方塊（給場景畫）
            holes = []
            for b in R.obst:
                if b['name'] in notch and obb_gap(tob, b) < 15:
                    bc, bax = V(b['c']), [V(x) for x in b['ax']]
                    cs = [bc + bax[0] * (i * (b['h'][0] + 15)) + bax[1] * (j * (b['h'][1] + 15)) + bax[2] * (k * (b['h'][2] + 15)) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
                    uv = [((c - Cp).dot(u), (c - Cp).dot(v)) for c in cs]
                    holes.append((min(a for a, _ in uv), max(a for a, _ in uv), min(b_ for _, b_ in uv), max(b_ for _, b_ in uv)))
            us = sorted({-hu, hu, *[max(-hu, min(hu, x)) for h_ in holes for x in h_[:2]]})
            vs = sorted({-hv, hv, *[max(-hv, min(hv, y)) for h_ in holes for y in h_[2:]]})
            for i in range(len(us) - 1):
                for j in range(len(vs) - 1):
                    cu, cv = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
                    if us[i + 1] - us[i] < 1 or vs[j + 1] - vs[j] < 1 or any(h_[0] < cu < h_[1] and h_[2] < cv < h_[3] for h_ in holes):
                        continue
                    tilt_fix.append({'name': f'{rid}-tilt-plate-{i}{j}', 'c': list(Cp - A * (BASE_T / 2) + u * cu + v * cv), 'ax': [list(u), list(v), list(A)], 'h': [(us[i + 1] - us[i]) / 2, (vs[j + 1] - vs[j]) / 2, BASE_T / 2]})
            tilt_fix.append({'name': f'{rid}-angle-adapter', 'c': list(Cp - A * (BASE_T + 10) + u * ((pb - Cp).dot(u)) + v * ((pb - Cp).dot(v))), 'ax': [list(u), list(v), list(A)], 'h': [45, 45, 10]})
            if notch:
                g = min(tplate.distance_to(Plane(origin=V(b['c']), x_dir=V(b['ax'][0]), z_dir=V(b['ax'][2])) * Box(*(2 * x for x in b['h']))) for b in R.obst if obb_gap(tob, b) < 60)
                choice['notch'] = {'with': notch, 'gap': round(g, 1)}
            else:
                ctx.obbs.append(tob)
            parts[0:0] = [sup, adapter, tplate]
            toward = (r.get('lean') or {}).get('towardLabel')
            ctx.add_made(f'{rid}-support-post', '鋁擠型 40×80（市購裁切）', f'長 {round(ztop - TABLE - BASE_T)}', '鉛直支撐立柱，底端角座鎖底板')
            ctx.add_made(f'{rid}-angle-adapter-{tilt}deg', 'A6061-T6 黑色陽極', f'90 × 90，斜面 {tilt}°', '立柱頂端的角度轉接塊，斜面垂直光軸、M6 ×4 鎖安裝板；角度公差 ±0.1°')
            ctx.add_made(f'{rid}-tilt-plate', 'A6061-T6 黑色陽極', f'{BASE_T} × {round(2 * hu)} × {round(2 * hv)}',
                         f'垂直光軸的安裝板（整組{"往 " + toward + " " if toward else ""}傾 {tilt}°），XY 平台與光源立柱鎖在上面；M6 沉頭 ×4' + ('；周邊機架處開缺口（間隙 15 mm）' if notch else ''))
            pts = [V((pb.X - 40, pb.Y - 20, 0)), V((pb.X + 40, pb.Y + 20, 0))]
            R.tp = None
        else:
            pts = R.feet
        xs = [p.X for p in pts]
        ys = [p.Y for p in pts]
        x0, x1, y0, y1 = min(xs) - 25, max(xs) + 25, min(ys) - 25, max(ys) + 25
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        w, h = max(x1 - x0, 150), max(y1 - y0, 150)
        bp = Box(w, h, BASE_T)
        for sx in (-1, 1):
            for sy in (-1, 1):
                bp = bp - cbore(sx * (w / 2 - 15), sy * (h / 2 - 15), BASE_T / 2, 9, 14, 9, BASE_T)   # 台面 M8 沉頭孔 ×4
        for sx in (-1, 1):
            bp = bp - hole_z(sx * (w / 2 - 15), 0, 3.0, BASE_T + 2, BASE_T / 2 + 1)                # 定位銷 Ø6 ×2
        if not tilt:
            cc = C0 - A * ((C0.Z - TABLE) / A.Z)
            lx, ly = cc.X - cx, cc.Y - cy
            if abs(lx) < w / 2 - 30 and abs(ly) < h / 2 - 30:
                bp = bp - Pos(lx, ly, 0) * Box(40, 40, BASE_T + 2)                                 # 相機尾端接頭讓位孔
        base = Pos(cx, cy, TABLE + BASE_T / 2) * bp
        base.label = f'{rid}-base-plate'
        ctx.add_made(f'{rid}-base-plate', 'A6061-T6 黑色陽極', f'{BASE_T} × {round(w)} × {round(h)}', '台面鑽攻 M8 × 4（沉頭）、定位銷 Ø6 × 2 回復位置；相機正下方開 40 × 40 讓位孔給尾端直角接頭；X 滑板 M6 ×4 與光源立柱角座 M5 攻牙')
        parts.insert(0, base)
        for q in parts:
            if q.label.endswith('base-plate') or 'adapter' in q.label or 'support-post' in q.label:
                bb = q.bounding_box()
                ctx.obbs.append({'name': q.label, 'c': list((bb.min + bb.max) / 2), 'ax': [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 'h': list((bb.max - bb.min) / 2)})
        all_obbs.extend(ctx.obbs)
        sg = R.static_gap(ctx.obbs)
        choice['final'], choice['finalWith'] = round(sg[0], 1), sg[1]
        gi, wi = R.internal_gap(ctx.obbs)
        choice['internal'], choice['internalWith'] = (round(gi, 1), wi) if gi < 1e8 else (None, '')   # 沒有不同群組的零件靠近：None
        cz = next(o for o in ctx.obbs if o['name'].endswith('cable-zone'))
        bases = [o for o in ctx.obbs + tilt_fix if o['name'].startswith(rid) and any(k in o['name'] for k in ('base-plate', 'tilt-plate', 'adapter', 'support-post'))]
        cb = min([obb_gap(cz, o) for o in bases] + [cz['c'][2] - abs(cz['h'][2] * cz['ax'][2][2]) - abs(cz['h'][0] * cz['ax'][0][2]) - abs(cz['h'][1] * cz['ax'][1][2]) - TABLE])
        choice['cableToBase'] = round(cb, 1)
        lt = [q for q in parts if 'bar-light' in q.label]
        if len(lt) > 1:
            choice['lightSolidGap'] = round(min(lt[i].distance_to(lt[j]) for i in range(len(lt)) for j in range(i + 1, len(lt))), 1)
        label = f'{prefix}-{rid}-fixture'
        asm = Compound(children=parts, label=label)
        bb = asm.bounding_box()
        out.append({'id': rid, 'label': label, 'compound': asm, 'choice': choice, 'az': math.degrees(math.atan2(d.Y, d.X)),
                    'summary': {'parts': [p.label for p in parts], 'bbox': [[round(v, 1) for v in bb.min.__iter__()], [round(v, 1) for v in bb.max.__iter__()]], 'postDirWorld': choice['postDirWorld']}})
    return out, {'obbs': all_obbs, 'sceneExtra': tilt_fix}


# 場景要畫的加工件（市購品由場景自己的模型畫）：名稱符合這些關鍵字的 OBB
SCENE_PARTS = r'bridge|base-plate|x-slide|y-slide|push|main-post|z-stop|z-slider|side-plate|tilt-bracket|tilt-ear|bar-[0-9]+-post|ring4-hanger|ring4-post|coaxial-bracket|support-post'

# 製造包（package.py）：市購品只列進 BOM，不出圖
MARKET_PARTS = r'-(camera|lens|lens-ring-light|bar-light|coaxial-light|coaxial-half-mirror|ring4-light|protect-(window|filter))-?'
# 零件名稱 → 加工件表的名稱（表裡合併成一列的）；第三欄：表上的尺寸能不能和這個零件的外形比對
MADE_ALIAS = [(r'-tilt-ear-[pn]$', '-tilt-bracket', False), (r'-[xy]-push-[pn]$', '-x-push / y-push', True), (r'-bridge-\d+$', '-bridge', True)]

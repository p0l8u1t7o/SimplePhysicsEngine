# 市購品的外形（概念設計用：外形、鎖孔、出線等看得出干涉的細節；不是原廠 CAD）。
# 品名與元件編號由資料給（label），這裡只管形狀；尺寸都來自場景同一份參數（站的 fixtures-data）。
import math
from build123d import Pos, Rot, Box, Cylinder
from .geom import V, unit, perp, hole_x, hole_y, hole_z


def cam_holes(cam):
    """底面鎖孔（機身局部座標）：[(橫向 y, 沿光軸 z)]；pts 是 [距 C-mount 前緣, 橫向]，z 以機身中心為 0、朝前為正"""
    l, ml = cam['bodyL'], cam['mountL']
    return [(across, l / 2 + ml - along) for along, across in cam['holes']['pts']]


def camera_body(ctx, camC, A, d, cam, rid, label):
    """工業相機（方形機身）：機身 h × w × l；前方 C-mount 凸台；後方 USB3 鎖附座與 I/O 接頭凸出 connL；底面 M3 牙孔；
       label：零件名稱（含元件編號與型號），例如 P-00335-JAI-GOX-12401M"""
    w, h, l, ml, mr, cl = cam['bodyW'], cam['bodyH'], cam['bodyL'], cam['mountL'], cam['mountR'], cam['connL']
    H = cam['holes']
    b = Box(h, w, l)
    b = b + Pos(0, 0, l / 2 + ml / 2) * (Cylinder(mr, ml) - Cylinder(12.7, ml + 1))     # C-mount 凸台（1"-32 UN-2B 內牙）
    ux, uy = cam['usb'][1], cam['usb'][0]
    ix, iy = cam['io'][1], cam['io'][0]
    b = b + Pos(h / 2 - ux, uy, -l / 2 - cl / 2) * Box(6, 18, cl)                       # USB3 Micro-B 鎖附座（含兩側螺絲）
    b = b + Pos(h / 2 - ix, iy, -l / 2 - cl / 2) * Cylinder(5, cl)                      # I/O 接頭
    if not ctx.fast:
        for (y, z) in cam_holes(cam):
            b = b - hole_x(y, z, 1.25, H['depth'], h / 2)                              # 底面 M3 牙孔（鑽 Ø2.5）
        for sy in (-1, 1):
            for sz in (-1, 1):
                b = b - Pos(0, sy * (w / 2 - 3), 0) * Pos(sz * (h / 2 - 3), 0, l / 2) * Cylinder(1.2, 2)   # 前面板外殼螺絲頭（外觀）
        b = b - Pos(h / 2 - 8, 9, -l / 2) * Cylinder(1.0, 2)                          # LED
    s_ = ctx.place(b, camC, d, A, f'{rid}-camera-{label}', obb=False)
    ctx.obbs.append({'name': s_.label, 'c': list(camC - A * (cl / 2)), 'ax': [list(d), list(unit(A.cross(d))), list(A)], 'h': [h / 2, w / 2, (l + cl) / 2]})
    return s_


def cable_zone(camC, A, d, cam, rid, cable):
    """相機背面的線材讓位區：機身斷面 × 背面往後 cable mm，只做檢查、不出實體"""
    l, cl = cam['bodyL'], cam['connL']
    c = camC - A * (l / 2 + cl + cable / 2)
    return {'name': f'{rid}-cable-zone', 'c': list(c), 'ax': [list(d), list(unit(A.cross(d))), list(A)], 'h': [cam['bodyH'] / 2, cam['bodyW'] / 2, cable / 2]}


def lens_body(ctx, C0, A, d, lr, ll, rid, label):
    """定焦鏡頭：鏡筒＋對焦環＋光圈環（滾花槽）＋鎖緊螺絲×2＋前緣倒角"""
    b = Cylinder(lr, ll)
    for zc, w in ((ll * .18, 9), (-ll * .18, 7)):
        ring = Pos(0, 0, zc) * (Cylinder(lr + 1.5, w) - Cylinder(lr - 1, w + 1))
        for k in range(0 if ctx.fast else 18):
            a = k * 20
            ring = ring - Pos((lr + 1.5) * math.cos(math.radians(a)), (lr + 1.5) * math.sin(math.radians(a)), zc) * Rot(0, 0, a) * Box(1.6, 1.0, w + 1)
        b = b + ring
    for zc in (ll * .18, -ll * .18):
        b = b + Pos(lr + 2.5, 0, zc) * Rot(0, 90, 0) * Cylinder(1.8, 4)
    b = b - Pos(0, 0, ll / 2) * Cylinder(lr - 4, 3)                                    # 前鏡片凹入
    return ctx.place(b, C0 - A * (ll / 2), d, A, f'{rid}-lens-{label}', (2 * lr + 6, 2 * lr + 6, ll))


def lens_ring_light(ctx, c, A, d, R, r_in, rid, label, gap_fn, H=16):
    """鏡頭前環形光：外殼＋擴散面凹入＋側面出線（出線朝 ±(A×d) 中離周邊設備遠的一側，gap_fn 算靜態間隙）"""
    v = unit(A.cross(d))
    opts = []
    for sg in (1, -1):
        ob = {'name': f'{rid}-lens-ring-cable', 'c': list(c + v * (sg * (R + 6))), 'ax': [list(d), list(v), list(A)], 'h': [5, 8, 5]}
        opts.append((gap_fn([ob])[0], sg, ob))
    g, sg, ob = max(opts, key=lambda x: x[0])
    b = Cylinder(R, H) - Cylinder(r_in, H + 2)
    b = b - Pos(0, 0, H / 2) * (Cylinder(R - 4, 3) - Cylinder(r_in + 4, 4))
    b = b + Pos(0, sg * (R + 6), 0) * Rot(90, 0, 0) * Cylinder(4.5, 12)
    ctx.obbs.append(ob)
    return ctx.place(b, c, d, A, f'{rid}-lens-ring-light-{label}', (2 * R, 2 * R, H))


def bar_light(ctx, o, lx, ly, L, rid, n, part, emit=None):
    """條形光：外長 L 含兩端端蓋、寬 32、高 26、發光面 emit × 26；外殼（發光面朝 −z）＋背面散熱鰭片＋擴散板凹入＋兩端端蓋＋出線"""
    W, H = 32, 26
    ln = L - 8                                                                          # 鋁殼本體（兩端各 4 mm 端蓋）
    b = Box(ln, W, H)
    b = b - Pos(0, 0, -H / 2) * Box(emit or ln - 8, W - 6, 3)                          # 擴散板凹入（發光面）
    for k in range(0 if ctx.fast else int((ln - 10) // 7)):
        b = b + Pos(-ln / 2 + 8 + k * 7, 0, H / 2 + 4) * Box(2, W - 4, 8)              # 散熱鰭片
    for sx in (-1, 1):
        b = b + Pos(sx * (ln / 2 + 2), 0, 0) * Box(4, W + 2, H + 2)                    # 端蓋
        b = b - hole_y(sx * (ln / 2 - 6), 0, 1.7, 8, W / 2 + 1)                        # 側面 M4（傾角支架）
        b = b - hole_y(sx * (ln / 2 - 6), 0, 1.7, 8, -W / 2 + 7)
    b = b + Pos(ln / 2 + 10, 0, 4) * Rot(0, 90, 0) * Cylinder(4, 12)                  # 出線
    s_ = ctx.place(b, o, lx, ly, f'{rid}-bar-light-{n}-{part}', obb=False)
    # 外形框貼實際外形：x 從 −(ln/2+4) 到出線端 ln/2+16、z 從發光面 −H/2 到鰭片 H/2+8
    yd = ly.cross(lx)
    ctx.obbs.append({'name': s_.label, 'c': list(o + lx * 6 + ly * 4), 'ax': [list(unit(lx)), list(unit(yd)), list(unit(ly))], 'h': [ln / 2 + 10, (W + 2) / 2, (H + 8) / 2 + 1]})
    return s_


def coaxial_light(ctx, o, lx, A, sz, rid, label, side=None, led=40, emit=(50, 50), port=20):
    """同軸光：本體（出光口朝工件、相機口）＋側面 LED 盒＋半反射鏡（45°）＋出線；sz = [寬, 光軸向高, 深]"""
    a, h, c = sz[0], sz[1], sz[2]
    b = Box(a, c, h)
    b = b - Pos(0, 0, h / 2) * Box(emit[0], emit[1], 10)                              # 出光口（發光面）
    b = b - Pos(0, 0, -h / 2) * Cylinder(port, 10)                                    # 相機口
    b = b + Pos(a / 2 + led / 2, 0, 0) * Box(led, c * .8, h * .8)                     # LED 段
    b = b + Pos(a / 2 + led + 6, 0, 0) * Rot(0, 90, 0) * Cylinder(4, 12)              # 出線
    for (x, y) in ((-a / 2 + 6, -c / 2 + 6), (a / 2 - 6, -c / 2 + 6), (-a / 2 + 6, c / 2 - 6), (a / 2 - 6, c / 2 - 6), (-a / 2 + 6, 0), (a / 2 - 6, 0)):
        b = b - hole_z(x, y, 2.1, 6, -h / 2 + 4)                                       # 相機側 6 × M5 深 4
    if side is not None:
        lx = side
    body = ctx.place(b, o, lx, A, f'{rid}-coaxial-light-{label}', obb=False)
    ctx.obbs.append({'name': body.label, 'c': list(o + lx * ((led + 12) / 2)), 'ax': [list(lx), list(A.cross(lx)), list(A)], 'h': [(a + led + 12) / 2, c / 2, h / 2]})
    mirror = ctx.place(Rot(0, 45, 0) * Box(a * .9, c * .8, 2), o, lx, A, f'{rid}-coaxial-half-mirror', obb=False)
    return [body, mirror]


def ring4_light(ctx, o, ax, rr, rid, label):
    """分區環形光：環體（4 區分割縫）＋內側擴散面＋4 個出線"""
    b = Cylinder(rr + 12, 18) - Cylinder(rr - 12, 20)
    for k in range(0 if ctx.fast else 4):
        a = 45 + k * 90
        b = b - Pos(rr * math.cos(math.radians(a)), rr * math.sin(math.radians(a)), 0) * Rot(0, 0, a) * Box(28, 2, 20)
        b = b + Pos(rr * math.cos(math.radians(a + 20)), rr * math.sin(math.radians(a + 20)), -14) * Cylinder(4, 10)   # 出線（朝下，不往外突出）
    b = b - Pos(0, 0, -9) * (Cylinder(rr + 4, 3) - Cylinder(rr - 8, 4))
    xd = perp(V((1, 0, 0)) if abs(ax.X) < .9 else V((0, 1, 0)), ax)
    s_ = ctx.place(b, o, xd, ax, f'{rid}-ring4-light-{label}', obb=False)
    ctx.obbs.append({'name': s_.label, 'c': list(o - ax * 5), 'ax': [list(xd), list(ax.cross(xd)), list(ax)], 'h': [rr + 12, rr + 12, 14]})
    return s_


def window(ctx, c, A, d, wr, rid):
    """框式保護窗（框＋玻璃，M2 ×3）"""
    frame = Cylinder(wr, 6) - Cylinder(wr - 4, 8)
    for k in range(3):
        a = k * 120 + 30
        frame = frame - hole_z((wr - 2) * math.cos(math.radians(a)), (wr - 2) * math.sin(math.radians(a)), 1.1, 8, 4)
    f = ctx.place(frame, c, d, A, f'{rid}-protect-window', (2 * wr, 2 * wr, 6))
    g = ctx.place(Cylinder(wr - 3, 2), c, d, A, f'{rid}-protect-window-glass', obb=False)
    return [f, g]


def filter_window(ctx, c, A, d, wr, rid, thread='M30.5'):
    """鎖在鏡頭濾鏡牙的保護濾鏡：框高 5、外徑同鏡筒"""
    frame = Cylinder(wr, 5) - Cylinder(wr - 2.5, 7)
    f = ctx.place(frame, c, d, A, f'{rid}-protect-filter-{thread}', (2 * wr, 2 * wr, 5))
    g = ctx.place(Cylinder(wr - 2.5, 1.5), c, d, A, f'{rid}-protect-filter-glass', obb=False)
    return [f, g]

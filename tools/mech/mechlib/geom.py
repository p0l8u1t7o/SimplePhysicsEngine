# 機構概念設計包的共用幾何（build123d）：放置、鑽孔、長孔、沉頭孔、鋁擠型、角座、OBB 間隙。
# 座標一律是 CAD 座標（mm）：X = 世界 x、Y = −世界 z、Z = 世界 y（台面、地面朝上是 +Z）。
# 由 MotorBodyAOI-1st 的支架腳本（2026-12 版）提升而來，幾何算法保持不變，產生的 STEP 和原腳本相同。
import math
from build123d import Vector, Plane, Pos, Rot, Box, Cylinder


def V(a):
    return Vector(*a)


def unit(v):
    return v / v.length


def perp(v, a):
    """v 扣掉沿 a 的分量後正規化"""
    return unit(v - a * v.dot(a))


def basis(A):
    """垂直 A 的兩個單位向量"""
    e1 = perp(V((1, 0, 0)) if abs(A.X) < .9 else V((0, 1, 0)), A)
    return e1, unit(A.cross(e1))


class Ctx:
    """一次產生的共用狀態：OBB（干涉檢查用的外形框）、加工件清單、只算外形的快速模式"""

    def __init__(self):
        self.obbs = []
        self.made = []
        self.problems = []        # 資料寫了、實體卻做不出來的地方（孔在零件外面…）：{ kind, part, message }，製造包列為待處理
        self.frames = {}          # 零件名稱 → 局部座標（Plane）：製造包把零件轉回自己的座標出圖
        self.fast = False
        self.choices = {}         # 上次挑好的方案（資料與程式都沒變才會給）：有就不重新窮舉

    def place(self, s, center, xd, zd, name, size=None, obb=True):
        """局部座標（原點在中心，x 沿 xd、z 沿 zd）的實體放到世界；size 給 OBB 半徑"""
        fr = Plane(origin=center, x_dir=xd, z_dir=zd)
        s = fr * s
        s.label = name
        self.frames[name] = fr
        if obb and size is not None:
            yd = zd.cross(xd)
            self.obbs.append({'name': name, 'c': list(center), 'ax': [list(unit(xd)), list(unit(yd)), list(unit(zd))], 'h': [size[0] / 2, size[1] / 2, size[2] / 2]})
        return s

    def add_made(self, name, material, size, note):
        """加工件（或市購裁切件）清單的一列：名稱、材質、尺寸、說明"""
        self.made.append((name, material, size, note))


def hole_z(x, y, r, depth, z0):
    """沿局部 z 的圓孔（從 z0 往 −z 鑽 depth）"""
    return Pos(x, y, z0 - depth / 2) * Cylinder(r, depth)


def hole_x(y, z, r, depth, x0):
    return Pos(x0 - depth / 2, y, z) * Rot(0, 90, 0) * Cylinder(r, depth)


def hole_y(x, z, r, depth, y0):
    return Pos(x, y0 - depth / 2, z) * Rot(90, 0, 0) * Cylinder(r, depth)


def slot_z(x, y, w, l, along='x', h=50):
    """沿局部 z 貫穿的長孔（寬 w、中心距 l，沿 along 方向）"""
    if along == 'x':
        return Pos(x, y, 0) * (Box(l, w, h) + Pos(-l / 2, 0, 0) * Cylinder(w / 2, h) + Pos(l / 2, 0, 0) * Cylinder(w / 2, h))
    return Pos(x, y, 0) * (Box(w, l, h) + Pos(0, -l / 2, 0) * Cylinder(w / 2, h) + Pos(0, l / 2, 0) * Cylinder(w / 2, h))


def cbore(x, y, z_top, d, D, cdepth, t):
    """沉頭孔（從 z_top 往下）"""
    return hole_z(x, y, d / 2, t + 2, z_top + 1) + hole_z(x, y, D / 2, cdepth + 1, z_top + 1)


def extrusion(ctx, p, q, s, up, name):
    """鋁擠型（s×s，四面 T 槽＋中心孔），從 p 到 q；up 決定斷面方向"""
    d = q - p
    zd = unit(d)
    xd = perp(up, zd)
    L = d.length
    slot_w, slot_d = (8, 7) if s >= 40 else (6, 5)
    b = Box(s, s, L)
    for (x, y, w, h) in ((s / 2, 0, slot_d * 2, slot_w), (-s / 2, 0, slot_d * 2, slot_w), (0, s / 2, slot_w, slot_d * 2), (0, -s / 2, slot_w, slot_d * 2)):
        b = b - Pos(x, y, 0) * Box(w, h, L + 2)
    b = b - Cylinder(3.5 if s >= 40 else 2.1, L + 2)
    return ctx.place(b, (p + q) / 2, xd, zd, name, (s, s, L))


def cyl_at(ctx, center, r, h, zd, name, r_in=0, extra=None):
    s = Cylinder(r, h)
    if r_in:
        s = s - Cylinder(r_in, h + 2)
    if extra:
        s = extra(s)
    xd = perp(V((1, 0, 0)) if abs(zd.X) < .9 else V((0, 1, 0)), zd)
    return ctx.place(s, center, xd, zd, name, (2 * r, 2 * r, h))


def post_bracket(ctx, p, A, d, rid, name, s=40):
    """立柱角座（L 形，兩片）"""
    v = unit(A.cross(d))
    out = []
    for k, dirv in enumerate((v, -v)):
        L = Box(s, 4, s) + Pos(0, -s / 2 + 2, -s / 2 + 2) * Box(s, s, 4)
        L = L - hole_y(0, 6, 2.75 if s >= 40 else 2.1, 6, 3) - hole_z(0, -s / 2 + 6, 2.75 if s >= 40 else 2.1, 6, -s / 2 + 5)
        c = p + dirv * (s / 2 + 2) + A * (s / 2)
        out.append(ctx.place(L, c, d, A, f'{rid}-{name}-bracket-{k}', obb=False))
    return out


def obb_gap(a, b):
    """兩個 OBB 的分離軸間隙（負值是穿插深度的下限）"""
    ca, cb = V(a['c']), V(b['c'])
    T = cb - ca
    A = [V(x) for x in a['ax']]
    B = [V(x) for x in b['ax']]
    axes = A + B + [x.cross(y) for x in A for y in B]
    g = -1e9
    for L in axes:
        if L.length < 1e-6:
            continue
        L = unit(L)
        ra = sum(a['h'][i] * abs(A[i].dot(L)) for i in range(3))
        rb = sum(b['h'][i] * abs(B[i].dot(L)) for i in range(3))
        g = max(g, abs(T.dot(L)) - ra - rb)
    return g


def frame_from_euler(rot_deg, order='XYZ'):
    """three.js 的 Euler（度，預設 XYZ）→ 旋轉矩陣的三個欄（局部 x、y、z 軸在父座標的方向）"""
    rx, ry, rz = (math.radians(a) for a in rot_deg)
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]]
    Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]
    Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]
    M = {'X': Rx, 'Y': Ry, 'Z': Rz}
    R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    for ax in order:
        m = M[ax]
        R = [[sum(R[i][k] * m[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    return [[R[0][j], R[1][j], R[2][j]] for j in range(3)]


def world_to_cad(v):
    """世界座標（three.js，y 朝上）→ CAD 座標"""
    return [v[0], -v[2], v[1]]

"""光學光線追蹤（開發書 W20）：讀一個工作檔，輸出模擬影像與量測值。

    python render.py <job.json> <輸出資料夾>

job（由 optics-rt.mjs 的 prepareJob 產生，視野與倍率先用 core/optics 算好，這裡不重抄公式）：
  { "setup": { camera, lens, light, scene }, "derived": { fov, mmPerPx, wd, magnification, telecentric, dof, blurPx },
    "defects": [{ kind, x, y, size, length, angle, tilt, depth }], "size": [1024, 768], "spp": 256, "seed": 1 }
輸出：image.png（整個視野）、linear.exr（同一張的感測器線性值）、defect-<n>.png／.exr（缺陷周圍，一格＝一個相機像素）、metrics.json。
結束代碼：0 完成、3 沒裝 mitsuba、4 這個方案不支援、5 沒有可用的後端。最後一行輸出 JSON。

座標：工件表面 z = 0、相機在 (0, 0, WD) 往下看、x 是視野寬度方向，單位 mm。影像往右 +x、往下 +y（和 core/optics/lighting.js 相同）。
"""
import json
import math
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
BUDGET_S = 35.0          # 算圖的時間上限（伺服器整件工作 60 秒）；不夠時減少取樣數並寫進結果
PASS_SAMPLES = 24_000_000  # GPU 每一輪的取樣數（避免顯示記憶體不足）


def stop(code, error):
    print(json.dumps({"ok": False, "code": code, "error": error}, ensure_ascii=False))
    sys.exit(code)


def pick_backend(mi):
    """依序試 CUDA、LLVM、scalar，真的算一張小圖才算可用。OPTICS_RT_BACKEND 可以指定只試哪一種。"""
    want = os.environ.get("OPTICS_RT_BACKEND", "").strip()
    order = [("cuda", "cuda_ad_mono"), ("llvm", "llvm_ad_mono"), ("scalar", "scalar_rgb")]
    tried = []
    for name, variant in order:
        if want and want != name:
            continue
        try:
            mi.set_variant(variant)
            scene = mi.load_dict({"type": "scene", "integrator": {"type": "path"}, "e": {"type": "constant"}, "r": {"type": "rectangle"},      # 要有形狀，才會真的用到光線求交
                                  "s": {"type": "perspective", "film": {"type": "hdrfilm", "width": 4, "height": 4}}})
            import numpy as np
            if not np.isfinite(np.array(mi.render(scene, spp=1))).all():
                raise RuntimeError("測試影像不正確")
            return name, tried
        except Exception as e:  # 任何後端問題都換下一種
            tried.append(f"{name}：{str(e).strip().splitlines()[0][:160] if str(e).strip() else type(e).__name__}")
    stop(5, "沒有可用的後端（" + "；".join(tried) + "）")


# ---------------- 幾何 ----------------
class Mesh:
    """收集三角形（每個三角形自己的頂點），寫成 PLY；法向量預設用三角形的面法向量。"""

    def __init__(self):
        self.v, self.n = [], []

    def tri(self, a, b, c, na=None, nb=None, nc=None, up=None):
        import numpy as np
        a, b, c = (np.asarray(p, float) for p in (a, b, c))
        f = np.cross(b - a, c - a)
        if np.linalg.norm(f) < 1e-14:
            return
        if up is not None and float(np.dot(f, up)) < 0:
            b, c, nb, nc, f = c, b, nc, nb, -f
        f = f / np.linalg.norm(f)
        for p, n in ((a, na), (b, nb), (c, nc)):
            self.v.append(p)
            self.n.append(f if n is None else n)

    def quad(self, a, b, c, d, up=None, n=None):
        n = n or (None,) * 4
        self.tri(a, b, c, n[0], n[1], n[2], up)
        self.tri(a, c, d, n[0], n[2], n[3], up)

    def write(self, path):
        import numpy as np
        v, n = np.asarray(self.v, "<f4"), np.asarray(self.n, "<f4")
        rows = np.hstack([v, n, v[:, :2]]).astype("<f4")      # 貼圖座標用工件座標（mm），刀紋才會連續
        k = len(v) // 3
        head = ("ply\nformat binary_little_endian 1.0\nelement vertex %d\n" % len(v)
                + "".join(f"property float {c}\n" for c in ("x", "y", "z", "nx", "ny", "nz", "u", "v"))
                + f"element face {k}\nproperty list uchar int vertex_indices\nend_header\n")
        faces = np.zeros(k, dtype=[("n", "u1"), ("i", "<i4", 3)])
        faces["n"] = 3
        faces["i"] = np.arange(k * 3).reshape(-1, 3)
        Path(path).write_bytes(head.encode("ascii") + rows.tobytes() + faces.tobytes())


def ray_hit(poly, c, ang):
    """從 c 往 ang 方向碰到凸多邊形 poly 的點。"""
    dx, dy = math.cos(ang), math.sin(ang)
    best = None
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        ex, ey = x2 - x1, y2 - y1
        den = dx * ey - dy * ex
        if abs(den) < 1e-15:
            continue
        t = ((x1 - c[0]) * ey - (y1 - c[1]) * ex) / den
        u = ((x1 - c[0]) * dy - (y1 - c[1]) * dx) / den
        if t > 0 and -1e-9 <= u <= 1 + 1e-9 and (best is None or t > best):
            best = t
    return (c[0] + dx * best, c[1] + dy * best)


def ring(mesh, outer, inner, c):
    """外框 outer 與洞 inner（都是凸的、都包住 c）之間的平面：在兩圈所有頂點的角度切開，逐段補四邊形。"""
    angs = sorted({round(math.atan2(y - c[1], x - c[0]), 12) for x, y in [*outer, *inner]})
    for i, a in enumerate(angs):
        b = angs[(i + 1) % len(angs)]
        o1, o2, i1, i2 = ray_hit(outer, c, a), ray_hit(outer, c, b), ray_hit(inner, c, a), ray_hit(inner, c, b)
        mesh.quad((*o1, 0), (*o2, 0), (*i2, 0), (*i1, 0), up=(0, 0, 1))


def footprint(f):
    """缺陷在表面上的輪廓（凸多邊形，工件座標）。"""
    s, x, y = f["size"], f["x"], f["y"]
    if f["kind"] == "刮傷":
        L, a = max(f["length"], s * 2.2), math.radians(f["angle"])
        t = min(s, L * 0.2)                                    # 兩端收尖
        pts = [(L / 2, 0), (L / 2 - t, s / 2), (-L / 2 + t, s / 2), (-L / 2, 0), (-L / 2 + t, -s / 2), (L / 2 - t, -s / 2)]
        return [(x + u * math.cos(a) - v * math.sin(a), y + u * math.sin(a) + v * math.cos(a)) for u, v in pts]
    if f["kind"] == "缺件":
        return [(x + s / 2, y + s / 2), (x - s / 2, y + s / 2), (x - s / 2, y - s / 2), (x + s / 2, y - s / 2)]
    return [(x + s / 2 * math.cos(2 * math.pi * i / 48), y + s / 2 * math.sin(2 * math.pi * i / 48)) for i in range(48)]


def bbox(poly, pad=0.0):
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    return min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad


def tile(mesh, rect, items, warn):
    """把矩形表面切成每塊最多一個缺陷，缺陷的位置留洞。切不開（重疊）或超出工件的缺陷略過並記下來。"""
    x0, y0, x1, y1 = rect
    inside = []
    for it in items:
        b = it["box"]
        if b[0] <= x0 or b[1] <= y0 or b[2] >= x1 or b[3] >= y1:
            warn.append(f"{it['f']['kind']}（{it['f']['x']:.2f}, {it['f']['y']:.2f}）超出工件範圍，沒有算")
            it["f"]["skip"] = True
        else:
            inside.append(it)
    items = inside
    if not items:
        mesh.quad((x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0), up=(0, 0, 1))
        return
    if len(items) == 1:
        f = items[0]["f"]
        ring(mesh, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], items[0]["poly"], (f["x"], f["y"]))
        return
    for axis in (0, 1):
        srt = sorted(items, key=lambda it: it["box"][axis])
        reach = -math.inf
        for i in range(len(srt) - 1):
            reach = max(reach, srt[i]["box"][axis + 2])
            nxt = srt[i + 1]["box"][axis]
            if nxt > reach:
                cut = (reach + nxt) / 2
                a = (x0, y0, cut, y1) if axis == 0 else (x0, y0, x1, cut)
                b = (cut, y0, x1, y1) if axis == 0 else (x0, cut, x1, y1)
                tile(mesh, a, srt[:i + 1], warn)
                tile(mesh, b, srt[i + 1:], warn)
                return
    last = items[-1]
    warn.append(f"{last['f']['kind']}（{last['f']['x']:.2f}, {last['f']['y']:.2f}）和其他缺陷重疊，沒有算")
    last["f"]["skip"] = True
    tile(mesh, rect, items[:-1], warn)


def defect_mesh(f, poly, floor):
    """缺陷本身的形狀：回傳 (網格, 材質種類)。"""
    m, x, y, s = Mesh(), f["x"], f["y"], f["size"]
    up = (0, 0, 1)
    if f["kind"] == "刮傷":
        L, a, d = max(f["length"], s * 2.2), math.radians(f["angle"]), f["depth"]
        t = min(s, L * 0.2)
        b1, b2 = ((x + u * math.cos(a), y + u * math.sin(a), -d) for u in (L / 2 - t, -L / 2 + t))
        p = [(*q, 0) for q in poly]
        m.tri(p[0], p[1], b1, up=up); m.tri(p[0], b1, p[5], up=up)
        m.quad(p[1], p[2], b2, b1, up=up); m.quad(p[5], b1, b2, p[4], up=up)
        m.tri(p[2], p[3], b2, up=up); m.tri(p[3], p[4], b2, up=up)
        return m, "scratch"
    if f["kind"] == "凹痕":
        R, d, n = s / 2, f["depth"], 12
        sph = (R * R + d * d) / (2 * d)                        # 球面凹坑的球半徑
        def pt(i, j):
            r, k = R * i / n, 2 * math.pi * j / 48
            z = -(math.sqrt(max(sph * sph - r * r, 0)) - (sph - d))
            return (x + r * math.cos(k), y + r * math.sin(k), min(0.0, z)), (-r * math.cos(k) / sph, -r * math.sin(k) / sph, math.sqrt(max(1 - (r / sph) ** 2, 0)))
        for i in range(n):
            for j in range(48):
                q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]
                m.quad(*[v[0] for v in q], up=up, n=[v[1] for v in q])
        return m, "surface"
    if f["kind"] == "髒污":
        for i in range(len(poly)):
            m.tri((x, y, 0), (*poly[i], 0), (*poly[(i + 1) % len(poly)], 0), up=up)
        return m, "dirt"
    for i in range(4):                                         # 缺件：四面側壁，底下看得到背景
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % 4]
        m.quad((ax, ay, 0), (bx, by, 0), (bx, by, floor), (ax, ay, floor), up=(x - (ax + bx) / 2, y - (ay + by) / 2, 0))
    return m, "wall"


def light_mesh(light, fov):
    """光源的發光面（法向量朝工件）。回傳 (網格, 發光面最低的高度, 有沒有擋在鏡頭前面, 說明)。"""
    import numpy as np
    def num(k, d):
        v = light.get(k)
        return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else d
    t, h, size, off = light.get("type"), num("distance", 50.0), num("size", None), num("offset", None)
    m, fw = Mesh(), max(fov)
    def patch(center, w, l, toward=(0, 0, 0)):
        c = np.asarray(center, float)
        n = np.asarray(toward, float) - c
        n /= np.linalg.norm(n)
        u = np.array([1.0, 0, 0]) if abs(n[0]) < 0.9 else np.array([0, 1.0, 0])
        u = u - n * np.dot(u, n); u /= np.linalg.norm(u)
        v = np.cross(n, u)
        m.quad(*(tuple(c + u * a * w / 2 + v * b * l / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))), up=tuple(n))
    if t == "背光":
        s = size or fw * 1.4
        m.quad((-s / 2, -s / 2, -h), (s / 2, -s / 2, -h), (s / 2, s / 2, -h), (-s / 2, s / 2, -h), up=(0, 0, 1))
        return m, -h, False, "背光板在工件下方"
    if t in ("同軸", "平面"):
        s = size or fw * 1.5
        patch((0, 0, h), s, s, (0, 0, 0))
        return m, h, True, "經半反射鏡入射，等效成鏡頭軸上的發光面" if t == "同軸" else "相機從發光面中央的開孔看下去（沒有算開孔的暗點）"
    if t == "點光":
        d = size or 10.0
        c = np.array([off or 0.0, 0, h]); n = -c / np.linalg.norm(c)
        u = np.cross(n, [0, 1.0, 0]); u /= np.linalg.norm(u); v = np.cross(n, u)
        p = [c + d / 2 * (u * math.cos(2 * math.pi * i / 32) + v * math.sin(2 * math.pi * i / 32)) for i in range(33)]
        for i in range(32):
            m.tri(tuple(c), tuple(p[i]), tuple(p[i + 1]), up=tuple(n))
        return m, h, abs(off or 0) < d / 2 + fw / 2, "圓形發光面"
    if t in ("條形", "線光"):
        o = off if off is not None else (h * 0.6 if t == "線光" else h)
        w = num("width", 10.0 if t == "線光" else 20.0)
        patch((0, o, h), size or 100.0, w)
        return m, h, abs(o) < fw / 2, "長方形發光面，朝工件中心"
    if t == "穹頂":
        R = max(size / 2 if size else 0, h, 40.0)
        hole, rim = num("hole", 40.0), math.radians(8)
        top = math.pi / 2 - math.asin(min(0.95, hole / 2 / R))
        def p(e, a):
            return (R * math.cos(e) * math.cos(a), R * math.cos(e) * math.sin(a), R * math.sin(e))
        for i in range(24):
            e0, e1 = rim + (top - rim) * i / 24, rim + (top - rim) * (i + 1) / 24
            for j in range(64):
                a0, a1 = 2 * math.pi * j / 64, 2 * math.pi * (j + 1) / 64
                q = p((e0 + e1) / 2, (a0 + a1) / 2)
                m.quad(p(e0, a0), p(e0, a1), p(e1, a1), p(e1, a0), up=(-q[0], -q[1], -q[2]))
        return m, R * math.sin(rim), False, "均勻發光的半球，頂上有相機孔"
    # 環形（預設）：發光帶朝工件中心傾斜
    r = size / 2 if size else 40.0
    w = num("width", max(8.0, r * 0.12))
    k = np.array([-r, -h]) / math.hypot(r, h)                  # (徑向, z) 的發光方向
    tr, tz = -k[1] * w / 2, k[0] * w / 2
    for j in range(96):
        a0, a1 = 2 * math.pi * j / 96, 2 * math.pi * (j + 1) / 96
        def q(sign, a):
            return ((r + sign * tr) * math.cos(a), (r + sign * tr) * math.sin(a), h + sign * tz)
        am = (a0 + a1) / 2
        m.quad(q(-1, a0), q(-1, a1), q(1, a1), q(1, a0), up=(k[0] * math.cos(am), k[0] * math.sin(am), k[1]))
    return m, h - abs(tz), False, "環形發光帶，朝工件中心"


# ---------------- 材質 ----------------
def band(wavelength):
    if not isinstance(wavelength, (int, float)):
        return "white"
    return "blue" if wavelength < 500 else "green" if wavelength < 590 else "red" if wavelength < 780 else "red"


def bsdf(mi, M, color, kind="surface", pol=False):
    """材質表 → Mitsuba 的 BSDF。kind：surface 一般表面、scratch 刮傷溝壁。pol：偏光片（鏡面反光剩 2%、漫射剩一半，和 core/optics 相同）。"""
    glare, dim = (0.02, 0.5) if pol else (1.0, 1.0)
    import numpy as np
    s = M.get("scratch", {}) if kind == "scratch" else {}
    two = lambda b: {"type": "twosided", "b": b}
    sp = lambda v: {"type": "spectrum", "value": float(v)}
    pick = lambda v: v[color] if isinstance(v, dict) else v
    if M["model"] == "metal":
        au, av = (s["alpha"], s["alpha"]) if s else M["alpha"]
        spec = {"type": "roughconductor", "material": "none", "distribution": "ggx", "alpha_u": au, "alpha_v": av, "specular_reflectance": sp(pick(M["reflect"]) * glare)}
        g = M.get("grooves")
        if g and not s:
            # 刀紋：每一道是刀鼻留下的圓弧，斜率在一個進給裡由 -slope 線性變到 +slope；沿 y 重複
            k = 64
            ny = np.sin(np.radians(g["slope"]) * (2 * (np.arange(k) + 0.5) / k - 1))
            tex = np.stack([np.zeros(k), ny, np.sqrt(1 - ny ** 2)], axis=1).reshape(k, 1, 3) * 0.5 + 0.5
            spec = {"type": "normalmap", "b": spec, "normalmap": {"type": "bitmap", "raw": True, "wrap_mode": "repeat", "bitmap": mi.Bitmap(tex.astype(np.float32)),
                                                                  "to_uv": mi.ScalarTransform4f().scale([1 / g["pitch"], 1 / g["pitch"], 1])}}
        return two({"type": "blendbsdf", "weight": float(s.get("mix", M["mix"])), "a": spec, "b": {"type": "diffuse", "reflectance": sp(M["diffuse"] * dim)}})
    if M["model"] == "glass" and not s:
        return {"type": "thindielectric", "int_ior": M["ior"]}
    return two({"type": "roughplastic", "distribution": "ggx", "int_ior": M["ior"], "alpha": s.get("alpha", M.get("alpha", 0.2)),
                "specular_reflectance": sp(glare), "diffuse_reflectance": sp(s.get("diffuse", pick(M.get("diffuse", 0.3))) * dim)})


# ---------------- 量測 ----------------
def coverage(poly, x0, y0, step, w, h, ss=8):
    """每個像素被凸多邊形蓋住的比例。"""
    import numpy as np
    xs = x0 + (np.arange(w * ss) + 0.5) * step / ss
    ys = y0 + (np.arange(h * ss) + 0.5) * step / ss
    X, Y = np.meshgrid(xs, ys)
    area = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
    ok = np.ones_like(X, bool)
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % len(poly)]
        ok &= ((bx - ax) * (Y - ay) - (by - ay) * (X - ax)) * (1 if area > 0 else -1) >= 0
    return ok.reshape(h, ss, w, ss).mean(axis=(1, 3))


def blur_x(img, px):
    """運動模糊：沿 x 的方形平均，長度可以不是整數。"""
    import numpy as np
    if px < 0.05:
        return img
    r = int(math.ceil((px - 1) / 2)) if px > 1 else 1
    k = np.array([max(0.0, min(0.5, px / 2 - i) + min(0.5, px / 2 + i)) if px > 0 else float(i == 0) for i in range(-r, r + 1)])
    k = np.clip(k, 0, 1)
    k /= k.sum()
    pad = np.pad(img, ((0, 0), (r, r)), mode="edge")
    return sum(k[i] * pad[:, i:i + img.shape[1]] for i in range(2 * r + 1))


def main():
    try:
        import numpy as np
        import mitsuba as mi
        import drjit as dr
    except ImportError as e:
        stop(3, f"沒有安裝 mitsuba（{e}）")
    job = json.loads(Path(sys.argv[1]).read_text("utf-8"))
    out = Path(sys.argv[2]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    book = json.loads((HERE / "materials.json").read_text("utf-8"))
    setup, d = job["setup"], job["derived"]
    sc, light, lens = setup.get("scene", {}), setup.get("light", {}), setup.get("lens", {})
    fov = d.get("fov") or [0, 0]
    if d.get("lineScan") or not fov[0] or not fov[1] or not d.get("mmPerPx"):
        stop(4, "線掃描還不支援光線追蹤" if d.get("lineScan") else "方案缺視野或解析度，先補齊相機與鏡頭")
    name = sc.get("material") or "霧面金屬"
    if name not in book["materials"]:
        stop(4, f"材質表沒有「{name}」")
    M, B = book["materials"][name], book["materials"].get(sc.get("background") or "黑色塑膠", book["materials"]["黑色塑膠"])
    backend, tried = pick_backend(mi)
    if backend != "cuda":
        dr.set_thread_count(max(1, (os.cpu_count() or 2) // 2))      # CPU 只用一半，留給同一台的其他程式
    color, warn = band(light.get("wavelength")), []
    wd, back = float(d["wd"]), light.get("type") == "背光"
    floor = -float(sc.get("backgroundDepth") or 1.0)

    # 缺陷補齊預設值
    defects = []
    for f in job.get("defects", []):
        f = {"x": 0.0, "y": 0.0, "angle": 0.0, **{k: v for k, v in f.items() if v is not None}}
        s = f["size"] = float(f.get("size") or 0.1)
        f["length"] = float(f.get("length") or s * 12)
        tilt = math.radians(float(f.get("tilt") or (10 if f["kind"] == "凹痕" else 20)))
        f["depth"] = float(f.get("depth") or (s / 2 * math.tan(tilt / 2) if f["kind"] == "凹痕" else s / 2 * math.tan(tilt)))
        if f["kind"] == "凹痕":
            f["depth"] = min(f["depth"], s / 2)
        defects.append(f)

    tgt = sc.get("target") or {}
    tw, th = float(tgt.get("w") or fov[0] * 1.2), float(tgt.get("h") or fov[1] * 1.2)
    items = [{"f": f, "poly": footprint(f)} for f in defects]
    for it in items:
        b = bbox(it["poly"])
        pad = 0.02 * max(b[2] - b[0], b[3] - b[1])
        it["box"] = (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad)
    parts, plate = [], Mesh()
    tile(plate, (-tw / 2, -th / 2, tw / 2, th / 2), items, warn)
    parts.append((plate, "surface"))
    items = [it for it in items if not it["f"].get("skip")]
    parts += [defect_mesh(it["f"], it["poly"], floor) for it in items]
    if not back:
        bg = Mesh()
        gx, gy = max(tw, fov[0]) * 0.8 + 5, max(th, fov[1]) * 0.8 + 5
        bg.quad((-gx, -gy, floor), (gx, -gy, floor), (gx, gy, floor), (-gx, gy, floor), up=(0, 0, 1))
        parts.append((bg, "background"))
    for b in sc.get("obstacles") or []:
        if not all(b.get(k) for k in ("w", "d", "h")):
            continue
        o, z0 = Mesh(), float(b.get("z") or 0) + 0.01
        x0, x1, y0, y1, z1 = b["x"] - b["w"] / 2, b["x"] + b["w"] / 2, b["y"] - b["d"] / 2, b["y"] + b["d"] / 2, z0 + b["h"]
        o.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), up=(0, 0, 1))
        for p, q, n in (((x0, y0), (x1, y0), (0, -1, 0)), ((x1, y0), (x1, y1), (1, 0, 0)), ((x1, y1), (x0, y1), (0, 1, 0)), ((x0, y1), (x0, y0), (-1, 0, 0))):
            o.quad((*p, z0), (*q, z0), (*q, z1), (*p, z1), up=n)
        parts.append((o, "wall"))

    lm, low, blocks, light_note = light_mesh(light, fov)
    top = min(wd, low - 0.05) if blocks else wd                  # 光源在鏡頭軸上時（同軸、平面），相機光線從發光面下方開始
    if blocks and any((b.get("z") or 0) + (b.get("h") or 0) > top for b in sc.get("obstacles") or []):
        warn.append("有障礙物比軸上的光源高，超出的部分沒有算遮擋")

    # 相機：薄透鏡（有景深）；遠心鏡頭放到很遠、保留同樣的收光角
    N = float(lens.get("fNumber") or lens.get("fMin") or 4)
    tele = bool(d.get("telecentric"))
    dist = max(wd, 2000.0) if tele else wd
    pupil = dist * float(d["magnification"]) / (2 * N) if tele else float(lens.get("focal") or 25) / N / 2
    excess = float(tgt.get("heightRange") or 0)
    defocus = excess / 2 if d.get("dof") and excess > d["dof"] else 0.0
    if defocus:
        warn.append(f"工件高低差超過景深，用離焦 {defocus:.2f} mm 的位置算")
    mpp = float(d["mmPerPx"])
    hpx, vpx = max(1, round(fov[0] / mpp)), max(1, round(fov[1] / mpp))
    size = job.get("size") or [1024, 768]
    k = min(size[0] / fov[0], size[1] / fov[1], 1 / mpp)
    W, H = max(8, round(fov[0] * k)), max(8, round(fov[1] * k))

    def sensor(w, h, crop=None):
        film = {"type": "hdrfilm", "width": w, "height": h, "pixel_format": "luminance", "component_format": "float32", "rfilter": {"type": "box"}}
        if crop:
            film.update(crop_offset_x=crop[0], crop_offset_y=crop[1], crop_width=crop[2], crop_height=crop[3])
        return {"type": "thinlens", "fov": 2 * math.degrees(math.atan(fov[0] / 2 / dist)), "fov_axis": "x", "aperture_radius": max(pupil, 1e-3),
                "focus_distance": dist - defocus, "near_clip": max(0.01, dist - top), "far_clip": dist * 10,
                "to_world": mi.ScalarTransform4f().look_at(origin=[0, 0, dist], target=[0, 0, 0], up=[0, 1, 0]),
                "film": film, "sampler": {"type": "independent"}}
    # 影像往下是 +y：Mitsuba 的列由上往下是 +y → -y，算完上下翻轉，所以裁切的列要用翻轉前的
    rois = []
    for it in items:
        b = bbox(it["poly"])
        n = int(min(256, max(64, math.ceil(max(b[2] - b[0], b[3] - b[1]) / mpp * 1.6))))
        cw, ch = min(n, hpx), min(n, vpx)
        i0 = min(max(0, round((it["f"]["x"] + fov[0] / 2) / mpp - cw / 2)), hpx - cw)
        j0 = min(max(0, round((it["f"]["y"] + fov[1] / 2) / mpp - ch / 2)), vpx - ch)
        if b[2] < -fov[0] / 2 or b[0] > fov[0] / 2 or b[3] < -fov[1] / 2 or b[1] > fov[1] / 2:
            warn.append(f"{it['f']['kind']} 在視野外，沒有量對比")
            continue
        rois.append({**it, "i0": i0, "j0": j0, "w": cw, "h": ch})

    # Mitsuba 開不了含中文的路徑：切到暫存資料夾、用相對的英文檔名讀寫，影像算完再由 Python 搬到輸出資料夾
    home = os.getcwd()
    with tempfile.TemporaryDirectory(prefix="optics-rt-") as tmp:
        os.chdir(tmp)
        pol = light.get("polarized") is True
        look = {"surface": bsdf(mi, M, color, pol=pol), "scratch": bsdf(mi, M, color, "scratch", pol), "background": bsdf(mi, B, color, pol=pol),
                "dirt": {"type": "twosided", "b": {"type": "diffuse", "reflectance": {"type": "spectrum", "value": 0.1 if pol else 0.2}}},
                "wall": {"type": "twosided", "b": {"type": "diffuse", "reflectance": {"type": "spectrum", "value": 0.06}}}}
        scene = {"type": "scene", "integrator": {"type": "path", "max_depth": 6}}
        for i, (m, kind) in enumerate(parts):
            if not m.v:
                continue
            p = f"part{i}.ply"
            m.write(p)
            scene[f"part{i}"] = {"type": "ply", "filename": p, "bsdf": look[kind]}
        p = "light.ply"
        lm.write(p)
        scene["light"] = {"type": "ply", "filename": p, "face_normals": True, "emitter": {"type": "area", "radiance": {"type": "spectrum", "value": 1.0}},
                          "bsdf": {"type": "diffuse", "reflectance": {"type": "spectrum", "value": 0.0}}}
        mi.set_log_level(mi.LogLevel.Error)
        views = [("full", sensor(W, H), W * H)] + [(i, sensor(hpx, vpx, (r["i0"], vpx - r["j0"] - r["h"], r["w"], r["h"])), r["w"] * r["h"]) for i, r in enumerate(rois)]
        loaded = mi.load_dict(scene)
        t_load = time.time() - t0
        want, seed0, images, used = int(job.get("spp") or 256), int(job.get("seed") or 1), {}, {}
        total = sum(v[2] for v in views)
        for vi, (key, sdict, px) in enumerate(views):
            cam = mi.load_dict(sdict)
            # 缺陷特寫的像素少，取樣加倍（對比由特寫量）；時間依像素數分配
            goal = want if key == "full" else want * 4
            left = BUDGET_S - (time.time() - t0)
            share = left if vi == len(views) - 1 else left * max(px / total, 1 / len(views)) if key != "full" else left * 0.6
            per = max(1, min(goal, PASS_SAMPLES // px)) if backend != "scalar" else 4
            acc, n, start, it = None, 0, time.time(), 0
            while n < goal:
                c = min(per, goal - n)
                img = np.array(mi.render(loaded, sensor=cam, spp=c, seed=seed0 * 1000 + vi * 100003 + it))
                acc = img * c if acc is None else acc + img * c
                n += c; it += 1
                el = time.time() - start
                if el + el / it > share:
                    break
                if backend == "scalar":
                    per = max(1, min(goal, int(per * 2)))
            a = (acc / n).astype(np.float64)
            a = a.mean(axis=2) if a.ndim == 3 else a
            images[key], used[key] = a[::-1], n
            if n < goal and key == "full":
                warn.append(f"時間有限，整個視野每像素取樣 {n}（要求 {goal}），影像雜訊較多")
        del loaded, cam
        os.chdir(home)

    # 運動模糊（相機像素）
    bpx = float(d.get("blurPx") or 0)
    images = {k_: blur_x(v, bpx * (mpp * W / fov[0] if k_ == "full" else 1)) for k_, v in images.items()}
    full, step = images["full"], fov[0] / W

    # 工件範圍內、離缺陷遠的地方當背景
    ax = -fov[0] / 2 + (np.arange(W) + 0.5) * step
    ay = -fov[1] / 2 + (np.arange(H) + 0.5) * step
    X, Y = np.meshgrid(ax, ay)
    on = (np.abs(X) < tw / 2 - step) & (np.abs(Y) < th / 2 - step)
    for it in items:
        b = bbox(it["poly"], 2 * step)
        on &= ~((X > b[0]) & (X < b[2]) & (Y > b[1]) & (Y < b[3]))
    if not on.any():
        on[:] = True
    med = float(np.median(full[on]))
    # 曝光規則：背景中位數放在滿刻度的 45%；暗場（背景幾乎全黑）改成最亮的 0.5% 放在 85%
    bright = max([float(np.quantile(v, 0.995)) for v in images.values()] + [1e-9])
    dark = med < 0.02 * bright
    gain = 0.85 / bright if dark else 0.45 / max(med, 1e-9)
    over = float((full[on] * gain >= 1).mean())
    # 均勻度：工件範圍切 8 × 8 格，每格平均的最小 ÷ 最大（先平均，不受雜訊影響）
    cells = []
    gi, gj = np.clip(((X / min(tw, fov[0]) + 0.5) * 8).astype(int), 0, 7), np.clip(((Y / min(th, fov[1]) + 0.5) * 8).astype(int), 0, 7)
    for a_ in range(8):
        for b_ in range(8):
            q = on & (gi == a_) & (gj == b_)
            if q.sum() >= 4:
                cells.append(float(full[q].mean()))
    uniform = min(cells) / max(cells) if cells and max(cells) > 1e-9 else None      # 背光時工件全黑，沒有均勻度可言

    results = []
    for i, r in enumerate(rois):
        img = images[i]
        x0, y0 = -fov[0] / 2 + r["i0"] * mpp, -fov[1] / 2 + r["j0"] * mpp
        cov = coverage(r["poly"], x0, y0, mpp, r["w"], r["h"])
        XX, YY = np.meshgrid(x0 + (np.arange(r["w"]) + 0.5) * mpp, y0 + (np.arange(r["h"]) + 0.5) * mpp)
        far = (cov == 0) & (np.abs(XX) < tw / 2 - mpp) & (np.abs(YY) < th / 2 - mpp)
        grow = cov > 0                                        # 離缺陷 2 像素內不算背景（鏡頭模糊）
        for _ in range(2 + int(math.ceil(bpx / 2))):
            g = np.pad(grow, 1)
            grow = g[1:-1, 1:-1] | g[:-2, 1:-1] | g[2:, 1:-1] | g[1:-1, :-2] | g[1:-1, 2:]
        ring_ = far & ~grow
        ring_ = ring_ if ring_.any() else far
        sig = float((img * cov).sum() / cov.sum()) if cov.sum() > 0 else 0.0
        bg = float(img[ring_].mean()) if ring_.any() else 0.0
        sd = float(img[ring_].std()) if ring_.any() else 0.0
        results.append({"kind": r["f"]["kind"], "x": r["f"]["x"], "y": r["f"]["y"], "size": r["f"]["size"], "depth": round(r["f"]["depth"], 5),
                        "signal": sig, "background": bg, "contrast": (sig - bg) / bg if bg > 1e-9 else None,
                        "polarity": "亮" if sig > bg else "暗", "backgroundStd": sd, "cnr": abs(sig - bg) / sd if sd > 0 else None,
                        "px": r["f"]["size"] / mpp, "image": f"defect-{i + 1}.png", "imageSize": [r["w"], r["h"]]})

    def save(img, stem):
        mi.Bitmap(img.astype(np.float32)[..., None]).write(f"{'linear' if stem == 'image' else stem}.exr")
        g = np.clip(np.round(img * gain * 255), 0, 255).astype(np.uint8)
        mi.Bitmap(g[..., None]).write(f"{stem}.png")
    with tempfile.TemporaryDirectory(prefix="optics-rt-") as tmp:
        os.chdir(tmp)
        save(full, "image")
        for i in range(len(rois)):
            save(images[i], f"defect-{i + 1}")
        os.chdir(home)
        for q in Path(tmp).iterdir():
            shutil.move(str(q), str(out / q.name))
    metrics = {"ok": True, "mode": "raytrace", "engine": f"mitsuba {mi.__version__}", "backend": backend, "tried": tried,
               "material": name, "materialVersion": book["version"], "calibrated": bool(M["calibrated"]),
               "size": [W, H], "mmPerPx": step, "spp": used["full"], "sppRequested": want, "seed": seed0,
               "defects": results, "uniformity": uniform, "overexposed": over,
               "exposure": {"gain": gain, "rule": "dark" if dark else "background", "note": "背景幾乎全黑，最亮的 0.5% 放在滿刻度 85%" if dark else "背景中位數放在滿刻度 45%"},
               "light": light_note, "warnings": warn, "seconds": {"load": round(t_load, 2), "total": round(time.time() - t0, 2)}}
    (out / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=1), "utf-8")
    print(json.dumps({"ok": True}))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()

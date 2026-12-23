"""評估簡報的「步驟流程總覽」與「步驟特寫」兩種頁（assessment_deck.py 呼叫）。

資料是 deck.mjs 整理好的 steps（來源：站的 deck-steps.json＋core/tools/steps.mjs 拍的 docs/steps/）：
    { "title", "note", "steps": [ { n, branch, group, groupTitle, title, seconds, image, points[≤3], marks[≤4] {text, x, y} } ] }
marks 的 x、y 是圖上的比例座標（左上角 0,0）；note 是總覽頁尾的說明；branch 是不在正常循環裡的步驟（異常、換料，需要時才做）。

- 總覽：依順序排的卡片，每列 4 張（只有一步時不出這一頁）；縮圖在三列時會上下裁切，保留標註所在的高度；同一組上方連著同一條色條並標組名，編號在縮圖左上角、時間在右下角，卡片之間有箭頭；branch 的步驟前後不畫箭頭、時間用淺底，不會被當成循環的一部分加進節拍。
- 特寫：每頁 2 步、盡量同一組；標註是原生的文字框、引線與圓圈，引線黏在兩端（在 PowerPoint 拖動文字框時引線會跟著）。
文字一律先估寬度再排（不靠 PowerPoint 的自動縮放：縮放比例要等到編輯時才會重算）。
"""
import math
import re
import unicodedata

NOTE = "3D 動畫截圖（示意）"
NOTE_TIME = "時間是 3D 排程計算值"
PER_ROW = 4  # 總覽每列張數
PER_PAGE = 12  # 總覽每頁最多張數
# 組別色：避開 zqdeck 的語意色（完成／風險／阻塞），每一色配白字的對比都 ≥ 4.5
GROUP_COLORS = ("1F497D", "2A7388", "7A5C9E", "8A5F27", "5A6675", "4F7330", "8C4A6B")
TOP, BOT = 1.38, 6.66  # 這兩種頁的內容上下界（標題區到 1.27，頁尾註記從 6.81 開始）


# ---------------------------------------------------------------- 文字寬度（以字級為 1；係數對過微軟正黑體粗體）
def em(text):
    w = 0.0
    for ch in str(text):
        if unicodedata.east_asian_width(ch) in "WFA":
            w += 1.0
        elif ch in "MW@%":
            w += 1.02
        elif ch in "mw":
            w += 0.9
        elif ch.isupper():
            w += 0.69
        elif ch.isdigit():
            w += 0.6
        elif ch.isalpha():
            w += 0.57
        elif ch in " \u00a0":
            w += 0.26
        else:
            w += 0.5
    return w


def wrap(text, width):
    """照寬度（em）估換行：中文逐字、英數整詞；結尾標點跟著前一個字。回傳各行文字。"""
    lines, cur = [], ""
    for tok in re.findall(r"[A-Za-z0-9.,%/+\-_#°\u00a0]+[，。、；：）」！？]*|[^\sA-Za-z0-9][，。、；：）」！？]*|\s+", str(text)):
        if em(cur + tok.rstrip()) <= width or not cur:
            cur += tok
        else:
            lines.append(cur.rstrip())
            cur = tok.lstrip()
        while em(cur.rstrip()) > width:  # 一個詞就超過整行：硬切
            k = max(1, next((i for i in range(1, len(cur) + 1) if em(cur[:i]) > width), len(cur)) - 1)
            lines.append(cur[:k])
            cur = cur[k:]
    if cur.strip():
        lines.append(cur.rstrip())
    return lines or [""]


def fit(text, width, lines=1):
    """放不進 lines 行就截短加「…」。width 以 em 計。數字和單位之間改成不斷行空白（不會變成行尾 6、下一行 mm）。"""
    text = re.sub(r"(?<=\d) (?=[A-Za-z%°µ])", "\u00a0", " ".join(str(text or "").split()))
    if len(wrap(text, width)) <= lines:
        return text
    while text and len(wrap(text + "…", width)) > lines:
        text = text[:-1].rstrip()
    return text + "…"


def short_group(title):
    """「A 取料：伺服器全程不離開支撐面」→「A 取料」"""
    return re.split(r"[：:]", title or "", maxsplit=1)[0].strip()


def seconds_text(v):
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or v < 0:
        return ""
    return f"{v:,.0f} s" if v >= 100 else f"{v:.1f} s"


# ---------------------------------------------------------------- 分頁
def group_key(step):
    return step.get("group") or step.get("groupTitle") or ""


def overview_pages(steps):
    """12 步以內一頁；超過時每頁最多 12 步，切在接近平均的位置，盡量在換組的地方或整列。"""
    n = len(steps)
    if n <= PER_PAGE:
        return [steps]
    if n > 2 * PER_PAGE:  # 設定檔上限是 16 步，這裡只是保險
        return [steps[:PER_PAGE], *overview_pages(steps[PER_PAGE:])]

    def cost(k):
        return abs(k - n / 2) + (0 if group_key(steps[k - 1]) != group_key(steps[k]) else 1.5) + (0 if k % PER_ROW == 0 else 1.25)

    k = min(range(n - PER_PAGE, PER_PAGE + 1), key=lambda i: (cost(i), i))
    return [steps[:k], steps[k:]]


def closeup_pages(steps):
    """每頁 2 步、不改順序：總成本最小（同組成對 0、單獨一頁 10、跨組成對 12；一樣時先成對，單獨的排在後面）。"""
    n = len(steps)
    best = [(0, 0)] * (n + 1)
    for i in range(n - 1, -1, -1):
        opts = [(10 + best[i + 1][0], 1)]
        if i + 1 < n:
            opts.append(((0 if group_key(steps[i]) == group_key(steps[i + 1]) else 12) + best[i + 2][0], 2))
        best[i] = min(opts, key=lambda o: (o[0], -o[1]))
    pages, i = [], 0
    while i < n:
        pages.append(steps[i:i + best[i][1]])
        i += best[i][1]
    return pages


# ---------------------------------------------------------------- 標註的位置
LABEL_PT, LABEL_H, LABEL_PAD = 11, 0.29, 0.09
RING = 0.075  # 標註點圓圈的半徑（吋）
_SITES = ((0.0, -1.0), (-1.0, 0.0), (0.0, 1.0), (1.0, 0.0))  # 引線黏在標籤的哪一邊（矩形接點 0 上 1 左 2 下 3 右）的外法線


def _seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def _cross(a, b, c, d):
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


def _box_dist(p, box):
    x, y, w, h = box
    return math.hypot(max(x - p[0], 0, p[0] - x - w), max(y - p[1], 0, p[1] - y - h))


def _boxes_apart(a, b, gap):
    return a[0] + a[2] + gap <= b[0] or b[0] + b[2] + gap <= a[0] or a[1] + a[3] + gap <= b[1] or b[1] + b[3] + gap <= a[1]


def _seg_hits_box(a, b, box, pad):
    x, y, w, h = box[0] - pad, box[1] - pad, box[2] + 2 * pad, box[3] + 2 * pad
    if any(x <= p[0] <= x + w and y <= p[1] <= y + h for p in (a, b)):
        return True
    c = [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    return any(_cross(a, b, c[i], c[(i + 1) % 4]) for i in range(4))


def place_labels(marks, W, H):
    """在 W×H（吋）的圖上放標籤。回傳和 marks 同順序的 { box, site, anchor }：
    標籤不蓋住任何標註點、不互相重疊、引線不穿過別的標籤，也不交叉（擠不下時才允許交叉）。"""
    pts = [(min(1.0, max(0.0, float(m["x"]))) * W, min(1.0, max(0.0, float(m["y"]))) * H) for m in marks]
    if not pts:
        return []
    M = 0.09  # 離圖邊
    cx = (sum(p[0] for p in pts) / len(pts) + W / 2) / 2
    cy = (sum(p[1] for p in pts) / len(pts) + H / 2) / 2
    sizes = [(min(W - 2 * M, em(m["text"]) * LABEL_PT / 72 + 2 * LABEL_PAD), LABEL_H) for m in marks]

    def cand(i, site, ax, ay, extra=0.0):
        (px, py), (w, h) = pts[i], sizes[i]
        nx, ny = _SITES[site]
        x = ax - w / 2 if nx == 0 else (ax if nx < 0 else ax - w)
        y = ay - h / 2 if ny == 0 else (ay if ny < 0 else ay - h)
        if x < M or y < M or x + w > W - M or y + h > H - M:
            return None
        box = (x, y, w, h)
        if any(_box_dist(p, box) < RING + 0.07 for p in pts):
            return None
        dx, dy = ax - px, ay - py
        d = math.hypot(dx, dy)
        if d < RING + 0.10 or (dx * -nx + dy * -ny) < 0.4 * d:  # 引線要從標籤的外側進來，不繞到背面
            return None
        near = sum(1 for j, p in enumerate(pts) if j != i and _seg_dist(p, (px, py), (ax, ay)) < RING + 0.06)
        ox, oy = px - cx, py - cy
        out = 0 if math.hypot(ox, oy) < 0.05 else (1 - (dx * ox + dy * oy) / (d * math.hypot(ox, oy))) * 0.22  # 往外放，少擋主體
        mid = max(0.0, 1 - math.hypot((x + w / 2 - W / 2) / (W / 2), (y + h / 2 - H / 2) / (H / 2))) * 0.5
        return {"box": box, "site": site, "anchor": (ax, ay), "p": (px, py), "cost": abs(d - 0.62) * 0.8 + out + mid + near * 1.5 + extra}

    cands = []
    for i, (px, py) in enumerate(pts):
        cs = []
        for site, (nx, ny) in enumerate(_SITES):
            for deg in (-50, -35, -20, 0, 20, 35, 50):
                a = math.atan2(-ny, -nx) + math.radians(deg)
                for d in (0.32, 0.45, 0.62, 0.8, 1.05, 1.4, 1.8):
                    cs.append(cand(i, site, px + d * math.cos(a), py + d * math.sin(a), 0.0 if deg else 0.03))
            for gx in range(1, 12):  # 擠在一起時用的：整張圖的格點
                for gy in range(1, 12):
                    cs.append(cand(i, site, W * gx / 12, H * gy / 12, 0.6))
        cands.append(sorted((c for c in cs if c), key=lambda c: c["cost"]))

    order = sorted(range(len(pts)), key=lambda i: len(cands[i]))
    for allow_cross in (False, True):
        best = {"cost": math.inf, "pick": None, "left": 60000}

        def go(k, pick, cost):
            if cost >= best["cost"] or best["left"] <= 0:
                return
            if k == len(order):
                best["cost"], best["pick"] = cost, dict(pick)
                return
            for c in cands[order[k]]:
                if cost + c["cost"] >= best["cost"]:
                    break
                best["left"] -= 1
                extra, ok = 0.0, True
                for q in pick.values():
                    if not _boxes_apart(c["box"], q["box"], 0.07) or _seg_hits_box(c["p"], c["anchor"], q["box"], 0.04) or _seg_hits_box(q["p"], q["anchor"], c["box"], 0.04):
                        ok = False
                        break
                    if _cross(c["p"], c["anchor"], q["p"], q["anchor"]):
                        if not allow_cross:
                            ok = False
                            break
                        extra += 2
                if not ok:
                    continue
                pick[order[k]] = c
                go(k + 1, pick, cost + c["cost"] + extra)
                del pick[order[k]]

        go(0, {}, 0.0)
        if best["pick"]:
            return [best["pick"][i] for i in range(len(pts))]
    return [None] * len(pts)


# ---------------------------------------------------------------- 畫圖的小工具
class _Draw:
    """一頁的繪圖工具：座標一律用吋。"""

    def __init__(self, deck, slide):
        import zqdeck as z
        from pptx.dml.color import RGBColor
        from pptx.util import Inches, Pt

        self.z, self.deck, self.s, self.Inches, self.Pt, self.RGB = z, deck, slide, Inches, Pt, RGBColor.from_string

    def name(self, shape, name, descr=None):
        shape.name = name
        if descr:
            shape._element.xpath(".//p:cNvPr")[0].set("descr", descr)
        return shape

    def rect(self, x, y, w, h, fill=None, line=None, width=0.75):
        r = self.deck._rect(self.s, x, y, w, h, fill=fill, line=line, shape=self.z.MSO_SHAPE.RECTANGLE)
        if line is not None:
            r.line.width = self.Pt(width)
        return r

    def put(self, shape, text, size, bold=False, color=None, align="CENTER", anchor="MIDDLE", wrap_text=False, font=None):
        """在形狀裡寫單段文字（邊界 0）。"""
        z, tf = self.z, shape.text_frame
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.word_wrap = wrap_text
        tf.vertical_anchor = getattr(z.MSO_ANCHOR, anchor)
        p = tf.paragraphs[0]
        p.alignment = getattr(z.PP_ALIGN, align)
        z._no_bullet(p)
        r = p.add_run()
        r.text = text
        z._style(r, size, bold, color if color is not None else z.TEXT, font or z.FONT)
        return shape

    def text(self, x, y, w, h, text, size, bold=False, color=None, align="LEFT", anchor="MIDDLE", wrap_text=False, line=None):
        tb = self.put(self.deck._box(self.s, x, y, w, h), text, size, bold, color, align, anchor, wrap_text)
        if line:
            tb.text_frame.paragraphs[0].line_spacing = self.Pt(line)
        return tb

    def picture(self, path, x, y, w, h, cover=False, focus=0.5, descr=None):
        """cover：裁切填滿（focus 是要保留的垂直位置 0～1）；否則等比縮放置中。回傳圖實際的 (x, y, w, h)。"""
        from PIL import Image

        with Image.open(path) as im:
            iw, ih = im.size
        pic = None
        if cover:
            pic = self.s.shapes.add_picture(path, self.Inches(x), self.Inches(y), self.Inches(w), self.Inches(h))
            r = (iw / ih) / (w / h)
            if r < 1:  # 圖比框高：上下裁
                a = min(1 - r, max(0.0, focus - r / 2))
                pic.crop_top, pic.crop_bottom = a, 1 - r - a
            elif r > 1:
                pic.crop_left = pic.crop_right = (1 - 1 / r) / 2
            box = (x, y, w, h)
        else:
            k = min(w / iw, h / ih)
            box = (x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k)
            pic = self.s.shapes.add_picture(path, *(self.Inches(v) for v in box))
        pic.line.color.rgb = self.z.NAVY_LINE
        pic.line.width = self.Pt(0.75)
        self.name(pic, f"特寫 {descr or ''}".strip(), descr)
        return box

    def leader(self, a, b, color, label, ring):
        """引線：從標籤邊到圓圈，兩端黏在形狀的接點上；外圍一圈白光，深色淺色底都看得到。"""
        from pptx.enum.shapes import MSO_CONNECTOR
        from pptx.oxml.ns import qn

        c = self.s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, *(self.Inches(v) for v in (*a, *b)))
        c.line.color.rgb = color
        c.line.width = self.Pt(1.5)
        cnv = c._element.xpath("./p:nvCxnSpPr/p:cNvCxnSpPr")[0]
        for tag, (shape, idx) in (("a:stCxn", label), ("a:endCxn", ring)):
            cnv.append(cnv.makeelement(qn(tag), {"id": str(shape.shape_id), "idx": str(idx)}))
        self.glow(c)
        return c

    def glow(self, shape, rad=22000):
        from pptx.oxml.ns import qn

        sp = shape._element.xpath("./p:spPr")[0]
        for old in sp.findall(qn("a:effectLst")):
            sp.remove(old)
        lst = sp.makeelement(qn("a:effectLst"), {})
        g = lst.makeelement(qn("a:glow"), {"rad": str(rad)})
        clr = g.makeelement(qn("a:srgbClr"), {"val": "FFFFFF"})
        clr.append(clr.makeelement(qn("a:alpha"), {"val": "85000"}))
        g.append(clr)
        lst.append(g)
        ln = sp.find(qn("a:ln"))
        if ln is not None:
            ln.addnext(lst)
        else:
            sp.append(lst)


# 圓形的 8 個接點（0 上起逆時針）與方向
_OVAL = [(0, -1), (-0.7071, -0.7071), (-1, 0), (-0.7071, 0.7071), (0, 1), (0.7071, 0.7071), (1, 0), (0.7071, -0.7071)]


def draw_marks(d, marks, box):
    z = d.z
    marks = [{**m, "text": fit(m.get("text"), 14)} for m in marks if m.get("text")]
    x0, y0, W, H = box
    placed = place_labels(marks, W, H)
    todo = []
    for m, pl in zip(marks, placed):
        if not pl:
            continue
        (px, py), (ax, ay), (bx, by, bw, bh) = pl["p"], pl["anchor"], pl["box"]
        lab = d.rect(x0 + bx, y0 + by, bw, bh, fill=z.WHITE, line=z.NAVY, width=1)
        d.name(d.put(lab, m["text"], LABEL_PT, True, z.NAVY), f"標註 {m['text']}")
        ring = d.s.shapes.add_shape(z.MSO_SHAPE.OVAL, *(d.Inches(v) for v in (x0 + px - RING, y0 + py - RING, 2 * RING, 2 * RING)))
        ring.fill.background()
        ring.line.color.rgb = z.WARN
        ring.line.width = d.Pt(2)
        ring.shadow.inherit = False
        d.glow(ring)
        d.name(ring, f"標註點 {m['text']}")
        L = math.hypot(ax - px, ay - py)
        k = max(range(8), key=lambda i: (_OVAL[i][0] * (ax - px) + _OVAL[i][1] * (ay - py)) / L)
        todo.append((m, (x0 + ax, y0 + ay), (x0 + px + RING * _OVAL[k][0], y0 + py + RING * _OVAL[k][1]), (lab, pl["site"]), (ring, k)))
    for m, a, b, lab, ring in todo:
        d.name(d.leader(a, b, z.NAVY, lab, ring), f"引線 {m['text']}")


def badge(d, x, y, w, h, n, color, size):
    d.name(d.put(d.rect(x, y, w, h, fill=color), str(n), size, True, d.z.WHITE, font=d.z.FONT_EN), f"編號 {n}")


# ---------------------------------------------------------------- 步驟流程總覽
def overview(deck, st, colors):
    pages = overview_pages(st["steps"])
    title = st.get("title") or "步驟流程總覽"
    grouped = any(s.get("groupTitle") for s in st["steps"])
    for pi, steps in enumerate(pages):
        tail = f"（{pi + 1}／{len(pages)}）" if len(pages) > 1 else ""
        s = deck.blank(fit(title, 31.5 - em(tail)) + tail)
        d = _Draw(deck, s)
        z = d.z
        rows = -(-len(steps) // PER_ROW)
        cols = PER_ROW if rows > 1 else max(3, len(steps))  # 只有 1～3 步時卡片放大、置中
        top = TOP - (0.08 if rows > 2 else 0)  # 三列時多要一點高度，縮圖少裁一些
        gap, row_gap, strip = 0.30, 0.13 if rows > 2 else 0.22, (0.27 if rows > 2 else 0.30) if grouped else 0.0
        cw = (z.CONTENT_W - gap * (cols - 1)) / cols
        size = 12 if rows > 2 else 13
        lh = size * 1.32 / 72
        tw = (cw - 0.16) / (size / 72)
        lines = 1 if rows > 2 else max(len(wrap(fit(x["title"], tw, 2), tw)) for x in steps)
        cap = lh * lines + (0.08 if rows > 2 else 0.13)
        ih = min(cw / 1.6, (BOT - top - row_gap * (rows - 1)) / rows - strip - cap)
        rh = strip + ih + cap
        used = rh * rows + row_gap * (rows - 1)
        y0 = top + max(0.0, (BOT - top - used) / 2 - (0.15 if rows == 1 else 0))
        x0 = z.M_L + (0 if rows > 1 else (z.CONTENT_W - len(steps) * cw - (len(steps) - 1) * gap) / 2)
        for i, step in enumerate(steps):
            r, c = divmod(i, PER_ROW)
            x, y, key = x0 + c * (cw + gap), y0 + r * (rh + row_gap), group_key(step)
            col = colors[key]
            first = c == 0 or group_key(steps[i - 1]) != key
            if grouped and first:
                span = 1  # 同一列裡連續同組的張數
                while c + span < PER_ROW and i + span < len(steps) and group_key(steps[i + span]) == key:
                    span += 1
                w = cw * span + gap * (span - 1)
                cont = "（續）" if any(group_key(q) == key for q in (steps[:i] or (pages[pi - 1] if pi else []))) else ""
                full, room = step.get("groupTitle") or "", w / (12 / 72) - em(cont) - 0.2
                name = full if em(full) <= room else fit(short_group(full), room)
                if name:
                    d.text(x, y - 0.02, w, strip - 0.07, name + cont, 12, True, col, anchor="MIDDLE")
                d.name(d.rect(x, y + strip - 0.055, w, 0.055, fill=col), f"組別 {name}")
            card = d.rect(x, y + strip, cw, ih + cap, fill=z.NAVY_TINT)
            d.name(card, f"卡片 {step['n']}")
            ys = [m["y"] for m in step.get("marks") or []]
            focus = (min(ys) + max(ys)) / 2 if ys else 0.5
            d.picture(step["image"], x, y + strip, cw, ih, cover=True, focus=focus, descr=f"步驟 {step['n']} {step['title']}")
            badge(d, x, y + strip, 0.24 + 0.12 * len(str(step["n"])), 0.31, step["n"], col, 14)
            sec = seconds_text(step.get("seconds"))
            if sec:
                w = em(sec) * 11 / 72 + 0.16
                off = step.get("branch")
                chip = d.rect(x + cw - w, y + strip + ih - 0.25, w, 0.25, fill=z.WHITE if off else z.NAVY_DEEP, line=z.NAVY_LINE if off else None)
                d.name(d.put(chip, sec, 11, True, z.TEXT_MUTE if off else z.WHITE), f"時間 {step['n']}")
            d.text(x + 0.08, y + strip + ih + (0.03 if rows > 2 else 0.055), cw - 0.12, lh * lines + 0.02, fit(step["title"], tw, lines), size, True, z.NAVY,
                   anchor="TOP", wrap_text=lines > 1, line=size * 1.3)
            if c < PER_ROW - 1 and i + 1 < len(steps) and not (step.get("branch") or steps[i + 1].get("branch")):  # 往下一步的箭頭
                a = s.shapes.add_shape(z.MSO_SHAPE.CHEVRON, *(d.Inches(v) for v in (x + cw + gap / 2 - 0.075, y + strip + ih / 2 - 0.13, 0.15, 0.26)))
                a.adjustments[0] = 0.6
                a.fill.solid()
                a.fill.fore_color.rgb = d.RGB("8FA6C4")
                a.line.fill.background()
                a.shadow.inherit = False
                d.name(a, f"箭頭 {step['n']}")
        tail = "；".join([NOTE] + ([NOTE_TIME] if any(seconds_text(x.get("seconds")) for x in steps) else []))
        room = (z.CONTENT_W - 1.4) / (10 / 72)  # 頁尾 10 pt、右邊留給頁碼：放不下就只留說明與「示意」
        note = st.get("note") or ""
        deck.source(s, next(t for t in (f"{note}。{tail}" if note else tail, f"{note}。{NOTE}", fit(note, room)) if em(t) <= room))


# ---------------------------------------------------------------- 步驟特寫
HEAD_H, IMG_GAP, PT_GAP = 0.38, 0.09, 0.11


def points_height(points, w, size):
    width = (w - 0.22) / (size / 72)
    return sum(len(wrap(fit(p, width, 3 if w < 4.5 else 2), width)) * size * 1.3 / 72 for p in points) + max(0, len(points) - 1) * 0.045


def draw_points(d, points, x, y, w, h, size):
    if not points:
        return
    z = d.z
    width = (w - 0.22) / (size / 72)
    tb = d.deck._box(d.s, x, y, w, h)
    d.name(tb, "重點")
    for i, text in enumerate(points):
        p = tb.text_frame.paragraphs[0] if i == 0 else tb.text_frame.add_paragraph()
        p.line_spacing = d.Pt(size * 1.3)
        p.space_after = d.Pt(3.2)
        z._bullet_char(p, "▪", z.NAVY)
        pPr = p._p.get_or_add_pPr()
        pPr.set("marL", str(int(0.2 * 914400)))
        pPr.set("indent", str(-int(0.2 * 914400)))
        r = p.add_run()
        r.text = fit(text, width, 3 if w < 4.5 else 2)
        z._style(r, size, False, z.TEXT)


def closeups(deck, st, colors):
    import zqdeck as z

    pages, W = closeup_pages(st["steps"]), z.COL_W
    # 每組的頁數（標題加「（1／2）」）與兩欄頁共用的字級：同一種頁的字級一致
    keys = [tuple(dict.fromkeys(group_key(x) for x in pg)) for pg in pages]
    pairs = [x for pg in pages if len(pg) == 2 for x in pg]
    room = 6.77 - (TOP - 0.04) - HEAD_H - IMG_GAP - W / 1.6 - PT_GAP
    size = next((v for v in (14, 13, 12) if all(points_height(x.get("points") or [], W, v) <= room for x in pairs)), 12)
    for pi, pg in enumerate(pages):
        titles = list(dict.fromkeys(x.get("groupTitle") or "" for x in pg))
        same = [i for i, k in enumerate(keys) if k == keys[pi]]
        tail = f"（{same.index(pi) + 1}／{len(same)}）" if len(same) > 1 else ""
        full = " ／ ".join(t for t in titles if t)
        name = full if em(full + tail) <= 31.5 else " ／ ".join(short_group(t) for t in titles if t)
        s = deck.blank(fit(name or (len(pages) == 1 and st.get("title")) or "步驟特寫", 31.5 - em(tail)) + tail)
        d = _Draw(deck, s)
        if len(pg) == 2:
            y = TOP - 0.04
            for i, step in enumerate(pg):
                x = z.M_L + i * (W + z.COL_GAP)
                col, sec = colors[group_key(step)], seconds_text(step.get("seconds"))
                badge(d, x, y + 0.02, 0.44, 0.34, step["n"], col, 16)
                sw = em(sec) * 15 / 72 + 0.05 if sec else 0
                tw = W - 0.55 - (sw + 0.15 if sec else 0)
                ts = next((v for v in (17, 16, 15, 14, 13) if em(step["title"]) <= tw / (v / 72)), 13)
                d.text(x + 0.55, y, tw, HEAD_H, fit(step["title"], tw / (ts / 72)), ts, True, z.NAVY)
                if sec:
                    d.name(d.text(x + W - sw, y, sw, HEAD_H, sec, 15, True, col, align="RIGHT"), f"時間 {step['n']}")
                iy = y + HEAD_H + IMG_GAP
                box = d.picture(step["image"], x, iy, W, W / 1.6, descr=f"步驟 {step['n']} {step['title']}")
                draw_marks(d, step.get("marks") or [], box)
                draw_points(d, step.get("points") or [], x, iy + W / 1.6 + PT_GAP, W, room, size)
        else:  # 單獨一步：圖放大，標題、時間與重點放右欄
            step = pg[0]
            iw, y = 7.55, TOP + 0.12
            x, rw = z.M_L + iw + 0.38, z.CONTENT_W - iw - 0.38
            col, sec = colors[group_key(step)], seconds_text(step.get("seconds"))
            box = d.picture(step["image"], z.M_L, y, iw, iw / 1.6, descr=f"步驟 {step['n']} {step['title']}")
            draw_marks(d, step.get("marks") or [], box)
            badge(d, x, y, 0.48, 0.38, step["n"], col, 17)
            tw = (rw - 0.60) / (18 / 72)
            title = fit(step["title"], tw, 3)
            nl = len(wrap(title, tw))
            d.text(x + 0.60, y + 0.03, rw - 0.60, nl * 0.33, title, 18, True, z.NAVY, anchor="TOP", wrap_text=True, line=18 * 1.3)
            ty = y + max(0.42, nl * 0.33) + 0.10
            if sec:
                d.name(d.text(x, ty, rw, 0.32, f"時間　{sec}", 15, True, col), f"時間 {step['n']}")
                ty += 0.42
            if step.get("points"):
                d.rect(x, ty, rw, 0.015, fill=z.NAVY_LINE)
                ty += 0.16
            left = y + iw / 1.6 - ty
            ps = next((v for v in (15, 14, 13, 12) if points_height(step.get("points") or [], rw, v) <= left), 12)
            draw_points(d, step.get("points") or [], x, ty, rw, left, ps)
        deck.source(s, "；".join([NOTE] + ([NOTE_TIME] if any(seconds_text(x.get("seconds")) for x in pg) else [])))


def step_pages(deck, st):
    """步驟流程總覽＋步驟特寫；沒有步驟就不出頁。"""
    if not st or not st.get("steps"):
        return
    from pptx.dml.color import RGBColor

    keys = list(dict.fromkeys(group_key(s) for s in st["steps"]))
    colors = {k: RGBColor.from_string(GROUP_COLORS[i % len(GROUP_COLORS)]) for i, k in enumerate(keys)}
    if len(st["steps"]) > 1:  # 只有一步時總覽和特寫是同一張圖，不出總覽
        overview(deck, st, colors)
    closeups(deck, st, colors)

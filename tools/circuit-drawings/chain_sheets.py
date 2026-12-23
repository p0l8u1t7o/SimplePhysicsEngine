"""元件有寫上游（components[].source）的第二段資料：照實際接法畫，不套用固定的 QF1～QF3、K1、GC1 版面。

- 100 主電源：QS1 → 各支路斷路器 → 接觸器 → 驅動器／控制器／電源，元件多時自動分頁。
- 101 24 V：每台電源 → 分路保護（power.dcBranches）→ 每一路負載。
- 105 安全：安全輸入／輸出模組的點、安全功能表（safety.functions）；110、120 是逐點接線。
- 200～399 I/O：依模組（io[].device）分頁，現場元件的畫法照 circuit 欄（三線感測、接點、IO-Link、類比、線圈）。
資料沒有的（接腳、通道、保護額定）不補，標「待核對」。沒有 source 的舊站資料不走這裡，圖面不變。
"""
import re
from cad_sheets import BLUE, GREEN, MAGENTA, terminal, chained, tw, lines, height, put, fit

PE, GREY = '#00a529', '#555555'
SWITCH = {'isolator', 'breaker', 'contactor'}
has_chain = chained
CATEGORY = {'ac': 'AC 電源', 'dc': '24 V', 'network': '網路', 'safety': '安全', 'signal': '訊號'}


def codes(base, n, room):
    """圖紙編碼：放得下連號就連號，放不下用 base-2、base-3，不會撞到下一類圖紙。"""
    return [str(base + i) if n <= room else (str(base) if i == 0 else f'{base}-{i + 1}') for i in range(n)]


# ---------------------------------------------------------------- 資料
def index(d):
    return {c['id']: c for c in d.get('components', [])}


def mentions(d, value):
    """文字裡提到的元件或軸代號，照出現的先後。只認資料裡有的代號（代號可以有連字號、小寫、中文），長的先比；
    範圍也算：『V2～V4』→ V2、V3、V4；『JB1A～JB1B』兩端照列。"""
    s, found = str(value or ''), []
    known = sorted({x['id'] for k in ('components', 'axes') for x in d.get(k, []) if x.get('id')}, key=len, reverse=True)
    if not s or not known:
        return found
    for m in re.finditer(r'(?<![A-Za-z0-9])(?:' + '|'.join(map(re.escape, known)) + r')(?![A-Za-z0-9])', s):
        found.append((m.start(), m[0]))
    for a in {m[1] for m in (re.fullmatch(r'(.*?)\d+', i) for i in known) if m}:
        for m in re.finditer(r'(?<![A-Za-z0-9])' + re.escape(a) + r'(\d+)\s*[～~]\s*(?:' + re.escape(a) + r')?(\d+)(?![A-Za-z0-9])', s):
            for i in known:                                 # 範圍裡有這個代號就算（『V2～V4』）
                n = re.fullmatch(re.escape(a) + r'(\d+)', i)
                if n and int(m[1]) <= int(n[1]) <= int(m[2]):
                    found.append((m.start(), i))
    return list(dict.fromkeys(i for _, i in sorted(found, key=lambda t: t[0])))


def ids_in(d, value):
    return set(mentions(d, value))


def kids_of(d):
    by, kids = index(d), {}
    for c in d.get('components', []):
        if c.get('source') in by:
            kids.setdefault(c['source'], []).append(c)
    return kids


def is_ac(by, parent, child):
    """這條上下游是不是交流主回路：24 V 電源的下游、網路與訊號的下游不算。"""
    if child.get('category') == 'ac' or (child.get('kind') == 'psu' and parent.get('kind') not in SWITCH):
        return True                                         # 電源接在開關類下面時往上看：24 V 分路保護下面的是直流轉換器
    seen = set()                                            # 開關類看它自己接在哪一側：往上先遇到電源就是 24 V 側
    while parent and parent.get('kind') in SWITCH and parent['id'] not in seen:
        seen.add(parent['id'])
        up = by.get(parent.get('source'))
        if not up:
            return True
        parent = up
    return bool(seen) and parent.get('kind') != 'psu'


def source_kids(d):
    by = index(d)
    return {p: [c for c in v if is_ac(by, by[p], c)] for p, v in kids_of(d).items() if any(is_ac(by, by[p], c) for c in v)}


def dc_told(d, cp=None):
    """24 V 分路表（名稱或 loads）寫到的元件代號；cp：只看這一組分路保護。"""
    brs = [b for b in d.get('power', {}).get('dcBranches', []) if cp is None or b['cp'] == cp]
    return set().union(*[ids_in(d, b['name']) | set(b.get('loads', [])) for b in brs])


def on_dc(d, i):
    """這個元件是不是接在 24 V 側：往上只經過開關類就遇到 24 V 電源；標 ac 的（例如不斷電系統的負載）不算。
    和 dc_groups 分開寫，verify 也用它查漏畫。"""
    by, seen = index(d), {i}
    if by[i].get('category') == 'ac':
        return False
    up = by.get(by[i].get('source'))
    while up and up['id'] not in seen and up.get('kind') in SWITCH:
        seen.add(up['id'])
        up = by.get(up.get('source'))
    return bool(up) and up.get('kind') == 'psu'


def table_loads(d):
    """支路表（power.branches[].loads）寫到、照 source 卻畫不到的交流負載：{支路代號: [元件…]}。
    一個元件只有一個 source，操作面板這類「source 寫網路、電源另外接」的只能靠支路表。"""
    by, kids, out = index(d), source_kids(d), {}
    drawn = set(tree_ids(d, kids))
    told = dc_told(d)
    for b in d.get('power', {}).get('branches', []):
        for i in b.get('loads', []):
            if i in by and b['id'] in drawn and i not in drawn and i not in told and by[i].get('category') != 'dc' and not on_dc(d, i):
                out.setdefault(b['id'], []).append(by[i])
                drawn.add(i)
    return out


def ac_kids(d):
    kids = source_kids(d)
    for p, extra in table_loads(d).items():
        kids[p] = kids.get(p, []) + extra
    return kids


def ac_roots(d):
    """主電源圖的起點：沒有上游而且下游有交流負載的元件（通常是總隔離開關）。"""
    by, kids = index(d), source_kids(d)
    return [c for c in d['components'] if c.get('source') not in by and (c['id'] in kids or c.get('kind') == 'isolator') and (c.get('category') == 'ac' or c.get('kind') in SWITCH)]


def tree_ids(d, kids):
    out = []

    def walk(c):
        if c['id'] in out:
            return
        out.append(c['id'])
        for k in kids.get(c['id'], []):
            walk(k)

    for r in ac_roots(d):
        walk(r)
    return out


def ac_ids(d):
    return tree_ids(d, ac_kids(d))


def loose(d):
    """主電源圖只在註記列出的元件：沒有上游也沒有下游（例如設備外的變壓器），或是上游沒寫到總開關的交流元件與電源。"""
    by, kids, drawn = index(d), kids_of(d), set(ac_ids(d)) | {b['cp'] for b in d.get('power', {}).get('dcBranches', [])}      # 分路保護畫在 24 V 圖
    top = lambda c: by[upstream(d, c['id'])[0]].get('source') not in by      # 接成一圈的不算：那是資料錯誤，verify 會報
    return [c for c in d['components'] if c['id'] not in drawn and (
        (c.get('source') not in by and c['id'] not in kids) or ((c.get('category') == 'ac' or (c.get('kind') == 'psu' and not on_dc(d, c['id']))) and top(c)))]


def upstream(d, i):
    """由上往下的電源鏈，例如 ['QS1', 'QF2', 'KM1', 'D1']。"""
    by, out = index(d), []
    while i in by and i not in out:
        out.insert(0, i)
        i = by[i].get('source')
    return out


def branch_of(d):
    return {b['id']: b for b in d.get('power', {}).get('branches', [])}


def amps(v):
    return '' if v is None else f'{v:g} A'


def dc_groups(d):
    """每台 24 V 電源的分路與負載：[(電源, [(分路保護 | None, 分路資料 | None, 元件 | None, 途中的接點 [元件…])…])…]。
    分路保護下面還有分路保護時，上一級畫一列負載，下一級另外成組（圖上寫「接自」誰）。
    分路保護往上找不到 24 V 電源時放在最後一組，電源的 id 是空字串：照樣畫出來，不會默默漏掉。"""
    by, kids, branches = index(d), kids_of(d), d.get('power', {}).get('dcBranches', [])
    out, done = [], set()                                   # done：已經成組的分路保護
    split = lambda c: c.get('kind') == 'breaker' or any(b['cp'] == c['id'] for b in branches)

    def through(cp, c, later, via=()):
        """接點後面還有負載（例如兩個煞車繼電器串聯）時，畫成線上的接點，負載畫在最後。"""
        if split(c):
            later.append(c)
        after = kids.get(c['id'], []) if c.get('kind') == 'contactor' and not split(c) and c not in via else []
        return [r for k in after for r in through(cp, k, later, (*via, c))] or [(cp, None, c, list(via))]

    def group(cp):
        """一組分路保護：分路表的每一路，加上分路表沒寫到、source 接在它下面的元件；再接著下一級的分路保護。"""
        if cp['id'] in done:
            return [], set()
        done.add(cp['id'])
        seen, later = dc_told(d, cp['id']), []
        rows = [(cp, b, None, []) for b in branches if b['cp'] == cp['id']]
        for c in kids.get(cp['id'], []):
            if c['id'] not in seen:
                rows += through(cp, c, later)
            elif split(c):
                later.append(c)
        rows = rows or [(cp, None, None, [])]
        for c in later:
            r, s = group(c)
            rows, seen = rows + r, seen | s
        return rows, seen

    for psu in d['components']:
        if psu.get('kind') != 'psu':
            continue
        down = [c for c in kids.get(psu['id'], []) if not is_ac(by, psu, c)]
        own = [b for b in branches if b['cp'] == psu['id']]
        if not down and not own:
            continue
        rows, named, later = [(None, b, None, []) for b in own], dc_told(d, psu['id']), []
        for cp in [c for c in down if split(c)]:
            r, s = group(cp)
            rows, named = rows + r, named | s
        # 分路名稱或 loads 已經寫到的元件（例如「交換器 SW1」）不重複畫
        for c in [c for c in down if not split(c) and c['id'] not in named]:
            rows += through(None, c, later)
        for c in later:
            rows += group(c)[0]
        out.append((psu, rows))
    lost = [r for i in dict.fromkeys(b['cp'] for b in branches) if i in by and i not in done and by[i].get('kind') != 'psu' for r in group(by[i])[0]]
    if lost:
        out.append((dict(id='', title='24 V 電源：資料沒有寫*'), lost))
    return out


def dc_unfed(d):
    """標 24 V、但上游不是電源或分路保護，分路表也沒寫到的元件（例如 source 寫 PLC）：不猜接法，24 V 圖只在註記列出。"""
    told, drawn, main = dc_told(d), {c['id'] for _, rows in dc_groups(d) for r in rows for c in [r[0], r[2], *r[3]] if c}, set(ac_ids(d))
    return [c for c in d['components'] if c.get('category') == 'dc' and c.get('kind') != 'psu' and c['id'] not in told | drawn | main]


def ranges(signals):
    """['DI700', 'DI701', 'DI702'] → 'DI700～DI702'；不連號的分開列。"""
    out = []
    for s in signals:
        m = re.fullmatch(r'([A-Z]+)(\d+)', s)
        if m and out and out[-1][0] == m[1] and out[-1][2] + 1 == int(m[2]):
            out[-1][2] = int(m[2])
        elif m:
            out.append([m[1], int(m[2]), int(m[2]), len(m[2])])
        else:
            out.append([s, None, None, 0])
    one = lambda a, n, w: f'{a}{str(n).zfill(w)}'
    return '、'.join(a if n is None else one(a, n, w) if n == m else f"{one(a, n, w)}{'、' if m == n + 1 else '～'}{one(a, m, w)}" for a, n, m, w in out)


def listed(v):
    return '' if v is None else ranges(v) if isinstance(v, list) else str(v)


def safety_modules(d):
    """安全模組：有 I/O 點的（安全 PLC 的輸入／輸出模組）與沒有點的（安全控制器）。"""
    mods = [c for c in d['components'] if c.get('kind') == 'safety']
    used = {r.get('device') for r in d['io']}
    return [c for c in mods if c['id'] in used], [c for c in mods if c['id'] not in used]


def head(function):
    """用途的共同開頭：『急停按鈕（HMI）：急停 CH1』→『急停按鈕』。"""
    s, was = function, None
    while s != was:                                         # 括號可能是兩層
        was, s = s, re.sub(r'（[^（）]*）|\([^()]*\)', '', s)
    s = re.sub(r'\s+', ' ', re.split('[：:]', s)[0]).strip()
    return re.sub(r'(?<![A-Za-z0-9])\s*\d+$', '', s) or s      # 『按鈕 2』→『按鈕』；『變頻器 V1』的 1 是代號，不拿掉


# ---------------------------------------------------------------- 表格（依內容高度自動換頁）
def grid(g, x, y, headers, rows, widths, size=10):
    h = 26
    cx = x
    for s, w in zip(headers, widths):
        g.rect(cx, y, w, h)
        fit(g, cx + 6, y + 7, s, size, w - 12)
        cx += w
    y += h
    for row in rows:
        rh = row_height(row, widths, size)
        cx = x
        for s, w in zip(row, widths):
            g.rect(cx, y, w, rh, 'white', GREY)
            put(g, cx + 6, y + 5, s, size, w - 12)
            cx += w
        y += rh
    return y


def row_height(row, widths, size):
    return max(24, max(height(s, w - 12, size) for s, w in zip(row, widths)) + 10)


def table(g, title, subtitle, base, room, headers, rows, widths, size=10, notes=(), top=122, bottom=758):
    foot = sum(height(n, 1080, 10) + 5 for n in notes) + (12 if notes else 0)
    pages, used = [[]], top + 26
    for r in rows:
        h = row_height(r, widths, size)
        if pages[-1] and used + h > bottom - foot:
            pages.append([])
            used = top + 26
        pages[-1].append(r)
        used += h
    for i, (page, code) in enumerate(zip(pages, codes(base, len(pages), room))):
        g.new(title + (f' / {i + 1}' if len(pages) > 1 else ''), subtitle, code=code)
        y = grid(g, 46, top, headers, page, widths, size) + 12
        for n in notes:
            y += put(g, 48, y, '• ' + n, 10, 1080, GREY) + 5
        if y > 790:
            g.errors.append(dict(page=g.id, table_bottom=y))


# ---------------------------------------------------------------- 100 主電源
def pole(g, x, y, kind):
    """串在線上的開關：隔離開關與斷路器畫開著的刀片（斷路器加 ×），接觸器畫兩片接點。"""
    if kind == 'contactor':
        g.contact(x, y, '', False, MAGENTA)
        return
    g.line(x - 20, y, x - 9, y, MAGENTA)
    g.line(x + 9, y, x + 20, y, MAGENTA)
    g.circle(x + 9, y, 1.8, fill=False)
    g.line(x + 8, y - 1, x - 8, y - 9)
    if kind == 'breaker':
        g.line(x - 12, y - 3, x - 6, y + 3)
        g.line(x - 12, y + 3, x - 6, y - 3)
    else:
        g.circle(x - 9, y, 1.8, fill=False)


def power(g):
    d, by = g.d, index(g.d)
    kids, branch, P = ac_kids(d), branch_of(d), d.get('power', {})
    per, pages = 8, []

    def paths(c, trail):
        down = kids.get(c['id'], [])
        if not down or c['id'] in trail:
            return [trail + [c['id']]]
        return [p for k in down for p in paths(k, trail + [c['id']])]

    for root in ac_roots(d):
        page = []
        for k in kids.get(root['id'], []) or [None]:
            group = [[root['id']]] if k is None else paths(k, [root['id']])
            if page and len(page) + len(group) > per:
                pages.append((root, page))
                page = []
            while len(group) > per:                         # 一個支路的負載比一頁多：拆頁時重畫支路斷路器
                pages.append((root, group[:per]))
                group = group[per:]
            page = page + group
        if page:
            pages.append((root, page))
    if not pages and loose(d):                              # 沒有交流主回路的起點：只列出接不上的元件
        g.new('主電源圖', '資料沒有寫交流主回路的起點（總電源開關與支路）。', code='100')
        put(g, 52, 130, '資料的上游沒有接到總開關、圖上不接線的元件：' + '、'.join(f"{c['id']} {c['title']}" for c in loose(d)), 11, 1080)
        return
    depth = max([len(p) - 2 for _, page in pages for p in page] + [1])
    step, x0 = min(200, 400 / max(1, depth)), 290
    first = {}
    notes_last = []
    if P.get('main'):
        notes_last.append('主斷路器：' + P['main'])
    if P.get('transformer'):
        notes_last.append('變壓器：' + P['transformer'])
    if loose(d):
        notes_last.append('資料的上游沒有接到總開關、圖上不接線的元件：' + '、'.join(f"{c['id']} {c['title']}" for c in loose(d)))
    by_table = {c['id'] for v in table_loads(d).values() for c in v}

    for n, ((root, page), code) in enumerate(zip(pages, codes(100, len(pages), 1))):
        g.new('主電源圖' + (f' / {n + 1}' if len(pages) > 1 else ''), 'AC 單線功能圖，線條不代表相數；上下游照第二段資料的 source，額定與線徑照支路表，標示意的待選型確認。', code=code)
        b = branch.get(root['id'], {})
        g.text(52, 116, 'XAC / 現場 AC' + (f"：{P['supply']}" if P.get('supply') else '：電壓制式待確認'), 11)
        bus, y0 = 100, 236
        if root['id'] in first:
            g.text(bus + 14, 152, f"{root['id']} 負載側母線（接自 {first[root['id']]}）", 11)
            g.line(bus, 160, bus, y0, MAGENTA)
            g.line(bus - 5, 160, bus + 5, 160, MAGENTA)
        else:
            first[root['id']] = code
            terminal(g, bus, 146, 'XAC:*')
            g.line(bus, 149, bus, 166, MAGENTA)
            g.circle(bus, 169, 2.5, fill=False)
            g.circle(bus, 197, 2.5, fill=False)
            g.line(bus, 197, bus + 16, 171)
            g.line(bus, 200, bus, y0, MAGENTA)
            g.text(bus + 24, 160, f"{root['id']} {root['title']}", 12)
            fit(g, bus + 24, 178, '｜'.join(x for x in [b.get('breaker', ''), b.get('wire', ''), amps(b.get('amps')), root['model']] if x), 9.5, 900, GREY)
        tree = {}
        for path in page:                                   # 這一頁的路徑收成樹：共用的開關只畫一次
            node = tree
            for i in path[1:]:
                node = node.setdefault(i, {})

        def draw(i, sub, x_in, y, level, sp):
            """畫一個元件與它的下游，從 x_in 接過來；回傳用掉幾列。"""
            c, sp = by[i], branch.get(i) or sp
            g.ref.setdefault(i, code)                       # 24 V 圖與驅動圖引用這個元件所在的圖號
            if not sub:
                g.line(x_in, y, 700, y, MAGENTA)
                g.text(612, y - 13, 'W-AC-' + i, 8.5, GREEN)
                g.rect(700, y - 20, 432, 40)
                fit(g, 710, y - 17, f"{i} {c['title']}", 12, 414)
                fit(g, 710, y + 2, '｜'.join(v for v in [f"負載 {amps(sp['amps'])}" if sp.get('amps') is not None else '', f"依支路表供電（source 寫 {c.get('source') or '無'}）" if i in by_table else '', c['model']] if v), 9, 414, GREY)
                return 1
            x, tail = x0 + (level - 1) * step, x0 + (level - 1) * step + step * .52
            many = len(sub) > 1
            g.line(x_in, y, x - 20, y, MAGENTA)
            if level == 1:
                g.text(bus + 10, y - 13, 'W-AC-' + i, 8.5, GREEN)
                g.text(bus + 10, y + 3, sp.get('wire', ''), 8.5, GREEN)
            if c.get('kind') in SWITCH:
                pole(g, x, y, c['kind'])
            else:
                g.rect(x - 20, y - 12, 40, 24)
            room = step * .52 + 32
            fit(g, x - 34, y - 26, ' '.join(v for v in [i, branch.get(i, {}).get('breaker', '')] if v), 10.5, room)
            load = f"\n供應：{sp['load']}" + (f"\n負載 {amps(sp['amps'])}" if sp.get('amps') is not None else '') if many and sp.get('load') else ''
            put(g, x - 34, y + 12, c['title'] + load, 8.5, room, GREY)
            used, last, x_in = 0, y, x + 20
            if many:
                g.line(x_in, y, tail, y, MAGENTA)
            for j, down in sub.items():
                yy = y + used * 52
                if many:                                    # 分支線
                    if yy > last:
                        g.line(tail, last, tail, yy, MAGENTA)
                    g.circle(tail, yy, 2, MAGENTA)
                    last = yy
                used += draw(j, down, tail if many else x_in, yy, level + 1, {} if many else sp)
            return used

        used, last = 0, y0
        for i, sub in tree.items():
            y = y0 + used * 52
            if y > last:
                g.line(bus, last, bus, y, MAGENTA)
            g.circle(bus, y, 2, MAGENTA)
            last = y
            used += draw(i, sub, bus, y, 1, {})
        if not tree:
            g.text(bus + 14, y0 - 8, '資料沒有寫下游支路', 11)
        yy = y0 + (len(page) - 1) * 52 + 62
        g.text(52, yy - 9, 'XPE', 11, PE)
        g.line(90, yy, 1130, yy, PE)
        for x, s in [(150, '背板'), (380, '門板跨接'), (610, '設備機架'), (840, 'Class I 外殼／馬達 PE')]:
            g.circle(x, yy, 2, PE)
            g.earth(x, yy)
            g.text(x + 17, yy + 9, s, 9.5, PE)
        y = yy + 42
        for s in ['PE 不經隔離開關或熔絲；0 V 與 PE 的連結與接地策略另行確認。'] + (notes_last if n == len(pages) - 1 else []):
            y += put(g, 48, y, '• ' + s, 10, 1080, GREY) + 5
        if y > 790:
            g.errors.append(dict(page=g.id, notes_bottom=y))


# ---------------------------------------------------------------- 101 24 V
def dc(g):
    d, by = g.d, index(g.d)
    groups, per, pages, unfed = dc_groups(d), 10, [], dc_unfed(d)
    for psu, rows in groups:
        for i in range(0, len(rows), per):
            pages.append((psu, rows[i:i + per], i > 0))
    if not pages and not unfed:
        return
    merged = []                                             # 一頁放得下的兩台電源畫在同一頁
    for psu, rows, cont in pages:
        if merged and sum(len(r) for _, r, _ in merged[-1]) + 2 * len(merged[-1]) + len(rows) <= per:
            merged[-1].append((psu, rows, cont))
        else:
            merged.append([(psu, rows, cont)])
    merged = merged or [[]]
    stats = d.get('power', {}).get('dc', {})
    for n, (page, code) in enumerate(zip(merged, codes(101, len(merged), 1))):
        g.new('24 VDC 電源分配' + (f' / {n + 1}' if len(merged) > 1 else ''), '每台 24 V 電源的分路保護與負載，照第二段資料的 24 V 分路表；跳脫設定與線徑以盤廠選型為準。', code=code)
        top, notes, crowded = 122, [], []
        for psu, rows, cont in page:
            p24, n24, y0, step = 262, 1136, top + 74, 52
            ys = [y0 + i * step for i in range(len(rows))]
            s, known = stats.get(psu['id'], {}), bool(psu['id'])
            cps = {}
            for y, (cp, *_) in zip(ys, rows):
                if cp:
                    cps.setdefault(cp['id'], []).append(y)
            # 直接接在這台電源下面的分路保護才接到 +24 V 母線；下一級的寫「接自」誰
            direct = [i for i in cps if by[i].get('source') == psu['id'] or (not known and by[i].get('source') not in cps)]
            if known:
                body = [psu['title'], '上游：' + (' → '.join(upstream(d, psu['id'])[:-1]) or '資料沒有寫') + (f"（見 {g.ref[psu['id']]}）" if psu['id'] in g.ref else '')]
            else:
                body = [psu['title']] + [f"{i} 的 source：{by[i].get('source') or '沒有寫'}" + ('（不是 24 V 電源）' if by[i].get('source') else '') for i in direct]
            if s:
                body.append(f"負載 {s.get('watts', '—')} W／額定 {s['capacityW']:g} W" + (f"（{s['load']}）" if s.get('load') else ''))
            h = 40 + height('\n'.join(body), 152, 9.5)
            g.rect(52, top, 172, h)
            fit(g, 62, top + 7, (psu['id'] + (' （續）' if cont else '') + ' / AC-DC') if known else '電源待確認*', 13, 156)
            put(g, 62, top + 30, '\n'.join(body), 9.5, 152, GREY)
            g.text(230, top + 2, '0 V', 9, BLUE)
            g.line(224, top + 18, n24, top + 18, BLUE)
            g.text(960, top + 2, f"N24-{psu['id'] or '*'} / 0 V", 9.5, BLUE)
            spare = lambda b: b.get('watts') is None and b.get('amps') is None and not b.get('loads')
            # 0 V 只畫到最後一個有接負載的列（備用路與下一級分路保護不接 0 V）
            ends = [y for y, (_, b, c, _) in zip(ys, rows) if (b and not spare(b)) or (c and c.get('kind') != 'breaker')]
            if ends:
                g.line(n24, top + 18, n24, ends[-1], BLUE)
            g.text(230, top + 38, '+24 V', 9, BLUE)
            g.line(224, top + 54, p24, top + 54, BLUE, not known)
            g.line(p24, top + 54, p24, max([top + 54] + [y for y, r in zip(ys, rows) if r[0] is None] + [cps[i][0] for i in direct]), BLUE)
            g.text(300, top + 38, f"P24-{psu['id'] or '*'} / +24 V", 9.5, BLUE)
            for cid, span in cps.items():
                c, title = by[cid], by[cid]['title']
                if cid in direct:
                    g.line(p24, span[0], 300, span[0], BLUE)
                    g.circle(p24, span[0], 2, BLUE)
                else:
                    g.line(284, span[0], 300, span[0], BLUE)
                    g.circle(284, span[0], 2, BLUE, False)
                    title = f"接自 {c['source']}\n{title}"
                g.rect(300, span[0] - 22, 132, span[-1] - span[0] + 44)
                if span[-1] > span[0]:
                    fit(g, 308, span[0] - 16, cid, 13, 66)
                    put(g, 308, span[0] + 6, title, 9, 64, GREY)
                    g.line(378, span[0] - 22, 378, span[-1] + 22)
                else:
                    fit(g, 308, span[0] - 17, cid, 11, 66)
                    fit(g, 308, span[0] - 2, title.replace('\n', '；'), 6.5, 72, GREY, rows=2)
            for y, (cp, b, c, via) in zip(ys, rows):
                if b:
                    no, name = b.get('no', ''), b['name']
                    tag = f"{b['cp']}-{no}" if no != '' else b['cp']
                    x = 432 if cp else p24
                    if cp:
                        g.text(386, y - 14, f'第 {no} 路' if no != '' else '分路', 9)
                        if b.get('set') is not None:
                            g.text(386, y + 1, f"設 {b['set']:g} A", 9)
                    else:
                        g.circle(p24, y, 2, BLUE)
                    if spare(b):
                        g.line(x, y, 560, y, BLUE, True)
                        terminal(g, 563, y, 'X24:' + tag)
                        g.text(660, y - 8, name if name.startswith('備用') else name + '（負載待定）', 10.5, GREY)
                        continue
                    g.line(x, y, 800, y, BLUE)
                    g.text(442, y - 14, 'W-P24-' + tag, 8.5, GREEN)
                    terminal(g, 563, y, 'X24:' + tag)
                    g.text(690, y - 14, '｜'.join(v for v in [f"{b['watts']:g} W" if b.get('watts') is not None else '', amps(b.get('amps'))] if v) or '電流待定*', 9)
                    if set(b.get('loads', [])) - ids_in(d, name):
                        s = '接 ' + '、'.join(b['loads'])
                        if tw(s, 6) > 106:                  # 寫不下就全部列在註記，不截斷
                            crowded.append(f'{tag} {s}')
                            s = '負載見下方註記'
                        fit(g, 690, y + 4, s, 8.5, 106, GREY)
                    if b.get('note'):
                        notes.append(f"{tag}：{b['note']}")
                    label, sub = name, ''
                elif c:
                    x = 432 if cp else p24
                    if not cp:
                        g.circle(p24, y, 2, BLUE)
                    g.line(x, y, 800, y, BLUE)
                    g.text(442, y - 14, 'W-P24-' + c['id'], 8.5, GREEN)
                    g.text(563, y - 14, '分路與保護待分路表補上*' if not cp else '分路編號待定*', 8.5, GREY)
                    for i, k in enumerate(via):             # 途中的接點
                        g.rect(690 + i * 52, y - 10, 14, 20, stroke='white')
                        g.contact(697 + i * 52, y, '', False, BLUE)
                        g.text(684 + i * 52, y + 12, k['id'], 9)
                    # 接點類的型號看不出接法，改寫它的說明（線圈由誰推、和誰串聯）
                    label, sub = f"{c['id']} {c['title']}", c['role'] if c.get('kind') in SWITCH and c.get('role') else c['model']
                else:
                    g.line(432, y, 560, y, BLUE, True)
                    g.text(570, y - 8, '分路與負載待定*', 10.5, GREY)
                    continue
                g.rect(800, y - 20, 306, 40)
                if sub:
                    fit(g, 809, y - 17, label, 10.5, 290)
                    two = tw(sub, 8.5) > 290 and c.get('kind') in SWITCH
                    fit(g, 809, y - (1 if two else -3), sub, 7.5 if two else 8.5, 290, GREY, rows=2 if two else 1)
                else:
                    many = len(lines(label, 290, 10.5))
                    fit(g, 809, y - (15 if many > 1 else 8), label, 10.5, 290, rows=2, low=10.5)
                if c and c.get('kind') == 'breaker':        # 下一級分路保護：另外成組，這裡不接 0 V
                    continue
                g.line(1106, y, n24, y, BLUE)
                g.circle(n24, y, 2, BLUE)
            top = max(ys[-1] + 40, top + h + 16)
        if crowded:
            notes.append('分路負載：' + '；'.join(crowded))
        if any(c and c.get('kind') == 'contactor' for _, rows, _ in page for _, _, c, _ in rows):
            notes.append('接觸器與繼電器的方框只表示它用哪一台電源，不表示線圈與接點的接法；線圈由誰推、接點怎麼串聯照方框內的說明與 100、102、105、I/O 接線。')
        if n == len(merged) - 1:
            if unfed:
                notes.append('標 24 V、但上游不是電源或分路保護，分路表也沒寫到，圖上不接線：' + '、'.join(f"{c['id']} {c['title']}（上游 {c.get('source') or '沒有寫'}）" for c in unfed))
            notes += ['遠端 I/O 盒內的分配以該盒接線為準。', '0 V 與 PE 的連結、線徑與電子式保護的跳脫曲線待盤廠確認。']
        y = top + 2
        for s in notes:
            y += put(g, 48, y, '• ' + s, 10, 1080, GREY) + 5
        if y > 790:
            g.errors.append(dict(page=g.id, notes_bottom=y))


# ---------------------------------------------------------------- 102 介面
def interfaces(g):
    links, pages, y = g.d['links'], [[]], 122
    if not links:
        return
    size = lambda l: max(34, height(l[0], 290, 11) + 14, height(l[1], 306, 11) + 14, height(l[2], 416, 10) + 22) + 10
    for l in links:
        h = size(l)
        if pages[-1] and y + h > 740:
            pages.append([])
            y = 122
        pages[-1].append((y, h - 10, l))
        y += h
    for n, (page, code) in enumerate(zip(pages, codes(102, len(pages), 3))):
        g.new('控制與現場介面' + (f' / {n + 1}' if len(pages) > 1 else ''), '箭頭表示功能資料方向；雙向交握以說明為準，通訊線與電源線不得混接。', code=code)
        for y, h, (a, b, s) in page:
            g.rect(52, y, 310, h)
            put(g, 62, y + 6, a, 11, 290)
            g.rect(806, y, 328, h)
            put(g, 816, y + 6, b, 11, 306)
            put(g, 374, y + 2, s, 10, 416)
            g.arrow(362, y + h - 5, 806)
        g.notes(['通訊與硬接線的接腳照各設備原廠手冊；安全訊號見 105。'], 746)


# ---------------------------------------------------------------- 105 安全
def grouped(points):
    out = {}
    for r in points:
        out.setdefault(head(r['function']), []).append(r)
    return list(out.items())


def members(rows):
    """同一種裝置有幾組：去掉 CH1／CH2、OSSD1／OSSD2 之後不同的用途數。"""
    return len({re.sub(r'\s*(CH|OSSD)\s*[12]$', '', r['function']) for r in rows})


def safety(g):
    d, by = g.d, index(g.d)
    mods, bare = safety_modules(d)
    io = [r for r in d['io'] if r.get('device') in {m['id'] for m in mods}]
    ins, outs = grouped([r for r in io if r['signal'][1] == 'I']), grouped([r for r in io if r['signal'][1] == 'O'])
    g.new('安全回路架構', '安全輸入／輸出照 I/O 表，停止反應照安全功能表；停止類別與安全等級待風險評估，本圖不宣稱 PL／SIL。', code='105')
    if mods:
        logic = sorted({c.get('source') for c in mods if c.get('source') in by})
        im = [m for m in mods if any(r['device'] == m['id'] and r['signal'][1] == 'I' for r in io)]
        om = [m for m in mods if any(r['device'] == m['id'] and r['signal'][1] == 'O' for r in io)]

        def side(groups, module, left):
            step = min(30, 590 / max(1, len(groups)))
            size, low = (10.5, 8.5) if step >= 25 else (9, 7)
            for i, (name, rows) in enumerate(groups):
                y = 146 + i * step
                x, w = (52, 330) if left else (838, 296)
                n = members(rows)
                fit(g, x, y - 12, name + (f' × {n}' if n > 1 else ''), size, w)
                fit(g, x, y - 12 + size * 1.35, ranges([r['signal'] for r in rows]), low, w, GREEN)
                own = max(tw(name + (f' × {n}' if n > 1 else ''), size), tw(ranges([r['signal'] for r in rows]), low))
                a, b = (min(62 + own, 400), 440) if left else (796, 832)
                if len(rows) > n:                           # 雙通道畫兩條線
                    g.line(a, y - 3, b, y - 3)
                    g.line(a, y + 3, b, y + 3)
                else:
                    g.line(a, y, b, y)
            return 146 + (len(groups) - 1) * step

        mod_ids = [m['id'] for m in mods]
        yl, yr = side(ins, im, True) if ins else 146, side(outs, om, False) if outs else 146
        for x, ms, bottom, pts in [(440, im, yl, ins), (706, om, yr, outs)]:
            if not ms:
                continue
            g.rect(x, 126, 90, max(150, bottom - 126 + 20))
            y = 136
            for m in ms:
                g.text(x + 8, y, m['id'], 14)
                y += 24 + put(g, x + 8, y + 24, m['title'], 9.5, 76) + 4
                y += put(g, x + 8, y, m['model'], 8, 76, GREY) + 14
            g.text(x + 8, y, f"{sum(len(r) for _, r in pts)} 點", 10)
        name = '、'.join(logic) or '安全邏輯'
        g.rect(562, 126, 112, 150)
        g.text(570, 136, name, 14)
        put(g, 570, 162, '安全邏輯\n' + ('、'.join(by[i]['title'] for i in logic) if logic else '安全 CPU 待寫入 source'), 9, 98)
        g.arrow(530, 200, 562)
        g.arrow(674, 200, 706)
        # 不經安全輸出模組的安全路徑（例如走網路的 STO／SS1、煞車控制）
        extra = [l for l in d['links'] if re.search(r'STO|SS1|SBC|急停|(?<!斷開)防護停止|(?<!非)安全(?!位)', l[2] + l[0]) and not (ids_in(d, l[0] + ' ' + l[1]) & set(mod_ids))]
        y, x, w = 300, 541, 154
        if extra:
            g.text(x, y, '其他安全路徑（見 102）', 10.5)
            y += 20
            for a, b, s in extra:
                y += put(g, x, y, f'{a} → {b}', 9, w) + 8
    else:
        # 沒有逐點的安全 I/O：只畫安全控制器與它的上下游，不自己編通道
        kids = kids_of(d)
        for i, c in enumerate(bare or [None]):
            y = 150 + i * 230
            g.box(52, y, 330, 150, d['guards'], '各防護裝置的通道與端子待安全 I/O 表補上*')
            g.arrow(382, y + 75, 460)
            g.box(460, y, 250, 150, f"{c['id']} {c['title']}" if c else '安全控制器：資料沒有列*', c['model'] if c else '')
            down = kids.get(c['id'], []) if c else []
            for k, o in enumerate(down[:4]):
                g.arrow(710, y + 18 + k * 38, 790)
                g.box(790, y + k * 38, 340, 34, f"{o['id']} {o['title']}")
            if not down:
                g.text(730, y + 60, '安全輸出對象：資料沒有寫下游', 11)
    y = 748
    for s in ['斷線、急停或防護開啟 → 撤銷危險動作；復歸只解除鎖定，不直接啟動。' + d['guards']]:
        y += fit(g, 48, y, '• ' + s, 10, 1080, GREY, low=8, rows=2) + 4

    fs = d.get('safety', {}).get('functions', [])
    if fs:
        extra = [k for k in ('stop', 'plr', 'inputs', 'outputs', 'reset') if any(f.get(k) for f in fs)]
        name = dict(stop='停止類別', plr='PLr（待評估）', inputs='輸入', outputs='輸出', reset='復歸')
        wide = dict(stop=86, plr=82, inputs=150, outputs=140, reset=130)
        first = 88 if any(f.get('name') for f in fs) else 54
        rest = 1096 - first - sum(wide[k] for k in extra)
        widths = [first, rest * .34, rest * .66] + [wide[k] for k in extra]
        say = lambda f: '\n'.join(s for s in [(f"【{f['zone']}】" if f.get('zone', '—') != '—' else '') + f.get('reaction', ''), '網路：' + f['network'] if f.get('network') else '', '一般 I/O：' + listed(f['standardIo']) if f.get('standardIo') else '', '註：' + f['note'] if f.get('note') else ''] if s)
        rows = [[f['id'] + ('\n' + f['name'] if f.get('name') else ''), f['trigger'], say(f)] + [listed(f.get(k)) or '—' for k in extra] for f in fs]
        table(g, '安全功能表', '觸發、反應、停止類別、輸入輸出與復歸照第二段資料；PLr 與停止類別待正式風險評估。', 106, 4, ['編號', '觸發', '範圍與反應'] + [name[k] for k in extra], rows, widths, 9.5)
    for base, kind, title in [(110, 'I', '安全輸入接線'), (120, 'O', '安全輸出接線')]:
        points(g, [r for r in io if r['signal'][1] == kind], base, title, 9, True)


# ---------------------------------------------------------------- 110／120／200／300／350 逐點接線
def symbol(g, r, y, safe):
    """現場元件的畫法照 circuit 欄判斷；判斷不出來的畫成待核對的原廠介面，不假設接法。"""
    s, sig, kind = r['circuit'], r['signal'], r['signal'][:2]

    def bus(yy, x, plus=True):
        g.line(x, yy, 1090 if plus else 1086, yy, BLUE)
        if not plus:                                        # 0 V 線跨過 +24 V 母線時留缺口，表示沒有相接
            g.line(1094, yy, 1120, yy, BLUE)
        g.circle(1090 if plus else 1120, yy, 1.8, BLUE)

    def vendor(a):
        g.rect(790, y - 17, 290, 36)
        g.text(800, y - 14, a, 10)
        fit(g, 800, y + 3, s, 8.5, 272, GREY)

    def body(a):
        """三線式裝置的方框：接法說明太長時加高、寫兩行。"""
        two = tw(s, 6.5) > 146
        g.rect(790, y - 17, 230, 41 if two else 36)
        g.text(800, y - 14, a, 10)
        fit(g, 800, y + (2 if two else 3), s, 7 if two else 8, 146, GREY, rows=2 if two else 1)

    if kind == 'DI':
        if re.search(r'隔離|監視輸出|電晶體輸出|安全輸出|待原廠', s):
            vendor('裝置輸出（原廠端子、公共端待核對）')
        elif re.search(r'接點|磁簧|二線', s) and not re.search(r'三線', s):
            nc = bool(re.search(r'b 接點|NC|常閉', s))
            g.line(790, y, 880, y)
            g.contact(900, y, '', nc)
            g.text(800, y - 15, 'S-' + sig, 9.5)
            fit(g, 800, y + 13, s, 8, 262, GREY)
            if '測試脈衝' in s:
                g.line(920, y, 990, y)
                g.text(996, y - 7, 'T* 測試脈衝', 9)
            else:
                g.line(920, y, 1090, y, BLUE)
                g.circle(1090, y, 1.8, BLUE)
        else:
            body('OUT   B-' + sig)
            g.text(958, y - 13, 'BN / +', 8)
            g.text(958, y + 4, 'BU / -', 8)
            bus(y - 7, 1020)
            bus(y + 8, 1020, False)
    elif kind == 'DO':
        coil = re.search(r'閥|線圈|燈|鎖|繼電器|接觸器', s + r['function'])
        if re.search(r'隔離|控制輸入|類比', s) or re.search(r'STO|外部急停|防護停止', head(r['function'])) or (safe and not coil):
            vendor('裝置輸入（原廠端子、公共端待核對）')
        else:
            g.rect(790, y - 14, 54, 28)
            g.line(794, y + 10, 840, y - 10)
            g.text(860, y - 17, 'Y-' + sig + ' / 負載', 10)
            put(g, 860, y - 2, s, 7.5, 222, GREY)
            g.line(844, y, 853, y, BLUE)
            g.line(853, y, 853, y + 22, BLUE)
            bus(y + 22, 853, False)
    else:
        link = 'IO-Link' in s
        body(('C/Q   ' if link else 'OUT   ' if kind == 'AI' else 'IN   ') + 'T-' + sig)
        g.text(958, y - 13, 'L+' if link else '+', 8)
        g.text(958, y + 4, 'L-' if link else '- / 參考', 8)
        bus(y - 7, 1020)
        bus(y + 8, 1020, False)


def points(g, rows, base, title, room, safe=False):
    d, by, per, sheets = g.d, index(g.d), 10, []
    groups = {}
    for r in rows:
        groups.setdefault(r.get('device') or 'IO1', []).append(r)
    for dev, rs in groups.items():
        chunks, cur = [], []
        for i, r in enumerate(rs):
            pair = i + 1 < len(rs) and re.search(r'(CH|OSSD)\s*1$', r['function']) and re.search(r'(CH|OSSD)\s*2$', rs[i + 1]['function'])
            if len(cur) >= per - (1 if pair else 0):        # 雙通道的兩點不拆到兩頁
                chunks.append(cur)
                cur = []
            cur.append(r)
        chunks.append(cur)
        sheets += [(dev, c, i, len(chunks)) for i, c in enumerate(chunks)]
    for (dev, rs, i, n), code in zip(sheets, codes(base, len(sheets), room)):
        kind, c = rs[0]['signal'][:2], by.get(dev)
        g.new(f'{title} {dev}' + (f' / {i + 1}' if n > 1 else ''), '每列對應一個規劃點；端子與線號是規劃代號，原廠接腳、公共端與隔離型式依選型核定。', code=code)
        fit(g, 52, 116, f"{dev} {c['title']}" if c else g.d.get('control', dev), 12, 640)
        bottom = max(300, 215 + (len(rs) - 1) * 49 + 40)
        g.rect(72, 150, 145, bottom - 150)
        g.text(82, 157, f'{dev} / {kind}', 13)
        g.line(275, 141, 1120, 141, BLUE)
        g.line(275, 162, 1086, 162, BLUE)
        g.line(1094, 162, 1120, 162, BLUE)
        g.text(780, 120, '受保護 +24 V（分路見 101）', 10, BLUE)
        g.text(985, 166, 'N24 / 0 V', 10, BLUE)
        g.line(1090, 141, 1090, 215 + (len(rs) - 1) * 49 + 24, BLUE)
        g.line(1120, 162, 1120, 215 + (len(rs) - 1) * 49 + 24, BLUE)
        for k, r in enumerate(rs):
            y = 215 + k * 49
            g.text(90, y - 12, r['signal'], 12)
            if r.get('module'):
                g.text(90, y + 5, r['module'], 8, GREY)
            g.ref.setdefault(r['signal'], code)
            spare = re.match(r'備用|預留|未使用', r['function'])      # 備用點：線做到端子，不畫現場元件
            terminal(g, 217, y, '')
            g.line(217, y, 560 if spare else 790, y, dash=bool(spare))
            fit(g, 285, y - 32, r['function'], 11, 490)
            g.text(285, y - 13, r['wire'], 9, GREEN)
            if r.get('location'):
                fit(g, 285, y + 2, '位置：' + r['location'], 8, 262 if tw('位置：' + r['location'], 7) < 262 else 490, GREY)
            terminal(g, 560, y, r['terminal'])
            if spare:
                g.text(800, y - 7, '備用點：現場元件未接', 10, GREY)
            else:
                symbol(g, r, y, safe)
        y = bottom + 12
        if c:
            y += put(g, 48, y, f"• {dev}：{c['model']}；上游 {c.get('source') or '—'}", 10, 1080, GREY) + 5
        tail = ['雙通道兩條線分開走；測試脈衝 T* 的分配與共用照安全模組手冊。', '安全點只在這裡接線，不接到一般 I/O 模組。'] if safe else ['三線感測與線圈照 PNP 規劃；模組電源與公共端見 199 典型接線，安全輸入輸出見 105。']
        for s in tail:
            y += put(g, 48, y, '• ' + s, 10, 1080, GREY) + 5
        if y > 790:
            g.errors.append(dict(page=g.id, notes_bottom=y))


def io(g):
    safe = {m['id'] for m in safety_modules(g.d)[0]}
    rest = [r for r in g.d['io'] if r.get('device') not in safe]
    for prefix, base, title, room in [('DI', 200, '數位輸入接線', 100), ('DO', 300, '數位輸出接線', 50), ('AI', 350, '類比／IO-Link 輸入接線', 25), ('AO', 375, '類比輸出接線', 25)]:
        points(g, [r for r in rest if r['signal'].startswith(prefix)], base, title, room)


# ---------------------------------------------------------------- 400 驅動
def drives(g):
    d, by = g.d, index(g.d)
    axes, safe_ids = d['axes'], {m['id'] for m in safety_modules(d)[0]}
    controllers = {c['id'] for c in d['components'] if c.get('kind') in ('plc', 'robot', 'gateway', 'ipc')}
    for n, start in enumerate(range(0, len(axes), 3)):
        g.new(f'驅動回路 {n + 1}', '動力由 100 的支路供應；原廠腳位、馬達額定與回授型式待選定。', code=400 + n)
        for k, a in enumerate(axes[start:start + 3]):
            y, i, own = 150 + k * 190, a['id'], by.get(a['id'])
            # 命令來源：第一條「控制器 → 這一軸」的接線
            link = next((l for l in d['links'] if i in ids_in(d, l[1]) and ids_in(d, l[0]) & controllers), None)
            src = next((c for c in mentions(d, link[0]) if c in controllers), None) if link else None
            command = f'{src} / 運動命令' if src else (d.get('drive_command') or '運動命令來源待定') if own else '運動命令來源：資料沒有寫*'
            outs = [r for r in d['io'] if r.get('device') in safe_ids and r['signal'][1] == 'O' and i in ids_in(d, r['function'])]
            if outs:
                safe = f"安全停止：{outs[0]['device']} {ranges([r['signal'] for r in outs])}（見 {'、'.join(dict.fromkeys(g.ref.get(r['signal'], '120') for r in outs))}）"
            elif link and re.search(r'STO|安全', link[2]):
                safe = f'安全停止：走 {src} 網路（見 102）'
            elif not own and src:
                safe = f'安全停止：隨 {src}（見 105）'
            else:
                safe = '安全停止介面待確認*'
            feed = ('動力：' + ' → '.join(upstream(d, i)[:-1]) if own and own.get('source') else f'由 {src} 供電（附加軸，見原廠）' if src else '動力支路：資料沒有寫*')
            g.text(65, y - 24, f"{i} / {a['title']}", 14)
            fit(g, 65, y + 24, feed + (f'（見 {g.ref[i]}）' if own and i in g.ref else ''), 9.5, 250, MAGENTA)
            g.line(65, y + 42, 320, y + 42, MAGENTA)
            g.rect(320, y, 275, 126)
            fit(g, 336, y + 7, f'{i} 驅動器' if own else f'{i} 驅動單元（{src} 內）' if src else f'{i} 驅動器', 12, 245)
            g.text(334, y + 34, 'PWR IN', 9)
            g.text(515, y + 34, 'MOTOR', 9)
            g.text(334, y + 73, 'CMD', 9)
            g.line(595, y + 42, 871, y + 42, MAGENTA)
            g.text(625, y + 24, f'W-M-{i} / 動力線束', 10, GREEN)
            g.circle(900, y + 42, 29, fill=False)
            g.text(888, y + 29, 'M', 18)
            g.text(949, y + 24, 'M-' + i, 12)
            if a.get('feedback') is False:
                g.text(625, y + 66, '變頻器開迴路，沒有編碼器回授', 9.5, GREY)
            else:
                g.text(515, y + 73, 'FEEDBACK', 9)
                g.line(595, y + 83, 900, y + 83)
                g.line(900, y + 83, 900, y + 71)
                g.text(625, y + 66, f'W-E-{i} / 原廠回授', 10, GREEN)
            g.line(930, y + 42, 1035, y + 42, PE)
            g.earth(1035, y + 42)
            g.text(1050, y + 37, 'PE', 10, PE)
            g.line(65, y + 83, 320, y + 83)
            fit(g, 65, y + 65, command, 9.5, 250)
            g.line(65, y + 113, 320, y + 113)
            fit(g, 65, y + 95, safe, 9.5, 250)
            g.text(334, y + 105, 'SAFE* / 原廠停止介面待確認', 9)
            fit(g, 625, y + 92, a['model'], 9.5, 505)
            put(g, 625, y + 108, a['role'], 9, 505, GREY)
        g.notes(d.get('drive_notes') or [], 722)


# ---------------------------------------------------------------- 清單
def schedules(g):
    d, by = g.d, index(g.d)
    dev = any(r.get('device') for r in d['io'])
    rows = [[r['signal']] + ([r.get('module') or r.get('device', '')] if dev else []) + [r['terminal'], r['wire'], r['function'], r['circuit']] for r in d['io']]
    table(g, 'I/O、端子與線號清單', '點序為工程分配草案，模組位址及 X 端子型式待 PLC／I/O 選型後核定。', 500, 60, ['功能點'] + (['模組'] if dev else []) + ['規劃端子', '線號', '現場功能', '接線型式／備註'], rows, ([64, 56] if dev else [80]) + [82, 86, 420, 388] if dev else [80, 100, 110, 420, 386], 10)


def axis_table(g):
    d, by = g.d, index(g.d)
    rows = [[a['id'], a['title'], a['model'], ' → '.join(upstream(d, a['id'])) if a['id'] in by else '不在電盤元件表（見 102）', f"W-M-{a['id']}" + ('' if a.get('feedback') is False else f"、W-E-{a['id']}"), a['role']] for a in d['axes']]
    table(g, '驅動與馬達線束清單', '軸代號沿用 3D；實際功率、原廠接頭、抱閘與安全停止功能依最終驅動規格定案。', 450, 25, ['驅動', '用途', '型式', '電源鏈', '線束', '備註'], rows, [54, 150, 250, 190, 130, 322], 10)


def register(g):
    d = g.d
    where = lambda c: '盤外' if c.get('free') else f"電盤第 {c['row']} 列" if c.get('row') else ''
    rows = [[c['id'], c['title'], c['model'], (f"{c['source']}（{CATEGORY['ac'] if c.get('kind') == 'psu' else CATEGORY.get(c.get('category'), '—')}）" if c.get('source') else '—'), where(c)] for c in d['components']]
    table(g, '元件對照表', '元件、上游與位置照第二段資料；不是完整採購 BOM。', 600, 60, ['代號', '元件', '規劃型號／狀態', '上游', '位置'], rows, [62, 300, 500, 130, 104], 10.5)
    items = [('', s) for s in d['notes'] + d.get('added', [])] + [('原始資料', s) for s in d['sources']] + [('原廠來源', f'{t}  {u}') for t, u in d['references']]
    pages, y = [[]], 123
    for kind, s in items:
        text = ('• ' if not kind else f'{kind}：') + s
        h = height(text, 1078, 12) + 9
        if pages[-1] and y + h > 770:
            pages.append([])
            y = 123
        pages[-1].append((y, text))
        y += h
    for i, page in enumerate(pages):
        g.new('設計註記與來源' + (f' / {i + 1}' if len(pages) > 1 else ''), '工程規劃的前提、待確認事項與新增項目。', code='699' if i == 0 else f'699-{i + 1}')
        for y, text in page:
            put(g, 52, y, text, 12, 1078)


def build(g, panel_layout, typical_io):
    g.ref = {}                                              # 元件與信號所在的圖號，畫到時記下來，後面的圖引用
    panel_layout(g)
    power(g)
    dc(g)
    interfaces(g)
    safety(g)
    typical_io(g)
    io(g)
    if g.d['axes']:
        drives(g)
        axis_table(g)
    schedules(g)
    register(g)


# ---------------------------------------------------------------- verify.py 用
def missing(d, pages):
    """圖面漏畫的電源、分路、安全功能與盤外元件。pages：[(圖名, 圖上的文字)]。"""
    flat = lambda s: re.sub(r'\s+', '', str(s))
    text = lambda key: '\n'.join(t for name, t in pages if key in name)
    has = lambda t, i: re.search(r'(?<![A-Za-z0-9])' + re.escape(i) + r'(?![A-Za-z0-9])', t)
    main, low, safe, outside, out = text('主電源圖'), text('24 VDC'), text('安全'), text('盤外'), []
    # 直接從資料列出該出現的元件，不用畫圖時的分組：分組漏掉的，這裡才查得出來
    P, told, by = d.get('power', {}), dc_told(d), index(d)
    ring = [c['id'] for c in d['components'] if by[upstream(d, c['id'])[0]].get('source') in by]
    if ring:
        out.append('source 接成一圈，圖面不完整：' + '、'.join(ring))
    tabled = {i for b in P.get('branches', []) for i in b.get('loads', []) if i not in told}
    for c in d['components']:
        i, low_side = c['id'], on_dc(d, c['id']) or c.get('category') == 'dc'
        if c.get('kind') == 'psu':
            if not has(main, i) and not (on_dc(d, i) and has(low, i)):
                out.append(f'主電源圖沒有 {i}')
            continue
        if (c.get('category') == 'ac' or (i in tabled and not low_side)) and not has(main, i):
            out.append(f'主電源圖沒有 {i}')
        if low_side and not has(low, i) and (on_dc(d, i) or not has(main, i)):
            out.append(f'24 V 圖沒有 {i}')
    out += [f'主電源圖沒有 {i}' for i in ac_ids(d) if not has(main, i) and f'主電源圖沒有 {i}' not in out]
    for b in P.get('dcBranches', []):
        lost = [i for i in b.get('loads', []) if not has(low, i)]
        if flat(b['name']) not in flat(low) or lost:
            out.append(f"24 V 圖沒有 {b['cp']} 第 {b.get('no', '')} 路（{b['name']}）" + ('的負載 ' + '、'.join(lost) if lost else ''))
    out += [f"安全頁沒有 {f['id']}" for f in d.get('safety', {}).get('functions', []) if not has(safe, f['id'])]
    if d['panels']:
        out += [f"盤外元件頁沒有 {c['id']}" for c in d['components'] if c.get('free') and not has(outside, c['id'])]
    return out

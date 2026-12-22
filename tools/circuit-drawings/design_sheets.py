"""由設計資料（web/machine.json）產生的圖面：只畫設計裡有的裝置、接線與 I/O。

cad_sheets／render 的固定版面會畫 K1、GC1、PS1、QF1 等慣例元件；設計資料沒有這些元件時不能畫出來，
所以電源、接線、安全、I/O 頁都改成照 circuit-data.json 的 design（裝置、接線、軸）逐條畫。
"""
from cad_sheets import BLUE, GREEN, MAGENTA, terminal

KIND_ORDER = ['trigger', 'usb3', 'light', 'network', 'io', 'safety']
KIND_TITLE = {'trigger': '觸發接線', 'usb3': '相機 USB3 接線', 'light': '光源接線', 'network': '網路接線', 'io': 'I/O 接線', 'safety': '安全接線'}
KIND_COLOR = {'power': MAGENTA, 'trigger': GREEN, 'light': BLUE, 'usb3': '#111111', 'network': '#111111', 'io': '#111111', 'safety': '#111111'}


def names(g):
    return {d['id']: d for d in g.d['design']['devices']}


def label(dev, i):
    d = dev.get(i)
    return f"{i} {d['name']}" if d else i


def mark(d):
    return '既有' if d and d.get('existing') else '新增'


def power(g):
    """電源樹：每條 power 接線畫一次；一個裝置有兩個電源時，第二條列在頁尾，不重複畫框。"""
    links = [l for l in g.d['design']['links'] if l['kind'] == 'power']
    dev = names(g)
    if not links:
        return
    child, seen, second = {}, set(), []
    for l in links:
        if l['to'] in seen:
            second.append(l)
            continue
        seen.add(l['to'])
        child.setdefault(l['from'], []).append(l)
    roots = [i for i in child if i not in seen]
    done, rows = set(), []

    def walk(i, depth, link):
        done.add(i)
        at = len(rows)
        kids = [l for l in child.get(i, []) if l['to'] not in done]
        rows.append(None)
        rows[at] = dict(id=i, depth=depth, link=link, kids=[])
        for l in kids:
            rows[at]['kids'].append(len(rows))
            walk(l['to'], depth + 1, l)

    for r in roots:
        walk(r, 0, None)
    # 接成一圈、走不到的接線：列在頁尾，不能默默漏掉
    second += [l for l in links if l['to'] not in done and l not in second]
    per = 9
    for start in range(0, len(rows), per):
        g.new('電源分配' + (f' {start // per + 1}' if len(rows) > per else ''), '依設計資料的電源接線逐條畫，單線功能圖；電壓制式、極數、保護額定與線徑待確認。', code=100 + start // per)
        page = rows[start:start + per]
        for k, r in enumerate(page):
            x, y = 60 + r['depth'] * 110, 122 + k * 58
            g.box(x, y, 300, 40, label(dev, r['id']), '', MAGENTA)
            g.text(x + 308, y + 4, mark(dev.get(r['id'])), 10)
            if r['link']:
                g.text(x + 340, y + 4, r['link']['id'], 10, GREEN)
                g.text(x + 340, y + 20, r['link']['signals'] or '—', 10, limit=1130 - x - 340)
                px = x - 110 + 30
                g.line(px, y + 20, x, y + 20, MAGENTA)
                above = [j for j, q in enumerate(page) if (start + k) in q['kids']]
                g.line(px, (122 + above[0] * 58 + 40) if above else 116, px, y + 20, MAGENTA)
        notes = [f"{l['id']}：{label(dev, l['from'])} → {label(dev, l['to'])}（{l['signals'] or '—'}）" for l in second] if start + per >= len(rows) else []
        g.notes(notes + ['PE 不經開關或熔絲；接地策略、短路額定與選擇性由電控工程師確認。'], 122 + len(page) * 58 + 12)


def wiring(g):
    dev = names(g)
    for n, kind in enumerate(KIND_ORDER):
        links = [l for l in g.d['design']['links'] if l['kind'] == kind]
        for start in range(0, len(links), 10):
            g.new(KIND_TITLE[kind] + (f' {start // 10 + 1}' if len(links) > 10 else ''), '每一條對應設計資料的一筆接線；代號是線號，箭頭是訊號或能量方向。', code=110 + n * 10 + start // 10)
            for i, l in enumerate(links[start:start + 10]):
                y = 126 + i * 56
                g.box(52, y, 300, 44, label(dev, l['from']))
                g.box(840, y, 300, 44, label(dev, l['to']))
                g.arrow(352, y + 24, 840, '', KIND_COLOR[kind])
                g.text(362, y + 5, l['id'], 10, GREEN)
                g.text(450, y + 5, l['signals'] or '—', 10, limit=380)
                c = l.get('cable')
                if c:
                    g.text(362, y + 29, '線材：' + c, 9, limit=470)
                elif l.get('existing'):
                    g.text(362, y + 29, '沿用既有線材', 9)
            g.notes(['沒有寫線材的接線，線種與長度待配線設計決定。'], 700)


def io(g):
    dev, groups = names(g), {}
    for r in g.d['io']:
        groups.setdefault(r.get('device') or '未指定', []).append(r)
    sheet = 200
    for owner, points in groups.items():
        for start in range(0, len(points), 9):
            g.new(f'{owner} I/O 接線' + (f' {start // 9 + 1}' if len(points) > 9 else ''), '每列對應一個 I/O 點；端子為規劃代號，不是原廠腳位。', code=sheet)
            sheet += 1
            g.rect(60, 120, 190, 560)
            g.text(72, 130, label(dev, owner), 13, limit=170)
            g.text(72, 176, mark(dev.get(owner)) + '控制器', 10)
            for i, r in enumerate(points[start:start + 9]):
                y, out = 222 + i * 52, r['signal'][1] == 'O'
                g.text(80, y - 12, r['signal'], 12)
                terminal(g, 250, y, '')
                g.line(250, y, 800, y)
                a, b = (790, 800) if out else (260, 250)
                g.line(a, y - 4, b, y)
                g.line(a, y + 4, b, y)
                g.text(280, y - 34, r['function'], 11, limit=510)
                g.text(300, y + 4, r['wire'], 9, GREEN)
                terminal(g, 560, y, r['terminal'])
                g.box(800, y - 20, 335, 40, label(dev, r['to']) if r.get('to') else ('現場負載' if out else '現場感測器'))
            g.notes(['24 V 供電、COM 與極性依各控制器的原廠手冊；接線型式見 I/O 清單。'], 700)


def schedules(g):
    for start in range(0, len(g.d['io']), 16):
        g.new('I/O 清單' + (f' {start // 16 + 1}' if len(g.d['io']) > 16 else ''), '點序為工程分配草案，實際位址與端子待 PLC、手臂 I/O 規劃核定。', code=500 + start // 16)
        g.table(['信號', '規劃端子', '線號', '用途', '回路／備註'], [[r['signal'], r['terminal'], r['wire'], r['function'], r['circuit']] for r in g.d['io'][start:start + 16]], [80, 100, 100, 345, 472], size=11)
    safe = [d for d in g.d['design']['devices'] if d['kind'] == 'safety']
    g.new('安全相關', '本頁只列設計資料裡的安全裝置；安全等級、停止類別與回路須依風險評估另行設計與驗證。', code='105')
    if safe:
        g.table(['代號', '名稱', '狀態'], [[d['id'], d['name'], mark(d)] for d in safe], [120, 700, 200], size=12)
    else:
        g.text(60, 130, g.d['guards'], 14, limit=1060)
        g.text(60, 180, '設計資料沒有列安全控制器、急停或門鎖，本圖不畫安全回路。', 13, limit=1060)
    axes = g.d['design']['axes']
    for start in range(0, len(axes), 18):
        g.new('軸與致動器清單' + (f' {start // 18 + 1}' if len(axes) > 18 else ''), '行程與最高速度取自動作步驟的設定值，不是實機量測。', code=450 + start // 18)
        g.table(['代號', '用途', '型式', '行程', '最高速度', '狀態'], [[a['id'], a['title'], a['drive'], a['range'], a['speed'], '既有' if a['existing'] else '新增'] for a in axes[start:start + 18]], [130, 390, 130, 200, 147, 100], size=11)


def register(g):
    parts = g.d['design']['devices']
    for start in range(0, len(parts), 14):
        g.new('裝置清單' + (f' {start // 14 + 1}' if len(parts) > 14 else ''), '由設計資料的裝置產生；元件編號對應元件資料庫。', code=600 + start // 14)
        g.table(['代號', '裝置', '型號／元件編號', '狀態'], [[p['id'], p['name'], p['model'], mark(p)] for p in parts[start:start + 14]], [110, 480, 407, 100], size=12)
    g.new('註記與來源', '本圖冊與 I/O 表由同一份設計資料產生。', code='699')
    y = 123
    for s in g.d['notes'] + g.d.get('added', []):
        y += g.text(52, y, '• ' + s, 13, limit=1078) + 10
    y += 15
    g.text(52, y, '原始資料', 15)
    y += 27
    for s in g.d['sources']:
        y += g.text(52, y, s, 11) + 5
    if y > 764:
        g.errors.append(dict(page=g.id, notes_bottom=y))


def build(g, panel_layout, drive_wiring):
    if g.d['panels']:
        panel_layout(g)
    power(g)
    wiring(g)
    io(g)
    if g.d['axes']:
        drive_wiring(g)
    schedules(g)
    register(g)

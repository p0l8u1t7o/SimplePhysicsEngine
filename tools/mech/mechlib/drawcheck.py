# 尺寸草圖的自動檢查（純資料，不需要 build123d）：文字互相重疊、文字壓在線上、文字方向、超出圖框、字太小、漏標尺寸、數字和實體不符。
#   check(sheet, dims, rows)：sheet 是 sheet.py 排好的圖元；dims、rows 是「從輸出的 STEP 讀回來」的特徵算出來應該要標的內容。
MIN_EM = 2.5


def seg_box(p, q, b):
    """線段和矩形（x0, y0, x1, y1）有沒有相交（Liang–Barsky）"""
    t0, t1 = 0.0, 1.0
    dx, dy = q[0] - p[0], q[1] - p[1]
    for d, a in ((-dx, p[0] - b[0]), (dx, b[2] - p[0]), (-dy, p[1] - b[1]), (dy, b[3] - p[1])):
        if d == 0:
            if a < 0:
                return False
        elif d < 0:
            t0 = max(t0, a / d)
        else:
            t1 = min(t1, a / d)
        if t0 > t1:
            return False
    return True


def check(sheet, dims, rows, page=(420, 297), margin=10, tol=.06):
    out = []
    add = lambda kind, msg: out.append({'kind': kind, 'message': msg})
    T = [t for t in sheet.texts if t['layer'] != 'watermark']
    for i, a in enumerate(T):
        p = a['box']
        if a['em'] < MIN_EM:
            add('text-small', f"「{a['s']}」字高 {a['em']} mm，小於 {MIN_EM} mm")
        if a['rot'] not in (0, 90):
            add('text-direction', f"「{a['s']}」轉了 {a['rot']}°：只能從下方（0°）或右方（90°）讀")
        if p[0] < margin or p[1] < margin or p[2] > page[0] - margin or p[3] > page[1] - margin:
            add('out-of-frame', f"「{a['s']}」超出圖框")
        for b in T[i + 1:]:
            q = b['box']
            w, h = min(p[2], q[2]) - max(p[0], q[0]), min(p[3], q[3]) - max(p[1], q[1])
            if w > .1 and h > .1:
                add('text-overlap', f"「{a['s']}」和「{b['s']}」重疊 {w:.1f} × {h:.1f} mm")
        s = (p[0] + .15, p[1] + .15, p[2] - .15, p[3] - .15)
        for ln in sheet.lines:
            if ln['layer'] == 'iso' and a['layer'] == 'table':
                continue
            P = ln['pts']
            if any(seg_box(P[k], P[k + 1], s) for k in range(len(P) - 1)):
                add('text-on-line', f"「{a['s']}」壓在{ {'outline': '輪廓線', 'hidden': '隱藏線', 'dim': '尺寸線', 'frame': '框線', 'leader': '引線', 'center': '中心線', 'iso': '等角圖'}.get(ln['layer'], ln['layer'])}上")
                break
    if sheet.meta.get('overflow'):
        add('table-overflow', f"表格與說明超出圖框 {sheet.meta['overflow']} mm")
    # 漏標：每個外形、階面都要有一條尺寸，數值相同
    left = list(sheet.dims)
    for d in dims:
        k = next((i for i, x in enumerate(left) if x['view'] == d['view'] and x['axis'] == d['axis'] and x['kind'] == d['kind'] and abs(x['value'] - d['value']) <= tol and abs(x['from'] - d['from']) <= tol), None)
        if k is None:
            add('missing-dim', f"{d['view']}漏標{'水平' if d['axis'] == 'u' else '垂直'}尺寸 {d['value']:.1f}（{'外形' if d['kind'] == 'overall' else '階面'}）")
        else:
            left.pop(k)
    for x in left:
        add('wrong-dim', f"{x['view']}的尺寸 {x['text']} 在實體上找不到")
    for x in sheet.dims:
        t = next((t for t in sheet.texts if t['group'] == x['group'] and t['layer'] == 'dimtext'), None)
        if t is None:
            add('missing-dim', f"{x['view']}的尺寸線沒有數字（{x['value']:.1f}）")
        elif abs(float(t['s']) - x['value']) > tol:
            add('wrong-dim', f"{x['view']}的尺寸寫 {t['s']}，實體是 {x['value']:.1f}")
    left = list(sheet.rows)
    for r in rows:
        k = next((i for i, x in enumerate(left) if x['view'] == r['view'] and x['spec'] == r['spec'] and (r['x'] is None or (abs(x['x'] - r['x']) <= tol and abs(x['y'] - r['y']) <= tol))), None)
        if k is None:
            add('missing-dim', f"{r['view']}漏標 {r['spec']}" + ('' if r['x'] is None else f"（X {r['x']:.1f}、Y {r['y']:.1f}）"))
            continue
        x = left.pop(k)
        if r['x'] is not None and not any(t['layer'] == 'tag' and t['s'] == x['tag'] for t in sheet.texts):
            add('missing-dim', f"{r['view']}沒有標記 {x['tag']}")
    for x in left:
        add('wrong-dim', f"孔位表的 {x['tag']}（{x['spec']}）在實體上找不到")
    return out

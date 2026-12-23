# 製造包：同外形的零件合併編號，每件輸出 STEP、DXF（前視 1:1 輪廓）與尺寸草圖 PDF，並從輸出的 STEP 讀回來核對。
#   build_package(ctx, results, templates, rows, folder, info, faults) → { parts, market, issues }，寫 assembly.step、parts/、drawings/；
#   BOM 與 manifest 由 mech.mjs 寫（要算雜湊）。只出草稿：審核狀態、公差、圖框由工程師決定。
import re
from datetime import datetime
from pathlib import Path
from build123d import Compound, export_step, import_step
from .features import extract, broken_holes
from .drawcheck import check
from . import sheet as sh

STAMP = datetime(2000, 1, 1)          # STEP 檔頭的時間固定：內容沒變，檔案雜湊就不變


def _local(ctx, p):
    fr = ctx.frames.get(p.label)
    s = p.moved(fr.location.inverse()) if fr else p.moved(p.location.inverse())
    s.label = p.label
    return s


def _signature(s, material, finish, section):
    """同一個零件的判定：材質、表面處理、局部外框、體積、質心、面數，加上每個孔、長孔、方孔、階面、斜面的位置與大小；左右對稱件的質心不同，不會混在一起"""
    f = extract(s, section)
    n = lambda v: tuple(n(x) for x in v) if isinstance(v, (list, tuple)) else round(v, 1) + 0.0 if isinstance(v, float) else v
    made = tuple((k, tuple(sorted((tuple((a, n(b)) for a, b in sorted(x.items())) for x in f[k]), key=repr))) for k in ('holes', 'slots', 'cutouts', 'steps', 'slants', 'partial') if f.get(k))
    b, c = s.bounding_box(), s.center()
    r = lambda v: round(v, 1) + 0.0
    return (material, finish, made, r(b.min.X), r(b.min.Y), r(b.min.Z), r(b.max.X), r(b.max.Y), r(b.max.Z), round(s.volume, 0), r(c.X - b.min.X), r(c.Y - b.min.Y), r(c.Z - b.min.Z), len(s.faces()))


def _material(text):
    """尺寸表的材質欄 → 材質、表面處理、是不是型材"""
    if not text:
        return '', '', False
    if text.startswith('鋁擠型'):              # 「鋁擠型 40×40（A6063-T5 黑色陽極）」：括號裡是指定的材質與表面處理
        base, _, inner = text.partition('（')
        inner = inner.removesuffix('）').strip()
        m = re.match(r'(A\d{4}\S*)?\s*(.*)$', '' if inner == '市購裁切' else inner)
        return ' '.join(x for x in (base.strip(), m[1]) if x), m[2] or '型材原色陽極（市購）', True
    head, _, tail = text.partition(' ')
    return head, tail, False


def _numbers(size):
    """尺寸文字裡的「a × b × c」（可能有好幾組）與「長 n」"""
    tri = [tuple(float(x) for x in m) for m in re.findall(r'([\d.]+)\s*×\s*([\d.]+)\s*×\s*([\d.]+)', size)]
    ln = re.search(r'長\s*([\d.]+)', size)
    return tri, float(ln.group(1)) if ln else None


def size_issue(size, bbox, section, tol=1.0):
    """尺寸表的文字和實體外形不一致時回傳說明"""
    d = sorted(bbox)
    L = re.match(r'L ([\d.]+) × ([\d.]+) × ([\d.]+)，長 ([\d.]+)', size)      # 角鐵：寬、高、板厚、長；和外框比的是寬、高、長
    tri, ln = ([tuple(float(L.group(i)) for i in (1, 2, 4))], None) if L else _numbers(size)
    real = ' × '.join(sh.fmt(v) for v in d)
    if section or (ln and not tri):
        return f'尺寸表寫長 {sh.fmt(ln)}，STEP 是 {sh.fmt(d[2])} mm' if ln and all(abs(ln - v) > tol for v in d) else None
    if not tri or any(all(abs(a - b) <= tol for a, b in zip(sorted(t), d)) for t in tri):
        return None
    return f'尺寸表寫 {size.split("（")[0]}，STEP 是 {real} mm'


def build_package(ctx, results, templates, rows, folder, info, prefix='MECH', log=print, faults=None):
    folder = Path(folder)
    for d in ('parts', 'drawings'):
        (folder / d).mkdir(parents=True, exist_ok=True)
    made = {r['name']: r for r in rows}
    groups, market, issues = {}, {}, []
    add = lambda kind, part, msg: issues.append({'kind': kind, 'part': part, 'message': msg})
    for r in results:
        mod = templates[r['template']]
        for p in r['compound'].children:
            lab, rid = p.label, r['id']
            suffix = lab[len(rid) + 1:] if lab.startswith(rid + '-') else lab
            if re.search(mod.MARKET_PARTS, lab):
                m = market.setdefault(re.sub(r'^bar-light-\d+-', 'bar-light-', suffix), {})
                m[rid] = m.get(rid, 0) + 1
                continue
            row, comparable = made.get(lab), True
            for pat, to, cmp in mod.MADE_ALIAS:
                if row is None and re.search(pat, lab):
                    row, comparable = made.get(re.sub(pat, to, lab)), cmp
            mat, finish, section = _material(row and row['material'])
            s = _local(ctx, p)
            key = _signature(s, mat, finish, section)
            g = groups.get(key)
            if g is None:
                g = groups[key] = {'shape': s, 'label': lab, 'name': suffix, 'material': mat, 'finish': finish, 'section': section, 'notes': [], 'use': {}, 'labels': []}
                if row is None:
                    add('no-material', lab, '加工件表沒有這個零件：材質、表面處理未指定')
                b = s.bounding_box().size
                if row and comparable:
                    msg = size_issue(row['size'], (b.X, b.Y, b.Z), section)
                    if msg:
                        add('size-mismatch', lab, msg)
                if len(s.solids()) > 1:
                    add('split-solid', lab, f'實體分成 {len(s.solids())} 塊，不是一個零件')
            if row and row['note'] and row['note'] not in g['notes']:
                g['notes'].append(row['note'])
            g['use'][rid] = g['use'].get(rid, 0) + 1
            g['labels'].append(lab)
    issues.extend(ctx.problems)
    asm = Compound(children=[r['compound'] for r in results], label=f'{prefix}-assembly')
    export_step(asm, str(folder / 'assembly.step'), timestamp=STAMP)
    out = []
    for i, g in enumerate(groups.values(), 1):
        no = f'{prefix}-P{i:02d}'
        name = re.sub(r'-(p|n|\d+)$', '', re.sub(r'-\d+(?=-)', '', g['name'])) if len(g['labels']) > 1 else g['name']      # 合併的零件拿掉流水號
        stem = f"{no}_{re.sub(r'[^A-Za-z0-9._-]+', '-', name)}"
        s, qty = g['shape'], sum(g['use'].values())
        bent = 'bracket' in g['name'] and not g['material']
        slant = extract(s, g['section'])
        process = '市購型材裁切、端面加工' if g['section'] else '折彎，或改用市購角座（待確認）' if bent else 'CNC 銑削、鑽孔' + ('（含斜面）' if slant['slants'] else '')
        part = {'no': no, 'name': name, 'material': g['material'], 'finish': g['finish'], 'process': process, 'qty': qty, 'note': '；'.join(g['notes']), 'section': g['section']}
        f = folder / 'parts' / f'{stem}.step'
        s.label = no
        export_step(s, str(f), timestamp=STAMP)
        # 讀回輸出的 STEP：外框與體積要相同，草圖的尺寸用讀回來的實體核對
        back = import_step(str(f))
        a, b = s.bounding_box(), back.bounding_box()
        if any(abs(getattr(getattr(a, e), k) - getattr(getattr(b, e), k)) > .02 for e in ('min', 'max') for k in 'XYZ') or abs(back.volume - s.volume) > max(1, s.volume * 1e-4):
            add('step-readback', no, '輸出的 STEP 讀回來外框或體積不同')
        sheet, front = sh.layout(s, part, info)
        if faults:                       # 測試用：故意放錯，確認檢查抓得到
            faults(sheet, part)
        feat = extract(back, g['section'])
        want = sh.expected(feat, [tuple(v) for v in sheet.meta['frame']])
        bad = check(sheet, *want)
        for e in bad:
            add(e['kind'], no, e['message'])
        seen = {}
        for a_, b_, g_ in broken_holes(feat):
            n_, m_ = seen.get((a_, b_), (0, 9))
            seen[(a_, b_)] = (n_ + 1, min(m_, g_))
        for (a_, b_), (n_, m_) in seen.items():
            add('broken-hole', no, f"{a_} 和{b_} " + ('相通' if m_ < 0 else f'之間只剩 {m_:.1f} mm') + (f'（{n_} 處）' if n_ > 1 else ''))
        sh.write_dxf(front, str(folder / 'parts' / f'{stem}.dxf'))
        sh.render([sheet], str(folder / 'drawings' / f'{stem}.pdf'), str(folder / 'drawings' / f'{stem}.png') if info.get('png') else None)
        size = [round(v, 1) for v in (a.size.X, a.size.Y, a.size.Z)]
        out.append({**part, 'size': size, 'volume': round(s.volume, 1), 'use': g['use'], 'labels': g['labels'], 'scale': sheet.meta['scale'], 'features': len(sheet.rows) + len(sheet.dims),
                    'review': [t for t, v in (('斜面', feat['slants']), ('刻度等淺刻', feat['marks']), ('不完整的圓孔或圓弧', feat['other'])) if v],
                    'files': [f'parts/{stem}.step', f'parts/{stem}.dxf', f'drawings/{stem}.pdf'], 'drawingOk': not bad, 'measure': sh.measures(*want)})
        log(f"{no} {name} ×{qty}　{sheet.meta['scale']}　{'通過' if not bad else f'{len(bad)} 項要處理'}")
    return {'parts': out, 'market': [{'name': k, 'use': v, 'qty': sum(v.values())} for k, v in market.items()], 'issues': issues}

# 樣板 parts：一般非標準件的清單（轉接板、支架、治具板、鋁擠型框架），每件給形狀、尺寸、位置與孔位。
# 新站用這個：場景（web/js）和 tools/mech-data.mjs 從同一份常數產生同一張清單，場景畫方塊、這裡出 STEP。
#
# 資料（fixtures-data 的一個 assembly）：
#   { template: 'parts', id, frame: 'world'|'cad'（預設 world：three.js 座標，y 朝上；cad：X=世界 x、Y=−世界 z、Z=世界 y）,
#     parts: [{ name, type: 'plate'|'block'|'extrusion'|'angle', material, note,
#               size: [x, y, z]（plate／block；plate 的厚度是 z）| s（extrusion 斷面邊長，預設 40）| [寬, 高, 長, 厚]（angle）,
#               pos: [x, y, z]（中心；extrusion 用 from、to）, rot: [rx, ry, rz]（度，three.js Euler XYZ）,
#               holes: [{ x, y, d, cbore: [D, 深]? }]（只有 plate／block：局部 z 方向貫穿，局部座標原點在中心；其他型式寫了會列為問題）,
#               slots: [{ x, y, w, l, along: 'x'|'y' }] }] }
from build123d import Box, Pos, Compound, Plane
from .geom import V, unit, hole_z, slot_z, cbore, extrusion, frame_from_euler, world_to_cad


def _frame(p, frame):
    """零件的原點與三軸（CAD 座標）"""
    pos = p.get('pos') or [0, 0, 0]
    ax = frame_from_euler(p.get('rot') or [0, 0, 0])
    if frame == 'world':
        pos, ax = world_to_cad(pos), [world_to_cad(a) for a in ax]
    return V(pos), [V(a) for a in ax]


def _n(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def _material(p):
    """型材一律寫成「鋁擠型 s×s」開頭：製造包靠它分出市購裁切件，不會列成 CNC 加工"""
    m, s = p.get('material'), p.get('s', 40)
    if p['type'] != 'extrusion':
        return m or 'A6061-T6'
    return m if m and m.startswith('鋁擠型') else f"鋁擠型 {s}×{s}（{m or '市購裁切'}）"


def _outside(p, name, ctx):
    """孔心在零件外面、長孔整個在零件外面、或這種型式不能開孔：實體上不會有，要講出來"""
    if p['type'] in ('plate', 'block'):
        sx, sy, _ = p['size']
        for f in (p.get('holes') or []) + (p.get('slots') or []):
            w = f.get('l', 0) + f.get('w', 0)            # 長孔的 l 是中心距
            r = (w if f.get('along', 'x') == 'x' else f['w'], f['w'] if f.get('along', 'x') == 'x' else w) if 'w' in f else (f['d'], f['d'])
            if 'w' not in f and (abs(f['x']) >= sx / 2 or abs(f['y']) >= sy / 2):      # 圓孔：孔心要在零件裡面；長孔開到板邊可能是刻意的
                ctx.problems.append({'kind': 'missing-hole', 'part': name, 'message': f"孔（{_n(f['x'])}, {_n(f['y'])}）的中心在零件外面，實體上不是完整的孔"})
            elif abs(f['x']) - r[0] / 2 >= sx / 2 or abs(f['y']) - r[1] / 2 >= sy / 2:
                ctx.problems.append({'kind': 'missing-hole', 'part': name, 'message': f"孔（{_n(f['x'])}, {_n(f['y'])}）整個在零件外面，實體上沒有"})
    elif p.get('holes') or p.get('slots'):
        ctx.problems.append({'kind': 'missing-hole', 'part': name, 'message': f"{p['type']} 不能寫 holes、slots，實體上沒有這些孔；要開孔請改用 plate 或 block"})


def _size_text(p):
    t = p['type']
    if t == 'extrusion':
        return f"{p.get('s', 40)}×{p.get('s', 40)}，長 {_n(p['_len'])}"
    if t == 'angle':
        w, h, l, th = p['size']
        return f'L {w} × {h} × {th}，長 {l}'
    return ' × '.join(str(round(v, 1)) for v in p['size'])


def build(ctx, data, items, log=print, debug=False):
    prefix = data.get('prefix', 'MECH')
    out = []
    for item in items:
        frame = item.get('frame', 'world')
        solids, names = [], set()
        for p in item['parts']:
            t, name, n = p['type'], f"{item['id']}-{p['name']}", 1
            while name in names:                # 同名的零件加編號：名稱是座標與尺寸表的鍵，重複會互相蓋掉
                n += 1
                name = f"{item['id']}-{p['name']}-{n}"
            names.add(name)
            _outside(p, name, ctx)
            if t == 'extrusion':
                a, b = (V(world_to_cad(p['from'])), V(world_to_cad(p['to']))) if frame == 'world' else (V(p['from']), V(p['to']))
                up = V(world_to_cad(p.get('up', [1, 0, 0])) if frame == 'world' else p.get('up', [1, 0, 0]))
                if abs(unit(b - a).dot(unit(up))) > .99:
                    up = V((0, 0, 1)) if abs(unit(b - a).Z) < .9 else V((1, 0, 0))
                p['_len'] = (b - a).length
                solids.append(extrusion(ctx, a, b, p.get('s', 40), up, name))
            else:
                if t == 'angle':
                    w, h, l, th = p['size']
                    s = Pos(0, 0, -h / 2 + th / 2) * Box(l, w, th) + Pos(0, -w / 2 + th / 2, 0) * Box(l, th, h)      # 外框 l × w × h，中心在原點
                    size = (l, w, h)
                else:
                    sx, sy, sz = p['size']
                    s = Box(sx, sy, sz)
                    size = (sx, sy, sz)
                    for hl in p.get('holes') or []:
                        if hl.get('cbore'):
                            s = s - cbore(hl['x'], hl['y'], sz / 2, hl['d'], hl['cbore'][0], hl['cbore'][1], sz)
                        else:
                            s = s - hole_z(hl['x'], hl['y'], hl['d'] / 2, sz + 2, sz / 2 + 1)
                    for sl in p.get('slots') or []:
                        s = s - slot_z(sl['x'], sl['y'], sl['w'], sl['l'], sl.get('along', 'x'), sz + 2)
                o, ax = _frame(p, frame)
                solids.append(ctx.place(s, o, ax[0], ax[2], name, size))
            ctx.add_made(name, _material(p), _size_text(p), p.get('note', ''))
        label = f"{prefix}-{item['id']}"
        asm = Compound(children=solids, label=label)
        bb = asm.bounding_box()
        out.append({'id': item['id'], 'label': label, 'compound': asm, 'choice': {}, 'az': -60,
                    'summary': {'parts': [s.label for s in solids], 'bbox': [[round(v, 1) for v in bb.min.__iter__()], [round(v, 1) for v in bb.max.__iter__()]]}})
    return out, {'obbs': list(ctx.obbs), 'sceneExtra': []}


SCENE_PARTS = r'.'
MARKET_PARTS = r'(?!)'      # 清單裡都是非標準件
MADE_ALIAS = []

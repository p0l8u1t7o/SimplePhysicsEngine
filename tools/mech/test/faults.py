# 製造包檢查的反向測試：故意放錯，每一種都要抓到（由 mech.test.mjs 呼叫；結果印成 JSON）
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build123d import Box, Pos   # noqa: E402
from mechlib import sheet as sh               # noqa: E402
from mechlib.drawcheck import check           # noqa: E402
from mechlib.features import extract, broken_holes   # noqa: E402
from mechlib.geom import hole_z, hole_x, hole_y, slot_z, cbore   # noqa: E402
from mechlib.package import size_issue        # noqa: E402

part = {'no': 'T-P01', 'name': 'plate', 'material': 'A6061-T6', 'finish': '黑色陽極', 'process': 'CNC', 'qty': 1, 'note': 'M6 ×4 鎖附', 'section': False}
info = {'title': '測試', 'version': 'test'}
solid = Box(120, 80, 12) + Pos(-50, 0, 16) * Box(20, 80, 20)
solid = solid - cbore(30, 25, 6, 6.6, 11, 6.5, 12) - cbore(30, -25, 6, 6.6, 11, 6.5, 12) - slot_z(0, 0, 6.6, 20, 'x', 14) - hole_x(0, 18, 2.5, 22, -39) - Pos(45, 0, 0) * Box(12, 20, 14)
feat = extract(solid)
out = {'features': {k: len(feat[k]) for k in ('holes', 'slots', 'cutouts', 'steps')}}


def run(fault=None):
    s, _ = sh.layout(solid, part, info)
    if fault:
        fault(s)
    return sorted({e['kind'] for e in check(s, *sh.expected(extract(solid), [tuple(v) for v in s.meta['frame']]))})


def tag(s, layer):
    return next(t for t in s.texts if t['layer'] == layer)


def drop_dim(s):                              # 整條尺寸拿掉
    g = s.dims.pop(0)['group']
    s.lines = [x for x in s.lines if x['group'] != g]
    s.texts = [x for x in s.texts if x['group'] != g]


def drop_number(s):                           # 只剩尺寸線，沒有數字
    s.texts.remove(tag(s, 'dimtext'))


def upside_down(s):                           # 直向文字倒置
    t = next(t for t in s.texts if t['rot'] == 90)
    t['rot'] = 270


def on_outline(s):
    x0, y0, _, _ = s.meta['views']['前視']
    s.text(x0 - 3, y0 + 9, '註記文字', 3)


def wrong(s):
    t = tag(s, 'dimtext')
    t['s'] = '999'


def two_texts(s):
    t = tag(s, 'viewname')
    s.text(t['x'] + 1, t['y'] + .5, '重疊', 3)


out['clean'] = run()
out['faults'] = {'text-overlap': run(two_texts), 'text-on-line': run(on_outline), 'text-direction': run(upside_down), 'missing-dim': run(drop_dim), 'missing-number': run(drop_number),
                 'missing-row': run(lambda s: s.rows.pop()), 'missing-tag': run(lambda s: s.texts.remove(tag(s, 'tag'))), 'wrong-dim': run(wrong), 'out-of-frame': run(lambda s: s.text(5, 100, '框外', 3)), 'text-small': run(lambda s: s.text(20, 20, '小字', 1.8))}
bad = Box(60, 60, 10) - slot_z(-10, 0, 6.6, 20, 'y', 12) - hole_z(-3, 0, 4, 12, 6) - hole_z(28, 20, 3, 12, 6)
out['broken'] = [[a, b, round(g, 2)] for a, b, g in broken_holes(extract(bad))]
edge = Box(120, 80, 10) - hole_z(59.5, 0, 4.5, 12, 6)           # 孔心幾乎在板邊：剩下不到大半圈
out['brokenEdge'] = [[a, b] for a, b, _ in broken_holes(extract(edge))]
out['brokenClean'] = broken_holes(feat)
out['size'] = [size_issue('10 × 100 × 140', (100, 130, 10), False), size_issue('10 × 100 × 130', (100, 130, 10), False), size_issue('長 283', (20, 20, 277.1), True), size_issue('16 × 40 × 22／40 × 16 × 12', (12, 16, 40), False), size_issue('L 40 × 40 × 5，長 120', (120, 40, 40), False), size_issue('L 40 × 40 × 5，長 120', (120, 40, 42.5), False)]
out['through'] = extract(Box(40, 4, 40) + Pos(0, -18, -18) * Box(40, 40, 4) - hole_z(0, -20, 2.75, 10, -14))['holes'][0].get('through')
ears = Pos(0, -25, 0) * Box(30, 8, 80) + Pos(0, 25, 0) * Box(30, 8, 80) + Pos(-13, 0, 0) * Box(4, 58, 80)      # ㄇ形件：兩片耳片同位置的長孔
for y in (-25, 25):
    ears = ears - Pos(4, y, 0) * Box(6, 10, 30) - Pos(4, y, 15) * hole_y(0, 0, 3, 10, 5) - Pos(4, y, -15) * hole_y(0, 0, 3, 10, 5)
twin = extract(ears)
out['twinSlot'] = [len(twin['slots']), broken_holes(twin)]
step = Box(100, 60, 8) + Pos(-40, 0, 11.5) * Box(20, 60, 15) - Pos(30, 0, 0) * Box(41, 30, 10)        # 小階面旁邊有別的尺寸的延伸線：數字不能壓在線上
s, _ = sh.layout(step, part, info)
out['shortStep'] = sorted({e['kind'] for e in check(s, *sh.expected(extract(step), [tuple(v) for v in s.meta['frame']]))})
print(json.dumps(out, ensure_ascii=False))

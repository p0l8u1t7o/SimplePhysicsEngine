# 機構概念設計包的產生器（build123d）：讀 fixtures-data.json，依樣板產生每組的 STEP、全部一個 STEP、加工件尺寸表、設計說明與預覽圖。
# 一般由 node tools/mech/mech.mjs <站> 呼叫（它先從站的場景參數產生 fixtures-data.json）；也可以單獨跑：
#   python tools/mech/gen.py <fixtures-data.json> <輸出資料夾> [--quick（不出預覽圖）] [--only id,id] [--debug]
# 只做到概念設計：外形、鎖孔、調整機構與周邊間隙；不做工程圖、公差與強度。
import csv, json, re, sys, math
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build123d import Compound, export_step   # noqa: E402
from mechlib.geom import Ctx                   # noqa: E402
from mechlib import camera_rig, parts          # noqa: E402

TEMPLATES = {'camera-rig': camera_rig, 'parts': parts}


def world(a):
    """CAD 座標 → 世界座標（three.js）"""
    return [round(a[0], 2), round(a[2], 2), round(-a[1], 2)]


def assembly_clashes(results, tol=1.0):
    """不同組的零件之間的實體干涉（體積 > tol mm3）：每組各自檢查周邊設備時看不到鄰組，發包前要一起比"""
    flat = [[(p.label, p, p.bounding_box()) for p in r['compound'].children] for r in results]
    hits = []
    for i in range(len(flat)):
        for j in range(i + 1, len(flat)):
            for na, a, ba in flat[i]:
                for nb, b, bb in flat[j]:
                    if any(getattr(ba.min, k) >= getattr(bb.max, k) or getattr(bb.min, k) >= getattr(ba.max, k) for k in 'XYZ'):
                        continue
                    r = a & b
                    vol = sum(s.volume for s in (r if isinstance(r, list) else r.solids())) if r else 0
                    if vol > tol:
                        q = Compound(children=list(r)) if isinstance(r, list) else r
                        size = q.bounding_box().size
                        hits.append({'a': na, 'b': nb, 'volume': round(vol), 'size': [round(size.X, 1), round(size.Y, 1), round(size.Z, 1)]})
    return hits


def main(argv):
    args = [a for a in argv if not a.startswith('--')]
    if len(args) < 2:
        print('用法：python tools/mech/gen.py <fixtures-data.json> <輸出資料夾> [--quick] [--only id,id] [--debug]', file=sys.stderr)
        return 2
    data = json.loads(Path(args[0]).read_text(encoding='utf-8'))
    out = Path(args[1])
    out.mkdir(parents=True, exist_ok=True)
    quick, debug = '--quick' in argv, '--debug' in argv
    only = next((argv[i + 1].split(',') for i, a in enumerate(argv) if a == '--only' and i + 1 < len(argv)), None)
    prefix = data.get('prefix', 'MECH')

    ctx = Ctx()
    results, all_obbs, scene = [], [], []
    for name, mod in TEMPLATES.items():
        items = [a for a in data['assemblies'] if a['template'] == name and (not only or a['id'] in only)]
        if not items:
            continue
        res, shared = mod.build(ctx, data, items, log=lambda *a: print(*a, file=sys.stderr), debug=debug)
        results += res
        all_obbs += shared['obbs']
        pat = re.compile(mod.SCENE_PARTS)
        scene += [o for o in shared['obbs'] if pat.search(o['name'])] + shared['sceneExtra']
    unknown = sorted({a['template'] for a in data['assemblies']} - set(TEMPLATES))
    if unknown:
        print(f'不認得的樣板：{", ".join(unknown)}（可用：{", ".join(TEMPLATES)}）', file=sys.stderr)
        return 2

    files = []
    for r in results:
        f = out / f"{r['label']}.step"
        export_step(r['compound'], str(f))
        files.append(f.name)
    all_name = data.get('allName', 'mech')
    if not only:
        f = out / f'{prefix}-all-{all_name}.step'
        export_step(Compound(children=[r['compound'] for r in results], label=f'{prefix}-{all_name}'), str(f))
        files.append(f.name)

    # 加工件尺寸表（同名只留第一筆）
    seen, rows = set(), []
    for m in ctx.made:
        if m[0] in seen:
            continue
        seen.add(m[0])
        rows.append({'name': m[0], 'material': m[1], 'size': m[2], 'note': m[3]})
    summary = {r['id']: r['summary'] for r in results}
    choice = {r['id']: r['choice'] for r in results if r['choice']}
    (out / 'made-parts.json').write_text(json.dumps({'made': rows, 'summary': summary, 'choice': choice}, ensure_ascii=False, indent=1), encoding='utf-8')
    with open(out / 'parts.csv', 'w', encoding='utf-8-sig', newline='') as fh:     # Excel 直接開（BOM）
        w = csv.writer(fh)
        w.writerow(['名稱', '材質', '尺寸（mm）', '說明'])
        for r in rows:
            w.writerow([r['name'], r['material'], r['size'], r['note']])
    (out / 'obbs.json').write_text(json.dumps(all_obbs), encoding='utf-8')

    # 每個零件的外框與體積：和別次產生的 STEP 比對（compare.py）、寫進站的 review
    shapes = []
    for r in results:
        for p in r['compound'].children:
            bb = p.bounding_box()
            shapes.append({'assembly': r['label'], 'label': p.label, 'bbox': [[round(v, 2) for v in bb.min], [round(v, 2) for v in bb.max]], 'volume': round(p.volume, 1)})
    (out / 'shapes.json').write_text(json.dumps(shapes, ensure_ascii=False, indent=1), encoding='utf-8')

    # 給場景畫支架的方塊（世界座標；半邊長各縮 1 mm 避免接觸面共面）
    boxes = [{'name': o['name'], 'c': world(o['c']), 'ax': [world(x) for x in o['ax']], 'h': [round(max(x - 1, .5), 2) for x in o['h']]} for o in scene]
    (out / 'scene-boxes.json').write_text(json.dumps(boxes, ensure_ascii=False), encoding='utf-8')
    sf = data.get('sceneFile')
    if sf and not only:      # 站的場景模組（mech.mjs 有變才複製到站裡）：Python 的數字格式，和之前站內腳本產生的檔案逐字相同
        NL = chr(10)
        head = ''.join('// ' + ln + NL for ln in sf.get('header', '機構零件外形（tools/mech 產生，不要手改）').split(NL))
        body = (',' + NL).join('  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in boxes)
        (out / 'scene.js').write_text(head + f"export const {sf.get('export', 'FIXTURES')} = [" + NL + body + NL + '];' + NL, encoding='utf-8', newline=NL)

    clashes = assembly_clashes(results)
    for c in clashes:
        print(f"組與組干涉：{c['a']} ↔ {c['b']}，{c['size'][0]} × {c['size'][1]} × {c['size'][2]} mm", file=sys.stderr)
    write_notes(out, data, results, rows, files, clashes)
    if not quick:
        try:
            from mechlib.preview import preview
            for r in results:
                preview(r['compound'], out / f"{r['label']}.png", f"{r['id']} {data.get('assemblyTitle', '固定機構')}（概念）", r['az'])
        except ImportError:
            print('沒有 matplotlib：略過預覽圖', file=sys.stderr)
    print(json.dumps({'ok': True, 'files': files, 'made': len(rows), 'choice': choice, 'clashes': clashes}, ensure_ascii=False))
    return 0


def write_notes(out, data, results, rows, files, clashes=()):
    """設計說明（Markdown）：範圍、座標、每組摘要、加工件尺寸表、限制"""
    L = [f"# {data.get('title', '機構概念設計')}", '',
         '**概念設計，不是工程圖**：外形、鎖孔、調整機構與周邊間隙，沒有公差、表面處理細節與強度計算；發包前要由機構設計出正式圖。', '',
         f"- 產生方式：`node tools/mech/mech.mjs {data.get('site', '<站>')}`（場景參數 → fixtures-data.json → build123d），場景與 CAD 用同一份參數。",
         '- 座標（mm）：CAD X = 場景 x、CAD Y = −場景 z、CAD Z = 場景 y（向上）' + (f"；台面高 {data['table']} mm" if data.get('table') else '') + '。',
         f"- 檔案：{'、'.join(files)}、parts.csv（加工件尺寸表）、made-parts.json、shapes.json（每個零件的外框與體積）。", '']
    if data.get('notes'):
        L += ['## 設計條件', ''] + [f'- {n}' for n in data['notes']] + ['']
    L += ['## 各組', '']
    for r in results:
        s, c = r['summary'], r['choice']
        L.append(f"### {r['id']}")
        L.append(f"- 零件 {len(s['parts'])} 件；外框 X {s['bbox'][0][0]}～{s['bbox'][1][0]}、Y {s['bbox'][0][1]}～{s['bbox'][1][1]}、Z {s['bbox'][0][2]}～{s['bbox'][1][2]} mm")
        if c:
            pd = [0.0 if abs(v) < 1e-9 else v for v in (c.get('postDirWorld') or [])]
            inner = f"{c['internal']} mm（{c['internalWith']}）" if c.get('internal') is not None else '—（不同群組的零件都離 30 mm 以上）'
            L.append(f"- 主立柱方向 {c.get('dang')}°（世界方向 {pd}）；周邊最小靜態間隙 {c.get('final')} mm（{c.get('finalWith')}）；內部最小間隙 {inner}；線材讓位到底座 {c.get('cableToBase')} mm")
            if c.get('notch'):
                L.append(f"- 安裝板在 {'、'.join(c['notch']['with'])} 處開缺口，間隙 {c['notch']['gap']} mm")
        L.append('')
    if clashes:
        L += ['## 組與組的干涉（要先解決才能發包）', ''] + [f"- {c['a']} ↔ {c['b']}：重疊 {c['size'][0]} × {c['size'][1]} × {c['size'][2]} mm" for c in clashes] + ['']
    L += ['## 加工件尺寸表', '', '| 名稱 | 材質 | 尺寸（mm） | 說明 |', '|---|---|---|---|']
    L += [f"| {r['name']} | {r['material']} | {r['size']} | {r['note']} |" for r in rows]
    L += ['', '## 限制', '',
          '- 市購品（相機、鏡頭、光源、手臂等）是外形示意，不是原廠 CAD；孔位依外形圖判讀，到貨以實品確認。',
          '- 間隙用外形框（OBB）判斷，曲面與倒角是保守估計；動態干涉（手臂動作）由站的檢查負責。', '']
    (out / 'design-notes.md').write_text('\n'.join(L), encoding='utf-8')


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

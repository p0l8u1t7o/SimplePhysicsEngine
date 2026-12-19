# 比對兩次產生的 STEP 外形：同名檔案裡同名零件的外框（容許 tol mm）與體積（容許相對 rtol），有差異時結束碼 1。
#   python tools/mech/compare.py <基準資料夾> <新資料夾> [--tol 0.05] [--rtol 1e-4]
# 用途：產生器改版後確認外形沒變（例如從站內腳本提升到 tools/mech 時，用站內腳本的 STEP 當基準）。
import json, sys
from pathlib import Path
from build123d import import_step


def parts_of(f):
    """STEP → {零件名稱: (外框, 體積)}；名稱重複時加序號"""
    shp = import_step(str(f))
    out = {}
    stack = [shp]
    leaves = []
    while stack:
        s = stack.pop(0)
        kids = list(getattr(s, 'children', []) or [])
        if kids:
            stack = kids + stack
        else:
            leaves.append(s)
    for s in leaves:
        name, k = s.label or '?', 1
        while name in out:
            k += 1
            name = f'{s.label}#{k}'
        bb = s.bounding_box()
        out[name] = ([list(bb.min), list(bb.max)], s.volume)
    return out


def main(argv):
    args = [a for a in argv if not a.startswith('--')]
    tol = float(next((argv[i + 1] for i, a in enumerate(argv) if a == '--tol'), .05))
    rtol = float(next((argv[i + 1] for i, a in enumerate(argv) if a == '--rtol'), 1e-4))
    ref, new = Path(args[0]), Path(args[1])
    report, bad = [], 0
    for f in sorted(ref.glob('*.step')):
        g = new / f.name
        if not g.exists():
            report.append({'file': f.name, 'ok': False, 'error': '新資料夾沒有這個檔案'})
            bad += 1
            continue
        A, B = parts_of(f), parts_of(g)
        diffs = []
        for n in sorted(set(A) | set(B)):
            if n not in A or n not in B:
                diffs.append({'part': n, 'error': '只在基準' if n in A else '只在新的'})
                continue
            (ba, va), (bb, vb) = A[n], B[n]
            d = max(abs(ba[i][j] - bb[i][j]) for i in range(2) for j in range(3))
            dv = abs(va - vb) / max(abs(va), 1e-9)
            if d > tol or dv > rtol:
                diffs.append({'part': n, 'bbox': round(d, 4), 'volume': round(dv, 6)})
        report.append({'file': f.name, 'parts': len(A), 'ok': not diffs, 'diffs': diffs[:20]})
        bad += bool(diffs)
    print(json.dumps({'ok': bad == 0, 'tol': tol, 'rtol': rtol, 'files': report}, ensure_ascii=False, indent=1))
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

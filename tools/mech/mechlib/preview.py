# 預覽圖（matplotlib 3D 多邊形，選用）：每組一張，兩個視角
import logging
import matplotlib
matplotlib.use('Agg')
logging.getLogger('matplotlib.font_manager').setLevel(logging.ERROR)   # 字型清單裡沒裝的不要逐一警告
import matplotlib.pyplot as plt                                   # noqa: E402
from mpl_toolkits.mplot3d.art3d import Poly3DCollection            # noqa: E402

plt.rcParams['font.family'] = ['Microsoft JhengHei', 'Noto Sans CJK TC', 'sans-serif']


def COL(lab):
    if 'glass' in lab or 'mirror' in lab:
        return '#8fd3ff'
    if ('camera' in lab or 'lens' in lab) and 'ring' not in lab:
        return '#3a3a3a'
    if 'light' in lab:
        return '#f2c230'
    if 'window' in lab:
        return '#6f7a85'
    if any(k in lab for k in ('slide', 'push', 'slider', 'cap')):
        return '#d9822b'
    if 'post' in lab or 'bracket' in lab and 'coaxial' not in lab and 'tilt' not in lab:
        return '#9aa4ad'
    return '#5b8bd9'


def preview(asm, path, title, az):
    fig = plt.figure(figsize=(11, 5.6), dpi=150)
    for k, (azim, sub) in enumerate([(az - 50, '主立柱側'), (az + 140, '反向')]):
        ax = fig.add_subplot(1, 2, k + 1, projection='3d')
        lo, hi = [1e9] * 3, [-1e9] * 3
        for p in asm.children:
            vs, tris = p.tessellate(0.3, 0.25)
            P = [[v.X, v.Y, v.Z] for v in vs]
            polys = [[P[i] for i in t] for t in tris]
            ax.add_collection3d(Poly3DCollection(polys, facecolors=COL(p.label), edgecolors=COL(p.label), linewidths=0, alpha=.95 if 'glass' not in p.label else .35, shade=True, lightsource=matplotlib.colors.LightSource(315, 45)))
            for j in range(3):
                lo[j] = min(lo[j], min(q[j] for q in P))
                hi[j] = max(hi[j], max(q[j] for q in P))
        c = [(a + b) / 2 for a, b in zip(lo, hi)]
        s = max(b - a for a, b in zip(lo, hi)) / 2
        ax.set_xlim(c[0] - s, c[0] + s)
        ax.set_ylim(c[1] - s, c[1] + s)
        ax.set_zlim(c[2] - s, c[2] + s)
        ax.set_box_aspect((1, 1, 1))
        ax.view_init(elev=18, azim=azim)
        ax.set_xlabel('X')
        ax.set_ylabel('Y')
        ax.set_zlabel('Z (mm)')
        ax.set_title(sub, fontsize=10)
    fig.suptitle(title + '　藍：加工件　灰：鋁擠型與角座　橘：XYZ 調整件　黃：光源　黑：相機／鏡頭')
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)

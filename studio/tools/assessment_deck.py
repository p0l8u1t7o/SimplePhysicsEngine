"""評估簡報產生器（studio/lib/deck.mjs 呼叫，core/SITE-RULES.md「評估簡報與成本表」）。

    python -I studio/tools/assessment_deck.py <樣板資料夾> <資料.json> <輸出.pptx>

樣板資料夾是公司的 zq-work-deck（assets/template.pptx＋scripts/zqdeck.py，只留本機、不進版控）。
資料由 deck.mjs 從資料庫整理好（提案、可行性分析、成本表、AOI 方案、3D 截圖、步驟特寫），文字已遮掉用戶名稱。
「步驟流程總覽」與「步驟特寫」兩種頁在 step_pages.py。
版面照 zqdeck 的規範：正文每頁一個主張，一頁至多 5 個要點，細節（BOM 明細、假設值）放附錄。
"""
import json
import re
import sys
from pathlib import Path


def chunks(items, n):
    # 平均分頁：每頁不超過 n，頁數最少，各頁數量接近（避免最後一頁只剩一兩點）
    if not items:
        return [[]]
    pages = -(-len(items) // n)
    size = -(-len(items) // pages)
    return [items[i:i + size] for i in range(0, len(items), size)]


def clip(s, n):
    s = "" if s is None else str(s)
    return s if len(s) <= n else s[: n - 1] + "…"


def brief(text, width, lines):
    """放不進 lines 行（每行 width em）時收在最後一個放得下的句子（。；：），不留半句話；找不到句界才截短加「…」。"""
    from step_pages import fit

    full = fit(text, width, 99)
    cut = fit(full, width, lines)
    if cut == full:
        return full
    for i in range(len(cut) - 1, len(cut) // 3, -1):  # 句界太靠前會丟掉太多內容，改用「…」
        head = full[:i]
        if full[i] in "。；：" and head.count("（") == head.count("）"):
            return head
    return cut


def flow_tables(deck, title, headers, rows, weights, size=11, lines=2, sub=None, src=None, notes=None, max_rows=12):
    """資料表：每格依欄寬換行（最多 lines 行），依實際行數分頁並設列高，不用固定字數截斷。回傳頁數。"""
    from pptx.util import Inches
    from step_pages import wrap

    room = [(w / sum(weights) * 11.65 - 0.22) / (size / 72) for w in weights]  # 11.65：zqdeck 的內容寬（吋）
    rows = [[brief(c, room[k], lines) for k, c in enumerate(r)] for r in rows]
    line_h, top, limit = size * 1.34 / 72, 1.50, 5.0  # 微軟正黑體的行高約 1.34 em；limit：到資料來源那行以上
    need = [max(0.34, max(len(wrap(c, room[k])) for k, c in enumerate(r)) * line_h + 0.13) for r in rows]
    head = max(0.36, line_h + 0.16)
    n = max(1, -(-len(rows) // max_rows))
    while n < len(rows):
        size_n = -(-len(rows) // n)
        if all(sum(need[i:i + size_n]) + head <= limit for i in range(0, len(rows), size_n)):
            break
        n += 1
    size_n = max(1, -(-len(rows) // n))
    starts = range(0, len(rows), size_n) if rows else [0]
    for i, a in enumerate(starts):
        part, hs = rows[a:a + size_n], need[a:a + size_n]
        s = deck.table(title + (f"（{i + 1}／{len(starts)}）" if len(starts) > 1 else ""), headers, part, col_widths=weights, size=size, sub=sub, notes=notes if i == 0 else None)
        grow = min(1.45, max(1.0, 4.6 / (sum(hs) + head)))  # 列少時放鬆一點
        frame = next(x for x in s.shapes if x.has_table)
        for row, h in zip(frame.table.rows, [head * grow, *(h * grow for h in hs)]):
            row.height = Inches(h)
        total = (sum(hs) + head) * grow
        frame.top, frame.height = Inches(top + max(0.0, (5.25 - total) / 2 - 0.30)), Inches(total)
        if src:
            deck.source(s, src)
    return len(starts)


def money(v):
    return "—" if v is None else f"{round(v):,}"


def wan(v):
    """萬元，KPI 用（大數字放不下）"""
    return f"{v / 10000:,.0f}" if v >= 100000 else f"{v / 10000:,.1f}"


def proposal_table(deck, title, t, per_page=8, notes=None):
    """提案裡的表格（站位配置、設備選型）：欄寬依內容分配，每格最多 2 行（放不下才截短）。"""
    from step_pages import em, fit

    size, total = 11, 11.65  # 11.65：zqdeck 的內容寬（吋）
    w = [min(34, max(5, em(h) + 1, *(em(r[i]) for r in t["rows"]))) for i, h in enumerate(t["headers"])]
    room = [(x / sum(w) * total - 0.2) / (size / 72) for x in w]
    parts = chunks(t["rows"], per_page)
    for i, part in enumerate(parts):
        rows = [[fit(c, room[k], 2) for k, c in enumerate(r)] for r in part]
        deck.table(title + (f"（{i + 1}／{len(parts)}）" if len(parts) > 1 else ""), t["headers"], rows, col_widths=w, size=size, notes=notes if i == 0 else None)


def face_page(deck, fp, colors):
    """每面一頁：左＝本體圖＋砂孔／刮傷特寫，中＝模擬成像＋相機鏡頭光源，右＝拍攝方式。"""
    import zqdeck as z
    from pptx.util import Inches, Pt

    s = deck.blank(fp["title"], fp.get("sub"))
    im, cap = fp["images"], fp.get("captions") or {}

    def caption(x, y, w, h, text, size=10, color=z.TEXT_MUTE, bold=False):
        tb = deck._box(s, x, y, w, h)
        p = tb.text_frame.paragraphs[0]
        z._no_bullet(p)
        r = p.add_run()
        r.text = text
        z._style(r, size, bold, color)
        return tb

    # 左：本體圖（正方形）＋兩張特寫
    s.shapes.add_picture(im["body"], Inches(z.M_L), Inches(1.45), Inches(3.0), Inches(3.0))
    caption(z.M_L, 4.48, 3.0, 0.3, cap.get("body", ""))
    for i, k in enumerate(("hole", "scratch")):
        x = z.M_L + i * 1.55
        s.shapes.add_picture(im[k], Inches(x), Inches(4.95), Inches(1.42), Inches(1.42))
        caption(x, 6.40, 1.48, 0.36, cap.get(k, ""), size=9)
    # 中：模擬成像（4:3）＋設備
    mx, mw = 3.95, 4.3
    s.shapes.add_picture(im["sim"], Inches(mx), Inches(1.45), Inches(mw), Inches(mw * 0.75))
    caption(mx, 1.45 + mw * 0.75 + 0.03, mw, 0.42, cap.get("sim", ""), size=9)
    box = deck._rect(s, mx, 5.18, mw, 1.57, fill=z.NAVY_TINT)
    tf = box.text_frame
    tf.margin_left = tf.margin_right = Inches(0.12)
    tf.margin_top = tf.margin_bottom = Inches(0.06)
    tf.vertical_anchor = z.MSO_ANCHOR.MIDDLE
    first = True
    for k, v in fp.get("equip", []):
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        z._no_bullet(p)
        p.alignment = z.PP_ALIGN.LEFT
        p.space_after = Pt(2)
        r = p.add_run()
        r.text = f"{k}　"
        z._style(r, 10.5, True, z.NAVY)
        r2 = p.add_run()
        r2.text = v
        z._style(r2, 10.5, False, z.TEXT)
    z._fit(tf)
    # 右：拍攝動畫（GIF，有的話；PowerPoint 放映與編輯畫面都會播放）＋拍攝方式
    rx = mx + mw + 0.3
    rw = z.M_R - rx
    y = 1.45
    if im.get("clip"):
        from PIL import Image

        with Image.open(im["clip"]) as g:
            gw, gh = g.size
        cw = rw
        ch = cw * gh / gw
        s.shapes.add_picture(im["clip"], Inches(rx), Inches(y), Inches(cw), Inches(ch))
        caption(rx, y + ch + 0.03, rw, 0.24, cap.get("clip", ""), size=9)
        y += ch + 0.36
    caption(rx, y, rw, 0.34, "如何拍攝", size=14 if im.get("clip") else 15, color=z.NAVY, bold=True)
    deck._rect(s, rx, y + 0.38, 0.9, 0.05, fill=colors.get(fp.get("verdict"), z.NAVY), shape=z.MSO_SHAPE.RECTANGLE)
    tb = deck._box(s, rx, y + 0.55, rw, z.BODY_BOT - y - 0.55)
    deck._write(tb.text_frame, fp.get("how", []), size=11 if im.get("clip") else 13, spacing=5 if im.get("clip") else 8, line=1.15 if im.get("clip") else 1.25)
    return s


def tech_pages(deck, t, src, colors):
    """技術評估（B7）：有內容的才出頁"""
    cyc = t.get("cycle") or {}
    phys = t.get("physics") or []
    ev = t.get("evidence") or []
    if not (t.get("items") or cyc.get("steps") or cyc.get("notes") or phys or ev or t.get("optics")):
        return
    deck.section("技術評估", "子系統、節拍分項、物理與工程計算依據、模擬與實機的界線", number="02")
    if t.get("items"):
        s = deck.bullets("技術評估：各子系統的做法與依據", t["items"][:7], notes="\n".join(t["items"][7:]) or None)
        deck.source(s, src)
    if t.get("optics"):
        deck.bullets("光學方案的平台檢查", t["optics"][:5])
    if cyc.get("steps"):
        total, target = cyc.get("total"), cyc.get("target")
        claim = f"節拍分項合計 {total} s" + (f"，目標 {target} s（{'達成' if total is not None and total <= target else '超過'}）" if target is not None and total is not None else "")
        rows = [[name, f"{sec:.2f}"] for name, sec in cyc["steps"]]
        rows.append(["合計", f"{total:.2f}" if total is not None else "—"])
        sub = "；".join(x for x in [cyc.get("schedule") is not None and f"3D 排程每件 {cyc['schedule']} s", cyc.get("bottleneck") and f"瓶頸 {cyc['bottleneck']}"] if x) or None
        flow_tables(deck, claim, ["步驟", "秒"], rows, [6, 1], sub=sub, src="資料來源：3D工作室的節拍計算（型錄速度、S 曲線與假設的動作時間）")
    elif cyc.get("notes"):
        deck.bullets("節拍核算", cyc["notes"][:7])
    if phys:
        used = [x for x in phys if x["use"]]
        rows = [[x["item"], "用" if x["use"] else "不用", x["result"] if x["use"] and x.get("result") else x["reason"]] for x in phys]
        flow_tables(deck, f"物理適用性：七項中用 {len(used)} 項" + (f"（{'、'.join(x['item'] for x in used)}）" if used else ""), ["項目", "用否", "原因／模擬結果"], rows, [1.5, 0.8, 9], lines=3, src=src)
    if ev:
        mark = {True: "通過", False: "不通過", None: "—"}
        rows = [[e["topic"], e["tool"], e["summary"], mark[e.get("ok")]] for e in ev[:20]]
        flow_tables(deck, "工程計算依據", ["主題", "計算", "結論", "判定"], rows, [2.6, 1.3, 7, 0.9], lines=3, src="資料來源：3D工作室的工程計算（同一份輸入結果相同，完整輸出留在專案資料裡）")
    if t.get("limits"):
        deck.bullets("模擬與實機的界線", [clip(x, 110) for x in t["limits"][:7]], size=14)


def main(kit, data_file, out_file):
    # python -I 不會把本檔的資料夾放進 sys.path，自己加（step_pages.py）
    sys.path[:0] = [str(Path(kit) / "scripts"), str(Path(__file__).resolve().parent)]
    from zqdeck import Deck, RISK, WARN, OK  # noqa: E402
    from step_pages import step_pages  # noqa: E402

    d = json.loads(Path(data_file).read_text(encoding="utf-8"))
    title, date, cost = d["title"], d["date"], d.get("cost")
    # 有沒有單價的行：總計只是已知項的小計，標明待詢價行數（B7）
    unpriced = int(((cost or {}).get("flags") or {}).get("noPrice") or 0)
    total_label = "已知項小計" if unpriced else "總計"
    unpriced_note = f"另有 {unpriced} 行待詢價，未計入" if unpriced else ""
    src_cost = f"資料來源：3D工作室元件庫的成本表{('「' + cost['name'] + '」') if cost and cost.get('name') else ''}（{cost['updated'] if cost else date}）；估價行以正式報價為準"
    src_feas = "資料來源：" + "、".join(d.get("versions") or ["3D工作室的評估資料"])
    deck = Deck()

    # 封面
    verdict = d.get("verdict") or "評估中"
    sub = f"結論：{verdict}" + (f"｜{total_label}（未稅）NT$ {money(cost['total'])}" + (f"（{unpriced_note}）" if unpriced else "") if cost else "")
    deck.cover(f"{title} 可行性評估", sub, f"3D工作室自動產生 ｜ {date.replace('-', '/')}")

    # 結論與關鍵數字
    # 卡片的數值字很大（34 pt），「有條件可行」放不下：數值寫「有條件」，完整結論在標題與標籤
    metrics = [({"有條件可行": "有條件"}.get(verdict, verdict), f"評估結論（{verdict}）" if verdict == "有條件可行" else "評估結論")]
    if cost:
        metrics.append((wan(cost["total"]), f"{total_label}（萬元，未稅）", unpriced_note or f"範圍 {wan(cost['low'])}～{wan(cost['high'])} 萬"))
    cyc = d.get("cycle") or {}
    if cyc.get("estimate") is not None:
        metrics.append((f"{cyc['estimate']} s", "估算節拍", f"目標 {cyc['target']} s" if cyc.get("target") is not None else None))
    if d.get("risks"):
        high = sum(1 for r in d["risks"] if "高" in (r.get("level") or ""))
        metrics.append((str(len(d["risks"])), "主要風險", f"其中高風險 {high} 項" if high else None))
    body = [brief(d.get("summary"), 57, 2)] if d.get("summary") else []
    body += [(brief(c, 64, 2), 1) for c in d.get("conditions", [])[:3]]
    s = deck.kpi(f"評估結論：{verdict}", [tuple(x for x in m if x is not None) for m in metrics], body=body or None,
                 notes=d.get("summary") or None)
    deck.source(s, src_feas)

    # 01 需求與配置
    deck.section("需求與配置", "製程、站位、設備選型與 3D 配置", number="01")
    if d.get("requirement"):
        deck.bullets("需求摘要與量化指標", d["requirement"][:5])
    if d.get("metrics"):
        flow_tables(deck, "量化指標的目標與估算", ["指標", "目標", "估算"], [[m["name"], m["target"], m["estimate"]] for m in d["metrics"]], [3, 3, 6], size=12, max_rows=8)
    steps = d.get("steps") or {}
    if steps.get("steps") and d.get("layoutTable"):  # 製程由後面的步驟流程說明，這一頁只留站位
        proposal_table(deck, "站位配置", d["layoutTable"])
    elif steps.get("steps") and d.get("layout"):
        deck.bullets("站位配置", d["layout"][:5])
    elif d.get("process") or d.get("layout"):
        deck.two_column("製程流程與站位配置", "製程流程", d.get("process", [])[:5] or ["（提案未列）"],
                        "站位配置", d.get("layout", [])[:5] or ["（提案未列）"])
    # 步驟流程總覽與步驟特寫（站的 deck-steps.json＋docs/steps/）
    step_pages(deck, steps)
    if d.get("equipmentTable"):
        proposal_table(deck, "主要設備選型", d["equipmentTable"], notes="\n".join(d["equipmentTable"].get("rest") or []) or None)
    elif d.get("equipment"):
        deck.bullets("主要設備選型", d["equipment"][:5],
                     notes="\n".join(d["equipment"][5:]) or None)
    for shot in d.get("shots", []):
        deck.picture(f"3D 配置：{shot['caption']}", shot["path"], caption="3D 動畫截圖（示意，尺寸與外觀以正式設計為準）")
    # 取像對照（提案裡標題含「對照」的表格＋map- 視角的配圖）
    mp = d.get("mapping")
    if mp:
        n = len(mp["headers"])
        deck.table("取像對照：拍攝面、相機與安裝位置", mp["headers"], [r[:n] + [""] * (n - len(r)) for r in mp["rows"]], size=11)
        for fig in mp.get("figures", []):
            deck.picture(f"相機安裝位置：{fig['caption']}", fig["path"], caption="3D 截圖（示意）：標籤為相機編號、感光元件與負責的面")
    # 手臂動作與空間檢查（提案裡的條列，每頁 7 條）
    mo = d.get("motion") or []
    for i, part in enumerate(chunks(mo, 7) if mo else []):
        deck.bullets("手臂動作與空間檢查" + (f"（{i + 1}／{len(chunks(mo, 7))}）" if len(mo) > 7 else ""), part)
    # 瑕疵辨識評估（提案裡標題含「瑕疵」或「辨識」的結論條列＋表格＋站的光學模擬影像）
    df = d.get("defect")
    if df:
        if df.get("notes"):
            deck.bullets("瑕疵辨識評估：結論", df["notes"][:6])
        n = len(df["headers"])
        deck.table("瑕疵辨識評估：各面的模擬對比與判定", df["headers"], [r[:n] + [""] * (n - len(r)) for r in df["rows"]], size=11)
        for fig in df.get("figures", []):
            deck.picture(f"光學模擬影像：{fig['caption']}", fig["path"], caption="射線渲染（示意）：左為整個視野（紅框為門檻尺寸砂孔），右為原解析度特寫（框色：綠可辨識、橘需打樣、紅不足）")
    # 每面一頁（站的 docs/optics-sim/faces.json）：本體圖（檢測面高亮）、相機鏡頭光源、模擬成像與特寫、拍攝方式
    for fp in d.get("faces") or []:
        face_page(deck, fp, {"ok": OK, "warn": WARN, "fail": RISK})

    # 02 技術評估（B7）：子系統評估、節拍分項、物理適用性、工程計算依據、模擬與實機的界線
    tech = d.get("tech") or {}
    tech_pages(deck, tech, src_feas, {"ok": OK, "warn": WARN, "fail": RISK})

    # 03 可行性與風險
    if d.get("risks") or d.get("decisions") or d.get("poc"):
        deck.section("可行性與風險", "風險、對策、POC 與待拍板事項", number="03")
    risks = d.get("risks", [])
    if risks:
        flow_tables(deck, "風險與對策", ["風險", "等級", "對策"], [[r["risk"], r.get("level") or "—", r["mitigation"]] for r in risks], [4.4, 0.7, 6], size=12, src=src_feas, max_rows=7)
    decisions, poc = d.get("decisions", []), [(p["item"], p.get("why") or "") for p in d.get("poc", [])]
    if decisions or poc:
        text = [a + (f"：{b}" if b else "") for a, b in poc]
        if len(decisions) <= 5 and len(poc) <= 5 and all(len(x) <= 46 for x in [*decisions, *text]):  # 都短才左右並排
            deck.two_column("開工前要拍板與驗證的事", "需要拍板", decisions or ["（無）"], "POC 驗證項目", text or ["（無）"])
        else:
            if decisions:
                flow_tables(deck, "開工前要拍板的事", ["#", "事項"], [[str(i + 1), x] for i, x in enumerate(decisions)], [0.5, 11], size=13)
            if poc:
                flow_tables(deck, "POC 驗證項目", ["驗證什麼", "為什麼"], [[a, b or "—"] for a, b in poc], [6, 5.5], size=12, lines=3)

    # 03 成本
    if cost:
        deck.section("成本分析", "子系統小計、總計與估價等級", number="04")
        secs = sorted([x for x in cost["sections"] if x["subtotal"] > 0], key=lambda x: -x["subtotal"])      # 小計 0 的（選配數量 0）不畫
        total_sec = sum(x["subtotal"] for x in secs) or 1
        top = secs[0] if secs else None
        claim = f"成本最大宗是「{clip(re.sub(r'^[0-9.]+\s*', '', top['name']), 14)}」，約佔 {top['subtotal'] * 100 / total_sec:.0f}%" if top else "成本分布"
        bars = list(reversed(secs[:10]))      # 橫條圖由下往上畫：反過來讓最大的在最上面
        s = deck.chart(claim, [clip(x["name"], 16) for x in bars], {"小計（萬元）": [round(x["subtotal"] / 10000, 1) for x in bars]},
                       kind="hbar", number_format="#,##0.0")
        deck.source(s, src_cost)
        rows = [["設備與材料", money(cost["equipment"])], [f"工程人日（{cost['laborDays']} 人日）", money(cost["labor"])]]
        if cost.get("option"):
            rows.append(["選配", money(cost["option"])])
        if cost.get("contingencyRate") is not None:
            rows.append([f"預備費（{round(cost['contingencyRate'] * 100)}%）", money(cost["contingency"])])
        rows += [[f"{total_label}（未稅）", money(cost["total"])], ["估價範圍" + ("（已知項）" if unpriced else ""), f"{money(cost['low'])} ～ {money(cost['high'])}"]]
        if unpriced:
            rows.append(["待詢價", f"{unpriced} 行（未計入）"])
        if cost.get("taxRate") is not None:
            rows.append([f"含稅（{round(cost['taxRate'] * 100)}%）", money(cost["taxed"])])
        fl = cost.get("flags") or {}
        notes = "；".join(x for x in [fl.get("estimate") and f"{fl['estimate']} 行是估價（C 級）", fl.get("pending") and f"{fl['pending']} 行的元件待確認",
                                      fl.get("expired") and f"{fl['expired']} 行報價過期", fl.get("noPrice") and f"{fl['noPrice']} 行沒有單價"] if x) or "所有行都有單價"
        s = deck.table(f"{total_label} NT$ {money(cost['total'])}（未稅）" + (f"，{unpriced_note}" if unpriced else ""), ["項目", "金額（NT$）"], rows, col_widths=[3, 2], sub=notes)
        deck.source(s, src_cost)

    # AOI 方案（有選用的才放）
    for a in d.get("aoi", []):
        s = deck.table(f"AOI 方案：{clip(a['name'], 24)}", ["項目", "數值", "判定", "說明"],
                       [[clip(r["label"], 18), clip(r["value"], 16), {"ok": "通過", "warn": "注意", "fail": "不通過"}.get(r["status"], "—"), clip(r["note"], 30)] for r in a["rows"]],
                       col_widths=[3, 2, 1, 4])
        deck.source(s, "資料來源：3D工作室光學工作台（L1 計算＋L2 近似模擬）")

    # 附錄
    lines = d.get("lines", [])
    if lines:
        rows = [[l["line"], l["name"] + (f"（{l['code']}）" if l["code"] else ""), l["spec"], f"{l['qty']} {l['unit']}".strip(), "待詢價" if l.get("noPrice") else money(l["subtotal"]), l["grade"] or "—"] for l in lines]
        flow_tables(deck, "附錄 A：成本明細", ["行", "名稱（元件編號）", "型號／規格", "數量", "小計", "等級"], rows, [0.7, 3.7, 5.6, 0.95, 1.1, 0.6], size=10, src=src_cost)
    asm = d.get("assumptions", [])
    for i, part in enumerate(chunks(asm, 6) if asm else []):
        deck.bullets("附錄 B：假設值" + (f"（{i + 1}／{len(chunks(asm, 6))}）" if len(asm) > 6 else ""), [clip(x, 112) for x in part], size=14)

    # 檔案內容屬性：樣板帶著範本作者的姓名與員工編號，寄給客戶時看得到，換成這份簡報的
    from datetime import datetime  # noqa: E402

    core = deck.prs.core_properties
    core.title, core.author, core.last_modified_by, core.revision = f"{title} 可行性評估", "", "", 1
    core.created = core.modified = datetime.fromisoformat(date)
    deck.save(out_file)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print("用法：python -I studio/tools/assessment_deck.py <樣板資料夾> <資料.json> <輸出.pptx>")
        sys.exit(2)
    main(*sys.argv[1:])

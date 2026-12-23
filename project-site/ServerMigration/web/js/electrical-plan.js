// 第二段提案第 4 版的發布快照；保留元件、I/O、線路與待確認說明。
export const PLAN = {
  "version": 4,
  "note": "規劃草案第 4 版（2026-12-23 五項拍板見 segment2.md 第 0 節）。第一段的節拍、動作、站位都不改，所以沒有 scheduleChange。components 含櫃外設備：free: true 的裝在櫃外（有 at 座標），不排進盤面圖。座標 mm：X 沿設備長向（0 台車口、7500 機櫃口）、−Z 輸送線側、+Z NG 與電控側。 櫃外元件的 at 是外框中心、size 是世界 X／Y／Z，換算見 placement。第一段的排程指紋要保持相同，注意事項見 fingerprint。",
  "cabinet": {
    "id": "CB1",
    "center": [
      550,
      950,
      1150
    ],
    "size": [
      1000,
      1700,
      600
    ],
    "yaw": 0,
    "door": "+Z",
    "plinth": 100,
    "ref": "P-00076",
    "note": "位置與尺寸照 layout2d.json 的電控櫃（x 50～1050、z 850～1450、高 1800 含底座 100）。圍籬外，門在 z 1450，在設備寬 3.0 m（z ≤ 1500）以內；維修門 MD1（x 0、z −250～550）與 MD2（z 1500、x 2300～3100）都不受影響。兩扇門各寬 500，打開時佔到 z 1950：櫃前淨空要在設備外留（220 V 對地 127 V 約 0.91 m，480 V 約 1.07 m，條文待核對），請廠務一起規劃。 第一段的電控櫃是實心塊：第二段只移除 cabinet body、cabinet door、cabinet handle，改用 cabinetShell；保留 cabinet plinth（y 0～100），否則櫃子會懸空 100 mm。標牌與門上的急停放進一個 userData.electricalCover ＝ true 的群組，剖視時才會一起隱藏。手臂控制器櫃與櫃頂三色燈不動。",
    "panel": [
      940,
      1500
    ],
    "panelCenter": [
      0,
      40
    ],
    "panelZ": -255,
    "panelNote": "背板中心離櫃背內面 42 mm，元件從背板前 15 mm 起；端子台在背板 y 450（core 固定在 0.3 × 高），下緣約 435。",
    "rows": [
      {
        "row": 1,
        "y": 315,
        "width": 734,
        "limit": 780.2,
        "formula": "90＋54＋54＋54＋54＋54＋54＋54＋54＋36＋36＋14 × 10＝734 mm ≤ 940 × 0.83＝780.2 mm",
        "clearAbove": 55,
        "clearBelow": 15,
        "clearNote": "上到端子台下緣 435、下到線槽"
      },
      {
        "row": 2,
        "y": 107.5,
        "width": 716,
        "limit": 780.2,
        "formula": "63＋63＋40＋72＋72＋22.5＋22.5＋63＋43＋20＋95＋14 × 10＝716 mm ≤ 940 × 0.83＝780.2 mm",
        "clearAbove": 35,
        "clearBelow": 20,
        "clearNote": "24 V 電源（高 125）上 40、下 25"
      },
      {
        "row": 3,
        "y": -90,
        "width": 700,
        "limit": 780.2,
        "formula": "110.2＋27.8＋27.8＋55.6＋111.2＋83.4＋200＋14 × 6＝700 mm ≤ 940 × 0.83＝780.2 mm",
        "clearAbove": 30,
        "clearBelow": 30,
        "clearNote": "PLC 上 32、下 32；IPC1 上 30、下 30（≥ 30）"
      },
      {
        "row": 4,
        "y": -364,
        "width": 472,
        "limit": 780.2,
        "formula": "90＋40＋68＋68＋68＋68＋14 × 5＝472 mm ≤ 940 × 0.83＝780.2 mm",
        "clearAbove": 80,
        "clearBelow": 80,
        "clearNote": "V1～V4（高 128）上 100、下 100（原廠 ≥ 100）；D1、D2 上 80、下 80（MR-J5 的間距待三菱確認）"
      }
    ],
    "entries": [
      {
        "id": "G1",
        "x": -420,
        "z": -200,
        "hole": 32,
        "wire": 14,
        "use": "廠務電源 3φ 200～230 V（主斷路器 70 A、4 AWG）"
      },
      {
        "id": "G2",
        "x": -345,
        "z": -200,
        "hole": 20,
        "wire": 8,
        "use": "QF4 → RC1 動力（40 A、8 AWG）"
      },
      {
        "id": "G3",
        "x": -270,
        "z": -200,
        "hole": 22,
        "wire": 9,
        "use": "RC1 訊號：CC-Link IE Field＋安全硬接線＋維護網路"
      },
      {
        "id": "G4",
        "x": -195,
        "z": -200,
        "hole": 22,
        "wire": 8,
        "use": "D1 → 升降馬達動力、編碼器；PS3 → KB1、KB2 → 煞車；升降軸極限與原點 × 3；防墜銷位置 × 2"
      },
      {
        "id": "G5",
        "x": -120,
        "z": -200,
        "hole": 22,
        "wire": 9,
        "use": "A 站與升降拖鏈 CH1 束：D2、V1 馬達線、TSN（到 JB1A）、24 V × 2、拉板軸極限與原點 × 3、防墜爪位置 × 2"
      },
      {
        "id": "G6",
        "x": -45,
        "z": -200,
        "hole": 24,
        "wire": 9,
        "use": "B 站動力：V2～V4 → 減速馬達 × 3"
      },
      {
        "id": "G7",
        "x": 30,
        "z": -200,
        "hole": 28,
        "wire": 11,
        "use": "B 站訊號與 −Z 側安全：24 V × 2、CAM1 GigE、讀碼器、光柵 LC1 與 LC2 的 −Z 柱、兩個開口 −Z 側的在席感測"
      },
      {
        "id": "G8",
        "x": 105,
        "z": -200,
        "hole": 20,
        "wire": 7,
        "use": "D 站 24 V × 2"
      },
      {
        "id": "G9",
        "x": 180,
        "z": -200,
        "hole": 24,
        "wire": 9,
        "use": "夾具束：24 V × 2、CAM2 GigE"
      },
      {
        "id": "G10",
        "x": 255,
        "z": -200,
        "hole": 28,
        "wire": 11,
        "use": "+Z 側安全與操作：HMI1（含模式鑰匙、復歸與復歸燈）、門鎖 2／3、急停（含維修門 2 旁）、光柵 LC2 +Z 柱、復歸（機櫃口）、預復歸 2／3、開門請求 2／3、機櫃口區域掃描器 SC1；氣源處理組 FRL1（洩壓閥線圈、主閥位置、壓力開關、緩啟動閥；安全輸出、安全輸入、一般訊號分開線束）"
      },
      {
        "id": "G11",
        "x": 330,
        "z": -200,
        "hole": 22,
        "wire": 9,
        "use": "x＝0 側安全：門鎖 1、開門請求 1、光柵 LC1 +Z 柱、急停（台車口、維修空間內）、復歸（台車口）、預復歸 1、手持致能插座"
      },
      {
        "id": "G12",
        "x": 405,
        "z": -200,
        "hole": 14,
        "wire": 5,
        "use": "帳務系統網路（獨立網段）"
      },
      {
        "id": "G13",
        "x": 320,
        "z": 0,
        "hole": 10,
        "wire": 3.5,
        "use": "櫃頂三色燈 TL1"
      }
    ],
    "entriesNote": "entries 是櫃內本地座標（x 沿世界 X、z 朝門），世界位置＝(550 + x, 1800, 1150 + z)；hole、wire 是半徑。12 個接頭排在頂板後緣，間距 75 mm。",
    "heat": "盤內發熱：變頻器、伺服、電源合計先抓 400 W（示意），風扇＋濾網；選型後用原廠發熱量重算。上下淨距見 rows；變頻器左右 14 mm（原廠 ≥ 10 mm，≤ 40 °C 時可以貼合）。",
    "ducts": [
      {
        "y": [
          210,
          235
        ],
        "use": "第 1、2 列之間"
      },
      {
        "y": [
          -5,
          20
        ],
        "use": "第 2、3 列之間"
      },
      {
        "y": [
          -200,
          -175
        ],
        "use": "第 3、4 列之間"
      },
      {
        "y": [
          -553,
          -528
        ],
        "use": "第 4 列下方"
      }
    ],
    "ductsNote": "線槽寬 25 mm，座標是背板 y 的 [下緣, 上緣]。core 的 3D 把線槽固定畫在每列最低點下方，是示意；實際間距照 rows 的 clearAbove、clearBelow 和本表。最下面的線槽到背板底還有 197 mm。",
    "baseNote": "R312B 的 12 槽全部用完（R6SFM、MC1、GF1、IO1 兩台、SI1 四台、SQ1 三台），沒有備槽；再加模組要加擴充基座，安全模組能不能裝在擴充基座待三菱確認。"
  },
  "components": [
    {
      "id": "QS1",
      "kind": "isolator",
      "title": "總電源隔離開關",
      "size": [
        90,
        130,
        70
      ],
      "role": "power",
      "category": "ac",
      "source": null,
      "row": 1,
      "model": "3P 70 A、UL 489、櫃門連動把手、可上鎖（示意；NACHI 給含地軌的 kVA 後定案）",
      "description": "3φ 200～230 V 進線。上限依 NEC 670.4(C)：40＋34.3＝74.3 A，取 70 A。負載上限 28.3 kVA＝74.2 A、估計 23.0 kVA＝60.3 A",
      "ref": "P-00076"
    },
    {
      "id": "SPD1",
      "kind": "breaker",
      "title": "突波保護器",
      "size": [
        54,
        90,
        70
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "Type 2、3 相 240 V（示意）",
      "description": "NFPA 79 要求有安全連鎖回路的設備裝突波保護（條文待核對）"
    },
    {
      "id": "QF4",
      "kind": "breaker",
      "title": "手臂控制器支路",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 40 A、UL 489（示意）",
      "description": "FD18／FD20 型錄要求上游 40 A；地軌第 7 軸也由 RC1 供電",
      "ref": "P-00076"
    },
    {
      "id": "QF2",
      "kind": "breaker",
      "title": "動力支路保護（升降伺服 D1）",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "D1 10.5 A × 1.25＝13.1 A。三菱 UL 配套表：MR-J5-200（三相）用 15 A；-RJ 是否同表待三菱確認",
      "ref": "P-00076"
    },
    {
      "id": "QF6",
      "kind": "breaker",
      "title": "拉板伺服支路 D2",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "D2 2.6 A × 1.25＝3.3 A；三菱 UL 配套表：MR-J5-40 用 15 A",
      "ref": "P-00076"
    },
    {
      "id": "QF5",
      "kind": "breaker",
      "title": "變頻器支路 V1",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "FR-E820-0015 原廠輸入 3.0 A，斷路器 15 A",
      "ref": "P-00076"
    },
    {
      "id": "QF7",
      "kind": "breaker",
      "title": "變頻器支路 V2",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "FR-E820-0030 原廠輸入 5.1 A，斷路器 15 A",
      "ref": "P-00076"
    },
    {
      "id": "QF8",
      "kind": "breaker",
      "title": "變頻器支路 V3",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "FR-E820-0030 原廠輸入 5.1 A，斷路器 15 A",
      "ref": "P-00076"
    },
    {
      "id": "QF9",
      "kind": "breaker",
      "title": "變頻器支路 V4",
      "size": [
        54,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 15 A、UL 489（示意）",
      "description": "FR-E820-0030 原廠輸入 5.1 A，斷路器 15 A",
      "ref": "P-00076"
    },
    {
      "id": "QF1",
      "kind": "breaker",
      "title": "控制支路保護",
      "size": [
        36,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "2P 10 A、UL 489（示意）",
      "description": "PS1～PS3、PLC 電源、HMI：738 VA → 3.4 A，× 1.25＝4.2 A",
      "ref": "P-00076"
    },
    {
      "id": "QF3",
      "kind": "breaker",
      "title": "輔助支路保護",
      "size": [
        36,
        90,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "2P 10 A、UL 489（示意）",
      "description": "IPC1、櫃內風扇、照明：975 VA → 4.4 A，× 1.25＝5.5 A",
      "ref": "P-00076"
    },
    {
      "id": "PS1",
      "kind": "psu",
      "title": "24 VDC 電源（控制、感測、安全）",
      "size": [
        63,
        125,
        114
      ],
      "role": "power",
      "category": "dc",
      "source": "QF1",
      "row": 2,
      "model": "明緯 NDR-240-24 同級，240 W（P-00237）",
      "description": "負載 197.5 W＝8.2 A，用到 82%；3 個門鎖同時解鎖的瞬間（約 0.2 s）9.1 A（91%）。0 V 和 PS2 在主櫃共接",
      "ref": "P-00237"
    },
    {
      "id": "PS2",
      "kind": "psu",
      "title": "24 VDC 電源（閥、燈、離子、讀碼器）",
      "size": [
        63,
        125,
        114
      ],
      "role": "power",
      "category": "dc",
      "source": "QF1",
      "row": 2,
      "model": "明緯 NDR-240-24 同級，240 W（P-00237）",
      "description": "負載 167.5 W＝7 A，用到 70%；也供 SQ1-1、SQ1-2 的輸出側。0 V 和 PS1 在主櫃共接",
      "ref": "P-00237"
    },
    {
      "id": "PS3",
      "kind": "psu",
      "title": "24 VDC 電源（升降煞車專用）",
      "size": [
        40,
        125,
        114
      ],
      "role": "power",
      "category": "dc",
      "source": "QF1",
      "row": 2,
      "model": "24 V、75 W 級、導軌式（示意）",
      "description": "原廠要求電磁煞車用專用電源。負載 35 W＝1.5 A，用到 47%；線圈並接突波吸收"
    },
    {
      "id": "CP1",
      "kind": "breaker",
      "title": "24 V 電子式分路保護（控制與安全）",
      "size": [
        72,
        90,
        80
      ],
      "role": "power",
      "category": "dc",
      "source": "PS1",
      "row": 2,
      "model": "8 路、每路可調、輸出符合 NEC Class 2、有跳脫輸出（示意）",
      "description": "每路負載見 power.dcBranches；安全感測獨立一路；跳脫輸出併進 DI002"
    },
    {
      "id": "CP2",
      "kind": "breaker",
      "title": "24 V 電子式分路保護（閥與燈）",
      "size": [
        72,
        90,
        80
      ],
      "role": "power",
      "category": "dc",
      "source": "PS2",
      "row": 2,
      "model": "8 路、每路可調、有跳脫輸出（示意）",
      "description": "每路負載見 power.dcBranches；跳脫輸出併進 DI002"
    },
    {
      "id": "KB1",
      "kind": "contactor",
      "title": "升降煞車繼電器（通道 A）",
      "size": [
        22.5,
        99,
        114
      ],
      "role": "safety",
      "category": "safety",
      "source": "PS3",
      "row": 2,
      "model": "強制導引接點繼電器、24 V 線圈、附突波吸收（示意）",
      "description": "線圈由 D1 的 SBC 輸出 A（DO600）推；和 KB2 的接點串聯切煞車線圈電源。NC 回授進 DI737"
    },
    {
      "id": "KB2",
      "kind": "contactor",
      "title": "升降煞車繼電器（通道 B）",
      "size": [
        22.5,
        99,
        114
      ],
      "role": "safety",
      "category": "safety",
      "source": "PS3",
      "row": 2,
      "model": "強制導引接點繼電器、24 V 線圈、附突波吸收（示意）",
      "description": "線圈由 D1 的 SBC 輸出 B（DO601）推；和 KB1 的接點串聯。NC 回授進 DI738"
    },
    {
      "id": "KM1",
      "kind": "contactor",
      "title": "伺服主回路接觸器（升降）",
      "size": [
        63,
        81,
        81
      ],
      "role": "power",
      "category": "ac",
      "source": "QF2",
      "row": 2,
      "model": "三菱 S-T／SD-T 系列同級、24 V DC 線圈（容量與外形示意）",
      "description": "接在 QF2 和 D1 的 L1／L2／L3 之間；D1 警報（ALM）時立即斷開，安全停止時等 STO 成立後才斷開。線圈 DO006、回授 DI012"
    },
    {
      "id": "KM2",
      "kind": "contactor",
      "title": "伺服主回路接觸器（拉板）",
      "size": [
        43,
        75,
        78
      ],
      "role": "power",
      "category": "ac",
      "source": "QF6",
      "row": 2,
      "model": "三菱 S-T／SD-T 系列同級、24 V DC 線圈（容量與外形示意）",
      "description": "接在 QF6 和 D2 的 L1／L2／L3 之間；D2 警報（ALM）時立即斷開，安全停止時等 STO 成立後才斷開。線圈 DO007、回授 DI013"
    },
    {
      "id": "KA1",
      "kind": "contactor",
      "title": "ALM 介面繼電器 × 2",
      "size": [
        20,
        90,
        70
      ],
      "role": "control",
      "category": "signal",
      "source": "PS2",
      "row": 2,
      "model": "24 V 薄型繼電器 × 2（示意）",
      "description": "D1、D2 的 ALM 輸出推繼電器，接點串在 KM1、KM2 的線圈回路"
    },
    {
      "id": "SW1",
      "kind": "switch",
      "title": "工業乙太網交換器",
      "size": [
        95,
        135,
        105
      ],
      "role": "network",
      "category": "dc",
      "source": "PS1",
      "row": 2,
      "model": "P-00086",
      "description": "PLC1、HMI1、BCR1、IPC1、RC1（維護）；相機不經過它",
      "ref": "P-00086"
    },
    {
      "id": "PLC1",
      "kind": "plc",
      "title": "設備 PLC（電源＋安全 CPU＋安全功能模組）",
      "size": [
        110.2,
        106,
        131
      ],
      "role": "control",
      "category": "ac",
      "source": "QF1",
      "row": 3,
      "model": "Mitsubishi R61P＋R08SFCPU-SET（R08SFCPU＋R6SFM），基座 R312B",
      "description": "標準與安全程式同一台，SIL 3／PL e。寬 54.6＋27.8＋27.8＝110.2；深度含端子台 131、基座另加 32.5。CPU 內建 Ethernet 接 SW1（用途待核對）。網路安全要 R08SFCPU 韌體 20 以上",
      "ref": "P-00397"
    },
    {
      "id": "MC1",
      "kind": "plc",
      "title": "運動模組（TSN 主站）",
      "size": [
        27.8,
        106,
        110
      ],
      "role": "motion",
      "category": "network",
      "source": "PLC1",
      "row": 3,
      "model": "Mitsubishi RD78G4（4 軸，用 2 軸）",
      "description": "CC-Link IE TSN 主站，伺服、變頻器、遠端 I/O 同一個網路，不另買主站模組。整網設 100 Mbps（變頻器只有 100 Mbps，這樣才能直接串接）；韌體 20 以上",
      "ref": "P-00398"
    },
    {
      "id": "GF1",
      "kind": "gateway",
      "title": "CC-Link IE Field 主站（接手臂控制器）",
      "size": [
        27.8,
        106,
        110
      ],
      "role": "network",
      "category": "network",
      "source": "PLC1",
      "row": 3,
      "model": "Mitsubishi RJ71GF11-T2（新元件）",
      "description": "只接 RC1。NACHI 書面確認板卡型號與點數之前不採購；換 CC-Link 用 RJ61BT11、換 EtherNet/IP 用 RJ71EIP91，同一槽。RJ71EN71 的 IE Field 功能不能搭安全 CPU，不能代替"
    },
    {
      "id": "IO1",
      "kind": "io",
      "title": "現場 I/O（主櫃）",
      "size": [
        55.6,
        106,
        131
      ],
      "role": "io",
      "category": "signal",
      "source": "PLC1",
      "row": 3,
      "model": "Mitsubishi RX40C7（DI 16）＋RY40PT5P（DO 16、源型 0.5 A）",
      "description": "DI 用 11、備 5；DO 用 8、備 8",
      "ref": "P-00399",
      "modules": [
        {
          "model": "RX40C7",
          "qty": 1,
          "DI": 16
        },
        {
          "model": "RY40PT5P",
          "qty": 1,
          "DO": 16
        }
      ]
    },
    {
      "id": "SI1",
      "kind": "safety",
      "title": "安全輸入模組",
      "size": [
        111.2,
        106,
        131
      ],
      "role": "safety",
      "category": "safety",
      "source": "PLC1",
      "row": 3,
      "model": "Mitsubishi RX40NC6S-TS × 4（新元件）",
      "description": "每台單線 16／雙線 8 點；4 台共 64 點，用 59 點、備 5 點",
      "modules": [
        {
          "model": "RX40NC6S-TS",
          "qty": 4,
          "SDI": 16
        }
      ]
    },
    {
      "id": "SQ1",
      "kind": "safety",
      "title": "安全輸出模組",
      "size": [
        83.4,
        106,
        131
      ],
      "role": "safety",
      "category": "safety",
      "source": "PLC1",
      "row": 3,
      "model": "Mitsubishi RY48PT20S-TS × 3（新元件）",
      "description": "每台單線 8／雙線 4 點。6 組雙通道（V1、V2～V4 的 STO，A1、A2 洩壓，手臂的外部急停與防護停止）佔 2 台，門鎖解鎖 3 點佔 1 台；共 24 點，用 15 點、備 9 點。單線與雙線能不能在同一台混用待三菱確認，確認前維持 3 台",
      "modules": [
        {
          "model": "RY48PT20S-TS",
          "qty": 3,
          "SDO": 8
        }
      ],
      "units": [
        {
          "id": "SQ1-1",
          "use": "V2～V4 的 STO、V1 的 STO、手臂外部急停、手臂防護停止",
          "signals": [
            "DO704",
            "DO705",
            "DO721",
            "DO722",
            "DO708",
            "DO709",
            "DO710",
            "DO711"
          ],
          "supply": "CP2 第 5 路（PS2）"
        },
        {
          "id": "SQ1-2",
          "use": "A2 與 A1 洩壓閥線圈",
          "signals": [
            "DO706",
            "DO707",
            "DO719",
            "DO720"
          ],
          "supply": "CP2 第 5 路（PS2）"
        },
        {
          "id": "SQ1-3",
          "use": "門鎖解鎖 1～3",
          "signals": [
            "DO716",
            "DO717",
            "DO718"
          ],
          "supply": "CP1 第 2 路（PS1）"
        }
      ]
    },
    {
      "id": "IPC1",
      "kind": "ipc",
      "title": "視覺工業電腦",
      "size": [
        200,
        110,
        180
      ],
      "role": "vision",
      "category": "ac",
      "source": "QF3",
      "row": 3,
      "model": "P-00172＋2 埠 PoE GigE 網卡（新元件）",
      "description": "兩台相機影像、中軌位置判讀、B1 複判；第二張網卡單獨接帳務系統（分網段）",
      "ref": "P-00172"
    },
    {
      "id": "D1",
      "kind": "drive",
      "title": "升降軸伺服驅動",
      "size": [
        90,
        168,
        195
      ],
      "role": "motion",
      "category": "ac",
      "source": "KM1",
      "row": 4,
      "model": "Mitsubishi MR-J5-200G-RJ（外形待核對，先用同寬的 200G4／350G4 90 × 168 × 195）",
      "description": "2 kW 附煞車馬達；STO／SS1／SOS／SLS／SLT／SBC 全走 TSN 安全通訊（≤ 60 ms），CN8 的輸入不用（啟用網路安全後失效）。控制電源 L11／L21 接在 KM1 之前",
      "ref": "P-00385"
    },
    {
      "id": "D2",
      "kind": "drive",
      "title": "拉板軸伺服驅動",
      "size": [
        40,
        168,
        135
      ],
      "role": "motion",
      "category": "ac",
      "source": "KM2",
      "row": 4,
      "model": "Mitsubishi MR-J5-40G-RJ（40 × 168 × 135）",
      "description": "400 W；扭矩監看拉力；SLT／SLS 依方向切換兩組限值（伸出、拉回，SF-20），走 TSN 安全通訊。沒有煞車，STO 後要能用手推開拉板。控制電源 L11／L21 接在 KM2 之前",
      "ref": "P-00386"
    },
    {
      "id": "V1",
      "kind": "drive",
      "title": "承接台滾輪變頻器",
      "size": [
        68,
        128,
        140.1
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF5",
      "row": 4,
      "model": "Mitsubishi FR-E820-0015-E（0.2K，外形先照 0.4K）",
      "description": "TSN 給速度；STO 由 SQ1 獨立一組雙通道硬接線。換台車時照常往 B1 送，最後一台離開承接台或逾時才切 STO",
      "ref": "P-00390"
    },
    {
      "id": "V2",
      "kind": "drive",
      "title": "滾筒第 1 區變頻器",
      "size": [
        68,
        128,
        140.1
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF7",
      "row": 4,
      "model": "Mitsubishi FR-E820-0030-E（0.4K）",
      "description": "TSN 給速度；V2～V4 共用一組 STO 雙通道硬接線，換台車時不停",
      "ref": "P-00392"
    },
    {
      "id": "V3",
      "kind": "drive",
      "title": "滾筒第 2 區變頻器",
      "size": [
        68,
        128,
        140.1
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF8",
      "row": 4,
      "model": "Mitsubishi FR-E820-0030-E（0.4K）",
      "description": "TSN 給速度；V2～V4 共用一組 STO 雙通道硬接線，換台車時不停",
      "ref": "P-00392"
    },
    {
      "id": "V4",
      "kind": "drive",
      "title": "滾筒第 3 區變頻器",
      "size": [
        68,
        128,
        140.1
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF9",
      "row": 4,
      "model": "Mitsubishi FR-E820-0030-E（0.4K）",
      "description": "TSN 給速度；V2～V4 共用一組 STO 雙通道硬接線，換台車時不停",
      "ref": "P-00392"
    },
    {
      "id": "RC1",
      "kind": "robot",
      "title": "手臂控制器（獨立機櫃，不進電盤）",
      "size": [
        600,
        1300,
        600
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF4",
      "free": true,
      "at": [
        1400,
        650,
        1150
      ],
      "model": "NACHI FD18 或 FD20（實際配哪一台待原廠）",
      "description": "3φ 200～230 V、上游 40 A。FD18 300 × 600 × 960（疊變壓器箱，腳輪另加 90）、FD20 580 × 532 × 490，都放得進現有的 600 × 600 × 1300。帶地軌第 7 軸",
      "ref": "P-00370",
      "optionRef": [
        "P-00372",
        "P-00374"
      ],
      "doorNote": "門朝 +Z（x 1108～1692、y 130～1270）。單扇門打開時最多掃到 z 約 2040；HMI 底座 x 1715 起、面板下緣 y 1307，都在門的範圍外。櫃前淨空和電控櫃一起規劃。",
      "useExisting": true
    },
    {
      "id": "HMI1",
      "kind": "ipc",
      "title": "操作面板 15 吋",
      "size": [
        400,
        306,
        132
      ],
      "role": "control",
      "category": "network",
      "source": "SW1",
      "free": true,
      "at": [
        1865,
        1460,
        1450
      ],
      "model": "Mitsubishi GOT2000 15 吋（P-00400）",
      "description": "100～240 VAC，最大 51 W（140 VA）；操作、配方、警報、NG 紀錄。模式鑰匙開關（進 SI1）、復歸按鈕裝在旁邊",
      "ref": "P-00400",
      "mount": "立柱 x 1865、z 1420（底座 x 1715～2015、z 1360～1480），面板中心高 1460、下緣約 1307（cell.js 的 HMI_Y，第一段已由 1450 改 1460）：高過手臂控制器櫃頂 1300 與櫃門 1270，門打得開。面板右緣 x 2065，離圍籬轉角柱（x 2075）10 mm；layout2d.json 的 x 1900 會碰柱 25 mm",
      "useExisting": true
    },
    {
      "id": "JB1A",
      "kind": "io",
      "title": "A 站固定接線盒",
      "size": [
        240,
        200,
        120
      ],
      "role": "io",
      "category": "network",
      "source": "MC1",
      "free": true,
      "at": [
        1700,
        1100,
        -420
      ],
      "model": "NZ2GN2S1-32DTE（DI 16／DO 16）＋電磁閥 1 個",
      "description": "固定在升降塔 +Z 側立柱，在塔防護板外面：台車夾緊、台車在席、狀態燈與復歸燈",
      "modules": [
        {
          "model": "NZ2GN2S1-32DTE",
          "qty": 1,
          "DI": 16,
          "DO": 16
        }
      ],
      "face": "+Z",
      "note": "元件表的新元件：遠端 I/O（盤用、DI 16／DO 16）× 1、現場接線盒箱體 × 1（沒有元件編號，匯入元件庫後再填）"
    },
    {
      "id": "JB1B",
      "kind": "io",
      "title": "升降台接線盒",
      "size": [
        160,
        200,
        100
      ],
      "role": "io",
      "category": "network",
      "source": "JB1A",
      "free": true,
      "at": null,
      "model": "NZ2GN2S1-32DTE（DI 16／DO 16）＋NZ2GN2S-60AD4（類比 4 ch）＋電磁閥 2 個",
      "description": "跟著升降台走：軟爪（磁簧與氣管走 CH4）、承接台在席與越界、防墜爪的閥、層板雷射。防墜爪的位置感測不進這裡，直接到 SI1",
      "mount": "升降台框 +Z 側、中心 (2085, 台面高 − 100, −575)；全行程和塔防護板、拖鏈 CH1、滾筒線都有 25 mm 以上間隙（用場景逐格算過）",
      "modules": [
        {
          "model": "NZ2GN2S1-32DTE",
          "qty": 1,
          "DI": 16,
          "DO": 16
        },
        {
          "model": "NZ2GN2S-60AD4",
          "qty": 1,
          "AI": 4
        }
      ],
      "local": {
        "parent": "lift carriage",
        "at": [
          2085,
          -100,
          -575
        ],
        "note": "y 相對台面"
      },
      "face": "+Z",
      "note": "元件表的新元件：遠端 I/O（盤用、DI 16／DO 16）× 1、遠端類比輸入 4 ch × 1、現場接線盒箱體 × 1（沒有元件編號，匯入元件庫後再填）"
    },
    {
      "id": "JB2",
      "kind": "io",
      "title": "B 站接線盒",
      "size": [
        300,
        250,
        120
      ],
      "role": "io",
      "category": "network",
      "source": "JB1A",
      "free": true,
      "at": [
        2900,
        620,
        -1425
      ],
      "model": "NZ2GN2S1-32D（DI 32）＋NZ2GN2S1-32DTE（DI 16／DO 16）",
      "description": "B 站全部 I/O，在減速馬達 1 與 B1 門架柱之間",
      "modules": [
        {
          "model": "NZ2GN2S1-32D",
          "qty": 1,
          "DI": 32
        },
        {
          "model": "NZ2GN2S1-32DTE",
          "qty": 1,
          "DI": 16,
          "DO": 16
        }
      ],
      "mount": "輸送線外側，兩支短柱固定在線體腳上。盒門朝 −Z：從圍籬外打開可拆維修板 SP1（要用工具）才能保養",
      "face": "-Z",
      "note": "元件表的新元件：遠端 I/O（盤用、DI 32）× 1、遠端 I/O（盤用、DI 16／DO 16）× 1、現場接線盒箱體 × 1（沒有元件編號，匯入元件庫後再填）"
    },
    {
      "id": "JB3",
      "kind": "io",
      "title": "D 站接線盒",
      "size": [
        100,
        250,
        240
      ],
      "role": "io",
      "category": "network",
      "source": "JB2",
      "free": true,
      "at": [
        5850,
        700,
        1150
      ],
      "model": "NZ2GN2S1-32DTE（DI 16／DO 16）＋NZ2GN2S1-16D（DI 16）＋NZ2GN2S-60AD4（類比 4 ch）",
      "description": "NG 口機架 +X 側立柱外面：機櫃夾緊、在位、型別、NG 口在席、三色燈、機櫃雷射 × 3",
      "modules": [
        {
          "model": "NZ2GN2S1-32DTE",
          "qty": 1,
          "DI": 16,
          "DO": 16
        },
        {
          "model": "NZ2GN2S1-16D",
          "qty": 1,
          "DI": 16
        },
        {
          "model": "NZ2GN2S-60AD4",
          "qty": 1,
          "AI": 4
        }
      ],
      "face": "+X",
      "note": "元件表的新元件：遠端 I/O（盤用、DI 16／DO 16）× 1、遠端 I/O（盤用、DI 16）× 1、遠端類比輸入 4 ch × 1、現場接線盒箱體 × 1（沒有元件編號，匯入元件庫後再填）"
    },
    {
      "id": "JB4",
      "kind": "io",
      "title": "前臂 I/O（閥島旁）",
      "size": [
        230,
        90,
        240
      ],
      "role": "io",
      "category": "network",
      "source": "JB3",
      "free": true,
      "at": null,
      "model": "NZ2GN12A2-16TE × 2（DO 32、IP67）＋NZ2GN2S-60AD4 × 2（類比 8 ch，不防水，裝在盒內）＋IO-Link 主站 8 埠（型號待選）＋荷重元放大器 × 2",
      "description": "閥島 17 個線圈（關把手是第一段閥＋第二段閥，左右共用）、夾具條形光、荷重元、中軌雷射、浮動位移、位置雷射。放前臂是為了守住夾具 54 kg 上限",
      "mount": "前臂 arm.j.j3，中心 (390, K.foreOff + 163, 0)：底面在 K.foreOff + 118，和閥島 VI1 底面同高；J3 本地 x 275～505（法蘭環到 270、閥島從 510 開始）。外形是示意；230 mm 放不下全部模組時，兩台 16TE 移到前臂側面。原本的前臂管線改繞側面，前臂附加負載要問原廠",
      "modules": [
        {
          "model": "NZ2GN12A2-16TE",
          "qty": 2,
          "DO": 16
        },
        {
          "model": "NZ2GN2S-60AD4",
          "qty": 2,
          "AI": 4
        },
        {
          "model": "IO-Link 主站 8 埠（示意）",
          "qty": 1,
          "IOL": 8
        }
      ],
      "local": {
        "parent": "arm.j.j3",
        "at": [
          390,
          "K.foreOff + 163",
          0
        ]
      },
      "ref": "P-00380",
      "note": "P-00380 是裡面的 NZ2GN12A2-16TE × 2；類比、IO-Link 主站與箱體是另外的新元件"
    },
    {
      "id": "JB5",
      "kind": "io",
      "title": "夾具 I/O",
      "size": [
        130,
        65,
        240
      ],
      "role": "io",
      "category": "network",
      "source": "JB4",
      "free": true,
      "at": null,
      "model": "NZ2GN12A4-16DE × 3（DI 48、IP67、每台 63 × 238 × 37.5）",
      "description": "35 個輸入；把手齊平感測的放大器裝在旁邊（0.1 kg，已算進重量表）。3 台立放並排。重量照同型 0.42 kg × 3＝1.26 kg，在夾具已編列的 1.5 kg 內",
      "mount": "第一段已做好（仍叫 gripper remote io），不要再用 electricalDevice 建一個。userData.electrical（free: true）掛在 gripper remote io 上，electricalBody 標在中間那台 remote io module；名稱、父物件、先後順序不變。夾具座標中心 (−170, 283, 0)，X −235～−105，讓開楔形轉接座（X 到 −238）；M12 接頭面朝 +X。頂面 Y 315.5 是懸垂線的線尾，第一段的高度檢核已包含（≤ 2600）",
      "modules": [
        {
          "model": "NZ2GN12A4-16DE",
          "qty": 3,
          "DI": 16
        }
      ],
      "local": {
        "parent": "gripper",
        "at": [
          -170,
          283,
          0
        ]
      },
      "ref": "P-00380",
      "useExisting": true
    },
    {
      "id": "VI1",
      "kind": "valve",
      "title": "夾具閥島（前臂）",
      "size": [
        260,
        60,
        120
      ],
      "role": "vacuum",
      "category": "signal",
      "source": "JB4",
      "free": true,
      "at": null,
      "model": "AirTAC 12 站（用 9 站：雙線圈 8、單線圈 1），分兩段供氣",
      "description": "沿用第一段位置；多芯線由 JB4 逐點驅動。B 路段 3 站：滑座、支撐梁、側夾；A2 路段 6 站：撥爪 X、撥爪外退、拉鉤、關把手第一段、關把手第二段、浮動鎖定；中間用隔板分開。關把手的兩段閥左右共用，氣管 4 路到夾具本體後用三通分左右",
      "mount": "前臂 arm.j.j3 (640, K.foreOff + 148, 0)，不動",
      "ref": "P-00378",
      "local": {
        "parent": "arm.j.j3",
        "at": [
          640,
          "K.foreOff + 148",
          0
        ]
      },
      "useExisting": true
    },
    {
      "id": "VB2",
      "kind": "valve",
      "title": "B 站閥組",
      "size": [
        270,
        140,
        100
      ],
      "role": "vacuum",
      "category": "signal",
      "source": "JB2",
      "free": true,
      "at": [
        3365,
        550,
        -1435
      ],
      "model": "AirTAC 9 站匯流座（用 8 站、1 站盲板），分兩段供氣（新元件）",
      "description": "止擋 2（B1、B2）、置中 1、開把手 2、釋放鈕 1、離子氣源 1 吃 A2 路；B2 頂升 1 吃 B 路，中間用隔板分開。中段止擋那一站裝盲板（預留）。保養同樣從維修板 SP1",
      "face": "-Z"
    },
    {
      "id": "VB3",
      "kind": "valve",
      "title": "D 站閥組",
      "size": [
        100,
        130,
        170
      ],
      "role": "vacuum",
      "category": "signal",
      "source": "JB3",
      "free": true,
      "at": [
        5850,
        915,
        1185
      ],
      "model": "AirTAC 1 站（新元件）",
      "description": "機櫃夾緊 1，只吃 B 路（保壓元件裝在缸口）。機櫃防撞用固定擋塊，不用閥；盒體尺寸還是 2 站的外形，選型後可以縮小",
      "face": "+X"
    },
    {
      "id": "FRL1",
      "kind": "valve",
      "title": "氣源處理與安全洩壓",
      "size": [
        110,
        300,
        250
      ],
      "role": "vacuum",
      "category": "safety",
      "source": "SQ1",
      "free": true,
      "at": [
        2012,
        1100,
        1000
      ],
      "model": "AirTAC：可上鎖關斷閥＋三點組合＋緩啟動＋壓力開關（P-00401）；SMC 雙通道殘壓排放閥 × 2（新元件）",
      "description": "圍籬外、RC1 與 HMI 之間，保養不用進圍籬。出口三路：A1（A 站，換台車時洩壓）、A2（B 站與夾具，全線停時洩壓）、B（保壓，附止回閥與低壓開關 DI760）。A1、A2 各要有自己的緩啟動，型式待 SMC 確認（見 pneumatics.softStart）",
      "ref": "P-00401",
      "mount": "圍籬 x 2100 線在 z 1000 加一支 50 方管中間柱（x 2075～2125，落地、頂到上框橫桿下緣 y 1960），柱的外側（−X 面）貼 8 mm 安裝板，再鎖氣源組：x 1957～2067、z 875～1125。第一段那一片網板（z 780～1470）要在中間柱處分成兩片",
      "supports": [
        {
          "name": "圍籬中間柱（50 方管，落地，頂到上框橫桿下緣 y 1960）",
          "at": [
            2100,
            980,
            1000
          ],
          "size": [
            50,
            1960,
            50
          ]
        },
        {
          "name": "安裝板 8 mm",
          "at": [
            2071,
            1100,
            1000
          ],
          "size": [
            8,
            300,
            250
          ]
        }
      ],
      "face": "-X"
    },
    {
      "id": "BCR1",
      "kind": "gateway",
      "title": "SN 讀碼器",
      "size": [
        60,
        80,
        60
      ],
      "role": "vision",
      "category": "network",
      "source": "SW1",
      "free": true,
      "at": [
        2370,
        1480,
        -830
      ],
      "model": "Keyence SR-X300（P-00048）",
      "description": "位置不動。讀取距離 70～1000 mm，現在約 611 mm 在範圍內；視野約 212 × 132 mm（由 300 mm 時 104 × 65 mm 換算）。24 V 由 CP2 第 6 路供電",
      "ref": "P-00048",
      "useExisting": true
    },
    {
      "id": "LGT1",
      "kind": "light",
      "title": "B1 條形光 × 2",
      "size": [
        300,
        72,
        76
      ],
      "role": "vision",
      "category": "signal",
      "source": "JB2",
      "free": true,
      "at": [
        2440,
        1440,
        -950
      ],
      "model": "白光 300 mm、24 V、每支 ≤ 0.45 A（P-00394）",
      "description": "每支一點輸出直接點亮：DO212（−Z 側）、DO213（+Z 側）",
      "ref": "P-00394",
      "mount": "沿用第一段：x 2440、y 1440、z −950 ± 230，用現有的 b1 bar light hanger 從 x 2340 橫樑垂直吊下，不加 X 向吊桿（會穿過置中缸）。兩支只掛一個代號：包成一個群組，或只掛其中一支，否則檢查會報代號重複",
      "useExisting": true
    },
    {
      "id": "LGT2",
      "kind": "light",
      "title": "夾具條形光",
      "size": [
        100,
        30,
        30
      ],
      "role": "vision",
      "category": "signal",
      "source": "JB4",
      "free": true,
      "at": null,
      "model": "白光 100 mm（P-00379）",
      "description": "DO417 直接點亮",
      "mount": "夾具相機旁，位置沿用第一段",
      "ref": "P-00379",
      "useExisting": true
    },
    {
      "id": "ION1",
      "kind": "io",
      "title": "離子風棒控制",
      "size": [
        80,
        120,
        60
      ],
      "role": "io",
      "category": "dc",
      "source": "JB2",
      "free": true,
      "at": [
        2920,
        1460,
        -950
      ],
      "model": "P-00323",
      "description": "位置不動；運轉與氣源各 1 點輸出、異常 1 點輸入",
      "ref": "P-00323",
      "useExisting": true
    },
    {
      "id": "TL1",
      "kind": "light",
      "title": "主機三色燈",
      "size": [
        60,
        300,
        60
      ],
      "role": "control",
      "category": "signal",
      "source": "IO1",
      "free": true,
      "at": [
        930,
        1950,
        1150
      ],
      "model": "P-00084",
      "description": "櫃頂，位置不動",
      "ref": "P-00084",
      "useExisting": true
    },
    {
      "id": "TL2",
      "kind": "light",
      "title": "NG 口三色燈",
      "size": [
        60,
        300,
        60
      ],
      "role": "control",
      "category": "signal",
      "source": "JB3",
      "free": true,
      "at": [
        5740,
        1404,
        1215
      ],
      "model": "P-00084",
      "description": "NG 口機架頂，位置不動",
      "ref": "P-00084",
      "useExisting": true
    },
    {
      "id": "TR1",
      "kind": "psu",
      "title": "降壓變壓器（設備外）",
      "size": [
        700,
        900,
        600
      ],
      "role": "power",
      "category": "ac",
      "source": null,
      "free": true,
      "at": null,
      "model": "3 相 30 kVA、一次側多抽頭 480／400／380 V → 220 V（示意，P-00402 改容量）",
      "description": "放廠務側，不在 3.0 × 7.5 m 內；現場有 3φ 200～230 V 時不用。二次側 220Y/127 V，中性點接地。外形是示意",
      "mount": "廠務配電側，位置待現場確認；3D 不畫，只在廠務電源線的標籤寫明",
      "ref": "P-00402"
    }
  ],
  "trays": [
    {
      "id": "OT0",
      "kind": "cableTray",
      "title": "櫃頂後緣線架",
      "a": [
        100,
        1950,
        840
      ],
      "b": [
        1050,
        1950,
        840
      ],
      "width": 120,
      "height": 40,
      "support": "櫃頂 2 支短支架（x 200、900，高 150）；在櫃背與圍籬之間的上方"
    },
    {
      "id": "FT1",
      "kind": "cableTray",
      "title": "+Z 側圍籬上框線槽",
      "points": [
        [
          30,
          2027,
          750
        ],
        [
          2100,
          2027,
          750
        ],
        [
          2100,
          2027,
          1455
        ],
        [
          7455,
          2027,
          1455
        ],
        [
          7455,
          2027,
          700
        ]
      ],
      "width": 80,
      "height": 50,
      "support": "圍籬柱往內伸的托架，每支柱一個；中心線在圍籬內 45 mm，外緣 z 1495、x 7495，不超出 3.0 × 7.5 m。MD2（x 2300～3100）與 NG 門（x 4725～5825）上方沒有上框，兩端托架跨過，跨距 800 與 1100 mm，下緣 2002，不影響開門"
    },
    {
      "id": "FT2",
      "kind": "cableTray",
      "title": "x＝0 側圍籬上框線槽",
      "points": [
        [
          35,
          2027,
          710
        ],
        [
          35,
          2027,
          -425
        ]
      ],
      "width": 60,
      "height": 50,
      "support": "圍籬柱往內伸的托架，z 710 起接在 FT1 邊上；維修門 1（z −250～550）上方沒有上框，兩端托架跨過，跨距 800 mm。停在光柵 LC1 的 +Z 柱邊（柱 z −470～−430），不跨過台車口（台車高約 2310）"
    },
    {
      "id": "OT1",
      "kind": "cableTray",
      "title": "A 站橫跨橋架",
      "a": [
        1560,
        2075,
        750
      ],
      "b": [
        1560,
        2075,
        -475
      ],
      "width": 120,
      "height": 40,
      "support": "一端托架在圍籬上框（z 750），另一端托架在升降塔 +Z 側立柱（x 1640、z −500），跨距 1225 mm。x 選 1560：手臂肘部往後最遠到 x 1967（y 2132～2289，逐格算過），離橋架約 347 mm",
      "capacity": {
        "inner": [
          116,
          38
        ],
        "contents": "G4 Ø16、G5 Ø18、G6 Ø18、G7 Ø22、TSN Ø7、A1 Ø8、A2 Ø12、B Ø12",
        "widthSum": 113,
        "area": 1405,
        "fill": "32%",
        "layers": "單層"
      }
    },
    {
      "id": "VP1",
      "kind": "cableTray",
      "title": "升降塔 +Z 側立柱線槽",
      "a": [
        1615,
        1000,
        -530
      ],
      "b": [
        1615,
        2055,
        -530
      ],
      "width": 40,
      "height": 40,
      "support": "升降塔立柱 −X 面（x 1640），在塔防護板內側；只走到 OT1（y 2055），升降拖鏈束與塔內感測線用",
      "capacity": {
        "inner": [
          36,
          38
        ],
        "contents": "G5 Ø18、TSN Ø7、A1 Ø8、台車夾緊氣管 Ø8、塔內感測線 Ø5 × 5",
        "widthSum": 66,
        "area": 492,
        "fill": "36%",
        "layers": "要疊兩層以上"
      }
    },
    {
      "id": "VP7",
      "kind": "cableTray",
      "title": "升降塔 +Z 側立柱線槽（OT1 以上）",
      "a": [
        1585,
        2055,
        -530
      ],
      "b": [
        1585,
        2510,
        -530
      ],
      "width": 100,
      "height": 40,
      "section": [
        100,
        40
      ],
      "support": "升降塔立柱 −X 面（x 1640）的托架；從 OT1 接到 OT2",
      "capacity": {
        "inner": [
          96,
          38
        ],
        "contents": "G4 Ø16、G6 Ø18、G7 Ø22、TSN Ø7 × 2、A2 Ø12、B Ø12",
        "widthSum": 94,
        "area": 1139,
        "fill": "31%",
        "layers": "單層"
      }
    },
    {
      "id": "OT2",
      "kind": "cableTray",
      "title": "升降塔頂樑線槽",
      "a": [
        1580,
        2530,
        -545
      ],
      "b": [
        1580,
        2530,
        -1425
      ],
      "width": 120,
      "height": 30,
      "support": "頂樑 −X 側面（頂樑 x 1640～1760、y 2450～2550）；頂面 2545，不超過頂樑 2550",
      "lead": {
        "title": "升降馬達線（護管 Ø20）",
        "radius": 10,
        "points": [
          [
            1580,
            2505,
            -1270
          ],
          [
            1580,
            2420,
            -1270
          ],
          [
            1890,
            2420,
            -1270
          ],
          [
            1890,
            2420,
            -1390
          ],
          [
            1890,
            2340,
            -1390
          ]
        ]
      },
      "capacity": {
        "inner": [
          116,
          28
        ],
        "contents": "G4 Ø16、G6 Ø18、G7 Ø22、TSN Ø7 × 2、A2 Ø12、B Ø12",
        "widthSum": 94,
        "area": 1139,
        "fill": "35%",
        "layers": "單層"
      },
      "leadNote": "升降馬達在 +X 側：馬達線在 OT2 末端附近（z −1270）從頂樑下方 y 2420 橫過去再往下接，不從樑頂翻過。升降台與伺服器最高到約 2275，不會碰到"
    },
    {
      "id": "VP2",
      "kind": "cableTray",
      "title": "升降塔 −Z 側立柱線槽",
      "a": [
        1580,
        2510,
        -1426
      ],
      "b": [
        1580,
        2056,
        -1426
      ],
      "width": 100,
      "height": 40,
      "support": "升降塔 −Z 側立柱外面（z −1400），用 6 mm 角板往 −X 伸出固定；上端接 OT2、下端落在 FT3 上",
      "section": [
        100,
        40
      ],
      "capacity": {
        "inner": [
          96,
          38
        ],
        "contents": "G6 Ø18、G7 Ø22、TSN Ø7 × 2、A2 Ø12、B Ø12",
        "widthSum": 78,
        "area": 938,
        "fill": "26%",
        "layers": "單層"
      }
    },
    {
      "id": "FT3",
      "kind": "cableTray",
      "title": "−Z 側圍籬上框線槽",
      "points": [
        [
          60,
          2027,
          -1455
        ],
        [
          7455,
          2027,
          -1455
        ],
        [
          7455,
          2027,
          -700
        ]
      ],
      "width": 80,
      "height": 50,
      "support": "圍籬柱往內伸的托架，每支柱一個；外緣 z −1495、x 7495。x 60 起，讓開光柵 LC1 的 −Z 柱（x 18～54）"
    },
    {
      "id": "VP3",
      "kind": "cableTray",
      "title": "B1 門架柱線槽",
      "a": [
        3160,
        2000,
        -1467
      ],
      "b": [
        3160,
        620,
        -1467
      ],
      "width": 90,
      "height": 30,
      "support": "B1 門架柱（x 3160、z −1420）−Z 面，1560 以上由 FT3 的吊架接；和圍籬頂橫桿只剩 3 mm、和門架柱 2 mm，深度 30 不能再加，所以往 X 向加寬",
      "section": [
        90,
        30
      ],
      "capacity": {
        "inner": [
          86,
          28
        ],
        "contents": "G6 Ø18、G7 Ø22、TSN Ø7 × 2、A2 Ø12、B Ø12",
        "widthSum": 78,
        "area": 938,
        "fill": "39%",
        "layers": "單層"
      }
    },
    {
      "id": "ST1",
      "kind": "cableTray",
      "title": "輸送線外側線槽",
      "a": [
        2330,
        594,
        -1226
      ],
      "b": [
        4900,
        594,
        -1226
      ],
      "width": 36,
      "height": 36,
      "support": "輸送線 −Z 側邊樑下面、線體腳內側（腳在 z −1305～−1245）；3D 要重新確認和腳、滾筒鏈條的間隙"
    },
    {
      "id": "VP4",
      "kind": "cableTray",
      "title": "HMI 立管",
      "a": [
        2052,
        2000,
        1450
      ],
      "b": [
        2052,
        1660,
        1450
      ],
      "width": 36,
      "height": 36,
      "support": "圍籬轉角柱（2100, 1500）內側；在 HMI 面板上緣（y 1613）以上收線，再用護管接到面板背面上緣"
    },
    {
      "id": "VP5",
      "kind": "cableTray",
      "title": "D 站立管",
      "a": [
        5825,
        2000,
        1452
      ],
      "b": [
        5825,
        700,
        1452
      ],
      "width": 40,
      "height": 36,
      "support": "NG 門 +X 側圍籬柱（5825, 1500）−Z 面；再用 (5850, 700, 1452 → 1270) 托架接 JB3"
    },
    {
      "id": "VP6",
      "kind": "cableTray",
      "title": "RC1 與地軌立管",
      "a": [
        1050,
        1928,
        797
      ],
      "b": [
        1050,
        155,
        797
      ],
      "width": 60,
      "height": 40,
      "support": "圍籬柱（1050, 750）+Z 面，在櫃背與圍籬之間；下端收在 y 155，用護管彎進 FD1",
      "section": [
        60,
        40
      ],
      "capacity": {
        "inner": [
          56,
          38
        ],
        "contents": "G2 Ø16、G3 Ø18、G9 Ø18、TSN Ø7",
        "widthSum": 59,
        "area": 748,
        "fill": "35%",
        "layers": "要疊兩層以上"
      }
    },
    {
      "id": "FD1",
      "kind": "floorDuct",
      "title": "地軌地面線槽",
      "points": [
        [
          1085,
          25,
          808
        ],
        [
          1660,
          25,
          808
        ],
        [
          1660,
          25,
          420
        ],
        [
          1735,
          25,
          420
        ]
      ],
      "width": 80,
      "height": 50,
      "support": "地面；起點 x 1085 讓開圍籬柱（x 1025～1075），z 768～848 讓開手臂控制器底座（z 850 起）。從圍籬下緣 120 mm 空隙穿過（z 750），在 x 1735 往上進地軌的拖鏈槽（x 1800～4300、z 365～475）。維修走道段（z 480～745）用兩側斜邊的踏板線槽，兩側各 120、總寬 320（示意）",
      "inner": [
        70,
        45
      ],
      "ramp": {
        "at": [
          1660,
          25,
          612
        ],
        "size": [
          320,
          50,
          265
        ],
        "note": "維修走道段的斜邊踏板：線槽兩側各 120 的斜坡，總寬 320（示意）"
      },
      "capacity": {
        "inner": [
          70,
          45
        ],
        "contents": "往 RC1：G2、G3；往地軌：手臂與第 7 軸原廠線束、G9、TSN、過壓停止線、A2 與 B 路氣管（和 CH2 相同）",
        "fill": "內截面和 CH2 相同"
      }
    },
    {
      "id": "FD2",
      "kind": "floorDuct",
      "title": "台車定位座地面線槽",
      "points": [
        [
          1500,
          10,
          -470
        ],
        [
          1250,
          10,
          -470
        ],
        [
          1250,
          10,
          -1430
        ],
        [
          900,
          10,
          -1430
        ]
      ],
      "branch": [
        [
          1250,
          30,
          -518
        ],
        [
          400,
          30,
          -518
        ]
      ],
      "width": 40,
      "branchWidth": 30,
      "height": 20,
      "support": "從定位座後緣、擋塊（x 1205）後方橫過，台車腳輪不經過。+Z 側支線放在定位座底板上、V 型導引外側。升降台最低 399，不會碰到"
    },
    {
      "id": "FD3",
      "kind": "floorDuct",
      "title": "D 站前緣地面線槽",
      "points": [
        [
          5840,
          10,
          1230
        ],
        [
          5840,
          10,
          -640
        ]
      ],
      "width": 60,
      "height": 20,
      "support": "地面、機櫃座前緣（x 6000）之前；夾具最低點 109 mm，不會碰到"
    },
    {
      "id": "FD4",
      "kind": "floorDuct",
      "title": "機櫃座兩側線槽",
      "points": [
        [
          5870,
          10,
          640
        ],
        [
          7050,
          10,
          640
        ]
      ],
      "mirror": [
        [
          5870,
          10,
          -640
        ],
        [
          7050,
          10,
          -640
        ]
      ],
      "width": 40,
      "height": 20,
      "support": "機櫃座板（z ± 550）外側 70 mm；讓開 Type B 的機櫃雷射（z ± 540～600）。拖板車輪不經過"
    }
  ],
  "carriers": [
    {
      "id": "CH1",
      "title": "升降拖鏈",
      "axis": "升降（Y）",
      "parent": "場景（固定端在升降塔）",
      "origin": [
        1830,
        0,
        -590
      ],
      "axisDir": [
        0,
        -1,
        0
      ],
      "rise": [
        1,
        0,
        0
      ],
      "fixed": -1292,
      "min": -2185,
      "max": -399,
      "stroke": 1786,
      "radius": 60,
      "width": 40,
      "set": "set(−升降台面高)",
      "length": 1141.5,
      "lengthFormula": "max(|−2185＋1292|, |−399＋1292|)＋π × 60＋60＝893＋188.5＋60",
      "mount": "固定端：升降塔 +Z 側立柱伸出的托架（y 1292）；移動端：升降台框 +Z 側。x 1810～1970、z −610～−570，和升降台框最小間隙 28 mm（逐格算過）",
      "contents": "D2 拉板馬達動力＋編碼器、V1 滾輪馬達動力、拉板極限 × 3、TSN × 2（進出 JB1B）、24 V × 2、防墜爪位置線 × 2、氣管 Ø6 × 2（A1 路供氣 1、備用 1）",
      "envelope": [
        {
          "at": [
            1890,
            1250,
            -590
          ],
          "size": [
            160,
            1902,
            40
          ],
          "note": "整段行程的範圍（場景座標）"
        }
      ]
    },
    {
      "id": "CH2",
      "title": "地軌拖鏈",
      "axis": "地軌（X）",
      "parent": "場景（地軌）",
      "origin": [
        0,
        155,
        420
      ],
      "axisDir": [
        1,
        0,
        0
      ],
      "rise": [
        0,
        1,
        0
      ],
      "fixed": 2973,
      "min": 2323,
      "max": 3623,
      "stroke": 1300,
      "radius": 125,
      "width": 90,
      "set": "set(底座 x − 77)",
      "length": 1102.7,
      "lengthFormula": "650＋π × 125＋60",
      "mount": "取代第一段 robot.js 的 cable chain run 方塊；槽改 z 365～475（中心 420）。內寬 70、內高 45；外寬約 90、外高約 64（示意，待型錄）。拖鏈內緣 z 375，離底座滑座板（z 350）25 mm。迴圈頂的外形約 y 437、最前到 x 3810（低矮區從 3850 開始）。移動端托架：滑座板頂面（y 200～240）往上約 165 mm、往 +Z 伸到 z 465，鋼板厚 8（示意），要納入干涉檢查；放在跟隨群組，不掛在 robot 或 rail carriage 底下（見 fingerprintNote）。維修通道窄 25 mm",
      "contents": "手臂 6 軸動力＋編碼器（原廠線束）、第 7 軸馬達動力＋編碼器、TSN（JB4）、CAM2 GigE、24 V × 2、過壓停止線 × 2、主氣管 Ø12 × 2（A2 路、B 路）",
      "note": "原廠線束的最小彎曲半徑待 NACHI 提供；大於 125 時拖鏈與槽都要重排",
      "height": 64,
      "inner": [
        70,
        45
      ],
      "outer": [
        90,
        64
      ],
      "bracket": {
        "parent": "robot cell 底下的跟隨群組（每格 x ＝ 底座 x），不掛在 robot 或 rail carriage 底下",
        "at": [
          -77,
          338.5,
          407.5
        ],
        "size": [
          60,
          197,
          115
        ],
        "note": "移動端托架外框（相對底座 x；y、z 是場景座標）。放在 robot cell 底下的跟隨群組，每格只跟底座的 x"
      },
      "fingerprintNote": "保留同名的空 Object3D「cable chain run」照原公式移動（見 fingerprint.keep）；槽 cable chain trough 不會動，可以直接換。移動端托架掛在 robot 或 rail carriage 底下時，「插入時手臂橫向包絡在圍籬內」那一列會由 z −540～350 變成 z −540～465（那一列用整個手臂群組的外框算），文字不同就會被退回；放在 robot cell 或場景底下的跟隨群組，實測指紋與檢核都相同"
    },
    {
      "id": "CH3",
      "title": "夾具滑座小拖鏈（左右各 1）",
      "axis": "夾具滑座（夾具座標 X）",
      "parent": "夾具群組 G",
      "axisDir": [
        1,
        0,
        0
      ],
      "rise": [
        0,
        -1,
        0
      ],
      "stroke": 400,
      "radius": 28,
      "width": 38,
      "fixed": 0,
      "min": -200,
      "max": 200,
      "set": "set(slide.position.x ＋ 200)；slide.position.x 是 −400～0，結果 −200～200",
      "length": 348,
      "lengthFormula": "200＋π × 28＋60",
      "mount": "滑座導軌正上方（Y 96～177、Z ±(253～291)）：origin 是固定端，在上層；固定端接夾具本體側面（X −258～−228）；+Z 側那一片在 X −249～−228、Z 200～216 開缺口，讓第一段的本體氣管（X −246～−238、Z 201～210）往下通過，離氣管 3.3 mm，根部剩 9 mm 寬，選型後核對剛性；移動端在下層，接滑座的前滑塊（從導軌外側 Z ±(284～290) 往上）。整段時間比對過 Type A、Type B、1U：離條形光 2.9、側夾臂上樑 8.8、導軌 6 mm，和手腕、側夾臂沒有穿插",
      "contents": "−Z 側走氣管 Ø4 × 10：側夾 2、撥爪 X 2、撥爪外退 2、拉鉤 2（左右缸在滑座上用三通合併）、支撐梁 2。+Z 側走訊號 24 條：磁簧 18（左右各 8：側夾 2、撥爪 X 2、外退 2、拉鉤 2；支撐梁 2）、托板在席 1、換型位 2、位置雷射 IO-Link 3（AI411、AI412、AI413；AI413 由 CH5 接過來）",
      "height": 20,
      "inner": [
        30,
        15
      ],
      "outer": [
        38,
        20
      ],
      "capacity": "氣管 10 × Ø4 排兩層，寬約 23；訊號線截面約 250 mm²，佔內截面 450 mm² 的 56%",
      "origin": [
        -270,
        162,
        272
      ],
      "originMirror": [
        -270,
        162,
        -272
      ],
      "envelope": [
        {
          "parent": "gripper",
          "at": [
            -240,
            136.5,
            272
          ],
          "size": [
            476,
            81,
            38
          ]
        },
        {
          "parent": "gripper",
          "at": [
            -240,
            136.5,
            -272
          ],
          "size": [
            476,
            81,
            38
          ]
        }
      ],
      "brackets": [
        {
          "parent": "gripper",
          "at": [
            -253.5,
            181,
            208
          ],
          "size": [
            9,
            8,
            16
          ],
          "note": "+Z 側固定端的根部：接夾具本體側面，旁邊的缺口（X −249～−228、Z 200～216）讓本體氣管通過"
        },
        {
          "parent": "gripper",
          "at": [
            -243,
            181,
            253.5
          ],
          "size": [
            30,
            8,
            75
          ],
          "note": "+Z 側固定端的外段：和根部是同一片板"
        },
        {
          "parent": "gripper",
          "at": [
            -243,
            181,
            -245.5
          ],
          "size": [
            30,
            8,
            91
          ],
          "note": "−Z 側固定端：夾具本體側面往外（這一側的氣管在 X −170～−139，不用開缺口）"
        },
        {
          "parent": "gripper slide",
          "at": [
            -125,
            88,
            287
          ],
          "size": [
            120,
            36,
            6
          ],
          "note": "移動端：接滑座前滑塊（滑座座標）"
        },
        {
          "parent": "gripper slide",
          "at": [
            -125,
            88,
            -287
          ],
          "size": [
            120,
            36,
            6
          ]
        }
      ],
      "open": [
        "開場 0～3.3 s 懸垂線的示意形狀會穿過 +Z 側的移動段，放進 3D 時把那一側的線束往 −X 帶開，或在本體上加一個線束夾"
      ],
      "weightNote": "拖鏈、管線與缸口止回閥約 0.9 kg（示意），第一段的重量表已算進去：夾具合計 53.85 kg，上限 54 kg，只剩 0.15 kg；選型後要重算"
    },
    {
      "id": "CH4",
      "title": "拉板小拖鏈（候選，待選型；備選扁平線）",
      "axis": "拉板（X）",
      "parent": "lift carriage（升降台群組）",
      "kind": "cableCarrier",
      "stroke": 1011.5,
      "min": -2182,
      "max": -1170.5,
      "set": "set(−(拉板群組的 position.x ＋ 972))；移動端在拉板尾端往前 8 mm",
      "lengthFormula": "行程的一半 505.75＋π × 18＋60＝622.3",
      "mount": "掛在升降台群組（lift carriage），建好後移除 core 附的連續導板（見 guide）；實物也不裝導板，伸出前緣的迴圈自撐，自撐長度待拖鏈型錄確認。位置：拉板正下方、承接台兩側滾輪中間（z −950 ± 19），高度在拉板底與承接台橫撐之間（台面下 9.5～68）。固定端在橫撐上（x 1676），移動端接拉板尾端，迴圈朝台車側",
      "contents": "軟爪磁簧 4 條（DI107～DI110）、軟爪氣管 Ø4 × 2（DO102、DO103 的閥在 JB1B）",
      "open": [
        "從拉板尾端到前端的軟爪還有約 0.95 m：拉板總厚 8 mm、下方間隙 5 mm，磁簧線與氣管要埋在板內或用扁管，磁簧本體也要放得進 8 mm，待選型",
        "拉板長度要先統一，建議 980（照 3D）：成本表 3-03 是 1100，收回時尾端到 x 2310，會超出承接台 2190 與塔封板 2193，而且小拖鏈放不下。980 伸到底時尾端 x 1178.5，離開承接台前緣 1205 約 27 mm，由外段導條接著",
        "備選：固定在外段導條，分兩段收線，外段走一半行程"
      ],
      "radius": 18,
      "width": 30,
      "height": 15,
      "inner": [
        25,
        10
      ],
      "outer": [
        30,
        15
      ],
      "origin": [
        0,
        -53,
        -950
      ],
      "axisDir": [
        -1,
        0,
        0
      ],
      "rise": [
        0,
        1,
        0
      ],
      "fixed": -1676.25,
      "length": 622.3,
      "envelope": [
        {
          "parent": "lift carriage",
          "at": [
            1652,
            -38.75,
            -950
          ],
          "size": [
            1076,
            58.5,
            38
          ],
          "note": "整段行程的範圍（y 相對台面）；x 1114～2190"
        }
      ],
      "check": "拉板 980 時整段時間比對過：離拉板底 0.5、塔封板 3、台車上的伺服器尾端 14 mm。伸到底時迴圈會伸出承接台前緣約 90 mm（x 1115）",
      "guide": "建好後移除子物件「CH4 / continuous guide」：core 的 carrier 會附一條固定的連續導板，伸到 x 1132.5，超出承接台前緣 x 1205",
      "fingerprintNote": "沒有移除導板時，「換台車：空車拉出時離承接台、升降台…」那一列會由最小間隙 11 mm 變成 −43 mm、不通過（那一列用整個升降台群組的外框算；導板和台車的網格沒有相撞）。移除後指紋與檢核都相同（實測）。備選：保留導板、改放在場景層的跟隨群組，每格複製 lift carriage 的位置，實測也相同；但場景層的會動件在 scene 檢查沒有安裝關係的放行，固定端接橫撐時容易被當成干涉"
    },
    {
      "id": "CH5",
      "title": "支撐梁雷射收線：扁平線或捲線（待選型）",
      "axis": "支撐梁相對滑座（夾具座標 X）",
      "parent": "夾具滑座",
      "kind": "flatCable",
      "stroke": 400,
      "min": 0,
      "max": 400,
      "set": "set(支撐梁伸出量)",
      "lengthFormula": "行程＝支撐梁第三段相對滑座 400 mm；收線長度選型後再算",
      "mount": "收在支撐梁側面：固定端在滑座、移動端在支撐梁前端，接到 CH3（+Z 側）",
      "contents": "位置雷射 AI413 的線 1 條（M12、IO-Link）",
      "open": [
        "重量抓 0.15 kg，已算進夾具 53.85 kg（上限 54，只剩 0.15）；選型後重算",
        "收回時不能碰到 B2 支撐條與手腕，放進 3D 後跑一次干涉"
      ]
    },
    {
      "id": "DP1",
      "title": "手臂本體外部管線包",
      "axis": "手臂 J1～J6",
      "parent": "手臂 J2、J3 連桿",
      "kind": "dressPack",
      "radius": 80,
      "contents": "TSN、CAM2 GigE、24 V × 2、過壓停止線 × 2、主氣管 Ø12 × 2 到前臂 JB4／VI1；前臂到夾具：TSN、24 V、GigE、荷重元與雷射線、過壓停止線、IO-Link × 4、條形光、氣管 Ø4 × 17",
      "mount": "J1 旁 → 上臂外側 2 個夾座 → 肘部留活動量 → 前臂 JB4；手腕段用現有的懸垂線（rope）再加粗。SRA166 的走線支架型（-01A）J4、J5、J6 可動範圍較小（±210、±120、±205°），目前程式的 J5 最大 113.7° 還在範圍內，選不選待原廠"
    }
  ],
  "routes": [
    {
      "name": "廠務電源 3φ 200～230 V",
      "from": "廠務配電或變壓器 TR1（設備外，位置待確認）",
      "to": "QS1",
      "gland": "G1",
      "color": "power",
      "via": "OT0 的 x 100 端（標「往廠務配電，示意」）→ G1 → 端子台",
      "carrier": false,
      "wire": "4 AWG"
    },
    {
      "name": "手臂控制器動力",
      "from": "QF4",
      "to": "RC1",
      "gland": "G2",
      "color": "power",
      "via": "G2 → OT0 → VP6 往下 → FD1（x 1085 → 1400）→ RC1 背面下方進線",
      "carrier": false,
      "wire": "8 AWG"
    },
    {
      "name": "手臂控制器訊號：CC-Link IE Field、維護網路",
      "from": "GF1、SW1",
      "to": "RC1",
      "gland": "G3",
      "color": "signal",
      "via": "G3 → OT0 → VP6 → FD1 → RC1 背面",
      "carrier": false
    },
    {
      "name": "手臂控制器安全硬接線（外部急停、防護停止、急停狀態、防護停止狀態）",
      "from": "SQ1、SI1",
      "to": "RC1",
      "gland": "G3",
      "color": "signal",
      "via": "和上一條同路徑、分開的線束；全部雙通道",
      "carrier": false
    },
    {
      "name": "手臂動力＋編碼器（原廠線束）",
      "from": "RC1",
      "to": "SRA166 底座接頭",
      "gland": null,
      "color": "power",
      "via": "RC1 背面 → FD1 → 地軌拖鏈槽 → CH2 → 滑座後側 → 底座接頭",
      "carrier": true
    },
    {
      "name": "地軌第 7 軸動力＋編碼器",
      "from": "RC1",
      "to": "地軌馬達 E7",
      "gland": null,
      "color": "power",
      "via": "RC1 背面 → FD1 → 地軌拖鏈槽 → CH2 → 滑座 −Z 側馬達",
      "carrier": true
    },
    {
      "name": "地軌極限開關 × 2",
      "from": "RC1",
      "to": "地軌兩端",
      "gland": null,
      "color": "signal",
      "via": "RC1 → FD1 → 地軌床側面線槽",
      "carrier": false
    },
    {
      "name": "夾具束：TSN、24 V × 2、CAM2 GigE",
      "from": "JB3（TSN）、CP1、IPC1",
      "to": "JB4 → JB5、CAM2",
      "gland": "G9",
      "color": "signal",
      "via": "TSN：JB3 → VP5 → FT1 → VP6；24 V 與 GigE：G9 → OT0 → VP6。之後同一束 → FD1 → 地軌拖鏈槽 → CH2 → DP1（上臂、肘部、前臂）→ JB4 → 手腕懸垂段 → JB5",
      "carrier": true,
      "wire": "24 V 用 14 AWG，單程約 16 m（示意），壓降見 power.voltageDrop"
    },
    {
      "name": "荷重元過壓停止 × 2（硬接線）",
      "from": "JB4 的荷重元放大器比較輸出",
      "to": "RC1 高速輸入",
      "gland": null,
      "color": "signal",
      "via": "JB4 → DP1 → CH2 → 地軌拖鏈槽 → FD1 → RC1",
      "carrier": true
    },
    {
      "name": "荷重元、中軌雷射、浮動位移、前面板位置雷射（AI410）",
      "from": "夾具感測器",
      "to": "JB4",
      "gland": null,
      "color": "signal",
      "via": "夾具本體 → 手腕懸垂段 → 前臂 JB4",
      "carrier": true
    },
    {
      "name": "滑座上的磁簧、在席、換型感測",
      "from": "側夾、撥爪、拉鉤、支撐梁各缸、托板在席與換型位",
      "to": "JB5",
      "gland": null,
      "color": "signal",
      "via": "CH3（+Z 側）→ 夾具本體 → JB5",
      "carrier": true
    },
    {
      "name": "滑座上的位置雷射 × 3（AI411～AI413）",
      "from": "側夾臂、托板前段、支撐梁前端",
      "to": "JB4",
      "gland": null,
      "color": "signal",
      "via": "AI413 先走 CH5（支撐梁側面收線）；三支一起走 CH3（+Z 側）→ 夾具本體 → 手腕懸垂段 → 前臂 JB4",
      "carrier": true
    },
    {
      "name": "夾具本體的磁簧 × 12（滑座缸 4、關把手 6、浮動鎖定 2）",
      "from": "夾具本體上的缸",
      "to": "JB5",
      "gland": null,
      "color": "signal",
      "via": "夾具本體內側 → JB5",
      "carrier": false
    },
    {
      "name": "把手齊平感測 × 2",
      "from": "夾具中央腹板下的感測頭",
      "to": "JB5",
      "gland": null,
      "color": "signal",
      "via": "感測頭 → 放大器（JB5 旁）→ JB5",
      "carrier": false
    },
    {
      "name": "夾具條形光",
      "from": "JB4",
      "to": "LGT2",
      "gland": null,
      "color": "signal",
      "via": "JB4 → DP1 → 手腕懸垂段 → 夾具相機旁",
      "carrier": true
    },
    {
      "name": "升降馬達動力、煞車、編碼器",
      "from": "D1；PS3 → KB1、KB2（煞車）",
      "to": "升降伺服馬達",
      "gland": "G4",
      "color": "power",
      "via": "G4 → OT0 → FT1（z 750）→ OT1 → VP7 → OT2 → 末端附近從頂樑下方（y 2420、z −1270）橫到 +X 側 → 馬達接頭",
      "carrier": false,
      "wire": "14 AWG"
    },
    {
      "name": "升降軸極限與原點 × 3",
      "from": "升降塔近接開關",
      "to": "D1",
      "gland": "G4",
      "color": "signal",
      "via": "塔內立柱 → VP1 → OT1 → FT1 → OT0 → G4",
      "carrier": false
    },
    {
      "name": "升降拖鏈束：D2、V1 馬達線、TSN、24 V",
      "from": "D2、V1、JB1A、CP1",
      "to": "拉板馬達、滾輪馬達、JB1B",
      "gland": "G5",
      "color": "power",
      "via": "G5 → OT0 → FT1 → OT1 → VP1（y 1292 處出線）→ CH1 → 升降台框 → 馬達與 JB1B",
      "carrier": true
    },
    {
      "name": "軟爪磁簧 × 4",
      "from": "拉板前端的軟爪缸",
      "to": "JB1B",
      "gland": null,
      "color": "signal",
      "via": "拉板內 → CH4 → 升降台框 → JB1B",
      "carrier": true
    },
    {
      "name": "軟爪氣管 Ø4 × 2",
      "from": "JB1B 的軟爪閥",
      "to": "拉板前端的軟爪缸",
      "gland": null,
      "color": "air",
      "via": "JB1B → CH4 → 拉板內",
      "carrier": true
    },
    {
      "name": "防墜爪位置 × 2、防墜銷位置 × 2",
      "from": "升降台框、升降塔立柱",
      "to": "SI1",
      "gland": "G5",
      "color": "signal",
      "via": "防墜爪：升降台框 → CH1 → VP1；防墜銷：立柱 → VP1。之後 → OT1 → FT1 → OT0 → G5（銷走 G4）",
      "carrier": true
    },
    {
      "name": "拉板軸極限與原點 × 3",
      "from": "拉板單元近接開關",
      "to": "D2",
      "gland": "G5",
      "color": "signal",
      "via": "升降台框 → CH1 → VP1 → OT1 → FT1 → OT0 → G5",
      "carrier": true
    },
    {
      "name": "A 站固定線：TSN、24 V × 2",
      "from": "MC1、CP1",
      "to": "JB1A",
      "gland": "G5",
      "color": "signal",
      "via": "G5 → OT0 → FT1 → OT1 → VP1 往下到 y 1100 → 托架穿過塔防護板 → JB1A",
      "carrier": false
    },
    {
      "name": "台車夾緊磁簧、台車在席、狀態燈",
      "from": "JB1A",
      "to": "台車定位座、台車口立柱",
      "gland": null,
      "color": "signal",
      "via": "JB1A → 塔防護板外側往下 → FD2（從擋塊 x 1205 後方橫過）→ 兩側夾緊缸與在席感測；狀態燈與復歸燈走 OT1 → FT1 → FT2 → 台車口 +Z 側柱",
      "carrier": false
    },
    {
      "name": "B 站動力：V2～V4",
      "from": "V2、V3、V4",
      "to": "減速馬達 × 3（x 2650、3600、4550）",
      "gland": "G6",
      "color": "power",
      "via": "G6 → OT0 → FT1 → OT1 → VP7 → OT2 → VP2 → FT3 → VP3 → ST1 → 各馬達接線盒",
      "carrier": false,
      "wire": "14 AWG"
    },
    {
      "name": "B 站訊號：TSN、24 V × 2",
      "from": "JB1A（TSN）、CP1",
      "to": "JB2",
      "gland": "G7",
      "color": "signal",
      "via": "TSN：JB1A → VP1 → VP7 → OT2；24 V：G7 → OT0 → FT1 → OT1 → VP7 → OT2 → VP2 → FT3 → VP3 往下到 y 620 → JB2",
      "carrier": false
    },
    {
      "name": "B1 相機 GigE（PoE）",
      "from": "IPC1 的 PoE 網卡",
      "to": "CAM1",
      "gland": "G7",
      "color": "signal",
      "via": "G7 → 同上到 VP3 頂 → B1 門架橫樑 → 感測橫樑 → CAM1；總長約 16 m，低於 Cat6A 100 m",
      "carrier": false
    },
    {
      "name": "讀碼器、條形光、離子風棒",
      "from": "SW1、CP2、JB2",
      "to": "BCR1、LGT1、ION1",
      "gland": "G7",
      "color": "signal",
      "via": "讀碼器網路與 24 V 和 CAM1 同路徑；條形光與離子風棒：JB2 → VP3 → B1 門架橫樑 → 感測橫樑與現有的條形光吊桿",
      "carrier": false
    },
    {
      "name": "B 站感測與閥",
      "from": "JB2、VB2",
      "to": "止擋、置中、開把手、釋放鈕、B2 頂升",
      "gland": null,
      "color": "signal",
      "via": "JB2 → ST1 → 各機構（輸送線腳內側固定）；開把手機構沿 B1 開把手橫樑",
      "carrier": false
    },
    {
      "name": "D 站：TSN、24 V × 2",
      "from": "JB2（TSN）、CP1",
      "to": "JB3",
      "gland": "G8",
      "color": "signal",
      "via": "24 V：G8 → OT0 → FT1（z 750 → x 2100 → z 1455，跨過 MD2 與 NG 門上方）→ VP5 → JB3；TSN：JB2 → VP3 → FT3 → VP2 → OT2 → VP7 → OT1 → FT1 → VP5 → JB3（約 12 m；機櫃高 2400，不能從機櫃口上方跨）",
      "carrier": false
    },
    {
      "name": "機櫃夾緊、在位、型別、雷射",
      "from": "JB3、VB3",
      "to": "機櫃座",
      "gland": null,
      "color": "signal",
      "via": "JB3 → FD3 → FD4 左右兩側 → 夾緊缸、光電、近接、雷射 × 3",
      "carrier": false
    },
    {
      "name": "NG 口在席、三色燈 TL2",
      "from": "JB3",
      "to": "NG 口機架",
      "gland": null,
      "color": "signal",
      "via": "JB3 → NG 口立柱 → 機架頂",
      "carrier": false
    },
    {
      "name": "機櫃口狀態燈與復歸燈",
      "from": "JB3",
      "to": "機櫃口 +Z 側柱（DO307、DO308）",
      "gland": null,
      "color": "signal",
      "via": "JB3 → VP5 → FT1 → 終點 (7455, 2027, 700) 往下 → 光柵 +Z 柱與急停柱",
      "carrier": false
    },
    {
      "name": "HMI 電源與網路、鑰匙開關、復歸與復歸燈、急停（HMI）",
      "from": "QF1、SW1、IO1、SI1",
      "to": "HMI1",
      "gland": "G10",
      "color": "signal",
      "via": "G10 → OT0 → FT1（x 2100 線）→ VP4 → 面板上緣以上收線 → 護管接 HMI 背面；鑰匙開關、復歸、急停進 SI1，復歸燈接 IO1",
      "carrier": false
    },
    {
      "name": "+Z 側安全：門鎖 2、3、開門請求（維修門 2、NG 門）、急停（維修門 2 旁、NG 門、機櫃口）、光柵 LC2 +Z 柱、復歸、預復歸 2",
      "from": "SI1、SQ1、IO1",
      "to": "MD2、NG 門、機櫃口、維修通道",
      "gland": "G10",
      "color": "signal",
      "via": "G10 → OT0 → FT1 → 各圍籬柱內往下",
      "carrier": false
    },
    {
      "name": "機櫃口區域掃描器 SC1、預復歸 3",
      "from": "SI1、CP1",
      "to": "SC1、PR3",
      "gland": "G10",
      "color": "signal",
      "via": "G10 → OT0 → FT1 → VP5 → FD3 → SC1；PR3：FT1 → 圍籬 +Z 側柱往下",
      "carrier": false
    },
    {
      "name": "氣源處理組：洩壓閥線圈 × 4、主閥位置 × 4、壓力開關 × 4、緩啟動閥",
      "from": "SI1、SQ1、IO1",
      "to": "FRL1",
      "gland": "G10",
      "color": "signal",
      "via": "G10 → OT0 → FT1（x 2100 線）→ 在 z 1000 中間柱處穿過圍籬到外側（−X 面）→ FRL1。安全輸出、安全輸入、一般訊號分開線束，不共芯",
      "carrier": false
    },
    {
      "name": "光柵 LC2 −Z 柱、該側在席感測",
      "from": "SI1、CP1",
      "to": "機櫃口 −Z 側柱",
      "gland": "G7",
      "color": "signal",
      "via": "G7 → OT0 → FT1 → OT1 → VP7 → OT2 → VP2 → FT3 往 x 大的方向 → x 7455 → 光柵柱（機櫃高 2400，不能從機櫃口上方跨過）",
      "carrier": false
    },
    {
      "name": "光柵 LC1 −Z 柱、該側在席感測",
      "from": "SI1、CP1",
      "to": "台車口 −Z 側柱",
      "gland": "G7",
      "color": "signal",
      "via": "G7 → OT0 → FT1 → OT1 → VP7 → OT2 → VP2 → FT3 往 x 小的方向 → x 60 → 光柵柱（台車高約 2310，不能從台車口上方跨過）",
      "carrier": false
    },
    {
      "name": "x＝0 側安全：門鎖 1、開門請求（維修門 1）、急停（台車口、維修空間）、光柵 LC1 +Z 柱、復歸、預復歸 1、手持致能",
      "from": "SI1、SQ1、IO1",
      "to": "MD1、台車口",
      "gland": "G11",
      "color": "signal",
      "via": "G11 → OT0 → FT1（z 750）→ FT2 → 圍籬柱與光柵 +Z 柱往下",
      "carrier": false
    },
    {
      "name": "急停（電控櫃門）",
      "from": "SI1",
      "to": "櫃門",
      "gland": null,
      "color": "signal",
      "via": "櫃內 → 門軸側護管",
      "carrier": false
    },
    {
      "name": "帳務系統網路",
      "from": "IPC1 第二張網卡",
      "to": "廠務網路（位置待確認）",
      "gland": "G12",
      "color": "signal",
      "via": "G12 → OT0 的 x 100 端 → 廠務（示意）；和設備網路分網段",
      "carrier": false
    },
    {
      "name": "櫃頂三色燈",
      "from": "IO1",
      "to": "TL1",
      "gland": "G13",
      "color": "signal",
      "via": "櫃內 → G13 → 燈座",
      "carrier": false
    },
    {
      "name": "A1 路氣源（A 站，換台車時洩壓）",
      "from": "FRL1",
      "to": "JB1B 閥（軟爪、防墜爪）",
      "gland": null,
      "color": "air",
      "via": "FRL1 → FT1 → OT1 → VP1 → CH1 → JB1B",
      "carrier": true
    },
    {
      "name": "A2 路氣源（B 站與夾具，全線停時洩壓）",
      "from": "FRL1",
      "to": "VB2、VI1 的 A2 段",
      "gland": null,
      "color": "air",
      "via": "B 站：FT1 → OT1 → VP7 → OT2 → VP2 → FT3 → VP3 → VB2；夾具：FD1 → CH2 → DP1 → VI1",
      "carrier": true
    },
    {
      "name": "B 路氣源（保壓）",
      "from": "FRL1",
      "to": "台車夾緊、B2 頂升、機櫃夾緊（VB3）、VI1 的 B 段",
      "gland": null,
      "color": "air",
      "via": "B 站與夾具和 A2 路同路徑；D 站：FT1 → VP5 → VB3；台車夾緊：FT1 → OT1 → JB1A → FD2",
      "carrier": true
    },
    {
      "name": "夾具氣管 Ø4 × 17",
      "from": "VI1",
      "to": "夾具各缸",
      "gland": null,
      "color": "air",
      "via": "前臂 → 手腕懸垂段 → 夾具本體；滑座上的缸 10 條走 CH3（−Z 側），其餘 7 條接本體上的缸",
      "carrier": true
    }
  ],
  "cameras": [
    {
      "id": "CAM1",
      "ref": "P-00132",
      "lensRef": "新元件：鏡頭 6 mm",
      "purpose": "B1 影像複判：兩支把手都開到底、機種 1U／2U（由頂面寬度的像素數分辨）、前緣位置、頂面標籤方向。看不到前面板正面",
      "sensor": [
        8.45,
        7.07
      ],
      "pixels": [
        2448,
        2048
      ],
      "focal": 6,
      "fnumber": 5.6,
      "workingDistance": 625,
      "fov": [
        880,
        764
      ],
      "resolution": 0.359,
      "altitudes": [
        {
          "name": "2U 頂面（y 869）",
          "wd": 625,
          "fov": [
            880,
            764
          ],
          "resolution": 0.359
        },
        {
          "name": "1U 頂面（y 824）",
          "wd": 671,
          "fov": [
            945,
            821
          ],
          "resolution": 0.386
        }
      ],
      "formula": "光軸斜 12°：工作距離 611 ÷ cos12°＝625 mm；沿 Z 視野＝8.45 ÷ 6 × 625＝880 mm；沿 X 從 2440 − 611 × tan42.5°＝1880 到 2440＋611 × tan18.5°＝2644，共 764 mm；像素＝880 ÷ 2448＝0.359 mm/px（畫面中心）",
      "at": [
        2440,
        1480,
        -1040
      ],
      "aim": "down，往 −X 斜 12°",
      "orientation": "照第一段：rotation.set(0, π/2, −12°, 'ZYX')；感光元件長邊沿世界 Z",
      "params": {
        "sensorW": 8.45,
        "sensorH": 7.07,
        "focal": 6,
        "body": 44,
        "lensD": 34,
        "lensL": 45,
        "ring": 0
      },
      "mount": "B1 感測橫樑的 −Z 面（第一段已做支架）；機身維持 44，正好貼到支架（z −1018）",
      "light": "LGT1 條形光 × 2（DO212、DO213），第一段已在 x 2440（z −950 ± 230），取像時點亮 50 ms（示意）",
      "trigger": "B1 止擋到位、開把手撥指抬起後，PLC 觸發 IPC1 取像（沿用第一段「B1 影像複判」那一步，不加時間）",
      "coverage": "兩支把手尖端（x 2173、z −1185 與 −715）、頂面標籤（x 2353～2387、z −890～−770）、前緣 x 2300 都在視野內，離邊界都超過 100 mm。看把手尖端的視線在開把手橫樑（x 2253～2333、y 1280～1320）的 +X 側通過，橫樑頂高度時離 45 mm。機種：頂面寬 485 mm 在 2U 是 1349 px、在 1U 是 1257 px，差 92 px。",
      "captures": [
        {
          "step": "B1 影像複判",
          "count": 1,
          "light": "LGT1",
          "marks": "兩支把手的 ROI（OK 綠／NG 紅）、頂面前緣線、機種 1U／2U、SN 讀碼結果；NG 案例標出沒開到底的那一側。標前面板方向（把手在前＋標籤朝向）",
          "title": "B1 複判相機 f6 · 視野 880×764 mm · 把手 2/2 全開"
        }
      ],
      "idle": "沒有伺服器時顯示空滾筒，狀態「等待」，不疊圖",
      "label": "疊圖都是模擬，標「SIM／示意」",
      "notCovered": "前面板是朝 −X 的垂直面，相機看不到。已拍板：設備只確認前面板方向（把手位置＋頂面標籤），外觀由上游或人工負責，不加相機"
    },
    {
      "id": "CAM2",
      "ref": "P-00132",
      "lensRef": "P-00133",
      "purpose": "夾具相機：① 上機前讀層號標籤（層位辨識）② 拉出中軌、放開拉鉤後，看 +Z 側中軌前端的 Y、Z 偏差（示意）。插入起點看不到中軌，不取像",
      "sensor": [
        8.45,
        7.07
      ],
      "pixels": [
        2448,
        2048
      ],
      "focal": 8,
      "fnumber": 8,
      "workingDistance": 427,
      "fov": [
        377,
        451
      ],
      "resolution": 0.184,
      "altitudes": [
        {
          "name": "拉鉤位（TCP x 5668）看層號標籤",
          "wd": 427,
          "fov": [
            377,
            451
          ],
          "resolution": 0.184
        },
        {
          "name": "放開拉鉤（TCP x 5068）看 +Z 側中軌前端（x 5400）",
          "wd": 427,
          "fov": [
            377,
            451
          ],
          "resolution": 0.184
        }
      ],
      "formula": "水平 7.07 ÷ 8 × 427＝377 mm、垂直 8.45 ÷ 8 × 427＝451 mm、0.184 mm/px",
      "at": [
        -95,
        200,
        225
      ],
      "atFrame": "夾具座標 G（位置沿用第一段）",
      "aim": "+X（朝機櫃）",
      "orientation": "相機 root 的本地軸 X ＝世界 +Z、Y ＝世界 −X、Z ＝世界 −Y（makeBasis）：光軸朝 +X，影像上＝世界 +Y、右＝世界 +Z，直式、寬高比 0.837。fieldOfView(427) 回傳 [377, 451]（用 core 的相機模型驗過）",
      "params": {
        "sensorW": 7.07,
        "sensorH": 8.45,
        "focal": 8,
        "body": 40,
        "lensD": 28,
        "lensL": 30,
        "ring": 0
      },
      "mount": "夾具本體 +Z 側，現有支架",
      "light": "LGT2 白光條形光 100 mm，取像時點亮",
      "trigger": "① 拉鉤位停穩（C 拉鉤勾住中軌那一步）② 放開拉鉤後停 0.5 s（C 放開拉鉤、確認中軌伸出量），沿用第一段的停留，不加時間。例外：第一台上 L9，中軌開場就已拉出，沒有①②這兩步",
      "coverage": "① 層號標籤 36 × 16 mm → 196 × 87 px，讀得到；標籤中心離光軸 z 42 mm、y −166 mm，垂直半視野 225 mm，在視野內。② +Z 側中軌前端離光軸 z 23.5 mm、y −200 mm，中軌下緣 −217 mm，離視野邊 8 mm。景深：f/8、容許模糊 6.9 µm（2 px）、超焦距約 1167 mm，對焦 427 mm 時 314～669 mm 都清楚。",
      "needs": "層號標籤要貼在 +Z 側前立柱（第一段只貼 −Z 側）：在 −Z 側時和鏡頭差 492 mm，拉鉤位（半視野 225 mm）看不到；在插入起點看（距離約 1595 mm、0.69 mm/px）只有 52 px，太少。兩側都貼就不用改原本的外觀。",
      "captures": [
        {
          "step": "拉鉤位：層位辨識",
          "count": 1,
          "light": "LGT2",
          "marks": "只框光軸下方 166 mm 的那一個標籤（目標層），畫面裡另外三層的標籤不框；標讀到的層號、和目標層比對（一致才准動作：上機定位互鎖）",
          "title": "夾具相機 f8 · 視野 377×451 mm · 層位 Lnn 一致"
        },
        {
          "step": "C 放開拉鉤、確認中軌伸出量",
          "count": 1,
          "light": "LGT2",
          "marks": "+Z 側中軌前端框、dy／dz（示意）；−Z 側只顯示雷射伸出量",
          "title": "夾具相機 f8 · 視野 377×451 mm · 中軌 +Z 側"
        }
      ],
      "idle": "移動中與插入中顯示即時畫面、不疊圖；「中軌量測與對位補償」那一步只顯示雷射數值",
      "label": "疊圖都是模擬，標「SIM／示意」",
      "occlusion": "用夾具模型射線檢查過（滑座伸出、側夾張開、撥爪外退、拉鉤抬起，1U 與 2U）：+Z 側中軌 30/30、標籤 9/9 都看得到。插入起點看不到：−Z 側被手上的伺服器擋住、+Z 側被抬起的鉤指擋住。−Z 側中軌離光軸 473.5 mm，超出視野；要看就要在 Z −225 再加一台相機（重量只剩 0.15 kg，先不加）",
      "firstUnit": "第一台（L9）：子畫面顯示「L9：開場前已辨識（示意）」；互鎖示意改用 1.5 s 的「機櫃前緣雷射量測、層位識別」那一步。中軌的相機量測與伸出量用開場前的值（示意）"
    }
  ],
  "views": [
    {
      "id": "electrical",
      "label": "電盤配線",
      "eye": [
        250,
        1450,
        3000
      ],
      "target": [
        550,
        1000,
        1150
      ],
      "note": "進入時打開櫃門（setElectricalCutaway）；櫃門朝 +Z，前面沒有遮擋"
    },
    {
      "id": "cable-a",
      "label": "A 站拖鏈",
      "eye": [
        3200,
        2300,
        900
      ],
      "target": [
        1800,
        1300,
        -590
      ],
      "note": "看升降拖鏈 CH1、橋架 OT1、升降塔線槽；塔防護板用透明網板才看得到拖鏈"
    },
    {
      "id": "cable-rail",
      "label": "地軌拖鏈",
      "eye": [
        4300,
        1300,
        1400
      ],
      "target": [
        3000,
        200,
        420
      ],
      "note": "看 CH2 與地面線槽 FD1"
    },
    {
      "id": "gripper-io",
      "label": "夾具與前臂 I/O",
      "eye": "focus",
      "target": "focusTarget 上方 300 mm",
      "note": "沿用第一段的追焦，抬高看 JB4、JB5、VI1 與管線"
    }
  ],
  "verify": {
    "cablesObstacles": "手臂各連桿與夾具、地軌滑座、升降台與拉板、伺服器、台車、機櫃、輸送線與 B1 機構、NG 口、圍籬、電控櫃外殼（不含線材本身）",
    "interval": 0.2,
    "extra": [
      "CH2 迴圈、移動端托架和手臂底座板、J1 轉座",
      "CH3 兩條小拖鏈和手腕、側夾臂",
      "CH3 固定端托架和夾具本體的氣管（gripper air hose）：+Z 側從托架缺口通過，離 3.3 mm",
      "JB4、JB5 和前臂、手腕、楔形轉接座、機櫃上層",
      "夾具最高點（L18 插入）≤ 2600",
      "CAM1 的視線不被開把手橫樑、讀碼器、條形光擋住；CAM2 的兩個取像位置用射線查遮擋",
      "線槽 FD2、FD4、VP3 與新位置的 HMI：Type A、Type B 各跑一次 scene",
      "CH4 收線與拉板、軟爪、承接台；CH5 收線與支撐梁、B2 支撐條、手腕",
      "把手齊平感測與關把手 0～100° 的掃掠（1U、2U）",
      "區域掃描器 SC1、側擋板 SG1 和夾具、機櫃推入路徑、掃描視野",
      "OT2、VP7、VP2、VP3、FD1、FRL1 的新位置：整段時間和升降台、手臂、圍籬比對；FT1 與 FT2、FD3 與 FD4 的交接處端點對齊，不重疊",
      "排程指紋：每次改完和第一段比對（見 fingerprint）"
    ]
  },
  "power": {
    "supply": "3φ 200～230 V 60 Hz（設備進線統一；現場是 380 或 480 V 時在設備外加變壓器）",
    "acVA": [
      {
        "name": "手臂控制器（含地軌）上限：40 A 斷路器反推",
        "va": 15200,
        "basis": "示意"
      },
      {
        "name": "升降伺服 MR-J5 2 kW",
        "va": 3500,
        "basis": "電源設備容量"
      },
      {
        "name": "拉板伺服 400 W",
        "va": 900,
        "basis": "電源設備容量"
      },
      {
        "name": "承接台變頻器 FR-E820-0015：3.0 A",
        "va": 1143,
        "basis": "原廠輸入電流"
      },
      {
        "name": "滾筒變頻器 FR-E820-0030 × 3：5.1 A × 3",
        "va": 5830,
        "basis": "原廠輸入電流"
      },
      {
        "name": "PLC 電源 R61P",
        "va": 130,
        "basis": "原廠最大輸入"
      },
      {
        "name": "HMI 15 吋",
        "va": 140,
        "basis": "原廠最大"
      },
      {
        "name": "視覺電腦＋螢幕（含相機 PoE）",
        "va": 400,
        "basis": "示意"
      },
      {
        "name": "櫃內散熱",
        "va": 375,
        "basis": "示意"
      },
      {
        "name": "照明與維修插座",
        "va": 200,
        "basis": "示意"
      },
      {
        "name": "24 V 電源輸入：400.0 W ÷ 0.9 ÷ 0.95",
        "va": 468,
        "basis": "效率、功因示意"
      }
    ],
    "dcW": {
      "PS1": {
        "items": [
          [
            "安全光柵 2 口 × 2 段（4 段）",
            14.8
          ],
          [
            "門鎖 3 個",
            10.2
          ],
          [
            "光電、近接、壓力開關 41 顆（含預留不裝的 1 顆，當上限）",
            24.6
          ],
          [
            "輸入迴路 166 點",
            29.9
          ],
          [
            "遠端、安全、IO-Link 模組 23 台 × 3 W（示意）",
            69
          ],
          [
            "交換器",
            15
          ],
          [
            "雷射位移計 6 支",
            12
          ],
          [
            "位置雷射 4 支",
            6
          ],
          [
            "荷重元與浮動位移放大器",
            8
          ],
          [
            "區域安全掃描器 1 台（示意）",
            8
          ]
        ],
        "watts": 197.5,
        "amps": 8.2,
        "capacityW": 240,
        "load": "82%"
      },
      "PS2": {
        "items": [
          [
            "電磁閥 28 個 × 3 W（含預留不裝的 2 個，當上限）",
            84
          ],
          [
            "離子風棒",
            12
          ],
          [
            "B1 條形光 2 支",
            20
          ],
          [
            "夾具條形光",
            5
          ],
          [
            "三色燈 2 組",
            12
          ],
          [
            "按鈕燈與狀態燈 5 個",
            2.5
          ],
          [
            "讀碼器",
            18
          ],
          [
            "接觸器線圈 KM1、KM2（示意）",
            14
          ]
        ],
        "watts": 167.5,
        "amps": 7,
        "capacityW": 240,
        "load": "70%"
      },
      "PS3": {
        "items": [
          [
            "升降煞車（示意，依馬達型號）",
            35
          ]
        ],
        "watts": 35,
        "amps": 1.5,
        "capacityW": 75,
        "load": "47%"
      },
      "unlockPeak": {
        "note": "3 個門鎖同時解鎖，本體耗電由每個 3.4 W 增到最大 10.5 W、約 0.2 s，加在 PS1",
        "watts": 218.8,
        "amps": 9.1,
        "load": "91%"
      }
    },
    "total": {
      "maxVA": 28286,
      "estimateVA": 22986,
      "estimateNote": "手臂改用型錄 7.0 kVA＋地軌 2.3 kW ÷ 0.8＝2.9 kVA＝9.9 kVA（示意）",
      "amps220": 74.2,
      "amps208": 78.5,
      "ampsEstimate220": 60.3,
      "othersVA": 13086,
      "othersAmps": 34.3,
      "main": "最大分支 QF4 40 A＋其餘負載 13086 VA ÷（√3 × 220 V）＝34.3 A，合計 74.3 A 是上限（NEC 670.4(C)）→ 3P 70 A；估計負載 60.3 A 在 70 A 內。70 A 可用的條件是手臂含地軌滿載電流 ≤ 35.7 A（220 V，13.6 kVA）或 ≤ 33.7 A（208 V，12.1 kVA）；超過時先把其餘負載改用實際電流重算，上游 40 A 的條件下不能直接換 80 A。NACHI 給滿載電流後定案",
      "transformer": "30 kVA：上限 94%、估計 77%；滿載一次側 480 V 36.1 A、380 V 45.6 A。NACHI 含地軌的容量 ≤ 13.9 kVA 時使用率 ≤ 90%，超過就改 45 kVA",
      "armLimit": {
        "mainBreaker": "70 A",
        "at220": {
          "amps": 35.7,
          "kVA": 13.6
        },
        "at208": {
          "amps": 33.7,
          "kVA": 12.1
        },
        "note": "超過這個值，主斷路器比變壓器先不夠（變壓器的門檻是 13.9 kVA）"
      }
    },
    "dcBranches": [
      {
        "cp": "CP1",
        "no": 1,
        "name": "主櫃 I/O 與安全模組、升降與拉板極限",
        "watts": 27.2,
        "amps": 1.1,
        "set": 2,
        "loads": [
          "IO1",
          "SI1",
          "SQ1"
        ]
      },
      {
        "cp": "CP1",
        "no": 2,
        "name": "安全感測：光柵 4 段、門鎖 3 個、區域安全掃描器、急停與安全輸入；安全輸出模組 SQ1-3（門鎖解鎖）的輸出電源",
        "watts": 50.2,
        "amps": 2.1,
        "set": 4,
        "note": "門鎖同時解鎖的瞬間再加 21.3 W，到 3.0 A；4 A × 24 V＝96 VA，在 Class 2 的 100 VA 內",
        "loads": [
          "SI1",
          "SQ1"
        ]
      },
      {
        "cp": "CP1",
        "no": 3,
        "name": "A 站 JB1A、JB1B",
        "watts": 17.1,
        "amps": 0.7,
        "set": 2,
        "loads": [
          "JB1A",
          "JB1B"
        ]
      },
      {
        "cp": "CP1",
        "no": 4,
        "name": "B 站 JB2",
        "watts": 15.2,
        "amps": 0.6,
        "set": 2,
        "loads": [
          "JB2"
        ]
      },
      {
        "cp": "CP1",
        "no": 5,
        "name": "D 站 JB3",
        "watts": 21.5,
        "amps": 0.9,
        "set": 2,
        "loads": [
          "JB3"
        ]
      },
      {
        "cp": "CP1",
        "no": 6,
        "name": "前臂 JB4 與夾具 JB5",
        "watts": 51.3,
        "amps": 2.1,
        "set": 4,
        "loads": [
          "JB4",
          "JB5"
        ]
      },
      {
        "cp": "CP1",
        "no": 7,
        "name": "交換器 SW1",
        "watts": 15,
        "amps": 0.6,
        "set": 2,
        "loads": [
          "SW1"
        ]
      },
      {
        "cp": "CP1",
        "no": 8,
        "name": "備用",
        "loads": []
      },
      {
        "cp": "CP2",
        "no": 1,
        "name": "A 站閥 3 個、狀態燈與復歸燈",
        "watts": 10,
        "amps": 0.4,
        "set": 1,
        "loads": [
          "JB1A",
          "JB1B"
        ]
      },
      {
        "cp": "CP2",
        "no": 2,
        "name": "B 站閥 9 個（實裝 8）、離子風棒、條形光 2 支",
        "watts": 59,
        "amps": 2.5,
        "set": 4,
        "loads": [
          "VB2",
          "ION1",
          "LGT1"
        ]
      },
      {
        "cp": "CP2",
        "no": 3,
        "name": "D 站閥 2 個（實裝 1）、NG 口三色燈、狀態燈與復歸燈",
        "watts": 13,
        "amps": 0.5,
        "set": 2,
        "loads": [
          "VB3",
          "TL2"
        ]
      },
      {
        "cp": "CP2",
        "no": 4,
        "name": "前臂閥島 9 個、夾具條形光",
        "watts": 32,
        "amps": 1.3,
        "set": 2,
        "loads": [
          "VI1",
          "LGT2"
        ]
      },
      {
        "cp": "CP2",
        "no": 5,
        "name": "主櫃三色燈、緩啟動閥、洩壓閥 4 個線圈、HMI 復歸燈、接觸器線圈；安全輸出模組 SQ1-1、SQ1-2 的輸出電源",
        "watts": 35.5,
        "amps": 1.5,
        "set": 3,
        "note": "STO 與手臂安全端子的輸入電流很小、沒有計入，選型時核對。PS2 失電時 STO 與洩壓都往安全側動作",
        "loads": [
          "SQ1",
          "FRL1",
          "TL1",
          "KM1",
          "KM2"
        ]
      },
      {
        "cp": "CP2",
        "no": 6,
        "name": "讀碼器 BCR1",
        "watts": 18,
        "amps": 0.8,
        "set": 2,
        "loads": [
          "BCR1"
        ]
      },
      {
        "cp": "CP2",
        "no": 7,
        "name": "預留給 D1、D2 的介面 24 V（耗電查型錄後決定，也可以改列 PS1）",
        "loads": []
      },
      {
        "cp": "CP2",
        "no": 8,
        "name": "備用",
        "loads": []
      }
    ],
    "branches": [
      {
        "id": "QS1",
        "load": "總電源",
        "amps": 74.2,
        "breaker": "3P 70 A",
        "wire": "4 AWG",
        "loads": [
          "SPD1",
          "QF1",
          "QF2",
          "QF3",
          "QF4",
          "QF5",
          "QF6",
          "QF7",
          "QF8",
          "QF9"
        ]
      },
      {
        "id": "QF4",
        "load": "RC1 手臂控制器（含地軌）",
        "amps": 40,
        "breaker": "3P 40 A",
        "wire": "8 AWG",
        "loads": [
          "RC1"
        ]
      },
      {
        "id": "QF2",
        "load": "D1 升降伺服",
        "amps": 10.5,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "KM1",
          "D1"
        ]
      },
      {
        "id": "QF6",
        "load": "D2 拉板伺服",
        "amps": 2.6,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "KM2",
          "D2"
        ]
      },
      {
        "id": "QF5",
        "load": "V1",
        "amps": 3,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "V1"
        ]
      },
      {
        "id": "QF7",
        "load": "V2",
        "amps": 5.1,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "V2"
        ]
      },
      {
        "id": "QF8",
        "load": "V3",
        "amps": 5.1,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "V3"
        ]
      },
      {
        "id": "QF9",
        "load": "V4",
        "amps": 5.1,
        "breaker": "3P 15 A",
        "wire": "14 AWG",
        "loads": [
          "V4"
        ]
      },
      {
        "id": "QF1",
        "load": "PS1～PS3、PLC、HMI",
        "amps": 3.4,
        "breaker": "2P 10 A",
        "wire": "14 AWG",
        "loads": [
          "PS1",
          "PS2",
          "PS3",
          "PLC1",
          "HMI1"
        ]
      },
      {
        "id": "QF3",
        "load": "視覺電腦、散熱、照明",
        "amps": 4.4,
        "breaker": "2P 10 A",
        "wire": "14 AWG",
        "loads": [
          "IPC1"
        ]
      }
    ],
    "wireNote": "線徑以銅線 75 °C 起算，示意，待盤廠確認。",
    "voltageDrop": {
      "path": "CP1 第 6 路 → JB4",
      "lengthM": 16,
      "wire": "14 AWG",
      "amps": 2.1,
      "dropV": 0.57,
      "percent": 2.4,
      "note": "單程 16 m、8.29 Ω/km（示意）"
    },
    "sccr": {
      "target": "盤體 SCCR 目標 10 kA（待確認）",
      "items": [
        [
          "QF5、QF7～QF9＋FR-E820",
          "10 kA（用斷路器）；改用 Class J／T／CC 保險絲是 31 kA"
        ],
        [
          "QF2、QF6＋MR-J5",
          "14 kA（NF50-SVFU-15A 配套；-RJ 待確認）"
        ],
        [
          "QS1、QF1、QF3、QF4、KM1、KM2",
          "選 ≥ 10 kA（型號待選）"
        ]
      ],
      "note": "有 TR1 時，二次側最大短路電流約 78.7 A ÷ 4%＝2.0 kA（阻抗 4% 示意），低於 10 kA。直接接 208 V 時要先問廠務可用短路電流。",
      "ground": "TR1 二次側 220Y/127 V，中性點直接接地（對地 127 V，NEC 要求接地；條文待核對），接地導體接回設備接地排。"
    },
    "common0V": "PS1、PS2 的 0 V 在主櫃共接，安全輸出才有共同回路；接地點只留一處。PS3（煞車專用）照驅動器手冊接"
  },
  "electrical": {
    "robot": "NACHI SRA166／FD18 或 FD20（待原廠）＋地軌第 7 軸",
    "control": "PLC1：Mitsubishi MELSEC iQ-R 安全 CPU（R08SFCPU-SET）＋RD78G4；基座 R312B",
    "links": [
      {
        "from": "廠務 3φ（TR1 選配）",
        "to": "QS1 → QF1～QF9",
        "signals": "3φ 200～230 V 60 Hz＋PE",
        "medium": "動力",
        "refs": []
      },
      {
        "from": "MC1（TSN 主站，P1 線）",
        "to": "D1 → D2 → V1 → V2 → V3 → V4",
        "signals": "位置／速度命令、實際值、扭矩、異常；D1、D2 的安全子功能全部走這條網路（STO、SS1、SOS、SLS、SLT 命令與狀態；SBC 只有 D1）。整網設 100 Mbps，所以變頻器可以直接串在後面",
        "medium": "CC-Link IE TSN（櫃內）",
        "refs": [
          "MC-SERVO-01",
          "MC-SERVO-02",
          "MC-NET-13",
          "MC-NET-14",
          "MC-NET-15",
          "MC-NET-16",
          "MC-SAFE_DO-01",
          "MC-SAFE_DO-02",
          "MC-SAFE_DO-03",
          "MC-SAFE_DO-04",
          "MC-SAFE_DI-32",
          "MC-SAFE_DI-33"
        ]
      },
      {
        "from": "MC1（TSN 主站，P2 線）",
        "to": "JB1A → JB1B → JB2 → JB3 → JB4 → JB5",
        "signals": "遠端 I/O；夾具排最後，拖鏈裡的線斷掉只掉前臂與夾具",
        "medium": "CC-Link IE TSN（現場）",
        "refs": []
      },
      {
        "from": "GF1",
        "to": "RC1（PLC → 手臂）",
        "signals": "啟動／停止／復歸、動作編號、機種與機櫃型別、目標層、夾持偏差、中軌補償、機櫃補償、B2 有料與下降、上機互鎖、NG 許可、夾具動作完成（含浮動已釋放／已鎖回）、力門檻與速度",
        "medium": "CC-Link IE Field（主案，尚未成立：等 NACHI 書面確認板卡型號與點數，之前不採購）",
        "refs": [
          "RC-NET-01",
          "RC-NET-02",
          "RC-NET-03",
          "RC-NET-04",
          "RC-NET-05",
          "RC-NET-06",
          "RC-NET-07",
          "RC-NET-08",
          "RC-NET-09",
          "RC-NET-10",
          "RC-NET-11",
          "RC-NET-12",
          "RC-NET-13"
        ]
      },
      {
        "from": "RC1",
        "to": "GF1（手臂 → PLC）",
        "signals": "準備完成、執行中／完成／異常碼、夾具動作請求（滑座、支撐梁、側夾、撥爪、拉鉤、關把手兩段、浮動釋放／鎖定）、已離開 B2、目前位置、插入階段碼（300 收支撐梁、500 先放撥爪再張開側夾、1000 收托板）、過壓與碰撞、在安全位（非安全訊號，只用來決定什麼時候斷開防護停止）",
        "medium": "CC-Link IE Field",
        "refs": [
          "RC-NET-14",
          "RC-NET-15",
          "RC-NET-16",
          "RC-NET-17",
          "RC-NET-18",
          "RC-NET-19",
          "RC-NET-20",
          "RC-NET-21"
        ]
      },
      {
        "from": "RC1",
        "to": "SRA166 J1～J6、地軌 E7",
        "signals": "伺服動力、編碼器、煞車；地軌是控制器的附加軸，和手臂協調",
        "medium": "NACHI 原廠線束",
        "refs": [
          "RC-SERVO-01",
          "RC-SERVO-02"
        ]
      },
      {
        "from": "SQ1",
        "to": "RC1 安全端子",
        "signals": "外部急停（DO708、DO709）、防護停止（DO710、DO711），各雙通道",
        "medium": "硬接線（不走現場匯流排）",
        "refs": []
      },
      {
        "from": "RC1 安全端子",
        "to": "SI1",
        "signals": "控制器與教導器急停狀態（DI727、DI728）、手臂已防護停止且伺服動力已切斷（DI729、DI730），各雙通道",
        "medium": "硬接線（標準端子有沒有待 NACHI 確認）",
        "refs": []
      },
      {
        "from": "SQ1",
        "to": "V1 的 STO、V2～V4 的 STO；FRL1 洩壓閥 A1、A2；門鎖 1～3",
        "signals": "STO × 2 組、洩壓 × 2 組，都是雙通道；門鎖解鎖 3 點",
        "medium": "硬接線",
        "refs": []
      },
      {
        "from": "SI1",
        "to": "急停 × 7、光柵 × 2、門鎖 × 3、機櫃口區域掃描器 SC1、在席 × 4、復歸 × 3、預復歸 × 3、手持致能、模式鑰匙、防墜爪與防墜銷、B 路低壓開關、回授 × 10（STO 2、煞車繼電器 2、殘壓 2、主閥位置 4）",
        "signals": "雙通道；回授走單點",
        "medium": "硬接線",
        "refs": []
      },
      {
        "from": "D1（SBC 輸出 A、B）",
        "to": "KB1、KB2 線圈",
        "signals": "安全煞車控制雙通道；KB1、KB2 的接點串聯切斷煞車，各自回授 SI1",
        "medium": "硬接線",
        "refs": []
      },
      {
        "from": "PS3",
        "to": "KB1、KB2 接點 → 升降馬達煞車",
        "signals": "煞車專用 24 V，線圈並接突波吸收",
        "medium": "硬接線",
        "refs": []
      },
      {
        "from": "QF2、QF6",
        "to": "KM1、KM2 → D1、D2 的 L1／L2／L3",
        "signals": "伺服主回路；線圈由 IO1 輸出和驅動器 ALM 接點串接控制",
        "medium": "動力",
        "refs": []
      },
      {
        "from": "PLC1 內建 Ethernet → SW1",
        "to": "HMI1",
        "signals": "操作、配方、警報、NG 紀錄",
        "medium": "Ethernet",
        "refs": [
          "MC-NET-12"
        ]
      },
      {
        "from": "SW1",
        "to": "BCR1",
        "signals": "觸發、SN 字串、讀取結果",
        "medium": "Ethernet",
        "refs": [
          "RB-NET-01",
          "RB-NET-02"
        ]
      },
      {
        "from": "SW1",
        "to": "IPC1",
        "signals": "複判觸發與機種、複判結果、層位與中軌辨識觸發、判讀結果、帳務資料轉交",
        "medium": "Ethernet（SLMP 或 TCP，待定）",
        "refs": [
          "MC-NET-08",
          "MC-NET-09",
          "MC-NET-10",
          "MC-NET-11"
        ]
      },
      {
        "from": "IPC1（PoE 網卡）",
        "to": "CAM1、CAM2",
        "signals": "影像、供電",
        "medium": "GigE PoE",
        "refs": [
          "RB-NET-03",
          "RG-NET-01"
        ]
      },
      {
        "from": "IPC1（第二張網卡）",
        "to": "帳務系統",
        "signals": "心跳、SN 上傳、SN 判定、上機計畫、上機完成、NG 回報、機櫃識別；心跳逾時＝不放行",
        "medium": "Ethernet 獨立網段（通訊方式由對方確認）",
        "refs": [
          "MC-NET-01",
          "MC-NET-02",
          "MC-NET-03",
          "MC-NET-04",
          "MC-NET-05",
          "MC-NET-06",
          "MC-NET-07"
        ]
      }
    ],
    "handshake": [
      {
        "step": "取料",
        "plc": "動作編號、B2 有料、取料台已頂升",
        "robot": "到取料位 → 請求夾具動作（滑座伸、支撐梁伸、側夾、撥爪）",
        "done": "PLC 回覆到位 → 取料台下降 → 4 支雷射偏差送手臂 → 抬起 → 回報已離開 B2"
      },
      {
        "step": "插入",
        "plc": "目標層、機櫃型別、上機互鎖成立、中軌補償、力門檻；夾具動作完成回覆",
        "robot": "回報推入量與階段碼：300、500、1000 mm",
        "done": "300：收支撐梁 DO403 → DI405。500：先放撥爪 DO407、DO409 → DI411、DI413、DI414、DI416 都成立，才張開側夾 DO405 → DI407、DI409。1000：收托板 DO401 → DI401、DI403"
      },
      {
        "step": "浮動釋放與鎖回",
        "plc": "DO416 與 DI428、DI429 的結果",
        "robot": "請求釋放、請求鎖定",
        "done": "釋放：插入起點 1.5 s 內 DO416 ON，DI429 成立才推入。鎖回：推墊退離前面板之後、換層拉中軌之前 DO416 OFF，DI428 成立才准換層。NG 流程在尾端離開中軌、支撐梁收回那 1 s 內鎖回，DI428 成立才准橫移。AI404、AI405 超過 1.5 mm 停機只在釋放期間判斷"
      },
      {
        "step": "過壓",
        "plc": "—",
        "robot": "停住後回報過壓停止、NG 退回中",
        "done": "荷重元放大器比較輸出（正常導通、斷線即停）直接進手臂高速輸入，不等網路。過壓或插入 NG 旗標成立時禁止輸出 DO414；NG 拉出只動關把手第一段，用 DI424、DI427 確認勾住"
      },
      {
        "step": "關把手、鎖定確認",
        "plc": "夾具動作完成回覆、鎖定確認結果",
        "robot": "請求關把手第一段、第二段；推墊退離",
        "done": "① DI423、DI426 關到 0°。② 第二段退回 DO415，等 DI423、DI426 消失並穩定，DI430、DI431 仍成立（這時推墊不能動）。③ 推墊退離前 10 mm，AI410 變化 ≤ ±0.5 mm。三項都成立才算鎖定；任一項不成立就把把手重新打開，走 NG 退回"
      },
      {
        "step": "換層、拉中軌",
        "plc": "浮動已鎖回（DI428）、夾具動作完成回覆",
        "robot": "請求拉鉤放下、抬起",
        "done": "中軌伸出量到位（AI402、AI403）"
      },
      {
        "step": "送 NG",
        "plc": "NG 口目標層空、NG 門已鎖",
        "robot": "NG 退回中、完成",
        "done": "PLC 記錄 SN 與原因，送帳務系統"
      },
      {
        "step": "開 NG 門、換櫃",
        "plc": "請求退到安全位；收到在安全位後斷開 DO710、DO711",
        "robot": "在安全位（網路，非安全訊號）",
        "done": "DI729、DI730（已防護停止、伺服動力已切斷）成立 → NG 門 DO718 解鎖，或換櫃狀態燈 DO307 亮"
      },
      {
        "step": "開維修門",
        "plc": "請求停止；全線安全停止",
        "robot": "停在可停點",
        "done": "只要靜止確認（DI729、DI730），不必回安全位；其餘解鎖條件見 SF-03"
      }
    ],
    "safety": {
      "guards": "DL1 維修門 1、DL2 維修門 2、DL3 NG 門（附鎖定、失電上鎖、內側逃生釋放）；LC1 台車口、LC2 機櫃口光柵（各兩段串接，300～2400）；SC1 機櫃口區域安全掃描器；ES1～ES7 急停：全部雙通道進 SI1",
      "functions": [
        {
          "id": "SF-01",
          "name": "急停",
          "trigger": "急停 ES1～ES7、手臂控制器與教導器的急停",
          "zone": "全線",
          "reaction": "全線停；A1、A2 路洩壓，B 路保壓",
          "plr": "c，建議做到 d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI700",
            "DI701",
            "DI702",
            "DI703",
            "DI704",
            "DI705",
            "DI706",
            "DI707",
            "DI708",
            "DI709",
            "DI747",
            "DI748",
            "DI749",
            "DI750",
            "DI727",
            "DI728"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707",
            "DO708",
            "DO709",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI726"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）"
        },
        {
          "id": "SF-02",
          "name": "維修門連鎖",
          "trigger": "維修門 1、2 打開或未上鎖",
          "zone": "全線",
          "reaction": "自動模式：全線停，A1、A2 路洩壓。手動模式（DI740 成立、DI739 不成立）：門可以開著，手臂維持防護停止（教導時由教導器的致能接手），A、B 站照 SF-10",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI714",
            "DI715",
            "DI716",
            "DI717",
            "DI739",
            "DI740"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707",
            "DO710",
            "DO711",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724",
            "DI726"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）",
          "note": "維修門 1 用 DI724、維修門 2 用 DI726 復歸；復歸前先按區內預復歸（SF-18）"
        },
        {
          "id": "SF-03",
          "name": "維修門開門請求與解鎖",
          "trigger": "按維修門 1、2 的開門請求（DI006、DI007）",
          "zone": "全線",
          "reaction": "手臂停到可停點（等不到就逾時直接停）→ 全線停止：斷開手臂防護停止 DO710、DO711，D1、D2 停止，切 V1～V4 的 STO（DO721、DO722、DO704、DO705），升降抱煞後洩 A1、A2 路（DO719、DO720、DO706、DO707）→ 條件都成立才解鎖（DO716、DO717）：手臂已停止並切斷伺服動力（DI729、DI730）、D1 與 D2 的 STO（TSN 讀回）、V1 與 V2～V4 的 STO（DI735、DI733）、升降抱煞（DI737、DI738）且防墜爪卡入（DI741）或防墜銷插入（DI743）、A1 與 A2 殘壓已降（DI736、DI734）且四個主閥在排氣位（DI753～DI756）",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI729",
            "DI730",
            "DI733",
            "DI734",
            "DI735",
            "DI736",
            "DI737",
            "DI738",
            "DI741",
            "DI743",
            "DI753",
            "DI754",
            "DI755",
            "DI756"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707",
            "DO710",
            "DO711",
            "DO716",
            "DO717",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724",
            "DI726"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）；兩軸的 STO 狀態由 TSN 讀回",
          "standardIo": [
            "DI006",
            "DI007"
          ],
          "note": "停機由這一項負責，不等門打開才靠 SF-02。手臂只要靜止確認，不必在安全位。解鎖後就算門沒有打開，也要重新上鎖、照 SF-02 復歸（維修門 1 用 DI724、維修門 2 用 DI726）才恢復"
        },
        {
          "id": "SF-04",
          "name": "NG 門連鎖",
          "trigger": "請求開 NG 門；或 DI718、DI719 任一 OFF",
          "zone": "手臂、地軌",
          "reaction": "請求開門：手臂退到安全位（網路回報）→ 斷開 DO710、DO711 → DI729、DI730 成立 → DO718 解鎖。門鎖訊號任一消失：立即斷開 DO710、DO711。兩點都恢復並復歸之前不准恢復。防護停止連伺服動力一起切斷，不靠靜止監視；不做限區繼續動作（已拍板）",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI718",
            "DI719",
            "DI729",
            "DI730"
          ],
          "outputs": [
            "DO710",
            "DO711",
            "DO718"
          ],
          "reset": [
            "DI726"
          ],
          "network": "RC1 → PLC「在安全位」（非安全訊號）",
          "standardIo": [
            "DI008"
          ]
        },
        {
          "id": "SF-05",
          "name": "台車口光柵 LC1",
          "trigger": "光柵 LC1 遮斷、不在換車模式",
          "zone": "A 站",
          "reaction": "升降、拉板、承接台滾輪（V1）停，A1 路洩壓；手臂、滾筒線（V2～V4）與 A2 路照常。台車夾緊還沒到位時切掉夾緊輸出、改送鬆開；已夾緊的保持。光柵不能單獨保護拉板，拉板靠 SF-20。前提：內隔柵與塔面封板已裝，否則全線停",
          "plr": "d，避不開（P2）時為 e（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI710",
            "DI711"
          ],
          "outputs": [
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）",
          "standardIo": [
            "DO100",
            "DO101"
          ]
        },
        {
          "id": "SF-06",
          "name": "機櫃口光柵 LC2",
          "trigger": "光柵 LC2 遮斷、不在換櫃模式",
          "zone": "手臂、地軌",
          "reaction": "手臂、地軌防護停止並切斷伺服動力。機櫃夾緊還沒到位時切掉夾緊輸出、改送鬆開；已夾緊的保持。夾具的 A2 路要不要一起洩壓由風險評估決定",
          "plr": "d，避不開（P2）時為 e，但手臂控制器只到 d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI712",
            "DI713"
          ],
          "outputs": [
            "DO710",
            "DO711"
          ],
          "reset": [
            "DI725"
          ],
          "standardIo": [
            "DO300",
            "DO301"
          ]
        },
        {
          "id": "SF-07",
          "name": "換車／換櫃模式",
          "trigger": "HMI 選換車或換櫃（選了就進入模式並開始停機；放行條件見反應）",
          "zone": "換車＝A 站的升降、拉板（V1 照反應）；換櫃＝手臂、地軌",
          "reaction": "取代靜音。換車：D1 停止並抱煞、D2 停止、防墜爪卡入、A1 已洩壓就亮燈放行；V1 只准往 B1 轉，最後一台離開（DI111 OFF、DI113 清空）或逾時才切 STO，這段時間 LC1 遮斷不觸發 SF-05 的 V1 停止；手臂、滾筒線照常。換櫃：手臂退到安全位並防護停止才亮燈放行；區域掃描器內有人就不准復歸。恢復順序見 safety.restart",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1，之後保持切斷",
          "inputs": [
            "DI710",
            "DI711",
            "DI712",
            "DI713",
            "DI720",
            "DI721",
            "DI722",
            "DI723",
            "DI724",
            "DI725",
            "DI729",
            "DI730",
            "DI736",
            "DI737",
            "DI738",
            "DI741",
            "DI753",
            "DI754",
            "DI757",
            "DI758",
            "DI759"
          ],
          "outputs": [
            "DO710",
            "DO711",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724",
            "DI725"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）",
          "standardIo": [
            "DO105",
            "DO307",
            "DI111",
            "DI113"
          ],
          "note": "換車用 DI724、換櫃用 DI725 復歸"
        },
        {
          "id": "SF-08",
          "name": "手臂手動降速",
          "trigger": "手臂控制器切到教導模式",
          "zone": "手臂、地軌",
          "reaction": "TCP ≤ 250 mm/s，超速就停；由教導器的三段致能開關放行",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [],
          "outputs": [],
          "reset": [],
          "network": "RC1 控制器內建的安全速度監視與教導器致能，不經 PLC"
        },
        {
          "id": "SF-09",
          "name": "手臂區域監視（取消）",
          "trigger": "—",
          "zone": "—",
          "reaction": "已依拍板取消（不加購區域監視選配）。圍籬側與高度範圍靠 J1 機械限位、地軌端擋與風險評估；NG 門與換櫃用防護停止（SF-04、SF-07）",
          "plr": "—",
          "stopCategory": "—",
          "inputs": [],
          "outputs": [],
          "reset": [],
          "cancelled": true
        },
        {
          "id": "SF-10",
          "name": "手持致能開關",
          "trigger": "手動模式下，A、B 站的手持致能開關放開或壓死",
          "zone": "A、B 站",
          "reaction": "回到安全停止。按在中段才恢復 A1、A2 供氣、解除防墜爪，而且一次只放行選定的一個機構（含一個機構的閥輸出）。升降只有防墜銷收在停放座（DI744）時才准動；有人要進升降塔下方時一律插防墜銷、不准升降。速度：D1、D2 用 SLS ≤ 100 mm/s（示意）；V1～V4 只有 STO、沒有安全限速，只准寸動（待風險評估）",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI739",
            "DI740",
            "DI744",
            "DI745",
            "DI746"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [],
          "network": "D1、D2 走 TSN：SLS 限速、SS1、STO；D1 另有 SBC 抱煞",
          "note": "放開後重新按到中段並選定機構就能繼續，不必按復歸"
        },
        {
          "id": "SF-11",
          "name": "地軌同停",
          "trigger": "手臂任何停止；地軌超出 x 2400～3700",
          "zone": "地軌",
          "reaction": "地軌是手臂控制器的第 7 軸，和手臂同時停並切斷動力；剩餘能量由機械端擋吸收",
          "plr": "d（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI502",
            "DI503"
          ],
          "outputs": [
            "DO708",
            "DO709",
            "DO710",
            "DO711"
          ],
          "reset": [
            "DI726"
          ],
          "network": "RC1 控制器內建",
          "note": "DI502、DI503 是地軌極限開關，接手臂控制器，不是安全輸入"
        },
        {
          "id": "SF-12",
          "name": "升降防墜",
          "trigger": "停止、斷電、請求進入",
          "zone": "升降",
          "reaction": "SBC 抱煞；防墜爪彈簧卡入；人要進升降塔下方時插防墜銷。煞車定期測試",
          "plr": "c（煞車＋防墜爪＋定期測試）；待正式風險評估",
          "stopCategory": "0",
          "inputs": [
            "DI737",
            "DI738",
            "DI741",
            "DI742",
            "DI743",
            "DI744"
          ],
          "outputs": [
            "DO600",
            "DO601"
          ],
          "reset": [
            "DI724",
            "DI726"
          ],
          "network": "D1 走 TSN：SBC 命令與狀態",
          "standardIo": [
            "DO104"
          ],
          "note": "DO600、DO601 是驅動器 D1 的 SBC 輸出，推 KB1、KB2"
        },
        {
          "id": "SF-13",
          "name": "A 站與滾筒的驅動停止",
          "trigger": "SF-01、02、03、05、07、10、20 的停止命令",
          "zone": "全線（SF-01、02、03）、A 與 B 站（SF-10）、A 站（SF-05、07）或只有拉板（SF-20）",
          "reaction": "D1：SS1 減速 → SBC 抱煞 → 等煞車咬合 → STO；D2 沒有煞車：SS1 減速 → STO。兩軸都走 TSN；V1 與 V2～V4 分兩組硬接線 STO。換車模式時 V1 照 SF-07",
          "plr": "d（待正式風險評估）",
          "stopCategory": "D1、D2＝1；V1～V4＝0",
          "inputs": [
            "DI733",
            "DI735"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724",
            "DI726"
          ],
          "network": "D1 走 TSN：SS1 減速 → SBC 抱煞 → STO；D2 走 TSN：SS1 減速 → STO（沒有煞車）",
          "note": "DI733、DI735 是 STO 回授，用來監看；變頻器內建 STO 是 SIL 2／PL d"
        },
        {
          "id": "SF-14",
          "name": "保壓路低壓",
          "trigger": "B 路壓力低於設定（DI760）、斷電",
          "zone": "手臂、地軌（夾具由缸口的保持元件撐住）",
          "reaction": "手臂停在原位；托板、支撐梁、側夾由缸口的保持元件撐住",
          "plr": "c（待正式風險評估）",
          "stopCategory": "1",
          "inputs": [
            "DI760"
          ],
          "outputs": [
            "DO710",
            "DO711"
          ],
          "reset": [
            "DI726"
          ]
        },
        {
          "id": "SF-15",
          "name": "B 站與滾筒停止",
          "trigger": "SF-01、02、03、10 的停止命令",
          "zone": "B 站",
          "reaction": "V2～V4 切 STO；A2 路洩壓：置中與開把手退回、止擋升起；B2 頂升由 B 路保持",
          "plr": "c（待正式風險評估）",
          "stopCategory": "0",
          "inputs": [
            "DI733"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707"
          ],
          "reset": [
            "DI724",
            "DI726"
          ]
        },
        {
          "id": "SF-16",
          "name": "夾緊互鎖",
          "trigger": "夾緊未到位、光柵遮斷、手臂未停",
          "zone": "台車、機櫃夾緊",
          "reaction": "光柵遮斷時不准夾緊；夾緊途中遮斷立即切掉夾緊輸出、改送鬆開。手臂防護停止成立（DI729、DI730）才准鬆開機櫃夾緊；夾緊沒到位不准插入或拉出",
          "plr": "c（待正式風險評估）",
          "stopCategory": "—",
          "inputs": [
            "DI710",
            "DI711",
            "DI712",
            "DI713",
            "DI729",
            "DI730"
          ],
          "outputs": [
            "DO100",
            "DO101",
            "DO300",
            "DO301"
          ],
          "reset": [],
          "standardIo": [
            "DI100",
            "DI101",
            "DI102",
            "DI103",
            "DI300",
            "DI301",
            "DI302",
            "DI303",
            "DI304",
            "DI305",
            "DI306",
            "DI307"
          ],
          "note": "夾緊閥由一般輸出驅動；夾緊力與夾點間隙列入風險評估，必要時加安全型夾緊許可輸出（安全輸出還有備點）"
        },
        {
          "id": "SF-17",
          "name": "安全洩壓",
          "trigger": "SF-01、02、03、10 → A1 與 A2；SF-05、SF-07 的換車 → 只有 A1",
          "zone": "依觸發來源",
          "reaction": "雙通道認證閥洩壓。斷電後 T 秒內（待 SMC）主閥位置 × 2（A1：DI753、DI754；A2：DI755、DI756）與壓力開關（A1：DI736；A2：DI734）都要成立，任一不成立就鎖定故障、不准恢復供氣。恢復供氣前兩個主閥都要在排氣位，通電後都要離開排氣位，否則切斷兩個線圈。A1 路在升降抱煞成立之後才洩，避免升降還在動時防墜爪卡入",
          "plr": "d（待正式風險評估）",
          "stopCategory": "0",
          "inputs": [
            "DI734",
            "DI736",
            "DI753",
            "DI754",
            "DI755",
            "DI756"
          ],
          "outputs": [
            "DO706",
            "DO707",
            "DO719",
            "DO720"
          ],
          "reset": [
            "DI724",
            "DI726"
          ],
          "note": "復歸跟著觸發來源：台車口光柵、換車、維修門 1 用 DI724；急停、維修門 2 用 DI726。SF-10 放開致能的，重新按到中段就能恢復供氣"
        },
        {
          "id": "SF-18",
          "name": "復歸與再起動",
          "trigger": "任何安全停止之後",
          "zone": "全線",
          "reaction": "人進得去的區域先按區內預復歸，離開、關門後在限定時間內按區外復歸；復歸不會自動起動。恢復供氣前先照 pneumatics.softStart 處理雙線圈閥；插入途中停下的，撥爪照 pneumatics.restart 的順序復歸",
          "plr": "和被復歸的功能同級（待正式風險評估）",
          "stopCategory": "—",
          "inputs": [
            "DI724",
            "DI725",
            "DI726",
            "DI751",
            "DI752",
            "DI759"
          ],
          "outputs": [
            "DO704",
            "DO705",
            "DO706",
            "DO707",
            "DO708",
            "DO709",
            "DO710",
            "DO711",
            "DO719",
            "DO720",
            "DO721",
            "DO722"
          ],
          "reset": [
            "DI724",
            "DI725",
            "DI726"
          ],
          "note": "outputs 是復歸後才准恢復的輸出"
        },
        {
          "id": "SF-19",
          "name": "模式選擇",
          "trigger": "模式鑰匙開關",
          "zone": "全線",
          "reaction": "自動／手動兩點進 SI1 並互斥檢查；標準程式讀安全 CPU 的結果；切換不會自動起動",
          "plr": "d，待確認",
          "stopCategory": "1",
          "inputs": [
            "DI739",
            "DI740"
          ],
          "outputs": [],
          "reset": [
            "DI726"
          ],
          "note": "不直接推輸出，只決定 SF-02、SF-10 用哪一種反應"
        },
        {
          "id": "SF-20",
          "name": "拉板限力限速",
          "trigger": "D2 的扭矩或速度超過該方向的限值",
          "zone": "拉板",
          "reaction": "安全 CPU 依方向切換 SLT（限扭矩）、SLS（限速）兩組限值（伸出、拉回，數值待打樣實測）；超限就 SS1 減速 → STO。D2 沒有煞車，STO 後要能用手推開拉板",
          "plr": "d，待評估",
          "stopCategory": "1",
          "inputs": [],
          "outputs": [],
          "reset": [
            "DI724"
          ],
          "network": "D2 走 TSN：SLT、SLS、SS1、STO 的命令與狀態",
          "note": "台車口光柵離拉板尖端只有 162.5 mm，允許的停止時間 37 ms，光柵保護不了拉板，所以靠這一項"
        }
      ],
      "note": "plr 是用公開的風險圖推估的，全部待正式風險評估。stopCategory 是停止類別（0 直接切斷動力、1 先受控減速再切斷）。inputs、outputs、reset、standardIo 是 electrical.io 的 signal；network 是走 TSN 或手臂控制器內建的功能，沒有 I/O 點。光柵距離與反應時間的算式在 response 與 segment2.md 1.4。",
      "premise": "前提：台車區內隔柵（z −450、x 100～1200）與升降塔封板（朝手臂側、朝輸送線側，只留伺服器開口）已裝；3D 已經有。沒有裝的話，台車口有人時要全線停。",
      "lift": {
        "sequence": [
          "安全停止命令（TSN）",
          "SS1 減速到停止",
          "SBC 斷開 KB1、KB2，煞車抱住",
          "等煞車咬合（時間照馬達資料，待確認）",
          "STO",
          "洩 A1 路，防墜爪彈簧卡入"
        ],
        "pawl": {
          "drive": "單線圈閥 DO104、A1 路；通電且有氣才解除，斷電或斷氣由彈簧卡入",
          "release": "D1 啟用、KB1 與 KB2 吸合後才解除；DI742 確認解除到位，升降才准移動",
          "engage": "換車模式（A1 洩壓時）、請求進入、停機與斷電時卡入；每層的正常定位不動作，節拍不變",
          "open": "移動中斷電或斷氣時，彈簧會把爪推向棘齒；爪型要能在移動中卡入，衝擊力待機構設計確認"
        },
        "pin": "防墜銷人工插入，插入位（DI743）與停放位（DI744）各 1 點",
        "brakeTest": {
          "when": "每班一次、最久每 8 小時，以及請求進入升降塔之前",
          "torque": "1.3 倍負載（二手資料，待和馬達、煞車型錄核對）",
          "slip": "允許滑移量待確認",
          "steps": [
            "升降停在低位",
            "抱煞，伺服出測試扭矩",
            "看編碼器位移有沒有超過允許滑移量",
            "超過就警報、不准進入，也不准再跑自動"
          ]
        }
      },
      "response": {
        "chain": "光柵 20＋安全 PLC 40＋TSN 60＝120 ms（示意）",
        "lift": "光柵 x 36、升降口 x 1205，距離 1169：（1169 − 88）÷ 1600＝675 ms；最高層（1169 − 100）÷ 1600＝668 ms，扣 120 剩 548 ms 給機構減速",
        "rack": "光柵 x 7470、伺服器尾端 x 6900，距離 570，最高層：（570 − 100）÷ 1600＝294 ms，扣 120 剩 174 ms 給手臂停止",
        "open": "兩段光柵串接後的反應時間會變長，待 Keyence；每多 1 ms，餘裕就少 1 ms。沒有計入量測誤差與煞車磨耗的餘裕",
        "formula": "ISO 13855：S＝K × T＋C，反推 T＝（距離 − C）÷ K。距離 ≤ 500 mm 用 K＝2000 mm/s，超過用 1600。解析度 25 mm 時 C＝8 ×（25 − 14）＝88；危險點高、手能從光柵上方伸過去時用 100（光柵上緣 2400、危險點高 2400），取大的",
        "plate": "光柵 x 36、拉板尖端 x 198.5，距離 162.5：（162.5 − 88）÷ 2000＝37 ms，小於 120 ms，光柵保護不了，靠 SF-20"
      },
      "plate": {
        "out": "伸出方向（朝人）：負載小，限小扭矩、限速，限值待實測",
        "back": "拉回方向：設計拉力 250 N，高於手部準靜態限值約 140 N（二手資料，待核對），另訂限值並實測，防夾帶",
        "fallback": "實測超過限值時退回安全門，或把光柵外移加大距離",
        "function": "SF-20",
        "release": "D2 沒有煞車，STO 後要確認能用手推開拉板，讓被夾到的人脫身，實測時一起驗證"
      },
      "cartChange": {
        "enter": [
          "D1 停止並抱煞、D2 停止（TSN 讀回兩軸的 STO、D1 的 SBC 狀態；D2 沒有煞車）",
          "防墜爪卡入（DI741）",
          "A1 路已洩壓（DI736、DI753、DI754）",
          "三項都成立 → DO105 亮，可以進入"
        ],
        "v1": "V1 不停、只准往 B1 轉；最後一台離開承接台（DI111 OFF、DI113 清空）或逾時才切 STO（DO721、DO722）",
        "risk": "滾輪入口 x 1205 離光柵 1169 mm，人在台車口而滾輪在轉要列入風險評估，必要時加滾輪夾點護罩",
        "limits": "風險評估不接受 V1 轉動時：V1 停到換車結束才送，換車要 ≤ 約 148 s；等最後一台離開才放行，要 ≤ 約 138 s（目前假設 180 s，超過上限手臂就要停等）"
      },
      "rackChange": {
        "enter": [
          "手臂退到安全位（網路回報）",
          "斷開 DO710、DO711",
          "DI729、DI730 成立 → DO307 亮，可以進入"
        ],
        "presence": [
          "主案：區域安全掃描器 SC1（DI757、DI758）涵蓋機櫃前緣到手臂之間，區內有人不准復歸",
          "側擋板 SG1 隨 Type A／B 換寬，機櫃定位後人進不去",
          "預復歸 PR3（DI759）只當輔助：推新櫃前按，限定時間內完成推入、夾緊、復歸，逾時重新確認"
        ],
        "decide": "最後採哪一種由風險評估決定"
      },
      "restart": [
        "在席兩點成立（台車 DI720、DI721；機櫃 DI722、DI723）",
        "光柵清空；換櫃時掃描器區內也沒有人",
        "區外按復歸（台車口 DI724、機櫃口 DI725）",
        "夾緊",
        "夾緊到位，才解除安全停止"
      ]
    },
    "aux": "IPC1、CAM1、CAM2、BCR1、HMI1：依原廠電源設計；條形光由 DO 直接點亮，不用光源控制器",
    "axes": [
      {
        "id": "D1",
        "title": "升降軸",
        "model": "MR-J5-200G-RJ＋2 kW 附煞車馬達（型號待選）",
        "role": "行程 1786 mm、≤ 400 mm/s；安全子功能走 TSN，SBC 推 KB1、KB2 控制煞車，防墜爪與防墜銷各有位置感測"
      },
      {
        "id": "D2",
        "title": "拉板軸",
        "model": "MR-J5-40G-RJ＋400 W 馬達（型號待選）",
        "role": "伸出約 1012 mm（1210 → 198.5）、≤ 300 mm/s；SLT／SLS 走 TSN，伸出與拉回分開訂限值，超限就停（SF-20）"
      },
      {
        "id": "V1",
        "title": "承接台滾輪",
        "model": "FR-E820-0015-E＋0.2 kW 減速馬達",
        "role": "單向離合，拉入時滾輪被動轉；換台車時照常往 B1 送"
      },
      {
        "id": "V2",
        "title": "滾筒第 1 區",
        "model": "FR-E820-0030-E＋0.4 kW 減速馬達",
        "role": "x 2200～3130，B1"
      },
      {
        "id": "V3",
        "title": "滾筒第 2 區",
        "model": "FR-E820-0030-E＋0.4 kW 減速馬達",
        "role": "中段輸送"
      },
      {
        "id": "V4",
        "title": "滾筒第 3 區",
        "model": "FR-E820-0030-E＋0.4 kW 減速馬達",
        "role": "B2 取料段"
      },
      {
        "id": "E7",
        "title": "地軌（手臂第 7 軸）",
        "model": "NACHI 附加軸（馬達容量待原廠）",
        "role": "行程 1300 mm、≤ 800 mm/s；由 RC1 控制，不接 MC1"
      }
    ],
    "io": [
      {
        "signal": "DI000",
        "function": "氣源壓力開關：主氣壓 0.5 MPa 正常",
        "circuit": "24 V PNP 三線",
        "device": "IO1",
        "location": "氣源處理組 FRL1",
        "ref": "MC-DI-07",
        "bomLine": "6-09",
        "assumed": false
      },
      {
        "signal": "DI001",
        "function": "24 V 電源 PS1（控制與安全）：DC OK",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": "MC-DI-08",
        "bomLine": "6-21",
        "assumed": true
      },
      {
        "signal": "DI002",
        "function": "斷路器輔助接點：任一分路跳脫（串接）",
        "circuit": "乾接點（b 接點串接）",
        "device": "IO1",
        "location": "電控櫃",
        "ref": "MC-DI-09",
        "bomLine": "6-05",
        "assumed": true
      },
      {
        "signal": "DI003",
        "function": "盤內溫度開關：盤內過溫",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "電控櫃",
        "ref": "MC-DI-10",
        "bomLine": "6-05",
        "assumed": true
      },
      {
        "signal": "DI006",
        "function": "維修門 1 開門請求按鈕：請求進入，手臂停到可停點、全線停止，條件都成立後解鎖（SF-03）",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "x 0、z 150",
        "ref": "MC-DI-13",
        "bomLine": "7-07",
        "assumed": true
      },
      {
        "signal": "DI007",
        "function": "維修門 2 開門請求按鈕：請求進入，手臂停到可停點、全線停止，條件都成立後解鎖（SF-03）",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "x 2700、z 1500",
        "ref": "MC-DI-14",
        "bomLine": "7-07",
        "assumed": true
      },
      {
        "signal": "DI008",
        "function": "NG 取出門開門請求按鈕：手臂退到安全位並停住後解鎖",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "x 5275、z 1500",
        "ref": "MC-DI-15",
        "bomLine": "7-07",
        "assumed": true
      },
      {
        "signal": "DI009",
        "function": "24 V 電源 PS2（閥與燈）：DC OK",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-21",
        "assumed": true
      },
      {
        "signal": "DI010",
        "function": "24 V 電源 PS3（煞車專用）：DC OK",
        "circuit": "乾接點",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-22",
        "assumed": true
      },
      {
        "signal": "DI012",
        "function": "伺服主回路接觸器 KM1（升降）回授：已斷開",
        "circuit": "乾接點（NC 輔助接點）",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-26",
        "assumed": true
      },
      {
        "signal": "DI013",
        "function": "伺服主回路接觸器 KM2（拉板）回授：已斷開",
        "circuit": "乾接點（NC 輔助接點）",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-26",
        "assumed": true
      },
      {
        "signal": "DO000",
        "function": "主機三色燈：紅燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "IO1",
        "location": "電控櫃頂 x 930、z 1150",
        "ref": "MC-DO-01",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO001",
        "function": "主機三色燈：黃燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "IO1",
        "location": "電控櫃頂 x 930、z 1150",
        "ref": "MC-DO-02",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO002",
        "function": "主機三色燈：綠燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "IO1",
        "location": "電控櫃頂 x 930、z 1150",
        "ref": "MC-DO-03",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO003",
        "function": "主機三色燈：蜂鳴器",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "IO1",
        "location": "電控櫃頂 x 930、z 1150",
        "ref": "MC-DO-04",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO004",
        "function": "緩啟動閥：緩慢供氣",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "IO1",
        "location": "氣源處理組 FRL1",
        "ref": "MC-DO-05",
        "bomLine": "6-09",
        "assumed": false
      },
      {
        "signal": "DO005",
        "function": "HMI 旁復歸按鈕燈：可復歸",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "IO1",
        "location": "HMI 立柱 x 1865、z 1420",
        "ref": "MC-DO-06",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "DO006",
        "function": "伺服主回路接觸器 KM1（升降）：吸合",
        "circuit": "24 V DC 線圈約 0.3 A（示意），串接 D1 的 ALM 介面繼電器接點",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-26",
        "assumed": true
      },
      {
        "signal": "DO007",
        "function": "伺服主回路接觸器 KM2（拉板）：吸合",
        "circuit": "24 V DC 線圈約 0.3 A（示意），串接 D2 的 ALM 介面繼電器接點",
        "device": "IO1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-26",
        "assumed": true
      },
      {
        "signal": "DI100",
        "function": "台車夾緊缸（−Z 側）：台車 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1A",
        "location": "x 900、z -1395、高 150",
        "ref": "RA-DI-01",
        "bomLine": "3-08",
        "assumed": true
      },
      {
        "signal": "DI101",
        "function": "台車夾緊缸（−Z 側）：台車 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1A",
        "location": "x 900、z -1395、高 150",
        "ref": "RA-DI-02",
        "bomLine": "3-08",
        "assumed": true
      },
      {
        "signal": "DI102",
        "function": "台車夾緊缸（+Z 側）：台車 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1A",
        "location": "x 900、z -505、高 150",
        "ref": "RA-DI-03",
        "bomLine": "3-08",
        "assumed": true
      },
      {
        "signal": "DI103",
        "function": "台車夾緊缸（+Z 側）：台車 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1A",
        "location": "x 900、z -505、高 150",
        "ref": "RA-DI-04",
        "bomLine": "3-08",
        "assumed": true
      },
      {
        "signal": "DI104",
        "function": "台車在席光電（x 400）：台車推到底、在席",
        "circuit": "24 V PNP 三線",
        "device": "JB1A",
        "location": "x 400、z −520、高 120",
        "ref": "RA-DI-05",
        "bomLine": "3-08",
        "assumed": false
      },
      {
        "signal": "DI105",
        "function": "台車在席光電（x 1000）：台車推到底、在席",
        "circuit": "24 V PNP 三線",
        "device": "JB1A",
        "location": "x 1000、z −520、高 120",
        "ref": "RA-DI-06",
        "bomLine": "3-08",
        "assumed": false
      },
      {
        "signal": "DI106",
        "function": "層位有料光電（隨升降台）：本層有伺服器",
        "circuit": "24 V PNP 三線",
        "device": "JB1B",
        "location": "承接台台車側，x 1225、z −650",
        "ref": "RA-DI-07",
        "bomLine": "3-08",
        "assumed": false
      },
      {
        "signal": "DI107",
        "function": "拉板軟爪擺動缸（−Z 側）：軟爪 翻起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1B",
        "location": "拉板前端（隨拉板移動，經 CH4 接 JB1B），z −950 ± 150",
        "ref": "RA-DI-08",
        "bomLine": "3-06",
        "assumed": false
      },
      {
        "signal": "DI108",
        "function": "拉板軟爪擺動缸（−Z 側）：軟爪 收平到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1B",
        "location": "拉板前端（隨拉板移動，經 CH4 接 JB1B），z −950 ± 150",
        "ref": "RA-DI-09",
        "bomLine": "3-06",
        "assumed": false
      },
      {
        "signal": "DI109",
        "function": "拉板軟爪擺動缸（+Z 側）：軟爪 翻起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1B",
        "location": "拉板前端（隨拉板移動，經 CH4 接 JB1B），z −950 ± 150",
        "ref": "RA-DI-10",
        "bomLine": "3-06",
        "assumed": false
      },
      {
        "signal": "DI110",
        "function": "拉板軟爪擺動缸（+Z 側）：軟爪 收平到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB1B",
        "location": "拉板前端（隨拉板移動，經 CH4 接 JB1B），z −950 ± 150",
        "ref": "RA-DI-11",
        "bomLine": "3-06",
        "assumed": false
      },
      {
        "signal": "DI111",
        "function": "承接台在席光電：伺服器整台在承接台上",
        "circuit": "24 V PNP 三線",
        "device": "JB1B",
        "location": "承接台中段，x 1700、z −950",
        "ref": "RA-DI-12",
        "bomLine": "3-15",
        "assumed": true
      },
      {
        "signal": "DI112",
        "function": "承接台越界光電（台車側）：伺服器沒有跨在台車與承接台之間",
        "circuit": "24 V PNP 三線",
        "device": "JB1B",
        "location": "x 1190、z −950",
        "ref": "RA-DI-13",
        "bomLine": "3-15",
        "assumed": true
      },
      {
        "signal": "DI113",
        "function": "承接台越界光電（滾筒側）：伺服器沒有跨在承接台與滾筒線之間",
        "circuit": "24 V PNP 三線",
        "device": "JB1B",
        "location": "x 2195、z −950",
        "ref": "RA-DI-14",
        "bomLine": "3-15",
        "assumed": true
      },
      {
        "signal": "DO100",
        "function": "台車夾緊閥：台車 夾緊",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB1A",
        "location": "A 站閥組（待加）",
        "ref": "RA-DO-01",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO101",
        "function": "台車夾緊閥：台車 鬆開",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB1A",
        "location": "A 站閥組（待加）",
        "ref": "RA-DO-02",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO102",
        "function": "拉板軟爪閥：軟爪 翻起",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB1B",
        "location": "A 站閥組（待加）",
        "ref": "RA-DO-03",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO103",
        "function": "拉板軟爪閥：軟爪 收平",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB1B",
        "location": "A 站閥組（待加）",
        "ref": "RA-DO-04",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO104",
        "function": "防墜爪閥：防墜爪 解除（斷電、斷氣都由彈簧卡入）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位），吃 A1 路",
        "device": "JB1B",
        "location": "A 站閥組（待加）",
        "ref": "RA-DO-05",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO105",
        "function": "台車口換車狀態燈：可以進入（D1 停止並抱煞、D2 停止、防墜爪卡入、A1 已洩壓）",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB1A",
        "location": "台車口 +Z 側光柵柱 x 36、z −450",
        "ref": "RA-DO-06",
        "bomLine": "7-10",
        "assumed": true
      },
      {
        "signal": "DO106",
        "function": "台車口復歸按鈕燈：可復歸／換台車完成待確認",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB1A",
        "location": "台車口急停柱 x −60、z −350",
        "ref": "RA-DO-07",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "AI100",
        "function": "承接台雷射位移計：每層台車層板高度",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB1B",
        "location": "承接台前緣 x 1230、z −1250",
        "ref": "RA-AI-01",
        "bomLine": "3-12",
        "assumed": false
      },
      {
        "signal": "DI200",
        "function": "升降止擋缸（B1）：止擋 升起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 3208、z −950",
        "ref": "RB-DI-01",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI201",
        "function": "升降止擋缸（B1）：止擋 降下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 3208、z −950",
        "ref": "RB-DI-02",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI202",
        "function": "在席光電（B1）：伺服器到位",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 3208、z −950",
        "ref": "RB-DI-03",
        "bomLine": "4-03",
        "assumed": false
      },
      {
        "signal": "DI203",
        "function": "備用（預留、不安裝）｜升降止擋缸（中段）：止擋 升起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 約 3700、z −950",
        "ref": "RB-DI-04",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI204",
        "function": "備用（預留、不安裝）｜升降止擋缸（中段）：止擋 降下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 約 3700、z −950",
        "ref": "RB-DI-05",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI205",
        "function": "備用（預留、不安裝）｜在席光電（中段）：伺服器到位",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 約 3700、z −950",
        "ref": "RB-DI-06",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI206",
        "function": "升降止擋缸（B2）：止擋 升起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 4908、z −950",
        "ref": "RB-DI-07",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI207",
        "function": "升降止擋缸（B2）：止擋 降下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 4908、z −950",
        "ref": "RB-DI-08",
        "bomLine": "4-03",
        "assumed": true
      },
      {
        "signal": "DI208",
        "function": "在席光電（B2）：伺服器到位",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 4908、z −950",
        "ref": "RB-DI-09",
        "bomLine": "4-03",
        "assumed": false
      },
      {
        "signal": "DI209",
        "function": "B1 置中缸（−Z 側）：置中墊 推出到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2750、z −950 ± 340、高 1535",
        "ref": "RB-DI-10",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI210",
        "function": "B1 置中缸（−Z 側）：置中墊 退回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2750、z −950 ± 340、高 1535",
        "ref": "RB-DI-11",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI211",
        "function": "B1 置中缸（+Z 側）：置中墊 推出到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2750、z −950 ± 340、高 1535",
        "ref": "RB-DI-12",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI212",
        "function": "B1 置中缸（+Z 側）：置中墊 退回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2750、z −950 ± 340、高 1535",
        "ref": "RB-DI-13",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI213",
        "function": "開把手升降缸（−Z 側）：撥指 放下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235、高 944～1044",
        "ref": "RB-DI-14",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI214",
        "function": "開把手升降缸（−Z 側）：撥指 抬起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235、高 944～1044",
        "ref": "RB-DI-15",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI215",
        "function": "開把手擺動缸（−Z 側）：撥指 起點到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235",
        "ref": "RB-DI-16",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI216",
        "function": "開把手擺動缸（−Z 側）：撥指 開到底（約 84°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235",
        "ref": "RB-DI-17",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI217",
        "function": "把手釋放鈕推銷缸（−Z 側）：推銷 按下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "前面板把手釋放鈕旁（待量測）",
        "ref": "RB-DI-18",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI218",
        "function": "把手釋放鈕推銷缸（−Z 側）：推銷 退回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "前面板把手釋放鈕旁（待量測）",
        "ref": "RB-DI-19",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI219",
        "function": "把手全開感測（−Z 側）：把手已開到底",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 2180、z −950 ± 235",
        "ref": "RB-DI-20",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI220",
        "function": "開把手升降缸（+Z 側）：撥指 放下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235、高 944～1044",
        "ref": "RB-DI-21",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI221",
        "function": "開把手升降缸（+Z 側）：撥指 抬起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235、高 944～1044",
        "ref": "RB-DI-22",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI222",
        "function": "開把手擺動缸（+Z 側）：撥指 起點到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235",
        "ref": "RB-DI-23",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI223",
        "function": "開把手擺動缸（+Z 側）：撥指 開到底（約 84°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 2293、z −950 ± 235",
        "ref": "RB-DI-24",
        "bomLine": "4-04",
        "assumed": false
      },
      {
        "signal": "DI224",
        "function": "把手釋放鈕推銷缸（+Z 側）：推銷 按下到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "前面板把手釋放鈕旁（待量測）",
        "ref": "RB-DI-25",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI225",
        "function": "把手釋放鈕推銷缸（+Z 側）：推銷 退回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "前面板把手釋放鈕旁（待量測）",
        "ref": "RB-DI-26",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI226",
        "function": "把手全開感測（+Z 側）：把手已開到底",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 2180、z −950 ± 235",
        "ref": "RB-DI-27",
        "bomLine": "4-04",
        "assumed": true
      },
      {
        "signal": "DI227",
        "function": "B2 頂升缸：取料台 頂升到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 4450、z −950、高 420",
        "ref": "RB-DI-28",
        "bomLine": "4-08",
        "assumed": false
      },
      {
        "signal": "DI228",
        "function": "B2 頂升缸：取料台 下降到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB2",
        "location": "x 4450、z −950、高 420",
        "ref": "RB-DI-29",
        "bomLine": "4-08",
        "assumed": false
      },
      {
        "signal": "DI229",
        "function": "B2 取料台在席感測：取料台上有伺服器",
        "circuit": "24 V PNP 三線",
        "device": "JB2",
        "location": "x 4450、z −950",
        "ref": "RB-DI-30",
        "bomLine": "4-08",
        "assumed": false
      },
      {
        "signal": "DI230",
        "function": "離子風棒控制器：放電異常或待清潔",
        "circuit": "乾接點或 24 V 輸出（待選型）",
        "device": "JB2",
        "location": "B1 上方 x 2920、高 1460",
        "ref": "RB-DI-31",
        "bomLine": "4-10",
        "assumed": true
      },
      {
        "signal": "DO200",
        "function": "止擋閥（B1）：止擋 降下（斷電升起）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-01",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO201",
        "function": "備用（預留、不安裝）｜止擋閥（中段）：止擋 降下（斷電升起）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-02",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO202",
        "function": "止擋閥（B2）：止擋 降下（斷電升起）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-03",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO203",
        "function": "B1 置中閥：置中墊 推出（斷電退回）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-04",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO204",
        "function": "開把手升降閥：撥指 放下（斷電抬起）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-05",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO205",
        "function": "開把手擺動閥：撥指擺動 往開",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-06",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO206",
        "function": "開把手擺動閥：撥指擺動 回起點",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-07",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO207",
        "function": "把手釋放鈕推銷閥：推銷 按下（斷電退回）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-08",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO208",
        "function": "B2 頂升閥（附失壓保持）：取料台 頂升",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-09",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO209",
        "function": "B2 頂升閥（附失壓保持）：取料台 下降",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-10",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO210",
        "function": "離子風棒氣源閥：離子風棒 吹氣",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB2",
        "location": "B 站閥組（待加）",
        "ref": "RB-DO-11",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO211",
        "function": "離子風棒控制器：離子風棒 運轉",
        "circuit": "24 V DC 控制輸入（待選型）",
        "device": "JB2",
        "location": "B1 上方 x 2920",
        "ref": "RB-DO-12",
        "bomLine": "4-10",
        "assumed": true
      },
      {
        "signal": "DO212",
        "function": "B1 條形光（−Z 側）：影像複判光源點亮",
        "circuit": "24 V DC 約 0.42 A（每支上限 0.45 A），電晶體輸出 0.5 A",
        "device": "JB2",
        "location": "x 2440、z −1180、高 1440",
        "ref": "RB-DO-13",
        "bomLine": "4-07",
        "assumed": false
      },
      {
        "signal": "DO213",
        "function": "B1 條形光（+Z 側）：影像複判光源點亮",
        "circuit": "24 V DC 約 0.42 A（每支上限 0.45 A），電晶體輸出 0.5 A",
        "device": "JB2",
        "location": "x 2440、z −720、高 1440",
        "ref": null,
        "bomLine": "4-07",
        "assumed": true
      },
      {
        "signal": "DI300",
        "function": "機櫃夾緊缸 1（x 6400、−Z 側）：機櫃 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 6400、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-01",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI301",
        "function": "機櫃夾緊缸 1（x 6400、−Z 側）：機櫃 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 6400、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-02",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI302",
        "function": "機櫃夾緊缸 2（x 6400、+Z 側）：機櫃 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 6400、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-03",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI303",
        "function": "機櫃夾緊缸 2（x 6400、+Z 側）：機櫃 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 6400、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-04",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI304",
        "function": "機櫃夾緊缸 3（x 7000、−Z 側）：機櫃 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 7000、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-05",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI305",
        "function": "機櫃夾緊缸 3（x 7000、−Z 側）：機櫃 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 7000、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-06",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI306",
        "function": "機櫃夾緊缸 4（x 7000、+Z 側）：機櫃 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 7000、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-07",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI307",
        "function": "機櫃夾緊缸 4（x 7000、+Z 側）：機櫃 鬆開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "x 7000、z ±(半寬＋95)：Type A ±395／Type B ±545，高 90",
        "ref": "RD-DI-08",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI308",
        "function": "備用（改用固定擋塊，不安裝）｜防撞擋缸：防撞擋 擋位到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "機櫃前緣 x 5968",
        "ref": "RD-DI-09",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI309",
        "function": "備用（改用固定擋塊，不安裝）｜防撞擋缸：防撞擋 讓開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB3",
        "location": "機櫃前緣 x 5968",
        "ref": "RD-DI-10",
        "bomLine": "5-02",
        "assumed": false
      },
      {
        "signal": "DI310",
        "function": "機櫃在位光電 1：機櫃推到底",
        "circuit": "24 V PNP，對照式",
        "device": "JB3",
        "location": "機櫃定位座 x 6000～7400",
        "ref": "RD-DI-11",
        "bomLine": "5-04",
        "assumed": false
      },
      {
        "signal": "DI311",
        "function": "機櫃在位光電 2：機櫃推到底",
        "circuit": "24 V PNP，對照式",
        "device": "JB3",
        "location": "機櫃定位座 x 6000～7400",
        "ref": "RD-DI-12",
        "bomLine": "5-04",
        "assumed": false
      },
      {
        "signal": "DI312",
        "function": "機櫃型別近接（Type A）：機櫃是 Type A、換寬銷在 Type A 位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "JB3",
        "location": "導正輪座旁",
        "ref": "RD-DI-13",
        "bomLine": "5-04",
        "assumed": false
      },
      {
        "signal": "DI313",
        "function": "機櫃型別近接（Type B）：機櫃是 Type B、換寬銷在 Type B 位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "JB3",
        "location": "導正輪座旁",
        "ref": "RD-DI-14",
        "bomLine": "5-04",
        "assumed": false
      },
      {
        "signal": "DI314",
        "function": "NG 口在席感測（下層）：NG 口下層有伺服器",
        "circuit": "24 V PNP 三線",
        "device": "JB3",
        "location": "x 5740、z 1235、高 925",
        "ref": "RD-DI-15",
        "bomLine": "4-09",
        "assumed": false
      },
      {
        "signal": "DI315",
        "function": "NG 口在席感測（上層）：NG 口上層有伺服器",
        "circuit": "24 V PNP 三線",
        "device": "JB3",
        "location": "x 5740、z 1235、高 1125",
        "ref": "RD-DI-16",
        "bomLine": "4-09",
        "assumed": false
      },
      {
        "signal": "DO300",
        "function": "機櫃夾緊閥（4 缸同動，附失壓保持）：機櫃 夾緊",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB3",
        "location": "D 站閥組（待加）",
        "ref": "RD-DO-01",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO301",
        "function": "機櫃夾緊閥（4 缸同動，附失壓保持）：機櫃 鬆開",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB3",
        "location": "D 站閥組（待加）",
        "ref": "RD-DO-02",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO302",
        "function": "備用（改用固定擋塊，不安裝）｜防撞擋閥：防撞擋 讓開（斷電擋住）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB3",
        "location": "D 站閥組（待加）",
        "ref": "RD-DO-03",
        "bomLine": "4-12",
        "assumed": true
      },
      {
        "signal": "DO303",
        "function": "NG 口三色燈：紅燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "NG 口頂 x 5740、z 1215",
        "ref": "RD-DO-04",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO304",
        "function": "NG 口三色燈：黃燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "NG 口頂 x 5740、z 1215",
        "ref": "RD-DO-05",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO305",
        "function": "NG 口三色燈：綠燈",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "NG 口頂 x 5740、z 1215",
        "ref": "RD-DO-06",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO306",
        "function": "NG 口三色燈：蜂鳴器",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "NG 口頂 x 5740、z 1215",
        "ref": "RD-DO-07",
        "bomLine": "6-08",
        "assumed": false
      },
      {
        "signal": "DO307",
        "function": "機櫃口換櫃狀態燈：可以進入（手臂已防護停止並切斷伺服動力）",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "機櫃口 +Z 側光柵柱 x 7470、z 650",
        "ref": "RD-DO-08",
        "bomLine": "7-10",
        "assumed": true
      },
      {
        "signal": "DO308",
        "function": "機櫃口復歸按鈕燈：可復歸／換櫃完成待確認",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB3",
        "location": "機櫃口急停柱 x 7560、z 780",
        "ref": "RD-DO-09",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "AI300",
        "function": "機櫃雷射位移計（左前柱）：機櫃 左前柱 位置",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB3",
        "location": "x 5910、z ±(半寬＋120)",
        "ref": "RD-AI-01",
        "bomLine": "5-03",
        "assumed": false
      },
      {
        "signal": "AI301",
        "function": "機櫃雷射位移計（右前柱）：機櫃 右前柱 位置",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB3",
        "location": "x 5910、z ±(半寬＋120)",
        "ref": "RD-AI-02",
        "bomLine": "5-03",
        "assumed": false
      },
      {
        "signal": "AI302",
        "function": "機櫃雷射位移計（側面（偏擺））：機櫃 側面（偏擺） 位置",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB3",
        "location": "x 6300、−Z 側",
        "ref": "RD-AI-03",
        "bomLine": "5-03",
        "assumed": false
      },
      {
        "signal": "DI400",
        "function": "滑座缸（−Z 側）：托板＋側夾臂滑座 伸出到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −640～−140、Y 38、Z ±265（導軌正下方）",
        "ref": "RG-DI-01",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI401",
        "function": "滑座缸（−Z 側）：托板＋側夾臂滑座 收回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −640～−140、Y 38、Z ±265（導軌正下方）",
        "ref": "RG-DI-02",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI402",
        "function": "滑座缸（+Z 側）：托板＋側夾臂滑座 伸出到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −640～−140、Y 38、Z ±265（導軌正下方）",
        "ref": "RG-DI-03",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI403",
        "function": "滑座缸（+Z 側）：托板＋側夾臂滑座 收回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −640～−140、Y 38、Z ±265（導軌正下方）",
        "ref": "RG-DI-04",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI404",
        "function": "支撐梁驅動缸：三段伸縮支撐梁 伸出到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "托板中央，夾具座標 Z 0",
        "ref": "RG-DI-05",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI405",
        "function": "支撐梁驅動缸：三段伸縮支撐梁 收回到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "托板中央，夾具座標 Z 0",
        "ref": "RG-DI-06",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI406",
        "function": "側夾缸（−Z 側）：側夾 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −205、Y 60、Z ±290",
        "ref": "RG-DI-07",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI407",
        "function": "側夾缸（−Z 側）：側夾 張開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −205、Y 60、Z ±290",
        "ref": "RG-DI-08",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI408",
        "function": "側夾缸（+Z 側）：側夾 夾緊到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −205、Y 60、Z ±290",
        "ref": "RG-DI-09",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI409",
        "function": "側夾缸（+Z 側）：側夾 張開到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −205、Y 60、Z ±290",
        "ref": "RG-DI-10",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI410",
        "function": "拉扣撥爪 X 滑台（−Z 側）：撥爪 拉住到位（往前面板 15 mm）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 48、Z ±287",
        "ref": "RG-DI-11",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI411",
        "function": "拉扣撥爪 X 滑台（−Z 側）：撥爪 原位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 48、Z ±287",
        "ref": "RG-DI-12",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI412",
        "function": "拉扣撥爪 X 滑台（+Z 側）：撥爪 拉住到位（往前面板 15 mm）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 48、Z ±287",
        "ref": "RG-DI-13",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI413",
        "function": "拉扣撥爪 X 滑台（+Z 側）：撥爪 原位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 48、Z ±287",
        "ref": "RG-DI-14",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI414",
        "function": "拉扣撥爪外退缸（−Z 側）：撥爪 外退到位（放開拉扣）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 62、Z ±287",
        "ref": "RG-DI-15",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI415",
        "function": "拉扣撥爪外退缸（−Z 側）：撥爪 扣入到位（扣住拉扣）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 62、Z ±287",
        "ref": "RG-DI-16",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI416",
        "function": "拉扣撥爪外退缸（+Z 側）：撥爪 外退到位（放開拉扣）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 62、Z ±287",
        "ref": "RG-DI-17",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI417",
        "function": "拉扣撥爪外退缸（+Z 側）：撥爪 扣入到位（扣住拉扣）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 372、Y 62、Z ±287",
        "ref": "RG-DI-18",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI418",
        "function": "中軌拉鉤缸（−Z 側）：拉鉤 放下到位（勾住）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 335、Y 81、Z ±213（滑座伸出時）",
        "ref": "RG-DI-19",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI419",
        "function": "中軌拉鉤缸（−Z 側）：拉鉤 抬起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 335、Y 81、Z ±213（滑座伸出時）",
        "ref": "RG-DI-20",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI420",
        "function": "中軌拉鉤缸（+Z 側）：拉鉤 放下到位（勾住）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 335、Y 81、Z ±213（滑座伸出時）",
        "ref": "RG-DI-21",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI421",
        "function": "中軌拉鉤缸（+Z 側）：拉鉤 抬起到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X 335、Y 81、Z ±213（滑座伸出時）",
        "ref": "RG-DI-22",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI422",
        "function": "關把手擺動缸（−Z 側）：關把手撥爪 停放到位（100°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-23",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI423",
        "function": "關把手擺動缸（−Z 側）：關把手撥爪 關閉到位（0°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-24",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI424",
        "function": "關把手擺動缸（−Z 側）：關把手撥爪 勾住位到位（90°，NG 拉出用）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-25",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI425",
        "function": "關把手擺動缸（+Z 側）：關把手撥爪 停放到位（100°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-26",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI426",
        "function": "關把手擺動缸（+Z 側）：關把手撥爪 關閉到位（0°）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-27",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI427",
        "function": "關把手擺動缸（+Z 側）：關把手撥爪 勾住位到位（90°，NG 拉出用）",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "夾具座標 X −7、Y 78、Z ±235",
        "ref": "RG-DI-28",
        "bomLine": "2-04",
        "assumed": true
      },
      {
        "signal": "DI428",
        "function": "浮動鎖定缸：XY 浮動 鎖定到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "浮動推送座，夾具座標 X −50",
        "ref": "RG-DI-29",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI429",
        "function": "浮動鎖定缸：XY 浮動 釋放到位",
        "circuit": "磁簧開關，24 V 二線（遠端 I/O 接 PNP 共點）",
        "device": "JB5",
        "location": "浮動推送座，夾具座標 X −50",
        "ref": "RG-DI-30",
        "bomLine": "2-04",
        "assumed": false
      },
      {
        "signal": "DI430",
        "function": "把手齊平感測（−Z 側）：把手端部勾片在關閉位置（距離視窗，端部前移 ≥ 3 mm 就不成立）",
        "circuit": "距離設定型或背景抑制型，放大器輸出 24 V PNP；距離約 41 mm、視窗 ±2 mm（關好約 41、前移 3 mm 時約 38）",
        "device": "JB5",
        "location": "夾具中央腹板下，夾具座標：機身前端 X −62、光軸 Z −118 沿 +X、Y＝把手高度（2U −30、1U −14，換型時和托板一起換位）",
        "ref": "RG-DI-31",
        "bomLine": "2-13",
        "assumed": false
      },
      {
        "signal": "DI431",
        "function": "把手齊平感測（+Z 側）：把手端部勾片在關閉位置（距離視窗，端部前移 ≥ 3 mm 就不成立）",
        "circuit": "距離設定型或背景抑制型，放大器輸出 24 V PNP；距離約 41 mm、視窗 ±2 mm（關好約 41、前移 3 mm 時約 38）",
        "device": "JB5",
        "location": "夾具中央腹板下，夾具座標：機身前端 X −62、光軸 Z 118 沿 +X、Y＝把手高度（2U −30、1U −14，換型時和托板一起換位）",
        "ref": "RG-DI-32",
        "bomLine": "2-13",
        "assumed": false
      },
      {
        "signal": "DI432",
        "function": "伺服器在席感測：托板上有伺服器（夾空、掉件判斷）",
        "circuit": "24 V PNP 三線",
        "device": "JB5",
        "location": "托板前段，夾具座標 X 0～200、Z ±160",
        "ref": "RG-DI-33",
        "bomLine": "2-16",
        "assumed": true
      },
      {
        "signal": "DI433",
        "function": "托板換型位感測：托板與支撐梁在 1U 孔位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "JB5",
        "location": "托板吊架，夾具座標 X −205、Z ±200",
        "ref": "RG-DI-34",
        "bomLine": "2-16",
        "assumed": true
      },
      {
        "signal": "DI434",
        "function": "托板換型位感測：托板與支撐梁在 2U 孔位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "JB5",
        "location": "托板吊架，夾具座標 X −205、Z ±200",
        "ref": "RG-DI-35",
        "bomLine": "2-16",
        "assumed": true
      },
      {
        "signal": "DO400",
        "function": "滑座閥（附失壓保持）：滑座 伸出",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-01",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO401",
        "function": "滑座閥（附失壓保持）：滑座 收回",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-02",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO402",
        "function": "支撐梁閥：支撐梁 伸出",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-03",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO403",
        "function": "支撐梁閥：支撐梁 收回",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-04",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO404",
        "function": "側夾閥（附失壓保持）：側夾 夾緊",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-05",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO405",
        "function": "側夾閥（附失壓保持）：側夾 張開",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-06",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO406",
        "function": "撥爪 X 滑台閥：撥爪 拉住拉扣",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-07",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO407",
        "function": "撥爪 X 滑台閥：撥爪 回原位",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-08",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO408",
        "function": "撥爪外退閥：撥爪 扣入",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-09",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO409",
        "function": "撥爪外退閥：撥爪 外退",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-10",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO410",
        "function": "中軌拉鉤閥：拉鉤 放下",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-11",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO411",
        "function": "中軌拉鉤閥：拉鉤 抬起",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-12",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO412",
        "function": "關把手第一段閥（左右共用）：撥爪往勾住位 90°",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-13",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO413",
        "function": "關把手第一段閥（左右共用）：撥爪回停放位 100°",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-14",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO414",
        "function": "關把手第二段閥（左右共用）：撥爪往關閉位 0°（過壓或插入 NG 旗標成立時禁止輸出）",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-15",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO415",
        "function": "關把手第二段閥（左右共用）：撥爪回 90°",
        "circuit": "電磁閥線圈 24 V（雙線圈，斷電保持原位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-16",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO416",
        "function": "浮動鎖定閥：XY 浮動 釋放（斷電鎖定）",
        "circuit": "電磁閥線圈 24 V（單線圈，彈簧回位）",
        "device": "JB4",
        "location": "前臂閥島（J3 前臂上方）",
        "ref": "RG-DO-17",
        "bomLine": "2-05",
        "assumed": false
      },
      {
        "signal": "DO417",
        "function": "夾具條形光：夾具相機光源點亮",
        "circuit": "24 V DC 0.5 A 以下，電晶體輸出",
        "device": "JB4",
        "location": "夾具座標 X −150、Y 165、Z 230",
        "ref": "RG-DO-18",
        "bomLine": "2-08",
        "assumed": true
      },
      {
        "signal": "AI400",
        "function": "荷重元放大器（−Z 側）：插入推力（左右各 1，算總力與左右差）",
        "circuit": "類比 4-20 mA（放大器輸出形式待選型）",
        "device": "JB4",
        "location": "夾具座標 X −75、Y 150、Z ±120",
        "ref": "RG-AI-01",
        "bomLine": "2-03",
        "assumed": false
      },
      {
        "signal": "AI401",
        "function": "荷重元放大器（+Z 側）：插入推力（左右各 1，算總力與左右差）",
        "circuit": "類比 4-20 mA（放大器輸出形式待選型）",
        "device": "JB4",
        "location": "夾具座標 X −75、Y 150、Z ±120",
        "ref": "RG-AI-02",
        "bomLine": "2-03",
        "assumed": false
      },
      {
        "signal": "AI402",
        "function": "中軌雷射位移計（−Z 側）：拉出後的中軌伸出量（X 向）",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB4",
        "location": "夾具座標：鏡頭 X −68、Y 8、Z −246，沿 +X 正對中軌前端，距離 400；放開拉鉤、側夾張開時量",
        "ref": "RG-AI-03",
        "bomLine": "2-06",
        "assumed": false
      },
      {
        "signal": "AI403",
        "function": "中軌雷射位移計（+Z 側）：拉出後的中軌伸出量（X 向）",
        "circuit": "類比 4-20 mA（待選型）",
        "device": "JB4",
        "location": "夾具座標：鏡頭 X −68、Y 8、Z +246，沿 +X 正對中軌前端，距離 400；放開拉鉤、側夾張開時量",
        "ref": "RG-AI-04",
        "bomLine": "2-06",
        "assumed": false
      },
      {
        "signal": "AI404",
        "function": "浮動位移感測（Y 向）：浮動座 Y 向位移，超過 1.5 mm 停機（只在浮動釋放期間判斷）",
        "circuit": "類比 4-20 mA 或 0-10 V（待選型）",
        "device": "JB4",
        "location": "浮動推送座",
        "ref": "RG-AI-05",
        "bomLine": "2-15",
        "assumed": true
      },
      {
        "signal": "AI405",
        "function": "浮動位移感測（Z 向）：浮動座 Z 向位移，超過 1.5 mm 停機（只在浮動釋放期間判斷）",
        "circuit": "類比 4-20 mA 或 0-10 V（待選型）",
        "device": "JB4",
        "location": "浮動推送座",
        "ref": "RG-AI-06",
        "bomLine": "2-15",
        "assumed": true
      },
      {
        "signal": "AI410",
        "function": "位置雷射（X 前面板）：伺服器相對夾具的位置：X 前面板",
        "circuit": "IO-Link，M12 A 編碼，1 埠",
        "device": "JB4",
        "location": "推墊旁（−Z 側）：夾具座標鏡頭 X −30、Y 8、Z −199，朝 +X 看前面板，距離 30",
        "ref": "RG-AI-07",
        "bomLine": "2-12",
        "assumed": false
      },
      {
        "signal": "AI411",
        "function": "位置雷射（Z 側面）：伺服器相對夾具的位置：Z 側面",
        "circuit": "IO-Link，M12 A 編碼，1 埠",
        "device": "JB4",
        "location": "側夾臂中立柱前（−Z 側基準側）：夾具座標 X 200、Y 0、發光面 Z −272.5，朝 +Z 看伺服器側面，距離 30",
        "ref": "RG-AI-08",
        "bomLine": "2-12",
        "assumed": false
      },
      {
        "signal": "AI412",
        "function": "位置雷射（Y 前端底面）：伺服器相對夾具的位置：Y 前端底面",
        "circuit": "IO-Link，M12 A 編碼，1 埠",
        "device": "JB4",
        "location": "托板前段：伸出時夾具座標 X 20、Z −112，朝上看伺服器底面，距離 28",
        "ref": "RG-AI-09",
        "bomLine": "2-12",
        "assumed": false
      },
      {
        "signal": "AI413",
        "function": "位置雷射（Y 尾端底面）：伺服器相對夾具的位置：Y 尾端底面",
        "circuit": "IO-Link，M12 A 編碼，1 埠",
        "device": "JB4",
        "location": "支撐梁前端：伸出時夾具座標 X 617、Z −36；機身橫躺，經 45° 反射鏡朝上看伺服器底面，光程約 25；線走 CH5 再接 CH3",
        "ref": "RG-AI-10",
        "bomLine": "2-12",
        "assumed": false
      },
      {
        "signal": "DI500",
        "function": "荷重元放大器比較輸出（−Z 側）：過壓立即停（硬接線；正常時導通，過壓或斷線都停）",
        "circuit": "24 V 電晶體輸出（正常導通、b 接點邏輯），接手臂高速輸入（選配板型號待 NACHI）",
        "device": "RC1",
        "location": "夾具 → 手臂控制器",
        "ref": "RC-DI-01",
        "bomLine": "2-03",
        "assumed": true
      },
      {
        "signal": "DI501",
        "function": "荷重元放大器比較輸出（+Z 側）：過壓立即停（硬接線；正常時導通，過壓或斷線都停）",
        "circuit": "24 V 電晶體輸出（正常導通、b 接點邏輯），接手臂高速輸入（選配板型號待 NACHI）",
        "device": "RC1",
        "location": "夾具 → 手臂控制器",
        "ref": "RC-DI-02",
        "bomLine": "2-03",
        "assumed": true
      },
      {
        "signal": "DI502",
        "function": "地軌極限開關：正極限（x 3700 外）",
        "circuit": "24 V PNP 三線（b 接點）",
        "device": "RC1",
        "location": "地軌兩端",
        "ref": "RC-DI-03",
        "bomLine": "1-02",
        "assumed": true
      },
      {
        "signal": "DI503",
        "function": "地軌極限開關：負極限（x 2400 外）",
        "circuit": "24 V PNP 三線（b 接點）",
        "device": "RC1",
        "location": "地軌兩端",
        "ref": "RC-DI-04",
        "bomLine": "1-02",
        "assumed": true
      },
      {
        "signal": "DI600",
        "function": "升降軸極限與原點：正極限 LSP",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D1",
        "location": "升降塔 x 1700、z −950",
        "ref": "MC-DI-01",
        "bomLine": "3-02",
        "assumed": true
      },
      {
        "signal": "DI601",
        "function": "升降軸極限與原點：負極限 LSN",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D1",
        "location": "升降塔 x 1700、z −950",
        "ref": "MC-DI-02",
        "bomLine": "3-02",
        "assumed": true
      },
      {
        "signal": "DI602",
        "function": "升降軸極限與原點：近點狗 DOG",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D1",
        "location": "升降塔 x 1700、z −950",
        "ref": "MC-DI-03",
        "bomLine": "3-02",
        "assumed": true
      },
      {
        "signal": "DI603",
        "function": "拉板軸極限與原點：正極限 LSP",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D2",
        "location": "承接台 x 1205～2190；極限設在拉板尖端 x 198.5～1210 的範圍之外",
        "ref": "MC-DI-04",
        "bomLine": "3-14",
        "assumed": true
      },
      {
        "signal": "DI604",
        "function": "拉板軸極限與原點：負極限 LSN",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D2",
        "location": "承接台 x 1205～2190；極限設在拉板尖端 x 198.5～1210 的範圍之外",
        "ref": "MC-DI-05",
        "bomLine": "3-14",
        "assumed": true
      },
      {
        "signal": "DI605",
        "function": "拉板軸極限與原點：近點狗 DOG",
        "circuit": "24 V PNP 三線（近接，極限用 b 接點）",
        "device": "D2",
        "location": "承接台 x 1205～2190",
        "ref": "MC-DI-06",
        "bomLine": "3-14",
        "assumed": true
      },
      {
        "signal": "DO600",
        "function": "升降煞車 SBC 輸出 A：KB1 吸合（和 KB2 都吸合才放開煞車）",
        "circuit": "驅動器 SBC 輸出（SDO1A，腳位待三菱確認）→ KB1 線圈",
        "device": "D1",
        "location": "電控櫃 x 550、z 1150",
        "ref": "MC-DO-07",
        "bomLine": "6-25",
        "assumed": true
      },
      {
        "signal": "DO601",
        "function": "升降煞車 SBC 輸出 B：KB2 吸合（和 KB1 都吸合才放開煞車）",
        "circuit": "驅動器 SBC 輸出（SDO1B，腳位待三菱確認）→ KB2 線圈",
        "device": "D1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-25",
        "assumed": true
      },
      {
        "signal": "DI700",
        "function": "急停按鈕（HMI）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 1865、z 1450",
        "ref": "MC-SAFE_DI-01",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI701",
        "function": "急停按鈕（HMI）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 1865、z 1450",
        "ref": "MC-SAFE_DI-02",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI702",
        "function": "急停按鈕（電控櫃）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 250、z 1450",
        "ref": "MC-SAFE_DI-03",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI703",
        "function": "急停按鈕（電控櫃）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 250、z 1450",
        "ref": "MC-SAFE_DI-04",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI704",
        "function": "急停按鈕（台車口）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x −60、z −350",
        "ref": "MC-SAFE_DI-05",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI705",
        "function": "急停按鈕（台車口）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x −60、z −350",
        "ref": "MC-SAFE_DI-06",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI706",
        "function": "急停按鈕（機櫃口）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 7560、z 780",
        "ref": "MC-SAFE_DI-07",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI707",
        "function": "急停按鈕（機櫃口）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 7560、z 780",
        "ref": "MC-SAFE_DI-08",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI708",
        "function": "急停按鈕（NG 門）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 5900、z 1560",
        "ref": "MC-SAFE_DI-09",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI709",
        "function": "急停按鈕（NG 門）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 5900、z 1560",
        "ref": "MC-SAFE_DI-10",
        "bomLine": "7-04",
        "assumed": false
      },
      {
        "signal": "DI710",
        "function": "安全光柵（LC1 台車口）：OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 36、z −950",
        "ref": "MC-SAFE_DI-11",
        "bomLine": "7-02",
        "assumed": false
      },
      {
        "signal": "DI711",
        "function": "安全光柵（LC1 台車口）：OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 36、z −950",
        "ref": "MC-SAFE_DI-12",
        "bomLine": "7-02",
        "assumed": false
      },
      {
        "signal": "DI712",
        "function": "安全光柵（LC2 機櫃口）：OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 7470、z 0",
        "ref": "MC-SAFE_DI-13",
        "bomLine": "7-02",
        "assumed": false
      },
      {
        "signal": "DI713",
        "function": "安全光柵（LC2 機櫃口）：OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 7470、z 0",
        "ref": "MC-SAFE_DI-14",
        "bomLine": "7-02",
        "assumed": false
      },
      {
        "signal": "DI714",
        "function": "安全門鎖（維修門 1）：門關閉且上鎖 OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 0、z 460",
        "ref": "MC-SAFE_DI-15",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI715",
        "function": "安全門鎖（維修門 1）：門關閉且上鎖 OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 0、z 460",
        "ref": "MC-SAFE_DI-16",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI716",
        "function": "安全門鎖（維修門 2）：門關閉且上鎖 OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 3010、z 1500",
        "ref": "MC-SAFE_DI-17",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI717",
        "function": "安全門鎖（維修門 2）：門關閉且上鎖 OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 3010、z 1500",
        "ref": "MC-SAFE_DI-18",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI718",
        "function": "安全門鎖（NG 取出門）：門關閉且上鎖 OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 5735、z 1500",
        "ref": "MC-SAFE_DI-19",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI719",
        "function": "安全門鎖（NG 取出門）：門關閉且上鎖 OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "x 5735、z 1500",
        "ref": "MC-SAFE_DI-20",
        "bomLine": "7-03",
        "assumed": false
      },
      {
        "signal": "DI720",
        "function": "台車口換車模式在席條件 1",
        "circuit": "24 V PNP，對照式",
        "device": "SI1",
        "location": "x −60（示意；要移到台車推到底後還量得到的位置）",
        "ref": "MC-SAFE_DI-21",
        "bomLine": "7-05",
        "assumed": false
      },
      {
        "signal": "DI721",
        "function": "台車口換車模式在席條件 2",
        "circuit": "24 V PNP，對照式",
        "device": "SI1",
        "location": "x −60（示意；要移到台車推到底後還量得到的位置）",
        "ref": "MC-SAFE_DI-22",
        "bomLine": "7-05",
        "assumed": false
      },
      {
        "signal": "DI722",
        "function": "機櫃口換櫃模式在席條件 1",
        "circuit": "24 V PNP，對照式",
        "device": "SI1",
        "location": "x 7560（示意；要移到機櫃推到底後還量得到的位置）",
        "ref": "MC-SAFE_DI-23",
        "bomLine": "7-05",
        "assumed": false
      },
      {
        "signal": "DI723",
        "function": "機櫃口換櫃模式在席條件 2",
        "circuit": "24 V PNP，對照式",
        "device": "SI1",
        "location": "x 7560（示意；要移到機櫃推到底後還量得到的位置）",
        "ref": "MC-SAFE_DI-24",
        "bomLine": "7-05",
        "assumed": false
      },
      {
        "signal": "DI724",
        "function": "復歸按鈕（台車口（含維修門 1））：安全復歸（手動、單通道、看下降緣）",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "x −60、z −350",
        "ref": "MC-SAFE_DI-25",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "DI725",
        "function": "復歸按鈕（機櫃口）：安全復歸（手動、單通道、看下降緣）",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "x 7560、z 780",
        "ref": "MC-SAFE_DI-26",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "DI726",
        "function": "復歸按鈕（HMI 旁（含維修門 2、NG 門））：安全復歸（手動、單通道、看下降緣）",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "HMI 立柱 x 1865、z 1420",
        "ref": "MC-SAFE_DI-27",
        "bomLine": "7-06",
        "assumed": true
      },
      {
        "signal": "DI727",
        "function": "手臂控制器急停狀態：控制器與教導器急停 CH1",
        "circuit": "乾接點，雙通道（點位待原廠）",
        "device": "SI1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DI-28",
        "bomLine": "1-01",
        "assumed": true
      },
      {
        "signal": "DI728",
        "function": "手臂控制器急停狀態：控制器與教導器急停 CH2",
        "circuit": "乾接點，雙通道（點位待原廠）",
        "device": "SI1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DI-29",
        "bomLine": "1-01",
        "assumed": true
      },
      {
        "signal": "DI729",
        "function": "手臂防護停止狀態：手臂已防護停止、伺服動力已切斷 CH1",
        "circuit": "安全輸出或乾接點，雙通道（標準端子有沒有、型式待 NACHI 確認）",
        "device": "SI1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DI-30",
        "bomLine": "1-01",
        "assumed": true
      },
      {
        "signal": "DI730",
        "function": "手臂防護停止狀態：手臂已防護停止、伺服動力已切斷 CH2",
        "circuit": "安全輸出或乾接點，雙通道（標準端子有沒有、型式待 NACHI 確認）",
        "device": "SI1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DI-31",
        "bomLine": "1-01",
        "assumed": true
      },
      {
        "signal": "DI733",
        "function": "變頻器 V2～V4（3 台串接） STO 回授：STO 已動作（EDM）",
        "circuit": "24 V 監視輸出（單點）",
        "device": "SI1",
        "location": "電控櫃",
        "ref": "MC-SAFE_DI-34",
        "bomLine": "4-02",
        "assumed": true
      },
      {
        "signal": "DI734",
        "function": "A2 路洩壓回授：下游已降到殘壓安全值（壓力開關）",
        "circuit": "24 V PNP 三線（壓力開關）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": "MC-SAFE_DI-35",
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI735",
        "function": "變頻器 V1（承接台滾輪） STO 回授：STO 已動作（EDM）",
        "circuit": "24 V 監視輸出（單點）",
        "device": "SI1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "3-11",
        "assumed": true
      },
      {
        "signal": "DI736",
        "function": "A1 路洩壓回授：下游已降到殘壓安全值（壓力開關）",
        "circuit": "24 V PNP 三線（壓力開關）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI737",
        "function": "煞車繼電器 KB1 回授：已放開（煞車斷電）",
        "circuit": "強制導引 NC 接點",
        "device": "SI1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-25",
        "assumed": true
      },
      {
        "signal": "DI738",
        "function": "煞車繼電器 KB2 回授：已放開（煞車斷電）",
        "circuit": "強制導引 NC 接點",
        "device": "SI1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "6-25",
        "assumed": true
      },
      {
        "signal": "DI739",
        "function": "模式鑰匙開關：自動",
        "circuit": "乾接點，單點；和 DI740 做互斥檢查",
        "device": "SI1",
        "location": "HMI 立柱 x 1865、z 1420",
        "ref": "MC-DI-11",
        "bomLine": "7-07",
        "assumed": true
      },
      {
        "signal": "DI740",
        "function": "模式鑰匙開關：手動／教導",
        "circuit": "乾接點，單點；和 DI739 做互斥檢查",
        "device": "SI1",
        "location": "HMI 立柱 x 1865、z 1420",
        "ref": "MC-DI-12",
        "bomLine": "7-07",
        "assumed": true
      },
      {
        "signal": "DI741",
        "function": "升降機械防墜爪：防墜爪 卡入到位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "SI1",
        "location": "升降台框上的防墜爪，x 1700、z −950 一側",
        "ref": "RA-DI-15",
        "bomLine": "3-02",
        "assumed": true
      },
      {
        "signal": "DI742",
        "function": "升降機械防墜爪：防墜爪 解除到位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "SI1",
        "location": "升降台框上的防墜爪，x 1700、z −950 一側",
        "ref": "RA-DI-16",
        "bomLine": "3-02",
        "assumed": true
      },
      {
        "signal": "DI743",
        "function": "防墜銷：插入到位",
        "circuit": "24 V PNP 三線（近接）",
        "device": "SI1",
        "location": "升降塔 +Z 側立柱（人工插銷，位置示意）",
        "ref": null,
        "bomLine": "3-13",
        "assumed": true
      },
      {
        "signal": "DI744",
        "function": "防墜銷：收在停放座",
        "circuit": "24 V PNP 三線（近接）",
        "device": "SI1",
        "location": "升降塔 +Z 側立柱（人工插銷，位置示意）",
        "ref": null,
        "bomLine": "3-13",
        "assumed": true
      },
      {
        "signal": "DI745",
        "function": "手持致能開關（三段）：中段致能 CH1",
        "circuit": "乾接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "維修門 1 內側插座 x 60、z 600（示意）",
        "ref": null,
        "bomLine": "7-08",
        "assumed": true
      },
      {
        "signal": "DI746",
        "function": "手持致能開關（三段）：中段致能 CH2",
        "circuit": "乾接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "維修門 1 內側插座 x 60、z 600（示意）",
        "ref": null,
        "bomLine": "7-08",
        "assumed": true
      },
      {
        "signal": "DI747",
        "function": "急停按鈕（維修門 2 旁）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 3160、z 1530（示意）",
        "ref": null,
        "bomLine": "7-04",
        "assumed": true
      },
      {
        "signal": "DI748",
        "function": "急停按鈕（維修門 2 旁）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 3160、z 1530（示意）",
        "ref": null,
        "bomLine": "7-04",
        "assumed": true
      },
      {
        "signal": "DI749",
        "function": "急停按鈕（圍籬內維修空間）：急停 CH1",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 1050、z 720（示意）",
        "ref": null,
        "bomLine": "7-04",
        "assumed": true
      },
      {
        "signal": "DI750",
        "function": "急停按鈕（圍籬內維修空間）：急停 CH2",
        "circuit": "乾接點 b 接點，雙通道（附測試脈衝）",
        "device": "SI1",
        "location": "x 1050、z 720（示意）",
        "ref": null,
        "bomLine": "7-04",
        "assumed": true
      },
      {
        "signal": "DI751",
        "function": "區內預復歸按鈕 1（維修空間）：確認裡面沒有人",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "x 980、z 720（示意）",
        "ref": null,
        "bomLine": "7-09",
        "assumed": true
      },
      {
        "signal": "DI752",
        "function": "區內預復歸按鈕 2（維修通道）：確認裡面沒有人",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "x 2130、z 1000（示意）",
        "ref": null,
        "bomLine": "7-09",
        "assumed": true
      },
      {
        "signal": "DI753",
        "function": "A1 路殘壓排放閥：主閥 1 已回排氣位",
        "circuit": "24 V 乾接點（主閥位置檢出，斷線視為未到位）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI754",
        "function": "A1 路殘壓排放閥：主閥 2 已回排氣位",
        "circuit": "24 V 乾接點（主閥位置檢出，斷線視為未到位）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI755",
        "function": "A2 路殘壓排放閥：主閥 1 已回排氣位",
        "circuit": "24 V 乾接點（主閥位置檢出，斷線視為未到位）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI756",
        "function": "A2 路殘壓排放閥：主閥 2 已回排氣位",
        "circuit": "24 V 乾接點（主閥位置檢出，斷線視為未到位）",
        "device": "SI1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true
      },
      {
        "signal": "DI757",
        "function": "機櫃口區域安全掃描器 SC1：機櫃前緣到手臂之間沒有人 OSSD1",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "機櫃口內側 x 5900、z −750、高 300（示意，涵蓋範圍與數量待選）",
        "ref": null,
        "bomLine": "7-11",
        "assumed": true
      },
      {
        "signal": "DI758",
        "function": "機櫃口區域安全掃描器 SC1：機櫃前緣到手臂之間沒有人 OSSD2",
        "circuit": "OSSD，24 V PNP",
        "device": "SI1",
        "location": "機櫃口內側 x 5900、z −750、高 300（示意，涵蓋範圍與數量待選）",
        "ref": null,
        "bomLine": "7-11",
        "assumed": true
      },
      {
        "signal": "DI759",
        "function": "區內預復歸按鈕 3（機櫃口內側，輔助）：確認裡面沒有人",
        "circuit": "乾接點 a 接點",
        "device": "SI1",
        "location": "圍籬 +Z 側柱內側 x 6400、z 1440（示意）",
        "ref": null,
        "bomLine": "7-09",
        "assumed": true
      },
      {
        "signal": "DI760",
        "function": "B 路低壓開關：保壓回路壓力正常",
        "circuit": "24 V PNP 三線（壓力開關），線由 FRL1 直接到 SI1",
        "device": "SI1",
        "location": "氣源處理組 FRL1（B 路止回閥下游）",
        "ref": null,
        "bomLine": "6-31",
        "assumed": true
      },
      {
        "signal": "DO704",
        "function": "變頻器 V2～V4 STO（3 台並接 S1／S2）：切斷滾筒扭矩 CH1",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "電控櫃",
        "ref": "MC-SAFE_DO-05",
        "bomLine": "4-02",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO705",
        "function": "變頻器 V2～V4 STO（3 台並接 S1／S2）：切斷滾筒扭矩 CH2",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "電控櫃",
        "ref": "MC-SAFE_DO-06",
        "bomLine": "4-02",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO706",
        "function": "A2 路洩壓閥 1：供氣（斷電排氣）",
        "circuit": "安全輸出 24 V PNP → 雙通道殘壓排放閥線圈 1",
        "device": "SQ1",
        "location": "氣源處理組 FRL1",
        "ref": "MC-SAFE_DO-07",
        "bomLine": "6-29",
        "assumed": true,
        "module": "SQ1-2"
      },
      {
        "signal": "DO707",
        "function": "A2 路洩壓閥 2：供氣（斷電排氣）",
        "circuit": "安全輸出 24 V PNP → 雙通道殘壓排放閥線圈 2",
        "device": "SQ1",
        "location": "氣源處理組 FRL1",
        "ref": "MC-SAFE_DO-08",
        "bomLine": "6-29",
        "assumed": true,
        "module": "SQ1-2"
      },
      {
        "signal": "DO708",
        "function": "手臂控制器 外部急停：急停手臂與地軌 CH1",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DO-09",
        "bomLine": "1-01",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO709",
        "function": "手臂控制器 外部急停：急停手臂與地軌 CH2",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "手臂控制器 x 1400、z 1150",
        "ref": "MC-SAFE_DO-10",
        "bomLine": "1-01",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO710",
        "function": "手臂控制器 防護停止：機櫃口光柵 LC2、維修門 1／2 與 NG 門（含請求開門）、換櫃模式、B 路低壓（SF-14）時停手臂與地軌（不含 LC1） CH1",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "手臂控制器",
        "ref": "MC-SAFE_DO-11",
        "bomLine": "1-01",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO711",
        "function": "手臂控制器 防護停止：機櫃口光柵 LC2、維修門 1／2 與 NG 門（含請求開門）、換櫃模式、B 路低壓（SF-14）時停手臂與地軌（不含 LC1） CH2",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "手臂控制器",
        "ref": "MC-SAFE_DO-12",
        "bomLine": "1-01",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO716",
        "function": "門鎖解鎖（維修門 1）：通電解鎖",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "x 0、z 460",
        "ref": "MC-SAFE_DO-17",
        "bomLine": "7-03",
        "assumed": true,
        "module": "SQ1-3"
      },
      {
        "signal": "DO717",
        "function": "門鎖解鎖（維修門 2）：通電解鎖",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "x 3010、z 1500",
        "ref": "MC-SAFE_DO-18",
        "bomLine": "7-03",
        "assumed": true,
        "module": "SQ1-3"
      },
      {
        "signal": "DO718",
        "function": "門鎖解鎖（NG 取出門）：通電解鎖",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "x 5735、z 1500",
        "ref": "MC-SAFE_DO-19",
        "bomLine": "7-03",
        "assumed": true,
        "module": "SQ1-3"
      },
      {
        "signal": "DO719",
        "function": "A1 路洩壓閥 1：供氣（斷電排氣）",
        "circuit": "安全輸出 24 V PNP → 雙通道殘壓排放閥線圈 1",
        "device": "SQ1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true,
        "module": "SQ1-2"
      },
      {
        "signal": "DO720",
        "function": "A1 路洩壓閥 2：供氣（斷電排氣）",
        "circuit": "安全輸出 24 V PNP → 雙通道殘壓排放閥線圈 2",
        "device": "SQ1",
        "location": "氣源處理組 FRL1",
        "ref": null,
        "bomLine": "6-29",
        "assumed": true,
        "module": "SQ1-2"
      },
      {
        "signal": "DO721",
        "function": "變頻器 V1 STO（承接台滾輪）：切斷滾輪扭矩 CH1",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "3-11",
        "assumed": true,
        "module": "SQ1-1"
      },
      {
        "signal": "DO722",
        "function": "變頻器 V1 STO（承接台滾輪）：切斷滾輪扭矩 CH2",
        "circuit": "安全輸出 24 V PNP",
        "device": "SQ1",
        "location": "電控櫃 x 550、z 1150",
        "ref": null,
        "bomLine": "3-11",
        "assumed": true,
        "module": "SQ1-1"
      }
    ],
    "notes": [
      "signal 編號：DI／DO 0xx 主櫃、1xx A 站、2xx B 站、3xx D 站、4xx 夾具與前臂、5xx 手臂控制器端、6xx 驅動器端、7xx 安全；空號不重排。ref 是規劃時訊號清單的編號，只供追溯；null 是規劃電控時新增的點（見 signalChanges）。",
      "7xx 是安全輸入／輸出模組的點，雙通道的 CH1、CH2 各佔一點；module 是安全輸出在哪一台模組，供電見元件 SQ1 的 units。",
      "D1、D2 的 STO、SS1、SOS、SLS、SLT（D1 另有 SBC）走 CC-Link IE TSN 安全通訊；啟用網路安全後 CN8 的輸入失效，所以沒有硬接線 STO。",
      "荷重元過壓停止 DI500、DI501 直接硬接線進手臂控制器，不經 PLC 掃描；正常時導通，斷線也會停。手臂端的輸入選配板待 NACHI 確認。",
      "手臂安全訊號（急停、防護停止、狀態回授）一律雙通道硬接線，不走現場匯流排；手臂「在安全位」只用網路回報，不當安全條件。",
      "NACHI 與三菱之間主案 CC-Link IE Field，尚未成立；板卡型號與點數由 NACHI 書面確認前不採購，備案 CC-Link 或 EtherNet/IP。",
      "單線圈閥斷電回到安全側；雙線圈閥斷電只保持閥位，斷氣要靠缸口的保持元件（見 pneumatics）。各閥 24 V 0.13 A，遠端輸出直接驅動。",
      "磁簧是二線式，遠端輸入用 PNP 共點；漏電流與輸入 ON 電流選型時核對。",
      "備點：IO1 DI 5／DO 8、SI1 5、SQ1 9。R312B 沒有備槽。",
      "PS1、PS2 的 0 V 在主櫃共接，安全輸出才有共同回路；PS3 是煞車專用電源，照驅動器手冊接。",
      "關把手：過壓或插入 NG 旗標成立時，程式禁止輸出 DO414。",
      "bomLine 是目前成本表（.studio/plan/bom.json，第二段已併入，122 行）的行號。"
    ],
    "added": [
      "QF4 手臂控制器支路、QF5～QF9 驅動器支路、QF3 輔助支路：電盤規劃新增，含在電控櫃與配電（P-00076）內",
      "SPD1、CP1、CP2、PS3、KB1、KB2、KM1、KM2、KA1：新元件，已併入成本表 6-22～6-27",
      "SI1、SQ1 安全 I/O 模組、GF1 CC-Link IE Field 主站：新元件，已併入成本表 6-12～6-14（6-03 只有標準 I/O）",
      "JB1A、JB1B、JB2、JB3 三站遠端 I/O 與 A、B、D 站閥組：新元件，已併入成本表 6-15～6-20、4-12",
      "急停 2 顆、預復歸 3、手持致能 1、機櫃口區域安全掃描器 1、機櫃口側擋板、防墜銷的位置感測（防墜爪與它的感測含在升降模組 3-02）、B 路低壓開關：安全規劃新增"
    ],
    "candidates": [],
    "signalChanges": {
      "note": "和規劃時訊號清單（284 筆）的差異，只供追溯。編號不重排，空號保留。ref 是 null 的點是規劃電控時新增的。removed 裡的伺服 STO 與回授 6 筆改走 TSN，記在 links 的 refs；手臂區域監視的 4 筆刪除。",
      "removed": [
        {
          "signal": "DO700",
          "function": "升降驅動器 STO：切斷升降扭矩 CH1",
          "ref": "MC-SAFE_DO-01",
          "reason": "伺服的安全功能全部走 TSN，驅動器 CN8 的輸入不用；訊號改記在 links 的 refs"
        },
        {
          "signal": "DO701",
          "function": "升降驅動器 STO：切斷升降扭矩 CH2",
          "ref": "MC-SAFE_DO-02",
          "reason": "同 DO700"
        },
        {
          "signal": "DO702",
          "function": "拉板驅動器 STO：切斷拉板扭矩 CH1",
          "ref": "MC-SAFE_DO-03",
          "reason": "同 DO700"
        },
        {
          "signal": "DO703",
          "function": "拉板驅動器 STO：切斷拉板扭矩 CH2",
          "ref": "MC-SAFE_DO-04",
          "reason": "同 DO700"
        },
        {
          "signal": "DI731",
          "function": "升降驅動器 STO 回授：STO 已動作（EDM）",
          "ref": "MC-SAFE_DI-32",
          "reason": "STO 狀態由 TSN 安全通訊讀回；訊號改記在 links 的 refs"
        },
        {
          "signal": "DI732",
          "function": "拉板驅動器 STO 回授：STO 已動作（EDM）",
          "ref": "MC-SAFE_DI-33",
          "reason": "同 DI731"
        },
        {
          "signal": "DO712",
          "function": "手臂區域監視 切換 1：NG 門開啟時禁入 +Z 側 CH1",
          "ref": "MC-SAFE_DO-13",
          "reason": "已拍板不加購區域監視選配；NG 門與換櫃改用防護停止 DO710、DO711。空號保留"
        },
        {
          "signal": "DO713",
          "function": "手臂區域監視 切換 1：NG 門開啟時禁入 +Z 側 CH2",
          "ref": "MC-SAFE_DO-14",
          "reason": "已拍板不加購區域監視選配；NG 門與換櫃改用防護停止 DO710、DO711。空號保留"
        },
        {
          "signal": "DO714",
          "function": "手臂區域監視 切換 2：換櫃／機櫃口限速限區 CH1",
          "ref": "MC-SAFE_DO-15",
          "reason": "已拍板不加購區域監視選配；NG 門與換櫃改用防護停止 DO710、DO711。空號保留"
        },
        {
          "signal": "DO715",
          "function": "手臂區域監視 切換 2：換櫃／機櫃口限速限區 CH2",
          "ref": "MC-SAFE_DO-16",
          "reason": "已拍板不加購區域監視選配；NG 門與換櫃改用防護停止 DO710、DO711。空號保留"
        }
      ],
      "moved": [
        {
          "from": "DI004",
          "to": "DI739",
          "ref": "MC-DI-11",
          "reason": "模式選擇是安全功能（SF-19）"
        },
        {
          "from": "DI005",
          "to": "DI740",
          "ref": "MC-DI-12",
          "reason": "同上"
        },
        {
          "from": "DI114",
          "to": "DI741",
          "ref": "RA-DI-15",
          "reason": "防墜爪位置是解鎖條件，要進安全輸入"
        },
        {
          "from": "DI115",
          "to": "DI742",
          "ref": "RA-DI-16",
          "reason": "同上"
        },
        {
          "from": "DI011",
          "to": "DI760",
          "ref": null,
          "reason": "B 路低壓開關是 SF-14 的感測端，標準輸入單點達不到所需等級，改接安全輸入。DI011 留空號"
        }
      ],
      "added": [
        {
          "signal": "DI009",
          "function": "24 V 電源 PS2（閥與燈）：DC OK",
          "device": "IO1",
          "reason": "兩台 24 V 電源分開監看"
        },
        {
          "signal": "DI010",
          "function": "24 V 電源 PS3（煞車專用）：DC OK",
          "device": "IO1",
          "reason": "煞車用專用電源"
        },
        {
          "signal": "DI012",
          "function": "伺服主回路接觸器 KM1（升降）回授：已斷開",
          "device": "IO1",
          "reason": "確認主回路接觸器真的斷開"
        },
        {
          "signal": "DI013",
          "function": "伺服主回路接觸器 KM2（拉板）回授：已斷開",
          "device": "IO1",
          "reason": "同上"
        },
        {
          "signal": "DO006",
          "function": "伺服主回路接觸器 KM1（升降）：吸合",
          "device": "IO1",
          "reason": "驅動器內部故障時切主電源（防火）"
        },
        {
          "signal": "DO007",
          "function": "伺服主回路接觸器 KM2（拉板）：吸合",
          "device": "IO1",
          "reason": "同上"
        },
        {
          "signal": "DO213",
          "function": "B1 條形光（+Z 側）：影像複判光源點亮",
          "device": "JB2",
          "reason": "兩支條形光共用一點 0.83 A，超過每點 0.5 A"
        },
        {
          "signal": "DO601",
          "function": "升降煞車 SBC 輸出 B：KB2 吸合（和 KB1 都吸合才放開煞車）",
          "device": "D1",
          "reason": "SBC 要雙通道"
        },
        {
          "signal": "DI735",
          "function": "變頻器 V1（承接台滾輪） STO 回授：STO 已動作（EDM）",
          "device": "SI1",
          "reason": "V1 的 STO 獨立一組"
        },
        {
          "signal": "DI736",
          "function": "A1 路洩壓回授：下游已降到殘壓安全值（壓力開關）",
          "device": "SI1",
          "reason": "A 站的氣路獨立洩壓"
        },
        {
          "signal": "DI737",
          "function": "煞車繼電器 KB1 回授：已放開（煞車斷電）",
          "device": "SI1",
          "reason": "兩顆煞車繼電器各自回授"
        },
        {
          "signal": "DI738",
          "function": "煞車繼電器 KB2 回授：已放開（煞車斷電）",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI743",
          "function": "防墜銷：插入到位",
          "device": "SI1",
          "reason": "維修時的承重確認"
        },
        {
          "signal": "DI744",
          "function": "防墜銷：收在停放座",
          "device": "SI1",
          "reason": "沒有收回停放座就不准升降"
        },
        {
          "signal": "DI745",
          "function": "手持致能開關（三段）：中段致能 CH1",
          "device": "SI1",
          "reason": "A、B 站手動操作"
        },
        {
          "signal": "DI746",
          "function": "手持致能開關（三段）：中段致能 CH2",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI747",
          "function": "急停按鈕（維修門 2 旁）：急停 CH1",
          "device": "SI1",
          "reason": "維修門 2 旁沒有急停"
        },
        {
          "signal": "DI748",
          "function": "急停按鈕（維修門 2 旁）：急停 CH2",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI749",
          "function": "急停按鈕（圍籬內維修空間）：急停 CH1",
          "device": "SI1",
          "reason": "圍籬內維修空間沒有急停"
        },
        {
          "signal": "DI750",
          "function": "急停按鈕（圍籬內維修空間）：急停 CH2",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI751",
          "function": "區內預復歸按鈕 1（維修空間）：確認裡面沒有人",
          "device": "SI1",
          "reason": "人進得去的區域要先按區內、再按區外"
        },
        {
          "signal": "DI752",
          "function": "區內預復歸按鈕 2（維修通道）：確認裡面沒有人",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI753",
          "function": "A1 路殘壓排放閥：主閥 1 已回排氣位",
          "device": "SI1",
          "reason": "認證洩壓閥的主閥位置，每個主閥 1 點"
        },
        {
          "signal": "DI754",
          "function": "A1 路殘壓排放閥：主閥 2 已回排氣位",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI755",
          "function": "A2 路殘壓排放閥：主閥 1 已回排氣位",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI756",
          "function": "A2 路殘壓排放閥：主閥 2 已回排氣位",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI757",
          "function": "機櫃口區域安全掃描器 SC1：機櫃前緣到手臂之間沒有人 OSSD1",
          "device": "SI1",
          "reason": "機櫃拉走後人可以整個走進手臂區，光柵清空不代表裡面沒人"
        },
        {
          "signal": "DI758",
          "function": "機櫃口區域安全掃描器 SC1：機櫃前緣到手臂之間沒有人 OSSD2",
          "device": "SI1",
          "reason": "同上"
        },
        {
          "signal": "DI759",
          "function": "區內預復歸按鈕 3（機櫃口內側，輔助）：確認裡面沒有人",
          "device": "SI1",
          "reason": "換櫃時的輔助確認"
        },
        {
          "signal": "DI760",
          "function": "B 路低壓開關：保壓回路壓力正常",
          "device": "SI1",
          "reason": "SF-14 的感測端（規劃時接 DI011，改接安全輸入）"
        },
        {
          "signal": "DO719",
          "function": "A1 路洩壓閥 1：供氣（斷電排氣）",
          "device": "SQ1",
          "reason": "A 站的氣路獨立洩壓，雙線圈雙通道"
        },
        {
          "signal": "DO720",
          "function": "A1 路洩壓閥 2：供氣（斷電排氣）",
          "device": "SQ1",
          "reason": "同上"
        },
        {
          "signal": "DO721",
          "function": "變頻器 V1 STO（承接台滾輪）：切斷滾輪扭矩 CH1",
          "device": "SQ1",
          "reason": "V1 的 STO 要和滾筒線 V2～V4 分開：台車口光柵只停 A 站，換台車時 V1 還要送完最後一台"
        },
        {
          "signal": "DO722",
          "function": "變頻器 V1 STO（承接台滾輪）：切斷滾輪扭矩 CH2",
          "device": "SQ1",
          "reason": "同上"
        }
      ],
      "redefined": [
        {
          "signals": [
            "DO412",
            "DO413",
            "DO414",
            "DO415"
          ],
          "from": "左右各一顆閥：往關閉／往停放",
          "to": "第一段閥、第二段閥，左右共用",
          "reason": "關把手缸有停放 100°、勾住 90°、關閉 0° 三個位置，一顆閥只能到兩端"
        },
        {
          "signals": [
            "DI430",
            "DI431"
          ],
          "from": "把手推回到前面板 3 mm 內",
          "to": "把手端部勾片在關閉位置（距離視窗）",
          "reason": "原本的光軸分不出端部前移 4～16 mm；改沿 +X 量勾片前面的距離"
        },
        {
          "signals": [
            "DI729",
            "DI730"
          ],
          "from": "手臂不在 NG 口側",
          "to": "手臂已防護停止、伺服動力已切斷",
          "reason": "不買區域監視選配就沒有位置的安全訊號；安全位只用網路回報，解鎖靠停止確認"
        },
        {
          "signals": [
            "DO710",
            "DO711"
          ],
          "from": "光柵或維修門觸發時停手臂",
          "to": "LC2、維修門與 NG 門（含請求開門）、換櫃模式、B 路低壓（SF-14）時停手臂與地軌（不含 LC1）",
          "reason": "NG 門與 B 路低壓要有輸出負責停手臂；台車口有人時手臂照常動"
        },
        {
          "signals": [
            "DI006",
            "DI007"
          ],
          "from": "請求手臂停在安全位並解鎖",
          "to": "請求進入：手臂停到可停點並靜止後解鎖",
          "reason": "手臂故障回不了安全位時，維修門也要能打開"
        },
        {
          "signals": [
            "DI203",
            "DI204",
            "DI205",
            "DO201"
          ],
          "from": "中段止擋",
          "to": "備用（預留、不安裝）",
          "reason": "B1 與 B2 之間只有 800 mm，放不下獨立的一台"
        },
        {
          "signals": [
            "DI308",
            "DI309",
            "DO302"
          ],
          "from": "防撞擋缸",
          "to": "備用（改用固定擋塊）",
          "reason": "機櫃進出都在 +X 側，擋塊不需要讓開"
        },
        {
          "signals": [
            "DI720",
            "DI721",
            "DI722",
            "DI723"
          ],
          "from": "靜音條件",
          "to": "換車／換櫃模式的在席條件",
          "reason": "人推的台車與機櫃不能用靜音"
        }
      ]
    },
    "handshakeNote": "換台車不和手臂交握，手臂照常動。"
  },
  "safetyDevices": [
    {
      "id": "LC1",
      "title": "台車口光柵",
      "at": [
        36,
        0,
        -950
      ],
      "span": 1000,
      "range": [
        300,
        2400
      ],
      "segments": 2,
      "note": "GL-R 25 mm 型最長的 GL-R96H 全長 1920，一段蓋不到 300～2400，改兩段串接；串接後的型號組合與反應時間待 Keyence",
      "parts": [
        [
          300,
          1350
        ],
        [
          1350,
          2400
        ]
      ],
      "build": "兩段各 1050 mm 只是 3D 示意；實際用型錄長度湊，合計 ≥ 2100、上緣不低於 2400，待 Keyence。每段是一組 lightCurtain，root.position.y 設在該段下緣；300 以下加落地支柱。兩段包成一個物件，保留 lc1／lc2 名稱與 set({ blocked }) 介面；CURTAIN_H 維持 2400；兩段都 tagPart(…, 'P-00081')（成本表 7-02 是 2 對、以口計，兩段串接算同一對）",
      "ref": "P-00081",
      "bomLine": "7-02"
    },
    {
      "id": "LC2",
      "title": "機櫃口光柵",
      "at": [
        7470,
        0,
        0
      ],
      "span": 1300,
      "range": [
        300,
        2400
      ],
      "segments": 2,
      "note": "同 LC1",
      "parts": [
        [
          300,
          1350
        ],
        [
          1350,
          2400
        ]
      ],
      "build": "兩段各 1050 mm 只是 3D 示意；實際用型錄長度湊，合計 ≥ 2100、上緣不低於 2400，待 Keyence。每段是一組 lightCurtain，root.position.y 設在該段下緣；300 以下加落地支柱。兩段包成一個物件，保留 lc1／lc2 名稱與 set({ blocked }) 介面；CURTAIN_H 維持 2400；兩段都 tagPart(…, 'P-00081')（成本表 7-02 是 2 對、以口計，兩段串接算同一對）",
      "ref": "P-00081",
      "bomLine": "7-02"
    },
    {
      "id": "ES6",
      "title": "急停（維修門 2 旁）",
      "at": [
        3160,
        1100,
        1530
      ],
      "note": "示意；圍籬外",
      "ref": "P-00080",
      "bomLine": "7-04",
      "build": "和第一段相同的 estop 模型，建好後 tagPart(e, 'P-00080')（成本表 7-04 共 7 顆＝第一段 5 顆＋ES6、ES7）"
    },
    {
      "id": "ES7",
      "title": "急停（圍籬內維修空間）",
      "at": [
        1050,
        1100,
        720
      ],
      "note": "示意；圍籬柱 −Z 面",
      "ref": "P-00080",
      "bomLine": "7-04",
      "build": "和第一段相同的 estop 模型，建好後 tagPart(e, 'P-00080')（成本表 7-04 共 7 顆＝第一段 5 顆＋ES6、ES7）"
    },
    {
      "id": "PR1",
      "title": "區內預復歸 1（維修空間）",
      "at": [
        980,
        1100,
        720
      ],
      "note": "示意"
    },
    {
      "id": "PR2",
      "title": "區內預復歸 2（維修通道）",
      "at": [
        2130,
        1100,
        1000
      ],
      "note": "示意；和 FRL1 共用中間柱，裝在圍籬內側"
    },
    {
      "id": "PR3",
      "title": "區內預復歸 3（機櫃口內側，輔助）",
      "at": [
        6400,
        1100,
        1440
      ],
      "note": "示意；圍籬 +Z 側柱內側，看得到機櫃前緣到手臂之間。DI759"
    },
    {
      "id": "SC1",
      "title": "機櫃口區域安全掃描器",
      "at": [
        5900,
        300,
        -750
      ],
      "note": "示意；涵蓋機櫃前緣到手臂之間，DI757、DI758。型號與涵蓋待選，一台蓋不到機櫃兩側時加第二台。位置用 150 方塊比對過 Type A、Type B、1U 整段時間，不碰夾具、機櫃與 D 站線槽；掃描視野要在 3D 另外驗",
      "boxes": [
        {
          "at": [
            5900,
            300,
            -750
          ],
          "size": [
            150,
            150,
            150
          ]
        },
        {
          "at": [
            5900,
            112,
            -750
          ],
          "size": [
            80,
            225,
            80
          ],
          "note": "落地支架（示意）"
        }
      ],
      "ref": "P-00021",
      "bomLine": "7-11",
      "model": "safety-scanner",
      "build": "core 的 safetyScanner（@core/models/equipment.js，模型 id safety-scanner）：機身底面中心放在落地支架頂面（y 225），保護區朝向機櫃前緣到手臂之間；建好後 tagPart(sc, 'P-00021')，否則成本表 7-11 的 bom 檢查不過。保護區是示意的半透明區域（不是實體），實際涵蓋待選型後驗證；落地支架照 boxes 第 2 個方塊"
    },
    {
      "id": "SG1",
      "title": "機櫃口側擋板（左右各 1，隨 Type A／B 換寬）",
      "at": [
        7045,
        1260,
        0
      ],
      "span": 1300,
      "gap": {
        "Type A": 350,
        "Type B": 200
      },
      "note": "示意；開口 1300，Type A 寬 600 兩側各留 350、Type B 寬 900 各留 200。每側兩片：縱板固定，從機櫃口柱旁（x 7445）往 −X 到 x 7045；橫板在 x 7045，補到離機櫃側面 20 mm（Type B 機櫃後緣只到 x 7066，橫板不能再往後）。橫板換寬：Type A 320 mm、Type B 170 mm，和機櫃定位銷一起換。下緣離地 120，跨過導軌與夾緊缸",
      "boxes": [
        {
          "at": [
            7245,
            1260,
            650
          ],
          "size": [
            400,
            2280,
            20
          ],
          "note": "縱板（固定）：機櫃口柱旁往 −X"
        },
        {
          "variant": "Type A",
          "at": [
            7045,
            1260,
            480
          ],
          "size": [
            20,
            2280,
            320
          ],
          "note": "橫板 Type A：z 320～640"
        },
        {
          "variant": "Type B",
          "at": [
            7045,
            1260,
            555
          ],
          "size": [
            20,
            2280,
            170
          ],
          "note": "橫板 Type B：z 470～640"
        },
        {
          "at": [
            7245,
            1260,
            -650
          ],
          "size": [
            400,
            2280,
            20
          ],
          "note": "縱板（固定）：機櫃口柱旁往 −X"
        },
        {
          "variant": "Type A",
          "at": [
            7045,
            1260,
            -480
          ],
          "size": [
            20,
            2280,
            320
          ],
          "note": "橫板 Type A：z 320～640"
        },
        {
          "variant": "Type B",
          "at": [
            7045,
            1260,
            -555
          ],
          "size": [
            20,
            2280,
            170
          ],
          "note": "橫板 Type B：z 470～640"
        }
      ]
    },
    {
      "id": "EN1",
      "title": "手持致能開關插座",
      "at": [
        60,
        1000,
        600
      ],
      "note": "示意；維修門 1 內側，A、B 站手動操作用；只有手動模式才有效（SF-10）"
    },
    {
      "id": "SP1",
      "title": "可拆維修板（−Z 側圍籬）",
      "at": [
        3125,
        1000,
        -1500
      ],
      "range": [
        2500,
        3750
      ],
      "note": "JB2、VB2 對應的那一片圍籬板（x 2500～3750）做成要用工具拆、螺絲不脫落；拆下前要停機上鎖。圍籬外要有走道，待現場確認"
    }
  ],
  "innerGuard": "前提：台車區內隔柵（z −450、x 100～1200）與升降塔封板（朝手臂側、朝輸送線側，只留伺服器開口）已裝；3D 已經有。沒有裝的話，台車口有人時要全線停。",
  "railLaser": {
    "ref": "AI402、AI403",
    "when": "C 放開拉鉤、確認中軌伸出量（TCP x 5068、0.5 s，手上沒有伺服器）",
    "lineOfSight": "這時側夾張開 40、撥爪外退 25、拉鉤抬起，Z ±243.6～247.9、Y ±15 的正前方沒有遮擋（夾具模型射線 9/9，兩側、1U 與 2U）。插入起點側夾是夾緊的，正前方 60 mm 處就是夾墊，不能在那裡量",
    "distance": "鏡頭到中軌前端 400 mm（中軌前端在 X 332）",
    "open": [
      "安裝位置已定（第一段 3D），選型後核對機身尺寸：目前抓 26 × 36 × 20 mm、每支 ≤ 0.15 kg",
      "中軌前端厚只有 4.3 mm，光斑要在 2 mm 以下（光軸 Z 246，中軌截面 Z 243～248.5），側向偏 2 mm 就打空；可能要改線雷射或在中軌勾片上加反射面，POC 要驗",
      "單點雷射只有 X 向；−Z 側中軌的 Y、Z 偏差沒有直接量測，列入誤差預算的「量不到」那一類，靠 ±2 mm 浮動與導入倒角吸收；機櫃雷射 × 3 量的是機櫃前緣，只當粗定位"
    ],
    "insertStep": "插入起點原本的 1.5 s 不變：套用這次量到的值、補手臂重複精度、撥爪拉住拉扣",
    "position": "鏡頭 X −68、Y 8、Z ±246（夾具座標），沿 +X；機身在關把手撥銷的掃掠圈以內，支架從滑座導軌前端往前、再從撥桿停放位外側垂下。第一段 3D 已放好，光束路徑用射線查過",
    "firstUnit": "第一台（L9）沒有「放開拉鉤、確認中軌伸出量」這一步，AI402、AI403 用開場前量到的值（示意）",
    "interlock": "上機互鎖（三項都成立才准推入）：① 層號標籤和目標層一致；② +Z 側中軌前端的 Y、Z 在容許內（CAM2）；③ 左右伸出量差在容許內（AI402、AI403）。容許值由 POC 定",
    "partRef": "第一段 3D 標 P-00281，成本表匯入後改標 2-06 的新元件編號（見 partRelabel）"
  },
  "pneumatics": {
    "routes": {
      "A1": "A 站的洩壓路：全線停、台車口光柵、換台車、手動模式放開致能時洩壓",
      "A2": "B 站與夾具的洩壓路：只有全線停（急停、請求開維修門、維修門打開）與手動模式放開致能時洩壓",
      "B": "保壓路：任何停止都不洩壓；維修時手動洩壓並上鎖"
    },
    "dump": "A1、A2 各用 1 組認證的雙通道殘壓排放閥：SMC VP544-X538 或 VP744-X538（雙閥、附主閥位置檢出；依流量選尺寸，證書與料號向原廠索取確認）。兩個電磁線圈由兩點安全輸出分別控制，兩個主閥的位置各回授 1 點安全輸入，任一閥卡住時另一閥仍會排氣；下游壓力開關保留，用來確認殘壓已降、才允許開門與防墜爪動作",
    "actuators": [
      {
        "station": "A",
        "name": "台車夾緊缸 × 2",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥，裝在缸口"
      },
      {
        "station": "A",
        "name": "拉板軟爪擺動缸 × 2",
        "route": "A1",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "失去夾持力，軟爪停在原位",
        "hold": "不需要"
      },
      {
        "station": "A",
        "name": "防墜爪",
        "route": "A1",
        "valve": "單線圈",
        "powerOff": "彈簧卡入",
        "airOff": "彈簧卡入",
        "hold": "彈簧＋機械棘齒"
      },
      {
        "station": "B",
        "name": "止擋缸 × 2（B1、B2）",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "升起",
        "airOff": "彈簧升起",
        "hold": "不需要"
      },
      {
        "station": "B",
        "name": "B1 置中缸 × 2",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "退回",
        "airOff": "彈簧退回",
        "hold": "不需要"
      },
      {
        "station": "B",
        "name": "開把手升降缸 × 2",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "抬起",
        "airOff": "彈簧抬起",
        "hold": "不需要"
      },
      {
        "station": "B",
        "name": "開把手擺動缸 × 2",
        "route": "A2",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "不出力",
        "hold": "不需要"
      },
      {
        "station": "B",
        "name": "釋放鈕推銷缸 × 2",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "退回",
        "airOff": "彈簧退回",
        "hold": "不需要；實機沒有釋放鈕就刪"
      },
      {
        "station": "B",
        "name": "離子風棒氣源",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "關",
        "airOff": "關",
        "hold": "不需要"
      },
      {
        "station": "B",
        "name": "B2 頂升缸",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥，裝在缸口"
      },
      {
        "station": "D",
        "name": "機櫃夾緊缸 × 4",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥，裝在缸口"
      },
      {
        "station": "夾具",
        "name": "滑座無桿缸 × 2（托板、側夾臂）",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥裝在缸口，或桿鎖"
      },
      {
        "station": "夾具",
        "name": "支撐梁缸",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥，裝在缸口"
      },
      {
        "station": "夾具",
        "name": "側夾缸 × 2",
        "route": "B",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "止回閥保壓",
        "hold": "先導止回閥，裝在缸口"
      },
      {
        "station": "夾具",
        "name": "撥爪 X 滑台 × 2",
        "route": "A2",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "不出力",
        "hold": "不需要"
      },
      {
        "station": "夾具",
        "name": "撥爪外退缸 × 2",
        "route": "A2",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "不出力",
        "hold": "不需要"
      },
      {
        "station": "夾具",
        "name": "中軌拉鉤缸 × 2",
        "route": "A2",
        "valve": "雙線圈",
        "powerOff": "保持",
        "airOff": "不出力",
        "hold": "不需要"
      },
      {
        "station": "夾具",
        "name": "關把手擺動缸 × 2（三位置：停放 100°、勾住 90°、關閉 0°）",
        "route": "A2",
        "valve": "雙線圈 × 2：第一段閥 100°↔90°（DO412、DO413）、第二段閥 90°↔0°（DO414、DO415），左右共用",
        "powerOff": "保持",
        "airOff": "不出力",
        "hold": "不需要",
        "interlock": "過壓或插入 NG 旗標成立時禁止輸出 DO414；NG 拉出只動第一段，用 DI424、DI427 確認"
      },
      {
        "station": "夾具",
        "name": "浮動鎖定缸",
        "route": "A2",
        "valve": "單線圈",
        "powerOff": "鎖定",
        "airOff": "彈簧鎖定",
        "hold": "不需要"
      }
    ],
    "note": "彈簧方向是設計要求，氣缸選型時要照這張表選。雙線圈只保住閥位，斷氣或氣管破裂時要靠缸口的保持元件。",
    "softStart": "A1、A2 各要有自己的緩啟動：氣源處理組的緩啟動閥（DO004）在兩路上游，只洩 A1 時它是全開的，恢復時 A1 會直接全壓。優先選緩啟動整合在 SMC 洩壓閥本體的型式；沒有的話用 AirTAC，裝在洩壓閥的進氣側（排氣在下游，不受影響）。型式待 SMC 確認，先不加輸出點。供氣前雙線圈閥先依磁簧切到缸目前那一側，停在行程中間的缸由 HMI 選方向",
    "reserved": "中段止擋（DI203～DI205、DO201）預留、不安裝，VB2 那一站裝盲板。機櫃防撞用固定擋塊，不用缸：機櫃進出都在 +X 側，擋塊不需要讓開（DI308、DI309、DO302 備用）",
    "restart": "急停或全線停洩掉 A2 路後，撥爪的雙線圈閥還停在原來的閥位，但撥爪不出力，拉扣會彈回、滑軌停在止點。復歸順序：① 恢復 A2 供氣前，先把撥爪閥的命令切到「回原位、外退」（DO407、DO409），否則一供氣撥爪就會自己動作；② 供氣，確認 DI411、DI413、DI414、DI416 到位；③ 重新扣住拉扣，再走 NG 退回。插入中斷的伺服器一律走 NG 退回，不接著推"
  },
  "placement": {
    "at": "外框中心（場景座標）",
    "size": "世界 X／Y／Z 的長度",
    "face": "盒門或正面朝的方向；沒有 face 的沿用第一段現有模型，或只有示意外形",
    "electricalDevice": {
      "±Z": "size 不變、d ＝ sizeZ；朝 +Z 時 rotation.y ＝ 0、朝 −Z 時 rotation.y ＝ π",
      "±X": "size 改成 [sizeZ, sizeY, sizeX]、d ＝ sizeX；朝 +X 時 rotation.y ＝ π/2、朝 −X 時 rotation.y ＝ −π/2",
      "mountPoint": "安裝點 ＝ at − 朝向 × d ÷ 2（electricalDevice 的機身在本地 z 0～d，安裝點是背面）"
    },
    "local": "components[].local 是跟著機構動的元件：parent 是第一段的群組名稱，at 是該群組座標的外框中心",
    "useExisting": "useExisting: true 的元件用第一段現有模型，不要再呼叫 electricalDevice。只在現有模型上掛 userData.electrical（free: true），再把一個直接子網格標 userData.electricalBody ＝ true；沒標的話電盤檢視點不到，重疊檢查也會用整組外框。"
  },
  "fingerprint": {
    "why": "第二段開工前平台會記下第一段的排程指紋：有名稱而且會動的物件的軌跡（容差 0.5 mm），加上空間檢核每一列的文字。不同就退回。",
    "keep": [
      "gripper air hose 4 條、forearm dress pack：名稱、父物件、先後順序不動；要重畫時用同一個名稱、同一個父物件",
      "sensor-led、gripper remote io：名稱、父物件、先後順序不動。新增的感測器與指示燈排在原有的後面",
      "cable chain run：換成真的拖鏈 CH2 時，在原位置留一個同名的空 Object3D 照原公式移動：x ＝（底座 x − 37 ＋ 3050）÷ 2、y 155、z 395；只拿掉網格",
      "CH2 移動端托架：放在 robot cell 底下的跟隨群組，每格只跟底座的 x；不要掛在 robot 或 rail carriage 底下，否則「插入時手臂橫向包絡」那一列會由 z −540～350 變成 −540～465",
      "CH4：掛在 lift carriage 底下，但建好後要移除「CH4 / continuous guide」，否則「換台車：空車拉出」那一列會由 11 mm 變成 −43 mm、不通過；備選是保留導板、改放場景層的跟隨群組（兩種都實測過）",
      "懸垂線要加粗時只改顯示的粗細，不改 physics.js 的 radius",
      "OT2 頂面 ≤ 2550（目前 2545），否則「所有設備最高點」那一列會變",
      "CAM2 換感光元件與姿態不影響指紋（實測過）"
    ],
    "doneInSegment1": [
      "JB5：3 台模組立放並排，外形 130 × 65 × 240，中心在夾具座標 (−170, 283, 0)，物件仍叫 gripper remote io；本體上的氣管已重畫（仍是 4 條）",
      "懸垂線的線尾：JB5 頂面中心（Y 315.5），半徑 14",
      "中軌雷射 AI402、AI403：鏡頭 X −68、Y 8、Z ±246，沿 +X，距離 400；支架由滑座導軌前端垂下",
      "位置雷射 AI410～AI413 的位置與支架（AI413 橫躺，經 45° 反射鏡朝上）",
      "把手齊平感測：機身前端 X −62、Z ±118、Y 2U −30／1U −14",
      "夾具重量表 GRIP_ITEMS：加上小拖鏈 0.9、支撐梁收線 0.15、齊平放大器 0.1，合計 53.85 kg（上限 54）；滑座無桿缸的重心改成導軌正下方",
      "HMI 面板中心高 1460（下緣 1307，高過手臂控制器櫃頂 1300）",
      "楔形轉接板的方向"
    ]
  },
  "partRelabel": {
    "why": "成本表把 P-00281 改成只剩承接台層板雷射 1 支（3-12），夾具與機櫃的 5 支換成新元件。第一段 3D 還標 P-00281；同編號超量時 bom 檢查不會報錯，要照下表自己改",
    "when": "成本表匯入、新元件有編號之後",
    "items": [
      {
        "signals": [
          "AI402",
          "AI403"
        ],
        "from": "P-00281",
        "toBomLine": "2-06",
        "where": "web/js/robot.js 的中軌雷射 × 2；web/js/sequence.js「C 中軌量測與對位補償」的說明文字"
      },
      {
        "signals": [
          "AI300",
          "AI301",
          "AI302"
        ],
        "from": "P-00281",
        "toBomLine": "5-03",
        "where": "web/js/rack.js 的機櫃雷射 × 3"
      },
      {
        "signals": [
          "AI100"
        ],
        "keep": "P-00281",
        "bomLine": "3-12",
        "where": "web/js/cell.js 的承接台層板雷射與它的說明文字，不改"
      }
    ],
    "note": "元件編號與說明文字（事件的 sub）不在指紋比對範圍，改了指紋與空間檢核都相同（實測）。程式註解裡的編號一起改"
  }
};

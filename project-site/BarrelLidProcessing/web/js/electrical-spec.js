// 第二段已確認配置的部署資料；來源：segment2.json 第 2 版。尺寸、容量與未定型號均為示意。
export const ELECTRICAL = {
  "cabinet": {
    "id": "CB1",
    "center": [
      -1100,
      950,
      -700
    ],
    "size": [
      600,
      1700,
      500
    ],
    "yaw": -90,
    "door": "-X",
    "plinth": 100,
    "note": "照第一段 CB1 位置與尺寸（寬 600 沿世界 Z、深 500 沿世界 X、高 1700＋底座 100）。cabinetShell 的門在本地 +Z，所以建在繞 Y 轉 −90° 的群組內（本地 +Z → 世界 −X、本地 +X → 世界 +Z）。櫃前（−X）留 800 mm 維修通道。",
    "panel": [
      560,
      1300
    ],
    "panelCenter": [
      0,
      170
    ],
    "rows": [
      {
        "row": 1,
        "y": 300
      },
      {
        "row": 2,
        "y": 160
      },
      {
        "row": 3,
        "y": 5
      },
      {
        "row": 4,
        "y": -150
      },
      {
        "row": 5,
        "y": -350
      }
    ],
    "entries": [
      {
        "id": "G1",
        "x": -240,
        "z": 50,
        "hole": 32,
        "wire": 12,
        "use": "廠務電源進線"
      },
      {
        "id": "G2",
        "x": -240,
        "z": -150,
        "hole": 30,
        "wire": 11,
        "use": "RC8A → 手臂馬達／編碼器"
      },
      {
        "id": "G3",
        "x": -150,
        "z": -150,
        "hole": 22,
        "wire": 8,
        "use": "JB1 動力（主軸變頻器輸出、閥島 24 V）"
      },
      {
        "id": "G4",
        "x": -60,
        "z": -150,
        "hole": 22,
        "wire": 8,
        "use": "JB1 訊號（相機 GigE、EtherNet/IP、光源、類比、觸發）"
      },
      {
        "id": "G5",
        "x": 30,
        "z": -150,
        "hole": 20,
        "wire": 7,
        "use": "D1 → 滑台馬達動力＋編碼器"
      },
      {
        "id": "G6",
        "x": 120,
        "z": -150,
        "hole": 26,
        "wire": 9,
        "use": "拖鏈束（旋轉台伺服、JB2 網路與 24 V、背光盤頻閃）"
      },
      {
        "id": "G7",
        "x": 210,
        "z": -150,
        "hole": 24,
        "wire": 9,
        "use": "焊槍管束（加熱器電源、送條訊號）"
      },
      {
        "id": "G8",
        "x": 60,
        "z": 50,
        "hole": 18,
        "wire": 6,
        "use": "安全與操作（HMI、光柵 LC2、門鎖、急停、三色燈）"
      },
      {
        "id": "G9",
        "x": 180,
        "z": 50,
        "hole": 16,
        "wire": 5,
        "use": "集塵機動力"
      },
      {
        "id": "G10",
        "x": -120,
        "z": 50,
        "hole": 12,
        "wire": 4,
        "use": "光柵 LC1"
      }
    ],
    "entriesNote": "entries 是櫃內本地座標（x 沿世界 +Z、z 朝門＝世界 −X）；世界位置：x = −1100 − z、z = −700 + x。頂板厚 20。"
  },
  "components": [
    {
      "id": "QS1",
      "kind": "isolator",
      "title": "總電源隔離開關",
      "size": [
        54,
        85,
        70
      ],
      "role": "power",
      "category": "ac",
      "source": null,
      "row": 1,
      "model": "3P 63 A，櫃門把連動（示意）",
      "description": "檢修時隔離整台設備；現場電源規格待確認"
    },
    {
      "id": "QF1",
      "kind": "breaker",
      "title": "手臂控制器支路",
      "size": [
        36,
        85,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "2P 20 A（示意）",
      "description": "RC8A 單相 200～230 V"
    },
    {
      "id": "QF2",
      "kind": "breaker",
      "title": "伺服支路",
      "size": [
        54,
        85,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 20 A（示意）",
      "description": "滑台與旋轉台伺服驅動器"
    },
    {
      "id": "QF3",
      "kind": "breaker",
      "title": "主軸變頻器支路",
      "size": [
        54,
        85,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "3P 20 A（示意）",
      "description": "經 KM4 安全接觸器供電給 VFD1"
    },
    {
      "id": "QF4",
      "kind": "breaker",
      "title": "熱風加熱支路",
      "size": [
        36,
        85,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "2P 20 A（示意）",
      "description": "經 KM3 安全接觸器供電給 HC1"
    },
    {
      "id": "QF5",
      "kind": "breaker",
      "title": "控制電源支路",
      "size": [
        36,
        85,
        75
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "2P 10 A（示意）",
      "description": "24 V 電源 ×2、UPS（IPC、PLC）"
    },
    {
      "id": "QM1",
      "kind": "breaker",
      "title": "集塵機馬達保護",
      "size": [
        45,
        90,
        80
      ],
      "role": "power",
      "category": "ac",
      "source": "QS1",
      "row": 1,
      "model": "馬達保護斷路器 1.5 kW 220 V（示意）",
      "description": "新元件：集塵機風機過載與短路保護"
    },
    {
      "id": "KM1",
      "kind": "contactor",
      "title": "集塵機接觸器",
      "size": [
        45,
        85,
        80
      ],
      "role": "io",
      "category": "ac",
      "source": "QM1",
      "row": 2,
      "model": "AC-3 1.5 kW（示意）",
      "description": "新元件：PLC 控制啟停，輔助接點回授"
    },
    {
      "id": "KM3",
      "kind": "contactor",
      "title": "安全接觸器（熱風加熱）",
      "size": [
        45,
        85,
        80
      ],
      "role": "safety",
      "category": "ac",
      "source": "QF4",
      "row": 2,
      "model": "強制導引接點（示意）",
      "description": "新元件：線圈由 SC1 安全輸出控制；急停只切加熱，焊槍冷卻氣不斷"
    },
    {
      "id": "KM4",
      "kind": "contactor",
      "title": "安全接觸器（主軸）",
      "size": [
        45,
        85,
        80
      ],
      "role": "safety",
      "category": "ac",
      "source": "QF3",
      "row": 2,
      "model": "強制導引接點（示意）",
      "description": "新元件：線圈由 SC1 安全輸出控制，切斷主軸變頻器進線"
    },
    {
      "id": "PS1",
      "kind": "psu",
      "title": "24 VDC 控制電源",
      "size": [
        63,
        125,
        114
      ],
      "role": "power",
      "category": "ac",
      "source": "QF5",
      "row": 2,
      "model": "240 W 導軌式（含在 P-00076 電控櫃與配電）",
      "description": "PLC、I/O、安全、交換器、閥、感測器，估 7.6 A／10 A"
    },
    {
      "id": "PS2",
      "kind": "psu",
      "title": "24 VDC 視覺／量測電源",
      "size": [
        63,
        125,
        114
      ],
      "role": "power",
      "category": "ac",
      "source": "QF5",
      "row": 2,
      "model": "240 W 導軌式（含在 P-00076 電控櫃與配電）",
      "description": "相機、光源控制器、雷射、渦電流、紅外線，估 6 A／10 A；與控制電源分開，頻閃突波不干擾 PLC"
    },
    {
      "id": "PLC1",
      "kind": "plc",
      "title": "設備 PLC",
      "size": [
        100,
        90,
        95
      ],
      "role": "control",
      "category": "dc",
      "source": "PS1",
      "row": 3,
      "model": "Keyence KV-X CPU＋電源（P-00065）",
      "description": "站序、配方（孔位、管徑、錐角）、互鎖；EtherNet/IP 對 RC8A 與遠端 I/O，OPC UA 對 IPC"
    },
    {
      "id": "IO1",
      "kind": "io",
      "title": "數位 I/O",
      "size": [
        60,
        90,
        95
      ],
      "role": "io",
      "category": "signal",
      "source": "PLC1",
      "row": 3,
      "model": "KV 系列 64 DI／32 DO（P-00067）",
      "description": "變頻器、熱風控制器、KM1 回授、門鎖、三色燈、HMI 按鈕；高速輸出給相機觸發"
    },
    {
      "id": "AI1",
      "kind": "io",
      "title": "類比輸入 4 ch",
      "size": [
        30,
        90,
        95
      ],
      "role": "io",
      "category": "signal",
      "source": "PLC1",
      "row": 3,
      "model": "示意（新元件）",
      "description": "雷射位移、渦電流、紅外線測溫、熱風實際溫度；屏蔽雙絞線，與主軸動力分開走"
    },
    {
      "id": "AO1",
      "kind": "io",
      "title": "類比輸出 4 ch",
      "size": [
        30,
        90,
        95
      ],
      "role": "io",
      "category": "signal",
      "source": "PLC1",
      "row": 3,
      "model": "示意（新元件）",
      "description": "主軸轉速、熱風設定溫度、送條速度、備用"
    },
    {
      "id": "MC1",
      "kind": "plc",
      "title": "EtherCAT 運動單元",
      "size": [
        35,
        90,
        95
      ],
      "role": "motion",
      "category": "network",
      "source": "PLC1",
      "row": 3,
      "model": "Keyence KV-XH16EC（P-00066）",
      "description": "D1 滑台、D2 旋轉台"
    },
    {
      "id": "TB1",
      "kind": "io",
      "title": "相機觸發分配",
      "size": [
        40,
        80,
        60
      ],
      "role": "vision",
      "category": "signal",
      "source": "IO1",
      "row": 3,
      "model": "光耦隔離分配板（P-00226）",
      "description": "一個 PLC 高速輸出同時觸發相機與光源控制器"
    },
    {
      "id": "SC1",
      "kind": "safety",
      "title": "安全控制器",
      "size": [
        45,
        100,
        110
      ],
      "role": "safety",
      "category": "safety",
      "source": "PS1",
      "row": 3,
      "model": "Keyence GC-1000（P-00078）",
      "description": "急停 ×3、門鎖、光柵、滑台安全位置開關 ×2；輸出：RC8A 保護停止、伺服 STO、KM3／KM4、洩壓閥（輸入 14／16、輸出 6／6）"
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
      "row": 4,
      "model": "Moxa 16 埠管理型（P-00086）",
      "description": "PLC、RC8A、IPC、HMI、JB1、JB2、GC-1000"
    },
    {
      "id": "VL1",
      "kind": "light",
      "title": "光源控制器",
      "size": [
        50,
        120,
        100
      ],
      "role": "vision",
      "category": "dc",
      "source": "PS2",
      "row": 4,
      "model": "4 ch 頻閃控制器（P-00039）",
      "description": "第 1 通道環形光、第 2 通道背光盤；TB1 觸發"
    },
    {
      "id": "AMP1",
      "kind": "io",
      "title": "雷射位移計控制器",
      "size": [
        30,
        90,
        80
      ],
      "role": "io",
      "category": "dc",
      "source": "PS2",
      "row": 4,
      "model": "含在 P-00281（示意）",
      "description": "類比輸出到 AI1"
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
      "category": "network",
      "source": "SW1",
      "row": 4,
      "model": "工業電腦 32 GB（P-00172）",
      "description": "背光圓擬合、焊道外觀、同心度；相機走專用網路埠；與 PLC 交換 Ready／Busy／OK／NG 與補正值"
    },
    {
      "id": "D1",
      "kind": "drive",
      "title": "滑台伺服驅動器",
      "size": [
        55,
        170,
        170
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF2",
      "row": 5,
      "model": "Keyence SV3 1 kW（P-00068）",
      "description": "行程 1200 mm、附煞車；STO 由 SC1 硬接"
    },
    {
      "id": "D2",
      "kind": "drive",
      "title": "旋轉台伺服驅動器",
      "size": [
        55,
        170,
        170
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF2",
      "row": 5,
      "model": "示意（新元件；是否含在 P-00361 待確認）",
      "description": "馬達在滑座上，動力與編碼器走拖鏈 CH1；STO 由 SC1 硬接"
    },
    {
      "id": "VFD1",
      "kind": "drive",
      "title": "主軸變頻器",
      "size": [
        80,
        160,
        150
      ],
      "role": "motion",
      "category": "ac",
      "source": "KM4",
      "row": 5,
      "model": "含在 P-00353（示意）",
      "description": "1.5 kW、最高 24,000 rpm；零速訊號才可鬆拉刀與換工具"
    },
    {
      "id": "HC1",
      "kind": "drive",
      "title": "熱風控制器",
      "size": [
        100,
        150,
        120
      ],
      "role": "control",
      "category": "ac",
      "source": "KM3",
      "row": 5,
      "model": "含在 P-00355（示意）",
      "description": "加熱器、氣流監視、送條機；待機 > 300 °C 一直有氣流"
    },
    {
      "id": "RC1",
      "kind": "robot",
      "title": "手臂控制器 RC8A",
      "size": [
        357,
        94,
        320
      ],
      "role": "motion",
      "category": "ac",
      "source": "QF1",
      "mount": "floor",
      "at": [
        -110,
        -780,
        -80
      ],
      "model": "DENSO RC8A（P-00027）",
      "description": "放在櫃底層板（core robotController），背板下方左側；at 是櫃內本地座標的機身中心（櫃內底面 y −846、背板下緣 y −480）"
    },
    {
      "id": "UPS1",
      "kind": "psu",
      "title": "UPS 1.5 kVA",
      "size": [
        150,
        230,
        400
      ],
      "role": "power",
      "category": "ac",
      "source": "QF5",
      "mount": "floor",
      "at": [
        195,
        -728,
        -40
      ],
      "model": "在線式 1.5 kVA（P-00077）",
      "description": "只帶 IPC1 與 PLC1，斷電可存檔關機；放櫃底右側，at 是櫃內本地座標（機身中心）"
    },
    {
      "id": "JB1",
      "kind": "io",
      "title": "手臂立座接線盒（遠端 I/O＋閥島）",
      "size": [
        120,
        250,
        300
      ],
      "role": "io",
      "category": "network",
      "source": "SW1",
      "free": true,
      "at": [
        -315,
        200,
        120
      ],
      "model": "IP67 遠端 I/O 16 點 ×2（新元件）＋閥島 8 位（P-00169）",
      "description": "固定在立座 −X 面；工具架、料架、快換盤、夾爪感測與閥；at 是世界座標（機身中心），size 是世界 [x, y, z]"
    },
    {
      "id": "JB2",
      "kind": "io",
      "title": "滑座接線盒（遠端 I/O＋閥島）",
      "size": [
        70,
        120,
        200
      ],
      "role": "io",
      "category": "network",
      "source": "SW1",
      "free": true,
      "at": [
        310,
        360,
        -210
      ],
      "atFrame": "slide-carriage",
      "model": "IP67 遠端 I/O 16 點 ×1（新元件）＋閥島 2 位（P-00169）",
      "description": "固定在滑座板上（滑座本地座標，+X/−Z 角，旋轉台外殼外側、治具底板下方）；夾緊、背光盤升降、桶蓋有無"
    }
  ],
  "trays": [
    {
      "id": "OT0",
      "kind": "cableTray",
      "title": "櫃頂線架",
      "a": [
        -1050,
        1950,
        -980
      ],
      "b": [
        -1050,
        1950,
        -440
      ],
      "width": 220,
      "height": 40,
      "support": "電控櫃頂 2 支短支架（高 150，z −900 與 −520）"
    },
    {
      "id": "OT1",
      "kind": "cableTray",
      "title": "上方橋架",
      "a": [
        -1050,
        1950,
        -930
      ],
      "b": [
        -510,
        1950,
        -930
      ],
      "width": 120,
      "height": 40,
      "support": "OT0 與 HB1 立柱 −X 面托架；跨過圍籬（1800）時下緣 1930"
    },
    {
      "id": "OT2",
      "kind": "cableTray",
      "title": "櫃頂到圍籬轉接",
      "a": [
        -1050,
        1950,
        -440
      ],
      "b": [
        -800,
        1950,
        -440
      ],
      "width": 46,
      "height": 16,
      "support": "OT0 端部＋圍籬立柱托架，在 x −800 往下接 FT1"
    },
    {
      "id": "VP1",
      "kind": "cableTray",
      "title": "HB1 立柱線槽",
      "a": [
        -470,
        40,
        -885
      ],
      "b": [
        -470,
        2440,
        -885
      ],
      "width": 46,
      "height": 16,
      "support": "焊槍管束立柱 HB1（80 × 80）+Z 面"
    },
    {
      "id": "FD1",
      "kind": "floorDuct",
      "title": "地面線槽（手臂）",
      "points": [
        [
          -470,
          20,
          -880
        ],
        [
          -470,
          20,
          0
        ],
        [
          -260,
          20,
          0
        ]
      ],
      "width": 100,
      "height": 40,
      "support": "地面，附蓋"
    },
    {
      "id": "FD2",
      "kind": "floorDuct",
      "title": "地面線槽（滑台）",
      "points": [
        [
          -470,
          20,
          -395
        ],
        [
          300,
          20,
          -395
        ]
      ],
      "width": 60,
      "height": 40,
      "support": "地面，附蓋；離工具架前緣 25 mm"
    },
    {
      "id": "ST1",
      "kind": "cableTray",
      "title": "滑台側面線槽",
      "a": [
        300,
        120,
        -365
      ],
      "b": [
        2750,
        120,
        -365
      ],
      "width": 30,
      "height": 40,
      "support": "滑台底座 −Z 面（固定件）；下方排氣罩底板 y 0～16、上方拖鏈 y ≥ 157"
    },
    {
      "id": "FT1",
      "kind": "cableTray",
      "title": "圍籬上緣線槽",
      "points": [
        [
          -800,
          1810,
          -440
        ],
        [
          -800,
          1810,
          1200
        ],
        [
          1350,
          1810,
          1200
        ],
        [
          1350,
          1810,
          575
        ]
      ],
      "width": 46,
      "height": 16,
      "support": "圍籬上框；不經過後側（−Z）圍籬上的集塵風管支架"
    }
  ]
};

import type { TecXpSimulator } from './tecSimulator.ts'

export interface LabCheckItem {
  id: string
  label: string
  check: (sim: TecXpSimulator) => boolean
}

export interface LabExampleSnippet {
  id: string
  title: string
  runHint: string
  sections: Array<{ addr: number; asm?: string; words?: number[] }>
}

export interface TecExperimentDef {
  id: string
  code: string
  title: string
  category: '自由设计' | '脱机硬件部件' | '联机整机与系统' | '可编程控制器与大实验'
  summary: string
  objectives: string[]
  wiringGuide: string[]
  switchTarget: string
  recommendedTab: 'terminal' | 'mach' | 'zif' | 'guide'
  autoSetup: (sim: TecXpSimulator) => void
  checks: LabCheckItem[]
  examples?: LabExampleSnippet[]
}

export const TEC_EXPERIMENTS: TecExperimentDef[] = [
  {
    id: 'free',
    code: 'FREE',
    title: '自由连线与数字电路自主设计',
    category: '自由设计',
    summary: '空白面板模式：可自由使用 48 位开关、32 位 LED、AM2901、AM2910、3 个 40P ZIF 锁紧座（14 种 74LS/SRAM 芯片）任意搭接电路。',
    objectives: [
      '自由选择单线（支持叠插）或 8 芯/20 芯彩虹排线连接任意插孔与排针',
      '可在右侧 IC1/IC2/IC3 插入 74LS00/04/08/32/86/138/139/161/181/244/245/273/377/HM6116 等芯片自由搭电路',
      '实时检测 VCC-GND 短路、三态总线冲突 (X 态) 并支持导出/导入 JSON 电路工程',
    ],
    wiringGuide: [
      '示例 1（基础开关点亮 LED）：用单线把 /G5 接 GND，再用 8 芯彩虹排线把 DP*P5 连到 H3，拨动 K57–K50 即可点亮 H3 指示灯',
      '示例 2（ZIF 芯片实验）：在 IC1 插入 74LS138，连 IC1-16→VCC、IC1-8→GND、IC1-6→VCC、IC1-4/5→GND，K02/01/00 接 A/B/C，/Y0–/Y7 接 H0 指示灯',
    ],
    switchTarget: '按设计需求自由设置 4 路分区电源及模式开关',
    recommendedTab: 'zif',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.state.mainPower = true
      sim.state.sw1Mach = false
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = false
      sim.state.sw4Fpga = false
      sim.setZifChip('IC1', '74LS138')
      // Wire a live 74LS138 3-to-8 decoder demo on IC1 so user sees ZIF free-wiring immediately!
      sim.addSingleWire('IC1_VCC1', 'IC1_P16', '#ef4444', 'VCC')
      sim.addSingleWire('IC1_GND1', 'IC1_P8', '#475569', 'GND')
      sim.addSingleWire('IC1_VCC2', 'IC1_P6', '#ef4444', 'G1=1')
      sim.addSingleWire('IC1_GND2', 'IC1_P4', '#475569', '/G2A=0')
      sim.addSingleWire('IC1_GND2', 'IC1_P5', '#475569', '/G2B=0')
      sim.addSingleWire('K00', 'IC1_P1', '#3b82f6', 'A')
      sim.addSingleWire('K01', 'IC1_P2', '#22c55e', 'B')
      sim.addSingleWire('K02', 'IC1_P3', '#eab308', 'C')
      sim.addSingleWire('IC1_P15', 'S_H0_0', '#f97316', '/Y0')
      sim.addSingleWire('IC1_P14', 'S_H0_1', '#f97316', '/Y1')
      sim.addSingleWire('IC1_P13', 'S_H0_2', '#f97316', '/Y2')
      sim.addSingleWire('IC1_P12', 'S_H0_3', '#f97316', '/Y3')
      sim.addSingleWire('IC1_P11', 'S_H0_4', '#a855f7', '/Y4')
      sim.addSingleWire('IC1_P10', 'S_H0_5', '#a855f7', '/Y5')
      sim.addSingleWire('IC1_P9', 'S_H0_6', '#a855f7', '/Y6')
      sim.addSingleWire('IC1_P7', 'S_H0_7', '#a855f7', '/Y7')
      sim.evaluateCombinational()
    },
    checks: [
      { id: 'f1', label: '无电源短路且无总线冲突', check: (s) => !s.state.shortCircuit && s.state.conflicts.length === 0 },
      { id: 'f2', label: '面板存在至少 1 条自定义连线', check: (s) => s.state.wires.length > 0 },
    ],
  },
  {
    id: 'exp1',
    code: '实验 1',
    title: '脱机运算器实验 (4×AM2901 16位 ALU)',
    category: '脱机硬件部件',
    summary: '关闭 MACH/AM2910/FPGA，仅开启开关 3（AM2901），用 3 组开关提供 21 位控制信号、2 组开关经 74LS244 互斥提供 16 位数据总线 DB。',
    objectives: [
      '掌握 4 片 AM2901 级联为 16 位运算器的 21 位控制信号排列（A3–A0, B3–B0, I8–I0, /OE, RAM15, RAM0, C0）',
      '理解数据开关（74LS244 /G）与运算器输出（AM2901 /OE）在数据总线 DB 上的三态互斥关系',
      '验证压 START 前（组合 ALU 立即输出）与压 START 后（上升沿写入通用寄存器 R0–R15）的时序区别',
    ],
    wiringGuide: [
      '分区电源：开关 3 打开（AM2901），开关 1、2、4 关闭；运行方式 Step/Handis/LINK = 100',
      '单线连接：VCC → MIO（禁止内存与串口占用总线）',
      '控制通路（24 位）：排线 DP*P5→ALU_Control1 (A3..A0, B3..B0)、DP*P4→ALU_Control2 (I8..I1)、DP*P3→ALU_Control3 (I0, OE, RAM15, RAM0, C0)',
      '使能控制开关 74LS244：单线将 /G5、/G4、/G3 全部接 GND',
      '数据通路（16 位）：排线 DP*P1→DP*DBH、DP*P0→DP*DBL；装数时 /G1、/G0 接 GND 且 OE=1，观察结果时断开 /G1、/G0（或拨高）且 OE=0',
    ],
    switchTarget: '开关3=ON (1,2,4=OFF) · 模式=100 · /G5,/G4,/G3=GND',
    recommendedTab: 'guide',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.state.mainPower = true
      sim.state.sw1Mach = false
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = true
      sim.state.handisMode = false
      sim.state.linkMode = false
      // VCC -> MIO (disable memory/UART)
      sim.addSingleWire('SYS_VCC', 'MIO', '#ef4444', 'VCC→MIO')
      // Enable /G5, /G4, /G3 -> GND (control switches always active)
      sim.addSingleWire('G5', 'SYS_GND', '#3b82f6', '/G5→GND')
      sim.addSingleWire('G4', 'SYS_GND', '#22c55e', '/G4→GND')
      sim.addSingleWire('G3', 'SYS_GND', '#eab308', '/G3→GND')
      // Enable /G1, /G0 -> GND initially for loading D1->R0 (remember to remove or set OE=1 to avoid DB conflict!)
      sim.addSingleWire('G1', 'GND_LUG', '#a855f7', '/G1→GND')
      sim.addSingleWire('G0', 'GND_LUG', '#a855f7', '/G0→GND')
      // 3 ribbon cables for 21-bit ALU control
      sim.addRibbonCable('DP*P5', 'ALU_Control1', false, 'A3-0,B3-0')
      sim.addRibbonCable('DP*P4', 'ALU_Control2', false, 'I8-I1')
      sim.addRibbonCable('DP*P3', 'ALU_Control3', false, 'I0,OE,R15,R0,C0')
      // 2 ribbon cables for 16-bit DB data input
      sim.addRibbonCable('DP*P1', 'DP*DBH', false, 'DB15-8')
      sim.addRibbonCable('DP*P0', 'DP*DBL', false, 'DB7-0')
      // Preset switches for Manual P.9-10 Row 1: D1=0305H -> R0 (A=0, B=0, I8..0=011_000_111, OE=1, R15=0, R0=0, C0=0)
      sim.setDataSwitchGroup(5, 0x00) // A=0, B=0
      sim.setDataSwitchGroup(4, 0b01100011) // I8..I1 = 01100011
      sim.setDataSwitchGroup(3, 0b11000000) // I0=1, OE=1 (Hi-Z so DB switches drive safely!), RAM15=0, RAM0=0, C0=0
      sim.setDataSwitchGroup(1, 0x03) // DB15..8 = 03H
      sim.setDataSwitchGroup(0, 0x05) // DB7..0 = 05H
      sim.evaluateCombinational()
    },
    checks: [
      { id: 'e1_pwr', label: '分区电源仅打开开关 3（AM2901），开关 1/2/4 关闭', check: (s) => s.state.sw3Alu && !s.state.sw1Mach && !s.state.sw2Am2910 && !s.state.sw4Fpga },
      { id: 'e1_mio', label: '单线已连接 VCC ↔ MIO（禁止主存与串口）', check: (s) => s.netlist.arePinsConnected('SYS_VCC', 'MIO') },
      { id: 'e1_ctrl', label: '3 组开关排线已接入 ALU_Control1/2/3 且 /G 接地使能', check: (s) => s.netlist.areHeadersConnected('DP*P5', 'ALU_Control1') && s.netlist.areHeadersConnected('DP*P4', 'ALU_Control2') && s.netlist.areHeadersConnected('DP*P3', 'ALU_Control3') && s.netlist.arePinsConnected('G5', 'SYS_GND') && s.netlist.arePinsConnected('G4', 'SYS_GND') && s.netlist.arePinsConnected('G3', 'SYS_GND') },
      { id: 'e1_db', label: '2 组开关排线已连接至 DP*DBH / DP*DBL（16 位数据输入）', check: (s) => s.netlist.areHeadersConnected('DP*P1', 'DP*DBH') && s.netlist.areHeadersConnected('DP*P0', 'DP*DBL') },
      { id: 'e1_noclash', label: '数据总线 DB 无三态冲突（G=0 时 OE=1，或 OE=0 时 G≠0）', check: (s) => s.state.conflicts.length === 0 },
    ],
  },
  {
    id: 'exp2',
    code: '实验 2',
    title: '基础汇编语言程序设计 (WinPc-Ec16 联机)',
    category: '联机整机与系统',
    summary: '连接串口与 SEL_signal↔DP*IRL 排线，使用 WinPc-Ec16 终端的 A/U/G/T/P/R/D/E 命令编写并运行 TEC-XP-II 16 位汇编程序。',
    objectives: [
      '掌握监控命令 A（汇编）、U（反汇编）、G（执行）、T/P（单步）、R（寄存器）、D/E（内存读写）',
      '熟悉 30 条基本指令格式、R4 堆栈指针约定与 8251 串口查询输出（OUT 80 / IN 81 / SHR R0 / JRNC）',
      '完成输出字符、1~10 累加和、大小写转换子程序调用等经典实验',
    ],
    wiringGuide: [
      '连接 COM1 串口线（右上串口开关打开）',
      '8 芯彩虹排线连接：SEL_signal ↔ DP*IRL（提供 8251 端口译码信号）',
      '运行方式开关 Step/Handis/LINK = 000；打开开关 1、2、3，关闭开关 4',
      '按 RESET → START，在右侧「WinPc-Ec16 终端」点击「自动搜索串口」即可联机编程',
    ],
    switchTarget: '开关1,2,3=ON (4=OFF) · 模式=000 · COM1=已连',
    recommendedTab: 'terminal',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('microprogram')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = true
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = false
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口端口译码')
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'e2_pwr', label: '开关 1、2、3 打开，开关 4 关闭，运行方式为 000', check: (s) => s.state.sw1Mach && s.state.sw2Am2910 && s.state.sw3Alu && !s.state.sw4Fpga && !s.state.stepMode && !s.state.handisMode && !s.state.linkMode },
      { id: 'e2_sel', label: '8 芯排线已连接 SEL_signal ↔ DP*IRL', check: (s) => s.netlist.areHeadersConnected('SEL_signal', 'DP*IRL') },
      { id: 'e2_com', label: 'COM1 串口线已接通', check: (s) => s.state.com1Connected },
    ],
    examples: [
      {
        id: 'ex2_1',
        title: '例 1：屏幕输出字符 6 (2000H)',
        runHint: '输入 G 2000 运行，屏幕将输出字符 6',
        sections: [{ addr: 0x2000, asm: `MVRD R0, 0036\nOUT 80\nRET` }],
      },
      {
        id: 'ex2_2',
        title: '例 2：循环输出数字 0~9 (2020H)',
        runHint: '输入 G 2020 运行，屏幕将依次输出 0123456789',
        sections: [
          {
            addr: 0x2020,
            asm: `MVRD R2, 000A\nMVRD R0, 0030\nOUT 80\nDEC R2\nJRZ 202E\nPUSH R0\nIN 81\nSHR R0\nJRNC 2028\nPOP R0\nINC R0\nJR 2024\nRET`,
          },
        ],
      },
      {
        id: 'ex2_az',
        title: '实验题(1)：输出 26 个大写字母 A~Z (2000H)',
        runHint: '输入 G 2000 运行，输出 ABCDEFGHIJKLMNOPQRSTUVWXYZ',
        sections: [
          {
            addr: 0x2000,
            asm: `MVRD R2, 001A\nMVRD R0, 0041\nOUT 80\nDEC R2\nJRZ 200E\nPUSH R0\nIN 81\nSHR R0\nJRNC 2008\nPOP R0\nINC R0\nJR 2004\nRET`,
          },
        ],
      },
      {
        id: 'ex2_4',
        title: '例 4：计算 1 到 10 的累加和 (2060H)',
        runHint: '输入 G 2060 运行，结束后用 R 命令查看 R1 = 0037H (十进制 55)',
        sections: [
          {
            addr: 0x2060,
            asm: `MVRD R1, 0000\nMVRD R2, 000A\nMVRD R3, 0000\nINC R3\nADD R1, R3\nCMP R3, R2\nJRNZ 2066\nRET`,
          },
        ],
      },
      {
        id: 'ex2_5',
        title: '例 5：子程序显示并转换 A~F 为小写写回内存 (2080H)',
        runHint: '输入 G 2080 运行，完成后输入 D 20F0 查看 0061~0066',
        sections: [
          { addr: 0x20f0, words: [0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046] },
          {
            addr: 0x2080,
            asm: `MVRD R3, 0006\nMVRD R2, 20F0\nLDRR R0, [R2]\nCALA 2100\nDEC R3\nJRZ 208B\nINC R2\nJR 2084\nRET`,
          },
          {
            addr: 0x2100,
            asm: `OUT 80\nMVRD R1, 0020\nADD R0, R1\nSTRR [R2], R0\nIN 81\nSHR R0\nJRNC 2105\nRET`,
          },
        ],
      },
    ],
  },
  {
    id: 'exp3',
    code: '实验 3',
    title: '存储器部件扩展实验 (HM6116 RAM vs HN58C65 EEPROM)',
    category: '联机整机与系统',
    summary: '将扩展地址/数据总线及 4K 片选、KMWE 写信号连至扩展 EEPROM 区，对比 RAM 断电易失性与 EEPROM 断电保持及 1ms 写延时特性。',
    objectives: [
      '理解主存地址空间译码分配（0000–1FFF 监控 ROM、2000–27FF 6116 RAM、4000–5FFF 扩展 58C65 EEPROM）',
      '亲自接线完成扩展存储器挂接，验证断电重启后 RAM 丢失而 EEPROM 保留',
      '验证 EEPROM 1ms 内部写周期：对比延时子程序 00FF（写丢数据）与 02FF（全部写入成功）',
    ],
    wiringGuide: [
      '保留联机基础连线：SEL_signal ↔ DP*IRL、COM1 接通、开关 1/2/3=ON、模式=000',
      '地址总线扩展：排线 DP*ABH ↔ SP*EABH、DP*ABL ↔ SP*EABL',
      '数据总线扩展：排线 DP*DBH ↔ SP*EDBH、DP*DBL ↔ SP*EDBL',
      '控制信号单线：4K ↔ EX/CS（选址 4000H–5FFFH）、KMWE ↔ EXWE（写使能）',
    ],
    switchTarget: '开关1,2,3=ON (4=OFF) · 模式=000 · 4根总线排线 + 2根控制单线',
    recommendedTab: 'terminal',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('microprogram')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = true
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = false
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
      sim.addRibbonCable('DP*ABH', 'SP*EABH', false, '扩展地址高8位')
      sim.addRibbonCable('DP*ABL', 'SP*EABL', false, '扩展地址低8位')
      sim.addRibbonCable('DP*DBH', 'SP*EDBH', false, '扩展数据高8位')
      sim.addRibbonCable('DP*DBL', 'SP*EDBL', false, '扩展数据低8位')
      sim.addSingleWire('CS_4K', 'EX_CS', '#ef4444', '4K→EX/CS')
      sim.addSingleWire('KMWE', 'EXWE', '#3b82f6', 'KMWE→EXWE')
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'e3_sel', label: '基础联机排线 SEL_signal ↔ DP*IRL 已连接', check: (s) => s.netlist.areHeadersConnected('SEL_signal', 'DP*IRL') },
      { id: 'e3_ab', label: '扩展地址总线 DP*ABH/L ↔ SP*EABH/L 已连接', check: (s) => s.isExtEepromWired().abWired },
      { id: 'e3_db', label: '扩展数据总线 DP*DBH/L ↔ SP*EDBH/L 已连接', check: (s) => s.isExtEepromWired().dbWired },
      { id: 'e3_ctrl', label: '单线 4K ↔ EX/CS 与 KMWE ↔ EXWE 已连接', check: (s) => s.isExtEepromWired().csWired && s.isExtEepromWired().weWired },
    ],
    examples: [
      {
        id: 'ex3_short_delay',
        title: 'EEPROM 写入测试 — 短延时 00FF（会因 1ms 忙态丢数据！）',
        runHint: '执行 G 2000 后输入 D 4000，观察部分单元写入失败',
        sections: [
          {
            addr: 0x2000,
            asm: `MVRD R0, 0000\nMVRD R2, 0010\nMVRD R3, 4000\nSTRR [R3], R0\nCALA 2200\nINC R0\nINC R3\nDEC R2\nJRNZ 2006\nRET`,
          },
          {
            addr: 0x2200,
            asm: `PUSH R3\nMVRD R3, 00FF\nDEC R3\nJRNZ 2203\nPOP R3\nRET`,
          },
        ],
      },
      {
        id: 'ex3_good_delay',
        title: 'EEPROM 写入测试 — 充足延时 02FF（0000~000F 全部写入成功）',
        runHint: '执行 G 2000 后输入 D 4000，验证 4000H–400FH 依次为 0000~000F，断电重启仍保持！',
        sections: [
          {
            addr: 0x2000,
            asm: `MVRD R0, 0000\nMVRD R2, 0010\nMVRD R3, 4000\nSTRR [R3], R0\nCALA 2200\nINC R0\nINC R3\nDEC R2\nJRNZ 2006\nRET`,
          },
          {
            addr: 0x2200,
            asm: `PUSH R3\nMVRD R3, 02FF\nDEC R3\nJRNZ 2203\nPOP R3\nRET`,
          },
        ],
      },
    ],
  },
  {
    id: 'exp4',
    code: '实验 4',
    title: '微程序控制器验证实验 (微址/下址/顺序控制观测)',
    category: '可编程控制器与大实验',
    summary: '将 DP*MADR、DP*Control1、DP*Control3 排线接至 3 组通用指示灯 H3/H2/H1，用 16 位开关手拨机器指令（如 ADD R0,R1），逐拍观测微程序跳转全流程。',
    objectives: [
      '直观观察当前微地址（DP*MADR）、下地址（DP*Control1）和 AM2910 顺序控制（DP*Control3）在每个节拍的变化',
      '对比 A 组指令（ADD，4 拍）、B 组指令（LDRR，5 拍）、D 组指令（CALA，6 拍）的微程序执行轨迹',
      '理解联机连续运行中把 Step 拨为 1 切入硬件微指令单步调试的方法',
    ],
    wiringGuide: [
      '打开开关 1、2、3，关闭开关 4；运行方式置为 110（Step=1, Handis=1, LINK=0）',
      '微址观测 3 根排线：DP*MADR ↔ H3（当前微址）、DP*Control1 ↔ H2（下条微址 Y）、DP*Control3 ↔ H1（CI3–CI0, _CC, _MAP, _PL, _CCEN）',
      '手拨指令 2 根排线：DP*P5 ↔ DP*IRH、DP*P4 ↔ DP*IRL，并将 /G5、/G4 接 GND',
      '拨开关为 0001H（ADD R0,R1），按 RESET 后反复按 START 观察 H3/H2/H1：00→01→02(MAP)→03(ADD)→01',
    ],
    switchTarget: '开关1,2,3=ON (4=OFF) · 模式=110 (单步手拨)',
    recommendedTab: 'mach',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('microprogram')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = true
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = true
      sim.state.handisMode = true
      sim.state.linkMode = false
      sim.addRibbonCable('DP*MADR', 'DP*H3', false, '当前微址→H3')
      sim.addRibbonCable('DP*Control1', 'DP*H2', false, '下条微址→H2')
      sim.addRibbonCable('DP*Control3', 'DP*H1', false, '顺序控制→H1')
      sim.addRibbonCable('DP*P5', 'DP*IRH', false, '手拨指令高8位')
      sim.addRibbonCable('DP*P4', 'DP*IRL', false, '手拨指令低8位')
      sim.addSingleWire('G5', 'SYS_GND', '#3b82f6', '/G5→GND')
      sim.addSingleWire('G4', 'SYS_GND', '#22c55e', '/G4→GND')
      // Preset instruction ADD R0, R1 (0001H) and seed R0=0005, R1=0003
      sim.setDataSwitchGroup(5, 0x00)
      sim.setDataSwitchGroup(4, 0x01)
      sim.alu.regs[0] = 0x0005
      sim.alu.regs[1] = 0x0003
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'e4_obs', label: 'DP*MADR / Control1 / Control3 已接入 H3 / H2 / H1 指示灯', check: (s) => s.netlist.areHeadersConnected('DP*MADR', 'DP*H3') && s.netlist.areHeadersConnected('DP*Control1', 'DP*H2') && s.netlist.areHeadersConnected('DP*Control3', 'DP*H1') },
      { id: 'e4_ir', label: '16 位手拨开关已连至 DP*IRH / DP*IRL 且 /G 接地', check: (s) => s.netlist.areHeadersConnected('DP*P5', 'DP*IRH') && s.netlist.areHeadersConnected('DP*P4', 'DP*IRL') && s.netlist.arePinsConnected('G5', 'SYS_GND') && s.netlist.arePinsConnected('G4', 'SYS_GND') },
      { id: 'e4_mode', label: '运行方式置为 110（单步 + 手拨指令）', check: (s) => s.state.stepMode && s.state.handisMode && !s.state.linkMode },
    ],
  },
  {
    id: 'capstone',
    code: '大实验',
    title: '微程序指令扩展课程设计 (编辑 ABEL / 控存并烧录 MACH)',
    category: '可编程控制器与大实验',
    summary: '华科《计算机组成原理》大实验全流程：在「微程序/ABEL烧录」中扩展 2 条自定义机器指令（内置 PPT 范例 ADRM 及全部大实验题目），编译生成 .jed 下载至虚拟 LC4256V，再联机用 WinPc-Ec16 编程验证！',
    objectives: [
      '掌握操作码编码规则（IR15..14 分组、IR13=1 扩展位）与控存入口地址分配',
      '亲自编辑 MAPROM 与 32 位微指令控制存储器（或直接修改 ABEL 源码），经 Compile Logic → JEDEC → ispVM GO 下载到 MACH',
      '使用 WinPc-Ec16 终端的 A / E / G / T / R / D 命令验证新指令的寄存器与内存运算结果',
    ],
    wiringGuide: [
      '面板保持标准联机连线：SEL_signal ↔ DP*IRL，开关 1/2/3=ON，模式=000',
      '切到右侧「微程序 / ABEL 烧录」页签，添加扩展指令（或一键载入 ADRM / ADCS / SUCS / PPJA 等大实验题目）',
      '点击「Compile Logic → 生成 JED → ispVM 下载 (GO)」烧录至虚拟 LC4256V',
      '切回「WinPc-Ec16 终端」，用 A/E 输入测试程序并执行 G 2000，用 R / D 验证结果！',
    ],
    switchTarget: '开关1,2,3=ON (4=OFF) · 模式=000 · 编译下载后联机验证',
    recommendedTab: 'mach',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('microprogram')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = true
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = false
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
      sim.addRibbonCable('DP*MADR', 'DP*H3', false, '当前微址观测')
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'cap_wire', label: '联机排线 SEL_signal ↔ DP*IRL 已连接', check: (s) => s.netlist.areHeadersConnected('SEL_signal', 'DP*IRL') },
      { id: 'cap_ext', label: '已在 MAPROM/控存中扩展至少 1 条自定义指令并烧录至 MACH', check: (s) => s.mach.mapRom.some((m) => m.isCustom) },
    ],
    examples: [
      {
        id: 'cap_ppja_1',
        title: 'PPJA 测试程序 1（学号数据：203BH + 0006H = 2041H, 2000H）',
        runHint: '先在「微程序/ABEL烧录」注入 PPJA(26H→30H)，再 G 2000 → R 验证 R1=2041H、SP 复原、C=0 Z=0',
        sections: [
          {
            addr: 0x2000,
            asm: `MVRD R0, 0006\nPUSH R0\nMVRD R1, 203B\nDW 2610\nRET`,
          },
        ],
      },
      {
        id: 'cap_ppja_2',
        title: 'PPJA 测试程序 2（进位+零标志边界：0001H + FFFFH = 0000H, 2020H）',
        runHint: '先注入 PPJA(26H→30H)，输入 G 2020 → R 验证 R1=0000H、C=1 Z=1（测试 flg=001）',
        sections: [
          {
            addr: 0x2020,
            asm: `MVRD R0, 0001\nPUSH R0\nMVRD R1, FFFF\nDW 2610\nRET`,
          },
        ],
      },
      {
        id: 'cap_adrm',
        title: 'ADRM 经典范例验证（0001H + [2050H]=0009H → 000AH, 2000H）',
        runHint: '先注入 ADRM(E3H→33H)，执行 G 2000 → R 验证 R1=000AH',
        sections: [
          { addr: 0x2050, words: [0x0009] },
          {
            addr: 0x2000,
            asm: `MVRD R1, 0001\nMVRD R2, 2050\nADRM R1, [R2]\nRET`,
          },
        ],
      },
    ],
  },
  {
    id: 'exp5',
    code: '实验 5',
    title: '单独 MACH 芯片的 8 位运算器设计实验 (alu8_16.abl)',
    category: '脱机硬件部件',
    summary: '将 alu8_16.abl 下载到 LC4256V，仅打开开关 1，用开关经 AB15..12 输入控制码、DB15..8 输入 8 位数据 D，在 DB7..0 与 AB7..0 直接观察 Y 与累加器 Acc！',
    objectives: [
      '学习 ABEL-HDL 描述组合 ALU（+ / - / & / |）与时序累加器 Acc、三态输出门 oe 的设计原理',
      '通过自由连线完成控制信号（AB15..12）与数据输入（DB15..8）搭接，单步验证 1~10 累加和',
    ],
    wiringGuide: [
      '烧录 alu8_16.abl 到 MACH 芯片；仅打开开关 1（关闭开关 2、3、4），模式置为 100（单步）',
      '单线连接：VCC → MIO（禁止内存与串口），/G5、/G4 接 GND',
      '排线 DP*P5 ↔ DP*ABH（高 4 位 K57..K54 分别控制 alu_f1, alu_f0, b_sel, oe）',
      '排线 DP*P4 ↔ DP*DBH（K47..K40 提供 8 位输入数据 D7..D0）',
      '观察 DB7..0（ALU 输出 Y）、AB9/AB8（carry/zero）、AB7..0（oe=1 时显示 Acc），按 START 将 Y 锁入 Acc',
    ],
    switchTarget: '仅开关1=ON (2,3,4=OFF) · 模式=100 · MACH=alu8_16 模式',
    recommendedTab: 'mach',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('mach_alu8')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = false
      sim.state.sw4Fpga = false
      sim.state.stepMode = true
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.addSingleWire('SYS_VCC', 'MIO', '#ef4444', 'VCC→MIO')
      sim.addSingleWire('G5', 'SYS_GND', '#3b82f6', '/G5→GND')
      sim.addSingleWire('G4', 'SYS_GND', '#22c55e', '/G4→GND')
      sim.addRibbonCable('DP*P5', 'DP*ABH', false, 'K57..54→AB15..12 控制')
      sim.addRibbonCable('DP*P4', 'DP*DBH', false, 'K47..40→DB15..8 数据D')
      // Preset Manual P.41 step 1: alu_f=00, b_sel=0, oe=1 (0001_0000 = 0x10), D=0x25
      sim.setDataSwitchGroup(5, 0x10)
      sim.setDataSwitchGroup(4, 0x25)
      sim.pressReset(0x0000)
    },
    checks: [
      { id: 'e5_mode', label: 'MACH 已切换/烧录为「单独 8 位运算器 (alu8_16.abl)」且仅开关 1=ON', check: (s) => s.state.machMode === 'mach_alu8' && s.state.sw1Mach && !s.state.sw3Alu },
      { id: 'e5_mio', label: '单线已连接 VCC ↔ MIO', check: (s) => s.netlist.arePinsConnected('SYS_VCC', 'MIO') },
      { id: 'e5_wire', label: 'DP*P5↔DP*ABH 与 DP*P4↔DP*DBH 排线已连接且 /G 接地', check: (s) => s.netlist.areHeadersConnected('DP*P5', 'DP*ABH') && s.netlist.areHeadersConnected('DP*P4', 'DP*DBH') && s.netlist.arePinsConnected('G5', 'SYS_GND') && s.netlist.arePinsConnected('G4', 'SYS_GND') },
    ],
  },
  {
    id: 'exp6',
    code: '实验 6',
    title: '三级嵌套中断实验 (INTSrce1/2/3 与中断向量表)',
    category: '联机整机与系统',
    summary: '运行循环输出 "M" 的主程序，配置中断向量表（2104H/2108H/210CH）与 3 个中断服务程序，实时按下 INTSrce1 → INTSrce2 → INTSrce3 观测三级嵌套与逐级返回！',
    objectives: [
      '理解开中断 EI (6E00)、关中断 DI (6F00)、中断返回 IRET (EF00) 与硬件中断隐指令',
      '验证优先级排队：高优先级中断可打断低优先级 ISR（1→2→3 嵌套，返回顺序 3→2→1→主程序 M），同级或低级被屏蔽',
    ],
    wiringGuide: [
      '联机标准连线：SEL_signal ↔ DP*IRL、COM1 接通、开关 1/2/3=ON、模式=000',
      '装入下方「三级嵌套中断完整程序」（包含 2000H 主程序、2104H 向量表、2120/2130/2140 三个 ISR、2150 延时子程序）',
      '在终端输入 G 2000，观察屏幕持续输出 M，依次点击面板上的 INTSrce1 → INTSrce2 → INTSrce3 按钮观看实时嵌套！',
    ],
    switchTarget: '开关1,2,3=ON (4=OFF) · 模式=000 · 运行时按 INTSrce1/2/3',
    recommendedTab: 'terminal',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('microprogram')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = true
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = false
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'e6_wire', label: '联机排线 SEL_signal ↔ DP*IRL 已连接', check: (s) => s.netlist.areHeadersConnected('SEL_signal', 'DP*IRL') },
      { id: 'e6_vec', label: '中断向量表 (2104H/2108H/210CH) 已装入内存', check: (s) => s.readMemWord(0x2104) !== 0 && s.readMemWord(0x2108) !== 0 && s.readMemWord(0x210c) !== 0 },
    ],
    examples: [
      {
        id: 'ex6_nest',
        title: '三级嵌套中断完整程序（主程序 M + 1/2/3 级中断向量表与 ISR）',
        runHint: '输入 G 2000 运行！屏幕持续输出 M 时，依次点击面板上的 INTSrce1 → INTSrce2 → INTSrce3 观察三级嵌套输出 1→2→3→2→1→M！',
        sections: [
          {
            addr: 0x2000,
            asm: `EI\nMVRD R0, 004D\nOUT 80\nCALA 2150\nJR 2001\nRET`,
          },
          { addr: 0x2104, asm: `JMPA 2120` },
          { addr: 0x2108, asm: `JMPA 2130` },
          { addr: 0x210c, asm: `JMPA 2140` },
          // ISR 1 (outputs '1' x 16)
          {
            addr: 0x2120,
            asm: `EI\nPUSH R0\nMVRD R7, 0010\nMVRD R0, 0031\nOUT 80\nCALA 2150\nDEC R7\nJRNZ 2126\nPOP R0\nIRET`,
          },
          // ISR 2 (outputs '2' x 16)
          {
            addr: 0x2130,
            asm: `EI\nPUSH R0\nMVRD R8, 0010\nMVRD R0, 0032\nOUT 80\nCALA 2150\nDEC R8\nJRNZ 2136\nPOP R0\nIRET`,
          },
          // ISR 3 (outputs '3' x 16)
          {
            addr: 0x2140,
            asm: `EI\nPUSH R0\nMVRD R9, 0010\nMVRD R0, 0033\nOUT 80\nCALA 2150\nDEC R9\nJRNZ 2146\nPOP R0\nIRET`,
          },
          // Delay subroutine (tuned for responsive browser display!)
          {
            addr: 0x2150,
            asm: `PUSH R0\nPUSH R13\nMVRD R13, 00B0\nDEC R13\nJRNZ 2154\nPOP R13\nPOP R0\nRET`,
          },
        ],
      },
    ],
  },
  {
    id: 'exp7',
    code: '实验 7',
    title: '脱机串行接口实验 (手动初始化 M82C51A 与收发字符)',
    category: '脱机硬件部件',
    summary: '关闭全部 CPU/运算器电源（开关 1/2/3/4 全关），纯手连数据开关与时钟到 8251 串口芯片，手动写入 4EH、37H 完成初始化并向仿真终端输出字符！',
    objectives: [
      '理解 Intel 8251 串口芯片的并行数据口（DB7–0）、端口/类型译码（IR7–4 & IR0=C/D）及控制信号（MIO/REQ/WE）',
      '亲自按指导书 P.49 手动完成：复位 → 81H 写 4EH → 81H 写 37H → 80H 写 37H 在终端打印出字符 "7"',
    ],
    wiringGuide: [
      '关闭全部 4 个分区电源（开关 1/2/3/4=OFF），模式=100（单步）',
      '数据与端口排线：DP*P1 ↔ DP*DBL（写入数据 D7–D0）、DP*P0 ↔ DP*IRL（端口地址 81H/80H），/G1、/G0 接 GND，SEL_signal ↔ DP*IRL',
      '控制单线：CLK1 ↔ MIO、K51 ↔ REQ（拨 1 选中串口）、K50 ↔ WE（写时拨 0、读时拨 1）',
      '操作：按 RESET → 拨 P0=81H, P1=4EH 按 START → 改 P1=37H 按 START → 改 P0=80H 按 START，终端即显示 "7"！',
    ],
    switchTarget: '开关1,2,3,4=OFF · 模式=100 · CLK1→MIO, REQ=1, WE=0',
    recommendedTab: 'terminal',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.state.mainPower = true
      sim.state.sw1Mach = false
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = false
      sim.state.sw4Fpga = false
      sim.state.stepMode = true
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('DP*P1', 'DP*DBL', false, '数据 D7-0')
      sim.addRibbonCable('DP*P0', 'DP*IRL', false, '端口地址 81/80')
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
      sim.addSingleWire('G1', 'GND_LUG', '#22c55e', '/G1→GND')
      sim.addSingleWire('G0', 'GND_LUG', '#22c55e', '/G0→GND')
      sim.addSingleWire('CLK1', 'MIO', '#ef4444', 'CLK1→MIO')
      sim.addSingleWire('K51', 'REQ', '#3b82f6', 'K51→REQ')
      sim.addSingleWire('K50', 'KMWE', '#eab308', 'K50→WE')
      // Preset Step (2) from Manual P.49: Port=81H, Data=4EH, REQ=1(K51=1), WE=0(K50=0)
      sim.setDataSwitchGroup(5, 0b00000010) // K51=1 (REQ=1), K50=0 (WE=0)
      sim.setDataSwitchGroup(1, 0x4e) // Mode word 4EH
      sim.setDataSwitchGroup(0, 0x81) // Control port 81H
      sim.pressReset(0x0000)
    },
    checks: [
      { id: 'e7_off', label: '开关 1、2、3、4 全部关闭，模式为单步 (Step=1)', check: (s) => !s.state.sw1Mach && !s.state.sw2Am2910 && !s.state.sw3Alu && !s.state.sw4Fpga && s.state.stepMode },
      { id: 'e7_bus', label: 'DP*P1↔DP*DBL 与 DP*P0↔DP*IRL 已连接且 /G 接地', check: (s) => s.netlist.areHeadersConnected('DP*P1', 'DP*DBL') && s.netlist.areHeadersConnected('DP*P0', 'DP*IRL') },
      { id: 'e7_ctrl', label: 'CLK1→MIO（或 INT5→MIO）与 REQ/WE 控制线已连接', check: (s) => (s.netlist.arePinsConnected('CLK1', 'MIO') || s.netlist.arePinsConnected('INT5', 'MIO')) && s.state.pinValues['REQ'] === '1' },
      { id: 'e7_init', label: '已通过 START 完成 8251 方式字(4EH)+命令字(37H)初始化', check: (s) => s.usart.initialized },
    ],
  },
  {
    id: 'exp8',
    code: '实验 8',
    title: '硬布线控制器设计与构建 CPU 系统 (inst_11_rom.abl)',
    category: '可编程控制器与大实验',
    summary: '将 MACH 切换为硬布线组合逻辑控制器模式（无需 AM2910），利用片内 16 字调试 ROM 与节拍发生器 T2..T0（000→010→011）单步构建并验证 CPU！',
    objectives: [
      '对比硬布线控制器（节拍发生器 Timing + 组合逻辑 CU）与微程序控制器的实现差异',
      '利用 MACH 片内小 ROM（模式 101）验证 ADD/AND/MVRD/JMPA 及扩展指令 SUB/SHR/JRNC/LDRR/STRR',
    ],
    wiringGuide: [
      '打开开关 1（MACH）和开关 3（AM2901），关闭开关 2（AM2910）和开关 4（FPGA）',
      '模式开关置为 101（Step=1 单步, Handis=0, LINK=1 启用 MACH 片内调试 ROM）',
      '可选：用排线将 ALU_Control1/2 接至 H3/H2 观测每个节拍硬布线 CU 发出的控制字',
      '按 RESET 后连续按 START，在逻辑分析仪与寄存器面板观察 000(取指) → 010(执行) 节拍循环！',
    ],
    switchTarget: '开关1,3=ON (2,4=OFF) · 模式=101 (单步+片内ROM)',
    recommendedTab: 'mach',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.setMachMode('hardwired')
      sim.state.mainPower = true
      sim.state.sw1Mach = true
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = true
      sim.state.sw4Fpga = false
      sim.state.stepMode = true
      sim.state.handisMode = false
      sim.state.linkMode = true
      sim.addRibbonCable('ALU_Control1', 'DP*H3', false, 'CU输出 A/B→H3')
      sim.addRibbonCable('ALU_Control2', 'DP*H2', false, 'CU输出 I8-1→H2')
      sim.pressReset(0x0000)
    },
    checks: [
      { id: 'e8_mode', label: 'MACH 处于「硬布线控制器」模式，开关 1/3=ON，开关 2/4=OFF', check: (s) => s.state.machMode === 'hardwired' && s.state.sw1Mach && s.state.sw3Alu && !s.state.sw2Am2910 && !s.state.sw4Fpga },
      { id: 'e8_rom', label: '模式开关为 101（单步 + 片内小 ROM 调试）', check: (s) => s.state.stepMode && !s.state.handisMode && s.state.linkMode },
    ],
  },
  {
    id: 'exp9',
    code: '实验 9',
    title: 'FPGA-CPU 系统设计与实现 (Lattice LFEC3E 第二 CPU)',
    category: '联机整机与系统',
    summary: '关闭左侧 MACH/AM2910/AM2901（开关 1/2/3=OFF），开启右侧红色 Lattice LFEC3E FPGA 子板（开关 4=ON），启动第二套兼容 CPU 并观测红板贴片 LED 与 FIN 输入！',
    objectives: [
      '理解 TEC-XP-II 双 CPU 共享主存与 8251 串口的总线架构（指导书图 1-4 & P.58）',
      '通过 FPGA-CPU 联机运行 WinPc-Ec16 汇编程序，并用 DP*FIN 排线向 FPGA 注入外部输入信号',
    ],
    wiringGuide: [
      '关闭开关 1、2、3，仅打开开关 4（LFEC3E FPGA 电源）',
      '运行方式置为 000；连接 SEL_signal ↔ DP*IRL 与 COM1 串口',
      '可选：将 DP*P0 排线接至 DP*FIN（/G0 接 GND），拨动 K07–K00 观察红色 FPGA 子板 SMD LED 实时变化',
      '切到「WinPc-Ec16 终端」点击自动搜索串口，运行任意 16 位汇编程序验证 FPGA-CPU 兼容性！',
    ],
    switchTarget: '仅开关4=ON (1,2,3=OFF) · 模式=000 · COM1=已连',
    recommendedTab: 'terminal',
    autoSetup(sim) {
      sim.clearAllWires()
      sim.state.mainPower = true
      sim.state.sw1Mach = false
      sim.state.sw2Am2910 = false
      sim.state.sw3Alu = false
      sim.state.sw4Fpga = true
      sim.state.stepMode = false
      sim.state.handisMode = false
      sim.state.linkMode = false
      sim.state.com1Connected = true
      sim.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
      sim.addRibbonCable('DP*P0', 'DP*FIN', false, '外部输入→FPGA FIN')
      sim.addSingleWire('G0', 'GND_LUG', '#22c55e', '/G0→GND')
      sim.setDataSwitchGroup(0, 0x5a)
      sim.pressReset(0x2000)
    },
    checks: [
      { id: 'e9_pwr', label: '仅开关 4（LFEC3E FPGA）打开，开关 1/2/3 关闭', check: (s) => s.state.sw4Fpga && !s.state.sw1Mach && !s.state.sw2Am2910 && !s.state.sw3Alu },
      { id: 'e9_com', label: 'COM1 已接通且模式为 000', check: (s) => s.state.com1Connected && !s.state.stepMode && !s.state.handisMode && !s.state.linkMode },
    ],
    examples: [
      {
        id: 'ex9_fpga',
        title: 'FPGA-CPU 综合验证程序（打印 "FPGA OK!" + 累加检验）',
        runHint: '点击自动搜索串口后输入 G 2000 运行！',
        sections: [
          {
            addr: 0x2000,
            asm: `MVRD R0, 0046\nOUT 80\nMVRD R0, 0050\nOUT 80\nMVRD R0, 0047\nOUT 80\nMVRD R0, 0041\nOUT 80\nMVRD R0, 0020\nOUT 80\nMVRD R0, 004F\nOUT 80\nMVRD R0, 004B\nOUT 80\nMVRD R0, 0021\nOUT 80\nMVRD R1, 1234\nMVRD R2, 0066\nADD R1, R2\nRET`,
          },
        ],
      },
    ],
  },
]

export function getTecExperimentById(id: string): TecExperimentDef {
  return TEC_EXPERIMENTS.find((e) => e.id === id) ?? TEC_EXPERIMENTS[0]
}

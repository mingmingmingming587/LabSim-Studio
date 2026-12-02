import type { BoardZoneId, HeaderDef, PinDef } from './types.ts'

/**
 * Physical layout constants for the virtual TEC-XP-II PCB canvas (1480 x 880).
 * Modeled 1:1 on the real Tsinghua TEC-XP-II panel (Figure 1-1 & lab photos).
 */
export const BOARD_WIDTH = 1480
export const BOARD_HEIGHT = 880

export interface ZoneRect {
  id: BoardZoneId
  title: string
  subtitle?: string
  x: number
  y: number
  w: number
  h: number
}

export const BOARD_ZONES: ZoneRect[] = [
  { id: 'micro_ctrl', title: '微程序控制器', subtitle: 'AM2910 + LC4256V MACH', x: 24, y: 24, w: 356, h: 288 },
  { id: 'serial_io', title: '串行接口 & 译码器', subtitle: 'MAX232 · M82C51A · 74LS138/139', x: 392, y: 24, w: 354, h: 196 },
  { id: 'gen_led', title: '通用指示灯区域', subtitle: 'H3 ~ H0 (32位 LED)', x: 758, y: 24, w: 344, h: 120 },
  { id: 'ext_mem', title: '扩展存储器', subtitle: '2×HN58C65P-25 (8K×16 EEPROM)', x: 758, y: 152, w: 344, h: 156 },
  { id: 'controller_ir', title: '控制器 (IR)', subtitle: '2×74LS377 (IR15–IR0)', x: 392, y: 228, w: 354, h: 80 },
  { id: 'alu', title: '运算器', subtitle: '4×AM2901CPC (16位 ALU)', x: 24, y: 320, w: 232, h: 326 },
  { id: 'basic_mem', title: '基本存储器 & 时钟脉冲', subtitle: '2×HM6116 + MonitorH/L + CLK0–3', x: 266, y: 320, w: 340, h: 326 },
  { id: 'fpga_cpu', title: 'CPU 区域 (FPGA)', subtitle: 'Lattice LFEC3E-3QN208C', x: 616, y: 320, w: 486, h: 326 },
  { id: 'zif_area', title: '线路实验区域', subtitle: '3×40P ZIF 锁紧座 (IC1–IC3)', x: 1114, y: 24, w: 342, h: 676 },
  { id: 'int_ctrl', title: '中断按键 & 运行控制', subtitle: 'INTSrce3–1 · RESET/START · Step/Handis/LINK', x: 24, y: 656, w: 382, h: 98 },
  { id: 'switches', title: '数据开关区域 (48位)', subtitle: 'K57–K00 + 6×74LS244 三态缓冲器', x: 24, y: 760, w: 1432, h: 98 },
]

function buildBoardGeometry(): {
  pins: PinDef[]
  headers: HeaderDef[]
  pinMap: Record<string, PinDef>
  headerMap: Record<string, HeaderDef>
} {
  const pins: PinDef[] = []
  const headers: HeaderDef[] = []

  const addPin = (p: PinDef) => {
    pins.push(p)
    return p.id
  }

  const addHorizontalHeader = (opts: {
    id: string
    label: string
    zone: BoardZoneId
    x: number
    y: number
    pinCount: 4 | 8 | 20
    pinSpecs: Array<{ id: string; label: string; dir: PinDef['dir']; desc?: string; weakPull?: '0' | '1' }>
    desc: string
    color?: 'red' | 'black'
    pitch?: number
    singleSocket?: boolean
  }) => {
    const pitch = opts.pitch ?? (opts.pinCount === 20 ? 11 : 12)
    const width = opts.pinCount * pitch + 8
    const height = 16
    const pinIds: string[] = []
    opts.pinSpecs.forEach((spec, idx) => {
      const px = opts.x + 4 + idx * pitch + pitch / 2
      const py = opts.y + height / 2
      pinIds.push(
        addPin({
          id: spec.id,
          label: spec.label,
          zone: opts.zone,
          x: px,
          y: py,
          dir: spec.dir,
          desc: spec.desc ?? `${opts.label}[${idx}]`,
          headerId: opts.id,
          bitIndex: idx,
          singleSocket: opts.singleSocket ?? false,
          weakPull: spec.weakPull,
        }),
      )
    })
    headers.push({
      id: opts.id,
      label: opts.label,
      zone: opts.zone,
      x: opts.x,
      y: opts.y,
      width,
      height,
      orientation: 'horizontal',
      pinCount: opts.pinCount,
      pinIds,
      desc: opts.desc,
      color: opts.color ?? 'red',
    })
  }

  // ==================== 1. 微程序控制器 (AM2910 + LC4256V) ====================
  // DP*MADR (8P): MADR7..MADR0 (微程序当前地址, from 377)
  addHorizontalHeader({
    id: 'DP*MADR',
    label: 'DP*MADR',
    zone: 'micro_ctrl',
    x: 42,
    y: 92,
    pinCount: 8,
    desc: '微程序当前地址 MADR7–MADR0 (8位排针)',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `MADR${7 - i}`,
      label: `MADR${7 - i}`,
      dir: 'output',
      desc: `当前微地址 bit ${7 - i}`,
    })),
  })

  // DP*Control1 (8P): Y7..Y0 (下一条微指令地址, Am2910 Y)
  addHorizontalHeader({
    id: 'DP*Control1',
    label: 'DP*Control1',
    zone: 'micro_ctrl',
    x: 158,
    y: 92,
    pinCount: 8,
    desc: '下条微指令地址 Y7–Y0 (Am2910输出)',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `CTRL1_Y${7 - i}`,
      label: `Y${7 - i}`,
      dir: 'output',
      desc: `Am2910 下一条微地址 Y${7 - i}`,
    })),
  })

  // DP*Control2 (8P): D7..D0 (Am2910 D input / MACH output)
  addHorizontalHeader({
    id: 'DP*Control2',
    label: 'DP*Control2',
    zone: 'micro_ctrl',
    x: 270,
    y: 92,
    pinCount: 8,
    desc: 'Am2910 直接输入数据 D7–D0 (含 DD7=/G 控制)',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `CTRL2_D${7 - i}`,
      label: `D${7 - i}`,
      dir: 'bidir',
      desc: `Am2910 外部输入 D${7 - i}`,
    })),
  })

  // DP*Control3 (8P): CI3..CI0, _CC, _MAP, _PL, _CCEN (Appendix 3)
  const ctrl3Names = ['CI3', 'CI2', 'CI1', 'CI0', '_CC', '_MAP', '_PL', '_CCEN']
  addHorizontalHeader({
    id: 'DP*Control3',
    label: 'DP*Control3',
    zone: 'micro_ctrl',
    x: 270,
    y: 132,
    pinCount: 8,
    desc: '微指令顺序控制信号 CI3–CI0, _CC, _MAP, _PL, _CCEN',
    pinSpecs: ctrl3Names.map((nm) => ({
      id: `CTRL3_${nm}`,
      label: nm,
      dir: 'output',
      desc: `顺序控制信号 ${nm}`,
    })),
  })

  // ==================== 2. 运算器 (4×AM2901) ====================
  // ALU_Control1 (8P): A3..A0, B3..B0 (Appendix 3)
  const aluC1 = ['A3', 'A2', 'A1', 'A0', 'B3', 'B2', 'B1', 'B0']
  addHorizontalHeader({
    id: 'ALU_Control1',
    label: 'ALU_Control1',
    zone: 'alu',
    x: 34,
    y: 356,
    pinCount: 8,
    pitch: 9,
    desc: '运算器控制排针1：A3–A0 (A口寄存器), B3–B0 (B口寄存器)',
    pinSpecs: aluC1.map((nm) => ({
      id: `ALU_${nm}`,
      label: nm,
      dir: 'input',
      desc: `AM2901 ${nm}`,
      weakPull: '0',
    })),
  })

  // ALU_Control2 (8P): I8..I1 (Appendix 3)
  const aluC2 = ['I8', 'I7', 'I6', 'I5', 'I4', 'I3', 'I2', 'I1']
  addHorizontalHeader({
    id: 'ALU_Control2',
    label: 'ALU_Control2',
    zone: 'alu',
    x: 112,
    y: 356,
    pinCount: 8,
    pitch: 9,
    desc: '运算器控制排针2：I8–I1 (AM2901 运算控制码高8位)',
    pinSpecs: aluC2.map((nm) => ({
      id: `ALU_${nm}`,
      label: nm,
      dir: 'input',
      desc: `AM2901 控制码 ${nm}`,
      weakPull: '0',
    })),
  })

  // ALU_Control3 (8P header, 5 active + 3 NC): I0, OE, RAM15, RAM0, C0, NC, NC, NC
  const aluC3 = ['I0', 'OE', 'RAM15', 'RAM0', 'C0', 'NC1', 'NC2', 'NC3']
  addHorizontalHeader({
    id: 'ALU_Control3',
    label: 'ALU_Control3',
    zone: 'alu',
    x: 190,
    y: 356,
    pinCount: 8,
    pitch: 7.5,
    desc: '运算器控制排针3：I0, /OE, RAM15, RAM0, C0 (低3位悬空)',
    pinSpecs: aluC3.map((nm) => ({
      id: `ALU_${nm}`,
      label: nm,
      dir: nm.startsWith('NC') ? 'passive' : nm.startsWith('RAM') ? 'bidir' : 'input',
      desc: nm === 'OE' ? 'AM2901 输出使能 /OE (低有效)' : `AM2901 ${nm}`,
      weakPull: nm === 'OE' ? '1' : '0',
    })),
  })

  // ==================== 3. 串行接口 & 译码器 ====================
  // SEL_signal (8P) -> connects to DP*IRL
  addHorizontalHeader({
    id: 'SEL_signal',
    label: 'SEL_signal',
    zone: 'serial_io',
    x: 404,
    y: 88,
    pinCount: 8,
    pitch: 11,
    desc: '串口端口地址译码输入 (联机时排线连至 DP*IRL)',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `SEL_S${7 - i}`,
      label: `SEL${7 - i}`,
      dir: 'input',
      desc: `串口译码输入位 ${7 - i} (接 IR${7 - i})`,
      weakPull: '0',
    })),
  })

  // Decoder (4P): KMWE, MIO, REQ, NC (Appendix 3) + individual single sockets!
  const decNames: Array<{ id: string; label: string; desc: string; pull?: '0' | '1' }> = [
    { id: 'KMWE', label: 'KMWE', desc: '读写控制 WE (0写/1读)', pull: '1' },
    { id: 'MIO', label: 'MIO', desc: '内存/串口访问使能 MIO (0有效/1禁止)', pull: '1' },
    { id: 'REQ', label: 'REQ', desc: '内存/串口选择 REQ (0内存/1串口)', pull: '0' },
    { id: 'DEC_NC', label: 'NC', desc: '悬空脚' },
  ]
  addHorizontalHeader({
    id: 'Decoder',
    label: 'Decoder',
    zone: 'serial_io',
    x: 668,
    y: 88,
    pinCount: 4,
    pitch: 14,
    desc: '译码器控制输入 4P 排针：KMWE, MIO, REQ, NC',
    singleSocket: true,
    pinSpecs: decNames.map((d) => ({
      id: d.id,
      label: d.label,
      dir: d.id === 'DEC_NC' ? 'passive' : 'bidir',
      desc: d.desc,
      weakPull: d.pull,
    })),
  })

  // Single sockets in serial_io: KTXD0, KRXD0, KTXD1, KRXD1, 6K, 4K
  const serialSingles: Array<{ id: string; label: string; x: number; y: number; dir: PinDef['dir']; desc: string }> = [
    { id: 'KTXD0', label: 'KTXD0', x: 520, y: 112, dir: 'output', desc: '8251 #0 串行发送 TXD' },
    { id: 'KRXD0', label: 'KRXD0', x: 554, y: 112, dir: 'input', desc: '8251 #0 串行接收 RXD' },
    { id: 'KTXD1', label: 'KTXD1', x: 588, y: 112, dir: 'output', desc: '8251 #1 串行发送 TXD' },
    { id: 'KRXD1', label: 'KRXD1', x: 622, y: 112, dir: 'input', desc: '8251 #1 串行接收 RXD' },
    { id: 'CS_6K', label: '6K', x: 664, y: 132, dir: 'output', desc: '地址译码 6000H–7FFFH 片选 (低有效)' },
    { id: 'CS_4K', label: '4K', x: 702, y: 132, dir: 'output', desc: '地址译码 4000H–5FFFH 片选 (低有效)' },
  ]
  serialSingles.forEach((s) => addPin({ ...s, zone: 'serial_io', singleSocket: true }))

  // ==================== 4. 控制器 IR (2×74LS377) ====================
  addHorizontalHeader({
    id: 'DP*IRH',
    label: 'DP*IRH',
    zone: 'controller_ir',
    x: 416,
    y: 252,
    pinCount: 8,
    pitch: 15,
    desc: '指令寄存器高 8 位 IR15–IR8',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `IR${15 - i}`,
      label: `IR${15 - i}`,
      dir: 'bidir',
      desc: `指令寄存器 IR${15 - i}`,
    })),
  })
  addHorizontalHeader({
    id: 'DP*IRL',
    label: 'DP*IRL',
    zone: 'controller_ir',
    x: 584,
    y: 252,
    pinCount: 8,
    pitch: 15,
    desc: '指令寄存器低 8 位 IR7–IR0 (联机时连 SEL_signal)',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `IR${7 - i}`,
      label: `IR${7 - i}`,
      dir: 'bidir',
      desc: `指令寄存器 IR${7 - i}`,
    })),
  })

  // ==================== 5. 基本存储器 & 时钟脉冲 ====================
  addHorizontalHeader({
    id: 'DP*ABH',
    label: 'DP*ABH',
    zone: 'basic_mem',
    x: 282,
    y: 356,
    pinCount: 8,
    pitch: 15,
    desc: '系统地址总线高 8 位 AB15–AB8',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `AB${15 - i}`,
      label: `AB${15 - i}`,
      dir: 'bidir',
      desc: `地址总线 AB${15 - i}`,
    })),
  })
  addHorizontalHeader({
    id: 'DP*ABL',
    label: 'DP*ABL',
    zone: 'basic_mem',
    x: 448,
    y: 356,
    pinCount: 8,
    pitch: 15,
    desc: '系统地址总线低 8 位 AB7–AB0',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `AB${7 - i}`,
      label: `AB${7 - i}`,
      dir: 'bidir',
      desc: `地址总线 AB${7 - i}`,
    })),
  })
  addHorizontalHeader({
    id: 'DP*DBH',
    label: 'DP*DBH',
    zone: 'basic_mem',
    x: 282,
    y: 520,
    pinCount: 8,
    pitch: 15,
    desc: '系统数据总线高 8 位 DB15–DB8',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `DB${15 - i}`,
      label: `DB${15 - i}`,
      dir: 'bidir',
      desc: `数据总线 DB${15 - i}`,
    })),
  })
  addHorizontalHeader({
    id: 'DP*DBL',
    label: 'DP*DBL',
    zone: 'basic_mem',
    x: 448,
    y: 520,
    pinCount: 8,
    pitch: 15,
    desc: '系统数据总线低 8 位 DB7–DB0',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `DB${7 - i}`,
      label: `DB${7 - i}`,
      dir: 'bidir',
      desc: `数据总线 DB${7 - i}`,
    })),
  })

  // Clock single sockets: CLK0, CLK1, CLK2, CLK3
  ;(['CLK0', 'CLK1', 'CLK2', 'CLK3'] as const).forEach((clk, i) => {
    addPin({
      id: clk,
      label: clk,
      zone: 'basic_mem',
      x: 472 + i * 32,
      y: 622,
      dir: 'output',
      desc: clk === 'CLK1' ? '系统单步/连续时钟脉冲 CLK1 (常用)' : `分频时钟输出 ${clk}`,
      singleSocket: true,
    })
  })

  // Board-level VCC / GND convenience sockets near basic_mem / decoder
  addPin({ id: 'SYS_VCC', label: 'VCC', zone: 'basic_mem', x: 294, y: 622, dir: 'power', desc: '+5V 系统电源插孔', singleSocket: true })
  addPin({ id: 'SYS_GND', label: 'GND', zone: 'basic_mem', x: 332, y: 622, dir: 'ground', desc: '系统公共地 GND', singleSocket: true })

  // ==================== 6. 通用指示灯区域 (H3..H0) ====================
  for (let g = 0; g < 4; g++) {
    const hNum = 3 - g // H3, H2, H1, H0 left-to-right matching photos
    const gx = 770 + g * 83
    addHorizontalHeader({
      id: `DP*H${hNum}`,
      label: `H${hNum}`,
      zone: 'gen_led',
      x: gx,
      y: 54,
      pinCount: 8,
      pitch: 8.5,
      desc: `通用指示灯组 H${hNum} (8位排针，高4位红灯、低4位绿灯)`,
      pinSpecs: Array.from({ length: 8 }, (_, i) => ({
        id: `H${hNum}_${7 - i}`,
        label: `H${hNum}-${7 - i}`,
        dir: 'input',
        desc: `通用指示灯 H${hNum}-${7 - i}`,
        weakPull: '0',
      })),
    })
    // Also expose single-pin sockets directly below the LEDs (just like the photos: odd row / even row!)
    for (let bit = 7; bit >= 0; bit--) {
      const col = 7 - bit
      const px = gx + 4 + col * 9.2
      const py = bit % 2 === 1 ? 106 : 124
      // Alias single socket shares the exact same logical pin via internal trace!
      addPin({
        id: `S_H${hNum}_${bit}`,
        label: `H${hNum}-${bit}`,
        zone: 'gen_led',
        x: px,
        y: py,
        dir: 'input',
        desc: `通用指示灯单孔 H${hNum}-${bit}`,
        singleSocket: true,
        weakPull: '0',
      })
    }
  }

  // ==================== 7. 扩展存储器 (2×HN58C65P-25) ====================
  addHorizontalHeader({
    id: 'SP*EABH',
    label: 'SP*EABH',
    zone: 'ext_mem',
    x: 772,
    y: 184,
    pinCount: 8,
    pitch: 13,
    desc: '扩展存储器地址总线高 8 位 EAB15–EAB8',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `EAB${15 - i}`,
      label: `EAB${15 - i}`,
      dir: 'input',
      desc: `扩展地址总线 EAB${15 - i}`,
      weakPull: '0',
    })),
  })
  addHorizontalHeader({
    id: 'SP*EABL',
    label: 'SP*EABL',
    zone: 'ext_mem',
    x: 938,
    y: 184,
    pinCount: 8,
    pitch: 13,
    desc: '扩展存储器地址总线低 8 位 EAB7–EAB0',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `EAB${7 - i}`,
      label: `EAB${7 - i}`,
      dir: 'input',
      desc: `扩展地址总线 EAB${7 - i}`,
      weakPull: '0',
    })),
  })
  // Extended memory control single sockets: EAB11, EXWE, EX/OE, EX/CS
  const extCtrls: Array<{ id: string; label: string; x: number; desc: string; pull: '0' | '1' }> = [
    { id: 'EAB11', label: 'EAB11', x: 786, desc: '扩展地址线 EAB11 单独测试孔', pull: '0' },
    { id: 'EXWE', label: 'EXWE', x: 842, desc: '扩展存储器写控制 EXWE (接 KMWE)', pull: '1' },
    { id: 'EX_OE', label: 'EX/OE', x: 902, desc: '扩展存储器输出使能 EX/OE (低有效)', pull: '0' },
    { id: 'EX_CS', label: 'EX/CS', x: 966, desc: '扩展存储器片选 EX/CS (接 4K 或 6K)', pull: '1' },
  ]
  extCtrls.forEach((c) =>
    addPin({
      id: c.id,
      label: c.label,
      zone: 'ext_mem',
      x: c.x,
      y: 220,
      dir: 'input',
      desc: c.desc,
      singleSocket: true,
      weakPull: c.pull,
    }),
  )
  addHorizontalHeader({
    id: 'SP*EDBH',
    label: 'SP*EDBH',
    zone: 'ext_mem',
    x: 772,
    y: 280,
    pinCount: 8,
    pitch: 13,
    desc: '扩展存储器数据总线高 8 位 EDB15–EDB8',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `EDB${15 - i}`,
      label: `EDB${15 - i}`,
      dir: 'bidir',
      desc: `扩展数据总线 EDB${15 - i}`,
    })),
  })
  addHorizontalHeader({
    id: 'SP*EDBL',
    label: 'SP*EDBL',
    zone: 'ext_mem',
    x: 938,
    y: 280,
    pinCount: 8,
    pitch: 13,
    desc: '扩展存储器数据总线低 8 位 EDB7–EDB0',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `EDB${7 - i}`,
      label: `EDB${7 - i}`,
      dir: 'bidir',
      desc: `扩展数据总线 EDB${7 - i}`,
    })),
  })

  // ==================== 8. CPU 区域 (LFEC3E FPGA) ====================
  addHorizontalHeader({
    id: 'DP*FIN',
    label: 'DP*FIN',
    zone: 'fpga_cpu',
    x: 842,
    y: 612,
    pinCount: 8,
    pitch: 13,
    desc: 'FPGA 外部 8 位输入排针 FIN7–FIN0',
    pinSpecs: Array.from({ length: 8 }, (_, i) => ({
      id: `FIN${7 - i}`,
      label: `FIN${7 - i}`,
      dir: 'input',
      desc: `FPGA 输入信号 FIN${7 - i}`,
      weakPull: '0',
    })),
  })
  for (let bit = 7; bit >= 0; bit--) {
    addPin({
      id: `S_FIN${bit}`,
      label: `FIN${bit}`,
      zone: 'fpga_cpu',
      x: 642 + (7 - bit) * 24,
      y: 620,
      dir: 'input',
      desc: `FPGA 单孔输入 FIN${bit}`,
      singleSocket: true,
      weakPull: '0',
    })
  }

  // ==================== 9. 中断按键 & 运行控制 ====================
  // INT5..INT0 sockets (INTSrce3 -> INT5(1)/INT4(0), INTSrce2 -> INT3/INT2, INTSrce1 -> INT1/INT0)
  // Note: Manual Page 49 uses INT5 as high-when-idle / low-when-pressed! Let's make INT5/3/1 active-low (1 idle, 0 pressed) and INT4/2/0 active-high (0 idle, 1 pressed)
  const intDescs = [
    'INTSrce3 互补输出(常态1/按下0，实验7接MIO)',
    'INTSrce3 正向输出(常态0/按下1)',
    'INTSrce2 互补输出(常态1/按下0)',
    'INTSrce2 正向输出(常态0/按下1)',
    'INTSrce1 互补输出(常态1/按下0)',
    'INTSrce1 正向输出(常态0/按下1)',
  ]
  for (let i = 0; i < 6; i++) {
    const idx = 5 - i
    addPin({
      id: `INT${idx}`,
      label: `INT${idx}`,
      zone: 'int_ctrl',
      x: 42 + i * 32,
      y: 734,
      dir: 'output',
      desc: intDescs[i],
      singleSocket: true,
    })
  }

  // ==================== 10. 数据开关区域 (6×8 = 48 位 + 6×74LS244) ====================
  for (let g = 0; g < 6; g++) {
    const pNum = 5 - g // P5..P0 left-to-right matching photos!
    const gx = 38 + g * 228
    // 74LS244 /G enable socket (active-low! Must connect to GND to enable DP*Px output!)
    addPin({
      id: `G${pNum}`,
      label: `/G${pNum}`,
      zone: 'switches',
      x: gx + 10,
      y: 786,
      dir: 'input',
      desc: `74LS244 (U${28 - pNum}) 三态使能 /G${pNum}（低有效：接 GND 使能 DP*P${pNum} 输出）`,
      singleSocket: true,
      weakPull: '1', // Floating /G defaults to HIGH (disabled/Hi-Z) just like TTL!
    })
    // 8-pin red header DP*P5..DP*P0 (tri-state output of 74LS244)
    addHorizontalHeader({
      id: `DP*P${pNum}`,
      label: `DP*P${pNum}`,
      zone: 'switches',
      x: gx + 54,
      y: 774,
      pinCount: 8,
      pitch: 14,
      desc: `数据开关 K${pNum}7–K${pNum}0 经 74LS244 三态输出排针 (受 /G${pNum} 控制)`,
      pinSpecs: Array.from({ length: 8 }, (_, i) => ({
        id: `P${pNum}_${7 - i}`,
        label: `P${pNum}-${7 - i}`,
        dir: 'tristate',
        desc: `74LS244 三态输出 P${pNum}-${7 - i}`,
      })),
    })
    // 8 direct single-pin sockets K57..K00 (direct switch output, always driven)
    for (let bit = 7; bit >= 0; bit--) {
      addPin({
        id: `K${pNum}${bit}`,
        label: `K${pNum}${bit}`,
        zone: 'switches',
        x: gx + 16 + (7 - bit) * 26,
        y: 806,
        dir: 'output',
        desc: `拨动开关 K${pNum}${bit} 直接电平输出插孔`,
        singleSocket: true,
      })
    }
  }
  // Bottom-right 接地点 (GND lug)
  addPin({
    id: 'GND_LUG',
    label: '接地点',
    zone: 'switches',
    x: 1426,
    y: 794,
    dir: 'ground',
    desc: '面板公共接地点 (GND)',
    singleSocket: true,
  })

  // ==================== 11. 线路实验区域 (IC1, IC2, IC3 — 3×40P ZIF) ====================
  // Real layout from photos: IC3 top, IC2 middle, IC1 bottom!
  const zifSpecs: Array<{ slot: 'IC3' | 'IC2' | 'IC1'; yTop: number }> = [
    { slot: 'IC3', yTop: 62 },
    { slot: 'IC2', yTop: 280 },
    { slot: 'IC1', yTop: 498 },
  ]
  zifSpecs.forEach(({ slot, yTop }) => {
    // Power sockets left (GND) and right (VCC) — matching real photos!
    addPin({ id: `${slot}_GND1`, label: 'GND', zone: 'zif_area', x: 1134, y: yTop + 72, dir: 'ground', desc: `${slot} 接地孔 GND`, singleSocket: true })
    addPin({ id: `${slot}_GND2`, label: 'GND', zone: 'zif_area', x: 1134, y: yTop + 98, dir: 'ground', desc: `${slot} 接地孔 GND`, singleSocket: true })
    addPin({ id: `${slot}_VCC1`, label: 'VCC', zone: 'zif_area', x: 1424, y: yTop + 72, dir: 'power', desc: `${slot} +5V 电源孔 VCC`, singleSocket: true })
    addPin({ id: `${slot}_VCC2`, label: 'VCC', zone: 'zif_area', x: 1424, y: yTop + 98, dir: 'power', desc: `${slot} +5V 电源孔 VCC`, singleSocket: true })

    // Top pins 40 down to 21 (two staggered rows matching real photos!) + 20P red header DP*ICxH
    const topPinSpecs: Array<{ id: string; label: string; dir: PinDef['dir']; desc: string }> = []
    for (let i = 0; i < 20; i++) {
      const pinNo = 40 - i
      const px = 1166 + i * 12.6
      const py = pinNo % 2 === 0 ? yTop + 12 : yTop + 30
      addPin({
        id: `${slot}_P${pinNo}`,
        label: `${slot}-${pinNo}`,
        zone: 'zif_area',
        x: px,
        y: py,
        dir: 'bidir',
        desc: `${slot} 锁紧座第 ${pinNo} 脚单孔`,
        singleSocket: true,
      })
      topPinSpecs.push({
        id: `${slot}_H${pinNo}`,
        label: `${slot}-${pinNo}`,
        dir: 'bidir',
        desc: `${slot} 排针第 ${pinNo} 脚`,
      })
    }
    addHorizontalHeader({
      id: `DP*${slot}H`,
      label: `DP*${slot}H`,
      zone: 'zif_area',
      x: 1170,
      y: yTop + 44,
      pinCount: 20,
      pitch: 11.2,
      desc: `${slot} 上排 20 针排针 (Pin 40..21)`,
      pinSpecs: topPinSpecs,
    })

    // Bottom pins 1..20 (two staggered rows) + 20P red header DP*ICxL
    const botPinSpecs: Array<{ id: string; label: string; dir: PinDef['dir']; desc: string }> = []
    for (let i = 0; i < 20; i++) {
      const pinNo = i + 1
      const px = 1166 + i * 12.6
      const py = pinNo % 2 === 1 ? yTop + 148 : yTop + 166
      addPin({
        id: `${slot}_P${pinNo}`,
        label: `${slot}-${pinNo}`,
        zone: 'zif_area',
        x: px,
        y: py,
        dir: 'bidir',
        desc: `${slot} 锁紧座第 ${pinNo} 脚单孔`,
        singleSocket: true,
      })
      botPinSpecs.push({
        id: `${slot}_H${pinNo}`,
        label: `${slot}-${pinNo}`,
        dir: 'bidir',
        desc: `${slot} 排针第 ${pinNo} 脚`,
      })
    }
    addHorizontalHeader({
      id: `DP*${slot}L`,
      label: `DP*${slot}L`,
      zone: 'zif_area',
      x: 1170,
      y: yTop + 122,
      pinCount: 20,
      pitch: 11.2,
      desc: `${slot} 下排 20 针排针 (Pin 1..20)`,
      pinSpecs: botPinSpecs,
    })
  })

  const pinMap: Record<string, PinDef> = {}
  pins.forEach((p) => {
    pinMap[p.id] = p
  })
  const headerMap: Record<string, HeaderDef> = {}
  headers.forEach((h) => {
    headerMap[h.id] = h
  })

  return { pins, headers, pinMap, headerMap }
}

const GEO = buildBoardGeometry()
export const BOARD_PINS = GEO.pins
export const BOARD_HEADERS = GEO.headers
export const PIN_MAP = GEO.pinMap
export const HEADER_MAP = GEO.headerMap

/**
 * Fixed internal PCB traces that physically link duplicate sockets/headers on the board:
 * - Each ZIF pin single socket (ICx_Pn) is physically shorted on PCB to its header pin (ICx_Hn)
 * - Each General LED single socket (S_Hx_b) is physically shorted to its header pin (Hx_b)
 * - Each FPGA FIN single socket (S_FINb) is physically shorted to DP*FIN pin (FINb)
 * - All GND sockets share the common ground plane; all VCC sockets share +5V rail
 */
export const INTERNAL_FIXED_TRACES: Array<[string, string]> = (() => {
  const traces: Array<[string, string]> = []
  // LED single <-> header
  for (let h = 0; h < 4; h++) {
    for (let b = 0; b < 8; b++) {
      traces.push([`S_H${h}_${b}`, `H${h}_${b}`])
    }
  }
  // FIN single <-> header
  for (let b = 0; b < 8; b++) {
    traces.push([`S_FIN${b}`, `FIN${b}`])
  }
  // ZIF single <-> header
  for (const slot of ['IC1', 'IC2', 'IC3'] as const) {
    for (let p = 1; p <= 40; p++) {
      traces.push([`${slot}_P${p}`, `${slot}_H${p}`])
    }
  }
  // Common GND rail
  const gnds = ['SYS_GND', 'GND_LUG', 'IC1_GND1', 'IC1_GND2', 'IC2_GND1', 'IC2_GND2', 'IC3_GND1', 'IC3_GND2']
  for (let i = 1; i < gnds.length; i++) traces.push([gnds[0], gnds[i]])
  // Common VCC rail
  const vccs = ['SYS_VCC', 'IC1_VCC1', 'IC1_VCC2', 'IC2_VCC1', 'IC2_VCC2', 'IC3_VCC1', 'IC3_VCC2']
  for (let i = 1; i < vccs.length; i++) traces.push([vccs[0], vccs[i]])
  return traces
})()

export const WIRE_COLORS = [
  { id: '#ef4444', name: '红' },
  { id: '#3b82f6', name: '蓝' },
  { id: '#22c55e', name: '绿' },
  { id: '#eab308', name: '黄' },
  { id: '#f97316', name: '橙' },
  { id: '#a855f7', name: '紫' },
  { id: '#e2e8f0', name: '白' },
  { id: '#475569', name: '黑' },
]

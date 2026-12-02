import { bitToLogic, logicToBit, type LogicVal, type ZifChipState } from '../types.ts'

export interface TtlChipSpec {
  id: string
  name: string
  category: 'gate' | 'decoder' | 'buffer' | 'register' | 'counter' | 'alu' | 'memory'
  pinCount: number
  vccPin: number
  gndPin: number
  summary: string
  /** Pin labels indexed 1..pinCount */
  pinNames: Record<number, string>
  /** Evaluate outputs given inputs pinIn[1..pinCount] and mutable state */
  evaluate: (
    pinIn: Record<number, LogicVal>,
    state: ZifChipState,
    powered: boolean,
  ) => Partial<Record<number, LogicVal>>
}

function lvNot(a: LogicVal): LogicVal {
  if (a === '0') return '1'
  if (a === '1') return '0'
  return 'X'
}

function lvAnd(a: LogicVal, b: LogicVal): LogicVal {
  if (a === '0' || b === '0') return '0'
  if (a === '1' && b === '1') return '1'
  return 'X'
}

function lvOr(a: LogicVal, b: LogicVal): LogicVal {
  if (a === '1' || b === '1') return '1'
  if (a === '0' && b === '0') return '0'
  return 'X'
}

function lvXor(a: LogicVal, b: LogicVal): LogicVal {
  if ((a === '0' || a === '1') && (b === '0' || b === '1')) {
    return a !== b ? '1' : '0'
  }
  return 'X'
}

/** Resolve floating TTL input to HIGH ('1') if unconnected, matching real 74LS open-input behavior */
function ttlIn(v: LogicVal | undefined, defaultHigh = true): LogicVal {
  if (!v || v === 'Z') return defaultHigh ? '1' : '0'
  return v
}

export const TTL_LIBRARY: Record<string, TtlChipSpec> = {
  '74LS00': {
    id: '74LS00',
    name: '74LS00 四 2 输入与非门',
    category: 'gate',
    pinCount: 14,
    vccPin: 14,
    gndPin: 7,
    summary: '4 组独立 2 输入 NAND 门 (1A,1B→1Y; 2A,2B→2Y; 3A,3B→3Y; 4A,4B→4Y)',
    pinNames: {
      1: '1A', 2: '1B', 3: '1Y', 4: '2A', 5: '2B', 6: '2Y', 7: 'GND',
      8: '3Y', 9: '3A', 10: '3B', 11: '4Y', 12: '4A', 13: '4B', 14: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      return {
        3: lvNot(lvAnd(ttlIn(p[1]), ttlIn(p[2]))),
        6: lvNot(lvAnd(ttlIn(p[4]), ttlIn(p[5]))),
        8: lvNot(lvAnd(ttlIn(p[9]), ttlIn(p[10]))),
        11: lvNot(lvAnd(ttlIn(p[12]), ttlIn(p[13]))),
      }
    },
  },
  '74LS04': {
    id: '74LS04',
    name: '74LS04 六反相器',
    category: 'gate',
    pinCount: 14,
    vccPin: 14,
    gndPin: 7,
    summary: '6 路非门 (1→2, 3→4, 5→6, 9→8, 11→10, 13→12)',
    pinNames: {
      1: '1A', 2: '1Y', 3: '2A', 4: '2Y', 5: '3A', 6: '3Y', 7: 'GND',
      8: '4Y', 9: '4A', 10: '5Y', 11: '5A', 12: '6Y', 13: '6A', 14: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      return {
        2: lvNot(ttlIn(p[1])),
        4: lvNot(ttlIn(p[3])),
        6: lvNot(ttlIn(p[5])),
        8: lvNot(ttlIn(p[9])),
        10: lvNot(ttlIn(p[11])),
        12: lvNot(ttlIn(p[13])),
      }
    },
  },
  '74LS08': {
    id: '74LS08',
    name: '74LS08 四 2 输入与门',
    category: 'gate',
    pinCount: 14,
    vccPin: 14,
    gndPin: 7,
    summary: '4 组独立 2 输入 AND 门',
    pinNames: {
      1: '1A', 2: '1B', 3: '1Y', 4: '2A', 5: '2B', 6: '2Y', 7: 'GND',
      8: '3Y', 9: '3A', 10: '3B', 11: '4Y', 12: '4A', 13: '4B', 14: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      return {
        3: lvAnd(ttlIn(p[1]), ttlIn(p[2])),
        6: lvAnd(ttlIn(p[4]), ttlIn(p[5])),
        8: lvAnd(ttlIn(p[9]), ttlIn(p[10])),
        11: lvAnd(ttlIn(p[12]), ttlIn(p[13])),
      }
    },
  },
  '74LS32': {
    id: '74LS32',
    name: '74LS32 四 2 输入或门',
    category: 'gate',
    pinCount: 14,
    vccPin: 14,
    gndPin: 7,
    summary: '4 组独立 2 输入 OR 门',
    pinNames: {
      1: '1A', 2: '1B', 3: '1Y', 4: '2A', 5: '2B', 6: '2Y', 7: 'GND',
      8: '3Y', 9: '3A', 10: '3B', 11: '4Y', 12: '4A', 13: '4B', 14: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      return {
        3: lvOr(ttlIn(p[1]), ttlIn(p[2])),
        6: lvOr(ttlIn(p[4]), ttlIn(p[5])),
        8: lvOr(ttlIn(p[9]), ttlIn(p[10])),
        11: lvOr(ttlIn(p[12]), ttlIn(p[13])),
      }
    },
  },
  '74LS86': {
    id: '74LS86',
    name: '74LS86 四 2 输入异或门',
    category: 'gate',
    pinCount: 14,
    vccPin: 14,
    gndPin: 7,
    summary: '4 组独立 2 输入 XOR 门（常用于半加器/全加器/奇偶校验实验）',
    pinNames: {
      1: '1A', 2: '1B', 3: '1Y', 4: '2A', 5: '2B', 6: '2Y', 7: 'GND',
      8: '3Y', 9: '3A', 10: '3B', 11: '4Y', 12: '4A', 13: '4B', 14: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      return {
        3: lvXor(ttlIn(p[1]), ttlIn(p[2])),
        6: lvXor(ttlIn(p[4]), ttlIn(p[5])),
        8: lvXor(ttlIn(p[9]), ttlIn(p[10])),
        11: lvXor(ttlIn(p[12]), ttlIn(p[13])),
      }
    },
  },
  '74LS138': {
    id: '74LS138',
    name: '74LS138 3-8 译码器',
    category: 'decoder',
    pinCount: 16,
    vccPin: 16,
    gndPin: 8,
    summary: '3-8 线低有效译码器：G1=1 且 /G2A=/G2B=0 时，CBA 译码选中 /Y0–/Y7',
    pinNames: {
      1: 'A', 2: 'B', 3: 'C', 4: '/G2A', 5: '/G2B', 6: 'G1', 7: '/Y7', 8: 'GND',
      9: '/Y6', 10: '/Y5', 11: '/Y4', 12: '/Y3', 13: '/Y2', 14: '/Y1', 15: '/Y0', 16: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      const en = ttlIn(p[6]) === '1' && ttlIn(p[4], false) === '0' && ttlIn(p[5], false) === '0'
      const idx =
        (logicToBit(ttlIn(p[3], false)) << 2) |
        (logicToBit(ttlIn(p[2], false)) << 1) |
        logicToBit(ttlIn(p[1], false))
      const yPins = [15, 14, 13, 12, 11, 10, 9, 7]
      const out: Record<number, LogicVal> = {}
      yPins.forEach((pin, i) => {
        out[pin] = en && i === idx ? '0' : '1'
      })
      return out
    },
  },
  '74LS139': {
    id: '74LS139',
    name: '74LS139 双 2-4 译码器',
    category: 'decoder',
    pinCount: 16,
    vccPin: 16,
    gndPin: 8,
    summary: '2 组独立 2-4 译码器 (/1G, 1A, 1B → /1Y0–/1Y3; /2G, 2A, 2B → /2Y0–/2Y3)',
    pinNames: {
      1: '/1G', 2: '1A', 3: '1B', 4: '/1Y0', 5: '/1Y1', 6: '/1Y2', 7: '/1Y3', 8: 'GND',
      9: '/2Y3', 10: '/2Y2', 11: '/2Y1', 12: '/2Y0', 13: '2B', 14: '2A', 15: '/2G', 16: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      const out: Record<number, LogicVal> = {}
      const en1 = ttlIn(p[1], false) === '0'
      const idx1 = (logicToBit(ttlIn(p[3], false)) << 1) | logicToBit(ttlIn(p[2], false))
      ;[4, 5, 6, 7].forEach((pin, i) => {
        out[pin] = en1 && i === idx1 ? '0' : '1'
      })
      const en2 = ttlIn(p[15], false) === '0'
      const idx2 = (logicToBit(ttlIn(p[13], false)) << 1) | logicToBit(ttlIn(p[14], false))
      ;[12, 11, 10, 9].forEach((pin, i) => {
        out[pin] = en2 && i === idx2 ? '0' : '1'
      })
      return out
    },
  },
  '74LS161': {
    id: '74LS161',
    name: '74LS161 4 位同步二进制计数器',
    category: 'counter',
    pinCount: 16,
    vccPin: 16,
    gndPin: 8,
    summary: '带异步清零 /CLR、同步置数 /LOAD、使能 ENP/ENT 及进位输出 RCO',
    pinNames: {
      1: '/CLR', 2: 'CLK', 3: 'A', 4: 'B', 5: 'C', 6: 'D', 7: 'ENP', 8: 'GND',
      9: '/LOAD', 10: 'ENT', 11: 'QD', 12: 'QC', 13: 'QB', 14: 'QA', 15: 'RCO', 16: 'VCC',
    },
    evaluate(p, state, powered) {
      if (!powered) return {}
      let count = typeof state.internal.count === 'number' ? state.internal.count : 0
      const clr = ttlIn(p[1])
      const clk = ttlIn(p[2], false)
      const load = ttlIn(p[9])
      const enp = ttlIn(p[7])
      const ent = ttlIn(p[10])

      if (clr === '0') {
        count = 0
      } else if (state.lastClk === '0' && clk === '1') {
        if (load === '0') {
          count =
            (logicToBit(ttlIn(p[6], false)) << 3) |
            (logicToBit(ttlIn(p[5], false)) << 2) |
            (logicToBit(ttlIn(p[4], false)) << 1) |
            logicToBit(ttlIn(p[3], false))
        } else if (enp === '1' && ent === '1') {
          count = (count + 1) & 0xf
        }
      }
      state.lastClk = clk
      state.internal.count = count
      const rco = count === 15 && ent === '1' ? '1' : '0'
      return {
        14: bitToLogic(count & 1),
        13: bitToLogic(count & 2),
        12: bitToLogic(count & 4),
        11: bitToLogic(count & 8),
        15: rco,
      }
    },
  },
  '74LS244': {
    id: '74LS244',
    name: '74LS244 八路三态缓冲器',
    category: 'buffer',
    pinCount: 20,
    vccPin: 20,
    gndPin: 10,
    summary: '双 4 位三态总线驱动器 (/1G=0 使能 1A→1Y; /2G=0 使能 2A→2Y)',
    pinNames: {
      1: '/1G', 2: '1A1', 3: '2Y4', 4: '1A2', 5: '2Y3', 6: '1A3', 7: '2Y2', 8: '1A4', 9: '2Y1', 10: 'GND',
      11: '2A1', 12: '1Y4', 13: '2A2', 14: '1Y3', 15: '2A3', 16: '1Y2', 17: '2A4', 18: '1Y1', 19: '/2G', 20: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      const en1 = ttlIn(p[1]) === '0'
      const en2 = ttlIn(p[19]) === '0'
      return {
        18: en1 ? ttlIn(p[2], false) : 'Z',
        16: en1 ? ttlIn(p[4], false) : 'Z',
        14: en1 ? ttlIn(p[6], false) : 'Z',
        12: en1 ? ttlIn(p[8], false) : 'Z',
        9: en2 ? ttlIn(p[11], false) : 'Z',
        7: en2 ? ttlIn(p[13], false) : 'Z',
        5: en2 ? ttlIn(p[15], false) : 'Z',
        3: en2 ? ttlIn(p[17], false) : 'Z',
      }
    },
  },
  '74LS245': {
    id: '74LS245',
    name: '74LS245 八路双向总线收发器',
    category: 'buffer',
    pinCount: 20,
    vccPin: 20,
    gndPin: 10,
    summary: '/G=0 时使能：DIR=1 为 A→B，DIR=0 为 B→A',
    pinNames: {
      1: 'DIR', 2: 'A0', 3: 'A1', 4: 'A2', 5: 'A3', 6: 'A4', 7: 'A5', 8: 'A6', 9: 'A7', 10: 'GND',
      11: 'B7', 12: 'B6', 13: 'B5', 14: 'B4', 15: 'B3', 16: 'B2', 17: 'B1', 18: 'B0', 19: '/G', 20: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      const en = ttlIn(p[19]) === '0'
      if (!en) return {}
      const dirAtoB = ttlIn(p[1]) === '1'
      const out: Record<number, LogicVal> = {}
      for (let i = 0; i < 8; i++) {
        const aPin = 2 + i
        const bPin = 18 - i
        if (dirAtoB) out[bPin] = ttlIn(p[aPin], false)
        else out[aPin] = ttlIn(p[bPin], false)
      }
      return out
    },
  },
  '74LS273': {
    id: '74LS273',
    name: '74LS273 带清零 8 位寄存器',
    category: 'register',
    pinCount: 20,
    vccPin: 20,
    gndPin: 10,
    summary: '8 位 D 触发器，/CLR=0 异步清零，CLK 上升沿锁存 D0–D7 → Q0–Q7',
    pinNames: {
      1: '/CLR', 2: 'Q0', 3: 'D0', 4: 'D1', 5: 'Q1', 6: 'Q2', 7: 'D2', 8: 'D3', 9: 'Q3', 10: 'GND',
      11: 'CLK', 12: 'Q4', 13: 'D4', 14: 'D5', 15: 'Q5', 16: 'Q6', 17: 'D6', 18: 'D7', 19: 'Q7', 20: 'VCC',
    },
    evaluate(p, state, powered) {
      if (!powered) return {}
      let q = typeof state.internal.q === 'number' ? state.internal.q : 0
      const clr = ttlIn(p[1])
      const clk = ttlIn(p[11], false)
      const dPins = [3, 4, 7, 8, 13, 14, 17, 18]
      const qPins = [2, 5, 6, 9, 12, 15, 16, 19]
      if (clr === '0') {
        q = 0
      } else if (state.lastClk === '0' && clk === '1') {
        q = 0
        dPins.forEach((dp, i) => {
          if (ttlIn(p[dp], false) === '1') q |= 1 << i
        })
      }
      state.lastClk = clk
      state.internal.q = q
      const out: Record<number, LogicVal> = {}
      qPins.forEach((qp, i) => {
        out[qp] = bitToLogic(q & (1 << i))
      })
      return out
    },
  },
  '74LS377': {
    id: '74LS377',
    name: '74LS377 带使能 8 位寄存器',
    category: 'register',
    pinCount: 20,
    vccPin: 20,
    gndPin: 10,
    summary: 'TEC-XP-II 同款指令/地址寄存器芯片：/G=0 时 CLK 上升沿锁存 D0–D7',
    pinNames: {
      1: '/G', 2: 'Q0', 3: 'D0', 4: 'D1', 5: 'Q1', 6: 'Q2', 7: 'D2', 8: 'D3', 9: 'Q3', 10: 'GND',
      11: 'CLK', 12: 'Q4', 13: 'D4', 14: 'D5', 15: 'Q5', 16: 'Q6', 17: 'D6', 18: 'D7', 19: 'Q7', 20: 'VCC',
    },
    evaluate(p, state, powered) {
      if (!powered) return {}
      let q = typeof state.internal.q === 'number' ? state.internal.q : 0
      const g = ttlIn(p[1], false)
      const clk = ttlIn(p[11], false)
      const dPins = [3, 4, 7, 8, 13, 14, 17, 18]
      const qPins = [2, 5, 6, 9, 12, 15, 16, 19]
      if (state.lastClk === '0' && clk === '1' && g === '0') {
        q = 0
        dPins.forEach((dp, i) => {
          if (ttlIn(p[dp], false) === '1') q |= 1 << i
        })
      }
      state.lastClk = clk
      state.internal.q = q
      const out: Record<number, LogicVal> = {}
      qPins.forEach((qp, i) => {
        out[qp] = bitToLogic(q & (1 << i))
      })
      return out
    },
  },
  '74LS181': {
    id: '74LS181',
    name: '74LS181 4 位算术逻辑单元 (ALU)',
    category: 'alu',
    pinCount: 24,
    vccPin: 24,
    gndPin: 12,
    summary: '经典 4 位 ALU：S3–S0 选择 16 种逻辑(M=1)/算术(M=0)运算，带 /Cn、A=B、/Cn+4',
    pinNames: {
      1: 'B0', 2: 'A0', 3: 'S3', 4: 'S2', 5: 'S1', 6: 'S0', 7: '/Cn', 8: 'M',
      9: 'F0', 10: 'F1', 11: 'F2', 12: 'GND', 13: 'F3', 14: 'A=B', 15: '/P',
      16: '/Cn+4', 17: '/G', 18: 'B3', 19: 'A3', 20: 'B2', 21: 'A2', 22: 'B1', 23: 'A1', 24: 'VCC',
    },
    evaluate(p, _s, powered) {
      if (!powered) return {}
      const a =
        (logicToBit(ttlIn(p[19], false)) << 3) |
        (logicToBit(ttlIn(p[21], false)) << 2) |
        (logicToBit(ttlIn(p[23], false)) << 1) |
        logicToBit(ttlIn(p[2], false))
      const b =
        (logicToBit(ttlIn(p[18], false)) << 3) |
        (logicToBit(ttlIn(p[20], false)) << 2) |
        (logicToBit(ttlIn(p[22], false)) << 1) |
        logicToBit(ttlIn(p[1], false))
      const s =
        (logicToBit(ttlIn(p[3], false)) << 3) |
        (logicToBit(ttlIn(p[4], false)) << 2) |
        (logicToBit(ttlIn(p[5], false)) << 1) |
        logicToBit(ttlIn(p[6], false))
      const m = logicToBit(ttlIn(p[8], false))
      const cnActive = ttlIn(p[7]) === '0' ? 1 : 0 // active-low /Cn (1 means carry-in=1 in active-high data)

      let f = 0
      let cout = 0
      if (m === 1) {
        // Logic operations (active-high data table)
        const na = (~a) & 0xf
        const nb = (~b) & 0xf
        const logicOps = [
          na, ~(a | b), na & b, 0, ~(a & b), nb, a ^ b, a & nb,
          na | b, ~(a ^ b), b, a & b, 0xf, a | nb, a | b, a,
        ]
        f = logicOps[s] & 0xf
        cout = 0
      } else {
        // Arithmetic operations (active-high data, /Cn=1 -> no carry, /Cn=0 -> +1)
        const c = cnActive
        const nb = (~b) & 0xf
        let res = 0
        switch (s) {
          case 0: res = a + c; break
          case 1: res = (a | b) + c; break
          case 2: res = (a | nb) + c; break
          case 3: res = 0xf + c; break
          case 4: res = a + (a & nb) + c; break
          case 5: res = (a | b) + (a & nb) + c; break
          case 6: res = a + nb + c; break // A - B - 1 + C
          case 7: res = (a & nb) + 0xf + c; break
          case 8: res = a + (a & b) + c; break
          case 9: res = a + b + c; break // A + B + C
          case 10: res = (a | nb) + (a & b) + c; break
          case 11: res = (a & b) + 0xf + c; break
          case 12: res = a + a + c; break
          case 13: res = (a | b) + a + c; break
          case 14: res = (a | nb) + a + c; break
          case 15: res = a + 0xf + c; break
        }
        f = res & 0xf
        cout = res > 0xf ? 1 : 0
      }

      return {
        9: bitToLogic(f & 1),
        10: bitToLogic(f & 2),
        11: bitToLogic(f & 4),
        13: bitToLogic(f & 8),
        14: f === 0xf ? '1' : '0',
        16: cout ? '0' : '1', // /Cn+4 active-low
      }
    },
  },
  HM6116: {
    id: 'HM6116',
    name: 'HM6116 2K×8 静态随机存储器 (SRAM)',
    category: 'memory',
    pinCount: 24,
    vccPin: 24,
    gndPin: 12,
    summary: 'TEC-XP-II 同款 SRAM：/CS=0 且 /WE=0 写入；/CS=0 且 /OE=0 读出 (A10–A0, I/O0–7)',
    pinNames: {
      1: 'A7', 2: 'A6', 3: 'A5', 4: 'A4', 5: 'A3', 6: 'A2', 7: 'A1', 8: 'A0',
      9: 'IO0', 10: 'IO1', 11: 'IO2', 12: 'GND', 13: 'IO3', 14: 'IO4', 15: 'IO5',
      16: 'IO6', 17: 'IO7', 18: '/CS', 19: 'A10', 20: '/OE', 21: '/WE', 22: 'A9', 23: 'A8', 24: 'VCC',
    },
    evaluate(p, state, powered) {
      if (!powered) {
        // Volatile RAM loses data on power-off!
        delete state.internal.mem
        return {}
      }
      if (!Array.isArray(state.internal.mem)) {
        state.internal.mem = new Array(2048).fill(0)
      }
      const mem = state.internal.mem as number[]
      const cs = ttlIn(p[18])
      const oe = ttlIn(p[20])
      const we = ttlIn(p[21])
      const addrPins = [8, 7, 6, 5, 4, 3, 2, 1, 23, 22, 19] // A0..A10
      const ioPins = [9, 10, 11, 13, 14, 15, 16, 17] // IO0..IO7
      let addr = 0
      addrPins.forEach((ap, i) => {
        if (ttlIn(p[ap], false) === '1') addr |= 1 << i
      })
      if (cs !== '0') return {}
      if (we === '0') {
        let val = 0
        ioPins.forEach((ip, i) => {
          if (ttlIn(p[ip], false) === '1') val |= 1 << i
        })
        mem[addr] = val
        return {}
      }
      if (oe === '0') {
        const val = mem[addr] & 0xff
        const out: Record<number, LogicVal> = {}
        ioPins.forEach((ip, i) => {
          out[ip] = bitToLogic(val & (1 << i))
        })
        return out
      }
      return {}
    },
  },
}

export const TTL_CHIP_LIST = Object.values(TTL_LIBRARY)

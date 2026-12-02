import { DEFAULT_MAP_ROM, DEFAULT_MICROCODE } from '../microcode.ts'
import type { MachMode, MapRomEntry, MicroInstruction } from '../types.ts'
import { Am2910Sequencer } from './am2910.ts'

export interface MachCombOutputs {
  // To AM2901 (21 control signals)
  aAddr: number
  bAddr: number
  i8_6: number
  i5_3: number
  i2_0: number
  aluoe: 0 | 1
  ram15Drive: '0' | '1' | 'Z'
  ram0Drive: '0' | '1' | 'Z'
  c0: 0 | 1
  // To Decoder (74LS139 + 2×74LS138)
  mio: 0 | 1
  req: 0 | 1
  we: 0 | 1
  // To Buses
  ab: number
  abActive: boolean
  dbOut: number
  dbActive: boolean
  // To IR (2×74LS377)
  irG: 0 | 1 // active-low
  // To AM2910 & Indicators
  ci: number
  cc: 0 | 1
  ccen: 0 | 1
  dd: number
  t2_t0: number // 3-bit T2..T0
  fc: 0 | 1
  fz: 0 | 1
  // Standalone MACH 8-bit ALU outputs (when mode === 'mach_alu8')
  alu8Y?: number
  alu8Acc?: number
  alu8AccOe?: boolean
  alu8Carry?: 0 | 1
  alu8Zero?: 0 | 1
}

/**
 * Lattice ispMACH LC4256V CPLD Controller.
 * Faithfully implements:
 *  1) Microprogram Controller (a_16_mc_1_new_1006.abl) + 3-level Nested Interrupts (Lab 6)
 *  2) Hardwired Controller (inst_11_rom.abl, Lab 8)
 *  3) Standalone 8-bit ALU (alu8_16.abl, Lab 5)
 */
export class MachController {
  public mode: MachMode = 'microprogram'
  public mapRom: MapRomEntry[] = DEFAULT_MAP_ROM.map((m) => ({ ...m }))
  public microcode: Map<number, MicroInstruction> = new Map()
  // Internal registers (from a_16_mc_1_new_1006.abl)
  public pc = 0x2000
  public ar = 0
  public npc = 0
  public flagC: 0 | 1 = 0
  public flagZ: 0 | 1 = 0
  public flagV: 0 | 1 = 0
  public flagS: 0 | 1 = 0
  public yy = 0 // Current executing microaddress (6-bit)
  public currentMicro: MicroInstruction = DEFAULT_MICROCODE[0]
  // Hardwired timing counter t2..t0 (000=cif, 010=cexe, 011=cmem)
  public timing = 0
  // Standalone MACH 8-bit ALU accumulator (Lab 5)
  public alu8Acc = 0
  // 3-Level Nested Interrupt Controller (Manual P.43-47)
  public inte: 0 | 1 = 0
  public intPriority = 0 // P1,P0: 0=main, 1/2/3=ISR level
  public intPriorityStack: number[] = []
  public intReqLatch: [boolean, boolean, boolean] = [false, false, false] // intR1, intR2, intR3
  public intPhase: 0 | 1 | 2 | 3 = 0 // 0=normal, 1/2/3=interrupt implicit instruction steps
  public pendingIntLevel = 0
  // On-chip 16-word Debug ROM (Manual P.34 & P.54)
  public debugRom: number[] = [
    0x8800, 0x004e, // 00: MVRD R0, 004E
    0x8681,         // 02: OUT 81
    0x8800, 0x0037, // 03: MVRD R0, 0037
    0x8681,         // 05: OUT 81
    0x8810, 0x0010, // 06: MVRD R1, 0010
    0x8680,         // 08: OUT 80
    0x0720,         // 09: MVRR R2, R0
    0x8281,         // 0A: IN 81
    0x0b00,         // 0B: SHR R0
    0x45fd,         // 0C: JRNC 0A
    0x0702,         // 0D: MVRR R0, R2
    0x0810,         // 0E: DEC R1
    0x4603,         // 0F: JRZ 13
  ]

  public jedInfo = '出厂固件: a_16_mc_1_new_1006.jed (30条基本指令 + 中断扩展 EI/DI/IRET)'

  constructor() {
    this.loadMicrocodeTable(DEFAULT_MICROCODE)
  }

  loadMicrocodeTable(list: MicroInstruction[]): void {
    this.microcode.clear()
    for (const m of list) {
      this.microcode.set(m.addr & 0x3f, { ...m })
    }
    this.currentMicro = this.microcode.get(0) ?? DEFAULT_MICROCODE[0]
  }

  getMicrocodeList(): MicroInstruction[] {
    return Array.from(this.microcode.values()).sort((a, b) => a.addr - b.addr)
  }

  lookupMapRom(irOpcode: number): number {
    const found = this.mapRom.find((m) => m.opcode === (irOpcode & 0xff))
    return found ? found.entryAddr & 0x3f : 0x01 // unknown opcode safely loops to fetch
  }

  reset(startPc = 0x2000): void {
    this.pc = startPc & 0xffff
    this.ar = 0
    this.npc = 0
    this.flagC = 0
    this.flagZ = 0
    this.flagV = 0
    this.flagS = 0
    this.yy = 0
    this.timing = 0
    this.alu8Acc = 0
    this.inte = 0
    this.intPriority = 0
    this.intPriorityStack = []
    this.intReqLatch = [false, false, false]
    this.intPhase = 0
    this.pendingIntLevel = 0
    this.currentMicro = this.microcode.get(0) ?? DEFAULT_MICROCODE[0]
  }

  triggerInterruptButton(level: 1 | 2 | 3): void {
    this.intReqLatch[level - 1] = true
  }

  private getHighestPendingInterrupt(): number {
    if (this.intReqLatch[2]) return 3
    if (this.intReqLatch[1]) return 2
    if (this.intReqLatch[0]) return 1
    return 0
  }

  private isRelativeBranchTaken(irOpcode: number): boolean {
    switch (irOpcode & 0xff) {
      case 0x41: return true // JR
      case 0x44: return this.flagC === 1 // JRC
      case 0x45: return this.flagC === 0 // JRNC
      case 0x46: return this.flagZ === 1 // JRZ
      case 0x47: return this.flagZ === 0 // JRNZ
      default: return false
    }
  }

  private computeAdderSum(ir: number, isRelBranchStep: boolean): number {
    if (isRelBranchStep) {
      const off8 = ir & 0xff
      const signed = off8 >= 128 ? off8 - 256 : off8
      return (this.pc + signed) & 0xffff
    }
    return (this.pc + 1) & 0xffff
  }

  /**
   * Combinational outputs of LC4256V for current microinstruction / hardwired step / alu8 mode.
   */
  evaluateComb(params: {
    ir: number
    link1: boolean // Handis switch
    link0: boolean // LINK switch
    resetHeld: boolean
    am2910: Am2910Sequencer
    // For Lab 5 standalone 8-bit ALU mode:
    abHigh4In?: number // AB15..12 = [alu_f1, alu_f0, b_sel, oe]
    dbHigh8In?: number // DB15..8 = D7..0
  }): MachCombOutputs {
    // ---- Mode 3: Lab 5 Standalone MACH 8-bit ALU (alu8_16.abl) ----
    if (this.mode === 'mach_alu8') {
      const ctrl = (params.abHigh4In ?? 0) & 0xf
      const aluF = (ctrl >> 2) & 0x3 // alu_f1, alu_f0
      const bSel = (ctrl >> 1) & 0x1
      const oe = (ctrl & 0x1) === 1
      const d = (params.dbHigh8In ?? 0) & 0xff
      const b = bSel ? this.alu8Acc & 0xff : 0
      const aSel = aluF === 1 ? 1 : 0
      const a = aSel ? (~d) & 0xff : d
      const c0 = aluF === 1 ? 1 : 0

      let y = 0
      let carry: 0 | 1 = 0
      if (aluF === 0 || aluF === 1) {
        const s = b + a + c0
        y = s & 0xff
        const c8 = s > 0xff ? 1 : 0
        carry = aluF === 0 ? (c8 as 0 | 1) : ((1 - c8) as 0 | 1)
      } else if (aluF === 2) {
        y = (b & a) & 0xff
        carry = 0
      } else {
        y = (b | a) & 0xff
        carry = 0
      }
      const zero: 0 | 1 = y === 0 ? 1 : 0

      return {
        aAddr: 0, bAddr: 0, i8_6: 1, i5_3: 0, i2_0: 0, aluoe: 1,
        ram15Drive: 'Z', ram0Drive: 'Z', c0: 0,
        mio: 1, req: 0, we: 1,
        ab: (oe ? this.alu8Acc & 0xff : 0) | (carry << 9) | (zero << 8),
        abActive: false, // Driven selectively per pin in simulator!
        dbOut: y,
        dbActive: false,
        irG: 1, ci: 0, cc: 1, ccen: 0, dd: 0, t2_t0: 0,
        fc: carry, fz: zero,
        alu8Y: y, alu8Acc: this.alu8Acc & 0xff, alu8AccOe: oe, alu8Carry: carry, alu8Zero: zero,
      }
    }

    // ---- Mode 2: Lab 8 Hardwired Controller (inst_11_rom.abl) ----
    if (this.mode === 'hardwired') {
      return this.evaluateHardwiredComb(params.ir, params.link1, params.link0)
    }

    // ---- Mode 1: Microprogram Controller (a_16_mc_1_new_1006.abl) ----
    // Handle Interrupt Implicit Instruction phases (Manual P.43)
    if (this.intPhase > 0) {
      if (this.intPhase === 1) {
        // Step 1: SP - 1 -> AR, SP
        return {
          aAddr: 4, bAddr: 4, i8_6: 0b011, i5_3: 0b001, i2_0: 0b011, aluoe: 0,
          ram15Drive: 'Z', ram0Drive: 'Z', c0: 0,
          mio: 1, req: 0, we: 0, ab: this.pc, abActive: true,
          dbOut: 0, dbActive: false, irG: 1,
          ci: 0b1110, cc: 1, ccen: 0, dd: 0, t2_t0: 0b111,
          fc: this.flagC, fz: this.flagZ,
        }
      }
      if (this.intPhase === 2) {
        // Step 2: PC -> MEM(AR)
        return {
          aAddr: 0, bAddr: 0, i8_6: 0b001, i5_3: 0, i2_0: 0, aluoe: 1,
          ram15Drive: 'Z', ram0Drive: 'Z', c0: 0,
          mio: 0, req: 0, we: 0, ab: this.ar, abActive: true,
          dbOut: this.pc, dbActive: true, irG: 1,
          ci: 0b1110, cc: 1, ccen: 0, dd: 0, t2_t0: 0b111,
          fc: this.flagC, fz: this.flagZ,
        }
      }
      // Step 3: Interrupt Vector -> PC (vector table at 2104H / 2108H / 210CH)
      return {
        aAddr: 0, bAddr: 0, i8_6: 0b001, i5_3: 0, i2_0: 0, aluoe: 1,
        ram15Drive: 'Z', ram0Drive: 'Z', c0: 0,
        mio: 1, req: 0, we: 1, ab: this.pc, abActive: true,
        dbOut: 0, dbActive: false, irG: 1,
        ci: 0b0011, cc: 0, ccen: 0, dd: 0x01, t2_t0: 0b111,
        fc: this.flagC, fz: this.flagZ,
      }
    }

    const u = this.currentMicro
    const yy = this.yy & 0x3f
    const ir = params.ir & 0xffff
    const irOp = (ir >> 8) & 0xff

    // Exact equations from a_16_mc_1_new_1006.abl lines 58-63:
    const temp = yy === 0x01 || yy === 0x13 || yy === 0x12 || yy === 0x24
    const handis = params.link1
    const link = params.link0
    const isManualOrRom = (handis && !link) || (!handis && link)
    const mioBit: 0 | 1 = (isManualOrRom && temp) ? 1 : u.mio

    // T2..T0 light up to prompt manual switch instruction entry when Handis=1, LINK=0 & temp
    const t2_t0 = handis && !link && temp ? 0b111 : (yy & 0x7)

    // Register A/B selection from [A_, B_] (a_16_mc_1_new_1006.abl lines 102-104)
    let aAddr = ir & 0xf
    let bAddr = (ir >> 4) & 0xf
    if (u.aSel === 0 && u.bSel === 1) {
      aAddr = 4
      bAddr = 4 // SP = R4
    } else if (u.aSel === 1 && u.bSel === 0) {
      aAddr = 0
      bAddr = 0 // R0
    }

    // Shift-in pins ram15 / ram0 (lines 105-106)
    const i7 = (u.i8_6 >> 1) & 1
    const ram15Drive: '0' | 'Z' = i7 === 0 ? '0' : 'Z'
    const ram0Drive: '0' | 'Z' = i7 === 1 ? '0' : 'Z'

    // Address Bus AB = ar_AB ? ar : pc
    const ab = (u.arAb ? this.ar : this.pc) & 0xffff

    // Data Bus driven by MACH on PSHF(1F), CALA(26), or on-chip debug ROM (!link1 & link0 & temp)
    let dbActive = false
    let dbOut = 0
    if (yy === 0x1f) {
      dbActive = true
      dbOut = (this.flagC << 7) | (this.flagZ << 6) | (this.flagV << 5) | (this.flagS << 4)
    } else if (yy === 0x26) {
      dbActive = true
      dbOut = this.npc & 0xffff
    } else if (temp && !handis && link) {
      dbActive = true
      dbOut = this.debugRom[this.pc & 0x0f] ?? 0x8f00
    }

    // AM2910 command & direct D input (DD5..DD0 = !_MAP & madr | !_PL & nadr)
    const ci = params.resetHeld ? 0 : u.ci
    const cc = u.cc
    const enables = params.am2910.getEnableSignals(ci)
    const madr = this.lookupMapRom(irOp)
    let dd = 0
    if (enables.map === 0) dd = madr & 0x3f
    else if (enables.pl === 0) dd = u.nadr & 0x3f
    // !DD7 = T0 (for 244 /G control in manual mode)
    const dd7 = (t2_t0 & 1) ? 0 : 1
    dd = (dd7 << 7) | (dd & 0x3f)

    return {
      aAddr,
      bAddr,
      i8_6: u.i8_6,
      i5_3: u.i5_3,
      i2_0: u.i2_0,
      aluoe: u.aluoe,
      ram15Drive,
      ram0Drive,
      c0: u.c0,
      mio: mioBit,
      req: u.req,
      we: u.we,
      ab,
      abActive: true,
      dbOut,
      dbActive,
      irG: yy === 0x01 ? 0 : 1,
      ci,
      cc,
      ccen: 0,
      dd,
      t2_t0,
      fc: this.flagC,
      fz: this.flagZ,
    }
  }

  private evaluateHardwiredComb(ir: number, handis: boolean, link: boolean): MachCombOutputs {
    const t = this.timing & 0x7
    const op = (ir >> 8) & 0xff
    const dr = (ir >> 4) & 0xf
    const sr = ir & 0xf
    const cif = t === 0
    const cexe = t === 2
    const cmem = t === 3

    let aluoe: 0 | 1 = 1
    let c0: 0 | 1 = 0
    let i8_6 = 0b001
    let i5_3 = 0b000
    let i2_0 = 0b000
    let aAddr = sr
    let bAddr = dr
    let mio: 0 | 1 = 1
    let req: 0 | 1 = 0
    let we: 0 | 1 = 1
    let ab = this.pc & 0xffff

    if (cif) {
      mio = 0
      req = 0
      we = 1
    } else if (cexe) {
      switch (op) {
        case 0x00: aluoe = 0; i8_6 = 3; i5_3 = 0; i2_0 = 1; break // ADD
        case 0x01: aluoe = 0; c0 = 1; i8_6 = 3; i5_3 = 1; i2_0 = 1; break // SUB
        case 0x02: aluoe = 0; i8_6 = 3; i5_3 = 4; i2_0 = 1; break // AND
        case 0x0b: aluoe = 0; i8_6 = 5; i5_3 = 0; i2_0 = 3; break // SHR
        case 0x45: break // JRNC
        case 0x80: mio = 0; req = 0; we = 1; break // JMPA
        case 0x88: i8_6 = 3; i2_0 = 7; mio = 0; req = 0; we = 1; break // MVRD
        case 0x81: aluoe = 0; i2_0 = 4; break // LDRR(1) SR->AR
        case 0x83: aluoe = 0; i2_0 = 3; break // STRR(1) DR->AR
        case 0x82: aAddr = 0; bAddr = 0; i8_6 = 3; i2_0 = 7; mio = 0; req = 1; we = 1; break // IN
        case 0x86: aAddr = 0; bAddr = 0; aluoe = 0; i2_0 = 4; mio = 0; req = 1; we = 0; break // OUT
      }
    } else if (cmem) {
      ab = this.ar & 0xffff
      if (op === 0x81) {
        i8_6 = 3; i2_0 = 7; mio = 0; req = 0; we = 1 // LDRR(2)
      } else if (op === 0x83) {
        aluoe = 0; i2_0 = 4; mio = 0; req = 0; we = 0 // STRR(2)
      }
    }

    const useDebugRom = !handis && link && (cif || (cexe && (op === 0x88 || op === 0x80)))
    return {
      aAddr, bAddr, i8_6, i5_3, i2_0, aluoe,
      ram15Drive: '0', ram0Drive: '0', c0,
      mio: useDebugRom ? 1 : mio,
      req, we, ab, abActive: true,
      dbOut: useDebugRom ? (this.debugRom[this.pc & 0xf] ?? 0) : 0,
      dbActive: useDebugRom,
      irG: cif ? 0 : 1,
      ci: 0, cc: 1, ccen: 0, dd: 0, t2_t0: t,
      fc: this.flagC, fz: this.flagZ,
    }
  }

  /**
   * Rising edge of system CLK inside LC4256V.
   */
  clockRisingEdge(params: {
    ir: number
    dbIn: number
    cy: 0 | 1
    zero: 0 | 1
    overflow: 0 | 1
    sign: 0 | 1
    ram15: 0 | 1
    ram0: 0 | 1
    nextYyFrom2910: number
    abHigh4In?: number
    dbHigh8In?: number
    comb: MachCombOutputs
  }): { completedInstruction: boolean; enteredInterrupt?: number } {
    // Mode 3: Lab 5 standalone 8-bit ALU latches Acc <= Y
    if (this.mode === 'mach_alu8') {
      if (params.comb.alu8Y !== undefined) {
        this.alu8Acc = params.comb.alu8Y & 0xff
      }
      return { completedInstruction: true }
    }

    const ir = params.ir & 0xffff
    const irOp = (ir >> 8) & 0xff
    const db = params.dbIn & 0xffff

    // Mode 2: Lab 8 Hardwired Controller
    if (this.mode === 'hardwired') {
      const t = this.timing & 0x7
      if (t === 0) {
        this.pc = (this.pc + 1) & 0xffff
        this.timing = 2
        return { completedInstruction: false }
      }
      if (t === 2) {
        if (irOp === 0x00 || irOp === 0x01) {
          this.flagC = params.cy
          this.flagZ = params.zero
        } else if (irOp === 0x02) {
          this.flagC = 0
          this.flagZ = params.zero
        } else if (irOp === 0x0b) {
          this.flagC = params.ram0
        } else if (irOp === 0x45 && this.flagC === 0) {
          this.pc = this.computeAdderSum(ir, true)
        } else if (irOp === 0x80) {
          this.pc = db
        } else if (irOp === 0x88) {
          this.pc = (this.pc + 1) & 0xffff
        } else if (irOp === 0x81 || irOp === 0x83) {
          this.ar = db
          this.timing = 3
          return { completedInstruction: false }
        }
        this.timing = 0
        return { completedInstruction: true }
      }
      this.timing = 0
      return { completedInstruction: true }
    }

    // Mode 1: Microprogram Controller
    // Handle active Interrupt Implicit Instruction steps
    if (this.intPhase === 1) {
      this.ar = db
      this.intPhase = 2
      return { completedInstruction: false }
    }
    if (this.intPhase === 2) {
      this.intPhase = 3
      return { completedInstruction: false }
    }
    if (this.intPhase === 3) {
      // Load interrupt vector address (2104H for level 1, 2108H for level 2, 210CH for level 3)
      const lvl = this.pendingIntLevel
      this.intPriorityStack.push(this.intPriority)
      this.intPriority = lvl
      this.inte = 0 // Manual P.47: Interrupt implicit instruction disables INTE until ISR executes EI
      this.intReqLatch[lvl - 1] = false
      this.pc = 0x2100 + lvl * 4
      this.intPhase = 0
      this.yy = 0x01
      this.currentMicro = this.microcode.get(0x01) ?? DEFAULT_MICROCODE[1]
      return { completedInstruction: true, enteredInterrupt: lvl }
    }

    const yy = this.yy & 0x3f
    const u = this.currentMicro

    // PC update rules (a_16_mc_1_new_1006.abl lines 84-88)
    if (yy === 0x01 || yy === 0x13) {
      this.pc = this.computeAdderSum(ir, false)
    } else if (yy === 0x0f && this.isRelativeBranchTaken(irOp)) {
      this.pc = this.computeAdderSum(ir, true)
    } else if (yy === 0x12 || yy === 0x15 || yy === 0x23 || yy === 0x24 || yy === 0x2a) {
      if (yy === 0x24) {
        this.npc = this.computeAdderSum(ir, false) // Save return address PC+1 to NPC
      }
      this.pc = db
    }

    // EI / DI / IRET special state updates
    if (yy === 0x27) this.inte = 1
    if (yy === 0x28) this.inte = 0
    if (yy === 0x2a) {
      this.intPriority = this.intPriorityStack.pop() ?? 0
    }

    // Flag updates (a_16_mc_1_new_1006.abl lines 89-93)
    switch (u.flg & 7) {
      case 0b001:
        this.flagC = params.cy
        this.flagZ = params.zero
        this.flagV = params.overflow
        this.flagS = params.sign
        break
      case 0b010:
        this.flagC = 0
        this.flagZ = params.zero
        this.flagV = 0
        this.flagS = params.sign
        break
      case 0b100:
        this.flagC = params.ram15
        break
      case 0b101:
        this.flagC = params.ram0
        break
      case 0b011:
        this.flagC = ((db >> 7) & 1) as 0 | 1
        this.flagZ = ((db >> 6) & 1) as 0 | 1
        this.flagV = ((db >> 5) & 1) as 0 | 1
        this.flagS = ((db >> 4) & 1) as 0 | 1
        break
    }

    // AR update
    if (u.arCe === 1) {
      this.ar = db
    }

    // Next microinstruction from AM2910 Y5..Y0
    const nextYy = params.nextYyFrom2910 & 0x3f
    const completed = yy !== 0x00 && yy !== 0x01 && yy !== 0x02 && nextYy === 0x01

    // Check 3-level nested interrupt right at instruction boundary (inst_end)!
    if (completed && this.inte === 1) {
      const highest = this.getHighestPendingInterrupt()
      if (highest > this.intPriority) {
        this.pendingIntLevel = highest
        this.intPhase = 1
        return { completedInstruction: true }
      }
    }

    this.yy = nextYy
    this.currentMicro = this.microcode.get(nextYy) ?? DEFAULT_MICROCODE[1]
    return { completedInstruction: completed }
  }
}

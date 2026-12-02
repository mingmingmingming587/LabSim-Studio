import { BOARD_PINS, HEADER_MAP, PIN_MAP } from './boardDef.ts'
import { Am2901Bank16 } from './chips/am2901.ts'
import { Am2910Sequencer } from './chips/am2910.ts'
import { MachController } from './chips/machController.ts'
import { TTL_LIBRARY } from './chips/ttlLibrary.ts'
import { Usart8251 } from './chips/usart8251.ts'
import {
  CAPSTONE_PRESETS,
  DEFAULT_MAP_ROM,
  DEFAULT_MICROCODE,
  microInstructionToHex32,
  PPJA_FAULT_VARIANTS,
  type PpjaFaultVariant,
} from './microcode.ts'
import { NetlistSolver } from './netlist.ts'
import {
  binN,
  bitToLogic,
  hex2,
  hex4,
  logicToBit,
  type HardwareLogEntry,
  type LogicVal,
  type LogicWaveSample,
  type MachMode,
  type MicroCycleTraceRow,
  type NetConflict,
  type RibbonCable,
  type SerializedCircuit,
  type SingleWire,
  type WireConnection,
  type ZifChipState,
  type ZifSlotId,
} from './types.ts'

export interface TecBenchState {
  // Power & mode switches
  mainPower: boolean
  sw1Mach: boolean // 开关1: LC4256V + IR 2×74LS377
  sw2Am2910: boolean // 开关2: AM2910
  sw3Alu: boolean // 开关3: 4×AM2901
  sw4Fpga: boolean // 开关4: LFEC3E FPGA
  stepMode: boolean // Step (1=单步, 0=连续)
  handisMode: boolean // Handis (link1: 1=手拨指令)
  linkMode: boolean // LINK (link0: 0=正常/手拨, 1=片内ROM)
  com1Connected: boolean // RS-232 serial cable to PC WinPc-Ec16
  clockFreqHz: 1 | 5 | 20 // Continuous clock speed when Step=0
  // 6 groups x 8-bit toggle switches (index 0 = K0, index 5 = K5)
  dataSwitches: number[]
  // Momentary buttons currently held
  intBtnHeld: [boolean, boolean, boolean] // [INTSrce1, INTSrce2, INTSrce3]
  resetPulseActive: boolean
  startPulseActive: boolean
  clkLevel: 0 | 1
  // Free wiring
  wires: WireConnection[]
  // ZIF sockets IC1, IC2, IC3
  zif: Record<ZifSlotId, ZifChipState>
  // Live solved electrical state
  pinValues: Record<string, LogicVal>
  conflicts: NetConflict[]
  shortCircuit: boolean
  oscillationDetected: boolean
  // Observable buses & registers (mirrored for Vue reactivity)
  ab: number
  db: number
  ir: number
  madr: number
  yy: number
  ledH: [number, number, number, number] // H0, H1, H2, H3
  machLeds: number // 8-bit LED7..LED0 (C, Z, SIGN, FC, FZ, T2, T1, T0)
  fpgaSmdLeds: number[] // Visual status for LFEC3E board LEDs
  fpgaPipelineMode: boolean
  // Runtime telemetry
  tickCount: number
  eepromWriteBusyUntilTick: number
  eepromWriteErrors: number
  eepromWriteSuccesses: number
  // Logic analyzer waveform buffer
  waveforms: LogicWaveSample[]
  watchedPins: string[]
  // Micro-cycle trace table (T1-T5 step-by-step inspection)
  microTrace: MicroCycleTraceRow[]
  // Hardware log
  logs: HardwareLogEntry[]
  // Snapshot of CPU state for reactivity
  regs: number[]
  qReg: number
  pc: number
  ar: number
  npc: number
  flags: { c: 0 | 1; z: 0 | 1; v: 0 | 1; s: 0 | 1; inte: 0 | 1; prio: number }
  aluOpSummary: string
  am2910CmdSummary: string
  microComment: string
  machMode: MachMode
  machJedInfo: string
  // Last memory/UART operation summary
  lastBusOp: string
}

const STORAGE_KEY = 'tec_xp_ii_sim_workspace_v1'

export function createInitialTecState(): TecBenchState {
  const pinValues: Record<string, LogicVal> = {}
  for (const p of BOARD_PINS) pinValues[p.id] = 'Z'
  return {
    mainPower: true,
    sw1Mach: true,
    sw2Am2910: true,
    sw3Alu: true,
    sw4Fpga: false,
    stepMode: false,
    handisMode: false,
    linkMode: false,
    com1Connected: true,
    clockFreqHz: 5,
    dataSwitches: [0, 0, 0, 0, 0, 0],
    intBtnHeld: [false, false, false],
    resetPulseActive: false,
    startPulseActive: false,
    clkLevel: 0,
    wires: [],
    zif: {
      IC1: { chipType: null, locked: false, internal: {} },
      IC2: { chipType: null, locked: false, internal: {} },
      IC3: { chipType: null, locked: false, internal: {} },
    },
    pinValues,
    conflicts: [],
    shortCircuit: false,
    oscillationDetected: false,
    ab: 0,
    db: 0,
    ir: 0,
    madr: 0,
    yy: 0,
    ledH: [0, 0, 0, 0],
    machLeds: 0,
    fpgaSmdLeds: new Array(24).fill(0),
    fpgaPipelineMode: false,
    tickCount: 0,
    eepromWriteBusyUntilTick: -1,
    eepromWriteErrors: 0,
    eepromWriteSuccesses: 0,
    waveforms: [],
    watchedPins: ['CLK1', 'MIO', 'REQ', 'KMWE', 'G5', 'G4'],
    microTrace: [],
    logs: [],
    regs: new Array(16).fill(0),
    qReg: 0,
    pc: 0x2000,
    ar: 0,
    npc: 0,
    flags: { c: 0, z: 0, v: 0, s: 0, inte: 0, prio: 0 },
    aluOpSummary: 'IDLE',
    am2910CmdSummary: 'JZ',
    microComment: '就绪',
    machMode: 'microprogram',
    machJedInfo: '出厂固件: a_16_mc_1_new_1006.jed (30条基本指令 + 中断扩展 EI/DI/IRET)',
    lastBusOp: '空闲',
  }
}

export class TecXpSimulator {
  public state: TecBenchState
  public netlist = new NetlistSolver()
  public alu = new Am2901Bank16()
  public am2910 = new Am2910Sequencer()
  public mach = new MachController()
  public usart = new Usart8251()

  // Physical Memory Banks (Manual P.16-17)
  public monitorRom = new Uint16Array(0x2000) // 0000H-1FFFH (2×8K×8 58C65 Monitor)
  public basicRam = new Uint16Array(0x0800) // 2000H-27FFH (2×2K×8 HM6116 SRAM, volatile!)
  public extEeprom = new Uint16Array(0x2000) // 4000H-5FFFH (2×8K×8 HN58C65 EEPROM, non-volatile!)

  // Internal IR register (2×74LS377)
  public irReg = 0
  // Track last CLK1 rising edge for offline Experiment 7 (8251 write on CLK1 pulse)
  private logSeq = 1
  private wireSeq = 1
  private traceSeq = 1

  constructor(state: TecBenchState) {
    this.state = state
    this.initMonitorRomBanner()
    this.alu.regs[4] = 0x27fe // Default SP (R4)
    this.netlist.rebuildTopology(this.state.wires)
    this.evaluateCombinational()
  }

  private initMonitorRomBanner(): void {
    // Populate recognizable Monitor ROM stub at 0000H..003FH (so D 0000 shows realistic Tsinghua monitor header)
    const stub = [
      0x8840, 0x27fe, // 0000: MVRD R4, 27FE (Init SP)
      0x8800, 0x004e, // 0002: MVRD R0, 004E (8251 Mode)
      0x8681,         // 0004: OUT 81
      0x8800, 0x0037, // 0005: MVRD R0, 0037 (8251 Cmd)
      0x8681,         // 0007: OUT 81
      0x8800, 0x003e, // 0008: MVRD R0, '>'
      0x8680,         // 000A: OUT 80
      0x8f00,         // 000B: RET
    ]
    for (let i = 0; i < stub.length; i++) this.monitorRom[i] = stub[i]
    for (let i = stub.length; i < 0x40; i++) this.monitorRom[i] = 0x0700 // MVRR R0, R0 (NOP)
  }

  addLog(level: HardwareLogEntry['level'], source: string, text: string): void {
    const now = new Date()
    const time = now.toTimeString().slice(0, 8)
    this.state.logs.unshift({ id: this.logSeq++, time, level, source, text })
    if (this.state.logs.length > 150) this.state.logs.length = 150
  }

  // ==================== Wiring API ====================

  addSingleWire(fromPin: string, toPin: string, color = '#ef4444', label?: string): SingleWire | null {
    if (fromPin === toPin || !PIN_MAP[fromPin] || !PIN_MAP[toPin]) return null
    const dup = this.state.wires.find(
      (w) =>
        w.kind === 'single' &&
        ((w.fromPin === fromPin && w.toPin === toPin) || (w.fromPin === toPin && w.toPin === fromPin)),
    )
    if (dup) return dup as SingleWire
    const wire: SingleWire = {
      id: `w_${this.wireSeq++}_${Date.now().toString(36)}`,
      kind: 'single',
      fromPin,
      toPin,
      color,
      bend: ((this.wireSeq % 5) - 2) * 14,
      label,
    }
    this.state.wires.push(wire)
    this.rebuildAndEvaluate()
    this.addLog('info', '自由连线', `已连接单线 ${PIN_MAP[fromPin].label} ↔ ${PIN_MAP[toPin].label}`)
    return wire
  }

  addRibbonCable(fromHeader: string, toHeader: string, reversed = false, label?: string): RibbonCable | null {
    const hA = HEADER_MAP[fromHeader]
    const hB = HEADER_MAP[toHeader]
    if (!hA || !hB || fromHeader === toHeader) return null
    const width = Math.min(hA.pinCount, hB.pinCount) as 4 | 8 | 20
    if (hA.pinCount !== hB.pinCount) {
      this.addLog('warn', '排线提示', `${fromHeader}(${hA.pinCount}P) 与 ${toHeader}(${hB.pinCount}P) 针数不同，按前 ${width} 针连接`)
    }
    const dup = this.state.wires.find(
      (w) =>
        w.kind === 'ribbon' &&
        ((w.fromHeader === fromHeader && w.toHeader === toHeader) ||
          (w.fromHeader === toHeader && w.toHeader === fromHeader)),
    )
    if (dup) return dup as RibbonCable
    const cable: RibbonCable = {
      id: `r_${this.wireSeq++}_${Date.now().toString(36)}`,
      kind: 'ribbon',
      fromHeader,
      toHeader,
      width,
      reversed,
      label,
    }
    this.state.wires.push(cable)
    this.rebuildAndEvaluate()
    this.addLog('info', '排线连接', `已插接 ${width} 芯彩虹排线 ${fromHeader} ↔ ${toHeader}`)
    return cable
  }

  removeWire(wireId: string): void {
    const idx = this.state.wires.findIndex((w) => w.id === wireId)
    if (idx === -1) return
    const removed = this.state.wires[idx]
    this.state.wires.splice(idx, 1)
    this.rebuildAndEvaluate()
    if (removed.kind === 'single') {
      this.addLog('info', '拆除连线', `已拔除单线 ${PIN_MAP[removed.fromPin]?.label ?? removed.fromPin} ↔ ${PIN_MAP[removed.toPin]?.label ?? removed.toPin}`)
    } else {
      this.addLog('info', '拆除排线', `已拔除排线 ${removed.fromHeader} ↔ ${removed.toHeader}`)
    }
  }

  clearAllWires(): void {
    this.state.wires = []
    this.rebuildAndEvaluate()
    this.addLog('warn', '清空面板', '已拔除面板上全部跳线与彩虹排线')
  }

  rebuildAndEvaluate(): void {
    this.netlist.rebuildTopology(this.state.wires)
    this.evaluateCombinational()
  }

  // ==================== Power & Switch Controls ====================

  setMainPower(on: boolean): void {
    const wasOn = this.state.mainPower
    this.state.mainPower = on
    if (wasOn && !on) {
      // Authentic Lab 3 behavior: HM6116 SRAM is volatile! Data is lost (randomized) on power off,
      // while HN58C65 EEPROM retains its contents!
      for (let i = 0; i < this.basicRam.length; i++) {
        this.basicRam[i] = ((i * 257 + 0xa55a) ^ (Date.now() & 0xffff)) & 0xffff
      }
      this.alu.reset(true)
      this.irReg = 0
      this.addLog('warn', '电源断开', '总电源已关闭：HM6116 SRAM 易失性内存数据已丢失，HN58C65 EEPROM 数据保持不变')
    } else if (!wasOn && on) {
      this.addLog('ok', '电源接通', '总电源已加电 (+5V / +3.3V 正常)')
    }
    this.evaluateCombinational()
  }

  toggleDataSwitch(groupIdx: number, bit: number): void {
    if (groupIdx < 0 || groupIdx > 5 || bit < 0 || bit > 7) return
    this.state.dataSwitches[groupIdx] ^= 1 << bit
    this.evaluateCombinational()
  }

  setDataSwitchGroup(groupIdx: number, byteVal: number): void {
    if (groupIdx < 0 || groupIdx > 5) return
    this.state.dataSwitches[groupIdx] = byteVal & 0xff
    this.evaluateCombinational()
  }

  setZifChip(slot: ZifSlotId, chipType: string | null): void {
    this.state.zif[slot] = {
      chipType,
      locked: Boolean(chipType),
      internal: {},
    }
    this.evaluateCombinational()
    this.addLog(
      'info',
      `线路区 ${slot}`,
      chipType ? `已插入并锁紧芯片 ${chipType} (${TTL_LIBRARY[chipType]?.name ?? ''})` : `已拔出 ${slot} 芯片`,
    )
  }

  toggleZifLock(slot: ZifSlotId): void {
    this.state.zif[slot].locked = !this.state.zif[slot].locked
    this.evaluateCombinational()
  }

  setMachMode(mode: MachMode): void {
    this.mach.mode = mode
    this.state.machMode = mode
    if (mode === 'microprogram') {
      this.mach.jedInfo = '已烧录: a_16_mc_1_new_1006.jed (微程序控制器)'
    } else if (mode === 'hardwired') {
      this.mach.jedInfo = '已烧录: inst_11_rom.jed (实验8 硬布线控制器)'
    } else {
      this.mach.jedInfo = '已烧录: alu8_16.jed (实验5 单独 MACH 8位运算器)'
    }
    this.state.machJedInfo = this.mach.jedInfo
    this.evaluateCombinational()
  }

  // ==================== Memory Read/Write Helpers ====================

  /** Check if Extended EEPROM (4000H-5FFFH) is properly wired by the user (Lab 3) */
  isExtEepromWired(): {
    abWired: boolean
    dbWired: boolean
    csWired: boolean
    weWired: boolean
    ready: boolean
  } {
    const abWired =
      this.netlist.areHeadersConnected('DP*ABH', 'SP*EABH') &&
      this.netlist.areHeadersConnected('DP*ABL', 'SP*EABL')
    const dbWired =
      this.netlist.areHeadersConnected('DP*DBH', 'SP*EDBH') &&
      this.netlist.areHeadersConnected('DP*DBL', 'SP*EDBL')
    const csWired =
      this.netlist.arePinsConnected('CS_4K', 'EX_CS') || this.netlist.arePinsConnected('CS_6K', 'EX_CS')
    const weWired = this.netlist.arePinsConnected('KMWE', 'EXWE')
    return { abWired, dbWired, csWired, weWired, ready: abWired && dbWired && csWired && weWired }
  }

  /** Check if SEL_signal is wired to DP*IRL for UART decoding (Manual P.12) */
  isSerialDecoderWired(): boolean {
    return this.netlist.areHeadersConnected('SEL_signal', 'DP*IRL')
  }

  /**
   * Read 16-bit word from TEC-XP-II memory map (Manual P.16-17):
   * 0000H-1FFFH: Monitor ROM
   * 2000H-27FFH: Basic RAM (HM6116)
   * 4000H-5FFFH: Extended EEPROM (HN58C65) — ONLY accessible when wired in Lab 3 (or FPGA Harvard mode)!
   */
  readMemWord(addr: number, bypassWiringCheck = false): number {
    const a = addr & 0xffff
    if (a < 0x2000) return this.monitorRom[a]
    if (a >= 0x2000 && a <= 0x27ff) return this.basicRam[a - 0x2000]
    if (a >= 0x4000 && a <= 0x5fff) {
      if (bypassWiringCheck || this.state.sw4Fpga || this.isExtEepromWired().ready) {
        return this.extEeprom[a - 0x4000]
      }
      return 0xffff // Unwired floating bus reads FFFF
    }
    return 0xffff
  }

  /**
   * Write 16-bit word to memory.
   * For HN58C65 EEPROM (4000H-5FFFH), models the authentic ~1ms write-cycle lock from Lab 3 (Manual P.18-19)!
   * When `enforceEepromDelay` is true (during CPU program execution `G`), writing again before ~380 instruction cycles
   * causes the EEPROM write to be ignored (demonstrating why Delay 00FF fails/drops writes vs 02FF succeeds!).
   */
  writeMemWord(
    addr: number,
    val: number,
    opts?: { bypassWiringCheck?: boolean; enforceEepromDelay?: boolean },
  ): { ok: boolean; reason?: string } {
    const a = addr & 0xffff
    const v = val & 0xffff
    if (a < 0x2000) {
      return { ok: false, reason: '0000H–1FFFH 为固化监控 ROM，禁止写入' }
    }
    if (a >= 0x2000 && a <= 0x27ff) {
      this.basicRam[a - 0x2000] = v
      return { ok: true }
    }
    if (a >= 0x4000 && a <= 0x5fff) {
      const wired = this.isExtEepromWired()
      if (!opts?.bypassWiringCheck && !this.state.sw4Fpga && !wired.ready) {
        return {
          ok: false,
          reason: `扩展存储器 EEPROM 未完整连线 (AB:${wired.abWired ? '✓' : '✗'} DB:${wired.dbWired ? '✓' : '✗'} CS:${wired.csWired ? '✓' : '✗'} WE:${wired.weWired ? '✓' : '✗'})`,
        }
      }
      if (opts?.enforceEepromDelay && this.state.tickCount < this.state.eepromWriteBusyUntilTick) {
        // Authentic Lab 3 phenomenon: HN58C65 is still busy completing the previous 1ms internal write cycle!
        this.state.eepromWriteErrors++
        return { ok: false, reason: 'HN58C65 EEPROM 正处于 1ms 内部写周期忙态，本次写入被忽略（请增大延时子程序计数）' }
      }
      this.extEeprom[a - 0x4000] = v
      this.state.eepromWriteSuccesses++
      // Authentic 1ms HN58C65 write-cycle window: ~2400 micro-ticks
      // (so Manual P.19 delay 00FF ≈ 1550 ticks triggers write-busy drops, while 02FF ≈ 4620 ticks succeeds 100%!)
      if (opts?.enforceEepromDelay) {
        this.state.eepromWriteBusyUntilTick = this.state.tickCount + 2400
      }
      return { ok: true }
    }
    return { ok: false, reason: `地址 ${hex4(a)}H 未安装存储芯片` }
  }

  // ==================== Combinational Evaluation (Real-Time 4-Value Netlist) ====================

  private readBitsFromPins(pinVals: Record<string, LogicVal>, pinIds: string[], fallback: 0 | 1 = 0): number {
    let val = 0
    for (let i = 0; i < pinIds.length; i++) {
      const pid = pinIds[i]
      const v = pinVals[pid]
      const pull = PIN_MAP[pid]?.weakPull
      const bit = v === '1' ? 1 : v === '0' ? 0 : pull === '1' ? 1 : pull === '0' ? 0 : fallback
      val = (val << 1) | bit
    }
    return val
  }

  private drivePin(drivers: Record<string, LogicVal>, pid: string, val: LogicVal): void {
    if (val === 'Z') return
    const prev = drivers[pid]
    if (prev === undefined || prev === 'Z') {
      drivers[pid] = val
    } else if (prev !== val) {
      drivers[pid] = 'X'
    }
  }

  private driveHeaderBits(drivers: Record<string, LogicVal>, headerId: string, val: number): void {
    const hdr = HEADER_MAP[headerId]
    if (!hdr) return
    const n = hdr.pinIds.length
    for (let i = 0; i < n; i++) {
      const bit = (val >> (n - 1 - i)) & 1
      this.drivePin(drivers, hdr.pinIds[i], bit ? '1' : '0')
    }
  }

  /**
   * Fixed-point combinational solver (max 8 iterations to converge multi-stage TTL / bus chains
   * and safely detect combinational feedback oscillations).
   */
  evaluateCombinational(): void {
    const s = this.state
    if (!s.mainPower) {
      // Unpowered board: all LEDs off, all pins '0'/'Z'
      const zeroDrivers: Record<string, LogicVal> = {}
      const res = this.netlist.resolve(zeroDrivers, false)
      s.pinValues = res.pinValues
      s.conflicts = res.conflicts
      s.shortCircuit = res.shortCircuit
      s.oscillationDetected = false
      s.ab = 0
      s.db = 0
      s.ir = 0
      s.ledH = [0, 0, 0, 0]
      s.machLeds = 0
      s.fpgaSmdLeds = new Array(24).fill(0)
      return
    }

    let prevPinValues: Record<string, LogicVal> = { ...s.pinValues }
    let finalRes = this.netlist.resolve({}, true)
    let converged = false

    for (let iter = 0; iter < 8; iter++) {
      const drivers: Record<string, LogicVal> = {}

      // 1. Direct data switches K57..K00 (always driven) + 6 × 74LS244 tri-state buffers (DP*P5..DP*P0)
      for (let g = 0; g < 6; g++) {
        const byteVal = s.dataSwitches[g] & 0xff
        for (let b = 0; b < 8; b++) {
          drivers[`K${g}${b}`] = bitToLogic((byteVal >> b) & 1)
        }
        // Check 74LS244 /G enable socket (active-low: '0' enables output, '1'/'Z' is Hi-Z!)
        const gVal = prevPinValues[`G${g}`] ?? 'Z'
        const enabled = gVal === '0'
        for (let b = 0; b < 8; b++) {
          drivers[`P${g}_${b}`] = enabled ? bitToLogic((byteVal >> b) & 1) : 'Z'
        }
      }

      // 2. Clock pins CLK0..CLK3 & Interrupt buttons INT5..INT0
      const clkBit = bitToLogic(s.clkLevel)
      drivers['CLK0'] = clkBit
      drivers['CLK1'] = clkBit
      drivers['CLK2'] = clkBit
      drivers['CLK3'] = clkBit
      // INTSrce3 -> INT5(active-low) / INT4(active-high); INTSrce2 -> INT3/INT2; INTSrce1 -> INT1/INT0
      drivers['INT5'] = s.intBtnHeld[2] ? '0' : '1'
      drivers['INT4'] = s.intBtnHeld[2] ? '1' : '0'
      drivers['INT3'] = s.intBtnHeld[1] ? '0' : '1'
      drivers['INT2'] = s.intBtnHeld[1] ? '1' : '0'
      drivers['INT1'] = s.intBtnHeld[0] ? '0' : '1'
      drivers['INT0'] = s.intBtnHeld[0] ? '1' : '0'

      // 3. Determine active controller: MACH (SW1), AM2910 (SW2), FPGA (SW4)
      const machOn = s.sw1Mach && !s.sw4Fpga
      const am2910On = s.sw2Am2910 && !s.sw4Fpga
      const aluOn = s.sw3Alu && !s.sw4Fpga
      const fpgaOn = s.sw4Fpga

      // Read current IR (in Handis=1, LINK=0 mode, external switches wired to DP*IRH/L can drive IR!)
      let effectiveIr = this.irReg & 0xffff
      if (machOn && s.handisMode && !s.linkMode) {
        const hiDriven = HEADER_MAP['DP*IRH'].pinIds.some((pid) => prevPinValues[pid] === '0' || prevPinValues[pid] === '1')
        const loDriven = HEADER_MAP['DP*IRL'].pinIds.some((pid) => prevPinValues[pid] === '0' || prevPinValues[pid] === '1')
        if (hiDriven || loDriven) {
          const hi = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*IRH'].pinIds)
          const lo = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*IRL'].pinIds)
          effectiveIr = (hi << 8) | lo
          this.irReg = effectiveIr
        }
      } else if (machOn && this.mach.mode !== 'mach_alu8') {
        // Normal mode: 2×74LS377 IR outputs drive DP*IRH and DP*IRL
        this.driveHeaderBits(drivers, 'DP*IRH', (effectiveIr >> 8) & 0xff)
        this.driveHeaderBits(drivers, 'DP*IRL', effectiveIr & 0xff)
      }

      // 4. Evaluate MACH (LC4256V) + AM2910 when powered
      let machComb = null
      if (machOn) {
        if (this.mach.mode === 'mach_alu8') {
          // Lab 5: MACH pins mapped to AB15..12 (ctrl), DB15..8 (D), DB7..0 (Y), AB7..0 (Acc), AB9/AB8 (C/Z)
          const abHigh4 = this.readBitsFromPins(prevPinValues, ['AB15', 'AB14', 'AB13', 'AB12'])
          const dbHigh8 = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*DBH'].pinIds)
          machComb = this.mach.evaluateComb({
            ir: effectiveIr,
            link1: s.handisMode,
            link0: s.linkMode,
            resetHeld: s.resetPulseActive,
            am2910: this.am2910,
            abHigh4In: abHigh4,
            dbHigh8In: dbHigh8,
          })
          // Drive DB7..0 = Y7..0
          this.driveHeaderBits(drivers, 'DP*DBL', machComb.alu8Y ?? 0)
          // Drive AB9=carry, AB8=zero
          drivers['AB9'] = bitToLogic(machComb.alu8Carry ?? 0)
          drivers['AB8'] = bitToLogic(machComb.alu8Zero ?? 0)
          // Drive AB7..0 = Acc7..0 if oe === 1, else 'Z'
          if (machComb.alu8AccOe) {
            this.driveHeaderBits(drivers, 'DP*ABL', machComb.alu8Acc ?? 0)
          }
          s.aluOpSummary = `MACH 8位ALU: F=${binN((abHigh4 >> 2) & 3, 2)} D=${hex2(dbHigh8)}H Y=${hex2(machComb.alu8Y ?? 0)}H Acc=${hex2(machComb.alu8Acc ?? 0)}H`
        } else {
          machComb = this.mach.evaluateComb({
            ir: effectiveIr,
            link1: s.handisMode,
            link0: s.linkMode,
            resetHeld: s.resetPulseActive,
            am2910: this.am2910,
          })
          // Drive AB15..AB0
          if (machComb.abActive) {
            this.driveHeaderBits(drivers, 'DP*ABH', (machComb.ab >> 8) & 0xff)
            this.driveHeaderBits(drivers, 'DP*ABL', machComb.ab & 0xff)
          }
          // Drive DB when MACH outputs (PSHF, CALA, or on-chip ROM)
          if (machComb.dbActive) {
            this.driveHeaderBits(drivers, 'DP*DBH', (machComb.dbOut >> 8) & 0xff)
            this.driveHeaderBits(drivers, 'DP*DBL', machComb.dbOut & 0xff)
          }
          // Drive Decoder signals MIO, REQ, KMWE
          drivers['MIO'] = bitToLogic(machComb.mio)
          drivers['REQ'] = bitToLogic(machComb.req)
          drivers['KMWE'] = bitToLogic(machComb.we)
          // Drive ALU_Control1..3 (21 control signals to AM2901)
          this.driveHeaderBits(drivers, 'ALU_Control1', ((machComb.aAddr & 0xf) << 4) | (machComb.bAddr & 0xf))
          const i9 = ((machComb.i8_6 & 7) << 6) | ((machComb.i5_3 & 7) << 3) | (machComb.i2_0 & 7)
          this.driveHeaderBits(drivers, 'ALU_Control2', (i9 >> 1) & 0xff)
          drivers['ALU_I0'] = bitToLogic(i9 & 1)
          drivers['ALU_OE'] = bitToLogic(machComb.aluoe)
          drivers['ALU_RAM15'] = machComb.ram15Drive
          drivers['ALU_RAM0'] = machComb.ram0Drive
          drivers['ALU_C0'] = bitToLogic(machComb.c0)
          // Drive DP*Control2 (DD7..0) & DP*Control3 (CI3..0, _CC, _MAP, _PL, _CCEN)
          this.driveHeaderBits(drivers, 'DP*Control2', machComb.dd)
          if (am2910On) {
            const out2910 = this.am2910.evaluate({
              ci: machComb.ci,
              cc: machComb.cc,
              ccen: machComb.ccen,
              d: machComb.dd & 0x3f,
            })
            this.driveHeaderBits(drivers, 'DP*Control1', out2910.y & 0xff)
            this.driveHeaderBits(drivers, 'DP*MADR', this.am2910.latchedMadr & 0xff)
            const ctrl3Byte =
              ((machComb.ci & 0xf) << 4) |
              (machComb.cc << 3) |
              (out2910.map << 2) |
              (out2910.pl << 1) |
              machComb.ccen
            this.driveHeaderBits(drivers, 'DP*Control3', ctrl3Byte)
            s.am2910CmdSummary = out2910.cmdName
          }
        }
      } else if (am2910On) {
        // Standalone AM2910 testing via DP*Control2 / DP*Control3
        const dIn = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*Control2'].pinIds)
        const c3 = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*Control3'].pinIds)
        const out2910 = this.am2910.evaluate({
          ci: (c3 >> 4) & 0xf,
          cc: ((c3 >> 3) & 1) as 0 | 1,
          ccen: (c3 & 1) as 0 | 1,
          d: dIn,
        })
        this.driveHeaderBits(drivers, 'DP*Control1', out2910.y & 0xff)
        this.driveHeaderBits(drivers, 'DP*MADR', this.am2910.latchedMadr & 0xff)
        s.am2910CmdSummary = out2910.cmdName
      }

      // 5. Evaluate 74LS139 + 2×74LS138 Memory/IO Decoder (always powered with mainPower!)
      const mioVal = logicToBit(prevPinValues['MIO'], 1)
      const reqVal = logicToBit(prevPinValues['REQ'], 0)
      const weVal = logicToBit(prevPinValues['KMWE'], 1)
      const abNow =
        (this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*ABH'].pinIds) << 8) |
        this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*ABL'].pinIds)

      // 74LS138 #1 decodes AB15..AB13 -> 4K (4000-5FFF, active-low) and 6K (6000-7FFF, active-low)
      const memActive = mioVal === 0 && reqVal === 0
      const bank = (abNow >> 13) & 0x7
      drivers['CS_4K'] = memActive && bank === 2 ? '0' : '1'
      drivers['CS_6K'] = memActive && bank === 3 ? '0' : '1'

      // Memory read drives DB15..DB0 when memActive && weVal === 1!
      if (memActive && weVal === 1) {
        if (bank === 0) {
          // Monitor ROM (0000H-1FFFH)
          const word = this.monitorRom[abNow & 0x1fff]
          this.driveHeaderBits(drivers, 'DP*DBH', (word >> 8) & 0xff)
          this.driveHeaderBits(drivers, 'DP*DBL', word & 0xff)
          s.lastBusOp = `读监控 ROM [${hex4(abNow)}H] = ${hex4(word)}H`
        } else if (bank === 1 && (abNow & 0x1fff) < 0x0800) {
          // Basic SRAM HM6116 (2000H-27FFH)
          const word = this.basicRam[abNow & 0x07ff]
          this.driveHeaderBits(drivers, 'DP*DBH', (word >> 8) & 0xff)
          this.driveHeaderBits(drivers, 'DP*DBL', word & 0xff)
          s.lastBusOp = `读基本 RAM [${hex4(abNow)}H] = ${hex4(word)}H`
        }
      }

      // Extended EEPROM (2×HN58C65) reads whenever EX/CS=0, EX/OE=0, EXWE=1!
      const exCs = logicToBit(prevPinValues['EX_CS'], 1)
      const exOe = logicToBit(prevPinValues['EX_OE'], 0)
      const exWe = logicToBit(prevPinValues['EXWE'], 1)
      if (exCs === 0 && exOe === 0 && exWe === 1) {
        const eab =
          (this.readBitsFromPins(prevPinValues, HEADER_MAP['SP*EABH'].pinIds) << 8) |
          this.readBitsFromPins(prevPinValues, HEADER_MAP['SP*EABL'].pinIds)
        const word = this.extEeprom[eab & 0x1fff]
        this.driveHeaderBits(drivers, 'SP*EDBH', (word >> 8) & 0xff)
        this.driveHeaderBits(drivers, 'SP*EDBL', word & 0xff)
        s.lastBusOp = `读扩展 EEPROM [${hex4(eab)}H] = ${hex4(word)}H`
      }

      // 8251 Serial Port Read (MIO=0, REQ=1, WE=1, port decoded from SEL_signal or IR low byte)
      const ioActive = mioVal === 0 && reqVal === 1
      if (ioActive && weVal === 1) {
        const selByte = this.readBitsFromPins(prevPinValues, HEADER_MAP['SEL_signal'].pinIds)
        const irLoByte = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*IRL'].pinIds)
        // Offline Exp 7 connects switches directly to DP*IRL; Online connects SEL_signal <-> DP*IRL
        const portByte = this.isSerialDecoderWired() || !machOn ? (selByte || irLoByte) : 0
        if ((portByte & 0xf0) === 0x80) {
          const cd = (portByte & 1) as 0 | 1
          const rxVal = this.usart.read(cd, false) // peek during combinational; consume on rising edge
          this.driveHeaderBits(drivers, 'DP*DBL', rxVal)
          this.driveHeaderBits(drivers, 'DP*DBH', 0)
          s.lastBusOp = `读 8251 串口 [${hex2(portByte)}H] = ${hex2(rxVal)}H`
        }
      }

      // 6. Evaluate 4 × AM2901 16-bit ALU (when SW3=ON & FPGA=OFF)
      if (aluOn) {
        const c1 = this.readBitsFromPins(prevPinValues, HEADER_MAP['ALU_Control1'].pinIds)
        const c2 = this.readBitsFromPins(prevPinValues, HEADER_MAP['ALU_Control2'].pinIds)
        const c3 = this.readBitsFromPins(prevPinValues, HEADER_MAP['ALU_Control3'].pinIds)
        const i9 = (c2 << 1) | ((c3 >> 7) & 1)
        const oe = ((c3 >> 6) & 1) as 0 | 1
        const ram15In = ((c3 >> 5) & 1) as 0 | 1
        const ram0In = ((c3 >> 4) & 1) as 0 | 1
        const cn = ((c3 >> 3) & 1) as 0 | 1
        const dIn =
          (this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*DBH'].pinIds) << 8) |
          this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*DBL'].pinIds)

        const comb = this.alu.evaluate({
          aAddr: (c1 >> 4) & 0xf,
          bAddr: c1 & 0xf,
          i8_6: (i9 >> 6) & 7,
          i5_3: (i9 >> 3) & 7,
          i2_0: i9 & 7,
          dIn,
          cn,
          oe,
          ram15In,
          ram0In,
        })
        if (comb.yActive) {
          this.driveHeaderBits(drivers, 'DP*DBH', (comb.y >> 8) & 0xff)
          this.driveHeaderBits(drivers, 'DP*DBL', comb.y & 0xff)
        }
        s.aluOpSummary = `${comb.opName} → F=${hex4(comb.f)}H (${comb.yActive ? 'Y→DB' : 'Y=HiZ'})`
      } else if (!machOn || this.mach.mode !== 'mach_alu8') {
        s.aluOpSummary = fpgaOn ? 'FPGA-CPU 内部 ALU 运行中' : '运算器电源已关闭 (开关3=OFF)'
      }

      // 7. Evaluate FPGA-CPU (LFEC3E) when SW4=ON
      if (fpgaOn) {
        const fin = this.readBitsFromPins(prevPinValues, HEADER_MAP['DP*FIN'].pinIds)
        this.driveHeaderBits(drivers, 'DP*ABH', (this.mach.pc >> 8) & 0xff)
        this.driveHeaderBits(drivers, 'DP*ABL', this.mach.pc & 0xff)
        this.driveHeaderBits(drivers, 'DP*IRH', (this.irReg >> 8) & 0xff)
        this.driveHeaderBits(drivers, 'DP*IRL', this.irReg & 0xff)
        // Drive FPGA onboard SMD LEDs (showing PC, IR, FIN, Pipeline stages)
        for (let i = 0; i < 24; i++) {
          if (i < 8) s.fpgaSmdLeds[i] = (this.irReg >> i) & 1
          else if (i < 16) s.fpgaSmdLeds[i] = (this.alu.regs[0] >> (i - 8)) & 1
          else s.fpgaSmdLeds[i] = (fin >> (i - 16)) & 1
        }
      } else {
        s.fpgaSmdLeds.fill(0)
      }

      // 8. Evaluate ZIF Breadboard Chips (IC1, IC2, IC3)
      for (const slot of ['IC1', 'IC2', 'IC3'] as const) {
        const z = s.zif[slot]
        if (!z.chipType || !z.locked) continue
        const spec = TTL_LIBRARY[z.chipType]
        if (!spec) continue
        const pinIn: Record<number, LogicVal> = {}
        for (let p = 1; p <= spec.pinCount; p++) {
          pinIn[p] = prevPinValues[`${slot}_P${p}`] ?? 'Z'
        }
        const powered = pinIn[spec.vccPin] === '1' && pinIn[spec.gndPin] === '0'
        const pinOut = spec.evaluate(pinIn, z, powered)
        for (const [pStr, val] of Object.entries(pinOut)) {
          const pNum = Number(pStr)
          if (val && val !== 'Z') {
            drivers[`${slot}_P${pNum}`] = val
          }
        }
      }

      // 9. Resolve complete 4-value netlist
      finalRes = this.netlist.resolve(drivers, s.mainPower)
      if (finalRes.shortCircuit) {
        converged = true
        break
      }

      let changed = false
      for (const p of BOARD_PINS) {
        if (finalRes.pinValues[p.id] !== prevPinValues[p.id]) {
          changed = true
          break
        }
      }
      prevPinValues = finalRes.pinValues
      if (!changed) {
        converged = true
        break
      }
    }

    s.pinValues = finalRes.pinValues
    s.conflicts = finalRes.conflicts
    s.shortCircuit = finalRes.shortCircuit
    s.oscillationDetected = !converged

    // Update visible LED indicators from solved pin values
    s.ab =
      (this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*ABH'].pinIds) << 8) |
      this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*ABL'].pinIds)
    s.db =
      (this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*DBH'].pinIds) << 8) |
      this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*DBL'].pinIds)
    s.ir =
      (this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*IRH'].pinIds) << 8) |
      this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*IRL'].pinIds)
    s.madr = this.readBitsFromPins(s.pinValues, HEADER_MAP['DP*MADR'].pinIds)
    s.yy = this.mach.yy

    for (let h = 0; h < 4; h++) {
      s.ledH[h] = this.readBitsFromPins(s.pinValues, HEADER_MAP[`DP*H${h}`].pinIds, 0)
    }

    // AM2910 left 8 LEDs (Appendix 3): C, Z, SIGN, FC, FZ, T2, T1, T0
    const aluC = this.alu.lastComb.carry
    const aluZ = this.alu.lastComb.zero
    const aluS = this.alu.lastComb.sign
    const tBits = this.mach.mode === 'hardwired' ? this.mach.timing & 7 : (this.mach.yy & 7)
    s.machLeds =
      (aluC << 7) |
      (aluZ << 6) |
      (aluS << 5) |
      (this.mach.flagC << 4) |
      (this.mach.flagZ << 3) |
      tBits

    this.syncUiTelemetry()
  }

  private syncUiTelemetry(): void {
    const s = this.state
    s.regs = [...this.alu.regs]
    s.qReg = this.alu.q
    s.pc = this.mach.pc
    s.ar = this.mach.ar
    s.npc = this.mach.npc
    s.flags = {
      c: this.mach.flagC,
      z: this.mach.flagZ,
      v: this.mach.flagV,
      s: this.mach.flagS,
      inte: this.mach.inte,
      prio: this.mach.intPriority,
    }
    s.microComment =
      this.mach.mode === 'microprogram'
        ? `[${hex2(this.mach.yy)}H] ${this.mach.currentMicro.comment}`
        : this.mach.mode === 'hardwired'
          ? `硬布线节拍 T=${binN(this.mach.timing, 3)}`
          : `MACH 8位运算器 Acc=${hex2(this.mach.alu8Acc)}H`
  }

  // ==================== Clock Pulse / RESET / START ====================

  pressReset(startPc = 0x2000): void {
    if (!this.state.mainPower) {
      this.addLog('warn', 'RESET', '请先打开系统总电源')
      return
    }
    this.state.resetPulseActive = true
    this.mach.reset(startPc)
    this.am2910.reset()
    this.irReg = 0
    // In online mode (SW1+SW2+SW3 ON and Handis=0), Monitor ROM initializes SP=R4 and 8251
    const onlineReady = (this.state.sw1Mach && this.state.sw3Alu && !this.state.handisMode) || this.state.sw4Fpga
    if (onlineReady) {
      this.alu.regs[4] = 0x27fe
      this.usart.reset(true)
    } else {
      this.usart.reset(false)
    }
    this.evaluateCombinational()
    this.state.resetPulseActive = false
    this.evaluateCombinational()
    this.clearMicroTrace()
    this.recordWaveform('RESET')
    this.addLog('ok', 'RESET', `系统已复位 (PC=${hex4(this.mach.pc)}H, YY=00H, SP=${hex4(this.alu.regs[4])}H)`)
  }

  /**
   * Execute ONE single clock pulse (START button press or single micro-cycle step).
   * Handles:
   * - Offline ALU (Lab 1)
   * - Offline 8251 Serial (Lab 7)
   * - Standalone MACH 8-bit ALU (Lab 5)
   * - Microprogram / Hardwired CPU single micro-step (Lab 4, 6, 8)
   * - ZIF sequential chips (74LS161, 74LS273, 74LS377) on CLK rising edge!
   */
  prepareProgramRun(startAdr: number): void {
    this.alu.regs[4] = 0x27fd
    this.writeMemWord(0x27fd, 0xffff, { bypassWiringCheck: true })
    this.mach.pc = startAdr & 0xffff
    this.mach.yy = 0x01
    this.mach.currentMicro = this.mach.microcode.get(0x01) ?? this.mach.currentMicro
    this.am2910.uPc = 0x02
    this.mach.intPriority = 0
    this.mach.intPriorityStack = []
    this.mach.inte = 0
    this.state.clkLevel = 0
    this.evaluateCombinational()
  }

  clockStep(opts?: { enforceEepromDelay?: boolean; silent?: boolean; skipPreEval?: boolean }): {
    completedInstruction: boolean
    enteredInterrupt?: number
    haltedByConflict?: boolean
  } {
    const s = this.state
    if (!s.mainPower) {
      if (!opts?.silent) this.addLog('warn', 'START', '总电源未打开')
      return { completedInstruction: false }
    }
    if (s.shortCircuit) {
      if (!opts?.silent) this.addLog('error', '短路保护', '检测到电源短路，请先排除 VCC-GND 短接连线！')
      return { completedInstruction: false, haltedByConflict: true }
    }

    s.tickCount++
    this.usart.tick()

    // Phase A: ensure pre-edge combinational state is fresh unless explicitly pipelined
    if (!opts?.skipPreEval || s.clkLevel !== 0) {
      s.clkLevel = 0
      this.evaluateCombinational()
    }

    // Snapshot pre-edge bus values for latches & writes!
    const prePins = s.pinValues
    const preConflicts = s.conflicts
    const preDb =
      (this.readBitsFromPins(prePins, HEADER_MAP['DP*DBH'].pinIds) << 8) |
      this.readBitsFromPins(prePins, HEADER_MAP['DP*DBL'].pinIds)
    const preAb =
      (this.readBitsFromPins(prePins, HEADER_MAP['DP*ABH'].pinIds) << 8) |
      this.readBitsFromPins(prePins, HEADER_MAP['DP*ABL'].pinIds)
    const preMio = logicToBit(prePins['MIO'], 1)
    const preReq = logicToBit(prePins['REQ'], 0)
    const preWe = logicToBit(prePins['KMWE'], 1)
    const preYy = this.mach.yy & 0x3f
    const preMicro = this.mach.currentMicro

    // Phase B: CLK = 1 (Rising Edge!)
    s.clkLevel = 1

    const machOn = s.sw1Mach && !s.sw4Fpga
    const am2910On = s.sw2Am2910 && !s.sw4Fpga
    const aluOn = s.sw3Alu && !s.sw4Fpga

    // 1. Offline 8251 Write on CLK1 pulse (Lab 7: CLK1 connected to MIO!)
    const clk1ToMio = this.netlist.arePinsConnected('CLK1', 'MIO')
    if (!machOn && !s.sw4Fpga && clk1ToMio && preReq === 1) {
      const irLo = this.readBitsFromPins(prePins, HEADER_MAP['DP*IRL'].pinIds)
      const selLo = this.readBitsFromPins(prePins, HEADER_MAP['SEL_signal'].pinIds)
      const portByte = irLo || selLo
      if ((portByte & 0xf0) === 0x80) {
        const cd = (portByte & 1) as 0 | 1
        if (preWe === 0) {
          const wRes = this.usart.write(cd, preDb & 0xff)
          if (!opts?.silent) this.addLog('ok', '脱机 8251', wRes.event)
        } else {
          const rByte = this.usart.read(cd, true)
          if (!opts?.silent) this.addLog('ok', '脱机 8251', `读串口 [${hex2(portByte)}H] = ${hex2(rByte)}H`)
        }
      }
    }

    // 2. Memory & Serial Writes on rising edge (when MIO=0 and WE=0)
    if (preMio === 0 && preWe === 0) {
      if (preReq === 0) {
        // Memory Write
        const wRes = this.writeMemWord(preAb, preDb, {
          enforceEepromDelay: opts?.enforceEepromDelay,
        })
        if (!wRes.ok && !opts?.silent) {
          this.addLog('warn', '存储器写', `写 [${hex4(preAb)}H] 失败：${wRes.reason}`)
        } else {
          s.lastBusOp = `写内存 [${hex4(preAb)}H] ← ${hex4(preDb)}H`
        }
      } else {
        // Serial Write (8251)
        const portByte = this.isSerialDecoderWired() ? (this.irReg & 0xff) : 0
        if ((portByte & 0xf0) === 0x80) {
          const cd = (portByte & 1) as 0 | 1
          const wRes = this.usart.write(cd, preDb & 0xff)
          s.lastBusOp = wRes.event
        } else if (!opts?.silent && machOn) {
          this.addLog('warn', '串口译码', '未检测到 SEL_signal ↔ DP*IRL 排线连接，串口写操作无效')
        }
      }
    } else if (preMio === 0 && preReq === 1 && preWe === 1 && machOn) {
      // Serial Read (consume RX queue byte if port 80H)
      const portByte = this.isSerialDecoderWired() ? (this.irReg & 0xff) : 0
      if (portByte === 0x80) {
        this.usart.read(0, true)
      }
    }

    // 3. Evaluate pre-edge MACH combinational state
    const abHigh4 = this.readBitsFromPins(prePins, ['AB15', 'AB14', 'AB13', 'AB12'])
    const dbHigh8 = this.readBitsFromPins(prePins, HEADER_MAP['DP*DBH'].pinIds)
    const machComb = machOn
      ? this.mach.evaluateComb({
          ir: this.irReg,
          link1: s.handisMode,
          link0: s.linkMode,
          resetHeld: false,
          am2910: this.am2910,
          abHigh4In: abHigh4,
          dbHigh8In: dbHigh8,
        })
      : null

    // 4. Clock 4×AM2901 ALU (latch registers R[B] / Q)
    let aluRes = this.alu.lastComb
    if (aluOn) {
      const c1 = this.readBitsFromPins(prePins, HEADER_MAP['ALU_Control1'].pinIds)
      const c2 = this.readBitsFromPins(prePins, HEADER_MAP['ALU_Control2'].pinIds)
      const c3 = this.readBitsFromPins(prePins, HEADER_MAP['ALU_Control3'].pinIds)
      const i9 = (c2 << 1) | ((c3 >> 7) & 1)
      const oe = ((c3 >> 6) & 1) as 0 | 1
      const ram15In = ((c3 >> 5) & 1) as 0 | 1
      const ram0In = ((c3 >> 4) & 1) as 0 | 1
      const cn = ((c3 >> 3) & 1) as 0 | 1
      aluRes = this.alu.clockRisingEdge({
        aAddr: (c1 >> 4) & 0xf,
        bAddr: c1 & 0xf,
        i8_6: (i9 >> 6) & 7,
        i5_3: (i9 >> 3) & 7,
        i2_0: i9 & 7,
        dIn: preDb,
        cn,
        oe,
        ram15In,
        ram0In,
      })
    }

    // 5. Clock IR (2×74LS377) if MACH asserts IR_G == 0 (and not manual-override mode)
    if (machComb && machComb.irG === 0 && !(s.handisMode && !s.linkMode)) {
      this.irReg = preDb
    }

    // 6. Clock AM2910 Sequencer
    let nextYy = 0
    if (am2910On) {
      if (machComb && this.mach.mode === 'microprogram') {
        const out2910 = this.am2910.clockRisingEdge({
          ci: machComb.ci,
          cc: machComb.cc,
          ccen: machComb.ccen,
          d: machComb.dd & 0x3f,
        })
        nextYy = out2910.y & 0x3f
      } else {
        const dIn = this.readBitsFromPins(prePins, HEADER_MAP['DP*Control2'].pinIds)
        const c3 = this.readBitsFromPins(prePins, HEADER_MAP['DP*Control3'].pinIds)
        const out2910 = this.am2910.clockRisingEdge({
          ci: (c3 >> 4) & 0xf,
          cc: ((c3 >> 3) & 1) as 0 | 1,
          ccen: (c3 & 1) as 0 | 1,
          d: dIn,
        })
        nextYy = out2910.y & 0x3f
      }
    }

    // 7. Clock MACH Controller (or FPGA-CPU)
    let result: { completedInstruction: boolean; enteredInterrupt?: number } = { completedInstruction: false }
    if (machOn && machComb) {
      result = this.mach.clockRisingEdge({
        ir: this.irReg,
        dbIn: preDb,
        cy: aluRes.carry,
        zero: aluRes.zero,
        overflow: aluRes.overflow,
        sign: aluRes.sign,
        ram15: aluRes.ram15Out,
        ram0: aluRes.ram0Out,
        nextYyFrom2910: nextYy,
        abHigh4In: abHigh4,
        dbHigh8In: dbHigh8,
        comb: machComb,
      })
    } else if (s.sw4Fpga) {
      // FPGA-CPU (Lab 9) executes a full compatible TEC-XP-II instruction cleanly!
      result = this.stepFpgaCpuInstruction(opts?.enforceEepromDelay ?? false)
    }

    // 8. Re-evaluate combinational network at CLK=1 (also clocks ZIF sequential chips on 0->1!)
    const hasZifChips = Boolean(s.zif.IC1.chipType || s.zif.IC2.chipType || s.zif.IC3.chipType)
    if (!opts?.silent || hasZifChips) {
      this.evaluateCombinational()
    }
    if (!opts?.silent) {
      this.recordWaveform(
        machOn && this.mach.mode === 'microprogram'
          ? `µ${hex2(this.mach.yy)}`
          : s.sw4Fpga
            ? `FPGA:${hex4(this.mach.pc)}`
            : `CLK#${s.tickCount}`,
      )
    }

    // Return CLK to 0 so next START click produces a fresh rising edge
    s.clkLevel = 0
    this.evaluateCombinational()

    // Record step-by-step micro-cycle trace row when stepping interactively in microprogram mode
    if (!opts?.silent && machOn && this.mach.mode === 'microprogram' && machComb) {
      const dbPins = [...HEADER_MAP['DP*DBH'].pinIds, ...HEADER_MAP['DP*DBL'].pinIds]
      const hasDbConflict =
        dbPins.some((pid) => prePins[pid] === 'X') ||
        preConflicts.some((c) => c.pinIds.some((pid) => dbPins.includes(pid)))
      const allDbZ = dbPins.every((pid) => prePins[pid] === 'Z')
      const dbText = hasDbConflict ? '⚠️ 冲突(X)' : allDbZ ? '高阻(Z)' : `${hex4(preDb)}H`

      const sigParts: string[] = []
      if (preYy === 0x01) {
        sigParts.push('IR_G=0', `MRW=${preMicro.mio}${preMicro.req}${preMicro.we}`, `oe=${preMicro.aluoe}`)
      } else if (preYy === 0x02) {
        sigParts.push('_MAP=0', `JMAP→${hex2(nextYy)}H`)
      } else {
        sigParts.push(`I=${preMicro.i8_6}${preMicro.i5_3}${preMicro.i2_0}`)
        sigParts.push(`oe=${preMicro.aluoe}`, `c0=${preMicro.c0}`)
        sigParts.push(`MRW=${preMicro.mio}${preMicro.req}${preMicro.we}`)
        if (preMicro.bSel) sigParts.push('B_=1(SP)')
        if (preMicro.arCe) sigParts.push('ar_ce=1')
        if (preMicro.arAb) sigParts.push('ar_AB=1')
        if (preMicro.flg) sigParts.push(`flg=${binN(preMicro.flg, 3)}`)
      }

      const postDrIdx = (this.irReg >> 4) & 0xf
      const afterParts: string[] = []
      if (preYy === 0x01) {
        afterParts.push(`IR=${hex4(this.irReg)}H`, `PC=${hex4(this.mach.pc)}H`)
      } else if (preYy === 0x02) {
        afterParts.push(`映射入口=${hex2(this.mach.yy)}H`)
      } else {
        if (preMicro.i8_6 === 0) afterParts.push(`Q=${hex4(this.alu.q)}H`)
        if (preMicro.arCe) afterParts.push(`AR=${hex4(this.mach.ar)}H`)
        if (preMicro.bSel === 1) afterParts.push(`SP=${hex4(this.alu.regs[4])}H`)
        else if (preMicro.i8_6 >= 2) afterParts.push(`R${postDrIdx}=${hex4(this.alu.regs[postDrIdx])}H`)
        if (preMicro.flg !== 0) afterParts.push(`C=${this.mach.flagC} Z=${this.mach.flagZ}`)
      }
      afterParts.push(`YY→${hex2(this.mach.yy)}H`)
      if (hasDbConflict) afterParts.push('⚠️ DB总线竞争!')

      s.microTrace.push({
        seq: this.traceSeq++,
        yy: preYy,
        hex32: microInstructionToHex32(preMicro),
        opName: preMicro.comment,
        nextDd: nextYy,
        ab: preAb,
        dbText,
        signals: sigParts.join(' '),
        afterSummary: afterParts.join(' · '),
        conflict: hasDbConflict,
      })
      if (s.microTrace.length > 32) {
        s.microTrace.shift()
      }
    }

    if (!opts?.silent && !machOn && aluOn) {
      this.addLog('ok', '脱机运算器', `START 脉冲完成：${s.aluOpSummary}`)
    } else if (!opts?.silent && machOn && this.mach.mode === 'mach_alu8') {
      this.addLog('ok', 'MACH 运算器', `START 脉冲完成：Acc ← ${hex2(this.mach.alu8Acc)}H`)
    }

    return result
  }

  /**
   * Execute one full machine instruction (steps microinstructions until instruction completes).
   * Used by WinPc-Ec16 T/P/G commands!
   */
  stepMachineInstruction(enforceEepromDelay = true): {
    steps: number
    returnedToMonitor: boolean
    enteredInterrupt?: number
    error?: string
  } {
    if (!this.state.mainPower) return { steps: 0, returnedToMonitor: false, error: '总电源未开启' }
    if (this.state.shortCircuit) return { steps: 0, returnedToMonitor: false, error: '检测到电源短路' }

    if (this.state.sw4Fpga) {
      const res = this.clockStep({ enforceEepromDelay, silent: true })
      return {
        steps: 1,
        returnedToMonitor: this.mach.pc === 0xffff || this.mach.pc === 0x000b,
        enteredInterrupt: res.enteredInterrupt,
      }
    }

    // If still at YY=0x00 (post-reset), advance once to YY=0x01 (Fetch)
    let total = 0
    let enteredInt: number | undefined
    for (let guard = 0; guard < 16; guard++) {
      const res = this.clockStep({ enforceEepromDelay, silent: true, skipPreEval: guard > 0 })
      total++
      if (res.enteredInterrupt) enteredInt = res.enteredInterrupt
      if (res.completedInstruction) break
    }
    const returned = this.mach.pc === 0xffff || this.mach.pc === 0x000b
    return { steps: total, returnedToMonitor: returned, enteredInterrupt: enteredInt }
  }

  /**
   * Compatible LFEC3E FPGA-CPU instruction executor (Lab 9: Non-pipelined / 3-stage pipeline VHDL CPU)
   */
  private stepFpgaCpuInstruction(enforceEepromDelay: boolean): { completedInstruction: boolean; enteredInterrupt?: number } {
    const pc = this.mach.pc & 0xffff
    const w0 = this.readMemWord(pc)
    this.irReg = w0
    this.mach.pc = (pc + 1) & 0xffff
    const op = (w0 >> 8) & 0xff
    const dr = (w0 >> 4) & 0xf
    const sr = w0 & 0xf
    const regs = this.alu.regs

    const setCZ = (val: number, carry: 0 | 1) => {
      this.mach.flagC = carry
      this.mach.flagZ = (val & 0xffff) === 0 ? 1 : 0
      this.mach.flagS = ((val >> 15) & 1) as 0 | 1
    }

    switch (op) {
      case 0x00: { const s = regs[dr] + regs[sr]; regs[dr] = s & 0xffff; setCZ(regs[dr], s > 0xffff ? 1 : 0); break }
      case 0x01: { const s = regs[dr] + ((~regs[sr]) & 0xffff) + 1; regs[dr] = s & 0xffff; setCZ(regs[dr], s > 0xffff ? 1 : 0); break }
      case 0x02: regs[dr] = (regs[dr] & regs[sr]) & 0xffff; setCZ(regs[dr], 0); break
      case 0x03: { const s = regs[dr] + ((~regs[sr]) & 0xffff) + 1; setCZ(s & 0xffff, s > 0xffff ? 1 : 0); break }
      case 0x04: regs[dr] = (regs[dr] ^ regs[sr]) & 0xffff; setCZ(regs[dr], 0); break
      case 0x05: setCZ(regs[dr] & regs[sr], 0); break
      case 0x06: regs[dr] = (regs[dr] | regs[sr]) & 0xffff; setCZ(regs[dr], 0); break
      case 0x07: regs[dr] = regs[sr] & 0xffff; break
      case 0x08: { const s = regs[dr] + 0xffff; regs[dr] = s & 0xffff; setCZ(regs[dr], s > 0xffff ? 1 : 0); break }
      case 0x09: { const s = regs[dr] + 1; regs[dr] = s & 0xffff; setCZ(regs[dr], s > 0xffff ? 1 : 0); break }
      case 0x0a: { const c = ((regs[dr] >> 15) & 1) as 0 | 1; regs[dr] = (regs[dr] << 1) & 0xffff; this.mach.flagC = c; break }
      case 0x0b: { const c = (regs[dr] & 1) as 0 | 1; regs[dr] = (regs[dr] >>> 1) & 0xffff; this.mach.flagC = c; break }
      case 0x41: case 0x44: case 0x45: case 0x46: case 0x47: {
        const take =
          op === 0x41 ||
          (op === 0x44 && this.mach.flagC === 1) ||
          (op === 0x45 && this.mach.flagC === 0) ||
          (op === 0x46 && this.mach.flagZ === 1) ||
          (op === 0x47 && this.mach.flagZ === 0)
        if (take) {
          const off = (w0 & 0xff) >= 128 ? (w0 & 0xff) - 256 : (w0 & 0xff)
          this.mach.pc = (this.mach.pc + off) & 0xffff
        }
        break
      }
      case 0x80: this.mach.pc = this.readMemWord(this.mach.pc); break
      case 0x81: regs[dr] = this.readMemWord(regs[sr]); break
      case 0x82: regs[0] = this.usart.read((w0 & 1) as 0 | 1, true); break
      case 0x83: this.writeMemWord(regs[dr], regs[sr], { enforceEepromDelay }); break
      case 0x85: regs[4] = (regs[4] - 1) & 0xffff; this.writeMemWord(regs[4], regs[sr]); break
      case 0x86: this.usart.write((w0 & 1) as 0 | 1, regs[0] & 0xff); break
      case 0x87: regs[dr] = this.readMemWord(regs[4]); regs[4] = (regs[4] + 1) & 0xffff; break
      case 0x88: regs[dr] = this.readMemWord(this.mach.pc); this.mach.pc = (this.mach.pc + 1) & 0xffff; break
      case 0x89: this.mach.pc = this.readMemWord(regs[sr]); break
      case 0x8f: this.mach.pc = this.readMemWord(regs[4]); regs[4] = (regs[4] + 1) & 0xffff; break
      case 0xce: {
        const target = this.readMemWord(this.mach.pc)
        const retAdr = (this.mach.pc + 1) & 0xffff
        regs[4] = (regs[4] - 1) & 0xffff
        this.writeMemWord(regs[4], retAdr)
        this.mach.pc = target
        break
      }
    }
    return { completedInstruction: true }
  }

  // ==================== Interrupt Buttons ====================

  setInterruptButton(level: 1 | 2 | 3, pressed: boolean): void {
    this.state.intBtnHeld[level - 1] = pressed
    if (pressed && this.state.sw1Mach) {
      this.mach.triggerInterruptButton(level)
      this.addLog('info', `中断源 INTSrce${level}`, `按下 ${level} 级中断请求按钮 (INT${level * 2 - 1}=0, INT${level * 2 - 2}=1)`)
    }
    this.evaluateCombinational()
  }

  // ==================== Logic Analyzer ====================

  recordWaveform(label: string): void {
    const signals: Record<string, LogicVal> = {}
    for (const pid of this.state.watchedPins) {
      signals[pid] = this.state.pinValues[pid] ?? 'Z'
    }
    this.state.waveforms.push({
      tick: this.state.tickCount,
      label,
      signals,
      buses: {
        AB: this.state.ab,
        DB: this.state.db,
        IR: this.state.ir,
        YY: this.state.yy,
        MADR: this.state.madr,
      },
    })
    if (this.state.waveforms.length > 48) {
      this.state.waveforms.shift()
    }
  }

  clearWaveforms(): void {
    this.state.waveforms = []
  }

  clearMicroTrace(): void {
    this.state.microTrace = []
    this.traceSeq = 1
  }

  /**
   * Install PPJA DR (opcode 26H -> 30H/31H/32H) or one of the 4 diagnostic fault variants into LC4256V.
   */
  installPpjaVariant(variantId: PpjaFaultVariant['id'] = 'normal'): PpjaFaultVariant {
    const variant = PPJA_FAULT_VARIANTS.find((v) => v.id === variantId) ?? PPJA_FAULT_VARIANTS[0]
    const ppjaPreset = CAPSTONE_PRESETS.find((p) => p.id === 'b0_ppja')!
    this.setMachMode('microprogram')

    const map = this.mach.mapRom.filter((m) => m.opcode !== ppjaPreset.mapEntry.opcode)
    map.push({ ...ppjaPreset.mapEntry })
    this.mach.mapRom = map

    const uList = this.mach.getMicrocodeList().filter((u) => u.addr < 0x30 || u.addr > 0x32)
    uList.push(...variant.microcode.map((u) => ({ ...u })))
    this.mach.loadMicrocodeTable(uList)

    this.mach.jedInfo = `PPJA DR (26H→30H) · ${variant.label}`
    this.state.machJedInfo = this.mach.jedInfo
    this.evaluateCombinational()
    return variant
  }

  /**
   * One-click setup for Manual Section 4A (Mode A: T1-T5 single-micro-cycle verification of PPJA R1).
   * Seeds PC=2005H ([2005H]=2610H), R1=203BH, SP=27FEH, [27FEH]=0006H, [27FFH]=0099H (fault sentinel),
   * or boundary test (R1=FFFFH, [27FEH]=0001H) when `boundaryTest` is true.
   */
  setupPpjaSingleStepScene(opts?: { variantId?: PpjaFaultVariant['id']; boundaryTest?: boolean }): PpjaFaultVariant {
    const needCleanWires =
      !this.state.sw1Mach ||
      this.netlist.arePinsConnected('SYS_VCC', 'MIO') ||
      this.state.conflicts.length > 0 ||
      this.state.shortCircuit
    if (needCleanWires) {
      this.clearAllWires()
    }
    this.state.mainPower = true
    this.state.sw1Mach = true
    this.state.sw2Am2910 = true
    this.state.sw3Alu = true
    this.state.sw4Fpga = false
    this.state.stepMode = true
    this.state.handisMode = false
    this.state.linkMode = false
    this.state.com1Connected = true

    if (!this.netlist.areHeadersConnected('SEL_signal', 'DP*IRL')) {
      this.addRibbonCable('SEL_signal', 'DP*IRL', false, '串口译码')
    }
    if (!this.netlist.areHeadersConnected('DP*MADR', 'DP*H3')) {
      this.addRibbonCable('DP*MADR', 'DP*H3', false, '当前微址→H3')
    }

    const hasPpja = this.mach.mapRom.some((m) => m.opcode === 0x26) && this.mach.microcode.has(0x30)
    const variant = opts?.variantId
      ? this.installPpjaVariant(opts.variantId)
      : hasPpja
        ? PPJA_FAULT_VARIANTS[0]
        : this.installPpjaVariant('normal')

    const boundary = Boolean(opts?.boundaryTest)
    const stackTopVal = boundary ? 0x0001 : 0x0006
    const r1Init = boundary ? 0xffff : 0x203b
    const entryPc = boundary ? 0x2025 : 0x2005

    this.alu.reset(true)
    this.alu.regs[0] = stackTopVal
    this.alu.regs[1] = r1Init
    this.alu.regs[4] = 0x27fe
    this.alu.q = 0

    // Write stack top & sentinel [27FFH]=0099H (so Fault #2 I8..6=011 visibly reads wrong data 0099H!)
    this.writeMemWord(0x27fe, stackTopVal, { bypassWiringCheck: true })
    this.writeMemWord(0x27ff, 0x0099, { bypassWiringCheck: true })
    this.writeMemWord(entryPc, 0x2610, { bypassWiringCheck: true }) // PPJA R1
    this.writeMemWord(entryPc + 1, 0x8f00, { bypassWiringCheck: true }) // RET

    this.irReg = 0
    this.mach.pc = entryPc
    this.mach.ar = 0
    this.mach.npc = 0
    this.mach.flagC = 0
    this.mach.flagZ = 0
    this.mach.flagV = 0
    this.mach.flagS = 0
    this.mach.yy = 0x01
    this.mach.currentMicro = this.mach.microcode.get(0x01) ?? DEFAULT_MICROCODE[1]
    this.am2910.reset()
    this.am2910.uPc = 0x02
    this.state.clkLevel = 0

    this.clearMicroTrace()
    this.clearWaveforms()
    this.evaluateCombinational()

    this.addLog(
      'ok',
      'PPJA 演练就绪',
      `T1 就绪：PC=${hex4(entryPc)}H ([${hex4(entryPc)}H]=2610H PPJA R1), R1=${hex4(r1Init)}H, SP=27FEH ([27FEH]=${hex4(stackTopVal)}H, [27FFH]=0099H)`,
    )
    return variant
  }

  // ==================== Serialization & Persistence ====================

  exportCircuit(name = 'TEC-XP-II 自定义电路'): SerializedCircuit {
    return {
      version: 1,
      name,
      wires: this.state.wires.map((w) => ({ ...w })),
      zifChips: {
        IC1: { chipType: this.state.zif.IC1.chipType, locked: this.state.zif.IC1.locked },
        IC2: { chipType: this.state.zif.IC2.chipType, locked: this.state.zif.IC2.locked },
        IC3: { chipType: this.state.zif.IC3.chipType, locked: this.state.zif.IC3.locked },
      },
      switches: {
        mainPower: this.state.mainPower,
        sw1Mach: this.state.sw1Mach,
        sw2Am2910: this.state.sw2Am2910,
        sw3Alu: this.state.sw3Alu,
        sw4Fpga: this.state.sw4Fpga,
        step: this.state.stepMode,
        handis: this.state.handisMode,
        link: this.state.linkMode,
        dataSwitches: [...this.state.dataSwitches],
      },
      machMode: this.state.machMode,
      customMapRom: this.mach.mapRom.filter((m) => m.isCustom),
      customMicrocode: this.mach.getMicrocodeList().filter((u) => u.addr >= 0x2b),
    }
  }

  importCircuit(data: SerializedCircuit): void {
    this.state.wires = Array.isArray(data.wires) ? data.wires.map((w) => ({ ...w })) : []
    for (const slot of ['IC1', 'IC2', 'IC3'] as const) {
      const src = data.zifChips?.[slot]
      this.state.zif[slot] = { chipType: src?.chipType ?? null, locked: Boolean(src?.locked), internal: {} }
    }
    if (data.switches) {
      this.state.mainPower = data.switches.mainPower ?? true
      this.state.sw1Mach = data.switches.sw1Mach ?? true
      this.state.sw2Am2910 = data.switches.sw2Am2910 ?? true
      this.state.sw3Alu = data.switches.sw3Alu ?? true
      this.state.sw4Fpga = data.switches.sw4Fpga ?? false
      this.state.stepMode = data.switches.step ?? false
      this.state.handisMode = data.switches.handis ?? false
      this.state.linkMode = data.switches.link ?? false
      if (Array.isArray(data.switches.dataSwitches) && data.switches.dataSwitches.length === 6) {
        this.state.dataSwitches = data.switches.dataSwitches.map((v) => v & 0xff)
      }
    }
    if (data.machMode) this.setMachMode(data.machMode)
    if (data.customMapRom?.length) {
      this.mach.mapRom = [...DEFAULT_MAP_ROM.map((m) => ({ ...m })), ...data.customMapRom]
    }
    if (data.customMicrocode?.length) {
      this.mach.loadMicrocodeTable([...DEFAULT_MICROCODE, ...data.customMicrocode])
    }
    this.rebuildAndEvaluate()
    this.addLog('ok', '导入电路', `已加载电路工程 "${data.name}"（${this.state.wires.length} 条连线）`)
  }

  saveToLocalStorage(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.exportCircuit('本地自动存档')))
      return true
    } catch {
      return false
    }
  }

  loadFromLocalStorage(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return false
      const parsed = JSON.parse(raw) as SerializedCircuit
      if (parsed?.version !== 1) return false
      this.importCircuit(parsed)
      return true
    } catch {
      return false
    }
  }

  resetFactory(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
    this.mach.mapRom = DEFAULT_MAP_ROM.map((m) => ({ ...m }))
    this.mach.loadMicrocodeTable(DEFAULT_MICROCODE)
    this.setMachMode('microprogram')
    this.state.wires = []
    this.state.zif = {
      IC1: { chipType: null, locked: false, internal: {} },
      IC2: { chipType: null, locked: false, internal: {} },
      IC3: { chipType: null, locked: false, internal: {} },
    }
    this.state.dataSwitches = [0, 0, 0, 0, 0, 0]
    this.state.mainPower = true
    this.state.sw1Mach = true
    this.state.sw2Am2910 = true
    this.state.sw3Alu = true
    this.state.sw4Fpga = false
    this.state.stepMode = false
    this.state.handisMode = false
    this.state.linkMode = false
    this.state.com1Connected = true
    this.basicRam.fill(0)
    this.extEeprom.fill(0)
    this.alu.reset(true)
    this.alu.regs[4] = 0x27fe
    this.mach.reset(0x2000)
    this.am2910.reset()
    this.usart.reset(true)
    this.clearWaveforms()
    this.clearMicroTrace()
    this.rebuildAndEvaluate()
    this.addLog('ok', '恢复出厂', '已恢复全部面板连线、开关、芯片与微程序固件为出厂状态')
  }
}

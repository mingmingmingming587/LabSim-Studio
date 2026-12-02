export type LogicVal = '0' | '1' | 'Z' | 'X'

export type PinDir = 'input' | 'output' | 'tristate' | 'bidir' | 'power' | 'ground' | 'passive'

export type BoardZoneId =
  | 'micro_ctrl'
  | 'alu'
  | 'controller_ir'
  | 'basic_mem'
  | 'serial_io'
  | 'ext_mem'
  | 'gen_led'
  | 'fpga_cpu'
  | 'int_ctrl'
  | 'switches'
  | 'zif_area'

export interface PinDef {
  id: string
  label: string
  zone: BoardZoneId
  x: number
  y: number
  dir: PinDir
  /** Optional silkscreen description shown on hover */
  desc?: string
  /** If this pin is part of a multi-pin header, its parent header id & bit index */
  headerId?: string
  bitIndex?: number
  /** Whether a single jumper wire can plug directly into this pin socket */
  singleSocket: boolean
  /** Weak pull behavior when net is floating ('Z') */
  weakPull?: '0' | '1'
}

export interface HeaderDef {
  id: string
  label: string
  zone: BoardZoneId
  x: number
  y: number
  width: number
  height: number
  orientation: 'horizontal' | 'vertical'
  pinCount: 4 | 8 | 20
  /** Ordered MSB -> LSB (or pin 1..20 for ZIF headers) matching the real silkscreen */
  pinIds: string[]
  desc: string
  color?: 'red' | 'black'
}

export interface SingleWire {
  id: string
  kind: 'single'
  fromPin: string
  toPin: string
  color: string
  /** Optional curvature offset for neat wire routing */
  bend?: number
  label?: string
}

export interface RibbonCable {
  id: string
  kind: 'ribbon'
  fromHeader: string
  toHeader: string
  width: 4 | 8 | 20
  /** Optional reverse bit ordering if plugged inverted */
  reversed?: boolean
  label?: string
}

export type WireConnection = SingleWire | RibbonCable

export interface NetConflict {
  netId: number
  kind: 'short_circuit' | 'bus_contention'
  pinIds: string[]
  drivers: Array<{ pinId: string; val: LogicVal }>
  message: string
}

export interface MicroInstruction {
  addr: number // 0x00 .. 0x3F (6-bit YY5..YY0)
  nadr: number // 6-bit next microaddress (nadr5..nadr0)
  ci: number // 4-bit AM2910 command (CI3..CI0)
  cc: 0 | 1 // _CC (0 = jump/branch enabled, 1 = disabled)
  aluoe: 0 | 1 // AM2901 /OE (0 = drive DB, 1 = Hi-Z)
  c0: 0 | 1 // Carry-in
  i8_6: number // 3-bit AM2901 dest
  i5_3: number // 3-bit AM2901 ALU op
  i2_0: number // 3-bit AM2901 source
  aSel: 0 | 1 // A_
  bSel: 0 | 1 // B_
  mio: 0 | 1 // M_IO (0 = mem/io active, 1 = idle)
  req: 0 | 1 // REQ (0 = mem, 1 = io)
  we: 0 | 1 // WE (0 = write, 1 = read)
  flg: number // 3-bit flg2..flg0
  arCe: 0 | 1 // ar_ce
  arAb: 0 | 1 // ar_AB
  comment: string
}

export interface MapRomEntry {
  opcode: number // 8-bit IR15..IR8
  mnemonic: string
  entryAddr: number // 6-bit madr5..madr0
  operandCount: 0 | 1 | 2
  format: 'reg2' | 'reg1' | 'rel' | 'imm' | 'abs' | 'io' | 'mem_ind' | 'mem_st' | 'none' | 'custom'
  description: string
  isCustom?: boolean
}

export type MachMode = 'microprogram' | 'hardwired' | 'mach_alu8'

export type ZifSlotId = 'IC1' | 'IC2' | 'IC3'

export interface ZifChipState {
  chipType: string | null
  locked: boolean
  /** Internal stateful storage for sequential/memory chips (e.g. counter, latches, 6116 RAM) */
  internal: Record<string, number | number[]>
  lastClk?: LogicVal
}

export interface LogicWaveSample {
  tick: number
  label: string
  signals: Record<string, LogicVal>
  buses: {
    AB: number
    DB: number
    IR: number
    YY: number
    MADR: number
  }
}

export interface MicroCycleTraceRow {
  seq: number
  yy: number
  hex32: string
  opName: string
  nextDd: number
  ab: number
  dbText: string
  signals: string
  afterSummary: string
  conflict: boolean
}

export interface HardwareLogEntry {
  id: number
  time: string
  level: 'info' | 'ok' | 'warn' | 'error'
  source: string
  text: string
}

export interface SerializedCircuit {
  version: 1
  name: string
  wires: WireConnection[]
  zifChips: Record<ZifSlotId, { chipType: string | null; locked: boolean }>
  switches: {
    mainPower: boolean
    sw1Mach: boolean
    sw2Am2910: boolean
    sw3Alu: boolean
    sw4Fpga: boolean
    step: boolean
    handis: boolean
    link: boolean
    dataSwitches: number[] // 6 bytes K5..K0
  }
  machMode: MachMode
  customMapRom?: MapRomEntry[]
  customMicrocode?: MicroInstruction[]
}

export function logicToBit(v: LogicVal, fallback: 0 | 1 = 0): 0 | 1 {
  if (v === '1') return 1
  if (v === '0') return 0
  return fallback
}

export function bitToLogic(b: number | boolean): LogicVal {
  return b ? '1' : '0'
}

export function hex4(n: number): string {
  return (n & 0xffff).toString(16).toUpperCase().padStart(4, '0')
}

export function hex8(n: number): string {
  return (n >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

export function hex2(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0')
}

export function binN(n: number, bits: number): string {
  return ((n >>> 0) & ((1 << bits) - 1)).toString(2).padStart(bits, '0')
}

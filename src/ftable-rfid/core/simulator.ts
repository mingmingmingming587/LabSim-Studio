/**
 * SeaIOT-FTable-02 自动识别系列完整硬件仿真核心
 * 覆盖：磁吸槽位物理防呆、RS485/RS232 总线切换、波特率匹配、J-Link 虚拟烧录、
 *       以及 125K / 13.56M(14443A+15693) / 900M UHF / 2.4G 有源 / 条码 / 指纹 / 步进电机 全协议状态机
 */

import { MODULES, SLOTS, getExperimentById, type ModuleId } from './catalog.ts'
import { compileFirmwareSource, createDefaultFirmwareConfig, type CompileResult, type FirmwareConfig } from './firmware.ts'
import {
  CMD_TYPE_DOWN_BROADCAST,
  CMD_TYPE_DOWN_DIRECT,
  CMD_TYPE_DOWN_FORWARD,
  CMD_TYPE_UP_DIRECT,
  CMD_TYPE_UP_FORWARD,
  COMM_TYPE_RS232,
  COMM_TYPE_RS485,
  HOST_ADDR,
  addrEquals,
  annotateFrame,
  asciiToBytes,
  buildFrame,
  bytesToAscii,
  bytesToHex,
  bytesToUint16,
  bytesToUint32,
  decodeEm4100ConfigBytes,
  getCommandName,
  parseFrame,
  toHexByte,
  uint16ToBytes,
  uint32ToBytes,
  type FrameSegment,
  type ProtocolFrame,
} from './protocol.ts'

export type BusMode = 'RS485' | 'RS232'

export interface ProtocolLogEntry {
  id: number
  timestamp: string
  direction: 'TX' | 'RX' | 'UPLOAD' | 'ERR'
  hex: string
  cmdName: string
  summary: string
  ok: boolean
  frame?: ProtocolFrame
  segments?: FrameSegment[]
}

export interface EventLogEntry {
  id: number
  time: string
  level: 'info' | 'ok' | 'warn' | 'error'
  text: string
}

export interface ModuleRuntime {
  id: ModuleId
  flashed: boolean
  isCustomFirmware: boolean
  firmwareVersion: string
  firmwareCode: string
  firmwareConfig: FirmwareConfig
  antennaOn: boolean
  lastTxRxAt: number
  lastBeepAt: number
  flashCount: number
}

// ============ 虚拟实物道具数据结构 ============

export interface LfCard {
  id: string
  label: string
  kind: 'EM4100' | 'T5557'
  readOnly: boolean
  /** 是否处于 EM4100 ID 广播模式（EM4100 恒为 true；T5557 经 0x0C 0x11 制卡后变为 true，经 0x0C 0x05/13/15 初始化回读写模式） */
  em4100Mode: boolean
  cardNo: string // 10 位十进制卡号
  initialized: boolean
  encrypted: boolean
  password: [number, number, number, number]
  blocks: number[][] // 8 blocks x 4 bytes
}

export interface HfM1Card {
  id: string
  label: string
  uid: [number, number, number, number]
  atqa: [number, number]
  halted: boolean
  selected: boolean
  authedSector: number | null
  keyA: number[] // 6 bytes
  keyB: number[] // 6 bytes
  blocks: number[][] // 64 blocks (16 sectors x 4) x 16 bytes
  walletInited: boolean
  walletFen: number // 单位：分
}

export interface Hf15693Tag {
  id: string
  label: string
  uid: number[] // 8 bytes
  dsfid: number
  afi: number
  quiet: boolean
  selected: boolean
  blocks: number[][] // 28 blocks x 4 bytes
}

export type UhfRegionCode = 'CN920' | 'CN840' | 'EU' | 'FIX922' | 'CUSTOM'

export interface UhfTag {
  id: string
  label: string
  epc: number[] // 12 bytes
  tid: number[] // 8 bytes (只读)
  user: number[] // 16 bytes
  accessPwd: [number, number, number, number]
  locks: { kill: boolean; access: boolean; epc: boolean; tid: boolean; user: boolean }
  rssi: number
}

export interface BarcodeProp {
  id: string
  label: string
  kind: '1d' | 'qr'
  code: string
  payAmountFen?: number
}

export interface FingerProp {
  id: string
  label: string
  owner: string
  sig: string
}

export type GateActuatorMode = 'stepper' | 'servo' | 'both' | 'magnet'

export interface FTableCrossBoxBridge {
  resolveSlot?: (modId: ModuleId) => string | null
  onQuickSetup?: (expId: string) => boolean
  onResetToFactory?: () => boolean
  onStateSync?: (
    kind: 'install' | 'detach' | 'power' | 'busMode' | 'serialOpen' | 'hostBaud' | 'jlink',
    payload?: Record<string, unknown>,
  ) => void
  onTriggerGate?: (
    open: boolean,
    mode: GateActuatorMode,
    contextLabel?: string,
  ) => CommandExecutionResult | null
  onTriggerExternalAlarm?: (
    turnOn: boolean,
    contextLabel?: string,
  ) => CommandExecutionResult | null
  onSyncExternalDisplay?: (info: { digits?: [number, number]; oledText?: string }) => void
  onDispatchExternalFrame?: (tx: ProtocolFrame) => CommandExecutionResult | null
}

export interface BenchSnapshot {
  power: boolean
  busMode: BusMode
  comPort: string
  hostBaud: number
  serialOpen: boolean
  slots: Record<string, ModuleId | null>
  jlinkAttachedSlot: string | null
  modules: Record<ModuleId, ModuleRuntime>
  // 125K
  lfCards: LfCard[]
  lfPresentCardId: string | null
  lfGateWhitelist: { cardNo: string; owner: string; createdAt: string }[]
  lfGateStatus: 'closed' | 'open' | 'denied'
  // 13.56M
  hfProtocol: '14443A' | '15693'
  hfM1Cards: HfM1Card[]
  hf15693Tags: Hf15693Tag[]
  hfPresentIds: string[]
  hfParkingActive: Record<string, { plate: string; enterAt: number }>
  hfParkingBarrier: 'closed' | 'open'
  hfLastFeeYuan: number | null
  // 900M UHF
  uhfRegion: UhfRegionCode
  uhfFreqBytes: number[]
  uhfPowerDbm: number
  uhfTags: UhfTag[]
  uhfPresentTagIds: string[]
  uhfPollingMode: 'off' | 'single' | 'multi'
  uhfInventoryStats: Record<string, { epcHex: string; count: number; rssi: number }>
  uhfEtcAccounts: Record<string, { plate: string; balanceFen: number; onHighway: boolean; enterAt?: number }>
  uhfEtcGate: 'closed' | 'entry_open' | 'exit_open' | 'insufficient'
  // 2.4G
  rf24gReaderId: [number, number, number, number]
  rf24gReaderChannel: number // 0~60
  rf24gReaderRate: number // 1:250K 2:1M 3:2M
  rf24gReaderPower: number // 1:0dBm 2:-6dBm 3:-12dBm 4:-18dBm
  rf24gTagPowerSource: 'DC' | 'BAT'
  rf24gTagBatterySwitch: boolean
  rf24gTagId: [number, number, number, number]
  rf24gTagChannel: number
  rf24gTagRate: number
  rf24gTagPower: number
  rf24gTagEeprom: Record<number, number>
  rf24gTagLedOn: boolean
  rf24gTagBuzzerOn: boolean
  rf24gDiscoveredTags: { idHex: string; voltageV: number }[]
  // Barcode
  barcodeProps: BarcodeProp[]
  barcodePresentId: string | null
  barcodeFwVersion: string
  barcodeReadMode: 'trigger_once' | 'key_hold' | 'switch_cont' | 'continuous' | 'sense'
  barcodeIntervalCode: 1 | 2 | 3 | 4
  barcodeIntervalMs: number
  barcodeLightMode: 'always_on' | 'off' | 'on_read'
  barcodeFillLight: boolean
  barcodeTypeMode: 'all' | 'default' | 'no_1d' | 'allow_1d'
  barcodeEnable1D: boolean
  barcodeEnable2D: boolean
  barcodeBalanceFen: number
  barcodePayWaiting: boolean
  barcodePendingPayFen: number
  barcodeLastScan: { code: string; kind: '1d' | 'qr'; time: string } | null
  // Fingerprint
  fingerProps: FingerProp[]
  fingerPresentId: string | null
  fpImageCaptured: boolean
  fpCharBuf1: string | null
  fpCharBuf2: string | null
  fpMergedTemplate: string | null
  fpDatabase: Record<number, { owner: string; sig: string }>
  fpLockState: 'locked' | 'unlocked' | 'alarm'
  fpFailStreak: number
  // Stepper Motor & Cross-Box Gate Actuator
  stepperAngleDeg: number
  stepperLastAction: string
  gateActuatorMode: GateActuatorMode
  // Logs & Progress
  protocolLogs: ProtocolLogEntry[]
  eventLogs: EventLogEntry[]
  completedSteps: Record<string, boolean>
  completedChallenges: Record<string, boolean>
}

function nowTimeStr(): string {
  const d = new Date()
  return d.toTimeString().slice(0, 8)
}

function makeFilledBlocks(count: number, size: number, seed = 0): number[][] {
  return Array.from({ length: count }, (_, idx) =>
    Array.from({ length: size }, (_, b) => (idx === 0 && seed ? (seed + b) & 0xff : 0x00)),
  )
}

function createInitialM1Card(id: string, label: string, uid: [number, number, number, number]): HfM1Card {
  const blocks = makeFilledBlocks(64, 16)
  // Block 0: 厂商块（前 4 字节为 UID）
  blocks[0] = [...uid, uid[0] ^ uid[1] ^ uid[2] ^ uid[3], 0x08, 0x04, 0x00, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69]
  // 每个扇区第 3 块为密钥控制块
  for (let s = 0; s < 16; s++) {
    blocks[s * 4 + 3] = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x07, 0x80, 0x69, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
  }
  return {
    id,
    label,
    uid,
    atqa: [0x02, 0x00],
    halted: false,
    selected: false,
    authedSector: null,
    keyA: [0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
    keyB: [0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
    blocks,
    walletInited: false,
    walletFen: 0,
  }
}

function createInitialModuleRuntime(id: ModuleId): ModuleRuntime {
  const cfg = createDefaultFirmwareConfig(id)
  return {
    id,
    flashed: true,
    isCustomFirmware: false,
    firmwareVersion: 'v1.1 (出厂)',
    firmwareCode: MODULES[id].defaultFirmwareCode,
    firmwareConfig: cfg,
    antennaOn: cfg.antennaAutoOn,
    lastTxRxAt: 0,
    lastBeepAt: 0,
    flashCount: 0,
  }
}

export function createInitialBenchState(): BenchSnapshot {
  const slots: Record<string, ModuleId | null> = {}
  for (const s of SLOTS) slots[s.id] = null

  const modules = {} as Record<ModuleId, ModuleRuntime>
  for (const id of Object.keys(MODULES) as ModuleId[]) {
    modules[id] = createInitialModuleRuntime(id)
  }

  // 初始化 2.4G 有源标签 EEPROM (0xFB00 开始预置示例字节)
  const tagEeprom: Record<number, number> = {}
  for (let i = 0; i < 32; i++) tagEeprom[0xfb00 + i] = i === 0 ? 0x43 : i === 1 ? 0x46 : 0x00

  return {
    power: false,
    busMode: 'RS485',
    comPort: 'COM3',
    hostBaud: 57600,
    serialOpen: false,
    slots,
    jlinkAttachedSlot: null,
    modules,

    // 125K
    lfCards: [
      {
        id: 'lf-em1',
        label: 'EM4100 只读卡 #1',
        kind: 'EM4100',
        readOnly: true,
        em4100Mode: true,
        cardNo: '0012345678',
        initialized: true,
        encrypted: false,
        password: [0x01, 0x02, 0x03, 0x04],
        blocks: makeFilledBlocks(8, 4),
      },
      {
        id: 'lf-em2',
        label: 'EM4100 只读卡 #2',
        kind: 'EM4100',
        readOnly: true,
        em4100Mode: true,
        cardNo: '0098765432',
        initialized: true,
        encrypted: false,
        password: [0x01, 0x02, 0x03, 0x04],
        blocks: makeFilledBlocks(8, 4),
      },
      {
        id: 'lf-t5557-1',
        label: 'T5557 可读写卡 #1',
        kind: 'T5557',
        readOnly: false,
        em4100Mode: false,
        cardNo: '',
        initialized: true,
        encrypted: false,
        password: [0x01, 0x02, 0x03, 0x04],
        blocks: [
          [0x00, 0x28, 0x01, 0x17],
          [0x11, 0x22, 0x33, 0x44],
          [0x55, 0x66, 0x77, 0x88],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x01, 0x02, 0x03, 0x04],
        ],
      },
      {
        id: 'lf-t5557-2',
        label: 'T5557 新卡 #2 (空白)',
        kind: 'T5557',
        readOnly: false,
        em4100Mode: false,
        cardNo: '',
        initialized: true,
        encrypted: false,
        password: [0x01, 0x02, 0x03, 0x04],
        blocks: [
          [0x00, 0x28, 0x01, 0x17],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x00, 0x00, 0x00, 0x00],
          [0x01, 0x02, 0x03, 0x04],
        ],
      },
    ],
    lfPresentCardId: null,
    lfGateWhitelist: [{ cardNo: '0012345678', owner: '实验员(示例)', createdAt: '预置' }],
    lfGateStatus: 'closed',

    // 13.56M
    hfProtocol: '14443A',
    hfM1Cards: [
      createInitialM1Card('hf-m1-1', 'M1 14443A 卡 #1', [0x69, 0x78, 0x4c, 0x05]),
      createInitialM1Card('hf-m1-2', 'M1 14443A 卡 #2', [0x4a, 0x21, 0x9b, 0xc8]),
    ],
    hf15693Tags: [
      {
        id: 'hf-icode-1',
        label: 'ICODE 15693 标签 #1',
        uid: [0x1d, 0xc4, 0x34, 0x69, 0x50, 0x01, 0x04, 0xe0],
        dsfid: 0x00,
        afi: 0x00,
        quiet: false,
        selected: false,
        blocks: makeFilledBlocks(28, 4),
      },
      {
        id: 'hf-icode-2',
        label: 'ICODE 15693 标签 #2',
        uid: [0x2a, 0x88, 0x15, 0x41, 0x50, 0x01, 0x04, 0xe0],
        dsfid: 0x11,
        afi: 0x22,
        quiet: false,
        selected: false,
        blocks: makeFilledBlocks(28, 4),
      },
    ],
    hfPresentIds: [],
    hfParkingActive: {},
    hfParkingBarrier: 'closed',
    hfLastFeeYuan: null,

    // 900M UHF
    uhfRegion: 'CN920',
    uhfFreqBytes: [0x00, 0x01, 0x73, 0x01, 0x14, 0x02, 0x00],
    uhfPowerDbm: 20,
    uhfTags: [
      {
        id: 'uhf-tag-1',
        label: 'GEN2 电子标签 #1 (京A·88888)',
        epc: [0x30, 0x00, 0xe2, 0x00, 0x34, 0x12, 0x01, 0x23, 0x45, 0x67, 0x00, 0x11],
        tid: [0xe2, 0x80, 0x11, 0x05, 0x20, 0x00, 0x00, 0x01],
        user: [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        accessPwd: [0x00, 0x00, 0x00, 0x00],
        locks: { kill: false, access: false, epc: false, tid: false, user: false },
        rssi: -42,
      },
      {
        id: 'uhf-tag-2',
        label: 'GEN2 电子标签 #2 (冀R·66688)',
        epc: [0x30, 0x00, 0xe2, 0x00, 0x34, 0x12, 0x01, 0x23, 0x45, 0x67, 0x00, 0x22],
        tid: [0xe2, 0x80, 0x11, 0x05, 0x20, 0x00, 0x00, 0x02],
        user: [0xaa, 0xbb, 0xcc, 0xdd, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        accessPwd: [0x00, 0x00, 0x00, 0x00],
        locks: { kill: false, access: false, epc: false, tid: false, user: false },
        rssi: -48,
      },
      {
        id: 'uhf-tag-3',
        label: 'GEN2 电子标签 #3 (津C·10240)',
        epc: [0x30, 0x00, 0xe2, 0x00, 0x34, 0x12, 0x01, 0x23, 0x45, 0x67, 0x00, 0x33],
        tid: [0xe2, 0x80, 0x11, 0x05, 0x20, 0x00, 0x00, 0x03],
        user: [0x11, 0x11, 0x22, 0x22, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
        accessPwd: [0x00, 0x00, 0x00, 0x00],
        locks: { kill: false, access: false, epc: false, tid: false, user: false },
        rssi: -53,
      },
    ],
    uhfPresentTagIds: [],
    uhfPollingMode: 'off',
    uhfInventoryStats: {},
    uhfEtcAccounts: {
      '30 00 E2 00 34 12 01 23 45 67 00 11': { plate: '京A·88888', balanceFen: 5000, onHighway: false },
    },
    uhfEtcGate: 'closed',

    // 2.4G
    rf24gReaderId: [0x81, 0x12, 0x13, 0x14],
    rf24gReaderChannel: 55, // 0x37 (0~60)
    rf24gReaderRate: 1, // 1=250Kbps
    rf24gReaderPower: 1, // 1=0dBm
    rf24gTagPowerSource: 'DC',
    rf24gTagBatterySwitch: false,
    rf24gTagId: [0x82, 0x22, 0x23, 0x24],
    rf24gTagChannel: 55, // 0x37
    rf24gTagRate: 1, // 1=250Kbps
    rf24gTagPower: 1, // 1=0dBm
    rf24gTagEeprom: tagEeprom,
    rf24gTagLedOn: false,
    rf24gTagBuzzerOn: false,
    rf24gDiscoveredTags: [],

    // Barcode
    barcodeProps: [
      { id: 'bc-qr-ft', label: '二维码：SeaIOT-FTable-02', kind: 'qr', code: 'SeaIOT-FTable-02' },
      { id: 'bc-1d-ean', label: '一维码 EAN-13：6901234567892', kind: '1d', code: '6901234567892' },
      { id: 'bc-1d-goods', label: '商品一维码：WATER-0350', kind: '1d', code: 'WATER-0350' },
      { id: 'bc-pay-100', label: '付款码：ftpay-0100 (¥1.00 / 0x0064)', kind: 'qr', code: 'ftpay-0100', payAmountFen: 100 },
      { id: 'bc-pay-050', label: '付款码：ftpay-0050 (¥0.50 / 0x0032)', kind: 'qr', code: 'ftpay-0050', payAmountFen: 50 },
      { id: 'bc-pay-1000', label: '付款码：ftpay-1000 (¥10.00 / 0x03E8)', kind: 'qr', code: 'ftpay-1000', payAmountFen: 1000 },
    ],
    barcodePresentId: null,
    barcodeFwVersion: 'FW v2.1.37',
    barcodeReadMode: 'sense',
    barcodeIntervalCode: 2,
    barcodeIntervalMs: 500,
    barcodeLightMode: 'always_on',
    barcodeFillLight: true,
    barcodeTypeMode: 'all',
    barcodeEnable1D: true,
    barcodeEnable2D: true,
    barcodeBalanceFen: 12900, // 0x3264 示例约 129.00 元，单位为分
    barcodePayWaiting: false,
    barcodePendingPayFen: 0,
    barcodeLastScan: null,

    // Fingerprint
    fingerProps: [
      { id: 'fp-user1', label: '手指 1（张三 · 右手食指）', owner: '张三', sig: 'FP-SIG-ZHANGSAN-R1' },
      { id: 'fp-user2', label: '手指 2（李四 · 右手拇指）', owner: '李四', sig: 'FP-SIG-LISI-R0' },
      { id: 'fp-stranger', label: '陌生手指（未录入库）', owner: '未知人员', sig: 'FP-SIG-STRANGER-X9' },
    ],
    fingerPresentId: null,
    fpImageCaptured: false,
    fpCharBuf1: null,
    fpCharBuf2: null,
    fpMergedTemplate: null,
    fpDatabase: {
      1: { owner: '张三 (预置)', sig: 'FP-SIG-ZHANGSAN-R1' },
    },
    fpLockState: 'locked',
    fpFailStreak: 0,

    // Stepper & Cross-Box Actuator
    stepperAngleDeg: 0,
    stepperLastAction: '待命 (0°)',
    gateActuatorMode: 'both',

    protocolLogs: [],
    eventLogs: [],
    completedSteps: {},
    completedChallenges: {},
  }
}

export interface CommandExecutionResult {
  ok: boolean
  message: string
  txFrame?: ProtocolFrame
  rxFrame?: ProtocolFrame
  followUpUploads?: { frame: ProtocolFrame; summary: string }[]
  data?: Record<string, unknown>
}

let logSeq = 1

export class FTableSimulator {
  public state: BenchSnapshot
  private activeResponderAddr: [number, number, number, number] | null = null
  private bridge: FTableCrossBoxBridge | null = null

  constructor(initial?: BenchSnapshot, bridge?: FTableCrossBoxBridge) {
    this.state = initial ?? createInitialBenchState()
    if (bridge) this.bridge = bridge
  }

  public setBridge(bridge: FTableCrossBoxBridge | null) {
    this.bridge = bridge
  }

  public addEvent(level: EventLogEntry['level'], text: string) {
    this.state.eventLogs.unshift({ id: logSeq++, time: nowTimeStr(), level, text })
    if (this.state.eventLogs.length > 60) this.state.eventLogs.length = 60
  }

  public recordProtocol(
    direction: ProtocolLogEntry['direction'],
    frame: ProtocolFrame | undefined,
    summary: string,
    ok: boolean,
    rawHex?: string,
  ) {
    const entry: ProtocolLogEntry = {
      id: logSeq++,
      timestamp: nowTimeStr(),
      direction,
      hex: frame ? frame.hex : (rawHex ?? ''),
      cmdName: frame ? getCommandName(frame.cmdCategory, frame.cmdCode) : '通信异常',
      summary,
      ok,
      frame,
      segments: frame ? annotateFrame(frame) : undefined,
    }
    this.state.protocolLogs.unshift(entry)
    if (this.state.protocolLogs.length > 80) this.state.protocolLogs.length = 80
  }

  public markStep(stepKey: string) {
    this.state.completedSteps[stepKey] = true
  }

  public findModuleSlot(moduleId: ModuleId): string | null {
    if (this.bridge?.resolveSlot) {
      const bridged = this.bridge.resolveSlot(moduleId)
      if (bridged !== undefined) return bridged
    }
    for (const [slotId, mod] of Object.entries(this.state.slots)) {
      if (mod === moduleId) return slotId
    }
    return null
  }

  public isModulePowered(moduleId: ModuleId): boolean {
    if (moduleId === 'rf24gTag') {
      if (this.state.rf24gTagPowerSource === 'BAT') return this.state.rf24gTagBatterySwitch
      return this.state.power && this.findModuleSlot('rf24gTag') !== null
    }
    return this.state.power && this.findModuleSlot(moduleId) !== null
  }

  // ============ 1. 硬件装配、电源、模式与串口 ============

  public installModule(moduleId: ModuleId, slotId: string): { ok: boolean; message: string } {
    if (this.state.power) {
      const msg = '安全互锁：带电严禁插拔磁吸模块，请先关闭底座蓝色电源开关！'
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }
    const slot = SLOTS.find((s) => s.id === slotId)
    if (!slot) return { ok: false, message: `未知槽位 ${slotId}` }
    const spec = MODULES[moduleId]
    if (spec.slotSize !== slot.size) {
      const msg =
        spec.slotSize === 'large'
          ? `机械尺寸不符：【${spec.name}】为大槽模块，请吸附至右侧大槽位 SL07T 或 SL08T。`
          : `机械尺寸不符：【${spec.name}】为小槽模块，请吸附至左侧小槽位 SL01T ~ SL06T（右侧 SL07T/SL08T 为大尺寸开发板预留槽，RFID 系列暂未涉及）。`
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }

    // 若该模块已在其他槽位，先移除
    const prevSlot = this.findModuleSlot(moduleId)
    if (prevSlot) {
      if (this.state.jlinkAttachedSlot === prevSlot) this.state.jlinkAttachedSlot = null
      this.state.slots[prevSlot] = null
    }
    if (this.state.slots[slotId] && this.state.jlinkAttachedSlot === slotId) {
      this.state.jlinkAttachedSlot = null
    }
    this.state.slots[slotId] = moduleId
    this.markStep('mount')
    const msg = `已将【${spec.name}】磁吸装配至 ${slotId}（弹簧顶针已接触）。`
    this.addEvent('ok', msg)
    this.bridge?.onStateSync?.('install', { moduleId, slotId })
    return { ok: true, message: msg }
  }

  public detachSlot(slotId: string): { ok: boolean; message: string } {
    if (this.state.power) {
      const msg = '安全互锁：请先关闭底座电源再拆卸模块。'
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }
    const mod = this.state.slots[slotId]
    if (!mod) {
      if (this.bridge?.onStateSync) {
        this.bridge.onStateSync('detach', { slotId })
        return { ok: true, message: `已清理 ${slotId}` }
      }
      return { ok: false, message: '槽位为空' }
    }
    if (this.state.jlinkAttachedSlot === slotId) this.state.jlinkAttachedSlot = null
    this.state.slots[slotId] = null
    const msg = `已从 ${slotId} 拆下【${MODULES[mod].name}】。`
    this.addEvent('info', msg)
    this.bridge?.onStateSync?.('detach', { slotId })
    return { ok: true, message: msg }
  }

  public setPower(on: boolean) {
    this.state.power = on
    if (on) {
      this.markStep('power')
      // 根据已烧录固件配置初始化各已装模块上电默认状态
      for (const modId of Object.values(this.state.slots)) {
        if (!modId) continue
        const rt = this.state.modules[modId]
        if (!rt.flashed) continue
        rt.antennaOn = rt.firmwareConfig.antennaAutoOn
        if (modId === 'hf1356m') {
          this.state.hfProtocol = rt.firmwareConfig.extras.DEFAULT_HF_PROTOCOL === 1 ? '15693' : '14443A'
        } else if (modId === 'uhf900m') {
          this.state.uhfPowerDbm = rt.firmwareConfig.extras.UHF_DEFAULT_POWER_DBM ?? 20
        } else if (modId === 'rf24gReader') {
          this.state.rf24gReaderChannel = rt.firmwareConfig.extras.RF24G_DEFAULT_CHANNEL ?? 55
          this.state.rf24gReaderRate = rt.firmwareConfig.extras.RF24G_AIR_RATE ?? 1
          this.state.rf24gReaderPower = rt.firmwareConfig.extras.RF24G_TX_POWER ?? 1
        } else if (modId === 'rf24gTag') {
          this.state.rf24gTagChannel = rt.firmwareConfig.extras.RF24G_DEFAULT_CHANNEL ?? 55
          this.state.rf24gTagRate = rt.firmwareConfig.extras.RF24G_AIR_RATE ?? 1
          this.state.rf24gTagPower = rt.firmwareConfig.extras.RF24G_TX_POWER ?? 1
          this.state.rf24gTagId = [...rt.firmwareConfig.rs485Addr]
        } else if (modId === 'barcode') {
          const lightDef = rt.firmwareConfig.extras.FILL_LIGHT_DEFAULT ?? 1
          this.state.barcodeLightMode = lightDef === 2 ? 'off' : lightDef === 3 ? 'on_read' : 'always_on'
          this.state.barcodeFillLight = this.state.barcodeLightMode === 'always_on'
        }
      }
      this.addEvent('ok', 'F-Table 底座已上电（DC-12V / 5V / 3.3V 电源轨就绪，蓝色指示灯亮）。')
    } else {
      for (const rt of Object.values(this.state.modules)) rt.antennaOn = false
      this.state.uhfPollingMode = 'off'
      this.state.rf24gTagLedOn = false
      this.state.rf24gTagBuzzerOn = false
      this.addEvent('info', 'F-Table 底座已断电，现在可以安全插拔磁吸模块。')
    }
    this.bridge?.onStateSync?.('power', { on })
  }

  public setBusMode(mode: BusMode) {
    this.state.busMode = mode
    this.addEvent(
      'info',
      mode === 'RS485'
        ? '模式旋钮切至【自动模式 / AUTO】：RS485 总线通信（协议通信类型 0x1F）。'
        : '模式旋钮切至【手动模式 / MANUAL】：RS232 点对点通信（协议通信类型 0x1E）。',
    )
    this.bridge?.onStateSync?.('busMode', { mode })
  }

  public setSerialOpen(open: boolean) {
    this.state.serialOpen = open
    if (open) {
      this.markStep('serial')
      this.addEvent('ok', `虚拟串口 ${this.state.comPort} 已打开（${this.state.hostBaud} bps, 8N1）。`)
    } else {
      this.state.uhfPollingMode = 'off'
      this.addEvent('info', `虚拟串口 ${this.state.comPort} 已关闭。`)
    }
    this.bridge?.onStateSync?.('serialOpen', { open })
  }

  public setHostBaud(baud: number) {
    this.state.hostBaud = baud
    this.addEvent('info', `上位机虚拟串口波特率已设为 ${baud} bps。`)
    this.bridge?.onStateSync?.('hostBaud', { baud })
  }

  /** 一键装配指定实验所需硬件（用于快速体验/教学演示） */
  public quickSetupExperiment(expId: string) {
    if (this.bridge?.onQuickSetup?.(expId)) {
      return
    }
    const exp = getExperimentById(expId)
    this.setPower(false)
    for (const s of SLOTS) this.state.slots[s.id] = null
    this.state.jlinkAttachedSlot = null

    for (const [slotId, modId] of Object.entries(exp.setupSlots)) {
      this.state.slots[slotId] = modId
      // 若模块被擦除过，自动恢复固件
      if (!this.state.modules[modId].flashed) {
        this.state.modules[modId].flashed = true
      }
    }
    this.state.busMode = 'RS485'
    this.setPower(true)
    this.state.hostBaud = this.state.modules[exp.requiredModules[0]].firmwareConfig.baudRate
    this.setSerialOpen(true)

    // 预置道具
    if (exp.recommendedProp) {
      if (exp.recommendedProp.startsWith('lf-')) this.state.lfPresentCardId = exp.recommendedProp
      else if (exp.recommendedProp.startsWith('hf-')) {
        this.state.hfPresentIds = [exp.recommendedProp]
        this.state.hfProtocol = exp.recommendedProp.startsWith('hf-icode') ? '15693' : '14443A'
      } else if (exp.recommendedProp.startsWith('uhf-')) this.state.uhfPresentTagIds = [exp.recommendedProp]
      else if (exp.recommendedProp.startsWith('bc-')) this.state.barcodePresentId = exp.recommendedProp
      else if (exp.recommendedProp.startsWith('fp-')) this.state.fingerPresentId = exp.recommendedProp
      this.markStep('prop')
    }
    this.markStep('mount')
    this.markStep('power')
    this.markStep('serial')
    this.addEvent('ok', `已一键完成实验 ${exp.code}《${exp.title}》的硬件装配、上电与串口连接。`)
  }

  /** 一键恢复出厂设置：还原全部模块固件、槽位、卡片存储、钱包、白名单与总线配置 */
  public resetToFactory() {
    if (this.bridge?.onResetToFactory?.()) {
      return
    }
    const fresh = createInitialBenchState()
    Object.assign(this.state, fresh)
    this.addEvent('ok', '已恢复出厂默认设置：所有模块固件、槽位、卡片数据与串口参数均已还原。')
  }

  // ============ 2. 方案二：J-Link 连接、源码编译、烧录与擦除 ============

  public attachJLink(slotId: string | null): { ok: boolean; message: string } {
    if (slotId === null) {
      this.state.jlinkAttachedSlot = null
      this.addEvent('info', '已断开 J-Link ARM 仿真器 20P 排线。')
      this.bridge?.onStateSync?.('jlink', { slotId: null })
      return { ok: true, message: '已断开 J-Link 排线' }
    }
    const mod = this.state.slots[slotId]
    if (!mod && !this.bridge?.onStateSync) {
      return { ok: false, message: `槽位 ${slotId} 未安装模块，无法连接 J-Link 排线。` }
    }
    this.state.jlinkAttachedSlot = slotId
    const msg = mod
      ? `J-Link 20P 灰色排线已连接至 ${slotId}【${MODULES[mod].name}】调试口 U14。`
      : `调试排线已连接至 ${slotId}。`
    this.addEvent('ok', msg)
    this.bridge?.onStateSync?.('jlink', { slotId })
    return { ok: true, message: msg }
  }

  public compileModuleCode(moduleId: ModuleId, code: string): CompileResult {
    this.state.modules[moduleId].firmwareCode = code
    return compileFirmwareSource(moduleId, code)
  }

  public flashModuleFirmware(moduleId: ModuleId, code?: string): { ok: boolean; message: string; compile: CompileResult } {
    const slotId = this.findModuleSlot(moduleId)
    if (!slotId) {
      const msg = `烧录失败：请先将【${MODULES[moduleId].name}】吸附到 F-Table 槽位中。`
      this.addEvent('error', msg)
      return { ok: false, message: msg, compile: { ok: false, logs: [msg], errors: [msg], hexName: '', codeSizeBytes: 0 } }
    }
    if (this.state.jlinkAttachedSlot !== slotId) {
      const msg = `烧录失败：未检测到 J-Link 连接！请先将虚拟 J-Link 20P 排线接到 ${slotId}。`
      this.addEvent('error', msg)
      return { ok: false, message: msg, compile: { ok: false, logs: [msg], errors: [msg], hexName: '', codeSizeBytes: 0 } }
    }
    if (!this.state.power) {
      const msg = `烧录失败：目标芯片未供电，请先按下底座电源开关给 ${slotId} 供电（J-Link VTref 需 3.3V）。`
      this.addEvent('error', msg)
      return { ok: false, message: msg, compile: { ok: false, logs: [msg], errors: [msg], hexName: '', codeSizeBytes: 0 } }
    }

    const src = code ?? this.state.modules[moduleId].firmwareCode
    const compile = this.compileModuleCode(moduleId, src)
    if (!compile.ok || !compile.config) {
      const msg = `编译未通过（${compile.errors.length} 个错误），已中止烧录。`
      this.addEvent('error', msg)
      return { ok: false, message: msg, compile }
    }

    const rt = this.state.modules[moduleId]
    rt.flashed = true
    rt.firmwareConfig = compile.config
    rt.isCustomFirmware = src.trim() !== MODULES[moduleId].defaultFirmwareCode.trim()
    rt.flashCount += 1
    rt.firmwareVersion = rt.isCustomFirmware ? `Custom #${rt.flashCount}` : `v1.1 (出厂)`
    rt.antennaOn = compile.config.antennaAutoOn
    rt.lastTxRxAt = Date.now()
    if (compile.config.beepOnSuccess) rt.lastBeepAt = Date.now()

    // 同步烧录后的默认运行参数到模块运行态
    if (moduleId === 'hf1356m') {
      this.state.hfProtocol = compile.config.extras.DEFAULT_HF_PROTOCOL === 1 ? '15693' : '14443A'
    } else if (moduleId === 'uhf900m') {
      this.state.uhfPowerDbm = compile.config.extras.UHF_DEFAULT_POWER_DBM ?? 20
    } else if (moduleId === 'rf24gReader') {
      this.state.rf24gReaderChannel = compile.config.extras.RF24G_DEFAULT_CHANNEL ?? 55
      this.state.rf24gReaderRate = compile.config.extras.RF24G_AIR_RATE ?? 1
      this.state.rf24gReaderPower = compile.config.extras.RF24G_TX_POWER ?? 1
    } else if (moduleId === 'rf24gTag') {
      this.state.rf24gTagChannel = compile.config.extras.RF24G_DEFAULT_CHANNEL ?? 55
      this.state.rf24gTagRate = compile.config.extras.RF24G_AIR_RATE ?? 1
      this.state.rf24gTagPower = compile.config.extras.RF24G_TX_POWER ?? 1
      this.state.rf24gTagId = [...compile.config.rs485Addr]
    } else if (moduleId === 'barcode') {
      const lightDef = compile.config.extras.FILL_LIGHT_DEFAULT ?? 1
      this.state.barcodeLightMode = lightDef === 2 ? 'off' : lightDef === 3 ? 'on_read' : 'always_on'
      this.state.barcodeFillLight = this.state.barcodeLightMode === 'always_on'
    }

    const addrStr = bytesToHex(compile.config.rs485Addr)
    const msg = `J-Link 烧录成功！【${MODULES[moduleId].name}】已写入 ${compile.hexName}（地址 ${addrStr}，波特率 ${compile.config.baudRate} bps）并复位运行。`
    this.addEvent('ok', msg)
    return { ok: true, message: msg, compile }
  }

  public eraseModuleFlash(moduleId: ModuleId): { ok: boolean; message: string } {
    const slotId = this.findModuleSlot(moduleId)
    if (!slotId || this.state.jlinkAttachedSlot !== slotId || !this.state.power) {
      const msg = '擦除 Flash 需先将模块装入底座、连接 J-Link 排线并上电。'
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }
    const rt = this.state.modules[moduleId]
    rt.flashed = false
    rt.antennaOn = false
    rt.firmwareVersion = '空片 (已擦除)'
    const msg = `已通过 J-Link 擦除【${MODULES[moduleId].name}】芯片 Flash（现为白片，需重新编译烧录后方可通信）。`
    this.addEvent('warn', msg)
    return { ok: true, message: msg }
  }

  // ============ 3. 核心虚拟总线协议分发（真帧 + CRC8 + 模式/波特率校验） ============

  /** 上位机构造标准下行帧并发送至虚拟总线 */
  public sendCommand(
    targetModule: ModuleId,
    cmdCategory: number,
    cmdCode: number,
    payload: number[] = [0x00],
    options?: { forward?: boolean; broadcast?: boolean; overrideTargetAddr?: [number, number, number, number] },
  ): CommandExecutionResult {
    const targetAddr =
      options?.overrideTargetAddr ??
      (options?.broadcast ? [0xff, 0xff, 0xff, 0xff] : this.state.modules[targetModule].firmwareConfig.rs485Addr)
    const commType = this.state.busMode === 'RS485' ? COMM_TYPE_RS485 : COMM_TYPE_RS232
    const cmdType = options?.broadcast
      ? CMD_TYPE_DOWN_BROADCAST
      : options?.forward
        ? CMD_TYPE_DOWN_FORWARD
        : CMD_TYPE_DOWN_DIRECT
    const txFrame = buildFrame({
      commType,
      cmdType,
      localId: HOST_ADDR,
      targetId: targetAddr,
      cmdCategory,
      cmdCode,
      payload,
    })
    return this.dispatchRawFrame(txFrame)
  }

  /** 手动发送任意十六进制原始帧（用于协议分析仪自由调试） */
  public sendRawHex(hexString: string): CommandExecutionResult {
    const parsed = parseFrame(hexString)
    if (!parsed.ok) {
      this.recordProtocol('ERR', undefined, `发送帧解析失败：${parsed.error}`, false, hexString.trim().toUpperCase())
      this.addEvent('error', `协议帧格式错误：${parsed.error}`)
      return { ok: false, message: parsed.error }
    }
    return this.dispatchRawFrame(parsed.frame)
  }

  public dispatchRawFrame(tx: ProtocolFrame): CommandExecutionResult {
    if (!this.state.serialOpen) {
      const msg = `虚拟串口 ${this.state.comPort} 未打开，无法发送协议帧！`
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }

    this.recordProtocol('TX', tx, `上位机下发 → ${getCommandName(tx.cmdCategory, tx.cmdCode)}`, true)

    if (!this.state.power) {
      const msg = '超时无响应：F-Table 实验台未上电（请按下底座蓝色电源按钮）。'
      this.recordProtocol('ERR', undefined, msg, false)
      this.addEvent('warn', msg)
      return { ok: false, message: msg, txFrame: tx }
    }

    // 检查底座模式旋钮（RS485=0x1F vs RS232=0x1E）
    const expectedComm = this.state.busMode === 'RS485' ? COMM_TYPE_RS485 : COMM_TYPE_RS232
    if (tx.commType !== expectedComm) {
      const msg = `通信类型不匹配：帧头声明 ${tx.commType === COMM_TYPE_RS485 ? 'RS485(0x1F)' : 'RS232(0x1E)'}，但底座模式旋钮处于 ${this.state.busMode}！`
      this.recordProtocol('ERR', undefined, msg, false)
      this.addEvent('warn', msg)
      return { ok: false, message: msg, txFrame: tx }
    }

    // 在当前已安装的模块中查找目标 RS485 地址（使用已烧录的固件地址，并支持 (cmdType & 0x02) === 0 广播寻址）
    const isBroadcast = (tx.cmdType & 0x02) === 0
    if (!isBroadcast && this.bridge?.onDispatchExternalFrame && tx.targetId[2] === 0x02) {
      const extRes = this.bridge.onDispatchExternalFrame(tx)
      if (extRes) return extRes
    }

    const installedWired = Object.values(this.state.slots).filter(
      (modId): modId is ModuleId => Boolean(modId) && modId !== 'rf24gTag',
    )
    let matchedId: ModuleId | null = null
    for (const modId of installedWired) {
      const rt = this.state.modules[modId]
      if (addrEquals(rt.firmwareConfig.rs485Addr, tx.targetId)) {
        matchedId = modId
        break
      }
    }
    if (!matchedId && isBroadcast && installedWired.length > 0) {
      matchedId =
        installedWired.find(
          (id) =>
            id !== 'stepperMotor' &&
            this.state.modules[id].flashed &&
            this.state.modules[id].firmwareConfig.baudRate === this.state.hostBaud,
        ) ??
        installedWired.find(
          (id) =>
            this.state.modules[id].flashed &&
            this.state.modules[id].firmwareConfig.baudRate === this.state.hostBaud,
        ) ??
        installedWired[0]
    }

    if (!matchedId && !isBroadcast && this.bridge?.onDispatchExternalFrame) {
      const extRes = this.bridge.onDispatchExternalFrame(tx)
      if (extRes) return extRes
    }

    if (!matchedId) {
      const msg = isBroadcast
        ? '广播无应答：底座槽位中尚未安装任何有线通信模块。'
        : `总线无应答：未在底座槽位中找到地址为 ${bytesToHex(tx.targetId)} 的模块（请检查是否已安装或烧录了自定义地址）。`
      this.recordProtocol('ERR', undefined, msg, false)
      this.addEvent('warn', msg)
      return { ok: false, message: msg, txFrame: tx }
    }

    const rt = this.state.modules[matchedId]
    if (!rt.flashed) {
      const msg = `目标模块【${MODULES[matchedId].name}】Flash 为空片，无法响应协议！请用 J-Link 烧录固件。`
      this.recordProtocol('ERR', undefined, msg, false)
      this.addEvent('error', msg)
      return { ok: false, message: msg, txFrame: tx }
    }

    if (this.state.hostBaud !== rt.firmwareConfig.baudRate) {
      const msg = `波特率不匹配（帧乱码）：上位机为 ${this.state.hostBaud} bps，但【${MODULES[matchedId].name}】固件波特率为 ${rt.firmwareConfig.baudRate} bps！`
      this.recordProtocol('ERR', undefined, msg, false)
      this.addEvent('error', msg)
      return { ok: false, message: msg, txFrame: tx }
    }

    rt.lastTxRxAt = Date.now()
    this.activeResponderAddr = [...rt.firmwareConfig.rs485Addr]
    let reply: CommandExecutionResult
    try {
      reply = this.routeToModule(matchedId, tx)
    } finally {
      this.activeResponderAddr = null
    }
    if (!reply.ok && !reply.rxFrame) {
      this.recordProtocol('ERR', undefined, reply.message, false)
      this.addEvent('warn', reply.message)
      return { ok: false, message: reply.message, txFrame: tx }
    }

    if (reply.rxFrame) {
      this.recordProtocol('RX', reply.rxFrame, reply.message, reply.ok)
      if (reply.ok && rt.firmwareConfig.beepOnSuccess) {
        rt.lastBeepAt = Date.now()
      }
    }
    if (reply.followUpUploads?.length) {
      for (const up of reply.followUpUploads) {
        this.recordProtocol('UPLOAD', up.frame, up.summary, true)
      }
    }
    this.addEvent(reply.ok ? 'ok' : 'warn', reply.message)
    return { ...reply, txFrame: tx }
  }

  private makeReply(tx: ProtocolFrame, respCode: number, payload: number[], respCategory = tx.cmdCategory): ProtocolFrame {
    const isForward = tx.cmdType === CMD_TYPE_DOWN_FORWARD
    return buildFrame({
      commType: tx.commType,
      cmdType: isForward ? CMD_TYPE_UP_FORWARD : CMD_TYPE_UP_DIRECT,
      random: tx.random,
      localId: this.activeResponderAddr ?? tx.targetId,
      targetId: HOST_ADDR,
      cmdCategory: respCategory,
      cmdCode: respCode,
      payload,
    })
  }

  private routeToModule(modId: ModuleId, tx: ProtocolFrame): CommandExecutionResult {
    // 公共指令：串口通信测试 0x0C 0x17
    if (tx.cmdCategory === 0x0c && tx.cmdCode === 0x17) {
      this.markStep('cmd_test')
      const rxFrame = this.makeReply(tx, 0x18, [0x01])
      return { ok: true, message: `${MODULES[modId].shortName} 串口握手测试成功 (ACK=0x01)`, rxFrame }
    }
    // 公共指令：蜂鸣器直接控制 0x06 0x2D（非 2.4G 转发）
    if (tx.cmdCategory === 0x06 && tx.cmdCode === 0x2d && modId !== 'rf24gReader') {
      this.state.modules[modId].lastBeepAt = Date.now()
      const rxFrame = this.makeReply(tx, 0x2e, [0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0])
      return { ok: true, message: `${MODULES[modId].shortName} 蜂鸣器报警提示已触发`, rxFrame }
    }

    switch (modId) {
      case 'lf125k':
        return this.handleLf125k(tx)
      case 'hf1356m':
        return this.handleHf1356m(tx)
      case 'uhf900m':
        return this.handleUhf900m(tx)
      case 'rf24gReader':
        return this.handleRf24gReader(tx)
      case 'barcode':
        return this.handleBarcode(tx)
      case 'fingerprint':
        return this.handleFingerprint(tx)
      case 'stepperMotor':
        return this.handleStepperMotor(tx)
      default:
        return { ok: false, message: '不支持的模块目标' }
    }
  }

  // ============ 4.1 125K 低频识别模块状态机 ============

  private getPresentLfCard(): LfCard | null {
    return this.state.lfCards.find((c) => c.id === this.state.lfPresentCardId) ?? null
  }

  private handleLf125k(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.lf125k
    const { cmdCategory, cmdCode, payload } = tx
    if (cmdCategory !== 0x0c) return { ok: false, message: `125K 模块不支持指令类 0x${toHexByte(cmdCategory)}` }

    // 射频开关 0x0C 0x19
    if (cmdCode === 0x19) {
      rt.antennaOn = payload[0] === 0x01
      this.markStep('cmd_ant')
      const rxFrame = this.makeReply(tx, 0x1a, [0x01])
      return { ok: true, message: rt.antennaOn ? '125K 铜线圈射频天线已打开' : '125K 铜线圈射频天线已关闭', rxFrame }
    }

    if (!rt.antennaOn) {
      const rxFrame = this.makeReply(tx, cmdCode + 1, [0xff])
      return { ok: false, message: '操作失败：125K 射频天线尚未打开，请先发送【天线开】(0x0C 0x19)。', rxFrame }
    }

    const card = this.getPresentLfCard()
    if (!card) {
      const rxFrame = this.makeReply(tx, cmdCode + 1, [0xff])
      return { ok: false, message: '未检测到低频卡：请先在道具托盘放置 EM4100 或 T5557 卡至线圈区。', rxFrame }
    }

    switch (cmdCode) {
      case 0x01: {
        // 单次寻卡 / 获取卡号 (返回 10 字节 ASCII；实板通过 ReadEM4100 判断，仅 EM4100 或经 0x0C 0x11 制卡的 T5557 可读)
        if (!card.em4100Mode) {
          return {
            ok: false,
            message: '读卡失败：当前 T5557 卡处于标准读写模式（非 EM4100 模拟态），请换用 EM4100 卡或先执行 1.6 新卡制作 (0x0C 0x11)！',
            rxFrame: this.makeReply(tx, 0x02, [0xff]),
          }
        }
        this.markStep('cmd_read')
        const ascii = asciiToBytes(card.cardNo.padStart(10, '0').slice(0, 10))
        const rxFrame = this.makeReply(tx, 0x02, ascii)
        return { ok: true, message: `读卡成功 [${card.kind}] 卡号：${card.cardNo}`, rxFrame, data: { cardNo: card.cardNo } }
      }
      case 0x05: {
        // 初始化 T5557 卡 (4B 配置字，实板期望 00 28 01 17，并退出 EM4100 模拟模式)
        if (card.readOnly) {
          return { ok: false, message: '初始化失败：EM4100 为只读卡，请换用 T5557 可读写卡！', rxFrame: this.makeReply(tx, 0x06, [0xff]) }
        }
        if (payload.length !== 4) {
          return { ok: false, message: '初始化失败：配置字长度须为 4 字节（默认 00 28 01 17）', rxFrame: this.makeReply(tx, 0x06, [0xff]) }
        }
        card.initialized = true
        card.encrypted = false
        card.em4100Mode = false
        card.blocks[0] = payload.slice(0, 4)
        this.markStep('cmd_init')
        return { ok: true, message: `T5557 卡初始化成功（配置块 Block0 = ${bytesToHex(card.blocks[0])}）`, rxFrame: this.makeReply(tx, 0x06, [0x01]) }
      }
      case 0x13: {
        // 加密初始化（设置 4B 读块密钥，同步置位 Block0 PWD 位为 00 28 01 1F）
        if (card.readOnly) {
          return { ok: false, message: '加密失败：EM4100 为只读卡，不支持加密配置。', rxFrame: this.makeReply(tx, 0x14, [0xff]) }
        }
        if (payload.length !== 4) return { ok: false, message: '密码长度须为 4 字节', rxFrame: this.makeReply(tx, 0x14, [0xff]) }
        card.initialized = true
        card.encrypted = true
        card.em4100Mode = false
        card.password = [payload[0], payload[1], payload[2], payload[3]]
        card.blocks[0] = [0x00, 0x28, 0x01, 0x1f]
        card.blocks[7] = [...card.password]
        this.markStep('cmd_enc')
        return { ok: true, message: `T5557 加密初始化成功（Block0=00 28 01 1F，密钥 ${bytesToHex(card.password)} 已写入 Block 7）`, rxFrame: this.makeReply(tx, 0x14, [0x01]) }
      }
      case 0x15: {
        // 解密初始化（消除密钥，同步恢复 Block0 为 00 28 01 17）
        if (card.readOnly) {
          return { ok: false, message: '解密失败：EM4100 为只读卡。', rxFrame: this.makeReply(tx, 0x16, [0xff]) }
        }
        if (payload.length !== 4) return { ok: false, message: '密码长度须为 4 字节', rxFrame: this.makeReply(tx, 0x16, [0xff]) }
        if (card.encrypted && !addrEquals(payload.slice(0, 4), card.password)) {
          return { ok: false, message: '解密失败：提供的 4 字节密钥与卡片密码不匹配！', rxFrame: this.makeReply(tx, 0x16, [0xff]) }
        }
        card.encrypted = false
        card.em4100Mode = false
        card.blocks[0] = [0x00, 0x28, 0x01, 0x17]
        this.markStep('cmd_enc')
        return { ok: true, message: 'T5557 密钥已消除，Block0 恢复 00 28 01 17（非加密常规模式）', rxFrame: this.makeReply(tx, 0x16, [0x01]) }
      }
      case 0x0b: {
        // 常规写多块 [page, startBlock, blockCount, blockSize(4), ...data]（实板支持 Block 1~7）
        if (card.readOnly) return { ok: false, message: '写块失败：EM4100 为只读卡。', rxFrame: this.makeReply(tx, 0x0c, [0xff]) }
        if (card.em4100Mode) return { ok: false, message: '写块被拒绝：该 T5557 卡当前为 EM4100 模拟态，请先执行初始化(0x0C 0x05)！', rxFrame: this.makeReply(tx, 0x0c, [0xff]) }
        if (card.encrypted) return { ok: false, message: '写块被拒绝：该 T5557 卡已加密，请改用密码写块(0x0C 0x07)或先解密！', rxFrame: this.makeReply(tx, 0x0c, [0xff]) }
        const [, startBlk, count, blkLen] = payload
        const data = payload.slice(4)
        if (startBlk < 1 || count < 1 || startBlk + count > 8 || blkLen !== 4 || data.length < count * 4) {
          return { ok: false, message: '写块参数越界（常规模式支持 Block 1~7，每块 4 字节）', rxFrame: this.makeReply(tx, 0x0c, [0xff]) }
        }
        for (let i = 0; i < count; i++) {
          card.blocks[startBlk + i] = data.slice(i * 4, i * 4 + 4)
        }
        this.markStep('cmd_write')
        return { ok: true, message: `常规写入成功：Block ${startBlk}~${startBlk + count - 1} = ${bytesToHex(data.slice(0, count * 4))}`, rxFrame: this.makeReply(tx, 0x0c, [0x01]) }
      }
      case 0x0d: {
        // 常规读多块 [page, startBlock, blockCount, blockSize(4)]
        if (card.readOnly) return { ok: false, message: '读块失败：EM4100 不支持块读写。', rxFrame: this.makeReply(tx, 0x0e, [0xff]) }
        if (card.em4100Mode) return { ok: false, message: '读块被拒绝：该 T5557 卡当前为 EM4100 模拟态，请先执行初始化(0x0C 0x05)！', rxFrame: this.makeReply(tx, 0x0e, [0xff]) }
        if (card.encrypted) return { ok: false, message: '读块被拒绝：该 T5557 卡已启用密码保护，请用密码读块(0x0C 0x09)！', rxFrame: this.makeReply(tx, 0x0e, [0xff]) }
        const [page, startBlk, count, blkLen] = payload
        if (startBlk < 0 || count < 1 || startBlk + count > 8 || blkLen !== 4) {
          return { ok: false, message: '读块参数越界', rxFrame: this.makeReply(tx, 0x0e, [0xff]) }
        }
        const readData: number[] = []
        for (let i = 0; i < count; i++) readData.push(...card.blocks[startBlk + i])
        this.markStep('cmd_read')
        return {
          ok: true,
          message: `常规读块成功：Block ${startBlk}~${startBlk + count - 1} = ${bytesToHex(readData)}`,
          rxFrame: this.makeReply(tx, 0x0e, [page, startBlk, count, blkLen, ...readData]),
          data: { readHex: bytesToHex(readData) },
        }
      }
      case 0x07: {
        // 密码连续写多块 [page, startBlock, blockCount, blockSize, ...data(count*4), ...pwd(4)]
        if (card.readOnly) return { ok: false, message: '密码写块失败：EM4100 为只读卡。', rxFrame: this.makeReply(tx, 0x08, [0xff]) }
        if (card.em4100Mode) return { ok: false, message: '密码写块被拒绝：该 T5557 卡当前为 EM4100 模拟态，请先执行加密初始化(0x0C 0x13)！', rxFrame: this.makeReply(tx, 0x08, [0xff]) }
        const [, startBlk, count, blkLen] = payload
        const dataLen = count * 4
        const data = payload.slice(4, 4 + dataLen)
        const pwd = payload.slice(4 + dataLen, 8 + dataLen)
        if (!card.encrypted) {
          return { ok: false, message: '提示：卡片当前未加密，请先执行【加密初始化】(0x0C 0x13)。', rxFrame: this.makeReply(tx, 0x08, [0xff]) }
        }
        if (startBlk < 1 || count < 1 || startBlk + count > 7 || blkLen !== 4 || data.length < dataLen) {
          return { ok: false, message: '密码写块参数越界（加密模式用户区为 Block 1~6）', rxFrame: this.makeReply(tx, 0x08, [0xff]) }
        }
        if (!addrEquals(pwd, card.password)) {
          return { ok: false, message: `密码认证失败：输入密码 ${bytesToHex(pwd)} 与卡片密钥不符！`, rxFrame: this.makeReply(tx, 0x08, [0xff]) }
        }
        for (let i = 0; i < count; i++) card.blocks[startBlk + i] = data.slice(i * 4, i * 4 + 4)
        this.markStep('cmd_write')
        return { ok: true, message: `密码验证通过！已加密写入 Block ${startBlk}~${startBlk + count - 1}`, rxFrame: this.makeReply(tx, 0x08, [0x01]) }
      }
      case 0x09: {
        // 密码连续读多块 [page, startBlock, blockCount, blockSize, ...pwd(4)]
        if (card.readOnly) return { ok: false, message: '密码读块失败：EM4100 为只读卡。', rxFrame: this.makeReply(tx, 0x0a, [0xff]) }
        if (card.em4100Mode) return { ok: false, message: '密码读块被拒绝：该 T5557 卡当前为 EM4100 模拟态！', rxFrame: this.makeReply(tx, 0x0a, [0xff]) }
        const [page, startBlk, count, blkLen] = payload
        const pwd = payload.slice(4, 8)
        if (!card.encrypted) {
          return { ok: false, message: '提示：卡片尚未加密，请先执行【加密初始化】。', rxFrame: this.makeReply(tx, 0x0a, [0xff]) }
        }
        if (startBlk < 0 || count < 1 || startBlk + count > 8 || blkLen !== 4) {
          return { ok: false, message: '密码读块参数越界', rxFrame: this.makeReply(tx, 0x0a, [0xff]) }
        }
        if (!addrEquals(pwd, card.password)) {
          return { ok: false, message: `密码认证失败：输入密码 ${bytesToHex(pwd)} 错误！`, rxFrame: this.makeReply(tx, 0x0a, [0xff]) }
        }
        const readData: number[] = []
        for (let i = 0; i < count; i++) readData.push(...card.blocks[startBlk + i])
        this.markStep('cmd_read')
        return {
          ok: true,
          message: `密码验证通过！读回 Block ${startBlk}~${startBlk + count - 1} = ${bytesToHex(readData)}`,
          rxFrame: this.makeReply(tx, 0x0a, [page, startBlk, count, blkLen, ...readData]),
          data: { readHex: bytesToHex(readData) },
        }
      }
      case 0x11: {
        // 新卡配置写入 (8B EM4100 曼彻斯特编码配置，写入后切换为 EM4100 模拟模式)
        if (card.readOnly) return { ok: false, message: '新卡制作失败：EM4100 不可改写，请换用 T5557 卡！', rxFrame: this.makeReply(tx, 0x12, [0xff]) }
        if (card.encrypted) return { ok: false, message: '新卡制作失败：请先对 T5557 执行解密初始化！', rxFrame: this.makeReply(tx, 0x12, [0xff]) }
        if (payload.length !== 8) return { ok: false, message: '新卡配置数据须为 8 字节', rxFrame: this.makeReply(tx, 0x12, [0xff]) }
        const decoded = decodeEm4100ConfigBytes(payload)
        if (!decoded) return { ok: false, message: '8 字节配置数据不符合 EM4100 同步头格式', rxFrame: this.makeReply(tx, 0x12, [0xff]) }
        card.blocks[0] = [0x00, 0x14, 0x80, 0x40]
        card.blocks[1] = payload.slice(0, 4)
        card.blocks[2] = payload.slice(4, 8)
        card.cardNo = decoded
        card.em4100Mode = true
        this.markStep('cmd_make')
        return { ok: true, message: `新卡参数写入成功！T5557 现模拟 EM4100 卡号：${decoded}`, rxFrame: this.makeReply(tx, 0x12, [0x01]), data: { cardNo: decoded } }
      }
      default:
        return { ok: false, message: `125K 模块未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  // ============ 4.2 13.56M 高频识别模块状态机 (ISO14443A & ISO15693) ============

  private getPresentM1Card(): HfM1Card | null {
    for (const id of this.state.hfPresentIds) {
      const card = this.state.hfM1Cards.find((c) => c.id === id)
      if (card) return card
    }
    return null
  }

  private getPresent15693Tags(): Hf15693Tag[] {
    return this.state.hf15693Tags.filter((t) => this.state.hfPresentIds.includes(t.id))
  }

  private handleHf1356m(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.hf1356m
    const { cmdCategory, cmdCode, payload } = tx
    if (cmdCategory !== 0x0c) return { ok: false, message: `13.56M 模块不支持指令类 0x${toHexByte(cmdCategory)}` }

    if (cmdCode === 0x19) {
      rt.antennaOn = payload[0] === 0x01
      this.markStep('cmd_ant')
      return { ok: true, message: rt.antennaOn ? '13.56M 高频射频天线已打开' : '13.56M 高频射频天线已关闭', rxFrame: this.makeReply(tx, 0x1a, [0x01]) }
    }
    if (cmdCode === 0x99) {
      // 实板 protocal.c & rc632.c：0x01 = ISO15693 (mode_15693)，0x02 = ISO14443A (mode_14443A)，两者末尾均自动调用 PCD_AntennaON()
      if (payload[0] !== 0x01 && payload[0] !== 0x02) {
        return { ok: false, message: '协议配置参数错误：0x01 为 ISO15693，0x02 为 ISO14443A', rxFrame: this.makeReply(tx, 0x9a, [0xff]) }
      }
      this.state.hfProtocol = payload[0] === 0x01 ? '15693' : '14443A'
      rt.antennaOn = true
      this.markStep('cmd_ant')
      return { ok: true, message: `高频工作协议已切换为 ISO${this.state.hfProtocol}（CLRC632 已自动开启射频天线）`, rxFrame: this.makeReply(tx, 0x9a, [0x01]) }
    }

    if (!rt.antennaOn) {
      return { ok: false, message: '操作失败：请先打开 13.56M 天线（0x0C 0x19）。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
    }

    const syncM1WalletBlock = (m1: HfM1Card) => {
      const v = m1.walletFen >>> 0
      const b0 = v & 0xff
      const b1 = (v >>> 8) & 0xff
      const b2 = (v >>> 16) & 0xff
      const b3 = (v >>> 24) & 0xff
      m1.blocks[0x3c] = [
        b0, b1, b2, b3,
        ~b0 & 0xff, ~b1 & 0xff, ~b2 & 0xff, ~b3 & 0xff,
        b0, b1, b2, b3,
        0x3c, 0xc3, 0x3c, 0xc3,
      ]
    }

    // ---- ISO14443A 分支 ----
    if ([0xb9, 0xbb, 0xbd, 0xc1, 0xd3, 0xc3, 0xc5, 0xc7, 0xc9, 0xcb, 0xcd, 0xd1].includes(cmdCode)) {
      if (this.state.hfProtocol !== '14443A') {
        return { ok: false, message: '协议不匹配：当前芯片处于 ISO15693 模式，请先切换为 ISO14443A（0x0C 0x99 = 02）！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
      }
      const m1 = this.getPresentM1Card()
      if (!m1) {
        return { ok: false, message: '感应区未检测到 ISO14443A (M1) 卡片。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
      }

      switch (cmdCode) {
        case 0xb9: // 寻卡类型
          if (m1.halted) return { ok: false, message: '卡片正处于 HALT 休眠状态，无法响应寻卡（请移开并重新放卡）。', rxFrame: this.makeReply(tx, 0xba, [0xff]) }
          this.markStep('cmd_req')
          return { ok: true, message: '寻卡成功：Mifare_One (S50) [ATQA = 02 00]', rxFrame: this.makeReply(tx, 0xba, [...m1.atqa]), data: { cardType: 'Mifare_One(S50)' } }
        case 0xbb: // 防碰撞读卡
          if (m1.halted) return { ok: false, message: '卡片已休眠，防碰撞失败。', rxFrame: this.makeReply(tx, 0xbc, [0xff]) }
          this.markStep('cmd_req')
          return { ok: true, message: `防碰撞成功，UID = ${bytesToHex(m1.uid)}`, rxFrame: this.makeReply(tx, 0xbc, [...m1.uid]), data: { uid: bytesToHex(m1.uid) } }
        case 0xbd: // 选中
          if (m1.halted || !addrEquals(payload.slice(0, 4), m1.uid)) {
            return { ok: false, message: '选中失败：UID 不匹配或卡片已休眠。', rxFrame: this.makeReply(tx, 0xbe, [0xff]) }
          }
          m1.selected = true
          this.markStep('cmd_req')
          return { ok: true, message: `已选中 M1 卡 ${bytesToHex(m1.uid)}（SAK=0x08）`, rxFrame: this.makeReply(tx, 0xbe, [0x01]) }
        case 0xc1: // 休眠
          m1.halted = true
          m1.selected = false
          m1.authedSector = null
          this.markStep('cmd_halt')
          return { ok: true, message: `M1 卡 ${bytesToHex(m1.uid)} 已进入 HALT 休眠状态`, rxFrame: this.makeReply(tx, 0xc2, [0x01]) }
        case 0xd3: // 一键激活
          m1.halted = false
          m1.selected = true
          this.markStep('cmd_req')
          return { ok: true, message: `M1 卡一键激活成功，UID = ${bytesToHex(m1.uid)}`, rxFrame: this.makeReply(tx, 0xd4, [...m1.uid]), data: { uid: bytesToHex(m1.uid) } }
        case 0xc3: {
          // 实板 protocal.c L396-406：12B [扇区号(0..15), 相对块号(0..3), 6B 密钥, 4B UID]，以 Key B (0x61) 认证
          if (payload.length !== 12) return { ok: false, message: '密钥验证参数长度须为 12 字节 (0x0C)', rxFrame: this.makeReply(tx, 0xc4, [0xff]) }
          const sector = payload[0]
          const relBlock = payload[1]
          const key = payload.slice(2, 8)
          const uid = payload.slice(8, 12)
          if (sector > 15 || relBlock > 3) {
            return { ok: false, message: '扇区号(0~15)或相对块号(0~3)越界', rxFrame: this.makeReply(tx, 0xc4, [0xff]) }
          }
          const blockAddr = sector * 4 + relBlock
          if (!m1.selected) return { ok: false, message: '密钥验证失败：请先执行【激活】(0x0C 0xD3) 选中卡片。', rxFrame: this.makeReply(tx, 0xc4, [0xff]) }
          if (!addrEquals(uid, m1.uid)) return { ok: false, message: '密钥验证失败：UID 与感应区卡片不符。', rxFrame: this.makeReply(tx, 0xc4, [0xff]) }
          const match = key.length === 6 && key.every((b, idx) => b === m1.keyB[idx])
          if (!match) {
            m1.authedSector = null
            return { ok: false, message: `密钥验证失败：扇区 ${sector} 密钥 ${bytesToHex(key)} 不正确！`, rxFrame: this.makeReply(tx, 0xc4, [0xff]) }
          }
          m1.authedSector = sector
          this.markStep('cmd_auth')
          return { ok: true, message: `扇区 ${sector} 块 ${relBlock}（绝对块 #${blockAddr}）Key B 认证通过！`, rxFrame: this.makeReply(tx, 0xc4, [0x01]) }
        }
        case 0xc7: {
          // 实板 protocal.c L432-455：3B [扇区号, 相对块号, 0x10] -> 19B [扇区号, 相对块号, 0x10, ...16B 数据]
          if (payload.length !== 3) return { ok: false, message: '读块参数长度须为 3 字节 [扇区, 块号, 0x10]', rxFrame: this.makeReply(tx, 0xc8, [0xff]) }
          const [sector, relBlock, byteLen] = payload
          if (sector > 15 || relBlock > 3 || byteLen !== 0x10) {
            return { ok: false, message: '读块参数错误（扇区 0~15，块号 0~3，块长 0x10）', rxFrame: this.makeReply(tx, 0xc8, [0xff]) }
          }
          const blockAddr = sector * 4 + relBlock
          if (m1.authedSector !== sector) {
            return { ok: false, message: `读块被拒绝：请先通过扇区 ${sector} 的密钥认证！`, rxFrame: this.makeReply(tx, 0xc8, [0xff]) }
          }
          const blk = m1.blocks[blockAddr]
          this.markStep('cmd_rw')
          return {
            ok: true,
            message: `M1 读块 [扇区${sector}·块${relBlock} / #${blockAddr}] 成功：${bytesToHex(blk)}`,
            rxFrame: this.makeReply(tx, 0xc8, [sector, relBlock, 0x10, ...blk]),
            data: { blockHex: bytesToHex(blk) },
          }
        }
        case 0xc5: {
          // 实板 protocal.c L467-488：19B [扇区号, 相对块号, 0x10, ...16B 数据]
          if (payload.length !== 19) return { ok: false, message: '写块参数长度须为 19 字节 (0x13)', rxFrame: this.makeReply(tx, 0xc6, [0xff]) }
          const [sector, relBlock, byteLen] = payload
          if (sector > 15 || relBlock > 3 || byteLen !== 0x10) {
            return { ok: false, message: '写块参数错误（扇区 0~15，块号 0~3，块长 0x10）', rxFrame: this.makeReply(tx, 0xc6, [0xff]) }
          }
          const blockAddr = sector * 4 + relBlock
          const data = payload.slice(3, 19)
          if (blockAddr === 0) return { ok: false, message: '写块被拒绝：扇区 0 块 0 为厂商固化只读块！', rxFrame: this.makeReply(tx, 0xc6, [0xff]) }
          if (relBlock === 3) return { ok: false, message: '安全保护：禁止直接覆盖密钥控制块（扇区尾块 3）。', rxFrame: this.makeReply(tx, 0xc6, [0xff]) }
          if (m1.authedSector !== sector) return { ok: false, message: `写块被拒绝：请先通过扇区 ${sector} 的密钥认证！`, rxFrame: this.makeReply(tx, 0xc6, [0xff]) }
          m1.blocks[blockAddr] = [...data]
          this.markStep('cmd_rw')
          return { ok: true, message: `M1 写块 [扇区${sector}·块${relBlock} / #${blockAddr}] 成功：${bytesToHex(data)}`, rxFrame: this.makeReply(tx, 0xc6, [0x01]) }
        }
        case 0xc9: {
          // 初始化钱包 (4B 初始余额，实板自动寻卡/选卡/认证块 0x3C)
          if (payload.length !== 4) return { ok: false, message: '初始化钱包参数长度须为 4 字节', rxFrame: this.makeReply(tx, 0xca, [0xff]) }
          const initVal = bytesToUint32(payload, 0)
          m1.halted = false
          m1.selected = true
          m1.authedSector = 15
          m1.walletInited = true
          m1.walletFen = initVal
          syncM1WalletBlock(m1)
          this.markStep('cmd_wallet')
          return { ok: true, message: `M1 电子钱包(块 0x3C)初始化成功，初始余额 ¥${(m1.walletFen / 100).toFixed(2)}`, rxFrame: this.makeReply(tx, 0xca, [0x01]) }
        }
        case 0xcb: {
          // 充值 (4B 金额，实板自动寻卡/选卡/认证块 0x3C)
          if (payload.length !== 4) return { ok: false, message: '充值参数长度须为 4 字节', rxFrame: this.makeReply(tx, 0xcc, [0xff]) }
          if (!m1.walletInited) return { ok: false, message: '请先执行【初始化钱包】(0x0C 0xC9)！', rxFrame: this.makeReply(tx, 0xcc, [0xff]) }
          const addFen = bytesToUint32(payload, 0)
          m1.halted = false
          m1.selected = true
          m1.authedSector = 15
          m1.walletFen += addFen
          syncM1WalletBlock(m1)
          this.markStep('cmd_wallet')
          return { ok: true, message: `钱包充值 ¥${(addFen / 100).toFixed(2)} 成功，当前余额 ¥${(m1.walletFen / 100).toFixed(2)}`, rxFrame: this.makeReply(tx, 0xcc, [0x01]), data: { balanceFen: m1.walletFen } }
        }
        case 0xcd: {
          // 查询钱包余额 -> [4B UID, 4B 余额]
          if (!m1.walletInited) return { ok: false, message: '钱包未初始化，请先点击【初始化】。', rxFrame: this.makeReply(tx, 0xce, [0xff]) }
          m1.halted = false
          m1.selected = true
          m1.authedSector = 15
          this.markStep('cmd_wallet')
          return {
            ok: true,
            message: `查询成功 [UID ${bytesToHex(m1.uid)}] 钱包余额：¥${(m1.walletFen / 100).toFixed(2)}`,
            rxFrame: this.makeReply(tx, 0xce, [...m1.uid, ...uint32ToBytes(m1.walletFen)]),
            data: { uid: bytesToHex(m1.uid), balanceFen: m1.walletFen },
          }
        }
        case 0xd1: {
          // 扣款 (4B 金额 -> 实板 protocal.c L760-764 仅返回 1 字节 0x01 或 0xFF)
          if (payload.length !== 4) return { ok: false, message: '扣款参数长度须为 4 字节', rxFrame: this.makeReply(tx, 0xd2, [0xff]) }
          if (!m1.walletInited) return { ok: false, message: '钱包未初始化。', rxFrame: this.makeReply(tx, 0xd2, [0xff]) }
          const deductFen = bytesToUint32(payload, 0)
          if (m1.walletFen < deductFen) {
            return { ok: false, message: `余额不足！当前 ¥${(m1.walletFen / 100).toFixed(2)}，应付 ¥${(deductFen / 100).toFixed(2)}，请先充值。`, rxFrame: this.makeReply(tx, 0xd2, [0xff]) }
          }
          m1.halted = false
          m1.selected = true
          m1.authedSector = 15
          m1.walletFen -= deductFen
          syncM1WalletBlock(m1)
          this.markStep('cmd_park')
          return {
            ok: true,
            message: `扣款 ¥${(deductFen / 100).toFixed(2)} 成功，剩余余额 ¥${(m1.walletFen / 100).toFixed(2)}`,
            rxFrame: this.makeReply(tx, 0xd2, [0x01]),
            data: { balanceFen: m1.walletFen },
          }
        }
      }
    }

    // ---- ISO15693 分支 ----
    if (this.state.hfProtocol !== '15693') {
      return { ok: false, message: '协议不匹配：当前芯片处于 ISO14443A 模式，请先切换为 ISO15693（0x0C 0x99 = 01）！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
    }
    const tags = this.getPresent15693Tags()
    if (tags.length === 0) {
      return { ok: false, message: '感应区未检测到 ISO15693 (ICODE) 标签。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
    }

    const findTagByUid = (uidBytes: number[]) => tags.find((t) => bytesToHex(t.uid) === bytesToHex(uidBytes))
    const findSelectedTag = () => tags.find((t) => t.selected)

    switch (cmdCode) {
      case 0x9b: {
        // 15693 扫描清点 -> [count, ...uid1(8B), ...uid2(8B)]
        const active = tags.filter((t) => !t.quiet)
        if (active.length === 0) return { ok: false, message: '所有 15693 标签均已静默（移开重放可唤醒）。', rxFrame: this.makeReply(tx, 0x9c, [0x00]) }
        const uidsFlat = active.flatMap((t) => t.uid)
        this.markStep('cmd_inv')
        return {
          ok: true,
          message: `15693 清点成功：发现 ${active.length} 张 ICODE 标签`,
          rxFrame: this.makeReply(tx, 0x9c, [active.length, ...uidsFlat]),
          data: { uids: active.map((t) => bytesToHex(t.uid)) },
        }
      }
      case 0x9d: {
        // 15693 静默 [8B UID]
        const target = findTagByUid(payload.slice(0, 8))
        if (!target) return { ok: false, message: '未找到指定 UID 的 15693 标签', rxFrame: this.makeReply(tx, 0x9e, [0xff]) }
        target.quiet = true
        target.selected = false
        this.markStep('cmd_info')
        return { ok: true, message: `ICODE 标签 ${bytesToHex(target.uid)} 已进入静默状态`, rxFrame: this.makeReply(tx, 0x9e, [0x01]) }
      }
      case 0xa5: {
        // 15693 获取卡信息 [8B UID] -> [0x0F, 8B UID, DSFID, AFI, 0x1B(27=28块), 0x03(4B/块), 0x01]
        const target = findTagByUid(payload.slice(0, 8))
        if (!target) return { ok: false, message: '未找到指定 UID 的 15693 标签', rxFrame: this.makeReply(tx, 0xa6, [0xff]) }
        this.markStep('cmd_info')
        return {
          ok: true,
          message: `获取卡信息成功：DSFID=0x${toHexByte(target.dsfid)}, AFI=0x${toHexByte(target.afi)}, 容量 28块×4字节`,
          rxFrame: this.makeReply(tx, 0xa6, [0x0f, ...target.uid, target.dsfid, target.afi, 0x1b, 0x03, 0x01]),
          data: { dsfid: toHexByte(target.dsfid), afi: toHexByte(target.afi), blocks: 28, blockSize: 4 },
        }
      }
      case 0xa1: {
        // 选中 [8B UID]
        const target = findTagByUid(payload.slice(0, 8))
        if (!target) return { ok: false, message: '选中失败：未找到指定 UID', rxFrame: this.makeReply(tx, 0xa2, [0xff]) }
        tags.forEach((t) => (t.selected = false))
        target.selected = true
        target.quiet = false
        return { ok: true, message: `已选中 15693 标签 ${bytesToHex(target.uid)}（现可使用选中模式免 UID 读写）`, rxFrame: this.makeReply(tx, 0xa2, [0x01]) }
      }
      case 0xa3: {
        // 退出选中 [8B UID]
        const target = findTagByUid(payload.slice(0, 8)) ?? findSelectedTag()
        if (target) target.selected = false
        return { ok: true, message: '15693 标签已退出选中状态', rxFrame: this.makeReply(tx, 0xa4, [0x01]) }
      }
      case 0xa7:
      case 0xab: {
        // 写块：A7 地址模式 [startBlk, count, len(4), ...data, ...uid(8B)] | AB 选中模式 [startBlk, count, len(4), ...data]
        const isAddrMode = cmdCode === 0xa7
        const [startBlk, count, blkLen] = payload
        const dataLen = count * 4
        const data = payload.slice(3, 3 + dataLen)
        const target = isAddrMode ? findTagByUid(payload.slice(3 + dataLen, 11 + dataLen)) : findSelectedTag()
        if (!target) {
          return {
            ok: false,
            message: isAddrMode ? '地址模式写块失败：UID 不匹配' : '选中模式写块失败：请先执行【选中】(0x0C 0xA1)！',
            rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]),
          }
        }
        if (blkLen !== 4 || startBlk + count > 28) return { ok: false, message: '块号越界（0~27）', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        for (let i = 0; i < count; i++) target.blocks[startBlk + i] = data.slice(i * 4, i * 4 + 4)
        this.markStep(isAddrMode ? 'cmd_rw_addr' : 'cmd_rw_sel')
        return { ok: true, message: `15693(${isAddrMode ? '地址模式' : '选中模式'}) 写块 ${startBlk}~${startBlk + count - 1} 成功`, rxFrame: this.makeReply(tx, cmdCode + 1, [0x01]) }
      }
      case 0xa9:
      case 0xad: {
        // 读块：A9 地址模式 [startBlk, count, len(4), ...uid(8B)] | AD 选中模式 [startBlk, count, len(4)]
        const isAddrMode = cmdCode === 0xa9
        const [startBlk, count, blkLen] = payload
        const target = isAddrMode ? findTagByUid(payload.slice(3, 11)) : findSelectedTag()
        if (!target) {
          return {
            ok: false,
            message: isAddrMode ? '地址模式读块失败：UID 不匹配' : '选中模式读块失败：请先执行【选中】(0x0C 0xA1)！',
            rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]),
          }
        }
        if (blkLen !== 4 || startBlk + count > 28) return { ok: false, message: '块号越界（0~27）', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        const readData: number[] = []
        for (let i = 0; i < count; i++) readData.push(...target.blocks[startBlk + i])
        this.markStep(isAddrMode ? 'cmd_rw_addr' : 'cmd_rw_sel')
        return {
          ok: true,
          message: `15693(${isAddrMode ? '地址模式' : '选中模式'}) 读块 ${startBlk}~${startBlk + count - 1} = ${bytesToHex(readData)}`,
          rxFrame: this.makeReply(tx, cmdCode + 1, [startBlk, count, blkLen, ...readData]),
          data: { readHex: bytesToHex(readData) },
        }
      }
      case 0xb1:
      case 0xb3: {
        // 写 AFI：B1 地址模式 [8B UID, afi] | B3 选中模式 [afi]
        const isAddrMode = cmdCode === 0xb1
        const target = isAddrMode ? findTagByUid(payload.slice(0, 8)) : findSelectedTag()
        const afi = isAddrMode ? payload[8] : payload[0]
        if (!target) return { ok: false, message: isAddrMode ? '写 AFI 失败：UID 不匹配' : '写 AFI 失败：请先选中卡片！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        target.afi = afi & 0xff
        this.markStep('cmd_afi')
        return { ok: true, message: `15693(${isAddrMode ? '地址模式' : '选中模式'}) 写入 AFI = 0x${toHexByte(target.afi)} 成功`, rxFrame: this.makeReply(tx, cmdCode + 1, [0x01]) }
      }
      case 0xb5:
      case 0xb7: {
        // 写 DSFID：B5 地址模式 [8B UID, dsfid] | B7 选中模式 [dsfid]
        const isAddrMode = cmdCode === 0xb5
        const target = isAddrMode ? findTagByUid(payload.slice(0, 8)) : findSelectedTag()
        const dsfid = isAddrMode ? payload[8] : payload[0]
        if (!target) return { ok: false, message: isAddrMode ? '写 DSFID 失败：UID 不匹配' : '写 DSFID 失败：请先选中卡片！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        target.dsfid = dsfid & 0xff
        this.markStep('cmd_afi')
        return { ok: true, message: `15693(${isAddrMode ? '地址模式' : '选中模式'}) 写入 DSFID = 0x${toHexByte(target.dsfid)} 成功`, rxFrame: this.makeReply(tx, cmdCode + 1, [0x01]) }
      }
      default:
        return { ok: false, message: `13.56M 模块未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  // ============ 4.3 900M 超高频识别模块状态机 ============

  private getPresentUhfTags(): UhfTag[] {
    return this.state.uhfTags.filter((t) => this.state.uhfPresentTagIds.includes(t.id))
  }

  private handleUhf900m(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.uhf900m
    const { cmdCategory, cmdCode, payload } = tx
    if (cmdCategory !== 0x0c) return { ok: false, message: `900M 模块不支持指令类 0x${toHexByte(cmdCategory)}` }

    const minReadPower = rt.firmwareConfig.extras.UHF_MIN_READ_POWER ?? 8
    const findUhfTagByUii = (uiiBytes: number[]): UhfTag | undefined => {
      if (uiiBytes.length === 14) {
        const targetHex = bytesToHex(uiiBytes)
        return this.getPresentUhfTags().find((t) => bytesToHex([0x30, 0x00, ...t.epc]) === targetHex)
      }
      return undefined
    }

    switch (cmdCode) {
      case 0x27: // 获取阅读器信息
        this.markStep('cmd_info')
        return {
          ok: true,
          message: '获取阅读器信息成功：HW v1.1 / FW v2.05 / EPC C1G2 Gen2',
          rxFrame: this.makeReply(tx, 0x28, [0x01, 0x01, 0x02, 0x05, 0x00, 0x00, 0x05]),
          data: { hw: 'v1.1', fw: 'v2.05', protocol: 'ISO18000-6C / EPC Gen2' },
        }
      case 0x3d: {
        // 设置频段 7B（实板与指导书：00=中国920-925, 01=中国840-845, 02=ETSI 865-868, 03=定频922, 04=自定义）
        if (payload.length !== 7 || payload[0] > 4) {
          return { ok: false, message: '设置频段参数错误：须为 7 字节且频段码为 0x00~0x04', rxFrame: this.makeReply(tx, 0x3e, [0xff]) }
        }
        const map: Record<number, UhfRegionCode> = { 0: 'CN920', 1: 'CN840', 2: 'EU', 3: 'FIX922', 4: 'CUSTOM' }
        const presetBytes: Record<UhfRegionCode, number[]> = {
          CN920: [0x00, 0x01, 0x73, 0x01, 0x14, 0x02, 0x00],
          CN840: [0x01, 0x01, 0x48, 0x01, 0x14, 0x02, 0x00],
          EU: [0x02, 0x01, 0x45, 0x01, 0x08, 0x01, 0x00],
          FIX922: [0x03, 0x01, 0x74, 0x00, 0x01, 0x01, 0x00],
          CUSTOM: payload.slice(0, 7),
        }
        const region = map[payload[0]]
        this.state.uhfRegion = region
        const hasCustomParams = payload.slice(1).some((b) => b !== 0)
        this.state.uhfFreqBytes = region === 'CUSTOM' || hasCustomParams ? payload.slice(0, 7) : [...presetBytes[region]]
        this.markStep('cmd_freq')
        const names: Record<UhfRegionCode, string> = {
          CN920: '中国标准 (920~925 MHz)',
          CN840: '中国标准 (840~845 MHz)',
          EU: '欧洲标准 ETSI (865~868 MHz)',
          FIX922: '定频模式 (922 MHz)',
          CUSTOM: '自定义频段',
        }
        return { ok: true, message: `900M 工作频段已设为 ${names[region]}`, rxFrame: this.makeReply(tx, 0x3e, [0x01]) }
      }
      case 0x41: {
        // 读取频段 (7B)
        this.markStep('cmd_freq')
        return {
          ok: true,
          message: `当前频段：${this.state.uhfRegion}（发射功率 ${this.state.uhfPowerDbm} dBm）`,
          rxFrame: this.makeReply(tx, 0x42, [...this.state.uhfFreqBytes]),
          data: { region: this.state.uhfRegion, powerDbm: this.state.uhfPowerDbm },
        }
      }
      case 0x39: {
        // 设置发射功率 [dbm]
        if (payload.length !== 1) return { ok: false, message: '功率设置参数须为 1 字节', rxFrame: this.makeReply(tx, 0x3a, [0xff]) }
        const dbm = Math.max(5, Math.min(26, payload[0] ?? 20))
        this.state.uhfPowerDbm = dbm
        this.markStep('cmd_pwr')
        return { ok: true, message: `900M 射频发射功率已设为 ${dbm} dBm`, rxFrame: this.makeReply(tx, 0x3a, [0x01]) }
      }
      case 0x3b: {
        // 读取发射功率
        this.markStep('cmd_pwr')
        return {
          ok: true,
          message: `读取发射功率：${this.state.uhfPowerDbm} dBm`,
          rxFrame: this.makeReply(tx, 0x3c, [this.state.uhfPowerDbm]),
          data: { powerDbm: this.state.uhfPowerDbm },
        }
      }
      case 0x01: {
        // 单次寻卡 -> 14B UII [0x30, 0x00, ...12B EPC]
        const tags = this.getPresentUhfTags()
        if (tags.length === 0) return { ok: false, message: '未检测到 UHF GEN2 标签，请先放置标签至陶瓷天线区。', rxFrame: this.makeReply(tx, 0x02, [0xff]) }
        if (this.state.uhfPowerDbm < minReadPower) {
          return { ok: false, message: `射频发射功率过低（当前 ${this.state.uhfPowerDbm} dBm < ${minReadPower} dBm），标签无法激活！请调高发射功率。`, rxFrame: this.makeReply(tx, 0x02, [0xff]) }
        }
        const tag = tags[0]
        const epcHex = bytesToHex(tag.epc)
        const uii = [0x30, 0x00, ...tag.epc]
        const uiiHex = bytesToHex(uii)
        this.state.uhfInventoryStats[tag.id] = {
          epcHex,
          count: (this.state.uhfInventoryStats[tag.id]?.count ?? 0) + 1,
          rssi: tag.rssi - Math.max(0, 20 - this.state.uhfPowerDbm),
        }
        rt.antennaOn = true
        this.markStep('cmd_single')
        return { ok: true, message: `UHF 单次寻卡成功，UII = ${uiiHex}`, rxFrame: this.makeReply(tx, 0x02, uii), data: { epcHex, uiiHex } }
      }
      case 0x03: {
        // 自动寻卡设置（实板 protocal.c L756：payload[0] == 0x01 启动，0x02 停止，其余一律返回 0xFF）
        if (payload[0] === 0x01) {
          if (payload[1] !== 0x01 && payload[1] !== 0x02) {
            return { ok: false, message: '轮询模式参数错误：0x01 单卡循环，0x02 多卡循环', rxFrame: this.makeReply(tx, 0x04, [0xff]) }
          }
          const mode = payload[1] === 0x02 ? 'multi' : 'single'
          this.state.uhfPollingMode = mode
          rt.antennaOn = true
          this.markStep('cmd_loop')
          return {
            ok: true,
            message: `已启动 UHF ${mode === 'multi' ? '多卡' : '单卡'}循环轮询`,
            rxFrame: this.makeReply(tx, 0x04, [0x01]),
          }
        }
        if (payload[0] === 0x02) {
          this.state.uhfPollingMode = 'off'
          rt.antennaOn = false
          this.markStep('cmd_loop')
          return {
            ok: true,
            message: '已停止 UHF 循环轮询 (0x02)',
            rxFrame: this.makeReply(tx, 0x04, [0x01]),
          }
        }
        return {
          ok: false,
          message: `循环寻卡控制参数无效 (0x${toHexByte(payload[0] ?? 0)})：实板要求 0x01 启动、0x02 停止！`,
          rxFrame: this.makeReply(tx, 0x04, [0xff]),
        }
      }
      case 0x2c:
      case 0x98:
        // 上位机上传确认 ACK（实板不回帧）
        return { ok: true, message: cmdCode === 0x2c ? '已接收自动寻卡上传确认 (0x0C 0x2C)' : '已接收 ETC 站点上传确认 (0x0C 0x98)' }
      case 0x35:
      case 0x37: {
        // 锁定(35) / 解锁(37) 实板 19B(0x13): [area(1..5), 14B UII(2B PC + 12B EPC), 4B pwd]
        // area: 1=灭活密钥区(kill), 2=存取密钥区(access), 3=UII/EPC区(epc), 4=TID区(tid), 5=USER区(user)
        const area = payload[0]
        if (area < 1 || area > 5 || payload.length < 19) {
          return {
            ok: false,
            message: '锁区指令参数错误：区域码须为 1~5（1灭活/2存取/3EPC/4TID/5USER），载荷为 19 字节（含 14B UII + 4B 密码）',
            rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]),
          }
        }
        const uii = payload.slice(1, payload.length - 4)
        const pwd = payload.slice(payload.length - 4)
        const tag = findUhfTagByUii(uii)
        if (!tag) return { ok: false, message: '未在天线区找到匹配该 14 字节 UII 的 UHF 标签。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        if (!addrEquals(pwd, tag.accessPwd)) return { ok: false, message: '访问密码错误（默认 00 00 00 00）！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        const lockVal = cmdCode === 0x35
        const areaMap: Record<number, { key: keyof UhfTag['locks']; name: string }> = {
          1: { key: 'kill', name: '灭活密钥区' },
          2: { key: 'access', name: '存取密钥区' },
          3: { key: 'epc', name: 'UII(EPC) 区' },
          4: { key: 'tid', name: 'TID 区' },
          5: { key: 'user', name: 'USER 区' },
        }
        const targetArea = areaMap[area]
        tag.locks[targetArea.key] = lockVal
        this.markStep(lockVal ? 'cmd_lock' : 'cmd_unlock')
        return { ok: true, message: `UHF 标签 ${targetArea.name} 已${lockVal ? '锁定' : '解锁'}`, rxFrame: this.makeReply(tx, cmdCode + 1, [0x01]) }
      }
      case 0x2d:
      case 0x89: {
        // 写存储区：2D 指定UII [bank, wordPtr, wordCnt, 2, ...data(wordCnt*2), ...uii(14B), ...pwd(4B)]
        //           89 不指定UII [bank, wordPtr, wordCnt, 2, ...data(wordCnt*2), ...pwd(4B)]
        const specifyUid = cmdCode === 0x2d
        const [bank, wordPtr, wordCnt, wordSize] = payload
        if (wordSize !== 2 || wordCnt < 1) {
          return { ok: false, message: '写块参数错误：字容量(Byte3)必须为 0x02', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        }
        const byteLen = wordCnt * 2
        const expectedLen = specifyUid ? 4 + byteLen + 14 + 4 : 4 + byteLen + 4
        if (payload.length < expectedLen) {
          return { ok: false, message: `写块载荷长度不足（期望 ${expectedLen} 字节）`, rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        }
        const data = payload.slice(4, 4 + byteLen)
        const uii = specifyUid ? payload.slice(4 + byteLen, payload.length - 4) : null
        const pwd = payload.slice(payload.length - 4)
        const tags = this.getPresentUhfTags()
        const tag = specifyUid ? (uii ? findUhfTagByUii(uii) : undefined) : tags[0]
        if (!tag) return { ok: false, message: '未找到目标 UHF 标签（指定 UII 模式需携带 14B UII）。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        if (bank === 2) return { ok: false, message: '写入拒绝：TID 存储区为芯片出厂固化只读区！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        if (!addrEquals(pwd, tag.accessPwd)) return { ok: false, message: '访问密码校验失败！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        if ((bank === 1 && tag.locks.epc) || (bank === 3 && tag.locks.user) || (bank === 0 && tag.locks.access)) {
          return { ok: false, message: '写入被拒绝：该存储区已处于【锁定】状态，请先执行解锁(0x0C 0x37)！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        }
        const buf = bank === 1 ? tag.epc : bank === 3 ? tag.user : tag.accessPwd
        const byteStart = wordPtr * 2
        if (byteStart + byteLen > buf.length) return { ok: false, message: '写入字地址越界', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        for (let i = 0; i < byteLen; i++) buf[byteStart + i] = data[i]
        this.markStep('cmd_write')
        return {
          ok: true,
          message: `UHF 写入成功（${bank === 1 ? 'EPC' : bank === 3 ? 'USER' : 'Reserved'} 区 字地址 ${wordPtr}）：${bytesToHex(data)}`,
          rxFrame: this.makeReply(tx, cmdCode + 1, specifyUid ? [0x01] : [0x01, 0x30, 0x00, ...tag.epc]),
        }
      }
      case 0x31:
      case 0x8b: {
        // 读存储区：31 指定UII [bank, wordPtr, wordCnt, 2, ...uii(14B), ...pwd(4B)]
        //           8B 不指定UII [bank, wordPtr, wordCnt, 2, ...pwd(4B)]
        const specifyUid = cmdCode === 0x31
        const [bank, wordPtr, wordCnt, wordSize] = payload
        if (wordSize !== 2 || wordCnt < 1) {
          return { ok: false, message: '读块参数错误：字容量(Byte3)必须为 0x02', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        }
        const expectedLen = specifyUid ? 4 + 14 + 4 : 4 + 4
        if (payload.length < expectedLen) {
          return { ok: false, message: `读块载荷长度不足（期望 ${expectedLen} 字节）`, rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        }
        const byteLen = wordCnt * 2
        const uii = specifyUid ? payload.slice(4, payload.length - 4) : null
        const pwd = payload.slice(payload.length - 4)
        const tags = this.getPresentUhfTags()
        const tag = specifyUid ? (uii ? findUhfTagByUii(uii) : undefined) : tags[0]
        if (!tag) return { ok: false, message: '未找到目标 UHF 标签（指定 UII 模式需携带 14B UII）。', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        if (!addrEquals(pwd, tag.accessPwd)) return { ok: false, message: '访问密码校验失败！', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        const buf = bank === 1 ? tag.epc : bank === 2 ? tag.tid : bank === 3 ? tag.user : tag.accessPwd
        const byteStart = wordPtr * 2
        if (byteStart + byteLen > buf.length) return { ok: false, message: '读取字地址越界', rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
        const readData = buf.slice(byteStart, byteStart + byteLen)
        this.markStep('cmd_read')
        return {
          ok: true,
          message: `UHF 读取成功（${['Reserved', 'EPC', 'TID', 'USER'][bank] ?? bank} 区）：${bytesToHex(readData)}`,
          rxFrame: this.makeReply(
            tx,
            cmdCode + 1,
            specifyUid ? [bank, wordPtr, wordCnt, wordSize, ...readData] : [bank, wordPtr, wordCnt, wordSize, ...readData, 0x30, 0x00, ...tag.epc],
          ),
          data: { readHex: bytesToHex(readData) },
        }
      }
      case 0x95: {
        // ETC 出入口启动 [1=进站, 2=出站]：实板 protocal.c L1116-1157 先回 0C 96 [01]，随后立即主动上报 0C 97 [01/02]
        if (payload[0] !== 0x01 && payload[0] !== 0x02) {
          return { ok: false, message: 'ETC 启动参数错误：0x01 为进站，0x02 为出站', rxFrame: this.makeReply(tx, 0x96, [0xff]) }
        }
        const dir = payload[0] === 0x02 ? 'exit' : 'entry'
        this.markStep('cmd_etc')
        const uploadFrame = buildFrame({
          commType: tx.commType,
          cmdType: CMD_TYPE_DOWN_DIRECT,
          random: 0x00,
          localId: rt.firmwareConfig.rs485Addr,
          targetId: HOST_ADDR,
          cmdCategory: 0x0c,
          cmdCode: 0x97,
          payload: [payload[0]],
        })
        return {
          ok: true,
          message: dir === 'entry' ? 'ETC 入口天线已激活并主动上报进站信号 (0x0C 0x97 = 01)' : 'ETC 出口天线已激活并主动上报出站信号 (0x0C 0x97 = 02)',
          rxFrame: this.makeReply(tx, 0x96, [0x01]),
          followUpUploads: [
            {
              frame: uploadFrame,
              summary: dir === 'entry' ? '900M 模块主动上报 ETC 进站位置信息 (0x0C 0x97 = 01)' : '900M 模块主动上报 ETC 出站位置信息 (0x0C 0x97 = 02)',
            },
          ],
        }
      }
      default:
        return { ok: false, message: `900M 模块未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  /** 轮询定时器调用：模拟 900M 主动上传 0x0C 0x2B */
  public tickUhfPolling(): boolean {
    if (this.state.uhfPollingMode === 'off' || !this.state.power || !this.state.serialOpen) return false
    if (!this.findModuleSlot('uhf900m')) return false
    const rt = this.state.modules.uhf900m
    const minReadPower = rt.firmwareConfig.extras.UHF_MIN_READ_POWER ?? 8
    if (this.state.uhfPowerDbm < minReadPower) return false

    const tags = this.getPresentUhfTags()
    if (tags.length === 0) return false
    const list = this.state.uhfPollingMode === 'single' ? [tags[0]] : tags
    for (const t of list) {
      const epcHex = bytesToHex(t.epc)
      const jitter = Math.floor(Math.random() * 3) - 1
      const rssi = t.rssi - Math.max(0, 20 - this.state.uhfPowerDbm) + jitter
      this.state.uhfInventoryStats[t.id] = {
        epcHex,
        count: (this.state.uhfInventoryStats[t.id]?.count ?? 0) + 1,
        rssi,
      }
      const uploadFrame = buildFrame({
        commType: this.state.busMode === 'RS485' ? COMM_TYPE_RS485 : COMM_TYPE_RS232,
        cmdType: CMD_TYPE_DOWN_DIRECT,
        localId: rt.firmwareConfig.rs485Addr,
        targetId: HOST_ADDR,
        cmdCategory: 0x0c,
        cmdCode: 0x2b,
        payload: [0x30, 0x00, ...t.epc],
      })
      this.recordProtocol('UPLOAD', uploadFrame, `UHF 轮询主动上报 EPC ${epcHex} (${rssi} dBm)`, true)
    }
    rt.lastTxRxAt = Date.now()
    return true
  }

  // ============ 4.4 2.4G 微波有源阅读器 & 有源标签状态机 ============

  private isTagReachable(): { ok: boolean; reason?: string } {
    if (!this.isModulePowered('rf24gTag')) {
      return { ok: false, reason: '未检测到 2.4G 有源标签：请将标签装入左侧小槽 SL01T~SL06T（DC 供电）或拨动标签电源为 BAT 纽扣电池供电！' }
    }
    if (!this.state.modules.rf24gTag.flashed) {
      return { ok: false, reason: '2.4G 有源标签 Flash 为空片，无无线应答！' }
    }
    if (this.state.rf24gReaderChannel !== this.state.rf24gTagChannel) {
      return {
        ok: false,
        reason: `2.4G 无线通信超时：阅读器信道(${this.state.rf24gReaderChannel}) 与有源标签信道(${this.state.rf24gTagChannel}) 不一致！`,
      }
    }
    if (this.state.rf24gReaderRate !== this.state.rf24gTagRate) {
      const rateNames: Record<number, string> = { 1: '250Kbps', 2: '1Mbps', 3: '2Mbps' }
      return {
        ok: false,
        reason: `2.4G 无线通信超时：阅读器空口速率(${rateNames[this.state.rf24gReaderRate] ?? this.state.rf24gReaderRate}) 与标签空口速率(${rateNames[this.state.rf24gTagRate] ?? this.state.rf24gTagRate}) 不一致！`,
      }
    }
    return { ok: true }
  }

  private handleRf24gReader(tx: ProtocolFrame): CommandExecutionResult {
    const { cmdCategory, cmdCode, payload } = tx
    const tagRt = this.state.modules.rf24gTag
    const rateLabels: Record<number, string> = { 1: '250Kbps', 2: '1Mbps', 3: '2Mbps' }
    const powerLabels: Record<number, string> = { 1: '0 dBm', 2: '-6 dBm', 3: '-12 dBm', 4: '-18 dBm' }
    const baudCodeMap: Record<number, number> = { 9600: 1, 19200: 2, 38400: 3, 57600: 4, 115200: 5 }

    // 2.4G 远程 LED(0x06 0x31) & 蜂鸣器(0x06 0x2D) 控制
    if (cmdCategory === 0x06 && (cmdCode === 0x31 || cmdCode === 0x2d)) {
      const reach = this.isTagReachable()
      if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
      const targetTagId = payload.slice(0, 4)
      if (!addrEquals(targetTagId, this.state.rf24gTagId)) {
        return { ok: false, message: `目标标签 ID ${bytesToHex(targetTagId)} 不在线（当前在线 ${bytesToHex(this.state.rf24gTagId)}）`, rxFrame: this.makeReply(tx, cmdCode + 1, [0xff]) }
      }
      tagRt.lastTxRxAt = Date.now()
      if (cmdCode === 0x31) {
        this.state.rf24gTagLedOn = payload[5] === 0x01
        this.markStep('cmd_led')
        return {
          ok: true,
          message: `2.4G 有源标签 LED 已远程${this.state.rf24gTagLedOn ? '点亮' : '熄灭'}`,
          rxFrame: this.makeReply(tx, 0x32, [...this.state.rf24gTagId, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0]),
        }
      } else {
        this.state.rf24gTagBuzzerOn = payload[4] === 0x01
        if (this.state.rf24gTagBuzzerOn && tagRt.firmwareConfig.beepOnSuccess) tagRt.lastBeepAt = Date.now()
        this.markStep('cmd_beep')
        return {
          ok: true,
          message: `2.4G 有源标签蜂鸣器已远程${this.state.rf24gTagBuzzerOn ? '鸣响' : '关闭'}`,
          rxFrame: this.makeReply(tx, 0x2e, [...this.state.rf24gTagId, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0]),
        }
      }
    }

    if (cmdCategory !== 0x0c) return { ok: false, message: `2.4G 阅读器不支持指令类 0x${toHexByte(cmdCategory)}` }

    switch (cmdCode) {
      case 0x45: {
        // 读取阅读器参数 -> 8B [4B PID, 1B 波特率档, 1B 信道, 1B 速率(1~3), 1B 功率(1~4)]
        this.markStep('cmd_test')
        const baudCode = baudCodeMap[this.state.modules.rf24gReader.firmwareConfig.baudRate] ?? 4
        return {
          ok: true,
          message: `阅读器 ID=${bytesToHex(this.state.rf24gReaderId)}，信道=${this.state.rf24gReaderChannel}，速率=${rateLabels[this.state.rf24gReaderRate] ?? this.state.rf24gReaderRate}，功率=${powerLabels[this.state.rf24gReaderPower] ?? this.state.rf24gReaderPower}`,
          rxFrame: this.makeReply(tx, 0x46, [
            ...this.state.rf24gReaderId,
            baudCode,
            this.state.rf24gReaderChannel,
            this.state.rf24gReaderRate,
            this.state.rf24gReaderPower,
          ]),
        }
      }
      case 0x43: {
        // 设置阅读器参数 7B [4B ID, ch(0..60), rate(1..3), power(1..4)]（严格对齐 reader.c L589-603）
        const ch = payload[4]
        const rate = payload[5]
        const power = payload[6]
        if (payload.length < 7 || ch > 60 || rate < 1 || rate > 3 || power < 1 || power > 4) {
          return {
            ok: false,
            message: '阅读器参数越界：信道须为 0~60，速率须为 1(250K)/2(1M)/3(2M)，功率须为 1(0dBm)~4(-18dBm)',
            rxFrame: this.makeReply(tx, 0x44, [0xff]),
          }
        }
        this.state.rf24gReaderId = [payload[0], payload[1], payload[2], payload[3]]
        this.state.rf24gReaderChannel = ch
        this.state.rf24gReaderRate = rate
        this.state.rf24gReaderPower = power
        this.markStep('cmd_set')
        return {
          ok: true,
          message: `已更新 2.4G 阅读器参数：ID=${bytesToHex(this.state.rf24gReaderId)}，信道=${ch}，速率=${rateLabels[rate]}，功率=${powerLabels[power]}`,
          rxFrame: this.makeReply(tx, 0x44, [0x01]),
        }
      }
      case 0x47: // 重启阅读器
        this.markStep('cmd_set')
        return { ok: true, message: '2.4G 有源阅读器软重启完成', rxFrame: this.makeReply(tx, 0x48, [0x01]) }

      case 0x4d: {
        // 搜索 2.4G 有源标签 (0x0B 转发) -> 10B [4B tagPID, 4B tagPID, 2B 电池电压(0x0139=3.13V)]
        const reach = this.isTagReachable()
        if (!reach.ok) {
          this.state.rf24gDiscoveredTags = []
          return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x4e, [0xff]) }
        }
        tagRt.lastTxRxAt = Date.now()
        const idHex = bytesToHex(this.state.rf24gTagId)
        const voltageRaw = 0x0139 // 313 -> 3.13V，吻合指导书 L3229 示例
        const voltageV = voltageRaw / 100
        this.state.rf24gDiscoveredTags = [{ idHex, voltageV }]
        this.markStep('cmd_search')
        return {
          ok: true,
          message: `无线搜索成功！发现 2.4G 有源标签 ${idHex}（信道 ${this.state.rf24gTagChannel}，速率 ${rateLabels[this.state.rf24gTagRate]}，电池电压 ${voltageV.toFixed(2)} V）`,
          rxFrame: this.makeReply(tx, 0x4e, [...this.state.rf24gTagId, ...this.state.rf24gTagId, ...uint16ToBytes(voltageRaw)]),
          data: { tagIdHex: idHex, voltageV },
        }
      }
      case 0x4b: {
        // 读取有源标签参数 [4B tagId] -> 11B [4B tagId, 4B tagId, ch, rate, power]
        const reach = this.isTagReachable()
        if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x4c, [0xff]) }
        if (!addrEquals(payload.slice(0, 4), this.state.rf24gTagId)) {
          return { ok: false, message: `目标标签 ID ${bytesToHex(payload.slice(0, 4))} 不在线`, rxFrame: this.makeReply(tx, 0x4c, [0xff]) }
        }
        tagRt.lastTxRxAt = Date.now()
        this.markStep('cmd_param')
        return {
          ok: true,
          message: `读取标签参数成功：ID=${bytesToHex(this.state.rf24gTagId)}，信道=${this.state.rf24gTagChannel}，速率=${rateLabels[this.state.rf24gTagRate]}，功率=${powerLabels[this.state.rf24gTagPower]}`,
          rxFrame: this.makeReply(tx, 0x4c, [
            ...this.state.rf24gTagId,
            ...this.state.rf24gTagId,
            this.state.rf24gTagChannel,
            this.state.rf24gTagRate,
            this.state.rf24gTagPower,
          ]),
        }
      }
      case 0x49: {
        // 设置有源标签参数 11B [4B oldId, 4B newId, ch(0..60), rate(1..3), power(1..4)]（对齐 tag.c L533-565）
        const reach = this.isTagReachable()
        if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x4a, [0xff]) }
        const oldId = [...this.state.rf24gTagId]
        if (!addrEquals(payload.slice(0, 4), oldId)) {
          return { ok: false, message: `目标标签 ID ${bytesToHex(payload.slice(0, 4))} 不在线`, rxFrame: this.makeReply(tx, 0x4a, [0xff]) }
        }
        const ch = payload[8]
        const rate = payload[9]
        const power = payload[10]
        if (payload.length < 11 || ch > 60 || rate < 1 || rate > 3 || power < 1 || power > 4) {
          return {
            ok: false,
            message: '标签参数越界：信道须为 0~60，速率须为 1~3，功率须为 1~4',
            rxFrame: this.makeReply(tx, 0x4a, [...oldId, 0xff]),
          }
        }
        this.state.rf24gTagId = [payload[4], payload[5], payload[6], payload[7]]
        this.state.rf24gTagChannel = ch
        this.state.rf24gTagRate = rate
        this.state.rf24gTagPower = power
        tagRt.lastTxRxAt = Date.now()
        this.markStep('cmd_param')
        return {
          ok: true,
          message: `有源标签参数已更新：新ID=${bytesToHex(this.state.rf24gTagId)}，信道=${ch}，速率=${rateLabels[rate]}，功率=${powerLabels[power]}`,
          rxFrame: this.makeReply(tx, 0x4a, [...oldId, 0x01]),
        }
      }
      case 0x55: {
        // 重启有源标签
        const reach = this.isTagReachable()
        if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x56, [0xff]) }
        if (!addrEquals(payload.slice(0, 4), this.state.rf24gTagId)) {
          return { ok: false, message: `目标标签 ID ${bytesToHex(payload.slice(0, 4))} 不在线`, rxFrame: this.makeReply(tx, 0x56, [0xff]) }
        }
        this.state.rf24gTagLedOn = false
        this.state.rf24gTagBuzzerOn = false
        this.markStep('cmd_param')
        return { ok: true, message: '2.4G 有源标签已重启', rxFrame: this.makeReply(tx, 0x56, [...this.state.rf24gTagId, 0x01]) }
      }
      case 0x53: {
        // 写入标签存储区 [4B tagId, 2B addr, 1B len, ...data]
        const reach = this.isTagReachable()
        if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x54, [0xff]) }
        if (!addrEquals(payload.slice(0, 4), this.state.rf24gTagId)) {
          return { ok: false, message: `目标标签 ID ${bytesToHex(payload.slice(0, 4))} 不在线`, rxFrame: this.makeReply(tx, 0x54, [0xff]) }
        }
        const addr = bytesToUint16(payload, 4)
        const len = payload[6]
        const data = payload.slice(7, 7 + len)
        for (let i = 0; i < data.length; i++) this.state.rf24gTagEeprom[addr + i] = data[i]
        tagRt.lastTxRxAt = Date.now()
        this.markStep('cmd_write')
        return {
          ok: true,
          message: `已无线写入 2.4G 标签 EEPROM [0x${addr.toString(16).toUpperCase()}] (${data.length}B): ${bytesToHex(data)}`,
          rxFrame: this.makeReply(tx, 0x54, [...this.state.rf24gTagId, 0x01]),
        }
      }
      case 0x51: {
        // 读取标签存储区 [4B tagId, 2B addr, 1B len]
        const reach = this.isTagReachable()
        if (!reach.ok) return { ok: false, message: reach.reason!, rxFrame: this.makeReply(tx, 0x52, [0xff]) }
        if (!addrEquals(payload.slice(0, 4), this.state.rf24gTagId)) {
          return { ok: false, message: `目标标签 ID ${bytesToHex(payload.slice(0, 4))} 不在线`, rxFrame: this.makeReply(tx, 0x52, [0xff]) }
        }
        const addr = bytesToUint16(payload, 4)
        const len = Math.max(1, Math.min(16, payload[6] ?? 2))
        const data = Array.from({ length: len }, (_, i) => this.state.rf24gTagEeprom[addr + i] ?? 0x00)
        tagRt.lastTxRxAt = Date.now()
        this.markStep('cmd_read')
        return {
          ok: true,
          message: `读取 2.4G 标签 EEPROM [0x${addr.toString(16).toUpperCase()}]：${bytesToHex(data)}`,
          rxFrame: this.makeReply(tx, 0x52, [...this.state.rf24gTagId, ...uint16ToBytes(addr), len, ...data]),
          data: { readHex: bytesToHex(data) },
        }
      }
      default:
        return { ok: false, message: `2.4G 阅读器未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  // ============ 4.5 智能条码识别模块状态机 ============

  private handleBarcode(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.barcode
    const { cmdCategory, cmdCode, payload } = tx
    if (cmdCategory !== 0x0c) return { ok: false, message: `条码模块不支持指令类 0x${toHexByte(cmdCategory)}` }

    switch (cmdCode) {
      case 0x71: // 读取版本
        this.markStep('cmd_ver')
        return {
          ok: true,
          message: `条码引擎固件版本：${this.state.barcodeFwVersion}`,
          rxFrame: this.makeReply(tx, 0x72, asciiToBytes(this.state.barcodeFwVersion)),
          data: { version: this.state.barcodeFwVersion },
        }
      case 0x87: // 恢复出厂设置
        this.state.barcodeReadMode = 'sense'
        this.state.barcodeIntervalCode = 2
        this.state.barcodeIntervalMs = 500
        this.state.barcodeLightMode = 'always_on'
        this.state.barcodeFillLight = true
        this.state.barcodeTypeMode = 'all'
        this.state.barcodeEnable1D = true
        this.state.barcodeEnable2D = true
        this.markStep('cmd_ver')
        return { ok: true, message: '条码识读引擎已恢复出厂默认配置', rxFrame: this.makeReply(tx, 0x88, [0x01]) }
      case 0x73: {
        // 识读模式（实板 protocal.c L354-361：1一次触发 / 2按键保持 / 3开关持续 / 4持续识读 / 5自动感应）
        const modes: Record<number, { mode: BenchSnapshot['barcodeReadMode']; label: string }> = {
          1: { mode: 'trigger_once', label: '一次触发 (0x01)' },
          2: { mode: 'key_hold', label: '按键保持 (0x02)' },
          3: { mode: 'switch_cont', label: '开关持续 (0x03)' },
          4: { mode: 'continuous', label: '持续识读 (0x04)' },
          5: { mode: 'sense', label: '自动感应 (0x05)' },
        }
        const hit = payload.length === 1 ? modes[payload[0]] : undefined
        if (!hit) {
          return { ok: false, message: '识读模式参数无效：须为 0x01~0x05', rxFrame: this.makeReply(tx, 0x74, [0xff]) }
        }
        this.state.barcodeReadMode = hit.mode
        this.markStep('cmd_mode')
        return { ok: true, message: `条码识读模式已切换为【${hit.label}】`, rxFrame: this.makeReply(tx, 0x74, [0x01]) }
      }
      case 0x75: {
        // 持续识读间隔（实板 protocal.c L387-394：1无间隔 / 2=0.5s / 3=1s / 4=2s，>4 返回 0xFF）
        const intervals: Record<number, { code: 1 | 2 | 3 | 4; ms: number; label: string }> = {
          1: { code: 1, ms: 0, label: '无间隔 (0x01)' },
          2: { code: 2, ms: 500, label: '0.5 秒 (0x02)' },
          3: { code: 3, ms: 1000, label: '1 秒 (0x03)' },
          4: { code: 4, ms: 2000, label: '2 秒 (0x04)' },
        }
        const hit = payload.length === 1 ? intervals[payload[0]] : undefined
        if (!hit) {
          return { ok: false, message: '持续识读间隔参数无效：实板仅支持 1(无间隔)/2(0.5s)/3(1s)/4(2s)', rxFrame: this.makeReply(tx, 0x76, [0xff]) }
        }
        this.state.barcodeIntervalCode = hit.code
        this.state.barcodeIntervalMs = hit.ms
        this.markStep('cmd_int')
        return { ok: true, message: `持续识读间隔已设为 ${hit.label}`, rxFrame: this.makeReply(tx, 0x76, [0x01]) }
      }
      case 0x77: {
        // 补光照明设置（实板 protocal.c L419-425：1常亮 / 2无照明 / 3识读时亮，其他报 0xFF）
        const styles: Record<number, { mode: BenchSnapshot['barcodeLightMode']; label: string }> = {
          1: { mode: 'always_on', label: '常亮照明 (0x01)' },
          2: { mode: 'off', label: '无照明 (0x02)' },
          3: { mode: 'on_read', label: '识读时亮 (0x03)' },
        }
        const hit = payload.length === 1 ? styles[payload[0]] : undefined
        if (!hit) {
          return { ok: false, message: '补光模式参数无效：实板仅支持 1(常亮)/2(无照明)/3(识读时亮)', rxFrame: this.makeReply(tx, 0x78, [0xff]) }
        }
        this.state.barcodeLightMode = hit.mode
        this.state.barcodeFillLight = hit.mode === 'always_on'
        this.markStep('cmd_light')
        return { ok: true, message: `条码摄像头补光模式已设为【${hit.label}】`, rxFrame: this.makeReply(tx, 0x78, [0x01]) }
      }
      case 0x79: {
        // 码制选择（实板 protocal.c L450-457：1允许所有码 / 2默认类型 / 3禁止一维码 / 4允许一维码）
        const types: Record<number, { mode: BenchSnapshot['barcodeTypeMode']; en1d: boolean; label: string }> = {
          1: { mode: 'all', en1d: true, label: '允许所有条码 (0x01)' },
          2: { mode: 'default', en1d: true, label: '默认条码类型 (0x02)' },
          3: { mode: 'no_1d', en1d: false, label: '禁止一维码 (0x03)' },
          4: { mode: 'allow_1d', en1d: true, label: '允许一维码 (0x04)' },
        }
        const hit = payload.length === 1 ? types[payload[0]] : undefined
        if (!hit) {
          return { ok: false, message: '码制参数无效：实板仅支持 1(允许所有)/2(默认)/3(禁止一维码)/4(允许一维码)', rxFrame: this.makeReply(tx, 0x7a, [0xff]) }
        }
        this.state.barcodeTypeMode = hit.mode
        this.state.barcodeEnable1D = hit.en1d
        this.state.barcodeEnable2D = true
        this.markStep('cmd_sel')
        return {
          ok: true,
          message: `码制配置已生效：【${hit.label}】（一维码:${hit.en1d ? '允许' : '禁止'} / 二维码:允许）`,
          rxFrame: this.makeReply(tx, 0x7a, [0x01]),
        }
      }
      case 0x7b: {
        // 金额充值 (2B 分)
        if (payload.length !== 2) return { ok: false, message: '充值参数长度须为 2 字节', rxFrame: this.makeReply(tx, 0x7c, [0xff]) }
        const addFen = bytesToUint16(payload, 0)
        this.state.barcodeBalanceFen += addFen
        this.markStep('cmd_topup')
        return {
          ok: true,
          message: `扫码支付账户充值 ¥${(addFen / 100).toFixed(2)} 成功，当前余额 ¥${(this.state.barcodeBalanceFen / 100).toFixed(2)}`,
          rxFrame: this.makeReply(tx, 0x7c, [0x01]),
        }
      }
      case 0x91: {
        // 查询余额 (2B 分)
        this.markStep('cmd_topup')
        return {
          ok: true,
          message: `扫码账户余额查询：¥${(this.state.barcodeBalanceFen / 100).toFixed(2)}`,
          rxFrame: this.makeReply(tx, 0x92, uint16ToBytes(this.state.barcodeBalanceFen)),
          data: { balanceFen: this.state.barcodeBalanceFen },
        }
      }
      case 0x81: {
        // 启动付款命令
        this.state.barcodePayWaiting = true
        this.state.barcodePendingPayFen = 0
        this.markStep('cmd_paystart')
        return { ok: true, message: '收银模块已进入【等待扫描付款码】状态，请将付款码道具对准扫码窗！', rxFrame: this.makeReply(tx, 0x82, [0x01]) }
      }
      case 0x7e:
      case 0x8e:
        // 上位机上传确认 ACK（实板不回帧）
        return { ok: true, message: cmdCode === 0x7e ? '已收到扣费金额确认 ACK (0x0C 0x7E)' : '已收到扫码数据确认 ACK (0x0C 0x8E)' }
      case 0x83: {
        // 下发 6 位支付密码 (6B ASCII；实板 protocal.c L596-611 失败一律回 1B 0xFF，成功回 3B [0x01, 2B 余额])
        const pin = bytesToAscii(payload.slice(0, 6))
        const expectedPin =
          rt.firmwareConfig.rawExtras?.BARCODE_PAY_PIN ??
          String(rt.firmwareConfig.extras.BARCODE_PAY_PIN ?? 123456).padStart(6, '0')
        if (payload.length !== 6) {
          return { ok: false, message: '支付密码长度须为 6 字节 ASCII', rxFrame: this.makeReply(tx, 0x84, [0xff]) }
        }
        if (this.state.barcodePendingPayFen <= 0) {
          return { ok: false, message: '当前无待扣费订单，请先启动付款并扫描付款码。', rxFrame: this.makeReply(tx, 0x84, [0xff]) }
        }
        if (pin !== expectedPin) {
          return { ok: false, message: `支付密码错误！（提示：当前固件配置密码为 ${expectedPin}）`, rxFrame: this.makeReply(tx, 0x84, [0xff]) }
        }
        if (this.state.barcodeBalanceFen < this.state.barcodePendingPayFen) {
          return { ok: false, message: '账户余额不足，扣费失败！', rxFrame: this.makeReply(tx, 0x84, [0xff]) }
        }
        const paid = this.state.barcodePendingPayFen
        this.state.barcodeBalanceFen -= paid
        this.state.barcodePendingPayFen = 0
        this.state.barcodePayWaiting = false
        this.markStep('cmd_pin')
        return {
          ok: true,
          message: `密码验证通过！已扣款 ¥${(paid / 100).toFixed(2)}，剩余余额 ¥${(this.state.barcodeBalanceFen / 100).toFixed(2)}`,
          rxFrame: this.makeReply(tx, 0x84, [0x01, ...uint16ToBytes(this.state.barcodeBalanceFen)]),
        }
      }
      default:
        return { ok: false, message: `条码模块未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  /** 物理动作：将条码/二维码道具放到扫码摄像头窗口前 */
  public triggerBarcodeScan(propId: string): { ok: boolean; message: string } {
    this.state.barcodePresentId = propId
    const prop = this.state.barcodeProps.find((p) => p.id === propId)
    if (!prop) return { ok: false, message: '未知条码道具' }
    if (!this.isModulePowered('barcode') || !this.state.serialOpen) {
      return { ok: false, message: '条码模块未上电或串口未打开，无法上传扫码结果。' }
    }
    const rt = this.state.modules.barcode
    if (!rt.flashed || this.state.hostBaud !== rt.firmwareConfig.baudRate) {
      return { ok: false, message: '条码模块固件未就绪或波特率不匹配。' }
    }
    // 码制过滤校验
    if (prop.kind === '1d' && !this.state.barcodeEnable1D) {
      const msg = `扫码被忽略：一维码识读已被【禁止】(0x0C 0x79 = 03)，未触发数据上传。`
      this.addEvent('warn', msg)
      return { ok: false, message: msg }
    }

    rt.lastTxRxAt = Date.now()
    if (rt.firmwareConfig.beepOnSuccess) rt.lastBeepAt = Date.now()
    this.state.barcodeLastScan = { code: prop.code, kind: prop.kind, time: nowTimeStr() }
    this.markStep('cmd_scan')

    const commType = this.state.busMode === 'RS485' ? COMM_TYPE_RS485 : COMM_TYPE_RS232
    // 主动上传 0x0C 0x8D（实板 protocal.c L191 rand = 0x00）
    const uploadFrame = buildFrame({
      commType,
      cmdType: CMD_TYPE_DOWN_DIRECT,
      random: 0x00,
      localId: rt.firmwareConfig.rs485Addr,
      targetId: HOST_ADDR,
      cmdCategory: 0x0c,
      cmdCode: 0x8d,
      payload: asciiToBytes(prop.code),
    })
    this.recordProtocol('UPLOAD', uploadFrame, `条码模块主动上传 [${prop.kind === '1d' ? '一维码' : '二维码'}]：${prop.code}`, true)

    // 实板 protocal.c L198-209：解析 ftpay-DDDD 4 位十进制金额（如 ftpay-0100 -> 100 = 0x00 0x64，rand = 0x00）
    const payMatch = prop.code.match(/^ftpay-(\d{4})$/)
    const parsedPayFen = payMatch ? Number.parseInt(payMatch[1], 10) : (prop.payAmountFen ?? 0)
    if (this.state.barcodePayWaiting && parsedPayFen > 0) {
      this.state.barcodePendingPayFen = parsedPayFen
      const payFrame = buildFrame({
        commType,
        cmdType: CMD_TYPE_DOWN_DIRECT,
        random: 0x00,
        localId: rt.firmwareConfig.rs485Addr,
        targetId: HOST_ADDR,
        cmdCategory: 0x0c,
        cmdCode: 0x7d,
        payload: uint16ToBytes(parsedPayFen),
      })
      this.recordProtocol('UPLOAD', payFrame, `上传待扣费金额：${parsedPayFen} 分 (¥${(parsedPayFen / 100).toFixed(2)})，等待下发支付密码`, true)
      const msg = `已扫描付款码 ${prop.code}（待付 ¥${(parsedPayFen / 100).toFixed(2)} / 0x${parsedPayFen.toString(16).toUpperCase().padStart(4, '0')}），请输入 6 位密码确认支付！`
      this.addEvent('ok', msg)
      return { ok: true, message: msg }
    }

    const msg = `扫码成功：识别到 ${prop.kind === '1d' ? '一维码' : '二维码'} [${prop.code}]`
    this.addEvent('ok', msg)
    return { ok: true, message: msg }
  }

  // ============ 4.6 智能指纹识别模块状态机 ============

  private getPresentFinger(): FingerProp | null {
    return this.state.fingerProps.find((f) => f.id === this.state.fingerPresentId) ?? null
  }

  private handleFingerprint(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.fingerprint
    const { cmdCategory, cmdCode, payload } = tx
    if (cmdCategory !== 0x0c) return { ok: false, message: `指纹模块不支持指令类 0x${toHexByte(cmdCategory)}` }

    switch (cmdCode) {
      case 0x57: {
        // 录入图像（实板 protocal.c 失败统一回 0xFF）
        const finger = this.getPresentFinger()
        if (!finger) {
          this.state.fpImageCaptured = false
          return { ok: false, message: '采图失败：光学窗口未检测到手指按压，请先在道具栏选择手指！', rxFrame: this.makeReply(tx, 0x58, [0xff]) }
        }
        this.state.fpImageCaptured = true
        this.markStep('cmd_enroll1')
        return { ok: true, message: `光学指纹图像采集成功（当前按压：${finger.owner}）`, rxFrame: this.makeReply(tx, 0x58, [0x01]) }
      }
      case 0x59: {
        // 图像生成特征 [bufId: 1 或 2]
        const bufId = payload[0] === 0x02 ? 2 : 1
        const finger = this.getPresentFinger()
        if (!this.state.fpImageCaptured || !finger) {
          return { ok: false, message: '生成特征失败：请先执行【录入图像】(0x0C 0x57)！', rxFrame: this.makeReply(tx, 0x5a, [0xff]) }
        }
        if (bufId === 1) this.state.fpCharBuf1 = finger.sig
        else this.state.fpCharBuf2 = finger.sig
        this.state.fpImageCaptured = false
        this.markStep(bufId === 1 ? 'cmd_enroll1' : 'cmd_enroll2')
        return { ok: true, message: `已提取指纹特征并存入 CharBuffer${bufId}`, rxFrame: this.makeReply(tx, 0x5a, [0x01]) }
      }
      case 0x61: {
        // 合并特征生成模板（实板失败统一回 0xFF）
        if (!this.state.fpCharBuf1 || !this.state.fpCharBuf2) {
          return { ok: false, message: '生成模板失败：需先完成 2 次采图并分别生成 CharBuffer1 与 CharBuffer2！', rxFrame: this.makeReply(tx, 0x62, [0xff]) }
        }
        if (this.state.fpCharBuf1 !== this.state.fpCharBuf2) {
          return { ok: false, message: '特征合并失败：两次按压的不是同一枚手指，无法合成模板！', rxFrame: this.makeReply(tx, 0x62, [0xff]) }
        }
        this.state.fpMergedTemplate = this.state.fpCharBuf1
        this.markStep('cmd_enroll2')
        return { ok: true, message: '双特征校验一致，已成功合并生成指纹模板！', rxFrame: this.makeReply(tx, 0x62, [0x01]) }
      }
      case 0x63: {
        // 存储模板 [bufId, pageHi, pageLo]
        const pageId = bytesToUint16(payload, 1)
        if (!this.state.fpMergedTemplate) {
          return { ok: false, message: '存储失败：尚未生成合并模板，请先执行【生成模板】(0x0C 0x61)！', rxFrame: this.makeReply(tx, 0x64, [0xff]) }
        }
        const matchedProp = this.state.fingerProps.find((f) => f.sig === this.state.fpMergedTemplate)
        this.state.fpDatabase[pageId] = { owner: matchedProp?.owner ?? `用户#${pageId}`, sig: this.state.fpMergedTemplate }
        this.state.fpCharBuf1 = null
        this.state.fpCharBuf2 = null
        this.state.fpMergedTemplate = null
        this.markStep('cmd_enroll2')
        return { ok: true, message: `指纹模板已永久存储至 Flash 页号 #${pageId}（${this.state.fpDatabase[pageId].owner}）`, rxFrame: this.makeReply(tx, 0x64, [0x01]) }
      }
      case 0x69: {
        // 删除指定模板 [pageHi, pageLo, countHi, countLo]
        const pageId = bytesToUint16(payload, 0)
        const count = Math.max(1, bytesToUint16(payload, 2))
        for (let p = pageId; p < pageId + count; p++) delete this.state.fpDatabase[p]
        this.markStep('cmd_del')
        return { ok: true, message: `已删除页号 #${pageId}（共 ${count} 条）指纹模板`, rxFrame: this.makeReply(tx, 0x6a, [0x01]) }
      }
      case 0x6d: {
        // 清空指纹库
        this.state.fpDatabase = {}
        this.markStep('cmd_del')
        return { ok: true, message: '指纹模块 Flash 模板库已全部清空', rxFrame: this.makeReply(tx, 0x6e, [0x01]) }
      }
      case 0x5d: {
        // 搜索指纹 [bufId, startHi, startLo, numHi, numLo]
        const bufId = payload[0] === 0x02 ? 2 : 1
        const startPage = bytesToUint16(payload, 1)
        const count = bytesToUint16(payload, 3)
        const sig = bufId === 1 ? this.state.fpCharBuf1 : this.state.fpCharBuf2
        if (!sig) {
          return { ok: false, message: `搜索失败：CharBuffer${bufId} 为空，请先录入图像并生成特征！`, rxFrame: this.makeReply(tx, 0x5e, [0xff, 0, 0]) }
        }
        const scoreMin = rt.firmwareConfig.extras.FINGER_SCORE_MIN ?? 60
        for (const [k, rec] of Object.entries(this.state.fpDatabase)) {
          const page = Number(k)
          if (page >= startPage && page < startPage + count && rec.sig === sig) {
            const score = 128
            if (score >= scoreMin) {
              this.markStep('cmd_verify')
              return {
                ok: true,
                message: `指纹匹配成功！命中页号 #${page}（${rec.owner}），比对得分 ${score} ≥ 阈值 ${scoreMin}`,
                rxFrame: this.makeReply(tx, 0x5e, [0x01, ...uint16ToBytes(page)]),
                data: { matched: true, page, owner: rec.owner, score },
              }
            }
          }
        }
        this.markStep('cmd_compare')
        return {
          ok: false,
          message: '指纹库未找到匹配模板（比对失败 / 陌生指纹）',
          rxFrame: this.makeReply(tx, 0x5e, [0xff, 0x00, 0x00]),
          data: { matched: false },
        }
      }
      default:
        return { ok: false, message: `指纹模块未实现指令 0x0C 0x${toHexByte(cmdCode)}` }
    }
  }

  // ============ 4.7 步进电机联动执行模块 (00 00 02 0B) ============

  private handleStepperMotor(tx: ProtocolFrame): CommandExecutionResult {
    const rt = this.state.modules.stepperMotor
    if (tx.cmdCategory === 0x06 && tx.cmdCode === 0x59) {
      const dir = payloadByte(tx.payload, 0)
      const angle = bytesToUint16(tx.payload, 1) || (rt.firmwareConfig.extras.LOCK_OPEN_ANGLE_DEG ?? 90)
      this.state.stepperAngleDeg = dir === 0x01 ? angle : 0
      this.state.stepperLastAction = dir === 0x01 ? `正转 ${angle}° (开门/抬杆)` : `反转复位 (0° 落杆/上锁)`
      return {
        ok: true,
        message: `步进电机执行完成：${this.state.stepperLastAction}`,
        rxFrame: this.makeReply(tx, 0x5a, [dir, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0]),
      }
    }
    return { ok: false, message: `步进电机模块未实现指令 0x${toHexByte(tx.cmdCategory)} 0x${toHexByte(tx.cmdCode)}` }
  }

  /** 辅助：触发道闸/门锁执行器（支持 2号箱 00:02:0B 步进 0x59 / PWM舵机 0x51 / 双联动 或 00:02:04 电插锁 0x4D） */
  public triggerGateActuator(
    open: boolean,
    mode: GateActuatorMode = this.state.gateActuatorMode ?? 'both',
    contextLabel?: string,
  ): CommandExecutionResult {
    if (this.bridge?.onTriggerGate) {
      const bridged = this.bridge.onTriggerGate(open, mode, contextLabel)
      if (bridged) return bridged
    }
    const angle = this.state.modules.stepperMotor.firmwareConfig.extras.LOCK_OPEN_ANGLE_DEG ?? 90
    if (!this.findModuleSlot('stepperMotor')) {
      this.state.stepperAngleDeg = open ? angle : 0
      this.state.stepperLastAction = open ? `软件模拟抬杆 (${angle}°)` : '软件模拟落杆 (0°)'
      return { ok: true, message: '（未装 2号箱执行器模块 02:0B，已仅同步场景动画；装入左侧小槽可发真实 0x06 0x59/0x51 帧）' }
    }
    return this.sendCommand('stepperMotor', 0x06, 0x59, [open ? 0x01 : 0x02, ...uint16ToBytes(angle), 0, 0, 0, 0, 0, 0, 0, 0])
  }

  /** 兼容旧调用：触发道闸/门锁动作 */
  public triggerStepperGate(open: boolean, contextLabel?: string): CommandExecutionResult {
    return this.triggerGateActuator(open, this.state.gateActuatorMode ?? 'both', contextLabel)
  }

  /** 跨箱报警：优先调用 2号箱 I/O 交互模块 (00:02:05) 0x06 0x5B 声光报警，未装时回退读卡器板载蜂鸣器 0x06 0x2D */
  public triggerAlarmFeedback(turnOn: boolean, fallbackMod: ModuleId, contextLabel?: string): CommandExecutionResult {
    if (this.bridge?.onTriggerExternalAlarm) {
      const ext = this.bridge.onTriggerExternalAlarm(turnOn, contextLabel)
      if (ext) return ext
    }
    if (!turnOn) {
      return { ok: true, message: '报警提示已静音' }
    }
    return this.sendCommand(fallbackMod, 0x06, 0x2d, [0x01, 0, 0, 0, 0, 0, 0, 0, 0])
  }

  /** 跨箱显示联动：若装有 2号箱显示扩展板 (00:02:06)，同步刷新数码管与 OLED */
  public syncDisplayFeedback(info: { digits?: [number, number]; oledText?: string }) {
    this.bridge?.onSyncExternalDisplay?.(info)
  }
}

function payloadByte(arr: number[], i: number): number {
  return arr[i] ?? 0
}

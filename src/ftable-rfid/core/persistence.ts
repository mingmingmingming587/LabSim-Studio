/**
 * 浏览器本地持久化（localStorage 自动存档）与安全水合恢复
 */

import { CHAPTERS, EXPERIMENTS, MODULES, SLOTS, type ChapterId, type ModuleId } from './catalog.ts'
import { createDefaultFirmwareConfig } from './firmware.ts'
import { annotateFrame, parseFrame } from './protocol.ts'
import { createInitialBenchState, type BenchSnapshot, type ProtocolLogEntry } from './simulator.ts'

export const STORAGE_KEY = 'seaiot-ftable-rfid-sim-v1'

export interface PersistedUiState {
  activeChapter: ChapterId
  activeExpId: string
  rightTab: 'host' | 'protocol' | 'flasher' | 'guide'
  flasherModule: ModuleId
}

export function createDefaultUiState(): PersistedUiState {
  return {
    activeChapter: 'lf125k',
    activeExpId: 'lf-1',
    rightTab: 'host',
    flasherModule: 'lf125k',
  }
}

export function serializeWorkspace(bench: BenchSnapshot, ui: PersistedUiState): string {
  const slimLogs = bench.protocolLogs.slice(0, 40).map((entry) => ({
    id: entry.id,
    timestamp: entry.timestamp,
    direction: entry.direction,
    hex: entry.hex,
    cmdName: entry.cmdName,
    summary: entry.summary,
    ok: entry.ok,
  }))
  const slimEvents = bench.eventLogs.slice(0, 40)

  const payload = {
    version: 1,
    savedAt: Date.now(),
    ui,
    bench: {
      ...bench,
      // 保留动态字段的纯 JSON 快照，过滤高频瞬时时间戳与 Uint8Array
      protocolLogs: slimLogs,
      eventLogs: slimEvents,
    },
  }
  return JSON.stringify(payload)
}

export function hydrateWorkspace(rawJson: string): { bench: BenchSnapshot; ui: PersistedUiState } | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      version?: number
      ui?: Partial<PersistedUiState>
      bench?: Partial<BenchSnapshot>
    }
    if (!parsed || parsed.version !== 1 || !parsed.bench || typeof parsed.bench !== 'object') {
      return null
    }

    const fresh = createInitialBenchState()
    const saved = parsed.bench

    // 基础标量与对象字段合并
    if (typeof saved.power === 'boolean') fresh.power = saved.power
    if (saved.busMode === 'RS485' || saved.busMode === 'RS232') fresh.busMode = saved.busMode
    if (typeof saved.comPort === 'string') fresh.comPort = saved.comPort
    if (typeof saved.hostBaud === 'number') fresh.hostBaud = saved.hostBaud
    if (typeof saved.serialOpen === 'boolean') fresh.serialOpen = saved.serialOpen
    if (typeof saved.jlinkAttachedSlot === 'string' || saved.jlinkAttachedSlot === null) {
      fresh.jlinkAttachedSlot = saved.jlinkAttachedSlot
    }

    // 校验并恢复槽位（确保符合机械尺寸规则）
    if (saved.slots && typeof saved.slots === 'object') {
      for (const slot of SLOTS) {
        const candidate = (saved.slots as Record<string, unknown>)[slot.id]
        if (typeof candidate === 'string' && candidate in MODULES) {
          const modId = candidate as ModuleId
          if (MODULES[modId].slotSize === slot.size) {
            fresh.slots[slot.id] = modId
          }
        }
      }
      if (fresh.jlinkAttachedSlot && !fresh.slots[fresh.jlinkAttachedSlot]) {
        fresh.jlinkAttachedSlot = null
      }
    }

    // 恢复 8 个模块的固件源码与编译配置
    if (saved.modules && typeof saved.modules === 'object') {
      for (const modId of Object.keys(MODULES) as ModuleId[]) {
        const sm = (saved.modules as Record<string, Partial<BenchSnapshot['modules'][ModuleId]>>)[modId]
        if (!sm) continue
        const target = fresh.modules[modId]
        if (typeof sm.flashed === 'boolean') target.flashed = sm.flashed
        if (typeof sm.isCustomFirmware === 'boolean') target.isCustomFirmware = sm.isCustomFirmware
        if (typeof sm.firmwareVersion === 'string') target.firmwareVersion = sm.firmwareVersion
        if (typeof sm.firmwareCode === 'string') target.firmwareCode = sm.firmwareCode
        if (typeof sm.antennaOn === 'boolean') target.antennaOn = fresh.power ? sm.antennaOn : false
        if (typeof sm.flashCount === 'number') target.flashCount = sm.flashCount
        if (sm.firmwareConfig && typeof sm.firmwareConfig === 'object') {
          const defCfg = createDefaultFirmwareConfig(modId)
          target.firmwareConfig = {
            rs485Addr:
              Array.isArray(sm.firmwareConfig.rs485Addr) && sm.firmwareConfig.rs485Addr.length === 4
                ? (sm.firmwareConfig.rs485Addr as [number, number, number, number])
                : defCfg.rs485Addr,
            baudRate: typeof sm.firmwareConfig.baudRate === 'number' ? sm.firmwareConfig.baudRate : defCfg.baudRate,
            beepOnSuccess:
              typeof sm.firmwareConfig.beepOnSuccess === 'boolean' ? sm.firmwareConfig.beepOnSuccess : defCfg.beepOnSuccess,
            antennaAutoOn:
              typeof sm.firmwareConfig.antennaAutoOn === 'boolean' ? sm.firmwareConfig.antennaAutoOn : defCfg.antennaAutoOn,
            extras:
              sm.firmwareConfig.extras && typeof sm.firmwareConfig.extras === 'object'
                ? { ...defCfg.extras, ...sm.firmwareConfig.extras }
                : defCfg.extras,
            rawExtras:
              sm.firmwareConfig.rawExtras && typeof sm.firmwareConfig.rawExtras === 'object'
                ? { ...defCfg.rawExtras, ...sm.firmwareConfig.rawExtras }
                : defCfg.rawExtras,
          }
        }
      }
    }

    // 恢复各系列卡片、标签、业务状态与进度
    const copyKeys: (keyof BenchSnapshot)[] = [
      'lfCards',
      'lfPresentCardId',
      'lfGateWhitelist',
      'lfGateStatus',
      'hfProtocol',
      'hfM1Cards',
      'hf15693Tags',
      'hfPresentIds',
      'hfParkingActive',
      'hfParkingBarrier',
      'hfLastFeeYuan',
      'uhfRegion',
      'uhfFreqBytes',
      'uhfPowerDbm',
      'uhfTags',
      'uhfPresentTagIds',
      'uhfInventoryStats',
      'uhfEtcAccounts',
      'uhfEtcGate',
      'rf24gReaderId',
      'rf24gReaderChannel',
      'rf24gReaderRate',
      'rf24gReaderPower',
      'rf24gTagPowerSource',
      'rf24gTagBatterySwitch',
      'rf24gTagId',
      'rf24gTagChannel',
      'rf24gTagRate',
      'rf24gTagPower',
      'rf24gTagEeprom',
      'rf24gTagLedOn',
      'rf24gTagBuzzerOn',
      'rf24gDiscoveredTags',
      'barcodePresentId',
      'barcodeReadMode',
      'barcodeIntervalCode',
      'barcodeIntervalMs',
      'barcodeLightMode',
      'barcodeFillLight',
      'barcodeTypeMode',
      'barcodeEnable1D',
      'barcodeEnable2D',
      'barcodeBalanceFen',
      'barcodePayWaiting',
      'barcodePendingPayFen',
      'barcodeLastScan',
      'fingerPresentId',
      'fpImageCaptured',
      'fpCharBuf1',
      'fpCharBuf2',
      'fpMergedTemplate',
      'fpDatabase',
      'fpLockState',
      'fpFailStreak',
      'stepperAngleDeg',
      'stepperLastAction',
      'completedSteps',
      'completedChallenges',
      'eventLogs',
    ]

    const mutableFresh = fresh as unknown as Record<string, unknown>
    const savedRecord = saved as unknown as Record<string, unknown>
    for (const k of copyKeys) {
      if (savedRecord[k] !== undefined) {
        mutableFresh[k] = savedRecord[k]
      }
    }

    // 兼容旧版存档字段平滑迁移
    for (const card of fresh.lfCards) {
      if (typeof card.em4100Mode !== 'boolean') {
        card.em4100Mode = card.readOnly
      }
    }
    const legacyRegion = fresh.uhfRegion as unknown as string
    if (legacyRegion === 'CN') fresh.uhfRegion = 'CN920'
    else if (legacyRegion === 'US') fresh.uhfRegion = 'CN840'
    for (const tag of fresh.uhfTags) {
      tag.locks = {
        kill: Boolean(tag.locks?.kill),
        access: Boolean(tag.locks?.access),
        epc: Boolean(tag.locks?.epc),
        tid: Boolean(tag.locks?.tid),
        user: Boolean(tag.locks?.user),
      }
    }
    if (fresh.rf24gReaderChannel > 60) fresh.rf24gReaderChannel = 55
    if (fresh.rf24gTagChannel > 60) fresh.rf24gTagChannel = 55
    if (fresh.rf24gReaderRate < 1 || fresh.rf24gReaderRate > 3) fresh.rf24gReaderRate = 1
    if (fresh.rf24gTagRate < 1 || fresh.rf24gTagRate > 3) fresh.rf24gTagRate = 1
    if (fresh.rf24gReaderPower < 1 || fresh.rf24gReaderPower > 4) fresh.rf24gReaderPower = 1
    if (fresh.rf24gTagPower < 1 || fresh.rf24gTagPower > 4) fresh.rf24gTagPower = 1
    if (fresh.barcodeReadMode === ('trigger' as unknown) || fresh.barcodeReadMode === ('command' as unknown)) {
      fresh.barcodeReadMode = 'sense'
    }
    if (![1, 2, 3, 4].includes(fresh.barcodeIntervalCode)) fresh.barcodeIntervalCode = 2
    if (!['always_on', 'off', 'on_read'].includes(fresh.barcodeLightMode)) {
      fresh.barcodeLightMode = fresh.barcodeFillLight ? 'always_on' : 'off'
    }
    if (!['all', 'default', 'no_1d', 'allow_1d'].includes(fresh.barcodeTypeMode)) {
      fresh.barcodeTypeMode = fresh.barcodeEnable1D ? 'all' : 'no_1d'
    }
    if (saved.gateActuatorMode && ['stepper', 'servo', 'both', 'magnet'].includes(saved.gateActuatorMode)) {
      fresh.gateActuatorMode = saved.gateActuatorMode
    }

    // 恢复协议流水（重建 frame 与字节拆解视图）
    if (Array.isArray(saved.protocolLogs)) {
      fresh.protocolLogs = saved.protocolLogs.slice(0, 40).map((rawEntry) => {
        const entry: ProtocolLogEntry = {
          id: typeof rawEntry.id === 'number' ? rawEntry.id : Date.now(),
          timestamp: typeof rawEntry.timestamp === 'string' ? rawEntry.timestamp : '',
          direction: rawEntry.direction ?? 'TX',
          hex: typeof rawEntry.hex === 'string' ? rawEntry.hex : '',
          cmdName: typeof rawEntry.cmdName === 'string' ? rawEntry.cmdName : '',
          summary: typeof rawEntry.summary === 'string' ? rawEntry.summary : '',
          ok: Boolean(rawEntry.ok),
        }
        if (entry.hex) {
          const parsedFrame = parseFrame(entry.hex)
          if (parsedFrame.ok) {
            entry.frame = parsedFrame.frame
            entry.segments = annotateFrame(parsedFrame.frame)
          }
        }
        return entry
      })
    }

    // 校验并恢复 UI 状态
    const ui = createDefaultUiState()
    if (parsed.ui && typeof parsed.ui === 'object') {
      if (parsed.ui.activeChapter && CHAPTERS.some((c) => c.id === parsed.ui!.activeChapter)) {
        ui.activeChapter = parsed.ui.activeChapter
      }
      if (parsed.ui.activeExpId && EXPERIMENTS.some((e) => e.id === parsed.ui!.activeExpId)) {
        ui.activeExpId = parsed.ui.activeExpId
      }
      if (parsed.ui.rightTab && ['host', 'protocol', 'flasher', 'guide'].includes(parsed.ui.rightTab)) {
        ui.rightTab = parsed.ui.rightTab
      }
      if (parsed.ui.flasherModule && parsed.ui.flasherModule in MODULES) {
        ui.flasherModule = parsed.ui.flasherModule
      }
    }

    return { bench: fresh, ui }
  } catch {
    return null
  }
}

export function loadSavedWorkspace(): { bench: BenchSnapshot; ui: PersistedUiState } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return hydrateWorkspace(raw)
  } catch {
    return null
  }
}

export function saveWorkspace(bench: BenchSnapshot, ui: PersistedUiState): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false
    window.localStorage.setItem(STORAGE_KEY, serializeWorkspace(bench, ui))
    return true
  } catch {
    return false
  }
}

export function clearSavedWorkspace(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore storage access errors
  }
}

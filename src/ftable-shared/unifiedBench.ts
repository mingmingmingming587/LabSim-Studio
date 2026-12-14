/**
 * F-table 统一物理底座与跨箱协同仿真中枢（1号 ZigBee + 2号 传感执行 + 3号 RFID 识别）
 * - 维护唯一一套 8 槽位底座（SL01T~SL06T 小槽 + SL07T~SL08T 大槽）、电源开关、串口参数与调试线
 * - 支持同一底座自由混装三箱 22 块实体板卡，且切换科目不清空已装硬件
 * - 实现真实的跨箱 RS485 寻址调用（3号箱综合实验真实调用 2号箱执行器舵机/步进/开关/I/O报警/显示板；1号箱协调器可无线中继控制同台板卡）
 */
import { reactive } from 'vue'
import { SLOTS, type SlotId } from './platform.ts'
import { getExperimentById as getRfidExpById, MODULES as RFID_MODULES, type ModuleId as RfidModId } from '../ftable-rfid/core/catalog.ts'
import { createDefaultUiState, hydrateWorkspace, serializeWorkspace, type PersistedUiState } from '../ftable-rfid/core/persistence.ts'
import { addrEquals, buildFrame, bytesToHex, COMM_TYPE_RS232, COMM_TYPE_RS485, parseFrame, toHexByte, type ProtocolFrame } from '../ftable-rfid/core/protocol.ts'
import { FTableSimulator, createInitialBenchState, type CommandExecutionResult, type GateActuatorMode } from '../ftable-rfid/core/simulator.ts'
import { SENSOR_EXPERIMENTS, SENSOR_MODULES, type SensorModId } from '../ftable-sensor/core/catalog.ts'
import { loadSensorSnapshot } from '../ftable-sensor/core/persistence.ts'
import { createSensorSimulator, createInitialSensorSnapshot, type SensorActionResult, type SensorBenchSnapshot } from '../ftable-sensor/core/simulator.ts'
import { ZB_EXPERIMENTS, ZB_MODULES, type ZbNodeId } from '../ftable-zigbee/core/catalog.ts'
import { loadZbSnapshot } from '../ftable-zigbee/core/persistence.ts'
import { buildFrame as buildZbFrame } from '../ftable-zigbee/core/protocol.ts'
import { createZbSimulator, createInitialZbSnapshot, type ZbActionResult, type ZbBenchSnapshot } from '../ftable-zigbee/core/simulator.ts'
import type { Course } from '../simulation.ts'
import { ALL_UNIFIED_MODULE_IDS, UNIFIED_MODULES, fromRfidId, fromSensorId, fromZbId, type UnifiedModuleId } from './unifiedCatalog.ts'

export const UNIFIED_STORAGE_KEY = 'labsim_ftable_unified_v2'

export interface UnifiedChassisState {
  activeCourse: Course
  power: boolean
  busMode: 'RS485' | 'RS232'
  comPort: string
  hostBaud: number
  serialOpen: boolean
  debuggerAttachedSlot: SlotId | null
  slots: Record<SlotId, UnifiedModuleId | null>
  rfidUi: PersistedUiState
  pendingFlasherTarget: { course: Course; targetId: string; mode?: 'compiler' | 'real' | 'challenge' | 'quick' } | null
  notifyTick: number
  lastToast: { level: 'ok' | 'warn' | 'error' | 'info'; message: string } | null
}

function makeEmptyUnifiedSlots(): Record<SlotId, UnifiedModuleId | null> {
  const out = {} as Record<SlotId, UnifiedModuleId | null>
  for (const s of SLOTS) out[s.id] = null
  return out
}

export function createUnifiedBench(options?: { disableStorage?: boolean }) {
  // 从持久化恢复（优先 v2 统一存档，兼容迁移原有三箱 v1 独立存档）
  let restoredCourse: Course = 'rfid'
  let restoredRfidUi = createDefaultUiState()
  let restoredRfidBench = createInitialBenchState()
  let restoredSensorBench = createInitialSensorSnapshot()
  let restoredZbBench = createInitialZbSnapshot()
  let restoredSlots = makeEmptyUnifiedSlots()
  let restoredPower = false
  let restoredBusMode: 'RS485' | 'RS232' = 'RS485'
  let restoredComPort = 'COM3'
  let restoredHostBaud = 57600
  let restoredSerialOpen = false
  let restoredDebugger: SlotId | null = null
  let hasSavedState = false

  if (!options?.disableStorage && typeof window !== 'undefined' && window.localStorage) {
    try {
      const rawUnified = window.localStorage.getItem(UNIFIED_STORAGE_KEY)
      if (rawUnified) {
        const parsed = JSON.parse(rawUnified) as {
          version?: number
          activeCourse?: Course
          chassis?: {
            power?: boolean
            busMode?: 'RS485' | 'RS232'
            comPort?: string
            hostBaud?: number
            serialOpen?: boolean
            debuggerAttachedSlot?: SlotId | null
            slots?: Record<string, unknown>
          }
          rfidJson?: string
          sensor?: Partial<SensorBenchSnapshot>
          zigbee?: Partial<ZbBenchSnapshot>
        }
        if (parsed && parsed.version === 2) {
          hasSavedState = true
          if (parsed.activeCourse === 'zigbee' || parsed.activeCourse === 'sensor' || parsed.activeCourse === 'rfid') {
            restoredCourse = parsed.activeCourse
          }
          if (parsed.rfidJson) {
            const rf = hydrateWorkspace(parsed.rfidJson)
            if (rf) {
              restoredRfidBench = rf.bench
              restoredRfidUi = rf.ui
            }
          }
          if (parsed.sensor && typeof parsed.sensor === 'object') {
            if (parsed.sensor.env) Object.assign(restoredSensorBench.env, parsed.sensor.env)
            if (parsed.sensor.act) Object.assign(restoredSensorBench.act, parsed.sensor.act)
            if (typeof parsed.sensor.activeExperimentId === 'string') {
              restoredSensorBench.activeExperimentId = parsed.sensor.activeExperimentId
            }
            if (typeof parsed.sensor.thermostatAutoEnabled === 'boolean') {
              restoredSensorBench.thermostatAutoEnabled = parsed.sensor.thermostatAutoEnabled
            }
            if (typeof parsed.sensor.radarAutoEnabled === 'boolean') {
              restoredSensorBench.radarAutoEnabled = parsed.sensor.radarAutoEnabled
            }
            if (Array.isArray(parsed.sensor.telemetryHistory)) {
              restoredSensorBench.telemetryHistory = parsed.sensor.telemetryHistory.slice(-36)
            }
            if (Array.isArray(parsed.sensor.packetLogs)) restoredSensorBench.packetLogs = parsed.sensor.packetLogs.slice(0, 40)
            if (Array.isArray(parsed.sensor.eventLogs)) restoredSensorBench.eventLogs = parsed.sensor.eventLogs.slice(0, 40)
            if (parsed.sensor.completedSteps) restoredSensorBench.completedSteps = parsed.sensor.completedSteps
            if (parsed.sensor.completedChallenges) restoredSensorBench.completedChallenges = parsed.sensor.completedChallenges
            if (parsed.sensor.modules) {
              for (const id of Object.keys(SENSOR_MODULES) as SensorModId[]) {
                if (parsed.sensor.modules[id]) Object.assign(restoredSensorBench.modules[id], parsed.sensor.modules[id])
              }
            }
          }
          if (parsed.zigbee && typeof parsed.zigbee === 'object') {
            if (typeof parsed.zigbee.activeExperimentId === 'string') {
              restoredZbBench.activeExperimentId = parsed.zigbee.activeExperimentId
            }
            if (parsed.zigbee.topologyMode === 'star' || parsed.zigbee.topologyMode === 'tree') {
              restoredZbBench.topologyMode = parsed.zigbee.topologyMode
            }
            if (typeof parsed.zigbee.envTempC === 'number') restoredZbBench.envTempC = parsed.zigbee.envTempC
            if (typeof parsed.zigbee.envHumiPct === 'number') restoredZbBench.envHumiPct = parsed.zigbee.envHumiPct
            if (typeof parsed.zigbee.envLux === 'number') restoredZbBench.envLux = parsed.zigbee.envLux
            if (typeof parsed.zigbee.envRain === 'boolean') restoredZbBench.envRain = parsed.zigbee.envRain
            if (Array.isArray(parsed.zigbee.bindings)) restoredZbBench.bindings = parsed.zigbee.bindings
            if (Array.isArray(parsed.zigbee.faultyNodeIds)) restoredZbBench.faultyNodeIds = parsed.zigbee.faultyNodeIds
            if (Array.isArray(parsed.zigbee.serialUartLines)) restoredZbBench.serialUartLines = parsed.zigbee.serialUartLines.slice(0, 40)
            if (Array.isArray(parsed.zigbee.packetLogs)) restoredZbBench.packetLogs = parsed.zigbee.packetLogs.slice(0, 40)
            if (Array.isArray(parsed.zigbee.eventLogs)) restoredZbBench.eventLogs = parsed.zigbee.eventLogs.slice(0, 40)
            if (parsed.zigbee.completedSteps) restoredZbBench.completedSteps = parsed.zigbee.completedSteps
            if (parsed.zigbee.completedChallenges) restoredZbBench.completedChallenges = parsed.zigbee.completedChallenges
            if (parsed.zigbee.nodes) {
              for (const id of Object.keys(ZB_MODULES) as ZbNodeId[]) {
                if (parsed.zigbee.nodes[id]) Object.assign(restoredZbBench.nodes[id], parsed.zigbee.nodes[id])
              }
            }
          }
          const ch = parsed.chassis
          if (ch) {
            if (typeof ch.power === 'boolean') restoredPower = ch.power
            if (ch.busMode === 'RS485' || ch.busMode === 'RS232') restoredBusMode = ch.busMode
            if (typeof ch.comPort === 'string') restoredComPort = ch.comPort
            if (typeof ch.hostBaud === 'number') restoredHostBaud = ch.hostBaud
            if (typeof ch.serialOpen === 'boolean') restoredSerialOpen = ch.serialOpen
            if (ch.debuggerAttachedSlot && SLOTS.some((s) => s.id === ch.debuggerAttachedSlot)) {
              restoredDebugger = ch.debuggerAttachedSlot
            }
            if (ch.slots && typeof ch.slots === 'object') {
              for (const s of SLOTS) {
                const cand = ch.slots[s.id]
                if (typeof cand === 'string' && cand in UNIFIED_MODULES) {
                  const uSpec = UNIFIED_MODULES[cand as UnifiedModuleId]
                  if (uSpec.slotSize === s.size) restoredSlots[s.id] = uSpec.id
                }
              }
            }
          }
        }
      } else {
        // 迁移旧版独立存档中的模块与进度（优先取 RFID 存档为初版槽位）
        const legRfidRaw = window.localStorage.getItem('seaiot-ftable-rfid-sim-v1')
        const legRfid = legRfidRaw ? hydrateWorkspace(legRfidRaw) : null
        const legSensor = loadSensorSnapshot()
        const legZb = loadZbSnapshot()
        if (legRfid || legSensor || legZb) {
          hasSavedState = true
          if (legRfid) {
            restoredRfidBench = legRfid.bench
            restoredRfidUi = legRfid.ui
            restoredPower = legRfid.bench.power
            restoredBusMode = legRfid.bench.busMode
            restoredComPort = legRfid.bench.comPort
            restoredHostBaud = legRfid.bench.hostBaud
            restoredSerialOpen = legRfid.bench.serialOpen
            for (const s of SLOTS) {
              const mid = legRfid.bench.slots[s.id]
              if (mid && mid in RFID_MODULES) restoredSlots[s.id] = fromRfidId(mid)
            }
          }
          if (legSensor) restoredSensorBench = legSensor
          if (legZb) restoredZbBench = legZb
        }
      }
    } catch {
      // ignore invalid saved state
    }
  }

  const chassis = reactive<UnifiedChassisState>({
    activeCourse: restoredCourse,
    power: restoredPower,
    busMode: restoredBusMode,
    comPort: restoredComPort,
    hostBaud: restoredHostBaud,
    serialOpen: restoredSerialOpen,
    debuggerAttachedSlot: restoredDebugger,
    slots: restoredSlots,
    rfidUi: restoredRfidUi,
    pendingFlasherTarget: null,
    notifyTick: 0,
    lastToast: null,
  })

  const rfidSim = new FTableSimulator(restoredRfidBench)
  const sensorSim = createSensorSimulator(restoredSensorBench)
  const zbSim = createZbSimulator(restoredZbBench)

  let syncing = false

  function emitToast(level: 'ok' | 'warn' | 'error' | 'info', message: string) {
    chassis.lastToast = { level, message }
    chassis.notifyTick++
  }

  function getInstalledSlot(uId: UnifiedModuleId): SlotId | null {
    for (const s of SLOTS) {
      if (chassis.slots[s.id] === uId) return s.id
    }
    return null
  }

  /** 将唯一底座状态投影到三个子仿真器中（确保硬件视图与总线判断完全一致） */
  function syncAllSubStates() {
    if (syncing) return
    syncing = true
    try {
      rfidSim.state.power = chassis.power
      rfidSim.state.busMode = chassis.busMode
      rfidSim.state.comPort = chassis.comPort
      rfidSim.state.hostBaud = chassis.hostBaud
      rfidSim.state.serialOpen = chassis.serialOpen
      rfidSim.state.jlinkAttachedSlot = chassis.debuggerAttachedSlot

      sensorSim.state.power = chassis.power
      sensorSim.state.busMode = chassis.busMode === 'RS485' ? 'rs485' : 'rs232'
      sensorSim.state.comPort = chassis.comPort
      sensorSim.state.hostBaud = chassis.hostBaud
      sensorSim.state.serialOpen = chassis.serialOpen
      sensorSim.state.debuggerAttachedSlot = chassis.debuggerAttachedSlot

      zbSim.state.power = chassis.power
      zbSim.state.commMode = chassis.busMode === 'RS485' ? 'rs485' : 'rs232'
      zbSim.state.comPort = chassis.comPort
      zbSim.state.hostBaud = chassis.hostBaud
      zbSim.state.serialOpen = chassis.serialOpen
      zbSim.state.debuggerAttachedSlot = chassis.debuggerAttachedSlot

      for (const s of SLOTS) {
        const uId = chassis.slots[s.id]
        const spec = uId ? UNIFIED_MODULES[uId] : null
        rfidSim.state.slots[s.id] = spec?.rfidId ?? null
        sensorSim.state.slots[s.id] = spec?.sensorId ?? null
        zbSim.state.slots[s.id] = spec?.zbId ?? null
      }

      // 将 2号箱真实执行器板的编译配置同步回 RFID 兼容占位结构（如 RS485 地址 / 波特率）
      const actCfg = sensorSim.state.modules.stm32Actuator.firmwareConfig
      rfidSim.state.modules.stepperMotor.flashed = sensorSim.state.modules.stm32Actuator.flashed
      rfidSim.state.modules.stepperMotor.firmwareConfig.rs485Addr = [...actCfg.rs485Addr]
      rfidSim.state.modules.stepperMotor.firmwareConfig.baudRate = actCfg.baudRate
      rfidSim.state.modules.stepperMotor.firmwareVersion = sensorSim.state.modules.stm32Actuator.firmwareVersion
      if (!chassis.power) {
        for (const rt of Object.values(rfidSim.state.modules)) rt.antennaOn = false
        rfidSim.state.uhfPollingMode = 'off'
      }
      zbSim.recomputeNetwork()
    } finally {
      syncing = false
    }
  }

  function installUnifiedModule(uId: UnifiedModuleId, slotId: SlotId): { ok: boolean; message: string } {
    if (chassis.power) {
      const msg = '安全互锁：底座通电状态下严禁插拔磁吸模块，请先关闭底座蓝色电源开关！'
      emitToast('warn', msg)
      return { ok: false, message: msg }
    }
    const slot = SLOTS.find((s) => s.id === slotId)
    const spec = UNIFIED_MODULES[uId]
    if (!slot || !spec) return { ok: false, message: '无效模块或槽位。' }
    if (spec.slotSize !== slot.size) {
      const msg =
        spec.slotSize === 'large'
          ? `机械防呆拦截：【${spec.shortName}】为 20P 大槽专属板卡，请装入右侧 SL07T / SL08T！`
          : `机械防呆拦截：【${spec.shortName}】为 10P 小槽模块（${spec.boxBadge}），请装入左侧 SL01T – SL06T！`
      emitToast('warn', msg)
      return { ok: false, message: msg }
    }

    const prev = getInstalledSlot(uId)
    if (prev) {
      chassis.slots[prev] = null
      if (chassis.debuggerAttachedSlot === prev) chassis.debuggerAttachedSlot = null
    }
    if (chassis.slots[slotId] && chassis.debuggerAttachedSlot === slotId) {
      chassis.debuggerAttachedSlot = null
    }
    chassis.slots[slotId] = uId
    syncAllSubStates()

    if (spec.rfidId) rfidSim.markStep('mount')
    if (spec.sensorId === 'stm32Env') sensorSim.markStep('st01-slot')
    if (spec.sensorId === 'cc2530Sensor1') sensorSim.markStep('cc01-install')
    if (getInstalledSlot('zbCoord') && getInstalledSlot('cc2530Sensor1')) {
      zbSim.markStep('zb1-install')
      if (getInstalledSlot('cc2530Sensor2')) zbSim.markStep('zb2-install')
    }

    const msg = `已将 [${spec.boxBadge}]【${spec.shortName}】吸附装入 ${slotId}`
    rfidSim.addEvent('ok', msg)
    sensorSim.logEvent('ok', msg)
    zbSim.logEvent('ok', msg)
    emitToast('ok', msg)
    return { ok: true, message: msg }
  }

  function detachUnifiedSlot(slotId: SlotId): { ok: boolean; message: string } {
    if (chassis.power) {
      const msg = '安全互锁：严禁带电拆卸模块！请先关闭底座电源。'
      emitToast('warn', msg)
      return { ok: false, message: msg }
    }
    const existing = chassis.slots[slotId]
    if (!existing) return { ok: false, message: `${slotId} 当前为空槽位` }
    chassis.slots[slotId] = null
    if (chassis.debuggerAttachedSlot === slotId) chassis.debuggerAttachedSlot = null
    syncAllSubStates()
    const msg = `已从 ${slotId} 拆下 [${UNIFIED_MODULES[existing].boxBadge}]【${UNIFIED_MODULES[existing].shortName}】`
    rfidSim.addEvent('info', msg)
    sensorSim.logEvent('info', msg)
    zbSim.logEvent('info', msg)
    emitToast('info', msg)
    return { ok: true, message: msg }
  }

  function setPower(on: boolean) {
    chassis.power = on
    syncAllSubStates()
    // 上电初始化 RFID 与 Sensor/ZigBee 状态
    if (on) {
      rfidSim.markStep('power')
      for (const s of SLOTS) {
        const uId = chassis.slots[s.id]
        const spec = uId ? UNIFIED_MODULES[uId] : null
        if (spec?.rfidId && spec.rfidId !== 'stepperMotor') {
          const rt = rfidSim.state.modules[spec.rfidId]
          if (rt.flashed) rt.antennaOn = rt.firmwareConfig.antennaAutoOn
        }
      }
      if (getInstalledSlot('zbCoord') && getInstalledSlot('cc2530Sensor1')) zbSim.markStep('zb1-install')
      rfidSim.addEvent('ok', '统一实验底座 12V/5V/3.3V 上电成功，全箱已插槽板卡就绪！')
      sensorSim.logEvent('ok', '统一实验底座 12V 供电开启')
      zbSim.logEvent('ok', '统一实验底座上电：ZigBee 节点扫描信道入网')
    } else {
      sensorSim.state.act.fanOn = false
      sensorSim.state.act.relayOn = false
      sensorSim.state.act.magnetOn = false
      sensorSim.state.act.dcMotorMode = 3
      sensorSim.state.act.alarmOn = false
      for (const id of Object.keys(zbSim.state.nodes) as ZbNodeId[]) {
        zbSim.state.nodes[id].alarmOn = false
      }
      rfidSim.addEvent('info', '统一实验底座已断电，现在可安全跨箱插拔模块。')
    }
  }

  function setBusMode(mode: 'RS485' | 'RS232') {
    chassis.busMode = mode
    syncAllSubStates()
    const txt = mode === 'RS485' ? 'AUTO 总线切换为 RS485 (0x1F · 全箱多机寻址)' : 'MANUAL 切换为 RS232 (0x1E · 点对点)'
    rfidSim.addEvent('info', txt)
    sensorSim.logEvent('info', txt)
  }

  function setSerialOpen(open: boolean) {
    chassis.serialOpen = open
    syncAllSubStates()
    if (open) {
      rfidSim.markStep('serial')
      zbSim.markStep('zb1-open')
      if (chassis.hostBaud === 57600) zbSim.markStep('zb6-serial')
    }
    const msg = open ? `统一串口 ${chassis.comPort} 已打开 (${chassis.hostBaud} bps)` : `统一串口 ${chassis.comPort} 已关闭`
    rfidSim.addEvent(open ? 'ok' : 'info', msg)
    sensorSim.logEvent(open ? 'ok' : 'info', msg)
    zbSim.logEvent(open ? 'ok' : 'info', msg)
  }

  function setHostBaud(baud: number) {
    chassis.hostBaud = baud
    syncAllSubStates()
    rfidSim.addEvent('info', `统一虚拟串口波特率调整为 ${baud} bps`)
  }

  function setComPort(port: string) {
    chassis.comPort = port
    syncAllSubStates()
  }

  function attachDebugger(slotId: SlotId | null) {
    if (slotId && !chassis.slots[slotId]) return
    chassis.debuggerAttachedSlot = slotId
    syncAllSubStates()
    if (slotId && chassis.slots[slotId]) {
      const spec = UNIFIED_MODULES[chassis.slots[slotId]!]
      const msg = `${spec.debuggerLabel} 排线已接驳至 ${slotId}【${spec.shortName}】`
      rfidSim.addEvent('ok', msg)
      sensorSim.logEvent('info', msg)
      zbSim.logEvent('info', msg)
    }
  }

  /** 将一组实验所需模块智能装入统一底座（尽量保留其他箱已插好的无冲突模块） */
  function smartPlaceModules(
    requirements: { uId: UnifiedModuleId; preferredSlot?: SlotId }[],
    baud: number,
  ) {
    setPower(false)
    const reqSet = new Set(requirements.map((r) => r.uId))

    for (const req of requirements) {
      const spec = UNIFIED_MODULES[req.uId]
      const currentSlot = getInstalledSlot(req.uId)
      if (currentSlot && SLOTS.find((s) => s.id === currentSlot)?.size === spec.slotSize) {
        // 已在兼容槽位中，直接保留原位
        continue
      }
      const smallPool: SlotId[] = ['SL01T', 'SL02T', 'SL03T', 'SL04T', 'SL05T', 'SL06T']
      const largePool: SlotId[] = ['SL07T', 'SL08T']
      const pool = spec.slotSize === 'large' ? largePool : smallPool

      let chosen: SlotId | undefined
      if (req.preferredSlot && pool.includes(req.preferredSlot)) {
        const occ = chassis.slots[req.preferredSlot]
        if (!occ || !reqSet.has(occ)) {
          // 如果目标优先槽被非本次实验所需的同箱或其他模块占用，且另有空槽可让出则优先换至空闲槽或替换
          if (!occ) {
            chosen = req.preferredSlot
          } else {
            const freeOther = pool.find((sId) => !chassis.slots[sId] && !requirements.some((r) => r.preferredSlot === sId))
            if (freeOther) {
              // 把占着优先槽的现有板子温和移到空闲槽，不丢失用户已有外设！
              chassis.slots[freeOther] = occ
              chassis.slots[req.preferredSlot] = null
            }
            chosen = req.preferredSlot
          }
        }
      }
      if (!chosen) {
        chosen = pool.find((sId) => !chassis.slots[sId])
      }
      if (!chosen) {
        chosen = pool.find((sId) => !chassis.slots[sId] || !reqSet.has(chassis.slots[sId]!))
      }
      if (chosen) chassis.slots[chosen] = req.uId
    }

    chassis.hostBaud = baud
    chassis.busMode = 'RS485'
    syncAllSubStates()
    setSerialOpen(true)
    setPower(true)
  }

  /** 向任一 Box 2 模块检验供电、串口、在位、非空片与波特率 */
  function checkBox2BoardReady(modId: SensorModId, txFrameForLog?: ProtocolFrame): { ok: true } | { ok: false; res: CommandExecutionResult } {
    const uId = fromSensorId(modId)
    const spec = UNIFIED_MODULES[uId]
    const slot = getInstalledSlot(uId)
    const rt = sensorSim.state.modules[modId]

    if (!chassis.serialOpen) {
      const msg = `虚拟串口 ${chassis.comPort} 未打开，无法发送跨箱控制帧！`
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    if (!chassis.power) {
      const msg = `超时无响应：F-Table 底座未上电，[${spec.boxBadge}] ${spec.shortName} 未供电！`
      rfidSim.recordProtocol('ERR', undefined, msg, false)
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    if (!slot) {
      const msg = `总线无应答：底座未安装 [${spec.boxBadge}]【${spec.shortName} (${bytesToHex(rt.firmwareConfig.rs485Addr)})】，请从模块箱「2号箱」拖入小槽！`
      rfidSim.recordProtocol('ERR', undefined, msg, false)
      sensorSim.logEvent('warn', msg)
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    if (!rt.flashed) {
      const msg = `[${spec.boxBadge}]【${spec.shortName}】Flash 为空片，请先切换至 2号箱使用 Keil/IAR 烧录固件！`
      rfidSim.recordProtocol('ERR', undefined, msg, false)
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    if (rt.firmwareConfig.baudRate !== chassis.hostBaud) {
      const msg = `波特率不匹配：上位机 ${chassis.hostBaud} bps != [${spec.shortName}] 固件 ${rt.firmwareConfig.baudRate} bps！`
      rfidSim.recordProtocol('ERR', undefined, msg, false)
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    if (txFrameForLog && !addrEquals(rt.firmwareConfig.rs485Addr, txFrameForLog.targetId)) {
      const msg = `地址不匹配：下行帧目标为 ${bytesToHex(txFrameForLog.targetId)}，但底座上 [${spec.shortName}] 已烧录地址为 ${bytesToHex(rt.firmwareConfig.rs485Addr)}！`
      rfidSim.recordProtocol('ERR', undefined, msg, false)
      return { ok: false, res: { ok: false, message: msg, txFrame: txFrameForLog } }
    }
    return { ok: true }
  }

  /** 将 2 号箱动作转成真帧写进 3 号箱协议分析仪 + 2 号箱实时状态 */
  function dispatchCrossBoxSensorCmd(
    modId: SensorModId,
    cmdCategory: number,
    cmdCode: number,
    payload: number[],
    exec: () => SensorActionResult,
    summaryLabel: string,
  ): CommandExecutionResult {
    const rt = sensorSim.state.modules[modId]
    const commType = chassis.busMode === 'RS485' ? COMM_TYPE_RS485 : COMM_TYPE_RS232
    const tx = buildFrame({
      commType,
      targetId: [...rt.firmwareConfig.rs485Addr],
      cmdCategory,
      cmdCode,
      payload,
    })

    if (!chassis.serialOpen) {
      return { ok: false, message: `虚拟串口 ${chassis.comPort} 未打开，无法发送协议帧！` }
    }
    rfidSim.recordProtocol('TX', tx, `跨箱下行 → [${UNIFIED_MODULES[fromSensorId(modId)].boxBadge}] ${summaryLabel}`, true)
    const chk = checkBox2BoardReady(modId, tx)
    if (!chk.ok) {
      rfidSim.addEvent('warn', chk.res.message)
      return chk.res
    }

    const r = exec()
    const respCode = (cmdCode + 1) & 0xff
    const rx = buildFrame({
      commType,
      cmdType: 0x82,
      localId: [...rt.firmwareConfig.rs485Addr],
      targetId: [0, 0, 0, 0],
      cmdCategory,
      cmdCode: respCode,
      payload: [0x01, 0x00, 0x01, 0x26, 0x12, 0x14, 0x18, 0x00, 0x00, 0x00, 0x00],
    })
    rfidSim.recordProtocol('RX', rx, r.message, r.ok)
    rfidSim.addEvent(r.ok ? 'ok' : 'warn', r.message)
    return { ok: r.ok, message: r.message, txFrame: tx, rxFrame: rx }
  }

  /** 从 3号箱 / 1号箱接收原地址指向 2号箱板卡的任意原始十六进制帧 */
  function dispatchExternalFrameToBox2(tx: ProtocolFrame): CommandExecutionResult | null {
    const matchingMod = (Object.keys(SENSOR_MODULES) as SensorModId[]).find((id) => {
      const slot = getInstalledSlot(fromSensorId(id))
      return slot !== null && addrEquals(sensorSim.state.modules[id].firmwareConfig.rs485Addr, tx.targetId)
    })

    // 若目标段为 02:xx 但底座未安装，直接返回真实无应答
    if (!matchingMod) {
      if (tx.targetId[2] === 0x02) {
        const msg = `总线无应答：底座尚未装配地址为 ${bytesToHex(tx.targetId)} 的 2号箱模块，请从「2号箱」拖入槽位！`
        rfidSim.recordProtocol('ERR', undefined, msg, false)
        rfidSim.addEvent('warn', msg)
        return { ok: false, message: msg, txFrame: tx }
      }
      return null
    }

    const chk = checkBox2BoardReady(matchingMod, tx)
    if (!chk.ok) return chk.res

    // 通过 sensorSim 内置逻辑完成真实执行
    const res = sensorSim.sendCustomHex(tx.hex)
    const rx = buildFrame({
      commType: tx.commType,
      cmdType: 0x82,
      localId: [...sensorSim.state.modules[matchingMod].firmwareConfig.rs485Addr],
      targetId: [0, 0, 0, 0],
      cmdCategory: tx.cmdCategory,
      cmdCode: (tx.cmdCode + 1) & 0xff,
      payload: [0x01, 0x00, 0x01],
    })
    if (res.ok) {
      rfidSim.recordProtocol('RX', rx, `[跨箱执行 · ${SENSOR_MODULES[matchingMod].shortName}] ${res.message}`, true)
    } else {
      rfidSim.recordProtocol('ERR', undefined, res.message, false)
    }
    return { ok: res.ok, message: res.message, txFrame: tx, rxFrame: res.ok ? rx : undefined }
  }

  // ===== 将 Unified 跨箱桥挂接到 3 个子仿真器 =====

  rfidSim.setBridge({
    resolveSlot(modId: RfidModId) {
      const uId = fromRfidId(modId)
      return getInstalledSlot(uId)
    },
    onStateSync(kind, payload) {
      if (syncing) return
      if (kind === 'power' && typeof payload?.on === 'boolean') setPower(payload.on)
      else if (kind === 'busMode' && (payload?.mode === 'RS485' || payload?.mode === 'RS232')) setBusMode(payload.mode)
      else if (kind === 'serialOpen' && typeof payload?.open === 'boolean') setSerialOpen(payload.open)
      else if (kind === 'hostBaud' && typeof payload?.baud === 'number') setHostBaud(payload.baud)
      else if (kind === 'jlink') attachDebugger((payload?.slotId as SlotId | null) ?? null)
      else if (kind === 'install' && payload?.moduleId && payload?.slotId) {
        installUnifiedModule(fromRfidId(payload.moduleId as RfidModId), payload.slotId as SlotId)
      } else if (kind === 'detach' && payload?.slotId) {
        detachUnifiedSlot(payload.slotId as SlotId)
      }
    },
    onQuickSetup(expId: string) {
      const exp = getRfidExpById(expId)
      const reqs: { uId: UnifiedModuleId; preferredSlot?: SlotId }[] = []
      for (const [slotId, modId] of Object.entries(exp.setupSlots)) {
        const uId = fromRfidId(modId)
        reqs.push({ uId, preferredSlot: slotId as SlotId })
        const rt = rfidSim.state.modules[modId]
        if (!rt.flashed) rt.flashed = true
        if (uId === 'stm32Actuator') {
          sensorSim.state.modules.stm32Actuator.flashed = true
          sensorSim.state.modules.stm32Actuator.firmwareConfig.baudRate = 57600
        }
      }
      // 1.7 低频门禁 / 6.3 指纹锁：同步装入 2号箱 I/O 声光报警模块 (00:02:05) 对齐原厂 C# 逻辑
      if (expId === 'lf-7' || expId === 'fp-3') {
        reqs.push({ uId: 'stm32Io', preferredSlot: 'SL03T' })
        sensorSim.state.modules.stm32Io.flashed = true
        sensorSim.state.modules.stm32Io.firmwareConfig.baudRate = 57600
      }

      const mainBaud = rfidSim.state.modules[exp.requiredModules[0]].firmwareConfig.baudRate
      smartPlaceModules(reqs, mainBaud)

      if (exp.recommendedProp) {
        if (exp.recommendedProp.startsWith('lf-')) rfidSim.state.lfPresentCardId = exp.recommendedProp
        else if (exp.recommendedProp.startsWith('hf-')) {
          rfidSim.state.hfPresentIds = [exp.recommendedProp]
          rfidSim.state.hfProtocol = exp.recommendedProp.startsWith('hf-icode') ? '15693' : '14443A'
        } else if (exp.recommendedProp.startsWith('uhf-')) rfidSim.state.uhfPresentTagIds = [exp.recommendedProp]
        else if (exp.recommendedProp.startsWith('bc-')) rfidSim.state.barcodePresentId = exp.recommendedProp
        else if (exp.recommendedProp.startsWith('fp-')) rfidSim.state.fingerPresentId = exp.recommendedProp
        rfidSim.markStep('prop')
      }
      rfidSim.markStep('mount')
      rfidSim.markStep('power')
      rfidSim.markStep('serial')
      const names = reqs.map((r) => `[${UNIFIED_MODULES[r.uId].boxBadge}]${UNIFIED_MODULES[r.uId].shortName}`).join(' + ')
      const msg = `已跨箱装配 ${exp.code}《${exp.title}》：${names}（共用同一底座，保留其他箱已有板卡）`
      rfidSim.addEvent('ok', msg)
      emitToast('ok', msg)
      return true
    },
    onResetToFactory() {
      resetAllToFactory()
      return true
    },
    onTriggerGate(open: boolean, mode: GateActuatorMode) {
      const openDeg = rfidSim.state.modules.stepperMotor.firmwareConfig.extras.LOCK_OPEN_ANGLE_DEG ?? 90
      if (mode === 'magnet') {
        const res = dispatchCrossBoxSensorCmd(
          'stm32Switch',
          0x06,
          0x4d,
          [open ? 0x01 : 0x02],
          () => sensorSim.controlSwitchActuator('magnet', open),
          `电磁铁电插锁 ${open ? '通电开锁' : '断电落锁'}`,
        )
        if (res.ok) {
          rfidSim.state.stepperAngleDeg = open ? 90 : 0
          rfidSim.state.stepperLastAction = open ? '2号箱电磁铁已开启 (02:04)' : '2号箱电磁铁已闭合 (02:04)'
        }
        return res
      }

      if (mode === 'stepper') {
        const res = dispatchCrossBoxSensorCmd(
          'stm32Actuator',
          0x06,
          0x59,
          [open ? 0x01 : 0x02, (openDeg >> 8) & 0xff, openDeg & 0xff, 0, 0, 0, 0, 0, 0, 0, 0],
          () => {
            const r = sensorSim.controlMotorActuator({ kind: 'stepper', dir: open ? 1 : 2, angleDeg: openDeg })
            sensorSim.state.act.stepperAngleDeg = open ? openDeg : 0
            return r
          },
          `步进电机 ${open ? `正转抬杆 ${openDeg}°` : '反转落杆 0°'}`,
        )
        if (res.ok) {
          rfidSim.state.stepperAngleDeg = open ? openDeg : 0
          rfidSim.state.stepperLastAction = open ? `2号箱步进电机抬杆 ${openDeg}° (02:0B)` : '2号箱步进电机复位 0°'
        }
        return res
      }

      if (mode === 'servo') {
        const res = dispatchCrossBoxSensorCmd(
          'stm32Actuator',
          0x06,
          0x51,
          [open ? openDeg : 0],
          () => sensorSim.controlMotorActuator({ kind: 'servo', angleDeg: open ? openDeg : 0 }),
          `PWM 舵机 ${open ? `抬杆 ${openDeg}°` : '复位 0°'}`,
        )
        if (res.ok) {
          rfidSim.state.stepperAngleDeg = open ? openDeg : 0
          rfidSim.state.stepperLastAction = open ? `2号箱 PWM 舵机抬杆 ${openDeg}° (02:0B)` : '2号箱 PWM 舵机归零 0°'
        }
        return res
      }

      // 'both': 同时触发 2号箱执行器板上的步进电机 (0x06 0x59) + PWM 舵机 (0x06 0x51)
      const rStep = dispatchCrossBoxSensorCmd(
        'stm32Actuator',
        0x06,
        0x59,
        [open ? 0x01 : 0x02, (openDeg >> 8) & 0xff, openDeg & 0xff, 0, 0, 0, 0, 0, 0, 0, 0],
        () => {
          const r = sensorSim.controlMotorActuator({ kind: 'stepper', dir: open ? 1 : 2, angleDeg: openDeg })
          sensorSim.state.act.stepperAngleDeg = open ? openDeg : 0
          return r
        },
        `步进电机 ${open ? `正转 ${openDeg}°` : '复位 0°'}`,
      )
      if (!rStep.ok) return rStep
      const rServo = dispatchCrossBoxSensorCmd(
        'stm32Actuator',
        0x06,
        0x51,
        [open ? openDeg : 0],
        () => sensorSim.controlMotorActuator({ kind: 'servo', angleDeg: open ? openDeg : 0 }),
        `PWM 舵机 ${open ? `抬杆 ${openDeg}°` : '复位 0°'}`,
      )
      rfidSim.state.stepperAngleDeg = open ? openDeg : 0
      rfidSim.state.stepperLastAction = open
        ? `2号箱双联动抬杆：步进 ${openDeg}° + 舵机 ${openDeg}°`
        : '2号箱双联动落杆复位 (0°)'
      return {
        ok: rServo.ok,
        message: open
          ? `已向 [2号箱] 执行器驱动模块 (00:00:02:0B) 下发步进(0x59)+舵机(0x51)双联动开闸 (${openDeg}°)！`
          : `已向 [2号箱] 执行器驱动模块 (00:00:02:0B) 下发道闸关闭复位 (0°)。`,
        txFrame: rServo.txFrame ?? rStep.txFrame,
        rxFrame: rServo.rxFrame ?? rStep.rxFrame,
      }
    },
    onTriggerExternalAlarm(turnOn: boolean) {
      if (!getInstalledSlot('stm32Io')) return null
      return dispatchCrossBoxSensorCmd(
        'stm32Io',
        0x06,
        0x5b,
        [turnOn ? 0x01 : 0x02, 0, 0, 0, 0, 0, 0, 0, 0],
        () => sensorSim.controlAlarm(turnOn),
        `声光报警器 ${turnOn ? '触发报警 (01)' : '消音复位 (02)'}`,
      )
    },
    onSyncExternalDisplay(info) {
      if (!getInstalledSlot('protoExt') || !chassis.power || !chassis.serialOpen) return
      const rt = sensorSim.state.modules.protoExt
      if (!rt.flashed || rt.firmwareConfig.baudRate !== chassis.hostBaud) return
      if (info.digits) {
        const [d1, d2] = info.digits
        dispatchCrossBoxSensorCmd(
          'protoExt',
          0x06,
          0x55,
          [d1, d2, 0, 0, 0, 0, 0, 0, 0, 0],
          () => sensorSim.controlProtocolPeripheral({ kind: 'nixie', d1, d2 }),
          `数码管同步显示 ${d1}${d2}`,
        )
      }
      if (info.oledText) {
        const text = info.oledText
        const ascii = Array.from(text).map((ch) => ch.charCodeAt(0) & 0xff).slice(0, 16)
        dispatchCrossBoxSensorCmd(
          'protoExt',
          0x06,
          0x57,
          ascii,
          () => sensorSim.controlProtocolPeripheral({ kind: 'oled', text }),
          `OLED 同步显示 "${text}"`,
        )
      }
    },
    onDispatchExternalFrame(tx: ProtocolFrame) {
      if (tx.targetId[2] === 0x02) {
        return dispatchExternalFrameToBox2(tx)
      }
      return null
    },
  })

  sensorSim.setBridge({
    resolveSlot(modId: SensorModId) {
      return getInstalledSlot(fromSensorId(modId))
    },
    onStateSync(kind, payload) {
      if (syncing) return
      if (kind === 'power' && typeof payload?.on === 'boolean') setPower(payload.on)
      else if (kind === 'busMode' && (payload?.mode === 'rs485' || payload?.mode === 'rs232')) {
        setBusMode(payload.mode === 'rs485' ? 'RS485' : 'RS232')
      } else if (kind === 'serialOpen' && typeof payload?.open === 'boolean') setSerialOpen(payload.open)
      else if (kind === 'hostBaud' && typeof payload?.baud === 'number') setHostBaud(payload.baud)
      else if (kind === 'debugger') attachDebugger((payload?.slotId as SlotId | null) ?? null)
      else if (kind === 'install' && payload?.modId && payload?.slotId) {
        installUnifiedModule(fromSensorId(payload.modId as SensorModId), payload.slotId as SlotId)
      } else if (kind === 'detach' && payload?.slotId) {
        detachUnifiedSlot(payload.slotId as SlotId)
      }
    },
    onQuickSetup(expId: string) {
      const exp = SENSOR_EXPERIMENTS.find((e) => e.id === expId)
      if (!exp) return false
      sensorSim.state.activeExperimentId = expId
      const reqs = exp.requiredModules.map((modId) => {
        sensorSim.state.modules[modId].flashed = true
        sensorSim.state.modules[modId].firmwareConfig.baudRate = 57600
        return { uId: fromSensorId(modId), preferredSlot: exp.preferredSlots[modId] }
      })
      smartPlaceModules(reqs, 57600)
      sensorSim.state.thermostatAutoEnabled = expId === 'st-17'
      sensorSim.state.radarAutoEnabled = expId === 'st-18'
      if (expId === 'st-17') {
        sensorSim.markStep('st17-wire')
        if (sensorSim.state.env.tempC < 29) sensorSim.state.env.tempC = 31.2
      } else if (expId === 'st-18') {
        sensorSim.markStep('st18-wire')
        if (sensorSim.state.env.ultrasonicCm > 45) sensorSim.state.env.ultrasonicCm = 32
      }
      if (exp.requiredModules.includes('stm32Env')) sensorSim.markStep('st01-slot')
      if (exp.requiredModules.includes('cc2530Sensor1')) sensorSim.markStep('cc01-install')
      const msg = `已配齐 2号箱【${exp.code} ${exp.title}】所需 ${reqs.length} 块模块至同一底座`
      sensorSim.logEvent('ok', msg)
      emitToast('ok', msg)
      return true
    },
    onResetToFactory() {
      resetAllToFactory()
      return true
    },
    onDispatchExternalFrame(hex: string) {
      const parsed = parseFrame(hex)
      if (!parsed.ok) return null
      if (parsed.frame.targetId[2] === 0x03) {
        const res = rfidSim.dispatchRawFrame(parsed.frame)
        return { ok: res.ok, message: `[跨箱转3号箱] ${res.message}`, hex: res.rxFrame?.hex }
      }
      if (parsed.frame.targetId[2] === 0x01) {
        const r = zbSim.sendRawHexFrame(hex)
        return { ok: r.ok, message: `[跨箱转1号箱] ${r.message}`, hex: r.hex }
      }
      return null
    },
  })

  zbSim.setBridge({
    resolveSlot(nodeId: ZbNodeId) {
      return getInstalledSlot(fromZbId(nodeId))
    },
    onStateSync(kind, payload) {
      if (syncing) return
      if (kind === 'power' && typeof payload?.on === 'boolean') setPower(payload.on)
      else if (kind === 'commMode' && (payload?.mode === 'rs485' || payload?.mode === 'rs232')) {
        setBusMode(payload.mode === 'rs485' ? 'RS485' : 'RS232')
      } else if (kind === 'serialOpen' && typeof payload?.open === 'boolean') setSerialOpen(payload.open)
      else if (kind === 'hostBaud' && typeof payload?.baud === 'number') setHostBaud(payload.baud)
      else if (kind === 'debugger') attachDebugger((payload?.slotId as SlotId | null) ?? null)
      else if (kind === 'install' && payload?.nodeId && payload?.slotId) {
        installUnifiedModule(fromZbId(payload.nodeId as ZbNodeId), payload.slotId as SlotId)
      } else if (kind === 'detach' && payload?.slotId) {
        detachUnifiedSlot(payload.slotId as SlotId)
      }
    },
    onQuickSetup(expId: string) {
      const exp = ZB_EXPERIMENTS.find((e) => e.id === expId)
      if (!exp) return false
      zbSim.state.activeExperimentId = expId
      const smallPool: SlotId[] = ['SL01T', 'SL02T', 'SL03T', 'SL04T', 'SL05T', 'SL06T']
      const reqs = exp.requiredModules.map((modId, idx) => {
        const n = zbSim.state.nodes[modId]
        n.flashed = true
        n.firmwareConfig.panId = exp.defaultPanId
        n.firmwareConfig.channel = exp.defaultChannel
        n.firmwareConfig.baudRate = exp.defaultBaud
        n.alarmOn = false
        return { uId: fromZbId(modId), preferredSlot: smallPool[idx] }
      })
      zbSim.state.faultyNodeIds = []
      zbSim.state.topologyMode = exp.recommendedTopology
      smartPlaceModules(reqs, exp.defaultBaud)
      zbSim.markStep('zb1-install')
      zbSim.markStep('zb1-open')
      if (exp.requiredModules.length >= 3) zbSim.markStep('zb2-install')
      if (exp.defaultBaud === 57600) zbSim.markStep('zb6-serial')
      const msg = `已装配 1号箱【${exp.code} ${exp.title}】：PAN 0x${exp.defaultPanId.toString(16).toUpperCase().padStart(4, '0')} · CH${exp.defaultChannel}`
      zbSim.logEvent('ok', msg)
      emitToast('ok', msg)
      return true
    },
    onResetToFactory() {
      resetAllToFactory()
      return true
    },
    onDispatchExternalFrame(hex: string) {
      const parsed = parseFrame(hex)
      if (!parsed.ok) return null
      if (parsed.frame.targetId[2] === 0x02) {
        const res = sensorSim.sendCustomHex(hex)
        return { ok: res.ok, message: `[ZigBee→2号箱] ${res.message}`, hex: res.hex }
      }
      if (parsed.frame.targetId[2] === 0x03) {
        const res = rfidSim.dispatchRawFrame(parsed.frame)
        return { ok: res.ok, message: `[ZigBee→3号箱] ${res.message}`, hex: res.rxFrame?.hex }
      }
      return null
    },
  })

  /** 1号箱 ZigBee 协调器无线中继控制同台 2号箱设备 */
  function wirelessRelayToSensorBoard(
    target: 'servo' | 'stepper' | 'alarm_on' | 'alarm_off' | 'fan_on' | 'fan_off' | 'ultrasonic',
  ): ZbActionResult {
    if (!chassis.power || !chassis.serialOpen) {
      return { ok: false, message: '请先给实验台上电并打开虚拟串口。' }
    }
    if (!getInstalledSlot('zbCoord') || !zbSim.state.nodes.zbCoord.joined) {
      return { ok: false, message: '请先安装并开启 1号箱【ZigBee 协调器】以提供无线汇聚链路。' }
    }

    const emitAirAndBus = (label: string, modId: SensorModId, cat: number, code: number, payload: number[], fn: () => SensorActionResult) => {
      const chk = checkBox2BoardReady(modId)
      if (!chk.ok) {
        return { ok: false, message: chk.res.message }
      }
      const rt = sensorSim.state.modules[modId]
      const zbF = buildZbFrame({
        targetId: [...rt.firmwareConfig.rs485Addr],
        cmdCategory: cat,
        cmdCode: code,
        payload,
      })
      zbSim.logPacket({
        direction: 'AIR',
        channelLabel: `C(0x0000) 无线转发 → ${SENSOR_MODULES[modId].shortName}`,
        summary: `ZigBee 无线中继指令：${label}`,
        hex: zbF.hex,
      })
      const r = fn()
      rfidSim.recordProtocol('TX', buildFrame({ targetId: [...rt.firmwareConfig.rs485Addr], cmdCategory: cat, cmdCode: code, payload }), `ZigBee→2号箱中继: ${label}`, r.ok)
      return { ok: r.ok, message: `[1号箱协调器无线转发 → 2号箱] ${r.message}`, hex: r.hex }
    }

    switch (target) {
      case 'servo':
        return emitAirAndBus('PWM舵机抬杆 90°', 'stm32Actuator', 0x06, 0x51, [90], () => sensorSim.controlMotorActuator({ kind: 'servo', angleDeg: 90 }))
      case 'stepper':
        return emitAirAndBus('28BYJ-48 步进正转 90°', 'stm32Actuator', 0x06, 0x59, [1, 0, 90], () => sensorSim.controlMotorActuator({ kind: 'stepper', dir: 1, angleDeg: 90 }))
      case 'alarm_on':
        return emitAirAndBus('声光报警开启 (0x5B)', 'stm32Io', 0x06, 0x5b, [1], () => sensorSim.controlAlarm(true))
      case 'alarm_off':
        return emitAirAndBus('声光报警关闭', 'stm32Io', 0x06, 0x5b, [2], () => sensorSim.controlAlarm(false))
      case 'fan_on':
        return emitAirAndBus('开关板风扇开启', 'stm32Switch', 0x06, 0x2b, [1], () => sensorSim.controlSwitchActuator('fan', true))
      case 'fan_off':
        return emitAirAndBus('开关板风扇关闭', 'stm32Switch', 0x06, 0x2b, [2], () => sensorSim.controlSwitchActuator('fan', false))
      case 'ultrasonic':
        return emitAirAndBus('超声波测距采集', 'stm32Detect', 0x04, 0x25, [0], () => sensorSim.readSensor('ultrasonic', 'stm32Detect'))
    }
  }

  function saveNow(): boolean {
    if (options?.disableStorage || typeof window === 'undefined' || !window.localStorage) return false
    try {
      const payload = {
        version: 2,
        savedAt: Date.now(),
        activeCourse: chassis.activeCourse,
        chassis: {
          power: chassis.power,
          busMode: chassis.busMode,
          comPort: chassis.comPort,
          hostBaud: chassis.hostBaud,
          serialOpen: chassis.serialOpen,
          debuggerAttachedSlot: chassis.debuggerAttachedSlot,
          slots: chassis.slots,
        },
        rfidJson: serializeWorkspace(rfidSim.state, chassis.rfidUi),
        sensor: {
          ...sensorSim.state,
          telemetryHistory: sensorSim.state.telemetryHistory.slice(-36),
          packetLogs: sensorSim.state.packetLogs.slice(0, 40),
          eventLogs: sensorSim.state.eventLogs.slice(0, 40),
        },
        zigbee: {
          ...zbSim.state,
          serialUartLines: zbSim.state.serialUartLines.slice(0, 40),
          packetLogs: zbSim.state.packetLogs.slice(0, 40),
          eventLogs: zbSim.state.eventLogs.slice(0, 40),
        },
      }
      window.localStorage.setItem(UNIFIED_STORAGE_KEY, JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  }

  function resetAllToFactory() {
    chassis.power = false
    chassis.busMode = 'RS485'
    chassis.comPort = 'COM3'
    chassis.hostBaud = 57600
    chassis.serialOpen = false
    chassis.debuggerAttachedSlot = null
    for (const s of SLOTS) chassis.slots[s.id] = null
    Object.assign(rfidSim.state, createInitialBenchState())
    Object.assign(sensorSim.state, createInitialSensorSnapshot())
    Object.assign(zbSim.state, createInitialZbSnapshot())
    syncAllSubStates()
    if (!options?.disableStorage && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(UNIFIED_STORAGE_KEY)
      window.localStorage.removeItem('seaiot-ftable-rfid-sim-v1')
      window.localStorage.removeItem('labsim_ftable_sensor_v1')
      window.localStorage.removeItem('labsim_ftable_zigbee_v1')
    }
    const msg = '已恢复全平台出厂设置：1/2/3号箱槽位、模块固件、卡片余额及串口均已还原！'
    rfidSim.addEvent('ok', msg)
    sensorSim.logEvent('ok', msg)
    zbSim.logEvent('ok', msg)
    emitToast('ok', msg)
  }

  function openCourseFlasherFor(uId: UnifiedModuleId, mode: 'compiler' | 'real' | 'challenge' = 'compiler') {
    const spec = UNIFIED_MODULES[uId]
    let targetCourse = spec.primaryCourse
    let targetId: string = spec.sensorId ?? spec.rfidId ?? spec.zbId ?? uId
    if ((uId === 'cc2530Sensor1' || uId === 'cc2530Sensor2') && chassis.activeCourse === 'zigbee') {
      targetCourse = 'zigbee'
      targetId = spec.zbId ?? uId
    } else if (spec.primaryCourse === 'rfid' && spec.rfidId) {
      targetCourse = 'rfid'
      targetId = spec.rfidId
      chassis.rfidUi.flasherModule = spec.rfidId
      chassis.rfidUi.rightTab = 'flasher'
    } else if (spec.primaryCourse === 'zigbee' && spec.zbId) {
      targetCourse = 'zigbee'
      targetId = spec.zbId
    } else if (spec.sensorId) {
      targetCourse = 'sensor'
      targetId = spec.sensorId
    }
    chassis.activeCourse = targetCourse
    chassis.pendingFlasherTarget = { course: targetCourse, targetId, mode }
  }

  function installedCount(): number {
    return ALL_UNIFIED_MODULE_IDS.filter((id) => Boolean(getInstalledSlot(id))).length
  }

  // 完成构造后执行一次初始状态对齐
  syncAllSubStates()

  return {
    chassis,
    rfidSim,
    sensorSim,
    zbSim,
    hasSavedState,
    getInstalledSlot,
    installUnifiedModule,
    detachUnifiedSlot,
    setPower,
    setBusMode,
    setSerialOpen,
    setHostBaud,
    setComPort,
    attachDebugger,
    syncAllSubStates,
    wirelessRelayToSensorBoard,
    openCourseFlasherFor,
    installedCount,
    saveNow,
    resetAllToFactory,
    emitToast,
  }
}

export type UnifiedBenchController = ReturnType<typeof createUnifiedBench>

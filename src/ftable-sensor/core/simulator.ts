/**
 * 2号实验箱（传感器原理与应用）全链路物理+协议仿真内核
 */
import { reactive } from 'vue'
import { SLOTS, type SlotId } from '../../ftable-shared/platform.ts'
import {
  SENSOR_EXPERIMENTS,
  SENSOR_MODULES,
  type SensorModId,
} from './catalog.ts'
import {
  compileSensorFirmware,
  createDefaultSensorConfig,
  type SensorFirmwareConfig,
} from './firmware.ts'
import {
  annotateSensorFrame,
  buildFrame,
  bytesToHex,
  parseFrame,
  summarizeSensorPayload,
  toHexByte,
} from './protocol.ts'

export interface SensorModuleRuntime {
  id: SensorModId
  flashed: boolean
  isCustomFirmware: boolean
  firmwareVersion: string
  sourceCode: string
  firmwareConfig: SensorFirmwareConfig
  txCount: number
  rxCount: number
  lastTxAt: number
}

export interface SensorEnvState {
  tempC: number
  humiPct: number
  dewPct: number
  pm25: number
  lux: number
  photoRaw: number
  uvi: number
  mq135Alert: boolean
  vibration: boolean
  hallFlux: number // -100 ~ +100 mT
  reedClosed: boolean
  irReflectBlocked: boolean
  irBeamBlocked: boolean
  pirDetected: boolean
  ultrasonicCm: number
  weightGrams: number
  soundMv: number
  colorRgb: [number, number, number]
  imuPitch: number
  imuRoll: number
  imuYaw: number
  currentMa: number
  voltageV: number
}

export interface ActuatorState {
  fanOn: boolean
  fanBitmask: number
  relayOn: boolean
  relayBitmask: number
  magnetOn: boolean
  magnetBitmask: number
  stepperAngleDeg: number
  stepperDir: 1 | 2
  dcMotorMode: 1 | 2 | 3 // 1正转 2反转 3停止
  servoAngleDeg: number
  alarmOn: boolean
  lastSpeechText: string
  nixieDigits: [number, number]
  dotMatrixRows: number[] // 8 bytes
  oledText: string
  lastMatrixKey: number | null
  lastTouchKey: number | null
}

export interface TelemetrySample {
  seq: number
  label: string
  value: number
  unit: string
  cmdCodeHex: string
}

export interface SensorPacketLog {
  id: string
  timestamp: string
  direction: 'TX' | 'RX'
  sourceLabel: string
  summary: string
  hex: string
}

export interface SensorEventLog {
  id: string
  timestamp: string
  level: 'info' | 'ok' | 'warn' | 'error'
  message: string
}

export interface SensorBenchSnapshot {
  power: boolean
  busMode: 'rs485' | 'rs232'
  comPort: string
  hostBaud: number
  serialOpen: boolean
  slots: Record<SlotId, SensorModId | null>
  debuggerAttachedSlot: SlotId | null
  activeExperimentId: string
  thermostatAutoEnabled: boolean
  radarAutoEnabled: boolean
  modules: Record<SensorModId, SensorModuleRuntime>
  env: SensorEnvState
  act: ActuatorState
  telemetryHistory: TelemetrySample[]
  packetLogs: SensorPacketLog[]
  eventLogs: SensorEventLog[]
  completedSteps: Record<string, boolean>
  completedChallenges: Record<string, boolean>
}

export interface SensorActionResult {
  ok: boolean
  message: string
  hex?: string
}

function nowStr(): string {
  const d = new Date()
  return (
    [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':') +
    '.' +
    String(d.getMilliseconds()).padStart(3, '0')
  )
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

const RTC_8B = [0x20, 0x26, 0x05, 0x10, 0x12, 0x00, 0x00, 0x11]

export function createInitialSensorSnapshot(): SensorBenchSnapshot {
  const slots = {} as Record<SlotId, SensorModId | null>
  for (const s of SLOTS) slots[s.id] = null

  const modules = {} as Record<SensorModId, SensorModuleRuntime>
  ;(Object.keys(SENSOR_MODULES) as SensorModId[]).forEach((id) => {
    modules[id] = {
      id,
      flashed: true,
      isCustomFirmware: false,
      firmwareVersion: SENSOR_MODULES[id].isProtocolOnly ? 'Proto-Std' : 'Stock-v1.0',
      sourceCode: SENSOR_MODULES[id].defaultFirmwareCode,
      firmwareConfig: createDefaultSensorConfig(id),
      txCount: 0,
      rxCount: 0,
      lastTxAt: 0,
    }
  })

  return {
    power: false,
    busMode: 'rs485',
    comPort: 'COM3',
    hostBaud: 57600,
    serialOpen: false,
    slots,
    debuggerAttachedSlot: null,
    activeExperimentId: 'cc-01',
    thermostatAutoEnabled: false,
    radarAutoEnabled: false,
    modules,
    env: {
      tempC: 25.4,
      humiPct: 54.0,
      dewPct: 38,
      pm25: 42,
      lux: 360,
      photoRaw: 145,
      uvi: 2.8,
      mq135Alert: false,
      vibration: false,
      hallFlux: 12,
      reedClosed: false,
      irReflectBlocked: false,
      irBeamBlocked: false,
      pirDetected: false,
      ultrasonicCm: 118,
      weightGrams: 320,
      soundMv: 820,
      colorRgb: [224, 68, 52],
      imuPitch: 4,
      imuRoll: -2,
      imuYaw: 125,
      currentMa: 420,
      voltageV: 12.15,
    },
    act: {
      fanOn: false,
      fanBitmask: 0x04,
      relayOn: false,
      relayBitmask: 0x04,
      magnetOn: false,
      magnetBitmask: 0x04,
      stepperAngleDeg: 0,
      stepperDir: 1,
      dcMotorMode: 3,
      servoAngleDeg: 90,
      alarmOn: false,
      lastSpeechText: '欢迎使用 SeaIOT 传感实训平台',
      nixieDigits: [2, 6],
      dotMatrixRows: [0xec, 0x48, 0x50, 0x60, 0x50, 0x48, 0x48, 0xec],
      oledText: 'OK',
      lastMatrixKey: null,
      lastTouchKey: null,
    },
    telemetryHistory: [],
    packetLogs: [],
    eventLogs: [],
    completedSteps: {},
    completedChallenges: {},
  }
}

export interface SensorCrossBoxBridge {
  resolveSlot?: (modId: SensorModId) => SlotId | null
  onQuickSetup?: (expId: string) => boolean
  onResetToFactory?: () => boolean
  onDispatchExternalFrame?: (hex: string) => SensorActionResult | null
  onStateSync?: (
    kind: 'install' | 'detach' | 'power' | 'busMode' | 'serialOpen' | 'hostBaud' | 'debugger',
    payload?: Record<string, unknown>,
  ) => void
}

export function createSensorSimulator(initial?: SensorBenchSnapshot, bridge?: SensorCrossBoxBridge) {
  let activeBridge: SensorCrossBoxBridge | null = bridge ?? null
  const state = reactive<SensorBenchSnapshot>(initial ?? createInitialSensorSnapshot())
  let sampleSeq = state.telemetryHistory.length + 1

  function logEvent(level: SensorEventLog['level'], message: string) {
    state.eventLogs.unshift({ id: uid('sevt'), timestamp: nowStr(), level, message })
    if (state.eventLogs.length > 90) state.eventLogs.length = 90
  }

  function logPacket(entry: Omit<SensorPacketLog, 'id' | 'timestamp'>) {
    state.packetLogs.unshift({ id: uid('spkt'), timestamp: nowStr(), ...entry })
    if (state.packetLogs.length > 90) state.packetLogs.length = 90
  }

  function pushSample(label: string, value: number, unit: string, cmdCodeHex: string) {
    state.telemetryHistory.push({ seq: sampleSeq++, label, value, unit, cmdCodeHex })
    if (state.telemetryHistory.length > 36) state.telemetryHistory.shift()
  }

  function getInstalledSlot(modId: SensorModId): SlotId | null {
    if (activeBridge?.resolveSlot) {
      const s = activeBridge.resolveSlot(modId)
      if (s !== undefined) return s
    }
    for (const s of SLOTS) {
      if (state.slots[s.id] === modId) return s.id
    }
    return null
  }

  function markStep(stepId: string) {
    state.completedSteps[stepId] = true
  }

  function installModule(modId: SensorModId, slotId: SlotId): SensorActionResult {
    if (state.power) {
      return { ok: false, message: '安全联锁：严禁带电热插拔！请先切断 12V 电源后再安装模块。' }
    }
    const spec = SENSOR_MODULES[modId]
    const slot = SLOTS.find((s) => s.id === slotId)
    if (!slot) return { ok: false, message: '无效槽位编号。' }
    if (spec.slotSize !== slot.size) {
      return {
        ok: false,
        message:
          spec.slotSize === 'large'
            ? `尺寸防呆拦截：【${spec.shortName}】为 20P 大槽专属板卡，仅允许吸附在右侧大槽 SL07T / SL08T！`
            : `接口防呆拦截：【${spec.shortName}】为 10P 小槽模块，请安装至左侧 SL01T – SL06T 小槽！`,
      }
    }
    const prev = getInstalledSlot(modId)
    if (prev) state.slots[prev] = null
    if (state.slots[slotId]) {
      if (state.debuggerAttachedSlot === slotId) state.debuggerAttachedSlot = null
    }
    state.slots[slotId] = modId
    logEvent('ok', `已吸附安装【${spec.name}】至 ${slotId}`)
    if (slotId === 'SL07T' || slotId === 'SL08T') markStep('st01-slot')
    if (getInstalledSlot('cc2530Sensor1')) markStep('cc01-install')
    activeBridge?.onStateSync?.('install', { modId, slotId })
    return { ok: true, message: `已将 ${spec.shortName} 吸附到 ${slotId}` }
  }

  function detachModule(slotId: SlotId): SensorActionResult {
    if (state.power) {
      return { ok: false, message: '严禁带电拆卸！请先断开实验箱 12V 电源。' }
    }
    const mod = state.slots[slotId]
    if (!mod) {
      if (activeBridge?.onStateSync) {
        activeBridge.onStateSync('detach', { slotId })
        return { ok: true, message: `已清理 ${slotId}` }
      }
      return { ok: false, message: `${slotId} 当前空闲。` }
    }
    state.slots[slotId] = null
    if (state.debuggerAttachedSlot === slotId) state.debuggerAttachedSlot = null
    logEvent('info', `已从 ${slotId} 拆下【${SENSOR_MODULES[mod].shortName}】`)
    activeBridge?.onStateSync?.('detach', { slotId })
    return { ok: true, message: `已拆下 ${SENSOR_MODULES[mod].shortName}` }
  }

  function setPower(on: boolean) {
    state.power = on
    if (on) {
      logEvent('ok', '2号实验箱 12V 供电开启，已安装模块上电自检完成。')
      if (getInstalledSlot('cc2530Sensor1')) markStep('cc01-install')
    } else {
      state.act.fanOn = false
      state.act.relayOn = false
      state.act.magnetOn = false
      state.act.dcMotorMode = 3
      state.act.alarmOn = false
      logEvent('info', '2号实验箱 12V 电源断开，全部执行器安全归位停止。')
    }
    activeBridge?.onStateSync?.('power', { on })
  }

  function setBusMode(mode: 'rs485' | 'rs232') {
    state.busMode = mode
    logEvent('info', `总线选择开关切换至 ${mode === 'rs485' ? 'AUTO RS485 (0x1F)' : 'MANUAL RS232 (0x1E)'}`)
    activeBridge?.onStateSync?.('busMode', { mode })
  }

  function openSerial(open: boolean) {
    state.serialOpen = open
    logEvent(open ? 'ok' : 'info', open ? `串口 ${state.comPort} 已连通 (${state.hostBaud} bps)` : `串口 ${state.comPort} 已断开`)
    activeBridge?.onStateSync?.('serialOpen', { open })
  }

  function attachDebugger(slotId: SlotId | null) {
    state.debuggerAttachedSlot = slotId
    if (slotId && state.slots[slotId]) {
      const m = SENSOR_MODULES[state.slots[slotId]!]
      logEvent('info', `已接驳 ${m.debuggerName} 仿真排线至 ${slotId}【${m.shortName}】`)
    }
    activeBridge?.onStateSync?.('debugger', { slotId })
  }

  function checkModuleReady(modId: SensorModId): SensorActionResult {
    const spec = SENSOR_MODULES[modId]
    const slot = getInstalledSlot(modId)
    if (!slot) return { ok: false, message: `模块【${spec.shortName}】未安装到底座槽位，请先吸附安装！` }
    if (!state.power) return { ok: false, message: '实验箱未上电（右上角电源键关闭）。' }
    if (!state.serialOpen) return { ok: false, message: '串口通道未打开，请先点击【打开串口】。' }
    const rt = state.modules[modId]
    if (!rt.flashed) return { ok: false, message: `模块【${spec.shortName}】Flash 为空白，请先烧录固件！` }
    if (rt.firmwareConfig.baudRate !== state.hostBaud) {
      return {
        ok: false,
        message: `串口波特率不匹配：上位机 ${state.hostBaud} != 模块固件 ${rt.firmwareConfig.baudRate} bps，收到校验错乱帧！`,
      }
    }
    return { ok: true, message: 'OK' }
  }

  /**
   * 采集指定传感器通道并生成真实 1:1 C 代码等效泛太协议帧
   */
  function readSensor(
    sensorKey: string,
    preferBoard?: SensorModId,
  ): SensorActionResult {
    // 决定源板卡（支持同款传感器运行在 CC2530 与 STM32 之间选择）
    let modId: SensorModId = preferBoard ?? 'stm32Env'
    if (!preferBoard) {
      if (['vibration', 'weight'].includes(sensorKey)) modId = getInstalledSlot('stm32Physics') ? 'stm32Physics' : 'cc2530Sensor1'
      else if (['airQuality'].includes(sensorKey)) modId = 'cc2530Sensor1'
      else if (['hall', 'reed', 'imu'].includes(sensorKey)) modId = getInstalledSlot('stm32Magnetic') ? 'stm32Magnetic' : 'cc2530Sensor2'
      else if (['ultrasonic', 'irBeam'].includes(sensorKey)) modId = 'stm32Detect'
      else if (['pir', 'irReflect'].includes(sensorKey)) modId = getInstalledSlot('stm32Detect') ? 'stm32Detect' : 'cc2530Sensor2'
      else if (['sound', 'color'].includes(sensorKey)) modId = 'stm32Recognition'
      else if (['tempHumi', 'lux', 'dew'].includes(sensorKey)) {
        modId = getInstalledSlot('cc2530Sensor1') && !getInstalledSlot('stm32Env') ? 'cc2530Sensor1' : 'stm32Env'
      } else if (['pm25', 'photo', 'uv'].includes(sensorKey)) modId = 'stm32Env'
      else if (['current', 'voltage'].includes(sensorKey)) modId = 'protoExt'
      else if (['matrixKey', 'touchKey'].includes(sensorKey)) modId = 'stm32Io'
    }

    const ready = checkModuleReady(modId)
    if (!ready.ok) return ready

    const rt = state.modules[modId]
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr

    const emitReport = (cmdCode: number, dataBytes: number[], alarmByte: number, metricLabel: string, metricVal: number, unit: string) => {
      const f = buildFrame({
        commType,
        cmdType: 0x82,
        localId: addr,
        targetId: [0, 0, 0, 0],
        cmdCategory: 0x04,
        cmdCode,
        payload: [0x00, alarmByte & 0xff, ...dataBytes],
      })
      rt.txCount++
      rt.lastTxAt = Date.now()
      const desc = summarizeSensorPayload(f) ?? `${metricLabel}: ${metricVal} ${unit}`
      logPacket({ direction: 'RX', sourceLabel: `${SENSOR_MODULES[modId].shortName} (${bytesToHex(addr.slice(2), ':')})`, summary: desc, hex: f.hex })
      pushSample(metricLabel, metricVal, unit, `0x04 0x${toHexByte(cmdCode)}`)
      return f
    }

    switch (sensorKey) {
      case 'tempHumi': {
        const tRaw = Math.round(state.env.tempC * 10)
        const hRaw = Math.round(state.env.humiPct * 10)
        const fT = emitReport(0x02, [(tRaw >> 8) & 0xff, tRaw & 0xff], state.env.tempC >= rt.firmwareConfig.tempWarnThresholdC ? 0x02 : 0x00, '温度 SHT10', state.env.tempC, '°C')
        emitReport(0x1c, [(hRaw >> 8) & 0xff, hRaw & 0xff], 0x00, '湿度 SHT10', state.env.humiPct, '%RH')
        markStep('cc01-read')
        markStep('st01-read')
        return { ok: true, message: `温度 ${state.env.tempC.toFixed(1)}°C / 湿度 ${state.env.humiPct.toFixed(1)}%RH`, hex: fT.hex }
      }
      case 'dew': {
        const f = emitReport(0x2c, [Math.round(state.env.dewPct) & 0xff], state.env.dewPct > 75 ? 0x02 : 0x00, '结露 HDS10', state.env.dewPct, '%')
        markStep('cc05-read'); markStep('st02-read')
        return { ok: true, message: `结露指数 ${state.env.dewPct}%`, hex: f.hex }
      }
      case 'vibration': {
        const f = emitReport(0x28, [state.env.vibration ? 0x01 : 0x00], state.env.vibration ? 0x02 : 0x00, '机械振动', state.env.vibration ? 1 : 0, '态')
        markStep('cc02-trig'); markStep('st07-vib')
        return { ok: true, message: `振动状态：${state.env.vibration ? '触发 (0x01)' : '静止 (0x00)'}`, hex: f.hex }
      }
      case 'airQuality': {
        const f = emitReport(0x7e, [state.env.mq135Alert ? 0x01 : 0x00], state.env.mq135Alert ? 0x02 : 0x00, '空气质量 MQ135', state.env.mq135Alert ? 1 : 0, '态')
        markStep('cc03-trig')
        return { ok: true, message: state.env.mq135Alert ? 'MQ-135 检测到有害气体告警 (0x01)' : 'MQ-135 空气良好 (0x00)', hex: f.hex }
      }
      case 'lux': {
        const scaled = Math.min(6553, Math.round(state.env.lux / 10))
        const f = emitReport(0x48, [(scaled >> 8) & 0xff, scaled & 0xff], 0x00, '光照 TSL2581', state.env.lux, 'lux')
        markStep('cc04-read'); markStep('st09-lux')
        return { ok: true, message: `TSL2581 光照 ${state.env.lux} lux`, hex: f.hex }
      }
      case 'photo': {
        const f = emitReport(0x08, [state.env.photoRaw & 0xff], 0x00, '光敏 GM5516', state.env.photoRaw, 'ADC')
        markStep('st11-photo')
        return { ok: true, message: `光敏等级 ${state.env.photoRaw}/255`, hex: f.hex }
      }
      case 'pm25': {
        const val = Math.round(state.env.pm25) & 0xffff
        const f = emitReport(0x36, [(val >> 8) & 0xff, val & 0xff], val > 150 ? 0x02 : 0x00, 'PM2.5 粉尘', val, 'ug/m³')
        markStep('st12-pm25')
        return { ok: true, message: `PM2.5 粉尘浓度 ${val} ug/m³`, hex: f.hex }
      }
      case 'uv': {
        const hi = Math.floor(state.env.uvi)
        const lo = Math.round((state.env.uvi - hi) * 10)
        const f = emitReport(0x6a, [hi & 0xff, lo & 0xff], hi >= 6 ? 0x02 : 0x00, '紫外指数 SI1145', state.env.uvi, 'UVI')
        markStep('st15-uv')
        return { ok: true, message: `紫外指数 UVI ${state.env.uvi.toFixed(1)}`, hex: f.hex }
      }
      case 'hall': {
        const adc = Math.round(2048 + state.env.hallFlux * 16)
        const f = emitReport(0x18, [(adc >> 8) & 0xff, adc & 0xff], Math.abs(state.env.hallFlux) > 60 ? 0x02 : 0x00, '霍尔磁场', state.env.hallFlux, 'mT')
        markStep('cc06-mag'); markStep('st04-mag')
        return { ok: true, message: `霍尔磁通 ${state.env.hallFlux} mT (ADC ${adc})`, hex: f.hex }
      }
      case 'reed': {
        const v = state.env.reedClosed ? 1 : 0
        const f = emitReport(0x6e, [0x00, v], 0x00, '干簧管', v, '态')
        markStep('cc07-trig'); markStep('st04-mag')
        return { ok: true, message: `干簧管：${state.env.reedClosed ? '磁吸合 (0x01)' : '断开 (0x00)'}`, hex: f.hex }
      }
      case 'irReflect': {
        const v = state.env.irReflectBlocked ? 1 : 0
        const f = emitReport(0x22, [v, 0x00], 0x00, '红外反射', v, '态')
        markStep('cc08-trig'); markStep('st13-ir')
        return { ok: true, message: `红外反射：${state.env.irReflectBlocked ? '检测到障碍 (0x01)' : '无遮挡 (0x00)'}`, hex: f.hex }
      }
      case 'irBeam': {
        const v = state.env.irBeamBlocked ? 1 : 0
        const f = emitReport(0x4c, [v, 0x00], v ? 0x02 : 0x00, '红外对射', v, '态')
        markStep('st16-beam')
        return { ok: true, message: `红外对射：${state.env.irBeamBlocked ? '光束遮断告警 (0x01)' : '光路畅通 (0x00)'}`, hex: f.hex }
      }
      case 'pir': {
        const v = state.env.pirDetected ? 1 : 0
        const f = emitReport(0x2a, [v, 0x00], v ? 0x02 : 0x00, 'PIR人体', v, '态')
        markStep('cc09-trig'); markStep('st06-pir')
        return { ok: true, message: `PIR 人体感应：${state.env.pirDetected ? '检测到移动人体' : '无人'}`, hex: f.hex }
      }
      case 'ultrasonic': {
        const cm = Math.max(2, Math.min(255, Math.round(state.env.ultrasonicCm)))
        const f = emitReport(0x26, [cm], cm < rt.firmwareConfig.radarWarnDistanceCm ? 0x02 : 0x00, '超声波测距', cm, 'cm')
        markStep('st03-dist')
        return { ok: true, message: `HC-SR04 距离 ${cm} cm`, hex: f.hex }
      }
      case 'weight': {
        const g = Math.max(0, Math.min(5000, Math.round(state.env.weightGrams)))
        const over = g > rt.firmwareConfig.weightAlarmGrams
        const f = emitReport(0x5c, [(g >> 8) & 0xff, g & 0xff], over ? 0x02 : 0x00, 'HX712称重', g, 'g')
        markStep('st05-tare')
        return { ok: true, message: `电子秤 ${g} g${over ? ` (触发 >${rt.firmwareConfig.weightAlarmGrams}g 超重红灯蜂鸣器)` : ''}`, hex: f.hex }
      }
      case 'sound': {
        const mv = Math.max(0, Math.min(3300, Math.round(state.env.soundMv)))
        const noisy = mv > rt.firmwareConfig.soundNoiseMv ? 1 : 0
        const f = emitReport(0x1a, [(mv >> 8) & 0xff, mv & 0xff, noisy], noisy ? 0x02 : 0x00, 'MIC声音', mv, 'mV')
        markStep('st08-snd')
        return { ok: true, message: `声音检测 ${mv} mV · ${noisy ? '高噪告警 NoiseFlag=1' : '环境安静'}`, hex: f.hex }
      }
      case 'color': {
        const [r, g, b] = state.env.colorRgb
        const f = emitReport(0x78, [r & 0xff, g & 0xff, b & 0xff], 0x00, 'TCS3200红通道', r, 'RGB')
        markStep('st10-rgb')
        return { ok: true, message: `颜色识别 RGB(${r}, ${g}, ${b})`, hex: f.hex }
      }
      case 'imu': {
        const p = state.env.imuPitch + 90
        const r = state.env.imuRoll + 90
        const y = state.env.imuYaw
        const f1 = emitReport(0x72, [0x01, (p >> 8) & 0xff, p & 0xff, (r >> 8) & 0xff, r & 0xff, (y >> 8) & 0xff, y & 0xff], 0x00, '九轴俯仰角', state.env.imuPitch, '°')
        emitReport(0x72, [0x02, 0x00, 0x10, 0x00, 0x05, 0x03, 0xe8], 0x00, '九轴Z加速度', 1000, 'mg')
        emitReport(0x72, [0x03, 0x00, 0x02, 0x00, 0x01, 0x00, 0x00], 0x00, '九轴陀螺', 2, '°/s')
        emitReport(0x72, [0x05, 0x01, 0x20, 0x00, 0x45, 0x00, 0x90], 0x00, '九轴磁力计', 288, 'uT')
        markStep('cc10-tilt'); markStep('st14-imu')
        return { ok: true, message: `MPU9250 4 子帧已发送：Pitch ${state.env.imuPitch}° / Roll ${state.env.imuRoll}° / Yaw ${state.env.imuYaw}°`, hex: f1.hex }
      }
      case 'current': {
        const ma = Math.round(state.env.currentMa) & 0xffff
        const over = ma > 1500
        const f = emitReport(0x14, [(ma >> 8) & 0xff, ma & 0xff], over ? 0x02 : 0x00, '工作电流', ma, 'mA')
        markStep('ext04-run')
        return { ok: true, message: `泛太协议电流采集：${ma} mA${over ? ' (过流告警 bit1=1)' : ''}`, hex: f.hex }
      }
      case 'voltage': {
        const vInt = Math.floor(state.env.voltageV)
        const vDec = Math.round((state.env.voltageV - vInt) * 100)
        const lowBat = state.env.voltageV < 10.5
        const f = emitReport(0x3c, [vInt & 0xff, vDec & 0xff], lowBat ? 0x01 : 0x00, '供电电压', state.env.voltageV, 'V')
        markStep('ext05-run')
        return { ok: true, message: `泛太协议电压采集：${state.env.voltageV.toFixed(2)} V${lowBat ? ' (欠压告警 bit0=1)' : ''}`, hex: f.hex }
      }
      default:
        return { ok: false, message: `未知传感通道: ${sensorKey}` }
    }
  }

  function pressMatrixKey(keyVal: number): SensorActionResult {
    const ready = checkModuleReady('stm32Io')
    if (!ready.ok) return ready
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = state.modules.stm32Io.firmwareConfig.rs485Addr
    const f = buildFrame({
      commType,
      cmdType: 0x82,
      localId: addr,
      targetId: [0, 0, 0, 0],
      cmdCategory: 0x04,
      cmdCode: 0x7a,
      payload: [0x00, 0x00, keyVal & 0x0f],
    })
    state.modules.stm32Io.txCount++
    state.act.lastMatrixKey = keyVal & 0x0f
    logPacket({ direction: 'RX', sourceLabel: 'I/O交互模块 (矩阵键盘)', summary: `4×4 按键 S${keyVal & 0x0f} 按下上传`, hex: f.hex })
    markStep('act08-key')
    return { ok: true, message: `矩阵键盘按下 S${keyVal & 0x0f} → 0x04 0x7A`, hex: f.hex }
  }

  function pressTouchKey(keyIdx: number): SensorActionResult {
    const ready = checkModuleReady('stm32Io')
    if (!ready.ok) return ready
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = state.modules.stm32Io.firmwareConfig.rs485Addr
    const f = buildFrame({
      commType,
      cmdType: 0x82,
      localId: addr,
      targetId: [0, 0, 0, 0],
      cmdCategory: 0x04,
      cmdCode: 0x7c,
      payload: [0x00, 0x00, keyIdx & 0x07],
    })
    state.modules.stm32Io.txCount++
    state.act.lastTouchKey = keyIdx & 0x07
    logPacket({ direction: 'RX', sourceLabel: 'I/O交互模块 (TTP229L)', summary: `电容触控 KEY${keyIdx & 0x07} 触发`, hex: f.hex })
    markStep('act09-touch')
    return { ok: true, message: `TTP229L 触控按键 KEY${keyIdx & 0x07} → 0x04 0x7C`, hex: f.hex }
  }

  function controlSwitchActuator(
    kind: 'fan' | 'relay' | 'magnet',
    turnOn: boolean,
  ): SensorActionResult {
    const ready = checkModuleReady('stm32Switch')
    if (!ready.ok) return ready
    const rt = state.modules.stm32Switch
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr

    const codeDown = kind === 'fan' ? 0x2b : kind === 'relay' ? 0x03 : 0x4d
    const codeUp = (codeDown + 1) & 0xff
    const wasOn = kind === 'fan' ? state.act.fanOn : kind === 'relay' ? state.act.relayOn : state.act.magnetOn
    let statusMask: number
    if (turnOn) {
      statusMask = wasOn ? 0x03 : 0x01
    } else {
      statusMask = !wasOn ? 0x0c : 0x04
    }
    if (kind === 'fan') {
      state.act.fanOn = turnOn
      state.act.fanBitmask = statusMask
      markStep('act01-run')
    } else if (kind === 'relay') {
      state.act.relayOn = turnOn
      state.act.relayBitmask = statusMask
      markStep('act02-run')
    } else {
      state.act.magnetOn = turnOn
      state.act.magnetBitmask = statusMask
      markStep('act03-run')
    }

    const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: codeDown, payload: [turnOn ? 0x01 : 0x02] })
    const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: codeUp, payload: [statusMask, 0x00, 0x01, ...RTC_8B] })
    rt.rxCount++
    rt.txCount++
    const labelMap = { fan: '直流风扇', relay: '工业继电器', magnet: '电磁铁' }
    logPacket({ direction: 'TX', sourceLabel: 'PC → 开关控制板', summary: `${labelMap[kind]} ${turnOn ? '开通 (01)' : '断开 (02)'}`, hex: downF.hex })
    logPacket({ direction: 'RX', sourceLabel: `开关控制板 (${bytesToHex(addr.slice(2), ':')})`, summary: `${labelMap[kind]} 应答掩码 0x${toHexByte(statusMask)}`, hex: upF.hex })
    return { ok: true, message: `${labelMap[kind]} 已${turnOn ? '开通' : '断开'}（状态掩码 0x${toHexByte(statusMask)}）`, hex: downF.hex }
  }

  function controlMotorActuator(
    opts:
      | { kind: 'stepper'; dir: 1 | 2; angleDeg: number }
      | { kind: 'dcMotor'; mode: 1 | 2 | 3 }
      | { kind: 'servo'; angleDeg: number },
  ): SensorActionResult {
    const ready = checkModuleReady('stm32Actuator')
    if (!ready.ok) return ready
    const rt = state.modules.stm32Actuator
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr

    if (opts.kind === 'stepper') {
      const deg = Math.max(15, Math.min(360, Math.round(opts.angleDeg)))
      state.act.stepperDir = opts.dir
      state.act.stepperAngleDeg =
        (state.act.stepperAngleDeg + (opts.dir === 1 ? deg : -deg) + 3600) % 360
      const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x59, payload: [opts.dir, (deg >> 8) & 0xff, deg & 0xff] })
      const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x5a, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
      rt.rxCount++; rt.txCount++
      logPacket({ direction: 'TX', sourceLabel: 'PC → 执行器模块', summary: `28BYJ-48 步进 ${opts.dir === 1 ? '正转' : '反转'} ${deg}° (${Math.round((deg * 4076) / 360)} 拍)`, hex: downF.hex })
      logPacket({ direction: 'RX', sourceLabel: '执行器模块 (02:0B)', summary: '0x06 0x5A 步进完成应答', hex: upF.hex })
      markStep('act04-run')
      return { ok: true, message: `28BYJ-48 ${opts.dir === 1 ? '正转' : '反转'} ${deg}°，当前指针 ${state.act.stepperAngleDeg}°`, hex: downF.hex }
    }

    if (opts.kind === 'dcMotor') {
      state.act.dcMotorMode = opts.mode
      const modeName = opts.mode === 1 ? '正转' : opts.mode === 2 ? '反转' : '停止'
      const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x25, payload: [opts.mode] })
      const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x26, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
      rt.rxCount++; rt.txCount++
      logPacket({ direction: 'TX', sourceLabel: 'PC → 执行器模块', summary: `减速直流电机 ${modeName}`, hex: downF.hex })
      logPacket({ direction: 'RX', sourceLabel: '执行器模块 (02:0B)', summary: `0x06 0x26 ${modeName} 应答`, hex: upF.hex })
      markStep('act05-run')
      return { ok: true, message: `减速电机切换为：${modeName}`, hex: downF.hex }
    }

    const angle = Math.max(0, Math.min(180, Math.round(opts.angleDeg)))
    state.act.servoAngleDeg = angle
    const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x51, payload: [angle & 0xff] })
    const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x52, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
    rt.rxCount++; rt.txCount++
    logPacket({ direction: 'TX', sourceLabel: 'PC → 执行器模块', summary: `PWM 舵机目标 ${angle}° (脉宽 ${(0.5 + (angle / 180) * 2).toFixed(2)}ms / 20ms)`, hex: downF.hex })
    logPacket({ direction: 'RX', sourceLabel: '执行器模块 (02:0B)', summary: '0x06 0x52 舵机定位应答', hex: upF.hex })
    markStep('act06-run')
    return { ok: true, message: `PWM 舵机已转至 ${angle}°`, hex: downF.hex }
  }

  function controlAlarm(turnOn: boolean): SensorActionResult {
    const ready = checkModuleReady('stm32Io')
    if (!ready.ok) return ready
    const rt = state.modules.stm32Io
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr
    state.act.alarmOn = turnOn
    const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x5b, payload: [turnOn ? 0x01 : 0x02] })
    const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x5c, payload: [turnOn ? 0x01 : 0x02, 0x00, 0x01, ...RTC_8B] })
    rt.rxCount++; rt.txCount++
    logPacket({ direction: 'TX', sourceLabel: 'PC → I/O 交互板', summary: `声光报警器 ${turnOn ? '开启' : '关闭'}`, hex: downF.hex })
    logPacket({ direction: 'RX', sourceLabel: 'I/O 交互板 (02:05)', summary: '0x06 0x5C 报警控制应答', hex: upF.hex })
    return { ok: true, message: `声光报警器已${turnOn ? '开启' : '关闭'}`, hex: downF.hex }
  }

  function speakSpeech(text: string): SensorActionResult {
    const ready = checkModuleReady('stm32Recognition')
    if (!ready.ok) return ready
    const msg = text.trim() || '欢迎学习 SeaIOT 嵌入式传感实训'
    const rt = state.modules.stm32Recognition
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr
    const encoded = Array.from(new TextEncoder().encode(msg)).slice(0, 48)
    state.act.lastSpeechText = msg
    const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x53, payload: encoded })
    const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x54, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
    rt.rxCount++; rt.txCount++
    logPacket({ direction: 'TX', sourceLabel: 'PC → 识别类模块', summary: `SYN6288 播报: "${msg}"`, hex: downF.hex })
    logPacket({ direction: 'RX', sourceLabel: '识别类模块 (02:09)', summary: '0x06 0x54 语音播放应答', hex: upF.hex })
    markStep('act07-run')
    return { ok: true, message: `SYN6288 语音合成已触发：“${msg}”`, hex: downF.hex }
  }

  function controlProtocolPeripheral(
    opts:
      | { kind: 'nixie'; d1: number; d2: number }
      | { kind: 'dotMatrix'; rows: number[] }
      | { kind: 'oled'; text: string },
  ): SensorActionResult {
    const ready = checkModuleReady('protoExt')
    if (!ready.ok) return ready
    const rt = state.modules.protoExt
    const commType = state.busMode === 'rs485' ? 0x1f : 0x1e
    const addr = rt.firmwareConfig.rs485Addr

    if (opts.kind === 'nixie') {
      const a = Math.max(0, Math.min(9, Math.floor(opts.d1)))
      const b = Math.max(0, Math.min(9, Math.floor(opts.d2)))
      state.act.nixieDigits = [a, b]
      const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x55, payload: [a, b, ...RTC_8B] })
      const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x56, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
      rt.rxCount++; rt.txCount++
      logPacket({ direction: 'TX', sourceLabel: 'PC → 扩展显示板 (纯协议)', summary: `数码管显示 "${a}${b}" (0x06 0x55)`, hex: downF.hex })
      logPacket({ direction: 'RX', sourceLabel: '扩展显示板 (02:06)', summary: '0x06 0x56 显示应答', hex: upF.hex })
      markStep('ext01-run')
      return { ok: true, message: `双位数码管已显示 ${a}${b}`, hex: downF.hex }
    }

    if (opts.kind === 'dotMatrix') {
      const rows = opts.rows.slice(0, 8).map((v) => v & 0xff)
      while (rows.length < 8) rows.push(0)
      state.act.dotMatrixRows = rows
      const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x29, payload: [0x00, 0x00, ...rows, 0x00, 0x00, ...RTC_8B] })
      const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x2a, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
      rt.rxCount++; rt.txCount++
      logPacket({ direction: 'TX', sourceLabel: 'PC → 扩展显示板 (纯协议)', summary: `8×8 LED 点阵更新 (0x06 0x29)`, hex: downF.hex })
      logPacket({ direction: 'RX', sourceLabel: '扩展显示板 (02:06)', summary: '0x06 0x2A 点阵确认', hex: upF.hex })
      markStep('ext02-run')
      return { ok: true, message: '8×8 LED 点阵图已下发并点亮', hex: downF.hex }
    }

    const txt = (opts.text || 'OK').slice(0, 16)
    state.act.oledText = txt
    const ascii = Array.from(txt).map((c) => c.charCodeAt(0) & 0xff)
    const downF = buildFrame({ commType, targetId: addr, cmdCategory: 0x06, cmdCode: 0x57, payload: ascii })
    const upF = buildFrame({ commType, cmdType: 0x82, localId: addr, targetId: [0, 0, 0, 0], cmdCategory: 0x06, cmdCode: 0x58, payload: [0x01, 0x00, 0x01, ...RTC_8B] })
    rt.rxCount++; rt.txCount++
    logPacket({ direction: 'TX', sourceLabel: 'PC → 扩展显示板 (纯协议)', summary: `OLED 显示 "${txt}" (0x06 0x57)`, hex: downF.hex })
    logPacket({ direction: 'RX', sourceLabel: '扩展显示板 (02:06)', summary: '0x06 0x58 OLED 应答', hex: upF.hex })
    markStep('ext03-run')
    return { ok: true, message: `OLED 屏幕已刷新为 "${txt}"`, hex: downF.hex }
  }

  /**
   * 教材项目 17：智能风扇温控仪闭环评估
   */
  function evaluateThermostatLoop(): SensorActionResult {
    const envOk = checkModuleReady('stm32Env')
    if (!envOk.ok) return envOk
    const swOk = checkModuleReady('stm32Switch')
    if (!swOk.ok) return swOk

    readSensor('tempHumi', 'stm32Env')
    const thresh = state.modules.stm32Env.firmwareConfig.tempWarnThresholdC
    const shouldCool = state.env.tempC >= thresh
    if (shouldCool !== state.act.fanOn) {
      controlSwitchActuator('fan', shouldCool)
    }
    markStep('st17-loop')
    logEvent(
      shouldCool ? 'warn' : 'ok',
      `[温控仪闭环] 当前温度 ${state.env.tempC.toFixed(1)}°C ${shouldCool ? '>=' : '<'} 阈值 ${thresh}°C -> 风扇${shouldCool ? '自动启动降温' : '关闭待机'}`,
    )
    return {
      ok: true,
      message: `温控闭环：${state.env.tempC.toFixed(1)}°C (阈值 ${thresh}°C) → 风扇已${shouldCool ? '开启' : '关闭'}`,
    }
  }

  /**
   * 教材项目 18：倒车雷达三板联动评估 (超声波 + IO报警器 + SYN6288 语音)
   */
  function evaluateRadarLoop(): SensorActionResult {
    const detOk = checkModuleReady('stm32Detect')
    if (!detOk.ok) return detOk
    const ioOk = checkModuleReady('stm32Io')
    if (!ioOk.ok) return ioOk

    readSensor('ultrasonic', 'stm32Detect')
    const warnDist = state.modules.stm32Detect.firmwareConfig.radarWarnDistanceCm
    const d = state.env.ultrasonicCm
    const danger = d <= warnDist
    if (danger !== state.act.alarmOn) {
      controlAlarm(danger)
    }
    if (danger && getInstalledSlot('stm32Recognition')) {
      speakSpeech(`警告！后方障碍物仅 ${Math.round(d)} 厘米`)
    }
    markStep('st18-loop')
    logEvent(
      danger ? 'warn' : 'ok',
      `[倒车雷达闭环] 测距 ${Math.round(d)}cm ${danger ? '<=' : '>'} 警戒 ${warnDist}cm -> 声光报警${danger ? '已触发' : '解除'}`,
    )
    return {
      ok: true,
      message: `倒车雷达：${Math.round(d)} cm (警戒 ${warnDist} cm) → 报警器${danger ? '拉响预警' : '安全关闭'}`,
    }
  }

  function compileAndFlashModule(modId: SensorModId, sourceCode: string): SensorActionResult & { logs: string[] } {
    const slot = getInstalledSlot(modId)
    const spec = SENSOR_MODULES[modId]
    if (!slot || state.debuggerAttachedSlot !== slot) {
      return {
        ok: false,
        message: `请先将【${spec.shortName}】安装到底座并在板卡按钮连接 ${spec.debuggerName} 排线！`,
        logs: [`Error: 未检测到 ${spec.debuggerName} 硬件连接。`],
      }
    }
    const res = compileSensorFirmware(modId, sourceCode)
    if (!res.ok || !res.config) {
      logEvent('error', `${spec.shortName} 编译失败 (${res.errors.length} 错误)`)
      return { ok: false, message: res.errors[0] ?? '编译错误', logs: res.logs }
    }
    const rt = state.modules[modId]
    rt.sourceCode = sourceCode
    rt.firmwareConfig = res.config
    rt.flashed = true
    rt.isCustomFirmware = true
    rt.firmwareVersion = `Custom-${bytesToHex(res.config.rs485Addr.slice(2), '')}`
    logEvent('ok', `${spec.debuggerName} 下载成功：${res.hexName} (RS485=${bytesToHex(res.config.rs485Addr)}, ${res.config.baudRate}bps)`)
    return { ok: true, message: `烧录成功 (${res.hexName})`, logs: res.logs }
  }

  function eraseModuleFirmware(modId: SensorModId): SensorActionResult {
    const slot = getInstalledSlot(modId)
    if (!slot || state.debuggerAttachedSlot !== slot) {
      return { ok: false, message: '请先接驳调试器排线再擦除芯片。' }
    }
    state.modules[modId].flashed = false
    state.modules[modId].firmwareVersion = 'BLANK'
    logEvent('warn', `已擦除 ${SENSOR_MODULES[modId].shortName} Flash`)
    return { ok: true, message: '已擦除模块芯片' }
  }

  function sendCustomHex(hexInput: string): SensorActionResult {
    const parsed = parseFrame(hexInput)
    if (!parsed.ok) return { ok: false, message: parsed.error }
    if (!state.power || !state.serialOpen) {
      return { ok: false, message: '请先上电并打开串口后再发送自定义帧。' }
    }
    const segs = annotateSensorFrame(parsed.frame)
    const cmdDesc = segs.find((s) => s.label === '指令码')?.meaning ?? '泛太帧'
    logPacket({ direction: 'TX', sourceLabel: '自定义 HEX 下发', summary: cmdDesc, hex: parsed.frame.hex })

    // 若目标为 1号箱 (01:xx) 或 3号箱 (03:xx)，经跨箱总线桥转发
    if ((parsed.frame.targetId[2] === 0x01 || parsed.frame.targetId[2] === 0x03) && activeBridge?.onDispatchExternalFrame) {
      const extRes = activeBridge.onDispatchExternalFrame(parsed.frame.hex)
      if (extRes) return extRes
    }

    // 匹配本地控制或采集响应
    const { cmdCategory, cmdCode, payload } = parsed.frame
    if (cmdCategory === 0x06) {
      if (cmdCode === 0x2b) return controlSwitchActuator('fan', (payload[0] ?? 1) === 1)
      if (cmdCode === 0x03) return controlSwitchActuator('relay', (payload[0] ?? 1) === 1)
      if (cmdCode === 0x4d) return controlSwitchActuator('magnet', (payload[0] ?? 1) === 1)
      if (cmdCode === 0x5b) return controlAlarm((payload[0] ?? 1) === 1)
      if (cmdCode === 0x51) return controlMotorActuator({ kind: 'servo', angleDeg: payload[0] ?? 90 })
      if (cmdCode === 0x59 && payload.length >= 3) {
        return controlMotorActuator({ kind: 'stepper', dir: payload[0] === 2 ? 2 : 1, angleDeg: (payload[1] << 8) | payload[2] })
      }
      if (cmdCode === 0x25) return controlMotorActuator({ kind: 'dcMotor', mode: ((payload[0] ?? 1) as 1 | 2 | 3) })
      if (cmdCode === 0x55 && payload.length >= 2) return controlProtocolPeripheral({ kind: 'nixie', d1: payload[0], d2: payload[1] })
      if (cmdCode === 0x57) {
        return controlProtocolPeripheral({ kind: 'oled', text: payload.map((b) => String.fromCharCode(b)).join('') })
      }
    }
    if (cmdCategory === 0x04) {
      if (cmdCode === 0x01 || cmdCode === 0x1b) return readSensor('tempHumi')
      if (cmdCode === 0x25) return readSensor('ultrasonic', 'stm32Detect')
      if (cmdCode === 0x13) return readSensor('current', 'protoExt')
      if (cmdCode === 0x3b) return readSensor('voltage', 'protoExt')
      if (cmdCode === 0x35) return readSensor('pm25', 'stm32Env')
      if (cmdCode === 0x47) return readSensor('lux')
    }
    return { ok: true, message: `校验并发送成功：${cmdDesc}`, hex: parsed.frame.hex }
  }

  function setupExperimentQuick(expId: string) {
    if (activeBridge?.onQuickSetup?.(expId)) return
    const exp = SENSOR_EXPERIMENTS.find((e) => e.id === expId)
    if (!exp) return
    state.activeExperimentId = expId
    state.power = false
    for (const s of SLOTS) state.slots[s.id] = null

    const smallPool: SlotId[] = ['SL01T', 'SL02T', 'SL03T', 'SL04T', 'SL05T', 'SL06T']
    const largePool: SlotId[] = ['SL07T', 'SL08T']

    for (const modId of exp.requiredModules) {
      const spec = SENSOR_MODULES[modId]
      const pref = exp.preferredSlots[modId]
      let targetSlot: SlotId | undefined
      if (pref && !state.slots[pref] && SLOTS.find((s) => s.id === pref)?.size === spec.slotSize) {
        targetSlot = pref
      } else if (spec.slotSize === 'large') {
        targetSlot = largePool.find((id) => !state.slots[id])
      } else {
        targetSlot = smallPool.find((id) => !state.slots[id])
      }
      if (targetSlot) {
        state.slots[targetSlot] = modId
        state.modules[modId].flashed = true
        state.modules[modId].firmwareConfig.baudRate = 57600
      }
    }

    state.hostBaud = 57600
    state.serialOpen = true
    state.power = true
    state.thermostatAutoEnabled = expId === 'st-17'
    state.radarAutoEnabled = expId === 'st-18'

    if (expId === 'st-17') {
      markStep('st17-wire')
      if (state.env.tempC < 29) state.env.tempC = 31.2
    } else if (expId === 'st-18') {
      markStep('st18-wire')
      if (state.env.ultrasonicCm > 45) state.env.ultrasonicCm = 32
    }
    if (exp.requiredModules.includes('stm32Env')) markStep('st01-slot')
    if (exp.requiredModules.includes('cc2530Sensor1')) markStep('cc01-install')

    logEvent('ok', `一键配齐【${exp.code} ${exp.title}】所需全部硬件模块 (${exp.requiredModules.length} 块) 并上电连通串口`)
  }

  function resetToFactory() {
    if (activeBridge?.onResetToFactory?.()) return
    const fresh = createInitialSensorSnapshot()
    Object.assign(state, fresh)
    logEvent('ok', '已执行 2号实验箱（传感器与执行器）出厂恢复：全部硬件槽位与状态已重置。')
  }

  function setBridge(b: SensorCrossBoxBridge | null) {
    activeBridge = b
  }

  function setHostBaud(baud: number) {
    state.hostBaud = baud
    activeBridge?.onStateSync?.('hostBaud', { baud })
  }

  return {
    state,
    setBridge,
    setHostBaud,
    logPacket,
    logEvent,
    getInstalledSlot,
    installModule,
    detachModule,
    setPower,
    setBusMode,
    openSerial,
    attachDebugger,
    readSensor,
    pressMatrixKey,
    pressTouchKey,
    controlSwitchActuator,
    controlMotorActuator,
    controlAlarm,
    speakSpeech,
    controlProtocolPeripheral,
    evaluateThermostatLoop,
    evaluateRadarLoop,
    compileAndFlashModule,
    eraseModuleFirmware,
    sendCustomHex,
    setupExperimentQuick,
    resetToFactory,
    markStep,
  }
}

export type SensorSimulator = ReturnType<typeof createSensorSimulator>

/**
 * 2号实验箱双工具链（IAR EW8051 for CC2530 / Keil MDK5 for STM32）模拟编译器
 */
import { scanCSourceDefines } from '../../ftable-shared/platform.ts'
import { SENSOR_MODULES, type SensorModId } from './catalog.ts'

export const VALID_SENSOR_BAUDS = [9600, 19200, 38400, 57600, 115200] as const

export interface SensorFirmwareConfig {
  rs485Addr: [number, number, number, number]
  baudRate: number
  reportIntervalMs: number
  tempWarnThresholdC: number
  radarWarnDistanceCm: number
  weightAlarmGrams: number
  soundNoiseMv: number
  linkFanAddrL: number
  linkAlarmAddrL: number
}

export interface SensorCompileResult {
  ok: boolean
  config?: SensorFirmwareConfig
  logs: string[]
  errors: string[]
  hexName: string
  codeSizeBytes: number
}

export function compileSensorFirmware(moduleId: SensorModId, sourceCode: string): SensorCompileResult {
  const spec = SENSOR_MODULES[moduleId]
  const isIar = spec.toolchain.includes('IAR')
  const hexName = `${moduleId}.hex`

  const logs: string[] = isIar
    ? [
        `IAR C/C++ Compiler V8.10.1 (8051) — ${spec.mcu}`,
        `compiling main.c...`,
        `compiling UART.c...`,
      ]
    : [
        `*** Using Compiler 'V5.06 update 7 (build 960)', Keil MDK-ARM`,
        `Rebuild target '${spec.modelCode}'`,
        `compiling main.c...`,
        `compiling UARTS1.c...`,
        `compiling 24cxx.c...`,
      ]

  if (spec.isProtocolOnly) {
    return {
      ok: true,
      config: createDefaultSensorConfig(moduleId),
      logs: ['[协议纯仿真扩展板] 按《泛太物联网通信协议》初始化 0x06/0x04 处理表 (0 Error).'],
      errors: [],
      hexName,
      codeSizeBytes: 8192,
    }
  }

  const scan = scanCSourceDefines(sourceCode, 'main')
  const errors = [...scan.errors]
  const { defines } = scan

  const addrH = defines.MODULE_RS485_ADDR_H?.value ?? spec.defaultAddr[2]
  const addrL = defines.MODULE_RS485_ADDR_L?.value ?? spec.defaultAddr[3]
  if (addrH < 0 || addrH > 0xff || addrL < 0 || addrL > 0xff) {
    errors.push(`main.c: error: RS485 地址高位/末位字节须在 0x00 ~ 0xFF 之间`)
  }

  const baudRate = defines.USART1_BAUDRATE?.value ?? spec.defaultBaud
  if (!(VALID_SENSOR_BAUDS as readonly number[]).includes(baudRate)) {
    errors.push(`UARTS1.c(${defines.USART1_BAUDRATE?.line ?? 1}): error: 不支持波特率 ${baudRate} (可选 9600/19200/38400/57600/115200)`)
  }

  const reportIntervalMs = defines.REPORT_INTERVAL_MS?.value ?? 1000
  if (reportIntervalMs < 100 || reportIntervalMs > 60000) {
    errors.push(`main.c: error: REPORT_INTERVAL_MS 须在 100 ~ 60000 ms`)
  }

  const tempWarnThresholdC = defines.TEMP_WARN_THRESHOLD?.value ?? 28
  if (tempWarnThresholdC < 0 || tempWarnThresholdC > 85) {
    errors.push(`main.c: error: TEMP_WARN_THRESHOLD 须在 0 ~ 85°C`)
  }

  const radarWarnDistanceCm = defines.RADAR_WARN_DISTANCE_CM?.value ?? 40
  if (radarWarnDistanceCm < 5 || radarWarnDistanceCm > 250) {
    errors.push(`main.c: error: RADAR_WARN_DISTANCE_CM 须在 5 ~ 250 cm`)
  }

  const weightAlarmGrams = defines.WEIGHT_ALARM_GRAMS?.value ?? 800
  const soundNoiseMv = defines.SOUND_NOISE_MV?.value ?? 1650
  const linkFanAddrL = (defines.LINK_FAN_ADDR_L?.value ?? 0x04) & 0xff
  const linkAlarmAddrL = (defines.LINK_ALARM_ADDR_L?.value ?? 0x05) & 0xff

  if (errors.length > 0) {
    logs.push(...errors)
    logs.push(`Build failed with ${errors.length} error(s).`)
    return { ok: false, logs, errors, hexName, codeSizeBytes: 0 }
  }

  const codeSizeBytes = (isIar ? 18420 : 24680) + (sourceCode.length % 1024)
  logs.push(`linking -> ".\\OBJ\\${hexName}"`)
  logs.push(`Program Size: Code=${codeSizeBytes} RO-data=912 RW-data=88 ZI-data=1024`)
  logs.push(`0 Error(s), 0 Warning(s) — 可通过 ${spec.debuggerName} 下载`)

  return {
    ok: true,
    config: {
      rs485Addr: [0x00, 0x00, addrH & 0xff, addrL & 0xff],
      baudRate,
      reportIntervalMs,
      tempWarnThresholdC,
      radarWarnDistanceCm,
      weightAlarmGrams,
      soundNoiseMv,
      linkFanAddrL,
      linkAlarmAddrL,
    },
    logs,
    errors: [],
    hexName,
    codeSizeBytes,
  }
}

export function createDefaultSensorConfig(moduleId: SensorModId): SensorFirmwareConfig {
  const spec = SENSOR_MODULES[moduleId]
  return {
    rs485Addr: [...spec.defaultAddr],
    baudRate: spec.defaultBaud,
    reportIntervalMs: 1000,
    tempWarnThresholdC: moduleId === 'stm32Env' ? 28 : 30,
    radarWarnDistanceCm: 40,
    weightAlarmGrams: 800,
    soundNoiseMv: 1650,
    linkFanAddrL: 0x04,
    linkAlarmAddrL: 0x05,
  }
}

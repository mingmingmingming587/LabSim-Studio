/**
 * IAR EW8051 (icc8051) + CC Debugger 虚拟编译器与固件配置解析器
 */
import { scanCSourceDefines } from '../../ftable-shared/platform.ts'
import { ZB_MODULES, type ZbNodeId, type ZbRole } from './catalog.ts'

export const VALID_ZB_BAUDS = [38400, 57600, 115200] as const

export interface ZbFirmwareConfig {
  role: ZbRole
  panId: number
  channel: number
  baudRate: number
  groupId: number
  intervalMs: number
  sensorMode: number
}

export interface ZbCompileResult {
  ok: boolean
  config?: ZbFirmwareConfig
  logs: string[]
  errors: string[]
  hexName: string
  codeSizeBytes: number
}

const ROLE_FROM_NUM: Record<number, ZbRole> = {
  0: 'COORDINATOR',
  1: 'ROUTER',
  2: 'ENDDEVICE',
}

export function compileZbFirmwareSource(nodeId: ZbNodeId, sourceCode: string): ZbCompileResult {
  const spec = ZB_MODULES[nodeId]
  const hexName = `${spec.id}.hex`
  const logs: string[] = [
    `IAR C/C++ Compiler V8.10.1 (8051) — CC2530F256 (${spec.modelCode})`,
    `compiling SampleApp.c...`,
    `compiling OSAL_SampleApp.c...`,
    `reading f8wConfig.cfg macros...`,
  ]

  const scan = scanCSourceDefines(sourceCode, 'main')
  const errors = [...scan.errors]
  const { defines } = scan

  const roleCode = defines.ZB_ROLE?.value ?? (spec.defaultRole === 'COORDINATOR' ? 0 : spec.defaultRole === 'ROUTER' ? 1 : 2)
  if (![0, 1, 2].includes(roleCode)) {
    errors.push(`SampleApp.c(${defines.ZB_ROLE?.line ?? 1}): error: ZB_ROLE 须为 0(Coordinator) / 1(Router) / 2(EndDevice)`)
  }
  const role: ZbRole = ROLE_FROM_NUM[roleCode] ?? spec.defaultRole

  const panId = defines.ZDAPP_CONFIG_PAN_ID?.value ?? 0x0015
  if (panId < 0 || panId > 0xffff) {
    errors.push(`f8wConfig.cfg(${defines.ZDAPP_CONFIG_PAN_ID?.line ?? 1}): error: PAN_ID 须在 0x0000 ~ 0xFFFF`)
  }

  const channel = defines.DEFAULT_CHANLIST_CH?.value ?? 11
  if (channel < 11 || channel > 26) {
    errors.push(`f8wConfig.cfg(${defines.DEFAULT_CHANLIST_CH?.line ?? 1}): error: IEEE 802.15.4 信道号须在 11 ~ 26 之间`)
  }

  const baudRate = defines.MT_UART_BAUDRATE?.value ?? 57600
  if (!(VALID_ZB_BAUDS as readonly number[]).includes(baudRate)) {
    errors.push(`MT_UART.h(${defines.MT_UART_BAUDRATE?.line ?? 1}): error: 不支持波特率 ${baudRate} (可选 38400/57600/115200)`)
  }

  const groupId = defines.SAMPLEAPP_GROUP_ID?.value ?? 0x0001
  const intervalMs = defines.PERIODIC_TIMEOUT_MS?.value ?? 1000
  if (intervalMs < 200 || intervalMs > 60000) {
    errors.push(`SampleApp.h: error: PERIODIC_TIMEOUT_MS 须在 200 ~ 60000 ms`)
  }

  const sensorMode = defines.SENSOR_TYPE_CODE?.value ?? 0

  if (errors.length > 0) {
    logs.push(...errors)
    logs.push(`Fatal Error[e]: ${errors.length} error(s) in configuration; .hex not generated.`)
    return { ok: false, logs, errors, hexName, codeSizeBytes: 0 }
  }

  const codeSizeBytes = 98420 + (sourceCode.length % 2048)
  logs.push(`xlink.exe -f lnk51ew_cc2530b.xcl -> ${hexName}`)
  logs.push(`126 428 bytes of CODE memory (+ ${codeSizeBytes % 512} DATA)`)
  logs.push(`Errors: none · Warnings: none · Ready for SmartRF CC Debugger`)

  return {
    ok: true,
    config: { role, panId, channel, baudRate, groupId, intervalMs, sensorMode },
    logs,
    errors: [],
    hexName,
    codeSizeBytes,
  }
}

export function createDefaultZbConfig(nodeId: ZbNodeId): ZbFirmwareConfig {
  const res = compileZbFirmwareSource(nodeId, ZB_MODULES[nodeId].defaultFirmwareCode)
  if (res.ok && res.config) return res.config
  const spec = ZB_MODULES[nodeId]
  return {
    role: spec.defaultRole,
    panId: 0x0015,
    channel: 11,
    baudRate: 57600,
    groupId: 0x0001,
    intervalMs: 1000,
    sensorMode: 0,
  }
}

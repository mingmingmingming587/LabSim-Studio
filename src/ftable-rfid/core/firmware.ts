/**
 * 方案二核心：Keil MDK5 模拟编译器与 J-Link 虚拟烧录配置解析器
 * 解析用户在网页 C 代码编辑器中修改的 #define 参数并校验语法，烧录后实时改变虚拟模块硬件行为
 */

import { MODULES, type ModuleId } from './catalog.ts'

export const VALID_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const

export interface FirmwareConfig {
  rs485Addr: [number, number, number, number]
  baudRate: number
  beepOnSuccess: boolean
  antennaAutoOn: boolean
  extras: Record<string, number>
  /** 保留原始宏字面量（如带前导零的 6 位数字支付密码 012345） */
  rawExtras?: Record<string, string>
}

export interface CompileResult {
  ok: boolean
  config?: FirmwareConfig
  logs: string[]
  errors: string[]
  hexName: string
  codeSizeBytes: number
}

function parseCNumber(raw: string): number | null {
  const s = raw.trim().replace(/[uUlL]+$/, '')
  if (/^0[xX][0-9a-fA-F]+$/.test(s)) return Number.parseInt(s, 16)
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10)
  return null
}

export function compileFirmwareSource(moduleId: ModuleId, sourceCode: string): CompileResult {
  const spec = MODULES[moduleId]
  const logs: string[] = [
    `*** Using Compiler 'V5.06 update 7 (build 960)', folder: 'C:\\Keil_v5\\ARM\\ARMCC\\Bin'`,
    `Rebuild target '${spec.modelCode}'`,
    `compiling main.c...`,
    `compiling protocal.c...`,
    `compiling usart.c...`,
  ]
  const errors: string[] = []

  // 1. 基础 C 语法检查（花括号配对、main 入口）
  let braceDepth = 0
  const lines = sourceCode.split(/\r?\n/)
  const defines: Record<string, { value: number; raw: string; line: number }> = {}

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    // 去掉行尾 // 注释
    const clean = lines[i].replace(/\/\/.*$/, '').trim()
    for (const ch of clean) {
      if (ch === '{') braceDepth++
      else if (ch === '}') braceDepth--
    }
    if (braceDepth < 0) {
      errors.push(`main.c(${lineNo}): error: #169: expected a declaration (多余的 '}')`)
      braceDepth = 0
    }

    if (clean.startsWith('#define')) {
      const m = clean.match(/^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/)
      if (!m) {
        errors.push(`main.c(${lineNo}): error: #40: #define 宏定义格式错误`)
        continue
      }
      const [, name, expr] = m
      const parsed = parseCNumber(expr)
      if (parsed === null) {
        errors.push(`main.c(${lineNo}): error: #29: 宏 ${name} 需要整数或十六进制常量，实际为 "${expr}"`)
      } else {
        defines[name] = { value: parsed, raw: expr.trim().replace(/[uUlL]+$/, ''), line: lineNo }
      }
    }
  }

  if (braceDepth !== 0) {
    errors.push(`main.c(${lines.length}): error: #67: 花括号 '{' 与 '}' 未闭合`)
  }
  if (!/\bmain\s*\(/.test(sourceCode)) {
    errors.push(`main.c: error: L6218E: Undefined symbol main (缺少入口函数 main)`)
  }

  // 2. 校验通用硬件宏
  let rs485Addr: [number, number, number, number] = [...spec.defaultAddr]
  if (moduleId === 'rf24gTag') {
    const b0 = defines.TAG_WIRELESS_ID_B0?.value ?? spec.defaultAddr[0]
    const b1 = defines.TAG_WIRELESS_ID_B1?.value ?? spec.defaultAddr[1]
    const b2 = defines.TAG_WIRELESS_ID_B2?.value ?? spec.defaultAddr[2]
    const b3 = defines.TAG_WIRELESS_ID_B3?.value ?? spec.defaultAddr[3]
    if ([b0, b1, b2, b3].some((v) => v < 0 || v > 0xff)) {
      errors.push(`main.c: error: 有源标签无线 ID 字节必须在 0x00 ~ 0xFF 范围内`)
    }
    rs485Addr = [b0 & 0xff, b1 & 0xff, b2 & 0xff, b3 & 0xff]
  } else {
    const ah = defines.MODULE_RS485_ADDR_H?.value ?? spec.defaultAddr[2]
    const al = defines.MODULE_RS485_ADDR_L?.value ?? spec.defaultAddr[3]
    if (ah < 0 || ah > 0xff || al < 0 || al > 0xff) {
      errors.push(`main.c: error: RS485 地址字节必须在 0x00 ~ 0xFF 范围内`)
    }
    rs485Addr = [0x00, 0x00, ah & 0xff, al & 0xff]
  }

  const baudRate = defines.USART1_BAUDRATE?.value ?? spec.defaultBaud
  if (moduleId !== 'rf24gTag' && !(VALID_BAUD_RATES as readonly number[]).includes(baudRate)) {
    errors.push(
      `main.c(${defines.USART1_BAUDRATE?.line ?? 1}): error: 不支持的串口波特率 ${baudRate}（可选: ${VALID_BAUD_RATES.join(' / ')}）`,
    )
  }

  // 3. 校验各模块专用参数范围
  const extras: Record<string, number> = {}
  const rawExtras: Record<string, string> = {}
  for (const [k, info] of Object.entries(defines)) {
    extras[k] = info.value
    rawExtras[k] = info.raw
  }

  if (defines.DEFAULT_HF_PROTOCOL && ![1, 2].includes(defines.DEFAULT_HF_PROTOCOL.value)) {
    errors.push(`main.c(${defines.DEFAULT_HF_PROTOCOL.line}): error: DEFAULT_HF_PROTOCOL 须为 1 (ISO15693) 或 2 (ISO14443A)`)
  }
  if (defines.UHF_DEFAULT_POWER_DBM && (defines.UHF_DEFAULT_POWER_DBM.value < 5 || defines.UHF_DEFAULT_POWER_DBM.value > 26)) {
    errors.push(`main.c(${defines.UHF_DEFAULT_POWER_DBM.line}): error: UHF 发射功率须在 5 ~ 26 dBm 之间`)
  }
  if (defines.RF24G_DEFAULT_CHANNEL && (defines.RF24G_DEFAULT_CHANNEL.value < 0 || defines.RF24G_DEFAULT_CHANNEL.value > 60)) {
    errors.push(`main.c(${defines.RF24G_DEFAULT_CHANNEL.line}): error: 2.4G 无线信道须在 0 ~ 60 之间（nRF24LE1 实板固件上限 60）`)
  }
  if (defines.RF24G_AIR_RATE && (defines.RF24G_AIR_RATE.value < 1 || defines.RF24G_AIR_RATE.value > 3)) {
    errors.push(`main.c(${defines.RF24G_AIR_RATE.line}): error: 2.4G 空中速率须为 1(250K) / 2(1M) / 3(2M)`)
  }
  if (defines.RF24G_TX_POWER && (defines.RF24G_TX_POWER.value < 1 || defines.RF24G_TX_POWER.value > 4)) {
    errors.push(`main.c(${defines.RF24G_TX_POWER.line}): error: 2.4G 发射功率档须为 1(0dBm) / 2(-6dBm) / 3(-12dBm) / 4(-18dBm)`)
  }
  if (defines.FINGER_SCORE_MIN && (defines.FINGER_SCORE_MIN.value < 10 || defines.FINGER_SCORE_MIN.value > 200)) {
    errors.push(`main.c(${defines.FINGER_SCORE_MIN.line}): error: 指纹比对得分阈值须在 10 ~ 200 之间`)
  }
  if (defines.LOCK_OPEN_ANGLE_DEG && (defines.LOCK_OPEN_ANGLE_DEG.value < 15 || defines.LOCK_OPEN_ANGLE_DEG.value > 360)) {
    errors.push(`main.c(${defines.LOCK_OPEN_ANGLE_DEG.line}): error: 步进电机旋转角度须在 15 ~ 360 度之间`)
  }
  if (defines.BARCODE_PAY_PIN && !/^\d{6}$/.test(defines.BARCODE_PAY_PIN.raw)) {
    errors.push(`main.c(${defines.BARCODE_PAY_PIN.line}): error: 扫码支付密码 BARCODE_PAY_PIN 必须为 6 位数字（允许前导零）`)
  }
  if (defines.FILL_LIGHT_DEFAULT && ![1, 2, 3].includes(defines.FILL_LIGHT_DEFAULT.value)) {
    errors.push(`main.c(${defines.FILL_LIGHT_DEFAULT.line}): error: FILL_LIGHT_DEFAULT 须为 1(常亮) / 2(无照明) / 3(识读时亮)`)
  }

  if (errors.length > 0) {
    logs.push(...errors)
    logs.push(`".\\OBJ\\${spec.firmwareHexName.replace(/\.hex$/i, '.axf')}" - ${errors.length} Error(s), 0 Warning(s).`)
    logs.push(`Target not created.`)
    return { ok: false, logs, errors, hexName: spec.firmwareHexName, codeSizeBytes: 0 }
  }

  const codeSizeBytes = 12840 + (sourceCode.length % 1024)
  logs.push(`linking...`)
  logs.push(`Program Size: Code=${codeSizeBytes} RO-data=1148 RW-data=112 ZI-data=2048`)
  logs.push(`FromELF: creating hex file ".\\OBJ\\${spec.firmwareHexName}"...`)
  logs.push(`".\\OBJ\\${spec.firmwareHexName}" - 0 Error(s), 0 Warning(s).`)

  return {
    ok: true,
    config: {
      rs485Addr,
      baudRate,
      beepOnSuccess: (defines.BEEP_ON_SUCCESS?.value ?? 1) !== 0,
      antennaAutoOn: (defines.ANTENNA_AUTO_ON?.value ?? 0) !== 0,
      extras,
      rawExtras,
    },
    logs,
    errors: [],
    hexName: spec.firmwareHexName,
    codeSizeBytes,
  }
}

export function createDefaultFirmwareConfig(moduleId: ModuleId): FirmwareConfig {
  const res = compileFirmwareSource(moduleId, MODULES[moduleId].defaultFirmwareCode)
  if (res.ok && res.config) return res.config
  const spec = MODULES[moduleId]
  return {
    rs485Addr: [...spec.defaultAddr],
    baudRate: spec.defaultBaud,
    beepOnSuccess: true,
    antennaAutoOn: false,
    extras: {},
  }
}

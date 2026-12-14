/**
 * F-Table 底座共享硬件定义、源码浏览模型与 C 宏解析公共工具
 * 被 1号实验箱（ZigBee）、2号实验箱（传感器/执行器）共用，避免重复定义底座槽位与通用函数
 */

export type SlotSize = 'small' | 'large'

export type SlotId =
  | 'SL01T'
  | 'SL02T'
  | 'SL03T'
  | 'SL04T'
  | 'SL05T'
  | 'SL06T'
  | 'SL07T'
  | 'SL08T'

export interface SlotSpec {
  id: SlotId
  size: SlotSize
  index: number
  label: string
  pinCount: 10 | 20
}

export const SLOTS: SlotSpec[] = [
  { id: 'SL01T', size: 'small', index: 1, label: 'SLOT1 (10P 磁吸)', pinCount: 10 },
  { id: 'SL02T', size: 'small', index: 2, label: 'SLOT2 (10P 磁吸)', pinCount: 10 },
  { id: 'SL03T', size: 'small', index: 3, label: 'SLOT3 (10P 磁吸)', pinCount: 10 },
  { id: 'SL04T', size: 'small', index: 4, label: 'SLOT4 (10P 磁吸)', pinCount: 10 },
  { id: 'SL05T', size: 'small', index: 5, label: 'SLOT5 (10P 磁吸)', pinCount: 10 },
  { id: 'SL06T', size: 'small', index: 6, label: 'SLOT6 (10P 磁吸)', pinCount: 10 },
  { id: 'SL07T', size: 'large', index: 7, label: 'SLOT7 (大槽 20P)', pinCount: 20 },
  { id: 'SL08T', size: 'large', index: 8, label: 'SLOT8 (大槽 20P)', pinCount: 20 },
]

export const POGO_PINOUT = [
  { left: '1: 3V3', right: '2: UART_RXD (PA10/P0_2)' },
  { left: '3: GND', right: '4: UART_TXD (PA9/P0_3)' },
  { left: '5: 485_DE/SW', right: '6: I2C_SCL / DIO' },
  { left: '7: 5V_IN', right: '8: 485_A (+)' },
  { left: '9: GND_P', right: '10: 485_B (-)' },
] as const

export const PUBLIC_BASE: string =
  (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export interface SourceSymbol {
  name: string
  startLine: number
  endLine: number
  signature: string
}

export interface SourceFileDoc {
  id: string
  lang: 'c' | 'csharp'
  role: string
  lineCount: number
  symbols: SourceSymbol[]
  content: string
}

export interface ModuleSourceBundle {
  moduleId: string
  projectName: string
  mcu: string
  archNote: string
  files: SourceFileDoc[]
}

export interface SourceJumpRequest {
  moduleId: string
  file: string
  funcName: string
  label: string
}

export interface ParsedDefine {
  value: number
  raw: string
  line: number
}

export function parseCNumber(raw: string): number | null {
  const s = raw.trim().replace(/[uUlL]+$/, '')
  if (/^0[xX][0-9a-fA-F]+$/.test(s)) return Number.parseInt(s, 16)
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10)
  return null
}

/** 轻量扫描 C 源码中的花括号配对、main 入口及数值型 #define 宏 */
export function scanCSourceDefines(
  sourceCode: string,
  entryName = 'main',
): {
  defines: Record<string, ParsedDefine>
  errors: string[]
  lineCount: number
} {
  let braceDepth = 0
  const lines = sourceCode.split(/\r?\n/)
  const defines: Record<string, ParsedDefine> = {}
  const errors: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    const clean = lines[i].replace(/\/\/.*$/, '').trim()
    for (const ch of clean) {
      if (ch === '{') braceDepth++
      else if (ch === '}') braceDepth--
    }
    if (braceDepth < 0) {
      errors.push(`Source(${lineNo}): error: #169: 多余的右花括号 '}'`)
      braceDepth = 0
    }
    if (clean.startsWith('#define')) {
      const m = clean.match(/^#define\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$/)
      if (!m) {
        errors.push(`Source(${lineNo}): error: #40: #define 宏格式不正确`)
        continue
      }
      const [, name, expr] = m
      const parsed = parseCNumber(expr)
      if (parsed !== null) {
        defines[name] = {
          value: parsed,
          raw: expr.trim().replace(/[uUlL]+$/, ''),
          line: lineNo,
        }
      }
    }
  }

  if (braceDepth !== 0) {
    errors.push(`Source(${lines.length}): error: #67: 花括号 '{' 与 '}' 未配对闭合`)
  }
  const entryRe = new RegExp(`\\b${entryName}\\s*\\(`)
  if (!entryRe.test(sourceCode)) {
    errors.push(`Linker: error: e46: Undefined symbol ${entryName} (缺少入口函数 ${entryName})`)
  }

  return { defines, errors, lineCount: lines.length }
}

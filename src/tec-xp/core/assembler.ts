import { hex2, hex4, type MapRomEntry } from './types.ts'

export interface AsmResult {
  ok: boolean
  words: number[]
  error?: string
  summary?: string
}

export interface DisasmResult {
  text: string
  length: 1 | 2
  mnemonic: string
}

function parseReg(token: string): number | null {
  const m = token.trim().toUpperCase().match(/^R(\d+)$/)
  if (!m) return null
  const n = Number(m[1])
  return n >= 0 && n <= 15 ? n : null
}

function parseIndirectReg(token: string): number | null {
  const m = token.trim().toUpperCase().match(/^\[R(\d+)\]$/)
  if (!m) return null
  const n = Number(m[1])
  return n >= 0 && n <= 15 ? n : null
}

function parseHexWord(token: string): number | null {
  const clean = token.trim().toUpperCase().replace(/^0X/, '').replace(/H$/, '')
  if (!/^[0-9A-F]{1,4}$/.test(clean)) return null
  return parseInt(clean, 16) & 0xffff
}

/**
 * Assemble a single TEC-XP-II assembly line at `pcAddr`.
 * Supports all 30 basic instructions + EI/DI/IRET + any user-extended instructions in `mapRom`!
 */
export function assembleLine(line: string, pcAddr: number, mapRom: MapRomEntry[]): AsmResult {
  // Strip comments starting with ; or ；
  const noComment = line.replace(/[;；].*$/, '').trim()
  if (!noComment) return { ok: true, words: [] }

  // Normalize Chinese commas and spacing
  const norm = noComment.replace(/，/g, ',').replace(/\s+/g, ' ').trim()
  // Allow optional raw hex word entry via DW xxxx
  const dwMatch = norm.match(/^DW\s+([0-9A-Fa-fHhXx]+)$/i)
  if (dwMatch) {
    const w = parseHexWord(dwMatch[1])
    if (w === null) return { ok: false, words: [], error: `无效字数据: ${dwMatch[1]}` }
    return { ok: true, words: [w], summary: hex4(w) }
  }

  const spIdx = norm.indexOf(' ')
  const mnem = (spIdx === -1 ? norm : norm.slice(0, spIdx)).toUpperCase()
  const argStr = spIdx === -1 ? '' : norm.slice(spIdx + 1).trim()
  const args = argStr ? argStr.split(',').map((s) => s.trim()).filter(Boolean) : []

  const entry = mapRom.find((m) => m.mnemonic.toUpperCase() === mnem)
  if (!entry) {
    return { ok: false, words: [], error: `未知指令助记符 "${mnem}"（若是未定义扩展指令，可用 E 命令直接输入机器码）` }
  }

  const op = entry.opcode & 0xff

  switch (entry.format) {
    case 'none': {
      if (args.length > 0) return { ok: false, words: [], error: `${mnem} 不需要操作数` }
      return { ok: true, words: [op << 8], summary: hex4(op << 8) }
    }
    case 'reg2': {
      if (args.length !== 2) return { ok: false, words: [], error: `${mnem} 需要 2 个寄存器操作数，如 ${mnem} R0, R1` }
      const dr = parseReg(args[0])
      const sr = parseReg(args[1])
      if (dr === null || sr === null) return { ok: false, words: [], error: `寄存器名无效（应为 R0–R15）` }
      const w = (op << 8) | (dr << 4) | sr
      return { ok: true, words: [w], summary: hex4(w) }
    }
    case 'reg1': {
      if (args.length !== 1) return { ok: false, words: [], error: `${mnem} 需要 1 个寄存器操作数` }
      const r = parseReg(args[0])
      if (r === null) return { ok: false, words: [], error: `寄存器名无效: ${args[0]}` }
      // Manual Table 1-1: PUSH SR places SR in low nibble (0000SR); DEC/INC/SHL/SHR/POP place DR in high nibble (DR0000)!
      const w = mnem === 'PUSH' ? (op << 8) | r : (op << 8) | (r << 4)
      return { ok: true, words: [w], summary: hex4(w) }
    }
    case 'rel': {
      if (args.length !== 1) return { ok: false, words: [], error: `${mnem} 需要目标地址（16进制），如 ${mnem} 2024` }
      const target = parseHexWord(args[0])
      if (target === null) return { ok: false, words: [], error: `无效十六进制地址: ${args[0]}` }
      // If user passes a 2-digit offset directly (e.g. JR FF or JR 01) when pcAddr >= 0x100, handle smartly:
      let delta = target - ((pcAddr + 1) & 0xffff)
      if (args[0].length <= 2 && pcAddr >= 0x100 && (delta < -128 || delta > 127)) {
        // Interpret as explicit 8-bit signed offset
        const w = (op << 8) | (target & 0xff)
        return { ok: true, words: [w], summary: hex4(w) }
      }
      if (delta < -128 || delta > 127) {
        return { ok: false, words: [], error: `相对转移超出范围 (-128..+127)：目标 ${hex4(target)} 距下条指令 ${hex4(pcAddr + 1)} 偏移 ${delta}` }
      }
      const w = (op << 8) | (delta & 0xff)
      return { ok: true, words: [w], summary: hex4(w) }
    }
    case 'io': {
      if (args.length !== 1) return { ok: false, words: [], error: `${mnem} 需要 8 位 I/O 端口地址，如 ${mnem} 80` }
      const port = parseHexWord(args[0])
      if (port === null || port > 0xff) return { ok: false, words: [], error: `无效 I/O 端口地址: ${args[0]}` }
      const w = (op << 8) | (port & 0xff)
      return { ok: true, words: [w], summary: hex4(w) }
    }
    case 'abs': {
      if (args.length !== 1) return { ok: false, words: [], error: `${mnem} 需要 16 位目标地址，如 ${mnem} 2100` }
      const adr = parseHexWord(args[0])
      if (adr === null) return { ok: false, words: [], error: `无效十六进制地址: ${args[0]}` }
      return { ok: true, words: [op << 8, adr], summary: `${hex4(op << 8)} ${hex4(adr)}` }
    }
    case 'imm': {
      if (args.length !== 2) return { ok: false, words: [], error: `${mnem} 需要寄存器与 16 位立即数，如 MVRD R0, 0036` }
      const dr = parseReg(args[0])
      const imm = parseHexWord(args[1])
      if (dr === null) return { ok: false, words: [], error: `目标寄存器无效: ${args[0]}` }
      if (imm === null) return { ok: false, words: [], error: `立即数无效: ${args[1]}` }
      const w0 = (op << 8) | (dr << 4)
      return { ok: true, words: [w0, imm], summary: `${hex4(w0)} ${hex4(imm)}` }
    }
    case 'mem_ind': {
      // LDRR DR, [SR]  |  LDPC PC, [SR]  |  ADRM DR, [SR]
      if (args.length !== 2) return { ok: false, words: [], error: `${mnem} 格式示例：${mnem} R0, [R2]` }
      const dr = args[0].toUpperCase() === 'PC' && mnem === 'LDPC' ? 0 : parseReg(args[0])
      const sr = parseIndirectReg(args[1]) ?? parseReg(args[1])
      if (dr === null || sr === null) return { ok: false, words: [], error: `操作数格式错误: ${argStr}` }
      const w = (op << 8) | (dr << 4) | sr
      return { ok: true, words: [w], summary: hex4(w) }
    }
    case 'mem_st': {
      // STRR [DR], SR  |  HXRM [DR], SR
      if (args.length !== 2) return { ok: false, words: [], error: `${mnem} 格式示例：${mnem} [R2], R0` }
      const dr = parseIndirectReg(args[0]) ?? parseReg(args[0])
      const sr = parseReg(args[1])
      if (dr === null || sr === null) return { ok: false, words: [], error: `操作数格式错误: ${argStr}` }
      const w = (op << 8) | (dr << 4) | sr
      return { ok: true, words: [w], summary: hex4(w) }
    }
    default: {
      // Generic custom instruction: 0, 1, or 2 registers
      if (args.length === 2) {
        const dr = parseIndirectReg(args[0]) ?? parseReg(args[0])
        const sr = parseIndirectReg(args[1]) ?? parseReg(args[1])
        if (dr !== null && sr !== null) {
          const w = (op << 8) | (dr << 4) | sr
          return { ok: true, words: [w], summary: hex4(w) }
        }
      }
      if (args.length === 1) {
        const r = parseReg(args[0])
        if (r !== null) {
          const w = (op << 8) | (r << 4)
          return { ok: true, words: [w], summary: hex4(w) }
        }
      }
      return { ok: true, words: [op << 8], summary: hex4(op << 8) }
    }
  }
}

export function disassembleAt(
  readWord: (addr: number) => number,
  addr: number,
  mapRom: MapRomEntry[],
): DisasmResult {
  const w0 = readWord(addr) & 0xffff
  const op = (w0 >> 8) & 0xff
  const dr = (w0 >> 4) & 0xf
  const sr = w0 & 0xf
  const lowByte = w0 & 0xff
  const entry = mapRom.find((m) => m.opcode === op)
  if (!entry) {
    return { text: `DW   ${hex4(w0)}`, length: 1, mnemonic: 'DW' }
  }
  const m = entry.mnemonic.padEnd(5)
  switch (entry.format) {
    case 'none':
      return { text: entry.mnemonic, length: 1, mnemonic: entry.mnemonic }
    case 'reg2':
      return { text: `${m} R${dr}, R${sr}`, length: 1, mnemonic: entry.mnemonic }
    case 'reg1':
      return {
        text: `${m} R${entry.mnemonic === 'PUSH' ? sr : dr}`,
        length: 1,
        mnemonic: entry.mnemonic,
      }
    case 'rel': {
      const signed = lowByte >= 128 ? lowByte - 256 : lowByte
      const target = (addr + 1 + signed) & 0xffff
      return { text: `${m} ${hex4(target)}`, length: 1, mnemonic: entry.mnemonic }
    }
    case 'io':
      return { text: `${m} ${hex2(lowByte)}`, length: 1, mnemonic: entry.mnemonic }
    case 'abs': {
      const w1 = readWord((addr + 1) & 0xffff) & 0xffff
      return { text: `${m} ${hex4(w1)}`, length: 2, mnemonic: entry.mnemonic }
    }
    case 'imm': {
      const w1 = readWord((addr + 1) & 0xffff) & 0xffff
      return { text: `${m} R${dr}, ${hex4(w1)}`, length: 2, mnemonic: entry.mnemonic }
    }
    case 'mem_ind':
      return {
        text: `${m} ${entry.mnemonic === 'LDPC' ? 'PC' : `R${dr}`}, [R${sr}]`,
        length: 1,
        mnemonic: entry.mnemonic,
      }
    case 'mem_st':
      return { text: `${m} [R${dr}], R${sr}`, length: 1, mnemonic: entry.mnemonic }
    default:
      return { text: `${m} R${dr}, R${sr}`, length: 1, mnemonic: entry.mnemonic }
  }
}

export function assembleProgramText(
  text: string,
  startAddr: number,
  mapRom: MapRomEntry[],
): { ok: boolean; entries: Array<{ addr: number; word: number }>; errors: string[] } {
  const entries: Array<{ addr: number; word: number }> = []
  const errors: string[] = []
  let pc = startAddr & 0xffff
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (!raw || raw.startsWith(';') || raw.startsWith('；')) continue
    // Allow optional (2000) or 2000: prefix
    const addrPref = raw.match(/^(?:\(([0-9A-Fa-f]{4})\)|([0-9A-Fa-f]{4})\s*[:：])\s*(.*)$/)
    let body = raw
    if (addrPref) {
      const parsed = parseInt(addrPref[1] ?? addrPref[2], 16)
      if (!Number.isNaN(parsed)) pc = parsed & 0xffff
      body = addrPref[3].trim()
      if (!body) continue
    }
    const res = assembleLine(body, pc, mapRom)
    if (!res.ok) {
      errors.push(`第 ${i + 1} 行 (${hex4(pc)}): ${res.error}`)
      continue
    }
    for (const w of res.words) {
      entries.push({ addr: pc, word: w })
      pc = (pc + 1) & 0xffff
    }
  }
  return { ok: errors.length === 0, entries, errors }
}

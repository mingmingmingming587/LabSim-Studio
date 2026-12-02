import { assembleLine, assembleProgramText, disassembleAt } from './assembler.ts'
import { binN, hex4 } from './types.ts'
import type { TecXpSimulator } from './tecSimulator.ts'

export interface TerminalLine {
  id: number
  kind: 'sys' | 'cmd' | 'out' | 'uart' | 'err' | 'ok'
  text: string
}

export type PcecSubMode = 'prompt' | 'asm' | 'edit' | 'reg_edit' | 'running'

/**
 * Authentic WinPc-Ec16 V1.0.5 / PCEC16 Serial Monitor Terminal for TEC-XP-II.
 * Implements ALL 8 official monitor commands (Manual Pages 11-19):
 *   A [adr]  — Assemble instructions
 *   U [adr]  — Disassemble 15 instructions
 *   G [adr]  — Run program until RET (with real-time 8251 UART & 3-level Interrupts!)
 *   T [adr]  — Trace single instruction
 *   P [adr]  — Proceed (step over CALA)
 *   R [reg]  — Inspect / edit registers & flags
 *   D [adr]  — Dump 128 memory words
 *   E [adr]  — Edit memory words (space-separated hex words)
 */
export class Pcec16Terminal {
  public sim: TecXpSimulator
  public lines: TerminalLine[] = []
  public connected = false
  public subMode: PcecSubMode = 'prompt'
  public currentAdr = 0x2000
  public lastDumpAdr = 0x2000
  public lastDisasmAdr = 0x2000
  public editRegIdx = 0
  public uartLineBuffer = ''
  public runTimer: ReturnType<typeof setInterval> | null = null
  public runInstructionCount = 0
  private lineSeq = 1
  private onUpdate?: () => void

  constructor(sim: TecXpSimulator, onUpdate?: () => void) {
    this.sim = sim
    this.onUpdate = onUpdate
    this.sim.usart.setOnTx((byte) => this.handleUartTx(byte))
    this.pushLine('sys', 'WinPc-Ec16 V1.0.5 — TEC-XP-Ⅱ 教学计算机仿真终端已就绪')
    this.pushLine('sys', '提示：联机前请确认 COM1 已接通、SEL_signal↔DP*IRL 排线已连接、运行方式=000，然后点击「自动搜索串口」。')
  }

  private pushLine(kind: TerminalLine['kind'], text: string): void {
    this.lines.push({ id: this.lineSeq++, kind, text })
    if (this.lines.length > 350) this.lines.shift()
    this.onUpdate?.()
  }

  private handleUartTx(byte: number): void {
    if (byte === 0x0d || byte === 0x0a) {
      if (this.uartLineBuffer.length > 0) {
        this.pushLine('uart', this.uartLineBuffer)
        this.uartLineBuffer = ''
      }
      return
    }
    const ch = byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.'
    this.uartLineBuffer += ch
    if (this.uartLineBuffer.length >= 64) {
      this.pushLine('uart', this.uartLineBuffer)
      this.uartLineBuffer = ''
    } else {
      this.onUpdate?.()
    }
  }

  private flushUartBuffer(): void {
    if (this.uartLineBuffer.length > 0) {
      this.pushLine('uart', this.uartLineBuffer)
      this.uartLineBuffer = ''
    }
  }

  /**
   * Authentic "自动搜索串行口" handshake (Manual P.12).
   * Verifies real board power, switches, COM1 cable, and SEL_signal <-> DP*IRL wiring!
   */
  autoSearchPort(): { ok: boolean; diagnostics: string[] } {
    const s = this.sim.state
    const diag: string[] = []
    if (!s.mainPower) diag.push('总电源未打开')
    if (!s.com1Connected) diag.push('COM1 串口线未连接')
    if (!s.sw4Fpga) {
      if (!s.sw1Mach || !s.sw2Am2910 || !s.sw3Alu) {
        diag.push('MACH 系统联机需打开开关 1、2、3（当前有开关未打开）')
      }
      if (!this.sim.isSerialDecoderWired()) {
        diag.push('未检测到排线连接：SEL_signal ↔ DP*IRL（参考指导书 P.12 步骤 2）')
      }
    }
    if (s.stepMode || s.handisMode || s.linkMode) {
      diag.push(`运行方式开关应为 000（当前 Step=${s.stepMode ? 1 : 0}, Handis=${s.handisMode ? 1 : 0}, LINK=${s.linkMode ? 1 : 0}）`)
    }
    if (s.shortCircuit) diag.push('面板存在电源短路，已触发保护')

    if (diag.length > 0) {
      this.connected = false
      this.pushLine('err', '自动搜索串行口失败：端口 1–4 均未收到教学机应答！')
      diag.forEach((d) => this.pushLine('err', `  ✗ ${d}`))
      return { ok: false, diagnostics: diag }
    }

    this.connected = true
    this.sim.usart.reset(true)
    this.sim.alu.regs[4] = 0x27fe
    this.pushLine('ok', '端口 1 搜索到应答（9600 bps, 8N1）— 已连接 TEC-XP-Ⅱ 监控程序！')
    this.pushLine('sys', 'TEC-XP-II 16-BIT MONITOR V2.0 (清华计算机系) — 输入 A / U / G / T / P / R / D / E 或 HELP')
    return { ok: true, diagnostics: [] }
  }

  getPrompt(): string {
    switch (this.subMode) {
      case 'asm':
        return `${hex4(this.currentAdr)}:`
      case 'edit':
        return `${hex4(this.currentAdr)} [${hex4(this.sim.readMemWord(this.currentAdr, false))}] :`
      case 'reg_edit':
        return `R${this.editRegIdx}=${hex4(this.sim.alu.regs[this.editRegIdx])} →`
      case 'running':
        return '[运行中 — 可输入键盘字符或点击中断按钮, Ctrl+C / 停止 退出]'
      default:
        return '>'
    }
  }

  sendKeyboardChar(ch: string): void {
    if (!ch) return
    const code = ch.charCodeAt(0) & 0xff
    this.sim.usart.pushHostKey(code)
    this.sim.addLog('info', '终端键盘', `向 8251 发送键码 '${ch}' (${code.toString(16).toUpperCase().padStart(2, '0')}H)`)
  }

  stopRunning(reason = '用户手动中止运行'): void {
    if (this.runTimer) {
      clearInterval(this.runTimer)
      this.runTimer = null
    }
    this.flushUartBuffer()
    if (this.subMode === 'running') {
      this.subMode = 'prompt'
      this.pushLine('sys', `${reason} (已执行 ${this.runInstructionCount} 条指令, PC=${hex4(this.sim.mach.pc)}H)`)
    }
    this.onUpdate?.()
  }

  /** Execute one terminal input line */
  submitInput(rawInput: string): void {
    const trimmed = rawInput.trim()

    if (this.subMode === 'running') {
      if (trimmed.toUpperCase() === 'STOP' || trimmed === '^C') {
        this.stopRunning()
      } else if (rawInput.length > 0) {
        for (const ch of rawInput) this.sendKeyboardChar(ch)
      }
      return
    }

    // ---- Interactive Assemble Mode (A) ----
    if (this.subMode === 'asm') {
      this.pushLine('cmd', `${hex4(this.currentAdr)}: ${trimmed}`)
      if (!trimmed) {
        this.subMode = 'prompt'
        return
      }
      const res = assembleLine(trimmed, this.currentAdr, this.sim.mach.mapRom)
      if (!res.ok) {
        this.pushLine('err', `  汇编错误: ${res.error}`)
        return
      }
      for (const w of res.words) {
        const wRes = this.sim.writeMemWord(this.currentAdr, w, { enforceEepromDelay: false })
        if (!wRes.ok) {
          this.pushLine('err', `  写入 ${hex4(this.currentAdr)}H 失败: ${wRes.reason}`)
          return
        }
        this.currentAdr = (this.currentAdr + 1) & 0xffff
      }
      this.pushLine('out', `  => ${res.summary}`)
      return
    }

    // ---- Interactive Memory Edit Mode (E) ----
    if (this.subMode === 'edit') {
      this.pushLine('cmd', `${hex4(this.currentAdr)}: ${trimmed}`)
      if (!trimmed) {
        this.subMode = 'prompt'
        return
      }
      const tokens = trimmed.split(/\s+/).filter(Boolean)
      for (const tok of tokens) {
        const clean = tok.replace(/^0x/i, '').replace(/h$/i, '')
        if (!/^[0-9A-Fa-f]{1,4}$/.test(clean)) {
          this.pushLine('err', `  无效 16 位十六进制字: ${tok}`)
          return
        }
        const val = parseInt(clean, 16) & 0xffff
        const wRes = this.sim.writeMemWord(this.currentAdr, val, { enforceEepromDelay: false })
        if (!wRes.ok) {
          this.pushLine('err', `  写入 ${hex4(this.currentAdr)}H 失败: ${wRes.reason}`)
          return
        }
        this.currentAdr = (this.currentAdr + 1) & 0xffff
      }
      this.sim.evaluateCombinational()
      return
    }

    // ---- Interactive Register Edit Mode (R Rn) ----
    if (this.subMode === 'reg_edit') {
      this.pushLine('cmd', `R${this.editRegIdx} <- ${trimmed}`)
      if (trimmed) {
        const clean = trimmed.replace(/^0x/i, '').replace(/h$/i, '')
        if (/^[0-9A-Fa-f]{1,4}$/.test(clean)) {
          this.sim.alu.regs[this.editRegIdx] = parseInt(clean, 16) & 0xffff
          this.sim.evaluateCombinational()
          this.pushLine('ok', `  R${this.editRegIdx} 已更新为 ${hex4(this.sim.alu.regs[this.editRegIdx])}H`)
        } else {
          this.pushLine('err', '  请输入 1~4 位十六进制数')
        }
      }
      this.subMode = 'prompt'
      return
    }

    // ---- Main Monitor Prompt '>' ----
    this.pushLine('cmd', `> ${trimmed}`)
    if (!trimmed) return

    if (!this.connected) {
      const check = this.autoSearchPort()
      if (!check.ok) return
    }

    const parts = trimmed.split(/\s+/)
    const cmd = parts[0].toUpperCase()
    const arg1 = parts[1]

    const parseAdr = (s: string | undefined, fallback: number): number | null => {
      if (!s) return fallback
      const clean = s.replace(/^0x/i, '').replace(/h$/i, '')
      if (!/^[0-9A-Fa-f]{1,4}$/.test(clean)) return null
      return parseInt(clean, 16) & 0xffff
    }

    switch (cmd) {
      case 'HELP':
      case '?':
        this.pushLine('sys', '可用监控命令 (TEC-XP-II 指导书 P.11-12):')
        this.pushLine('out', '  A [adr]   逐行汇编 (空回车结束)     U [adr]   反汇编 15 条指令')
        this.pushLine('out', '  G [adr]   连续执行用户程序至 RET    T [adr]   单条指令跟踪 (进子程序)')
        this.pushLine('out', '  P [adr]   单步执行 (跳过 CALA)      R [Rn]    查看全部寄存器 / 修改 Rn')
        this.pushLine('out', '  D [adr]   显示 128 字内存           E [adr]   修改内存字 (空格分隔多字)')
        this.pushLine('out', '  CLS       清屏')
        break

      case 'CLS':
      case 'CLEAR':
        this.lines = []
        break

      case 'A': {
        const adr = parseAdr(arg1, this.currentAdr)
        if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
        this.currentAdr = adr
        this.subMode = 'asm'
        this.pushLine('sys', `进入汇编模式 @ ${hex4(adr)}H（直接回车退出）`)
        break
      }

      case 'E': {
        const adr = parseAdr(arg1, this.currentAdr)
        if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
        this.currentAdr = adr
        // Allow inline values: E 20F0 0041 0042 ...
        if (parts.length > 2) {
          for (const tok of parts.slice(2)) {
            const val = parseAdr(tok, 0)
            if (val === null) { this.pushLine('err', `无效字: ${tok}`); return }
            const wRes = this.sim.writeMemWord(this.currentAdr, val)
            if (!wRes.ok) { this.pushLine('err', wRes.reason ?? '写入失败'); return }
            this.currentAdr = (this.currentAdr + 1) & 0xffff
          }
          this.pushLine('ok', `已写入 ${parts.length - 2} 个字到 ${hex4(adr)}H`)
          this.sim.evaluateCombinational()
        } else {
          this.subMode = 'edit'
          this.pushLine('sys', `进入内存编辑模式 @ ${hex4(adr)}H（输入十六进制字，空格可连输多字，空回车退出）`)
        }
        break
      }

      case 'D': {
        const adr = parseAdr(arg1, this.lastDumpAdr)
        if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
        // Show 128 words = 16 rows x 8 words (Manual P.12)
        for (let row = 0; row < 16; row++) {
          const base = (adr + row * 8) & 0xffff
          const words: string[] = []
          for (let col = 0; col < 8; col++) {
            words.push(hex4(this.sim.readMemWord((base + col) & 0xffff)))
          }
          this.pushLine('out', `${hex4(base)}: ${words.join(' ')}`)
        }
        this.lastDumpAdr = (adr + 128) & 0xffff
        break
      }

      case 'U': {
        const adr = parseAdr(arg1, this.lastDisasmAdr)
        if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
        let cur = adr
        for (let i = 0; i < 15; i++) {
          const d = disassembleAt((a) => this.sim.readMemWord(a), cur, this.sim.mach.mapRom)
          const rawW =
            d.length === 2
              ? `${hex4(this.sim.readMemWord(cur))} ${hex4(this.sim.readMemWord(cur + 1))}`
              : `${hex4(this.sim.readMemWord(cur))}     `
          this.pushLine('out', `${hex4(cur)}: ${rawW}   ${d.text}`)
          cur = (cur + d.length) & 0xffff
        }
        this.lastDisasmAdr = cur
        break
      }

      case 'R': {
        if (arg1) {
          const m = arg1.toUpperCase().match(/^R(\d+)$/)
          if (!m || Number(m[1]) > 15) {
            this.pushLine('err', `无效寄存器名: ${arg1}（请使用 R0–R15）`)
            return
          }
          this.editRegIdx = Number(m[1])
          if (parts[2]) {
            const val = parseAdr(parts[2], 0)
            if (val === null) { this.pushLine('err', `无效值: ${parts[2]}`); return }
            this.sim.alu.regs[this.editRegIdx] = val
            this.sim.evaluateCombinational()
            this.pushLine('ok', `R${this.editRegIdx} = ${hex4(val)}H`)
          } else {
            this.subMode = 'reg_edit'
          }
        } else {
          this.printRegisters()
        }
        break
      }

      case 'T':
      case 'P': {
        if (arg1) {
          const adr = parseAdr(arg1, this.sim.mach.pc)
          if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
          this.prepareUserRun(adr)
        }
        if (cmd === 'P') {
          const curOp = (this.sim.readMemWord(this.sim.mach.pc) >> 8) & 0xff
          if (curOp === 0xce) {
            // CALA: step until PC reaches return address (PC + 2)
            const retTarget = (this.sim.mach.pc + 2) & 0xffff
            let guard = 0
            while (guard++ < 4000) {
              const r = this.sim.stepMachineInstruction(true)
              if (r.error) { this.pushLine('err', r.error); break }
              if (this.sim.mach.pc === retTarget || r.returnedToMonitor) break
            }
            this.flushUartBuffer()
            this.printRegisters()
            break
          }
        }
        const r = this.sim.stepMachineInstruction(true)
        this.flushUartBuffer()
        if (r.error) this.pushLine('err', r.error)
        this.printRegisters()
        break
      }

      case 'G': {
        const adr = parseAdr(arg1, this.sim.mach.pc)
        if (adr === null) { this.pushLine('err', `无效地址: ${arg1}`); return }
        this.startContinuousRun(adr)
        break
      }

      default:
        this.pushLine('err', `未知监控命令 "${cmd}"，输入 HELP 查看全部 8 条监控命令。`)
    }
  }

  private prepareUserRun(startAdr: number): void {
    this.sim.prepareProgramRun(startAdr)
  }

  startContinuousRun(startAdr: number): void {
    this.stopRunning()
    this.prepareUserRun(startAdr)
    this.subMode = 'running'
    this.runInstructionCount = 0
    this.sim.state.eepromWriteErrors = 0
    this.sim.state.eepromWriteSuccesses = 0
    this.pushLine('sys', `开始执行用户程序 @ ${hex4(startAdr)}H ...`)

    // Run in responsive chunks so UI stays silky-smooth, Step switch immediately pauses,
    // and user can click INTSrce1/2/3 or type keyboard keys live!
    this.runTimer = setInterval(() => {
      if (this.sim.state.stepMode) {
        // Authentic Lab 4.2 behavior: flipping Step=1 pauses continuous PC execution so user can step microinstructions!
        this.stopRunning('检测到面板 Step=1，已切入硬件单步观察模式（可按 START 逐拍观察微地址）')
        return
      }
      if (!this.sim.state.mainPower || this.sim.state.shortCircuit) {
        this.stopRunning('电源断开或发生短路保护')
        return
      }
      const batch = 140
      for (let i = 0; i < batch; i++) {
        const res = this.sim.stepMachineInstruction(true)
        this.runInstructionCount++
        if (res.error) {
          this.stopRunning(`运行异常: ${res.error}`)
          return
        }
        if (res.returnedToMonitor) {
          this.flushUartBuffer()
          this.stopRunning('程序执行 RET，已正常返回监控程序')
          if (this.sim.state.eepromWriteErrors > 0) {
            this.pushLine(
              'err',
              `[EEPROM 时序提示] 本次运行期间有 ${this.sim.state.eepromWriteErrors} 次 HN58C65 写操作因 1ms 延时不足被忽略（成功 ${this.sim.state.eepromWriteSuccesses} 次）。尝试将延时计数值从 00FF 改为 02FF！`,
            )
          }
          this.printRegisters()
          return
        }
        if (this.runInstructionCount >= 350000) {
          this.stopRunning('已达单次连续执行上限 (350,000 条指令)，自动暂停（可能是死循环，点停止或重新 G 运行）')
          return
        }
      }
      this.onUpdate?.()
    }, 28)
  }

  printRegisters(): void {
    const r = this.sim.alu.regs
    const f = this.sim.mach
    const fByte = (f.flagC << 7) | (f.flagZ << 6) | (f.flagV << 5) | (f.flagS << 4) | ((f.intPriority & 3) << 2)
    this.pushLine('out', `R0=${hex4(r[0])}  R1=${hex4(r[1])}  R2=${hex4(r[2])}  R3=${hex4(r[3])}  SP(R4)=${hex4(r[4])}  R5=${hex4(r[5])}  R6=${hex4(r[6])}  R7=${hex4(r[7])}`)
    this.pushLine('out', `R8=${hex4(r[8])}  R9=${hex4(r[9])}  R10=${hex4(r[10])} R11=${hex4(r[11])} R12=${hex4(r[12])} R13=${hex4(r[13])} R14=${hex4(r[14])} R15=${hex4(r[15])}`)
    const nextD = disassembleAt((a) => this.sim.readMemWord(a), f.pc, this.sim.mach.mapRom)
    this.pushLine('out', `PC=${hex4(f.pc)}  Q=${hex4(this.sim.alu.q)}  F=${binN(fByte, 8)} (C=${f.flagC} Z=${f.flagZ} V=${f.flagV} S=${f.flagS} P=${f.intPriority} INTE=${f.inte})  下一条: ${nextD.text}`)
  }

  /** Helper to load a full multi-section example program right into RAM! */
  loadExampleProgram(opts: {
    name: string
    sections: Array<{ addr: number; asm?: string; words?: number[] }>
    runHint: string
  }): { ok: boolean; errors: string[] } {
    const errors: string[] = []
    for (const sec of opts.sections) {
      if (sec.words) {
        sec.words.forEach((w, idx) => {
          this.sim.writeMemWord((sec.addr + idx) & 0xffff, w, { bypassWiringCheck: true })
        })
      }
      if (sec.asm) {
        const res = assembleProgramText(sec.asm, sec.addr, this.sim.mach.mapRom)
        if (!res.ok) errors.push(...res.errors)
        for (const e of res.entries) {
          this.sim.writeMemWord(e.addr, e.word, { bypassWiringCheck: true })
        }
      }
    }
    this.sim.evaluateCombinational()
    if (errors.length === 0) {
      this.pushLine('ok', `已装入范例程序《${opts.name}》！${opts.runHint}`)
    } else {
      errors.forEach((er) => this.pushLine('err', er))
    }
    return { ok: errors.length === 0, errors }
  }
}

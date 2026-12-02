export interface Am2910Inputs {
  ci: number // 4-bit I3..I0 command
  cc: 0 | 1 // /CC (active-low condition pass when /CCEN=0)
  ccen: 0 | 1 // /CCEN (grounded = 0 on TEC-XP-II)
  d: number // 12-bit direct input D11..D0 (D7..D0 on TEC-XP-II)
  rld?: 0 | 1 // /RLD (active-low load R/C, default 1)
  cin?: 0 | 1 // incrementer carry-in CI (default 1 -> uPC = Y + 1)
}

export interface Am2910Outputs {
  y: number // 12-bit next microaddress Y11..Y0
  pl: 0 | 1 // /PL (active-low: select pipeline nadr)
  map: 0 | 1 // /MAP (active-low: select MAPROM)
  vect: 0 | 1 // /VECT (active-low: select interrupt/manual vector)
  full: 0 | 1 // /FULL (active-low: 5-word stack full)
  cmdName: string
}

const AM2910_CMD_NAMES: Record<number, string> = {
  0: 'JZ (初始化清零)',
  1: 'CJS (条件转微子程序)',
  2: 'JMAP (指令映射分支)',
  3: 'CJP (条件转移)',
  4: 'PUSH (入栈/R装数)',
  5: 'JSRP (条件转子/R)',
  6: 'CJV (转中断向量)',
  7: 'JRP (条件转D/R)',
  8: 'RFCT (R非零循环)',
  9: 'RPCT (R非零转D)',
  10: 'CRTN (条件返回)',
  11: 'CJPP (条件弹栈转D)',
  12: 'LDCT (装计数器R)',
  13: 'LOOP (栈顶循环)',
  14: 'CONT (顺序执行)',
  15: 'TWB (三路转移)',
}

/**
 * AMD AM2910APC 12-bit Microprogram Sequencer.
 * Implements Table 2-2 & Figure 2-7 of the TEC-XP-II Lab Manual.
 */
export class Am2910Sequencer {
  public uPc = 0
  public regCounter = 0
  public stack: number[] = [0, 0, 0, 0, 0]
  public sp = 0 // 0..5
  public latchedMadr = 0 // External 74LS377 latch feeding DP*MADR
  public lastOut: Am2910Outputs = {
    y: 0,
    pl: 0,
    map: 1,
    vect: 1,
    full: 1,
    cmdName: 'JZ (初始化清零)',
  }

  reset(): void {
    this.uPc = 0
    this.regCounter = 0
    this.stack = [0, 0, 0, 0, 0]
    this.sp = 0
    this.latchedMadr = 0
    this.lastOut = { y: 0, pl: 0, map: 1, vect: 1, full: 1, cmdName: AM2910_CMD_NAMES[0] }
  }

  /**
   * Combinational evaluation of /PL, /MAP, /VECT, and Y output given current state & inputs.
   * Note: On TEC-XP-II, /PL and /MAP select what MACH drives onto D, so we resolve enable lines first!
   */
  getEnableSignals(ci: number): { pl: 0 | 1; map: 0 | 1; vect: 0 | 1 } {
    const cmd = ci & 0xf
    if (cmd === 2) return { pl: 1, map: 0, vect: 1 }
    if (cmd === 6) return { pl: 1, map: 1, vect: 0 }
    return { pl: 0, map: 1, vect: 1 }
  }

  evaluate(inp: Am2910Inputs): Am2910Outputs {
    const cmd = inp.ci & 0xf
    // Condition passes when /CCEN == 1 (forced pass) OR /CC == 0
    const pass = inp.ccen === 1 || inp.cc === 0
    const rZero = (this.regCounter & 0xfff) === 0
    const topF = this.sp > 0 ? this.stack[this.sp - 1] & 0xfff : this.stack[0] & 0xfff
    const { pl, map, vect } = this.getEnableSignals(cmd)

    let y = this.uPc & 0xfff
    switch (cmd) {
      case 0: // JZ
        y = 0
        break
      case 1: // CJS
        y = pass ? inp.d & 0xfff : this.uPc
        break
      case 2: // JMAP
        y = inp.d & 0xfff
        break
      case 3: // CJP
        y = pass ? inp.d & 0xfff : this.uPc
        break
      case 4: // PUSH
        y = this.uPc
        break
      case 5: // JSRP
        y = pass ? inp.d & 0xfff : this.regCounter & 0xfff
        break
      case 6: // CJV
        y = pass ? inp.d & 0xfff : this.uPc
        break
      case 7: // JRP
        y = pass ? inp.d & 0xfff : this.regCounter & 0xfff
        break
      case 8: // RFCT
        y = rZero ? this.uPc : topF
        break
      case 9: // RPCT
        y = rZero ? this.uPc : inp.d & 0xfff
        break
      case 10: // CRTN
        y = pass ? topF : this.uPc
        break
      case 11: // CJPP
        y = pass ? inp.d & 0xfff : this.uPc
        break
      case 12: // LDCT
        y = this.uPc
        break
      case 13: // LOOP
        y = pass ? this.uPc : topF
        break
      case 14: // CONT
        y = this.uPc
        break
      case 15: // TWB
        y = rZero ? (pass ? this.uPc : inp.d & 0xfff) : pass ? this.uPc : topF
        break
    }

    const out: Am2910Outputs = {
      y: y & 0xfff,
      pl,
      map,
      vect,
      full: this.sp >= 5 ? 0 : 1,
      cmdName: AM2910_CMD_NAMES[cmd] ?? `CMD_${cmd}`,
    }
    this.lastOut = out
    return out
  }

  private pushStack(val: number): void {
    if (this.sp < 5) {
      this.stack[this.sp] = val & 0xfff
      this.sp++
    } else {
      // Manual P.22: When stack has 5 items, push overwrites top of stack
      this.stack[4] = val & 0xfff
    }
  }

  private popStack(): void {
    if (this.sp > 0) this.sp--
  }

  clockRisingEdge(inp: Am2910Inputs): Am2910Outputs {
    const out = this.evaluate(inp)
    const cmd = inp.ci & 0xf
    const pass = inp.ccen === 1 || inp.cc === 0
    const rZero = (this.regCounter & 0xfff) === 0
    const cin = inp.cin === 0 ? 0 : 1

    // External 74LS377 latches Y for DP*MADR observation
    this.latchedMadr = out.y & 0xff

    // Stack & R/C updates per Table 2-2
    if (inp.rld === 0) {
      this.regCounter = inp.d & 0xfff
    } else {
      switch (cmd) {
        case 0: // JZ: clear stack
          this.sp = 0
          break
        case 1: // CJS
          if (pass) this.pushStack(this.uPc)
          break
        case 4: // PUSH
          this.pushStack(this.uPc)
          if (pass) this.regCounter = inp.d & 0xfff
          break
        case 5: // JSRP
          this.pushStack(this.uPc)
          break
        case 8: // RFCT
          if (!rZero) this.regCounter = (this.regCounter - 1) & 0xfff
          else this.popStack()
          break
        case 9: // RPCT
          if (!rZero) this.regCounter = (this.regCounter - 1) & 0xfff
          break
        case 10: // CRTN
        case 11: // CJPP
        case 13: // LOOP
          if (pass) this.popStack()
          break
        case 12: // LDCT
          this.regCounter = inp.d & 0xfff
          break
        case 15: // TWB
          if (!rZero) this.regCounter = (this.regCounter - 1) & 0xfff
          if (rZero || pass) this.popStack()
          break
      }
    }

    // Update uPC <- Y + CI
    this.uPc = (out.y + cin) & 0xfff
    return out
  }
}

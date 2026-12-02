export interface Am2901Inputs {
  aAddr: number // 4-bit A3..A0
  bAddr: number // 4-bit B3..B0
  i8_6: number // 3-bit destination control
  i5_3: number // 3-bit ALU function
  i2_0: number // 3-bit source operand control
  dIn: number // 16-bit external D15..D0
  cn: 0 | 1 // carry-in C0
  oe: 0 | 1 // active-low /OE (0 = drive Y onto DB, 1 = Hi-Z)
  ram15In: 0 | 1 // external shift-in for right shift
  ram0In: 0 | 1 // external shift-in for left shift
  q15In?: 0 | 1
  q0In?: 0 | 1
}

export interface Am2901CombResult {
  rVal: number
  sVal: number
  f: number // 16-bit ALU result F
  y: number // 16-bit Y output (either F or A)
  yActive: boolean // true when /OE === 0
  carry: 0 | 1 // Cn+16
  zero: 0 | 1 // F === 0
  overflow: 0 | 1 // signed overflow
  sign: 0 | 1 // F15
  ram15Out: 0 | 1 // bit shifted out on left shift (F15)
  ram0Out: 0 | 1 // bit shifted out on right shift (F0)
  opName: string
}

/**
 * 16-bit Bit-Slice ALU formed by cascading 4 x AMD AM2901CPC chips (U11-U14).
 * Follows Table 2-1 & Figures 2-1 to 2-4 of the TEC-XP-II Lab Manual verbatim.
 */
export class Am2901Bank16 {
  public regs: number[] = new Array(16).fill(0)
  public q = 0
  public lastComb: Am2901CombResult = {
    rVal: 0,
    sVal: 0,
    f: 0,
    y: 0,
    yActive: false,
    carry: 0,
    zero: 1,
    overflow: 0,
    sign: 0,
    ram15Out: 0,
    ram0Out: 0,
    opName: 'IDLE',
  }

  reset(clearRegs = false): void {
    if (clearRegs) {
      this.regs.fill(0)
      this.q = 0
    }
    // Monitor convention: R4 is stack pointer SP, default 27FE/2780 in online mode
  }

  /**
   * Combinational evaluation (valid BEFORE pressing START / rising CLK edge).
   */
  evaluate(inp: Am2901Inputs): Am2901CombResult {
    const aAddr = inp.aAddr & 0xf
    const bAddr = inp.bAddr & 0xf
    const aVal = this.regs[aAddr] & 0xffff
    const bVal = this.regs[bAddr] & 0xffff
    const qVal = this.q & 0xffff
    const dVal = inp.dIn & 0xffff
    const cn = inp.cn ? 1 : 0

    // Table 2-1: ALU source selection (I2..I0)
    let rVal = 0
    let sVal = 0
    let rName = '0'
    let sName = '0'
    switch (inp.i2_0 & 7) {
      case 0:
        rVal = aVal
        sVal = qVal
        rName = `R${aAddr}`
        sName = 'Q'
        break
      case 1:
        rVal = aVal
        sVal = bVal
        rName = `R${aAddr}`
        sName = `R${bAddr}`
        break
      case 2:
        rVal = 0
        sVal = qVal
        rName = '0'
        sName = 'Q'
        break
      case 3:
        rVal = 0
        sVal = bVal
        rName = '0'
        sName = `R${bAddr}`
        break
      case 4:
        rVal = 0
        sVal = aVal
        rName = '0'
        sName = `R${aAddr}`
        break
      case 5:
        rVal = dVal
        sVal = aVal
        rName = 'D'
        sName = `R${aAddr}`
        break
      case 6:
        rVal = dVal
        sVal = qVal
        rName = 'D'
        sName = 'Q'
        break
      case 7:
        rVal = dVal
        sVal = 0
        rName = 'D'
        sName = '0'
        break
    }

    // Table 2-1: ALU function (I5..I3)
    // Note from Manual P.8: For subtraction (S-R or R-S), AM2901 adds bitwise ~subtrahend + minuend + Cn!
    let f = 0
    let carry: 0 | 1 = 0
    let overflow: 0 | 1 = 0
    let opStr = ''

    switch (inp.i5_3 & 7) {
      case 0: {
        // R + S + Cn
        const sum = rVal + sVal + cn
        f = sum & 0xffff
        carry = sum > 0xffff ? 1 : 0
        const rSgn = (rVal >> 15) & 1
        const sSgn = (sVal >> 15) & 1
        const fSgn = (f >> 15) & 1
        overflow = rSgn === sSgn && fSgn !== rSgn ? 1 : 0
        opStr = `${rName} + ${sName}${cn ? ' + 1' : ''}`
        break
      }
      case 1: {
        // S - R: S + (~R) + Cn
        const invR = (~rVal) & 0xffff
        const sum = sVal + invR + cn
        f = sum & 0xffff
        carry = sum > 0xffff ? 1 : 0
        const sSgn = (sVal >> 15) & 1
        const invRSgn = (invR >> 15) & 1
        const fSgn = (f >> 15) & 1
        overflow = sSgn === invRSgn && fSgn !== sSgn ? 1 : 0
        opStr = `${sName} - ${rName}${cn ? '' : ' - 1'}`
        break
      }
      case 2: {
        // R - S: R + (~S) + Cn
        const invS = (~sVal) & 0xffff
        const sum = rVal + invS + cn
        f = sum & 0xffff
        carry = sum > 0xffff ? 1 : 0
        const rSgn = (rVal >> 15) & 1
        const invSSgn = (invS >> 15) & 1
        const fSgn = (f >> 15) & 1
        overflow = rSgn === invSSgn && fSgn !== rSgn ? 1 : 0
        opStr = `${rName} - ${sName}${cn ? '' : ' - 1'}`
        break
      }
      case 3:
        f = (rVal | sVal) & 0xffff
        opStr = `${rName} ∨ ${sName}`
        break
      case 4:
        f = (rVal & sVal) & 0xffff
        opStr = `${rName} ∧ ${sName}`
        break
      case 5:
        f = ((~rVal) & sVal) & 0xffff
        opStr = `/${rName} ∧ ${sName}`
        break
      case 6:
        f = (rVal ^ sVal) & 0xffff
        opStr = `${rName} ⊕ ${sName}`
        break
      case 7:
        f = (~(rVal ^ sVal)) & 0xffff
        opStr = `/(${rName} ⊕ ${sName})`
        break
    }

    // Destination / Y selection (I8..I6)
    const dest = inp.i8_6 & 7
    const y = dest === 2 ? aVal : f
    const destDesc = [
      '→ Q',
      '(NOP)',
      `→ R${bAddr} (Y=R${aAddr})`,
      `→ R${bAddr}`,
      `/2 → R${bAddr}, Q/2`,
      `/2 → R${bAddr}`,
      '*2 → R${bAddr}, 2Q',
      `*2 → R${bAddr}`,
    ][dest].replace('${bAddr}', String(bAddr))

    const res: Am2901CombResult = {
      rVal,
      sVal,
      f,
      y,
      yActive: inp.oe === 0,
      carry,
      zero: f === 0 ? 1 : 0,
      overflow,
      sign: ((f >> 15) & 1) as 0 | 1,
      ram15Out: ((f >> 15) & 1) as 0 | 1,
      ram0Out: (f & 1) as 0 | 1,
      opName: `${opStr} ${destDesc}`,
    }
    this.lastComb = res
    return res
  }

  /**
   * Rising clock edge latch (happens when pressing START or on system CLK rising edge).
   */
  clockRisingEdge(inp: Am2901Inputs): Am2901CombResult {
    const comb = this.evaluate(inp)
    const bAddr = inp.bAddr & 0xf
    const dest = inp.i8_6 & 7
    const f = comb.f
    const ram15In = inp.ram15In ? 1 : 0
    const ram0In = inp.ram0In ? 1 : 0
    const q15In = inp.q15In ? 1 : 0
    const q0In = inp.q0In ? 1 : 0

    switch (dest) {
      case 0: // F -> Q
        this.q = f
        break
      case 1: // NOP
        break
      case 2: // F -> B, Y = A
      case 3: // F -> B, Y = F
        this.regs[bAddr] = f
        break
      case 4: // F/2 -> B, Q/2 -> Q
        this.regs[bAddr] = ((f >>> 1) | (ram15In << 15)) & 0xffff
        this.q = ((this.q >>> 1) | (q15In << 15)) & 0xffff
        break
      case 5: // F/2 -> B
        this.regs[bAddr] = ((f >>> 1) | (ram15In << 15)) & 0xffff
        break
      case 6: // 2F -> B, 2Q -> Q
        this.regs[bAddr] = ((f << 1) | ram0In) & 0xffff
        this.q = ((this.q << 1) | q0In) & 0xffff
        break
      case 7: // 2F -> B
        this.regs[bAddr] = ((f << 1) | ram0In) & 0xffff
        break
    }

    // Refresh combinational preview AFTER register update (for post-START LED display),
    // but return the PRE-EDGE `comb` so LC4256V latches Cy/Zero/OVR/Sign/RAM15/RAM0 on the exact same rising edge!
    this.evaluate(inp)
    return comb
  }
}

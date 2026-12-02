import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getTecExperimentById } from '../src/tec-xp/core/experiments.ts'
import {
  CAPSTONE_PRESETS,
  compileMicrocodeAbel,
  DEFAULT_MICROCODE,
  generateMicrocodeAbel,
  microInstructionToHex32,
} from '../src/tec-xp/core/microcode.ts'
import { Pcec16Terminal } from '../src/tec-xp/core/pcec16.ts'
import { createInitialTecState, TecXpSimulator } from '../src/tec-xp/core/tecSimulator.ts'

function createFresh() {
  const state = createInitialTecState()
  const sim = new TecXpSimulator(state)
  const term = new Pcec16Terminal(sim)
  return { state, sim, term }
}

describe('TEC-XP-II 四值逻辑网络与安全保护测试', () => {
  it('VCC 与 GND 短接应立即触发短路保护', () => {
    const { sim } = createFresh()
    sim.addSingleWire('SYS_VCC', 'SYS_GND')
    assert.equal(sim.state.shortCircuit, true)
    assert.ok(sim.state.conflicts.some((c) => c.kind === 'short_circuit'))
  })

  it('74LS244 三态使能 /G5 悬空为高阻，接地后驱动彩虹排线点亮 H3', () => {
    const { sim } = createFresh()
    sim.state.sw1Mach = false
    sim.state.sw2Am2910 = false
    sim.state.sw3Alu = false
    sim.addRibbonCable('DP*P5', 'DP*H3')
    sim.setDataSwitchGroup(5, 0xa5)
    assert.equal(sim.state.ledH[3], 0x00)
    sim.addSingleWire('G5', 'SYS_GND')
    assert.equal(sim.state.ledH[3], 0xa5)
  })

  it('ZIF 座 IC1 插装 74LS138 自由连线后正确译码，拔掉 VCC 后停止输出', () => {
    const { sim } = createFresh()
    getTecExperimentById('free').autoSetup(sim)
    sim.setDataSwitchGroup(0, 3)
    assert.equal(sim.state.ledH[0], 0xf7)
    sim.setDataSwitchGroup(0, 5)
    assert.equal(sim.state.ledH[0], 0xdf)
    const vccWire = sim.state.wires.find((w) => w.kind === 'single' && w.toPin === 'IC1_P16')
    assert.ok(vccWire)
    sim.removeWire(vccWire.id)
    assert.equal(sim.state.ledH[0], 0x00)
  })
})

describe('TEC-XP-II 实验 1：脱机 4×AM2901 16位运算器与总线冲突检测', () => {
  it('能完成 D1→R0、D2→R1、R0+R1、R0-R1 并检测 DB 三态冲突', () => {
    const { sim } = createFresh()
    getTecExperimentById('exp1').autoSetup(sim)
    assert.equal(sim.state.conflicts.length, 0)
    sim.clockStep()
    assert.equal(sim.alu.regs[0], 0x0305)

    sim.setDataSwitchGroup(5, 0x01)
    sim.setDataSwitchGroup(1, 0x03)
    sim.setDataSwitchGroup(0, 0x00)
    sim.clockStep()
    assert.equal(sim.alu.regs[1], 0x0300)

    // Deliberately trigger DB bus contention (G=0 & OE=0)
    sim.setDataSwitchGroup(5, 0x10)
    sim.setDataSwitchGroup(4, 0b01100000)
    sim.setDataSwitchGroup(3, 0b10000000)
    assert.ok(sim.state.conflicts.some((c) => c.kind === 'bus_contention'))

    // Release /G1 & /G0 -> conflict clears and DB shows R0+R1 = 0605H BEFORE START
    sim.state.wires
      .filter((w) => w.kind === 'single' && (w.fromPin === 'G1' || w.fromPin === 'G0'))
      .forEach((w) => sim.removeWire(w.id))
    assert.equal(sim.state.conflicts.length, 0)
    assert.equal(sim.state.db, 0x0605)
    sim.clockStep()
    assert.equal(sim.alu.regs[0], 0x0605)

    // R0 - R1 -> R0 (0605H - 0300H = 0305H)
    sim.setDataSwitchGroup(4, 0b01100100)
    sim.setDataSwitchGroup(3, 0b10001000)
    assert.equal(sim.state.db, 0x0305)
    sim.clockStep()
    assert.equal(sim.alu.regs[0], 0x0305)
  })
})

describe('TEC-XP-II 实验 2：WinPc-Ec16 监控终端与完整微程序执行', () => {
  it('未接 SEL_signal↔DP*IRL 时搜索串口失败，接好后可运行累加和与大小写转换子程序', () => {
    const { sim, term } = createFresh()
    assert.equal(term.autoSearchPort().ok, false)

    const exp2 = getTecExperimentById('exp2')
    exp2.autoSetup(sim)
    assert.equal(term.autoSearchPort().ok, true)

    const ex4 = exp2.examples!.find((e) => e.id === 'ex2_4')!
    assert.equal(term.loadExampleProgram({ name: ex4.title, sections: ex4.sections, runHint: ex4.runHint }).ok, true)
    sim.prepareProgramRun(0x2060)
    let returned = false
    for (let i = 0; i < 200; i++) {
      if (sim.stepMachineInstruction(false).returnedToMonitor) {
        returned = true
        break
      }
    }
    assert.equal(returned, true)
    assert.equal(sim.alu.regs[1], 55)

    const ex5 = exp2.examples!.find((e) => e.id === 'ex2_5')!
    assert.equal(term.loadExampleProgram({ name: ex5.title, sections: ex5.sections, runHint: ex5.runHint }).ok, true)
    sim.usart.txHistory = []
    sim.prepareProgramRun(0x2080)
    returned = false
    for (let i = 0; i < 500; i++) {
      if (sim.stepMachineInstruction(false).returnedToMonitor) {
        returned = true
        break
      }
    }
    assert.equal(returned, true)
    assert.equal(String.fromCharCode(...sim.usart.txHistory), 'ABCDEF')
    assert.equal(sim.readMemWord(0x20f0), 0x0061)
    assert.equal(sim.readMemWord(0x20f5), 0x0066)
  })
})

describe('TEC-XP-II 实验 3：HM6116 易失性 RAM vs HN58C65 扩展 EEPROM 与写延时', () => {
  it('EEPROM 断电保持且验证 00FF 延时丢写 vs 02FF 延时全成功', () => {
    const { sim, term } = createFresh()
    const exp3 = getTecExperimentById('exp3')
    assert.equal(sim.writeMemWord(0x4000, 0x2424).ok, false)

    exp3.autoSetup(sim)
    assert.equal(sim.isExtEepromWired().ready, true)
    assert.equal(sim.writeMemWord(0x2020, 0x2222).ok, true)
    assert.equal(sim.writeMemWord(0x4000, 0x2424).ok, true)

    sim.setMainPower(false)
    sim.setMainPower(true)
    assert.equal(sim.readMemWord(0x4000), 0x2424)
    assert.notEqual(sim.readMemWord(0x2020), 0x2222)

    // Fast CI check using 3-word write loop with authentic 00FF vs 02FF delay subroutine
    const shortEx = exp3.examples!.find((e) => e.id === 'ex3_short_delay')!
    term.loadExampleProgram({ name: shortEx.title, sections: shortEx.sections, runHint: shortEx.runHint })
    sim.writeMemWord(0x2003, 0x0003, { bypassWiringCheck: true }) // 3 words for fast CI
    sim.extEeprom.fill(0xffff)
    sim.state.eepromWriteErrors = 0
    sim.state.eepromWriteSuccesses = 0
    sim.state.eepromWriteBusyUntilTick = -1
    sim.prepareProgramRun(0x2000)
    for (let i = 0; i < 4000; i++) {
      if (sim.stepMachineInstruction(true).returnedToMonitor) break
    }
    assert.ok(sim.state.eepromWriteErrors > 0)

    const goodEx = exp3.examples!.find((e) => e.id === 'ex3_good_delay')!
    term.loadExampleProgram({ name: goodEx.title, sections: goodEx.sections, runHint: goodEx.runHint })
    sim.writeMemWord(0x2003, 0x0003, { bypassWiringCheck: true })
    sim.extEeprom.fill(0xffff)
    sim.state.eepromWriteErrors = 0
    sim.state.eepromWriteSuccesses = 0
    sim.state.eepromWriteBusyUntilTick = -1
    sim.prepareProgramRun(0x2000)
    for (let i = 0; i < 8000; i++) {
      if (sim.stepMachineInstruction(true).returnedToMonitor) break
    }
    assert.equal(sim.state.eepromWriteErrors, 0)
    assert.equal(sim.readMemWord(0x4000), 0x0000)
    assert.equal(sim.readMemWord(0x4002), 0x0002)
  })
})

describe('TEC-XP-II 实验 4 / 大实验：ABEL 编译烧录并验证扩展指令 ADRM DR, [SR]', () => {
  it('编译含 ADRM(E3H→33H) 的 ABEL 源码后真实执行 R1 + [2050H] → R1', () => {
    const { sim, term } = createFresh()
    getTecExperimentById('capstone').autoSetup(sim)
    const adrm = CAPSTONE_PRESETS.find((p) => p.id === 'ppt_adrm')!
    const mapWithAdrm = [...sim.mach.mapRom, adrm.mapEntry]
    const uWithAdrm = [...sim.mach.getMicrocodeList(), ...adrm.microcode]
    const compiled = compileMicrocodeAbel(generateMicrocodeAbel(mapWithAdrm, uWithAdrm), mapWithAdrm)
    assert.equal(compiled.ok, true, compiled.errors.join('; '))

    sim.mach.mapRom = compiled.mapRom
    sim.mach.loadMicrocodeTable(compiled.microcode)
    sim.writeMemWord(0x2050, 0x0009, { bypassWiringCheck: true })
    assert.equal(term.loadExampleProgram({ name: 'ADRM', sections: [{ addr: 0x2000, asm: adrm.verifyAsm }], runHint: '' }).ok, true)

    sim.prepareProgramRun(0x2000)
    for (let i = 0; i < 50; i++) {
      if (sim.stepMachineInstruction(false).returnedToMonitor) break
    }
    assert.equal(sim.alu.regs[1], 0x000a)
  })
})

describe('TEC-XP-II 扩展指令 PPJA DR (26H→30H/31H/32H) 专项验证', () => {
  it('控存 32 位十六进制微代码与手册完全一致', () => {
    const ppja = CAPSTONE_PRESETS.find((p) => p.id === 'b0_ppja')!
    assert.equal(ppja.mapEntry.opcode, 0x26)
    assert.equal(ppja.mapEntry.entryAddr, 0x30)
    assert.equal(microInstructionToHex32(DEFAULT_MICROCODE[0]), '0x04C82680')
    assert.equal(microInstructionToHex32(DEFAULT_MICROCODE[1]), '0x08D10020')
    assert.equal(microInstructionToHex32(DEFAULT_MICROCODE[2]), '0x00800880')
    assert.equal(microInstructionToHex32(ppja.microcode[0]), '0x03A00C80')
    assert.equal(microInstructionToHex32(ppja.microcode[1]), '0x03AA0D82')
    assert.equal(microInstructionToHex32(ppja.microcode[2]), '0x04D31825')
  })

  it('方式 A：T1–T5 逐拍执行 PPJA R1 (2610H) 状态轨迹与手册逐拍核对表一致', () => {
    const { sim } = createFresh()
    sim.setupPpjaSingleStepScene({ variantId: 'normal', boundaryTest: false })
    assert.equal(sim.state.yy, 0x01)
    assert.equal(sim.state.pc, 0x2005)

    for (let i = 0; i < 5; i++) sim.clockStep()

    assert.equal(sim.state.microTrace.length, 5)
    const [t1, t2, t3, t4, t5] = sim.state.microTrace
    assert.equal(t1.yy, 0x01)
    assert.equal(t1.ab, 0x2005)
    assert.equal(t1.dbText, '2610H')
    assert.equal(t1.nextDd, 0x02)

    assert.equal(t2.yy, 0x02)
    assert.equal(t2.ab, 0x2006)
    assert.equal(t2.nextDd, 0x30)

    assert.equal(t3.yy, 0x30)
    assert.equal(t3.hex32, '0x03A00C80')
    assert.equal(t3.dbText, '203BH')
    assert.equal(t3.nextDd, 0x31)

    assert.equal(t4.yy, 0x31)
    assert.equal(t4.hex32, '0x03AA0D82')
    assert.equal(t4.dbText, '27FEH')
    assert.equal(t4.nextDd, 0x32)

    assert.equal(t5.yy, 0x32)
    assert.equal(t5.hex32, '0x04D31825')
    assert.equal(t5.ab, 0x27fe)
    assert.equal(t5.dbText, '0006H')
    assert.equal(t5.nextDd, 0x01)
    assert.equal(t5.conflict, false)

    assert.equal(sim.alu.q, 0x203b)
    assert.equal(sim.mach.ar, 0x27fe)
    assert.equal(sim.alu.regs[4], 0x27ff)
    assert.equal(sim.alu.regs[1], 0x2041)
    assert.equal(sim.mach.flagC, 0)
    assert.equal(sim.mach.flagZ, 0)
  })

  it('终端全套验证：测试程序 1 (203B+0006=2041H) 与测试程序 2 (FFFF+0001=0000H, C=1 Z=1)', () => {
    const { sim, term } = createFresh()
    const capstone = getTecExperimentById('capstone')
    capstone.autoSetup(sim)
    sim.installPpjaVariant('normal')

    // Recompile through ABEL pipeline to ensure round-trip fidelity
    const abel = generateMicrocodeAbel(sim.mach.mapRom, sim.mach.getMicrocodeList())
    const compiled = compileMicrocodeAbel(abel, sim.mach.mapRom)
    assert.equal(compiled.ok, true, compiled.errors.join('; '))
    sim.mach.mapRom = compiled.mapRom
    sim.mach.loadMicrocodeTable(compiled.microcode)

    // Test Program 1: 203BH + 0006H = 2041H
    const prog1 = capstone.examples!.find((e) => e.id === 'cap_ppja_1')!
    assert.equal(term.loadExampleProgram({ name: prog1.title, sections: prog1.sections, runHint: '' }).ok, true)
    sim.prepareProgramRun(0x2000)
    let returned = false
    for (let i = 0; i < 40; i++) {
      if (sim.stepMachineInstruction(false).returnedToMonitor) {
        returned = true
        break
      }
    }
    assert.equal(returned, true)
    assert.equal(sim.alu.regs[1], 0x2041)
    assert.equal(sim.alu.regs[4], 0x27fe) // RET popped 27FD -> restored to 27FE!
    assert.equal(sim.mach.flagC, 0)
    assert.equal(sim.mach.flagZ, 0)

    // Test Program 2: FFFFH + 0001H = 0000H, C=1, Z=1
    const prog2 = capstone.examples!.find((e) => e.id === 'cap_ppja_2')!
    assert.equal(term.loadExampleProgram({ name: prog2.title, sections: prog2.sections, runHint: '' }).ok, true)
    sim.prepareProgramRun(0x2020)
    returned = false
    for (let i = 0; i < 40; i++) {
      if (sim.stepMachineInstruction(false).returnedToMonitor) {
        returned = true
        break
      }
    }
    assert.equal(returned, true)
    assert.equal(sim.alu.regs[1], 0x0000)
    assert.equal(sim.alu.regs[4], 0x27fe)
    assert.equal(sim.mach.flagC, 1)
    assert.equal(sim.mach.flagZ, 1)
  })

  it('常见故障①–④ 注入均准确复现手册所列硬件异常现象', () => {
    const { sim } = createFresh()

    // Fault #1: 32H aluoe=0 -> DB bus contention on T5
    sim.setupPpjaSingleStepScene({ variantId: 'fault_aluoe' })
    for (let i = 0; i < 5; i++) sim.clockStep()
    assert.equal(sim.state.microTrace[4].conflict, true)

    // Fault #2: 31H I8..6=011 -> AR gets 27FFH instead of 27FEH, reads sentinel 0099H -> R1=20D4H
    sim.setupPpjaSingleStepScene({ variantId: 'fault_i86' })
    for (let i = 0; i < 5; i++) sim.clockStep()
    assert.equal(sim.mach.ar, 0x27ff)
    assert.equal(sim.alu.regs[1], 0x203b + 0x0099)

    // Fault #3: 31H c0=0 -> SP stays 27FEH (not incremented)
    sim.setupPpjaSingleStepScene({ variantId: 'fault_c0' })
    for (let i = 0; i < 5; i++) sim.clockStep()
    assert.equal(sim.alu.regs[4], 0x27fe)

    // Fault #4: 32H flg=000 -> FFFFH+0001H yields R1=0000H, but C=0 Z=0!
    sim.setupPpjaSingleStepScene({ variantId: 'fault_flg', boundaryTest: true })
    for (let i = 0; i < 5; i++) sim.clockStep()
    assert.equal(sim.alu.regs[1], 0x0000)
    assert.equal(sim.mach.flagC, 0)
    assert.equal(sim.mach.flagZ, 0)
  })

  it('方式 B：脱机运算器 21 位开关 6 步验证复现 30H/31H/32H 数据通路', () => {
    const { sim } = createFresh()
    getTecExperimentById('exp1').autoSetup(sim)
    const setModeB = (a: number, b: number, i9: number, oe: number, c0: number, db: number, needG: boolean) => {
      const g1 = sim.state.wires.find((w) => w.kind === 'single' && (w.fromPin === 'G1' || w.toPin === 'G1'))
      const g0 = sim.state.wires.find((w) => w.kind === 'single' && (w.fromPin === 'G0' || w.toPin === 'G0'))
      if (needG) {
        if (!g1) sim.addSingleWire('G1', 'GND_LUG')
        if (!g0) sim.addSingleWire('G0', 'GND_LUG')
        sim.setDataSwitchGroup(1, (db >> 8) & 0xff)
        sim.setDataSwitchGroup(0, db & 0xff)
      } else {
        if (g1) sim.removeWire(g1.id)
        if (g0) sim.removeWire(g0.id)
      }
      sim.setDataSwitchGroup(5, ((a & 0xf) << 4) | (b & 0xf))
      sim.setDataSwitchGroup(4, (i9 >> 1) & 0xff)
      sim.setDataSwitchGroup(3, ((i9 & 1) << 7) | (oe << 6) | (c0 << 3))
      sim.evaluateCombinational()
    }

    // Step 1: R1 <- 203BH
    setModeB(0, 1, 0b011000111, 1, 0, 0x203b, true)
    sim.clockStep()
    assert.equal(sim.alu.regs[1], 0x203b)

    // Step 2 (30H): R1 -> Q
    setModeB(0, 1, 0b000000011, 0, 0, 0, false)
    assert.equal(sim.state.db, 0x203b)
    sim.clockStep()
    assert.equal(sim.alu.q, 0x203b)

    // Step 3: R4(SP) <- 27FEH
    setModeB(0, 4, 0b011000111, 1, 0, 0x27fe, true)
    sim.clockStep()
    assert.equal(sim.alu.regs[4], 0x27fe)

    // Step 4 (31H): Y=A(27FEH旧SP), SP+1->SP(27FFH)
    setModeB(4, 4, 0b010000011, 0, 1, 0, false)
    assert.equal(sim.state.db, 0x27fe) // Pre-START DB outputs OLD SP!
    sim.clockStep()
    assert.equal(sim.alu.regs[4], 0x27ff) // Post-START SP becomes 27FFH!

    // Step 5 (32H): D(0006H) + Q(203BH) -> R1(2041H)
    setModeB(0, 1, 0b011000110, 1, 0, 0x0006, true)
    assert.equal(sim.state.conflicts.length, 0)
    sim.clockStep()
    assert.equal(sim.alu.regs[1], 0x2041)

    // Step 6: Observe R1 on DB LEDs
    setModeB(0, 1, 0b011000011, 0, 0, 0, false)
    assert.equal(sim.state.db, 0x2041)
  })
})

describe('TEC-XP-II 实验 5、6、7：单独 MACH ALU、三级嵌套中断、脱机 8251 串口', () => {
  it('实验 5：单独 MACH 8位运算器完成初值赋值与累加', () => {
    const { sim } = createFresh()
    getTecExperimentById('exp5').autoSetup(sim)
    assert.equal(sim.state.db & 0xff, 0x25)
    sim.clockStep()
    assert.equal(sim.state.ab & 0xff, 0x25)
    sim.setDataSwitchGroup(5, 0x30)
    sim.setDataSwitchGroup(4, 0x10)
    assert.equal(sim.state.db & 0xff, 0x35)
    sim.clockStep()
    assert.equal(sim.state.ab & 0xff, 0x35)
  })

  it('实验 6：三级嵌套中断 1级被3级打断并进入3级中断服务程序', () => {
    const { sim, term } = createFresh()
    const exp6 = getTecExperimentById('exp6')
    exp6.autoSetup(sim)
    const nest = exp6.examples![0]
    assert.equal(term.loadExampleProgram({ name: nest.title, sections: nest.sections, runHint: '' }).ok, true)

    sim.prepareProgramRun(0x2000)
    sim.stepMachineInstruction(false) // EI
    assert.equal(sim.mach.inte, 1)

    sim.setInterruptButton(1, true)
    sim.setInterruptButton(1, false)
    let entered1 = false
    for (let i = 0; i < 10; i++) {
      if (sim.stepMachineInstruction(false).enteredInterrupt === 1) {
        entered1 = true
        break
      }
    }
    assert.equal(entered1, true)
    assert.equal(sim.mach.intPriority, 1)

    sim.stepMachineInstruction(false) // JMPA 2120
    sim.stepMachineInstruction(false) // EI
    sim.setInterruptButton(3, true)
    sim.setInterruptButton(3, false)
    let entered3 = false
    for (let i = 0; i < 10; i++) {
      if (sim.stepMachineInstruction(false).enteredInterrupt === 3) {
        entered3 = true
        break
      }
    }
    assert.equal(entered3, true)
    assert.equal(sim.mach.intPriority, 3)
  })

  it('实验 7：脱机手连 8251 写入 4EH / 37H 并输出字符 7', () => {
    const { sim } = createFresh()
    getTecExperimentById('exp7').autoSetup(sim)
    sim.usart.txHistory = []
    sim.clockStep()
    sim.setDataSwitchGroup(1, 0x37)
    sim.clockStep()
    assert.equal(sim.usart.initialized, true)
    sim.setDataSwitchGroup(0, 0x80)
    sim.clockStep()
    assert.equal(String.fromCharCode(...sim.usart.txHistory), '7')
  })
})

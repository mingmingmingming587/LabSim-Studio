import { binN, hex2, hex8, type MapRomEntry, type MicroInstruction } from './types.ts'

/**
 * Official 30 Basic Instructions + 3 Interrupt Extension Instructions (EI, DI, IRET)
 * from TEC-XP-II Lab Manual Table 1-1 & a_16_mc_1_new_1006.abl (Pages 6, 28, 30).
 */
export const DEFAULT_MAP_ROM: MapRomEntry[] = [
  { opcode: 0x00, mnemonic: 'ADD', entryAddr: 0x03, operandCount: 2, format: 'reg2', description: 'DR ← DR + SR (置 C,Z,V,S)' },
  { opcode: 0x01, mnemonic: 'SUB', entryAddr: 0x04, operandCount: 2, format: 'reg2', description: 'DR ← DR - SR (置 C,Z,V,S)' },
  { opcode: 0x02, mnemonic: 'AND', entryAddr: 0x07, operandCount: 2, format: 'reg2', description: 'DR ← DR & SR (清 C, 置 Z)' },
  { opcode: 0x03, mnemonic: 'CMP', entryAddr: 0x05, operandCount: 2, format: 'reg2', description: 'DR - SR (不写回, 置 C,Z)' },
  { opcode: 0x04, mnemonic: 'XOR', entryAddr: 0x09, operandCount: 2, format: 'reg2', description: 'DR ← DR ^ SR (清 C, 置 Z)' },
  { opcode: 0x05, mnemonic: 'TEST', entryAddr: 0x08, operandCount: 2, format: 'reg2', description: 'DR & SR (不写回, 清 C, 置 Z)' },
  { opcode: 0x06, mnemonic: 'OR', entryAddr: 0x06, operandCount: 2, format: 'reg2', description: 'DR ← DR | SR (清 C, 置 Z)' },
  { opcode: 0x07, mnemonic: 'MVRR', entryAddr: 0x0e, operandCount: 2, format: 'reg2', description: 'DR ← SR' },
  { opcode: 0x08, mnemonic: 'DEC', entryAddr: 0x0a, operandCount: 1, format: 'reg1', description: 'DR ← DR - 1 (置 C,Z)' },
  { opcode: 0x09, mnemonic: 'INC', entryAddr: 0x0b, operandCount: 1, format: 'reg1', description: 'DR ← DR + 1 (置 C,Z)' },
  { opcode: 0x0a, mnemonic: 'SHL', entryAddr: 0x0c, operandCount: 1, format: 'reg1', description: 'DR, C ← DR * 2 (逻辑左移)' },
  { opcode: 0x0b, mnemonic: 'SHR', entryAddr: 0x0d, operandCount: 1, format: 'reg1', description: 'DR, C ← DR / 2 (逻辑右移)' },
  { opcode: 0x41, mnemonic: 'JR', entryAddr: 0x0f, operandCount: 1, format: 'rel', description: '无条件相对转移 PC ← PC + offset' },
  { opcode: 0x44, mnemonic: 'JRC', entryAddr: 0x0f, operandCount: 1, format: 'rel', description: 'C=1 时相对转移' },
  { opcode: 0x45, mnemonic: 'JRNC', entryAddr: 0x0f, operandCount: 1, format: 'rel', description: 'C=0 时相对转移' },
  { opcode: 0x46, mnemonic: 'JRZ', entryAddr: 0x0f, operandCount: 1, format: 'rel', description: 'Z=1 时相对转移' },
  { opcode: 0x47, mnemonic: 'JRNZ', entryAddr: 0x0f, operandCount: 1, format: 'rel', description: 'Z=0 时相对转移' },
  { opcode: 0x80, mnemonic: 'JMPA', entryAddr: 0x12, operandCount: 1, format: 'abs', description: '绝对转移 PC ← ADR (双字指令)' },
  { opcode: 0x81, mnemonic: 'LDRR', entryAddr: 0x16, operandCount: 2, format: 'mem_ind', description: 'DR ← [SR] (寄存器间接读内存)' },
  { opcode: 0x82, mnemonic: 'IN', entryAddr: 0x10, operandCount: 1, format: 'io', description: 'R0 ← [I/O PORT] (串口读)' },
  { opcode: 0x83, mnemonic: 'STRR', entryAddr: 0x18, operandCount: 2, format: 'mem_st', description: '[DR] ← SR (寄存器间接写内存)' },
  { opcode: 0x84, mnemonic: 'PSHF', entryAddr: 0x1e, operandCount: 0, format: 'none', description: 'FLAG 入栈 (R4 为 SP)' },
  { opcode: 0x85, mnemonic: 'PUSH', entryAddr: 0x20, operandCount: 1, format: 'reg1', description: 'SR 入栈 (R4 为 SP)' },
  { opcode: 0x86, mnemonic: 'OUT', entryAddr: 0x11, operandCount: 1, format: 'io', description: '[I/O PORT] ← R0 (串口写)' },
  { opcode: 0x87, mnemonic: 'POP', entryAddr: 0x1a, operandCount: 1, format: 'reg1', description: 'DR ← 出栈' },
  { opcode: 0x88, mnemonic: 'MVRD', entryAddr: 0x13, operandCount: 2, format: 'imm', description: 'DR ← DATA (16位立即数, 双字指令)' },
  { opcode: 0x89, mnemonic: 'LDPC', entryAddr: 0x14, operandCount: 2, format: 'mem_ind', description: 'PC ← [SR]' },
  { opcode: 0x8c, mnemonic: 'POPF', entryAddr: 0x1c, operandCount: 0, format: 'none', description: 'FLAG ← 出栈' },
  { opcode: 0x8f, mnemonic: 'RET', entryAddr: 0x22, operandCount: 0, format: 'none', description: '子程序返回 PC ← 出栈' },
  { opcode: 0xce, mnemonic: 'CALA', entryAddr: 0x24, operandCount: 1, format: 'abs', description: '调用子程序 ADR (断点入栈)' },
  // Interrupt Extension Instructions (Manual P.28 & P.43-46)
  { opcode: 0x6e, mnemonic: 'EI', entryAddr: 0x27, operandCount: 0, format: 'none', description: '开中断 (INTE ← 1)' },
  { opcode: 0x6f, mnemonic: 'DI', entryAddr: 0x28, operandCount: 0, format: 'none', description: '关中断 (INTE ← 0)' },
  { opcode: 0xef, mnemonic: 'IRET', entryAddr: 0x29, operandCount: 0, format: 'none', description: '中断返回 (恢复 PC 与运行优先级)' },
]

function mi(
  addr: number,
  nadr: number,
  ci: number,
  cc: 0 | 1,
  aluoe: 0 | 1,
  c0: 0 | 1,
  i8_6: number,
  i5_3: number,
  i2_0: number,
  aSel: 0 | 1,
  bSel: 0 | 1,
  mio: 0 | 1,
  req: 0 | 1,
  we: 0 | 1,
  flg: number,
  arCe: 0 | 1,
  arAb: 0 | 1,
  comment: string,
): MicroInstruction {
  return { addr, nadr, ci, cc, aluoe, c0, i8_6, i5_3, i2_0, aSel, bSel, mio, req, we, flg, arCe, arAb, comment }
}

/**
 * Verbatim 32-bit Control Store (µCM) from official a_16_mc_1_new_1006.abl (Pages 30-32)
 * plus interrupt microinstructions at 0x27..0x2A for Lab 6.
 */
export const DEFAULT_MICROCODE: MicroInstruction[] = [
  mi(0x00, 0x01, 0b0011, 0, 0, 1, 0b000, 0b001, 0b001, 1, 0, 1, 0, 0, 0b000, 0, 0, '初始化: 设置 Q=0 (R0-R0→Q)'),
  mi(0x01, 0x02, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 0, '取指: MEM(PC)→IR, PC+1→PC'),
  mi(0x02, 0x00, 0b0010, 0, 0, 0, 0b000, 0b000, 0b010, 0, 0, 1, 0, 0, 0b000, 0, 0, 'MAP: 执行操作码映射分支'),
  mi(0x03, 0x01, 0b0011, 0, 0, 0, 0b011, 0b000, 0b001, 0, 0, 1, 0, 0, 0b001, 0, 0, 'ADD: DR+SR→DR (置C,Z)'),
  mi(0x04, 0x01, 0b0011, 0, 0, 1, 0b011, 0b001, 0b001, 0, 0, 1, 0, 0, 0b001, 0, 0, 'SUB: DR-SR→DR (置C,Z)'),
  mi(0x05, 0x01, 0b0011, 0, 0, 1, 0b001, 0b001, 0b001, 0, 0, 1, 0, 0, 0b001, 0, 0, 'CMP: DR-SR (置C,Z)'),
  mi(0x06, 0x01, 0b0011, 0, 0, 0, 0b011, 0b011, 0b001, 0, 0, 1, 0, 0, 0b010, 0, 0, 'OR: DR|SR→DR (清C,置Z)'),
  mi(0x07, 0x01, 0b0011, 0, 0, 0, 0b011, 0b100, 0b001, 0, 0, 1, 0, 0, 0b010, 0, 0, 'AND: DR&SR→DR (清C,置Z)'),
  mi(0x08, 0x01, 0b0011, 0, 0, 0, 0b001, 0b100, 0b001, 0, 0, 1, 0, 0, 0b010, 0, 0, 'TEST: DR&SR (清C,置Z)'),
  mi(0x09, 0x01, 0b0011, 0, 0, 0, 0b011, 0b110, 0b001, 0, 0, 1, 0, 0, 0b010, 0, 0, 'XOR: DR^SR→DR (清C,置Z)'),
  mi(0x0a, 0x01, 0b0011, 0, 0, 0, 0b011, 0b001, 0b011, 0, 0, 1, 0, 0, 0b001, 0, 0, 'DEC: DR-1→DR (置C,Z)'),
  mi(0x0b, 0x01, 0b0011, 0, 0, 1, 0b011, 0b000, 0b011, 0, 0, 1, 0, 0, 0b001, 0, 0, 'INC: DR+1→DR (置C,Z)'),
  mi(0x0c, 0x01, 0b0011, 0, 0, 0, 0b111, 0b000, 0b011, 0, 0, 1, 0, 0, 0b100, 0, 0, 'SHL: DR*2→DR (置C)'),
  mi(0x0d, 0x01, 0b0011, 0, 0, 0, 0b101, 0b000, 0b011, 0, 0, 1, 0, 0, 0b101, 0, 0, 'SHR: DR/2→DR (置C)'),
  mi(0x0e, 0x01, 0b0011, 0, 0, 0, 0b011, 0b000, 0b100, 0, 0, 1, 0, 0, 0b000, 0, 0, 'MVRR: SR→DR'),
  mi(0x0f, 0x01, 0b0011, 0, 0, 0, 0b001, 0b000, 0b000, 0, 0, 1, 0, 0, 0b000, 0, 0, 'JR_?: 条件成立时 PC+offset→PC'),
  mi(0x10, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b111, 1, 0, 0, 1, 1, 0b000, 0, 0, 'IN: (PORT)→R0'),
  mi(0x11, 0x01, 0b0011, 0, 0, 0, 0b001, 0b000, 0b100, 1, 0, 0, 1, 0, 0b000, 0, 0, 'OUT: R0→(PORT)'),
  mi(0x12, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 0, 'JMPA: MEM(PC)→PC'),
  mi(0x13, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b111, 0, 0, 0, 0, 1, 0b000, 0, 0, 'MVRD: MEM(PC)→DR, PC+1→PC'),
  mi(0x14, 0x00, 0b1110, 1, 0, 0, 0b001, 0b000, 0b100, 0, 0, 1, 0, 0, 0b000, 1, 0, 'LDPC(1): SR→AR'),
  mi(0x15, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 1, 'LDPC(2): MEM(AR)→PC'),
  mi(0x16, 0x00, 0b1110, 1, 0, 0, 0b001, 0b000, 0b100, 0, 0, 1, 0, 0, 0b000, 1, 0, 'LDRR(1): SR→AR'),
  mi(0x17, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b111, 0, 0, 0, 0, 1, 0b000, 0, 1, 'LDRR(2): MEM(AR)→DR'),
  mi(0x18, 0x00, 0b1110, 1, 0, 0, 0b001, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 1, 0, 'STRR(1): DR→AR'),
  mi(0x19, 0x01, 0b0011, 0, 0, 0, 0b001, 0b000, 0b100, 0, 0, 0, 0, 0, 0b000, 0, 1, 'STRR(2): SR→MEM(AR)'),
  mi(0x1a, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'POP(1): SP→AR, SP+1→SP'),
  mi(0x1b, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b111, 0, 0, 0, 0, 1, 0b000, 0, 1, 'POP(2): MEM(AR)→DR'),
  mi(0x1c, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'POPF(1): SP→AR, SP+1→SP'),
  mi(0x1d, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b011, 0, 1, 'POPF(2): MEM(AR)→FLAG'),
  mi(0x1e, 0x00, 0b1110, 1, 0, 0, 0b011, 0b001, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PSHF(1): SP-1→AR,SP'),
  mi(0x1f, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 0, 0b000, 0, 1, 'PSHF(2): FLAG→MEM(AR)'),
  mi(0x20, 0x00, 0b1110, 1, 0, 0, 0b011, 0b001, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PUSH(1): SP-1→AR,SP'),
  mi(0x21, 0x01, 0b0011, 0, 0, 0, 0b001, 0b000, 0b100, 0, 0, 0, 0, 0, 0b000, 0, 1, 'PUSH(2): SR→MEM(AR)'),
  mi(0x22, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'RET(1): SP→AR, SP+1→SP'),
  mi(0x23, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 1, 'RET(2): MEM(AR)→PC'),
  mi(0x24, 0x00, 0b1110, 1, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 0, 'CALA(1): MEM(PC)→PC, PC+1→NPC'),
  mi(0x25, 0x00, 0b1110, 1, 0, 0, 0b011, 0b001, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'CALA(2): SP-1→AR,SP'),
  mi(0x26, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 0, 0b000, 0, 1, 'CALA(3): NPC→MEM(AR)'),
  // Interrupt Extension Microinstructions (0x27..0x2A)
  mi(0x27, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 1, 0, 0, 0b000, 0, 0, 'EI: 开中断 INTE←1'),
  mi(0x28, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 1, 0, 0, 0b000, 0, 0, 'DI: 关中断 INTE←0'),
  mi(0x29, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'IRET(1): SP→AR, SP+1→SP'),
  mi(0x2a, 0x01, 0b0011, 0, 1, 0, 0b001, 0b000, 0b000, 0, 0, 0, 0, 1, 0b000, 0, 1, 'IRET(2): MEM(AR)→PC, 恢复优先级'),
]

/**
 * 13 Official NCIST Capstone Instruction Extension Tasks (from 4组成原理大实验题目.doc & 7 教学机微程序设计.ppt)
 */
export interface CapstoneExtensionPreset {
  id: string
  group: '小学号 (mod 6)' | '大学号 (mod 7)' | 'PPT 经典范例'
  title: string
  mapEntry: MapRomEntry
  microcode: MicroInstruction[]
  verifyAsm: string
}

export const CAPSTONE_PRESETS: CapstoneExtensionPreset[] = [
  {
    id: 'b0_ppja',
    group: '大学号 (mod 7)',
    title: '(0) PPJA DR — 栈顶出栈与 DR 相加 → DR (操作码 26H, 入口 30H–32H)',
    mapEntry: {
      opcode: 0x26,
      mnemonic: 'PPJA',
      entryAddr: 0x30,
      operandCount: 1,
      format: 'reg1',
      description: 'DR ← DR + MEM(SP); SP ← SP + 1 (置 C, Z)',
      isCustom: true,
    },
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2): SP→AR, SP+1→SP'),
      mi(0x32, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'PPJA(3): MEM(AR)+Q→DR'),
    ],
    verifyAsm: `MVRD R0, 0006\nPUSH R0\nMVRD R1, 203B\nDW 2610\nRET`,
  },
  {
    id: 'ppt_adrm',
    group: 'PPT 经典范例',
    title: 'ADRM DR, [SR] — DR + [SR] → DR (PPT 完整范例, 操作码 E3H, 入口 33H)',
    mapEntry: {
      opcode: 0xe3,
      mnemonic: 'ADRM',
      entryAddr: 0x33,
      operandCount: 2,
      format: 'mem_ind',
      description: 'DR ← DR + [SR] (PPT 5.7 完整范例)',
      isCustom: true,
    },
    microcode: [
      mi(0x33, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b001, 0, 0, 'ADRM(1): DR→Q'),
      mi(0x34, 0x00, 0b1110, 1, 0, 0, 0b001, 0b000, 0b100, 0, 0, 1, 0, 0, 0b000, 1, 0, 'ADRM(2): SR→AR'),
      mi(0x35, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'ADRM(3): Q+MEM(AR)→DR'),
    ],
    verifyAsm: `MVRD R1, 0001\nMVRD R2, 2050\nADRM R1, [R2]\nRET`,
  },
  {
    id: 's0_adcs',
    group: '小学号 (mod 6)',
    title: '(0) ADCS DR, SR — (DR + SR) / 4 → DR (操作码 20H, 入口 2BH)',
    mapEntry: {
      opcode: 0x20,
      mnemonic: 'ADCS',
      entryAddr: 0x2b,
      operandCount: 2,
      format: 'reg2',
      description: 'DR ← (DR + SR) / 4',
      isCustom: true,
    },
    microcode: [
      mi(0x2b, 0x00, 0b1110, 1, 0, 0, 0b101, 0b000, 0b001, 0, 0, 1, 0, 0, 0b001, 0, 0, 'ADCS(1): (DR+SR)/2→DR'),
      mi(0x2c, 0x01, 0b0011, 0, 0, 0, 0b101, 0b000, 0b011, 0, 0, 1, 0, 0, 0b101, 0, 0, 'ADCS(2): DR/2→DR'),
    ],
    verifyAsm: `MVRD R1, 0014\nMVRD R2, 000C\nADCS R1, R2\nRET`,
  },
  {
    id: 's1_sucs',
    group: '小学号 (mod 6)',
    title: '(1) SUCS DR, SR — (DR - SR) * 4 → DR (操作码 21H, 入口 2DH)',
    mapEntry: {
      opcode: 0x21,
      mnemonic: 'SUCS',
      entryAddr: 0x2d,
      operandCount: 2,
      format: 'reg2',
      description: 'DR ← (DR - SR) * 4',
      isCustom: true,
    },
    microcode: [
      mi(0x2d, 0x00, 0b1110, 1, 0, 1, 0b111, 0b001, 0b001, 0, 0, 1, 0, 0, 0b001, 0, 0, 'SUCS(1): (DR-SR)*2→DR'),
      mi(0x2e, 0x01, 0b0011, 0, 0, 0, 0b111, 0b000, 0b011, 0, 0, 1, 0, 0, 0b100, 0, 0, 'SUCS(2): DR*2→DR'),
    ],
    verifyAsm: `MVRD R1, 0015\nMVRD R2, 0005\nSUCS R1, R2\nRET`,
  },
  {
    id: 's2_xyze',
    group: '小学号 (mod 6)',
    title: '(2) XYZE DR, SR — (DR & SR) + 2 → DR (操作码 22H, 入口 36H)',
    mapEntry: {
      opcode: 0x22,
      mnemonic: 'XYZE',
      entryAddr: 0x36,
      operandCount: 2,
      format: 'reg2',
      description: 'DR ← (DR & SR) + 2',
      isCustom: true,
    },
    microcode: [
      mi(0x36, 0x00, 0b1110, 1, 0, 0, 0b011, 0b100, 0b001, 0, 0, 1, 0, 0, 0b010, 0, 0, 'XYZE(1): DR&SR→DR'),
      mi(0x37, 0x00, 0b1110, 1, 0, 1, 0b011, 0b000, 0b011, 0, 0, 1, 0, 0, 0b001, 0, 0, 'XYZE(2): DR+1→DR'),
      mi(0x38, 0x01, 0b0011, 0, 0, 1, 0b011, 0b000, 0b011, 0, 0, 1, 0, 0, 0b001, 0, 0, 'XYZE(3): DR+1→DR'),
    ],
    verifyAsm: `MVRD R1, 00FF\nMVRD R2, 003A\nXYZE R1, R2\nRET`,
  },
  {
    id: 'b3_hxrm',
    group: '大学号 (mod 7)',
    title: '(3) HXRM [DR], SR — DR + SR → [DR] (操作码 29H, 入口 39H)',
    mapEntry: {
      opcode: 0x29,
      mnemonic: 'HXRM',
      entryAddr: 0x39,
      operandCount: 2,
      format: 'mem_st',
      description: '[DR] ← DR + SR',
      isCustom: true,
    },
    microcode: [
      mi(0x39, 0x00, 0b1110, 1, 0, 0, 0b001, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 1, 0, 'HXRM(1): DR→AR'),
      mi(0x3a, 0x01, 0b0011, 0, 0, 0, 0b001, 0b000, 0b001, 0, 0, 0, 0, 0, 0b001, 0, 1, 'HXRM(2): DR+SR→MEM(AR)'),
    ],
    verifyAsm: `MVRD R1, 2050\nMVRD R2, 0008\nHXRM [R1], R2\nRET`,
  },
]

export function microInstructionToBits32(m: MicroInstruction): number[] {
  const pushBits = (arr: number[], val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) arr.push((val >> i) & 1)
  }
  const bits: number[] = []
  pushBits(bits, m.nadr, 6)
  pushBits(bits, m.ci, 4)
  bits.push(m.cc & 1)
  bits.push(m.aluoe & 1)
  bits.push(m.c0 & 1)
  pushBits(bits, m.i8_6, 3)
  pushBits(bits, m.i5_3, 3)
  pushBits(bits, m.i2_0, 3)
  bits.push(m.aSel & 1)
  bits.push(m.bSel & 1)
  bits.push(m.mio & 1)
  bits.push(m.req & 1)
  bits.push(m.we & 1)
  pushBits(bits, m.flg, 3)
  bits.push(m.arCe & 1)
  bits.push(m.arAb & 1)
  return bits
}

export function microInstructionToHex32(m: MicroInstruction): string {
  const bits = microInstructionToBits32(m)
  let v = 0
  for (let i = 0; i < 32; i++) v = ((v << 1) | (bits[i] & 1)) >>> 0
  return `0x${hex8(v)}`
}

export interface PpjaFaultVariant {
  id: 'normal' | 'fault_aluoe' | 'fault_i86' | 'fault_c0' | 'fault_flg'
  label: string
  symptom: string
  microcode: MicroInstruction[]
}

export const PPJA_FAULT_VARIANTS: PpjaFaultVariant[] = [
  {
    id: 'normal',
    label: '✅ 标准正确 PPJA (30H/31H/32H)',
    symptom: '0x03A00C80 / 0x03AA0D82 / 0x04D31825：R1=2041H，SP 复原，边界 C=1 Z=1',
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2): SP→AR, SP+1→SP'),
      mi(0x32, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'PPJA(3): MEM(AR)+Q→DR'),
    ],
  },
  {
    id: 'fault_aluoe',
    label: '💥 故障①：32H 忘设 aluoe=1',
    symptom: '32H 拍 ALU 与内存同时输出到 DB，立刻触发红条「总线竞争冲突 (X态)」！',
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2): SP→AR, SP+1→SP'),
      mi(0x32, 0x01, 0b0011, 0, 0, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'PPJA(3) [故障: aluoe=0 总线冲突!]'),
    ],
  },
  {
    id: 'fault_i86',
    label: '💥 故障②：31H 误设 I8..6=011',
    symptom: '31H 拍 Y=F 输出 SP+1 而非旧 SP，AR 错位+1 读到错误内存单元！',
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 1, 0b011, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2) [故障: I8..6=011 错读SP+1]'),
      mi(0x32, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'PPJA(3): MEM(AR)+Q→DR'),
    ],
  },
  {
    id: 'fault_c0',
    label: '💥 故障③：31H 忘设 c0=1',
    symptom: '31H 拍未加进位 1，SP 指针未弹出（少加 1），后续 RET 返回地址错乱！',
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 0, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2) [故障: c0=0 SP未加1]'),
      mi(0x32, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b001, 0, 1, 'PPJA(3): MEM(AR)+Q→DR'),
    ],
  },
  {
    id: 'fault_flg',
    label: '💥 故障④：32H 忘设 flg=001',
    symptom: '跑 0001H+FFFFH 时 R1=0000H，但标志位 C/Z 未更新（保持 0/0）！',
    microcode: [
      mi(0x30, 0x00, 0b1110, 1, 0, 0, 0b000, 0b000, 0b011, 0, 0, 1, 0, 0, 0b000, 0, 0, 'PPJA(1): DR→Q'),
      mi(0x31, 0x00, 0b1110, 1, 0, 1, 0b010, 0b000, 0b011, 0, 1, 1, 0, 0, 0b000, 1, 0, 'PPJA(2): SP→AR, SP+1→SP'),
      mi(0x32, 0x01, 0b0011, 0, 1, 0, 0b011, 0b000, 0b110, 0, 0, 0, 0, 1, 0b000, 0, 1, 'PPJA(3) [故障: flg=000 不置C/Z]'),
    ],
  },
]

export function bits32ToMicroInstruction(addr: number, bits: number[], comment = ''): MicroInstruction {
  const readBits = (start: number, len: number) => {
    let v = 0
    for (let i = 0; i < len; i++) v = (v << 1) | ((bits[start + i] ?? 0) & 1)
    return v
  }
  return {
    addr: addr & 0x3f,
    nadr: readBits(0, 6),
    ci: readBits(6, 4),
    cc: (bits[10] ? 1 : 0) as 0 | 1,
    aluoe: (bits[11] ? 1 : 0) as 0 | 1,
    c0: (bits[12] ? 1 : 0) as 0 | 1,
    i8_6: readBits(13, 3),
    i5_3: readBits(16, 3),
    i2_0: readBits(19, 3),
    aSel: (bits[22] ? 1 : 0) as 0 | 1,
    bSel: (bits[23] ? 1 : 0) as 0 | 1,
    mio: (bits[24] ? 1 : 0) as 0 | 1,
    req: (bits[25] ? 1 : 0) as 0 | 1,
    we: (bits[26] ? 1 : 0) as 0 | 1,
    flg: readBits(27, 3),
    arCe: (bits[30] ? 1 : 0) as 0 | 1,
    arAb: (bits[31] ? 1 : 0) as 0 | 1,
    comment,
  }
}

/**
 * Generates authentic a_16_mc_1_new_1006.abl ABEL-HDL source code from current MAPROM & Microcode!
 */
export function generateMicrocodeAbel(mapRom: MapRomEntry[], microcode: MicroInstruction[]): string {
  const mapLines = mapRom.map((m) => {
    const opBits = binN(m.opcode, 8).split('').join(',')
    const adrBits = binN(m.entryAddr, 6).split('').join(',')
    return `[${opBits}] -> [${adrBits}];   "${m.mnemonic.padEnd(5)} (${hex2(m.opcode)}H → ${hex2(m.entryAddr)}H) ${m.description}`
  })

  const uLines = [...microcode]
    .sort((a, b) => a.addr - b.addr)
    .map((u) => {
      const aBits = binN(u.addr, 6).split('').join(',')
      const sBits = microInstructionToBits32(u)
      const grouped = [
        sBits.slice(0, 6).join(','),
        sBits.slice(6, 10).join(','),
        String(sBits[10]),
        `${sBits[11]},${sBits[12]}`,
        `${sBits.slice(13, 16).join(',')} ${sBits.slice(16, 19).join(',')} ${sBits.slice(19, 22).join(',')}`,
        `${sBits[22]},${sBits[23]}`,
        `${sBits[24]},${sBits[25]},${sBits[26]}`,
        sBits.slice(27, 30).join(','),
        `${sBits[30]},${sBits[31]}`,
      ].join(', ')
      return `[${aBits}] -> [${grouped}];   "${hex2(u.addr)}H: ${u.comment}`
    })

  return `MODULE TEC_new
TITLE  'TEC-XP-II Microprogram Controller (LC4256V)'
                                   "a_16_mc_1_new_1006.abl
DECLARATIONS
  RESET,CLK           pin 151,68;
  IR15..IR0           pin 64..57,54..47;
  IR_G,IR_clk         pin 174,175;
  Cy,Zero             pin 169,171;
  AB15..AB0           pin 87..80,77..70;
  DB15..DB0           pin 24,23,26,25,28,27,30,29,32..39;
  MIO,REQ,WE          pin 95,94,93 istype 'dc,com';
  I8..I0              pin 14..21,135 istype 'dc,com';
  B3..B0,A3..A0       pin 9..12,5..8 istype 'com';
  aluoe,ram15,ram0,c0 pin 136,137,139,141 istype 'com';
  CI3..CI0,_CC,CCEN   pin 106..103,100,102;
  YY5..YY0            pin 124,125,122,123,120,121;
  DD7..DD0            pin 118,115,116,113,114,111,112,109;
  _MAP,_PL            pin 98,96;

EQUATIONS
  [DD5..DD0] = !_MAP&[madr5..madr0] # !_PL&[m_ir31..m_ir26];
  [CI3..CI0] = RESET&[0,0,0,0] # !RESET&[m_ir25..m_ir22];
  _CC = m_ir21;  CCEN = 0;
  [aluoe,c0,I8..I0,A_,B_,M_IO,REQ,WE] = [m_ir20..m_ir5];
  [flg2..flg0] = [m_ir4..m_ir2];  ar_ce = m_ir1;  ar_AB = m_ir0;

"========= 1. MAPROM 真值表（8位操作码 -> 6位微程序入口地址）=========
TRUTH_TABLE ([IR15..IR8] -> [madr5..madr0])
${mapLines.join('\n')}

"========= 2. 控制存储器 µCM 真值表（6位微地址 -> 32位微指令）=========
"格式: [nadr5..0, CI3..0, _CC, aluoe,c0, I8..I0, A_,B_, MIO,REQ,WE, flg2..0, ar_ce,ar_AB]
TRUTH_TABLE ([YY5..YY0] -> [sig31..sig0])
${uLines.join('\n')}

END
`
}

export interface AbelCompileResult {
  ok: boolean
  errors: string[]
  warnings: string[]
  mapRom: MapRomEntry[]
  microcode: MicroInstruction[]
  jedSummary: string
}

/**
 * Compiles edited ABEL-HDL microcode source (MAPROM + µCM TRUTH_TABLEs)
 * into live runnable tables + virtual JEDEC fuse summary for LC4256V!
 */
export function compileMicrocodeAbel(
  source: string,
  baseMapRom: MapRomEntry[],
): AbelCompileResult {
  const errors: string[] = []
  const warnings: string[] = []
  const mapEntries: MapRomEntry[] = []
  const uEntries: MicroInstruction[] = []

  const existingByOp = new Map<number, MapRomEntry>()
  baseMapRom.forEach((m) => existingByOp.set(m.opcode, m))

  let section: 'none' | 'maprom' | 'ucm' = 'none'
  const lines = source.split(/\r?\n/)

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const lineNo = i + 1
    // Split ABEL comment (starts with " or //)
    const commentMatch = raw.match(/("|\/\/)(.*)$/)
    const comment = commentMatch ? commentMatch[2].trim() : ''
    const code = (commentMatch ? raw.slice(0, commentMatch.index) : raw).trim()
    if (!code) continue

    if (/TRUTH_TABLE/i.test(code)) {
      if (/IR15/i.test(code) || /madr/i.test(code)) section = 'maprom'
      else if (/YY5/i.test(code) || /sig31/i.test(code)) section = 'ucm'
      continue
    }
    if (/^END\b/i.test(code)) break

    if (section === 'maprom' || section === 'ucm') {
      // Parse one or multiple [bits] -> [bits]; pairs on the same line
      const pairRe = /\[([01,\s]+)\]\s*->\s*\[([01,\s]+)\]/g
      let matched = false
      let m: RegExpExecArray | null
      while ((m = pairRe.exec(code)) !== null) {
        matched = true
        const lhsBits = m[1].replace(/[\s,]/g, '').split('').map(Number)
        const rhsBits = m[2].replace(/[\s,]/g, '').split('').map(Number)
        if (section === 'maprom') {
          if (lhsBits.length !== 8 || rhsBits.length !== 6) {
            errors.push(`第 ${lineNo} 行 MAPROM 位宽错误：期望 8位→6位，实际 ${lhsBits.length}位→${rhsBits.length}位`)
            continue
          }
          const opcode = lhsBits.reduce((acc, b) => (acc << 1) | b, 0)
          const entryAddr = rhsBits.reduce((acc, b) => (acc << 1) | b, 0)
          const known = existingByOp.get(opcode)
          const customMnemMatch = comment.match(/^([A-Z][A-Z0-9_]{1,6})\b/)
          const mnemonic = known?.mnemonic ?? customMnemMatch?.[1] ?? `EXT_${hex2(opcode)}`
          const isSingleOp = mnemonic === 'PPJA' || opcode === 0x26
          mapEntries.push({
            opcode,
            mnemonic,
            entryAddr,
            operandCount: known?.operandCount ?? (isSingleOp ? 1 : 2),
            format: known?.format ?? (isSingleOp ? 'reg1' : 'reg2'),
            description: known?.description ?? (comment || `用户扩展指令 (${hex2(opcode)}H)`),
            isCustom: !known || known.isCustom,
          })
        } else {
          if (lhsBits.length !== 6 || rhsBits.length !== 32) {
            errors.push(`第 ${lineNo} 行控存 µCM 位宽错误：期望 6位→32位，实际 ${lhsBits.length}位→${rhsBits.length}位`)
            continue
          }
          const addr = lhsBits.reduce((acc, b) => (acc << 1) | b, 0)
          const cleanComment = comment.replace(/^[0-9A-Fa-f]{2}H:\s*/, '')
          uEntries.push(bits32ToMicroInstruction(addr, rhsBits, cleanComment || `µInst ${hex2(addr)}H`))
        }
      }
      if (!matched && code.includes('->')) {
        errors.push(`第 ${lineNo} 行真值表语法无法解析: ${code.slice(0, 60)}`)
      }
    }
  }

  if (mapEntries.length === 0) errors.push('未检测到有效的 MAPROM 真值表（TRUTH_TABLE ([IR15..IR8] -> [madr5..madr0])）')
  if (uEntries.length < 3) errors.push('未检测到足够的微程序控存条目（至少需要 00H/01H/02H）')

  // Check duplicate microaddresses
  const seenU = new Set<number>()
  for (const u of uEntries) {
    if (seenU.has(u.addr)) {
      warnings.push(`控存地址 ${hex2(u.addr)}H 存在重复定义，后一条将覆盖前一条`)
    }
    seenU.add(u.addr)
  }

  // Verify every MAPROM entry points to an existing microcode address
  for (const m of mapEntries) {
    if (!seenU.has(m.entryAddr)) {
      warnings.push(`MAPROM 指令 ${m.mnemonic}(${hex2(m.opcode)}H) 指向未定义的微地址 ${hex2(m.entryAddr)}H`)
    }
  }

  const ok = errors.length === 0
  const fuseCount = mapEntries.length * 14 + uEntries.length * 38
  const jedSummary = ok
    ? `ispLEVER AHDL2BLF 编译成功 · LC4256V-75T176C · MAPROM=${mapEntries.length} 条 · µCM=${uEntries.length} 条 · 熔丝位 ${fuseCount} bits · JEDEC 校验和 0x${((fuseCount * 131 + uEntries.length * 17) & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`
    : `编译失败：共 ${errors.length} 处错误`

  return { ok, errors, warnings, mapRom: mapEntries, microcode: uEntries, jedSummary }
}

export const ALU8_ABEL_SOURCE = `MODULE ispmach
TITLE 'simple alu (实验5: 单独 MACH 8位运算器)'
"program alu8_16.abl — 连线: K→AB15..12(alu_f1,alu_f0,b_sel,oe), K→DB15..8(D7..0), VCC→MIO
DECLARATIONS
  clk                          pin 68;                  "系统单步时钟 (START)
  alu_f1,alu_f0,b_sel,oe       pin 87..84;              "输入控制信号 AB15~AB12
  D7..D0                       pin 24,23,26,25,28,27,30,29; "开关输入数据 DB15~DB8
  Y7..Y0                       pin 32..39;              "显示 ALU 结果 DB7~DB0
  carry,zero                   pin 80,81;               "显示 2 个特征位 AB9,AB8
  Acc_7..Acc_0                 pin 77..70;              "显示累加器内容 AB7~AB0
  Acc7..Acc0                   node istype 'reg,keep';  "8 位累加器

EQUATIONS
  when b_sel then B = Acc; else B = [0,0,0,0,0,0,0,0];
  when alu_f == [0,1] then { c0 = 1; a_sel = 1; }
  when a_sel then A = !D; else A = D;
  Acc := Y;  Acc.CLK = clk;
  [Acc_7..Acc_0] = Acc;  [Acc_7..Acc_0].oe = oe;
  "alu_f: 00=B+A, 01=B-A, 10=B&A, 11=B|A
END
`

export const HARDWIRED_ABEL_SOURCE = `MODULE TEC_new
TITLE 'Hardwired Controller (实验8: 硬布线控制器 inst_11_rom.abl)'
"支持 11 条指令硬布线节拍译码: ADD, AND, MVRD, JMPA + 扩展 SUB, SHR, JRNC, LDRR, STRR, IN, OUT
DECLARATIONS
  RESET,CLK   pin 151,68;
  IR15..IR0   pin 64..57,54..47;
  t_2..t_0    node istype 'reg,keep';   "节拍发生器 Timing: 000=取指(cif), 010=执行(cexe), 011=访存(cmem)
  pc15..pc0   node istype 'reg,keep';
  ar15..ar0   node istype 'reg,keep';
  flag_c,flag_z node istype 'reg,keep';

TRUTH_TABLE ([t_2..t_0, IR15..IR8] -> [aluoe,c0,I8..I0,A_,B_,MIO,REQ,WE])
  [0,0,0, x,x,x,x,x,x,x,x] -> [1,0, 001,000,000, 0,0, 0,0,1];  "cif: 取指 MEM(PC)->IR, PC+1->PC
  [0,1,0, 0,0,0,0,0,0,0,0] -> [0,0, 011,000,001, 0,0, 1,0,0];  "ADD  DR+SR->DR
  [0,1,0, 0,0,0,0,0,0,0,1] -> [0,1, 011,001,001, 0,0, 1,0,0];  "SUB  DR-SR->DR
  [0,1,0, 0,0,0,0,0,0,1,0] -> [0,0, 011,100,001, 0,0, 1,0,0];  "AND  DR&SR->DR
  [0,1,0, 0,0,0,0,1,0,1,1] -> [0,0, 101,000,011, 0,0, 1,0,0];  "SHR  DR/2->DR
  [0,1,0, 0,1,0,0,0,1,0,1] -> [0,0, 001,000,000, 0,0, 1,0,0];  "JRNC PC+offset->PC
  [0,1,0, 1,0,0,0,0,0,0,0] -> [1,0, 001,000,000, 0,0, 0,0,1];  "JMPA MEM(PC)->PC
  [0,1,0, 1,0,0,0,1,0,0,0] -> [1,0, 011,000,111, 0,0, 0,0,1];  "MVRD MEM(PC)->DR, PC+1->PC
  [0,1,0, 1,0,0,0,0,0,0,1] -> [0,0, 001,000,100, 0,0, 1,0,0];  "LDRR(1) SR->AR (转cmem)
  [0,1,1, 1,0,0,0,0,0,0,1] -> [1,0, 011,000,111, 0,0, 0,0,1];  "LDRR(2) MEM(AR)->DR
  [0,1,0, 1,0,0,0,0,0,1,1] -> [0,0, 001,000,011, 0,0, 1,0,0];  "STRR(1) DR->AR (转cmem)
  [0,1,1, 1,0,0,0,0,0,1,1] -> [0,0, 001,000,100, 0,0, 0,0,0];  "STRR(2) SR->MEM(AR)
  [0,1,0, 1,0,0,0,0,0,1,0] -> [1,0, 011,000,111, 1,0, 0,1,1];  "IN   (PORT)->R0
  [0,1,0, 1,0,0,0,0,1,1,0] -> [0,0, 001,000,100, 1,0, 0,1,0];  "OUT  R0->(PORT)
END
`

export const aluOperations = {
  add: '加法 A + B',
  subtract: '减法 A − B',
  and: '按位与 A AND B',
  or: '按位或 A OR B',
  xor: '按位异或 A XOR B',
}

export type AluOperation = keyof typeof aluOperations
export type Cable = { input: 'A' | 'B'; target: 'A' | 'B' }

export function hex(value: number, digits = 4) {
  return value.toString(16).toUpperCase().padStart(digits, '0')
}

export function evaluateAlu(a: number, b: number, operation: AluOperation, cables: Cable[]) {
  if (!['A', 'B'].every((name) => cables.some((cable) => cable.input === name && cable.target === name))) {
    return null
  }

  const values = { add: a + b, subtract: a - b, and: a & b, or: a | b, xor: a ^ b }
  const raw = values[operation]
  const word = raw & 0xffff
  const carry = operation === 'add' && raw > 0xffff
  const borrow = operation === 'subtract' && raw < 0
  return { word, carry, borrow, zero: word === 0 }
}

export const program = [
  { code: '1003', assembly: 'LOADI R0, 0003h' },
  { code: '1105', assembly: 'LOADI R1, 0005h' },
  { code: '2010', assembly: 'ADD R0, R1' },
  { code: '3010', assembly: 'STORE R0, [0010h]' },
  { code: 'F000', assembly: 'HALT' },
]

export function newCpu() {
  return { pc: 0, registers: Array<number>(16).fill(0), memory: 0, zero: false, halted: false }
}

export function stepCpu(cpu: ReturnType<typeof newCpu>) {
  if (cpu.halted) return
  const instruction = Number.parseInt(program[cpu.pc].code, 16)
  const register = (instruction >> 8) & 0xf
  const operand = instruction & 0xff

  switch (instruction >> 12) {
    case 1:
      cpu.registers[register] = operand
      break
    case 2:
      cpu.registers[register] = (cpu.registers[register] + cpu.registers[operand >> 4]) & 0xffff
      cpu.zero = cpu.registers[register] === 0
      break
    case 3:
      cpu.memory = cpu.registers[register]
      break
    case 15:
      cpu.halted = true
      return
  }
  cpu.pc++
}

export type Course = 'zigbee' | 'rfid' | 'sensor'
export type Module = 'coordinator' | 'node'
export const courseModules: Record<Course, Module[]> = {
  zigbee: ['coordinator', 'node'],
  rfid: [],
  sensor: [],
}

export const slotIds = ['SL01T', 'SL02T', 'SL03T', 'SL04T', 'SL05T', 'SL06T', 'SL07T', 'SL08T']
export const moduleNames: Record<Module, string> = {
  coordinator: 'ZigBee 协调器',
  node: 'ZigBee 终端节点',
}

export function newCourse() {
  return { slots: {} as Record<string, Module>, power: false, verticalSwitch: false, network: 0, log: [] as string[], received: '' }
}

export type CourseState = ReturnType<typeof newCourse>

export function installModule(course: Course, state: CourseState, module: Module, slot: string) {
  if (state.power || !slotIds.includes(slot) || !courseModules[course].includes(module)) {
    return false
  }
  for (const key of Object.keys(state.slots)) {
    if (state.slots[key] === module) delete state.slots[key]
  }
  state.slots[slot] = module
  return true
}

export function hasModule(state: CourseState, module: Module) {
  return Object.values(state.slots).includes(module)
}

export function runNetwork(state: CourseState, action: 'start' | 'join' | 'send') {
  if (!state.power || !hasModule(state, 'coordinator')) return '请安装协调器并上电。'
  if (action === 'start') {
    state.network = Math.max(1, state.network)
    return '协调器已建网。'
  }
  if (state.network === 0 || !hasModule(state, 'node')) return '请先建网并安装终端节点。'
  if (action === 'join') {
    state.network = 2
    return '终端已入网。'
  }
  if (state.network !== 2) return '请先让终端入网。'
  state.received = '温度 24.5 °C'
  return '收到演示数据：温度 24.5 °C。'
}

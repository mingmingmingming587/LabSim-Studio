import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateAlu, installModule, newCourse, newCpu, runNetwork, stepCpu } from '../src/simulation.ts'
import type { Cable } from '../src/simulation.ts'

test('ALU evaluates 16-bit results after both cables are connected', () => {
  const cables: Cable[] = [{ input: 'A', target: 'A' }, { input: 'B', target: 'B' }]
  assert.equal(evaluateAlu(3, 5, 'add', cables.slice(0, 1)), null)
  assert.equal(evaluateAlu(3, 5, 'add', [{ input: 'A', target: 'B' }, { input: 'B', target: 'A' }]), null)
  assert.deepEqual(evaluateAlu(3, 5, 'add', cables), { word: 8, carry: false, borrow: false, zero: false })
  assert.deepEqual(evaluateAlu(0xffff, 1, 'add', cables), { word: 0, carry: true, borrow: false, zero: true })
  assert.equal(evaluateAlu(0, 1, 'subtract', cables)?.borrow, true)
  assert.equal(evaluateAlu(0x5, 0x3, 'xor', cables)?.word, 6)
})

test('sample CPU advances PC, stores the result, and stops at HALT', () => {
  const cpu = newCpu()
  stepCpu(cpu)
  assert.equal(cpu.pc, 1)
  assert.equal(cpu.registers[0], 3)
  for (let step = 0; step < 4; step++) stepCpu(cpu)
  assert.equal(cpu.pc, 4)
  assert.equal(cpu.registers[0], 8)
  assert.equal(cpu.memory, 8)
  assert.equal(cpu.halted, true)
  stepCpu(cpu)
  assert.equal(cpu.pc, 4)
  assert.equal(newCpu().memory, 0)
})

test('ZigBee demo checks power, installation, network formation, and joining', () => {
  const state = newCourse()
  assert.equal(installModule('sensor', state, 'coordinator', 'SL04T'), false)
  assert.equal(installModule('zigbee', state, 'coordinator', 'SL99T'), false)
  assert.equal(installModule('zigbee', state, 'coordinator', 'SL04T'), true)
  assert.equal(installModule('zigbee', state, 'coordinator', 'SL03T'), true)
  assert.equal(state.slots.SL04T, undefined)
  assert.equal(installModule('zigbee', state, 'node', 'SL01T'), true)
  assert.match(runNetwork(state, 'start'), /上电/)
  state.power = true
  assert.equal(installModule('zigbee', state, 'node', 'SL06T'), false)
  assert.match(runNetwork(state, 'start'), /已建网/)
  assert.match(runNetwork(state, 'send'), /先让终端入网/)
  assert.match(runNetwork(state, 'join'), /已入网/)
  assert.match(runNetwork(state, 'send'), /收到/)
  assert.equal(state.received, '温度 24.5 °C')
})

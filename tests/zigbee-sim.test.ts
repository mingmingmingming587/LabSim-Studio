import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateGenericChallenge } from '../src/ftable-shared/challenges.ts'
import { compileZbFirmwareSource } from '../src/ftable-zigbee/core/firmware.ts'
import {
  buildFrame,
  buildTransparentSensorFrame,
  buildZSensorFrame,
  calcTiFcs,
  dissectZigbeeHex,
} from '../src/ftable-zigbee/core/protocol.ts'
import { createZbSimulator } from '../src/ftable-zigbee/core/simulator.ts'
import { ZB_SOURCE_CHALLENGES } from '../src/ftable-zigbee/core/sourceChallenges.ts'

test('1号箱 Z-Sensor 15B 帧与 calcFCS 校验完全一致', () => {
  const frame = buildZSensorFrame(0x142a, 27, 0x0000)
  assert.equal(frame.bytes.length, 15)
  assert.equal(frame.bytes[0], 0xfe)
  assert.equal(frame.bytes[14], calcTiFcs(frame.bytes.slice(1, 14)))
  const dissected = dissectZigbeeHex(frame.hex)
  assert.equal(dissected.ok, true)
  if (dissected.ok) {
    assert.ok(dissected.protocolName.includes('15B'))
  }
})

test('1号箱 V2.4 透传帧含类型字符、补码与 8 字节 IEEE 扩展地址', () => {
  const built = buildTransparentSensorFrame({
    parentAddr: 0x142a,
    origAddr: 0x4a12,
    typeChar: 'E',
    dataBytes: [58, 2, 26, 4],
    ieeeHex: '00:12:4B:00:01:00:02:14',
  })
  assert.equal(built.bytes[0], 0xfd)
  assert.equal(built.bytes[6], 'E'.charCodeAt(0))
  const dissected = dissectZigbeeHex(built.hex)
  assert.equal(dissected.ok, true)
  if (dissected.ok) {
    assert.ok(dissected.protocolName.includes('V2.4'))
  }
})

test('1号箱 电源防呆、小槽限制与 IAR 信道失配/恢复仿真', () => {
  const sim = createZbSimulator()
  // 禁止安装到大槽 SL07T
  const largeReject = sim.installModule('zbCoord', 'SL07T')
  assert.equal(largeReject.ok, false)

  // 一键装配实验 4 并检测树状自愈
  sim.setupExperimentQuick('zb-exp4')
  assert.equal(sim.state.power, true)
  assert.equal(sim.state.nodes.zbCoord.joined, true)
  assert.equal(sim.state.nodes.zbSensor2.parentId, 'zbSensor1')

  // 带电禁止拆模块
  const hotDetach = sim.detachModule('SL01T')
  assert.equal(hotDetach.ok, false)

  // R1 模拟断线并触发网络自愈，E1 (zbSensor2) 应自动重路由到 R2 (zbRouter2)
  sim.toggleNodeFault('zbSensor1')
  assert.equal(sim.state.nodes.zbSensor1.joined, false)
  const heal = sim.triggerNetworkSelfHeal()
  assert.equal(heal.ok, true)
  assert.equal(sim.state.nodes.zbSensor2.joined, true)
  assert.equal(sim.state.nodes.zbSensor2.parentId, 'zbRouter2')

  // 通过 CC Debugger 烧录错误信道 -> 节点因信道失配无法加入网络
  sim.toggleNodeFault('zbSensor1') // 恢复 R1
  const slotR1 = sim.getInstalledSlot('zbSensor1')!
  sim.attachDebugger(slotR1)
  const badCode = sim.state.nodes.zbSensor1.sourceCode.replace('#define DEFAULT_CHANLIST_CH    11', '#define DEFAULT_CHANLIST_CH    20')
  const flashBad = sim.compileAndFlashNode('zbSensor1', badCode)
  assert.equal(flashBad.ok, true)
  assert.equal(sim.state.nodes.zbSensor1.joined, false)
  assert.ok(sim.state.nodes.zbSensor1.joinStatusNote.includes('信道失配'))

  // 改回 11 信道并重新烧录 -> 立即入网
  const flashGood = sim.compileAndFlashNode('zbSensor1', sim.state.nodes.zbSensor1.sourceCode.replace('#define DEFAULT_CHANLIST_CH    20', '#define DEFAULT_CHANLIST_CH    11'))
  assert.equal(flashGood.ok, true)
  assert.equal(sim.state.nodes.zbSensor1.joined, true)
})

test('1号箱 广播/组播隔离、绑定单播、温湿度与 0x06 0x5B 声光控制', () => {
  const sim = createZbSimulator()
  sim.setupExperimentQuick('zb-exp8')

  // 组播退出与隔离
  sim.toggleGroupMembership('zbSensor2')
  const rxBefore = sim.state.nodes.zbSensor2.rxCount
  const multiRes = sim.sendBroadcastOrMulticast('multicast')
  assert.equal(multiRes.ok, true)
  assert.equal(sim.state.nodes.zbSensor2.rxCount, rxBefore)

  // 绑定配对与单播
  assert.equal(sim.sendBoundUnicast().ok, false) // 未绑定前不可直接单播
  assert.equal(sim.addBindingPair('zbSensor1', 'zbSensor2').ok, true)
  assert.equal(sim.sendBoundUnicast('HELLO_BIND').ok, true)

  // 温湿度读取与泛太 0x06 0x5B 声光控制
  sim.state.envTempC = 29.5
  const th = sim.collectTempHumidity()
  assert.equal(th.ok, true)
  assert.ok(th.message.includes('29.5'))

  const alarmFrame = buildFrame({ targetId: [0, 0, 2, 0x12], cmdCategory: 0x06, cmdCode: 0x5b, payload: [0x01] })
  const rawRes = sim.sendRawHexFrame(alarmFrame.hex)
  assert.equal(rawRes.ok, true)
  assert.equal(sim.state.nodes.zbSensor2.alarmOn, true)

  // 编译器越界拦截验证
  const compileErr = compileZbFirmwareSource('zbCoord', 'void main(void){}\n#define DEFAULT_CHANLIST_CH 99')
  assert.equal(compileErr.ok, false)

  // 挑战题校验
  const ch = ZB_SOURCE_CHALLENGES[0]
  assert.equal(evaluateGenericChallenge(ch, { chanMask: '0x00000800', panId: '0x0015' }).ok, true)

  // 出厂复位
  sim.resetToFactory()
  assert.equal(sim.state.power, false)
  assert.equal(sim.state.bindings.length, 0)
})

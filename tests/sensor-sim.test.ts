import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateGenericChallenge } from '../src/ftable-shared/challenges.ts'
import { compileSensorFirmware } from '../src/ftable-sensor/core/firmware.ts'
import { annotateSensorFrame, parseFrame } from '../src/ftable-sensor/core/protocol.ts'
import { createSensorSimulator } from '../src/ftable-sensor/core/simulator.ts'
import { SENSOR_SOURCE_CHALLENGES } from '../src/ftable-sensor/core/sourceChallenges.ts'

test('2号箱 大槽(环境类)与小槽物理尺寸防呆严格生效', () => {
  const sim = createSensorSimulator()

  // 环境类大板拒绝小槽
  assert.equal(sim.installModule('stm32Env', 'SL01T').ok, false)
  assert.equal(sim.installModule('stm32Env', 'SL07T').ok, true)

  // 小槽传感器模块拒绝大槽
  assert.equal(sim.installModule('cc2530Sensor1', 'SL08T').ok, false)
  assert.equal(sim.installModule('cc2530Sensor1', 'SL01T').ok, true)

  // 带电禁止拆卸
  sim.setPower(true)
  assert.equal(sim.detachModule('SL07T').ok, false)
})

test('2号箱 CC2530 / STM32 全系列传感 CRC8 帧编解码与阈值判定一致', () => {
  const sim = createSensorSimulator()
  sim.setupExperimentQuick('st-05') // 物理传感器：称重 HX712
  sim.state.env.weightGrams = 920
  const weightRes = sim.readSensor('weight', 'stm32Physics')
  assert.equal(weightRes.ok, true)
  assert.ok(weightRes.message.includes('超重'))
  const parsed = parseFrame(weightRes.hex!)
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.frame.localId[3], 0x0a)
    assert.equal(parsed.frame.cmdCode, 0x5c)
    assert.equal(parsed.frame.payload[1] & 0x02, 0x02) // bit1 超限报警置1
    const segs = annotateSensorFrame(parsed.frame)
    assert.ok(segs.some((s) => s.meaning.includes('920 g')))
  }

  // CC2530 SHT10 + 九轴 + 声音检测 + 颜色 RGB
  sim.setupExperimentQuick('cc-01')
  const th = sim.readSensor('tempHumi', 'cc2530Sensor1')
  assert.equal(th.ok, true)
  const pTh = parseFrame(th.hex!)
  assert.equal(pTh.ok, true)
  if (pTh.ok) assert.equal(pTh.frame.localId[3], 0x11)

  sim.setupExperimentQuick('st-08')
  sim.state.env.soundMv = 2100
  const snd = sim.readSensor('sound', 'stm32Recognition')
  assert.equal(snd.ok, true)
  assert.ok(snd.message.includes('NoiseFlag=1'))
})

test('2号箱 项目17(风扇温控仪) 与 项目18(倒车雷达) 闭环联动仿真', () => {
  const sim = createSensorSimulator()

  // 项目17：环境大板 + 开关板风扇闭环
  sim.setupExperimentQuick('st-17')
  assert.equal(sim.getInstalledSlot('stm32Env'), 'SL07T')
  sim.state.env.tempC = 32.5
  const hotLoop = sim.evaluateThermostatLoop()
  assert.equal(hotLoop.ok, true)
  assert.equal(sim.state.act.fanOn, true)

  sim.state.env.tempC = 22.0
  sim.evaluateThermostatLoop()
  assert.equal(sim.state.act.fanOn, false)

  // 项目18：超声波 + IO报警器 + 语音合成三板闭环
  sim.setupExperimentQuick('st-18')
  sim.state.env.ultrasonicCm = 24
  const danger = sim.evaluateRadarLoop()
  assert.equal(danger.ok, true)
  assert.equal(sim.state.act.alarmOn, true)
  assert.ok(sim.state.act.lastSpeechText.includes('24'))

  sim.state.env.ultrasonicCm = 95
  sim.evaluateRadarLoop()
  assert.equal(sim.state.act.alarmOn, false)
})

test('2号箱 执行器掩码状态机 + 通用协议扩展(数码管/点阵/OLED/电流/电压)', () => {
  const sim = createSensorSimulator()
  sim.setupExperimentQuick('act-02') // 开关控制板 (继电器/风扇/电磁铁)

  // 继电器首次打开 -> 0x01；重复打开 -> 0x03；断开 -> 0x04；重复断开 -> 0x0C
  assert.equal(sim.controlSwitchActuator('relay', true).ok, true)
  assert.equal(sim.state.act.relayBitmask, 0x01)
  sim.controlSwitchActuator('relay', true)
  assert.equal(sim.state.act.relayBitmask, 0x03)
  sim.controlSwitchActuator('relay', false)
  assert.equal(sim.state.act.relayBitmask, 0x04)
  sim.controlSwitchActuator('relay', false)
  assert.equal(sim.state.act.relayBitmask, 0x0c)

  // 执行器板 (步进电机 & PWM 舵机)
  sim.setupExperimentQuick('act-04')
  sim.controlMotorActuator({ kind: 'stepper', dir: 1, angleDeg: 90 })
  assert.equal(sim.state.act.stepperAngleDeg, 90)
  sim.controlMotorActuator({ kind: 'servo', angleDeg: 135 })
  assert.equal(sim.state.act.servoAngleDeg, 135)

  // I/O 按键 (4x4 矩阵键盘 + TTP229L 触控)
  sim.setupExperimentQuick('act-08')
  assert.equal(sim.pressMatrixKey(12).ok, true)
  assert.equal(sim.state.act.lastMatrixKey, 12)
  assert.equal(sim.pressTouchKey(3).ok, true)
  assert.equal(sim.state.act.lastTouchKey, 3)

  // 泛太协议纯仿真扩展 (数码管 0x55 / 点阵 0x29 / OLED 0x57 / 电流 0x14 / 电压 0x3C)
  sim.setupExperimentQuick('ext-01')
  assert.equal(sim.controlProtocolPeripheral({ kind: 'nixie', d1: 8, d2: 9 }).ok, true)
  assert.deepEqual(sim.state.act.nixieDigits, [8, 9])
  assert.equal(sim.controlProtocolPeripheral({ kind: 'oled', text: 'FTableOK' }).ok, true)
  assert.equal(sim.state.act.oledText, 'FTableOK')
  assert.equal(sim.readSensor('current', 'protoExt').ok, true)
  assert.equal(sim.readSensor('voltage', 'protoExt').ok, true)

  // 编译校验 + 源码闯关 + 复位
  assert.equal(compileSensorFirmware('stm32Env', 'void main(){}\n#define USART1_BAUDRATE 12345').ok, false)
  const ch = SENSOR_SOURCE_CHALLENGES[0]
  assert.equal(evaluateGenericChallenge(ch, { len: '0x04', cmdCode: '0x02', reportFn: 'sensor_s_report' }).ok, true)

  sim.resetToFactory()
  assert.equal(sim.state.power, false)
  assert.equal(sim.state.telemetryHistory.length, 0)
})

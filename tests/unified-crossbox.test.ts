import assert from 'node:assert/strict'
import test from 'node:test'
import { buildFrame, parseFrame } from '../src/ftable-rfid/core/protocol.ts'
import { createUnifiedBench } from '../src/ftable-shared/unifiedBench.ts'
import { ALL_UNIFIED_MODULE_IDS, UNIFIED_MODULES, getModulesForFilter } from '../src/ftable-shared/unifiedCatalog.ts'

test('统一硬件目录去重共 22 块且 1/2/3 号箱过滤分类准确', () => {
  assert.equal(ALL_UNIFIED_MODULE_IDS.length, 22)
  assert.equal(getModulesForFilter('all').length, 22)
  assert.equal(getModulesForFilter('1').length, 6)
  assert.equal(getModulesForFilter('2').length, 11)
  assert.equal(getModulesForFilter('3').length, 7)
  // 2号箱执行器板与 3号箱共用唯一实体 00:00:02:0B
  assert.equal(UNIFIED_MODULES.stm32Actuator.rfidId, 'stepperMotor')
  assert.equal(UNIFIED_MODULES.stm32Actuator.sensorId, 'stm32Actuator')
  // CC2530 传感 I/II 为 1&2 号箱共用实体
  assert.equal(UNIFIED_MODULES.cc2530Sensor1.zbId, 'zbSensor1')
  assert.equal(UNIFIED_MODULES.cc2530Sensor1.sensorId, 'cc2530Sensor1')
})

test('同一物理底座支持三箱混装、尺寸防呆、切科目不清空及智能一键跨箱装配', () => {
  const bench = createUnifiedBench({ disableStorage: true })

  // 尺寸防呆：大板拒小槽、小板拒大槽
  assert.equal(bench.installUnifiedModule('stm32Env', 'SL01T').ok, false)
  assert.equal(bench.installUnifiedModule('stm32Env', 'SL07T').ok, true)
  assert.equal(bench.installUnifiedModule('hf1356m', 'SL08T').ok, false)

  // 同台混装 1号 ZigBee 协调器 + CC2530 + 2号显示板 + 3号高频
  assert.equal(bench.installUnifiedModule('zbCoord', 'SL05T').ok, true)
  assert.equal(bench.installUnifiedModule('cc2530Sensor1', 'SL06T').ok, true)
  assert.equal(bench.installUnifiedModule('protoExt', 'SL04T').ok, true)

  // 运行 3号箱 2.7 停车收费一键装配：自动在 SL01T 装 3号高频、SL02T 装 2号执行器(02:0B)，同时保留 SL04T/SL05T/SL06T/SL07T
  bench.rfidSim.quickSetupExperiment('hf-7')
  assert.equal(bench.chassis.slots.SL01T, 'hf1356m')
  assert.equal(bench.chassis.slots.SL02T, 'stm32Actuator')
  assert.equal(bench.chassis.slots.SL04T, 'protoExt')
  assert.equal(bench.chassis.slots.SL05T, 'zbCoord')
  assert.equal(bench.chassis.slots.SL06T, 'cc2530Sensor1')
  assert.equal(bench.chassis.slots.SL07T, 'stm32Env')

  // 1号箱协调器与共用 CC2530 在同一底座立即入网（无需重新插拔）
  assert.equal(bench.zbSim.state.nodes.zbCoord.joined, true)
  assert.equal(bench.zbSim.state.nodes.zbSensor1.joined, true)

  // 带电禁止拆卸
  assert.equal(bench.detachUnifiedSlot('SL01T').ok, false)
})

test('3号箱停车收费/门禁跨箱真调用 2号箱舵机(06:51)、步进(06:59)、I/O报警(06:5B)、电插锁(06:4D)及显示板(06:55/57)', () => {
  const bench = createUnifiedBench({ disableStorage: true })
  bench.installUnifiedModule('protoExt', 'SL04T')
  bench.installUnifiedModule('stm32Switch', 'SL05T')

  // 一键装配 2.7 停车收费 (hf1356m -> SL01T, stm32Actuator -> SL02T)
  bench.rfidSim.quickSetupExperiment('hf-7')

  // 1) PWM 舵机模式抬杆 -> 真实驱动 2号箱 02:0B 舵机至 90°
  const servoRes = bench.rfidSim.triggerGateActuator(true, 'servo')
  assert.equal(servoRes.ok, true)
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 90)
  assert.equal(servoRes.txFrame?.cmdCode, 0x51)
  assert.equal(servoRes.txFrame?.targetId[3], 0x0b)

  // 2) 步进 + 舵机双联动落杆复位 -> 双双回 0°
  const closeRes = bench.rfidSim.triggerGateActuator(false, 'both')
  assert.equal(closeRes.ok, true)
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 0)
  assert.equal(bench.sensorSim.state.act.stepperAngleDeg, 0)

  // 3) 2号箱显示扩展板同步刷新数码管与 OLED
  bench.rfidSim.syncDisplayFeedback({ digits: [4, 8], oledText: 'PARK OK' })
  assert.deepEqual(bench.sensorSim.state.act.nixieDigits, [4, 8])
  assert.equal(bench.sensorSim.state.act.oledText, 'PARK OK')

  // 4) 在 3号箱协议分析仪手发原始 HEX 控制 2号箱 PWM 舵机转 135° (0x06 0x51)
  const rawServo = buildFrame({
    targetId: [0x00, 0x00, 0x02, 0x0b],
    cmdCategory: 0x06,
    cmdCode: 0x51,
    payload: [135],
  })
  const parsedCheck = parseFrame(rawServo.hex)
  assert.equal(parsedCheck.ok, true)
  const rawRes = bench.rfidSim.sendRawHex(rawServo.hex)
  assert.equal(rawRes.ok, true)
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 135)

  // 5) 拔掉 2号箱执行器模块后，3号箱抬杆必须报真实无应答，不可静默成功
  bench.setPower(false)
  assert.equal(bench.detachUnifiedSlot('SL02T').ok, true)
  bench.setPower(true)
  const missingRes = bench.rfidSim.triggerGateActuator(true, 'servo')
  assert.equal(missingRes.ok, false)
  assert.ok(missingRes.message.includes('未安装'))

  // 6) 一键装配 1.7 低频门禁 (lf-7) 自动同时装配 2号箱执行器(02:0B) 与 I/O 报警模块(02:05)
  bench.rfidSim.quickSetupExperiment('lf-7')
  assert.equal(bench.getInstalledSlot('lf125k'), 'SL01T')
  assert.equal(bench.getInstalledSlot('stm32Actuator'), 'SL02T')
  assert.equal(bench.getInstalledSlot('stm32Io'), 'SL03T')

  // 非法卡报警优先发送原厂 0x06 0x5B 到 2号箱 02:05
  const alarmOn = bench.rfidSim.triggerAlarmFeedback(true, 'lf125k', '测试报警')
  assert.equal(alarmOn.ok, true)
  assert.equal(bench.sensorSim.state.act.alarmOn, true)
  assert.equal(alarmOn.txFrame?.cmdCode, 0x5b)
  assert.equal(alarmOn.txFrame?.targetId[3], 0x05)

  // 2号箱开关模块电插锁开锁 (0x06 0x4D)
  const magLock = bench.rfidSim.triggerGateActuator(true, 'magnet')
  assert.equal(magLock.ok, true)
  assert.equal(bench.sensorSim.state.act.magnetOn, true)
})

test('1号箱 ZigBee 协调器无线中继控制同台 2号箱外设及全平台出厂复位', () => {
  const bench = createUnifiedBench({ disableStorage: true })
  bench.installUnifiedModule('zbCoord', 'SL01T')
  bench.installUnifiedModule('stm32Actuator', 'SL02T')
  bench.installUnifiedModule('stm32Switch', 'SL03T')
  bench.installUnifiedModule('stm32Detect', 'SL04T')
  bench.setPower(true)
  bench.setSerialOpen(true)

  const servoRelay = bench.wirelessRelayToSensorBoard('servo')
  assert.equal(servoRelay.ok, true)
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 90)
  // 改为非默认舵机角验证复位会还原出厂默认值 90°
  bench.rfidSim.triggerGateActuator(false, 'servo')
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 0)

  const fanRelay = bench.wirelessRelayToSensorBoard('fan_on')
  assert.equal(fanRelay.ok, true)
  assert.equal(bench.sensorSim.state.act.fanOn, true)

  const sonicRelay = bench.wirelessRelayToSensorBoard('ultrasonic')
  assert.equal(sonicRelay.ok, true)

  bench.resetAllToFactory()
  assert.equal(bench.chassis.power, false)
  assert.equal(bench.installedCount(), 0)
  assert.equal(bench.sensorSim.state.act.fanOn, false)
  assert.equal(bench.sensorSim.state.act.servoAngleDeg, 90)
})

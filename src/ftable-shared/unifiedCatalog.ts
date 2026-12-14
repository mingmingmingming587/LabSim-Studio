/**
 * 1号/2号/3号实验箱统一硬件目录（去重后共 22 块实体板卡）与跨箱 ID 映射
 * 同一块 SeaIOT-FTable-02 磁吸底座共用 8 个物理槽位（SL01T~SL06T 小槽 + SL07T~SL08T 大槽）
 */
import { MODULES as RFID_MODULES, type ModuleId as RfidModId } from '../ftable-rfid/core/catalog.ts'
import { SENSOR_MODULES, type SensorModId } from '../ftable-sensor/core/catalog.ts'
import { ZB_MODULES, type ZbNodeId } from '../ftable-zigbee/core/catalog.ts'
import type { Course } from '../simulation.ts'
import type { SlotSize } from './platform.ts'

export type UnifiedModuleId =
  | 'zbCoord'
  | 'zbRouter2'
  | 'zbEnd2'
  | 'zbEnd3'
  | 'cc2530Sensor1'
  | 'cc2530Sensor2'
  | 'stm32Env'
  | 'stm32Detect'
  | 'stm32Magnetic'
  | 'stm32Physics'
  | 'stm32Recognition'
  | 'stm32Switch'
  | 'stm32Actuator'
  | 'stm32Io'
  | 'protoExt'
  | 'lf125k'
  | 'hf1356m'
  | 'uhf900m'
  | 'rf24gReader'
  | 'rf24gTag'
  | 'barcode'
  | 'fingerprint'

export type BoxOrigin = '1' | '2' | '1&2' | '3'
export type BoxFilterKey = 'all' | '1' | '2' | '3'

export interface UnifiedModuleSpec {
  id: UnifiedModuleId
  boxOrigin: BoxOrigin
  boxBadge: string
  name: string
  shortName: string
  modelCode: string
  slotSize: SlotSize
  mcu: string
  debuggerKind: 'ccdebug' | 'jlink' | 'proto'
  debuggerLabel: 'CC Debugger 10P' | 'ARM J-Link 20P' | '纯协议模拟'
  image: string | null
  addrHint: string
  summary: string
  rfidId?: RfidModId
  sensorId?: SensorModId
  zbId?: ZbNodeId
  /** 默认点击“烧录/源码”跳转到哪一箱的编译器视图 */
  primaryCourse: Course
}

export const UNIFIED_MODULES: Record<UnifiedModuleId, UnifiedModuleSpec> = {
  // ===== 1号箱（ZigBee 无线通信） =====
  zbCoord: {
    id: 'zbCoord',
    boxOrigin: '1',
    boxBadge: '1号箱',
    name: ZB_MODULES.zbCoord.name,
    shortName: ZB_MODULES.zbCoord.shortName,
    modelCode: ZB_MODULES.zbCoord.modelCode,
    slotSize: 'small',
    mcu: ZB_MODULES.zbCoord.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: ZB_MODULES.zbCoord.image,
    addrHint: 'PAN 0x0000 · 01:00',
    summary: ZB_MODULES.zbCoord.description,
    zbId: 'zbCoord',
    primaryCourse: 'zigbee',
  },
  zbRouter2: {
    id: 'zbRouter2',
    boxOrigin: '1',
    boxBadge: '1号箱',
    name: ZB_MODULES.zbRouter2.name,
    shortName: ZB_MODULES.zbRouter2.shortName,
    modelCode: ZB_MODULES.zbRouter2.modelCode,
    slotSize: 'small',
    mcu: ZB_MODULES.zbRouter2.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: ZB_MODULES.zbRouter2.image,
    addrHint: 'Router · 0x2810',
    summary: ZB_MODULES.zbRouter2.description,
    zbId: 'zbRouter2',
    primaryCourse: 'zigbee',
  },
  zbEnd2: {
    id: 'zbEnd2',
    boxOrigin: '1',
    boxBadge: '1号箱',
    name: ZB_MODULES.zbEnd2.name,
    shortName: ZB_MODULES.zbEnd2.shortName,
    modelCode: ZB_MODULES.zbEnd2.modelCode,
    slotSize: 'small',
    mcu: ZB_MODULES.zbEnd2.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: ZB_MODULES.zbEnd2.image,
    addrHint: 'End · 0x5B21',
    summary: ZB_MODULES.zbEnd2.description,
    zbId: 'zbEnd2',
    primaryCourse: 'zigbee',
  },
  zbEnd3: {
    id: 'zbEnd3',
    boxOrigin: '1',
    boxBadge: '1号箱',
    name: ZB_MODULES.zbEnd3.name,
    shortName: ZB_MODULES.zbEnd3.shortName,
    modelCode: ZB_MODULES.zbEnd3.modelCode,
    slotSize: 'small',
    mcu: ZB_MODULES.zbEnd3.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: ZB_MODULES.zbEnd3.image,
    addrHint: '声光执行 · 0x6C33',
    summary: ZB_MODULES.zbEnd3.description,
    zbId: 'zbEnd3',
    primaryCourse: 'zigbee',
  },

  // ===== 1&2号箱通用 CC2530 传感模块 =====
  cc2530Sensor1: {
    id: 'cc2530Sensor1',
    boxOrigin: '1&2',
    boxBadge: '1&2号箱共用',
    name: 'CC2530 传感器模块 I（兼 ZigBee R1）',
    shortName: 'CC2530 传感I',
    modelCode: SENSOR_MODULES.cc2530Sensor1.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.cc2530Sensor1.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: SENSOR_MODULES.cc2530Sensor1.image,
    addrHint: '02:11 · 0x142A',
    summary: '1号箱作 ZigBee Router (R1) 无线采集节点，2号箱作 SHT10/光照/烟雾有线传感器（IAR 烧录同一块实体板）。',
    sensorId: 'cc2530Sensor1',
    zbId: 'zbSensor1',
    primaryCourse: 'sensor',
  },
  cc2530Sensor2: {
    id: 'cc2530Sensor2',
    boxOrigin: '1&2',
    boxBadge: '1&2号箱共用',
    name: 'CC2530 传感器模块 II（兼 ZigBee E1）',
    shortName: 'CC2530 传感II',
    modelCode: SENSOR_MODULES.cc2530Sensor2.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.cc2530Sensor2.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: SENSOR_MODULES.cc2530Sensor2.image,
    addrHint: '02:12 · 0x4A12',
    summary: '1号箱作 ZigBee EndDevice (E1) 与 0x06 0x5B 声光受控点，2号箱作霍尔/人体/九轴采集板。',
    sensorId: 'cc2530Sensor2',
    zbId: 'zbSensor2',
    primaryCourse: 'sensor',
  },

  // ===== 2号箱（STM32 传感与执行器） =====
  stm32Env: {
    id: 'stm32Env',
    boxOrigin: '2',
    boxBadge: '2号箱 · 大槽',
    name: SENSOR_MODULES.stm32Env.name,
    shortName: SENSOR_MODULES.stm32Env.shortName,
    modelCode: SENSOR_MODULES.stm32Env.modelCode,
    slotSize: 'large',
    mcu: SENSOR_MODULES.stm32Env.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Env.image,
    addrHint: '02:01 · SL07T/08T',
    summary: SENSOR_MODULES.stm32Env.description,
    sensorId: 'stm32Env',
    primaryCourse: 'sensor',
  },
  stm32Detect: {
    id: 'stm32Detect',
    boxOrigin: '2',
    boxBadge: '2号箱',
    name: SENSOR_MODULES.stm32Detect.name,
    shortName: SENSOR_MODULES.stm32Detect.shortName,
    modelCode: SENSOR_MODULES.stm32Detect.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Detect.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Detect.image,
    addrHint: '02:02 · 超声波/PIR',
    summary: SENSOR_MODULES.stm32Detect.description,
    sensorId: 'stm32Detect',
    primaryCourse: 'sensor',
  },
  stm32Magnetic: {
    id: 'stm32Magnetic',
    boxOrigin: '2',
    boxBadge: '2号箱',
    name: SENSOR_MODULES.stm32Magnetic.name,
    shortName: SENSOR_MODULES.stm32Magnetic.shortName,
    modelCode: SENSOR_MODULES.stm32Magnetic.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Magnetic.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Magnetic.image,
    addrHint: '02:03 · 霍尔/九轴',
    summary: SENSOR_MODULES.stm32Magnetic.description,
    sensorId: 'stm32Magnetic',
    primaryCourse: 'sensor',
  },
  stm32Physics: {
    id: 'stm32Physics',
    boxOrigin: '2',
    boxBadge: '2号箱',
    name: SENSOR_MODULES.stm32Physics.name,
    shortName: SENSOR_MODULES.stm32Physics.shortName,
    modelCode: SENSOR_MODULES.stm32Physics.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Physics.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Physics.image,
    addrHint: '02:0A · 称重/震动',
    summary: SENSOR_MODULES.stm32Physics.description,
    sensorId: 'stm32Physics',
    primaryCourse: 'sensor',
  },
  stm32Recognition: {
    id: 'stm32Recognition',
    boxOrigin: '2',
    boxBadge: '2号箱',
    name: SENSOR_MODULES.stm32Recognition.name,
    shortName: SENSOR_MODULES.stm32Recognition.shortName,
    modelCode: SENSOR_MODULES.stm32Recognition.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Recognition.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Recognition.image,
    addrHint: '02:09 · 语音/RGB',
    summary: SENSOR_MODULES.stm32Recognition.description,
    sensorId: 'stm32Recognition',
    primaryCourse: 'sensor',
  },
  stm32Switch: {
    id: 'stm32Switch',
    boxOrigin: '2',
    boxBadge: '2号箱',
    name: SENSOR_MODULES.stm32Switch.name,
    shortName: SENSOR_MODULES.stm32Switch.shortName,
    modelCode: SENSOR_MODULES.stm32Switch.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Switch.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Switch.image,
    addrHint: '02:04 · 电磁锁/风扇',
    summary: SENSOR_MODULES.stm32Switch.description,
    sensorId: 'stm32Switch',
    primaryCourse: 'sensor',
  },
  stm32Actuator: {
    id: 'stm32Actuator',
    boxOrigin: '2',
    boxBadge: '2号箱 · 跨箱执行',
    name: SENSOR_MODULES.stm32Actuator.name,
    shortName: SENSOR_MODULES.stm32Actuator.shortName,
    modelCode: SENSOR_MODULES.stm32Actuator.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Actuator.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Actuator.image,
    addrHint: '02:0B · 步进/舵机',
    summary: '2号箱实体执行器板（00:00:02:0B）：同时集成 28BYJ-48 步进电机 (0x59)、SG90 PWM 舵机 (0x51) 与直流减速电机 (0x25)，直接被 3号箱停车/ETC/门禁/指纹锁调用。',
    rfidId: 'stepperMotor',
    sensorId: 'stm32Actuator',
    primaryCourse: 'sensor',
  },
  stm32Io: {
    id: 'stm32Io',
    boxOrigin: '2',
    boxBadge: '2号箱 · 跨箱报警',
    name: SENSOR_MODULES.stm32Io.name,
    shortName: SENSOR_MODULES.stm32Io.shortName,
    modelCode: SENSOR_MODULES.stm32Io.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.stm32Io.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: SENSOR_MODULES.stm32Io.image,
    addrHint: '02:05 · 声光/键盘',
    summary: '2号箱 I/O 交互与报警模块（00:00:02:05）：原厂 125K 门禁与指纹锁非法入侵时向该板下发 0x06 0x5B 声光报警。',
    sensorId: 'stm32Io',
    primaryCourse: 'sensor',
  },
  protoExt: {
    id: 'protoExt',
    boxOrigin: '2',
    boxBadge: '2号箱 · 显示扩展',
    name: SENSOR_MODULES.protoExt.name,
    shortName: SENSOR_MODULES.protoExt.shortName,
    modelCode: SENSOR_MODULES.protoExt.modelCode,
    slotSize: 'small',
    mcu: SENSOR_MODULES.protoExt.mcu,
    debuggerKind: 'proto',
    debuggerLabel: '纯协议模拟',
    image: null,
    addrHint: '02:06 · 数码管/OLED',
    summary: '2号箱泛太协议显示与电参板（00:00:02:06）：停车场扣费/ETC 可同步刷新该板的数码管与 OLED 屏。',
    sensorId: 'protoExt',
    primaryCourse: 'sensor',
  },

  // ===== 3号箱（RFID 自动识别） =====
  lf125k: {
    id: 'lf125k',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.lf125k.name,
    shortName: RFID_MODULES.lf125k.shortName,
    modelCode: RFID_MODULES.lf125k.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.lf125k.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.lf125k.image,
    addrHint: '03:01 · 125KHz',
    summary: RFID_MODULES.lf125k.summary,
    rfidId: 'lf125k',
    primaryCourse: 'rfid',
  },
  hf1356m: {
    id: 'hf1356m',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.hf1356m.name,
    shortName: RFID_MODULES.hf1356m.shortName,
    modelCode: RFID_MODULES.hf1356m.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.hf1356m.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.hf1356m.image,
    addrHint: '03:02 · 13.56MHz',
    summary: RFID_MODULES.hf1356m.summary,
    rfidId: 'hf1356m',
    primaryCourse: 'rfid',
  },
  uhf900m: {
    id: 'uhf900m',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.uhf900m.name,
    shortName: RFID_MODULES.uhf900m.shortName,
    modelCode: RFID_MODULES.uhf900m.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.uhf900m.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.uhf900m.image,
    addrHint: '03:03 · 900MHz',
    summary: RFID_MODULES.uhf900m.summary,
    rfidId: 'uhf900m',
    primaryCourse: 'rfid',
  },
  rf24gReader: {
    id: 'rf24gReader',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.rf24gReader.name,
    shortName: RFID_MODULES.rf24gReader.shortName,
    modelCode: RFID_MODULES.rf24gReader.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.rf24gReader.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.rf24gReader.image,
    addrHint: '03:04 · 2.4G读头',
    summary: RFID_MODULES.rf24gReader.summary,
    rfidId: 'rf24gReader',
    primaryCourse: 'rfid',
  },
  rf24gTag: {
    id: 'rf24gTag',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.rf24gTag.name,
    shortName: RFID_MODULES.rf24gTag.shortName,
    modelCode: RFID_MODULES.rf24gTag.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.rf24gTag.mcu,
    debuggerKind: 'ccdebug',
    debuggerLabel: 'CC Debugger 10P',
    image: RFID_MODULES.rf24gTag.image,
    addrHint: '无线 82:xx · BAT/DC',
    summary: RFID_MODULES.rf24gTag.summary,
    rfidId: 'rf24gTag',
    primaryCourse: 'rfid',
  },
  barcode: {
    id: 'barcode',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.barcode.name,
    shortName: RFID_MODULES.barcode.shortName,
    modelCode: RFID_MODULES.barcode.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.barcode.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.barcode.image,
    addrHint: '03:06 · 条码/QR',
    summary: RFID_MODULES.barcode.summary,
    rfidId: 'barcode',
    primaryCourse: 'rfid',
  },
  fingerprint: {
    id: 'fingerprint',
    boxOrigin: '3',
    boxBadge: '3号箱',
    name: RFID_MODULES.fingerprint.name,
    shortName: RFID_MODULES.fingerprint.shortName,
    modelCode: RFID_MODULES.fingerprint.modelCode,
    slotSize: 'small',
    mcu: RFID_MODULES.fingerprint.mcu,
    debuggerKind: 'jlink',
    debuggerLabel: 'ARM J-Link 20P',
    image: RFID_MODULES.fingerprint.image,
    addrHint: '03:05 · 光学指纹',
    summary: RFID_MODULES.fingerprint.summary,
    rfidId: 'fingerprint',
    primaryCourse: 'rfid',
  },
}

export const ALL_UNIFIED_MODULE_IDS = Object.keys(UNIFIED_MODULES) as UnifiedModuleId[]

/** 3号箱综合实验可随箱推荐的 2号箱跨箱配套模块 */
export const CROSS_BOX_FOR_RFID_COMPANIONS: UnifiedModuleId[] = [
  'stm32Actuator',
  'stm32Io',
  'stm32Switch',
  'protoExt',
  'stm32Detect',
]

export function getModulesForFilter(box: BoxFilterKey): UnifiedModuleId[] {
  if (box === 'all') return ALL_UNIFIED_MODULE_IDS
  return ALL_UNIFIED_MODULE_IDS.filter((id) => {
    const o = UNIFIED_MODULES[id].boxOrigin
    if (box === '1') return o === '1' || o === '1&2'
    if (box === '2') return o === '2' || o === '1&2'
    return o === '3'
  })
}

export function fromRfidId(id: RfidModId): UnifiedModuleId {
  return id === 'stepperMotor' ? 'stm32Actuator' : (id as UnifiedModuleId)
}

export function fromSensorId(id: SensorModId): UnifiedModuleId {
  return id as UnifiedModuleId
}

export function fromZbId(id: ZbNodeId): UnifiedModuleId {
  if (id === 'zbSensor1') return 'cc2530Sensor1'
  if (id === 'zbSensor2') return 'cc2530Sensor2'
  return id as UnifiedModuleId
}

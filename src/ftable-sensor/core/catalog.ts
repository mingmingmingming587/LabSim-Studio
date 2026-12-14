/**
 * 2号实验箱（传感器原理与应用）硬件模块目录（11 块）与三章课程实验（42 项）
 */
import { PUBLIC_BASE, type SlotSize } from '../../ftable-shared/platform.ts'

export type SensorModId =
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

export type SensorChapterId = 'cc2530' | 'stm32sensor' | 'actuator'

export type SensorToolchain = 'IAR EW8051 (CC2530)' | 'Keil MDK5 (STM32)' | '泛太通用协议纯仿真'

export interface SensorModuleSpec {
  id: SensorModId
  name: string
  shortName: string
  modelCode: string
  slotSize: SlotSize
  toolchain: SensorToolchain
  debuggerName: 'CC Debugger 10P' | 'J-Link 20P' | '总线协议挂载'
  sourceBundleKey: string | null
  mcu: string
  defaultAddr: [number, number, number, number]
  defaultBaud: number
  image: string | null
  channelsSummary: string
  description: string
  isProtocolOnly?: boolean
  defaultFirmwareCode: string
}

export interface SensorExperimentSpec {
  id: string
  chapter: SensorChapterId
  code: string
  title: string
  subtitle: string
  requiredModules: SensorModId[]
  preferredSlots: Partial<Record<SensorModId, 'SL01T' | 'SL02T' | 'SL03T' | 'SL04T' | 'SL05T' | 'SL06T' | 'SL07T' | 'SL08T'>>
  primarySensorKey: string
  isProtocolOnly?: boolean
  objective: string
  theory: string
  sourceFile?: string
  steps: { id: string; text: string }[]
}

function makeSensorFirmwareCode(opts: {
  title: string
  mcu: string
  addrH: string
  addrL: string
  baud: number
  tempWarnC?: number
  distWarnCm?: number
  weightWarnG?: number
  soundWarnMv?: number
  fanCtrlAddrL?: string
  radarAlarmAddrL?: string
}): string {
  return `// ${opts.title} - ${opts.mcu}
// 修改下方 #define 参数并点击“编译并虚拟烧录”，即刻改变实验台硬件阈值与协议帧参数

#define MODULE_RS485_ADDR_H    ${opts.addrH}   // RS485 高位段
#define MODULE_RS485_ADDR_L    ${opts.addrL}   // EEPROM 默认本机末字节
#define USART1_BAUDRATE        ${opts.baud}  // 实板统一波特率 57600
#define REPORT_INTERVAL_MS     1000   // 传感器周期主动上报间隔 (ms)
#define TEMP_WARN_THRESHOLD    ${opts.tempWarnC ?? 30}     // 温控仪/高温告警阈值 (°C)
#define RADAR_WARN_DISTANCE_CM ${opts.distWarnCm ?? 40}     // 倒车雷达声光预警距离 (cm)
#define WEIGHT_ALARM_GRAMS     ${opts.weightWarnG ?? 800}    // 电子秤超重报警阈值 (g, 见 main.c)
#define SOUND_NOISE_MV         ${opts.soundWarnMv ?? 1650}   // 声音检测噪声判定电压 (mV, 见 mic.c)
#define LINK_FAN_ADDR_L        ${opts.fanCtrlAddrL ?? '0x04'}   // 风扇模块末字节 ID (00 00 02 04)
#define LINK_ALARM_ADDR_L      ${opts.radarAlarmAddrL ?? '0x05'}   // 报警器模块末字节 ID (00 00 02 05)

void main(void) {
  SystemInit();
  Initial_UART1(USART1_BAUDRATE);
  while (1) {
    sensor_s_report(uart_buf);
  }
}
`
}

export const SENSOR_CHAPTERS: { id: SensorChapterId; label: string; desc: string }[] = [
  { id: 'cc2530', label: 'CC2530 传感器 I/II', desc: '10 项单片机传感器实验 · IAR EW8051 / CC Debugger 10P · 00:02:11 & 00:02:12' },
  { id: 'stm32sensor', label: 'STM32 环境与传感', desc: '18 项 STM32 传感器工程 · 大槽环境母板 (SL07T/SL08T) + 风扇温控/倒车雷达联动' },
  { id: 'actuator', label: '执行、IO 与协议扩展', desc: '9 项实板执行/IO 控制 + 5 项泛太通用协议纯仿真外设 (数码管/点阵/OLED/电流/电压)' },
]

export const SENSOR_MODULES: Record<SensorModId, SensorModuleSpec> = {
  cc2530Sensor1: {
    id: 'cc2530Sensor1',
    name: 'CC2530 传感器模块 I',
    shortName: 'CC2530 传感I',
    modelCode: 'SeaIOT-CC2530-S1',
    slotSize: 'small',
    toolchain: 'IAR EW8051 (CC2530)',
    debuggerName: 'CC Debugger 10P',
    sourceBundleKey: 'cc2530Sensor1',
    mcu: 'TI CC2530F256 · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x11],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-1.png`,
    channelsSummary: 'SHT10温湿度 · SW-520D振动 · MQ-135 · TSL2581光照 · HDS10雨露',
    description: '2号箱基础单片机感知板 I，Tab_Local_ID={00,00,02,11}，覆盖实验 1~5，经 10P CC Debugger 烧录。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'CC2530 传感器模块 I (01~05)',
      mcu: 'CC2530F256 / IAR EW8051',
      addrH: '0x02',
      addrL: '0x11',
      baud: 57600,
    }),
  },
  cc2530Sensor2: {
    id: 'cc2530Sensor2',
    name: 'CC2530 传感器模块 II',
    shortName: 'CC2530 传感II',
    modelCode: 'SeaIOT-CC2530-S2',
    slotSize: 'small',
    toolchain: 'IAR EW8051 (CC2530)',
    debuggerName: 'CC Debugger 10P',
    sourceBundleKey: 'cc2530Sensor2',
    mcu: 'TI CC2530F256 · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x12],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-2.png`,
    channelsSummary: 'AH49E霍尔 · GPS-14A干簧管 · 红外反射 · PIR人体 · MPU9250九轴',
    description: '2号箱基础单片机感知板 II，Tab_Local_ID={00,00,02,12}，覆盖实验 6~10，包含 MPU9250 四子帧姿态上报。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'CC2530 传感器模块 II (06~10)',
      mcu: 'CC2530F256 / IAR EW8051',
      addrH: '0x02',
      addrL: '0x12',
      baud: 57600,
    }),
  },
  stm32Env: {
    id: 'stm32Env',
    name: 'STM32 环境类传感器模块（大槽）',
    shortName: '环境类大板',
    modelCode: 'SeaIOT-STM32-ENV',
    slotSize: 'large',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Env',
    mcu: 'STM32F103CB · 20P 大槽 SL07T/SL08T',
    defaultAddr: [0x00, 0x00, 0x02, 0x01],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-env.png`,
    channelsSummary: 'SHT10温湿度 · PM2.5 · TSL2581光照 · GM5516光敏 · SI1145紫外 · HDS10结露',
    description: '仅可安装于右侧 2 个大槽 (SL07T / SL08T) 的环境综合感知板，实板包含 GP2Y1014AU0F 灰尘盒与 6 路环境采集通道。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 环境传感器综合',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x01',
      baud: 57600,
      tempWarnC: 28,
    }),
  },
  stm32Detect: {
    id: 'stm32Detect',
    name: 'STM32 探测类传感器模块',
    shortName: '探测类模块',
    modelCode: 'SeaIOT-STM32-DET',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Detect',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x02],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-detect.png`,
    channelsSummary: 'HC-SR04超声波 · PIR热释电 · 红外反射 · 红外对射',
    description: '安防与距离探测模块，RS485 地址 00 00 02 02，核心用于倒车雷达测距与周界入侵探测。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 探测类传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x02',
      baud: 57600,
      distWarnCm: 40,
    }),
  },
  stm32Magnetic: {
    id: 'stm32Magnetic',
    name: 'STM32 磁类传感器模块',
    shortName: '磁类模块',
    modelCode: 'SeaIOT-STM32-MAG',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Magnetic',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x03],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-magnetic.png`,
    channelsSummary: '线性霍尔 (0x18) · 干簧管 (0x6E) · MPU9250 九轴 (0x72)',
    description: '磁场感应与姿态航向解算模块，RS485 地址 00 00 02 03，通过欧拉角/加速度/角速度/磁力计上报 9 轴姿态。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 磁类传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x03',
      baud: 57600,
    }),
  },
  stm32Physics: {
    id: 'stm32Physics',
    name: 'STM32 物理传感器模块',
    shortName: '物理类模块',
    modelCode: 'SeaIOT-STM32-PHY',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Physics',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x0A],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-physics.png`,
    channelsSummary: 'HX712 应变片称重 (0x5C) · 震动检测 (0x28)',
    description: '搭载金属悬臂梁电阻应变片称重台 (0~1200g，超 800g 本地声光提示) 与震动开关，地址 00 00 02 0A。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 物理传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x0A',
      baud: 57600,
      weightWarnG: 800,
    }),
  },
  stm32Recognition: {
    id: 'stm32Recognition',
    name: 'STM32 识别传感器模块',
    shortName: '识别类模块',
    modelCode: 'SeaIOT-STM32-REC',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Recognition',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x09],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-recognition.png`,
    channelsSummary: 'MIC 声音 (0x1A) · TCS3200 RGB 颜色 (0x78) · SYN6288 语音播报 (0x53)',
    description: '多模态感知识别与语音交互板 (00 00 02 09)：采集 5ms 声音电压、识别 RGB 颜色并支持中文语音播报。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 识别传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x09',
      baud: 57600,
      soundWarnMv: 1650,
    }),
  },
  stm32Switch: {
    id: 'stm32Switch',
    name: 'STM32 开关控制模块',
    shortName: '开关类模块',
    modelCode: 'SeaIOT-STM32-SW',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Switch',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x04],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-switch.png`,
    channelsSummary: '风扇 0x06 0x2B · 继电器 0x06 0x03 · 电磁铁 0x06 0x4D',
    description: '开关类负载驱动板 (00 00 02 04)，板载 SUNON 直流风扇、蓝壳继电器及 DS-0420S 电磁推杆/电插锁。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 开关类传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x04',
      baud: 57600,
    }),
  },
  stm32Actuator: {
    id: 'stm32Actuator',
    name: 'STM32 执行器驱动模块',
    shortName: '执行器模块',
    modelCode: 'SeaIOT-STM32-ACT',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Actuator',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x0B],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-actuator.png`,
    channelsSummary: '28BYJ-48 步进 0x59 · 减速电机 0x25 · 20ms PWM 舵机 0x51',
    description: '运动控制专用板 (00 00 02 0B)，集成步进电机 (ULN2003)、减速直流电机正反转与 SG90 PWM 舵机。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 电磁执行器模块综合程序',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x0B',
      baud: 57600,
    }),
  },
  stm32Io: {
    id: 'stm32Io',
    name: 'STM32 I/O 交互与报警模块',
    shortName: 'I/O交互模块',
    modelCode: 'SeaIOT-STM32-IO',
    slotSize: 'small',
    toolchain: 'Keil MDK5 (STM32)',
    debuggerName: 'J-Link 20P',
    sourceBundleKey: 'stm32Io',
    mcu: 'STM32F103CB · 57600-8-n-1',
    defaultAddr: [0x00, 0x00, 0x02, 0x05],
    defaultBaud: 57600,
    image: `${PUBLIC_BASE}ftable-assets/mod-stm32-io.png`,
    channelsSummary: '声光报警 0x06 0x5B · 4×4 矩阵键盘 0x7A · TTP229L 触控8按键 0x7C',
    description: '输入输出综合交互模块 (00 00 02 05)，包含 16 键扫描矩阵、电容触控面板与声光报警驱动。',
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: 'STM32 IO 传感器系列',
      mcu: 'STM32F103CB / Keil MDK5',
      addrH: '0x02',
      addrL: '0x05',
      baud: 57600,
    }),
  },
  protoExt: {
    id: 'protoExt',
    name: '泛太通用协议扩展交互板（纯协议仿真）',
    shortName: '显示与电参板',
    modelCode: 'SeaIOT-PROTO-EXT',
    slotSize: 'small',
    toolchain: '泛太通用协议纯仿真',
    debuggerName: '总线协议挂载',
    sourceBundleKey: null,
    mcu: '协议层仿真实体 · 00 00 02 06',
    defaultAddr: [0x00, 0x00, 0x02, 0x06],
    defaultBaud: 57600,
    image: null,
    channelsSummary: '数码管 0x55 · 8×8点阵 0x29 · OLED 0x57 · 电流 0x13 · 电压 0x3B',
    description: '依据《泛太物联网通信协议(通用协议)》严格实现的显示与电参测量扩展板（对应教材目录无独立 .zip 源码包的外设项目）。',
    isProtocolOnly: true,
    defaultFirmwareCode: makeSensorFirmwareCode({
      title: '泛太协议显示与电参扩展 (无独立工程源码)',
      mcu: 'Protocol Simulation',
      addrH: '0x02',
      addrL: '0x06',
      baud: 57600,
    }),
  },
}

export const SENSOR_EXPERIMENTS: SensorExperimentSpec[] = [
  // ==================== Chapter 1: CC2530 Sensors (10 labs) ====================
  {
    id: 'cc-01', chapter: 'cc2530', code: 'CC2530-01', title: '实验1 SHT10 温湿度采集',
    subtitle: 'CC2530 传感I · 0x04 0x02 温度 & 0x04 0x1C 湿度 · CRC8 上报',
    requiredModules: ['cc2530Sensor1'], preferredSlots: { cc2530Sensor1: 'SL01T' }, primarySensorKey: 'tempHumi',
    objective: '掌握 CC2530 驱动 SHT10 二线数字温湿度传感器并通过 sensor_s_report 封装 0x04 0x02/0x1C 泛太帧上报。',
    theory: '温湿度先放大 10 倍转为整型高/低字节放入 uart_buf[5..6]，调用 UART.c 的 MakeCRC8() 加尾 FF 上报。',
    sourceFile: '01_温湿度/main.c',
    steps: [
      { id: 'cc01-install', text: '在小槽装入【CC2530 传感I】并开启 12V 电源与 57600 串口' },
      { id: 'cc01-read', text: '拖动环境温湿度滑块后点击【采集 SHT10 温湿度】，核对 0x04 0x02/0x1C 帧' },
    ],
  },
  {
    id: 'cc-02', chapter: 'cc2530', code: 'CC2530-02', title: '实验2 SW-520D 振动传感监测',
    subtitle: 'CC2530 传感I · 0x04 0x28 振动数字量',
    requiredModules: ['cc2530Sensor1'], preferredSlots: { cc2530Sensor1: 'SL01T' }, primarySensorKey: 'vibration',
    objective: '测试 SW-520D 滚珠振动开关在静止 (0x00) 与触发 (0x01) 状态下的消抖上报逻辑。',
    theory: 'main.c 通过 ZD_sta 与 ZD_send_on/off 边缘触发避免串口刷屏，仅在状态跳变时 send_data(1/0, 1)。',
    sourceFile: '02_振动/main.c',
    steps: [
      { id: 'cc02-trig', text: '切换【触发物理震动开关】并捕获 0x04 0x28 电平跳变报文' },
    ],
  },
  {
    id: 'cc-03', chapter: 'cc2530', code: 'CC2530-03', title: '实验3 MQ-135 空气质量检测',
    subtitle: 'CC2530 传感I · 0x04 0x7E 有毒气体数字量判定',
    requiredModules: ['cc2530Sensor1'], preferredSlots: { cc2530Sensor1: 'SL01T' }, primarySensorKey: 'airQuality',
    objective: '模拟有害气体浓度升高触发 MQ-135 DO 电平变化与 0x04 0x7E 状态帧上报。',
    theory: '当 MQ135_DET == 1 时代表空气不良/污染告警，发送 0x01；空气良好发送 0x00。',
    sourceFile: '03_空气质量/main.c',
    steps: [
      { id: 'cc03-trig', text: '拉高【空气污浊度 (VOC/氨气)】使 MQ135 告警并采集 0x04 0x7E 报文' },
    ],
  },
  {
    id: 'cc-04', chapter: 'cc2530', code: 'CC2530-04', title: '实验4 TSL2581 光照强度采集',
    subtitle: 'CC2530 传感I · I2C 总线 · 0x04 0x48 (lux 放大值)',
    requiredModules: ['cc2530Sensor1'], preferredSlots: { cc2530Sensor1: 'SL01T' }, primarySensorKey: 'lux',
    objective: '验证 I2C 读取 TSL2581 照度并打包至 0x04 0x48 传感值的高低字节解码关系。',
    theory: 'TSL2581 双积分通道经 calculateLux 换算照度后取大端 2 字节上传，上位机实时绘出照度波动曲线。',
    sourceFile: '04_光照/main.c',
    steps: [
      { id: 'cc04-read', text: '调整【环境光照 (Lux)】并读取 0x04 0x48 帧，确认大端高低字节正确' },
    ],
  },
  {
    id: 'cc-05', chapter: 'cc2530', code: 'CC2530-05', title: '实验5 HDS10 雨露传感监测',
    subtitle: 'CC2530 传感I · 0x04 0x2C 凝露百分比/状态',
    requiredModules: ['cc2530Sensor1'], preferredSlots: { cc2530Sensor1: 'SL01T' }, primarySensorKey: 'dew',
    objective: '模拟冷表面结露湿度变化与 HDS10 阻值衰减采集。',
    theory: 'HDS10 结露传感通过分压 ADC 获取 0~100 结露指数放入 uart_buf[5] 发送 0x04 0x2C 帧。',
    sourceFile: '05_雨露/main.c',
    steps: [
      { id: 'cc05-read', text: '调节【表面结露湿度 / 开关】并采集 0x04 0x2C 报文' },
    ],
  },
  {
    id: 'cc-06', chapter: 'cc2530', code: 'CC2530-06', title: '实验6 AH49E 线性霍尔监测',
    subtitle: 'CC2530 传感II (00:02:12) · 0x04 0x18 磁场强度采样',
    requiredModules: ['cc2530Sensor2'], preferredSlots: { cc2530Sensor2: 'SL02T' }, primarySensorKey: 'hall',
    objective: '靠近/远离磁铁改变 AH49E 霍尔输出电压，验证 CC2530 传感II 地址 00 00 02 12 上报。',
    theory: '无磁场时输出 ~1.65V 中点电平，磁铁靠近时产生霍尔电势差变化并填入 uart_buf[5..6] (0x04 0x18)。',
    sourceFile: '06_霍尔/main.c',
    steps: [
      { id: 'cc06-mag', text: '装入【CC2530 传感II】，调节【磁铁靠近强度】并采集 0x04 0x18 帧' },
    ],
  },
  {
    id: 'cc-07', chapter: 'cc2530', code: 'CC2530-07', title: '实验7 GPS-14A 干簧管开关检测',
    subtitle: 'CC2530 传感II · 0x04 0x6E 磁簧通断感知',
    requiredModules: ['cc2530Sensor2'], preferredSlots: { cc2530Sensor2: 'SL02T' }, primarySensorKey: 'reed',
    objective: '模拟磁钢触发干簧管玻璃密封簧片吸合，生成 0x04 0x6E 开关事件。',
    theory: '干簧管磁吸合后下拉信号线触发状态改变，常用于门窗防盗磁控节点。',
    sourceFile: '07_干簧管/main.c',
    steps: [
      { id: 'cc07-trig', text: '切换【磁钢靠近干簧管】状态并触发 0x04 0x6E 上报' },
    ],
  },
  {
    id: 'cc-08', chapter: 'cc2530', code: 'CC2530-08', title: '实验8 TCRT5000 红外反射探测',
    subtitle: 'CC2530 传感II · 0x04 0x22 近距离遮挡识别',
    requiredModules: ['cc2530Sensor2'], preferredSlots: { cc2530Sensor2: 'SL02T' }, primarySensorKey: 'irReflect',
    objective: '控制反射遮挡物靠近红外对管，检测 LM393 比较器输出并抓包 0x04 0x22。',
    theory: '发射管发出 940nm 红外光被前方障碍反射至光敏三极管，改变数字电平输出。',
    sourceFile: '08_红外反射/main.c',
    steps: [
      { id: 'cc08-trig', text: '切换【红外反射前方遮挡物】并核对 0x04 0x22 数据字节' },
    ],
  },
  {
    id: 'cc-09', chapter: 'cc2530', code: 'CC2530-09', title: '实验9 PIR 热释电人体监测',
    subtitle: 'CC2530 传感II · 0x04 0x2A 人体红外触发',
    requiredModules: ['cc2530Sensor2'], preferredSlots: { cc2530Sensor2: 'SL02T' }, primarySensorKey: 'pir',
    objective: '触发人体经过菲涅尔透镜探测区，检查 0x04 0x2A 红外入侵状态帧。',
    theory: 'RE200B 热释电探头配 BISS0001 运放滤波芯片输出高电平脉冲表示有人移动。',
    sourceFile: '09_人体监测/main.c',
    steps: [
      { id: 'cc09-trig', text: '点击【模拟有人移动经过 PIR】并检查 0x04 0x2A 上报' },
    ],
  },
  {
    id: 'cc-10', chapter: 'cc2530', code: 'CC2530-10', title: '实验10 MPU9250 九轴姿态感知',
    subtitle: 'CC2530 传感II · 0x04 0x72 子编号 01(欧拉角)/02(加速度)/03(角速度)/05(罗盘)',
    requiredModules: ['cc2530Sensor2'], preferredSlots: { cc2530Sensor2: 'SL02T' }, primarySensorKey: 'imu',
    objective: '调节虚拟姿态俯仰/横滚/偏航角，抓包查看 0x04 0x72 下四个子编号连续分包上传机制。',
    theory: 'MPU9250 9 字节载荷第 1 字节区分子传感器类型 (0x01 欧拉角 / 0x02 Accel / 0x03 Gyro / 0x05 Mag)，后接 3 轴 16 位整型。',
    sourceFile: '10_九轴MPU9250/main.c',
    steps: [
      { id: 'cc10-tilt', text: '拖动【九轴姿态 Pitch / Roll / Yaw】滑块并批量采样 4 组 0x04 0x72 帧' },
    ],
  },

  // ==================== Chapter 2: STM32 Sensors & Linkage (18 projects) ====================
  {
    id: 'st-01', chapter: 'stm32sensor', code: '项目 1', title: '温湿度传感器 (SHT10 · 大槽)',
    subtitle: '环境类大板 (00:02:01 · 仅装 SL07T/SL08T) · 0x04 0x02 / 0x1C',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'tempHumi',
    objective: '掌握 20P 大槽位硬件尺寸防呆与 STM32 对 SHT10 温湿度采集。',
    theory: '环境类传感器母板宽度跨越多路工业接口，只能吸附在右侧 SL07T 或 SL08T 大槽；采集 0x04 0x02 温度和 0x04 0x1C 湿度。',
    sourceFile: '温湿度/User/main.c',
    steps: [
      { id: 'st01-slot', text: '将【环境类大板】装入大槽 SL07T 或 SL08T（验证小槽物理拒插）并上电' },
      { id: 'st01-read', text: '按需下发请求或触发温湿度采集，在波形示波器中查看温度曲线' },
    ],
  },
  {
    id: 'st-02', chapter: 'stm32sensor', code: '项目 2', title: '结露传感器 (HDS10 · 大槽)',
    subtitle: '环境类大板 · 0x04 0x2C 高湿凝露告警检测',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'dew',
    objective: '监测结露阻抗随湿度的指数级上升，验证高湿凝露预警数据上传。',
    sourceFile: '综合/User/main.c',
    theory: '当环境接近露点温度（结露阈值 > 75%RH 湿敏阻值跃变）时 YUlu[0] 快速升高并上传 0x04 0x2C。',
    steps: [{ id: 'st02-read', text: '调高环境结露湿度并采集中控帧 0x04 0x2C' }],
  },
  {
    id: 'st-03', chapter: 'stm32sensor', code: '项目 3', title: '超声波测距传感器 (HC-SR04)',
    subtitle: '探测类模块 (00:02:02) · TIM 输入捕获 · 0x04 0x26 单字节厘米上报',
    requiredModules: ['stm32Detect'], preferredSlots: { stm32Detect: 'SL01T' }, primarySensorKey: 'ultrasonic',
    objective: '理解 GPIOA_7 10us Trig 高电平脉冲与回波脉宽换算 distance=(t*340m/s)/2 的实现。',
    theory: '实板 main.c 将测得的厘米距离存为单字节 U_ranging[0] (2~255 cm)，通过 0x04 0x26 上传。',
    sourceFile: '超声波测距/User/main.c',
    steps: [{ id: 'st03-dist', text: '拖动障碍距离滑块并采集 0x04 0x26 厘米测距报文' }],
  },
  {
    id: 'st-04', chapter: 'stm32sensor', code: '项目 4', title: '霍尔与干簧管磁传感实验',
    subtitle: '磁类模块 (00:02:03) · 霍尔 0x04 0x18 & 干簧管 0x04 0x6E',
    requiredModules: ['stm32Magnetic'], preferredSlots: { stm32Magnetic: 'SL02T' }, primarySensorKey: 'hall',
    objective: '在 STM32 磁类模块上同时比较线性霍尔（连续场强电压）与干簧管（双稳开关）特性。',
    theory: '霍尔芯片输出与磁通密度成正比的 ADC 值 (0x18)；干簧管输出闭合/断开开关量 (0x6E)。',
    sourceFile: '霍尔传感器/User/main.c',
    steps: [{ id: 'st04-mag', text: '变更磁场强弱并分别采集 0x04 0x18 与 0x04 0x6E 磁敏帧' }],
  },
  {
    id: 'st-05', chapter: 'stm32sensor', code: '项目 5', title: '电阻应变片称重传感器 (HX712)',
    subtitle: '物理类模块 (00:02:0A) · weight=AD*0.06 · >800g 本地蜂鸣器红灯报警 · 0x04 0x5C',
    requiredModules: ['stm32Physics'], preferredSlots: { stm32Physics: 'SL03T' }, primarySensorKey: 'weight',
    objective: '复现实板称重传感器：开机空载去皮 weigh_ref，加载砝码并在超过 800g 时触发板载红灯与蜂鸣器超限报警！',
    theory: 'HX712 24位差分 ADC 经 Weigh_filter 滤波减去 weigh_ref 后乘校准系数 0.06 得克重 g，以大端 2 字节 0x04 0x5C 发送。',
    sourceFile: '称重传感器/User/main.c',
    steps: [
      { id: 'st05-tare', text: '放置砝码（尝试调节至 850g 以上观察 >800g 超限红灯报警）并采集 0x04 0x5C' },
    ],
  },
  {
    id: 'st-06', chapter: 'stm32sensor', code: '项目 6', title: '热释电红外传感器 (PIR)',
    subtitle: '探测类模块 (00:02:02) · 0x04 0x2A 与本地 BEEP_ON 联动',
    requiredModules: ['stm32Detect'], preferredSlots: { stm32Detect: 'SL01T' }, primarySensorKey: 'pir',
    objective: '触发热释电信号，核对探测模块在本地拉响 GPIOB12 蜂鸣器并上报 0x04 0x2A 的时序。',
    theory: '热释电对 9~10um 波长人体红外辐射敏感，适合安防防盗与人走灯灭节能场景。',
    sourceFile: '热释电红外/User/main.c',
    steps: [{ id: 'st06-pir', text: '开启人体移动模拟并采集 0x04 0x2A 入侵帧' }],
  },
  {
    id: 'st-07', chapter: 'stm32sensor', code: '项目 7', title: '机械振动传感器',
    subtitle: '物理类模块 (00:02:0A) · 0x04 0x28 振动探测',
    requiredModules: ['stm32Physics'], preferredSlots: { stm32Physics: 'SL03T' }, primarySensorKey: 'vibration',
    objective: '在物理传感板上采集振动事件 (0x04 0x28)，理解与称重单元共用 00 00 02 0A 地址板卡架构。',
    theory: '高灵敏度弹簧振子接触产生毫秒级导通脉冲，经 STM32 去抖后上传 0x01。',
    sourceFile: '震动传感器/User/main.c',
    steps: [{ id: 'st07-vib', text: '触发机械振动并采样 0x04 0x28 上报帧' }],
  },
  {
    id: 'st-08', chapter: 'stm32sensor', code: '项目 8', title: '声音检测传感器 (NJM2904V + ADC)',
    subtitle: '识别类模块 (00:02:09) · mic.c 阈值 1650mV 噪音判定 · 0x04 0x1A',
    requiredModules: ['stm32Recognition'], preferredSlots: { stm32Recognition: 'SL04T' }, primarySensorKey: 'sound',
    objective: '模拟 PA4 采集声音包络 mV 值，验证 100 次采样中超 1650mV 触发 NoiseFlag=1 的实板算法。',
    theory: 'mic.c Send_Data(data, 3) 发送 2 字节声强 mV（大端）+ 1 字节 NoiseFlag (0=安静 / 1=高噪)，指令码 0x04 0x1A。',
    sourceFile: '声音检测/mic.c',
    steps: [{ id: 'st08-snd', text: '将环境噪声调大至超过 1650mV 等效声压并采样 0x04 0x1A 3B 载荷' }],
  },
  {
    id: 'st-09', chapter: 'stm32sensor', code: '项目 9', title: '环境光传感器 (TSL2581 · 大槽)',
    subtitle: '环境类大板 (00:02:01) · calculateLux() · 0x04 0x48',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'lux',
    objective: '比较高精度数字 I2C 光照计 TSL2581 与光敏电阻的量化单位差异。',
    theory: 'main.c 对照度读数截断 65535 后除 10 传输，防止两字节 uint16 溢出。',
    sourceFile: '综合/User/main.c',
    steps: [{ id: 'st09-lux', text: '调节光照流明并抓包验证 0x04 0x48 2B 大端载荷' }],
  },
  {
    id: 'st-10', chapter: 'stm32sensor', code: '项目 10', title: '颜色识别传感器 (TCS3200)',
    subtitle: '识别类模块 (00:02:09) · RGB 三色滤光片脉冲计数 · 0x04 0x78',
    requiredModules: ['stm32Recognition'], preferredSlots: { stm32Recognition: 'SL04T' }, primarySensorKey: 'color',
    objective: '切换待测物体颜色色卡（红/绿/蓝/白/自定义），查看 TCS3200 白平衡乘法换算后的 3 字节 RGB 值 (0x04 0x78)。',
    theory: 'STM32 控制 S2/S3 引脚依次选通 R/G/B 滤光通道计数脉冲并乘以白平衡系数 OUTR/G/B 归一化至 0..255。',
    sourceFile: '颜色识别/User/main.c',
    steps: [{ id: 'st10-rgb', text: '更换虚拟色卡颜色后点击【采集颜色 RGB】，核对 0x04 0x78 3字节 RGB' }],
  },
  {
    id: 'st-11', chapter: 'stm32sensor', code: '项目 11', title: '光敏电阻传感器 (GM5516 · 大槽)',
    subtitle: '环境类大板 (00:02:01) · 0x04 0x08 相对亮度等级',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'photo',
    objective: '观察环境照度下降时光敏电阻分压 ADC 变化与 0x04 0x08 帧格式（1B 载荷）。',
    theory: '光敏电阻暗阻大、亮阻小，经分压转换后以单字节强度 0~255 通过 0x04 0x08 上报。',
    sourceFile: '综合/User/main.c',
    steps: [{ id: 'st11-photo', text: '改变环境照度并触发 0x04 0x08 光敏采集帧' }],
  },
  {
    id: 'st-12', chapter: 'stm32sensor', code: '项目 12', title: 'PM2.5 粉尘传感器 (GP2Y1014 · 大槽)',
    subtitle: '环境类大板 (00:02:01) · 夏普光学散射 · 0x04 0x36 (ug/m³)',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'pm25',
    objective: '体验红外脉冲发射与 0.28ms 峰值同步采样测量空气中细颗粒物浓度 (0x04 0x36)。',
    theory: '内部 IRED 触发 320us 发光，PM2.5 浓度正比于散射光电脉冲幅值，main.c 打包 2 字节 ug/m³。',
    sourceFile: 'PM2.5/User/main.c',
    steps: [{ id: 'st12-pm25', text: '调整 PM2.5 浓度（ug/m³）滑块并采集 0x04 0x36 报文' }],
  },
  {
    id: 'st-13', chapter: 'stm32sensor', code: '项目 13', title: '红外反射传感器',
    subtitle: '探测类模块 (00:02:02) · 0x04 0x22 近距防撞/寻迹感应',
    requiredModules: ['stm32Detect'], preferredSlots: { stm32Detect: 'SL01T' }, primarySensorKey: 'irReflect',
    objective: '对比 STM32 与 CC2530 两套平台同款红外反射传感帧兼容性。',
    theory: '探测类板卡检测到反射回波时输出 I_reflection[0]=1，同时触发板载蜂鸣器报警。',
    sourceFile: '红外反射/User/main.c',
    steps: [{ id: 'st13-ir', text: '遮挡红外反射探头并采样 0x04 0x22 状态帧' }],
  },
  {
    id: 'st-14', chapter: 'stm32sensor', code: '项目 14', title: '九轴惯性导航传感器 (MPU9250)',
    subtitle: '磁类模块 (00:02:03) · Pitch/Roll/Yaw + 9DOF 0x04 0x72',
    requiredModules: ['stm32Magnetic'], preferredSlots: { stm32Magnetic: 'SL02T' }, primarySensorKey: 'imu',
    objective: '利用磁类小板采集 3 轴姿态角与磁场方位数据。',
    theory: 'MPU9250 内部集成 3 轴陀螺、3 轴加速度计与 AK8963 磁力计，STM32 DMP/滤波解算后分 4 组 0x04 0x72 上传。',
    sourceFile: '九轴MPU9250/User/main.c',
    steps: [{ id: 'st14-imu', text: '倾斜滑块改变俯仰角与航向并采集 0x04 0x72 数据帧' }],
  },
  {
    id: 'st-15', chapter: 'stm32sensor', code: '项目 15', title: '紫外线指数传感器 (SI1145 · 大槽)',
    subtitle: '环境类大板 (00:02:01) · UVindex · 0x04 0x6A',
    requiredModules: ['stm32Env'], preferredSlots: { stm32Env: 'SL07T' }, primarySensorKey: 'uv',
    objective: '测量 SI1145 紫外线强度指数 (UVI 0~12)，验证 0x04 0x6A 缩放上报格式。',
    theory: 'SI1145_readUV() 输出放大 100 倍 UV 值，main.c 除以 10 转成放大 10 倍指数填入 UV[0..1]。',
    sourceFile: '紫外线/User/main.c',
    steps: [{ id: 'st15-uv', text: '调高环境 UV 指数并采集 0x04 0x6A 响应报文' }],
  },
  {
    id: 'st-16', chapter: 'stm32sensor', code: '项目 16', title: '红外对射闯入报警传感器',
    subtitle: '探测类模块 (00:02:02) · 0x04 0x4C 光束遮断触发',
    requiredModules: ['stm32Detect'], preferredSlots: { stm32Detect: 'SL01T' }, primarySensorKey: 'irBeam',
    objective: '模拟周界光束被物体挡住时 I_radiation 跳变及 0x04 0x4C 告警帧。',
    theory: '发射端与接收端对射校准，中间光束断开则接收管截止、触发声光报警。',
    sourceFile: '红外对射/User/main.c',
    steps: [{ id: 'st16-beam', text: '触发【遮断红外对射光束】并采集中断帧 0x04 0x4C' }],
  },
  {
    id: 'st-17', chapter: 'stm32sensor', code: '项目 17', title: '综合实验·智能风扇温控仪',
    subtitle: '大槽【环境类大板】+ 小槽【开关类风扇】闭环温控：超阈值自动启动 0x06 0x2B 降温',
    requiredModules: ['stm32Env', 'stm32Switch'],
    preferredSlots: { stm32Env: 'SL07T', stm32Switch: 'SL01T' },
    primarySensorKey: 'tempHumi',
    objective: '完成教材项目 17：联动环境母板温度传感器 (0x04 0x02) 与开关控制板直流风扇 (0x06 0x2B)，实现超高温自动通风散热、低温自动停机闭环！',
    theory: '上位机/控制循环轮询环境板 0x04 0x01，若解码温度高于固件宏 TEMP_WARN_THRESHOLD（默认 28°C），下发 FE 1F ... 06 2B 01 启动风扇加速降温。',
    sourceFile: '风扇/HardWD/UARTS1.c',
    steps: [
      { id: 'st17-wire', text: '在大槽装入【环境类大板】、小槽装入【开关类模块】，开启电源和串口' },
      { id: 'st17-loop', text: '在联动台启动【智能温控巡检】并将环境温度调至 >28°C，验证风扇自动旋转降温' },
    ],
  },
  {
    id: 'st-18', chapter: 'stm32sensor', code: '项目 18', title: '综合实验·汽车倒车雷达系统',
    subtitle: '探测超声波 (0x26) + IO报警器 (0x5B) + 识别语音播报 (0x53) 三板联动防撞',
    requiredModules: ['stm32Detect', 'stm32Io', 'stm32Recognition'],
    preferredSlots: { stm32Detect: 'SL01T', stm32Io: 'SL02T', stm32Recognition: 'SL03T' },
    primarySensorKey: 'ultrasonic',
    objective: '完成教材项目 18：实时检测车尾障碍物厘米距离；低于安全阈值时自动下发 0x06 0x5B 拉响声光报警，并发送 0x06 0x53 驱动 SYN6288 播报距离预警！',
    theory: '三板挂同一 RS485 总线（地址 02:02 / 02:05 / 02:09）：超声波上报距离 d < 40cm 激活声音/蜂鸣提示，d < 20cm 进入紧急双闪声光及语音告警。',
    sourceFile: '超声波测距/User/main.c',
    steps: [
      { id: 'st18-wire', text: '装齐【探测类】【I/O交互】【识别类】三板（任意小槽 SL01T–SL06T）并上电' },
      { id: 'st18-loop', text: '启动【倒车雷达巡检】并拖近车尾距离 <40cm，观察声光报警与 SYN6288 语音提示同时触发' },
    ],
  },

  // ==================== Chapter 3: Actuators, IO & Protocol Extensions (14 labs) ====================
  {
    id: 'act-01', chapter: 'actuator', code: '控制 1', title: '直流散热风扇控制 (0x06 0x2B)',
    subtitle: '开关类模块 (00:02:04) · Cmd=01 开(0x01)/02 关(0x04) → 应答 0x06 0x2C',
    requiredModules: ['stm32Switch'], preferredSlots: { stm32Switch: 'SL01T' }, primarySensorKey: 'fan',
    objective: '掌握泛太 0x06 0x2B 控制指令与开关类 bit 位状态掩码反馈（开通 0x01 / 重复开 0x03 / 断开 0x04）。',
    theory: 'UARTS1.c 核对 Tab_Local_ID 后调用 Sensor_Execute(0x2B, Cmd)，驱动 FAN_S 引脚并返 0x0B 长度带 8B RTC 时间应答。',
    sourceFile: '开关/风扇',
    steps: [{ id: 'act01-run', text: '下发风扇【开通 (0x01)】与【断开 (0x02)】帧，验证叶片旋转与 0x06 0x2C 位掩码' }],
  },
  {
    id: 'act-02', chapter: 'actuator', code: '控制 2', title: '工业继电器控制 (0x06 0x03)',
    subtitle: '开关类模块 (00:02:04) · 弱电控强电触点吸合 · 应答 0x06 0x04',
    requiredModules: ['stm32Switch'], preferredSlots: { stm32Switch: 'SL01T' }, primarySensorKey: 'relay',
    objective: '控制 RELAY_S 引脚驱动光耦/三极管开关继电器吸合与释放。',
    theory: '下行 0x06 0x03 参数 0x01 吸合、0x02 断开；重发同一状态返回 0x03 / 0x0C 表示“状态未变更/已处于该位”。',
    sourceFile: '继电器/RELAY.c',
    steps: [{ id: 'act02-run', text: '发送继电器吸合/断开指令，观察触点状态与重复发送掩码跳变 (0x01→0x03)' }],
  },
  {
    id: 'act-03', chapter: 'actuator', code: '控制 3', title: '电磁铁 / 电插锁控制 (0x06 0x4D)',
    subtitle: '开关类模块 (00:02:04) · DS-0420S 电磁执行 · 应答 0x06 0x4E',
    requiredModules: ['stm32Switch'], preferredSlots: { stm32Switch: 'SL01T' }, primarySensorKey: 'magnet',
    objective: '通过 0x06 0x4D 控制电磁铁吸合动作（常见于智能快递柜锁、分拣机构）。',
    theory: 'DCT_S=1 时电磁铁线圈通电产生电磁吸力，回应 0x06 0x4E 确认码。',
    sourceFile: '电磁铁/ds0420s.c',
    steps: [{ id: 'act03-run', text: '激活电磁铁 0x06 0x4D 指令，观测吸合/释放指示与 0x06 0x4E 回帧' }],
  },
  {
    id: 'act-04', chapter: 'actuator', code: '控制 4', title: '28BYJ-48 步进电机控制 (0x06 0x59)',
    subtitle: '执行器模块 (00:02:0B) · Cmd=[Dir, AngleH, AngleL] · 4076 拍精度',
    requiredModules: ['stm32Actuator'], preferredSlots: { stm32Actuator: 'SL02T' }, primarySensorKey: 'stepper',
    objective: '验证 3 字节载荷 [方向(1正/2反), 角度高8位, 角度低8位] 驱动步进电机八拍精确旋转。',
    theory: '28BYJ48.c 计算 beats=(angle*4076)/360 并在 main.c 按 BeatCode_Foreward/Reverse 八拍步进输出 PA0~PA3。',
    sourceFile: '步进电机/28BYJ48.c',
    steps: [{ id: 'act04-run', text: '设定正/反转与旋转角度并执行 0x06 0x59，观察转子动画与 0x06 0x5A 应答' }],
  },
  {
    id: 'act-05', chapter: 'actuator', code: '控制 5', title: '减速直流电机调向控制 (0x06 0x25)',
    subtitle: '执行器模块 (00:02:0B) · Cmd=01正转/02反转/03停止 → 0x06 0x26',
    requiredModules: ['stm32Actuator'], preferredSlots: { stm32Actuator: 'SL02T' }, primarySensorKey: 'dcMotor',
    objective: '测试 H 桥正反转与刹车停止逻辑（与板载物理按键循环互控）。',
    theory: 'Cmd 存入 Motor_Sta 全局变量，main 循环检测状态差异改变 PA1/PA2 电平极性。',
    sourceFile: '减速电机/motor.c',
    steps: [{ id: 'act05-run', text: '依次切换减速电机【正转/反转/停止】，核对 0x06 0x26 返回帧' }],
  },
  {
    id: 'act-06', chapter: 'actuator', code: '控制 6', title: 'PWM 舵机角度控制 (0x06 0x51)',
    subtitle: '执行器模块 (00:02:0B) · 50Hz 20ms 周期 · TIM_SetCompare3 0°~180° · 0x06 0x52',
    requiredModules: ['stm32Actuator'], preferredSlots: { stm32Actuator: 'SL02T' }, primarySensorKey: 'servo',
    objective: '理解 20ms 舵机脉冲周期中 0.5ms~2.5ms 高电平占空比如何精准对应 0°~180° 转角。',
    theory: '综合源码使用 Cmd[0]*19/180+175 设定定时器比较值（50Hz 200分频计数值 175~194 反相对应 2.5ms~0.6ms 占空比），并在波形窗绘制真实 PWM 方波！',
    sourceFile: '综合/HardWD/UARTS1.c',
    steps: [{ id: 'act06-run', text: '调节目标角度 0°~180° 发送 0x06 0x51，同时查看示波器 PWM 占空比变化' }],
  },
  {
    id: 'act-07', chapter: 'actuator', code: '交互 7', title: 'SYN6288 中文语音合成播报 (0x06 0x53)',
    subtitle: '识别类模块 (00:02:09) · 变长文本 Payload 下发播报 · 应答 0x06 0x54',
    requiredModules: ['stm32Recognition'], preferredSlots: { stm32Recognition: 'SL04T' }, primarySensorKey: 'speech',
    objective: '向上位机输入中文提示语（如“请注意前方障碍物”），下发 0x06 0x53 至识别模块驱动 SYN6288 播报并启用浏览器语音合成/波形。',
    theory: 'handle.c 收到 Pro_Cmd_Code=0x06 0x53 后将 Pro_Data 拷贝至 RX_Speak_Buf 并置 SpeakMode=1，主循环调用 Speak_function 播报。',
    sourceFile: '语音合成/User/handle.c',
    steps: [{ id: 'act07-run', text: '输入文本触发【发送 0x06 0x53 语音播报】，确认收到 0x06 0x54 应答帧' }],
  },
  {
    id: 'act-08', chapter: 'actuator', code: '交互 8', title: '4×4 矩阵键盘扫描 (0x04 0x7A)',
    subtitle: 'I/O交互模块 (00:02:05) · 行列扫描消抖 · 上报键值 0x00~0x0F',
    requiredModules: ['stm32Io'], preferredSlots: { stm32Io: 'SL05T' }, primarySensorKey: 'matrixKey',
    objective: '按压模拟底座上的 4×4 物理按键阵列，核对 KEY.c key_key[4][4] (0~15) 键值帧。',
    theory: 'main.c 扫描 4×4 状态二维数组，10ms 消抖后调用 send_data(key_key[i][j], 1) 上传 0x04 0x7A。',
    sourceFile: '矩阵键盘/main.c',
    steps: [{ id: 'act08-key', text: '点击交互键盘任一按键 (0~15)，捕获对应的 0x04 0x7A 按键上报帧' }],
  },
  {
    id: 'act-09', chapter: 'actuator', code: '交互 9', title: 'TTP229L 电容触控 8 按键 (0x04 0x7C)',
    subtitle: 'I/O交互模块 (00:02:05) · 硬件 I2C 读取 0xAF · 上报 0x00~0x07',
    requiredModules: ['stm32Io'], preferredSlots: { stm32Io: 'SL05T' }, primarySensorKey: 'touchKey',
    objective: '触摸 8 个电容按键，对照 ttp229l.c key_separation(0x0001..0x0080 -> 0x07..0x00) 映射逻辑。',
    theory: 'TTP229L 通过双线串行/I2C 返回 8 位独立开关状态，单片机解析位掩码后以 0x04 0x7C 上报按键序号。',
    sourceFile: '触控8按键/ttp229l.c',
    steps: [{ id: 'act09-touch', text: '触碰模拟面板 KEY0~KEY7，核对 0x04 0x7C 返回的 0~7 键值码' }],
  },
  {
    id: 'ext-01', chapter: 'actuator', code: '协议扩展 1', title: '双位共阳数码管控制 (0x06 0x55)',
    subtitle: '泛太通用协议纯仿真 · 2字节数字编码 + 8B 时间戳 → 0x06 0x56',
    requiredModules: ['protoExt'], preferredSlots: { protoExt: 'SL06T' }, primarySensorKey: 'nixie',
    isProtocolOnly: true,
    objective: '（纯协议扩展：资料包无独立源码）依据《泛太物联网通信协议》P123 组装 0x06 0x55 帧驱动两位七段数码管显示。',
    theory: '协议结构为 FE 1F [CmdType] ... 06 55 [Len] [D1 D2] [8B RTC_BCD] CRC8 FF，应答 0x06 0x56。',
    steps: [{ id: 'ext01-run', text: '设置 00~99 两位数发送 0x06 0x55，观察虚拟 7 段数码管点亮及 0x06 0x56 回执' }],
  },
  {
    id: 'ext-02', chapter: 'actuator', code: '协议扩展 2', title: '8×8 LED 点阵图案控制 (0x06 0x29)',
    subtitle: '泛太通用协议纯仿真 · 12字节行点阵模板 → 应答 0x06 0x2A',
    requiredModules: ['protoExt'], preferredSlots: { protoExt: 'SL06T' }, primarySensorKey: 'dotMatrix',
    isProtocolOnly: true,
    objective: '（纯协议扩展）依据协议 P106 下发 00 00 [8字节像素行] 00 00 在虚拟 8×8 LED 矩阵上绘制字符/图标。',
    theory: '协议原文示例包含 12 字节动作区（前2字节控制码 00 00 + 8 行位图如 EC 48 50 60 50 48 48 EC），点击可交互点亮像素！',
    steps: [{ id: 'ext02-run', text: '选预设图标或手绘 8×8 点阵下发 0x06 0x29，核对 12B 载荷与 0x06 0x2A 回码' }],
  },
  {
    id: 'ext-03', chapter: 'actuator', code: '协议扩展 3', title: 'OLED 文本显示控制 (0x06 0x57)',
    subtitle: '泛太通用协议纯仿真 · ASCII/字符串显示 · P124 示例 FE..06 57 02 4F 4B → 0x06 0x58',
    requiredModules: ['protoExt'], preferredSlots: { protoExt: 'SL06T' }, primarySensorKey: 'oled',
    isProtocolOnly: true,
    objective: '（纯协议扩展）发送 ASCII 字符串通过 0x06 0x57 指令实时刷新虚拟 OLED 屏幕内容。',
    theory: '协议示例中下发 02 4F 4B ("OK")，设备在 OLED 显示区呈现文本并返回 0x06 0x58 成功确认。',
    steps: [{ id: 'ext03-run', text: '输入显示字符串（如 "OK" / "SeaIOT 26C"）并发送 0x06 0x57 刷新 OLED' }],
  },
  {
    id: 'ext-04', chapter: 'actuator', code: '协议扩展 4', title: '负载电流检测采集 (0x04 0x13/0x14)',
    subtitle: '泛太通用协议纯仿真 · P49 2B 大端毫安 mA + 超阈值报警 bit1',
    requiredModules: ['protoExt'], preferredSlots: { protoExt: 'SL06T' }, primarySensorKey: 'current',
    isProtocolOnly: true,
    objective: '（纯协议扩展）采集模拟回路工作电流（mA），检查超过阈值时报警字节 bit1 自动置 1 的协议规范。',
    theory: '回复帧 0x04 0x14 含 [设备电压(1B)] [报警位图(1B)] [大端2字节 mA 值]。',
    steps: [{ id: 'ext04-run', text: '拖动回路电流滑块并采集 0x04 0x14 毫安读数与报警标记位' }],
  },
  {
    id: 'ext-05', chapter: 'actuator', code: '协议扩展 5', title: '三档供电电压检测 (0x04 0x3B/0x3C)',
    subtitle: '泛太通用协议纯仿真 · P65 整数1B+小数1B(V) + 电压状态码(0x61~0x84)',
    requiredModules: ['protoExt'], preferredSlots: { protoExt: 'SL06T' }, primarySensorKey: 'voltage',
    isProtocolOnly: true,
    objective: '（纯协议扩展）观测电源欠压 (bit0=1) 与电压字节 [整数1B, 小数1B]（如 12.30V -> 0C 1E）解码规则。',
    theory: '协议 P65-66 定义传感值为 2 字节“整数1B + 小数1B”，支持单/双/三节锂电分级状态编码 (0x61~0x84)。',
    steps: [{ id: 'ext05-run', text: '调节供电电压（可调低至欠压区间）并采集中断响应 0x04 0x3C' }],
  },
]

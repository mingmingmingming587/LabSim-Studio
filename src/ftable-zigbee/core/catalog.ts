/**
 * 1号实验箱（物联网通信技术 · ZigBee / CC2530 Z-Stack）模块与实验目录
 */
import { PUBLIC_BASE, type SlotSize } from '../../ftable-shared/platform.ts'

export type ZbNodeId = 'zbCoord' | 'zbSensor1' | 'zbSensor2' | 'zbRouter2' | 'zbEnd2' | 'zbEnd3'

export type ZbRole = 'COORDINATOR' | 'ROUTER' | 'ENDDEVICE'

export type ZbChapterId = 'basic' | 'app' | 'transparent'

export interface ZbModuleSpec {
  id: ZbNodeId
  name: string
  shortName: string
  modelCode: string
  defaultRole: ZbRole
  slotSize: SlotSize
  mcu: string
  chipset: string
  rs485Addr: [number, number, number, number]
  defaultShortAddr: number
  ieeeAddr: string
  image: string
  description: string
  sensorsSummary: string
  defaultFirmwareCode: string
}

export interface ZbExperimentSpec {
  id: string
  chapter: ZbChapterId
  code: string
  title: string
  subtitle: string
  recommendedTopology: 'star' | 'tree'
  defaultPanId: number
  defaultChannel: number
  defaultBaud: 38400 | 57600
  requiredModules: ZbNodeId[]
  objective: string
  theory: string
  sourceFile: string
  sourceKey: 'zigbeeBasic' | 'zigbeeTransparent'
  steps: { id: string; text: string }[]
}

function makeZigbeeFirmwareCode(opts: {
  roleCode: 0 | 1 | 2
  panId: string
  channel: number
  baud: number
  groupId: string
  intervalMs: number
  sensorMode: number
  commentRole: string
}): string {
  return `// ${opts.commentRole} - Z-Stack 2.4.0 (IAR EW8051)
// 修改参数后点击“编译并 CC Debugger 烧录”验证 ZigBee 组网/采集行为

#define ZB_ROLE                ${opts.roleCode}      // 0=Coordinator, 1=Router, 2=EndDevice
#define ZDAPP_CONFIG_PAN_ID    ${opts.panId} // 0xFFFF=自动随机建网/加入任意PAN
#define DEFAULT_CHANLIST_CH    ${opts.channel}     // IEEE 802.15.4 信道 11 ~ 26
#define MT_UART_BAUDRATE       ${opts.baud}  // 实板默认 57600 (实验1为38400)
#define SAMPLEAPP_GROUP_ID     ${opts.groupId} // APS 组播组号
#define PERIODIC_TIMEOUT_MS    ${opts.intervalMs}   // 周期采集/拓扑上报间隔 (ms)
#define SENSOR_TYPE_CODE       0x0${opts.sensorMode}   // 0=温湿度 1=光照/燃气 2=声光执行

void SampleApp_Init(uint8 task_id) {
  afRegister(&SampleApp_epDesc);
  aps_AddGroup(SAMPLEAPP_ENDPOINT, &SampleApp_Group);
  MT_UartInit(); // HAL_UART_BR_57600
}

void main(void) {
  osal_init_system();
  osal_start_system();
}
`
}

export const ZB_CHAPTERS: { id: ZbChapterId; label: string; desc: string }[] = [
  { id: 'basic', label: 'Z-Stack 基础组网', desc: '实验1~4 · 协议栈解析 / 多点自组网 / 广播组播 / 星状与树状拓扑' },
  { id: 'app', label: 'Z-Stack 应用控制', desc: '实验5~8 · 绑定传输 / 串口收发 / 温湿度无线采集 / 声光无线控制' },
  { id: 'transparent', label: 'V2.45155 透明传输', desc: '扩展实验9 · 0xCC 参数配置 / 0xFD 传感器透传与 8B IEEE 地址' },
]

export const ZB_MODULES: Record<ZbNodeId, ZbModuleSpec> = {
  zbCoord: {
    id: 'zbCoord',
    name: 'ZigBee 无线通信协调器 (C)',
    shortName: 'ZigBee 协调器',
    modelCode: 'SeaIOT-ZB-C1',
    defaultRole: 'COORDINATOR',
    slotSize: 'small',
    mcu: 'TI CC2530F256 + 0.96" OLED',
    chipset: 'CC2530 + Z-Stack Coordinator',
    rs485Addr: [0x00, 0x00, 0x01, 0x00],
    defaultShortAddr: 0x0000,
    ieeeAddr: '00:12:4B:00:01:00:00:01',
    image: `${PUBLIC_BASE}ftable-assets/mod-zigbee-coord.png`,
    description: 'PAN 网络创建者与串口汇聚中心，固定短地址 0x0000，负责全网信道/PAN_ID 维护及上位机指令无线下发。',
    sensorsSummary: 'Coordinator · PAN 0x0000 · UART0 透传',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 0,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 1000,
      sensorMode: 0,
      commentRole: 'ZigBee 协调器 (Coordinator)',
    }),
  },
  zbSensor1: {
    id: 'zbSensor1',
    name: 'CC2530 传感器模块 I (R1)',
    shortName: 'CC2530 传感I',
    modelCode: 'SeaIOT-CC2530-S1',
    defaultRole: 'ROUTER',
    slotSize: 'small',
    mcu: 'TI CC2530F256',
    chipset: 'CC2530 + SHT10/TSL2581/MQ135',
    rs485Addr: [0x00, 0x00, 0x02, 0x11],
    defaultShortAddr: 0x142a,
    ieeeAddr: '00:12:4B:00:01:00:02:11',
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-1.png`,
    description: '兼作 ZigBee Router 路由中继节点与环境采集点，可中继子终端报文，实板自带 SHT10 温湿度与光照/雨露/MQ135 传感通道。',
    sensorsSummary: 'Router · SHT10 / TSL2581 / HDS10',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 1,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 1000,
      sensorMode: 0,
      commentRole: 'CC2530 传感模块 I (Router 路由器)',
    }),
  },
  zbSensor2: {
    id: 'zbSensor2',
    name: 'CC2530 传感器模块 II (E1)',
    shortName: 'CC2530 传感II',
    modelCode: 'SeaIOT-CC2530-S2',
    defaultRole: 'ENDDEVICE',
    slotSize: 'small',
    mcu: 'TI CC2530F256',
    chipset: 'CC2530 + PIR/Hall/Buzzer',
    rs485Addr: [0x00, 0x00, 0x02, 0x12],
    defaultShortAddr: 0x796f,
    ieeeAddr: '00:12:4B:00:01:00:02:12',
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-2.png`,
    description: '典型 ZigBee EndDevice 终端节点，支持蜂鸣器/LED 声光告警 (0x06 0x5B) 与霍尔/PIR/红外安防采集，在树状拓扑中可自动关联路由器节点。',
    sensorsSummary: 'EndDevice · HalBeepOnOff / PIR / Hall',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 2,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 1000,
      sensorMode: 2,
      commentRole: 'CC2530 传感模块 II (EndDevice 终端)',
    }),
  },
  zbRouter2: {
    id: 'zbRouter2',
    name: 'CC2530 扩展路由器节点 (R2)',
    shortName: 'CC2530 路由R2',
    modelCode: 'SeaIOT-CC2530-DEV',
    defaultRole: 'ROUTER',
    slotSize: 'small',
    mcu: 'TI CC2530F256 开发底板',
    chipset: 'CC2530 Router + Key/LED',
    rs485Addr: [0x00, 0x00, 0x02, 0x13],
    defaultShortAddr: 0x2841,
    ieeeAddr: '00:12:4B:00:01:00:02:13',
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-dev.png`,
    description: '用于多跳树状组网实验的第二个 Router 中继核心板：当 R1 断开后可接管子终端完成自愈重路由。',
    sensorsSummary: 'Router 2 · 多跳冗余中继',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 1,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 1000,
      sensorMode: 1,
      commentRole: 'CC2530 扩展路由器 R2',
    }),
  },
  zbEnd2: {
    id: 'zbEnd2',
    name: 'ZigBee 扩展终端节点 (E2)',
    shortName: '扩展终端 E2',
    modelCode: 'SeaIOT-ZB-END2',
    defaultRole: 'ENDDEVICE',
    slotSize: 'small',
    mcu: 'TI CC2530F256',
    chipset: 'CC2530 EndDevice (光照/气压)',
    rs485Addr: [0x00, 0x00, 0x02, 0x14],
    defaultShortAddr: 0x4a12,
    ieeeAddr: '00:12:4B:00:01:00:02:14',
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-1.png`,
    description: '多节点网络拓扑扩展终端，演示星状直接入网与树状经 R1 (0x142A) 多跳中继对比。',
    sensorsSummary: 'EndDevice E2 · 光照 TSL2581',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 2,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 2000,
      sensorMode: 1,
      commentRole: 'ZigBee 扩展终端 E2',
    }),
  },
  zbEnd3: {
    id: 'zbEnd3',
    name: 'ZigBee 扩展终端节点 (E3)',
    shortName: '扩展终端 E3',
    modelCode: 'SeaIOT-ZB-END3',
    defaultRole: 'ENDDEVICE',
    slotSize: 'small',
    mcu: 'TI CC2530F256',
    chipset: 'CC2530 EndDevice (温湿度/雨露)',
    rs485Addr: [0x00, 0x00, 0x02, 0x15],
    defaultShortAddr: 0x6c88,
    ieeeAddr: '00:12:4B:00:01:00:02:15',
    image: `${PUBLIC_BASE}ftable-assets/mod-cc2530-sensor-2.png`,
    description: '树状拓扑下的二级子节点，默认归属 R2 (0x2841)，完整呈现 5 节点无线传感网星状/树状自组结构。',
    sensorsSummary: 'EndDevice E3 · 组播成员',
    defaultFirmwareCode: makeZigbeeFirmwareCode({
      roleCode: 2,
      panId: '0x0015',
      channel: 11,
      baud: 57600,
      groupId: '0x0001',
      intervalMs: 2000,
      sensorMode: 0,
      commentRole: 'ZigBee 扩展终端 E3',
    }),
  },
}

export const ZB_EXPERIMENTS: ZbExperimentSpec[] = [
  {
    id: 'zb-exp1',
    chapter: 'basic',
    code: '实验 1',
    title: 'Z-Stack 协议栈工程解析',
    subtitle: 'OSAL 轮询调度、f8wConfig PAN/信道与 ZDO_STATE_CHANGE 入网初始化',
    recommendedTopology: 'star',
    defaultPanId: 0xffff,
    defaultChannel: 11,
    defaultBaud: 38400,
    requiredModules: ['zbCoord', 'zbSensor1'],
    objective: '理解 Z-Stack 2.4.0-1.4.0 OSAL 任务调度顺序，检查 f8wConfig.cfg 的信道与 PAN_ID 并观测节点状态机跳转。',
    theory: 'CC2530 上电后执行 main() → osal_init_system() → SampleApp_Init()，注册端点 20 与 Cluster 列表后进入 osal_start_system() 主循环。',
    sourceFile: 'Tools/f8wConfig.cfg',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb1-install', text: '在底座安装【ZigBee 协调器】与【CC2530 传感I】并上电' },
      { id: 'zb1-open', text: '连接串口（波特率 38400/57600）并观察建网日志' },
      { id: 'zb1-inspect', text: '在真实源码页检视 f8wConfig.cfg 中的 PAN_ID 与 DEFAULT_CHANLIST' },
    ],
  },
  {
    id: 'zb-exp2',
    chapter: 'basic',
    code: '实验 2',
    title: 'ZigBee 多点自组网实验',
    subtitle: 'PAN 0x0010 · Router/EndDevice 自动分配 16 位短地址并上报父节点',
    recommendedTopology: 'tree',
    defaultPanId: 0x0010,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '观察协调器建立 PAN 0x0010 网络后，路由器与终端自动获取 16 位短地址 (SAddr) 与父地址 (PAddr) 并上报 DEVID。',
    theory: '入网触发 ZDO_STATE_CHANGE 后调用 SampleApp_SendPointToPointMessage() 向 0x0000 协调器发送自身短地址及父节点地址，实验验证多点关联。',
    sourceFile: 'Exp2_自组网/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb2-install', text: '安装协调器、CC2530 传感I (Router) 与传感II (EndDevice)' },
      { id: 'zb2-join', text: '触发多点自组网，在监视器查看 DEVID / SAddr / PAddr 输出' },
      { id: 'zb2-mismatch', text: '（进阶）通过 CC Debugger 修改节点 PAN_ID 测试失配脱网与修复' },
    ],
  },
  {
    id: 'zb-exp3',
    chapter: 'basic',
    code: '实验 3',
    title: '信息广播与组播通信实验',
    subtitle: 'PAN 0x0015 · PERIODIC 全网广播与 FLASH_GROUP (0x0001) APS 组播',
    recommendedTopology: 'star',
    defaultPanId: 0x0015,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '掌握 ZigBee 广播 (AddrBroadcast 0xFFFF) 与 APS 组播 (AddrGroup 0x0001) 报文传输及节点退组/加组控制。',
    theory: '节点在 SampleApp_Init 中调用 aps_AddGroup(20, &SampleApp_Group) 加入组 0x0001；发送 FLASH 组播仅同组节点闪烁响应。',
    sourceFile: 'Exp3_广播组播/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb3-broadcast', text: '从上位机下发一次【全网广播】报文并观察全节点收包计数增加' },
      { id: 'zb3-group-cfg', text: '取消某节点的 0x0001 组播成员勾选，验证组隔离机制' },
      { id: 'zb3-multicast', text: '发送【0x0001 组播 FLASH】，确认仅仍在组内的节点 LED 闪烁' },
    ],
  },
  {
    id: 'zb-exp4',
    chapter: 'basic',
    code: '实验 4',
    title: '网络拓扑图（星状 / 树状自愈）',
    subtitle: 'TI Z-Sensor Monitor 15B 二进制帧 + 多跳路由树与路由器断网自愈',
    recommendedTopology: 'tree',
    defaultPanId: 0x0015,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbRouter2', 'zbSensor2', 'zbEnd2', 'zbEnd3'],
    objective: '通过 5 节点星状/树状拓扑切换，解析 15 字节 Z-Sensor Monitor 数据帧及 calcFCS 异或校验，验证路由器断连后的网络自愈重入网。',
    theory: '协调器将各节点的 16 位 SAddr、板载温度、PAddr 封装为 FE 0A 46 87 [SrcL SrcH] 02 00 04 00 [Temp] 02 [ParentL ParentH] FCS 发送至上位机绘制树形连线。',
    sourceFile: 'Exp4_拓扑/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb4-star', text: '在【星状拓扑】下刷新 15B 帧并观察所有节点直连 0x0000 协调器' },
      { id: 'zb4-tree', text: '切换至【树状多跳拓扑】，确认终端分别挂接在 R1 / R2 下形成 2 跳链路' },
      { id: 'zb4-heal', text: '点击“断开 R1”模拟中继故障并触发【网络自愈】，观察终端重连至 R2' },
    ],
  },
  {
    id: 'zb-exp5',
    chapter: 'app',
    code: '实验 5',
    title: 'Z-Stack 绑定传输实验',
    subtitle: 'PAN 0x0015 · EndDeviceBindReq 双向按键配对与单播绑定表转发',
    recommendedTopology: 'star',
    defaultPanId: 0x0015,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '完成协调器 Match_Desc / EndDeviceBindReq 绑定配对，在目标短地址未知的条件下完成定向点对点单播绑定传输。',
    theory: '发射端与接收端分别触发绑定请求，协调器检查 Cluster ID 匹配后下发绑定表项；绑定生效后 AddrNotPresent 会自动按绑定表目标短地址路由。',
    sourceFile: 'Exp6_串口收发/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb5-bind', text: '在控制台点击【发起绑定配对 (R1 ⇄ E1)】，写入协调器绑定表' },
      { id: 'zb5-send', text: '发送一条【绑定单播控制帧】，观察按绑定表精准送达单个节点' },
    ],
  },
  {
    id: 'zb-exp6',
    chapter: 'app',
    code: '实验 6',
    title: 'Z-Stack 串口收发透传实验',
    subtitle: 'PAN 0x0014 · 57600bps MT_UART 串口指令经协调器无线透明群发',
    recommendedTopology: 'star',
    defaultPanId: 0x0014,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '分析 MT_UART_DEFAULT_BAUDRATE 57600 下串口数据入队列（CMD_SERIAL_MSG）及通过 AF_DataRequest 无线收发的全过程。',
    theory: 'PC 向协调器串口发送字符串，OSAL 触发 CMD_SERIAL_MSG 后进入 SampleApp_SendPeriodicMessage 转发，终端接收后通过 UART0 回显并上传。',
    sourceFile: 'Exp6_串口收发/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb6-serial', text: '确保串口波特率设为 57600 并已打开通道' },
      { id: 'zb6-tx', text: '输入自定义 ASCII 文本点击【串口无线透传】，检查远端节点串口回显' },
    ],
  },
  {
    id: 'zb-exp7',
    chapter: 'app',
    code: '实验 7',
    title: 'ZigBee 温湿度无线采集实验',
    subtitle: 'PAN 0x0014 · SHT10 周期采集并汇总打印至协调器串口监控台',
    recommendedTopology: 'tree',
    defaultPanId: 0x0014,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '通过环境滑块改变模拟现场温湿度，触发 CC2530 节点周期采样并观察协调器 printf 解析输出与趋势曲线。',
    theory: 'SampleApp 设置每 1000ms 交替触发 SAMPLEAPP_Temp_Collect_EVT 与 Humi_Collect_EVT 事件，采集 SHT10 整型+小数后由协调器打印。',
    sourceFile: 'Exp7_温湿度/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb7-env', text: '调节实验室【环境温度/湿度】物理滑块改变传感激励' },
      { id: 'zb7-collect', text: '执行【触发温湿度无线采集】并检视协议汇总值与串口字符输出' },
    ],
  },
  {
    id: 'zb-exp8',
    chapter: 'app',
    code: '实验 8',
    title: 'ZigBee 声光无线控制实验',
    subtitle: 'PAN 0x0014 · 下发泛太 0x06 0x5B 控制帧无线驱动远端 HalBeepOnOff',
    recommendedTopology: 'tree',
    defaultPanId: 0x0014,
    defaultChannel: 11,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '结合泛太通用控制帧 (FE ... 06 5B ... CRC8 FF) 实现从上位机经 ZigBee 协调器无线控制终端声光报警器开关。',
    theory: '协调器提取 UART 收到的泛太控制帧广播给目标节点；节点在 AF_INCOMING_MSG_CMD 检查 pkt->cmd.Data[13]==0x5B，依据控制字节驱动 HalBeepOnOff。',
    sourceFile: 'Exp8_声光控制/SampleApp.c',
    sourceKey: 'zigbeeBasic',
    steps: [
      { id: 'zb8-on', text: '发送【开启无线声光报警 (0x06 0x5B 01)】，验证终端指示灯闪烁与蜂鸣器动画' },
      { id: 'zb8-off', text: '发送【关闭无线声光报警 (0x06 0x5B 02)】，验证终端恢复待机' },
    ],
  },
  {
    id: 'zb-exp9',
    chapter: 'transparent',
    code: '扩展实验 9',
    title: 'ZStack 传感器透明传输 V2.4',
    subtitle: '0xCC..0xDD 无线配置帧 + 0xFD 传感器上报帧 + 8 字节 IEEE 长地址校验',
    recommendedTopology: 'tree',
    defaultPanId: 0x0015,
    defaultChannel: 26,
    defaultBaud: 57600,
    requiredModules: ['zbCoord', 'zbSensor1', 'zbSensor2'],
    objective: '演练新增扩展源码包 ZStack传感器透明传输源程序V2.45155 中的 0xCC 参数配置、0xFD 类型码 (' + "'E'" + ' 温湿度 / ' + "'C'" + ' 光照 / ' + "'A'" + ' 雨露) 与补码+IEEE 尾帧解析。',
    theory: 'V2.4 在标准透传基础上在帧尾追加 8 字节 IEEE 扩展地址，支持上位机发 CC BB BB DD 读取信道 0x1A 与 PAN_ID，或发 CC AA BB CH PAN_H PAN_L DD 动态重配。',
    sourceFile: 'Doc/ZigBee数据格式.txt',
    sourceKey: 'zigbeeTransparent',
    steps: [
      { id: 'zb9-query', text: '发送 V2.4 查询帧【CC BB BB DD】，读取当前信道与 PAN_ID 应答' },
      { id: 'zb9-report', text: '生成【0xFD ' + "'E'" + ' 温湿度透明上报帧】，在解析区检查补码校验及 8B IEEE 地址' },
    ],
  },
]

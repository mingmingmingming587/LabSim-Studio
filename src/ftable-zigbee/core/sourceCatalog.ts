/**
 * 1号实验箱（ZigBee）真实源码目录索引与跳转锚点
 */
import type { SourceJumpRequest } from '../../ftable-shared/platform.ts'

export interface ZbTopicSourceMapping {
  topic: string
  title: string
  anchor: SourceJumpRequest
  summary: string
}

export const ZB_SOURCE_MAPPINGS: Record<string, ZbTopicSourceMapping> = {
  'zb-exp1': {
    topic: 'zb-exp1',
    title: 'f8wConfig 协议栈配置文件',
    anchor: { moduleId: 'zigbeeBasic', file: 'Tools/f8wConfig.cfg', funcName: '', label: 'f8wConfig.cfg' },
    summary: '配置信道 DEFAULT_CHANLIST=0x00000800 (信道11)、ZDAPP_CONFIG_PAN_ID 与默认网络密钥。',
  },
  'zb-exp2': {
    topic: 'zb-exp2',
    title: '多点自组网 SAddr/PAddr 上报',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp2_自组网/SampleApp.c', funcName: 'SampleApp_SendPointToPointMessage', label: 'SampleApp_SendPointToPointMessage()' },
    summary: '节点入网后收集自身 16 位短地址和父节点短地址点对点上报协调器。',
  },
  'zb-exp3': {
    topic: 'zb-exp3',
    title: '广播与 APS 组播通信',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp3_广播组播/SampleApp.c', funcName: 'SampleApp_MessageMSGCB', label: 'SampleApp_MessageMSGCB()' },
    summary: '区分 SAMPLEAPP_PERIODIC_CLUSTERID (全网广播) 与 SAMPLEAPP_FLASH_CLUSTERID (组 0x0001)。',
  },
  'zb-exp4': {
    topic: 'zb-exp4',
    title: 'Z-Sensor 15B 帧与 calcFCS 校验',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp4_拓扑/SampleApp.c', funcName: 'sendGtwReport', label: 'sendGtwReport() & calcFCS()' },
    summary: '组装 FE 0A 46 87 15B 拓扑数据包并通过 calcFCS 对 [1..13] 异或校验。',
  },
  'zb-exp5': {
    topic: 'zb-exp5',
    title: 'Z-Stack 绑定与点对点路由',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp2_自组网/SampleApp.c', funcName: 'SampleApp_HandleKeys', label: 'SampleApp_HandleKeys()' },
    summary: '通过 SW 按键发起绑定或开关组，按单播绑定地址完成无协调器中转通信。',
  },
  'zb-exp6': {
    topic: 'zb-exp6',
    title: 'MT_UART 57600 串口收发透传',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp6_串口收发/SampleApp.c', funcName: 'SampleApp_SendPeriodicMessage', label: 'SampleApp_SendPeriodicMessage()' },
    summary: '接收 MT_UART CMD_SERIAL_MSG 串口帧并调用 AF_DataRequest 无线透传。',
  },
  'zb-exp7': {
    topic: 'zb-exp7',
    title: 'ZigBee SHT10 温湿度无线采集',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp7_温湿度/SampleApp.c', funcName: 'SampleApp_SendTempData', label: 'SampleApp_SendTempData()' },
    summary: 'OSAL 定时器周期采集温湿度数据并发送给协调器通过 printf 输出。',
  },
  'zb-exp8': {
    topic: 'zb-exp8',
    title: 'ZigBee 声光无线控制 (0x06 0x5B)',
    anchor: { moduleId: 'zigbeeBasic', file: 'Exp8_声光控制/SampleApp.c', funcName: 'SampleApp_MessageMSGCB', label: 'Exp8 SampleApp_MessageMSGCB()' },
    summary: '检查泛太指令代码 pkt->cmd.Data[LO_num+13] == 0x5B，驱动 HalBeepOnOff 声光报警。',
  },
  'zb-exp9': {
    topic: 'zb-exp9',
    title: 'V2.45155 透明传输与 8B IEEE 地址',
    anchor: { moduleId: 'zigbeeTransparent', file: 'Doc/ZigBee数据格式.txt', funcName: '', label: 'ZigBee数据格式.txt' },
    summary: '0xCC 配置信道/PAN_ID 与 0xFD [Len][Parent][Orig][Type][Val][Checksum][8B IEEE] 解析规则。',
  },
}

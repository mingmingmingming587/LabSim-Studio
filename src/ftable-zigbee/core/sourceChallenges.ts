/**
 * 1号实验箱（ZigBee）6 关源码填空与排错闯关题目
 */
import type { GenericSourceChallengeSpec } from '../../ftable-shared/challenges.ts'

export const ZB_SOURCE_CHALLENGES: GenericSourceChallengeSpec[] = [
  {
    id: 'zb-ch-01',
    chapter: 'basic',
    code: 'ZB-01',
    kind: 'fill',
    difficulty: '基础',
    title: 'f8wConfig.cfg 信道掩码与 PAN_ID 匹配',
    scenario: '实验中需将协调器与节点锁定在 IEEE 802.15.4 第 11 信道 (0x0B) 且 PAN_ID 为 0x0015，补全配置宏。',
    moduleId: 'zigbeeBasic',
    file: 'Tools/f8wConfig.cfg',
    funcName: '',
    relatedExpId: 'zb-exp1',
    template: `// 11号信道对应 BIT11 (1 << 11 = 0x0800)
-DDEFAULT_CHANLIST={{chanMask}}
// 实验3~5 固定网络号 PAN_ID
-DZDAPP_CONFIG_PAN_ID={{panId}}`,
    blanks: [
      { key: 'chanMask', hint: '0x00000800', initialValue: '', accept: ['0x00000800', '0x800'], referenceAnswer: '0x00000800', widthCh: 12 },
      { key: 'panId', hint: '0x0015', initialValue: '', accept: ['0x0015', '0x15'], referenceAnswer: '0x0015', widthCh: 8 },
    ],
    explain: '2.4GHz ZigBee 共有 16 个信道 (11~26)，bit11 即 0x00000800；节点与协调器必须在同一信道且 PAN_ID 匹配（或未指定 0xFFFF）才能成功关联。',
  },
  {
    id: 'zb-ch-02',
    chapter: 'basic',
    code: 'ZB-02',
    kind: 'fill',
    difficulty: '基础',
    title: 'APS 组播组号加入与退组隔离',
    scenario: '实验 3 要求仅同属 SAMPLEAPP_FLASH_GROUP (0x0001) 的节点响应组播闪烁命令，补全 SampleApp_Init 中的注册调用。',
    moduleId: 'zigbeeBasic',
    file: 'Exp3_广播组播/SampleApp.c',
    funcName: 'SampleApp_Init',
    relatedExpId: 'zb-exp3',
    template: `SampleApp_Flash_DstAddr.addrMode = (afAddrMode_t){{addrMode}};
SampleApp_Flash_DstAddr.addr.shortAddr = SAMPLEAPP_FLASH_GROUP;
// 把组 0x0001 登记到端点 20 的 APS 组表
{{addGroupFn}}( SAMPLEAPP_ENDPOINT, &SampleApp_Group );`,
    blanks: [
      { key: 'addrMode', hint: 'afAddrGroup', initialValue: '', accept: ['afAddrGroup', 'AddrGroup'], referenceAnswer: 'afAddrGroup', widthCh: 14 },
      { key: 'addGroupFn', hint: 'aps_AddGroup', initialValue: '', accept: ['aps_AddGroup'], referenceAnswer: 'aps_AddGroup', widthCh: 14 },
    ],
    explain: 'Z-Stack 中组播采用 afAddrGroup 发送模式，并将目标短地址设为组 ID (0x0001)，接收端必须先通过 aps_AddGroup 加入同一组号。',
  },
  {
    id: 'zb-ch-03',
    chapter: 'basic',
    code: 'ZB-03',
    kind: 'bugfix',
    difficulty: '进阶',
    title: '修复实验 4 Z-Sensor Monitor calcFCS 校验位 Bug',
    scenario: '一名同学在实现 sendGtwReport() 时把 calcFCS 起始偏移写成 &pFrame[0] 且把求和写成了累加 +=，导致上位机软件无法画拓扑图，请修复。',
    moduleId: 'zigbeeBasic',
    file: 'Exp4_拓扑/SampleApp.c',
    funcName: 'calcFCS',
    relatedExpId: 'zb-exp4',
    template: `uint8 calcFCS(uint8 *pBuf, uint8 len) {
  uint8 xorResult = 0;
  for (uint8 r = 0; r < len; r++)
    xorResult = xorResult {{op}} pBuf[r];
  return xorResult;
}
// pFrame 共 15 字节：SOF=0xFE, body=[1..13]
pFrame[14] = calcFCS(&pFrame[{{startIdx}}], 13);`,
    blanks: [
      { key: 'op', hint: '^', initialValue: '+', accept: ['^'], referenceAnswer: '^', widthCh: 4 },
      { key: 'startIdx', hint: '1', initialValue: '0', accept: ['1'], referenceAnswer: '1', widthCh: 4 },
    ],
    explain: 'TI MT Z-Sensor 协议的 FCS 从帧头 SOF (0xFE) 之后的第 1 字节开始对连续 13 字节逐字节按位异或 (^)。',
  },
  {
    id: 'zb-ch-04',
    chapter: 'app',
    code: 'ZB-04',
    kind: 'fill',
    difficulty: '进阶',
    title: '实验 7 温湿度双定时器交替采样调度',
    scenario: '节点入网后先触发温度事件，温采完成后再启动湿度定时器交替发送。补全 SampleApp_ProcessEvent 关键事件宏与发送函数。',
    moduleId: 'zigbeeBasic',
    file: 'Exp7_温湿度/SampleApp.c',
    funcName: 'SampleApp_ProcessEvent',
    relatedExpId: 'zb-exp7',
    template: `if ( events & SAMPLEAPP_Temp_Collect_EVT ) {
  {{sendTempFn}}();
  osal_start_timerEx(SampleApp_TaskID, {{nextEvt}}, SAMPLEAPP_Humi_Collect_EVT_PERIOD);
  return (events ^ SAMPLEAPP_Temp_Collect_EVT);
}`,
    blanks: [
      { key: 'sendTempFn', hint: 'SampleApp_SendTempData', initialValue: '', accept: ['SampleApp_SendTempData'], referenceAnswer: 'SampleApp_SendTempData', widthCh: 24 },
      { key: 'nextEvt', hint: 'SAMPLEAPP_Humi_Collect_EVT', initialValue: '', accept: ['SAMPLEAPP_Humi_Collect_EVT'], referenceAnswer: 'SAMPLEAPP_Humi_Collect_EVT', widthCh: 28 },
    ],
    explain: 'OSAL 采用位图事件驱动：温度采集完触发 SampleApp_SendTempData() 后立即挂载下一次 Humidity 事件，保证串口不粘包。',
  },
  {
    id: 'zb-ch-05',
    chapter: 'app',
    code: 'ZB-05',
    kind: 'bugfix',
    difficulty: '进阶',
    title: '实验 8 泛太 0x06 0x5B 声光控制无线译码修复',
    scenario: '协调器透传泛太控制帧到达终端后蜂鸣器不响，检查发现指令类别判错为 0x04 且设备码偏移写错，请修复。',
    moduleId: 'zigbeeBasic',
    file: 'Exp8_声光控制/SampleApp.c',
    funcName: 'SampleApp_MessageMSGCB',
    relatedExpId: 'zb-exp8',
    template: `switch(pkt->cmd.Data[LO_num+12]) {
  case {{cmdCat}}: // 控制类指令大类
    if (pkt->cmd.Data[LO_num+13] == {{devCode}}) { // 声光报警器设备码
      HalBeepOnOff(3, HAL_BEEP_MODE_ON);
    }
    break;
}`,
    blanks: [
      { key: 'cmdCat', hint: '0x06', initialValue: '0x04', accept: ['0x06', '6'], referenceAnswer: '0x06', widthCh: 6 },
      { key: 'devCode', hint: '0x5B', initialValue: '0x59', accept: ['0x5B', '0x5b'], referenceAnswer: '0x5B', widthCh: 6 },
    ],
    explain: '泛太协议第 12 字节为大类（0x06=控制执行），第 13 字节为设备码（0x5B=声光报警器；0x59 则是步进电机）。',
  },
  {
    id: 'zb-ch-06',
    chapter: 'transparent',
    code: 'ZB-06',
    kind: 'fill',
    difficulty: '综合',
    title: 'V2.45155 透明传输配置指令与传感器类型编码',
    scenario: 'V2.4 新增协议允许通过串口指令读/改协调器信道和 PAN_ID，并按 ASCII 字符区分温湿度等采集通道。',
    moduleId: 'zigbeeTransparent',
    file: 'Doc/ZigBee数据格式.txt',
    funcName: '',
    relatedExpId: 'zb-exp9',
    template: `// 获取当前信道与 PAN_ID 命令帧 (4 字节):
// 0xCC  0xBB  {{b2}}  0xDD
// 温湿度透传上报 E→C 类型字节 ASCII (0x45):
// 0xFD  0x06  ParentAddr[2]  OrigAddr[2]  '{{typeChar}}'  Humi[2] Temp[2]  CSum  IEEE[8]`,
    blanks: [
      { key: 'b2', hint: '0xBB', initialValue: '', accept: ['0xBB', '0xbb'], referenceAnswer: '0xBB', widthCh: 6 },
      { key: 'typeChar', hint: 'E', initialValue: '', accept: ['E', "'E'"], referenceAnswer: 'E', widthCh: 4 },
    ],
    explain: 'V2.4 协议用 CC BB BB DD 查询信道/PAN_ID，用字符 ' + "'E'" + ' (0x45) 标识温湿度、' + "'C'" + ' 光照、' + "'A'" + ' 雨滴，并在末尾附 8 字节 IEEE 长地址。',
  },
]

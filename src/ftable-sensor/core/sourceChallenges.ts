/**
 * 2号实验箱（传感器与执行器）8 关真实 C 源码填空与排错闯关题目
 */
import type { GenericSourceChallengeSpec } from '../../ftable-shared/challenges.ts'

export const SENSOR_SOURCE_CHALLENGES: GenericSourceChallengeSpec[] = [
  {
    id: 'se-ch-01',
    chapter: 'cc2530',
    code: 'SE-01',
    kind: 'fill',
    difficulty: '基础',
    title: 'CC2530 温湿度 0x04 0x02 大端打包与协议封装',
    scenario: '补全 CC2530 传感器模块 I 上 SHT10 温度采集帧的数据长度、大端拆分与上报函数名。',
    moduleId: 'cc2530Sensor1',
    file: '01_温湿度/main.c',
    funcName: 'main',
    relatedExpId: 'cc-01',
    template: `uart_buf[0] = {{len}};    // 电压(1B) + 报警(1B) + 温度(2B)
uart_buf[1] = 0x04;     // 采集类指令大类
uart_buf[2] = {{cmdCode}}; // 温度响应设备码
uart_buf[5] = (unsigned char)((unsigned int)f_temp >> 8);
uart_buf[6] = (unsigned char)f_temp;
{{reportFn}}(&uart_buf[0]);`,
    blanks: [
      { key: 'len', hint: '0x04', initialValue: '', accept: ['0x04', '4'], referenceAnswer: '0x04', widthCh: 6 },
      { key: 'cmdCode', hint: '0x02', initialValue: '', accept: ['0x02', '2'], referenceAnswer: '0x02', widthCh: 6 },
      { key: 'reportFn', hint: 'sensor_s_report', initialValue: '', accept: ['sensor_s_report'], referenceAnswer: 'sensor_s_report', widthCh: 18 },
    ],
    explain: '传感器上传长度固定包含设备电压(1B)+报警种类(1B)+数据区(2B)=0x04，由 sensor_s_report() 自动补全 FE 头、CRC8 与 FF 尾。',
  },
  {
    id: 'se-ch-02',
    chapter: 'cc2530',
    code: 'SE-02',
    kind: 'bugfix',
    difficulty: '进阶',
    title: '修复 CC2530 模块 II 与模块 I 串口 RS485 地址冲突',
    scenario: '同时把模块 I 与模块 II 挂载到 RS485 总线时上位机无法区分数据，检查发现模块 II 的 Tab_Local_ID 末字节错写成 0x11，且 MakeCRC8 长度少算了 2 字节。请修复。',
    moduleId: 'cc2530Sensor2',
    file: 'common/UART.c',
    funcName: 'sensor_s_report',
    relatedExpId: 'cc-06',
    template: `char Tab_Local_ID[4] = { 0x00, 0x00, 0x02, {{idLast}} };
Sensor_Send_buf.Pro_CRC8 = MakeCRC8(&Sensor_Send_buf.Pro_Com_Type, (Sensor_Send_buf.Pro_Length + {{crcOffset}}));`,
    blanks: [
      { key: 'idLast', hint: '0x12', initialValue: '0x11', accept: ['0x12', '18'], referenceAnswer: '0x12', widthCh: 6 },
      { key: 'crcOffset', hint: '14', initialValue: '12', accept: ['14', '0x0E'], referenceAnswer: '14', widthCh: 4 },
    ],
    explain: '模块 I 地址为 00 00 02 11，模块 II 地址为 00 00 02 12；CRC8 校验区间包含从 Pro_Com_Type 到载荷末尾共 Pro_Length + 14 字节。',
  },
  {
    id: 'se-ch-03',
    chapter: 'stm32sensor',
    code: 'SE-03',
    kind: 'fill',
    difficulty: '基础',
    title: 'STM32 超声波测距 0x04 0x26 与单字节输出',
    scenario: '在 STM32 探测模块上完成 HC-SR04 超声波测距并发送至上位机，补全指令大类、超声波设备码和发送函数。',
    moduleId: 'stm32Detect',
    file: '超声波测距/User/main.c',
    funcName: 'main',
    relatedExpId: 'st-03',
    template: `uart_buf[0] = 0x03;
uart_buf[1] = {{cmdCat}}; // 采集类
uart_buf[2] = {{cmdCode}}; // 超声波传感设备码
memcpy(&uart_buf[5], &U_ranging[0], 1);
{{sendFn}}(&uart_buf[0]);`,
    blanks: [
      { key: 'cmdCat', hint: '0x04', initialValue: '', accept: ['0x04', '4'], referenceAnswer: '0x04', widthCh: 6 },
      { key: 'cmdCode', hint: '0x26', initialValue: '', accept: ['0x26'], referenceAnswer: '0x26', widthCh: 6 },
      { key: 'sendFn', hint: 'sensor_s_report', initialValue: '', accept: ['sensor_s_report'], referenceAnswer: 'sensor_s_report', widthCh: 18 },
    ],
    explain: '超声波回复代码为 0x04 0x26，其中 uart_buf[5] 存放 1 字节厘米距离。',
  },
  {
    id: 'se-ch-04',
    chapter: 'stm32sensor',
    code: 'SE-04',
    kind: 'bugfix',
    difficulty: '进阶',
    title: '修复 HX712 电子秤超 800g 超限报警判定 Bug',
    scenario: '重物放到 900g 时蜂鸣器不报警且上传重量字节高低位颠倒，请修复比较阈值方向与高低字节整除。',
    moduleId: 'stm32Physics',
    file: '称重传感器/User/main.c',
    funcName: 'main',
    relatedExpId: 'st-05',
    template: `if (weight {{cmp}} 800) { Red_Led = 1; Beep = 1; } else { Red_Led = 0; Beep = 0; }
data[0] = weight {{hiOp}} 256;
data[1] = weight % 256;`,
    blanks: [
      { key: 'cmp', hint: '>', initialValue: '<', accept: ['>', '>='], referenceAnswer: '>', widthCh: 4 },
      { key: 'hiOp', hint: '/', initialValue: '%', accept: ['/'], referenceAnswer: '/', widthCh: 4 },
    ],
    explain: '超过 800g 时触发声光报警 (weight > 800)；大端高字节由 weight / 256（或 >> 8）取得。',
  },
  {
    id: 'se-ch-05',
    chapter: 'stm32sensor',
    code: 'SE-05',
    kind: 'fill',
    difficulty: '进阶',
    title: '声音检测 mic.c 1650mV 噪音阈值统计',
    scenario: '补全 Mic_Handle_function() 中的参考电压换算分子 (3.3V=3300mV) 及噪音计数超过 10 次触发标志。',
    moduleId: 'stm32Recognition',
    file: '声音检测/mic.c',
    funcName: 'Mic_Handle_function',
    relatedExpId: 'st-08',
    template: `adc_vf = ({{vrefMv}} * adc_vf) / 4096;
if (mic_value > 1650) noisecount++;
if (read_count > 100) {
  if (noisecount > 10) NoiseFlag = {{flagOn}};
  send_data(data, 3);
}`,
    blanks: [
      { key: 'vrefMv', hint: '3300', initialValue: '', accept: ['3300'], referenceAnswer: '3300', widthCh: 6 },
      { key: 'flagOn', hint: '1', initialValue: '', accept: ['1', '0x01'], referenceAnswer: '1', widthCh: 4 },
    ],
    explain: 'STM32 12 位 ADC 满量程 4096 对应 3300mV；5ms 周期连续采集 100 次，若超过 10 次高于 1650mV 则判定噪声告警 NoiseFlag=1。',
  },
  {
    id: 'se-ch-06',
    chapter: 'actuator',
    code: 'SE-06',
    kind: 'fill',
    difficulty: '基础',
    title: '继电器/风扇开关控制位掩码返码分析',
    scenario: '开关类执行板重复收到“开启 (Cmd=01)”时，不仅打开引脚电平，还利用位或运算符构造返回状态掩码，请补全。',
    moduleId: 'stm32Switch',
    file: '继电器/RELAY.c',
    funcName: 'Sensor_Execute',
    relatedExpId: 'act-02',
    template: `if (Sensor_Type == {{devCode}}) {
  if (Cmd == 01) {
    if ((Ival_RELAY == 0x01) || (Ival_RELAY == 0x02)) Ival_RELAY = 0x03;
    else { RELAY_S = 1; Ival_RELAY = {{firstOpen}}; }
  }
}`,
    blanks: [
      { key: 'devCode', hint: '0x03', initialValue: '', accept: ['0x03', '0X03', '3'], referenceAnswer: '0x03', widthCh: 6 },
      { key: 'firstOpen', hint: '0x01', initialValue: '', accept: ['0x01', '1'], referenceAnswer: '0x01', widthCh: 6 },
    ],
    explain: '继电器控制码为 0x03（应答 0x04）；首次打开返 0x01，若处于开通态再次下发 0x01 则返 0x03 提示“当前已开启”。',
  },
  {
    id: 'se-ch-07',
    chapter: 'actuator',
    code: 'SE-07',
    kind: 'bugfix',
    difficulty: '综合',
    title: '修复 28BYJ-48 步进电机角度与节拍换算错误',
    scenario: '下发 0x06 0x59 指令让步进电机转 180° 时实际只转了半圈不到，检查发现每转总节拍数被误写成 2048 且指令判别漏写高位拼接。请修复。',
    moduleId: 'stm32Actuator',
    file: '步进电机/28BYJ48.c',
    funcName: 'Sensor_Execute',
    relatedExpId: 'act-04',
    template: `if (Sensor_Type == 0x59) {
  Choose_turn = Cmd[0];
  data = (Cmd[1] << {{shiftBits}}) | Cmd[2];
  beats = (data * {{totalBeats}}) / 360;
}`,
    blanks: [
      { key: 'shiftBits', hint: '8', initialValue: '4', accept: ['8'], referenceAnswer: '8', widthCh: 4 },
      { key: 'totalBeats', hint: '4076', initialValue: '2048', accept: ['4076'], referenceAnswer: '4076', widthCh: 6 },
    ],
    explain: '大端 16 位角度由 (Cmd[1] << 8) | Cmd[2] 合成；实板 28BYJ48.c 采用 1~2 相八拍总计数 4076 转/圈。',
  },
  {
    id: 'se-ch-08',
    chapter: 'actuator',
    code: 'SE-08',
    kind: 'fill',
    difficulty: '进阶',
    title: 'TTP229L 电容触控 8 按键 IIC 读与位映射',
    scenario: '补充 ttp229l.c 中从芯片读取按键位的应答代码 0x04 0x7C 与最高位 0x0080 对应键编号 0。',
    moduleId: 'stm32Io',
    file: '触控8按键/ttp229l.c',
    funcName: 'key_separation',
    relatedExpId: 'act-09',
    template: `switch (key_value) {
  case 0x0001: send_data(0x7, 1); break;
  case {{mask7}}: send_data({{keyIdx}}, 1); break;
}`,
    blanks: [
      { key: 'mask7', hint: '0x0080', initialValue: '', accept: ['0x0080', '0x80'], referenceAnswer: '0x0080', widthCh: 8 },
      { key: 'keyIdx', hint: '0x0', initialValue: '', accept: ['0x0', '0x00', '0'], referenceAnswer: '0x0', widthCh: 5 },
    ],
    explain: 'TTP229L 位掩码从 LSB 0x0001 (KEY7) 反序映射到 MSB 0x0080 (KEY0)，确保 PCB 正面从左到右对应键 0~7。',
  },
]

/**
 * 8 关真实固件源码填空 / 排错实训挑战（覆盖泛太 CRC8 公共基础 + 六大自动识别系列核心考点）
 */

import type { ChapterId, ModuleId } from './catalog.ts'

export interface ChallengeBlank {
  key: string
  label: string
  placeholder: string
  /** 排错题预填含 Bug 的初始代码；填空题留空 */
  initialValue: string
  referenceAnswer: string
  hint: string
  /** 允许等价写法（自动忽略多余空白与大小写差异） */
  validate: (raw: string) => boolean
}

export interface SourceChallengeSpec {
  id: string
  code: string
  title: string
  kind: 'fill' | 'bugfix'
  difficulty: '基础' | '进阶' | '核心'
  chapter: ChapterId
  moduleId: ModuleId
  relatedExpId: string
  file: string
  funcName: string
  scenario: string
  /** 含 {{blankKey}} 占位符的真实 C 源码节选 */
  template: string
  blanks: ChallengeBlank[]
  explanation: string
}

function norm(raw: string): string {
  return raw.replace(/\s+/g, '').toLowerCase()
}

function matchHexByte(raw: string, byteVal: number): boolean {
  const s = norm(raw)
  const hex = byteVal.toString(16).toLowerCase()
  const hexPad = hex.padStart(2, '0')
  return s === `0x${hex}` || s === `0x${hexPad}` || s === String(byteVal)
}

export const SOURCE_CHALLENGES: SourceChallengeSpec[] = [
  {
    id: 'q1-crc8-range',
    code: 'Q1',
    title: '泛太帧 Dallas/Maxim CRC8 校验区间',
    kind: 'fill',
    difficulty: '基础',
    chapter: 'lf125k',
    moduleId: 'lf125k',
    relatedExpId: 'lf-1',
    file: 'CODE/src/protocal.c',
    funcName: 'Usart1ACK',
    scenario:
      '泛太协议帧格式为 FE(帧头) + 14字节头部(通信类型~参数长度) + N字节载荷 + CRC8 + FF(帧尾)。请补全 Usart1ACK() 中计算 CRC8 的起始下标与校验字节数。',
    template: `void Usart1ACK(u8 paLen, u8 *pPaData) {
    g_uart1.txData[0]  = 0xfe;       // 帧头（不参与 CRC8）
    g_uart1.txData[1]  = 0x1f;       // 通信类型 RS485
    /* ... 填充指令类型、随机数、本地ID、目标ID、指令码 ... */
    g_uart1.txData[14] = paLen;      // 参数长度
    memcpy(&g_uart1.txData[15], pPaData, paLen);
    g_uart1.txData[15 + paLen] = MakeCRC8(&g_uart1.txData[{{startIdx}}], {{crcLen}});
    g_uart1.txData[16 + paLen] = 0xff; // 帧尾
}`,
    blanks: [
      {
        key: 'startIdx',
        label: '起始下标',
        placeholder: '填数字下标',
        initialValue: '',
        referenceAnswer: '1',
        hint: '帧头 0xFE 在下标 0，CRC8 从下标 1（通信类型 Byte1）开始算。',
        validate: (v) => norm(v) === '1',
      },
      {
        key: 'crcLen',
        label: '校验长度表达式',
        placeholder: '如 14 + paLen',
        initialValue: '',
        referenceAnswer: '14 + paLen',
        hint: '下标 1..14 共 14 字节，加上 paLen 字节参数内容。',
        validate: (v) => {
          const s = norm(v)
          return s === '14+palen' || s === 'palen+14' || s === '0x0e+palen' || s === 'palen+0x0e'
        },
      },
    ],
    explanation:
      '泛太通用协议规定帧头 0xFE 与帧尾 0xFF 不参与校验，CRC8 覆盖字节 1 ~ (14 + paLen)，总长度固定为 14 + paLen。',
  },
  {
    id: 'q2-t5557-pwd-bit',
    code: 'Q2',
    title: '125K T5557 加密初始化 Block 0 配置字',
    kind: 'fill',
    difficulty: '基础',
    chapter: 'lf125k',
    moduleId: 'lf125k',
    relatedExpId: 'lf-3',
    file: 'CODE/src/protocal.c',
    funcName: 'InitT5557WithPWD',
    scenario:
      'T5557 非加密模式配置字为 00 28 01 17，开启密码保护需将 Block 0 最低字节的 bit3 (PWD 位，掩码 0x08) 置 1，并先将 4 字节密钥写入密码块。请补全两处空缺。',
    template: `static void InitT5557WithPWD(void) {
    u8 Block0DataArray[4] = {0x00, 0x28, 0x01, {{b0Last}}};
    /* 1. 先把 4 字节密码写入 T5557 密码专用块 */
    Standard_Write_T5577(0x02, 0, PWD, {{pwdBlock}});
    delay_ms(50);
    /* 2. 再写 Block 0 置位 PWD 标志启用密码保护 */
    Standard_Write_T5577(0x02, 0, Block0DataArray, 0);
}`,
    blanks: [
      {
        key: 'b0Last',
        label: 'Block0 末字节',
        placeholder: '如 0x??',
        initialValue: '',
        referenceAnswer: '0x1F',
        hint: '0x17 | 0x08 = 0x1F（将 PWD 位置 1）。',
        validate: (v) => matchHexByte(v, 0x1f),
      },
      {
        key: 'pwdBlock',
        label: '密钥所在块号',
        placeholder: '0~7',
        initialValue: '',
        referenceAnswer: '7',
        hint: 'T5557 Page 0 共 8 块 (0~7)，Block 0 为配置字，Block 7 为密钥块。',
        validate: (v) => norm(v) === '7' || norm(v) === '0x07',
      },
    ],
    explanation:
      '必须先写 Block 7 密钥、再写 Block 0=00 28 01 1F 置位 PWD，否则卡片一旦开启密码态就会以旧垃圾值锁死！',
  },
  {
    id: 'q3-hf-proto-and-block',
    code: 'Q3',
    title: '13.56M 协议切换 0x99 与 M1 绝对块号换算',
    kind: 'bugfix',
    difficulty: '核心',
    chapter: 'hf1356m',
    moduleId: 'hf1356m',
    relatedExpId: 'hf-3',
    file: 'CODE/src/protocal.c',
    funcName: 'Authentication',
    scenario:
      '下方两段代码埋入了最容易写反的 2 个实板 Bug：① 0x0C 0x99 参数 0x01/0x02 协议写反；② 0x0C 0xC3 收到 [扇区号 rxData[15], 相对块号 rxData[16]]，需换算为 0~63 绝对块地址。请修复！',
    template: `/* 片段 A: ConfigISOType() - 0x0C 0x99 */
if (g_uart1.rxData[15] == 0x01)
    PCD_cfg_iso_type({{iso01}});   // 0x01 应配置 ISO15693 ('1')
else if (g_uart1.rxData[15] == 0x02)
    PCD_cfg_iso_type({{iso02}});   // 0x02 应配置 ISO14443A ('A')

/* 片段 B: Authentication() - 0x0C 0xC3 */
u8 blockAddress = {{calcBlock}};   // 每扇区 4 块，由扇区号与相对块号算绝对块号`,
    blanks: [
      {
        key: 'iso01',
        label: '0x01 对应参数',
        placeholder: "如 '1'",
        initialValue: "'A'",
        referenceAnswer: "'1'",
        hint: "查看 rc632.c PCD_cfg_iso_type()：传入 '1' 调用 mode_15693()。",
        validate: (v) => norm(v) === "'1'" || norm(v) === '"1"',
      },
      {
        key: 'iso02',
        label: '0x02 对应参数',
        placeholder: "如 'A'",
        initialValue: "'1'",
        referenceAnswer: "'A'",
        hint: "传入 'A' 调用 mode_14443A()。",
        validate: (v) => norm(v) === "'a'" || norm(v) === '"a"',
      },
      {
        key: 'calcBlock',
        label: '绝对块号公式',
        placeholder: 'g_uart1.rxData[15] * ...',
        initialValue: 'g_uart1.rxData[16]',
        referenceAnswer: 'g_uart1.rxData[15] * 4 + g_uart1.rxData[16]',
        hint: 'M1 S50 共 16 扇区、每扇区 4 块，绝对块 = 扇区号 * 4 + 块号。',
        validate: (v) => {
          const s = norm(v).replace(/g_uart1\./g, '')
          return (
            s === 'rxdata[15]*4+rxdata[16]' ||
            s === '4*rxdata[15]+rxdata[16]' ||
            s === '(rxdata[15]*4)+rxdata[16]' ||
            s === '(rxdata[15]<<2)+rxdata[16]' ||
            s === 'rxdata[16]+rxdata[15]*4'
          )
        },
      },
    ],
    explanation:
      '这是实板抓包最常见的两个坑：0x0C 0x99 的 0x01 是 ISO15693、0x02 是 ISO14443A；0x0C 0xC3 前两字节是扇区号与相对块号而非绝对块号。',
  },
  {
    id: 'q4-m1-value-block',
    code: 'Q4',
    title: 'M1 电子钱包块 0x3C 补码值块格式',
    kind: 'fill',
    difficulty: '进阶',
    chapter: 'hf1356m',
    moduleId: 'hf1356m',
    relatedExpId: 'hf-7',
    file: 'CODE/src/protocal.c',
    funcName: 'M1Initval',
    scenario:
      'Mifare S50 硬件加减值指令要求目标块（实板固定块 60 = 0x3C）满足严格 16 字节值块冗余格式：[4B 小端值] + [4B 按位取反值] + [4B 小端值] + [块号, ~块号, 块号, ~块号]。请补全取反字节与地址校验字节。',
    template: `/* 将上位机 4B 大端金额 rxData[15..18] 转为 M1 小端值块写入块 0x3C */
dataArray[0] = g_uart1.rxData[18];  // 最低字节 LSB
dataArray[1] = g_uart1.rxData[17];
dataArray[2] = g_uart1.rxData[16];
dataArray[3] = g_uart1.rxData[15];  // 最高字节 MSB
dataArray[4] = {{inv0}};            // 字节 0 的按位取反
/* ... dataArray[5..7] 同理取反，dataArray[8..11] 再次备份原值 ... */
dataArray[12] = {{valAddr}};        // 备份块地址 (十进制 60)
dataArray[13] = ~0x3c;`,
    blanks: [
      {
        key: 'inv0',
        label: '字节 0 按位取反',
        placeholder: '如 ~g_uart1.rxData[18]',
        initialValue: '',
        referenceAnswer: '~g_uart1.rxData[18]',
        hint: 'C 语言按位取反运算符为 ~，对 dataArray[0]（即 g_uart1.rxData[18]）取反。',
        validate: (v) => {
          const s = norm(v).replace(/g_uart1\./g, '')
          return s === '~rxdata[18]' || s === '~dataarray[0]' || s === 'rxdata[18]^0xff' || s === 'dataarray[0]^0xff'
        },
      },
      {
        key: 'valAddr',
        label: '钱包块地址',
        placeholder: '0x??',
        initialValue: '',
        referenceAnswer: '0x3c',
        hint: '扇区 15 块 0，十进制 60 对应十六进制 0x3C。',
        validate: (v) => matchHexByte(v, 0x3c),
      },
    ],
    explanation:
      'M1 卡片硬件在执行 Increment/Decrement 前会校验值块的三份冗余与块号正反码，格式不对将直接拒绝加减值操作。',
  },
  {
    id: 'q5-uhf-stop-and-lock',
    code: 'Q5',
    title: '900M 轮询停止码与锁区合法范围排错',
    kind: 'bugfix',
    difficulty: '核心',
    chapter: 'uhf900m',
    moduleId: 'uhf900m',
    relatedExpId: 'uhf-4',
    file: 'CODE/src/protocal.c',
    funcName: 'ReadCircleAndStop',
    scenario:
      '下方 900M 固件存在两处协议 Bug：① 停止自动循环寻卡 0x0C 0x03 错判为 0x00（实板应为 0x02）；② LockCard() 锁区号有效范围应为 1~5（1灭活/2存取/3EPC/4TID/5USER）。请修复！',
    template: `/* 片段 A: ReadCircleAndStop() - 0x0C 0x03 */
else if (g_uart1.rxData[15] == {{stopCode}}) { // 停止循环识别
    g_uart3.txData[2] = 0x12; // 向 RLM 发送停止盘点指令
}

/* 片段 B: LockCard() - 0x0C 0x35 区域号非法判断 */
if (g_uart1.rxData[15] == 0 || g_uart1.rxData[15] > {{maxArea}}) {
    err = 1;
    goto out;
}`,
    blanks: [
      {
        key: 'stopCode',
        label: '停止轮询参数码',
        placeholder: '0x??',
        initialValue: '0x00',
        referenceAnswer: '0x02',
        hint: '0x01 启动循环轮询，0x02 停止循环轮询。',
        validate: (v) => matchHexByte(v, 2),
      },
      {
        key: 'maxArea',
        label: '最大有效区域码',
        placeholder: '数字',
        initialValue: '3',
        referenceAnswer: '5',
        hint: 'CalLockData 支持 01 灭活、02 存取、03 EPC、04 TID、05 USER 共 5 个区域。',
        validate: (v) => matchHexByte(v, 5),
      },
    ],
    explanation:
      '实板 900M 固件中 0x0C 0x03 用 0x01/0x02 区分启停，锁区 0x35/0x37 采用 1~5 编号而非 0~3 的 Gen2 Bank 号，两者不可混淆。',
  },
  {
    id: 'q6-rf24g-bounds',
    code: 'Q6',
    title: '2.4G nRF24LE1 信道上限与 1 基速率/功率校验',
    kind: 'fill',
    difficulty: '进阶',
    chapter: 'rf24g',
    moduleId: 'rf24gReader',
    relatedExpId: 'rf24g-1',
    file: 'nRF24LE1/reader.c',
    funcName: 'SetReaderParameter',
    scenario:
      'nRF24LE1 实板固件 SetReaderParameter() 对无线信道、空中速率和发射功率均做了严格边界校验（超界直接回 0xFF）。请补全三处上限值。',
    template: `void SetReaderParameter(void) {
    if (s_uart.rxData[19] > {{maxCh}})                  // 无线信道上限
        { err = 1; goto out; }
    if (s_uart.rxData[20] == 0 || s_uart.rxData[20] > {{maxRate}}) // 1:250K 2:1M 3:2M
        { err = 1; goto out; }
    if (s_uart.rxData[21] == 0 || s_uart.rxData[21] > {{maxPwr}})  // 1:0dBm .. 4:-18dBm
        { err = 1; goto out; }
}`,
    blanks: [
      {
        key: 'maxCh',
        label: '最大信道号',
        placeholder: '十进制',
        initialValue: '',
        referenceAnswer: '60',
        hint: '虽然芯片硬件支持到 125，但泛太实板固件限制信道 <= 60。',
        validate: (v) => matchHexByte(v, 60),
      },
      {
        key: 'maxRate',
        label: '最大速率档',
        placeholder: '数字',
        initialValue: '',
        referenceAnswer: '3',
        hint: '速率档位为 1 (250Kbps)、2 (1Mbps)、3 (2Mbps)。',
        validate: (v) => matchHexByte(v, 3),
      },
      {
        key: 'maxPwr',
        label: '最大功率档',
        placeholder: '数字',
        initialValue: '',
        referenceAnswer: '4',
        hint: '功率档位为 1 (0dBm)、2 (-6dBm)、3 (-12dBm)、4 (-18dBm)。',
        validate: (v) => matchHexByte(v, 4),
      },
    ],
    explanation:
      '阅读器与标签的信道、空口速率必须完全一致才能通信，且速率和功率在泛太协议中均从 1 开始编号，传 0 会直接返回 0xFF。',
  },
  {
    id: 'q7-barcode-ftpay',
    code: 'Q7',
    title: '智能条码 ftpay-0100 扫码金额解析与大端装包',
    kind: 'fill',
    difficulty: '核心',
    chapter: 'barcode',
    moduleId: 'barcode',
    relatedExpId: 'bc-4',
    file: 'CODE/src/protocal.c',
    funcName: 'DealWithUart2RX',
    scenario:
      '扫码付款码 "ftpay-0100"（下标 0..5 为 "ftpay-"，下标 6..9 为 4 位 ASCII 数字 "0100"）进入串口 2 后，固件将其转成十进制整数 100 (0x0064) 并按大端放入 0x0C 0x7D 上传帧。请补全 ASCII 转数值与高字节拆包。',
    template: `if (!memcmp(g_uart2.rxData, &ft_pay_string, sizeof(ft_pay_string) - 1)) {
    moneyReduce = (g_uart2.rxData[6] - {{asciiZero}}) * 1000
                + (g_uart2.rxData[7] - 0x30) * 100
                + (g_uart2.rxData[8] - 0x30) * 10
                + (g_uart2.rxData[9] - 0x30);
    dataArray[0] = {{highByte}};  // 金额高字节 (0x00)
    dataArray[1] = moneyReduce;   // 金额低字节 (0x64)
    Usart1UpLoad(cmd, 0x00, 2, dataArray);
}`,
    blanks: [
      {
        key: 'asciiZero',
        label: 'ASCII 偏移量',
        placeholder: "0x30 或 '0'",
        initialValue: '',
        referenceAnswer: '0x30',
        hint: "数字字符 '0' 的 ASCII 码为 0x30（十进制 48）。",
        validate: (v) => {
          const s = norm(v)
          return s === '0x30' || s === "'0'" || s === '48'
        },
      },
      {
        key: 'highByte',
        label: '16位高字节表达式',
        placeholder: '如 moneyReduce >> 8',
        initialValue: '',
        referenceAnswer: 'moneyReduce >> 8',
        hint: '将 16 位无符号整数右移 8 位即可取得高字节。',
        validate: (v) => {
          const s = norm(v)
          return s === 'moneyreduce>>8' || s === '(moneyreduce>>8)' || s === '(moneyreduce>>8)&0xff' || s === 'moneyreduce/256'
        },
      },
    ],
    explanation:
      'ftpay-0100 的 4 位数字直接对应 100 分（¥1.00 = 0x00 0x64），结合 rand=0x00 正好生成实板报文 FE 1F 0A 00 00 00 03 06 00 00 00 00 0C 7D 02 00 64 51 FF。',
  },
  {
    id: 'q8-fingerprint-search-reply',
    code: 'Q8',
    title: '智能指纹 SearchFP() 应答状态归一与页号回传',
    kind: 'fill',
    difficulty: '基础',
    chapter: 'fingerprint',
    moduleId: 'fingerprint',
    relatedExpId: 'fp-2',
    file: 'CODE/src/protocal.c',
    funcName: 'SearchFP',
    scenario:
      'AS608 指纹模组未命中时返回原始错误码 0x09，但泛太 STM32 固件将所有非 0 错误统一转译为 0xFF；成功时返回 3 字节 [0x01, PageHi, PageLo]。请补全失败应答数组与成功标志。',
    template: `out:
if (err) {
    dataArray[0] = {{errStatus}}; // 统一失败状态码
    dataArray[1] = 0x00;
    dataArray[2] = 0x00;
    dataLen = 3;
} else {
    dataArray[0] = {{okStatus}};  // 成功标志
    dataArray[1] = g_uart2.rxData[10]; // 命中页号高字节
    dataArray[2] = g_uart2.rxData[11]; // 命中页号低字节
    dataLen = 3;
}
Usart1ACK(dataLen, dataArray);`,
    blanks: [
      {
        key: 'errStatus',
        label: '失败状态字节',
        placeholder: '0x??',
        initialValue: '',
        referenceAnswer: '0xFF',
        hint: '泛太通用协议统一使用 0xFF 表示操作失败/未找到。',
        validate: (v) => matchHexByte(v, 0xff),
      },
      {
        key: 'okStatus',
        label: '成功状态字节',
        placeholder: '0x??',
        initialValue: '',
        referenceAnswer: '0x01',
        hint: '泛太通用协议统一使用 0x01 表示成功。',
        validate: (v) => matchHexByte(v, 0x01),
      },
    ],
    explanation:
      'AS608 与上位机之间由 STM32 做协议适配层：对外屏蔽芯片底层错误码差异，统一遵循泛太协议的 0x01 成功 / 0xFF 失败约定。',
  },
]

export interface ChallengeEvalResult {
  ok: boolean
  blankResults: Record<string, boolean>
  passedCount: number
  totalCount: number
}

export function evaluateSourceChallenge(
  challenge: SourceChallengeSpec,
  answers: Record<string, string>,
): ChallengeEvalResult {
  const blankResults: Record<string, boolean> = {}
  let passedCount = 0
  for (const b of challenge.blanks) {
    const ok = b.validate(answers[b.key] ?? '')
    blankResults[b.key] = ok
    if (ok) passedCount++
  }
  return {
    ok: passedCount === challenge.blanks.length,
    blankResults,
    passedCount,
    totalCount: challenge.blanks.length,
  }
}

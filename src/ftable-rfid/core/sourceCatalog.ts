/**
 * 真实工程源码目录、协议指令↔C函数双向映射表与按需懒加载器
 * 所有映射均对齐 D:\MYCODE\03-识别技术及应用\04 源码 与 综合实验真实函数符号
 */

import { MODULES, type ModuleId } from './catalog.ts'
import { HOST_ADDR, addrEquals, toHexByte, type ProtocolFrame } from './protocol.ts'

export interface SourceSymbol {
  name: string
  startLine: number
  endLine: number
  signature: string
}

export interface SourceFileEntry {
  id: string
  lang: 'c' | 'csharp'
  role: string
  lineCount: number
  symbols: SourceSymbol[]
  content: string
}

export interface ModuleSourceBundle {
  moduleId: ModuleId
  projectName: string
  mcu: string
  archNote: string
  files: SourceFileEntry[]
}

export interface SourceAnchor {
  moduleId: ModuleId
  file: string
  funcName?: string
  startLine?: number
  endLine?: number
  label: string
}

export interface CommandSourceMapping {
  title: string
  file: string
  funcName: string
  callChain: string[]
  summary: string
  keyBytesNote: string
  secondary?: SourceAnchor
}

export interface SourceJumpRequest {
  moduleId: ModuleId
  file: string
  funcName?: string
  startLine?: number
  endLine?: number
  title: string
  callChain?: string[]
  summary?: string
  keyBytesNote?: string
  secondary?: SourceAnchor
  frameHex?: string
}

/** 各模块指令码 -> 真实固件处理函数映射（同时支持按请求码或应答码查找） */
const RAW_CMD_MAPPINGS: Record<ModuleId, Record<string, CommandSourceMapping>> = {
  lf125k: {
    '0C:17': {
      title: '125K 串口握手通信测试',
      file: 'CODE/src/protocal.c',
      funcName: 'CommunicationCheck',
      callChain: ['上位机 TX 0C 17', 'DealWithUart1RX()', 'CommunicationCheck()', 'Usart1ACK(0x01)'],
      summary: '校验帧头/CRC8/地址通过后直接回复单字节 0x01，用于验证 RS485 链路与波特率。',
      keyBytesNote: '请求载荷 [00]；响应 0C 18 载荷 [01]。',
    },
    '0C:19': {
      title: '125K 射频载波天线开关',
      file: 'CODE/src/protocal.c',
      funcName: 'RFSwitch',
      callChain: ['上位机 TX 0C 19', 'DealWithUart1RX()', 'RFSwitch()', 'Carrier_On() / Carrier_Off()', 'Usart1ACK()'],
      summary: '根据参数字节 0x01 / 0x00 启停 125 kHz 铜线圈载波激励，并更新全局标志 g_flagRFON。',
      keyBytesNote: 'rxData[15]=01 开天线，00 关天线；其他值回 0xFF。',
      secondary: { moduleId: 'lf125k', file: 'CODE/src/rfmod.c', funcName: 'Carrier_On', label: '查看 rfmod.c 载波激励' },
    },
    '0C:01': {
      title: '125K 单次寻卡 / 读取 EM4100 卡号',
      file: 'CODE/src/protocal.c',
      funcName: 'OnceReadEM4100',
      callChain: ['TX 0C 01', 'OnceReadEM4100()', 'ReadEM4100()', '十进制转 10B ASCII', 'Usart1ACK(0C 02)'],
      summary: '调用 ReadEM4100() 解调 64-bit 曼彻斯特码，若为标准未格式化 T5557 卡则返回失败（0x59682f00）。',
      keyBytesNote: '成功返回 10 字节 ASCII 卡号；无卡或非 EM4100 模拟态返回 0xFF。',
      secondary: { moduleId: 'lf125k', file: 'CODE/src/rfmod.c', funcName: 'ReadEM4100', label: '查看 rfmod.c 曼彻斯特解调' },
    },
    '0C:05': {
      title: 'T5557 标准无密码初始化',
      file: 'CODE/src/protocal.c',
      funcName: 'InitT5557NoPWD',
      callChain: ['TX 0C 05', 'InitT5557NoPWD()', 'Standard_Write_T5577(Block0)', 'ResetCommand()', 'ReadOneBlock 校验'],
      summary: '校验 4 字节配置字为 00 28 01 17 后写入 Page 0 Block 0，使 T5557 进入标准非加密块读写模式。',
      keyBytesNote: '载荷 4B 配置字：00 28 01 17（bit4 PWD=0）。',
    },
    '0C:13': {
      title: 'T5557 加密初始化（写入密钥与 PWD 位）',
      file: 'CODE/src/protocal.c',
      funcName: 'InitT5557WithPWD',
      callChain: ['TX 0C 13', 'InitT5557WithPWD()', '写 Block7 密钥', '写 Block0 = 00 28 01 1F', 'Usart1ACK()'],
      summary: '先将 4 字节密码写入 Block 7，再将 Block 0 改写为 00 28 01 1F 置位 PWD 标志开启密码保护。',
      keyBytesNote: 'Block0 末字节由 0x17 变为 0x1F（PWD 位=1），密码存入 Block 7。',
    },
    '0C:15': {
      title: 'T5557 解密初始化（消除密钥保护）',
      file: 'CODE/src/protocal.c',
      funcName: 'InitT5557QuitPWD',
      callChain: ['TX 0C 15', 'InitT5557QuitPWD()', 'Protect_Write_T5577(Block0=00 28 01 17)', 'ReadOneBlock 验证'],
      summary: '携带当前 4B 密码通过加密写命令将 Block 0 还原为 00 28 01 17，退出密码保护态。',
      keyBytesNote: '必须携带正确 4B 密码，否则卡片拒绝改写 Block 0。',
    },
    '0C:0B': {
      title: 'T5557 常规无密码连续写多块',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteBlockNoPWD',
      callChain: ['TX 0C 0B', 'WriteBlockNoPWD()', 'ReadEM4100() 互斥检查', 'Standard_Write_T5577()', 'Usart1ACK()'],
      summary: '确认非 EM4100 模拟态后，循环将载荷按每块 4 字节写入 Block 1~7。',
      keyBytesNote: '载荷 [页码, 起始块, 块数, 0x04, 数据…]；实板允许 blockID+blockNum <= 8。',
      secondary: { moduleId: 'lf125k', file: 'CODE/src/t55xx.c', funcName: 'Standard_Write_T5577', label: '查看 t55xx.c 写时序' },
    },
    '0C:0D': {
      title: 'T5557 常规无密码连续读多块',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadBlockNoPWD',
      callChain: ['TX 0C 0D', 'ReadBlockNoPWD()', 'ReadOneBlock(FALSE)', 'Usart1ACK(0C 0E)'],
      summary: '在非加密读写模式下依次读取指定起始块开始的多个 4 字节数据块。',
      keyBytesNote: '应答载荷 [页码, 起始块, 块数, 0x04, 读出数据…]。',
    },
    '0C:07': {
      title: 'T5557 密码保护连续写多块',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteBlockWithPWD',
      callChain: ['TX 0C 07', 'WriteBlockWithPWD()', 'Protect_Write_T5577(PWD)', 'Usart1ACK()'],
      summary: '提取帧尾 4 字节密钥并通过带密码写指令写入 Block 1~6。',
      keyBytesNote: '载荷 [页码, 起始块, 块数, 0x04, 写入数据(N×4B), 4B 密钥]。',
    },
    '0C:09': {
      title: 'T5557 密码保护连续读多块',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadBlockWithPWD',
      callChain: ['TX 0C 09', 'ReadBlockWithPWD()', 'ReadOneBlock(TRUE, PWD)', 'Usart1ACK(0C 0A)'],
      summary: '携带 4 字节密码向加密 T5557 卡发起保护读，密码不匹配则读回失败返回 0xFF。',
      keyBytesNote: '载荷 [页码, 起始块, 块数, 0x04, 4B 密钥]。',
    },
    '0C:11': {
      title: 'T5557 模拟 EM4100 新卡参数写入',
      file: 'CODE/src/protocal.c',
      funcName: 'ConfigT5557ToEM4100',
      callChain: ['TX 0C 11', 'ConfigT5557ToEM4100()', '写 Block1/2 校验帧', '写 Block0 = 00 14 80 40', 'Usart1ACK()'],
      summary: '将 8 字节 EM4100 64-bit 偶校验帧写入 Block 1~2，并配置 Block 0 为 00 14 80 40 切换为 EM4100 广播态。',
      keyBytesNote: '载荷固定 8 字节曼彻斯特配置数据；写入后可用 0C 01 读出新卡号。',
    },
    '06:2D': {
      title: '125K 模块蜂鸣器控制',
      file: 'CODE/src/protocal.c',
      funcName: 'BEEPControl',
      callChain: ['TX 06 2D', 'BEEPControl()', 'GPIO 蜂鸣器触发', 'Usart1ACK(06 2E)'],
      summary: '控制板载蜂鸣器报警提示；实验 1.7 实板 C# 门禁软件亦可联动独立声光报警器 00 00 02 05。',
      keyBytesNote: '请求载荷首字节 0x01 开蜂鸣；应答 11 字节状态载荷。',
      secondary: { moduleId: 'lf125k', file: '综合实验/Form125GateApp.cs', funcName: 'updateValues', label: '查看 C# 门禁鉴权逻辑' },
    },
  },

  hf1356m: {
    '0C:17': {
      title: '13.56M 串口握手测试',
      file: 'CODE/src/protocal.c',
      funcName: 'CommunicationCheck',
      callChain: ['TX 0C 17', 'DealWithUartCMD()', 'CommunicationCheck()', 'Usart1ACK(0x01)'],
      summary: '验证与地址 00 00 03 02 的 RS485/RS232 串口链路连通性。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:19': {
      title: '13.56M CLRC632 天线开关控制',
      file: 'CODE/src/protocal.c',
      funcName: 'AntennaControl',
      callChain: ['TX 0C 19', 'AntennaControl()', 'PCD_AntennaON() / PCD_AntennaOFF()', 'Usart1ACK()'],
      summary: '通过置位/清除 CLRC632 TxControl 寄存器低两位控制 13.56 MHz 射频场开关。',
      keyBytesNote: '0x01 开启射频天线，0x00 关闭射频天线。',
      secondary: { moduleId: 'hf1356m', file: 'CODE/src/rc632.c', funcName: 'PCD_AntennaON', label: '查看 rc632.c 寄存器操作' },
    },
    '0C:99': {
      title: 'CLRC632 高频协议切换 (ISO15693 / ISO14443A)',
      file: 'CODE/src/protocal.c',
      funcName: 'ConfigISOType',
      callChain: ['TX 0C 99', 'ConfigISOType()', 'PCD_cfg_iso_type(\'1\'|\'A\')', 'mode_15693 / mode_14443A', 'PCD_AntennaON()'],
      summary: '实板关键易错点：0x01 切换为 ISO15693，0x02 切换为 ISO14443A，且两者末尾自动开启射频天线！',
      keyBytesNote: 'rxData[15]=01 → ISO15693；02 → ISO14443A；其他值回 0xFF。',
      secondary: { moduleId: 'hf1356m', file: 'CODE/src/rc632.c', funcName: 'PCD_cfg_iso_type', label: '查看 rc632.c 协议配置' },
    },
    '0C:B9': {
      title: 'ISO14443A 寻卡类型 (REQA)',
      file: 'CODE/src/protocal.c',
      funcName: 'RequestA',
      callChain: ['TX 0C B9', 'RequestA()', 'PCD_request(0x52)', 'Usart1ACK(2B ATQA)'],
      summary: '发送 WUPA/REQA 寻卡命令，返回 2 字节卡片类型 ATQA（Mifare S50 为 04 00 / 02 00）。',
      keyBytesNote: '应答 0C BA 返回 2 字节卡片类型。',
    },
    '0C:BB': {
      title: 'ISO14443A 防碰撞读卡 (Anticoll)',
      file: 'CODE/src/protocal.c',
      funcName: 'Anticoll',
      callChain: ['TX 0C BB', 'Anticoll()', 'PCD_anticoll()', 'Usart1ACK(4B UID)'],
      summary: '执行防碰撞循环获取单张 M1 卡的 4 字节唯一序列号 UID。',
      keyBytesNote: '应答 0C BC 返回 4 字节 UID（如 69 78 4C 05）。',
    },
    '0C:BD': {
      title: 'ISO14443A 选中卡片 (Select)',
      file: 'CODE/src/protocal.c',
      funcName: 'Select',
      callChain: ['TX 0C BD', 'Select()', 'PCD_select(4B UID)', 'Usart1ACK(0x01)'],
      summary: '向指定 4 字节 UID 的卡片发送选卡指令，使其进入 ACTIVE 状态准备密钥认证。',
      keyBytesNote: '请求载荷 4B UID；成功回 0x01。',
    },
    '0C:C1': {
      title: 'ISO14443A 卡片休眠 (HALT)',
      file: 'CODE/src/protocal.c',
      funcName: 'Hlta',
      callChain: ['TX 0C C1', 'Hlta()', 'PCD_halt()', 'Usart1ACK(0x01)'],
      summary: '命令当前卡片进入 HALT 休眠状态，休眠后不再响应普通寻卡。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:D3': {
      title: 'ISO14443A 一键激活（寻卡+防碰撞+选卡）',
      file: 'CODE/src/protocal.c',
      funcName: 'Activate',
      callChain: ['TX 0C D3', 'Activate()', 'PCD_request -> PCD_anticoll -> PCD_select', 'Usart1ACK(4B UID)'],
      summary: '单片机端连续完成寻卡、防碰撞与选卡三步，直接向上位机返回 4 字节 UID。',
      keyBytesNote: '应答 0C D4 返回 4B UID。',
    },
    '0C:C3': {
      title: 'ISO14443A 扇区密钥认证',
      file: 'CODE/src/protocal.c',
      funcName: 'Authentication',
      callChain: ['TX 0C C3 (12B)', 'blockAddress = rx[15]*4 + rx[16]', 'change_code_key()', 'PCD_auth_state(0x61)', 'Usart1ACK()'],
      summary: '实板将第 1 字节作为扇区号(0~15)、第 2 字节作为相对块号(0~3)，换算绝对块号后固定以 0x61(Key B) 认证。',
      keyBytesNote: '载荷 12B(0x0C)：[扇区号, 块号, 6B 密钥, 4B UID]。',
      secondary: { moduleId: 'hf1356m', file: 'ISO/src/iso14443a.c', funcName: 'PCD_auth_state', label: '查看 iso14443a.c 认证底层' },
    },
    '0C:C5': {
      title: 'ISO14443A 写 16 字节块数据',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Write',
      callChain: ['TX 0C C5 (19B)', 'blockAddress = rx[15]*4 + rx[16]', 'PCD_write(blockAddr, 16B)', 'Usart1ACK()'],
      summary: '向已通过密钥认证的扇区指定块写入 16 字节数据。',
      keyBytesNote: '载荷 19B(0x13)：[扇区号, 相对块号, 0x10, 16B 数据]。',
    },
    '0C:C7': {
      title: 'ISO14443A 读 16 字节块数据',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Read',
      callChain: ['TX 0C C7 (3B)', 'blockAddress = rx[15]*4 + rx[16]', 'PCD_read()', 'Usart1ACK(19B)'],
      summary: '读取指定扇区与相对块的 16 字节数据，回包原样回显前 3 字节头信息 + 16 字节数据。',
      keyBytesNote: '请求 [扇区, 块号, 0x10]；应答 [扇区, 块号, 0x10, 16B 数据]。',
    },
    '0C:C9': {
      title: 'M1 电子钱包初始化（块 0x3C 补码值块）',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Initval',
      callChain: ['TX 0C C9 (4B)', '自动寻卡/选卡/FF×6认证', '构造 16B 补码值块', 'PCD_write(0x3C)', 'Usart1ACK(0x01)'],
      summary: '按 Mifare Value Block 规范把 4B 金额按“小端原码 + 按位取反 + 小端原码 + 块号正反码”写入块 60 (0x3C)。',
      keyBytesNote: '载荷 4B 大端无符号金额；应答 1B [01]。',
      secondary: { moduleId: 'hf1356m', file: '综合实验/Form14443AEtcApp.cs', funcName: 'Pay', label: '查看 C# 停车收费扣款' },
    },
    '0C:CB': {
      title: 'M1 电子钱包充值 (Increment)',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Increment',
      callChain: ['TX 0C CB (4B)', '自动认证块 0x3C', 'PCD_value(PICC_INCREMENT, 0x3C)', 'Usart1ACK(0x01)'],
      summary: '调用 Mifare 硬件加值命令对块 0x3C 执行原子充值并回传 1 字节结果。',
      keyBytesNote: '载荷 4B 充值金额；应答 1B [01]。',
    },
    '0C:CD': {
      title: 'M1 电子钱包查询余额',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Readval',
      callChain: ['TX 0C CD', '自动寻卡/选卡/认证 0x3C', 'PCD_read(0x3C)', 'Usart1ACK(4B UID + 4B 余额)'],
      summary: '读取块 0x3C 值块数据并拼装 [4B UID + 4B 大端余额] 返回上位机。',
      keyBytesNote: '应答 0C CE 共 8 字节：[4B UID, 4B 余额]。',
    },
    '0C:D1': {
      title: 'M1 电子钱包扣款 (Decrement)',
      file: 'CODE/src/protocal.c',
      funcName: 'M1Decrement',
      callChain: ['TX 0C D1 (4B)', '自动认证块 0x3C', 'PCD_value(PICC_DECREMENT, 0x3C)', 'Usart1ACK(1B 0x01)'],
      summary: '调用 Mifare 硬件减值命令从块 0x3C 扣款，实板严格返回 1 字节 0x01 或 0xFF。',
      keyBytesNote: '请求 4B 扣款额；应答 0C D2 仅 1 字节 [01] 或 [FF]。',
      secondary: { moduleId: 'hf1356m', file: '综合实验/Form14443AEtcApp.cs', funcName: 'updateValues', label: '查看 C# 停车计费流程' },
    },
    '0C:9B': {
      title: 'ISO15693 多卡防碰撞清点',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693Inventory',
      callChain: ['TX 0C 9B', 'ISO15693Inventory()', 'ISO15693_inventory()', 'Usart1ACK(卡数 + N×8B UID)'],
      summary: '清点感应区内所有未静默的 ICODE 标签，返回标签数量及全部 8 字节 UID。',
      keyBytesNote: '应答 0C 9C：[标签数, UID1(8B), UID2(8B)...]。',
    },
    '0C:9D': {
      title: 'ISO15693 卡片静默 (StayQuiet)',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693StayQuiet',
      callChain: ['TX 0C 9D (8B UID)', 'ISO15693StayQuiet()', 'ISO15693_stay_quiet()', 'Usart1ACK(0x01)'],
      summary: '使指定 8 字节 UID 的 15693 标签进入静默态，后续清点不再响应，离场重放后唤醒。',
      keyBytesNote: '载荷 8B UID；应答 1B [01]。',
    },
    '0C:A1': {
      title: 'ISO15693 选中标签 (Select)',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693Select',
      callChain: ['TX 0C A1 (8B UID)', 'ISO15693Select()', 'ISO15693_select()', 'Usart1ACK(0x01)'],
      summary: '将指定 UID 标签置为 Selected 状态，之后可使用免 UID 的选中模式命令 (AB/AD/B3/B7) 操作。',
      keyBytesNote: '载荷 8B UID。',
    },
    '0C:A3': {
      title: 'ISO15693 退出选中 (ResetToReady)',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693ResetToReady',
      callChain: ['TX 0C A3', 'ISO15693ResetToReady()', 'ISO15693_reset_to_ready()', 'Usart1ACK(0x01)'],
      summary: '使已选中的 15693 标签退出选中状态，恢复 Ready 态。',
      keyBytesNote: '载荷 8B UID。',
    },
    '0C:A5': {
      title: 'ISO15693 获取卡系统信息',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693GetSystemInformation',
      callChain: ['TX 0C A5 (8B UID)', 'ISO15693GetSystemInformation()', 'Usart1ACK(14B 系统信息)'],
      summary: '读取指定标签的标志字节、UID、DSFID、AFI、存储块数 (28 块) 与单块字节数 (4B)。',
      keyBytesNote: '应答含 DSFID、AFI、块数-1 (0x1B)、块长-1 (0x03)。',
    },
    '0C:A7': {
      title: 'ISO15693 地址模式写块',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteSM',
      callChain: ['TX 0C A7', 'ISO15693WriteSM()', '携带 8B UID 逐块写入', 'Usart1ACK(0x01)'],
      summary: '帧尾携带目标 8 字节 UID，按 4 字节/块写入指定起始块与块数。',
      keyBytesNote: '载荷 [起始块, 块数, 0x04, 数据(N×4B), 8B UID]。',
    },
    '0C:A9': {
      title: 'ISO15693 地址模式读块',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693ReadSM',
      callChain: ['TX 0C A9', 'ISO15693ReadSM()', '携带 8B UID 读块', 'Usart1ACK(0C AA)'],
      summary: '携带 8 字节 UID 读取指定块区间数据。',
      keyBytesNote: '载荷 [起始块, 块数, 0x04, 8B UID]。',
    },
    '0C:AB': {
      title: 'ISO15693 选中模式写块（免 UID）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteSMNoUID',
      callChain: ['TX 0C AB', 'ISO15693WriteSMNoUID()', '直接写当前 Selected 标签', 'Usart1ACK(0x01)'],
      summary: '对已通过 0x0C 0xA1 选中的标签直接写块，帧内无需重复传 8B UID。',
      keyBytesNote: '载荷 [起始块, 块数, 0x04, 数据(N×4B)]。',
    },
    '0C:AD': {
      title: 'ISO15693 选中模式读块（免 UID）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693ReadSMNoUID',
      callChain: ['TX 0C AD', 'ISO15693ReadSMNoUID()', '直接读当前 Selected 标签', 'Usart1ACK(0C AE)'],
      summary: '对当前已选中标签执行免 UID 读块。',
      keyBytesNote: '载荷 [起始块, 块数, 0x04]。',
    },
    '0C:B1': {
      title: 'ISO15693 写 AFI（地址模式）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteAFI',
      callChain: ['TX 0C B1', 'ISO15693WriteAFI()', 'ISO15693_write_AFI()', 'Usart1ACK(0x01)'],
      summary: '向指定 8B UID 标签写入 1 字节应用族标识符 AFI。',
      keyBytesNote: '载荷 [8B UID, 1B AFI]。',
    },
    '0C:B3': {
      title: 'ISO15693 写 AFI（选中模式）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteAFINoUID',
      callChain: ['TX 0C B3', 'ISO15693WriteAFINoUID()', 'Usart1ACK(0x01)'],
      summary: '向当前已选中标签写入 1 字节 AFI。',
      keyBytesNote: '载荷 [1B AFI]。',
    },
    '0C:B5': {
      title: 'ISO15693 写 DSFID（地址模式）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteDSFID',
      callChain: ['TX 0C B5', 'ISO15693WriteDSFID()', 'Usart1ACK(0x01)'],
      summary: '向指定 8B UID 标签写入 1 字节数据存储格式标识符 DSFID。',
      keyBytesNote: '载荷 [8B UID, 1B DSFID]。',
    },
    '0C:B7': {
      title: 'ISO15693 写 DSFID（选中模式）',
      file: 'CODE/src/protocal.c',
      funcName: 'ISO15693WriteDSFIDNoUID',
      callChain: ['TX 0C B7', 'ISO15693WriteDSFIDNoUID()', 'Usart1ACK(0x01)'],
      summary: '向当前已选中标签写入 1 字节 DSFID。',
      keyBytesNote: '载荷 [1B DSFID]。',
    },
  },

  uhf900m: {
    '0C:17': {
      title: '900M 超高频串口握手测试',
      file: 'CODE/src/protocal.c',
      funcName: 'CommunicationCheck',
      callChain: ['TX 0C 17', 'DealWithUart1RX()', 'CommunicationCheck()', 'Usart1ACK(0x01)'],
      summary: '验证与 00 00 03 03 模块的 RS485 通信。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:27': {
      title: '900M 读取 RLM 阅读器硬件/固件信息',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadRLMINFO',
      callChain: ['TX 0C 27', 'USART3 发 AA 02 07 55', '等待 RLM 应答', 'Usart1ACK(7B 序列号+版本)'],
      summary: '向底层 RLM 超高频模组发送 0x07 查询指令，转发 6B 硬件序列号 + 1B 软件版本。',
      keyBytesNote: '应答 0C 28 载荷 7 字节。',
    },
    '0C:3D': {
      title: '900M 设置工作频段',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteRLMFreq',
      callChain: ['TX 0C 3D (7B)', 'WriteRLMFreq()', 'AddInsertByte() 逃逸', 'USART3 发 RLM 0x06', 'Usart1ACK()'],
      summary: '校验 7 字节频率参数（00 中国 920-925 / 01 中国 840-845 / 02 ETSI / 03 定频 922 / 04 自定义）并转发给 RLM 模组。',
      keyBytesNote: '载荷必须为 7 字节；首字节为频段模式 0x00~0x04。',
    },
    '0C:41': {
      title: '900M 读取工作频段',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadRLMFreq',
      callChain: ['TX 0C 41', 'USART3 发 AA 02 05 55', 'Usart1ACK(7B 频段信息)'],
      summary: '从 RLM 模组回读当前 7 字节频段配置参数。',
      keyBytesNote: '应答 0C 42 共 7 字节。',
    },
    '0C:39': {
      title: '900M 设置发射功率',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteRLMPower',
      callChain: ['TX 0C 39 (1B dBm)', 'WriteRLMPower()', 'USART3 发 RLM 0x02', 'Usart1ACK()'],
      summary: '配置 UHF 射频输出功率（5~26 dBm），功率过低时标签能量不足无法盘点。',
      keyBytesNote: '载荷 1B 功率值（如 0x14 = 20 dBm）。',
    },
    '0C:3B': {
      title: '900M 读取发射功率',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadRLMPower',
      callChain: ['TX 0C 3B', 'ReadRLMPower()', 'Usart1ACK(1B dBm)'],
      summary: '查询当前 RLM 模组的射频发射功率值。',
      keyBytesNote: '应答 0C 3C 返回 1B dBm。',
    },
    '0C:01': {
      title: '900M 单次寻卡（返回 14B UII）',
      file: 'CODE/src/protocal.c',
      funcName: 'SingleTagReadOnce',
      callChain: ['TX 0C 01', 'SingleTagReadOnce()', 'RLM 单次盘点', 'Usart1ACK(14B UII)'],
      summary: '执行一次 EPC Gen2 盘点并返回 14 字节 UII（2B PC 30 00 + 12B EPC）。',
      keyBytesNote: '应答 0C 02 为 14 字节 UII；后续锁区与指定 UII 读写都须使用完整 14B UII。',
    },
    '0C:03': {
      title: '900M 启动 / 停止循环轮询',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadCircleAndStop',
      callChain: ['TX 0C 03', '判断 rx[15]: 0x01 启动 / 0x02 停止', '发 RLM 0x10/0x11/0x12', 'Usart1ACK()'],
      summary: '实板关键易错点：0x01 启动单卡(01)/多卡(02)轮询，0x02 停止轮询（发 0x00 会返回 0xFF 报错！）。',
      keyBytesNote: '载荷 [控制(01启/02停), 模式(01单/02多), 间隔]。',
    },
    '0C:2B': {
      title: '900M 轮询标签数据主动上传',
      file: 'CODE/src/protocal.c',
      funcName: 'TagInfoAutoUpProcess',
      callChain: ['RLM 串口3上报标签', 'TagInfoAutoUpProcess()', 'Usart1UpLoad(0C 2B, 14B UII)'],
      summary: '循环轮询期间每盘点到标签即主动拼装 0x0C 0x2B 上行帧推给上位机。',
      keyBytesNote: '主动上报帧 cmdType=0x0A，载荷为 14B UII。',
    },
    '0C:35': {
      title: '900M 锁定标签存储区 (区域 1~5 + 14B UII)',
      file: 'CODE/src/protocal.c',
      funcName: 'LockCard',
      callChain: ['TX 0C 35 (19B)', '校验区域 1~5', 'CalLockData(area, TRUE)', 'RLM 0x16 锁定', 'Usart1ACK()'],
      summary: '依据区域码 1~5（1灭活/2存取/3EPC/4TID/5USER）生成 3 字节 Gen2 LockData 掩码，携带 14B UII 与 4B 密码执行加锁。',
      keyBytesNote: '载荷 19B(0x13)：[区域(1~5), 14B UII, 4B 密码]；区域 0 被拒绝！',
      secondary: { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'CalLockData', label: '查看 CalLockData 掩码表' },
    },
    '0C:37': {
      title: '900M 解锁标签存储区',
      file: 'CODE/src/protocal.c',
      funcName: 'UnLockCard',
      callChain: ['TX 0C 37 (19B)', '校验区域 1~5', 'CalLockData(area, FALSE)', 'RLM 0x16 解锁', 'Usart1ACK()'],
      summary: '生成解锁态 3 字节 LockData 掩码并解锁目标存储区。',
      keyBytesNote: '载荷 19B(0x13)：[区域(1~5), 14B UII, 4B 密码]。',
    },
    '0C:2D': {
      title: '900M 指定 UII 写多块',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteDataWithUII',
      callChain: ['TX 0C 2D', '校验字长=2', '提取数据 + 14B UII + 4B 密码', 'RLM 0x19', 'Usart1ACK()'],
      summary: '按字（2 字节）为单位向指定 14B UII 标签的目标存储体（0 Reserved / 1 EPC / 3 USER）写入数据。',
      keyBytesNote: '载荷 [Bank, 字起址, 字长, 0x02, 数据, 14B UII, 4B 密码]。',
    },
    '0C:31': {
      title: '900M 指定 UII 读多块',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadDataWithUII',
      callChain: ['TX 0C 31', '校验字长=2', '提取 14B UII + 4B 密码', 'RLM 0x13', 'Usart1ACK(4B头+数据)'],
      summary: '校验密码并读取指定 14B UII 标签的目标存储区数据。',
      keyBytesNote: '载荷 22B(0x16)：[Bank, 字起址, 字长, 0x02, 14B UII, 4B 密码]。',
    },
    '0C:89': {
      title: '900M 不指定 UII 写多块',
      file: 'CODE/src/protocal.c',
      funcName: 'WriteDataNoUII',
      callChain: ['TX 0C 89', 'WriteDataNoUII()', 'RLM 0x25', 'Usart1ACK(0x01 + 14B UII)'],
      summary: '直接写入当前天线区首张标签，成功应答附带实际写入标签的 14B UII。',
      keyBytesNote: '载荷 [Bank, 字起址, 字长, 0x02, 数据, 4B 密码]。',
    },
    '0C:8B': {
      title: '900M 不指定 UII 读多块',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadDataNoUII',
      callChain: ['TX 0C 8B', 'ReadDataNoUII()', 'RLM 0x20', 'Usart1ACK(4B头+数据+14B UII)'],
      summary: '不指定 UII 直接读取天线区标签，并在应答尾部回传被读标签的 14B UII。',
      keyBytesNote: '载荷 8B：[Bank, 字起址, 字长, 0x02, 4B 密码]。',
    },
    '0C:95': {
      title: '900M ETC 进出站启动 & 主动上报 0C 97',
      file: 'CODE/src/protocal.c',
      funcName: 'InOutCheck',
      callChain: ['TX 0C 95 (01进/02出)', 'Usart1ACK(0C 96=01)', 'delay_ms(10)', 'Usart1UpLoad(0C 97, 01/02)'],
      summary: '实板在回复 0x0C 0x96 确认后延时 10ms 立即主动上报 0x0C 0x97 站点位置帧！',
      keyBytesNote: '0x01=进站，0x02=出站；主动上报帧随机字节固定 0x00。',
    },
    '0C:97': {
      title: '900M ETC 进出站位置信息主动上报',
      file: 'CODE/src/protocal.c',
      funcName: 'InOutCheck',
      callChain: ['InOutCheck()', 'Usart1UpLoad(0C 97, rand=00, 01/02)', '上位机接收触发寻卡计费'],
      summary: '由 InOutCheck() 发出的主动上报帧，通知上位机车辆经过 ETC 入口(01)或出口(02)。',
      keyBytesNote: '示例帧：FE 1F 0A 00 00 00 03 03 00 00 00 00 0C 97 01 01 42 FF。',
    },
  },

  rf24gReader: {
    '0C:17': {
      title: '2.4G 阅读器串口测试（经 STM32 透传至 nRF24LE1）',
      file: 'nRF24LE1/reader.c',
      funcName: 'CommunicationCheck',
      callChain: ['TX 0C 17', 'STM32 DealWithUart1RX 透传', 'nRF24LE1 CommunicationCheck()', 'UsartACK(0x01)'],
      summary: 'STM32 仅做字节透传，实际由 nRF24LE1 校验帧头/CRC8 并回复 0x01。',
      keyBytesNote: '请求 [00]，响应 [01]。',
      secondary: { moduleId: 'rf24gReader', file: 'STM32透传/CODE/src/protocal.c', funcName: 'DealWithUart1RX', label: '查看 STM32 透传端' },
    },
    '0C:43': {
      title: '2.4G 设置阅读器无线参数（信道 0~60 / 速率 1~3 / 功率 1~4）',
      file: 'nRF24LE1/reader.c',
      funcName: 'SetReaderParameter',
      callChain: ['TX 0C 43 (7B)', '校验 ch<=60, rate 1~3, power 1~4', 'DataConfig() + RFConfig()', 'UsartACK(0x01)'],
      summary: '严格校验信道上限 60、1 基空口速率与 1 基递减功率；若长按按键亮红灯则同时写入 Flash 0xFA00 掉电保存。',
      keyBytesNote: '载荷 7B：[4B PID, ch(0~60), rate(1=250K/2=1M/3=2M), power(1=0dBm..4=-18dBm)]。',
      secondary: { moduleId: 'rf24gReader', file: 'nRF24LE1/reader.c', funcName: 'DataConfig', label: '查看 DataConfig 枚举映射' },
    },
    '0C:45': {
      title: '2.4G 读取阅读器无线参数',
      file: 'nRF24LE1/reader.c',
      funcName: 'ReadReaderParameter',
      callChain: ['TX 0C 45', 'ReadReaderParameter()', '组装 8B 参数', 'UsartACK(0C 46)'],
      summary: '返回阅读器 4B 无线 ID、串口波特率档位 (4=57600)、当前信道、空口速率与功率档。',
      keyBytesNote: '应答 8B：[4B PID, 波特率档, 信道, 速率, 功率]。',
    },
    '0C:47': {
      title: '2.4G 重启阅读器',
      file: 'nRF24LE1/reader.c',
      funcName: 'RestartReader',
      callChain: ['TX 0C 47', 'UsartACK(0x01)', 'ResetMCU() 软复位'],
      summary: '回复确认帧后触发 nRF24LE1 看门狗软复位重启。',
      keyBytesNote: '应答 1B [01]。',
    },
    '0C:4D': {
      title: '2.4G 广播转发搜索有源标签 (0x0B → 无线 0x08 → 0x83)',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 0C 4D', 'reader.c UsartToRF(0x08 广播)', 'tag.c SearchTag() 测 ADC 电压', 'reader.c RFToUsart(0x83)'],
      summary: '阅读器将串口转发帧封成无线广播包 (0x42 0x08) 发出；收到标签回包后由 RFToUsart() 前置 4B 标签 ID 回传 10 字节！',
      keyBytesNote: '应答 0C 4E (10B)：[4B tagPID, 4B tagPID, 2B 电池电压(如 01 39 = 3.13V)]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'SearchTag', label: '跳至标签端 tag.c SearchTag()' },
    },
    '0C:49': {
      title: '2.4G 无线转发设置有源标签参数',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 0C 49 (11B)', 'UsartToRF(0x0A 点对点)', 'tag.c SetTagParameter()', 'RFToUsart(0C 4A)'],
      summary: '截取前 4B 作为无线目标标签 ID，将剩余 7B (新ID+信道+速率+功率) 转发至目标标签。',
      keyBytesNote: '载荷 11B：[4B 旧ID, 4B 新ID, ch(0~60), rate(1~3), power(1~4)]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'SetTagParameter', label: '跳至标签端 SetTagParameter()' },
    },
    '0C:4B': {
      title: '2.4G 无线读取有源标签参数',
      file: 'nRF24LE1/reader.c',
      funcName: 'RFToUsart',
      callChain: ['TX 0B 0C 4B (4B tagId)', 'UsartToRF(0x0A)', 'tag.c ReadTagParameter()', 'RFToUsart(0C 4C)'],
      summary: '点对点查询标签 ID、信道、空口速率与发射功率，通过 RFToUsart() 回传 11 字节。',
      keyBytesNote: '应答 0C 4C (11B)：[4B tagID, 4B tagID, ch, rate, power]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'ReadTagParameter', label: '跳至标签端 ReadTagParameter()' },
    },
    '0C:51': {
      title: '2.4G 无线读取标签 Flash/EEPROM 存储区',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 0C 51', 'UsartToRF(0x0A)', 'tag.c ReadTagData()', 'hal_flash_bytes_read()', 'RFToUsart(0C 52)'],
      summary: '远程读取有源标签内部非易失性 Flash（起始地址 0xFB00）。',
      keyBytesNote: '载荷 [4B tagID, 2B 地址(FB 00), 1B 长度]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'ReadTagData', label: '跳至标签端 ReadTagData()' },
    },
    '0C:53': {
      title: '2.4G 无线写入标签 Flash/EEPROM 存储区',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 0C 53', 'UsartToRF(0x0A)', 'tag.c WriteTagData()', 'hal_flash_bytes_write()', 'RFToUsart(0C 54)'],
      summary: '远程擦写有源标签 Flash 存储区数据并返回写结果。',
      keyBytesNote: '载荷 [4B tagID, 2B 地址, 1B 长度, 写入数据…]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'WriteTagData', label: '跳至标签端 WriteTagData()' },
    },
    '0C:55': {
      title: '2.4G 无线重启有源标签',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 0C 55', 'UsartToRF(0x0A)', 'tag.c RestartTag()', 'ResetMCU()'],
      summary: '远程发送重启命令使有源标签复位。',
      keyBytesNote: '载荷 4B tagID。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'RestartTag', label: '跳至标签端 RestartTag()' },
    },
    '06:31': {
      title: '2.4G 无线远程控制标签 LED',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 06 31', 'UsartToRF(0x0A)', 'tag.c LEDControl()', '控制板载 LED IO', 'RFToUsart(06 32)'],
      summary: '经阅读器转发 0x06 0x31 至指定标签，远程点亮或熄灭板载 LED 实现无线寻物。',
      keyBytesNote: '载荷 [4B tagID, 通道(01), 开关(01开/00关), 补零×8]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'LEDControl', label: '跳至标签端 LEDControl()' },
    },
    '06:2D': {
      title: '2.4G 无线远程控制标签蜂鸣器',
      file: 'nRF24LE1/reader.c',
      funcName: 'UsartToRF',
      callChain: ['TX 0B 06 2D', 'UsartToRF(0x0A)', 'tag.c BEEPControl()', '控制板载蜂鸣器', 'RFToUsart(06 2E)'],
      summary: '经阅读器转发 0x06 0x2D 至指定标签，远程触发或关闭标签蜂鸣器。',
      keyBytesNote: '载荷 [4B tagID, 开关(01开/00关), 补零×8]。',
      secondary: { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'BEEPControl', label: '跳至标签端 BEEPControl()' },
    },
  },

  rf24gTag: {
    '0C:4D': {
      title: '有源标签响应搜索并采集电池 ADC 电压',
      file: 'nRF24LE1/tag.c',
      funcName: 'SearchTag',
      callChain: ['收到无线 0C 4D', 'SearchTag()', 'hal_adc 读取 VDD 电压', 'RFACK(4B PID + 2B 电压)'],
      summary: '采样片上 1/3 VDD ADC 电压并封装 6 字节 [4B PID + 2B 电压] 无线回传阅读器。',
      keyBytesNote: '2B 电压值如 0x0139 = 313 → 3.13V。',
    },
    '0C:49': {
      title: '有源标签参数校验与更新',
      file: 'nRF24LE1/tag.c',
      funcName: 'SetTagParameter',
      callChain: ['收到无线 0C 49', '校验 ch<=60 / rate 1~3 / pwr 1~4', '先以旧ID RFACK(0x01)', 'DataConfig() + RFConfig()'],
      summary: '注意顺序：先用旧无线 ID 回复 ACK，再切到新信道/新 ID 生效！',
      keyBytesNote: '若信道或速率改动后与阅读器不一致，将无法继续无线通信。',
    },
  },

  barcode: {
    '0C:17': {
      title: '条码模块串口握手测试',
      file: 'CODE/src/protocal.c',
      funcName: 'CommunicationCheck',
      callChain: ['TX 0C 17', 'DealWithUart1RX()', 'CommunicationCheck()', 'Usart1ACK(0x01)'],
      summary: '若模组不在重启恢复期则回复 0x01。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:71': {
      title: '条码读取解码引擎固件版本',
      file: 'CODE/src/protocal.c',
      funcName: 'ReadFWVersion',
      callChain: ['TX 0C 71', 'USART2 发查询版本命令', 'DealWithUart2RX() 匹配 "FW "', 'Usart1ACK(10B ASCII)'],
      summary: '经串口 2 向光学扫码引擎发版本查询，收到 10 字节版本串（如 FW v2.1.37）后回传上位机。',
      keyBytesNote: '应答 0C 72 返回 10 字节 ASCII 字符串。',
    },
    '0C:87': {
      title: '条码模组恢复出厂配置',
      file: 'CODE/src/protocal.c',
      funcName: 'ResetDefault',
      callChain: ['TX 0C 87', 'ResetDefault()', 'USART2 发恢复出厂指令', 'Usart1ACK(0x01)'],
      summary: '向光学条码模组发送恢复出厂指令，重置识读模式、间隔、补光与码制设置。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:73': {
      title: '条码设置识读模式 (1~5)',
      file: 'CODE/src/protocal.c',
      funcName: 'SetReadmode',
      callChain: ['TX 0C 73 (1B)', 'switch(rxData[15]) 1~5', 'USART2 转发扫码头设置帧', 'Usart1ACK()'],
      summary: '严格支持 1=一次触发、2=按键保持、3=开关持续、4=持续识读、5=自动感应，超出范围回 0xFF。',
      keyBytesNote: '载荷 1 字节 0x01~0x05。',
    },
    '0C:75': {
      title: '条码设置持续识读间隔 (1~4)',
      file: 'CODE/src/protocal.c',
      funcName: 'SetReadspace',
      callChain: ['TX 0C 75 (1B)', 'switch(rxData[15]) 1~4', 'USART2 转发间隔命令', 'Usart1ACK()'],
      summary: '实板为 4 档离散枚举：1=无间隔、2=0.5s、3=1s、4=2s，大于 4 直接返回 0xFF。',
      keyBytesNote: '载荷 1 字节 0x01~0x04。',
    },
    '0C:77': {
      title: '条码设置白光补光照明 (1~3)',
      file: 'CODE/src/protocal.c',
      funcName: 'SetLightStyle',
      callChain: ['TX 0C 77 (1B)', 'switch(rxData[15]) 1~3', 'USART2 控制补光 LED', 'Usart1ACK()'],
      summary: '严格支持 1=常亮、2=无照明、3=识读时亮（传 0x00 会被拒回 0xFF）。',
      keyBytesNote: '载荷 1 字节 0x01~0x03。',
    },
    '0C:79': {
      title: '条码设置码制使能策略 (1~4)',
      file: 'CODE/src/protocal.c',
      funcName: 'SetBarcodeStyle',
      callChain: ['TX 0C 79 (1B)', 'switch(rxData[15]) 1~4', 'USART2 下发码制指令', 'Usart1ACK()'],
      summary: '实板为 4 档策略枚举：1=允许所有码、2=默认类型、3=禁止一维码、4=允许一维码。',
      keyBytesNote: '载荷 1 字节 0x01~0x04。',
    },
    '0C:7B': {
      title: '条码支付账户充值（写入 AT24C02 EEPROM）',
      file: 'CODE/src/protocal.c',
      funcName: 'Recharge',
      callChain: ['TX 0C 7B (2B 金额)', 'AT24CXX_ReadLenByte()', 'money += moneyAdd', 'AT24CXX_WriteLenByte()', 'Usart1ACK()'],
      summary: '从片外 EEPROM 读出 16 位余额，累加大端 2 字节充值额后写回掉电保存。',
      keyBytesNote: '载荷 2B 大端金额（单位：分，如 08 88 = 2184 分 = ¥21.84）。',
    },
    '0C:91': {
      title: '条码查询账户余额',
      file: 'CODE/src/protocal.c',
      funcName: 'QueryMoney',
      callChain: ['TX 0C 91', 'AT24CXX_ReadLenByte(MONEY_EE_ADD, 2)', 'Usart1ACK(2B 大端余额)'],
      summary: '从 AT24CXX 读取 2 字节余额并大端拆分为 [money>>8, money&0xFF] 返回。',
      keyBytesNote: '应答 0C 92 共 2 字节。',
    },
    '0C:81': {
      title: '条码启动扫码付款流程',
      file: 'CODE/src/protocal.c',
      funcName: 'OpenDeductionFunc',
      callChain: ['TX 0C 81', 'Usart1ACK(0x01)', '置 g_deductionFuncOpenFlag=TRUE', '开启 10 秒超时计时'],
      summary: '打开付款监听状态，等待串口 2 扫入以 "ftpay-" 开头的付款二维码。',
      keyBytesNote: '超时 10 秒自动关闭（见 USER/main.c TimeOutProcess）。',
    },
    '0C:8D': {
      title: '条码/二维码扫码数据主动上传 + ftpay 金额提取',
      file: 'CODE/src/protocal.c',
      funcName: 'DealWithUart2RX',
      callChain: ['USART2 收到扫码文本', 'Usart1UpLoad(0C 8D, ASCII)', '若匹配 ftpay-DDDD', '解析 4 位整数并上报 0C 7D'],
      summary: '实板先主动上报 0x0C 0x8D 原始文本；若处于付款等待态且前缀为 ftpay-，将后 4 位 ASCII 数字解析为 16 位整数并上报 0x0C 0x7D！',
      keyBytesNote: 'ftpay-0100 解析为 100 (0x00 0x64)，主动上报随机字节 rand=0x00。',
    },
    '0C:7D': {
      title: '条码上传 ftpay-DDDD 扣费金额',
      file: 'CODE/src/protocal.c',
      funcName: 'DealWithUart2RX',
      callChain: ['扫码识别 ftpay-0100', '计算 moneyReduce = 100', 'Usart1UpLoad(0C 7D, rand=00, 00 64)'],
      summary: '将解析后的 2 字节扣费金额以 0x0C 0x7D 上报上位机，等待上位机回复 0x0C 0x7E 确认并下发密码。',
      keyBytesNote: '实板精确报文：FE 1F 0A 00 00 00 03 06 00 00 00 00 0C 7D 02 00 64 51 FF。',
    },
    '0C:83': {
      title: '条码校验 6 位支付密码并扣款',
      file: 'CODE/src/protocal.c',
      funcName: 'DeductionPWDCheck',
      callChain: ['TX 0C 83 (6B ASCII)', 'memcmp(money_pwd, pwd, 6)', '校验余额并扣减写 EEPROM', 'Usart1ACK(3B 成功 / 1B 0xFF 失败)'],
      summary: '比对 6 字节 ASCII 密码（默认 "123456"）并检查余额；任何失败统一回 1B 0xFF，成功回 [0x01, 余额高, 余额低]。',
      keyBytesNote: '成功 3B [01, Hi, Lo]；失败 1B [FF]。',
    },
  },

  fingerprint: {
    '0C:17': {
      title: '指纹模块串口握手测试',
      file: 'CODE/src/protocal.c',
      funcName: 'DealWithUart1RX',
      callChain: ['TX 0C 17', 'DealWithUart1RX()', 'Usart1ACK(0x01)'],
      summary: '校验帧头、CRC8 与地址 00 00 03 05 后回复 0x01。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '0C:57': {
      title: '指纹光学采图 (AS608 PS_GetImage)',
      file: 'CODE/src/protocal.c',
      funcName: 'GetImage',
      callChain: ['TX 0C 57', 'USART2 发 AS608 0x01', '判断确认码 == 0x00', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '向 AS608 光学指纹头下发采图命令；无论无手指 (0x02) 或图像不清，对外泛太协议统一转译为 0xFF。',
      keyBytesNote: '成功回 [01]，失败回 [FF]。',
    },
    '0C:59': {
      title: '指纹图像生成特征 (PS_GenChar)',
      file: 'CODE/src/protocal.c',
      funcName: 'GenChara',
      callChain: ['TX 0C 59 (BufID 1|2)', 'USART2 发 AS608 0x02', '校验和计算与应答判断', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '将图像缓冲区中的指纹提取特征并存入 CharBuffer1 (01) 或 CharBuffer2 (02)。',
      keyBytesNote: '载荷 1B：0x01=Buf1，0x02=Buf2。',
    },
    '0C:61': {
      title: '指纹双特征合并生成模板 (PS_RegModel)',
      file: 'CODE/src/protocal.c',
      funcName: 'GenModel',
      callChain: ['TX 0C 61', 'USART2 发 AS608 0x05', '校验 Buf1 与 Buf2 一致性', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '合并 CharBuffer1 与 CharBuffer2 生成完整模板，两次按压手指不同时返回 0xFF。',
      keyBytesNote: '成功回 [01]，失败回 [FF]。',
    },
    '0C:63': {
      title: '指纹模板存入 Flash 指定页号 (PS_StoreChar)',
      file: 'CODE/src/protocal.c',
      funcName: 'StoreModel',
      callChain: ['TX 0C 63 (BufID + 2B Page)', 'USART2 发 AS608 0x06', '写入指纹库 Flash', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '将合成后的模板持久化存储到 AS608 内部 0~255 号页。',
      keyBytesNote: '载荷 3B：[BufID, PageHi, PageLo]。',
    },
    '0C:5D': {
      title: '指纹 1:N 高速搜索比对 (PS_Search)',
      file: 'CODE/src/protocal.c',
      funcName: 'SearchFP',
      callChain: ['TX 0C 5D (5B)', 'USART2 发 AS608 0x04', '成功取 2B 页号', 'Usart1ACK(01+2B页 / FF 00 00)'],
      summary: '在指定起始页与搜索范围内执行 1:N 比对；命中返回 [0x01, PageHi, PageLo]，未命中统一返回 [0xFF, 0x00, 0x00]。',
      keyBytesNote: '载荷 5B：[BufID, StartHi, StartLo, NumHi, NumLo]；应答固定 3B。',
    },
    '0C:69': {
      title: '删除指定页号指纹模板 (PS_DeletChar)',
      file: 'CODE/src/protocal.c',
      funcName: 'DeleteFP',
      callChain: ['TX 0C 69 (4B)', 'USART2 发 AS608 0x0C', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '删除起始页号起连续 N 枚指纹模板。',
      keyBytesNote: '载荷 4B：[PageHi, PageLo, CountHi, CountLo]。',
    },
    '0C:6D': {
      title: '清空指纹模块全部模板库 (PS_Empty)',
      file: 'CODE/src/protocal.c',
      funcName: 'DeleteAllFP',
      callChain: ['TX 0C 6D', 'USART2 发 AS608 0x0D', 'Usart1ACK(0x01 / 0xFF)'],
      summary: '一键清空 AS608 内部 Flash 全部指纹模板。',
      keyBytesNote: '请求 [00]，响应 [01]。',
    },
    '06:2D': {
      title: '指纹模块蜂鸣器报警控制',
      file: 'CODE/src/protocal.c',
      funcName: 'BEEPControl',
      callChain: ['TX 06 2D', 'BEEPControl()', '驱动蜂鸣器 IO', 'Usart1ACK(06 2E)'],
      summary: '门锁验证失败报警时控制蜂鸣器发声。',
      keyBytesNote: '载荷首字节 0x01 开启报警。',
    },
  },

  stepperMotor: {
    '06:59': {
      title: '步进电机角度控制（门禁 / 道闸 / 智能锁执行）',
      file: 'HardWD/UART1/UARTS1.c',
      funcName: 'NetDataParse',
      callChain: ['TX 06 59 (11B)', 'UART1_Data_Dispose()', 'NetDataParse() 解析方向与角度', '28BYJ48 Sensor_Execute()', 'sensor_s_report(06 5A)'],
      summary: '校验地址 00 00 02 0B 与 CRC8，提取方向字节与 16 位旋转角度驱动 28BYJ-48 步进电机，并依据 PA8 拨码回 0x1F(RS485) 或 0x1E(RS232) 应答。',
      keyBytesNote: '载荷 11B：[方向(01正/02反), 角度高, 角度低, 0×8]。',
      secondary: { moduleId: 'stepperMotor', file: 'Sensor_Api/28BYJ_48/28BYJ48.c', funcName: 'Sensor_Execute', label: '查看 28BYJ48.c 步进相序' },
    },
    '0C:17': {
      title: '步进电机模块串口通信测试',
      file: 'HardWD/UART1/UARTS1.c',
      funcName: 'UART1_Data_Dispose',
      callChain: ['TX 0C 17', 'UART1_Data_Dispose()', 'sensor_s_report()'],
      summary: '执行器底座通用串口收帧与 CRC8 校验入口。',
      keyBytesNote: '设备默认地址存于 24cxx.c (00 00 02 0B)。',
    },
  },
}

/** 根据模块和指令码（请求码或应答码均可）查找真实固件源码映射 */
export function lookupCommandSource(moduleId: ModuleId, cmdCategory: number, cmdCode: number): CommandSourceMapping | null {
  const table = RAW_CMD_MAPPINGS[moduleId]
  if (!table) return null
  const exactKey = `${toHexByte(cmdCategory)}:${toHexByte(cmdCode)}`
  if (table[exactKey]) return table[exactKey]
  // 若为偶数应答码（如 0xC4 / 0x18 / 0x4E），自动回退到对应奇数请求码 (cmdCode - 1)
  if (cmdCode > 0 && cmdCode % 2 === 0) {
    const reqKey = `${toHexByte(cmdCategory)}:${toHexByte(cmdCode - 1)}`
    if (table[reqKey]) return table[reqKey]
  }
  return null
}

/** 根据一帧协议报文自动推断所属模块与真实源码定位目标 */
export function resolveSourceForFrame(
  frame: ProtocolFrame,
  liveModuleAddrs?: Partial<Record<ModuleId, readonly number[]>>,
): SourceJumpRequest | null {
  // 找到非 00 00 00 00 的那一侧设备地址（TX 看 targetId，RX/UPLOAD 看 localId）
  const deviceAddr = !addrEquals(frame.localId, HOST_ADDR) ? frame.localId : frame.targetId
  let matchedModule: ModuleId | null = null

  const candidates = Object.keys(MODULES) as ModuleId[]
  for (const id of candidates) {
    if (id === 'rf24gTag') continue
    const liveAddr = liveModuleAddrs?.[id]
    if (liveAddr && addrEquals(liveAddr, deviceAddr)) {
      matchedModule = id
      break
    }
    if (addrEquals(MODULES[id].defaultAddr, deviceAddr)) {
      matchedModule = id
      break
    }
  }

  // 广播帧兜底：按指令码特征归类
  if (!matchedModule) {
    if (frame.cmdCategory === 0x06 && frame.cmdCode === 0x59) matchedModule = 'stepperMotor'
    else return null
  }

  const mapping = lookupCommandSource(matchedModule, frame.cmdCategory, frame.cmdCode)
  if (mapping) {
    return {
      moduleId: matchedModule,
      file: mapping.file,
      funcName: mapping.funcName,
      title: mapping.title,
      callChain: mapping.callChain,
      summary: mapping.summary,
      keyBytesNote: mapping.keyBytesNote,
      secondary: mapping.secondary,
      frameHex: frame.hex,
    }
  }

  // 未单独枚举的命令回退到主协议分发函数
  const fallback: Record<ModuleId, { file: string; funcName: string }> = {
    lf125k: { file: 'CODE/src/protocal.c', funcName: 'DealWithUart1RX' },
    hf1356m: { file: 'CODE/src/protocal.c', funcName: 'DealWithUartCMD' },
    uhf900m: { file: 'CODE/src/protocal.c', funcName: 'DealWithUart1RX' },
    rf24gReader: { file: 'nRF24LE1/reader.c', funcName: 'main' },
    rf24gTag: { file: 'nRF24LE1/tag.c', funcName: 'main' },
    barcode: { file: 'CODE/src/protocal.c', funcName: 'DealWithUart1RX' },
    fingerprint: { file: 'CODE/src/protocal.c', funcName: 'DealWithUart1RX' },
    stepperMotor: { file: 'HardWD/UART1/UARTS1.c', funcName: 'NetDataParse' },
  }
  const fb = fallback[matchedModule]
  return {
    moduleId: matchedModule,
    file: fb.file,
    funcName: fb.funcName,
    title: `${MODULES[matchedModule].shortName} 协议分发入口`,
    summary: '查看该模块的串口收帧、CRC8 校验与命令分发主入口源码。',
    frameHex: frame.hex,
  }
}

/** 31 项实验对应的推荐真实源码入口（展示在「实验指导」面板中） */
export const EXPERIMENT_SOURCE_LINKS: Record<string, SourceAnchor[]> = {
  'lf-1': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'RFSwitch', label: 'protocal.c · RFSwitch()' },
    { moduleId: 'lf125k', file: 'CODE/src/crc.c', funcName: 'MakeCRC8', label: 'crc.c · MakeCRC8()' },
  ],
  'lf-2': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'OnceReadEM4100', label: 'protocal.c · OnceReadEM4100()' },
    { moduleId: 'lf125k', file: 'CODE/src/rfmod.c', funcName: 'ReadEM4100', label: 'rfmod.c · ReadEM4100()' },
  ],
  'lf-3': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'InitT5557NoPWD', label: 'protocal.c · InitT5557NoPWD()' },
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'InitT5557WithPWD', label: 'protocal.c · InitT5557WithPWD()' },
  ],
  'lf-4': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'WriteBlockNoPWD', label: 'protocal.c · WriteBlockNoPWD()' },
    { moduleId: 'lf125k', file: 'CODE/src/t55xx.c', funcName: 'Standard_Write_T5577', label: 't55xx.c · Standard_Write_T5577()' },
  ],
  'lf-5': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'WriteBlockWithPWD', label: 'protocal.c · WriteBlockWithPWD()' },
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'ReadBlockWithPWD', label: 'protocal.c · ReadBlockWithPWD()' },
  ],
  'lf-6': [
    { moduleId: 'lf125k', file: 'CODE/src/protocal.c', funcName: 'ConfigT5557ToEM4100', label: 'protocal.c · ConfigT5557ToEM4100()' },
  ],
  'lf-7': [
    { moduleId: 'lf125k', file: '综合实验/Form125GateApp.cs', funcName: 'updateValues', label: 'C# Form125GateApp · 门禁鉴权' },
    { moduleId: 'stepperMotor', file: 'HardWD/UART1/UARTS1.c', funcName: 'NetDataParse', label: '步进电机 · NetDataParse()' },
  ],
  'hf-1': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ConfigISOType', label: 'protocal.c · ConfigISOType()' },
    { moduleId: 'hf1356m', file: 'CODE/src/rc632.c', funcName: 'PCD_cfg_iso_type', label: 'rc632.c · PCD_cfg_iso_type()' },
  ],
  'hf-2': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'RequestA', label: 'protocal.c · RequestA()' },
    { moduleId: 'hf1356m', file: 'ISO/src/iso14443a.c', funcName: 'PCD_anticoll', label: 'iso14443a.c · PCD_anticoll()' },
  ],
  'hf-3': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'Authentication', label: 'protocal.c · Authentication()' },
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'M1Write', label: 'protocal.c · M1Write()' },
  ],
  'hf-4': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693Inventory', label: 'protocal.c · ISO15693Inventory()' },
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693GetSystemInformation', label: 'protocal.c · GetSystemInfo()' },
  ],
  'hf-5': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693WriteSM', label: 'protocal.c · 地址模式写块' },
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693WriteSMNoUID', label: 'protocal.c · 选中模式写块' },
  ],
  'hf-6': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693WriteAFI', label: 'protocal.c · ISO15693WriteAFI()' },
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'ISO15693WriteDSFID', label: 'protocal.c · ISO15693WriteDSFID()' },
  ],
  'hf-7': [
    { moduleId: 'hf1356m', file: 'CODE/src/protocal.c', funcName: 'M1Initval', label: 'protocal.c · M1Initval(0x3C)' },
    { moduleId: 'hf1356m', file: '综合实验/Form14443AEtcApp.cs', funcName: 'Pay', label: 'C# Form14443AEtcApp · 停车扣费' },
  ],
  'uhf-1': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'ReadRLMINFO', label: 'protocal.c · ReadRLMINFO()' },
    { moduleId: 'uhf900m', file: 'CODE/src/rlm200.c', funcName: 'CheckRLM', label: 'rlm200.c · CheckRLM()' },
  ],
  'uhf-2': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'WriteRLMFreq', label: 'protocal.c · WriteRLMFreq()' },
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'WriteRLMPower', label: 'protocal.c · WriteRLMPower()' },
  ],
  'uhf-3': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'ReadCircleAndStop', label: 'protocal.c · ReadCircleAndStop()' },
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'TagInfoAutoUpProcess', label: 'protocal.c · TagInfoAutoUpProcess()' },
  ],
  'uhf-4': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'LockCard', label: 'protocal.c · LockCard()' },
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'CalLockData', label: 'protocal.c · CalLockData()' },
  ],
  'uhf-5': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'WriteDataWithUII', label: 'protocal.c · WriteDataWithUII()' },
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'ReadDataNoUII', label: 'protocal.c · ReadDataNoUII()' },
  ],
  'uhf-6': [
    { moduleId: 'uhf900m', file: 'CODE/src/protocal.c', funcName: 'InOutCheck', label: 'protocal.c · InOutCheck(0x95/0x97)' },
    { moduleId: 'stepperMotor', file: 'Sensor_Api/28BYJ_48/28BYJ48.c', funcName: 'Sensor_Execute', label: '28BYJ48.c · 抬杆执行' },
  ],
  'rf24g-1': [
    { moduleId: 'rf24gReader', file: 'nRF24LE1/reader.c', funcName: 'SetReaderParameter', label: 'reader.c · SetReaderParameter()' },
    { moduleId: 'rf24gReader', file: 'STM32透传/CODE/src/protocal.c', funcName: 'DealWithUart1RX', label: 'STM32 透传端 protocal.c' },
  ],
  'rf24g-2': [
    { moduleId: 'rf24gReader', file: 'nRF24LE1/reader.c', funcName: 'UsartToRF', label: 'reader.c · UsartToRF()' },
    { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'SetTagParameter', label: 'tag.c · SetTagParameter()' },
  ],
  'rf24g-3': [
    { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'WriteTagData', label: 'tag.c · WriteTagData()' },
    { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'ReadTagData', label: 'tag.c · ReadTagData()' },
  ],
  'rf24g-4': [
    { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'LEDControl', label: 'tag.c · LEDControl()' },
    { moduleId: 'rf24gTag', file: 'nRF24LE1/tag.c', funcName: 'BEEPControl', label: 'tag.c · BEEPControl()' },
  ],
  'bc-1': [
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'ReadFWVersion', label: 'protocal.c · ReadFWVersion()' },
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'ResetDefault', label: 'protocal.c · ResetDefault()' },
  ],
  'bc-2': [
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'SetReadmode', label: 'protocal.c · SetReadmode()' },
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'SetLightStyle', label: 'protocal.c · SetLightStyle()' },
  ],
  'bc-3': [
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'SetBarcodeStyle', label: 'protocal.c · SetBarcodeStyle()' },
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'DealWithUart2RX', label: 'protocal.c · DealWithUart2RX()' },
  ],
  'bc-4': [
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'DealWithUart2RX', label: 'protocal.c · ftpay-0100 解析' },
    { moduleId: 'barcode', file: 'CODE/src/protocal.c', funcName: 'DeductionPWDCheck', label: 'protocal.c · DeductionPWDCheck()' },
  ],
  'fp-1': [
    { moduleId: 'fingerprint', file: 'CODE/src/protocal.c', funcName: 'GenModel', label: 'protocal.c · GenModel()' },
    { moduleId: 'fingerprint', file: 'CODE/src/protocal.c', funcName: 'StoreModel', label: 'protocal.c · StoreModel()' },
  ],
  'fp-2': [
    { moduleId: 'fingerprint', file: 'CODE/src/protocal.c', funcName: 'SearchFP', label: 'protocal.c · SearchFP()' },
  ],
  'fp-3': [
    { moduleId: 'fingerprint', file: 'CODE/src/protocal.c', funcName: 'SearchFP', label: 'protocal.c · SearchFP()' },
    { moduleId: 'stepperMotor', file: 'HardWD/UART1/UARTS1.c', funcName: 'NetDataParse', label: '步进电机 · NetDataParse()' },
  ],
}

export function getAllCommandMappings(): Record<ModuleId, Record<string, CommandSourceMapping>> {
  return RAW_CMD_MAPPINGS
}

const bundleCache = new Map<ModuleId, ModuleSourceBundle>()

function resolvePublicAsset(relativePath: string): string {
  const base = ((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './').replace(/\/?$/, '/')
  return `${base}${relativePath.replace(/^\/+/, '')}`
}

/** 按需懒加载模块真实源码 JSON（内存缓存，零首屏 JS 体积增加） */
export async function loadModuleSourceBundle(moduleId: ModuleId): Promise<ModuleSourceBundle> {
  const cached = bundleCache.get(moduleId)
  if (cached) return cached
  const res = await fetch(resolvePublicAsset(`real-sources/${moduleId}.json`))
  if (!res.ok) {
    throw new Error(`加载模块 ${moduleId} 真实源码包失败 (HTTP ${res.status})`)
  }
  const data = (await res.json()) as ModuleSourceBundle
  bundleCache.set(moduleId, data)
  return data
}

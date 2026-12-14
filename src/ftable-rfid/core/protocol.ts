/**
 * 无锡泛太科技 (SeaIOT-FTable-02) 物联网通用通信协议引擎
 * 依据《泛太物联网通信协议(通用协议)》FT-YF-201806-001 及《RFID射频识别技术实验指导书》实现
 */

export const FRAME_HEAD = 0xfe
export const FRAME_TAIL = 0xff

/** 通信类型 (Byte 1): BIT7..6=00 有线通信; BIT5..0: 30(0x1E)=RS232, 31(0x1F)=RS485 */
export const COMM_TYPE_RS232 = 0x1e
export const COMM_TYPE_RS485 = 0x1f

/** 指令类型 (Byte 2): 0x08 下行广播 / 0x0A 下行直接 / 0x82 上行直接 / 0x0B 下行转发(2.4G) / 0x83 上行转发(2.4G) */
export const CMD_TYPE_DOWN_BROADCAST = 0x08
export const CMD_TYPE_DOWN_DIRECT = 0x0a
export const CMD_TYPE_UP_DIRECT = 0x82
export const CMD_TYPE_DOWN_FORWARD = 0x0b
export const CMD_TYPE_UP_FORWARD = 0x83

export const HOST_ADDR: readonly [number, number, number, number] = [0x00, 0x00, 0x00, 0x00]

/** 附录 A：Dallas/Maxim CRC8 查表校验 */
export const DSCRC_TABLE = new Uint8Array([
  0, 94, 188, 226, 97, 63, 221, 131, 194, 156, 126, 32, 163, 253, 31, 65,
  157, 195, 33, 127, 252, 162, 64, 30, 95, 1, 227, 189, 62, 96, 130, 220,
  35, 125, 159, 193, 66, 28, 254, 160, 225, 191, 93, 3, 128, 222, 60, 98,
  190, 224, 2, 92, 223, 129, 99, 61, 124, 34, 192, 158, 29, 67, 161, 255,
  70, 24, 250, 164, 39, 121, 155, 197, 132, 218, 56, 102, 229, 187, 89, 7,
  219, 133, 103, 57, 186, 228, 6, 88, 25, 71, 165, 251, 120, 38, 196, 154,
  101, 59, 217, 135, 4, 90, 184, 230, 167, 249, 27, 69, 198, 152, 122, 36,
  248, 166, 68, 26, 153, 199, 37, 123, 58, 100, 134, 216, 91, 5, 231, 185,
  140, 210, 48, 110, 237, 179, 81, 15, 78, 16, 242, 172, 47, 113, 147, 205,
  17, 79, 173, 243, 112, 46, 204, 146, 211, 141, 111, 49, 178, 236, 14, 80,
  175, 241, 19, 77, 206, 144, 114, 44, 109, 51, 209, 143, 12, 82, 176, 238,
  50, 108, 142, 208, 83, 13, 239, 177, 240, 174, 76, 18, 145, 207, 45, 115,
  202, 148, 118, 40, 171, 245, 23, 73, 8, 86, 180, 234, 105, 55, 213, 139,
  87, 9, 235, 181, 54, 104, 138, 212, 149, 203, 41, 119, 244, 170, 72, 22,
  233, 183, 85, 11, 136, 214, 52, 106, 43, 117, 151, 201, 74, 20, 246, 168,
  116, 42, 200, 150, 21, 75, 169, 247, 182, 232, 10, 84, 215, 137, 107, 53,
])

export function calcCrc8(data: Uint8Array | number[]): number {
  let crc = 0
  for (let i = 0; i < data.length; i++) {
    crc = DSCRC_TABLE[(crc ^ data[i]) & 0xff]
  }
  return crc
}

export function toHexByte(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0')
}

export function bytesToHex(bytes: Uint8Array | readonly number[], sep = ' '): string {
  return Array.from(bytes, (b) => toHexByte(b)).join(sep)
}

export function hexToBytes(hex: string): number[] | null {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '')
  if (cleaned.length === 0 || cleaned.length % 2 !== 0) return null
  const out: number[] = []
  for (let i = 0; i < cleaned.length; i += 2) {
    out.push(Number.parseInt(cleaned.slice(i, i + 2), 16))
  }
  return out
}

export function uint16ToBytes(val: number): [number, number] {
  return [(val >> 8) & 0xff, val & 0xff]
}

export function bytesToUint16(bytes: number[] | Uint8Array, offset = 0): number {
  return ((bytes[offset] & 0xff) << 8) | (bytes[offset + 1] & 0xff)
}

export function uint32ToBytes(val: number): [number, number, number, number] {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff]
}

export function bytesToUint32(bytes: number[] | Uint8Array, offset = 0): number {
  return (
    (((bytes[offset] & 0xff) << 24) |
      ((bytes[offset + 1] & 0xff) << 16) |
      ((bytes[offset + 2] & 0xff) << 8) |
      (bytes[offset + 3] & 0xff)) >>>
    0
  )
}

export function asciiToBytes(text: string): number[] {
  return Array.from(text).map((ch) => ch.charCodeAt(0) & 0xff)
}

export function bytesToAscii(bytes: number[] | Uint8Array): string {
  return Array.from(bytes, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('')
}

export function addrEquals(a: readonly number[], b: readonly number[]): boolean {
  return a.length === 4 && b.length === 4 && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]
}

export interface ProtocolFrame {
  commType: number
  cmdType: number
  random: number
  localId: [number, number, number, number]
  targetId: [number, number, number, number]
  cmdCategory: number
  cmdCode: number
  payload: number[]
  crc8: number
  raw: Uint8Array
  hex: string
}

export interface BuildFrameOptions {
  commType?: number
  cmdType?: number
  random?: number
  localId?: readonly [number, number, number, number]
  targetId: readonly [number, number, number, number]
  cmdCategory: number
  cmdCode: number
  payload?: number[]
}

let seqCounter = 0x10
export function nextRandomByte(): number {
  seqCounter = ((seqCounter + 7) % 0x7e) + 1
  return seqCounter
}

export function buildFrame(opts: BuildFrameOptions): ProtocolFrame {
  const commType = opts.commType ?? COMM_TYPE_RS485
  const cmdType = opts.cmdType ?? CMD_TYPE_DOWN_DIRECT
  const random = (opts.random ?? nextRandomByte()) & 0xff
  const localId: [number, number, number, number] = [
    opts.localId?.[0] ?? 0,
    opts.localId?.[1] ?? 0,
    opts.localId?.[2] ?? 0,
    opts.localId?.[3] ?? 0,
  ]
  const targetId: [number, number, number, number] = [
    opts.targetId[0] & 0xff,
    opts.targetId[1] & 0xff,
    opts.targetId[2] & 0xff,
    opts.targetId[3] & 0xff,
  ]
  const payload = (opts.payload ?? [0x00]).map((b) => b & 0xff)

  const body = [
    commType & 0xff,
    cmdType & 0xff,
    random,
    ...localId,
    ...targetId,
    opts.cmdCategory & 0xff,
    opts.cmdCode & 0xff,
    payload.length & 0xff,
    ...payload,
  ]
  const crc8 = calcCrc8(body)
  const raw = new Uint8Array([FRAME_HEAD, ...body, crc8, FRAME_TAIL])

  return {
    commType,
    cmdType,
    random,
    localId,
    targetId,
    cmdCategory: opts.cmdCategory & 0xff,
    cmdCode: opts.cmdCode & 0xff,
    payload,
    crc8,
    raw,
    hex: bytesToHex(raw),
  }
}

export type ParseFrameResult =
  | { ok: true; frame: ProtocolFrame }
  | { ok: false; error: string; expectedCrc?: number; actualCrc?: number }

export function parseFrame(input: Uint8Array | number[] | string): ParseFrameResult {
  const bytes = typeof input === 'string' ? hexToBytes(input) : Array.from(input)
  if (!bytes || bytes.length < 17) {
    return { ok: false, error: '帧长度不足（合法泛太协议帧至少 17 字节）' }
  }
  if (bytes[0] !== FRAME_HEAD) {
    return { ok: false, error: `帧头错误：期望 0xFE，实际 0x${toHexByte(bytes[0])}` }
  }
  if (bytes[bytes.length - 1] !== FRAME_TAIL) {
    return { ok: false, error: `帧尾错误：期望 0xFF，实际 0x${toHexByte(bytes[bytes.length - 1])}` }
  }
  const payloadLen = bytes[14]
  const expectedTotal = 15 + payloadLen + 2
  if (bytes.length !== expectedTotal) {
    return {
      ok: false,
      error: `参数长度与总帧长不匹配：参数长度声明 ${payloadLen} 字节，期望总长 ${expectedTotal}，实际 ${bytes.length}`,
    }
  }
  const body = bytes.slice(1, bytes.length - 2)
  const expectedCrc = calcCrc8(body)
  const actualCrc = bytes[bytes.length - 2]
  if (expectedCrc !== actualCrc) {
    return {
      ok: false,
      error: `CRC8 校验失败：计算值 0x${toHexByte(expectedCrc)}，帧内值 0x${toHexByte(actualCrc)}`,
      expectedCrc,
      actualCrc,
    }
  }
  const raw = new Uint8Array(bytes)
  return {
    ok: true,
    frame: {
      commType: bytes[1],
      cmdType: bytes[2],
      random: bytes[3],
      localId: [bytes[4], bytes[5], bytes[6], bytes[7]],
      targetId: [bytes[8], bytes[9], bytes[10], bytes[11]],
      cmdCategory: bytes[12],
      cmdCode: bytes[13],
      payload: bytes.slice(15, 15 + payloadLen),
      crc8: actualCrc,
      raw,
      hex: bytesToHex(raw),
    },
  }
}

/** 完整命令字典（覆盖自动识别 0x0C 全系列 + 执行器/蜂鸣器/LED 0x06 系列） */
export const COMMAND_NAMES: Record<string, string> = {
  // 公共与 125K / 900M 寻卡
  '0C:17': '串口通信测试（请求）',
  '0C:18': '串口通信测试（响应）',
  '0C:19': '射频天线开关控制（请求）',
  '0C:1A': '射频天线开关控制（响应）',
  '0C:01': '单次寻卡 / 获取卡号（请求）',
  '0C:02': '单次寻卡 / 获取卡号（响应）',
  '0C:03': '900M 自动循环寻卡设置（请求）',
  '0C:04': '900M 自动循环寻卡设置（响应）',
  '0C:05': '125K T5557 卡初始化（请求）',
  '0C:06': '125K T5557 卡初始化（响应）',
  '0C:07': '125K 密码连续写多块（请求）',
  '0C:08': '125K 密码连续写多块（响应）',
  '0C:09': '125K 密码连续读多块（请求）',
  '0C:0A': '125K 密码连续读多块（响应）',
  '0C:0B': '125K 常规连续写多块（请求）',
  '0C:0C': '125K 常规连续写多块（响应）',
  '0C:0D': '125K 常规连续读多块（请求）',
  '0C:0E': '125K 常规连续读多块（响应）',
  '0C:11': '125K 新卡配置写入（请求）',
  '0C:12': '125K 新卡配置写入（响应）',
  '0C:13': '125K 配置读块密钥/加密初始化（请求）',
  '0C:14': '125K 配置读块密钥/加密初始化（响应）',
  '0C:15': '125K 读块密钥消除/解密初始化（请求）',
  '0C:16': '125K 读块密钥消除/解密初始化（响应）',

  // 13.56M 高频（14443A & 15693）
  '0C:99': '13.56M 配置高频协议类型（请求）',
  '0C:9A': '13.56M 配置高频协议类型（响应）',
  '0C:B9': '14443A 寻卡类型（请求）',
  '0C:BA': '14443A 寻卡类型（响应）',
  '0C:BB': '14443A 防碰撞读卡（请求）',
  '0C:BC': '14443A 防碰撞读卡（响应）',
  '0C:BD': '14443A 选中卡片（请求）',
  '0C:BE': '14443A 选中卡片（响应）',
  '0C:C1': '14443A 休眠卡片（请求）',
  '0C:C2': '14443A 休眠卡片（响应）',
  '0C:D3': '14443A 一键激活（请求）',
  '0C:D4': '14443A 一键激活（响应）',
  '0C:C3': '14443A 密钥验证（请求）',
  '0C:C4': '14443A 密钥验证（响应）',
  '0C:C5': '14443A 写块数据（请求）',
  '0C:C6': '14443A 写块数据（响应）',
  '0C:C7': '14443A 读块数据（请求）',
  '0C:C8': '14443A 读块数据（响应）',
  '0C:C9': '14443A 初始化钱包（请求）',
  '0C:CA': '14443A 初始化钱包（响应）',
  '0C:CB': '14443A 钱包充值（请求）',
  '0C:CC': '14443A 钱包充值（响应）',
  '0C:CD': '14443A 查询钱包余额（请求）',
  '0C:CE': '14443A 查询钱包余额（响应）',
  '0C:D1': '14443A 钱包扣款（请求）',
  '0C:D2': '14443A 钱包扣款（响应）',
  '0C:9B': '15693 扫描清点（请求）',
  '0C:9C': '15693 扫描清点（响应）',
  '0C:9D': '15693 卡片静默（请求）',
  '0C:9E': '15693 卡片静默（响应）',
  '0C:A1': '15693 选中卡片（请求）',
  '0C:A2': '15693 选中卡片（响应）',
  '0C:A3': '15693 退出选中（请求）',
  '0C:A4': '15693 退出选中（响应）',
  '0C:A5': '15693 获取卡信息（请求）',
  '0C:A6': '15693 获取卡信息（响应）',
  '0C:A7': '15693 写块·地址模式（请求）',
  '0C:A8': '15693 写块·地址模式（响应）',
  '0C:A9': '15693 读块·地址模式（请求）',
  '0C:AA': '15693 读块·地址模式（响应）',
  '0C:AB': '15693 写块·选中模式（请求）',
  '0C:AC': '15693 写块·选中模式（响应）',
  '0C:AD': '15693 读块·选中模式（请求）',
  '0C:AE': '15693 读块·选中模式（响应）',
  '0C:B1': '15693 写AFI·地址模式（请求）',
  '0C:B2': '15693 写AFI·地址模式（响应）',
  '0C:B3': '15693 写AFI·选中模式（请求）',
  '0C:B4': '15693 写AFI·选中模式（响应）',
  '0C:B5': '15693 写DSFID·地址模式（请求）',
  '0C:B6': '15693 写DSFID·地址模式（响应）',
  '0C:B7': '15693 写DSFID·选中模式（请求）',
  '0C:B8': '15693 写DSFID·选中模式（响应）',

  // 900M 超高频
  '0C:27': '900M 获取阅读器信息（请求）',
  '0C:28': '900M 获取阅读器信息（响应）',
  '0C:2B': '900M 自动寻卡主动上传（上行）',
  '0C:2C': '900M 自动寻卡上传确认（ACK）',
  '0C:2D': '900M 指定UID密码写多块（请求）',
  '0C:2E': '900M 指定UID密码写多块（响应）',
  '0C:31': '900M 指定UID密码读多块（请求）',
  '0C:32': '900M 指定UID密码读多块（响应）',
  '0C:35': '900M 锁定标签存储区（请求）',
  '0C:36': '900M 锁定标签存储区（响应）',
  '0C:37': '900M 解锁标签存储区（请求）',
  '0C:38': '900M 解锁标签存储区（响应）',
  '0C:39': '900M 设置发射功率（请求）',
  '0C:3A': '900M 设置发射功率（响应）',
  '0C:3B': '900M 读取发射功率（请求）',
  '0C:3C': '900M 读取发射功率（响应）',
  '0C:3D': '900M 设置工作频段（请求）',
  '0C:3E': '900M 设置工作频段（响应）',
  '0C:41': '900M 读取工作频段（请求）',
  '0C:42': '900M 读取工作频段（响应）',
  '0C:89': '900M 不指定UID写多块（请求）',
  '0C:8A': '900M 不指定UID写多块（响应）',
  '0C:8B': '900M 不指定UID读多块（请求）',
  '0C:8C': '900M 不指定UID读多块（响应）',
  '0C:95': '900M ETC 出入口启动（请求）',
  '0C:96': '900M ETC 出入口启动（响应）',
  '0C:97': '900M ETC 位置信息上传（上行）',
  '0C:98': '900M ETC 位置信息确认（ACK）',

  // 2.4G 微波有源识别
  '0C:43': '2.4G 设置阅读器参数（请求）',
  '0C:44': '2.4G 设置阅读器参数（响应）',
  '0C:45': '2.4G 读取阅读器参数（请求）',
  '0C:46': '2.4G 读取阅读器参数（响应）',
  '0C:47': '2.4G 重启阅读器（请求）',
  '0C:48': '2.4G 重启阅读器（响应）',
  '0C:49': '2.4G 设置有源标签参数（请求）',
  '0C:4A': '2.4G 设置有源标签参数（响应）',
  '0C:4B': '2.4G 读取有源标签参数（请求）',
  '0C:4C': '2.4G 读取有源标签参数（响应）',
  '0C:4D': '2.4G 搜索有源标签（请求）',
  '0C:4E': '2.4G 搜索有源标签（响应）',
  '0C:51': '2.4G 读取标签存储区（请求）',
  '0C:52': '2.4G 读取标签存储区（响应）',
  '0C:53': '2.4G 写入标签存储区（请求）',
  '0C:54': '2.4G 写入标签存储区（响应）',
  '0C:55': '2.4G 重启有源标签（请求）',
  '0C:56': '2.4G 重启有源标签（响应）',

  // 智能条码识别
  '0C:71': '条码 读取固件版本（请求）',
  '0C:72': '条码 读取固件版本（响应）',
  '0C:73': '条码 设置识读模式（请求）',
  '0C:74': '条码 设置识读模式（响应）',
  '0C:75': '条码 设置持续识读间隔（请求）',
  '0C:76': '条码 设置持续识读间隔（响应）',
  '0C:77': '条码 补光照明设置（请求）',
  '0C:78': '条码 补光照明设置（响应）',
  '0C:79': '条码 码制识读使能/禁止（请求）',
  '0C:7A': '条码 码制识读使能/禁止（响应）',
  '0C:7B': '条码 账户充值（请求）',
  '0C:7C': '条码 账户充值（响应）',
  '0C:7D': '条码 扣费金额上传（上行）',
  '0C:7E': '条码 扣费金额确认（ACK）',
  '0C:81': '条码 启动付款（请求）',
  '0C:82': '条码 启动付款（响应）',
  '0C:83': '条码 下发支付密码（请求）',
  '0C:84': '条码 下发支付密码（响应）',
  '0C:87': '条码 恢复出厂设置（请求）',
  '0C:88': '条码 恢复出厂设置（响应）',
  '0C:8D': '条码/二维码 扫码数据上传（上行）',
  '0C:8E': '条码/二维码 扫码数据确认（ACK）',
  '0C:91': '条码 查询余额（请求）',
  '0C:92': '条码 查询余额（响应）',

  // 智能指纹识别
  '0C:57': '指纹 录入图像（请求）',
  '0C:58': '指纹 录入图像（响应）',
  '0C:59': '指纹 图像生成特征（请求）',
  '0C:5A': '指纹 图像生成特征（响应）',
  '0C:5D': '指纹 搜索比对（请求）',
  '0C:5E': '指纹 搜索比对（响应）',
  '0C:61': '指纹 特征合并生成模板（请求）',
  '0C:62': '指纹 特征合并生成模板（响应）',
  '0C:63': '指纹 存储模板（请求）',
  '0C:64': '指纹 存储模板（响应）',
  '0C:69': '指纹 删除指定模板（请求）',
  '0C:6A': '指纹 删除指定模板（响应）',
  '0C:6D': '指纹 清空指纹库（请求）',
  '0C:6E': '指纹 清空指纹库（响应）',

  // 控制执行类 0x06（LED / 蜂鸣器 / 步进电机 / PWM舵机 / 开关 / 报警 / 显示）
  '06:03': '工业继电器控制（请求）',
  '06:04': '工业继电器控制（响应）',
  '06:25': '减速直流电机控制（请求）',
  '06:26': '减速直流电机控制（响应）',
  '06:2B': '直流风扇开关控制（请求）',
  '06:2C': '直流风扇开关控制（响应）',
  '06:2D': '蜂鸣器控制（请求）',
  '06:2E': '蜂鸣器控制（响应）',
  '06:31': '发光二极管 LED 控制（请求）',
  '06:32': '发光二极管 LED 控制（响应）',
  '06:4D': '电磁铁 / 电插锁控制（请求）',
  '06:4E': '电磁铁 / 电插锁控制（响应）',
  '06:51': 'PWM 舵机角度控制·道闸/机械臂（请求）',
  '06:52': 'PWM 舵机角度控制·道闸/机械臂（响应）',
  '06:55': '双位数码管显示控制（请求）',
  '06:56': '双位数码管显示控制（响应）',
  '06:57': 'OLED 屏幕文本下发（请求）',
  '06:58': 'OLED 屏幕文本下发（响应）',
  '06:59': '步进电机控制·门禁/道闸/门锁（请求）',
  '06:5A': '步进电机控制·门禁/道闸/门锁（响应）',
  '06:5B': '声光报警器控制（请求）',
  '06:5C': '声光报警器控制（响应）',
  '04:26': 'HC-SR04 超声波测距（上报）',
}

export function getCommandName(
  cat: number,
  code: number,
  extraNames?: Record<string, string>,
): string {
  const key = `${toHexByte(cat)}:${toHexByte(code)}`
  return (
    extraNames?.[key] ??
    COMMAND_NAMES[key] ??
    `自定义/扩展指令 (0x${toHexByte(cat)} 0x${toHexByte(code)})`
  )
}

export interface FrameSegment {
  label: string
  bytesHex: string
  meaning: string
  tone: 'head' | 'comm' | 'meta' | 'addr' | 'cmd' | 'payload' | 'crc'
}

export interface AnnotateFrameOptions {
  extraCommandNames?: Record<string, string>
  extraAddressNames?: Record<string, string>
  payloadSummary?: (frame: ProtocolFrame) => string | undefined
}

export function annotateFrame(frame: ProtocolFrame, options?: AnnotateFrameOptions): FrameSegment[] {
  const commLabel =
    frame.commType === COMM_TYPE_RS485
      ? '有线 RS485 (0x1F)'
      : frame.commType === COMM_TYPE_RS232
        ? '有线 RS232 (0x1E)'
        : `通信类型 0x${toHexByte(frame.commType)}`

  const cmdTypeLabel =
    frame.cmdType === CMD_TYPE_DOWN_BROADCAST
      ? '下行·广播指令 (0x08)'
      : frame.cmdType === CMD_TYPE_DOWN_DIRECT
        ? '下行·直接控制 (0x0A)'
        : frame.cmdType === CMD_TYPE_UP_DIRECT
          ? '上行·直接响应 (0x82)'
          : frame.cmdType === CMD_TYPE_DOWN_FORWARD
            ? '下行·串口转发/无线 (0x0B)'
            : frame.cmdType === CMD_TYPE_UP_FORWARD
              ? '上行·串口转发/无线 (0x83)'
              : `指令类型 0x${toHexByte(frame.cmdType)}`

  return [
    { label: '帧头', bytesHex: 'FE', meaning: '协议起始标志 0xFE', tone: 'head' },
    { label: '通信类型', bytesHex: toHexByte(frame.commType), meaning: commLabel, tone: 'comm' },
    { label: '指令类型', bytesHex: toHexByte(frame.cmdType), meaning: cmdTypeLabel, tone: 'meta' },
    { label: '随机数', bytesHex: toHexByte(frame.random), meaning: `帧匹配序号 #${frame.random}`, tone: 'meta' },
    {
      label: '本地ID',
      bytesHex: bytesToHex(frame.localId),
      meaning: addrEquals(frame.localId, HOST_ADDR)
        ? 'PC 上位机 (00 00 00 00)'
        : describeAddress(frame.localId, options?.extraAddressNames),
      tone: 'addr',
    },
    {
      label: '目标ID',
      bytesHex: bytesToHex(frame.targetId),
      meaning: addrEquals(frame.targetId, HOST_ADDR)
        ? 'PC 上位机 (00 00 00 00)'
        : describeAddress(frame.targetId, options?.extraAddressNames),
      tone: 'addr',
    },
    {
      label: '指令码',
      bytesHex: `${toHexByte(frame.cmdCategory)} ${toHexByte(frame.cmdCode)}`,
      meaning: getCommandName(frame.cmdCategory, frame.cmdCode, options?.extraCommandNames),
      tone: 'cmd',
    },
    {
      label: '参数长度',
      bytesHex: toHexByte(frame.payload.length),
      meaning: `${frame.payload.length} 字节`,
      tone: 'meta',
    },
    {
      label: '参数内容',
      bytesHex: bytesToHex(frame.payload),
      meaning:
        options?.payloadSummary?.(frame) ??
        (frame.payload.length ? `HEX 载荷 (${frame.payload.length}B)` : '无参数'),
      tone: 'payload',
    },
    {
      label: 'CRC8校验',
      bytesHex: toHexByte(frame.crc8),
      meaning: 'Dallas/Maxim CRC8 校验通过',
      tone: 'crc',
    },
    { label: '帧尾', bytesHex: 'FF', meaning: '协议结束标志 0xFF', tone: 'head' },
  ]
}

export function describeAddress(
  addr: readonly number[],
  extraNames?: Record<string, string>,
): string {
  const hex = bytesToHex(addr)
  if (extraNames?.[hex]) return extraNames[hex]
  const map: Record<string, string> = {
    '00 00 01 00': '1号箱 · ZigBee 协调器 (01:00)',
    '00 00 01 02': '1号箱 · ZigBee 路由节点 R2 (01:02)',
    '00 00 01 03': '1号箱 · ZigBee 终端节点 E2 (01:03)',
    '00 00 01 04': '1号箱 · ZigBee 声光执行 E3 (01:04)',
    '00 00 02 01': '2号箱 · 环境传感器大板 (02:01)',
    '00 00 02 02': '2号箱 · 探测类传感器模块 (02:02)',
    '00 00 02 03': '2号箱 · 磁类传感器模块 (02:03)',
    '00 00 02 04': '2号箱 · 开关控制模块 (02:04)',
    '00 00 02 05': '2号箱 · I/O 交互与报警模块 (02:05)',
    '00 00 02 06': '2号箱 · 显示与电参扩展板 (02:06)',
    '00 00 02 09': '2号箱 · 识别语音传感器模块 (02:09)',
    '00 00 02 0A': '2号箱 · 物理传感器模块 (02:0A)',
    '00 00 02 0B': '2号箱 · STM32 执行器驱动模块 (02:0B)',
    '00 00 02 11': '1&2号箱 · CC2530 传感模块 I (02:11)',
    '00 00 02 12': '1&2号箱 · CC2530 传感模块 II (02:12)',
    '00 00 03 01': '3号箱 · 125K 低频模块 (03:01)',
    '00 00 03 02': '3号箱 · 13.56M 高频模块 (03:02)',
    '00 00 03 03': '3号箱 · 900M 超高频模块 (03:03)',
    '00 00 03 04': '3号箱 · 2.4G 有源阅读器 (03:04)',
    '00 00 03 05': '3号箱 · 智能指纹识别模块 (03:05)',
    '00 00 03 06': '3号箱 · 智能条码识别模块 (03:06)',
  }
  return map[hex] ?? `设备地址 ${hex}`
}

/**
 * 125K 实验 1.6：将厂商码（2位十进制）与 8~10位卡号（十进制）按 EM4100 64-bit 偶校验帧格式编码为 8 字节新卡配置
 * 结构：9个 '1' 同步头 + 10组 (4bit数据 + 1bit行偶校验) + 4bit列偶校验 + 1bit '0' 结束位 = 64 bits (8 bytes)
 */
export function encodeEm4100ConfigBytes(vendorDec: number, cardNumberDec: number): number[] {
  const vendor = Math.max(0, Math.min(255, Math.floor(vendorDec)))
  const card = Math.max(0, Math.min(0xffffffff, Math.floor(cardNumberDec)))
  const nibbles: number[] = [
    (vendor >> 4) & 0xf,
    vendor & 0xf,
    (card >>> 28) & 0xf,
    (card >>> 24) & 0xf,
    (card >>> 20) & 0xf,
    (card >>> 16) & 0xf,
    (card >>> 12) & 0xf,
    (card >>> 8) & 0xf,
    (card >>> 4) & 0xf,
    card & 0xf,
  ]

  const bits: number[] = [1, 1, 1, 1, 1, 1, 1, 1, 1]
  const colParity = [0, 0, 0, 0]
  for (const nib of nibbles) {
    let rowP = 0
    for (let b = 3; b >= 0; b--) {
      const bit = (nib >> b) & 1
      bits.push(bit)
      rowP ^= bit
      colParity[3 - b] ^= bit
    }
    bits.push(rowP)
  }
  bits.push(colParity[0], colParity[1], colParity[2], colParity[3], 0)

  const out: number[] = []
  for (let byteIdx = 0; byteIdx < 8; byteIdx++) {
    let v = 0
    for (let bitIdx = 0; bitIdx < 8; bitIdx++) {
      v = (v << 1) | bits[byteIdx * 8 + bitIdx]
    }
    out.push(v)
  }
  return out
}

/** 解码 EM4100 64-bit 配置字节回 10位十进制卡号字符串 */
export function decodeEm4100ConfigBytes(configBytes: number[]): string | null {
  if (configBytes.length !== 8) return null
  const bits: number[] = []
  for (const b of configBytes) {
    for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1)
  }
  // 校验前 9 位同步头均为 1
  for (let i = 0; i < 9; i++) {
    if (bits[i] !== 1) return null
  }
  const nibbles: number[] = []
  for (let r = 0; r < 10; r++) {
    const base = 9 + r * 5
    const n = (bits[base] << 3) | (bits[base + 1] << 2) | (bits[base + 2] << 1) | bits[base + 3]
    nibbles.push(n)
  }
  const cardVal =
    (((nibbles[2] << 28) |
      (nibbles[3] << 24) |
      (nibbles[4] << 20) |
      (nibbles[5] << 16) |
      (nibbles[6] << 12) |
      (nibbles[7] << 8) |
      (nibbles[8] << 4) |
      nibbles[9]) >>>
      0)
  return cardVal.toString(10).padStart(10, '0')
}

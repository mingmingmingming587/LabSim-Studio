/**
 * 1号实验箱（ZigBee）三协议组帧与字节级解剖引擎：
 * 1. TI Z-Sensor Monitor 15B 拓扑二进制帧 (FE 0A 46 87 ... calcFCS)
 * 2. ZStack V2.4 透明传输帧 (0xCC..0xDD 配置 & 0xFD/0xFA 传感器上报 + 补码 + 8B IEEE)
 * 3. 泛太 0x06 0x5B 声光无线控制帧（直接复用 RFID/ftable-rfid 的 CRC8 泛太帧编解码）
 */
import {
  annotateFrame,
  buildFrame,
  bytesToHex,
  hexToBytes,
  parseFrame,
  toHexByte,
  type FrameSegment,
} from '../../ftable-rfid/core/protocol.ts'

export { buildFrame, parseFrame, bytesToHex, hexToBytes, toHexByte }
export type { FrameSegment }

const ZB_EXTRA_CMDS: Record<string, string> = {
  '06:5B': 'ZigBee 无线声光报警控制（请求）',
  '06:5C': 'ZigBee 无线声光报警控制（响应）',
  '04:02': 'ZigBee SHT10 温度上报 (0x04 0x02)',
  '04:1C': 'ZigBee SHT10 湿度上报 (0x04 0x1C)',
}

const ZB_EXTRA_ADDRS: Record<string, string> = {
  '00 00 01 00': 'ZigBee 协调器 (01:00)',
  '00 00 02 11': 'CC2530 传感模块I (02:11)',
  '00 00 02 12': 'CC2530 传感模块II (02:12)',
}

/** TI SampleApp.c calcFCS(): XOR bytes from index 1..len-1 */
export function calcTiFcs(bytes: readonly number[]): number {
  let xor = 0
  for (const b of bytes) xor ^= b & 0xff
  return xor & 0xff
}

export interface ZSensorFrame {
  srcAddr: number
  tempC: number
  parentAddr: number
  fcs: number
  bytes: number[]
  hex: string
}

/** 构造实验4 SampleApp.c 中 15 字节 Z-Sensor Monitor 上报帧 */
export function buildZSensorFrame(
  srcAddr: number,
  tempC: number,
  parentAddr: number,
): ZSensorFrame {
  const sL = srcAddr & 0xff
  const sH = (srcAddr >> 8) & 0xff
  const pL = parentAddr & 0xff
  const pH = (parentAddr >> 8) & 0xff
  const tempByte = Math.max(0, Math.min(99, Math.round(tempC))) & 0xff
  const body13 = [0x0a, 0x46, 0x87, sL, sH, 0x02, 0x00, 0x04, 0x00, tempByte, 0x02, pL, pH]
  const fcs = calcTiFcs(body13)
  const bytes = [0xfe, ...body13, fcs]
  return { srcAddr, tempC: tempByte, parentAddr, fcs, bytes, hex: bytesToHex(bytes) }
}

/** V2.4 透明传输传感器帧 (0xFD + Len + ParentBE + OrigBE + TypeChar + Val + Checksum + 8B IEEE) */
export function buildTransparentSensorFrame(opts: {
  parentAddr: number
  origAddr: number
  typeChar: string
  dataBytes: number[]
  ieeeHex: string
}): { bytes: number[]; hex: string } {
  const typeCode = opts.typeChar.charCodeAt(0) & 0xff
  const checkTarget = [typeCode, ...opts.dataBytes.map((b) => b & 0xff)]
  const sum = checkTarget.reduce((s, b) => (s + b) & 0xff, 0)
  // 官方文档备注：校验和=((类型+数值)的补码) -> ((~sum + 1) & 0xFF)
  const checksum = ((~sum + 1) & 0xff) >>> 0
  const ieeeBytes =
    hexToBytes(opts.ieeeHex.replace(/:/g, ' '))?.slice(0, 8) ??
    [0x00, 0x12, 0x4b, 0x00, 0x01, 0x00, 0x02, 0x11]
  while (ieeeBytes.length < 8) ieeeBytes.push(0)

  const payloadLen = 1 + opts.dataBytes.length + 1 // Type + Value + Checksum
  const bytes = [
    0xfd,
    payloadLen & 0xff,
    (opts.parentAddr >> 8) & 0xff,
    opts.parentAddr & 0xff,
    (opts.origAddr >> 8) & 0xff,
    opts.origAddr & 0xff,
    typeCode,
    ...opts.dataBytes.map((b) => b & 0xff),
    checksum,
    ...ieeeBytes,
  ]
  return { bytes, hex: bytesToHex(bytes) }
}

export function buildTransparentQueryConfig(): number[] {
  return [0xcc, 0xbb, 0xbb, 0xdd]
}

export function buildTransparentConfigResp(channel: number, panId: number): number[] {
  return [0xcc, channel & 0xff, 0xbb, (panId >> 8) & 0xff, panId & 0xff, 0xdd]
}

export function buildTransparentSetConfig(channel: number, panId: number): number[] {
  return [0xcc, 0xaa, 0xbb, channel & 0xff, (panId >> 8) & 0xff, panId & 0xff, 0xdd]
}

export type DissectedZbPacket =
  | { ok: true; protocolName: string; segments: FrameSegment[] }
  | { ok: false; error: string }

/** 智能多协议解码器：自动分辨 Z-Sensor 15B、V2.4 透明帧 (CC/FD/FA) 及泛太 CRC8 控制帧 */
export function dissectZigbeeHex(input: string): DissectedZbPacket {
  const bytes = hexToBytes(input)
  if (!bytes || bytes.length < 4) {
    return { ok: false, error: 'HEX 长度不足，至少需要 4 字节。' }
  }

  // 1. Z-Sensor Monitor 15B 帧 (FE 0A 46 87 ... FCS)
  if (bytes[0] === 0xfe && bytes.length === 15 && bytes[2] === 0x46 && bytes[3] === 0x87) {
    const expectedFcs = calcTiFcs(bytes.slice(1, 14))
    const actualFcs = bytes[14]
    if (expectedFcs !== actualFcs) {
      return {
        ok: false,
        error: `TI Z-Sensor FCS 校验失败：计算 0x${toHexByte(expectedFcs)}，实际 0x${toHexByte(actualFcs)}`,
      }
    }
    const src = (bytes[5] << 8) | bytes[4]
    const parent = (bytes[13] << 8) | bytes[12]
    return {
      ok: true,
      protocolName: 'TI Z-Sensor Monitor 15B 拓扑帧',
      segments: [
        { label: 'SOF', bytesHex: 'FE', meaning: 'MT UART Start of Frame', tone: 'head' },
        { label: 'LEN/CMD', bytesHex: bytesToHex(bytes.slice(1, 4)), meaning: 'ZB_RECEIVE_DATA_INDICATION (10B)', tone: 'cmd' },
        { label: '源短地址 LE', bytesHex: bytesToHex(bytes.slice(4, 6)), meaning: `0x${src.toString(16).toUpperCase().padStart(4, '0')}`, tone: 'addr' },
        { label: 'Cluster/Cap', bytesHex: bytesToHex(bytes.slice(6, 10)), meaning: 'Sensor Cluster 0x0002 / 4B', tone: 'meta' },
        { label: '温度 & 状态', bytesHex: bytesToHex(bytes.slice(10, 12)), meaning: `温度 ${bytes[10]} °C`, tone: 'payload' },
        { label: '父节点 LE', bytesHex: bytesToHex(bytes.slice(12, 14)), meaning: `Parent 0x${parent.toString(16).toUpperCase().padStart(4, '0')}`, tone: 'addr' },
        { label: 'calcFCS', bytesHex: toHexByte(actualFcs), meaning: 'XOR 校验通过', tone: 'crc' },
      ],
    }
  }

  // 2. 泛太 CRC8 帧 (FE 1E/1F ... FF)
  if (bytes[0] === 0xfe && bytes[bytes.length - 1] === 0xff) {
    const parsed = parseFrame(bytes)
    if (!parsed.ok) return { ok: false, error: parsed.error }
    return {
      ok: true,
      protocolName: '泛太通用控制帧 (CRC8)',
      segments: annotateFrame(parsed.frame, {
        extraCommandNames: ZB_EXTRA_CMDS,
        extraAddressNames: ZB_EXTRA_ADDRS,
        payloadSummary: (f) => {
          if (f.cmdCategory === 0x06 && f.cmdCode === 0x5b) {
            return f.payload[0] === 0x01 ? '开启终端声光报警 (Cmd=0x01)' : '关闭终端声光报警 (Cmd=0x02)'
          }
          return undefined
        },
      }),
    }
  }

  // 3. V2.45155 0xCC..0xDD 配置指令
  if (bytes[0] === 0xcc && bytes[bytes.length - 1] === 0xdd) {
    return {
      ok: true,
      protocolName: 'ZStack V2.4 无线配置帧 (0xCC..0xDD)',
      segments: [
        { label: '配置头', bytesHex: 'CC', meaning: 'V2.4 配置/查询前导字节', tone: 'head' },
        { label: '操作子帧', bytesHex: bytesToHex(bytes.slice(1, bytes.length - 1)), meaning: bytes[1] === 0xbb && bytes[2] === 0xbb ? '读取信道与 PAN_ID 请求' : '信道/PAN_ID 或入网控制指令', tone: 'cmd' },
        { label: '配置尾', bytesHex: 'DD', meaning: '配置帧结束符 0xDD', tone: 'head' },
      ],
    }
  }

  // 4. V2.45155 0xFD/0xFA 传感器透明传输帧
  if ((bytes[0] === 0xfd || bytes[0] === 0xfa) && bytes.length >= 16) {
    const parent = (bytes[2] << 8) | bytes[3]
    const orig = (bytes[4] << 8) | bytes[5]
    const typeChar = String.fromCharCode(bytes[6])
    const ieeeStart = bytes.length - 8
    const dataSlice = bytes.slice(7, ieeeStart - 1)
    const csum = bytes[ieeeStart - 1]
    return {
      ok: true,
      protocolName: 'ZStack V2.4 透明传输传感帧 (+8B IEEE)',
      segments: [
        { label: '帧头', bytesHex: toHexByte(bytes[0]), meaning: 'E→C 透明上传标志', tone: 'head' },
        { label: '有效长度', bytesHex: toHexByte(bytes[1]), meaning: `${bytes[1]}B (类型+数据+校验)`, tone: 'meta' },
        { label: '父短地址', bytesHex: bytesToHex(bytes.slice(2, 4)), meaning: `0x${parent.toString(16).toUpperCase().padStart(4, '0')}`, tone: 'addr' },
        { label: '源短地址', bytesHex: bytesToHex(bytes.slice(4, 6)), meaning: `0x${orig.toString(16).toUpperCase().padStart(4, '0')}`, tone: 'addr' },
        { label: '传感类型', bytesHex: toHexByte(bytes[6]), meaning: `ASCII '${typeChar}'`, tone: 'cmd' },
        { label: '传感载荷', bytesHex: bytesToHex(dataSlice), meaning: `原始采集值 (${dataSlice.length}B)`, tone: 'payload' },
        { label: '补码校验', bytesHex: toHexByte(csum), meaning: '2s complement checksum', tone: 'crc' },
        { label: 'IEEE 扩展地址', bytesHex: bytesToHex(bytes.slice(ieeeStart)), meaning: '8 字节 IEEE 长地址 (V2.4)', tone: 'addr' },
      ],
    }
  }

  return { ok: false, error: '未识别的 ZigBee 帧格式（请检查帧头 FE / CC / FD 或校验和）。' }
}

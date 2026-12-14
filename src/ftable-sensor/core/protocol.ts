/**
 * 2号实验箱（传感器与执行器）泛太协议全量命令字典与字节级载荷解剖器
 * 直接复用 ftable-rfid/core/protocol.ts 中的 buildFrame / parseFrame / calcCrc8 / annotateFrame
 */
import {
  annotateFrame,
  buildFrame,
  bytesToHex,
  calcCrc8,
  hexToBytes,
  parseFrame,
  toHexByte,
  type FrameSegment,
  type ProtocolFrame,
} from '../../ftable-rfid/core/protocol.ts'

export { buildFrame, parseFrame, bytesToHex, calcCrc8, hexToBytes, toHexByte }
export type { FrameSegment, ProtocolFrame }

export const SENSOR_COMMAND_NAMES: Record<string, string> = {
  // 0x04 采集类
  '04:01': '温度采集请求 (SHT10)',
  '04:02': '温度采集上报 (0.1°C×10 2B)',
  '04:07': '光敏传感请求 (GM5516)',
  '04:08': '光敏传感上报 (1B 等级)',
  '04:13': '电流量传感请求',
  '04:14': '电流量传感上报 (2B 大端 mA)',
  '04:17': '霍尔磁场传感请求',
  '04:18': '霍尔磁场传感上报 (2B ADC)',
  '04:19': '声音检测传感请求',
  '04:1A': '声音检测上报 (2B mV + NoiseFlag)',
  '04:1B': '湿度采集请求 (SHT10)',
  '04:1C': '湿度采集上报 (0.1%RH×10 2B)',
  '04:21': '红外反射传感请求',
  '04:22': '红外反射状态上报 (0/1)',
  '04:25': '超声波测距请求',
  '04:26': '超声波测距上报 (1B cm)',
  '04:27': '振动传感请求',
  '04:28': '振动状态上报 (0/1)',
  '04:29': '人体红外 PIR 请求',
  '04:2A': '人体红外 PIR 上报 (0/1)',
  '04:2B': '结露/雨露传感请求',
  '04:2C': '结露/雨露传感上报 (1B)',
  '04:35': 'PM2.5 粉尘传感请求',
  '04:36': 'PM2.5 粉尘上报 (2B ug/m³)',
  '04:3B': '电压采集请求',
  '04:3C': '电压采集上报 (整数1B + 小数1B V)',
  '04:47': '光照度传感请求 (TSL2581)',
  '04:48': '光照度传感上报 (2B Lux/10)',
  '04:4B': '红外对射传感请求',
  '04:4C': '红外对射状态上报 (遮断 0/1)',
  '04:5B': '称重传感请求 (HX712)',
  '04:5C': '称重传感上报 (2B 克重 g)',
  '04:69': '紫外线传感请求 (SI1145)',
  '04:6A': '紫外线指数上报 (2B UVI×10)',
  '04:6D': '干簧管传感请求',
  '04:6E': '干簧管磁吸合上报',
  '04:71': '九轴姿态传感请求 (MPU9250)',
  '04:72': '九轴数据上报 (Sub 01/02/03/05)',
  '04:77': '颜色识别传感请求 (TCS3200)',
  '04:78': '颜色 RGB 上报 (3B R/G/B)',
  '04:79': '4×4 矩阵键盘请求',
  '04:7A': '4×4 矩阵键值上报 (0~15)',
  '04:7B': 'TTP229L 触控按键请求',
  '04:7C': 'TTP229L 触控按键上报 (0~7)',
  '04:7D': 'MQ-135 空气质量数字量请求',
  '04:7E': 'MQ-135 空气质量上报 (0良好/1超标)',

  // 0x06 控制执行类
  '06:03': '继电器控制请求 (01吸合/02断开)',
  '06:04': '继电器控制应答 (位掩码状态)',
  '06:25': '减速直流电机控制请求 (01正/02反/03停)',
  '06:26': '减速直流电机控制应答',
  '06:29': '8×8 LED 点阵控制请求 (12B图案)',
  '06:2A': '8×8 LED 点阵控制应答',
  '06:2B': '直流风扇控制请求 (01开/02关)',
  '06:2C': '直流风扇控制应答 (位掩码状态)',
  '06:4D': '电磁铁/电插锁控制请求 (01开/02关)',
  '06:4E': '电磁铁/电插锁控制应答',
  '06:51': 'PWM 舵机角度控制请求 (0°~180°)',
  '06:52': 'PWM 舵机控制应答',
  '06:53': 'SYN6288 中文语音播报请求',
  '06:54': 'SYN6288 语音播报应答',
  '06:55': '双位共阳数码管显示请求 (2B)',
  '06:56': '数码管显示应答',
  '06:57': 'OLED 屏幕文本控制请求 (ASCII)',
  '06:58': 'OLED 屏幕文本控制应答',
  '06:59': '28BYJ-48 步进电机控制请求 (方向+角度2B)',
  '06:5A': '28BYJ-48 步进电机控制应答',
  '06:5B': '声光报警器控制请求 (01开/02关)',
  '06:5C': '声光报警器控制应答',
}

export const SENSOR_ADDRESS_NAMES: Record<string, string> = {
  '00 00 02 01': '环境类传感器模块·大槽 (02:01)',
  '00 00 02 02': '探测类传感器模块 (02:02)',
  '00 00 02 03': '磁类传感器模块 (02:03)',
  '00 00 02 04': '开关控制模块 (02:04)',
  '00 00 02 05': 'I/O 交互与报警模块 (02:05)',
  '00 00 02 06': '通用协议显示/电参扩展板 (02:06)',
  '00 00 02 09': '识别传感器模块 (02:09)',
  '00 00 02 0A': '物理传感器模块 (02:0A)',
  '00 00 02 0B': '电磁执行器驱动模块 (02:0B)',
  '00 00 02 11': 'CC2530 传感器模块 I (02:11)',
  '00 00 02 12': 'CC2530 传感器模块 II (02:12)',
}

export function summarizeSensorPayload(frame: ProtocolFrame): string | undefined {
  const { cmdCategory, cmdCode, payload } = frame
  const key = `${toHexByte(cmdCategory)}:${toHexByte(cmdCode)}`
  if (cmdCategory === 0x04 && payload.length >= 2) {
    const valBytes = payload.slice(2)
    switch (key) {
      case '04:02':
        if (valBytes.length >= 2) return `温度 ${(((valBytes[0] << 8) | valBytes[1]) / 10).toFixed(1)} °C`
        break
      case '04:1C':
        if (valBytes.length >= 2) return `湿度 ${(((valBytes[0] << 8) | valBytes[1]) / 10).toFixed(1)} %RH`
        break
      case '04:14':
        if (valBytes.length >= 2) return `电流 ${(valBytes[0] << 8) | valBytes[1]} mA`
        break
      case '04:3C':
        if (valBytes.length >= 2) return `电压 ${valBytes[0]}.${String(valBytes[1]).padStart(2, '0')} V`
        break
      case '04:36':
        if (valBytes.length >= 2) return `PM2.5 ${(valBytes[0] << 8) | valBytes[1]} ug/m³`
        break
      case '04:48':
        if (valBytes.length >= 2) return `光照 ${((valBytes[0] << 8) | valBytes[1]) * 10} lux`
        break
      case '04:5C':
        if (valBytes.length >= 2) return `称重 ${(valBytes[0] << 8) | valBytes[1]} g`
        break
      case '04:6A':
        if (valBytes.length >= 2) return `紫外指数 UVI ${(valBytes[0] + valBytes[1] / 10).toFixed(1)}`
        break
      case '04:26':
        if (valBytes.length >= 1) return `超声波测距 ${valBytes[0]} cm`
        break
      case '04:1A':
        if (valBytes.length >= 3) {
          const mv = (valBytes[0] << 8) | valBytes[1]
          return `声音ADC ${mv} mV · ${valBytes[2] ? '高噪告警' : '安静'}`
        }
        break
      case '04:78':
        if (valBytes.length >= 3) return `RGB(${valBytes[0]}, ${valBytes[1]}, ${valBytes[2]})`
        break
      case '04:7A':
        if (valBytes.length >= 1) return `矩阵按键 S${valBytes[0]}`
        break
      case '04:7C':
        if (valBytes.length >= 1) return `触控按键 KEY${valBytes[0]}`
        break
      case '04:7E':
        return valBytes[0] ? 'MQ-135: 空气污染 (0x01)' : 'MQ-135: 空气良好 (0x00)'
      case '04:72':
        if (valBytes.length >= 7) {
          const labels: Record<number, string> = { 1: '欧拉角(P/R/Y)', 2: '加速度XYZ', 3: '角速度XYZ', 5: '磁力计XYZ' }
          return `九轴子帧 #${valBytes[0]} ${labels[valBytes[0]] ?? ''}`
        }
        break
    }
  }
  if (key === '06:55' && payload.length >= 2) return `数码管显示: ${payload[0]}${payload[1]}`
  if (key === '06:57' && payload.length >= 1) {
    return `OLED 文本: "${payload.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}"`
  }
  if (key === '06:59' && payload.length >= 3) {
    const dir = payload[0] === 1 ? '正转' : '反转'
    const deg = (payload[1] << 8) | payload[2]
    return `步进电机 ${dir} ${deg}°`
  }
  if (key === '06:51' && payload.length >= 1) return `舵机目标角 ${payload[0]}°`
  return undefined
}

export function annotateSensorFrame(frame: ProtocolFrame): FrameSegment[] {
  return annotateFrame(frame, {
    extraCommandNames: SENSOR_COMMAND_NAMES,
    extraAddressNames: SENSOR_ADDRESS_NAMES,
    payloadSummary: summarizeSensorPayload,
  })
}

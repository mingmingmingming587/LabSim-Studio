/**
 * 从官方资料目录提取精简核心源码（自动 GB18030/GBK -> UTF-8 转码 + C/C# 函数符号索引）
 * 生成按模块懒加载的静态 JSON 至 public/real-sources/<moduleId>.json
 *
 * 用法：node scripts/sync-real-sources.mjs [可选: 官方资料根目录]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT_DIR, 'public', 'real-sources')
const REF_ROOT = process.argv[2] || process.env.FTABLE_REF_ROOT

if (!REF_ROOT || !fs.existsSync(REF_ROOT)) {
  console.error('用法: node scripts/sync-real-sources.mjs <官方资料根目录>  (或设置环境变量 FTABLE_REF_ROOT)')
  process.exit(1)
}

const utf8Fatal = new TextDecoder('utf-8', { fatal: true })
const gb18030 = new TextDecoder('gb18030')

function decodeSource(buf) {
  let text
  try {
    text = utf8Fatal.decode(buf)
  } catch {
    text = gb18030.decode(buf)
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '    ')
}

/** 轻量 C / C# 函数定义扫描器：提取顶层/类内函数名与起止行号（1-based） */
function extractSymbols(content, lang) {
  const lines = content.split('\n')
  const symbols = []
  const skipKeywords = new Set([
    'if',
    'else',
    'for',
    'while',
    'switch',
    'catch',
    'sizeof',
    'return',
    'case',
    'do',
    'lock',
    'using',
    'foreach',
    'typeof',
    'new',
  ])

  const funcRegex =
    lang === 'csharp'
      ? /^\s*(?:(?:public|private|protected|internal|static|async|override|virtual|void)\s+)+[A-Za-z0-9_<>\[\],\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*\{?\s*$/
      : /^\s*(?:(?:static|inline|extern|unsigned|signed|const|volatile|void|int|char|short|long|float|double|u8|u16|u32|s8|s16|s32|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|bit|BOOL|bool)\s+\*?\s*)+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:interrupt\s+[A-Za-z0-9_]+\s*)?\{?\s*$/

  let inBlockComment = false
  let braceDepth = 0
  let currentFn = null

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    let clean = ''
    let j = 0
    while (j < raw.length) {
      if (inBlockComment) {
        if (raw[j] === '*' && raw[j + 1] === '/') {
          inBlockComment = false
          j += 2
        } else {
          j++
        }
      } else if (raw[j] === '/' && raw[j + 1] === '*') {
        inBlockComment = true
        j += 2
      } else if (raw[j] === '/' && raw[j + 1] === '/') {
        break
      } else {
        clean += raw[j]
        j++
      }
    }

    const trimmed = clean.trim()
    const targetDepth = lang === 'csharp' ? 2 : 0
    if (!currentFn && (braceDepth === targetDepth || (lang === 'csharp' && braceDepth === 1))) {
      const m = trimmed.match(funcRegex)
      if (m && !skipKeywords.has(m[1]) && !trimmed.endsWith(';')) {
        // 确认当前行或紧随的下一非空行包含 '{'
        let hasBrace = clean.includes('{')
        if (!hasBrace) {
          for (let k = i + 1; k < Math.min(i + 4, lines.length); k++) {
            const nextTrim = lines[k].replace(/\/\/.*$/, '').trim()
            if (!nextTrim) continue
            if (nextTrim.startsWith('{')) hasBrace = true
            break
          }
        }
        if (hasBrace) {
          currentFn = {
            name: m[1],
            startLine: i + 1,
            endLine: i + 1,
            signature: trimmed.replace(/\s*\{.*$/, '').slice(0, 96),
            openDepth: braceDepth,
            entered: false,
          }
        }
      }
    }

    for (const ch of clean) {
      if (ch === '{') {
        braceDepth++
        if (currentFn && !currentFn.entered && braceDepth > currentFn.openDepth) {
          currentFn.entered = true
        }
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1)
        if (currentFn && currentFn.entered && braceDepth === currentFn.openDepth) {
          currentFn.endLine = i + 1
          symbols.push({
            name: currentFn.name,
            startLine: currentFn.startLine,
            endLine: currentFn.endLine,
            signature: currentFn.signature,
          })
          currentFn = null
        }
      }
    }
  }

  return symbols
}

const MODULE_MANIFEST = {
  lf125k: {
    projectName: '125K低频识别例程.uvprojx',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: 'STM32 经 USART1 对接 F-Table 总线，驱动 SL-RFMOD 125K 线圈读取 EM4100 / 读写 T5557；综合实验 1.7 附带 C# 上位机 Form125GateApp.cs。',
    files: [
      { id: 'USER/common.h', src: '04 源码\\01 125K低频识别\\USER\\common.h', lang: 'c', role: '设备 RS485 地址宏定义 (00 00 03 01)' },
      { id: 'USER/main.c', src: '04 源码\\01 125K低频识别\\USER\\main.c', lang: 'c', role: '系统时钟、57600 串口初始化与主循环' },
      { id: 'CODE/src/protocal.c', src: '04 源码\\01 125K低频识别\\CODE\\src\\protocal.c', lang: 'c', role: '泛太协议拆帧、CRC8、全部 0x0C 指令处理与回包' },
      { id: 'CODE/src/t55xx.c', src: '04 源码\\01 125K低频识别\\CODE\\src\\t55xx.c', lang: 'c', role: 'T5557 卡底层曼彻斯特编码、块读写与密码模式驱动' },
      { id: 'CODE/src/rfmod.c', src: '04 源码\\01 125K低频识别\\CODE\\src\\rfmod.c', lang: 'c', role: '125K 射频载波开关与 EM4100 波形解码' },
      { id: 'CODE/src/crc.c', src: '04 源码\\01 125K低频识别\\CODE\\src\\crc.c', lang: 'c', role: '附录 A Dallas/Maxim CRC8 查表实现' },
      { id: '综合实验/Form125GateApp.cs', src: '综合实验\\125GateApp\\Form125GateApp.cs', lang: 'csharp', role: '实验 1.7 门禁系统 C# 上位机（白名单 + 步进电机/报警器联动）' },
    ],
  },
  hf1356m: {
    projectName: '13.56M高频识别例程.uvprojx',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: 'STM32 控制 NXP CLRC632 射频芯片实现 ISO14443A (M1) 与 ISO15693 (ICODE) 双协议；综合实验 2.7 附带 C# 上位机 Form14443AEtcApp.cs。',
    files: [
      { id: 'USER/common.h', src: '04 源码\\02 13.56M高频识别\\USER\\common.h', lang: 'c', role: '设备 RS485 地址宏定义 (00 00 03 02)' },
      { id: 'USER/main.c', src: '04 源码\\02 13.56M高频识别\\USER\\main.c', lang: 'c', role: 'CLRC632 初始化与协议主循环' },
      { id: 'CODE/src/protocal.c', src: '04 源码\\02 13.56M高频识别\\CODE\\src\\protocal.c', lang: 'c', role: '14443A 激活/认证/块读写/电子钱包 + 15693 全部协议处理' },
      { id: 'CODE/src/rc632.c', src: '04 源码\\02 13.56M高频识别\\CODE\\src\\rc632.c', lang: 'c', role: 'CLRC632 底层 SPI 寄存器驱动、mode_14443A / mode_15693 配置' },
      { id: 'ISO/src/iso14443a.c', src: '04 源码\\02 13.56M高频识别\\ISO\\src\\iso14443a.c', lang: 'c', role: 'ISO14443A 寻卡、防碰撞、选卡、密钥认证与值块操作' },
      { id: 'ISO/src/iso15693.c', src: '04 源码\\02 13.56M高频识别\\ISO\\src\\iso15693.c', lang: 'c', role: 'ISO15693 多卡清点、地址/选中模式读写块、AFI/DSFID' },
      { id: '综合实验/Form14443AEtcApp.cs', src: '综合实验\\14443AEtcApp\\Form14443AEtcApp.cs', lang: 'csharp', role: '实验 2.7 停车收费系统 C# 上位机（进出场计时扣款与抬杆）' },
    ],
  },
  uhf900m: {
    projectName: '900M超高频识别例程.uvprojx',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: 'STM32 通过 USART1 接上位机、USART3 接 RLM200 超高频基带模组（0xAA..0x55 协议），负责协议翻译、锁区位掩码与 ETC 进出站主动上报。',
    files: [
      { id: 'USER/common.h', src: '04 源码\\03 900M超高频识别\\USER\\common.h', lang: 'c', role: '设备 RS485 地址宏定义 (00 00 03 03)' },
      { id: 'USER/main.c', src: '04 源码\\03 900M超高频识别\\USER\\main.c', lang: 'c', role: '双串口初始化（USART1 57600 + USART3 RLM）与主循环' },
      { id: 'CODE/src/protocal.c', src: '04 源码\\03 900M超高频识别\\CODE\\src\\protocal.c', lang: 'c', role: '频段/功率/轮询/CalLockData 锁区/UII 读写与 ETC 0x95/0x97 上报' },
      { id: 'CODE/src/rlm200.c', src: '04 源码\\03 900M超高频识别\\CODE\\src\\rlm200.c', lang: 'c', role: 'RLM 超高频模组串口控制与使能初始化' },
    ],
  },
  rf24gReader: {
    projectName: '2_4G有源标签识别阅读器-STM32例程.uvprojx + nRF24LE1',
    mcu: '双 MCU：STM32F103CB (串口透传) + Nordic nRF24LE1 (C51 协议栈)',
    archNote: '2.4G 阅读器实为双芯片：STM32F103CB 的 protocal.c 仅 32 行做 UART1↔UART2 透传，真正解析泛太协议并收发 2.4GHz 无线包的是 nRF24LE1 上的 reader.c！',
    files: [
      { id: 'nRF24LE1/reader.c', src: '04 源码\\04 2.4G微波识别\\01 2.4G有源标签识别-NRF24LE1\\reader.c', lang: 'c', role: '【核心】nRF24LE1 阅读器主控：参数配置、UsartToRF / RFToUsart 无线转发' },
      { id: 'STM32透传/CODE/src/protocal.c', src: '04 源码\\04 2.4G微波识别\\02 2.4G有源标签识别阅读器\\CODE\\src\\protocal.c', lang: 'c', role: 'STM32 端双串口透传（仅 32 行，印证双 MCU 架构）' },
      { id: 'STM32透传/USER/main.c', src: '04 源码\\04 2.4G微波识别\\02 2.4G有源标签识别阅读器\\USER\\main.c', lang: 'c', role: 'STM32 串口桥接主函数' },
      { id: 'nRF24LE1/crc.c', src: '04 源码\\04 2.4G微波识别\\01 2.4G有源标签识别-NRF24LE1\\crc.c', lang: 'c', role: 'C51 端 Dallas/Maxim CRC8 实现' },
    ],
  },
  rf24gTag: {
    projectName: '2.4G有源标签识别_阅读器&标签.uvproj (Keil C51)',
    mcu: 'Nordic nRF24LE1 (8051 内核 + 2.4GHz 射频 SoC)',
    archNote: '有源标签直接运行在 nRF24LE1 单芯片上，解析阅读器无线转发帧，支持电池 ADC 电压上报、Flash 0xFB00 读写与远程 LED/蜂鸣器控制。',
    files: [
      { id: 'nRF24LE1/tag.c', src: '04 源码\\04 2.4G微波识别\\01 2.4G有源标签识别-NRF24LE1\\tag.c', lang: 'c', role: '【核心】有源标签无线指令解析、参数配置、ADC 电压、EEPROM 与声光控制' },
      { id: 'nRF24LE1/tag_config.h', src: '04 源码\\04 2.4G微波识别\\01 2.4G有源标签识别-NRF24LE1\\tag_config.h', lang: 'c', role: '有源标签引脚、默认配置与结构体定义' },
      { id: 'nRF24LE1/crc.c', src: '04 源码\\04 2.4G微波识别\\01 2.4G有源标签识别-NRF24LE1\\crc.c', lang: 'c', role: 'C51 端 CRC8 校验查表' },
    ],
  },
  barcode: {
    projectName: '智能条码识别例程.uvprojx',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: 'STM32 经 USART1 接上位机、USART2 接光学条码模组，AT24CXX 存余额，实现码制/照明/识读模式配置及 ftpay-DDDD 扫码收银闭环。',
    files: [
      { id: 'USER/common.h', src: '04 源码\\05 条码识别\\USER\\common.h', lang: 'c', role: '设备 RS485 地址宏定义 (00 00 03 06)' },
      { id: 'USER/main.c', src: '04 源码\\05 条码识别\\USER\\main.c', lang: 'c', role: '双串口 + AT24C02 EEPROM 初始化与主循环' },
      { id: 'CODE/src/protocal.c', src: '04 源码\\05 条码识别\\CODE\\src\\protocal.c', lang: 'c', role: '0x71~0x91 全部条码参数设置、扫码主动上传与 ftpay 支付扣款' },
      { id: 'CODE/src/crc.c', src: '04 源码\\05 条码识别\\CODE\\src\\crc.c', lang: 'c', role: 'Dallas/Maxim CRC8 查表函数' },
    ],
  },
  fingerprint: {
    projectName: '智能指纹识别例程.uvprojx',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: 'STM32 经 USART1 接上位机、USART2 接光学指纹模组 (AS608 协议)，完成采图、特征提取、模板合成、存储/删除及 1:N 搜索，并将模组错误统一映射为 0xFF。',
    files: [
      { id: 'USER/common.h', src: '04 源码\\06 指纹识别\\USER\\common.h', lang: 'c', role: '设备 RS485 地址宏定义 (00 00 03 05)' },
      { id: 'USER/main.c', src: '04 源码\\06 指纹识别\\USER\\main.c', lang: 'c', role: '串口初始化与协议解析主循环' },
      { id: 'CODE/src/protocal.c', src: '04 源码\\06 指纹识别\\CODE\\src\\protocal.c', lang: 'c', role: '0x57~0x6D 全部指纹指令封装、AS608 包校验与 0xFF 错误归一' },
      { id: 'CODE/src/crc.c', src: '04 源码\\06 指纹识别\\CODE\\src\\crc.c', lang: 'c', role: 'Dallas/Maxim CRC8 查表函数' },
    ],
  },
  stepperMotor: {
    projectName: '07 执行传感器例程 / 步进电机 / STM32.uvproj',
    mcu: 'STM32F103CB (48-pin, 128KB Flash)',
    archNote: '步进电机执行模块地址 00 00 02 0B，通过 PA8 检测底座 RS485/RS232 模式，接收 0x06 0x59 指令驱动 ULN2003 + 28BYJ-48 步进电机旋转开锁/抬杆。',
    files: [
      { id: 'User/main.c', src: '04 源码\\07 执行传感器例程\\步进电机\\User\\main.c', lang: 'c', role: '主循环、地址读取与步进电机控制调度' },
      { id: 'User/Command.h', src: '04 源码\\07 执行传感器例程\\步进电机\\User\\Command.h', lang: 'c', role: '泛太执行器 0x06 系列命令码宏定义' },
      { id: 'HardWD/UART1/UARTS1.c', src: '04 源码\\07 执行传感器例程\\步进电机\\HardWD\\UART1\\UARTS1.c', lang: 'c', role: 'USART1 泛太帧解析、PA8 模式检测与 0x06 0x59 应答' },
      { id: 'Sensor_Api/28BYJ_48/28BYJ48.c', src: '04 源码\\07 执行传感器例程\\步进电机\\Sensor_Api\\28BYJ_48\\28BYJ48.c', lang: 'c', role: '28BYJ-48 步进电机正反转相序与角度换算驱动' },
      { id: 'HardWD/24cxx/24cxx.c', src: '04 源码\\07 执行传感器例程\\步进电机\\HardWD\\24cxx\\24cxx.c', lang: 'c', role: 'EEPROM 默认设备地址 00 00 02 0B 初始化' },
    ],
  },
}

fs.mkdirSync(OUT_DIR, { recursive: true })

let totalBytes = 0
for (const [moduleId, meta] of Object.entries(MODULE_MANIFEST)) {
  const filesOut = []
  for (const f of meta.files) {
    const abs = path.join(REF_ROOT, f.src)
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing reference source file: ${abs}`)
    }
    const content = decodeSource(fs.readFileSync(abs))
    if (content.includes('\uFFFD')) {
      console.warn(`[WARN] Replacement char found in ${f.src}`)
    }
    const symbols = extractSymbols(content, f.lang)
    filesOut.push({
      id: f.id,
      lang: f.lang,
      role: f.role,
      lineCount: content.split('\n').length,
      symbols,
      content,
    })
  }
  const bundle = {
    moduleId,
    projectName: meta.projectName,
    mcu: meta.mcu,
    archNote: meta.archNote,
    files: filesOut,
  }
  const jsonText = JSON.stringify(bundle)
  const outPath = path.join(OUT_DIR, `${moduleId}.json`)
  fs.writeFileSync(outPath, jsonText, 'utf-8')
  totalBytes += Buffer.byteLength(jsonText, 'utf-8')
  console.log(
    `[OK] ${moduleId.padEnd(12)} -> ${filesOut.length} files, ${(Buffer.byteLength(jsonText) / 1024).toFixed(1)} KB, symbols: ${filesOut.reduce((s, x) => s + x.symbols.length, 0)}`,
  )
}
console.log(`Total generated: ${(totalBytes / 1024).toFixed(1)} KB in ${OUT_DIR}`)

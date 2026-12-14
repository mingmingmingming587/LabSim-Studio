/**
 * SeaIOT-FTable-02 自动识别系列：硬件槽位、模块目录、可编辑固件模板与 31 个官方实验定义
 */

const PUBLIC_BASE = ((import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './').replace(/\/?$/, '/')
const ftableAsset = (file: string) => `${PUBLIC_BASE}ftable-assets/${file}`

export type SlotSize = 'small' | 'large'

export type ModuleId =
  | 'lf125k'
  | 'hf1356m'
  | 'uhf900m'
  | 'rf24gReader'
  | 'rf24gTag'
  | 'fingerprint'
  | 'barcode'
  | 'stepperMotor'

export interface SlotSpec {
  id: string
  label: string
  size: SlotSize
  col: 'left' | 'right'
}

export const SLOTS: SlotSpec[] = [
  { id: 'SL01T', label: 'SL01T', size: 'small', col: 'left' },
  { id: 'SL02T', label: 'SL02T', size: 'small', col: 'left' },
  { id: 'SL03T', label: 'SL03T', size: 'small', col: 'left' },
  { id: 'SL04T', label: 'SL04T', size: 'small', col: 'left' },
  { id: 'SL05T', label: 'SL05T', size: 'small', col: 'left' },
  { id: 'SL06T', label: 'SL06T', size: 'small', col: 'left' },
  { id: 'SL07T', label: 'SL07T', size: 'large', col: 'right' },
  { id: 'SL08T', label: 'SL08T', size: 'large', col: 'right' },
]

export const POGO_PINOUT = [
  { left: '5V', right: '3.3V' },
  { left: 'RX', right: 'TX' },
  { left: 'GND', right: 'GND' },
  { left: '485B', right: '485A' },
  { left: 'GND', right: 'DET' },
]

export interface ModuleHotspots {
  powerLed: { x: number; y: number }
  activityLed: { x: number; y: number }
  buzzer: { x: number; y: number }
  senseZone?: { x: number; y: number; w: number; h: number; label: string }
  jlinkPort: { x: number; y: number }
}

export interface ModuleSpec {
  id: ModuleId
  name: string
  shortName: string
  modelCode: string
  slotSize: SlotSize
  image: string | null
  defaultAddr: [number, number, number, number]
  defaultBaud: number
  mcu: string
  chipDesc: string
  firmwareHexName: string
  category: 'reader' | 'tag' | 'actuator'
  accentColor: string
  summary: string
  hotspots: ModuleHotspots
  defaultFirmwareCode: string
}

export const MODULES: Record<ModuleId, ModuleSpec> = {
  lf125k: {
    id: 'lf125k',
    name: '125K 低频识别模块',
    shortName: '125K 低频',
    modelCode: 'RFID-125K-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-125k.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x01],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: 'SL-RFMOD T08ID · 125 kHz 铜线圈天线',
    firmwareHexName: '125K低频识别例程.hex',
    category: 'reader',
    accentColor: '#e11d48',
    summary: '支持 EM4100 只读卡读卡及 T5557 卡初始化、常规/密码多块读写与新卡制作。',
    hotspots: {
      powerLed: { x: 14, y: 29 },
      activityLed: { x: 35, y: 17 },
      buzzer: { x: 7, y: 63 },
      senseZone: { x: 56, y: 14, w: 30, h: 58, label: '125K 线圈感应区' },
      jlinkPort: { x: 92, y: 51 },
    },
    defaultFirmwareCode: `/* 125K 低频识别模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · USER/common.h + protocal.c) */
#include "stm32f10x.h"
#include "common.h"
#include "protocal.h"
#include "t55xx.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 DEVICE_485_ADD3 (识别系列固定 0x03)
#define MODULE_RS485_ADDR_L   0x01     // 对应实板 DEVICE_485_ADD4 (默认 00 00 03 01)
#define USART1_BAUDRATE       57600    // 对应实板 Uart1Init(57600) (9600/19200/38400/57600/115200)
#define ANTENNA_AUTO_ON       0        // 上电自动开天线 (0:关闭待 0x0C 0x19 指令 1:自动打开)
#define BEEP_ON_SUCCESS       1        // 读卡/指令成功蜂鸣提示 (1:开启 0:静音)
#define T5557_DEFAULT_PWD     0x01020304 // T5557 默认 4 字节加密密码

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);        // 初始化 RS485/RS232 串口
    RFMOD_Init();                      // 初始化 SL-RFMOD 125K 射频芯片
    if (ANTENNA_AUTO_ON) RFMOD_AntennaOn();
    while (1) {
        Protocol_PollAndReply(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  hf1356m: {
    id: 'hf1356m',
    name: '13.56M 高频识别模块',
    shortName: '13.56M 高频',
    modelCode: 'RFID-13.56M-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-1356m.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x02],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: 'NXP CLRC632 · ISO14443A / ISO15693 双协议',
    firmwareHexName: '13.56M高频识别例程.hex',
    category: 'reader',
    accentColor: '#0284c7',
    summary: '支持 Mifare S50(14443A) 激活/休眠/密钥认证/钱包消费及 ICODE(15693) 清点/块读写/AFI/DSFID。',
    hotspots: {
      powerLed: { x: 10, y: 12 },
      activityLed: { x: 44, y: 14 },
      buzzer: { x: 9, y: 69 },
      senseZone: { x: 52, y: 20, w: 31, h: 48, label: '13.56M PCB 天线区' },
      jlinkPort: { x: 92, y: 50 },
    },
    defaultFirmwareCode: `/* 13.56M 高频识别模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · rc632.c + protocal.c) */
#include "stm32f10x.h"
#include "common.h"
#include "rc632.h"
#include "protocal.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 DEVICE_485_ADD3
#define MODULE_RS485_ADDR_L   0x02     // 对应实板 DEVICE_485_ADD4 (默认 00 00 03 02)
#define USART1_BAUDRATE       57600    // 串口波特率
#define ANTENNA_AUTO_ON       0        // 上电自动开射频场 (0:关闭 1:开启)
#define DEFAULT_HF_PROTOCOL   2        // 默认协议 (1:ISO15693  2:ISO14443A，与 0x0C 0x99 一致)
#define BEEP_ON_SUCCESS       1        // 刷卡成功蜂鸣器开关 (1:开 0:关)
#define PARKING_RATE_PER_MIN  2        // 演示停车费率(元/分；实板在 C# 上位机 14443AEtcApp 计算)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    PCD_cfg_iso_type(DEFAULT_HF_PROTOCOL == 1 ? '1' : 'A');
    if (ANTENNA_AUTO_ON) PCD_AntennaON();
    while (1) {
        HF_ProtocolTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  uhf900m: {
    id: 'uhf900m',
    name: '900M 超高频识别模块',
    shortName: '900M 超高频',
    modelCode: 'RFID-900M-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-900m.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x03],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: 'UHF Gen2 EPC C1G2 · 陶瓷圆极化天线',
    firmwareHexName: '900M超高频识别例程.hex',
    category: 'reader',
    accentColor: '#d97706',
    summary: '支持 EPC Gen2 标签多卡轮询、频段/发射功率配置、存储区加解锁与读写、高速 ETC 计费。',
    hotspots: {
      powerLed: { x: 10, y: 40 },
      activityLed: { x: 14, y: 12 },
      buzzer: { x: 8, y: 66 },
      senseZone: { x: 51, y: 42, w: 32, h: 48, label: '900M 陶瓷天线区' },
      jlinkPort: { x: 92, y: 50 },
    },
    defaultFirmwareCode: `/* 900M 超高频识别模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · RLM 基带 + protocal.c) */
#include "stm32f10x.h"
#include "common.h"
#include "protocal.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 DEVICE_485_ADD3
#define MODULE_RS485_ADDR_L   0x03     // 对应实板 DEVICE_485_ADD4 (默认 00 00 03 03)
#define USART1_BAUDRATE       57600    // 串口波特率
#define UHF_DEFAULT_POWER_DBM 20       // 默认发射功率 (5 ~ 26 dBm)
#define UHF_MIN_READ_POWER    8        // 可可靠识别的最小发射功率阈值 (dBm)
#define BEEP_ON_SUCCESS       1        // 寻卡成功蜂鸣提示 (1:开 0:关)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    UHF_SetPower(UHF_DEFAULT_POWER_DBM);
    while (1) {
        UHF_ProtocolTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  rf24gReader: {
    id: 'rf24gReader',
    name: '2.4G 有源阅读器模块',
    shortName: '2.4G 阅读器',
    modelCode: 'RFID-2.4G/RED-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-24g-reader.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x04],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6 + nRF24LE1',
    chipDesc: 'STM32F103CB 串口透传 + Nordic nRF24LE1 无线 SoC',
    firmwareHexName: '2.4G有源阅读器例程.hex',
    category: 'reader',
    accentColor: '#7c3aed',
    summary: '双 MCU 架构（STM32 做串口透传、nRF24LE1 处理 2.4G 协议与无线转发 0x0B/0x83），读写有源标签参数/EEPROM 并控制声光。',
    hotspots: {
      powerLed: { x: 16, y: 45 },
      activityLed: { x: 18, y: 29 },
      buzzer: { x: 11, y: 71 },
      senseZone: { x: 40, y: 2, w: 32, h: 25, label: '2.4G 射频天线' },
      jlinkPort: { x: 91, y: 72 },
    },
    defaultFirmwareCode: `/* 2.4G 有源阅读器固件 - 教学视图 (实板双MCU: STM32F103CB 串口透传 + nRF24LE1 reader.c) */
#include "stm32f10x.h"
#include "nrf24le1.h"
#include "protocal.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 reader.c: DEVICE_485_ADD3
#define MODULE_RS485_ADDR_L   0x04     // 对应实板 reader.c: DEVICE_485_ADD4 (00 00 03 04)
#define USART1_BAUDRATE       57600    // 串口波特率 (实板支持 9600/19200/38400/57600)
#define RF24G_DEFAULT_CHANNEL 55       // 无线信道 0x37=55 (实板校验范围 0~60，出厂默认 30)
#define RF24G_AIR_RATE        1        // 空中速率 (1:250Kbps 2:1Mbps 3:2Mbps，须与标签一致)
#define RF24G_TX_POWER        1        // 发射功率 (1:0dBm 2:-6dBm 3:-12dBm 4:-18dBm)
#define BEEP_ON_SUCCESS       1        // 收到有源标签回码时蜂鸣 (1:开 0:关)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    NRF24_Init(RF24G_DEFAULT_CHANNEL, RF24G_AIR_RATE, RF24G_TX_POWER);
    while (1) {
        RF24G_ForwardTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  rf24gTag: {
    id: 'rf24gTag',
    name: '2.4G 有源标签模块',
    shortName: '2.4G 标签',
    modelCode: 'RFID-2.4G/TAG-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-24g-tag.png'),
    defaultAddr: [0x82, 0x22, 0x23, 0x24],
    defaultBaud: 57600,
    mcu: 'Nordic nRF24LE1',
    chipDesc: 'nRF24LE1 无线 SoC (C51) · CR2032 电池/DC 双供电',
    firmwareHexName: '2.4G有源标签固件.hex',
    category: 'tag',
    accentColor: '#9333ea',
    summary: '小尺寸模块（吸附至左侧小槽 SL01T–SL06T，也可切换 BAT 纽扣电池离板供电），需与阅读器信道及空口速率一致方可通信。',
    hotspots: {
      powerLed: { x: 84, y: 31 },
      activityLed: { x: 10, y: 78 },
      buzzer: { x: 20, y: 80 },
      jlinkPort: { x: 92, y: 70 },
    },
    defaultFirmwareCode: `/* 2.4G 有源标签固件 - Nordic nRF24LE1 (实板 Keil C51: tag.c) */
#include "hal_nrf.h"
#include "tag_config.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define TAG_WIRELESS_ID_B0    0x82     // 有源标签产品类别固定 0x82
#define TAG_WIRELESS_ID_B1    0x22     // 标签编号高字节
#define TAG_WIRELESS_ID_B2    0x23     // 标签编号中字节
#define TAG_WIRELESS_ID_B3    0x24     // 标签编号低字节
#define RF24G_DEFAULT_CHANNEL 55       // 无线信道 0x37=55 (范围 0~60，须与阅读器一致!)
#define RF24G_AIR_RATE        1        // 空中速率 (1:250Kbps 2:1Mbps 3:2Mbps，须与阅读器一致!)
#define RF24G_TX_POWER        1        // 发射功率 (1:0dBm 2:-6dBm 3:-12dBm 4:-18dBm)
#define BEEP_ON_SUCCESS       1        // 允许远程控制蜂鸣器 (1:允许 0:禁用)

void main(void) {
    NRF24LE1_Init(RF24G_DEFAULT_CHANNEL, RF24G_AIR_RATE, RF24G_TX_POWER);
    while (1) {
        Tag_HandleRadioPacket();
    }
}`,
  },
  fingerprint: {
    id: 'fingerprint',
    name: '智能指纹识别模块',
    shortName: '智能指纹',
    modelCode: 'ID-FIP-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-fingerprint.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x05],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: 'AS608 光学指纹采集模组 · 256 枚特征模板库',
    firmwareHexName: '指纹识别例程.hex',
    category: 'reader',
    accentColor: '#059669',
    summary: '支持指纹图像采集、双特征缓冲生成、合并模板、存储/删除/清空、高速 1:N 搜索及智能门锁联动。',
    hotspots: {
      powerLed: { x: 16, y: 31 },
      activityLed: { x: 90, y: 88 },
      buzzer: { x: 11, y: 69 },
      senseZone: { x: 54, y: 23, w: 28, h: 55, label: '光学指纹采集窗' },
      jlinkPort: { x: 92, y: 50 },
    },
    defaultFirmwareCode: `/* 智能指纹识别模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · AS608 + protocal.c) */
#include "stm32f10x.h"
#include "common.h"
#include "protocal.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 DEVICE_485_ADD3
#define MODULE_RS485_ADDR_L   0x05     // 对应实板 DEVICE_485_ADD4 (默认 00 00 03 05)
#define USART1_BAUDRATE       57600    // 串口波特率
#define FINGER_SCORE_MIN      60       // 指纹比对通过最低得分阈值 (10~200)
#define MAX_FAIL_ALARM_COUNT  3        // 连续验证失败触发蜂鸣报警次数 (设为1与指导书单次报警一致)
#define BEEP_ON_SUCCESS       1        // 录入/比对成功蜂鸣提示 (1:开 0:关)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    AS608_Init();
    while (1) {
        Finger_ProtocolTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  barcode: {
    id: 'barcode',
    name: '智能条码识别模块',
    shortName: '智能条码',
    modelCode: 'ID-BAC-V1.1',
    slotSize: 'small',
    image: ftableAsset('mod-barcode.png'),
    defaultAddr: [0x00, 0x00, 0x03, 0x06],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: 'CMOS 1D/2D 光学扫码头 · 双白光补光 LED',
    firmwareHexName: '条码识别例程.hex',
    category: 'reader',
    accentColor: '#0d9488',
    summary: '支持一维码/二维码光学识读、识读模式与间隔设置、补光控制、码制过滤及扫码付费综合实验。',
    hotspots: {
      powerLed: { x: 14, y: 30 },
      activityLed: { x: 56, y: 12 },
      buzzer: { x: 7, y: 69 },
      senseZone: { x: 50, y: 31, w: 32, h: 42, label: 'CMOS 扫码窗口' },
      jlinkPort: { x: 92, y: 50 },
    },
    defaultFirmwareCode: `/* 智能条码识别模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · protocal.c) */
#include "stm32f10x.h"
#include "common.h"
#include "protocal.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x03     // 对应实板 DEVICE_485_ADD3
#define MODULE_RS485_ADDR_L   0x06     // 对应实板 DEVICE_485_ADD4 (默认 00 00 03 06)
#define USART1_BAUDRATE       57600    // 串口波特率
#define BARCODE_PAY_PIN       123456   // 对应实板 money_pwd[6] (6位数字，支持前导零如 012345)
#define FILL_LIGHT_DEFAULT    1        // 上电补光模式 (1:常亮 2:无照明 3:识读时亮，与 0x0C 0x77 一致)
#define BEEP_ON_SUCCESS       1        // 扫码成功蜂鸣提示 (1:开 0:关)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    Barcode_SetLightStyle(FILL_LIGHT_DEFAULT);
    while (1) {
        Barcode_ProtocolTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
  stepperMotor: {
    id: 'stepperMotor',
    name: '执行器联动模块（步进电机）',
    shortName: '步进电机',
    modelCode: 'EXEC-MOTOR-V1.1',
    slotSize: 'small',
    image: null,
    defaultAddr: [0x00, 0x00, 0x02, 0x0b],
    defaultBaud: 57600,
    mcu: 'STM32F103CBT6',
    chipDesc: '28BYJ-48 + ULN2003 步进电机驱动 · 门禁/ETC道闸/智能锁执行',
    firmwareHexName: '执行传感器例程.hex',
    category: 'actuator',
    accentColor: '#ea580c',
    summary: '综合实验配套小槽执行模块（RS485 地址 00 00 02 0B），接收 0x06 0x59 步进电机角度控制指令驱动门锁/道闸。',
    hotspots: {
      powerLed: { x: 16, y: 20 },
      activityLed: { x: 30, y: 20 },
      buzzer: { x: 82, y: 78 },
      jlinkPort: { x: 90, y: 50 },
    },
    defaultFirmwareCode: `/* 执行器联动模块固件 - 教学简化视图 (实板 Keil: STM32F103CB · 28BYJ48.c + UARTS1.c) */
#include "stm32f10x.h"
#include "28BYJ48.h"
#include "UARTS1.h"

/* ===== 可在线修改并重新编译烧录的固件宏定义 ===== */
#define MODULE_RS485_ADDR_H   0x02     // 传感器/执行器系列高字节 0x02
#define MODULE_RS485_ADDR_L   0x0B     // 步进电机地址 0x0B (00 00 02 0B)
#define USART1_BAUDRATE       57600    // 串口波特率
#define LOCK_OPEN_ANGLE_DEG   90       // 开门/抬杆默认旋转角度 (15~360 度)
#define BEEP_ON_SUCCESS       1        // 动作执行完成蜂鸣提示 (1:开 0:关)

int main(void) {
    SystemInit();
    Uart1Init(USART1_BAUDRATE);
    Stepper_Init();
    while (1) {
        Stepper_ProtocolTask(MODULE_RS485_ADDR_H, MODULE_RS485_ADDR_L);
    }
}`,
  },
}

export type ChapterId = 'lf125k' | 'hf1356m' | 'uhf900m' | 'rf24g' | 'barcode' | 'fingerprint'

export interface ChapterSpec {
  id: ChapterId
  code: string
  title: string
  shortTitle: string
  defaultModule: ModuleId
}

export const CHAPTERS: ChapterSpec[] = [
  { id: 'lf125k', code: '第1章', title: '125K 低频识别实验', shortTitle: '125K 低频', defaultModule: 'lf125k' },
  { id: 'hf1356m', code: '第2章', title: '13.56M 高频识别实验', shortTitle: '13.56M 高频', defaultModule: 'hf1356m' },
  { id: 'uhf900m', code: '第3章', title: '900M 超高频识别实验', shortTitle: '900M 超高频', defaultModule: 'uhf900m' },
  { id: 'rf24g', code: '第4章', title: '2.4G 微波识别实验', shortTitle: '2.4G 微波', defaultModule: 'rf24gReader' },
  { id: 'barcode', code: '第5章', title: '智能条码识别实验', shortTitle: '智能条码', defaultModule: 'barcode' },
  { id: 'fingerprint', code: '第6章', title: '智能指纹识别实验', shortTitle: '智能指纹', defaultModule: 'fingerprint' },
]

export interface ExperimentStep {
  id: string
  text: string
}

export interface ExperimentSpec {
  id: string
  code: string
  chapter: ChapterId
  title: string
  requiredModules: ModuleId[]
  setupSlots: Record<string, ModuleId>
  recommendedProp?: string
  isComprehensive?: boolean
  objective: string
  theory: string
  steps: ExperimentStep[]
}

export const EXPERIMENTS: ExperimentSpec[] = [
  // ============ 第 1 章：125K 低频识别（7个） ============
  {
    id: 'lf-1',
    code: '1.1',
    chapter: 'lf125k',
    title: '低频串口测试及射频开关实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    objective: '掌握 SeaIOT-FTable-02 磁吸模块装配规范、RS485 总线模式切换及 125K 阅读器串口握手与射频载波开关协议。',
    theory: '125K 低频模块 RS485 地址为 00 00 03 01，默认波特率 57600 bps。指令 0x0C 0x17 用于链路握手测试，0x0C 0x19（参数 0x01 开 / 0x00 关）控制 SL-RFMOD 激励 125 kHz 铜线圈载波场。',
    steps: [
      { id: 'mount', text: '在断电状态下，将【125K 低频模块】吸附至左侧小槽位 SL01T ~ SL06T。' },
      { id: 'power', text: '确认底座模式旋钮为【自动模式 (RS485)】，按下蓝色电源开关上电。' },
      { id: 'serial', text: '上位机选择波特率 57600 bps 并打开虚拟串口。' },
      { id: 'cmd_test', text: '点击【串口通信测试】，观察 0x0C 0x17 / 0x0C 0x18 真实 CRC8 报文往返。' },
      { id: 'cmd_ant', text: '依次测试【天线开】与【天线关】，观察模块铜线圈射频场光晕与 0x0C 0x19 帧响应。' },
    ],
  },
  {
    id: 'lf-2',
    code: '1.2',
    chapter: 'lf125k',
    title: '低频卡读卡实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    recommendedProp: 'lf-em1',
    objective: '理解 EM4100 低频只读卡的电磁耦合供电与曼彻斯特编码解调流程，完成单次寻卡读取 10 位十进制卡号。',
    theory: 'EM4100 卡内含 64 bit 只读 ID，靠近 125 kHz 磁场后通过负载调制回传数据；上位机下发 0x0C 0x01，模块回复 0x0C 0x02 携带 10 字节 ASCII 卡号。',
    steps: [
      { id: 'mount', text: '安装【125K 低频模块】至 SL01T（或任意小槽 SL01T~SL06T），上电并打开 57600 bps 串口。' },
      { id: 'cmd_ant', text: '点击【天线开】激活 125 kHz 线圈磁场。' },
      { id: 'prop', text: '在下方道具栏选择【EM4100 只读卡】放置到线圈感应区。' },
      { id: 'cmd_read', text: '点击【获取卡号信息】（0x0C 0x01），读取卡号并观察蜂鸣器响应。' },
    ],
  },
  {
    id: 'lf-3',
    code: '1.3',
    chapter: 'lf125k',
    title: '低频卡初始化实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    recommendedProp: 'lf-t5557-1',
    objective: '掌握可读写低频卡 T5557 的配置块（Page 0 Block 0）初始化、密码保护开启（加密初始化）及密码消除流程。',
    theory: 'T5557 卡拥有 330 bit EEPROM（Page 0 含 8 块×4字节）。0x0C 0x05 写入配置字（00 28 01 17）将其设为标准读写模式；0x0C 0x13 写入 Block 7 密钥并置位 PWD 位；0x0C 0x15 清除密码保护。',
    steps: [
      { id: 'mount', text: '安装 125K 低频模块、上电、打开串口并开启天线。' },
      { id: 'prop', text: '将【T5557 可读写卡】放到 125K 线圈感应区（注意：EM4100 只读卡不可初始化）。' },
      { id: 'cmd_init', text: '点击【初始化低频卡】（0x0C 0x05）配置标准工作参数。' },
      { id: 'cmd_enc', text: '依次体验【加密初始化】（0x0C 0x13）与【解密初始化】（0x0C 0x15），观察卡片加密徽标变化。' },
    ],
  },
  {
    id: 'lf-4',
    code: '1.4',
    chapter: 'lf125k',
    title: '低频卡地址空间常规读写操作实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    recommendedProp: 'lf-t5557-1',
    objective: '掌握 T5557 卡 Page 0 Block 1~7 用户数据区在非加密状态下的连续多块写入与读取协议。',
    theory: '指令 0x0C 0x0B（写多块）和 0x0C 0x0D（读多块）携带 [页码, 起始块, 块数量, 每块字节数(04), 数据…]，每块固定 4 字节（32 bit），常规非加密模式下允许读写 Block 1~7。',
    steps: [
      { id: 'prop', text: '放置未加密的【T5557 卡】到感应区并打开天线。' },
      { id: 'cmd_write', text: '选择起始块（如 Block 1）、块数（如 2 块）并填入 HEX 数据，点击【写块操作】（0x0C 0x0B）。' },
      { id: 'cmd_read', text: '点击【读块操作】（0x0C 0x0D），核对读回数据与下方卡片 EEPROM 视图是否一致。' },
    ],
  },
  {
    id: 'lf-5',
    code: '1.5',
    chapter: 'lf125k',
    title: '低频卡地址空间加密读写操作实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    recommendedProp: 'lf-t5557-1',
    objective: '掌握 T5557 加密卡片在携带 4 字节密码情况下的安全读写，并验证错误密码或常规读写的拒绝行为。',
    theory: '启用密码模式后，常规 0x0C 0x0B/0x0D 将被卡片拒绝；必须使用 0x0C 0x07（带密码写）和 0x0C 0x09（带密码读）并在参数末尾附带 4 字节密码（默认 01 02 03 04）。',
    steps: [
      { id: 'prop', text: '放置【T5557 卡】，打开天线并先执行【加密初始化】（0x0C 0x13）使卡片进入密码保护态。' },
      { id: 'cmd_write', text: '输入正确 4 字节密码与块数据，点击【密码写块】（0x0C 0x07）。' },
      { id: 'cmd_read', text: '点击【密码读块】（0x0C 0x09）验证数据读回；可尝试改错密码观察校验失败响应。' },
    ],
  },
  {
    id: 'lf-6',
    code: '1.6',
    chapter: 'lf125k',
    title: '低频卡新卡制作实验',
    requiredModules: ['lf125k'],
    setupSlots: { SL01T: 'lf125k' },
    recommendedProp: 'lf-t5557-2',
    objective: '掌握用 T5557 空白卡模拟制作一张自定义卡号的 EM4100 兼容 ID 卡的编码与写入全过程。',
    theory: '按 EM4100 帧格式（9 位同步头 1 + 10×(4位数据+1位行偶校验) + 4位列偶校验 + 1位0）生成 8 字节配置数据，下发 0x0C 0x11 写入 T5557 后，即可用 0x0C 0x01 直接读出新卡号。',
    steps: [
      { id: 'prop', text: '放置【T5557 卡 #2】到感应区，开天线并确保其处于未加密状态。' },
      { id: 'cmd_gen', text: '输入自定义十进制卡号和厂商码（0~255，1 字节），点击【生成 8 字节配置】查看 EM4100 校验帧。' },
      { id: 'cmd_make', text: '点击【新卡参数写入】（0x0C 0x11）烧写至 T5557 卡（切换为 EM4100 模拟模式）。' },
      { id: 'cmd_read', text: '点击【读取新卡号】（0x0C 0x01），验证读回的卡号与刚刚制作的完全一致！' },
    ],
  },
  {
    id: 'lf-7',
    code: '1.7',
    chapter: 'lf125k',
    title: '低频卡门禁系统综合实验',
    requiredModules: ['lf125k', 'stepperMotor'],
    setupSlots: { SL01T: 'lf125k', SL02T: 'stepperMotor' },
    recommendedProp: 'lf-em1',
    isComprehensive: true,
    objective: '构建完整的低频 RFID 门禁闭环：授权卡注册、刷卡鉴权、联动步进电机模块（00 00 02 0B）90° 开门及非法卡声光报警。',
    theory: '上位机读取卡号（0x0C 0x01）并与本地白名单比对：合法用户下发 0x06 0x59 至步进电机模块转动门锁；非法卡片拒绝开门并触发蜂鸣器报警（注：遵循实验指导书向 00 00 03 01 发 0x06 0x2D；实板 C# 源码 125GateApp 亦可外接 00 00 02 05 声光报警器）。',
    steps: [
      { id: 'mount', text: '将【125K 低频模块】装入 SL01T，从 2号箱装入【STM32 执行器驱动】(SL02T) 与【I/O 报警模块】(SL03T)，上电开串口。' },
      { id: 'cmd_reg', text: '放置 EM4100 卡 #1，点击【获取卡号并注册】加入白名单。' },
      { id: 'cmd_open', text: '选择步进/舵机/电插锁执行方式，点击【刷卡通行验证】开门；换用未注册卡 #2 触发 2号箱 0x06 0x5B 声光报警！' },
    ],
  },

  // ============ 第 2 章：13.56M 高频识别（7个） ============
  {
    id: 'hf-1',
    code: '2.1',
    chapter: 'hf1356m',
    title: '高频串口测试、天线开关及协议设置实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    objective: '掌握 NXP CLRC632 高频双协议读写器的串口通信、13.56 MHz 天线开关及 ISO14443A / ISO15693 工作协议切换。',
    theory: '高频模块地址为 00 00 03 02。除 0x0C 0x17 串口测试和 0x0C 0x19 天线开关外，0x0C 0x99 参数 0x01 切换为 ISO15693（ICODE 标签），0x02 切换为 ISO14443A（M1 卡），且固件在协议初始化后自动打开射频天线。',
    steps: [
      { id: 'mount', text: '将【13.56M 高频模块】安装至 SL01T（或任意小槽 SL01T~SL06T），上电并打开 57600 bps 串口。' },
      { id: 'cmd_test', text: '点击【串口通信测试】（0x0C 0x17）确认与 00 00 03 02 通信正常。' },
      { id: 'cmd_ant', text: '点击【天线开】（0x0C 0x19）激发射频场，分别测试【14443A 协议】与【15693 协议】切换（0x0C 0x99）。' },
    ],
  },
  {
    id: 'hf-2',
    code: '2.2',
    chapter: 'hf1356m',
    title: '高频 14443A 卡激活与休眠实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    recommendedProp: 'hf-m1-1',
    objective: '掌握 ISO14443A Mifare S50 卡片的完整状态机：IDLE → 寻卡(REQA) → 防碰撞(Anticoll) → 选中(Select) → 休眠(Halt)。',
    theory: '0x0C 0xB9 返回卡片类型 ATQA（02 00 表示 Mifare One S50）；0x0C 0xBB 防碰撞返回 4 字节 UID；0x0C 0xBD 选中激活卡片；0x0C 0xC1 使卡片进入 HALT 休眠态（休眠后需重新放卡或唤醒）。',
    steps: [
      { id: 'prop', text: '安装高频模块、开天线、设为 14443A 协议，并将【M1 14443A 卡 #1】放入天线区。' },
      { id: 'cmd_req', text: '按顺序执行【寻卡类型】(0x0C 0xB9) → 【防碰撞读卡】(0x0C 0xBB) → 【选中】(0x0C 0xBD)。' },
      { id: 'cmd_halt', text: '点击【休眠】(0x0C 0xC1) 使卡片休眠，验证休眠态下寻卡不再响应，移开重放后可再次唤醒。' },
    ],
  },
  {
    id: 'hf-3',
    code: '2.3',
    chapter: 'hf1356m',
    title: '高频 14443A 卡密钥验证及读写操作实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    recommendedProp: 'hf-m1-1',
    objective: '掌握 Mifare S50 卡片 16 扇区×4 块存储结构、扇区密钥认证及 16 字节块数据读写。',
    theory: '先用 0x0C 0xD3 一键激活获取 UID，再发 0x0C 0xC3 携带 [扇区号(0~15), 相对块号(0~3), 6字节密钥(默认FF×6，固件按 Key B 认证), 4字节UID] 完成认证；认证后用 0x0C 0xC7 [扇区号, 相对块号, 0x10] 读块、0x0C 0xC5 [扇区号, 相对块号, 0x10, 16B数据] 写块。',
    steps: [
      { id: 'prop', text: '开天线、切 14443A 协议(0x0C 0x99=02)并放置【M1 卡 #1】，点击【激活】(0x0C 0xD3)。' },
      { id: 'cmd_auth', text: '选择扇区与块号（如扇区 1 块 1，绝对块 #5），使用默认密钥 FF FF FF FF FF FF 点击【密钥认证】(0x0C 0xC3)。' },
      { id: 'cmd_rw', text: '编辑 16 字节块数据执行【写块】(0x0C 0xC5)，再点击【读块】(0x0C 0xC7) 核对回读结果。' },
    ],
  },
  {
    id: 'hf-4',
    code: '2.4',
    chapter: 'hf1356m',
    title: '高频 15693 卡读卡实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    recommendedProp: 'hf-icode-1',
    objective: '掌握 ISO15693 疏耦合标签（ICODE SLI）的多卡防碰撞清点、获取卡系统信息与静默操作。',
    theory: '切换到 15693 协议（0x0C 0x99=01）后，0x0C 0x9B 清点感应区内所有 ICODE 标签的 8 字节 UID（支持同时放 2 张卡！）；0x0C 0xA5 读取 DSFID、AFI、块数(28块)和块大小(4B)；0x0C 0x9D 使指定 UID 静默。',
    steps: [
      { id: 'prop', text: '开天线并切换至【15693 协议】，在感应区放入 1 张或 2 张【ICODE 15693 标签】。' },
      { id: 'cmd_inv', text: '点击【卡清点】(0x0C 0x9B) 获取所有 8 字节 UID 列表。' },
      { id: 'cmd_info', text: '选中一张卡点击【获取信息】(0x0C 0xA5) 查看 AFI/DSFID/容量，再测试【卡静默】(0x0C 0x9D)。' },
    ],
  },
  {
    id: 'hf-5',
    code: '2.5',
    chapter: 'hf1356m',
    title: '高频 15693 卡选中及读写块操作实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    recommendedProp: 'hf-icode-1',
    objective: '掌握 ISO15693 地址模式（带 8 字节 UID）与选中模式（先 Select 后免 UID）的块读写差异。',
    theory: '地址模式使用 0x0C 0xA7 写 / 0x0C 0xA9 读（帧内携带 UID）；选中模式需先用 0x0C 0xA1 选中目标卡，再用 0x0C 0xAB 写 / 0x0C 0xAD 读，结束后 0x0C 0xA3 退出选中。',
    steps: [
      { id: 'cmd_inv', text: '切 15693 协议、放 ICODE 标签并点击【卡清点】获取 UID。' },
      { id: 'cmd_rw_addr', text: '勾选“地址模式”，设置起始块（如块 6）和块数，完成【写块】与【读块】。' },
      { id: 'cmd_rw_sel', text: '点击【选中】(0x0C 0xA1)，取消勾选切为“选中模式”，再次验证读写块并执行【退出选中】。' },
    ],
  },
  {
    id: 'hf-6',
    code: '2.6',
    chapter: 'hf1356m',
    title: '高频 15693 卡写 AFI 及 DSFID 操作实验',
    requiredModules: ['hf1356m'],
    setupSlots: { SL01T: 'hf1356m' },
    recommendedProp: 'hf-icode-1',
    objective: '理解 ISO15693 标签应用族标识符（AFI）与数据存储格式标识符（DSFID）的作用及写入命令。',
    theory: 'AFI（1字节）用于按应用领域过滤标签（如交通、图书）；DSFID（1字节）指示用户区数据结构。支持地址模式（0x0C 0xB1/0xB5）和选中模式（0x0C 0xB3/0xB7）修改。',
    steps: [
      { id: 'cmd_inv', text: '切 15693 协议、放 ICODE 标签并【卡清点】。' },
      { id: 'cmd_afi', text: '填入新的 1 字节 AFI（如 0x23）和 DSFID（如 0x22），执行【写入 AFI】与【写入 DSFID】。' },
      { id: 'cmd_info', text: '点击【获取信息】(0x0C 0xA5) 验证标签中的 AFI/DSFID 字段已更新。' },
    ],
  },
  {
    id: 'hf-7',
    code: '2.7',
    chapter: 'hf1356m',
    title: '高频 14443A 卡停车收费综合应用实验',
    requiredModules: ['hf1356m', 'stepperMotor'],
    setupSlots: { SL01T: 'hf1356m', SL02T: 'stepperMotor' },
    recommendedProp: 'hf-m1-1',
    isComprehensive: true,
    objective: '运用 M1 卡电子钱包指令（初始化/充值/查询/扣款）实现完整的智慧停车场进出场自动计费与道闸控制。',
    theory: '使用 0x0C 0xC9 初始化钱包块、0x0C 0xCB 充值、0x0C 0xCD 查询余额、0x0C 0xD1 出场扣款，并跨箱调用 2号箱执行器驱动模块 (00 00 02 0B) 的步进电机 0x06 0x59 与 PWM 舵机 0x06 0x51 抬杆放行。',
    steps: [
      { id: 'mount', text: '将 3号箱【13.56M 高频模块】装入 SL01T、2号箱【STM32 执行器驱动模块 (含步进/舵机)】装入 SL02T，放上 M1 卡 #1。' },
      { id: 'cmd_wallet', text: '依次执行【初始化钱包】(0x0C 0xC9) → 【充值 50 元】(0x0C 0xCB) → 【查询余额】(0x0C 0xCD)。' },
      { id: 'cmd_park', text: '选好驱动方式（双联动/PWM舵机/步进），点【刷卡入场】与【刷卡出场扣费】实时联动 2号箱执行器与波形！' },
    ],
  },

  // ============ 第 3 章：900M 超高频识别（6个） ============
  {
    id: 'uhf-1',
    code: '3.1',
    chapter: 'uhf900m',
    title: '超高频串口测试及获取阅读器模块信息实验',
    requiredModules: ['uhf900m'],
    setupSlots: { SL01T: 'uhf900m' },
    objective: '掌握 900M 超高频阅读器（RS485 地址 00 00 03 03）的串口连接测试与硬件/固件版本信息查询。',
    theory: '0x0C 0x17 测试串口通信；0x0C 0x27 查询超高频基带模组的硬件版本、固件版本及制造商编号（0x0C 0x28 回复 7 字节信息）。',
    steps: [
      { id: 'mount', text: '将【900M 超高频模块】吸附至 SL01T（或任意小槽 SL01T~SL06T），上电并打开 57600 bps 串口。' },
      { id: 'cmd_test', text: '点击【串口通信测试】(0x0C 0x17)。' },
      { id: 'cmd_info', text: '点击【获取阅读器信息】(0x0C 0x27) 查看软硬件版本与天线状态。' },
    ],
  },
  {
    id: 'uhf-2',
    code: '3.2',
    chapter: 'uhf900m',
    title: '超高频阅读器频率、功率参数实验',
    requiredModules: ['uhf900m'],
    setupSlots: { SL01T: 'uhf900m' },
    objective: '掌握 UHF 工作频段标准（0x00 中国 920~925 / 0x01 中国 840~845 / 0x02 欧洲 ETSI / 0x03 定频 922 / 0x04 自定义）及发射功率（5~26 dBm）配置对识别距离的影响。',
    theory: '0x0C 0x3D/0x41 读写 7 字节工作频段参数；0x0C 0x39/0x3B 读写射频输出功率（dBm）。当发射功率调得过低（<8 dBm）时，标签将因能量不足无法响应轮询！',
    steps: [
      { id: 'cmd_freq', text: '选择频段地区（如 0x00 中国 920-925MHz）点击【设置频率】(0x0C 0x3D)，再点击【读取频率】(0x0C 0x41) 验证。' },
      { id: 'cmd_pwr', text: '拖动发射功率滑块，执行【功率设置】(0x0C 0x39) 与【功率读取】(0x0C 0x3B)。' },
    ],
  },
  {
    id: 'uhf-3',
    code: '3.3',
    chapter: 'uhf900m',
    title: '超高频电子标签轮询操作实验',
    requiredModules: ['uhf900m'],
    setupSlots: { SL01T: 'uhf900m' },
    recommendedProp: 'uhf-tag-1',
    objective: '掌握 EPC Gen2 标签的单次寻卡、单卡循环轮询与多卡防碰撞高速循环轮询机制。',
    theory: '0x0C 0x01 执行单次寻卡返回 14B UII（2B PC + 12B EPC）；0x0C 0x03 控制循环轮询（0x01 启动 / 0x02 停止），阅读器通过 0x0C 0x2B 持续主动上报盘点到的 UII 与 RSSI。',
    steps: [
      { id: 'prop', text: '在感应区放入 1~3 张【UHF GEN2 标签】，确保发射功率 ≥ 8 dBm。' },
      { id: 'cmd_single', text: '点击【单次寻卡】(0x0C 0x01) 读取单张 UII/EPC。' },
      { id: 'cmd_loop', text: '点击【多卡循环启动】(0x0C 0x03=01) 观察实时盘点计数与 0x0C 0x2B 上报流，最后点击【停止】(0x0C 0x03=02)。' },
    ],
  },
  {
    id: 'uhf-4',
    code: '3.4',
    chapter: 'uhf900m',
    title: '超高频电子标签锁定与解锁实验',
    requiredModules: ['uhf900m'],
    setupSlots: { SL01T: 'uhf900m' },
    recommendedProp: 'uhf-tag-1',
    objective: '掌握 EPC Gen2 标签各存储区（1 灭活密钥 / 2 存取密钥 / 3 UII(EPC) / 4 TID / 5 USER）的锁定（0x0C 0x35）与解锁（0x0C 0x37）保护机制。',
    theory: '0x0C 0x35 / 0x37 参数为 19 字节（0x13）：[区域编号(1~5), 14B UII(2B PC + 12B EPC), 4B 访问密码]。锁定某区后写操作被拒绝，解锁后恢复可写。',
    steps: [
      { id: 'cmd_single', text: '放入 UHF 标签并点击【单次寻卡】锁定目标 EPC。' },
      { id: 'cmd_lock', text: '选择要锁定的存储区（如 USER 区）并输入 4 字节访问密码（默认 00 00 00 00），点击【锁定】(0x0C 0x35)。' },
      { id: 'cmd_unlock', text: '点击【解锁】(0x0C 0x37) 恢复写权限，观察标签锁定状态指示。' },
    ],
  },
  {
    id: 'uhf-5',
    code: '3.5',
    chapter: 'uhf900m',
    title: '超高频电子标签数据存储区读写实验',
    requiredModules: ['uhf900m'],
    setupSlots: { SL01T: 'uhf900m' },
    recommendedProp: 'uhf-tag-1',
    objective: '深入理解 EPC Gen2 四大存储体（0:Reserved / 1:EPC / 2:TID只读 / 3:USER），掌握指定 UID 与不指定 UID 两种读写指令。',
    theory: '指定 UID 读写用 0x0C 0x2D/0x31，不指定 UID 读写用 0x0C 0x89/0x8B。以字（Word = 2 字节）为单位寻址，TID 区出厂固化只读，写 TID 将返回拒绝错误。',
    steps: [
      { id: 'cmd_single', text: '放入 UHF 标签并【单次寻卡】获取目标 EPC。' },
      { id: 'cmd_write', text: '选择存储区（如 USER 区）、起始字地址和写入 HEX 数据，执行【写入】(0x0C 0x2D / 0x89)。' },
      { id: 'cmd_read', text: '执行【读取】(0x0C 0x31 / 0x8B) 核对数据，并可尝试写 TID 区体验硬件只读保护。' },
    ],
  },
  {
    id: 'uhf-6',
    code: '3.6',
    chapter: 'uhf900m',
    title: '超高频电子标签 ETC 综合实验',
    requiredModules: ['uhf900m', 'stepperMotor'],
    setupSlots: { SL01T: 'uhf900m', SL02T: 'stepperMotor' },
    recommendedProp: 'uhf-tag-1',
    isComprehensive: true,
    objective: '构建高速公路不停车电子收费（ETC）仿真系统：车牌/EPC 绑定、充值、高速入口识别、出口扣费与步进电机抬杆。',
    theory: '利用 900M 远距离快读特性：车辆注册后点击【出发启动】(0x0C 0x95) 触发入口上行位置帧 0x0C 0x97；点击【到达启动】触发出口计费扣款并下发 0x06 0x59 抬杆。',
    steps: [
      { id: 'mount', text: '装配 3号箱【900M 超高频】(SL01T) 与 2号箱【STM32 执行器驱动模块 (步进/舵机)】(SL02T)，放置 UHF 车载标签。' },
      { id: 'cmd_reg', text: '点击【获取卡号】，绑定车牌号（如 京A·88888）并充值通行费。' },
      { id: 'cmd_etc', text: '依次点击【出发启动】（模拟进高速）与【到达启动】（模拟出收费站自动扣费并联动 2号箱舵机/步进抬杆）！' },
    ],
  },

  // ============ 第 4 章：2.4G 微波识别（4个） ============
  {
    id: 'rf24g-1',
    code: '4.1',
    chapter: 'rf24g',
    title: '2.4G 有源阅读器参数实验',
    requiredModules: ['rf24gReader'],
    setupSlots: { SL01T: 'rf24gReader' },
    objective: '掌握 2.4G 有源阅读器（nRF24LE1）的串口测试、阅读器 ID/信道(0~60)/通信速率(1~3)/功率(1~4)读取与修改及远程软重启。',
    theory: '阅读器有线地址 00 00 03 04，无线 ID 形如 81 xx xx xx。0x0C 0x45 读取参数、0x0C 0x43 设置参数（信道 0~60；速率 1=250K / 2=1M / 3=2M；功率 1=0dBm / 2=-6dBm / 3=-12dBm / 4=-18dBm）、0x0C 0x47 重启生效。',
    steps: [
      { id: 'mount', text: '将【2.4G 有源阅读器】吸附至 SL01T（或任意小槽 SL01T~SL06T），上电并打开 57600 bps 串口。' },
      { id: 'cmd_test', text: '点击【串口通信测试】(0x0C 0x17) 和【参数读取】(0x0C 0x45)。' },
      { id: 'cmd_set', text: '调整无线信道（0~60，例程默认 55）或发射功率，点击【参数设置】(0x0C 0x43) 并【重启阅读器】(0x0C 0x47)。' },
    ],
  },
  {
    id: 'rf24g-2',
    code: '4.2',
    chapter: 'rf24g',
    title: '2.4G 有源标签参数实验',
    requiredModules: ['rf24gReader', 'rf24gTag'],
    setupSlots: { SL01T: 'rf24gReader', SL02T: 'rf24gTag' },
    objective: '掌握阅读器通过串口转发帧（0x0B/0x83）无线搜索 2.4G 有源标签，并远程读取、修改与重启有源标签参数。',
    theory: '有源标签无线 ID 为 82 xx xx xx，必须上电（装在左侧小槽或切 BAT 电池供电）且无线信道与空中速率同时与阅读器一致，0x0C 0x4D 才能搜索到（0x0C 0x4E 返回 4B 标签ID + 4B 标签ID + 2B 电池电压）。',
    steps: [
      { id: 'mount', text: '将【2.4G 有源阅读器】装入 SL01T，【2.4G 有源标签】装入左侧小槽 SL02T（或开启其 BAT 电池供电）。' },
      { id: 'cmd_search', text: '点击【搜索标签】(0x0C 0x4D) 发现在线 2.4G 标签并查看其电池电压（如 3.13 V）。' },
      { id: 'cmd_param', text: '执行【读取标签参数】(0x0C 0x4B)、【设置标签参数】(0x0C 0x49) 与【重启标签】(0x0C 0x55)。' },
    ],
  },
  {
    id: 'rf24g-3',
    code: '4.3',
    chapter: 'rf24g',
    title: '2.4G 有源标签存储区读写实验',
    requiredModules: ['rf24gReader', 'rf24gTag'],
    setupSlots: { SL01T: 'rf24gReader', SL02T: 'rf24gTag' },
    objective: '掌握通过 2.4GHz 微波链路远程读写有源标签内部非易失性 EEPROM 存储区（起始地址 0xFB00）。',
    theory: '指令 0x0C 0x53（写）和 0x0C 0x51（读）以 0x0B 转发类型发送，携带 [4字节标签ID, 2字节起始地址(如 FB 00), 1字节长度, 数据]。',
    steps: [
      { id: 'cmd_search', text: '确认阅读器与有源标签信道一致并点击【搜索标签】。' },
      { id: 'cmd_write', text: '设置地址（如 FB00）与写入内容（如 43 46 / 自定义 HEX），点击【写入数据】(0x0C 0x53)。' },
      { id: 'cmd_read', text: '点击【读取数据】(0x0C 0x51) 核对标签 EEPROM 中保存的数据。' },
    ],
  },
  {
    id: 'rf24g-4',
    code: '4.4',
    chapter: 'rf24g',
    title: '2.4G 有源标签控制实验',
    requiredModules: ['rf24gReader', 'rf24gTag'],
    setupSlots: { SL01T: 'rf24gReader', SL02T: 'rf24gTag' },
    isComprehensive: true,
    objective: '实现 2.4G 有源标签的远程声光寻物控制：通过无线指令实时点亮/熄灭标签板载 LED 及触发蜂鸣器报警。',
    theory: '上位机下发 0x06 0x31（LED 控制）和 0x06 0x2D（蜂鸣器控制）经 2.4G 阅读器转发至目标标签；观察左侧底座上的 2.4G 有源标签实拍板同步亮灯和蜂鸣！',
    steps: [
      { id: 'cmd_search', text: '装配阅读器与有源标签，点击【搜索标签】锁定目标标签 ID。' },
      { id: 'cmd_led', text: '点击【LED 开 / 关】(0x06 0x31)，观察左侧 2.4G 标签板上的 LED 指示灯同步亮灭。' },
      { id: 'cmd_beep', text: '点击【蜂鸣器开 / 关】(0x06 0x2D)，观察标签板载蜂鸣器声波提示与远程寻物面板状态。' },
    ],
  },

  // ============ 第 5 章：智能条码识别（4个） ============
  {
    id: 'bc-1',
    code: '5.1',
    chapter: 'barcode',
    title: '条码设备串口连接测试实验',
    requiredModules: ['barcode'],
    setupSlots: { SL01T: 'barcode' },
    objective: '掌握智能条码识别模块（RS485 地址 00 00 03 06）串口通信测试、解码引擎固件版本读取及恢复出厂设置。',
    theory: '0x0C 0x17 串口握手；0x0C 0x71 读取扫码引擎固件版本号（0x0C 0x72 返回 ASCII “FW v2.1.37”）；0x0C 0x87 恢复默认出厂配置。',
    steps: [
      { id: 'mount', text: '将【智能条码识别模块】吸附至 SL01T（或任意小槽 SL01T~SL06T），上电并打开 57600 bps 串口。' },
      { id: 'cmd_test', text: '点击【串口通信测试】(0x0C 0x17)。' },
      { id: 'cmd_ver', text: '依次点击【读取条码版本】(0x0C 0x71) 与【恢复出厂设置】(0x0C 0x87)。' },
    ],
  },
  {
    id: 'bc-2',
    code: '5.2',
    chapter: 'barcode',
    title: '条码识读参数实验',
    requiredModules: ['barcode'],
    setupSlots: { SL01T: 'barcode' },
    recommendedProp: 'bc-qr-ft',
    objective: '掌握条码扫码引擎的识读模式（1~5）、连续识读间隔（1~4）及双白光补光 LED 照明模式（1~3）配置。',
    theory: '0x0C 0x73 设置识读模式（1 一次触发 / 2 按键保持 / 3 开关持续 / 4 持续识读 / 5 自动感应）；0x0C 0x75 设置重复读码间隔（1 无间隔 / 2 0.5s / 3 1s / 4 2s）；0x0C 0x77 设置补光灯（1 常亮 / 2 无照明 / 3 识读时亮）。',
    steps: [
      { id: 'cmd_mode', text: '选择识读模式（如 5 自动感应 / 4 持续识读）并点击【设置识读模式】(0x0C 0x73)。' },
      { id: 'cmd_int', text: '选择持续识读间隔档位（如 2 = 0.5s / 4 = 2s）并点击【设置间隔】(0x0C 0x75)。' },
      { id: 'cmd_light', text: '切换补光模式（1 常亮 / 2 无照明 / 3 识读时亮，0x0C 0x77），观察补光灯变化并测试扫码上传(0x0C 0x8D)。' },
    ],
  },
  {
    id: 'bc-3',
    code: '5.3',
    chapter: 'barcode',
    title: '条码识读选择实验',
    requiredModules: ['barcode'],
    setupSlots: { SL01T: 'barcode' },
    recommendedProp: 'bc-1d-ean',
    objective: '掌握实板条码引擎的 4 档码制选择策略（允许所有码 / 默认类型 / 禁止一维码 / 允许一维码）。',
    theory: '0x0C 0x79 参数严格对应实板枚举：1=允许所有码、2=默认类型、3=禁止一维码、4=允许一维码。设置为 3（禁止一维码）后，扫一维码不会触发 0x0C 0x8D 上传，而二维码仍可正常识读。',
    steps: [
      { id: 'cmd_sel', text: '选择码制策略（如【3: 禁止一维码】或【1: 允许所有码】），点击【设置识读类型】(0x0C 0x79)。' },
      { id: 'cmd_scan', text: '在道具托盘依次点击【一维码标签】与【二维码标签】对准扫码窗，验证码制过滤效果。' },
    ],
  },
  {
    id: 'bc-4',
    code: '5.4',
    chapter: 'barcode',
    title: '条码识读付费综合实验',
    requiredModules: ['barcode'],
    setupSlots: { SL01T: 'barcode' },
    recommendedProp: 'bc-pay-100',
    isComprehensive: true,
    objective: '构建完整的条码扫码收银付费系统：账户充值、余额查询、启动付款、扫描付款码上传金额及 6 位支付密码校验扣款。',
    theory: '0x0C 0x7B 充值、0x0C 0x91 查余额、0x0C 0x81 启动付款等待扫码 → 扫描 ftpay-0100 解析 4 位数字为 100（0x00 0x64，即 ¥1.00 / 100分）上传 0x0C 0x7D → 下发 0x0C 0x83 支付密码（默认 123456）完成扣款！',
    steps: [
      { id: 'cmd_topup', text: '先点击【充值】(0x0C 0x7B) 和【查询余额】(0x0C 0x91) 确认账户余额。' },
      { id: 'cmd_paystart', text: '点击【启动付款】(0x0C 0x81)，然后在道具栏点击【付款码 ftpay-0100 (¥1.00 / 100分)】扫码上传金额 0x00 0x64。' },
      { id: 'cmd_pin', text: '输入 6 位支付密码（默认 123456，可在烧录源码中修改，支持前导零！）点击【确认支付】(0x0C 0x83) 完成交易。' },
    ],
  },

  // ============ 第 6 章：智能指纹识别（3个） ============
  {
    id: 'fp-1',
    code: '6.1',
    chapter: 'fingerprint',
    title: '指纹录入、删除实验',
    requiredModules: ['fingerprint'],
    setupSlots: { SL01T: 'fingerprint' },
    recommendedProp: 'fp-user1',
    objective: '掌握光学指纹识别模块（RS485 地址 00 00 03 05）的双次采图、生成特征、特征合并模板、入库存储及删除/清空全流程。',
    theory: '完整指纹注册需 2 次按压：第 1 次采图(0x0C 0x57)→生成特征存 CharBuffer1(0x0C 0x59=01)；第 2 次采图→生成特征存 CharBuffer2(0x0C 0x59=02)→合并生成模板(0x0C 0x61)→存至页号(0x0C 0x63)。',
    steps: [
      { id: 'mount', text: '将【智能指纹识别模块】吸附至 SL01T（或任意小槽 SL01T~SL06T），上电打开 57600 bps 串口并做【通信测试】(0x0C 0x17)。' },
      { id: 'cmd_enroll1', text: '按住道具栏【手指 1（张三）】，点击【录入图像】→【生成特征 Buf1】。' },
      { id: 'cmd_enroll2', text: '再次点击【录入图像】→【生成特征 Buf2】→【生成模板】(0x0C 0x61)→【存储模板】(0x0C 0x63) 至页号 #1。' },
      { id: 'cmd_del', text: '在右侧模板库查看已存指纹，可测试【删除指纹】(0x0C 0x69) 或【清空指纹】(0x0C 0x6D)。' },
    ],
  },
  {
    id: 'fp-2',
    code: '6.2',
    chapter: 'fingerprint',
    title: '指纹搜索验证实验',
    requiredModules: ['fingerprint'],
    setupSlots: { SL01T: 'fingerprint' },
    recommendedProp: 'fp-user1',
    objective: '掌握 1:N 指纹高速比对流程：采集待测指纹 → 生成特征 → 搜索指纹库并返回命中页号与相似度得分。',
    theory: '上位机执行采图(0x0C 0x57)、生成特征(0x0C 0x59)后，发送 0x0C 0x5D [BufID, 起始页, 搜索页数]；模块比对得分达到固件阈值（默认 ≥60）时返回匹配页号。',
    steps: [
      { id: 'prop', text: '确保指纹库中已存有至少 1 枚模板（系统已预置或刚在 6.1 录入），在道具栏选择要按压的手指。' },
      { id: 'cmd_verify', text: '依次执行【录入图像】→【生成特征】→【搜索指纹】(0x0C 0x5D)。' },
      { id: 'cmd_compare', text: '对比换用【陌生手指（未录入）】验证失败的返回结果。' },
    ],
  },
  {
    id: 'fp-3',
    code: '6.3',
    chapter: 'fingerprint',
    title: '指纹智能锁综合应用实验',
    requiredModules: ['fingerprint', 'stepperMotor'],
    setupSlots: { SL01T: 'fingerprint', SL02T: 'stepperMotor' },
    recommendedProp: 'fp-user1',
    isComprehensive: true,
    objective: '构建完整的生物识别指纹智能门锁：合法手指按压自动采图比对并联动步进电机 0x06 0x59 开锁；连续非法按压触发蜂鸣器报警。',
    theory: '一键验证流程自动串联 0x0C 0x57 → 0x0C 0x59 → 0x0C 0x5D；比对成功后向 00 00 02 0B 下发 0x06 0x59 旋转开锁；失败累计达阈值（可在固件宏 MAX_FAIL_ALARM_COUNT 调整，设为 1 即与指导书单次失败即报警一致）后下发 0x06 0x2D 启动报警。',
    steps: [
      { id: 'mount', text: '装配 3号箱【智能指纹模块】(SL01T)、2号箱【STM32 执行器】(SL02T) 与【I/O 报警模块】(SL03T)，上电开串口。' },
      { id: 'cmd_unlock', text: '按压已录入的【手指 1】并点击【按压开锁】，联动 2号箱步进/舵机/电插锁开锁！' },
      { id: 'cmd_alarm', text: '换用【陌生手指】连续尝试开锁 3 次，体验跨箱下发 0x06 0x5B 触发 I/O 声光报警！' },
    ],
  },
]

export function getExperimentById(id: string): ExperimentSpec {
  return EXPERIMENTS.find((e) => e.id === id) ?? EXPERIMENTS[0]
}

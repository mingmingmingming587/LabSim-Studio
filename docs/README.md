# LabSim-Studio 配套技术资料库

本目录收录 **SeaIOT-FTable-02 自动识别与物联网实验台** 精选原厂硬件原理图、核心芯片/模组数据手册、仿真平台操作手册与协议速查文档（均已去重并按统一规范重命名，适合配合网页端「实板工程源码」面板对照学习）。

---

## 一、快速导航

| 目录 / 文档 | 内容说明 |
| --- | --- |
| [protocol-reference.md](protocol-reference.md) | 泛太 RS485 CRC8 通信帧结构、8 块模块默认地址/波特率、实板 Keil/C51 入口对照表 |
| `manuals/` | 仿真实验平台图文使用手册（PDF / DOCX） |
| `schematics/` | STM32F103CB 核心板与 7 块识别模块硬件原理图（8 份 PDF） |
| `datasheets/` | 主控芯片与各射频/条码/指纹模组数据手册及接口规范（6 份 PDF） |
| `study/` | 教材课后题参考答案与 RFID 课程考核题库（3 份） |

---

## 二、目录明细

### 1. 平台使用手册 (`manuals/`)
- [SeaIOT-FTable-02-仿真平台使用手册.pdf](manuals/SeaIOT-FTable-02-仿真平台使用手册.pdf)
- [SeaIOT-FTable-02-仿真平台使用手册.docx](manuals/SeaIOT-FTable-02-仿真平台使用手册.docx)

### 2. 硬件原理图 (`schematics/`)
| 编号 | 文件 | 对应仿真模块 / 实板硬件 |
| --- | --- | --- |
| 00 | [00-MCU核心板-STM32F103CB-原理图.pdf](schematics/00-MCU核心板-STM32F103CB-原理图.pdf) | 通用 STM32F103CBT6 核心板（USART1 / RS485 / J-Link SWD） |
| 01 | [01-125K低频识别模块-V1.1-原理图.pdf](schematics/01-125K低频识别模块-V1.1-原理图.pdf) | `RFID-125K-V1.1`（SL-RFMOD T08ID + 125 kHz 铜线圈） |
| 02 | [02-13.56M高频识别模块-V1.1-原理图.pdf](schematics/02-13.56M高频识别模块-V1.1-原理图.pdf) | `RFID-13.56M-V1.1`（NXP CLRC632 + PCB 天线） |
| 03 | [03-900M超高频识别模块-V1.1-原理图.pdf](schematics/03-900M超高频识别模块-V1.1-原理图.pdf) | `RFID-900M-V1.1`（RLM UHF 基带 + 陶瓷天线） |
| 04 | [04-2.4G有源阅读器模块-V1.1-原理图.pdf](schematics/04-2.4G有源阅读器模块-V1.1-原理图.pdf) | `RFID-2.4G/RED-V1.1`（STM32 透传 + nRF24LE1） |
| 05 | [05-2.4G有源标签模块-V1.1-原理图.pdf](schematics/05-2.4G有源标签模块-V1.1-原理图.pdf) | `RFID-2.4G/TAG-V1.1`（nRF24LE1 + CR2032 电池供电） |
| 06 | [06-智能条码识别模块-V1.1-原理图.pdf](schematics/06-智能条码识别模块-V1.1-原理图.pdf) | `ID-BAC-V1.1`（CMOS 扫码模组 + 双白光补光灯） |
| 07 | [07-智能指纹识别模块-V1.1-原理图.pdf](schematics/07-智能指纹识别模块-V1.1-原理图.pdf) | `ID-FIP-V1.1`（光学指纹模组 + USART2） |

### 3. 芯片与模组数据手册 (`datasheets/`)
- [STM32F103CB-微控制器数据手册.pdf](datasheets/STM32F103CB-微控制器数据手册.pdf)
- [125K-SL-RFMOD-射频模块开发手册.pdf](datasheets/125K-SL-RFMOD-射频模块开发手册.pdf)
- [900M-RLM-通信接口定义.pdf](datasheets/900M-RLM-通信接口定义.pdf)
- [900M-RLM-Select应用笔记-AN012.pdf](datasheets/900M-RLM-Select应用笔记-AN012.pdf)
- [条码-UART影像式识读模组用户手册-V1.10.pdf](datasheets/条码-UART影像式识读模组用户手册-V1.10.pdf)
- [指纹-R302光学指纹模组用户手册.pdf](datasheets/指纹-R302光学指纹模组用户手册.pdf)

### 4. 课程学习与考核参考 (`study/`)
- [RFID应用技术-课后题参考答案.pdf](study/RFID应用技术-课后题参考答案.pdf)
- [RFID射频识别技术-模拟试题.doc](study/RFID射频识别技术-模拟试题.doc)
- [RFID技术课程-考核试题库.doc](study/RFID技术课程-考核试题库.doc)

---

## 三、未纳入 Git 仓库的大体积配套资料说明

为保持仓库轻量与克隆速度，以下大体积多媒体/安装包未放入 Git：
- 官方 31 项教学演示视频（约 1.02 GB `.mp4`）与 42 份教学 PPT（约 80 MB）；
- 未压缩原版 Word 实验指导书（约 65 MB，其全部 31 项实验步骤与报文样例已结构化内置在仿真平台中）；
- 第三方桌面软件安装包（Visual Studio 2015 光盘镜像、`setupV20210528.exe`）与 Keil 编译中间产物 `OBJ/`（38 份实板核心源码已提取转码为 UTF-8 JSON 存放于 `public/real-sources/`）。

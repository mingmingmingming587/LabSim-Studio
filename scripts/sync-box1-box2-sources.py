"""
从官方课程资料目录提取 1 号实验箱（ZigBee）与 2 号实验箱（CC2530 / STM32 传感器与执行器）
精简核心源码（自动 GB18030/GBK/UTF-8 转码 + 函数符号索引），生成按模块懒加载 JSON 至 public/real-sources/。

用法:
  python scripts/sync-box1-box2-sources.py [可选: 官方03-课程资源路径] [可选: 04光照解压目录]
"""
import json
import os
import re
import sys
import zipfile

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT_DIR, "public", "real-sources")
DEFAULT_RES = r"d:\华北科技项目20230911\01-物联网技术基础实验开发平台SeaIOT-FTable-02(70套)\03-课程资源"
RES_ROOT = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("FTABLE_RES_ROOT", DEFAULT_RES)
RAR_LIGHT_DIR = (
    sys.argv[2]
    if len(sys.argv) > 2
    else r"C:\Users\lmy21\.gemini\antigravity\brain\5c88e4f0-57a1-468f-a4e8-51ff9061b5a7\scratch\cc2530_light_rar"
)

SKIP_KEYWORDS = {
    "if", "else", "for", "while", "switch", "catch", "sizeof", "return",
    "case", "do", "lock", "using", "foreach", "typeof", "new",
}

C_FUNC_RE = re.compile(
    r"^\s*(?:(?:static|inline|extern|unsigned|signed|const|volatile|void|int|char|short|long|float|double|u8|u16|u32|s8|s16|s32|uint8|uint16|uint32|int8|int16|int32|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|bit|BOOL|bool|afStatus_t|ZStatus_t)\s+\*?\s*)+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:interrupt\s+[A-Za-z0-9_]+\s*)?\{?\s*$"
)


def decode_source(buf: bytes) -> str:
    text = None
    for enc in ("utf-8-sig", "utf-8", "gb18030", "gbk", "latin1"):
        try:
            text = buf.decode(enc)
            break
        except Exception:
            pass
    if text is None:
        text = buf.decode("latin1", errors="replace")
    return (
        text.replace("\ufeff", "")
        .replace("\x00", "")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\t", "    ")
    )


def zname(info: zipfile.ZipInfo) -> str:
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode("cp437").decode("gb18030", "replace")
    except Exception:
        return info.filename


def extract_symbols(content: str, lang: str):
    if lang not in ("c", "csharp"):
        return []
    lines = content.split("\n")
    symbols = []
    in_block = False
    brace_depth = 0
    current = None

    for i, raw in enumerate(lines):
        clean = []
        j = 0
        n = len(raw)
        while j < n:
            if in_block:
                if raw[j] == "*" and j + 1 < n and raw[j + 1] == "/":
                    in_block = False
                    j += 2
                else:
                    j += 1
            elif raw[j] == "/" and j + 1 < n and raw[j + 1] == "*":
                in_block = True
                j += 2
            elif raw[j] == "/" and j + 1 < n and raw[j + 1] == "/":
                break
            else:
                clean.append(raw[j])
                j += 1

        clean_str = "".join(clean)
        trimmed = clean_str.strip()
        if not current and brace_depth == 0:
            m = C_FUNC_RE.match(trimmed)
            if m and m.group(1) not in SKIP_KEYWORDS and not trimmed.endswith(";"):
                has_brace = "{" in clean_str
                if not has_brace:
                    for k in range(i + 1, min(i + 4, len(lines))):
                        nt = lines[k].split("//", 1)[0].strip()
                        if not nt:
                            continue
                        if nt.startswith("{"):
                            has_brace = True
                        break
                if has_brace:
                    current = {
                        "name": m.group(1),
                        "startLine": i + 1,
                        "endLine": i + 1,
                        "signature": re.sub(r"\s*\{.*$", "", trimmed)[:96],
                        "openDepth": brace_depth,
                        "entered": False,
                    }

        for ch in clean_str:
            if ch == "{":
                brace_depth += 1
                if current and not current["entered"] and brace_depth > current["openDepth"]:
                    current["entered"] = True
            elif ch == "}":
                brace_depth = max(0, brace_depth - 1)
                if current and current["entered"] and brace_depth == current["openDepth"]:
                    current["endLine"] = i + 1
                    symbols.append({
                        "name": current["name"],
                        "startLine": current["startLine"],
                        "endLine": current["endLine"],
                        "signature": current["signature"],
                    })
                    current = None

    return symbols


def read_from_zip(zip_rel: str, match_suffix: str) -> str:
    zp = os.path.join(RES_ROOT, zip_rel)
    if not os.path.exists(zp):
        raise FileNotFoundError(f"Missing zip: {zp}")
    suffix_norm = match_suffix.replace("\\", "/").lower()
    with zipfile.ZipFile(zp, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            n = zname(info).replace("\\", "/").lower()
            if n.endswith(suffix_norm):
                return decode_source(zf.read(info))
    raise FileNotFoundError(f"Missing entry '{match_suffix}' inside {zp}")


def read_from_fs(base_dir: str, rel_suffix: str) -> str:
    target_norm = rel_suffix.replace("\\", "/").lower()
    for dp, _, files in os.walk(base_dir):
        for fn in files:
            p = os.path.join(dp, fn)
            rel = os.path.relpath(p, base_dir).replace("\\", "/").lower()
            if rel.endswith(target_norm):
                with open(p, "rb") as f:
                    return decode_source(f.read())
    raise FileNotFoundError(f"Missing extracted file '{rel_suffix}' in {base_dir}")


MANIFEST = {
    "zigbeeBasic": {
        "projectName": "ZStack-CC2530-2.4.0-1.4.0 (IAR EW8051)",
        "mcu": "TI CC2530F256 (增强型 8051 + IEEE 802.15.4 2.4GHz RF SoC)",
        "archNote": "基于 TI Z-Stack 2.4.0-1.4.0 OSAL 多任务协议栈：实验 1~8 覆盖多点自组网、广播/组播、Z-Sensor 15B 树状/星状拓扑、绑定传输、57600 串口透传、SHT10 温湿度采集及 0x06 0x5B 声光无线控制。",
        "files": [
            {"id": "Tools/f8wConfig.cfg", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验4 网络拓扑实验-星状图-树状图.zip", "entry": "Tools/CC2530DB/f8wConfig.cfg", "lang": "c", "role": "PAN_ID (0x0015)、DEFAULT_CHANLIST (信道11) 与加密密钥配置"},
            {"id": "Exp2_自组网/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验2 多点自组网实验.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 2 多点自组网与短地址/父地址 DEVID/SAddr/PAddr 上报"},
            {"id": "Exp3_广播组播/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验3 信息广播-组播实验.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 3 广播 PERIODIC_CLUSTERID 与组播 FLASH_GROUP (0x0001)"},
            {"id": "Exp4_拓扑/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验4 网络拓扑实验-星状图-树状图.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 4 Z-Sensor Monitor 15B 帧封装与 calcFCS 校验和"},
            {"id": "Exp6_串口收发/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验6 Z-Stack串口收发实验.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 6 MT_UART 57600bps 串口事件接收并无线转发"},
            {"id": "Exp7_温湿度/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验7 ZigBee温湿度无线采集实验.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 7 SHT10 温湿度周期事件与协调器 printf 汇总输出"},
            {"id": "Exp8_声光控制/SampleApp.c", "zip": r"04-无线通信技术\03 短距离无线通信-zigbee\04 源码\实验8 ZigBee声光无线控制实验.zip", "entry": "Source/SampleApp.c", "lang": "c", "role": "实验 8 泛太 0x06 0x5B 帧接收触发 HalBeepOnOff 声光控制"},
        ],
    },
    "zigbeeTransparent": {
        "projectName": "ZStack传感器透明传输源程序V2.45155.eww",
        "mcu": "TI CC2530F256 + SHT10 / TSL2581 / BMP180 / HX711 多传感器扩展",
        "archNote": "V2.4 透明传输协议栈，支持 0xCC..0xDD 信道/PAN_ID 查询与修改、0xFD/0xFA 类型码上报、补码校验及尾部 8 字节 IEEE 扩展地址。",
        "files": [
            {"id": "Source/GenericApp.c", "zip": r"04-无线通信技术ZigBee(新增资源)\ZStack传感器透明传输源程序V2.45155.zip", "entry": "Projects/GenericApp/Source/GenericApp.c", "lang": "c", "role": "V2.4 透传核心：0xCC/0xF0 配置帧、传感器条件编译采集与 0xFD 上报"},
            {"id": "Doc/ZigBee数据格式.txt", "zip": r"04-无线通信技术ZigBee(新增资源)\ZStack传感器透明传输源程序V2.45155.zip", "entry": "ZigBee数据格式2021-08-07 .txt", "lang": "c", "role": "官方 V2.4 透明传输协议格式定义与传感类型编码表 ('A'~0x0E)"},
        ],
    },
    "cc2530Sensor1": {
        "projectName": "CC2530传感器模块I (温湿度/振动/MQ135/光照/雨露)",
        "mcu": "TI CC2530F256 · RS485 ID: 00 00 02 11 · 57600bps",
        "archNote": "CC2530 传感器模块 I 上搭载 SHT10、SW-520D 振动、MQ-135 空气质量、TSL2581 光照与 HDS10 结露；全部复用 UART.c 的 sensor_s_report 封装泛太协议帧。",
        "files": [
            {"id": "01_温湿度/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\01 温湿度传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "读取 SHT10 温湿度，先后封装 0x04 0x02 与 0x04 0x1C 帧上报"},
            {"id": "02_振动/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\02 振动传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "检测 SW-520D 振动状态消抖并触发 0x04 0x28 开关量上报"},
            {"id": "03_空气质量/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\03 空气质量传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "MQ-135 状态采集与 0x04 0x7E 空气质量数字量上报"},
            {"id": "04_光照/main.c", "fs": RAR_LIGHT_DIR, "entry": "sensor/source/main.c", "lang": "c", "role": "TSL2581 I2C 光照强度 calculateLux 缩放 10 倍并以 0x04 0x48 上报"},
            {"id": "05_雨露/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\05 雨露传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "HDS10 雨露 ADC 采样与 0x04 0x2C 上报"},
            {"id": "common/UART.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\01 温湿度传感器实验.zip", "entry": "sensor/source/UART.c", "lang": "c", "role": "CC2530 UART0 57600 初始化、MakeCRC8 校验及 sensor_s_report 组帧"},
        ],
    },
    "cc2530Sensor2": {
        "projectName": "CC2530传感器模块II (霍尔/干簧管/红外/PIR/九轴)",
        "mcu": "TI CC2530F256 · RS485 ID: 00 00 02 12 · 57600bps",
        "archNote": "CC2530 传感器模块 II 集成磁敏（霍尔、干簧管）、光学（红外反射、热释电 PIR）与惯性姿态（MPU9250 九轴欧拉角/加速度/陀螺仪/磁力计）。",
        "files": [
            {"id": "06_霍尔/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\06 霍尔传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "AH49E 霍尔磁场 ADC 读取与 0x04 0x18 2字节传感值上报"},
            {"id": "07_干簧管/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\07 干簧管传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "GPS-14A 磁簧开关状态读取与 0x04 0x6E 上报"},
            {"id": "08_红外反射/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\08 红外反射传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "TCRT5000 红外反射障碍检测与 0x04 0x22 上报"},
            {"id": "09_人体监测/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\09 人体监测传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "热释电 PIR 传感器检测人体移动与 0x04 0x2A 上报"},
            {"id": "10_九轴MPU9250/main.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\10 九轴传感器实验.zip", "entry": "sensor/source/main.c", "lang": "c", "role": "MPU9250 分 4 子编号(0x01~0x05)轮流打包 0x04 0x72 上报"},
            {"id": "common/UART.c", "zip": r"01-单片机与传感器\02-CC2530传感器应用\04 源码\06 霍尔传感器实验.zip", "entry": "sensor/source/UART.c", "lang": "c", "role": "模块 II 串口协议帧构造 (Tab_Local_ID = 00 00 02 12)"},
        ],
    },
    "stm32Env": {
        "projectName": "环境类传感器系列 / 环境传感器综合.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 01 · 大槽 SL07T/SL08T 专用",
        "archNote": "大槽位环境感知母板集成 SHT10 温湿度、GP2Y1014 PM2.5、TSL2581 光照、GM5516 光敏、SI1145 紫外线及 HDS10 结露 6 类环境传感通道。",
        "files": [
            {"id": "综合/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境传感器综合.zip", "entry": "环境传感器综合/User/main.c", "lang": "c", "role": "环境传感器综合调度：多通道定时采样与按需响应上报"},
            {"id": "综合/HardWD/UARTS1.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境传感器综合.zip", "entry": "环境传感器综合/HardWD/UART1/UARTS1.c", "lang": "c", "role": "泛太协议 0x04 采集请求解码（0x01/0x1B/0x35/0x07/0x47/0x2B/0x69）"},
            {"id": "温湿度/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境类传感器系列.zip", "entry": "环境类传感器系列/温湿度/User/main.c", "lang": "c", "role": "独立温湿度工程 (0x04 0x02 / 0x04 0x1C)"},
            {"id": "PM2.5/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境类传感器系列.zip", "entry": "环境类传感器系列/PM2.5/User/main.c", "lang": "c", "role": "夏普 GP2Y1014AU0F 脉冲驱动 ADC 转换 ug/m3 (0x04 0x36)"},
            {"id": "紫外线/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境类传感器系列.zip", "entry": "环境类传感器系列/紫外线/User/main.c", "lang": "c", "role": "SI1145 紫外指数读取与 0x04 0x6A 打包"},
            {"id": "24cxx/24cxx.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\环境传感器综合.zip", "entry": "环境传感器综合/HardWD/24cxx/24cxx.c", "lang": "c", "role": "AT24Cxx EEPROM 本机地址 00 00 02 01 读取"},
        ],
    },
    "stm32Detect": {
        "projectName": "探测类传感器系列.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 02 · 小槽 SL01T~SL06T",
        "archNote": "小槽探测板集成超声波测距、热释电红外、红外反射与红外对射 4 个典型探测通道，用于倒车雷达与安防越界检测。",
        "files": [
            {"id": "超声波测距/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\探测类传感器系列.zip", "entry": "探测类传感器系列/超声波测距/User/main.c", "lang": "c", "role": "HC-SR04 触发测距与 0x04 0x26 单字节厘米上报"},
            {"id": "热释电红外/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\探测类传感器系列.zip", "entry": "探测类传感器系列/热释电红外/User/main.c", "lang": "c", "role": "人体移动探测、本地蜂鸣器提示与 0x04 0x2A 上报"},
            {"id": "红外反射/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\探测类传感器系列.zip", "entry": "探测类传感器系列/红外反射/User/main.c", "lang": "c", "role": "障碍反射电平检测与 0x04 0x22 上报"},
            {"id": "红外对射/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\探测类传感器系列.zip", "entry": "探测类传感器系列/红外对射/User/main.c", "lang": "c", "role": "光束遮断监测与 0x04 0x4C 上报"},
            {"id": "HardWD/UARTS1.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\探测类传感器系列.zip", "entry": "探测类传感器系列/超声波测距/HardWD/UART1/UARTS1.c", "lang": "c", "role": "USART1 57600 串口初始化与泛太协议打包"},
        ],
    },
    "stm32Magnetic": {
        "projectName": "磁类传感器系列.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 03 · 小槽 SL01T~SL06T",
        "archNote": "小槽磁类传感板集成线性霍尔、干簧管与 MPU9250 九轴姿态磁力计传感器。",
        "files": [
            {"id": "霍尔传感器/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\磁类传感器系列.zip", "entry": "磁类传感器系列/霍尔传感器/User/main.c", "lang": "c", "role": "线性霍尔磁场检测与 0x04 0x18 上报"},
            {"id": "干簧管/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\磁类传感器系列.zip", "entry": "磁类传感器系列/干簧管传感器/User/main.c", "lang": "c", "role": "磁簧开关触发检测与 0x04 0x6E 上报"},
            {"id": "九轴MPU9250/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\磁类传感器系列.zip", "entry": "磁类传感器系列/九轴传感器/User/main.c", "lang": "c", "role": "MPU9250 姿态欧拉角/加速度/角速度/磁力计 0x04 0x72 分包上报"},
        ],
    },
    "stm32Physics": {
        "projectName": "物理传感器系列.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 0A · 小槽 SL01T~SL06T",
        "archNote": "物理传感板包含 HX712 高精度应变片电子秤 (0~1000g 校准，超 800g 报警) 与震动开关传感器。",
        "files": [
            {"id": "称重传感器/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\物理传感器系列.zip", "entry": "物理传感器系列/称重传感器/User/main.c", "lang": "c", "role": "开机去皮校准、0.06 系数换算克重与超限报警、0x04 0x5C 上报"},
            {"id": "震动传感器/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\物理传感器系列.zip", "entry": "物理传感器系列/震动传感器/User/main.c", "lang": "c", "role": "机械震动信号监测与 0x04 0x28 震动状态上报"},
        ],
    },
    "stm32Recognition": {
        "projectName": "识别传感器系列.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 09 · 小槽 SL01T~SL06T",
        "archNote": "识别感知板集成驻极体 MIC 声音检测（PA4 ADC 阈值判定 0x04 0x1A）、TCS3200 脉冲计数颜色识别（0x04 0x78 RGB）与 SYN6288 中文语音合成（0x06 0x53 播报）。",
        "files": [
            {"id": "声音检测/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\识别传感器系列.zip", "entry": "识别传感器系列/声音检测传感器/声音检测传感器/User/main.c", "lang": "c", "role": "5ms 周期 TIM4 声音采样主循环"},
            {"id": "声音检测/mic.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\识别传感器系列.zip", "entry": "识别传感器系列/声音检测传感器/声音检测传感器/Sensor_Api/mic/mic.c", "lang": "c", "role": "1650mV 噪声计数统计与 3 字节 (mV + NoiseFlag) 0x04 0x1A 上报"},
            {"id": "颜色识别/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\识别传感器系列.zip", "entry": "识别传感器系列/颜色识别传感器/User/main.c", "lang": "c", "role": "TCS3200 R/G/B 滤光片依次脉冲计数、白平衡乘法及 0x04 0x78 上报"},
            {"id": "语音合成/User/handle.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\识别传感器系列.zip", "entry": "识别传感器系列/语音合成传感器/User/handle.c", "lang": "c", "role": "解析 0x06 0x53 语音正文并触发 SYN6288 播报，返回 0x06 0x54"},
            {"id": "语音合成/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\识别传感器系列.zip", "entry": "识别传感器系列/语音合成传感器/User/main.c", "lang": "c", "role": "SYN6288 初始化与 SpeakMode 文本播报主循环"},
        ],
    },
    "stm32Switch": {
        "projectName": "开关类传感器系列.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 04 · 小槽 SL01T~SL06T",
        "archNote": "开关控制板集成直流风扇 (0x06 0x2B)、工业继电器 (0x06 0x03) 与电磁铁/电插锁 (0x06 0x4D)，支持位掩码状态返码 (0x01/0x03 开通, 0x04/0x0C 断开)。",
        "files": [
            {"id": "风扇/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\开关类传感器系列.zip", "entry": "开关类传感器系列/风扇/User/main.c", "lang": "c", "role": "风扇本地按键切换与 0x06 0x2C 状态主动上报"},
            {"id": "风扇/HardWD/UARTS1.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\开关类传感器系列.zip", "entry": "开关类传感器系列/风扇/HardWD/UART1/UARTS1.c", "lang": "c", "role": "解析 0x06 控制帧并分发至 Sensor_Execute"},
            {"id": "继电器/RELAY.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\开关类传感器系列.zip", "entry": "开关类传感器系列/继电器/Sensor_Api/RELAY/RELAY.c", "lang": "c", "role": "继电器吸合/断开状态机与 0x06 0x04 应答组装"},
            {"id": "电磁铁/ds0420s.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\开关类传感器系列.zip", "entry": "开关类传感器系列/电磁铁/Sensor_Api/DS_0420S/ds0420s.c", "lang": "c", "role": "0x06 0x4D 电磁铁吸合控制与 0x06 0x4E 应答"},
        ],
    },
    "stm32Actuator": {
        "projectName": "执行传感器系列 / 电磁执行器模块综合程序.uvproj",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 0B · 小槽 SL01T~SL06T",
        "archNote": "执行器模块将 28BYJ-48 步进电机 (0x06 0x59)、减速直流电机 (0x06 0x25) 与 PWM 舵机 (0x06 0x51) 以及开关控制融合在同一多协议执行引擎中。",
        "files": [
            {"id": "综合/User/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\电磁执行器模块综合程序.zip", "entry": "电磁执行器模块综合程序/User/main.c", "lang": "c", "role": "步进节拍扫描、直流电机方向切换与 TIM 20ms PWM 初始化"},
            {"id": "综合/HardWD/UARTS1.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\电磁执行器模块综合程序.zip", "entry": "电磁执行器模块综合程序/HardWD/UART1/UARTS1.c", "lang": "c", "role": "统一命令调度：支持 0x59 步进、0x25 直流、0x51 舵机、0x4D 电磁铁、0x2B 风扇、0x03 继电器"},
            {"id": "步进电机/28BYJ48.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\执行传感器系列.zip", "entry": "执行传感器系列/步进电机/步进电机/Sensor_Api/28BYJ_48/28BYJ48.c", "lang": "c", "role": "0x59 方向/角度解析与 beats=(angle*4076)/360 节拍换算"},
            {"id": "减速电机/motor.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\执行传感器系列.zip", "entry": "执行传感器系列/减速电机/Sensor_Api/motor/motor.c", "lang": "c", "role": "0x25 电机正转/反转/停止状态切换与 0x06 0x26 应答"},
            {"id": "舵机/HardWD/UARTS1.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\执行传感器系列.zip", "entry": "执行传感器系列/舵机/HardWD/UART1/UARTS1.c", "lang": "c", "role": "TIM PWM 脉宽设置与 0x06 0x52 舵机控制应答"},
        ],
    },
    "stm32Io": {
        "projectName": "IO传感器系列 (声光报警器 / 矩阵键盘 / 触控8按键)",
        "mcu": "STM32F103CB · RS485 ID: 00 00 02 05 · 小槽 SL01T~SL06T",
        "archNote": "I/O 人机交互板涵盖 0x06 0x5B 声光报警器控制、4×4 矩阵键盘 (0x04 0x7A) 与 TTP229L I2C 电容触控 8 按键 (0x04 0x7C)。",
        "files": [
            {"id": "声光报警器/ALARM.C", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\IO传感器系列.zip", "entry": "IO传感器系列/声光报警器/声光报警器/Sensor_Api/ALARM/ALARM.C", "lang": "c", "role": "0x5B 开启/关闭声光报警模式标志切换"},
            {"id": "声光报警器/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\IO传感器系列.zip", "entry": "IO传感器系列/声光报警器/声光报警器/User/main.c", "lang": "c", "role": "报警器声光闪烁时序主循环"},
            {"id": "矩阵键盘/main.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\IO传感器系列.zip", "entry": "IO传感器系列/矩阵键盘/User/main.c", "lang": "c", "role": "4×4 矩阵扫描消抖与 0x04 0x7A 键值 (0..15) 上报"},
            {"id": "触控8按键/ttp229l.c", "zip": r"02-嵌入式接口技术\04-嵌入式STM32传感器应用\04-源码\IO传感器系列.zip", "entry": "IO传感器系列/触控8个按键/触控8个按键/Sensor_Api/TTP229L/ttp229l.c", "lang": "c", "role": "TTP229L 硬件 I2C 位分离识别与 0x04 0x7C 按键编号上报"},
        ],
    },
}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    total_bytes = 0
    for module_id, meta in MANIFEST.items():
        files_out = []
        for f in meta["files"]:
            if "zip" in f:
                content = read_from_zip(f["zip"], f["entry"])
            else:
                content = read_from_fs(f["fs"], f["entry"])
            symbols = extract_symbols(content, f["lang"])
            files_out.append({
                "id": f["id"],
                "lang": f["lang"],
                "role": f["role"],
                "lineCount": len(content.split("\n")),
                "symbols": symbols,
                "content": content,
            })
        bundle = {
            "moduleId": module_id,
            "projectName": meta["projectName"],
            "mcu": meta["mcu"],
            "archNote": meta["archNote"],
            "files": files_out,
        }
        txt = json.dumps(bundle, ensure_ascii=False)
        out_path = os.path.join(OUT_DIR, f"{module_id}.json")
        with open(out_path, "w", encoding="utf-8") as fp:
            fp.write(txt)
        size = len(txt.encode("utf-8"))
        total_bytes += size
        sym_cnt = sum(len(x["symbols"]) for x in files_out)
        print(f"[OK] {module_id:<18} -> {len(files_out)} files, {size/1024:.1f} KB, symbols: {sym_cnt}")
    print(f"Total generated for Box 1 & 2: {total_bytes/1024:.1f} KB in {OUT_DIR}")


if __name__ == "__main__":
    main()

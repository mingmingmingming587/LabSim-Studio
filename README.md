# LabSim-Studio

个人一体化硬件虚拟仿真实验学习平台，合并 **F-table 物联网磁吸实验台** 与 **TEC-XP-II 计算机组成原理自由连线实验台**，支持本地运行与 GitHub Pages 静态部署。

## 实验台模块

- **F-table 物联网磁吸实验台 (`#ftable`)**
  - **RFID 原理与应用（SeaIOT-FTable-02 · 3 号实验箱）**：完整覆盖 125K 低频、13.56M 高频（ISO14443A & ISO15693）、900M 超高频、2.4G 微波、智能条码、智能指纹 6 大系列共 31 项实验；内置泛太 RS485 CRC8 协议分析仪、虚拟 J-Link 固件编译烧录、实板 Keil/C51/C# 源码浏览器与 8 道源码填空/排错闯关。
  - **1 号 / 2 号实验箱扩展位（ZigBee 组网 / 传感器原理与应用）**：已预留底座与上位机框架，便于后续继续补充实板实验。
- **TEC-XP-II 计组实验台 (`#tec`)**
  - **完整自由连线实验台（清华大学 TEC-XP-Ⅱ 1:1 实板仿真）**：支持四值逻辑网络求解（`0/1/Z/X`、单线叠插与 4P/8P/20P 彩虹排线、短路与三态总线冲突检测）、4×`AM2901` 16 位运算器、`AM2910` + `LC4256V`（微程序 / 硬布线 / 独立 8 位 ALU + 在线 ABEL 编译烧录与大实验扩展指令 `ADRM` / `PPJA`）、`HM6116` RAM / `HN58C65` EEPROM、`M82C51A` 串口、`LFEC3E` FPGA 第二 CPU、3×40P ZIF 锁紧座（14 种 74LS/SRAM 芯片）、`WinPc-Ec16` 监控终端与逻辑分析仪，覆盖实验 1–9、课程大实验与自由设计。
  - 同时保留精简脱机运算器与上位机单步视图供快速对比切换。

## 配套技术资料 (`docs/`)

- [配套技术资料总目录 (`docs/README.md`)](docs/README.md)
- [SeaIOT-FTable-02 通信协议与硬件基线速查](docs/protocol-reference.md)
- [SeaIOT-FTable-02 仿真平台使用手册 (PDF)](docs/manuals/SeaIOT-FTable-02-仿真平台使用手册.pdf)
- 硬件原理图 (`docs/schematics/` · 8 份) · 芯片与模组数据手册 (`docs/datasheets/` · 6 份) · 课程习题与题库 (`docs/study/` · 3 份)

## 本地运行与一键启动

- **Windows 一键启动**：双击根目录 [`启动LabSim仿真实验台.bat`](启动LabSim仿真实验台.bat)（首次运行会自动安装依赖并打开浏览器）。
- **命令行启动**（需要 Node.js 22+ / 24）：

```sh
npm install
npm run dev
```

常用命令：

- `npm test`：运行全量仿真与源码索引测试（`tests/simulation.test.ts` + `tests/rfid-sim.test.ts` + `tests/tec-xp-sim.test.ts`）。
- `npm run build`：执行 `vue-tsc --noEmit` 类型检查并构建静态产物到 `dist/`。
- `node scripts/sync-real-sources.mjs <官方资料目录>`：从本地官方资料目录重新提取并生成 `public/real-sources/*.json`。

## 发布到个人 GitHub Pages

本项目已内置 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 与相对路径配置（`vite.config.ts` 中的 `base: './'`）：

1. 在 GitHub 新建一个 **Public** 空仓库（例如 `LabSim-Studio`），推送本仓库的 `main` 分支：
   ```sh
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
2. 进入仓库 **Settings → Pages → Build and deployment**，将 **Source** 选为 **GitHub Actions**。
3. 工作流自动运行完成后，即可通过 `https://<你的用户名>.github.io/<仓库名>/` 在线访问使用。

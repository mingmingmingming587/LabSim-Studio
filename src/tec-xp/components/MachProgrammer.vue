<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ALU8_ABEL_SOURCE,
  CAPSTONE_PRESETS,
  compileMicrocodeAbel,
  DEFAULT_MAP_ROM,
  DEFAULT_MICROCODE,
  generateMicrocodeAbel,
  HARDWIRED_ABEL_SOURCE,
  microInstructionToHex32,
  PPJA_FAULT_VARIANTS,
  type CapstoneExtensionPreset,
  type PpjaFaultVariant,
} from '../core/microcode'
import type { Pcec16Terminal } from '../core/pcec16'
import type { TecXpSimulator } from '../core/tecSimulator'
import { binN, hex2, hex4, type MachMode } from '../core/types'

const props = defineProps<{
  sim: TecXpSimulator
  terminal: Pcec16Terminal
}>()

const emit = defineEmits<{
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', text: string): void
  (e: 'switch-terminal'): void
}>()

const subTab = ref<'ppja' | 'ucm' | 'abel' | 'capstone'>('ppja')
const activeFaultId = ref<PpjaFaultVariant['id']>('normal')
const boundaryScene = ref(false)
const abelCode = ref<string>(generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList()))
const compileLog = ref<string[]>([
  'ispLEVER / ispVM System 虚拟综合烧录器已就绪。',
  '支持编辑 ABEL 真值表（MAPROM + 32位控存 µCM），点击「编译 & 生成 JED」→「ispVM 下载 (GO)」即时生效！',
])
const jedReady = ref(false)
const pendingCompiled = ref<ReturnType<typeof compileMicrocodeAbel> | null>(null)

const state = computed(() => props.sim.state)
const ucodeList = computed(() => {
  void state.value.machJedInfo
  void state.value.tickCount
  return props.sim.mach.getMicrocodeList()
})
const activeFaultVariant = computed(
  () => PPJA_FAULT_VARIANTS.find((v) => v.id === activeFaultId.value) ?? PPJA_FAULT_VARIANTS[0],
)

function setupPpjaScene(variantId: PpjaFaultVariant['id'], boundary = false) {
  activeFaultId.value = variantId
  boundaryScene.value = boundary
  const variant = props.sim.setupPpjaSingleStepScene({ variantId, boundaryTest: boundary })
  abelCode.value = generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList())
  compileLog.value = [
    `[PPJA 专项演练] 已烧录 ${variant.label} (26H → 30H/31H/32H)`,
    `[场景就绪] ${boundary ? '边界测试: PC=2025H, R1=FFFFH, [27FEH]=0001H' : '学号测试: PC=2005H, R1=203BH, [27FEH]=0006H, [27FFH]=0099H'}`,
  ]
  emit('notify', variantId === 'normal' ? 'ok' : 'warn', `已就绪：${variant.label}，可点击「⏱️ 执行 1 微拍」或「⏩ 连跑 5 拍」观测`)
}

function stepOneMicroCycle() {
  if (!state.value.sw1Mach || state.value.machMode !== 'microprogram') {
    setupPpjaScene(activeFaultId.value, boundaryScene.value)
  }
  const res = props.sim.clockStep()
  const latest = state.value.microTrace[state.value.microTrace.length - 1]
  if (latest?.conflict) {
    emit('notify', 'error', `⚠️ 第 T${latest.seq} 拍 (${hex2(latest.yy)}H) 检测到数据总线 DB 竞争冲突 (X态)！请核查 aluoe 设置`)
  } else if (res.completedInstruction) {
    emit('notify', 'ok', `指令 5 拍执行完成！R1=${hex4(state.value.regs[1])}H, SP=${hex4(state.value.regs[4])}H, C=${state.value.flags.c} Z=${state.value.flags.z}`)
  }
}

function runFiveMicroCycles() {
  if (state.value.microTrace.length === 0 || state.value.yy !== 0x01) {
    setupPpjaScene(activeFaultId.value, boundaryScene.value)
  }
  let sawConflict = false
  for (let i = 0; i < 5; i++) {
    props.sim.clockStep()
    const latest = state.value.microTrace[state.value.microTrace.length - 1]
    if (latest?.conflict) sawConflict = true
  }
  if (sawConflict) {
    emit('notify', 'error', `⚠️ 连跑 5 拍完成：在 T5(32H) 触发了 DB 总线冲突 (X态)！请查看红底记录行`)
  } else {
    emit('notify', 'ok', `T1–T5 全部完成：R1=${hex4(state.value.regs[1])}H · SP=${hex4(state.value.regs[4])}H · C=${state.value.flags.c} Z=${state.value.flags.z}`)
  }
}

function loadPpjaTerminalTest(which: 1 | 2) {
  props.sim.installPpjaVariant(activeFaultId.value)
  abelCode.value = generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList())
  if (which === 1) {
    props.terminal.loadExampleProgram({
      name: 'PPJA 测试程序 1（学号数据：203BH + 0006H = 2041H）',
      sections: [{ addr: 0x2000, asm: `MVRD R0, 0006\nPUSH R0\nMVRD R1, 203B\nDW 2610\nRET` }],
      runHint: '在终端输入 G 2000 → R，核对 R1=2041H、R4(SP)复原、C=0 Z=0！',
    })
  } else {
    props.terminal.loadExampleProgram({
      name: 'PPJA 测试程序 2（进位+零标志边界：0001H + FFFFH = 0000H）',
      sections: [{ addr: 0x2020, asm: `MVRD R0, 0001\nPUSH R0\nMVRD R1, FFFF\nDW 2610\nRET` }],
      runHint: '在终端输入 G 2020 → R，核对 R1=0000H、C=1、Z=1（验证 flg=001）！',
    })
  }
  emit('switch-terminal')
}

function switchMachMode(mode: MachMode) {
  props.sim.setMachMode(mode)
  if (mode === 'microprogram') {
    abelCode.value = generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList())
  } else if (mode === 'hardwired') {
    abelCode.value = HARDWIRED_ABEL_SOURCE
  } else {
    abelCode.value = ALU8_ABEL_SOURCE
  }
  jedReady.value = false
  emit('notify', 'ok', `已将 LC4256V 切换至：${mode === 'microprogram' ? '微程序控制器' : mode === 'hardwired' ? '硬布线控制器 (实验8)' : '单独 8 位运算器 (实验5)'}`)
}

function handleCompileAbel() {
  if (state.value.machMode !== 'microprogram') {
    compileLog.value = [
      `[ispLEVER] Compiling ${state.value.machMode === 'mach_alu8' ? 'alu8_16.abl' : 'inst_11_rom.abl'} for LC4256V-75T176C...`,
      `[AHDL2BLF] Syntax check passed. Equations fitted cleanly (0 errors).`,
      `[JEDEC] Generated ${state.value.machMode}.jed successfully.`,
    ]
    jedReady.value = true
    emit('notify', 'ok', 'ABEL 编译通过并生成 .jed，请点击「ispVM 下载 (GO)」')
    return
  }

  const res = compileMicrocodeAbel(abelCode.value, props.sim.mach.mapRom)
  pendingCompiled.value = res
  const logs: string[] = [
    '[ispLEVER] Starting AHDL2BLF ABEL-HDL Processor (LC4256V-75T176C)...',
    ...res.errors.map((e) => `[ERROR] ${e}`),
    ...res.warnings.map((w) => `[WARN] ${w}`),
    `[SUMMARY] ${res.jedSummary}`,
  ]
  compileLog.value = logs
  jedReady.value = res.ok
  if (res.ok) emit('notify', 'ok', '编译成功并生成 JEDEC 文件！点击「ispVM 下载 (GO)」烧录到 MACH')
  else emit('notify', 'error', `ABEL 编译失败：${res.errors[0]}`)
}

function handleDownloadJed() {
  if (!jedReady.value) {
    handleCompileAbel()
    if (!jedReady.value) return
  }
  if (state.value.machMode === 'microprogram' && pendingCompiled.value?.ok) {
    props.sim.mach.mapRom = pendingCompiled.value.mapRom
    props.sim.mach.loadMicrocodeTable(pendingCompiled.value.microcode)
    props.sim.mach.jedInfo = `用户烧录成功 · MAPROM=${pendingCompiled.value.mapRom.length} · µCM=${pendingCompiled.value.microcode.length}`
    props.sim.state.machJedInfo = props.sim.mach.jedInfo
  }
  props.sim.evaluateCombinational()
  compileLog.value = [
    ...compileLog.value,
    '[ispVM] SCAN -> Found Device #1: Lattice LC4256V(B) via JTAG 10P',
    '[ispVM] Erase -> Program -> Verify ... PASS (100%)!',
  ]
  emit('notify', 'ok', 'ispVM 在线烧录 LC4256V 成功！新微程序/指令已在硬件生效。')
}

function applyCapstonePreset(preset: CapstoneExtensionPreset) {
  props.sim.setMachMode('microprogram')
  // Merge into MAPROM & Microcode (replace if same opcode/addr exists)
  const map = props.sim.mach.mapRom.filter((m) => m.opcode !== preset.mapEntry.opcode)
  map.push({ ...preset.mapEntry })
  props.sim.mach.mapRom = map

  const uList = props.sim.mach.getMicrocodeList().filter((u) => !preset.microcode.some((p) => p.addr === u.addr))
  uList.push(...preset.microcode.map((p) => ({ ...p })))
  props.sim.mach.loadMicrocodeTable(uList)

  abelCode.value = generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList())
  props.sim.mach.jedInfo = `已扩展大实验指令 ${preset.mapEntry.mnemonic} (${hex2(preset.mapEntry.opcode)}H → ${hex2(preset.mapEntry.entryAddr)}H)`
  props.sim.state.machJedInfo = props.sim.mach.jedInfo
  props.sim.evaluateCombinational()
  compileLog.value = [
    `[大实验模板] 已向 MAPROM 添加 ${preset.mapEntry.mnemonic} (操作码 ${hex2(preset.mapEntry.opcode)}H → 微入口 ${hex2(preset.mapEntry.entryAddr)}H)`,
    `[大实验模板] 已向 µCM 写入 ${preset.microcode.length} 条微指令并同步生成 ABEL 源码与 JED 烧录！`,
  ]
  emit('notify', 'ok', `已将指令 ${preset.mapEntry.mnemonic} 编译烧录至 LC4256V！`)
}

function loadCapstoneVerifyProgram(preset: CapstoneExtensionPreset) {
  applyCapstonePreset(preset)
  // Seed memory 2050H = 0009H (for PPT ADRM / HXRM tests!)
  props.sim.writeMemWord(0x2050, 0x0009, { bypassWiringCheck: true })
  props.terminal.loadExampleProgram({
    name: `验证扩展指令 ${preset.mapEntry.mnemonic}`,
    sections: [{ addr: 0x2000, asm: preset.verifyAsm }],
    runHint: `已预置 [2050H]=0009H，请点击「自动搜索串口」后输入 G 2000 或 T 2000 验证！`,
  })
  emit('switch-terminal')
}

function resetDefaultFirmware() {
  props.sim.mach.mapRom = DEFAULT_MAP_ROM.map((m) => ({ ...m }))
  props.sim.mach.loadMicrocodeTable(DEFAULT_MICROCODE)
  props.sim.setMachMode('microprogram')
  abelCode.value = generateMicrocodeAbel(props.sim.mach.mapRom, props.sim.mach.getMicrocodeList())
  emit('notify', 'ok', '已还原出厂微程序控制器固件 (a_16_mc_1_new_1006.abl)')
}
</script>

<template>
  <div class="mach-panel">
    <!-- LC4256V Mode Switcher -->
    <div class="mode-bar">
      <button :class="['m-btn', { active: state.machMode === 'microprogram' }]" @click="switchMachMode('microprogram')">
        微程序控制器 (a_16_mc_1)
      </button>
      <button :class="['m-btn', { active: state.machMode === 'hardwired' }]" @click="switchMachMode('hardwired')">
        硬布线控制器 (实验8)
      </button>
      <button :class="['m-btn', { active: state.machMode === 'mach_alu8' }]" @click="switchMachMode('mach_alu8')">
        独立8位ALU (实验5)
      </button>
    </div>

    <div class="jed-banner">
      <span>🔥 {{ state.machJedInfo }}</span>
      <button class="link-btn" @click="resetDefaultFirmware">恢复出厂固件</button>
    </div>

    <!-- Sub Tabs -->
    <div class="sub-tabs">
      <button :class="{ active: subTab === 'ppja' }" @click="subTab = 'ppja'">🎯 PPJA 逐拍演练</button>
      <button :class="{ active: subTab === 'ucm' }" @click="subTab = 'ucm'">控存 µCM ({{ ucodeList.length }}条)</button>
      <button :class="{ active: subTab === 'abel' }" @click="subTab = 'abel'">ABEL & ispVM</button>
      <button :class="{ active: subTab === 'capstone' }" @click="subTab = 'capstone'">🎓 大实验扩展</button>
    </div>

    <!-- Tab 0: Dedicated PPJA DR (26H -> 30H/31H/32H) Mode A Trace & Fault Injection -->
    <div v-if="subTab === 'ppja'" class="ppja-wrap">
      <div class="ppja-hero">
        <div class="ppja-title">
          <b>方式 A：PPJA DR (26H → 30H / 31H / 32H) 逐微拍核对 & 排错演练</b>
          <span class="hex-pills">
            <code>30H: 0x03A00C80</code>
            <code>31H: 0x03AA0D82</code>
            <code>32H: 0x04D31825</code>
          </span>
        </div>
        <div class="ppja-actions">
          <button class="btn primary" @click="setupPpjaScene('normal', false)">1. 装入正常 PPJA 并定位 T1 (203B+0006)</button>
          <button class="btn" @click="setupPpjaScene('normal', true)">🔥 定位边界 T1 (FFFF+0001)</button>
          <button class="btn ok" @click="stepOneMicroCycle">⏱️ 微拍单步 (µStep)</button>
          <button class="btn amber" @click="runFiveMicroCycles">⏩ 一键跑完 5 拍 (T1–T5)</button>
          <button class="btn" @click="sim.clearMicroTrace()">清空表</button>
        </div>
      </div>

      <!-- Live Register / Bus Snapshot -->
      <div class="snap-bar">
        <span>YY=<b>{{ hex2(state.yy) }}H</b></span>
        <span>PC=<b>{{ hex4(state.pc) }}H</b></span>
        <span>IR=<b>{{ hex4(state.ir) }}H</b></span>
        <span>Q=<b>{{ hex4(state.qReg) }}H</b></span>
        <span>AR=<b>{{ hex4(state.ar) }}H</b></span>
        <span>SP(R4)=<b>{{ hex4(state.regs[4]) }}H</b></span>
        <span>R1=<b>{{ hex4(state.regs[1]) }}H</b></span>
        <span :class="{ flgOn: state.flags.c }">C={{ state.flags.c }}</span>
        <span :class="{ flgOn: state.flags.z }">Z={{ state.flags.z }}</span>
      </div>

      <!-- Fault Injection Drill (Manual Faults 1-4) -->
      <div class="fault-box">
        <div class="fault-title">🧪 常见故障①–④ 一键注入排错演练（切换即重写 30H–32H 并重置 T1）</div>
        <div class="fault-btns">
          <button
            v-for="v in PPJA_FAULT_VARIANTS"
            :key="v.id"
            :class="['f-btn', { active: activeFaultId === v.id, bad: v.id !== 'normal' }]"
            @click="setupPpjaScene(v.id, v.id === 'fault_flg')"
          >
            {{ v.label }}
          </button>
        </div>
        <div :class="['fault-symptom', { warn: activeFaultId !== 'normal' }]">
          <b>当前现象预期：</b>{{ activeFaultVariant.symptom }}
        </div>
      </div>

      <!-- Live T1-T5 Step-by-Step Verification Table -->
      <div class="trace-scroll">
        <table class="ucm-table trace-table">
          <thead>
            <tr>
              <th>拍</th>
              <th>YY</th>
              <th>32位码</th>
              <th>下址</th>
              <th>AB</th>
              <th>DB</th>
              <th>关键信号</th>
              <th>本拍结束变化</th>
            </tr>
          </thead>
          <tbody v-if="state.microTrace.length > 0">
            <tr v-for="row in state.microTrace" :key="row.seq" :class="{ conflictRow: row.conflict }">
              <td class="mono b">T{{ row.seq }}</td>
              <td class="mono b">{{ hex2(row.yy) }}H</td>
              <td class="mono hex32">{{ row.hex32 }}</td>
              <td class="mono">{{ hex2(row.nextDd) }}H</td>
              <td class="mono">{{ hex4(row.ab) }}H</td>
              <td class="mono" :class="{ errText: row.conflict }">{{ row.dbText }}</td>
              <td class="mono sig">{{ row.signals }}</td>
              <td class="cmt">{{ row.afterSummary }}</td>
            </tr>
          </tbody>
          <tbody v-else>
            <tr>
              <td colspan="8" class="empty-trace">
                点击上方「1. 装入正常 PPJA 并定位 T1」后，反复点「⏱️ 微拍单步 (µStep)」或「⏩ 一键跑完 5 拍」即可逐拍核对：<br />
                <code>T1(01H) 取指2610H</code> → <code>T2(02H) MAP→30H</code> → <code>T3(30H) Q←203BH</code> → <code>T4(31H) AR←27FEH SP←27FFH</code> → <code>T5(32H) R1←2041H</code>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Quick Jump to WinPc-Ec16 Full Terminal Verification Programs -->
      <div class="term-jump-bar">
        <button class="btn ok" @click="loadPpjaTerminalTest(1)">▶ 终端测试程序 1 (2000H: 203B+0006=2041H)</button>
        <button class="btn primary" @click="loadPpjaTerminalTest(2)">▶ 终端测试程序 2 (2020H: FFFF+0001, C=1 Z=1)</button>
      </div>
    </div>

    <!-- Tab 1: Visual Control Store (µCM) Table -->
    <div v-else-if="subTab === 'ucm'" class="ucm-wrap">
      <div class="ucm-hint">
        <span>当前微地址：<b>YY = {{ hex2(state.yy) }}H</b></span>
        <button class="btn ok mini" @click="stepOneMicroCycle">⏱️ 执行 1 微拍 (µStep)</button>
      </div>
      <div class="ucm-table-scroll">
        <table class="ucm-table">
          <thead>
            <tr>
              <th>微址</th>
              <th>32位Hex</th>
              <th>下址</th>
              <th>CI</th>
              <th>OE/C0</th>
              <th>I8..0</th>
              <th>MRW</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in ucodeList" :key="u.addr" :class="{ current: u.addr === state.yy && state.machMode === 'microprogram', custom: u.addr >= 0x2b }">
              <td class="mono b">{{ hex2(u.addr) }}</td>
              <td class="mono hex32">{{ microInstructionToHex32(u) }}</td>
              <td class="mono">{{ hex2(u.nadr) }}</td>
              <td class="mono">{{ binN(u.ci, 4) }}</td>
              <td class="mono">{{ u.aluoe }}/{{ u.c0 }}</td>
              <td class="mono">{{ u.i8_6 }}{{ u.i5_3 }}{{ u.i2_0 }}</td>
              <td class="mono">{{ u.mio }}{{ u.req }}{{ u.we }}</td>
              <td class="cmt">{{ u.comment }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Tab 2: Real ABEL-HDL Editor + ispLEVER/ispVM Flow -->
    <div v-else-if="subTab === 'abel'" class="abel-wrap">
      <div class="isp-toolbar">
        <button class="btn primary" @click="handleCompileAbel">⚙️ 1. Compile Logic & 生成 .jed</button>
        <button class="btn ok" @click="handleDownloadJed">⚡ 2. ispVM SCAN & GO 下载</button>
      </div>
      <textarea v-model="abelCode" class="abel-editor" spellcheck="false" />
      <div class="compile-log">
        <div v-for="(line, i) in compileLog" :key="i" :class="{ err: line.startsWith('[ERROR]'), ok: line.includes('PASS') || line.includes('成功') }">
          {{ line }}
        </div>
      </div>
    </div>

    <!-- Tab 3: NCIST Capstone Instruction Extension Presets -->
    <div v-else class="capstone-wrap">
      <p class="cap-intro">
        内置《计算机组成原理》大实验扩展指令与 PPT 5.7 范例（含 <b>PPJA DR 26H→30H</b> 与 <b>ADRM DR,[SR]</b>）。点击「注入并烧录」将自动更新 MAPROM、µCM 与 ABEL 源码并下载至虚拟 LC4256V！
      </p>
      <div v-for="p in CAPSTONE_PRESETS" :key="p.id" class="preset-card">
        <div class="preset-head">
          <span class="group-tag">{{ p.group }}</span>
          <b>{{ p.title }}</b>
        </div>
        <div class="preset-steps">
          <div v-for="u in p.microcode" :key="u.addr" class="p-step">
            <code>{{ hex2(u.addr) }}H</code>
            <code class="p-hex">{{ microInstructionToHex32(u) }}</code>
            → {{ u.comment }}
            <span class="p-bits">(I={{ u.i8_6 }}{{ u.i5_3 }}{{ u.i2_0 }} MRW={{ u.mio }}{{ u.req }}{{ u.we }})</span>
          </div>
        </div>
        <div class="preset-actions">
          <button class="btn primary" @click="applyCapstonePreset(p)">⚡ 注入并烧录到 MACH</button>
          <button class="btn ok" @click="loadCapstoneVerifyProgram(p)">▶ 烧录并载入验证程序到终端</button>
          <button v-if="p.id === 'b0_ppja'" class="btn amber" @click="subTab = 'ppja'; setupPpjaScene('normal', false)">
            🎯 方式 A 逐拍核对
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mach-panel {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.mode-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}
.m-btn {
  padding: 6px 6px;
  font-size: 11.5px;
  font-weight: 700;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
}
.m-btn.active {
  background: #b91c1c;
  border-color: #b91c1c;
  color: #fff;
}

.jed-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 7px;
  font-size: 11.5px;
  color: #991b1b;
  font-weight: 600;
}
.link-btn {
  border: none;
  background: transparent;
  color: #2563eb;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.sub-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 6px;
}
.sub-tabs button {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.sub-tabs button.active {
  background: #0f172a;
  border-color: #0f172a;
  color: #fff;
}

.ppja-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ppja-hero {
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ppja-title {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #0f172a;
}
.hex-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.hex-pills code {
  background: #e2e8f0;
  color: #1e293b;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 700;
}
.ppja-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.snap-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding: 5px 9px;
  border-radius: 6px;
  background: #0f172a;
  color: #cbd5e1;
  font-family: monospace;
  font-size: 11px;
}
.snap-bar b {
  color: #fde047;
}
.snap-bar .flgOn {
  color: #4ade80;
  font-weight: 800;
}
.fault-box {
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 8px;
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fault-title {
  font-size: 11.5px;
  font-weight: 700;
  color: #92400e;
}
.fault-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.f-btn {
  padding: 3px 7px;
  border-radius: 5px;
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #334155;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.f-btn.active {
  background: #059669;
  border-color: #059669;
  color: #fff;
}
.f-btn.bad.active {
  background: #dc2626;
  border-color: #dc2626;
  color: #fff;
}
.fault-symptom {
  font-size: 11px;
  color: #166534;
  line-height: 1.45;
}
.fault-symptom.warn {
  color: #b91c1c;
}
.trace-scroll {
  max-height: 215px;
  overflow: auto;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
}
.trace-table {
  font-size: 10.5px;
}
.trace-table tr.conflictRow {
  background: #fee2e2;
  color: #991b1b;
  font-weight: 700;
}
.errText {
  color: #dc2626;
  font-weight: 800;
}
.sig {
  color: #475569;
  font-size: 10px;
}
.hex32 {
  color: #4338ca;
  font-size: 10px;
}
.empty-trace {
  padding: 12px 10px !important;
  color: #64748b;
  line-height: 1.65;
  text-align: left;
}
.term-jump-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ucm-hint {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: #334155;
  margin-bottom: 6px;
}
.btn.mini {
  padding: 3px 8px;
  font-size: 11px;
}
.btn.amber {
  background: #d97706;
  border-color: #d97706;
  color: #fff;
}
.p-hex {
  margin-left: 4px;
  color: #4338ca;
  font-size: 10.5px;
}
.ucm-table-scroll {
  max-height: 450px;
  overflow: auto;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
}
.ucm-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}
.ucm-table th {
  position: sticky;
  top: 0;
  background: #0f172a;
  color: #f8fafc;
  padding: 5px 4px;
  text-align: left;
}
.ucm-table td {
  padding: 4px;
  border-bottom: 1px solid #e2e8f0;
}
.ucm-table tr.current {
  background: #fef08a;
  font-weight: 700;
}
.ucm-table tr.custom {
  background: #ecfdf5;
}
.mono {
  font-family: monospace;
}
.b {
  font-weight: 700;
  color: #1d4ed8;
}
.cmt {
  color: #334155;
}

.isp-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
}
.btn {
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.btn.primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}
.btn.ok {
  background: #059669;
  border-color: #059669;
  color: #fff;
}

.abel-editor {
  width: 100%;
  height: 310px;
  padding: 10px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0b1120;
  color: #e2e8f0;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.45;
  resize: vertical;
  box-sizing: border-box;
}
.compile-log {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  background: #0f172a;
  color: #cbd5e1;
  font-family: monospace;
  font-size: 11px;
  max-height: 110px;
  overflow-y: auto;
}
.compile-log .err { color: #f87171; }
.compile-log .ok { color: #4ade80; font-weight: 700; }

.cap-intro {
  font-size: 12px;
  color: #334155;
  margin: 0 0 8px;
  line-height: 1.5;
}
.capstone-wrap {
  max-height: 480px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.preset-card {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 9px 10px;
  background: #f8fafc;
}
.preset-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  margin-bottom: 6px;
}
.group-tag {
  padding: 2px 6px;
  border-radius: 4px;
  background: #dbeafe;
  color: #1e40af;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}
.preset-steps {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 8px;
  font-size: 11.5px;
  color: #334155;
}
.p-bits {
  color: #64748b;
  font-family: monospace;
  font-size: 10.5px;
}
.preset-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
</style>

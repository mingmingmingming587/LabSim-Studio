<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { LabExampleSnippet } from '../core/experiments'
import type { Pcec16Terminal } from '../core/pcec16'
import type { TecXpSimulator } from '../core/tecSimulator'
import { hex2, hex4 } from '../core/types'

const props = defineProps<{
  sim: TecXpSimulator
  terminal: Pcec16Terminal
  examples?: LabExampleSnippet[]
  termVersion: number
}>()

const emit = defineEmits<{
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', text: string): void
}>()

const cmdInput = ref('')
const cmdInputEl = ref<HTMLInputElement | null>(null)
const keyInput = ref('')
const logEl = ref<HTMLDivElement | null>(null)
const memBank = ref<'ram' | 'eeprom' | 'rom'>('ram')

const state = computed(() => props.sim.state)
const lines = computed(() => {
  void props.termVersion
  return props.terminal.lines
})
const promptText = computed(() => {
  void props.termVersion
  return props.terminal.getPrompt()
})
const uartLive = computed(() => {
  void props.termVersion
  return props.terminal.uartLineBuffer
})

watch(
  () => [props.termVersion, lines.value.length],
  async () => {
    await nextTick()
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  },
)

function handleAutoSearch() {
  const res = props.terminal.autoSearchPort()
  if (res.ok) emit('notify', 'ok', 'WinPc-Ec16 已成功联机 TEC-XP-Ⅱ 教学机！')
  else emit('notify', 'error', `串口搜索未应答：${res.diagnostics[0]}`)
}

function sendCommand(override?: string) {
  const txt = override !== undefined ? override : cmdInput.value
  props.terminal.submitInput(txt)
  if (override === undefined) cmdInput.value = ''
}

function sendVirtualKey() {
  if (!keyInput.value) return
  for (const ch of keyInput.value) props.terminal.sendKeyboardChar(ch)
  keyInput.value = ''
}

function handleMicroStep() {
  const prevYy = props.sim.state.yy
  props.sim.clockStep()
  const latest = props.sim.state.microTrace[props.sim.state.microTrace.length - 1]
  if (latest?.conflict) {
    emit('notify', 'error', `⚠️ 微拍 YY=${hex2(prevYy)}H 触发 DB 总线冲突 (X态)！`)
  } else {
    emit('notify', 'info', `微拍单步：${hex2(prevYy)}H → YY=${hex2(props.sim.state.yy)}H · ${latest?.afterSummary ?? props.sim.state.microComment}`)
  }
}

function loadExample(ex: LabExampleSnippet) {
  const res = props.terminal.loadExampleProgram({
    name: ex.title,
    sections: ex.sections,
    runHint: ex.runHint,
  })
  if (res.ok) {
    emit('notify', 'ok', `已载入《${ex.title}》，${ex.runHint}`)
    cmdInputEl.value?.focus()
    cmdInputEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } else emit('notify', 'error', res.errors[0] ?? '程序汇编失败')
}

const memPreviewRows = computed(() => {
  void props.termVersion
  void state.value.tickCount
  const base = memBank.value === 'ram' ? 0x2000 : memBank.value === 'eeprom' ? 0x4000 : 0x0000
  const rows: Array<{ addr: string; words: string[] }> = []
  for (let r = 0; r < 6; r++) {
    const rowBase = base + r * 8
    const words: string[] = []
    for (let c = 0; c < 8; c++) {
      words.push(hex4(props.sim.readMemWord(rowBase + c, false)))
    }
    rows.push({ addr: hex4(rowBase), words })
  }
  return rows
})
</script>

<template>
  <div class="pcec-panel">
    <!-- Connection & Quick Actions Bar -->
    <div class="pcec-header">
      <div class="conn-badge" :class="terminal.connected ? 'ok' : 'idle'">
        <span class="dot" />
        {{ terminal.connected ? 'COM1 已联机 (9600 8N1)' : 'WinPc-Ec16 未联机' }}
      </div>
      <div class="btn-row">
        <button class="btn primary" @click="handleAutoSearch">🔎 自动搜索串口</button>
        <button class="btn" @click="sim.pressReset(0x2000)">↺ RESET</button>
        <button v-if="terminal.subMode === 'running'" class="btn danger" @click="terminal.stopRunning()">⏹ 停止运行</button>
      </div>
    </div>

    <!-- Quick Monitor Command Shortcuts -->
    <div class="quick-cmds">
      <button class="chip-btn" @click="sendCommand('R')">R 寄存器</button>
      <button class="chip-btn" @click="sendCommand('U 2000')">U 2000 反汇编</button>
      <button class="chip-btn" @click="sendCommand('D 2000')">D 2000 RAM</button>
      <button class="chip-btn" @click="sendCommand('D 4000')">D 4000 EEPROM</button>
      <button class="chip-btn" @click="sendCommand('T 2000')">T 2000 指令单步</button>
      <button class="chip-btn ustep" @click="handleMicroStep">⏱️ 微拍单步 (µStep · YY={{ hex2(state.yy) }}H)</button>
      <button class="chip-btn ok" @click="sendCommand('G 2000')">▶ G 2000 运行</button>
      <button class="chip-btn" @click="sendCommand('HELP')">? 帮助</button>
      <button class="chip-btn" @click="sendCommand('CLS')">清屏</button>
    </div>

    <!-- Console Output -->
    <div ref="logEl" class="console-box">
      <div v-for="l in lines" :key="l.id" :class="['cline', l.kind]">{{ l.text }}</div>
      <div v-if="uartLive" class="cline uart">{{ uartLive }}<span class="cursor">▌</span></div>
    </div>

    <!-- Command Input Form -->
    <form class="cmd-form" @submit.prevent="sendCommand()">
      <span class="prompt">{{ promptText }}</span>
      <input
        ref="cmdInputEl"
        v-model="cmdInput"
        class="cmd-input"
        :placeholder="terminal.subMode === 'asm' ? '输入汇编指令，如 MVRD R0, 0036 (空回车结束)' : terminal.subMode === 'edit' ? '输入十六进制字，空格分隔 (空回车结束)' : '输入监控命令 A / U / G / T / P / R / D / E ...'"
        autocomplete="off"
      />
      <button type="submit" class="btn primary">发送</button>
    </form>

    <!-- Virtual Terminal Keyboard Sender (for IN 80 / IN 81 & Exp 7 RX) -->
    <div class="kbd-bar">
      <span class="mini-title">8251 键盘注入 (IN 80/81):</span>
      <input v-model="keyInput" class="kbd-input" placeholder="输入字符发给 8251 接收缓冲..." @keyup.enter="sendVirtualKey" />
      <button class="btn" @click="sendVirtualKey">发送按键</button>
      <span class="rx-badge">RX队列: {{ sim.usart.rxQueue.length }}</span>
    </div>

    <!-- Built-in Official Manual Example Programs -->
    <div v-if="examples && examples.length > 0" class="card-block">
      <div class="block-title">📚 本实验配套标准程序（点击一键汇编装入 RAM）</div>
      <div class="example-list">
        <button v-for="ex in examples" :key="ex.id" class="example-btn" @click="loadExample(ex)">
          <span>{{ ex.title }}</span>
          <small>{{ ex.runHint }}</small>
        </button>
      </div>
    </div>

    <!-- Live CPU Registers & Flags -->
    <div class="card-block">
      <div class="block-title">
        <span>🧠 AM2901 寄存器堆 & 状态标志</span>
        <span class="mono-meta">PC={{ hex4(state.pc) }} · AR={{ hex4(state.ar) }} · Q={{ hex4(state.qReg) }}</span>
      </div>
      <div class="flag-row">
        <span :class="['flag-pill', { on: state.flags.c }]">C={{ state.flags.c }}</span>
        <span :class="['flag-pill', { on: state.flags.z }]">Z={{ state.flags.z }}</span>
        <span :class="['flag-pill', { on: state.flags.v }]">V={{ state.flags.v }}</span>
        <span :class="['flag-pill', { on: state.flags.s }]">S={{ state.flags.s }}</span>
        <span :class="['flag-pill', { on: state.flags.inte }]">INTE={{ state.flags.inte }}</span>
        <span class="flag-pill">优先级 P={{ state.flags.prio }}</span>
      </div>
      <div class="reg-grid">
        <div v-for="(val, idx) in state.regs" :key="idx" :class="['reg-cell', { sp: idx === 4, nonzero: val !== 0 }]">
          <span class="rname">{{ idx === 4 ? 'R4(SP)' : `R${idx}` }}</span>
          <span class="rval">{{ hex4(val) }}</span>
        </div>
      </div>
    </div>

    <!-- Compact Live Memory Window -->
    <div class="card-block">
      <div class="block-title">
        <span>💾 实时主存窗口</span>
        <div class="seg-btns">
          <button :class="{ active: memBank === 'ram' }" @click="memBank = 'ram'">2000H RAM(6116)</button>
          <button :class="{ active: memBank === 'eeprom' }" @click="memBank = 'eeprom'">4000H EEPROM(58C65)</button>
          <button :class="{ active: memBank === 'rom' }" @click="memBank = 'rom'">0000H 监控ROM</button>
        </div>
      </div>
      <div class="mem-grid">
        <div v-for="r in memPreviewRows" :key="r.addr" class="mem-row">
          <span class="maddr">{{ r.addr }}:</span>
          <span v-for="(w, i) in r.words" :key="i" :class="['mword', { nz: w !== '0000' && w !== 'FFFF' }]">{{ w }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pcec-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pcec-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.conn-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.conn-badge.ok {
  background: #dcfce7;
  color: #166534;
}
.conn-badge.idle {
  background: #fef3c7;
  color: #92400e;
}
.conn-badge .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.btn-row,
.quick-cmds {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.btn {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.btn:hover {
  background: #f1f5f9;
}
.btn.primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}
.btn.primary:hover {
  background: #1d4ed8;
}
.btn.danger {
  background: #dc2626;
  border-color: #dc2626;
  color: #fff;
}

.chip-btn {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 11.5px;
  font-family: monospace;
  cursor: pointer;
}
.chip-btn:hover {
  background: #e2e8f0;
}
.chip-btn.ok {
  background: #dcfce7;
  border-color: #86efac;
  color: #166534;
  font-weight: 700;
}
.chip-btn.ustep {
  background: #fef3c7;
  border-color: #fcd34d;
  color: #92400e;
  font-weight: 700;
}

.console-box {
  height: 215px;
  overflow-y: auto;
  padding: 10px 12px;
  border-radius: 8px;
  background: #090d16;
  border: 1px solid #1e293b;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
}
.cline {
  white-space: pre-wrap;
  word-break: break-all;
}
.cline.sys { color: #38bdf8; }
.cline.cmd { color: #fde047; font-weight: 600; }
.cline.out { color: #e2e8f0; }
.cline.uart { color: #4ade80; font-weight: 700; font-size: 13px; }
.cline.ok { color: #34d399; }
.cline.err { color: #f87171; }
.cursor {
  animation: blink 1s infinite;
}
@keyframes blink {
  50% { opacity: 0; }
}

.cmd-form {
  display: flex;
  align-items: center;
  gap: 6px;
  background: #0f172a;
  padding: 6px 8px;
  border-radius: 8px;
}
.prompt {
  color: #fde047;
  font-family: monospace;
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
}
.cmd-input {
  flex: 1;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 5px;
  color: #f8fafc;
  padding: 5px 8px;
  font-family: monospace;
  font-size: 12.5px;
}
.cmd-input:focus {
  outline: none;
  border-color: #38bdf8;
}

.kbd-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 6px 8px;
  border-radius: 7px;
}
.mini-title {
  font-weight: 700;
  color: #334155;
  white-space: nowrap;
}
.kbd-input {
  flex: 1;
  padding: 4px 7px;
  border: 1px solid #cbd5e1;
  border-radius: 5px;
  font-size: 12px;
}
.rx-badge {
  font-family: monospace;
  color: #0369a1;
  font-weight: 700;
}

.card-block {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 9px 10px;
}
.block-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 7px;
  gap: 6px;
  flex-wrap: wrap;
}
.mono-meta {
  font-family: monospace;
  color: #2563eb;
  font-size: 11.5px;
}

.example-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.example-btn {
  text-align: left;
  padding: 6px 9px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.example-btn:hover {
  border-color: #2563eb;
  background: #eff6ff;
}
.example-btn span {
  font-size: 12px;
  font-weight: 700;
  color: #1e293b;
}
.example-btn small {
  font-size: 11px;
  color: #64748b;
}

.flag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 7px;
}
.flag-pill {
  padding: 2px 7px;
  border-radius: 4px;
  background: #e2e8f0;
  color: #475569;
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
}
.flag-pill.on {
  background: #dcfce7;
  color: #15803d;
}

.reg-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.reg-cell {
  display: flex;
  justify-content: space-between;
  padding: 3px 6px;
  border-radius: 4px;
  background: #fff;
  border: 1px solid #e2e8f0;
  font-family: monospace;
  font-size: 11.5px;
}
.reg-cell.sp {
  border-color: #f59e0b;
  background: #fffbeb;
}
.reg-cell.nonzero .rval {
  color: #1d4ed8;
  font-weight: 700;
}
.rname {
  color: #64748b;
}

.seg-btns {
  display: flex;
  gap: 4px;
}
.seg-btns button {
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 11px;
  cursor: pointer;
}
.seg-btns button.active {
  background: #1e293b;
  color: #fff;
  border-color: #1e293b;
}

.mem-grid {
  font-family: monospace;
  font-size: 11px;
  background: #0f172a;
  color: #cbd5e1;
  padding: 6px 8px;
  border-radius: 6px;
  overflow-x: auto;
}
.mem-row {
  display: flex;
  gap: 7px;
  line-height: 1.5;
}
.maddr {
  color: #38bdf8;
  font-weight: 700;
}
.mword.nz {
  color: #fde047;
  font-weight: 700;
}
</style>

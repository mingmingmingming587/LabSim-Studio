<script setup lang="ts">
import { computed, ref } from 'vue'
import { PIN_MAP } from '../core/boardDef'
import { TTL_CHIP_LIST, TTL_LIBRARY } from '../core/chips/ttlLibrary'
import type { TecXpSimulator } from '../core/tecSimulator'
import { hex2, hex4, type LogicVal, type ZifSlotId } from '../core/types'

const props = defineProps<{
  sim: TecXpSimulator
  activeSlot: ZifSlotId
}>()

const emit = defineEmits<{
  (e: 'update:activeSlot', slot: ZifSlotId): void
}>()

const state = computed(() => props.sim.state)
const addWatchPin = ref('K00')

const currentZif = computed(() => state.value.zif[props.activeSlot])
const currentSpec = computed(() => (currentZif.value.chipType ? TTL_LIBRARY[currentZif.value.chipType] : null))

const watchCandidates = [
  'CLK1', 'MIO', 'REQ', 'KMWE', 'CS_4K', 'EX_CS', 'EXWE',
  'G5', 'G4', 'G3', 'G1', 'G0', 'K00', 'K01', 'K02', 'INT5',
  'S_H0_0', 'S_H0_1', 'IC1_P1', 'IC1_P2', 'IC1_P3', 'IC1_P15',
]

function addSignalToAnalyzer() {
  if (!state.value.watchedPins.includes(addWatchPin.value)) {
    state.value.watchedPins = [...state.value.watchedPins, addWatchPin.value]
  }
}

function removeSignal(pid: string) {
  state.value.watchedPins = state.value.watchedPins.filter((p) => p !== pid)
}

function wavePathForPin(pid: string): string {
  const samples = state.value.waveforms
  if (samples.length === 0) return ''
  const stepW = 24
  let d = ''
  samples.forEach((s, idx) => {
    const v: LogicVal = s.signals[pid] ?? 'Z'
    const y = v === '1' ? 4 : v === '0' ? 20 : 12
    const x0 = idx * stepW
    const x1 = (idx + 1) * stepW
    if (idx === 0) d += `M ${x0} ${y} L ${x1} ${y}`
    else d += ` L ${x0} ${y} L ${x1} ${y}`
  })
  return d
}

function waveStrokeColor(pid: string): string {
  const last = state.value.waveforms[state.value.waveforms.length - 1]?.signals[pid]
  if (last === 'X') return '#ef4444'
  if (last === '1') return '#4ade80'
  if (last === '0') return '#38bdf8'
  return '#f59e0b'
}
</script>

<template>
  <div class="zif-analyzer">
    <!-- Section 1: 3 x 40-Pin ZIF Breadboard Sockets -->
    <div class="card">
      <div class="card-head">
        <span>🔌 线路实验区 ZIF 芯片盒 (IC1 / IC2 / IC3)</span>
        <div class="slot-tabs">
          <button
            v-for="sl in (['IC1', 'IC2', 'IC3'] as const)"
            :key="sl"
            :class="{ active: activeSlot === sl }"
            @click="emit('update:activeSlot', sl)"
          >
            {{ sl }} {{ state.zif[sl].chipType ? `(${state.zif[sl].chipType})` : '(空)' }}
          </button>
        </div>
      </div>

      <div class="chip-picker">
        <button
          :class="['ic-btn', { active: !currentZif.chipType }]"
          @click="sim.setZifChip(activeSlot, null)"
        >
          拔出芯片
        </button>
        <button
          v-for="ic in TTL_CHIP_LIST"
          :key="ic.id"
          :class="['ic-btn', { active: currentZif.chipType === ic.id }]"
          :title="ic.summary"
          @click="sim.setZifChip(activeSlot, ic.id)"
        >
          {{ ic.id }}
        </button>
      </div>

      <div v-if="currentSpec" class="pinout-box">
        <div class="pinout-head">
          <div>
            <b>{{ currentSpec.name }}</b> ({{ currentSpec.pinCount }}P DIP)
            <div class="pinout-desc">{{ currentSpec.summary }}</div>
          </div>
          <button class="lock-btn" @click="sim.toggleZifLock(activeSlot)">
            {{ currentZif.locked ? '🔒 已锁紧' : '🔓 未锁紧' }}
          </button>
        </div>

        <div class="dip-grid">
          <div
            v-for="p in currentSpec.pinCount"
            :key="p"
            :class="['dip-pin', { pwr: p === currentSpec.vccPin || p === currentSpec.gndPin }]"
          >
            <span class="pno">{{ p }}</span>
            <span class="pnm">{{ currentSpec.pinNames[p] }}</span>
            <span :class="['pval', `v-${state.pinValues[`${activeSlot}_P${p}`] ?? 'Z'}`]">
              {{ state.pinValues[`${activeSlot}_P${p}`] ?? 'Z' }}
            </span>
          </div>
        </div>
      </div>
      <div v-else class="empty-tip">
        {{ activeSlot }} 当前为空。选择上方任意 74LS 芯片或 HM6116 插入，然后在左侧面板用单线连接 Pin{{ activeSlot }} 与 VCC/GND、开关和 H0–H3 指示灯即可自由搭电路！
      </div>
    </div>

    <!-- Section 2: Built-in Digital Logic Analyzer (Timing Waveforms) -->
    <div class="card">
      <div class="card-head">
        <span>📈 虚拟逻辑分析仪（时序波形追踪）</span>
        <div class="ana-ctrls">
          <select v-model="addWatchPin" class="pin-sel">
            <option v-for="p in watchCandidates" :key="p" :value="p">{{ PIN_MAP[p]?.label ?? p }}</option>
          </select>
          <button class="mini-btn" @click="addSignalToAnalyzer">+ 观测</button>
          <button class="mini-btn" @click="sim.clearWaveforms()">清空</button>
        </div>
      </div>

      <div v-if="state.waveforms.length === 0" class="empty-tip">
        按下主板 <b>RESET</b> 或 <b>START</b> 脉冲后，此处将实时绘制每个节拍的引脚电平波形（0/1/Z/X）与总线十六进制轨迹。
      </div>
      <div v-else class="wave-scroll">
        <!-- Bus Hex Track -->
        <div class="bus-track">
          <span class="w-lbl">节拍</span>
          <div class="bus-cells">
            <span v-for="(s, i) in state.waveforms" :key="i" class="bcell">{{ s.label }}</span>
          </div>
        </div>
        <div class="bus-track">
          <span class="w-lbl">AB/DB</span>
          <div class="bus-cells">
            <span v-for="(s, i) in state.waveforms" :key="i" class="bcell hex" :title="`AB=${hex4(s.buses.AB)} DB=${hex4(s.buses.DB)} IR=${hex4(s.buses.IR)} YY=${hex2(s.buses.YY)}`">
              {{ hex4(s.buses.DB) }}
            </span>
          </div>
        </div>

        <!-- Pin Waveform Tracks -->
        <div v-for="pid in state.watchedPins" :key="pid" class="wave-row">
          <span class="w-lbl" @click="removeSignal(pid)" title="点击移除该通道">
            {{ PIN_MAP[pid]?.label ?? pid }} ×
          </span>
          <svg :width="Math.max(240, state.waveforms.length * 24)" height="24" class="wave-svg">
            <line x1="0" y1="12" :x2="state.waveforms.length * 24" y2="12" stroke="#1e293b" stroke-dasharray="2 2" />
            <path :d="wavePathForPin(pid)" fill="none" :stroke="waveStrokeColor(pid)" stroke-width="2" />
          </svg>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.zif-analyzer {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.card {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 10px;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 8px;
}
.slot-tabs {
  display: flex;
  gap: 4px;
}
.slot-tabs button {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.slot-tabs button.active {
  background: #0d9488;
  border-color: #0d9488;
  color: #fff;
}

.chip-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 9px;
}
.ic-btn {
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-family: monospace;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.ic-btn:hover {
  border-color: #0d9488;
}
.ic-btn.active {
  background: #0f172a;
  border-color: #0f172a;
  color: #fde047;
}

.pinout-box {
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  padding: 8px;
}
.pinout-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 12px;
}
.pinout-desc {
  font-size: 11px;
  color: #64748b;
  margin-top: 2px;
}
.lock-btn {
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid #0d9488;
  background: #ccfbf1;
  color: #115e59;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.dip-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.dip-pin {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 5px;
  border-radius: 4px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-family: monospace;
  font-size: 11px;
}
.dip-pin.pwr {
  background: #fef2f2;
  border-color: #fecaca;
}
.pno { color: #64748b; font-size: 10px; }
.pnm { font-weight: 700; color: #0f172a; }
.pval { font-weight: 700; }
.v-1 { color: #16a34a; }
.v-0 { color: #0284c7; }
.v-Z { color: #94a3b8; }
.v-X { color: #dc2626; }

.empty-tip {
  font-size: 12px;
  color: #64748b;
  line-height: 1.5;
  padding: 8px;
  background: #fff;
  border-radius: 6px;
  border: 1px dashed #cbd5e1;
}

.ana-ctrls {
  display: flex;
  align-items: center;
  gap: 4px;
}
.pin-sel {
  font-size: 11px;
  padding: 2px 5px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
}
.mini-btn {
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 11px;
  cursor: pointer;
}

.wave-scroll {
  background: #090d16;
  border-radius: 7px;
  padding: 8px;
  overflow-x: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.bus-track,
.wave-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.w-lbl {
  width: 58px;
  flex-shrink: 0;
  font-family: monospace;
  font-size: 11px;
  color: #94a3b8;
  cursor: pointer;
}
.bus-cells {
  display: flex;
}
.bcell {
  width: 24px;
  font-family: monospace;
  font-size: 9px;
  color: #38bdf8;
  text-align: center;
  overflow: hidden;
}
.bcell.hex {
  color: #fde047;
  font-size: 8.5px;
}
.wave-svg {
  display: block;
}
</style>

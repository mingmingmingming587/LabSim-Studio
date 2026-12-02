<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import './style.css'
import ChipAndAnalyzer from './components/ChipAndAnalyzer.vue'
import MachProgrammer from './components/MachProgrammer.vue'
import PcecTerminal from './components/PcecTerminal.vue'
import TecBoardCanvas from './components/TecBoardCanvas.vue'
import TecLabGuide from './components/TecLabGuide.vue'
import { getTecExperimentById, TEC_EXPERIMENTS } from './core/experiments.ts'
import { Pcec16Terminal } from './core/pcec16.ts'
import { createInitialTecState, TecXpSimulator } from './core/tecSimulator.ts'
import type { SerializedCircuit, ZifSlotId } from './core/types.ts'

const state = reactive(createInitialTecState())
const sim = new TecXpSimulator(state)

const termVersion = ref(0)
const terminal = new Pcec16Terminal(sim, () => {
  termVersion.value++
})

const activeExpId = ref<string>('exp1')
const rightTab = ref<'terminal' | 'mach' | 'zif' | 'guide'>('guide')
const activeZifSlot = ref<ZifSlotId>('IC1')
const saveStatus = ref('自动存档已开启')
const importInputRef = ref<HTMLInputElement | null>(null)

const toast = ref<{ level: 'ok' | 'warn' | 'error' | 'info'; text: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function notify(level: 'ok' | 'warn' | 'error' | 'info', text: string) {
  toast.value = { level, text }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 4200)
}

const activeExperiment = computed(() => getTecExperimentById(activeExpId.value))

function handleSelectExperiment(id: string) {
  activeExpId.value = id
  const exp = getTecExperimentById(id)
  rightTab.value = exp.recommendedTab
}

function handleAutoSetup() {
  terminal.stopRunning('切换实验前自动停止当前程序')
  const exp = activeExperiment.value
  exp.autoSetup(sim)
  rightTab.value = exp.recommendedTab
  notify('ok', `已一键完成 ${exp.code}《${exp.title}》标准连线与开关配置（可继续自由增删连线）`)
}

function handleClearWires() {
  sim.clearAllWires()
  notify('warn', '已清空全部连线，现在可以完全自由设计连线！')
}

function handleFactoryReset() {
  terminal.stopRunning('恢复出厂设置')
  sim.resetFactory()
  activeExpId.value = 'exp1'
  getTecExperimentById('exp1').autoSetup(sim)
  notify('ok', '已恢复出厂默认状态与实验 1 初始连线！')
}

function handleExportJson() {
  const payload = sim.exportCircuit(`TEC-XP-II_${activeExperiment.value.code}`)
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `tec-xp-ii-${activeExpId.value}-${Date.now().toString().slice(-6)}.json`
  a.click()
  URL.revokeObjectURL(url)
  notify('ok', '已导出当前连线与芯片工程 JSON 文件！')
}

function triggerImportJson() {
  importInputRef.value?.click()
}

function handleImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result)) as SerializedCircuit
      if (parsed.version !== 1) throw new Error('不支持的电路工程版本')
      sim.importCircuit(parsed)
      notify('ok', `成功导入电路工程《${parsed.name}》`)
    } catch (err) {
      notify('error', `导入失败：${err instanceof Error ? err.message : 'JSON 格式无效'}`)
    } finally {
      input.value = ''
    }
  }
  reader.readAsText(file)
}

function openZifFromBoard(slot: ZifSlotId) {
  activeZifSlot.value = slot
  rightTab.value = 'zif'
}

function openMachFromBoard() {
  rightTab.value = 'mach'
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (sim.saveToLocalStorage()) {
      saveStatus.value = `已存档 ${new Date().toTimeString().slice(0, 8)}`
    }
  }, 350)
}

watch(
  () => [
    state.wires.length,
    state.mainPower,
    state.sw1Mach,
    state.sw2Am2910,
    state.sw3Alu,
    state.sw4Fpga,
    state.stepMode,
    state.handisMode,
    state.linkMode,
    state.machMode,
    state.zif.IC1.chipType,
    state.zif.IC2.chipType,
    state.zif.IC3.chipType,
  ],
  scheduleSave,
)

onMounted(() => {
  const restored = sim.loadFromLocalStorage()
  if (restored) {
    saveStatus.value = '已从本地存档恢复'
  } else {
    getTecExperimentById('exp1').autoSetup(sim)
  }
})

onUnmounted(() => {
  terminal.stopRunning()
  if (saveTimer) clearTimeout(saveTimer)
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div class="tec-xp-root">
    <div class="tec-studio-shell">
      <div class="tec-top-bar">
        <div class="tec-brand-block">
          <div class="tec-brand-badge">TEC</div>
          <div>
            <h2>TEC-XP-Ⅱ 自由连线数字电路与计算机组成仿真台</h2>
            <p class="tec-subtitle">
              四值网络求解 (0/1/Z/X) · 单线/彩虹排线自由连线 · AM2901/AM2910/LC4256V/LFEC3E/8251/ZIF · WinPc-Ec16 · 11 套实验全覆盖
            </p>
          </div>
        </div>

        <div class="tec-top-actions">
          <select
            class="exp-select"
            :value="activeExpId"
            @change="handleSelectExperiment(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="exp in TEC_EXPERIMENTS" :key="exp.id" :value="exp.id">
              [{{ exp.code }}] {{ exp.title }}
            </option>
          </select>

          <button class="hbtn accent" @click="handleAutoSetup">⚡ 一键按本实验连线</button>
          <button class="hbtn" @click="handleClearWires">🧹 清空连线</button>
          <button class="hbtn" @click="handleExportJson">💾 导出</button>
          <button class="hbtn" @click="triggerImportJson">📂 导入</button>
          <button class="hbtn warn" @click="handleFactoryReset">↺ 恢复出厂</button>
          <input ref="importInputRef" type="file" accept=".json" style="display: none" @change="handleImportFile" />
        </div>
      </div>

      <div v-if="toast" :class="['toast-banner', toast.level]">
        {{ toast.text }}
      </div>

      <div class="tec-main-grid">
        <section class="tec-left-stage">
          <TecBoardCanvas
            :sim="sim"
            @notify="notify"
            @open-zif="openZifFromBoard"
            @open-mach="openMachFromBoard"
          />
        </section>

        <aside class="tec-right-dock">
          <div class="dock-tabs">
            <button :class="['dtab', { active: rightTab === 'terminal' }]" @click="rightTab = 'terminal'">
              🖥️ WinPc-Ec16
            </button>
            <button :class="['dtab', { active: rightTab === 'mach' }]" @click="rightTab = 'mach'">
              🧬 微程序 / ABEL
            </button>
            <button :class="['dtab', { active: rightTab === 'zif' }]" @click="rightTab = 'zif'">
              🔌 ZIF芯片 & 波形
            </button>
            <button :class="['dtab', { active: rightTab === 'guide' }]" @click="rightTab = 'guide'">
              📘 实验指导
            </button>
          </div>

          <div class="dock-body">
            <PcecTerminal
              v-show="rightTab === 'terminal'"
              :sim="sim"
              :terminal="terminal"
              :examples="activeExperiment.examples"
              :term-version="termVersion"
              @notify="notify"
            />
            <MachProgrammer
              v-show="rightTab === 'mach'"
              :sim="sim"
              :terminal="terminal"
              @notify="notify"
              @switch-terminal="rightTab = 'terminal'"
            />
            <ChipAndAnalyzer
              v-show="rightTab === 'zif'"
              :sim="sim"
              v-model:active-slot="activeZifSlot"
            />
            <TecLabGuide
              v-show="rightTab === 'guide'"
              :sim="sim"
              :experiment="activeExperiment"
              @notify="notify"
            />
          </div>

          <div class="dock-footer">
            <span>{{ saveStatus }}</span>
            <span>LabSim-Studio · TEC-XP-Ⅱ 实板自由连线仿真引擎</span>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

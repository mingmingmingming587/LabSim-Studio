<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import './style.css'
import { CHAPTERS, EXPERIMENTS, MODULES, getExperimentById, type ChapterId, type ModuleId } from './core/catalog'
import { VALID_BAUD_RATES } from './core/firmware'
import {
  clearSavedWorkspace,
  createDefaultUiState,
  loadSavedWorkspace,
  saveWorkspace,
} from './core/persistence'
import { FTableSimulator, createInitialBenchState } from './core/simulator'
import { resolveSourceForFrame, type SourceAnchor, type SourceJumpRequest } from './core/sourceCatalog'
import FTableWorkbench from './components/FTableWorkbench.vue'
import ProtocolAnalyzer from './components/ProtocolAnalyzer.vue'
import FirmwareFlasher, { type StudioSubMode } from './components/FirmwareFlasher.vue'
import LabGuidePanel from './components/LabGuidePanel.vue'
import HostLf125k from './components/host/HostLf125k.vue'
import HostHf1356m from './components/host/HostHf1356m.vue'
import HostUhf900m from './components/host/HostUhf900m.vue'
import HostRf24g from './components/host/HostRf24g.vue'
import HostBarcode from './components/host/HostBarcode.vue'
import HostFingerprint from './components/host/HostFingerprint.vue'

const restored = loadSavedWorkspace()
const initialUi = restored?.ui ?? createDefaultUiState()

const state = reactive(restored?.bench ?? createInitialBenchState())
const sim = new FTableSimulator(state)

const activeChapter = ref<ChapterId>(initialUi.activeChapter)
const activeExpId = ref<string>(initialUi.activeExpId)
const rightTab = ref<'host' | 'protocol' | 'flasher' | 'guide'>(initialUi.rightTab)
const flasherModule = ref<ModuleId>(initialUi.flasherModule)
const flasherSubMode = ref<StudioSubMode>('quick')
const sourceJump = ref<SourceJumpRequest | null>(null)
const resetEpoch = ref(0)
const nowTick = ref(Date.now())
const lastSavedLabel = ref(restored ? '已从本地存档恢复' : '自动存档已开启')

const toast = ref<{ level: 'ok' | 'warn' | 'error' | 'info'; text: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function notify(level: 'ok' | 'warn' | 'error' | 'info', text: string) {
  toast.value = { level, text }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 3600)
}

const chapterExperiments = computed(() => EXPERIMENTS.filter((e) => e.chapter === activeChapter.value))
const activeExperiment = computed(() => getExperimentById(activeExpId.value))

function selectChapter(ch: ChapterId) {
  activeChapter.value = ch
  const first = EXPERIMENTS.find((e) => e.chapter === ch)
  if (first) activeExpId.value = first.id
  const chSpec = CHAPTERS.find((c) => c.id === ch)
  if (chSpec) flasherModule.value = chSpec.defaultModule
}

watch(activeExpId, (id) => {
  const exp = getExperimentById(id)
  if (exp.chapter !== activeChapter.value) activeChapter.value = exp.chapter
  flasherModule.value = exp.requiredModules[0]
})

function handleQuickSetup() {
  sim.quickSetupExperiment(activeExpId.value)
  notify('ok', `已一键装配并连接实验 ${activeExperiment.value.code}《${activeExperiment.value.title}》`)
}

function persistNow() {
  const saved = saveWorkspace(state, {
    activeChapter: activeChapter.value,
    activeExpId: activeExpId.value,
    rightTab: rightTab.value,
    flasherModule: flasherModule.value,
  })
  if (saved) {
    lastSavedLabel.value = `已存档 ${new Date().toTimeString().slice(0, 8)}`
  }
}

function handleFactoryReset() {
  clearSavedWorkspace()
  sim.resetToFactory()
  sourceJump.value = null
  resetEpoch.value += 1
  flasherModule.value = activeExperiment.value.requiredModules[0]
  persistNow()
  notify('ok', '已恢复出厂设置：所有模块固件、槽位、卡片存储与串口均已还原正常！')
}

function openFlasherFor(modId: ModuleId) {
  flasherModule.value = modId
  rightTab.value = 'flasher'
}

function openSourceJump(req: SourceJumpRequest) {
  flasherModule.value = req.moduleId
  sourceJump.value = { ...req }
  flasherSubMode.value = 'real'
  rightTab.value = 'flasher'
}

function openSourceAnchor(anchor: SourceAnchor) {
  openSourceJump({
    moduleId: anchor.moduleId,
    file: anchor.file,
    funcName: anchor.funcName,
    startLine: anchor.startLine,
    endLine: anchor.endLine,
    title: anchor.label,
  })
}

function inspectLatestFrameSource() {
  const latest = state.protocolLogs[0]?.frame
  if (!latest) return
  const liveAddrs: Partial<Record<ModuleId, readonly number[]>> = {}
  for (const [id, rt] of Object.entries(state.modules)) {
    liveAddrs[id as ModuleId] = rt.firmwareConfig.rs485Addr
  }
  const req = resolveSourceForFrame(latest, liveAddrs)
  if (req) openSourceJump(req)
}

function openExperimentFromChallenge(expId: string) {
  activeExpId.value = expId
  rightTab.value = 'host'
  const exp = getExperimentById(expId)
  notify('info', `已切换至实验 ${exp.code}《${exp.title}》，可点击【一键装配本实验】实测验证！`)
}

const activeStepDone = computed(
  () => activeExperiment.value.steps.filter((s) => state.completedSteps[s.id]).length,
)

const baudMismatchWarn = computed(() => {
  const mainMod = activeExperiment.value.requiredModules[0]
  const fwBaud = state.modules[mainMod].firmwareConfig.baudRate
  if (state.serialOpen && fwBaud !== state.hostBaud) {
    return `波特率不匹配：${MODULES[mainMod].shortName} 固件为 ${fwBaud} bps`
  }
  return ''
})

let tickHandle: ReturnType<typeof setInterval> | null = null
let uhfHandle: ReturnType<typeof setInterval> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(persistNow, 220)
}

watch([() => state, activeChapter, activeExpId, rightTab, flasherModule], scheduleSave, { deep: true })

onMounted(() => {
  if (restored) {
    notify('info', '已恢复上次关闭前的实验台状态与固件配置；如需重来可随时点右上角【恢复出厂】。')
  } else {
    sim.addEvent('info', '欢迎使用 SeaIOT-FTable-02 自动识别仿真实验平台！点击右上角【一键装配本实验】或手动拖入模块开始。')
  }
  window.addEventListener('beforeunload', persistNow)
  tickHandle = setInterval(() => {
    nowTick.value = Date.now()
  }, 160)
  uhfHandle = setInterval(() => {
    sim.tickUhfPolling()
  }, 850)
})

onUnmounted(() => {
  persistNow()
  window.removeEventListener('beforeunload', persistNow)
  if (saveTimer) clearTimeout(saveTimer)
  if (tickHandle) clearInterval(tickHandle)
  if (uhfHandle) clearInterval(uhfHandle)
})
</script>

<template>
  <div class="ftable-rfid-root">
    <div class="app-shell">
      <!-- 顶栏：3号识别箱控制条 + 6大识别章节切换 + 31实验选择 + 一键装配 -->
      <header class="top-nav">
        <div class="brand-block">
          <div class="brand-mark">FT</div>
          <div>
            <h2 class="brand-title">SeaIOT-FTable-02 自动识别仿真实验台</h2>
            <p>真协议 CRC8 · 虚拟 J-Link 烧录 · 实板 Keil/C51/C# 源码研习 · 6 大系列 31 项实验</p>
          </div>
        </div>

        <nav class="chapter-pills" aria-label="识别技术章节">
          <button
            v-for="ch in CHAPTERS"
            :key="ch.id"
            type="button"
            :class="{ active: activeChapter === ch.id }"
            @click="selectChapter(ch.id)"
          >
            {{ ch.shortTitle }}
          </button>
        </nav>

        <div class="exp-bar">
          <select v-model="activeExpId" class="exp-select" aria-label="选择实验项目">
            <option v-for="exp in chapterExperiments" :key="exp.id" :value="exp.id">
              {{ exp.code }} {{ exp.title }}{{ exp.isComprehensive ? ' ★综合' : '' }}
            </option>
          </select>
          <button type="button" class="btn-setup" @click="handleQuickSetup">
            ⚡ 一键装配本实验
          </button>
          <button
            type="button"
            class="btn-factory-reset"
            title="将所有模块固件、槽位、卡片数据和串口恢复到最初出厂状态"
            @click="handleFactoryReset"
          >
            ↺ 恢复出厂
          </button>
        </div>
      </header>

      <!-- 主工作区：左硬件底座 + 右上位机/协议/源码烧录/指导书 -->
      <div class="studio-grid">
        <FTableWorkbench
          :key="'bench-' + resetEpoch"
          :sim="sim"
          :state="state"
          :active-chapter="activeChapter"
          :now-tick="nowTick"
          @open-flasher="openFlasherFor"
          @notify="notify"
        />

        <section class="host-column">
          <!-- 虚拟串口常驻条 -->
          <div class="serial-bar">
            <div class="serial-left">
              <span class="serial-title">虚拟串口</span>
              <select v-model="state.comPort" :disabled="state.serialOpen" aria-label="选择串口">
                <option value="COM1">COM1</option>
                <option value="COM2">COM2</option>
                <option value="COM3">COM3</option>
                <option value="COM4">COM4</option>
              </select>
              <select
                :value="state.hostBaud"
                aria-label="选择波特率"
                @change="sim.setHostBaud(Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="b in VALID_BAUD_RATES" :key="b" :value="b">{{ b }} bps</option>
              </select>
              <button
                type="button"
                class="serial-toggle"
                :class="{ open: state.serialOpen }"
                @click="sim.setSerialOpen(!state.serialOpen)"
              >
                <i class="dot" :class="state.serialOpen ? 'green' : 'off'"></i>
                {{ state.serialOpen ? '关闭串口' : '打开串口' }}
              </button>
            </div>
            <span v-if="baudMismatchWarn" class="baud-warn">⚠ {{ baudMismatchWarn }}</span>
            <span v-else class="serial-mode-tag">{{ lastSavedLabel }} · {{ state.busMode }}</span>
          </div>

          <!-- 右侧 4 功能标签页 -->
          <div class="right-tabs">
            <button type="button" :class="{ active: rightTab === 'host' }" @click="rightTab = 'host'">
              上位机控制台
            </button>
            <button type="button" :class="{ active: rightTab === 'protocol' }" @click="rightTab = 'protocol'">
              协议分析仪 <em v-if="state.protocolLogs.length" class="tab-badge">{{ state.protocolLogs.length }}</em>
            </button>
            <button type="button" :class="{ active: rightTab === 'flasher' }" @click="rightTab = 'flasher'">
              源码学习与烧录
            </button>
            <button type="button" :class="{ active: rightTab === 'guide' }" @click="rightTab = 'guide'">
              实验指导 <em class="tab-badge">{{ activeStepDone }}/{{ activeExperiment.steps.length }}</em>
            </button>
          </div>

          <!-- 右侧面板内容区 -->
          <div class="right-body" :key="'host-' + resetEpoch">
            <template v-if="rightTab === 'host'">
              <HostLf125k v-if="activeChapter === 'lf125k'" :sim="sim" :state="state" :exp-id="activeExpId" />
              <HostHf1356m v-else-if="activeChapter === 'hf1356m'" :sim="sim" :state="state" :exp-id="activeExpId" />
              <HostUhf900m v-else-if="activeChapter === 'uhf900m'" :sim="sim" :state="state" :exp-id="activeExpId" />
              <HostRf24g v-else-if="activeChapter === 'rf24g'" :sim="sim" :state="state" :exp-id="activeExpId" />
              <HostBarcode v-else-if="activeChapter === 'barcode'" :sim="sim" :state="state" :exp-id="activeExpId" />
              <HostFingerprint v-else :sim="sim" :state="state" :exp-id="activeExpId" />

              <!-- 上位机底部迷你实时收发报文预览 -->
              <div v-if="state.protocolLogs.length" class="mini-proto-strip" @click="rightTab = 'protocol'">
                <span class="dir-tag" :class="state.protocolLogs[0].direction.toLowerCase()">{{ state.protocolLogs[0].direction }}</span>
                <code>{{ state.protocolLogs[0].hex || state.protocolLogs[0].summary }}</code>
                <button
                  v-if="state.protocolLogs[0].frame"
                  type="button"
                  class="mini-src-pill"
                  title="直接定位到实板处理该报文的 C 函数源码"
                  @click.stop="inspectLatestFrameSource"
                >
                  📖 查源码
                </button>
                <small>逐字节解析 →</small>
              </div>
            </template>

            <ProtocolAnalyzer
              v-else-if="rightTab === 'protocol'"
              :sim="sim"
              :state="state"
              @inspect-source="openSourceJump"
            />
            <FirmwareFlasher
              v-else-if="rightTab === 'flasher'"
              :sim="sim"
              :state="state"
              :target-module="flasherModule"
              :active-chapter="activeChapter"
              :sub-mode="flasherSubMode"
              :jump-request="sourceJump"
              @select-module="(id) => { flasherModule = id; sourceJump = null }"
              @update:sub-mode="(m) => (flasherSubMode = m)"
              @jump-anchor="openSourceAnchor"
              @clear-jump="sourceJump = null"
              @open-experiment="openExperimentFromChallenge"
              @notify="notify"
            />
            <LabGuidePanel
              v-else
              :experiment="activeExperiment"
              :state="state"
              @open-source="openSourceAnchor"
            />
          </div>
        </section>
      </div>

      <!-- 浮动反馈提示 -->
      <div v-if="toast" class="toast-banner" :class="toast.level">
        {{ toast.text }}
      </div>
    </div>
  </div>
</template>

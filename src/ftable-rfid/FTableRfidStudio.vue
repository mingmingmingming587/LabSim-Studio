<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CHAPTERS, EXPERIMENTS, MODULES, getExperimentById, type ChapterId, type ModuleId } from './core/catalog'
import { VALID_BAUD_RATES } from './core/firmware'
import { resolveSourceForFrame, type SourceAnchor, type SourceJumpRequest } from './core/sourceCatalog'
import type { UnifiedBenchController } from '../ftable-shared/unifiedBench'
import ProtocolAnalyzer from './components/ProtocolAnalyzer.vue'
import FirmwareFlasher, { type StudioSubMode } from './components/FirmwareFlasher.vue'
import LabGuidePanel from './components/LabGuidePanel.vue'
import HostLf125k from './components/host/HostLf125k.vue'
import HostHf1356m from './components/host/HostHf1356m.vue'
import HostUhf900m from './components/host/HostUhf900m.vue'
import HostRf24g from './components/host/HostRf24g.vue'
import HostBarcode from './components/host/HostBarcode.vue'
import HostFingerprint from './components/host/HostFingerprint.vue'

const props = defineProps<{
  unified: UnifiedBenchController
}>()

const sim = props.unified.rfidSim
const state = sim.state
const chassis = props.unified.chassis
const ui = chassis.rfidUi

const activeChapter = computed<ChapterId>({
  get: () => ui.activeChapter,
  set: (v) => {
    ui.activeChapter = v
  },
})
const activeExpId = computed<string>({
  get: () => ui.activeExpId,
  set: (v) => {
    ui.activeExpId = v
  },
})
const rightTab = computed<'host' | 'protocol' | 'flasher' | 'guide'>({
  get: () => ui.rightTab,
  set: (v) => {
    ui.rightTab = v
  },
})
const flasherModule = computed<ModuleId>({
  get: () => ui.flasherModule,
  set: (v) => {
    ui.flasherModule = v
  },
})

const flasherSubMode = ref<StudioSubMode>('quick')
const sourceJump = ref<SourceJumpRequest | null>(null)

function notify(level: 'ok' | 'warn' | 'error' | 'info', text: string) {
  props.unified.emitToast(level, text)
}

const activeExperiment = computed(() => getExperimentById(activeExpId.value))

watch(
  () => ui.activeExpId,
  (id) => {
    const exp = getExperimentById(id)
    if (exp.chapter !== ui.activeChapter) ui.activeChapter = exp.chapter
    ui.flasherModule = exp.requiredModules[0]
  },
)

watch(
  () => chassis.pendingFlasherTarget,
  (req) => {
    if (!req || req.course !== 'rfid') return
    if (req.targetId in MODULES) {
      if (req.targetId === 'stepperMotor') {
        props.unified.openCourseFlasherFor('stm32Actuator', 'compiler')
        return
      }
      ui.flasherModule = req.targetId as ModuleId
    }
    ui.rightTab = 'flasher'
    flasherSubMode.value = req.mode === 'real' ? 'real' : req.mode === 'challenge' ? 'challenge' : 'quick'
    chassis.pendingFlasherTarget = null
  },
  { immediate: true },
)

function openSourceJump(req: SourceJumpRequest) {
  if (req.moduleId === 'stepperMotor') {
    props.unified.openCourseFlasherFor('stm32Actuator', 'real')
    return
  }
  ui.flasherModule = req.moduleId
  sourceJump.value = { ...req }
  flasherSubMode.value = 'real'
  ui.rightTab = 'flasher'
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
  const devAddr = latest.localId[2] !== 0 ? latest.localId : latest.targetId
  if (devAddr[2] === 0x02) {
    const code = devAddr[3]
    if (code === 0x0b) props.unified.openCourseFlasherFor('stm32Actuator', 'real')
    else if (code === 0x05) props.unified.openCourseFlasherFor('stm32Io', 'real')
    else if (code === 0x04) props.unified.openCourseFlasherFor('stm32Switch', 'real')
    else if (code === 0x02) props.unified.openCourseFlasherFor('stm32Detect', 'real')
    else props.unified.openCourseFlasherFor('stm32Env', 'real')
    return
  }
  const liveAddrs: Partial<Record<ModuleId, readonly number[]>> = {}
  for (const [id, rt] of Object.entries(state.modules)) {
    liveAddrs[id as ModuleId] = rt.firmwareConfig.rs485Addr
  }
  const req = resolveSourceForFrame(latest, liveAddrs)
  if (req) openSourceJump(req)
}

function openExperimentFromChallenge(expId: string) {
  ui.activeExpId = expId
  ui.rightTab = 'host'
  const exp = getExperimentById(expId)
  notify('info', `已切换至实验 ${exp.code}《${exp.title}》，可点击【一键装配本实验】跨箱装配验证！`)
}

const activeStepDone = computed(
  () => activeExperiment.value.steps.filter((s) => state.completedSteps[s.id]).length,
)

const baudMismatchWarn = computed(() => {
  const mainMod = activeExperiment.value.requiredModules[0]
  const fwBaud = state.modules[mainMod].firmwareConfig.baudRate
  if (chassis.serialOpen && fwBaud !== chassis.hostBaud) {
    return `波特率不匹配：${MODULES[mainMod].shortName} 固件为 ${fwBaud} bps`
  }
  return ''
})
</script>

<template>
  <section class="host-column">
    <!-- 虚拟串口常驻条（与 1/2 号箱共用统一底座串口） -->
    <div class="serial-bar">
      <div class="serial-left">
        <span class="serial-title">虚拟串口</span>
        <select :value="chassis.comPort" :disabled="chassis.serialOpen" aria-label="选择串口" @change="unified.setComPort(($event.target as HTMLSelectElement).value)">
          <option value="COM1">COM1</option>
          <option value="COM2">COM2</option>
          <option value="COM3">COM3</option>
          <option value="COM4">COM4</option>
        </select>
        <select
          :value="chassis.hostBaud"
          aria-label="选择波特率"
          @change="unified.setHostBaud(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="b in VALID_BAUD_RATES" :key="b" :value="b">{{ b }} bps</option>
        </select>
        <button
          type="button"
          class="serial-toggle"
          :class="{ open: chassis.serialOpen }"
          @click="unified.setSerialOpen(!chassis.serialOpen)"
        >
          <i class="dot" :class="chassis.serialOpen ? 'green' : 'off'"></i>
          {{ chassis.serialOpen ? '关闭串口' : '打开串口' }}
        </button>
      </div>
      <span v-if="baudMismatchWarn" class="baud-warn">⚠ {{ baudMismatchWarn }}</span>
      <span v-else class="serial-mode-tag">三箱共用底座 · {{ chassis.busMode }}</span>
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
    <div class="right-body">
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
</template>

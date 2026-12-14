<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import '../ftable-rfid/style.css'
import '../ftable-shared/shared-extra.css'
import {
  POGO_PINOUT,
  SLOTS,
  type SlotId,
  type SourceJumpRequest,
} from '../ftable-shared/platform'
import SharedSourceChallenge from '../ftable-shared/SharedSourceChallenge.vue'
import SharedSourceExplorer from '../ftable-shared/SharedSourceExplorer.vue'
import {
  SENSOR_CHAPTERS,
  SENSOR_EXPERIMENTS,
  SENSOR_MODULES,
  type SensorChapterId,
  type SensorModId,
} from './core/catalog'
import { clearSensorSnapshot, loadSensorSnapshot, saveSensorSnapshot } from './core/persistence'
import { annotateSensorFrame, bytesToHex, parseFrame } from './core/protocol'
import { createSensorSimulator } from './core/simulator'
import { SENSOR_SOURCE_MAP } from './core/sourceCatalog'
import { SENSOR_SOURCE_CHALLENGES } from './core/sourceChallenges'

const sim = createSensorSimulator(loadSensorSnapshot() ?? undefined)
const state = sim.state

const activeChapter = ref<SensorChapterId>(
  SENSOR_EXPERIMENTS.find((e) => e.id === state.activeExperimentId)?.chapter ?? 'cc2530',
)
const activeTab = ref<'host' | 'protocol' | 'flasher' | 'guide'>('host')
const flasherSubMode = ref<'compiler' | 'real' | 'challenge'>('compiler')
const drawerTab = ref<'modules' | 'stimulus'>('modules')
const selectedModule = ref<SensorModId | null>(null)
const flashTargetId = ref<SensorModId>('cc2530Sensor1')
const hoveredPinout = ref<SlotId | null>(null)
const selectedPacketHex = ref('')
const customHexInput = ref('FE 1F 0A 12 00 00 00 00 00 00 02 01 04 01 01 00 3A FF')

const modIds = computed(() => Object.keys(SENSOR_MODULES) as SensorModId[])
const codeDrafts = reactive<Record<SensorModId, string>>(
  Object.fromEntries(modIds.value.map((id) => [id, state.modules[id].sourceCode])) as Record<SensorModId, string>,
)
const compileLogs = ref<string[]>(['等待通过 IAR / Keil 虚拟编译器编译并下载固件...'])
const compiling = ref(false)
const sourceJumpReq = ref<SourceJumpRequest | null>(null)
const toast = ref<{ level: 'ok' | 'warn' | 'error' | 'info'; message: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

// 执行器控制台局部输入状态
const stepperDir = ref<1 | 2>(1)
const stepperDeg = ref(90)
const speechInput = ref('请注意前方障碍物，保持安全距离')
const nixieD1 = ref(state.act.nixieDigits[0])
const nixieD2 = ref(state.act.nixieDigits[1])
const oledInput = ref(state.act.oledText)
const dotRows = reactive<number[]>([...state.act.dotMatrixRows])

const smallSlots = computed(() => SLOTS.filter((s) => s.size === 'small'))
const largeSlots = computed(() => SLOTS.filter((s) => s.size === 'large'))
const smallModules = computed(() => modIds.value.filter((id) => SENSOR_MODULES[id].slotSize === 'small'))
const largeModules = computed(() => modIds.value.filter((id) => SENSOR_MODULES[id].slotSize === 'large'))
const chapterExperiments = computed(() =>
  SENSOR_EXPERIMENTS.filter((e) => e.chapter === activeChapter.value),
)
const activeExp = computed(
  () => SENSOR_EXPERIMENTS.find((e) => e.id === state.activeExperimentId) ?? SENSOR_EXPERIMENTS[0],
)

const activeSourceBundleKey = computed(() => {
  const m = SENSOR_MODULES[flashTargetId.value]
  return m?.sourceBundleKey ?? ''
})

// 实时 SVG 波形示波器数据点
const scopePoints = computed(() => {
  const samples = state.telemetryHistory.slice(-24)
  if (samples.length < 2) return ''
  const vals = samples.map((s) => s.value)
  const minV = Math.min(...vals)
  const maxV = Math.max(...vals)
  const span = maxV - minV < 1 ? 10 : maxV - minV
  return samples
    .map((s, idx) => {
      const x = 14 + (idx / Math.max(1, samples.length - 1)) * 372
      const y = 84 - ((s.value - minV) / span) * 66
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
})

const latestSample = computed(() => state.telemetryHistory[state.telemetryHistory.length - 1] ?? null)

// 20ms PWM 方波轨迹 (用于 Servo 实验展示真实脉宽占空比)
const pwmSquarePath = computed(() => {
  const dutyPx = Math.round(14 + (state.act.servoAngleDeg / 180) * 56) // 0.5ms ~ 2.5ms visual scale
  return `M 12 72 L 12 22 L ${12 + dutyPx} 22 L ${12 + dutyPx} 72 L 195 72 L 195 22 L ${195 + dutyPx} 22 L ${195 + dutyPx} 72 L 385 72`
})

const decodedHexInfo = computed(() => {
  const hex = selectedPacketHex.value || state.packetLogs[0]?.hex || ''
  if (!hex) return null
  const p = parseFrame(hex)
  if (!p.ok) return { ok: false as const, error: p.error }
  return { ok: true as const, segments: annotateSensorFrame(p.frame) }
})

function notify(level: 'ok' | 'warn' | 'error' | 'info', message: string) {
  toast.value = { level, message }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 4200)
}

function handleResult(res: { ok: boolean; message: string; hex?: string }) {
  notify(res.ok ? 'ok' : 'warn', res.message)
  if (res.hex) selectedPacketHex.value = res.hex
}

function switchChapter(ch: SensorChapterId) {
  activeChapter.value = ch
  const first = SENSOR_EXPERIMENTS.find((e) => e.chapter === ch)
  if (first) selectExperiment(first.id)
}

function selectExperiment(expId: string) {
  state.activeExperimentId = expId
  const exp = SENSOR_EXPERIMENTS.find((e) => e.id === expId)
  if (exp) {
    activeChapter.value = exp.chapter
    if (exp.requiredModules.length > 0) flashTargetId.value = exp.requiredModules[0]
  }
}

function quickSetup() {
  sim.setupExperimentQuick(activeExp.value.id)
  if (activeExp.value.requiredModules.length > 0) {
    flashTargetId.value = activeExp.value.requiredModules[0]
  }
  notify('ok', `已一键配齐【${activeExp.value.code} ${activeExp.value.title}】`)
}

function handleSlotClick(slotId: SlotId) {
  if (selectedModule.value) {
    const res = sim.installModule(selectedModule.value, slotId)
    notify(res.ok ? 'ok' : 'warn', res.message)
    if (res.ok) {
      flashTargetId.value = selectedModule.value
      selectedModule.value = null
    }
    return
  }
  const inst = state.slots[slotId]
  if (inst) flashTargetId.value = inst
}

function handleDrop(ev: DragEvent, slotId: SlotId) {
  const id = ev.dataTransfer?.getData('text/plain') as SensorModId | undefined
  if (!id || !(id in SENSOR_MODULES)) return
  const res = sim.installModule(id, slotId)
  notify(res.ok ? 'ok' : 'warn', res.message)
  if (res.ok) flashTargetId.value = id
}

function toggleDebugger(slotId: SlotId) {
  sim.attachDebugger(state.debuggerAttachedSlot === slotId ? null : slotId)
}

function compileAndFlash() {
  compiling.value = true
  setTimeout(() => {
    const res = sim.compileAndFlashModule(flashTargetId.value, codeDrafts[flashTargetId.value])
    compileLogs.value = res.logs
    compiling.value = false
    notify(res.ok ? 'ok' : 'error', res.message)
  }, 180)
}

function openSourceKey(key: string) {
  const req = SENSOR_SOURCE_MAP[key]
  if (req) {
    flashTargetId.value = req.moduleId as SensorModId
    sourceJumpReq.value = { ...req }
  }
  activeTab.value = 'flasher'
  flasherSubMode.value = 'real'
}

function openChallengeSource(req: SourceJumpRequest) {
  flashTargetId.value = req.moduleId as SensorModId
  sourceJumpReq.value = { ...req }
  activeTab.value = 'flasher'
  flasherSubMode.value = 'real'
}

function toggleDotCell(r: number, c: number) {
  dotRows[r] ^= 1 << (7 - c)
}

function loadDotPreset(name: 'K' | 'smile' | 'heart') {
  const presets = {
    K: [0xec, 0x48, 0x50, 0x60, 0x50, 0x48, 0x48, 0xec],
    smile: [0x3c, 0x42, 0xa5, 0x81, 0xa5, 0x99, 0x42, 0x3c],
    heart: [0x00, 0x66, 0xff, 0xff, 0xff, 0x7e, 0x3c, 0x18],
  }
  presets[name].forEach((v, i) => {
    dotRows[i] = v
  })
}

function triggerPrimaryExperimentAction() {
  const k = activeExp.value.primarySensorKey
  if (k === 'fan') handleResult(sim.controlSwitchActuator('fan', !state.act.fanOn))
  else if (k === 'relay') handleResult(sim.controlSwitchActuator('relay', !state.act.relayOn))
  else if (k === 'magnet') handleResult(sim.controlSwitchActuator('magnet', !state.act.magnetOn))
  else if (k === 'stepper') handleResult(sim.controlMotorActuator({ kind: 'stepper', dir: stepperDir.value, angleDeg: stepperDeg.value }))
  else if (k === 'dcMotor') {
    const next = ((state.act.dcMotorMode % 3) + 1) as 1 | 2 | 3
    handleResult(sim.controlMotorActuator({ kind: 'dcMotor', mode: next }))
  } else if (k === 'servo') handleResult(sim.controlMotorActuator({ kind: 'servo', angleDeg: state.act.servoAngleDeg }))
  else if (k === 'speech') handleResult(sim.speakSpeech(speechInput.value))
  else if (k === 'matrixKey') handleResult(sim.pressMatrixKey(5))
  else if (k === 'touchKey') handleResult(sim.pressTouchKey(0))
  else if (k === 'nixie') handleResult(sim.controlProtocolPeripheral({ kind: 'nixie', d1: nixieD1.value, d2: nixieD2.value }))
  else if (k === 'dotMatrix') handleResult(sim.controlProtocolPeripheral({ kind: 'dotMatrix', rows: [...dotRows] }))
  else if (k === 'oled') handleResult(sim.controlProtocolPeripheral({ kind: 'oled', text: oledInput.value }))
  else {
    const prefer = activeExp.value.requiredModules[0]
    handleResult(sim.readSensor(k, prefer))
  }
}

function handleFactoryReset() {
  clearSensorSnapshot()
  sim.resetToFactory()
  for (const id of modIds.value) codeDrafts[id] = SENSOR_MODULES[id].defaultFirmwareCode
  notify('ok', '2号实验箱已恢复出厂初始状态。')
}

// 闭环巡检响应式触发（温度改变自动驱动风扇 / 距离改变自动触发倒车雷达）
watch(
  () => state.env.tempC,
  () => {
    if (state.thermostatAutoEnabled && state.power && state.serialOpen) {
      sim.evaluateThermostatLoop()
    }
  },
)

watch(
  () => state.env.ultrasonicCm,
  () => {
    if (state.radarAutoEnabled && state.power && state.serialOpen) {
      sim.evaluateRadarLoop()
    }
  },
)

let saveTimer: ReturnType<typeof setTimeout> | null = null
watch(
  state,
  () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => saveSensorSnapshot(state), 350)
  },
  { deep: true },
)

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div class="ftable-rfid-root">
    <!-- 顶部栏 -->
    <div class="studio-topbar">
      <div class="topbar-brand">
        <span class="brand-badge">SeaIOT-FTable-02 · 2号箱</span>
        <div class="brand-text">
          <strong>传感器原理与应用仿真实验室 (CC2530 + STM32 + 执行器)</strong>
          <small>大/小槽尺寸防呆 · IAR/Keil 双编译器 · 泛太 CRC8 · 实时示波器与场景闭环</small>
        </div>
      </div>

      <nav class="chapter-pills" aria-label="课程章节选择">
        <button
          v-for="ch in SENSOR_CHAPTERS"
          :key="ch.id"
          type="button"
          :class="{ active: activeChapter === ch.id }"
          @click="switchChapter(ch.id)"
        >
          {{ ch.label }}
        </button>
      </nav>

      <div class="exp-bar">
        <select :value="activeExp.id" class="exp-select" @change="selectExperiment(($event.target as HTMLSelectElement).value)">
          <option v-for="e in chapterExperiments" :key="e.id" :value="e.id">
            {{ e.code }} · {{ e.title }}
          </option>
        </select>
        <button type="button" class="btn-setup" @click="quickSetup">
          一键配齐当前实验模块
        </button>
        <button type="button" class="btn-factory-reset" @click="handleFactoryReset" title="清空状态恢复出厂默认">
          ⟲ 恢复出厂
        </button>
      </div>
    </div>

    <div v-if="toast" class="toast-banner" :class="toast.level">
      <span>{{ toast.message }}</span>
      <button type="button" @click="toast = null">×</button>
    </div>

    <!-- 主工作台 -->
    <div class="studio-grid">
      <!-- 左侧：硬件底座 (小槽 1-6 + 大槽 7-8 激活) & 模块/激励抽屉 -->
      <section class="bench-column">
        <div class="ftable-chassis">
          <div class="chassis-top-bar">
            <div class="chassis-brand">
              <div class="chassis-brand-title">无锡泛太 · SeaIOT-FTable-02（2号箱）</div>
              <div class="chassis-brand-sub">左侧小槽 10P · 右侧大槽 20P (环境大板专用)</div>
            </div>

            <div class="chassis-rails">
              <span class="rail-chip" :class="{ lit: state.power }"><i></i>3.3V</span>
              <span class="rail-chip" :class="{ lit: state.power }"><i></i>5V</span>
              <span class="rail-chip" :class="{ lit: state.power }"><i></i>12V</span>
            </div>

            <div class="chassis-controls">
              <button
                type="button"
                class="mode-knob-btn"
                title="点击旋转切换 AUTO RS485 / MANUAL RS232"
                @click="sim.setBusMode(state.busMode === 'rs485' ? 'rs232' : 'rs485')"
              >
                <span class="knob-dial" :class="{ manual: state.busMode === 'rs232' }">
                  <span class="knob-pointer"></span>
                </span>
                <span class="knob-text">
                  <strong>{{ state.busMode === 'rs485' ? 'AUTO (485)' : 'MANUAL (232)' }}</strong>
                  <small>{{ state.busMode === 'rs485' ? '0x1F 总线寻址' : '0x1E 直连点对点' }}</small>
                </span>
              </button>

              <button type="button" class="power-btn" :class="{ on: state.power }" @click="sim.setPower(!state.power)">
                <span class="power-ring">⏻</span>
                <span>{{ state.power ? '已通电' : '未上电' }}</span>
              </button>
            </div>
          </div>

          <div class="slots-stage">
            <!-- 左侧 6 个小槽 -->
            <div class="slot-zone small-zone">
              <div class="zone-caption">
                <span>10P 小模块槽位 (SL01T – SL06T)</span>
                <small>{{ selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'small' ? `点击安装【${SENSOR_MODULES[selectedModule].shortName}】` : '支持 CC2530 / STM32 小板' }}</small>
              </div>
              <div class="small-grid">
                <div
                  v-for="slot in smallSlots"
                  :key="slot.id"
                  class="mag-slot small-slot"
                  :class="{
                    occupied: Boolean(state.slots[slot.id]),
                    lit: Boolean(state.slots[slot.id] && state.power),
                    targeted: Boolean(selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'small' && !state.power && !state.slots[slot.id]),
                    'wrong-drop': Boolean(selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'large' && !state.power),
                  }"
                  @dragover.prevent
                  @drop.prevent="handleDrop($event, slot.id)"
                  @click="handleSlotClick(slot.id)"
                >
                  <div class="slot-silk-bar">
                    <span class="slot-id">{{ slot.id }}</span>
                    <span class="pogo-badge" @mouseenter="hoveredPinout = slot.id" @mouseleave="hoveredPinout = null">10P顶针</span>
                  </div>
                  <i class="mag-post tl"></i><i class="mag-post tr"></i>
                  <i class="mag-post bl"></i><i class="mag-post br"></i>

                  <div v-if="hoveredPinout === slot.id && !state.slots[slot.id]" class="pinout-popover">
                    <div class="pinout-title">图3-4 磁吸顶针</div>
                    <div v-for="(row, i) in POGO_PINOUT" :key="i" class="pinout-row">
                      <span>{{ row.left }}</span><b>○ ○</b><span>{{ row.right }}</span>
                    </div>
                  </div>

                  <template v-if="state.slots[slot.id]">
                    <div class="installed-board small-board">
                      <div class="board-overlay-top">
                        <span class="fw-pill" :class="{ blank: !state.modules[state.slots[slot.id]!].flashed, custom: state.modules[state.slots[slot.id]!].isCustomFirmware }">
                          {{ state.modules[state.slots[slot.id]!].firmwareVersion }}
                        </span>
                        <span v-if="state.slots[slot.id] === 'stm32Switch' && state.act.fanOn" class="fw-pill" style="background: #047857; color: #fff;">风扇运转中</span>
                        <span class="addr-pill">
                          {{ bytesToHex(state.modules[state.slots[slot.id]!].firmwareConfig.rs485Addr.slice(2), ':') }}
                        </span>
                      </div>

                      <div class="board-stage-center">
                        <div class="board-canvas" :class="{ full: !SENSOR_MODULES[state.slots[slot.id]!].image }">
                          <img
                            v-if="SENSOR_MODULES[state.slots[slot.id]!].image"
                            :src="SENSOR_MODULES[state.slots[slot.id]!].image!"
                            :alt="SENSOR_MODULES[state.slots[slot.id]!].shortName"
                            class="board-photo"
                          />
                          <div v-else class="proto-ext-pcb">
                            <strong>{{ SENSOR_MODULES[state.slots[slot.id]!].shortName }}</strong>
                            <span>数码管: {{ state.act.nixieDigits[0] }}{{ state.act.nixieDigits[1] }} | OLED: {{ state.act.oledText }}</span>
                            <span>{{ state.env.currentMa }}mA · {{ state.env.voltageV.toFixed(1) }}V</span>
                          </div>
                          <span class="pcb-led pwr-led" :class="{ on: state.power && state.modules[state.slots[slot.id]!].flashed }" style="left: 14%; top: 18%;"></span>
                          <span class="pcb-led act-led" :class="{ on: state.power && Date.now() - state.modules[state.slots[slot.id]!].lastTxAt < 900 }" style="left: 22%; top: 18%;"></span>
                          <span v-if="state.slots[slot.id] === 'stm32Io' && state.act.alarmOn" class="beep-wave" style="left: 84%; top: 20%;"></span>
                          <div v-if="state.debuggerAttachedSlot === slot.id" class="jlink-ribbon-tag">
                            <span>{{ SENSOR_MODULES[state.slots[slot.id]!].debuggerName }}</span>
                          </div>
                        </div>
                      </div>

                      <div class="board-overlay-actions" @click.stop>
                        <button
                          v-if="!SENSOR_MODULES[state.slots[slot.id]!].isProtocolOnly"
                          type="button"
                          class="mini-btn"
                          :class="{ active: state.debuggerAttachedSlot === slot.id }"
                          @click="toggleDebugger(slot.id)"
                        >{{ state.debuggerAttachedSlot === slot.id ? '断调试线' : '接调试线' }}</button>
                        <button
                          type="button"
                          class="mini-btn"
                          @click="flashTargetId = state.slots[slot.id]!; activeTab = 'flasher'; flasherSubMode = 'compiler'"
                        >源码</button>
                        <button
                          type="button"
                          class="mini-btn danger"
                          :disabled="state.power"
                          @click="handleResult(sim.detachModule(slot.id))"
                        >拆</button>
                      </div>
                    </div>
                  </template>
                  <div v-else class="empty-slot-hint">
                    <strong v-if="selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'small'">
                      点击吸附【{{ SENSOR_MODULES[selectedModule].shortName }}】
                    </strong>
                    <span v-else>10P 小槽 · 拖入模块</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- 右侧 2 个 20P 大槽（环境传感器母板专用！） -->
            <div class="slot-zone large-zone">
              <div class="zone-caption">
                <span>20P 大槽区 (SL07T – SL08T)</span>
                <small>环境类大板专用</small>
              </div>
              <div class="large-stack">
                <div
                  v-for="slot in largeSlots"
                  :key="slot.id"
                  class="mag-slot large-slot"
                  :class="{
                    occupied: Boolean(state.slots[slot.id]),
                    targeted: Boolean(selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'large' && !state.power && !state.slots[slot.id]),
                    'wrong-drop': Boolean(selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'small' && !state.power),
                  }"
                  @dragover.prevent
                  @drop.prevent="handleDrop($event, slot.id)"
                  @click="handleSlotClick(slot.id)"
                >
                  <div class="slot-silk-bar">
                    <span class="slot-id">{{ slot.id }}</span>
                    <span class="slot-tag">LARGE · 20P</span>
                  </div>
                  <i class="mag-post tl"></i><i class="mag-post tr"></i>
                  <i class="mag-post bl"></i><i class="mag-post br"></i>

                  <template v-if="state.slots[slot.id]">
                    <div class="installed-board large-board">
                      <div class="board-overlay-top">
                        <span class="fw-pill" :class="{ blank: !state.modules[state.slots[slot.id]!].flashed }">
                          {{ SENSOR_MODULES[state.slots[slot.id]!].shortName }}
                        </span>
                        <span class="addr-pill">02:01 · {{ state.power ? `${state.env.tempC.toFixed(1)}°C` : '断电' }}</span>
                      </div>
                      <div class="board-stage-center">
                        <div class="board-canvas">
                          <img :src="SENSOR_MODULES[state.slots[slot.id]!].image!" :alt="SENSOR_MODULES[state.slots[slot.id]!].shortName" class="board-photo" />
                          <span class="pcb-led pwr-led" :class="{ on: state.power }" style="left: 12%; top: 18%;"></span>
                          <div v-if="state.debuggerAttachedSlot === slot.id" class="jlink-ribbon-tag"><span>J-Link 20P</span></div>
                        </div>
                      </div>
                      <div class="board-overlay-actions" @click.stop>
                        <button type="button" class="mini-btn" :class="{ active: state.debuggerAttachedSlot === slot.id }" @click="toggleDebugger(slot.id)">
                          {{ state.debuggerAttachedSlot === slot.id ? '断 J-Link' : 'J-Link' }}
                        </button>
                        <button type="button" class="mini-btn" @click="flashTargetId = state.slots[slot.id]!; activeTab = 'flasher'; flasherSubMode = 'compiler'">源码</button>
                        <button type="button" class="mini-btn danger" :disabled="state.power" @click="handleResult(sim.detachModule(slot.id))">拆</button>
                      </div>
                    </div>
                  </template>
                  <div v-else class="empty-slot-hint large-empty">
                    <strong v-if="selectedModule && SENSOR_MODULES[selectedModule].slotSize === 'large'">
                      点击吸附【{{ SENSOR_MODULES[selectedModule].shortName }}】
                    </strong>
                    <span v-else>20P 大模块槽位<br /><small>请安装【环境类大板】</small></span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="chassis-footer">
            <span>
              <i class="dot" :class="state.serialOpen ? 'green' : 'off'"></i>
              总线通信：{{ state.serialOpen ? `${state.comPort} · ${state.hostBaud} bps` : '未打开' }}
            </span>
            <span>
              <i class="dot" :class="state.debuggerAttachedSlot ? 'amber' : 'off'"></i>
              调试仿真线：{{ state.debuggerAttachedSlot ? `已接 ${state.debuggerAttachedSlot}` : '未连接' }}
            </span>
          </div>
        </div>

        <!-- 下方硬件库与物理激励调节抽屉 -->
        <div class="tray-card">
          <div class="tray-tabs">
            <button type="button" :class="{ active: drawerTab === 'modules' }" @click="drawerTab = 'modules'">
              2号箱硬件模块库（11 块）
            </button>
            <button type="button" :class="{ active: drawerTab === 'stimulus' }" @click="drawerTab = 'stimulus'">
              物理环境激励 & 被测对象参数调节
            </button>
          </div>

          <div v-if="drawerTab === 'modules'" class="module-drawer">
            <div class="module-group">
              <div class="group-title">20P 大槽模块（1 块 · 仅限右侧 SL07T / SL08T）</div>
              <div class="module-cards small-cards">
                <button
                  v-for="id in largeModules"
                  :key="id"
                  type="button"
                  class="module-item"
                  :class="{ selected: selectedModule === id, installed: Boolean(sim.getInstalledSlot(id)) }"
                  :draggable="!state.power"
                  @dragstart="($event) => { if (!state.power) $event.dataTransfer?.setData('text/plain', id) }"
                  @click="selectedModule = selectedModule === id ? null : id"
                >
                  <img :src="SENSOR_MODULES[id].image!" :alt="SENSOR_MODULES[id].shortName" class="module-thumb" />
                  <div class="module-meta">
                    <strong>{{ SENSOR_MODULES[id].shortName }} (大槽专用)</strong>
                    <small>02:01 · {{ sim.getInstalledSlot(id) ?? '未装配' }}</small>
                  </div>
                </button>
              </div>
            </div>

            <div class="module-group">
              <div class="group-title">10P 小槽模块（10 块 · 装入 SL01T – SL06T）</div>
              <div class="module-cards">
                <button
                  v-for="id in smallModules"
                  :key="id"
                  type="button"
                  class="module-item"
                  :class="{ selected: selectedModule === id, installed: Boolean(sim.getInstalledSlot(id)) }"
                  :draggable="!state.power"
                  @dragstart="($event) => { if (!state.power) $event.dataTransfer?.setData('text/plain', id) }"
                  @click="selectedModule = selectedModule === id ? null : id"
                >
                  <img v-if="SENSOR_MODULES[id].image" :src="SENSOR_MODULES[id].image!" :alt="SENSOR_MODULES[id].shortName" class="module-thumb" />
                  <div v-else class="module-thumb proto-ext-pcb" style="height: 44px;">协议拓展</div>
                  <div class="module-meta">
                    <strong>{{ SENSOR_MODULES[id].shortName }}</strong>
                    <small>{{ bytesToHex(SENSOR_MODULES[id].defaultAddr.slice(2), ':') }} · {{ sim.getInstalledSlot(id) ?? '未装配' }}</small>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <div v-else class="env-slider-grid" style="padding-top: 6px;">
            <div class="env-slider-card">
              <div class="row-top"><span>环境温度 (SHT10)</span><b>{{ state.env.tempC.toFixed(1) }} °C</b></div>
              <input v-model.number="state.env.tempC" type="range" min="10" max="55" step="0.2" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>空气湿度 (SHT10)</span><b>{{ state.env.humiPct.toFixed(1) }} %RH</b></div>
              <input v-model.number="state.env.humiPct" type="range" min="15" max="95" step="0.5" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>PM2.5 粉尘</span><b>{{ state.env.pm25 }} ug/m³</b></div>
              <input v-model.number="state.env.pm25" type="range" min="5" max="350" step="5" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>超声波测距 (HC-SR04)</span><b>{{ state.env.ultrasonicCm }} cm</b></div>
              <input v-model.number="state.env.ultrasonicCm" type="range" min="3" max="200" step="1" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>称重负载 (HX712)</span><b>{{ state.env.weightGrams }} g</b></div>
              <input v-model.number="state.env.weightGrams" type="range" min="0" max="1500" step="10" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>MIC 声压电压</span><b>{{ state.env.soundMv }} mV</b></div>
              <input v-model.number="state.env.soundMv" type="range" min="200" max="3000" step="20" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>霍尔磁场 / 光照</span><b>{{ state.env.hallFlux }}mT / {{ state.env.lux }}lx</b></div>
              <input v-model.number="state.env.hallFlux" type="range" min="-100" max="100" step="2" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>电流 / 电压 (扩展)</span><b>{{ state.env.currentMa }}mA / {{ state.env.voltageV.toFixed(1) }}V</b></div>
              <input v-model.number="state.env.voltageV" type="range" min="8.5" max="13.5" step="0.1" />
            </div>
            <div class="env-slider-card" style="grid-column: span 2;">
              <div class="row-top"><span>开关量微动激励</span><small>点击切换触发态</small></div>
              <div class="flash-btn-row" style="flex-wrap: wrap;">
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.vibration }" @click="state.env.vibration = !state.env.vibration">震动: {{ state.env.vibration ? '触发' : '静' }}</button>
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.mq135Alert }" @click="state.env.mq135Alert = !state.env.mq135Alert">MQ135: {{ state.env.mq135Alert ? '超标' : '良' }}</button>
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.reedClosed }" @click="state.env.reedClosed = !state.env.reedClosed">干簧管: {{ state.env.reedClosed ? '吸合' : '开' }}</button>
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.irReflectBlocked }" @click="state.env.irReflectBlocked = !state.env.irReflectBlocked">红外反射: {{ state.env.irReflectBlocked ? '遮挡' : '无' }}</button>
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.irBeamBlocked }" @click="state.env.irBeamBlocked = !state.env.irBeamBlocked">红外对射: {{ state.env.irBeamBlocked ? '阻断' : '通' }}</button>
                <button type="button" class="mini-tool-btn" :class="{ active: state.env.pirDetected }" @click="state.env.pirDetected = !state.env.pirDetected">PIR人体: {{ state.env.pirDetected ? '有人' : '无' }}</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 右侧：上位机与四标签实验室面板 -->
      <section class="host-column">
        <div class="serial-bar">
          <div class="serial-left">
            <span class="serial-title">虚拟串口</span>
            <select v-model="state.comPort" :disabled="state.serialOpen">
              <option value="COM3">COM3 (RS485 / RS232)</option>
              <option value="COM5">COM5 (USB-TTL)</option>
            </select>
            <select v-model.number="state.hostBaud" :disabled="state.serialOpen">
              <option :value="9600">9600 bps</option>
              <option :value="38400">38400 bps</option>
              <option :value="57600">57600 bps (实板默认)</option>
              <option :value="115200">115200 bps</option>
            </select>
            <button type="button" class="serial-toggle" :class="{ open: state.serialOpen }" @click="sim.openSerial(!state.serialOpen)">
              {{ state.serialOpen ? '已打开 · 断开' : '打开串口' }}
            </button>
          </div>
          <span class="serial-mode-tag">{{ state.busMode === 'rs485' ? 'RS485 多机' : 'RS232 点对点' }}</span>
        </div>

        <div class="right-tabs">
          <button type="button" :class="{ active: activeTab === 'host' }" @click="activeTab = 'host'">控制台与实时波形</button>
          <button type="button" :class="{ active: activeTab === 'protocol' }" @click="activeTab = 'protocol'">
            协议解析 <i class="tab-badge">{{ state.packetLogs.length }}</i>
          </button>
          <button type="button" :class="{ active: activeTab === 'flasher' }" @click="activeTab = 'flasher'">烧录 / 源码 / 闯关</button>
          <button type="button" :class="{ active: activeTab === 'guide' }" @click="activeTab = 'guide'">
            实验手册 <i class="tab-badge">{{ activeExp.steps.filter((s) => state.completedSteps[s.id]).length }}/{{ activeExp.steps.length }}</i>
          </button>
        </div>

        <div class="right-body">
          <!-- Tab 1: 采集 / 闭环场景 / 执行器与协议外设控制台 -->
          <div v-if="activeTab === 'host'" class="host-body">
            <!-- 当前实验快捷主操作卡 -->
            <div class="panel-card">
              <div class="panel-header">
                <div>
                  <h4>{{ activeExp.code }} · {{ activeExp.title }}</h4>
                  <span v-if="activeExp.isProtocolOnly" class="kind-pill bugfix">泛太通用协议纯仿真 · 无独立源码包</span>
                </div>
                <button type="button" class="btn-primary" @click="triggerPrimaryExperimentAction">
                  执行/采集当前项目
                </button>
              </div>
            </div>

            <!-- 综合联动项目 17 & 18 专项控制台 -->
            <div v-if="activeExp.id === 'st-17' || activeChapter === 'stm32sensor'" class="panel-card">
              <div class="panel-header">
                <h4>综合闭环联动场景（项目 17 温控仪 · 项目 18 倒车雷达）</h4>
              </div>
              <div class="flash-btn-row" style="flex-wrap: wrap; align-items: center;">
                <label class="mini-tool-btn" :class="{ active: state.thermostatAutoEnabled }">
                  <input v-model="state.thermostatAutoEnabled" type="checkbox" style="margin-right: 4px;" />
                  项目17 风扇温控自动巡检 (阈值 {{ state.modules.stm32Env.firmwareConfig.tempWarnThresholdC }}°C)
                </label>
                <button type="button" class="btn-outline" @click="handleResult(sim.evaluateThermostatLoop())">手动触发一次温控判定</button>
              </div>
              <div class="flash-btn-row" style="flex-wrap: wrap; align-items: center; margin-top: 6px;">
                <label class="mini-tool-btn" :class="{ active: state.radarAutoEnabled }">
                  <input v-model="state.radarAutoEnabled" type="checkbox" style="margin-right: 4px;" />
                  项目18 倒车雷达自动报警 (警戒 {{ state.modules.stm32Detect.firmwareConfig.radarWarnDistanceCm }}cm)
                </label>
                <button type="button" class="btn-outline" @click="handleResult(sim.evaluateRadarLoop())">手动触发一次倒车测距</button>
              </div>
            </div>

            <!-- 传感快捷采集矩阵（CC2530 / STM32） -->
            <div v-if="activeChapter !== 'actuator'" class="panel-card">
              <h4>传感器多通道实时采集（0x04 系列指令）</h4>
              <div class="flash-btn-row" style="flex-wrap: wrap; gap: 6px;">
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('tempHumi', activeChapter === 'cc2530' ? 'cc2530Sensor1' : 'stm32Env'))">温湿度 0x02/1C</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('lux', activeChapter === 'cc2530' ? 'cc2530Sensor1' : 'stm32Env'))">光照 0x48</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('dew', activeChapter === 'cc2530' ? 'cc2530Sensor1' : 'stm32Env'))">结露 0x2C</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('pm25', 'stm32Env'))">PM2.5 0x36</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('uv', 'stm32Env'))">紫外线 0x6A</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('airQuality', 'cc2530Sensor1'))">空气质量 0x7E</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('ultrasonic', 'stm32Detect'))">超声波 0x26</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('weight', 'stm32Physics'))">称重 0x5C</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('sound', 'stm32Recognition'))">声音 0x1A</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('color', 'stm32Recognition'))">TCS3200颜色 0x78</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('imu', activeChapter === 'cc2530' ? 'cc2530Sensor2' : 'stm32Magnetic'))">MPU9250九轴 0x72</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('hall', activeChapter === 'cc2530' ? 'cc2530Sensor2' : 'stm32Magnetic'))">霍尔 0x18</button>
                <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('reed', activeChapter === 'cc2530' ? 'cc2530Sensor2' : 'stm32Magnetic'))">干簧管 0x6E</button>
              </div>
              <div style="margin-top: 8px; display: flex; align-items: center; gap: 8px; font-size: 12px;">
                <span>颜色识读待测色卡：</span>
                <button type="button" class="mini-tool-btn" @click="state.env.colorRgb = [228, 52, 48]">红卡</button>
                <button type="button" class="mini-tool-btn" @click="state.env.colorRgb = [48, 198, 72]">绿卡</button>
                <button type="button" class="mini-tool-btn" @click="state.env.colorRgb = [46, 118, 232]">蓝卡</button>
                <span :style="{ display: 'inline-block', width: '16px', height: '16px', borderRadius: '4px', background: `rgb(${state.env.colorRgb.join(',')})` }"></span>
              </div>
            </div>

            <!-- 执行、IO 与通用协议扩展交互控制区 -->
            <div v-else class="host-stack">
              <div class="panel-card">
                <h4>开关与电机执行器控制台 (0x06 系列)</h4>
                <div class="flash-btn-row" style="flex-wrap: wrap;">
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlSwitchActuator('fan', !state.act.fanOn))">
                    风扇: {{ state.act.fanOn ? '运转中 (关)' : '待机 (开 0x2B)' }}
                  </button>
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlSwitchActuator('relay', !state.act.relayOn))">
                    继电器: {{ state.act.relayOn ? '吸合 (断)' : '释放 (吸 0x03)' }}
                  </button>
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlSwitchActuator('magnet', !state.act.magnetOn))">
                    电磁铁: {{ state.act.magnetOn ? '通电吸合' : '断电释放 (0x4D)' }}
                  </button>
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlAlarm(!state.act.alarmOn))">
                    声光报警器: {{ state.act.alarmOn ? '告警中' : '关闭 (0x5B)' }}
                  </button>
                </div>

                <div class="flash-btn-row" style="margin-top: 8px; flex-wrap: wrap; align-items: center;">
                  <span>步进 0x59：</span>
                  <select v-model.number="stepperDir" style="padding: 3px 6px;">
                    <option :value="1">正转</option>
                    <option :value="2">反转</option>
                  </select>
                  <input v-model.number="stepperDeg" type="number" min="15" max="360" style="width: 64px; padding: 3px 6px;" />°
                  <button type="button" class="btn-primary" @click="handleResult(sim.controlMotorActuator({ kind: 'stepper', dir: stepperDir, angleDeg: stepperDeg }))">驱动步进 ({{ state.act.stepperAngleDeg }}°)</button>
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlMotorActuator({ kind: 'dcMotor', mode: state.act.dcMotorMode === 1 ? 2 : state.act.dcMotorMode === 2 ? 3 : 1 }))">
                    减速电机: {{ state.act.dcMotorMode === 1 ? '正转' : state.act.dcMotorMode === 2 ? '反转' : '停止' }}
                  </button>
                </div>

                <div class="flash-btn-row" style="margin-top: 8px; align-items: center;">
                  <span>舵机 0x51：<b>{{ state.act.servoAngleDeg }}°</b></span>
                  <input v-model.number="state.act.servoAngleDeg" type="range" min="0" max="180" step="5" style="flex: 1;" />
                  <button type="button" class="btn-outline" @click="handleResult(sim.controlMotorActuator({ kind: 'servo', angleDeg: state.act.servoAngleDeg }))">下发 PWM</button>
                </div>

                <div class="flash-btn-row" style="margin-top: 8px;">
                  <input v-model="speechInput" type="text" class="hex-input" style="flex: 1;" placeholder="SYN6288 中文播报正文" />
                  <button type="button" class="btn-outline" @click="handleResult(sim.speakSpeech(speechInput))">播报 0x06 0x53</button>
                </div>
              </div>

              <!-- IO 键盘与 8 键触控 -->
              <div class="ext-display-grid">
                <div class="panel-card">
                  <h4>4×4 矩阵键盘 (0x04 0x7A)</h4>
                  <div class="keypad-4x4">
                    <button
                      v-for="k in 16"
                      :key="k"
                      type="button"
                      class="keypad-btn"
                      :class="{ last: state.act.lastMatrixKey === k - 1 }"
                      @click="handleResult(sim.pressMatrixKey(k - 1))"
                    >S{{ k - 1 }}</button>
                  </div>
                </div>

                <div class="panel-card">
                  <h4>TTP229L 触控8按键 (0x04 0x7C)</h4>
                  <div class="touch-8-row">
                    <button
                      v-for="i in 8"
                      :key="i"
                      type="button"
                      class="touch-pad-btn"
                      :class="{ last: state.act.lastTouchKey === i - 1 }"
                      @click="handleResult(sim.pressTouchKey(i - 1))"
                    >K{{ i - 1 }}</button>
                  </div>
                  <div style="margin-top: 10px; font-size: 11.5px; color: #475569;">
                    电参采集 (泛太通用协议纯仿真)：
                    <div class="flash-btn-row" style="margin-top: 4px;">
                      <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('current', 'protoExt'))">采电流 0x13 ({{ state.env.currentMa }}mA)</button>
                      <button type="button" class="btn-outline" @click="handleResult(sim.readSensor('voltage', 'protoExt'))">采电压 0x3B ({{ state.env.voltageV.toFixed(2) }}V)</button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 泛太协议纯仿真显示面板 -->
              <div class="panel-card">
                <div class="panel-header">
                  <h4>泛太通用协议显示外设（无独立源码包 · 纯协议仿真）</h4>
                </div>
                <div class="ext-display-grid">
                  <div>
                    <div style="font-size: 11.5px; font-weight: 700; margin-bottom: 4px;">数码管 (0x06 0x55)</div>
                    <div class="nixie-digits">{{ state.act.nixieDigits[0] }}{{ state.act.nixieDigits[1] }}</div>
                    <div class="flash-btn-row" style="margin-top: 6px;">
                      <input v-model.number="nixieD1" type="number" min="0" max="9" style="width: 44px;" />
                      <input v-model.number="nixieD2" type="number" min="0" max="9" style="width: 44px;" />
                      <button type="button" class="btn-outline" @click="handleResult(sim.controlProtocolPeripheral({ kind: 'nixie', d1: nixieD1, d2: nixieD2 }))">显示</button>
                    </div>
                  </div>

                  <div>
                    <div style="font-size: 11.5px; font-weight: 700; margin-bottom: 4px;">8×8 点阵屏 (0x06 0x29)</div>
                    <div class="dot-matrix-grid">
                      <template v-for="(rowByte, r) in dotRows" :key="r">
                        <div
                          v-for="c in 8"
                          :key="`${r}-${c}`"
                          class="dot-cell"
                          :class="{ lit: Boolean((rowByte >> (8 - c)) & 1) }"
                          @click="toggleDotCell(r, c - 1)"
                        ></div>
                      </template>
                    </div>
                    <div class="flash-btn-row" style="margin-top: 6px;">
                      <button type="button" class="mini-tool-btn" @click="loadDotPreset('K')">K</button>
                      <button type="button" class="mini-tool-btn" @click="loadDotPreset('smile')">笑脸</button>
                      <button type="button" class="mini-tool-btn" @click="loadDotPreset('heart')">心形</button>
                      <button type="button" class="btn-outline" @click="handleResult(sim.controlProtocolPeripheral({ kind: 'dotMatrix', rows: [...dotRows] }))">下发 12B</button>
                    </div>
                  </div>

                  <div>
                    <div style="font-size: 11.5px; font-weight: 700; margin-bottom: 4px;">OLED 屏幕 (0x06 0x57)</div>
                    <div class="oled-screen-box">{{ state.act.oledText }}</div>
                    <div class="flash-btn-row" style="margin-top: 6px;">
                      <input v-model="oledInput" type="text" class="hex-input" style="width: 110px;" />
                      <button type="button" class="btn-outline" @click="handleResult(sim.controlProtocolPeripheral({ kind: 'oled', text: oledInput }))">刷新</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 实时示波器 / PWM 脉宽图 -->
            <div class="scope-card">
              <div class="scope-head">
                <strong>{{ activeExp.primarySensorKey === 'servo' ? 'PWM 20ms 方波实时占空比' : '传感器采样实时波形示波器' }}</strong>
                <span v-if="activeExp.primarySensorKey === 'servo'">周期 20ms · 脉宽 {{ (0.5 + (state.act.servoAngleDeg / 180) * 2).toFixed(2) }} ms ({{ state.act.servoAngleDeg }}°)</span>
                <span v-else-if="latestSample">{{ latestSample.label }} = {{ latestSample.value }} {{ latestSample.unit }} ({{ state.telemetryHistory.length }} 采样)</span>
                <span v-else>点击上方采集按钮生成实时曲线</span>
              </div>
              <svg viewBox="0 0 400 95" class="scope-svg">
                <line x1="10" y1="22" x2="390" y2="22" stroke="#1e293b" stroke-dasharray="3 3" />
                <line x1="10" y1="53" x2="390" y2="53" stroke="#1e293b" stroke-dasharray="3 3" />
                <line x1="10" y1="84" x2="390" y2="84" stroke="#334155" />
                <path v-if="activeExp.primarySensorKey === 'servo'" :d="pwmSquarePath" fill="none" stroke="#f59e0b" stroke-width="2.2" />
                <polyline v-else-if="scopePoints" :points="scopePoints" fill="none" stroke="#38bdf8" stroke-width="2.2" />
              </svg>
            </div>
          </div>

          <!-- Tab 2: 协议解析与报文区 -->
          <div v-else-if="activeTab === 'protocol'" class="protocol-studio">
            <div class="panel-card">
              <h4>泛太协议十六进制帧发送与 CRC8 自动检验</h4>
              <div class="hex-builder-row">
                <input v-model="customHexInput" type="text" class="hex-input" />
                <button type="button" class="btn-primary" @click="handleResult(sim.sendCustomHex(customHexInput))">发送测试</button>
              </div>
            </div>

            <div class="panel-card" v-if="decodedHexInfo">
              <div class="panel-header">
                <h4>字节级解剖：{{ decodedHexInfo.ok ? 'CRC8 通过' : '帧校验异常' }}</h4>
                <button
                  v-if="SENSOR_MODULES[flashTargetId]?.sourceBundleKey"
                  type="button"
                  class="link-btn"
                  @click="openSourceKey(`${flashTargetId}:${activeExp.primarySensorKey}`)"
                >跳转对应 C 函数源码</button>
              </div>
              <div v-if="decodedHexInfo.ok" class="dissect-grid">
                <div v-for="(seg, idx) in decodedHexInfo.segments" :key="idx" class="seg-chip" :class="seg.tone">
                  <div class="seg-lbl">{{ seg.label }}</div>
                  <div class="seg-hex">{{ seg.bytesHex }}</div>
                  <div class="seg-desc">{{ seg.meaning }}</div>
                </div>
              </div>
              <div v-else class="notice-banner error">{{ decodedHexInfo.error }}</div>
            </div>

            <div class="panel-card">
              <div class="panel-header">
                <h4>串口报文流（点击任意行解剖字段）</h4>
                <button type="button" class="mini-tool-btn" @click="state.packetLogs.length = 0">清空</button>
              </div>
              <div class="pkt-table-wrap">
                <table class="pkt-table">
                  <thead>
                    <tr><th>时间</th><th>方向</th><th>来源/目标</th><th>摘要</th><th>HEX</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="pkt in state.packetLogs" :key="pkt.id" style="cursor: pointer;" @click="selectedPacketHex = pkt.hex; customHexInput = pkt.hex">
                      <td>{{ pkt.timestamp }}</td>
                      <td><span class="dir-tag" :class="pkt.direction.toLowerCase()">{{ pkt.direction }}</span></td>
                      <td>{{ pkt.sourceLabel }}</td>
                      <td>{{ pkt.summary }}</td>
                      <td class="mono hex-cell">{{ pkt.hex }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- Tab 3: 编译烧录 / 真实源码 / 闯关 -->
          <div v-else-if="activeTab === 'flasher'" class="flasher-studio">
            <div class="flash-subtabs">
              <button type="button" :class="{ active: flasherSubMode === 'compiler' }" @click="flasherSubMode = 'compiler'">
                IAR / Keil 虚拟编译烧录
              </button>
              <button type="button" :class="{ active: flasherSubMode === 'real' }" @click="flasherSubMode = 'real'">
                实板源码研习 ({{ SENSOR_MODULES[flashTargetId]?.toolchain }})
              </button>
              <button type="button" :class="{ active: flasherSubMode === 'challenge' }" @click="flasherSubMode = 'challenge'">
                源码填空与排错闯关 (8 关)
              </button>
            </div>

            <template v-if="flasherSubMode === 'compiler'">
              <div class="panel-card">
                <div class="flasher-bar">
                  <div class="flash-target">
                    <label>目标板卡</label>
                    <select v-model="flashTargetId">
                      <option v-for="id in modIds" :key="id" :value="id">
                        {{ SENSOR_MODULES[id].name }} ({{ sim.getInstalledSlot(id) ?? '未插槽' }})
                      </option>
                    </select>
                  </div>
                  <div class="flash-status">
                    <span class="debugger-pill" :class="{ ok: Boolean(sim.getInstalledSlot(flashTargetId) && state.debuggerAttachedSlot === sim.getInstalledSlot(flashTargetId)) }">
                      {{ SENSOR_MODULES[flashTargetId].debuggerName }}
                    </span>
                  </div>
                </div>

                <textarea v-model="codeDrafts[flashTargetId]" class="code-editor" rows="12" spellcheck="false"></textarea>
                <div class="flash-btn-row">
                  <button type="button" class="btn-primary" :disabled="compiling" @click="compileAndFlash">
                    {{ compiling ? '编译下载中...' : `编译并经 ${SENSOR_MODULES[flashTargetId].debuggerName} 下载` }}
                  </button>
                  <button type="button" class="btn-outline" @click="codeDrafts[flashTargetId] = SENSOR_MODULES[flashTargetId].defaultFirmwareCode">还原默认</button>
                  <button type="button" class="btn-outline danger-outline" @click="handleResult(sim.eraseModuleFirmware(flashTargetId))">擦除芯片</button>
                </div>
              </div>
              <div class="panel-card build-output">
                <h4>{{ SENSOR_MODULES[flashTargetId].toolchain }} 编译输出</h4>
                <pre>{{ compileLogs.join('\n') }}</pre>
              </div>
            </template>

            <SharedSourceExplorer
              v-else-if="flasherSubMode === 'real'"
              :bundle-key="activeSourceBundleKey"
              :jump-request="sourceJumpReq"
              @notify="notify"
            />

            <SharedSourceChallenge
              v-else
              :challenges="SENSOR_SOURCE_CHALLENGES"
              :completed-map="state.completedChallenges"
              :active-chapter="activeChapter"
              @open-real-source="openChallengeSource"
              @notify="notify"
            />
          </div>

          <!-- Tab 4: 实验指导与日志 -->
          <div v-else class="guide-studio">
            <div class="panel-card guide-card">
              <div class="guide-head">
                <span class="exp-badge">{{ activeExp.code }}</span>
                <h4>{{ activeExp.title }}</h4>
              </div>
              <p class="subtitle">{{ activeExp.subtitle }}</p>
              <div class="guide-block"><h5>实验目标</h5><p>{{ activeExp.objective }}</p></div>
              <div class="guide-block"><h5>硬件机理</h5><p>{{ activeExp.theory }}</p></div>
              <div v-if="activeExp.sourceFile" class="guide-block">
                <h5>关联真实源码</h5>
                <button type="button" class="source-chip-btn" @click="openSourceKey(`${activeExp.requiredModules[0]}:${activeExp.primarySensorKey}`)">
                  查阅 {{ activeExp.sourceFile }}
                </button>
              </div>
              <div class="guide-block">
                <h5>实训验收清单</h5>
                <div class="checklist">
                  <div v-for="step in activeExp.steps" :key="step.id" class="check-item" :class="{ done: state.completedSteps[step.id] }">
                    <span class="check-mark">{{ state.completedSteps[step.id] ? '✔' : '○' }}</span>
                    <span>{{ step.text }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="panel-card event-card">
              <h4>系统运行事件日志</h4>
              <div class="event-list">
                <div v-for="ev in state.eventLogs" :key="ev.id" class="event-row" :class="ev.level">
                  <span class="ev-time">{{ ev.timestamp }}</span>
                  <span>{{ ev.message }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { SourceJumpRequest } from '../ftable-shared/platform'
import type { UnifiedBenchController } from '../ftable-shared/unifiedBench'
import SharedSourceChallenge from '../ftable-shared/SharedSourceChallenge.vue'
import SharedSourceExplorer from '../ftable-shared/SharedSourceExplorer.vue'
import {
  SENSOR_EXPERIMENTS,
  SENSOR_MODULES,
  type SensorChapterId,
  type SensorModId,
} from './core/catalog'
import { annotateSensorFrame, parseFrame } from './core/protocol'
import { SENSOR_SOURCE_MAP } from './core/sourceCatalog'
import { SENSOR_SOURCE_CHALLENGES } from './core/sourceChallenges'

const props = defineProps<{
  unified: UnifiedBenchController
}>()

const sim = props.unified.sensorSim
const state = sim.state
const chassis = props.unified.chassis

const activeChapter = computed<SensorChapterId>(() =>
  SENSOR_EXPERIMENTS.find((e) => e.id === state.activeExperimentId)?.chapter ?? 'cc2530',
)
const activeTab = ref<'host' | 'protocol' | 'flasher' | 'guide'>('host')
const flasherSubMode = ref<'compiler' | 'real' | 'challenge'>('compiler')
const flashTargetId = ref<SensorModId>('cc2530Sensor1')
const selectedPacketHex = ref('')
const customHexInput = ref('FE 1F 0A 12 00 00 00 00 00 00 02 01 04 01 01 00 3A FF')

const modIds = computed(() => Object.keys(SENSOR_MODULES) as SensorModId[])
const codeDrafts = reactive<Record<SensorModId, string>>(
  Object.fromEntries(modIds.value.map((id) => [id, state.modules[id].sourceCode])) as Record<SensorModId, string>,
)
const compileLogs = ref<string[]>(['等待通过 IAR / Keil 虚拟编译器编译并下载固件...'])
const compiling = ref(false)
const sourceJumpReq = ref<SourceJumpRequest | null>(null)
const scopeOverrideMode = ref<'auto' | 'pwm' | 'sensor'>('auto')

// 执行器控制台局部输入状态
const stepperDir = ref<1 | 2>(1)
const stepperDeg = ref(90)
const speechInput = ref('请注意前方障碍物，保持安全距离')
const nixieD1 = ref(state.act.nixieDigits[0])
const nixieD2 = ref(state.act.nixieDigits[1])
const oledInput = ref(state.act.oledText)
const dotRows = reactive<number[]>([...state.act.dotMatrixRows])

const activeExp = computed(
  () => SENSOR_EXPERIMENTS.find((e) => e.id === state.activeExperimentId) ?? SENSOR_EXPERIMENTS[0],
)

const activeSourceBundleKey = computed(() => {
  const m = SENSOR_MODULES[flashTargetId.value]
  return m?.sourceBundleKey ?? ''
})

const showPwmTrace = computed(() => {
  if (scopeOverrideMode.value === 'pwm') return true
  if (scopeOverrideMode.value === 'sensor') return false
  return activeExp.value.primarySensorKey === 'servo'
})

watch(
  () => chassis.pendingFlasherTarget,
  (req) => {
    if (!req || req.course !== 'sensor') return
    if (req.targetId in SENSOR_MODULES) flashTargetId.value = req.targetId as SensorModId
    activeTab.value = 'flasher'
    flasherSubMode.value = req.mode === 'real' ? 'real' : req.mode === 'challenge' ? 'challenge' : 'compiler'
    chassis.pendingFlasherTarget = null
  },
  { immediate: true },
)

// 当切换实验时刷新默认固件编辑目标（若尚未处于烧录面板指定目标）
watch(
  () => state.activeExperimentId,
  (expId) => {
    const exp = SENSOR_EXPERIMENTS.find((e) => e.id === expId)
    if (exp && exp.requiredModules.length > 0 && activeTab.value !== 'flasher') {
      flashTargetId.value = exp.requiredModules[0]
    }
  },
)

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
  props.unified.emitToast(level, message)
}

function handleResult(res: { ok: boolean; message: string; hex?: string }) {
  notify(res.ok ? 'ok' : 'warn', res.message)
  if (res.hex) selectedPacketHex.value = res.hex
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

onBeforeUnmount(() => {
  // unified bench cleans up persistence
})
</script>

<template>
  <!-- 右侧：2号箱（传感器与执行器）控制台与四标签实验室面板 -->
  <section class="host-column">
    <div class="serial-bar">
      <div class="serial-left">
        <span class="serial-title">虚拟串口</span>
        <select :value="chassis.comPort" :disabled="chassis.serialOpen" @change="unified.setComPort(($event.target as HTMLSelectElement).value)">
          <option value="COM3">COM3 (RS485 / RS232)</option>
          <option value="COM4">COM4 (USB-TTL)</option>
          <option value="COM5">COM5 (扩展串口)</option>
        </select>
        <select :value="chassis.hostBaud" :disabled="chassis.serialOpen" @change="unified.setHostBaud(Number(($event.target as HTMLSelectElement).value))">
          <option :value="9600">9600 bps</option>
          <option :value="38400">38400 bps</option>
          <option :value="57600">57600 bps (实板默认)</option>
          <option :value="115200">115200 bps</option>
        </select>
        <button type="button" class="serial-toggle" :class="{ open: chassis.serialOpen }" @click="unified.setSerialOpen(!chassis.serialOpen)">
          {{ chassis.serialOpen ? '已打开 · 断开' : '打开串口' }}
        </button>
      </div>
      <span class="serial-mode-tag">{{ chassis.busMode === 'RS485' ? 'RS485 多机' : 'RS232 点对点' }}</span>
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
                <strong>{{ showPwmTrace ? 'PWM 20ms 方波实时占空比' : '传感器采样实时波形示波器' }}</strong>
                <div class="flash-btn-row" style="gap: 4px;">
                  <button type="button" class="mini-tool-btn" :class="{ active: !showPwmTrace }" @click="scopeOverrideMode = 'sensor'">传感曲线</button>
                  <button type="button" class="mini-tool-btn" :class="{ active: showPwmTrace }" @click="scopeOverrideMode = 'pwm'">PWM 舵机</button>
                </div>
                <span v-if="showPwmTrace">周期 20ms · 脉宽 {{ (0.5 + (state.act.servoAngleDeg / 180) * 2).toFixed(2) }} ms ({{ state.act.servoAngleDeg }}°)</span>
                <span v-else-if="latestSample">{{ latestSample.label }} = {{ latestSample.value }} {{ latestSample.unit }} ({{ state.telemetryHistory.length }} 采样)</span>
                <span v-else>点击上方采集生成实时曲线</span>
              </div>
              <svg viewBox="0 0 400 95" class="scope-svg">
                <line x1="10" y1="22" x2="390" y2="22" stroke="#1e293b" stroke-dasharray="3 3" />
                <line x1="10" y1="53" x2="390" y2="53" stroke="#1e293b" stroke-dasharray="3 3" />
                <line x1="10" y1="84" x2="390" y2="84" stroke="#334155" />
                <path v-if="showPwmTrace" :d="pwmSquarePath" fill="none" stroke="#f59e0b" stroke-width="2.2" />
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
</template>

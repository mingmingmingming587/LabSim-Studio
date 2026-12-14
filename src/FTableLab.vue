<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import './ftable-rfid/style.css'
import './ftable-shared/shared-extra.css'
import type { Course } from './simulation'
import { CHAPTERS as RFID_CHAPTERS, EXPERIMENTS as RFID_EXPS, getExperimentById as getRfidExpById, type ChapterId as RfidChapterId } from './ftable-rfid/core/catalog'
import { SENSOR_CHAPTERS, SENSOR_EXPERIMENTS, type SensorChapterId } from './ftable-sensor/core/catalog'
import { ZB_CHAPTERS, ZB_EXPERIMENTS, type ZbChapterId } from './ftable-zigbee/core/catalog'
import { createUnifiedBench } from './ftable-shared/unifiedBench'
import FTableUnifiedBench from './ftable-shared/FTableUnifiedBench.vue'
import FTableZigbeeStudio from './ftable-zigbee/FTableZigbeeStudio.vue'
import FTableSensorStudio from './ftable-sensor/FTableSensorStudio.vue'
import FTableRfidStudio from './ftable-rfid/FTableRfidStudio.vue'

const bench = createUnifiedBench()
provide('ftableUnifiedBench', bench)

const chassis = bench.chassis
const course = computed<Course>({
  get: () => chassis.activeCourse,
  set: (v) => {
    chassis.activeCourse = v
  },
})

const nowTick = ref(Date.now())
const toastVisible = ref(false)
let toastTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => chassis.notifyTick,
  () => {
    if (!chassis.lastToast) return
    toastVisible.value = true
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastVisible.value = false
    }, 3900)
  },
)

// 当前箱章节与实验统一视图适配
const zbActiveChapter = computed<ZbChapterId>(
  () => ZB_EXPERIMENTS.find((e) => e.id === bench.zbSim.state.activeExperimentId)?.chapter ?? 'basic',
)
const sensorActiveChapter = computed<SensorChapterId>(
  () => SENSOR_EXPERIMENTS.find((e) => e.id === bench.sensorSim.state.activeExperimentId)?.chapter ?? 'cc2530',
)

const activeChapterList = computed(() => {
  if (course.value === 'zigbee') return ZB_CHAPTERS.map((c) => ({ id: c.id, label: c.label }))
  if (course.value === 'sensor') return SENSOR_CHAPTERS.map((c) => ({ id: c.id, label: c.label }))
  return RFID_CHAPTERS.map((c) => ({ id: c.id, label: c.shortTitle }))
})

const activeChapterId = computed(() => {
  if (course.value === 'zigbee') return zbActiveChapter.value
  if (course.value === 'sensor') return sensorActiveChapter.value
  return chassis.rfidUi.activeChapter
})

const activeExperimentList = computed(() => {
  if (course.value === 'zigbee') {
    return ZB_EXPERIMENTS.filter((e) => e.chapter === zbActiveChapter.value).map((e) => ({
      id: e.id,
      label: `${e.code} · ${e.title}`,
    }))
  }
  if (course.value === 'sensor') {
    return SENSOR_EXPERIMENTS.filter((e) => e.chapter === sensorActiveChapter.value).map((e) => ({
      id: e.id,
      label: `${e.code} · ${e.title}`,
    }))
  }
  return RFID_EXPS.filter((e) => e.chapter === chassis.rfidUi.activeChapter).map((e) => ({
    id: e.id,
    label: `${e.code} ${e.title}${e.isComprehensive ? ' ★综合' : ''}`,
  }))
})

const activeExperimentId = computed<string>({
  get() {
    if (course.value === 'zigbee') return bench.zbSim.state.activeExperimentId
    if (course.value === 'sensor') return bench.sensorSim.state.activeExperimentId
    return chassis.rfidUi.activeExpId
  },
  set(val) {
    if (course.value === 'zigbee') {
      bench.zbSim.state.activeExperimentId = val
    } else if (course.value === 'sensor') {
      bench.sensorSim.state.activeExperimentId = val
    } else {
      chassis.rfidUi.activeExpId = val
      const exp = getRfidExpById(val)
      if (exp.chapter !== chassis.rfidUi.activeChapter) chassis.rfidUi.activeChapter = exp.chapter
    }
  },
})

function selectChapter(id: string) {
  if (course.value === 'zigbee') {
    const first = ZB_EXPERIMENTS.find((e) => e.chapter === (id as ZbChapterId))
    if (first) bench.zbSim.state.activeExperimentId = first.id
  } else if (course.value === 'sensor') {
    const first = SENSOR_EXPERIMENTS.find((e) => e.chapter === (id as SensorChapterId))
    if (first) bench.sensorSim.state.activeExperimentId = first.id
  } else {
    chassis.rfidUi.activeChapter = id as RfidChapterId
    const first = RFID_EXPS.find((e) => e.chapter === id)
    if (first) chassis.rfidUi.activeExpId = first.id
  }
}

function handleQuickSetup() {
  if (course.value === 'zigbee') {
    bench.zbSim.setupExperimentQuick(bench.zbSim.state.activeExperimentId)
  } else if (course.value === 'sensor') {
    bench.sensorSim.setupExperimentQuick(bench.sensorSim.state.activeExperimentId)
  } else {
    bench.rfidSim.quickSetupExperiment(chassis.rfidUi.activeExpId)
  }
}

function handleFactoryReset() {
  bench.resetAllToFactory()
}

const subheadingText = computed(() => {
  if (course.value === 'zigbee') {
    return 'SeaIOT-FTable-02 · 1号箱（ZigBee Z-Stack · IAR · 自愈拓扑 · 可无线中继控制同台 2号箱外设）'
  }
  if (course.value === 'sensor') {
    return 'SeaIOT-FTable-02 · 2号箱（大/小槽防呆 · IAR/Keil · 舵机/步进/报警器 · 可被 3号箱直接调用）'
  }
  return 'SeaIOT-FTable-02 · 3号箱（真协议 CRC8 · 6大识别系列 · 停车收费/ETC/门禁跨箱调用 2号箱执行器）'
})

const brandTitle = computed(() => {
  if (course.value === 'zigbee') return '1号箱 · ZigBee 无线通信实验控制台'
  if (course.value === 'sensor') return '2号箱 · 传感器与执行器控制台'
  return '3号箱 · RFID 自动识别综合实验台'
})

// 2号箱自动闭环联动（无论当前停留在哪一箱界面，同一底座后台均实时生效）
watch(
  () => bench.sensorSim.state.env.tempC,
  () => {
    if (bench.sensorSim.state.thermostatAutoEnabled && chassis.power && chassis.serialOpen) {
      bench.sensorSim.evaluateThermostatLoop()
    }
  },
)
watch(
  () => bench.sensorSim.state.env.ultrasonicCm,
  () => {
    if (bench.sensorSim.state.radarAutoEnabled && chassis.power && chassis.serialOpen) {
      bench.sensorSim.evaluateRadarLoop()
    }
  },
)

let tickHandle: ReturnType<typeof setInterval> | null = null
let uhfHandle: ReturnType<typeof setInterval> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => bench.saveNow(), 260)
}

watch(
  [() => chassis, () => bench.rfidSim.state, () => bench.sensorSim.state, () => bench.zbSim.state],
  scheduleSave,
  { deep: true },
)

onMounted(() => {
  if (bench.hasSavedState) {
    bench.emitToast('info', '已恢复上次关闭前的跨箱底座与三箱配置；点右上角【恢复出厂】可随时还原。')
  } else {
    bench.emitToast('info', '欢迎使用三箱共基 SeaIOT-FTable-02 仿真台！可从 1/2/3 号箱选板卡装入同一底座互调。')
  }
  window.addEventListener('beforeunload', bench.saveNow)
  tickHandle = setInterval(() => {
    nowTick.value = Date.now()
  }, 180)
  uhfHandle = setInterval(() => {
    bench.rfidSim.tickUhfPolling()
  }, 850)
})

onUnmounted(() => {
  bench.saveNow()
  window.removeEventListener('beforeunload', bench.saveNow)
  if (saveTimer) clearTimeout(saveTimer)
  if (tickHandle) clearInterval(tickHandle)
  if (uhfHandle) clearInterval(uhfHandle)
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div class="workspace ftable-workspace">
    <header class="workspace-header">
      <div>
        <p class="eyebrow">物联网实验平台 · 同一磁吸底座三箱互通（已装 {{ bench.installedCount() }}/8 块板卡）</p>
        <h1>F-table 磁吸实验台</h1>
        <p class="subheading">{{ subheadingText }}</p>
      </div>
      <div class="course-tab-bar" role="tablist" aria-label="实验箱课程主题切换">
        <button
          type="button"
          class="course-pill-btn"
          :class="{ active: course === 'zigbee' }"
          @click="course = 'zigbee'"
        >1号箱 · ZigBee 通信</button>
        <button
          type="button"
          class="course-pill-btn"
          :class="{ active: course === 'sensor' }"
          @click="course = 'sensor'"
        >2号箱 · 传感器与执行器</button>
        <button
          type="button"
          class="course-pill-btn"
          :class="{ active: course === 'rfid' }"
          @click="course = 'rfid'"
        >3号箱 · RFID 自动识别</button>
      </div>
    </header>

    <div class="ftable-rfid-root">
      <div class="app-shell">
        <!-- 顶部共用课程与一键跨箱装配栏 -->
        <header class="top-nav">
          <div class="brand-block">
            <div class="brand-mark">FT</div>
            <div>
              <h2 class="brand-title">{{ brandTitle }}</h2>
              <p>三箱共基 · 选元件按 1/2/3 箱挑选 · 3号箱停车/ETC/门禁真调 2号箱舵机/步进/报警</p>
            </div>
          </div>

          <nav class="chapter-pills" aria-label="课程章节选择">
            <button
              v-for="ch in activeChapterList"
              :key="ch.id"
              type="button"
              :class="{ active: activeChapterId === ch.id }"
              @click="selectChapter(ch.id)"
            >
              {{ ch.label }}
            </button>
          </nav>

          <div class="exp-bar">
            <select v-model="activeExperimentId" class="exp-select" aria-label="选择实验项目">
              <option v-for="exp in activeExperimentList" :key="exp.id" :value="exp.id">
                {{ exp.label }}
              </option>
            </select>
            <button type="button" class="btn-setup" @click="handleQuickSetup">
              ⚡ 一键装配本实验
            </button>
            <button
              type="button"
              class="btn-factory-reset"
              title="将 1/2/3 号箱槽位、模块固件、卡片余额及串口还原到出厂默认"
              @click="handleFactoryReset"
            >
              ↺ 恢复出厂
            </button>
          </div>
        </header>

        <!-- 主双栏工作台：左侧唯一共享物理底座，右侧动态课程实验室面板 -->
        <div class="studio-grid">
          <FTableUnifiedBench
            :bench="bench"
            :active-course="course"
            :active-rfid-chapter="chassis.rfidUi.activeChapter"
            :now-tick="nowTick"
            @notify="bench.emitToast"
          />

          <FTableZigbeeStudio v-if="course === 'zigbee'" :unified="bench" />
          <FTableSensorStudio v-else-if="course === 'sensor'" :unified="bench" />
          <FTableRfidStudio v-else :unified="bench" />
        </div>

        <div v-if="toastVisible && chassis.lastToast" class="toast-banner" :class="chassis.lastToast.level">
          {{ chassis.lastToast.message }}
        </div>
      </div>
    </div>
  </div>
</template>

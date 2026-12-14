<script setup lang="ts">
import { computed, inject } from 'vue'
import type { BenchSnapshot, FTableSimulator, GateActuatorMode } from '../ftable-rfid/core/simulator'
import type { UnifiedBenchController } from './unifiedBench'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  allowMagnet?: boolean
  showAlarmStatus?: boolean
  showParkingExtras?: boolean
}>()

const bench = inject<UnifiedBenchController | null>('ftableUnifiedBench', null)

const actuatorSlot = computed(() => bench?.getInstalledSlot('stm32Actuator') ?? props.sim.findModuleSlot('stepperMotor'))
const switchSlot = computed(() => bench?.getInstalledSlot('stm32Switch') ?? null)
const ioSlot = computed(() => bench?.getInstalledSlot('stm32Io') ?? null)
const displaySlot = computed(() => bench?.getInstalledSlot('protoExt') ?? null)
const detectSlot = computed(() => bench?.getInstalledSlot('stm32Detect') ?? null)

const liveServoDeg = computed(() => bench ? bench.sensorSim.state.act.servoAngleDeg : props.state.stepperAngleDeg)
const liveStepperDeg = computed(() => bench ? bench.sensorSim.state.act.stepperAngleDeg : props.state.stepperAngleDeg)
const liveUltrasonicCm = computed(() => bench?.sensorSim.state.env.ultrasonicCm ?? 95)

function setMode(m: GateActuatorMode) {
  props.state.gateActuatorMode = m
}

function jumpToActuatorSource() {
  bench?.openCourseFlasherFor('stm32Actuator', 'compiler')
}
</script>

<template>
  <div class="cross-box-status-bar">
    <div class="cross-box-badges">
      <span class="cross-pill" :class="actuatorSlot ? 'ok' : 'miss'">
        {{ actuatorSlot ? `✅ 2号箱执行器 (${actuatorSlot} · 02:0B)` : '⚠ 未装 2号箱执行器 (02:0B)' }}
      </span>
      <span v-if="actuatorSlot" class="cross-pill ok">
        步进 {{ liveStepperDeg }}° · 舵机 {{ liveServoDeg }}° ({{ (0.5 + (liveServoDeg / 180) * 2).toFixed(2) }}ms)
      </span>

      <span v-if="showAlarmStatus" class="cross-pill" :class="ioSlot ? 'ok' : 'miss'">
        {{ ioSlot ? `🔔 2号箱 I/O报警 (${ioSlot} · 02:05 0x5B)` : '💡 可加装 2号箱 I/O报警(02:05) 替代蜂鸣' }}
      </span>

      <span v-if="allowMagnet" class="cross-pill" :class="switchSlot ? 'ok' : 'miss'">
        {{ switchSlot ? `🧲 2号箱开关电锁 (${switchSlot} · 02:04)` : '电磁铁电插锁需装 2号箱开关板(02:04)' }}
      </span>

      <template v-if="showParkingExtras">
        <span v-if="displaySlot" class="cross-pill ok">
          🖥 显示同步 ({{ displaySlot }} · {{ bench?.sensorSim.state.act.oledText }})
        </span>
        <span v-if="detectSlot" class="cross-pill ok">
          📡 超声波 {{ liveUltrasonicCm }}cm ({{ liveUltrasonicCm < 50 ? '🚗 车辆到位' : '车道空闲' }})
        </span>
      </template>

      <button v-if="bench && actuatorSlot" type="button" class="mini-tool-btn" @click="jumpToActuatorSource">
        看 2号箱执行器/舵机源码 →
      </button>
    </div>

    <div class="actuator-mode-pills">
      <small style="color: #475569; font-weight: 700;">执行驱动方式：</small>
      <button type="button" :class="{ active: state.gateActuatorMode === 'both' }" @click="setMode('both')">
        步进+舵机双联动
      </button>
      <button type="button" :class="{ active: state.gateActuatorMode === 'servo' }" @click="setMode('servo')">
        PWM 舵机 (06:51)
      </button>
      <button type="button" :class="{ active: state.gateActuatorMode === 'stepper' }" @click="setMode('stepper')">
        步进电机 (06:59)
      </button>
      <button
        v-if="allowMagnet"
        type="button"
        :class="{ active: state.gateActuatorMode === 'magnet' }"
        @click="setMode('magnet')"
      >
        电插锁 (06:4D)
      </button>
    </div>
  </div>
</template>

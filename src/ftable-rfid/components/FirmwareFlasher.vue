<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { MODULES, type ChapterId, type ModuleId } from '../core/catalog'
import { bytesToHex } from '../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../core/simulator'
import type { SourceAnchor, SourceJumpRequest } from '../core/sourceCatalog'
import { SOURCE_CHALLENGES } from '../core/sourceChallenges'
import type { UnifiedBenchController } from '../../ftable-shared/unifiedBench'
import SourceExplorer from './SourceExplorer.vue'
import SourceChallenge from './SourceChallenge.vue'

export type StudioSubMode = 'quick' | 'real' | 'challenge'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  targetModule: ModuleId
  activeChapter: ChapterId
  subMode: StudioSubMode
  jumpRequest: SourceJumpRequest | null
}>()

const emit = defineEmits<{
  (e: 'select-module', id: ModuleId): void
  (e: 'update:sub-mode', mode: StudioSubMode): void
  (e: 'jump-anchor', anchor: SourceAnchor): void
  (e: 'clear-jump'): void
  (e: 'open-experiment', expId: string): void
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const bench = inject<UnifiedBenchController | null>('ftableUnifiedBench', null)
const allModules = (Object.keys(MODULES) as ModuleId[]).filter((id) => !bench || id !== 'stepperMotor')
const editorCode = ref(props.state.modules[props.targetModule].firmwareCode)
const buildLogs = ref<string[]>([])
const buildOk = ref<boolean | null>(null)
const flashProgress = ref(0)
const isFlashing = ref(false)

const solvedChallengeCount = computed(
  () => SOURCE_CHALLENGES.filter((c) => Boolean(props.state.completedChallenges[c.id])).length,
)

watch(
  () => props.targetModule,
  (id) => {
    editorCode.value = props.state.modules[id].firmwareCode
    buildLogs.value = []
    buildOk.value = null
  },
)

watch(
  () => props.state.modules[props.targetModule].firmwareCode,
  (code) => {
    if (code !== editorCode.value) {
      editorCode.value = code
      buildLogs.value = []
      buildOk.value = null
    }
  },
)

const runtime = computed(() => props.state.modules[props.targetModule])
const installedSlot = computed(() => props.sim.findModuleSlot(props.targetModule))
const isJLinkConnected = computed(
  () => installedSlot.value !== null && props.state.jlinkAttachedSlot === installedSlot.value,
)

function handleToggleJLink() {
  if (!installedSlot.value) {
    emit('notify', 'warn', `请先将【${MODULES[props.targetModule].name}】吸附到 F-Table 槽位中。`)
    return
  }
  const next = isJLinkConnected.value ? null : installedSlot.value
  const res = props.sim.attachJLink(next)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
}

function handleCompile() {
  const res = props.sim.compileModuleCode(props.targetModule, editorCode.value)
  buildLogs.value = res.logs
  buildOk.value = res.ok
  emit('notify', res.ok ? 'ok' : 'error', res.ok ? `编译通过：已生成 ${res.hexName}` : `编译失败（${res.errors.length} 个错误）`)
}

function handleFlash() {
  if (isFlashing.value) return
  // 先预检硬件连接与代码编译
  const preCheck = props.sim.compileModuleCode(props.targetModule, editorCode.value)
  buildLogs.value = preCheck.logs
  buildOk.value = preCheck.ok
  if (!preCheck.ok) {
    emit('notify', 'error', '编译未通过，无法启动 J-Link 下载')
    return
  }
  if (!installedSlot.value || !isJLinkConnected.value || !props.state.power) {
    const res = props.sim.flashModuleFirmware(props.targetModule, editorCode.value)
    emit('notify', 'error', res.message)
    return
  }

  isFlashing.value = true
  flashProgress.value = 12
  buildLogs.value = [
    ...preCheck.logs,
    `--- J-Link ARM V4.62 (SWD 4000kHz) ---`,
    `Connecting to ${MODULES[props.targetModule].mcu} via U14 20P... OK (IDCODE=0x1BA01477)`,
    `Erasing Flash sectors...`,
  ]
  setTimeout(() => {
    flashProgress.value = 58
    buildLogs.value = [...buildLogs.value, `Programming ${preCheck.hexName} (${preCheck.codeSizeBytes} bytes)...`]
  }, 220)
  setTimeout(() => {
    flashProgress.value = 92
    buildLogs.value = [...buildLogs.value, `Verifying Flash checksum... OK! Application running.`]
  }, 460)
  setTimeout(() => {
    const res = props.sim.flashModuleFirmware(props.targetModule, editorCode.value)
    flashProgress.value = 100
    isFlashing.value = false
    emit('notify', res.ok ? 'ok' : 'error', res.message)
  }, 680)
}

function handleErase() {
  const res = props.sim.eraseModuleFlash(props.targetModule)
  buildLogs.value = [res.message]
  emit('notify', res.ok ? 'warn' : 'error', res.message)
}

function restoreFactoryCode() {
  editorCode.value = MODULES[props.targetModule].defaultFirmwareCode
  props.state.modules[props.targetModule].firmwareCode = editorCode.value
  buildLogs.value = ['已还原官方出厂源码，点击【编译并 J-Link 烧录】即可写回芯片。']
  buildOk.value = null
}

function applyPreset(kind: 'baud115200' | 'addr09' | 'autoAnt' | 'pin654321' | 'angle135') {
  let code = editorCode.value
  if (kind === 'baud115200') {
    code = code.replace(/(#define\s+USART1_BAUDRATE\s+)\S+/, '$1115200')
  } else if (kind === 'addr09') {
    code = code.replace(/(#define\s+MODULE_RS485_ADDR_L\s+)\S+/, '$10x09')
  } else if (kind === 'autoAnt') {
    code = code.replace(/(#define\s+ANTENNA_AUTO_ON\s+)\S+/, '$11')
  } else if (kind === 'pin654321') {
    code = code.replace(/(#define\s+BARCODE_PAY_PIN\s+)\S+/, '$1654321')
  } else if (kind === 'angle135') {
    code = code.replace(/(#define\s+LOCK_OPEN_ANGLE_DEG\s+)\S+/, '$1135')
  }
  editorCode.value = code
}
</script>

<template>
  <div class="flasher-wrap">
    <!-- 模块切换 + 烧录硬件状态条 -->
    <div class="flasher-header">
      <label class="inline-field">
        <span>目标模块</span>
        <select :value="targetModule" @change="emit('select-module', ($event.target as HTMLSelectElement).value as ModuleId)">
          <option v-for="id in allModules" :key="id" :value="id">
            {{ MODULES[id].shortName }} ({{ MODULES[id].modelCode }})
          </option>
        </select>
      </label>

      <div class="jlink-status-group">
        <span class="status-chip" :class="installedSlot ? 'ok' : 'warn'">
          槽位: {{ installedSlot ?? '未装配' }}
        </span>
        <span class="status-chip" :class="runtime.flashed ? (runtime.isCustomFirmware ? 'custom' : 'ok') : 'err'">
          Flash: {{ runtime.firmwareVersion }}
        </span>
        <button type="button" class="btn-outline" :disabled="!installedSlot" @click="handleToggleJLink">
          {{ isJLinkConnected ? '🔌 断开 J-Link' : '🔗 连接 J-Link 20P' }}
        </button>
        <button
          v-if="bench"
          type="button"
          class="mini-tool-btn"
          title="跳转 2号箱编译烧录执行器(步进+舵机)与 I/O 报警模块"
          @click="bench.openCourseFlasherFor('stm32Actuator', 'compiler')"
        >
          ⚙ 去2号箱烧录执行器
        </button>
      </div>
    </div>

    <!-- 三合一源码学习子视图切换 -->
    <div class="studio-subtabs" role="tablist" aria-label="源码学习视图">
      <button
        type="button"
        :class="{ active: subMode === 'quick' }"
        @click="emit('update:sub-mode', 'quick')"
      >
        ⚡ 快速调参烧录
      </button>
      <button
        type="button"
        :class="{ active: subMode === 'real' }"
        @click="emit('update:sub-mode', 'real')"
      >
        📖 真实工程源码 (Keil / C#)
      </button>
      <button
        type="button"
        :class="{ active: subMode === 'challenge' }"
        @click="emit('update:sub-mode', 'challenge')"
      >
        🧩 源码填空闯关 <em class="sub-badge">{{ solvedChallengeCount }}/{{ SOURCE_CHALLENGES.length }}</em>
      </button>
    </div>

    <!-- 视图 ①：快速调参烧录 -->
    <template v-if="subMode === 'quick'">
      <!-- 快捷教学改码预设 -->
      <div class="preset-bar">
        <span class="preset-label">改码体验：</span>
        <button v-if="targetModule !== 'rf24gTag'" type="button" class="preset-chip" @click="applyPreset('baud115200')">改波特率 → 115200</button>
        <button v-if="targetModule !== 'rf24gTag'" type="button" class="preset-chip" @click="applyPreset('addr09')">改 RS485 地址 → 0x09</button>
        <button v-if="targetModule === 'lf125k' || targetModule === 'hf1356m'" type="button" class="preset-chip" @click="applyPreset('autoAnt')">上电自动开天线</button>
        <button v-if="targetModule === 'barcode'" type="button" class="preset-chip" @click="applyPreset('pin654321')">改支付密码 → 654321</button>
        <button v-if="targetModule === 'stepperMotor'" type="button" class="preset-chip" @click="applyPreset('angle135')">改开锁转角 → 135°</button>
        <button type="button" class="preset-chip ghost" @click="restoreFactoryCode">恢复出厂代码</button>
      </div>

      <!-- C 语言源码编辑器 -->
      <div class="code-editor-shell">
        <div class="editor-titlebar">
          <span>Keil uVision5 — {{ MODULES[targetModule].firmwareHexName.replace('.hex', '') }} / main.c（教学调参视图）</span>
          <small>MCU: {{ MODULES[targetModule].mcu }} · 当前生效地址: {{ bytesToHex(runtime.firmwareConfig.rs485Addr) }} · {{ runtime.firmwareConfig.baudRate }} bps</small>
        </div>
        <textarea
          v-model="editorCode"
          class="code-textarea"
          spellcheck="false"
          rows="14"
        ></textarea>
      </div>

      <!-- 编译 / 烧录 / 擦除操作栏 -->
      <div class="flash-actions">
        <button type="button" class="btn-outline" :disabled="isFlashing" @click="handleCompile">
          🔨 编译 (Build F7)
        </button>
        <button type="button" class="btn-primary" :disabled="isFlashing" @click="handleFlash">
          ⚡ {{ isFlashing ? `正在烧录 ${flashProgress}%...` : '编译并 J-Link 烧录 (Download F8)' }}
        </button>
        <button type="button" class="btn-danger-outline" :disabled="isFlashing" @click="handleErase">
          擦除芯片 Flash
        </button>
      </div>

      <!-- 烧录进度条 -->
      <div v-if="isFlashing || flashProgress === 100" class="progress-track">
        <div class="progress-fill" :style="{ width: flashProgress + '%' }"></div>
      </div>

      <!-- Keil Build Output 控制台 -->
      <div class="build-console" :class="{ ok: buildOk === true, err: buildOk === false }">
        <div class="console-head">Build Output / J-Link Commander</div>
        <pre v-if="buildLogs.length">{{ buildLogs.join('\n') }}</pre>
        <pre v-else class="console-placeholder">修改上方 #define 宏参数后，连接 J-Link 20P 排线并点击【编译并 J-Link 烧录】，即可体验固件改写对真实串口波特率、RS485 寻址及硬件行为的即时影响；如需读懂实板完整 C / C# 源码，请切换上方【📖 真实工程源码】。</pre>
      </div>
    </template>

    <!-- 视图 ②：真实工程源码精读 -->
    <SourceExplorer
      v-else-if="subMode === 'real'"
      :module-id="targetModule"
      :jump-request="jumpRequest"
      @jump-anchor="(a) => emit('jump-anchor', a)"
      @clear-jump="emit('clear-jump')"
      @notify="(lvl, msg) => emit('notify', lvl, msg)"
    />

    <!-- 视图 ③：源码填空 / 排错闯关 -->
    <SourceChallenge
      v-else
      :state="state"
      :active-chapter="activeChapter"
      @open-real-source="(a) => emit('jump-anchor', a)"
      @open-experiment="(expId) => emit('open-experiment', expId)"
      @notify="(lvl, msg) => emit('notify', lvl, msg)"
    />
  </div>
</template>

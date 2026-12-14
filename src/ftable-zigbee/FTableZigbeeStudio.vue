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
  ZB_CHAPTERS,
  ZB_EXPERIMENTS,
  ZB_MODULES,
  type ZbChapterId,
  type ZbNodeId,
} from './core/catalog'
import { clearZbSnapshot, loadZbSnapshot, saveZbSnapshot } from './core/persistence'
import { bytesToHex, dissectZigbeeHex } from './core/protocol'
import { createZbSimulator } from './core/simulator'
import { ZB_SOURCE_MAPPINGS } from './core/sourceCatalog'
import { ZB_SOURCE_CHALLENGES } from './core/sourceChallenges'

const sim = createZbSimulator(loadZbSnapshot() ?? undefined)
const state = sim.state

const activeChapter = ref<ZbChapterId>(
  ZB_EXPERIMENTS.find((e) => e.id === state.activeExperimentId)?.chapter ?? 'basic',
)
const activeTab = ref<'host' | 'protocol' | 'flasher' | 'guide'>('host')
const flasherSubMode = ref<'compiler' | 'real' | 'challenge'>('compiler')
const selectedModule = ref<ZbNodeId | null>(null)
const flashTargetId = ref<ZbNodeId>('zbCoord')
const hoveredPinout = ref<SlotId | null>(null)
const drawerTab = ref<'modules' | 'env'>('modules')
const selectedPacketHex = ref('')
const customHexInput = ref('CC BB BB DD')
const transparentText = ref('SeaIOT_ZigBee_OK')
const codeDrafts = reactive<Record<ZbNodeId, string>>({
  zbCoord: state.nodes.zbCoord.sourceCode,
  zbSensor1: state.nodes.zbSensor1.sourceCode,
  zbSensor2: state.nodes.zbSensor2.sourceCode,
  zbRouter2: state.nodes.zbRouter2.sourceCode,
  zbEnd2: state.nodes.zbEnd2.sourceCode,
  zbEnd3: state.nodes.zbEnd3.sourceCode,
})
const compileLogs = ref<string[]>(['等待通过 CC Debugger 10P 下载固件...'])
const compiling = ref(false)
const sourceJumpReq = ref<SourceJumpRequest | null>(null)
const toast = ref<{ level: 'ok' | 'warn' | 'error' | 'info'; message: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

const smallSlots = computed(() => SLOTS.filter((s) => s.size === 'small'))
const largeSlots = computed(() => SLOTS.filter((s) => s.size === 'large'))
const nodeIds = computed(() => Object.keys(ZB_MODULES) as ZbNodeId[])
const chapterExperiments = computed(() =>
  ZB_EXPERIMENTS.filter((e) => e.chapter === activeChapter.value),
)
const activeExp = computed(
  () => ZB_EXPERIMENTS.find((e) => e.id === state.activeExperimentId) ?? ZB_EXPERIMENTS[0],
)
const dissectedPacket = computed(() => {
  const hex = selectedPacketHex.value || state.packetLogs[0]?.hex?.split('\n')[0] || ''
  return hex ? dissectZigbeeHex(hex) : null
})
const sourceBundleKey = computed(() =>
  activeExp.value.chapter === 'transparent' ? 'zigbeeTransparent' : 'zigbeeBasic',
)

// 计算拓扑 SVG 节点二维坐标（星状 vs 树状分层）
const topologyNodes = computed(() => {
  const installed = nodeIds.value.filter((id) => Boolean(sim.getInstalledSlot(id)))
  const coordNode = installed.includes('zbCoord')
    ? [{ id: 'zbCoord' as ZbNodeId, x: 210, y: 42 }]
    : []
  const routers = installed.filter(
    (id) => id !== 'zbCoord' && state.nodes[id].firmwareConfig.role === 'ROUTER',
  )
  const ends = installed.filter(
    (id) => id !== 'zbCoord' && state.nodes[id].firmwareConfig.role !== 'ROUTER',
  )

  const layout: { id: ZbNodeId; x: number; y: number }[] = [...coordNode]
  if (state.topologyMode === 'star') {
    const ring = [...routers, ...ends]
    const cx = 210
    const cy = 115
    if (coordNode.length) {
      layout[0].x = cx
      layout[0].y = cy
    }
    ring.forEach((id, idx) => {
      const ang = (Math.PI * 2 * idx) / Math.max(1, ring.length) - Math.PI / 2
      layout.push({
        id,
        x: Math.round(cx + Math.cos(ang) * 145),
        y: Math.round(cy + Math.sin(ang) * 84),
      })
    })
  } else {
    routers.forEach((id, idx) => {
      const span = 300 / Math.max(1, routers.length + 1)
      layout.push({ id, x: Math.round(60 + span * (idx + 1)), y: 118 })
    })
    ends.forEach((id, idx) => {
      const span = 340 / Math.max(1, ends.length + 1)
      layout.push({ id, x: Math.round(40 + span * (idx + 1)), y: 192 })
    })
  }
  return layout
})

const topologyEdges = computed(() => {
  const posMap = new Map(topologyNodes.value.map((n) => [n.id, n]))
  const edges: { id: string; x1: number; y1: number; x2: number; y2: number; direct: boolean }[] = []
  for (const item of topologyNodes.value) {
    const n = state.nodes[item.id]
    if (!n.joined || !n.parentId) continue
    const pPos = posMap.get(n.parentId)
    if (pPos) {
      edges.push({
        id: `${n.parentId}-${item.id}`,
        x1: pPos.x,
        y1: pPos.y,
        x2: item.x,
        y2: item.y,
        direct: n.hopCount === 1,
      })
    }
  }
  return edges
})

function notify(level: 'ok' | 'warn' | 'error' | 'info', message: string) {
  toast.value = { level, message }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 4200)
}

function handleAction(res: { ok: boolean; message: string; hex?: string }) {
  notify(res.ok ? 'ok' : 'warn', res.message)
  if (res.hex) selectedPacketHex.value = res.hex.split('\n')[0]
}

function switchChapter(ch: ZbChapterId) {
  activeChapter.value = ch
  const first = ZB_EXPERIMENTS.find((e) => e.chapter === ch)
  if (first) selectExperiment(first.id)
}

function selectExperiment(expId: string) {
  state.activeExperimentId = expId
  const exp = ZB_EXPERIMENTS.find((e) => e.id === expId)
  if (exp) activeChapter.value = exp.chapter
}

function quickSetup() {
  sim.setupExperimentQuick(activeExp.value.id)
  notify('ok', `已一键装配并组网【${activeExp.value.code} ${activeExp.value.title}】`)
}

function handleSlotClick(slotId: SlotId) {
  if (selectedModule.value) {
    const res = sim.installModule(selectedModule.value, slotId)
    notify(res.ok ? 'ok' : 'warn', res.message)
    if (res.ok) selectedModule.value = null
    return
  }
  const inst = state.slots[slotId]
  if (inst) {
    flashTargetId.value = inst
  }
}

function handleDrop(ev: DragEvent, slotId: SlotId) {
  const id = ev.dataTransfer?.getData('text/plain') as ZbNodeId | undefined
  if (!id || !(id in ZB_MODULES)) return
  const res = sim.installModule(id, slotId)
  notify(res.ok ? 'ok' : 'warn', res.message)
}

function toggleDebugger(slotId: SlotId) {
  sim.attachDebugger(state.debuggerAttachedSlot === slotId ? null : slotId)
}

function compileAndFlash() {
  compiling.value = true
  setTimeout(() => {
    const res = sim.compileAndFlashNode(flashTargetId.value, codeDrafts[flashTargetId.value])
    compileLogs.value = res.logs
    compiling.value = false
    notify(res.ok ? 'ok' : 'error', res.message)
  }, 180)
}

function openRealSource(req?: SourceJumpRequest) {
  if (req) sourceJumpReq.value = { ...req }
  activeTab.value = 'flasher'
  flasherSubMode.value = 'real'
  if (state.activeExperimentId === 'zb-exp1') sim.markStep('zb1-inspect')
}

function handleFactoryReset() {
  clearZbSnapshot()
  sim.resetToFactory()
  for (const id of nodeIds.value) codeDrafts[id] = ZB_MODULES[id].defaultFirmwareCode
  notify('ok', '1号实验箱已恢复出厂初始状态。')
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
watch(
  state,
  () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => saveZbSnapshot(state), 350)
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
    <!-- 顶部课程与实验导航栏（严格复刻3号箱工业级深海蓝导航与胶囊风格） -->
    <div class="studio-topbar">
      <div class="topbar-brand">
        <span class="brand-badge">SeaIOT-FTable-02 · 1号箱</span>
        <div class="brand-text">
          <strong>物联网通信技术（ZigBee / Z-Stack）仿真实验室</strong>
          <small>IAR EW8051 · CC Debugger 10P · 星状/树状自愈拓扑 · 透明传输 V2.45155</small>
        </div>
      </div>

      <nav class="chapter-pills" aria-label="课程章节选择">
        <button
          v-for="ch in ZB_CHAPTERS"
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
          一键配齐当前实验并组网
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
      <!-- 左侧：F-Table 实训台硬件底板与 ZigBee 节点抽屉 -->
      <section class="bench-column">
        <div class="ftable-chassis">
          <div class="chassis-top-bar">
            <div class="chassis-brand">
              <div class="chassis-brand-title">无锡泛太 · SeaIOT-FTable-02（1号箱）</div>
              <div class="chassis-brand-sub">2.4GHz IEEE 802.15.4 磁吸底座 · 自动串口/无线汇聚</div>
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
                title="点击旋转切换 RS232 / RS485 通信模式"
                @click="sim.setCommMode(state.commMode === 'rs232' ? 'rs485' : 'rs232')"
              >
                <span class="knob-dial" :class="{ manual: state.commMode === 'rs232' }">
                  <span class="knob-pointer"></span>
                </span>
                <span class="knob-text">
                  <strong>{{ state.commMode === 'rs485' ? 'AUTO (485)' : 'MANUAL (232)' }}</strong>
                  <small>PAN 0x{{ (state.nodes.zbCoord.firmwareConfig.panId === 0xffff ? 0x0015 : state.nodes.zbCoord.firmwareConfig.panId).toString(16).toUpperCase().padStart(4, '0') }}</small>
                </span>
              </button>

              <button
                type="button"
                class="power-btn"
                :class="{ on: state.power }"
                @click="sim.setPower(!state.power)"
              >
                <span class="power-ring">⏻</span>
                <span>{{ state.power ? '已通电' : '未上电' }}</span>
              </button>
            </div>
          </div>

          <div class="slots-stage">
            <div class="slot-zone small-zone">
              <div class="zone-caption">
                <span>ZigBee 节点槽位 (SL01T – SL06T)</span>
                <small>{{ selectedModule ? `点按空槽安装【${ZB_MODULES[selectedModule].shortName}】` : '拖拽或点选模块吸附 (先断电)' }}</small>
              </div>
              <div class="small-grid">
                <div
                  v-for="slot in smallSlots"
                  :key="slot.id"
                  class="mag-slot small-slot"
                  :class="{
                    occupied: Boolean(state.slots[slot.id]),
                    lit: Boolean(state.slots[slot.id] && state.nodes[state.slots[slot.id]!].joined),
                    targeted: Boolean(selectedModule && !state.power && !state.slots[slot.id]),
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
                        <span class="fw-pill" :class="{ blank: !state.nodes[state.slots[slot.id]!].flashed, custom: state.nodes[state.slots[slot.id]!].isCustomFirmware }">
                          {{ state.nodes[state.slots[slot.id]!].firmwareConfig.role.slice(0, 5) }} · CH{{ state.nodes[state.slots[slot.id]!].firmwareConfig.channel }}
                        </span>
                        <span class="addr-pill">
                          {{
                            state.nodes[state.slots[slot.id]!].joined
                              ? `0x${(state.nodes[state.slots[slot.id]!]?.shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')}`
                              : '离线'
                          }}
                        </span>
                      </div>

                      <div class="board-stage-center">
                        <div class="board-canvas">
                          <img
                            :src="ZB_MODULES[state.slots[slot.id]!].image"
                            :alt="ZB_MODULES[state.slots[slot.id]!].shortName"
                            class="board-photo"
                          />
                          <span class="pcb-led pwr-led" :class="{ on: state.nodes[state.slots[slot.id]!].online }" style="left: 16%; top: 18%;"></span>
                          <span class="pcb-led act-led" :class="{ on: state.nodes[state.slots[slot.id]!].joined || state.nodes[state.slots[slot.id]!].ledFlashUntil > Date.now() }" style="left: 24%; top: 18%;"></span>
                          <span v-if="state.nodes[state.slots[slot.id]!].alarmOn" class="beep-wave" style="left: 84%; top: 20%;"></span>
                          <div v-if="state.debuggerAttachedSlot === slot.id" class="jlink-ribbon-tag">
                            <span>CC Debugger</span>
                          </div>
                        </div>
                      </div>

                      <div class="board-overlay-actions" @click.stop>
                        <button
                          type="button"
                          class="mini-btn"
                          :class="{ active: state.debuggerAttachedSlot === slot.id }"
                          @click="toggleDebugger(slot.id)"
                        >{{ state.debuggerAttachedSlot === slot.id ? '断仿真器' : 'CC Debug' }}</button>
                        <button
                          type="button"
                          class="mini-btn"
                          @click="flashTargetId = state.slots[slot.id]!; activeTab = 'flasher'; flasherSubMode = 'compiler'"
                        >烧录</button>
                        <button
                          type="button"
                          class="mini-btn danger"
                          :disabled="state.power"
                          @click="handleAction(sim.detachModule(slot.id))"
                        >拆</button>
                      </div>
                    </div>
                  </template>
                  <div v-else class="empty-slot-hint">
                    <strong v-if="selectedModule">点击安装【{{ ZB_MODULES[selectedModule].shortName }}】</strong>
                    <span v-else>空槽 · 拖入 ZigBee 节点</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="slot-zone large-zone">
              <div class="zone-caption">
                <span>大槽区 (SL07T – SL08T)</span>
                <small>ZigBee 预留</small>
              </div>
              <div class="large-stack">
                <div v-for="slot in largeSlots" :key="slot.id" class="mag-slot large-slot reserved-slot">
                  <div class="slot-silk-bar">
                    <span class="slot-id">{{ slot.id }}</span>
                    <span class="slot-tag">20P 预留</span>
                  </div>
                  <i class="mag-post tl"></i><i class="mag-post tr"></i>
                  <i class="mag-post bl"></i><i class="mag-post br"></i>
                  <div class="empty-slot-hint large-empty reserved-hint">
                    <span>大尺寸拓展槽位</span>
                    <small>ZigBee 无线节点均使用<br />10P 小槽 SL01T–SL06T</small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="chassis-footer">
            <span>
              <i class="dot" :class="state.serialOpen ? 'green' : 'off'"></i>
              协调器串口：{{ state.serialOpen ? `${state.comPort} · ${state.hostBaud} bps` : '未开启' }}
            </span>
            <span>
              <i class="dot" :class="state.debuggerAttachedSlot ? 'amber' : 'off'"></i>
              SmartRF CC Debugger：{{ state.debuggerAttachedSlot ? `已接 ${state.debuggerAttachedSlot}` : '未接' }}
            </span>
          </div>
        </div>

        <!-- 下方硬件库与环境激励抽屉 -->
        <div class="tray-card">
          <div class="tray-tabs">
            <button type="button" :class="{ active: drawerTab === 'modules' }" @click="drawerTab = 'modules'">
              ZigBee 实验箱硬件节点（6 块）
            </button>
            <button type="button" :class="{ active: drawerTab === 'env' }" @click="drawerTab = 'env'">
              现场传感激励调节（温湿度 / 光照 / 雨露）
            </button>
          </div>

          <div v-if="drawerTab === 'modules'" class="module-drawer">
            <div class="module-cards">
              <button
                v-for="id in nodeIds"
                :key="id"
                type="button"
                class="module-item"
                :class="{ selected: selectedModule === id, installed: Boolean(sim.getInstalledSlot(id)) }"
                :draggable="!state.power"
                @dragstart="($event) => { if (!state.power) $event.dataTransfer?.setData('text/plain', id) }"
                @click="selectedModule = selectedModule === id ? null : id"
              >
                <img :src="ZB_MODULES[id].image" :alt="ZB_MODULES[id].shortName" class="module-thumb" />
                <div class="module-meta">
                  <strong>{{ ZB_MODULES[id].shortName }}</strong>
                  <small>{{ ZB_MODULES[id].sensorsSummary }} · {{ sim.getInstalledSlot(id) ?? '未装配' }}</small>
                </div>
              </button>
            </div>
          </div>

          <div v-else class="env-slider-grid" style="padding-top: 6px;">
            <div class="env-slider-card">
              <div class="row-top"><span>环境温度 (SHT10)</span><b>{{ state.envTempC.toFixed(1) }} °C</b></div>
              <input v-model.number="state.envTempC" type="range" min="10" max="50" step="0.2" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>空气湿度 (SHT10)</span><b>{{ state.envHumiPct.toFixed(1) }} %RH</b></div>
              <input v-model.number="state.envHumiPct" type="range" min="20" max="95" step="0.5" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>环境光照 (TSL2581)</span><b>{{ state.envLux }} lux</b></div>
              <input v-model.number="state.envLux" type="range" min="10" max="2000" step="10" />
            </div>
            <div class="env-slider-card">
              <div class="row-top"><span>雨露水汽 ('A')</span><b>{{ state.envRain ? '检测到雨滴' : '干燥' }}</b></div>
              <button type="button" class="btn-outline" @click="state.envRain = !state.envRain">
                切换为 {{ state.envRain ? '干燥状态' : '模拟下雨' }}
              </button>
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
              <option value="COM4">COM4 (CC2530 UART0)</option>
              <option value="COM3">COM3 (USB-TTL)</option>
            </select>
            <select v-model.number="state.hostBaud" :disabled="state.serialOpen">
              <option :value="38400">38400 bps</option>
              <option :value="57600">57600 bps (实板默认)</option>
              <option :value="115200">115200 bps</option>
            </select>
            <button type="button" class="serial-toggle" :class="{ open: state.serialOpen }" @click="sim.openSerial(!state.serialOpen)">
              {{ state.serialOpen ? '已打开 · 断开' : '打开串口' }}
            </button>
          </div>
          <span class="serial-mode-tag">CH{{ state.nodes.zbCoord.firmwareConfig.channel }} · {{ state.commMode.toUpperCase() }}</span>
        </div>

        <div class="right-tabs">
          <button type="button" :class="{ active: activeTab === 'host' }" @click="activeTab = 'host'">组网拓扑与控制台</button>
          <button type="button" :class="{ active: activeTab === 'protocol' }" @click="activeTab = 'protocol'">
            协议与报文 <i class="tab-badge">{{ state.packetLogs.length }}</i>
          </button>
          <button type="button" :class="{ active: activeTab === 'flasher' }" @click="activeTab = 'flasher'">源码烧录与闯关</button>
          <button type="button" :class="{ active: activeTab === 'guide' }" @click="activeTab = 'guide'">
            实验手册 <i class="tab-badge">{{ activeExp.steps.filter((s) => state.completedSteps[s.id]).length }}/{{ activeExp.steps.length }}</i>
          </button>
        </div>

        <div class="right-body">
          <!-- Tab 1: ZigBee 拓扑图 + 控制中心 -->
          <div v-if="activeTab === 'host'" class="host-body">
            <!-- 动态拓扑 SVG -->
            <div class="zb-topo-svg-box">
              <div class="row-between" style="margin-bottom: 6px;">
                <span style="color: #93c5fd; font-size: 12px; font-weight: 700;">
                  ZigBee 实时组网拓扑图（{{ state.topologyMode === 'tree' ? '树状多跳路由' : '星状集中接入' }}）
                </span>
                <div class="flash-btn-row" style="gap: 4px;">
                  <button
                    type="button"
                    class="mini-tool-btn"
                    :class="{ active: state.topologyMode === 'star' }"
                    @click="sim.setTopologyMode('star')"
                  >星状图</button>
                  <button
                    type="button"
                    class="mini-tool-btn"
                    :class="{ active: state.topologyMode === 'tree' }"
                    @click="sim.setTopologyMode('tree')"
                  >树状多跳</button>
                  <button type="button" class="mini-tool-btn" @click="handleAction(sim.triggerNetworkSelfHeal())">
                    触发网络自愈
                  </button>
                </div>
              </div>

              <svg viewBox="0 0 420 225" class="zb-topo-svg">
                <line
                  v-for="e in topologyEdges"
                  :key="e.id"
                  :x1="e.x1"
                  :y1="e.y1"
                  :x2="e.x2"
                  :y2="e.y2"
                  :stroke="e.direct ? '#38bdf8' : '#34d399'"
                  stroke-width="2"
                  :stroke-dasharray="e.direct ? undefined : '5 3'"
                />
                <g v-for="pos in topologyNodes" :key="pos.id" :transform="`translate(${pos.x}, ${pos.y})`" style="cursor: pointer;" @click="sim.toggleNodeFault(pos.id)">
                  <circle
                    r="21"
                    :fill="!state.nodes[pos.id].joined ? '#334155' : state.nodes[pos.id].firmwareConfig.role === 'COORDINATOR' ? '#dc2626' : state.nodes[pos.id].firmwareConfig.role === 'ROUTER' ? '#0284c7' : '#059669'"
                    :stroke="state.nodes[pos.id].alarmOn ? '#fbbf24' : '#e2e8f0'"
                    :stroke-width="state.nodes[pos.id].alarmOn ? 3 : 1.5"
                  />
                  <text y="-2" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="bold">
                    {{ state.nodes[pos.id].firmwareConfig.role === 'COORDINATOR' ? 'Coord' : state.nodes[pos.id].firmwareConfig.role === 'ROUTER' ? 'Router' : 'EndDev' }}
                  </text>
                  <text y="10" text-anchor="middle" fill="#e2e8f0" font-size="8.5">
                    {{ state.nodes[pos.id].joined ? `0x${(state.nodes[pos.id].shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')}` : '离线' }}
                  </text>
                  <rect x="-44" y="23" width="88" height="14" rx="4" fill="rgba(9, 14, 26, 0.85)" />
                  <text y="33" text-anchor="middle" fill="#cbd5e1" font-size="8.5">
                    {{ ZB_MODULES[pos.id].shortName }} {{ state.faultyNodeIds.includes(pos.id) ? '(点击恢复)' : '' }}
                  </text>
                </g>
              </svg>
            </div>

            <!-- 综合协议实验操作区 -->
            <div class="panel-card">
              <div class="panel-header">
                <h4>ZigBee 实验指令集</h4>
                <small>点击节点圆圈可模拟断线/恢复，演示自愈重路由</small>
              </div>
              <div class="flash-btn-row" style="flex-wrap: wrap;">
                <button type="button" class="btn-primary" @click="handleAction(sim.sampleNodeAddresses())">
                  查询 SAddr/PAddr & 15B 拓扑帧
                </button>
                <button type="button" class="btn-outline" @click="handleAction(sim.sendBroadcastOrMulticast('broadcast'))">
                  全网广播 0xFFFF
                </button>
                <button type="button" class="btn-outline" @click="handleAction(sim.sendBroadcastOrMulticast('multicast'))">
                  APS 组播 FLASH (0x0001)
                </button>
                <button type="button" class="btn-outline" @click="handleAction(sim.addBindingPair('zbSensor1', 'zbSensor2'))">
                  发起绑定配对 (R1⇄E1)
                </button>
                <button type="button" class="btn-outline" @click="handleAction(sim.sendBoundUnicast())">
                  发送绑定单播
                </button>
                <button type="button" class="btn-primary" @click="handleAction(sim.collectTempHumidity())">
                  无线采集 SHT10 温湿度
                </button>
                <button type="button" class="btn-outline" @click="handleAction(sim.controlRemoteAlarm(!state.nodes.zbSensor2.alarmOn, 'zbSensor2'))">
                  {{ state.nodes.zbSensor2.alarmOn ? '关闭 E1 无线声光报警' : '开启 E1 无线声光报警 (0x5B)' }}
                </button>
              </div>

              <div class="form-row" style="margin-top: 8px; gap: 6px; display: flex; align-items: center;">
                <input v-model="transparentText" type="text" class="hex-input" style="flex: 1;" placeholder="实验6 串口透传 ASCII 文本" />
                <button type="button" class="btn-outline" @click="handleAction(sim.sendSerialTransparent(transparentText))">
                  实验6 串口无线透传
                </button>
              </div>

              <!-- V2.45155 扩展透明传输区 -->
              <div class="flash-btn-row" style="margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
                <span style="font-size: 11.5px; font-weight: 700; color: #0369a1;">V2.45155 透明传输：</span>
                <button type="button" class="btn-outline" @click="handleAction(sim.runTransparentQueryConfig())">读信道/PAN (CC BB BB DD)</button>
                <button type="button" class="btn-outline" @click="handleAction(sim.runTransparentReportSensor('E'))">上报 'E' 温湿度 (+IEEE)</button>
                <button type="button" class="btn-outline" @click="handleAction(sim.runTransparentReportSensor('C'))">上报 'C' 光照 (+IEEE)</button>
                <button type="button" class="btn-outline" @click="handleAction(sim.runTransparentReportSensor('A'))">上报 'A' 雨露 (+IEEE)</button>
              </div>
            </div>

            <!-- 节点入网与组播成员实时表 -->
            <div class="panel-card">
              <h4>在线节点表与组播成员控制 (Group 0x0001)</h4>
              <div class="pkt-table-wrap">
                <table class="pkt-table">
                  <thead>
                    <tr><th>节点</th><th>角色</th><th>短地址</th><th>状态说明</th><th>组0x0001</th><th>断网模拟</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="id in nodeIds.filter((k) => Boolean(sim.getInstalledSlot(k)))" :key="id">
                      <td><strong>{{ ZB_MODULES[id].shortName }}</strong></td>
                      <td>{{ state.nodes[id].firmwareConfig.role }}</td>
                      <td class="mono">{{ state.nodes[id].joined ? `0x${(state.nodes[id].shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')}` : '--' }}</td>
                      <td>{{ state.nodes[id].joinStatusNote }}</td>
                      <td>
                        <input v-if="id !== 'zbCoord'" type="checkbox" :checked="state.nodes[id].inFlashGroup" @change="sim.toggleGroupMembership(id)" />
                        <span v-else>—</span>
                      </td>
                      <td>
                        <button type="button" class="mini-tool-btn" @click="sim.toggleNodeFault(id)">
                          {{ state.faultyNodeIds.includes(id) ? '恢复' : '断网' }}
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- 协调器串口回显区 -->
            <div class="uart-terminal-box">
              <div v-if="!state.serialUartLines.length" style="color: #64748b;">[Coordinator UART0 · 57600-8-n-1 等待串口日志...]</div>
              <div v-for="(line, i) in state.serialUartLines" :key="i">{{ line }}</div>
            </div>
          </div>

          <!-- Tab 2: 协议与报文解剖台 -->
          <div v-else-if="activeTab === 'protocol'" class="protocol-studio">
            <div class="panel-card">
              <h4>自定义发送 ZigBee 协议帧（支持 15B Z-Sensor / 泛太 CRC8 / V2.4 CC·FD）</h4>
              <div class="hex-builder-row">
                <input v-model="customHexInput" type="text" class="hex-input" />
                <button type="button" class="btn-primary" @click="handleAction(sim.sendRawHexFrame(customHexInput))">发送并解剖</button>
              </div>
            </div>

            <div class="panel-card" v-if="dissectedPacket">
              <div class="panel-header">
                <h4>字节解剖：{{ dissectedPacket.ok ? dissectedPacket.protocolName : '解析失败' }}</h4>
                <button type="button" class="link-btn" @click="openRealSource(ZB_SOURCE_MAPPINGS[activeExp.id]?.anchor)">查看对应真板源码</button>
              </div>
              <div v-if="dissectedPacket.ok" class="dissect-grid">
                <div v-for="(seg, idx) in dissectedPacket.segments" :key="idx" class="seg-chip" :class="seg.tone">
                  <div class="seg-lbl">{{ seg.label }}</div>
                  <div class="seg-hex">{{ seg.bytesHex }}</div>
                  <div class="seg-desc">{{ seg.meaning }}</div>
                </div>
              </div>
              <div v-else class="notice-banner error">{{ dissectedPacket.error }}</div>
            </div>

            <div class="panel-card">
              <div class="panel-header">
                <h4>实时收发报文日志</h4>
                <button type="button" class="mini-tool-btn" @click="state.packetLogs.length = 0">清空</button>
              </div>
              <div class="pkt-table-wrap">
                <table class="pkt-table">
                  <thead>
                    <tr><th>时间</th><th>方向</th><th>通道</th><th>摘要</th><th>HEX</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="pkt in state.packetLogs" :key="pkt.id" style="cursor: pointer;" @click="selectedPacketHex = pkt.hex.split('\n')[0]; customHexInput = pkt.hex.split('\n')[0]">
                      <td>{{ pkt.timestamp }}</td>
                      <td><span class="dir-tag" :class="pkt.direction.toLowerCase()">{{ pkt.direction }}</span></td>
                      <td>{{ pkt.channelLabel }}</td>
                      <td>{{ pkt.summary }}</td>
                      <td class="mono hex-cell">{{ pkt.hex.split('\n')[0] }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- Tab 3: 烧录 / 真实源码 / 闯关 -->
          <div v-else-if="activeTab === 'flasher'" class="flasher-studio">
            <div class="flash-subtabs">
              <button type="button" :class="{ active: flasherSubMode === 'compiler' }" @click="flasherSubMode = 'compiler'">
                IAR 8051 编译烧录 (CC Debugger)
              </button>
              <button type="button" :class="{ active: flasherSubMode === 'real' }" @click="flasherSubMode = 'real'">
                实板 Z-Stack 源码研习
              </button>
              <button type="button" :class="{ active: flasherSubMode === 'challenge' }" @click="flasherSubMode = 'challenge'">
                源码填空与排错闯关 (6 关)
              </button>
            </div>

            <template v-if="flasherSubMode === 'compiler'">
              <div class="panel-card">
                <div class="flasher-bar">
                  <div class="flash-target">
                    <label>目标节点</label>
                    <select v-model="flashTargetId">
                      <option v-for="id in nodeIds" :key="id" :value="id">
                        {{ ZB_MODULES[id].name }} ({{ sim.getInstalledSlot(id) ?? '未插槽' }})
                      </option>
                    </select>
                  </div>
                  <div class="flash-status">
                    <span class="debugger-pill" :class="{ ok: Boolean(sim.getInstalledSlot(flashTargetId) && state.debuggerAttachedSlot === sim.getInstalledSlot(flashTargetId)) }">
                      {{ sim.getInstalledSlot(flashTargetId) && state.debuggerAttachedSlot === sim.getInstalledSlot(flashTargetId) ? 'CC Debugger 已连线' : '未连接 CC Debugger 10P' }}
                    </span>
                  </div>
                </div>
                <textarea v-model="codeDrafts[flashTargetId]" class="code-editor" rows="12" spellcheck="false"></textarea>
                <div class="flash-btn-row">
                  <button type="button" class="btn-primary" :disabled="compiling" @click="compileAndFlash">
                    {{ compiling ? 'IAR 编译下载中...' : '编译并 CC Debugger 烧录' }}
                  </button>
                  <button type="button" class="btn-outline" @click="codeDrafts[flashTargetId] = ZB_MODULES[flashTargetId].defaultFirmwareCode">还原默认参数</button>
                  <button type="button" class="btn-outline danger-outline" @click="handleAction(sim.eraseNodeFirmware(flashTargetId))">擦除 Flash</button>
                </div>
              </div>
              <div class="panel-card build-output">
                <h4>IAR EW8051 输出日志</h4>
                <pre>{{ compileLogs.join('\n') }}</pre>
              </div>
            </template>

            <SharedSourceExplorer
              v-else-if="flasherSubMode === 'real'"
              :bundle-key="sourceBundleKey"
              :jump-request="sourceJumpReq"
              @notify="notify"
            />

            <SharedSourceChallenge
              v-else
              :challenges="ZB_SOURCE_CHALLENGES"
              :completed-map="state.completedChallenges"
              :active-chapter="activeChapter"
              @open-real-source="openRealSource"
              @notify="notify"
            />
          </div>

          <!-- Tab 4: 实验指导手册 -->
          <div v-else class="guide-studio">
            <div class="panel-card guide-card">
              <div class="guide-head">
                <span class="exp-badge">{{ activeExp.code }}</span>
                <h4>{{ activeExp.title }}</h4>
              </div>
              <p class="subtitle">{{ activeExp.subtitle }}</p>
              <div class="guide-block"><h5>实验目标</h5><p>{{ activeExp.objective }}</p></div>
              <div class="guide-block"><h5>协议栈机理</h5><p>{{ activeExp.theory }}</p></div>
              <div class="guide-block">
                <h5>关联真实工程文件</h5>
                <button type="button" class="source-chip-btn" @click="openRealSource(ZB_SOURCE_MAPPINGS[activeExp.id]?.anchor)">
                  检视 {{ activeExp.sourceFile }}
                </button>
              </div>
              <div class="guide-block">
                <h5>实训步骤验收清单</h5>
                <div class="checklist">
                  <div v-for="step in activeExp.steps" :key="step.id" class="check-item" :class="{ done: state.completedSteps[step.id] }">
                    <span class="check-mark">{{ state.completedSteps[step.id] ? '✔' : '○' }}</span>
                    <span>{{ step.text }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="panel-card event-card">
              <h4>平台操作事件日志</h4>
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

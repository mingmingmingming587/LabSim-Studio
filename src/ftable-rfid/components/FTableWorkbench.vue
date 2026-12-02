<script setup lang="ts">
import { computed, ref } from 'vue'
import { MODULES, POGO_PINOUT, SLOTS, type ChapterId, type ModuleId } from '../core/catalog'
import { bytesToHex } from '../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../core/simulator'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  activeChapter: ChapterId
  nowTick: number
}>()

const emit = defineEmits<{
  (e: 'open-flasher', moduleId: ModuleId): void
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const selectedModule = ref<ModuleId | null>(null)
const drawerTab = ref<'modules' | 'props'>('modules')
const showAllProps = ref(false)
const hoveredPinout = ref<string | null>(null)

const leftSlots = computed(() => SLOTS.filter((s) => s.col === 'left'))
const rightSlots = computed(() => SLOTS.filter((s) => s.col === 'right'))

const readerModules: ModuleId[] = ['lf125k', 'hf1356m', 'uhf900m', 'rf24gReader', 'fingerprint', 'barcode']
const accessoryModules: ModuleId[] = ['rf24gTag', 'stepperMotor']

function isInstalled(id: ModuleId): string | null {
  for (const [slotId, mod] of Object.entries(props.state.slots)) {
    if (mod === id) return slotId
  }
  return null
}

function isTxActive(id: ModuleId): boolean {
  return props.nowTick - props.state.modules[id].lastTxRxAt < 700
}

function isBeeping(id: ModuleId): boolean {
  if (id === 'rf24gTag' && props.state.rf24gTagBuzzerOn) return true
  return props.nowTick - props.state.modules[id].lastBeepAt < 900
}

function isModuleLit(id: ModuleId): boolean {
  return props.sim.isModulePowered(id) && props.state.modules[id].flashed
}

function handleDragStart(ev: DragEvent, id: ModuleId) {
  if (props.state.power) {
    ev.preventDefault()
    emit('notify', 'warn', '带电状态下禁止插拔模块，请先关闭底座电源开关。')
    return
  }
  selectedModule.value = id
  ev.dataTransfer?.setData('text/plain', id)
}

function handleDrop(ev: DragEvent, slotId: string) {
  const id = (ev.dataTransfer?.getData('text/plain') || selectedModule.value) as ModuleId | null
  if (!id || !(id in MODULES)) return
  const res = props.sim.installModule(id, slotId)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
  if (res.ok) selectedModule.value = null
}

function handleSlotClick(slotId: string) {
  if (!selectedModule.value) return
  const res = props.sim.installModule(selectedModule.value, slotId)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
  if (res.ok) selectedModule.value = null
}

function handleDetach(slotId: string) {
  const res = props.sim.detachSlot(slotId)
  emit('notify', res.ok ? 'info' : 'warn', res.message)
}

function toggleJLink(slotId: string) {
  const next = props.state.jlinkAttachedSlot === slotId ? null : slotId
  const res = props.sim.attachJLink(next)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
}

function getPlacedPropsLabel(modId: ModuleId): { id: string; text: string }[] {
  if (modId === 'lf125k' && props.state.lfPresentCardId) {
    const c = props.state.lfCards.find((x) => x.id === props.state.lfPresentCardId)
    return c ? [{ id: c.id, text: `${c.kind} · ${c.em4100Mode ? c.cardNo.slice(-6) : '读写态'}` }] : []
  }
  if (modId === 'hf1356m' && props.state.hfPresentIds.length) {
    return props.state.hfPresentIds.map((id) => {
      const m1 = props.state.hfM1Cards.find((c) => c.id === id)
      if (m1) return { id, text: `M1 ${bytesToHex(m1.uid).slice(0, 5)}..` }
      const ic = props.state.hf15693Tags.find((t) => t.id === id)
      return { id, text: ic ? `15693 #${ic.id.slice(-1)}` : id }
    })
  }
  if (modId === 'uhf900m' && props.state.uhfPresentTagIds.length) {
    return props.state.uhfPresentTagIds.map((id) => {
      const t = props.state.uhfTags.find((x) => x.id === id)
      return { id, text: t ? `GEN2 ..${bytesToHex(t.epc.slice(-2))}` : id }
    })
  }
  if (modId === 'barcode' && props.state.barcodePresentId) {
    const b = props.state.barcodeProps.find((x) => x.id === props.state.barcodePresentId)
    return b ? [{ id: b.id, text: b.code }] : []
  }
  if (modId === 'fingerprint' && props.state.fingerPresentId) {
    const f = props.state.fingerProps.find((x) => x.id === props.state.fingerPresentId)
    return f ? [{ id: f.id, text: `按压:${f.owner}` }] : []
  }
  return []
}

function removePlacedProp(modId: ModuleId, propId: string) {
  if (modId === 'lf125k') props.state.lfPresentCardId = null
  else if (modId === 'hf1356m') {
    props.state.hfPresentIds = props.state.hfPresentIds.filter((x) => x !== propId)
    // 移开后重置休眠/静默状态，符合实机“重新进场唤醒”物理规律
    const m1 = props.state.hfM1Cards.find((c) => c.id === propId)
    if (m1) {
      m1.halted = false
      m1.selected = false
      m1.authedSector = null
    }
    const ic = props.state.hf15693Tags.find((t) => t.id === propId)
    if (ic) {
      ic.quiet = false
      ic.selected = false
    }
  } else if (modId === 'uhf900m') {
    props.state.uhfPresentTagIds = props.state.uhfPresentTagIds.filter((x) => x !== propId)
  } else if (modId === 'barcode') props.state.barcodePresentId = null
  else if (modId === 'fingerprint') props.state.fingerPresentId = null
}

function toggleLfCard(id: string) {
  props.state.lfPresentCardId = props.state.lfPresentCardId === id ? null : id
  if (props.state.lfPresentCardId) props.sim.markStep('prop')
}

function toggleHfProp(id: string) {
  if (props.state.hfPresentIds.includes(id)) {
    removePlacedProp('hf1356m', id)
  } else {
    props.state.hfPresentIds = [...props.state.hfPresentIds, id]
    props.sim.markStep('prop')
  }
}

function toggleUhfTag(id: string) {
  if (props.state.uhfPresentTagIds.includes(id)) {
    props.state.uhfPresentTagIds = props.state.uhfPresentTagIds.filter((x) => x !== id)
  } else {
    props.state.uhfPresentTagIds = [...props.state.uhfPresentTagIds, id]
    props.sim.markStep('prop')
  }
}

function presentBarcode(id: string) {
  const res = props.sim.triggerBarcodeScan(id)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
}

function toggleFinger(id: string) {
  props.state.fingerPresentId = props.state.fingerPresentId === id ? null : id
  if (props.state.fingerPresentId) props.sim.markStep('prop')
}

function slotAcceptsSelected(size: 'small' | 'large'): boolean {
  if (!selectedModule.value) return false
  return MODULES[selectedModule.value].slotSize === size
}
</script>

<template>
  <section class="bench-column">
    <!-- F-Table 硬件底座本体 -->
    <div class="ftable-chassis" :class="{ powered: state.power }">
      <!-- 顶部丝印 + 电源轨 + 模式旋钮 + 蓝色电源开关 -->
      <div class="chassis-top-bar">
        <div class="chassis-brand">
          <div class="chassis-brand-title">SeaIOT-FTable-02</div>
          <div class="chassis-brand-sub">无锡泛太科技 · 磁吸物联网实验底座</div>
        </div>

        <div class="chassis-rails" title="电源扩展接口 (图3-2 标号11)">
          <span class="rail-chip" :class="{ lit: state.power }"><i></i>3.3V</span>
          <span class="rail-chip" :class="{ lit: state.power }"><i></i>5V</span>
          <span class="rail-chip" :class="{ lit: state.power }"><i></i>12V</span>
        </div>

        <div class="chassis-controls">
          <!-- 自动 RS485 / 手动 RS232 旋钮 -->
          <button
            type="button"
            class="mode-knob-btn"
            :title="'当前模式：' + (state.busMode === 'RS485' ? '自动模式 (RS485 · 0x1F)' : '手动模式 (RS232 · 0x1E)')"
            @click="sim.setBusMode(state.busMode === 'RS485' ? 'RS232' : 'RS485')"
          >
            <span class="knob-dial" :class="{ manual: state.busMode === 'RS232' }">
              <i class="knob-pointer"></i>
            </span>
            <span class="knob-text">
              <strong>{{ state.busMode }}</strong>
              <small>{{ state.busMode === 'RS485' ? '自动 AUTO' : '手动 MANUAL' }}</small>
            </span>
          </button>

          <!-- 蓝色背光主电源开关 -->
          <button
            type="button"
            class="power-btn"
            :class="{ on: state.power }"
            :aria-pressed="state.power"
            @click="sim.setPower(!state.power)"
          >
            <span class="power-ring">⏻</span>
            <span class="power-label">{{ state.power ? '已上电' : '已断电' }}</span>
          </button>
        </div>
      </div>

      <!-- 8 个磁吸槽位主面板：左 6 小槽（RFID 全系列） + 右 2 大槽（预留） -->
      <div class="slots-stage">
        <!-- 左侧 6 个小模块槽位 -->
        <div class="slot-zone small-zone">
          <div class="zone-caption">
            <span>小模块槽位区 (SL01T – SL06T)</span>
            <small>RFID 自动识别全系列 & 执行器均吸附于此</small>
          </div>
          <div class="small-grid">
            <div
              v-for="slot in leftSlots"
              :key="slot.id"
              class="mag-slot small-slot"
              :class="{
                occupied: Boolean(state.slots[slot.id]),
                'can-drop': slotAcceptsSelected('small') && !state.power,
                'wrong-drop': selectedModule && !slotAcceptsSelected('small') && !state.power,
                'jlink-linked': state.jlinkAttachedSlot === slot.id,
              }"
              @dragover.prevent
              @drop.prevent="handleDrop($event, slot.id)"
              @click="handleSlotClick(slot.id)"
            >
              <div class="slot-silk-bar">
                <span class="slot-id">{{ slot.id }}</span>
                <span
                  class="pogo-badge"
                  @mouseenter="hoveredPinout = slot.id"
                  @mouseleave="hoveredPinout = null"
                >10P顶针</span>
              </div>

              <!-- 4角磁铁 -->
              <i class="mag-post tl"></i><i class="mag-post tr"></i>
              <i class="mag-post bl"></i><i class="mag-post br"></i>

              <!-- 悬停显示 10P 磁吸接口定义 (图3-4) -->
              <div v-if="hoveredPinout === slot.id && !state.slots[slot.id]" class="pinout-popover">
                <div class="pinout-title">图3-4 磁吸顶针定义</div>
                <div v-for="(row, idx) in POGO_PINOUT" :key="idx" class="pinout-row">
                  <span>{{ row.left }}</span><b>○ ○</b><span>{{ row.right }}</span>
                </div>
              </div>

              <template v-if="state.slots[slot.id]">
                <div class="installed-board small-board">
                  <div class="board-overlay-top">
                    <span class="fw-pill" :class="{ blank: !state.modules[state.slots[slot.id]!].flashed, custom: state.modules[state.slots[slot.id]!].isCustomFirmware }">
                      {{ state.modules[state.slots[slot.id]!].firmwareVersion }}
                    </span>
                    <span class="addr-pill">
                      {{ bytesToHex(state.modules[state.slots[slot.id]!].firmwareConfig.rs485Addr.slice(2), ':') }} ·
                      {{ state.modules[state.slots[slot.id]!].firmwareConfig.baudRate }}
                    </span>
                  </div>

                  <div class="board-stage-center">
                    <div class="board-canvas" :class="{ full: !MODULES[state.slots[slot.id]!].image }">
                      <img
                        v-if="MODULES[state.slots[slot.id]!].image"
                        :src="MODULES[state.slots[slot.id]!].image!"
                        :alt="MODULES[state.slots[slot.id]!].name"
                        class="board-photo"
                      />
                      <!-- 步进电机执行器专属矢量板卡 -->
                      <div v-else class="stepper-pcb">
                        <div class="stepper-title">步进电机执行模块</div>
                        <div class="stepper-rotor-wrap">
                          <svg viewBox="0 0 60 60" class="stepper-svg">
                            <circle cx="30" cy="30" r="24" fill="#1e293b" stroke="#f59e0b" stroke-width="2" />
                            <g :transform="`rotate(${state.stepperAngleDeg} 30 30)`">
                              <line x1="30" y1="30" x2="30" y2="9" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" />
                              <circle cx="30" cy="30" r="5" fill="#f59e0b" />
                            </g>
                          </svg>
                          <span class="stepper-deg">{{ state.stepperAngleDeg }}°</span>
                        </div>
                        <div class="stepper-sub">00 00 02 0B · 0x06 0x59</div>
                      </div>

                      <!-- 动态状态灯叠加 -->
                      <span
                        class="pcb-led pwr-led"
                        :class="{ on: isModuleLit(state.slots[slot.id]!) }"
                        :style="{ left: MODULES[state.slots[slot.id]!].hotspots.powerLed.x + '%', top: MODULES[state.slots[slot.id]!].hotspots.powerLed.y + '%' }"
                      ></span>
                      <span
                        class="pcb-led act-led"
                        :class="{
                          on:
                            isTxActive(state.slots[slot.id]!) ||
                            (state.slots[slot.id] === 'rf24gTag' && state.rf24gTagLedOn),
                        }"
                        :style="{ left: MODULES[state.slots[slot.id]!].hotspots.activityLed.x + '%', top: MODULES[state.slots[slot.id]!].hotspots.activityLed.y + '%' }"
                      ></span>
                      <span
                        v-if="isBeeping(state.slots[slot.id]!)"
                        class="beep-wave"
                        :style="{ left: MODULES[state.slots[slot.id]!].hotspots.buzzer.x + '%', top: MODULES[state.slots[slot.id]!].hotspots.buzzer.y + '%' }"
                      ></span>

                      <!-- 射频场 / 扫码补光 / 指纹光学感应区动态叠加 -->
                      <div
                        v-if="MODULES[state.slots[slot.id]!].hotspots.senseZone"
                        class="sense-zone"
                        :class="{
                          'rf-active':
                            isModuleLit(state.slots[slot.id]!) &&
                            (state.modules[state.slots[slot.id]!].antennaOn ||
                              (state.slots[slot.id] === 'uhf900m' && state.uhfPollingMode !== 'off')),
                          'light-active':
                            isModuleLit('barcode') &&
                            state.slots[slot.id] === 'barcode' &&
                            (state.barcodeLightMode === 'always_on' ||
                              (state.barcodeLightMode === 'on_read' && isTxActive('barcode'))),
                          'fp-active': isModuleLit('fingerprint') && state.slots[slot.id] === 'fingerprint' && Boolean(state.fingerPresentId),
                        }"
                        :style="{
                          left: MODULES[state.slots[slot.id]!].hotspots.senseZone!.x + '%',
                          top: MODULES[state.slots[slot.id]!].hotspots.senseZone!.y + '%',
                          width: MODULES[state.slots[slot.id]!].hotspots.senseZone!.w + '%',
                          height: MODULES[state.slots[slot.id]!].hotspots.senseZone!.h + '%',
                        }"
                      >
                        <div
                          v-for="item in getPlacedPropsLabel(state.slots[slot.id]!)"
                          :key="item.id"
                          class="placed-prop-pill"
                          @click.stop="removePlacedProp(state.slots[slot.id]!, item.id)"
                          title="点击移开卡片/道具"
                        >
                          <span>{{ item.text }}</span>
                          <b>×</b>
                        </div>
                      </div>

                      <!-- J-Link 20P 排线已连接视觉指示 -->
                      <div v-if="state.jlinkAttachedSlot === slot.id" class="jlink-ribbon-tag">
                        <span>J-Link U14</span>
                      </div>
                    </div>
                  </div>

                  <div class="board-overlay-actions" @click.stop>
                    <button
                      type="button"
                      class="mini-btn"
                      :class="{ active: state.jlinkAttachedSlot === slot.id }"
                      title="连接/断开 J-Link 20P 调试排线"
                      @click="toggleJLink(slot.id)"
                    >{{ state.jlinkAttachedSlot === slot.id ? '断 J-Link' : 'J-Link' }}</button>
                    <button
                      type="button"
                      class="mini-btn"
                      title="打开源码与烧录器"
                      @click="emit('open-flasher', state.slots[slot.id]!)"
                    >源码</button>
                    <button
                      type="button"
                      class="mini-btn danger"
                      :disabled="state.power"
                      title="断电后可拆下模块"
                      @click="handleDetach(slot.id)"
                    >拆</button>
                  </div>
                </div>
              </template>
              <div v-else class="empty-slot-hint">
                <strong v-if="slotAcceptsSelected('small')">点击吸附【{{ MODULES[selectedModule!].shortName }}】</strong>
                <span v-else>空槽 · 拖入或点选模块吸附</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧 2 个大模块槽位（RFID 暂不涉及，预留扩展） -->
        <div class="slot-zone large-zone">
          <div class="zone-caption">
            <span>大槽区 (SL07T – SL08T)</span>
            <small>预留槽位</small>
          </div>
          <div class="large-stack">
            <div
              v-for="slot in rightSlots"
              :key="slot.id"
              class="mag-slot large-slot reserved-slot"
              :class="{
                'wrong-drop': selectedModule && !slotAcceptsSelected('large') && !state.power,
              }"
              @dragover.prevent
              @drop.prevent="handleDrop($event, slot.id)"
              @click="handleSlotClick(slot.id)"
            >
              <div class="slot-silk-bar">
                <span class="slot-id">{{ slot.id }}</span>
                <span class="slot-tag">LARGE · 预留</span>
              </div>

              <i class="mag-post tl"></i><i class="mag-post tr"></i>
              <i class="mag-post bl"></i><i class="mag-post br"></i>

              <div class="empty-slot-hint large-empty reserved-hint">
                <span>大尺寸扩展槽位</span>
                <small>自动识别系列暂未涉及<br />（后续开发板/网关预留）</small>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 底座底部状态条（虚拟 J-Link 状态 + 串口线状态） -->
      <div class="chassis-footer">
        <span>
          <i class="dot" :class="state.serialOpen ? 'green' : 'off'"></i>
          RS232/485 交叉线：{{ state.serialOpen ? `${state.comPort} · ${state.hostBaud} bps` : '未连接' }}
        </span>
        <span>
          <i class="dot" :class="state.jlinkAttachedSlot ? 'amber' : 'off'"></i>
          ARM J-Link 仿真器：{{ state.jlinkAttachedSlot ? `已接 ${state.jlinkAttachedSlot} (SWD/JTAG)` : '未接线' }}
        </span>
      </div>
    </div>

    <!-- 下方抽屉：硬件模块箱 + 实体交互道具托盘 -->
    <div class="tray-card">
      <div class="tray-tabs">
        <button type="button" :class="{ active: drawerTab === 'modules' }" @click="drawerTab = 'modules'">
          硬件模块箱（8 块）
        </button>
        <button type="button" :class="{ active: drawerTab === 'props' }" @click="drawerTab = 'props'">
          交互卡片 / 标签 / 条码 / 指纹道具
        </button>
        <label v-if="drawerTab === 'props'" class="tray-filter">
          <input v-model="showAllProps" type="checkbox" /> 显示全部系列道具
        </label>
      </div>

      <!-- Tab 1: 硬件模块库 -->
      <div v-if="drawerTab === 'modules'" class="module-drawer">
        <div class="module-group">
          <div class="group-title">自动识别阅读器模块（6 块 · 装入小槽 SL01T – SL06T）</div>
          <div class="module-cards">
            <button
              v-for="id in readerModules"
              :key="id"
              type="button"
              class="module-item"
              :class="{ selected: selectedModule === id, installed: Boolean(isInstalled(id)) }"
              :draggable="!state.power"
              @dragstart="handleDragStart($event, id)"
              @click="selectedModule = selectedModule === id ? null : id"
            >
              <img :src="MODULES[id].image!" :alt="MODULES[id].shortName" class="module-thumb" />
              <div class="module-meta">
                <strong>{{ MODULES[id].shortName }}</strong>
                <small>{{ bytesToHex(state.modules[id].firmwareConfig.rs485Addr.slice(2), ':') }} · {{ isInstalled(id) ?? '未装配' }}</small>
              </div>
            </button>
          </div>
        </div>

        <div class="module-group">
          <div class="group-title">配套有源标签 & 执行器（2 块 · 装入小槽 SL01T – SL06T）</div>
          <div class="module-cards small-cards">
            <div
              v-for="id in accessoryModules"
              :key="id"
              class="module-item-wrap"
            >
              <button
                type="button"
                class="module-item"
                :class="{ selected: selectedModule === id, installed: Boolean(isInstalled(id)) }"
                :draggable="!state.power"
                @dragstart="handleDragStart($event, id)"
                @click="selectedModule = selectedModule === id ? null : id"
              >
                <img v-if="MODULES[id].image" :src="MODULES[id].image!" :alt="MODULES[id].shortName" class="module-thumb" />
                <div v-else class="module-thumb motor-icon">⚙</div>
                <div class="module-meta">
                  <strong>{{ MODULES[id].shortName }}</strong>
                  <small>{{ isInstalled(id) ?? '小槽未装' }}</small>
                </div>
              </button>
              <!-- 2.4G 有源标签专属 DC/BAT 开关 -->
              <div v-if="id === 'rf24gTag'" class="bat-switch-row">
                <button
                  type="button"
                  class="tiny-toggle"
                  :class="{ active: state.rf24gTagPowerSource === 'BAT' && state.rf24gTagBatterySwitch }"
                  @click="
                    state.rf24gTagPowerSource = state.rf24gTagPowerSource === 'BAT' ? 'DC' : 'BAT';
                    state.rf24gTagBatterySwitch = state.rf24gTagPowerSource === 'BAT';
                  "
                >
                  {{ state.rf24gTagPowerSource === 'BAT' ? '🔋 BAT电池独立供电中' : '🔌 DC槽位供电（点切BAT）' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Tab 2: 实体卡片 / 标签 / 条码 / 指纹道具 -->
      <div v-else class="props-drawer">
        <!-- 125K 卡 -->
        <div v-if="showAllProps || activeChapter === 'lf125k'" class="prop-section">
          <div class="group-title">125K 低频卡片（点击放置 / 移开 125K 线圈区）</div>
          <div class="prop-grid">
            <button
              v-for="card in state.lfCards"
              :key="card.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.lfPresentCardId === card.id }"
              @click="toggleLfCard(card.id)"
            >
              <span class="prop-badge lf">{{ card.kind }}</span>
              <span class="prop-info">
                <strong>{{ card.label }}</strong>
                <small>{{ card.em4100Mode ? `卡号 ${card.cardNo}` : '标准 T5557 读写态' }} · {{ card.readOnly ? '只读' : card.encrypted ? '🔒已加密' : '🔓明文' }}</small>
              </span>
            </button>
          </div>
        </div>

        <!-- 13.56M 卡 -->
        <div v-if="showAllProps || activeChapter === 'hf1356m'" class="prop-section">
          <div class="group-title">13.56M 高频卡片（支持多张 ICODE 同时放置用于 15693 多卡清点）</div>
          <div class="prop-grid">
            <button
              v-for="card in state.hfM1Cards"
              :key="card.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.hfPresentIds.includes(card.id) }"
              @click="toggleHfProp(card.id)"
            >
              <span class="prop-badge hf">14443A</span>
              <span class="prop-info">
                <strong>{{ card.label }}</strong>
                <small>UID {{ bytesToHex(card.uid) }} · {{ card.halted ? '休眠态' : card.walletInited ? `余额 ¥${(card.walletFen / 100).toFixed(2)}` : '就绪' }}</small>
              </span>
            </button>
            <button
              v-for="tag in state.hf15693Tags"
              :key="tag.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.hfPresentIds.includes(tag.id) }"
              @click="toggleHfProp(tag.id)"
            >
              <span class="prop-badge hf2">15693</span>
              <span class="prop-info">
                <strong>{{ tag.label }}</strong>
                <small>AFI:0x{{ tag.afi.toString(16).toUpperCase().padStart(2, '0') }} · DSFID:0x{{ tag.dsfid.toString(16).toUpperCase().padStart(2, '0') }}{{ tag.quiet ? ' · 静默' : '' }}</small>
              </span>
            </button>
          </div>
        </div>

        <!-- 900M UHF 标签 -->
        <div v-if="showAllProps || activeChapter === 'uhf900m'" class="prop-section">
          <div class="group-title">900M 超高频 GEN2 电子标签（可同时放置 1~3 张进行多卡防碰撞轮询）</div>
          <div class="prop-grid">
            <button
              v-for="tag in state.uhfTags"
              :key="tag.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.uhfPresentTagIds.includes(tag.id) }"
              @click="toggleUhfTag(tag.id)"
            >
              <span class="prop-badge uhf">GEN2</span>
              <span class="prop-info">
                <strong>{{ tag.label }}</strong>
                <small>EPC ..{{ bytesToHex(tag.epc.slice(-4)) }} · {{ tag.locks.user || tag.locks.epc || tag.locks.access || tag.locks.kill || tag.locks.tid ? '🔒含锁定区' : '🔓可写' }}</small>
              </span>
            </button>
          </div>
        </div>

        <!-- 2.4G 提示 -->
        <div v-if="showAllProps || activeChapter === 'rf24g'" class="prop-section">
          <div class="group-title">2.4G 微波有源标签状态</div>
          <div class="prop-note">
            2.4G 有源标签是带主控与电池的实体模块板：请在【硬件模块箱】中将其吸附至左侧小槽 <code>SL01T–SL06T</code>，或直接开启其
            <code>BAT 纽扣电池独立供电</code>（当前无线 ID：<code>{{ bytesToHex(state.rf24gTagId) }}</code>，信道 <code>{{ state.rf24gTagChannel }}</code>，速率档 <code>{{ state.rf24gTagRate }}</code>）。
          </div>
        </div>

        <!-- 条码/二维码道具 -->
        <div v-if="showAllProps || activeChapter === 'barcode'" class="prop-section">
          <div class="group-title">一维码 / 二维码 / 付款码（点击即对准 CMOS 扫码头触发光学识别）</div>
          <div class="prop-grid">
            <button
              v-for="bp in state.barcodeProps"
              :key="bp.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.barcodePresentId === bp.id }"
              @click="presentBarcode(bp.id)"
            >
              <span class="prop-badge bc">{{ bp.kind === '1d' ? '1D 条码' : 'QR 二维码' }}</span>
              <span class="prop-info">
                <strong>{{ bp.label }}</strong>
                <small>点击立即扫码上传 (0x0C 0x8D)</small>
              </span>
            </button>
          </div>
        </div>

        <!-- 指纹按压道具 -->
        <div v-if="showAllProps || activeChapter === 'fingerprint'" class="prop-section">
          <div class="group-title">光学指纹按压模拟（点击将手指按在指纹识别窗上）</div>
          <div class="prop-grid">
            <button
              v-for="fp in state.fingerProps"
              :key="fp.id"
              type="button"
              class="prop-chip"
              :class="{ active: state.fingerPresentId === fp.id }"
              @click="toggleFinger(fp.id)"
            >
              <span class="prop-badge fp">指纹</span>
              <span class="prop-info">
                <strong>{{ fp.label }}</strong>
                <small>{{ state.fingerPresentId === fp.id ? '✅ 正按压在采集窗上' : '点击按压采集窗' }}</small>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

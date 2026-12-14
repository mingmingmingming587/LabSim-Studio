<script setup lang="ts">
import { computed, ref } from 'vue'
import { MODULES as RFID_MODULES, type ChapterId as RfidChapterId, type ModuleId as RfidModId } from '../ftable-rfid/core/catalog'
import { bytesToHex } from '../ftable-rfid/core/protocol'
import type { Course } from '../simulation'
import { POGO_PINOUT, SLOTS, type SlotId } from './platform'
import {
  ALL_UNIFIED_MODULE_IDS,
  CROSS_BOX_FOR_RFID_COMPANIONS,
  UNIFIED_MODULES,
  getModulesForFilter,
  type BoxFilterKey,
  type UnifiedModuleId,
} from './unifiedCatalog'
import type { UnifiedBenchController } from './unifiedBench'

const props = defineProps<{
  bench: UnifiedBenchController
  activeCourse: Course
  activeRfidChapter: RfidChapterId
  nowTick: number
}>()

const emit = defineEmits<{
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const chassis = props.bench.chassis
const rfidState = props.bench.rfidSim.state
const sensorState = props.bench.sensorSim.state
const zbState = props.bench.zbSim.state

const selectedModule = ref<UnifiedModuleId | null>(null)
const drawerTab = ref<'modules' | 'props' | 'env'>('modules')
const boxFilter = ref<BoxFilterKey>('all')
const showAllProps = ref(false)
const hoveredPinout = ref<SlotId | null>(null)

const smallSlots = computed(() => SLOTS.filter((s) => s.size === 'small'))
const largeSlots = computed(() => SLOTS.filter((s) => s.size === 'large'))

const filteredModuleIds = computed(() => getModulesForFilter(boxFilter.value))
const filteredLargeIds = computed(() => filteredModuleIds.value.filter((id) => UNIFIED_MODULES[id].slotSize === 'large'))
const filteredSmallIds = computed(() => filteredModuleIds.value.filter((id) => UNIFIED_MODULES[id].slotSize === 'small'))

function getPlacedLabel(uId: UnifiedModuleId): string {
  const s = props.bench.getInstalledSlot(uId)
  return s ?? '未装配'
}

function getSlotStatusPill(uId: UnifiedModuleId): { text: string; kind: 'ok' | 'warn' | 'blank' | 'custom' } {
  const spec = UNIFIED_MODULES[uId]
  if (spec.zbId && (props.activeCourse === 'zigbee' || !spec.sensorId)) {
    const n = zbState.nodes[spec.zbId]
    if (!n.flashed) return { text: '空片', kind: 'blank' }
    return {
      text: `${n.firmwareConfig.role.slice(0, 5)}·CH${n.firmwareConfig.channel}`,
      kind: n.isCustomFirmware ? 'custom' : 'ok',
    }
  }
  if (spec.sensorId) {
    const rt = sensorState.modules[spec.sensorId]
    if (!rt.flashed) return { text: '空片', kind: 'blank' }
    return { text: `${spec.boxBadge} · ${rt.firmwareVersion}`, kind: rt.isCustomFirmware ? 'custom' : 'ok' }
  }
  if (spec.rfidId) {
    const rt = rfidState.modules[spec.rfidId]
    if (!rt.flashed) return { text: '空片', kind: 'blank' }
    return { text: `${spec.boxBadge} · ${rt.firmwareVersion}`, kind: rt.isCustomFirmware ? 'custom' : 'ok' }
  }
  return { text: spec.boxBadge, kind: 'ok' }
}

function getSlotAddrPill(uId: UnifiedModuleId): string {
  const spec = UNIFIED_MODULES[uId]
  if (spec.zbId && (props.activeCourse === 'zigbee' || !spec.sensorId)) {
    const n = zbState.nodes[spec.zbId]
    return n.joined && n.shortAddr !== null
      ? `0x${n.shortAddr.toString(16).toUpperCase().padStart(4, '0')}`
      : '未入网'
  }
  if (spec.sensorId) {
    const rt = sensorState.modules[spec.sensorId]
    if (uId === 'stm32Actuator') {
      return `02:0B · 舵${sensorState.act.servoAngleDeg}°/步${sensorState.act.stepperAngleDeg}°`
    }
    if (uId === 'stm32Env') {
      return `${bytesToHex(rt.firmwareConfig.rs485Addr.slice(2), ':')} · ${chassis.power ? `${sensorState.env.tempC.toFixed(1)}°C` : '断电'}`
    }
    return `${bytesToHex(rt.firmwareConfig.rs485Addr.slice(2), ':')} · ${rt.firmwareConfig.baudRate}`
  }
  if (spec.rfidId) {
    const rt = rfidState.modules[spec.rfidId]
    return `${bytesToHex(rt.firmwareConfig.rs485Addr.slice(2), ':')} · ${rt.firmwareConfig.baudRate}`
  }
  return spec.addrHint
}

function isModulePowerLit(uId: UnifiedModuleId): boolean {
  const spec = UNIFIED_MODULES[uId]
  if (spec.id === 'rf24gTag') return props.bench.rfidSim.isModulePowered('rf24gTag')
  if (!chassis.power) return false
  if (spec.rfidId) return rfidState.modules[spec.rfidId].flashed
  if (spec.sensorId) return sensorState.modules[spec.sensorId].flashed
  if (spec.zbId) return zbState.nodes[spec.zbId].flashed && zbState.nodes[spec.zbId].online
  return true
}

function isModuleActLit(uId: UnifiedModuleId): boolean {
  const spec = UNIFIED_MODULES[uId]
  if (!chassis.power) return false
  if (spec.rfidId) {
    if (spec.rfidId === 'rf24gTag' && rfidState.rf24gTagLedOn) return true
    if (props.nowTick - rfidState.modules[spec.rfidId].lastTxRxAt < 750) return true
  }
  if (spec.sensorId && props.nowTick - sensorState.modules[spec.sensorId].lastTxAt < 900) return true
  if (spec.zbId && (zbState.nodes[spec.zbId].joined || zbState.nodes[spec.zbId].ledFlashUntil > props.nowTick)) {
    return true
  }
  return false
}

function isModuleBeeping(uId: UnifiedModuleId): boolean {
  const spec = UNIFIED_MODULES[uId]
  if (spec.id === 'rf24gTag' && rfidState.rf24gTagBuzzerOn) return true
  if (spec.rfidId && props.nowTick - rfidState.modules[spec.rfidId].lastBeepAt < 900) return true
  if (spec.id === 'stm32Io' && chassis.power && sensorState.act.alarmOn) return true
  if (spec.zbId && chassis.power && zbState.nodes[spec.zbId].alarmOn) return true
  return false
}

function getPlacedPropsLabel(rfidId: RfidModId): { id: string; text: string }[] {
  if (rfidId === 'lf125k' && rfidState.lfPresentCardId) {
    const c = rfidState.lfCards.find((x) => x.id === rfidState.lfPresentCardId)
    return c ? [{ id: c.id, text: `${c.kind} · ${c.em4100Mode ? c.cardNo.slice(-6) : '读写态'}` }] : []
  }
  if (rfidId === 'hf1356m' && rfidState.hfPresentIds.length) {
    return rfidState.hfPresentIds.map((id) => {
      const m1 = rfidState.hfM1Cards.find((c) => c.id === id)
      if (m1) return { id, text: `M1 ${bytesToHex(m1.uid).slice(0, 5)}..` }
      const ic = rfidState.hf15693Tags.find((t) => t.id === id)
      return { id, text: ic ? `15693 #${ic.id.slice(-1)}` : id }
    })
  }
  if (rfidId === 'uhf900m' && rfidState.uhfPresentTagIds.length) {
    return rfidState.uhfPresentTagIds.map((id) => {
      const t = rfidState.uhfTags.find((x) => x.id === id)
      return { id, text: t ? `GEN2 ..${bytesToHex(t.epc.slice(-2))}` : id }
    })
  }
  if (rfidId === 'barcode' && rfidState.barcodePresentId) {
    const b = rfidState.barcodeProps.find((x) => x.id === rfidState.barcodePresentId)
    return b ? [{ id: b.id, text: b.code }] : []
  }
  if (rfidId === 'fingerprint' && rfidState.fingerPresentId) {
    const f = rfidState.fingerProps.find((x) => x.id === rfidState.fingerPresentId)
    return f ? [{ id: f.id, text: `按压:${f.owner}` }] : []
  }
  return []
}

function removePlacedProp(rfidId: RfidModId, propId: string) {
  if (rfidId === 'lf125k') rfidState.lfPresentCardId = null
  else if (rfidId === 'hf1356m') {
    rfidState.hfPresentIds = rfidState.hfPresentIds.filter((x) => x !== propId)
    const m1 = rfidState.hfM1Cards.find((c) => c.id === propId)
    if (m1) {
      m1.halted = false
      m1.selected = false
      m1.authedSector = null
    }
    const ic = rfidState.hf15693Tags.find((t) => t.id === propId)
    if (ic) {
      ic.quiet = false
      ic.selected = false
    }
  } else if (rfidId === 'uhf900m') {
    rfidState.uhfPresentTagIds = rfidState.uhfPresentTagIds.filter((x) => x !== propId)
  } else if (rfidId === 'barcode') rfidState.barcodePresentId = null
  else if (rfidId === 'fingerprint') rfidState.fingerPresentId = null
}

function handleDragStart(ev: DragEvent, id: UnifiedModuleId) {
  if (chassis.power) {
    ev.preventDefault()
    emit('notify', 'warn', '带电状态下禁止插拔模块，请先关闭底座蓝色电源开关！')
    return
  }
  selectedModule.value = id
  ev.dataTransfer?.setData('text/plain', id)
}

function handleDrop(ev: DragEvent, slotId: SlotId) {
  const id = (ev.dataTransfer?.getData('text/plain') || selectedModule.value) as UnifiedModuleId | null
  if (!id || !(id in UNIFIED_MODULES)) return
  const res = props.bench.installUnifiedModule(id, slotId)
  if (res.ok) selectedModule.value = null
}

function handleSlotClick(slotId: SlotId) {
  if (!selectedModule.value) return
  const res = props.bench.installUnifiedModule(selectedModule.value, slotId)
  if (res.ok) selectedModule.value = null
}

function toggleDebugger(slotId: SlotId) {
  const next = chassis.debuggerAttachedSlot === slotId ? null : slotId
  props.bench.attachDebugger(next)
}

function toggleLfCard(id: string) {
  rfidState.lfPresentCardId = rfidState.lfPresentCardId === id ? null : id
  if (rfidState.lfPresentCardId) props.bench.rfidSim.markStep('prop')
}

function toggleHfProp(id: string) {
  if (rfidState.hfPresentIds.includes(id)) removePlacedProp('hf1356m', id)
  else {
    rfidState.hfPresentIds = [...rfidState.hfPresentIds, id]
    props.bench.rfidSim.markStep('prop')
  }
}

function toggleUhfTag(id: string) {
  if (rfidState.uhfPresentTagIds.includes(id)) {
    rfidState.uhfPresentTagIds = rfidState.uhfPresentTagIds.filter((x) => x !== id)
  } else {
    rfidState.uhfPresentTagIds = [...rfidState.uhfPresentTagIds, id]
    props.bench.rfidSim.markStep('prop')
  }
}

function presentBarcode(id: string) {
  const res = props.bench.rfidSim.triggerBarcodeScan(id)
  emit('notify', res.ok ? 'ok' : 'warn', res.message)
}

function toggleFinger(id: string) {
  rfidState.fingerPresentId = rfidState.fingerPresentId === id ? null : id
  if (rfidState.fingerPresentId) props.bench.rfidSim.markStep('prop')
}

function syncEnvTemp(val: number) {
  sensorState.env.tempC = val
  zbState.envTempC = val
}
function syncEnvHumi(val: number) {
  sensorState.env.humiPct = val
  zbState.envHumiPct = val
}
function syncEnvLux(val: number) {
  sensorState.env.lux = val
  zbState.envLux = val
}

const activeDebugSpec = computed(() => {
  if (!chassis.debuggerAttachedSlot) return null
  const uId = chassis.slots[chassis.debuggerAttachedSlot]
  return uId ? UNIFIED_MODULES[uId] : null
})
</script>

<template>
  <section class="bench-column">
    <!-- 1/2/3 号箱唯一共用 SeaIOT-FTable-02 硬件底座 -->
    <div class="ftable-chassis" :class="{ powered: chassis.power }">
      <div class="chassis-top-bar">
        <div class="chassis-brand">
          <div class="chassis-brand-title">SeaIOT-FTable-02 · 三箱共基实验底座</div>
          <div class="chassis-brand-sub">无锡泛太科技 · 1/2/3号箱自由混装同一底座 · 切实验不清空板卡</div>
        </div>

        <div class="chassis-rails" title="底座电源轨状态">
          <span class="rail-chip" :class="{ lit: chassis.power }"><i></i>3.3V</span>
          <span class="rail-chip" :class="{ lit: chassis.power }"><i></i>5V</span>
          <span class="rail-chip" :class="{ lit: chassis.power }"><i></i>12V</span>
        </div>

        <div class="chassis-controls">
          <button
            type="button"
            class="mode-knob-btn"
            title="点击切换 AUTO (RS485 0x1F) / MANUAL (RS232 0x1E)"
            @click="bench.setBusMode(chassis.busMode === 'RS485' ? 'RS232' : 'RS485')"
          >
            <span class="knob-dial" :class="{ manual: chassis.busMode === 'RS232' }">
              <span class="knob-pointer"></span>
            </span>
            <span class="knob-text">
              <strong>{{ chassis.busMode === 'RS485' ? 'AUTO (485)' : 'MANUAL (232)' }}</strong>
              <small>{{ chassis.busMode === 'RS485' ? '0x1F 跨箱多机总线' : '0x1E 点对点直连' }}</small>
            </span>
          </button>

          <button
            type="button"
            class="power-btn"
            :class="{ on: chassis.power }"
            @click="bench.setPower(!chassis.power)"
          >
            <span class="power-ring">⏻</span>
            <span>{{ chassis.power ? '已上电' : '未上电' }}</span>
          </button>
        </div>
      </div>

      <div class="slots-stage">
        <!-- 左侧 6 个 10P 小槽（全三箱小板混装） -->
        <div class="slot-zone small-zone">
          <div class="zone-caption">
            <span>小模块槽位区 (SL01T – SL06T)</span>
            <small>
              {{
                selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'small'
                  ? `点击空槽安装【${UNIFIED_MODULES[selectedModule].shortName}】`
                  : '1/2/3号箱 10P 小槽板卡可同台混装'
              }}
            </small>
          </div>

          <div class="small-grid">
            <div
              v-for="slot in smallSlots"
              :key="slot.id"
              class="mag-slot small-slot"
              :class="{
                occupied: Boolean(chassis.slots[slot.id]),
                lit: Boolean(chassis.slots[slot.id] && chassis.power),
                targeted: Boolean(selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'small' && !chassis.power && !chassis.slots[slot.id]),
                'wrong-drop': Boolean(selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'large' && !chassis.power),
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

              <div v-if="hoveredPinout === slot.id && !chassis.slots[slot.id]" class="pinout-popover">
                <div class="pinout-title">图3-4 磁吸顶针</div>
                <div v-for="(row, i) in POGO_PINOUT" :key="i" class="pinout-row">
                  <span>{{ row.left }}</span><b>○ ○</b><span>{{ row.right }}</span>
                </div>
              </div>

              <template v-if="chassis.slots[slot.id]">
                <div class="installed-board small-board">
                  <div class="board-overlay-top">
                    <span
                      class="fw-pill"
                      :class="{
                        blank: getSlotStatusPill(chassis.slots[slot.id]!).kind === 'blank',
                        custom: getSlotStatusPill(chassis.slots[slot.id]!).kind === 'custom',
                      }"
                    >
                      {{ getSlotStatusPill(chassis.slots[slot.id]!).text }}
                    </span>
                    <span
                      v-if="chassis.slots[slot.id] === 'stm32Switch' && sensorState.act.fanOn"
                      class="fw-pill"
                      style="background: #047857; color: #fff;"
                    >风扇转</span>
                    <span
                      v-else-if="chassis.slots[slot.id] === 'stm32Switch' && sensorState.act.magnetOn"
                      class="fw-pill"
                      style="background: #d97706; color: #fff;"
                    >锁吸合</span>
                    <span class="addr-pill">
                      {{ getSlotAddrPill(chassis.slots[slot.id]!) }}
                    </span>
                  </div>

                  <div class="board-stage-center">
                    <div class="board-canvas" :class="{ full: !UNIFIED_MODULES[chassis.slots[slot.id]!].image }">
                      <img
                        v-if="UNIFIED_MODULES[chassis.slots[slot.id]!].image"
                        :src="UNIFIED_MODULES[chassis.slots[slot.id]!].image!"
                        :alt="UNIFIED_MODULES[chassis.slots[slot.id]!].name"
                        class="board-photo"
                      />
                      <div v-else class="proto-ext-pcb">
                        <strong>{{ UNIFIED_MODULES[chassis.slots[slot.id]!].shortName }}</strong>
                        <span>数码管: {{ sensorState.act.nixieDigits[0] }}{{ sensorState.act.nixieDigits[1] }} | OLED: {{ sensorState.act.oledText }}</span>
                        <span>{{ sensorState.env.currentMa }}mA · {{ sensorState.env.voltageV.toFixed(1) }}V</span>
                      </div>

                      <!-- 2号箱执行器板 (02:0B) 实拍图叠加动态舵机/步进转角指示器 -->
                      <div v-if="chassis.slots[slot.id] === 'stm32Actuator'" class="actuator-mini-hud">
                        <svg viewBox="0 0 34 34" width="24" height="24">
                          <circle cx="17" cy="17" r="14" fill="#0f172a" stroke="#f59e0b" stroke-width="2" />
                          <g :transform="`rotate(${sensorState.act.servoAngleDeg - 90} 17 17)`">
                            <line x1="17" y1="17" x2="17" y2="5" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" />
                            <circle cx="17" cy="17" r="3" fill="#f59e0b" />
                          </g>
                        </svg>
                        <span>舵{{ sensorState.act.servoAngleDeg }}°</span>
                      </div>

                      <span
                        class="pcb-led pwr-led"
                        :class="{ on: isModulePowerLit(chassis.slots[slot.id]!) }"
                        style="left: 14%; top: 18%;"
                      ></span>
                      <span
                        class="pcb-led act-led"
                        :class="{ on: isModuleActLit(chassis.slots[slot.id]!) }"
                        style="left: 24%; top: 18%;"
                      ></span>
                      <span
                        v-if="isModuleBeeping(chassis.slots[slot.id]!)"
                        class="beep-wave"
                        style="left: 82%; top: 20%;"
                      ></span>

                      <!-- 3号箱阅读器感应区与放置的交互道具 -->
                      <div
                        v-if="
                          UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId &&
                          chassis.slots[slot.id] !== 'stm32Actuator' &&
                          RFID_MODULES[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].hotspots.senseZone
                        "
                        class="sense-zone"
                        :class="{
                          'rf-active':
                            isModulePowerLit(chassis.slots[slot.id]!) &&
                            (rfidState.modules[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].antennaOn ||
                              (chassis.slots[slot.id] === 'uhf900m' && rfidState.uhfPollingMode !== 'off')),
                          'light-active':
                            isModulePowerLit('barcode') &&
                            chassis.slots[slot.id] === 'barcode' &&
                            (rfidState.barcodeLightMode === 'always_on' ||
                              (rfidState.barcodeLightMode === 'on_read' && isModuleActLit('barcode'))),
                          'fp-active':
                            isModulePowerLit('fingerprint') &&
                            chassis.slots[slot.id] === 'fingerprint' &&
                            Boolean(rfidState.fingerPresentId),
                        }"
                        :style="{
                          left: RFID_MODULES[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].hotspots.senseZone!.x + '%',
                          top: RFID_MODULES[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].hotspots.senseZone!.y + '%',
                          width: RFID_MODULES[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].hotspots.senseZone!.w + '%',
                          height: RFID_MODULES[UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!].hotspots.senseZone!.h + '%',
                        }"
                      >
                        <div
                          v-for="item in getPlacedPropsLabel(UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!)"
                          :key="item.id"
                          class="placed-prop-pill"
                          title="点击移开卡片/道具"
                          @click.stop="removePlacedProp(UNIFIED_MODULES[chassis.slots[slot.id]!].rfidId!, item.id)"
                        >
                          <span>{{ item.text }}</span>
                          <b>×</b>
                        </div>
                      </div>

                      <div v-if="chassis.debuggerAttachedSlot === slot.id" class="jlink-ribbon-tag">
                        <span>{{ UNIFIED_MODULES[chassis.slots[slot.id]!].debuggerKind === 'ccdebug' ? 'CC Debugger' : 'J-Link 20P' }}</span>
                      </div>
                    </div>
                  </div>

                  <div class="board-overlay-actions" @click.stop>
                    <button
                      v-if="UNIFIED_MODULES[chassis.slots[slot.id]!].debuggerKind !== 'proto'"
                      type="button"
                      class="mini-btn"
                      :class="{ active: chassis.debuggerAttachedSlot === slot.id }"
                      @click="toggleDebugger(slot.id)"
                    >
                      {{
                        chassis.debuggerAttachedSlot === slot.id
                          ? '拔线'
                          : UNIFIED_MODULES[chassis.slots[slot.id]!].debuggerKind === 'ccdebug'
                            ? 'CC Debug'
                            : 'J-Link'
                      }}
                    </button>
                    <button
                      type="button"
                      class="mini-btn"
                      @click="bench.openCourseFlasherFor(chassis.slots[slot.id]!, 'compiler')"
                    >烧录/源码</button>
                    <button
                      type="button"
                      class="mini-btn danger"
                      :disabled="chassis.power"
                      @click="bench.detachUnifiedSlot(slot.id)"
                    >拆</button>
                  </div>
                </div>
              </template>
              <div v-else class="empty-slot-hint">
                <strong v-if="selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'small'">
                  点击装入【{{ UNIFIED_MODULES[selectedModule].shortName }}】
                </strong>
                <span v-else>空槽 · 从下方选 1/2/3号箱模块装入</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧 2 个 20P 大槽（2号箱环境传感器母板专用） -->
        <div class="slot-zone large-zone">
          <div class="zone-caption">
            <span>大槽区 (SL07T – SL08T)</span>
            <small>20P 环境类大板</small>
          </div>
          <div class="large-stack">
            <div
              v-for="slot in largeSlots"
              :key="slot.id"
              class="mag-slot large-slot"
              :class="{
                occupied: Boolean(chassis.slots[slot.id]),
                targeted: Boolean(selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'large' && !chassis.power && !chassis.slots[slot.id]),
                'wrong-drop': Boolean(selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'small' && !chassis.power),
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

              <template v-if="chassis.slots[slot.id]">
                <div class="installed-board large-board">
                  <div class="board-overlay-top">
                    <span class="fw-pill" :class="{ blank: !sensorState.modules.stm32Env.flashed }">
                      2号箱 · {{ UNIFIED_MODULES[chassis.slots[slot.id]!].shortName }}
                    </span>
                    <span class="addr-pill">{{ getSlotAddrPill(chassis.slots[slot.id]!) }}</span>
                  </div>
                  <div class="board-stage-center">
                    <div class="board-canvas">
                      <img :src="UNIFIED_MODULES[chassis.slots[slot.id]!].image!" :alt="UNIFIED_MODULES[chassis.slots[slot.id]!].shortName" class="board-photo" />
                      <span class="pcb-led pwr-led" :class="{ on: chassis.power && sensorState.modules.stm32Env.flashed }" style="left: 12%; top: 18%;"></span>
                      <div v-if="chassis.debuggerAttachedSlot === slot.id" class="jlink-ribbon-tag"><span>J-Link 20P</span></div>
                    </div>
                  </div>
                  <div class="board-overlay-actions" @click.stop>
                    <button type="button" class="mini-btn" :class="{ active: chassis.debuggerAttachedSlot === slot.id }" @click="toggleDebugger(slot.id)">
                      {{ chassis.debuggerAttachedSlot === slot.id ? '断 J-Link' : 'J-Link' }}
                    </button>
                    <button type="button" class="mini-btn" @click="bench.openCourseFlasherFor(chassis.slots[slot.id]!, 'compiler')">烧录/源码</button>
                    <button type="button" class="mini-btn danger" :disabled="chassis.power" @click="bench.detachUnifiedSlot(slot.id)">拆</button>
                  </div>
                </div>
              </template>
              <div v-else class="empty-slot-hint large-empty">
                <strong v-if="selectedModule && UNIFIED_MODULES[selectedModule].slotSize === 'large'">
                  点击装入【{{ UNIFIED_MODULES[selectedModule].shortName }}】
                </strong>
                <span v-else>20P 大模块扩展槽位<br /><small>仅限 2号箱【环境类大板】</small></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="chassis-footer">
        <span>
          <i class="dot" :class="chassis.serialOpen ? 'green' : 'off'"></i>
          共用串口线：{{ chassis.serialOpen ? `${chassis.comPort} · ${chassis.hostBaud} bps` : '未连接' }}
        </span>
        <span>
          <i class="dot" :class="chassis.debuggerAttachedSlot ? 'amber' : 'off'"></i>
          调试仿真线：{{ chassis.debuggerAttachedSlot && activeDebugSpec ? `已接 ${chassis.debuggerAttachedSlot} (${activeDebugSpec.debuggerLabel})` : '未接线' }}
        </span>
      </div>
    </div>

    <!-- 下方统一抽屉：1/2/3号箱合并元件库 + 交互卡片道具 + 物理环境激励 -->
    <div class="tray-card">
      <div class="tray-tabs">
        <button type="button" :class="{ active: drawerTab === 'modules' }" @click="drawerTab = 'modules'">
          1/2/3号箱硬件模块库（{{ ALL_UNIFIED_MODULE_IDS.length }} 块 · 已装 {{ bench.installedCount() }}）
        </button>
        <button type="button" :class="{ active: drawerTab === 'props' }" @click="drawerTab = 'props'">
          交互卡片 / 标签 / 条码 / 指纹道具
        </button>
        <button type="button" :class="{ active: drawerTab === 'env' }" @click="drawerTab = 'env'">
          现场传感物理激励（温湿度 / 超声波 / 称重）
        </button>
        <label v-if="drawerTab === 'props'" class="tray-filter">
          <input v-model="showAllProps" type="checkbox" /> 显示全部系列道具
        </label>
      </div>

      <!-- Tab 1: 合并选元件抽屉 -->
      <div v-if="drawerTab === 'modules'" class="module-drawer">
        <div class="box-filter-bar">
          <button type="button" :class="{ active: boxFilter === 'all' }" @click="boxFilter = 'all'">全部三箱 (22块)</button>
          <button type="button" :class="{ active: boxFilter === '1' }" @click="boxFilter = '1'">1号箱 · 无线 ZigBee (6)</button>
          <button type="button" :class="{ active: boxFilter === '2' }" @click="boxFilter = '2'">2号箱 · 传感与执行 (11)</button>
          <button type="button" :class="{ active: boxFilter === '3' }" @click="boxFilter = '3'">3号箱 · RFID 自动识别 (7)</button>
        </div>

        <div v-if="filteredLargeIds.length" class="module-group">
          <div class="group-title">20P 大槽专属模块（右侧 SL07T / SL08T）</div>
          <div class="module-cards small-cards">
            <button
              v-for="id in filteredLargeIds"
              :key="id"
              type="button"
              class="module-item"
              :class="{ selected: selectedModule === id, installed: Boolean(bench.getInstalledSlot(id)) }"
              :draggable="!chassis.power"
              @dragstart="handleDragStart($event, id)"
              @click="selectedModule = selectedModule === id ? null : id"
            >
              <img :src="UNIFIED_MODULES[id].image!" :alt="UNIFIED_MODULES[id].shortName" class="module-thumb" />
              <div class="module-meta">
                <strong><em class="box-origin-chip b2">{{ UNIFIED_MODULES[id].boxBadge }}</em> {{ UNIFIED_MODULES[id].shortName }}</strong>
                <small>{{ UNIFIED_MODULES[id].addrHint }} · {{ getPlacedLabel(id) }}</small>
              </div>
            </button>
          </div>
        </div>

        <div class="module-group">
          <div class="group-title">
            10P 小槽模块（{{ filteredSmallIds.length }} 块 · 可跨箱混装进 SL01T – SL06T）
          </div>
          <div class="module-cards">
            <div v-for="id in filteredSmallIds" :key="id" class="module-item-wrap">
              <button
                type="button"
                class="module-item"
                :class="{ selected: selectedModule === id, installed: Boolean(bench.getInstalledSlot(id)) }"
                :draggable="!chassis.power"
                @dragstart="handleDragStart($event, id)"
                @click="selectedModule = selectedModule === id ? null : id"
              >
                <img v-if="UNIFIED_MODULES[id].image" :src="UNIFIED_MODULES[id].image!" :alt="UNIFIED_MODULES[id].shortName" class="module-thumb" />
                <div v-else class="module-thumb proto-ext-pcb" style="height: 44px;">协议拓展</div>
                <div class="module-meta">
                  <strong>
                    <em class="box-origin-chip" :class="'b' + UNIFIED_MODULES[id].boxOrigin.replace('&', '')">{{ UNIFIED_MODULES[id].boxBadge }}</em>
                    {{ UNIFIED_MODULES[id].shortName }}
                  </strong>
                  <small>{{ UNIFIED_MODULES[id].addrHint }} · {{ getPlacedLabel(id) }}</small>
                </div>
              </button>
              <div v-if="id === 'rf24gTag'" class="bat-switch-row">
                <button
                  type="button"
                  class="tiny-toggle"
                  :class="{ active: rfidState.rf24gTagPowerSource === 'BAT' && rfidState.rf24gTagBatterySwitch }"
                  @click="
                    rfidState.rf24gTagPowerSource = rfidState.rf24gTagPowerSource === 'BAT' ? 'DC' : 'BAT';
                    rfidState.rf24gTagBatterySwitch = rfidState.rf24gTagPowerSource === 'BAT';
                  "
                >
                  {{ rfidState.rf24gTagPowerSource === 'BAT' ? '🔋 BAT电池独立供电中' : '🔌 DC槽位供电（点切BAT）' }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- 筛选 3号箱时，直接把跨箱常用配套执行/报警/显示板也顺手呈现，方便找舵机/步进电机 -->
        <div v-if="boxFilter === '3'" class="module-group cross-companion-group">
          <div class="group-title">
            跨箱配套（来自 2号箱 · 供 3号箱停车收费/ETC/门禁/指纹锁调用舵机、步进电机与报警器）
          </div>
          <div class="module-cards">
            <button
              v-for="id in CROSS_BOX_FOR_RFID_COMPANIONS"
              :key="'comp-' + id"
              type="button"
              class="module-item"
              :class="{ selected: selectedModule === id, installed: Boolean(bench.getInstalledSlot(id)) }"
              :draggable="!chassis.power"
              @dragstart="handleDragStart($event, id)"
              @click="selectedModule = selectedModule === id ? null : id"
            >
              <img v-if="UNIFIED_MODULES[id].image" :src="UNIFIED_MODULES[id].image!" :alt="UNIFIED_MODULES[id].shortName" class="module-thumb" />
              <div v-else class="module-thumb proto-ext-pcb" style="height: 44px;">协议拓展</div>
              <div class="module-meta">
                <strong><em class="box-origin-chip b2">{{ UNIFIED_MODULES[id].boxBadge }}</em> {{ UNIFIED_MODULES[id].shortName }}</strong>
                <small>{{ UNIFIED_MODULES[id].addrHint }} · {{ getPlacedLabel(id) }}</small>
              </div>
            </button>
          </div>
        </div>
      </div>

      <!-- Tab 2: RFID 实体交互道具 -->
      <div v-else-if="drawerTab === 'props'" class="props-drawer">
        <div v-if="showAllProps || activeRfidChapter === 'lf125k'" class="prop-section">
          <div class="group-title">125K 低频卡片（点击放置 / 移开 125K 线圈区）</div>
          <div class="prop-grid">
            <button
              v-for="card in rfidState.lfCards"
              :key="card.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.lfPresentCardId === card.id }"
              @click="toggleLfCard(card.id)"
            >
              <span class="prop-badge lf">{{ card.kind }}</span>
              <span class="prop-info">
                <strong>{{ card.label }}</strong>
                <small>{{ card.em4100Mode ? `卡号 ${card.cardNo}` : 'T5557 读写态' }} · {{ card.readOnly ? '只读' : card.encrypted ? '🔒已加密' : '🔓明文' }}</small>
              </span>
            </button>
          </div>
        </div>

        <div v-if="showAllProps || activeRfidChapter === 'hf1356m'" class="prop-section">
          <div class="group-title">13.56M 高频卡片（M1 钱包 / ICODE 15693 多卡）</div>
          <div class="prop-grid">
            <button
              v-for="card in rfidState.hfM1Cards"
              :key="card.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.hfPresentIds.includes(card.id) }"
              @click="toggleHfProp(card.id)"
            >
              <span class="prop-badge hf">14443A</span>
              <span class="prop-info">
                <strong>{{ card.label }}</strong>
                <small>UID {{ bytesToHex(card.uid) }} · {{ card.halted ? '休眠态' : card.walletInited ? `余额 ¥${(card.walletFen / 100).toFixed(2)}` : '就绪' }}</small>
              </span>
            </button>
            <button
              v-for="tag in rfidState.hf15693Tags"
              :key="tag.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.hfPresentIds.includes(tag.id) }"
              @click="toggleHfProp(tag.id)"
            >
              <span class="prop-badge hf2">15693</span>
              <span class="prop-info">
                <strong>{{ tag.label }}</strong>
                <small>AFI:0x{{ tag.afi.toString(16).toUpperCase().padStart(2, '0') }} · DSFID:0x{{ tag.dsfid.toString(16).toUpperCase().padStart(2, '0') }}</small>
              </span>
            </button>
          </div>
        </div>

        <div v-if="showAllProps || activeRfidChapter === 'uhf900m'" class="prop-section">
          <div class="group-title">900M 超高频 GEN2 电子标签</div>
          <div class="prop-grid">
            <button
              v-for="tag in rfidState.uhfTags"
              :key="tag.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.uhfPresentTagIds.includes(tag.id) }"
              @click="toggleUhfTag(tag.id)"
            >
              <span class="prop-badge uhf">GEN2</span>
              <span class="prop-info">
                <strong>{{ tag.label }}</strong>
                <small>EPC ..{{ bytesToHex(tag.epc.slice(-4)) }}</small>
              </span>
            </button>
          </div>
        </div>

        <div v-if="showAllProps || activeRfidChapter === 'rf24g'" class="prop-section">
          <div class="group-title">2.4G 微波有源标签状态</div>
          <div class="prop-note">
            请在模块箱中装入 2.4G 有源标签或开启 BAT 电池供电（无线 ID：<code>{{ bytesToHex(rfidState.rf24gTagId) }}</code>，CH{{ rfidState.rf24gTagChannel }}）。
          </div>
        </div>

        <div v-if="showAllProps || activeRfidChapter === 'barcode'" class="prop-section">
          <div class="group-title">一维码 / 二维码 / 付款码（点击扫码识别）</div>
          <div class="prop-grid">
            <button
              v-for="bp in rfidState.barcodeProps"
              :key="bp.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.barcodePresentId === bp.id }"
              @click="presentBarcode(bp.id)"
            >
              <span class="prop-badge bc">{{ bp.kind === '1d' ? '1D' : 'QR' }}</span>
              <span class="prop-info">
                <strong>{{ bp.label }}</strong>
                <small>点击触发 0x0C 0x8D 上传</small>
              </span>
            </button>
          </div>
        </div>

        <div v-if="showAllProps || activeRfidChapter === 'fingerprint'" class="prop-section">
          <div class="group-title">光学指纹按压模拟</div>
          <div class="prop-grid">
            <button
              v-for="fp in rfidState.fingerProps"
              :key="fp.id"
              type="button"
              class="prop-chip"
              :class="{ active: rfidState.fingerPresentId === fp.id }"
              @click="toggleFinger(fp.id)"
            >
              <span class="prop-badge fp">指纹</span>
              <span class="prop-info">
                <strong>{{ fp.label }}</strong>
                <small>{{ rfidState.fingerPresentId === fp.id ? '✅ 正在按压' : '点击按压指纹窗' }}</small>
              </span>
            </button>
          </div>
        </div>
      </div>

      <!-- Tab 3: 现场环境与物理激励滑块（同步 1号与 2号箱） -->
      <div v-else class="env-slider-grid" style="padding-top: 6px;">
        <div class="env-slider-card">
          <div class="row-top"><span>环境温度 (SHT10 · 1/2号箱共用)</span><b>{{ sensorState.env.tempC.toFixed(1) }} °C</b></div>
          <input :value="sensorState.env.tempC" type="range" min="10" max="55" step="0.2" @input="syncEnvTemp(Number(($event.target as HTMLInputElement).value))" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>空气湿度 (SHT10 · 1/2号箱共用)</span><b>{{ sensorState.env.humiPct.toFixed(1) }} %RH</b></div>
          <input :value="sensorState.env.humiPct" type="range" min="15" max="95" step="0.5" @input="syncEnvHumi(Number(($event.target as HTMLInputElement).value))" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>超声波测距 (HC-SR04 / 车位感应)</span><b>{{ sensorState.env.ultrasonicCm }} cm</b></div>
          <input v-model.number="sensorState.env.ultrasonicCm" type="range" min="3" max="200" step="1" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>环境光照 (TSL2581)</span><b>{{ sensorState.env.lux }} lux</b></div>
          <input :value="sensorState.env.lux" type="range" min="10" max="2000" step="10" @input="syncEnvLux(Number(($event.target as HTMLInputElement).value))" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>称重负载 (HX712)</span><b>{{ sensorState.env.weightGrams }} g</b></div>
          <input v-model.number="sensorState.env.weightGrams" type="range" min="0" max="1500" step="10" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>PM2.5 粉尘 (GP2Y)</span><b>{{ sensorState.env.pm25 }} ug/m³</b></div>
          <input v-model.number="sensorState.env.pm25" type="range" min="5" max="350" step="5" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>MIC 声压电压</span><b>{{ sensorState.env.soundMv }} mV</b></div>
          <input v-model.number="sensorState.env.soundMv" type="range" min="200" max="3000" step="20" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>霍尔磁通 (AH49E)</span><b>{{ sensorState.env.hallFlux }} mT</b></div>
          <input v-model.number="sensorState.env.hallFlux" type="range" min="-100" max="100" step="2" />
        </div>
        <div class="env-slider-card">
          <div class="row-top"><span>扩展电参 电流/电压</span><b>{{ sensorState.env.currentMa }}mA / {{ sensorState.env.voltageV.toFixed(1) }}V</b></div>
          <input v-model.number="sensorState.env.voltageV" type="range" min="8.5" max="13.5" step="0.1" />
        </div>
        <div class="env-slider-card" style="grid-column: span 2;">
          <div class="row-top"><span>开关量物理激励</span><small>点击切换状态</small></div>
          <div class="flash-btn-row" style="flex-wrap: wrap;">
            <button type="button" class="mini-tool-btn" :class="{ active: zbState.envRain }" @click="zbState.envRain = !zbState.envRain">雨露: {{ zbState.envRain ? '有水滴' : '干燥' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.vibration }" @click="sensorState.env.vibration = !sensorState.env.vibration">震动: {{ sensorState.env.vibration ? '触发' : '静' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.mq135Alert }" @click="sensorState.env.mq135Alert = !sensorState.env.mq135Alert">MQ135: {{ sensorState.env.mq135Alert ? '超标' : '良' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.reedClosed }" @click="sensorState.env.reedClosed = !sensorState.env.reedClosed">干簧管: {{ sensorState.env.reedClosed ? '吸合' : '开' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.irReflectBlocked }" @click="sensorState.env.irReflectBlocked = !sensorState.env.irReflectBlocked">红外反射: {{ sensorState.env.irReflectBlocked ? '遮挡' : '无' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.irBeamBlocked }" @click="sensorState.env.irBeamBlocked = !sensorState.env.irBeamBlocked">红外对射: {{ sensorState.env.irBeamBlocked ? '阻断' : '通' }}</button>
            <button type="button" class="mini-tool-btn" :class="{ active: sensorState.env.pirDetected }" @click="sensorState.env.pirDetected = !sensorState.env.pirDetected">PIR人体: {{ sensorState.env.pirDetected ? '有人' : '无' }}</button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

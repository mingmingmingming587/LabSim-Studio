<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  BOARD_HEADERS,
  BOARD_HEIGHT,
  BOARD_PINS,
  BOARD_WIDTH,
  BOARD_ZONES,
  HEADER_MAP,
  PIN_MAP,
  WIRE_COLORS,
} from '../core/boardDef'
import { TTL_LIBRARY } from '../core/chips/ttlLibrary'
import type { TecXpSimulator } from '../core/tecSimulator'
import { hex2, hex4, type HeaderDef, type LogicVal, type PinDef, type WireConnection, type ZifSlotId } from '../core/types'

const props = defineProps<{
  sim: TecXpSimulator
}>()

const emit = defineEmits<{
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', text: string): void
  (e: 'open-zif', slot: ZifSlotId): void
  (e: 'open-mach'): void
}>()

type CanvasTool = 'single' | 'ribbon' | 'probe' | 'cut' | 'pan'

const tool = ref<CanvasTool>('single')
const wireColor = ref<string>(WIRE_COLORS[0].id)
const wireOpacity = ref<number>(0.82)
const zoom = ref<number>(1)
const pan = ref({ x: 0, y: 0 })
const isPanning = ref(false)
const panStart = ref({ x: 0, y: 0, ox: 0, oy: 0 })

// Wiring draft state
const pendingPin = ref<string | null>(null)
const pendingHeader = ref<string | null>(null)
const cursorSvg = ref({ x: 0, y: 0 })
const selectedWireId = ref<string | null>(null)
const hoveredPinId = ref<string | null>(null)
const hoveredHeaderId = ref<string | null>(null)

const svgRef = ref<SVGSVGElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)

const state = computed(() => props.sim.state)

const singlePins = computed(() => BOARD_PINS.filter((p) => p.singleSocket))

const conflictPinSet = computed(() => {
  const set = new Set<string>()
  for (const c of state.value.conflicts) {
    for (const pid of c.pinIds) set.add(pid)
  }
  return set
})

const hoveredNetSet = computed(() => {
  if (!hoveredPinId.value) return new Set<string>()
  return new Set(props.sim.netlist.getNetMembersForPin(hoveredPinId.value))
})

function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
  const svg = svgRef.value
  if (!svg) return { x: 0, y: 0 }
  const rect = svg.getBoundingClientRect()
  const sx = ((clientX - rect.left) / rect.width) * BOARD_WIDTH
  const sy = ((clientY - rect.top) / rect.height) * BOARD_HEIGHT
  return { x: sx, y: sy }
}

function onSvgPointerMove(e: PointerEvent) {
  cursorSvg.value = clientToSvg(e.clientX, e.clientY)
  if (isPanning.value) {
    pan.value = {
      x: panStart.value.ox + (e.clientX - panStart.value.x),
      y: panStart.value.oy + (e.clientY - panStart.value.y),
    }
  }
}

function onWrapPointerDown(e: PointerEvent) {
  if (tool.value === 'pan' || e.button === 1) {
    isPanning.value = true
    panStart.value = { x: e.clientX, y: e.clientY, ox: pan.value.x, oy: pan.value.y }
    e.preventDefault()
  }
}

function onWrapPointerUp() {
  isPanning.value = false
}

function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return
  e.preventDefault()
  const factor = e.deltaY < 0 ? 1.1 : 0.91
  zoom.value = Math.min(2.2, Math.max(0.55, Number((zoom.value * factor).toFixed(2))))
}

function resetView() {
  zoom.value = 1
  pan.value = { x: 0, y: 0 }
}

function cancelDraft() {
  pendingPin.value = null
  pendingHeader.value = null
  selectedWireId.value = null
}

function handlePinClick(pin: PinDef, e: MouseEvent) {
  e.stopPropagation()
  if (tool.value === 'probe') {
    const val = state.value.pinValues[pin.id] ?? 'Z'
    const members = props.sim.netlist
      .getNetMembersForPin(pin.id)
      .map((id) => PIN_MAP[id]?.label ?? id)
      .slice(0, 8)
    const watched = state.value.watchedPins.includes(pin.id)
    if (!watched) {
      state.value.watchedPins = [...state.value.watchedPins.slice(-7), pin.id]
      emit('notify', 'info', `探针 ${pin.label} = ${val}（已加入逻辑分析仪观测） · 连通节点: ${members.join(', ')}`)
    } else {
      emit('notify', 'info', `探针 ${pin.label} = ${val} · 连通节点: ${members.join(', ')}`)
    }
    return
  }

  if (tool.value === 'cut') {
    // Cut most recent single wire touching this pin
    const target = [...state.value.wires]
      .reverse()
      .find((w) => w.kind === 'single' && (w.fromPin === pin.id || w.toPin === pin.id))
    if (target) {
      props.sim.removeWire(target.id)
      emit('notify', 'info', `已拆除连接到 ${pin.label} 的跳线`)
    }
    return
  }

  // Auto-switch to single wire mode when clicking a single socket
  if (tool.value !== 'single') tool.value = 'single'
  pendingHeader.value = null

  if (!pendingPin.value) {
    pendingPin.value = pin.id
  } else if (pendingPin.value === pin.id) {
    pendingPin.value = null
  } else {
    const w = props.sim.addSingleWire(pendingPin.value, pin.id, wireColor.value)
    if (w) {
      emit('notify', 'ok', `已连接单线 ${PIN_MAP[pendingPin.value]?.label} ↔ ${pin.label}`)
    }
    pendingPin.value = null
  }
}

function handleHeaderClick(hdr: HeaderDef, e: MouseEvent) {
  e.stopPropagation()
  if (tool.value === 'cut') {
    const target = [...state.value.wires]
      .reverse()
      .find((w) => w.kind === 'ribbon' && (w.fromHeader === hdr.id || w.toHeader === hdr.id))
    if (target) {
      props.sim.removeWire(target.id)
      emit('notify', 'info', `已拆除连接到 ${hdr.label} 的彩虹排线`)
    }
    return
  }

  if (tool.value === 'probe') {
    const bits = hdr.pinIds.map((pid) => state.value.pinValues[pid] ?? 'Z').join('')
    emit('notify', 'info', `排针 ${hdr.label} (${hdr.pinCount}P) 实时状态: ${bits}`)
    return
  }

  if (tool.value !== 'ribbon') tool.value = 'ribbon'
  pendingPin.value = null

  if (!pendingHeader.value) {
    pendingHeader.value = hdr.id
  } else if (pendingHeader.value === hdr.id) {
    pendingHeader.value = null
  } else {
    const r = props.sim.addRibbonCable(pendingHeader.value, hdr.id)
    if (r) {
      emit('notify', 'ok', `已连接 ${r.width} 芯彩虹排线 ${pendingHeader.value} ↔ ${hdr.id}`)
    }
    pendingHeader.value = null
  }
}

function handleWireClick(w: WireConnection, e: MouseEvent) {
  e.stopPropagation()
  if (tool.value === 'cut') {
    props.sim.removeWire(w.id)
    if (selectedWireId.value === w.id) selectedWireId.value = null
    return
  }
  selectedWireId.value = selectedWireId.value === w.id ? null : w.id
}

function handleWireRightClick(w: WireConnection, e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  props.sim.removeWire(w.id)
  if (selectedWireId.value === w.id) selectedWireId.value = null
}

function wirePath(x1: number, y1: number, x2: number, y2: number, bend = 0): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const dist = Math.hypot(dx, dy)
  const sag = Math.min(72, Math.max(18, dist * 0.2)) + bend
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2 + sag
  return `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`
}

function headerCenter(id: string): { x: number; y: number } {
  const h = HEADER_MAP[id]
  if (!h) return { x: 0, y: 0 }
  return { x: h.x + h.width / 2, y: h.y + h.height / 2 }
}

const RIBBON_STRAND_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#94a3b8']

function ribbonStrands(w: Extract<WireConnection, { kind: 'ribbon' }>) {
  const hA = HEADER_MAP[w.fromHeader]
  const hB = HEADER_MAP[w.toHeader]
  if (!hA || !hB) return []
  const strands: Array<{ d: string; color: string }> = []
  const count = Math.min(8, w.width)
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1)
    const x1 = hA.x + 6 + frac * (hA.width - 12)
    const y1 = hA.y + hA.height / 2
    const x2 = hB.x + 6 + frac * (hB.width - 12)
    const y2 = hB.y + hB.height / 2
    strands.push({
      d: wirePath(x1, y1, x2, y2, -16 + i * 1.2),
      color: RIBBON_STRAND_COLORS[i % RIBBON_STRAND_COLORS.length],
    })
  }
  return strands
}

function pinFillColor(val: LogicVal | undefined, pid: string): string {
  if (conflictPinSet.value.has(pid) || val === 'X') return '#ef4444'
  if (val === '1') return '#22c55e'
  if (val === '0') return '#38bdf8'
  return '#d4af37' // gold unpowered/floating socket
}

function ledColor(bitVal: number, isRedHalf: boolean, conflict = false): string {
  if (!state.value.mainPower) return '#1e293b'
  if (conflict) return '#f59e0b'
  if (!bitVal) return isRedHalf ? '#3b1117' : '#0d2b1c'
  return isRedHalf ? '#ff3b5c' : '#22ff88'
}

// Group hex quick edit for K5..K0
function promptSwitchHex(groupIdx: number) {
  const cur = hex2(state.value.dataSwitches[groupIdx])
  const input = window.prompt(`设置开关组 K${groupIdx}7–K${groupIdx}0 的 8 位十六进制值 (00–FF):`, cur)
  if (input === null) return
  const clean = input.trim().replace(/^0x/i, '').replace(/h$/i, '')
  if (/^[0-9A-Fa-f]{1,2}$/.test(clean)) {
    props.sim.setDataSwitchGroup(groupIdx, parseInt(clean, 16))
  }
}

function handleIntDown(idx: number) {
  props.sim.setInterruptButton((3 - idx) as 1 | 2 | 3, true)
}

function handleIntUp(idx: number) {
  props.sim.setInterruptButton((3 - idx) as 1 | 2 | 3, false)
}

function handleIntLeave(idx: number) {
  if (state.value.intBtnHeld[2 - idx]) {
    props.sim.setInterruptButton((3 - idx) as 1 | 2 | 3, false)
  }
}

function toggleModeSwitch(key: string) {
  if (key === 'step') state.value.stepMode = !state.value.stepMode
  else if (key === 'handis') state.value.handisMode = !state.value.handisMode
  else state.value.linkMode = !state.value.linkMode
  props.sim.evaluateCombinational()
}

// ZIF socket rendering helper
const zifCards = computed(() => {
  const layout: Array<{ slot: ZifSlotId; yTop: number }> = [
    { slot: 'IC3', yTop: 62 },
    { slot: 'IC2', yTop: 280 },
    { slot: 'IC1', yTop: 498 },
  ]
  return layout.map(({ slot, yTop }) => {
    const z = state.value.zif[slot]
    const spec = z.chipType ? TTL_LIBRARY[z.chipType] : null
    let powered = false
    if (spec && z.locked && state.value.mainPower) {
      powered =
        state.value.pinValues[`${slot}_P${spec.vccPin}`] === '1' &&
        state.value.pinValues[`${slot}_P${spec.gndPin}`] === '0'
    }
    return { slot, yTop, z, spec, powered }
  })
})

const hoverSummary = computed(() => {
  if (hoveredPinId.value) {
    const p = PIN_MAP[hoveredPinId.value]
    if (!p) return null
    const val = state.value.pinValues[p.id] ?? 'Z'
    return {
      title: `${p.label} (${val})`,
      desc: p.desc ?? p.id,
      val,
    }
  }
  if (hoveredHeaderId.value) {
    const h = HEADER_MAP[hoveredHeaderId.value]
    if (!h) return null
    const bits = h.pinIds.map((id) => state.value.pinValues[id] ?? 'Z').join('')
    return {
      title: `${h.label} [${h.pinCount}P]`,
      desc: `${h.desc} · 电平: ${bits}`,
      val: 'H',
    }
  }
  return null
})

function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if (e.key === 'Escape') cancelDraft()
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedWireId.value) {
    props.sim.removeWire(selectedWireId.value)
    selectedWireId.value = null
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown))
onUnmounted(() => window.removeEventListener('keydown', onKeyDown))
</script>

<template>
  <div class="board-shell">
    <!-- Top Wiring & Hardware Quick Bar -->
    <div class="board-toolbar">
      <div class="tool-group">
        <button :class="['tool-btn', { active: tool === 'single' }]" @click="tool = 'single'; pendingHeader = null" title="单根叠插实验线（1#线），点击两个插孔连线">
          🔌 单线 (1#)
        </button>
        <button :class="['tool-btn', { active: tool === 'ribbon' }]" @click="tool = 'ribbon'; pendingPin = null" title="8芯/4芯/20芯彩虹排线，点击两个红色排针座连线">
          🌈 排线 (8P/20P)
        </button>
        <button :class="['tool-btn', { active: tool === 'probe' }]" @click="tool = 'probe'; cancelDraft()" title="虚拟逻辑笔：点击插孔查看电平并加入波形图">
          🔍 逻辑探针
        </button>
        <button :class="['tool-btn', { active: tool === 'cut' }]" @click="tool = 'cut'; cancelDraft()" title="点击任意导线或排线拆除（或右键直接拆除）">
          ✂️ 拆线
        </button>
        <button :class="['tool-btn', { active: tool === 'pan' }]" @click="tool = 'pan'; cancelDraft()" title="拖拽平移面板">
          ✋ 平移
        </button>
      </div>

      <div class="color-group" v-if="tool === 'single'">
        <span class="mini-label">线色:</span>
        <button
          v-for="c in WIRE_COLORS"
          :key="c.id"
          :class="['color-dot', { selected: wireColor === c.id }]"
          :style="{ background: c.id }"
          :title="c.name"
          @click="wireColor = c.id"
        />
      </div>

      <div class="opacity-group">
        <span class="mini-label">线缆透明度:</span>
        <input type="range" min="0.18" max="1" step="0.06" v-model.number="wireOpacity" class="opacity-slider" />
      </div>

      <div class="zoom-group">
        <button class="icon-btn" @click="zoom = Math.max(0.55, Number((zoom - 0.12).toFixed(2)))">−</button>
        <span class="zoom-txt">{{ Math.round(zoom * 100) }}%</span>
        <button class="icon-btn" @click="zoom = Math.min(2.2, Number((zoom + 0.12).toFixed(2)))">+</button>
        <button class="icon-btn" @click="resetView" title="适应窗口">重置视图</button>
      </div>

      <div class="power-quick">
        <button
          :class="['pwr-btn', state.mainPower ? 'on' : 'off']"
          @click="sim.setMainPower(!state.mainPower)"
        >
          ⚡ 总电源: {{ state.mainPower ? 'ON' : 'OFF' }}
        </button>
        <button
          :class="['com-btn', state.com1Connected ? 'on' : 'off']"
          @click="state.com1Connected = !state.com1Connected"
          title="切换 COM1 RS-232 串口数据线连接状态"
        >
          COM1: {{ state.com1Connected ? '已接' : '断开' }}
        </button>
      </div>
    </div>

    <!-- Conflict / Short-Circuit Alarm Banner -->
    <div v-if="state.shortCircuit || state.conflicts.length > 0 || state.oscillationDetected" class="alarm-bar">
      <span v-if="state.shortCircuit">🚨 电源短路保护触发：VCC (+5V) 与 GND 直接短接！请立即拆除标红短路线。</span>
      <span v-else-if="state.conflicts.length > 0">⚠️ {{ state.conflicts[0].message }}（共 {{ state.conflicts.length }} 处总线冲突，请检查 74LS244 /G 与 AM2901 /OE 互斥）</span>
      <span v-else>⚠️ 检测到非法组合逻辑振荡环路，已自动截断保护。</span>
    </div>

    <!-- Hover / Draft Status Bar -->
    <div class="status-strip">
      <span v-if="pendingPin" class="draft-hint">
        🔌 正在拉单线：起点 <b>{{ PIN_MAP[pendingPin]?.label }}</b> → 请点击目标插孔（按 Esc 取消）
      </span>
      <span v-else-if="pendingHeader" class="draft-hint">
        🌈 正在插彩虹排线：起点 <b>{{ pendingHeader }}</b> → 请点击高亮的红色排针座（按 Esc 取消）
      </span>
      <span v-else-if="selectedWireId" class="draft-hint">
        已选中连线 · 按 Delete 键或点击 <button class="inline-del" @click="sim.removeWire(selectedWireId!); selectedWireId = null">拆除该线</button>
      </span>
      <span v-else-if="hoverSummary" class="hover-info">
        <b>{{ hoverSummary.title }}</b> — {{ hoverSummary.desc }}
      </span>
      <span v-else class="hover-muted">
        提示：左键点击圆孔连单线、点击红排针连彩虹排线、右键任意线快速拆除；面板底部开关可直接点击拨动，点击十六进制标签可快速输入数值。
      </span>
      <span class="wire-count">连线数: {{ state.wires.length }} · 节拍: {{ state.tickCount }}</span>
    </div>

    <!-- Interactive Pan/Zoom PCB Viewport -->
    <div
      ref="wrapRef"
      class="pcb-viewport"
      :class="{ panning: isPanning, 'tool-pan': tool === 'pan' }"
      @pointerdown="onWrapPointerDown"
      @pointerup="onWrapPointerUp"
      @pointerleave="onWrapPointerUp"
      @wheel="onWheel"
      @click="cancelDraft"
    >
      <div
        class="pcb-stage"
        :style="{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }"
      >
        <svg
          ref="svgRef"
          :viewBox="`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`"
          class="pcb-svg"
          @pointermove="onSvgPointerMove"
        >
          <defs>
            <linearGradient id="aluminumFrame" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#e2e8f0" />
              <stop offset="50%" stop-color="#94a3b8" />
              <stop offset="100%" stop-color="#cbd5e1" />
            </linearGradient>
            <filter id="ledGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <!-- Aluminum Suitcase Frame & Matte Black PCB -->
          <rect x="2" y="2" :width="BOARD_WIDTH - 4" :height="BOARD_HEIGHT - 4" rx="16" fill="url(#aluminumFrame)" stroke="#475569" stroke-width="3" />
          <rect x="14" y="14" :width="BOARD_WIDTH - 28" :height="BOARD_HEIGHT - 28" rx="8" fill="#0c111b" stroke="#334155" stroke-width="2" />

          <!-- Silkscreen Zone Boxes -->
          <g v-for="z in BOARD_ZONES" :key="z.id">
            <rect
              :x="z.x"
              :y="z.y"
              :width="z.w"
              :height="z.h"
              rx="4"
              fill="#111827"
              fill-opacity="0.72"
              stroke="#cbd5e1"
              stroke-opacity="0.45"
              stroke-width="1.2"
            />
            <text :x="z.x + 8" :y="z.y + 15" fill="#f8fafc" font-size="11.5" font-weight="700" letter-spacing="0.4">
              {{ z.title }}
            </text>
            <text v-if="z.subtitle" :x="z.x + z.w - 8" :y="z.y + 14" text-anchor="end" fill="#94a3b8" font-size="9.5">
              {{ z.subtitle }}
            </text>
          </g>

          <!-- Bottom Silkscreen Branding (matching real photos) -->
          <text x="580" y="873" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="700" letter-spacing="1">
            TEC-XP-Ⅱ 计算机组成原理与系统结构实验系统
          </text>
          <text x="1280" y="873" text-anchor="middle" fill="#94a3b8" font-size="10">
            清华大学科教仪器厂 / 清华大学计算机系 联合研制
          </text>

          <!-- ==================== ZONE 1: 微程序控制器 (AM2910 + LC4256V) ==================== -->
          <!-- AM2910APC Chip -->
          <rect x="180" y="42" width="184" height="34" rx="3" fill="#1e2430" stroke="#64748b" stroke-width="1.2" />
          <text x="272" y="57" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="700">AMD AM2910APC</text>
          <text x="272" y="70" text-anchor="middle" fill="#94a3b8" font-size="8.5">12位微程序定序器 · µPC={{ hex2(sim.am2910.uPc) }}H</text>

          <!-- AM2910 Left 8-LED Indicator Bar (C, Z, SIGN, FC, FZ, T2, T1, T0) -->
          <g transform="translate(38, 46)">
            <rect x="0" y="0" width="128" height="28" rx="3" fill="#090d14" stroke="#475569" stroke-width="1" />
            <g v-for="(lbl, idx) in ['C', 'Z', 'S', 'FC', 'FZ', 'T2', 'T1', 'T0']" :key="lbl">
              <circle
                :cx="10 + idx * 15.4"
                cy="11"
                r="4.5"
                :fill="ledColor((state.machLeds >> (7 - idx)) & 1, idx < 4)"
                :filter="(state.machLeds >> (7 - idx)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
              <text :x="10 + idx * 15.4" y="25" text-anchor="middle" fill="#94a3b8" font-size="7.5">{{ lbl }}</text>
            </g>
          </g>

          <!-- SW2 (AM2910 Power) & SW1 (MACH Power) -->
          <g class="clickable" @click.stop="state.sw2Am2910 = !state.sw2Am2910; sim.evaluateCombinational()">
            <rect x="34" y="122" width="60" height="22" rx="4" :fill="state.sw2Am2910 ? '#065f46' : '#334155'" stroke="#94a3b8" />
            <text x="64" y="136" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="700">开关2 {{ state.sw2Am2910 ? 'ON' : 'OFF' }}</text>
          </g>
          <g class="clickable" @click.stop="state.sw1Mach = !state.sw1Mach; sim.evaluateCombinational()">
            <rect x="34" y="150" width="60" height="22" rx="4" :fill="state.sw1Mach ? '#065f46' : '#334155'" stroke="#94a3b8" />
            <text x="64" y="164" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="700">开关1 {{ state.sw1Mach ? 'ON' : 'OFF' }}</text>
          </g>

          <!-- Orange-Red Lattice LC4256V CPLD Daughterboard -->
          <g class="clickable" @click.stop="emit('open-mach')">
            <rect
              x="104"
              y="156"
              width="256"
              height="144"
              rx="5"
              :fill="state.sw1Mach && state.mainPower ? '#b91c1c' : '#5f1d1d'"
              stroke="#fca5a5"
              stroke-width="1.4"
            />
            <!-- JTAG 10P Black Socket -->
            <rect x="110" y="204" width="16" height="44" rx="2" fill="#0f172a" stroke="#64748b" />
            <!-- Lattice TQFP-176 IC -->
            <rect x="178" y="182" width="110" height="84" rx="4" fill="#171b24" stroke="#94a3b8" stroke-width="1.5" />
            <text x="233" y="206" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="700">Lattice ispMACH</text>
            <text x="233" y="222" text-anchor="middle" fill="#fcd34d" font-size="10" font-weight="700">LC4256V-75T176</text>
            <text x="233" y="238" text-anchor="middle" fill="#cbd5e1" font-size="8.8">
              {{ state.machMode === 'microprogram' ? '微程序控制器' : state.machMode === 'hardwired' ? '硬布线控制器' : '独立8位ALU' }}
            </text>
            <text x="233" y="254" text-anchor="middle" fill="#38bdf8" font-size="8.5">点击打开 ABEL/微码烧录</text>
            <!-- Status badge on MACH board -->
            <text x="233" y="290" text-anchor="middle" fill="#fef08a" font-size="9.5" font-weight="600">
              PC={{ hex4(state.pc) }}H · YY={{ hex2(state.yy) }}H · AR={{ hex4(state.ar) }}H
            </text>
          </g>

          <!-- ==================== ZONE 2: 运算器 (4×AM2901CPC) ==================== -->
          <g v-for="(uLbl, idx) in ['U11 · AM2901 (bit 15–12)', 'U12 · AM2901 (bit 11–8)', 'U13 · AM2901 (bit 7–4)', 'U14 · AM2901 (bit 3–0)']" :key="uLbl">
            <rect
              x="40"
              :y="392 + idx * 48"
              width="198"
              height="36"
              rx="3"
              :fill="state.sw3Alu && state.mainPower ? '#1e293b' : '#111827'"
              :stroke="state.sw3Alu && state.mainPower ? '#38bdf8' : '#475569'"
              stroke-width="1.2"
            />
            <text x="139" :y="414 + idx * 48" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="600">{{ uLbl }}</text>
          </g>
          <g class="clickable" @click.stop="state.sw3Alu = !state.sw3Alu; sim.evaluateCombinational()">
            <rect x="40" y="592" width="84" height="24" rx="4" :fill="state.sw3Alu ? '#065f46' : '#334155'" stroke="#94a3b8" />
            <text x="82" y="608" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="700">开关3(ALU) {{ state.sw3Alu ? 'ON' : 'OFF' }}</text>
          </g>
          <text x="134" y="608" fill="#38bdf8" font-size="9.5" font-weight="600">F={{ hex4(sim.alu.lastComb.f) }}H</text>
          <text x="40" y="635" fill="#94a3b8" font-size="9">{{ state.aluOpSummary.slice(0, 34) }}</text>

          <!-- ==================== ZONE 3: 串行接口 & 控制器 IR ==================== -->
          <rect x="406" y="48" width="110" height="24" rx="2" fill="#1e2430" stroke="#64748b" />
          <text x="461" y="63" text-anchor="middle" fill="#cbd5e1" font-size="9">U03 MAX232</text>
          <rect x="528" y="48" width="62" height="24" rx="2" fill="#1e2430" stroke="#64748b" />
          <text x="559" y="63" text-anchor="middle" fill="#cbd5e1" font-size="8.5">74LS138</text>
          <rect x="598" y="48" width="62" height="24" rx="2" fill="#1e2430" stroke="#64748b" />
          <text x="629" y="63" text-anchor="middle" fill="#cbd5e1" font-size="8.5">74LS138</text>
          <rect x="668" y="48" width="66" height="24" rx="2" fill="#1e2430" stroke="#64748b" />
          <text x="701" y="63" text-anchor="middle" fill="#cbd5e1" font-size="8.5">74LS139</text>

          <rect x="406" y="138" width="188" height="44" rx="3" fill="#1e2430" :stroke="sim.usart.initialized ? '#22c55e' : '#64748b'" stroke-width="1.3" />
          <text x="500" y="158" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="700">U07 · OKI M82C51A-2</text>
          <text x="500" y="173" text-anchor="middle" :fill="sim.usart.initialized ? '#4ade80' : '#94a3b8'" font-size="9">
            {{ sim.usart.initialized ? 'USART 已初始化 (4EH / 37H)' : '未初始化 (等待 4EH → 37H)' }}
          </text>
          <rect x="606" y="148" width="128" height="34" rx="3" fill="#0f172a" stroke="#475569" stroke-dasharray="3 2" />
          <text x="670" y="168" text-anchor="middle" fill="#64748b" font-size="9">U08 8251 扩展座</text>

          <!-- IR15..IR0 16-bit LEDs -->
          <g transform="translate(416, 278)">
            <g v-for="bit in 8" :key="'irh' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="10"
                r="4.6"
                :fill="ledColor((state.ir >> (16 - bit)) & 1, bit <= 4)"
                :filter="(state.ir >> (16 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="25" text-anchor="middle" fill="#cbd5e1" font-size="9">IR15–IR8 ({{ hex2((state.ir >> 8) & 0xff) }}H)</text>
          </g>
          <g transform="translate(584, 278)">
            <g v-for="bit in 8" :key="'irl' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="10"
                r="4.6"
                :fill="ledColor((state.ir >> (8 - bit)) & 1, bit <= 4)"
                :filter="(state.ir >> (8 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="25" text-anchor="middle" fill="#cbd5e1" font-size="9">IR7–IR0 ({{ hex2(state.ir & 0xff) }}H)</text>
          </g>

          <!-- ==================== ZONE 4: 基本存储器 (HM6116 + MonitorH/L + AB/DB LEDs) ==================== -->
          <!-- AB15..AB0 LEDs -->
          <g transform="translate(282, 380)">
            <g v-for="bit in 8" :key="'abh' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="8"
                r="4.6"
                :fill="ledColor((state.ab >> (16 - bit)) & 1, bit <= 4)"
                :filter="(state.ab >> (16 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="22" text-anchor="middle" fill="#cbd5e1" font-size="8.5">AB15–AB8</text>
          </g>
          <g transform="translate(448, 380)">
            <g v-for="bit in 8" :key="'abl' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="8"
                r="4.6"
                :fill="ledColor((state.ab >> (8 - bit)) & 1, bit <= 4)"
                :filter="(state.ab >> (8 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="22" text-anchor="middle" fill="#cbd5e1" font-size="8.5">AB7–AB0 ({{ hex4(state.ab) }}H)</text>
          </g>

          <!-- HM6116H & HM6116L RAM Chips -->
          <rect x="284" y="410" width="144" height="36" rx="3" fill="#1e2430" stroke="#64748b" />
          <text x="356" y="427" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="600">U15 · HM6116LP-3 (H)</text>
          <text x="356" y="440" text-anchor="middle" fill="#94a3b8" font-size="8.5">2000H–27FFH RAM</text>
          <rect x="446" y="410" width="144" height="36" rx="3" fill="#1e2430" stroke="#64748b" />
          <text x="518" y="427" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="600">U16 · HM6116LP-3 (L)</text>
          <text x="518" y="440" text-anchor="middle" fill="#94a3b8" font-size="8.5">断电易失</text>

          <!-- MonitorH & MonitorL ROM Chips (with authentic white paper stickers!) -->
          <rect x="284" y="458" width="144" height="38" rx="3" fill="#1e2430" stroke="#64748b" />
          <rect x="304" y="465" width="104" height="24" rx="2" fill="#f1f5f9" />
          <text x="356" y="481" text-anchor="middle" fill="#0f172a" font-size="11" font-weight="700">MonitorH</text>
          <rect x="446" y="458" width="144" height="38" rx="3" fill="#1e2430" stroke="#64748b" />
          <rect x="466" y="465" width="104" height="24" rx="2" fill="#f1f5f9" />
          <text x="518" y="481" text-anchor="middle" fill="#0f172a" font-size="11" font-weight="700">MonitorL</text>

          <!-- DB15..DB0 LEDs -->
          <g transform="translate(282, 544)">
            <g v-for="bit in 8" :key="'dbh' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="8"
                r="4.6"
                :fill="ledColor((state.db >> (16 - bit)) & 1, bit <= 4, conflictPinSet.has(`DB${16 - bit}`))"
                :filter="(state.db >> (16 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="22" text-anchor="middle" fill="#cbd5e1" font-size="8.5">DB15–DB8</text>
          </g>
          <g transform="translate(448, 544)">
            <g v-for="bit in 8" :key="'dbl' + bit">
              <circle
                :cx="(bit - 1) * 15 + 11"
                cy="8"
                r="4.6"
                :fill="ledColor((state.db >> (8 - bit)) & 1, bit <= 4, conflictPinSet.has(`DB${8 - bit}`))"
                :filter="(state.db >> (8 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
              />
            </g>
            <text x="64" y="22" text-anchor="middle" fill="#cbd5e1" font-size="8.5">DB7–DB0 ({{ hex4(state.db) }}H)</text>
          </g>

          <!-- Crystal Oscillator & Clock Glue Logic -->
          <rect x="372" y="588" width="76" height="26" rx="5" fill="#cbd5e1" stroke="#64748b" stroke-width="1.5" />
          <text x="410" y="605" text-anchor="middle" fill="#0f172a" font-size="9" font-weight="700">XTAL OSC</text>
          <text x="520" y="600" text-anchor="middle" fill="#94a3b8" font-size="8.5">时钟脉冲输出</text>

          <!-- ==================== ZONE 5: 通用指示灯区域 (H3..H0) ==================== -->
          <g v-for="gIdx in 4" :key="'hgrp' + gIdx">
            <g :transform="`translate(${770 + (gIdx - 1) * 83}, 78)`">
              <rect x="0" y="0" width="76" height="20" rx="3" fill="#090d14" stroke="#475569" />
              <g v-for="bit in 8" :key="'hled' + bit">
                <circle
                  :cx="7 + (bit - 1) * 8.9"
                  cy="10"
                  r="3.8"
                  :fill="ledColor((state.ledH[4 - gIdx] >> (8 - bit)) & 1, bit <= 4)"
                  :filter="(state.ledH[4 - gIdx] >> (8 - bit)) & 1 && state.mainPower ? 'url(#ledGlow)' : undefined"
                />
              </g>
              <text x="38" y="32" text-anchor="middle" fill="#fde047" font-size="8.5" font-weight="700">
                H{{ 4 - gIdx }}={{ hex2(state.ledH[4 - gIdx]) }}H
              </text>
            </g>
          </g>

          <!-- ==================== ZONE 6: 扩展存储器 (2×HN58C65P-25) ==================== -->
          <rect x="774" y="236" width="144" height="34" rx="3" fill="#1e2430" :stroke="sim.isExtEepromWired().ready ? '#22c55e' : '#64748b'" />
          <text x="846" y="253" text-anchor="middle" fill="#e2e8f0" font-size="9.5" font-weight="600">U29 · HN58C65P-25 (H)</text>
          <text x="846" y="264" text-anchor="middle" fill="#94a3b8" font-size="8">4000H–5FFFH EEPROM</text>
          <rect x="936" y="236" width="144" height="34" rx="3" fill="#1e2430" :stroke="sim.isExtEepromWired().ready ? '#22c55e' : '#64748b'" />
          <text x="1008" y="253" text-anchor="middle" fill="#e2e8f0" font-size="9.5" font-weight="600">U30 · HN58C65P-25 (L)</text>
          <text x="1008" y="264" text-anchor="middle" :fill="sim.isExtEepromWired().ready ? '#4ade80' : '#f59e0b'" font-size="8">
            {{ sim.isExtEepromWired().ready ? '扩展总线已接通 (断电保持)' : '待连排线与 4K/KMWE' }}
          </text>

          <!-- ==================== ZONE 7: CPU 区域 (Red LFEC3E FPGA Board) ==================== -->
          <g class="clickable" @click.stop="state.sw4Fpga = !state.sw4Fpga; sim.evaluateCombinational()">
            <rect x="630" y="346" width="84" height="24" rx="4" :fill="state.sw4Fpga ? '#065f46' : '#334155'" stroke="#94a3b8" />
            <text x="672" y="362" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="700">开关4(FPGA) {{ state.sw4Fpga ? 'ON' : 'OFF' }}</text>
          </g>
          <rect
            x="728"
            y="346"
            width="342"
            height="248"
            rx="6"
            :fill="state.sw4Fpga && state.mainPower ? '#dc2626' : '#6b1c1c'"
            stroke="#fecaca"
            stroke-width="1.6"
          />
          <!-- JTAG -->
          <rect x="734" y="438" width="18" height="52" rx="2" fill="#0f172a" stroke="#64748b" />
          <!-- Lattice LFEC3E Chip -->
          <rect x="822" y="400" width="144" height="120" rx="5" fill="#171b24" stroke="#cbd5e1" stroke-width="1.6" />
          <text x="894" y="446" text-anchor="middle" fill="#f8fafc" font-size="14" font-weight="700">Lattice</text>
          <text x="894" y="466" text-anchor="middle" fill="#fde047" font-size="11" font-weight="700">LFEC3E-3QN208C</text>
          <text x="894" y="484" text-anchor="middle" fill="#94a3b8" font-size="9">
            {{ state.sw4Fpga ? '第二 CPU 运行中 (VHDL 兼容核)' : '未通电（打开开关4启用）' }}
          </text>
          <!-- SMD LED strips along bottom & right of red FPGA board (matching photo 10!) -->
          <g v-for="i in 16" :key="'fledb' + i">
            <rect
              :x="756 + (i - 1) * 17"
              y="568"
              width="9"
              height="14"
              rx="1.5"
              :fill="state.sw4Fpga && state.fpgaSmdLeds[i - 1] ? '#ff3b5c' : '#450a0a'"
              stroke="#fca5a5"
              stroke-opacity="0.5"
              :filter="state.sw4Fpga && state.fpgaSmdLeds[i - 1] ? 'url(#ledGlow)' : undefined"
            />
          </g>
          <g v-for="i in 8" :key="'fledr' + i">
            <rect
              x="1044"
              :y="366 + (i - 1) * 24"
              width="14"
              height="10"
              rx="1.5"
              :fill="state.sw4Fpga && state.fpgaSmdLeds[15 + i] ? '#ff3b5c' : '#450a0a'"
              stroke="#fca5a5"
              stroke-opacity="0.5"
            />
          </g>
          <!-- Lab Bench Red Number Badge -->
          <circle cx="672" cy="492" r="24" fill="#dc2626" stroke="#fecaca" stroke-width="1.5" />
          <text x="672" y="499" text-anchor="middle" fill="#ffffff" font-size="18" font-weight="800">54</text>

          <!-- ==================== ZONE 8: 线路实验区域 (3×40P Teal ZIF Sockets) ==================== -->
          <g v-for="zc in zifCards" :key="zc.slot">
            <!-- Teal 3M ZIF Socket Body -->
            <g class="clickable" @click.stop="emit('open-zif', zc.slot)">
              <rect x="1172" :y="zc.yTop + 66" width="222" height="50" rx="5" fill="#0d9488" stroke="#5eead4" stroke-width="1.6" />
              <rect x="1184" :y="zc.yTop + 74" width="198" height="34" rx="2" fill="#115e59" stroke="#2dd4bf" stroke-width="0.8" />
              <!-- Locking Lever on left -->
              <line x1="1172" :y1="zc.yTop + 106" :x2="zc.z.locked ? 1146 : 1152" :y2="zc.z.locked ? zc.yTop + 114 : zc.yTop + 88" stroke="#cbd5e1" stroke-width="3.5" stroke-linecap="round" />
              <circle :cx="zc.z.locked ? 1144 : 1150" :cy="zc.z.locked ? zc.yTop + 115 : zc.yTop + 86" r="5.5" fill="#2dd4bf" />
              <!-- Inserted IC Chip Package -->
              <g v-if="zc.spec">
                <rect x="1202" :y="zc.yTop + 77" width="162" height="28" rx="3" fill="#0f172a" :stroke="zc.powered ? '#4ade80' : '#f59e0b'" stroke-width="1.6" />
                <text x="1283" :y="zc.yTop + 91" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="700">
                  {{ zc.spec.id }} ({{ zc.spec.pinCount }}P)
                </text>
                <text x="1283" :y="zc.yTop + 102" text-anchor="middle" :fill="zc.powered ? '#4ade80' : '#fbbf24'" font-size="8">
                  {{ zc.powered ? '✓ 供电正常 (VCC/GND)' : `⚠ 需连 Pin${zc.spec.vccPin}→VCC, Pin${zc.spec.gndPin}→GND` }}
                </text>
              </g>
              <text v-else x="1283" :y="zc.yTop + 95" text-anchor="middle" fill="#ccfbf1" font-size="10.5" font-weight="600">
                {{ zc.slot }} 空座 · 点击插装 74LS / SRAM 芯片
              </text>
            </g>
          </g>

          <!-- ==================== ZONE 9: 中断按键 & 运行模式开关 ==================== -->
          <!-- 3 Interrupt Pushbuttons (Support Press & Hold for Lab 7 + Click for Lab 6!) -->
          <g v-for="(lbl, idx) in ['INTSrce3', 'INTSrce2', 'INTSrce1']" :key="lbl">
            <g
              class="clickable"
              @pointerdown.stop="handleIntDown(idx)"
              @pointerup.stop="handleIntUp(idx)"
              @pointerleave="handleIntLeave(idx)"
            >
              <rect
                :x="42 + idx * 62"
                y="682"
                width="46"
                height="30"
                rx="4"
                :fill="state.intBtnHeld[2 - idx] ? '#38bdf8' : '#e2e8f0'"
                stroke="#475569"
                stroke-width="2"
              />
              <text :x="65 + idx * 62" y="701" text-anchor="middle" fill="#0f172a" font-size="9.5" font-weight="700">
                INT{{ 3 - idx }}
              </text>
              <text :x="65 + idx * 62" y="678" text-anchor="middle" fill="#cbd5e1" font-size="8.5">{{ lbl }}</text>
            </g>
          </g>

          <!-- RESET & START Rocker Buttons -->
          <g class="clickable" @click.stop="sim.pressReset()">
            <rect x="236" y="682" width="54" height="36" rx="4" fill="#991b1b" stroke="#fca5a5" stroke-width="1.5" />
            <text x="263" y="704" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">RESET</text>
          </g>
          <g class="clickable" @click.stop="sim.clockStep()">
            <rect x="298" y="682" width="54" height="36" rx="4" fill="#15803d" stroke="#86efac" stroke-width="1.5" />
            <text x="325" y="704" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">START</text>
          </g>
          <text x="294" y="736" text-anchor="middle" fill="#94a3b8" font-size="8.5">单步时钟 / 脉冲触发</text>

          <!-- 3 Mode Toggle Switches: Step, Handis, LINK -->
          <g transform="translate(422, 666)">
            <rect x="0" y="0" width="218" height="82" rx="5" fill="#111827" stroke="#64748b" />
            <text x="109" y="16" text-anchor="middle" fill="#f8fafc" font-size="10.5" font-weight="700">
              系统运行方式开关 ({{ state.stepMode ? 1 : 0 }}{{ state.handisMode ? 1 : 0 }}{{ state.linkMode ? 1 : 0 }})
            </text>
            <g
              v-for="(sw, idx) in [
                { key: 'step', label: 'Step', onTxt: '1:单步', offTxt: '0:连续', val: state.stepMode },
                { key: 'handis', label: 'Handis', onTxt: '1:手拨', offTxt: '0:内存', val: state.handisMode },
                { key: 'link', label: 'LINK', onTxt: '1:片内', offTxt: '0:正常', val: state.linkMode },
              ]"
              :key="sw.key"
              class="clickable"
              @click.stop="toggleModeSwitch(sw.key)"
            >
              <rect
                :x="14 + idx * 66"
                y="26"
                width="58"
                height="44"
                rx="4"
                :fill="sw.val ? '#1d4ed8' : '#1e293b'"
                stroke="#94a3b8"
              />
              <text :x="43 + idx * 66" y="43" text-anchor="middle" fill="#f8fafc" font-size="10" font-weight="700">{{ sw.label }}</text>
              <text :x="43 + idx * 66" y="60" text-anchor="middle" :fill="sw.val ? '#fde047' : '#94a3b8'" font-size="9">
                {{ sw.val ? sw.onTxt : sw.offTxt }}
              </text>
            </g>
          </g>

          <!-- Live Bus Readout Summary Pill in lower middle -->
          <g transform="translate(656, 666)">
            <rect x="0" y="0" width="446" height="82" rx="5" fill="#0f172a" stroke="#334155" />
            <text x="14" y="21" fill="#38bdf8" font-size="10.5" font-weight="700">实时微指令 / 总线监控</text>
            <text x="14" y="41" fill="#fde047" font-size="11" font-family="monospace" font-weight="600">
              {{ state.microComment.slice(0, 44) }}
            </text>
            <text x="14" y="60" fill="#cbd5e1" font-size="10" font-family="monospace">
              AB={{ hex4(state.ab) }}H · DB={{ hex4(state.db) }}H · IR={{ hex4(state.ir) }}H · {{ state.lastBusOp.slice(0, 26) }}
            </text>
            <text x="14" y="75" fill="#94a3b8" font-size="9">
              C={{ state.flags.c }} Z={{ state.flags.z }} V={{ state.flags.v }} S={{ state.flags.s }} · INTE={{ state.flags.inte }} P={{ state.flags.prio }} · AM2910: {{ state.am2910CmdSummary }}
            </text>
          </g>

          <!-- ==================== ZONE 10: 数据开关区域 (48 Toggle Switches K57–K00) ==================== -->
          <g v-for="gIdx in 6" :key="'swgrp' + gIdx">
            <!-- Group hex pill button -->
            <g class="clickable" @click.stop="promptSwitchHex(6 - gIdx)">
              <rect :x="38 + (gIdx - 1) * 228 + 178" y="772" width="40" height="19" rx="3" fill="#1e293b" stroke="#64748b" />
              <text :x="38 + (gIdx - 1) * 228 + 198" y="785" text-anchor="middle" fill="#fde047" font-size="10" font-family="monospace" font-weight="700">
                {{ hex2(state.dataSwitches[6 - gIdx]) }}
              </text>
            </g>
            <!-- 8 individual toggle switches -->
            <g
              v-for="b in 8"
              :key="'sw_' + gIdx + '_' + b"
              class="clickable"
              @click.stop="sim.toggleDataSwitch(6 - gIdx, 8 - b)"
            >
              <rect
                :x="38 + (gIdx - 1) * 228 + 7 + (b - 1) * 26"
                y="820"
                width="18"
                height="28"
                rx="2.5"
                :fill="(state.dataSwitches[6 - gIdx] >> (8 - b)) & 1 ? '#166534' : '#1e293b'"
                :stroke="(state.dataSwitches[6 - gIdx] >> (8 - b)) & 1 ? '#4ade80' : '#64748b'"
                stroke-width="1.2"
              />
              <!-- Switch Lever Thumb -->
              <rect
                :x="38 + (gIdx - 1) * 228 + 10 + (b - 1) * 26"
                :y="(state.dataSwitches[6 - gIdx] >> (8 - b)) & 1 ? 823 : 835"
                width="12"
                height="10"
                rx="1.5"
                :fill="(state.dataSwitches[6 - gIdx] >> (8 - b)) & 1 ? '#4ade80' : '#94a3b8'"
              />
              <text
                :x="38 + (gIdx - 1) * 228 + 16 + (b - 1) * 26"
                y="856"
                text-anchor="middle"
                fill="#94a3b8"
                font-size="7.2"
              >
                K{{ 6 - gIdx }}{{ 8 - b }}
              </text>
            </g>
          </g>

          <!-- ==================== INTERACTIVE HEADERS (RED PIN BANKS FOR RIBBON CABLES) ==================== -->
          <g v-for="h in BOARD_HEADERS" :key="h.id">
            <g
              class="clickable header-box"
              @click="handleHeaderClick(h, $event)"
              @mouseenter="hoveredHeaderId = h.id"
              @mouseleave="hoveredHeaderId = null"
            >
              <rect
                :x="h.x"
                :y="h.y"
                :width="h.width"
                :height="h.height"
                rx="2.5"
                :fill="pendingHeader === h.id ? '#facc15' : hoveredHeaderId === h.id ? '#ef4444' : '#b91c1c'"
                :stroke="pendingHeader && pendingHeader !== h.id && HEADER_MAP[pendingHeader]?.pinCount === h.pinCount ? '#fde047' : '#fecaca'"
                :stroke-width="pendingHeader && pendingHeader !== h.id && HEADER_MAP[pendingHeader]?.pinCount === h.pinCount ? 2.2 : 1"
              />
              <!-- Tiny gold pins inside header -->
              <rect
                v-for="pid in h.pinIds"
                :key="pid"
                :x="PIN_MAP[pid].x - 2"
                :y="PIN_MAP[pid].y - 2"
                width="4"
                height="4"
                :fill="state.pinValues[pid] === '1' ? '#4ade80' : state.pinValues[pid] === 'X' ? '#fef08a' : '#fbbf24'"
              />
              <text
                :x="h.x + h.width / 2"
                :y="h.y - 3.5"
                text-anchor="middle"
                fill="#fca5a5"
                font-size="8.2"
                font-weight="600"
              >
                {{ h.label }}
              </text>
            </g>
          </g>

          <!-- ==================== INTERACTIVE SINGLE-PIN SOCKETS (GOLD SOCKETS) ==================== -->
          <g v-for="p in singlePins" :key="p.id">
            <g
              class="clickable pin-socket"
              @click="handlePinClick(p, $event)"
              @mouseenter="hoveredPinId = p.id"
              @mouseleave="hoveredPinId = null"
            >
              <!-- Outer highlight ring on net hover or draft -->
              <circle
                v-if="pendingPin === p.id || hoveredNetSet.has(p.id) || conflictPinSet.has(p.id)"
                :cx="p.x"
                :cy="p.y"
                r="8.5"
                fill="none"
                :stroke="conflictPinSet.has(p.id) ? '#ef4444' : pendingPin === p.id ? '#fde047' : '#38bdf8'"
                stroke-width="2"
              />
              <circle
                :cx="p.x"
                :cy="p.y"
                r="5.2"
                fill="#1e293b"
                :stroke="pinFillColor(state.pinValues[p.id], p.id)"
                stroke-width="2.2"
              />
              <circle :cx="p.x" :cy="p.y" r="1.8" :fill="pinFillColor(state.pinValues[p.id], p.id)" />
              <text
                v-if="p.zone !== 'switches' && p.zone !== 'gen_led' && p.zone !== 'zif_area'"
                :x="p.x"
                :y="p.y - 7.5"
                text-anchor="middle"
                fill="#cbd5e1"
                font-size="7.5"
              >
                {{ p.label }}
              </text>
              <text
                v-else-if="p.id.startsWith('G')"
                :x="p.x"
                :y="p.y - 8"
                text-anchor="middle"
                fill="#fde047"
                font-size="8"
                font-weight="700"
              >
                {{ p.label }}
              </text>
              <text
                v-else-if="p.id.includes('_VCC') || p.id.includes('_GND') || p.id === 'GND_LUG'"
                :x="p.x"
                :y="p.y - 8"
                text-anchor="middle"
                :fill="p.dir === 'power' ? '#f87171' : '#94a3b8'"
                font-size="8"
                font-weight="700"
              >
                {{ p.label }}
              </text>
            </g>
          </g>

          <!-- ==================== RENDERED WIRES & RAINBOW RIBBON CABLES ==================== -->
          <g :opacity="wireOpacity">
            <template v-for="w in state.wires" :key="w.id">
              <!-- Single Jumper Wire -->
              <g
                v-if="w.kind === 'single' && PIN_MAP[w.fromPin] && PIN_MAP[w.toPin]"
                class="wire-item"
                @click="handleWireClick(w, $event)"
                @contextmenu="handleWireRightClick(w, $event)"
              >
                <path
                  :d="wirePath(PIN_MAP[w.fromPin].x, PIN_MAP[w.fromPin].y, PIN_MAP[w.toPin].x, PIN_MAP[w.toPin].y, w.bend ?? 0)"
                  fill="none"
                  stroke="#020617"
                  :stroke-width="selectedWireId === w.id ? 7 : 5.2"
                  stroke-linecap="round"
                  opacity="0.6"
                />
                <path
                  :d="wirePath(PIN_MAP[w.fromPin].x, PIN_MAP[w.fromPin].y, PIN_MAP[w.toPin].x, PIN_MAP[w.toPin].y, w.bend ?? 0)"
                  fill="none"
                  :stroke="conflictPinSet.has(w.fromPin) ? '#ff2a2a' : selectedWireId === w.id ? '#fde047' : w.color"
                  :stroke-width="selectedWireId === w.id ? 4.2 : 3"
                  stroke-linecap="round"
                />
                <!-- Plug caps -->
                <circle :cx="PIN_MAP[w.fromPin].x" :cy="PIN_MAP[w.fromPin].y" r="4" :fill="w.color" stroke="#0f172a" stroke-width="1" />
                <circle :cx="PIN_MAP[w.toPin].x" :cy="PIN_MAP[w.toPin].y" r="4" :fill="w.color" stroke="#0f172a" stroke-width="1" />
              </g>

              <!-- Multi-Strand Rainbow Ribbon Cable -->
              <g
                v-else-if="w.kind === 'ribbon'"
                class="wire-item"
                @click="handleWireClick(w, $event)"
                @contextmenu="handleWireRightClick(w, $event)"
              >
                <path
                  v-for="(st, si) in ribbonStrands(w)"
                  :key="si"
                  :d="st.d"
                  fill="none"
                  :stroke="selectedWireId === w.id ? '#fde047' : st.color"
                  :stroke-width="selectedWireId === w.id ? 2.6 : 2"
                  stroke-linecap="round"
                />
                <!-- Black IDC Connector Shrouds -->
                <rect
                  v-if="HEADER_MAP[w.fromHeader]"
                  :x="HEADER_MAP[w.fromHeader].x"
                  :y="HEADER_MAP[w.fromHeader].y"
                  :width="HEADER_MAP[w.fromHeader].width"
                  :height="HEADER_MAP[w.fromHeader].height"
                  rx="2"
                  fill="#0f172a"
                  fill-opacity="0.72"
                  :stroke="selectedWireId === w.id ? '#fde047' : '#e2e8f0'"
                  stroke-width="1.3"
                />
                <rect
                  v-if="HEADER_MAP[w.toHeader]"
                  :x="HEADER_MAP[w.toHeader].x"
                  :y="HEADER_MAP[w.toHeader].y"
                  :width="HEADER_MAP[w.toHeader].width"
                  :height="HEADER_MAP[w.toHeader].height"
                  rx="2"
                  fill="#0f172a"
                  fill-opacity="0.72"
                  :stroke="selectedWireId === w.id ? '#fde047' : '#e2e8f0'"
                  stroke-width="1.3"
                />
              </g>
            </template>
          </g>

          <!-- Rubber-Band Preview While Dragging/Connecting -->
          <path
            v-if="pendingPin && PIN_MAP[pendingPin]"
            :d="wirePath(PIN_MAP[pendingPin].x, PIN_MAP[pendingPin].y, cursorSvg.x, cursorSvg.y, 0)"
            fill="none"
            :stroke="wireColor"
            stroke-width="3"
            stroke-dasharray="6 4"
            pointer-events="none"
          />
          <path
            v-if="pendingHeader && HEADER_MAP[pendingHeader]"
            :d="wirePath(headerCenter(pendingHeader).x, headerCenter(pendingHeader).y, cursorSvg.x, cursorSvg.y, 0)"
            fill="none"
            stroke="#fde047"
            stroke-width="8"
            stroke-dasharray="8 4"
            opacity="0.75"
            pointer-events="none"
          />
        </svg>
      </div>
    </div>
  </div>
</template>

<style scoped>
.board-shell {
  display: flex;
  flex-direction: column;
  background: #0f172a;
  border: 1px solid #1e293b;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.2);
}

.board-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: #111827;
  border-bottom: 1px solid #1e293b;
}

.tool-group,
.color-group,
.opacity-group,
.zoom-group,
.power-quick {
  display: flex;
  align-items: center;
  gap: 5px;
}

.tool-btn {
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  color: #cbd5e1;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
}
.tool-btn:hover {
  background: #334155;
  color: #f8fafc;
}
.tool-btn.active {
  background: #2563eb;
  border-color: #60a5fa;
  color: #ffffff;
}

.mini-label {
  font-size: 11px;
  color: #94a3b8;
}

.color-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid #334155;
  cursor: pointer;
  padding: 0;
}
.color-dot.selected {
  border-color: #ffffff;
  transform: scale(1.18);
}

.opacity-slider {
  width: 66px;
  accent-color: #38bdf8;
}

.icon-btn {
  padding: 3px 8px;
  font-size: 11.5px;
  color: #e2e8f0;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 5px;
  cursor: pointer;
}
.icon-btn:hover {
  background: #334155;
}
.zoom-txt {
  font-size: 11.5px;
  color: #cbd5e1;
  min-width: 36px;
  text-align: center;
  font-family: monospace;
}

.power-quick {
  margin-left: auto;
}
.pwr-btn,
.com-btn {
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid transparent;
  cursor: pointer;
}
.pwr-btn.on {
  background: #065f46;
  border-color: #34d399;
  color: #ecfdf5;
}
.pwr-btn.off {
  background: #7f1d1d;
  border-color: #f87171;
  color: #fef2f2;
}
.com-btn.on {
  background: #1e3a8a;
  border-color: #60a5fa;
  color: #eff6ff;
}
.com-btn.off {
  background: #334155;
  border-color: #64748b;
  color: #cbd5e1;
}

.alarm-bar {
  padding: 7px 14px;
  background: #7f1d1d;
  color: #fef2f2;
  font-size: 12.5px;
  font-weight: 700;
  border-bottom: 1px solid #ef4444;
}

.status-strip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 5px 12px;
  background: #0b1120;
  border-bottom: 1px solid #1e293b;
  font-size: 12px;
  color: #cbd5e1;
  min-height: 28px;
}
.draft-hint {
  color: #fde047;
}
.hover-info {
  color: #38bdf8;
}
.hover-muted {
  color: #94a3b8;
  font-size: 11.5px;
}
.wire-count {
  font-family: monospace;
  font-size: 11.5px;
  color: #94a3b8;
  white-space: nowrap;
}
.inline-del {
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 4px;
  border: 1px solid #f87171;
  background: #991b1b;
  color: #fff;
  cursor: pointer;
  font-size: 11px;
}

.pcb-viewport {
  position: relative;
  width: 100%;
  min-height: 540px;
  max-height: 76vh;
  overflow: hidden;
  background: radial-gradient(circle at 50% 50%, #1e293b 0%, #090d16 100%);
  user-select: none;
}
.pcb-viewport.tool-pan {
  cursor: grab;
}
.pcb-viewport.panning {
  cursor: grabbing;
}

.pcb-stage {
  width: 100%;
  transform-origin: center center;
  transition: transform 0.04s linear;
}

.pcb-svg {
  width: 100%;
  height: auto;
  display: block;
}

.clickable {
  cursor: pointer;
}
.wire-item {
  cursor: pointer;
}
.wire-item:hover path {
  filter: drop-shadow(0 0 4px #fde047);
}
</style>

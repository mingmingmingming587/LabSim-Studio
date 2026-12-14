<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import type { ModuleId } from '../core/catalog'
import { calcCrc8, hexToBytes, toHexByte } from '../core/protocol'
import type { BenchSnapshot, FTableSimulator, ProtocolLogEntry } from '../core/simulator'
import { resolveSourceForFrame, type SourceJumpRequest } from '../core/sourceCatalog'
import type { UnifiedBenchController } from '../../ftable-shared/unifiedBench'
import type { UnifiedModuleId } from '../../ftable-shared/unifiedCatalog'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
}>()

const emit = defineEmits<{
  (e: 'inspect-source', req: SourceJumpRequest): void
}>()

const bench = inject<UnifiedBenchController | null>('ftableUnifiedBench', null)
const filterDir = ref<'ALL' | 'TX' | 'RX' | 'UPLOAD' | 'ERR'>('ALL')
const selectedLogId = ref<number | null>(null)
const customHex = ref('FE 1F 0A 0F 00 00 00 00 00 00 03 01 0C 17 01 00 4F FF')
const sendFeedback = ref('')

const filteredLogs = computed(() => {
  if (filterDir.value === 'ALL') return props.state.protocolLogs
  return props.state.protocolLogs.filter((l) => l.direction === filterDir.value)
})

const inspectedEntry = computed<ProtocolLogEntry | null>(() => {
  if (selectedLogId.value !== null) {
    const found = props.state.protocolLogs.find((l) => l.id === selectedLogId.value)
    if (found) return found
  }
  return props.state.protocolLogs.find((l) => l.segments) ?? null
})

const inspectedSourceJump = computed<SourceJumpRequest | null>(() => {
  const frame = inspectedEntry.value?.frame
  if (!frame) return null
  const liveAddrs: Partial<Record<ModuleId, readonly number[]>> = {}
  for (const [id, rt] of Object.entries(props.state.modules)) {
    liveAddrs[id as ModuleId] = rt.firmwareConfig.rs485Addr
  }
  return resolveSourceForFrame(frame, liveAddrs)
})

const inspectedBox2Target = computed<UnifiedModuleId | null>(() => {
  if (!bench) return null
  const frame = inspectedEntry.value?.frame
  if (!frame) return null
  const devAddr = frame.localId[2] !== 0 ? frame.localId : frame.targetId
  if (devAddr[2] !== 0x02) return null
  if (devAddr[3] === 0x0b) return 'stm32Actuator'
  if (devAddr[3] === 0x05) return 'stm32Io'
  if (devAddr[3] === 0x04) return 'stm32Switch'
  if (devAddr[3] === 0x02) return 'stm32Detect'
  if (devAddr[3] === 0x01) return 'stm32Env'
  return null
})

function fixCustomCrc() {
  const bytes = hexToBytes(customHex.value)
  if (!bytes || bytes.length < 17) {
    sendFeedback.value = '帧长不足 17 字节，无法重算 CRC8'
    return
  }
  const body = bytes.slice(1, bytes.length - 2)
  const crc = calcCrc8(body)
  bytes[bytes.length - 2] = crc
  customHex.value = bytes.map((b) => toHexByte(b)).join(' ')
  sendFeedback.value = `已根据附录 A Dallas/Maxim CRC8 重算校验码：0x${toHexByte(crc)}`
}

function sendManualFrame() {
  const res = props.sim.sendRawHex(customHex.value)
  sendFeedback.value = res.message
}

function loadEntryToEditor(entry: ProtocolLogEntry) {
  selectedLogId.value = entry.id
  if (entry.hex) customHex.value = entry.hex
}

function clearLogs() {
  props.state.protocolLogs = []
  selectedLogId.value = null
}
</script>

<template>
  <div class="analyzer-wrap">
    <!-- 选中帧的逐字节协议结构拆解 -->
    <div class="inspector-box">
      <div class="section-head">
        <h3>泛太协议逐字节拆解（FE ··· CRC8 ··· FF）</h3>
        <div class="inspector-head-actions">
          <span v-if="inspectedEntry" class="pill-tag">{{ inspectedEntry.direction }} · {{ inspectedEntry.cmdName }}</span>
          <button
            v-if="inspectedSourceJump"
            type="button"
            class="btn-primary mini-jump-btn"
            @click="emit('inspect-source', inspectedSourceJump!)"
          >
            🔍 查看实板源码 ({{ inspectedSourceJump.funcName }}())
          </button>
          <button
            v-else-if="inspectedBox2Target && bench"
            type="button"
            class="btn-primary mini-jump-btn"
            @click="bench.openCourseFlasherFor(inspectedBox2Target, 'real')"
          >
            🔍 跳转 2号箱实板源码 ({{ inspectedBox2Target }})
          </button>
        </div>
      </div>
      <div v-if="inspectedEntry && inspectedEntry.segments" class="segments-grid">
        <div
          v-for="(seg, idx) in inspectedEntry.segments"
          :key="idx"
          class="seg-card"
          :class="'tone-' + seg.tone"
        >
          <span class="seg-label">{{ seg.label }}</span>
          <code class="seg-hex">{{ seg.bytesHex || '—' }}</code>
          <small class="seg-desc">{{ seg.meaning }}</small>
        </div>
      </div>
      <p v-else class="muted-tip">在上位机中触发任意操作，或点击下方任意一条协议帧，即可查看完整字段拆解与 CRC8 校验详情。</p>
    </div>

    <!-- 手动 HEX 协议调试器 -->
    <div class="manual-sender">
      <div class="section-head">
        <h3>手动十六进制报文调试（支持自由改字节与 CRC8 破坏测试）</h3>
      </div>
      <div class="hex-input-row">
        <input
          v-model="customHex"
          type="text"
          class="mono-input"
          placeholder="输入 FE 1F ... FF 格式十六进制帧"
        />
        <button type="button" class="btn-outline" @click="fixCustomCrc">重算 CRC8</button>
        <button type="button" class="btn-primary" @click="sendManualFrame">发送帧</button>
      </div>
      <div v-if="sendFeedback" class="feedback-line">{{ sendFeedback }}</div>
    </div>

    <!-- 实时收发报文流水 -->
    <div class="log-panel">
      <div class="section-head">
        <div class="filter-pills">
          <button
            v-for="f in (['ALL', 'TX', 'RX', 'UPLOAD', 'ERR'] as const)"
            :key="f"
            type="button"
            :class="{ active: filterDir === f }"
            @click="filterDir = f"
          >{{ f === 'ALL' ? '全部' : f }}</button>
        </div>
        <button type="button" class="btn-ghost" @click="clearLogs">清空报文</button>
      </div>

      <div class="log-list">
        <div v-if="!filteredLogs.length" class="empty-tip">暂无串口协议记录</div>
        <button
          v-for="item in filteredLogs"
          :key="item.id"
          type="button"
          class="log-row"
          :class="[item.direction.toLowerCase(), { selected: inspectedEntry?.id === item.id }]"
          @click="loadEntryToEditor(item)"
        >
          <div class="log-row-top">
            <span class="dir-tag" :class="item.direction.toLowerCase()">{{ item.direction }}</span>
            <strong class="log-cmd">{{ item.cmdName }}</strong>
            <span class="log-time">{{ item.timestamp }}</span>
          </div>
          <code v-if="item.hex" class="log-hex">{{ item.hex }}</code>
          <div class="log-summary">{{ item.summary }}</div>
        </button>
      </div>
    </div>
  </div>
</template>

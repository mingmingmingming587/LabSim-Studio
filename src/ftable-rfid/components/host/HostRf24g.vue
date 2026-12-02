<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { bytesToHex, hexToBytes, uint16ToBytes } from '../../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../../core/simulator'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)

// 阅读器参数（1 基速率/功率，信道 0~60）
const readerIdHex = ref(bytesToHex(props.state.rf24gReaderId))
const readerCh = ref(props.state.rf24gReaderChannel)
const readerRate = ref(props.state.rf24gReaderRate)
const readerPwr = ref(props.state.rf24gReaderPower)

// 标签参数
const targetTagIdHex = ref(bytesToHex(props.state.rf24gTagId))
const newTagIdHex = ref(bytesToHex(props.state.rf24gTagId))
const tagCh = ref(props.state.rf24gTagChannel)
const tagRate = ref(props.state.rf24gTagRate)
const tagPwr = ref(props.state.rf24gTagPower)

watch(
  () => [
    props.state.rf24gReaderChannel,
    props.state.rf24gReaderRate,
    props.state.rf24gReaderPower,
    props.state.rf24gTagChannel,
    props.state.rf24gTagRate,
    props.state.rf24gTagPower,
    bytesToHex(props.state.rf24gTagId),
  ],
  () => {
    readerCh.value = props.state.rf24gReaderChannel
    readerRate.value = props.state.rf24gReaderRate
    readerPwr.value = props.state.rf24gReaderPower
    tagCh.value = props.state.rf24gTagChannel
    tagRate.value = props.state.rf24gTagRate
    tagPwr.value = props.state.rf24gTagPower
    targetTagIdHex.value = bytesToHex(props.state.rf24gTagId)
    newTagIdHex.value = bytesToHex(props.state.rf24gTagId)
  },
)

// EEPROM 读写
const eepromAddrHex = ref('FB00')
const eepromLen = ref(4)
const eepromWriteHex = ref('43 46 20 26')
const eepromReadHex = ref('')

const eepromPreview = computed(() => {
  const bytes: number[] = []
  for (let i = 0; i < 16; i++) bytes.push(props.state.rf24gTagEeprom[0xfb00 + i] ?? 0)
  return bytesToHex(bytes)
})

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdTest() {
  applyRes(props.sim.sendCommand('rf24gReader', 0x0c, 0x17, [0x00]))
}
function cmdReadReader() {
  const res = props.sim.sendCommand('rf24gReader', 0x0c, 0x45, [0x00])
  applyRes(res)
  if (res.ok) {
    readerIdHex.value = bytesToHex(props.state.rf24gReaderId)
    readerCh.value = props.state.rf24gReaderChannel
    readerRate.value = props.state.rf24gReaderRate
    readerPwr.value = props.state.rf24gReaderPower
  }
}
function cmdSetReader() {
  const id = hexToBytes(readerIdHex.value)
  if (!id || id.length !== 4) {
    applyRes({ ok: false, message: '阅读器 ID 须为 4 字节 HEX（如 81 12 13 14）' })
    return
  }
  applyRes(props.sim.sendCommand('rf24gReader', 0x0c, 0x43, [...id, readerCh.value, readerRate.value, readerPwr.value]))
}
function cmdRebootReader() {
  applyRes(props.sim.sendCommand('rf24gReader', 0x0c, 0x47, [0x00]))
}

function cmdSearchTags() {
  const res = props.sim.sendCommand('rf24gReader', 0x0c, 0x4d, [0x00], { forward: true })
  applyRes(res)
  if (res.ok && typeof res.data?.tagIdHex === 'string') {
    targetTagIdHex.value = res.data.tagIdHex
    newTagIdHex.value = res.data.tagIdHex
  }
}
function getTagIdBytes(): number[] | null {
  const id = hexToBytes(targetTagIdHex.value)
  if (!id || id.length !== 4) {
    applyRes({ ok: false, message: '请先搜索或填入 4 字节标签 ID（如 82 22 23 24）' })
    return null
  }
  return id
}
function cmdReadTagParam() {
  const id = getTagIdBytes()
  if (!id) return
  const res = props.sim.sendCommand('rf24gReader', 0x0c, 0x4b, id, { forward: true })
  applyRes(res)
  if (res.ok) {
    tagCh.value = props.state.rf24gTagChannel
    tagRate.value = props.state.rf24gTagRate
    tagPwr.value = props.state.rf24gTagPower
  }
}
function cmdSetTagParam() {
  const oldId = getTagIdBytes()
  const newId = hexToBytes(newTagIdHex.value)
  if (!oldId || !newId || newId.length !== 4) {
    applyRes({ ok: false, message: '新标签 ID 须为 4 字节 HEX（如 82 21 22 23）' })
    return
  }
  const res = props.sim.sendCommand('rf24gReader', 0x0c, 0x49, [...oldId, ...newId, tagCh.value, tagRate.value, tagPwr.value], { forward: true })
  applyRes(res)
  if (res.ok) targetTagIdHex.value = bytesToHex(props.state.rf24gTagId)
}
function cmdRebootTag() {
  const id = getTagIdBytes()
  if (!id) return
  applyRes(props.sim.sendCommand('rf24gReader', 0x0c, 0x55, id, { forward: true }))
}
function cmdWriteEeprom() {
  const id = getTagIdBytes()
  if (!id) return
  const addr = Number.parseInt(eepromAddrHex.value, 16)
  const data = hexToBytes(eepromWriteHex.value)
  if (Number.isNaN(addr) || !data || data.length === 0) {
    applyRes({ ok: false, message: '地址或写入 HEX 数据格式无效' })
    return
  }
  applyRes(
    props.sim.sendCommand('rf24gReader', 0x0c, 0x53, [...id, ...uint16ToBytes(addr), data.length, ...data], { forward: true }),
  )
}
function cmdReadEeprom() {
  const id = getTagIdBytes()
  if (!id) return
  const addr = Number.parseInt(eepromAddrHex.value, 16)
  if (Number.isNaN(addr)) return
  const res = props.sim.sendCommand('rf24gReader', 0x0c, 0x51, [...id, ...uint16ToBytes(addr), eepromLen.value], { forward: true })
  applyRes(res)
  if (res.ok && typeof res.data?.readHex === 'string') eepromReadHex.value = res.data.readHex
}
function cmdControlLed(on: boolean) {
  const id = getTagIdBytes()
  if (!id) return
  applyRes(
    props.sim.sendCommand('rf24gReader', 0x06, 0x31, [...id, 0x01, on ? 0x01 : 0x00, 0, 0, 0, 0, 0, 0, 0, 0], { forward: true }),
  )
}
function cmdControlBuzzer(on: boolean) {
  const id = getTagIdBytes()
  if (!id) return
  applyRes(
    props.sim.sendCommand('rf24gReader', 0x06, 0x2d, [...id, on ? 0x01 : 0x00, 0, 0, 0, 0, 0, 0, 0, 0], { forward: true }),
  )
}
</script>

<template>
  <div class="host-body">
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdTest">串口测试 (0C 17)</button>
      <button type="button" class="btn-primary" @click="cmdSearchTags">搜索 2.4G 标签 (0C 4D)</button>
      <span
        class="antenna-pill"
        :class="{
          on:
            state.rf24gReaderChannel === state.rf24gTagChannel &&
            state.rf24gReaderRate === state.rf24gTagRate &&
            sim.isModulePowered('rf24gTag'),
        }"
      >
        阅读器 CH{{ state.rf24gReaderChannel }}/R{{ state.rf24gReaderRate }} ↔ 标签 CH{{ state.rf24gTagChannel }}/R{{ state.rf24gTagRate }}
      </span>
    </div>

    <!-- 4.1 阅读器参数 -->
    <div v-if="expId === 'rf24g-1'" class="panel-card">
      <h4>实验 4.1 · 2.4G 有源阅读器参数读写与重启</h4>
      <div class="form-grid-2">
        <label>阅读器无线 ID (4B HEX)<input v-model="readerIdHex" type="text" class="mono-input" /></label>
        <label>无线通信信道 (0~60，默认 55)<input v-model.number="readerCh" type="number" min="0" max="60" /></label>
        <label>空中速率（实板 1~3）
          <select v-model.number="readerRate">
            <option :value="1">01 · 250 kbps</option>
            <option :value="2">02 · 1 Mbps</option>
            <option :value="3">03 · 2 Mbps</option>
          </select>
        </label>
        <label>发射功率档位（实板 1~4）
          <select v-model.number="readerPwr">
            <option :value="1">01 · 0 dBm</option>
            <option :value="2">02 · -6 dBm</option>
            <option :value="3">03 · -12 dBm</option>
            <option :value="4">04 · -18 dBm</option>
          </select>
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdReadReader">参数读取 (0C 45)</button>
        <button type="button" class="btn-primary" @click="cmdSetReader">参数设置 (0C 43)</button>
        <button type="button" class="btn-warn" @click="cmdRebootReader">阅读器重启 (0C 47)</button>
      </div>
    </div>

    <!-- 4.2 标签参数 -->
    <div v-else-if="expId === 'rf24g-2'" class="panel-card">
      <h4>实验 4.2 · 2.4G 有源标签无线搜索与参数配置（0x0B 转发）</h4>
      <div class="form-grid-2">
        <label>当前目标标签 ID<input v-model="targetTagIdHex" type="text" class="mono-input" /></label>
        <label>修改后新标签 ID<input v-model="newTagIdHex" type="text" class="mono-input" /></label>
        <label>标签无线信道 (0~60)<input v-model.number="tagCh" type="number" min="0" max="60" /></label>
        <label>标签空中速率（须与阅读器一致）
          <select v-model.number="tagRate">
            <option :value="1">01 · 250 kbps</option>
            <option :value="2">02 · 1 Mbps</option>
            <option :value="3">03 · 2 Mbps</option>
          </select>
        </label>
        <label>标签发射功率档位（实板 1~4）
          <select v-model.number="tagPwr">
            <option :value="1">01 · 0 dBm</option>
            <option :value="2">02 · -6 dBm</option>
            <option :value="3">03 · -12 dBm</option>
            <option :value="4">04 · -18 dBm</option>
          </select>
        </label>
      </div>
      <div v-if="state.rf24gDiscoveredTags.length" class="result-strip ok">
        <span>已发现在线标签：</span>
        <code>{{ state.rf24gDiscoveredTags[0].idHex }}</code>
        <span> · 电池电压 {{ state.rf24gDiscoveredTags[0].voltageV.toFixed(2) }} V</span>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdReadTagParam">读取标签参数 (0C 4B)</button>
        <button type="button" class="btn-primary" @click="cmdSetTagParam">设置标签参数 (0C 49)</button>
        <button type="button" class="btn-warn" @click="cmdRebootTag">重启标签 (0C 55)</button>
      </div>
    </div>

    <!-- 4.3 存储区读写 -->
    <div v-else-if="expId === 'rf24g-3'" class="panel-card">
      <h4>实验 4.3 · 2.4G 有源标签 EEPROM 远程读写</h4>
      <div class="form-grid-3">
        <label>标签 ID<input v-model="targetTagIdHex" type="text" class="mono-input" /></label>
        <label>起始地址 (HEX)<input v-model="eepromAddrHex" type="text" class="mono-input" /></label>
        <label>读取字节数<input v-model.number="eepromLen" type="number" min="1" max="16" /></label>
      </div>
      <div class="form-row">
        <label>待写入数据 (HEX)<input v-model="eepromWriteHex" type="text" class="mono-input" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdWriteEeprom">写入存储区 (0C 53)</button>
        <button type="button" class="btn-outline" @click="cmdReadEeprom">读取存储区 (0C 51)</button>
      </div>
      <div v-if="eepromReadHex" class="result-strip ok"><span>无线读回数据：</span><code>{{ eepromReadHex }}</code></div>
      <div class="mem-card">
        <div class="mem-head"><span>有源标签 EEPROM 0xFB00~0xFB0F 实时镜像</span></div>
        <code class="mono-block">{{ eepromPreview }}</code>
      </div>
    </div>

    <!-- 4.4 有源标签声光远程控制 -->
    <div v-else-if="expId === 'rf24g-4'" class="panel-card scenario-card">
      <h4>实验 4.4 · 2.4G 有源标签远程寻物声光控制</h4>
      <div class="scenario-stage tag-control-stage">
        <div class="tag-telemetry-box">
          <div class="telemetry-lamp" :class="{ lit: state.rf24gTagLedOn }">
            <span>💡</span>
            <strong>板载 LED：{{ state.rf24gTagLedOn ? '点亮中' : '熄灭' }}</strong>
          </div>
          <div class="telemetry-lamp" :class="{ buzz: state.rf24gTagBuzzerOn }">
            <span>🔊</span>
            <strong>板载蜂鸣器：{{ state.rf24gTagBuzzerOn ? '鸣响中' : '静音' }}</strong>
          </div>
        </div>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdControlLed(true)">LED 开 (06 31)</button>
        <button type="button" class="btn-outline" @click="cmdControlLed(false)">LED 关</button>
        <button type="button" class="btn-warn" @click="cmdControlBuzzer(true)">蜂鸣器开 (06 2D)</button>
        <button type="button" class="btn-outline" @click="cmdControlBuzzer(false)">蜂鸣器关</button>
      </div>
    </div>

    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

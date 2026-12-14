<script setup lang="ts">
import { computed, ref } from 'vue'
import { bytesToHex, hexToBytes, uint32ToBytes } from '../../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../../core/simulator'
import CrossBoxGateControls from '../../../ftable-shared/CrossBoxGateControls.vue'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)

// 14443A（实板 protocal.c 以扇区号 0~15 + 相对块号 0~3 寻址，Key B 认证）
const m1Uid = ref('')
const m1Type = ref('')
const m1Sector = ref(1)
const m1BlockInSector = ref(1) // 扇区1 块1 -> 绝对块 #5
const m1KeyHex = ref('FF FF FF FF FF FF')
const m1WriteHex = ref('01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F 10')
const m1ReadHex = ref('')

// 15693
const invUids = ref<string[]>([])
const target15693Uid = ref('')
const info15693 = ref('')
const useAddressMode = ref(true)
const isoStartBlk = ref(6)
const isoBlkCount = ref(2)
const isoWriteHex = ref('01 01 01 01 02 02 02 02')
const isoReadHex = ref('')
const afiHex = ref('23')
const dsfidHex = ref('22')

// 2.7 停车收费
const topupYuan = ref(50)
const plateInput = ref('冀R·2026A')
const walletBalanceYuan = ref<string>('—')

const activeM1 = computed(() => {
  for (const id of props.state.hfPresentIds) {
    const c = props.state.hfM1Cards.find((x) => x.id === id)
    if (c) return c
  }
  return null
})

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdTest() {
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0x17, [0x00]))
}
function cmdAnt(on: boolean) {
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0x19, [on ? 0x01 : 0x00]))
}
function cmdSetProto(proto: '14443A' | '15693') {
  // 实板 protocal.c：0x01 = ISO15693，0x02 = ISO14443A
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0x99, [proto === '15693' ? 0x01 : 0x02]))
}

// 14443A
function cmd14443Req() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xb9, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.cardType === 'string') m1Type.value = res.data.cardType
}
function cmd14443Anticoll() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xbb, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.uid === 'string') m1Uid.value = res.data.uid
}
function cmd14443Select() {
  const uid = hexToBytes(m1Uid.value)
  if (!uid || uid.length !== 4) {
    applyRes({ ok: false, message: '请先防碰撞读卡获取 4 字节 UID' })
    return
  }
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xbd, uid))
}
function cmd14443Halt() {
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xc1, [0x00]))
}
function cmd14443Activate() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xd3, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.uid === 'string') m1Uid.value = res.data.uid
}
function cmd14443Auth() {
  const key = hexToBytes(m1KeyHex.value)
  const uid = hexToBytes(m1Uid.value)
  if (!key || key.length !== 6) {
    applyRes({ ok: false, message: '密钥必须为 6 字节 HEX（默认 FF FF FF FF FF FF）' })
    return
  }
  if (!uid || uid.length !== 4) {
    applyRes({ ok: false, message: '请先点击【激活】获取 4 字节 UID' })
    return
  }
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xc3, [m1Sector.value, m1BlockInSector.value, ...key, ...uid]))
}
function cmd14443Read() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xc7, [m1Sector.value, m1BlockInSector.value, 0x10])
  applyRes(res)
  if (res.ok && typeof res.data?.blockHex === 'string') m1ReadHex.value = res.data.blockHex
}
function cmd14443Write() {
  const data = hexToBytes(m1WriteHex.value)
  if (!data || data.length !== 16) {
    applyRes({ ok: false, message: 'M1 块数据必须为 16 字节 HEX' })
    return
  }
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xc5, [m1Sector.value, m1BlockInSector.value, 0x10, ...data]))
}

// 15693
function cmd15693Inventory() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0x9b, [0x00])
  applyRes(res)
  if (res.ok && Array.isArray(res.data?.uids)) {
    invUids.value = res.data.uids as string[]
    if (invUids.value.length && !invUids.value.includes(target15693Uid.value)) {
      target15693Uid.value = invUids.value[0]
    }
  }
}
function get15693UidBytes(): number[] | null {
  const b = hexToBytes(target15693Uid.value)
  if (!b || b.length !== 8) {
    applyRes({ ok: false, message: '请先点击【卡清点】选择 8 字节 UID' })
    return null
  }
  return b
}
function cmd15693Info() {
  const uid = get15693UidBytes()
  if (!uid) return
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xa5, uid)
  applyRes(res)
  if (res.ok && res.data) {
    info15693.value = `DSFID=0x${res.data.dsfid} | AFI=0x${res.data.afi} | 28 块 × 4 字节`
  }
}
function cmd15693Quiet() {
  const uid = get15693UidBytes()
  if (!uid) return
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0x9d, uid))
}
function cmd15693Select(select: boolean) {
  const uid = get15693UidBytes()
  if (!uid) return
  applyRes(props.sim.sendCommand('hf1356m', 0x0c, select ? 0xa1 : 0xa3, uid))
}
function cmd15693Write() {
  const data = hexToBytes(isoWriteHex.value)
  if (!data || data.length < isoBlkCount.value * 4) {
    applyRes({ ok: false, message: `写入数据不足 ${isoBlkCount.value * 4} 字节` })
    return
  }
  const sliced = data.slice(0, isoBlkCount.value * 4)
  if (useAddressMode.value) {
    const uid = get15693UidBytes()
    if (!uid) return
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xa7, [isoStartBlk.value, isoBlkCount.value, 0x04, ...sliced, ...uid]))
  } else {
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xab, [isoStartBlk.value, isoBlkCount.value, 0x04, ...sliced]))
  }
}
function cmd15693Read() {
  let res
  if (useAddressMode.value) {
    const uid = get15693UidBytes()
    if (!uid) return
    res = props.sim.sendCommand('hf1356m', 0x0c, 0xa9, [isoStartBlk.value, isoBlkCount.value, 0x04, ...uid])
  } else {
    res = props.sim.sendCommand('hf1356m', 0x0c, 0xad, [isoStartBlk.value, isoBlkCount.value, 0x04])
  }
  applyRes(res)
  if (res.ok && typeof res.data?.readHex === 'string') isoReadHex.value = res.data.readHex
}
function cmd15693WriteAfi() {
  const val = Number.parseInt(afiHex.value, 16)
  if (Number.isNaN(val)) return
  if (useAddressMode.value) {
    const uid = get15693UidBytes()
    if (!uid) return
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xb1, [...uid, val & 0xff]))
  } else {
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xb3, [val & 0xff]))
  }
}
function cmd15693WriteDsfid() {
  const val = Number.parseInt(dsfidHex.value, 16)
  if (Number.isNaN(val)) return
  if (useAddressMode.value) {
    const uid = get15693UidBytes()
    if (!uid) return
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xb5, [...uid, val & 0xff]))
  } else {
    applyRes(props.sim.sendCommand('hf1356m', 0x0c, 0xb7, [val & 0xff]))
  }
}

// 2.7 停车收费系统
function cmdWalletInit() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xc9, uint32ToBytes(0))
  applyRes(res)
  if (res.ok) walletBalanceYuan.value = '0.00'
}
function cmdWalletTopup() {
  const fen = Math.round(topupYuan.value * 100)
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xcb, uint32ToBytes(fen))
  applyRes(res)
  if (res.ok && typeof res.data?.balanceFen === 'number') {
    walletBalanceYuan.value = (res.data.balanceFen / 100).toFixed(2)
  }
}
function cmdWalletQuery() {
  const res = props.sim.sendCommand('hf1356m', 0x0c, 0xcd, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.balanceFen === 'number') {
    walletBalanceYuan.value = (res.data.balanceFen / 100).toFixed(2)
  }
}
function cmdParkEnter() {
  const q = props.sim.sendCommand('hf1356m', 0x0c, 0xcd, [0x00])
  if (!q.ok || typeof q.data?.uid !== 'string') {
    applyRes(q)
    return
  }
  const uid = q.data.uid
  const gate = props.sim.triggerStepperGate(true, '2.7停车场入场')
  if (!gate.ok) {
    props.state.hfParkingBarrier = 'closed'
    applyRes({ ok: false, message: `扣卡校验通过，但无法抬杆：${gate.message}` })
    return
  }
  props.state.hfParkingActive[uid] = { plate: plateInput.value.trim() || '京A·00001', enterAt: Date.now() }
  props.state.hfParkingBarrier = 'open'
  const balYuan = typeof q.data?.balanceFen === 'number' ? Math.floor(q.data.balanceFen / 100) : 0
  props.sim.syncDisplayFeedback({
    digits: [Math.min(9, Math.floor(balYuan / 10)), balYuan % 10],
    oledText: `IN ${plateInput.value.slice(-5) || 'OK'}`,
  })
  applyRes({ ok: true, message: `车辆 ${plateInput.value} [UID ${uid}] 入场成功，${gate.message}` })
}
function cmdParkExit() {
  const q = props.sim.sendCommand('hf1356m', 0x0c, 0xcd, [0x00])
  if (!q.ok || typeof q.data?.uid !== 'string') {
    applyRes(q)
    return
  }
  const uid = q.data.uid
  const sess = props.state.hfParkingActive[uid]
  if (!sess) {
    applyRes({ ok: false, message: `该卡 [UID ${uid}] 无在场停车记录，请先刷卡入场！` })
    return
  }
  const rate = props.state.modules.hf1356m.firmwareConfig.extras.PARKING_RATE_PER_MIN ?? 2
  const elapsedMin = Math.max(1, Math.ceil((Date.now() - sess.enterAt) / 10000)) // 演示加速：10秒计1分钟
  const feeFen = elapsedMin * rate * 100
  const payRes = props.sim.sendCommand('hf1356m', 0x0c, 0xd1, uint32ToBytes(feeFen))
  if (!payRes.ok || typeof payRes.data?.balanceFen !== 'number') {
    applyRes(payRes)
    return
  }
  delete props.state.hfParkingActive[uid]
  props.state.hfLastFeeYuan = feeFen / 100
  walletBalanceYuan.value = (payRes.data.balanceFen / 100).toFixed(2)
  const gate = props.sim.triggerStepperGate(true, '2.7停车场出场')
  props.state.hfParkingBarrier = gate.ok ? 'open' : 'closed'
  const remYuan = Math.floor(payRes.data.balanceFen / 100)
  props.sim.syncDisplayFeedback({
    digits: [Math.min(9, Math.floor(remYuan / 10)), remYuan % 10],
    oledText: `FEE Y${(feeFen / 100).toFixed(0)} OK`,
  })
  applyRes({
    ok: gate.ok,
    message: gate.ok
      ? `扣费 ¥${(feeFen / 100).toFixed(2)}（余额 ¥${walletBalanceYuan.value}），${gate.message}`
      : `扣费成功（余额 ¥${walletBalanceYuan.value}），但抬杆失败：${gate.message}`,
  })
}
</script>

<template>
  <div class="host-body">
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdTest">串口测试 (0C 17)</button>
      <button type="button" class="btn-primary" @click="cmdAnt(true)">天线开 (0C 19)</button>
      <button type="button" class="btn-outline" @click="cmdAnt(false)">天线关</button>
      <button type="button" class="btn-outline" :class="{ active: state.hfProtocol === '14443A' }" @click="cmdSetProto('14443A')">14443A 协议</button>
      <button type="button" class="btn-outline" :class="{ active: state.hfProtocol === '15693' }" @click="cmdSetProto('15693')">15693 协议</button>
    </div>

    <!-- 2.1 -->
    <div v-if="expId === 'hf-1'" class="panel-card">
      <h4>实验 2.1 · CLRC632 高频串口、天线与双协议切换</h4>
      <div class="kv-grid">
        <div><span>模块 RS485 地址</span><code>{{ bytesToHex(state.modules.hf1356m.firmwareConfig.rs485Addr) }}</code></div>
        <div><span>射频场状态</span><strong>{{ state.modules.hf1356m.antennaOn ? '13.56 MHz 已开' : '已关' }}</strong></div>
        <div><span>当前激活协议</span><strong>ISO {{ state.hfProtocol }}</strong></div>
      </div>
    </div>

    <!-- 2.2 14443A 激活与休眠 -->
    <div v-else-if="expId === 'hf-2'" class="panel-card">
      <h4>实验 2.2 · ISO14443A 状态机（寻卡 → 防碰撞 → 选中 → 休眠）</h4>
      <div class="state-pipeline">
        <span :class="{ lit: Boolean(m1Type) }">① 寻卡类型 ({{ m1Type || '—' }})</span>
        <span>→</span>
        <span :class="{ lit: Boolean(m1Uid) }">② 防碰撞 UID ({{ m1Uid || '—' }})</span>
        <span>→</span>
        <span :class="{ lit: activeM1?.selected }">③ 选中 ACTIVE</span>
        <span>→</span>
        <span :class="{ warn: activeM1?.halted }">④ 休眠 HALT</span>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmd14443Req">1. 寻卡类型 (0C B9)</button>
        <button type="button" class="btn-outline" @click="cmd14443Anticoll">2. 防碰撞读卡 (0C BB)</button>
        <button type="button" class="btn-primary" @click="cmd14443Select">3. 选中 (0C BD)</button>
        <button type="button" class="btn-warn" @click="cmd14443Halt">4. 休眠 (0C C1)</button>
      </div>
    </div>

    <!-- 2.3 14443A 密钥认证与块读写 -->
    <div v-else-if="expId === 'hf-3'" class="panel-card">
      <h4>实验 2.3 · Mifare S50 密钥验证与 16 字节块读写</h4>
      <div class="form-grid-3">
        <label>扇区号 (0~15)
          <input v-model.number="m1Sector" type="number" min="0" max="15" />
        </label>
        <label>块号 (0~3 · 绝对块 #{{ m1Sector * 4 + m1BlockInSector }})
          <input v-model.number="m1BlockInSector" type="number" min="0" max="3" />
        </label>
        <label>6 字节密钥 Key B (HEX)
          <input v-model="m1KeyHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="form-row">
        <label>16 字节写入数据 (HEX)
          <input v-model="m1WriteHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmd14443Activate">1. 激活 (0C D3)</button>
        <button type="button" class="btn-primary" @click="cmd14443Auth">2. 密钥认证 (0C C3)</button>
        <button type="button" class="btn-primary" @click="cmd14443Write">3. 写块 (0C C5)</button>
        <button type="button" class="btn-outline" @click="cmd14443Read">4. 读块 (0C C7)</button>
      </div>
      <div class="result-strip" v-if="m1Uid"><span>激活 UID：</span><code>{{ m1Uid }}</code><span> | 已认证扇区：{{ activeM1?.authedSector ?? '未认证' }}</span></div>
      <div class="result-strip ok" v-if="m1ReadHex"><span>读回 16B 数据：</span><code>{{ m1ReadHex }}</code></div>
    </div>

    <!-- 2.4 / 2.5 / 2.6 ISO15693 全系列 -->
    <div v-else-if="expId === 'hf-4' || expId === 'hf-5' || expId === 'hf-6'" class="panel-card">
      <h4>{{ expId === 'hf-4' ? '实验 2.4 · 15693 多卡清点、静默与系统信息' : expId === 'hf-5' ? '实验 2.5 · 15693 选中模式与地址模式读写块' : '实验 2.6 · 15693 写 AFI 与 DSFID' }}</h4>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmd15693Inventory">卡清点 (0C 9B)</button>
        <button type="button" class="btn-outline" @click="cmd15693Info">获取卡信息 (0C A5)</button>
        <button v-if="expId === 'hf-4'" type="button" class="btn-warn" @click="cmd15693Quiet">卡静默 (0C 9D)</button>
        <template v-else>
          <button type="button" class="btn-outline" @click="cmd15693Select(true)">选中 (0C A1)</button>
          <button type="button" class="btn-outline" @click="cmd15693Select(false)">退出选中 (0C A3)</button>
        </template>
      </div>
      <div class="form-row">
        <label>目标 15693 标签 UID（清点发现 {{ invUids.length }} 张）
          <select v-model="target15693Uid">
            <option v-if="!invUids.length" value="">— 请先点击【卡清点】—</option>
            <option v-for="u in invUids" :key="u" :value="u">{{ u }}</option>
          </select>
        </label>
      </div>
      <div v-if="info15693" class="result-strip"><span>标签系统信息：</span><code>{{ info15693 }}</code></div>

      <template v-if="expId === 'hf-5'">
        <div class="mode-toggle-line">
          <label><input v-model="useAddressMode" type="checkbox" /> 勾选 = 地址模式（携带 8B UID）；取消 = 选中模式（须先点【选中】）</label>
        </div>
        <div class="form-grid-2">
          <label>起始块 (0~27)<input v-model.number="isoStartBlk" type="number" min="0" max="27" /></label>
          <label>块数量 (1~6)<input v-model.number="isoBlkCount" type="number" min="1" max="6" /></label>
        </div>
        <div class="form-row">
          <label>待写数据（每块 4 字节 HEX）<input v-model="isoWriteHex" type="text" class="mono-input" /></label>
        </div>
        <div class="action-row">
          <button type="button" class="btn-primary" @click="cmd15693Write">写块 ({{ useAddressMode ? '0C A7' : '0C AB' }})</button>
          <button type="button" class="btn-outline" @click="cmd15693Read">读块 ({{ useAddressMode ? '0C A9' : '0C AD' }})</button>
        </div>
        <div v-if="isoReadHex" class="result-strip ok"><span>读回块数据：</span><code>{{ isoReadHex }}</code></div>
      </template>

      <template v-if="expId === 'hf-6'">
        <div class="mode-toggle-line">
          <label><input v-model="useAddressMode" type="checkbox" /> 勾选 = 地址模式；取消 = 选中模式</label>
        </div>
        <div class="form-grid-2">
          <label>AFI (1字节 HEX)<input v-model="afiHex" type="text" maxlength="2" class="mono-input" /></label>
          <label>DSFID (1字节 HEX)<input v-model="dsfidHex" type="text" maxlength="2" class="mono-input" /></label>
        </div>
        <div class="action-row">
          <button type="button" class="btn-primary" @click="cmd15693WriteAfi">写入 AFI ({{ useAddressMode ? '0C B1' : '0C B3' }})</button>
          <button type="button" class="btn-primary" @click="cmd15693WriteDsfid">写入 DSFID ({{ useAddressMode ? '0C B5' : '0C B7' }})</button>
        </div>
      </template>
    </div>

    <!-- 2.7 高频 14443A 智慧停车收费综合应用 -->
    <div v-else-if="expId === 'hf-7'" class="panel-card scenario-card">
      <h4>实验 2.7 · 14443A M1 卡智慧停车收费系统（跨箱调用 2号箱执行器 / 显示扩展）</h4>
      <CrossBoxGateControls :sim="sim" :state="state" :show-parking-extras="true" />
      <div class="scenario-stage barrier-stage" :class="state.hfParkingBarrier">
        <div class="barrier-scene">
          <div class="barrier-post">
            <div class="barrier-arm" :class="{ up: state.hfParkingBarrier === 'open' }"></div>
          </div>
          <div class="car-icon" :class="{ passed: state.hfParkingBarrier === 'open' }">🚗</div>
          <div class="parking-hud">
            <div>钱包余额：<strong>¥{{ walletBalanceYuan }}</strong></div>
            <div>收费标准：¥{{ state.modules.hf1356m.firmwareConfig.extras.PARKING_RATE_PER_MIN ?? 2 }}/分钟</div>
            <div v-if="state.hfLastFeeYuan !== null">上次扣费：<strong>¥{{ state.hfLastFeeYuan.toFixed(2) }}</strong></div>
          </div>
        </div>
      </div>
      <div class="form-grid-2">
        <label>充值金额 (元)<input v-model.number="topupYuan" type="number" min="1" max="500" /></label>
        <label>登记车牌号<input v-model="plateInput" type="text" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdWalletInit">1. 初始化钱包 (0C C9)</button>
        <button type="button" class="btn-outline" @click="cmdWalletTopup">2. 充值 (0C CB)</button>
        <button type="button" class="btn-outline" @click="cmdWalletQuery">3. 查询余额 (0C CD)</button>
        <button type="button" class="btn-primary" @click="cmdParkEnter">4. 刷卡入场</button>
        <button type="button" class="btn-warn" @click="cmdParkExit">5. 刷卡出场扣费 (0C D1)</button>
        <button type="button" class="btn-ghost" @click="state.hfParkingBarrier = 'closed'; sim.triggerStepperGate(false)">落杆</button>
      </div>
    </div>

    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

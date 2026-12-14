<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { bytesToHex, hexToBytes } from '../../core/protocol'
import type { BenchSnapshot, FTableSimulator, UhfRegionCode } from '../../core/simulator'
import CrossBoxGateControls from '../../../ftable-shared/CrossBoxGateControls.vue'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)
const readerInfo = ref('')
const regionChoice = ref<UhfRegionCode>(props.state.uhfRegion)
const powerChoice = ref<number>(props.state.uhfPowerDbm)

watch(
  () => props.state.uhfRegion,
  (val) => {
    regionChoice.value = val
  },
)
watch(
  () => props.state.uhfPowerDbm,
  (val) => {
    powerChoice.value = val
  },
)

// 锁定与读写（实板锁区码 1~5，UII 为 14 字节 = 2B PC 30 00 + 12B EPC）
const selectedEpc = ref('')
const selectedUii = ref('')
const lockBank = ref<number>(5) // 1=Kill, 2=Access, 3=EPC(UII), 4=TID, 5=USER
const accessPwdHex = ref('00 00 00 00')
const rwSpecifyUid = ref(true)
const rwBank = ref<number>(3) // 0=Reserved, 1=EPC, 2=TID, 3=USER
const rwWordPtr = ref(0)
const rwWordCount = ref(2)
const rwWriteHex = ref('12 34 56 78')
const rwReadHex = ref('')

// ETC 综合 (3.6)
const etcPlate = ref('京A·88888')
const etcTopupYuan = ref(50)
const etcTollYuan = ref(15)

const presentTags = computed(() =>
  props.state.uhfTags.filter((t) => props.state.uhfPresentTagIds.includes(t.id)),
)

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdTest() {
  applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x17, [0x00]))
}
function cmdGetInfo() {
  const res = props.sim.sendCommand('uhf900m', 0x0c, 0x27, [0x00])
  applyRes(res)
  if (res.ok && res.data) {
    readerInfo.value = `硬件 ${res.data.hw} · 固件 ${res.data.fw} · ${res.data.protocol}`
  }
}
function cmdSetFreq() {
  const codeMap: Record<UhfRegionCode, number> = { CN920: 0, CN840: 1, EU: 2, FIX922: 3, CUSTOM: 4 }
  applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x3d, [codeMap[regionChoice.value], 0, 0, 0, 0, 0, 0]))
}
function cmdGetFreq() {
  const res = props.sim.sendCommand('uhf900m', 0x0c, 0x41, [0x00])
  applyRes(res)
  if (res.ok && res.data?.region) regionChoice.value = res.data.region as UhfRegionCode
}
function cmdSetPower() {
  applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x39, [powerChoice.value]))
}
function cmdGetPower() {
  const res = props.sim.sendCommand('uhf900m', 0x0c, 0x3b, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.powerDbm === 'number') powerChoice.value = res.data.powerDbm
}
function cmdSingleInv() {
  const res = props.sim.sendCommand('uhf900m', 0x0c, 0x01, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.epcHex === 'string') {
    selectedEpc.value = res.data.epcHex
    selectedUii.value = typeof res.data.uiiHex === 'string' ? res.data.uiiHex : `30 00 ${res.data.epcHex}`
  }
}
function cmdPolling(enable: boolean, multi = false) {
  // 实板 protocal.c L756：0x01 启动循环，0x02 停止循环
  applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x03, [enable ? 0x01 : 0x02, multi ? 0x02 : 0x01, 0x03]))
}
function cmdLock(lock: boolean) {
  const uii = hexToBytes(selectedUii.value)
  const pwd = hexToBytes(accessPwdHex.value)
  if (!uii || uii.length !== 14) {
    applyRes({ ok: false, message: '请先点击【单次寻卡】获取 14 字节 UII (2B PC + 12B EPC)' })
    return
  }
  if (!pwd || pwd.length !== 4) {
    applyRes({ ok: false, message: '访问密码须为 4 字节 HEX（默认 00 00 00 00）' })
    return
  }
  applyRes(props.sim.sendCommand('uhf900m', 0x0c, lock ? 0x35 : 0x37, [lockBank.value, ...uii, ...pwd]))
}
function cmdWriteBank() {
  const data = hexToBytes(rwWriteHex.value)
  const pwd = hexToBytes(accessPwdHex.value)
  if (!data || data.length < rwWordCount.value * 2) {
    applyRes({ ok: false, message: `写入数据不足 ${rwWordCount.value * 2} 字节（每字 2 字节）` })
    return
  }
  if (!pwd || pwd.length !== 4) {
    applyRes({ ok: false, message: '访问密码须为 4 字节 HEX' })
    return
  }
  const sliced = data.slice(0, rwWordCount.value * 2)
  if (rwSpecifyUid.value) {
    const uii = hexToBytes(selectedUii.value)
    if (!uii || uii.length !== 14) {
      applyRes({ ok: false, message: '指定 UID 模式需先【单次寻卡】获取 14 字节 UII' })
      return
    }
    applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x2d, [rwBank.value, rwWordPtr.value, rwWordCount.value, 0x02, ...sliced, ...uii, ...pwd]))
  } else {
    applyRes(props.sim.sendCommand('uhf900m', 0x0c, 0x89, [rwBank.value, rwWordPtr.value, rwWordCount.value, 0x02, ...sliced, ...pwd]))
  }
}
function cmdReadBank() {
  const pwd = hexToBytes(accessPwdHex.value)
  if (!pwd || pwd.length !== 4) {
    applyRes({ ok: false, message: '访问密码须为 4 字节 HEX' })
    return
  }
  let res
  if (rwSpecifyUid.value) {
    const uii = hexToBytes(selectedUii.value)
    if (!uii || uii.length !== 14) {
      applyRes({ ok: false, message: '指定 UID 模式需先【单次寻卡】获取 14 字节 UII' })
      return
    }
    res = props.sim.sendCommand('uhf900m', 0x0c, 0x31, [rwBank.value, rwWordPtr.value, rwWordCount.value, 0x02, ...uii, ...pwd])
  } else {
    res = props.sim.sendCommand('uhf900m', 0x0c, 0x8b, [rwBank.value, rwWordPtr.value, rwWordCount.value, 0x02, ...pwd])
  }
  applyRes(res)
  if (res.ok && typeof res.data?.readHex === 'string') rwReadHex.value = res.data.readHex
}

// 3.6 ETC
function etcRegister() {
  if (!selectedEpc.value) cmdSingleInv()
  if (!selectedEpc.value) return
  const existing = props.state.uhfEtcAccounts[selectedEpc.value]
  props.state.uhfEtcAccounts[selectedEpc.value] = {
    plate: etcPlate.value.trim() || '京A·88888',
    balanceFen: existing?.balanceFen ?? 0,
    onHighway: existing?.onHighway ?? false,
  }
  props.sim.markStep('cmd_reg')
  applyRes({ ok: true, message: `ETC 车辆绑定成功：${etcPlate.value} ↔ EPC ..${selectedEpc.value.slice(-11)}` })
}
function etcRecharge() {
  if (!selectedEpc.value) cmdSingleInv()
  const acc = props.state.uhfEtcAccounts[selectedEpc.value]
  if (!acc) {
    applyRes({ ok: false, message: '请先注册绑定车载 EPC 标签！' })
    return
  }
  acc.balanceFen += Math.round(etcTopupYuan.value * 100)
  props.sim.markStep('cmd_reg')
  applyRes({ ok: true, message: `${acc.plate} ETC 账户充值 ¥${etcTopupYuan.value}，余额 ¥${(acc.balanceFen / 100).toFixed(2)}` })
}
function etcEntry() {
  const startRes = props.sim.sendCommand('uhf900m', 0x0c, 0x95, [0x01])
  if (!startRes.ok) {
    applyRes(startRes)
    return
  }
  const inv = props.sim.sendCommand('uhf900m', 0x0c, 0x01, [0x00])
  if (!inv.ok || typeof inv.data?.epcHex !== 'string') {
    applyRes(inv)
    return
  }
  selectedEpc.value = inv.data.epcHex
  const acc = props.state.uhfEtcAccounts[selectedEpc.value]
  if (!acc) {
    applyRes({ ok: false, message: '未注册的 ETC 标签，请先绑定车牌！' })
    return
  }
  const gate = props.sim.triggerStepperGate(true, '3.6 ETC入口')
  if (!gate.ok) {
    props.state.uhfEtcGate = 'closed'
    applyRes({ ok: false, message: `RSU 识别成功，但入口道闸未动作：${gate.message}` })
    return
  }
  acc.onHighway = true
  acc.enterAt = Date.now()
  props.state.uhfEtcGate = 'entry_open'
  const remYuan = Math.floor(acc.balanceFen / 100)
  props.sim.syncDisplayFeedback({ digits: [Math.min(9, Math.floor(remYuan / 10)), remYuan % 10], oledText: 'ETC ENTRY' })
  applyRes({ ok: true, message: `【ETC 入口放行】${acc.plate} 已驶入高速，${gate.message}` })
}
function etcExit() {
  const startRes = props.sim.sendCommand('uhf900m', 0x0c, 0x95, [0x02])
  if (!startRes.ok) {
    applyRes(startRes)
    return
  }
  const inv = props.sim.sendCommand('uhf900m', 0x0c, 0x01, [0x00])
  if (!inv.ok || typeof inv.data?.epcHex !== 'string') {
    applyRes(inv)
    return
  }
  selectedEpc.value = inv.data.epcHex
  const acc = props.state.uhfEtcAccounts[selectedEpc.value]
  if (!acc || !acc.onHighway) {
    applyRes({ ok: false, message: '未查到该车高速入口通行记录，请先点击【出发启动】模拟进高速！' })
    return
  }
  const tollFen = Math.round(etcTollYuan.value * 100)
  if (acc.balanceFen < tollFen) {
    props.state.uhfEtcGate = 'insufficient'
    applyRes({ ok: false, message: `${acc.plate} ETC 余额不足（当前 ¥${(acc.balanceFen / 100).toFixed(2)}），拒绝抬杆！` })
    return
  }
  const gate = props.sim.triggerStepperGate(true, '3.6 ETC出口')
  if (!gate.ok) {
    props.state.uhfEtcGate = 'closed'
    applyRes({ ok: false, message: `扣费条件满足，但出口道闸未动作：${gate.message}` })
    return
  }
  acc.balanceFen -= tollFen
  acc.onHighway = false
  props.state.uhfEtcGate = 'exit_open'
  const remYuan = Math.floor(acc.balanceFen / 100)
  props.sim.syncDisplayFeedback({ digits: [Math.min(9, Math.floor(remYuan / 10)), remYuan % 10], oledText: `ETC -Y${etcTollYuan.value}` })
  applyRes({ ok: true, message: `【ETC 出口扣费】${acc.plate} 扣费 ¥${etcTollYuan.value}，余额 ¥${(acc.balanceFen / 100).toFixed(2)}，${gate.message}` })
}
</script>

<template>
  <div class="host-body">
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdTest">串口通信测试 (0C 17)</button>
      <button type="button" class="btn-outline" @click="cmdGetInfo">获取阅读器信息 (0C 27)</button>
      <span class="antenna-pill" :class="{ on: state.uhfPowerDbm >= 8 }">
        功率：{{ state.uhfPowerDbm }} dBm · 频段：{{ state.uhfRegion }}
      </span>
    </div>

    <!-- 3.1 -->
    <div v-if="expId === 'uhf-1'" class="panel-card">
      <h4>实验 3.1 · 900M 超高频阅读器信息查询</h4>
      <div class="big-readout">
        <span>阅读器模块信息 (0x0C 0x28)</span>
        <strong>{{ readerInfo || '点击上方【获取阅读器信息】读取' }}</strong>
      </div>
    </div>

    <!-- 3.2 频率与功率 -->
    <div v-else-if="expId === 'uhf-2'" class="panel-card">
      <h4>实验 3.2 · 工作频段与发射功率配置</h4>
      <div class="form-grid-2">
        <label>工作频段地区标准
          <select v-model="regionChoice">
            <option value="CN920">0x00 · 中国标准 (920 ~ 925 MHz)</option>
            <option value="CN840">0x01 · 中国标准 (840 ~ 845 MHz)</option>
            <option value="EU">0x02 · 欧洲标准 ETSI (865 ~ 868 MHz)</option>
            <option value="FIX922">0x03 · 定频模式 (922 MHz)</option>
            <option value="CUSTOM">0x04 · 自定义频段</option>
          </select>
        </label>
        <label>发射功率：<strong>{{ powerChoice }} dBm</strong>（&lt;8 dBm 将无法读卡）
          <input v-model.number="powerChoice" type="range" min="5" max="26" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdSetFreq">设置频率 (0C 3D)</button>
        <button type="button" class="btn-outline" @click="cmdGetFreq">读取频率 (0C 41)</button>
        <button type="button" class="btn-primary" @click="cmdSetPower">功率设置 (0C 39)</button>
        <button type="button" class="btn-outline" @click="cmdGetPower">功率读取 (0C 3B)</button>
      </div>
    </div>

    <!-- 3.3 轮询 -->
    <div v-else-if="expId === 'uhf-3'" class="panel-card">
      <h4>实验 3.3 · 电子标签单次 / 单卡 / 多卡防碰撞循环轮询</h4>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdSingleInv">单次寻卡 (0C 01)</button>
        <button type="button" class="btn-primary" :disabled="state.uhfPollingMode === 'single'" @click="cmdPolling(true, false)">单卡循环启动</button>
        <button type="button" class="btn-primary" :disabled="state.uhfPollingMode === 'multi'" @click="cmdPolling(true, true)">多卡循环启动 (0C 03)</button>
        <button type="button" class="btn-warn" :disabled="state.uhfPollingMode === 'off'" @click="cmdPolling(false)">停止轮询</button>
        <button type="button" class="btn-ghost" @click="state.uhfInventoryStats = {}">清空计数</button>
      </div>
      <div class="mini-table">
        <div class="mini-table-head"><span>盘点到的 EPC (12 字节)</span><span>RSSI</span><span>次数</span></div>
        <div v-if="!Object.keys(state.uhfInventoryStats).length" class="empty-tip">请在左下放置 1~3 张 GEN2 标签后启动轮询</div>
        <div v-for="(rec, key) in state.uhfInventoryStats" :key="key" class="mini-table-row">
          <code>{{ rec.epcHex }}</code>
          <span>{{ rec.rssi }} dBm</span>
          <strong>{{ rec.count }}</strong>
        </div>
      </div>
    </div>

    <!-- 3.4 锁定解锁 -->
    <div v-else-if="expId === 'uhf-4'" class="panel-card">
      <h4>实验 3.4 · GEN2 存储区加锁与解锁</h4>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdSingleInv">1. 单次寻卡锁定 EPC</button>
      </div>
      <div class="form-grid-2">
        <label>目标存储区（实板编码 1~5）
          <select v-model.number="lockBank">
            <option :value="1">01 · 灭活密钥区 (Kill)</option>
            <option :value="2">02 · 存取密钥区 (Access)</option>
            <option :value="3">03 · UII(EPC) 区</option>
            <option :value="4">04 · TID 区</option>
            <option :value="5">05 · USER 用户区</option>
          </select>
        </label>
        <label>4 字节访问密码 (HEX)
          <input v-model="accessPwdHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-warn" @click="cmdLock(true)">🔒 锁定存储区 (0C 35)</button>
        <button type="button" class="btn-primary" @click="cmdLock(false)">🔓 解锁存储区 (0C 37)</button>
      </div>
      <div v-if="presentTags.length" class="result-strip">
        当前标签锁状态：Access={{ presentTags[0].locks.access ? '🔒' : '🔓' }} · EPC={{ presentTags[0].locks.epc ? '🔒' : '🔓' }} · USER={{ presentTags[0].locks.user ? '🔒' : '🔓' }}
      </div>
    </div>

    <!-- 3.5 存储区读写 -->
    <div v-else-if="expId === 'uhf-5'" class="panel-card">
      <h4>实验 3.5 · GEN2 四大存储体读写（Reserved / EPC / TID只读 / USER）</h4>
      <div class="mode-toggle-line">
        <label><input v-model="rwSpecifyUid" type="checkbox" /> 指定 UID 模式 (0C 2D / 0C 31)；取消为不指定 UID 模式 (0C 89 / 0C 8B)</label>
      </div>
      <div class="form-grid-3">
        <label>存储区 Bank
          <select v-model.number="rwBank">
            <option :value="3">3: USER 用户区</option>
            <option :value="1">1: EPC 编码区</option>
            <option :value="2">2: TID 固化只读区</option>
            <option :value="0">0: Reserved 密码区</option>
          </select>
        </label>
        <label>起始字地址 (Word)<input v-model.number="rwWordPtr" type="number" min="0" max="6" /></label>
        <label>字长 (1字=2字节)<input v-model.number="rwWordCount" type="number" min="1" max="4" /></label>
      </div>
      <div class="form-grid-2">
        <label>待写 HEX（共 {{ rwWordCount * 2 }} 字节）<input v-model="rwWriteHex" type="text" class="mono-input" /></label>
        <label>访问密码 (4B HEX)<input v-model="accessPwdHex" type="text" class="mono-input" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdSingleInv">单次寻卡</button>
        <button type="button" class="btn-primary" @click="cmdWriteBank">写入存储区</button>
        <button type="button" class="btn-outline" @click="cmdReadBank">读取存储区</button>
      </div>
      <div v-if="rwReadHex" class="result-strip ok"><span>读取结果：</span><code>{{ rwReadHex }}</code></div>
    </div>

    <!-- 3.6 超高频 ETC 综合实验 -->
    <div v-else-if="expId === 'uhf-6'" class="panel-card scenario-card">
      <h4>实验 3.6 · 高速公路 900M 超高频 ETC 不停车收费系统（跨箱调用 2号箱执行器）</h4>
      <CrossBoxGateControls :sim="sim" :state="state" :show-parking-extras="true" />
      <div class="scenario-stage barrier-stage" :class="state.uhfEtcGate">
        <div class="barrier-scene">
          <div class="etc-gantry">ETC 车道</div>
          <div class="barrier-post">
            <div class="barrier-arm" :class="{ up: state.uhfEtcGate === 'entry_open' || state.uhfEtcGate === 'exit_open' }"></div>
          </div>
          <div class="car-icon" :class="{ passed: state.uhfEtcGate === 'entry_open' || state.uhfEtcGate === 'exit_open' }">🚙</div>
          <div class="parking-hud">
            <div>道闸状态：<strong>{{ state.uhfEtcGate === 'entry_open' ? '入口已抬杆' : state.uhfEtcGate === 'exit_open' ? '出口扣费放行' : state.uhfEtcGate === 'insufficient' ? '余额不足拦截' : '待车通过' }}</strong></div>
            <div>单次通行费：¥{{ etcTollYuan }}</div>
          </div>
        </div>
      </div>
      <div class="form-grid-3">
        <label>绑定车牌<input v-model="etcPlate" type="text" /></label>
        <label>充值 (元)<input v-model.number="etcTopupYuan" type="number" min="10" max="500" /></label>
        <label>本次通行费 (元)<input v-model.number="etcTollYuan" type="number" min="1" max="100" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdSingleInv">获取卡号</button>
        <button type="button" class="btn-outline" @click="etcRegister">注册/修改</button>
        <button type="button" class="btn-outline" @click="etcRecharge">充值</button>
        <button type="button" class="btn-primary" @click="etcEntry">出发启动·入口 (0C 95)</button>
        <button type="button" class="btn-warn" @click="etcExit">到达启动·出口扣费</button>
        <button type="button" class="btn-ghost" @click="state.uhfEtcGate = 'closed'; sim.triggerStepperGate(false)">落杆</button>
      </div>
      <div class="mini-table">
        <div class="mini-table-head"><span>车牌</span><span>状态</span><span>余额</span></div>
        <div v-for="(acc, epc) in state.uhfEtcAccounts" :key="epc" class="mini-table-row">
          <strong>{{ acc.plate }}</strong>
          <span>{{ acc.onHighway ? '🛣 高速行驶中' : '场外待机' }}</span>
          <code>¥{{ (acc.balanceFen / 100).toFixed(2) }}</code>
        </div>
      </div>
    </div>

    <!-- 当前标签实时存储区摘要 -->
    <div v-if="presentTags.length" class="mem-card">
      <div class="mem-head"><span>感应区主标签四区镜像 · {{ presentTags[0].label }}</span></div>
      <div class="kv-grid">
        <div><span>EPC (12B)</span><code>{{ bytesToHex(presentTags[0].epc) }}</code></div>
        <div><span>TID 只读 (8B)</span><code>{{ bytesToHex(presentTags[0].tid) }}</code></div>
        <div><span>USER (16B)</span><code>{{ bytesToHex(presentTags[0].user.slice(0, 8)) }} ...</code></div>
      </div>
    </div>

    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { asciiToBytes, uint16ToBytes } from '../../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../../core/simulator'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)
const fwVersionOut = ref('')

const modeCodeMap: Record<BenchSnapshot['barcodeReadMode'], number> = {
  trigger_once: 1,
  key_hold: 2,
  switch_cont: 3,
  continuous: 4,
  sense: 5,
}
const typeCodeMap: Record<BenchSnapshot['barcodeTypeMode'], number> = {
  all: 1,
  default: 2,
  no_1d: 3,
  allow_1d: 4,
}

const modeCode = ref(modeCodeMap[props.state.barcodeReadMode] ?? 5)
const intervalCode = ref<1 | 2 | 3 | 4>(props.state.barcodeIntervalCode)
const codeTypeChoice = ref(typeCodeMap[props.state.barcodeTypeMode] ?? 1)

watch(
  () => [props.state.barcodeReadMode, props.state.barcodeIntervalCode, props.state.barcodeTypeMode],
  () => {
    modeCode.value = modeCodeMap[props.state.barcodeReadMode] ?? 5
    intervalCode.value = props.state.barcodeIntervalCode
    codeTypeChoice.value = typeCodeMap[props.state.barcodeTypeMode] ?? 1
  },
)

// 5.4 扫码付费
const topupYuan = ref(20)
const payPin = ref('123456')

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdTest() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x17, [0x00]))
}
function cmdVersion() {
  const res = props.sim.sendCommand('barcode', 0x0c, 0x71, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.version === 'string') fwVersionOut.value = res.data.version
}
function cmdReset() {
  const res = props.sim.sendCommand('barcode', 0x0c, 0x87, [0x00])
  applyRes(res)
}
function cmdSetMode() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x73, [modeCode.value]))
}
function cmdSetInterval() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x75, [intervalCode.value]))
}
function cmdSetLight(style: 1 | 2 | 3) {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x77, [style]))
}
function cmdSetCodeTypes() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x79, [codeTypeChoice.value]))
}
function cmdTopup() {
  const fen = Math.round(topupYuan.value * 100)
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x7b, uint16ToBytes(fen)))
}
function cmdQueryBalance() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x91, [0x00]))
}
function cmdStartPay() {
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x81, [0x00]))
}
function cmdConfirmPin() {
  const clean = payPin.value.trim()
  if (clean.length !== 6) {
    applyRes({ ok: false, message: '请输入 6 位数字支付密码（默认 123456）' })
    return
  }
  applyRes(props.sim.sendCommand('barcode', 0x0c, 0x83, asciiToBytes(clean)))
}
</script>

<template>
  <div class="host-body">
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdTest">串口测试 (0C 17)</button>
      <button type="button" class="btn-outline" @click="cmdVersion">读取版本 (0C 71)</button>
      <button type="button" class="btn-outline" @click="cmdReset">恢复出厂 (0C 87)</button>
      <span class="antenna-pill" :class="{ on: state.barcodeLightMode !== 'off' }">
        补光灯：{{ state.barcodeLightMode === 'always_on' ? '常亮 (01)' : state.barcodeLightMode === 'on_read' ? '识读时亮 (03)' : '无照明 (02)' }}
      </span>
    </div>

    <!-- 5.1 -->
    <div v-if="expId === 'bc-1'" class="panel-card">
      <h4>实验 5.1 · 智能条码设备串口握手与固件版本读取</h4>
      <div class="big-readout">
        <span>解码引擎版本 (0x0C 0x72)</span>
        <strong>{{ fwVersionOut || '点击上方【读取版本】查询' }}</strong>
      </div>
    </div>

    <!-- 5.2 参数设置 -->
    <div v-else-if="expId === 'bc-2'" class="panel-card">
      <h4>实验 5.2 · 条码识读模式、连续间隔与双白光照明配置</h4>
      <div class="form-grid-2">
        <label>识读模式（实板 1~5）
          <select v-model.number="modeCode">
            <option :value="1">01 · 一次触发模式</option>
            <option :value="2">02 · 按键保持模式</option>
            <option :value="3">03 · 开关持续模式</option>
            <option :value="4">04 · 持续识读模式</option>
            <option :value="5">05 · 自动感应模式</option>
          </select>
        </label>
        <label>持续识读间隔（实板 1~4）
          <select v-model.number="intervalCode">
            <option :value="1">01 · 无间隔 (0 ms)</option>
            <option :value="2">02 · 0.5 秒 (500 ms)</option>
            <option :value="3">03 · 1 秒 (1000 ms)</option>
            <option :value="4">04 · 2 秒 (2000 ms)</option>
          </select>
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdSetMode">设置识读模式 (0C 73)</button>
        <button type="button" class="btn-outline" @click="cmdSetInterval">设置间隔 (0C 75)</button>
        <button type="button" class="btn-primary" @click="cmdSetLight(1)">补光常亮 (0C 77=01)</button>
        <button type="button" class="btn-outline" @click="cmdSetLight(2)">无照明 (02)</button>
        <button type="button" class="btn-outline" @click="cmdSetLight(3)">识读时亮 (03)</button>
      </div>
    </div>

    <!-- 5.3 码制选择 -->
    <div v-else-if="expId === 'bc-3'" class="panel-card">
      <h4>实验 5.3 · 条码/二维码码制选择（实板枚举 1~4）</h4>
      <div class="form-row">
        <label>码制识读策略 (0x0C 0x79)
          <select v-model.number="codeTypeChoice">
            <option :value="1">01 · 允许所有条码</option>
            <option :value="2">02 · 默认条码类型</option>
            <option :value="3">03 · 禁止一维码（仅二维码生效）</option>
            <option :value="4">04 · 允许一维码</option>
          </select>
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdSetCodeTypes">下发码制设置 (0C 79)</button>
      </div>
      <p class="desc">配置为【03 禁止一维码】后，在左下【交互道具】点击一维码道具不会触发 0x0C 0x8D 上传，而二维码仍可正常识读。</p>
    </div>

    <!-- 5.4 条码识读付费综合实验 -->
    <div v-else-if="expId === 'bc-4'" class="panel-card scenario-card">
      <h4>实验 5.4 · 智能条码扫码收银付费系统</h4>
      <div class="scenario-stage pos-stage">
        <div class="pos-screen">
          <div><span>账户当前余额</span><strong>¥{{ (state.barcodeBalanceFen / 100).toFixed(2) }}</strong></div>
          <div>
            <span>收银台状态</span>
            <strong>
              {{
                state.barcodePendingPayFen > 0
                  ? `待支付 ¥${(state.barcodePendingPayFen / 100).toFixed(2)}`
                  : state.barcodePayWaiting
                    ? '📷 请扫描付款码...'
                    : '就绪'
              }}
            </strong>
          </div>
        </div>
      </div>
      <div class="form-grid-2">
        <label>充值金额 (元)<input v-model.number="topupYuan" type="number" min="1" max="500" /></label>
        <label>6 位支付密码（默认 123456）<input v-model="payPin" type="password" maxlength="6" class="mono-input" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdTopup">1. 充值 (0C 7B)</button>
        <button type="button" class="btn-outline" @click="cmdQueryBalance">2. 查余额 (0C 91)</button>
        <button type="button" class="btn-primary" @click="cmdStartPay">3. 启动付款 (0C 81)</button>
        <button type="button" class="btn-warn" @click="cmdConfirmPin">4. 确认密码扣款 (0C 83)</button>
      </div>
    </div>

    <!-- 最近一次扫码上传结果 -->
    <div class="result-strip" :class="{ ok: Boolean(state.barcodeLastScan) }">
      <span>最新扫码回传 (0x0C 0x8D)：</span>
      <strong v-if="state.barcodeLastScan">
        [{{ state.barcodeLastScan.kind === '1d' ? '1D' : 'QR' }}] {{ state.barcodeLastScan.code }} ({{ state.barcodeLastScan.time }})
      </strong>
      <span v-else>— 点击左下角条码道具模拟扫码 —</span>
    </div>

    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

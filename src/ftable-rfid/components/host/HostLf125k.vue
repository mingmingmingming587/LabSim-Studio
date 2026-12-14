<script setup lang="ts">
import { computed, ref } from 'vue'
import { bytesToHex, encodeEm4100ConfigBytes, hexToBytes } from '../../core/protocol'
import type { BenchSnapshot, FTableSimulator } from '../../core/simulator'
import CrossBoxGateControls from '../../../ftable-shared/CrossBoxGateControls.vue'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastCardNo = ref('')
const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)

// 块读写参数
const startBlock = ref(1)
const blockCount = ref(2)
const writeHex = ref('01 01 01 01 02 02 02 02')
const readHexResult = ref('')
const pwdHex = ref('01 02 03 04')

// 新卡制作参数 (1.6)
const vendorCode = ref(12)
const newCardDec = ref(12345678)
const generatedConfigHex = ref('')

// 门禁注册 (1.7)
const regOwner = ref('王小明')
const gateCardNo = ref('')

const activeCard = computed(
  () => props.state.lfCards.find((c) => c.id === props.state.lfPresentCardId) ?? null,
)

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdSerialTest() {
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x17, [0x00]))
}
function cmdAntenna(on: boolean) {
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x19, [on ? 0x01 : 0x00]))
}
function cmdReadCard() {
  const res = props.sim.sendCommand('lf125k', 0x0c, 0x01, [0x00])
  applyRes(res)
  if (res.ok && typeof res.data?.cardNo === 'string') {
    lastCardNo.value = res.data.cardNo
    gateCardNo.value = res.data.cardNo
  }
}
function cmdInitCard() {
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x05, [0x00, 0x28, 0x01, 0x17]))
}
function cmdEncryptInit() {
  const pwd = hexToBytes(pwdHex.value)
  if (!pwd || pwd.length !== 4) {
    applyRes({ ok: false, message: '密钥格式错误：请输入 4 字节 HEX（如 01 02 03 04）' })
    return
  }
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x13, pwd))
}
function cmdDecryptInit() {
  const pwd = hexToBytes(pwdHex.value)
  if (!pwd || pwd.length !== 4) {
    applyRes({ ok: false, message: '密钥格式错误：请输入 4 字节 HEX' })
    return
  }
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x15, pwd))
}
function cmdWriteBlocks(encrypted: boolean) {
  const data = hexToBytes(writeHex.value)
  if (!data || data.length < blockCount.value * 4) {
    applyRes({ ok: false, message: `写入数据不足 ${blockCount.value * 4} 字节（每块 4 字节）` })
    return
  }
  const sliced = data.slice(0, blockCount.value * 4)
  if (encrypted) {
    const pwd = hexToBytes(pwdHex.value)
    if (!pwd || pwd.length !== 4) {
      applyRes({ ok: false, message: '密码须为 4 字节 HEX' })
      return
    }
    applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x07, [0x00, startBlock.value, blockCount.value, 0x04, ...sliced, ...pwd]))
  } else {
    applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x0b, [0x00, startBlock.value, blockCount.value, 0x04, ...sliced]))
  }
}
function cmdReadBlocks(encrypted: boolean) {
  let res
  if (encrypted) {
    const pwd = hexToBytes(pwdHex.value)
    if (!pwd || pwd.length !== 4) {
      applyRes({ ok: false, message: '密码须为 4 字节 HEX' })
      return
    }
    res = props.sim.sendCommand('lf125k', 0x0c, 0x09, [0x00, startBlock.value, blockCount.value, 0x04, ...pwd])
  } else {
    res = props.sim.sendCommand('lf125k', 0x0c, 0x0d, [0x00, startBlock.value, blockCount.value, 0x04])
  }
  applyRes(res)
  if (res.ok && typeof res.data?.readHex === 'string') {
    readHexResult.value = res.data.readHex
  }
}

function generateNewCardConfig() {
  const bytes = encodeEm4100ConfigBytes(vendorCode.value, newCardDec.value)
  generatedConfigHex.value = bytesToHex(bytes)
  props.sim.markStep('cmd_gen')
  applyRes({ ok: true, message: `已按 EM4100 64-bit 校验帧生成配置：${generatedConfigHex.value}` })
}

function writeNewCardConfig() {
  if (!generatedConfigHex.value) generateNewCardConfig()
  const bytes = hexToBytes(generatedConfigHex.value)
  if (!bytes || bytes.length !== 8) return
  applyRes(props.sim.sendCommand('lf125k', 0x0c, 0x11, bytes))
}

function registerGateCard() {
  if (!gateCardNo.value) cmdReadCard()
  if (!gateCardNo.value) return
  if (!props.state.lfGateWhitelist.some((x) => x.cardNo === gateCardNo.value)) {
    props.state.lfGateWhitelist.push({
      cardNo: gateCardNo.value,
      owner: regOwner.value.trim() || '未命名用户',
      createdAt: new Date().toTimeString().slice(0, 8),
    })
  }
  props.sim.markStep('cmd_reg')
  applyRes({ ok: true, message: `已将卡号 ${gateCardNo.value}（${regOwner.value}）注册至门禁白名单！` })
}

function verifyGatePass() {
  const res = props.sim.sendCommand('lf125k', 0x0c, 0x01, [0x00])
  if (!res.ok || typeof res.data?.cardNo !== 'string') {
    applyRes(res)
    return
  }
  const cardNo = res.data.cardNo
  gateCardNo.value = cardNo
  const hit = props.state.lfGateWhitelist.find((x) => x.cardNo === cardNo)
  if (hit) {
    const gate = props.sim.triggerStepperGate(true, '1.7低频门禁')
    props.state.lfGateStatus = gate.ok ? 'open' : 'closed'
    props.sim.markStep('cmd_open')
    applyRes({
      ok: gate.ok,
      message: gate.ok
        ? `门禁鉴权通过！【${hit.owner}】卡号 ${cardNo}，${gate.message}`
        : `卡号鉴权通过，但门禁执行未动作：${gate.message}`,
    })
  } else {
    props.state.lfGateStatus = 'denied'
    const alarmRes = props.sim.triggerAlarmFeedback(true, 'lf125k', '125K门禁非法卡')
    props.sim.markStep('cmd_open')
    applyRes({ ok: false, message: `非法卡片拒绝通行！卡号 ${cardNo} 未注册；${alarmRes.message}` })
  }
}

function closeGate() {
  props.state.lfGateStatus = 'closed'
  props.sim.triggerAlarmFeedback(false, 'lf125k')
  const gate = props.sim.triggerStepperGate(false, '1.7门禁关门')
  applyRes({ ok: gate.ok, message: gate.ok ? `门禁已关闭复位（${gate.message}）` : gate.message })
}
</script>

<template>
  <div class="host-body">
    <!-- 公共快捷控制行：通信测试 + 天线开/关 -->
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdSerialTest">串口通信测试 (0C 17)</button>
      <button
        type="button"
        class="btn-primary"
        :class="{ active: state.modules.lf125k.antennaOn }"
        @click="cmdAntenna(true)"
      >天线开 (0C 19)</button>
      <button type="button" class="btn-outline" @click="cmdAntenna(false)">天线关</button>
      <span class="antenna-pill" :class="{ on: state.modules.lf125k.antennaOn }">
        125K 磁场：{{ state.modules.lf125k.antennaOn ? 'ON' : 'OFF' }}
      </span>
    </div>

    <!-- 1.1 串口测试与射频开关 -->
    <div v-if="expId === 'lf-1'" class="panel-card">
      <h4>实验 1.1 · 串口握手与 125K 射频开关控制</h4>
      <p class="desc">点击上方【串口通信测试】与【天线开/关】，观察左侧 125K 铜线圈磁场脉冲与“协议分析仪”中的真实 CRC8 报文。</p>
      <div class="kv-grid">
        <div><span>模块 RS485 地址</span><code>{{ bytesToHex(state.modules.lf125k.firmwareConfig.rs485Addr) }}</code></div>
        <div><span>固件波特率</span><code>{{ state.modules.lf125k.firmwareConfig.baudRate }} bps</code></div>
        <div><span>射频载波状态</span><strong>{{ state.modules.lf125k.antennaOn ? '125 kHz 已激励' : '已关闭' }}</strong></div>
      </div>
    </div>

    <!-- 1.2 低频卡读卡 -->
    <div v-else-if="expId === 'lf-2'" class="panel-card">
      <h4>实验 1.2 · EM4100 / T5557 低频卡单次寻卡</h4>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdReadCard">获取卡号信息 (0C 01)</button>
        <button type="button" class="btn-outline" @click="lastCardNo = ''">清空显示</button>
      </div>
      <div class="big-readout">
        <span>读取到的 10 位卡号</span>
        <strong>{{ lastCardNo || '— 等待读卡 —' }}</strong>
        <small v-if="activeCard">当前线圈区卡片：{{ activeCard.label }} ({{ activeCard.kind }})</small>
        <small v-else class="warn-txt">提示：请在左下【交互道具】放置一张 EM4100 或 T5557 卡</small>
      </div>
    </div>

    <!-- 1.3 初始化与加解密初始化 -->
    <div v-else-if="expId === 'lf-3'" class="panel-card">
      <h4>实验 1.3 · T5557 卡初始化与密钥保护配置</h4>
      <div class="form-row">
        <label>4 字节卡片密钥 (HEX)
          <input v-model="pwdHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdReadCard">获取卡号 (0C 01)</button>
        <button type="button" class="btn-primary" @click="cmdInitCard">初始化低频卡 (0C 05)</button>
        <button type="button" class="btn-warn" @click="cmdEncryptInit">加密初始化 (0C 13)</button>
        <button type="button" class="btn-outline" @click="cmdDecryptInit">解密初始化 (0C 15)</button>
      </div>
    </div>

    <!-- 1.4 常规读写 & 1.5 加密读写 -->
    <div v-else-if="expId === 'lf-4' || expId === 'lf-5'" class="panel-card">
      <h4>{{ expId === 'lf-4' ? '实验 1.4 · T5557 地址空间常规读写' : '实验 1.5 · T5557 地址空间加密读写' }}</h4>
      <div class="form-grid-3">
        <label>起始块 ({{ expId === 'lf-4' ? '1~7' : '1~6' }})
          <input v-model.number="startBlock" type="number" min="1" :max="expId === 'lf-4' ? 7 : 6" />
        </label>
        <label>连续块数 ({{ expId === 'lf-4' ? '1~7' : '1~6' }})
          <input v-model.number="blockCount" type="number" min="1" :max="(expId === 'lf-4' ? 8 : 7) - startBlock" />
        </label>
        <label v-if="expId === 'lf-5'">4 字节密码 (HEX)
          <input v-model="pwdHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="form-row">
        <label>待写入块数据（每块 4 字节 HEX，共需 {{ blockCount * 4 }} 字节）
          <input v-model="writeHex" type="text" class="mono-input" />
        </label>
      </div>
      <div class="action-row">
        <button v-if="expId === 'lf-5'" type="button" class="btn-warn" @click="cmdEncryptInit">先加密初始化 (0C 13)</button>
        <button type="button" class="btn-primary" @click="cmdWriteBlocks(expId === 'lf-5')">
          {{ expId === 'lf-5' ? '密码写多块 (0C 07)' : '常规写多块 (0C 0B)' }}
        </button>
        <button type="button" class="btn-outline" @click="cmdReadBlocks(expId === 'lf-5')">
          {{ expId === 'lf-5' ? '密码读多块 (0C 09)' : '常规读多块 (0C 0D)' }}
        </button>
      </div>
      <div v-if="readHexResult" class="result-strip">
        <span>读回块数据：</span><code>{{ readHexResult }}</code>
      </div>
    </div>

    <!-- 1.6 低频新卡制作 -->
    <div v-else-if="expId === 'lf-6'" class="panel-card">
      <h4>实验 1.6 · T5557 模拟 EM4100 新卡制作</h4>
      <div class="form-grid-2">
        <label>厂商代码（0~255，1 字节）
          <input v-model.number="vendorCode" type="number" min="0" max="255" />
        </label>
        <label>目标新卡号（十进制）
          <input v-model.number="newCardDec" type="number" min="1" max="4294967295" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdDecryptInit">解密初始化</button>
        <button type="button" class="btn-outline" @click="generateNewCardConfig">生成 8 字节配置</button>
        <button type="button" class="btn-primary" @click="writeNewCardConfig">新卡参数写入 (0C 11)</button>
        <button type="button" class="btn-outline" @click="cmdReadCard">读取验证新卡号</button>
      </div>
      <div v-if="generatedConfigHex" class="result-strip">
        <span>EM4100 校验帧 (8B)：</span><code>{{ generatedConfigHex }}</code>
      </div>
      <div v-if="lastCardNo" class="result-strip ok">
        <span>验证读回卡号：</span><strong>{{ lastCardNo }}</strong>
      </div>
    </div>

    <!-- 1.7 低频卡门禁系统综合实验 -->
    <div v-else-if="expId === 'lf-7'" class="panel-card scenario-card">
      <h4>实验 1.7 · 智能低频卡门禁系统（跨箱调用 2号箱执行器 02:0B &amp; 报警 02:05）</h4>
      <CrossBoxGateControls :sim="sim" :state="state" :allow-magnet="true" :show-alarm-status="true" />
      <div class="scenario-stage gate-stage" :class="state.lfGateStatus">
        <div class="gate-visual">
          <div class="door-frame">
            <div class="door-leaf left"></div>
            <div class="door-leaf right"></div>
            <div class="door-badge">
              {{ state.lfGateStatus === 'open' ? '✅ 欢迎通行' : state.lfGateStatus === 'denied' ? '🚨 非法卡报警' : '🔒 门禁关闭' }}
            </div>
          </div>
          <div class="gate-telemetry">
            <div>步进电机转角：<strong>{{ state.stepperAngleDeg }}°</strong></div>
            <div>当前刷卡：<code>{{ gateCardNo || '—' }}</code></div>
          </div>
        </div>
      </div>
      <div class="form-grid-2">
        <label>持卡人姓名
          <input v-model="regOwner" type="text" placeholder="输入姓名" />
        </label>
        <label>当前读取卡号
          <input v-model="gateCardNo" type="text" readonly class="mono-input" />
        </label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdReadCard">获取卡号</button>
        <button type="button" class="btn-outline" @click="registerGateCard">注册授权卡</button>
        <button type="button" class="btn-primary" @click="verifyGatePass">刷卡验证开门</button>
        <button type="button" class="btn-ghost" @click="closeGate">关门复位</button>
      </div>
      <div class="mini-table">
        <div class="mini-table-head"><span>已授权白名单卡号</span><span>持卡人</span><span>操作</span></div>
        <div v-for="(item, idx) in state.lfGateWhitelist" :key="item.cardNo" class="mini-table-row">
          <code>{{ item.cardNo }}</code>
          <span>{{ item.owner }}</span>
          <button type="button" class="link-del" @click="state.lfGateWhitelist.splice(idx, 1)">注销</button>
        </div>
      </div>
    </div>

    <!-- 实时 T5557 EEPROM 8块内存监视器 -->
    <div v-if="activeCard && !activeCard.readOnly" class="mem-card">
      <div class="mem-head">
        <span>{{ activeCard.label }} · Page 0 实时 EEPROM（8 块 × 4 字节）</span>
        <span class="pill-tag">{{ activeCard.em4100Mode ? '🪪 EM4100 模拟态' : activeCard.encrypted ? '🔒 密码保护' : '🔓 非加密读写态' }}</span>
      </div>
      <div class="mem-grid">
        <div v-for="(blk, idx) in activeCard.blocks" :key="idx" class="mem-cell" :class="{ special: idx === 0 || idx === 7 }">
          <small>B{{ idx }}{{ idx === 0 ? ' 配置' : idx === 7 ? ' 密钥' : '' }}</small>
          <code>{{ bytesToHex(blk) }}</code>
        </div>
      </div>
    </div>

    <!-- 执行反馈状态条 -->
    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

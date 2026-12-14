<script setup lang="ts">
import { ref } from 'vue'
import type { BenchSnapshot, FTableSimulator } from '../../core/simulator'
import { uint16ToBytes } from '../../core/protocol'
import CrossBoxGateControls from '../../../ftable-shared/CrossBoxGateControls.vue'

const props = defineProps<{
  sim: FTableSimulator
  state: BenchSnapshot
  expId: string
}>()

const lastStatus = ref('等待操作')
const lastOk = ref<boolean | null>(null)

const storePageId = ref(2)
const delPageId = ref(1)
const searchResult = ref('')

function applyRes(res: { ok: boolean; message: string; data?: Record<string, unknown> }) {
  lastStatus.value = res.message
  lastOk.value = res.ok
}

function cmdTest() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x17, [0x00]))
}
function cmdCaptureImage() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x57, [0x00]))
}
function cmdGenChar(bufId: 1 | 2) {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x59, [bufId]))
}
function cmdMergeTemplate() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x61, [0x00]))
}
function cmdStoreTemplate() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x63, [0x01, ...uint16ToBytes(storePageId.value)]))
}
function cmdDeleteTemplate() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x69, [...uint16ToBytes(delPageId.value), 0x00, 0x01]))
}
function cmdEmptyDb() {
  applyRes(props.sim.sendCommand('fingerprint', 0x0c, 0x6d, [0x00]))
}
function cmdSearch() {
  const res = props.sim.sendCommand('fingerprint', 0x0c, 0x5d, [0x01, 0x00, 0x00, 0x00, 0x64])
  applyRes(res)
  if (res.ok && res.data?.matched) {
    searchResult.value = `✅ 验证通过：页号 #${res.data.page}（${res.data.owner}）· 得分 ${res.data.score}`
  } else {
    searchResult.value = '❌ 指纹不匹配（未在模板库中找到）'
  }
}

/** 6.3 一键按压开锁：真实串联 0C 57 -> 0C 59 -> 0C 5D -> 06 59 / 06 2D */
function cmdSmartLockVerify() {
  const r1 = props.sim.sendCommand('fingerprint', 0x0c, 0x57, [0x00])
  if (!r1.ok) {
    applyRes(r1)
    return
  }
  const r2 = props.sim.sendCommand('fingerprint', 0x0c, 0x59, [0x01])
  if (!r2.ok) {
    applyRes(r2)
    return
  }
  const r3 = props.sim.sendCommand('fingerprint', 0x0c, 0x5d, [0x01, 0x00, 0x00, 0x00, 0x64])
  const maxFail = props.state.modules.fingerprint.firmwareConfig.extras.MAX_FAIL_ALARM_COUNT ?? 3

  if (r3.ok && r3.data?.matched) {
    props.state.fpFailStreak = 0
    const gate = props.sim.triggerStepperGate(true, '6.3指纹开锁')
    props.state.fpLockState = gate.ok ? 'unlocked' : 'locked'
    props.sim.markStep('cmd_unlock')
    applyRes({
      ok: gate.ok,
      message: gate.ok
        ? `生物认证通过！【${r3.data.owner}】页号 #${r3.data.page}，${gate.message}`
        : `指纹核验通过，但执行开锁失败：${gate.message}`,
    })
  } else {
    props.state.fpFailStreak += 1
    if (props.state.fpFailStreak >= maxFail) {
      props.state.fpLockState = 'alarm'
      const alarmRes = props.sim.triggerAlarmFeedback(true, 'fingerprint', '指纹锁入侵报警')
      props.sim.markStep('cmd_alarm')
      applyRes({ ok: false, message: `🚨 非法指纹连续失败 ${props.state.fpFailStreak} 次；${alarmRes.message}` })
    } else {
      props.state.fpLockState = 'locked'
      applyRes({ ok: false, message: `指纹验证未通过（连续失败 ${props.state.fpFailStreak}/${maxFail} 次）` })
    }
  }
}

function cmdRelock() {
  props.state.fpLockState = 'locked'
  props.state.fpFailStreak = 0
  props.sim.triggerAlarmFeedback(false, 'fingerprint')
  const gate = props.sim.triggerStepperGate(false, '6.3指纹关锁')
  applyRes({ ok: gate.ok, message: gate.ok ? `智能门锁已上锁复位（${gate.message}）` : gate.message })
}
</script>

<template>
  <div class="host-body">
    <div class="cmd-strip">
      <button type="button" class="btn-outline" @click="cmdTest">通信测试 (0C 17)</button>
      <span class="antenna-pill" :class="{ on: Boolean(state.fingerPresentId) }">
        光学窗口：{{ state.fingerPresentId ? '检测到手指按压' : '空闲（请在左下按压手指）' }}
      </span>
    </div>

    <!-- 特征缓冲区流水线可视化 -->
    <div class="state-pipeline">
      <span :class="{ lit: state.fpImageCaptured }">图像缓冲: {{ state.fpImageCaptured ? '已采图' : '空' }}</span>
      <span>→</span>
      <span :class="{ lit: Boolean(state.fpCharBuf1) }">CharBuf1: {{ state.fpCharBuf1 ? '已生成' : '空' }}</span>
      <span>+</span>
      <span :class="{ lit: Boolean(state.fpCharBuf2) }">CharBuf2: {{ state.fpCharBuf2 ? '已生成' : '空' }}</span>
      <span>→</span>
      <span :class="{ lit: Boolean(state.fpMergedTemplate) }">模板: {{ state.fpMergedTemplate ? '已合成' : '空' }}</span>
    </div>

    <!-- 6.1 指纹录入与删除 -->
    <div v-if="expId === 'fp-1'" class="panel-card">
      <h4>实验 6.1 · 指纹双次采集、合成模板、入库存储与删除</h4>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdCaptureImage">1. 录入图像 (0C 57)</button>
        <button type="button" class="btn-outline" @click="cmdGenChar(1)">2a. 生成特征 Buf1 (0C 59)</button>
        <button type="button" class="btn-outline" @click="cmdGenChar(2)">2b. 生成特征 Buf2</button>
        <button type="button" class="btn-primary" @click="cmdMergeTemplate">3. 合并生成模板 (0C 61)</button>
      </div>
      <div class="form-grid-2">
        <label>存储目标页号 (0~255)<input v-model.number="storePageId" type="number" min="0" max="255" /></label>
        <label>删除指定页号<input v-model.number="delPageId" type="number" min="0" max="255" /></label>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdStoreTemplate">4. 存储模板 (0C 63)</button>
        <button type="button" class="btn-warn" @click="cmdDeleteTemplate">删除模板 (0C 69)</button>
        <button type="button" class="btn-danger-outline" @click="cmdEmptyDb">清空指纹库 (0C 6D)</button>
      </div>
    </div>

    <!-- 6.2 搜索验证 -->
    <div v-else-if="expId === 'fp-2'" class="panel-card">
      <h4>实验 6.2 · 1:N 指纹高速搜索比对</h4>
      <div class="action-row">
        <button type="button" class="btn-outline" @click="cmdCaptureImage">1. 录入图像 (0C 57)</button>
        <button type="button" class="btn-outline" @click="cmdGenChar(1)">2. 生成特征 Buf1 (0C 59)</button>
        <button type="button" class="btn-primary" @click="cmdSearch">3. 搜索指纹 (0C 5D)</button>
      </div>
      <div class="big-readout">
        <span>1:N 指纹库搜索结果</span>
        <strong>{{ searchResult || '按压手指后依次执行 1 → 2 → 3' }}</strong>
      </div>
    </div>

    <!-- 6.3 指纹智能门锁综合实验 -->
    <div v-else-if="expId === 'fp-3'" class="panel-card scenario-card">
      <h4>实验 6.3 · 生物识别指纹智能门锁综合系统（跨箱调用 2号箱执行器 02:0B &amp; 报警 02:05）</h4>
      <CrossBoxGateControls :sim="sim" :state="state" :allow-magnet="true" :show-alarm-status="true" />
      <div class="scenario-stage lock-stage" :class="state.fpLockState">
        <div class="lock-visual">
          <div class="lock-icon">
            {{ state.fpLockState === 'unlocked' ? '🔓' : state.fpLockState === 'alarm' ? '🚨' : '🔐' }}
          </div>
          <div class="lock-info">
            <strong>
              {{
                state.fpLockState === 'unlocked'
                  ? '验证通过 · 门锁已开启'
                  : state.fpLockState === 'alarm'
                    ? '入侵报警 · 连续验证失败！'
                    : '智能锁待机 · 请按压手指'
              }}
            </strong>
            <small>步进电机转角：{{ state.stepperAngleDeg }}° · 连续失败：{{ state.fpFailStreak }}/{{ state.modules.fingerprint.firmwareConfig.extras.MAX_FAIL_ALARM_COUNT ?? 3 }}</small>
          </div>
        </div>
      </div>
      <div class="action-row">
        <button type="button" class="btn-primary" @click="cmdSmartLockVerify">👆 按压一键指纹开锁 (57→59→5D→06:59)</button>
        <button type="button" class="btn-outline" @click="cmdRelock">关锁复位</button>
      </div>
    </div>

    <!-- 模块内部 Flash 指纹库列表 -->
    <div class="mini-table">
      <div class="mini-table-head"><span>Flash 页号</span><span>注册用户</span><span>特征指纹哈希</span></div>
      <div v-if="!Object.keys(state.fpDatabase).length" class="empty-tip">指纹模板库为空，请在 6.1 录入新指纹</div>
      <div v-for="(rec, page) in state.fpDatabase" :key="page" class="mini-table-row">
        <strong>#{{ page }}</strong>
        <span>{{ rec.owner }}</span>
        <code>{{ rec.sig }}</code>
      </div>
    </div>

    <div class="status-banner" :class="{ ok: lastOk === true, err: lastOk === false }">
      <strong>执行反馈：</strong>{{ lastStatus }}
    </div>
  </div>
</template>

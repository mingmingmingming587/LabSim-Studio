<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { courseModules, hasModule, installModule, moduleNames, newCourse, runNetwork } from './simulation'
import type { Course, Module } from './simulation'
import FTableRfidStudio from './ftable-rfid/FTableRfidStudio.vue'

const course = ref<Course>('rfid')
const states = reactive({ zigbee: newCourse(), rfid: newCourse(), sensor: newCourse() })
const state = computed(() => states[course.value])
const selected = ref<Module | null>(null)
const sensorExperiment = ref('温湿度传感器')
const sensorExperiments = ['温湿度传感器', '振动传感器', '空气质量传感器', '光照传感器', '雨露传感器', '霍尔传感器', '干簧管传感器', '红外反射传感器', '九轴传感器', '人体检测传感器']
const slots = [
  { id: 'SL01T', left: '7%', top: '28%', width: '25%', height: '17%' },
  { id: 'SL02T', left: '33%', top: '28%', width: '22%', height: '17%' },
  { id: 'SL03T', left: '6%', top: '49%', width: '26%', height: '18%' },
  { id: 'SL04T', left: '33%', top: '49%', width: '22%', height: '18%' },
  { id: 'SL05T', left: '5%', top: '73%', width: '27%', height: '20%' },
  { id: 'SL06T', left: '33%', top: '73%', width: '22%', height: '20%' },
  { id: 'SL07T', left: '60%', top: '30%', width: '32%', height: '26%' },
  { id: 'SL08T', left: '60%', top: '62%', width: '32%', height: '31%' },
]

function log(message: string) {
  state.value.log.unshift(message)
  state.value.log.splice(10)
}

function togglePower() {
  state.value.power = !state.value.power
  state.value.network = 0
  state.value.received = ''
  selected.value = null
  log(state.value.power ? '底座已上电。' : '底座已断电。')
}

function install(slot: string, module: Module | null) {
  if (!module) return
  if (!installModule(course.value, state.value, module, slot)) {
    log(state.value.power ? '请先关闭底座电源。' : '当前演示不支持此模块装配。')
    return
  }
  selected.value = null
  log(`${moduleNames[module]} 已安装至 ${slot}。`)
}

function detach(slot: string) {
  if (state.value.power) {
    log('请先关闭底座电源。')
    return
  }
  delete state.value.slots[slot]
  log(`已拆下 ${slot} 的模块。`)
}

function dragModule(event: DragEvent, module: Module) {
  if (!state.value.power) event.dataTransfer?.setData('text/plain', module)
}

function dropModule(event: DragEvent, slot: string) {
  const module = event.dataTransfer?.getData('text/plain') as Module | undefined
  if (module && courseModules[course.value].includes(module)) install(slot, module)
}
</script>

<template>
  <div class="workspace ftable-workspace">
    <header class="workspace-header">
      <div>
        <p class="eyebrow">物联网实验平台</p>
        <h1>F-table 磁吸实验台</h1>
        <p class="subheading">
          {{ course === 'rfid'
            ? 'SeaIOT-FTable-02 · 3号识别实验箱（真协议 CRC8 · 虚拟 J-Link 烧录 · 实板源码研习 · 31 项全实验）'
            : '在同一底座上切换课程、装配模块和观察结果' }}
        </p>
      </div>
      <label class="field course-picker">科目
        <select v-model="course" @change="selected = null">
          <option value="zigbee">物联网通信技术（X号实验箱）</option>
          <option value="rfid">RFID 原理与应用（3号实验箱）</option>
          <option value="sensor">传感器原理与应用（X号实验箱）</option>
        </select>
      </label>
    </header>

    <FTableRfidStudio v-if="course === 'rfid'" />

    <div v-else class="lab-layout ftable-layout">
      <section class="card bench-card" aria-labelledby="ftable-heading">
        <div class="card-header">
          <div>
            <h2 id="ftable-heading">{{ course === 'zigbee' ? 'ZigBee 组网' : '传感器原理与应用' }}</h2>
            <p class="caption">教学原型 · 安装规则与操作流程待实机核验</p>
          </div>
          <button :aria-pressed="state.power" @click="togglePower">
            <i class="signal-dot" :class="state.power ? 'green' : 'off'"></i> {{ state.power ? '断电' : '上电' }}
          </button>
        </div>
        <div class="board-scroll">
          <div class="ftable-photo">
            <div class="ftable-backdrop" aria-label="SeaIOT-FTable-02 实验底座">
              <div class="ftable-upper">
                <div class="ftable-bread-area">
                  <div class="ftable-nameplate">
                    <strong>无锡泛太科技有限公司</strong>
                    <span>物联网技术基础实验开发平台</span>
                    <span>SeaIOT-FTable-02</span>
                    <span>www.fantaitech.com</span>
                  </div>
                  <div v-for="board in 2" :key="board" class="ftable-bread">
                    <div class="bread-channel"></div>
                  </div>
                </div>
                <div class="ftable-power-panel">
                  <div class="power-header"><span></span><span>3.3V</span><span>5V</span><span>12V</span><span>自动模式/AUTO</span><span>手动模式/MANUAL</span><span>开关/ON-OFF</span></div>
                  <div class="power-contents">
                    <div class="power-io"><span><i></i> IN</span><span><i></i> OUT</span></div>
                    <div v-for="voltage in 3" :key="voltage" class="power-pair"><span><i></i>＋</span><span><i></i>−</span></div>
                    <div class="power-spacer"></div>
                    <button class="mode-switch" :class="{ vertical: state.verticalSwitch }"
                      :aria-label="state.verticalSwitch ? '模式旋钮，当前竖向' : '模式旋钮，当前横向'"
                      @click="state.verticalSwitch = !state.verticalSwitch"><span></span></button>
                    <button class="board-power" :class="{ powered: state.power }" :aria-pressed="state.power"
                      :aria-label="state.power ? '关闭电源' : '打开电源'" @click="togglePower">⏻</button>
                  </div>
                </div>
              </div>
              <div class="ftable-left-outline"></div>
              <div class="ftable-right-outline"></div>
              <div v-for="slot in slots" :key="'detail-' + slot.id" class="slot-detail"
                :style="{ left: slot.left, top: slot.top, width: slot.width, height: slot.height }" aria-hidden="true">
                <div class="slot-silk">{{ slot.id }}</div>
                <i class="magnet top-left"></i><i class="magnet top-right"></i>
                <i class="magnet bottom-left"></i><i class="magnet bottom-right"></i>
                <i class="slot-connector"></i>
              </div>
            </div>
              <div v-for="slot in slots" :key="slot.id" class="photo-slot"
                :style="{ left: slot.left, top: slot.top, width: slot.width, height: slot.height }"
                @dragover.prevent @drop.prevent="dropModule($event, slot.id)">
                <button class="slot-button" :class="{ installed: state.slots[slot.id] }"
                  :aria-label="slot.id + (state.slots[slot.id] ? ' ' + moduleNames[state.slots[slot.id]] : ' 空槽位')"
                  :disabled="!selected || state.power" @click="install(slot.id, selected)">
                  <template v-if="state.slots[slot.id]">
                    <span class="board-chip" aria-hidden="true"></span>
                    <span>{{ moduleNames[state.slots[slot.id]] }}</span>
                    <i class="signal-dot" :class="state.power ? 'green' : 'off'"></i>
                  </template>
                  <span v-else-if="selected">安装到 {{ slot.id }}</span>
                </button>
                <button v-if="state.slots[slot.id]" class="detach" :aria-label="'拆下 ' + slot.id"
                  :disabled="state.power" @click="detach(slot.id)">拆下</button>
              </div>
          </div>
        </div>
        <div class="board-footer"><span>拖动模块到槽位，或先选中模块再点击槽位。</span></div>
      </section>

      <aside class="card controls">
        <h2>模块库</h2>
        <p class="caption" aria-live="polite">{{ course === 'zigbee' ? '物联网通信技术 · ZigBee 实验模块' : '传感器原理与应用 · 模块待补充' }}</p>
        <div class="module-list">
          <button v-for="module in courseModules[course]" :key="module"
            :draggable="!state.power" :disabled="state.power"
            :aria-pressed="selected === module"
            @dragstart="dragModule($event, module)"
            @click="selected = selected === module ? null : module">
            <span class="mini-chip" aria-hidden="true"></span>
            <span>{{ moduleNames[module] }}<small>{{ hasModule(state, module) ? '已安装' : '可安装' }}</small></span>
          </button>
        </div>
      </aside>

      <section class="card ftable-host" aria-labelledby="ftable-host-heading">
        <div class="ftable-host-heading">
          <div>
            <p class="eyebrow">虚拟上位机</p>
            <h2 id="ftable-host-heading">FTableExp 实验工作区</h2>
          </div>
          <span class="host-state"><i class="signal-dot" :class="state.power ? 'green' : 'off'"></i>{{ state.power ? '实验台已上电' : '实验台未上电' }}</span>
        </div>
        <div class="ftable-host-content">
        <div class="ftable-host-operation">
        <div v-if="course === 'zigbee'" class="workflow">
          <h3>无线通信实验</h3>
          <ol class="instructions">
            <li>装入协调器和终端节点，打开底座电源。</li>
            <li>启动协调器，终端入网后发送示例数据。</li>
          </ol>
          <div class="button-row">
            <button @click="log(runNetwork(state, 'start'))">建网</button>
            <button @click="log(runNetwork(state, 'join'))">终端入网</button>
            <button class="primary" @click="log(runNetwork(state, 'send'))">发送数据</button>
          </div>
        </div>
        <div v-else class="workflow">
          <label class="field">CC2530 传感器技术
            <select v-model="sensorExperiment">
              <option v-for="experiment in sensorExperiments" :key="experiment">{{ experiment }}</option>
            </select>
          </label>
          <p class="caption">当前实验的模块与操作待确认。</p>
        </div>
        </div>
        <div class="ftable-host-output">
        <div v-if="course === 'zigbee'" class="result">
          <span>协调器回显</span>
          <strong>{{ state.received || (state.network ? 'Network OK' : '—') }}</strong>
        </div>
        <div class="event-log" role="log" aria-label="实验日志">
          <p v-if="!state.log.length" class="caption">暂无操作记录</p>
          <ol v-else><li v-for="(message, index) in state.log" :key="index">{{ message }}</li></ol>
        </div>
        </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import TecBoard from './TecBoard.vue'
import { aluOperations, evaluateAlu, hex, newCpu, program, stepCpu } from './simulation'
import type { AluOperation, Cable } from './simulation'

const TecXpStudio = defineAsyncComponent(() => import('./tec-xp/TecXpStudio.vue'))

const view = ref<'studio' | 'bench' | 'host'>('studio')
const zoom = ref(100)
const a = ref(0)
const b = ref(0)
const operation = ref<AluOperation>('add')
const cables = ref<Cable[]>([])
const selected = ref('')
const status = ref('选择两个端点进行接线。')
const result = ref<ReturnType<typeof evaluateAlu>>(null)

const cpu = reactive(newCpu())
const showBoard = ref(false)
const registerLabels = ['R0', 'R1', 'R2', 'R3', 'SP (R4)', 'PC (R5)', 'IP (R6)', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15']
const registers = computed(() => registerLabels.map((name, index) => ({
  name,
  value: index === 5 ? cpu.pc : cpu.registers[index],
})))

function toggleBit(register: 'a' | 'b', bit: number) {
  const input = register === 'a' ? a : b
  input.value ^= 1 << bit
  result.value = null
}

function connect(port: string) {
  if (!selected.value || port === selected.value) {
    selected.value = selected.value ? '' : port
    status.value = selected.value ? '选择另一个端点。' : '已取消端点选择。'
    return
  }
  const ends = [port, selected.value]
  const input = ends.find((end) => end.startsWith('IN-'))
  const target = ends.find((end) => end.startsWith('ALU-'))
  selected.value = ''
  if (!input || !target) {
    status.value = '每条跳线需要连接一个数据输入和一个 ALU 端点。'
    return
  }
  const cable: Cable = { input: input.endsWith('A') ? 'A' : 'B', target: target.endsWith('A') ? 'A' : 'B' }
  cables.value = cables.value.filter((item) => item.input !== cable.input && item.target !== cable.target)
  cables.value.push(cable)
  result.value = null
  status.value = `已接线：输入 ${cable.input} 至 ALU ${cable.target}。`
}

function disconnect(input: Cable['input']) {
  cables.value = cables.value.filter((cable) => cable.input !== input)
  result.value = null
  status.value = `已拆下输入 ${input} 的跳线。`
}

function runAlu() {
  result.value = evaluateAlu(a.value, b.value, operation.value, cables.value)
  status.value = result.value ? `运算完成，结果为 0x${hex(result.value.word)}。` : '请核对接线：输入 A 接 ALU A，输入 B 接 ALU B。'
}

function resetBench() {
  a.value = 0
  b.value = 0
  operation.value = 'add'
  result.value = null
  cables.value = []
  selected.value = ''
  status.value = '已重置数据和接线。'
}

function loadExample() {
  resetBench()
  a.value = 3
  b.value = 5
  status.value = '已装入 A = 3，B = 5。接线后按 START。'
}

function runCpu() {
  while (!cpu.halted) stepCpu(cpu)
}
</script>

<template>
  <div class="workspace tec-workspace">
    <header class="workspace-header">
      <div>
        <p class="eyebrow">计算机组成原理与系统结构</p>
        <h1>TEC-XP-Ⅱ 实验台</h1>
        <p class="subheading">
          {{ view === 'studio'
            ? '清华大学 TEC-XP-Ⅱ 1:1 实板仿真（四值自由连线 · 4×AM2901 · AM2910 · LC4256V 微程序/ABEL 烧录 · LFEC3E · WinPc-Ec16 · 11 套实验全覆盖）'
            : '精简教学原型 · 脱机运算器与上位机单步练习' }}
        </p>
      </div>
      <div class="segmented" role="group" aria-label="计组工作区">
        <button :aria-pressed="view === 'studio'" @click="view = 'studio'">完整自由连线实验台</button>
        <button :aria-pressed="view === 'bench'" @click="view = 'bench'">精简原型(实验箱)</button>
        <button :aria-pressed="view === 'host'" @click="view = 'host'">精简上位机</button>
      </div>
    </header>

    <TecXpStudio v-if="view === 'studio'" />

    <div v-else-if="view === 'bench'" class="lab-layout">
      <section class="card bench-card" aria-labelledby="tec-board-heading">
        <div class="card-header">
          <div>
            <h2 id="tec-board-heading">脱机运算器实验</h2>
            <p class="caption">教学原型 · 实物孔位、尺寸和接线规则待校准</p>
          </div>
          <div class="zoom-control" role="group" aria-label="面板缩放">
            <button aria-label="缩小面板" :disabled="zoom <= 100" @click="zoom -= 25">−</button>
            <span>{{ zoom }}%</span>
            <button aria-label="放大面板" :disabled="zoom >= 175" @click="zoom += 25">+</button>
          </div>
        </div>
        <div class="board-scroll">
          <div class="board-wrap" :style="{ width: zoom + '%' }">
            <TecBoard :a="a" :b="b" :result="result?.word ?? null" :cables="cables" :selected="selected"
              @port="connect" @bit="toggleBit" @start="runAlu" @reset="resetBench"/>
          </div>
        </div>
        <div class="board-footer">
          <span><i class="signal-dot amber"></i> A 跳线</span>
          <span><i class="signal-dot teal"></i> B 跳线</span>
          <span><i class="signal-dot green"></i> 结果 LED</span>
        </div>
      </section>
      <aside class="card controls">
        <h2>实验操作</h2>
        <ol class="instructions">
          <li>拨动面板底部开关，设置 A、B 两组数据。</li>
          <li>点击输入和对应的 ALU 端点完成接线。</li>
          <li>选择运算，按 START 观察结果和指示灯。</li>
        </ol>
        <div class="readouts">
          <div><span>输入 A</span><strong>{{ hex(a) }}h</strong></div>
          <div><span>输入 B</span><strong>{{ hex(b) }}h</strong></div>
        </div>
        <label class="field">运算类型
          <select v-model="operation" @change="result = null">
            <option v-for="(name, key) in aluOperations" :key="key" :value="key">{{ name }}</option>
          </select>
        </label>
        <div class="cables">
          <span class="caption" v-if="!cables.length">跳线未连接</span>
          <button v-for="cable in cables" :key="cable.input" class="cable-chip" @click="disconnect(cable.input)">
            {{ cable.input }} 至 ALU {{ cable.target }} · 拆线
          </button>
        </div>
        <div class="result">
          <span>16 位结果</span>
          <strong>{{ result ? hex(result.word) + 'h' : '—' }}</strong>
          <small v-if="result">进位 {{ +result.carry }} · 借位 {{ +result.borrow }} · 零 {{ +result.zero }}</small>
        </div>
        <p class="status-message" role="status">{{ status }}</p>
        <div class="button-row">
          <button class="primary" @click="runAlu">执行运算</button>
          <button @click="loadExample">装入示例</button>
          <button @click="resetBench">重置</button>
        </div>
      </aside>
    </div>

    <div v-else class="lab-layout">
      <section class="card host-card">
        <div class="card-header">
          <div>
            <h2>上位机工作区</h2>
            <p class="caption">独立网页界面 · 指令、编码与运行状态为教学样例</p>
          </div>
        </div>
        <div class="host-content">
          <div class="button-row">
            <button class="primary" :disabled="cpu.halted" @click="stepCpu(cpu)">单步</button>
            <button :disabled="cpu.halted" @click="runCpu">运行</button>
            <button @click="Object.assign(cpu, newCpu())">复位</button>
            <button :aria-pressed="showBoard" @click="showBoard = !showBoard">{{ showBoard ? '收起实验箱' : '显示联动实验箱' }}</button>
          </div>
          <table class="data-table">
            <caption>程序与反汇编</caption>
            <thead><tr><th scope="col">地址</th><th scope="col">编码</th><th scope="col">指令</th></tr></thead>
            <tbody>
              <tr v-for="(line, index) in program" :key="index" :class="{ active: index === cpu.pc }"
                :aria-current="index === cpu.pc ? 'step' : undefined">
                <td>{{ hex(index) }}</td><td>{{ line.code }}</td><td>{{ line.assembly }}</td>
              </tr>
            </tbody>
          </table>
          <p class="status-message" role="status">PC {{ hex(cpu.pc) }}h · {{ cpu.halted ? '程序已停机' : '等待执行' }}</p>
          <div v-if="showBoard" class="board-scroll host-board">
            <p class="caption">示例联动 · 结果 LED 显示 R0</p>
            <TecBoard :a="cpu.registers[0]" :b="cpu.registers[1]" :result="cpu.registers[0]" :cables="[]" selected=""
              inert/>
          </div>
        </div>
      </section>
      <aside class="card controls">
        <h2>寄存器与内存</h2>
        <dl class="registers">
          <div v-for="register in registers" :key="register.name"><dt>{{ register.name }}</dt><dd>{{ hex(register.value) }}</dd></div>
          <div><dt>F · Z</dt><dd>{{ +cpu.zero }}</dd></div>
        </dl>
        <div class="result">
          <span>内存 [0010h]</span>
          <strong>{{ hex(cpu.memory) }}h</strong>
        </div>
      </aside>
    </div>
  </div>
</template>

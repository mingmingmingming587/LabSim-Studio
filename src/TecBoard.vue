<script setup lang="ts">
import type { Cable } from './simulation'

const props = defineProps<{
  a: number; b: number; result: number | null; cables: Cable[]; selected: string
}>()
const emit = defineEmits<{
  port: [string]; bit: ['a' | 'b', number]; reset: []; start: []
}>()

const ports = [
  { id: 'IN-A', label: '输入 A', x: 170, y: 452 },
  { id: 'IN-B', label: '输入 B', x: 245, y: 452 },
  { id: 'ALU-A', label: 'ALU A', x: 170, y: 352 },
  { id: 'ALU-B', label: 'ALU B', x: 245, y: 352 },
]
const pairs = Array.from({ length: 16 }, (_, index) => 15 - index)
const portX = { A: 170, B: 245 }
const zones = [
  { x: 40, y: 48, w: 285, h: 133, label: '微程序控制器', chips: 3 },
  { x: 341, y: 48, w: 260, h: 133, label: '串行接口 · 扩展存储器', chips: 3 },
  { x: 40, y: 198, w: 285, h: 177, label: '运算器', chips: 2 },
  { x: 341, y: 198, w: 260, h: 177, label: '基本存储器 · CPU 区', chips: 2 },
]
function bitIsOn(register: 'a' | 'b', index: number) {
  return Boolean(props[register] & (1 << index))
}
</script>

<template>
  <svg class="tec-svg" viewBox="0 0 900 603" aria-label="TEC-XP-II 面板布局与可操作教学接线">
    <rect x="3" y="3" width="894" height="597" rx="21" fill="#78837f" stroke="#c0c8bc" stroke-width="4"/>
    <rect x="12" y="12" width="876" height="579" rx="16" fill="#17221f" stroke="#242c29" stroke-width="6"/>
    <rect x="26" y="26" width="848" height="551" rx="8" fill="#202c28" stroke="#708074"/>
    <g v-for="[x,y] in [[28,28],[872,28],[28,574],[872,574]]" :key="x + ':' + y">
      <circle :cx="x" :cy="y" r="6" fill="#aeb6a6"/>
      <path :d="`M ${x-3} ${y} h 6`" stroke="#404940"/>
    </g>
    <g v-for="zone in zones" :key="zone.label">
      <rect :x="zone.x" :y="zone.y" :width="zone.w" :height="zone.h" fill="#1a2623" stroke="#9da99b" stroke-width="1.2"/>
      <text :x="zone.x+12" :y="zone.y+22" class="pcb-text">{{ zone.label }}</text>
      <g v-for="n in zone.chips" :key="n" :transform="`translate(${zone.x + 14 + 79 * (n - 1)} ${zone.y + 42})`">
        <rect x="0" y="0" width="63" height="32" rx="3" fill="#141917" stroke="#58675e"/>
        <path d="M4 10h5v12H4" fill="none" stroke="#57615a"/>
        <g v-for="i in 8" :key="i" stroke="#aeb4a0" stroke-width="1.3">
          <path :d="`M${5+i*6} -3v5 M${5+i*6} 30v5`"/>
        </g>
      </g>
      <g v-for="i in 12" :key="i">
        <circle :cx="zone.x+14+i*19" :cy="zone.y+91" r="2.8" fill="none" stroke="#b9a267"/>
      </g>
    </g>
    <g transform="translate(385 263)">
      <rect width="154" height="100" rx="3" fill="#9e493c" stroke="#d68c78"/>
      <rect x="49" y="20" width="55" height="53" rx="2" fill="#27292a" stroke="#b88368"/>
      <g v-for="i in 12" :key="i" stroke="#e0a08a" fill="none" opacity=".7">
        <path :d="`M${6+i*11} 6v7l${(7-i)*4} 12 M${6+i*11} 94v-7l${(7-i)*4} -12`"/>
      </g>
    </g>
    <rect x="617" y="48" width="242" height="327" fill="#1a2623" stroke="#9da99b"/>
    <text x="630" y="71" class="pcb-text">线路实验区</text>
    <g v-for="n in 3" :key="n" :transform="`translate(643 ${88+(n-1)*88})`">
      <rect x="18" y="15" width="167" height="30" rx="4" fill="#6caaab" stroke="#97c1bb"/>
      <rect x="29" y="23" width="144" height="13" rx="2" fill="#173b3a"/>
      <g v-for="i in 11" :key="i">
        <circle :cx="i*15" cy="4" r="2.8" fill="none" stroke="#b8a269"/>
        <circle :cx="i*15+11" cy="55" r="2.8" fill="none" stroke="#b8a269"/>
        <path :d="`M${28+i*12} 24v11`" stroke="#83a29a"/>
      </g>
      <text x="191" y="36" class="pcb-small">IC{{ 4-n }}</text>
    </g>

    <rect x="40" y="394" width="819" height="101" rx="4" fill="#23352d" stroke="#7d9582"/>
    <text x="55" y="420" class="pcb-text">教学接线</text>
    <text x="305" y="420" class="pcb-small">运算结果 · D15–D0</text>
    <path v-for="cable in cables" :key="cable.input"
      :d="`M ${portX[cable.input]} 452 C ${portX[cable.input]+33} 420 ${portX[cable.target]+33} 382 ${portX[cable.target]} 352`"
      fill="none" :stroke="cable.input === 'A' ? '#eab76e' : '#8ad5bf'" stroke-width="4" pointer-events="none"/>
    <g v-for="port in ports" :key="port.id" class="svg-control" role="button" tabindex="0"
      :aria-label="port.label" :aria-pressed="selected === port.id"
      @click="emit('port', port.id)" @keydown.enter.prevent="emit('port', port.id)" @keydown.space.prevent="emit('port', port.id)">
      <circle :cx="port.x" :cy="port.y" r="16" fill="transparent"/>
      <circle :cx="port.x" :cy="port.y" r="9" fill="#121a17" :stroke="selected === port.id ? '#fff' : '#d7b876'" stroke-width="3"/>
      <text :x="port.x" :y="port.y + 25" class="pcb-small" text-anchor="middle">{{ port.label }}</text>
    </g>
    <g v-for="(bit, index) in pairs" :key="bit">
      <circle :cx="310 + index*24" cy="453" r="7"
        :fill="result !== null && (result & (1 << bit)) ? '#b8f47c' : '#3f5742'"
        :stroke="result !== null && (result & (1 << bit)) ? '#e1ffc5' : '#6f806d'"/>
      <text :x="310 + index*24" y="478" class="pcb-number" text-anchor="middle">{{ bit }}</text>
    </g>
    <g v-for="(register, row) in (['a','b'] as const)" :key="register">
      <text x="50" :y="521+row*32" class="pcb-text">{{ register.toUpperCase() }}</text>
      <g v-for="(bit, index) in pairs" :key="bit" class="svg-control" role="button" tabindex="0"
        :aria-pressed="bitIsOn(register, bit)" :aria-label="`数据 ${register.toUpperCase()} 位 ${bit}`"
        :transform="`translate(${75 + index*36} ${505 + row*32})`"
        @click="emit('bit', register, bit)" @keydown.enter.prevent="emit('bit', register, bit)" @keydown.space.prevent="emit('bit', register, bit)">
        <rect width="27" height="23" rx="4" fill="#121a16" stroke="#758477"/>
        <rect x="4" :y="bitIsOn(register, bit) ? 3 : 10" width="19" height="10" rx="2" :fill="bitIsOn(register, bit) ? '#b2ed80' : '#a0a89b'"/>
      </g>
    </g>
    <g class="svg-control" role="button" tabindex="0" aria-label="重置实验 RESET"
      @click="emit('reset')" @keydown.enter.prevent="emit('reset')" @keydown.space.prevent="emit('reset')">
      <rect x="672" y="510" width="77" height="41" rx="6" fill="#414c46" stroke="#8b9a8e"/>
      <text x="710" y="535" text-anchor="middle" class="pcb-small">RESET</text>
    </g>
    <g class="svg-control" role="button" tabindex="0" aria-label="执行运算 START"
      @click="emit('start')" @keydown.enter.prevent="emit('start')" @keydown.space.prevent="emit('start')">
      <rect x="764" y="510" width="78" height="41" rx="6" fill="#54754d" stroke="#b7d8a3"/>
      <text x="803" y="535" text-anchor="middle" class="pcb-small">START</text>
    </g>
    <text x="50" y="572" class="pcb-small">TEC-XP-II · 计算机组成原理实验台</text>
  </svg>
</template>

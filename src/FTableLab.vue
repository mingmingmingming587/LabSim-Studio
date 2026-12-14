<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Course } from './simulation'
import FTableRfidStudio from './ftable-rfid/FTableRfidStudio.vue'
import FTableZigbeeStudio from './ftable-zigbee/FTableZigbeeStudio.vue'
import FTableSensorStudio from './ftable-sensor/FTableSensorStudio.vue'

const course = ref<Course>('rfid')

const subheadingText = computed(() => {
  if (course.value === 'zigbee') {
    return 'SeaIOT-FTable-02 · 1号无线通信实验箱（Z-Stack 2.4.0 · IAR EW8051 · CC Debugger 10P · 星状/树状自愈 · 透明传输 V2.4）'
  }
  if (course.value === 'sensor') {
    return 'SeaIOT-FTable-02 · 2号传感器与执行器实验箱（大/小槽物理防呆 · IAR/Keil 双编译器 · 泛太 CRC8 · 实时示波器与场景闭环）'
  }
  return 'SeaIOT-FTable-02 · 3号识别实验箱（真协议 CRC8 · 虚拟 J-Link 烧录 · 实板 Keil/C51/C# 源码研习 · 31 项全实验）'
})
</script>

<template>
  <div class="workspace ftable-workspace">
    <header class="workspace-header">
      <div>
        <p class="eyebrow">物联网实验平台</p>
        <h1>F-table 磁吸实验台</h1>
        <p class="subheading">{{ subheadingText }}</p>
      </div>
      <label class="field course-picker">实验箱科目
        <select v-model="course">
          <option value="zigbee">物联网通信技术（1号实验箱）</option>
          <option value="sensor">传感器原理与应用（2号实验箱）</option>
          <option value="rfid">RFID 原理与应用（3号实验箱）</option>
        </select>
      </label>
    </header>

    <FTableZigbeeStudio v-if="course === 'zigbee'" />
    <FTableSensorStudio v-else-if="course === 'sensor'" />
    <FTableRfidStudio v-else />
  </div>
</template>

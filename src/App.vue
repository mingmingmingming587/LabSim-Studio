<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import TecLab from './TecLab.vue'
import FTableLab from './FTableLab.vue'

function locationPlatform() {
  return window.location.hash === '#tec' ? 'tec' : 'ftable'
}

const platform = ref(locationPlatform())
const workspace = ref<HTMLElement | null>(null)
function updatePlatform() {
  platform.value = locationPlatform()
}
onMounted(() => window.addEventListener('hashchange', updatePlatform))
onUnmounted(() => window.removeEventListener('hashchange', updatePlatform))
</script>

<template>
  <a class="skip-link" href="#workspace" @click.prevent="workspace?.focus()">跳至实验工作区</a>
  <header class="site-header">
    <div class="site-header-inner">
      <a class="brand" href="#ftable" aria-label="LabSim-Studio">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="currentColor"/>
          <path d="M9 11h14v10H9zm4-3v3m6-3v3m-6 10v3m6-3v3M6 14h3m-3 4h3m14-4h3m-3 4h3m-12-2h4"
            fill="none" stroke="#eff6e8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>LabSim-Studio</span>
      </a>
      <nav aria-label="实验台">
        <a href="#tec" :aria-current="platform === 'tec' ? 'page' : undefined">TEC-XP-II <span>计组</span></a>
        <a href="#ftable" :aria-current="platform === 'ftable' ? 'page' : undefined">F-table <span>物联网</span></a>
      </nav>
    </div>
  </header>
  <main id="workspace" ref="workspace" tabindex="-1">
    <TecLab v-show="platform === 'tec'"/>
    <FTableLab v-show="platform === 'ftable'"/>
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { highlightSourceLines } from '../ftable-rfid/core/cHighlighter'
import {
  PUBLIC_BASE,
  type ModuleSourceBundle,
  type SourceFileDoc,
  type SourceJumpRequest,
} from './platform'

const props = defineProps<{
  bundleKey: string
  jumpRequest?: SourceJumpRequest | null
}>()

const emit = defineEmits<{
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const loading = ref(false)
const loadError = ref('')
const bundle = ref<ModuleSourceBundle | null>(null)
const activeFileId = ref('')
const selectedFunc = ref('')
const searchQuery = ref('')
const searchHitIdx = ref(0)
const highlightRange = ref<{ start: number; end: number } | null>(null)
const codeViewportRef = ref<HTMLElement | null>(null)
const cache = new Map<string, ModuleSourceBundle>()

const activeFile = computed<SourceFileDoc | null>(() => {
  if (!bundle.value) return null
  return bundle.value.files.find((f) => f.id === activeFileId.value) ?? bundle.value.files[0] ?? null
})

const highlightedLines = computed(() =>
  activeFile.value ? highlightSourceLines(activeFile.value.content) : [],
)

const searchHits = computed<number[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q || !activeFile.value) return []
  const lines = activeFile.value.content.split('\n')
  const hits: number[] = []
  lines.forEach((line, idx) => {
    if (line.toLowerCase().includes(q)) hits.push(idx + 1)
  })
  return hits
})

function scrollToLine(lineNo: number) {
  nextTick(() => {
    const el = codeViewportRef.value?.querySelector(`[data-line="${lineNo}"]`) as HTMLElement | null
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

function applyJumpIfMatching() {
  const req = props.jumpRequest
  if (!req || !bundle.value || req.moduleId !== bundle.value.moduleId) return
  const targetFile = bundle.value.files.find((f) => f.id === req.file)
  if (!targetFile) return
  activeFileId.value = targetFile.id
  selectedFunc.value = req.funcName
  if (req.funcName) {
    const sym = targetFile.symbols.find((s) => s.name === req.funcName)
    if (sym) {
      highlightRange.value = { start: sym.startLine, end: sym.endLine }
      scrollToLine(sym.startLine)
      return
    }
  }
  highlightRange.value = { start: 1, end: 1 }
  scrollToLine(1)
}

async function fetchBundle(key: string) {
  if (!key) {
    bundle.value = null
    return
  }
  loadError.value = ''
  if (cache.has(key)) {
    bundle.value = cache.get(key)!
    activeFileId.value = bundle.value.files[0]?.id ?? ''
    applyJumpIfMatching()
    return
  }
  loading.value = true
  try {
    const res = await fetch(`${PUBLIC_BASE}real-sources/${encodeURIComponent(key)}.json`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as ModuleSourceBundle
    cache.set(key, data)
    bundle.value = data
    activeFileId.value = data.files[0]?.id ?? ''
    selectedFunc.value = ''
    highlightRange.value = null
    searchQuery.value = ''
    applyJumpIfMatching()
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载真实源码包失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => props.bundleKey,
  (k) => {
    void fetchBundle(k)
  },
  { immediate: true },
)

watch(
  () => props.jumpRequest,
  () => applyJumpIfMatching(),
  { deep: true },
)

function selectFile(id: string) {
  activeFileId.value = id
  selectedFunc.value = ''
  highlightRange.value = null
  searchHitIdx.value = 0
  nextTick(() => codeViewportRef.value?.scrollTo({ top: 0 }))
}

function jumpToSymbol(fn: string) {
  selectedFunc.value = fn
  if (!activeFile.value || !fn) {
    highlightRange.value = null
    return
  }
  const sym = activeFile.value.symbols.find((s) => s.name === fn)
  if (sym) {
    highlightRange.value = { start: sym.startLine, end: sym.endLine }
    scrollToLine(sym.startLine)
  }
}

function stepSearch(delta: number) {
  if (!searchHits.value.length) return
  searchHitIdx.value = (searchHitIdx.value + delta + searchHits.value.length) % searchHits.value.length
  const lineNo = searchHits.value[searchHitIdx.value]
  highlightRange.value = { start: lineNo, end: lineNo }
  scrollToLine(lineNo)
}

async function copyCode() {
  if (!activeFile.value) return
  try {
    await navigator.clipboard.writeText(activeFile.value.content)
    emit('notify', 'ok', `已复制 ${activeFile.value.id}`)
  } catch {
    emit('notify', 'warn', '当前浏览器受限，请手动选中复制。')
  }
}
</script>

<template>
  <div class="source-explorer">
    <div v-if="!bundleKey" class="arch-banner">
      <div class="arch-top">
        <strong>泛太通用协议纯仿真外设（无独立厂商源码压缩包）</strong>
        <span class="mcu-pill">Protocol Simulation</span>
      </div>
      <p class="arch-note">
        该模块对应《泛太物联网通信协议(通用协议)》定义的外设（数码管 / 点阵 / OLED / 电流 / 电压），资料光盘未附带独立工程压缩包，上位机与仿真内核均严格依据通用协议字节规范实现。
      </p>
    </div>

    <template v-else>
      <div v-if="bundle" class="arch-banner">
        <div class="arch-top">
          <strong>实板原版工程：{{ bundle.projectName }}</strong>
          <span class="mcu-pill">{{ bundle.mcu }}</span>
        </div>
        <p class="arch-note">{{ bundle.archNote }}</p>
      </div>

      <div v-if="loading" class="source-loading">正在载入真板源码…</div>
      <div v-else-if="loadError" class="source-loading" style="color: #dc2626;">加载失败：{{ loadError }}</div>

      <template v-else-if="bundle && activeFile">
        <div class="file-tabs">
          <button
            v-for="f in bundle.files"
            :key="f.id"
            type="button"
            class="file-tab"
            :class="{ active: activeFile.id === f.id }"
            @click="selectFile(f.id)"
          >
            {{ f.id }}
            <small>{{ f.lineCount }}L</small>
          </button>
        </div>

        <div class="source-toolbar">
          <select v-model="selectedFunc" class="func-select" @change="jumpToSymbol(selectedFunc)">
            <option value="">函数定位（{{ activeFile.symbols.length }} 个）</option>
            <option v-for="sym in activeFile.symbols" :key="sym.name" :value="sym.name">
              {{ sym.name }}() · L{{ sym.startLine }}-{{ sym.endLine }}
            </option>
          </select>
          <div class="source-search">
            <input
              v-model="searchQuery"
              type="text"
              placeholder="搜关键字 (0x04 / 0x06 / sensor)"
              @keydown.enter="stepSearch(1)"
            />
            <span v-if="searchQuery.trim()" class="hit-count">
              {{ searchHits.length ? `${searchHitIdx + 1}/${searchHits.length}` : '0 处' }}
            </span>
            <button type="button" class="mini-tool-btn" :disabled="!searchHits.length" @click="stepSearch(-1)">▲</button>
            <button type="button" class="mini-tool-btn" :disabled="!searchHits.length" @click="stepSearch(1)">▼</button>
            <button type="button" class="mini-tool-btn mini-copy-btn" @click="copyCode">📋</button>
          </div>
        </div>

        <div class="file-role-bar" style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
          <span>说明：{{ activeFile.role }}</span>
          <small style="white-space: nowrap; font-family: var(--mono); color: #64748b;">{{ activeFile.lineCount }} 行</small>
        </div>

        <div ref="codeViewportRef" class="code-viewer-shell">
          <div
            v-for="(html, idx) in highlightedLines"
            :key="idx"
            :data-line="idx + 1"
            class="code-line"
            :class="{
              'is-hl': highlightRange && idx + 1 >= highlightRange.start && idx + 1 <= highlightRange.end,
              'is-hit': searchHits.includes(idx + 1),
            }"
          >
            <span class="line-no">{{ idx + 1 }}</span>
            <span class="line-code" v-html="html"></span>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

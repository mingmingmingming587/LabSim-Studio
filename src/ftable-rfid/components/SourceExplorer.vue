<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ModuleId } from '../core/catalog'
import { highlightSourceLines } from '../core/cHighlighter'
import {
  loadModuleSourceBundle,
  type ModuleSourceBundle,
  type SourceAnchor,
  type SourceFileEntry,
  type SourceJumpRequest,
} from '../core/sourceCatalog'

const props = defineProps<{
  moduleId: ModuleId
  jumpRequest: SourceJumpRequest | null
}>()

const emit = defineEmits<{
  (e: 'jump-anchor', anchor: SourceAnchor): void
  (e: 'clear-jump'): void
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const loading = ref(false)
const loadError = ref('')
const bundle = ref<ModuleSourceBundle | null>(null)
const activeFileId = ref('')
const selectedFunc = ref('')
const highlightRange = ref<{ start: number; end: number } | null>(null)
const searchQuery = ref('')
const searchHitIdx = ref(0)
const codeViewportRef = ref<HTMLElement | null>(null)

const activeFile = computed<SourceFileEntry | null>(() => {
  if (!bundle.value) return null
  return bundle.value.files.find((f) => f.id === activeFileId.value) ?? bundle.value.files[0] ?? null
})

const highlightedLines = computed<string[]>(() => {
  if (!activeFile.value) return []
  return highlightSourceLines(activeFile.value.content)
})

const searchHits = computed<number[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q || !activeFile.value) return []
  const lines = activeFile.value.content.split('\n')
  const hits: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes(q)) hits.push(i + 1)
  }
  return hits
})

function scrollToLine(lineNo: number) {
  nextTick(() => {
    const vp = codeViewportRef.value
    if (!vp) return
    const row = vp.querySelector(`[data-line="${lineNo}"]`) as HTMLElement | null
    if (row) {
      const targetTop = Math.max(0, row.offsetTop - 72)
      vp.scrollTo({ top: targetTop, behavior: 'smooth' })
    }
  })
}

function applyJumpIfMatching() {
  const jr = props.jumpRequest
  if (!jr || !bundle.value || jr.moduleId !== bundle.value.moduleId) return

  const targetFile = bundle.value.files.find((f) => f.id === jr.file)
  if (targetFile) {
    activeFileId.value = targetFile.id
  }

  const fileObj = targetFile ?? activeFile.value
  if (!fileObj) return

  if (jr.funcName) {
    const sym = fileObj.symbols.find((s) => s.name === jr.funcName)
    if (sym) {
      selectedFunc.value = sym.name
      highlightRange.value = { start: sym.startLine, end: sym.endLine }
      scrollToLine(sym.startLine)
      return
    }
  }
  if (jr.startLine) {
    highlightRange.value = { start: jr.startLine, end: jr.endLine ?? jr.startLine }
    scrollToLine(jr.startLine)
  }
}

async function fetchBundle(modId: ModuleId) {
  loading.value = true
  loadError.value = ''
  try {
    const loaded = await loadModuleSourceBundle(modId)
    if (props.moduleId !== modId) return
    bundle.value = loaded
    // 若无外部跳转，默认优先打开 protocal.c / reader.c / tag.c / UARTS1.c 等核心业务文件
    const preferred =
      loaded.files.find((f) => /protocal\.c$|reader\.c$|tag\.c$|UARTS1\.c$/i.test(f.id)) ?? loaded.files[0]
    activeFileId.value = preferred?.id ?? ''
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
  () => props.moduleId,
  (id) => {
    void fetchBundle(id)
  },
  { immediate: true },
)

watch(
  () => props.jumpRequest,
  () => {
    applyJumpIfMatching()
  },
  { deep: true },
)

function selectFile(fileId: string) {
  activeFileId.value = fileId
  selectedFunc.value = ''
  highlightRange.value = null
  searchHitIdx.value = 0
  nextTick(() => {
    codeViewportRef.value?.scrollTo({ top: 0 })
  })
}

function jumpToSymbol(funcName: string) {
  selectedFunc.value = funcName
  if (!activeFile.value || !funcName) {
    highlightRange.value = null
    return
  }
  const sym = activeFile.value.symbols.find((s) => s.name === funcName)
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

async function copyCurrentCode() {
  if (!activeFile.value) return
  try {
    let text = activeFile.value.content
    let label = activeFile.value.id
    if (highlightRange.value) {
      const lines = activeFile.value.content.split('\n')
      text = lines.slice(highlightRange.value.start - 1, highlightRange.value.end).join('\n')
      label = `${activeFile.value.id} (L${highlightRange.value.start}-${highlightRange.value.end})`
    }
    await navigator.clipboard.writeText(text)
    emit('notify', 'ok', `已复制 ${label} 源码到剪贴板`)
  } catch {
    emit('notify', 'warn', '当前浏览器环境限制剪贴板写入，请手动选中复制。')
  }
}

function isHighlighted(lineNo: number): boolean {
  if (!highlightRange.value) return false
  return lineNo >= highlightRange.value.start && lineNo <= highlightRange.value.end
}

function isSearchHit(lineNo: number): boolean {
  return searchHits.value.includes(lineNo)
}
</script>

<template>
  <div class="source-explorer">
    <!-- 模块真实工程架构说明 -->
    <div v-if="bundle" class="arch-banner">
      <div class="arch-top">
        <strong>Keil / 上位机真实工程：{{ bundle.projectName }}</strong>
        <span class="mcu-pill">{{ bundle.mcu }}</span>
      </div>
      <p class="arch-note">{{ bundle.archNote }}</p>
    </div>

    <!-- 协议帧 → 源码联动「一条报文的一生」调用链卡片 -->
    <div v-if="jumpRequest && jumpRequest.moduleId === moduleId" class="trace-card">
      <div class="trace-head">
        <div>
          <span class="trace-badge">协议 ↔ 源码联动</span>
          <strong>{{ jumpRequest.title }}</strong>
        </div>
        <button type="button" class="trace-close" title="关闭追踪提示" @click="emit('clear-jump')">×</button>
      </div>
      <code v-if="jumpRequest.frameHex" class="trace-hex">{{ jumpRequest.frameHex }}</code>
      <div v-if="jumpRequest.callChain?.length" class="call-chain">
        <template v-for="(node, idx) in jumpRequest.callChain" :key="idx">
          <span class="chain-node">{{ node }}</span>
          <span v-if="idx < jumpRequest.callChain.length - 1" class="chain-arrow">→</span>
        </template>
      </div>
      <p v-if="jumpRequest.summary" class="trace-summary">{{ jumpRequest.summary }}</p>
      <div class="trace-foot">
        <small v-if="jumpRequest.keyBytesNote">📌 {{ jumpRequest.keyBytesNote }}</small>
        <button
          v-if="jumpRequest.secondary"
          type="button"
          class="btn-outline mini-jump-btn"
          @click="emit('jump-anchor', jumpRequest.secondary!)"
        >
          ↳ {{ jumpRequest.secondary.label }}
        </button>
      </div>
    </div>

    <!-- 加载/报错状态 -->
    <div v-if="loading" class="source-loading">正在按需加载官方真实工程源码（UTF-8）...</div>
    <div v-else-if="loadError" class="status-banner err">
      {{ loadError }}
      <button type="button" class="btn-outline" @click="fetchBundle(moduleId)">重试</button>
    </div>

    <template v-else-if="bundle && activeFile">
      <!-- 工程文件树标签 -->
      <div class="file-tabs">
        <button
          v-for="f in bundle.files"
          :key="f.id"
          type="button"
          class="file-tab"
          :class="{ active: activeFile.id === f.id, csharp: f.lang === 'csharp' }"
          :title="f.role"
          @click="selectFile(f.id)"
        >
          <span>{{ f.id }}</span>
          <small>{{ f.lineCount }}L</small>
        </button>
      </div>

      <div class="file-role-bar">
        <span>📄 <strong>{{ activeFile.id }}</strong> — {{ activeFile.role }}</span>
      </div>

      <!-- 函数目录跳转 + 页内搜索 + 复制 -->
      <div class="source-toolbar">
        <select
          class="func-select"
          :value="selectedFunc"
          aria-label="函数大纲跳转"
          @change="jumpToSymbol(($event.target as HTMLSelectElement).value)"
        >
          <option value="">函数目录 ({{ activeFile.symbols.length }} 个函数)...</option>
          <option v-for="sym in activeFile.symbols" :key="sym.name + sym.startLine" :value="sym.name">
            {{ sym.name }}() · L{{ sym.startLine }}-{{ sym.endLine }}
          </option>
        </select>

        <div class="source-search">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="搜关键字 (如 CRC / 0x3c)..."
            @keydown.enter.prevent="stepSearch(1)"
          />
          <span v-if="searchQuery.trim()" class="hit-count">
            {{ searchHits.length ? `${searchHitIdx + 1}/${searchHits.length}` : '0' }}
          </span>
          <button type="button" class="mini-btn" :disabled="!searchHits.length" @click="stepSearch(-1)">↑</button>
          <button type="button" class="mini-btn" :disabled="!searchHits.length" @click="stepSearch(1)">↓</button>
        </div>

        <button type="button" class="btn-outline mini-copy-btn" @click="copyCurrentCode">
          {{ highlightRange ? '复制高亮段' : '复制全文' }}
        </button>
      </div>

      <!-- 带行号与语法着色的源码视图 -->
      <div ref="codeViewportRef" class="code-viewer-shell">
        <div
          v-for="(lineHtml, idx) in highlightedLines"
          :key="idx"
          class="code-line"
          :data-line="idx + 1"
          :class="{
            'is-hl': isHighlighted(idx + 1),
            'is-hit': isSearchHit(idx + 1),
          }"
        >
          <span class="line-no">{{ idx + 1 }}</span>
          <span class="line-code" v-html="lineHtml"></span>
        </div>
      </div>
    </template>
  </div>
</template>

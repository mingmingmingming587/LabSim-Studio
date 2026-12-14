<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  evaluateGenericChallenge,
  type ChallengeEvalResult,
  type GenericSourceChallengeSpec,
} from './challenges'
import type { SourceJumpRequest } from './platform'

const props = defineProps<{
  challenges: GenericSourceChallengeSpec[]
  completedMap: Record<string, boolean>
  activeChapter: string
}>()

const emit = defineEmits<{
  (e: 'open-real-source', req: SourceJumpRequest): void
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const selectedId = ref(
  props.challenges.find((c) => c.chapter === props.activeChapter)?.id ?? props.challenges[0]?.id ?? '',
)
const answersMap = reactive<Record<string, Record<string, string>>>({})
const evalResult = ref<ChallengeEvalResult | null>(null)
const showHints = ref(false)
const showSolution = ref(false)

watch(
  () => props.activeChapter,
  (ch) => {
    const match = props.challenges.find((c) => c.chapter === ch)
    if (match) selectedId.value = match.id
  },
)

const current = computed(
  () => props.challenges.find((c) => c.id === selectedId.value) ?? props.challenges[0],
)

function ensureAnswers(ch: GenericSourceChallengeSpec): Record<string, string> {
  if (!answersMap[ch.id]) {
    const init: Record<string, string> = {}
    for (const b of ch.blanks) init[b.key] = b.initialValue
    answersMap[ch.id] = init
  }
  return answersMap[ch.id]
}

const currentAnswers = computed(() => (current.value ? ensureAnswers(current.value) : {}))
const solvedTotal = computed(() => props.challenges.filter((c) => Boolean(props.completedMap[c.id])).length)

const parsedTemplateLines = computed(() => {
  if (!current.value) return []
  return current.value.template.split('\n').map((line) => {
    const parts: ({ type: 'text'; text: string } | { type: 'blank'; key: string })[] = []
    const re = /\{\{([A-Za-z0-9_]+)\}\}/g
    let lastIdx = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(line)) !== null) {
      if (m.index > lastIdx) parts.push({ type: 'text', text: line.slice(lastIdx, m.index) })
      parts.push({ type: 'blank', key: m[1] })
      lastIdx = m.index + m[0].length
    }
    if (lastIdx < line.length) parts.push({ type: 'text', text: line.slice(lastIdx) })
    return parts
  })
})

watch(selectedId, () => {
  evalResult.value = null
  showHints.value = false
  showSolution.value = false
})

function submitChallenge() {
  if (!current.value) return
  const res = evaluateGenericChallenge(current.value, currentAnswers.value)
  evalResult.value = res
  if (res.ok) {
    props.completedMap[current.value.id] = true
    emit('notify', 'ok', `恭喜通关 ${current.value.code}《${current.value.title}》`)
  } else {
    emit('notify', 'warn', `已答对 ${res.passedCount}/${res.totalCount} 处，可查看提示或对照源码。`)
  }
}

function resetCurrent() {
  if (!current.value) return
  const reset: Record<string, string> = {}
  for (const b of current.value.blanks) reset[b.key] = b.initialValue
  answersMap[current.value.id] = reset
  evalResult.value = null
  showSolution.value = false
}

function fillSolution() {
  if (!current.value) return
  const next: Record<string, string> = {}
  for (const b of current.value.blanks) next[b.key] = b.referenceAnswer
  answersMap[current.value.id] = next
  showSolution.value = true
  evalResult.value = evaluateGenericChallenge(current.value, next)
}

function jumpSource() {
  if (!current.value) return
  emit('open-real-source', {
    moduleId: current.value.moduleId,
    file: current.value.file,
    funcName: current.value.funcName,
    label: `${current.value.file}`,
  })
}
</script>

<template>
  <div v-if="current" class="challenge-studio">
    <div class="challenge-top-card">
      <div class="challenge-progress-row">
        <strong>真实固件源码填空 / 排错闯关</strong>
        <span class="progress-pill">已通关 {{ solvedTotal }} / {{ challenges.length }}</span>
      </div>
      <div class="challenge-bar-track">
        <div class="challenge-bar-fill" :style="{ width: (solvedTotal / challenges.length) * 100 + '%' }"></div>
      </div>
      <div class="challenge-pills">
        <button
          v-for="ch in challenges"
          :key="ch.id"
          type="button"
          class="challenge-pill"
          :class="{ active: selectedId === ch.id, solved: Boolean(completedMap[ch.id]) }"
          @click="selectedId = ch.id"
        >
          <span>{{ ch.code }}</span>
          <small>{{ completedMap[ch.id] ? '✓' : ch.kind === 'bugfix' ? '修' : '填' }}</small>
        </button>
      </div>
    </div>

    <div class="panel-card challenge-card">
      <div class="challenge-head">
        <div class="challenge-tags">
          <span class="exp-badge">{{ current.code }}</span>
          <span class="kind-pill" :class="current.kind">{{ current.kind === 'bugfix' ? '排错修复' : '代码填空' }}</span>
          <span class="diff-pill">{{ current.difficulty }}</span>
          <span v-if="completedMap[current.id]" class="solved-pill">已通关</span>
        </div>
        <button type="button" class="btn-outline mini-jump-btn" @click="jumpSource">
          对照真实源码
        </button>
      </div>

      <h4>{{ current.title }}</h4>
      <p class="desc">{{ current.scenario }}</p>

      <div class="challenge-code-box">
        <div class="challenge-code-head">
          <span>{{ current.file }} {{ current.funcName ? `— ${current.funcName}()` : '' }}</span>
          <small>{{ current.kind === 'bugfix' ? '修改高亮处错误代码' : '补全高亮空缺处代码' }}</small>
        </div>
        <div class="challenge-code-body">
          <div v-for="(parts, lineIdx) in parsedTemplateLines" :key="lineIdx" class="ch-line">
            <span class="line-no">{{ lineIdx + 1 }}</span>
            <span class="ch-line-content">
              <template v-for="(part, pIdx) in parts" :key="pIdx">
                <span v-if="part.type === 'text'">{{ part.text }}</span>
                <input
                  v-else
                  v-model="currentAnswers[part.key]"
                  type="text"
                  class="ch-blank-input"
                  :class="{
                    ok: evalResult?.perBlank[part.key] === true,
                    err: evalResult?.perBlank[part.key] === false,
                  }"
                  :style="{
                    width: ((current.blanks.find((b) => b.key === part.key)?.widthCh ?? 12) + 2) + 'ch',
                  }"
                  spellcheck="false"
                  @keydown.enter="submitChallenge"
                />
              </template>
            </span>
          </div>
        </div>
      </div>

      <div v-if="showHints" class="hint-box">
        <div v-for="b in current.blanks" :key="b.key">
          <strong>[{{ b.key }}]</strong> 提示：<code>{{ b.hint }}</code>
        </div>
      </div>

      <div class="flash-btn-row">
        <button type="button" class="btn-primary" @click="submitChallenge">提交验证</button>
        <button type="button" class="btn-outline" @click="showHints = !showHints">{{ showHints ? '隐藏提示' : '查看提示' }}</button>
        <button type="button" class="btn-outline" @click="fillSolution">参考答案</button>
        <button type="button" class="btn-outline" @click="resetCurrent">重置</button>
      </div>

      <div v-if="evalResult" class="notice-banner" :class="evalResult.ok ? 'ok' : 'warn'">
        {{ evalResult.feedback }}
      </div>
      <div v-if="showSolution" class="arch-banner">
        <strong>原理剖析：</strong>{{ current.explain }}
      </div>
    </div>
  </div>
</template>

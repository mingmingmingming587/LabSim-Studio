<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { ChapterId } from '../core/catalog'
import type { BenchSnapshot } from '../core/simulator'
import type { SourceAnchor } from '../core/sourceCatalog'
import {
  SOURCE_CHALLENGES,
  evaluateSourceChallenge,
  type ChallengeEvalResult,
  type SourceChallengeSpec,
} from '../core/sourceChallenges'

const props = defineProps<{
  state: BenchSnapshot
  activeChapter: ChapterId
}>()

const emit = defineEmits<{
  (e: 'open-real-source', anchor: SourceAnchor): void
  (e: 'open-experiment', expId: string): void
  (e: 'notify', level: 'ok' | 'warn' | 'error' | 'info', msg: string): void
}>()

const selectedId = ref<string>(
  SOURCE_CHALLENGES.find((c) => c.chapter === props.activeChapter)?.id ?? SOURCE_CHALLENGES[0].id,
)
const answersMap = reactive<Record<string, Record<string, string>>>({})
const evalResult = ref<ChallengeEvalResult | null>(null)
const showHints = ref(false)
const showSolution = ref(false)

function ensureAnswers(ch: SourceChallengeSpec): Record<string, string> {
  if (!answersMap[ch.id]) {
    const init: Record<string, string> = {}
    for (const b of ch.blanks) init[b.key] = b.initialValue
    answersMap[ch.id] = init
  }
  return answersMap[ch.id]
}

const current = computed<SourceChallengeSpec>(
  () => SOURCE_CHALLENGES.find((c) => c.id === selectedId.value) ?? SOURCE_CHALLENGES[0],
)

const currentAnswers = computed(() => ensureAnswers(current.value))

const solvedTotal = computed(
  () => SOURCE_CHALLENGES.filter((c) => Boolean(props.state.completedChallenges[c.id])).length,
)

/** 将带 {{key}} 的模板拆分为按行排列的静态文本/输入框片段 */
const parsedTemplateLines = computed(() => {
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

function getBlankMeta(key: string) {
  return current.value.blanks.find((b) => b.key === key)
}

function submitChallenge() {
  const ch = current.value
  const res = evaluateSourceChallenge(ch, currentAnswers.value)
  evalResult.value = res
  if (res.ok) {
    props.state.completedChallenges[ch.id] = true
    emit('notify', 'ok', `🎉 恭喜通关 ${ch.code}《${ch.title}》！`)
  } else {
    emit('notify', 'warn', `已答对 ${res.passedCount}/${res.totalCount} 处，可点击【提示】或对照真实源码检查。`)
  }
}

function resetCurrent() {
  const ch = current.value
  const reset: Record<string, string> = {}
  for (const b of ch.blanks) reset[b.key] = b.initialValue
  answersMap[ch.id] = reset
  evalResult.value = null
  showSolution.value = false
}

function fillReferenceAnswers() {
  const ch = current.value
  const next: Record<string, string> = {}
  for (const b of ch.blanks) next[b.key] = b.referenceAnswer
  answersMap[ch.id] = next
  showSolution.value = true
  evalResult.value = evaluateSourceChallenge(ch, next)
}

function openRelatedRealSource() {
  const ch = current.value
  emit('open-real-source', {
    moduleId: ch.moduleId,
    file: ch.file,
    funcName: ch.funcName,
    label: `${ch.file} · ${ch.funcName}()`,
  })
}
</script>

<template>
  <div class="challenge-studio">
    <!-- 顶部总进度 + 8 关快捷切换条 -->
    <div class="challenge-top-card">
      <div class="challenge-progress-row">
        <strong>真实固件源码填空 / 排错闯关</strong>
        <span class="progress-pill">已通关 {{ solvedTotal }} / {{ SOURCE_CHALLENGES.length }}</span>
      </div>
      <div class="challenge-bar-track">
        <div
          class="challenge-bar-fill"
          :style="{ width: (solvedTotal / SOURCE_CHALLENGES.length) * 100 + '%' }"
        ></div>
      </div>
      <div class="challenge-pills">
        <button
          v-for="ch in SOURCE_CHALLENGES"
          :key="ch.id"
          type="button"
          class="challenge-pill"
          :class="{
            active: selectedId === ch.id,
            solved: Boolean(state.completedChallenges[ch.id]),
          }"
          :title="ch.title"
          @click="selectedId = ch.id"
        >
          <span>{{ ch.code }}</span>
          <small>{{ state.completedChallenges[ch.id] ? '✓' : ch.kind === 'bugfix' ? '修' : '填' }}</small>
        </button>
      </div>
    </div>

    <!-- 当前关卡主体卡片 -->
    <div class="panel-card challenge-card">
      <div class="challenge-head">
        <div class="challenge-tags">
          <span class="exp-badge">{{ current.code }}</span>
          <span class="kind-pill" :class="current.kind">
            {{ current.kind === 'bugfix' ? '🐞 排错修复' : '✍️ 代码填空' }}
          </span>
          <span class="diff-pill">{{ current.difficulty }}</span>
          <span v-if="state.completedChallenges[current.id]" class="solved-pill">✅ 已通关</span>
        </div>
        <button type="button" class="btn-outline mini-jump-btn" @click="openRelatedRealSource">
          📖 对照真实源码 ({{ current.funcName }})
        </button>
      </div>

      <h4>{{ current.title }}</h4>
      <p class="desc">{{ current.scenario }}</p>

      <!-- 交互式真实 C 代码填空区 -->
      <div class="challenge-code-box">
        <div class="challenge-code-head">
          <span>{{ current.file }} — {{ current.funcName }}()</span>
          <small>{{ current.kind === 'bugfix' ? '请直接修改高亮输入框中的错误代码' : '请补全高亮空缺处的 C 代码' }}</small>
        </div>
        <div class="challenge-code-body">
          <div v-for="(parts, lineIdx) in parsedTemplateLines" :key="lineIdx" class="ch-line">
            <span class="line-no">{{ lineIdx + 1 }}</span>
            <span class="ch-line-content">
              <template v-for="(part, pIdx) in parts" :key="pIdx">
                <span v-if="part.type === 'text'" class="ch-text">{{ part.text }}</span>
                <input
                  v-else
                  v-model="currentAnswers[part.key]"
                  type="text"
                  class="ch-blank-input"
                  :class="{
                    ok: evalResult && evalResult.blankResults[part.key] === true,
                    err: evalResult && evalResult.blankResults[part.key] === false,
                  }"
                  :placeholder="getBlankMeta(part.key)?.placeholder ?? ''"
                  :style="{
                    width: Math.max(10, (currentAnswers[part.key]?.length || getBlankMeta(part.key)?.referenceAnswer.length || 8) + 3) + 'ch',
                  }"
                  spellcheck="false"
                  @keydown.enter.prevent="submitChallenge"
                />
              </template>
            </span>
          </div>
        </div>
      </div>

      <!-- 操作按钮栏 -->
      <div class="action-row">
        <button type="button" class="btn-primary" @click="submitChallenge">✅ 提交验证</button>
        <button type="button" class="btn-outline" @click="showHints = !showHints">
          💡 {{ showHints ? '收起提示' : '查看提示' }}
        </button>
        <button type="button" class="btn-outline" @click="fillReferenceAnswers">👁 填入参考答案</button>
        <button type="button" class="btn-ghost" @click="resetCurrent">↺ 重置本题</button>
        <button
          type="button"
          class="btn-outline"
          @click="emit('open-experiment', current.relatedExpId)"
        >
          ⚡ 去对应实验实测
        </button>
      </div>

      <!-- 分项提示 -->
      <div v-if="showHints" class="hint-box">
        <div v-for="b in current.blanks" :key="b.key" class="hint-row">
          <strong>{{ b.label }}：</strong>
          <span>{{ b.hint }}</span>
        </div>
      </div>

      <!-- 判定反馈与原理解析 -->
      <div
        v-if="evalResult"
        class="status-banner"
        :class="{ ok: evalResult.ok, err: !evalResult.ok }"
      >
        <template v-if="evalResult.ok">
          <strong>🎉 验证通过（{{ evalResult.passedCount }}/{{ evalResult.totalCount }}）！</strong>
          {{ current.explanation }}
        </template>
        <template v-else>
          <strong>未完全通过（{{ evalResult.passedCount }}/{{ evalResult.totalCount }}）：</strong>
          请检查红色边框输入项，或点击右上角【对照真实源码】查阅实板实现。
        </template>
      </div>
      <div v-else-if="showSolution" class="status-banner ok">
        <strong>参考解析：</strong>{{ current.explanation }}
      </div>
    </div>
  </div>
</template>

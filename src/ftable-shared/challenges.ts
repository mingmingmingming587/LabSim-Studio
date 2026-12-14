/**
 * 共享 C/ZigBee/STM32 源码填空与排错闯关判分器（被 1号箱与 2号箱共用）
 */
import type { SourceJumpRequest } from './platform.ts'

export interface ChallengeBlankSpec {
  key: string
  hint: string
  initialValue: string
  accept: string[]
  referenceAnswer: string
  widthCh?: number
}

export interface GenericSourceChallengeSpec {
  id: string
  chapter: string
  code: string
  kind: 'fill' | 'bugfix'
  difficulty: '基础' | '进阶' | '综合'
  title: string
  scenario: string
  moduleId: string
  file: string
  funcName: string
  relatedExpId: string
  template: string
  blanks: ChallengeBlankSpec[]
  explain: string
  sourceAnchor?: SourceJumpRequest
}

export interface ChallengeEvalResult {
  ok: boolean
  passedCount: number
  totalCount: number
  perBlank: Record<string, boolean>
  feedback: string
}

function normalizeCodeToken(raw: string): string {
  return raw
    .trim()
    .replace(/;+$/, '')
    .replace(/\s+/g, '')
    .replace(/0[xX]([0-9a-fA-F]+)/g, (_, hex: string) => `0x${hex.toLowerCase()}`)
}

export function evaluateGenericChallenge(
  challenge: GenericSourceChallengeSpec,
  answers: Record<string, string>,
): ChallengeEvalResult {
  const perBlank: Record<string, boolean> = {}
  let passedCount = 0

  for (const blank of challenge.blanks) {
    const userVal = normalizeCodeToken(answers[blank.key] ?? '')
    const matched = blank.accept.some((cand) => normalizeCodeToken(cand) === userVal)
    perBlank[blank.key] = matched
    if (matched) passedCount++
  }

  const totalCount = challenge.blanks.length
  const ok = passedCount === totalCount
  const feedback = ok
    ? `全部 ${totalCount} 处通过编译与逻辑检查！${challenge.explain}`
    : `已通过 ${passedCount}/${totalCount} 处，请对比右侧或“真实源码”进一步检查空缺语法与常数。`

  return { ok, passedCount, totalCount, perBlank, feedback }
}

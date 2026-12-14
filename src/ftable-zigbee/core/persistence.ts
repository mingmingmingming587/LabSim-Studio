/**
 * 1号实验箱（ZigBee）localStorage 自动持久化（刷新不丢）与出厂恢复
 */
import { SLOTS } from '../../ftable-shared/platform.ts'
import { ZB_MODULES, type ZbNodeId } from './catalog.ts'
import { createInitialZbSnapshot, type ZbBenchSnapshot } from './simulator.ts'

const STORAGE_KEY = 'labsim_ftable_zigbee_v1'

export function saveZbSnapshot(snapshot: ZbBenchSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
  } catch {
    // 忽略容量限制或无痕模式报错
  }
}

export function loadZbSnapshot(): ZbBenchSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ZbBenchSnapshot>
    const base = createInitialZbSnapshot()
    if (typeof parsed.power === 'boolean') base.power = parsed.power
    if (parsed.commMode === 'rs232' || parsed.commMode === 'rs485') base.commMode = parsed.commMode
    if (typeof parsed.comPort === 'string') base.comPort = parsed.comPort
    if (typeof parsed.hostBaud === 'number') base.hostBaud = parsed.hostBaud
    if (typeof parsed.serialOpen === 'boolean') base.serialOpen = parsed.serialOpen
    if (typeof parsed.activeExperimentId === 'string') base.activeExperimentId = parsed.activeExperimentId
    if (parsed.topologyMode === 'star' || parsed.topologyMode === 'tree') base.topologyMode = parsed.topologyMode
    if (parsed.debuggerAttachedSlot !== undefined) base.debuggerAttachedSlot = parsed.debuggerAttachedSlot
    if (typeof parsed.envTempC === 'number') base.envTempC = parsed.envTempC
    if (typeof parsed.envHumiPct === 'number') base.envHumiPct = parsed.envHumiPct
    if (typeof parsed.envLux === 'number') base.envLux = parsed.envLux
    if (typeof parsed.envRain === 'boolean') base.envRain = parsed.envRain
    if (Array.isArray(parsed.bindings)) base.bindings = parsed.bindings
    if (Array.isArray(parsed.faultyNodeIds)) base.faultyNodeIds = parsed.faultyNodeIds as ZbNodeId[]
    if (Array.isArray(parsed.serialUartLines)) base.serialUartLines = parsed.serialUartLines.slice(0, 40)
    if (Array.isArray(parsed.packetLogs)) base.packetLogs = parsed.packetLogs.slice(0, 40)
    if (Array.isArray(parsed.eventLogs)) base.eventLogs = parsed.eventLogs.slice(0, 40)
    if (parsed.completedSteps) base.completedSteps = parsed.completedSteps
    if (parsed.completedChallenges) base.completedChallenges = parsed.completedChallenges

    if (parsed.slots) {
      for (const s of SLOTS) {
        const cand = parsed.slots[s.id]
        if (cand && cand in ZB_MODULES) base.slots[s.id] = cand
      }
    }
    if (parsed.nodes) {
      for (const id of Object.keys(ZB_MODULES) as ZbNodeId[]) {
        const pn = parsed.nodes[id]
        if (pn) {
          Object.assign(base.nodes[id], pn)
        }
      }
    }
    return base
  } catch {
    return null
  }
}

export function clearZbSnapshot(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

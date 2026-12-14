/**
 * 2号实验箱（传感器与执行器）localStorage 自动持久化与出厂恢复
 */
import { SLOTS } from '../../ftable-shared/platform.ts'
import { SENSOR_MODULES, type SensorModId } from './catalog.ts'
import { createInitialSensorSnapshot, type SensorBenchSnapshot } from './simulator.ts'

const STORAGE_KEY = 'labsim_ftable_sensor_v1'

export function saveSensorSnapshot(snapshot: SensorBenchSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
  } catch {
    // ignore storage quota errors
  }
}

export function loadSensorSnapshot(): SensorBenchSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SensorBenchSnapshot>
    const base = createInitialSensorSnapshot()

    if (typeof parsed.power === 'boolean') base.power = parsed.power
    if (parsed.busMode === 'rs485' || parsed.busMode === 'rs232') base.busMode = parsed.busMode
    if (typeof parsed.comPort === 'string') base.comPort = parsed.comPort
    if (typeof parsed.hostBaud === 'number') base.hostBaud = parsed.hostBaud
    if (typeof parsed.serialOpen === 'boolean') base.serialOpen = parsed.serialOpen
    if (typeof parsed.activeExperimentId === 'string') base.activeExperimentId = parsed.activeExperimentId
    if (parsed.debuggerAttachedSlot !== undefined) base.debuggerAttachedSlot = parsed.debuggerAttachedSlot
    if (typeof parsed.thermostatAutoEnabled === 'boolean') base.thermostatAutoEnabled = parsed.thermostatAutoEnabled
    if (typeof parsed.radarAutoEnabled === 'boolean') base.radarAutoEnabled = parsed.radarAutoEnabled
    if (parsed.env) Object.assign(base.env, parsed.env)
    if (parsed.act) Object.assign(base.act, parsed.act)
    if (Array.isArray(parsed.telemetryHistory)) base.telemetryHistory = parsed.telemetryHistory.slice(-36)
    if (Array.isArray(parsed.packetLogs)) base.packetLogs = parsed.packetLogs.slice(0, 40)
    if (Array.isArray(parsed.eventLogs)) base.eventLogs = parsed.eventLogs.slice(0, 40)
    if (parsed.completedSteps) base.completedSteps = parsed.completedSteps
    if (parsed.completedChallenges) base.completedChallenges = parsed.completedChallenges

    if (parsed.slots) {
      for (const s of SLOTS) {
        const cand = parsed.slots[s.id]
        if (cand && cand in SENSOR_MODULES) base.slots[s.id] = cand
      }
    }
    if (parsed.modules) {
      for (const id of Object.keys(SENSOR_MODULES) as SensorModId[]) {
        if (parsed.modules[id]) Object.assign(base.modules[id], parsed.modules[id])
      }
    }
    return base
  } catch {
    return null
  }
}

export function clearSensorSnapshot(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

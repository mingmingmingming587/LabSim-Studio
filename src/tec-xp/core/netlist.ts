import { BOARD_PINS, HEADER_MAP, INTERNAL_FIXED_TRACES, PIN_MAP } from './boardDef.ts'
import type { LogicVal, NetConflict, WireConnection } from './types.ts'

export interface NetSolveResult {
  pinValues: Record<string, LogicVal>
  pinNetId: Record<string, number>
  netMembers: Map<number, string[]>
  conflicts: NetConflict[]
  shortCircuit: boolean
}

interface CompiledNet {
  netId: number
  members: string[]
  hasPower: boolean
  hasGround: boolean
}

/**
 * Union-Find + Four-Value ('0' | '1' | 'Z' | 'X') Digital Netlist Solver.
 * Supports arbitrary stackable single wires, 4P/8P/20P ribbon cables,
 * fixed PCB traces, tri-state bus contention detection, and VCC-GND short-circuit protection.
 */
export class NetlistSolver {
  private parent: Map<string, string> = new Map()
  private pinNetId: Record<string, number> = {}
  private netMembers: Map<number, string[]> = new Map()
  private compiledNets: CompiledNet[] = []

  constructor() {
    this.rebuildTopology([])
  }

  private find(x: string): string {
    let root = x
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root) ?? root
    }
    let curr = x
    while (curr !== root) {
      const nxt = this.parent.get(curr) ?? root
      this.parent.set(curr, root)
      curr = nxt
    }
    return root
  }

  private union(a: string, b: string): void {
    if (!this.parent.has(a) || !this.parent.has(b)) return
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }

  rebuildTopology(wires: WireConnection[]): void {
    this.parent.clear()
    for (const p of BOARD_PINS) {
      this.parent.set(p.id, p.id)
    }
    // Apply fixed PCB traces (e.g., ZIF socket <-> header, LED socket <-> header, GND/VCC planes)
    for (const [a, b] of INTERNAL_FIXED_TRACES) {
      this.union(a, b)
    }
    // Apply user wires and multi-pin ribbon cables
    for (const w of wires) {
      if (w.kind === 'single') {
        this.union(w.fromPin, w.toPin)
      } else {
        const hA = HEADER_MAP[w.fromHeader]
        const hB = HEADER_MAP[w.toHeader]
        if (!hA || !hB) continue
        const count = Math.min(w.width, hA.pinIds.length, hB.pinIds.length)
        for (let i = 0; i < count; i++) {
          const bIdx = w.reversed ? count - 1 - i : i
          this.union(hA.pinIds[i], hB.pinIds[bIdx])
        }
      }
    }

    // Build contiguous net IDs and member lists
    const rootToId = new Map<string, number>()
    let nextId = 1
    this.pinNetId = {}
    this.netMembers = new Map()
    for (const p of BOARD_PINS) {
      const r = this.find(p.id)
      let nid = rootToId.get(r)
      if (nid === undefined) {
        nid = nextId++
        rootToId.set(r, nid)
        this.netMembers.set(nid, [])
      }
      this.pinNetId[p.id] = nid
      this.netMembers.get(nid)!.push(p.id)
    }

    // Pre-compile flat array for ultra-fast simulation ticks
    this.compiledNets = []
    for (const [netId, members] of this.netMembers.entries()) {
      let hasPower = false
      let hasGround = false
      for (let i = 0; i < members.length; i++) {
        const dir = PIN_MAP[members[i]]?.dir
        if (dir === 'power') hasPower = true
        else if (dir === 'ground') hasGround = true
      }
      this.compiledNets.push({ netId, members, hasPower, hasGround })
    }
  }

  arePinsConnected(pinA: string, pinB: string): boolean {
    const na = this.pinNetId[pinA]
    const nb = this.pinNetId[pinB]
    return na !== undefined && na === nb
  }

  areHeadersConnected(headerA: string, headerB: string, bitCount?: number): boolean {
    const hA = HEADER_MAP[headerA]
    const hB = HEADER_MAP[headerB]
    if (!hA || !hB) return false
    const n = bitCount ?? Math.min(hA.pinIds.length, hB.pinIds.length)
    for (let i = 0; i < n; i++) {
      if (!this.arePinsConnected(hA.pinIds[i], hB.pinIds[i])) return false
    }
    return true
  }

  getNetMembersForPin(pinId: string): string[] {
    const nid = this.pinNetId[pinId]
    if (nid === undefined) return [pinId]
    return this.netMembers.get(nid) ?? [pinId]
  }

  /**
   * Resolve 4-value logic for every pin given a map of active pin drivers.
   * Multiple drivers on the same net resolve cleanly:
   * - All 'Z' -> 'Z'
   * - Single value ('0' or '1') -> that value
   * - Both '0' and '1' -> 'X' (bus contention or short circuit if VCC+GND)
   */
  resolve(drivers: Record<string, LogicVal>, mainPower: boolean): NetSolveResult {
    const pinValues: Record<string, LogicVal> = {}
    const conflicts: NetConflict[] = []
    let shortCircuit = false

    const nets = this.compiledNets
    for (let n = 0; n < nets.length; n++) {
      const net = nets[n]
      const members = net.members
      let hasZero = net.hasGround
      let hasOne = mainPower && net.hasPower
      if (!mainPower && net.hasPower) hasZero = true
      let hasX = false

      for (let i = 0; i < members.length; i++) {
        const d = drivers[members[i]]
        if (d === undefined || d === 'Z') continue
        if (d === '0') hasZero = true
        else if (d === '1') hasOne = true
        else if (d === 'X') hasX = true
      }

      let resolved: LogicVal = 'Z'
      if (mainPower && net.hasPower && net.hasGround) {
        resolved = 'X'
        shortCircuit = true
        conflicts.push({
          netId: net.netId,
          kind: 'short_circuit',
          pinIds: members,
          drivers: [],
          message: '严重警告：检测到 VCC (+5V) 与 GND 直接短路！已触发虚拟电源过流保护。',
        })
      } else if (hasX || (hasZero && hasOne)) {
        resolved = 'X'
        const activeDrivers: Array<{ pinId: string; val: LogicVal }> = []
        for (let i = 0; i < members.length; i++) {
          const pid = members[i]
          const pdef = PIN_MAP[pid]
          let d: LogicVal = drivers[pid] ?? 'Z'
          if (pdef?.dir === 'power') d = mainPower ? '1' : '0'
          if (pdef?.dir === 'ground') d = '0'
          if (d !== 'Z') activeDrivers.push({ pinId: pid, val: d })
        }
        const names = activeDrivers
          .slice(0, 4)
          .map((d) => `${PIN_MAP[d.pinId]?.label ?? d.pinId}=${d.val}`)
          .join(' vs ')
        conflicts.push({
          netId: net.netId,
          kind: 'bus_contention',
          pinIds: members,
          drivers: activeDrivers,
          message: `总线竞争冲突 (X态)：${names}`,
        })
      } else if (hasOne) {
        resolved = '1'
      } else if (hasZero) {
        resolved = '0'
      }

      for (let i = 0; i < members.length; i++) {
        pinValues[members[i]] = resolved
      }
    }

    return {
      pinValues,
      pinNetId: this.pinNetId,
      netMembers: this.netMembers,
      conflicts,
      shortCircuit,
    }
  }
}

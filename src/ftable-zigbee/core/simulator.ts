/**
 * 1号实验箱（ZigBee）全链路仿真内核：
 * 支持节点装配、电源开关、CC Debugger 10P IAR 烧录、星状/树状自组网与自愈、
 * 广播/组播/绑定单播、TI Z-Sensor 15B 帧、SHT10 无线采集、0x06 0x5B 声光控制及 V2.4 透传
 */
import { reactive } from 'vue'
import { SLOTS, type SlotId } from '../../ftable-shared/platform.ts'
import {
  ZB_EXPERIMENTS,
  ZB_MODULES,
  type ZbNodeId,
  type ZbRole,
} from './catalog.ts'
import { compileZbFirmwareSource, createDefaultZbConfig, type ZbFirmwareConfig } from './firmware.ts'
import {
  buildFrame,
  buildTransparentConfigResp,
  buildTransparentSensorFrame,
  buildZSensorFrame,
  bytesToHex,
  dissectZigbeeHex,
  hexToBytes,
} from './protocol.ts'

export interface ZbNodeRuntime {
  id: ZbNodeId
  flashed: boolean
  isCustomFirmware: boolean
  firmwareVersion: string
  sourceCode: string
  firmwareConfig: ZbFirmwareConfig
  online: boolean
  joined: boolean
  shortAddr: number | null
  parentId: ZbNodeId | null
  hopCount: number
  rssiDbm: number
  inFlashGroup: boolean
  txCount: number
  rxCount: number
  alarmOn: boolean
  ledFlashUntil: number
  txPulseUntil: number
  joinStatusNote: string
}

export interface ZbBindingEntry {
  id: string
  srcId: ZbNodeId
  dstId: ZbNodeId
  clusterId: number
  createdAt: string
}

export interface ZbPacketLog {
  id: string
  timestamp: string
  direction: 'TX' | 'RX' | 'AIR'
  channelLabel: string
  summary: string
  hex: string
  asciiPreview?: string
  note?: string
}

export interface ZbEventEntry {
  id: string
  timestamp: string
  level: 'info' | 'ok' | 'warn' | 'error'
  message: string
}

export interface ZbBenchSnapshot {
  power: boolean
  commMode: 'rs232' | 'rs485'
  comPort: string
  hostBaud: number
  serialOpen: boolean
  slots: Record<SlotId, ZbNodeId | null>
  debuggerAttachedSlot: SlotId | null
  activeExperimentId: string
  topologyMode: 'star' | 'tree'
  nodes: Record<ZbNodeId, ZbNodeRuntime>
  bindings: ZbBindingEntry[]
  faultyNodeIds: ZbNodeId[]
  envTempC: number
  envHumiPct: number
  envLux: number
  envRain: boolean
  serialUartLines: string[]
  packetLogs: ZbPacketLog[]
  eventLogs: ZbEventEntry[]
  completedSteps: Record<string, boolean>
  completedChallenges: Record<string, boolean>
}

export interface ZbActionResult {
  ok: boolean
  message: string
  hex?: string
}

function nowTimeStr(): string {
  const d = new Date()
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':') + '.' + String(d.getMilliseconds()).padStart(3, '0')
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createInitialZbSnapshot(): ZbBenchSnapshot {
  const slots = {} as Record<SlotId, ZbNodeId | null>
  for (const s of SLOTS) slots[s.id] = null

  const nodes = {} as Record<ZbNodeId, ZbNodeRuntime>
  ;(Object.keys(ZB_MODULES) as ZbNodeId[]).forEach((id) => {
    const spec = ZB_MODULES[id]
    nodes[id] = {
      id,
      flashed: true,
      isCustomFirmware: false,
      firmwareVersion: 'ZStack-2.4.0',
      sourceCode: spec.defaultFirmwareCode,
      firmwareConfig: createDefaultZbConfig(id),
      online: false,
      joined: false,
      shortAddr: id === 'zbCoord' ? 0x0000 : null,
      parentId: null,
      hopCount: 0,
      rssiDbm: -42,
      inFlashGroup: true,
      txCount: 0,
      rxCount: 0,
      alarmOn: false,
      ledFlashUntil: 0,
      txPulseUntil: 0,
      joinStatusNote: '未插槽',
    }
  })

  return {
    power: false,
    commMode: 'rs232',
    comPort: 'COM4',
    hostBaud: 57600,
    serialOpen: false,
    slots,
    debuggerAttachedSlot: null,
    activeExperimentId: 'zb-exp1',
    topologyMode: 'star',
    nodes,
    bindings: [],
    faultyNodeIds: [],
    envTempC: 26.4,
    envHumiPct: 58.2,
    envLux: 420,
    envRain: false,
    serialUartLines: [],
    packetLogs: [],
    eventLogs: [],
    completedSteps: {},
    completedChallenges: {},
  }
}

export interface ZbCrossBoxBridge {
  resolveSlot?: (nodeId: ZbNodeId) => SlotId | null
  onQuickSetup?: (expId: string) => boolean
  onResetToFactory?: () => boolean
  onDispatchExternalFrame?: (hex: string) => ZbActionResult | null
  onStateSync?: (
    kind: 'install' | 'detach' | 'power' | 'commMode' | 'serialOpen' | 'hostBaud' | 'debugger',
    payload?: Record<string, unknown>,
  ) => void
}

export function createZbSimulator(initial?: ZbBenchSnapshot, bridge?: ZbCrossBoxBridge) {
  let activeBridge: ZbCrossBoxBridge | null = bridge ?? null
  const state = reactive<ZbBenchSnapshot>(initial ?? createInitialZbSnapshot())

  function logEvent(level: ZbEventEntry['level'], message: string) {
    state.eventLogs.unshift({ id: uid('zevt'), timestamp: nowTimeStr(), level, message })
    if (state.eventLogs.length > 80) state.eventLogs.length = 80
  }

  function logPacket(entry: Omit<ZbPacketLog, 'id' | 'timestamp'>) {
    state.packetLogs.unshift({ id: uid('zpkt'), timestamp: nowTimeStr(), ...entry })
    if (state.packetLogs.length > 80) state.packetLogs.length = 80
  }

  function pushUartLine(line: string) {
    state.serialUartLines.unshift(`[${nowTimeStr()}] ${line}`)
    if (state.serialUartLines.length > 60) state.serialUartLines.length = 60
  }

  function markStep(stepId: string) {
    state.completedSteps[stepId] = true
  }

  function getInstalledSlot(id: ZbNodeId): SlotId | null {
    if (activeBridge?.resolveSlot) {
      const s = activeBridge.resolveSlot(id)
      if (s !== undefined) return s
    }
    for (const s of SLOTS) {
      if (state.slots[s.id] === id) return s.id
    }
    return null
  }

  /** 重新计算整个 ZigBee PAN 网络拓扑关联关系（协调器、路由器、终端多跳/星状、失配判定与自愈） */
  function recomputeNetwork() {
    const installedIds = (Object.keys(ZB_MODULES) as ZbNodeId[]).filter(
      (id) => Boolean(getInstalledSlot(id)),
    )

    for (const id of Object.keys(ZB_MODULES) as ZbNodeId[]) {
      const node = state.nodes[id]
      const slot = getInstalledSlot(id)
      if (!slot) {
        node.online = false
        node.joined = false
        node.shortAddr = null
        node.parentId = null
        node.hopCount = 0
        node.joinStatusNote = '未装入底座槽位'
        continue
      }
      if (!state.power) {
        node.online = false
        node.joined = false
        node.shortAddr = null
        node.parentId = null
        node.hopCount = 0
        node.joinStatusNote = '底座 12V 未上电'
        continue
      }
      if (!node.flashed) {
        node.online = false
        node.joined = false
        node.shortAddr = null
        node.parentId = null
        node.joinStatusNote = '芯片空白无固件'
        continue
      }
      if (state.faultyNodeIds.includes(id)) {
        node.online = false
        node.joined = false
        node.shortAddr = null
        node.parentId = null
        node.joinStatusNote = '模拟射频故障 / 掉线'
        continue
      }
      node.online = true
    }

    // 1. 寻找 Coordinator
    const coordId = installedIds.find(
      (id) => state.nodes[id].online && state.nodes[id].firmwareConfig.role === 'COORDINATOR',
    )

    if (!coordId) {
      for (const id of installedIds) {
        if (state.nodes[id].online) {
          state.nodes[id].joined = false
          state.nodes[id].shortAddr = null
          state.nodes[id].parentId = null
          state.nodes[id].joinStatusNote = '搜索 PAN 协调器中 (无协调器)...'
        }
      }
      return
    }

    const coord = state.nodes[coordId]
    const activePan = coord.firmwareConfig.panId === 0xffff ? 0x0015 : coord.firmwareConfig.panId
    const activeChannel = coord.firmwareConfig.channel
    coord.joined = true
    coord.shortAddr = 0x0000
    coord.parentId = null
    coord.hopCount = 0
    coord.rssiDbm = -28
    coord.joinStatusNote = `协调器建网就绪 (PAN 0x${activePan.toString(16).toUpperCase().padStart(4, '0')} · CH${activeChannel})`

    // 2. 先关联所有在线 Router 到 Coordinator
    const joinedRouters: ZbNodeId[] = []
    for (const id of installedIds) {
      if (id === coordId) continue
      const n = state.nodes[id]
      if (!n.online || n.firmwareConfig.role !== 'ROUTER') continue
      if (n.firmwareConfig.channel !== activeChannel) {
        n.joined = false
        n.shortAddr = null
        n.parentId = null
        n.joinStatusNote = `信道失配 (当前CH${n.firmwareConfig.channel} != 协调器CH${activeChannel})`
        continue
      }
      if (n.firmwareConfig.panId !== 0xffff && n.firmwareConfig.panId !== activePan) {
        n.joined = false
        n.shortAddr = null
        n.parentId = null
        n.joinStatusNote = `PAN 失配 (0x${n.firmwareConfig.panId.toString(16).toUpperCase().padStart(4, '0')} != 0x${activePan.toString(16).toUpperCase().padStart(4, '0')})`
        continue
      }
      n.joined = true
      n.shortAddr = ZB_MODULES[id].defaultShortAddr
      n.parentId = coordId
      n.hopCount = 1
      n.rssiDbm = -44
      n.joinStatusNote = `已关联 Coordinator (1跳 · 0x${n.shortAddr.toString(16).toUpperCase().padStart(4, '0')})`
      joinedRouters.push(id)
    }

    // 3. 再关联 EndDevice：star 直连协调器；tree 优先关联兼容 Router（支持多跳与 R1 断线重选 R2 自愈）
    for (const id of installedIds) {
      if (id === coordId) continue
      const n = state.nodes[id]
      if (!n.online || n.firmwareConfig.role === 'ROUTER') continue
      if (n.firmwareConfig.role === 'COORDINATOR') {
        n.joined = false
        n.shortAddr = null
        n.parentId = null
        n.joinStatusNote = '冲突：同网存在两个 Coordinator'
        continue
      }
      if (n.firmwareConfig.channel !== activeChannel) {
        n.joined = false
        n.shortAddr = null
        n.parentId = null
        n.joinStatusNote = `信道失配 (CH${n.firmwareConfig.channel} != CH${activeChannel})`
        continue
      }
      if (n.firmwareConfig.panId !== 0xffff && n.firmwareConfig.panId !== activePan) {
        n.joined = false
        n.shortAddr = null
        n.parentId = null
        n.joinStatusNote = `PAN 失配`
        continue
      }

      let chosenParent: ZbNodeId = coordId
      let hops = 1
      if (state.topologyMode === 'tree' && joinedRouters.length > 0) {
        if (id === 'zbEnd3' && joinedRouters.includes('zbRouter2')) {
          chosenParent = 'zbRouter2'
        } else {
          chosenParent = joinedRouters[0]
        }
        hops = 2
      }

      n.joined = true
      n.shortAddr = ZB_MODULES[id].defaultShortAddr
      n.parentId = chosenParent
      n.hopCount = hops
      n.rssiDbm = hops === 2 ? -56 : -48
      const parentAddrHex =
        chosenParent === coordId
          ? '0x0000'
          : `0x${(state.nodes[chosenParent].shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')}`
      n.joinStatusNote = `已入网 (${hops}跳 · 父节点 ${parentAddrHex})`
    }
  }

  function installModule(nodeId: ZbNodeId, slotId: SlotId): ZbActionResult {
    if (state.power) {
      return { ok: false, message: '严禁带电热插拔！请先关闭实验台 12V 电源后再安装模块。' }
    }
    const slot = SLOTS.find((s) => s.id === slotId)
    if (!slot || slot.size !== 'small') {
      return { ok: false, message: `${slotId} 为大槽扩展区，ZigBee 节点模块请吸附至小槽 SL01T – SL06T。` }
    }
    const prevSlot = getInstalledSlot(nodeId)
    if (prevSlot) state.slots[prevSlot] = null
    if (state.slots[slotId]) {
      const displaced = state.slots[slotId]!
      if (state.debuggerAttachedSlot === slotId) state.debuggerAttachedSlot = null
      logEvent('info', `已替换槽位 ${slotId} 上原模块【${ZB_MODULES[displaced].shortName}】`)
    }
    state.slots[slotId] = nodeId
    recomputeNetwork()
    logEvent('ok', `已吸附安装【${ZB_MODULES[nodeId].name}】至 ${slotId}`)
    if (getInstalledSlot('zbCoord') && getInstalledSlot('zbSensor1')) {
      markStep('zb1-install')
      if (getInstalledSlot('zbSensor2')) markStep('zb2-install')
    }
    activeBridge?.onStateSync?.('install', { nodeId, slotId })
    return { ok: true, message: `已将 ${ZB_MODULES[nodeId].shortName} 吸附到 ${slotId}` }
  }

  function detachModule(slotId: SlotId): ZbActionResult {
    if (state.power) {
      return { ok: false, message: '安全联锁：请先断开实验台 12V 电源再拆卸模块！' }
    }
    const id = state.slots[slotId]
    if (!id) {
      if (activeBridge?.onStateSync) {
        activeBridge.onStateSync('detach', { slotId })
        return { ok: true, message: `已清理 ${slotId}` }
      }
      return { ok: false, message: `${slotId} 当前为空。` }
    }
    state.slots[slotId] = null
    if (state.debuggerAttachedSlot === slotId) state.debuggerAttachedSlot = null
    recomputeNetwork()
    logEvent('info', `已从 ${slotId} 拆下【${ZB_MODULES[id].shortName}】`)
    activeBridge?.onStateSync?.('detach', { slotId })
    return { ok: true, message: `已拆下 ${ZB_MODULES[id].shortName}` }
  }

  function setPower(on: boolean) {
    state.power = on
    recomputeNetwork()
    if (on) {
      logEvent('ok', 'F-Table 12V 电源已开启：ZigBee 节点启动 OSAL 与 ZDO_STATE_CHANGE 扫描入网')
      if (state.nodes.zbCoord.joined) {
        pushUartLine(`Coordinator Network ok (PAN=0x${(state.nodes.zbCoord.firmwareConfig.panId === 0xffff ? 0x0015 : state.nodes.zbCoord.firmwareConfig.panId).toString(16).toUpperCase().padStart(4, '0')}, CH=${state.nodes.zbCoord.firmwareConfig.channel})`)
      }
      if (getInstalledSlot('zbCoord') && getInstalledSlot('zbSensor1')) markStep('zb1-install')
      if (getInstalledSlot('zbCoord') && getInstalledSlot('zbSensor1') && getInstalledSlot('zbSensor2')) markStep('zb2-install')
    } else {
      for (const id of Object.keys(state.nodes) as ZbNodeId[]) {
        state.nodes[id].alarmOn = false
      }
      logEvent('info', 'F-Table 电源已切断，全部射频与串口电路断电。')
    }
    activeBridge?.onStateSync?.('power', { on })
  }

  function setCommMode(mode: 'rs232' | 'rs485') {
    state.commMode = mode
    logEvent('info', `通信总线切换为 ${mode.toUpperCase()}`)
    activeBridge?.onStateSync?.('commMode', { mode })
  }

  function openSerial(open: boolean) {
    state.serialOpen = open
    if (open) {
      logEvent('ok', `串口 ${state.comPort} 已打开 (${state.hostBaud}-8-n-1)`)
      markStep('zb1-open')
      if (state.hostBaud === 57600) markStep('zb6-serial')
    } else {
      logEvent('info', `串口 ${state.comPort} 已关闭`)
    }
    activeBridge?.onStateSync?.('serialOpen', { open })
  }

  function attachDebugger(slotId: SlotId | null) {
    state.debuggerAttachedSlot = slotId
    if (slotId && state.slots[slotId]) {
      logEvent('info', `CC Debugger 10P 排线已连接至 ${slotId}【${ZB_MODULES[state.slots[slotId]!].shortName}】`)
    }
    activeBridge?.onStateSync?.('debugger', { slotId })
  }

  function setTopologyMode(mode: 'star' | 'tree') {
    state.topologyMode = mode
    recomputeNetwork()
    logEvent('ok', `网络拓扑策略切换为：${mode === 'tree' ? '树状多跳 (C←R←E)' : '星状直连 (C←E/R)'}`)
  }

  function toggleNodeFault(nodeId: ZbNodeId) {
    if (state.faultyNodeIds.includes(nodeId)) {
      state.faultyNodeIds = state.faultyNodeIds.filter((x) => x !== nodeId)
      logEvent('ok', `恢复节点【${ZB_MODULES[nodeId].shortName}】射频供电与入网能力`)
    } else {
      state.faultyNodeIds = [...state.faultyNodeIds, nodeId]
      logEvent('warn', `模拟断线：节点【${ZB_MODULES[nodeId].shortName}】射频离线`)
    }
    recomputeNetwork()
  }

  function triggerNetworkSelfHeal(): ZbActionResult {
    recomputeNetwork()
    const check = ensureCoordReady()
    if (!check.ok) return check
    markStep('zb4-heal')
    const joinedNodes = (Object.keys(state.nodes) as ZbNodeId[]).filter(
      (id) => id !== 'zbCoord' && state.nodes[id].joined,
    )
    for (const id of joinedNodes) {
      const n = state.nodes[id]
      const pAddr = n.parentId ? state.nodes[n.parentId].shortAddr ?? 0 : 0
      const frame = buildZSensorFrame(n.shortAddr ?? 0, state.envTempC, pAddr)
      logPacket({
        direction: 'RX',
        channelLabel: `${ZB_MODULES[id].shortName} 15B 自愈重连`,
        summary: `SAddr=0x${(n.shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')} -> PAddr=0x${pAddr.toString(16).toUpperCase().padStart(4, '0')} (${n.hopCount}跳)`,
        hex: frame.hex,
      })
    }
    logEvent('ok', `ZigBee 网络自愈完成，共 ${joinedNodes.length} 个在线节点完成父节点重新绑定`)
    return { ok: true, message: `自愈完成：${joinedNodes.length} 节点已同步路由表` }
  }

  function compileAndFlashNode(nodeId: ZbNodeId, sourceCode: string): ZbActionResult & { logs: string[] } {
    const slot = getInstalledSlot(nodeId)
    if (!slot || state.debuggerAttachedSlot !== slot) {
      return {
        ok: false,
        message: `请先将该模块装入底座并在其卡片上连接【CC Debugger 10P】调试排线后再烧录！`,
        logs: ['Error: SmartRF CC Debugger 未连接或未检测到目标 CC2530 芯片。'],
      }
    }
    const res = compileZbFirmwareSource(nodeId, sourceCode)
    if (!res.ok || !res.config) {
      logEvent('error', `${ZB_MODULES[nodeId].shortName} IAR 编译失败 (${res.errors.length} 错误)`)
      return { ok: false, message: res.errors[0] ?? '编译错误', logs: res.logs }
    }
    const node = state.nodes[nodeId]
    node.sourceCode = sourceCode
    node.firmwareConfig = res.config
    node.flashed = true
    node.isCustomFirmware = true
    node.firmwareVersion = `Custom-${res.config.role.slice(0, 1)}·CH${res.config.channel}`
    recomputeNetwork()
    logEvent('ok', `CC Debugger 烧录成功：${ZB_MODULES[nodeId].shortName} -> ${res.hexName} (PAN=0x${res.config.panId.toString(16).toUpperCase().padStart(4, '0')}, CH${res.config.channel})`)
    return { ok: true, message: `烧录成功 (${res.hexName})`, logs: res.logs }
  }

  function eraseNodeFirmware(nodeId: ZbNodeId): ZbActionResult {
    const slot = getInstalledSlot(nodeId)
    if (!slot || state.debuggerAttachedSlot !== slot) {
      return { ok: false, message: '请先接入 CC Debugger 再擦除 Flash。' }
    }
    state.nodes[nodeId].flashed = false
    state.nodes[nodeId].firmwareVersion = 'BLANK'
    recomputeNetwork()
    logEvent('warn', `已擦除【${ZB_MODULES[nodeId].shortName}】CC2530 Flash`)
    return { ok: true, message: 'Flash 已擦除' }
  }

  function ensureCoordReady(): ZbActionResult {
    if (!state.power) return { ok: false, message: '实验箱未上电，请先开启 12V 电源。' }
    if (!state.serialOpen) return { ok: false, message: '串口尚未打开，请先点击【打开串口】。' }
    const coord = state.nodes.zbCoord
    if (!getInstalledSlot('zbCoord') || !coord.joined) {
      return { ok: false, message: '协调器未装配或未完成建网，无法作为 PC 汇聚网关收发。' }
    }
    if (coord.firmwareConfig.baudRate !== state.hostBaud) {
      return {
        ok: false,
        message: `串口波特率失配：上位机 ${state.hostBaud} bps != 协调器固件 ${coord.firmwareConfig.baudRate} bps（会收到乱码）！`,
      }
    }
    return { ok: true, message: 'OK' }
  }

  function sampleNodeAddresses(): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const joined = (Object.keys(state.nodes) as ZbNodeId[]).filter(
      (id) => id !== 'zbCoord' && state.nodes[id].joined,
    )
    if (joined.length === 0) {
      return { ok: false, message: '当前 PAN 中暂无已入网路由器或终端节点。' }
    }
    const coord = state.nodes.zbCoord
    const panHex = (coord.firmwareConfig.panId === 0xffff ? 0x0015 : coord.firmwareConfig.panId)
      .toString(16)
      .toUpperCase()
      .padStart(4, '0')
    for (const id of joined) {
      const n = state.nodes[id]
      const sAddr = (n.shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')
      const pAddr = (n.parentId ? state.nodes[n.parentId].shortAddr ?? 0 : 0).toString(16).toUpperCase().padStart(4, '0')
      const devLabel = n.firmwareConfig.role === 'ROUTER' ? 'R1' : 'E1'
      const ascii = `DEVID:${devLabel}  SAddr:0x${sAddr}  PAddr:0x${pAddr}  PAN:0x${panHex}`
      n.txCount++
      n.txPulseUntil = Date.now() + 900
      pushUartLine(ascii)
      const frame = buildZSensorFrame(n.shortAddr ?? 0, state.envTempC, n.parentId ? state.nodes[n.parentId].shortAddr ?? 0 : 0)
      logPacket({
        direction: 'RX',
        channelLabel: `${ZB_MODULES[id].shortName} → 协调器`,
        summary: ascii,
        hex: frame.hex,
        asciiPreview: ascii,
      })
    }
    coord.rxCount += joined.length
    markStep('zb2-join')
    if (state.topologyMode === 'star') markStep('zb4-star')
    else markStep('zb4-tree')
    return { ok: true, message: `已读取 ${joined.length} 个入网节点的短地址、父地址与 15B Z-Sensor 拓扑帧` }
  }

  function sendBroadcastOrMulticast(mode: 'broadcast' | 'multicast'): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const coord = state.nodes.zbCoord
    const text = mode === 'broadcast' ? 'ALL_NODE:SYNC_PING' : 'GROUP_0001:FLASH_LED'
    const targets = (Object.keys(state.nodes) as ZbNodeId[]).filter((id) => {
      if (id === 'zbCoord') return false
      const n = state.nodes[id]
      if (!n.joined) return false
      return mode === 'broadcast' ? true : n.inFlashGroup
    })
    coord.txCount++
    coord.txPulseUntil = Date.now() + 800
    const now = Date.now()
    for (const id of targets) {
      state.nodes[id].rxCount++
      state.nodes[id].ledFlashUntil = now + 1500
    }
    const bytes = Array.from(text).map((c) => c.charCodeAt(0))
    logPacket({
      direction: 'AIR',
      channelLabel: mode === 'broadcast' ? '全网广播 0xFFFF' : 'APS 组播 0x0001',
      summary: `${mode === 'broadcast' ? 'PERIODIC_CLUSTERID' : 'FLASH_CLUSTERID'} 送达 ${targets.length} 节点`,
      hex: bytesToHex(bytes),
      asciiPreview: text,
    })
    pushUartLine(`[${mode === 'broadcast' ? 'Broadcast' : 'Multicast 0x0001'}] -> ${targets.map((id) => ZB_MODULES[id].shortName).join(', ') || '无成员'}`)
    if (mode === 'broadcast') markStep('zb3-broadcast')
    else markStep('zb3-multicast')
    return { ok: true, message: `${mode === 'broadcast' ? '全网广播' : '组播 0x0001'} 已送达 ${targets.length} 个节点` }
  }

  function toggleGroupMembership(nodeId: ZbNodeId) {
    state.nodes[nodeId].inFlashGroup = !state.nodes[nodeId].inFlashGroup
    markStep('zb3-group-cfg')
    logEvent('info', `${ZB_MODULES[nodeId].shortName} ${state.nodes[nodeId].inFlashGroup ? '已加入' : '已退出'} 组播组 0x0001`)
  }

  function addBindingPair(srcId: ZbNodeId = 'zbSensor1', dstId: ZbNodeId = 'zbSensor2'): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    if (!state.nodes[srcId].joined || !state.nodes[dstId].joined) {
      return { ok: false, message: '源节点与目标节点都必须在线并已加入当前 PAN 网络才可完成绑定！' }
    }
    const existing = state.bindings.find((b) => b.srcId === srcId && b.dstId === dstId)
    if (!existing) {
      state.bindings.push({
        id: uid('bind'),
        srcId,
        dstId,
        clusterId: 0x0001,
        createdAt: nowTimeStr(),
      })
    }
    markStep('zb5-bind')
    logEvent('ok', `协调器 MatchDesc 完成绑定：${ZB_MODULES[srcId].shortName} -> ${ZB_MODULES[dstId].shortName} (Cluster 0x0001)`)
    pushUartLine(`EndDeviceBind: 0x${(state.nodes[srcId].shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')} => 0x${(state.nodes[dstId].shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')}`)
    return { ok: true, message: '节点绑定表建立成功' }
  }

  function sendBoundUnicast(messageText = 'BIND_CMD:TOGGLE'): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    if (state.bindings.length === 0) {
      return { ok: false, message: '当前协调器绑定表为空，请先发起绑定配对 (EndDeviceBindReq)。' }
    }
    const b = state.bindings[0]
    if (!state.nodes[b.srcId].joined || !state.nodes[b.dstId].joined) {
      return { ok: false, message: '绑定链路节点当前离线，请检查电源与槽位状态。' }
    }
    state.nodes[b.srcId].txCount++
    state.nodes[b.dstId].rxCount++
    state.nodes[b.dstId].ledFlashUntil = Date.now() + 1400
    markStep('zb5-send')
    const bytes = Array.from(messageText).map((c) => c.charCodeAt(0))
    logPacket({
      direction: 'AIR',
      channelLabel: '绑定单播 AddrNotPresent',
      summary: `${ZB_MODULES[b.srcId].shortName} -> ${ZB_MODULES[b.dstId].shortName}: ${messageText}`,
      hex: bytesToHex(bytes),
      asciiPreview: messageText,
    })
    pushUartLine(`Bind Unicast RX [${ZB_MODULES[b.dstId].shortName}]: ${messageText}`)
    return { ok: true, message: `绑定报文已精准单播至 ${ZB_MODULES[b.dstId].shortName}` }
  }

  function sendSerialTransparent(text: string): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const payload = text.trim() || 'Hello ZigBee SeaIOT'
    const bytes = Array.from(payload).map((c) => c.charCodeAt(0))
    const coord = state.nodes.zbCoord
    coord.txCount++
    const joined = (Object.keys(state.nodes) as ZbNodeId[]).filter(
      (id) => id !== 'zbCoord' && state.nodes[id].joined,
    )
    for (const id of joined) {
      state.nodes[id].rxCount++
      state.nodes[id].ledFlashUntil = Date.now() + 1000
    }
    pushUartLine(`UART TX -> RF: "${payload}"`)
    if (joined.length > 0) {
      pushUartLine(`Node Echo [${ZB_MODULES[joined[0]].shortName}]: ${payload}`)
    }
    logPacket({
      direction: 'TX',
      channelLabel: 'MT_UART → 无线广播',
      summary: `串口透传 "${payload}" (${joined.length} 节点收悉)`,
      hex: bytesToHex(bytes),
      asciiPreview: payload,
    })
    markStep('zb6-tx')
    return { ok: true, message: `串口数据已通过 Z-Stack 透传至 ${joined.length} 个在线节点` }
  }

  function collectTempHumidity(): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const sensor = state.nodes.zbSensor1.joined
      ? state.nodes.zbSensor1
      : (Object.keys(state.nodes) as ZbNodeId[])
          .map((k) => state.nodes[k])
          .find((n) => n.id !== 'zbCoord' && n.joined)
    if (!sensor) {
      return { ok: false, message: '暂无已入网 ZigBee 传感节点，请检查 CC2530 传感模块 I 槽位与 PAN_ID。' }
    }
    const tStr = state.envTempC.toFixed(1)
    const hStr = state.envHumiPct.toFixed(1)
    const uartLine = `气温:${tStr} ℃, 湿度:${hStr}% RH (From 0x${(sensor.shortAddr ?? 0).toString(16).toUpperCase().padStart(4, '0')})`
    sensor.txCount += 2
    state.nodes.zbCoord.rxCount += 2
    sensor.txPulseUntil = Date.now() + 900
    pushUartLine(uartLine)
    const tRaw = Math.round(state.envTempC * 10)
    const hRaw = Math.round(state.envHumiPct * 10)
    const fT = buildFrame({
      localId: ZB_MODULES[sensor.id].rs485Addr,
      targetId: [0, 0, 0, 0],
      cmdType: 0x82,
      cmdCategory: 0x04,
      cmdCode: 0x02,
      payload: [0x00, 0x00, (tRaw >> 8) & 0xff, tRaw & 0xff],
    })
    const fH = buildFrame({
      localId: ZB_MODULES[sensor.id].rs485Addr,
      targetId: [0, 0, 0, 0],
      cmdType: 0x82,
      cmdCategory: 0x04,
      cmdCode: 0x1c,
      payload: [0x00, 0x00, (hRaw >> 8) & 0xff, hRaw & 0xff],
    })
    logPacket({
      direction: 'RX',
      channelLabel: 'SHT10 温湿度无线回传',
      summary: uartLine,
      hex: `${fT.hex}\n${fH.hex}`,
      asciiPreview: uartLine,
    })
    markStep('zb7-collect')
    return { ok: true, message: uartLine, hex: fT.hex }
  }

  function controlRemoteAlarm(turnOn: boolean, targetId: ZbNodeId = 'zbSensor2'): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const target = state.nodes[targetId]
    if (!target.joined) {
      return { ok: false, message: `目标节点【${ZB_MODULES[targetId].shortName}】未入网或已离线！` }
    }
    const downFrame = buildFrame({
      targetId: ZB_MODULES[targetId].rs485Addr,
      cmdCategory: 0x06,
      cmdCode: 0x5b,
      payload: [turnOn ? 0x01 : 0x02],
    })
    const upFrame = buildFrame({
      localId: ZB_MODULES[targetId].rs485Addr,
      targetId: [0, 0, 0, 0],
      cmdType: 0x82,
      cmdCategory: 0x06,
      cmdCode: 0x5c,
      payload: [turnOn ? 0x01 : 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0],
    })
    target.alarmOn = turnOn
    target.rxCount++
    state.nodes.zbCoord.txCount++
    logPacket({
      direction: 'TX',
      channelLabel: '下发泛太声光控制',
      summary: `0x06 0x5B -> ${ZB_MODULES[targetId].shortName} (${turnOn ? '开启声光报警' : '关闭报警'})`,
      hex: downFrame.hex,
    })
    logPacket({
      direction: 'RX',
      channelLabel: '节点无线应答',
      summary: `0x06 0x5C 状态=${turnOn ? 'ALARM_ON' : 'ALARM_OFF'}`,
      hex: upFrame.hex,
    })
    pushUartLine(`HalBeepOnOff(${turnOn ? 'ON' : 'OFF'}) @ ${ZB_MODULES[targetId].shortName}`)
    markStep(turnOn ? 'zb8-on' : 'zb8-off')
    return { ok: true, message: `${ZB_MODULES[targetId].shortName} 声光报警器已${turnOn ? '开启' : '关闭'}`, hex: downFrame.hex }
  }

  function runTransparentQueryConfig(): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const reqHex = 'CC BB BB DD'
    const coord = state.nodes.zbCoord
    const pan = coord.firmwareConfig.panId === 0xffff ? 0x0015 : coord.firmwareConfig.panId
    const respBytes = buildTransparentConfigResp(coord.firmwareConfig.channel, pan)
    const respHex = bytesToHex(respBytes)
    logPacket({
      direction: 'TX',
      channelLabel: 'V2.4 参数查询',
      summary: '读取当前协调器信道与 PAN_ID',
      hex: reqHex,
    })
    logPacket({
      direction: 'RX',
      channelLabel: 'V2.4 参数应答',
      summary: `CH=${coord.firmwareConfig.channel} (0x${coord.firmwareConfig.channel.toString(16).toUpperCase()}) · PAN_ID=0x${pan.toString(16).toUpperCase().padStart(4, '0')}`,
      hex: respHex,
    })
    markStep('zb9-query')
    return { ok: true, message: `V2.4 参数：CH=${coord.firmwareConfig.channel}, PAN_ID=0x${pan.toString(16).toUpperCase().padStart(4, '0')}`, hex: respHex }
  }

  function runTransparentReportSensor(typeChar: 'E' | 'C' | 'A' = 'E'): ZbActionResult {
    const check = ensureCoordReady()
    if (!check.ok) return check
    const sensor = state.nodes.zbSensor1.joined ? state.nodes.zbSensor1 : state.nodes.zbSensor2
    if (!sensor.joined) {
      return { ok: false, message: '请先安装并入网传感节点。' }
    }
    let dataBytes: number[] = []
    let summary = ''
    if (typeChar === 'E') {
      const hInt = Math.floor(state.envHumiPct)
      const tInt = Math.floor(state.envTempC)
      dataBytes = [hInt & 0xff, Math.round((state.envHumiPct - hInt) * 10), tInt & 0xff, Math.round((state.envTempC - tInt) * 10)]
      summary = `V2.4 'E' 温湿度透明上传 (${state.envTempC.toFixed(1)}°C / ${state.envHumiPct.toFixed(1)}%RH + 8B IEEE)`
    } else if (typeChar === 'C') {
      const luxScaled = Math.min(255, Math.round(state.envLux / 10))
      dataBytes = [luxScaled]
      summary = `V2.4 'C' 光照透明上传 (${state.envLux} lux + 8B IEEE)`
    } else {
      dataBytes = [state.envRain ? 0x01 : 0x00, 0x55]
      summary = `V2.4 'A' 雨露状态上传 (${state.envRain ? '检测到雨露 0x01' : '干燥 0x00'} + 8B IEEE)`
    }
    const pAddr = sensor.parentId ? state.nodes[sensor.parentId].shortAddr ?? 0 : 0
    const built = buildTransparentSensorFrame({
      parentAddr: pAddr,
      origAddr: sensor.shortAddr ?? 0,
      typeChar,
      dataBytes,
      ieeeHex: ZB_MODULES[sensor.id].ieeeAddr,
    })
    sensor.txCount++
    state.nodes.zbCoord.rxCount++
    logPacket({
      direction: 'RX',
      channelLabel: `V2.4 类型 '${typeChar}' 透传帧`,
      summary,
      hex: built.hex,
    })
    markStep('zb9-report')
    return { ok: true, message: summary, hex: built.hex }
  }

  function sendRawHexFrame(rawHex: string): ZbActionResult {
    const clean = rawHex.trim()
    const bytes = hexToBytes(clean)
    if (!bytes) return { ok: false, message: 'HEX 格式无效（示例：FE 0A 46 87 ... 或 CC BB BB DD）' }
    const check = ensureCoordReady()
    if (!check.ok) return check
    const decoded = dissectZigbeeHex(clean)
    if (!decoded.ok) {
      logPacket({ direction: 'TX', channelLabel: 'RAW 发送 (校验异常)', summary: decoded.error, hex: bytesToHex(bytes) })
      return { ok: false, message: decoded.error }
    }
    logPacket({
      direction: 'TX',
      channelLabel: decoded.protocolName,
      summary: '手动发送合法协议帧',
      hex: bytesToHex(bytes),
    })
    if (bytes[0] === 0xcc && bytes[1] === 0xbb && bytes[2] === 0xbb) {
      return runTransparentQueryConfig()
    }
    const lastSeg = decoded.segments.find((s) => s.label === '指令码')?.bytesHex ?? ''
    if (bytes[0] === 0xfe && bytes.length >= 17 && (bytes[10] === 0x02 || bytes[10] === 0x03) && activeBridge?.onDispatchExternalFrame) {
      const ext = activeBridge.onDispatchExternalFrame(clean)
      if (ext) return ext
    }
    if (lastSeg === '06 5B') {
      const cmd = bytes[15] ?? 0x01
      return controlRemoteAlarm(cmd === 0x01, 'zbSensor2')
    }
    return { ok: true, message: `协议校验通过：${decoded.protocolName}` }
  }

  function setupExperimentQuick(expId: string) {
    if (activeBridge?.onQuickSetup?.(expId)) return
    const exp = ZB_EXPERIMENTS.find((e) => e.id === expId)
    if (!exp) return
    state.activeExperimentId = expId
    const wasPower = state.power
    state.power = false
    for (const s of SLOTS) state.slots[s.id] = null
    const smallSlots: SlotId[] = ['SL01T', 'SL02T', 'SL03T', 'SL04T', 'SL05T', 'SL06T']
    exp.requiredModules.forEach((modId, idx) => {
      if (smallSlots[idx]) {
        state.slots[smallSlots[idx]] = modId
        const n = state.nodes[modId]
        n.flashed = true
        n.firmwareConfig.panId = exp.defaultPanId
        n.firmwareConfig.channel = exp.defaultChannel
        n.firmwareConfig.baudRate = exp.defaultBaud
        n.alarmOn = false
      }
    })
    state.faultyNodeIds = []
    state.hostBaud = exp.defaultBaud
    state.topologyMode = exp.recommendedTopology
    state.serialOpen = true
    state.power = true
    recomputeNetwork()
    logEvent(
      'ok',
      `${wasPower ? '切换并重置' : '一键装配'}【${exp.code} ${exp.title}】：已安装 ${exp.requiredModules.length} 块节点，PAN 0x${exp.defaultPanId.toString(16).toUpperCase().padStart(4, '0')} · CH${exp.defaultChannel} · ${exp.defaultBaud} bps`,
    )
    markStep('zb1-install')
    markStep('zb1-open')
    if (exp.requiredModules.length >= 3) markStep('zb2-install')
    if (state.hostBaud === 57600) markStep('zb6-serial')
  }

  function resetToFactory() {
    if (activeBridge?.onResetToFactory?.()) return
    const fresh = createInitialZbSnapshot()
    Object.assign(state, fresh)
    logEvent('ok', '已执行 1号实验箱（ZigBee）出厂恢复：全部参数与网络状态已清零。')
  }

  function setBridge(b: ZbCrossBoxBridge | null) {
    activeBridge = b
  }

  function setHostBaud(baud: number) {
    state.hostBaud = baud
    activeBridge?.onStateSync?.('hostBaud', { baud })
  }

  return {
    state,
    setBridge,
    setHostBaud,
    logPacket,
    logEvent,
    getInstalledSlot,
    recomputeNetwork,
    installModule,
    detachModule,
    setPower,
    setCommMode,
    openSerial,
    attachDebugger,
    setTopologyMode,
    toggleNodeFault,
    triggerNetworkSelfHeal,
    compileAndFlashNode,
    eraseNodeFirmware,
    sampleNodeAddresses,
    sendBroadcastOrMulticast,
    toggleGroupMembership,
    addBindingPair,
    sendBoundUnicast,
    sendSerialTransparent,
    collectTempHumidity,
    controlRemoteAlarm,
    runTransparentQueryConfig,
    runTransparentReportSensor,
    sendRawHexFrame,
    setupExperimentQuick,
    resetToFactory,
    markStep,
  }
}

export type ZbSimulator = ReturnType<typeof createZbSimulator>

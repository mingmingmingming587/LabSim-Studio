/**
 * OKI M82C51A-2 / Intel 8251 Programmable Communication Interface (USART).
 * Implements authentic TEC-XP-II serial initialization (4EH mode -> 37H command),
 * Status Register (bit 0 = TxRDY, bit 1 = RxRDY), and TX/RX character queues.
 * Supports both Online (WinPc-Ec16) and Offline (Experiment 7) operation!
 */
export class Usart8251 {
  public initialized = false
  public expectModeWord = true
  public modeWord = 0
  public commandWord = 0
  public txEnabled = false
  public rxEnabled = false
  public rxQueue: number[] = []
  public txHistory: number[] = []
  public lastTxByte: number | null = null
  public lastRxByte: number | null = null
  public txBusyTicks = 0
  private onTxCallback?: (byte: number) => void

  constructor(onTx?: (byte: number) => void) {
    this.onTxCallback = onTx
  }

  setOnTx(cb: (byte: number) => void): void {
    this.onTxCallback = cb
  }

  reset(autoInitForMonitor = false): void {
    this.txBusyTicks = 0
    this.lastTxByte = null
    this.lastRxByte = null
    if (autoInitForMonitor) {
      this.expectModeWord = false
      this.modeWord = 0x4e
      this.commandWord = 0x37
      this.initialized = true
      this.txEnabled = true
      this.rxEnabled = true
    } else {
      this.expectModeWord = true
      this.modeWord = 0
      this.commandWord = 0
      this.initialized = false
      this.txEnabled = false
      this.rxEnabled = false
    }
  }

  /** Push a character typed on PC terminal keyboard into 8251 RX buffer */
  pushHostKey(charCode: number): void {
    this.rxQueue.push(charCode & 0xff)
  }

  /** Tick down simulated serial TX shift time */
  tick(): void {
    if (this.txBusyTicks > 0) this.txBusyTicks--
  }

  /** Read from 8251: cd=0 -> Data (port 80H), cd=1 -> Status (port 81H) */
  read(cd: 0 | 1, consumeRx = true): number {
    if (cd === 1) {
      // Status register: bit 0 = TxRDY, bit 1 = RxRDY, bit 2 = TxEMPTY
      const txRdy = this.initialized && this.txEnabled && this.txBusyTicks === 0 ? 1 : 0
      const rxRdy = this.rxQueue.length > 0 ? 1 : 0
      const txEmpty = this.txBusyTicks === 0 ? 1 : 0
      return (txEmpty << 2) | (rxRdy << 1) | txRdy
    }
    // Data read (port 80H)
    if (this.rxQueue.length === 0) return this.lastRxByte ?? 0
    const b = consumeRx ? this.rxQueue.shift()! : this.rxQueue[0]
    this.lastRxByte = b
    return b
  }

  /** Write to 8251: cd=0 -> TX Data (port 80H), cd=1 -> Mode/Command (port 81H) */
  write(cd: 0 | 1, value: number): { event: string; txChar?: string } {
    const byte = value & 0xff
    if (cd === 1) {
      if (this.expectModeWord) {
        this.modeWord = byte
        this.expectModeWord = false
        return {
          event:
            byte === 0x4e
              ? '8251 写入方式字 4EH（异步 16x 波特率、8位数据、无校验、1停止位）'
              : `8251 写入方式字 ${byte.toString(16).toUpperCase().padStart(2, '0')}H（提示：标准初始化为 4EH）`,
        }
      }
      // Command word
      if (byte & 0x40) {
        // Internal reset bit (bit 6)
        this.reset(false)
        return { event: '8251 收到内部复位命令 (IR=1)，等待重新写入方式字' }
      }
      this.commandWord = byte
      this.txEnabled = Boolean(byte & 0x01)
      this.rxEnabled = Boolean(byte & 0x04)
      this.initialized = this.modeWord === 0x4e && this.txEnabled
      return {
        event: `8251 写入命令字 ${byte.toString(16).toUpperCase().padStart(2, '0')}H（TxEN=${this.txEnabled ? 1 : 0}, RxEN=${this.rxEnabled ? 1 : 0}${this.initialized ? '，初始化完成' : ''}）`,
      }
    }

    // Data write (port 80H)
    if (!this.txEnabled) {
      return { event: `8251 尚未完成初始化/未使能发送（忽略写入 ${byte.toString(16).toUpperCase().padStart(2, '0')}H）` }
    }
    this.lastTxByte = byte
    this.txHistory.push(byte)
    if (this.txHistory.length > 512) this.txHistory.shift()
    this.txBusyTicks = 1
    const ch = byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : byte === 0x0d || byte === 0x0a ? '\n' : ''
    if (this.onTxCallback) this.onTxCallback(byte)
    return {
      event: `8251 发送字符 '${ch || `0x${byte.toString(16).toUpperCase()}`}' (ASCII ${byte.toString(16).toUpperCase().padStart(2, '0')}H)`,
      txChar: ch,
    }
  }
}

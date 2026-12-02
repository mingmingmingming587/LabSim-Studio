import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  asciiToBytes,
  buildFrame,
  bytesToHex,
  calcCrc8,
  decodeEm4100ConfigBytes,
  encodeEm4100ConfigBytes,
  hexToBytes,
  parseFrame,
  uint16ToBytes,
  uint32ToBytes,
} from '../src/ftable-rfid/core/protocol.ts'
import { compileFirmwareSource } from '../src/ftable-rfid/core/firmware.ts'
import { createDefaultUiState, hydrateWorkspace, serializeWorkspace } from '../src/ftable-rfid/core/persistence.ts'
import { FTableSimulator } from '../src/ftable-rfid/core/simulator.ts'
import { EXPERIMENTS, MODULES, type ModuleId } from '../src/ftable-rfid/core/catalog.ts'
import { highlightSourceLines } from '../src/ftable-rfid/core/cHighlighter.ts'
import {
  EXPERIMENT_SOURCE_LINKS,
  getAllCommandMappings,
  resolveSourceForFrame,
  type ModuleSourceBundle,
} from '../src/ftable-rfid/core/sourceCatalog.ts'
import { SOURCE_CHALLENGES, evaluateSourceChallenge } from '../src/ftable-rfid/core/sourceChallenges.ts'

test('Fantai CRC8 matches official lab manual frames byte-for-byte', () => {
  const manualFrames = [
    'FE 1F 0A 0F 00 00 00 00 00 00 03 01 0C 17 01 00 4F FF', // 125K 串口测试请求
    'FE 1F 82 0F 00 00 03 01 00 00 00 00 0C 18 01 01 93 FF', // 125K 串口测试响应
    'FE 1F 0A 17 00 00 00 00 00 00 03 02 0C 17 01 00 CE FF', // 13.56M 串口测试请求
    'FE 1F 0A 07 00 00 00 00 00 00 03 02 0C 99 01 01 8C FF', // 13.56M 切 ISO15693
    'FE 1F 0A 25 00 00 00 00 00 00 03 02 0C C3 0C 01 01 FF FF FF FF FF FF 69 78 4C 05 47 FF', // 14443A 扇区1块1认证
    'FE 1F 82 34 00 00 03 02 00 00 00 00 0C BC 04 69 78 4C 05 18 FF', // 14443A 防碰撞读卡响应
    'FE 1F 0A 50 00 00 00 00 00 00 03 03 0C 27 01 00 99 FF', // 900M 获取信息
    'FE 1F 0A 00 00 00 03 03 00 00 00 00 0C 97 01 01 42 FF', // 900M ETC 进站上报
    'FE 1F 0A 44 00 00 00 00 00 00 03 04 0C 43 07 81 12 12 12 37 01 01 B3 FF', // 2.4G 阅读器参数设置
    'FE 1F 83 41 00 00 03 04 00 00 00 00 0C 4E 0A 81 22 23 24 81 22 23 24 01 39 4E FF', // 2.4G 寻卡应答
    'FE 1F 0A 0C 00 00 00 00 00 00 03 06 0C 71 01 00 9A FF', // 条码读取版本
    'FE 1F 0A 00 00 00 03 06 00 00 00 00 0C 7D 02 00 64 51 FF', // 条码上传 ftpay-0100 金额 100（实板 rand=0x00，CRC8=0x51）
    'FE 1F 0A 2F 00 00 00 00 00 00 03 06 0C 83 06 31 32 33 34 35 36 BE FF', // 条码下发 6 位密码
    'FE 1F 82 2F 00 00 03 06 00 00 00 00 0C 84 03 01 31 9A 11 FF', // 条码扣款成功应答
    'FE 1F 0A 52 00 00 00 00 00 00 03 05 0C 17 01 00 8C FF', // 指纹串口测试
  ]
  for (const hex of manualFrames) {
    const parsed = parseFrame(hex)
    assert.equal(parsed.ok, true, `Failed to parse official frame: ${hex}`)
  }

  // Corrupt CRC must fail
  const bad = parseFrame('FE 1F 0A 0F 00 00 00 00 00 00 03 01 0C 17 01 00 4E FF')
  assert.equal(bad.ok, false)

  // buildFrame reproduces exact official frame
  const built = buildFrame({
    random: 0x0f,
    targetId: [0x00, 0x00, 0x03, 0x01],
    cmdCategory: 0x0c,
    cmdCode: 0x17,
    payload: [0x00],
  })
  assert.equal(built.hex, 'FE 1F 0A 0F 00 00 00 00 00 00 03 01 0C 17 01 00 4F FF')
  assert.equal(calcCrc8(hexToBytes('1F 0A 0F 00 00 00 00 00 00 03 01 0C 17 01 00')!), 0x4f)
})

test('EM4100 64-bit Manchester encoder/decoder round-trips custom card numbers', () => {
  const encoded = encodeEm4100ConfigBytes(12, 87654321)
  assert.equal(encoded.length, 8)
  assert.equal(decodeEm4100ConfigBytes(encoded), '0087654321')
  const highVendor = encodeEm4100ConfigBytes(255, 12345678)
  assert.equal(decodeEm4100ConfigBytes(highVendor), '0012345678')
})

test('Hardware specs match STM32F103CBT6, slot safety interlocks, and broadcast addressing', () => {
  for (const id of ['lf125k', 'hf1356m', 'uhf900m', 'fingerprint', 'barcode', 'stepperMotor'] as const) {
    assert.equal(MODULES[id].mcu, 'STM32F103CBT6')
  }
  assert.equal(MODULES.rf24gReader.mcu, 'STM32F103CBT6 + nRF24LE1')

  const sim = new FTableSimulator()
  // All RFID series modules belong to small slots SL01T-SL06T and are rejected in large slots SL07T/SL08T
  assert.equal(sim.installModule('lf125k', 'SL07T').ok, false)
  assert.equal(sim.installModule('lf125k', 'SL01T').ok, true)
  assert.equal(sim.installModule('rf24gTag', 'SL08T').ok, false)
  assert.equal(sim.installModule('rf24gTag', 'SL02T').ok, true)
  // Power ON blocks hot-swap
  sim.setPower(true)
  assert.equal(sim.detachSlot('SL01T').ok, false)
  assert.equal(sim.installModule('hf1356m', 'SL03T').ok, false)

  // Broadcast frame (0x08) addresses installed wired module and replies with its real RS485 address
  sim.setSerialOpen(true)
  const bcast = sim.sendCommand('lf125k', 0x0c, 0x17, [0x00], { broadcast: true })
  assert.equal(bcast.ok, true)
  assert.equal(bytesToHex(bcast.rxFrame!.localId), '00 00 03 01')
})

test('Scheme 2 Keil compile + J-Link flash validates macro bounds including leading-zero PIN', () => {
  const sim = new FTableSimulator()
  sim.installModule('lf125k', 'SL01T')
  sim.setPower(true)
  sim.setSerialOpen(true)

  // Invalid baud fails compile
  assert.equal(
    compileFirmwareSource('lf125k', MODULES.lf125k.defaultFirmwareCode.replace('57600', '12345')).ok,
    false,
  )
  // 2.4G channel > 60 fails compile
  assert.equal(
    compileFirmwareSource('rf24gReader', MODULES.rf24gReader.defaultFirmwareCode.replace('#define RF24G_DEFAULT_CHANNEL 55', '#define RF24G_DEFAULT_CHANNEL 65')).ok,
    false,
  )
  // Barcode PIN with leading zero compiles cleanly and preserves raw 6-digit string
  const zeroPinCompile = compileFirmwareSource(
    'barcode',
    MODULES.barcode.defaultFirmwareCode.replace('#define BARCODE_PAY_PIN       123456', '#define BARCODE_PAY_PIN       012345'),
  )
  assert.equal(zeroPinCompile.ok, true)
  assert.equal(zeroPinCompile.config?.rawExtras?.BARCODE_PAY_PIN, '012345')

  // Must attach J-Link before flashing/erasing
  assert.equal(sim.eraseModuleFlash('lf125k').ok, false)
  assert.equal(sim.attachJLink('SL01T').ok, true)

  // Erase makes chip blank & unresponsive
  assert.equal(sim.eraseModuleFlash('lf125k').ok, true)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x17, [0x00]).ok, false)

  // Edit baud=115200 and addr=0x09, flash via J-Link
  const customCode = MODULES.lf125k.defaultFirmwareCode
    .replace('57600', '115200')
    .replace('0x01', '0x09')
  const flashRes = sim.flashModuleFirmware('lf125k', customCode)
  assert.equal(flashRes.ok, true)

  // Still at hostBaud=57600 -> fails due to baud mismatch
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x17, [0x00]).ok, false)

  // Switch host baud to 115200 -> old address 03:01 does not answer, new address 03:09 answers!
  sim.setHostBaud(115200)
  assert.equal(
    sim.sendCommand('lf125k', 0x0c, 0x17, [0x00], { overrideTargetAddr: [0, 0, 3, 1] }).ok,
    false,
  )
  const okRes = sim.sendCommand('lf125k', 0x0c, 0x17, [0x00])
  assert.equal(okRes.ok, true)
  assert.equal(okRes.rxFrame?.localId[3], 0x09)
})

test('Official manual raw hex replay: 13.56M 0x99/0xC3/0xC5/0xC7/wallet match real firmware byte-for-byte', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('hf-3')

  // 0x0C 0x99 = 0x01 -> ISO15693 (auto-enables antenna)
  sim.state.modules.hf1356m.antennaOn = false
  const sw15693 = sim.sendRawHex('FE 1F 0A 07 00 00 00 00 00 00 03 02 0C 99 01 01 8C FF')
  assert.equal(sw15693.ok, true)
  assert.equal(sim.state.hfProtocol, '15693')
  assert.equal(sim.state.modules.hf1356m.antennaOn, true)

  // 0x0C 0x99 = 0x02 -> ISO14443A
  assert.equal(sim.sendCommand('hf1356m', 0x0c, 0x99, [0x02]).ok, true)
  assert.equal(sim.state.hfProtocol, '14443A')

  // Activate M1 #1 (UID 69 78 4C 05), then replay exact official manual Auth / Write / Read frames
  assert.equal(sim.sendCommand('hf1356m', 0x0c, 0xd3, [0x00]).ok, true)
  assert.equal(
    sim.sendRawHex('FE 1F 0A 25 00 00 00 00 00 00 03 02 0C C3 0C 01 01 FF FF FF FF FF FF 69 78 4C 05 47 FF').ok,
    true,
  )
  assert.equal(
    sim.sendRawHex(
      'FE 1F 0A 3A 00 00 00 00 00 00 03 02 0C C5 13 01 01 10 01 01 01 01 01 01 01 01 01 01 01 01 01 01 01 01 F5 FF',
    ).ok,
    true,
  )
  const rd = sim.sendRawHex('FE 1F 0A 42 00 00 00 00 00 00 03 02 0C C7 03 01 01 10 B2 FF')
  assert.equal(rd.ok, true)
  assert.equal(rd.rxFrame?.payload.length, 19)
  assert.deepEqual(rd.rxFrame?.payload.slice(0, 3), [0x01, 0x01, 0x10])
  assert.equal(rd.data?.blockHex, '01 01 01 01 01 01 01 01 01 01 01 01 01 01 01 01')

  // Replay official manual wallet init (0), recharge (0x1388 = 5000), deduct (0x40 = 64)
  assert.equal(sim.sendRawHex('FE 1F 0A 3A 00 00 00 00 00 00 03 02 0C C9 04 00 00 00 00 38 FF').ok, true)
  assert.equal(sim.sendRawHex('FE 1F 0A 13 00 00 00 00 00 00 03 02 0C CB 04 00 00 13 88 39 FF').ok, true)
  const dec = sim.sendRawHex('FE 1F 0A 08 00 00 00 00 00 00 03 02 0C D1 04 00 00 00 40 9D FF')
  assert.equal(dec.ok, true)
  // Real firmware 0x0C 0xD2 returns strictly 1 byte [0x01]
  assert.deepEqual(dec.rxFrame?.payload, [0x01])
  const bal = sim.sendCommand('hf1356m', 0x0c, 0xcd, [0x00])
  assert.equal(bal.data?.balanceFen, 4936)
  // Block 0x3C mirrors Mifare Value Block format (valLE + ~valLE + valLE + 3C C3 3C C3)
  assert.deepEqual(sim.state.hfM1Cards[0].blocks[0x3c].slice(12), [0x3c, 0xc3, 0x3c, 0xc3])
})

test('Official manual raw hex replay: 900M UHF freq, stop=0x02, 14B UII lock/RW, and ETC 0x97 upload', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('uhf-5')

  // Official freq set 0x00 -> CN920; 0x01 -> CN840; 0x05 -> rejected
  assert.equal(sim.sendRawHex('FE 1F 0A 50 00 00 00 00 00 00 03 03 0C 3D 07 00 00 00 00 00 00 00 02 FF').ok, true)
  assert.equal(sim.state.uhfRegion, 'CN920')
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x3d, [0x01, 0, 0, 0, 0, 0, 0]).ok, true)
  assert.equal(sim.state.uhfRegion, 'CN840')
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x3d, [0x05, 0, 0, 0, 0, 0, 0]).ok, false)

  // Polling: 0x01 start, 0x00 rejected, 0x02 stop!
  assert.equal(sim.sendRawHex('FE 1F 0A 21 00 00 00 00 00 00 03 03 0C 03 03 01 01 03 D6 FF').ok, true)
  assert.equal(sim.state.uhfPollingMode, 'single')
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x03, [0x00, 0x01, 0x03]).ok, false)
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x03, [0x02, 0x01, 0x03]).ok, true)
  assert.equal(sim.state.uhfPollingMode, 'off')

  // Single inventory returns 14B UII [30 00 + 12B EPC]
  const inv = sim.sendCommand('uhf900m', 0x0c, 0x01, [0x00])
  assert.equal(inv.ok, true)
  assert.equal(inv.rxFrame?.payload.length, 14)
  const uii = inv.rxFrame!.payload

  // Lock USER (area=5) with 14B UII (19B total = 0x13); area=0 rejected
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x35, [0, ...uii, 0, 0, 0, 0]).ok, false)
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x35, [5, ...uii, 0, 0, 0, 0]).ok, true)
  // Locked USER rejects write (0x2D with 14B UII)
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x2d, [3, 0, 2, 2, 0xde, 0xad, 0xbe, 0xef, ...uii, 0, 0, 0, 0]).ok, false)
  // Unlock USER (0x37 area=5) -> write & read succeed; read with wrong pwd rejected
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x37, [5, ...uii, 0, 0, 0, 0]).ok, true)
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x2d, [3, 0, 2, 2, 0xde, 0xad, 0xbe, 0xef, ...uii, 0, 0, 0, 0]).ok, true)
  assert.equal(sim.sendCommand('uhf900m', 0x0c, 0x31, [3, 0, 2, 2, ...uii, 9, 9, 9, 9]).ok, false)
  const uhfRd = sim.sendCommand('uhf900m', 0x0c, 0x31, [3, 0, 2, 2, ...uii, 0, 0, 0, 0])
  assert.equal(uhfRd.ok, true)
  assert.equal(uhfRd.data?.readHex, 'DE AD BE EF')

  // ETC 0x0C 0x95 emits 0x0C 0x96 ACK followed immediately by official 0x0C 0x97 UPLOAD frame!
  const etc = sim.sendRawHex('FE 1F 0A 36 00 00 00 00 00 00 03 03 0C 95 01 01 DA FF')
  assert.equal(etc.ok, true)
  assert.equal(sim.state.protocolLogs[0].direction, 'UPLOAD')
  assert.equal(sim.state.protocolLogs[0].hex, 'FE 1F 0A 00 00 00 03 03 00 00 00 00 0C 97 01 01 42 FF')
})

test('Official manual raw hex replay: 2.4G nRF24LE1 1-based rate/power, air-rate mismatch, and 0x4E payload', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('rf24g-2')

  // Official manual set reader param (ch=55, rate=1, power=1)
  assert.equal(sim.sendRawHex('FE 1F 0A 44 00 00 00 00 00 00 03 04 0C 43 07 81 12 12 12 37 01 01 B3 FF').ok, true)
  // Channel > 60, rate 0, power 0 or 5 must be rejected
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x43, [0x81, 0x12, 0x12, 0x12, 61, 1, 1]).ok, false)
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x43, [0x81, 0x12, 0x12, 0x12, 55, 0, 1]).ok, false)
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x43, [0x81, 0x12, 0x12, 0x12, 55, 1, 0]).ok, false)

  // Search tag: 0x0C 0x4E payload = [4B tagId, 4B tagId, 0x01, 0x39] (3.13V)
  const found = sim.sendRawHex('FE 1F 0B 41 00 00 00 00 00 00 03 04 0C 4D 01 00 06 FF')
  assert.equal(found.ok, true)
  assert.deepEqual(found.rxFrame?.payload, [0x82, 0x22, 0x23, 0x24, 0x82, 0x22, 0x23, 0x24, 0x01, 0x39])
  assert.equal(found.data?.voltageV, 3.13)

  // Air-rate mismatch blocks wireless communication even when channel matches!
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x43, [0x81, 0x12, 0x12, 0x12, 55, 2, 1]).ok, true)
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x4d, [0], { forward: true }).ok, false)
  // Match rate back to 1 -> official set-tag frame succeeds
  assert.equal(sim.sendCommand('rf24gReader', 0x0c, 0x43, [0x81, 0x12, 0x12, 0x12, 55, 1, 1]).ok, true)
  assert.equal(
    sim.sendRawHex('FE 1F 0B 40 00 00 00 00 00 00 03 04 0C 49 0B 82 22 23 24 82 21 22 23 37 01 01 2C FF').ok,
    true,
  )
  assert.equal(bytesToHex(sim.state.rf24gTagId), '82 21 22 23')
})

test('Official manual raw hex replay: Barcode enums, ftpay-0100=100(0x0064), and 0xFF error reply', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('bc-4')

  assert.equal(sim.sendRawHex('FE 1F 0A 24 00 00 00 00 00 00 03 06 0C 73 01 05 A2 FF').ok, true)
  assert.equal(sim.state.barcodeReadMode, 'sense')
  assert.equal(sim.sendRawHex('FE 1F 0A 54 00 00 00 00 00 00 03 06 0C 75 01 04 B0 FF').ok, true)
  assert.equal(sim.state.barcodeIntervalMs, 2000)
  assert.equal(sim.sendCommand('barcode', 0x0c, 0x75, [0x05]).ok, false) // >4 rejected
  assert.equal(sim.sendRawHex('FE 1F 0A 38 00 00 00 00 00 00 03 06 0C 77 01 01 3C FF').ok, true)
  assert.equal(sim.sendCommand('barcode', 0x0c, 0x77, [0x00]).ok, false) // 0 rejected
  assert.equal(sim.sendCommand('barcode', 0x0c, 0x79, [0x03]).ok, true) // 3 = disable 1D
  assert.equal(sim.triggerBarcodeScan('bc-1d-ean').ok, false)
  assert.equal(sim.sendRawHex('FE 1F 0A 16 00 00 00 00 00 00 03 06 0C 79 01 01 79 FF').ok, true)
  assert.equal(sim.triggerBarcodeScan('bc-1d-ean').ok, true)

  // Recharge (0x0888 = 2184), start payment, scan ftpay-0100 -> uploads 0x00 0x64 (100 fen)
  const balStart = sim.state.barcodeBalanceFen
  assert.equal(sim.sendRawHex('FE 1F 0A 26 00 00 00 00 00 00 03 06 0C 7B 02 08 88 74 FF').ok, true)
  assert.equal(sim.state.barcodeBalanceFen, balStart + 0x0888)
  assert.equal(sim.sendCommand('barcode', 0x0c, 0x81, [0x00]).ok, true)
  assert.equal(sim.triggerBarcodeScan('bc-pay-100').ok, true)
  assert.equal(sim.state.barcodePendingPayFen, 100)
  assert.equal(sim.state.protocolLogs[0].hex, 'FE 1F 0A 00 00 00 03 06 00 00 00 00 0C 7D 02 00 64 51 FF')

  // Wrong PIN returns 1-byte [0xFF]; official PIN frame deducts 100 fen
  const wrongPin = sim.sendCommand('barcode', 0x0c, 0x83, asciiToBytes('000000'))
  assert.equal(wrongPin.ok, false)
  assert.deepEqual(wrongPin.rxFrame?.payload, [0xff])
  const okPay = sim.sendRawHex('FE 1F 0A 2F 00 00 00 00 00 00 03 06 0C 83 06 31 32 33 34 35 36 BE FF')
  assert.equal(okPay.ok, true)
  assert.equal(sim.state.barcodeBalanceFen, balStart + 0x0888 - 100)
})

test('125K T5557/EM4100 mutual exclusion, Block0 PWD bit, Fingerprint 0xFF errors, and 31-lab completeness', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('lf-5')
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x19, [0x01]).ok, true)

  // Unformatted T5557 rejects 0x0C 0x01 EM4100 read, allows Block 7 write in non-encrypted mode
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x01, [0x00]).ok, false)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x0b, [0, 7, 1, 4, 0x01, 0x02, 0x03, 0x04]).ok, true)

  // Encrypt init sets Block0 to 00 28 01 1F; decrypt restores 00 28 01 17
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x13, [1, 2, 3, 4]).ok, true)
  const t5557 = sim.state.lfCards.find((c) => c.id === 'lf-t5557-1')!
  assert.equal(bytesToHex(t5557.blocks[0]), '00 28 01 1F')
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x0b, [0, 1, 1, 4, 0xaa, 0xbb, 0xcc, 0xdd]).ok, false)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x07, [0, 1, 1, 4, 0xaa, 0xbb, 0xcc, 0xdd, 1, 2, 3, 4]).ok, true)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x09, [0, 1, 1, 4, 1, 2, 3, 4]).data?.readHex, 'AA BB CC DD')
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x15, [1, 2, 3, 4]).ok, true)
  assert.equal(bytesToHex(t5557.blocks[0]), '00 28 01 17')

  // Formatting T5557 as EM4100 (0x0C 0x11) enables 0x0C 0x01 read & blocks block R/W until 0x0C 0x05
  const cfg8 = encodeEm4100ConfigBytes(12, 87654321)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x11, cfg8).ok, true)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x01, [0x00]).data?.cardNo, '0087654321')
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x0d, [0, 1, 1, 4]).ok, false)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x05, [0x00, 0x28, 0x01, 0x17]).ok, true)
  assert.equal(sim.sendCommand('lf125k', 0x0c, 0x0d, [0, 1, 1, 4]).ok, true)

  // Fingerprint 2-pass enroll + search + real 0xFF error bytes
  sim.quickSetupExperiment('fp-1')
  sim.state.fingerPresentId = null
  const noFinger = sim.sendCommand('fingerprint', 0x0c, 0x57, [0])
  assert.equal(noFinger.ok, false)
  assert.deepEqual(noFinger.rxFrame?.payload, [0xff])

  sim.state.fingerPresentId = 'fp-user2'
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x57, [0]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x59, [1]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x57, [0]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x59, [2]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x61, [0]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x63, [1, ...uint16ToBytes(5)]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x57, [0]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x59, [1]).ok, true)
  const searchHit = sim.sendCommand('fingerprint', 0x0c, 0x5d, [1, 0, 0, 0, 20])
  assert.equal(searchHit.ok, true)
  assert.equal(searchHit.data?.page, 5)

  // Stranger finger search failure returns [0xFF, 0x00, 0x00]
  sim.state.fingerPresentId = 'fp-stranger'
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x57, [0]).ok, true)
  assert.equal(sim.sendCommand('fingerprint', 0x0c, 0x59, [1]).ok, true)
  const searchMiss = sim.sendCommand('fingerprint', 0x0c, 0x5d, [1, 0, 0, 0, 20])
  assert.equal(searchMiss.ok, false)
  assert.deepEqual(searchMiss.rxFrame?.payload, [0xff, 0x00, 0x00])

  assert.equal(EXPERIMENTS.length, 31)
})

test('Workspace persistence round-trips, migrates legacy saves, and resetToFactory restores defaults', () => {
  const sim = new FTableSimulator()
  sim.quickSetupExperiment('lf-5')
  sim.attachJLink('SL01T')

  const customCode = MODULES.lf125k.defaultFirmwareCode.replace('57600', '115200')
  assert.equal(sim.flashModuleFirmware('lf125k', customCode).ok, true)
  sim.state.barcodeBalanceFen = 4200
  sim.state.fpDatabase[9] = { owner: '测试员', sig: 'FP-SIG-TEST' }

  const ui = createDefaultUiState()
  ui.activeChapter = 'fingerprint'
  ui.activeExpId = 'fp-3'
  ui.rightTab = 'flasher'

  const json = serializeWorkspace(sim.state, ui)
  const restored = hydrateWorkspace(json)
  assert.ok(restored)
  assert.equal(restored.ui.activeChapter, 'fingerprint')
  assert.equal(restored.ui.activeExpId, 'fp-3')
  assert.equal(restored.bench.slots.SL01T, 'lf125k')
  assert.equal(restored.bench.modules.lf125k.firmwareConfig.baudRate, 115200)
  assert.equal(restored.bench.modules.lf125k.isCustomFirmware, true)
  assert.equal(restored.bench.barcodeBalanceFen, 4200)
  assert.equal(restored.bench.fpDatabase[9]?.owner, '测试员')
  assert.ok(restored.bench.protocolLogs.every((l) => !l.hex || Boolean(l.segments)))

  // Legacy saved workspace (uhfRegion='CN', rf24gReaderRate=0, rf24gReaderPower=0) migrates cleanly
  const legacyObj = JSON.parse(json)
  legacyObj.bench.uhfRegion = 'CN'
  legacyObj.bench.rf24gReaderRate = 0
  legacyObj.bench.rf24gReaderPower = 0
  const migrated = hydrateWorkspace(JSON.stringify(legacyObj))
  assert.ok(migrated)
  assert.equal(migrated.bench.uhfRegion, 'CN920')
  assert.equal(migrated.bench.rf24gReaderRate, 1)
  assert.equal(migrated.bench.rf24gReaderPower, 1)

  // Tampered/corrupted JSON safely returns null instead of throwing
  assert.equal(hydrateWorkspace('{not-json'), null)

  // Global factory reset restores all modules, slots, balances, and databases
  sim.resetToFactory()
  assert.equal(sim.state.power, false)
  assert.equal(sim.state.slots.SL01T, null)
  assert.equal(sim.state.modules.lf125k.firmwareConfig.baudRate, 57600)
  assert.equal(sim.state.modules.lf125k.isCustomFirmware, false)
  assert.equal(sim.state.barcodeBalanceFen, 12900)
  assert.equal(sim.state.fpDatabase[9], undefined)
})


test('Real-source JSON bundles are valid UTF-8 and every command/lab/challenge anchor resolves to real symbols', () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url))
  const bundlesDir = path.resolve(testDir, '..', 'public', 'real-sources')
  const bundles = {} as Record<ModuleId, ModuleSourceBundle>

  for (const modId of Object.keys(MODULES) as ModuleId[]) {
    const filePath = path.join(bundlesDir, `${modId}.json`)
    assert.equal(fs.existsSync(filePath), true, `Missing source bundle: ${filePath}`)
    const raw = fs.readFileSync(filePath, 'utf-8')
    assert.equal(raw.includes('\uFFFD'), false, `Corrupted encoding in ${modId}.json`)
    const parsed = JSON.parse(raw) as ModuleSourceBundle
    assert.equal(parsed.moduleId, modId)
    assert.ok(parsed.files.length >= 3, `${modId} should include core source files`)
    bundles[modId] = parsed
  }

  const assertAnchorExists = (modId: ModuleId, fileId: string, funcName?: string, ctx = '') => {
    const b = bundles[modId]
    const f = b.files.find((x) => x.id === fileId)
    assert.ok(f, `Missing file ${fileId} in ${modId} (${ctx})`)
    if (funcName) {
      const sym = f.symbols.find((s) => s.name === funcName)
      assert.ok(sym, `Missing function ${funcName} in ${modId}/${fileId} (${ctx})`)
      assert.ok(sym.endLine >= sym.startLine)
    }
  }

  // 1. All 50+ command mappings + secondary drilldowns
  const allCmds = getAllCommandMappings()
  for (const [modId, cmdMap] of Object.entries(allCmds)) {
    for (const [cmdKey, entry] of Object.entries(cmdMap)) {
      assertAnchorExists(modId as ModuleId, entry.file, entry.funcName, `cmd ${modId} ${cmdKey}`)
      if (entry.secondary) {
        assertAnchorExists(
          entry.secondary.moduleId,
          entry.secondary.file,
          entry.secondary.funcName,
          `secondary ${modId} ${cmdKey}`,
        )
      }
    }
  }

  // 2. All 31 experiment quick links
  assert.equal(Object.keys(EXPERIMENT_SOURCE_LINKS).length, 31)
  for (const [expId, anchors] of Object.entries(EXPERIMENT_SOURCE_LINKS)) {
    assert.ok(anchors.length >= 1)
    for (const a of anchors) assertAnchorExists(a.moduleId, a.file, a.funcName, `exp ${expId}`)
  }

  // 3. Protocol frame -> real C handler resolution (both TX request and RX response codes)
  const hfAuthTx = parseFrame('FE 1F 0A 25 00 00 00 00 00 00 03 02 0C C3 0C 01 01 FF FF FF FF FF FF 69 78 4C 05 47 FF')
  assert.equal(hfAuthTx.ok, true)
  const jumpHf = resolveSourceForFrame(hfAuthTx.frame)
  assert.equal(jumpHf?.moduleId, 'hf1356m')
  assert.equal(jumpHf?.funcName, 'Authentication')

  const rf24SearchRx = parseFrame('FE 1F 83 41 00 00 03 04 00 00 00 00 0C 4E 0A 81 22 23 24 81 22 23 24 01 39 4E FF')
  assert.equal(rf24SearchRx.ok, true)
  const jump24 = resolveSourceForFrame(rf24SearchRx.frame)
  assert.equal(jump24?.moduleId, 'rf24gReader')
  assert.equal(jump24?.secondary?.moduleId, 'rf24gTag')
  assert.equal(jump24?.secondary?.funcName, 'SearchTag')

  const uhfEtcUp = parseFrame('FE 1F 0A 00 00 00 03 03 00 00 00 00 0C 97 01 01 42 FF')
  assert.equal(uhfEtcUp.ok, true)
  assert.equal(resolveSourceForFrame(uhfEtcUp.frame)?.funcName, 'InOutCheck')

  // 4. Lightweight C highlighter safely escapes HTML & marks syntax tokens
  const hl = highlightSourceLines('#include <stm32f10x.h>\nu8 x = 0x3C; // <script>alert(1)</script>')
  assert.equal(hl.length, 2)
  assert.ok(hl[0].includes('&lt;stm32f10x.h&gt;'))
  assert.ok(hl[1].includes('tok-num') && hl[1].includes('&lt;script&gt;'))
  assert.equal(hl[1].includes('<script>'), false)
})

test('All 8 real-code challenges validate answers accurately and persist completion state', () => {
  assert.equal(SOURCE_CHALLENGES.length, 8)
  for (const ch of SOURCE_CHALLENGES) {
    // Initial/blank inputs must NOT pass
    const initAnswers: Record<string, string> = {}
    const refAnswers: Record<string, string> = {}
    for (const b of ch.blanks) {
      initAnswers[b.key] = b.initialValue
      refAnswers[b.key] = b.referenceAnswer
    }
    assert.equal(evaluateSourceChallenge(ch, initAnswers).ok, false, `Challenge ${ch.code} should fail with initial values`)
    assert.equal(evaluateSourceChallenge(ch, refAnswers).ok, true, `Challenge ${ch.code} should pass with reference answers`)
  }

  // Equivalent student expressions (e.g. '0' vs 0x30, shifted bit math) also pass
  const q3 = SOURCE_CHALLENGES.find((c) => c.id === 'q3-hf-proto-and-block')!
  assert.equal(
    evaluateSourceChallenge(q3, { iso01: "'1'", iso02: "'A'", calcBlock: '(rxData[15]<<2)+rxData[16]' }).ok,
    true,
  )
  const q7 = SOURCE_CHALLENGES.find((c) => c.id === 'q7-barcode-ftpay')!
  assert.equal(evaluateSourceChallenge(q7, { asciiZero: "'0'", highByte: 'moneyReduce >> 8' }).ok, true)

  // Persistence round-trips completedChallenges and factory reset clears them
  const sim = new FTableSimulator()
  sim.state.completedChallenges['q1-crc8-range'] = true
  sim.state.completedChallenges['q3-hf-proto-and-block'] = true
  const restored = hydrateWorkspace(serializeWorkspace(sim.state, createDefaultUiState()))
  assert.ok(restored)
  assert.equal(restored.bench.completedChallenges['q1-crc8-range'], true)
  assert.equal(restored.bench.completedChallenges['q3-hf-proto-and-block'], true)
  sim.resetToFactory()
  assert.deepEqual(sim.state.completedChallenges, {})
})

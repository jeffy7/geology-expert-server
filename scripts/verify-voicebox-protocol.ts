import assert from 'node:assert/strict'
import path from 'node:path'
import { VoiceBoxService, type ActiveCallMeta, type VoiceBoxTimingOptions } from '../src/services/voiceBox'
import { buildNoticeAudioRelPath, resolveSafeAudioPath } from '../src/services/tts'
import { isSmsMockEnabled, isSimulateEndpointsEnabled, voiceConfig } from '../src/services/voiceConfig'

class MockVoiceBoxService extends VoiceBoxService {
  public sentCommands: Array<{ time: number; command: string; payload: any }> = []
  public persistedEvents: Array<{ callId: string; key: string; isAgree: boolean; remark: string }> = []
  public hangUpCallCount = 0

  constructor(timingOverrides: VoiceBoxTimingOptions = {}) {
    super(timingOverrides)
    this.isConnected = true
    this.isHandshaked = true
    this.devicename = 'EV982E_TEST_DEVICE'
  }

  protected override sendWsJson(data: any) {
    this.sentCommands.push({
      time: Date.now(),
      command: data.command,
      payload: data
    })
  }

  protected override async persistKeypressResult(
    call: ActiveCallMeta,
    cleanKey: string,
    isAgree: boolean,
    remark: string
  ) {
    this.persistedEvents.push({
      callId: call.callId,
      key: cleanKey,
      isAgree,
      remark
    })
  }

  public override hangUp() {
    this.hangUpCallCount += 1
    super.hangUp()
  }

  public getCommandNames(): string[] {
    return this.sentCommands.map((c) => c.command)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function runTest(name: string, fn: () => Promise<void> | void) {
  await fn()
  console.log(`✅ [PASS] ${name}`)
}

async function main() {
  console.log('=== 开始执行语音盒子协议、DTMF 过滤与存证路径单元测试 ===\n')

  await runTest('配置默认值: 严格 1 同意 / 0 放弃、播 2 遍、35s 振铃、10s 静默、120s 总兜底', () => {
    assert.equal(voiceConfig.channel, 'voicebox')
    assert.equal(voiceConfig.agreeKey, '1')
    assert.equal(voiceConfig.rejectKey, '0')
    assert.equal(voiceConfig.playTimes, 2)
    assert.equal(voiceConfig.ringTimeoutMs, 35000)
    assert.equal(voiceConfig.postPlayWaitMs, 10000)
    assert.equal(voiceConfig.maxCallTimeoutMs, 120000)
    assert.equal(voiceConfig.retryNum, 3)
  })

  await runTest('DTMF 过滤: 2/3/9/*/#/E 全部严格忽略，不挂机、不落库、不结束通话，随后按 1 正常同意', async () => {
    const box = new MockVoiceBoxService({
      ringTimeoutMs: 500,
      replayDelayMs: 100,
      postPlayWaitMs: 300,
      maxCallTimeoutMs: 2000,
      hangUpStopDelayMs: 20
    })

    const dialRes = await box.dial('13800138000', {
      callId: 'call_dtmf_1',
      extractRuleResultId: '1001',
      audioFileName: '2026/12/notice_call_dtmf_1.wav'
    })
    assert.equal(dialRes.success, true)

    let resolved = false
    const resolutionPromise = box.waitForCallResolution().then((res) => {
      resolved = true
      return res
    })

    // 接通进入播报
    box.processBoxMessage(JSON.stringify({
      type: 'RealTimeState',
      dynamicdata: { realtimestate: 'outconnected' }
    }))

    // 依次发送无效按键：2, 3, 9, *, #, E
    for (const invalidKey of ['2', '3', '9', '*', '#', 'E']) {
      box.processBoxMessage(JSON.stringify({
        type: 'DTMF',
        dynamicdata: { dtmf: invalidKey }
      }))
      await box.handleKeypressCallback(invalidKey)
    }

    await sleep(30)
    assert.equal(resolved, false, '无效按键不应结束通话')
    assert.equal(box.hangUpCallCount, 0, '无效按键不应触发 hangUp()')
    assert.equal(box.persistedEvents.length, 0, '无效按键不应改库')

    // 随后发送有效按键 1
    box.processBoxMessage(JSON.stringify({
      type: 'DTMF',
      dynamicdata: { dtmf: '1' }
    }))

    const result = await resolutionPromise
    await sleep(40)

    assert.equal(result.status, 'agreed')
    assert.equal(result.keypress, '1')
    assert.equal(result.reason, '专家按 1 同意参加')
    assert.equal(box.hangUpCallCount, 1)
    assert.equal(box.persistedEvents.length, 1)
    assert.equal(box.persistedEvents[0].isAgree, true)

    // 放音中按 1：必须先 PlayStopRecord_Multi 再 HangUp_Multi
    const cmds = box.getCommandNames()
    const stopIdx = cmds.indexOf('PlayStopRecord_Multi')
    const hangIdx = cmds.indexOf('HangUp_Multi')
    assert.ok(stopIdx > -1 && hangIdx > stopIdx, `期望先 PlayStopRecord_Multi 再 HangUp_Multi，实际: ${cmds.join(' -> ')}`)
    box.stop()
  })

  await runTest('DTMF 按 0: 严格触发拒绝并挂机，文案统一为“专家按 0 放弃参加”', async () => {
    const box = new MockVoiceBoxService({
      ringTimeoutMs: 500,
      replayDelayMs: 100,
      postPlayWaitMs: 300,
      maxCallTimeoutMs: 2000,
      hangUpStopDelayMs: 20
    })

    await box.dial('13800138001', {
      callId: 'call_dtmf_0',
      extractRuleResultId: '1002',
      audioFileName: '2026/12/notice_call_dtmf_0.wav'
    })
    const resolutionPromise = box.waitForCallResolution()

    box.processBoxMessage(JSON.stringify({
      type: 'RealTimeState',
      dynamicdata: { realtimestate: 'outconnected' }
    }))
    // 放音结束后再按 0 -> 直接 HangUp_Multi（无需 PlayStopRecord_Multi）
    box.processBoxMessage(JSON.stringify({
      type: 'PlayState',
      dynamicdata: { isplaying: 'false', filename: 'notice_call_dtmf_0.wav' }
    }))
    box.processBoxMessage(JSON.stringify({
      type: 'DTMF',
      dynamicdata: { dtmf: '0' }
    }))

    const result = await resolutionPromise
    assert.equal(result.status, 'rejected')
    assert.equal(result.keypress, '0')
    assert.equal(result.reason, '专家按 0 放弃参加')
    assert.equal(box.hangUpCallCount, 1)
    assert.equal(box.persistedEvents.length, 1)
    assert.equal(box.persistedEvents[0].isAgree, false)

    const cmds = box.getCommandNames()
    assert.equal(cmds.includes('PlayStopRecord_Multi'), false, '非放音状态挂机无需先停播')
    assert.equal(cmds.includes('HangUp_Multi'), true)
    box.stop()
  })

  await runTest('分段超时: 振铃未接听超时自动挂机并 resolve 振铃超时未接听', async () => {
    const box = new MockVoiceBoxService({
      ringTimeoutMs: 60,
      maxCallTimeoutMs: 500,
      hangUpStopDelayMs: 10
    })

    await box.dial('13800138002', { callId: 'call_ring_timeout' })
    const result = await box.waitForCallResolution()

    assert.equal(result.status, 'no_response')
    assert.equal(result.reason, '振铃超时未接听')
    assert.equal(box.hangUpCallCount, 1)
    assert.deepEqual(box.getCommandNames(), ['Dial_Multi', 'HangUp_Multi'])
    box.stop()
  })

  await runTest('分段超时与播满 2 遍: 接通取消振铃超时 -> 第1遍播完延迟续播第2遍 -> 第2遍播完静默超时挂机', async () => {
    const box = new MockVoiceBoxService({
      ringTimeoutMs: 60,
      replayDelayMs: 40,
      postPlayWaitMs: 60,
      maxCallTimeoutMs: 1000,
      playTimes: 2,
      hangUpStopDelayMs: 15
    })

    await box.dial('13800138003', {
      callId: 'call_play_twice',
      audioFileName: '2026/12/notice_call_play_twice.wav'
    })
    const resolutionPromise = box.waitForCallResolution()

    // 25ms 后接通（早于 60ms 振铃超时）
    await sleep(25)
    box.processBoxMessage(JSON.stringify({
      type: 'RealTimeState',
      dynamicdata: { realtimestate: 'outconnected' }
    }))

    // 等待超过原 60ms 振铃超时，确认未误挂机
    await sleep(55)
    assert.equal(box.hangUpCallCount, 0, '接通后应已取消振铃超时')

    // 验证第 1 遍 PlayStartRecord_Multi 仅传纯文件名给盒子
    const firstPlayCmd = box.sentCommands.find((c) => c.command === 'PlayStartRecord_Multi')
    assert.ok(firstPlayCmd)
    assert.equal(firstPlayCmd.payload.arguments.content, 'notice_call_play_twice.wav')

    // 第 1 遍播完 -> 延迟 40ms 自动播第 2 遍
    box.processBoxMessage(JSON.stringify({
      type: 'PlayState',
      dynamicdata: { isplaying: 'false', filename: 'notice_call_play_twice.wav' }
    }))

    await sleep(60)
    const playCmds = box.sentCommands.filter((c) => c.command === 'PlayStartRecord_Multi')
    assert.equal(playCmds.length, 2, '应自动续播第 2 遍')

    // 第 2 遍播完 -> 不再续播，启动 60ms 静默等待超时
    box.processBoxMessage(JSON.stringify({
      type: 'PlayState',
      dynamicdata: { isplaying: 'false', filename: 'notice_call_play_twice.wav' }
    }))

    const result = await resolutionPromise
    assert.equal(result.status, 'no_response')
    assert.equal(result.reason, '播报两遍后未按键超时')
    assert.equal(box.hangUpCallCount, 1)
    assert.equal(
      box.sentCommands.filter((c) => c.command === 'PlayStartRecord_Multi').length,
      2,
      '播满 2 遍后不应继续第 3 遍'
    )
    box.stop()
  })

  await runTest('总通话兜底超时: 放音中硬件丢事件时先 PlayStopRecord_Multi 再延迟 HangUp_Multi', async () => {
    const box = new MockVoiceBoxService({
      ringTimeoutMs: 100,
      maxCallTimeoutMs: 70,
      hangUpStopDelayMs: 25
    })

    await box.dial('13800138004', { callId: 'call_max_timeout' })
    const resolutionPromise = box.waitForCallResolution()

    box.processBoxMessage(JSON.stringify({
      type: 'RealTimeState',
      dynamicdata: { realtimestate: 'outconnected' }
    }))

    const result = await resolutionPromise
    await sleep(40)

    assert.equal(result.status, 'no_response')
    assert.equal(result.reason, '通话总时长超时未响应')
    const cmds = box.getCommandNames()
    const stopIdx = cmds.indexOf('PlayStopRecord_Multi')
    const hangIdx = cmds.indexOf('HangUp_Multi')
    assert.ok(stopIdx > -1 && hangIdx > stopIdx, `期望先停播再挂机，实际: ${cmds.join(' -> ')}`)
    box.stop()
  })

  await runTest('音频存证路径防覆写: 按 YYYY/MM/notice_${callId}.wav 生成，同 resultId 两次呼叫不覆盖', () => {
    const fixedDate = new Date('2026-12-27T12:00:00Z')
    const p1 = buildNoticeAudioRelPath('call_1001_attempt1', fixedDate)
    const p2 = buildNoticeAudioRelPath('call_1001_attempt2', fixedDate)

    assert.equal(p1, '2026/12/notice_call_1001_attempt1.wav')
    assert.equal(p2, '2026/12/notice_call_1001_attempt2.wav')
    assert.notEqual(p1, p2)
  })

  await runTest('路径穿越安全防护: 兼容平铺与 YYYY/MM 子目录，严格拦截 ../ 与越界路径', () => {
    const audioDir = path.resolve('/tmp/mock-uploads/audio')

    const flatOk = resolveSafeAudioPath(audioDir, 'expert_notice.wav')
    assert.equal(flatOk, path.join(audioDir, 'expert_notice.wav'))

    const subOk = resolveSafeAudioPath(audioDir, '2026/12/notice_call_123.wav')
    assert.equal(subOk, path.join(audioDir, '2026', '12', 'notice_call_123.wav'))

    assert.equal(resolveSafeAudioPath(audioDir, '../.env'), null)
    assert.equal(resolveSafeAudioPath(audioDir, '2026/../../etc/passwd'), null)
    assert.equal(resolveSafeAudioPath(audioDir, '..\\..\\secret.txt'), null)
    assert.equal(resolveSafeAudioPath(audioDir, 'notice\0.wav'), null)
    assert.equal(resolveSafeAudioPath(audioDir, ''), null)
  })

  await runTest('生产环境安全开关: NODE_ENV=production 默认关闭 SMS_MOCK 与 ENABLE_SIMULATE_ENDPOINTS', () => {
    const origEnv = {
      NODE_ENV: process.env.NODE_ENV,
      SMS_MOCK: process.env.SMS_MOCK,
      ENABLE_SIMULATE_ENDPOINTS: process.env.ENABLE_SIMULATE_ENDPOINTS
    }
    try {
      process.env.NODE_ENV = 'production'
      delete process.env.SMS_MOCK
      delete process.env.ENABLE_SIMULATE_ENDPOINTS
      assert.equal(isSmsMockEnabled(), false)
      assert.equal(isSimulateEndpointsEnabled(), false)

      process.env.SMS_MOCK = 'true'
      process.env.ENABLE_SIMULATE_ENDPOINTS = 'true'
      assert.equal(isSmsMockEnabled(), true)
      assert.equal(isSimulateEndpointsEnabled(), true)

      process.env.NODE_ENV = 'development'
      delete process.env.SMS_MOCK
      delete process.env.ENABLE_SIMULATE_ENDPOINTS
      assert.equal(isSmsMockEnabled(), true)
      assert.equal(isSimulateEndpointsEnabled(), true)
    } finally {
      if (origEnv.NODE_ENV === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = origEnv.NODE_ENV
      if (origEnv.SMS_MOCK === undefined) delete process.env.SMS_MOCK
      else process.env.SMS_MOCK = origEnv.SMS_MOCK
      if (origEnv.ENABLE_SIMULATE_ENDPOINTS === undefined) delete process.env.ENABLE_SIMULATE_ENDPOINTS
      else process.env.ENABLE_SIMULATE_ENDPOINTS = origEnv.ENABLE_SIMULATE_ENDPOINTS
    }
  })

  console.log('\n🎉 全部 9 项语音盒子协议、DTMF 过滤与存证路径单元测试全部通过！')
}

main().catch((err) => {
  console.error('❌ 单元测试失败:', err)
  process.exit(1)
})

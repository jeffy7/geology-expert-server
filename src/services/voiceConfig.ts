export interface VoiceBoxConnectionConfig {
  enabled: boolean
  host: string
  port: number
  deviceName: string
  voiceFileUri: string
  autoConnect: boolean
  heartBeatReconnect: boolean
  readerIdleTimeSeconds: number
  writerIdleTimeSeconds: number
}

export interface VoiceConfigProperties {
  channel: 'voicebox'
  agreeKey: '1'
  rejectKey: '0'
  playTimes: number
  ringTimeoutMs: number
  replayDelayMs: number
  postPlayWaitMs: number
  maxCallTimeoutMs: number
  retryNum: number
  ignoreRetryFailCodeList: number[]
  enableSmsNotice: boolean
  enableDesensitization: boolean
  voiceBox: VoiceBoxConnectionConfig
}

export const voiceConfig: VoiceConfigProperties = {
  channel: 'voicebox',
  agreeKey: '1',
  rejectKey: '0',
  playTimes: Number(process.env.VOICEBOX_PLAY_TIMES) || 2,
  ringTimeoutMs: Number(process.env.VOICEBOX_RING_TIMEOUT_MS) || 35000,
  replayDelayMs: Number(process.env.VOICEBOX_REPLAY_DELAY_MS) || 2000,
  postPlayWaitMs: Number(process.env.VOICEBOX_POST_PLAY_WAIT_MS) || 10000,
  maxCallTimeoutMs: Number(process.env.VOICEBOX_MAX_CALL_TIMEOUT_MS) || 120000,
  retryNum: Number(process.env.VOICEBOX_RETRY_NUM) || 3,
  ignoreRetryFailCodeList: [-1001, -1002, 4001, 4002],
  enableSmsNotice: process.env.ENABLE_SMS_NOTICE !== 'false',
  enableDesensitization: process.env.ENABLE_DESENSITIZATION !== 'false',
  voiceBox: {
    enabled: process.env.VOICEBOX_ENABLED !== 'false',
    host: process.env.VOICEBOX_HOST || '192.168.2.4',
    port: Number(process.env.VOICEBOX_PORT) || 8555,
    deviceName: process.env.VOICEBOX_DEVICE_NAME || 'EV982EEA9821560762',
    voiceFileUri: process.env.VOICEBOX_FILE_URI || '/audio/voice-prompt.wav',
    autoConnect: true,
    heartBeatReconnect: true,
    readerIdleTimeSeconds: 60,
    writerIdleTimeSeconds: 30
  }
}

export function isSmsMockEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return process.env.SMS_MOCK === 'true'
  }
  return process.env.SMS_MOCK !== 'false'
}

export function isSimulateEndpointsEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return process.env.ENABLE_SIMULATE_ENDPOINTS === 'true'
  }
  return process.env.ENABLE_SIMULATE_ENDPOINTS !== 'false'
}

export function printVoiceConfigProperties() {
  return {
    channel: voiceConfig.channel,
    agreeKey: voiceConfig.agreeKey,
    rejectKey: voiceConfig.rejectKey,
    playTimes: voiceConfig.playTimes,
    ringTimeoutMs: voiceConfig.ringTimeoutMs,
    replayDelayMs: voiceConfig.replayDelayMs,
    postPlayWaitMs: voiceConfig.postPlayWaitMs,
    maxCallTimeoutMs: voiceConfig.maxCallTimeoutMs,
    retryNum: voiceConfig.retryNum,
    ignoreRetryFailCodeList: voiceConfig.ignoreRetryFailCodeList,
    enableSmsNotice: voiceConfig.enableSmsNotice,
    enableDesensitization: voiceConfig.enableDesensitization,
    smsMockEnabled: isSmsMockEnabled(),
    simulateEndpointsEnabled: isSimulateEndpointsEnabled(),
    voiceBox: voiceConfig.voiceBox
  }
}

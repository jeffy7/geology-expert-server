// @ts-ignore
import * as tencentcloud from 'tencentcloud-sdk-nodejs'
import { voiceBoxService } from './voiceBox'

const VmsClient = tencentcloud.vms.v20200902.Client

export interface VoiceSystemProperties {
  channel: 'voicebox' | 'tencent' | 'test'
  secretId: string
  secretKey: string
  templateId: string
  voiceSdkAppid: string
  region: string
  playTimes: number
  retryNum: number
  ignoreRetryFailCodeList: number[]
  quickRetry: boolean
  mockVms: boolean
  mockVmsUrl: string
  agreeKey: number
  rejectKey: number
  delayCheckVMSKeypressStateDelayTime: number
  enableSmsNotice: boolean
  enableStreamListener: boolean
  enableDesensitization: boolean
  voiceBox: {
    enabled: boolean
    host: string
    port: number
    useEpoll: boolean
    voiceFileUri: string
    autoConnect: boolean
    heartBeatReconnect: boolean
    readerIdleTimeSeconds: number
    writerIdleTimeSeconds: number
  }
}

export const vmsConfig: VoiceSystemProperties = {
  channel: (process.env.NOTICE_CHANNEL as any) || (process.env.NOTICE_BEAN_NAME as any) || 'voicebox',
  secretId: process.env.VMS_SECRET_ID || '',
  secretKey: process.env.VMS_SECRET_KEY || '',
  templateId: process.env.VMS_TEMPLATE_ID || '1478260',
  voiceSdkAppid: process.env.VMS_SDK_APP_ID || '1400820243',
  region: process.env.VMS_REGION || 'ap-beijing',
  playTimes: 2,
  retryNum: 3,
  ignoreRetryFailCodeList: [-1001, -1002, 4001, 4002],
  quickRetry: false,
  mockVms: process.env.VMS_MOCK === 'true' || (process.env.VMS_MOCK !== 'false' && process.env.NODE_ENV !== 'production'),
  mockVmsUrl: process.env.MOCK_VMS_URL || 'http://127.0.0.1:8080/etbApi/expert-notice/callback',
  agreeKey: 1,
  rejectKey: 2,
  delayCheckVMSKeypressStateDelayTime: 30000,
  enableSmsNotice: process.env.ENABLE_SMS_NOTICE !== 'false',
  enableStreamListener: false,
  enableDesensitization: process.env.ENABLE_DESENSITIZATION !== 'false',
  voiceBox: {
    enabled: process.env.VOICEBOX_ENABLED !== 'false',
    host: process.env.VOICEBOX_HOST || '192.168.2.4',
    port: Number(process.env.VOICEBOX_PORT) || 8555,
    useEpoll: false,
    voiceFileUri: process.env.VOICEBOX_FILE_URI || '/audio/voice-prompt.wav',
    autoConnect: true,
    heartBeatReconnect: true,
    readerIdleTimeSeconds: 60,
    writerIdleTimeSeconds: 30
  }
}

const client = new VmsClient({
  credential: {
    secretId: vmsConfig.secretId,
    secretKey: vmsConfig.secretKey
  },
  region: vmsConfig.region,
  profile: {
    httpProfile: {
      endpoint: 'vms.tencentcloudapi.com'
    }
  }
})

export interface VmsCallResult {
  success: boolean
  isMock: boolean
  callId?: string
  message: string
  raw?: any
}

export async function sendTtsVoice(
  calledNumber: string,
  templateParams: string[] = []
): Promise<VmsCallResult> {
  const cleanNumber = calledNumber.replace(/^\+86/, '')
  const formattedNumber = `+86${cleanNumber}`

  if (vmsConfig.channel === 'voicebox') {
    const callId = `vb-${Date.now()}-${Math.floor(Math.random() * 10000)}`
    const callResult = await voiceBoxService.dial(cleanNumber, { callId })
    return {
      success: callResult.success,
      isMock: false,
      callId: callResult.callId,
      message: callResult.message
    }
  }

  if (vmsConfig.mockVms) {
    console.log(`[VMS-Mock] 模拟语音呼叫专家: ${formattedNumber}, 参数:`, templateParams)
    return {
      success: true,
      isMock: true,
      callId: `mock-call-${Date.now()}`,
      message: '[VMS_MOCK=true] 模拟外呼已触发'
    }
  }

  try {
    const response = await client.SendTtsVoice({
      TemplateId: vmsConfig.templateId,
      CalledNumber: formattedNumber,
      VoiceSdkAppid: vmsConfig.voiceSdkAppid,
      TemplateParamSet: templateParams
    })

    return {
      success: true,
      isMock: false,
      callId: response.SendStatus?.CallId,
      message: '腾讯云外呼指令已成功下发',
      raw: response
    }
  } catch (error: any) {
    return {
      success: false,
      isMock: false,
      message: `腾讯云接口调用失败: ${error.message} (${error.code || 'UNKNOWN'})`,
      raw: error
    }
  }
}

export async function sendCodeVoice(
  calledNumber: string,
  code: string
): Promise<VmsCallResult> {
  const formattedNumber = calledNumber.startsWith('+86') ? calledNumber : `+86${calledNumber}`

  if (vmsConfig.mockVms) {
    return {
      success: true,
      isMock: true,
      callId: `mock-code-${Date.now()}`,
      message: '[VMS_MOCK=true] 模拟语音验证码已发送'
    }
  }

  try {
    const response = await client.SendCodeVoice({
      CodeMessage: code,
      CalledNumber: formattedNumber,
      VoiceSdkAppid: vmsConfig.voiceSdkAppid
    })

    return {
      success: true,
      isMock: false,
      callId: response.SendStatus?.CallId,
      message: '语音验证码已呼出',
      raw: response
    }
  } catch (error: any) {
    return {
      success: false,
      isMock: false,
      message: `语音验证码呼出异常: ${error.message}`,
      raw: error
    }
  }
}

function maskSecret(val: string): string {
  if (!val) return ''
  if (val.length <= 10) return '******'
  return `${val.substring(0, 6)}******${val.substring(val.length - 4)}`
}

export function getVmsConfigSummary() {
  return {
    channel: vmsConfig.channel,
    isMock: vmsConfig.mockVms,
    region: vmsConfig.region,
    voiceSdkAppid: vmsConfig.voiceSdkAppid,
    templateId: vmsConfig.templateId,
    agreeKey: vmsConfig.agreeKey,
    rejectKey: vmsConfig.rejectKey,
    playTimes: vmsConfig.playTimes,
    retryNum: vmsConfig.retryNum,
    enableDesensitization: vmsConfig.enableDesensitization,
    voiceBox: vmsConfig.voiceBox,
    secretIdMask: maskSecret(vmsConfig.secretId)
  }
}

export function printVmsProperties() {
  return {
    channel: vmsConfig.channel,
    secretId: maskSecret(vmsConfig.secretId),
    secretKey: vmsConfig.secretKey ? '******' : '',
    templateId: vmsConfig.templateId,
    voiceSdkAppid: vmsConfig.voiceSdkAppid,
    region: vmsConfig.region,
    playTimes: vmsConfig.playTimes,
    retryNum: vmsConfig.retryNum,
    ignoreRetryFailCodeList: vmsConfig.ignoreRetryFailCodeList,
    quickRetry: vmsConfig.quickRetry,
    mockVms: vmsConfig.mockVms,
    mockVmsUrl: vmsConfig.mockVmsUrl,
    agreeKey: vmsConfig.agreeKey,
    rejectKey: vmsConfig.rejectKey,
    delayCheckVMSKeypressStateDelayTime: vmsConfig.delayCheckVMSKeypressStateDelayTime,
    enableSmsNotice: vmsConfig.enableSmsNotice,
    enableStreamListener: vmsConfig.enableStreamListener,
    enableDesensitization: vmsConfig.enableDesensitization,
    voiceBox: vmsConfig.voiceBox
  }
}

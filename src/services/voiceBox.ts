import net from 'net'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import os from 'os'
import { pool } from '../config/db'
import { voiceConfig, isSmsMockEnabled } from './voiceConfig'
import type { RowDataPacket } from 'mysql2'

export interface ActiveCallMeta {
  callId: string
  phone: string
  talkId?: string
  extractRuleResultId?: string | number
  audioFileName?: string // 相对 uploads/audio 的路径（如 2026/12/notice_xxx.wav 或 expert_notice.wav）
  audioUrl?: string      // 接通后播放的语音访问 URL
  startTime: number
  connectTime?: number
}

export interface CallResolutionResult {
  status: 'agreed' | 'rejected' | 'no_response'
  keypress?: string
  reason?: string
}

export interface VoiceBoxTimingOptions {
  ringTimeoutMs?: number
  replayDelayMs?: number
  postPlayWaitMs?: number
  maxCallTimeoutMs?: number
  playTimes?: number
  hangUpStopDelayMs?: number
  disconnectGraceMs?: number
}

interface PendingAudioCheck {
  fileName: string
  boxFileName: string
  customUrl?: string
  customMd5?: string
  downloadRetries: number
  resolve: (ok: boolean) => void
  timer: NodeJS.Timeout
  checkTimer?: NodeJS.Timeout
  attempts: number
}

/**
 * 自动获取与语音盒子通信的宿主机 IP (优先 192.168.2.* 网段)
 */
export function getBoxHostIp(): string {
  if (process.env.LOCAL_IP) return process.env.LOCAL_IP
  const ifaces = os.networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const f of ifaces[name] || []) {
      if (f.family === 'IPv4' && !f.internal && f.address.startsWith('192.168.2.')) {
        return f.address
      }
    }
  }
  return '192.168.2.1'
}

export class VoiceBoxService {
  protected host: string
  protected port: number
  protected devicename: string
  protected socket: net.Socket | null = null
  protected isConnected = false
  protected isHandshaked = false
  private buffer = Buffer.alloc(0)
  private heartbeatTimer: NodeJS.Timeout | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  protected activeCalls = new Map<string, ActiveCallMeta>() // phone -> ActiveCallMeta
  protected currentCall: ActiveCallMeta | null = null
  private pendingAudioChecks = new Map<string, PendingAudioCheck>()
  private recentEvents: Array<{ time: string; dir: 'IN' | 'OUT'; raw: string }> = []

  // 分段状态机与放音状态
  protected isPlaying = false
  protected playCount = 0
  protected hasConnected = false
  private ringTimeoutTimer: NodeJS.Timeout | null = null
  private replayDelayTimer: NodeJS.Timeout | null = null
  private postPlayWaitTimer: NodeJS.Timeout | null = null
  private maxCallTimeoutTimer: NodeJS.Timeout | null = null
  private disconnectGraceTimer: NodeJS.Timeout | null = null
  private hangUpDelayTimer: NodeJS.Timeout | null = null

  private callResolutionResolver: ((res: CallResolutionResult) => void) | null = null
  private pendingResolution: CallResolutionResult | null = null
  private timingOverrides: VoiceBoxTimingOptions
  private isStopping = false

  constructor(timingOverrides: VoiceBoxTimingOptions = {}) {
    this.host = voiceConfig.voiceBox.host
    this.port = voiceConfig.voiceBox.port
    this.devicename = voiceConfig.voiceBox.deviceName
    this.timingOverrides = timingOverrides
  }

  private getTiming() {
    return {
      ringTimeoutMs: this.timingOverrides.ringTimeoutMs ?? voiceConfig.ringTimeoutMs,
      replayDelayMs: this.timingOverrides.replayDelayMs ?? voiceConfig.replayDelayMs,
      postPlayWaitMs: this.timingOverrides.postPlayWaitMs ?? voiceConfig.postPlayWaitMs,
      maxCallTimeoutMs: this.timingOverrides.maxCallTimeoutMs ?? voiceConfig.maxCallTimeoutMs,
      playTimes: this.timingOverrides.playTimes ?? voiceConfig.playTimes,
      hangUpStopDelayMs: this.timingOverrides.hangUpStopDelayMs ?? 200,
      disconnectGraceMs: this.timingOverrides.disconnectGraceMs ?? 1500
    }
  }

  private pushEvent(dir: 'IN' | 'OUT', raw: string) {
    if (raw === 'HeartBeatData') return
    this.recentEvents.push({ time: new Date().toISOString(), dir, raw: raw.slice(0, 1200) })
    if (this.recentEvents.length > 100) {
      this.recentEvents.shift()
    }
  }

  public getRecentEvents() {
    return this.recentEvents
  }

  public start() {
    this.isStopping = false
    if (this.socket) return
    this.connect()
  }

  public stop() {
    this.isStopping = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.clearCallTimers()
    if (this.hangUpDelayTimer) {
      clearTimeout(this.hangUpDelayTimer)
      this.hangUpDelayTimer = null
    }
    if (this.socket) {
      this.socket.destroy()
    }
    this.cleanup()
  }

  protected clearCallTimers() {
    if (this.ringTimeoutTimer) {
      clearTimeout(this.ringTimeoutTimer)
      this.ringTimeoutTimer = null
    }
    if (this.replayDelayTimer) {
      clearTimeout(this.replayDelayTimer)
      this.replayDelayTimer = null
    }
    if (this.postPlayWaitTimer) {
      clearTimeout(this.postPlayWaitTimer)
      this.postPlayWaitTimer = null
    }
    if (this.maxCallTimeoutTimer) {
      clearTimeout(this.maxCallTimeoutTimer)
      this.maxCallTimeoutTimer = null
    }
    if (this.disconnectGraceTimer) {
      clearTimeout(this.disconnectGraceTimer)
      this.disconnectGraceTimer = null
    }
  }

  private resolveCurrentCall(result: CallResolutionResult, options?: { hangUp?: boolean }) {
    this.clearCallTimers()
    if (options?.hangUp) {
      this.hangUp()
    }
    if (this.currentCall) {
      this.activeCalls.delete(this.currentCall.phone)
    }
    this.currentCall = null
    this.hasConnected = false
    this.playCount = 0

    if (this.callResolutionResolver) {
      const resolver = this.callResolutionResolver
      this.callResolutionResolver = null
      this.pendingResolution = null
      resolver(result)
    } else {
      this.pendingResolution = result
    }
  }

  private startRingTimeout() {
    if (this.ringTimeoutTimer) {
      clearTimeout(this.ringTimeoutTimer)
    }
    const { ringTimeoutMs } = this.getTiming()
    this.ringTimeoutTimer = setTimeout(() => {
      this.ringTimeoutTimer = null
      if (!this.hasConnected && this.currentCall) {
        console.warn(`[VoiceBox-IoT] ⏰ 振铃超时未接听 (${ringTimeoutMs}ms)，主动挂机释放信道...`)
        this.resolveCurrentCall(
          { status: 'no_response', reason: '振铃超时未接听' },
          { hangUp: true }
        )
      }
    }, ringTimeoutMs)
  }

  private startMaxCallTimeout() {
    if (this.maxCallTimeoutTimer) {
      clearTimeout(this.maxCallTimeoutTimer)
    }
    const { maxCallTimeoutMs } = this.getTiming()
    this.maxCallTimeoutTimer = setTimeout(() => {
      this.maxCallTimeoutTimer = null
      if (this.currentCall) {
        console.warn(`[VoiceBox-IoT] ⏰ 通话总时长兜底超时 (${maxCallTimeoutMs}ms)，主动挂机释放信道...`)
        this.resolveCurrentCall(
          { status: 'no_response', reason: '通话总时长超时未响应' },
          { hangUp: true }
        )
      }
    }, maxCallTimeoutMs)
  }

  private connect() {
    console.log(`[VoiceBox-IoT] 正在连接内网硬件语音盒子 ${this.host}:${this.port} ...`)
    this.socket = new net.Socket()
    this.socket.setKeepAlive(true, 10000)

    this.socket.connect(this.port, this.host, () => {
      this.isConnected = true
      const key = crypto.randomBytes(16).toString('base64')
      const handshake = [
        `GET /api HTTP/1.1`,
        `Host: ${this.host}:${this.port}`,
        `Upgrade: websocket`,
        `Connection: Upgrade`,
        `Sec-WebSocket-Key: ${key}`,
        `Sec-WebSocket-Version: 13`,
        `Origin: http://${this.host}`,
        ``,
        ``
      ].join('\r\n')
      this.socket?.write(handshake)
    })

    this.socket.on('data', (chunk) => {
      this.handleData(chunk)
    })

    this.socket.on('error', (err) => {
      console.warn(`[VoiceBox-IoT] 盒子通信异常:`, err.message)
    })

    this.socket.on('close', () => {
      console.warn(`[VoiceBox-IoT] 盒子连接已断开，5秒后自动重连...`)
      this.cleanup()
      this.scheduleReconnect()
    })
  }

  private cleanup() {
    this.isConnected = false
    this.isHandshaked = false
    this.isPlaying = false
    this.socket = null
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    for (const [, p] of this.pendingAudioChecks.entries()) {
      clearTimeout(p.timer)
      if (p.checkTimer) clearTimeout(p.checkTimer)
      p.resolve(false)
    }
    this.pendingAudioChecks.clear()
  }

  private scheduleReconnect() {
    if (this.isStopping || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, 5000)
  }

  private handleData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk])

    // 1. 处理 WebSocket 101 握手
    if (!this.isHandshaked) {
      const str = this.buffer.toString()
      const endIdx = str.indexOf('\r\n\r\n')
      if (endIdx !== -1) {
        if (str.includes('101 Switching Protocols')) {
          this.isHandshaked = true
          this.buffer = this.buffer.subarray(endIdx + 4)
          console.log(`[VoiceBox-IoT] ✅ WebSocket 握手成功！正在清理旧连接并初始化设备...`)

          this.sendWsJson({ command: 'CloseOldWs' })
          this.sendWsJson({ command: 'OpenDevice_Multi' })
          this.sendWsJson({ command: 'GetConnectedState_Multi' })

          this.heartbeatTimer = setInterval(() => {
            this.sendWsRaw('HeartBeatData')
          }, 30000)
        } else {
          console.error(`[VoiceBox-IoT] ❌ 握手失败，响应头:`, str)
          this.socket?.destroy()
          return
        }
      } else {
        return
      }
    }

    // 2. 解码 WebSocket 数据帧
    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0]
      const secondByte = this.buffer[1]
      let length = secondByte & 0x7f
      let offset = 2

      if (length === 126) {
        if (this.buffer.length < 4) break
        length = this.buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (this.buffer.length < 10) break
        length = Number(this.buffer.readBigUInt64BE(2))
        offset = 10
      }

      if (this.buffer.length < offset + length) {
        break
      }

      const payload = this.buffer.subarray(offset, offset + length)
      this.buffer = this.buffer.subarray(offset + length)

      const opcode = firstByte & 0x0f
      if (opcode === 0x01) {
        const text = payload.toString('utf-8')
        this.processBoxMessage(text)
      } else if (opcode === 0x08) {
        this.socket?.destroy()
      }
    }
  }

  private parseDynamicData(raw: any): Record<string, any> {
    if (!raw) return {}
    if (typeof raw === 'object') return raw
    if (typeof raw === 'string') {
      try { return JSON.parse(raw) } catch { return {} }
    }
    return {}
  }

  private isSuccessState(state: any): boolean {
    if (state === true || state === 1 || state === 0) return true
    const s = String(state ?? '').toLowerCase().trim()
    return s === 'true' || s === 'ok' || s === 'success' || s === '1' || s === '0'
  }

  /**
   * 处理盒子返回的业务事件报文
   */
  public processBoxMessage(text: string) {
    this.pushEvent('IN', text)
    try {
      const data = JSON.parse(text)
      const msgType = data.type || ''
      const invokeCmd = String(data.data?.invoke_command || '').toLowerCase()
      const dyn = this.parseDynamicData(data.dynamicdata)

      // 0. 底层指令跟踪
      if (msgType === 'InstructionTrace') {
        console.log(`[VoiceBox-IoT] 🔍 [Trace] ${data.message || ''}`)
      }

      // 1. 设备初始化响应
      if (msgType === 'CommandResponse' && (invokeCmd === 'opendevice_multi' || invokeCmd === 'getconnectedstate_multi')) {
        if (data.devicename) {
          this.devicename = data.devicename
        }
        if (dyn.devicelist) {
          const list = String(dyn.devicelist).split(',')
          if (list[0]) this.devicename = list[0].trim()
        }
        console.log(`[VoiceBox-IoT] 硬件就绪，设备号: ${this.devicename}, 状态: ${data.data?.state ?? 'OK'}`)
        this.downloadNoticeAudio('expert_notice.wav')
        return
      }

      // 1.1 音频下载结果响应 -> 成功时立即校验；失败时自动重试 audiodownload（最多 2 次）
      if (msgType === 'CommandResponse' && invokeCmd === 'audiodownload') {
        const ok = this.isSuccessState(data.data?.state)
        const remotePath = String(dyn.path || dyn.filename || '')
        const baseName = remotePath ? path.basename(remotePath.replace(/\\/g, '/')) : ''
        console.log(`[VoiceBox-IoT] 📥 盒子音频下载回包: state=${data.data?.state}, path=${remotePath}, message=${data.message || ''}`)
        const targetKey = (baseName && this.pendingAudioChecks.has(baseName))
          ? baseName
          : (this.pendingAudioChecks.size === 1 ? Array.from(this.pendingAudioChecks.keys())[0] : '')
        if (targetKey) {
          const pending = this.pendingAudioChecks.get(targetKey)!
          if (ok) {
            this.sendCheckAudioDownload(pending.boxFileName)
          } else if (pending.downloadRetries < 2) {
            pending.downloadRetries++
            console.warn(`[VoiceBox-IoT] ⚠️ 盒子下载 ${targetKey} 返回 state=false，300ms 后自动重试第 ${pending.downloadRetries} 次...`)
            pending.checkTimer = setTimeout(() => {
              this.downloadNoticeAudio(pending.fileName, pending.customUrl, pending.customMd5)
            }, 300)
          }
        }
        return
      }

      // 1.2 音频下载校验响应 (对齐原工程 VoiceListener -> CheckAudioDownloadEvent，兼容 dynamicdata.path)
      if (msgType === 'CommandResponse' && invokeCmd === 'checkaudiodownload') {
        const ok = this.isSuccessState(data.data?.state)
        const rawPath = String(dyn.path || dyn.filename || dyn.content || '')
        const fileName = rawPath ? path.basename(rawPath.replace(/\\/g, '/')) : ''
        console.log(`[VoiceBox-IoT] 🔍 音频文件校验结果: state=${data.data?.state}, file=${fileName}, message=${data.message || ''}`)
        const targetKey = fileName && this.pendingAudioChecks.has(fileName)
          ? fileName
          : (this.pendingAudioChecks.size > 0 ? Array.from(this.pendingAudioChecks.keys())[0] : '')
        if (targetKey) {
          const pending = this.pendingAudioChecks.get(targetKey)!
          if (ok) {
            clearTimeout(pending.timer)
            if (pending.checkTimer) clearTimeout(pending.checkTimer)
            this.pendingAudioChecks.delete(targetKey)
            pending.resolve(true)
          } else if (pending.attempts < 3) {
            pending.attempts++
            pending.checkTimer = setTimeout(() => this.sendCheckAudioDownload(pending.boxFileName), 1200)
          }
        }
        return
      }

      // 2. 捕获专家按键事件 (DTMF) — 严格仅响应 '1' 和 '0'，其余全部忽略
      const rawKey = dyn?.dtmf ?? dyn?.keypress ?? data.keypress ?? data.dtmf ?? (data.data && (data.data.dtmf ?? data.data.keypress))
      const key = rawKey !== undefined && rawKey !== null ? String(rawKey).trim() : ''

      if (msgType === 'DTMF' || key) {
        if (key !== voiceConfig.agreeKey && key !== voiceConfig.rejectKey) {
          if (key) {
            console.log(`[VoiceBox-IoT] 忽略无效按键: ${key}（仅响应 1/0）`)
          }
          return
        }
        console.log(`[VoiceBox-IoT] 🎯 捕获到专家手机按键: [ ${key} ]`)
        void this.handleKeypressCallback(key, data)
        return
      }

      // 3. 通话实时状态事件 (RealTimeState)
      if (msgType === 'RealTimeState') {
        const realtimestate = String(dyn.realtimestate || dyn.state || '').toLowerCase()
        const stateMsg = String(data.message || dyn.message || '')
        console.log(`[VoiceBox-IoT] 📞 通话状态事件: realtimestate=${realtimestate}, message=${stateMsg}, raw=${JSON.stringify(dyn)}`)

        if (realtimestate === 'outgoing') {
          this.sendWsJson({
            command: 'closeheadsettochannel_Multi',
            arguments: { devicename: this.devicename }
          })
        }

        if (realtimestate === 'incoming') {
          this.sendWsJson({
            command: 'Answer_Multi',
            arguments: { devicename: this.devicename }
          })
          return
        }

        if (dyn.talkid && this.currentCall) {
          this.currentCall.talkId = String(dyn.talkid)
        }

        // 接通 -> 取消振铃超时、启动 120s 总通话兜底超时、立即下发第 1 遍播报
        if (
          realtimestate === 'outconnected' ||
          realtimestate === 'inconnected' ||
          realtimestate === 'connected' ||
          realtimestate === '4' ||
          stateMsg.includes('接听') ||
          stateMsg.includes('接通')
        ) {
          if (!this.hasConnected) {
            this.hasConnected = true
            if (this.ringTimeoutTimer) {
              clearTimeout(this.ringTimeoutTimer)
              this.ringTimeoutTimer = null
            }
            if (this.currentCall) {
              this.currentCall.connectTime = Date.now()
            }
            this.startMaxCallTimeout()
            this.playCount = 1
            this.isPlaying = true
            console.log(`[VoiceBox-IoT] 🔊 通话已接通 (${realtimestate})，取消振铃超时并下发第 1 遍 PlayStartRecord_Multi...`)
            this.playNoticeAudio()
          }
          return
        }

        // 挂断 / 闲置 -> 清理全部定时器
        if (
          realtimestate === 'idle' ||
          realtimestate === 'hangup' ||
          realtimestate === 'disconnected' ||
          realtimestate === '0' ||
          stateMsg.includes('挂断') ||
          stateMsg.includes('空闲') ||
          stateMsg.includes('结束')
        ) {
          this.clearCallTimers()
          this.isPlaying = false
          if (this.currentCall && this.callResolutionResolver) {
            const { disconnectGraceMs } = this.getTiming()
            this.disconnectGraceTimer = setTimeout(() => {
              this.disconnectGraceTimer = null
              if (this.callResolutionResolver) {
                console.log(`[VoiceBox-IoT] 📴 通话已挂断且未收到确认按键，触发无应答流转`)
                this.resolveCurrentCall({
                  status: 'no_response',
                  reason: '通话挂断无按键响应'
                })
              }
            }, disconnectGraceMs)
          }
        }
        return
      }

      // 4. 放音状态事件 (PlayState) -> 支持播满 2 遍 + 10 秒静默等待
      if (msgType === 'PlayState') {
        const playing = String(dyn.isplaying) === 'true'
        const filename = dyn.filename || ''
        if (playing) {
          this.isPlaying = true
          console.log(`[VoiceBox-IoT] ▶️ 语音文件 [ ${filename} ] 正在远端播放中 (第 ${this.playCount} 遍)...`)
        } else {
          this.isPlaying = false
          const { playTimes, replayDelayMs, postPlayWaitMs } = this.getTiming()
          if (!this.currentCall) {
            console.log(`[VoiceBox-IoT] ⏹ 语音文件 [ ${filename} ] 播放完毕（无活动呼叫）`)
            return
          }
          if (this.playCount < playTimes) {
            console.log(`[VoiceBox-IoT] ⏹ 第 ${this.playCount} 遍播放完毕，${replayDelayMs}ms 后自动续播第 ${this.playCount + 1} 遍...`)
            if (this.replayDelayTimer) clearTimeout(this.replayDelayTimer)
            this.replayDelayTimer = setTimeout(() => {
              this.replayDelayTimer = null
              if (!this.currentCall) return
              this.playCount += 1
              this.isPlaying = true
              this.playNoticeAudio()
            }, replayDelayMs)
          } else {
            console.log(`[VoiceBox-IoT] ⏹ 已播满 ${this.playCount} 遍，启动 ${postPlayWaitMs}ms 静默等待专家按键...`)
            if (this.postPlayWaitTimer) clearTimeout(this.postPlayWaitTimer)
            this.postPlayWaitTimer = setTimeout(() => {
              this.postPlayWaitTimer = null
              if (this.currentCall) {
                console.warn(`[VoiceBox-IoT] ⏰ 播报 ${this.playCount} 遍后静默等待超时 (${postPlayWaitMs}ms)，主动挂机...`)
                this.resolveCurrentCall(
                  { status: 'no_response', reason: '播报两遍后未按键超时' },
                  { hangUp: true }
                )
              }
            }, postPlayWaitMs)
          }
        }
        return
      }

      console.log(`[VoiceBox-IoT] 收到盒子报文:`, text)
    } catch {
      // 忽略纯文本心跳回包
    }
  }

  /**
   * 按键确认/拒绝后的联动提醒短信 (对齐 Java VoiceBoxNoticeManager.java:234-277)
   * 若语音盒子在线则通过硬件 SendSMSBySMSID 下发；否则按 SMS_MOCK 策略落库并记录回执
   */
  public async dispatchPostKeypressSms(extractRuleResultId: string | number, callId: string, isAgree: boolean) {
    if (!voiceConfig.enableSmsNotice) return
    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT r.ei_name as eiName, COALESCE(b.phone, r.ei_phone) as phone,
                p.project_name as projectName,
                DATE_FORMAT(p.bid_evaluation_time, '%Y-%m-%d %H:%i') as bidTime,
                IFNULL(p.evaluation_room, '') as room,
                IFNULL(p.link_phone, '') as linkPhone,
                p.ext_info as extInfo
         FROM extract_rule_result r
         LEFT JOIN expert_info_base b ON r.ei_id = b.id
         LEFT JOIN project p ON r.project_id = p.id
         WHERE CAST(r.id AS CHAR) = ? LIMIT 1`,
        [String(extractRuleResultId)]
      )
      const info = rows[0]
      if (!info || !info.phone) return

      let docRoom = ''
      if (info.extInfo) {
        try {
          const ext = typeof info.extInfo === 'string' ? JSON.parse(info.extInfo) : info.extInfo
          docRoom = ext?.docRoom || ext?.doc_room || ''
        } catch {}
      }

      const smsContent = isAgree
        ? `【内蒙古地调院评审中心】尊敬的${info.eiName}专家，您已确认参加「${info.projectName || '矿产资源评审'}」项目评审。评审时间：${info.bidTime || '待通知'}，地点：${info.room || '待通知'}${docRoom ? `（资料室：${docRoom}）` : ''}，联系电话：${info.linkPhone || '见平台通知'}。`
        : `【内蒙古地调院评审中心】尊敬的${info.eiName}专家，系统已记录您本次不参加「${info.projectName || '矿产资源评审'}」项目评审（评审时间：${info.bidTime || '-'}），感谢您的配合。`

      let smsStatus = 1
      let callBackMsg = ''
      if (this.isConnected && this.isHandshaked) {
        this.sendSms(String(info.phone), smsContent)
        callBackMsg = '已通过硬件语音盒子 SIM 卡通道发送确认短信'
      } else if (isSmsMockEnabled()) {
        callBackMsg = '[SMS_MOCK=true] 本地联调模式模拟发送确认短信（未连接物理盒子/商用网关）'
      } else {
        smsStatus = 2
        callBackMsg = '硬件盒子离线且未开启模拟短信，确认短信未发出'
      }

      await pool.query(
        `UPDATE notice_expert_callback
         SET sms_notice_state = ?, sms_notice_content = ?, last_update_time = NOW()
         WHERE call_id = ? OR CAST(extrace_rule_result_id AS CHAR) = ?`,
        [smsStatus, smsContent, callId, String(extractRuleResultId)]
      ).catch(() => {})

      const bulkId = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`
      const detailId = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`
      await pool.query(
        `INSERT INTO bulk_sms (id, content, insert_person_name, insert_time, del_flag) VALUES (?, ?, '系统外呼联动', NOW(), 0)`,
        [bulkId, smsContent]
      ).catch(() => {})
      await pool.query(
        `INSERT INTO bulk_sms_detail (id, bulk_sms_id, phone, name, status, send_date_time, call_back, insert_time, del_flag)
         VALUES (?, ?, ?, ?, ?, NOW(), ?, NOW(), 0)`,
        [detailId, bulkId, String(info.phone), info.eiName || '专家', smsStatus, callBackMsg]
      ).catch(() => {})

      console.log(`[VoiceBox-IoT] ✉️ 专家按键联动短信处理完成: phone=${info.phone}, state=${smsStatus}, msg=${callBackMsg}`)
    } catch (e: any) {
      console.warn('[VoiceBox-IoT] 联动确认短信异常:', e.message)
    }
  }

  protected async persistKeypressResult(call: ActiveCallMeta, cleanKey: string, isAgree: boolean, remark: string, raw: any) {
    const participateState = isAgree ? 1 : 0

    if (call.extractRuleResultId) {
      await pool.query(
        `UPDATE extract_rule_result
         SET participate_state = ?, notice_state = 2, confirm_date = NOW(), last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [participateState, String(call.extractRuleResultId)]
      )

      const [resRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(ei_id AS CHAR) as ei_id FROM extract_rule_result WHERE CAST(id AS CHAR) = ?`,
        [String(call.extractRuleResultId)]
      )
      const eiId = resRows[0]?.ei_id
      if (eiId) {
        await pool.query(
          `UPDATE expert_info_base SET if_lock = ? WHERE CAST(id AS CHAR) = ?`,
          [isAgree ? 1 : 0, String(eiId)]
        ).catch(e => console.warn('[VoiceBox-IoT] 更新专家锁定状态失败:', e.message))
      }
    }

    const [updateCbRes]: any = await pool.query(
      `UPDATE notice_expert_callback
       SET voicekey_callback = ?, remark = ?, last_update_time = NOW()
       WHERE call_id = ?`,
      [JSON.stringify({ keypress: cleanKey, raw }), remark, call.callId]
    )
    if (updateCbRes && updateCbRes.affectedRows === 0 && call.extractRuleResultId) {
      await pool.query(
        `UPDATE notice_expert_callback
         SET voicekey_callback = ?, remark = ?, last_update_time = NOW()
         WHERE CAST(extrace_rule_result_id AS CHAR) = ?
         ORDER BY id DESC LIMIT 1`,
        [JSON.stringify({ keypress: cleanKey, raw }), remark, String(call.extractRuleResultId)]
      )
    }

    if (call.extractRuleResultId) {
      await this.dispatchPostKeypressSms(call.extractRuleResultId, call.callId, isAgree)
    }
  }

  /**
   * 按键业务回调处理：严格仅认 1（同意）/ 0（放弃），非 1/0 立即忽略
   */
  public async handleKeypressCallback(key: string, raw: any = {}) {
    const cleanKey = String(key ?? '').trim()
    if (cleanKey !== voiceConfig.agreeKey && cleanKey !== voiceConfig.rejectKey) {
      console.log(`[VoiceBox-IoT] 忽略无效按键: ${cleanKey}（仅响应 1/0）`)
      return
    }

    console.log(`[VoiceBox-IoT] 执行专家按键判定逻辑: key=${cleanKey}, 当前呼叫:`, this.currentCall)

    this.hangUp()

    let call = this.currentCall
    if (!call) {
      try {
        const [latest] = await pool.query<RowDataPacket[]>(
          `SELECT CAST(id AS CHAR) as id, ei_phone, project_id, rule_id FROM extract_rule_result
           WHERE notice_state = 1 AND participate_state IS NULL
           ORDER BY last_update_time DESC, id DESC LIMIT 1`
        )
        if (latest && latest[0]) {
          call = {
            callId: `vb-fallback-${latest[0].id}`,
            phone: latest[0].ei_phone,
            extractRuleResultId: latest[0].id,
            startTime: Date.now()
          }
        }
      } catch (err: any) {
        console.warn('[VoiceBox-IoT] 匹配待确认记录失败:', err.message)
      }
    }

    if (!call) {
      console.warn('[VoiceBox-IoT] 收到按键回调，但未匹配到正在进行的呼叫会话')
      return
    }

    const isAgree = cleanKey === voiceConfig.agreeKey
    const remark = isAgree ? '专家按 1 同意参加' : '专家按 0 放弃参加'

    try {
      await this.persistKeypressResult(call, cleanKey, isAgree, remark, raw)
    } catch (err: any) {
      console.error('[VoiceBox-IoT] 处理按键回调数据库更新异常:', err.message)
    }

    this.resolveCurrentCall({
      status: isAgree ? 'agreed' : 'rejected',
      keypress: cleanKey,
      reason: remark
    })
  }

  public waitForCallResolution(): Promise<CallResolutionResult> {
    if (this.pendingResolution) {
      const res = this.pendingResolution
      this.pendingResolution = null
      return Promise.resolve(res)
    }
    return new Promise((resolve) => {
      this.callResolutionResolver = resolve
      if (!this.hasConnected && !this.ringTimeoutTimer && this.currentCall) {
        this.startRingTimeout()
      }
    })
  }

  /**
   * 发起拨号呼叫（下发 Dial_Multi 后即启动 35 秒振铃无应答超时定时器）
   */
  public async dial(
    phone: string,
    meta?: { extractRuleResultId?: string | number; callId?: string; audioUrl?: string; audioFileName?: string }
  ): Promise<{ success: boolean; callId: string; message: string }> {
    const cleanPhone = phone.replace(/^\+86/, '').trim()
    const callId = meta?.callId || `vb-${Date.now()}-${Math.floor(Math.random() * 10000)}`

    if (!this.isConnected || !this.isHandshaked) {
      return {
        success: false,
        callId,
        message: '语音盒子未连接，请检查网线与 IP'
      }
    }

    this.clearCallTimers()
    this.isPlaying = false
    this.playCount = 0
    this.hasConnected = false
    this.pendingResolution = null

    const callMeta: ActiveCallMeta = {
      callId,
      phone: cleanPhone,
      extractRuleResultId: meta?.extractRuleResultId,
      audioFileName: meta?.audioFileName,
      audioUrl: meta?.audioUrl,
      startTime: Date.now()
    }
    this.currentCall = callMeta
    this.activeCalls.set(cleanPhone, callMeta)

    console.log(`[VoiceBox-IoT] 📞 发起外呼: 手机号=${cleanPhone}, 设备号=${this.devicename}, 音频=${callMeta.audioFileName || 'expert_notice.wav'}, callId=${callId}`)

    this.sendWsJson({
      command: 'Dial_Multi',
      arguments: {
        phone: cleanPhone,
        devicename: this.devicename
      }
    })

    this.startRingTimeout()

    return {
      success: true,
      callId,
      message: `已向语音盒子下发外呼指令 (${cleanPhone})`
    }
  }

  private sendCheckAudioDownload(boxFileName: string) {
    console.log(`[VoiceBox-IoT] 🔍 下发 CheckAudioDownload 校验文件状态: content=${boxFileName}`)
    this.sendWsJson({
      command: 'CheckAudioDownload',
      arguments: {
        content: boxFileName,
        devicename: this.devicename
      }
    })
  }

  /**
   * 异步非阻塞触发盒子下载音频（支持 YYYY/MM/notice_${callId}.wav 子目录路径）
   */
  public downloadNoticeAudio(customFileName = 'expert_notice.wav', customUrl?: string, customMd5?: string) {
    const relPath = String(customFileName || 'expert_notice.wav').replace(/\\/g, '/').replace(/^\/+/, '')
    const boxFileName = path.basename(relPath)
    const port = process.env.PORT || 8080
    const defaultHost = getBoxHostIp()
    const audioUrl = customUrl || (process.env.VOICEBOX_AUDIO_URL
      ? process.env.VOICEBOX_AUDIO_URL.replace(/\/uploads\/audio\/.*$/, `/uploads/audio/${relPath}`)
      : `http://${defaultHost}:${port}/uploads/audio/${relPath}`)

    let md5 = customMd5 || ''
    try {
      const localFilePath = path.join(process.cwd(), 'uploads/audio', relPath)
      if (!md5 && fs.existsSync(localFilePath)) {
        md5 = crypto.createHash('md5').update(fs.readFileSync(localFilePath)).digest('hex')
      }
    } catch (e: any) {
      console.warn('[VoiceBox-IoT] 计算音频 MD5 异常:', e.message)
    }

    console.log(`[VoiceBox-IoT] 📥 1. 下发盒子内部音频下载指令: file=${relPath}, url=${audioUrl}, content(MD5)=${md5}`)
    this.sendWsJson({
      command: 'audiodownload',
      arguments: {
        url: audioUrl,
        content: md5,
        devicename: this.devicename
      }
    })

    setTimeout(() => {
      if (this.isConnected && this.isHandshaked) {
        this.sendCheckAudioDownload(boxFileName)
      }
    }, 2500)
  }

  /**
   * 两阶段确认下载：下发 audiodownload -> 等待 CheckAudioDownload 确认成功后 resolve(true)
   */
  public downloadNoticeAudioAndWait(customFileName = 'expert_notice.wav', customUrl?: string, customMd5?: string, timeoutMs = 8000): Promise<boolean> {
    if (!this.isConnected || !this.isHandshaked) {
      return Promise.resolve(false)
    }

    const relPath = String(customFileName || 'expert_notice.wav').replace(/\\/g, '/').replace(/^\/+/, '')
    const boxFileName = path.basename(relPath)

    return new Promise((resolve) => {
      const existing = this.pendingAudioChecks.get(boxFileName)
      if (existing) {
        clearTimeout(existing.timer)
        if (existing.checkTimer) clearTimeout(existing.checkTimer)
        existing.resolve(false)
        this.pendingAudioChecks.delete(boxFileName)
      }

      const timer = setTimeout(() => {
        const p = this.pendingAudioChecks.get(boxFileName)
        if (p) {
          if (p.checkTimer) clearTimeout(p.checkTimer)
          this.pendingAudioChecks.delete(boxFileName)
          console.warn(`[VoiceBox-IoT] ⚠️ 音频 ${relPath} 下载校验超时 (${timeoutMs}ms)，继续后续拨号流程`)
          p.resolve(false)
        }
      }, timeoutMs)

      this.pendingAudioChecks.set(boxFileName, {
        fileName: relPath,
        boxFileName,
        customUrl,
        customMd5,
        downloadRetries: 0,
        resolve,
        timer,
        attempts: 1
      })

      this.downloadNoticeAudio(relPath, customUrl, customMd5)
    })
  }

  /**
   * 通过硬件语音盒子 SIM 卡发送短信 (对齐原工程 EV982 真实指令 SendSMSBySMSID)
   */
  public sendSms(phone: string, content: string, smsId?: string): boolean {
    if (!this.isConnected || !this.isHandshaked) return false
    const cleanPhone = phone.replace(/^\+86/, '').trim()
    const cid = smsId || `${Date.now()}${Math.floor(100 + Math.random() * 900)}`
    console.log(`[VoiceBox-IoT] ✉️ 下发盒子硬件短信指令: SendSMSBySMSID -> ${cleanPhone} (cid=${cid})`)
    this.sendWsJson({
      command: 'SendSMSBySMSID',
      cid,
      arguments: {
        devicename: this.devicename,
        phone: cleanPhone,
        content
      }
    })
    return true
  }

  protected playNoticeAudio() {
    const audioContent = path.basename(this.currentCall?.audioFileName || 'expert_notice.wav')
    console.log(`[VoiceBox-IoT] 🔊 发送播音指令: PlayStartRecord_Multi, devicename=${this.devicename}, content=${audioContent}, playCount=${this.playCount}`)
    this.sendWsJson({
      command: 'PlayStartRecord_Multi',
      arguments: {
        devicename: this.devicename,
        content: audioContent
      }
    })
  }

  /**
   * 安全挂机：清空全量定时器；若正在放音则先 PlayStopRecord_Multi，延迟 200ms 再 HangUp_Multi
   */
  public hangUp() {
    this.clearCallTimers()
    const wasPlaying = this.isPlaying
    this.isPlaying = false

    if (wasPlaying) {
      const { hangUpStopDelayMs } = this.getTiming()
      console.log(`[VoiceBox-IoT] ⏹️ 当前正在放音，先发送 PlayStopRecord_Multi，${hangUpStopDelayMs}ms 后再发送 HangUp_Multi...`)
      this.sendWsJson({
        command: 'PlayStopRecord_Multi',
        arguments: {
          devicename: this.devicename
        }
      })
      if (this.hangUpDelayTimer) {
        clearTimeout(this.hangUpDelayTimer)
      }
      this.hangUpDelayTimer = setTimeout(() => {
        this.hangUpDelayTimer = null
        console.log(`[VoiceBox-IoT] 📴 发送挂断电话指令...`)
        this.sendWsJson({
          command: 'HangUp_Multi',
          arguments: {
            devicename: this.devicename
          }
        })
      }, hangUpStopDelayMs)
    } else {
      console.log(`[VoiceBox-IoT] 📴 发送挂断电话指令...`)
      this.sendWsJson({
        command: 'HangUp_Multi',
        arguments: {
          devicename: this.devicename
        }
      })
    }
  }

  protected sendWsJson(data: any) {
    this.sendWsRaw(JSON.stringify(data))
  }

  private sendWsRaw(text: string) {
    if (!this.socket || !this.isConnected || !this.isHandshaked) return
    this.pushEvent('OUT', text)

    const payload = Buffer.from(text, 'utf-8')
    const length = payload.length
    let header: Buffer

    if (length <= 125) {
      header = Buffer.from([0x81, 0x80 | length, 0, 0, 0, 0])
    } else if (length <= 65535) {
      header = Buffer.alloc(8)
      header[0] = 0x81
      header[1] = 0x80 | 126
      header.writeUInt16BE(length, 2)
      header.fill(0, 4, 8)
    } else {
      header = Buffer.alloc(14)
      header[0] = 0x81
      header[1] = 0x80 | 127
      header.writeBigUInt64BE(BigInt(length), 2)
      header.fill(0, 10, 14)
    }

    this.socket.write(Buffer.concat([header, payload]))
  }

  public getStatus() {
    return {
      connected: this.isConnected,
      handshaked: this.isHandshaked,
      isPlaying: this.isPlaying,
      playCount: this.playCount,
      host: this.host,
      port: this.port,
      devicename: this.devicename,
      currentCall: this.currentCall
    }
  }
}

export const voiceBoxService = new VoiceBoxService()

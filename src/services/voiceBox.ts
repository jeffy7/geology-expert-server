import net from 'net'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import os from 'os'
import { pool } from '../config/db'
import type { RowDataPacket } from 'mysql2'

export interface ActiveCallMeta {
  callId: string
  phone: string
  talkId?: string
  extractRuleResultId?: string | number
  audioFileName?: string // 接通后播放的语音文件名（默认为 expert_notice.wav）
  audioUrl?: string      // 接通后播放的语音 URL（服务器生成的 TTS 音频）
  startTime: number
  connectTime?: number
  boxRecordFile?: string
  recordingStarted?: boolean
  recordUploadTriggered?: boolean
}

interface PendingAudioCheck {
  fileName: string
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

class VoiceBoxService {
  private host: string
  private port: number
  private devicename: string
  private socket: net.Socket | null = null
  private isConnected = false
  private isHandshaked = false
  private buffer = Buffer.alloc(0)
  private heartbeatTimer: NodeJS.Timeout | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  private activeCalls = new Map<string, ActiveCallMeta>() // phone -> ActiveCallMeta
  private currentCall: ActiveCallMeta | null = null
  private lastCallMeta: ActiveCallMeta | null = null // 挂断后保留，用于匹配延迟到达的 StopRecord/CallRecord 录音上传事件
  private isRecording = false
  private pendingAudioChecks = new Map<string, PendingAudioCheck>()
  private recentEvents: Array<{ time: string; dir: 'IN' | 'OUT'; raw: string }> = []
  private callResolutionResolver: ((res: { status: 'agreed' | 'rejected' | 'no_response', keypress?: string, reason?: string }) => void) | null = null
  private callTimeoutTimer: NodeJS.Timeout | null = null
  private isStopping = false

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

  public getLastCallMeta() {
    return this.currentCall || this.lastCallMeta
  }

  constructor() {
    this.host = process.env.VOICEBOX_HOST || '192.168.2.4'
    this.port = Number(process.env.VOICEBOX_PORT) || 8555
    this.devicename = process.env.VOICEBOX_DEVICE_NAME || 'EV982EEA9821560762'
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
    if (this.callTimeoutTimer) {
      clearTimeout(this.callTimeoutTimer)
      this.callTimeoutTimer = null
    }
    if (this.socket) {
      this.socket.destroy()
    }
    this.cleanup()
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
    this.isRecording = false
    this.socket = null
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    // 清理未决的音频下载校验，避免阻塞调用方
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
   * 尝试从盒子报文提取录音文件路径，并在捕获到后自动下发 UploadFile 指令上传到本服务端
   */
  private handleCapturedRecordFile(boxFilePath: string, durationSec?: number) {
    const cleanPath = String(boxFilePath || '').trim()
    if (!cleanPath) return
    const meta = this.currentCall || this.lastCallMeta
    if (!meta) return

    if (meta.recordUploadTriggered && meta.boxRecordFile === cleanPath) return // 防止重复触发上传
    meta.boxRecordFile = cleanPath
    meta.recordUploadTriggered = true

    const baseName = path.basename(cleanPath.replace(/\\/g, '/'))
    const computedDuration = durationSec ?? (meta.connectTime ? Math.max(1, Math.round((Date.now() - meta.connectTime) / 1000)) : null)

    pool.query(
      `UPDATE notice_expert_callback
       SET record_file_name = COALESCE(record_file_name, ?),
           record_duration = COALESCE(?, record_duration),
           last_update_time = NOW()
       WHERE call_id = ?`,
      [baseName, computedDuration, meta.callId]
    ).catch((e) => console.warn('[VoiceBox-IoT] 写入录音文件名失败:', e.message))

    this.triggerRecordUpload(cleanPath, meta)
  }

  /**
   * 处理盒子返回的业务事件报文
   */
  private processBoxMessage(text: string) {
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
            this.sendCheckAudioDownload(targetKey)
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
            pending.checkTimer = setTimeout(() => this.sendCheckAudioDownload(targetKey), 1200)
          }
        }
        return
      }

      // 1.3 录音启停与上传回包 (StartRecord_Multi / StopRecord_Multi / UploadFile)
      if (msgType === 'CommandResponse' && invokeCmd === 'startrecord_multi') {
        const ok = this.isSuccessState(data.data?.state)
        console.log(`[VoiceBox-IoT] 🎙️ 盒子开始录音回包: state=${data.data?.state}, message=${data.message || ''}`)
        if (!ok) {
          this.isRecording = false
          if (this.currentCall) {
            this.currentCall.recordingStarted = false
            pool.query(
              `UPDATE notice_expert_callback SET record_state = 0, last_update_time = NOW() WHERE call_id = ? AND record_state = 1`,
              [this.currentCall.callId]
            ).catch(() => {})
          }
          return
        }
        const recName = dyn.recordname || dyn.filename || dyn.file || dyn.path
        if (recName && this.currentCall) {
          this.currentCall.boxRecordFile = String(recName)
        }
        return
      }

      if (msgType === 'CommandResponse' && invokeCmd === 'stoprecord_multi') {
        console.log(`[VoiceBox-IoT] ⏹️ 盒子停止录音回包: state=${data.data?.state}, dyn=${JSON.stringify(dyn)}, message=${data.message || ''}`)
        this.isRecording = false
        const recPath = dyn.recordname || dyn.filename || dyn.file || dyn.path || data.data?.path || this.currentCall?.boxRecordFile || this.lastCallMeta?.boxRecordFile
        if (recPath) {
          this.handleCapturedRecordFile(String(recPath))
        }
        return
      }

      if (msgType === 'CommandResponse' && invokeCmd === 'uploadfile') {
        const ok = this.isSuccessState(data.data?.state)
        console.log(`[VoiceBox-IoT] ☁️ 盒子上传录音文件回包: ok=${ok}, message=${data.message || ''}`)
        const meta = this.currentCall || this.lastCallMeta
        if (!ok && meta) {
          pool.query(
            `UPDATE notice_expert_callback SET record_state = IF(record_state = 2, 2, 3), last_update_time = NOW() WHERE call_id = ?`,
            [meta.callId]
          ).catch(() => {})
        }
        return
      }

      // 1.4 独立通话记录 / 自动录音事件 (CallRecord / CallRecordLast / AutoRecord)
      if (msgType === 'CallRecord' || msgType === 'CallRecordLast' || msgType === 'AutoRecord') {
        console.log(`[VoiceBox-IoT]📼 收到盒子录音/话单事件 (${msgType}):`, JSON.stringify(dyn))
        const recPath = dyn.recordname || dyn.recordfile || dyn.filename || dyn.file || dyn.path
        const duration = dyn.duration !== undefined ? Number(dyn.duration) : (dyn.talktime !== undefined ? Number(dyn.talktime) : undefined)
        if (recPath) {
          this.handleCapturedRecordFile(String(recPath), Number.isFinite(duration) ? duration : undefined)
        }
        return
      }

      // 2. 捕获专家按键事件 (DTMF)
      const rawKey = dyn?.dtmf || dyn?.keypress || data.keypress || data.dtmf || (data.data && (data.data.dtmf || data.data.keypress))
      const key = rawKey !== undefined && rawKey !== null ? String(rawKey).trim() : ''

      if ((msgType === 'DTMF' || key) && key && key !== 'E') {
        console.log(`[VoiceBox-IoT] 🎯 捕获到专家手机按键: [ ${key} ]`)
        this.handleKeypressCallback(key, data)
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

        // 捕获硬件 talkid（用于 EV982E 网络盒子 AutoUpload 录音回传精准匹配）
        if (dyn.talkid && this.currentCall) {
          this.currentCall.talkId = String(dyn.talkid)
          this.lastCallMeta = { ...this.currentCall }
        }

        // 接通 -> 立即播放通知语音 (PlayStartRecord_Multi)
        // 注：EV982E 嵌入式网络盒子不支持 StartRecord_Multi，需在盒子后台开启 AutoRecord + AutoUpload 指向 /etbApi/expert-notice/recording/upload
        if (
          realtimestate === 'outconnected' ||
          realtimestate === 'inconnected' ||
          realtimestate === 'connected' ||
          realtimestate === '4' ||
          stateMsg.includes('接听') ||
          stateMsg.includes('接通')
        ) {
          if (this.currentCall) {
            this.currentCall.connectTime = Date.now()
            this.lastCallMeta = { ...this.currentCall }
          }
          console.log(`[VoiceBox-IoT] 🔊 通话已接通 (${realtimestate})，立即下发 PlayStartRecord_Multi 播报通知语音...`)
          this.playNoticeAudio()
        }

        // 挂断 / 闲置 -> 停止录音并拉起上传
        if (
          realtimestate === 'idle' ||
          realtimestate === 'hangup' ||
          realtimestate === 'disconnected' ||
          realtimestate === '0' ||
          stateMsg.includes('挂断') ||
          stateMsg.includes('空闲') ||
          stateMsg.includes('结束')
        ) {
          if (this.isRecording) {
            this.stopRecord(true)
          }
          if (dyn.recordname) {
            this.handleCapturedRecordFile(String(dyn.recordname))
          }
          if (this.currentCall && this.callResolutionResolver) {
            setTimeout(() => {
              if (this.callResolutionResolver) {
                console.log(`[VoiceBox-IoT] 📴 通话已挂断且未收到确认按键，触发无应答流转`)
                const resolver = this.callResolutionResolver
                this.callResolutionResolver = null
                if (this.callTimeoutTimer) {
                  clearTimeout(this.callTimeoutTimer)
                  this.callTimeoutTimer = null
                }
                this.lastCallMeta = this.currentCall ? { ...this.currentCall } : this.lastCallMeta
                this.currentCall = null
                resolver({
                  status: 'no_response',
                  reason: '通话挂断无按键响应'
                })
              }
            }, 1500)
          }
        }
        return
      }

      // 4. 放音状态事件 (PlayState)
      if (msgType === 'PlayState') {
        const isPlaying = String(dyn.isplaying) === 'true'
        const filename = dyn.filename || ''
        if (isPlaying) {
          console.log(`[VoiceBox-IoT] ▶️ 语音文件 [ ${filename} ] 正在远端播放中...`)
        } else {
          console.log(`[VoiceBox-IoT] ⏹ 语音文件 [ ${filename} ] 播放完毕！保持信道静默等待专家手机按键...`)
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
   * 若语音盒子在线则通过硬件 SendSMS 下发；否则按 SMS_MOCK 落库并记录回执
   */
  public async dispatchPostKeypressSms(extractRuleResultId: string | number, callId: string, isAgree: boolean) {
    if (process.env.ENABLE_SMS_NOTICE === 'false') return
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
      } else if (process.env.SMS_MOCK !== 'false') {
        callBackMsg = '[SMS_MOCK=true] 本地联调模式模拟发送确认短信（未连接物理盒子/商用网关）'
      } else {
        smsStatus = 2
        callBackMsg = '硬件盒子离线且未配置商业短信网关，确认短信未发出'
      }

      // 1. 回写到 notice_expert_callback
      await pool.query(
        `UPDATE notice_expert_callback
         SET sms_notice_state = ?, sms_notice_content = ?, last_update_time = NOW()
         WHERE call_id = ? OR CAST(extrace_rule_result_id AS CHAR) = ?`,
        [smsStatus, smsContent, callId, String(extractRuleResultId)]
      ).catch(() => {})

      // 2. 同步记入 bulk_sms / bulk_sms_detail 留痕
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

  /**
   * 按键业务回调处理：自动驱动数据库与状态变更
   */
  public async handleKeypressCallback(key: string, raw: any = {}) {
    const cleanKey = key.trim()
    console.log(`[VoiceBox-IoT] 执行专家按键判定逻辑: key=${cleanKey}, 当前呼叫:`, this.currentCall)

    // 先停录音再挂断，确保完整录下专家按键反馈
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

    try {
      const isAgree = cleanKey === '1'
      const isReject = cleanKey === '0' || cleanKey === '2'

      const participateState = isAgree ? 1 : isReject ? 0 : null
      const remark = isAgree ? '专家按 1 同意参加' : isReject ? '专家按 0/2 放弃参加' : `收到其他按键: ${cleanKey}`

      if (call.extractRuleResultId && participateState !== null) {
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

      // 触发按键后联动确认/不参会提醒短信
      if (call.extractRuleResultId && (isAgree || isReject)) {
        await this.dispatchPostKeypressSms(call.extractRuleResultId, call.callId, isAgree)
      }

      this.activeCalls.delete(call.phone)
      this.lastCallMeta = { ...call }
      this.currentCall = null

      if (this.callResolutionResolver) {
        const resolver = this.callResolutionResolver
        this.callResolutionResolver = null
        if (this.callTimeoutTimer) {
          clearTimeout(this.callTimeoutTimer)
          this.callTimeoutTimer = null
        }
        resolver({
          status: isAgree ? 'agreed' : isReject ? 'rejected' : 'no_response',
          keypress: cleanKey,
          reason: remark
        })
      }
    } catch (err: any) {
      console.error('[VoiceBox-IoT] 处理按键回调数据库更新异常:', err.message)
    }
  }

  public waitForCallResolution(timeoutMs = 50000): Promise<{ status: 'agreed' | 'rejected' | 'no_response', keypress?: string, reason?: string }> {
    return new Promise((resolve) => {
      this.callResolutionResolver = resolve
      this.callTimeoutTimer = setTimeout(() => {
        if (this.callResolutionResolver) {
          console.warn('[VoiceBox-IoT] ⏰ 通话等待超时 (50秒未响应)，主动停止录音并挂机释放信道...')
          this.hangUp()
          this.callResolutionResolver = null
          this.callTimeoutTimer = null
          this.lastCallMeta = this.currentCall ? { ...this.currentCall } : this.lastCallMeta
          this.currentCall = null
          resolve({
            status: 'no_response',
            reason: '呼叫超时无应答'
          })
        }
      }, timeoutMs)
    })
  }

  /**
   * 发起拨号呼叫
   */
  public async dial(phone: string, meta?: { extractRuleResultId?: string | number, callId?: string, audioUrl?: string, audioFileName?: string }): Promise<{ success: boolean, callId: string, message: string }> {
    const cleanPhone = phone.replace(/^\+86/, '').trim()
    const callId = meta?.callId || `vb-${Date.now()}-${Math.floor(Math.random() * 10000)}`

    if (!this.isConnected || !this.isHandshaked) {
      return {
        success: false,
        callId,
        message: '语音盒子未连接，请检查网线与 IP'
      }
    }

    const callMeta: ActiveCallMeta = {
      callId,
      phone: cleanPhone,
      extractRuleResultId: meta?.extractRuleResultId,
      audioFileName: meta?.audioFileName,
      audioUrl: meta?.audioUrl,
      startTime: Date.now()
    }
    this.currentCall = callMeta
    this.lastCallMeta = { ...callMeta }
    this.activeCalls.set(cleanPhone, callMeta)

    console.log(`[VoiceBox-IoT] 📞 发起外呼: 手机号=${cleanPhone}, 设备号=${this.devicename}, 音频=${callMeta.audioFileName || 'expert_notice.wav'}, callId=${callId}`)

    this.sendWsJson({
      command: 'Dial_Multi',
      arguments: {
        phone: cleanPhone,
        devicename: this.devicename
      }
    })

    return {
      success: true,
      callId,
      message: `已向语音盒子下发外呼指令 (${cleanPhone})`
    }
  }

  private sendCheckAudioDownload(fileName: string) {
    console.log(`[VoiceBox-IoT] 🔍 下发 CheckAudioDownload 校验文件状态: content=${fileName}`)
    this.sendWsJson({
      command: 'CheckAudioDownload',
      arguments: {
        content: fileName,
        devicename: this.devicename
      }
    })
  }

  /**
   * 异步非阻塞触发盒子下载音频（供设备初始化与手动调试）
   */
  public downloadNoticeAudio(customFileName = 'expert_notice.wav', customUrl?: string, customMd5?: string) {
    const port = process.env.PORT || 8080
    const defaultHost = getBoxHostIp()
    const audioUrl = customUrl || (process.env.VOICEBOX_AUDIO_URL
      ? process.env.VOICEBOX_AUDIO_URL.replace(/[^/]+$/, customFileName)
      : `http://${defaultHost}:${port}/uploads/audio/${customFileName}`)

    let md5 = customMd5 || ''
    try {
      const localFilePath = path.join(process.cwd(), 'uploads/audio', customFileName)
      if (!md5 && fs.existsSync(localFilePath)) {
        md5 = crypto.createHash('md5').update(fs.readFileSync(localFilePath)).digest('hex')
      }
    } catch (e: any) {
      console.warn('[VoiceBox-IoT] 计算音频 MD5 异常:', e.message)
    }

    console.log(`[VoiceBox-IoT] 📥 1. 下发盒子内部音频下载指令: file=${customFileName}, url=${audioUrl}, content(MD5)=${md5}`)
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
        this.sendCheckAudioDownload(customFileName)
      }
    }, 2500)
  }

  /**
   * 两阶段确认下载：下发 audiodownload -> 等待 CheckAudioDownload 确认成功后 resolve(true)
   * 对齐原 Java VoiceListener -> CheckAudioDownloadEvent 时序，避免音频尚未下载完就拨号
   */
  public downloadNoticeAudioAndWait(customFileName = 'expert_notice.wav', customUrl?: string, customMd5?: string, timeoutMs = 8000): Promise<boolean> {
    if (!this.isConnected || !this.isHandshaked) {
      return Promise.resolve(false)
    }

    return new Promise((resolve) => {
      const existing = this.pendingAudioChecks.get(customFileName)
      if (existing) {
        clearTimeout(existing.timer)
        if (existing.checkTimer) clearTimeout(existing.checkTimer)
        existing.resolve(false)
        this.pendingAudioChecks.delete(customFileName)
      }

      const timer = setTimeout(() => {
        const p = this.pendingAudioChecks.get(customFileName)
        if (p) {
          if (p.checkTimer) clearTimeout(p.checkTimer)
          this.pendingAudioChecks.delete(customFileName)
          console.warn(`[VoiceBox-IoT] ⚠️ 音频 ${customFileName} 下载校验超时 (${timeoutMs}ms)，继续后续拨号流程`)
          p.resolve(false)
        }
      }, timeoutMs)

      this.pendingAudioChecks.set(customFileName, {
        fileName: customFileName,
        customUrl,
        customMd5,
        downloadRetries: 0,
        resolve,
        timer,
        attempts: 1
      })

      this.downloadNoticeAudio(customFileName, customUrl, customMd5)
    })
  }

  /**
   * 开启双向通话录音 (StartRecord_Multi)
   */
  public startRecord() {
    if (!this.isConnected || !this.isHandshaked) return false
    this.isRecording = true
    if (this.currentCall) {
      this.currentCall.recordingStarted = true
      pool.query(
        `UPDATE notice_expert_callback SET record_state = 1, last_update_time = NOW() WHERE call_id = ?`,
        [this.currentCall.callId]
      ).catch(() => {})
    }
    console.log(`[VoiceBox-IoT] 🎙️ 下发开始通话录音指令: StartRecord_Multi (devicename=${this.devicename})`)
    this.sendWsJson({
      command: 'StartRecord_Multi',
      arguments: {
        devicename: this.devicename
      }
    })
    return true
  }

  /**
   * 停止通话录音并要求盒子转码为 MP3 (StopRecord_Multi)
   */
  public stopRecord(convertToMp3 = true) {
    if (!this.isConnected || !this.isHandshaked) return false
    this.isRecording = false
    console.log(`[VoiceBox-IoT] ⏹️ 下发停止录音指令: StopRecord_Multi (isconverttomp3=${convertToMp3})`)
    this.sendWsJson({
      command: 'StopRecord_Multi',
      arguments: {
        devicename: this.devicename,
        isconverttomp3: convertToMp3 ? 'true' : 'false'
      }
    })
    return true
  }

  /**
   * 下发 UploadFile 指令让硬件盒子把刚录完的通话录音 HTTP POST 上传回本服务端
   */
  public triggerRecordUpload(boxFilePath: string, meta?: { callId?: string; extractRuleResultId?: string | number; phone?: string }) {
    if (!this.isConnected || !this.isHandshaked) return false
    const port = process.env.PORT || 8080
    const host = getBoxHostIp()
    const uploadUrl = process.env.VOICEBOX_RECORD_UPLOAD_URL || `http://${host}:${port}/etbApi/expert-notice/recording/upload`
    const targetMeta = meta || this.currentCall || this.lastCallMeta
    const diykey = 'callId,extractRuleResultId,phone'
    const diyvalue = `${targetMeta?.callId || ''},${targetMeta?.extractRuleResultId || ''},${targetMeta?.phone || ''}`

    console.log(`[VoiceBox-IoT] ☁️ 下发盒子录音上传指令: UploadFile -> ${uploadUrl}, file=${boxFilePath}`)
    this.sendWsJson({
      command: 'UploadFile',
      arguments: {
        url: uploadUrl,
        file: boxFilePath,
        diykey,
        diyvalue
      }
    })
    return true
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

  private playNoticeAudio() {
    const audioContent = this.currentCall?.audioFileName || 'expert_notice.wav'
    console.log(`[VoiceBox-IoT] 🔊 发送播音指令: PlayStartRecord_Multi, devicename=${this.devicename}, content=${audioContent}`)
    this.sendWsJson({
      command: 'PlayStartRecord_Multi',
      arguments: {
        devicename: this.devicename,
        content: audioContent
      }
    })
  }

  public hangUp() {
    if (this.isRecording) {
      this.stopRecord(true)
    }
    console.log(`[VoiceBox-IoT] 📴 发送挂断电话指令...`)
    this.sendWsJson({
      command: 'HangUp_Multi',
      arguments: {
        devicename: this.devicename
      }
    })
  }

  private sendWsJson(data: any) {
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
      isRecording: this.isRecording,
      host: this.host,
      port: this.port,
      devicename: this.devicename,
      currentCall: this.currentCall
    }
  }
}

export const voiceBoxService = new VoiceBoxService()

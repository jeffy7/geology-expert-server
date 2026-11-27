import { Router, Request, Response } from 'express'
import path from 'path'
import fs from 'fs'
import multer from 'multer'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import { voiceBoxService } from '../services/voiceBox'
import { noticeQueueService } from '../services/noticeQueue'
import { ttsService } from '../services/tts'
import { vmsConfig, printVmsProperties, sendTtsVoice } from '../services/vms'
import type { RowDataPacket } from 'mysql2'

const router = Router()

// 录音文件存储配置 (接收硬件语音盒子 UploadFile 上传或人工归档上传)
const recordingStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = ttsService.getRecordingDir()
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    cb(null, dir)
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '.mp3') || '.mp3'
    const safePrefix = String((req.query.callId || req.body?.callId || 'rec')).replace(/[^a-zA-Z0-9_-]/g, '')
    cb(null, `${safePrefix}_${Date.now()}${ext}`)
  }
})
const recordingUpload = multer({
  storage: recordingStorage,
  limits: { fileSize: 50 * 1024 * 1024 }
})

function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) return phone || ''
  return `${phone.substring(0, 3)}****${phone.substring(phone.length - 4)}`
}

function getAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.m4a') return 'audio/mp4'
  return 'application/octet-stream'
}

function streamAudioFile(req: Request, res: Response, absFilePath: string, downloadName: string, asDownload: boolean) {
  if (!fs.existsSync(absFilePath)) {
    return res.status(404).json(errorResponse('音频文件不存在或尚未生成', 404))
  }
  const stat = fs.statSync(absFilePath)
  const fileSize = stat.size
  const mime = getAudioMimeType(absFilePath)

  res.setHeader('Content-Type', mime)
  res.setHeader('Accept-Ranges', 'bytes')
  if (asDownload) {
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`)
  } else {
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`)
  }

  const range = req.headers.range
  if (range && !asDownload) {
    const parts = range.replace(/bytes=/, '').split('-')
    const start = parseInt(parts[0], 10)
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1
    if (isNaN(start) || start >= fileSize) {
      return res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end()
    }
    const safeEnd = Math.min(end, fileSize - 1)
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`)
    res.setHeader('Content-Length', safeEnd - start + 1)
    fs.createReadStream(absFilePath, { start, end: safeEnd }).pipe(res)
  } else {
    res.setHeader('Content-Length', fileSize)
    fs.createReadStream(absFilePath).pipe(res)
  }
}

// 1. 获取语音盒子状态与配置 GET /etbApi/expert-notice/config
router.get('/config', (_req, res) => {
  res.json(successResponse({
    channel: vmsConfig.channel,
    mockVms: vmsConfig.mockVms,
    status: voiceBoxService.getStatus()
  }, '语音外呼服务配置正常'))
})

// 2. 打印脱敏后的 VmsProperties
router.get('/print-vms-properties', (_req, res) => {
  res.json(successResponse({
    ...printVmsProperties(),
    voiceBoxStatus: voiceBoxService.getStatus()
  }))
})

// 2.1 语音盒子实时连接状态 GET /etbApi/expert-notice/voicebox-status
router.get('/voicebox-status', (_req, res) => {
  res.json(successResponse(voiceBoxService.getStatus(), '语音盒子连接状态查询成功'))
})

// 2.1.1 语音盒子最近原始报文跟踪 GET /etbApi/expert-notice/voicebox-events
router.get('/voicebox-events', (_req, res) => {
  res.json(successResponse(voiceBoxService.getRecentEvents(), '语音盒子最近通信报文'))
})

// 2.2 外呼排队与顺呼实时状态 GET /etbApi/expert-notice/queue-status
router.get('/queue-status', (_req, res) => {
  res.json(successResponse(noticeQueueService.getStatus()))
})

// 3. 启动专家抽取排队外呼通知 GET /etbApi/expert-notice/start
router.get('/start', async (req, res) => {
  try {
    const { projectId, ruleId, groupId } = req.query
    if (!projectId || !ruleId) {
      return res.status(400).json(errorResponse('缺少必须的项目ID或规则ID'))
    }

    const queueRes = await noticeQueueService.startQueue(
      String(projectId),
      String(ruleId),
      String(groupId || '1')
    )

    if (!queueRes.success) {
      return res.json(errorResponse(queueRes.message))
    }

    res.json(successResponse(queueRes, queueRes.message))
  } catch (error: any) {
    console.error('[expert-notice] 启动排队通知失败:', error)
    res.status(500).json(errorResponse(error.message || '启动排队通知失败'))
  }
})

// 4. 继续通知未确认专家 GET /etbApi/expert-notice/continue
router.get('/continue', async (req, res) => {
  try {
    const { projectId, ruleId, groupId } = req.query
    if (!projectId || !ruleId) {
      return res.status(400).json(errorResponse('缺少必须的项目ID或规则ID'))
    }

    const queueRes = await noticeQueueService.startQueue(
      String(projectId),
      String(ruleId),
      String(groupId || '')
    )

    if (!queueRes.success) {
      return res.json(successResponse({ count: 0, details: [], ...queueRes }, queueRes.message))
    }
    res.json(successResponse(queueRes, queueRes.message))
  } catch (error: any) {
    console.error('[expert-notice] 继续通知失败:', error)
    res.status(500).json(errorResponse(error.message || '继续通知失败'))
  }
})

// 5. 手动补偿卡住的通知状态并重试 GET /etbApi/expert-notice/sendCallBack
router.get('/sendCallBack', async (req, res) => {
  try {
    const { projectId, ruleId, groupId = '' } = req.query
    if (!projectId && !ruleId) {
      return res.status(400).json(errorResponse('请提供 projectId 或 ruleId'))
    }

    let where = `WHERE r.notice_state = 1 AND r.participate_state IS NULL AND COALESCE(r.avoidance_flag, 0) = 0`
    const params: any[] = []
    if (projectId) { where += ' AND CAST(r.project_id AS CHAR) = ?'; params.push(String(projectId)) }
    if (ruleId) { where += ' AND (CAST(r.rule_id AS CHAR) = ? OR CAST(r.sext_rule_id AS CHAR) = ?)'; params.push(String(ruleId), String(ruleId)) }

    const [stuckRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(r.id AS CHAR) as id, CAST(r.project_id AS CHAR) as projectId, CAST(r.rule_id AS CHAR) as ruleId
       FROM extract_rule_result r ${where}`,
      params
    )

    for (const row of stuckRows) {
      await pool.query(
        `INSERT INTO notice_expert_callback (id, extrace_rule_result_id, call_id, retry_num, remark, voice_failure_callback, insert_time)
         VALUES (?, ?, ?, 1, '手动补偿超时回调，重新入队', ?, NOW())`,
        [`${Date.now()}${Math.floor(100 + Math.random() * 900)}`, row.id, `compensate-${Date.now()}-${row.id}`, JSON.stringify({ code: 3, msg: 'timeout_compensate' })]
      ).catch(() => {})
    }

    let requeueResult: any = null
    if (stuckRows.length > 0) {
      requeueResult = await noticeQueueService.startQueue(
        String(projectId || stuckRows[0].projectId),
        String(ruleId || stuckRows[0].ruleId),
        String(groupId || '')
      )
    }

    res.json(successResponse({
      compensatedCount: stuckRows.length,
      requeueResult
    }, stuckRows.length > 0 ? `已补偿 ${stuckRows.length} 条超时通知并重新入队` : '当前无卡住的待回调通知'))
  } catch (error: any) {
    res.status(500).json(errorResponse('补偿回调执行失败: ' + error.message))
  }
})

// 6. 专家外呼流水详情 GET /etbApi/expert-notice/detail (含播报语音、通话录音与联动短信全字段)
router.get('/detail', async (req, res) => {
  try {
    const {
      extractRuleResultId,
      extraceRuleResultId,
      current = '1',
      size = '10'
    } = req.query

    const targetId = extractRuleResultId || extraceRuleResultId
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE IFNULL(c.del_flag, 0) = 0'
    const params: any[] = []

    if (targetId) {
      whereClause += ' AND CAST(c.extrace_rule_result_id AS CHAR) = ?'
      params.push(String(targetId))
    }

    const [cntRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM notice_expert_callback c ${whereClause}`,
      params
    )
    const total = Number(cntRows[0]?.total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(c.id AS CHAR) as id,
              CAST(c.extrace_rule_result_id AS CHAR) as extrace_rule_result_id,
              c.call_id, c.retry_num, c.remark,
              c.voicekey_callback, c.voice_failure_callback, c.voiceprompt_callback,
              c.notice_audio_file, c.notice_audio_url,
              c.record_file_name, c.record_file_url, c.record_duration, IFNULL(c.record_state, 0) as record_state,
              IFNULL(c.sms_notice_state, 0) as sms_notice_state, c.sms_notice_content,
              DATE_FORMAT(c.insert_time, '%Y-%m-%d %H:%i:%s') as insert_time,
              DATE_FORMAT(c.last_update_time, '%Y-%m-%d %H:%i:%s') as last_update_time,
              r.ei_name, r.ei_phone, r.participate_state
       FROM notice_expert_callback c
       LEFT JOIN extract_rule_result r ON c.extrace_rule_result_id = r.id
       ${whereClause}
       ORDER BY c.insert_time DESC, c.id DESC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    const parseJsonSafe = (val: any) => {
      if (!val) return null
      if (typeof val === 'object') return val
      try { return JSON.parse(val) } catch { return val }
    }

    const list = rows.map((r: any) => {
      const voicekeyCallback = parseJsonSafe(r.voicekey_callback)
      const voiceFailureCallback = parseJsonSafe(r.voice_failure_callback)
      const voicepromptCallback = parseJsonSafe(r.voiceprompt_callback)
      const keypress = voicekeyCallback?.keypress || voicekeyCallback?.keyPress ||
        (r.participate_state === 1 ? '1' : r.participate_state === 0 ? '2' : null)
      const mobile = vmsConfig.enableDesensitization ? maskPhone(r.ei_phone || '') : (r.ei_phone || '')
      const audioFile = r.notice_audio_file || ''
      const audioPlayUrl = r.notice_audio_url || (audioFile ? `/etbApi/expert-system/expert-notice/audio/play/${encodeURIComponent(audioFile)}` : '')
      const audioDownloadUrl = audioFile ? `/etbApi/expert-system/expert-notice/audio/download?callbackId=${r.id}` : ''
      const hasRecord = Number(r.record_state) === 2 && Boolean(r.record_file_name)
      const recordPlayUrl = hasRecord ? `/etbApi/expert-system/expert-notice/recording/play/${r.id}` : ''
      const recordDownloadUrl = hasRecord ? `/etbApi/expert-system/expert-notice/recording/download?callbackId=${r.id}` : ''

      return {
        id: r.id,
        extrace_rule_result_id: r.extrace_rule_result_id,
        extraceRuleResultId: r.extrace_rule_result_id,
        callId: r.call_id,
        retryNum: Number(r.retry_num || 0),
        remark: r.remark || '',
        mobile,
        eiName: r.ei_name || '',
        keypress,
        participateState: r.participate_state,
        callStatus: r.participate_state === 1 ? '已确认' : r.participate_state === 0 ? '已拒绝' : '通知中',
        voicekeyCallback,
        voiceFailureCallback,
        voicepromptCallback,
        noticeAudioFile: audioFile,
        noticeAudioUrl: audioPlayUrl,
        noticeAudioDownloadUrl: audioDownloadUrl,
        recordFileName: r.record_file_name || '',
        recordFileUrl: recordPlayUrl,
        recordDownloadUrl,
        recordDuration: r.record_duration !== null && r.record_duration !== undefined ? Number(r.record_duration) : null,
        recordState: Number(r.record_state || 0),
        smsNoticeState: Number(r.sms_notice_state || 0),
        smsNoticeContent: r.sms_notice_content || '',
        insertTime: r.insert_time,
        lastUpdateTime: r.last_update_time
      }
    })

    res.json(successResponse({
      total,
      list,
      current: p,
      size: ps,
      pageNum: p,
      pageSize: ps,
      startRow: total > 0 ? offset + 1 : 0,
      endRow: offset + list.length,
      pages: Math.ceil(total / ps)
    }))
  } catch (error: any) {
    console.error('[expert-notice] 查询通知明细失败:', error)
    res.status(500).json(errorResponse(error.message || '查询通知明细失败'))
  }
})

// 7. 外呼时间轴流水 GET /etbApi/expert-notice/time-line (含播报语音、录音存证与联动短信真实节点)
router.get('/time-line', async (req, res) => {
  try {
    const { callId, extractRuleResultId, extraceRuleResultId } = req.query
    const resId = extractRuleResultId || extraceRuleResultId
    if (!callId && !resId) {
      return res.status(400).json(errorResponse('必须提供 callId 或 extractRuleResultId'))
    }

    const where = callId ? 'WHERE c.call_id = ?' : 'WHERE CAST(c.extrace_rule_result_id AS CHAR) = ?'
    const param = callId ? String(callId) : String(resId)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(c.id AS CHAR) as id, c.call_id, c.retry_num, c.remark,
              c.voicekey_callback, c.voice_failure_callback, c.voiceprompt_callback,
              c.notice_audio_file, c.record_file_name, c.record_duration, IFNULL(c.record_state, 0) as record_state,
              IFNULL(c.sms_notice_state, 0) as sms_notice_state, c.sms_notice_content,
              DATE_FORMAT(c.insert_time, '%Y-%m-%d %H:%i:%s') as insert_time,
              DATE_FORMAT(c.last_update_time, '%Y-%m-%d %H:%i:%s') as last_update_time,
              r.ei_name, r.participate_state
       FROM notice_expert_callback c
       LEFT JOIN extract_rule_result r ON c.extrace_rule_result_id = r.id
       ${where}
       ORDER BY c.insert_time ASC, c.id ASC`,
      [param]
    )

    if (rows.length === 0) {
      return res.json(successResponse({ callId: callId || '', timeline: [], expert: null }))
    }

    const timeline: any[] = []
    for (const item of rows) {
      if (item.notice_audio_file) {
        timeline.push({
          timestamp: item.insert_time,
          time: item.insert_time,
          event: `已合成专属播报语音（${item.notice_audio_file}）`,
          content: `已合成专属播报语音（${item.notice_audio_file}）`,
          status: 'AUDIO_READY',
          type: 'info'
        })
      }
      timeline.push({
        timestamp: item.insert_time,
        time: item.insert_time,
        event: `第 ${Number(item.retry_num || 1)} 次发起语音外呼 (${item.call_id || ''})`,
        content: `第 ${Number(item.retry_num || 1)} 次发起语音外呼 (${item.call_id || ''})`,
        status: 'INIT',
        type: 'primary'
      })
      if (item.voiceprompt_callback) {
        timeline.push({
          timestamp: item.last_update_time || item.insert_time,
          time: item.last_update_time || item.insert_time,
          event: '语音播报状态回执已到达',
          content: '语音播报状态回执已到达',
          status: 'ANSWERED',
          type: 'primary'
        })
      }
      if (item.voice_failure_callback) {
        timeline.push({
          timestamp: item.last_update_time || item.insert_time,
          time: item.last_update_time || item.insert_time,
          event: item.remark || '外呼异常或未接通',
          content: item.remark || '外呼异常或未接通',
          status: 'FAILED',
          type: 'danger'
        })
      }
      if (item.voicekey_callback || item.last_update_time) {
        const msg = item.remark || (item.participate_state === 1 ? '专家按键确认参会' : item.participate_state === 0 ? '专家拒绝参会或超时未响应' : '等待按键响应')
        timeline.push({
          timestamp: item.last_update_time || item.insert_time,
          time: item.last_update_time || item.insert_time,
          event: msg,
          content: msg,
          status: item.participate_state === 1 ? 'CONFIRMED' : item.participate_state === 0 ? 'REJECTED' : 'PENDING',
          type: item.participate_state === 1 ? 'success' : item.participate_state === 0 ? 'danger' : 'warning'
        })
      }
      if (Number(item.record_state) === 2 && item.record_file_name) {
        const recMsg = `通话录音已上传归档（${item.record_file_name}${item.record_duration ? `，时长 ${item.record_duration} 秒` : ''}）`
        timeline.push({
          timestamp: item.last_update_time || item.insert_time,
          time: item.last_update_time || item.insert_time,
          event: recMsg,
          content: recMsg,
          status: 'RECORDED',
          type: 'success'
        })
      }
      if (Number(item.sms_notice_state) === 1) {
        const smsMsg = '已触发按键确认联动提醒短信'
        timeline.push({
          timestamp: item.last_update_time || item.insert_time,
          time: item.last_update_time || item.insert_time,
          event: smsMsg,
          content: smsMsg,
          status: 'SMS_SENT',
          type: 'success'
        })
      }
    }

    res.json(successResponse({ callId: callId || rows[0].call_id, timeline, expert: rows[0].ei_name || '' }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// =========================================================================
// 7.1 播报语音播放与下载 (支持 HTML5 <audio> Range 拖动 & 附件下载)
// =========================================================================
router.get('/audio/play/:fileName', (req, res) => {
  const safeName = path.basename(String(req.params.fileName || ''))
  if (!safeName) return res.status(400).json(errorResponse('缺少语音文件名'))
  const absPath = path.join(ttsService.getAudioDir(), safeName)
  streamAudioFile(req, res, absPath, safeName, req.query.download === '1')
})

router.get('/audio/download', async (req, res) => {
  try {
    const { callbackId, callId, extractRuleResultId, fileName } = req.query
    let targetFile = fileName ? path.basename(String(fileName)) : ''

    if (!targetFile && (callbackId || callId || extractRuleResultId)) {
      const where = callbackId
        ? 'WHERE CAST(id AS CHAR) = ?'
        : callId
          ? 'WHERE call_id = ?'
          : 'WHERE CAST(extrace_rule_result_id AS CHAR) = ?'
      const param = String(callbackId || callId || extractRuleResultId)
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT notice_audio_file FROM notice_expert_callback ${where} ORDER BY id DESC LIMIT 1`,
        [param]
      )
      targetFile = rows[0]?.notice_audio_file ? path.basename(String(rows[0].notice_audio_file)) : ''
    }

    if (!targetFile) targetFile = 'expert_notice.wav'
    const absPath = path.join(ttsService.getAudioDir(), targetFile)
    streamAudioFile(req, res, absPath, targetFile, true)
  } catch (error: any) {
    res.status(500).json(errorResponse('下载播报语音失败: ' + error.message))
  }
})

// =========================================================================
// 7.2 通话录音接收上传 (硬件盒子 UploadFile 回调) & 在线播放 / 下载
// =========================================================================
router.post('/recording/upload', recordingUpload.any(), async (req, res) => {
  try {
    const files = (req.files as Express.Multer.File[]) || []
    const uploaded = files[0]
    if (!uploaded) {
      return res.status(400).json(errorResponse('未接收到录音文件'))
    }

    // 解析硬件盒子 UploadFile 附带的 diykey / diyvalue 或标准表单/query字段
    const meta: Record<string, string> = {}
    if (req.body?.diykey && req.body?.diyvalue) {
      const keys = String(req.body.diykey).split(',').map((s: string) => s.trim())
      const vals = String(req.body.diyvalue).split(',').map((s: string) => s.trim())
      keys.forEach((k: string, idx: number) => {
        if (k) meta[k] = vals[idx] || ''
      })
    }

    const callId = String(req.body?.callId || req.query.callId || meta.callId || '').trim()
    const resultId = String(req.body?.extractRuleResultId || req.query.extractRuleResultId || meta.extractRuleResultId || '').trim()
    const origNamePhoneMatch = String(uploaded.originalname || '').match(/(1[3-9]\d{9})/)
    const phone = String(
      req.body?.phone || req.body?.number || req.query.phone || req.query.number || meta.phone || origNamePhoneMatch?.[1] || ''
    ).replace(/^\+86/, '').trim()
    const durationRaw = req.body?.duration || req.body?.talktime || req.query.duration
    const duration = durationRaw !== undefined && durationRaw !== '' && !isNaN(Number(durationRaw)) ? Number(durationRaw) : null

    const savedFileName = uploaded.filename
    let matchedCallbackId: string | null = null

    if (callId) {
      const [cb] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id FROM notice_expert_callback WHERE call_id = ? ORDER BY id DESC LIMIT 1`,
        [callId]
      )
      matchedCallbackId = cb[0]?.id || null
    }
    if (!matchedCallbackId && resultId) {
      const [cb] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id FROM notice_expert_callback WHERE CAST(extrace_rule_result_id AS CHAR) = ? ORDER BY id DESC LIMIT 1`,
        [resultId]
      )
      matchedCallbackId = cb[0]?.id || null
    }
    if (!matchedCallbackId && phone) {
      const [cb] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(c.id AS CHAR) as id
         FROM notice_expert_callback c
         LEFT JOIN extract_rule_result r ON c.extrace_rule_result_id = r.id
         WHERE r.ei_phone = ?
         ORDER BY c.id DESC LIMIT 1`,
        [phone]
      )
      matchedCallbackId = cb[0]?.id || null
    }
    if (!matchedCallbackId) {
      const recentMeta = voiceBoxService.getLastCallMeta()
      if (recentMeta?.callId && Date.now() - recentMeta.startTime < 5 * 60 * 1000) {
        const [cb] = await pool.query<RowDataPacket[]>(
          `SELECT CAST(id AS CHAR) as id FROM notice_expert_callback WHERE call_id = ? ORDER BY id DESC LIMIT 1`,
          [recentMeta.callId]
        )
        matchedCallbackId = cb[0]?.id || null
      }
    }

    const playUrl = matchedCallbackId
      ? `/etbApi/expert-system/expert-notice/recording/play/${matchedCallbackId}`
      : `/uploads/recordings/${encodeURIComponent(savedFileName)}`

    if (matchedCallbackId) {
      await pool.query(
        `UPDATE notice_expert_callback
         SET record_file_name = ?,
             record_file_url = ?,
             record_duration = COALESCE(?, record_duration),
             record_state = 2,
             last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [savedFileName, playUrl, duration, matchedCallbackId]
      )
    }

    console.log(`[VoiceBox-Recording] ✅ 通话录音上传落库成功: file=${savedFileName}, size=${uploaded.size}, callbackId=${matchedCallbackId || 'unmatched'}`)
    res.json(successResponse({
      callbackId: matchedCallbackId,
      callId,
      extractRuleResultId: resultId,
      recordFileName: savedFileName,
      recordFileUrl: playUrl,
      recordDownloadUrl: matchedCallbackId ? `/etbApi/expert-system/expert-notice/recording/download?callbackId=${matchedCallbackId}` : playUrl,
      size: uploaded.size,
      duration
    }, '通话录音上传并归档成功'))
  } catch (error: any) {
    console.error('[VoiceBox-Recording] 录音上传失败:', error)
    res.status(500).json(errorResponse('通话录音上传失败: ' + error.message))
  }
})

router.get('/recording/play/:callbackId', async (req, res) => {
  try {
    const cbId = String(req.params.callbackId || '').trim()
    if (!cbId) return res.status(400).json(errorResponse('缺少回调记录ID'))
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT record_file_name FROM notice_expert_callback WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [cbId]
    )
    const fileName = rows[0]?.record_file_name ? path.basename(String(rows[0].record_file_name)) : ''
    if (!fileName) return res.status(404).json(errorResponse('该外呼记录暂无通话录音', 404))
    const absPath = path.join(ttsService.getRecordingDir(), fileName)
    streamAudioFile(req, res, absPath, fileName, req.query.download === '1')
  } catch (error: any) {
    res.status(500).json(errorResponse('读取通话录音失败: ' + error.message))
  }
})

router.get('/recording/download', async (req, res) => {
  try {
    const { callbackId, callId, extractRuleResultId, fileName } = req.query
    let targetFile = fileName ? path.basename(String(fileName)) : ''
    if (!targetFile && (callbackId || callId || extractRuleResultId)) {
      const where = callbackId
        ? 'WHERE CAST(id AS CHAR) = ?'
        : callId
          ? 'WHERE call_id = ?'
          : 'WHERE CAST(extrace_rule_result_id AS CHAR) = ?'
      const param = String(callbackId || callId || extractRuleResultId)
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT record_file_name FROM notice_expert_callback ${where} AND record_file_name IS NOT NULL ORDER BY id DESC LIMIT 1`,
        [param]
      )
      targetFile = rows[0]?.record_file_name ? path.basename(String(rows[0].record_file_name)) : ''
    }
    if (!targetFile) return res.status(404).json(errorResponse('未找到对应的通话录音文件', 404))
    const absPath = path.join(ttsService.getRecordingDir(), targetFile)
    streamAudioFile(req, res, absPath, targetFile, true)
  } catch (error: any) {
    res.status(500).json(errorResponse('下载通话录音失败: ' + error.message))
  }
})

// 7.3 硬件录音手动控制调试口 (StartRecord_Multi / StopRecord_Multi / UploadFile)
router.post('/recording/start', (_req, res) => {
  const ok = voiceBoxService.startRecord()
  if (!ok) return res.status(502).json(errorResponse('语音盒子未连接，无法开启录音', 502))
  res.json(successResponse({ recording: true }, '已向语音盒子下发开始录音指令'))
})

router.post('/recording/stop', (req, res) => {
  const convertToMp3 = req.body?.convertToMp3 !== false
  const ok = voiceBoxService.stopRecord(convertToMp3)
  if (!ok) return res.status(502).json(errorResponse('语音盒子未连接，无法停止录音', 502))
  res.json(successResponse({ recording: false, convertToMp3 }, '已向语音盒子下发停止录音指令'))
})

router.post('/recording/trigger-upload', (req, res) => {
  const { file, callId, extractRuleResultId, phone } = req.body || {}
  if (!file) return res.status(400).json(errorResponse('请提供盒子端录音文件路径 file'))
  const ok = voiceBoxService.triggerRecordUpload(String(file), { callId, extractRuleResultId, phone })
  if (!ok) return res.status(502).json(errorResponse('语音盒子未连接，无法触发录音上传', 502))
  res.json(successResponse({ triggered: true, file }, '已向语音盒子下发录音上传指令'))
})

// 8. 原生测试短信接口 GET /etbApi/expert-notice/test-send-sms
router.get('/test-send-sms', (req, res) => {
  const phone = String(req.query.phone || '').trim()
  const content = String(req.query.content || '【内蒙古地调院评审中心】外呼联动短信通道连通性测试').trim()
  const boxOnline = voiceBoxService.getStatus().handshaked
  if (phone && boxOnline) {
    voiceBoxService.sendSms(phone, content)
    return res.json(successResponse({ status: 'ok', isMockChannel: false, channel: 'voicebox', phone, msg: '已通过语音盒子下发测试短信' }))
  }
  const isMock = process.env.SMS_MOCK !== 'false'
  res.json(successResponse({
    status: 'ok',
    isMockChannel: isMock,
    phone,
    msg: isMock ? '[SMS_MOCK=true] 本地联调模拟短信通道就绪' : '短信通道配置正常（硬件盒子当前未在线）'
  }))
})

// 9. 原生测试外呼接口 GET /etbApi/expert-notice/send-test-message
router.get('/send-test-message', async (req, res) => {
  const { phone } = req.query
  if (!phone) {
    return res.status(400).json(errorResponse('请提供 phone 参数'))
  }
  const result = await sendTtsVoice(String(phone), ['地调院外呼通道连通性测试'])
  res.json(successResponse(result))
})

// 10. 发起单通测试外呼 POST /etbApi/expert-notice/test-call
router.post('/test-call', async (req, res) => {
  try {
    const { phone } = req.body
    if (!phone) {
      return res.status(400).json(errorResponse('必须提供测试手机号 phone'))
    }
    const result = await sendTtsVoice(String(phone), ['地调院测试外呼'])
    if (result.success) {
      res.json(successResponse(result, result.message))
    } else {
      res.status(502).json(errorResponse(result.message, 502))
    }
  } catch (error: any) {
    console.error('[expert-notice] 测试外呼异常:', error)
    res.status(500).json(errorResponse(error.message || '测试呼叫异常'))
  }
})

// 11. 模拟专家手机按键联调接口 POST /etbApi/expert-notice/simulate-keypress (受显式开关控制)
router.post('/simulate-keypress', async (req, res) => {
  if (process.env.ENABLE_SIMULATE_ENDPOINTS === 'false') {
    return res.status(403).json(errorResponse('生产环境已关闭模拟按键调试接口', 403))
  }
  try {
    const { keypress = '1', key = '1', projectId, ruleId, groupId } = req.body || {}
    const k = String(keypress || key || '1').trim()
    await voiceBoxService.handleKeypressCallback(k, { simulated: true })

    let pId = projectId
    let rId = ruleId
    let detectedGroup = groupId
    if (!pId || !rId || !detectedGroup) {
      const [latest] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(project_id AS CHAR) as projectId, CAST(rule_id AS CHAR) as ruleId,
                IF(IFNULL(leader, 0) = 1 OR condition_key LIKE '%leader%' OR condition_key LIKE '%Leader%', '1', '2') as gId
         FROM extract_rule_result WHERE notice_state IN (1, 2) ORDER BY last_update_time DESC, id DESC LIMIT 1`
      )
      pId = pId || latest[0]?.projectId
      rId = rId || latest[0]?.ruleId
      detectedGroup = detectedGroup || latest[0]?.gId || '2'
    }
    if (pId && rId) {
      await noticeQueueService.checkGroupCompletion(pId, rId, String(detectedGroup))
    }
    res.json(successResponse({ isMock: true, keypress: k, groupId: detectedGroup }, `已模拟专家手机按键【${k}】(${k === '1' ? '确认同意参会' : '放弃评审参会'})`))
  } catch (err: any) {
    res.status(500).json(errorResponse('模拟按键异常: ' + err.message))
  }
})

// 12. 语音设备按键/结果回调接口 POST /etbApi/expert-notice/callback (含失败码自动停用 + 按键联动确认短信)
router.post('/callback', async (req, res) => {
  try {
    const payload = req.body || {}
    const keyBody = payload.voicekey_callback || payload.voicekeyCallback || null
    const promptBody = payload.voiceprompt_callback || payload.voicepromptCallback || null
    const failureBody = payload.voice_failure_callback || payload.voiceFailureCallback || null

    const callId = payload.callId || payload.callid || payload.voiceId || keyBody?.callid || promptBody?.callid || failureBody?.callid
    const mobile = payload.mobile || payload.calledNumber || payload.phone || keyBody?.mobile || promptBody?.mobile || failureBody?.mobile
    const keypress = payload.keypress || payload.keyPress || payload.digit || keyBody?.keypress || keyBody?.keyPress

    if (!callId && !mobile) {
      return res.json({ result: 0, errmsg: 'OK' })
    }

    let resultId: string | null = null
    let cbId: string | null = null
    if (callId) {
      const [cbRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, CAST(extrace_rule_result_id AS CHAR) as resId FROM notice_expert_callback WHERE call_id = ? LIMIT 1`,
        [String(callId)]
      )
      cbId = cbRows[0]?.id || null
      resultId = cbRows[0]?.resId || null
    }
    if (!resultId && mobile) {
      const cleanMobile = String(mobile).replace(/^\+86/, '')
      const [rRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id FROM extract_rule_result WHERE ei_phone = ? AND participate_state IS NULL ORDER BY id DESC LIMIT 1`,
        [cleanMobile]
      )
      resultId = rRows[0]?.id || null
    }

    if (promptBody && cbId) {
      await pool.query(
        `UPDATE notice_expert_callback SET voiceprompt_callback = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
        [JSON.stringify(promptBody), cbId]
      )
    }

    if (failureBody) {
      const failCode = Number(failureBody.failure_code ?? failureBody.code)
      const failReason = failureBody.failure_reason || failureBody.msg || '外呼失败回调'
      if (cbId) {
        await pool.query(
          `UPDATE notice_expert_callback SET voice_failure_callback = ?, remark = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
          [JSON.stringify(failureBody), failReason, cbId]
        )
      }
      // 对齐 Java VoiceBoxNoticeManager:219-223：空号/停机等特定失败码自动停用该专家
      if (resultId && Number.isFinite(failCode) && vmsConfig.ignoreRetryFailCodeList.includes(failCode)) {
        const [rData] = await pool.query<RowDataPacket[]>(
          `SELECT CAST(ei_id AS CHAR) as eiId FROM extract_rule_result WHERE CAST(id AS CHAR) = ? LIMIT 1`,
          [resultId]
        )
        if (rData[0]?.eiId) {
          await pool.query(
            `UPDATE expert_info_base SET if_stop = 1, stop_date = NOW(), last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
            [rData[0].eiId]
          ).catch(() => {})
          console.log(`[expert-notice] 🚫 专家手机号异常 (failCode=${failCode})，已自动停用专家 eiId=${rData[0].eiId}`)
        }
      }
    }

    if (keypress !== undefined && keypress !== null && String(keypress).trim() !== '') {
      const k = String(keypress).trim()
      const isAgree = k === String(vmsConfig.agreeKey)
      const isReject = k === String(vmsConfig.rejectKey) || k === '0'

      if (cbId) {
        await pool.query(
          `UPDATE notice_expert_callback SET voicekey_callback = ?, remark = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
          [JSON.stringify(payload), isAgree ? `专家按键【${k}】确认同意参会` : isReject ? `专家按键【${k}】拒绝参会` : `收到按键【${k}】`, cbId]
        )
      }

      if (resultId) {
        const [rData] = await pool.query<RowDataPacket[]>(
          `SELECT CAST(id AS CHAR) as id, CAST(ei_id AS CHAR) as eiId, CAST(project_id AS CHAR) as projectId,
                  CAST(rule_id AS CHAR) as ruleId, participate_state as participateState,
                  IF(IFNULL(leader, 0) = 1 OR condition_key LIKE '%leader%' OR condition_key LIKE '%Leader%', '1', '2') as gId
           FROM extract_rule_result WHERE CAST(id AS CHAR) = ? LIMIT 1`,
          [resultId]
        )
        const rec = rData[0]
        if (rec && (rec.participateState === null || rec.participateState === undefined)) {
          if (isAgree) {
            await pool.query(
              `UPDATE extract_rule_result SET participate_state = 1, notice_state = 2, confirm_date = NOW() WHERE CAST(id AS CHAR) = ?`,
              [resultId]
            )
            if (rec.eiId) {
              await pool.query(`UPDATE expert_info_base SET if_lock = 1 WHERE CAST(id AS CHAR) = ?`, [rec.eiId]).catch(() => {})
            }
          } else if (isReject) {
            await pool.query(
              `UPDATE extract_rule_result SET participate_state = 0, notice_state = 2, confirm_date = NOW() WHERE CAST(id AS CHAR) = ?`,
              [resultId]
            )
            if (rec.eiId) {
              await pool.query(`UPDATE expert_info_base SET if_lock = 0 WHERE CAST(id AS CHAR) = ?`, [rec.eiId]).catch(() => {})
            }
          }
          if (isAgree || isReject) {
            await voiceBoxService.dispatchPostKeypressSms(resultId, String(callId || ''), isAgree)
          }
          await noticeQueueService.checkGroupCompletion(rec.projectId, rec.ruleId, rec.gId)
        }
      }
    }

    res.json({ result: 0, errmsg: 'OK' })
  } catch (error: any) {
    console.error('[expert-notice] 回调处理异常:', error)
    res.status(500).json({ result: -1, errmsg: error.message })
  }
})

// 13. 调试：手动触发盒子下载音频 GET /etbApi/expert-notice/trigger-download
router.get('/trigger-download', (req, res) => {
  const url = req.query.url as string
  const fileName = (req.query.fileName as string) || 'expert_notice.wav'
  if (url) {
    process.env.VOICEBOX_AUDIO_URL = url
  }
  voiceBoxService.downloadNoticeAudio(fileName, url || undefined)
  res.json(successResponse({ fileName, url: url || process.env.VOICEBOX_AUDIO_URL || '' }, '已下发音频下载指令给盒子'))
})

export default router

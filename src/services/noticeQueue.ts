import { pool } from '../config/db'
import { voiceBoxService } from './voiceBox'
import { ttsService } from './tts'
import { vmsConfig, sendTtsVoice } from './vms'
import { popNextSubstituteFromPool } from './extractService'
import type { RowDataPacket } from 'mysql2'

export interface QueueItem {
  id: number | string
  projectId: string
  ruleId: string
  groupId: string // '1' = 组长, '2' = 组员
  eiId: number | string
  eiName: string
  phone: string
  retryNum: number
}

class NoticeQueueService {
  private queue: QueueItem[] = []
  private isProcessing = false
  private currentRunningProject: { projectId: string; ruleId: string; groupId: string } | null = null
  private currentDialing: QueueItem | null = null

  public getStatus() {
    return {
      isProcessing: this.isProcessing,
      queueLength: this.queue.length,
      currentRunningProject: this.currentRunningProject,
      currentDialing: this.currentDialing ? {
        id: this.currentDialing.id,
        name: this.currentDialing.eiName,
        phone: this.currentDialing.phone,
        retryNum: this.currentDialing.retryNum
      } : null
    }
  }

  private async upsertGroupState(projectId: string, ruleId: string, isLeaderGroup: boolean, extractState: number, extractingState: number) {
    const groupKey = `${ruleId}_${isLeaderGroup ? 'Leader' : 'Crew'}`
    try {
      await pool.query(
        `INSERT INTO extract_rule_group (id, project_id, rule_id, group_id, leader, extract_state, extracting_state, del_flag, insert_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, NOW())
         ON DUPLICATE KEY UPDATE extract_state = VALUES(extract_state), extracting_state = VALUES(extracting_state), last_update_time = NOW()`,
        [`${Date.now()}${Math.floor(100 + Math.random() * 900)}`, projectId, ruleId, groupKey, isLeaderGroup ? 1 : 0, extractState, extractingState]
      )
    } catch (e: any) {
      console.warn('[NoticeQueue] 更新 extract_rule_group 状态失败:', e.message)
    }
  }

  /**
   * 启动某项目特定分组的排队外呼 (单路安全顺呼，支持初次抽取与补抽轮次)
   */
  public async startQueue(projectId: string | number, ruleId: string | number, groupId: string = '1') {
    const pId = String(projectId)
    const rId = String(ruleId)

    let whereRule = ''
    const params: any[] = []
    if (rId && rId !== 'undefined' && rId !== 'null' && rId !== '') {
      whereRule = `(CAST(r.rule_id AS CHAR) = ? OR CAST(r.sext_rule_id AS CHAR) = ?)`
      params.push(rId, rId)
    } else {
      whereRule = `CAST(r.project_id AS CHAR) = ?`
      params.push(pId)
    }

    let querySql = `
      SELECT CAST(r.id AS CHAR) as id, CAST(r.project_id AS CHAR) as project_id, CAST(r.rule_id AS CHAR) as rule_id,
             CAST(r.ei_id AS CHAR) as ei_id, r.ei_name, COALESCE(b.phone, r.ei_phone) as ei_phone,
             IF(IFNULL(r.leader, 0) = 1 OR r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', '1', '2') as groupId,
             r.notice_state, r.participate_state,
             COALESCE(c.retry_num, 0) as retry_num
      FROM extract_rule_result r
      LEFT JOIN expert_info_base b ON r.ei_id = b.id
      LEFT JOIN (
        SELECT extrace_rule_result_id, MAX(retry_num) as retry_num
        FROM notice_expert_callback GROUP BY extrace_rule_result_id
      ) c ON r.id = c.extrace_rule_result_id
      WHERE ${whereRule}
        AND r.participate_state IS NULL
        AND COALESCE(r.avoidance_flag, 0) = 0
    `
    if (groupId === '1' || groupId.toLowerCase().includes('leader')) {
      querySql += ` AND (IFNULL(r.leader, 0) = 1 OR r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%')`
    } else if (groupId === '2' || groupId.toLowerCase().includes('member') || groupId.toLowerCase().includes('crew')) {
      querySql += ` AND (IFNULL(r.leader, 0) != 1 AND r.condition_key NOT LIKE '%leader%' AND r.condition_key NOT LIKE '%Leader%')`
    }
    querySql += ` ORDER BY r.id ASC`

    const [rows] = await pool.query<RowDataPacket[]>(querySql, params)
    if (!rows || rows.length === 0) {
      return { success: false, message: '未找到待外呼的候选专家记录（或已全员确认参会）' }
    }

    let addedCount = 0
    for (const r of rows) {
      if (!r.ei_phone) continue
      await pool.query('UPDATE extract_rule_result SET ei_phone = ? WHERE CAST(id AS CHAR) = ?', [r.ei_phone, String(r.id)]).catch(() => {})

      if (!this.queue.some(q => String(q.id) === String(r.id))) {
        this.queue.push({
          id: r.id,
          projectId: pId,
          ruleId: rId || String(r.rule_id),
          groupId: String(groupId),
          eiId: r.ei_id,
          eiName: r.ei_name,
          phone: r.ei_phone,
          retryNum: Number(r.retry_num || 0)
        })
        addedCount++
      }
    }

    if (addedCount === 0 && this.queue.length === 0) {
      return { success: false, message: '候选专家缺少有效手机号，无法外呼' }
    }

    if (!this.currentRunningProject) {
      this.currentRunningProject = { projectId: pId, ruleId: rId, groupId: String(groupId) }
    }

    if (!this.isProcessing) {
      this.processNext()
    }

    return {
      success: true,
      message: `已将 ${addedCount} 位专家加入外呼排队队列，系统正在依次自动拨号...`,
      queueLength: this.queue.length
    }
  }

  private async processNext() {
    if (this.queue.length === 0) {
      this.isProcessing = false
      this.currentDialing = null
      if (this.currentRunningProject) {
        const { projectId, ruleId, groupId } = this.currentRunningProject
        await this.checkGroupCompletion(projectId, ruleId, groupId)
        this.currentRunningProject = null
      }
      return
    }

    this.isProcessing = true
    const item = this.queue.shift()!
    this.currentDialing = item
    const prevRun = this.currentRunningProject
    if (prevRun && (prevRun.ruleId !== item.ruleId || prevRun.groupId !== item.groupId)) {
      await this.checkGroupCompletion(prevRun.projectId, prevRun.ruleId, prevRun.groupId)
    }
    this.currentRunningProject = { projectId: item.projectId, ruleId: item.ruleId, groupId: item.groupId }

    const isLeaderGroup = item.groupId === '1' || item.groupId.toLowerCase().includes('leader')

    try {
      // 跨项目并发防冲突检查 (对齐 Java AbsNoticeManager:171-175)：若专家已被其他项目锁定或正在被其他项目呼叫，则跳过本次外呼
      if (item.eiId) {
        const [lockRows] = await pool.query<RowDataPacket[]>(
          `SELECT IFNULL(if_lock, 0) as ifLock, IFNULL(if_stop, 0) as ifStop FROM expert_info_base WHERE CAST(id AS CHAR) = ? LIMIT 1`,
          [String(item.eiId)]
        )
        const [busyRows] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) as cnt FROM extract_rule_result
           WHERE CAST(ei_id AS CHAR) = ? AND CAST(project_id AS CHAR) != ? AND notice_state = 1 AND participate_state IS NULL`,
          [String(item.eiId), item.projectId]
        )
        const isLocked = Number(lockRows[0]?.ifLock || 0) === 1
        const isStopped = Number(lockRows[0]?.ifStop || 0) === 1
        const isBusyElsewhere = Number(busyRows[0]?.cnt || 0) > 0
        if (isLocked || isStopped || isBusyElsewhere) {
          const skipReason = isStopped ? '专家已停用，跳过外呼' : isLocked ? '专家已被其他项目锁定参会，跳过外呼' : '专家正在被其他项目呼叫中，跳过本次外呼'
          await pool.query(
            `INSERT INTO notice_expert_callback (id, extrace_rule_result_id, call_id, retry_num, remark, voice_failure_callback, insert_time)
             VALUES (?, ?, ?, ?, ?, ?, NOW())`,
            [`${Date.now()}${Math.floor(100 + Math.random() * 900)}`, item.id, `skip-${Date.now()}-${item.id}`, item.retryNum, skipReason, JSON.stringify({ code: -3, message: skipReason })]
          ).catch(() => {})
          await pool.query('UPDATE extract_rule_result SET notice_state = 0 WHERE CAST(id AS CHAR) = ?', [String(item.id)]).catch(() => {})
          console.warn(`[NoticeQueue] ⚠️ ${item.eiName}: ${skipReason}`)
          this.currentDialing = null
          setTimeout(() => this.processNext(), 200)
          return
        }
      }

      await pool.query('UPDATE extract_rule_result SET notice_state = 1 WHERE CAST(id AS CHAR) = ?', [String(item.id)])
      // 对齐 ExtractingStateEnum: 21 = EXTRACTING_NOTICE (不再写入 211 导致 TINYINT 溢出)
      await pool.query('UPDATE extract_rule SET extracting_state = 21 WHERE CAST(id AS CHAR) = ?', [item.ruleId]).catch(() => {})
      await this.upsertGroupState(item.projectId, item.ruleId, isLeaderGroup, 1, 21)

      let pName = ''
      let bidTime = ''
      let room = ''
      const [pRows] = await pool.query<RowDataPacket[]>(
        `SELECT project_name, DATE_FORMAT(bid_evaluation_time, '%Y年%m月%d日%H点%i分') as bidTime, evaluation_room as room
         FROM project WHERE CAST(id AS CHAR) = ? LIMIT 1`,
        [item.projectId]
      )
      if (pRows[0]) {
        pName = pRows[0].project_name || ''
        bidTime = pRows[0].bidTime || ''
        room = pRows[0].room || ''
      }

      let dialSuccess = false
      let callId = `call-${Date.now()}-${item.id}`
      let dialMsg = ''
      let audioFileName = 'expert_notice.wav'
      let audioUrl = `/etbApi/expert-system/expert-notice/audio/play/${audioFileName}`

      // 无论走哪种通道，均先合成专属离线播报语音，留存可供试听下载的音频文件
      try {
        const customName = `notice_${item.id}.wav`
        const roleLabel = isLeaderGroup ? '评审组长' : '评审专家'
        const speechText = `尊敬的${item.eiName}专家您好，内蒙古自治区地质调查研究院邀请您担任${pName || '矿产资源'}项目的${roleLabel}${bidTime ? `，评审时间${bidTime}` : ''}${room ? `，地点${room}` : ''}。同意参加请按${vmsConfig.agreeKey}，放弃请按${vmsConfig.rejectKey}或0。`
        const ttsRes = await ttsService.generateVoice(speechText, customName)
        if (ttsRes.success) {
          audioFileName = customName
          audioUrl = `/etbApi/expert-system/expert-notice/audio/play/${audioFileName}`
          if (vmsConfig.channel === 'voicebox' && voiceBoxService.getStatus().handshaked) {
            // 对齐原工程两阶段下载校验：等待 CheckAudioDownload 确认完成后再拨号；若盒子下载仍失败则降级到预缓存的兜底语音
            const downloadOk = await voiceBoxService.downloadNoticeAudioAndWait(audioFileName, undefined, ttsRes.md5, 8000)
            if (!downloadOk) {
              console.warn(`[NoticeQueue] ⚠️ 盒子下载专属音频 ${audioFileName} 失败，自动降级为兜底音频 expert_notice.wav`)
              audioFileName = 'expert_notice.wav'
              audioUrl = `/etbApi/expert-system/expert-notice/audio/play/${audioFileName}`
            }
          }
        }
      } catch (ttsErr: any) {
        console.warn('[NoticeQueue] TTS 生成异常，使用兜底固定音频:', ttsErr.message)
      }

      if (vmsConfig.channel === 'voicebox') {
        const dialRes = await voiceBoxService.dial(item.phone, { extractRuleResultId: item.id, callId, audioFileName, audioUrl })
        dialSuccess = dialRes.success
        callId = dialRes.callId || callId
        dialMsg = dialRes.message
      } else {
        const vmsRes = await sendTtsVoice(item.phone, [pName || '矿产资源评审项目', item.eiName])
        dialSuccess = vmsRes.success
        callId = vmsRes.callId || callId
        dialMsg = vmsRes.message
      }

      const callbackId = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`
      if (!dialSuccess) {
        // 关键修复：设备离线/网关失败时不等待 50 秒，也不误标专家“三次未响应拒接”
        await pool.query(
          `INSERT INTO notice_expert_callback
            (id, extrace_rule_result_id, call_id, retry_num, remark, voice_failure_callback, notice_audio_file, notice_audio_url, insert_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [callbackId, item.id, callId, item.retryNum, `外呼通道未就绪: ${dialMsg}`, JSON.stringify({ code: -1, message: dialMsg }), audioFileName, audioUrl]
        ).catch(() => {})
        await pool.query('UPDATE extract_rule_result SET notice_state = 0 WHERE CAST(id AS CHAR) = ?', [String(item.id)]).catch(() => {})
        console.warn(`[NoticeQueue] ⚠️ 外呼通道未就绪，跳过误判拒接: ${item.eiName} (${dialMsg})`)
      } else {
        await pool.query(
          `INSERT INTO notice_expert_callback
            (id, extrace_rule_result_id, call_id, retry_num, remark, notice_audio_file, notice_audio_url, insert_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
          [callbackId, item.id, callId, item.retryNum + 1, `第${item.retryNum + 1}次发起语音外呼（${dialMsg || '等待接听与按键确认'}）`, audioFileName, audioUrl]
        ).catch(() => {})

        if (vmsConfig.channel === 'voicebox') {
          const callResult = await voiceBoxService.waitForCallResolution(50000)
          if (callResult.status === 'agreed') {
            console.log(`[NoticeQueue] 专家 ${item.eiName} 已完成按键响应: agreed`)
          } else if (callResult.status === 'rejected') {
            console.log(`[NoticeQueue] 专家 ${item.eiName} 已完成按键响应: rejected`)
            await this.enqueueSubstituteAfterFailure(item, '按键拒绝参会')
          } else {
            const nextRetry = item.retryNum + 1
            if (nextRetry < vmsConfig.retryNum) {
              await pool.query(
                `UPDATE notice_expert_callback SET retry_num = ?, remark = ?, last_update_time = NOW() WHERE call_id = ?`,
                [nextRetry, `第${nextRetry}次呼叫无应答/未按键，等待轮询重试`, callId]
              ).catch(() => {})
              item.retryNum = nextRetry
              this.queue.push(item)
            } else {
              await pool.query(
                `UPDATE extract_rule_result SET participate_state = 0, notice_state = 2, confirm_date = NOW() WHERE CAST(id AS CHAR) = ?`,
                [String(item.id)]
              )
              await pool.query(
                `UPDATE notice_expert_callback SET retry_num = ?, remark = '三次未响应，视为不参与', last_update_time = NOW() WHERE call_id = ?`,
                [nextRetry, callId]
              ).catch(() => {})
              await this.enqueueSubstituteAfterFailure(item, '三次未响应视为不参与')
            }
          }
        }
      }
    } catch (err: any) {
      console.error('[NoticeQueue] 呼叫调度执行异常:', err.message)
    } finally {
      this.currentDialing = null
    }

    const delayMs = this.queue.length > 0 ? 5000 : 200
    setTimeout(() => {
      this.processNext()
    }, delayMs)
  }

  /**
   * 专家拒接或 3 次未响应落库不参与后，从持久化备选候选池自动顺位递补下一位专家并入队外呼
   */
  private async enqueueSubstituteAfterFailure(item: QueueItem, reasonLabel: string) {
    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, group_id, condition_key, leader,
                CAST(sext_rule_id AS CHAR) as sext_rule_id, ext_batch_num
         FROM extract_rule_result
         WHERE CAST(id AS CHAR) = ?
         LIMIT 1`,
        [String(item.id)]
      )
      const failedRow = rows[0]
      if (!failedRow) return

      const sub = await popNextSubstituteFromPool(item.projectId, item.ruleId, {
        id: failedRow.id,
        group_id: failedRow.group_id,
        condition_key: failedRow.condition_key,
        leader: failedRow.leader,
        sext_rule_id: failedRow.sext_rule_id,
        ext_batch_num: failedRow.ext_batch_num
      })
      if (!sub) {
        console.warn(
          `[NoticeQueue] ⚠️ 备选池已耗尽，无法继续自动递补 (projectId=${item.projectId}, ruleId=${item.ruleId}, slot=${failedRow.condition_key || item.groupId}, trigger=${reasonLabel})`
        )
        return
      }

      if (!sub.phone) {
        console.warn(
          `[NoticeQueue] ⚠️ 替补专家 ${sub.eiName}(${sub.eiId}) 缺少有效手机号，无法自动外呼`
        )
        return
      }

      if (!this.queue.some((q) => String(q.id) === String(sub.id))) {
        this.queue.push({
          id: sub.id,
          projectId: sub.projectId,
          ruleId: sub.ruleId,
          groupId: sub.groupId,
          eiId: sub.eiId,
          eiName: sub.eiName,
          phone: sub.phone,
          retryNum: 0
        })
        console.log(
          `[NoticeQueue] 🔁 专家 ${item.eiName} ${reasonLabel}，已从备选池自动顺位递补 ${sub.eiName}(${sub.phone}) 加入外呼队列`
        )
      }
    } catch (err: any) {
      console.error('[NoticeQueue] 自动顺位递补触发异常:', err.message)
    }
  }

  /**
   * 核查该组是否满足目标人数，写入 extract_rule_group 与 extract_rule 标准状态码 (10..24)
   */
  public async checkGroupCompletion(projectId: string | number, ruleId: string | number, groupId: string) {
    try {
      const pId = String(projectId)
      const rId = String(ruleId)
      const isLeaderGroup = groupId === '1' || groupId.toLowerCase().includes('leader')

      const [curRuleRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, project_id, event_type FROM extract_rule WHERE CAST(id AS CHAR) = ? LIMIT 1`,
        [rId]
      )
      const isSupplement = Number(curRuleRows[0]?.event_type) === 2

      // 1. 解析真实目标人数（优先 extract_rule_condition，其次兼容 Java ruleGroups 与 Node 快照格式）
      let leaderNum = 0
      let memberNum = 0
      const [condRows] = await pool.query<RowDataPacket[]>(
        `SELECT
          COALESCE(SUM(CASE WHEN group_id = '1' OR condition_key LIKE '%leader%' OR condition_key LIKE '%Leader%' THEN extract_num ELSE 0 END), 0) as leaderTarget,
          COALESCE(SUM(CASE WHEN group_id != '1' AND condition_key NOT LIKE '%leader%' AND condition_key NOT LIKE '%Leader%' THEN extract_num ELSE 0 END), 0) as memberTarget
         FROM extract_rule_condition WHERE CAST(rule_id AS CHAR) = ?`,
        [rId]
      )
      if (condRows[0] && (Number(condRows[0].leaderTarget) > 0 || Number(condRows[0].memberTarget) > 0)) {
        leaderNum = Number(condRows[0].leaderTarget || 0)
        memberNum = Number(condRows[0].memberTarget || 0)
      } else {
        const [snaps] = await pool.query<RowDataPacket[]>(
          `SELECT rule_snapshot FROM extract_rule_apply_snapshot
           WHERE CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?
           ORDER BY id DESC LIMIT 1`,
          [pId, rId]
        )
        let snapData = snaps[0]?.rule_snapshot
        if (!snapData) {
          const [legacySnaps] = await pool.query<RowDataPacket[]>(
            `SELECT rule_snapshot FROM extract_rule_snapshot
             WHERE CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?
             ORDER BY id DESC LIMIT 1`,
            [pId, rId]
          )
          snapData = legacySnaps[0]?.rule_snapshot
        }
        if (snapData) {
          try {
            const parsed = typeof snapData === 'string' ? JSON.parse(snapData) : snapData
            if (Array.isArray(parsed.ruleGroups)) {
              for (const g of parsed.ruleGroups) {
                const isL = String(g.groupId || '').toLowerCase().includes('leader') || Number(g.leader) === 1
                const sum = (g.conditionInfos || []).reduce((s: number, c: any) => s + Number(c.extractNum || 0), 0)
                if (isL) leaderNum += sum
                else memberNum += sum
              }
            } else {
              if (parsed.leaderNum !== undefined) leaderNum = Number(parsed.leaderNum)
              if (Array.isArray(parsed.memberMajors) && parsed.memberMajors.length > 0) {
                memberNum = parsed.memberMajors.reduce((s: number, m: any) => s + Number(m.num || 0), 0)
              } else if (parsed.memberNum !== undefined) {
                memberNum = Number(parsed.memberNum)
              } else if (parsed.totalExpertNum) {
                memberNum = Math.max(0, Number(parsed.totalExpertNum) - leaderNum)
              }
            }
          } catch {}
        }
      }

      if (leaderNum === 0 && memberNum === 0) {
        leaderNum = 1
        memberNum = 1
      }

      const [leaderRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) as cnt FROM extract_rule_result
         WHERE CAST(project_id AS CHAR) = ?
           AND (IFNULL(leader, 0) = 1 OR condition_key LIKE '%leader%' OR condition_key LIKE '%Leader%')
           AND participate_state = 1
           AND COALESCE(avoidance_flag, 0) = 0`,
        [pId]
      )
      const confirmedLeader = Number(leaderRows[0]?.cnt || 0)

      const [memberRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) as cnt FROM extract_rule_result
         WHERE CAST(project_id AS CHAR) = ?
           AND (IFNULL(leader, 0) != 1 AND condition_key NOT LIKE '%leader%' AND condition_key NOT LIKE '%Leader%')
           AND participate_state = 1
           AND COALESCE(avoidance_flag, 0) = 0`,
        [pId]
      )
      const confirmedMember = Number(memberRows[0]?.cnt || 0)

      const isLeaderSatisfied = confirmedLeader >= leaderNum
      const isMemberSatisfied = confirmedMember >= memberNum

      if (isSupplement) {
        const [curSuppRows] = await pool.query<RowDataPacket[]>(
          `SELECT participate_state FROM extract_rule_result
           WHERE (CAST(rule_id AS CHAR) = ? OR CAST(sext_rule_id AS CHAR) = ?)
             AND COALESCE(avoidance_flag, 0) = 0`,
          [rId, rId]
        )
        const hasPending = curSuppRows.some(r => r.participate_state === null || r.participate_state === undefined)
        const hasAgreed = curSuppRows.some(r => Number(r.participate_state) === 1)
        if (!hasPending) {
          const nextExtracting = hasAgreed ? 23 : 24
          await this.upsertGroupState(pId, rId, isLeaderGroup, hasAgreed ? 2 : 1, nextExtracting)
          await pool.query(
            `UPDATE extract_rule SET extract_state = ?, extracting_state = ?, complete_extract_time = IF(? = 2, NOW(), complete_extract_time) WHERE CAST(id AS CHAR) = ?`,
            [hasAgreed ? 2 : 1, nextExtracting, hasAgreed ? 2 : 1, rId]
          ).catch(() => {})
        }
      } else {
        const groupSatisfied = isLeaderGroup ? isLeaderSatisfied : isMemberSatisfied
        const nextExtracting = groupSatisfied ? 23 : 24
        await this.upsertGroupState(pId, rId, isLeaderGroup, groupSatisfied ? 2 : 1, nextExtracting)
        await pool.query(`UPDATE extract_rule SET extracting_state = ? WHERE CAST(id AS CHAR) = ?`, [nextExtracting, rId]).catch(() => {})
      }

      if (isLeaderSatisfied && isMemberSatisfied) {
        await pool.query(
          `UPDATE extract_rule SET extract_state = 2, extracting_state = 23, complete_extract_time = NOW()
           WHERE CAST(project_id AS CHAR) = ? AND event_type IN (1, 2)`,
          [pId]
        )
        await pool.query(`UPDATE project SET extract_state = 2 WHERE CAST(id AS CHAR) = ?`, [pId])
      }
    } catch (e: any) {
      console.error('[NoticeQueue] 组完成度核查异常:', e.message)
    }
  }
}

export const noticeQueueService = new NoticeQueueService()

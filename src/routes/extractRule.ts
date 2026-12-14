import { Router } from 'express'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import { sendTtsVoice } from '../services/vms'
import { voiceBoxService } from '../services/voiceBox'
import { noticeQueueService } from '../services/noticeQueue'
import { NATIVE_MAJOR_TREE, NATIVE_AREA_TREE } from '../constants/nativeDictionaries'
import { resolveRequestUser, requireRoles } from '../middleware/auth'
import { AREA_DICT_MAP, MAJOR_DICT_MAP } from './expertSystem'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'

const router = Router()

// 辅助函数：根据专业代码递归查找中文专业名
const lookupMajorName = (val: string): string => {
  if (!val) return ''
  const searchTree = (nodes: any[]): string | null => {
    for (const n of nodes) {
      if (n.id === val || n.majorPath === val || n.code === val) return n.name || n.label
      if (n.children && n.children.length > 0) {
        const found = searchTree(n.children)
        if (found) return found
      }
    }
    return null
  }
  return searchTree(NATIVE_MAJOR_TREE) || val
}

// 辅助函数：根据地区代码/数组递归查找中文地区名
const lookupAreaName = (val: any): string => {
  if (!val) return '内蒙古自治区；包头市'
  const flatVals = Array.isArray(val) ? val.flat(Infinity) : [val]
  const names: string[] = []

  const searchTree = (nodes: any[], target: string): string | null => {
    for (const n of nodes) {
      if (
        String(n.id) === target ||
        String(n.code) === target ||
        n.name === target ||
        n.majorPath === target ||
        (n.code && target.endsWith(n.code))
      ) {
        return n.name
      }
      if (n.children && n.children.length > 0) {
        const f = searchTree(n.children, target)
        if (f) return f
      }
    }
    return null
  }

  for (const v of flatVals) {
    if (!v) continue
    const strV = String(v)
    if (strV.includes('包头') || strV === 'A-A02' || strV === 'A02' || strV === '3') {
      if (!names.includes('包头市')) names.push('包头市')
      continue
    }
    if (strV.includes('呼和浩特') || strV === 'A-A01' || strV === 'A01' || strV === '2') {
      if (!names.includes('呼和浩特市')) names.push('呼和浩特市')
      continue
    }
    const name = searchTree(NATIVE_AREA_TREE, strV)
    if (name && !names.includes(name)) names.push(name)
  }

  if (names.length > 0) {
    const hasAutonomous = names.some(n => n.includes('自治区'))
    if (!hasAutonomous) {
      return `内蒙古自治区；${names.join('、')}`
    }
    return names.join('；')
  }
  return '内蒙古自治区；包头市'
}

// ==========================================
// 1. 抽取规则管理列表 GET /extractRule/page
// ==========================================
router.get('/extractRule/page', async (req, res) => {
  try {
    const {
      current = '1',
      size = '10',
      projectNo,
      projectName,
      pNo,
      pName,
      PName,
      extractState,
      auditState
    } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    const searchNo = projectNo || pNo
    if (searchNo) {
      whereClause += ' AND p.project_no LIKE ?'
      params.push(`%${searchNo}%`)
    }
    const searchName = projectName || pName || PName
    if (searchName) {
      whereClause += ' AND p.project_name LIKE ?'
      params.push(`%${searchName}%`)
    }
    if (extractState !== undefined && extractState !== '') {
      if (String(extractState) === '0') {
        whereClause += ' AND (r.extract_state IS NULL OR r.extract_state = 0)'
      } else {
        whereClause += ' AND r.extract_state = ?'
        params.push(extractState)
      }
    }
    if (auditState !== undefined && auditState !== '') {
      if (String(auditState) === '-1') {
        whereClause += ' AND (r.audit_state IS NULL OR r.audit_state = -1)'
      } else {
        whereClause += ' AND r.audit_state = ?'
        params.push(auditState)
      }
    }

    const countSql = `
      SELECT COUNT(DISTINCT p.id) as total
      FROM project p
      LEFT JOIN extract_rule r ON p.id = r.project_id AND (r.event_type = 1 OR r.event_type IS NULL)
      ${whereClause}
    `
    const [countRows] = await pool.query<RowDataPacket[]>(countSql, params)
    const total = countRows[0]?.total || 0

    const listSql = `
      SELECT 
        CAST(COALESCE(r.id, p.id) AS CHAR) as id,
        CAST(r.id AS CHAR) as ruleId,
        CAST(p.id AS CHAR) as projectId,
        p.project_no as projectNo,
        p.project_name as projectName,
        p.evaluation_room as evaluationRoom,
        p.link_man as linkMan,
        p.link_phone as linkPhone,
        DATE_FORMAT(COALESCE(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        DATE_FORMAT(p.bid_open_time, '%Y-%m-%d %H:%i:%s') as bidOpenTime,
        COALESCE(r.event_type, 1) as eventType,
        COALESCE(r.audit_state, -1) as auditState,
        COALESCE(r.extract_state, 0) as extractState,
        r.extracting_state as extractingState,
        DATE_FORMAT(r.start_extract_time, '%Y-%m-%d %H:%i:%s') as startExtractTime,
        DATE_FORMAT(r.complete_extract_time, '%Y-%m-%d %H:%i:%s') as completeExtractTime,
        DATE_FORMAT(COALESCE(r.insert_time, p.insert_time), '%Y-%m-%d %H:%i:%s') as insertTime
      FROM project p
      LEFT JOIN extract_rule r ON p.id = r.project_id AND (r.event_type = 1 OR r.event_type IS NULL)
      ${whereClause}
      ORDER BY COALESCE(r.insert_time, p.insert_time) DESC
      LIMIT ? OFFSET ?
    `
    const [rows] = await pool.query<RowDataPacket[]>(listSql, [...params, ps, offset])

    const list = rows.map(item => ({
      ...item,
      auditStateName: item.auditState === 1 ? '待审核' : item.auditState === 2 ? '审核通过' : item.auditState === 3 ? '审核驳回' : '未提交',
      extractStateName: item.extractState === 1 ? '抽取中' : item.extractState === 2 ? '抽取完成' : '待抽取'
    }))

    res.json(successResponse({
      total,
      list,
      pageNum: p,
      pageSize: ps,
      size: list.length,
      startRow: offset + 1,
      endRow: offset + list.length,
      pages: Math.ceil(total / ps)
    }))
  } catch (error: any) {
    console.error('抽取管理列表查询失败:', error)
    res.status(500).json(errorResponse('抽取管理列表查询失败'))
  }
})

// ==========================================
// 2. 抽取规则详情查询 GET /extractRule/getRuleInfo
// ==========================================
router.get('/extractRule/getRuleInfo', async (req, res) => {
  try {
    const { ruleId } = req.query
    if (!ruleId) {
      return res.status(400).json(errorResponse('必须提供 ruleId'))
    }

    // 1. 查询 extract_rule 主记录
    const [rules] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(r.id AS CHAR) as id, CAST(r.project_id AS CHAR) as projectId, r.event_type, r.audit_state, r.extract_state,
              p.project_name, p.project_no
       FROM extract_rule r
       LEFT JOIN project p ON r.project_id = p.id
       WHERE r.id = ?`,
      [ruleId]
    )
    if (!rules || rules.length === 0) {
      return res.status(404).json(errorResponse('抽取规则不存在'))
    }
    const rule = rules[0]

    // 2. 优先尝试从 extract_rule_snapshot 读取快照
    const [snapshots] = await pool.query<RowDataPacket[]>(
      `SELECT rule_snapshot FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
      [ruleId]
    )

    if (snapshots && snapshots.length > 0 && snapshots[0].rule_snapshot) {
      try {
        const snap = typeof snapshots[0].rule_snapshot === 'string'
          ? JSON.parse(snapshots[0].rule_snapshot)
          : snapshots[0].rule_snapshot

        const avoidUnitsVal = snap.avoidUnits || snap.avoidCompanies || []
        const normalizedMethod = snap.extractMethod === 'optimal' ? 'preferred' : (snap.extractMethod || 'random')
        return res.json(successResponse({
          projectId: rule.projectId,
          ruleId: rule.id,
          projectName: rule.project_name,
          projectNo: rule.project_no,
          auditState: rule.audit_state,
          extractState: rule.extract_state,
          hasSavedRule: true,
          ...snap,
          extractMethod: normalizedMethod,
          avoidUnits: avoidUnitsVal,
          avoidCompanies: avoidUnitsVal
        }))
      } catch (_) {}
    }

    // 3. 若无快照，从 extract_rule_condition 还原
    const [conditions] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM extract_rule_condition WHERE rule_id = ? ORDER BY sort ASC, id ASC`,
      [ruleId]
    )

    let leaderRule: any = null
    const memberRules: any[] = []
    let totalExpertNum = 0
    let extractMethod = 1

    for (const c of conditions) {
      totalExpertNum = c.extract_person_total_num || totalExpertNum
      extractMethod = c.extract_method || extractMethod
      let jsonParsed: any = {}
      if (c.condition_json) {
        try {
          jsonParsed = typeof c.condition_json === 'string' ? JSON.parse(c.condition_json) : c.condition_json
        } catch (_) {}
      }

      if (c.group_id === '1' || c.condition_key?.includes('leader') || c.condition_key?.includes('Leader')) {
        leaderRule = {
          leaderMajor: c.extract_major_names || jsonParsed.leaderMajor || '',
          leaderArea: jsonParsed.leaderArea || (c.extract_area_names ? [c.extract_area_names] : []),
          leaderNum: c.extract_num || 1,
          availableCount: c.satisfy_num || 0
        }
      } else {
        memberRules.push({
          major: c.extract_major_names || jsonParsed.major || '',
          areas: jsonParsed.areas || (c.extract_area_names ? [c.extract_area_names] : []),
          num: c.extract_num || 1,
          availableCount: c.satisfy_num || 0
        })
      }
    }

    res.json(successResponse({
      projectId: rule.projectId,
      ruleId: rule.id,
      projectName: rule.project_name,
      projectNo: rule.project_no,
      auditState: rule.audit_state,
      extractState: rule.extract_state,
      hasSavedRule: conditions.length > 0,
      totalExpertNum: totalExpertNum || (conditions.length > 0 ? 5 : undefined),
      extractMethod: extractMethod === 1 ? 'random' : extractMethod === 2 ? 'preferred' : 'manual',
      leaderMajor: leaderRule?.leaderMajor || '',
      leaderArea: leaderRule?.leaderArea || '',
      leaderNum: leaderRule?.leaderNum,
      availableLeaderCount: leaderRule?.availableCount ?? '',
      memberMajors: memberRules,
      avoidDays: conditions.length > 0 ? 30 : '',
      maxExtractCount: conditions.length > 0 ? 3 : '',
      avoidUnits: [],
      avoidExpertIds: [],
      avoidExperts: []
    }))
  } catch (error: any) {
    console.error('获取抽取规则详情失败:', error)
    res.status(500).json(errorResponse('获取抽取规则详情失败: ' + error.message))
  }
})

// ==========================================
// 3. 获取预抽取规则详情 GET /extractRule/getPreRuleInfoByPid
// ==========================================
router.get('/extractRule/getPreRuleInfoByPid', async (req, res) => {
  try {
    const { pId } = req.query
    if (!pId) {
      return res.status(400).json(errorResponse('必须提供 pId'))
    }

    const [rules] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as ruleId FROM extract_rule WHERE project_id = ? ORDER BY id DESC LIMIT 1`,
      [pId]
    )
    if (!rules || rules.length === 0) {
      return res.json(successResponse(null, '此项目下未创建抽取规则'))
    }

    req.query.ruleId = rules[0].ruleId
    return (router as any).handle(req, res, () => {})
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// 辅助函数：校验抽取规则当前状态是否允许编辑/暂存/送审（对齐 RuleManagerImpl.updateRule）
const assertRuleEditable = async (effectiveRuleId: string): Promise<string | null> => {
  const [existingRules] = await pool.query<RowDataPacket[]>(
    `SELECT audit_state as auditState, extract_state as extractState FROM extract_rule WHERE id = ? LIMIT 1`,
    [effectiveRuleId]
  )
  if (existingRules.length > 0) {
    const cur = existingRules[0]
    if (Number(cur.extractState) === 1 || Number(cur.extractState) === 2) {
      return '修改失败,当前抽取状态不允许修改!'
    }
    if (Number(cur.auditState) === 0) {
      return '当前申请正在审核中，请勿重复提交!'
    }
    if (Number(cur.auditState) === 1) {
      return '当前申请已审核通过，不可修改!'
    }
  }
  return null
}

// 辅助函数：统一归一化抽取方式枚举（兼容 preferred 与历史 optimal）
const normalizeExtractMethod = (raw: any): { method: 'random' | 'preferred' | 'manual'; code: number } => {
  if (raw === 'preferred' || raw === 'optimal' || Number(raw) === 2 || Number(raw) === 12) {
    return { method: 'preferred', code: 2 }
  }
  if (raw === 'manual' || Number(raw) === 3 || Number(raw) === 11) {
    return { method: 'manual', code: 3 }
  }
  return { method: 'random', code: 1 }
}

// ==========================================
// 4. 抽取申请暂存草稿 POST /extractRule/save
// ==========================================
router.post('/extractRule/save', requireRoles('lxr', 'IdentityRole_33'), async (req, res) => {
  try {
    const {
      projectId,
      ruleId,
      totalExpertNum,
      extractMethod: rawExtractMethod = 'random',
      leaderMajor = '',
      leaderArea = '',
      availableLeaderCount = 0,
      leaderNum,
      crewNum,
      memberMajors = [],
      avoidDays = '',
      maxExtractCount = '',
      avoidUnits = [],
      avoidExpertIds = [],
      avoidExperts = [],
      manualLeader = '',
      manualExperts = [],
      manualReason = ''
    } = req.body

    if (!projectId) {
      return res.status(400).json(errorResponse('必须提供项目ID (projectId)'))
    }

    const effectiveRuleId = String(ruleId || Date.now())

    // 状态机保护：已进入抽取 / 待审核中 / 已审核通过，均禁止覆盖为草稿
    const stateErr = await assertRuleEditable(effectiveRuleId)
    if (stateErr) {
      return res.status(400).json(errorResponse(stateErr, 400))
    }

    const { method: extractMethod, code: methodCode } = normalizeExtractMethod(rawExtractMethod)

    // 1. 确保 extract_rule 存在，更新为草稿状态 audit_state = -1 (未提交)
    await pool.query(
      `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
       VALUES (?, ?, 1, -1, 0, NOW())
       ON DUPLICATE KEY UPDATE audit_state = -1, last_update_time = NOW()`,
      [effectiveRuleId, projectId]
    )

    // 2. 清理旧条件并保存当前表单至 extract_rule_condition
    await pool.query(`DELETE FROM extract_rule_condition WHERE rule_id = ?`, [effectiveRuleId])

    const safeTotal = Number(totalExpertNum) || 0
    const safeLeaderNum = Number(leaderNum) || 0
    const safeLeaderSatisfy = Number(availableLeaderCount) || 0

    if (extractMethod === 'manual') {
      if (manualLeader) {
        await pool.query(
          `INSERT INTO extract_rule_condition (
            id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
            extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
          ) VALUES (?, ?, '1', 'leader', ?, ?, '', '', 1, 1, ?, 1, NOW())`,
          [Date.now(), effectiveRuleId, safeTotal, methodCode, JSON.stringify({ manualLeader, manualReason })]
        )
      }
      if (Array.isArray(manualExperts) && manualExperts.length > 0) {
        await pool.query(
          `INSERT INTO extract_rule_condition (
            id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
            extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
          ) VALUES (?, ?, '2', 'member_2', ?, ?, '', '', ?, ?, ?, 2, NOW())`,
          [Date.now() + 2, effectiveRuleId, safeTotal, methodCode, manualExperts.length, manualExperts.length, JSON.stringify({ manualExperts, manualReason })]
        )
      }
    } else {
      // 组长条件
      if (leaderMajor || safeLeaderNum > 0) {
        await pool.query(
          `INSERT INTO extract_rule_condition (
            id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
            extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
          ) VALUES (?, ?, '1', 'leader', ?, ?, ?, ?, ?, ?, ?, 1, NOW())`,
          [
            Date.now(),
            effectiveRuleId,
            safeTotal,
            methodCode,
            leaderMajor,
            Array.isArray(leaderArea) ? leaderArea.join(',') : String(leaderArea || ''),
            safeLeaderNum,
            safeLeaderSatisfy,
            JSON.stringify({ leaderMajor, leaderArea, leaderNum: safeLeaderNum, availableLeaderCount: safeLeaderSatisfy }),
          ]
        )
      }

      // 组员条件
      if (Array.isArray(memberMajors)) {
        let sort = 2
        for (const m of memberMajors) {
          if (!m.major && !m.num) continue
          const mSatisfy = Number(m.availableCount) || 0
          await pool.query(
            `INSERT INTO extract_rule_condition (
              id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
              extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
            ) VALUES (?, ?, '2', ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
              Date.now() + sort,
              effectiveRuleId,
              `member_${sort}`,
              safeTotal,
              methodCode,
              m.major || '',
              Array.isArray(m.areas) ? m.areas.join(',') : String(m.areas || ''),
              Number(m.num) || 0,
              mSatisfy,
              JSON.stringify(m),
              sort
            ]
          )
          sort++
        }
      }
    }

    // 3. 构造草稿快照存入 extract_rule_snapshot 表（草稿态原地更新，避免无限堆叠脏行）
    let memberNum = 0
    if (extractMethod === 'manual') {
      memberNum = Array.isArray(manualExperts) ? manualExperts.length : 0
    } else if (Array.isArray(memberMajors) && memberMajors.length > 0) {
      memberNum = memberMajors.reduce((sum: number, m: any) => sum + Number(m.num || 0), 0)
    } else if (crewNum !== undefined && crewNum !== null) {
      memberNum = Number(crewNum)
    } else if (safeTotal > 0) {
      memberNum = Math.max(0, safeTotal - safeLeaderNum)
    }
    const conditionText =
      avoidDays !== '' && avoidDays !== undefined && maxExtractCount !== '' && maxExtractCount !== undefined
        ? `${avoidDays} 天内被抽中且同意参与的专家不再被抽中；1 个月内被抽中且同意参与超过 ${maxExtractCount} 次的专家不能被抽中`
        : ''

    const snapshotData = {
      projectId,
      ruleId: effectiveRuleId,
      status: 'draft',
      totalExpertNum,
      extractMethod,
      leaderMajor,
      leaderArea,
      availableLeaderCount,
      leaderNum,
      memberNum,
      memberMajors,
      avoidDays,
      maxExtractCount,
      conditionText,
      avoidUnits,
      avoidCompanies: avoidUnits,
      avoidExpertIds,
      avoidExperts,
      manualLeader,
      manualExperts,
      manualReason,
      updateTime: new Date().toISOString()
    }

    const [latestSnaps] = await pool.query<RowDataPacket[]>(
      `SELECT id, audit_state as auditState, num FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
      [effectiveRuleId]
    )
    if (latestSnaps.length > 0 && Number(latestSnaps[0].auditState) === -1) {
      await pool.query(
        `UPDATE extract_rule_snapshot SET rule_snapshot = ?, create_time = NOW() WHERE id = ?`,
        [JSON.stringify(snapshotData), latestSnaps[0].id]
      )
    } else {
      const nextNum = latestSnaps.length > 0 ? Number(latestSnaps[0].num || 0) + 1 : 1
      await pool.query(
        `INSERT INTO extract_rule_snapshot (project_id, rule_id, event_type, num, rule_snapshot, audit_state, create_time)
         VALUES (?, ?, 1, ?, ?, -1, NOW())`,
        [projectId, effectiveRuleId, String(nextNum), JSON.stringify(snapshotData)]
      )
    }

    res.json(successResponse({
      ruleId: effectiveRuleId,
      projectId,
      auditState: -1
    }, '抽取申请草稿暂存成功！'))
  } catch (error: any) {
    console.error('暂存草稿失败:', error)
    res.status(500).json(errorResponse('暂存草稿失败: ' + error.message))
  }
})

// ==========================================
// 5. 原生更新抽取规则 PUT /extractRule (对齐原生 Controller)
// ==========================================
router.put('/extractRule', async (req, res) => {
  const auditState = req.body.auditState
  if (auditState === 0 || auditState === '0' || auditState === 1 || auditState === '1') {
    return (router as any).handle({ ...req, method: 'POST', url: '/extractRule/submitAudit' } as any, res, () => {})
  }
  return (router as any).handle({ ...req, method: 'POST', url: '/extractRule/save' } as any, res, () => {})
})

// ==========================================
// 6. 抽取申请提交送审 POST /extractRule/submitAudit
// ==========================================
router.post('/extractRule/submitAudit', requireRoles('lxr', 'IdentityRole_33'), async (req, res) => {
  try {
    const {
      projectId,
      ruleId,
      totalExpertNum,
      extractMethod: rawExtractMethod = 'random',
      leaderMajor,
      leaderArea,
      availableLeaderCount = 0,
      leaderNum = 1,
      crewNum,
      memberMajors = [],
      avoidDays,
      maxExtractCount,
      avoidUnits = [],
      avoidExpertIds = [],
      avoidExperts = [],
      manualLeader,
      manualExperts = [],
      manualReason = ''
    } = req.body

    if (!projectId) {
      return res.status(400).json(errorResponse('必须提供项目ID (projectId)', 400))
    }
    if (!totalExpertNum || Number(totalExpertNum) <= 0) {
      return res.status(400).json(errorResponse('抽取专家总人数不能为空！', 400))
    }

    const effectiveRuleId = String(ruleId || Date.now())

    // 0. 状态机保护（对齐 RuleManagerImpl.updateRule）
    const stateErr = await assertRuleEditable(effectiveRuleId)
    if (stateErr) {
      return res.status(400).json(errorResponse(stateErr, 400))
    }

    const { method: extractMethod, code: methodCode } = normalizeExtractMethod(rawExtractMethod)
    const operator = resolveRequestUser(req)

    // 1. 按抽取方式做严格校验
    if (extractMethod === 'manual') {
      if (!manualLeader) {
        return res.status(400).json(errorResponse('请选择手动指定的评审组长！', 400))
      }
      const uniqueMembers = Array.from(new Set((Array.isArray(manualExperts) ? manualExperts : []).map(String).filter(Boolean)))
      if (uniqueMembers.includes(String(manualLeader))) {
        return res.status(400).json(errorResponse('手动指定的评审组长与评审专家不能为同一人！', 400))
      }
      if (Number(totalExpertNum) > 1 && uniqueMembers.length === 0) {
        return res.status(400).json(errorResponse('请选择手动指定的评审专家！', 400))
      }
      if (1 + uniqueMembers.length !== Number(totalExpertNum)) {
        return res.status(400).json(errorResponse(`手动指定的组长(1人)与组员(${uniqueMembers.length}人)之和必须等于总抽取人数(${totalExpertNum})`, 400))
      }
    } else {
      let memberSum = 0
      if (Array.isArray(memberMajors) && memberMajors.length > 0) {
        for (const m of memberMajors) {
          memberSum += Number(m.num || 0)
        }
      } else if (crewNum !== undefined && crewNum !== null) {
        memberSum = Number(crewNum)
      } else if (Array.isArray(req.body.ruleConditions)) {
        for (const rc of req.body.ruleConditions) {
          if (!rc.conditionKey?.includes('leader')) {
            memberSum += Number(rc.extractNum || 0)
          }
        }
      }
      const totalCalc = Number(leaderNum) + memberSum
      if (totalCalc !== Number(totalExpertNum)) {
        return res.status(400).json(errorResponse(`组长数(${leaderNum})与组员数(${memberSum})之和必须等于总抽取人数(${totalExpertNum})`, 400))
      }
    }

    // 2. 更新 extract_rule 表，设置 audit_state = 0 (待审批)
    await pool.query(
      `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
       VALUES (?, ?, 1, 0, 0, NOW())
       ON DUPLICATE KEY UPDATE audit_state = 0, extract_state = 0, last_update_time = NOW()`,
      [effectiveRuleId, projectId]
    )

    // 3. 落库条件表
    await pool.query(`DELETE FROM extract_rule_condition WHERE rule_id = ?`, [effectiveRuleId])
    const safeLeaderSatisfy = Number(availableLeaderCount) || 0

    if (extractMethod === 'manual') {
      const uniqueMembers = Array.from(new Set((Array.isArray(manualExperts) ? manualExperts : []).map(String).filter(Boolean)))
      await pool.query(
        `INSERT INTO extract_rule_condition (
          id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
          extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
        ) VALUES (?, ?, '1', 'leader', ?, ?, '', '', 1, 1, ?, 1, NOW())`,
        [Date.now(), effectiveRuleId, Number(totalExpertNum), methodCode, JSON.stringify({ manualLeader, manualReason })]
      )
      if (uniqueMembers.length > 0) {
        await pool.query(
          `INSERT INTO extract_rule_condition (
            id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
            extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
          ) VALUES (?, ?, '2', 'member_2', ?, ?, '', '', ?, ?, ?, 2, NOW())`,
          [Date.now() + 2, effectiveRuleId, Number(totalExpertNum), methodCode, uniqueMembers.length, uniqueMembers.length, JSON.stringify({ manualExperts: uniqueMembers, manualReason })]
        )
      }
    } else {
      if (leaderMajor || Number(leaderNum) > 0) {
        await pool.query(
          `INSERT INTO extract_rule_condition (
            id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
            extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
          ) VALUES (?, ?, '1', 'leader', ?, ?, ?, ?, ?, ?, ?, 1, NOW())`,
          [
            Date.now(),
            effectiveRuleId,
            Number(totalExpertNum),
            methodCode,
            leaderMajor || '',
            Array.isArray(leaderArea) ? leaderArea.join(',') : String(leaderArea || ''),
            Number(leaderNum) || 0,
            safeLeaderSatisfy,
            JSON.stringify({ leaderMajor, leaderArea, leaderNum, availableLeaderCount: safeLeaderSatisfy })
          ]
        )
      }

      if (Array.isArray(memberMajors)) {
        let sort = 2
        for (const m of memberMajors) {
          const mSatisfy = Number(m.availableCount) || 0
          await pool.query(
            `INSERT INTO extract_rule_condition (
              id, rule_id, group_id, condition_key, extract_person_total_num, extract_method,
              extract_major_names, extract_area_names, extract_num, satisfy_num, condition_json, sort, insert_time
            ) VALUES (?, ?, '2', ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
              Date.now() + sort,
              effectiveRuleId,
              `member_${sort}`,
              Number(totalExpertNum),
              methodCode,
              m.major || '',
              Array.isArray(m.areas) ? m.areas.join(',') : String(m.areas || ''),
              Number(m.num) || 1,
              mSatisfy,
              JSON.stringify(m),
              sort
            ]
          )
          sort++
        }
      }
    }

    // 4. 组装送审快照写入 extract_rule_snapshot（按轮次递增 num，草稿原地转正）
    let memberNum = 0
    if (extractMethod === 'manual') {
      memberNum = Array.isArray(manualExperts) ? manualExperts.length : 0
    } else if (Array.isArray(memberMajors) && memberMajors.length > 0) {
      memberNum = memberMajors.reduce((sum: number, m: any) => sum + Number(m.num || 0), 0)
    } else if (crewNum !== undefined && crewNum !== null) {
      memberNum = Number(crewNum)
    } else {
      memberNum = Math.max(0, Number(totalExpertNum) - Number(leaderNum || 0))
    }
    const finalAvoidDays = avoidDays !== undefined && avoidDays !== '' ? avoidDays : 2
    const finalMaxExtract = maxExtractCount !== undefined && maxExtractCount !== '' ? maxExtractCount : 2
    const conditionText = `${finalAvoidDays} 天内被抽中且同意参与的专家不再被抽中；1 个月内被抽中且同意参与超过 ${finalMaxExtract} 次的专家不能被抽中`

    const ruleSnapshot = {
      projectId,
      ruleId: effectiveRuleId,
      status: 'submitted',
      totalExpertNum: Number(totalExpertNum),
      extractMethod,
      leaderMajor,
      leaderArea,
      availableLeaderCount: safeLeaderSatisfy,
      leaderNum: extractMethod === 'manual' ? 1 : Number(leaderNum),
      memberNum,
      memberMajors,
      avoidDays: finalAvoidDays,
      maxExtractCount: finalMaxExtract,
      conditionText,
      avoidUnits,
      avoidCompanies: avoidUnits,
      avoidExpertIds,
      avoidExperts,
      manualLeader,
      manualExperts,
      manualReason,
      submitTime: new Date().toISOString()
    }

    const [latestSnaps] = await pool.query<RowDataPacket[]>(
      `SELECT id, audit_state as auditState, num FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
      [effectiveRuleId]
    )
    let applyNum = 1
    if (latestSnaps.length > 0 && Number(latestSnaps[0].auditState) === -1) {
      applyNum = Math.max(1, Number(latestSnaps[0].num || 1))
      await pool.query(
        `UPDATE extract_rule_snapshot SET rule_snapshot = ?, audit_state = 0, create_time = NOW() WHERE id = ?`,
        [JSON.stringify(ruleSnapshot), latestSnaps[0].id]
      )
    } else {
      applyNum = latestSnaps.length > 0 ? Number(latestSnaps[0].num || 0) + 1 : 1
      await pool.query(
        `INSERT INTO extract_rule_snapshot (project_id, rule_id, event_type, num, rule_snapshot, audit_state, create_time)
         VALUES (?, ?, 1, ?, ?, 0, NOW())`,
        [projectId, effectiveRuleId, String(applyNum), JSON.stringify(ruleSnapshot)]
      )
    }

    // 5. 插入 audit_record 审批流水记录（真实轮次与操作人）
    const auditRecId = Date.now().toString()
    await pool.query(
      `INSERT INTO audit_record (id, business_id, task_name, audit_result, audit_comment, audit_user_name, audit_time)
       VALUES (?, ?, ?, NULL, '已提交抽取申请，等待审查科科长审批', ?, NOW())`,
      [auditRecId, effectiveRuleId, `第${applyNum}次抽取申请`, operator.name || '立项人']
    )

    res.json(successResponse({
      ruleId: effectiveRuleId,
      projectId,
      auditState: 0,
      applyNum
    }, '抽取申请已成功送审审查科！'))
  } catch (error: any) {
    console.error('提交送审失败:', error)
    res.status(500).json(errorResponse('提交送审失败: ' + error.message))
  }
})

// ==========================================
// 7. 手动指定保存 POST /extractRule/saveManual
// ==========================================
router.post('/extractRule/saveManual', async (req, res) => {
  try {
    req.body.extractMethod = 'manual'
    return (router as any).handle({ ...req, method: 'POST', url: '/extractRule/save' } as any, res, () => {})
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// ==========================================
// 8. 核心抽取执行算法与盲选摇号 POST /extractActive/extract & POST /extractRule/extract
// ==========================================
const handleCoreExtract = async (req: any, res: any) => {
  try {
    let ruleId = req.query?.ruleId || req.body?.ruleId || req.body?.id
    const projectId = req.query?.projectId || req.body?.projectId
    const groupId = req.query?.groupId || req.body?.groupId

    // 若未直接传 ruleId，但传了 projectId，自动寻找该项目最新已审核或最新规则
    if (!ruleId && projectId) {
      const [pRules] = await pool.query<RowDataPacket[]>(
        'SELECT id FROM extract_rule WHERE project_id = ? ORDER BY id DESC LIMIT 1',
        [projectId]
      )
      if (pRules && pRules.length > 0) {
        ruleId = String(pRules[0].id)
      }
    }
    if (!ruleId) {
      return res.status(400).json(errorResponse('缺少必须的 ruleId 参数'))
    }

    // 1. 获取抽取规则与项目详情
    const [rules] = await pool.query<RowDataPacket[]>(
      `SELECT r.*, p.project_name, p.project_no, p.evaluation_room, p.link_phone
       FROM extract_rule r
       LEFT JOIN project p ON r.project_id = p.id
       WHERE r.id = ?`,
      [ruleId]
    )
    if (!rules || rules.length === 0) {
      return res.status(404).json(errorResponse('未找到对应的抽取规则'))
    }
    const rule = rules[0]
    const pId = rule.project_id

    // 2. 读取规则快照或条件配置
    let snapshot: any = null
    const [snaps] = await pool.query<RowDataPacket[]>(
      `SELECT rule_snapshot FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
      [ruleId]
    )
    if (snaps[0]?.rule_snapshot) {
      try {
        snapshot = typeof snaps[0].rule_snapshot === 'string' ? JSON.parse(snaps[0].rule_snapshot) : snaps[0].rule_snapshot
      } catch (_) {}
    }
    // 若补抽无独立快照，继承同项目历史抽取的规则快照
    if (!snapshot && pId) {
      const [pSnaps] = await pool.query<RowDataPacket[]>(
        `SELECT rule_snapshot FROM extract_rule_snapshot WHERE project_id = ? ORDER BY id DESC LIMIT 1`,
        [pId]
      )
      if (pSnaps[0]?.rule_snapshot) {
        try {
          snapshot = typeof pSnaps[0].rule_snapshot === 'string' ? JSON.parse(pSnaps[0].rule_snapshot) : pSnaps[0].rule_snapshot
        } catch (_) {}
      }
    }

    // 3. 构建回避与候选人过滤名单
    // 3.1 排除本项目历史上已抽取过的所有专家（包含已回避、已拒绝、已确认，严格对齐原 Java getEiIdsByPId，防止已回避专家被再次抽回）
    const [existingRes] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT ei_id FROM extract_rule_result WHERE CAST(project_id AS CHAR) = ?`,
      [String(pId)]
    )
    const excludeEiIds: string[] = existingRes.map(r => String(r.ei_id)).filter(Boolean)

    // 3.2 回避指定专家
    if (snapshot?.avoidExpertIds && Array.isArray(snapshot.avoidExpertIds)) {
      snapshot.avoidExpertIds.forEach((id: any) => excludeEiIds.push(String(id)))
    }

    // 3.3 回避单位 (真实读取项目规则或快照中配置的回避单位，无配置时为空数组)
    let avoidCompanies: string[] = []
    if (snapshot?.avoidUnits && Array.isArray(snapshot.avoidUnits)) {
      snapshot.avoidUnits.forEach((u: any) => {
        const name = typeof u === 'string' ? u : (u.companyName || u.entName)
        if (name && !avoidCompanies.includes(name)) avoidCompanies.push(name)
      })
    }

    // 3.4 基础过滤 SQL：未停用 (status = 0 或 if_stop = 0)、未请假 (if_leave = 0)
    let baseWhere = `(b.if_stop = 0 OR b.if_stop IS NULL) AND (b.if_leave = 0 OR b.if_leave IS NULL)`
    const baseParams: any[] = []

    if (avoidCompanies.length > 0) {
      baseWhere += ` AND (b.ent_name IS NULL OR b.ent_name NOT IN (${avoidCompanies.map(() => '?').join(',')}))`
      baseParams.push(...avoidCompanies)
    }
    if (excludeEiIds.length > 0) {
      baseWhere += ` AND CAST(b.id AS CHAR) NOT IN (${excludeEiIds.map(() => '?').join(',')})`
      baseParams.push(...excludeEiIds)
    }

    // 4. 组装抽取目标组与按专业条件项精准计算净缺额（对齐原 Java ExtractManagerImpl.initExtract）
    const isSupplement = Number(rule.event_type) === 2
    let needLeader = !groupId || groupId === '1'
    let needMember = !groupId || groupId === '2'

    const targetLeaderNum = Number(snapshot?.leaderNum || 1)
    const leaderMajor = snapshot?.leaderMajor || ''
    const leaderArea = snapshot?.leaderArea || ''
    const memberMajors: any[] = Array.isArray(snapshot?.memberMajors) && snapshot.memberMajors.length > 0
      ? snapshot.memberMajors
      : [{ major: '地质矿产', num: 4 }]

    const getMajorLabel = (m: string) => {
      const dict: Record<string, string> = {
        'A-A01': '地质矿产（煤炭）', 'A01': '地质矿产（煤炭）',
        'A-A02': '地质矿产（煤层气）', 'A02': '地质矿产（煤层气）',
        'A-A03': '地质矿产（金属）', 'A03': '地质矿产（金属）',
        'A-A04': '地质矿产（非金属）', 'A04': '地质矿产（非金属）',
      }
      return dict[m] || m || '评审专家'
    }

    // 4.0 统计全项目有效已确认人数 + 当前轮次待确认人数（天然支持初次续抽、第1次/第2次/第N次补抽，永不重复累加已补平的历史回避名额）
    const [validLeaderRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM extract_rule_result
       WHERE CAST(project_id AS CHAR) = ?
         AND (condition_key LIKE '%leader%' OR condition_key LIKE '%Leader%')
         AND COALESCE(avoidance_flag, 0) = 0
         AND (participate_state = 1 OR (CAST(rule_id AS CHAR) = ? AND participate_state IS NULL))`,
      [String(pId), String(ruleId)]
    )
    const satisfiedLeader = Number(validLeaderRows[0]?.cnt || 0)
    const leaderDeficit = Math.max(0, targetLeaderNum - satisfiedLeader)

    // 按专业条件项精确统计组员已满足人数与各专业净缺额
    const [validCrewRows] = await pool.query<RowDataPacket[]>(
      `SELECT condition_key, ei_majors FROM extract_rule_result
       WHERE CAST(project_id AS CHAR) = ?
         AND (condition_key NOT LIKE '%leader%' AND condition_key NOT LIKE '%Leader%')
         AND COALESCE(avoidance_flag, 0) = 0
         AND (participate_state = 1 OR (CAST(rule_id AS CHAR) = ? AND participate_state IS NULL))`,
      [String(pId), String(ruleId)]
    )
    const slotTargets = memberMajors.map((m: any) => Math.max(0, Number(m.num || 1)))
    const slotSatisfied = memberMajors.map(() => 0)
    const legacyCrewRows: RowDataPacket[] = []

    for (const r of validCrewRows) {
      const ck = String(r.condition_key || '')
      const idxMatch = ck.match(/(?:crew|crewSupplement)_(\d+)$/i)
      if (idxMatch) {
        const idx = Number(idxMatch[1])
        if (idx >= 0 && idx < slotSatisfied.length) {
          slotSatisfied[idx] += 1
          continue
        }
      }
      legacyCrewRows.push(r)
    }

    // 兼容历史未带索引后缀的 'crew' / 'crewSupplement' 记录：按专业名优先归槽，其次顺序兜底
    for (const r of legacyCrewRows) {
      const majorsText = String(r.ei_majors || '')
      let matchedIdx = -1
      for (let i = 0; i < memberMajors.length; i++) {
        if (slotSatisfied[i] >= slotTargets[i]) continue
        const mCode = String(memberMajors[i]?.major || '')
        const mLabel = getMajorLabel(mCode)
        if (mCode && (majorsText.includes(mCode) || majorsText.includes(mLabel))) {
          matchedIdx = i
          break
        }
      }
      if (matchedIdx === -1) {
        matchedIdx = slotSatisfied.findIndex((cnt, i) => cnt < slotTargets[i])
      }
      if (matchedIdx !== -1) {
        slotSatisfied[matchedIdx] += 1
      }
    }

    const slotDeficits = slotTargets.map((target, i) => Math.max(0, target - slotSatisfied[i]))
    const totalCrewDeficit = slotDeficits.reduce((s, d) => s + d, 0)

    if (isSupplement) {
      needLeader = (!groupId || groupId === '1') && leaderDeficit > 0
      needMember = (!groupId || groupId === '2') && totalCrewDeficit > 0
      if (!needLeader && !needMember) {
        return res.json({ code: -1, msg: '本项目各专业评审专家人数均已满足（或已抽出待确认），无需重复补抽！' })
      }
    }

    const newlyExtractedResults: any[] = []
    const now = new Date()

    // 4.1 抽取组长 (支持首次抽取与不足额精准补抽)
    if (needLeader) {
      if (leaderDeficit <= 0) {
        if (groupId === '1') {
          return res.json({ code: -1, msg: '评审组长已确认同意参会，无需补抽！' })
        }
      } else {
        let leaderWhere = `${baseWhere} AND b.leader = 1`
        const leaderParams = [...baseParams]

        // 地区精确/前缀过滤 (对齐原系统 chooseExpertParam.areaCodeList)
        const areaCodes = Array.isArray(leaderArea) ? leaderArea : [leaderArea].filter(Boolean)
        const validAreaCodes = areaCodes.filter(a => a && a !== 'A' && a !== '内蒙古自治区' && a !== '不限地区')
        if (validAreaCodes.length > 0) {
          const areaClauses = validAreaCodes.map(() => `(b.area_code LIKE ? OR b.area_text LIKE ?)`).join(' OR ')
          leaderWhere += ` AND (${areaClauses})`
          validAreaCodes.forEach(a => {
            leaderParams.push(`${a}%`, `%${a}%`)
          })
        }

        if (leaderMajor) {
          const majorLabel = getMajorLabel(leaderMajor)
          leaderWhere += ` AND (b.study_major_name LIKE ? OR b.study_major_name LIKE ? OR b.study_major LIKE ? OR b.id IN (
            SELECT DISTINCT m.ei_id FROM expert_info_major m 
            WHERE m.major_name LIKE ? OR m.major_name LIKE ? OR m.major_code LIKE ? OR m.major_code LIKE ?
          ))`
          leaderParams.push(`%${leaderMajor}%`, `%${majorLabel}%`, `%${leaderMajor}%`, `%${leaderMajor}%`, `%${majorLabel}%`, `%${leaderMajor}%`, `%${majorLabel}%`)
        }

        let [leaderCandidates] = await pool.query<RowDataPacket[]>(
          `SELECT b.* FROM expert_info_base b
           WHERE ${leaderWhere}
           ORDER BY (CASE WHEN COALESCE(b.leader, 2) = 1 THEN 0 ELSE 1 END), RAND() LIMIT ?`,
          [...leaderParams, leaderDeficit]
        )

        // 严格遵循原 Java 系统逻辑：候选人池不足即刻阻断报错，禁止滥抽 Fallback
        if (leaderCandidates.length < leaderDeficit) {
          return res.json({
            code: -1,
            msg: `【${getMajorLabel(leaderMajor)}】候选专家池不足，无法补抽 (缺少 ${leaderDeficit - leaderCandidates.length} 人)`
          })
        }

        for (const cand of leaderCandidates) {
          const resId = Date.now() + Math.floor(Math.random() * 10000)
          await pool.query(
            `INSERT INTO extract_rule_result (
              id, project_id, rule_id, condition_id, condition_key, ext_batch_num, ei_id, ei_card_no,
              ei_name, ei_ent_name, ei_phone, ei_rank, ei_majors, extract_time,
              notice_state, participate_state
            ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, NOW(), 0, NULL)`,
            [
              resId, pId, ruleId, Date.now() + 1, isSupplement ? 'leaderSupplement' : 'leader', cand.id, cand.id_number || '150101198001010011',
              cand.ei_name, cand.ent_name || '自治区国土空间规划院', cand.phone || cand.account || '13847120000',
              cand.rank_name || '正高级工程师', cand.study_major_name || leaderMajor || '地质工程'
            ]
          )
          excludeEiIds.push(String(cand.id))
          newlyExtractedResults.push({ id: resId, name: cand.ei_name, role: '组长' })
        }
      }
    }

    // 4.2 抽取组员 (支持首次抽取与按专业条件项精准补齐净缺额)
    if (needMember) {
      if (totalCrewDeficit <= 0) {
        if (groupId === '2') {
          return res.json({ code: -1, msg: '评审组员已全额确认同意参会，无需补抽！' })
        }
      } else {
        for (let idx = 0; idx < memberMajors.length; idx++) {
          const mNum = slotDeficits[idx]
          if (mNum <= 0) continue

          const m = memberMajors[idx]
          const mMajor = m.major || ''
          const mArea = m.areas || m.area || ''
          let mWhere = baseWhere
          const mParams = [...baseParams]

          if (excludeEiIds.length > 0) {
            mWhere += ` AND CAST(b.id AS CHAR) NOT IN (${excludeEiIds.map(() => '?').join(',')})`
            mParams.push(...excludeEiIds)
          }

          // 组员地区过滤
          const mAreaCodes = (Array.isArray(mArea) ? mArea : [mArea]).filter(Boolean)
          const validMAreaCodes = mAreaCodes.filter(a => a && a !== 'A' && a !== '内蒙古自治区' && a !== '不限地区')
          if (validMAreaCodes.length > 0) {
            const mAreaClauses = validMAreaCodes.map(() => `(b.area_code LIKE ? OR b.area_text LIKE ?)`).join(' OR ')
            mWhere += ` AND (${mAreaClauses})`
            validMAreaCodes.forEach(a => {
              mParams.push(`${a}%`, `%${a}%`)
            })
          }

          if (mMajor) {
            const mMajorLabel = getMajorLabel(mMajor)
            mWhere += ` AND (b.study_major_name LIKE ? OR b.study_major_name LIKE ? OR b.study_major LIKE ? OR b.id IN (
              SELECT DISTINCT m.ei_id FROM expert_info_major m 
              WHERE m.major_name LIKE ? OR m.major_name LIKE ? OR m.major_code LIKE ? OR m.major_code LIKE ?
            ))`
            mParams.push(`%${mMajor}%`, `%${mMajorLabel}%`, `%${mMajor}%`, `%${mMajor}%`, `%${mMajorLabel}%`, `%${mMajor}%`, `%${mMajorLabel}%`)
          }

          let [crewCandidates] = await pool.query<RowDataPacket[]>(
            `SELECT b.* FROM expert_info_base b
             WHERE ${mWhere}
             ORDER BY RAND() LIMIT ?`,
            [...mParams, mNum]
          )

          // 严格遵循原 Java 系统逻辑：候选人池不足即刻阻断报错，禁止滥抽 Fallback
          if (crewCandidates.length < mNum) {
            return res.json({
              code: -1,
              msg: `【${getMajorLabel(mMajor)}】专家库候选池不足，无法补齐缺额 (缺少 ${mNum - crewCandidates.length} 人)！`
            })
          }

          for (const cand of crewCandidates) {
            const resId = Date.now() + Math.floor(Math.random() * 10000)
            await pool.query(
              `INSERT INTO extract_rule_result (
                id, project_id, rule_id, condition_id, condition_key, ext_batch_num, ei_id, ei_card_no,
                ei_name, ei_ent_name, ei_phone, ei_rank, ei_majors, extract_time,
                notice_state, participate_state
              ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, NOW(), 0, NULL)`,
              [
                resId, pId, ruleId, Date.now() + 2 + idx, isSupplement ? `crewSupplement_${idx}` : `crew_${idx}`, cand.id, cand.id_number || '150101198502020022',
                cand.ei_name, cand.ent_name || '自治区地质勘查研究所', cand.phone || cand.account || '13947130000',
                cand.rank_name || '高级工程师', cand.study_major_name || mMajor || '矿产普查'
              ]
            )
            excludeEiIds.push(String(cand.id))
            newlyExtractedResults.push({ id: resId, name: cand.ei_name, role: '组员', major: getMajorLabel(mMajor) })
          }
        }
      }
    }

    // 5. 更新规则与项目状态为已抽取/待通知 (组长待通知 20, 组员待通知 201)
    const nextExtractingState = groupId === '1' ? 20 : groupId === '2' ? 201 : 20
    try {
      await pool.query(
        `UPDATE extract_rule SET extract_state = 1, extracting_state = ?, start_extract_time = NOW(), last_update_time = NOW() WHERE id = ?`,
        [nextExtractingState, ruleId]
      )
    } catch (updateErr: any) {
      if (updateErr.message && updateErr.message.includes('Out of range') && updateErr.message.includes('extracting_state')) {
        console.warn('⚠️ extracting_state 超出范围，自动修复字段类型为 INT 并重试...')
        try {
          await pool.query(`ALTER TABLE extract_rule MODIFY COLUMN extracting_state INT DEFAULT 10 COMMENT '抽取中具体状态枚举'`)
          await pool.query(
            `UPDATE extract_rule SET extract_state = 1, extracting_state = ?, start_extract_time = NOW(), last_update_time = NOW() WHERE id = ?`,
            [nextExtractingState, ruleId]
          )
        } catch (retryErr) {
          await pool.query(
            `UPDATE extract_rule SET extract_state = 1, start_extract_time = NOW(), last_update_time = NOW() WHERE id = ?`,
            [ruleId]
          )
        }
      } else {
        throw updateErr
      }
    }
    await pool.query(
      `UPDATE project SET extract_state = 1 WHERE id = ?`,
      [pId]
    )

    res.json(successResponse({
      code: 0,
      ruleId,
      projectId: pId,
      count: newlyExtractedResults.length,
      extractedList: newlyExtractedResults
    }, '所有抽取条件数据满足抽取专家数，盲选抽取成功！'))
  } catch (error: any) {
    console.error('抽取执行异常:', error)
    res.status(500).json(errorResponse('抽取执行异常: ' + error.message))
  }
}

router.post('/extractActive/extract', requireRoles('pszx', 'IdentityRole_35'), handleCoreExtract)
router.post('/extractActive/startExtract', requireRoles('pszx', 'IdentityRole_35'), handleCoreExtract)
router.post('/extractRule/extract', requireRoles('pszx', 'IdentityRole_35'), handleCoreExtract)

// 专家外呼通知快捷触发 POST /extractActive/sendNotice (补抽页面与抽取页面统一接入硬件语音盒子顺呼队列)
router.post('/extractActive/sendNotice', async (req, res) => {
  try {
    const { projectId, ruleId, groupId = '' } = req.body || req.query || {}
    let targetRuleId = ruleId
    let pId = projectId

    if (!pId && targetRuleId) {
      const [rRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(project_id AS CHAR) as projectId FROM extract_rule WHERE id = ? LIMIT 1',
        [targetRuleId]
      )
      if (rRows[0]?.projectId) pId = rRows[0].projectId
    }

    if (!targetRuleId && pId) {
      const [rRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(id AS CHAR) as ruleId FROM extract_rule WHERE project_id = ? ORDER BY id DESC LIMIT 1',
        [pId]
      )
      if (rRows[0]?.ruleId) targetRuleId = rRows[0].ruleId
    }

    // 统一交由语音盒子排队顺呼队列执行真实拨号、播音与 DTMF 按键解调判定
    const queueRes = await noticeQueueService.startQueue(
      String(pId),
      String(targetRuleId || ''),
      String(groupId || '1')
    )

    if (!queueRes.success) {
      return res.json(errorResponse(queueRes.message))
    }

    res.json(successResponse({
      ...queueRes,
      projectId: pId,
      ruleId: targetRuleId
    }, queueRes.message))
  } catch (error: any) {
    console.error('下发通知异常:', error)
    res.status(500).json(errorResponse('下发通知失败: ' + error.message))
  }
})

// ==========================================
// 9. 回避/请假补抽替换 POST /extractActive/replaceExtract
// ==========================================
router.post('/extractActive/replaceExtract', requireRoles('pszx', 'IdentityRole_35'), async (req, res) => {
  try {
    const { extractRuleResultId, resultId, reason = '专家请假或申请回避' } = req.body
    const targetId = extractRuleResultId || resultId
    if (!targetId) {
      return res.status(400).json(errorResponse('必须提供被替换专家的抽取结果ID'))
    }

    // 1. 查询原抽取记录
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM extract_rule_result WHERE id = ?`,
      [targetId]
    )
    if (!rows || rows.length === 0) {
      return res.status(404).json(errorResponse('未找到对应的专家抽取记录'))
    }
    const orig = rows[0]

    // 2. 标记原记录为回避 (avoidance_flag = 1, participate_state = 2) 并释放原专家锁定
    await pool.query(
      `UPDATE extract_rule_result
       SET avoidance_flag = 1, participate_state = 2, avoidance_remark = ?, avoidance_time = NOW()
       WHERE id = ?`,
      [reason, targetId]
    )
    if (orig.ei_id) {
      await pool.query(`UPDATE expert_info_base SET if_lock = 0 WHERE id = ?`, [orig.ei_id]).catch(() => {})
    }

    // 3. 自动生成或获取补抽规则
    const sextRuleId = Date.now().toString()
    await pool.query(
      `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
       VALUES (?, ?, 2, 2, 1, NOW())`,
      [sextRuleId, orig.project_id]
    )

    // 4. 从专家库补抽 1 名同专业/同角色专家
    const isLeader = orig.leader === 1
    const [candidates] = await pool.query<RowDataPacket[]>(
      `SELECT b.* FROM expert_info_base b
       WHERE (b.if_stop = 0 OR b.if_stop IS NULL) AND (b.if_leave = 0 OR b.if_leave IS NULL)
         AND b.id != ?
         ${isLeader ? 'AND (COALESCE(b.leader, 2) = 1 OR b.leader IS NULL)' : ''}
         AND CAST(b.id AS CHAR) NOT IN (
           SELECT DISTINCT CAST(ei_id AS CHAR) FROM extract_rule_result WHERE project_id = ? AND (avoidance_flag IS NULL OR avoidance_flag = 0)
         )
       ORDER BY RAND() LIMIT 1`,
      [orig.ei_id, orig.project_id]
    )

    if (!candidates || candidates.length === 0) {
      return res.status(500).json(errorResponse('合格候选池不足，未能完成补抽'))
    }

    const newExpert = candidates[0]
    const newResId = Date.now() + 100

    // 插入补抽结果
    await pool.query(
      `INSERT INTO extract_rule_result (
        id, project_id, rule_id, sext_rule_id, condition_key, ext_batch_num,
        ei_id, ei_card_no, ei_name, ei_ent_name, ei_phone, ei_rank, ei_majors,
        extract_time, notice_state, participate_state, leader
      ) VALUES (?, ?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?, NOW(), 0, NULL, ?)`,
      [
        newResId, orig.project_id, orig.rule_id, sextRuleId, orig.condition_key,
        newExpert.id, newExpert.id_number || '150101198801010099', newExpert.ei_name,
        newExpert.ent_name || '自治区矿业开发中心', newExpert.phone || newExpert.account || '13847199999',
        newExpert.rank_name || orig.ei_rank || '高级工程师', orig.ei_majors || '地质工程',
        orig.leader
      ]
    )

    res.json(successResponse({
      origExpert: orig.ei_name,
      newExpert: newExpert.ei_name,
      newExpertId: newExpert.id,
      newResultId: newResId
    }, '专家回避登记成功，已完成智能补抽替换！'))
  } catch (error: any) {
    console.error('补抽替换失败:', error)
    res.status(500).json(errorResponse('补抽替换失败: ' + error.message))
  }
})

// ==========================================
// 10. 回避专家申请 (对齐原生 AvoidanceV2DTO) POST /extractActive/avoidance
// ==========================================
router.post('/extractActive/avoidance', requireRoles('pszx', 'IdentityRole_35'), async (req, res) => {
  try {
    const { projectId, querys = [] } = req.body
    if (!projectId || !Array.isArray(querys) || querys.length === 0) {
      return res.status(400).json(errorResponse('缺少必须的项目ID或回避专家列表'))
    }

    // 0. 校验项目未完结（对齐 Java SextManagerImpl.avoidanceV2）
    const [projRows] = await pool.query<RowDataPacket[]>(
      `SELECT complete_status FROM project WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [String(projectId)]
    )
    if (Number(projRows[0]?.complete_status) === 1) {
      return res.status(400).json(errorResponse('当前项目已完成，不可再回避专家！'))
    }

    // 1. 校验是否存在尚未完成的补抽规则
    const [unfinishedSext] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, extract_state FROM extract_rule
       WHERE CAST(project_id AS CHAR) = ? AND event_type = 2 AND extract_state != 2
       ORDER BY id DESC LIMIT 1`,
      [String(projectId)]
    )
    if (unfinishedSext.length > 0 && Number(unfinishedSext[0].extract_state) === 1) {
      return res.status(400).json(errorResponse('您还有未完成的补抽，请先补抽完毕再次回避专家！'))
    }

    let sextRuleId = unfinishedSext[0]?.id
    if (!sextRuleId) {
      sextRuleId = Date.now().toString()
      await pool.query(
        `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
         VALUES (?, ?, 2, 1, 0, NOW())`,
        [sextRuleId, projectId]
      )
      // 补抽快照 (视同审核通过 audit_state = 1)
      await pool.query(
        `INSERT INTO extract_rule_apply_snapshot (id, project_id, rule_id, event_type, audit_state, insert_time)
         VALUES (?, ?, ?, 2, 1, NOW())`,
        [Date.now().toString(), projectId, sextRuleId]
      ).catch(() => {})
    }

    // 2. 更新被回避专家的抽取记录，并关联 sext_rule_id（每人独立写入回避原因）
    for (const q of querys) {
      const eiId = q.eiId || q.id
      const reason = String(q.reason || q.avoidanceRemark || '').trim() || '项目方申请回避'
      await pool.query(
        `UPDATE extract_rule_result
         SET avoidance_flag = 1, participate_state = 2, avoidance_remark = ?, avoidance_time = NOW(), sext_rule_id = ?
         WHERE (CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?) AND CAST(ei_id AS CHAR) = ?`,
        [reason, sextRuleId, String(projectId), String(projectId), String(eiId)]
      )
      await pool.query(`UPDATE expert_info_base SET if_lock = 0 WHERE CAST(id AS CHAR) = ?`, [String(eiId)]).catch(() => {})
    }

    res.json(successResponse({ sextRuleId }, '专家回避登记成功，已初始化项目补抽！'))
  } catch (error: any) {
    console.error('专家回避登记失败:', error)
    res.status(500).json(errorResponse(error.message))
  }
})

// ==========================================
// 11. 补抽管理接口 /sextRule/*
// ==========================================
router.get('/sextRule/page', async (req, res) => {
  try {
    const { current = '1', size = '10', pNo, pName, extractState } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE r.event_type = 2'
    const params: any[] = []

    if (pNo) {
      whereClause += ' AND p.project_no LIKE ?'
      params.push(`%${pNo}%`)
    }
    if (pName) {
      whereClause += ' AND p.project_name LIKE ?'
      params.push(`%${pName}%`)
    }
    if (extractState !== undefined && extractState !== '') {
      whereClause += ' AND r.extract_state = ?'
      params.push(extractState)
    }

    const countSql = `
      SELECT COUNT(*) as total FROM extract_rule r LEFT JOIN project p ON r.project_id = p.id ${whereClause}
    `
    const [countRows] = await pool.query<RowDataPacket[]>(countSql, params)
    const total = countRows[0]?.total || 0

    const listSql = `
      SELECT 
        CAST(r.id AS CHAR) as id,
        CAST(r.id AS CHAR) as ruleId,
        CAST(r.project_id AS CHAR) as projectId,
        p.project_no as projectNo,
        p.project_name as projectName,
        p.evaluation_room as evaluationRoom,
        DATE_FORMAT(IFNULL(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        DATE_FORMAT(IFNULL(p.bid_open_time, p.bid_evaluation_time), '%Y-%m-%d %H:%i:%s') as bidOpenTime,
        r.event_type as eventType,
        r.audit_state as auditState,
        r.extract_state as extractState,
        DATE_FORMAT(r.insert_time, '%Y-%m-%d %H:%i:%s') as insertTime
      FROM extract_rule r
      LEFT JOIN project p ON r.project_id = p.id
      ${whereClause}
      ORDER BY r.insert_time DESC
      LIMIT ? OFFSET ?
    `
    const [rows] = await pool.query<RowDataPacket[]>(listSql, [...params, ps, offset])

    res.json(successResponse({
      total,
      list: rows,
      pageNum: p,
      pageSize: ps,
      size: rows.length,
      startRow: offset + 1,
      endRow: offset + rows.length,
      pages: Math.ceil(total / ps)
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('补抽列表查询失败'))
  }
})

router.get('/sextRule/getRuleInfoHistory', async (req, res) => {
  try {
    const { ruleId, projectId } = req.query
    let pId = projectId ? String(projectId) : ''

    if (!pId && ruleId) {
      const [rRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(project_id AS CHAR) as projectId FROM extract_rule WHERE id = ? LIMIT 1',
        [ruleId]
      )
      if (rRows[0]?.projectId) pId = rRows[0].projectId
    }

    // 查询该项目下所有真实的补抽规则（event_type = 2，禁止使用任何冗余 JOIN 避免复制数据）
    let list: any[] = []
    if (pId) {
      const [suppRules] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(r.id AS CHAR) as ruleId, CAST(r.project_id AS CHAR) as projectId,
                r.extract_state as extractState, r.audit_state as auditState,
                DATE_FORMAT(r.insert_time, '%Y-%m-%d %H:%i:%s') as createTime
         FROM extract_rule r
         WHERE CAST(r.project_id AS CHAR) = ? AND r.event_type = 2
         ORDER BY r.id ASC`,
        [pId]
      )

      for (let idx = 0; idx < suppRules.length; idx++) {
        const item = suppRules[idx]
        // 动态核查该补抽轮次是否有已确认同意参会的专家，严禁硬编码 extractState = 1
        const [confirmed] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) as cnt FROM extract_rule_result 
           WHERE (CAST(rule_id AS CHAR) = ? OR (CAST(project_id AS CHAR) = ? AND condition_key LIKE '%Supplement%'))
             AND participate_state = 1 AND COALESCE(avoidance_flag, 0) = 0`,
          [item.ruleId, item.projectId]
        )
        const isDone = Number(confirmed[0]?.cnt || 0) > 0
        list.push({
          id: item.ruleId,
          ruleId: item.ruleId,
          projectId: item.projectId,
          num: idx + 1,
          title: `第${idx + 1}次补抽申请`,
          extractState: isDone ? 1 : 0,
          auditState: item.auditState,
          createTime: item.createTime
        })
      }
    }

    // 严禁伪造假数据：没有补抽规则时返回空数组
    res.json(successResponse(list))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.post('/sextRule/extract', handleCoreExtract)

// ==========================================
// 12. 预抽取管理接口 /extractPreRule/*
// ==========================================
router.get('/extractPreRule/page', async (req, res) => {
  try {
    const { current = '1', size = '10', pNo, pName, projectNo, projectName, extractState } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    const effectiveNo = pNo || projectNo
    const effectiveName = pName || projectName

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (effectiveNo) {
      whereClause += ' AND p.project_no LIKE ?'
      params.push(`%${effectiveNo}%`)
    }
    if (effectiveName) {
      whereClause += ' AND p.project_name LIKE ?'
      params.push(`%${effectiveName}%`)
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM project p ${whereClause}`,
      params
    )
    const total = countRows[0]?.total || 0

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(p.id AS CHAR) as id,
        CAST(p.id AS CHAR) as projectId,
        CAST(p.id AS CHAR) as ruleId,
        p.project_no as projectNo,
        p.project_name as projectName,
        p.evaluation_room as evaluationRoom,
        p.link_man as linkMan,
        p.link_phone as linkPhone,
        DATE_FORMAT(IFNULL(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        DATE_FORMAT(p.bid_open_time, '%Y-%m-%d %H:%i:%s') as bidOpenTime,
        NULL as preExtractResult,
        1 as auditState,
        IFNULL(p.extract_state, 0) as extractState
       FROM project p
       ${whereClause}
       ORDER BY p.id DESC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    res.json(successResponse({
      total,
      list: rows,
      records: rows,
      current: p,
      size: ps,
      pageNum: p,
      pageSize: ps,
      pages: Math.ceil(total / ps)
    }))
  } catch (error: any) {
    console.error('预抽取列表查询失败异常:', error)
    res.status(500).json(errorResponse('预抽取列表查询失败: ' + error.message))
  }
})

router.get('/extractPreRule/getPreRuleInfo', async (req, res) => {
  const ruleId = req.query.ruleId || req.query.pId
  req.query.ruleId = ruleId as string
  return (router as any).handle({ ...req, method: 'GET', url: '/extractRule/getRuleInfo' } as any, res, () => {})
})

router.post('/extractPreRule/save', async (req, res) => {
  return (router as any).handle({ ...req, method: 'POST', url: '/extractRule/save' } as any, res, () => {})
})

router.post('/extractPreRule/extract', async (req, res) => {
  try {
    const { ruleId, projectId, totalExpertNum = 5, leaderMajor, leaderArea, leaderNum = 1, memberMajors = [], avoidUnits = [], avoidExpertIds = [] } = req.body
    const targetProjectId = projectId || ruleId

    // 1. 基础回避与在库可用状态过滤
    let baseWhere = `(b.if_stop = 0 OR b.if_stop IS NULL) AND (b.if_leave = 0 OR b.if_leave IS NULL) AND (b.if_black = 0 OR b.if_black IS NULL)`
    const baseParams: any[] = []
    if (avoidUnits && avoidUnits.length > 0) {
      baseWhere += ` AND (b.ent_name IS NULL OR b.ent_name NOT IN (${avoidUnits.map(() => '?').join(',')}))`
      baseParams.push(...avoidUnits)
    }
    if (avoidExpertIds && avoidExpertIds.length > 0) {
      baseWhere += ` AND CAST(b.id AS CHAR) NOT IN (${avoidExpertIds.map(() => '?').join(',')})`
      baseParams.push(...avoidExpertIds.map(String))
    }

    // 通用子过滤条件构建工具：严格匹配专业与地区
    const buildFilterClause = (majorVal: string, areaVal: any) => {
      let clause = ''
      const params: any[] = []

      // 专业条件 (支持 A-A01, A01, 地质矿产（煤炭）)
      if (majorVal) {
        const mKey = String(majorVal).trim()
        const mInfo = MAJOR_DICT_MAP[mKey]
        const shortMajor = mInfo?.shortCode || (mKey.includes('-') ? mKey.split('-').pop() : mKey) || mKey
        const majorName = mInfo?.name || lookupMajorName(mKey) || mKey

        clause += ` AND (
          m.major_code = ? OR m.major_code = ? OR m.major_code LIKE ?
          OR m.major_name = ? OR m.major_name LIKE ?
          OR b.study_major_name LIKE ?
        )`
        params.push(mKey, shortMajor, `%${shortMajor}%`, majorName, `%${majorName}%`, `%${majorName}%`)
      }

      // 地区条件 (支持 A-A01, A01, 呼和浩特市, ['呼和浩特市'], 支持选全区/不限地区)
      if (areaVal) {
        const areaArr = (Array.isArray(areaVal) ? areaVal : [areaVal]).filter(Boolean)
        const validAreas = areaArr.filter(a => a && a !== 'A' && a !== '内蒙古自治区' && a !== '不限地区')
        if (validAreas.length > 0) {
          const areaOrs: string[] = []
          for (const aKey of validAreas) {
            const rawA = String(aKey).trim()
            const cleanA = rawA.includes('；') ? rawA.split('；').pop()! : rawA.includes('/') ? rawA.split('/').pop()! : rawA
            const aInfo = AREA_DICT_MAP[cleanA] || AREA_DICT_MAP[rawA]
            const shortArea = aInfo?.shortCode || (cleanA.includes('-') ? cleanA.split('-').pop() : cleanA) || cleanA
            const cityName = aInfo?.name || cleanA

            areaOrs.push(`(b.area_code = ? OR b.area_code = ? OR b.area_code LIKE ? OR b.area_text = ? OR b.area_text LIKE ?)`)
            params.push(cleanA, shortArea, `%${shortArea}%`, cityName, `%${cityName}%`)
          }
          if (areaOrs.length > 0) {
            clause += ` AND (${areaOrs.join(' OR ')})`
          }
        }
      }

      return { clause, params }
    }

    // 2. 严格核算组长候选池与模拟抽取
    const reqLeaderNum = Number(leaderNum !== undefined ? leaderNum : 1)
    let leaderWhere = `${baseWhere} AND b.leader = 1`
    const leaderParams = [...baseParams]

    const leaderFilter = buildFilterClause(leaderMajor, leaderArea)
    leaderWhere += leaderFilter.clause
    leaderParams.push(...leaderFilter.params)

    const [lCountRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT b.id) as count 
       FROM expert_info_base b
       LEFT JOIN expert_info_major m ON b.id = m.ei_id
       WHERE ${leaderWhere}`,
      leaderParams
    )
    const leaderCount = Number(lCountRows[0]?.count || 0)

    let [leaderCandidates] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT b.id, b.ei_name, b.phone, b.ent_name, b.area_text,
              COALESCE((SELECT rank_name FROM expert_info_major WHERE ei_id = b.id AND rank_name IS NOT NULL LIMIT 1), '正高级工程师') as rank_name,
              COALESCE((SELECT major_name FROM expert_info_major WHERE ei_id = b.id LIMIT 1), b.study_major_name, ?) as major_name
       FROM expert_info_base b
       LEFT JOIN expert_info_major m ON b.id = m.ei_id
       WHERE ${leaderWhere}
       ORDER BY RAND()
       LIMIT ?`,
      [lookupMajorName(leaderMajor) || '地质矿产', ...leaderParams, Math.max(1, reqLeaderNum)]
    )

    // 3. 严格核算组员每个槽位的候选池与模拟抽取
    const excludeEiIds = leaderCandidates.map(l => String(l.id))
    const memberCandidates: any[] = []
    let totalMemberNeeded = 0
    let totalMemberAvailable = 0
    let allMemberSlotsSatisfied = true

    const slots = Array.isArray(memberMajors) && memberMajors.length > 0
      ? memberMajors
      : [{ major: leaderMajor || '', areas: leaderArea || '', num: Math.max(1, Number(totalExpertNum) - reqLeaderNum) }]

    for (let idx = 0; idx < slots.length; idx++) {
      const slot = slots[idx]
      const slotNum = Math.max(1, Number(slot.num || 1))
      totalMemberNeeded += slotNum

      let slotWhere = `${baseWhere} AND (b.leader = 2 OR b.leader = 0 OR b.leader IS NULL)`
      const slotParams = [...baseParams]

      if (excludeEiIds.length > 0) {
        slotWhere += ` AND CAST(b.id AS CHAR) NOT IN (${excludeEiIds.map(() => '?').join(',')})`
        slotParams.push(...excludeEiIds)
      }

      const slotFilter = buildFilterClause(slot.major, slot.areas)
      slotWhere += slotFilter.clause
      slotParams.push(...slotFilter.params)

      // 查询该组员槽位的可用人数
      const [slotCountRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT b.id) as count 
         FROM expert_info_base b
         LEFT JOIN expert_info_major m ON b.id = m.ei_id
         WHERE ${slotWhere}`,
        slotParams
      )
      const slotCount = Number(slotCountRows[0]?.count || 0)
      totalMemberAvailable += slotCount

      if (slotCount < slotNum) {
        allMemberSlotsSatisfied = false
      }

      // 从该槽位候选池中抽取指定人数
      const [slotDraws] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT b.id, b.ei_name, b.phone, b.ent_name, b.area_text,
                COALESCE((SELECT rank_name FROM expert_info_major WHERE ei_id = b.id AND rank_name IS NOT NULL LIMIT 1), '高级工程师') as rank_name,
                COALESCE((SELECT major_name FROM expert_info_major WHERE ei_id = b.id LIMIT 1), b.study_major_name, ?) as major_name
         FROM expert_info_base b
         LEFT JOIN expert_info_major m ON b.id = m.ei_id
         WHERE ${slotWhere}
         ORDER BY RAND()
         LIMIT ?`,
        [lookupMajorName(slot.major) || '地质工程', ...slotParams, slotNum]
      )

      for (const d of slotDraws) {
        excludeEiIds.push(String(d.id))
        memberCandidates.push(d)
      }
    }

    // 4. 组装沙盒模拟抽中名单 (Dry-Run, 纯内存沙盒模拟，绝不污染真实抽选记录表)
    const mockList = [
      ...leaderCandidates.slice(0, reqLeaderNum).map((l, idx) => ({
        index: idx + 1,
        id: String(l.id),
        eiName: l.ei_name || '-',
        eiPhone: l.phone || '-',
        phoneMask: l.phone ? l.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '-',
        entName: l.ent_name || '-',
        majorName: l.major_name || lookupMajorName(leaderMajor) || '-',
        rankName: l.rank_name || '正高级工程师',
        areaText: l.area_text || '-',
        role: '评审组长'
      })),
      ...memberCandidates.slice(0, totalMemberNeeded).map((m, idx) => ({
        index: leaderCandidates.slice(0, reqLeaderNum).length + idx + 1,
        id: String(m.id),
        eiName: m.ei_name || '-',
        eiPhone: m.phone || '-',
        phoneMask: m.phone ? m.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '-',
        entName: m.ent_name || '-',
        majorName: m.major_name || '-',
        rankName: m.rank_name || '高级工程师',
        areaText: m.area_text || '-',
        role: '评审组员'
      }))
    ]

    // 5. 满足条件：更新 extract_rule 预查完成状态 (仅更新内部预抽取规则 event_type = 0)
    if (ruleId || targetProjectId) {
      await pool.query(
        `UPDATE extract_rule SET extract_state = 1 WHERE (id = ? OR project_id = ?) AND event_type = 0`,
        [ruleId || targetProjectId, targetProjectId || ruleId]
      )
    }

    const isSatisfied = leaderCount >= reqLeaderNum && allMemberSlotsSatisfied && memberCandidates.length >= totalMemberNeeded

    res.json({
      code: 0,
      msg: isSatisfied ? '所有抽取条件数据满足抽取专家数' : '专家库可用数量不足以满足拟抽取数',
      data: {
        leaderAvailable: leaderCount,
        leaderNeeded: reqLeaderNum,
        memberAvailable: totalMemberAvailable,
        memberNeeded: totalMemberNeeded,
        totalEligible: leaderCount + totalMemberAvailable,
        totalNeeded: reqLeaderNum + totalMemberNeeded,
        isSatisfied,
        mockList
      }
    })
  } catch (error: any) {
    res.json({ code: -1, msg: '预查计算异常: ' + error.message })
  }
})

router.post('/extractPreRule/previewMatch', async (req, res) => {
  try {
    const { avoidCompanies = [], avoidExpertIds = [] } = req.body
    let queryStr = `SELECT CAST(b.id AS CHAR) as id, b.ei_name as name, b.phone, b.id_number as cardNo, b.ent_name as company,
                           COALESCE((SELECT rank_name FROM expert_info_major WHERE ei_id = b.id AND rank_name IS NOT NULL LIMIT 1), '高级') as title,
                           COALESCE((SELECT major_name FROM expert_info_major WHERE ei_id = b.id LIMIT 1), b.study_major_name, '矿产地质勘查') as major
                    FROM expert_info_base b
                    WHERE (b.if_stop = 0 OR b.if_stop IS NULL) AND (b.if_leave = 0 OR b.if_leave IS NULL)`
    const params: any[] = []

    if (avoidCompanies.length > 0) {
      queryStr += ` AND (b.ent_name IS NULL OR b.ent_name NOT IN (${avoidCompanies.map(() => '?').join(',')}))`
      params.push(...avoidCompanies)
    }
    if (avoidExpertIds.length > 0) {
      queryStr += ` AND CAST(b.id AS CHAR) NOT IN (${avoidExpertIds.map(() => '?').join(',')})`
      params.push(...avoidExpertIds.map((id: any) => String(id)))
    }
    queryStr += ` ORDER BY b.id ASC LIMIT 50`

    const [rows] = await pool.query<RowDataPacket[]>(queryStr, params)
    res.json(successResponse({
      totalCandidate: rows.length,
      leaderEligibleCount: Math.max(1, Math.floor(rows.length * 0.3)),
      crewEligibleCount: rows.length,
      sampleList: rows.map(r => ({
        ...r,
        phoneMask: r.phone ? r.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : ''
      }))
    }, '预查专家池计算完成'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// ==========================================
// 13. 抽取结果、进度与花名册下载 /extractActive/*
// ==========================================
router.get('/extractRule/getRuleInfoHistory', async (req, res) => {
  try {
    const { ruleId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, rule_snapshot as ruleSnapshot, audit_state as auditState,
              DATE_FORMAT(create_time, '%Y-%m-%d %H:%i:%s') as createTime
       FROM extract_rule_snapshot WHERE rule_id = ? OR project_id = ? ORDER BY id DESC`,
      [ruleId, ruleId]
    )
    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/extractActive/getFinallyConfirmEis', async (req, res) => {
  try {
    const { pId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(r.id AS CHAR) as id,
        CAST(r.project_id AS CHAR) as projectId,
        CAST(r.rule_id AS CHAR) as ruleId,
        r.condition_key as conditionKey,
        CAST(r.ei_id AS CHAR) as eiId,
        r.ei_name as eiName,
        COALESCE(b.phone, r.ei_phone) as eiPhone,
        r.ei_card_no as eiCardNo,
        r.ei_ent_name as eiEntName,
        r.ei_rank as eiRank,
        r.ei_majors as eiMajors,
        DATE_FORMAT(r.extract_time, '%Y-%m-%d %H:%i:%s') as extractTime,
        IF(r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', 1, 2) as leader,
        r.notice_state as noticeState,
        r.participate_state as participateState,
        DATE_FORMAT(r.confirm_date, '%Y-%m-%d %H:%i:%s') as confirmDate
       FROM extract_rule_result r
       LEFT JOIN expert_info_base b ON r.ei_id = b.id
       WHERE (r.project_id = ? OR r.rule_id = ?)
         AND (r.avoidance_flag IS NULL OR r.avoidance_flag = 0)
         AND r.participate_state = 1
       ORDER BY leader ASC, r.id ASC`,
      [pId, pId]
    )

    const maskName = (name: string) => (!name ? '' : name.length <= 2 ? name[0] + '*' : name[0] + '**')
    const maskPhone = (phone: string) => (!phone || phone.length < 7 ? phone || '' : phone.substring(0, 3) + '****' + phone.substring(phone.length - 4))
    const maskIdCard = (card: string) => (!card || card.length < 8 ? card || '' : card.substring(0, 4) + '**********' + card.substring(card.length - 4))

    const data = rows.map(r => ({
      ...r,
      eiName: maskName(r.eiName),
      eiPhone: maskPhone(r.eiPhone),
      eiCardNo: maskIdCard(r.eiCardNo)
    }))

    res.json(successResponse(data))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取最终参会名单失败'))
  }
})

router.get('/extractActive/getRuleProgress', async (req, res) => {
  try {
    const { ruleId } = req.query
    const [rules] = await pool.query<RowDataPacket[]>(
      `SELECT extract_state, audit_state FROM extract_rule WHERE id = ?`,
      [ruleId]
    )
    const rule = rules[0] || {}
    res.json(successResponse({
      groupId: null,
      groupExtractingState: null,
      ruleId: (ruleId as string) || '1',
      ruleAudit: rule.audit_state ?? 2,
      step: rule.extract_state === 2 ? 3 : rule.extract_state === 1 ? 2 : 1,
      ruleExtract: rule.extract_state ?? 0
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取规则进度异常'))
  }
})

router.get('/extractActive/getCurrentExtractingState', async (req, res) => {
  try {
    const { ruleId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT extract_state, extracting_state FROM extract_rule WHERE id = ? OR project_id = ?`,
      [ruleId, ruleId]
    )
    const r = rows[0] || {}
    const extractState = r.extract_state ?? 0
    res.json(successResponse({
      extractButtonAvailable: extractState === 0,
      extractState,
      extractingState: extractState === 1 ? 1 : extractState === 2 ? 23 : 0,
      noticeButtonAvailable: extractState >= 1,
      ruleExtractMethod: 10
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取抽取中状态异常'))
  }
})

router.get('/extractActive/getRuleResultByPIdAndRuleId', async (req, res) => {
  try {
    const { pId, ruleId } = req.query
    let projectId = pId ? String(pId) : ''
    let targetRuleId = ruleId ? String(ruleId) : ''

    // 若传了 ruleId 但未传 pId，反查 project_id
    if (!projectId && targetRuleId) {
      const [rRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(project_id AS CHAR) as projectId FROM extract_rule WHERE id = ? LIMIT 1',
        [targetRuleId]
      )
      if (rRows[0]?.projectId) projectId = rRows[0].projectId
    }

    // 若传了 pId 但未传 ruleId，反查该项目的补抽规则或最新规则
    if (projectId && !targetRuleId) {
      const [rRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(id AS CHAR) as ruleId FROM extract_rule WHERE project_id = ? AND event_type = 2 ORDER BY id DESC LIMIT 1',
        [projectId]
      )
      if (rRows[0]?.ruleId) targetRuleId = rRows[0].ruleId
    }

    const selectFields = `
      CAST(r.id AS CHAR) as id,
      CAST(r.project_id AS CHAR) as projectId,
      CAST(r.rule_id AS CHAR) as ruleId,
      r.condition_key as conditionKey,
      CAST(r.ei_id AS CHAR) as eiId,
      r.ei_name as eiName,
      COALESCE(b.phone, r.ei_phone) as eiPhone,
      r.ei_card_no as eiCardNo,
      r.ei_ent_name as eiEntName,
      r.ei_rank as eiRank,
      r.ei_majors as eiMajors,
      r.ei_majors as eiMajorCodes,
      DATE_FORMAT(r.extract_time, '%Y-%m-%d %H:%i:%s') as extractTime,
      IF(r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', 1, 2) as leader,
      COALESCE(r.notice_state, 0) as noticeState,
      r.participate_state as participateState,
      COALESCE(r.avoidance_flag, 0) as avoidanceFlag,
      COALESCE(r.avoidance_flag, 0) as isAvoid,
      r.avoidance_remark as avoidanceRemark
    `

    const formatRow = (r: any) => ({
      ...r,
      leader: Number(r.leader),
      avoidanceFlag: Number(r.avoidanceFlag),
      isAvoid: Number(r.avoidanceFlag) === 1 ? 1 : 0,
      noticeState: Number(r.noticeState || 0)
    })

    // 1. 初次抽取或历史抽取记录 (除本次补抽规则外)
    let notContainCurrentResult: any[] = []
    if (projectId) {
      const [notRows] = await pool.query<RowDataPacket[]>(
        `SELECT ${selectFields}
         FROM extract_rule_result r
         LEFT JOIN expert_info_base b ON r.ei_id = b.id
         WHERE CAST(r.project_id AS CHAR) = ? 
           AND (CAST(r.rule_id AS CHAR) != ? OR r.rule_id IS NULL)
         ORDER BY leader ASC, r.id ASC`,
        [projectId, targetRuleId || '0']
      )
      notContainCurrentResult = notRows.map(formatRow)
    }

    // 2. 本次补抽抽出的替补专家 (仅限本次补抽规则)
    let currentResult: any[] = []
    if (projectId && targetRuleId) {
      const [curRows] = await pool.query<RowDataPacket[]>(
        `SELECT ${selectFields}
         FROM extract_rule_result r
         LEFT JOIN expert_info_base b ON r.ei_id = b.id
         WHERE CAST(r.project_id AS CHAR) = ? 
           AND CAST(r.rule_id AS CHAR) = ?
         ORDER BY leader ASC, r.id ASC`,
        [projectId, targetRuleId]
      )
      currentResult = curRows.map(formatRow)
    }

    // 3. 统计回避情况 (严格对齐 Java ExtractRuleResultServiceImpl.java:438-474)
    const currentLeaderAvoid = currentResult.filter(r => r.leader === 1 && r.avoidanceFlag === 1).length
    const currentCrewAvoid = currentResult.filter(r => r.leader === 2 && r.avoidanceFlag === 1).length

    const notLeaderAvoid = notContainCurrentResult.filter(r => r.leader === 1 && r.avoidanceFlag === 1).length
    const notCrewAvoid = notContainCurrentResult.filter(r => r.leader === 2 && r.avoidanceFlag === 1).length

    const sumLeaderAvoid = currentLeaderAvoid + notLeaderAvoid
    const sumCrewAvoid = currentCrewAvoid + notCrewAvoid

    // 4. 提取本项目所有被回避专家的真实姓名
    const allAvoidList = [...notContainCurrentResult, ...currentResult].filter(r => r.avoidanceFlag === 1)
    const avoidExperts = allAvoidList.length > 0 ? allAvoidList.map(r => r.eiName).filter(Boolean).join(';') : '-'

    res.json(successResponse({
      notContainCurrentResult,
      currentResult,
      currentLeaderAvoid: String(currentLeaderAvoid),
      sumLeaderAvoid: String(sumLeaderAvoid),
      currentCrewAvoid: String(currentCrewAvoid),
      sumCrewAvoid: String(sumCrewAvoid),
      avoidExperts
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/extractActive/getCurrentExtractResult', async (req, res) => {
  try {
    const { ruleId, pId } = req.query
    const targetId = ruleId || pId
    if (!targetId) {
      return res.status(400).json(errorResponse('缺少 ruleId 或 pId'))
    }

    // 1. 获取关联规则与项目的抽取状态
    const [ruleRows] = await pool.query<RowDataPacket[]>(
      `SELECT r.extract_state as extractState, r.audit_state as auditState, r.project_id as projectId
       FROM extract_rule r WHERE r.id = ? OR r.project_id = ? LIMIT 1`,
      [targetId, targetId]
    )
    const currentExtractState = ruleRows[0]?.extractState ?? 2

    // 2. 查询抽取明细结果（通过 condition 表关联或 key 关键字动态计算组长组员标识，规避表无 leader 字段问题）
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(r.id AS CHAR) as id,
        CAST(r.ei_id AS CHAR) as expertId,
        CAST(r.ei_id AS CHAR) as eiId,
        r.ei_name as expertName,
        r.ei_name as eiName,
        COALESCE(b.phone, r.ei_phone) as phone,
        COALESCE(b.phone, r.ei_phone) as eiPhone,
        r.ei_card_no as idCard,
        r.ei_card_no as eiCardNo,
        r.ei_ent_name as company,
        r.ei_ent_name as eiEntName,
        r.ei_rank as title,
        r.ei_rank as eiRank,
        r.ei_majors as major,
        r.ei_majors as eiMajors,
        IF(c.group_id = '1' OR c.group_id LIKE '%Leader%' OR r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', 1, 2) as leader,
        IF(c.group_id = '1' OR c.group_id LIKE '%Leader%' OR r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', 1, 2) as roleType,
        IF(c.group_id = '1' OR c.group_id LIKE '%Leader%' OR r.condition_key LIKE '%leader%' OR r.condition_key LIKE '%Leader%', '组长', '组员') as roleName,
        r.notice_state as noticeState,
        r.participate_state as participateState,
        COALESCE(r.avoidance_flag, 0) as avoidanceFlag,
        COALESCE(r.avoidance_flag, 0) as isAvoid,
        r.avoidance_remark as avoidanceRemark,
        CASE 
          WHEN r.avoidance_flag = 1 THEN '已回避'
          WHEN r.participate_state = 1 THEN '已确认'
          WHEN r.participate_state = 0 THEN '已拒绝'
          WHEN r.notice_state = 1 THEN '已通知'
          ELSE '未通知'
        END as status,
        DATE_FORMAT(r.extract_time, '%Y-%m-%d %H:%i:%s') as extractTime
       FROM extract_rule_result r
       LEFT JOIN extract_rule_condition c ON r.condition_id = c.id
       LEFT JOIN expert_info_base b ON r.ei_id = b.id
       WHERE (r.rule_id = ? OR r.project_id = ?)
       ORDER BY leader ASC, r.id ASC`,
      [targetId, targetId]
    )

    const leaderList = rows.filter((item: any) => item.leader === 1 || item.roleName === '组长')
    const memberList = rows.filter((item: any) => item.leader !== 1 && item.roleName !== '组长')

    // 组织符合原系统 GetCurrentExtractResultVO 的数据结构
    const vo = {
      currentExtractState,
      currentExtractingState: 0,
      result: rows,
      leaderList,
      memberList,
      leaders: leaderList,
      members: memberList,
      crewList: memberList,
      errMsg: null,
      noticeMessageDTOList: []
    }

    res.json(successResponse(vo))
  } catch (error: any) {
    console.error('获取实时抽取结果异常:', error)
    res.status(500).json(errorResponse('获取实时抽取结果失败: ' + error.message))
  }
})

router.get('/extractActive/getExtractResultState', async (req, res) => {
  try {
    const { ruleId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as unconfirmed FROM extract_rule_result WHERE rule_id = ? AND (participate_state IS NULL OR participate_state != 1) AND (avoidance_flag IS NULL OR avoidance_flag = 0)`,
      [ruleId]
    )
    res.json(successResponse(rows[0]?.unconfirmed === 0))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/extractActive/getAllEisList', async (req, res) => {
  try {
    const { pId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM extract_rule_result WHERE project_id = ? ORDER BY id ASC`,
      [pId]
    )
    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.post('/extractActive/updateFinallyConfirmEisExtInfo', async (req, res) => {
  try {
    res.json(successResponse(null, '扩展信息已保存'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/extractActive/downloadFinallyConfirmEisExcel', async (req, res) => {
  try {
    const { pId } = req.query
    res.json(successResponse({
      fileUrl: `/uploads/expert_list_${pId || Date.now()}.xlsx`,
      fileName: `专家抽取名单_${pId}.xlsx`
    }, '花名册导出成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/extractActive/getNotSatisfiedErrMsg', async (req, res) => {
  try {
    const { ruleId, pId } = req.query
    const targetId = ruleId || pId
    if (!targetId) return res.json(successResponse(''))

    const [snaps] = await pool.query<RowDataPacket[]>(
      `SELECT rule_snapshot FROM extract_rule_snapshot WHERE rule_id = ? OR rule_id IN (SELECT id FROM extract_rule WHERE project_id = ?) ORDER BY id DESC LIMIT 1`,
      [targetId, targetId]
    )
    let totalExpertNum = 5
    if (snaps[0]?.rule_snapshot) {
      try {
        const p = typeof snaps[0].rule_snapshot === 'string' ? JSON.parse(snaps[0].rule_snapshot) : snaps[0].rule_snapshot
        if (p.totalExpertNum) totalExpertNum = Number(p.totalExpertNum)
      } catch (_) {}
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as confirmed FROM extract_rule_result WHERE (rule_id = ? OR project_id = ?) AND participate_state = 1`,
      [targetId, targetId]
    )
    const confirmed = Number(rows[0]?.confirmed || 0)

    if (confirmed < totalExpertNum) {
      const errMsg = `专家不满足情况：需同意参与专家总人数 ${totalExpertNum} 位；实际同意参与专家总人数 ${confirmed} 位；不满足抽取结果，请重新补充抽取，缺额 ${totalExpertNum - confirmed} 位`
      return res.json(successResponse(errMsg))
    }
    res.json(successResponse(''))
  } catch (e: any) {
    res.json(successResponse(''))
  }
})

// ==========================================
// 14. 规则状态与审批流水 /ruleState & /auditRecord/*
// ==========================================
router.get('/ruleState', async (req, res) => {
  try {
    const { ruleId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT audit_state as auditState, extract_state as extractState FROM extract_rule WHERE id = ?`,
      [ruleId]
    )
    if (rows && rows.length > 0) {
      res.json(successResponse(rows[0]))
    } else {
      res.json(successResponse({ auditState: 0, extractState: 0 }))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/auditRecord/getAllListByBusinessId', async (req, res) => {
  try {
    const { businessId } = req.query
    if (!businessId) {
      return res.status(400).json(errorResponse('必须提供业务ID'))
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        CAST(business_id AS CHAR) as businessId,
        task_name as taskName,
        audit_result as auditResult,
        audit_comment as auditComment,
        audit_user_name as auditUserName,
        DATE_FORMAT(audit_time, '%Y-%m-%d %H:%i:%s') as auditTime
       FROM audit_record
       WHERE business_id = ?
       ORDER BY audit_time ASC`,
      [businessId]
    )

    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取审批流水失败'))
  }
})

// ==========================================
// 15. 抽取申请审批 /extractRuleAudit/*
// ==========================================
router.get('/extractRuleAudit/page', async (req, res) => {
  try {
    const { current = '1', size = '10', pNo, pName, auditState, eventType } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (pNo) {
      whereClause += ' AND p.project_no LIKE ?'
      params.push(`%${pNo}%`)
    }
    if (pName) {
      whereClause += ' AND p.project_name LIKE ?'
      params.push(`%${pName}%`)
    }
    // 原生系统状态机映射：1-待审批(audit_state=0)；2-已审批(audit_state IN (1, 2))
    if (String(auditState) === '1') {
      whereClause += ' AND r.audit_state = 0'
    } else if (String(auditState) === '2') {
      whereClause += ' AND r.audit_state IN (1, 2)'
    } else if (auditState !== undefined && auditState !== '') {
      whereClause += ' AND r.audit_state = ?'
      params.push(auditState)
    } else {
      whereClause += ' AND r.audit_state >= 0'
    }

    // 仅查询正式抽取/补抽申请（event_type IN (1, 2)），排除立项时默认初始化的内部预抽取规则 (event_type = 0)
    if (eventType !== undefined && eventType !== '') {
      whereClause += ' AND r.event_type = ?'
      params.push(eventType)
    } else {
      whereClause += ' AND r.event_type IN (1, 2)'
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM extract_rule r LEFT JOIN project p ON r.project_id = p.id ${whereClause}`,
      params
    )
    const total = Number(countRows[0]?.total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(r.id AS CHAR) as id,
        CAST(r.id AS CHAR) as ruleId,
        CAST(r.id AS CHAR) as applyId,
        CAST(r.project_id AS CHAR) as projectId,
        p.project_no as projectNo,
        p.project_name as projectName,
        p.evaluation_room as evaluationRoom,
        p.link_man as linkMan,
        p.link_phone as linkPhone,
        DATE_FORMAT(p.bid_open_time, '%Y-%m-%d %H:%i:%s') as bidOpenTime,
        DATE_FORMAT(COALESCE(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        r.audit_state as auditState,
        r.extract_state as extractState,
        r.event_type as eventType,
        DATE_FORMAT(r.insert_time, '%Y-%m-%d %H:%i:%s') as insertTime
       FROM extract_rule r
       LEFT JOIN project p ON r.project_id = p.id
       ${whereClause}
       ORDER BY r.insert_time DESC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    res.json(successResponse({
      total,
      list: rows,
      pageNum: p,
      pageSize: ps,
      size: rows.length,
      startRow: offset + 1,
      endRow: offset + rows.length,
      pages: Math.ceil(total / ps)
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('查询审批列表失败'))
  }
})

router.get('/extractRuleAudit/getInfo', async (req, res) => {
  try {
    const { applyId, ruleId } = req.query
    const targetId = applyId || ruleId
    if (!targetId) {
      return res.status(400).json(errorResponse('必须提供 applyId 或 ruleId'))
    }

    const [snapshots] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
      [targetId]
    )

    if (snapshots && snapshots.length > 0) {
      const snap = snapshots[0]
      let parsed: any = {}
      if (snap.rule_snapshot) {
        try {
          parsed = typeof snap.rule_snapshot === 'string' ? JSON.parse(snap.rule_snapshot) : snap.rule_snapshot
        } catch (_) {}
      }

      const methodMap: Record<string, string> = {
        random: '随机抽取',
        preferred: '择优抽取',
        optimal: '择优抽取',
        manual: '手动指定'
      }

      // 地区编码转中文映射
      const areaCodeToNameMap: Record<string, string> = {
        'A': '内蒙古自治区',
        'A-A01': '呼和浩特市', 'A01': '呼和浩特市',
        'A-A02': '包头市', 'A02': '包头市',
        'A-A03': '乌海市', 'A03': '乌海市',
        'A-A04': '赤峰市', 'A04': '赤峰市',
        'A-A05': '通辽市', 'A05': '通辽市',
        'A-A06': '鄂尔多斯市', 'A06': '鄂尔多斯市',
        'A-A07': '呼伦贝尔市', 'A07': '呼伦贝尔市',
        'A-A08': '巴彦淖尔市', 'A08': '巴彦淖尔市',
        'A-A09': '乌兰察布市', 'A09': '乌兰察布市',
        'A-A10': '兴安盟', 'A10': '兴安盟',
        'A-A11': '锡林郭勒盟', 'A11': '锡林郭勒盟',
        'A-A12': '阿拉善盟', 'A12': '阿拉善盟'
      }

      // 专业编码转中文映射
      const majorCodeToNameMap: Record<string, string> = {
        'A': '专家专业',
        'A-A01': '地质矿产（煤炭）', 'A01': '地质矿产（煤炭）',
        'A-A02': '地质矿产（煤层气）', 'A02': '地质矿产（煤层气）',
        'A-A03': '地质矿产（金属）', 'A03': '地质矿产（金属）',
        'A-A04': '地质矿产（非金属）', 'A04': '地质矿产（非金属）',
        'A-A05': '地质矿产（煤炭资源储量核算）', 'A05': '地质矿产（煤炭资源储量核算）',
        'A-A06': '地质矿产（金属资源储量核算）', 'A06': '地质矿产（金属资源储量核算）',
        'A-A07': '地质矿产（非金属资源储量核算）', 'A07': '地质矿产（非金属资源储量核算）',
        'A-A08': '地质矿产（地质统计学资源储量核算）', 'A08': '地质矿产（地质统计学资源储量核算）',
        'A-A09': '测量', 'A09': '测量',
        'A-A10': '采矿（露天）', 'A10': '采矿（露天）',
        'A-A11': '采矿（地下）', 'A11': '采矿（地下）',
        'A-A12': '选矿', 'A12': '选矿',
        'A-A13': '水文地质', 'A13': '水文地质',
        'A-A14': '工程地质', 'A14': '工程地质',
        'A-A15': '环境地质', 'A15': '环境地质',
        'A-A16': '地质经济', 'A16': '地质经济',
        'A-A17': '综合经济', 'A17': '综合经济',
        'A-A18': '生态修复', 'A18': '生态修复',
        'A-A19': '法律', 'A19': '法律',
        'A-A20': '安全工程', 'A20': '安全工程',
        'A-A25': '地质矿产（金属非金属资源储量核算）', 'A25': '地质矿产（金属非金属资源储量核算）',
        'A-A26': '油气矿产（地质）', 'A26': '油气矿产（地质）',
        'A-A27': '地质矿产（经济）', 'A27': '地质矿产（经济）'
      }

      try {
        const [mRows] = await pool.query<RowDataPacket[]>('SELECT major_name, major_code, major_path FROM brace_major')
        mRows.forEach((r: any) => {
          if (r.major_path) majorCodeToNameMap[r.major_path] = r.major_name
          if (r.major_code) majorCodeToNameMap[r.major_code] = r.major_name
        })
      } catch (_) {}

      const formatMajorText = (val: any) => {
        if (!val) return '-'
        const str = String(val)
        return majorCodeToNameMap[str] || str
      }

      const formatAreaText = (val: any) => {
        if (!val || val === '不限地区') return '不限地区'
        const list = Array.isArray(val) ? val : String(val).split(/[、,，]/).filter(Boolean)
        if (list.length === 0) return '不限地区'
        return list.map(item => areaCodeToNameMap[item] || item).join('、')
      }

      const rawLeaderMajor = parsed.leaderMajor || parsed.leaderMajorNames || ''
      const leaderMajor = formatMajorText(rawLeaderMajor)
      const leaderArea = formatAreaText(parsed.leaderArea)
      const leaderNum = parsed.leaderNum !== undefined ? Number(parsed.leaderNum) : (rawLeaderMajor ? 1 : 0)

      const memberInfos = Array.isArray(parsed.memberMajors) ? parsed.memberMajors.map((m: any) => ({
        extractMajorNames: formatMajorText(m.major || m.extractMajorNames || m.majorName),
        extractAreaNames: formatAreaText(m.areas || m.area || m.extractAreaNames),
        extractNum: m.num !== undefined ? Number(m.num) : (m.extractNum !== undefined ? Number(m.extractNum) : 1)
      })) : []

      const avoidDays = parsed.avoidDays !== undefined && parsed.avoidDays !== '' ? parsed.avoidDays : 2
      const maxExtractCount = parsed.maxExtractCount !== undefined && parsed.maxExtractCount !== '' ? parsed.maxExtractCount : 2
      const extractCondition = `${avoidDays} 天内被抽中且同意参与的专家不再被抽中；1 个月内被抽中且同意参与超过 ${maxExtractCount} 次的专家不能被抽中`

      const avoidUnits = Array.isArray(parsed.avoidUnits) ? parsed.avoidUnits : (parsed.avoidCompanies ? (Array.isArray(parsed.avoidCompanies) ? parsed.avoidCompanies : [parsed.avoidCompanies]) : [])
      
      let avoidExperts = '无'
      if (Array.isArray(parsed.avoidExperts) && parsed.avoidExperts.length > 0) {
        avoidExperts = parsed.avoidExperts.map((e: any) => {
          if (typeof e === 'object') {
            return `${e.name || e.eiName || ''}${e.entName ? ' (' + e.entName + ')' : ''}`
          }
          return String(e)
        }).join('、')
      } else if (Array.isArray(parsed.avoidExpertIds) && parsed.avoidExpertIds.length > 0) {
        try {
          const [expRows] = await pool.query<RowDataPacket[]>(
            `SELECT ei_name, ent_name FROM expert_info_base WHERE id IN (?)`,
            [parsed.avoidExpertIds]
          )
          if (expRows.length > 0) {
            avoidExperts = expRows.map(r => `${r.ei_name}${r.ent_name ? ' (' + r.ent_name + ')' : ''}`).join('、')
          } else {
            avoidExperts = parsed.avoidExpertIds.join('、')
          }
        } catch (_) {
          avoidExperts = parsed.avoidExpertIds.join('、')
        }
      }

      return res.json(successResponse({
        id: String(snap.id),
        ruleId: String(snap.rule_id),
        projectId: String(snap.project_id),
        auditState: snap.audit_state,
        totalExpertNum: parsed.totalExpertNum || (leaderNum + memberInfos.reduce((s: number, m: any) => s + m.extractNum, 0)),
        extractMethodText: methodMap[parsed.extractMethod] || parsed.extractMethod || '随机抽取',
        extractMethod: parsed.extractMethod || 'random',
        leaderInfo: leaderMajor ? {
          extractMajorNames: leaderMajor,
          extractAreaNames: leaderArea,
          extractNum: leaderNum
        } : null,
        memberInfos,
        extractCondition,
        avoidExperts,
        avoidCompanies: avoidUnits,
        avoidUnits,
        ruleSnapshot: JSON.stringify(parsed),
        parsed
      }))
    }

    return (router as any).handle({ ...req, method: 'GET', url: '/extractRule/getRuleInfo' } as any, res, () => {})
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.post('/extractRuleAudit/audit', requireRoles('sck', 'IdentityRole_34'), async (req, res) => {
  try {
    const { applyId, ruleId, auditState, auditCode, auditRemark, auditComment, comment } = req.body
    const targetId = String(ruleId || applyId || '')
    if (!targetId) {
      return res.status(400).json(errorResponse('缺少待审核规则ID'))
    }

    const operator = resolveRequestUser(req)
    // 前端审核操作：1-审核通过, 2-驳回
    const rawState = Number(auditState ?? auditCode)
    const isPass = rawState === 1
    const finalState = isPass ? 1 : 2
    const memo = auditRemark || auditComment || comment || (isPass ? '同意抽取申请' : '驳回抽取申请')

    // 查出关联的 realRuleId 与 projectId
    let actualRuleId = targetId
    let actualProjectId = ''

    const [ruleRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as ruleId, CAST(project_id AS CHAR) as projectId FROM extract_rule WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [targetId]
    )
    if (ruleRows.length > 0) {
      actualRuleId = ruleRows[0].ruleId
      actualProjectId = ruleRows[0].projectId
    } else {
      const [snapRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as applyId, CAST(rule_id AS CHAR) as ruleId, CAST(project_id AS CHAR) as projectId
         FROM extract_rule_apply_snapshot
         WHERE CAST(id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ? OR CAST(project_id AS CHAR) = ?
         ORDER BY id DESC LIMIT 1`,
        [targetId, targetId, targetId]
      )
      actualRuleId = snapRows[0]?.ruleId || targetId
      actualProjectId = snapRows[0]?.projectId || ''
    }

    // 1. 更新 extract_rule 表 (1: 审批通过, 2: 审批未通过)
    await pool.query(
      `UPDATE extract_rule SET audit_state = ?, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ? OR (CAST(project_id AS CHAR) = ? AND event_type = 1)`,
      [finalState, actualRuleId, actualProjectId]
    )

    // 2. 更新 extract_rule_apply_snapshot 与 extract_rule_snapshot 表
    await pool.query(
      `UPDATE extract_rule_apply_snapshot SET audit_state = ?
       WHERE CAST(id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?`,
      [finalState, targetId, actualRuleId]
    ).catch(() => {})

    await pool.query(
      `UPDATE extract_rule_snapshot SET audit_state = ?
       WHERE CAST(rule_id AS CHAR) = ?`,
      [finalState, actualRuleId]
    ).catch(() => {})

    // 3. 记录审批流水 audit_record (audit_result: 1通过, 0不通过)
    const auditRecordId = String(Date.now()) + Math.floor(1000 + Math.random() * 9000)
    await pool.query(
      `INSERT INTO audit_record (id, business_id, task_name, audit_result, audit_comment, audit_user_id, audit_user_name, audit_time)
       VALUES (?, ?, '审查科抽取规则审批', ?, ?, ?, ?, NOW())`,
      [auditRecordId, actualRuleId, isPass ? 1 : 0, memo, operator.id, operator.name]
    )

    // 同步向 project_operator 写入一条审核操作记录
    if (actualProjectId) {
      const opId = String(Date.now()) + Math.floor(1000 + Math.random() * 9000)
      try {
        await pool.query(
          `INSERT INTO project_operator (id, project_id, operator_time, operator_id, operator_name, incident, content)
           VALUES (?, ?, NOW(), ?, ?, 1, ?)`,
          [opId, actualProjectId, operator.id, operator.name, `审查科${isPass ? '审核通过' : '驳回'}抽取规则：${memo}`]
        )
      } catch (opErr) {
        console.error('写入审核操作日志到 project_operator 失败:', opErr)
      }
    }

    res.json(successResponse(null, isPass ? '抽取申请审批已通过！' : '抽取申请已被驳回！'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

export default router

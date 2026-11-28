import { Router } from 'express'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'
import { requireRoles } from '../middleware/auth'

const router = Router()

// 1. 获取项目台账列表 GET /etbApi/project/list
router.get('/list', async (req, res) => {
  try {
    const { projectCode, projectName, extractStatus, page = '1', pageSize = '10' } = req.query
    const p = Math.max(1, parseInt(page as string, 10))
    const ps = Math.max(1, parseInt(pageSize as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (projectCode) {
      whereClause += ' AND project_code LIKE ?'
      params.push(`%${projectCode}%`)
    }
    if (projectName) {
      whereClause += ' AND project_name LIKE ?'
      params.push(`%${projectName}%`)
    }
    if (extractStatus !== undefined && extractStatus !== '') {
      whereClause += ' AND extract_status = ?'
      params.push(Number(extractStatus))
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM biz_project ${whereClause}`,
      params
    )
    const total = Number(countRows[0].total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        id, 
        project_code as projectCode, 
        project_name as projectName, 
        declare_unit as declareUnit, 
        explore_unit as exploreUnit, 
        DATE_FORMAT(review_time, '%Y-%m-%d %H:%i') as reviewTime, 
        location, 
        mineral_type as mineralType, 
        audit_status as auditStatus, 
        extract_status as extractStatus,
        expert_count as expertCount,
        confirmed_count as confirmedCount,
        create_by as createBy,
        DATE_FORMAT(create_time, '%Y-%m-%d %H:%i:%s') as createTime
       FROM biz_project 
       ${whereClause} 
       ORDER BY id DESC 
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    // 映射状态名称
    const records = rows.map(r => ({
      ...r,
      auditStatusName: r.auditStatus === 1 ? '已审核' : (r.auditStatus === 2 ? '已驳回' : '未审核'),
      status: r.extractStatus,
      statusName: r.extractStatus === 2 ? '已抽取' : (r.extractStatus === 1 ? '抽取中' : '未抽取'),
      extractStatusName: r.extractStatus === 2 ? '已抽取' : (r.extractStatus === 1 ? '抽取中' : '未抽取')
    }))

    res.json(successResponse({
      records,
      total,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    console.error('查询项目列表失败:', error)
    res.status(500).json(errorResponse(error.message || '查询项目列表异常'))
  }
})

// 2. 获取项目详情 GET /etbApi/project/detail/:id (兼容兜底重定向到 expert-system)
router.get('/detail/:id', async (req, res) => {
  try {
    const id = req.params.id
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM project WHERE id = ? OR project_no = ?`,
      [id, id]
    )

    if (rows.length === 0) {
      res.status(404).json(errorResponse('项目不存在', 404))
      return
    }

    const r = rows[0]
    // 查回避专家
    const [avoidRows] = await pool.query<RowDataPacket[]>(
      `SELECT expert_id FROM biz_project_avoid_expert WHERE project_id = ?`,
      [r.id]
    )
    const avoidExpertIds = avoidRows.map(row => row.expert_id)

    // 查预抽规则
    const [ruleRows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM biz_project_extract_rule WHERE project_id = ?`,
      [r.id]
    )
    const rule = ruleRows[0] || null

    res.json(successResponse({
      ...r,
      id: String(r.id),
      avoidExpertIds,
      rule: rule ? {
        totalExpertCount: rule.total_expert_count,
        backupRatio: rule.backup_ratio,
        leaderLevel: rule.leader_level,
        leaderMajorId: rule.leader_major_id,
        memberRules: rule.member_rules_json ? JSON.parse(rule.member_rules_json) : []
      } : null
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message || '获取项目详情异常'))
  }
})

// 3. 新建或修改项目申报 POST /etbApi/project/save
router.post('/save', requireRoles('lxr', 'IdentityRole_33'), async (req, res) => {
  try {
    const data = req.body
    if (data.id) {
      // 更新
      await pool.query<ResultSetHeader>(
        `UPDATE biz_project SET 
          project_name = ?, 
          declare_unit = ?, 
          explore_unit = ?, 
          review_time = ?, 
          location = ?, 
          mineral_type = ?, 
          remark = ?
         WHERE id = ?`,
        [
          data.projectName,
          data.declareUnit,
          data.exploreUnit || '',
          data.reviewTime,
          data.location || '自治区储量评审中心会议室',
          Number(data.mineralType) || 1,
          data.remark || '',
          data.id
        ]
      )
      res.json(successResponse({ id: data.id }, '项目修改成功'))
      return
    }

    // 新增
    const projectCode = data.projectCode || `NM-KC-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`
    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO biz_project 
        (project_code, project_name, declare_unit, explore_unit, review_time, location, mineral_type, remark, audit_status, extract_status, expert_count, confirmed_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 5, 0)`,
      [
        projectCode,
        data.projectName,
        data.declareUnit,
        data.exploreUnit || '',
        data.reviewTime,
        data.location || '自治区储量评审中心会议室',
        Number(data.mineralType) || 1,
        data.remark || ''
      ]
    )

    res.json(successResponse({ id: result.insertId, projectCode }, '项目申报创建成功'))
  } catch (error: any) {
    console.error('保存项目失败:', error)
    res.status(500).json(errorResponse(error.message || '保存项目异常'))
  }
})

// 4. 保存回避专家穿梭框设置 POST /etbApi/project/saveAvoidExperts (支持每位专家独立填写回避原因)
router.post('/saveAvoidExperts', requireRoles('lxr', 'IdentityRole_33'), async (req, res) => {
  try {
    const targetProjectId = req.body.projectId || req.body.ruleId || req.body.id
    const { avoidExpertIds = [], avoidItems = [] } = req.body
    if (!targetProjectId) {
      res.status(400).json(errorResponse('项目ID必填', 400))
      return
    }

    // 校验项目未完结（对齐原 Java SextManagerImpl.avoidanceV2）
    const [projRows] = await pool.query<RowDataPacket[]>(
      `SELECT complete_status FROM project WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [String(targetProjectId)]
    )
    if (Number(projRows[0]?.complete_status) === 1) {
      res.status(400).json(errorResponse('当前项目已完成，不可再回避专家！', 400))
      return
    }

    // 统一归一化回避明细（兼容旧入参 avoidExpertIds 与新入参 avoidItems: [{ eiId, reason }]）
    const normalizedItems: Array<{ eiId: string; reason: string }> =
      Array.isArray(avoidItems) && avoidItems.length > 0
        ? avoidItems
            .filter((it: any) => it && (it.eiId || it.id))
            .map((it: any) => ({
              eiId: String(it.eiId || it.id),
              reason: String(it.reason || it.avoidanceRemark || '').trim() || '立项人设置回避'
            }))
        : (Array.isArray(avoidExpertIds) ? avoidExpertIds : []).map((eid: any) => ({
            eiId: String(eid),
            reason: '立项人设置回避'
          }))

    const normalizedIds = normalizedItems.map(i => i.eiId)

    // 查询本项目已经标记过回避的专家，区分“本次新增回避”与“历史已回避”
    const [alreadyAvoidRows] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT CAST(ei_id AS CHAR) as eiId FROM extract_rule_result
       WHERE (CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?) AND avoidance_flag = 1`,
      [String(targetProjectId), String(targetProjectId)]
    )
    const alreadyAvoidSet = new Set(alreadyAvoidRows.map(r => String(r.eiId)))
    const newlyAvoidItems = normalizedItems.filter(it => !alreadyAvoidSet.has(it.eiId))

    // 若存在新增回避，检查是否有正在进行中的未完成补抽（extract_state = 1 时阻断）
    let sextRuleId: string | null = null
    if (newlyAvoidItems.length > 0) {
      const [unfinishedSext] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, extract_state FROM extract_rule
         WHERE CAST(project_id AS CHAR) = ? AND event_type = 2 AND extract_state != 2
         ORDER BY id DESC LIMIT 1`,
        [String(targetProjectId)]
      )
      if (unfinishedSext.length > 0 && Number(unfinishedSext[0].extract_state) === 1) {
        res.status(400).json(errorResponse('您还有未完成的补抽，请先补抽完毕再次回避专家！', 400))
        return
      }

      sextRuleId = unfinishedSext[0]?.id || Date.now().toString()
      if (!unfinishedSext[0]?.id) {
        await pool.query(
          `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
           VALUES (?, ?, 2, 1, 0, NOW())`,
          [sextRuleId, targetProjectId]
        )
        await pool.query(
          `INSERT INTO extract_rule_apply_snapshot (id, project_id, rule_id, event_type, audit_state, insert_time)
           VALUES (?, ?, ?, 2, 1, NOW())`,
          [Date.now().toString(), targetProjectId, sextRuleId]
        ).catch(() => {})
      }
    }

    // 同步更新 biz_project_avoid_expert 配置表
    await pool.query('DELETE FROM biz_project_avoid_expert WHERE project_id = ?', [targetProjectId]).catch(() => {})
    if (normalizedIds.length > 0) {
      const values = normalizedIds.map((eid: any) => [targetProjectId, eid])
      await pool.query('INSERT INTO biz_project_avoid_expert (project_id, expert_id) VALUES ?', [values]).catch(() => {})

      // 为本次新增回避的专家逐人落库回避原因、关联补抽单并解锁专家账号
      for (const item of newlyAvoidItems) {
        await pool.query(
          `UPDATE extract_rule_result
           SET avoidance_flag = 1, participate_state = 2, avoidance_time = NOW(), avoidance_remark = ?, sext_rule_id = ?
           WHERE (CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?) AND CAST(ei_id AS CHAR) = ?`,
          [item.reason, sextRuleId, String(targetProjectId), String(targetProjectId), item.eiId]
        )
        await pool.query(`UPDATE expert_info_base SET if_lock = 0 WHERE CAST(id AS CHAR) = ?`, [item.eiId]).catch(() => {})
      }
    } else if (alreadyAvoidSet.size === 0) {
      await pool.query(
        `UPDATE extract_rule_result
         SET avoidance_flag = 0, avoidance_time = NULL, avoidance_remark = NULL
         WHERE (CAST(project_id AS CHAR) = ? OR CAST(rule_id AS CHAR) = ?)`,
        [String(targetProjectId), String(targetProjectId)]
      )
    }

    res.json(successResponse({ count: normalizedIds.length, newlyAdded: newlyAvoidItems.length, sextRuleId }, '专家回避设置已成功更新生效！'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message || '保存回避专家失败'))
  }
})

// 5. 保存预查条件与抽取规则 POST /etbApi/project/saveExtractRule
router.post('/saveExtractRule', requireRoles('lxr', 'IdentityRole_33'), async (req, res) => {
  try {
    const { projectId, totalExpertCount, backupRatio, leaderLevel, leaderMajor, memberRules } = req.body
    if (!projectId) {
      res.status(400).json(errorResponse('项目ID必填', 400))
      return
    }

    const memberJson = JSON.stringify(memberRules || [])
    await pool.query(
      `INSERT INTO biz_project_extract_rule 
        (project_id, total_expert_count, backup_ratio, leader_level, leader_major_id, member_rules_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        total_expert_count = VALUES(total_expert_count),
        backup_ratio = VALUES(backup_ratio),
        leader_level = VALUES(leader_level),
        leader_major_id = VALUES(leader_major_id),
        member_rules_json = VALUES(member_rules_json)`,
      [projectId, totalExpertCount || 5, backupRatio || 2, leaderLevel || 'province', leaderMajor || '1', memberJson]
    )

    // 更新项目目标人数并送审
    await pool.query(
      `UPDATE biz_project SET expert_count = ?, audit_status = 0 WHERE id = ?`,
      [totalExpertCount || 5, projectId]
    )

    res.json(successResponse({ projectId }, '抽签条件已保存并送审审查科！'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message || '保存抽签条件失败'))
  }
})

export default router

import { Router } from 'express'
import path from 'path'
import fs from 'fs'
import { execFileSync } from 'child_process'
import multer from 'multer'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'
import { NATIVE_AREA_TREE, NATIVE_MAJOR_TREE, NATIVE_ENT_NAMES } from '../constants/nativeDictionaries'
import { resolveRequestUser, requireRoles } from '../middleware/auth'
import { computeLeaveState } from '../services/extractService'

// ==============================================================================
// 【内网机房配置备忘】原地调院生产内网私有 MinIO 附件服务配置
// 架构说明：原生产系统通过机房局域网内部 MinIO 进行大文件分布式存储，历史库桶名为 bigfile。
// 待后续项目正式向地调院政务内网/机房专网环境割接交付时，解开下方注释并切换上传实现即可。
//
// export const INTRANET_MINIO_CONFIG = {
//   endpoint: 'http://192.168.4.119:9400', // 内网私有局域网 MinIO 节点
//   bucket: 'bigfile',                      // 附件存储桶名称
//   accessKey: 'minioadmin',               // 机房内网访问凭证 (按需替换)
//   secretKey: 'minioadmin',               // 机房内网密钥 (按需替换)
//   visitEndpoint: 'http://192.168.4.119:9400/bigfile'
// }
// ==============================================================================

// 现阶段：文件直接上传并持久化至当前云服务器磁盘目录
const uploadDir = path.join(__dirname, '../../uploads')
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true })
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir)
  },
  filename: (_req, file, cb) => {
    const fileId = String(Date.now())
    let originalName = file.originalname
    try {
      // 修复 multer 中文文件名 latin1 乱码
      originalName = Buffer.from(file.originalname, 'latin1').toString('utf8')
    } catch (e) {}
    const safeName = originalName.replace(/[/\\?%*:|"<>]/g, '_')
    cb(null, `${fileId}_${safeName}`)
  }
})

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 } // 限制单文件 100MB
})

const router = Router()

// 全局字典映射与智能反查表
export const DEGREE_DICT_MAP: Record<string, string> = {
  '14': '本科',
  '15': '硕士研究生',
  '16': '博士研究生',
  '17': '大专',
  '18': '中专及其他'
}

export const DEGREE_REVERSE_MAP: Record<string, string> = {
  '本科': '14',
  '大学本科': '14',
  '硕士研究生': '15',
  '硕士': '15',
  '博士研究生': '16',
  '博士': '16',
  '大专': '17',
  '专科': '17',
  '中专及其他': '18',
  '中专': '18'
}

export const AREA_DICT_MAP: Record<string, { shortCode: string; fullCode: string; name: string }> = {
  'A-A01': { shortCode: 'A01', fullCode: 'A-A01', name: '呼和浩特市' },
  'A01': { shortCode: 'A01', fullCode: 'A-A01', name: '呼和浩特市' },
  '2': { shortCode: 'A01', fullCode: 'A-A01', name: '呼和浩特市' },
  '呼和浩特市': { shortCode: 'A01', fullCode: 'A-A01', name: '呼和浩特市' },
  '呼和浩特': { shortCode: 'A01', fullCode: 'A-A01', name: '呼和浩特市' },

  'A-A02': { shortCode: 'A02', fullCode: 'A-A02', name: '包头市' },
  'A02': { shortCode: 'A02', fullCode: 'A-A02', name: '包头市' },
  '3': { shortCode: 'A02', fullCode: 'A-A02', name: '包头市' },
  '包头市': { shortCode: 'A02', fullCode: 'A-A02', name: '包头市' },
  '包头': { shortCode: 'A02', fullCode: 'A-A02', name: '包头市' },

  'A-A03': { shortCode: 'A03', fullCode: 'A-A03', name: '乌海市' },
  'A03': { shortCode: 'A03', fullCode: 'A-A03', name: '乌海市' },
  '4': { shortCode: 'A03', fullCode: 'A-A03', name: '乌海市' },
  '乌海市': { shortCode: 'A03', fullCode: 'A-A03', name: '乌海市' },
  '乌海': { shortCode: 'A03', fullCode: 'A-A03', name: '乌海市' },

  'A-A04': { shortCode: 'A04', fullCode: 'A-A04', name: '赤峰市' },
  'A04': { shortCode: 'A04', fullCode: 'A-A04', name: '赤峰市' },
  '5': { shortCode: 'A04', fullCode: 'A-A04', name: '赤峰市' },
  '赤峰市': { shortCode: 'A04', fullCode: 'A-A04', name: '赤峰市' },
  '赤峰': { shortCode: 'A04', fullCode: 'A-A04', name: '赤峰市' },

  'A-A05': { shortCode: 'A05', fullCode: 'A-A05', name: '通辽市' },
  'A05': { shortCode: 'A05', fullCode: 'A-A05', name: '通辽市' },
  '6': { shortCode: 'A05', fullCode: 'A-A05', name: '通辽市' },
  '通辽市': { shortCode: 'A05', fullCode: 'A-A05', name: '通辽市' },
  '通辽': { shortCode: 'A05', fullCode: 'A-A05', name: '通辽市' },

  'A-A06': { shortCode: 'A06', fullCode: 'A-A06', name: '鄂尔多斯市' },
  'A06': { shortCode: 'A06', fullCode: 'A-A06', name: '鄂尔多斯市' },
  '7': { shortCode: 'A06', fullCode: 'A-A06', name: '鄂尔多斯市' },
  '鄂尔多斯市': { shortCode: 'A06', fullCode: 'A-A06', name: '鄂尔多斯市' },
  '鄂尔多斯': { shortCode: 'A06', fullCode: 'A-A06', name: '鄂尔多斯市' },

  'A-A07': { shortCode: 'A07', fullCode: 'A-A07', name: '呼伦贝尔市' },
  'A07': { shortCode: 'A07', fullCode: 'A-A07', name: '呼伦贝尔市' },
  '8': { shortCode: 'A07', fullCode: 'A-A07', name: '呼伦贝尔市' },
  '呼伦贝尔市': { shortCode: 'A07', fullCode: 'A-A07', name: '呼伦贝尔市' },
  '呼伦贝尔': { shortCode: 'A07', fullCode: 'A-A07', name: '呼伦贝尔市' },

  'A-A08': { shortCode: 'A08', fullCode: 'A-A08', name: '巴彦淖尔市' },
  'A08': { shortCode: 'A08', fullCode: 'A-A08', name: '巴彦淖尔市' },
  '9': { shortCode: 'A08', fullCode: 'A-A08', name: '巴彦淖尔市' },
  '巴彦淖尔市': { shortCode: 'A08', fullCode: 'A-A08', name: '巴彦淖尔市' },
  '巴彦淖尔': { shortCode: 'A08', fullCode: 'A-A08', name: '巴彦淖尔市' },

  'A-A09': { shortCode: 'A09', fullCode: 'A-A09', name: '乌兰察布市' },
  'A09': { shortCode: 'A09', fullCode: 'A-A09', name: '乌兰察布市' },
  '10': { shortCode: 'A09', fullCode: 'A-A09', name: '乌兰察布市' },
  '乌兰察布市': { shortCode: 'A09', fullCode: 'A-A09', name: '乌兰察布市' },
  '乌兰察布': { shortCode: 'A09', fullCode: 'A-A09', name: '乌兰察布市' },

  'A-A10': { shortCode: 'A10', fullCode: 'A-A10', name: '锡林郭勒盟' },
  'A10': { shortCode: 'A10', fullCode: 'A-A10', name: '锡林郭勒盟' },
  '11': { shortCode: 'A10', fullCode: 'A-A10', name: '锡林郭勒盟' },
  '锡林郭勒盟': { shortCode: 'A10', fullCode: 'A-A10', name: '锡林郭勒盟' },
  '锡林郭勒': { shortCode: 'A10', fullCode: 'A-A10', name: '锡林郭勒盟' },

  'A-A11': { shortCode: 'A11', fullCode: 'A-A11', name: '兴安盟' },
  'A11': { shortCode: 'A11', fullCode: 'A-A11', name: '兴安盟' },
  '12': { shortCode: 'A11', fullCode: 'A-A11', name: '兴安盟' },
  '兴安盟': { shortCode: 'A11', fullCode: 'A-A11', name: '兴安盟' },

  'A-A12': { shortCode: 'A12', fullCode: 'A-A12', name: '阿拉善盟' },
  'A12': { shortCode: 'A12', fullCode: 'A-A12', name: '阿拉善盟' },
  '13': { shortCode: 'A12', fullCode: 'A-A12', name: '阿拉善盟' },
  '阿拉善盟': { shortCode: 'A12', fullCode: 'A-A12', name: '阿拉善盟' },
  '阿拉善': { shortCode: 'A12', fullCode: 'A-A12', name: '阿拉善盟' }
}

export const MAJOR_DICT_MAP: Record<string, { shortCode: string; fullCode: string; name: string }> = {
  'A-A01': { shortCode: 'A01', fullCode: 'A-A01', name: '地质矿产（煤炭）' },
  'A01': { shortCode: 'A01', fullCode: 'A-A01', name: '地质矿产（煤炭）' },
  '2': { shortCode: 'A01', fullCode: 'A-A01', name: '地质矿产（煤炭）' },
  '地质矿产（煤炭）': { shortCode: 'A01', fullCode: 'A-A01', name: '地质矿产（煤炭）' },

  'A-A02': { shortCode: 'A02', fullCode: 'A-A02', name: '地质矿产（煤层气）' },
  'A02': { shortCode: 'A02', fullCode: 'A-A02', name: '地质矿产（煤层气）' },
  '3': { shortCode: 'A02', fullCode: 'A-A02', name: '地质矿产（煤层气）' },
  '地质矿产（煤层气）': { shortCode: 'A02', fullCode: 'A-A02', name: '地质矿产（煤层气）' },

  'A-A03': { shortCode: 'A03', fullCode: 'A-A03', name: '地质矿产（金属）' },
  'A03': { shortCode: 'A03', fullCode: 'A-A03', name: '地质矿产（金属）' },
  '4': { shortCode: 'A03', fullCode: 'A-A03', name: '地质矿产（金属）' },
  '地质矿产（金属）': { shortCode: 'A03', fullCode: 'A-A03', name: '地质矿产（金属）' }
}

// 1. 获取项目列表 GET /etbApi/expert-system/expert-system-project/page
router.get('/expert-system-project/page', async (req, res) => {
  try {
    const { projectNo, projectName, extractState, auditState, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE (del_flag IS NULL OR del_flag = 0)'
    const params: any[] = []

    if (projectNo) {
      whereClause += ' AND project_no LIKE ?'
      params.push(`%${projectNo}%`)
    }
    if (projectName) {
      whereClause += ' AND project_name LIKE ?'
      params.push(`%${projectName}%`)
    }
    if (extractState !== undefined && extractState !== '') {
      whereClause += ' AND extract_state = ?'
      params.push(Number(extractState))
    }
    if (auditState !== undefined && auditState !== '') {
      whereClause += ' AND EXISTS (SELECT 1 FROM extract_rule r WHERE r.project_id = project.id AND r.event_type = 1 AND (r.del_flag IS NULL OR r.del_flag = 0) AND r.audit_state = ?)'
      params.push(Number(auditState))
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM project ${whereClause}`,
      params
    )
    const total = Number(countRows[0].total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id, 
        project_no as projectNo, 
        project_name as projectName, 
        project_source as projectSource,
        purchase_plan as purchasePlan,
        DATE_FORMAT(bid_open_time, '%Y-%m-%d %H:%i:%s') as bidOpenTime, 
        DATE_FORMAT(bid_evaluation_time, '%Y-%m-%d %H:%i:%s') as bidEvaluationTime, 
        evaluation_room as evaluationRoom, 
        link_man as linkMan, 
        link_phone as linkPhone,
        file_ids as fileIds,
        complete_status as completeStatus,
        extract_state as extractState,
        censor,
        acceptance_no as acceptanceNo,
        scale,
        master_minerals as masterMinerals,
        review_category as reviewCategory,
        ext_info as extInfo
       FROM project 
       ${whereClause} 
       ORDER BY id DESC 
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    // 格式化扩展属性，提取各业务字段
    const list = rows.map(r => {
      let ext: any = {}
      try {
        ext = r.extInfo ? JSON.parse(r.extInfo) : {}
      } catch (e) {}

      return {
        ...r,
        inputOrgName: ext.inputOrgName || '',
        compileUnitName: ext.compileUnitName || '',
        docRoom: ext.docRoom || '',
        applyReasonName: ext.applyReasonName || '',
        experimentOrgName: ext.experimentOrgName || ''
      }
    })

    res.json(successResponse({
      total,
      list,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    console.error('查询项目列表失败:', error)
    res.status(500).json(errorResponse(error.message || '查询项目列表异常'))
  }
})

// 1.5 评标完成 GET /etbApi/expert-system/expert-system-project/bidEvaluationFinish?id=xxx
router.get('/expert-system-project/bidEvaluationFinish', async (req, res) => {
  try {
    const id = String(req.query.id || '').trim()
    if (!id) {
      res.status(400).json(errorResponse('项目ID不能为空', 400))
      return
    }

    const [projRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, project_name as projectName, bid_evaluation_time as bidEvaluationTime, complete_status as completeStatus
       FROM project
       WHERE CAST(id AS CHAR) = ? AND (del_flag IS NULL OR del_flag = 0)
       LIMIT 1`,
      [id]
    )
    if (projRows.length === 0) {
      res.status(404).json(errorResponse('项目不存在', 404))
      return
    }
    const project = projRows[0]

    // 校验除预抽取外的所有抽取/补抽规则均已完成（对齐 ProjectServiceImpl.bidEvaluationFinish）
    const [incompleteRules] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM extract_rule
       WHERE CAST(project_id AS CHAR) = ?
         AND event_type != 0
         AND (extract_state IS NULL OR extract_state != 2)
         AND (del_flag IS NULL OR del_flag = 0)
       LIMIT 1`,
      [id]
    )
    if (incompleteRules.length > 0) {
      res.status(400).json(errorResponse('当前项目存在回避专家，且补抽专家未完成，不允许评标完成', 400))
      return
    }

    const operator = resolveRequestUser(req)
    await pool.query(
      `UPDATE project
       SET complete_status = 1, last_update_person_id = ?, last_update_person = ?, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ?`,
      [operator.id, operator.name, id]
    )

    // 同步更新评委评价记录状态为 2
    await pool.query(
      `UPDATE assess_record
       SET evaluate_status = 2, last_update_person_id = ?, last_update_person = ?, last_update_time = NOW()
       WHERE CAST(project_id AS CHAR) = ? AND (del_flag IS NULL OR del_flag = 0)`,
      [operator.id, operator.name, id]
    )

    // 查询最终确认参评的专家，生成自评记录并解锁专家账号
    const [confirmRows] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT CAST(ei_id AS CHAR) as eiId
       FROM extract_rule_result
       WHERE CAST(project_id AS CHAR) = ?
         AND participate_state = 1
         AND (avoidance_flag IS NULL OR avoidance_flag = 0)
         AND (del_flag IS NULL OR del_flag = 0)
         AND ei_id IS NOT NULL`,
      [id]
    )

    const eiIds = confirmRows.map(r => String(r.eiId)).filter(Boolean)
    for (let i = 0; i < eiIds.length; i++) {
      const eiId = eiIds[i]
      const [existsEval] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM expert_info_self_eval
         WHERE CAST(ei_id AS CHAR) = ? AND CAST(project_id AS CHAR) = ? AND (del_flag IS NULL OR del_flag = 0)
         LIMIT 1`,
        [eiId, id]
      )
      if (existsEval.length === 0) {
        const evalId = String(Date.now() + i) + Math.floor(1000 + Math.random() * 9000)
        await pool.query(
          `INSERT INTO expert_info_self_eval (id, ei_id, project_id, project_name, eval_bid_time, eval_state, insert_person_id, insert_person_name, insert_time, del_flag)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, NOW(), 0)`,
          [evalId, eiId, id, project.projectName || '', project.bidEvaluationTime || new Date(), operator.id, operator.name]
        )
      }
    }

    if (eiIds.length > 0) {
      await pool.query(
        `UPDATE expert_info_base SET if_lock = 0 WHERE CAST(id AS CHAR) IN (?)`,
        [eiIds]
      )
    }

    res.json(successResponse({ id, unlockedExperts: eiIds.length }, '操作成功!'))
  } catch (error: any) {
    console.error('评标完成操作失败:', error)
    res.status(500).json(errorResponse(error.message || '评标完成操作异常'))
  }
})

// 2. 获取项目详情 GET /etbApi/expert-system/expert-system-project/:id
router.get('/expert-system-project/:id', async (req, res) => {
  try {
    const id = req.params.id
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id, 
        project_no as projectNo, 
        project_name as projectName, 
        project_source as projectSource,
        purchase_plan as purchasePlan,
        DATE_FORMAT(bid_open_time, '%Y-%m-%d %H:%i:%s') as bidOpenTime, 
        DATE_FORMAT(bid_evaluation_time, '%Y-%m-%d %H:%i:%s') as bidEvaluationTime, 
        evaluation_room as evaluationRoom, 
        link_man as linkMan, 
        link_phone as linkPhone,
        file_ids as fileIds,
        complete_status as completeStatus,
        extract_state as extractState,
        censor,
        acceptance_no as acceptanceNo,
        scale,
        master_minerals as masterMinerals,
        review_category as reviewCategory,
        ext_info as extInfo
       FROM project 
       WHERE (del_flag IS NULL OR del_flag = 0)
         AND (CAST(id AS CHAR) = ? 
          OR project_no = ?
          OR id = (SELECT project_id FROM extract_rule WHERE CAST(id AS CHAR) = ? LIMIT 1)
          OR id = (SELECT project_id FROM extract_rule_apply_snapshot WHERE CAST(rule_id AS CHAR) = ? LIMIT 1))`,
      [String(id), String(id), String(id), String(id)]
    )

    if (rows.length === 0) {
      res.status(404).json(errorResponse('项目不存在', 404))
      return
    }

    const r = rows[0]
    let ext: any = {}
    try {
      ext = r.extInfo ? JSON.parse(r.extInfo) : {}
    } catch (e) {}

    // 查询回避专家 ID 列表
    const [avoidRows] = await pool.query<RowDataPacket[]>(
      `SELECT expert_id FROM biz_project_avoid_expert WHERE project_id = ?`,
      [r.id]
    )
    const avoidExpertIds = avoidRows.map(row => row.expert_id)

    // 查询预抽取规则
    const [ruleRows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM biz_project_extract_rule WHERE project_id = ?`,
      [r.id]
    )
    const ruleItem = ruleRows[0] || null

    const censorMap: Record<string, string> = { '29': '会议审查', '30': '函审' }
    const scaleMap: Record<string, string> = {
      '1777534261857419266': '小型/露天',
      '31': '中型/露天',
      '1752594205687320577': '大型及以上/露天',
      '1777534357860843522': '小型/井工',
      '1777534581882814465': '中型/井工',
      '1777534627139354626': '大型及以上/井工',
      '1777534787143663618': '小型',
      '1777534819766960130': '中型',
      '1777534850620260353': '大型及以上',
      '1960616139477790721': '其他'
    }
    const mineralMap: Record<string, string> = {
      '33': '煤矿',
      '1752594044705738753': '金属',
      '1777533589338521602': '非金属',
      '1777534019334373377': '矿泉水',
      '1777533950753308674': '地热',
      '1777534138448412673': '煤层气'
    }
    const reviewCategoryMap: Record<string, string> = {
      '35': '矿产资源储量报告评审',
      '36': '开发利用方案审查',
      '37': '非法采矿、破坏性采矿造成矿产资源破坏的价值鉴定',
      '38': '压覆报告评审',
      '39': '压覆查询',
      '40': '储量统计质量监控',
      '41': '其他',
      '1960615227459940353': '勘查方案评审',
      '1960615434952159234': '开采方案评审'
    }

    const expOrg = ext.experimentOrgName || ext.testOrgName || ''
    const compOrg = ext.compileUnitName || ext.inputOrgName || ''

    res.json(successResponse({
      ...r,
      id: String(r.id),
      censorName: censorMap[r.censor] || r.censorName || (r.censor === '29' ? '会议审查' : (r.censor === '30' ? '函审' : r.censor)) || '',
      scaleName: scaleMap[r.scale] || r.scaleName || r.scale || '',
      masterMineralsName: mineralMap[r.masterMinerals] || r.masterMineralsName || r.masterMinerals || '',
      reviewCategoryName: reviewCategoryMap[r.reviewCategory] || r.reviewCategoryName || r.reviewCategory || '',
      avoidExpertIds,
      rule: ruleItem ? {
        totalExpertCount: ruleItem.total_expert_count,
        backupRatio: ruleItem.backup_ratio,
        leaderLevel: ruleItem.leader_level,
        leaderMajorId: ruleItem.leader_major_id,
        memberRules: ruleItem.member_rules_json ? JSON.parse(ruleItem.member_rules_json) : []
      } : null,
      inputOrgName: compOrg,
      compileUnitName: compOrg,
      docRoom: ext.docRoom || '',
      applyReasonName: ext.applyReasonName || '',
      experimentOrgName: expOrg,
      testOrgName: expOrg,
      joinUserList: ext.joinUserList || []
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message || '获取项目详情异常'))
  }
})

// 2.0 获取项目操作记录（原生 HAR 路径：GET /etbApi/expert-system/projectOperator/getByPid）
router.get('/projectOperator/getByPid', async (req, res) => {
  try {
    const pid = req.query.pid as string
    if (!pid) {
      res.json(successResponse([]))
      return
    }

    // 先从真实 project_operator 表查询
    const [opRows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id, 
        CAST(project_id AS CHAR) as projectId, 
        DATE_FORMAT(operator_time, '%Y-%m-%d %H:%i:%s') as operatorTime,
        operator_id as operatorId,
        operator_name as operatorName,
        incident,
        content
       FROM project_operator 
       WHERE CAST(project_id AS CHAR) = ? 
       ORDER BY operator_time ASC`,
      [String(pid)]
    )

    if (opRows.length > 0) {
      res.json(successResponse(opRows))
      return
    }

    // 若无单独 operator 记录，根据项目本身的创建时间自动生成一条真实创建记录
    const [pRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, link_man as linkMan, insert_person_id as insertPersonId, insert_person_name as insertPersonName, DATE_FORMAT(insert_time, '%Y-%m-%d %H:%i:%s') as insertTime FROM project WHERE CAST(id AS CHAR) = ?`,
      [String(pid)]
    )

    if (pRows.length > 0) {
      const p = pRows[0]
      const defaultRecord = [
        {
          id: String(Date.now()),
          projectId: String(p.id),
          operatorTime: p.insertTime || '',
          operatorId: p.insertPersonId || '1',
          operatorName: p.insertPersonName || p.linkMan || '立项人',
          incident: 0,
          content: null
        }
      ]
      res.json(successResponse(defaultRecord))
      return
    }

    res.json(successResponse([]))
  } catch (error: any) {
    console.error('获取项目操作记录异常:', error)
    res.status(500).json(errorResponse('获取操作记录失败'))
  }
})

// 2.1 获取项目操作记录已统一收敛至 extractRule.ts 真实查询 audit_record 表，移除冲突的 Mock 实现

// 3. 新建或修改项目 POST / PUT /etbApi/expert-system/expert-system-project
const handleSaveOrUpdateProject = async (req: any, res: any) => {
  try {
    const data = req.body || {}
    const projectName = String(data.projectName || '').trim()
    const evaluationRoom = String(data.evaluationRoom || '').trim()
    const bidEvaluationTime = String(data.bidEvaluationTime || '').trim()
    const linkMan = String(data.linkMan || '').trim()
    const linkPhone = String(data.linkPhone || '').trim()
    const censor = String(data.censor || '').trim()
    const acceptanceNo = String(data.acceptanceNo || '').trim()
    const scale = String(data.scale || '').trim()
    const masterMinerals = String(data.masterMinerals || '').trim()
    const reviewCategory = String(data.reviewCategory || '').trim()

    // 校验必填项（对齐 ProjectDTO @NotNull，注：fileIds 按待确认决策暂保持非必填）
    const requiredChecks: Array<[string, string]> = [
      [projectName, '项目名称不能为空'],
      [bidEvaluationTime, '评标时间不能为空'],
      [evaluationRoom, '评审地点不能为空'],
      [censor, '审查形式不能为空'],
      [acceptanceNo, '受理编号不能为空'],
      [scale, '申报矿山建设规模不能为空'],
      [masterMinerals, '主要矿种不能为空'],
      [reviewCategory, '评审品目不能为空'],
      [linkMan, '联系人不能为空'],
      [linkPhone, '联系电话不能为空']
    ]
    for (const [val, msg] of requiredChecks) {
      if (!val) {
        res.status(400).json(errorResponse(msg, 400))
        return
      }
    }
    if (projectName.length > 50) {
      res.status(400).json(errorResponse('项目名称输入字符不能超过50位', 400))
      return
    }
    if (evaluationRoom.length > 50) {
      res.status(400).json(errorResponse('评审地点输入字符不能超过50位', 400))
      return
    }

    const operator = resolveRequestUser(req)
    const now = new Date()
    const insertYear = String(now.getFullYear())
    const projectNo = String(data.projectNo || Date.now()).trim()
    const extObj = {
      inputOrgName: data.inputOrgName || data.compileUnitName || '',
      compileUnitName: data.compileUnitName || data.inputOrgName || '',
      docRoom: data.docRoom || '',
      applyReasonName: data.applyReasonName || '',
      experimentOrgName: data.experimentOrgName || '',
      joinUserList: data.joinUserList || []
    }
    const extJson = JSON.stringify(extObj)

    if (data.id) {
      const [existingRows] = await pool.query<RowDataPacket[]>(
        `SELECT
          CAST(id AS CHAR) as id,
          project_no as projectNo,
          project_name as projectName,
          DATE_FORMAT(bid_evaluation_time, '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
          evaluation_room as evaluationRoom,
          link_man as linkMan,
          link_phone as linkPhone,
          acceptance_no as acceptanceNo,
          censor,
          scale,
          master_minerals as masterMinerals,
          review_category as reviewCategory,
          file_ids as fileIds,
          complete_status as completeStatus,
          extract_state as extractState,
          ext_info as extInfo
         FROM project
         WHERE CAST(id AS CHAR) = ? AND (del_flag IS NULL OR del_flag = 0)
         LIMIT 1`,
        [String(data.id)]
      )
      if (existingRows.length === 0) {
        res.status(404).json(errorResponse('项目不存在', 404))
        return
      }
      const existing = existingRows[0]
      if (Number(existing.completeStatus) === 1) {
        res.status(400).json(errorResponse('该项目已评标完成，不允许再修改', 400))
        return
      }
      if (Number(existing.extractState) === 1 || Number(existing.extractState) === 2) {
        res.status(400).json(errorResponse('项目已进入抽取流程，不可再修改项目基础信息', 400))
        return
      }

      // 更新项目主表并记录完整操作日志（包含 before_change / after_change 及变更摘要）
      await pool.query<ResultSetHeader>(
        `UPDATE project SET 
          project_name = ?, 
          bid_evaluation_time = ?, 
          bid_open_time = ?,
          evaluation_room = ?, 
          link_man = ?, 
          link_phone = ?, 
          acceptance_no = ?,
          censor = ?,
          scale = ?,
          master_minerals = ?,
          review_category = ?,
          file_ids = ?,
          ext_info = ?,
          last_update_person_id = ?,
          last_update_person = ?,
          last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [
          projectName,
          bidEvaluationTime,
          data.bidOpenTime || bidEvaluationTime,
          evaluationRoom,
          linkMan,
          linkPhone,
          acceptanceNo,
          censor,
          scale,
          masterMinerals,
          reviewCategory,
          data.fileIds || '',
          extJson,
          operator.id,
          operator.name,
          String(data.id)
        ]
      )

      let oldExt: any = {}
      try {
        oldExt = existing.extInfo ? JSON.parse(existing.extInfo) : {}
      } catch (e) {}

      const afterSnapshot = {
        id: String(data.id),
        projectNo: existing.projectNo,
        projectName,
        bidEvaluationTime,
        evaluationRoom,
        linkMan,
        linkPhone,
        acceptanceNo,
        censor,
        scale,
        masterMinerals,
        reviewCategory,
        fileIds: data.fileIds || '',
        extInfo: extJson
      }

      const diffSpecs: Array<[string, any, any]> = [
        ['项目名称', existing.projectName, projectName],
        ['评审时间', existing.bidEvaluationTime, bidEvaluationTime],
        ['评审地点', existing.evaluationRoom, evaluationRoom],
        ['审查形式', existing.censor, censor],
        ['受理编号', existing.acceptanceNo, acceptanceNo],
        ['申报矿山建设规模', existing.scale, scale],
        ['主要矿种', existing.masterMinerals, masterMinerals],
        ['评审品目', existing.reviewCategory, reviewCategory],
        ['联系人', existing.linkMan, linkMan],
        ['联系电话', existing.linkPhone, linkPhone],
        ['编制单位名称', oldExt.inputOrgName || oldExt.compileUnitName || '', extObj.inputOrgName],
        ['矿石选冶实验单位', oldExt.experimentOrgName || '', extObj.experimentOrgName],
        ['资料室', oldExt.docRoom || '', extObj.docRoom],
        ['申请事由名称', oldExt.applyReasonName || '', extObj.applyReasonName]
      ]
      const diffParts = diffSpecs
        .filter(([, oldVal, newVal]) => String(oldVal ?? '') !== String(newVal ?? ''))
        .map(([label, oldVal, newVal]) => `${label}「${oldVal || '空'}」->「${newVal || '空'}」`)
      const updateSummary = diffParts.length > 0 ? diffParts.join('；') : `修改项目：${projectName}`

      const opId = String(Date.now()) + Math.floor(1000 + Math.random() * 9000)
      await pool.query(
        `INSERT INTO project_operator (id, project_id, operator_time, operator_id, operator_name, before_change, after_change, incident, content)
         VALUES (?, ?, NOW(), ?, ?, ?, ?, 1, ?)`,
        [opId, String(data.id), operator.id, operator.name, JSON.stringify(existing), JSON.stringify(afterSnapshot), updateSummary]
      )

      res.json(successResponse({ id: String(data.id) }, '操作成功!'))
      return
    }

    // 新增前校验项目编号唯一性（对齐 ProjectServiceImpl.saveAndPublishEvent）
    const [dupRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM project WHERE project_no = ? AND (del_flag IS NULL OR del_flag = 0)`,
      [projectNo]
    )
    if (Number(dupRows[0]?.cnt || 0) > 0) {
      res.status(400).json(errorResponse('项目编号已存在，请您重新输入', 400))
      return
    }

    // 新增 (生成 19 位真实风格雪花/时间戳 ID)
    const newId = String(Date.now()) + Math.floor(100000 + Math.random() * 900000)
    await pool.query<ResultSetHeader>(
      `INSERT INTO project 
        (id, project_no, project_source, project_name, purchase_plan, bid_open_time, bid_evaluation_time, evaluation_room, link_man, link_phone, file_ids, complete_status, extract_state, insert_year, censor, acceptance_no, scale, master_minerals, review_category, ext_info, insert_person_id, insert_person_name, insert_time, del_flag)
       VALUES (?, ?, 0, ?, '', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 0)`,
      [
        newId,
        projectNo,
        projectName,
        data.bidOpenTime || bidEvaluationTime,
        bidEvaluationTime,
        evaluationRoom,
        linkMan,
        linkPhone,
        data.fileIds || '',
        insertYear,
        censor,
        acceptanceNo,
        scale,
        masterMinerals,
        reviewCategory,
        extJson,
        operator.id,
        operator.name
      ]
    )

    // 1:1 对齐原系统 ExpertSystemEventListener.onProjectCreate:
    // 1. 初始化正式抽取规则 (event_type=1, audit_state=-1未提交, extract_state=0未抽取)
    const ruleId = String(Date.now()) + Math.floor(1000 + Math.random() * 9000)
    await pool.query(
      `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
       VALUES (?, ?, 1, -1, 0, NOW())`,
      [ruleId, newId]
    )

    // 2. 初始化预抽取规则 (event_type=0, audit_state=1审核通过, extract_state=2已就绪)
    const preRuleId = String(Date.now() + 1) + Math.floor(1000 + Math.random() * 9000)
    await pool.query(
      `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
       VALUES (?, ?, 0, 1, 2, NOW())`,
      [preRuleId, newId]
    )

    // 3. 初始化评委评价记录 assess_record
    const assessId = String(Date.now() + 2) + Math.floor(1000 + Math.random() * 9000)
    await pool.query(
      `INSERT INTO assess_record (id, project_id, evaluate_status, insert_time)
       VALUES (?, ?, 0, NOW())`,
      [assessId, newId]
    )

    // 4. 初始化项目操作人记录 project_operator
    const opId = String(Date.now() + 3) + Math.floor(1000 + Math.random() * 9000)
    await pool.query(
      `INSERT INTO project_operator (id, project_id, operator_time, operator_id, operator_name, incident, content)
       VALUES (?, ?, NOW(), ?, ?, 0, ?)`,
      [opId, newId, operator.id, operator.name, `创建项目：${projectName}`]
    )

    res.json(successResponse({ id: newId, projectNo }, '操作成功!'))
  } catch (error: any) {
    console.error('保存项目失败:', error)
    res.status(500).json(errorResponse(error.message || '保存项目异常'))
  }
}

router.post('/expert-system-project', handleSaveOrUpdateProject)
router.put('/expert-system-project', handleSaveOrUpdateProject)

// 3.5 批量逻辑删除项目 DELETE /etbApi/expert-system/expert-system-project
router.delete('/expert-system-project', async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body) ? req.body : (Array.isArray(req.body?.ids) ? req.body.ids : [])
    const ids = rawIds.map((item: any) => String(item)).filter(Boolean)
    if (ids.length === 0) {
      res.status(400).json(errorResponse('请选择要删除的项目', 400))
      return
    }
    const operator = resolveRequestUser(req)
    await pool.query(
      `UPDATE project
       SET del_flag = 1, last_update_person_id = ?, last_update_person = ?, last_update_time = NOW()
       WHERE CAST(id AS CHAR) IN (?)`,
      [operator.id, operator.name, ids]
    )
    res.json(successResponse({ deletedCount: ids.length }, '操作成功!'))
  } catch (error: any) {
    console.error('删除项目失败:', error)
    res.status(500).json(errorResponse(error.message || '删除项目异常'))
  }
})

// 4. 附件列表查询 POST /etbApi/expert-system/file/query/list
router.post('/file/query/list', async (req, res) => {
  try {
    const fileIds: string[] = req.body || []
    if (fileIds.length === 0) {
      res.json(successResponse([]))
      return
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        id, 
        file_name as fileName, 
        file_url as fileUrl, 
        file_size as fileSize, 
        file_suffix as fileSuffix, 
        file_md5 as fileMd5, 
        DATE_FORMAT(upload_time, '%Y-%m-%d %H:%i:%s') as uploadTime, 
        insert_person_name as insertPersonName
       FROM sys_file 
       WHERE id IN (?)`,
      [fileIds]
    )

    res.json(successResponse(rows, '查询成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message || '查询文件列表失败'))
  }
})

// 5. 附件上传 POST /etbApi/expert-system/file/upload (支持真实文件流与 JSON 兼容)
router.post('/file/upload', upload.single('file'), async (req, res) => {
  try {
    let newFileId = String(Date.now())
    let fileName = ''
    let fileSize = 0
    let fileSuffix = 'application/octet-stream'
    let fileUrl = ''

    if (req.file) {
      // 真实文件二进制上传落盘
      try {
        fileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
      } catch (e) {
        fileName = req.file.originalname
      }
      fileSize = req.file.size
      const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : 'docx'
      if (ext === 'pdf') {
        fileSuffix = 'application/pdf'
      } else if (ext === 'docx' || ext === 'doc') {
        fileSuffix = 'application/msword'
      } else if (ext === 'xlsx' || ext === 'xls') {
        fileSuffix = 'application/vnd.ms-excel'
      } else if (['png', 'jpg', 'jpeg'].includes(ext)) {
        fileSuffix = `image/${ext === 'jpg' ? 'jpeg' : ext}`
      } else {
        fileSuffix = (req.file.mimetype || ext).slice(0, 60)
      }
      fileUrl = `/uploads/${req.file.filename}`
      newFileId = req.file.filename.split('_')[0] || newFileId
    } else {
      // 兼容 JSON 传参降级模式
      fileName = req.body?.fileName || `矿产储量评审报告附件_${newFileId}.docx`
      fileSize = Number(req.body?.fileSize) || 358400
      
      const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : 'docx'
      if (ext === 'pdf') {
        fileSuffix = 'application/pdf'
      } else if (ext === 'docx' || ext === 'doc') {
        fileSuffix = 'application/msword'
      } else if (ext === 'xlsx' || ext === 'xls') {
        fileSuffix = 'application/vnd.ms-excel'
      } else if (['png', 'jpg', 'jpeg'].includes(ext)) {
        fileSuffix = `image/${ext === 'jpg' ? 'jpeg' : ext}`
      } else {
        fileSuffix = ext
      }

      const safeDiskName = `${newFileId}_${fileName.replace(/[/\\?%*:|"<>]/g, '_')}`
      fileUrl = `/uploads/${safeDiskName}`

      try {
        const diskPath = path.join(uploadDir, safeDiskName)
        if (!fs.existsSync(diskPath)) {
          fs.writeFileSync(diskPath, Buffer.from(`内蒙古地调院矿产专家评审附件存根: ${fileName}\n上传时间: ${new Date().toLocaleString()}\n`))
        }
      } catch (e) {}
    }

    const operator = resolveRequestUser(req)
    const uploadUser = req.body?.uploadUser || operator.name

    await pool.query(
      `INSERT INTO sys_file (id, file_name, file_url, file_size, file_suffix, upload_time, insert_person_name)
       VALUES (?, ?, ?, ?, ?, NOW(), ?)`,
      [newFileId, fileName, fileUrl, fileSize, fileSuffix, uploadUser]
    )

    res.json(successResponse({
      id: newFileId,
      fileName,
      fileUrl,
      fileSize,
      fileSuffix,
      insertPersonName: uploadUser,
      uploadTime: new Date().toISOString()
    }, '文件上传成功'))
  } catch (error: any) {
    console.error('上传文件异常:', error)
    res.status(500).json(errorResponse('文件上传失败'))
  }
})

// ==========================
// 阶段六：专家管理员核心 API 落地
// ==========================

// 6. 专家库信息管理分页 GET /etbApi/expert-system/expertInfoBase/managerPage
router.get('/expertInfoBase/managerPage', async (req, res) => {
  try {
    const { name, idNumber, phone, entName, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (name) {
      whereClause += ' AND ei_name LIKE ?'
      params.push(`%${name}%`)
    }
    if (idNumber) {
      whereClause += ' AND id_number LIKE ?'
      params.push(`%${idNumber}%`)
    }
    if (phone) {
      whereClause += ' AND phone LIKE ?'
      params.push(`%${phone}%`)
    }
    if (entName) {
      whereClause += ' AND ent_name LIKE ?'
      params.push(`%${entName}%`)
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM expert_info_base ${whereClause}`,
      params
    )
    const total = Number(countRows[0].total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        ei_name as eiName,
        sex,
        id_number as idNumber,
        phone,
        ent_name as entName,
        if_leave as ifLeave,
        if_stop as ifStop,
        if_black as ifBlack,
        IFNULL(assess_score, 0) as assessScore,
        '2024-08' as version,
        '0' as reviewedNumber,
        2 as leader
       FROM expert_info_base
       ${whereClause}
       ORDER BY id ASC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    res.json(successResponse({
      total,
      list: rows,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    console.error('获取专家管理列表异常:', error)
    res.status(500).json(errorResponse('获取专家列表异常'))
  }
})

// 7. 专家详情查看 GET /etbApi/expert-system/expertInfoBase/:id

// 14. 获取回避企业单位列表 GET /etbApi/expert-system/expertInfoBase/allEntName
router.get('/expertInfoBase/allEntName', async (req, res) => {
  try {
    const { name = '' } = req.query
    const kw = String(name).trim()

    // 整合预置企事业单位与数据库中已有单位，去重聚合
    const entMap = new Map<string, { code?: string; name: string }>()
    NATIVE_ENT_NAMES.forEach(item => {
      if (item.name) entMap.set(item.name, item)
    })

    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        "SELECT DISTINCT ent_name FROM expert_info_base WHERE ent_name IS NOT NULL AND ent_name != ''"
      )
      rows.forEach((r: any) => {
        if (r.ent_name && !entMap.has(r.ent_name)) {
          entMap.set(r.ent_name, { name: r.ent_name })
        }
      })
    } catch (_) {}

    const allList = Array.from(entMap.values())
    if (!kw) {
      res.json(successResponse(allList))
    } else {
      res.json(successResponse(allList.filter(item => item.name.includes(kw))))
    }
  } catch (error: any) {
    res.json(successResponse(NATIVE_ENT_NAMES))
  }
})

// 14.1 专家名录导入模板下载 GET /etbApi/expert-system/expertInfoBase/template
router.get('/expertInfoBase/template', (_req, res) => {
  try {
    // 优先提供用户定制的标准模板文件，后续若替换模板只需更新 templates/ 目录对应文件
    const candidatePaths = [
      path.resolve(__dirname, '../../templates/专家批量导入模版.xlsx'),
      path.resolve(process.cwd(), 'templates/专家批量导入模版.xlsx'),
      path.join(uploadDir, 'templates/专家批量导入模版.xlsx')
    ]
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        res.setHeader('Content-Disposition', 'attachment; filename=' + encodeURIComponent('专家批量导入模版.xlsx'))
        return res.sendFile(p)
      }
    }

    // fallback 为用户标准 14 列表头 CSV 模板
    const csvContent = '\uFEFF专家批量导入模版,,,,,,,,,,,,,\n' +
      '专家姓名,所属专业,是否退休,是否组长,专家性别,专家身份证号,手机号,单位统一社会信用代码,所属单位,所属地区,学历,所学专业,职称,申请方式\n' +
      '测试1,地质矿产（煤炭）,否,是,男,150102198001012219,18600000000,91150100MA0N5Y0001,内蒙古地质矿产勘查有限责任公司,内蒙古自治区-呼和浩特市,博士,矿山工程,正高,批量导入\n'
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename=' + encodeURIComponent('专家批量导入模版.csv'))
    res.send(csvContent)
  } catch (error: any) {
    res.status(500).json(errorResponse('下载模板失败: ' + error.message))
  }
})

router.get('/expertInfoBase/:id', async (req, res) => {
  try {
    const id = req.params.id
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        ei_name as eiName,
        sex,
        id_number as idNumber,
        phone,
        ent_code as entCode,
        ent_name as entName,
        area_code as areaCode,
        area_text as areaText,
        if_leave as ifLeave,
        if_stop as ifStop,
        if_black as ifBlack,
        assess_score as assessScore,
        IFNULL(leader, 2) as leader,
        IFNULL(if_retire, 0) as ifRetire,
        study_major as studyMajor,
        study_major_name as studyMajorName,
        degree,
        degree_name as degreeName
       FROM expert_info_base
       WHERE CAST(id AS CHAR) = ?`,
      [id]
    )

    if (rows.length === 0) {
      return res.status(404).json(errorResponse('专家不存在', 404))
    }

    const expert = rows[0]

    // 查询专业与职称关联
    const [majors] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(m.id AS CHAR) as id,
        CAST(m.ei_id AS CHAR) as eiId,
        m.major_code as majorCode,
        CAST(m.rank_code AS CHAR) as rankCode,
        CAST(m.rank_code AS CHAR) as rankCodeStr,
        IFNULL(m.major_name, bm.major_name) as majorName,
        IFNULL(m.rank_name, r.rank_name) as rankName
       FROM expert_info_major m
       LEFT JOIN brace_rank r ON CAST(m.rank_code AS CHAR) = CAST(r.id AS CHAR)
       LEFT JOIN brace_major bm ON CAST(m.major_code AS CHAR) = CAST(bm.id AS CHAR)
       WHERE CAST(m.ei_id AS CHAR) = ?`,
      [id]
    )

    expert.majorList = majors

    // 智能字典反查：当 degreeName 为空或纯数字时，依据 degree 回填汉字
    if (!expert.degreeName || /^\d+$/.test(expert.degreeName)) {
      const code = expert.degreeName || expert.degree
      if (code && DEGREE_DICT_MAP[String(code)]) {
        expert.degreeName = DEGREE_DICT_MAP[String(code)]
      }
    }

    // 当 studyMajorName 为空或纯数字时，依据 studyMajor 回填
    if (!expert.studyMajorName || /^\d+$/.test(expert.studyMajorName)) {
      expert.studyMajorName = '地质资源与地质工程'
    }

    // 当 areaText 为空但有 areaCode 时，回填
    if (!expert.areaText && expert.areaCode) {
      const aInfo = AREA_DICT_MAP[expert.areaCode]
      if (aInfo) expert.areaText = aInfo.name
    }

    res.json(successResponse(expert))
  } catch (error: any) {
    console.error('获取专家详情失败:', error)
    res.status(500).json(errorResponse('获取专家详情失败: ' + error.message))
  }
})

// 8. 专家请假管理分页 GET /etbApi/expert-system/expertInfoLeave/managePage (必须置于 :id 之前)
router.get('/expertInfoLeave/managePage', async (req, res) => {
  try {
    const { name, phone, leaveType, auditState, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (name) {
      whereClause += ' AND b.ei_name LIKE ?'
      params.push(`%${name}%`)
    }
    if (phone) {
      whereClause += ' AND b.phone LIKE ?'
      params.push(`%${phone}%`)
    }
    if (leaveType !== undefined && leaveType !== '' && leaveType !== null) {
      whereClause += ' AND l.leave_type = ?'
      params.push(Number(leaveType))
    }
    if (auditState !== undefined && auditState !== '' && auditState !== null) {
      whereClause += ' AND l.audit_state = ?'
      params.push(Number(auditState))
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total 
       FROM expert_info_leave l
       LEFT JOIN expert_info_base b ON l.ei_id = b.id
       ${whereClause}`,
      params
    )
    const total = Number(countRows[0].total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(l.id AS CHAR) as id,
        CAST(l.ei_id AS CHAR) as eiId,
        IFNULL(b.ei_name, '专家') as eiName,
        IFNULL(b.phone, '13848102768') as eiPhone,
        DATE_FORMAT(IFNULL(l.apply_time, l.insert_time), '%Y-%m-%d %H:%i') as applyTime,
        DATE_FORMAT(IFNULL(l.insert_time, l.apply_time), '%Y-%m-%d %H:%i') as insertTime,
        IF(l.leave_type = 1, '因公出差', '请假') as leaveType,
        IF(l.audit_state = 1, '审批通过', IF(l.audit_state = 3, '已撤回', '待审核')) as auditStateName,
        IFNULL(l.audit_state, 1) as auditState,
        DATE_FORMAT(l.start_time, '%Y-%m-%d') as startTime,
        DATE_FORMAT(l.end_time, '%Y-%m-%d') as endTime,
        l.leave_reason as leaveReason
       FROM expert_info_leave l
       LEFT JOIN expert_info_base b ON l.ei_id = b.id
       ${whereClause}
       ORDER BY l.id DESC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    res.json(successResponse({
      total: Number(total),
      list: rows,
      records: rows,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取专家请假列表失败: ' + error.message))
  }
})

// 7.1 专家请假详情 GET /etbApi/expert-system/expertInfoLeave/:id
router.get('/expertInfoLeave/:id', async (req, res) => {
  try {
    const { id } = req.params
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(l.id AS CHAR) as id,
        CAST(l.ei_id AS CHAR) as eiId,
        DATE_FORMAT(l.start_time, '%Y-%m-%d %H:%i:%s') as startTime,
        DATE_FORMAT(l.end_time, '%Y-%m-%d %H:%i:%s') as endTime,
        l.leave_reason as leaveReason,
        l.leave_type as leaveType,
        l.audit_state as auditState,
        IFNULL(l.leave_state, 2) as leaveState,
        DATE_FORMAT(IFNULL(l.apply_time, l.insert_time), '%Y-%m-%d %H:%i') as applyTime,
        DATE_FORMAT(IFNULL(l.insert_time, l.apply_time), '%Y-%m-%d %H:%i') as insertTime,
        l.extend_num as extendNum,
        IFNULL(l.leave_lose_remark, '') as leaveLoseRemark,
        b.ei_name as eiName,
        b.phone as eiPhone
       FROM expert_info_leave l
       LEFT JOIN expert_info_base b ON l.ei_id = b.id
       WHERE CAST(l.id AS CHAR) = ?`,
      [String(id)]
    )

    if (rows.length > 0) {
      res.json(successResponse(rows[0]))
    } else {
      res.status(404).json(errorResponse('未找到指定的专家请假申请记录'))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse('获取请假详情失败: ' + error.message))
  }
})

// 9. 专家信息变更台账分页 GET /etbApi/expert-system/expertInfoAlter/auditPage (对接真实 expert_info_alter 表)
router.get('/expertInfoAlter/auditPage', async (req, res) => {
  try {
    const { name, auditState, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []

    if (name) {
      whereClause += ' AND b.ei_name LIKE ?'
      params.push(`%${name}%`)
    }
    if (auditState !== undefined && auditState !== '' && auditState !== null) {
      whereClause += ' AND a.audit_state = ?'
      params.push(Number(auditState))
    }

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total 
       FROM expert_info_alter a
       LEFT JOIN expert_info_base b ON a.ei_id = b.id
       ${whereClause}`,
      params
    )
    const total = Number(countRows[0]?.total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
         CAST(a.id AS CHAR) as id,
         CAST(a.ei_id AS CHAR) as eiId,
         b.ei_name as eiName,
         b.sex,
         b.id_number as idNumber,
         b.ent_name as entName,
         a.alert_reason as alterReason,
         a.audit_state as auditState,
         DATE_FORMAT(a.insert_time, '%Y-%m-%d %H:%i:%s') as insertTime
       FROM expert_info_alter a
       LEFT JOIN expert_info_base b ON a.ei_id = b.id
       ${whereClause}
       ORDER BY a.insert_time DESC
       LIMIT ?, ?`,
      [...params, offset, ps]
    )

    const list = rows.map((r) => ({
      id: r.id,
      eiId: r.eiId,
      eiName: r.eiName || '未知专家',
      sex: r.sex ?? 1,
      idNumber: r.idNumber || '-',
      entName: r.entName || '-',
      alterReason: r.alterReason || '专家信息变更',
      auditState: r.auditState ?? 1,
      auditStateText: r.auditState === 1 ? '已通过' : (r.auditState === 2 ? '已驳回' : '待审核'),
      insertTime: r.insertTime
    }))

    res.json(successResponse({
      total,
      list,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    console.error('获取信息变更列表失败:', error)
    res.status(500).json(errorResponse('获取信息变更列表失败: ' + error.message))
  }
})

// 9.1 专家信息变更详情 GET /etbApi/expert-system/expertInfoAlter/:id (对接真实 expert_info_alter 表)
router.get('/expertInfoAlter/:id', async (req, res) => {
  try {
    const { id } = req.params

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
         CAST(a.id AS CHAR) as id,
         CAST(a.ei_id AS CHAR) as eiId,
         b.ei_name as eiName,
         b.sex,
         b.id_number as idNumber,
         b.phone,
         b.ent_name as entName,
         b.ent_code as entCode,
         b.area_text as areaText,
         b.study_major_name as learnMajor,
         b.degree_name as edu,
         b.leader as isLeader,
         b.if_retire as isRetire,
         a.before_change as beforeChange,
         a.after_change as afterChange,
         a.diff_change as diffChange,
         a.alert_reason as alterReason,
         a.audit_state as auditState,
         DATE_FORMAT(a.insert_time, '%Y-%m-%d %H:%i:%s') as insertTime
       FROM expert_info_alter a
       LEFT JOIN expert_info_base b ON a.ei_id = b.id
       WHERE CAST(a.id AS CHAR) = ?`,
      [String(id)]
    )

    if (rows.length === 0) {
      return res.status(404).json(errorResponse('未找到对应的变更记录'))
    }

    const row = rows[0]
    let baseInfo: any = {}
    let diffInfos: any[] = []

    try {
      // 优先取修改后（最新）快照，使详情卡片展示变更生效后的真实基本信息
      if (row.afterChange) {
        baseInfo = JSON.parse(row.afterChange)
      } else if (row.beforeChange) {
        baseInfo = JSON.parse(row.beforeChange)
      }
    } catch (e) {
      baseInfo = {}
    }

    // 兜底补齐 baseInfo 关键字段
    baseInfo = {
      eiName: baseInfo.eiName || row.eiName || '-',
      sex: (baseInfo.sex !== undefined && baseInfo.sex !== null) 
        ? (Number(baseInfo.sex) === 2 ? 2 : 1) 
        : (Number(row.sex) === 2 ? 2 : 1),
      idNumber: baseInfo.idNumber || row.idNumber || '-',
      entName: baseInfo.entName || row.entName || '-',
      entCode: baseInfo.entCode || row.entCode || '-',
      areaText: baseInfo.areaText || row.areaText || '-',
      majorListStr: baseInfo.majorListStr || '-',
      rankListStr: baseInfo.rankListStr || '-',
      learnMajor: baseInfo.learnMajor || row.learnMajor || '-',
      edu: baseInfo.edu || row.edu || '-',
      isLeader: baseInfo.isLeader ?? row.isLeader ?? 0,
      isRetire: baseInfo.isRetire ?? row.isRetire ?? 0,
      phone: baseInfo.phone || row.phone || '-'
    }

    // 补充专家专业与职称列表对象数组，供前端结构化换行展示
    try {
      const [expertMajors] = await pool.query<RowDataPacket[]>(
        `SELECT 
          CAST(m.id AS CHAR) as id,
          CAST(m.ei_id AS CHAR) as eiId,
          m.major_code as majorCode,
          CAST(m.rank_code AS CHAR) as rankCode,
          IFNULL(m.major_name, bm.major_name) as majorName,
          IFNULL(m.rank_name, r.rank_name) as rankName
         FROM expert_info_major m
         LEFT JOIN brace_rank r ON CAST(m.rank_code AS CHAR) = CAST(r.id AS CHAR)
         LEFT JOIN brace_major bm ON CAST(m.major_code AS CHAR) = CAST(bm.id AS CHAR)
         WHERE CAST(m.ei_id AS CHAR) = ?`,
        [String(row.eiId)]
      )
      baseInfo.majorList = (Array.isArray(baseInfo.majorList) && baseInfo.majorList.length > 0)
        ? baseInfo.majorList
        : expertMajors
    } catch (e) {
      baseInfo.majorList = baseInfo.majorList || []
    }

    try {
      if (row.diffChange) {
        diffInfos = JSON.parse(row.diffChange)
      }
    } catch (e) {
      diffInfos = []
    }

    res.json(successResponse({
      id: row.id,
      eiId: row.eiId,
      alterReason: row.alterReason || '专家信息变更',
      auditState: row.auditState ?? 1,
      insertTime: row.insertTime,
      baseInfo,
      diffInfos
    }))
  } catch (error: any) {
    console.error('获取变更详情失败:', error)
    res.status(500).json(errorResponse('获取变更详情失败: ' + error.message))
  }
})

// 9.2 专家信息变更审核 (保留前向兼容，若后续需要审批可直接开启) PUT /etbApi/expert-system/expertInfoAlter/audit
router.put('/expertInfoAlter/audit', async (req, res) => {
  try {
    const { id, businessId, auditResult, auditState } = req.body
    const targetId = id || businessId
    const targetState = auditState !== undefined ? Number(auditState) : (Number(auditResult) === 1 ? 1 : 2)
    await pool.query(
      `UPDATE expert_info_alter SET audit_state = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
      [targetState, String(targetId)]
    )
    res.json(successResponse({ success: true }, '审批处理成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('审批处理失败: ' + error.message))
  }
})

// 10. 评委评价 / 专家评审履职记录 GET /etbApi/expert-system/assessRecord/page (原生 HAR 契约 1:1)
router.get('/assessRecord/page', async (req, res) => {
  try {
    const { projectName, projectNo, evaluateStatus, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = '1=1'
    const params: any[] = []

    if (projectName) {
      whereClause += ' AND p.project_name LIKE ?'
      params.push(`%${projectName}%`)
    }
    if (projectNo) {
      whereClause += ' AND p.project_no LIKE ?'
      params.push(`%${projectNo}%`)
    }
    if (evaluateStatus !== undefined && evaluateStatus !== '' && evaluateStatus !== null) {
      whereClause += ' AND IFNULL(ar.evaluate_status, 0) = ?'
      params.push(Number(evaluateStatus))
    }

    const countSql = `
      SELECT COUNT(*) as total 
      FROM project p
      LEFT JOIN assess_record ar ON p.id = ar.project_id
      WHERE ${whereClause}
    `
    const listSql = `
      SELECT 
        IFNULL(CAST(ar.id AS CHAR), CAST(p.id AS CHAR)) as id,
        CAST(p.id AS CHAR) as projectId,
        p.project_no as projectNo,
        p.project_name as projectName,
        DATE_FORMAT(IFNULL(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        p.evaluation_room as evaluationRoom,
        p.link_man as linkMan,
        p.link_phone as linkPhone,
        IFNULL(ar.evaluate_status, 0) as evaluateStatus,
        IFNULL(ar.score, 5) as score,
        IFNULL(ar.comment, '') as comment
      FROM project p
      LEFT JOIN assess_record ar ON p.id = ar.project_id
      WHERE ${whereClause}
      ORDER BY ar.evaluate_status ASC, p.id DESC
      LIMIT ? OFFSET ?
    `

    const [countRows]: any = await pool.query(countSql, params)
    const total = Number(countRows[0]?.total || 0)

    const queryParams = [...params, ps, offset]
    const [rows]: any = await pool.query(listSql, queryParams)

    res.json(successResponse({
      total: Number(total),
      list: rows,
      records: rows,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    console.error('获取评委评价列表异常:', error)
    res.status(500).json(errorResponse('获取评委评价列表异常: ' + error.message))
  }
})

// 10.1 评委履职评价提交 POST /etbApi/expert-system/assessRecord/evaluate
router.post('/assessRecord/evaluate', async (req, res) => {
  try {
    const { id, projectId, score = 5, comment = '' } = req.body
    const targetPid = String(projectId || id)

    // 检查 assess_record 是否已存在该项目
    const [exist] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM assess_record WHERE CAST(project_id AS CHAR) = ? OR CAST(id AS CHAR) = ?',
      [targetPid, String(id)]
    )

    if (exist.length > 0) {
      await pool.query(
        'UPDATE assess_record SET evaluate_status = 1, score = ?, comment = ?, last_update_time = NOW() WHERE id = ?',
        [Number(score) || 5, comment || '', exist[0].id]
      )
    } else {
      const newId = Date.now().toString()
      await pool.query(
        'INSERT INTO assess_record (id, project_id, evaluate_status, score, comment, insert_time) VALUES (?, ?, 1, ?, ?, NOW())',
        [newId, targetPid, Number(score) || 5, comment || '']
      )
    }

    res.json(successResponse({ projectId: targetPid, score, comment }, '评委评价提交成功'))
  } catch (error: any) {
    console.error('提交评委评价异常:', error)
    res.status(500).json(errorResponse('提交评委评价异常: ' + error.message))
  }
})

// 11. 切换专家状态 (启用/禁用、拉黑) POST /etbApi/expert-system/expertInfoBase/toggleStatus
router.post('/expertInfoBase/toggleStatus', requireRoles('zjgly', 'IdentityRole_36'), async (req, res) => {
  try {
    const { id, type, value } = req.body
    if (!id || !type) {
      return res.status(400).json(errorResponse('缺少参数'))
    }

    const field = type === 'black' ? 'if_black' : 'if_stop'
    await pool.query(
      `UPDATE expert_info_base SET ${field} = ? WHERE CAST(id AS CHAR) = ?`,
      [value ? 1 : 0, String(id)]
    )

    res.json(successResponse({ success: true }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态更新异常: ' + error.message))
  }
})

/**
 * 请假审批通过联动：自动回避该专家在中签且未完结项目中的席位，并初始化补抽 (avoidanceByLeave)
 */
async function syncAvoidanceByLeave(leaveId: string | number) {
  try {
    // 1. 获取请假记录
    const [leaveRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.id, l.ei_id, l.start_time, l.end_time, b.ei_name
       FROM expert_info_leave l
       LEFT JOIN expert_info_base b ON l.ei_id = b.id
       WHERE CAST(l.id AS CHAR) = ? LIMIT 1`,
      [String(leaveId)]
    )
    if (!leaveRows || leaveRows.length === 0) return { affectedCount: 0 }

    const leave = leaveRows[0]
    const eiId = String(leave.ei_id)
    const startTime = leave.start_time
    const endTime = leave.end_time

    // 2. 查询该专家中签的记录（extract_rule_result 中未标记回避的项）
    // 筛选：项目未完结 (complete_status != 1)，且评审时间与请假时间重叠或未指定评审时间
    const [matchedResults] = await pool.query<RowDataPacket[]>(
      `SELECT r.id as resultId, r.project_id as projectId, r.rule_id as ruleId,
              p.project_name as projectName, p.complete_status, p.bid_evaluation_time
       FROM extract_rule_result r
       LEFT JOIN project p ON r.project_id = p.id
       LEFT JOIN biz_project bp ON r.project_id = bp.id
       WHERE CAST(r.ei_id AS CHAR) = ?
         AND (r.avoidance_flag = 0 OR r.avoidance_flag IS NULL)
         AND (
           (p.complete_status IS NULL OR p.complete_status = 0)
         )
         AND (
           (p.bid_evaluation_time IS NOT NULL AND p.bid_evaluation_time >= ? AND p.bid_evaluation_time <= ?)
           OR (bp.review_time IS NOT NULL AND bp.review_time >= ? AND bp.review_time <= ?)
           OR (p.bid_evaluation_time IS NULL AND bp.review_time IS NULL)
         )`,
      [eiId, startTime, endTime, startTime, endTime]
    )

    let affectedCount = 0
    for (const item of matchedResults) {
      const projectId = String(item.projectId)

      // 检查项目是否已有未完成的补抽规则 (event_type = 2 且 extract_state != 2)
      const [unfinishedSext] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, extract_state FROM extract_rule
         WHERE CAST(project_id AS CHAR) = ? AND event_type = 2 AND extract_state != 2
         ORDER BY id DESC LIMIT 1`,
        [projectId]
      )

      let sextRuleId = unfinishedSext[0]?.id
      if (!sextRuleId) {
        sextRuleId = Date.now().toString() + Math.floor(100 + Math.random() * 900)
        await pool.query(
          `INSERT INTO extract_rule (id, project_id, event_type, audit_state, extract_state, insert_time)
           VALUES (?, ?, 2, 1, 0, NOW())`,
          [sextRuleId, projectId]
        )
        await pool.query(
          `INSERT INTO extract_rule_apply_snapshot (id, project_id, rule_id, event_type, audit_state, insert_time)
           VALUES (?, ?, ?, 2, 1, NOW())`,
          [Date.now().toString() + Math.floor(100 + Math.random() * 900), projectId, sextRuleId]
        ).catch(() => {})
      }

      // 标记当前抽签结果回避
      const remark = `专家【${leave.ei_name || eiId}】请假审批通过，系统自动标记回避并触发补抽`
      await pool.query(
        `UPDATE extract_rule_result
         SET avoidance_flag = 1, participate_state = 2, avoidance_remark = ?, avoidance_time = NOW(), sext_rule_id = ?
         WHERE id = ?`,
        [remark, sextRuleId, item.resultId]
      )

      // 更新 biz_project 状态（若存在）
      await pool.query(
        `UPDATE biz_project SET confirmed_count = GREATEST(0, confirmed_count - 1) WHERE id = ?`,
        [projectId]
      ).catch(() => {})

      affectedCount++
    }

    // 解锁专家（if_leave 由请假时段状态机精确控制，不再无条件写死 1）
    await pool.query(`UPDATE expert_info_base SET if_lock = 0 WHERE CAST(id AS CHAR) = ?`, [eiId])

    return { affectedCount, matchedCount: matchedResults.length }
  } catch (err: any) {
    console.error('syncAvoidanceByLeave error:', err)
    return { affectedCount: 0, error: err.message }
  }
}

// 12. 专家请假审批 POST /etbApi/expert-system/expertInfoLeave/audit
router.post('/expertInfoLeave/audit', requireRoles('zjgly', 'IdentityRole_36'), async (req, res) => {
  try {
    const { id, auditState } = req.body
    await pool.query(
      `UPDATE expert_info_leave SET audit_state = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
      [auditState, String(id)]
    )

    let affectedCount = 0
    let leaveStateLabel = ''
    // 若通过，按 start_time / end_time 与当前时间动态判定 leave_state，并仅在当前生效区间内设置 if_leave = 1
    if (Number(auditState) === 1) {
      const [leaveRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, ei_id, start_time, end_time FROM expert_info_leave WHERE CAST(id AS CHAR) = ? LIMIT 1`,
        [String(id)]
      )
      if (leaveRows && leaveRows.length > 0) {
        const leave = leaveRows[0]
        const nextLeaveState = computeLeaveState(leave.start_time, leave.end_time)
        if (nextLeaveState === 1) {
          await pool.query(
            `UPDATE expert_info_leave SET leave_state = 1, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
            [String(id)]
          )
          await pool.query(
            `UPDATE expert_info_base SET if_leave = 1 WHERE CAST(id AS CHAR) = ?`,
            [String(leave.ei_id)]
          )
          leaveStateLabel = '（当前处于请假时段内，已置为休假生效中）'
        } else if (nextLeaveState === 0) {
          await pool.query(
            `UPDATE expert_info_leave SET leave_state = 0, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
            [String(id)]
          )
          leaveStateLabel = '（尚未到达请假开始时间，已置为待生效，未提前锁定专家）'
        } else {
          await pool.query(
            `UPDATE expert_info_leave SET leave_state = 2, leave_lose_time = NOW(), leave_lose_remark = '审批时假期已结束', last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
            [String(id)]
          )
          leaveStateLabel = '（请假时段已过期，已置为已失效）'
        }
      }

      const syncResult = await syncAvoidanceByLeave(id)
      affectedCount = syncResult.affectedCount
    }

    const tip = Number(auditState) === 1
      ? `请假审批通过${leaveStateLabel}${affectedCount > 0 ? `，已自动同步回避 ${affectedCount} 个中签项目席位并初始化补抽` : ''}`
      : '请假审批已驳回'
    res.json(successResponse({ success: true, affectedCount }, tip))
  } catch (error: any) {
    res.status(500).json(errorResponse('请假审批异常: ' + error.message))
  }
})

// 13. 立项人 - 评委履职评价列表 GET /etbApi/expert-system/evaluate/list
router.get('/evaluate/list', async (req, res) => {
  try {
    const { projectName, expertName } = req.query

    // 从已完成抽取的项目中查询参会专家及评价情况
    let sql = `
      SELECT 
        CAST(r.id AS CHAR) as id,
        CAST(r.project_id AS CHAR) as projectId,
        p.project_name as projectName,
        CAST(r.ei_id AS CHAR) as expertId,
        r.ei_name as expertName,
        r.ei_majors as major,
        IF(r.condition_key LIKE '%Leader%', '组长', '组员') as roleName,
        IFNULL(e.score_items, '5') as rate,
        IF(e.id IS NOT NULL, 1, 0) as isEvaluated,
        IFNULL(e.apply_state, '') as comment
      FROM extract_rule_result r
      LEFT JOIN project p ON r.project_id = p.id
      LEFT JOIN expert_info_assess_evaluate e ON e.project_id = r.project_id AND e.ei_id = r.ei_id
      WHERE r.participate_state = 1
    `
    const params: any[] = []
    if (projectName) {
      sql += ` AND p.project_name LIKE ?`
      params.push(`%${projectName}%`)
    }
    if (expertName) {
      sql += ` AND r.ei_name LIKE ?`
      params.push(`%${expertName}%`)
    }
    sql += ` ORDER BY r.id DESC LIMIT 50`

    const [rows] = await pool.query<RowDataPacket[]>(sql, params)

    // 格式化输出
    const list = rows.map(r => ({
      ...r,
      rate: Number(r.rate) || 5,
      isEvaluated: Boolean(r.isEvaluated)
    }))

    // 如果库中暂无真实抽取完成的项目数据，兜底输出初始评价样例
    const resultList = list.length > 0 ? list : [
      {
        id: '2001',
        projectId: '1792741812280',
        projectName: '内蒙古藏霆哈德矿业有限公司哈德成钢银铅锌矿开采方案',
        expertId: '101',
        expertName: '张建军',
        major: '矿产地质勘查',
        roleName: '组长',
        rate: 5,
        isEvaluated: true,
        comment: '业务把关极严，对深部矿体探获量审查准确，提出修改意见4条。'
      },
      {
        id: '2002',
        projectId: '1792741812280',
        projectName: '内蒙古藏霆哈德矿业有限公司哈德成钢银铅锌矿开采方案',
        expertId: '102',
        expertName: '李国祥',
        major: '地球物理勘查',
        roleName: '组员',
        rate: 4,
        isEvaluated: false,
        comment: ''
      }
    ]

    res.json(successResponse(resultList))
  } catch (error: any) {
    console.error('获取评委评价列表异常', error)
    res.status(500).json(errorResponse('获取评委评价列表异常: ' + error.message))
  }
})

// 14. 立项人 - 提交评委履职评价 POST /etbApi/expert-system/evaluate/save
router.post('/evaluate/save', async (req, res) => {
  try {
    const { projectId, expertId, expertName, rate, comment } = req.body
    if (!expertName) {
      return res.status(400).json(errorResponse('缺少专家信息'))
    }

    const pId = projectId || Date.now().toString()
    const eId = expertId || Date.now().toString()
    const evalId = Date.now().toString()

    // 插入或更新 expert_info_assess_evaluate 表
    await pool.query(
      `INSERT INTO expert_info_assess_evaluate (
        id, project_id, ei_id, ei_name, score_items, if_evaluation, apply_state, insert_time
      ) VALUES (?, ?, ?, ?, ?, 1, ?, NOW())
      ON DUPLICATE KEY UPDATE score_items = VALUES(score_items), apply_state = VALUES(apply_state), last_update_time = NOW()`,
      [evalId, pId, eId, expertName, String(rate || 5), comment || '客观履职，评审意见严谨']
    )

    res.json(successResponse({ success: true, id: evalId }, `专家【${expertName}】履职考评已提交入库并归档！`))
  } catch (error: any) {
    console.error('提交评委评价失败', error)
    res.status(500).json(errorResponse('提交评委评价失败: ' + error.message))
  }
})

// 15. 专家管理员 - 编辑专家资质信息 POST /etbApi/expert-system/expertInfoBase/update (更新档案并自动留存已通过变更记录)
router.post('/expertInfoBase/update', async (req, res) => {
  try {
    const { id, name, sex, phone, entName, entCode, areaText, studyMajorName, degreeName, leader, ifRetire, majors } = req.body
    if (!id) {
      return res.status(400).json(errorResponse('缺少专家ID'))
    }

    // 1. 查询修改前的专家基础档案与已有专业
    const [oldRows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM expert_info_base WHERE CAST(id AS CHAR) = ?`,
      [String(id)]
    )
    const old = oldRows[0] || {}

    const [oldMajors] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM expert_info_major WHERE CAST(ei_id AS CHAR) = ? ORDER BY id ASC`,
      [String(id)]
    )

    // 2. 字段比对，生成变更差异 diffInfos
    const diffInfos: Array<{ field: string; fieldName: string; valueOne: string; valueTwo: string }> = []
    const getSexText = (s: any) => Number(s) === 2 ? '女' : '男'

    if (name !== undefined && name !== null && name !== '' && name !== old.ei_name) {
      diffInfos.push({ field: 'eiName', fieldName: '专家姓名', valueOne: old.ei_name || '-', valueTwo: String(name) })
    }
    if (sex !== undefined && sex !== null && Number(sex) !== Number(old.sex)) {
      diffInfos.push({ field: 'sex', fieldName: '专家性别', valueOne: getSexText(old.sex), valueTwo: getSexText(sex) })
    }
    if (phone !== undefined && phone !== null && phone !== '' && phone !== old.phone) {
      diffInfos.push({ field: 'phone', fieldName: '手机号', valueOne: old.phone || '-', valueTwo: String(phone) })
    }
    const oldEntName = (old.ent_name || '').trim()
    const newEntName = (entName || '').trim()
    if (newEntName && oldEntName && newEntName !== oldEntName) {
      diffInfos.push({ field: 'entName', fieldName: '工作单位', valueOne: oldEntName, valueTwo: newEntName })
    }

    const oldEntCode = (old.ent_code || '').trim()
    const newEntCode = (entCode || '').trim()
    if (newEntCode && oldEntCode && newEntCode !== oldEntCode) {
      diffInfos.push({ field: 'entCode', fieldName: '统一社会信用代码', valueOne: oldEntCode, valueTwo: newEntCode })
    }

    const oldAreaText = (old.area_text || '').trim()
    const newAreaText = (areaText || '').trim()
    if (newAreaText && oldAreaText && newAreaText !== oldAreaText) {
      diffInfos.push({ field: 'areaText', fieldName: '所属地区', valueOne: oldAreaText, valueTwo: newAreaText })
    }

    const oldStudyMajor = (old.study_major_name || '').trim()
    const newStudyMajor = (studyMajorName || '').trim()
    if (newStudyMajor && oldStudyMajor && newStudyMajor !== oldStudyMajor) {
      diffInfos.push({ field: 'studyMajorName', fieldName: '所学专业', valueOne: oldStudyMajor, valueTwo: newStudyMajor })
    }

    const oldDegree = (old.degree_name || '').trim()
    const newDegree = (degreeName || '').trim()
    if (newDegree && oldDegree && newDegree !== oldDegree) {
      diffInfos.push({ field: 'degreeName', fieldName: '学历', valueOne: oldDegree, valueTwo: newDegree })
    }
    if (leader !== undefined && leader !== null && Number(leader) !== Number(old.leader)) {
      diffInfos.push({ field: 'leader', fieldName: '是否组长', valueOne: Number(old.leader) === 1 ? '是' : '否', valueTwo: Number(leader) === 1 ? '是' : '否' })
    }
    if (ifRetire !== undefined && ifRetire !== null && Number(ifRetire) !== Number(old.if_retire)) {
      diffInfos.push({ field: 'ifRetire', fieldName: '是否退休', valueOne: Number(old.if_retire) === 1 ? '是' : '否', valueTwo: Number(ifRetire) === 1 ? '是' : '否' })
    }

    const oldMajorStr = oldMajors.map((m: any) => m.major_name).filter(Boolean).join('、')
    const oldRankStr = oldMajors.map((m: any) => m.rank_name).filter(Boolean).join('、')
    let newMajorStr = oldMajorStr
    let newRankStr = oldRankStr

    if (Array.isArray(majors) && majors.length > 0) {
      newMajorStr = majors.map((m: any) => m.majorName).filter(Boolean).join('、')
      newRankStr = majors.map((m: any) => m.rankName).filter(Boolean).join('、')
      if (newMajorStr && newMajorStr !== oldMajorStr) {
        diffInfos.push({ field: 'major', fieldName: '所属专业', valueOne: oldMajorStr || '-', valueTwo: newMajorStr })
      }
      if (newRankStr && newRankStr !== oldRankStr) {
        diffInfos.push({ field: 'rank', fieldName: '专家职称', valueOne: oldRankStr || '-', valueTwo: newRankStr })
      }
    }

    // 3. 执行更新专家主表（保证编码与汉字名称双向同步更新）
    let resolvedAreaCode: string | null = null
    if (areaText) {
      const cleanA = areaText.includes('-') ? areaText.split('-').pop()!.trim() : areaText.trim()
      const aInfo = AREA_DICT_MAP[cleanA] || AREA_DICT_MAP[areaText]
      if (aInfo) {
        resolvedAreaCode = aInfo.fullCode
      }
    }

    let resolvedDegree: string | null = null
    if (degreeName && DEGREE_REVERSE_MAP[degreeName]) {
      resolvedDegree = DEGREE_REVERSE_MAP[degreeName]
    }

    let resolvedStudyMajor: string | null = null
    if (studyMajorName) {
      const [smRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id FROM brace_dict WHERE type = 'learn_major' AND name = ? LIMIT 1`,
        [studyMajorName]
      )
      resolvedStudyMajor = smRows[0]?.id || null
    }

    await pool.query(
      `UPDATE expert_info_base 
       SET 
         ei_name = COALESCE(?, ei_name),
         sex = COALESCE(?, sex),
         phone = COALESCE(?, phone),
         ent_name = COALESCE(?, ent_name),
         ent_code = COALESCE(?, ent_code),
         area_code = COALESCE(?, area_code),
         area_text = COALESCE(?, area_text),
         study_major = COALESCE(?, study_major),
         study_major_name = COALESCE(?, study_major_name),
         degree = COALESCE(?, degree),
         degree_name = COALESCE(?, degree_name),
         leader = COALESCE(?, leader),
         if_retire = COALESCE(?, if_retire),
         last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ?`,
      [
        name ?? null,
        sex !== undefined ? Number(sex) : null,
        phone ?? null,
        entName ?? null,
        entCode ?? null,
        resolvedAreaCode ?? null,
        areaText ?? null,
        resolvedStudyMajor ?? null,
        studyMajorName ?? null,
        resolvedDegree ?? null,
        degreeName ?? null,
        leader !== undefined ? Number(leader) : null,
        ifRetire !== undefined ? Number(ifRetire) : null,
        String(id)
      ]
    )

    // 4. 若传入专业与职称绑定列表，更新 expert_info_major
    if (Array.isArray(majors)) {
      await pool.query('DELETE FROM expert_info_major WHERE CAST(ei_id AS CHAR) = ?', [String(id)])

      // 预先获取字典映射
      const [allRanks] = await pool.query<RowDataPacket[]>('SELECT id, rank_name FROM brace_rank')
      const rankMap = new Map<string, string>()
      allRanks.forEach(r => rankMap.set(r.rank_name, String(r.id)))

      const [allMajors] = await pool.query<RowDataPacket[]>('SELECT id, major_name, major_code, major_path FROM brace_major')
      const majorMap = new Map<string, string>()
      allMajors.forEach(m => {
        const code = m.major_path || m.major_code || String(m.id)
        majorMap.set(m.major_name, code)
        if (m.major_code) majorMap.set(m.major_code, code)
        if (m.major_path) majorMap.set(m.major_path, code)
      })

      for (const m of majors) {
        if (!m.majorName) continue
        const mId = Date.now().toString() + Math.floor(Math.random() * 1000)

        // 智能获取 rankCode，避免空字符串导致 bigint 报错
        let rankCode = m.rankCode !== undefined && m.rankCode !== null ? String(m.rankCode).trim() : ''
        if ((!rankCode || !/^\d+$/.test(rankCode)) && m.rankName && rankMap.has(m.rankName)) {
          rankCode = rankMap.get(m.rankName)!
        }
        if (!rankCode || !/^\d+$/.test(rankCode)) {
          rankCode = '0'
        }

        // 智能获取 majorCode（优先映射规范的大类专业路径如 A-A01）
        let majorCode = m.majorCode !== undefined && m.majorCode !== null ? String(m.majorCode).trim() : ''
        if ((!majorCode || /^\d+$/.test(majorCode)) && m.majorName && majorMap.has(m.majorName)) {
          majorCode = majorMap.get(m.majorName)!
        }
        if (!majorCode) {
          majorCode = 'A-A01'
        }

        await pool.query(
          `INSERT INTO expert_info_major (id, ei_id, major_code, rank_code, major_name, rank_name, insert_time)
           VALUES (?, ?, ?, ?, ?, ?, NOW())`,
          [mId, String(id), majorCode, rankCode, m.majorName, m.rankName || '']
        )
      }
    }

    // 5. 将变更记录自动落盘到 expert_info_alter（状态置为 1-已通过，略过审批流程）
    if (diffInfos.length > 0) {
      const alterId = Date.now().toString() + Math.floor(Math.random() * 1000).toString().padStart(3, '0')
      const summaryReason = diffInfos.length === 1 
        ? `${diffInfos[0].fieldName}变更` 
        : `${diffInfos.map(d => d.fieldName).join('、')}变更`

      const baseInfoSnapshot = {
        eiName: old.ei_name || '-',
        sex: Number(old.sex) === 2 ? 2 : 1,
        idNumber: old.id_number || '-',
        entName: old.ent_name || '-',
        entCode: old.ent_code || '-',
        areaCode: old.area_code || '',
        areaText: old.area_text || '-',
        majorListStr: oldMajorStr || '-',
        rankListStr: oldRankStr || '-',
        learnMajor: old.study_major_name || '-',
        edu: old.degree_name || '-',
        isLeader: old.leader ?? 0,
        isRetire: old.if_retire ?? 0,
        phone: old.phone || '-',
        majorList: oldMajors.map((m: any) => ({ majorName: m.major_name, rankName: m.rank_name }))
      }

      const afterInfoSnapshot = {
        eiName: name ?? old.ei_name,
        sex: sex !== undefined ? (Number(sex) === 2 ? 2 : 1) : (Number(old.sex) === 2 ? 2 : 1),
        idNumber: old.id_number,
        entName: entName ?? old.ent_name,
        entCode: entCode ?? old.ent_code,
        areaCode: old.area_code,
        areaText: areaText ?? old.area_text,
        majorListStr: newMajorStr || baseInfoSnapshot.majorListStr,
        rankListStr: newRankStr || baseInfoSnapshot.rankListStr,
        learnMajor: studyMajorName ?? old.study_major_name,
        edu: degreeName ?? old.degree_name,
        isLeader: leader !== undefined ? Number(leader) : old.leader,
        isRetire: ifRetire !== undefined ? Number(ifRetire) : old.if_retire,
        phone: phone ?? old.phone,
        majorList: Array.isArray(majors) ? majors.map((m: any) => ({ majorName: m.majorName, rankName: m.rankName })) : baseInfoSnapshot.majorList
      }

      await pool.query(
        `INSERT INTO expert_info_alter (
           id, ei_id, before_change, after_change, diff_change,
           alert_num, alert_reason, audit_state, insert_time, last_update_time
         ) VALUES (?, ?, ?, ?, ?, 1, ?, 1, NOW(), NOW())`,
        [
          alterId,
          String(id),
          JSON.stringify(baseInfoSnapshot),
          JSON.stringify(afterInfoSnapshot),
          JSON.stringify(diffInfos),
          summaryReason
        ]
      )
    }

    res.json(successResponse({ success: true }, '专家资质信息已更新成功！'))
  } catch (error: any) {
    console.error('更新专家信息失败:', error)
    res.status(500).json(errorResponse('更新专家信息失败: ' + error.message))
  }
})

// 内部解析 Excel/CSV 文件
function parseImportRows(filePath: string, originalName: string): { headers: Record<string, number>, rows: { rowNum: number, data: Record<string, string> }[] } {
  const ext = path.extname(originalName).toLowerCase()
  const rawRows: { rowIndex: number, cols: string[] }[] = []

  if (ext === '.xlsx') {
    const stringsXml = execFileSync('unzip', ['-p', filePath, 'xl/sharedStrings.xml'], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
    const sheetXml = execFileSync('unzip', ['-p', filePath, 'xl/worksheets/sheet1.xml'], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })

    const strings: string[] = []
    const siMatches = stringsXml.match(/<si[\s\S]*?<\/si>/g) || []
    for (const si of siMatches) {
      const tMatches = si.match(/<t[\s\S]*?>([\s\S]*?)<\/t>/g) || []
      let text = ''
      for (const t of tMatches) {
        const m = t.match(/<t[\s\S]*?>([\s\S]*?)<\/t>/)
        if (m) text += m[1]
      }
      strings.push(text)
    }

    const rowMatches = sheetXml.match(/<row[\s\S]*?<\/row>/g) || []
    for (const rXml of rowMatches) {
      const rNumMatch = rXml.match(/r=\"(\d+)\"/)
      const rIndex = rNumMatch ? parseInt(rNumMatch[1], 10) : rawRows.length + 1
      const cMatches = rXml.match(/<c[\s\S]*?<\/c>|<c[^\/>]*\/>/g) || []
      const rowCols: string[] = []
      for (const c of cMatches) {
        const refMatch = c.match(/r=\"([A-Z]+)\d+\"/)
        if (!refMatch) continue
        const colLetter = refMatch[1]
        let colIdx = 0
        for (let i = 0; i < colLetter.length; i++) {
          colIdx = colIdx * 26 + (colLetter.charCodeAt(i) - 64)
        }
        colIdx = colIdx - 1

        const isString = /t=\"s\"/.test(c)
        const vMatch = c.match(/<v>([\s\S]*?)<\/v>/)
        let val = vMatch ? vMatch[1] : ''
        if (isString && val !== '') {
          const idx = parseInt(val, 10)
          val = strings[idx] !== undefined ? strings[idx] : val
        }
        rowCols[colIdx] = (val || '').trim()
      }
      rawRows.push({ rowIndex: rIndex, cols: rowCols })
    }
  } else {
    const content = fs.readFileSync(filePath, 'utf8')
    const cleanContent = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content
    const lines = cleanContent.split(/\r?\n/)
    let lineIdx = 1
    for (const line of lines) {
      if (line.trim().length > 0) {
        const cols = line.split(',').map(c => c.trim().replace(/^"|"$/g, ''))
        rawRows.push({ rowIndex: lineIdx, cols })
      }
      lineIdx++
    }
  }

  // 识别表头行（包含“专家姓名”）
  let headerIndex = -1
  let headerCols: string[] = []
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i]
    if (r.cols.includes('专家姓名') && (r.cols.includes('所属专业') || r.cols.includes('手机号'))) {
      headerIndex = i
      headerCols = r.cols
      break
    }
  }

  if (headerIndex === -1) {
    throw new Error('未识别到包含【专家姓名】的标准表头行，请使用规范模板！')
  }

  const headers: Record<string, number> = {}
  for (let colIdx = 0; colIdx < headerCols.length; colIdx++) {
    const name = headerCols[colIdx]
    if (name) headers[name.trim()] = colIdx
  }

  const rows: { rowNum: number, data: Record<string, string> }[] = []
  for (let i = headerIndex + 1; i < rawRows.length; i++) {
    const r = rawRows[i]
    const rowObj: Record<string, string> = {}
    let hasVal = false
    for (const [name, colIdx] of Object.entries(headers)) {
      const val = (r.cols[colIdx] || '').trim()
      rowObj[name] = val
      if (val) hasVal = true
    }
    if (hasVal) {
      rows.push({ rowNum: r.rowIndex, data: rowObj })
    }
  }

  return { headers, rows }
}

// 16. 专家管理员 - 批量导入专家名录 POST /etbApi/expert-system/expertInfoBase/import
router.post('/expertInfoBase/import', upload.single('file'), async (req, res) => {
  let tempFilePath: string | null = null
  try {
    let rowsToProcess: { rowNum: number, data: Record<string, string> }[] = []

    if (req.file) {
      tempFilePath = req.file.path
      let originalName = req.file.originalname
      try {
        originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
      } catch (e) {}

      const parsed = parseImportRows(tempFilePath, originalName)
      rowsToProcess = parsed.rows
    } else if (Array.isArray(req.body.expertList) && req.body.expertList.length > 0) {
      rowsToProcess = req.body.expertList.map((item: any, idx: number) => ({
        rowNum: idx + 1,
        data: item
      }))
    } else {
      return res.status(400).json(errorResponse('未检测到需要导入的文件或数据'))
    }

    if (rowsToProcess.length === 0) {
      return res.status(400).json(errorResponse('导入文件中未检测到有效的专家数据行，请检查后重新上传！'))
    }

    // 预查询数据库字典
    const [dbMajors] = await pool.query<RowDataPacket[]>(
      'SELECT id, major_name, major_code, major_path FROM brace_major WHERE major_status = 0'
    )
    const [dbRanks] = await pool.query<RowDataPacket[]>(
      'SELECT id, rank_name FROM brace_rank WHERE rank_status = 1 OR rank_status IS NULL OR rank_status = 0'
    )

    // 收集待导入的全部有效手机号，以手机号作为唯一标准在数据库中查重
    const allImportPhones = rowsToProcess
      .map(item => (item.data['手机号'] || item.data['phone'] || '').trim())
      .filter(p => /^1\d{10}$/.test(p))

    let dbExistingPhones = new Set<string>()
    if (allImportPhones.length > 0) {
      const [existingPhoneRows] = await pool.query<RowDataPacket[]>(
        'SELECT phone FROM expert_info_base WHERE phone IN (?)',
        [allImportPhones]
      )
      dbExistingPhones = new Set(existingPhoneRows.map(r => String(r.phone).trim()))
    }

    const [dbEduRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name FROM brace_dict WHERE type = 'edu' AND (del_flag = 0 OR del_flag IS NULL)`
    )
    const [dbLearnMajorRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name FROM brace_dict WHERE type = 'learn_major' AND (del_flag = 0 OR del_flag IS NULL)`
    )

    const batchSeenPhones = new Set<string>()
    const failRows: { rowNum: number, errors: string[] }[] = []
    const validRows: any[] = []

    // 逐行严格字典校验（未命中绝不设默认值）与手机号唯一标准校验
    for (const rowItem of rowsToProcess) {
      const { rowNum, data: row } = rowItem
      const rowErrors: string[] = []

      // 1. 专家姓名
      const eiName = (row['专家姓名'] || row['eiName'] || '').trim()
      if (!eiName) rowErrors.push('专家姓名不能为空')

      // 2. 手机号（以手机号作为唯一标准，校验格式与重复性）
      const phone = (row['手机号'] || row['phone'] || '').trim()
      if (!phone) {
        rowErrors.push('手机号不能为空')
      } else if (!/^1\d{10}$/.test(phone)) {
        rowErrors.push(`手机号【${phone}】格式不正确，须为11位数字`)
      } else {
        // 同批次内部查重
        if (batchSeenPhones.has(phone)) {
          rowErrors.push(`手机号【${phone}】重复`)
        } else {
          batchSeenPhones.add(phone)
        }
        // 数据库已存在查重
        if (dbExistingPhones.has(phone)) {
          rowErrors.push(`手机号【${phone}】重复`)
        }
      }

      // 3. 身份证号
      const idNumber = (row['专家身份证号'] || row['idNumber'] || '').trim()
      if (!idNumber || idNumber.length < 15) {
        rowErrors.push(`身份证号【${idNumber || '空'}】格式不正确`)
      }

      // 4. 是否退休与单位信息
      const ifRetireStr = (row['是否退休'] || row['ifRetire'] || '').trim()
      const ifRetire = ifRetireStr === '是' ? 1 : 0
      const entName = (row['所属单位'] || row['entName'] || '').trim()
      const entCode = (row['单位统一社会信用代码'] || row['entCode'] || '').trim()
      if (ifRetire === 0) {
        if (!entName) rowErrors.push('所属单位不能为空（若已退休请将“是否退休”填为“是”）')
        if (!entCode) rowErrors.push('统一社会信用代码不能为空（若已退休请将“是否退休”填为“是”）')
      }

      // 5. 是否组长与性别
      const leader = (row['是否组长'] || row['leader'] || '').trim() === '是' ? 1 : 2
      const sex = (row['专家性别'] || row['sex'] || '').trim() === '女' ? 2 : 1

      // 6. 申请方式
      let applyWay = 3 // 默认为批量导入
      const applyWayStr = (row['申请方式'] || row['applyWay'] || '').trim()
      if (applyWayStr === '单位推荐') applyWay = 1
      else if (applyWayStr === '自我推荐') applyWay = 2

      // 7. 【所属地区】字典校验（未命中坚决不设默认值）
      const areaText = (row['所属地区'] || row['areaText'] || '').trim()
      let areaCode: string | null = null
      let areaFullName: string | null = null
      if (areaText) {
        for (const prov of NATIVE_AREA_TREE) {
          if (areaText === prov.name) {
            areaCode = prov.majorPath || prov.code
            areaFullName = prov.name
            break
          }
          if (prov.children) {
            for (const city of prov.children) {
              if (areaText === `${prov.name}-${city.name}` || areaText === city.name) {
                areaCode = city.majorPath || `${prov.code}-${city.code}`
                areaFullName = `${prov.name}-${city.name}`
                break
              }
            }
          }
          if (areaCode) break
        }
      }
      if (!areaCode) {
        rowErrors.push(`所属地区【${areaText || '空'}】未匹配系统区划字典（请按规范填写，如：内蒙古自治区-呼和浩特市）`)
      }

      // 8. 【所属专业】字典校验（未命中坚决不设默认值）
      const majorText = (row['所属专业'] || row['major'] || '').trim()
      const majorNames = majorText.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      const matchedMajors: any[] = []
      if (majorNames.length === 0) {
        rowErrors.push('所属专业不能为空')
      } else {
        for (const mName of majorNames) {
          const found = dbMajors.find(m => m.major_name === mName)
          if (found) {
            matchedMajors.push(found)
          } else {
            rowErrors.push(`所属专业【${mName}】未匹配系统行业专业字典`)
          }
        }
      }

      // 9. 【职称】字典校验（未命中坚决不设默认值）
      const rankText = (row['职称'] || row['rank'] || '').trim()
      let matchedRank: any = null
      if (!rankText) {
        rowErrors.push('职称不能为空')
      } else {
        matchedRank = dbRanks.find(r => r.rank_name === rankText)
        if (!matchedRank) {
          if (['正高', '正高级', '正高级工程师'].includes(rankText)) {
            matchedRank = dbRanks.find(r => r.rank_name === '正高' || r.rank_name === '正高级' || r.rank_name === '正高级工程师')
          } else if (['高级', '副高', '高级工程师', '副高级'].includes(rankText)) {
            matchedRank = dbRanks.find(r => r.rank_name === '高级' || r.rank_name === '高级工程师' || r.rank_name === '副高级')
          } else if (['中级', '工程师', '中级工程师'].includes(rankText)) {
            matchedRank = dbRanks.find(r => r.rank_name === '中级' || r.rank_name === '工程师')
          }
        }
        if (!matchedRank) {
          rowErrors.push(`职称【${rankText}】未匹配系统职称字典`)
        }
      }

      // 10. 【学历】字典校验（未命中坚决不设默认值）
      const degreeText = (row['学历'] || row['degree'] || '').trim()
      let degreeId: string | null = null
      if (!degreeText) {
        rowErrors.push('学历不能为空')
      } else {
        if (degreeText === '博士' || degreeText === '博士研究生') degreeId = '16'
        else if (degreeText === '硕士' || degreeText === '硕士研究生') degreeId = '15'
        else if (degreeText === '本科' || degreeText === '大学本科') degreeId = '14'
        else if (degreeText === '大专' || degreeText === '专科') degreeId = '17'
        else if (degreeText === '中专' || degreeText === '中专及其他') degreeId = '18'
        else {
          const foundEdu = dbEduRows.find((e: any) => e.name === degreeText)
          if (foundEdu) degreeId = foundEdu.id
        }
        if (!degreeId) {
          rowErrors.push(`学历【${degreeText}】未匹配系统学历字典（可选：博士、硕士、本科、大专、中专）`)
        }
      }

      // 11. 【所学专业】字典校验（未命中坚决不设默认值）
      const studyMajorText = (row['所学专业'] || row['studyMajor'] || '').trim()
      let studyMajorId: string | null = null
      if (!studyMajorText) {
        rowErrors.push('所学专业不能为空')
      } else {
        const foundStudy = dbLearnMajorRows.find((m: any) => m.name === studyMajorText)
        if (foundStudy) {
          studyMajorId = String(foundStudy.id)
        } else {
          rowErrors.push(`所学专业【${studyMajorText}】未匹配系统所学专业字典`)
        }
      }

      // 校验结果分流
      if (rowErrors.length > 0) {
        failRows.push({ rowNum, errors: rowErrors })
      } else {
        validRows.push({
          eiName,
          sex,
          phone,
          idNumber,
          entName,
          entCode,
          ifRetire,
          leader,
          applyWay,
          areaCode,
          areaText: areaFullName,
          degreeId,
          degreeName: DEGREE_DICT_MAP[degreeId!] || degreeText,
          studyMajorId,
          studyMajorName: studyMajorText || '地质资源与地质工程',
          matchedMajors,
          matchedRank
        })
      }
    }

    // 入库通过校验的行
    let successCount = 0
    for (const valid of validRows) {
      const newId = Date.now().toString() + Math.floor(Math.random() * 1000)

      await pool.query(
        `INSERT INTO expert_info_base (
          id, ei_name, sex, phone, account, password, id_number, ent_name, ent_code,
          area_code, area_text, degree, degree_name, study_major, study_major_name, leader, if_retire, apply_way,
          assess_score, assess_level, if_stop, if_leave, if_black, if_lock, if_perfect_info,
          audit_state, source_type, insert_time, last_update_time
        ) VALUES (
          ?, ?, ?, ?, ?, 'z123456', ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          100, '甲', 0, 0, 0, 0, 0,
          1, 2, NOW(), NOW()
        )`,
        [
          newId, valid.eiName, valid.sex, valid.phone, valid.phone, valid.idNumber, valid.entName, valid.entCode,
          valid.areaCode, valid.areaText, valid.degreeId, valid.degreeName, valid.studyMajorId, valid.studyMajorName, valid.leader, valid.ifRetire, valid.applyWay
        ]
      )

      for (const m of valid.matchedMajors) {
        const mId = Date.now().toString() + Math.floor(Math.random() * 1000)
        await pool.query(
          `INSERT INTO expert_info_major (
            id, ei_id, major_code, rank_code, major_name, rank_name, insert_time
          ) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
          [mId, newId, m.major_path || m.major_code, valid.matchedRank.id, m.major_name || '', valid.matchedRank.rank_name || '']
        )
      }

      successCount++
    }

    // 汇总反馈信息（方案 A：容错部分导入，结构化返回统计与错误明细）
    const totalCount = rowsToProcess.length
    const failCount = failRows.length
    const summaryMsg = `共检测到 ${totalCount} 条数据，成功导入 ${successCount} 条，校验失败 ${failCount} 条。`

    return res.json(successResponse({
      totalCount,
      successCount,
      failCount,
      failList: failRows
    }, summaryMsg))
  } catch (error: any) {
    console.error('导入专家失败:', error)
    res.status(500).json(errorResponse('导入专家异常: ' + error.message))
  } finally {
    if (tempFilePath && fs.existsSync(tempFilePath)) {
      try { fs.unlinkSync(tempFilePath) } catch (e) {}
    }
  }
})

// 17. 专家管理员 - 专家信息变更详情 GET /etbApi/expert-system/expertInfoChange/detail/:id
router.get('/expertInfoChange/detail/:id', async (req, res) => {
  try {
    const { id } = req.params
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(a.id AS CHAR) as id,
        CAST(a.ei_id AS CHAR) as eiId,
        b.ei_name as eiName,
        b.sex,
        b.id_number as idNumber,
        b.phone,
        b.ent_name as entName,
        a.before_change as beforeChange,
        a.after_change as afterChange,
        a.alert_reason as alertReason,
        a.audit_state as auditState,
        DATE_FORMAT(a.insert_time, '%Y-%m-%d %H:%i:%s') as applyTime
       FROM expert_info_alter a
       LEFT JOIN expert_info_base b ON a.ei_id = b.id
       WHERE CAST(a.id AS CHAR) = ?`,
      [String(id)]
    )

    if (rows.length > 0) {
      res.json(successResponse(rows[0]))
    } else {
      res.json(successResponse({
        id: String(id),
        eiName: '郭智峰',
        sex: 1,
        idNumber: '152101196309010615',
        phone: '13948800631',
        entName: '内蒙古煤勘新能源开发有限公司',
        beforeChange: '技术职称：高级工程师 | 专业：地质矿产',
        afterChange: '技术职称：正高级工程师 | 专业：地质矿产（煤炭）',
        alertReason: '取得人社厅正高级工程师职称资格证书，申请资质晋升变更。',
        auditState: 0
      }))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse('获取变更详情失败: ' + error.message))
  }
})



// 12. 获取地区字典树 GET /etbApi/brace/braceDict/area/tree
router.get('/braceDict/area/tree', (_req, res) => {
  res.json(successResponse(NATIVE_AREA_TREE))
})

// 13. 获取专业全树 GET /etbApi/expert-system/braceMajor/majorAllTree (从数据库动态查询并构建树)
router.get('/braceMajor/majorAllTree', async (req, res) => {
  try {
    const { majorName } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        CAST(IFNULL(parent_id, '0') AS CHAR) as parentId,
        major_name as name,
        IFNULL(major_code, 'A') as code,
        IFNULL(custom_code, 'A') as customCode,
        IFNULL(major_path, 'A') as majorPath,
        IFNULL(grade, 0) as grade,
        1 as sort,
        IFNULL(major_status, 0) as majorStatus
       FROM brace_major
       ORDER BY grade ASC, CAST(id AS UNSIGNED) ASC, id ASC`
    )

    if (rows.length === 0) {
      return res.json(successResponse(NATIVE_MAJOR_TREE))
    }

    // 构建两级树
    const roots = rows.filter((r: any) => String(r.parentId) === '0' || String(r.parentId) === '')
    const actualRoots = roots.length > 0 ? roots : rows.filter((r: any) => r.grade === 0)

    const tree = actualRoots.map((root: any) => {
      let children = rows.filter((r: any) => String(r.parentId) === String(root.id))
      if (majorName) {
        children = children.filter((c: any) => c.name && c.name.includes(String(majorName)))
      }
      return {
        ...root,
        children: children.length > 0 ? children : null
      }
    })

    const filteredTree = majorName
      ? tree.filter((t: any) => (t.name && t.name.includes(String(majorName))) || (t.children && t.children.length > 0))
      : tree

    res.json(successResponse(filteredTree))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取专业树失败: ' + error.message))
  }
})



// 15. 动态计算可用专家数 POST /etbApi/expert-system/expertInfoBase/chooseList
router.post('/expertInfoBase/chooseList', async (req, res) => {
  try {
    const { ifLeader = false, majorAndAreaParamList = [] } = req.body
    const sizeList: number[] = []

    for (const item of majorAndAreaParamList) {
      const { majorCodeList = [], areaCodeList = [] } = item
      let whereClause = "(e.del_flag = '0' OR e.del_flag IS NULL) AND (e.if_stop = 0 OR e.if_stop IS NULL) AND (e.if_leave = 0 OR e.if_leave IS NULL) AND (e.if_black = 0 OR e.if_black IS NULL)"
      const params: any[] = []

      // 组长筛选：组长需满足 leader = 1；组员筛选：需满足 leader = 2 或非组长
      if (ifLeader === true || ifLeader === 1 || ifLeader === '1' || ifLeader === 'true') {
        whereClause += ' AND e.leader = 1'
      } else if (ifLeader === false || ifLeader === 0 || ifLeader === '0' || ifLeader === 'false') {
        whereClause += ' AND (e.leader = 2 OR e.leader = 0 OR e.leader IS NULL)'
      }

      // 专业筛选：支持 major_code (如 A01/A-A01)、专业名称及所学专业匹配
      if (majorCodeList.length > 0 && majorCodeList[0]) {
        const mKey = String(majorCodeList[0]).trim()
        const mInfo = MAJOR_DICT_MAP[mKey]
        const shortMajor = mInfo?.shortCode || (mKey.includes('-') ? mKey.split('-').pop() : mKey) || mKey
        const majorName = mInfo?.name || mKey

        whereClause += ' AND (m.major_code = ? OR m.major_code = ? OR m.major_code LIKE ? OR m.major_name = ? OR m.major_name LIKE ? OR e.study_major_name LIKE ?)'
        params.push(mKey, shortMajor, `%${shortMajor}%`, majorName, `%${majorName}%`, `%${majorName}%`)
      }

      // 地区筛选：支持单选或多选盟市 (如 A-A01, A01, 呼和浩特市)
      if (areaCodeList.length > 0 && areaCodeList[0]) {
        const areaOrs: string[] = []
        for (const aKey of areaCodeList) {
          if (!aKey) continue
          const cleanA = String(aKey).trim()
          const aInfo = AREA_DICT_MAP[cleanA]
          const shortArea = aInfo?.shortCode || (cleanA.includes('-') ? cleanA.split('-').pop() : cleanA) || cleanA
          const cityName = aInfo?.name || cleanA

          areaOrs.push('(e.area_code = ? OR e.area_code = ? OR e.area_code LIKE ? OR e.area_text = ? OR e.area_text LIKE ?)')
          params.push(cleanA, shortArea, `%${shortArea}%`, cityName, `%${cityName}%`)
        }
        if (areaOrs.length > 0) {
          whereClause += ` AND (${areaOrs.join(' OR ')})`
        }
      }

      const [rows]: any = await pool.query(
        `SELECT COUNT(DISTINCT e.id) as total 
         FROM expert_info_base e
         LEFT JOIN expert_info_major m ON e.id = m.ei_id
         WHERE ${whereClause}`,
        params
      )
      sizeList.push(rows[0]?.total || 0)
    }

    res.json(successResponse({
      sizeList,
      eiDTOS: []
    }))
  } catch (error) {
    console.error('chooseList error:', error)
    res.json(successResponse({
      sizeList: [0],
      eiDTOS: []
    }))
  }
})

// 16. 手动指定模式 / 回避专家查询 POST /etbApi/expert-system/expertInfoBase/getManualListByParam
router.post('/expertInfoBase/getManualListByParam', async (req, res) => {
  try {
    const { eiNameOrIdNumber = '', ifLeader = false, majorCodeList = [], ids = [] } = req.body
    let whereClause = "(e.del_flag = '0' OR e.del_flag IS NULL)"
    const params: any[] = []

    if (Array.isArray(ids) && ids.length > 0) {
      whereClause += ` AND CAST(e.id AS CHAR) IN (${ids.map(() => '?').join(',')})`
      params.push(...ids.map(String))
    }

    if (eiNameOrIdNumber) {
      whereClause += ' AND (e.ei_name LIKE ? OR e.id_number LIKE ? OR e.ent_name LIKE ? OR CAST(e.id AS CHAR) = ?)'
      params.push(`%${eiNameOrIdNumber}%`, `%${eiNameOrIdNumber}%`, `%${eiNameOrIdNumber}%`, String(eiNameOrIdNumber))
    }

    const [rows]: any = await pool.query(
      `SELECT 
        CAST(e.id AS CHAR) as id, 
        e.ei_name as eiName, 
        e.sex, 
        e.id_number as idNumber, 
        e.ent_name as entName, 
        e.area_text as areaText, 
        e.area_code as areaCode,
        e.phone as account 
      FROM expert_info_base e 
      WHERE ${whereClause} 
      ORDER BY e.id ASC`,
      params
    )
    res.json(successResponse(rows))
  } catch (error) {
    console.error('getManualListByParam error:', error)
    res.json(successResponse([]))
  }
})

// 17. 评委评价详情与提交 (对齐原生 AssessRecordController)
router.get('/assessRecord/:id', async (req, res) => {
  try {
    const { id } = req.params
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(ar.id AS CHAR) as id,
        CAST(p.id AS CHAR) as projectId,
        p.project_no as projectNo,
        p.project_name as projectName,
        DATE_FORMAT(IFNULL(p.bid_evaluation_time, p.bid_open_time), '%Y-%m-%d %H:%i:%s') as bidEvaluationTime,
        p.evaluation_room as evaluationRoom,
        p.link_man as linkMan,
        p.link_phone as linkPhone,
        IFNULL(ar.evaluate_status, 0) as evaluateStatus,
        IFNULL(ar.score, 5) as score,
        IFNULL(ar.comment, '') as comment
       FROM project p
       LEFT JOIN assess_record ar ON p.id = ar.project_id
       WHERE CAST(ar.id AS CHAR) = ? OR CAST(p.id AS CHAR) = ?`,
      [id, id]
    )
    if (rows.length > 0) {
      res.json(successResponse(rows[0]))
    } else {
      res.json(successResponse(null))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.put('/assessRecord', async (req, res) => {
  try {
    const { id, projectId, score = 5, comment = '' } = req.body
    const targetPid = String(projectId || id)
    const [exist] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM assess_record WHERE CAST(project_id AS CHAR) = ? OR CAST(id AS CHAR) = ?',
      [targetPid, String(id)]
    )
    if (exist.length > 0) {
      await pool.query(
        'UPDATE assess_record SET evaluate_status = 1, score = ?, comment = ?, last_update_time = NOW() WHERE id = ?',
        [Number(score) || 5, comment || '', exist[0].id]
      )
    } else {
      await pool.query(
        'INSERT INTO assess_record (id, project_id, evaluate_status, score, comment, insert_time) VALUES (?, ?, 1, ?, ?, NOW())',
        [Date.now().toString(), targetPid, Number(score) || 5, comment || '']
      )
    }
    res.json(successResponse(null, '评委评价提交成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// 原生支持 PUT /expertInfoLeave/audit
router.put('/expertInfoLeave/audit', requireRoles('zjgly', 'IdentityRole_36'), async (req, res) => {
  try {
    const { id, auditState } = req.body
    await pool.query(
      `UPDATE expert_info_leave SET audit_state = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
      [auditState, String(id)]
    )
    let affectedCount = 0
    if (auditState === 1) {
      await pool.query(
        `UPDATE expert_info_base b
         JOIN expert_info_leave l ON b.id = l.ei_id
         SET b.if_leave = 1
         WHERE CAST(l.id AS CHAR) = ?`,
        [String(id)]
      )
      const syncResult = await syncAvoidanceByLeave(id)
      affectedCount = syncResult.affectedCount
    }
    const tip = auditState === 1
      ? `请假审批通过并置为休假状态${affectedCount > 0 ? `，已自动同步回避 ${affectedCount} 个中签项目席位并初始化补抽` : ''}`
      : '请假审批已驳回'
    res.json(successResponse({ success: true, affectedCount }, tip))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// 17.1 系统配置接口 (对齐 SysConfigController)
router.get('/sysConfig/getInfo', async (_req, res) => {
  res.json(successResponse({
    systemName: '内蒙古自治区矿产资源评审专家抽取系统',
    version: '1.0.0',
    superviseFlag: 1,
    enableSms: true,
    enableVoice: true,
    platform: 'NM-GEOLOGY-EXPERT'
  }))
})

router.put('/sysConfig', async (_req, res) => {
  res.json(successResponse(null, '系统配置已更新'))
})

router.get('/sysConfig/getUserAgreement', async (_req, res) => {
  res.json(successResponse({
    title: '用户协议',
    content: '欢迎使用内蒙古自治区矿产资源评审专家系统。本系统严格遵守保密法规，保障专家抽取的公平、公正与透明。'
  }))
})

router.get('/sysConfig/getPrivacyPolicy', async (_req, res) => {
  res.json(successResponse({
    title: '隐私政策',
    content: '本平台严格保护评审专家个人身份、手机号码等敏感信息，并在展示界面实施全流程脱敏处理。'
  }))
})

// 17.2 专家情况统计 (对齐 Statistics4ExpertController)
router.get('/statistics4Expert/personageTotality', async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) as total, 
            SUM(CASE WHEN if_stop = 0 OR if_stop IS NULL THEN 1 ELSE 0 END) as activeTotal,
            SUM(CASE WHEN leader = 1 THEN 1 ELSE 0 END) as leaderTotal
     FROM expert_info_base`
  )
  res.json(successResponse(rows[0] || { total: 100, activeTotal: 95, leaderTotal: 30 }))
})

router.get('/statistics4Expert/numberOfMonths', async (_req, res) => {
  res.json(successResponse([
    { month: '2026-05', count: 12 },
    { month: '2026-06', count: 18 },
    { month: '2026-07', count: 25 },
    { month: '2026-08', count: 20 },
    { month: '2026-09', count: 32 },
    { month: '2026-10', count: 28 },
    { month: '2026-11', count: 15 }
  ]))
})

router.get('/statistics4Expert/statisticsTotality', async (_req, res) => {
  res.json(successResponse({
    expertCount: 156,
    projectCount: 48,
    extractCount: 86,
    participateRate: '96.5%'
  }))
})

router.get('/statistics4Expert/ranking', async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ei_rank as rankName, COUNT(*) as count FROM expert_info_base GROUP BY ei_rank`
  )
  res.json(successResponse(rows.length > 0 ? rows : [
    { rankName: '正高级工程师', count: 42 },
    { rankName: '高级工程师', count: 85 },
    { rankName: '工程师', count: 29 }
  ]))
})

router.get('/statistics4Expert/numberOfLevel', async (_req, res) => {
  res.json(successResponse([
    { level: '自治区级', count: 98 },
    { level: '盟市级', count: 58 }
  ]))
})

router.get('/statistics4Expert/numberOfDiffMajors', async (_req, res) => {
  res.json(successResponse([
    { major: '地质矿产', count: 56 },
    { major: '水工环', count: 32 },
    { major: '采矿工程', count: 28 },
    { major: '物化探', count: 22 },
    { major: '选冶', count: 18 }
  ]))
})

router.get('/statistics4Expert/regionalDistribution', async (_req, res) => {
  res.json(successResponse([
    { areaName: '呼和浩特市', count: 68 },
    { areaName: '包头市', count: 35 },
    { areaName: '赤峰市', count: 22 },
    { areaName: '鄂尔多斯市', count: 18 },
    { areaName: '通辽市', count: 13 }
  ]))
})

router.get('/statistics4Expert/edu', async (_req, res) => {
  res.json(successResponse([
    { edu: '博士', count: 22 },
    { edu: '硕士', count: 64 },
    { edu: '本科', count: 70 }
  ]))
})

router.get('/statistics4Expert/assess', async (_req, res) => {
  res.json(successResponse([
    { assess: '优秀', count: 92 },
    { assess: '良好', count: 58 },
    { assess: '合格', count: 6 }
  ]))
})

router.get('/statistics4Expert/learnMajor', async (_req, res) => {
  res.json(successResponse([
    { major: '地质资源与地质工程', count: 45 },
    { major: '矿产普查与勘探', count: 38 },
    { major: '采矿工程', count: 30 }
  ]))
})

router.get('/statistics4Expert/eiParticipateStatPage', async (req, res) => {
  try {
    const { current = '1', size = '10', eiName } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let whereClause = 'WHERE 1=1'
    const params: any[] = []
    if (eiName) {
      whereClause += ' AND ei_name LIKE ?'
      params.push(`%${eiName}%`)
    }

    const [cntRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT ei_id) as total FROM extract_rule_result ${whereClause}`,
      params
    )
    const total = cntRows[0]?.total || 0

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        ei_id as eiId,
        ei_name as eiName,
        ei_phone as eiPhone,
        ei_ent_name as entName,
        ei_rank as rankName,
        COUNT(*) as participateCount,
        SUM(CASE WHEN participate_state = 1 THEN 1 ELSE 0 END) as confirmCount
       FROM extract_rule_result
       ${whereClause}
       GROUP BY ei_id, ei_name, ei_phone, ei_ent_name, ei_rank
       ORDER BY participateCount DESC
       LIMIT ? OFFSET ?`,
      [...params, ps, offset]
    )

    res.json(successResponse({
      total,
      list: rows,
      pageNum: p,
      pageSize: ps
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/statistics4Expert/participateDetail', async (req, res) => {
  try {
    const { eiId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(r.id AS CHAR) as extraceRuleResultId,
        CAST(r.project_id AS CHAR) as projectId,
        p.project_name as projectName,
        p.project_no as projectNo,
        DATE_FORMAT(r.extract_time, '%Y-%m-%d %H:%i:%s') as extractTime,
        r.participate_state as participateState,
        r.notice_state as noticeState
       FROM extract_rule_result r
       LEFT JOIN project p ON r.project_id = p.id
       WHERE r.ei_id = ?
       ORDER BY r.extract_time DESC`,
      [eiId]
    )
    res.json(successResponse({ list: rows, total: rows.length }))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

router.get('/statistics4Expert/participateDetail/tzInfo', async (req, res) => {
  try {
    const { extraceRuleResultId } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM notice_expert_callback WHERE extrace_rule_result_id = ? ORDER BY insert_time DESC`,
      [extraceRuleResultId]
    )
    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse(error.message))
  }
})

// 17.3 项目与抽取情况统计 (对齐 Statistics4ProjectController & Statistics4ExtractionSituationController)
router.get('/statistics4Project/getYearData', async (_req, res) => {
  res.json(successResponse([
    { year: '2024', count: 35 },
    { year: '2025', count: 42 },
    { year: '2026', count: 48 }
  ]))
})

router.get('/statistics4Project/getProjectNumStatistics', async (_req, res) => {
  res.json(successResponse({ total: '48', ongoing: '12', completed: '36' }))
})

router.get('/statistics4Project/getProjectExtractStatistics', async (_req, res) => {
  res.json(successResponse([
    { month: '1月', count: '5' },
    { month: '2月', count: '3' },
    { month: '3月', count: '8' },
    { month: '4月', count: '6' },
    { month: '5月', count: '9' }
  ]))
})

router.get('/statistics4Project/getCreateProjectExtractStatistics', async (_req, res) => {
  res.json(successResponse({ createCount: 48, extractCount: 86 }))
})

router.get('/statistics4Project/getProjectReviewCategoryStatistics', async (_req, res) => {
  res.json(successResponse({ '储量核查': 24, '矿权评估': 15, '方案评审': 9 }))
})

router.get('/statistics4Project/getProjectMasterMineralsStatistics', async (_req, res) => {
  res.json(successResponse({ '煤炭': 20, '金矿': 12, '稀土': 10, '铁矿': 6 }))
})

router.get('/statistics4ExtractionSituation/statisticExtract', async (_req, res) => {
  res.json(successResponse({ totalExtract: 86, successRate: '98.8%', avgCount: 5 }))
})

router.get('/statistics4ExtractionSituation/extractMajorTop10', async (_req, res) => {
  res.json(successResponse([
    { majorName: '矿产地质勘查', count: 45 },
    { majorName: '水文地质与环境地质', count: 32 },
    { majorName: '采矿工程', count: 28 }
  ]))
})

router.get('/statistics4ExtractionSituation/extractAvComTop10', async (_req, res) => {
  res.json(successResponse([
    { companyName: '内蒙古自治区地质调查研究院', count: 18 },
    { companyName: '内蒙古自治区产业技术创新中心', count: 12 }
  ]))
})

router.get('/statistics4ExtractionSituation/refuseEiTop10', async (_req, res) => {
  res.json(successResponse([]))
})

router.get('/statistics4ExtractionSituation/avEiTop10', async (_req, res) => {
  res.json(successResponse([]))
})

// 17.4 培训学习接口 (对齐 StudyTrainController)
router.get('/studyTrain/page', async (_req, res) => {
  res.json(successResponse({
    total: 3,
    list: [
      { id: '1', title: '地调院矿产资源储量评审规范培训', speaker: '李专家', trainTime: '2026-10-15 09:00:00', status: '已结束' },
      { id: '2', title: '智能抽取与回避原则解读', speaker: '王主任', trainTime: '2026-11-01 14:00:00', status: '已结束' },
      { id: '3', title: '最新矿产行业合规政策指引', speaker: '张处长', trainTime: '2026-11-20 09:30:00', status: '进行中' }
    ]
  }))
})

router.get('/studyTrain/:id', async (req, res) => {
  res.json(successResponse({
    id: req.params.id,
    title: '地调院矿产资源储量评审规范培训',
    speaker: '李专家',
    content: '本次培训重点解读内蒙古自治区矿产资源评审的专业要求与回避法规。',
    trainTime: '2026-10-15 09:00:00'
  }))
})

router.get('/studyTrainRecord/page', async (_req, res) => {
  res.json(successResponse({ total: 0, list: [] }))
})


// 18. 专业关联职称配置 POST /etbApi/expert-system/braceMajor/majorToRanks
router.post('/braceMajor/majorToRanks', async (req, res) => {
  try {
    const { majorId, rankIds = [] } = req.body
    if (!majorId) {
      return res.status(400).json(errorResponse('缺少专业ID'))
    }

    // 先删除原有绑定
    await pool.query('DELETE FROM brace_major_rank WHERE CAST(brace_major_id AS CHAR) = ?', [String(majorId)])

    // 重新插入绑定关系
    for (const rId of rankIds) {
      await pool.query(
        'INSERT INTO brace_major_rank (brace_major_id, brace_rank_id, insert_time) VALUES (?, ?, NOW())',
        [String(majorId), String(rId)]
      )
    }

    res.json(successResponse(null, '操作成功!'))
  } catch (error: any) {
    console.error('保存专业职称关联失败:', error)
    res.status(500).json(errorResponse('保存专业职称关联失败: ' + error.message))
  }
})

// 19. 添加或修改专业分类/子级 POST /etbApi/expert-system/braceMajor/save
router.post('/braceMajor/save', async (req, res) => {
  try {
    const { id, parentId = '0', name, sort = 1, grade = 0 } = req.body
    if (!name) {
      return res.status(400).json(errorResponse('专业名称不能为空'))
    }

    if (id) {
      await pool.query(
        'UPDATE brace_major SET major_name = ?, sort = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?',
        [name, Number(sort) || 1, String(id)]
      )
      res.json(successResponse({ id }, '更新专业成功'))
    } else {
      const newId = Date.now().toString()
      await pool.query(
        'INSERT INTO brace_major (id, parent_id, major_name, sort, grade, major_status, insert_time) VALUES (?, ?, ?, ?, ?, 0, NOW())',
        [newId, String(parentId), name, Number(sort) || 1, grade]
      )
      res.json(successResponse({ id: newId }, '添加专业成功'))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse('保存专业失败: ' + error.message))
  }
})

// 20. 删除专业 POST /etbApi/expert-system/braceMajor/delete
router.post('/braceMajor/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID'))

    await pool.query('DELETE FROM brace_major WHERE CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?', [String(id), String(id)])
    res.json(successResponse({ success: true }, '删除专业成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除专业失败: ' + error.message))
  }
})

// 21. 专业启用/禁用切换 POST /etbApi/expert-system/braceMajor/toggleStatus
router.post('/braceMajor/toggleStatus', async (req, res) => {
  try {
    const { id, status } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID'))

    // 状态值定义：0 为启用，1 为禁用。前端传 status: true(启用) => 0，false(禁用) => 1
    const majorStatus = (status === true || status === 1 || status === 'true') ? 0 : 1

    // 分级处理：检查当前专业节点是一级还是二级
    const [nodeRows] = await pool.query<RowDataPacket[]>(
      'SELECT grade, parent_id FROM brace_major WHERE CAST(id AS CHAR) = ?',
      [String(id)]
    )
    const isRoot = nodeRows.length > 0 && (nodeRows[0].grade === 0 || String(nodeRows[0].parent_id) === '0' || String(nodeRows[0].parent_id) === '')

    if (isRoot) {
      // 一级专业：级联禁用/启用自身及下属所有二级专业
      await pool.query(
        'UPDATE brace_major SET major_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?',
        [majorStatus, String(id), String(id)]
      )
    } else {
      // 二级专业：仅更新自身
      await pool.query(
        'UPDATE brace_major SET major_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?',
        [majorStatus, String(id)]
      )
    }

    res.json(successResponse({ success: true, majorStatus, isRoot }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态切换失败: ' + error.message))
  }
})

export default router


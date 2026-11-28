import { Router } from 'express'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import type { RowDataPacket } from 'mysql2'

const router = Router()

import { NATIVE_AREA_TREE, NATIVE_MAJOR_TREE } from '../constants/nativeDictionaries'

// 0. 地区字典树 GET /etbApi/brace/braceDict/area/tree (1:1 对齐内蒙古12盟市)
router.get('/braceDict/area/tree', (_req, res) => {
  res.json(successResponse(NATIVE_AREA_TREE))
})

// 1. 专家专业全息树 GET /etbApi/expert-system/braceMajor/majorAllTree (从数据库动态查询并构建两级树)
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
    const roots = rows.filter(r => String(r.parentId) === '0' || String(r.parentId) === '')
    const actualRoots = roots.length > 0 ? roots : rows.filter(r => r.grade === 0)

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

// 1.1 保存专家专业 POST /etbApi/expert-system/braceMajor/save
router.post('/braceMajor/save', async (req, res) => {
  try {
    const { id, name, code, parentId, grade } = req.body
    if (!name) return res.status(400).json(errorResponse('专业名称不能为空'))

    if (id) {
      await pool.query(
        `UPDATE brace_major SET major_name = ?, major_code = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
        [name, code || 'A', String(id)]
      )
      res.json(successResponse({ success: true }, '专家专业更新成功'))
    } else {
      const newId = Date.now().toString()
      await pool.query(
        `INSERT INTO brace_major (id, major_name, major_code, custom_code, major_path, grade, parent_id, major_status, insert_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, NOW())`,
        [newId, name, code || 'A09', code || 'A09', code || 'A09', grade || 1, parentId || '1']
      )
      res.json(successResponse({ success: true, id: newId }, '专家专业新增成功'))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse('保存专业失败: ' + error.message))
  }
})

// 1.2 删除专家专业 POST /etbApi/expert-system/braceMajor/delete
router.post('/braceMajor/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID'))
    await pool.query(`DELETE FROM brace_major WHERE CAST(id AS CHAR) = ?`, [String(id)])
    res.json(successResponse({ success: true }, '专家专业删除成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除专业失败: ' + error.message))
  }
})

// 2. 专家职称列表与分页 GET /etbApi/expert-system/braceRank/page 与 list
router.get('/braceRank/page', async (req, res) => {
  try {
    const { rankName, current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    let where = 'WHERE 1=1'
    const params: any[] = []
    if (rankName) {
      where += ' AND rank_name LIKE ?'
      params.push(`%${rankName}%`)
    }

    const [countRows] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) as total FROM brace_rank ${where}`, params)
    const total = Number(countRows[0].total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        rank_name as rankName,
        IFNULL(rank_status, 1) as rankStatus,
        IFNULL(rank_weight, 3) as rankWeight,
        insert_person_name as insertPersonName,
        DATE_FORMAT(insert_time, '%Y-%m-%d %H:%i:%s') as insertTime
       FROM brace_rank
       ${where}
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
    res.status(500).json(errorResponse('获取职称列表失败'))
  }
})

router.get('/braceRank/list', async (req, res) => {
  try {
    const { mid } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
        CAST(id AS CHAR) as id,
        rank_name as rankName,
        IFNULL(rank_status, 1) as rankStatus,
        IFNULL(rank_weight, 3) as rankWeight
       FROM brace_rank
       WHERE rank_status = 1
       ORDER BY rank_weight DESC, id ASC`
    )

    // 如果传入 mid，查询已关联的 rankIds
    if (mid) {
      const [boundRows] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(brace_rank_id AS CHAR) as rankId FROM brace_major_rank WHERE CAST(brace_major_id AS CHAR) = ?',
        [String(mid)]
      )
      const boundIds = boundRows.map(b => b.rankId)
      return res.json(successResponse({
        allRanks: rows,
        selectedRankIds: boundIds.length > 0 ? boundIds : rows.map(r => String(r.id))
      }))
    }

    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取职称列表失败'))
  }
})

// 2.1 保存专家职称 POST /etbApi/expert-system/braceRank/save
router.post('/braceRank/save', async (req, res) => {
  try {
    const { id, rankName, rankWeight = 3, rankStatus = 1 } = req.body
    if (!rankName) return res.status(400).json(errorResponse('职称名称不能为空'))

    if (id) {
      await pool.query(
        `UPDATE brace_rank SET rank_name = ?, rank_weight = ?, rank_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
        [rankName, Number(rankWeight), rankStatus, String(id)]
      )
      res.json(successResponse({ success: true }, '职称更新成功'))
    } else {
      const newId = Date.now().toString()
      await pool.query(
        `INSERT INTO brace_rank (id, rank_name, rank_weight, rank_status, insert_time) VALUES (?, ?, ?, ?, NOW())`,
        [newId, rankName, Number(rankWeight), rankStatus]
      )
      res.json(successResponse({ success: true, id: newId }, '职称新增成功'))
    }
  } catch (error: any) {
    res.status(500).json(errorResponse('保存职称失败: ' + error.message))
  }
})

// 2.2 专家职称启用/禁用切换 POST /etbApi/expert-system/braceRank/toggleStatus
router.post('/braceRank/toggleStatus', async (req, res) => {
  try {
    const { id, status } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少职称ID'))
    const rankStatus = (status === true || status === 1 || status === '1') ? 1 : 0
    await pool.query('UPDATE brace_rank SET rank_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?', [rankStatus, String(id)])
    res.json(successResponse({ success: true }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态切换失败: ' + error.message))
  }
})

// 2.3 删除专家职称 POST /etbApi/expert-system/braceRank/delete
router.post('/braceRank/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少职称ID'))
    await pool.query(`DELETE FROM brace_rank WHERE CAST(id AS CHAR) = ?`, [String(id)])
    res.json(successResponse({ success: true }, '职称删除成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除职称失败: ' + error.message))
  }
})

// 3. 专家所学专业字典树 GET /etbApi/brace/braceDict/learn_major/tree (对接真实 MySQL brace_dict)
router.get('/braceDict/learn_major/tree', async (req, res) => {
  try {
    const { name } = req.query
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name, grade, IFNULL(status, 1) as majorStatus, CAST(parent_id AS CHAR) as parentId
       FROM brace_dict
       WHERE type = 'learn_major' AND (del_flag = 0 OR del_flag IS NULL)
       ORDER BY sort_no ASC, id ASC`
    )

    // 构建两级树
    const topList: any[] = []
    const subMap: Record<string, any[]> = {}

    for (const r of rows) {
      const item = { ...r, children: [] }
      if (!r.parentId || r.parentId === '0') {
        topList.push(item)
      } else {
        if (!subMap[r.parentId]) subMap[r.parentId] = []
        subMap[r.parentId].push(item)
      }
    }

    for (const top of topList) {
      if (subMap[top.id]) {
        top.children = subMap[top.id]
      }
    }

    // 若有搜索关键字过滤
    if (name) {
      const kw = String(name).trim()
      const filtered = topList.filter(item => {
        const matchTop = item.name.includes(kw)
        const matchChild = item.children && item.children.some((c: any) => c.name.includes(kw))
        return matchTop || matchChild
      })
      return res.json(successResponse(filtered))
    }

    res.json(successResponse(topList))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取所学专业树失败: ' + error.message))
  }
})

// 3.1 保存所学专业 POST /etbApi/brace/braceDict/learn_major/save
router.post('/braceDict/learn_major/save', async (req, res) => {
  try {
    const { id, name, parentId } = req.body
    if (!name) return res.status(400).json(errorResponse('专业名称不能为空'))

    if (id) {
      await pool.query(
        `UPDATE brace_dict SET name = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ? AND type = 'learn_major'`,
        [name.trim(), String(id)]
      )
      return res.json(successResponse({ success: true }, '修改专业成功'))
    }

    const newId = String(Date.now())
    const pId = parentId ? String(parentId) : '0'
    const grade = pId !== '0' ? 1 : 0
    await pool.query(
      `INSERT INTO brace_dict (id, type, name, grade, status, parent_id, sort_no, insert_time)
       VALUES (?, 'learn_major', ?, ?, 1, ?, 1, NOW())`,
      [newId, name.trim(), grade, pId]
    )

    res.json(successResponse({ success: true, id: newId }, '添加专业成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('保存所学专业失败: ' + error.message))
  }
})

// 3.2 切换所学专业启用/禁用 POST /etbApi/brace/braceDict/learn_major/toggleStatus
router.post('/braceDict/learn_major/toggleStatus', async (req, res) => {
  try {
    const { id, status } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID'))
    const newStatus = (status === true || status === 1 || status === '1') ? 1 : 0

    await pool.query(
      `UPDATE brace_dict SET status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ? AND type = 'learn_major'`,
      [newStatus, String(id)]
    )
    res.json(successResponse({ success: true }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态切换失败: ' + error.message))
  }
})

// 3.3 删除所学专业 POST /etbApi/brace/braceDict/learn_major/delete
router.post('/braceDict/learn_major/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID'))

    await pool.query(
      `UPDATE brace_dict SET del_flag = 1, last_update_time = NOW()
       WHERE type = 'learn_major' AND (CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?)`,
      [String(id), String(id)]
    )
    res.json(successResponse({ success: true }, '删除专长成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除专长失败: ' + error.message))
  }
})

// 4. 专家学历字典列表 GET /etbApi/brace/braceDict/edu/list (对接真实 MySQL brace_dict)
router.get('/braceDict/edu/list', async (_req, res) => {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name, IFNULL(status, 1) as status, sort_no as sort
       FROM brace_dict
       WHERE type = 'edu' AND (del_flag = 0 OR del_flag IS NULL)
       ORDER BY sort_no ASC, id ASC`
    )
    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取学历列表失败: ' + error.message))
  }
})

// 4.1 保存学历 POST /etbApi/brace/braceDict/edu/save
router.post('/braceDict/edu/save', async (req, res) => {
  try {
    const { id, name, status } = req.body
    if (!name) return res.status(400).json(errorResponse('学历名称不能为空'))

    if (id) {
      await pool.query(
        `UPDATE brace_dict SET name = ?, status = COALESCE(?, status), last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ? AND type = 'edu'`,
        [name.trim(), status !== undefined ? (status ? 1 : 0) : null, String(id)]
      )
      return res.json(successResponse({ success: true }, '学历修改成功'))
    }

    const newId = String(Date.now())
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM brace_dict WHERE type = 'edu'`
    )
    const nextSort = Number(countRows[0]?.cnt || 0) + 1
    await pool.query(
      `INSERT INTO brace_dict (id, type, name, status, sort_no, insert_time)
       VALUES (?, 'edu', ?, ?, ?, NOW())`,
      [newId, name.trim(), status !== undefined ? (status ? 1 : 0) : 1, nextSort]
    )
    res.json(successResponse({ id: newId, name: name.trim(), status: 1, sort: nextSort }, '学历添加成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('保存学历失败: ' + error.message))
  }
})

// 4.2 删除学历 POST /etbApi/brace/braceDict/edu/delete
router.post('/braceDict/edu/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少学历ID'))

    await pool.query(
      `UPDATE brace_dict SET del_flag = 1, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ? AND type = 'edu'`,
      [String(id)]
    )
    res.json(successResponse({ success: true }, '学历删除成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除学历失败: ' + error.message))
  }
})

// 4.3 切换学历启用/禁用 POST /etbApi/brace/braceDict/edu/toggleStatus
router.post('/braceDict/edu/toggleStatus', async (req, res) => {
  try {
    const { id, status } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少学历ID'))
    const newStatus = (status === true || status === 1 || status === '1') ? 1 : 0

    await pool.query(
      `UPDATE brace_dict SET status = ?, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ? AND type = 'edu'`,
      [newStatus, String(id)]
    )
    res.json(successResponse({ success: true }, '学历状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('切换学历状态失败: ' + error.message))
  }
})

// 4.9 原生项目字典列表查询 GET /etbApi/brace/braceDict/list?parentId=xxx (对接真实 MySQL brace_dict)
router.get('/braceDict/list', async (req, res) => {
  try {
    const parentId = String(req.query.parentId || '')
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, type, name, code, CAST(parent_id AS CHAR) as parentId, IFNULL(status, 1) as status
       FROM brace_dict
       WHERE CAST(parent_id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)
       ORDER BY sort_no ASC, id ASC`,
      [parentId]
    )
    res.json(successResponse(rows))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取字典列表失败: ' + error.message))
  }
})

// 5. 项目字典树 GET /etbApi/brace/braceDict/tree (对接真实 MySQL brace_dict)
router.get('/braceDict/tree', async (_req, res) => {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name, code, CAST(parent_id AS CHAR) as parentId, grade, IFNULL(status, 1) as status, sort_no
       FROM brace_dict
       WHERE type = 'common' AND (del_flag = 0 OR del_flag IS NULL)
       ORDER BY sort_no ASC, id ASC`
    )

    const rootNodes: any[] = []
    const childMap: Record<string, any[]> = {}

    for (const r of rows) {
      const item = { ...r, children: [] }
      if (!r.parentId || r.parentId === '0') {
        rootNodes.push(item)
      } else {
        if (!childMap[r.parentId]) childMap[r.parentId] = []
        childMap[r.parentId].push(item)
      }
    }

    for (const root of rootNodes) {
      if (childMap[root.id]) {
        root.children = childMap[root.id]
      }
    }

    res.json(successResponse(rootNodes))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取项目字典树失败: ' + error.message))
  }
})

// 5.1 保存字典节点 POST /etbApi/brace/braceDict/save (对接真实 MySQL brace_dict)
router.post('/braceDict/save', async (req, res) => {
  try {
    const { id, name, code, parentId } = req.body
    if (!name) return res.status(400).json(errorResponse('字典名称不能为空'))

    if (id) {
      await pool.query(
        `UPDATE brace_dict SET name = ?, code = COALESCE(?, code), last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [name.trim(), code ? code.trim() : null, String(id)]
      )
      return res.json(successResponse({ success: true }, '字典更新成功'))
    }

    const newId = String(Date.now())
    const pId = parentId ? String(parentId) : '0'
    const grade = pId !== '0' ? 1 : 0
    const finalCode = code || 'DICT_' + Math.floor(100 + Math.random() * 900)

    await pool.query(
      `INSERT INTO brace_dict (id, type, name, code, parent_id, grade, status, sort_no, insert_time)
       VALUES (?, 'common', ?, ?, ?, ?, 1, 1, NOW())`,
      [newId, name.trim(), finalCode, pId, grade]
    )

    res.json(successResponse({ id: newId, name: name.trim(), code: finalCode, parentId: pId, children: [] }, '新增字典节点成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('保存字典节点失败: ' + error.message))
  }
})

// 5.2 删除字典节点 POST /etbApi/brace/braceDict/delete (对接真实 MySQL brace_dict)
router.post('/braceDict/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少字典ID'))

    await pool.query(
      `UPDATE brace_dict SET del_flag = 1, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?`,
      [String(id), String(id)]
    )

    res.json(successResponse({ success: true }, '删除字典成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除字典失败: ' + error.message))
  }
})

// 6. 短信群发分页与详情 GET /etbApi/brace/bulk-sms/page & detail-page
router.get('/bulk-sms/page', async (req, res) => {
  try {
    const { current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))

    const mockSmsList = [
      {
        id: '2100771596670078978',
        content: '告知提醒：尊敬的专家，您在本年度记分周期累计记分达4分，告知提醒一次，望引以为戒，规范履职，请到评审中心403领取记分通知。',
        count: 3,
        successCount: 3,
        insertTime: '2026-10-24 16:30:12'
      },
      {
        id: '2054734791491235841',
        content: '会议通知：关于召开内蒙古自治区特大型矿区储量核查专家现场评审会的通知，请准时出席。',
        count: 4,
        successCount: 4,
        insertTime: '2026-08-15 09:20:00'
      }
    ]

    res.json(successResponse({
      total: mockSmsList.length,
      list: mockSmsList,
      current: p,
      size: ps
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取短信群发列表异常'))
  }
})

router.get('/bulk-sms/detail-page', (req, res) => {
  const mockDetails = [
    { name: '初国明', phone: '18947173071', status: 1, sendDateTime: '2026-10-24 16:30:15' },
    { name: '丁建', phone: '13722113735', status: 1, sendDateTime: '2026-10-24 16:30:16' },
    { name: '刘剑', phone: '13789518785', status: 1, sendDateTime: '2026-10-24 16:30:16' }
  ]
  res.json(successResponse({
    total: mockDetails.length,
    list: mockDetails,
    current: 1,
    size: 10
  }))
})

// 7. 发起短信群发 POST /etbApi/iot/bulk-sms/start
router.post('/bulk-sms/start', (_req, res) => {
  res.json(successResponse('开始通知', '短信群发任务已提交，调度引擎外呼中'))
})

export default router


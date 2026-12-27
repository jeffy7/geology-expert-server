import { Router } from 'express'
import { pool } from '../config/db'
import { successResponse, errorResponse } from '../types'
import type { RowDataPacket } from 'mysql2'
import {
  getAreaTree,
  getCommonDictList,
  getCommonDictTree,
  getEduList,
  getLearnMajorList,
  getMajorTree,
  getRanks,
  invalidateDictCache
} from '../services/dictService'
import { nextExtractId } from '../services/extractService'

const router = Router()

// 0. 地区字典树 GET /etbApi/brace/braceDict/area/tree (实时查 DB)
router.get('/braceDict/area/tree', async (_req, res) => {
  try {
    const tree = await getAreaTree()
    res.json(successResponse(tree))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取地区字典树失败: ' + error.message))
  }
})

// 1. 专家专业全息树 GET /etbApi/expert-system/braceMajor/majorAllTree (单一权威实现，过滤 del_flag=0，支持 onlyEnabled=1)
router.get('/braceMajor/majorAllTree', async (req, res) => {
  try {
    const { majorName, onlyEnabled } = req.query
    const onlyEnabledFlag = onlyEnabled === '1' || onlyEnabled === 'true'
    const tree = await getMajorTree({
      onlyEnabled: onlyEnabledFlag,
      majorName: majorName ? String(majorName) : undefined
    })
    res.json(successResponse(tree))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取专业树失败: ' + error.message))
  }
})

// 1.1 保存专家专业 POST /etbApi/expert-system/braceMajor/save
router.post('/braceMajor/save', async (req, res) => {
  try {
    const { id, name, majorName, code, majorCode, parentId, grade, sort } = req.body
    const finalName = String(majorName ?? name ?? '').trim()
    const rawCode = String(majorCode ?? code ?? '').trim()
    if (!finalName) return res.status(400).json(errorResponse('专业名称不能为空', 400))

    if (id) {
      const [existingRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, CAST(IFNULL(parent_id, '0') AS CHAR) as parentId,
                major_code as majorCode, major_path as majorPath, IFNULL(grade, 1) as grade, IFNULL(sort, 1) as sort
         FROM brace_major
         WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)
         LIMIT 1`,
        [String(id)]
      )
      if (existingRows.length === 0) {
        return res.status(404).json(errorResponse('专业节点不存在', 404))
      }
      const existing = existingRows[0]
      const nextCode = rawCode || String(existing.majorCode || 'A')
      if (rawCode && rawCode !== existing.majorCode) {
        const [dupRows] = await pool.query<RowDataPacket[]>(
          `SELECT id FROM brace_major
           WHERE CAST(IFNULL(parent_id, '0') AS CHAR) = ? AND major_code = ?
             AND CAST(id AS CHAR) != ? AND (del_flag = 0 OR del_flag IS NULL)
           LIMIT 1`,
          [String(existing.parentId), rawCode, String(id)]
        )
        if (dupRows.length > 0) {
          return res.status(400).json(errorResponse(`专业编码【${rawCode}】在同级中已存在`, 400))
        }
      }
      let nextPath = String(existing.majorPath || nextCode)
      if (Number(existing.grade) === 1) {
        const [pRows] = await pool.query<RowDataPacket[]>(
          `SELECT major_path as majorPath, major_code as majorCode FROM brace_major WHERE CAST(id AS CHAR) = ? LIMIT 1`,
          [String(existing.parentId)]
        )
        const pPath = String(pRows[0]?.majorPath || pRows[0]?.majorCode || 'A')
        nextPath = `${pPath}-${nextCode}`
      } else {
        nextPath = nextCode
      }
      const nextSort = sort !== undefined && sort !== null ? Number(sort) || 1 : Number(existing.sort || 1)
      await pool.query(
        `UPDATE brace_major
         SET major_name = ?, major_code = ?, custom_code = ?, major_path = ?, sort = ?, last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [finalName, nextCode, nextCode, nextPath, nextSort, String(id)]
      )
      invalidateDictCache('major')
      return res.json(successResponse({
        id: String(id),
        majorName: finalName,
        majorCode: nextCode,
        customCode: nextCode,
        majorPath: nextPath,
        grade: Number(existing.grade),
        parentId: String(existing.parentId),
        sort: nextSort
      }, '专家专业更新成功'))
    }

    // 新增专业
    const pId = parentId !== undefined && parentId !== null && String(parentId).trim() !== ''
      ? String(parentId).trim()
      : (Number(grade) === 0 ? '0' : '1')
    const finalGrade = pId === '0' ? 0 : (grade !== undefined && grade !== null ? Number(grade) : 1)
    const finalSort = sort !== undefined && sort !== null ? Number(sort) || 1 : 1

    let parentPath = 'A'
    if (finalGrade === 1) {
      const [pRows] = await pool.query<RowDataPacket[]>(
        `SELECT major_path as majorPath, major_code as majorCode FROM brace_major WHERE CAST(id AS CHAR) = ? LIMIT 1`,
        [pId]
      )
      if (pRows.length > 0) {
        parentPath = String(pRows[0].majorPath || pRows[0].majorCode || 'A')
      }
    }

    let finalCode = rawCode
    if (finalGrade === 1) {
      if (finalCode) {
        const [dupRows] = await pool.query<RowDataPacket[]>(
          `SELECT id FROM brace_major
           WHERE CAST(IFNULL(parent_id, '0') AS CHAR) = ? AND major_code = ?
             AND (del_flag = 0 OR del_flag IS NULL)
           LIMIT 1`,
          [pId, finalCode]
        )
        if (dupRows.length > 0) {
          return res.status(400).json(errorResponse(`专业编码【${finalCode}】在同级中已存在`, 400))
        }
      } else {
        const [codeRows] = await pool.query<RowDataPacket[]>(
          `SELECT major_code as majorCode FROM brace_major WHERE major_code REGEXP '^A[0-9]+$'`
        )
        let maxNum = 0
        for (const r of codeRows) {
          const m = /^A(\d+)$/.exec(String(r.majorCode || ''))
          if (m) {
            const num = parseInt(m[1], 10)
            if (num > maxNum) maxNum = num
          }
        }
        const nextNum = maxNum + 1
        finalCode = `A${String(nextNum).padStart(2, '0')}`
      }
    } else if (!finalCode) {
      finalCode = 'A'
    }

    const finalPath = finalGrade === 1 ? `${parentPath}-${finalCode}` : finalCode
    const newId = nextExtractId()

    await pool.query(
      `INSERT INTO brace_major (id, major_name, major_code, custom_code, major_path, grade, parent_id, major_status, sort, del_flag, insert_time, last_update_time)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, b'0', NOW(), NOW())`,
      [newId, finalName, finalCode, finalCode, finalPath, finalGrade, pId, finalSort]
    )

    // 新增 grade=1 专业成功后，自动在 brace_major_rank 中为当前所有启用职称写入默认绑定
    if (finalGrade === 1) {
      const enabledRanks = await getRanks({ onlyEnabled: true })
      for (const rk of enabledRanks) {
        await pool.query(
          `INSERT INTO brace_major_rank (brace_major_id, brace_rank_id, insert_time) VALUES (?, ?, NOW())`,
          [newId, rk.id]
        )
      }
    }

    invalidateDictCache('major')
    res.json(successResponse({
      id: newId,
      majorName: finalName,
      name: finalName,
      majorCode: finalCode,
      code: finalCode,
      customCode: finalCode,
      majorPath: finalPath,
      grade: finalGrade,
      majorStatus: 0,
      parentId: pId,
      sort: finalSort
    }, '专家专业新增成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('保存专业失败: ' + error.message))
  }
})

// 1.2 删除专家专业 POST /etbApi/expert-system/braceMajor/delete (逻辑删除 + 引用防护)
router.post('/braceMajor/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID', 400))

    const [nodeRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, major_name as majorName, major_code as majorCode, major_path as majorPath
       FROM brace_major
       WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)
       LIMIT 1`,
      [String(id)]
    )
    if (nodeRows.length === 0) {
      return res.status(404).json(errorResponse('专业节点不存在或已删除', 404))
    }
    const node = nodeRows[0]

    const [childRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM brace_major WHERE CAST(parent_id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)`,
      [String(id)]
    )
    if (Number(childRows[0]?.cnt || 0) > 0) {
      return res.status(400).json(errorResponse('该专业分类下存在未删除的子专业，请先处理子专业后再删除', 400))
    }

    const [expertRefRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt
       FROM expert_info_major m
       INNER JOIN expert_info_base b ON m.ei_id = b.id
       WHERE (b.del_flag = 0 OR b.del_flag IS NULL)
         AND (m.major_code = ? OR m.major_code = ? OR CAST(m.major_code AS CHAR) = ?)`,
      [String(node.majorPath || ''), String(node.majorCode || ''), String(id)]
    )
    if (Number(expertRefRows[0]?.cnt || 0) > 0) {
      return res.status(400).json(errorResponse(`专业【${node.majorName}】已被 ${expertRefRows[0].cnt} 条在库专家记录引用，不允许删除`, 400))
    }

    const [ruleRefRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt
       FROM extract_rule_condition
       WHERE (del_flag = 0 OR del_flag IS NULL)
         AND (extract_major_codes LIKE ? OR extract_major_codes LIKE ?)`,
      [`%${node.majorPath || node.majorCode}%`, `%${node.majorCode || id}%`]
    )
    if (Number(ruleRefRows[0]?.cnt || 0) > 0) {
      return res.status(400).json(errorResponse(`专业【${node.majorName}】已被抽取规则引用，不允许删除`, 400))
    }

    await pool.query(
      `UPDATE brace_major SET del_flag = b'1', last_update_time = NOW() WHERE CAST(id AS CHAR) = ?`,
      [String(id)]
    )
    invalidateDictCache('major')
    res.json(successResponse({ success: true }, '专家专业删除成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除专业失败: ' + error.message))
  }
})

// 1.3 专业关联职称配置 POST /etbApi/expert-system/braceMajor/majorToRanks
router.post('/braceMajor/majorToRanks', async (req, res) => {
  try {
    const { majorId, rankIds = [] } = req.body
    if (!majorId) {
      return res.status(400).json(errorResponse('缺少专业ID', 400))
    }

    await pool.query('DELETE FROM brace_major_rank WHERE CAST(brace_major_id AS CHAR) = ?', [String(majorId)])
    for (const rId of rankIds) {
      await pool.query(
        'INSERT INTO brace_major_rank (brace_major_id, brace_rank_id, insert_time) VALUES (?, ?, NOW())',
        [String(majorId), String(rId)]
      )
    }

    invalidateDictCache('major')
    res.json(successResponse(null, '操作成功!'))
  } catch (error: any) {
    console.error('保存专业职称关联失败:', error)
    res.status(500).json(errorResponse('保存专业职称关联失败: ' + error.message))
  }
})

// 1.4 专业启用/禁用切换 POST /etbApi/expert-system/braceMajor/toggleStatus
router.post('/braceMajor/toggleStatus', async (req, res) => {
  try {
    const { id, status } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少专业ID', 400))

    // 状态值定义：0 为启用，1 为禁用。前端传 status: true(启用) => 0，false(禁用) => 1
    const majorStatus = (status === true || status === 1 || status === 'true') ? 0 : 1

    const [nodeRows] = await pool.query<RowDataPacket[]>(
      'SELECT grade, parent_id FROM brace_major WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)',
      [String(id)]
    )
    const isRoot = nodeRows.length > 0 && (nodeRows[0].grade === 0 || String(nodeRows[0].parent_id) === '0' || String(nodeRows[0].parent_id) === '')

    if (isRoot) {
      await pool.query(
        'UPDATE brace_major SET major_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?',
        [majorStatus, String(id), String(id)]
      )
    } else {
      await pool.query(
        'UPDATE brace_major SET major_status = ?, last_update_time = NOW() WHERE CAST(id AS CHAR) = ?',
        [majorStatus, String(id)]
      )
    }

    invalidateDictCache('major')
    res.json(successResponse({ success: true, majorStatus, isRoot }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态切换失败: ' + error.message))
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
      invalidateDictCache('rank')
      res.json(successResponse({ success: true }, '职称更新成功'))
    } else {
      const newId = nextExtractId()
      await pool.query(
        `INSERT INTO brace_rank (id, rank_name, rank_weight, rank_status, insert_time) VALUES (?, ?, ?, ?, NOW())`,
        [newId, rankName, Number(rankWeight), rankStatus]
      )
      invalidateDictCache('rank')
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
    invalidateDictCache('rank')
    res.json(successResponse({ success: true }, '状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('状态切换失败: ' + error.message))
  }
})

// 2.3 删除专家职称 POST /etbApi/expert-system/braceRank/delete (带引用防护)
router.post('/braceRank/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少职称ID', 400))

    const [refRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt
       FROM expert_info_major m
       INNER JOIN expert_info_base b ON m.ei_id = b.id
       WHERE (b.del_flag = 0 OR b.del_flag IS NULL) AND CAST(m.rank_code AS CHAR) = ?`,
      [String(id)]
    )
    if (Number(refRows[0]?.cnt || 0) > 0) {
      return res.status(400).json(errorResponse(`该职称已被 ${refRows[0].cnt} 条在库专家记录引用，不允许删除`, 400))
    }

    await pool.query(`DELETE FROM brace_major_rank WHERE CAST(brace_rank_id AS CHAR) = ?`, [String(id)])
    await pool.query(`DELETE FROM brace_rank WHERE CAST(id AS CHAR) = ?`, [String(id)])
    invalidateDictCache('rank')
    res.json(successResponse({ success: true }, '职称删除成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除职称失败: ' + error.message))
  }
})

// 3. 专家所学专业字典树 GET /etbApi/brace/braceDict/learn_major/tree (对接真实 MySQL brace_dict)
router.get('/braceDict/learn_major/tree', async (req, res) => {
  try {
    const { name } = req.query
    const rows = await getLearnMajorList({ onlyEnabled: false })

    // 构建两级树
    const topList: any[] = []
    const subMap: Record<string, any[]> = {}

    for (const r of rows) {
      const item = {
        id: r.id,
        name: r.name,
        grade: r.grade,
        majorStatus: r.status,
        parentId: r.parentId,
        children: [] as any[]
      }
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
      invalidateDictCache('dict')
      return res.json(successResponse({ success: true }, '修改专业成功'))
    }

    const newId = nextExtractId()
    const pId = parentId ? String(parentId) : '0'
    const grade = pId !== '0' ? 1 : 0
    await pool.query(
      `INSERT INTO brace_dict (id, type, name, grade, status, parent_id, sort_no, del_flag, insert_time)
       VALUES (?, 'learn_major', ?, ?, 1, ?, 1, 0, NOW())`,
      [newId, name.trim(), grade, pId]
    )

    invalidateDictCache('dict')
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
    invalidateDictCache('dict')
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
    invalidateDictCache('dict')
    res.json(successResponse({ success: true }, '删除专长成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除专长失败: ' + error.message))
  }
})

// 4. 专家学历字典列表 GET /etbApi/brace/braceDict/edu/list (对接真实 MySQL brace_dict)
router.get('/braceDict/edu/list', async (_req, res) => {
  try {
    const rows = await getEduList({ onlyEnabled: false })
    res.json(successResponse(rows.map(r => ({
      id: r.id,
      name: r.name,
      code: r.code,
      status: r.status,
      sort: r.sort
    }))))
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
      invalidateDictCache('dict')
      return res.json(successResponse({ success: true }, '学历修改成功'))
    }

    const newId = nextExtractId()
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM brace_dict WHERE type = 'edu'`
    )
    const nextSort = Number(countRows[0]?.cnt || 0) + 1
    await pool.query(
      `INSERT INTO brace_dict (id, type, name, status, sort_no, del_flag, insert_time)
       VALUES (?, 'edu', ?, ?, ?, 0, NOW())`,
      [newId, name.trim(), status !== undefined ? (status ? 1 : 0) : 1, nextSort]
    )
    invalidateDictCache('dict')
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
    invalidateDictCache('dict')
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
    invalidateDictCache('dict')
    res.json(successResponse({ success: true }, '学历状态更新成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('切换学历状态失败: ' + error.message))
  }
})

// 4.9 原生项目字典列表查询 GET /etbApi/brace/braceDict/list?parentCode=xxx&parentId=xxx (仅返回 status=1 AND del_flag=0)
router.get('/braceDict/list', async (req, res) => {
  try {
    const parentCode = req.query.parentCode ? String(req.query.parentCode).trim() : undefined
    const parentId = req.query.parentId ? String(req.query.parentId).trim() : undefined
    const rows = await getCommonDictList({ parentCode, parentId, onlyEnabled: true })
    res.json(successResponse(rows.map(r => ({
      id: r.id,
      parentId: r.parentId,
      type: r.type,
      name: r.name,
      code: r.code,
      path: r.path,
      sort: r.sort,
      status: r.status
    }))))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取字典列表失败: ' + error.message))
  }
})

// 5. 项目字典树 GET /etbApi/brace/braceDict/tree (对接真实 MySQL brace_dict)
router.get('/braceDict/tree', async (_req, res) => {
  try {
    const rootNodes = await getCommonDictTree({ onlyEnabled: false })
    res.json(successResponse(rootNodes))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取项目字典树失败: ' + error.message))
  }
})

// 5.1 保存字典节点 POST /etbApi/brace/braceDict/save (支持自动/手动唯一 code、path 生成、缓存刷新)
router.post('/braceDict/save', async (req, res) => {
  try {
    const { id, name, code, parentId, sort, status } = req.body
    const finalName = String(name || '').trim()
    if (!finalName) return res.status(400).json(errorResponse('字典名称不能为空', 400))

    const rawCode = code !== undefined && code !== null ? String(code).trim() : ''

    if (id) {
      const [existingRows] = await pool.query<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) as id, CAST(IFNULL(parent_id, '0') AS CHAR) as parentId, code, path, status, sort_no as sortNo
         FROM brace_dict
         WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL)
         LIMIT 1`,
        [String(id)]
      )
      if (existingRows.length === 0) {
        return res.status(404).json(errorResponse('字典节点不存在', 404))
      }
      const existing = existingRows[0]
      const nextCode = rawCode || String(existing.code || '')
      if (rawCode && rawCode !== existing.code) {
        const [dupRows] = await pool.query<RowDataPacket[]>(
          `SELECT id FROM brace_dict
           WHERE type = 'common' AND CAST(IFNULL(parent_id, '0') AS CHAR) = ? AND code = ?
             AND CAST(id AS CHAR) != ? AND (del_flag = 0 OR del_flag IS NULL)
           LIMIT 1`,
          [String(existing.parentId), rawCode, String(id)]
        )
        if (dupRows.length > 0) {
          return res.status(400).json(errorResponse(`字典编码【${rawCode}】在同级中已存在`, 400))
        }
      }
      let nextPath = nextCode
      if (String(existing.parentId) !== '0') {
        const [pRows] = await pool.query<RowDataPacket[]>(
          `SELECT code FROM brace_dict WHERE CAST(id AS CHAR) = ? LIMIT 1`,
          [String(existing.parentId)]
        )
        if (pRows[0]?.code) {
          nextPath = `${pRows[0].code}-${nextCode}`
        }
      }
      const nextStatus = status !== undefined && status !== null ? (status ? 1 : 0) : Number(existing.status ?? 1)
      const nextSort = sort !== undefined && sort !== null ? Number(sort) || 1 : Number(existing.sortNo || 1)

      await pool.query(
        `UPDATE brace_dict
         SET name = ?, code = ?, custom_code = ?, path = ?, status = ?, sort_no = ?, last_update_time = NOW()
         WHERE CAST(id AS CHAR) = ?`,
        [finalName, nextCode, nextCode, nextPath, nextStatus, nextSort, String(id)]
      )
      invalidateDictCache('dict')
      return res.json(successResponse({
        id: String(id),
        parentId: String(existing.parentId),
        name: finalName,
        code: nextCode,
        path: nextPath,
        status: nextStatus,
        sort: nextSort
      }, '字典更新成功'))
    }

    const pId = parentId ? String(parentId).trim() : '0'
    const grade = pId !== '0' ? 1 : 0
    let parentCode = ''
    if (pId !== '0') {
      const [pRows] = await pool.query<RowDataPacket[]>(
        `SELECT code FROM brace_dict WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL) LIMIT 1`,
        [pId]
      )
      if (pRows.length === 0) {
        return res.status(400).json(errorResponse('指定的父级字典节点不存在', 400))
      }
      parentCode = String(pRows[0].code || '')
    }

    let finalCode = rawCode
    if (finalCode) {
      const [dupRows] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM brace_dict
         WHERE type = 'common' AND CAST(IFNULL(parent_id, '0') AS CHAR) = ? AND code = ?
           AND (del_flag = 0 OR del_flag IS NULL)
         LIMIT 1`,
        [pId, finalCode]
      )
      if (dupRows.length > 0) {
        return res.status(400).json(errorResponse(`字典编码【${finalCode}】在同级中已存在`, 400))
      }
    } else if (pId !== '0') {
      const [sibRows] = await pool.query<RowDataPacket[]>(
        `SELECT code FROM brace_dict WHERE type = 'common' AND CAST(parent_id AS CHAR) = ?`,
        [pId]
      )
      let prefix = ''
      let maxNum = 0
      for (const s of sibRows) {
        const m = /^([A-Z]+)(\d+)$/.exec(String(s.code || ''))
        if (m) {
          prefix = m[1]
          const num = parseInt(m[2], 10)
          if (num > maxNum) maxNum = num
        }
      }
      finalCode = prefix
        ? `${prefix}${String(maxNum + 1).padStart(2, '0')}`
        : `DICT_${Date.now().toString().slice(-6)}`
    } else {
      finalCode = `DICT_${Date.now().toString().slice(-6)}`
    }

    const finalPath = parentCode ? `${parentCode}-${finalCode}` : finalCode
    const [sortRows] = await pool.query<RowDataPacket[]>(
      `SELECT IFNULL(MAX(sort_no), 0) as maxSort FROM brace_dict WHERE type = 'common' AND CAST(IFNULL(parent_id, '0') AS CHAR) = ?`,
      [pId]
    )
    const finalSort = sort !== undefined && sort !== null ? Number(sort) || 1 : Number(sortRows[0]?.maxSort || 0) + 1
    const newId = nextExtractId()

    await pool.query(
      `INSERT INTO brace_dict (id, type, name, code, custom_code, path, parent_id, grade, status, sort_no, del_flag, insert_time)
       VALUES (?, 'common', ?, ?, ?, ?, ?, ?, 1, ?, 0, NOW())`,
      [newId, finalName, finalCode, finalCode, finalPath, pId, grade, finalSort]
    )

    invalidateDictCache('dict')
    res.json(successResponse({
      id: newId,
      parentId: pId,
      type: 'common',
      name: finalName,
      code: finalCode,
      path: finalPath,
      sort: finalSort,
      status: 1,
      children: []
    }, '新增字典节点成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('保存字典节点失败: ' + error.message))
  }
})

// 5.2 删除字典节点 POST /etbApi/brace/braceDict/delete (带项目引用防护 + 刷新缓存)
router.post('/braceDict/delete', async (req, res) => {
  try {
    const { id } = req.body
    if (!id) return res.status(400).json(errorResponse('缺少字典ID', 400))

    const [nodeRows] = await pool.query<RowDataPacket[]>(
      `SELECT CAST(id AS CHAR) as id, name, code FROM brace_dict WHERE CAST(id AS CHAR) = ? AND (del_flag = 0 OR del_flag IS NULL) LIMIT 1`,
      [String(id)]
    )
    if (nodeRows.length === 0) {
      return res.status(404).json(errorResponse('字典节点不存在或已删除', 404))
    }
    const node = nodeRows[0]

    const [projRefRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as cnt FROM project
       WHERE (del_flag IS NULL OR del_flag = 0)
         AND (censor IN (?, ?) OR scale IN (?, ?) OR master_minerals IN (?, ?) OR review_category IN (?, ?))`,
      [String(node.code || ''), String(id), String(node.code || ''), String(id), String(node.code || ''), String(id), String(node.code || ''), String(id)]
    )
    if (Number(projRefRows[0]?.cnt || 0) > 0) {
      return res.status(400).json(errorResponse(`字典项【${node.name}】已被 ${projRefRows[0].cnt} 个在库项目引用，不允许删除`, 400))
    }

    await pool.query(
      `UPDATE brace_dict SET del_flag = 1, last_update_time = NOW()
       WHERE CAST(id AS CHAR) = ? OR CAST(parent_id AS CHAR) = ?`,
      [String(id), String(id)]
    )

    invalidateDictCache('dict')
    res.json(successResponse({ success: true }, '删除字典成功'))
  } catch (error: any) {
    res.status(500).json(errorResponse('删除字典失败: ' + error.message))
  }
})

import { voiceBoxService } from '../services/voiceBox'
import { isSmsMockEnabled } from '../services/voiceConfig'
import { resolveRequestUser } from '../middleware/auth'

// 6. 短信群发分页与详情 (对接真实 MySQL bulk_sms 与 bulk_sms_detail)
router.get('/bulk-sms/page', async (req, res) => {
  try {
    const { current = '1', size = '10' } = req.query
    const p = Math.max(1, parseInt(current as string, 10))
    const ps = Math.max(1, parseInt(size as string, 10))
    const offset = (p - 1) * ps

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) as total FROM bulk_sms WHERE (del_flag = 0 OR del_flag IS NULL)`
    )
    const total = Number(countRows[0]?.total || 0)

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
         CAST(b.id AS CHAR) as id,
         b.content,
         DATE_FORMAT(b.insert_time, '%Y-%m-%d %H:%i:%s') as insertTime,
         COUNT(d.id) as count,
         SUM(CASE WHEN d.status = 1 THEN 1 ELSE 0 END) as successCount
       FROM bulk_sms b
       LEFT JOIN bulk_sms_detail d ON b.id = d.bulk_sms_id AND (d.del_flag = 0 OR d.del_flag IS NULL)
       WHERE (b.del_flag = 0 OR b.del_flag IS NULL)
       GROUP BY b.id, b.content, b.insert_time
       ORDER BY b.insert_time DESC
       LIMIT ? OFFSET ?`,
      [ps, offset]
    )

    res.json(successResponse({
      total,
      list: rows.map(r => ({
        ...r,
        count: Number(r.count || 0),
        successCount: Number(r.successCount || 0)
      })),
      current: p,
      size: ps
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取短信群发列表异常: ' + error.message))
  }
})

router.get('/bulk-sms/detail-page', async (req, res) => {
  try {
    const targetId = String(req.query.id || req.query.bulkSMSId || req.query.bulkSmsId || '')
    if (!targetId) {
      return res.json(successResponse({ total: 0, list: [], current: 1, size: 10 }))
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 
         CAST(d.id AS CHAR) as id,
         CAST(d.bulk_sms_id AS CHAR) as bulkSmsId,
         d.phone,
         d.name,
         IFNULL(d.status, 0) as status,
         DATE_FORMAT(IFNULL(d.send_date_time, d.insert_time), '%Y-%m-%d %H:%i:%s') as sendDateTime,
         d.call_back as callBack
       FROM bulk_sms_detail d
       WHERE CAST(d.bulk_sms_id AS CHAR) = ? AND (d.del_flag = 0 OR d.del_flag IS NULL)
       ORDER BY d.id ASC`,
      [targetId]
    )

    res.json(successResponse({
      total: rows.length,
      list: rows,
      current: 1,
      size: rows.length
    }))
  } catch (error: any) {
    res.status(500).json(errorResponse('获取短信群发明细失败: ' + error.message))
  }
})

// 7. 发起短信群发或失败重试 POST /etbApi/iot/bulk-sms/start
router.post('/bulk-sms/start', async (req, res) => {
  try {
    const operator = resolveRequestUser(req)
    const { bulkSMSId, bulkSmsId, ignoreSuccess, content = '', expertIds = [], phones = [] } = { ...req.query, ...req.body }
    const retryBatchId = bulkSMSId || bulkSmsId

    // 模式 1: 失败重新发送
    if (retryBatchId) {
      const [smsRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, content FROM bulk_sms WHERE CAST(id AS CHAR) = ? LIMIT 1`,
        [String(retryBatchId)]
      )
      if (smsRows.length === 0) {
        return res.status(404).json(errorResponse('未找到指定的群发批次记录'))
      }

      const smsContent = smsRows[0].content
      const [failDetails] = await pool.query<RowDataPacket[]>(
        `SELECT id, phone, name FROM bulk_sms_detail
         WHERE CAST(bulk_sms_id AS CHAR) = ? AND (status != 1 OR status IS NULL) AND (del_flag = 0 OR del_flag IS NULL)`,
        [String(retryBatchId)]
      )

      let reSuccess = 0
      for (const item of failDetails) {
        let sentOk = voiceBoxService.sendSms(item.phone, smsContent)
        let callBackMsg = ''
        if (sentOk) {
          callBackMsg = '已通过EV982E盒子SIM卡网关下发'
        } else if (isSmsMockEnabled()) {
          sentOk = true
          callBackMsg = '[SMS_MOCK=true] 本地联调模拟下发短信成功'
        } else {
          callBackMsg = '语音盒子未连接或未握手'
        }

        await pool.query(
          `UPDATE bulk_sms_detail SET status = ?, send_date_time = NOW(), call_back = ?, last_update_time = NOW() WHERE id = ?`,
          [sentOk ? 1 : 0, callBackMsg, item.id]
        )
        if (sentOk) reSuccess++
      }

      return res.json(successResponse({ reSuccessCount: reSuccess, totalRetry: failDetails.length }, `已对 ${failDetails.length} 条未成功记录重新发起发送`))
    }

    // 模式 2: 新建短信群发任务
    const smsContent = String(content || '关于召开内蒙古自治区地质矿产评审委员会专家研讨会的通知，请准时参加。').trim()
    const batchId = String(Date.now()) + Math.floor(100 + Math.random() * 900)

    // 1. 确定目标发送列表
    let targetList: { name: string; phone: string }[] = []

    if (Array.isArray(phones) && phones.length > 0) {
      targetList = phones.map((p: any) => ({ name: '专家', phone: String(p).trim() }))
    } else if (Array.isArray(expertIds) && expertIds.length > 0) {
      const [expertRows] = await pool.query<RowDataPacket[]>(
        `SELECT ei_name as name, phone FROM expert_info_base WHERE id IN (?) AND phone IS NOT NULL AND phone != ''`,
        [expertIds]
      )
      targetList = expertRows.map(r => ({ name: r.name, phone: r.phone }))
    } else {
      // 默认给库中前 5 位真实在库专家发送通知
      const [expertRows] = await pool.query<RowDataPacket[]>(
        `SELECT ei_name as name, phone FROM expert_info_base
         WHERE (if_stop = 0 OR if_stop IS NULL) AND (if_leave = 0 OR if_leave IS NULL) AND phone IS NOT NULL AND phone != ''
         ORDER BY id ASC LIMIT 5`
      )
      targetList = expertRows.map(r => ({ name: r.name, phone: r.phone }))
    }

    if (targetList.length === 0) {
      return res.status(400).json(errorResponse('未找到有效的接收专家或手机号码'))
    }

    // 2. 插入主任务表 bulk_sms
    await pool.query(
      `INSERT INTO bulk_sms (id, content, insert_person_id, insert_person_name, insert_time)
       VALUES (?, ?, ?, ?, NOW())`,
      [batchId, smsContent, operator.id, operator.name]
    )

    // 3. 逐条写入明细并调用语音盒子 / 短信网关发送
    let successCount = 0
    for (const target of targetList) {
      const detailId = String(Date.now()) + Math.floor(1000 + Math.random() * 9000)
      let isSent = voiceBoxService.sendSms(target.phone, smsContent)
      let callBackMsg = ''

      if (isSent) {
        callBackMsg = '已通过EV982E盒子SIM卡网关下发'
      } else if (isSmsMockEnabled()) {
        isSent = true
        callBackMsg = '[SMS_MOCK=true] 本地联调模拟下发短信成功'
      } else {
        callBackMsg = '语音盒子未连接或未握手'
      }

      await pool.query(
        `INSERT INTO bulk_sms_detail (id, bulk_sms_id, phone, name, status, send_date_time, call_back, insert_person_id, insert_person_name, insert_time)
         VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, ?, NOW())`,
        [detailId, batchId, target.phone, target.name, isSent ? 1 : 0, callBackMsg, operator.id, operator.name]
      )

      if (isSent) successCount++
    }

    res.json(successResponse({
      id: batchId,
      content: smsContent,
      count: targetList.length,
      successCount
    }, `短信群发任务已成功创建并下发（共 ${targetList.length} 人，成功 ${successCount} 人）`))
  } catch (error: any) {
    res.status(500).json(errorResponse('发起短信群发失败: ' + error.message))
  }
})

export default router


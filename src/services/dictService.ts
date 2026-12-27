import { pool } from '../config/db'
import { NATIVE_AREA_TREE, NATIVE_MAJOR_TREE } from '../constants/nativeDictionaries'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'

export type DbExecutor = Pool | PoolConnection

export interface DictEntry {
  id: string
  shortCode: string
  fullCode: string
  name: string
  fullName?: string
}

export interface MajorNode {
  id: string
  majorName: string
  name: string
  majorCode: string
  code: string
  customCode: string
  majorPath: string
  grade: number
  majorStatus: number
  parentId: string
  sort: number
  children: MajorNode[] | null
}

export interface RankItem {
  id: string
  rankName: string
  rankStatus: number
  rankWeight: number
}

export interface BraceDictItem {
  id: string
  parentId: string
  type: string
  name: string
  code: string
  path: string
  grade: number
  sort: number
  status: number
}

const CACHE_TTL_MS = 30_000

interface CacheSlot<T> {
  expiresAt: number
  data: T
}

const cache: {
  majors: CacheSlot<RowDataPacket[]> | null
  ranks: CacheSlot<RankItem[]> | null
  dicts: CacheSlot<BraceDictItem[]> | null
} = {
  majors: null,
  ranks: null,
  dicts: null
}

export function invalidateDictCache(scope: 'all' | 'major' | 'rank' | 'dict' = 'all') {
  if (scope === 'all' || scope === 'major') cache.majors = null
  if (scope === 'all' || scope === 'rank') cache.ranks = null
  if (scope === 'all' || scope === 'dict') cache.dicts = null
}

async function loadMajorRows(executor: DbExecutor = pool): Promise<RowDataPacket[]> {
  const now = Date.now()
  if (executor === pool && cache.majors && cache.majors.expiresAt > now) {
    return cache.majors.data
  }
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT
      CAST(id AS CHAR) as id,
      CAST(IFNULL(parent_id, '0') AS CHAR) as parentId,
      major_name as majorName,
      IFNULL(major_code, 'A') as majorCode,
      IFNULL(custom_code, IFNULL(major_code, 'A')) as customCode,
      IFNULL(major_path, IFNULL(major_code, 'A')) as majorPath,
      IFNULL(grade, 0) as grade,
      IFNULL(sort, 1) as sort,
      IFNULL(major_status, 0) as majorStatus
     FROM brace_major
     WHERE (del_flag = 0 OR del_flag IS NULL)
     ORDER BY grade ASC, IFNULL(sort, 1) ASC, CAST(id AS UNSIGNED) ASC, id ASC`
  )
  if (executor === pool) {
    cache.majors = { data: rows, expiresAt: now + CACHE_TTL_MS }
  }
  return rows
}

async function loadRankRows(executor: DbExecutor = pool): Promise<RankItem[]> {
  const now = Date.now()
  if (executor === pool && cache.ranks && cache.ranks.expiresAt > now) {
    return cache.ranks.data
  }
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT
      CAST(id AS CHAR) as id,
      rank_name as rankName,
      IFNULL(rank_status, 1) as rankStatus,
      IFNULL(rank_weight, 1) as rankWeight
     FROM brace_rank
     ORDER BY rank_weight DESC, CAST(id AS UNSIGNED) ASC, id ASC`
  )
  const items: RankItem[] = rows.map(r => ({
    id: String(r.id),
    rankName: String(r.rankName || ''),
    rankStatus: Number(r.rankStatus ?? 1),
    rankWeight: Number(r.rankWeight ?? 1)
  }))
  if (executor === pool) {
    cache.ranks = { data: items, expiresAt: now + CACHE_TTL_MS }
  }
  return items
}

async function loadDictRows(executor: DbExecutor = pool): Promise<BraceDictItem[]> {
  const now = Date.now()
  if (executor === pool && cache.dicts && cache.dicts.expiresAt > now) {
    return cache.dicts.data
  }
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT
      CAST(id AS CHAR) as id,
      CAST(IFNULL(parent_id, '0') AS CHAR) as parentId,
      IFNULL(type, '') as type,
      IFNULL(name, '') as name,
      IFNULL(code, '') as code,
      IFNULL(path, '') as path,
      IFNULL(grade, 0) as grade,
      IFNULL(sort_no, 1) as sort,
      IFNULL(status, 1) as status
     FROM brace_dict
     WHERE (del_flag = 0 OR del_flag IS NULL)
     ORDER BY grade ASC, sort_no ASC, CAST(id AS UNSIGNED) ASC, id ASC`
  )
  const items: BraceDictItem[] = rows.map(r => ({
    id: String(r.id),
    parentId: String(r.parentId || '0'),
    type: String(r.type || ''),
    name: String(r.name || ''),
    code: String(r.code || ''),
    path: String(r.path || ''),
    grade: Number(r.grade ?? 0),
    sort: Number(r.sort ?? 1),
    status: Number(r.status ?? 1)
  }))
  if (executor === pool) {
    cache.dicts = { data: items, expiresAt: now + CACHE_TTL_MS }
  }
  return items
}

// =========================================================================
// 1. 专业字典 (brace_major)
// =========================================================================
export async function getMajorTree(
  opts: { onlyEnabled?: boolean; majorName?: string } = {},
  executor: DbExecutor = pool
): Promise<MajorNode[]> {
  const rawRows = await loadMajorRows(executor)
  if (rawRows.length === 0) {
    return (NATIVE_MAJOR_TREE as any[]).map(normalizeFallbackMajorNode)
  }

  const rows = opts.onlyEnabled
    ? rawRows.filter(r => Number(r.majorStatus) === 0)
    : rawRows

  const nodes: MajorNode[] = rows.map(r => ({
    id: String(r.id),
    majorName: String(r.majorName || ''),
    name: String(r.majorName || ''),
    majorCode: String(r.majorCode || 'A'),
    code: String(r.majorCode || 'A'),
    customCode: String(r.customCode || r.majorCode || 'A'),
    majorPath: String(r.majorPath || r.majorCode || 'A'),
    grade: Number(r.grade ?? 0),
    majorStatus: Number(r.majorStatus ?? 0),
    parentId: String(r.parentId || '0'),
    sort: Number(r.sort ?? 1),
    children: null
  }))

  const roots = nodes.filter(n => n.parentId === '0' || n.parentId === '' || n.grade === 0)
  const kw = opts.majorName ? String(opts.majorName).trim() : ''

  const tree = roots.map(root => {
    let children = nodes.filter(n => n.parentId === root.id && n.id !== root.id)
    if (kw) {
      children = children.filter(c => c.majorName.includes(kw))
    }
    return {
      ...root,
      children: children.length > 0 ? children : null
    }
  })

  if (kw) {
    return tree.filter(t => t.majorName.includes(kw) || (t.children && t.children.length > 0))
  }
  return tree
}

function normalizeFallbackMajorNode(n: any): MajorNode {
  return {
    id: String(n.id),
    majorName: String(n.name || n.majorName || ''),
    name: String(n.name || n.majorName || ''),
    majorCode: String(n.code || n.majorCode || 'A'),
    code: String(n.code || n.majorCode || 'A'),
    customCode: String(n.customCode || n.code || 'A'),
    majorPath: String(n.majorPath || n.code || 'A'),
    grade: Number(n.grade ?? 0),
    majorStatus: Number(n.majorStatus ?? 0),
    parentId: String(n.parentId || '0'),
    sort: Number(n.sort ?? 1),
    children: Array.isArray(n.children) ? n.children.map(normalizeFallbackMajorNode) : null
  }
}

export async function getEnabledLeafMajors(executor: DbExecutor = pool): Promise<MajorNode[]> {
  const rawRows = await loadMajorRows(executor)
  return rawRows
    .filter(r => Number(r.grade) === 1 && Number(r.majorStatus) === 0)
    .map(r => ({
      id: String(r.id),
      majorName: String(r.majorName || ''),
      name: String(r.majorName || ''),
      majorCode: String(r.majorCode || ''),
      code: String(r.majorCode || ''),
      customCode: String(r.customCode || r.majorCode || ''),
      majorPath: String(r.majorPath || r.majorCode || ''),
      grade: Number(r.grade),
      majorStatus: Number(r.majorStatus),
      parentId: String(r.parentId || '0'),
      sort: Number(r.sort ?? 1),
      children: null
    }))
}

export async function getMajorLookup(
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<Map<string, DictEntry>> {
  const rawRows = await loadMajorRows(executor)
  const map = new Map<string, DictEntry>()

  const rows = opts.onlyEnabled
    ? rawRows.filter(r => Number(r.majorStatus) === 0)
    : rawRows

  if (rows.length === 0) {
    indexStaticTree(NATIVE_MAJOR_TREE as any[], map)
    return map
  }

  for (const r of rows) {
    const entry: DictEntry = {
      id: String(r.id),
      shortCode: String(r.majorCode || r.id),
      fullCode: String(r.majorPath || r.majorCode || r.id),
      name: String(r.majorName || '')
    }
    for (const key of [r.id, r.majorCode, r.customCode, r.majorPath, r.majorName]) {
      if (key !== undefined && key !== null && String(key).trim() !== '') {
        map.set(String(key).trim(), entry)
      }
    }
  }
  return map
}

export async function resolveMajorFromDb(
  val?: string | null,
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<DictEntry | null> {
  if (!val) return null
  const key = String(val).trim()
  if (!key) return null
  const lookup = await getMajorLookup(opts, executor)
  return lookup.get(key) || null
}

// =========================================================================
// 2. 职称字典 (brace_rank) 与 专业-职称绑定 (brace_major_rank)
// =========================================================================
export async function getRanks(
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<RankItem[]> {
  const rows = await loadRankRows(executor)
  return opts.onlyEnabled ? rows.filter(r => r.rankStatus === 1) : rows
}

export async function getMajorRankBindings(executor: DbExecutor = pool): Promise<Map<string, Set<string>>> {
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT CAST(brace_major_id AS CHAR) as majorId, CAST(brace_rank_id AS CHAR) as rankId
     FROM brace_major_rank`
  )
  const map = new Map<string, Set<string>>()
  for (const r of rows) {
    const mId = String(r.majorId)
    const rId = String(r.rankId)
    if (!map.has(mId)) map.set(mId, new Set())
    map.get(mId)!.add(rId)
  }
  return map
}

// =========================================================================
// 3. 地区字典 (brace_dict type='area')
// =========================================================================
export async function getAreaTree(executor: DbExecutor = pool): Promise<any[]> {
  const dicts = await loadDictRows(executor)
  const areaRows = dicts.filter(d => d.type === 'area' && d.status === 1)
  if (areaRows.length === 0) {
    return NATIVE_AREA_TREE
  }

  const roots = areaRows.filter(r => r.parentId === '0' || r.grade === 0)
  return roots.map(root => {
    const children = areaRows
      .filter(c => c.parentId === root.id && c.id !== root.id)
      .map(c => ({
        id: c.id,
        code: c.code,
        customCode: c.code,
        majorPath: c.path || `${root.code}-${c.code}`,
        name: c.name,
        grade: c.grade,
        parentId: c.parentId,
        sort: c.sort,
        status: c.status,
        majorStatus: c.status,
        children: null
      }))
    return {
      id: root.id,
      code: root.code,
      customCode: root.code,
      majorPath: root.path || root.code,
      name: root.name,
      grade: root.grade,
      parentId: root.parentId,
      sort: root.sort,
      status: root.status,
      majorStatus: root.status,
      children: children.length > 0 ? children : null
    }
  })
}

export async function getAreaLookup(executor: DbExecutor = pool): Promise<Map<string, DictEntry>> {
  const dicts = await loadDictRows(executor)
  const areaRows = dicts.filter(d => d.type === 'area' && d.status === 1)
  const map = new Map<string, DictEntry>()

  if (areaRows.length === 0) {
    indexStaticTree(NATIVE_AREA_TREE as any[], map)
    return map
  }

  const rootById = new Map<string, BraceDictItem>()
  for (const r of areaRows) {
    if (r.parentId === '0' || r.grade === 0) {
      rootById.set(r.id, r)
    }
  }

  for (const r of areaRows) {
    const parent = rootById.get(r.parentId)
    const fullCode = r.path || (parent ? `${parent.code}-${r.code}` : r.code)
    const fullName = parent ? `${parent.name}-${r.name}` : r.name
    const entry: DictEntry = {
      id: r.id,
      shortCode: r.code,
      fullCode,
      name: r.name,
      fullName
    }
    const keys = [r.id, r.code, fullCode, r.name, fullName]
    // 兼容无后缀简称（如 呼和浩特、包头、兴安、锡林郭勒、阿拉善）
    if (r.name.endsWith('市') || r.name.endsWith('盟')) {
      keys.push(r.name.slice(0, -1))
    }
    for (const k of keys) {
      if (k && String(k).trim() !== '') {
        map.set(String(k).trim(), entry)
      }
    }
  }
  return map
}

export async function resolveAreaFromDb(
  val?: string | null,
  executor: DbExecutor = pool
): Promise<DictEntry | null> {
  if (!val) return null
  const raw = String(val).trim()
  if (!raw) return null
  const lookup = await getAreaLookup(executor)
  if (lookup.has(raw)) return lookup.get(raw)!
  const tail = raw.includes('-') ? raw.split('-').pop()!.trim() : raw
  return lookup.get(tail) || null
}

// =========================================================================
// 4. 学历字典 (brace_dict type='edu') & 所学专业 (brace_dict type='learn_major')
// =========================================================================
export async function getEduList(
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<BraceDictItem[]> {
  const dicts = await loadDictRows(executor)
  return dicts.filter(d => d.type === 'edu' && (!opts.onlyEnabled || d.status === 1))
}

const EDU_SHORT_ALIASES: Record<string, string[]> = {
  '博士': ['博士研究生', '博士'],
  '硕士': ['硕士研究生', '硕士'],
  '大学本科': ['本科', '大学本科'],
  '专科': ['大专', '专科'],
  '中专': ['中专及其他', '中专']
}

export async function resolveEduFromDb(
  val?: string | null,
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<BraceDictItem | null> {
  if (!val) return null
  const key = String(val).trim()
  if (!key) return null
  const list = await getEduList(opts, executor)
  const exact = list.find(e => e.id === key || e.code === key || e.name === key)
  if (exact) return exact
  const aliases = EDU_SHORT_ALIASES[key]
  if (aliases) {
    for (const alias of aliases) {
      const hit = list.find(e => e.name === alias)
      if (hit) return hit
    }
  }
  return null
}

export async function getLearnMajorList(
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<BraceDictItem[]> {
  const dicts = await loadDictRows(executor)
  return dicts.filter(d => d.type === 'learn_major' && (!opts.onlyEnabled || d.status === 1))
}

// =========================================================================
// 5. 项目 5 大通用字典 (brace_dict type='common')
// =========================================================================
export async function getCommonDictList(
  opts: { parentCode?: string; parentId?: string; onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<BraceDictItem[]> {
  const dicts = await loadDictRows(executor)
  const common = dicts.filter(d => d.type === 'common' && (opts.onlyEnabled === false ? true : d.status === 1))

  let targetParentId = opts.parentId ? String(opts.parentId).trim() : ''
  if (opts.parentCode) {
    const pCode = String(opts.parentCode).trim()
    const root = common.find(d => (d.parentId === '0' || d.grade === 0) && d.code === pCode)
    if (!root) return []
    targetParentId = root.id
  }

  if (!targetParentId) return []
  return common.filter(d => d.parentId === targetParentId)
}

export async function getCommonDictTree(
  opts: { onlyEnabled?: boolean } = {},
  executor: DbExecutor = pool
): Promise<any[]> {
  const dicts = await loadDictRows(executor)
  const common = dicts.filter(d => d.type === 'common' && (!opts.onlyEnabled || d.status === 1))
  const roots = common.filter(d => d.parentId === '0' || d.grade === 0)
  return roots.map(root => ({
    ...root,
    sort_no: root.sort,
    children: common.filter(c => c.parentId === root.id).map(c => ({ ...c, sort_no: c.sort, children: [] }))
  }))
}

export async function resolveCommonDictItem(
  parentCode: string,
  rawVal?: string | null,
  executor: DbExecutor = pool
): Promise<BraceDictItem | null> {
  if (!rawVal) return null
  const key = String(rawVal).trim()
  if (!key) return null
  const items = await getCommonDictList({ parentCode, onlyEnabled: false }, executor)
  return (
    items.find(i => i.code === key) ||
    items.find(i => i.id === key) ||
    items.find(i => i.path === key) ||
    items.find(i => i.name === key) ||
    null
  )
}

export async function normalizeCommonDictCode(
  parentCode: string,
  rawVal?: string | null,
  executor: DbExecutor = pool
): Promise<string> {
  if (!rawVal) return ''
  const key = String(rawVal).trim()
  if (!key) return ''
  const item = await resolveCommonDictItem(parentCode, key, executor)
  return item?.code || key
}

export async function translateCommonDictName(
  parentCode: string,
  rawVal?: string | null,
  executor: DbExecutor = pool
): Promise<string> {
  if (!rawVal) return ''
  const key = String(rawVal).trim()
  if (!key) return ''
  const item = await resolveCommonDictItem(parentCode, key, executor)
  return item?.name || key
}

function indexStaticTree(nodes: any[], target: Map<string, DictEntry>, parentName?: string) {
  for (const node of nodes || []) {
    const fullName = parentName ? `${parentName}-${node.name}` : node.name
    const entry: DictEntry = {
      id: String(node.id || ''),
      shortCode: String(node.code || node.id || ''),
      fullCode: String(node.majorPath || node.code || node.id || ''),
      name: String(node.name || ''),
      fullName
    }
    for (const key of [node.id, node.code, node.customCode, node.majorPath, node.name, fullName]) {
      if (key !== undefined && key !== null && String(key).trim() !== '') {
        target.set(String(key).trim(), entry)
      }
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      indexStaticTree(node.children, target, node.name)
    }
  }
}

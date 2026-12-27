import { pool } from '../config/db'
import { NATIVE_AREA_TREE, NATIVE_MAJOR_TREE } from '../constants/nativeDictionaries'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'

export type DbExecutor = Pool | PoolConnection
export type ExtractMethod = 'random' | 'preferred' | 'manual'

export const CORE_EXTRACT_LOCK_NAME = 'geology_core_extract_lock'
export const CORE_EXTRACT_LOCK_TIMEOUT_SEC = 15

export interface MemberMajorSlot {
  major: string
  areas: string[]
  num: number
}

export interface ParsedRuleSnapshot {
  extractMethod: ExtractMethod
  avoidDays: number
  maxExtractCount: number
  avoidUnitNames: string[]
  avoidUnitCodes: string[]
  avoidExpertIds: string[]
  manualLeader: string[]
  manualExperts: string[]
  leaderNum: number
  leaderMajor: string
  leaderArea: string[]
  memberMajors: MemberMajorSlot[]
  totalExpertNum: number
}

export interface EligibleCandidateRow {
  id: string
  ei_name: string
  id_number: string | null
  ent_name: string | null
  ent_code: string | null
  phone: string | null
  account: string | null
  area_code: string | null
  area_text: string | null
  leader: number
  if_retire: number
  assess_score: number
  rank_name: string | null
  rank_weight: number
  major_codes: string | null
  major_names: string | null
  study_major: string | null
  study_major_name: string | null
  history_count?: number
  preferred_score?: number
}

export interface CandidateQueryOptions {
  isLeader: boolean
  major?: string
  areas?: string[]
  extractMethod: ExtractMethod
  avoidDays: number
  maxExtractCount: number
  avoidUnitNames: string[]
  avoidUnitCodes: string[]
  excludeEiIds: string[]
  demandExpertIds?: string[]
  reviewTime?: Date | string | null
  excludeBusyElsewhere?: boolean
  projectIdForBusyCheck?: string | number | null
}

export interface SubstituteNotificationItem {
  id: string
  projectId: string
  ruleId: string
  groupId: string
  conditionKey: string
  eiId: string
  eiName: string
  phone: string
}

// =========================================================================
// 1. 单调递增防碰撞 ID 生成器 (BigInt 安全整数范围: ms * 1000 + seq)
// =========================================================================
let lastIdMs = 0
let lastIdSeq = 0

export function nextExtractId(): string {
  let nowMs = Date.now()
  if (nowMs <= lastIdMs) {
    lastIdSeq += 1
    if (lastIdSeq >= 1000) {
      lastIdMs += 1
      lastIdSeq = 0
    }
    nowMs = lastIdMs
  } else {
    lastIdMs = nowMs
    lastIdSeq = 0
  }
  return String(nowMs * 1000 + lastIdSeq)
}

// =========================================================================
// 2. 专业与地区字典索引（直接从静态字典树构建，无循环依赖）
// =========================================================================
interface DictEntry {
  shortCode: string
  fullCode: string
  name: string
}

const MAJOR_LOOKUP = new Map<string, DictEntry>()
const AREA_LOOKUP = new Map<string, DictEntry>()

function indexTree(nodes: any[], target: Map<string, DictEntry>) {
  for (const node of nodes || []) {
    const entry: DictEntry = {
      shortCode: String(node.code || node.id || ''),
      fullCode: String(node.majorPath || node.code || node.id || ''),
      name: String(node.name || '')
    }
    for (const key of [node.id, node.code, node.customCode, node.majorPath, node.name]) {
      if (key !== undefined && key !== null && String(key).trim() !== '') {
        target.set(String(key).trim(), entry)
      }
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      indexTree(node.children, target)
    }
  }
}

indexTree(NATIVE_MAJOR_TREE as any[], MAJOR_LOOKUP)
indexTree(NATIVE_AREA_TREE as any[], AREA_LOOKUP)

export function resolveMajorLabel(codeOrName?: string | null): string {
  if (!codeOrName) return '评审专家'
  const key = String(codeOrName).trim()
  const hit = MAJOR_LOOKUP.get(key)
  return hit?.name || key
}

function resolveMajorMatchTokens(majorVal: string): { fullCode: string; shortCode: string; name: string } {
  const raw = String(majorVal).trim()
  const hit = MAJOR_LOOKUP.get(raw)
  const shortCode = hit?.shortCode || (raw.includes('-') ? raw.split('-').pop()! : raw)
  const fullCode = hit?.fullCode || raw
  const name = hit?.name || raw
  return { fullCode, shortCode, name }
}

function normalizeAreaArray(val: any): string[] {
  if (!val) return []
  const arr = Array.isArray(val) ? val.flat(Infinity) : [val]
  const out: string[] = []
  for (const item of arr) {
    if (item === null || item === undefined) continue
    const s = String(item).trim()
    if (!s || s === 'A' || s === '内蒙古自治区' || s === '不限地区') continue
    if (!out.includes(s)) out.push(s)
  }
  return out
}

function normalizeIdArray(val: any): string[] {
  if (!val) return []
  const arr = Array.isArray(val) ? val : [val]
  const out: string[] = []
  for (const item of arr) {
    if (item === null || item === undefined) continue
    const s = typeof item === 'object' ? String(item.id || item.eiId || '').trim() : String(item).trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

// =========================================================================
// 3. 规则快照统一解析器（适配 Node 扁平 JSON 与历史 Java 嵌套 JSON）
// =========================================================================
function mapExtractMethod(val: any, conditionType?: any): ExtractMethod {
  if (Number(conditionType) === 2) return 'manual'
  if (val === 'preferred' || val === 'manual' || val === 'random') return val
  const num = Number(val)
  // 对齐 Java ExpertWayEnum: RANDOM_EXPERT(10), SUBJECTIVE_EXPERT(11), EXCELLENT_EXPERT(12)
  if (num === 12) return 'preferred'
  if (num === 11) return 'manual'
  return 'random'
}

function collectAvoidUnits(rawList: any, names: string[], codes: string[]) {
  if (!Array.isArray(rawList)) return
  for (const item of rawList) {
    if (!item) continue
    if (typeof item === 'string') {
      const s = item.trim()
      if (s && !names.includes(s)) names.push(s)
    } else if (typeof item === 'object') {
      const name = String(item.companyName || item.entName || '').trim()
      const code = String(item.entCode || item.companyCode || '').trim()
      if (name && !names.includes(name)) names.push(name)
      if (code && !codes.includes(code)) codes.push(code)
    }
  }
}

export function parseRuleSnapshot(raw: any): ParsedRuleSnapshot {
  let obj: any = raw
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw)
    } catch {
      obj = null
    }
  }
  if (!obj || typeof obj !== 'object') {
    return {
      extractMethod: 'random',
      avoidDays: 0,
      maxExtractCount: 0,
      avoidUnitNames: [],
      avoidUnitCodes: [],
      avoidExpertIds: [],
      manualLeader: [],
      manualExperts: [],
      leaderNum: 1,
      leaderMajor: '',
      leaderArea: [],
      memberMajors: [],
      totalExpertNum: 5
    }
  }

  const avoidUnitNames: string[] = []
  const avoidUnitCodes: string[] = []
  const avoidExpertIds: string[] = []

  // 判断是否为历史 Java 嵌套结构 (commonCondition / ruleGroups)
  const isJavaNested = Boolean(obj.commonCondition || Array.isArray(obj.ruleGroups))

  if (isJavaNested) {
    const cc = obj.commonCondition || {}
    collectAvoidUnits(cc.avoidanceEiCompany, avoidUnitNames, avoidUnitCodes)
    if (Array.isArray(cc.avoidanceEiUnitCodes)) {
      for (const c of cc.avoidanceEiUnitCodes) {
        const s = String(c || '').trim()
        if (s && !avoidUnitCodes.includes(s)) avoidUnitCodes.push(s)
      }
    }
    for (const id of normalizeIdArray(cc.avoidanceEiIds)) {
      if (!avoidExpertIds.includes(id)) avoidExpertIds.push(id)
    }

    const avoidDays = cc.conditionDay !== undefined && cc.conditionDay !== null && cc.conditionDay !== ''
      ? Math.max(0, Number(cc.conditionDay) || 0)
      : 0
    const maxExtractCount = cc.conditionNum !== undefined && cc.conditionNum !== null && cc.conditionNum !== ''
      ? Math.max(0, Number(cc.conditionNum) || 0)
      : 0

    let extractMethod: ExtractMethod = 'random'
    let leaderNum = 0
    let leaderMajor = ''
    let leaderArea: string[] = []
    const manualLeader: string[] = []
    const manualExperts: string[] = []
    const memberMajors: MemberMajorSlot[] = []

    const groups = Array.isArray(obj.ruleGroups) ? obj.ruleGroups : []
    for (const g of groups) {
      const isLeaderGroup = Number(g.leader) === 1 || String(g.groupId || '').toLowerCase().includes('leader')
      const infos = Array.isArray(g.conditionInfos) ? g.conditionInfos : []
      for (const info of infos) {
        const mapped = mapExtractMethod(info.extractMethod, info.conditionType)
        if (mapped !== 'random') extractMethod = mapped

        const num = Math.max(0, Number(info.extractNum || 0))
        const majorCodes = Array.isArray(info.extractMajorCodes) ? info.extractMajorCodes : []
        const majorNames = Array.isArray(info.extractMajorNames) ? info.extractMajorNames : []
        const majorVal = majorCodes.length > 0
          ? String(majorCodes[majorCodes.length - 1] || '')
          : (majorNames.length > 0 ? String(majorNames[majorNames.length - 1] || '') : '')
        const areas = normalizeAreaArray(info.extractAreaCodes)
        const manualIds = normalizeIdArray(info.manualExtraEiIds)

        if (isLeaderGroup) {
          leaderNum += num
          if (!leaderMajor && majorVal) leaderMajor = majorVal
          if (leaderArea.length === 0 && areas.length > 0) leaderArea = areas
          for (const mid of manualIds) {
            if (!manualLeader.includes(mid)) manualLeader.push(mid)
          }
        } else {
          memberMajors.push({ major: majorVal, areas, num: num || 1 })
          for (const mid of manualIds) {
            if (!manualExperts.includes(mid)) manualExperts.push(mid)
          }
        }
      }
    }

    const totalExpertNum = Number(obj.extractPersonTotalNum || (leaderNum + memberMajors.reduce((s, m) => s + m.num, 0)) || 5)
    return {
      extractMethod,
      avoidDays,
      maxExtractCount,
      avoidUnitNames,
      avoidUnitCodes,
      avoidExpertIds,
      manualLeader,
      manualExperts,
      leaderNum: leaderNum > 0 ? leaderNum : 1,
      leaderMajor,
      leaderArea,
      memberMajors,
      totalExpertNum
    }
  }

  // 现行 Node 扁平 JSON 结构
  collectAvoidUnits(obj.avoidUnits, avoidUnitNames, avoidUnitCodes)
  collectAvoidUnits(obj.avoidCompanies, avoidUnitNames, avoidUnitCodes)
  if (Array.isArray(obj.avoidUnitCodes)) {
    for (const c of obj.avoidUnitCodes) {
      const s = String(c || '').trim()
      if (s && !avoidUnitCodes.includes(s)) avoidUnitCodes.push(s)
    }
  }
  for (const id of normalizeIdArray(obj.avoidExpertIds)) {
    if (!avoidExpertIds.includes(id)) avoidExpertIds.push(id)
  }

  const extractMethod = mapExtractMethod(obj.extractMethod)
  const avoidDays = obj.avoidDays !== undefined && obj.avoidDays !== null && obj.avoidDays !== ''
    ? Math.max(0, Number(obj.avoidDays) || 0)
    : 0
  const maxExtractCount = obj.maxExtractCount !== undefined && obj.maxExtractCount !== null && obj.maxExtractCount !== ''
    ? Math.max(0, Number(obj.maxExtractCount) || 0)
    : 0

  const manualLeader = normalizeIdArray(obj.manualLeader)
  const manualExperts = normalizeIdArray(obj.manualExperts)
  const leaderNum = obj.leaderNum !== undefined && obj.leaderNum !== null && obj.leaderNum !== ''
    ? Math.max(0, Number(obj.leaderNum))
    : (extractMethod === 'manual' ? Math.max(1, manualLeader.length) : 1)
  const leaderMajor = obj.leaderMajor ? String(obj.leaderMajor).trim() : ''
  const leaderArea = normalizeAreaArray(obj.leaderArea)

  const memberMajors: MemberMajorSlot[] = []
  if (Array.isArray(obj.memberMajors) && obj.memberMajors.length > 0) {
    for (const m of obj.memberMajors) {
      memberMajors.push({
        major: m.major ? String(m.major).trim() : '',
        areas: normalizeAreaArray(m.areas !== undefined ? m.areas : m.area),
        num: Math.max(0, Number(m.num || 0))
      })
    }
  } else if (extractMethod === 'manual' && manualExperts.length > 0) {
    memberMajors.push({ major: '', areas: [], num: manualExperts.length })
  }

  const totalExpertNum = Number(
    obj.totalExpertNum ||
    (leaderNum + memberMajors.reduce((s, m) => s + m.num, 0)) ||
    5
  )

  return {
    extractMethod,
    avoidDays,
    maxExtractCount,
    avoidUnitNames,
    avoidUnitCodes,
    avoidExpertIds,
    manualLeader,
    manualExperts,
    leaderNum,
    leaderMajor,
    leaderArea,
    memberMajors,
    totalExpertNum
  }
}

// =========================================================================
// 4. 纯算法函数（优选打分、洗牌、回避/退休豁免、请假时段、频次参数）
// =========================================================================

export function inferRankWeight(rankName?: string | null, explicitWeight?: number | null): number {
  if (explicitWeight !== undefined && explicitWeight !== null && Number(explicitWeight) > 0) {
    return Number(explicitWeight)
  }
  const name = String(rankName || '')
  if (name.includes('正高级') || name.includes('教授级')) return 4
  if (name.includes('副高级') || name.includes('高级')) return 3
  if (name.includes('中级') || name.includes('工程师')) return 2
  return 1
}

/**
 * 优选综合打分公式（对齐 Java Ref ActualExtractService.java:207-236）：
 * score = rankWeight * 1000 - assessScore * 100 - historyCount
 */
export function computePreferredScore(rankWeight: number, assessScore: number, historyCount: number): number {
  return rankWeight * 1000 - assessScore * 100 - historyCount
}

/**
 * 标准 Fisher-Yates 洗牌算法（返回新数组，不修改原数组）
 */
export function fisherYatesShuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

export interface PreferredSortable {
  rankWeight: number
  assessScore: number
  historyCount: number
}

/**
 * 按优选打分降序排列，同分随机打破平局
 */
export function sortPreferredCandidates<T extends PreferredSortable>(
  candidates: T[],
  rng: () => number = Math.random
): Array<T & { preferredScore: number }> {
  const decorated = candidates.map((c) => ({
    item: c,
    score: computePreferredScore(c.rankWeight, c.assessScore, c.historyCount),
    tieBreaker: rng()
  }))
  decorated.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.tieBreaker - b.tieBreaker
  })
  return decorated.map((d) => ({
    ...d.item,
    preferredScore: d.score
  }))
}

/**
 * 双维度单位回避 + 退休豁免判定（对齐 Java Ref ExpertInfoBaseServiceImpl.java:419-430）：
 * 1) 自主申报回避单位命中 -> 无论是否退休一律回避 (return true)
 * 2) 现任职单位命中 -> 若 ifRetire === 1 豁免放行 (return false)，否则回避 (return true)
 */
export function isUnitAvoided(
  expert: {
    entCode?: string | null
    entName?: string | null
    ifRetire?: number | null
    declaredAvoidUnitCodes?: string[]
    declaredAvoidUnitNames?: string[]
  },
  avoidUnitCodes: string[],
  avoidUnitNames: string[]
): boolean {
  const codeSet = new Set(avoidUnitCodes.filter(Boolean).map((s) => s.trim()))
  const nameSet = new Set(avoidUnitNames.filter(Boolean).map((s) => s.trim()))
  if (codeSet.size === 0 && nameSet.size === 0) return false

  // 1. 自主申报回避单位（不因退休豁免）
  for (const c of expert.declaredAvoidUnitCodes || []) {
    if (c && codeSet.has(c.trim())) return true
  }
  for (const n of expert.declaredAvoidUnitNames || []) {
    if (n && nameSet.has(n.trim())) return true
  }

  // 2. 现任职单位（退休专家 if_retire = 1 豁免）
  const currentMatched =
    (expert.entCode ? codeSet.has(expert.entCode.trim()) : false) ||
    (expert.entName ? nameSet.has(expert.entName.trim()) : false)
  if (currentMatched) {
    return Number(expert.ifRetire || 0) !== 1
  }
  return false
}

/**
 * 请假时段重叠判定（对齐 Java Ref ExpertInfoBaseMapper.xml:94-110）
 * 区间为半开区间 [startTime, endTime)
 */
export function isLeaveOverlapping(
  leave: {
    startTime: Date | string
    endTime: Date | string
    auditState: number
    leaveState: number
    delFlag?: number | null
  },
  checkTimes: Array<Date | string | null | undefined>
): boolean {
  if (Number(leave.auditState) !== 1) return false
  if (Number(leave.leaveState) !== 0 && Number(leave.leaveState) !== 1) return false
  if (Number(leave.delFlag || 0) === 1) return false

  const startMs = new Date(leave.startTime).getTime()
  const endMs = new Date(leave.endTime).getTime()
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false

  for (const t of checkTimes) {
    if (!t) continue
    const tMs = new Date(t).getTime()
    if (Number.isNaN(tMs)) continue
    if (startMs <= tMs && endMs > tMs) return true
  }
  return false
}

/**
 * 按当前时间计算已审核通过请假单的 leave_state：
 * 0 = 待生效 (now < start), 1 = 生效中 (start <= now < end), 2 = 已失效 (now >= end)
 */
export function computeLeaveState(
  startTime: Date | string,
  endTime: Date | string,
  now: Date = new Date()
): 0 | 1 | 2 {
  const nowMs = now.getTime()
  const startMs = new Date(startTime).getTime()
  const endMs = new Date(endTime).getTime()
  if (nowMs < startMs) return 0
  if (nowMs >= endMs) return 2
  return 1
}

/**
 * 构建频次与冷却期 SQL 子句及参数
 */
export function buildFrequencyFilterSql(avoidDays: number, maxExtractCount: number): {
  clauses: string[]
  params: any[]
} {
  const clauses: string[] = []
  const params: any[] = []

  if (avoidDays > 0) {
    clauses.push(
      `NOT EXISTS (
        SELECT 1 FROM extract_rule_result r_cool
        WHERE r_cool.ei_id = b.id
          AND r_cool.participate_state = 1
          AND IFNULL(r_cool.avoidance_flag, 0) = 0
          AND COALESCE(r_cool.confirm_date, r_cool.insert_time) >= DATE_SUB(NOW(), INTERVAL ? DAY)
      )`
    )
    params.push(avoidDays)
  }

  if (maxExtractCount > 0) {
    clauses.push(
      `(SELECT COUNT(*) FROM extract_rule_result r_freq
        WHERE r_freq.ei_id = b.id
          AND r_freq.participate_state = 1
          AND IFNULL(r_freq.avoidance_flag, 0) = 0
          AND COALESCE(r_freq.confirm_date, r_freq.insert_time) >= DATE_SUB(NOW(), INTERVAL 1 MONTH)
      ) < ?`
    )
    params.push(maxExtractCount)
  }

  return { clauses, params }
}

// =========================================================================
// 5. 数据库查询与核心抽取执行
// =========================================================================

export async function loadRuleSnapshot(
  db: DbExecutor,
  ruleId: string | number,
  projectId?: string | number | null
): Promise<ParsedRuleSnapshot> {
  let rawSnap: any = null
  const [snaps] = await db.query<RowDataPacket[]>(
    `SELECT rule_snapshot FROM extract_rule_snapshot WHERE rule_id = ? ORDER BY id DESC LIMIT 1`,
    [ruleId]
  )
  if (snaps[0]?.rule_snapshot) {
    rawSnap = snaps[0].rule_snapshot
  } else if (projectId) {
    const [pSnaps] = await db.query<RowDataPacket[]>(
      `SELECT rule_snapshot FROM extract_rule_snapshot WHERE project_id = ? ORDER BY id DESC LIMIT 1`,
      [projectId]
    )
    if (pSnaps[0]?.rule_snapshot) {
      rawSnap = pSnaps[0].rule_snapshot
    }
  }
  return parseRuleSnapshot(rawSnap)
}

function buildMajorWhereClause(majorVal?: string): { clause: string; params: any[] } {
  if (!majorVal || !String(majorVal).trim()) return { clause: '', params: [] }
  const { fullCode, shortCode, name } = resolveMajorMatchTokens(majorVal)
  const clause = `AND (
    b.study_major = ? OR b.study_major LIKE ? OR b.study_major_name LIKE ?
    OR EXISTS (
      SELECT 1 FROM expert_info_major m_flt
      WHERE m_flt.ei_id = b.id
        AND (
          m_flt.major_code = ? OR m_flt.major_code = ? OR m_flt.major_code LIKE ?
          OR m_flt.major_name = ? OR m_flt.major_name LIKE ?
        )
    )
  )`
  return {
    clause,
    params: [fullCode, `%${shortCode}%`, `%${name}%`, fullCode, shortCode, `%${shortCode}%`, name, `%${name}%`]
  }
}

function buildAreaWhereClause(areas?: string[]): { clause: string; params: any[] } {
  const validAreas = normalizeAreaArray(areas)
  if (validAreas.length === 0) return { clause: '', params: [] }
  const ors: string[] = []
  const params: any[] = []
  for (const rawA of validAreas) {
    const cleanA = rawA.includes('；') ? rawA.split('；').pop()! : rawA.includes('/') ? rawA.split('/').pop()! : rawA
    const hit = AREA_LOOKUP.get(cleanA) || AREA_LOOKUP.get(rawA)
    const shortArea = hit?.shortCode || (cleanA.includes('-') ? cleanA.split('-').pop()! : cleanA)
    const cityName = hit?.name || cleanA
    ors.push(`(b.area_code = ? OR b.area_code = ? OR b.area_code LIKE ? OR b.area_text = ? OR b.area_text LIKE ?)`)
    params.push(cleanA, shortArea, `%${shortArea}%`, cityName, `%${cityName}%`)
  }
  return {
    clause: `AND (${ors.join(' OR ')})`,
    params
  }
}

function buildUnitAvoidanceWhereClause(
  avoidUnitCodes: string[],
  avoidUnitNames: string[]
): { clauses: string[]; params: any[] } {
  const codes = avoidUnitCodes.filter(Boolean).map((s) => s.trim())
  const names = avoidUnitNames.filter(Boolean).map((s) => s.trim())
  if (codes.length === 0 && names.length === 0) return { clauses: [], params: [] }

  const clauses: string[] = []
  const params: any[] = []

  // 1. 现任职单位回避 + 退休豁免 (if_retire = 1 豁免)
  const currentMatchParts: string[] = []
  const currentParams: any[] = []
  if (codes.length > 0) {
    currentMatchParts.push(`b.ent_code IN (${codes.map(() => '?').join(',')})`)
    currentParams.push(...codes)
  }
  if (names.length > 0) {
    currentMatchParts.push(`b.ent_name IN (${names.map(() => '?').join(',')})`)
    currentParams.push(...names)
  }
  clauses.push(`(IFNULL(b.if_retire, 0) = 1 OR NOT (${currentMatchParts.join(' OR ')}))`)
  params.push(...currentParams)

  // 2. 自主申报回避单位（不因退休豁免）
  const declaredMatchParts: string[] = []
  const declaredParams: any[] = []
  if (codes.length > 0) {
    declaredMatchParts.push(`u.ent_code IN (${codes.map(() => '?').join(',')})`)
    declaredParams.push(...codes)
  }
  if (names.length > 0) {
    declaredMatchParts.push(`u.ent_name IN (${names.map(() => '?').join(',')})`)
    declaredParams.push(...names)
  }
  clauses.push(
    `NOT EXISTS (
      SELECT 1 FROM expert_info_avoid_unit u
      WHERE u.ei_id = b.id
        AND IFNULL(u.del_flag, 0) = 0
        AND (${declaredMatchParts.join(' OR ')})
    )`
  )
  params.push(...declaredParams)

  return { clauses, params }
}

function buildLeaveWhereClause(reviewTime?: Date | string | null): { clause: string; params: any[] } {
  const params: any[] = []
  let overlapExpr = `(t4.start_time <= NOW() AND t4.end_time > NOW())`
  if (reviewTime) {
    overlapExpr += ` OR (t4.start_time <= ? AND t4.end_time > ?)`
    params.push(reviewTime, reviewTime)
  }
  return {
    clause: `NOT EXISTS (
      SELECT 1 FROM expert_info_leave t4
      WHERE t4.ei_id = b.id
        AND t4.leave_state IN (0, 1)
        AND t4.audit_state = 1
        AND IFNULL(t4.del_flag, 0) = 0
        AND (${overlapExpr})
    )`,
    params
  }
}

/**
 * 统一核心候选人查询与排序（供正式抽取、补抽、单人替换补抽、预抽取、备选池复核统一复用）
 */
export async function queryEligibleCandidates(
  db: DbExecutor,
  options: CandidateQueryOptions
): Promise<EligibleCandidateRow[]> {
  const whereParts: string[] = [
    // 模块 1: 硬资格过滤
    `IFNULL(b.if_latest, 1) = 1`,
    `IFNULL(b.if_black, 0) = 0`,
    `IFNULL(b.if_stop, 0) = 0`,
    `b.audit_state = 1`,
    `IFNULL(b.if_lock, 0) = 0`
  ]
  const params: any[] = []

  // 模块 7: 排除他项目正在通知/待确认专家
  if (options.excludeBusyElsewhere !== false) {
    whereParts.push(
      `NOT EXISTS (
        SELECT 1 FROM extract_rule_result r_busy
        WHERE r_busy.ei_id = b.id
          AND r_busy.participate_state IS NULL
          AND IFNULL(r_busy.avoidance_flag, 0) = 0
          ${options.projectIdForBusyCheck ? 'AND CAST(r_busy.project_id AS CHAR) != ?' : ''}
      )`
    )
    if (options.projectIdForBusyCheck) {
      params.push(String(options.projectIdForBusyCheck))
    }
  }

  // 模块 4: 双维度单位回避 + 退休豁免
  const unitAvoid = buildUnitAvoidanceWhereClause(options.avoidUnitCodes, options.avoidUnitNames)
  whereParts.push(...unitAvoid.clauses)
  params.push(...unitAvoid.params)

  // 模块 2: 频次与冷却期
  const freq = buildFrequencyFilterSql(options.avoidDays, options.maxExtractCount)
  whereParts.push(...freq.clauses)
  params.push(...freq.params)

  // 模块 5: 请假时段重叠校验（移除静态 if_leave = 0）
  const leaveFilter = buildLeaveWhereClause(options.reviewTime)
  whereParts.push(leaveFilter.clause)
  params.push(...leaveFilter.params)

  // 角色过滤：组长槽位限定 leader = 1；组员槽位允许组长资格专家参选（对齐 Java Ref）
  if (options.isLeader) {
    whereParts.push(`b.leader = 1`)
  }

  // 排除已抽/回避指定专家 ID
  const uniqueExclude = Array.from(new Set(options.excludeEiIds.filter(Boolean).map(String)))
  if (uniqueExclude.length > 0) {
    whereParts.push(`CAST(b.id AS CHAR) NOT IN (${uniqueExclude.map(() => '?').join(',')})`)
    params.push(...uniqueExclude)
  }

  // 手动指定模式：限定指定专家 ID 集合（不再额外受专业/地区筛选限制，但仍严格过上方全部资格/回避/请假/频次/锁定/并发校验）
  if (options.extractMethod === 'manual') {
    const demandIds = Array.from(new Set((options.demandExpertIds || []).filter(Boolean).map(String)))
    if (demandIds.length === 0) {
      return []
    }
    whereParts.push(`CAST(b.id AS CHAR) IN (${demandIds.map(() => '?').join(',')})`)
    params.push(...demandIds)
  } else {
    // 非手动模式：应用专业与地区过滤
    const majorFilter = buildMajorWhereClause(options.major)
    if (majorFilter.clause) {
      whereParts.push(majorFilter.clause.replace(/^AND\s+/i, ''))
      params.push(...majorFilter.params)
    }
    const areaFilter = buildAreaWhereClause(options.areas)
    if (areaFilter.clause) {
      whereParts.push(areaFilter.clause.replace(/^AND\s+/i, ''))
      params.push(...areaFilter.params)
    }
  }

  const sql = `
    SELECT
      CAST(b.id AS CHAR) AS id,
      b.ei_name,
      b.id_number,
      b.ent_name,
      b.ent_code,
      b.phone,
      b.account,
      b.area_code,
      b.area_text,
      IFNULL(b.leader, 2) AS leader,
      IFNULL(b.if_retire, 0) AS if_retire,
      IFNULL(b.assess_score, 0) AS assess_score,
      b.study_major,
      b.study_major_name,
      GROUP_CONCAT(DISTINCT m.major_code ORDER BY m.id SEPARATOR ',') AS major_codes,
      GROUP_CONCAT(DISTINCT m.major_name ORDER BY m.id SEPARATOR ',') AS major_names,
      MAX(COALESCE(br.rank_name, m.rank_name)) AS rank_name,
      MAX(COALESCE(br.rank_weight, 0)) AS rank_weight
    FROM expert_info_base b
    LEFT JOIN expert_info_major m ON m.ei_id = b.id AND IFNULL(m.del_flag, 0) = 0
    LEFT JOIN brace_rank br ON br.id = m.rank_code
    WHERE ${whereParts.join(' AND ')}
    GROUP BY b.id
  `

  const [rows] = await db.query<RowDataPacket[]>(sql, params)
  const candidates: EligibleCandidateRow[] = rows.map((r) => ({
    id: String(r.id),
    ei_name: r.ei_name || '',
    id_number: r.id_number || null,
    ent_name: r.ent_name || null,
    ent_code: r.ent_code || null,
    phone: r.phone || null,
    account: r.account || null,
    area_code: r.area_code || null,
    area_text: r.area_text || null,
    leader: Number(r.leader || 2),
    if_retire: Number(r.if_retire || 0),
    assess_score: Number(r.assess_score || 0),
    rank_name: r.rank_name || null,
    rank_weight: inferRankWeight(r.rank_name, Number(r.rank_weight || 0)),
    major_codes: r.major_codes || r.study_major || null,
    major_names: r.major_names || r.study_major_name || null,
    study_major: r.study_major || null,
    study_major_name: r.study_major_name || null
  }))

  if (candidates.length === 0) return []

  // 模块 3: 三种抽取模式排序
  if (options.extractMethod === 'preferred') {
    const eiIds = candidates.map((c) => c.id)
    const [countRows] = await db.query<RowDataPacket[]>(
      `SELECT CAST(ei_id AS CHAR) AS ei_id, COUNT(*) AS cnt
       FROM extract_rule_result
       WHERE CAST(ei_id AS CHAR) IN (${eiIds.map(() => '?').join(',')})
         AND participate_state = 1
         AND IFNULL(avoidance_flag, 0) = 0
       GROUP BY ei_id`,
      eiIds
    )
    const historyMap = new Map<string, number>()
    for (const cr of countRows) {
      historyMap.set(String(cr.ei_id), Number(cr.cnt || 0))
    }

    const enriched = candidates.map((c) => ({
      ...c,
      rankWeight: c.rank_weight,
      assessScore: c.assess_score,
      historyCount: historyMap.get(c.id) || 0
    }))
    const sorted = sortPreferredCandidates(enriched)
    return sorted.map((s) => ({
      ...s,
      history_count: s.historyCount,
      preferred_score: s.preferredScore
    }))
  }

  if (options.extractMethod === 'manual') {
    const orderMap = new Map<string, number>()
    ;(options.demandExpertIds || []).forEach((id, i) => orderMap.set(String(id), i))
    return [...candidates].sort((a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999))
  }

  // random: 服务端全量候选 Fisher-Yates 标准洗牌
  return fisherYatesShuffle(candidates)
}

/**
 * 手动指定专家不足时，诊断被过滤掉的指定专家具体原因
 */
export async function diagnoseManualShortfall(
  db: DbExecutor,
  demandIds: string[],
  eligibleIds: string[],
  isLeader: boolean
): Promise<string> {
  const eligibleSet = new Set(eligibleIds.map(String))
  const missingIds = demandIds.filter((id) => !eligibleSet.has(String(id)))
  if (missingIds.length === 0) return ''

  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT CAST(id AS CHAR) AS id, ei_name, IFNULL(if_latest, 1) AS if_latest,
            IFNULL(if_black, 0) AS if_black, IFNULL(if_stop, 0) AS if_stop,
            audit_state, IFNULL(if_lock, 0) AS if_lock, IFNULL(leader, 2) AS leader
     FROM expert_info_base
     WHERE CAST(id AS CHAR) IN (${missingIds.map(() => '?').join(',')})`,
    missingIds
  )
  const rowMap = new Map<string, RowDataPacket>()
  for (const r of rows) rowMap.set(String(r.id), r)

  const reasons: string[] = []
  for (const id of missingIds) {
    const r = rowMap.get(String(id))
    if (!r) {
      reasons.push(`专家(${id})不存在`)
      continue
    }
    const flags: string[] = []
    if (Number(r.if_latest) !== 1) flags.push('非最新版本')
    if (Number(r.if_black) === 1) flags.push('已拉黑')
    if (Number(r.if_stop) === 1) flags.push('已停用')
    if (Number(r.audit_state) !== 1) flags.push('未审核通过')
    if (Number(r.if_lock) === 1) flags.push('已被其他项目锁定')
    if (isLeader && Number(r.leader) !== 1) flags.push('无组长资格')
    if (flags.length === 0) flags.push('触发单位回避/冷却期频次限制/请假时段冲突或已被占用')
    reasons.push(`${r.ei_name || id}(${flags.join('、')})`)
  }
  return reasons.join('；')
}

// =========================================================================
// 6. 抽取结果落库与全量备选候选池持久化
// =========================================================================

export interface InsertResultParams {
  projectId: string | number
  ruleId: string | number
  sextRuleId?: string | number | null
  groupId: string
  isLeader: boolean
  conditionKey: string
  conditionId: string | number
  extBatchNum: number
  candidate: EligibleCandidateRow
}

export async function insertExtractRuleResult(db: DbExecutor, p: InsertResultParams): Promise<string> {
  const resId = nextExtractId()
  await db.query(
    `INSERT INTO extract_rule_result (
      id, project_id, rule_id, sext_rule_id, group_id, leader, condition_id, condition_key, ext_batch_num,
      ei_id, ei_card_no, ei_name, ei_ent_name, ei_phone, ei_rank,
      ei_major_codes, ei_majors, ei_area_codes, ei_area_names,
      extract_time, notice_state, participate_state, insert_time
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 0, NULL, NOW())`,
    [
      resId,
      p.projectId,
      p.ruleId,
      p.sextRuleId ?? null,
      p.groupId,
      p.isLeader ? 1 : 0,
      p.conditionId,
      p.conditionKey,
      p.extBatchNum,
      p.candidate.id,
      p.candidate.id_number || null,
      p.candidate.ei_name,
      p.candidate.ent_name || null,
      p.candidate.phone || p.candidate.account || null,
      p.candidate.rank_name || null,
      p.candidate.major_codes || null,
      p.candidate.major_names || null,
      p.candidate.area_code || null,
      p.candidate.area_text || null
    ]
  )
  return resId
}

export async function saveCandidatePool(
  conn: PoolConnection,
  params: {
    projectId: string | number
    ruleId: string | number
    groupId: string
    conditionKey: string
    majorCode: string
    isLeader: boolean
    selectedCount: number
    orderedCandidates: EligibleCandidateRow[]
  }
) {
  // 清理该槽位旧的待用池记录
  await conn.query(
    `DELETE FROM extract_candidate_pool
     WHERE CAST(project_id AS CHAR) = ? AND CAST(rule_id AS CHAR) = ?
       AND group_id = ? AND condition_key = ? AND status = 0`,
    [String(params.projectId), String(params.ruleId), params.groupId, params.conditionKey]
  )

  if (params.orderedCandidates.length === 0) return

  const values: any[] = []
  const placeholders: string[] = []
  for (let i = 0; i < params.orderedCandidates.length; i++) {
    const seqNo = i + 1
    const status = seqNo <= params.selectedCount ? 1 : 0
    placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?)')
    values.push(
      params.projectId,
      params.ruleId,
      params.groupId,
      params.conditionKey,
      params.majorCode || '',
      params.isLeader ? 1 : 0,
      seqNo,
      params.orderedCandidates[i].id,
      status
    )
  }

  await conn.query(
    `INSERT INTO extract_candidate_pool (
      project_id, rule_id, group_id, condition_key, major_code, is_leader, seq_no, ei_id, status
    ) VALUES ${placeholders.join(', ')}`,
    values
  )
}

/**
 * 模块 6: 从持久化备选池自动弹出下一位实时合格的替补专家并落库 extract_rule_result
 */
export async function popNextSubstituteFromPool(
  projectId: string | number,
  ruleId: string | number,
  failedResultRow: {
    id?: string | number
    group_id?: string | null
    condition_key?: string | null
    leader?: number | null
    sext_rule_id?: string | number | null
    ext_batch_num?: number | null
  }
): Promise<SubstituteNotificationItem | null> {
  const conn = await pool.getConnection()
  let lockAcquired = false
  try {
    const [lockRows] = await conn.query<RowDataPacket[]>(
      `SELECT GET_LOCK(?, ?) AS locked`,
      [CORE_EXTRACT_LOCK_NAME, CORE_EXTRACT_LOCK_TIMEOUT_SEC]
    )
    lockAcquired = Number(lockRows[0]?.locked || 0) === 1
    if (!lockAcquired) {
      console.warn(`[ExtractPool] 获取分布式抽取锁失败，暂缓自动递补 (project=${projectId}, rule=${ruleId})`)
      return null
    }

    await conn.beginTransaction()

    const conditionKey = String(failedResultRow.condition_key || '')
    const isLeader = Number(failedResultRow.leader || 0) === 1 ||
      conditionKey.toLowerCase().includes('leader')
    const groupId = failedResultRow.group_id ? String(failedResultRow.group_id) : (isLeader ? '1' : '2')

    if (!conditionKey) {
      await conn.rollback()
      return null
    }

    // 1. 加载项目评标时间与规则快照
    const [projRows] = await conn.query<RowDataPacket[]>(
      `SELECT bid_evaluation_time FROM project WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [String(projectId)]
    )
    const reviewTime = projRows[0]?.bid_evaluation_time || null
    const snapshot = await loadRuleSnapshot(conn, ruleId, projectId)

    // 2. 查询本项目所有历史抽取专家 ID（避免重复抽出）
    const [existingRows] = await conn.query<RowDataPacket[]>(
      `SELECT DISTINCT CAST(ei_id AS CHAR) AS ei_id FROM extract_rule_result WHERE CAST(project_id AS CHAR) = ?`,
      [String(projectId)]
    )
    const excludeEiIds = Array.from(new Set([
      ...existingRows.map((r) => String(r.ei_id)).filter(Boolean),
      ...snapshot.avoidExpertIds
    ]))

    // 3. 按 seq_no ASC 取出该槽位所有待用备选记录
    const [poolRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, CAST(ei_id AS CHAR) AS ei_id, seq_no, major_code, is_leader
       FROM extract_candidate_pool
       WHERE CAST(project_id AS CHAR) = ?
         AND CAST(rule_id AS CHAR) = ?
         AND group_id = ?
         AND condition_key = ?
         AND status = 0
       ORDER BY seq_no ASC`,
      [String(projectId), String(ruleId), groupId, conditionKey]
    )

    if (!poolRows || poolRows.length === 0) {
      await conn.commit()
      return null
    }

    let promoted: SubstituteNotificationItem | null = null

    for (const pRow of poolRows) {
      const candId = String(pRow.ei_id)
      // 实时复核该备选专家当前仍满足所有资格/回避/请假/频次/锁定/跨项目并发约束
      const validList = await queryEligibleCandidates(conn, {
        isLeader,
        extractMethod: 'manual', // 按指定单人 ID 精确复核资格，不再受额外专业模糊匹配干扰
        demandExpertIds: [candId],
        avoidDays: snapshot.avoidDays,
        maxExtractCount: snapshot.maxExtractCount,
        avoidUnitNames: snapshot.avoidUnitNames,
        avoidUnitCodes: snapshot.avoidUnitCodes,
        excludeEiIds,
        reviewTime,
        excludeBusyElsewhere: true,
        projectIdForBusyCheck: projectId
      })

      if (validList.length === 0) {
        await conn.query(
          `UPDATE extract_candidate_pool SET status = 2, last_update_time = NOW() WHERE id = ?`,
          [pRow.id]
        )
        continue
      }

      const candidate = validList[0]
      await conn.query(
        `UPDATE extract_candidate_pool SET status = 1, last_update_time = NOW() WHERE id = ?`,
        [pRow.id]
      )

      const newResId = await insertExtractRuleResult(conn, {
        projectId,
        ruleId,
        sextRuleId: failedResultRow.sext_rule_id ?? null,
        groupId,
        isLeader,
        conditionKey,
        conditionId: nextExtractId(),
        extBatchNum: Number(failedResultRow.ext_batch_num || 1),
        candidate
      })

      promoted = {
        id: newResId,
        projectId: String(projectId),
        ruleId: String(ruleId),
        groupId,
        conditionKey,
        eiId: candidate.id,
        eiName: candidate.ei_name,
        phone: candidate.phone || candidate.account || ''
      }
      break
    }

    await conn.commit()
    return promoted
  } catch (err: any) {
    await conn.rollback().catch(() => {})
    console.error('[ExtractPool] 自动顺位递补异常:', err.message)
    return null
  } finally {
    if (lockAcquired) {
      await conn.query(`SELECT RELEASE_LOCK(?)`, [CORE_EXTRACT_LOCK_NAME]).catch(() => {})
    }
    conn.release()
  }
}

// =========================================================================
// 7. 模块 5 配套: 请假状态定时生效与到期自动失效恢复
// =========================================================================
export async function syncLeaveStates(): Promise<{
  expiredCount: number
  activatedCount: number
  restoredExperts: number
}> {
  try {
    // 1. 到期请假自动置为已失效 (leave_state = 2)
    const [expRes]: any = await pool.query(
      `UPDATE expert_info_leave
       SET leave_state = 2,
           leave_lose_time = IFNULL(leave_lose_time, NOW()),
           leave_lose_remark = IFNULL(leave_lose_remark, '假期时间到自动失效'),
           last_update_time = NOW()
       WHERE audit_state = 1
         AND IFNULL(del_flag, 0) = 0
         AND leave_state IN (0, 1)
         AND end_time <= NOW()`
    )

    // 2. 已到达开始时间的待生效请假自动置为生效中 (leave_state = 1)
    const [actRes]: any = await pool.query(
      `UPDATE expert_info_leave
       SET leave_state = 1, last_update_time = NOW()
       WHERE audit_state = 1
         AND IFNULL(del_flag, 0) = 0
         AND leave_state = 0
         AND start_time <= NOW()
         AND end_time > NOW()`
    )

    // 3. 同步 expert_info_base.if_leave = 1 (存在当前生效中的请假单)
    await pool.query(
      `UPDATE expert_info_base b
       SET b.if_leave = 1
       WHERE IFNULL(b.if_leave, 0) = 0
         AND EXISTS (
           SELECT 1 FROM expert_info_leave l
           WHERE l.ei_id = b.id
             AND l.audit_state = 1
             AND l.leave_state = 1
             AND IFNULL(l.del_flag, 0) = 0
             AND l.start_time <= NOW()
             AND l.end_time > NOW()
         )`
    )

    // 4. 同步 expert_info_base.if_leave = 0 (无有效生效中请假单的专家自动恢复)
    const [restoredRes]: any = await pool.query(
      `UPDATE expert_info_base b
       SET b.if_leave = 0
       WHERE b.if_leave = 1
         AND NOT EXISTS (
           SELECT 1 FROM expert_info_leave l
           WHERE l.ei_id = b.id
             AND l.audit_state = 1
             AND l.leave_state = 1
             AND IFNULL(l.del_flag, 0) = 0
             AND l.start_time <= NOW()
             AND l.end_time > NOW()
         )`
    )

    const summary = {
      expiredCount: Number(expRes?.affectedRows || 0),
      activatedCount: Number(actRes?.affectedRows || 0),
      restoredExperts: Number(restoredRes?.affectedRows || 0)
    }
    if (summary.expiredCount > 0 || summary.activatedCount > 0 || summary.restoredExperts > 0) {
      console.log(
        `[LeaveSync] 请假状态同步完成: 到期失效=${summary.expiredCount}, 定时生效=${summary.activatedCount}, 自动恢复回库=${summary.restoredExperts}`
      )
    }
    return summary
  } catch (err: any) {
    console.warn('[LeaveSync] 请假状态同步异常:', err.message)
    return { expiredCount: 0, activatedCount: 0, restoredExperts: 0 }
  }
}

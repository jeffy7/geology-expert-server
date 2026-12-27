import fs from 'fs'
import ExcelJS from 'exceljs'
import { pool } from '../config/db'
import type { RowDataPacket } from 'mysql2/promise'
import {
  APPLY_WAY,
  APPLY_WAY_TEXT_TO_CODE,
  LEADER,
  SEX,
  SOURCE_TYPE,
  YES_NO
} from '../constants/enums'
import {
  getAreaLookup,
  getAreaTree,
  getEduList,
  getEnabledLeafMajors,
  getLearnMajorList,
  getMajorRankBindings,
  getRanks,
  resolveEduFromDb
} from './dictService'
import { nextExtractId } from './extractService'

export const IMPORT_HEADERS = [
  '专家姓名',
  '所属专业',
  '是否退休',
  '是否组长',
  '专家性别',
  '专家身份证号',
  '手机号',
  '单位统一社会信用代码',
  '所属单位',
  '所属地区',
  '学历',
  '所学专业',
  '职称',
  '申请方式'
] as const

const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CODES = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

/**
 * GB 11643-1999 18位居民身份证严格格式与校验位验证
 */
export function validateChineseIdNumber(raw: string): { valid: boolean; normalized: string; reason?: string } {
  const id = String(raw || '').trim().toUpperCase()
  if (!id) return { valid: false, normalized: id, reason: '身份证号不能为空' }
  if (!/^\d{17}[\dX]$/.test(id)) {
    return { valid: false, normalized: id, reason: `身份证号【${id}】须为18位有效居民身份证号` }
  }
  const year = parseInt(id.slice(6, 10), 10)
  const month = parseInt(id.slice(10, 12), 10)
  const day = parseInt(id.slice(12, 14), 10)
  const birth = new Date(year, month - 1, day)
  if (
    year < 1900 ||
    year > 2100 ||
    birth.getFullYear() !== year ||
    birth.getMonth() !== month - 1 ||
    birth.getDate() !== day
  ) {
    return { valid: false, normalized: id, reason: `身份证号【${id}】出生日期无效` }
  }
  let sum = 0
  for (let i = 0; i < 17; i++) {
    sum += parseInt(id[i], 10) * ID_WEIGHTS[i]
  }
  const expected = ID_CHECK_CODES[sum % 11]
  if (id[17] !== expected) {
    return { valid: false, normalized: id, reason: `身份证号【${id}】校验位不合法（应为 ${expected}）` }
  }
  return { valid: true, normalized: id }
}

/**
 * 将 ExcelJS 单元格值安全转为字符串（规避 inlineStr、富文本、公式、长数字科学计数法）
 */
function cellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return String(val)
    return val.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 })
  }
  if (typeof val === 'boolean') return val ? 'true' : 'false'
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10)
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map(rt => rt.text || '').join('').trim()
    }
    if ('text' in val && typeof (val as any).text === 'string') {
      return (val as any).text.trim()
    }
    if ('result' in val) {
      return cellValueToString((val as any).result)
    }
  }
  return String(val).trim()
}

/**
 * 使用 ExcelJS 解析上传的 .xlsx 文件（同时兼容 .csv）
 */
export async function parseExpertImportFile(
  filePath: string,
  originalName: string
): Promise<{ headers: Record<string, number>; rows: { rowNum: number; data: Record<string, string> }[] }> {
  const isXlsx = originalName.toLowerCase().endsWith('.xlsx')
  const rawRows: { rowIndex: number; cols: string[] }[] = []

  if (isXlsx) {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(filePath)
    const sheet = workbook.worksheets.find(ws => ws.state !== 'hidden' && ws.state !== 'veryHidden') || workbook.worksheets[0]
    if (!sheet) {
      throw new Error('Excel 文件中未找到有效的工作表')
    }
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cols: string[] = []
      const maxCol = Math.max(row.cellCount, IMPORT_HEADERS.length)
      for (let c = 1; c <= maxCol; c++) {
        cols.push(cellValueToString(row.getCell(c).value))
      }
      rawRows.push({ rowIndex: rowNumber, cols })
    })
  } else {
    const content = fs.readFileSync(filePath, 'utf8')
    const cleanContent = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content
    const lines = cleanContent.split(/\r?\n/)
    let lineIdx = 1
    for (const line of lines) {
      if (line.trim().length > 0) {
        const cols = parseCsvLine(line)
        rawRows.push({ rowIndex: lineIdx, cols })
      }
      lineIdx++
    }
  }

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
    throw new Error('未识别到包含【专家姓名】的标准表头行，请使用系统最新下载的标准模板！')
  }

  const headers: Record<string, number> = {}
  for (let colIdx = 0; colIdx < headerCols.length; colIdx++) {
    const name = (headerCols[colIdx] || '').trim()
    if (name) headers[name] = colIdx
  }

  const rows: { rowNum: number; data: Record<string, string> }[] = []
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

function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

/**
 * 动态从 DB 生成专家批量导入 .xlsx 模板（含 _字典基准 隐藏表与 DataValidation 下拉）
 */
export async function generateDynamicImportTemplateBuffer(): Promise<Buffer> {
  const [majors, ranks, areaTree, eduList, learnMajorList] = await Promise.all([
    getEnabledLeafMajors(),
    getRanks({ onlyEnabled: true }),
    getAreaTree(),
    getEduList({ onlyEnabled: true }),
    getLearnMajorList({ onlyEnabled: true })
  ])

  const areaOptions: string[] = []
  for (const prov of areaTree) {
    if (Array.isArray(prov.children) && prov.children.length > 0) {
      for (const city of prov.children) {
        areaOptions.push(`${prov.name}-${city.name}`)
      }
    } else if (prov.name) {
      areaOptions.push(prov.name)
    }
  }

  const majorOptions = majors.map(m => m.majorName).filter(Boolean)
  const rankOptions = ranks.map(r => r.rankName).filter(Boolean)
  const eduOptions = eduList.map(e => e.name).filter(Boolean)
  const learnMajorOptions = learnMajorList.filter(m => m.grade === 1 || m.parentId !== '0').map(m => m.name).filter(Boolean)
  const effectiveLearnMajors = learnMajorOptions.length > 0 ? learnMajorOptions : learnMajorList.map(m => m.name).filter(Boolean)
  const sexOptions = ['男', '女']
  const yesNoOptions = ['是', '否']
  const applyWayOptions = ['自主注册', '单位推荐', '同行推荐', '批量导入']

  const workbook = new ExcelJS.Workbook()
  workbook.creator = '内蒙古自治区地质调查研究院专家管理系统'
  workbook.created = new Date()

  const sheet = workbook.addWorksheet('专家批量导入模版')

  // 第 1 行：标题与填写说明
  sheet.mergeCells('A1:N1')
  const titleCell = sheet.getCell('A1')
  titleCell.value = '专家批量导入模版（请勿修改表头；身份证号与手机号请设为文本格式；多专业可用中文或英文逗号分隔）'
  titleCell.font = { name: 'Microsoft YaHei', size: 12, bold: true, color: { argb: 'FF1F4E78' } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } }
  sheet.getRow(1).height = 28

  // 第 2 行：14 列标准表头
  const headerRow = sheet.getRow(2)
  IMPORT_HEADERS.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1)
    cell.value = h
    cell.font = { name: 'Microsoft YaHei', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center' }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5597' } }
  })
  headerRow.height = 24

  // 第 3 行：合法合规示例行（无星号脱敏占位，身份证号通过 GB 11643-1999 校验）
  const sampleMajor = majorOptions.includes('地质矿产（煤炭）') ? '地质矿产（煤炭）' : (majorOptions[0] || '地质矿产（煤炭）')
  const sampleArea = areaOptions.includes('内蒙古自治区-呼和浩特市') ? '内蒙古自治区-呼和浩特市' : (areaOptions[0] || '内蒙古自治区-呼和浩特市')
  const sampleEdu = eduOptions.find(e => e.includes('博士')) || eduOptions[0] || '博士研究生'
  const sampleLearnMajor = effectiveLearnMajors[0] || '矿产普查与勘探'
  const sampleRank = rankOptions.find(r => r.includes('正高')) || rankOptions[0] || '正高'

  const sampleRowValues = [
    '张示例',
    sampleMajor,
    '否',
    '是',
    '男',
    '150102198001012212',
    '13800138000',
    '91150100MA0N5Y0001',
    '内蒙古自治区地质调查研究院',
    sampleArea,
    sampleEdu,
    sampleLearnMajor,
    sampleRank,
    '批量导入'
  ]
  const sampleRow = sheet.getRow(3)
  sampleRowValues.forEach((v, idx) => {
    const cell = sampleRow.getCell(idx + 1)
    cell.value = v
    cell.numFmt = '@'
  })

  // 列宽与文本格式（身份证/手机号强制文本防止科学计数法）
  const colWidths = [14, 26, 10, 10, 10, 22, 15, 24, 30, 24, 14, 22, 12, 12]
  colWidths.forEach((w, idx) => {
    const col = sheet.getColumn(idx + 1)
    col.width = w
    if (idx === 5 || idx === 6 || idx === 7) {
      col.numFmt = '@'
    }
  })

  // 隐藏工作表：_字典基准
  const dictSheet = workbook.addWorksheet('_字典基准', { state: 'hidden' })
  const dictColumns: Array<{ header: string; values: string[] }> = [
    { header: '性别', values: sexOptions },
    { header: '是否', values: yesNoOptions },
    { header: '所属地区', values: areaOptions },
    { header: '学历', values: eduOptions },
    { header: '所学专业', values: effectiveLearnMajors },
    { header: '职称', values: rankOptions },
    { header: '申请方式', values: applyWayOptions },
    { header: '所属专业', values: majorOptions }
  ]

  dictColumns.forEach((colDef, colIdx) => {
    const cNum = colIdx + 1
    dictSheet.getCell(1, cNum).value = colDef.header
    colDef.values.forEach((val, rIdx) => {
      dictSheet.getCell(rIdx + 2, cNum).value = val
    })
  })

  // 配置 DataValidation 下拉列表（行 3 ~ 行 1000）
  const maxValidationRow = 1000
  const applyListValidation = (
    colLetter: string,
    dictColLetter: string,
    count: number,
    opts: { allowMultiHint?: boolean; promptTitle?: string; prompt?: string } = {}
  ) => {
    if (count <= 0) return
    const formula = `'_字典基准'!$${dictColLetter}$2:$${dictColLetter}$${count + 1}`
    for (let r = 3; r <= maxValidationRow; r++) {
      sheet.getCell(`${colLetter}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        showErrorMessage: !opts.allowMultiHint,
        errorStyle: opts.allowMultiHint ? 'information' : 'stop',
        errorTitle: '填写不规范',
        error: '请从下拉列表中选择合法字典项',
        showInputMessage: Boolean(opts.prompt),
        promptTitle: opts.promptTitle,
        prompt: opts.prompt
      }
    }
  }

  applyListValidation('B', 'H', majorOptions.length, {
    allowMultiHint: true,
    promptTitle: '所属专业填写提示',
    prompt: '单专业可直接下拉选择；多专业请用中文或英文逗号分隔，名称须与系统启用专业完全一致'
  })
  applyListValidation('C', 'B', yesNoOptions.length)
  applyListValidation('D', 'B', yesNoOptions.length)
  applyListValidation('E', 'A', sexOptions.length)
  applyListValidation('J', 'C', areaOptions.length)
  applyListValidation('K', 'D', eduOptions.length)
  applyListValidation('L', 'E', effectiveLearnMajors.length)
  applyListValidation('M', 'F', rankOptions.length)
  applyListValidation('N', 'G', applyWayOptions.length)

  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

export interface ImportRowInput {
  rowNum: number
  data: Record<string, string>
}

export interface ExpertImportResult {
  totalCount: number
  validCount: number
  successCount: number
  failCount: number
  dryRun: boolean
  atomic: boolean
  durationMs: number
  failList: Array<{ row: number; rowNum: number; name: string; errors: string[] }>
}

interface PreparedExpertRow {
  rowNum: number
  eiName: string
  sex: number
  phone: string
  idNumber: string
  entName: string
  entCode: string
  ifRetire: number
  leader: number
  applyWay: number
  areaCode: string
  areaText: string
  degreeId: string
  degreeName: string
  studyMajorId: string
  studyMajorName: string
  matchedMajors: Array<{ id: string; majorPath: string; majorName: string }>
  matchedRank: { id: string; rankName: string }
}

/**
 * 700人级专家批量导入引擎（支持 dryRun / atomic / 单事务分批 INSERT / 零静默兜底）
 */
export async function executeExpertBatchImport(
  rowsToProcess: ImportRowInput[],
  options: { dryRun: boolean; atomic: boolean }
): Promise<ExpertImportResult> {
  const startTime = Date.now()

  // 1. 实时查 DB 准备字典基线
  const [enabledMajors, enabledRanks, majorRankBindings, areaLookup, learnMajors] = await Promise.all([
    getEnabledLeafMajors(),
    getRanks({ onlyEnabled: true }),
    getMajorRankBindings(),
    getAreaLookup(),
    getLearnMajorList({ onlyEnabled: true })
  ])

  const majorByName = new Map(enabledMajors.map(m => [m.majorName, m]))
  const rankByName = new Map(enabledRanks.map(r => [r.rankName, r]))
  const learnMajorByName = new Map(learnMajors.map(m => [m.name, m]))

  // 2. 批量查库内已有手机号与身份证号（仅未删除记录）
  const candidatePhones = Array.from(
    new Set(
      rowsToProcess
        .map(item => String(item.data['手机号'] ?? item.data['phone'] ?? '').trim())
        .filter(p => /^1\d{10}$/.test(p))
    )
  )
  const candidateIdNumbers = Array.from(
    new Set(
      rowsToProcess
        .map(item => String(item.data['专家身份证号'] ?? item.data['idNumber'] ?? '').trim().toUpperCase())
        .filter(id => /^\d{17}[\dX]$/.test(id))
    )
  )

  const dbExistingPhones = new Set<string>()
  const dbExistingIdNumbers = new Set<string>()

  const CHUNK_SIZE = 200
  for (let i = 0; i < candidatePhones.length; i += CHUNK_SIZE) {
    const chunk = candidatePhones.slice(i, i + CHUNK_SIZE)
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT phone FROM expert_info_base WHERE (del_flag = 0 OR del_flag IS NULL) AND phone IN (?)`,
      [chunk]
    )
    rows.forEach(r => { if (r.phone) dbExistingPhones.add(String(r.phone).trim()) })
  }
  for (let i = 0; i < candidateIdNumbers.length; i += CHUNK_SIZE) {
    const chunk = candidateIdNumbers.slice(i, i + CHUNK_SIZE)
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id_number FROM expert_info_base WHERE (del_flag = 0 OR del_flag IS NULL) AND UPPER(id_number) IN (?)`,
      [chunk]
    )
    rows.forEach(r => { if (r.id_number) dbExistingIdNumbers.add(String(r.id_number).trim().toUpperCase()) })
  }

  // 3. 逐行严格校验（零静默兜底；批内手机号/身份证查重仅在合法行集合中进行，避免失败行误伤合法行）
  const validSeenPhones = new Set<string>()
  const validSeenIdNumbers = new Set<string>()
  const failList: Array<{ row: number; rowNum: number; name: string; errors: string[] }> = []
  const validRows: PreparedExpertRow[] = []

  for (const rowItem of rowsToProcess) {
    const { rowNum, data: row } = rowItem
    const rowErrors: string[] = []

    // 3.1 专家姓名
    const eiName = String(row['专家姓名'] ?? row['eiName'] ?? '').trim()
    if (!eiName) rowErrors.push('专家姓名不能为空')

    // 3.2 专家性别（严格仅接受 男 / 女）
    const sexStr = String(row['专家性别'] ?? row['sex'] ?? '').trim()
    let sex: number = SEX.MALE
    if (sexStr === '男') sex = SEX.MALE
    else if (sexStr === '女') sex = SEX.FEMALE
    else rowErrors.push(`专家性别【${sexStr || '空'}】不合法，仅接受“男”或“女”`)

    // 3.3 是否退休（严格仅接受 是 / 否）
    const ifRetireStr = String(row['是否退休'] ?? row['ifRetire'] ?? '').trim()
    let ifRetire: number = YES_NO.NO
    if (ifRetireStr === '是') ifRetire = YES_NO.YES
    else if (ifRetireStr === '否') ifRetire = YES_NO.NO
    else rowErrors.push(`是否退休【${ifRetireStr || '空'}】不合法，仅接受“是”或“否”`)

    // 3.4 是否组长（严格仅接受 是 / 否）
    const leaderStr = String(row['是否组长'] ?? row['leader'] ?? '').trim()
    let leader: number = LEADER.NO
    if (leaderStr === '是') leader = LEADER.YES
    else if (leaderStr === '否') leader = LEADER.NO
    else rowErrors.push(`是否组长【${leaderStr || '空'}】不合法，仅接受“是”或“否”`)

    // 3.5 申请方式（可空默认批量导入，非空严格限定4种枚举）
    const applyWayStr = String(row['申请方式'] ?? row['applyWay'] ?? '').trim()
    let applyWay: number = APPLY_WAY.BATCH_IMPORT
    if (applyWayStr !== '') {
      if (applyWayStr in APPLY_WAY_TEXT_TO_CODE) {
        applyWay = APPLY_WAY_TEXT_TO_CODE[applyWayStr]
      } else {
        rowErrors.push(`申请方式【${applyWayStr}】不合法，仅接受：自主注册、单位推荐、同行推荐、批量导入`)
      }
    }

    // 3.6 单位信息（未退休必填）
    const entName = String(row['所属单位'] ?? row['entName'] ?? '').trim()
    const entCode = String(row['单位统一社会信用代码'] ?? row['entCode'] ?? '').trim()
    if (ifRetireStr === '否') {
      if (!entName) rowErrors.push('所属单位不能为空（若已退休请将“是否退休”填为“是”）')
      if (!entCode) rowErrors.push('统一社会信用代码不能为空（若已退休请将“是否退休”填为“是”）')
    }

    // 3.7 手机号格式 + 库内查重
    const phone = String(row['手机号'] ?? row['phone'] ?? '').trim()
    if (!phone) {
      rowErrors.push('手机号不能为空')
    } else if (!/^1\d{10}$/.test(phone)) {
      rowErrors.push(`手机号【${phone}】格式不正确，须为11位有效手机号`)
    } else if (dbExistingPhones.has(phone)) {
      rowErrors.push(`手机号【${phone}】在专家库中已存在`)
    }

    // 3.8 身份证号 GB 11643-1999 严格校验 + 库内查重
    const idCheck = validateChineseIdNumber(String(row['专家身份证号'] ?? row['idNumber'] ?? ''))
    if (!idCheck.valid) {
      rowErrors.push(idCheck.reason || '身份证号不合法')
    } else if (dbExistingIdNumbers.has(idCheck.normalized)) {
      rowErrors.push(`身份证号【${idCheck.normalized}】在专家库中已存在`)
    }

    // 3.9 所属地区（实时查 DB brace_dict(type='area')）
    const areaRaw = String(row['所属地区'] ?? row['areaText'] ?? '').trim()
    const areaHit = areaRaw
      ? (areaLookup.get(areaRaw) || (areaRaw.includes('-') ? areaLookup.get(areaRaw.split('-').pop()!.trim()) : undefined))
      : undefined
    if (!areaHit) {
      rowErrors.push(`所属地区【${areaRaw || '空'}】未匹配系统启用区划字典（如：内蒙古自治区-呼和浩特市）`)
    }

    // 3.10 所属专业（严格限定 grade=1 AND major_status=0 AND del_flag=0）
    const majorText = String(row['所属专业'] ?? row['major'] ?? '').trim()
    const majorNames = Array.from(new Set(majorText.split(/[,，]/).map(s => s.trim()).filter(Boolean)))
    const matchedMajors: Array<{ id: string; majorPath: string; majorName: string }> = []
    if (majorNames.length === 0) {
      rowErrors.push('所属专业不能为空')
    } else {
      for (const mName of majorNames) {
        const found = majorByName.get(mName)
        if (found) {
          matchedMajors.push({ id: found.id, majorPath: found.majorPath, majorName: found.majorName })
        } else {
          rowErrors.push(`所属专业【${mName}】未匹配系统启用专业字典`)
        }
      }
    }

    // 3.11 职称（严格限定启用态 brace_rank，并校验 brace_major_rank 绑定）
    const rankText = String(row['职称'] ?? row['rank'] ?? '').trim()
    let matchedRank: { id: string; rankName: string } | null = null
    if (!rankText) {
      rowErrors.push('职称不能为空')
    } else {
      const foundRank = rankByName.get(rankText)
      if (!foundRank) {
        rowErrors.push(`职称【${rankText}】未匹配系统启用职称字典（可选：${enabledRanks.map(r => r.rankName).join('、')}）`)
      } else {
        matchedRank = { id: foundRank.id, rankName: foundRank.rankName }
        // 校验每个专业与职称的 brace_major_rank 绑定关系
        for (const m of matchedMajors) {
          const allowedRanks = majorRankBindings.get(m.id)
          if (allowedRanks && allowedRanks.size > 0 && !allowedRanks.has(foundRank.id)) {
            rowErrors.push(`专业【${m.majorName}】未绑定职称【${foundRank.rankName}】`)
          }
        }
      }
    }

    // 3.12 学历（实时查 DB brace_dict(type='edu')）
    const degreeText = String(row['学历'] ?? row['degree'] ?? '').trim()
    const eduHit = degreeText ? await resolveEduFromDb(degreeText, { onlyEnabled: true }) : null
    if (!eduHit) {
      rowErrors.push(`学历【${degreeText || '空'}】未匹配系统启用学历字典`)
    }

    // 3.13 所学专业（严格保持现行 9 项字典基线精确匹配）
    const studyMajorText = String(row['所学专业'] ?? row['studyMajor'] ?? '').trim()
    const studyHit = studyMajorText ? learnMajorByName.get(studyMajorText) : undefined
    if (!studyHit) {
      rowErrors.push(`所学专业【${studyMajorText || '空'}】未匹配系统所学专业字典`)
    }

    // 若单行或库内校验已失败，直接计入 failList，不污染批内查重集合
    if (rowErrors.length > 0) {
      failList.push({ row: rowNum, rowNum, name: eiName, errors: rowErrors })
      continue
    }

    // 3.14 批内查重（仅在合法行集合校验，避免前面失败行误伤后面合法行）
    const dupErrors: string[] = []
    if (validSeenPhones.has(phone)) {
      dupErrors.push(`手机号【${phone}】在本次导入批次内重复`)
    }
    if (validSeenIdNumbers.has(idCheck.normalized)) {
      dupErrors.push(`身份证号【${idCheck.normalized}】在本次导入批次内重复`)
    }
    if (dupErrors.length > 0) {
      failList.push({ row: rowNum, rowNum, name: eiName, errors: dupErrors })
      continue
    }

    validSeenPhones.add(phone)
    validSeenIdNumbers.add(idCheck.normalized)
    validRows.push({
      rowNum,
      eiName,
      sex,
      phone,
      idNumber: idCheck.normalized,
      entName,
      entCode,
      ifRetire,
      leader,
      applyWay,
      areaCode: areaHit!.fullCode,
      areaText: areaHit!.fullName || areaHit!.name,
      degreeId: eduHit!.id,
      degreeName: eduHit!.name,
      studyMajorId: studyHit!.id,
      studyMajorName: studyHit!.name,
      matchedMajors,
      matchedRank: matchedRank!
    })
  }

  const totalCount = rowsToProcess.length
  const failCount = failList.length
  const validCount = validRows.length

  // dryRun 或 atomic=true 且存在错误时，不落库（dryRun 时 successCount 返回预检通过数供前端展示）
  if (options.dryRun || (options.atomic && failCount > 0) || validCount === 0) {
    return {
      totalCount,
      validCount,
      successCount: options.dryRun ? validCount : 0,
      failCount,
      dryRun: options.dryRun,
      atomic: options.atomic,
      durationMs: Date.now() - startTime,
      failList
    }
  }

  // 4. 单数据库事务 + 分批批量 INSERT（每批 200 行）
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const baseRows: any[][] = []
    const majorRows: any[][] = []
    const now = new Date()

    for (const valid of validRows) {
      const expertId = nextExtractId()
      baseRows.push([
        expertId,
        valid.eiName,
        valid.sex,
        valid.phone,
        valid.phone,
        'z123456',
        valid.idNumber,
        valid.entName,
        valid.entCode,
        valid.areaCode,
        valid.areaText,
        valid.degreeId,
        valid.degreeName,
        valid.studyMajorId,
        valid.studyMajorName,
        valid.leader,
        valid.ifRetire,
        valid.applyWay,
        100,
        '甲',
        0,
        0,
        0,
        0,
        0,
        1,
        SOURCE_TYPE.IMPORT,
        1,
        0,
        now,
        now
      ])

      for (const m of valid.matchedMajors) {
        majorRows.push([
          nextExtractId(),
          expertId,
          m.majorPath,
          valid.matchedRank.id,
          m.majorName,
          valid.matchedRank.rankName,
          now
        ])
      }
    }

    for (let i = 0; i < baseRows.length; i += CHUNK_SIZE) {
      const chunk = baseRows.slice(i, i + CHUNK_SIZE)
      await conn.query(
        `INSERT INTO expert_info_base (
          id, ei_name, sex, phone, account, password, id_number, ent_name, ent_code,
          area_code, area_text, degree, degree_name, study_major, study_major_name, leader, if_retire, apply_way,
          assess_score, assess_level, if_stop, if_leave, if_black, if_lock, if_perfect_info,
          audit_state, source_type, if_latest, del_flag, insert_time, last_update_time
        ) VALUES ?`,
        [chunk]
      )
    }

    for (let i = 0; i < majorRows.length; i += CHUNK_SIZE) {
      const chunk = majorRows.slice(i, i + CHUNK_SIZE)
      await conn.query(
        `INSERT INTO expert_info_major (
          id, ei_id, major_code, rank_code, major_name, rank_name, insert_time
        ) VALUES ?`,
        [chunk]
      )
    }

    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }

  return {
    totalCount,
    validCount,
    successCount: validCount,
    failCount,
    dryRun: false,
    atomic: options.atomic,
    durationMs: Date.now() - startTime,
    failList
  }
}

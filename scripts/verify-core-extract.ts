import assert from 'node:assert/strict'
import {
  buildFrequencyFilterSql,
  computeLeaveState,
  computePreferredScore,
  fisherYatesShuffle,
  inferRankWeight,
  isLeaveOverlapping,
  isUnitAvoided,
  nextExtractId,
  parseRuleSnapshot,
  sortPreferredCandidates
} from '../src/services/extractService'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`✅ [PASS] ${name}`)
}

console.log('=== 开始执行核心抽取与回避算法单元测试 ===\n')

// 1. 优选打分公式与排序
test('优选打分公式: rankWeight * 1000 - assessScore * 100 - historyCount', () => {
  assert.equal(computePreferredScore(4, 0, 0), 4000)
  assert.equal(computePreferredScore(4, 2, 5), 3795)
  assert.equal(computePreferredScore(3, 0, 1), 2999)
  assert.equal(computePreferredScore(2, 5, 10), 1490)
})

test('职称权重推导: 正高级/教授级=4, 副高级/高级=3, 中级/工程师=2, 其余=1', () => {
  assert.equal(inferRankWeight('正高级工程师', 0), 4)
  assert.equal(inferRankWeight('教授级高级工程师', null), 4)
  assert.equal(inferRankWeight('副高级工程师', null), 3)
  assert.equal(inferRankWeight('高级工程师', 0), 3)
  assert.equal(inferRankWeight('中级工程师', null), 2)
  assert.equal(inferRankWeight('助理技术员', null), 1)
  assert.equal(inferRankWeight('助理技术员', 4), 4) // 显式权重优先
})

test('优选候选排序: 高分优先，同分按 rng 打破平局', () => {
  const candidates = [
    { id: 'A', rankWeight: 3, assessScore: 0, historyCount: 2 }, // 2998
    { id: 'B', rankWeight: 4, assessScore: 1, historyCount: 5 }, // 3895
    { id: 'C', rankWeight: 4, assessScore: 0, historyCount: 1 }, // 3999
    { id: 'D', rankWeight: 3, assessScore: 0, historyCount: 2 }  // 2998 (与 A 同分)
  ]
  const seq = [0.8, 0.2, 0.5, 0.1]
  let idx = 0
  const sorted = sortPreferredCandidates(candidates, () => seq[idx++])
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['C', 'B', 'D', 'A']
  )
  assert.equal(sorted[0].preferredScore, 3999)
  assert.equal(sorted[1].preferredScore, 3895)
  assert.equal(sorted[2].preferredScore, 2998)
  assert.equal(sorted[3].preferredScore, 2998)
})

// 2. 双维度单位回避 + 退休豁免
test('现任职单位回避: 在职命中回避，退休(ifRetire=1)豁免放行', () => {
  const avoidCodes = ['91150000000000001X']
  const avoidNames = ['内蒙古自治区地质调查研究院']

  // 在职命中单位名称 -> 回避
  assert.equal(
    isUnitAvoided({ entName: '内蒙古自治区地质调查研究院', ifRetire: 0 }, avoidCodes, avoidNames),
    true
  )
  // 在职命中信用代码 -> 回避
  assert.equal(
    isUnitAvoided({ entCode: '91150000000000001X', entName: '其他简称', ifRetire: 0 }, avoidCodes, avoidNames),
    true
  )
  // 退休专家现任职单位命中 -> 豁免放行
  assert.equal(
    isUnitAvoided(
      { entCode: '91150000000000001X', entName: '内蒙古自治区地质调查研究院', ifRetire: 1 },
      avoidCodes,
      avoidNames
    ),
    false
  )
})

test('自主申报回避单位(expert_info_avoid_unit): 退休专家仍必须回避(不豁免)', () => {
  const avoidCodes = ['91150000000000002Y']
  const avoidNames = ['包钢矿业设计研究院']

  // 退休专家自主申报了该回避单位(按代码) -> 必须回避
  assert.equal(
    isUnitAvoided(
      {
        entName: '独立顾问',
        ifRetire: 1,
        declaredAvoidUnitCodes: ['91150000000000002Y']
      },
      avoidCodes,
      avoidNames
    ),
    true
  )
  // 退休专家自主申报了该回避单位(按名称) -> 必须回避
  assert.equal(
    isUnitAvoided(
      {
        entName: '独立顾问',
        ifRetire: 1,
        declaredAvoidUnitNames: ['包钢矿业设计研究院']
      },
      avoidCodes,
      avoidNames
    ),
    true
  )
  // 未命中任何回避单位 -> 放行
  assert.equal(
    isUnitAvoided(
      {
        entName: '内蒙古大学地质工程系',
        ifRetire: 0,
        declaredAvoidUnitNames: ['无关单位']
      },
      avoidCodes,
      avoidNames
    ),
    false
  )
})

// 3. 频次与冷却期过滤 SQL 构建 + 快照双轨兼容解析
test('频次与冷却期 SQL 构建: avoidDays 与 maxExtractCount 精准生成条件与参数', () => {
  const both = buildFrequencyFilterSql(3, 2)
  assert.equal(both.clauses.length, 2)
  assert.deepEqual(both.params, [3, 2])
  assert.match(both.clauses[0], /INTERVAL \? DAY/)
  assert.match(both.clauses[1], /INTERVAL 1 MONTH/)

  const onlyDays = buildFrequencyFilterSql(5, 0)
  assert.equal(onlyDays.clauses.length, 1)
  assert.deepEqual(onlyDays.params, [5])

  const disabled = buildFrequencyFilterSql(0, 0)
  assert.equal(disabled.clauses.length, 0)
  assert.deepEqual(disabled.params, [])
})

test('规则快照解析: 现行 Node 扁平 JSON 完整解析', () => {
  const nodeSnap = parseRuleSnapshot({
    totalExpertNum: 5,
    extractMethod: 'preferred',
    leaderNum: 1,
    leaderMajor: 'A-A01',
    leaderArea: ['A-A01'],
    memberMajors: [
      { major: 'A-A03', areas: ['A-A01', 'A-A02'], num: 2 },
      { major: 'A-A04', areas: ['不限地区'], num: 2 }
    ],
    avoidDays: 3,
    maxExtractCount: 2,
    avoidUnits: ['内蒙古自治区地质调查研究院', { entName: '地矿集团', entCode: '911500001234567890' }],
    avoidExpertIds: ['101', 102],
    manualLeader: '201',
    manualExperts: ['202', '203']
  })

  assert.equal(nodeSnap.extractMethod, 'preferred')
  assert.equal(nodeSnap.avoidDays, 3)
  assert.equal(nodeSnap.maxExtractCount, 2)
  assert.deepEqual(nodeSnap.avoidUnitNames, ['内蒙古自治区地质调查研究院', '地矿集团'])
  assert.deepEqual(nodeSnap.avoidUnitCodes, ['911500001234567890'])
  assert.deepEqual(nodeSnap.avoidExpertIds, ['101', '102'])
  assert.deepEqual(nodeSnap.manualLeader, ['201'])
  assert.deepEqual(nodeSnap.manualExperts, ['202', '203'])
  assert.equal(nodeSnap.leaderNum, 1)
  assert.equal(nodeSnap.leaderMajor, 'A-A01')
  assert.deepEqual(nodeSnap.leaderArea, ['A-A01'])
  assert.equal(nodeSnap.memberMajors.length, 2)
  assert.deepEqual(nodeSnap.memberMajors[1].areas, []) // '不限地区' 已过滤
})

test('规则快照解析: 历史 Java 嵌套 JSON (commonCondition + ruleGroups) 完整兼容', () => {
  const javaSnap = parseRuleSnapshot(
    JSON.stringify({
      ruleId: 2113538465390923778,
      projectId: 2113538464690475009,
      extractPersonTotalNum: 5,
      commonCondition: {
        conditionDay: 7,
        conditionNum: 3,
        avoidanceEiIds: [1001, 1002],
        avoidanceEiCompany: [
          { companyName: '内蒙古自治区地质调查研究院', entCode: '91150000999999999A' },
          { companyName: '内蒙古科学技术研究院' }
        ]
      },
      ruleGroups: [
        {
          leader: 1,
          conditionInfos: [
            {
              extractMethod: 12, // EXCELLENT_EXPERT -> preferred
              extractMajorNames: ['专家专业', '采矿（金属）'],
              extractNum: 1
            }
          ]
        },
        {
          leader: 2,
          conditionInfos: [
            {
              extractMethod: 12,
              extractMajorNames: ['专家专业', '地质矿产（金属）'],
              extractNum: 2
            },
            {
              extractMethod: 12,
              extractMajorNames: ['专家专业', '水工环'],
              extractNum: 2
            }
          ]
        }
      ]
    })
  )

  assert.equal(javaSnap.extractMethod, 'preferred')
  assert.equal(javaSnap.avoidDays, 7)
  assert.equal(javaSnap.maxExtractCount, 3)
  assert.deepEqual(javaSnap.avoidExpertIds, ['1001', '1002'])
  assert.deepEqual(javaSnap.avoidUnitNames, ['内蒙古自治区地质调查研究院', '内蒙古科学技术研究院'])
  assert.deepEqual(javaSnap.avoidUnitCodes, ['91150000999999999A'])
  assert.equal(javaSnap.leaderNum, 1)
  assert.equal(javaSnap.leaderMajor, '采矿（金属）')
  assert.equal(javaSnap.memberMajors.length, 2)
  assert.equal(javaSnap.memberMajors[0].major, '地质矿产（金属）')
  assert.equal(javaSnap.memberMajors[0].num, 2)
  assert.equal(javaSnap.memberMajors[1].major, '水工环')
})

// 4. 请假时段重叠与状态流转判定
test('请假时段重叠判定: 半开区间 [start_time, end_time) 同时校验抽取时间与评标时间', () => {
  const leave = {
    startTime: '2026-12-28 09:00:00',
    endTime: '2026-12-30 18:00:00',
    auditState: 1,
    leaveState: 0, // 待生效请假，若覆盖未来评标日仍应拦截
    delFlag: 0
  }

  // 当前抽取时间(12-27)不重叠，但评标时间(12-29)重叠 -> 拦截
  assert.equal(isLeaveOverlapping(leave, ['2026-12-27 10:00:00', '2026-12-29 14:00:00']), true)
  // 恰好等于 start_time -> 重叠
  assert.equal(isLeaveOverlapping(leave, ['2026-12-28 09:00:00']), true)
  // 恰好等于 end_time -> 不重叠（半开区间）
  assert.equal(isLeaveOverlapping(leave, ['2026-12-30 18:00:00']), false)
  // 均不在请假区间内 -> 不重叠
  assert.equal(isLeaveOverlapping(leave, ['2026-12-27 10:00:00', '2026-12-31 09:00:00']), false)
  // 已失效请假 (leaveState = 2) -> 不重叠
  assert.equal(isLeaveOverlapping({ ...leave, leaveState: 2 }, ['2026-12-29 14:00:00']), false)
  // 未审核通过 (auditState = 0) -> 不重叠
  assert.equal(isLeaveOverlapping({ ...leave, auditState: 0 }, ['2026-12-29 14:00:00']), false)
})

test('请假状态流转判定: now < start => 0(待生效), start <= now < end => 1(生效中), now >= end => 2(已失效)', () => {
  const start = '2026-12-28 09:00:00'
  const end = '2026-12-30 18:00:00'

  assert.equal(computeLeaveState(start, end, new Date('2026-12-27 23:00:00')), 0)
  assert.equal(computeLeaveState(start, end, new Date('2026-12-28 09:00:00')), 1)
  assert.equal(computeLeaveState(start, end, new Date('2026-12-29 12:00:00')), 1)
  assert.equal(computeLeaveState(start, end, new Date('2026-12-30 18:00:00')), 2)
  assert.equal(computeLeaveState(start, end, new Date('2026-12-31 08:00:00')), 2)
})

// 5. Fisher-Yates 洗牌与单调递增防碰撞 ID 生成器
test('Fisher-Yates 洗牌与防碰撞单调递增 ID 生成器', () => {
  const src = [1, 2, 3, 4, 5, 6, 7, 8]
  const shuffled = fisherYatesShuffle(src)
  assert.equal(shuffled.length, src.length)
  assert.deepEqual([...shuffled].sort((a, b) => a - b), src)
  assert.deepEqual(src, [1, 2, 3, 4, 5, 6, 7, 8]) // 原数组未被修改

  const ids = new Set<string>()
  let prev = 0n
  for (let i = 0; i < 2000; i++) {
    const id = nextExtractId()
    const big = BigInt(id)
    assert.ok(big > prev, `ID 必须严格单调递增: ${big} > ${prev}`)
    prev = big
    ids.add(id)
  }
  assert.equal(ids.size, 2000)
})

console.log(`\n🎉 全部 ${passed} 项核心抽取与回避算法单元测试全部通过！`)

/**
 * 集中式不可变业务状态机与字典枚举常量（单一真源）
 */

export const SEX = {
  MALE: 1,
  FEMALE: 2
} as const

export const SEX_LABEL: Record<number, string> = {
  [SEX.MALE]: '男',
  [SEX.FEMALE]: '女'
}

export const LEADER = {
  YES: 1,
  NO: 2
} as const

export const LEADER_LABEL: Record<number, string> = {
  [LEADER.YES]: '是',
  [LEADER.NO]: '否'
}

export const YES_NO = {
  NO: 0,
  YES: 1
} as const

export const YES_NO_LABEL: Record<number, string> = {
  [YES_NO.NO]: '否',
  [YES_NO.YES]: '是'
}

export const APPLY_WAY = {
  SELF_REGISTER: 0,
  UNIT_RECOMMEND: 1,
  PEER_RECOMMEND: 2,
  BATCH_IMPORT: 3
} as const

export const APPLY_WAY_LABEL: Record<number, string> = {
  [APPLY_WAY.SELF_REGISTER]: '自主注册',
  [APPLY_WAY.UNIT_RECOMMEND]: '单位推荐',
  [APPLY_WAY.PEER_RECOMMEND]: '同行推荐',
  [APPLY_WAY.BATCH_IMPORT]: '批量导入'
}

export const APPLY_WAY_TEXT_TO_CODE: Record<string, number> = {
  '自主注册': APPLY_WAY.SELF_REGISTER,
  '单位推荐': APPLY_WAY.UNIT_RECOMMEND,
  '同行推荐': APPLY_WAY.PEER_RECOMMEND,
  '批量导入': APPLY_WAY.BATCH_IMPORT
}

export const SOURCE_TYPE = {
  REGISTER: 0,
  IMPORT: 1
} as const

export const SOURCE_TYPE_LABEL: Record<number, string> = {
  [SOURCE_TYPE.REGISTER]: '注册',
  [SOURCE_TYPE.IMPORT]: '导入'
}

export const EVENT_TYPE = {
  PRE_EXTRACT: 0,
  FORMAL_EXTRACT: 1,
  SUPPLEMENT_EXTRACT: 2
} as const

export const EVENT_TYPE_LABEL: Record<number, string> = {
  [EVENT_TYPE.PRE_EXTRACT]: '预抽取',
  [EVENT_TYPE.FORMAL_EXTRACT]: '正式抽取',
  [EVENT_TYPE.SUPPLEMENT_EXTRACT]: '补抽'
}

export const AUDIT_STATE = {
  UNSUBMITTED: -1,
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
  EXPIRED: 3
} as const

export const AUDIT_STATE_LABEL: Record<number, string> = {
  [AUDIT_STATE.UNSUBMITTED]: '未提交',
  [AUDIT_STATE.PENDING]: '待审核',
  [AUDIT_STATE.APPROVED]: '审核通过',
  [AUDIT_STATE.REJECTED]: '审核驳回',
  [AUDIT_STATE.EXPIRED]: '已失效'
}

export const EXTRACT_STATE = {
  PENDING: 0,
  EXTRACTING: 1,
  COMPLETED: 2
} as const

export const EXTRACT_STATE_LABEL: Record<number, string> = {
  [EXTRACT_STATE.PENDING]: '待抽取',
  [EXTRACT_STATE.EXTRACTING]: '抽取中',
  [EXTRACT_STATE.COMPLETED]: '抽取完成'
}

export const NOTICE_STATE = {
  PENDING: 0,
  NOTIFYING: 1,
  NOTIFIED: 2,
  FAILED: 3
} as const

export const NOTICE_STATE_LABEL: Record<number, string> = {
  [NOTICE_STATE.PENDING]: '待通知',
  [NOTICE_STATE.NOTIFYING]: '通知中',
  [NOTICE_STATE.NOTIFIED]: '已通知',
  [NOTICE_STATE.FAILED]: '通知失败'
}

export const PARTICIPATE_STATE = {
  PENDING: null,
  REFUSED: 0,
  CONFIRMED: 1,
  AVOIDED: 2
} as const

export const PARTICIPATE_STATE_LABEL: Record<string, string> = {
  null: '待确认',
  '0': '拒绝参加',
  '1': '确认参加',
  '2': '已回避'
}

export const LEAVE_AUDIT_STATE = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
  WITHDRAWN: 3
} as const

export const LEAVE_AUDIT_STATE_LABEL: Record<number, string> = {
  [LEAVE_AUDIT_STATE.PENDING]: '待审核',
  [LEAVE_AUDIT_STATE.APPROVED]: '审批通过',
  [LEAVE_AUDIT_STATE.REJECTED]: '已驳回',
  [LEAVE_AUDIT_STATE.WITHDRAWN]: '已撤回'
}

export const LEAVE_STATE = {
  PENDING_EFFECTIVE: 0,
  EFFECTIVE: 1,
  EXPIRED: 2
} as const

export const LEAVE_STATE_LABEL: Record<number, string> = {
  [LEAVE_STATE.PENDING_EFFECTIVE]: '待生效',
  [LEAVE_STATE.EFFECTIVE]: '生效中',
  [LEAVE_STATE.EXPIRED]: '已失效'
}

export const COMMON_DICT_PARENT_CODES = {
  CENSOR_TYPE: 'CENSOR_TYPE',
  MINE_SCALE: 'MINE_SCALE',
  MASTER_MINERALS: 'MASTER_MINERALS',
  REVIEW_CATEGORY: 'REVIEW_CATEGORY',
  APPLY_REASON: 'APPLY_REASON'
} as const

export function getAuditStateName(state: unknown): string {
  const n = Number(state)
  if (!Number.isNaN(n) && n in AUDIT_STATE_LABEL) {
    return AUDIT_STATE_LABEL[n]
  }
  return AUDIT_STATE_LABEL[AUDIT_STATE.UNSUBMITTED]
}

export function getExtractStateName(state: unknown): string {
  const n = Number(state)
  if (!Number.isNaN(n) && n in EXTRACT_STATE_LABEL) {
    return EXTRACT_STATE_LABEL[n]
  }
  return EXTRACT_STATE_LABEL[EXTRACT_STATE.PENDING]
}

export function getLeaveAuditStateName(state: unknown): string {
  const n = Number(state)
  if (!Number.isNaN(n) && n in LEAVE_AUDIT_STATE_LABEL) {
    return LEAVE_AUDIT_STATE_LABEL[n]
  }
  return LEAVE_AUDIT_STATE_LABEL[LEAVE_AUDIT_STATE.PENDING]
}

export function getLeaveStateName(state: unknown): string {
  const n = Number(state)
  if (!Number.isNaN(n) && n in LEAVE_STATE_LABEL) {
    return LEAVE_STATE_LABEL[n]
  }
  return LEAVE_STATE_LABEL[LEAVE_STATE.EXPIRED]
}

export function getSexLabel(sex: unknown): string {
  return Number(sex) === SEX.FEMALE ? SEX_LABEL[SEX.FEMALE] : SEX_LABEL[SEX.MALE]
}

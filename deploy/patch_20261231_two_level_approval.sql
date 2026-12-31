-- =========================================================================
-- 抽取申请「审查科一级 -> 评审中心二级」串行两级审批增量 Schema 补丁 (幂等可执行)
-- 日期: 2026-12-31
-- 说明:
--   1. 幂等补列 extract_rule.audit_step (0-无/已完结, 1-待审查科一级, 2-待评审中心二级)
--   2. 幂等补列 audit_record.audit_step (0-发起, 1-审查科一级, 2-评审中心二级) 及联合索引
--   3. 回填存量在途审批单: extract_rule (audit_state = 0 AND audit_step = 0 -> audit_step = 1)
--   4. 幂等回填历史一级审批流水 audit_step = 1 并统一 audit_result 口径 (0=通过, 1=不通过)
-- =========================================================================

DROP PROCEDURE IF EXISTS `sp_patch_two_level_approval_20261231`;
DELIMITER $$
CREATE PROCEDURE `sp_patch_two_level_approval_20261231`()
BEGIN
  -- 1. extract_rule.audit_step
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule' AND COLUMN_NAME = 'audit_step'
  ) THEN
    ALTER TABLE `extract_rule`
      ADD COLUMN `audit_step` TINYINT NOT NULL DEFAULT 0
      COMMENT '当前审批节点：0-无/已完结，1-待审查科一级审批，2-待评审中心二级审批'
      AFTER `audit_state`;
  END IF;

  -- 2. audit_record.audit_step
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_record' AND COLUMN_NAME = 'audit_step'
  ) THEN
    ALTER TABLE `audit_record`
      ADD COLUMN `audit_step` TINYINT NOT NULL DEFAULT 0
      COMMENT '审批节点：0-发起申请，1-审查科一级审批，2-评审中心二级审批'
      AFTER `audit_result`;
  END IF;

  -- 3. audit_record(business_id, audit_step) 索引，加速按角色过滤已审核列表
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_record' AND INDEX_NAME = 'idx_audit_record_biz_step'
  ) THEN
    ALTER TABLE `audit_record`
      ADD INDEX `idx_audit_record_biz_step` (`business_id`, `audit_step`);
  END IF;
END $$
DELIMITER ;

CALL `sp_patch_two_level_approval_20261231`();
DROP PROCEDURE IF EXISTS `sp_patch_two_level_approval_20261231`;

-- 4. 存量在途审批单回填：既有 audit_state = 0 且 audit_step = 0 的规则统一回填为待审查科一级审批
UPDATE `extract_rule`
SET `audit_step` = 1
WHERE `audit_state` = 0 AND `audit_step` = 0;

-- 5. 历史一级审批流水幂等回填：
--    旧版单级审批写入 task_name IN ('审查科科长审批', '审查科抽取规则审批') 且 audit_result 使用反码 (1=通过, 0=不通过)。
--    以 audit_step = 0 为幂等守卫，仅首次迁移时置为 audit_step = 1 并翻转 audit_result 对齐 AuditResultEnum (0=通过, 1=不通过)。
UPDATE `audit_record`
SET `audit_step` = 1,
    `audit_result` = CASE
      WHEN `audit_result` = 1 THEN 0
      WHEN `audit_result` = 0 THEN 1
      ELSE `audit_result`
    END
WHERE `audit_step` = 0
  AND `task_name` IN ('审查科科长审批', '审查科抽取规则审批')
  AND `audit_result` IS NOT NULL;

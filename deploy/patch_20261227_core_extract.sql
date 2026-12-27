-- =========================================================================
-- 核心抽取与回避算法 7 大 P0 缺陷修复增量 Schema 补丁 (幂等可执行)
-- 日期: 2026-12-27
-- 说明:
--   1. 幂等建表 expert_info_avoid_unit (专家自主申报回避单位)
--   2. 幂等建表 extract_candidate_pool (全量备选候选池，支撑拒接/超时自动顺呼递补)
--   3. 幂等补列 expert_info_base.if_latest / leader / if_retire 并回填存量 if_latest
--   4. 幂等补列 extract_rule_result.group_id / leader / condition_key
--   5. 幂等补列 brace_rank.rank_weight 并按职称名回填权重
-- =========================================================================

-- 1. 专家自主申报回避单位表
CREATE TABLE IF NOT EXISTS `expert_info_avoid_unit` (
  `id` BIGINT NOT NULL COMMENT '主键ID',
  `ei_id` BIGINT NOT NULL COMMENT '专家ID',
  `ent_name` VARCHAR(255) DEFAULT NULL COMMENT '自主申报回避单位名称',
  `ent_code` VARCHAR(100) DEFAULT NULL COMMENT '自主申报回避单位统一社会信用代码',
  `remark` VARCHAR(500) DEFAULT NULL COMMENT '备注',
  `del_flag` TINYINT DEFAULT 0 COMMENT '逻辑删除: 0未删除 1已删除',
  `insert_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  `last_update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_ei_id` (`ei_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='专家自主申报回避单位';

-- 2. 抽取全量备选候选池表
CREATE TABLE IF NOT EXISTS `extract_candidate_pool` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '主键ID',
  `project_id` BIGINT NOT NULL COMMENT '项目ID',
  `rule_id` BIGINT NOT NULL COMMENT '规则ID',
  `group_id` VARCHAR(64) NOT NULL COMMENT '分组ID(1=组长,2=组员)',
  `condition_key` VARCHAR(128) NOT NULL COMMENT '条件槽位Key',
  `major_code` VARCHAR(64) DEFAULT '' COMMENT '专业代码',
  `is_leader` TINYINT DEFAULT 0 COMMENT '是否组长槽位: 1是 0否',
  `seq_no` INT NOT NULL COMMENT '候选顺位(从1开始)',
  `ei_id` BIGINT NOT NULL COMMENT '专家ID',
  `status` TINYINT DEFAULT 0 COMMENT '0=待用,1=已弹出,2=失效跳过',
  `insert_time` DATETIME DEFAULT CURRENT_TIMESTAMP,
  `last_update_time` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_pool_lookup` (`project_id`, `rule_id`, `group_id`, `condition_key`, `status`, `seq_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='抽取全量备选候选池';

-- 3. 幂等补列辅助存储过程
DROP PROCEDURE IF EXISTS `sp_patch_core_extract_20261227`;
DELIMITER $$
CREATE PROCEDURE `sp_patch_core_extract_20261227`()
BEGIN
  -- expert_info_base.if_latest
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'if_latest'
  ) THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `if_latest` TINYINT(1) DEFAULT 1 COMMENT '是否最新版本: 1是 0否';
  END IF;

  -- expert_info_base.leader
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'leader'
  ) THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `leader` TINYINT(4) DEFAULT 2 COMMENT '是否组长资格: 1是 2否';
  END IF;

  -- expert_info_base.if_retire
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'if_retire'
  ) THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `if_retire` TINYINT(4) DEFAULT 0 COMMENT '是否退休: 1是 0否';
  END IF;

  -- extract_rule_result.group_id
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'group_id'
  ) THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `group_id` VARCHAR(128) DEFAULT NULL COMMENT '抽取分组ID';
  END IF;

  -- extract_rule_result.leader
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'leader'
  ) THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `leader` TINYINT(1) DEFAULT 0 COMMENT '是否组长: 1是 0否';
  END IF;

  -- extract_rule_result.condition_key
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'condition_key'
  ) THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `condition_key` VARCHAR(128) DEFAULT NULL COMMENT '抽取条件槽位Key';
  END IF;

  -- brace_rank.rank_weight
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'brace_rank' AND COLUMN_NAME = 'rank_weight'
  ) THEN
    ALTER TABLE `brace_rank` ADD COLUMN `rank_weight` INT DEFAULT 1 COMMENT '职称权重(正高级4/副高级3/中级2/其余1)';
  END IF;
END $$
DELIMITER ;

CALL `sp_patch_core_extract_20261227`();
DROP PROCEDURE IF EXISTS `sp_patch_core_extract_20261227`;

-- 4. 存量数据回填: expert_info_base.if_latest NULL -> 1
UPDATE `expert_info_base` SET `if_latest` = 1 WHERE `if_latest` IS NULL;

-- 5. 存量数据回填: brace_rank.rank_weight 按职称级别回填（正高=4 / 高级=3 / 中级=2 / 其余=1）
UPDATE `brace_rank`
SET `rank_weight` = CASE
  WHEN `rank_name` LIKE '%正高%' OR `rank_name` LIKE '%教授级%' THEN 4
  WHEN `rank_name` LIKE '%副高%' OR `rank_name` LIKE '%高级%' THEN 3
  WHEN `rank_name` LIKE '%中级%' OR `rank_name` LIKE '%工程师%' THEN 2
  ELSE 1
END
WHERE `rank_weight` IS NULL OR `rank_weight` = 0
  OR ((`rank_name` LIKE '%正高%' OR `rank_name` LIKE '%教授级%') AND `rank_weight` != 4)
  OR ((`rank_name` LIKE '%副高%' OR `rank_name` LIKE '%高级%') AND `rank_name` NOT LIKE '%正高%' AND `rank_weight` != 3)
  OR ((`rank_name` LIKE '%中级%' OR `rank_name` LIKE '%工程师%') AND `rank_name` NOT LIKE '%高%' AND `rank_weight` != 2);

CREATE TABLE IF NOT EXISTS `extract_rule_group` (
  `id` bigint NOT NULL,
  `project_id` bigint NOT NULL,
  `rule_id` bigint NOT NULL,
  `group_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `leader` tinyint(1) DEFAULT '0',
  `extract_state` tinyint(1) DEFAULT '0',
  `extracting_state` int DEFAULT '10',
  `insert_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_person_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `last_update_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_person` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `del_flag` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_extract_rule_group` (`rule_id`,`group_id`),
  KEY `idx_extract_rule_group_proj` (`project_id`,`rule_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `assess_record` ADD COLUMN `evaluate_report_file_id` varchar(255) DEFAULT NULL;
ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `cert_file_ids` varchar(500) DEFAULT NULL;
ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `dis_evaluation_reason` varchar(500) DEFAULT NULL;
ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `if_has_item` tinyint(1) DEFAULT NULL;
ALTER TABLE `expert_info_base` ADD COLUMN `user_id` bigint DEFAULT NULL;
ALTER TABLE `expert_info_base` ADD COLUMN `stop_date` datetime DEFAULT NULL;
ALTER TABLE `expert_info_base` ADD COLUMN `resume_date` datetime DEFAULT NULL;
ALTER TABLE `expert_info_base` ADD COLUMN `if_latest` tinyint(1) DEFAULT NULL;
ALTER TABLE `expert_info_base` ADD COLUMN `version` varchar(64) DEFAULT NULL;
ALTER TABLE `extract_rule_result` ADD COLUMN `group_id` varchar(128) DEFAULT NULL;
ALTER TABLE `extract_rule_result` ADD COLUMN `leader` tinyint(1) DEFAULT 0;

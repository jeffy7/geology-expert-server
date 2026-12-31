-- =========================================================================
-- 内蒙古自治区地调院矿产资源评审专家系统 — 01_schema_ddl.sql
-- 说明：全量核心业务表结构幂等初始化脚本（零 DROP TABLE、可无限次重跑）
-- 包含：字典表、RBAC 权限表、专家档案与回避表、项目与抽取规则表、候选池与外呼短信表
-- =========================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- -------------------------------------------------------------------------
-- Table: brace_major
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `brace_major` (
  `id` bigint NOT NULL COMMENT '主键id',
  `supervision_mark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '所属监督管理部(标识)',
  `major_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专业名称',
  `flag_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '标识编号',
  `major_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专业编码(系统生成)',
  `custom_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '自定义编码（用户输入）',
  `major_path` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专业路径',
  `grade` int DEFAULT NULL COMMENT '级别',
  `major_status` tinyint(1) DEFAULT '0' COMMENT '专业状态;0.启用1.禁用',
  `parent_id` bigint DEFAULT NULL COMMENT '父专业',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT b'0' COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `sort` int DEFAULT '1',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专业表';

-- -------------------------------------------------------------------------
-- Table: brace_rank
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `brace_rank` (
  `id` bigint NOT NULL COMMENT '主键id',
  `supervision_mark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '所属监督管理部(标识)',
  `rank_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '职称名称',
  `rank_weight` int DEFAULT '1',
  `rank_status` tinyint(1) DEFAULT NULL COMMENT '职称状态;0.启用 1.禁用',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='职称表';

-- -------------------------------------------------------------------------
-- Table: brace_major_rank
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `brace_major_rank` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键id',
  `brace_major_id` bigint DEFAULT NULL COMMENT '专业表id',
  `brace_rank_id` bigint DEFAULT NULL COMMENT '职称表id',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专业职称关联表';

-- -------------------------------------------------------------------------
-- Table: brace_dict
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `brace_dict` (
  `id` bigint NOT NULL,
  `type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `counter` int DEFAULT '0',
  `code` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `custom_code` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `path` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `grade` int DEFAULT '0',
  `status` tinyint(1) DEFAULT '1',
  `parent_id` bigint DEFAULT '0',
  `sort_no` int DEFAULT '1',
  `insert_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_person_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `last_update_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_person` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `del_flag` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_brace_dict_type_parent` (`type`,`parent_id`),
  KEY `idx_brace_dict_code` (`type`,`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: brace_tag
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `brace_tag` (
  `id` bigint NOT NULL COMMENT '主键id',
  `tag_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '标识名称',
  `tag_status` tinyint(1) DEFAULT NULL COMMENT '标识状态;0.启用 1.禁用',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='标识表';

-- -------------------------------------------------------------------------
-- Table: sys_role
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_role` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `role_key` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'è§’è‰²æ ‡è¯†',
  `role_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'è§’è‰²åç§°',
  `description` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '' COMMENT 'æè¿°',
  `status` tinyint NOT NULL DEFAULT '1' COMMENT '1å¯ç”¨ 0ç¦ç”¨',
  `is_system` tinyint NOT NULL DEFAULT '0' COMMENT '1å†…ç½® 0è‡ªå®šä¹‰',
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `role_key` (`role_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: sys_user
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_user` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `username` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'ç™»å½•è´¦å·',
  `password` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'å¯†ç å“ˆå¸Œ',
  `real_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'å§“å',
  `department` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '' COMMENT 'éƒ¨é—¨',
  `phone` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '' COMMENT 'ç”µè¯',
  `status` tinyint NOT NULL DEFAULT '1' COMMENT '1å¯ç”¨ 0ç¦ç”¨',
  `is_system` tinyint NOT NULL DEFAULT '0' COMMENT '1å†…ç½® 0è‡ªå®šä¹‰',
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: sys_user_role
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_user_role` (
  `user_id` bigint NOT NULL,
  `role_id` bigint NOT NULL,
  PRIMARY KEY (`user_id`,`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: sys_role_menu
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_role_menu` (
  `role_id` bigint NOT NULL,
  `menu_id` int NOT NULL,
  PRIMARY KEY (`role_id`,`menu_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: sys_file
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_file` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `file_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_url` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_size` bigint DEFAULT '0',
  `file_suffix` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'application/pdf',
  `file_md5` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `upload_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `insert_person_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '立项人',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: expert_info_base
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_base` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_name` varchar(90) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '姓名',
  `sex` tinyint NOT NULL COMMENT '性别',
  `id_number` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '身份证号',
  `ent_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '单位统一社会信用代码',
  `ent_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '所属单位名称',
  `area_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '所属地区code，多级逗号分隔',
  `area_text` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '所属地区文本',
  `source_type` tinyint DEFAULT NULL COMMENT '来源类型',
  `apply_way` tinyint NOT NULL DEFAULT '0' COMMENT '申请方式',
  `account` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '登录账号',
  `password` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '登录密码',
  `phone` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '手机号码',
  `assess_level` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '考核等级',
  `assess_score` int DEFAULT '0' COMMENT '考核分数',
  `tag_ids` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT '标签ids',
  `rec_e_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '单位推荐-企业名称',
  `rec_e_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '单位推荐-统一社会信用代码',
  `rec_e_phone` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '单位推荐-企业联系电话',
  `rec_user_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '推荐人姓名',
  `rec_user_id_number` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '推荐人身份证号',
  `rec_user_phone` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '推荐人联系电话',
  `if_perfect_info` tinyint DEFAULT NULL COMMENT '信息是否完善',
  `audit_state` tinyint NOT NULL DEFAULT '0' COMMENT '审核状态',
  `if_black` tinyint DEFAULT '0' COMMENT '是否拉黑',
  `if_stop` tinyint NOT NULL DEFAULT '0' COMMENT '是否停用',
  `if_leave` tinyint NOT NULL DEFAULT '0' COMMENT '是否请假',
  `if_lock` tinyint DEFAULT '0' COMMENT '是否锁定',
  `id_card_front` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '身份证前照文件id',
  `id_card_back` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '身份证后照文件id',
  `promise_file` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '承诺书文件id，多个逗号分隔',
  `apply_form_file` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '申请表文件id，多个逗号分隔',
  `bank_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '银行账户名称',
  `bank_open_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '开户行名称',
  `bank_no` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '卡号',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `leader` int DEFAULT '2' COMMENT '1是组长 2否',
  `if_retire` int DEFAULT '0' COMMENT '1是 0否',
  `study_major` varchar(100) DEFAULT NULL,
  `study_major_name` varchar(100) DEFAULT '资源勘查工程',
  `degree` varchar(50) DEFAULT NULL,
  `degree_name` varchar(50) DEFAULT '本科',
  `user_id` bigint DEFAULT NULL COMMENT '关联用户ID',
  `stop_date` datetime DEFAULT NULL COMMENT '停用时间',
  `resume_date` datetime DEFAULT NULL COMMENT '恢复时间',
  `if_latest` tinyint(1) DEFAULT '1' COMMENT '是否最新版本',
  `version` varchar(64) DEFAULT '1' COMMENT '版本号',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家基础信息';

-- -------------------------------------------------------------------------
-- Table: expert_info_major
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_major` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_id` bigint NOT NULL COMMENT '专家id',
  `major_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '所属专业',
  `rank_code` bigint DEFAULT '0',
  `certificate_file` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '资质证明文件id',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `major_name` varchar(255) DEFAULT NULL,
  `rank_name` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家专业信息';

-- -------------------------------------------------------------------------
-- Table: expert_info_avoid_unit
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_avoid_unit` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_id` bigint NOT NULL COMMENT '专家id',
  `ent_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '企业名称',
  `ent_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '统一社会信用代码',
  `remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '回避情况说明',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家回避单位信息';

-- -------------------------------------------------------------------------
-- Table: expert_info_leave
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_leave` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_id` bigint NOT NULL COMMENT '专家id',
  `start_time` datetime NOT NULL COMMENT '开始时间',
  `end_time` datetime NOT NULL COMMENT '结束时间',
  `leave_reason` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '请假原因',
  `leave_type` tinyint NOT NULL COMMENT '请假类型',
  `audit_state` tinyint NOT NULL DEFAULT '0' COMMENT '审核状态',
  `leave_state` tinyint NOT NULL DEFAULT '0' COMMENT '请假状态',
  `apply_time` datetime NOT NULL COMMENT '申请时间',
  `extend_num` int DEFAULT NULL COMMENT '续假次数',
  `leave_lose_type` tinyint DEFAULT NULL COMMENT '失效类型',
  `leave_lose_time` datetime DEFAULT NULL COMMENT '失效时间',
  `leave_lose_remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '失效说明',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家请假信息';

-- -------------------------------------------------------------------------
-- Table: expert_info_leave_handle
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_leave_handle` (
  `id` bigint NOT NULL,
  `ei_id` bigint DEFAULT NULL COMMENT '专家id',
  `leave_id` bigint NOT NULL COMMENT '请假id',
  `handle_type` tinyint NOT NULL DEFAULT '0' COMMENT '类型',
  `extend_num` int DEFAULT NULL COMMENT '续假次数',
  `start_time` datetime DEFAULT NULL COMMENT '开始时间',
  `end_time` datetime DEFAULT NULL COMMENT '结束时间',
  `destroy_time` datetime DEFAULT NULL COMMENT '销假时间',
  `remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '备注',
  `audit_state` tinyint DEFAULT '0' COMMENT '审核状态',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC;

-- -------------------------------------------------------------------------
-- Table: expert_info_alter
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_alter` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_id` bigint NOT NULL COMMENT '专家id',
  `before_change` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '变更之前的信息',
  `after_change` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '变更之后的信息',
  `diff_change` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '变更差异的',
  `alert_num` int DEFAULT NULL COMMENT '变更次数',
  `alert_reason` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '变更原因',
  `audit_state` tinyint NOT NULL COMMENT '审核状态',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家信息变更记录';

-- -------------------------------------------------------------------------
-- Table: expert_info_assess
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_assess` (
  `id` bigint NOT NULL COMMENT '主键id',
  `ei_id` bigint DEFAULT NULL COMMENT '专家id',
  `ei_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '专家name',
  `sex` tinyint(1) DEFAULT NULL COMMENT '专家性别',
  `ent_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '专家单位名称',
  `ent_code` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '专家单位ecode',
  `project_num` int DEFAULT NULL COMMENT '参与项目数',
  `id_number` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '专家身份证号',
  `start_time` datetime DEFAULT NULL COMMENT '周期开始时间',
  `end_time` datetime DEFAULT NULL COMMENT '周期结束时间',
  `level_explain` text CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci COMMENT '等级说明',
  `examine_level` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '考核等级',
  `examine_score` int DEFAULT NULL COMMENT '考核分数',
  `synt_plus_score` int DEFAULT NULL COMMENT '汇总正分',
  `synt_minus_score` int DEFAULT NULL COMMENT '汇总负分',
  `examine_content_json` text CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci COMMENT '考评内容json',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家汇总考核表';

-- -------------------------------------------------------------------------
-- Table: expert_info_assess_evaluate
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_assess_evaluate` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键id',
  `project_id` bigint DEFAULT NULL COMMENT '项目表id',
  `ei_id` bigint DEFAULT NULL COMMENT '专家表id',
  `ei_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家名称',
  `ei_phone` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家手机号',
  `ei_card_no` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家身份证号',
  `ei_area_codes` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家所属地区code',
  `ei_area_names` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家所属地区name',
  `score_items` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '评分项列表;存选择的打分项的代码  多个逗号分隔',
  `if_evaluation` tinyint(1) DEFAULT '0' COMMENT '是否评价完成 0.未评价 1.已评价',
  `if_del` tinyint(1) DEFAULT '0' COMMENT '逻辑删除字段0.未删除 1.已删除',
  `file_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '生成的评价结果文件id',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `cert_file_ids` varchar(500) DEFAULT NULL COMMENT '证明材料附件IDs',
  `dis_evaluation_reason` varchar(500) DEFAULT NULL COMMENT '不评价原因',
  `if_has_item` tinyint(1) DEFAULT '0' COMMENT '是否有扣分项',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家考核评价表';

-- -------------------------------------------------------------------------
-- Table: expert_info_assess_record
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_assess_record` (
  `id` bigint NOT NULL COMMENT '主键id',
  `ei_id` bigint DEFAULT NULL COMMENT '专家id',
  `source_mark` int DEFAULT NULL COMMENT '原始分数',
  `now_mark` int DEFAULT NULL COMMENT '修改后分数',
  `edit_reason` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '修改专家评分原因',
  `edit_examine_level` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '修改后级别',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家分数修改记录表';

-- -------------------------------------------------------------------------
-- Table: expert_info_self_eval
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `expert_info_self_eval` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `ei_id` bigint NOT NULL COMMENT '专家id',
  `project_id` bigint NOT NULL COMMENT '项目id',
  `project_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '项目名称',
  `eval_bid_time` datetime NOT NULL COMMENT '评标时间',
  `self_eval_score` int DEFAULT NULL COMMENT '自评得分',
  `self_eval_remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '自评说明',
  `eval_state` tinyint NOT NULL DEFAULT '0' COMMENT '自评状态',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='专家自评信息';

-- -------------------------------------------------------------------------
-- Table: project
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `project` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '主键ID',
  `project_no` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '项目编号',
  `project_source` tinyint(1) NOT NULL COMMENT '项目来源;字典 0.手动创建 1.数据导入',
  `project_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '项目名称',
  `purchase_plan` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '采购计划',
  `bid_open_time` datetime NOT NULL COMMENT '开标时间',
  `bid_evaluation_time` datetime NOT NULL COMMENT '评标时间',
  `evaluation_room` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '评标室',
  `link_man` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '联系人',
  `link_phone` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '联系电话',
  `file_ids` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '文件列表;多文件情况，文件id逗号分隔存储',
  `complete_status` tinyint(1) NOT NULL DEFAULT '0' COMMENT '项目完成状态;字典 0.未完成 1.已完成',
  `extract_state` tinyint(1) DEFAULT NULL COMMENT '冗余字段-无用',
  `insert_year` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '插入年份-统计使用冗余字段',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `censor` varchar(64) DEFAULT NULL COMMENT '审查方式',
  `acceptance_no` varchar(255) DEFAULT NULL COMMENT '受理号',
  `scale` varchar(64) DEFAULT NULL COMMENT '建设规模',
  `master_minerals` varchar(64) DEFAULT NULL COMMENT '主矿种',
  `review_category` varchar(64) DEFAULT NULL COMMENT '评审类别',
  `ext_info` text COMMENT '扩展信息(含申报单位等)',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='项目表';

-- -------------------------------------------------------------------------
-- Table: project_operator
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `project_operator` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `project_id` bigint NOT NULL COMMENT '项目id',
  `operator_time` datetime DEFAULT NULL COMMENT '操作时间',
  `operator_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '操作人id',
  `operator_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '操作人名称',
  `before_change` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT '变更前信息json',
  `after_change` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT '变更后信息json',
  `incident` tinyint(1) DEFAULT NULL COMMENT '事件;0.创建项目 1.修改项目',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT '操作内容',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='项目修改记录表';

-- -------------------------------------------------------------------------
-- Table: assess_record
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `assess_record` (
  `id` bigint NOT NULL COMMENT '主键id',
  `project_id` bigint DEFAULT NULL COMMENT '项目id',
  `evaluate_status` tinyint(1) NOT NULL DEFAULT '0' COMMENT '评价状态 0.未评价 1.已评价',
  `file_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '生成的考核记录文件id',
  `generated_eis` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '记录中已生成的专家列表;逗号分隔，用作提交按钮校验',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `score` int DEFAULT '5',
  `comment` text,
  `evaluate_report_file_id` varchar(255) DEFAULT NULL COMMENT '评价报告附件ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='项目考核表';

-- -------------------------------------------------------------------------
-- Table: audit_record
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `audit_record` (
  `id` bigint NOT NULL COMMENT '主键ID',
  `business_id` bigint NOT NULL COMMENT '业务id',
  `task_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '任务(业务)名称',
  `audit_result` tinyint DEFAULT NULL COMMENT '审核结果：0通过 1不通过',
  `audit_step` tinyint NOT NULL DEFAULT '0' COMMENT '审批节点：0-发起申请，1-审查科一级审批，2-评审中心二级审批',
  `audit_comment` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '审核意见',
  `audit_user_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '审核人id',
  `audit_user_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '审核人姓名',
  `audit_time` datetime DEFAULT NULL COMMENT '审核时间',
  `insert_person_id` bigint DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` bigint DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` bigint DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='业务审核记录';

-- -------------------------------------------------------------------------
-- Table: biz_project
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `biz_project` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `project_code` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目编号',
  `project_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目名称',
  `declare_unit` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申报单位',
  `explore_unit` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '' COMMENT '勘查单位(回避)',
  `review_time` datetime NOT NULL COMMENT '评审时间',
  `location` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '自治区储量评审中心会议室' COMMENT '评审地点',
  `mineral_type` tinyint DEFAULT '1' COMMENT '矿种类别',
  `remark` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '申报说明',
  `audit_status` tinyint DEFAULT '0' COMMENT '审核状态 0未审核 1已审核 2驳回',
  `extract_status` tinyint DEFAULT '0' COMMENT '抽取状态 0未抽取 1抽取中 2已抽取',
  `audit_opinion` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '审查意见',
  `expert_count` int DEFAULT '5' COMMENT '目标抽取专家人数',
  `confirmed_count` int DEFAULT '0' COMMENT '已确认参会人数',
  `create_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'lxr' COMMENT '创建人',
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='评审申报项目主表';

-- -------------------------------------------------------------------------
-- Table: biz_project_avoid_expert
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `biz_project_avoid_expert` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `project_id` bigint NOT NULL,
  `expert_id` bigint NOT NULL,
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_proj_expert` (`project_id`,`expert_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目专家回避关联表';

-- -------------------------------------------------------------------------
-- Table: biz_project_extract_rule
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `biz_project_extract_rule` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `project_id` bigint NOT NULL,
  `total_expert_count` int DEFAULT '5',
  `backup_ratio` int DEFAULT '2',
  `leader_level` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'province',
  `leader_major_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '1',
  `member_rules_json` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `project_id` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目预抽取规则配置表';

-- -------------------------------------------------------------------------
-- Table: extract_rule
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule` (
  `id` bigint NOT NULL COMMENT 'id',
  `project_id` bigint DEFAULT NULL COMMENT '项目id',
  `event_type` tinyint DEFAULT NULL COMMENT '规则类型，0预抽取，1抽取 2 补抽',
  `audit_state` tinyint DEFAULT NULL COMMENT '审核状态 -1未提交，0待审批，1审批通过，2审批不通过',
  `audit_step` tinyint NOT NULL DEFAULT '0' COMMENT '当前审批节点：0-无/已完结，1-待审查科一级审批，2-待评审中心二级审批',
  `extract_state` tinyint DEFAULT NULL COMMENT '抽取状态 0待抽取 1抽取中 2抽取完成',
  `extracting_state` int DEFAULT '10' COMMENT 'æŠ½å–ä¸­å…·ä½“çŠ¶æ€æžšä¸¾',
  `start_extract_time` datetime DEFAULT NULL COMMENT '抽取开始时间',
  `complete_extract_time` datetime DEFAULT NULL COMMENT '抽取完成时间',
  `pre_extact_result` tinyint DEFAULT NULL COMMENT '预查结果 1符合 0不符合',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='规则主表';

-- -------------------------------------------------------------------------
-- Table: extract_rule_group
-- -------------------------------------------------------------------------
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

-- -------------------------------------------------------------------------
-- Table: extract_rule_condition
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule_condition` (
  `id` bigint NOT NULL,
  `group_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '组id;组id',
  `condition_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL COMMENT '组条件key',
  `rule_id` bigint NOT NULL COMMENT '规则表id',
  `extract_person_total_num` int DEFAULT NULL COMMENT '抽取总人数,冗余字段，记录用户要抽取的总专家人数',
  `extract_method` int DEFAULT NULL COMMENT '抽取方式;10 随机抽取，11 自主选择，12择优抽取',
  `extract_major_codes` varchar(3000) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '行业id结合',
  `extract_major_names` varchar(3000) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `extract_area_codes` varchar(3000) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '区划areacode集合',
  `extract_area_names` varchar(3000) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '区划中文集合',
  `extract_num` int DEFAULT NULL COMMENT '要抽取的人数',
  `satisfy_num` int DEFAULT NULL COMMENT '满足的人数',
  `condition_json` json DEFAULT NULL COMMENT '通用json条件;包含回避专家集合，回避单位集合，抽取条件等规则。 如果是自主抽取，还需要包含指定专家的集合以及自主选择原因',
  `sort` int DEFAULT NULL COMMENT '排序;保持行业/区划规则的排序',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`,`group_id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='规则条件详细表';

-- -------------------------------------------------------------------------
-- Table: extract_rule_condition_snapshot
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule_condition_snapshot` (
  `id` bigint NOT NULL,
  `rule_id` bigint NOT NULL COMMENT '规则表id',
  `num` int NOT NULL DEFAULT '1',
  `rule_snapshot` json NOT NULL COMMENT '快照数据',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='规则条件快照表';

-- -------------------------------------------------------------------------
-- Table: extract_rule_apply_snapshot
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule_apply_snapshot` (
  `id` bigint NOT NULL,
  `project_id` bigint NOT NULL COMMENT '项目id',
  `rule_id` bigint NOT NULL COMMENT '规则表id',
  `event_type` tinyint DEFAULT NULL COMMENT '抽取类型',
  `num` int NOT NULL DEFAULT '1' COMMENT '第几次申请',
  `rule_snapshot` json NOT NULL COMMENT '快照数据',
  `audit_state` int DEFAULT NULL COMMENT '审核状态',
  `audit_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '审核人',
  `audit_remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '审核意见',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='规则条件快照表';

-- -------------------------------------------------------------------------
-- Table: extract_rule_snapshot
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule_snapshot` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `project_id` bigint NOT NULL,
  `rule_id` bigint NOT NULL,
  `event_type` int DEFAULT '1',
  `num` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '1',
  `rule_snapshot` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `audit_state` int DEFAULT '1',
  `audit_person` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `audit_remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT '0',
  `create_time` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: extract_rule_result
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_rule_result` (
  `id` bigint NOT NULL,
  `project_id` bigint NOT NULL COMMENT '项目id,冗余字段方便查询',
  `rule_id` bigint NOT NULL COMMENT '规则表id',
  `sext_rule_id` bigint DEFAULT NULL COMMENT '补抽规则id',
  `condition_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '条件key,自主抽取没有conditionKey',
  `condition_id` bigint NOT NULL COMMENT '条件id',
  `ext_batch_num` int DEFAULT NULL COMMENT '抽取批次',
  `ei_id` bigint DEFAULT NULL COMMENT '专家id',
  `ei_card_no` varchar(18) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家身份证号',
  `ei_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家姓名',
  `ei_ent_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家工作单位',
  `ei_phone` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家手机号',
  `ei_rank` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家职称',
  `ei_major_codes` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家专业id,逗号拼接',
  `ei_majors` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家专业中文',
  `ei_area_codes` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家区域code，逗号拼接',
  `ei_area_names` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '专家区域中文',
  `extract_time` datetime DEFAULT NULL COMMENT '抽取时间',
  `notice_state` tinyint(1) DEFAULT '0' COMMENT '通知状态 0未通知 1已通知',
  `participate_state` tinyint(1) DEFAULT NULL COMMENT '参与状态 0不参与 1参与',
  `sms_state` tinyint(1) DEFAULT '0' COMMENT '短信通知状态 0失败 1成功',
  `confirm_date` datetime DEFAULT NULL COMMENT '确认参加时间',
  `avoidance_flag` tinyint(1) DEFAULT '0' COMMENT '回避标识 0 不回避 1 回避',
  `avoidance_time` datetime DEFAULT NULL COMMENT '回避时间',
  `avoidance_remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '回避原因',
  `avoidance_registrant_id` bigint DEFAULT NULL COMMENT '回避登记人id',
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `group_id` varchar(128) DEFAULT NULL COMMENT '分组标识',
  `leader` tinyint(1) DEFAULT '0' COMMENT '1=组长 0=组员',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='抽取结果表';

-- -------------------------------------------------------------------------
-- Table: extract_candidate_pool
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `extract_candidate_pool` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `project_id` bigint NOT NULL COMMENT '项目ID',
  `rule_id` bigint NOT NULL COMMENT '规则ID',
  `group_id` varchar(64) NOT NULL COMMENT '分组ID(1=组长,2=组员)',
  `condition_key` varchar(128) NOT NULL COMMENT '条件槽位Key',
  `major_code` varchar(64) DEFAULT '' COMMENT '专业代码',
  `is_leader` tinyint DEFAULT '0' COMMENT '是否组长槽位: 1是 0否',
  `seq_no` int NOT NULL COMMENT '候选顺位(从1开始)',
  `ei_id` bigint NOT NULL COMMENT '专家ID',
  `status` tinyint DEFAULT '0' COMMENT '0=待用,1=已弹出,2=失效跳过',
  `insert_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `last_update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pool_lookup` (`project_id`,`rule_id`,`group_id`,`condition_key`,`status`,`seq_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='抽取全量备选候选池';

-- -------------------------------------------------------------------------
-- Table: notice_expert_callback
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notice_expert_callback` (
  `id` bigint NOT NULL COMMENT '主键id',
  `extrace_rule_result_id` bigint DEFAULT NULL COMMENT '结果表id',
  `call_id` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL COMMENT '腾讯云唯一标识',
  `retry_num` bigint DEFAULT NULL COMMENT '重试次数',
  `remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci DEFAULT NULL,
  `voicekey_callback` json DEFAULT NULL COMMENT '按键回调',
  `voice_failure_callback` json DEFAULT NULL COMMENT '失败回调',
  `voiceprompt_callback` json DEFAULT NULL COMMENT '状态回调',
  `exception_message` text CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci,
  `insert_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人的唯一编码',
  `insert_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '插入操作人名称',
  `insert_time` datetime DEFAULT NULL COMMENT '插入的时间',
  `last_update_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人的唯一编码',
  `last_update_person` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '更新操作人名称',
  `last_update_time` datetime DEFAULT NULL COMMENT '最后更新的时间',
  `data_level` tinyint(1) DEFAULT NULL COMMENT '数据级别    0可删除可修改 1可修改不可删除 2不可删除不可修改',
  `apply_state` tinyint(1) DEFAULT NULL COMMENT '审批状态  0 不通过 1 通过',
  `apply_person_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人',
  `apply_person_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '审批人ID',
  `task_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '任务ID',
  `if_need_apply` bit(1) DEFAULT NULL COMMENT '是否需要审批 0 不需要 1 需要',
  `del_flag` bit(1) DEFAULT NULL COMMENT '逻辑删除 0 未删除 1 已删除',
  `data_scope_user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属用户ID',
  `data_scope_dept_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci DEFAULT NULL COMMENT '数据权限归属部门Code',
  `notice_audio_file` varchar(255) DEFAULT NULL COMMENT '本次外呼播报语音文件名',
  `notice_audio_url` varchar(500) DEFAULT NULL COMMENT '本次外呼播报语音访问URL',
  `record_file_name` varchar(255) DEFAULT NULL COMMENT '通话录音文件名',
  `record_file_url` varchar(500) DEFAULT NULL COMMENT '通话录音访问URL',
  `record_duration` int DEFAULT NULL COMMENT '通话录音时长(秒)',
  `record_state` tinyint(1) DEFAULT '0' COMMENT '录音状态:0无 1录音中 2已上传 3失败',
  `sms_notice_state` tinyint(1) DEFAULT '0' COMMENT '联动短信状态:0未发 1已发 2失败',
  `sms_notice_content` varchar(500) DEFAULT NULL COMMENT '联动短信内容',
  `notice_audio_md5` varchar(64) DEFAULT NULL COMMENT '本次播报语音文件MD5',
  `notice_speech_text` text COMMENT '本次播报语音原文',
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci ROW_FORMAT=DYNAMIC COMMENT='通知回调记录表';

-- -------------------------------------------------------------------------
-- Table: bulk_sms
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bulk_sms` (
  `id` bigint NOT NULL,
  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `insert_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_person_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `last_update_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_person` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `del_flag` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_bulk_sms_time` (`insert_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------------------
-- Table: bulk_sms_detail
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bulk_sms_detail` (
  `id` bigint NOT NULL,
  `bulk_sms_id` bigint NOT NULL,
  `phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT '',
  `status` tinyint(1) DEFAULT '0',
  `send_date_time` datetime DEFAULT NULL,
  `call_back` text COLLATE utf8mb4_unicode_ci,
  `insert_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_person_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `insert_time` datetime DEFAULT CURRENT_TIMESTAMP,
  `last_update_person_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_person` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_update_time` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `del_flag` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `idx_bulk_sms_detail_pid` (`bulk_sms_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =========================================================================
-- 幂等补列存储过程（适配从旧库升级至最新 Schema，可无限次重跑）
-- =========================================================================
DROP PROCEDURE IF EXISTS `sp_release_ensure_columns`;
DELIMITER $$
CREATE PROCEDURE `sp_release_ensure_columns`()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'brace_major' AND COLUMN_NAME = 'sort') THEN
    ALTER TABLE `brace_major` ADD COLUMN `sort` INT DEFAULT 1 COMMENT '排序号';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'brace_rank' AND COLUMN_NAME = 'rank_weight') THEN
    ALTER TABLE `brace_rank` ADD COLUMN `rank_weight` INT DEFAULT 1 COMMENT '职称权重(正高4/高级3/中级2/其余1)';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assess_record' AND COLUMN_NAME = 'evaluate_report_file_id') THEN
    ALTER TABLE `assess_record` ADD COLUMN `evaluate_report_file_id` VARCHAR(255) DEFAULT NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_assess_evaluate' AND COLUMN_NAME = 'cert_file_ids') THEN
    ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `cert_file_ids` VARCHAR(500) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_assess_evaluate' AND COLUMN_NAME = 'dis_evaluation_reason') THEN
    ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `dis_evaluation_reason` VARCHAR(500) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_assess_evaluate' AND COLUMN_NAME = 'if_has_item') THEN
    ALTER TABLE `expert_info_assess_evaluate` ADD COLUMN `if_has_item` TINYINT(1) DEFAULT NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'user_id') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `user_id` BIGINT DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'stop_date') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `stop_date` DATETIME DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'resume_date') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `resume_date` DATETIME DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'if_latest') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `if_latest` TINYINT(1) DEFAULT 1 COMMENT '是否最新版本: 1是 0否';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'version') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `version` VARCHAR(64) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'leader') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `leader` TINYINT(4) DEFAULT 2 COMMENT '是否组长资格: 1是 2否';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expert_info_base' AND COLUMN_NAME = 'if_retire') THEN
    ALTER TABLE `expert_info_base` ADD COLUMN `if_retire` TINYINT(4) DEFAULT 0 COMMENT '是否退休: 1是 0否';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'group_id') THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `group_id` VARCHAR(128) DEFAULT NULL COMMENT '抽取分组ID';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'leader') THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `leader` TINYINT(1) DEFAULT 0 COMMENT '是否组长: 1是 0否';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'extract_rule_result' AND COLUMN_NAME = 'condition_key') THEN
    ALTER TABLE `extract_rule_result` ADD COLUMN `condition_key` VARCHAR(128) DEFAULT NULL COMMENT '抽取条件槽位Key';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'notice_audio_file') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `notice_audio_file` VARCHAR(255) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'notice_audio_url') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `notice_audio_url` VARCHAR(500) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'notice_audio_md5') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `notice_audio_md5` VARCHAR(64) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'notice_speech_text') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `notice_speech_text` TEXT DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'record_file_name') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `record_file_name` VARCHAR(255) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'record_file_url') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `record_file_url` VARCHAR(500) DEFAULT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'record_duration') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `record_duration` INT DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'record_state') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `record_state` INT DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'sms_notice_state') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `sms_notice_state` INT DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notice_expert_callback' AND COLUMN_NAME = 'sms_notice_content') THEN
    ALTER TABLE `notice_expert_callback` ADD COLUMN `sms_notice_content` TEXT DEFAULT NULL;
  END IF;
END $$
DELIMITER ;

CALL `sp_release_ensure_columns`();
DROP PROCEDURE IF EXISTS `sp_release_ensure_columns`;

-- 存量安全回填
UPDATE `expert_info_base` SET `if_latest` = 1 WHERE `if_latest` IS NULL;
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

SET FOREIGN_KEY_CHECKS = 1;

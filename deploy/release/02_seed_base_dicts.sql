-- =========================================================================
-- 内蒙古自治区地调院矿产资源评审专家系统 — 02_seed_base_dicts.sql
-- 说明：纯净基础字典幂等种子脚本（零 DROP TABLE、零垃圾专业、零测试业务数据）
-- 基线：
--   1. brace_major:      36 行（1 根 + 35 核心矿产专业，del_flag=0, major_status=0）
--   2. brace_rank:        3 行（正高=4 / 高级=3 / 中级=2）
--   3. brace_major_rank: 105 行（35 专业 × 3 职称全量默认绑定，幂等去重）
--   4. brace_dict:       74 行（13 地区[修正A10=兴安盟/A11=锡林郭勒盟] + 5 学历 + 9 所学专业 + 47 项目通用字典[修正E09截断]）
-- =========================================================================
SET NAMES utf8mb4;

-- -------------------------------------------------------------------------
-- 1. 专家专业字典 brace_major (36 行)
-- -------------------------------------------------------------------------
INSERT INTO `brace_major` (`id`, `parent_id`, `major_name`, `major_code`, `custom_code`, `major_path`, `grade`, `major_status`, `sort`, `del_flag`, `insert_time`, `last_update_time`) VALUES
  (1, 0, '专家专业', 'A', 'A', 'A', 0, 0, 1, b'0', NOW(), NOW()),
  (2, 1, '地质矿产（煤炭）', 'A01', 'A01', 'A-A01', 1, 0, 1, b'0', NOW(), NOW()),
  (3, 1, '地质矿产（煤层气）', 'A02', 'A02', 'A-A02', 1, 0, 2, b'0', NOW(), NOW()),
  (4, 1, '地质矿产（金属）', 'A03', 'A03', 'A-A03', 1, 0, 3, b'0', NOW(), NOW()),
  (5, 1, '地质矿产（非金属）', 'A04', 'A04', 'A-A04', 1, 0, 4, b'0', NOW(), NOW()),
  (6, 1, '地质矿产（煤炭资源储量核算）', 'A05', 'A05', 'A-A05', 1, 0, 5, b'0', NOW(), NOW()),
  (7, 1, '地质矿产（金属资源储量核算）', 'A06', 'A06', 'A-A06', 1, 0, 6, b'0', NOW(), NOW()),
  (8, 1, '地质矿产（非金属资源储量核算）', 'A07', 'A07', 'A-A07', 1, 0, 7, b'0', NOW(), NOW()),
  (9, 1, '地质矿产（地质统计学资源储量核算）', 'A08', 'A08', 'A-A08', 1, 0, 8, b'0', NOW(), NOW()),
  (10, 1, '测量', 'A09', 'A09', 'A-A09', 1, 0, 9, b'0', NOW(), NOW()),
  (11, 1, '物探（煤炭）', 'A10', 'A10', 'A-A10', 1, 0, 10, b'0', NOW(), NOW()),
  (12, 1, '物探（金属）', 'A11', 'A11', 'A-A11', 1, 0, 11, b'0', NOW(), NOW()),
  (13, 1, '物探（非金属）', 'A12', 'A12', 'A-A12', 1, 0, 12, b'0', NOW(), NOW()),
  (14, 1, '化探', 'A13', 'A13', 'A-A13', 1, 0, 13, b'0', NOW(), NOW()),
  (15, 1, '水工环', 'A14', 'A14', 'A-A14', 1, 0, 14, b'0', NOW(), NOW()),
  (16, 1, '采矿（煤炭-井工）', 'A15', 'A15', 'A-A15', 1, 0, 15, b'0', NOW(), NOW()),
  (17, 1, '采矿（煤炭-露天）', 'A16', 'A16', 'A-A16', 1, 0, 16, b'0', NOW(), NOW()),
  (18, 1, '采矿（金属）', 'A17', 'A17', 'A-A17', 1, 0, 17, b'0', NOW(), NOW()),
  (19, 1, '采矿（非金属）', 'A18', 'A18', 'A-A18', 1, 0, 18, b'0', NOW(), NOW()),
  (20, 1, '选冶', 'A19', 'A19', 'A-A19', 1, 0, 19, b'0', NOW(), NOW()),
  (21, 1, '选煤', 'A20', 'A20', 'A-A20', 1, 0, 20, b'0', NOW(), NOW()),
  (22, 1, '矿产经济', 'A21', 'A21', 'A-A21', 1, 0, 21, b'0', NOW(), NOW()),
  (29, 1, '土地利用', 'A22', 'A22', 'A-A22', 1, 0, 22, b'0', NOW(), NOW()),
  (1819322546570964994, 1, '物探（油气测井）', 'A24', 'A24', 'A-A24', 1, 0, 23, b'0', NOW(), NOW()),
  (1820260989274730498, 1, '地质矿产（金属非金属资源储量核算）', 'A25', 'A25', 'A-A25', 1, 0, 24, b'0', NOW(), NOW()),
  (1820261434156167169, 1, '油气矿产（地质）', 'A26', 'A26', 'A-A26', 1, 0, 25, b'0', NOW(), NOW()),
  (1820261849597784065, 1, '地质矿产（经济）', 'A27', 'A27', 'A-A27', 1, 0, 26, b'0', NOW(), NOW()),
  (1820270897919471617, 1, '地质统计学资源储量核算', 'A28', 'A28', 'A-A28', 1, 0, 27, b'0', NOW(), NOW()),
  (1820271010763026434, 1, '开发（油气矿产）', 'A29', 'A29', 'A-A29', 1, 0, 28, b'0', NOW(), NOW()),
  (1820273072615763969, 1, '测试分析', 'A30', 'A30', 'A-A30', 1, 0, 29, b'0', NOW(), NOW()),
  (1820273245282676737, 1, '煤层气（地质）', 'A31', 'A31', 'A-A31', 1, 0, 30, b'0', NOW(), NOW()),
  (1820273824843214850, 1, '经济', 'A32', 'A32', 'A-A32', 1, 0, 31, b'0', NOW(), NOW()),
  (1820275044467126273, 1, '测井', 'A33', 'A33', 'A-A33', 1, 0, 32, b'0', NOW(), NOW()),
  (1820275267495047170, 1, '物探（油气矿产）', 'A34', 'A34', 'A-A34', 1, 0, 33, b'0', NOW(), NOW()),
  (1820275512090079233, 1, '物探（地热矿泉水）', 'A36', 'A36', 'A-A36', 1, 0, 34, b'0', NOW(), NOW()),
  (1820276743944581121, 1, '采矿（煤炭-井工露天）', 'A38', 'A38', 'A-A38', 1, 0, 35, b'0', NOW(), NOW())
ON DUPLICATE KEY UPDATE
  `major_name` = VALUES(`major_name`),
  `major_code` = VALUES(`major_code`),
  `custom_code` = VALUES(`custom_code`),
  `major_path` = VALUES(`major_path`),
  `grade` = VALUES(`grade`),
  `major_status` = VALUES(`major_status`),
  `sort` = VALUES(`sort`),
  `del_flag` = VALUES(`del_flag`),
  `last_update_time` = NOW();

-- -------------------------------------------------------------------------
-- 2. 专家职称字典 brace_rank (3 行：正高=4 / 高级=3 / 中级=2)
-- -------------------------------------------------------------------------
INSERT INTO `brace_rank` (`id`, `rank_name`, `rank_status`, `rank_weight`, `insert_time`, `last_update_time`) VALUES
  (1, '正高', 1, 4, NOW(), NOW()),
  (2, '高级', 1, 3, NOW(), NOW()),
  (3, '中级', 1, 2, NOW(), NOW())
ON DUPLICATE KEY UPDATE
  `rank_name` = VALUES(`rank_name`),
  `rank_status` = VALUES(`rank_status`),
  `rank_weight` = VALUES(`rank_weight`),
  `last_update_time` = NOW();

-- -------------------------------------------------------------------------
-- 3. 专业-职称默认关联 brace_major_rank (35 × 3 = 105 行，幂等不重复插入)
-- -------------------------------------------------------------------------
INSERT INTO `brace_major_rank` (`brace_major_id`, `brace_rank_id`, `insert_time`, `last_update_time`)
SELECT m.id, r.id, NOW(), NOW()
FROM `brace_major` m
CROSS JOIN `brace_rank` r
WHERE m.grade = 1
  AND (m.del_flag = 0 OR m.del_flag IS NULL)
  AND r.rank_status = 1
  AND NOT EXISTS (
    SELECT 1 FROM `brace_major_rank` bmr
    WHERE bmr.brace_major_id = m.id AND bmr.brace_rank_id = r.id
  );

-- -------------------------------------------------------------------------
-- 4. 通用基础字典 brace_dict (74 行：area 13 + edu 5 + learn_major 9 + common 47)
-- -------------------------------------------------------------------------
INSERT INTO `brace_dict` (`id`, `parent_id`, `type`, `name`, `code`, `custom_code`, `path`, `grade`, `sort_no`, `status`, `del_flag`, `insert_time`, `last_update_time`) VALUES
  -- 4.1 所属地区 (area: 13 行，严格校准 A10=兴安盟, A11=锡林郭勒盟)
  (1, 0, 'area', '内蒙古自治区', 'A', 'A', 'A', 0, 1, 1, 0, NOW(), NOW()),
  (2, 1, 'area', '呼和浩特市', 'A01', 'A01', 'A-A01', 1, 1, 1, 0, NOW(), NOW()),
  (3, 1, 'area', '包头市', 'A02', 'A02', 'A-A02', 1, 2, 1, 0, NOW(), NOW()),
  (4, 1, 'area', '乌海市', 'A03', 'A03', 'A-A03', 1, 3, 1, 0, NOW(), NOW()),
  (5, 1, 'area', '赤峰市', 'A04', 'A04', 'A-A04', 1, 4, 1, 0, NOW(), NOW()),
  (6, 1, 'area', '通辽市', 'A05', 'A05', 'A-A05', 1, 5, 1, 0, NOW(), NOW()),
  (7, 1, 'area', '鄂尔多斯市', 'A06', 'A06', 'A-A06', 1, 6, 1, 0, NOW(), NOW()),
  (8, 1, 'area', '呼伦贝尔市', 'A07', 'A07', 'A-A07', 1, 7, 1, 0, NOW(), NOW()),
  (9, 1, 'area', '巴彦淖尔市', 'A08', 'A08', 'A-A08', 1, 8, 1, 0, NOW(), NOW()),
  (10, 1, 'area', '乌兰察布市', 'A09', 'A09', 'A-A09', 1, 9, 1, 0, NOW(), NOW()),
  (11, 1, 'area', '兴安盟', 'A10', 'A10', 'A-A10', 1, 10, 1, 0, NOW(), NOW()),
  (12, 1, 'area', '锡林郭勒盟', 'A11', 'A11', 'A-A11', 1, 11, 1, 0, NOW(), NOW()),
  (13, 1, 'area', '阿拉善盟', 'A12', 'A12', 'A-A12', 1, 12, 1, 0, NOW(), NOW()),

  -- 4.2 学历 (edu: 5 行)
  (14, 0, 'edu', '本科', 'EDU01', 'EDU01', 'EDU01', 0, 1, 1, 0, NOW(), NOW()),
  (15, 0, 'edu', '硕士研究生', 'EDU02', 'EDU02', 'EDU02', 0, 2, 1, 0, NOW(), NOW()),
  (16, 0, 'edu', '博士研究生', 'EDU03', 'EDU03', 'EDU03', 0, 3, 1, 0, NOW(), NOW()),
  (17, 0, 'edu', '大专', 'EDU04', 'EDU04', 'EDU04', 0, 4, 1, 0, NOW(), NOW()),
  (18, 0, 'edu', '中专及其他', 'EDU05', 'EDU05', 'EDU05', 0, 5, 1, 0, NOW(), NOW()),

  -- 4.3 所学专业 (learn_major: 9 行基线)
  (19, 0, 'learn_major', '金属矿产地质与勘查技术', 'LM01', 'LM01', 'LM01', 0, 1, 1, 0, NOW(), NOW()),
  (20, 0, 'learn_major', '资源勘查工程', 'LM02', 'LM02', 'LM02', 0, 2, 1, 0, NOW(), NOW()),
  (21, 0, 'learn_major', '矿山工程', 'LM03', 'LM03', 'LM03', 0, 3, 1, 0, NOW(), NOW()),
  (22, 0, 'learn_major', '矿业工程', 'LM04', 'LM04', 'LM04', 0, 4, 1, 0, NOW(), NOW()),
  (23, 0, 'learn_major', '地质工程', 'LM05', 'LM05', 'LM05', 0, 5, 1, 0, NOW(), NOW()),
  (24, 0, 'learn_major', '矿产资源工程', 'LM06', 'LM06', 'LM06', 0, 6, 1, 0, NOW(), NOW()),
  (25, 0, 'learn_major', '矿业经济与管理', 'LM07', 'LM07', 'LM07', 0, 7, 1, 0, NOW(), NOW()),
  (26, 0, 'learn_major', '地质学', 'LM08', 'LM08', 'LM08', 0, 8, 1, 0, NOW(), NOW()),
  (27, 0, 'learn_major', '矿物加工工程', 'LM09', 'LM09', 'LM09', 0, 9, 1, 0, NOW(), NOW()),

  -- 4.4 项目 5 大通用字典根节点 (common roots: 5 行)
  (28, 0, 'common', '审查形式', 'CENSOR_TYPE', 'CENSOR_TYPE', 'CENSOR_TYPE', 0, 1, 1, 0, NOW(), NOW()),
  (30, 0, 'common', '申报矿山建设规模', 'MINE_SCALE', 'MINE_SCALE', 'MINE_SCALE', 0, 2, 1, 0, NOW(), NOW()),
  (32, 0, 'common', '主要矿种', 'MASTER_MINERALS', 'MASTER_MINERALS', 'MASTER_MINERALS', 0, 3, 1, 0, NOW(), NOW()),
  (34, 0, 'common', '评审品目', 'REVIEW_CATEGORY', 'REVIEW_CATEGORY', 'REVIEW_CATEGORY', 0, 4, 1, 0, NOW(), NOW()),
  (1787384896661565442, 0, 'common', '申请事由', 'APPLY_REASON', 'APPLY_REASON', 'APPLY_REASON', 0, 5, 1, 0, NOW(), NOW()),

  -- 4.5 审查形式子项 (CENSOR_TYPE: 2 行)
  (29, 28, 'common', '会议审查', 'A01', 'A01', 'CENSOR_TYPE-A01', 1, 1, 1, 0, NOW(), NOW()),
  (2802, 28, 'common', '函审', 'A02', 'A02', 'CENSOR_TYPE-A02', 1, 2, 1, 0, NOW(), NOW()),

  -- 4.6 申报矿山建设规模子项 (MINE_SCALE: 10 行)
  (1777534261857419266, 30, 'common', '小型/露天', 'B03', 'B03', 'MINE_SCALE-B03', 1, 1, 1, 0, NOW(), NOW()),
  (31, 30, 'common', '中型/露天', 'B01', 'B01', 'MINE_SCALE-B01', 1, 2, 1, 0, NOW(), NOW()),
  (1752594205687320577, 30, 'common', '大型及以上/露天', 'B02', 'B02', 'MINE_SCALE-B02', 1, 3, 1, 0, NOW(), NOW()),
  (1777534357860843522, 30, 'common', '小型/井工', 'B04', 'B04', 'MINE_SCALE-B04', 1, 4, 1, 0, NOW(), NOW()),
  (1777534581882814465, 30, 'common', '中型/井工', 'B05', 'B05', 'MINE_SCALE-B05', 1, 5, 1, 0, NOW(), NOW()),
  (1777534627139354626, 30, 'common', '大型及以上/井工', 'B06', 'B06', 'MINE_SCALE-B06', 1, 6, 1, 0, NOW(), NOW()),
  (1777534787143663618, 30, 'common', '小型', 'B07', 'B07', 'MINE_SCALE-B07', 1, 7, 1, 0, NOW(), NOW()),
  (1777534819766960130, 30, 'common', '中型', 'B08', 'B08', 'MINE_SCALE-B08', 1, 8, 1, 0, NOW(), NOW()),
  (1777534850620260353, 30, 'common', '大型及以上', 'B09', 'B09', 'MINE_SCALE-B09', 1, 9, 1, 0, NOW(), NOW()),
  (1960616139477790721, 30, 'common', '其他', 'B10', 'B10', 'MINE_SCALE-B10', 1, 10, 1, 0, NOW(), NOW()),

  -- 4.7 主要矿种子项 (MASTER_MINERALS: 6 行)
  (33, 32, 'common', '煤矿', 'C01', 'C01', 'MASTER_MINERALS-C01', 1, 1, 1, 0, NOW(), NOW()),
  (1752594044705738753, 32, 'common', '金属', 'C02', 'C02', 'MASTER_MINERALS-C02', 1, 2, 1, 0, NOW(), NOW()),
  (1777533589338521602, 32, 'common', '非金属', 'C03', 'C03', 'MASTER_MINERALS-C03', 1, 3, 1, 0, NOW(), NOW()),
  (1777534019334373377, 32, 'common', '矿泉水', 'C04', 'C04', 'MASTER_MINERALS-C04', 1, 4, 1, 0, NOW(), NOW()),
  (1777533950753308674, 32, 'common', '地热', 'C05', 'C05', 'MASTER_MINERALS-C05', 1, 5, 1, 0, NOW(), NOW()),
  (1777534138448412673, 32, 'common', '煤层气', 'C06', 'C06', 'MASTER_MINERALS-C06', 1, 6, 1, 0, NOW(), NOW()),

  -- 4.8 评审品目子项 (REVIEW_CATEGORY: 9 行)
  (35, 34, 'common', '矿产资源储量报告评审', 'D01', 'D01', 'REVIEW_CATEGORY-D01', 1, 1, 1, 0, NOW(), NOW()),
  (36, 34, 'common', '开发利用方案审查', 'D02', 'D02', 'REVIEW_CATEGORY-D02', 1, 2, 1, 0, NOW(), NOW()),
  (37, 34, 'common', '非法采矿、破坏性采矿造成矿产资源破坏的价值鉴定', 'D03', 'D03', 'REVIEW_CATEGORY-D03', 1, 3, 1, 0, NOW(), NOW()),
  (38, 34, 'common', '压覆报告评审', 'D04', 'D04', 'REVIEW_CATEGORY-D04', 1, 4, 1, 0, NOW(), NOW()),
  (39, 34, 'common', '压覆查询', 'D05', 'D05', 'REVIEW_CATEGORY-D05', 1, 5, 1, 0, NOW(), NOW()),
  (40, 34, 'common', '储量统计质量监控', 'D06', 'D06', 'REVIEW_CATEGORY-D06', 1, 6, 1, 0, NOW(), NOW()),
  (41, 34, 'common', '其他', 'D07', 'D07', 'REVIEW_CATEGORY-D07', 1, 7, 1, 0, NOW(), NOW()),
  (1960615227459940353, 34, 'common', '勘查方案评审', 'D08', 'D08', 'REVIEW_CATEGORY-D08', 1, 8, 1, 0, NOW(), NOW()),
  (1960615434952159234, 34, 'common', '开采方案评审', 'D09', 'D09', 'REVIEW_CATEGORY-D09', 1, 9, 1, 0, NOW(), NOW()),

  -- 4.9 申请事由子项 (APPLY_REASON: 15 行，修正 E09 名称截断)
  (1788496555391123457, 1787384896661565442, 'common', '非法采矿鉴定', 'E01', 'E01', 'APPLY_REASON-E01', 1, 1, 1, 0, NOW(), NOW()),
  (1788496607752814593, 1787384896661565442, 'common', '开发利用方案审查', 'E03', 'E03', 'APPLY_REASON-E03', 1, 2, 1, 0, NOW(), NOW()),
  (1788496708948787202, 1787384896661565442, 'common', '涉及权益金出让收益处置', 'E04', 'E04', 'APPLY_REASON-E04', 1, 3, 1, 0, NOW(), NOW()),
  (1788496797494738945, 1787384896661565442, 'common', '涉及国家权益处置', 'E05', 'E05', 'APPLY_REASON-E05', 1, 4, 1, 0, NOW(), NOW()),
  (1788496891094827010, 1787384896661565442, 'common', '编制评审开发利用方案审查', 'E06', 'E06', 'APPLY_REASON-E06', 1, 5, 1, 0, NOW(), NOW()),
  (1788496975534555138, 1787384896661565442, 'common', '探矿权转采矿权', 'E07', 'E07', 'APPLY_REASON-E07', 1, 6, 1, 0, NOW(), NOW()),
  (1788497053598941186, 1787384896661565442, 'common', '采矿权变更矿种或范围', 'E08', 'E08', 'APPLY_REASON-E08', 1, 7, 1, 0, NOW(), NOW()),
  (1788497225095643138, 1787384896661565442, 'common', '非油气矿在采矿期间累计查明资源量发生重大变化', 'E09', 'E09', 'APPLY_REASON-E09', 1, 8, 1, 0, NOW(), NOW()),
  (1788497300035272705, 1787384896661565442, 'common', '建设项目压覆重要矿产', 'E10', 'E10', 'APPLY_REASON-E10', 1, 9, 1, 0, NOW(), NOW()),
  (1960615675721986050, 1787384896661565442, 'common', '首次申请', 'E11', 'E11', 'APPLY_REASON-E11', 1, 10, 1, 0, NOW(), NOW()),
  (1960615716855525377, 1787384896661565442, 'common', '延续申请', 'E12', 'E12', 'APPLY_REASON-E12', 1, 11, 1, 0, NOW(), NOW()),
  (1960615881481957377, 1787384896661565442, 'common', '变更申请（变更勘查区域、含合并或分立）', 'E13', 'E13', 'APPLY_REASON-E13', 1, 12, 1, 0, NOW(), NOW()),
  (1976566272178565122, 1787384896661565442, 'common', '变更开采方式', 'E14', 'E14', 'APPLY_REASON-E14', 1, 13, 1, 0, NOW(), NOW()),
  (1960615957138812930, 1787384896661565442, 'common', '勘查方案重大调整', 'E15', 'E15', 'APPLY_REASON-E15', 1, 14, 1, 0, NOW(), NOW()),
  (1988519337571954689, 1787384896661565442, 'common', '财政出资项目矿产资源储量管理', 'E16', 'E16', 'APPLY_REASON-E16', 1, 15, 1, 0, NOW(), NOW())
ON DUPLICATE KEY UPDATE
  `parent_id` = VALUES(`parent_id`),
  `type` = VALUES(`type`),
  `name` = VALUES(`name`),
  `code` = VALUES(`code`),
  `custom_code` = VALUES(`custom_code`),
  `path` = VALUES(`path`),
  `grade` = VALUES(`grade`),
  `sort_no` = VALUES(`sort_no`),
  `status` = VALUES(`status`),
  `del_flag` = VALUES(`del_flag`),
  `last_update_time` = NOW();

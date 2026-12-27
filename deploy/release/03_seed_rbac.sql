-- =========================================================================
-- 内蒙古自治区地调院矿产资源评审专家系统 — 03_seed_rbac.sql
-- 说明：内置 5 角色与基础管理员账号幂等初始化脚本（零硬编码生产明文密码）
-- 安全提示：
--   1. 本脚本严禁写入真实生产明文密码，admin 初始密码字段使用安全占位符。
--   2. 首次启动后端服务时，rbacService.initRbacDatabase() 会自检 RBAC 角色与菜单权限；
--      上线生产环境后请立即通过系统「用户管理」或环境变量/运维脚本重置管理员强密码。
-- =========================================================================
SET NAMES utf8mb4;

-- 1. 初始化 5 个内置系统角色 (admin / lxr / sck / pszx / zjgly)
INSERT INTO `sys_role` (`role_key`, `role_name`, `description`, `status`, `is_system`) VALUES
  ('admin', '超级管理员', '拥有系统全部功能与权限配置', 1, 1),
  ('lxr',   '立项人',     '负责项目申报与专家抽取申请', 1, 1),
  ('sck',   '审查科',     '负责专家抽取合规审查与审批', 1, 1),
  ('pszx',  '评审中心',   '负责专家抽取执行与项目补抽', 1, 1),
  ('zjgly', '专家管理员', '负责专家入库、信息变更与请假管理', 1, 1)
ON DUPLICATE KEY UPDATE
  `role_name` = VALUES(`role_name`),
  `description` = VALUES(`description`),
  `status` = VALUES(`status`),
  `is_system` = VALUES(`is_system`);

-- 2. 初始化基础管理员账号（使用不可登录占位符，首次部署请重置强密码）
INSERT IGNORE INTO `sys_user` (`username`, `password`, `real_name`, `department`, `phone`, `status`, `is_system`) VALUES
  ('admin', '<RESET_ADMIN_PASSWORD_HASH_ON_DEPLOY>', '超级管理员', '地调院数字化综合管理中心', '13800000000', 1, 1);

-- 3. 绑定 admin 账号与 admin 角色（幂等）
INSERT IGNORE INTO `sys_user_role` (`user_id`, `role_id`)
SELECT u.id, r.id
FROM `sys_user` u
INNER JOIN `sys_role` r ON r.role_key = 'admin'
WHERE u.username = 'admin';

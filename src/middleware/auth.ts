import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { errorResponse } from '../types'

export const JWT_SECRET = 'geology-expert-jwt-secret-2026'

export interface AuthenticatedUser {
  sub: string
  aud: string
  username: string
  userId?: number | string
  role: string
  roleId: string
  roleKey?: string
  realName: string
}

const ROLE_NAME_FALLBACK: Record<string, string> = {
  IdentityRole_Admin: '超级管理员',
  IdentityRole_33: '立项人',
  IdentityRole_34: '审查科',
  IdentityRole_35: '评审中心',
  IdentityRole_36: '专家管理员'
}

/**
 * 从请求头（Bearer Token 或 identityRole）非阻塞解析当前操作人信息，供无需强制 401 拦截的路由记录审计日志使用
 */
export const resolveRequestUser = (req: Request): { id: string; name: string; username: string } => {
  if (req.user) {
    return {
      id: String(req.user.userId || req.user.sub || '1'),
      name: req.user.realName || req.user.role || req.user.username || '立项人',
      username: req.user.username || 'lxr'
    }
  }

  const authHeader = req.headers['authorization']
  const token = authHeader && authHeader.split(' ')[1]
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as AuthenticatedUser
      return {
        id: String(decoded.userId || decoded.sub || '1'),
        name: decoded.realName || decoded.role || decoded.username || '立项人',
        username: decoded.username || 'lxr'
      }
    } catch {
      // Token 无效时降级读取 identityRole 请求头
    }
  }

  const identityRole = String(req.headers['identityrole'] || 'IdentityRole_33')
  return {
    id: identityRole,
    name: ROLE_NAME_FALLBACK[identityRole] || '立项人',
    username: identityRole
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser
    }
  }
}

export const authenticateToken = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization']
  const token = authHeader && authHeader.split(' ')[1]

  if (!token) {
    res.status(401).json(errorResponse('未提供有效身份凭证 (Token 缺失)', 401))
    return
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      res.status(401).json(errorResponse('身份凭证已过期或无效，请重新登录', 401))
      return
    }
    req.user = decoded as AuthenticatedUser
    next()
  })
}

export interface ResolvedRole {
  roleKey: string
  roleId: string
  isAdmin: boolean
  isSck: boolean
  isPszx: boolean
}

/**
 * 从请求头（req.user / Bearer Token / identityRole）解析当前角色信息，供列表过滤与审批节点鉴权复用
 */
export const resolveRequestRole = (req: Request): ResolvedRole => {
  let currentRoleKey = ''
  let currentRoleId = ''

  if (req.user) {
    currentRoleKey = req.user.roleKey || ''
    currentRoleId = req.user.roleId || ''
  } else {
    const authHeader = req.headers['authorization']
    const token = authHeader && authHeader.split(' ')[1]
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as AuthenticatedUser
        req.user = decoded
        currentRoleKey = decoded.roleKey || ''
        currentRoleId = decoded.roleId || ''
      } catch {
        // Token 无效或过期
      }
    }
  }

  if (!currentRoleId) {
    currentRoleId = String(req.headers['identityrole'] || '')
    if (currentRoleId === 'IdentityRole_Admin') currentRoleKey = 'admin'
    else if (currentRoleId === 'IdentityRole_33') currentRoleKey = 'lxr'
    else if (currentRoleId === 'IdentityRole_34') currentRoleKey = 'sck'
    else if (currentRoleId === 'IdentityRole_35') currentRoleKey = 'pszx'
    else if (currentRoleId === 'IdentityRole_36') currentRoleKey = 'zjgly'
  }

  const isAdmin = currentRoleKey === 'admin' || currentRoleId === 'IdentityRole_Admin'
  const isSck = currentRoleKey === 'sck' || currentRoleId === 'IdentityRole_34'
  const isPszx = currentRoleKey === 'pszx' || currentRoleId === 'IdentityRole_35'

  return {
    roleKey: currentRoleKey,
    roleId: currentRoleId,
    isAdmin,
    isSck,
    isPszx
  }
}

/**
 * 校验当前登录用户是否具备指定角色 (RBAC 核心拦截)。
 * 支持传入 roleKey（如 'admin', 'lxr', 'sck', 'pszx', 'zjgly'）或 roleId（如 'IdentityRole_34'）。
 * 超级管理员 (admin / IdentityRole_Admin) 拥有最高权限自动放行。
 * 权限不满足时返回 HTTP 403 Forbidden。
 */
export const requireRoles = (...allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const { roleKey: currentRoleKey, roleId: currentRoleId, isAdmin } = resolveRequestRole(req)

    // 超级管理员全权放行
    if (isAdmin) {
      return next()
    }

    // 检查是否匹配允许的角色标识或 ID
    const hasPermission = allowedRoles.some(role => {
      return role === currentRoleKey || role === currentRoleId
    })

    if (!hasPermission) {
      return res.status(403).json(
        errorResponse(`权限不足：当前角色（${req.user?.role || currentRoleKey || currentRoleId || '游客'}）无权调用此写接口`, 403)
      )
    }

    next()
  }
}


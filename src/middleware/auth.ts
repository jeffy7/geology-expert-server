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


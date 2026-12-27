import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import path from 'path'
import fs from 'fs'
import { testDbConnection, pool } from './config/db'
import authRoutes from './routes/auth'
import projectRoutes from './routes/project'
import expertRoutes from './routes/expert'
import expertSystemRoutes from './routes/expertSystem'
import extractRuleRoutes from './routes/extractRule'
import dictToolsRoutes from './routes/dictTools'
import expertNoticeRoutes from './routes/expertNotice'
import systemRoutes from './routes/system'
import { initRbacDatabase } from './services/rbacService'
import { initVoiceRecordingSchema } from './services/voiceSchemaBootstrap'
import { initCoreExtractSchema } from './services/extractSchemaBootstrap'
import { syncLeaveStates } from './services/extractService'
import { successResponse, errorResponse } from './types'
import { voiceConfig } from './services/voiceConfig'
import { voiceBoxService } from './services/voiceBox'
import { ttsService } from './services/tts'

dotenv.config()

const app = express()
const PORT = Number(process.env.PORT) || 8080

// 中间件配置
app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// 静态文件目录 (支持上传文件本地访问与下载)
const uploadDir = path.join(__dirname, '../uploads')
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true })
}
app.use('/uploads', express.static(uploadDir))
app.use(express.static(path.join(uploadDir, 'audio'))) // 支持盒子直接从根路径或 /uploads/audio 访问生成的音频文件

// 静态资源与硬件调试控制台
const publicDir = path.join(__dirname, '../public')
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true })
}
app.use('/public', express.static(publicDir))
app.use(express.static(publicDir))

// 统一日志记录
app.use((req, _res, next) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`)
  next()
})

// 健康检查
app.get('/etbApi/health', (_req, res) => {
  res.json(successResponse({
    status: 'UP',
    version: '1.0.0',
    system: '内蒙古自治区地调院矿产专家抽取复刻系统',
    voiceChannel: voiceConfig.channel,
    voiceBoxConnected: voiceBoxService.getStatus().handshaked,
    timestamp: new Date().toISOString()
  }, '系统服务运行正常'))
})

// 路由挂载 (统一收敛至 /etbApi/ 前缀，原生 HAR 契约 1:1 对齐)
app.use('/etbApi/etbuser', authRoutes)
app.use('/etbApi/expert-system', expertSystemRoutes)
app.use('/etbApi/expert-system', extractRuleRoutes)
app.use('/etbApi/expert-system', dictToolsRoutes)
app.use('/etbApi/expert-system/expert-notice', expertNoticeRoutes)
app.use('/etbApi/brace', extractRuleRoutes)
app.use('/etbApi/brace', dictToolsRoutes)
app.use('/etbApi/iot', dictToolsRoutes)
app.use('/etbApi/project', projectRoutes)
app.use('/etbApi/expert', expertRoutes)
app.use('/etbApi/expert-notice', expertNoticeRoutes)
app.use('/etbApi/system', systemRoutes)

// 404 处理
app.use((req, res) => {
  res.status(404).json(errorResponse(`API 接口不存在: ${req.method} ${req.url}`, 404))
})

// 全局异常捕获中间件
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err)
  res.status(500).json(errorResponse(err.message || '内部服务处理异常', 500))
})

let leaveSyncTimer: NodeJS.Timeout | null = null

const server = app.listen(PORT, '0.0.0.0', async () => {
  await testDbConnection()
  await initRbacDatabase()
  await initVoiceRecordingSchema()
  await initCoreExtractSchema()
  await syncLeaveStates()
  leaveSyncTimer = setInterval(() => {
    void syncLeaveStates()
  }, 10 * 60 * 1000)
  leaveSyncTimer.unref()
  await ttsService.ensureDefaultNoticeAudio()
  if (voiceConfig.voiceBox.enabled) {
    voiceBoxService.start()
  }
  console.log(`=======================================================`)
  console.log(` 🚀 地调院专家系统后端单体服务已成功启动！`)
  console.log(` 📡 监听端口: http://127.0.0.1:${PORT}`)
  console.log(` 🔑 统一API根路径: http://127.0.0.1:${PORT}/etbApi`)
  console.log(` 🩺 服务自检: http://127.0.0.1:${PORT}/etbApi/health`)
  console.log(`=======================================================`)
})

const shutdown = async (signal: string) => {
  console.log(`\n[Server] 收到 ${signal} 信号，正在优雅关闭服务...`)
  if (leaveSyncTimer) {
    clearInterval(leaveSyncTimer)
    leaveSyncTimer = null
  }
  voiceBoxService.stop()
  server.close(async () => {
    try {
      await pool.end()
    } catch {}
    process.exit(0)
  })
  setTimeout(() => process.exit(0), 1500).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

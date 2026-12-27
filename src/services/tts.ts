import { execFile } from 'child_process'
import util from 'util'
import path from 'path'
import fs from 'fs'
import os from 'os'
import crypto from 'crypto'

const execFilePromise = util.promisify(execFile)

export interface TtsResult {
  success: boolean
  filePath: string
  fileName: string
  md5: string
  isFallback?: boolean
  message: string
}

export function buildNoticeAudioRelPath(callId: string, now: Date = new Date()): string {
  const year = String(now.getFullYear())
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const safeCallId = String(callId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_')
  return `${year}/${month}/notice_${safeCallId}.wav`
}

/**
 * 校验并解析 uploads/audio 内的安全绝对路径，严格防止路径穿越
 */
export function resolveSafeAudioPath(audioDir: string, requestedRelPath: string): string | null {
  const raw = String(requestedRelPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!raw || raw.includes('\0')) return null
  const resolvedBase = path.resolve(audioDir)
  const resolvedTarget = path.resolve(resolvedBase, raw)
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null
  }
  return resolvedTarget
}

export class TtsService {
  private outputDir: string

  constructor() {
    this.outputDir = path.join(process.cwd(), 'uploads/audio')
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true })
    }
  }

  public getAudioDir(): string {
    return this.outputDir
  }

  public buildNoticeAudioRelPath(callId: string, now: Date = new Date()): string {
    return buildNoticeAudioRelPath(callId, now)
  }

  /**
   * 模板变量渲染器：将 {{variable}} 替换为真实业务值
   */
  public renderTemplate(template: string, params: Record<string, any>): string {
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
      return params[key] !== undefined ? String(params[key]) : `{{${key}}}`
    })
  }

  /**
   * 规范化 WAV 文件为标准 44 字节头 PCM WAV（移除 macOS say 生成的 FLLR 等扩展块，确保硬件语音盒子可直接解码播音）
   */
  private normalizeCanonicalPcmWav(filePath: string) {
    try {
      const buf = fs.readFileSync(filePath)
      if (buf.length < 44 || buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WAVE') {
        return
      }
      let offset = 12
      let fmtChunk: Buffer | null = null
      let dataChunk: Buffer | null = null
      while (offset + 8 <= buf.length) {
        const chunkId = buf.subarray(offset, offset + 4).toString('ascii')
        const chunkSize = buf.readUInt32LE(offset + 4)
        const payloadStart = offset + 8
        const payloadEnd = Math.min(buf.length, payloadStart + chunkSize)
        if (chunkId === 'fmt ') {
          fmtChunk = buf.subarray(payloadStart, Math.min(payloadEnd, payloadStart + 16))
        } else if (chunkId === 'data') {
          dataChunk = buf.subarray(payloadStart, payloadEnd)
        }
        offset = payloadStart + chunkSize + (chunkSize % 2)
      }
      if (!fmtChunk || fmtChunk.length < 16 || !dataChunk) return
      // 若本身已是标准 44 字节头则跳过
      if (buf.subarray(36, 40).toString('ascii') === 'data' && buf.length === 44 + dataChunk.length) {
        return
      }
      const header = Buffer.alloc(44)
      header.write('RIFF', 0, 4, 'ascii')
      header.writeUInt32LE(36 + dataChunk.length, 4)
      header.write('WAVE', 8, 4, 'ascii')
      header.write('fmt ', 12, 4, 'ascii')
      header.writeUInt32LE(16, 16)
      fmtChunk.copy(header, 20, 0, 16)
      header.write('data', 36, 4, 'ascii')
      header.writeUInt32LE(dataChunk.length, 40)
      fs.writeFileSync(filePath, Buffer.concat([header, dataChunk]))
    } catch (e: any) {
      console.warn('[TTS] 规范化 WAV 头异常（保留原文件）:', e.message)
    }
  }

  /**
   * 启动自检：确保兜底标准播报音频 uploads/audio/expert_notice.wav 存在且为标准 44 字节头 WAV
   */
  public async ensureDefaultNoticeAudio(): Promise<TtsResult> {
    const defaultName = 'expert_notice.wav'
    const defaultPath = path.join(this.outputDir, defaultName)
    if (fs.existsSync(defaultPath) && fs.statSync(defaultPath).size > 1000) {
      this.normalizeCanonicalPcmWav(defaultPath)
      const md5 = crypto.createHash('md5').update(fs.readFileSync(defaultPath)).digest('hex')
      return {
        success: true,
        filePath: defaultPath,
        fileName: defaultName,
        md5,
        message: '兜底通知音频已就绪'
      }
    }
    const defaultText = '尊敬的评审专家您好，内蒙古自治区地质调查研究院邀请您参加矿产资源储量项目评审。同意参加请按1，放弃请按0。'
    const res = await this.generateVoice(defaultText, defaultName)
    if (res.success) {
      console.log(`[TTS] ✅ 已自动生成兜底通知音频: ${defaultPath} (md5=${res.md5})`)
    } else {
      console.warn(`[TTS] ⚠️ 无法自动生成兜底音频 (${res.message})，请手动放置 8kHz WAV 至 uploads/audio/expert_notice.wav`)
    }
    return res
  }

  /**
   * 纯离线中文语音合成 (TTS) -> 标准 8kHz 16-bit 单声道 PCM WAV
   * - macOS 优先使用原生 /usr/bin/say --file-format=WAVE --data-format=LEI16@8000（无需 ffmpeg）
   * - macOS 备选使用 say + 内置 /usr/bin/afconvert
   * - Linux 使用 ekho + ffmpeg (如可用)
   */
  public async generateVoice(text: string, customFileName?: string): Promise<TtsResult> {
    const rawRelName = String(customFileName || `voice-${Date.now()}.wav`).replace(/\\/g, '/').replace(/^\/+/, '').trim()
    const finalWavPath = resolveSafeAudioPath(this.outputDir, rawRelName)
    if (!finalWavPath) {
      return {
        success: false,
        filePath: '',
        fileName: rawRelName,
        md5: '',
        isFallback: true,
        message: '非法音频保存路径'
      }
    }
    const safeFileName = path.relative(this.outputDir, finalWavPath).replace(/\\/g, '/')
    const targetDir = path.dirname(finalWavPath)
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true })
    }
    const platform = os.platform()
    const safeText = String(text || '').replace(/[\r\n\t\0]/g, ' ').trim()

    if (!safeText) {
      return {
        success: false,
        filePath: finalWavPath,
        fileName: safeFileName,
        md5: '',
        isFallback: true,
        message: 'TTS 文本为空'
      }
    }

    let tempFile = ''
    const tempOutWav = path.join(targetDir, `.${path.basename(finalWavPath)}.${Date.now()}.tmp.wav`)
    try {
      if (platform === 'darwin') {
        try {
          // 方案 1：macOS 原生直出 8kHz 16bit 单声道标准 WAV（零外部依赖，先写临时文件再原子替换）
          await execFilePromise(
            'say',
            ['-v', 'Tingting', '--file-format=WAVE', '--data-format=LEI16@8000', '-o', tempOutWav, safeText],
            { timeout: 20000 }
          )
        } catch {
          // 方案 2：先生成 AIFF 再用系统自带 afconvert 转 8kHz 单声道 WAV
          tempFile = path.join(os.tmpdir(), `tts-${Date.now()}-${Math.floor(Math.random() * 1000)}.aiff`)
          await execFilePromise('say', ['-v', 'Tingting', '-o', tempFile, safeText], { timeout: 20000 })
          try {
            await execFilePromise('afconvert', ['-f', 'WAVE', '-d', 'LEI16@8000', '-c', '1', tempFile, tempOutWav], { timeout: 20000 })
          } catch {
            await execFilePromise('ffmpeg', ['-y', '-i', tempFile, '-ar', '8000', '-ac', '1', '-acodec', 'pcm_s16le', tempOutWav], { timeout: 20000 })
          }
        }
      } else {
        tempFile = path.join(os.tmpdir(), `tts-${Date.now()}-${Math.floor(Math.random() * 1000)}.wav`)
        await execFilePromise('ekho', ['-v', 'Mandarin', '-o', tempFile, safeText], { timeout: 20000 })
        try {
          await execFilePromise('ffmpeg', ['-y', '-i', tempFile, '-ar', '8000', '-ac', '1', '-acodec', 'pcm_s16le', tempOutWav], { timeout: 20000 })
        } catch {
          fs.copyFileSync(tempFile, tempOutWav)
        }
      }

      if (tempFile && fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile)
      }

      if (!fs.existsSync(tempOutWav) || fs.statSync(tempOutWav).size === 0) {
        throw new Error('合成输出音频文件为空')
      }

      // 剥离 macOS FLLR 等非标准块，输出标准 44 字节 RIFF/WAVE 头后再原子落盘
      this.normalizeCanonicalPcmWav(tempOutWav)
      fs.renameSync(tempOutWav, finalWavPath)

      const md5 = crypto.createHash('md5').update(fs.readFileSync(finalWavPath)).digest('hex')
      return {
        success: true,
        filePath: finalWavPath,
        fileName: safeFileName,
        md5,
        message: platform === 'darwin' ? 'macOS 原生离线 8kHz WAV 语音合成成功' : 'Linux ekho 离线语音合成成功'
      }
    } catch (err: any) {
      if (tempFile && fs.existsSync(tempFile)) {
        try { fs.unlinkSync(tempFile) } catch {}
      }
      if (fs.existsSync(tempOutWav)) {
        try { fs.unlinkSync(tempOutWav) } catch {}
      }
      console.warn('[TTS] 离线生成异常，启用兜底音频:', err.message)
      return {
        success: false,
        filePath: finalWavPath,
        fileName: safeFileName,
        md5: '',
        isFallback: true,
        message: `TTS 引擎执行异常: ${err.message}`
      }
    }
  }
}

export const ttsService = new TtsService()

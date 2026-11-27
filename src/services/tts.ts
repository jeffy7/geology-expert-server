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

export class TtsService {
  private outputDir: string
  private recordingDir: string

  constructor() {
    this.outputDir = path.join(process.cwd(), 'uploads/audio')
    this.recordingDir = path.join(process.cwd(), 'uploads/recordings')
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true })
    }
    if (!fs.existsSync(this.recordingDir)) {
      fs.mkdirSync(this.recordingDir, { recursive: true })
    }
  }

  public getAudioDir(): string {
    return this.outputDir
  }

  public getRecordingDir(): string {
    return this.recordingDir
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
   * 启动自检：确保兜底标准播报音频 uploads/audio/expert_notice.wav 存在
   */
  public async ensureDefaultNoticeAudio(): Promise<TtsResult> {
    const defaultName = 'expert_notice.wav'
    const defaultPath = path.join(this.outputDir, defaultName)
    if (fs.existsSync(defaultPath) && fs.statSync(defaultPath).size > 1000) {
      const md5 = crypto.createHash('md5').update(fs.readFileSync(defaultPath)).digest('hex')
      return {
        success: true,
        filePath: defaultPath,
        fileName: defaultName,
        md5,
        message: '兜底通知音频已就绪'
      }
    }
    const defaultText = '尊敬的评审专家您好，内蒙古自治区地质调查研究院邀请您参加矿产资源储量项目评审。同意参加请按1，放弃请按2或0。'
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
    const safeFileName = path.basename(customFileName || `voice-${Date.now()}.wav`)
    const finalWavPath = path.join(this.outputDir, safeFileName)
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
    try {
      if (platform === 'darwin') {
        try {
          // 方案 1：macOS 原生直出 8kHz 16bit 单声道标准 WAV（零外部依赖）
          await execFilePromise(
            'say',
            ['-v', 'Tingting', '--file-format=WAVE', '--data-format=LEI16@8000', '-o', finalWavPath, safeText],
            { timeout: 20000 }
          )
        } catch {
          // 方案 2：先生成 AIFF 再用系统自带 afconvert 转 8kHz 单声道 WAV
          tempFile = path.join(os.tmpdir(), `tts-${Date.now()}-${Math.floor(Math.random() * 1000)}.aiff`)
          await execFilePromise('say', ['-v', 'Tingting', '-o', tempFile, safeText], { timeout: 20000 })
          try {
            await execFilePromise('afconvert', ['-f', 'WAVE', '-d', 'LEI16@8000', '-c', '1', tempFile, finalWavPath], { timeout: 20000 })
          } catch {
            await execFilePromise('ffmpeg', ['-y', '-i', tempFile, '-ar', '8000', '-ac', '1', '-acodec', 'pcm_s16le', finalWavPath], { timeout: 20000 })
          }
        }
      } else {
        tempFile = path.join(os.tmpdir(), `tts-${Date.now()}-${Math.floor(Math.random() * 1000)}.wav`)
        await execFilePromise('ekho', ['-v', 'Mandarin', '-o', tempFile, safeText], { timeout: 20000 })
        try {
          await execFilePromise('ffmpeg', ['-y', '-i', tempFile, '-ar', '8000', '-ac', '1', '-acodec', 'pcm_s16le', finalWavPath], { timeout: 20000 })
        } catch {
          fs.copyFileSync(tempFile, finalWavPath)
        }
      }

      if (tempFile && fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile)
      }

      if (!fs.existsSync(finalWavPath) || fs.statSync(finalWavPath).size === 0) {
        throw new Error('合成输出音频文件为空')
      }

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

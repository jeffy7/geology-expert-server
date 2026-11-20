import { exec } from 'child_process'
import util from 'util'
import path from 'path'
import fs from 'fs'
import os from 'os'
import crypto from 'crypto'

const execPromise = util.promisify(exec)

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

  constructor() {
    this.outputDir = path.join(process.cwd(), 'uploads/audio')
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true })
    }
  }

  /**
   * 模板变量渲染器：将 {{variable}} 替换为真实业务值
   * 对齐原系统 SimpleDeviceService.replacePlaceholders
   */
  public renderTemplate(template: string, params: Record<string, any>): string {
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
      return params[key] !== undefined ? String(params[key]) : `{{${key}}}`
    })
  }

  /**
   * 纯离线中文语音合成 (TTS)
   * Mac 本地自适应: 系统原生 say (Tingting) + ffmpeg 8000Hz 16-bit PCM 单声道
   * Linux 生产环境: 原生开源 ekho
   */
  public async generateVoice(text: string, customFileName?: string): Promise<TtsResult> {
    const filename = customFileName || `voice-${Date.now()}.wav`
    const finalWavPath = path.join(this.outputDir, filename)
    const platform = os.platform()

    try {
      if (platform === 'darwin') {
        // macOS: 原生离线语音
        const tempAiff = path.join(os.tmpdir(), `tts-${Date.now()}.aiff`)
        // 使用 macOS 内置 Tingting 中文发音人
        await execPromise(`say -v "Tingting" "${text.replace(/"/g, '\\"')}" -o "${tempAiff}"`)
        
        // 用 ffmpeg 转成硬件语音盒子标准的 8000Hz 16-bit PCM 单声道 WAV
        try {
          await execPromise(`ffmpeg -y -i "${tempAiff}" -ar 8000 -ac 1 -acodec pcm_s16le "${finalWavPath}"`)
          if (fs.existsSync(tempAiff)) fs.unlinkSync(tempAiff)
        } catch {
          fs.copyFileSync(tempAiff, finalWavPath)
          if (fs.existsSync(tempAiff)) fs.unlinkSync(tempAiff)
        }

        const md5 = crypto.createHash('md5').update(fs.readFileSync(finalWavPath)).digest('hex')
        return {
          success: true,
          filePath: finalWavPath,
          fileName: filename,
          md5,
          message: 'macOS 原生离线语音合成成功'
        }
      } else {
        // Linux: 原生开源 ekho 离线引擎
        const tempWav = path.join(os.tmpdir(), `tts-${Date.now()}.wav`)
        await execPromise(`ekho -v Mandarin "${text.replace(/"/g, '\\"')}" -o "${tempWav}"`)

        try {
          await execPromise(`ffmpeg -y -i "${tempWav}" -ar 8000 -ac 1 -acodec pcm_s16le "${finalWavPath}"`)
          if (fs.existsSync(tempWav)) fs.unlinkSync(tempWav)
        } catch {
          fs.copyFileSync(tempWav, finalWavPath)
          if (fs.existsSync(tempWav)) fs.unlinkSync(tempWav)
        }

        const md5 = crypto.createHash('md5').update(fs.readFileSync(finalWavPath)).digest('hex')
        return {
          success: true,
          filePath: finalWavPath,
          fileName: filename,
          md5,
          message: 'Linux ekho 离线语音合成成功'
        }
      }
    } catch (err: any) {
      console.warn('[TTS] 离线生成异常，启用兜底音频:', err.message)
      return {
        success: false,
        filePath: finalWavPath,
        fileName: filename,
        md5: '4424b72e4797d8cd5b14b95cc6614193',
        isFallback: true,
        message: `TTS 引擎执行异常: ${err.message}`
      }
    }
  }
}

export const ttsService = new TtsService()


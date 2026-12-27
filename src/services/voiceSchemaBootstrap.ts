import { pool } from '../config/db'
import type { RowDataPacket } from 'mysql2'

async function ensureColumn(tableName: string, columnName: string, columnDef: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  )
  if (!rows || rows.length === 0) {
    await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`)
    console.log(`[VoiceSchema] 已幂等补列: ${tableName}.${columnName}`)
  }
}

/**
 * 幂等初始化语音外呼、通话录音与按键联动短信所需的表与列（仅增量，零破坏性）
 */
export async function initVoiceRecordingSchema() {
  try {
    // 1. 补齐 notice_expert_callback 语音播报、双向通话录音与联动短信字段
    await ensureColumn('notice_expert_callback', 'notice_audio_file', "VARCHAR(255) DEFAULT NULL COMMENT '本次播报语音文件名'")
    await ensureColumn('notice_expert_callback', 'notice_audio_url', "VARCHAR(500) DEFAULT NULL COMMENT '本次播报语音访问URL'")
    await ensureColumn('notice_expert_callback', 'notice_audio_md5', "VARCHAR(64) DEFAULT NULL COMMENT '本次播报语音文件MD5'")
    await ensureColumn('notice_expert_callback', 'notice_speech_text', "TEXT DEFAULT NULL COMMENT '本次播报语音原文'")
    await ensureColumn('notice_expert_callback', 'record_file_name', "VARCHAR(255) DEFAULT NULL COMMENT '通话录音文件名'")
    await ensureColumn('notice_expert_callback', 'record_file_url', "VARCHAR(500) DEFAULT NULL COMMENT '通话录音播放URL'")
    await ensureColumn('notice_expert_callback', 'record_duration', "INT DEFAULT 0 COMMENT '通话录音时长(秒)'")
    await ensureColumn('notice_expert_callback', 'record_state', "INT DEFAULT 0 COMMENT '录音状态: 0无 1录音中 2已归档 3上传失败'")
    await ensureColumn('notice_expert_callback', 'sms_notice_state', "INT DEFAULT 0 COMMENT '按键联动确认短信状态: 0未发 1已发 2失败'")
    await ensureColumn('notice_expert_callback', 'sms_notice_content', "TEXT DEFAULT NULL COMMENT '按键联动确认短信内容'")

    // 2. 幂等确保 bulk_sms / bulk_sms_detail 存在，便于联动确认短信归档留痕
    await pool.query(`
      CREATE TABLE IF NOT EXISTS bulk_sms (
        id BIGINT PRIMARY KEY,
        content TEXT,
        insert_person_id BIGINT DEFAULT NULL,
        insert_person_name VARCHAR(128) DEFAULT NULL,
        insert_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        del_flag TINYINT DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS bulk_sms_detail (
        id BIGINT PRIMARY KEY,
        bulk_sms_id BIGINT NOT NULL,
        phone VARCHAR(32) DEFAULT NULL,
        name VARCHAR(128) DEFAULT NULL,
        status INT DEFAULT 1,
        send_date_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        call_back TEXT DEFAULT NULL,
        insert_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        del_flag TINYINT DEFAULT 0,
        INDEX idx_bulk_sms_id (bulk_sms_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `)
  } catch (err: any) {
    console.warn('[VoiceSchema] 语音/录音表结构自检异常:', err.message)
  }
}

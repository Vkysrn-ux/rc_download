import crypto from "crypto"
import { dbQuery } from "@/lib/server/db"
import { randomOtp6, sha256Hex } from "@/lib/server/security"
import { sendText } from "@/lib/server/whatsapp/zingchat"

/**
 * WhatsApp codes (Evolution, the RC number) for sign-up and password-free login.
 * Sign-up: the code must be entered before the account (and its welcome bonus) is created, which stops
 * sign-ups with made-up numbers. Login: the code replaces the password.
 * Codes are keyed "signup:<phone>" or "login:<user id>".
 */

const CODE_TTL_MS = 10 * 60 * 1000
const RESEND_GAP_MS = 45 * 1000
const MAX_SENDS_PER_HOUR = 5
const MAX_ATTEMPTS = 5

/** "+91XXXXXXXXXX" for a real-looking mobile, else null. Indian numbers must be 10 digits starting 6–9. */
export function normalizeSignupPhone(raw: string): string | null {
  const trimmed = raw.trim()
  let digits = trimmed.replace(/\D/g, "")
  if (!trimmed.startsWith("+")) {
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1)
    if (digits.length === 10) digits = `91${digits}`
  }
  if (digits.startsWith("91")) {
    const local = digits.slice(2)
    if (!/^[6-9]\d{9}$/.test(local)) return null
    if (/(\d)\1{5,}/.test(local)) return null // 9999998888
    if (/^(\d{1,5})\1+$/.test(local)) return null // 3636363636
    if (new Set(local).size <= 2) return null // 6666644448, 5555566663
    return `+91${local}`
  }
  if (digits.length < 8 || digits.length > 15) return null
  return `+${digits}`
}

let ensured = false
async function ensureTable() {
  if (ensured) return
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS wa_otps (
      otp_key VARCHAR(64) PRIMARY KEY,
      code_hash CHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      last_sent_at DATETIME NOT NULL,
      window_start DATETIME NOT NULL,
      sends_in_window INT NOT NULL DEFAULT 0
    )
  `)
  ensured = true
}

type Row = { expires_at: Date; attempts: number; last_sent_at: Date; window_start: Date; sends_in_window: number; code_hash: string }

async function getRow(key: string): Promise<Row | null> {
  const rows = await dbQuery<Row>("SELECT * FROM wa_otps WHERE otp_key = ?", [key])
  return rows[0] || null
}

const ipSends = new Map<string, number[]>()
function ipAllowed(ip: string) {
  const now = Date.now()
  const list = (ipSends.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000)
  if (list.length >= 10) return false
  list.push(now)
  ipSends.set(ip, list)
  return true
}

export type OtpPurpose = "signup" | "login"

const MESSAGES: Record<OtpPurpose, (otp: string) => string> = {
  signup: (otp) => `Your Docs360 sign-up code is: *${otp}*\n\nThis code expires in 10 minutes.\nDo not share this code with anyone.`,
  login: (otp) => `Your Docs360 login code is: *${otp}*\n\nThis code expires in 10 minutes.\nDo not share this code with anyone.`,
}

/** Sends a code to `phone`. `key` identifies what it is for, e.g. "signup:+91…" or "login:<user id>". */
export async function sendWaOtp(
  purpose: OtpPurpose,
  key: string,
  phone: string,
  ip: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  await ensureTable()
  const now = Date.now()
  const row = await getRow(key)
  if (row && now - new Date(row.last_sent_at).getTime() < RESEND_GAP_MS) {
    return { ok: false, error: "Please wait a few seconds before asking for another code.", status: 429 }
  }
  const windowFresh = !row || now - new Date(row.window_start).getTime() > 60 * 60 * 1000
  if (!windowFresh && row!.sends_in_window >= MAX_SENDS_PER_HOUR) {
    return { ok: false, error: "Too many codes requested for this number. Try again in an hour.", status: 429 }
  }
  if (!ipAllowed(ip)) return { ok: false, error: "Too many codes requested. Try again later.", status: 429 }

  const otp = randomOtp6()
  try {
    await sendText(phone, MESSAGES[purpose](otp))
  } catch (err: any) {
    console.error(`[wa-otp] ${purpose} send failed:`, err?.message || err)
    return { ok: false, error: "Could not send a code to this number on WhatsApp. Please use a WhatsApp number.", status: 400 }
  }

  // All times are written as JS Dates so mysql2 converts them the same way when they are read back.
  const sentAt = new Date(now)
  await dbQuery(
    `INSERT INTO wa_otps (otp_key, code_hash, expires_at, attempts, last_sent_at, window_start, sends_in_window)
     VALUES (?, ?, ?, 0, ?, ?, 1)
     ON DUPLICATE KEY UPDATE code_hash = VALUES(code_hash), expires_at = VALUES(expires_at), attempts = 0,
       last_sent_at = VALUES(last_sent_at),
       window_start = IF(?, VALUES(window_start), window_start),
       sends_in_window = IF(?, 1, sends_in_window + 1)`,
    [key, sha256Hex(otp), new Date(now + CODE_TTL_MS), sentAt, sentAt, windowFresh ? 1 : 0, windowFresh ? 1 : 0],
  )
  console.log(`[wa-otp] ${purpose} code sent to ${phone.slice(0, 5)}…${phone.slice(-3)}`)
  return { ok: true }
}

/** Checks the code; on success it is used up. */
export async function verifyWaOtp(key: string, otp: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureTable()
  const row = await getRow(key)
  if (!row) return { ok: false, error: "Please request a WhatsApp code first." }
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many wrong codes. Request a new code." }
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, error: "The code has expired. Request a new code." }
  const good = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256Hex(otp.trim())))
  if (!good) {
    await dbQuery("UPDATE wa_otps SET attempts = attempts + 1 WHERE otp_key = ?", [key])
    return { ok: false, error: "Wrong code. Please check WhatsApp and try again." }
  }
  await dbQuery("DELETE FROM wa_otps WHERE otp_key = ?", [key])
  return { ok: true }
}

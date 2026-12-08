import crypto from "crypto"
import type mysql from "mysql2/promise"
import { dbQuery, dbTransaction } from "@/lib/server/db"
import { randomOtp6, sha256Hex } from "@/lib/server/security"
import { ensureOfferTables } from "@/lib/server/offers"

/**
 * A guest who paid but whose order failed can register (₹30 welcome bonus as usual) and move the paid amount
 * into their wallet instead of waiting for a gateway refund. Signup doesn't verify the mobile number, so the
 * money moves only after a WhatsApp OTP sent to that number — otherwise anyone could register with a stranger's
 * number and take their refund.
 */

const OTP_MINUTES = 10
const MAX_OTPS_PER_HOUR = 3
const MAX_ATTEMPTS = 5

export function last10(phone: string | null | undefined) {
  const digits = (phone || "").replace(/\D/g, "")
  return digits.length >= 10 ? digits.slice(-10) : ""
}

type GuestOrder = { id: string; amount: string | number; description: string; created_at: string }

// Paid guest orders that were never delivered and not yet refunded: flagged "due" by the 2h reconciler,
// or already reported as failed (failure_alert_at) before the 2h mark.
const CLAIMABLE_WHERE = `user_id IS NULL AND type = 'download' AND status = 'completed' AND delivered_at IS NULL
  AND (refund_status = 'due' OR (refund_status = 'none' AND failure_alert_at IS NOT NULL))
  AND description LIKE ?`

async function exec(conn: mysql.PoolConnection | null, sql: string, params: any[]) {
  if (conn) return (await conn.query(sql, params))[0] as any[]
  return dbQuery<any>(sql, params)
}

async function findClaimable(phone10: string, conn: mysql.PoolConnection | null = null, lock = false): Promise<GuestOrder[]> {
  if (!phone10) return []
  return (await exec(
    conn,
    `SELECT id, amount, description, created_at FROM transactions WHERE ${CLAIMABLE_WHERE} ORDER BY created_at ${lock ? "FOR UPDATE" : ""}`,
    [`%${phone10}%`],
  )) as GuestOrder[]
}

export async function getClaimableSummary(userPhone: string | null | undefined) {
  const orders = await findClaimable(last10(userPhone))
  return {
    count: orders.length,
    total: orders.reduce((s, o) => s + Math.abs(Number(o.amount)), 0),
    orders: orders.map((o) => ({ id: o.id, amount: Math.abs(Number(o.amount)), description: o.description.split(" - ").slice(0, 2).join(" - "), createdAt: o.created_at })),
  }
}

export async function sendClaimOtp(user: { id: string; phone: string | null }): Promise<{ ok: boolean; error?: string }> {
  await ensureOfferTables()
  const phone10 = last10(user.phone)
  const summary = await getClaimableSummary(user.phone)
  if (!summary.count) return { ok: false, error: "No failed guest orders found for your mobile number." }

  const recent = await dbQuery<{ n: number }>(
    "SELECT COUNT(*) AS n FROM wallet_claim_otps WHERE user_id = ? AND created_at > NOW() - INTERVAL 1 HOUR",
    [user.id],
  )
  if (Number(recent[0]?.n || 0) >= MAX_OTPS_PER_HOUR) return { ok: false, error: "Too many codes requested. Please try again in an hour." }

  const otp = randomOtp6()
  await dbQuery("INSERT INTO wallet_claim_otps (id, user_id, code_hash, expires_at) VALUES (?, ?, ?, NOW() + INTERVAL ? MINUTE)", [
    crypto.randomUUID(),
    user.id,
    sha256Hex(otp),
    OTP_MINUTES,
  ])

  try {
    const { sendText } = await import("@/lib/server/whatsapp/zingchat")
    await sendText(
      `91${phone10}`,
      `Your VehicleRCDownload.com code is: *${otp}*\n\nUse it to add your refund of *₹${summary.total}* to your wallet. It expires in ${OTP_MINUTES} minutes.\nDo not share this code with anyone.`,
    )
  } catch (err: any) {
    console.error("[guest-refunds] OTP send failed:", err?.message || err)
    return { ok: false, error: "Could not send the WhatsApp code. Please try again in a minute." }
  }
  return { ok: true }
}

export async function verifyClaimOtp(
  user: { id: string; phone: string | null; email?: string },
  otp: string,
): Promise<{ ok: boolean; error?: string; credited?: number; walletBalance?: number }> {
  await ensureOfferTables()
  const rows = await dbQuery<{ id: string; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM wallet_claim_otps
      WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  )
  const row = rows[0]
  if (!row) return { ok: false, error: "Code expired. Please request a new one." }
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many wrong attempts. Please request a new code." }
  if (row.code_hash !== sha256Hex(otp.trim())) {
    await dbQuery("UPDATE wallet_claim_otps SET attempts = attempts + 1 WHERE id = ?", [row.id])
    return { ok: false, error: "Wrong code. Please check and try again." }
  }

  const phone10 = last10(user.phone)
  const result = await dbTransaction(async (conn) => {
    const [claim] = await conn.query("UPDATE wallet_claim_otps SET used_at = NOW() WHERE id = ? AND used_at IS NULL", [row.id])
    if ((claim as mysql.ResultSetHeader).affectedRows !== 1) return { credited: 0 }

    const orders = await findClaimable(phone10, conn, true)
    let credited = 0
    for (const o of orders) {
      const amount = Math.abs(Number(o.amount))
      if (!Number.isFinite(amount) || amount <= 0) continue
      await conn.query(
        `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description, delivered_at)
         VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?, NOW())`,
        [crypto.randomUUID(), user.id, amount, `Refund to wallet - ${String(o.description).slice(0, 200)}`],
      )
      await conn.query(
        "UPDATE transactions SET refund_status = 'refunded', refunded_at = NOW(), refund_note = ? WHERE id = ?",
        [`Credited to wallet of registered account ${user.email || user.id}`.slice(0, 255), o.id],
      )
      credited += amount
    }
    if (credited > 0) await conn.query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [credited, user.id])
    const [bal] = await conn.query("SELECT wallet_balance FROM users WHERE id = ?", [user.id])
    return { credited, walletBalance: Number((bal as any[])[0]?.wallet_balance ?? 0) }
  })

  if (!result.credited) return { ok: false, error: "Nothing left to refund — it may have been refunded already." }
  console.log(`[guest-refunds] moved ₹${result.credited} of failed guest orders into wallet of ${user.id}`)
  return { ok: true, ...result }
}

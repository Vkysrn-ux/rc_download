import crypto from "crypto"
import type mysql from "mysql2/promise"
import { dbQuery, dbTransaction } from "@/lib/server/db"
import { REFERRAL_SIGNUP_BONUS_INR, REFERRAL_REWARD_INR } from "@/lib/pricing"

// Generates a short unique code like "RC-A3X9K2"
export function generateReferralCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let code = "RC"
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)]
  }
  return code
}

// Returns a unique referral code, retrying if collision
export async function createUniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateReferralCode()
    const existing = await dbQuery<{ id: string }>(
      "SELECT id FROM users WHERE referral_code = ? LIMIT 1",
      [code],
    )
    if (!existing[0]) return code
  }
  // Fallback: use UUID fragment (guaranteed unique)
  return "RC" + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()
}

// Find a user by their referral code
export async function findUserByReferralCode(code: string) {
  const rows = await dbQuery<{ id: string; name: string; phone: string | null }>(
    "SELECT id, name, phone FROM users WHERE referral_code = ? AND is_active = 1 LIMIT 1",
    [code.trim().toUpperCase()],
  )
  return rows[0] ?? null
}

/**
 * Called on successful signup: credits the new user's welcome bonus and records the referrer's reward as
 * 'pending'. The referrer is paid by releaseReferralReward() once the friend makes a paid recharge, so
 * throwaway accounts made with your own link earn nothing.
 */
export async function applyReferralReward(newUserId: string): Promise<void> {
  // Get new user + referrer info
  const users = await dbQuery<{
    id: string
    name: string
    phone: string | null
    referred_by_user_id: string | null
  }>(
    "SELECT id, name, phone, referred_by_user_id FROM users WHERE id = ? LIMIT 1",
    [newUserId],
  )
  const newUser = users[0]
  if (!newUser || !newUser.referred_by_user_id) return

  const referrerId = newUser.referred_by_user_id

  // Prevent self-referral (extra safety)
  if (referrerId === newUserId) return

  // Idempotency — already rewarded?
  const existing = await dbQuery<{ id: string }>(
    "SELECT id FROM referral_rewards WHERE referred_user_id = ? LIMIT 1",
    [newUserId],
  )
  if (existing[0]) return

  const rewardId = crypto.randomUUID()

  try {
    // Insert reward record first (UNIQUE on referred_user_id prevents race conditions)
    await dbQuery(
      `INSERT INTO referral_rewards (id, referrer_user_id, referred_user_id, referrer_amount, referred_amount, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [rewardId, referrerId, newUserId, REFERRAL_REWARD_INR, REFERRAL_SIGNUP_BONUS_INR],
    )

    // Credit new user signup bonus
    await dbQuery(
      "UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?",
      [REFERRAL_SIGNUP_BONUS_INR, newUserId],
    )

    await dbQuery(
      `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description)
       VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?)`,
      [crypto.randomUUID(), newUserId, REFERRAL_SIGNUP_BONUS_INR, "Referral signup bonus"],
    )

    notifyReferrerWhatsApp(referrerId, "joined", newUser.name, Number(REFERRAL_REWARD_INR)).catch(() => {})
  } catch (err: any) {
    // If INSERT failed due to duplicate (race), that's fine — already rewarded
    if (err?.code === "ER_DUP_ENTRY") return
    // Mark failed and rethrow
    await dbQuery(
      "UPDATE referral_rewards SET status = 'failed' WHERE id = ?",
      [rewardId],
    ).catch(() => {})
    throw err
  }
}

/**
 * Pays the referrer once the referred user's first paid recharge is settled. Claimed atomically
 * (pending → completed), so repeat recharges or concurrent settlements never pay twice.
 */
export async function releaseReferralReward(referredUserId: string): Promise<boolean> {
  const rows = await dbQuery<{ id: string; referrer_user_id: string; referrer_amount: string | number }>(
    "SELECT id, referrer_user_id, referrer_amount FROM referral_rewards WHERE referred_user_id = ? AND status = 'pending' LIMIT 1",
    [referredUserId],
  )
  const reward = rows[0]
  if (!reward) return false

  const amount = Number(reward.referrer_amount)
  const paid = await dbTransaction(async (conn: mysql.PoolConnection) => {
    const [claim] = await conn.query(
      "UPDATE referral_rewards SET status = 'completed' WHERE id = ? AND status = 'pending'",
      [reward.id],
    )
    if ((claim as mysql.ResultSetHeader).affectedRows !== 1) return false
    const [friendRows] = await conn.query("SELECT name FROM users WHERE id = ?", [referredUserId])
    const friendName = (friendRows as any[])[0]?.name || "Your friend"
    await conn.query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [amount, reward.referrer_user_id])
    await conn.query(
      `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description)
       VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?)`,
      [crypto.randomUUID(), reward.referrer_user_id, amount, `Referral reward — ${friendName} recharged`],
    )
    return friendName as string
  })
  if (!paid) return false

  console.log(`[referral] paid ₹${amount} to ${reward.referrer_user_id} for ${referredUserId}`)
  notifyReferrerWhatsApp(reward.referrer_user_id, "paid", paid, amount).catch(() => {})
  return true
}

async function notifyReferrerWhatsApp(referrerId: string, event: "joined" | "paid", friendName: string, amount: number) {
  const rows = await dbQuery<{ phone: string | null; wallet_balance: string | number }>(
    "SELECT phone, wallet_balance FROM users WHERE id = ? LIMIT 1",
    [referrerId],
  )
  const referrer = rows[0]
  if (!referrer?.phone) return

  const { sendText } = await import("@/lib/server/whatsapp/zingchat")
  const balance = Number(referrer.wallet_balance).toFixed(0)
  const phone = referrer.phone.replace(/^\+/, "")
  const text =
    event === "joined"
      ? `👋 *${friendName}* just joined VehicleRCDownload.com using your referral link!\n\nYou'll get *₹${amount}* in your wallet as soon as they make their first recharge 💰`
      : `🎉 *Referral Reward!*\n\n*${friendName}* made their first recharge.\n\n₹${amount} has been added to your wallet 💰\nCurrent Balance: *₹${balance}*\n\n_Keep sharing and keep earning!_`
  await sendText(phone, text)
}

// Get referral stats for a user
export async function getReferralStats(userId: string) {
  const referralCode = await dbQuery<{ referral_code: string | null }>(
    "SELECT referral_code FROM users WHERE id = ? LIMIT 1",
    [userId],
  )
  const code = referralCode[0]?.referral_code ?? null

  const stats = await dbQuery<{ total: number; total_earned: string; pending: number }>(
    `SELECT SUM(status = 'completed') as total,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN referrer_amount ELSE 0 END), 0) as total_earned,
            SUM(status = 'pending') as pending
     FROM referral_rewards
     WHERE referrer_user_id = ?`,
    [userId],
  )

  return {
    referralCode: code,
    totalReferrals: Number(stats[0]?.total ?? 0),
    totalEarned: Number(stats[0]?.total_earned ?? 0),
    pendingReferrals: Number(stats[0]?.pending ?? 0),
  }
}

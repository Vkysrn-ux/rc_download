import crypto from "crypto"
import type mysql from "mysql2/promise"
import { dbQuery } from "@/lib/server/db"

/**
 * Recharge offers (promo codes) managed from Admin → Offers.
 * Example: code NEW25 — till 31 Dec, accounts created since the offer started, on their 2nd paid recharge of ₹100+,
 * get 25% (max ₹25) as wallet bonus. Each account can use a code once. The bonus is reserved when the payment is
 * started and credited only when the payment settles (see settlePaidTransaction).
 */

export type Offer = {
  id: string
  code: string
  title: string
  bonus_percent: string | number
  max_bonus: string | number
  min_recharge: string | number
  recharge_number: number | null
  new_customers_since: string | null
  starts_at: string
  ends_at: string
  is_active: number
  max_redemptions: number | null
  created_at: string
}

let tablesReady: Promise<void> | null = null

/** Creates the offer tables on first use (same SQL as db/migrations/008_offers.sql). */
export function ensureOfferTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      await dbQuery(`CREATE TABLE IF NOT EXISTS offers (
        id CHAR(36) NOT NULL,
        code VARCHAR(32) NOT NULL,
        title VARCHAR(255) NOT NULL,
        bonus_percent DECIMAL(5,2) NOT NULL,
        max_bonus DECIMAL(10,2) NOT NULL,
        min_recharge DECIMAL(10,2) NOT NULL,
        recharge_number INT NULL,
        new_customers_since DATETIME NULL,
        starts_at DATETIME NOT NULL,
        ends_at DATETIME NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        max_redemptions INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_offers_code (code)
      ) ENGINE=InnoDB`)
      await dbQuery(`CREATE TABLE IF NOT EXISTS offer_redemptions (
        id CHAR(36) NOT NULL,
        offer_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        transaction_id CHAR(36) NOT NULL,
        recharge_amount DECIMAL(10,2) NOT NULL,
        bonus_amount DECIMAL(10,2) NOT NULL,
        status ENUM('reserved','credited','cancelled') NOT NULL DEFAULT 'reserved',
        bonus_transaction_id CHAR(36) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        credited_at DATETIME NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_offer_redemptions_txn (transaction_id),
        KEY idx_offer_redemptions_user (offer_id, user_id, status)
      ) ENGINE=InnoDB`)
      await dbQuery(`CREATE TABLE IF NOT EXISTS wallet_claim_otps (
        id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        code_hash CHAR(64) NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_wallet_claim_otps_user (user_id, created_at)
      ) ENGINE=InnoDB`)
    })().catch((err) => {
      tablesReady = null
      throw err
    })
  }
  return tablesReady
}

export function normalizeOfferCode(code: string) {
  return (code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32)
}

type Exec = (sql: string, params?: any[]) => Promise<any[]>
const viaPool: Exec = (sql, params = []) => dbQuery(sql, params)
const viaConn = (conn: mysql.PoolConnection): Exec => async (sql, params = []) => (await conn.query(sql, params))[0] as any[]

/** Paid recharges only (gateway/UPI money in); bonuses, refunds and welcome credits are 'wallet' and don't count. */
async function countPaidRecharges(exec: Exec, userId: string, excludeTxnId?: string) {
  const rows = await exec(
    `SELECT COUNT(*) AS n FROM transactions
      WHERE user_id = ? AND type = 'recharge' AND status = 'completed' AND payment_method <> 'wallet' AND id <> ?`,
    [userId, excludeTxnId || ""],
  )
  return Number(rows[0]?.n || 0)
}

export type OfferCheck =
  | { ok: true; offer: Offer; bonus: number; message: string }
  | { ok: false; error: string }

function computeBonus(offer: Offer, amount: number) {
  const raw = (amount * Number(offer.bonus_percent)) / 100
  return Math.round(Math.min(raw, Number(offer.max_bonus)) * 100) / 100
}

function ordinal(n: number) {
  return n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`
}

/** Checks whether this user can use the code on a recharge of `amount` right now. */
export async function checkOffer(
  userId: string,
  codeInput: string,
  amount: number,
  exec: Exec = viaPool,
  excludeTxnId?: string,
  // At settlement the code was already accepted when the payment started, so a pause or end date in between doesn't void it.
  ignoreWindow = false,
): Promise<OfferCheck> {
  if (exec === viaPool) await ensureOfferTables()
  const code = normalizeOfferCode(codeInput)
  if (!code) return { ok: false, error: "Enter an offer code." }

  const offers = (await exec("SELECT * FROM offers WHERE code = ? LIMIT 1", [code])) as Offer[]
  const offer = offers[0]
  const now = Date.now()
  if (!offer) return { ok: false, error: "This offer code is not valid." }
  if (!ignoreWindow) {
    if (!offer.is_active) return { ok: false, error: "This offer code is not valid." }
    if (new Date(offer.starts_at).getTime() > now) return { ok: false, error: "This offer has not started yet." }
    if (new Date(offer.ends_at).getTime() < now) return { ok: false, error: "This offer has ended." }
  }

  if (amount < Number(offer.min_recharge)) {
    return { ok: false, error: `Recharge at least ₹${Number(offer.min_recharge)} to use this code.` }
  }

  const users = (await exec("SELECT created_at FROM users WHERE id = ? LIMIT 1", [userId])) as { created_at: string }[]
  if (!users[0]) return { ok: false, error: "Account not found." }
  if (offer.new_customers_since && new Date(users[0].created_at).getTime() < new Date(offer.new_customers_since).getTime()) {
    return { ok: false, error: "This offer is only for new customers." }
  }

  const used = await exec(
    "SELECT id FROM offer_redemptions WHERE offer_id = ? AND user_id = ? AND status = 'credited' AND transaction_id <> ? LIMIT 1",
    [offer.id, userId, excludeTxnId || ""],
  )
  if (used[0]) return { ok: false, error: "You have already used this offer code." }

  if (offer.recharge_number) {
    const paid = await countPaidRecharges(exec, userId, excludeTxnId)
    if (paid + 1 !== Number(offer.recharge_number)) {
      return { ok: false, error: `This code works only on your ${ordinal(Number(offer.recharge_number))} recharge.` }
    }
  }

  if (offer.max_redemptions) {
    const total = await exec("SELECT COUNT(*) AS n FROM offer_redemptions WHERE offer_id = ? AND status = 'credited'", [offer.id])
    if (Number(total[0]?.n || 0) >= Number(offer.max_redemptions)) return { ok: false, error: "This offer is fully claimed." }
  }

  const bonus = computeBonus(offer, amount)
  return { ok: true, offer, bonus, message: `You'll get ₹${bonus} extra in your wallet after this payment.` }
}

/** Records the code against a pending recharge; the bonus is credited only once the payment settles. */
export async function reserveOffer(args: { offerId: string; userId: string; transactionId: string; amount: number; bonus: number }) {
  await ensureOfferTables()
  await dbQuery(
    `INSERT INTO offer_redemptions (id, offer_id, user_id, transaction_id, recharge_amount, bonus_amount, status)
     VALUES (?, ?, ?, ?, ?, ?, 'reserved')`,
    [crypto.randomUUID(), args.offerId, args.userId, args.transactionId, args.amount, args.bonus],
  )
}

/**
 * Called inside the settlement DB transaction right after a recharge is credited. Re-checks eligibility
 * (the user may have paid another recharge meanwhile) and credits the bonus once. Returns the bonus credited.
 */
export async function creditReservedOffer(conn: mysql.PoolConnection, transactionId: string): Promise<number> {
  const exec = viaConn(conn)
  let rows: any[]
  try {
    rows = await exec(
      `SELECT r.id, r.user_id, r.recharge_amount, o.code FROM offer_redemptions r JOIN offers o ON o.id = r.offer_id
        WHERE r.transaction_id = ? AND r.status = 'reserved' LIMIT 1 FOR UPDATE`,
      [transactionId],
    )
  } catch (err: any) {
    if (err?.code === "ER_NO_SUCH_TABLE") return 0
    throw err
  }
  const r = rows[0]
  if (!r) return 0

  // Lock the user's row so two settling recharges can't both pass the "once per account" check.
  await exec("SELECT id FROM users WHERE id = ? FOR UPDATE", [r.user_id])
  const check = await checkOffer(r.user_id, r.code, Number(r.recharge_amount), exec, transactionId, true)
  if (!check.ok) {
    await exec("UPDATE offer_redemptions SET status = 'cancelled' WHERE id = ?", [r.id])
    console.log(`[offers] ${r.code} not applied to ${transactionId}: ${check.error}`)
    return 0
  }

  const bonusTxnId = crypto.randomUUID()
  await exec("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [check.bonus, r.user_id])
  await exec(
    `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description, delivered_at)
     VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?, NOW())`,
    [bonusTxnId, r.user_id, check.bonus, `Offer bonus (${check.offer.code})`],
  )
  await exec(
    "UPDATE offer_redemptions SET status = 'credited', bonus_amount = ?, bonus_transaction_id = ?, credited_at = NOW() WHERE id = ?",
    [check.bonus, bonusTxnId, r.id],
  )
  console.log(`[offers] credited ₹${check.bonus} (${check.offer.code}) to ${r.user_id} for ${transactionId}`)
  return check.bonus
}

/** Offers a signed-in user could use now, for the recharge page. */
export async function listActiveOffersFor(userId: string) {
  await ensureOfferTables()
  const offers = await dbQuery<Offer>(
    "SELECT * FROM offers WHERE is_active = 1 AND starts_at <= NOW() AND ends_at >= NOW() ORDER BY created_at DESC LIMIT 5",
  )
  const out: { code: string; title: string; minRecharge: number; bonusPercent: number; maxBonus: number; endsAt: string }[] = []
  for (const o of offers) {
    const c = await checkOffer(userId, o.code, Math.max(Number(o.min_recharge), 1))
    // Hide codes this user can never use (already used, not a new customer); keep "wrong recharge number" hidden too.
    if (c.ok) {
      out.push({
        code: o.code,
        title: o.title,
        minRecharge: Number(o.min_recharge),
        bonusPercent: Number(o.bonus_percent),
        maxBonus: Number(o.max_bonus),
        endsAt: o.ends_at,
      })
    }
  }
  return out
}

import type mysql from "mysql2/promise"
import { dbQuery, dbTransaction } from "@/lib/server/db"
import { checkFinvedexOrderStatusStrict, makeFinvedexOrderId } from "@/lib/server/finvedex"
import { releaseReferralReward } from "@/lib/server/referral"
import { creditReservedOffer } from "@/lib/server/offers"

/**
 * Marks a pending payment as paid and, for a wallet recharge, credits the wallet — in one DB transaction,
 * claimed atomically (pending → completed), so the webhook, the return page and the reconciler can all
 * report the same payment without ever crediting it twice. Returns true only for the call that settled it.
 */
export async function settlePaidTransaction(transactionId: string): Promise<boolean> {
  let rechargedUserId: string | null = null
  const settled = await dbTransaction(async (conn: mysql.PoolConnection) => {
    const [claim] = await conn.query(
      "UPDATE transactions SET status = 'completed', payment_method = 'finvedex' WHERE id = ? AND status = 'pending'",
      [transactionId],
    )
    if ((claim as mysql.ResultSetHeader).affectedRows !== 1) return false

    const [rows] = await conn.query("SELECT type, user_id, amount FROM transactions WHERE id = ?", [transactionId])
    const txn = (rows as any[])[0]
    if (txn?.type === "recharge" && txn.user_id) {
      const amount = Math.abs(Number(txn.amount))
      await conn.query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [amount, txn.user_id])
      console.log(`[payment-settle] credited ₹${amount} to user ${txn.user_id} (txn ${transactionId})`)
      rechargedUserId = txn.user_id
      // A recharge started with an offer code gets its bonus in the same DB transaction.
      await creditReservedOffer(conn, transactionId)
    }
    return true
  })

  // A referred user's first paid recharge releases the referrer's reward.
  if (settled && rechargedUserId) {
    await releaseReferralReward(rechargedUserId).catch((err) =>
      console.error(`[payment-settle] referral reward for ${rechargedUserId} failed:`, err?.message || err),
    )
  }
  return settled
}

/** Asks Finvedex about a pending website payment and records the outcome. */
export async function settleWebsiteOrder(transactionId: string, gatewayOrderId?: string | null) {
  const status = await checkFinvedexOrderStatusStrict(gatewayOrderId || makeFinvedexOrderId(transactionId))
  let settled = false
  if (status === "completed") settled = await settlePaidTransaction(transactionId)
  else if (status === "failed") {
    await dbQuery("UPDATE transactions SET status = 'failed' WHERE id = ? AND status = 'pending'", [transactionId]).catch(() => {})
  }
  return { status, settled }
}

const RECENT_HOURS = 6
const EXPIRE_HOURS = 48
const MAX_PER_RUN = 30

/**
 * Finvedex rarely calls our webhook, so a customer who paid and closed the page was never credited.
 * This checks recent pending website payments with Finvedex, and expires ones left unpaid for 2 days so
 * abandoned checkouts don't sit as "pending" forever. Recent WhatsApp orders have their own reconciler
 * (it also delivers the document); old ones are only settled here, and then refunded via the refund list.
 */
export async function reconcileWebsitePayments(): Promise<{ settled: number; expired: number }> {
  let settled = 0
  let expired = 0

  const recent = await dbQuery<{ id: string; gateway_order_id: string | null }>(
    `SELECT id, gateway_order_id FROM transactions
      WHERE status = 'pending' AND payment_method = 'finvedex' AND description NOT LIKE 'WhatsApp%'
        AND created_at <= NOW() - INTERVAL 1 MINUTE AND created_at >= NOW() - INTERVAL ${RECENT_HOURS} HOUR
      ORDER BY created_at DESC LIMIT ${MAX_PER_RUN}`,
  ).catch(() => [])

  for (const row of recent) {
    try {
      if ((await settleWebsiteOrder(row.id, row.gateway_order_id)).settled) settled++
    } catch (err: any) {
      console.error(`[payment-settle] ${row.id} failed:`, err?.message || err)
    }
  }

  const stale = await dbQuery<{ id: string; gateway_order_id: string | null }>(
    `SELECT id, gateway_order_id FROM transactions
      WHERE status = 'pending' AND payment_method = 'finvedex' AND created_at < NOW() - INTERVAL ${EXPIRE_HOURS} HOUR
      ORDER BY created_at DESC LIMIT ${MAX_PER_RUN}`,
  ).catch(() => [])

  for (const row of stale) {
    try {
      const status = await checkFinvedexOrderStatusStrict(row.gateway_order_id || makeFinvedexOrderId(row.id))
      if (status === "completed") {
        if (await settlePaidTransaction(row.id)) settled++
      }
      // Expire only on a definite "not paid" answer; if Finvedex couldn't be reached, try again next run.
      else if (status === "pending" || status === "not_found" || status === "failed") {
        const r = (await dbQuery("UPDATE transactions SET status = 'failed' WHERE id = ? AND status = 'pending'", [row.id])) as any
        if (r?.affectedRows) expired++
      }
    } catch (err: any) {
      console.error(`[payment-settle] expiring ${row.id} failed:`, err?.message || err)
    }
  }

  return { settled, expired }
}

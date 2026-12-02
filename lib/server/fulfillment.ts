import crypto from "crypto"
import type mysql from "mysql2/promise"
import { dbQuery, dbTransaction } from "@/lib/server/db"
import { alertOrderFailure } from "@/lib/server/order-alerts"

/** A paid order still undelivered after this long is flagged for refund. */
export const REFUND_CUTOFF_HOURS = 2

// A flagged order that gets delivered after all (e.g. the customer reopens the link) no longer needs a refund.
// refund_note is assigned before refund_status because MySQL applies SET clauses left to right.
const MARK_DELIVERED_SET = `delivered_at = NOW(),
  refund_note = IF(refund_status = 'due', 'Delivered after being flagged', refund_note),
  refund_status = IF(refund_status = 'due', 'none', refund_status)`

export async function markDelivered(transactionId: string) {
  if (!transactionId) return
  await dbQuery(`UPDATE transactions SET ${MARK_DELIVERED_SET} WHERE id = ? AND delivered_at IS NULL`, [transactionId]).catch(
    (err) => console.error("[fulfillment] markDelivered failed:", err?.message),
  )
}

export async function markDeliveredByOrderId(orderId: string) {
  if (!orderId) return
  await dbQuery(`UPDATE transactions SET ${MARK_DELIVERED_SET} WHERE gateway_order_id = ? AND delivered_at IS NULL`, [
    orderId,
  ]).catch((err) => console.error("[fulfillment] markDeliveredByOrderId failed:", err?.message))
}

/**
 * Guests paid through the gateway, so their refunds are made by hand from the Finvedex dashboard:
 * here they are only flagged. Registered users paid from their wallet, so they are credited back automatically.
 */
export async function reconcileUndeliveredOrders(): Promise<{ flagged: number; credited: number }> {
  let flagged = 0
  let credited = 0

  try {
    const result = (await dbQuery(
      `UPDATE transactions
          SET refund_status = 'due', refund_note = COALESCE(refund_note, 'Not delivered within ${REFUND_CUTOFF_HOURS}h')
        WHERE user_id IS NULL AND type = 'download' AND status = 'completed'
          AND delivered_at IS NULL AND refund_status = 'none'
          AND created_at < NOW() - INTERVAL ${REFUND_CUTOFF_HOURS} HOUR`,
    )) as any
    flagged = Number(result?.affectedRows || 0)
  } catch (err: any) {
    console.error("[fulfillment] flagging guest orders failed:", err?.message)
  }

  let walletRows: { id: string }[] = []
  try {
    walletRows = await dbQuery<{ id: string }>(
      `SELECT id FROM transactions
        WHERE user_id IS NOT NULL AND type = 'download' AND status = 'completed' AND payment_method = 'wallet'
          AND delivered_at IS NULL AND refund_status = 'none'
          AND created_at < NOW() - INTERVAL ${REFUND_CUTOFF_HOURS} HOUR
        LIMIT 50`,
    )
  } catch (err: any) {
    console.error("[fulfillment] loading wallet orders failed:", err?.message)
  }

  for (const row of walletRows) {
    try {
      if (await creditWalletRefund(row.id)) {
        credited++
        await alertOrderFailure(row.id, "Not delivered within 2 hours — amount credited back to the wallet automatically")
      }
    } catch (err: any) {
      console.error(`[fulfillment] wallet refund ${row.id} failed:`, err?.message)
    }
  }

  // Covers failures nobody reported live (e.g. the customer closed the page before retries ran out).
  try {
    const unalerted = await dbQuery<{ id: string }>(
      "SELECT id FROM transactions WHERE refund_status = 'due' AND failure_alert_at IS NULL AND delivered_at IS NULL LIMIT 20",
    )
    for (const row of unalerted) {
      await alertOrderFailure(row.id, `Not delivered within ${REFUND_CUTOFF_HOURS} hours — refund due (Admin → Refunds)`)
    }
  } catch (err: any) {
    console.error("[fulfillment] alerting flagged orders failed:", err?.message)
  }

  return { flagged, credited }
}

async function creditWalletRefund(transactionId: string): Promise<boolean> {
  return dbTransaction(async (conn: mysql.PoolConnection) => {
    const [rows] = await conn.query(
      `SELECT id, user_id, amount, description FROM transactions
        WHERE id = ? AND refund_status = 'none' AND delivered_at IS NULL FOR UPDATE`,
      [transactionId],
    )
    const txn = (rows as any[])[0]
    if (!txn?.user_id) return false

    const refundAmount = Math.abs(Number(txn.amount))
    if (!Number.isFinite(refundAmount) || refundAmount <= 0) return false

    await conn.query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [refundAmount, txn.user_id])
    await conn.query(
      "INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description, delivered_at) VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?, NOW())",
      [crypto.randomUUID(), txn.user_id, refundAmount, `Refund - ${String(txn.description).slice(0, 200)}`],
    )
    await conn.query(
      "UPDATE transactions SET refund_status = 'refunded', refunded_at = NOW(), refund_note = 'Auto-credited to wallet' WHERE id = ?",
      [transactionId],
    )
    return true
  })
}

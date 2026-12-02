import { dbQuery } from "@/lib/server/db"
import { checkFinvedexOrderStatus } from "@/lib/server/finvedex"
import { fulfillWhatsappPending } from "./bot"

/**
 * Finvedex does not reliably call our webhook (it never has, in production), so WhatsApp orders are also
 * settled by asking Finvedex directly. Everything here is idempotent: fulfillWhatsappPending claims the
 * request atomically, so webhook / success-page / reconciler can all run for the same order safely.
 */

export type SettleResult = "fulfilled" | "pending" | "failed"

export async function settleWhatsappOrder(orderId: string): Promise<SettleResult> {
  const status = await checkFinvedexOrderStatus(orderId)

  if (status === "failed") {
    await dbQuery("UPDATE transactions SET status = 'failed' WHERE gateway_order_id = ? AND status = 'pending'", [orderId]).catch(() => {})
    return "failed"
  }
  if (status !== "completed") return "pending"

  await dbQuery(
    "UPDATE transactions SET status = 'completed', payment_method = 'finvedex' WHERE gateway_order_id = ? AND status = 'pending'",
    [orderId],
  ).catch(() => {})
  await fulfillWhatsappPending(orderId)
  return "fulfilled"
}

const RECONCILE_WINDOW_HOURS = 6
const RECENT_MINUTES = 15
const MAX_PER_RUN = 30

/**
 * Settles WhatsApp orders whose customer paid but never came back to the success page.
 * Recent orders (< 15 min) are checked every run; older ones (up to 6h) only when `includeOlder` is set,
 * to keep abandoned checkouts from hammering the Finvedex API.
 */
export async function reconcileWhatsappPayments(opts: { includeOlder?: boolean } = {}): Promise<number> {
  let rows: { order_id: string }[] = []
  try {
    rows = await dbQuery<{ order_id: string }>(
      `SELECT order_id FROM whatsapp_pending_requests
       WHERE status = 'pending' AND order_id IS NOT NULL
         AND created_at <= NOW() - INTERVAL 20 SECOND
         AND created_at >= NOW() - INTERVAL ${opts.includeOlder ? RECONCILE_WINDOW_HOURS * 60 : RECENT_MINUTES} MINUTE
       ORDER BY created_at DESC LIMIT ${MAX_PER_RUN}`,
    )
  } catch {
    return 0 // table not created yet (no WhatsApp order has ever been placed)
  }

  let fulfilled = 0
  for (const row of rows) {
    try {
      if ((await settleWhatsappOrder(row.order_id)) === "fulfilled") {
        fulfilled++
        console.log(`[wa-reconcile] settled ${row.order_id}`)
      }
    } catch (err: any) {
      console.error(`[wa-reconcile] ${row.order_id} failed:`, err?.message || err)
    }
  }
  return fulfilled
}

import { settleWebsiteOrder } from "@/lib/server/payment-settle"

export type DownloadTransactionRow = {
  id: string
  user_id: string | null
  type: "recharge" | "download"
  status: "pending" | "completed" | "failed"
  registration_number: string | null
  amount: string | number
  payment_method: "wallet" | "upi" | "razorpay" | "cashfree" | "finvedex" | null
  gateway: string | null
  gateway_order_id: string | null
}

/** A pending gateway payment may already be paid (Finvedex's webhook is unreliable): check and settle it. */
export async function ensureDownloadTransactionCompleted(txn: DownloadTransactionRow): Promise<DownloadTransactionRow> {
  if (txn.status !== "pending" || txn.payment_method !== "finvedex") return txn
  const { status } = await settleWebsiteOrder(txn.id, txn.gateway_order_id)
  if (status === "completed") return { ...txn, status: "completed" }
  if (status === "failed") return { ...txn, status: "failed" }
  return txn
}

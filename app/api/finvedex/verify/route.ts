import { NextResponse } from "next/server"
import { dbQuery } from "@/lib/server/db"
import { checkFinvedexOrderStatus, makeFinvedexOrderId } from "@/lib/server/finvedex"
import { settleWebsiteOrder } from "@/lib/server/payment-settle"

export async function GET(req: Request) {
  const url = new URL(req.url)
  const transactionId = url.searchParams.get("transactionId") || ""

  if (!transactionId) {
    return NextResponse.json({ ok: false, error: "Missing transactionId" }, { status: 400 })
  }

  const txns = await dbQuery<{ id: string; status: string; gateway_order_id: string | null }>(
    "SELECT id, status, gateway_order_id FROM transactions WHERE id = ? LIMIT 1",
    [transactionId],
  ).catch(() => [] as any[])

  const txn = (txns as any[])[0]

  if (txn) {
    if (txn.status === "completed" || txn.status === "failed") return NextResponse.json({ ok: true, status: txn.status })

    // Still pending: ask Finvedex (its webhook is unreliable). Settling is idempotent, so polling is safe.
    const { status } = await settleWebsiteOrder(txn.id, txn.gateway_order_id)
    return NextResponse.json({ ok: true, status: status === "completed" || status === "failed" ? status : "pending" })
  }

  // Transaction not in DB (DB insert may have failed) — check Finvedex directly
  const finvedexStatus = await checkFinvedexOrderStatus(makeFinvedexOrderId(transactionId))

  if (finvedexStatus === "completed") {
    console.log("[finvedex verify] payment confirmed via Finvedex API for missing txn", transactionId)
    return NextResponse.json({ ok: true, status: "completed" })
  }

  if (finvedexStatus === "failed") {
    return NextResponse.json({ ok: true, status: "failed" })
  }

  return NextResponse.json({ ok: true, status: "pending" })
}

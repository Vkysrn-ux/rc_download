import { NextResponse } from "next/server"
import { lookupRcForPaidOrder, storeRcResult, ExternalApiError } from "@/lib/server/rc-lookup"
import { dbQuery } from "@/lib/server/db"
import { ensureDownloadTransactionCompleted, type DownloadTransactionRow } from "@/lib/server/download-transaction"
import { markDelivered } from "@/lib/server/fulfillment"

export async function GET(req: Request) {
  const url = new URL(req.url)
  const transactionId = url.searchParams.get("transactionId") || ""
  if (!transactionId) return NextResponse.json({ ok: false, error: "Missing transactionId" }, { status: 400 })

  const txns = await dbQuery<DownloadTransactionRow>(
    "SELECT id, user_id, type, status, registration_number, amount, payment_method, gateway, gateway_order_id FROM transactions WHERE id = ? LIMIT 1",
    [transactionId],
  )

  let txn = txns[0]
  if (!txn || txn.type !== "download" || !txn.registration_number) {
    return NextResponse.json({ ok: false, error: "Invalid transaction" }, { status: 404 })
  }

  if (txn.status !== "completed") {
    txn = await ensureDownloadTransactionCompleted(txn)
    if (!txn.registration_number) {
      return NextResponse.json({ ok: false, error: "Invalid transaction" }, { status: 404 })
    }
    if (txn.status !== "completed") {
      return NextResponse.json({ ok: false, error: "Payment pending. RC will be available after confirmation." }, { status: 402 })
    }
  }

  const registrationNumber = txn.registration_number
  if (!registrationNumber) {
    return NextResponse.json({ ok: false, error: "Invalid transaction" }, { status: 404 })
  }

  try {
    const result = await lookupRcForPaidOrder(registrationNumber, { userId: txn.user_id ?? null })
    if (!result) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 })

    await storeRcResult(result.registrationNumber, txn.user_id ?? null, result.data, result.provider, result.providerRef).catch(() => {})
    await markDelivered(txn.id)
    return NextResponse.json({
      ok: true,
      registrationNumber: result.registrationNumber,
      data: result.data,
      provider: result.provider,
    })
  } catch (error: any) {
    if (error instanceof ExternalApiError) {
      const status =
        error.status === 404 ? 404 : error.status === 503 ? 503 : error.status === 401 || error.status === 403 ? 502 : 502
      return NextResponse.json({ ok: false, error: error.message }, { status })
    }
    return NextResponse.json({ ok: false, error: error?.message || "Lookup failed" }, { status: 500 })
  }
}

import { NextResponse } from "next/server"
import { dbQuery } from "@/lib/server/db"
import { settleWhatsappOrder } from "@/lib/server/whatsapp/settle"

/**
 * Called by /pay/whatsapp/success after the customer returns from Finvedex. Asks Finvedex whether the order
 * is paid and, if so, delivers the document. Safe to call repeatedly (delivery is claimed atomically).
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const id = String(body?.id || "").trim()
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 })

  const rows = await dbQuery<{ order_id: string | null; status: string }>(
    "SELECT order_id, status FROM whatsapp_pending_requests WHERE id = ? LIMIT 1",
    [id],
  ).catch(() => [])
  const pending = rows[0]
  if (!pending || !pending.order_id) return NextResponse.json({ ok: false, error: "Request not found" }, { status: 404 })

  // 'completed' = already claimed for delivery (by the webhook, an earlier verify, or the reconciler).
  if (pending.status === "completed") return NextResponse.json({ ok: true, status: "fulfilled" })
  if (pending.status === "failed") return NextResponse.json({ ok: true, status: "delivery_failed" })

  const status = await settleWhatsappOrder(pending.order_id).catch(() => "pending" as const)
  return NextResponse.json({ ok: true, status })
}

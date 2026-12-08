import { NextResponse } from "next/server"
import { z } from "zod"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"
import { makeFinvedexOrderId } from "@/lib/server/finvedex"
import { notifyGuestRefunded } from "@/lib/server/refund-requests"

type RefundRow = {
  id: string
  user_id: string | null
  amount: string | number
  description: string
  registration_number: string | null
  payment_method: string | null
  gateway_order_id: string | null
  refund_status: "due" | "refunded"
  refund_note: string | null
  refunded_at: string | null
  created_at: string
  wa_phone?: string | null
  user_name?: string | null
  user_phone?: string | null
}

function phoneFromDescription(description: string) {
  const match = (description || "").match(/(?:\+?91)?\d{10}\b/)
  return match ? match[0] : ""
}

async function requireAdmin() {
  const user = await getCurrentUser().catch(() => null)
  return user?.role === "admin" ? user : null
}

const SELECT_COLUMNS = `t.id, t.user_id, t.amount, t.description, t.registration_number, t.payment_method, t.gateway_order_id,
  t.refund_status, t.refund_note, t.refunded_at, t.created_at, u.name AS user_name, u.phone AS user_phone`

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const where = "WHERE t.refund_status IN ('due', 'refunded') ORDER BY t.refund_status = 'due' DESC, t.created_at DESC LIMIT 500"
  let rows: RefundRow[]
  try {
    rows = await dbQuery<RefundRow>(
      `SELECT ${SELECT_COLUMNS}, w.phone AS wa_phone FROM transactions t
         LEFT JOIN users u ON u.id = t.user_id
         LEFT JOIN whatsapp_pending_requests w ON w.order_id = t.gateway_order_id ${where}`,
    )
  } catch {
    // whatsapp_pending_requests only exists once a WhatsApp order has been placed.
    rows = await dbQuery<RefundRow>(`SELECT ${SELECT_COLUMNS} FROM transactions t LEFT JOIN users u ON u.id = t.user_id ${where}`)
  }

  const refunds = rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    amount: Math.abs(Number(r.amount)),
    description: r.description,
    registrationNumber: r.registration_number,
    channel: r.wa_phone || r.description?.startsWith("WhatsApp") ? "WhatsApp" : "Website",
    customer: r.user_id ? r.user_name || "Registered user" : "Guest",
    phone: (r.wa_phone || r.user_phone || phoneFromDescription(r.description) || "").replace(/^\+?91(?=\d{10}$)/, ""),
    paymentMethod: r.payment_method,
    finvedexOrderId: r.payment_method === "finvedex" ? r.gateway_order_id || makeFinvedexOrderId(r.id) : null,
    status: r.refund_status,
    note: r.refund_note,
    refundedAt: r.refunded_at,
  }))

  return NextResponse.json({ ok: true, refunds })
}

const ActionSchema = z.object({
  transactionId: z.string().min(10),
  action: z.enum(["refunded", "dismiss"]),
  note: z.string().max(200).optional(),
})

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const parsed = ActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })
  const { transactionId, action, note } = parsed.data

  const result =
    action === "refunded"
      ? ((await dbQuery(
          "UPDATE transactions SET refund_status = 'refunded', refunded_at = NOW(), refund_note = ? WHERE id = ? AND refund_status = 'due'",
          [note?.trim() || "Refunded via Finvedex dashboard", transactionId],
        )) as any)
      : // The customer did get their document (e.g. sent manually), so no refund is owed.
        ((await dbQuery(
          "UPDATE transactions SET refund_status = 'none', delivered_at = COALESCE(delivered_at, NOW()), refund_note = ? WHERE id = ? AND refund_status = 'due'",
          [note?.trim() || "Dismissed by admin — delivered", transactionId],
        )) as any)

  if (!result?.affectedRows) return NextResponse.json({ ok: false, error: "Order not found or already handled" }, { status: 409 })
  // Tell the guest on WhatsApp that the bank refund is done.
  if (action === "refunded") await notifyGuestRefunded(transactionId)
  return NextResponse.json({ ok: true })
}

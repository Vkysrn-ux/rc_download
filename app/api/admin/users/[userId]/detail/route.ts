import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"

export async function GET(_req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const admin = await getCurrentUser()
  if (!admin || admin.role !== "admin") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const { userId } = await ctx.params
  if (!userId) return NextResponse.json({ ok: false, error: "Invalid user" }, { status: 400 })

  // Vehicle lookup history grouped by registration number
  const vehicles = await dbQuery<{
    registration_number: string
    total_attempts: string | number
    successful: string | number
    failed: string | number
    last_tried_at: string
    amount_spent: string | number
  }>(
    `SELECT
       a.registration_number,
       COUNT(*)                                AS total_attempts,
       SUM(a.outcome = 'success')              AS successful,
       SUM(a.outcome = 'failure')              AS failed,
       MAX(a.created_at)                       AS last_tried_at,
       COALESCE(SUM(t.amount), 0)              AS amount_spent
     FROM rc_api_calls a
     LEFT JOIN transactions t
       ON t.user_id = a.user_id
       AND t.registration_number = a.registration_number
       AND t.type = 'download'
       AND t.status = 'completed'
     WHERE a.user_id = ?
     GROUP BY a.registration_number
     ORDER BY last_tried_at DESC`,
    [userId],
  )

  // Full transaction list
  const transactions = await dbQuery<{
    id: string
    type: "recharge" | "download"
    amount: string | number
    status: "pending" | "completed" | "failed"
    payment_method: string | null
    description: string
    registration_number: string | null
    created_at: string
  }>(
    `SELECT id, type, amount, status, payment_method, description, registration_number, created_at
     FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 200`,
    [userId],
  )

  return NextResponse.json({
    ok: true,
    vehicles: vehicles.map((v) => ({
      registrationNumber: v.registration_number,
      totalAttempts: Number(v.total_attempts),
      successful: Number(v.successful),
      failed: Number(v.failed),
      lastTriedAt: v.last_tried_at,
      amountSpent: Number(v.amount_spent),
    })),
    transactions: transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amount: Number(t.amount),
      status: t.status,
      paymentMethod: t.payment_method,
      description: t.description,
      registrationNumber: t.registration_number,
      createdAt: t.created_at,
    })),
  })
}

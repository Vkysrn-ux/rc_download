import { NextResponse } from "next/server"
import { z } from "zod"

import { getCurrentUser } from "@/lib/server/session"
import { listInsuranceLeads, updateInsuranceLead } from "@/lib/server/insurance"

async function requireAdmin() {
  const user = await getCurrentUser().catch(() => null)
  return user?.role === "admin" ? user : null
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const rows = await listInsuranceLeads()
  const leads = rows.map((r: any) => ({
    id: r.id,
    createdAt: r.created_at,
    registrationNumber: r.registration_number,
    name: r.name,
    phone: r.phone,
    account: r.user_name ? `${r.user_name}${r.user_email ? ` · ${r.user_email}` : ""}` : null,
    vehicle: r.vehicle,
    currentInsurer: r.current_insurer,
    policyExpiry: r.policy_expiry,
    status: r.status,
    note: r.note,
    bonusAmount: r.bonus_amount === null ? null : Number(r.bonus_amount),
    bonusCreditedAt: r.bonus_credited_at,
  }))
  return NextResponse.json({ ok: true, leads })
}

const UpdateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "contacted", "sold", "lost"]),
  note: z.string().max(500).optional(),
})

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const parsed = UpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })
  try {
    const result = await updateInsuranceLead(parsed.data)
    return NextResponse.json({ ok: true, ...result })
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Update failed" }, { status: 400 })
  }
}

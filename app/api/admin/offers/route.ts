import { NextResponse } from "next/server"
import { z } from "zod"
import crypto from "crypto"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"
import { ensureOfferTables, normalizeOfferCode } from "@/lib/server/offers"

async function requireAdmin() {
  const user = await getCurrentUser().catch(() => null)
  return user?.role === "admin" ? user : null
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  await ensureOfferTables()

  const offers = await dbQuery<any>(
    `SELECT o.*,
            COALESCE(SUM(r.status = 'credited'), 0) AS used_count,
            COALESCE(SUM(CASE WHEN r.status = 'credited' THEN r.bonus_amount END), 0) AS bonus_paid,
            COALESCE(SUM(CASE WHEN r.status = 'credited' THEN r.recharge_amount END), 0) AS recharge_total,
            COALESCE(SUM(r.status = 'reserved'), 0) AS pending_count
       FROM offers o LEFT JOIN offer_redemptions r ON r.offer_id = o.id
      GROUP BY o.id ORDER BY o.created_at DESC`,
  )
  const recent = await dbQuery<any>(
    `SELECT r.created_at, r.credited_at, r.status, r.recharge_amount, r.bonus_amount, o.code, u.name, u.phone
       FROM offer_redemptions r JOIN offers o ON o.id = r.offer_id LEFT JOIN users u ON u.id = r.user_id
      WHERE r.status <> 'reserved' OR r.created_at > NOW() - INTERVAL 1 DAY
      ORDER BY r.created_at DESC LIMIT 100`,
  )

  return NextResponse.json({
    ok: true,
    offers: offers.map((o: any) => ({
      id: o.id,
      code: o.code,
      title: o.title,
      bonusPercent: Number(o.bonus_percent),
      maxBonus: Number(o.max_bonus),
      minRecharge: Number(o.min_recharge),
      rechargeNumber: o.recharge_number === null ? null : Number(o.recharge_number),
      newCustomersSince: o.new_customers_since,
      startsAt: o.starts_at,
      endsAt: o.ends_at,
      isActive: Boolean(o.is_active),
      maxRedemptions: o.max_redemptions === null ? null : Number(o.max_redemptions),
      usedCount: Number(o.used_count),
      pendingCount: Number(o.pending_count),
      bonusPaid: Number(o.bonus_paid),
      rechargeTotal: Number(o.recharge_total),
    })),
    redemptions: recent.map((r: any) => ({
      createdAt: r.created_at,
      creditedAt: r.credited_at,
      status: r.status,
      code: r.code,
      name: r.name,
      phone: r.phone,
      rechargeAmount: Number(r.recharge_amount),
      bonusAmount: Number(r.bonus_amount),
    })),
  })
}

const CreateSchema = z.object({
  code: z.string().trim().min(3).max(32),
  title: z.string().trim().min(3).max(255),
  bonusPercent: z.number().gt(0).max(100),
  maxBonus: z.number().gt(0).max(10000),
  minRecharge: z.number().min(1).max(100000),
  rechargeNumber: z.number().int().min(1).max(20).nullable(),
  newCustomersOnly: z.boolean(),
  newCustomersSince: z.string().optional(),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
  maxRedemptions: z.number().int().min(1).nullable().optional(),
})

/** Dates arrive as YYYY-MM-DD from the form; offers run in India time, so start = 00:00 IST, end = 23:59:59 IST. */
function istDate(value: string, endOfDay: boolean) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}+05:30`)
    : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  await ensureOfferTables()

  const parsed = CreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Please fill every field correctly." }, { status: 400 })
  const p = parsed.data

  const code = normalizeOfferCode(p.code)
  if (code.length < 3) return NextResponse.json({ ok: false, error: "Code must have at least 3 letters/numbers." }, { status: 400 })
  const startsAt = istDate(p.startsAt, false)
  const endsAt = istDate(p.endsAt, true)
  if (!startsAt || !endsAt || endsAt <= startsAt) {
    return NextResponse.json({ ok: false, error: "End date must be after the start date." }, { status: 400 })
  }
  const newSince = p.newCustomersOnly ? istDate(p.newCustomersSince || p.startsAt, false) : null

  try {
    await dbQuery(
      `INSERT INTO offers (id, code, title, bonus_percent, max_bonus, min_recharge, recharge_number, new_customers_since,
                           starts_at, ends_at, is_active, max_redemptions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [crypto.randomUUID(), code, p.title, p.bonusPercent, p.maxBonus, p.minRecharge, p.rechargeNumber, newSince, startsAt, endsAt, p.maxRedemptions ?? null],
    )
  } catch (err: any) {
    if (err?.code === "ER_DUP_ENTRY") return NextResponse.json({ ok: false, error: `Code ${code} already exists.` }, { status: 409 })
    throw err
  }
  return NextResponse.json({ ok: true, code })
}

const PatchSchema = z.object({ id: z.string().min(10), isActive: z.boolean() })

export async function PATCH(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  await ensureOfferTables()
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })
  await dbQuery("UPDATE offers SET is_active = ? WHERE id = ?", [parsed.data.isActive ? 1 : 0, parsed.data.id])
  return NextResponse.json({ ok: true })
}

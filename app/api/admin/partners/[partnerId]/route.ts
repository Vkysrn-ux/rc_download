import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"
import { z } from "zod"
import crypto from "crypto"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery, dbTransaction } from "@/lib/server/db"
import { generatePartnerKey } from "@/lib/server/partners"

type Ctx = { params: Promise<{ partnerId: string }> }

async function requireAdmin() {
  const user = await getCurrentUser().catch(() => null)
  return user?.role === "admin" ? user : null
}

/** Daily usage for the last N days, plus top-up history. */
export async function GET(req: NextRequest, ctx: Ctx) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const { partnerId } = await ctx.params
  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days") || 30), 1), 366)

  const daily = await dbQuery<any>(
    `SELECT DATE(created_at) AS day, COUNT(*) AS hits,
            SUM(outcome = 'success') AS success, SUM(outcome = 'success' AND source = 'cache') AS cached,
            SUM(outcome = 'success' AND source = 'provider') AS live, SUM(outcome = 'not_found') AS not_found,
            SUM(outcome = 'failed') AS failed, SUM(outcome = 'rejected') AS rejected, SUM(charged) AS charged
       FROM api_partner_calls
      WHERE partner_id = ? AND created_at >= CURDATE() - INTERVAL ? DAY
      GROUP BY DATE(created_at) ORDER BY day DESC`,
    [partnerId, days - 1],
  )
  const topups = await dbQuery<any>(
    "SELECT amount, note, created_at FROM api_partner_topups WHERE partner_id = ? ORDER BY created_at DESC LIMIT 50",
    [partnerId],
  )

  return NextResponse.json({
    ok: true,
    daily: daily.map((d) => ({
      day: d.day,
      hits: Number(d.hits),
      success: Number(d.success || 0),
      cached: Number(d.cached || 0),
      live: Number(d.live || 0),
      notFound: Number(d.not_found || 0),
      failed: Number(d.failed || 0),
      rejected: Number(d.rejected || 0),
      charged: Number(d.charged || 0),
    })),
    topups: topups.map((t) => ({ amount: Number(t.amount), note: t.note, createdAt: t.created_at })),
  })
}

const PatchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("topup"), amount: z.number().positive().max(1000000), note: z.string().max(200).optional() }),
  z.object({ action: z.literal("price"), pricePerHit: z.number().min(0).max(10000) }),
  z.object({ action: z.literal("active"), isActive: z.boolean() }),
  z.object({ action: z.literal("rotate-key") }),
])

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const { partnerId } = await ctx.params
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })
  const input = parsed.data

  const exists = await dbQuery<{ id: string }>("SELECT id FROM api_partners WHERE id = ?", [partnerId])
  if (!exists[0]) return NextResponse.json({ ok: false, error: "Partner not found" }, { status: 404 })

  if (input.action === "topup") {
    await dbTransaction(async (conn) => {
      await conn.query("UPDATE api_partners SET balance = balance + ?, low_balance_alert_at = NULL WHERE id = ?", [input.amount, partnerId])
      await conn.query("INSERT INTO api_partner_topups (id, partner_id, amount, note, created_by) VALUES (?, ?, ?, ?, ?)", [
        crypto.randomUUID(),
        partnerId,
        input.amount,
        input.note?.trim() || null,
        admin.id,
      ])
    })
    return NextResponse.json({ ok: true })
  }

  if (input.action === "price") {
    await dbQuery("UPDATE api_partners SET price_per_hit = ? WHERE id = ?", [input.pricePerHit, partnerId])
    return NextResponse.json({ ok: true })
  }

  if (input.action === "active") {
    await dbQuery("UPDATE api_partners SET is_active = ? WHERE id = ?", [input.isActive ? 1 : 0, partnerId])
    return NextResponse.json({ ok: true })
  }

  // rotate-key: the old key stops working immediately.
  const { key, hash, prefix } = generatePartnerKey()
  await dbQuery("UPDATE api_partners SET api_key_hash = ?, key_prefix = ? WHERE id = ?", [hash, prefix, partnerId])
  return NextResponse.json({ ok: true, apiKey: key })
}

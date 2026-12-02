import { NextResponse } from "next/server"
import { z } from "zod"
import crypto from "crypto"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"
import { generatePartnerKey } from "@/lib/server/partners"

async function requireAdmin() {
  const user = await getCurrentUser().catch(() => null)
  return user?.role === "admin" ? user : null
}

const usageColumns = (range: string) => `
  SUM(c.created_at >= ${range}) AS hits,
  SUM(c.created_at >= ${range} AND c.outcome = 'success') AS success,
  SUM(c.created_at >= ${range} AND c.outcome = 'success' AND c.source = 'cache') AS cached,
  SUM(c.created_at >= ${range} AND c.outcome = 'success' AND c.source = 'provider') AS live,
  SUM(c.created_at >= ${range} AND c.outcome = 'not_found') AS not_found,
  SUM(c.created_at >= ${range} AND c.outcome = 'failed') AS failed,
  SUM(c.created_at >= ${range} AND c.outcome = 'rejected') AS rejected,
  SUM(CASE WHEN c.created_at >= ${range} THEN c.charged ELSE 0 END) AS charged`

function pickUsage(row: any, prefix: string) {
  const n = (k: string) => Number(row[`${prefix}_${k}`] || 0)
  return {
    hits: n("hits"),
    success: n("success"),
    cached: n("cached"),
    live: n("live"),
    notFound: n("not_found"),
    failed: n("failed"),
    rejected: n("rejected"),
    charged: n("charged"),
  }
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const today = "CURDATE()"
  const month = "DATE_FORMAT(CURDATE(), '%Y-%m-01')"
  const prefixed = (sql: string, prefix: string) => sql.replace(/ AS (\w+)/g, ` AS ${prefix}_$1`)

  const rows = await dbQuery<any>(
    `SELECT p.id, p.name, p.key_prefix, p.price_per_hit, p.balance, p.is_active, p.created_at,
            ${prefixed(usageColumns(today), "today")},
            ${prefixed(usageColumns(month), "month")},
            ${prefixed(usageColumns("'1970-01-01'"), "all")}
       FROM api_partners p LEFT JOIN api_partner_calls c ON c.partner_id = p.id
      GROUP BY p.id ORDER BY p.created_at`,
  )

  const partners = rows.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    pricePerHit: Number(r.price_per_hit),
    balance: Number(r.balance),
    isActive: Number(r.is_active) === 1,
    createdAt: r.created_at,
    today: pickUsage(r, "today"),
    month: pickUsage(r, "month"),
    allTime: pickUsage(r, "all"),
  }))

  return NextResponse.json({ ok: true, partners })
}

const CreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  pricePerHit: z.number().min(0).max(10000),
})

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const parsed = CreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Enter a name and a price per hit" }, { status: 400 })

  const { key, hash, prefix } = generatePartnerKey()
  const id = crypto.randomUUID()
  await dbQuery("INSERT INTO api_partners (id, name, api_key_hash, key_prefix, price_per_hit) VALUES (?, ?, ?, ?, ?)", [
    id,
    parsed.data.name,
    hash,
    prefix,
    parsed.data.pricePerHit,
  ])

  // The only time the full key is ever returned.
  return NextResponse.json({ ok: true, id, apiKey: key })
}

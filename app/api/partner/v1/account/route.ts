import { NextResponse } from "next/server"
import { dbQuery } from "@/lib/server/db"
import { authenticatePartner } from "@/lib/server/partners"

/**
 * Lets a partner see its own account: balance, price, and how many lookups it was charged for.
 * Auth: the same `X-API-Key` used for lookups. Only charged (successful) lookups are counted, and
 * nothing about our RC sources is exposed.
 */
export async function GET(req: Request) {
  const partner = await authenticatePartner(req).catch(() => null)
  if (!partner) return NextResponse.json({ ok: false, error: "Invalid or missing API key" }, { status: 401 })

  const [row] = await dbQuery<any>(
    `SELECT
       SUM(created_at >= CURDATE()) AS today_hits,
       SUM(CASE WHEN created_at >= CURDATE() THEN charged ELSE 0 END) AS today_charged,
       SUM(created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')) AS month_hits,
       SUM(CASE WHEN created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01') THEN charged ELSE 0 END) AS month_charged,
       COUNT(*) AS all_hits,
       COALESCE(SUM(charged), 0) AS all_charged
     FROM api_partner_calls
     WHERE partner_id = ? AND outcome = 'success'`,
    [partner.id],
  )

  const price = Number(partner.price_per_hit)
  const balance = Number(partner.balance)
  const usage = (hits: unknown, charged: unknown) => ({ lookups: Number(hits || 0), amountUsed: Number(charged || 0) })

  return NextResponse.json({
    ok: true,
    name: partner.name,
    pricePerLookup: price,
    balance,
    lookupsLeft: price > 0 ? Math.floor(balance / price) : null,
    today: usage(row?.today_hits, row?.today_charged),
    thisMonth: usage(row?.month_hits, row?.month_charged),
    allTime: usage(row?.all_hits, row?.all_charged),
  })
}

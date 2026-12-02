import crypto from "crypto"
import { dbQuery } from "@/lib/server/db"
import { sha256Hex } from "@/lib/server/security"
import { notifyOwner } from "@/lib/server/order-alerts"

export type Partner = {
  id: string
  name: string
  price_per_hit: string | number
  balance: string | number
  is_active: number
}

/** A new secret key. Only its hash is stored; the key itself is shown to the admin once. */
export function generatePartnerKey() {
  const key = `vrd_live_${crypto.randomBytes(24).toString("hex")}`
  return { key, hash: sha256Hex(key), prefix: key.slice(0, 13) }
}

function keyFromRequest(req: Request) {
  const header = req.headers.get("x-api-key") || ""
  if (header.trim()) return header.trim()
  const auth = req.headers.get("authorization") || ""
  return auth.replace(/^Bearer\s+/i, "").trim()
}

export async function authenticatePartner(req: Request): Promise<Partner | null> {
  const key = keyFromRequest(req)
  if (!key.startsWith("vrd_live_")) return null
  const rows = await dbQuery<Partner>(
    "SELECT id, name, price_per_hit, balance, is_active FROM api_partners WHERE api_key_hash = ? LIMIT 1",
    [sha256Hex(key)],
  )
  const partner = rows[0]
  return partner && Number(partner.is_active) === 1 ? partner : null
}

/** Deducts one hit atomically; null means the balance can't cover it. */
export async function chargePartner(partner: Partner): Promise<{ charged: number; balance: number } | null> {
  const price = Number(partner.price_per_hit)
  if (!(price > 0)) {
    const rows = await dbQuery<{ balance: string }>("SELECT balance FROM api_partners WHERE id = ?", [partner.id])
    return { charged: 0, balance: Number(rows[0]?.balance ?? 0) }
  }
  const result = (await dbQuery("UPDATE api_partners SET balance = balance - ? WHERE id = ? AND balance >= ?", [
    price,
    partner.id,
    price,
  ])) as any
  if (!result?.affectedRows) return null
  const rows = await dbQuery<{ balance: string }>("SELECT balance FROM api_partners WHERE id = ?", [partner.id])
  return { charged: price, balance: Number(rows[0]?.balance ?? 0) }
}

export async function hasBalanceForHit(partner: Partner) {
  const price = Number(partner.price_per_hit)
  return !(price > 0) || Number(partner.balance) >= price
}

export async function logPartnerCall(entry: {
  partnerId: string
  service: string
  query: string | null
  outcome: "success" | "not_found" | "failed" | "rejected"
  source?: "cache" | "provider" | null
  charged?: number
  balanceAfter?: number | null
  error?: string | null
}) {
  await dbQuery(
    `INSERT INTO api_partner_calls (id, partner_id, service, query, outcome, source, charged, balance_after, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      entry.partnerId,
      entry.service,
      entry.query,
      entry.outcome,
      entry.source ?? null,
      entry.charged ?? 0,
      entry.balanceAfter ?? null,
      entry.error ? entry.error.slice(0, 255) : null,
    ],
  ).catch((err) => console.error("[partners] logging call failed:", err?.message))
}

const LOW_BALANCE_HITS = 20
const LOW_BALANCE_ALERT_HOURS = 6

/** WhatsApp the owner when a partner is about to run out (or has), at most once every few hours. */
export async function alertLowBalance(partner: Partner, balance: number) {
  const price = Number(partner.price_per_hit)
  if (!(price > 0) || balance >= price * LOW_BALANCE_HITS) return
  const claim = (await dbQuery(
    `UPDATE api_partners SET low_balance_alert_at = NOW()
      WHERE id = ? AND (low_balance_alert_at IS NULL OR low_balance_alert_at < NOW() - INTERVAL ${LOW_BALANCE_ALERT_HOURS} HOUR)`,
    [partner.id],
  ).catch(() => null)) as any
  if (!claim?.affectedRows) return
  const hitsLeft = Math.floor(balance / price)
  await notifyOwner(
    hitsLeft > 0
      ? `💳 *API partner balance low* — ${partner.name}\nBalance ₹${balance.toFixed(2)} (about ${hitsLeft} lookups left at ₹${price}/hit).\nTop up in Admin → API Partners.`
      : `⛔ *API partner out of balance* — ${partner.name}\nTheir RC lookups are being refused. Top up in Admin → API Partners.`,
  )
}

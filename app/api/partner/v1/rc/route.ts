import { NextResponse } from "next/server"
import { ExternalApiError, lookupRcForPaidOrder, normalizeRegistration, storeRcResult } from "@/lib/server/rc-lookup"
import { alertLowBalance, authenticatePartner, chargePartner, hasBalanceForHit, logPartnerCall } from "@/lib/server/partners"

/**
 * Partner RC lookup. Auth: `X-API-Key: vrd_live_...` (or `Authorization: Bearer ...`).
 * Body: { "registrationNumber": "TN01AB1234" }.
 * 200 → the RC in our normalized shape (+ `_meta`); 404 → vehicle not found (not charged);
 * 402 → balance too low; 503 → RC sources unavailable (not charged).
 * Each successful lookup, cached or live, is charged price_per_hit from the partner's prepaid balance.
 */
export async function POST(req: Request) {
  const partner = await authenticatePartner(req).catch(() => null)
  if (!partner) return NextResponse.json({ ok: false, error: "Invalid or missing API key" }, { status: 401 })

  const body = await req.json().catch(() => null)
  const raw = String(body?.registrationNumber ?? body?.vrn ?? body?.id_number ?? body?.vehicle_number ?? "")
  const registrationNumber = normalizeRegistration(raw)
  if (!/^[A-Z0-9]{4,12}$/.test(registrationNumber)) {
    return NextResponse.json({ ok: false, error: "Invalid registrationNumber" }, { status: 400 })
  }

  if (!(await hasBalanceForHit(partner))) {
    await logPartnerCall({ partnerId: partner.id, service: "rc", query: registrationNumber, outcome: "rejected", error: "Insufficient balance" })
    await alertLowBalance(partner, Number(partner.balance))
    return NextResponse.json({ ok: false, error: "Insufficient API balance" }, { status: 402 })
  }

  let result: Awaited<ReturnType<typeof lookupRcForPaidOrder>>
  try {
    result = await lookupRcForPaidOrder(registrationNumber, { userId: null })
  } catch (error: any) {
    const notFound = error instanceof ExternalApiError && error.status === 404
    await logPartnerCall({
      partnerId: partner.id,
      service: "rc",
      query: registrationNumber,
      outcome: notFound ? "not_found" : "failed",
      error: notFound ? null : String(error?.message || "lookup failed"),
    })
    return notFound
      ? NextResponse.json({ ok: false, error: "Vehicle not found" }, { status: 404 })
      : NextResponse.json({ ok: false, error: "RC sources temporarily unavailable" }, { status: 503 })
  }

  if (!result) {
    await logPartnerCall({ partnerId: partner.id, service: "rc", query: registrationNumber, outcome: "not_found" })
    return NextResponse.json({ ok: false, error: "Vehicle not found" }, { status: 404 })
  }

  const charge = await chargePartner(partner)
  if (!charge) {
    await logPartnerCall({ partnerId: partner.id, service: "rc", query: registrationNumber, outcome: "rejected", error: "Insufficient balance" })
    await alertLowBalance(partner, 0)
    return NextResponse.json({ ok: false, error: "Insufficient API balance" }, { status: 402 })
  }

  const source = result.provider === "cache" ? "cache" : "provider"
  await storeRcResult(result.registrationNumber, null, result.data, result.provider, result.providerRef).catch(() => {})
  await logPartnerCall({
    partnerId: partner.id,
    service: "rc",
    query: registrationNumber,
    outcome: "success",
    source,
    charged: charge.charged,
    balanceAfter: charge.balance,
  })
  await alertLowBalance(partner, charge.balance)

  return NextResponse.json({ ...result.data, _meta: { source, charged: charge.charged, balance: charge.balance } })
}

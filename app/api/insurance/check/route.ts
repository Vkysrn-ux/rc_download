import { NextResponse } from "next/server"

import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"
import { ExternalApiError, normalizeRegistration } from "@/lib/server/rc-lookup"
import { WalletError, chargeWalletForDownload } from "@/lib/server/wallet"
import { getInsuranceReport } from "@/lib/server/insurance"
import { INSURANCE_CHECK_PRICE_INR } from "@/lib/pricing"

// Registered users only, ₹5 from the wallet — charged only when insurance details are actually found.

export async function GET(req: Request) {
  const url = new URL(req.url)
  const reg = normalizeRegistration(url.searchParams.get("registrationNumber") || "")
  if (reg.length < 4 || reg.length > 32 || !/^[A-Z0-9]+$/.test(reg)) {
    return NextResponse.json({ ok: false, error: "Enter a valid vehicle number" }, { status: 400 })
  }

  const user = await getCurrentUser().catch(() => null)
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Please register or log in to check insurance status.", requiresLogin: true },
      { status: 401 },
    )
  }

  try {
    // Check the balance before spending a provider lookup.
    const balances = await dbQuery<{ wallet_balance: string | number }>("SELECT wallet_balance FROM users WHERE id = ? LIMIT 1", [
      user.id,
    ])
    if (Number(balances[0]?.wallet_balance ?? 0) < INSURANCE_CHECK_PRICE_INR) {
      return NextResponse.json(
        { ok: false, error: `Insufficient wallet balance. Insurance check costs ₹${INSURANCE_CHECK_PRICE_INR}.`, needsRecharge: true },
        { status: 402 },
      )
    }

    const report = await getInsuranceReport(reg, user.id)
    if (!report) return NextResponse.json({ ok: false, error: "Vehicle not found. Please check the number." }, { status: 404 })

    if (!report.validUpto && !report.insurer) {
      // Nothing to show, so nothing charged.
      return NextResponse.json({ ok: true, walletCharged: false, data: report, message: "Insurance details are not available on RTO records for this vehicle." })
    }

    const charged = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: reg,
      price: INSURANCE_CHECK_PRICE_INR,
      description: `Insurance Status Check - ${reg}`,
    })
    return NextResponse.json({ ok: true, walletCharged: true, walletBalance: charged.walletBalance, data: report })
  } catch (error: any) {
    if (error instanceof WalletError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status })
    if (error instanceof ExternalApiError) {
      const status = [400, 404, 503].includes(error.status) ? error.status : 502
      return NextResponse.json({ ok: false, error: status === 503 ? "Server busy, please try again in a few minutes." : error.message }, { status })
    }
    console.error("[insurance/check]", error?.message || error)
    return NextResponse.json({ ok: false, error: "Insurance check failed" }, { status: 500 })
  }
}

import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/server/session"
import { getReferralStats } from "@/lib/server/referral"

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const stats = await getReferralStats(user.id)
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://vehiclercdownload.com"
  const referralLink = stats.referralCode ? `${baseUrl}/signup?ref=${stats.referralCode}` : null

  return NextResponse.json({ ok: true, ...stats, referralLink })
}

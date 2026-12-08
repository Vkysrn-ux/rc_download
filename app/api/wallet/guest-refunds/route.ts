import { NextResponse } from "next/server"
import { z } from "zod"
import { getCurrentUser } from "@/lib/server/session"
import { getClaimableSummary, sendClaimOtp, verifyClaimOtp } from "@/lib/server/guest-refunds"

/** GET: failed guest orders paid from this account's mobile number that can be moved into the wallet. */
export async function GET() {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const summary = await getClaimableSummary(user.phone).catch(() => ({ count: 0, total: 0, orders: [] }))
  return NextResponse.json({ ok: true, ...summary })
}

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send") }),
  z.object({ action: z.literal("verify"), otp: z.string().trim().regex(/^\d{4,8}$/) }),
])

/** POST {action:"send"} sends a WhatsApp OTP; {action:"verify", otp} credits the refunds to the wallet. */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  const parsed = ActionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

  const result = parsed.data.action === "send" ? await sendClaimOtp(user) : await verifyClaimOtp(user, parsed.data.otp)
  return NextResponse.json(result, { status: result.ok ? 200 : 400 })
}

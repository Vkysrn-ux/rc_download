import { NextResponse } from "next/server"
import { z } from "zod"
import { getCurrentUser } from "@/lib/server/session"
import { checkOffer, listActiveOffersFor } from "@/lib/server/offers"

/** GET: offers the signed-in user can use now. POST {code, amount}: check a code before paying. */
export async function GET() {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ ok: true, offers: [] })
  const offers = await listActiveOffersFor(user.id).catch(() => [])
  return NextResponse.json({ ok: true, offers })
}

const CheckSchema = z.object({ code: z.string().trim().min(1).max(40), amount: z.number().positive().max(100000) })

export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ ok: false, error: "Please log in to use an offer code." }, { status: 401 })
  const parsed = CheckSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

  const result = await checkOffer(user.id, parsed.data.code, parsed.data.amount)
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error })
  return NextResponse.json({ ok: true, code: result.offer.code, bonus: result.bonus, message: result.message })
}

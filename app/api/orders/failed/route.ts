import { NextResponse } from "next/server"
import { z } from "zod"
import { alertOrderFailure } from "@/lib/server/order-alerts"

const Schema = z.object({
  transactionId: z.string().min(10).max(64),
  reason: z.string().max(120).optional(),
})

/**
 * Called by the website once it stops retrying a paid order. alertOrderFailure only alerts for a completed,
 * undelivered order, and only once, so this can't be used to spam the owner.
 */
export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 })
  await alertOrderFailure(parsed.data.transactionId, `Website: ${parsed.data.reason || "RC fetch failed after payment"}`)
  return NextResponse.json({ ok: true })
}

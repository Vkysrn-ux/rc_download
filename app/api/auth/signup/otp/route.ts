import { NextResponse } from "next/server"
import { z } from "zod"
import { dbQuery } from "@/lib/server/db"
import { normalizeSignupPhone, sendWaOtp } from "@/lib/server/wa-otp"

const Schema = z.object({
  phone: z.string().trim().min(1).max(32),
  email: z.string().email().optional(),
})

/** Step 1 of sign-up: send a WhatsApp code to the mobile number. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = Schema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

  const phone = normalizeSignupPhone(parsed.data.phone)
  if (!phone) {
    return NextResponse.json({ ok: false, error: "Please enter a valid 10-digit mobile number." }, { status: 400 })
  }

  const taken = await dbQuery<{ id: string }>("SELECT id FROM users WHERE phone = ? LIMIT 1", [phone])
  if (taken[0]) return NextResponse.json({ ok: false, error: "Mobile number already exists" }, { status: 409 })
  if (parsed.data.email) {
    const emailTaken = await dbQuery<{ id: string }>("SELECT id FROM users WHERE email = ? LIMIT 1", [
      parsed.data.email.toLowerCase().trim(),
    ])
    if (emailTaken[0]) return NextResponse.json({ ok: false, error: "Email already exists" }, { status: 409 })
  }

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown"
  const result = await sendWaOtp("signup", `signup:${phone}`, phone, ip)
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true, phone })
}

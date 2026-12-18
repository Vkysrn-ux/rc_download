import { NextResponse } from "next/server"
import { z } from "zod"
import { dbQuery } from "@/lib/server/db"
import { phoneCandidates, phoneInSql } from "@/lib/server/phone"
import { sendWaOtp } from "@/lib/server/wa-otp"

const Schema = z.object({ identifier: z.string().trim().min(1).max(255) })

/** Step 1 of password-free login: send a WhatsApp code to the account's mobile number. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = Schema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

  const identifier = parsed.data.identifier.trim()
  const email = z.string().email().safeParse(identifier)
  type Row = { id: string; phone: string | null; is_active: number }
  let users: Row[] = []
  if (email.success) {
    users = await dbQuery<Row>("SELECT id, phone, is_active FROM users WHERE email = ? LIMIT 1", [
      email.data.toLowerCase().trim(),
    ])
  } else {
    const candidates = phoneCandidates(identifier)
    if (candidates.length) {
      users = await dbQuery<Row>(
        `SELECT id, phone, is_active FROM users WHERE ${phoneInSql(candidates)} ORDER BY is_active DESC LIMIT 1`,
        candidates,
      )
    }
  }

  const user = users[0]
  if (!user) return NextResponse.json({ ok: false, error: "No account found with this number. Please sign up." }, { status: 404 })
  if (!user.is_active) return NextResponse.json({ ok: false, error: "This account is blocked. Please contact support." }, { status: 403 })
  const digits = (user.phone || "").replace(/\D/g, "")
  if (digits.length < 10) {
    return NextResponse.json({ ok: false, error: "No mobile number on this account. Please log in with your password." }, { status: 400 })
  }
  const phone = digits.length === 10 ? `+91${digits}` : `+${digits}`

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown"
  const result = await sendWaOtp("login", `login:${user.id}`, phone, ip)
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true, sentTo: `${phone.slice(0, 3)}******${phone.slice(-4)}` })
}

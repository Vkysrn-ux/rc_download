import { NextResponse } from "next/server"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { dbQuery } from "@/lib/server/db"
import { phoneCandidates, phoneInSql } from "@/lib/server/phone"
import { setSessionCookie } from "@/lib/server/session"
import { verifyWaOtp } from "@/lib/server/wa-otp"

const LoginSchema = z.object({
  identifier: z.string().trim().min(1).max(255),
  // Either the WhatsApp code (default) or the password
  password: z.string().min(1).optional(),
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
}).refine((v) => v.password || v.otp, { message: "Enter the WhatsApp code or your password" })

const getPhoneCandidates = phoneCandidates

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const parsed = LoginSchema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

    const otp = parsed.data.otp
    const identifier = parsed.data.identifier.trim()
    const password = parsed.data.password

    const emailParsed = z.string().email().safeParse(identifier)

    type UserRow = {
      id: string
      email: string
      phone: string | null
      name: string
      password_hash: string
      role: "user" | "admin"
      wallet_balance: string | number
      email_verified_at: string | null
      is_active: number
    }

    let users: UserRow[] = []
    try {
      if (emailParsed.success) {
        const email = emailParsed.data.toLowerCase().trim()
        users = await dbQuery<UserRow>(
          "SELECT id, email, phone, name, password_hash, role, wallet_balance, email_verified_at, is_active FROM users WHERE email = ? LIMIT 1",
          [email],
        )
      } else {
        const candidates = getPhoneCandidates(identifier)
        if (candidates.length > 0) {
          users = await dbQuery<UserRow>(
            `SELECT id, email, phone, name, password_hash, role, wallet_balance, email_verified_at, is_active FROM users WHERE ${phoneInSql(candidates)} ORDER BY is_active DESC LIMIT 1`,
            candidates,
          )
        }
      }
    } catch (error: any) {
      const msg = typeof error?.message === "string" ? error.message : ""
      if (error?.code === "ER_BAD_FIELD_ERROR" && msg.toLowerCase().includes("phone")) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Database schema is outdated (missing users.phone). Apply `db/migrations/001_add_users_phone.sql` to your existing DB.",
          },
          { status: 500 },
        )
      }
      throw error
    }

    const user = users[0]
    if (!user || !user.is_active) {
      return NextResponse.json({ ok: false, error: "Invalid email/mobile or password" }, { status: 401 })
    }

    if (otp) {
      const check = await verifyWaOtp(`login:${user.id}`, otp)
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: 401 })
    } else {
      const ok = await bcrypt.compare(password || "", user.password_hash)
      if (!ok) {
        return NextResponse.json({ ok: false, error: "Invalid email/mobile or password" }, { status: 401 })
      }
    }

    await setSessionCookie(user.id)
    dbQuery("UPDATE users SET last_login_at = NOW() WHERE id = ?", [user.id]).catch(() => {})
    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        name: user.name,
        walletBalance: Number(user.wallet_balance),
        role: user.role,
      },
    })
  } catch (error: any) {
    const message = error?.message || "Login failed"
    if (typeof message === "string" && message.includes("AUTH_JWT_SECRET")) {
      return NextResponse.json(
        { ok: false, error: "Server misconfigured: missing AUTH_JWT_SECRET in .env.local" },
        { status: 500 },
      )
    }
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

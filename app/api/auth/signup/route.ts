import { NextResponse } from "next/server"
import { z } from "zod"
import bcrypt from "bcryptjs"
import crypto from "crypto"
import { dbQuery } from "@/lib/server/db"
import { createUniqueReferralCode, findUserByReferralCode, applyReferralReward } from "@/lib/server/referral"
import { REFERRAL_SIGNUP_BONUS_INR } from "@/lib/pricing"
import { normalizeSignupPhone, verifySignupOtp } from "@/lib/server/signup-otp"

const SignupSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().email(),
  phone: z.string().trim().min(1).max(32),
  password: z.string().min(6).max(200),
  refCode: z.string().trim().max(20).optional(),
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
})

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = SignupSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid input" }, { status: 400 })

  try {
    const email = parsed.data.email.toLowerCase().trim()
    const name = parsed.data.name.trim()
    const phoneRaw = parsed.data.phone.trim()
    const password = parsed.data.password
    const refCode = parsed.data.refCode?.toUpperCase().trim() || null

    const existing = await dbQuery<{ id: string }>("SELECT id FROM users WHERE email = ? LIMIT 1", [email])
    if (existing[0]) return NextResponse.json({ ok: false, error: "Email already exists" }, { status: 409 })

    const phone = normalizeSignupPhone(phoneRaw)
    if (!phone) {
      return NextResponse.json({ ok: false, error: "Please enter a valid 10-digit mobile number." }, { status: 400 })
    }

    const existingPhone = await dbQuery<{ id: string }>("SELECT id FROM users WHERE phone = ? LIMIT 1", [phone])
    if (existingPhone[0]) return NextResponse.json({ ok: false, error: "Mobile number already exists" }, { status: 409 })

    // The mobile must be confirmed with the WhatsApp code before the account and its bonus are created
    if (!parsed.data.otp) {
      return NextResponse.json({ ok: false, error: "Please enter the code sent to your WhatsApp." }, { status: 400 })
    }
    const check = await verifySignupOtp(phone, parsed.data.otp)
    if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: 400 })

    // Validate referral code if provided
    let referrerId: string | null = null
    if (refCode) {
      const referrer = await findUserByReferralCode(refCode)
      if (referrer) referrerId = referrer.id
    }

    const userId = crypto.randomUUID()
    const passwordHash = await bcrypt.hash(password, 12)
    const myReferralCode = await createUniqueReferralCode()

    // Wallet starts at 0; the welcome bonus is credited below (the referrer is paid on this user's first recharge)
    const initialBalance = 0

    await dbQuery(
      `INSERT INTO users (id, email, phone, name, password_hash, role, wallet_balance, email_verified_at, referral_code, referred_by_user_id)
       VALUES (?, ?, ?, ?, ?, 'user', ?, NOW(), ?, ?)`,
      [userId, email, phone, name, passwordHash, initialBalance, myReferralCode, referrerId],
    )

    // Credit the welcome bonus and record the referrer's pending reward (notifies referrer via WhatsApp)
    if (referrerId) {
      await applyReferralReward(userId).catch((err) => {
        console.error("[signup] referral reward failed:", err?.message)
      })
    } else {
      // No referral — still give the signup bonus
      await dbQuery(
        "UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?",
        [REFERRAL_SIGNUP_BONUS_INR, userId],
      )
      await dbQuery(
        `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description)
         VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', 'Welcome bonus')`,
        [crypto.randomUUID(), userId, REFERRAL_SIGNUP_BONUS_INR],
      )
    }

    return NextResponse.json({ ok: true, referralCode: myReferralCode })
  } catch (error: any) {
    const msg = typeof error?.message === "string" ? error.message : ""
    if (error?.code === "ER_BAD_FIELD_ERROR" && msg.toLowerCase().includes("phone")) {
      return NextResponse.json(
        { ok: false, error: "Database schema is outdated. Run db/migrations/002_add_referral.sql." },
        { status: 500 },
      )
    }
    throw error
  }
}

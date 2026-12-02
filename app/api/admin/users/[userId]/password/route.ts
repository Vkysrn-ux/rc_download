import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"

const PasswordSchema = z.object({ password: z.string().min(6).max(200) })

/** Lets an admin set a new password for a customer (e.g. when they call support locked out). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const admin = await getCurrentUser()
  if (!admin || admin.role !== "admin") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const { userId } = await ctx.params
  if (!userId) return NextResponse.json({ ok: false, error: "Invalid user" }, { status: 400 })

  const parsed = PasswordSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Password must be at least 6 characters" }, { status: 400 })

  const passwordHash = await bcrypt.hash(parsed.data.password, 12)
  // Customers only: an admin account's password is changed by that admin, not from this screen.
  const result = (await dbQuery("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'user'", [passwordHash, userId])) as any
  if (!result?.affectedRows) return NextResponse.json({ ok: false, error: "User not found" }, { status: 404 })

  return NextResponse.json({ ok: true })
}

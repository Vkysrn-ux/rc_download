import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"

export async function GET() {
  const user = await getCurrentUser()
  if (!user || user.role !== "admin") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const rows = await dbQuery<{
    id: string
    email: string
    phone: string | null
    name: string
    wallet_balance: string | number
    role: "user" | "admin"
    is_active: number
    last_login_at: string | null
    created_at: string
    total_downloads: string | number
    failed_lookups: string | number
    wallet_topups: string | number
    last_downloaded_at: string | null
  }>(
    `SELECT
       u.id,
       u.email,
       u.phone,
       u.name,
       u.wallet_balance,
       u.role,
       u.is_active,
       u.last_login_at,
       u.created_at,
       COALESCE(dl.total_downloads, 0)  AS total_downloads,
       COALESCE(fl.failed_lookups, 0)   AS failed_lookups,
       COALESCE(tp.wallet_topups, 0)    AS wallet_topups,
       dl.last_downloaded_at
     FROM users u
     LEFT JOIN (
       SELECT user_id,
              COUNT(*)              AS total_downloads,
              MAX(created_at)       AS last_downloaded_at
       FROM transactions
       WHERE type = 'download' AND status = 'completed'
       GROUP BY user_id
     ) dl ON dl.user_id = u.id
     LEFT JOIN (
       SELECT user_id, COUNT(*) AS failed_lookups
       FROM rc_api_calls
       WHERE outcome = 'failure'
       GROUP BY user_id
     ) fl ON fl.user_id = u.id
     LEFT JOIN (
       SELECT user_id, COUNT(*) AS wallet_topups
       FROM transactions
       WHERE type = 'recharge' AND status = 'completed'
       GROUP BY user_id
     ) tp ON tp.user_id = u.id
     WHERE u.role = 'user'
     ORDER BY u.created_at DESC`,
  )

  return NextResponse.json({
    ok: true,
    users: rows.map((u) => ({
      id: u.id,
      email: u.email,
      phone: u.phone ?? null,
      name: u.name,
      walletBalance: Number(u.wallet_balance),
      role: u.role,
      isActive: Boolean(u.is_active),
      lastLoginAt: u.last_login_at ?? null,
      createdAt: u.created_at,
      totalDownloads: Number(u.total_downloads),
      failedLookups: Number(u.failed_lookups),
      walletTopups: Number(u.wallet_topups),
      lastDownloadedAt: u.last_downloaded_at ?? null,
    })),
  })
}

import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/server/session"
import { dbQuery } from "@/lib/server/db"

export async function GET() {
  const user = await getCurrentUser()
  if (!user || user.role !== "admin") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  // ── Summary totals ────────────────────────────────────────────────────────
  const [rechargeTotal] = await dbQuery<{ total: string; count: string }>(
    `SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS count
     FROM transactions WHERE type='recharge' AND status='completed'`,
  )

  const [guestTotal] = await dbQuery<{ total: string; count: string }>(
    `SELECT COALESCE(SUM(ABS(amount)),0) AS total, COUNT(*) AS count
     FROM transactions WHERE type='download' AND status='completed' AND user_id IS NULL`,
  )

  const [walletSpend] = await dbQuery<{ total: string; count: string }>(
    `SELECT COALESCE(SUM(ABS(amount)),0) AS total, COUNT(*) AS count
     FROM transactions WHERE type='download' AND status='completed' AND payment_method='wallet'`,
  )

  const [registeredDirect] = await dbQuery<{ total: string; count: string }>(
    `SELECT COALESCE(SUM(ABS(amount)),0) AS total, COUNT(*) AS count
     FROM transactions
     WHERE type='download' AND status='completed'
       AND user_id IS NOT NULL AND (payment_method IS NULL OR payment_method != 'wallet')`,
  )

  const [outstanding] = await dbQuery<{ total: string }>(
    `SELECT COALESCE(SUM(wallet_balance),0) AS total FROM users WHERE role='user' AND is_active=1`,
  )

  const [failedDownloads] = await dbQuery<{ count: string }>(
    `SELECT COUNT(*) AS count FROM transactions WHERE type='download' AND status='failed'`,
  )

  // ── By payment method ─────────────────────────────────────────────────────
  const byMethod = await dbQuery<{
    payment_method: string | null
    user_type: string
    total: string
    count: string
  }>(
    `SELECT
       COALESCE(payment_method, 'unknown') AS payment_method,
       CASE WHEN user_id IS NULL THEN 'guest' ELSE 'registered' END AS user_type,
       COALESCE(SUM(ABS(amount)), 0) AS total,
       COUNT(*) AS count
     FROM transactions
     WHERE status='completed'
     GROUP BY payment_method, user_type
     ORDER BY total DESC`,
  )

  // ── Monthly trend (last 12 months) ────────────────────────────────────────
  const monthly = await dbQuery<{
    month: string
    recharge_amount: string
    guest_amount: string
    wallet_spend: string
    download_count: string
  }>(
    `SELECT
       DATE_FORMAT(created_at, '%Y-%m') AS month,
       COALESCE(SUM(CASE WHEN type='recharge' THEN ABS(amount) ELSE 0 END), 0)                          AS recharge_amount,
       COALESCE(SUM(CASE WHEN type='download' AND user_id IS NULL THEN ABS(amount) ELSE 0 END), 0)       AS guest_amount,
       COALESCE(SUM(CASE WHEN type='download' AND payment_method='wallet' THEN ABS(amount) ELSE 0 END), 0) AS wallet_spend,
       COUNT(CASE WHEN type='download' THEN 1 END)                                                  AS download_count
     FROM transactions
     WHERE status='completed'
       AND created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
     GROUP BY month
     ORDER BY month DESC`,
  )

  // ── Top paying users (by wallet recharge) ─────────────────────────────────
  const topUsers = await dbQuery<{
    user_id: string
    name: string
    email: string
    total_recharged: string
    recharge_count: string
    total_spent: string
    download_count: string
  }>(
    `SELECT
       t.user_id,
       u.name,
       u.email,
       COALESCE(SUM(CASE WHEN t.type='recharge' THEN ABS(t.amount) ELSE 0 END), 0)  AS total_recharged,
       COUNT(CASE WHEN t.type='recharge' THEN 1 END)                               AS recharge_count,
       COALESCE(SUM(CASE WHEN t.type='download' AND t.payment_method='wallet' THEN ABS(t.amount) ELSE 0 END), 0) AS total_spent,
       COUNT(CASE WHEN t.type='download' AND t.status='completed' THEN 1 END)   AS download_count
     FROM transactions t
     JOIN users u ON u.id = t.user_id
     WHERE t.status='completed' AND t.user_id IS NOT NULL
     GROUP BY t.user_id, u.name, u.email
     ORDER BY total_recharged DESC
     LIMIT 10`,
  )

  return NextResponse.json({
    ok: true,
    summary: {
      rechargeTotal: Number(rechargeTotal.total),
      rechargeCount: Number(rechargeTotal.count),
      guestTotal: Number(guestTotal.total),
      guestCount: Number(guestTotal.count),
      walletSpend: Number(walletSpend.total),
      walletSpendCount: Number(walletSpend.count),
      registeredDirect: Number(registeredDirect.total),
      registeredDirectCount: Number(registeredDirect.count),
      outstandingWallet: Number(outstanding.total),
      failedDownloads: Number(failedDownloads.count),
      totalCollected: Number(rechargeTotal.total) + Number(guestTotal.total) + Number(registeredDirect.total),
    },
    byMethod: byMethod.map((r) => ({
      method: r.payment_method,
      userType: r.user_type,
      total: Number(r.total),
      count: Number(r.count),
    })),
    monthly: monthly.map((r) => ({
      month: r.month,
      rechargeAmount: Number(r.recharge_amount),
      guestAmount: Number(r.guest_amount),
      walletSpend: Number(r.wallet_spend),
      downloadCount: Number(r.download_count),
    })),
    topUsers: topUsers.map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      totalRecharged: Number(r.total_recharged),
      rechargeCount: Number(r.recharge_count),
      totalSpent: Number(r.total_spent),
      downloadCount: Number(r.download_count),
    })),
  })
}

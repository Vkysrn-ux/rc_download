import mysql from "mysql2/promise"
import { dbQuery, getDbPool } from "@/lib/server/db"

/**
 * Cross-site reports: this site plus the sister sites that run copies of this app (svcsccenter,
 * Tollmate). All three databases live on the same MySQL server with the same schema, so each report
 * is one set of queries run against a different schema. Sister sites are read with a SELECT-only
 * user (REPORTS_DB_USER), so this page can never change their data.
 */

export type SiteKey = "vehiclercdownload" | "svcsccenter" | "tollmate"
export type Period = "today" | "7d" | "30d" | "month" | "all"

type Site = { key: SiteKey; label: string; url: string; schema: string; own: boolean }

const SAFE_SCHEMA = /^[A-Za-z0-9_]+$/

function sites(): Site[] {
  const list: Site[] = [
    {
      key: "vehiclercdownload",
      label: "vehiclercdownload.com",
      url: "https://vehiclercdownload.com",
      schema: process.env.DB_NAME || "",
      own: true,
    },
    {
      key: "svcsccenter",
      label: "svcsccenter.online",
      url: "https://svcsccenter.online",
      schema: process.env.REPORTS_SVCSCCENTER_DB || "svcsccenter_app",
      own: false,
    },
    {
      key: "tollmate",
      label: "tollmaterc.com",
      url: "https://tollmaterc.com",
      schema: process.env.REPORTS_TOLLMATE_DB || "tollmate_app",
      own: false,
    },
  ]
  return list.filter((s) => SAFE_SCHEMA.test(s.schema))
}

let reportsPool: mysql.Pool | null = null

function getReportsPool(): mysql.Pool | null {
  if (reportsPool) return reportsPool
  const user = process.env.REPORTS_DB_USER
  const password = process.env.REPORTS_DB_PASSWORD
  if (!user || !password) return null
  reportsPool = mysql.createPool({
    host: process.env.REPORTS_DB_HOST || process.env.DB_HOST,
    port: Number(process.env.REPORTS_DB_PORT || process.env.DB_PORT || 3306),
    user,
    password,
    timezone: "Z",
    connectionLimit: 4,
    enableKeepAlive: true,
  })
  return reportsPool
}

async function siteQuery<T = any>(site: Site, sql: string, params: any[] = []): Promise<T[]> {
  const pool = site.own ? getDbPool() : getReportsPool()
  if (!pool) throw new Error("Reports database user is not configured (REPORTS_DB_USER / REPORTS_DB_PASSWORD)")
  // `{s}` in the SQL is replaced with the site's (validated) schema name.
  const [rows] = await pool.query(sql.replaceAll("{s}", `\`${site.schema}\``), params)
  return rows as T[]
}

// Fixed SQL fragments only, never user input.
const PERIOD_SINCE: Record<Period, string> = {
  today: "CURDATE()",
  "7d": "NOW() - INTERVAL 7 DAY",
  "30d": "NOW() - INTERVAL 30 DAY",
  month: "DATE_FORMAT(CURDATE(), '%Y-%m-01')",
  all: "'1970-01-01'",
}

export function parsePeriod(value: string | null): Period {
  return value && value in PERIOD_SINCE ? (value as Period) : "month"
}

/** RC data providers, recognised by the host of the URL each site called. */
function providerName(host: string) {
  const h = host.toLowerCase()
  if (h.includes("surepass")) return "Surepass"
  if (h.includes("cashfree")) return "Cashfree"
  if (h.includes("apnirc")) return "ApniRC"
  if (h.includes("vehiclercdownload")) return "VehicleRCDownload API"
  return h || "Unknown"
}

const n = (v: unknown) => Number(v ?? 0) || 0

export type SiteReport = {
  key: SiteKey
  label: string
  url: string
  ok: boolean
  error?: string
  finance?: {
    moneyIn: number
    guestPayments: { count: number; amount: number }
    rechargePayments: { count: number; amount: number }
    walletSpend: { count: number; amount: number }
    credits: { count: number; amount: number }
    downloads: number
    failedPayments: number
    pendingPayments: number
    refundsDue: { count: number; amount: number }
    walletBalanceHeld: number
  }
  users?: { total: number; newInPeriod: number }
  providers?: Array<{ provider: string; success: number; failure: number }>
  daily?: Array<{ day: string; moneyIn: number; downloads: number }>
}

async function siteReport(site: Site, period: Period): Promise<SiteReport> {
  const since = PERIOD_SINCE[period]
  try {
    // "Money in" = real gateway payments: guest orders, recharges and any direct pay.
    // Wallet-paid downloads spend money already counted at recharge; wallet "recharges"
    // are bonuses, admin credits and refunds, so neither counts as income.
    const [f] = await siteQuery<any>(
      site,
      `SELECT
         SUM(status='completed' AND payment_method <> 'wallet') AS money_in_n,
         COALESCE(SUM(CASE WHEN status='completed' AND payment_method <> 'wallet' THEN ABS(amount) END), 0) AS money_in,
         SUM(status='completed' AND payment_method <> 'wallet' AND type='download') AS guest_n,
         COALESCE(SUM(CASE WHEN status='completed' AND payment_method <> 'wallet' AND type='download' THEN ABS(amount) END), 0) AS guest_amt,
         SUM(status='completed' AND payment_method <> 'wallet' AND type='recharge') AS recharge_n,
         COALESCE(SUM(CASE WHEN status='completed' AND payment_method <> 'wallet' AND type='recharge' THEN ABS(amount) END), 0) AS recharge_amt,
         SUM(status='completed' AND payment_method = 'wallet' AND type='download') AS spend_n,
         COALESCE(SUM(CASE WHEN status='completed' AND payment_method = 'wallet' AND type='download' THEN ABS(amount) END), 0) AS spend_amt,
         SUM(status='completed' AND payment_method = 'wallet' AND type='recharge') AS credit_n,
         COALESCE(SUM(CASE WHEN status='completed' AND payment_method = 'wallet' AND type='recharge' THEN ABS(amount) END), 0) AS credit_amt,
         SUM(status='completed' AND type='download') AS downloads,
         SUM(status='failed') AS failed_n,
         SUM(status='pending') AS pending_n,
         SUM(refund_status='due') AS refund_n,
         COALESCE(SUM(CASE WHEN refund_status='due' THEN ABS(amount) END), 0) AS refund_amt
       FROM {s}.transactions WHERE created_at >= ${since}`,
    )
    const [u] = await siteQuery<any>(
      site,
      `SELECT COUNT(*) AS total, SUM(created_at >= ${since}) AS new_n,
              COALESCE(SUM(CASE WHEN role='user' THEN wallet_balance END), 0) AS held
       FROM {s}.users`,
    )
    const calls = await siteQuery<{ host: string; outcome: string; c: number }>(
      site,
      `SELECT SUBSTRING_INDEX(SUBSTRING_INDEX(base_url, '/', 3), '//', -1) AS host, outcome, COUNT(*) AS c
       FROM {s}.rc_api_calls WHERE created_at >= ${since} GROUP BY host, outcome`,
    )
    const daily = await siteQuery<any>(
      site,
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day,
              COALESCE(SUM(CASE WHEN status='completed' AND payment_method <> 'wallet' THEN ABS(amount) END), 0) AS money_in,
              SUM(status='completed' AND type='download') AS downloads
       FROM {s}.transactions WHERE created_at >= CURDATE() - INTERVAL 29 DAY
       GROUP BY day ORDER BY day`,
    )

    const byProvider = new Map<string, { provider: string; success: number; failure: number }>()
    for (const row of calls) {
      const name = providerName(row.host)
      const entry = byProvider.get(name) ?? { provider: name, success: 0, failure: 0 }
      if (row.outcome === "success") entry.success += n(row.c)
      else entry.failure += n(row.c)
      byProvider.set(name, entry)
    }

    return {
      key: site.key,
      label: site.label,
      url: site.url,
      ok: true,
      finance: {
        moneyIn: n(f?.money_in),
        guestPayments: { count: n(f?.guest_n), amount: n(f?.guest_amt) },
        rechargePayments: { count: n(f?.recharge_n), amount: n(f?.recharge_amt) },
        walletSpend: { count: n(f?.spend_n), amount: n(f?.spend_amt) },
        credits: { count: n(f?.credit_n), amount: n(f?.credit_amt) },
        downloads: n(f?.downloads),
        failedPayments: n(f?.failed_n),
        pendingPayments: n(f?.pending_n),
        refundsDue: { count: n(f?.refund_n), amount: n(f?.refund_amt) },
        walletBalanceHeld: n(u?.held),
      },
      users: { total: n(u?.total), newInPeriod: n(u?.new_n) },
      providers: [...byProvider.values()].sort((a, b) => b.success + b.failure - (a.success + a.failure)),
      daily: daily.map((d) => ({ day: d.day, moneyIn: n(d.money_in), downloads: n(d.downloads) })),
    }
  } catch (err: any) {
    console.error(`[site-reports] ${site.key} failed:`, err?.message || err)
    return { key: site.key, label: site.label, url: site.url, ok: false, error: err?.message || "Query failed" }
  }
}

export type PartnerUsage = {
  name: string
  pricePerHit: number
  balance: number
  hits: number
  charged: number
  notFound: number
  rejected: number
}

/** Sites that buy RC lookups from us through the partner API (e.g. Tollmate), from our own records. */
async function partnerUsage(period: Period): Promise<PartnerUsage[]> {
  const since = PERIOD_SINCE[period]
  const rows = await dbQuery<any>(
    `SELECT p.name, p.price_per_hit, p.balance,
            COALESCE(SUM(c.outcome = 'success'), 0) AS hits,
            COALESCE(SUM(c.charged), 0) AS charged,
            COALESCE(SUM(c.outcome = 'not_found'), 0) AS not_found,
            COALESCE(SUM(c.outcome = 'rejected'), 0) AS rejected
     FROM api_partners p
     LEFT JOIN api_partner_calls c ON c.partner_id = p.id AND c.created_at >= ${since}
     GROUP BY p.id ORDER BY p.name`,
  ).catch(() => [])
  return rows.map((r) => ({
    name: r.name,
    pricePerHit: n(r.price_per_hit),
    balance: n(r.balance),
    hits: n(r.hits),
    charged: n(r.charged),
    notFound: n(r.not_found),
    rejected: n(r.rejected),
  }))
}

export async function getSiteReports(period: Period) {
  const [reports, partners] = await Promise.all([
    Promise.all(sites().map((s) => siteReport(s, period))),
    partnerUsage(period),
  ])
  return { period, sites: reports, partners }
}

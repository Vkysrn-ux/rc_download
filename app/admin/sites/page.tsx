"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Globe, RefreshCw, ExternalLink, IndianRupee, Download, Users, Server, AlertCircle } from "lucide-react"

type Period = "today" | "7d" | "30d" | "month" | "all"

type CountAmount = { count: number; amount: number }
type SiteReport = {
  key: string
  label: string
  url: string
  ok: boolean
  error?: string
  finance?: {
    moneyIn: number
    guestPayments: CountAmount
    rechargePayments: CountAmount
    walletSpend: CountAmount
    credits: CountAmount
    downloads: number
    failedPayments: number
    pendingPayments: number
    refundsDue: CountAmount
    walletBalanceHeld: number
  }
  users?: { total: number; newInPeriod: number }
  providers?: Array<{ provider: string; success: number; failure: number }>
  daily?: Array<{ day: string; moneyIn: number; downloads: number }>
}
type PartnerUsage = {
  name: string
  pricePerHit: number
  balance: number
  hits: number
  charged: number
  notFound: number
  rejected: number
}

const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "month", label: "This month" },
  { id: "all", label: "All time" },
]

// One colour per site, used in the cards, tables and chart.
const SITE_COLOR: Record<string, string> = {
  vehiclercdownload: "#2563eb",
  svcsccenter: "#16a34a",
  tollmate: "#dc2626",
}

const inr = (v: number) => "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 0 })
const num = (v: number) => v.toLocaleString("en-IN")

function Row({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-gray-100 last:border-0">
      <span className="text-sm text-gray-600">{label}</span>
      <span className="text-right">
        <span className="text-sm font-semibold tabular-nums text-gray-900">{value}</span>
        {sub ? <span className="block text-xs text-gray-400 tabular-nums">{sub}</span> : null}
      </span>
    </div>
  )
}

export default function AdminSitesPage() {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [period, setPeriod] = useState<Period>("month")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [sites, setSites] = useState<SiteReport[]>([])
  const [partners, setPartners] = useState<PartnerUsage[]>([])

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async (p: Period) => {
    setLoading(true)
    setError("")
    const res = await fetch(`/api/admin/sites?period=${p}`)
    const json = await res.json().catch(() => ({}))
    if (!res.ok || !json?.ok) setError(json?.error || "Failed to load")
    else {
      setSites(json.sites || [])
      setPartners(json.partners || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load(period)
  }, [load, period])

  const okSites = sites.filter((s) => s.ok && s.finance)
  const totals = useMemo(
    () => ({
      moneyIn: okSites.reduce((a, s) => a + (s.finance?.moneyIn ?? 0), 0),
      downloads: okSites.reduce((a, s) => a + (s.finance?.downloads ?? 0), 0),
      users: okSites.reduce((a, s) => a + (s.users?.newInPeriod ?? 0), 0),
    }),
    [okSites],
  )

  // Provider × site matrix (Surepass first), so shared provider keys can be split per site.
  const providerMatrix = useMemo(() => {
    const names = new Set<string>()
    okSites.forEach((s) => s.providers?.forEach((p) => names.add(p.provider)))
    const order = ["Surepass", "Cashfree", "ApniRC", "VehicleRCDownload API"]
    const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
    return [...names]
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .map((name) => ({
        name,
        perSite: okSites.map((s) => s.providers?.find((p) => p.provider === name) ?? { success: 0, failure: 0 }),
      }))
  }, [okSites])

  // Daily money-in per site for the last 30 days (fixed window, independent of the period filter).
  const chartData = useMemo(() => {
    const days: string[] = []
    const today = new Date()
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      days.push(d.toISOString().slice(0, 10))
    }
    return days.map((day) => {
      const point: Record<string, number | string> = { day: day.slice(5) }
      okSites.forEach((s) => {
        point[s.key] = s.daily?.find((d) => d.day === day)?.moneyIn ?? 0
      })
      return point
    })
  }, [okSites])

  if (!isAuthenticated || user?.role !== "admin") return null

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white shadow-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => router.push("/admin/dashboard")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="p-2 bg-primary rounded-lg">
              <Globe className="h-5 w-5 text-primary-foreground" />
            </div>
            <div>
              <div className="text-base font-bold">All Sites</div>
              <div className="text-xs text-muted-foreground">Finance · users · RC API hits across all sites</div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => load(period)} disabled={loading}>
            <RefreshCw className={`h-4 w-4 sm:mr-1.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-[1300px] space-y-6">
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${
                period === p.id ? "bg-primary text-primary-foreground border-primary" : "bg-white hover:bg-gray-100"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>}
        {loading && sites.length === 0 && <div className="py-20 text-center text-gray-400">Loading…</div>}

        {sites.length > 0 && (
          <>
            {/* Combined totals */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { label: "Money received (all sites)", value: inr(totals.moneyIn), icon: IndianRupee },
                { label: "Downloads (all sites)", value: num(totals.downloads), icon: Download },
                { label: "New users (all sites)", value: num(totals.users), icon: Users },
              ].map((c) => (
                <div key={c.label} className="rounded-xl border bg-white p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{c.label}</p>
                    <c.icon className="h-4 w-4 text-gray-400" />
                  </div>
                  <p className="mt-2 text-3xl font-bold tabular-nums">{c.value}</p>
                </div>
              ))}
            </div>

            {/* Per-site cards */}
            <div className="grid gap-4 lg:grid-cols-3">
              {sites.map((s) => (
                <div key={s.key} className="rounded-xl border bg-white overflow-hidden">
                  <div className="h-1.5" style={{ backgroundColor: SITE_COLOR[s.key] }} />
                  <div className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-bold">{s.label}</h2>
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:text-gray-700">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </div>

                    {!s.ok || !s.finance ? (
                      <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                        Couldn't load this site's data: {s.error}
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Money received</p>
                          <p className="text-3xl font-bold tabular-nums" style={{ color: SITE_COLOR[s.key] }}>
                            {inr(s.finance.moneyIn)}
                          </p>
                        </div>
                        <div>
                          <Row
                            label="Guest payments"
                            value={inr(s.finance.guestPayments.amount)}
                            sub={`${num(s.finance.guestPayments.count)} orders`}
                          />
                          <Row
                            label="Wallet recharges"
                            value={inr(s.finance.rechargePayments.amount)}
                            sub={`${num(s.finance.rechargePayments.count)} top-ups`}
                          />
                          <Row
                            label="Spent from wallets"
                            value={inr(s.finance.walletSpend.amount)}
                            sub={`${num(s.finance.walletSpend.count)} downloads`}
                          />
                          <Row
                            label="Bonuses & credits given"
                            value={inr(s.finance.credits.amount)}
                            sub={`${num(s.finance.credits.count)} credits`}
                          />
                          <Row label="Wallet balance held (now)" value={inr(s.finance.walletBalanceHeld)} />
                          <Row label="Downloads delivered" value={num(s.finance.downloads)} />
                          <Row
                            label="Failed / pending payments"
                            value={`${num(s.finance.failedPayments)} / ${num(s.finance.pendingPayments)}`}
                          />
                          <Row
                            label="Refunds due"
                            value={inr(s.finance.refundsDue.amount)}
                            sub={`${num(s.finance.refundsDue.count)} orders`}
                          />
                          <Row
                            label="Users"
                            value={num(s.users?.total ?? 0)}
                            sub={`${num(s.users?.newInPeriod ?? 0)} new in period`}
                          />
                        </div>
                        <div>
                          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                            <Server className="h-3.5 w-3.5" /> RC API hits
                          </p>
                          {s.providers && s.providers.length ? (
                            s.providers.map((p) => (
                              <Row
                                key={p.provider}
                                label={p.provider}
                                value={num(p.success + p.failure)}
                                sub={`${num(p.success)} OK · ${num(p.failure)} failed`}
                              />
                            ))
                          ) : (
                            <p className="text-sm text-gray-400">No API calls in this period</p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Provider hits split by site */}
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-base font-bold">RC provider hits by site</h2>
              <p className="text-sm text-gray-500 mb-4">
                The sites share the same provider accounts, so this shows how much of each provider's usage comes from
                each site. Providers usually bill successful hits.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-gray-500">
                      <th className="py-2 pr-4 font-medium">Provider</th>
                      {okSites.map((s) => (
                        <th key={s.key} className="py-2 px-3 font-medium text-right" style={{ color: SITE_COLOR[s.key] }}>
                          {s.label}
                        </th>
                      ))}
                      <th className="py-2 pl-3 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {providerMatrix.map((row) => {
                      const totalOk = row.perSite.reduce((a, p) => a + p.success, 0)
                      const totalFail = row.perSite.reduce((a, p) => a + p.failure, 0)
                      return (
                        <tr key={row.name} className="border-b last:border-0">
                          <td className="py-2.5 pr-4 font-semibold">{row.name}</td>
                          {row.perSite.map((p, i) => (
                            <td key={i} className="py-2.5 px-3 text-right tabular-nums">
                              <div className="font-semibold">{num(p.success)} OK</div>
                              <div className="text-xs text-gray-400">
                                {num(p.failure)} failed
                                {totalOk ? ` · ${Math.round((p.success / totalOk) * 100)}%` : ""}
                              </div>
                            </td>
                          ))}
                          <td className="py-2.5 pl-3 text-right tabular-nums">
                            <div className="font-bold">{num(totalOk)} OK</div>
                            <div className="text-xs text-gray-400">{num(totalFail)} failed</div>
                          </td>
                        </tr>
                      )
                    })}
                    {providerMatrix.length === 0 && (
                      <tr>
                        <td colSpan={okSites.length + 2} className="py-6 text-center text-gray-400">
                          No API calls in this period
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Partner API (sites buying lookups from us) */}
            {partners.length > 0 && (
              <div className="rounded-xl border bg-white p-5">
                <h2 className="text-base font-bold">Partner API usage (billed by us)</h2>
                <p className="text-sm text-gray-500 mb-4">Sites that buy RC lookups from vehiclercdownload.com.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-gray-500">
                        <th className="py-2 pr-4 font-medium">Partner</th>
                        <th className="py-2 px-3 font-medium text-right">Lookups charged</th>
                        <th className="py-2 px-3 font-medium text-right">Earned</th>
                        <th className="py-2 px-3 font-medium text-right">Not found / rejected</th>
                        <th className="py-2 pl-3 font-medium text-right">Prepaid balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {partners.map((p) => (
                        <tr key={p.name} className="border-b last:border-0">
                          <td className="py-2.5 pr-4 font-semibold">
                            {p.name}
                            <div className="text-xs font-normal text-gray-400">{inr(p.pricePerHit)} per lookup</div>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{num(p.hits)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{inr(p.charged)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {num(p.notFound)} / {num(p.rejected)}
                          </td>
                          <td
                            className={`py-2.5 pl-3 text-right tabular-nums font-semibold ${
                              p.pricePerHit > 0 && p.balance / p.pricePerHit < 20 ? "text-red-600" : ""
                            }`}
                          >
                            {inr(p.balance)}
                            <div className="text-xs font-normal text-gray-400">
                              {p.pricePerHit > 0 ? `≈ ${num(Math.floor(p.balance / p.pricePerHit))} lookups left` : ""}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Daily money received, last 30 days */}
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-base font-bold mb-4">Money received per day — last 30 days</h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} width={60} />
                    <Tooltip formatter={(v: number) => inr(v)} />
                    <Legend />
                    {okSites.map((s) => (
                      <Line
                        key={s.key}
                        type="monotone"
                        dataKey={s.key}
                        name={s.label}
                        stroke={SITE_COLOR[s.key]}
                        strokeWidth={2}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <p className="text-xs text-gray-400">
              Money received = real payments through the payment gateway (guest orders, wallet recharges). Wallet spending
              and bonuses aren't income. svcsccenter's figures start 30 Oct 2026, when it moved to this platform; Tollmate
              gets its RC data from our partner API, so it has no Surepass hits of its own.
            </p>
          </>
        )}
      </main>
    </div>
  )
}

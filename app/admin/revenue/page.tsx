"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import {
  ArrowLeft,
  LogOut,
  RefreshCw,
  TrendingUp,
  Wallet,
  Users,
  UserX,
  IndianRupee,
  CreditCard,
  Download,
  AlertCircle,
  PiggyBank,
} from "lucide-react"

interface Summary {
  rechargeTotal: number
  rechargeCount: number
  guestTotal: number
  guestCount: number
  walletSpend: number
  walletSpendCount: number
  registeredDirect: number
  registeredDirectCount: number
  outstandingWallet: number
  failedDownloads: number
  totalCollected: number
}

interface ByMethod {
  method: string
  userType: "guest" | "registered"
  total: number
  count: number
}

interface Monthly {
  month: string
  rechargeAmount: number
  guestAmount: number
  walletSpend: number
  downloadCount: number
}

interface TopUser {
  userId: string
  name: string
  email: string
  totalRecharged: number
  rechargeCount: number
  totalSpent: number
  downloadCount: number
}

const METHOD_LABEL: Record<string, string> = {
  wallet: "Wallet",
  finvedex: "Finvedex",
  cashfree: "Cashfree",
  razorpay: "Razorpay",
  upi: "UPI",
  unknown: "Unknown",
}

const METHOD_COLOR: Record<string, string> = {
  wallet: "bg-blue-100 text-blue-800",
  finvedex: "bg-orange-100 text-orange-800",
  cashfree: "bg-purple-100 text-purple-800",
  razorpay: "bg-indigo-100 text-indigo-800",
  upi: "bg-green-100 text-green-800",
  unknown: "bg-gray-100 text-gray-600",
}

function inr(n: number) {
  return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtMonth(ym: string) {
  const [y, m] = ym.split("-")
  return new Date(Number(y), Number(m) - 1).toLocaleString("en-IN", { month: "short", year: "numeric" })
}

function StatCard({
  label, value, sub, icon: Icon, color, highlight,
}: {
  label: string
  value: string
  sub?: string
  icon: React.ElementType
  color: string
  highlight?: boolean
}) {
  return (
    <div className={`rounded-xl border p-5 ${highlight ? "bg-gradient-to-br from-blue-600 to-blue-700 border-blue-500 text-white" : "bg-white border-gray-200"}`}>
      <div className="flex items-start justify-between mb-3">
        <p className={`text-xs font-semibold uppercase tracking-wide ${highlight ? "text-blue-200" : "text-gray-500"}`}>{label}</p>
        <div className={`p-2 rounded-lg ${highlight ? "bg-white/20" : color}`}>
          <Icon className={`h-4 w-4 ${highlight ? "text-white" : ""}`} />
        </div>
      </div>
      <p className={`text-3xl font-bold tabular-nums ${highlight ? "text-white" : "text-gray-900"}`}>{value}</p>
      {sub && <p className={`text-xs mt-1.5 ${highlight ? "text-blue-200" : "text-gray-500"}`}>{sub}</p>}
    </div>
  )
}

export default function AdminRevenuePage() {
  const router = useRouter()
  const { user, isAuthenticated, logout } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [summary, setSummary] = useState<Summary | null>(null)
  const [byMethod, setByMethod] = useState<ByMethod[]>([])
  const [monthly, setMonthly] = useState<Monthly[]>([])
  const [topUsers, setTopUsers] = useState<TopUser[]>([])

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/revenue")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json?.error || "Failed to load"); setLoading(false); return }
    setSummary(json.summary)
    setByMethod(json.byMethod)
    setMonthly(json.monthly)
    setTopUsers(json.topUsers)
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  // Group byMethod for gateway breakdown table
  const gatewayRows = (() => {
    const map: Record<string, { total: number; count: number; guest: number; registered: number }> = {}
    for (const r of byMethod) {
      if (!map[r.method]) map[r.method] = { total: 0, count: 0, guest: 0, registered: 0 }
      map[r.method].total += r.total
      map[r.method].count += r.count
      if (r.userType === "guest") map[r.method].guest += r.total
      else map[r.method].registered += r.total
    }
    return Object.entries(map).sort((a, b) => b[1].total - a[1].total)
  })()

  const grandTotal = summary?.totalCollected ?? 0

  if (!isAuthenticated || !user || user.role !== "admin") return null

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="border-b bg-white shadow-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => router.push("/admin/dashboard")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="p-2 bg-primary rounded-lg">
              <TrendingUp className="h-5 w-5 text-primary-foreground" />
            </div>
            <div>
              <div className="text-base font-bold">Revenue Analytics</div>
              <div className="text-xs text-muted-foreground">Wallet recharges · Guest payments · Spend tracking</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={logout}>
              <LogOut className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-[1300px] space-y-6">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>
        )}

        {loading && !summary && (
          <div className="py-20 text-center text-gray-400">Loading revenue data…</div>
        )}

        {summary && (
          <>
            {/* ── Summary cards ── */}
            <div>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3">Total Money Collected</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                <div className="col-span-2 md:col-span-3 xl:col-span-2">
                  <StatCard
                    label="Total Revenue Collected"
                    value={inr(summary.totalCollected)}
                    sub="Recharges + Guest + Direct payments"
                    icon={IndianRupee}
                    color="bg-blue-100 text-blue-700"
                    highlight
                  />
                </div>
                <StatCard
                  label="Wallet Recharge Revenue"
                  value={inr(summary.rechargeTotal)}
                  sub={`${summary.rechargeCount} top-ups by registered users`}
                  icon={Wallet}
                  color="bg-green-100 text-green-700"
                />
                <StatCard
                  label="Guest Revenue"
                  value={inr(summary.guestTotal)}
                  sub={`${summary.guestCount} downloads without login`}
                  icon={UserX}
                  color="bg-orange-100 text-orange-700"
                />
                <StatCard
                  label="Registered Direct Pay"
                  value={inr(summary.registeredDirect)}
                  sub={`${summary.registeredDirectCount} downloads, not via wallet`}
                  icon={CreditCard}
                  color="bg-indigo-100 text-indigo-700"
                />
                <StatCard
                  label="Outstanding Wallets"
                  value={inr(summary.outstandingWallet)}
                  sub="Loaded but not yet spent"
                  icon={PiggyBank}
                  color="bg-yellow-100 text-yellow-700"
                />
              </div>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3">Spend Tracking</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <StatCard
                  label="Wallet Spend (Downloads)"
                  value={inr(summary.walletSpend)}
                  sub={`${summary.walletSpendCount} RC downloads paid via wallet`}
                  icon={Download}
                  color="bg-blue-100 text-blue-700"
                />
                <StatCard
                  label="Failed Download Attempts"
                  value={summary.failedDownloads.toString()}
                  sub="Transactions with failed status"
                  icon={AlertCircle}
                  color="bg-red-100 text-red-700"
                />
                <StatCard
                  label="Effective Users"
                  value={topUsers.length.toString()}
                  sub="Users who paid at least once"
                  icon={Users}
                  color="bg-purple-100 text-purple-700"
                />
              </div>
            </div>

            {/* ── Gateway breakdown ── */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-gray-900">Revenue by Payment Gateway</h3>
                <p className="text-xs text-gray-500 mt-0.5">How money was collected, split by user type</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Gateway</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Total</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Transactions</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-green-700 uppercase">Registered</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-orange-600 uppercase">Guest</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gatewayRows.map(([method, data], i) => {
                      const pct = grandTotal > 0 ? (data.total / grandTotal) * 100 : 0
                      return (
                        <tr key={method} className={`border-b border-gray-100 ${i % 2 === 0 ? "bg-white" : "bg-gray-50/40"}`}>
                          <td className="px-5 py-3.5">
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${METHOD_COLOR[method] || METHOD_COLOR.unknown}`}>
                              {METHOD_LABEL[method] || method}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-bold tabular-nums text-gray-900">{inr(data.total)}</td>
                          <td className="px-5 py-3.5 text-right text-gray-600 tabular-nums">{data.count}</td>
                          <td className="px-5 py-3.5 text-right text-green-700 font-semibold tabular-nums">
                            {data.registered > 0 ? inr(data.registered) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-3.5 text-right text-orange-600 font-semibold tabular-nums">
                            {data.guest > 0 ? inr(data.guest) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 bg-gray-100 rounded-full h-2 min-w-[80px]">
                                <div
                                  className="h-2 rounded-full bg-blue-500 transition-all"
                                  style={{ width: `${pct.toFixed(1)}%` }}
                                />
                              </div>
                              <span className="text-xs text-gray-500 w-10 text-right tabular-nums">{pct.toFixed(1)}%</span>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {gatewayRows.length === 0 && (
                      <tr><td colSpan={6} className="py-10 text-center text-gray-400">No transaction data yet</td></tr>
                    )}
                  </tbody>
                  {gatewayRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-gray-50 border-t-2 border-gray-200">
                        <td className="px-5 py-3 font-semibold text-gray-700">Total</td>
                        <td className="px-5 py-3 text-right font-bold text-gray-900 tabular-nums">{inr(grandTotal)}</td>
                        <td className="px-5 py-3 text-right text-gray-600 tabular-nums">
                          {gatewayRows.reduce((s, [, d]) => s + d.count, 0)}
                        </td>
                        <td className="px-5 py-3 text-right text-green-700 font-bold tabular-nums">
                          {inr(gatewayRows.reduce((s, [, d]) => s + d.registered, 0))}
                        </td>
                        <td className="px-5 py-3 text-right text-orange-600 font-bold tabular-nums">
                          {inr(gatewayRows.reduce((s, [, d]) => s + d.guest, 0))}
                        </td>
                        <td className="px-5 py-3 text-xs text-gray-400">100%</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* ── Monthly trend ── */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-gray-900">Monthly Revenue Trend</h3>
                <p className="text-xs text-gray-500 mt-0.5">Last 12 months — recharges collected, guest payments, wallet spend</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Month</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-green-600 uppercase">Wallet Recharges</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-orange-600 uppercase">Guest Revenue</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Total In</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-blue-600 uppercase">Wallet Spend</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Downloads</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthly.map((m, i) => {
                      const totalIn = m.rechargeAmount + m.guestAmount
                      return (
                        <tr key={m.month} className={`border-b border-gray-100 ${i % 2 === 0 ? "bg-white" : "bg-gray-50/40"}`}>
                          <td className="px-5 py-3 font-semibold text-gray-800">{fmtMonth(m.month)}</td>
                          <td className="px-5 py-3 text-right text-green-700 font-semibold tabular-nums">
                            {m.rechargeAmount > 0 ? inr(m.rechargeAmount) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-3 text-right text-orange-600 font-semibold tabular-nums">
                            {m.guestAmount > 0 ? inr(m.guestAmount) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-3 text-right font-bold text-gray-900 tabular-nums">{inr(totalIn)}</td>
                          <td className="px-5 py-3 text-right text-blue-700 font-semibold tabular-nums">
                            {m.walletSpend > 0 ? inr(m.walletSpend) : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-5 py-3 text-right text-gray-600 tabular-nums">{m.downloadCount}</td>
                        </tr>
                      )
                    })}
                    {monthly.length === 0 && (
                      <tr><td colSpan={6} className="py-10 text-center text-gray-400">No monthly data yet</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ── Top paying users ── */}
            {topUsers.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100">
                  <h3 className="font-semibold text-gray-900">Top 10 Paying Users</h3>
                  <p className="text-xs text-gray-500 mt-0.5">Registered users ranked by total wallet recharges</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200">
                        <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">#</th>
                        <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase">User</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-green-600 uppercase">Recharged</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Top-ups</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-blue-600 uppercase">Spent</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Downloads</th>
                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Balance Left</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topUsers.map((u, i) => (
                        <tr
                          key={u.userId}
                          className={`border-b border-gray-100 cursor-pointer hover:bg-blue-50/40 ${i % 2 === 0 ? "bg-white" : "bg-gray-50/40"}`}
                          onClick={() => router.push("/admin/users")}
                          title="Go to User Management"
                        >
                          <td className="px-5 py-3 text-gray-400 font-semibold">{i + 1}</td>
                          <td className="px-5 py-3">
                            <div className="font-semibold text-gray-900 leading-tight">{u.name}</div>
                            <div className="text-xs text-gray-500">{u.email}</div>
                          </td>
                          <td className="px-5 py-3 text-right font-bold text-green-700 tabular-nums">{inr(u.totalRecharged)}</td>
                          <td className="px-5 py-3 text-right text-gray-600 tabular-nums">{u.rechargeCount}</td>
                          <td className="px-5 py-3 text-right text-blue-700 font-semibold tabular-nums">{inr(u.totalSpent)}</td>
                          <td className="px-5 py-3 text-right text-gray-600 tabular-nums">{u.downloadCount}</td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {(() => {
                              const bal = u.totalRecharged - u.totalSpent
                              return <span className={bal > 0 ? "text-yellow-600 font-semibold" : "text-gray-400"}>{inr(Math.max(0, bal))}</span>
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}

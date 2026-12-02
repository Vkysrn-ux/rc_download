"use client"

import { useEffect, useState, useCallback } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  LogOut,
  Search,
  UserCheck,
  UserX,
  Wallet,
  RefreshCw,
  Phone,
  Car,
  CheckCircle,
  XCircle,
  Clock,
  KeyRound,
} from "lucide-react"

interface AdminUser {
  id: string
  name: string
  email: string
  phone: string | null
  walletBalance: number
  role: string
  isActive: boolean
  totalDownloads: number
  failedLookups: number
  walletTopups: number
  lastLoginAt: string | null
  lastDownloadedAt: string | null
  createdAt: string
}

interface Vehicle {
  registrationNumber: string
  totalAttempts: number
  successful: number
  failed: number
  lastTriedAt: string
  amountSpent: number
}

interface Txn {
  id: string
  type: "recharge" | "download"
  amount: number
  status: "pending" | "completed" | "failed"
  paymentMethod: string | null
  description: string
  registrationNumber: string | null
  createdAt: string
}

interface UserDetail {
  vehicles: Vehicle[]
  transactions: Txn[]
}

function fmtDate(val: string | null) {
  if (!val) return "—"
  const d = new Date(val)
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) +
    " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })
}

function fmtShortDate(val: string | null) {
  if (!val) return "—"
  const d = new Date(val)
  const now = new Date()
  const diff = (now.getTime() - d.getTime()) / 1000
  if (diff < 60) return "just now"
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
}

function StatusDot({ active }: { active: boolean }) {
  return (
    <span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${active ? "bg-green-500" : "bg-gray-300"}`} />
  )
}

export default function AdminUsersPage() {
  const router = useRouter()
  const { user, isAuthenticated, logout } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [details, setDetails] = useState<Record<string, UserDetail>>({})
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<Record<string, "vehicles" | "transactions">>({})

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") {
      router.push("/login")
    }
  }, [isAuthenticated, user, router])

  const loadUsers = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/users")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json?.error || "Failed to load users"); setLoading(false); return }
    setUsers(json.users || [])
    setLoading(false)
  }, [])

  useEffect(() => { void loadUsers() }, [loadUsers])

  const loadDetail = useCallback(async (userId: string) => {
    if (details[userId]) return
    setLoadingDetail(userId)
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/detail`)
    const json = await res.json().catch(() => ({}))
    if (res.ok) setDetails((prev) => ({ ...prev, [userId]: json }))
    setLoadingDetail(null)
  }, [details])

  const toggleRow = (userId: string) => {
    if (expandedId === userId) {
      setExpandedId(null)
    } else {
      setExpandedId(userId)
      setDetailTab((prev) => ({ ...prev, [userId]: prev[userId] || "vehicles" }))
      void loadDetail(userId)
    }
  }

  const toggleStatus = async (u: AdminUser) => {
    const next = !u.isActive
    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: next }),
    })
    if (res.ok) setUsers((prev) => prev.map((x) => x.id === u.id ? { ...x, isActive: next } : x))
  }

  const resetPassword = async (u: AdminUser) => {
    const suggested = `Rc${Math.floor(100000 + Math.random() * 900000)}`
    const password = window.prompt(`New password for ${u.name} (${u.phone || u.email}). Minimum 6 characters:`, suggested)
    if (password === null) return
    if (password.trim().length < 6) {
      window.alert("Password must be at least 6 characters.")
      return
    }
    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: password.trim() }),
    })
    const json = await res.json().catch(() => ({}))
    window.alert(
      res.ok
        ? `Password updated for ${u.name}.\n\nNew password: ${password.trim()}\nThey can log in with ${u.phone || u.email}.`
        : json?.error || "Failed to update password",
    )
  }

  const filtered = users.filter((u) => {
    if (!search) return true
    const q = search.toLowerCase()
    return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.phone || "").includes(q)
  })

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
              <FileText className="h-5 w-5 text-primary-foreground" />
            </div>
            <div>
              <div className="text-base font-bold">User Management</div>
              <div className="text-xs text-muted-foreground">{users.length} users total</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadUsers} disabled={loading}>
              <RefreshCw className={`h-4 w-4 mr-1 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={logout}>
              <LogOut className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-[1400px]">
        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>
        )}

        {/* Search */}
        <div className="mb-4 flex items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, email or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <span className="text-sm text-muted-foreground">{filtered.length} result{filtered.length !== 1 ? "s" : ""}</span>
        </div>

        {/* Table */}
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="w-8 px-3 py-3" />
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">User</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Phone</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Wallet</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Downloads</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Failed</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Top-ups</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Last Login</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Last Download</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr><td colSpan={11} className="py-16 text-center text-gray-400">Loading users…</td></tr>
                )}
                {!loading && filtered.length === 0 && (
                  <tr><td colSpan={11} className="py-16 text-center text-gray-400">No users found</td></tr>
                )}
                {filtered.map((u, i) => {
                  const isExpanded = expandedId === u.id
                  const tab = detailTab[u.id] || "vehicles"
                  const detail = details[u.id]
                  const isLoadingDetail = loadingDetail === u.id

                  return [
                    /* Main row */
                    <tr
                      key={u.id}
                      onClick={() => toggleRow(u.id)}
                      className={`border-b border-gray-100 cursor-pointer transition-colors
                        ${isExpanded ? "bg-blue-50/60" : i % 2 === 0 ? "bg-white hover:bg-gray-50/60" : "bg-gray-50/30 hover:bg-gray-50/60"}`}
                    >
                      <td className="px-3 py-3 text-center">
                        {isExpanded
                          ? <ChevronDown className="h-4 w-4 text-blue-600 mx-auto" />
                          : <ChevronRight className="h-4 w-4 text-gray-400 mx-auto" />}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900 leading-tight">{u.name}</div>
                        <div className="text-xs text-gray-500 mt-0.5">{u.email}</div>
                        <div className="text-[10px] text-gray-400 mt-0.5">Joined {fmtShortDate(u.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3">
                        {u.phone
                          ? <span className="flex items-center gap-1 text-gray-700 font-mono text-xs"><Phone className="h-3 w-3 text-gray-400" />{u.phone}</span>
                          : <span className="text-gray-300 text-xs">—</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={`font-bold tabular-nums ${u.walletBalance > 0 ? "text-green-600" : "text-gray-400"}`}>
                          ₹{u.walletBalance.toFixed(2)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <Download className="h-3.5 w-3.5" />
                          {u.totalDownloads}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {u.failedLookups > 0
                          ? <span className="inline-flex items-center gap-1 font-semibold text-red-500"><XCircle className="h-3.5 w-3.5" />{u.failedLookups}</span>
                          : <span className="text-gray-300">0</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-purple-700">
                          <Wallet className="h-3.5 w-3.5" />
                          {u.walletTopups}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {u.lastLoginAt
                          ? <span title={fmtDate(u.lastLoginAt)}>{fmtShortDate(u.lastLoginAt)}</span>
                          : <span className="text-gray-300">Never</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {u.lastDownloadedAt
                          ? <span title={fmtDate(u.lastDownloadedAt)}>{fmtShortDate(u.lastDownloadedAt)}</span>
                          : <span className="text-gray-300">Never</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center text-xs font-medium">
                          <StatusDot active={u.isActive} />
                          <span className={u.isActive ? "text-green-700" : "text-gray-400"}>
                            {u.isActive ? "Active" : "Inactive"}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5 flex-nowrap">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs px-2"
                            onClick={() => router.push(`/admin/credit-wallet?userId=${u.id}`)}
                          >
                            Add ₹
                          </Button>
                          {u.role !== "admin" && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs px-2"
                              onClick={() => void resetPassword(u)}
                            >
                              <KeyRound className="h-3 w-3 mr-1" />
                              Password
                            </Button>
                          )}
                          {u.role !== "admin" && (
                            <Button
                              variant={u.isActive ? "destructive" : "default"}
                              size="sm"
                              className="h-7 text-xs px-2"
                              onClick={() => void toggleStatus(u)}
                            >
                              {u.isActive
                                ? <><UserX className="h-3 w-3 mr-1" />Ban</>
                                : <><UserCheck className="h-3 w-3 mr-1" />Unban</>}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>,

                    /* Expanded detail row */
                    isExpanded && (
                      <tr key={`${u.id}-detail`} className="bg-blue-50/40 border-b border-blue-100">
                        <td colSpan={11} className="px-6 py-4">
                          {/* User stat summary bar */}
                          <div className="flex flex-wrap gap-4 mb-4 p-3 bg-white rounded-lg border border-blue-100 shadow-sm text-sm">
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-blue-100 rounded"><Download className="h-3.5 w-3.5 text-blue-600" /></div>
                              <div><div className="text-xs text-gray-500">Total Downloads</div><div className="font-bold text-gray-900">{u.totalDownloads}</div></div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-red-100 rounded"><XCircle className="h-3.5 w-3.5 text-red-500" /></div>
                              <div><div className="text-xs text-gray-500">Failed Lookups</div><div className="font-bold text-gray-900">{u.failedLookups}</div></div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-purple-100 rounded"><Wallet className="h-3.5 w-3.5 text-purple-600" /></div>
                              <div><div className="text-xs text-gray-500">Wallet Top-ups</div><div className="font-bold text-gray-900">{u.walletTopups}</div></div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-green-100 rounded"><Wallet className="h-3.5 w-3.5 text-green-600" /></div>
                              <div><div className="text-xs text-gray-500">Wallet Balance</div><div className="font-bold text-green-700">₹{u.walletBalance.toFixed(2)}</div></div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-orange-100 rounded"><Clock className="h-3.5 w-3.5 text-orange-600" /></div>
                              <div><div className="text-xs text-gray-500">Last Login</div><div className="font-semibold text-gray-900 text-xs">{fmtDate(u.lastLoginAt)}</div></div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 bg-blue-100 rounded"><Car className="h-3.5 w-3.5 text-blue-600" /></div>
                              <div><div className="text-xs text-gray-500">Last Download</div><div className="font-semibold text-gray-900 text-xs">{fmtDate(u.lastDownloadedAt)}</div></div>
                            </div>
                          </div>

                          {/* Tabs */}
                          <div className="flex gap-1 mb-3 border-b border-gray-200">
                            <button
                              type="button"
                              onClick={() => setDetailTab((prev) => ({ ...prev, [u.id]: "vehicles" }))}
                              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                                tab === "vehicles"
                                  ? "border-blue-600 text-blue-600"
                                  : "border-transparent text-gray-500 hover:text-gray-700"
                              }`}
                            >
                              <Car className="h-3.5 w-3.5 inline mr-1.5" />
                              Vehicles Tried {detail ? `(${detail.vehicles.length})` : ""}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDetailTab((prev) => ({ ...prev, [u.id]: "transactions" }))}
                              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                                tab === "transactions"
                                  ? "border-blue-600 text-blue-600"
                                  : "border-transparent text-gray-500 hover:text-gray-700"
                              }`}
                            >
                              <Wallet className="h-3.5 w-3.5 inline mr-1.5" />
                              Transactions {detail ? `(${detail.transactions.length})` : ""}
                            </button>
                          </div>

                          {isLoadingDetail && (
                            <div className="py-8 text-center text-gray-400 text-sm">Loading details…</div>
                          )}

                          {!isLoadingDetail && detail && tab === "vehicles" && (
                            detail.vehicles.length === 0
                              ? <div className="py-8 text-center text-gray-400 text-sm">No vehicle lookups yet</div>
                              : (
                                <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
                                  <table className="w-full text-sm">
                                    <thead>
                                      <tr className="bg-gray-50 border-b border-gray-200">
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Registration No.</th>
                                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">Attempts</th>
                                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-green-600">Passed</th>
                                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-red-500">Failed</th>
                                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">Amount Spent</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Last Tried</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {detail.vehicles.map((v, vi) => (
                                        <tr key={v.registrationNumber} className={`border-b border-gray-100 ${vi % 2 === 0 ? "bg-white" : "bg-gray-50/40"}`}>
                                          <td className="px-4 py-2.5">
                                            <span className="font-mono font-semibold text-gray-900 tracking-wider text-xs bg-gray-100 px-2 py-0.5 rounded">{v.registrationNumber}</span>
                                          </td>
                                          <td className="px-4 py-2.5 text-right font-semibold text-gray-700">{v.totalAttempts}</td>
                                          <td className="px-4 py-2.5 text-right">
                                            {v.successful > 0
                                              ? <span className="inline-flex items-center gap-1 text-green-600 font-semibold"><CheckCircle className="h-3.5 w-3.5" />{v.successful}</span>
                                              : <span className="text-gray-300">0</span>}
                                          </td>
                                          <td className="px-4 py-2.5 text-right">
                                            {v.failed > 0
                                              ? <span className="inline-flex items-center gap-1 text-red-500 font-semibold"><XCircle className="h-3.5 w-3.5" />{v.failed}</span>
                                              : <span className="text-gray-300">0</span>}
                                          </td>
                                          <td className="px-4 py-2.5 text-right">
                                            {v.amountSpent > 0
                                              ? <span className="font-semibold text-red-600">₹{v.amountSpent.toFixed(2)}</span>
                                              : <span className="text-gray-300">—</span>}
                                          </td>
                                          <td className="px-4 py-2.5 text-xs text-gray-500">{fmtDate(v.lastTriedAt)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )
                          )}

                          {!isLoadingDetail && detail && tab === "transactions" && (
                            detail.transactions.length === 0
                              ? <div className="py-8 text-center text-gray-400 text-sm">No transactions yet</div>
                              : (
                                <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
                                  <table className="w-full text-sm">
                                    <thead>
                                      <tr className="bg-gray-50 border-b border-gray-200">
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Type</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Description</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Reg No.</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Method</th>
                                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">Amount</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Status</th>
                                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Date</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {detail.transactions.map((t, ti) => (
                                        <tr key={t.id} className={`border-b border-gray-100 ${ti % 2 === 0 ? "bg-white" : "bg-gray-50/40"}`}>
                                          <td className="px-4 py-2.5">
                                            {t.type === "recharge"
                                              ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full border border-green-200"><Wallet className="h-3 w-3" />Recharge</span>
                                              : <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200"><Download className="h-3 w-3" />Download</span>}
                                          </td>
                                          <td className="px-4 py-2.5 text-gray-600 text-xs max-w-[180px] truncate" title={t.description}>{t.description}</td>
                                          <td className="px-4 py-2.5">
                                            {t.registrationNumber
                                              ? <span className="font-mono text-xs bg-gray-100 px-1.5 py-0.5 rounded">{t.registrationNumber}</span>
                                              : <span className="text-gray-300">—</span>}
                                          </td>
                                          <td className="px-4 py-2.5 text-xs text-gray-500 capitalize">{t.paymentMethod || "—"}</td>
                                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                                            <span className={t.type === "recharge" ? "text-green-600" : "text-red-600"}>
                                              {t.type === "recharge" ? "+" : "-"}₹{t.amount.toFixed(2)}
                                            </span>
                                          </td>
                                          <td className="px-4 py-2.5">
                                            {t.status === "completed"
                                              ? <Badge variant="default" className="text-[10px] py-0 px-1.5 bg-green-100 text-green-700 border-green-200 hover:bg-green-100">Done</Badge>
                                              : t.status === "failed"
                                              ? <Badge variant="destructive" className="text-[10px] py-0 px-1.5">Failed</Badge>
                                              : <Badge variant="secondary" className="text-[10px] py-0 px-1.5">Pending</Badge>}
                                          </td>
                                          <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(t.createdAt)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )
                          )}
                        </td>
                      </tr>
                    ),
                  ]
                })}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  )
}

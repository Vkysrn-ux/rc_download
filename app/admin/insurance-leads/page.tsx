"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { ArrowLeft, MessageCircle, RefreshCw } from "lucide-react"
import { INSURANCE_PURCHASE_BONUS_INR } from "@/lib/pricing"

type LeadStatus = "new" | "contacted" | "sold" | "lost"

interface Lead {
  id: string
  createdAt: string
  registrationNumber: string
  name: string
  phone: string
  account: string | null
  vehicle: string | null
  currentInsurer: string | null
  policyExpiry: string | null
  status: LeadStatus
  note: string | null
  bonusAmount: number | null
  bonusCreditedAt: string | null
}

const STATUSES: LeadStatus[] = ["new", "contacted", "sold", "lost"]
const STATUS_STYLE: Record<LeadStatus, string> = {
  new: "bg-blue-50 text-blue-700 border-blue-200",
  contacted: "bg-amber-50 text-amber-700 border-amber-200",
  sold: "bg-green-50 text-green-700 border-green-200",
  lost: "bg-gray-100 text-gray-600 border-gray-200",
}

function formatDate(value: string | null) {
  if (!value) return "-"
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}

function expiryInfo(value: string | null) {
  if (!value) return { text: "-", className: "text-gray-400" }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return { text: value, className: "text-gray-700" }
  const days = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.now()) / 86_400_000)
  const text = `${m[3]}-${m[2]}-${m[1]}`
  if (days < 0) return { text: `${text} · expired`, className: "text-red-600 font-medium" }
  if (days <= 30) return { text: `${text} · ${days}d left`, className: "text-amber-600 font-medium" }
  return { text, className: "text-gray-700" }
}

export default function AdminInsuranceLeadsPage() {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [leads, setLeads] = useState<Lead[]>([])
  const [tab, setTab] = useState<LeadStatus | "all">("new")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/insurance-leads")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Failed to load leads")
    else setLeads(json.leads || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    if (isAuthenticated && user?.role === "admin") void load()
  }, [isAuthenticated, user, load])

  const setStatus = async (lead: Lead, status: LeadStatus) => {
    if (status === lead.status) return
    if (
      status === "sold" &&
      !lead.bonusCreditedAt &&
      !window.confirm(
        `Mark ${lead.registrationNumber} as SOLD?\n\nThis credits ₹${INSURANCE_PURCHASE_BONUS_INR} cashback to the customer's wallet (once only). Do this only after the policy is actually issued.`,
      )
    )
      return
    const note = status === "lost" ? window.prompt("Reason (optional)", lead.note || "") ?? undefined : undefined
    setBusyId(lead.id)
    setError("")
    setNotice("")
    const res = await fetch("/api/admin/insurance-leads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: lead.id, status, note }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Update failed")
    else if (json.bonusCredited) setNotice(`₹${json.bonusCredited} cashback credited to ${lead.name}'s wallet.`)
    setBusyId(null)
    await load()
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: leads.length }
    for (const s of STATUSES) c[s] = leads.filter((l) => l.status === s).length
    return c
  }, [leads])
  const rows = tab === "all" ? leads : leads.filter((l) => l.status === tab)
  const cashbackPaid = leads.reduce((sum, l) => sum + (l.bonusCreditedAt ? l.bonusAmount || 0 : 0), 0)

  if (!isAuthenticated || user?.role !== "admin") return null

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white shadow-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => router.push("/admin/dashboard")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="text-base font-bold">Insurance Leads</div>
              <div className="text-xs text-muted-foreground">Quote requests from the Insurance Status Check card</div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-blue-200 bg-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">New requests</p>
            <p className="text-3xl font-bold tabular-nums text-blue-600">{counts.new || 0}</p>
            <p className="text-xs mt-1.5 text-gray-500">{counts.contacted || 0} being followed up</p>
          </div>
          <div className="rounded-xl border border-green-200 bg-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Policies sold</p>
            <p className="text-3xl font-bold tabular-nums text-green-600">{counts.sold || 0}</p>
            <p className="text-xs mt-1.5 text-gray-500">₹{cashbackPaid.toLocaleString("en-IN")} cashback credited</p>
          </div>
          <div className="rounded-xl border bg-white p-5 text-sm text-gray-600 space-y-1">
            <p className="font-semibold text-gray-900">How it works</p>
            <p>1. Chat with the customer on WhatsApp and send the quote.</p>
            <p>2. After the policy is issued, set status to Sold: ₹{INSURANCE_PURCHASE_BONUS_INR} goes to their wallet once.</p>
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {notice && <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}

        <div className="flex flex-wrap gap-2">
          {(["new", "contacted", "sold", "lost", "all"] as const).map((s) => (
            <Button key={s} variant={tab === s ? "default" : "outline"} size="sm" onClick={() => setTab(s)} className="capitalize">
              {s} ({counts[s] || 0})
            </Button>
          ))}
        </div>

        <div className="rounded-xl border bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Requested</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Vehicle</th>
                <th className="px-4 py-3">Current policy</th>
                <th className="px-4 py-3">Note</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-gray-500">
                    {loading ? "Loading…" : "No leads here yet."}
                  </td>
                </tr>
              ) : (
                rows.map((l) => {
                  const expiry = expiryInfo(l.policyExpiry)
                  return (
                    <tr key={l.id} className="align-top">
                      <td className="px-4 py-3 whitespace-nowrap">{formatDate(l.createdAt)}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{l.name}</div>
                        <a
                          href={`https://wa.me/91${l.phone.slice(-10)}?text=${encodeURIComponent(
                            `Hi ${l.name}, this is VehicleRCDownload.com regarding the insurance quote for ${l.registrationNumber}.`,
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-green-700 hover:underline"
                        >
                          <MessageCircle className="h-3 w-3" />
                          {l.phone}
                        </a>
                        {l.account && <div className="text-[11px] text-gray-400">{l.account}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs">{l.registrationNumber}</div>
                        <div className="text-xs text-gray-500">{l.vehicle || "-"}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="text-gray-700">{l.currentInsurer || "-"}</div>
                        <div className={expiry.className}>{expiry.text}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 max-w-[220px] break-words">{l.note || "-"}</td>
                      <td className="px-4 py-3">
                        <select
                          value={l.status}
                          disabled={busyId === l.id}
                          onChange={(e) => void setStatus(l, e.target.value as LeadStatus)}
                          className={`rounded-md border px-2 py-1 text-xs font-medium capitalize ${STATUS_STYLE[l.status]}`}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        {l.bonusCreditedAt && (
                          <div className="mt-1 text-[11px] text-green-700">
                            ₹{l.bonusAmount} cashback · {formatDate(l.bonusCreditedAt)}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  )
}

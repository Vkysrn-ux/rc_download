"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Check, Copy, MessageCircle, RefreshCw, X } from "lucide-react"

interface Refund {
  id: string
  createdAt: string
  amount: number
  description: string
  registrationNumber: string | null
  channel: "WhatsApp" | "Website"
  customer: string
  phone: string
  paymentMethod: string | null
  finvedexOrderId: string | null
  status: "due" | "refunded"
  note: string | null
  refundedAt: string | null
}

function formatDate(value: string | null) {
  if (!value) return "-"
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}

export default function AdminRefundsPage() {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [refunds, setRefunds] = useState<Refund[]>([])
  const [tab, setTab] = useState<"due" | "refunded">("due")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/refunds")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Failed to load refunds")
    else setRefunds(json.refunds || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    if (isAuthenticated && user?.role === "admin") void load()
  }, [isAuthenticated, user, load])

  const act = async (id: string, action: "refunded" | "dismiss") => {
    if (action === "dismiss" && !window.confirm("Mark as delivered? Use this only if the customer actually received their document.")) return
    setBusyId(id)
    setError("")
    const res = await fetch("/api/admin/refunds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactionId: id, action }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Update failed")
    setBusyId(null)
    await load()
  }

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // clipboard unavailable; the order id is still visible to copy by hand
    }
  }

  const due = useMemo(() => refunds.filter((r) => r.status === "due"), [refunds])
  const done = useMemo(() => refunds.filter((r) => r.status === "refunded"), [refunds])
  const dueTotal = due.reduce((sum, r) => sum + r.amount, 0)
  const rows = tab === "due" ? due : done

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
              <div className="text-base font-bold">Refunds</div>
              <div className="text-xs text-muted-foreground">Paid orders that were not delivered within 2 hours</div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-red-200 bg-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Refunds due</p>
            <p className="text-3xl font-bold tabular-nums text-red-600">₹{dueTotal.toLocaleString("en-IN")}</p>
            <p className="text-xs mt-1.5 text-gray-500">{due.length} order(s) waiting</p>
          </div>
          <div className="rounded-xl border bg-white p-5 text-sm text-gray-600 space-y-1">
            <p className="font-semibold text-gray-900">How to refund</p>
            <p>1. Copy the Finvedex order ID and refund it from the Finvedex dashboard.</p>
            <p>2. Click "Mark refunded" here.</p>
            <p className="text-xs text-gray-500">Registered users' wallet orders are credited back automatically and appear under Refunded.</p>
          </div>
        </div>

        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        <div className="flex gap-2">
          <Button variant={tab === "due" ? "default" : "outline"} size="sm" onClick={() => setTab("due")}>
            Due ({due.length})
          </Button>
          <Button variant={tab === "refunded" ? "default" : "outline"} size="sm" onClick={() => setTab("refunded")}>
            Refunded ({done.length})
          </Button>
        </div>

        <div className="rounded-xl border bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Finvedex order ID</th>
                <th className="px-4 py-3">{tab === "due" ? "Reason" : "Refunded"}</th>
                {tab === "due" && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-gray-500">
                    {loading ? "Loading…" : tab === "due" ? "No refunds due." : "No refunds yet."}
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{r.customer}</div>
                      {r.phone ? (
                        <a
                          href={`https://wa.me/91${r.phone.slice(-10)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-green-700 hover:underline"
                        >
                          <MessageCircle className="h-3 w-3" />
                          {r.phone}
                        </a>
                      ) : (
                        <div className="text-xs text-gray-400">No phone</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs">{r.registrationNumber || "-"}</div>
                      <div className="text-xs text-gray-500">
                        {r.channel} · {r.description.split(" - ")[0]}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">₹{r.amount}</td>
                    <td className="px-4 py-3">
                      {r.finvedexOrderId ? (
                        <button
                          type="button"
                          onClick={() => void copy(r.id, r.finvedexOrderId!)}
                          className="inline-flex items-center gap-1 font-mono text-xs text-gray-700 hover:text-primary"
                          title="Copy order ID"
                        >
                          {r.finvedexOrderId}
                          {copiedId === r.id ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />}
                        </button>
                      ) : (
                        <span className="text-xs text-gray-500">Wallet</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {tab === "due" ? r.note || "-" : (
                        <>
                          <div>{formatDate(r.refundedAt)}</div>
                          <div className="text-gray-500">{r.note}</div>
                        </>
                      )}
                    </td>
                    {tab === "due" && (
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" onClick={() => void act(r.id, "refunded")} disabled={busyId === r.id}>
                            <Check className="h-4 w-4 mr-1" />
                            Mark refunded
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="bg-transparent"
                            onClick={() => void act(r.id, "dismiss")}
                            disabled={busyId === r.id}
                            title="Customer did receive the document"
                          >
                            <X className="h-4 w-4 mr-1" />
                            Dismiss
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  )
}

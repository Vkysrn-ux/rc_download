"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowLeft, Plus, RefreshCw } from "lucide-react"

interface Offer {
  id: string
  code: string
  title: string
  bonusPercent: number
  maxBonus: number
  minRecharge: number
  rechargeNumber: number | null
  newCustomersSince: string | null
  startsAt: string
  endsAt: string
  isActive: boolean
  maxRedemptions: number | null
  usedCount: number
  pendingCount: number
  bonusPaid: number
  rechargeTotal: number
}

interface Redemption {
  createdAt: string
  creditedAt: string | null
  status: "reserved" | "credited" | "cancelled"
  code: string
  name: string | null
  phone: string | null
  rechargeAmount: number
  bonusAmount: number
}

const fmtDate = (v: string | null) =>
  v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "-"
const fmtTime = (v: string | null) =>
  v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-"

function todayIst() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)
}

const EMPTY_FORM = () => ({
  code: "NEW25",
  title: "25% extra on your 2nd recharge",
  bonusPercent: "25",
  maxBonus: "25",
  minRecharge: "100",
  rechargeNumber: "2",
  newCustomersOnly: true,
  newCustomersSince: todayIst(),
  startsAt: todayIst(),
  endsAt: `${new Date().getFullYear()}-12-31`,
  maxRedemptions: "",
})

function status(o: Offer) {
  const now = Date.now()
  if (!o.isActive) return { label: "Paused", cls: "bg-gray-100 text-gray-600" }
  if (new Date(o.endsAt).getTime() < now) return { label: "Ended", cls: "bg-gray-100 text-gray-600" }
  if (new Date(o.startsAt).getTime() > now) return { label: "Scheduled", cls: "bg-blue-100 text-blue-700" }
  return { label: "Running", cls: "bg-green-100 text-green-700" }
}

export default function AdminOffersPage() {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [offers, setOffers] = useState<Offer[]>([])
  const [redemptions, setRedemptions] = useState<Redemption[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/offers")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Failed to load offers")
    else {
      setOffers(json.offers || [])
      setRedemptions(json.redemptions || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    if (isAuthenticated && user?.role === "admin") void load()
  }, [isAuthenticated, user, load])

  const save = async () => {
    setSaving(true)
    setError("")
    const res = await fetch("/api/admin/offers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: form.code,
        title: form.title,
        bonusPercent: Number(form.bonusPercent),
        maxBonus: Number(form.maxBonus),
        minRecharge: Number(form.minRecharge),
        rechargeNumber: form.rechargeNumber ? Number(form.rechargeNumber) : null,
        newCustomersOnly: form.newCustomersOnly,
        newCustomersSince: form.newCustomersSince,
        startsAt: form.startsAt,
        endsAt: form.endsAt,
        maxRedemptions: form.maxRedemptions ? Number(form.maxRedemptions) : null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) {
      setError(json?.error || "Could not save the offer")
      return
    }
    setShowForm(false)
    setForm(EMPTY_FORM())
    await load()
  }

  const toggle = async (o: Offer) => {
    await fetch("/api/admin/offers", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: o.id, isActive: !o.isActive }),
    })
    await load()
  }

  if (!isAuthenticated || user?.role !== "admin") return null

  const set = (k: keyof ReturnType<typeof EMPTY_FORM>) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white shadow-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => router.push("/admin/dashboard")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <div className="text-base font-bold">Offers</div>
              <div className="text-xs text-muted-foreground">Recharge bonus codes</div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 sm:mr-2 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button size="sm" onClick={() => setShowForm((s) => !s)}>
              <Plus className="h-4 w-4 mr-1" />
              New offer
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-5">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        {showForm && (
          <div className="rounded-xl border bg-white p-5 space-y-4">
            <div className="font-semibold">New offer</div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>Code (customers type this)</Label>
                <Input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Title (shown to customers)</Label>
                <Input value={form.title} onChange={set("title")} />
              </div>
              <div className="space-y-1">
                <Label>Bonus %</Label>
                <Input type="number" value={form.bonusPercent} onChange={set("bonusPercent")} />
              </div>
              <div className="space-y-1">
                <Label>Maximum bonus (₹)</Label>
                <Input type="number" value={form.maxBonus} onChange={set("maxBonus")} />
              </div>
              <div className="space-y-1">
                <Label>Minimum recharge (₹)</Label>
                <Input type="number" value={form.minRecharge} onChange={set("minRecharge")} />
              </div>
              <div className="space-y-1">
                <Label>Only on recharge number (blank = any)</Label>
                <Input type="number" value={form.rechargeNumber} onChange={set("rechargeNumber")} placeholder="e.g. 2 = second recharge" />
              </div>
              <div className="space-y-1">
                <Label>Starts</Label>
                <Input type="date" value={form.startsAt} onChange={set("startsAt")} />
              </div>
              <div className="space-y-1">
                <Label>Ends (inclusive)</Label>
                <Input type="date" value={form.endsAt} onChange={set("endsAt")} />
              </div>
              <div className="space-y-1">
                <Label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.newCustomersOnly}
                    onChange={(e) => setForm((f) => ({ ...f, newCustomersOnly: e.target.checked }))}
                  />
                  New customers only — accounts created on/after
                </Label>
                <Input type="date" value={form.newCustomersSince} onChange={set("newCustomersSince")} disabled={!form.newCustomersOnly} />
              </div>
              <div className="space-y-1">
                <Label>Total uses limit (blank = no limit)</Label>
                <Input type="number" value={form.maxRedemptions} onChange={set("maxRedemptions")} />
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Each account can use a code once. Example: 25%, max ₹25, minimum ₹100 → a ₹100 recharge gets ₹25 extra; a ₹500
              recharge also gets ₹25. The bonus is added automatically when the payment succeeds.
            </p>
            <div className="flex gap-2">
              <Button onClick={() => void save()} disabled={saving}>
                {saving ? "Saving…" : "Create offer"}
              </Button>
              <Button variant="outline" className="bg-transparent" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="rounded-xl border bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Rule</th>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3 text-right">Used</th>
                <th className="px-4 py-3 text-right">Bonus paid</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {offers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-gray-500">
                    {loading ? "Loading…" : "No offers yet. Click \"New offer\"."}
                  </td>
                </tr>
              ) : (
                offers.map((o) => {
                  const s = status(o)
                  return (
                    <tr key={o.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold">{o.code}</div>
                        <div className="text-xs text-gray-500">{o.title}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-700">
                        {o.bonusPercent}% up to ₹{o.maxBonus} on ₹{o.minRecharge}+
                        {o.rechargeNumber ? ` · recharge #${o.rechargeNumber} only` : ""}
                        {o.newCustomersSince ? ` · accounts since ${fmtDate(o.newCustomersSince)}` : ""}
                        {o.maxRedemptions ? ` · max ${o.maxRedemptions} uses` : ""}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {fmtDate(o.startsAt)} – {fmtDate(o.endsAt)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {o.usedCount}
                        {o.pendingCount ? <div className="text-xs text-gray-400">{o.pendingCount} paying</div> : null}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        ₹{o.bonusPaid}
                        <div className="text-xs text-gray-400">on ₹{o.rechargeTotal} recharges</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" className="bg-transparent" onClick={() => void toggle(o)}>
                          {o.isActive ? "Pause" : "Resume"}
                        </Button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border bg-white overflow-x-auto">
          <div className="px-4 py-3 font-semibold text-sm">Recent uses</div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3 text-right">Recharge</th>
                <th className="px-4 py-3 text-right">Bonus</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {redemptions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-gray-500">No uses yet.</td>
                </tr>
              ) : (
                redemptions.map((r, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtTime(r.creditedAt || r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{r.name || "-"}</div>
                      <div className="text-xs text-gray-500">{r.phone || ""}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{r.code}</td>
                    <td className="px-4 py-3 text-right tabular-nums">₹{r.rechargeAmount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">₹{r.bonusAmount}</td>
                    <td className="px-4 py-3 text-xs">
                      {r.status === "credited" ? "✅ Credited" : r.status === "reserved" ? "⏳ Waiting for payment" : "✖ Not eligible"}
                    </td>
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

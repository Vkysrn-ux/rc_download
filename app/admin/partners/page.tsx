"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ArrowLeft, Check, Copy, KeyRound, Pause, Play, Plus, RefreshCw, Wallet } from "lucide-react"

type Usage = {
  hits: number
  success: number
  cached: number
  live: number
  notFound: number
  failed: number
  rejected: number
  charged: number
}

interface Partner {
  id: string
  name: string
  keyPrefix: string
  pricePerHit: number
  balance: number
  isActive: boolean
  createdAt: string
  today: Usage
  month: Usage
  allTime: Usage
}

type Daily = Usage & { day: string }

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

function UsageBlock({ label, u }: { label: string; u: Usage }) {
  return (
    <div className="rounded-lg border bg-gray-50 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{u.hits.toLocaleString("en-IN")}</div>
      <div className="text-xs text-gray-500">total requests</div>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
        <span className="text-green-700">Success {u.success}</span>
        <span className="text-gray-600">Charged {inr(u.charged)}</span>
        <span className="text-gray-600">· from cache {u.cached}</span>
        <span className="text-gray-600">· live {u.live}</span>
        <span className="text-amber-700">Not found {u.notFound}</span>
        <span className="text-red-700">Failed {u.failed}</span>
        <span className="text-red-700">No balance {u.rejected}</span>
      </div>
    </div>
  )
}

export default function AdminPartnersPage() {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [partners, setPartners] = useState<Partner[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [newName, setNewName] = useState("")
  const [newPrice, setNewPrice] = useState("")
  const [shownKey, setShownKey] = useState<{ name: string; key: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [dailyFor, setDailyFor] = useState<string | null>(null)
  const [daily, setDaily] = useState<Daily[]>([])

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") router.push("/login")
  }, [isAuthenticated, user, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    const res = await fetch("/api/admin/partners")
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Failed to load partners")
    else setPartners(json.partners || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    if (isAuthenticated && user?.role === "admin") void load()
  }, [isAuthenticated, user, load])

  const loadDaily = async (id: string) => {
    if (dailyFor === id) {
      setDailyFor(null)
      return
    }
    const res = await fetch(`/api/admin/partners/${id}?days=31`)
    const json = await res.json().catch(() => ({}))
    setDaily(json.daily || [])
    setDailyFor(id)
  }

  const patch = async (id: string, body: Record<string, unknown>) => {
    setError("")
    const res = await fetch(`/api/admin/partners/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json?.error || "Update failed")
    await load()
    return json
  }

  const create = async () => {
    const price = Number(newPrice)
    if (!newName.trim() || !Number.isFinite(price) || price < 0) {
      setError("Enter a partner name and a price per hit (₹).")
      return
    }
    const res = await fetch("/api/admin/partners", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: newName.trim(), pricePerHit: price }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(json?.error || "Could not create partner")
      return
    }
    setShownKey({ name: newName.trim(), key: json.apiKey })
    setNewName("")
    setNewPrice("")
    await load()
  }

  const topup = async (p: Partner) => {
    const value = window.prompt(`Add balance for ${p.name} (₹). Use this after they have paid you:`)
    if (!value) return
    const amount = Number(value)
    if (!(amount > 0)) return window.alert("Enter an amount above 0.")
    const note = window.prompt("Note (optional, e.g. UPI ref):") || undefined
    await patch(p.id, { action: "topup", amount, note })
  }

  const changePrice = async (p: Partner) => {
    const value = window.prompt(`Price per successful lookup for ${p.name} (₹):`, String(p.pricePerHit))
    if (value === null) return
    const price = Number(value)
    if (!Number.isFinite(price) || price < 0) return window.alert("Enter a valid price.")
    await patch(p.id, { action: "price", pricePerHit: price })
  }

  const rotateKey = async (p: Partner) => {
    if (!window.confirm(`Create a new key for ${p.name}? Their current key stops working immediately.`)) return
    const json = await patch(p.id, { action: "rotate-key" })
    if (json?.apiKey) setShownKey({ name: p.name, key: json.apiKey })
  }

  const copyKey = async () => {
    if (!shownKey) return
    try {
      await navigator.clipboard.writeText(shownKey.key)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard unavailable; the key is selectable on screen
    }
  }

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
              <div className="text-base font-bold">API Partners</div>
              <div className="text-xs text-muted-foreground">Websites using our RC API · prepaid balance · usage</div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-5">
        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        {shownKey && (
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 space-y-2">
            <div className="font-semibold">API key for {shownKey.name} — copy it now, it won&apos;t be shown again</div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-white px-2 py-1 text-sm">{shownKey.key}</code>
              <Button size="sm" variant="outline" onClick={() => void copyKey()}>
                {copied ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShownKey(null)}>
                Done
              </Button>
            </div>
            <div className="text-xs text-gray-600">
              Use it in the partner site as <code>RC_API_KEY</code> with <code>RC_API_AUTH_HEADER_NAME=&quot;X-API-Key&quot;</code>.
            </div>
          </div>
        )}

        <div className="rounded-xl border bg-white p-4">
          <div className="text-sm font-semibold mb-2">Add partner</div>
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Name (e.g. Tollmate)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Input
              className="max-w-[160px]"
              placeholder="₹ per hit"
              inputMode="decimal"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
            />
            <Button onClick={() => void create()}>
              <Plus className="h-4 w-4 mr-1" />
              Create & get key
            </Button>
          </div>
        </div>

        {partners.length === 0 && !loading && <div className="text-sm text-gray-500">No partners yet.</div>}

        {partners.map((p) => {
          const hitsLeft = p.pricePerHit > 0 ? Math.floor(p.balance / p.pricePerHit) : null
          const low = hitsLeft !== null && hitsLeft < 20
          return (
            <div key={p.id} className="rounded-xl border bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold">{p.name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        p.isActive ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"
                      }`}
                    >
                      {p.isActive ? "Active" : "Paused"}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 font-mono">Key {p.keyPrefix}…</div>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-bold tabular-nums ${low ? "text-red-600" : "text-gray-900"}`}>{inr(p.balance)}</div>
                  <div className="text-xs text-gray-500">
                    {inr(p.pricePerHit)} per hit{hitsLeft !== null ? ` · about ${hitsLeft} lookups left` : " · free"}
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <UsageBlock label="Today" u={p.today} />
                <UsageBlock label="This month" u={p.month} />
                <UsageBlock label="All time" u={p.allTime} />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void topup(p)}>
                  <Wallet className="h-4 w-4 mr-1" />
                  Add balance
                </Button>
                <Button size="sm" variant="outline" onClick={() => void changePrice(p)}>
                  Change price
                </Button>
                <Button size="sm" variant="outline" onClick={() => void patch(p.id, { action: "active", isActive: !p.isActive })}>
                  {p.isActive ? <Pause className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}
                  {p.isActive ? "Pause" : "Resume"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => void rotateKey(p)}>
                  <KeyRound className="h-4 w-4 mr-1" />
                  New key
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void loadDaily(p.id)}>
                  {dailyFor === p.id ? "Hide daily usage" : "Daily usage (31 days)"}
                </Button>
              </div>

              {dailyFor === p.id && (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-3 py-2">Day</th>
                        <th className="px-3 py-2 text-right">Requests</th>
                        <th className="px-3 py-2 text-right">Success</th>
                        <th className="px-3 py-2 text-right">Cache</th>
                        <th className="px-3 py-2 text-right">Live</th>
                        <th className="px-3 py-2 text-right">Not found</th>
                        <th className="px-3 py-2 text-right">Failed</th>
                        <th className="px-3 py-2 text-right">No balance</th>
                        <th className="px-3 py-2 text-right">Charged</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y tabular-nums">
                      {daily.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-6 text-center text-gray-500">
                            No requests in the last 31 days.
                          </td>
                        </tr>
                      ) : (
                        daily.map((d) => (
                          <tr key={String(d.day)}>
                            <td className="px-3 py-2">{new Date(d.day).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</td>
                            <td className="px-3 py-2 text-right">{d.hits}</td>
                            <td className="px-3 py-2 text-right text-green-700">{d.success}</td>
                            <td className="px-3 py-2 text-right">{d.cached}</td>
                            <td className="px-3 py-2 text-right">{d.live}</td>
                            <td className="px-3 py-2 text-right">{d.notFound}</td>
                            <td className="px-3 py-2 text-right">{d.failed}</td>
                            <td className="px-3 py-2 text-right">{d.rejected}</td>
                            <td className="px-3 py-2 text-right">{inr(d.charged)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        })}
      </main>
    </div>
  )
}

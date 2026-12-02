"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle2, Gift, MessageCircle, ShieldAlert, ShieldCheck, ShieldQuestion, UserPlus } from "lucide-react"

import { useAuth } from "@/lib/auth-context"
import { insuranceQuoteWhatsAppUrl } from "@/lib/order-ref"
import { INSURANCE_CHECK_PRICE_INR, INSURANCE_PURCHASE_BONUS_INR } from "@/lib/pricing"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type Report = {
  registrationNumber: string
  vehicle: string
  vehicleClass: string
  fuelType: string
  insurer: string
  policyNumber: string
  validUpto: string
  status: "active" | "expiring_soon" | "expired" | "unknown"
  daysLeft: number | null
  puccValidUpto: string
  fitnessValidUpto: string
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function formatDate(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "")
  return m ? `${m[3]}-${MONTHS[+m[2] - 1]}-${m[1]}` : value || "-"
}

function normalizeRegistration(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "")
}

const STATUS_VIEW = {
  active: { label: "Active", icon: ShieldCheck, className: "border-green-200 bg-green-50 text-green-800" },
  expiring_soon: { label: "Expiring soon", icon: ShieldAlert, className: "border-amber-200 bg-amber-50 text-amber-800" },
  expired: { label: "Expired", icon: ShieldAlert, className: "border-red-200 bg-red-50 text-red-800" },
  unknown: { label: "Not on record", icon: ShieldQuestion, className: "border-gray-200 bg-gray-50 text-gray-700" },
} as const

function statusLine(r: Report) {
  if (r.status === "expired") return `Expired ${Math.abs(r.daysLeft ?? 0)} day(s) ago — driving without insurance attracts a fine. Renew now.`
  if (r.status === "expiring_soon") return `Expires in ${r.daysLeft} day(s). Renew before it lapses to keep your No-Claim Bonus.`
  if (r.status === "active") return `Valid for ${r.daysLeft} more day(s).`
  return "No insurance details on RTO records for this vehicle."
}

export function InsuranceCheckPanel() {
  const router = useRouter()
  const { user, isAuthenticated, updateWalletBalance } = useAuth()

  const [registration, setRegistration] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [needsRecharge, setNeedsRecharge] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [charged, setCharged] = useState(false)

  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [note, setNote] = useState("")
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState("")
  const [quoteSent, setQuoteSent] = useState(false)

  const reset = () => {
    setRegistration("")
    setError("")
    setNeedsRecharge(false)
    setReport(null)
    setCharged(false)
    setNote("")
    setQuoteError("")
    setQuoteSent(false)
  }

  const check = async () => {
    const reg = normalizeRegistration(registration)
    if (!reg || loading) return
    setLoading(true)
    setError("")
    setNeedsRecharge(false)
    try {
      const res = await fetch(`/api/insurance/check?registrationNumber=${encodeURIComponent(reg)}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) {
        setNeedsRecharge(Boolean(json?.needsRecharge))
        throw new Error(json?.error || "Insurance check failed")
      }
      setReport(json.data)
      setCharged(Boolean(json.walletCharged))
      if (typeof json.walletBalance === "number") updateWalletBalance(json.walletBalance)
      setRegistration(reg)
      setName((v) => v || user?.name || "")
      setPhone((v) => v || (user?.phone || "").replace(/^\+?91/, ""))
    } catch (e: any) {
      setError(e?.message || "Insurance check failed")
    } finally {
      setLoading(false)
    }
  }

  const requestQuote = async () => {
    if (!report || quoteLoading) return
    setQuoteLoading(true)
    setQuoteError("")
    try {
      const res = await fetch("/api/insurance/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ registrationNumber: report.registrationNumber, name, phone, note: note || undefined }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Could not send your request")
      setQuoteSent(true)
    } catch (e: any) {
      setQuoteError(e?.message || "Could not send your request")
    } finally {
      setQuoteLoading(false)
    }
  }

  const bonusText = `₹${INSURANCE_PURCHASE_BONUS_INR} wallet cashback`

  if (!isAuthenticated) {
    return (
      <div className="px-4 pb-4">
        <PriceHeader />
        <div className="mt-4 rounded-lg border bg-muted/20 p-4 text-center space-y-3">
          <UserPlus className="h-6 w-6 mx-auto text-muted-foreground" />
          <div className="text-sm">
            Check any vehicle&apos;s insurance company and expiry date for just ₹{INSURANCE_CHECK_PRICE_INR}, and get a renewal
            quote from us with <span className="font-semibold text-emerald-700">{bonusText}</span>. Register free (you get ₹30 in
            your wallet) to use it.
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button className="w-full h-11" onClick={() => router.push("/signup")}>
              Register — it&apos;s free
            </Button>
            <Button variant="outline" className="w-full h-11 bg-transparent" onClick={() => router.push("/login")}>
              Login
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const view = report ? STATUS_VIEW[report.status] : null

  return (
    <div className="px-4 pb-4">
      <PriceHeader />

      <div className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="insurance-vrn" className="text-xs font-semibold uppercase tracking-wide">
            Vehicle Registration Number
          </Label>
          <Input
            id="insurance-vrn"
            placeholder="TN09AB1234"
            value={registration}
            onChange={(e) => !report && setRegistration(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && void check()}
            className="h-11 font-mono tracking-widest"
            autoComplete="off"
            disabled={loading || Boolean(report)}
          />
        </div>

        {error ? (
          <div className="text-sm text-destructive">
            {error}{" "}
            {needsRecharge ? (
              <button type="button" className="underline font-medium" onClick={() => router.push("/wallet/recharge")}>
                Recharge wallet
              </button>
            ) : null}
          </div>
        ) : null}

        {report ? (
          <Button className="w-full h-11" variant="outline" onClick={reset}>
            Check another vehicle
          </Button>
        ) : (
          <Button className="w-full h-11" disabled={!normalizeRegistration(registration) || loading} onClick={() => void check()}>
            {loading ? "Checking..." : `Check Insurance (₹${INSURANCE_CHECK_PRICE_INR})`}
          </Button>
        )}

        {report && view ? (
          <div className="space-y-4">
            <div className={cn("rounded-lg border p-4", view.className)}>
              <div className="flex items-center gap-2 font-semibold">
                <view.icon className="h-5 w-5" />
                Insurance: {view.label}
              </div>
              <div className="mt-1 text-sm">{statusLine(report)}</div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { label: "Vehicle", value: [report.registrationNumber, report.vehicle].filter(Boolean).join(" · ") },
                { label: "Insurance Company", value: report.insurer || "-" },
                { label: "Policy Number", value: report.policyNumber || "-" },
                { label: "Insurance Valid Upto", value: formatDate(report.validUpto) },
                { label: "PUC Valid Upto", value: formatDate(report.puccValidUpto) },
                { label: "Fitness Valid Upto", value: formatDate(report.fitnessValidUpto) },
              ].map((item) => (
                <div key={item.label} className="rounded-md border bg-white p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</div>
                  <div className="mt-1 text-sm font-semibold break-words">{item.value}</div>
                </div>
              ))}
            </div>
            {!charged ? <div className="text-xs text-muted-foreground">No charge — nothing was found to show.</div> : null}

            <div className="rounded-xl border-2 border-emerald-300 bg-gradient-to-br from-emerald-50 to-white p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-emerald-600 p-2 text-white shrink-0">
                  <Gift className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-emerald-900">
                    {report.status === "active" ? "Save on your next renewal" : "Renew with us"} + get {bonusText}
                  </div>
                  <div className="text-sm text-emerald-900/80">
                    Get the best quote from top insurers. Buy your policy through us and we add {bonusText} after the policy is
                    issued.
                  </div>
                </div>
              </div>

              {quoteSent ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
                    <CheckCircle2 className="h-5 w-5" />
                    Request received! Our insurance advisor will contact you on WhatsApp shortly.
                  </div>
                  <Button asChild className="w-full h-11 bg-[#25D366] hover:bg-[#1ebe5b] text-white">
                    <a
                      href={insuranceQuoteWhatsAppUrl(
                        report.registrationNumber,
                        [report.vehicle, report.validUpto ? `Policy valid upto ${formatDate(report.validUpto)}` : ""]
                          .filter(Boolean)
                          .join(", "),
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="h-4 w-4 mr-2" />
                      Chat with us on WhatsApp now
                    </a>
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="ins-name" className="text-xs">
                        Your name
                      </Label>
                      <Input id="ins-name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 bg-white" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ins-phone" className="text-xs">
                        WhatsApp number
                      </Label>
                      <Input
                        id="ins-phone"
                        inputMode="numeric"
                        maxLength={10}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                        className="h-10 bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ins-note" className="text-xs">
                      Anything we should know? (optional)
                    </Label>
                    <Input
                      id="ins-note"
                      placeholder="e.g. want zero-dep cover, had a claim last year"
                      value={note}
                      maxLength={300}
                      onChange={(e) => setNote(e.target.value)}
                      className="h-10 bg-white"
                    />
                  </div>
                  {quoteError ? <div className="text-sm text-destructive">{quoteError}</div> : null}
                  <Button
                    className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 text-white"
                    disabled={quoteLoading || name.trim().length < 2 || phone.length !== 10}
                    onClick={() => void requestQuote()}
                  >
                    {quoteLoading ? "Sending..." : "Get Free Insurance Quote"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function PriceHeader() {
  return (
    <>
      <div className="flex items-center justify-between gap-4 pt-2">
        <div className="text-sm text-muted-foreground">Vehicle Insurance Check</div>
        <div className="text-3xl font-bold">₹{INSURANCE_CHECK_PRICE_INR}</div>
      </div>
      <div className="text-xs text-muted-foreground -mt-1">per check · charged only when details are found</div>
    </>
  )
}

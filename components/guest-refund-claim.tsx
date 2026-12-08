"use client"

import { useEffect, useState } from "react"
import { Undo2, Loader2 } from "lucide-react"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/**
 * Shown on the dashboard when this account's mobile number has paid guest orders that failed:
 * the customer verifies the number with a WhatsApp OTP and the amount moves into the wallet.
 */
export default function GuestRefundClaim() {
  const { isAuthenticated, updateWalletBalance } = useAuth()
  const [total, setTotal] = useState(0)
  const [count, setCount] = useState(0)
  const [step, setStep] = useState<"idle" | "sent" | "done">("idle")
  const [otp, setOtp] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [credited, setCredited] = useState(0)

  useEffect(() => {
    if (!isAuthenticated) return
    fetch("/api/wallet/guest-refunds")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) {
          setTotal(Number(d.total) || 0)
          setCount(Number(d.count) || 0)
        }
      })
      .catch(() => {})
  }, [isAuthenticated])

  if (!isAuthenticated || (count === 0 && step !== "done")) return null

  const call = async (body: object) => {
    setBusy(true)
    setError("")
    const res = await fetch("/api/wallet/guest-refunds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    setBusy(false)
    return json
  }

  const send = async () => {
    const j = await call({ action: "send" })
    if (j?.ok) setStep("sent")
    else setError(j?.error || "Could not send the code.")
  }

  const verify = async () => {
    const j = await call({ action: "verify", otp })
    if (j?.ok) {
      setCredited(Number(j.credited) || 0)
      if (typeof j.walletBalance === "number") updateWalletBalance(j.walletBalance)
      setStep("done")
      setCount(0)
    } else setError(j?.error || "Could not verify the code.")
  }

  if (step === "done") {
    return (
      <div className="rounded-2xl border border-green-200 bg-green-50 p-3 text-sm text-green-900 sm:p-4">
        ✅ ₹{credited} has been added to your wallet.
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-xl bg-blue-600 p-2 text-white">
          <Undo2 className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="text-sm font-bold text-gray-900 sm:text-base">₹{total} refund available</div>
            <div className="text-xs text-gray-700 sm:text-sm">
              {count} paid order{count === 1 ? "" : "s"} from your mobile number failed. Verify your number on WhatsApp to add
              the money to your wallet now.
            </div>
          </div>
          {step === "idle" ? (
            <Button size="sm" onClick={() => void send()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Send WhatsApp code
            </Button>
          ) : (
            <div className="flex gap-2">
              <Input
                inputMode="numeric"
                placeholder="6-digit code"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="h-9 max-w-[140px] bg-white"
              />
              <Button size="sm" onClick={() => void verify()} disabled={busy || otp.length < 6}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Add to wallet
              </Button>
            </div>
          )}
          {error ? <div className="text-xs text-red-600">{error}</div> : null}
        </div>
      </div>
    </div>
  )
}

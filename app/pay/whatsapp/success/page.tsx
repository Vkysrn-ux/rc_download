"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"

function WhatsappSuccessContent() {
  const searchParams = useSearchParams()
  const id = searchParams.get("id") || ""
  const [state, setState] = useState<"checking" | "sent" | "failed" | "waiting">("checking")

  // Finvedex doesn't call our webhook, so confirm the payment ourselves: ask the server to verify with
  // Finvedex (which also delivers the document), retrying for ~1 minute while the payment settles.
  useEffect(() => {
    if (!id) return
    let cancelled = false
    ;(async () => {
      for (let attempt = 0; attempt < 20 && !cancelled; attempt++) {
        try {
          const res = await fetch("/api/whatsapp/pay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id }),
          })
          const json = await res.json().catch(() => null)
          if (json?.status === "fulfilled") return !cancelled && setState("sent")
          if (json?.status === "delivery_failed" || json?.status === "failed") return !cancelled && setState("failed")
        } catch {
          // network blip — keep polling
        }
        await new Promise((resolve) => setTimeout(resolve, 3000))
      }
      if (!cancelled) setState("waiting")
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-green-50 p-4 flex items-center justify-center">
      <Card className="max-w-md w-full">
        <CardHeader className="text-center">
          <div className="text-6xl mb-3">✅</div>
          <CardTitle className="text-green-700">Payment Successful!</CardTitle>
          <CardDescription>
            {state === "sent"
              ? "Your document has been sent to your WhatsApp."
              : state === "failed"
                ? "We hit a problem sending your document. Please contact support on WhatsApp with the reference below."
                : "Confirming your payment — your document will be sent to your WhatsApp in a few seconds."}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-center space-y-3">
          <div className="bg-green-50 rounded-lg p-4">
            <p className="text-sm text-gray-600">
              📱 Check your WhatsApp — you'll receive the document within a few seconds.
            </p>
          </div>
          {id && (
            <p className="text-xs text-gray-400">Reference: {id.slice(0, 8).toUpperCase()}</p>
          )}
          <p className="text-sm text-gray-500">
            If you don't receive it within 2 minutes, please contact support on WhatsApp.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

export default function WhatsappSuccessPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><p>Loading…</p></div>}>
      <WhatsappSuccessContent />
    </Suspense>
  )
}

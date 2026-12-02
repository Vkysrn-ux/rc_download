/**
 * Runs once when the Next.js server starts. Starts the WhatsApp payment reconciler: every minute it asks
 * Finvedex about recent unsettled WhatsApp orders and delivers the document for any that were paid.
 * Every 5 minutes it also settles website payments Finvedex never told us about, then flags paid orders
 * that were never delivered for refund.
 * Production only, so a local dev server never messages real customers.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return

  const g = globalThis as any
  if (g.__waReconcileTimer) return

  let tick = 0
  g.__waReconcileTimer = setInterval(async () => {
    tick++
    try {
      const { reconcileWhatsappPayments } = await import("@/lib/server/whatsapp/settle")
      // Older orders (15 min – 6 h) are re-checked every 5th run only.
      await reconcileWhatsappPayments({ includeOlder: tick % 5 === 0 })
    } catch (err: any) {
      console.error("[wa-reconcile] run failed:", err?.message || err)
    }

    if (tick % 5 === 0) {
      try {
        const { reconcileWebsitePayments } = await import("@/lib/server/payment-settle")
        const { settled, expired } = await reconcileWebsitePayments()
        if (settled || expired) console.log(`[payments] settled ${settled} paid order(s), expired ${expired} unpaid order(s)`)
      } catch (err: any) {
        console.error("[payments] run failed:", err?.message || err)
      }

      try {
        const { reconcileUndeliveredOrders } = await import("@/lib/server/fulfillment")
        const { flagged, credited } = await reconcileUndeliveredOrders()
        if (flagged || credited) console.log(`[refunds] flagged ${flagged} guest order(s), credited ${credited} wallet order(s)`)
      } catch (err: any) {
        console.error("[refunds] run failed:", err?.message || err)
      }
    }
  }, 60_000)
  g.__waReconcileTimer.unref?.()
}

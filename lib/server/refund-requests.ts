import { dbQuery } from "@/lib/server/db"
import { makeOrderRef } from "@/lib/order-ref"
import { notifyOwner } from "@/lib/server/order-alerts"
import { sendText } from "@/lib/server/whatsapp/zingchat"
import { REFERRAL_SIGNUP_BONUS_INR } from "@/lib/pricing"

/**
 * Guests who paid for an order that failed can ask for a bank refund on WhatsApp ("REFUND" or "REFUND <order ref>")
 * instead of registering, and check its status any time. The order goes on Admin → Refunds as due; when the admin
 * marks it refunded the customer is told on WhatsApp (notifyGuestRefunded).
 */

const REQUEST_NOTE = "Customer asked for bank refund on WhatsApp"
const BANK_DAYS = "5–7 working days"

type Row = {
  id: string
  amount: string | number
  description: string
  registration_number: string | null
  gateway_order_id: string | null
  user_id: string | null
  delivered_at: string | null
  failure_alert_at: string | null
  refund_status: "none" | "due" | "refunded"
  refund_note: string | null
  refunded_at: string | null
  created_at: string
}

const COLUMNS = `id, amount, description, registration_number, gateway_order_id, user_id, delivered_at, failure_alert_at,
  refund_status, refund_note, refunded_at, created_at`

function last10(phone: string) {
  const d = (phone || "").replace(/\D/g, "")
  return d.length >= 10 ? d.slice(-10) : ""
}

function fmt(v: string | null) {
  return v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }) : ""
}

function label(r: Row) {
  const service = String(r.description || "").split(" - ")[0] || "Order"
  return `*${r.registration_number || "-"}* · ${service} · ₹${Math.abs(Number(r.amount))} (${fmt(r.created_at)})`
}

function ref(r: Row) {
  return r.gateway_order_id || makeOrderRef(r.id)
}

async function findByRef(orderRef: string): Promise<Row | null> {
  const key = orderRef.trim().toLowerCase()
  const rows = await dbQuery<Row>(
    `SELECT ${COLUMNS} FROM transactions
      WHERE type = 'download' AND status = 'completed'
        AND (id = ? OR gateway_order_id = ? OR CONCAT('rc', LEFT(REPLACE(id, '-', ''), 18)) = ?) LIMIT 1`,
    [key, key, key],
  )
  return rows[0] ?? null
}

/** Paid guest orders from this mobile in the last 60 days that failed, or that have a refund on record. */
async function findByPhone(phone10: string): Promise<Row[]> {
  if (!phone10) return []
  return dbQuery<Row>(
    `SELECT ${COLUMNS} FROM transactions
      WHERE user_id IS NULL AND type = 'download' AND status = 'completed' AND description LIKE ?
        AND created_at > NOW() - INTERVAL 60 DAY
        AND (refund_status IN ('due', 'refunded') OR (delivered_at IS NULL AND failure_alert_at IS NOT NULL))
      ORDER BY created_at DESC LIMIT 5`,
    [`%${phone10}%`],
  )
}

/** Moves a failed order to "refund due" (once) and tells the owner. Returns false if it was delivered meanwhile. */
async function requestRefund(r: Row, customerPhone: string): Promise<boolean> {
  const res = (await dbQuery(
    `UPDATE transactions
        SET refund_status = 'due', refund_note = ?
      WHERE id = ? AND delivered_at IS NULL AND refund_status IN ('none', 'due') AND COALESCE(refund_note, '') <> ?`,
    [REQUEST_NOTE, r.id, REQUEST_NOTE],
  )) as any
  if (!res?.affectedRows) {
    const fresh = await dbQuery<{ delivered_at: string | null }>("SELECT delivered_at FROM transactions WHERE id = ?", [r.id])
    return !fresh[0]?.delivered_at
  }
  await notifyOwner(
    `↩️ *Bank refund requested* on WhatsApp\n\n${label(r)}\nCustomer: ${customerPhone} (chat: wa.me/${customerPhone})\nOrder ref: ${ref(r)}\n\nRefund on Finvedex, then Admin → Refunds → Mark refunded (the customer is told automatically).`,
  )
  return true
}

function statusLine(r: Row, justRequested: boolean) {
  if (r.refund_status === "refunded") {
    const toWallet = /wallet/i.test(r.refund_note || "")
    return `✅ ${label(r)}\nRefunded on ${fmt(r.refunded_at)}${toWallet ? " to your VehicleRCDownload wallet." : `. Bank refunds take ${BANK_DAYS} to show in your account.`}`
  }
  if (r.delivered_at) return `📄 ${label(r)}\nThis order was delivered, so no refund is due.`
  return `⏳ ${label(r)}\n${justRequested ? "Refund request received." : "Refund in process."} The amount will be refunded to your original payment method within ${BANK_DAYS}.`
}

/** Handles "REFUND", "REFUND STATUS" and "REFUND <order ref>" from a WhatsApp customer. */
export async function handleRefundMessage(phone: string, orderRef: string | null, isRegistered: boolean) {
  let rows: Row[] = []
  if (orderRef) {
    const r = await findByRef(orderRef)
    if (r) rows = [r]
  } else {
    rows = await findByPhone(last10(phone))
  }

  if (!rows.length) {
    const hint = orderRef
      ? `We couldn't find a paid order with reference *${orderRef}*. Please check the reference.`
      : `We couldn't find a failed paid order from this WhatsApp number.\n\nIf you paid with a different mobile number, send *REFUND* followed by your order reference (shown on the payment page), e.g. *REFUND rc1a2b3c…*`
    const walletNote = isRegistered ? `\n\nRegistered users' failed wallet orders are credited back to the wallet automatically within 2 hours.` : ""
    await sendText(phone, `↩️ *Refund*\n\n${hint}${walletNote}`)
    return
  }

  const lines: string[] = []
  for (const r of rows) {
    if (r.user_id) {
      // Wallet orders are refunded to the wallet automatically; never turned into a bank refund.
      lines.push(
        r.refund_status === "refunded" || r.delivered_at
          ? statusLine(r, false)
          : `💰 ${label(r)}\nPaid from your wallet — if it isn't delivered, the amount comes back to your wallet automatically within 2 hours.`,
      )
      continue
    }
    let justRequested = false
    if (r.refund_status !== "refunded" && !r.delivered_at) {
      const stillFailed = await requestRefund(r, phone.replace(/\D/g, ""))
      if (!stillFailed) r.delivered_at = new Date().toISOString()
      justRequested = r.refund_note !== REQUEST_NOTE
    }
    lines.push(statusLine(r, justRequested))
  }

  const pending = rows.some((r) => r.refund_status !== "refunded" && !r.delivered_at && !r.user_id)
  const walletOffer = pending
    ? `\n\n⚡ Want it instantly instead? Register free at vehiclercdownload.com with this mobile number — the amount goes to your wallet right away, plus ₹${REFERRAL_SIGNUP_BONUS_INR} welcome bonus.`
    : ""
  await sendText(phone, `↩️ *Refund status*\n\n${lines.join("\n\n")}${walletOffer}\n\nSend *REFUND* anytime to check the status.`)
}

/** After the admin marks a guest order refunded: tell the customer on WhatsApp. Never throws. */
export async function notifyGuestRefunded(transactionId: string) {
  try {
    const rows = await dbQuery<Row & { wa_phone?: string | null }>(`SELECT ${COLUMNS} FROM transactions WHERE id = ? LIMIT 1`, [transactionId])
    const r = rows[0]
    if (!r || r.user_id) return
    let phone = (String(r.description).match(/(?:\+?91)?(\d{10})\b/) || [])[1] || ""
    if (!phone && r.gateway_order_id) {
      const wa = await dbQuery<{ phone: string }>("SELECT phone FROM whatsapp_pending_requests WHERE order_id = ? LIMIT 1", [
        r.gateway_order_id,
      ]).catch(() => [])
      phone = last10(wa[0]?.phone || "")
    }
    if (!phone) return
    await sendText(
      `91${phone}`,
      `✅ *Refund processed*\n\n${label(r)}\nOrder ref: ${ref(r)}\n\n₹${Math.abs(Number(r.amount))} has been refunded to your original payment method. It may take ${BANK_DAYS} to show in your bank account.\n\nSorry for the trouble 🙏`,
    )
  } catch (err: any) {
    console.error("[refund-requests] notify customer failed:", err?.message || err)
  }
}

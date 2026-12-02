import { dbQuery } from "@/lib/server/db"
import { makeOrderRef } from "@/lib/order-ref"
import { sendText } from "@/lib/server/whatsapp/zingchat"

type OrderDetails = {
  id: string
  orderRef: string
  amount: number
  registration: string
  service: string
  channel: "Website" | "WhatsApp"
  customer: string
  phone: string
}

/** OWNER_ALERT_WHATSAPP_NUMBER holds one or more comma-separated numbers. */
function ownerNumbers() {
  return (process.env.OWNER_ALERT_WHATSAPP_NUMBER || "")
    .split(",")
    .map((n) => n.replace(/\D/g, ""))
    .filter((n) => n.length >= 10)
}

/** Sends a WhatsApp message to every owner number. Never throws: an alert must not break the order flow. */
export async function notifyOwner(text: string) {
  for (const number of ownerNumbers()) {
    try {
      await sendText(number, text)
    } catch (err: any) {
      console.error(`[order-alerts] owner WhatsApp alert to ${number} failed:`, err?.message || err)
    }
  }
}

function phoneFromDescription(description: string) {
  const match = (description || "").match(/(?:\+?91)?(\d{10})\b/)
  return match ? match[1] : ""
}

/** Looks up an order by transaction ID, gateway order ID, or customer-facing reference. */
export async function findOrder(ref: string): Promise<OrderDetails | null> {
  const key = (ref || "").trim()
  if (!key) return null
  const columns = `t.id, t.amount, t.description, t.registration_number, t.gateway_order_id, t.user_id, u.name AS user_name, u.phone AS user_phone`
  const match = "t.id = ? OR t.gateway_order_id = ? OR CONCAT('rc', LEFT(REPLACE(t.id, '-', ''), 18)) = ?"
  let rows: any[]
  try {
    rows = await dbQuery<any>(
      `SELECT ${columns}, w.phone AS wa_phone FROM transactions t
         LEFT JOIN users u ON u.id = t.user_id
         LEFT JOIN whatsapp_pending_requests w ON w.order_id = t.gateway_order_id
        WHERE ${match} LIMIT 1`,
      [key, key, key],
    )
  } catch {
    rows = await dbQuery<any>(
      `SELECT ${columns} FROM transactions t LEFT JOIN users u ON u.id = t.user_id WHERE ${match} LIMIT 1`,
      [key, key, key],
    )
  }
  const row = rows[0]
  if (!row) return null

  const description = String(row.description || "")
  const whatsapp = Boolean(row.wa_phone) || description.startsWith("WhatsApp")
  return {
    id: row.id,
    orderRef: row.gateway_order_id || makeOrderRef(row.id),
    amount: Math.abs(Number(row.amount)),
    registration: row.registration_number || "-",
    service: description.split(" - ")[0] || "Order",
    channel: whatsapp ? "WhatsApp" : "Website",
    customer: row.user_id ? row.user_name || "Registered user" : "Guest",
    phone: String(row.wa_phone || row.user_phone || phoneFromDescription(description) || "").replace(/^91(?=\d{10}$)/, ""),
  }
}

function describe(order: OrderDetails) {
  const contact = order.phone ? `${order.phone} (chat: wa.me/91${order.phone.slice(-10)})` : "no phone on record"
  return [
    `*${order.registration}* · ₹${order.amount} · ${order.channel}`,
    `${order.service}`,
    `Customer: ${order.customer}, ${contact}`,
    `Order ref: ${order.orderRef}`,
  ].join("\n")
}

/**
 * Alerts the owner that a paid order failed. Sent at most once per order: the alert is claimed atomically,
 * so retries, the success page and the background job can all report the same failure safely.
 */
export async function alertOrderFailure(ref: string, reason: string) {
  if (ownerNumbers().length === 0) return
  try {
    const order = await findOrder(ref)
    if (!order) return
    const claim = (await dbQuery(
      "UPDATE transactions SET failure_alert_at = NOW() WHERE id = ? AND failure_alert_at IS NULL AND delivered_at IS NULL AND status = 'completed'",
      [order.id],
    )) as any
    if (!claim?.affectedRows) return
    await notifyOwner(`⚠️ *Paid order failed*\n\n${describe(order)}\nReason: ${reason}`)
  } catch (err: any) {
    console.error("[order-alerts] alertOrderFailure failed:", err?.message || err)
  }
}

/** A customer used the "contact us" button after a failed order. */
export async function alertSupportRequest(customerPhone: string, ref: string, message: string) {
  const order = await findOrder(ref).catch(() => null)
  const header = `📩 *Customer needs help* — from ${customerPhone} (chat: wa.me/${customerPhone})`
  const body = order ? describe(order) : `Order ref: ${ref} (not found)`
  await notifyOwner(`${header}\n\n${body}\n\nMessage: ${message.slice(0, 300)}`)
  return order
}

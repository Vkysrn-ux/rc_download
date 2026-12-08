/** The reference shown to customers and used as the Finvedex order ID: "rc" + the first 18 hex chars of the transaction ID. */
export function makeOrderRef(transactionId: string) {
  return `rc${transactionId.replace(/-/g, "").slice(0, 18)}`
}

const HELPDESK_NUMBER = (process.env.NEXT_PUBLIC_HELPDESK_WHATSAPP_NUMBER || "9344759416").replace(/\D/g, "")

/** WhatsApp chat link to support with a message that the bot recognises as a help request for this order. */
export function supportWhatsAppUrl(orderRef: string, detail: string) {
  const number = HELPDESK_NUMBER.length === 10 ? `91${HELPDESK_NUMBER}` : HELPDESK_NUMBER
  const text = `ORDER HELP ${orderRef}\n${detail}`
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}

/** WhatsApp chat link asking for a bank refund of a failed order; the bot replies with the refund status. */
export function refundWhatsAppUrl(orderRef: string) {
  const number = HELPDESK_NUMBER.length === 10 ? `91${HELPDESK_NUMBER}` : HELPDESK_NUMBER
  return `https://wa.me/${number}?text=${encodeURIComponent(`REFUND ${orderRef}`)}`
}

/** WhatsApp chat link for an insurance quote request; the bot acknowledges messages starting "INSURANCE QUOTE". */
export function insuranceQuoteWhatsAppUrl(registration: string, detail: string) {
  const number = HELPDESK_NUMBER.length === 10 ? `91${HELPDESK_NUMBER}` : HELPDESK_NUMBER
  const text = `INSURANCE QUOTE ${registration}\n${detail}`
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}

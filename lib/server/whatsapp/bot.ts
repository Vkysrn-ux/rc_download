import crypto from "crypto"
import { dbQuery } from "@/lib/server/db"
import { lookupRc, lookupRcForPaidOrder, storeRcResult, normalizeRegistration, ExternalApiError } from "@/lib/server/rc-lookup"
import { markDelivered, markDeliveredByOrderId } from "@/lib/server/fulfillment"
import { alertOrderFailure, alertSupportRequest } from "@/lib/server/order-alerts"
import { handleRefundMessage } from "@/lib/server/refund-requests"
import type { NormalizedRCData } from "@/lib/server/rc-normalize"
import { fetchFastagStatus } from "@/lib/server/fastag"
import { withPanBasicFallback } from "@/lib/server/pan-fallback"
import { chargeWalletForDownload, WalletError } from "@/lib/server/wallet"
import { makeFinvedexOrderId } from "@/lib/server/finvedex"
import {
  REGISTERED_RC_DOWNLOAD_PRICE_INR,
  GUEST_RC_DOWNLOAD_PRICE_INR,
  REGISTERED_PAN_DETAILS_PRICE_INR,
  GUEST_PAN_DETAILS_PRICE_INR,
  REGISTERED_RC_TO_MOBILE_PRICE_INR,
  GUEST_RC_TO_MOBILE_PRICE_INR,
  REGISTERED_RC_OWNER_HISTORY_PRICE_INR,
  GUEST_RC_OWNER_HISTORY_PRICE_INR,
  INSURANCE_PURCHASE_BONUS_INR,
  INSURANCE_CHECK_PRICE_INR,
  getRcFormatPriceInr,
  rcDownloadDescription,
  REGISTERED_VIRTUAL_RC_PRICE_INR,
} from "@/lib/pricing"
import { createInsuranceLead, getInsuranceReport, statusLabel } from "@/lib/server/insurance"
import { sendText, sendImage, sendDocument } from "./zingchat"
import { rememberChannel, type WaChannel } from "./channel"
import { metaMenuStep, sendMetaMenu } from "./meta-menu"
import { generatePanImage } from "./rc-image"
import { screenshotRcCard, renderMparivahanRc, renderNewStyleRc } from "./rc-screenshot"

type Service = "rc" | "pan" | "mobile" | "owner"

// How an RC is delivered: the classic front/back card image, or the mParivahan Virtual RC (RC2 command).
type RcStyle = "card" | "mparivahan"

type User = { id: string; name: string; wallet_balance: number }

// ─── DB helpers ─────────────────────────────────────────────────────────────

let tableEnsured = false
async function ensureTable() {
  if (tableEnsured) return
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS whatsapp_pending_requests (
      id VARCHAR(36) PRIMARY KEY,
      phone VARCHAR(20) NOT NULL,
      service ENUM('rc','pan','mobile','owner') NOT NULL,
      query VARCHAR(100) NOT NULL,
      order_id VARCHAR(100),
      status ENUM('pending','completed','failed') DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order_id (order_id),
      INDEX idx_phone_status (phone, status)
    )
  `)
  // `style` records which RC layout the customer asked for (RC vs RC2) so it survives the payment redirect.
  // Nullable + added lazily so existing rows/older code keep working; a duplicate-column error just means it exists.
  await dbQuery("ALTER TABLE whatsapp_pending_requests ADD COLUMN style VARCHAR(20) NULL").catch(() => {})
  tableEnsured = true
}

let contactsTableEnsured = false
async function ensureContactsTable() {
  if (contactsTableEnsured) return
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS whatsapp_contacts (
      phone VARCHAR(20) PRIMARY KEY,
      first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `)
  // Anyone who already placed a bot order has seen the menu before.
  await dbQuery("INSERT IGNORE INTO whatsapp_contacts (phone) SELECT DISTINCT phone FROM whatsapp_pending_requests").catch(() => {})
  contactsTableEnsured = true
}

/** Remembers the number; true only the first time it ever messages the bot. */
async function recordContact(phone: string): Promise<boolean> {
  try {
    await ensureContactsTable()
    const result = (await dbQuery("INSERT IGNORE INTO whatsapp_contacts (phone) VALUES (?)", [phone])) as any
    return Number(result?.affectedRows || 0) === 1
  } catch (err: any) {
    console.error("[wa-bot] recordContact failed:", err?.message || err)
    return false
  }
}

async function findUserByPhone(rawPhone: string): Promise<User | null> {
  const digits = rawPhone.replace(/@.*$/, "").replace(/[\s\-\+]/g, "")
  const d10 = digits.slice(-10)
  const d12 = `91${d10}`
  const rows = await dbQuery<{ id: string; name: string; wallet_balance: string | number }>(
    `SELECT id, name, wallet_balance FROM users
     WHERE phone = ? OR phone = ? OR phone = ? OR phone = ?
     LIMIT 1`,
    [digits, d10, d12, `+${d12}`],
  )
  if (!rows[0]) return null
  return { ...rows[0], wallet_balance: Number(rows[0].wallet_balance) }
}

// ─── Message parser ──────────────────────────────────────────────────────────

type Command =
  | { type: Service; query: string }
  | { type: "rc2"; query: string }
  | { type: "fts"; query: string }
  | { type: "support"; query: string }
  | { type: "insurance"; query: string }
  | { type: "ins"; query: string }
  | { type: "quote"; query: string }
  | { type: "balance" }
  | { type: "refund"; query: string | null }
  | { type: "help" }
  | { type: "unknown" }

function parseMessage(text: string): Command {
  const t = text.trim().toUpperCase()

  // Sent by the "contact us" button after a failed paid order (pre-filled with the order reference).
  const supportM = t.match(/^ORDER\s+HELP\s+([A-Z0-9-]+)/)
  if (supportM) return { type: "support", query: supportM[1].toLowerCase() }

  // Sent by the website's "Chat with us" button after an insurance quote request.
  const insuranceM = t.match(/^INSURANCE\s+QUOTE\s+([A-Z0-9]+)/)
  if (insuranceM) return { type: "insurance", query: insuranceM[1] }

  // INS = insurance status check (₹5, registered users); QUOTE = insurance quote request with purchase cashback.
  const insM = t.match(/^INS(?:URANCE)?\s+([A-Z0-9]+)/)
  if (insM) return { type: "ins", query: insM[1] }

  const quoteM = t.match(/^QUOTE\s+([A-Z0-9]+)/)
  if (quoteM) return { type: "quote", query: quoteM[1] }

  // RC2 = same lookup as RC, delivered as the mParivahan Virtual RC at the lower Virtual RC price.
  const rc2M = t.match(/^RC2\s+([A-Z0-9]+)/)
  if (rc2M) return { type: "rc2", query: rc2M[1] }

  // FTS = FASTag Status — free, registered users only (checked before RC so "RC ..." isn't shadowed).
  // No longer in the menu (a bare vehicle number does the same), but kept so old habits still work.
  const ftsM = t.match(/^FTS\s+([A-Z0-9]+)/)
  if (ftsM) return { type: "fts", query: ftsM[1] }

  const rcM = t.match(/^RC\s+([A-Z0-9]+)/)
  if (rcM) return { type: "rc", query: rcM[1] }

  const panM = t.match(/^PAN\s+([A-Z0-9]+)/)
  if (panM) return { type: "pan", query: panM[1] }

  const mobM = t.match(/^MOBILE\s+([A-Z0-9]+)/)
  if (mobM) return { type: "mobile", query: mobM[1] }

  const ownM = t.match(/^OWNER\s+([A-Z0-9]+)/)
  if (ownM) return { type: "owner", query: ownM[1] }

  if (t === "BALANCE" || t === "WALLET") return { type: "balance" }

  // REFUND / REFUND STATUS / "need refund…" = bank refund request + status for failed paid orders;
  // "REFUND rc1a2b…" looks up one order by its reference (for customers who paid with another number).
  if (/\bREFUND/.test(t)) {
    const refM = t.match(/\b(RC[0-9A-F]{18})\b/)
    return { type: "refund", query: refM ? refM[1].toLowerCase() : null }
  }

  // A message that is only a vehicle number (spaces/dashes allowed) = FASTag status.
  // Strict pattern so ordinary chat never triggers it: state code + RTO + series + 4 digits, or a BH-series number.
  const bareVrn = t.replace(/[\s.-]/g, "")
  if (/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(bareVrn) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(bareVrn)) {
    return { type: "fts", query: bareVrn }
  }

  // Only an explicit greeting asks for the menu; anything else is a normal conversation.
  if (/^(HI+|HELLO|HEY|MENU|HELP)[\s!.]*$/.test(t)) return { type: "help" }

  return { type: "unknown" }
}

// ─── External API fetchers ───────────────────────────────────────────────────

function parseEnvJson(value: string | undefined): Record<string, string> | null {
  if (!value) return null
  let parsed: unknown
  try { parsed = JSON.parse(value) } catch { /* fall through */ }
  // Next.js may preserve literal \" in .env values without unescaping — retry
  if (parsed === undefined) try { parsed = JSON.parse(value.replace(/\\"/g, '"')) } catch { return null }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (v === null || v === undefined) continue
    out[k] = typeof v === "string" ? v : String(v)
  }
  return Object.keys(out).length ? out : null
}

function generateRsaSignature(clientId: string, publicKeyPem: string): { signature: string; timestamp: number } | null {
  try {
    const normalizedPem = publicKeyPem.replace(/\\n/g, "\n").trim()
    const timestamp = Math.floor(Date.now() / 1000)
    const encrypted = crypto.publicEncrypt(
      { key: normalizedPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING },
      Buffer.from(`${clientId}.${timestamp}`, "utf8"),
    )
    return { signature: encrypted.toString("base64"), timestamp }
  } catch (err: any) {
    console.error("[bot] RSA signature failed:", err?.message)
    return null
  }
}

function makeHttpFetcher(label: string, urlEnv: string, keyEnv: string, methodEnv: string, fieldEnv: string, defaultField: string) {
  return async (query: string): Promise<any> => {
    const url = (process.env[urlEnv] || "").trim()
    if (!url) throw new ExternalApiError(501, `${label} API not configured`)

    // Derive env prefix: "PAN_DETAILS_API_KEY" → "PAN_DETAILS_API"
    const prefix = keyEnv.replace(/_KEY$/, "")

    const method = (process.env[methodEnv] || "POST").trim().toUpperCase() === "GET" ? "GET" : "POST"
    const field = (process.env[fieldEnv] || defaultField).trim() || defaultField
    const apiKey = (process.env[keyEnv] || "").trim()
    const authHeader = (process.env[`${prefix}_AUTH_HEADER_NAME`] || "authorization").trim()
    const authSchemeRaw = process.env[`${prefix}_AUTH_SCHEME`]
    const authScheme = authSchemeRaw === undefined ? "Bearer" : authSchemeRaw.trim()

    // Extra headers (e.g. x-client-secret for Cashfree)
    const extraHeaders = parseEnvJson(process.env[`${prefix}_HEADERS`])
    // Extra body params (e.g. verification_id)
    const extraParams = parseEnvJson(process.env[`${prefix}_EXTRA_PARAMS`])

    // RSA signature (Cashfree requires this)
    const sigHeaderName = (process.env[`${prefix}_SIGNATURE_HEADER_NAME`] || "").trim()
    const sigTsHeaderName = (process.env[`${prefix}_SIGNATURE_TIMESTAMP_HEADER_NAME`] || "").trim()
    const sigPublicKey = (process.env[`${prefix}_SIGNATURE_PUBLIC_KEY`] || "").trim()

    const headers: Record<string, string> = { ...(extraHeaders || {}) }
    if (apiKey) headers[authHeader] = authScheme ? `${authScheme} ${apiKey}` : apiKey

    if (sigHeaderName && sigPublicKey && apiKey) {
      const sig = generateRsaSignature(apiKey, sigPublicKey)
      if (sig) {
        headers[sigHeaderName] = sig.signature
        if (sigTsHeaderName) headers[sigTsHeaderName] = String(sig.timestamp)
      }
    }

    let fetchUrl = url
    let body: string | undefined

    if (method === "GET") {
      const u = new URL(url)
      u.searchParams.set(field, query)
      if (extraParams) for (const [k, v] of Object.entries(extraParams)) u.searchParams.set(k, v)
      fetchUrl = u.toString()
    } else {
      headers["content-type"] = headers["content-type"] || "application/json"
      const payload: Record<string, unknown> = { ...(extraParams || {}), [field]: query }
      // Auto-generate numeric verification_id if set to "AUTO"
      const vid = payload["verification_id"]
      if (typeof vid === "string" && (!vid.trim() || vid.trim().toUpperCase() === "AUTO")) {
        payload["verification_id"] = `${Date.now()}${Math.floor(Math.random() * 1_000_000).toString().padStart(6, "0")}`
      }
      body = JSON.stringify(payload)
    }

    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 15000)
    try {
      console.log(`[bot:${label}] → ${method} ${fetchUrl}`, body ? `body=${body.slice(0, 300)}` : "")
      const res = await fetch(fetchUrl, { method, headers, body, cache: "no-store", signal: ctrl.signal })
      const text = await res.text().catch(() => "")
      console.log(`[bot:${label}] ← HTTP ${res.status}:`, text.slice(0, 500))
      let json: any = null
      try { json = JSON.parse(text) } catch { /* not JSON */ }
      if (!res.ok) {
        const msg = (json?.error || json?.message || text || label + " failed").slice(0, 200)
        throw new ExternalApiError(res.status, msg)
      }
      return json
    } catch (err: any) {
      if (err?.name === "AbortError") throw new ExternalApiError(504, `${label} request timed out`)
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
}

const fetchPan = makeHttpFetcher(
  "PAN", "PAN_DETAILS_API_URL", "PAN_DETAILS_API_KEY",
  "PAN_DETAILS_API_METHOD", "PAN_DETAILS_API_PAYLOAD_FIELD", "pan",
)
const fetchMobile = makeHttpFetcher(
  "RC-to-Mobile", "RC_TO_MOBILE_API_URL", "RC_TO_MOBILE_API_KEY",
  "RC_TO_MOBILE_API_METHOD", "RC_TO_MOBILE_API_PAYLOAD_FIELD", "vrn",
)
const fetchOwner = makeHttpFetcher(
  "Owner History", "RC_OWNER_HISTORY_API_URL", "RC_OWNER_HISTORY_API_KEY",
  "RC_OWNER_HISTORY_API_METHOD", "RC_OWNER_HISTORY_API_PAYLOAD_FIELD", "vrn",
)

// ─── Text formatters ─────────────────────────────────────────────────────────

function formatMobile(reg: string, json: any): string {
  const mobile =
    json?.mobile ||
    json?.mobile_number ||
    json?.phone ||
    json?.result?.mobile ||
    json?.result?.mobile_number ||
    json?.data?.mobile ||
    json?.data?.mobile_number ||
    json?.data?.phone ||
    ""
  if (!mobile) return `No mobile number found linked to ${reg}.`
  return `📱 *RC to Mobile*\n\nVehicle: *${reg}*\nLinked Mobile: *${mobile}*`
}

function formatOwner(reg: string, json: any): string {
  const owners: any[] =
    json?.owners ||
    json?.owner_history ||
    json?.result?.owners ||
    json?.result?.owner_history ||
    json?.data?.owners ||
    json?.data?.owner_history ||
    []

  if (!owners.length) {
    const name = json?.owner_name || json?.result?.owner_name || json?.data?.owner_name || ""
    return `🚗 *Owner History for ${reg}*\n\n${name ? `Current Owner: *${name}*\nNo previous ownership history found.` : "No ownership history found."}`
  }

  const lines = owners.map((o: any, i: number) => {
    const name = o.owner_name || o.name || o.owner || `Owner ${i + 1}`
    const from = o.from || o.reg_date || o.transfer_date || ""
    const to = o.to || o.sale_date || ""
    return `${i + 1}. *${name}*${from ? `\n   From: ${from}` : ""}${to ? ` → ${to}` : ""}`
  })

  return `🚗 *Owner History for ${reg}*\n\n${lines.join("\n\n")}`
}

function formatFastag(reg: string, rows: Array<Record<string, any>>): string {
  // Newest tag first, matching the website's own ordering.
  const sorted = [...rows].sort((a, b) => {
    const parse = (v: string) => {
      const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || "")
      if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
      const dmy = /^(\d{2})-(\d{2})-(\d{4})/.exec(v || "")
      if (dmy) return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]))
      return 0
    }
    return parse(b?.tagIssuedDate) - parse(a?.tagIssuedDate)
  })

  const emoji = (status: string) => {
    const s = status.toLowerCase()
    if (s.includes("active")) return "✅"
    if (s.includes("hotlist") || s.includes("blacklist")) return "🚫"
    if (s.includes("low balance")) return "🟠"
    if (s.includes("closed") || s.includes("replaced")) return "⚪"
    return "❔"
  }

  const lines = sorted.map((row, i) => {
    const status = String(row?.status || "Unknown")
    const bank = String(row?.bankName || "-")
    const cls = String(row?.vehicleClass || "-")
    const issued = String(row?.tagIssuedDate || "-")
    return `${i + 1}. *${row?.tagId || "-"}*\n   ${emoji(status)} ${status} | ${bank} | ${cls}\n   Issued: ${issued}`
  })

  return `🏷️ *FASTag Status for ${reg}*\n\n${lines.join("\n\n")}`
}

// ─── Payment helpers ─────────────────────────────────────────────────────────

async function createWhatsappPayment(
  phone: string,
  service: Service,
  query: string,
  _amount: number,
  style: RcStyle | null = null,
): Promise<string> {
  await ensureTable()

  const pendingId = crypto.randomUUID()
  const orderId = makeFinvedexOrderId(pendingId)
  // Use production URL — Finvedex is whitelisted for vehiclercdownload.com, not local dev.
  // Payment is created on the website so it goes through the whitelisted server.
  const appUrl = (process.env.APP_BASE_URL || "https://vehiclercdownload.com").replace(/\/$/, "")

  await dbQuery(
    `INSERT INTO whatsapp_pending_requests (id, phone, service, query, order_id, status, style)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    [pendingId, phone, service, query.toUpperCase(), orderId, style],
  )

  return `${appUrl}/pay/whatsapp?id=${pendingId}`
}

// ─── Service handlers ─────────────────────────────────────────────────────────

/** Sends the RC in the requested layout. The mParivahan layout goes out as a document to keep full resolution. */
async function deliverRc(phone: string, data: NormalizedRCData, style: RcStyle) {
  const reg = data.registrationNumber
  if (style === "mparivahan") {
    try {
      const png = await renderMparivahanRc(data)
      await sendDocument(phone, png.toString("base64"), `RC_${reg}_mParivahan.png`, "image/png", `mParivahan RC: ${reg}`)
      return
    } catch (err: any) {
      // Never leave a paying customer empty-handed: fall back to the classic card.
      console.error(`[wa-bot] mParivahan render failed for ${reg}, falling back to card:`, err?.message || err)
      await sendText(phone, `⚠️ Couldn't build the mParivahan format right now — sending the standard RC instead.`)
    }
  }
  // The RC command sends the New RC Style smart card; the older card layout is only a fallback.
  let imgBuffer: Buffer
  try {
    imgBuffer = await renderNewStyleRc(data)
  } catch (err: any) {
    console.error(`[wa-bot] new-style render failed for ${reg}, falling back to classic card:`, err?.message || err)
    imgBuffer = await screenshotRcCard(data)
  }
  await sendImage(phone, imgBuffer.toString("base64"), `RC Details: ${reg}`, "image/jpeg")
}

async function handleRc(phone: string, query: string, user: User | null, style: RcStyle = "card") {
  const reg = normalizeRegistration(query)
  // RC2 (mParivahan Virtual RC) has its own, lower price; RC uses the standard one.
  const walletPrice = getRcFormatPriceInr(style, false)

  if (!user || user.wallet_balance < walletPrice) {
    // Check the RC can be delivered before asking for money; the result is cached for delivery after payment.
    try {
      const precheck = await lookupRcForPaidOrder(reg, { userId: user?.id ?? null })
      if (!precheck) {
        await sendText(phone, `❌ Vehicle *${reg}* not found. Please check the registration number.`)
        return
      }
      if (precheck.provider !== "cache") {
        await storeRcResult(precheck.registrationNumber, user?.id ?? null, precheck.data, precheck.provider, precheck.providerRef).catch(() => {})
      }
    } catch (err: any) {
      if (err instanceof ExternalApiError && err.status === 404) {
        await sendText(phone, `❌ Vehicle *${reg}* not found. Please check the registration number.`)
      } else {
        await sendText(phone, `⚠️ RC servers are busy right now, so no payment was requested. Please try again in a few minutes.`)
      }
      return
    }

    // Must match servicePrice() in app/api/whatsapp/pay/route.ts, which sets the amount actually charged.
    const price = getRcFormatPriceInr(style, true)
    let payUrl: string
    try {
      payUrl = await createWhatsappPayment(phone, "rc", reg, price, style === "mparivahan" ? style : null)
    } catch (err: any) {
      console.error(`[wa-bot] RC payment creation failed for ${reg}:`, err?.message || err)
      await sendText(phone, `❌ Unable to create payment. Please visit vehiclercdownload.com to get your RC details.`)
      return
    }
    const balanceNote = user
      ? `\n\n⚠️ Wallet balance: ₹${user.wallet_balance} (need ₹${walletPrice})\nPay directly below:`
      : ""
    await sendText(
      phone,
      `🚗 *RC Details for ${reg}*${balanceNote}\n\nPay ₹${price} to receive your ${style === "mparivahan" ? "mParivahan RC" : "RC certificate image"}:\n\n${payUrl}\n\nYour RC image will be sent automatically after payment.`,
    )
    return
  }

  await sendText(phone, `⏳ Fetching RC details for *${reg}*...`)

  try {
    const result = await lookupRc(reg, { userId: user.id, bypassCache: false })
    if (!result) {
      await sendText(phone, `❌ Vehicle *${reg}* not found. Please check the registration number.`)
      return
    }

    await storeRcResult(result.registrationNumber, user.id, result.data, result.provider, result.providerRef).catch(() => {})
    const { walletBalance, transactionId } = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: result.registrationNumber,
      price: walletPrice,
      description: `WhatsApp ${rcDownloadDescription(style, result.registrationNumber).replace("Vehicle RC Download", "RC")}`,
      delivered: false,
    })

    // If sending fails, the undelivered charge is credited back to the wallet automatically.
    await deliverRc(phone, result.data, style)
    await markDelivered(transactionId)
    await sendText(phone, `💰 New Wallet Balance: ₹${walletBalance}`)
  } catch (err: any) {
    if (err instanceof WalletError) {
      await sendText(phone, `⚠️ ${err.message}`)
    } else if (err instanceof ExternalApiError && err.status === 404) {
      await sendText(phone, `❌ Vehicle *${reg}* not found. Please check the registration number.`)
    } else {
      await sendText(phone, `❌ Unable to fetch RC details right now. Please try again later.`)
    }
  }
}

async function handleFastagStatus(phone: string, query: string, user: User | null) {
  const reg = normalizeRegistration(query)

  if (!user) {
    await sendText(
      phone,
      `🏷️ *FASTag Status Check*\n\nThis is free, but only for registered users.\n\nRegister at vehiclercdownload.com to use it — takes a minute, and you get ₹30 free wallet credit too.`,
    )
    return
  }

  await sendText(phone, `⏳ Checking FASTag status for *${reg}*...`)

  try {
    const { rows } = await fetchFastagStatus(reg)
    // Someone sending just a vehicle number may have wanted the RC, so point them to it.
    const rcHint = `\n\n📄 Need the RC copy? Reply *RC ${reg}*`
    if (!rows.length) {
      await sendText(phone, `❌ No FASTag found for *${reg}*.${rcHint}`)
      return
    }
    await sendText(phone, formatFastag(reg, rows) + rcHint)
  } catch (err: any) {
    console.error(`[wa-bot] FASTag status failed for ${reg}:`, err?.message || err)
    await sendText(phone, `❌ Unable to fetch FASTag status right now. Please try again later.`)
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function prettyDate(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "")
  return m ? `${m[3]}-${MONTHS[+m[2] - 1]}-${m[1]}` : value || "-"
}

async function handleInsurance(phone: string, query: string, user: User | null) {
  const reg = normalizeRegistration(query)

  if (!user) {
    await sendText(
      phone,
      `🛡️ *Vehicle Insurance Check*\n\nCheck insurance company & expiry for just ₹${INSURANCE_CHECK_PRICE_INR} — for registered users.\n\nRegister at vehiclercdownload.com (you get ₹30 free wallet credit), then send *INS ${reg}* again.\n\nWant a renewal quote right away? Reply *QUOTE ${reg}*`,
    )
    return
  }
  if (user.wallet_balance < INSURANCE_CHECK_PRICE_INR) {
    await sendText(phone, `⚠️ Insurance check costs ₹${INSURANCE_CHECK_PRICE_INR}. Your wallet has ₹${user.wallet_balance}.\n\nRecharge at vehiclercdownload.com/wallet/recharge`)
    return
  }

  await sendText(phone, `⏳ Checking insurance for *${reg}*...`)

  try {
    const report = await getInsuranceReport(reg, user.id)
    if (!report) {
      await sendText(phone, `❌ Vehicle *${reg}* not found. Please check the number.`)
      return
    }
    if (!report.validUpto && !report.insurer) {
      await sendText(phone, `ℹ️ No insurance details on RTO records for *${reg}*. No charge.\n\nWant a new policy quote? Reply *QUOTE ${reg}*`)
      return
    }

    const { walletBalance } = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: reg,
      price: INSURANCE_CHECK_PRICE_INR,
      description: `WhatsApp Insurance Check - ${reg}`,
    })
    const icon = report.status === "active" ? "✅" : report.status === "expiring_soon" ? "⚠️" : "❌"
    const lines = [
      `🛡️ *Insurance Status — ${reg}*`,
      report.vehicle ? `🚗 ${report.vehicle}` : null,
      ``,
      `${icon} *${statusLabel(report.status, report.daysLeft)}*`,
      `Company: ${report.insurer || "-"}`,
      `Policy No: ${report.policyNumber || "-"}`,
      `Valid Upto: *${prettyDate(report.validUpto)}*`,
      report.puccValidUpto ? `PUC Valid Upto: ${prettyDate(report.puccValidUpto)}` : null,
      ``,
      `🎁 Get the best renewal quote from us + *₹${INSURANCE_PURCHASE_BONUS_INR} cashback* when you buy.`,
      `Reply *QUOTE ${reg}*`,
      ``,
      `💰 New Wallet Balance: ₹${walletBalance}`,
    ]
    await sendText(phone, lines.filter((l) => l !== null).join("\n"))
  } catch (err: any) {
    console.error(`[wa-bot] insurance check failed for ${reg}:`, err?.message || err)
    if (err instanceof WalletError) await sendText(phone, `⚠️ ${err.message}`)
    else await sendText(phone, `❌ Unable to check insurance right now. Please try again later. No charge.`)
  }
}

async function handleQuote(phone: string, query: string, user: User | null) {
  const reg = normalizeRegistration(query)
  try {
    const lead = await createInsuranceLead({
      userId: user?.id ?? null,
      registrationNumber: reg,
      name: user?.name || "WhatsApp customer",
      phone: phone.replace(/\D/g, "").slice(-10),
      source: "WhatsApp",
    })
    const cashback = user
      ? `🎁 Buy your policy through us and get *₹${INSURANCE_PURCHASE_BONUS_INR} cashback* in your wallet.`
      : `🎁 Register at vehiclercdownload.com with this number to get *₹${INSURANCE_PURCHASE_BONUS_INR} cashback* when you buy.`
    await sendText(
      phone,
      `${lead.duplicate ? "👍 We already have your request" : "🛡️ Thanks! Quote request received"} for *${reg}*.\n\nOur insurance advisor will send you the best quotes here shortly.\n\n${cashback}`,
    )
  } catch (err: any) {
    console.error(`[wa-bot] quote request failed for ${reg}:`, err?.message || err)
    await sendText(phone, `❌ Couldn't save your request. Please try again.`)
  }
}

async function handlePan(phone: string, query: string, user: User | null) {
  const pan = query.toUpperCase().replace(/\s/g, "")

  if (!user || user.wallet_balance < REGISTERED_PAN_DETAILS_PRICE_INR) {
    const price = GUEST_PAN_DETAILS_PRICE_INR
    let payUrl: string
    try {
      payUrl = await createWhatsappPayment(phone, "pan", pan, price)
    } catch (err: any) {
      console.error(`[wa-bot] PAN payment creation failed for ${pan}:`, err?.message || err)
      await sendText(phone, `❌ Unable to create payment. Please visit vehiclercdownload.com`)
      return
    }
    const balanceNote = user
      ? `\n\n⚠️ Wallet balance: ₹${user.wallet_balance} (need ₹${REGISTERED_PAN_DETAILS_PRICE_INR})\nPay directly below:`
      : ""
    await sendText(
      phone,
      `📋 *PAN Details for ${pan}*${balanceNote}\n\nPay ₹${price} to receive PAN details:\n\n${payUrl}\n\nDetails will be sent automatically after payment.`,
    )
    return
  }

  await sendText(phone, `⏳ Fetching PAN details for *${pan}*...`)

  try {
    const data = await withPanBasicFallback(() => fetchPan(pan), pan)
    const { walletBalance: panBalance, transactionId: panTxnId } = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: pan,
      price: REGISTERED_PAN_DETAILS_PRICE_INR,
      description: `WhatsApp PAN - ${pan}`,
      delivered: false,
    })
    const imgBuffer = await generatePanImage(pan, data)
    await sendImage(phone, imgBuffer.toString("base64"), `PAN Details: ${pan}`, "image/png")
    await markDelivered(panTxnId)
    await sendText(phone, `💰 New Wallet Balance: ₹${panBalance}`)
  } catch (err: any) {
    console.error(`[wa-bot] PAN lookup failed for ${pan}:`, err?.message || err)
    if (err instanceof WalletError) {
      await sendText(phone, `⚠️ ${err.message}`)
    } else if (err instanceof ExternalApiError && err.status === 404) {
      await sendText(phone, `❌ PAN *${pan}* not found.`)
    } else {
      await sendText(phone, `❌ Unable to fetch PAN details right now. Please try again later.\n\nError: ${err?.message || "Unknown error"}`)
    }
  }
}

async function handleMobile(phone: string, query: string, user: User | null) {
  const reg = normalizeRegistration(query)

  if (!user || user.wallet_balance < REGISTERED_RC_TO_MOBILE_PRICE_INR) {
    const price = GUEST_RC_TO_MOBILE_PRICE_INR
    let payUrl: string
    try {
      payUrl = await createWhatsappPayment(phone, "mobile", reg, price)
    } catch {
      await sendText(phone, `❌ Unable to create payment. Please visit vehiclercdownload.com`)
      return
    }
    const balanceNote = user ? ` (wallet: ₹${user.wallet_balance}, need ₹${REGISTERED_RC_TO_MOBILE_PRICE_INR})` : ""
    await sendText(
      phone,
      `📱 *RC to Mobile for ${reg}*${balanceNote}\n\nPay ₹${price} to get linked mobile number:\n\n${payUrl}\n\nResult will be sent after payment.`,
    )
    return
  }

  await sendText(phone, `⏳ Looking up mobile for *${reg}*...`)

  try {
    const data = await fetchMobile(reg)
    const { walletBalance: mobileBalance, transactionId: mobileTxnId } = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: reg,
      price: REGISTERED_RC_TO_MOBILE_PRICE_INR,
      description: `WhatsApp RC-to-Mobile - ${reg}`,
      delivered: false,
    })
    await sendText(phone, formatMobile(reg, data) + `\n\n💰 New Wallet Balance: ₹${mobileBalance}`)
    await markDelivered(mobileTxnId)
  } catch (err: any) {
    if (err instanceof WalletError) {
      await sendText(phone, `⚠️ ${err.message}`)
    } else {
      await sendText(phone, `❌ Unable to fetch mobile number for *${reg}*. Please try again.`)
    }
  }
}

async function handleOwner(phone: string, query: string, user: User | null) {
  const reg = normalizeRegistration(query)

  if (!user || user.wallet_balance < REGISTERED_RC_OWNER_HISTORY_PRICE_INR) {
    const price = GUEST_RC_OWNER_HISTORY_PRICE_INR
    let payUrl: string
    try {
      payUrl = await createWhatsappPayment(phone, "owner", reg, price)
    } catch {
      await sendText(phone, `❌ Unable to create payment. Please visit vehiclercdownload.com`)
      return
    }
    const balanceNote = user ? ` (wallet: ₹${user.wallet_balance}, need ₹${REGISTERED_RC_OWNER_HISTORY_PRICE_INR})` : ""
    await sendText(
      phone,
      `🚗 *Owner History for ${reg}*${balanceNote}\n\nPay ₹${price} to get ownership history:\n\n${payUrl}\n\nResult will be sent after payment.`,
    )
    return
  }

  await sendText(phone, `⏳ Fetching owner history for *${reg}*...`)

  try {
    const data = await fetchOwner(reg)
    const { walletBalance: ownerBalance, transactionId: ownerTxnId } = await chargeWalletForDownload({
      userId: user.id,
      registrationNumber: reg,
      price: REGISTERED_RC_OWNER_HISTORY_PRICE_INR,
      description: `WhatsApp Owner History - ${reg}`,
      delivered: false,
    })
    await sendText(phone, formatOwner(reg, data) + `\n\n💰 New Wallet Balance: ₹${ownerBalance}`)
    await markDelivered(ownerTxnId)
  } catch (err: any) {
    if (err instanceof WalletError) {
      await sendText(phone, `⚠️ ${err.message}`)
    } else {
      await sendText(phone, `❌ Unable to fetch owner history for *${reg}*. Please try again.`)
    }
  }
}

// ─── Public entry point ───────────────────────────────────────────────────────

// Kept short on purpose: one line per command. QUOTE is still a command; the INS reply offers it.
const HELP_TEXT = `👋 *Welcome to Vehicle RC Download*
Send a Command or Reply:

🏷️ *TN99X1234* – FASTag status (just the number)
🚗 *RC TN99X1234* – RC copy
📱 *RC2 TN99X1234* – mParivahan RC (₹${REGISTERED_VIRTUAL_RC_PRICE_INR})
🛡️ *INS TN99X1234* – Insurance
👤 *OWNER TN99X1234* – Owner history
📞 *MOBILE TN99X1234* – Linked mobile
🪪 *PAN ABCDE1234F* – PAN details
💰 *BALANCE* – Wallet
↩️ *REFUND* – Refund for a failed order

🎁 Register free, get ₹30: vehiclercdownload.com`

export async function handleWhatsappMessage(jid: string, messageText: string, channel: WaChannel = "evolution") {
  const phone = jid.replace(/@.*$/, "")
  await rememberChannel(phone, channel)

  let user: User | null = null
  try {
    user = await findUserByPhone(phone)
  } catch (err) {
    console.error("[wa-bot] DB error finding user:", err)
  }

  // Meta number: tap/type menu ("1" → asks for the vehicle number → becomes "RC TN09AB1234").
  if (channel === "meta") {
    const step = await metaMenuStep(phone, messageText)
    if (step.handled) {
      await recordContact(phone)
      return
    }
    messageText = step.text
  }

  const cmd = parseMessage(messageText)
  const firstContact = await recordContact(phone)

  // Unrecognised messages get no auto-reply (a person answers them), except a number's very first message.
  // The Meta number has no phone app, so nobody would see them there: always answer with the menu.
  if (cmd.type === "unknown") {
    if (channel === "meta") await sendMetaMenu(phone, user?.name)
    else if (firstContact) await sendText(phone, HELP_TEXT)
    return
  }

  if (cmd.type === "help") {
    if (channel === "meta") {
      await sendMetaMenu(phone, user?.name)
      return
    }
    const greeting = user ? `Hi *${user.name}*! 👋\n\n` : ""
    await sendText(phone, greeting + HELP_TEXT)
    return
  }

  if (cmd.type === "support") {
    const order = await alertSupportRequest(phone, cmd.query, messageText)
    const refundLine = order ? ` If we can't deliver it, your ₹${order.amount} will be refunded.` : ""
    await sendText(
      phone,
      `🙏 Sorry for the trouble. We've received your request for order *${cmd.query}*.\n\nOur team will contact you here shortly.${refundLine}`,
    )
    return
  }

  if (cmd.type === "insurance") {
    // The owner was already alerted when the quote form was submitted; a person replies with the quote here.
    await sendText(
      phone,
      `🛡️ Thanks! We've got your insurance quote request for *${cmd.query}*.\n\nOur insurance advisor will send you the best quotes here shortly.\n\n🎁 Buy your policy through us and get *₹${INSURANCE_PURCHASE_BONUS_INR} cashback* in your wallet.`,
    )
    return
  }

  if (cmd.type === "refund") {
    await handleRefundMessage(phone, cmd.query, Boolean(user))
    return
  }

  if (cmd.type === "balance") {
    if (!user) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://vehiclercdownload.com"
      await sendText(phone, `You don't have a registered account.\n\nSign up at ${appUrl} to get a wallet and discounted rates.`)
    } else {
      await sendText(phone, `💰 *Wallet Balance*\n\nHi ${user.name},\nCurrent balance: *₹${user.wallet_balance}*`)
    }
    return
  }

  if (cmd.type === "rc") await handleRc(phone, cmd.query, user)
  else if (cmd.type === "rc2") await handleRc(phone, cmd.query, user, "mparivahan")
  else if (cmd.type === "fts") await handleFastagStatus(phone, cmd.query, user)
  else if (cmd.type === "ins") await handleInsurance(phone, cmd.query, user)
  else if (cmd.type === "quote") await handleQuote(phone, cmd.query, user)
  else if (cmd.type === "pan") await handlePan(phone, cmd.query, user)
  else if (cmd.type === "mobile") await handleMobile(phone, cmd.query, user)
  else if (cmd.type === "owner") await handleOwner(phone, cmd.query, user)
}

// ─── Post-payment fulfillment (called from Finvedex webhook) ─────────────────

export async function fulfillWhatsappPending(orderId: string) {
  await ensureTable()

  const rows = await dbQuery<{
    id: string
    phone: string
    service: Service
    query: string
    status: string
    style: RcStyle | null
  }>(
    "SELECT id, phone, service, query, status, style FROM whatsapp_pending_requests WHERE order_id = ? LIMIT 1",
    [orderId],
  )

  const pending = rows[0]
  if (!pending || pending.status !== "pending") return

  // Atomic claim: the webhook, the success-page verify and the reconciler can all race here, and exactly
  // one of them must win so the customer never receives the document twice.
  const claim = (await dbQuery("UPDATE whatsapp_pending_requests SET status = 'completed' WHERE id = ? AND status = 'pending'", [
    pending.id,
  ])) as any
  if (!claim?.affectedRows) return

  const { phone, service, query } = pending
  const rcStyle: RcStyle = pending.style === "mparivahan" ? "mparivahan" : "card"

  try {
    if (service === "rc") {
      const reg = normalizeRegistration(query)
      const result = await lookupRcForPaidOrder(reg, { userId: null })
      if (!result) {
        await alertOrderFailure(orderId, "Vehicle not found after payment (WhatsApp)")
        await sendText(
          phone,
          `❌ Vehicle *${reg}* not found after payment. Your payment is safe — it will be refunded.\n\nOur team has been notified and will contact you here. Reference: ${orderId}`,
        )
        return
      }
      await storeRcResult(result.registrationNumber, null, result.data, result.provider, result.providerRef).catch(() => {})
      await deliverRc(phone, result.data, rcStyle)
    } else if (service === "pan") {
      const pan = query.toUpperCase()
      const data = await withPanBasicFallback(() => fetchPan(pan), pan)
      const imgBuffer = await generatePanImage(pan, data)
      await sendImage(phone, imgBuffer.toString("base64"), `PAN Details: ${pan}`, "image/png")
    } else if (service === "mobile") {
      const reg = normalizeRegistration(query)
      const data = await fetchMobile(reg)
      await sendText(phone, formatMobile(reg, data))
    } else if (service === "owner") {
      const reg = normalizeRegistration(query)
      const data = await fetchOwner(reg)
      await sendText(phone, formatOwner(reg, data))
    }
    await markDeliveredByOrderId(orderId)
  } catch (err: any) {
    console.error(`[wa-bot] fulfillment failed for order ${orderId}:`, err?.message)
    await dbQuery("UPDATE whatsapp_pending_requests SET status = 'failed' WHERE id = ?", [pending.id]).catch(() => {})
    await alertOrderFailure(orderId, `Delivery failed after payment (WhatsApp ${service}): ${String(err?.message || "unknown error").slice(0, 120)}`)
    await sendText(
      phone,
      `❌ Payment received but the service is temporarily unavailable. Your payment is safe — if we can't deliver it, the full amount will be refunded.\n\nOur team has been notified and will contact you here. Reference: ${orderId}`,
    )
  }
}

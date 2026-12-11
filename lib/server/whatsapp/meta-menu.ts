/**
 * Tap-or-type menu for the Meta (Cloud API) number only. The Evolution number keeps its command-based flow.
 *
 * "hi" → list menu. Customer taps an option (list reply id "m1".."m9") or types its number (1..9).
 * Options that need a vehicle/PAN number then wait ~10 minutes for it and are turned into the
 * usual bot command ("RC TN09AB1234"), so prices, payments and delivery stay exactly as before.
 */
import {
  GUEST_PAN_DETAILS_PRICE_INR,
  GUEST_RC_DOWNLOAD_PRICE_INR,
  GUEST_RC_OWNER_HISTORY_PRICE_INR,
  GUEST_RC_TO_MOBILE_PRICE_INR,
  GUEST_VIRTUAL_RC_PRICE_INR,
  INSURANCE_CHECK_PRICE_INR,
  REFERRAL_SIGNUP_BONUS_INR,
  REGISTERED_PAN_DETAILS_PRICE_INR,
  REGISTERED_RC_DOWNLOAD_PRICE_INR,
  REGISTERED_RC_OWNER_HISTORY_PRICE_INR,
  REGISTERED_RC_TO_MOBILE_PRICE_INR,
  REGISTERED_VIRTUAL_RC_PRICE_INR,
} from "@/lib/pricing"
import { metaSendInteractive, metaSendText } from "./meta-cloud"

type Ask = "vehicle" | "pan"
type Option = {
  n: number
  title: string // list row title, max 24 chars
  description: string // max 72 chars
  command: string // bot command keyword, or a full command when ask is undefined
  ask?: Ask
  prompt?: string
}

const OPTIONS: Option[] = [
  {
    n: 1,
    title: "1. RC copy",
    description: `₹${REGISTERED_RC_DOWNLOAD_PRICE_INR} members · ₹${GUEST_RC_DOWNLOAD_PRICE_INR} guests`,
    command: "RC",
    ask: "vehicle",
    prompt: "🚗 *RC copy*",
  },
  {
    n: 2,
    title: "2. mParivahan RC",
    description: `Virtual RC · ₹${REGISTERED_VIRTUAL_RC_PRICE_INR} members · ₹${GUEST_VIRTUAL_RC_PRICE_INR} guests`,
    command: "RC2",
    ask: "vehicle",
    prompt: "📱 *mParivahan RC*",
  },
  {
    n: 3,
    title: "3. FASTag status",
    description: "Free for registered users",
    command: "FTS",
    ask: "vehicle",
    prompt: "🏷️ *FASTag status*",
  },
  {
    n: 4,
    title: "4. Insurance",
    description: `Insurer & expiry · ₹${INSURANCE_CHECK_PRICE_INR} for registered users`,
    command: "INS",
    ask: "vehicle",
    prompt: "🛡️ *Insurance check*",
  },
  {
    n: 5,
    title: "5. Owner history",
    description: `₹${REGISTERED_RC_OWNER_HISTORY_PRICE_INR} members · ₹${GUEST_RC_OWNER_HISTORY_PRICE_INR} guests`,
    command: "OWNER",
    ask: "vehicle",
    prompt: "👤 *Owner history*",
  },
  {
    n: 6,
    title: "6. Linked mobile",
    description: `₹${REGISTERED_RC_TO_MOBILE_PRICE_INR} members · ₹${GUEST_RC_TO_MOBILE_PRICE_INR} guests`,
    command: "MOBILE",
    ask: "vehicle",
    prompt: "📞 *Linked mobile*",
  },
  {
    n: 7,
    title: "7. PAN details",
    description: `₹${REGISTERED_PAN_DETAILS_PRICE_INR} members · ₹${GUEST_PAN_DETAILS_PRICE_INR} guests`,
    command: "PAN",
    ask: "pan",
    prompt: "🪪 *PAN details*",
  },
  { n: 8, title: "8. Wallet balance", description: "For registered users", command: "BALANCE" },
  { n: 9, title: "9. Refund", description: "Status or refund for a failed order", command: "REFUND" },
]

const WAIT_MS = 10 * 60 * 1000
const waiting = new Map<string, { option: Option; until: number }>()

const VEHICLE_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/
// A full command typed by hand still works as before, without the menu getting in the way.
const FULL_COMMAND_RE = /^(RC2?|FTS|INS(URANCE)?|QUOTE|OWNER|MOBILE|PAN|ORDER\s+HELP)\s+\S/i

export async function sendMetaMenu(phone: string, name?: string | null) {
  waiting.delete(phone)
  const hello = name ? `Hi *${name}*! 👋` : "👋 Welcome to *Docs360*"
  await metaSendInteractive(phone, {
    type: "list",
    header: { type: "text", text: "Docs360 · Vehicle & PAN" },
    body: {
      text: `${hello}\n\nTap *Choose a service* below, or reply with a number *1–9*.\n\n🎁 Register free at vehiclercdownload.com and get ₹${REFERRAL_SIGNUP_BONUS_INR} + lower member prices.`,
    },
    footer: { text: "Reply 0 anytime for this menu" },
    action: {
      button: "Choose a service",
      sections: [
        {
          title: "Services",
          rows: OPTIONS.map((o) => ({ id: `m${o.n}`, title: o.title, description: o.description })),
        },
      ],
    },
  })
}

function pickOption(t: string): Option | null {
  const m = /^M?([1-9])$/.exec(t)
  if (!m) return null
  return OPTIONS.find((o) => o.n === Number(m[1])) || null
}

/**
 * Runs before the normal command parser for Meta messages.
 * Returns { handled: true } when the menu answered, or { text } to hand to the normal parser.
 */
export async function metaMenuStep(phone: string, raw: string): Promise<{ handled: true } | { handled: false; text: string }> {
  const t = raw.trim().toUpperCase()

  if (t === "0" || /^(MENU|BACK|CANCEL)$/.test(t)) {
    await sendMetaMenu(phone)
    return { handled: true }
  }

  const option = pickOption(t)
  if (option) {
    if (!option.ask) {
      waiting.delete(phone)
      return { handled: false, text: option.command }
    }
    waiting.set(phone, { option, until: Date.now() + WAIT_MS })
    const example = option.ask === "pan" ? "ABCDE1234F" : "TN09AB1234"
    const what = option.ask === "pan" ? "PAN number" : "vehicle number"
    await metaSendText(phone, `${option.prompt}\n\nSend the ${what}, e.g. *${example}*\n\n_Reply 0 for the menu_`)
    return { handled: true }
  }

  const pending = waiting.get(phone)
  if (pending && pending.until > Date.now() && !FULL_COMMAND_RE.test(t)) {
    const value = t.replace(/[\s.\-]/g, "")
    const ok = pending.option.ask === "pan" ? PAN_RE.test(value) : VEHICLE_RE.test(value)
    if (!ok) {
      const example = pending.option.ask === "pan" ? "ABCDE1234F" : "TN09AB1234"
      const what = pending.option.ask === "pan" ? "PAN number" : "vehicle number"
      await metaSendText(phone, `⚠️ That doesn't look like a ${what}. Please send it like *${example}*\n\n_Reply 0 for the menu_`)
      return { handled: true }
    }
    waiting.delete(phone)
    return { handled: false, text: `${pending.option.command} ${value}` }
  }

  if (pending) waiting.delete(phone)
  return { handled: false, text: raw }
}

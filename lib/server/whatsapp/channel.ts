import { dbQuery } from "@/lib/server/db"

/**
 * The bot answers on two WhatsApp numbers: the Evolution-linked number and the Meta Cloud API number.
 * Each customer is answered on the number they last wrote to. Meta only allows free-form replies within
 * 24 hours of the customer's last message, so after that we fall back to the Evolution number.
 */
export type WaChannel = "evolution" | "meta"

const META_WINDOW_MS = 23.5 * 60 * 60 * 1000
const cache = new Map<string, { channel: WaChannel; at: number }>()

function key(phone: string) {
  const p = phone.replace(/@.*$/, "").replace(/\D/g, "")
  return p.length === 10 ? `91${p}` : p
}

let ensured = false
async function ensureTable() {
  if (ensured) return
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS whatsapp_channels (
      phone VARCHAR(20) PRIMARY KEY,
      channel VARCHAR(16) NOT NULL,
      last_inbound_at DATETIME NOT NULL
    )
  `)
  ensured = true
}

/** Called for every inbound message so replies go back on the same number. */
export async function rememberChannel(phone: string, channel: WaChannel) {
  const k = key(phone)
  const at = Date.now()
  cache.set(k, { channel, at })
  try {
    await ensureTable()
    await dbQuery(
      "INSERT INTO whatsapp_channels (phone, channel, last_inbound_at) VALUES (?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE channel = VALUES(channel), last_inbound_at = VALUES(last_inbound_at)",
      [k, channel],
    )
  } catch (err: any) {
    console.error("[wa-channel] remember failed:", err?.message || err)
  }
}

/** Which number to send from. Meta only while its 24-hour reply window is open. */
export async function channelFor(phone: string): Promise<WaChannel> {
  if (!metaConfigured()) return "evolution"
  const k = key(phone)
  let hit = cache.get(k)
  if (!hit) {
    try {
      await ensureTable()
      const rows = await dbQuery<{ channel: WaChannel; last_inbound_at: Date }>(
        "SELECT channel, last_inbound_at FROM whatsapp_channels WHERE phone = ?",
        [k],
      )
      if (rows[0]) {
        hit = { channel: rows[0].channel, at: new Date(rows[0].last_inbound_at).getTime() }
        cache.set(k, hit)
      }
    } catch (err: any) {
      console.error("[wa-channel] lookup failed:", err?.message || err)
    }
  }
  if (hit?.channel === "meta" && Date.now() - hit.at < META_WINDOW_MS) return "meta"
  return "evolution"
}

export function metaConfigured() {
  return Boolean(process.env.META_WA_TOKEN && process.env.META_WA_PHONE_ID)
}

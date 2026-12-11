import crypto from "crypto"
import { NextResponse } from "next/server"
import { handleWhatsappMessage } from "@/lib/server/whatsapp/bot"
import { metaMarkRead } from "@/lib/server/whatsapp/meta-cloud"

export const dynamic = "force-dynamic"

/** Meta's one-time check when the webhook URL is saved in the app dashboard. */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const expected = process.env.META_WA_VERIFY_TOKEN || ""
  if (
    expected &&
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === expected
  ) {
    return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 })
  }
  return new Response("Forbidden", { status: 403 })
}

function signatureOk(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET || ""
  if (!secret) return false
  if (!header?.startsWith("sha256=")) return false
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex")
  const got = header.slice(7)
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))
}

function messageText(m: any): string {
  switch (m?.type) {
    case "text":
      return m.text?.body || ""
    case "button":
      return m.button?.text || m.button?.payload || ""
    case "interactive":
      // Menu taps carry the option id ("m1".."m9"), which the menu maps to a service.
      return m.interactive?.list_reply?.id || m.interactive?.button_reply?.id || ""
    case "image":
      return m.image?.caption || ""
    case "document":
      return m.document?.caption || ""
    case "video":
      return m.video?.caption || ""
    default:
      return ""
  }
}

// Meta retries deliveries it thinks failed; skip message ids we've already handled.
const seen = new Map<string, number>()
function firstTime(id: string) {
  const now = Date.now()
  for (const [k, t] of seen) if (now - t > 60 * 60 * 1000) seen.delete(k)
  if (seen.has(id)) return false
  seen.set(id, now)
  return true
}

export async function POST(req: Request) {
  const raw = await req.text()
  if (!signatureOk(raw, req.headers.get("x-hub-signature-256"))) {
    console.warn("[meta-webhook] rejected: bad or missing signature")
    return new Response("Forbidden", { status: 403 })
  }

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  // Reply 200 at once (Meta retries slow webhooks); handle the messages after.
  process.nextTick(async () => {
    try {
      for (const entry of body?.entry || []) {
        for (const change of entry?.changes || []) {
          if (change?.field !== "messages") continue
          const value = change.value || {}
          const ourId = process.env.META_WA_PHONE_ID
          if (ourId && value?.metadata?.phone_number_id && value.metadata.phone_number_id !== ourId) continue

          for (const m of value.messages || []) {
            if (!m?.id || !firstTime(m.id)) continue
            const from: string = m.from || ""
            const ts = Number(m.timestamp || 0)
            const text = messageText(m).trim()
            if (ts && Date.now() / 1000 - ts > 300) {
              console.warn(`[meta-webhook] skipped message ${Math.round(Date.now() / 1000 - ts)}s old from ${from}`)
              continue
            }
            if (!from) continue
            metaMarkRead(m.id)
            // Non-text messages (stickers, voice notes…) get the menu, since no person reads this number.
            await handleWhatsappMessage(`${from}@s.whatsapp.net`, text, "meta")
          }
        }
      }
    } catch (err) {
      console.error("[meta-webhook] handler error:", err)
    }
  })

  return NextResponse.json({ ok: true })
}

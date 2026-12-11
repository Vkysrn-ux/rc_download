import { NextResponse } from "next/server"
import { handleWhatsappMessage } from "@/lib/server/whatsapp/bot"

function extractText(message: Record<string, any>): string {
  return (
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    message?.documentMessage?.caption ||
    message?.buttonsResponseMessage?.selectedDisplayText ||
    message?.listResponseMessage?.title ||
    ""
  )
}

export async function POST(req: Request) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  // Respond immediately — process async (fire-and-forget)
  process.nextTick(async () => {
    try {
      const items: any[] = Array.isArray(body?.data) ? body.data : body?.data ? [body.data] : []
      for (const item of items) {
        if (body?.event !== "messages.upsert") continue
        const key = item?.key || {}
        if (key.fromMe) continue
        if ((key.remoteJid || "").endsWith("@g.us")) continue

        const ts = Number(item?.messageTimestamp || 0)
        // Privacy-mode senders arrive as "<id>@lid"; Evolution puts their real number in remoteJidAlt.
        const alt: string = key.remoteJidAlt || key.senderPn || ""
        const jid: string = (key.remoteJid || "").endsWith("@lid") && alt.endsWith("@s.whatsapp.net") ? alt : key.remoteJid || ""
        const text = extractText(item?.message || {}).trim()

        if (ts && Date.now() / 1000 - ts > 60) {
          // Stale delivery (e.g. replayed after downtime) — skipped, but logged so missing replies can be traced.
          console.warn(`[wa-webhook] skipped message ${Math.round(Date.now() / 1000 - ts)}s old from ${jid}: ${text.slice(0, 40)}`)
          continue
        }
        if (!jid || !text) {
          console.warn(`[wa-webhook] skipped non-text message from ${jid || "unknown"} (${Object.keys(item?.message || {}).join(",")})`)
          continue
        }

        await handleWhatsappMessage(jid, text, "evolution")
      }
    } catch (err) {
      console.error("[wa-webhook] handler error:", err)
    }
  })

  return NextResponse.json({ ok: true })
}

// Zingchat may probe with GET
export async function GET() {
  return NextResponse.json({ ok: true })
}

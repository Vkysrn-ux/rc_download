/** WhatsApp Cloud API (Meta) sender for the Docs360 Meta number. */
const GRAPH = "https://graph.facebook.com/v23.0"

function cfg() {
  const token = process.env.META_WA_TOKEN || ""
  const phoneId = process.env.META_WA_PHONE_ID || ""
  if (!token || !phoneId) throw new Error("Missing META_WA_TOKEN or META_WA_PHONE_ID")
  return { token, phoneId }
}

function to(phone: string) {
  let p = phone.replace(/@.*$/, "").replace(/\D/g, "")
  if (p.length === 10) p = `91${p}`
  return p
}

async function graph(path: string, init: RequestInit) {
  const { token } = cfg()
  const res = await fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  })
  const text = await res.text()
  if (!res.ok) {
    console.error(`[meta-wa] ${path} failed: ${res.status} ${text.slice(0, 500)}`)
    throw new Error(`meta ${path} failed: ${res.status}`)
  }
  return text ? JSON.parse(text) : {}
}

async function sendMessage(phone: string, payload: Record<string, unknown>) {
  const { phoneId } = cfg()
  return graph(`${phoneId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: to(phone), ...payload }),
  })
}

async function uploadMedia(base64: string, mimeType: string, fileName: string): Promise<string> {
  const { phoneId } = cfg()
  const bytes = Buffer.from(base64.replace(/^data:.*?;base64,/, ""), "base64")
  const form = new FormData()
  form.append("messaging_product", "whatsapp")
  form.append("type", mimeType)
  form.append("file", new Blob([bytes], { type: mimeType }), fileName)
  const out = await graph(`${phoneId}/media`, { method: "POST", body: form })
  if (!out?.id) throw new Error("meta media upload returned no id")
  return out.id
}

export async function metaSendText(phone: string, text: string) {
  await sendMessage(phone, { type: "text", text: { body: text.slice(0, 4096), preview_url: false } })
}

export async function metaSendImage(phone: string, base64: string, caption?: string, mimeType = "image/jpeg") {
  const ext = mimeType === "image/png" ? "png" : "jpg"
  const id = await uploadMedia(base64, mimeType, `rc-certificate.${ext}`)
  await sendMessage(phone, { type: "image", image: { id, caption: caption || undefined } })
}

export async function metaSendDocument(phone: string, base64: string, fileName: string, mimeType: string, caption?: string) {
  const id = await uploadMedia(base64, mimeType, fileName)
  await sendMessage(phone, { type: "document", document: { id, filename: fileName, caption: caption || undefined } })
}

/** Interactive list / reply-button message (Meta only). */
export async function metaSendInteractive(phone: string, interactive: Record<string, unknown>) {
  await sendMessage(phone, { type: "interactive", interactive })
}

/** Blue ticks on the customer's message, so they see the bot picked it up. Best effort. */
export async function metaMarkRead(messageId: string) {
  try {
    const { phoneId } = cfg()
    await graph(`${phoneId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
    })
  } catch {
    /* ignore */
  }
}

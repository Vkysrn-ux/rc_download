import crypto from "crypto"
import { readFileSync } from "fs"
import { ExternalApiError } from "@/lib/server/rc-lookup"

/**
 * Cashfree has two PAN products. We use "PAN Advance" (/verification/pan/advance: name, DOB, address…),
 * which goes down whenever its government source does ("Authorised source is temporarily unavailable").
 * "PAN Basic" (/verification/pan: name, father's name, type, valid) keeps working through those outages,
 * so a paid lookup falls back to it instead of failing and being refunded.
 */

/** True when Advance failed because Cashfree's upstream source is down (not a bad PAN or a bad key). */
export function isPanSourceDown(error: unknown): boolean {
  if (!(error instanceof ExternalApiError)) return false
  if (error.status === 504) return true
  const msg = String(error.message || "").toLowerCase()
  return error.status >= 500 && (msg.includes("source") || msg.includes("unavailable") || msg.includes("verification_failed") || msg.includes("try again"))
}

function envJson(value: string | undefined): Record<string, string> {
  if (!value) return {}
  for (const candidate of [value, value.replace(/\\"/g, '"')]) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {}
        for (const [k, v] of Object.entries(parsed)) if (v !== null && v !== undefined) out[k] = String(v)
        return out
      }
    } catch {}
  }
  return {}
}

function basicUrl(): string | null {
  const url = (process.env.PAN_DETAILS_API_URL || "").trim()
  if (!/\/verification\/pan\/advance\/?$/.test(url)) return null
  return url.replace(/\/advance\/?$/, "")
}

/** Calls Cashfree PAN Basic with the same credentials as Advance. Throws ExternalApiError on failure. */
export async function fetchPanBasic(panNumber: string, name?: string | null): Promise<any> {
  const url = basicUrl()
  if (!url) throw new ExternalApiError(501, "PAN basic fallback not available for this provider")

  const E = process.env
  const apiKey = (E.PAN_DETAILS_API_KEY || "").trim()
  const headers: Record<string, string> = { ...envJson(E.PAN_DETAILS_API_HEADERS), "content-type": "application/json" }
  const authScheme = E.PAN_DETAILS_API_AUTH_SCHEME === undefined ? "Bearer" : E.PAN_DETAILS_API_AUTH_SCHEME.trim()
  if (apiKey) headers[(E.PAN_DETAILS_API_AUTH_HEADER_NAME || "authorization").trim()] = authScheme ? `${authScheme} ${apiKey}` : apiKey

  const sigHeader = (E.PAN_DETAILS_API_SIGNATURE_HEADER_NAME || "").trim()
  const inlineKey = (E.PAN_DETAILS_API_SIGNATURE_PUBLIC_KEY || "").trim()
  const keyPath = (E.PAN_DETAILS_API_SIGNATURE_PUBLIC_KEY_PATH || "").trim()
  if (sigHeader && apiKey && (inlineKey || keyPath)) {
    const pem = inlineKey ? inlineKey.replace(/\\n/g, "\n").trim() : readFileSync(keyPath, "utf8")
    const timestamp = Math.floor(Date.now() / 1000)
    headers[sigHeader] = crypto
      .publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, Buffer.from(`${apiKey}.${timestamp}`, "utf8"))
      .toString("base64")
    const tsHeader = (E.PAN_DETAILS_API_SIGNATURE_TIMESTAMP_HEADER_NAME || "").trim()
    if (tsHeader) headers[tsHeader] = String(timestamp)
  }

  const payload: Record<string, string> = { pan: panNumber }
  if ((name || "").trim()) payload.name = String(name).trim()

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload), cache: "no-store", signal: controller.signal })
    const text = await res.text().catch(() => "")
    let json: any = null
    try { json = text ? JSON.parse(text) : null } catch {}
    if (!res.ok) throw new ExternalApiError(res.status, String(json?.message || json?.error || "PAN lookup failed").slice(0, 200))
    if (!json || json.valid === false) throw new ExternalApiError(404, String(json?.message || "PAN not found"))
    return json
  } catch (error: any) {
    if (error?.name === "AbortError") throw new ExternalApiError(504, "PAN request timed out")
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** Runs the Advance lookup; if Cashfree's source is down, returns PAN Basic data instead. */
export async function withPanBasicFallback<T>(advance: () => Promise<T>, panNumber: string, name?: string | null): Promise<T | any> {
  try {
    return await advance()
  } catch (error) {
    if (!isPanSourceDown(error)) throw error
    console.warn(`[pan] Advance unavailable (${(error as Error).message}); using PAN Basic`)
    return fetchPanBasic(panNumber, name)
  }
}

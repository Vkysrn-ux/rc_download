import { ExternalApiError } from "@/lib/server/rc-lookup"

// FASTag status lookup — backed by the internal status.nh360solutions.com service (bulkdata project),
// which itself falls back between two upstream sources (ICICI OnlinePass, then a second provider).
// Shared by the website (app/api/fastag/status/route.ts) and the WhatsApp bot (FTS command).

export type FastagRow = {
  tagId: string
  bankName: string
  vehicleClass: string
  tagIssuedDate: string
  status: string
  hotList?: string
  exemptedTag?: string
  lowBalance?: string
  blackList?: string
  closedReplaced?: string
  enotice?: string
}

export async function fetchFastagStatus(registrationNumber: string): Promise<{ source: string | null; rows: FastagRow[] }> {
  const urlRaw = (process.env.FASTAG_STATUS_API_URL || "").trim()
  const apiKey = (process.env.FASTAG_STATUS_API_KEY || "").trim()
  if (!urlRaw || !apiKey) throw new ExternalApiError(501, "FASTag status API not configured")

  const url = new URL(urlRaw)
  url.searchParams.set("vehicle", registrationNumber)

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 20000)
  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { "x-api-key": apiKey, accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    })

    const text = await res.text().catch(() => "")
    let json: any = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }

    if (!res.ok) {
      const msg = (json && json.error) || (text && text.slice(0, 200)) || "FASTag status lookup failed"
      throw new ExternalApiError(res.status === 401 || res.status === 429 ? 502 : res.status, String(msg))
    }
    if (!json?.ok) throw new ExternalApiError(502, String(json?.error || "FASTag status lookup failed"))

    return { source: json.source ?? null, rows: Array.isArray(json.results) ? json.results : [] }
  } catch (error: any) {
    if (error instanceof ExternalApiError) throw error
    if (error?.name === "AbortError") throw new ExternalApiError(504, "FASTag status request timed out")
    throw new ExternalApiError(502, "FASTag status lookup failed")
  } finally {
    clearTimeout(timeoutId)
  }
}

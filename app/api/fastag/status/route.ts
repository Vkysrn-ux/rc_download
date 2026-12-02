import { NextResponse } from "next/server"

import { getCurrentUser } from "@/lib/server/session"
import { ExternalApiError, normalizeRegistration } from "@/lib/server/rc-lookup"
import { fetchFastagStatus } from "@/lib/server/fastag"

// Free for registered users, sign-in required — there is no guest/paid path for this service.
// (Also used by the WhatsApp bot's FTS command via lib/server/fastag.ts directly.)

async function handleRequest(registrationNumberRaw: string) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Please register or log in to use FASTag Status Check.", requiresLogin: true },
      { status: 401 },
    )
  }

  const registrationNumber = normalizeRegistration(registrationNumberRaw)
  const { source, rows } = await fetchFastagStatus(registrationNumber)
  if (!rows.length) return NextResponse.json({ ok: false, error: "No FASTag found for this vehicle" }, { status: 404 })

  return NextResponse.json({ ok: true, registrationNumber, source, data: rows })
}

function errorResponse(error: any) {
  if (error instanceof ExternalApiError) {
    const status = [400, 404, 503].includes(error.status) ? error.status : 502
    return NextResponse.json({ ok: false, error: error.message }, { status })
  }
  return NextResponse.json({ ok: false, error: error?.message || "Lookup failed" }, { status: 500 })
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const reg = url.searchParams.get("registrationNumber")
  if (!reg) return NextResponse.json({ ok: false, error: "Missing registrationNumber" }, { status: 400 })
  if (reg.length < 4 || reg.length > 32) return NextResponse.json({ ok: false, error: "Invalid registrationNumber" }, { status: 400 })

  try {
    return await handleRequest(reg)
  } catch (error: any) {
    return errorResponse(error)
  }
}

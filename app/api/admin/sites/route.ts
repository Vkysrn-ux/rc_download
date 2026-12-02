import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/server/session"
import { getSiteReports, parsePeriod } from "@/lib/server/site-reports"

/** Finance, users and RC provider hits for this site and the sister sites (svcsccenter, Tollmate). */
export async function GET(req: Request) {
  const user = await getCurrentUser()
  if (!user || user.role !== "admin") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })

  const period = parsePeriod(new URL(req.url).searchParams.get("period"))
  return NextResponse.json({ ok: true, ...(await getSiteReports(period)) })
}

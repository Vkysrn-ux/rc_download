import { NextResponse } from "next/server"
import { z } from "zod"

import { getCurrentUser } from "@/lib/server/session"
import { normalizeRegistration } from "@/lib/server/rc-lookup"
import { createInsuranceLead } from "@/lib/server/insurance"

const QuoteSchema = z.object({
  registrationNumber: z.string().min(4).max(32),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20),
  note: z.string().trim().max(300).optional(),
})

export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ ok: false, error: "Please log in to request a quote.", requiresLogin: true }, { status: 401 })

  const parsed = QuoteSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Please fill in your name and mobile number." }, { status: 400 })

  const phone = parsed.data.phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "")
  if (!/^[6-9]\d{9}$/.test(phone)) return NextResponse.json({ ok: false, error: "Enter a valid 10-digit mobile number." }, { status: 400 })

  const registrationNumber = normalizeRegistration(parsed.data.registrationNumber)
  if (!/^[A-Z0-9]{4,32}$/.test(registrationNumber)) {
    return NextResponse.json({ ok: false, error: "Enter a valid vehicle number" }, { status: 400 })
  }

  try {
    const lead = await createInsuranceLead({
      userId: user.id,
      registrationNumber,
      name: parsed.data.name,
      phone,
      note: parsed.data.note,
    })
    return NextResponse.json({ ok: true, leadId: lead.id, duplicate: lead.duplicate })
  } catch (error: any) {
    console.error("[insurance/quote]", error?.message || error)
    return NextResponse.json({ ok: false, error: "Could not save your request. Please try again." }, { status: 500 })
  }
}

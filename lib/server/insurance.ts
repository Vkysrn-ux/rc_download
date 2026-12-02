import crypto from "crypto"
import type mysql from "mysql2/promise"

import { dbQuery, dbTransaction } from "@/lib/server/db"
import { lookupRc, storeRcResult, normalizeRegistration } from "@/lib/server/rc-lookup"
import { hasInsuranceDetails, type NormalizedRCData } from "@/lib/server/rc-normalize"
import { notifyOwner } from "@/lib/server/order-alerts"
import { INSURANCE_PURCHASE_BONUS_INR } from "@/lib/pricing"

/** Cached RC data younger than this is trusted for insurance status; older data is re-fetched (policies get renewed). */
const INSURANCE_CACHE_HOURS = 24 * 7
const EXPIRING_SOON_DAYS = 30

export type InsuranceStatus = "active" | "expiring_soon" | "expired" | "unknown"

export type InsuranceReport = {
  registrationNumber: string
  vehicle: string
  vehicleClass: string
  fuelType: string
  registrationDate: string
  insurer: string
  policyNumber: string
  validUpto: string
  status: InsuranceStatus
  daysLeft: number | null
  puccValidUpto: string
  fitnessValidUpto: string
}

/** Parses "YYYY-MM-DD" (what the normaliser produces) or "DD-MM-YYYY"/"DD/MM/YYYY". */
function parseDate(value: string | undefined): Date | null {
  const v = (value || "").trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(v)
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]))
  return null
}

function istToday() {
  const now = new Date(Date.now() + 5.5 * 3600_000)
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

export function insuranceStatus(validUpto: string | undefined): { status: InsuranceStatus; daysLeft: number | null } {
  const date = parseDate(validUpto)
  if (!date) return { status: "unknown", daysLeft: null }
  const daysLeft = Math.round((date.getTime() - istToday().getTime()) / 86_400_000)
  if (daysLeft < 0) return { status: "expired", daysLeft }
  return { status: daysLeft <= EXPIRING_SOON_DAYS ? "expiring_soon" : "active", daysLeft }
}

function toReport(data: NormalizedRCData): InsuranceReport {
  const { status, daysLeft } = insuranceStatus(data.insuranceValidUpto)
  return {
    registrationNumber: data.registrationNumber,
    vehicle: [data.maker, data.model].filter(Boolean).join(" ").trim(),
    vehicleClass: data.vehicleClass || "",
    fuelType: data.fuelType || "",
    registrationDate: data.registrationDate || "",
    insurer: data.insuranceCompany || "",
    policyNumber: data.insurancePolicyNumber || "",
    validUpto: data.insuranceValidUpto || "",
    status,
    daysLeft,
    puccValidUpto: data.puccValidUpto || "",
    fitnessValidUpto: data.fitnessValidUpto || "",
  }
}

/**
 * Insurance details for a vehicle: recent cached RC data when it carries insurance fields, otherwise a fresh
 * provider lookup (stored, so later RC downloads get the insurance rows too). Returns null when the vehicle is unknown.
 */
export async function getInsuranceReport(registrationRaw: string, userId: string | null): Promise<InsuranceReport | null> {
  const registrationNumber = normalizeRegistration(registrationRaw)
  const cached = await lookupRc(registrationNumber, { userId, cacheOnly: true, cacheMaxAgeHours: INSURANCE_CACHE_HOURS }).catch(
    () => null,
  )
  if (cached && hasInsuranceDetails(cached.data)) return toReport(cached.data)

  const fresh = await lookupRc(registrationNumber, { userId, bypassCache: true })
  if (!fresh) return null
  await storeRcResult(fresh.registrationNumber, userId, fresh.data, fresh.provider, fresh.providerRef).catch(() => {})
  return toReport(fresh.data)
}

// ─── Quote requests (leads) ─────────────────────────────────────────────────

export type LeadStatus = "new" | "contacted" | "sold" | "lost"

export async function createInsuranceLead(args: {
  /** Null for a WhatsApp customer without an account (no cashback can be credited then). */
  userId: string | null
  registrationNumber: string
  name: string
  phone: string
  note?: string
  source?: "Website" | "WhatsApp"
}): Promise<{ id: string; duplicate: boolean }> {
  const registrationNumber = normalizeRegistration(args.registrationNumber)

  // One open request per customer and vehicle: a repeat click returns the existing lead without a second alert.
  const open = await dbQuery<{ id: string }>(
    "SELECT id FROM insurance_leads WHERE registration_number = ? AND status IN ('new','contacted') AND (user_id = ? OR phone = ?) LIMIT 1",
    [registrationNumber, args.userId, args.phone],
  )
  if (open[0]) return { id: open[0].id, duplicate: true }

  // Vehicle and current policy come from our own records, not from the browser.
  const cached = await lookupRc(registrationNumber, { userId: args.userId, cacheOnly: true }).catch(() => null)
  const report = cached ? toReport(cached.data) : null

  const id = crypto.randomUUID()
  await dbQuery(
    `INSERT INTO insurance_leads (id, user_id, registration_number, name, phone, vehicle, current_insurer, policy_expiry, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      args.userId,
      registrationNumber,
      args.name.slice(0, 255),
      args.phone,
      report?.vehicle?.slice(0, 255) || null,
      report?.insurer?.slice(0, 255) || null,
      report?.validUpto || null,
      args.note?.slice(0, 500) || null,
    ],
  )

  const expiryLine = report?.validUpto
    ? `Policy: ${report.insurer || "unknown insurer"}, valid upto ${report.validUpto} (${statusLabel(report.status, report.daysLeft)})`
    : "Policy: not on record"
  void notifyOwner(
    [
      `🛡️ *New insurance quote request* (${args.source || "Website"})`,
      ``,
      `*${registrationNumber}*${report?.vehicle ? ` · ${report.vehicle}` : ""}`,
      expiryLine,
      `Customer: ${args.name}${args.userId ? "" : " (no account)"}, ${args.phone} (chat: wa.me/91${args.phone.slice(-10)})`,
      ...(args.note ? [`Note: ${args.note.slice(0, 200)}`] : []),
      ``,
      `Admin → Insurance Leads. Mark "Sold" to credit the ₹${INSURANCE_PURCHASE_BONUS_INR} cashback.`,
    ].join("\n"),
  )

  return { id, duplicate: false }
}

export function statusLabel(status: InsuranceStatus, daysLeft: number | null) {
  if (status === "expired") return `expired ${Math.abs(daysLeft ?? 0)} day(s) ago`
  if (status === "expiring_soon") return `expires in ${daysLeft} day(s)`
  if (status === "active") return `active, ${daysLeft} day(s) left`
  return "status unknown"
}

/**
 * Updates a lead. Marking it "sold" credits the purchase cashback to the customer's wallet exactly once:
 * bonus_credited_at is claimed in the same transaction as the credit, so repeat clicks never pay twice.
 */
export async function updateInsuranceLead(args: {
  id: string
  status: LeadStatus
  note?: string
}): Promise<{ bonusCredited: number }> {
  const credited = await dbTransaction(async (conn: mysql.PoolConnection) => {
    const [rows] = await conn.query(
      "SELECT id, user_id, registration_number, bonus_credited_at FROM insurance_leads WHERE id = ? FOR UPDATE",
      [args.id],
    )
    const lead = (rows as any[])[0]
    if (!lead) throw new Error("Lead not found")

    await conn.query("UPDATE insurance_leads SET status = ?, note = COALESCE(?, note) WHERE id = ?", [
      args.status,
      args.note?.trim() ? args.note.trim().slice(0, 500) : null,
      args.id,
    ])

    if (args.status !== "sold" || lead.bonus_credited_at || !lead.user_id) return 0

    const amount = INSURANCE_PURCHASE_BONUS_INR
    const txnId = crypto.randomUUID()
    const [claim] = await conn.query(
      "UPDATE insurance_leads SET bonus_amount = ?, bonus_credited_at = NOW(), bonus_transaction_id = ? WHERE id = ? AND bonus_credited_at IS NULL",
      [amount, txnId, args.id],
    )
    if ((claim as mysql.ResultSetHeader).affectedRows !== 1) return 0
    await conn.query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [amount, lead.user_id])
    await conn.query(
      `INSERT INTO transactions (id, user_id, type, amount, status, payment_method, description, registration_number)
       VALUES (?, ?, 'recharge', ?, 'completed', 'wallet', ?, ?)`,
      [txnId, lead.user_id, amount, `Insurance cashback - ${lead.registration_number}`, lead.registration_number],
    )
    return amount
  })

  if (credited) notifyCustomerCashback(args.id, credited).catch(() => {})
  return { bonusCredited: credited }
}

async function notifyCustomerCashback(leadId: string, amount: number) {
  const rows = await dbQuery<{ phone: string | null; wallet_balance: string | number; registration_number: string }>(
    `SELECT u.phone, u.wallet_balance, l.registration_number
       FROM insurance_leads l JOIN users u ON u.id = l.user_id WHERE l.id = ? LIMIT 1`,
    [leadId],
  )
  const row = rows[0]
  if (!row?.phone) return
  const { sendText } = await import("@/lib/server/whatsapp/zingchat")
  await sendText(
    row.phone.replace(/^\+/, ""),
    `🛡️ *Insurance Cashback!*\n\nThank you for insuring *${row.registration_number}* with us.\n\n₹${amount} has been added to your wallet 💰\nCurrent Balance: *₹${Number(row.wallet_balance).toFixed(0)}*`,
  )
}

export async function listInsuranceLeads() {
  return dbQuery<any>(
    `SELECT l.*, u.name AS user_name, u.email AS user_email
       FROM insurance_leads l LEFT JOIN users u ON u.id = l.user_id
      ORDER BY FIELD(l.status, 'new', 'contacted', 'sold', 'lost'), l.created_at DESC
      LIMIT 500`,
  )
}

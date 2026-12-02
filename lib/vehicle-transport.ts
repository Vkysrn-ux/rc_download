/**
 * Transport (commercial) vs Non-Transport, for the "T" / "NT" badge on the RC card.
 *
 * The RC APIs send no direct flag, so it is derived from:
 *  1. a real permit number (only transport vehicles hold one; private ones come back "0", "NA" or empty),
 *     which also catches taxis registered under the plain "LMV" code;
 *  2. the vehicle category code: goods (LGV/MGV/HGV), passenger (LPV/MPV/HPV), three-wheeler and
 *     two-wheeler transport (3WT/2WT) codes are transport; anything else is Non-Transport.
 * Shared by the server and the client card templates, so no server-only imports here.
 */

const TRANSPORT_CODES = new Set(["LGV", "MGV", "HGV", "LPV", "MPV", "HPV", "3WT", "2WT", "4WT", "TRANS"])

// Description spellings, e.g. "Goods Carrier(HGV)", "Motor Cab(LPV)", "Educational Institution Bus(Lpv)".
const TRANSPORT_WORDS =
  /\b(GOODS|CARRIER|MOTOR CAB|MAXI CAB|TAXI|BUS|OMNIBUS|STAGE CARRIAGE|CONTRACT CARRIAGE|TRANSPORT|TRUCK|TANKER|TIPPER|TRAILER|AMBULANCE|E-RICKSHAW WITH CART|DELIVERY VAN)\b/

/** True for a real permit number (not "0", "NA", "-", empty, null). */
export function hasRealPermit(value: unknown): boolean {
  if (typeof value !== "string" && typeof value !== "number") return false
  const v = String(value).trim().toUpperCase()
  if (!v || v === "0" || v === "NA" || v === "N/A" || v === "NULL" || v === "-" || v === "NONE") return false
  return /[A-Z0-9]{3,}/.test(v.replace(/[^A-Z0-9]/g, ""))
}

export function isTransportVehicle(data: {
  vehicleClass?: string | null
  vehicleCategoryDescription?: string | null
  permitNumber?: string | null
  nationalPermitNumber?: string | null
} | null | undefined): boolean {
  if (!data) return false
  if (hasRealPermit(data.permitNumber) || hasRealPermit(data.nationalPermitNumber)) return true

  for (const raw of [data.vehicleClass, data.vehicleCategoryDescription]) {
    const text = (raw || "").toUpperCase().trim()
    if (!text) continue
    if (TRANSPORT_CODES.has(text)) return true
    // A code in brackets, e.g. "Goods Carrier(HGV)".
    const inBrackets = /\(([A-Z0-9]+)\)/.exec(text)?.[1]
    if (inBrackets && TRANSPORT_CODES.has(inBrackets)) return true
    if (/\bNON[- ]?TRANSPORT\b/.test(text)) continue
    if (TRANSPORT_WORDS.test(text)) return true
  }
  return false
}

/** "T" for transport vehicles, "NT" otherwise. */
export function transportBadge(data: Parameters<typeof isTransportVehicle>[0]): "T" | "NT" {
  return isTransportVehicle(data) ? "T" : "NT"
}

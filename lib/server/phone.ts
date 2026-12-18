/**
 * All the ways a phone number may be stored in users.phone (8608580143, 918608580143,
 * +918608580143, +91 8608580143, 08608580143), so a lookup matches whatever the user types.
 */
export function phoneCandidates(input: string): string[] {
  const trimmed = input.trim()
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length < 8 || digits.length > 15) return []
  const candidates = [trimmed, digits, `+${digits}`]
  const local =
    digits.length === 12 && digits.startsWith("91") ? digits.slice(2) :
    digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits
  if (local.length === 10) candidates.push(local, `91${local}`, `+91${local}`, `+91 ${local}`, `0${local}`)
  return Array.from(new Set(candidates.filter(Boolean)))
}

/** SQL fragment "phone IN (?, ?, ...)" for the candidates. */
export function phoneInSql(candidates: string[]): string {
  return `phone IN (${candidates.map(() => "?").join(", ")})`
}

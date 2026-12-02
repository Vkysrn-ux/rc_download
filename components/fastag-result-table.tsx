"use client"

import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

export type FastagResultRow = {
  tagId?: string
  bankName?: string
  vehicleClass?: string
  tagIssuedDate?: string
  status?: string
  hotList?: string
  exemptedTag?: string
  lowBalance?: string
  blackList?: string
  closedReplaced?: string
  enotice?: string
}

const COLUMNS: Array<{ key: keyof FastagResultRow; label: string }> = [
  { key: "tagId", label: "Tag ID" },
  { key: "bankName", label: "Bank Name" },
  { key: "vehicleClass", label: "Vehicle Class" },
  { key: "tagIssuedDate", label: "Tag Issued Date" },
  { key: "status", label: "Status" },
  { key: "hotList", label: "Hot List" },
  { key: "exemptedTag", label: "Exempted" },
  { key: "lowBalance", label: "Low Balance" },
  { key: "blackList", label: "Black List" },
  { key: "closedReplaced", label: "Closed / Replaced" },
  { key: "enotice", label: "Enotice" },
]

const FLAG_COLUMNS = ["hotList", "exemptedTag", "lowBalance", "blackList", "closedReplaced", "enotice"] as const

// Source 1 dates come as YYYY-MM-DD, source 2 as DD-MM-YYYY (per the FASTag service's own README).
function parseIssuedDate(value: string | undefined): number {
  const v = (value || "").trim()
  if (!v) return 0
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(v)
  if (dmy) return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]))
  const parsed = Date.parse(v)
  return Number.isNaN(parsed) ? 0 : parsed
}

function statusColor(status: string | undefined) {
  const s = (status || "").toLowerCase()
  if (s.includes("active")) return "text-emerald-600 font-semibold"
  if (s.includes("hotlist") || s.includes("blacklist")) return "text-red-600 font-semibold"
  if (s.includes("low balance") || s.includes("exempt") || s.includes("e-notice")) return "text-amber-600 font-semibold"
  return "text-foreground"
}

// Same colours, on a dark card: white pill, tinted text.
function statusPillColor(status: string | undefined) {
  const s = (status || "").toLowerCase()
  if (s.includes("active")) return "text-emerald-700"
  if (s.includes("hotlist") || s.includes("blacklist")) return "text-red-700"
  if (s.includes("low balance") || s.includes("exempt") || s.includes("e-notice")) return "text-amber-700"
  return "text-slate-700"
}

/**
 * Renders FASTag lookup results the same way status.nh360solutions.com does: a full table on
 * larger screens, and — since 11 columns don't fit a phone — one collapsible card per tag on
 * mobile, newest tag first either way.
 */
export function FastagResultTable({ rows }: { rows: FastagResultRow[] }) {
  const sorted = [...rows].sort((a, b) => parseIssuedDate(b.tagIssuedDate) - parseIssuedDate(a.tagIssuedDate))
  const [expanded, setExpanded] = useState<Set<number>>(new Set())

  return (
    <>
      {/* Desktop / tablet: full table. */}
      <div className="hidden lg:block overflow-x-auto rounded-lg border">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-blue-700 text-white">
              {COLUMNS.map((col) => (
                <th key={col.key} className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, i) => (
              <tr key={i} className={cn("border-t", i % 2 === 1 && "bg-muted/20")}>
                <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap">{row.tagId || "-"}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">{row.bankName || "-"}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">{row.vehicleClass || "-"}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">{row.tagIssuedDate || "-"}</td>
                <td className={cn("px-3 py-2.5 whitespace-nowrap", statusColor(row.status))}>{row.status || "Unknown"}</td>
                {FLAG_COLUMNS.map((key) => {
                  const value = row[key] || "No"
                  const isYes = value.trim().toLowerCase() === "yes"
                  return (
                    <td key={key} className={cn("px-3 py-2.5 whitespace-nowrap", isYes && "font-bold")}>
                      {value}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one collapsible card per tag. */}
      <div className="lg:hidden space-y-2.5">
        {sorted.map((row, i) => {
          const isOpen = expanded.has(i)
          return (
            <div key={i} className="rounded-2xl bg-blue-700 text-white overflow-hidden">
              <button
                type="button"
                className="w-full text-left px-4 py-3.5 flex items-start gap-2"
                aria-expanded={isOpen}
                onClick={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev)
                    if (next.has(i)) next.delete(i)
                    else next.add(i)
                    return next
                  })
                }
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="font-mono text-[13px] font-semibold break-all">{row.tagId || "-"}</div>
                  <div className="text-[13px] text-blue-100">{row.bankName || "-"}</div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className={cn("rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold", statusPillColor(row.status))}>
                      {row.status || "Unknown"}
                    </span>
                    {row.vehicleClass ? (
                      <span className="rounded-full bg-purple-500 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        {row.vehicleClass}
                      </span>
                    ) : null}
                    <span className="text-[12px] text-blue-100">{row.tagIssuedDate || "-"}</span>
                  </div>
                </div>
                <ChevronDown className={cn("h-5 w-5 shrink-0 mt-0.5 text-white transition-transform", isOpen && "rotate-180")} />
              </button>

              {isOpen ? (
                <div className="border-t border-white/20 px-4 py-3 grid grid-cols-2 gap-x-4 gap-y-2">
                  {FLAG_COLUMNS.map((key) => {
                    const label = COLUMNS.find((c) => c.key === key)!.label
                    const value = row[key] || "No"
                    return (
                      <div key={key}>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-100">{label}</div>
                        <div className={cn("text-[13px]", value.trim().toLowerCase() === "yes" ? "font-bold" : "")}>{value}</div>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </>
  )
}

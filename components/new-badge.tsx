import React from "react"

/**
 * Small pulsing "NEW" pill for the corner of a `relative` element.
 * Animations are `motion-safe:` only, so users with reduced-motion preferences get a static badge.
 *
 * Pass `until` (an ISO date, e.g. "2026-11-25") to auto-retire the badge after that date — it then
 * renders nothing, so a feature doesn't stay marked "New" forever. Omit it for no expiry.
 */
export function NewBadge({ until }: { until?: string } = {}) {
  // Treat `until` as the last calendar day (UTC) the badge is still shown, so viewers west of UTC
  // don't lose it hours early on the final day.
  if (until && Date.now() > new Date(`${until}T23:59:59Z`).getTime()) return null
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-2 -right-2 z-10 flex">
      <span className="absolute inset-0 rounded-full bg-orange-400 opacity-75 motion-safe:animate-ping" />
      <span className="relative rounded-full bg-gradient-to-r from-orange-500 to-red-500 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-white shadow-sm">
        New
      </span>
    </span>
  )
}

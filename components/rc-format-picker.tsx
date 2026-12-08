"use client"

import { CreditCard, Radio as RadioIcon, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"

/** The three ways an RC can be rendered. Kept in sync with lib/server/whatsapp/bot.ts's RcStyle
 *  where it overlaps ("card"/"mparivahan"); "newstyle" is web-only for now. */
export type RcFormat = "card" | "mparivahan" | "newstyle"

const FORMATS: Array<{ id: RcFormat; title: string; subtitle: string; icon: typeof CreditCard; isNew?: boolean }> = [
  { id: "card", title: "Chip Card", subtitle: "Front & back RC card layout", icon: CreditCard },
  { id: "mparivahan", title: "Virtual RC", subtitle: "mParivahan-style digital RC", icon: RadioIcon },
  { id: "newstyle", title: "New RC Style", subtitle: "Modern certificate layout", icon: Sparkles, isNew: true },
]

type RcFormatPickerProps = {
  registration: string
  onRegistrationChange: (value: string) => void
  format: RcFormat | null
  onFormatChange: (format: RcFormat) => void
  onSubmit: () => void
  submitLabel: string
  loading?: boolean
  disabled?: boolean
  /** Optional price shown on each option, e.g. { card: 18, mparivahan: 15, newstyle: 18 }. */
  prices?: Partial<Record<RcFormat, number>>
  /** For guests: the lower registered-user price per option, shown under the price with a "register & save" note. */
  memberPrices?: Partial<Record<RcFormat, number>>
  /** Signup bonus shown in the "register & save" note. */
  signupBonus?: number
}

/**
 * "Get Vehicle RC" entry form: one VRN input, three format options the user must actively pick
 * (no default), and a submit button that stays disabled until both are filled in. Replaces the
 * old RC Download accordion card — this is the single primary action on the page.
 */
export function RcFormatPicker({
  registration,
  onRegistrationChange,
  format,
  onFormatChange,
  onSubmit,
  submitLabel,
  loading = false,
  disabled = false,
  prices,
  memberPrices,
  signupBonus,
}: RcFormatPickerProps) {
  const canSubmit = Boolean(registration.trim()) && Boolean(format) && !loading && !disabled
  // "Register & save" note: uses the picked format, or Chip Card until one is picked.
  const noteFormat: RcFormat = format ?? "card"
  const guestPrice = prices?.[noteFormat]
  const memberPrice = memberPrices?.[noteFormat]
  const saving = guestPrice != null && memberPrice != null ? guestPrice - memberPrice : 0
  const noteTitle = FORMATS.find((f) => f.id === noteFormat)?.title ?? "RC"

  return (
    <div className="rounded-2xl border-2 border-primary/20 bg-white p-5 sm:p-6 shadow-sm space-y-5">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold">Get Vehicle RC</h2>
        <p className="text-sm text-muted-foreground mt-1">Enter your vehicle number to download the RC instantly.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="rc-format-vrn" className="sr-only">
          Vehicle Registration Number
        </Label>
        <Input
          id="rc-format-vrn"
          placeholder="Enter Vehicle Number (e.g. MH12AB1234)"
          value={registration}
          onChange={(e) => onRegistrationChange(e.target.value.toUpperCase())}
          className="h-12 text-center font-mono tracking-widest text-base"
          autoComplete="off"
        />
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold">Choose RC Format</div>
        <div className="space-y-2">
          {FORMATS.map((f) => {
            const Icon = f.icon
            const active = format === f.id
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onFormatChange(f.id)}
                className={cn(
                  "w-full flex items-center gap-3 rounded-xl border p-3 text-left transition",
                  active ? "border-primary bg-primary/5" : "border-border bg-white hover:border-primary/40",
                )}
              >
                <div
                  className={cn(
                    "shrink-0 p-2 rounded-lg",
                    active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold whitespace-nowrap">{f.title}</span>
                    {f.isNew ? (
                      <span className="rounded-full bg-gradient-to-r from-orange-500 to-red-500 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none text-white">
                        New
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted-foreground">{f.subtitle}</div>
                </div>
                {prices?.[f.id] != null ? (
                  <div className="shrink-0 text-right leading-tight">
                    <div className="text-sm font-bold text-foreground">₹{prices[f.id]}</div>
                    {memberPrices?.[f.id] != null && memberPrices[f.id]! < prices[f.id]! ? (
                      <div className="text-[11px] font-semibold text-green-700 whitespace-nowrap">₹{memberPrices[f.id]} member</div>
                    ) : null}
                  </div>
                ) : null}
                <div
                  className={cn(
                    "shrink-0 h-5 w-5 rounded-full border-2 flex items-center justify-center",
                    active ? "border-primary" : "border-muted-foreground/40",
                  )}
                >
                  {active ? <div className="h-2.5 w-2.5 rounded-full bg-primary" /> : null}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {saving > 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5">
          <div className="min-w-0 flex-1 text-xs leading-snug text-green-900 sm:text-sm">
            <span className="font-bold">Members pay ₹{memberPrice}</span> for {noteTitle} — save ₹{saving} on every RC
            {signupBonus ? (
              <>
                , plus <span className="font-bold">₹{signupBonus} free</span> on signup
              </>
            ) : null}
            .
          </div>
          <a
            href="/signup"
            className="shrink-0 rounded-full bg-green-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-green-700"
          >
            Register free
          </a>
        </div>
      ) : null}

      <Button className="w-full h-12" size="lg" disabled={!canSubmit} onClick={onSubmit}>
        {loading ? "Working..." : canSubmit ? submitLabel : "Select a format to continue"}
      </Button>
    </div>
  )
}

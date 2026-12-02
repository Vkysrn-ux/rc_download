"use client"

import React from "react"
import QRCode from "qrcode"

import { transportBadge } from "@/lib/vehicle-transport"

/**
 * The "New RC Style" — a third RC layout rendered from the official-looking template image
 * (public/rc-template/rc-sample-2-.png, 1204x526: a front+back smart-card pair). Like
 * components/virtual-rc.tsx, this paints real values over the template's own masked
 * placeholders ("********", "*J6*C*5*2*") in their exact measured positions, so the output is
 * the template itself rather than a look-alike — and keeps the template's own QR/chip/badge art.
 *
 * One canvas renders both sides (front left, back right, matching the source image), so the
 * download is a single combined PNG — same convention as the existing Chip Card style.
 */

const TEMPLATE_SRC = "/rc-template/rc-sample-2-.png"
const T_W = 1204
const T_H = 526

const TEXT_COLOR = "#000000" // both labels and values in this template are plain black
const FONT = 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif'
const FONT_SIZE = 14 // the template's own values are ~10px cap height, i.e. 14px Arial
const MIN_FONT_SIZE = 8
const RES = 2 // internal canvas resolution multiplier, for crisp text at any display size
const BADGE_ORANGE = "rgb(238,155,6)"
const BADGE_BLUE = "rgb(65,211,245)" // measured from the template's "NT" badge

/**
 * One value slot. `erase` is the template's masked placeholder box (template px) that gets painted
 * out (omitted where the template has no placeholder); the value is then drawn left-aligned at (x, baseline), shrunk to fit `maxWidth`.
 * `lines: 2` lets a long value (the address) wrap onto a second line `lineGap` px lower.
 */
type Row = {
  x: number
  baseline: number
  maxWidth: number
  value: string
  erase?: [x0: number, y0: number, x1: number, y1: number]
  align?: "left" | "right"
  lines?: 1 | 2
  lineGap?: number
}

type RcNewStyleProps = {
  data: any
  id?: string
  /** Rendered width in CSS px (height follows the template's 1204x526 aspect). */
  width?: number
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function firstString(value: any): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value.trim()
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return ""
}

function firstStringFromKeys(data: any, keys: string[]): string {
  for (const key of keys) {
    const found = firstString(data?.[key])
    if (found) return found
  }
  return ""
}

/** This template prints dates as `01/01/1990` (slashes, DD/MM/YYYY). */
function formatSlashDate(value: string): string {
  const v = value.trim()
  if (!v) return ""
  let y: number, m: number, d: number
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v)
  if (match) {
    ;[y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  } else if ((match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(v))) {
    ;[d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  } else {
    return v
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return v
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`
}

/** "Month -Year of Mfg." prints as `01/2026`. */
function formatMonthYear(value: string): string {
  const v = value.trim()
  if (!v) return ""
  const iso = /^(\d{4})-(\d{1,2})/.exec(v)
  if (iso) return `${String(Number(iso[2])).padStart(2, "0")}/${iso[1]}`
  return v
}

/** "Issued by Government of ****" — show the state, taking it from the registration authority. */
function extractState(registrationAuthority: string): string {
  const v = registrationAuthority.trim()
  if (!v) return ""
  const parts = v.split(",")
  return parts[parts.length - 1].trim() || v
}

export default function NewRcStyleTemplate({ data, id, width = 700 }: RcNewStyleProps) {
  const s = width / T_W
  const height = T_H * s

  const registrationNumber = firstString(data?.registrationNumber).replace(/\s/g, "").toUpperCase()
  const ownerName = firstString(data?.ownerName)
  const chassisNumber = firstString(data?.chassisNumber)
  const registrationAuthority = firstString(data?.registrationAuthority)

  const sonWifeDaughterOf = firstStringFromKeys(data, [
    "sonWifeDaughterOf",
    "sonDaughterWifeOf",
    "guardianName",
    "fatherName",
    "husbandName",
    "relationName",
  ])
  const taxValidUpto = firstStringFromKeys(data, ["taxValidUpto", "taxValidity", "tax_valid_upto"])
  const registrationValidity = firstString(data?.registrationValidity) || taxValidUpto

  // Every position below is measured from rc-sample-2-.png (template px). Each value sits on its
  // placeholder's own baseline: for text placeholders (`*J6*C*5*2*`) that is the glyph bottom; for
  // all-asterisk ones (`********`), whose glyphs only fill the top half of the line, it is the
  // asterisk top + 10px (the template's cap height).
  const regnDate = formatSlashDate(firstString(data?.registrationDate))
  const stateCode = registrationNumber.slice(0, 2) || "IN"
  const unladen = firstString(data?.unladenWeight)
  const gross = firstStringFromKeys(data, ["grossVehicleWeight", "gross_vehicle_weight"])
  const unladenGross = unladen || gross ? `${unladen || "NA"} / ${gross || "NA"}` : ""
  const badge = transportBadge({
    vehicleClass: firstString(data?.vehicleClass),
    vehicleCategoryDescription: firstString(data?.vehicleCategoryDescription),
    permitNumber: firstString(data?.permitNumber),
    nationalPermitNumber: firstString(data?.nationalPermitNumber),
  })
  const frontRows: Row[] = [
    { x: 340, baseline: 103, maxWidth: 168, value: extractState(registrationAuthority), erase: [337, 92, 386, 101] },
    { x: 216, baseline: 151, maxWidth: 92, value: registrationNumber, erase: [213, 139, 282, 153] },
    { x: 312, baseline: 151, maxWidth: 92, value: regnDate, erase: [310, 139, 380, 153] },
    { x: 408, baseline: 151, maxWidth: 138, value: formatSlashDate(registrationValidity), erase: [405, 139, 476, 153] },
    { x: 216, baseline: 188, maxWidth: 330, value: chassisNumber, erase: [213, 177, 290, 190] },
    { x: 216, baseline: 226, maxWidth: 330, value: firstString(data?.engineNumber), erase: [213, 215, 290, 228] },
    { x: 216, baseline: 264, maxWidth: 330, value: ownerName, erase: [213, 253, 290, 266] },
    { x: 216, baseline: 302, maxWidth: 330, value: sonWifeDaughterOf, erase: [213, 291, 310, 304] },
    { x: 91, baseline: 312, maxWidth: 118, value: firstString(data?.fuelType), erase: [89, 300, 140, 309] },
    { x: 91, baseline: 350, maxWidth: 118, value: firstString(data?.emissionNorms), erase: [89, 338, 140, 347] },
    {
      x: 216,
      baseline: 339,
      maxWidth: 332,
      value: firstString(data?.address),
      erase: [213, 327, 308, 336],
      lines: 2,
      lineGap: 14,
    },
  ]

  const backRows: Row[] = [
    { x: 829, baseline: 95, maxWidth: 270, value: firstString(data?.vehicleClass), erase: [827, 83, 876, 92] },
    { x: 636, baseline: 148, maxWidth: 150, value: registrationNumber, erase: [633, 137, 702, 150] },
    { x: 799, baseline: 149, maxWidth: 300, value: firstString(data?.maker), erase: [796, 137, 845, 146] },
    { x: 799, baseline: 183, maxWidth: 300, value: firstString(data?.model), erase: [796, 171, 845, 180] },
    { x: 799, baseline: 215, maxWidth: 118, value: firstString(data?.color), erase: [796, 203, 845, 212] },
    { x: 923, baseline: 215, maxWidth: 180, value: `/${firstString(data?.bodyType) || "NA"}`, erase: [920, 203, 975, 219] },
    { x: 799, baseline: 247, maxWidth: 300, value: firstString(data?.seatingCapacity), erase: [796, 235, 845, 244] },
    // Label is rewritten to "Unladen / Gross Wt (Kg)" (see the effect), so the value carries both weights.
    { x: 799, baseline: 279, maxWidth: 300, value: unladenGross, erase: [796, 267, 845, 276] },
    { x: 799, baseline: 313, maxWidth: 66, value: firstString(data?.cubicCapacity), erase: [796, 301, 845, 310] },
    // "/Horse Power" has no placeholder of its own; its value goes under its label.
    { x: 870, baseline: 313, maxWidth: 138, value: `/${firstString(data?.horsePower) || "NA"}` },
    { x: 1014, baseline: 313, maxWidth: 92, value: firstString(data?.wheelBase), erase: [1011, 301, 1061, 310] },
    { x: 636, baseline: 339, maxWidth: 150, value: formatMonthYear(firstString(data?.manufacturingDate)), erase: [633, 327, 683, 336] },
    { x: 735, baseline: 353, maxWidth: 55, value: firstString(data?.cylinders), erase: [732, 342, 783, 351] },
    { x: 799, baseline: 345, maxWidth: 198, value: firstString(data?.financier), erase: [796, 333, 845, 342] },
    // "Registration Authority" also has no placeholder; its value goes right-aligned under the label.
    { x: 1110, baseline: 359, maxWidth: 300, value: registrationAuthority, align: "right" },
  ]

  const qrPayload = React.useMemo(
    () => `${registrationNumber}|${ownerName}|${chassisNumber}`,
    [registrationNumber, ownerName, chassisNumber],
  )
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("")
  const [qrSettled, setQrSettled] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    setQrSettled(false)
    ;(async () => {
      try {
        const url = await QRCode.toDataURL(qrPayload, { errorCorrectionLevel: "M", margin: 0, width: 400 })
        if (!cancelled) setQrDataUrl(url)
      } catch {
        if (!cancelled) setQrDataUrl("")
      } finally {
        if (!cancelled) setQrSettled(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [qrPayload])

  // Contract for lib/download-virtual-rc.ts: the canvas carries data-ready="true" once fully drawn.
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const allRows = React.useMemo(() => [...frontRows, ...backRows], [data])
  const rowsKey = JSON.stringify(allRows.map((r) => r.value))

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !qrSettled) return
    let cancelled = false
    canvas.dataset.ready = "false"

    const load = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error(`Failed to load ${src.slice(0, 40)}`))
        img.src = src
      })

    ;(async () => {
      try {
        const [template, qr] = await Promise.all([load(TEMPLATE_SRC), qrDataUrl ? load(qrDataUrl) : Promise.resolve(null)])
        if (cancelled) return
        const ctx = canvas.getContext("2d")
        if (!ctx) return

        ctx.setTransform(RES, 0, 0, RES, 0, 0)
        ctx.clearRect(0, 0, T_W, T_H)
        ctx.drawImage(template, 0, 0, T_W, T_H)
        ctx.textBaseline = "alphabetic"
        ctx.textAlign = "left"

        // Paints out a box (template px) with the card's own background. The card is a soft gradient,
        // so each pixel row is refilled by blending the background just left and right of the box
        // (light pixels only, so neighbouring text is ignored) — seamless, with no visible patch.
        const SAMPLE = 6 // device px sampled on each side
        const erase = ([x0, y0, x1, y1]: [number, number, number, number]) => {
          const px = Math.round(x0 * RES)
          const py = Math.round(y0 * RES)
          const w = Math.round((x1 - x0) * RES)
          const h = Math.round((y1 - y0) * RES)
          if (w <= 0 || h <= 0) return
          const img = ctx.getImageData(px - SAMPLE, py, w + 2 * SAMPLE, h)
          const d = img.data
          const stride = w + 2 * SAMPLE
          const avg = (r: number, from: number, to: number) => {
            let sr = 0, sg = 0, sb = 0, n = 0
            for (let c = from; c < to; c++) {
              const i = (r * stride + c) * 4
              if (d[i] + d[i + 1] + d[i + 2] > 3 * 215) {
                sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++
              }
            }
            return n ? [sr / n, sg / n, sb / n] : null
          }
          let prev = [240, 246, 251]
          for (let r = 0; r < h; r++) {
            const left = avg(r, 0, SAMPLE)
            const right = avg(r, SAMPLE + w, stride)
            const L = left ?? right ?? prev
            const R = right ?? left ?? prev
            prev = L
            for (let c = 0; c < w; c++) {
              const t = w > 1 ? c / (w - 1) : 0
              const i = (r * stride + SAMPLE + c) * 4
              d[i] = L[0] + (R[0] - L[0]) * t
              d[i + 1] = L[1] + (R[1] - L[1]) * t
              d[i + 2] = L[2] + (R[2] - L[2]) * t
              d[i + 3] = 255
            }
          }
          ctx.putImageData(img, px - SAMPLE, py)
        }

        const fit = (text: string, maxWidth: number, base = FONT_SIZE) => {
          ctx.font = `400 ${base}px ${FONT}`
          const w = ctx.measureText(text).width
          return w <= maxWidth ? base : Math.max(MIN_FONT_SIZE, (base * maxWidth) / Math.max(1, w))
        }

        // Splits a long value into two lines at a word boundary, each fitting maxWidth at `size`.
        const wrapTwo = (text: string, maxWidth: number, size: number): string[] => {
          ctx.font = `400 ${size}px ${FONT}`
          if (ctx.measureText(text).width <= maxWidth) return [text]
          const words = text.split(/\s+/)
          let first = ""
          for (let i = 0; i < words.length; i++) {
            const next = first ? `${first} ${words[i]}` : words[i]
            if (ctx.measureText(next).width > maxWidth && first) return [first, words.slice(i).join(" ")]
            first = next
          }
          return [text]
        }

        // Masked QR (back card) -> paint out and draw the real one in exactly the same square.
        erase([633, 153, 789, 309])
        if (qr) ctx.drawImage(qr, 635, 155, 152, 152)

        // Back card label "Unladen Weight (Kg)" (x 799..911, baseline 262) -> "Unladen / Gross Wt (Kg)".
        erase([797, 252, 916, 267])
        ctx.fillStyle = TEXT_COLOR
        ctx.font = `700 12.5px ${FONT}`
        ctx.fillText("Unladen / Gross Wt (Kg)", 799, 262.5)

        // Blue badges (front and back) print "NT" in the template; transport vehicles get "T".
        if (badge === "T") {
          // [centre x, centre y, radius], measured per side (the back badge is a little larger).
          for (const [cx, cy, r] of [[524, 89.5, 10], [650, 89, 12]] as const) {
            erase([cx - r - 1, cy - r - 1.5, cx + r + 2, cy + r + 1.5]) // paint out the printed "NT" badge fully
            ctx.fillStyle = BADGE_BLUE
            ctx.beginPath()
            ctx.arc(cx, cy, r, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = TEXT_COLOR
            ctx.font = `700 10px ${FONT}`
            ctx.textAlign = "center"
            ctx.fillText("T", cx, cy + 3.5)
            ctx.textAlign = "left"
          }
        }

        // "*j" in the orange badges (front and back) -> the state code, like "NT" in the blue one.
        for (const [cx, cy] of [[552.5, 89.5], [677.5, 89]] as const) {
          ctx.fillStyle = BADGE_ORANGE
          ctx.beginPath()
          ctx.arc(cx, cy, 8.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = TEXT_COLOR
          ctx.font = `700 ${fit(stateCode, 15, 10)}px ${FONT}`
          ctx.textAlign = "center"
          ctx.fillText(stateCode, cx, cy + 3.5)
          ctx.textAlign = "left"
        }

        // Owner serial: the asterisk inside the "( * )" circle (centre 560.5,137) -> "1".
        erase([555, 131, 566, 140])
        ctx.fillStyle = TEXT_COLOR
        ctx.font = `700 11px ${FONT}`
        ctx.textAlign = "center"
        ctx.fillText("1", 560.5, 141)
        ctx.textAlign = "left"

        // Vertical "Card Issue Date: 01/01/1990" -> real date. The text reads bottom-to-top, so the
        // date occupies the top of the strip (y 155..223, x 564..574) with its baseline on x≈574.
        // The owner circle's bottom edge reaches y=146 just above, so the erase stops short of it.
        erase([562, 151, 577, 225])
        ctx.save()
        ctx.translate(574, 223)
        ctx.rotate(-Math.PI / 2)
        ctx.font = `700 ${fit(regnDate || "NA", 70, 14)}px ${FONT}`
        ctx.fillText(regnDate || "NA", 0, 0)
        ctx.restore()

        for (const row of allRows) {
          const text = row.value || "NA"
          if (row.erase) erase(row.erase)
          ctx.fillStyle = TEXT_COLOR
          ctx.textAlign = row.align ?? "left"

          if (row.lines === 2) {
            // Try one line at full size; otherwise wrap onto two lines at a slightly smaller size.
            const one = fit(text, row.maxWidth)
            if (one >= 12) {
              ctx.font = `400 ${one}px ${FONT}`
              ctx.fillText(text, row.x, row.baseline)
            } else {
              const size = 12
              const lines = wrapTwo(text, row.maxWidth, size)
              lines.forEach((line, i) => {
                ctx.font = `400 ${fit(line, row.maxWidth, size)}px ${FONT}`
                ctx.fillText(line, row.x, row.baseline + i * (row.lineGap ?? 14))
              })
            }
          } else {
            ctx.font = `400 ${fit(text, row.maxWidth)}px ${FONT}`
            ctx.fillText(text, row.x, row.baseline)
          }
          ctx.textAlign = "left"
        }

        canvas.dataset.ready = "true"
      } catch {
        // Leave the untouched template visible rather than crash the page.
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrDataUrl, qrSettled, rowsKey, badge])

  return (
    <div id={id} style={{ position: "relative", width, height, overflow: "hidden", background: "#ffffff" }}>
      <canvas
        ref={canvasRef}
        width={T_W * RES}
        height={T_H * RES}
        role="img"
        aria-label={`RC ${registrationNumber}`}
        style={{ display: "block", width, height }}
      />
    </div>
  )
}

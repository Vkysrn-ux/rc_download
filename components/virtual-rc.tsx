"use client"

import React, { useMemo } from "react"
import QRCode from "qrcode"

/**
 * mParivahan "Virtual RC" screen, rendered from the official-looking template image
 * (public/rc-template/parivahan-.png, 600x2100). The template ships with masked values
 * ("********", "R*m* *H*A*"); we paint those out and print the real values in the same
 * spots, so the output is the template itself rather than a look-alike.
 *
 * All coordinates below are in template pixels (the header is cropped off the top) and are scaled
 * by `width / 600`, so the component stays crisp at any size and needs no CSS transforms.
 */

const TEMPLATE_SRC = "/rc-template/parivahan-.png"
const T_W = 600
const T_H = 2100
// The template starts with the "< Virtual RC ⟳" app bar and a grey backdrop around the white sheet's
// rounded top corners. We crop just below the sheet's top edge (y=150) and paint the leftover grey
// corner pixels (down to CLEAN_TOP_BELOW) white, so the image starts as a flat white page.
const CROP_TOP = 156
const CLEAN_TOP_BELOW = 195 // QR corner brackets begin at y=199
const OUT_H = T_H - CROP_TOP

// The template's QR is version 14 (73x73 modules, ~3px each). We match that density; the payload is
// trimmed to what fits version 14 at error-correction level H (the badge covers ~10% of the code).
const QR_VERSION = 14
const QR_MAX_PAYLOAD = 120

// Sampled from the template. Values use the same brand cyan as its brackets, link and refresh icon
// (the template's masked placeholder text is a duller #30ADDA, which looked off next to them).
const VALUE_COLOR = "#00c1ff"
const LABEL_COLOR = "#212121"
const FONT = 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif'
const FONT_SIZE = 21 // caps are 15px tall in the template => 21px Arial
const MIN_FONT_SIZE = 12
const VALUE_RIGHT = 578 // right edge of every value in the template
const LABEL_GAP = 14 // minimum gap between a label and its value

// Internal canvas resolution multiplier (template px -> canvas px). 2x keeps text crisp on retina.
const RES = 2

type Row = { top: number; labelRight: number; value: string; label?: string }
const LABEL_LEFT = 22 // left edge of every label in the template

type VirtualRcTemplateProps = {
  data: any
  id?: string
  /** Makes the template's baked-in "Return to Home" button clickable. */
  showReturnButton?: boolean
  returnHref?: string
  /** Rendered width in CSS px (height follows the template's 600x2100 aspect). */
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

/** mParivahan prints dates as `14-Jan-2026`. Leave anything we can't parse untouched (e.g. "LTT"). */
function formatDate(value: string): string {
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
  return `${String(d).padStart(2, "0")}-${MONTHS[m - 1]}-${y}`
}

/** Shrinks the font (down to MIN_FONT_SIZE) so long values fit beside their label; ellipsises as a last resort. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): { text: string; size: number } {
  const w = (size: number, s: string) => {
    ctx.font = `400 ${size}px ${FONT}`
    return ctx.measureText(s).width
  }
  const natural = w(FONT_SIZE, text)
  if (natural <= maxWidth) return { text, size: FONT_SIZE }
  const size = Math.max(MIN_FONT_SIZE, (FONT_SIZE * maxWidth) / natural)
  if (w(size, text) <= maxWidth) return { text, size }
  let cut = text
  while (cut.length > 1 && w(size, `${cut}…`) > maxWidth) cut = cut.slice(0, -1)
  return { text: `${cut}…`, size }
}

export default function VirtualRcTemplate({
  data,
  id,
  showReturnButton = false,
  returnHref = "/",
  width = 360,
}: VirtualRcTemplateProps) {
  const s = width / T_W
  const height = OUT_H * s

  const registrationNumber = firstString(data?.registrationNumber).replace(/\s/g, "").toUpperCase()
  const ownerName = firstString(data?.ownerName)
  const chassisNumber = firstString(data?.chassisNumber)

  // Order, tops and label right edges are measured from the template (40px row pitch).
  const rows: Row[] = [
    { top: 610, labelRight: 75, value: ownerName },
    {
      top: 650,
      labelRight: 246,
      value: firstStringFromKeys(data, [
        "sonWifeDaughterOf",
        "sonDaughterWifeOf",
        "guardianName",
        "fatherName",
        "husbandName",
        "relationName",
      ]),
    },
    { top: 690, labelRight: 123, value: firstStringFromKeys(data, ["ownership", "ownershipType", "ownerType"]) },
    { top: 780, labelRight: 134, value: chassisNumber },
    { top: 820, labelRight: 124, value: firstString(data?.engineNumber) },
    { top: 860, labelRight: 138, value: firstString(data?.maker) },
    { top: 900, labelRight: 138, value: firstString(data?.model) },
    { top: 940, labelRight: 185, value: formatDate(firstString(data?.registrationDate)) },
    { top: 980, labelRight: 161, value: formatDate(firstStringFromKeys(data, ["taxValidUpto", "taxValidity", "tax_valid_upto"])) },
    { top: 1020, labelRight: 148, value: firstString(data?.vehicleClass) },
    { top: 1060, labelRight: 205, value: firstStringFromKeys(data, ["vehicleDescription", "vehicle_description", "description"]) },
    { top: 1100, labelRight: 111, value: firstString(data?.fuelType) },
    { top: 1140, labelRight: 166, value: firstString(data?.emissionNorms) },
    { top: 1180, labelRight: 72, value: firstString(data?.color) },
    { top: 1220, labelRight: 152, value: firstString(data?.seatingCapacity) },
    // The template's "Standing Capacity" row (no provider sends it) is relabelled to carry GVW.
    {
      top: 1260,
      labelRight: 195,
      label: "Gross Vehicle Weight",
      value: firstStringFromKeys(data, ["grossVehicleWeight", "gross_vehicle_weight"]),
    },
    { top: 1300, labelRight: 104, value: firstString(data?.financier) },
    { top: 1340, labelRight: 211, value: firstStringFromKeys(data, ["insuranceCompany", "insurance_company"]) },
    { top: 1380, labelRight: 216, value: firstStringFromKeys(data, ["insurancePolicyNo", "insurancePolicyNumber", "insurance_policy_no"]) },
    { top: 1420, labelRight: 222, value: formatDate(firstStringFromKeys(data, ["insuranceValidUpto", "insuranceValidity", "insurance_valid_upto"])) },
    { top: 1460, labelRight: 197, value: formatDate(firstStringFromKeys(data, ["fitnessValidUpto", "fitnessValidity", "fitness_valid_upto"])) },
    { top: 1500, labelRight: 113, value: firstStringFromKeys(data, ["puccNo", "puccNumber", "pucNo", "pucNumber"]) },
    { top: 1540, labelRight: 184, value: formatDate(firstStringFromKeys(data, ["puccValidUpto", "puccValidity", "pucValidUpto", "pucValidity"])) },
    { top: 1580, labelRight: 224, value: firstString(data?.registrationAuthority) },
  ]

  // Most important fields first; later ones are dropped if they would overflow the v14 capacity.
  const qrPayload = useMemo(() => {
    const fields = [
      registrationNumber,
      ownerName,
      chassisNumber,
      firstString(data?.engineNumber),
      firstString(data?.maker),
      firstString(data?.model),
      firstString(data?.registrationDate),
      firstString(data?.fuelType),
      firstString(data?.vehicleClass),
      firstString(data?.color),
    ]
    let out = ""
    for (const f of fields) {
      const next = out ? `${out}|${f}` : f
      if (next.length > QR_MAX_PAYLOAD) break
      out = next
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registrationNumber, ownerName, chassisNumber, data])
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("")
  // Set once QR generation has settled (success or failure) so we never mark the canvas ready without it.
  const [qrSettled, setQrSettled] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    setQrSettled(false)
    ;(async () => {
      try {
        // "H" error correction keeps the QR scannable with the template's badge covering its centre.
        // scale 6 => 438px for 73 modules: an exact 2x of the 219px box we draw into (no blurry modules).
        const url = await QRCode.toDataURL(qrPayload, { errorCorrectionLevel: "H", margin: 0, scale: 6, version: QR_VERSION })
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
  const rowsKey = JSON.stringify(rows.map((r) => r.value))

  // The overlay is painted on a <canvas> (not positioned DOM text) so that html2canvas / PDF exports
  // reproduce the exact baselines — html2canvas mis-places DOM text that relies on line-height.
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

        // Work in template pixels, shifted up so the cropped header never reaches the canvas.
        ctx.setTransform(RES, 0, 0, RES, 0, -CROP_TOP * RES)
        ctx.clearRect(0, CROP_TOP, T_W, OUT_H)
        ctx.drawImage(template, 0, 0, T_W, T_H)
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, CROP_TOP, T_W, CLEAN_TOP_BELOW - CROP_TOP)
        ctx.textBaseline = "alphabetic"

        // Masked QR -> paint out, draw the real one in the same 220px box.
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(172, 205, 246, 235)
        if (qr) {
          ctx.imageSmoothingEnabled = false
          ctx.drawImage(qr, 195, 220, 219, 219)
          ctx.imageSmoothingEnabled = true
        }
        // Centre badge (measured from the template: centre 304.5,325.5, inner radius 32.5, 3px ring):
        // white halo + a clean ring, with the template's own car/phone icon inside. Cropping the
        // template's ring directly would drag in neighbouring QR modules.
        ctx.fillStyle = "#ffffff"
        ctx.beginPath()
        ctx.arc(304.5, 325.5, 39, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = "#212121"
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(304.5, 325.5, 34, 0, Math.PI * 2)
        ctx.stroke()
        ctx.save()
        ctx.beginPath()
        ctx.arc(304.5, 325.5, 32.5, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(template, 0, 0, T_W, T_H)
        ctx.restore()

        // Masked registration number -> real one, centred like the template's.
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(196, 452, 220, 30)
        ctx.fillStyle = LABEL_COLOR
        ctx.font = `700 ${FONT_SIZE}px ${FONT}`
        ctx.textAlign = "center"
        ctx.fillText(registrationNumber, 298, 475)

        // Masked values -> real values, right-aligned on the template's baselines.
        ctx.textAlign = "right"
        for (const row of rows) {
          let labelRight = row.labelRight
          if (row.label) {
            // Relabelled row: paint out the printed label and draw ours in the template's label style.
            ctx.fillStyle = "#ffffff"
            ctx.fillRect(LABEL_LEFT - 2, row.top - 6, row.labelRight + 10 - LABEL_LEFT, 30)
            ctx.font = `700 ${FONT_SIZE}px ${FONT}`
            ctx.fillStyle = LABEL_COLOR
            ctx.textAlign = "left"
            ctx.fillText(row.label, LABEL_LEFT, row.top + 15)
            labelRight = Math.max(labelRight, LABEL_LEFT + ctx.measureText(row.label).width)
            ctx.textAlign = "right"
          }
          ctx.fillStyle = "#ffffff"
          ctx.fillRect(labelRight + 8, row.top - 6, T_W - (labelRight + 8), 30)
          const fitted = fitText(ctx, row.value || "NA", VALUE_RIGHT - (labelRight + LABEL_GAP))
          ctx.fillStyle = VALUE_COLOR
          ctx.font = `400 ${fitted.size}px ${FONT}`
          ctx.fillText(fitted.text, VALUE_RIGHT, row.top + 15) // caps are 15px tall (e.g. y 610..624)
        }
        canvas.dataset.ready = "true"
      } catch {
        // Leave the untouched template visible rather than crash the page.
      }
    })()

    return () => {
      cancelled = true
    }
    // rows is derived from `data`; rowsKey/registrationNumber capture every value that is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrDataUrl, qrSettled, rowsKey, registrationNumber])

  return (
    <div id={id} style={{ position: "relative", width, height, overflow: "hidden", background: "#ffffff" }}>
      <canvas
        ref={canvasRef}
        width={T_W * RES}
        height={OUT_H * RES}
        role="img"
        aria-label={`Virtual RC ${registrationNumber}`}
        style={{ display: "block", width, height }}
      />
      {showReturnButton ? (
        // The button is baked into the template image; this just makes it clickable.
        <a
          data-html2canvas-ignore="true"
          href={returnHref}
          aria-label="Return to Home"
          style={{ position: "absolute", left: 22 * s, top: (1926 - CROP_TOP) * s, width: 555 * s, height: 80 * s, display: "block" }}
        />
      ) : null}
    </div>
  )
}

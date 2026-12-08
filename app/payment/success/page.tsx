"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useRouter, useSearchParams } from "next/navigation"
import { useAuth } from "@/lib/auth-context"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Home, FileImage, FileText, MessageCircle, Smartphone, Sparkles } from "lucide-react"
import { makeOrderRef, refundWhatsAppUrl, supportWhatsAppUrl } from "@/lib/order-ref"
import { REFERRAL_SIGNUP_BONUS_INR } from "@/lib/pricing"
import { RCDocumentTemplate } from "@/components/rc-document-template"
import { RCDocumentPairPreview } from "@/components/rc-document-pair"
import VirtualRcTemplate from "@/components/virtual-rc"
import { downloadVirtualRcPng } from "@/lib/download-virtual-rc"
import { NewBadge } from "@/components/new-badge"
import type { RcFormat } from "@/components/rc-format-picker"

const NewRcStyleTemplate = dynamic(() => import("@/components/rc-new-style"), { ssr: false })
import { RcApiProgressChecklist, type RcApiStepStatus } from "@/components/rc-api-progress-checklist"
import { RcDownloadStepper } from "@/components/rc-download-stepper"
import html2canvas from "html2canvas"
import jsPDF from "jspdf"
import { canvasToPdfImage, getClientPdfSettings } from "@/lib/pdf-client"

const PDF_COMBINED_WIDTH_MM = 320
const MAX_BUSY_RETRIES = 3
const MAX_PAYMENT_WAITS = 36

function getSessionRcData(transactionId: string): any | null {
  try {
    const raw = sessionStorage.getItem(`rc_data_${transactionId}`)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

function saveSessionRcData(transactionId: string, data: any) {
  try { sessionStorage.setItem(`rc_data_${transactionId}`, JSON.stringify(data)) } catch {}
}

function getSessionVirtualOnly(transactionId: string): boolean {
  try { return sessionStorage.getItem(`rc_vonly_${transactionId}`) === "1" } catch { return false }
}

function saveSessionVirtualOnly(transactionId: string, value: boolean) {
  try {
    if (value) sessionStorage.setItem(`rc_vonly_${transactionId}`, "1")
    else sessionStorage.removeItem(`rc_vonly_${transactionId}`)
  } catch {}
}

function PaymentSuccessContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { isAuthenticated } = useAuth()
  const registration = searchParams.get("registration") || ""
  const transactionId = searchParams.get("transactionId") || ""
  const formatParam = (searchParams.get("format") || "").trim() as RcFormat | ""
  // A Virtual RC purchase (cheaper price) only unlocks the mParivahan format, whatever the URL says.
  const [virtualOnly, setVirtualOnly] = useState(false)
  const format: RcFormat = virtualOnly
    ? "mparivahan"
    : formatParam === "mparivahan" || formatParam === "newstyle"
      ? formatParam
      : "card"
  const [downloading, setDownloading] = useState(false)
  const [downloadType, setDownloadType] = useState<"image" | "pdf" | "mparivahan" | "newstyle" | null>(null)
  const autoDownloadedRef = useRef(false)
  const [rcLoading, setRcLoading] = useState(false)
  const [rcData, setRcData] = useState<any | null>(null)
  const [rcError, setRcError] = useState<string>("")
  const [fetchKey, setFetchKey] = useState(0)
  const [downloadError, setDownloadError] = useState<string>("")
  const [apiSteps, setApiSteps] = useState<RcApiStepStatus[] | null>(null)
  const eventSourceRef = useRef<EventSource | null>(null)
  const busyRetriesRef = useRef(0)
  const paymentWaitsRef = useRef(0)
  const refundNotice = isAuthenticated
    ? "Your payment is safe — if we can't deliver it within 2 hours, the amount is credited back to your wallet automatically."
    : `Your payment is safe — if we can't deliver it within 2 hours, the full amount will be refunded to your original payment method. Want it instantly? Register free with the same mobile number and get the amount in your wallet plus ₹${REFERRAL_SIGNUP_BONUS_INR} welcome bonus.`
  const [orderFailed, setOrderFailed] = useState(false)
  const failureReportedRef = useRef(false)
  const orderRef = transactionId ? makeOrderRef(transactionId) : ""

  // Final failure: tell the customer, show the WhatsApp support button, and alert the owner once.
  const giveUp = (message: string, reason: string) => {
    setRcError(`${message} ${refundNotice}`)
    setOrderFailed(true)
    if (failureReportedRef.current || !transactionId) return
    failureReportedRef.current = true
    void fetch("/api/orders/failed", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactionId, reason }),
    }).catch(() => {})
  }

  useEffect(() => {
    if (!registration) return
    if (!transactionId) {
      setRcData(null)
      setRcError("Missing transactionId. Please complete payment to view RC.")
      setRcLoading(false)
      setApiSteps(null)
      return
    }

    // Restore from sessionStorage to avoid re-fetching on refresh (skip on retries)
    if (fetchKey === 0) {
      const cached = getSessionRcData(transactionId)
      if (cached) {
        setVirtualOnly(getSessionVirtualOnly(transactionId))
        setRcData(cached)
        setRcLoading(false)
        setApiSteps(null)
        return
      }
    }

    setRcLoading(true)
    setRcError("")
    setApiSteps(["active", "pending"])

    eventSourceRef.current?.close()
    const url = `/api/rc/view/stream?transactionId=${encodeURIComponent(transactionId)}&registration=${encodeURIComponent(registration)}`
    const source = new EventSource(url)
    eventSourceRef.current = source

    const markActive = (stepIndex: number) => {
      setApiSteps((prev) => {
        const next = (prev ?? ["pending", "pending"]).slice(0, 2) as RcApiStepStatus[]
        for (let i = 0; i < next.length; i++) {
          if (i !== stepIndex && next[i] === "active") next[i] = "pending"
        }
        next[stepIndex] = "active"
        return next
      })
    }

    const markState = (stepIndex: number, state: RcApiStepStatus) => {
      setApiSteps((prev) => {
        const next = (prev ?? ["pending", "pending"]).slice(0, 2) as RcApiStepStatus[]
        next[stepIndex] = state
        return next
      })
    }

    source.addEventListener("progress", (event) => {
      const payload = JSON.parse((event as MessageEvent).data || "{}")
      const stepIndex = Number(payload?.stepIndex)
      const state = String(payload?.state || "")
      if (!Number.isFinite(stepIndex) || stepIndex < 0 || stepIndex > 1) return
      if (state === "active") markActive(stepIndex)
      else if (state === "failure") markState(stepIndex, "failure")
      else if (state === "success") markState(stepIndex, "success")
    })

    source.addEventListener("done", (event) => {
      const payload = JSON.parse((event as MessageEvent).data || "{}")
      const data = payload?.data ?? null
      const vOnly = payload?.virtualOnly === true
      if (data) {
        saveSessionRcData(transactionId, data)
        saveSessionVirtualOnly(transactionId, vOnly)
      }
      setVirtualOnly(vOnly)
      setRcData(data)
      setRcLoading(false)
      source.close()
    })

    source.addEventListener("not_found", () => {
      setRcData(null)
      giveUp(`Vehicle ${registration} could not be found.`, "vehicle not found after payment")
      setRcLoading(false)
      source.close()
    })

    source.addEventListener("server_error", (event) => {
      const payload = JSON.parse((event as MessageEvent).data || "{}")
      const status = Number(payload?.status)
      setRcData(null)
      if (status === 400 || status === 402) setApiSteps(null)
      setRcLoading(false)
      source.close()
      if (status === 400 || status === 404) {
        setRcError(payload?.error || "Invalid transaction")
      } else if (status === 402) {
        if (paymentWaitsRef.current < MAX_PAYMENT_WAITS) {
          paymentWaitsRef.current++
          setRcError("Waiting for payment confirmation… retrying automatically.")
          setTimeout(() => setFetchKey((k) => k + 1), 5000)
        } else {
          setRcError("Payment confirmation is taking longer than usual. If money was debited, it will be refunded if not confirmed.")
        }
      } else if (busyRetriesRef.current < MAX_BUSY_RETRIES) {
        busyRetriesRef.current++
        setRcError("RC servers are temporarily busy. Your payment is confirmed — retrying automatically.")
        setTimeout(() => setFetchKey((k) => k + 1), 15000)
      } else {
        giveUp("We couldn't fetch your RC right now.", "RC servers down after payment, retries exhausted")
      }
    })

    source.onerror = () => {
      setRcData(null)
      setRcLoading(false)
      source.close()
      if (busyRetriesRef.current < MAX_BUSY_RETRIES) {
        busyRetriesRef.current++
        setRcError("Connection interrupted — retrying automatically.")
        setTimeout(() => setFetchKey((k) => k + 1), 15000)
      } else {
        giveUp("We couldn't fetch your RC right now.", "connection to RC service failed after payment")
      }
    }

    return () => {
      source.close()
    }
  }, [registration, transactionId, fetchKey])


  const captureCombinedCanvas = async (scale = 2) => {
    const element = document.getElementById("rc-combined-capture")
    if (!element) throw new Error("RC capture element not found")
    setDownloadError("")
    await document.fonts?.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    // Ensure all images inside the capture area are loaded before rendering to canvas.
    const images = Array.from(element.querySelectorAll("img"))
    await Promise.race([
      Promise.all(
        images.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve()
              img.addEventListener("load", () => resolve(), { once: true })
              img.addEventListener("error", () => resolve(), { once: true })
            }),
        ),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ])

    // html2canvas can't parse modern color functions like `lab()`/`oklch()`.
    // Tailwind theme variables can resolve to those formats in computed styles, so override them temporarily.
    const root = document.documentElement
    const body = document.body
    const originalRootStyle = root.getAttribute("style") || ""
    const originalBodyStyle = body.getAttribute("style") || ""

    root.style.setProperty("--background", "#ffffff")
    root.style.setProperty("--foreground", "#111111")
    root.style.setProperty("--card", "#ffffff")
    root.style.setProperty("--card-foreground", "#111111")
    root.style.setProperty("--popover", "#ffffff")
    root.style.setProperty("--popover-foreground", "#111111")
    root.style.setProperty("--primary", "#111111")
    root.style.setProperty("--primary-foreground", "#ffffff")
    root.style.setProperty("--secondary", "#f3f4f6")
    root.style.setProperty("--secondary-foreground", "#111111")
    root.style.setProperty("--muted", "#f3f4f6")
    root.style.setProperty("--muted-foreground", "#6b7280")
    root.style.setProperty("--accent", "#f3f4f6")
    root.style.setProperty("--accent-foreground", "#111111")
    root.style.setProperty("--destructive", "#ef4444")
    root.style.setProperty("--destructive-foreground", "#ffffff")
    root.style.setProperty("--border", "#e5e7eb")
    root.style.setProperty("--input", "#e5e7eb")
    root.style.setProperty("--ring", "#93c5fd")
    root.style.backgroundColor = "#ffffff"
    body.style.background = "none"
    body.style.backgroundColor = "#ffffff"
    body.style.color = "#000000"

    try {
      return await html2canvas(element, {
        scale,
        backgroundColor: "#ffffff",
        useCORS: true,
        scrollX: 0,
        scrollY: 0,
      })
    } finally {
      root.setAttribute("style", originalRootStyle)
      body.setAttribute("style", originalBodyStyle)
    }
  }

  const handleDownloadImage = async () => {
    setDownloading(true)
    setDownloadType("image")

    try {
      const canvas = await captureCombinedCanvas()
      const link = document.createElement("a")
      link.download = `RC_${registration}_Combined.png`
      link.href = canvas.toDataURL("image/png")
      document.body.appendChild(link)
      link.click()
      link.remove()
    } catch (error) {
      console.error("Error generating images:", error)
      setDownloadError(error instanceof Error ? error.message : "Failed to generate image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  const handleDownloadPDF = async () => {
    setDownloading(true)
    setDownloadType("pdf")

    try {
      const settings = getClientPdfSettings()
      const canvas = await captureCombinedCanvas(settings.captureScale)
      const { dataUrl, jsPdfFormat } = canvasToPdfImage(canvas, settings)
      const pdfHeightMm = Math.round((PDF_COMBINED_WIDTH_MM * canvas.height) / canvas.width * 10) / 10

      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: [PDF_COMBINED_WIDTH_MM, pdfHeightMm],
        compress: settings.compressStreams,
      })

      pdf.addImage(
        dataUrl,
        jsPdfFormat,
        0,
        0,
        PDF_COMBINED_WIDTH_MM,
        pdfHeightMm,
        undefined,
        settings.imageCompression === "NONE" ? undefined : settings.imageCompression,
      )
      pdf.save(`RC_${registration}.pdf`)
    } catch (error) {
      console.error("Error generating PDF:", error)
      setDownloadError(error instanceof Error ? error.message : "Failed to generate PDF")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  // mParivahan button: renders the Virtual RC off-screen and saves it straight away as a PNG.
  const handleDownloadMparivahan = async () => {
    setDownloading(true)
    setDownloadType("mparivahan")
    setDownloadError("")

    try {
      await downloadVirtualRcPng("rc-virtual-capture", `RC_${registration}_mParivahan.png`)
    } catch (error) {
      console.error("Error generating mParivahan image:", error)
      setDownloadError(error instanceof Error ? error.message : "Failed to generate mParivahan image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  // New RC Style button: same canvas-ready contract as the mParivahan template.
  const handleDownloadNewStyle = async () => {
    setDownloading(true)
    setDownloadType("newstyle")
    setDownloadError("")

    try {
      await downloadVirtualRcPng("rc-newstyle-capture", `RC_${registration}_NewStyle.png`)
    } catch (error) {
      console.error("Error generating New RC Style image:", error)
      setDownloadError(error instanceof Error ? error.message : "Failed to generate image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  // Deliver the format the user actually chose on the homepage without an extra click.
  useEffect(() => {
    if (!rcData || autoDownloadedRef.current) return
    autoDownloadedRef.current = true
    if (format === "mparivahan") handleDownloadMparivahan()
    else if (format === "newstyle") handleDownloadNewStyle()
    else handleDownloadImage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rcData, format])

  const captureElementCanvas = async (elementId: string, scale = 2) => {
    const element = document.getElementById(elementId)
    if (!element) throw new Error("Capture element not found")
    setDownloadError("")
    await document.fonts?.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const images = Array.from(element.querySelectorAll("img"))
    await Promise.race([
      Promise.all(
        images.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve()
              img.addEventListener("load", () => resolve(), { once: true })
              img.addEventListener("error", () => resolve(), { once: true })
            }),
        ),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ])

    // Temporarily force white background like existing capture
    const root = document.documentElement
    const body = document.body
    const originalRootStyle = root.getAttribute("style") || ""
    const originalBodyStyle = body.getAttribute("style") || ""

    root.style.setProperty("--background", "#ffffff")
    body.style.backgroundColor = "#ffffff"
    try {
      return await html2canvas(element, { scale, backgroundColor: "#ffffff", useCORS: true, scrollX: 0, scrollY: 0 })
    } finally {
      root.setAttribute("style", originalRootStyle)
      body.setAttribute("style", originalBodyStyle)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-50 p-4">
      <div className="max-w-[1400px] mx-auto space-y-6 py-8">
        <div className="max-w-5xl mx-auto">
          <RcDownloadStepper step={3} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Document Preview</CardTitle>
          </CardHeader>
          <CardContent>
            {rcError && (
              <div className="space-y-2">
                <div className="text-sm text-destructive">{rcError}</div>
                {orderFailed && orderRef ? (
                  <div className="rounded-lg border border-green-200 bg-green-50 p-3 space-y-2">
                    <div className="text-sm text-green-900">
                      Our team has been notified. Chat with us on WhatsApp and we&apos;ll sort it out — order ref{" "}
                      <span className="font-mono">{orderRef}</span>.
                    </div>
                    <Button asChild size="sm" className="bg-[#25D366] hover:bg-[#1ebe5b] text-white">
                      <a
                        href={supportWhatsAppUrl(orderRef, `My RC order failed. Vehicle: ${registration}`)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <MessageCircle className="h-4 w-4 mr-2" />
                        Chat with us on WhatsApp
                      </a>
                    </Button>
                    {!isAuthenticated ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button asChild size="sm" variant="outline" className="bg-white">
                          <a href="/signup">Register &amp; get refund in wallet</a>
                        </Button>
                        <Button asChild size="sm" variant="outline" className="bg-white">
                          <a href={refundWhatsAppUrl(orderRef)} target="_blank" rel="noopener noreferrer">
                            Bank refund on WhatsApp
                          </a>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {!rcLoading && (
                  <Button size="sm" variant="outline" onClick={() => setFetchKey((k) => k + 1)}>
                    Try Again
                  </Button>
                )}
              </div>
            )}
            {downloadError && <div className="text-sm text-destructive mt-2">{downloadError}</div>}
            {(rcLoading || apiSteps) && <RcApiProgressChecklist active={rcLoading} steps={apiSteps} className="mt-3" />}
            {rcData && (
              <div className="mt-4 rounded-xl border bg-white p-2 md:p-4 shadow-sm overflow-hidden">
                {format === "mparivahan" ? (
                  <VirtualRcTemplate data={rcData} id="rc-virtual-preview" />
                ) : format === "newstyle" ? (
                  <NewRcStyleTemplate data={rcData} id="rc-newstyle-preview" />
                ) : (
                  <RCDocumentPairPreview data={rcData} frontId="rc-front-preview" backId="rc-back-preview" />
                )}
              </div>
            )}
          </CardContent>
          <CardFooter className="flex flex-col gap-3">
            {virtualOnly && rcData ? (
              <div className="w-full text-xs text-muted-foreground">
                This order is for the Virtual RC (mParivahan) format. Chip Card and New Style are separate RC orders.
              </div>
            ) : null}
            <div className={`grid gap-3 w-full ${virtualOnly ? "md:grid-cols-2" : "md:grid-cols-5"}`}>
              {!virtualOnly ? (
              <>
              <Button
                size="lg"
                onClick={handleDownloadImage}
                disabled={downloading || !rcData}
                className={format === "card" ? "bg-blue-600 hover:bg-blue-700" : "bg-transparent"}
                variant={format === "card" ? "default" : "outline"}
              >
                {downloading && downloadType === "image" ? (
                  "Generating Image..."
                ) : (
                  <>
                    <FileImage className="h-4 w-4 mr-2" />
                    Download PNG
                  </>
                )}
              </Button>
              <Button
                size="lg"
                onClick={handleDownloadPDF}
                disabled={downloading || !rcData}
                className={format === "card" ? "bg-blue-600 hover:bg-blue-700" : "bg-transparent"}
                variant={format === "card" ? "default" : "outline"}
              >
                {downloading && downloadType === "pdf" ? (
                  "Generating PDF..."
                ) : (
                  <>
                    <FileText className="h-4 w-4 mr-2" />
                    Download as PDF
                  </>
                )}
              </Button>
              </>
              ) : null}
              <Button
                size="lg"
                variant={format === "mparivahan" ? "default" : "outline"}
                className={format === "mparivahan" ? "relative mp-glow" : "relative bg-transparent mp-glow"}
                onClick={handleDownloadMparivahan}
                disabled={downloading || !rcData}
              >
                {downloading && downloadType === "mparivahan" ? (
                  "Generating..."
                ) : (
                  <>
                    <Smartphone className="h-4 w-4 mr-2" />
                    mParivahan
                  </>
                )}
                <NewBadge />
              </Button>
              {!virtualOnly ? (
              <Button
                size="lg"
                variant={format === "newstyle" ? "default" : "outline"}
                className="relative bg-transparent"
                onClick={handleDownloadNewStyle}
                disabled={downloading || !rcData}
              >
                {downloading && downloadType === "newstyle" ? (
                  "Generating..."
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-2" />
                    New RC Style
                  </>
                )}
                <NewBadge />
              </Button>
              ) : null}
              <Button
                size="lg"
                variant="outline"
                className="bg-transparent"
                onClick={() => router.push(isAuthenticated ? "/dashboard" : "/")}
              >
                <Home className="h-4 w-4 mr-2" />
                {isAuthenticated ? "Back to Dashboard" : "Back to Home"}
              </Button>
            </div>
          </CardFooter>
        </Card>

        {rcData && (
          // Off-screen render of the mParivahan Virtual RC, read by handleDownloadMparivahan.
          <div aria-hidden="true" className="fixed pointer-events-none" style={{ left: "0px", top: "0px", zIndex: -1, visibility: "hidden" }}>
            <VirtualRcTemplate data={rcData} id="rc-virtual-capture" />
          </div>
        )}

        {rcData && (
          // Off-screen render of the New RC Style, read by handleDownloadNewStyle.
          <div aria-hidden="true" className="fixed pointer-events-none" style={{ left: "0px", top: "0px", zIndex: -1, visibility: "hidden" }}>
            <NewRcStyleTemplate data={rcData} id="rc-newstyle-capture" />
          </div>
        )}

        {rcData && (
          <div
            aria-hidden="true"
            className="fixed pointer-events-none"
            style={{ left: "0px", top: "0px", zIndex: -1, width: "1px", height: "1px", overflow: "visible" }}
          >
            <div id="rc-combined-capture" className="inline-flex bg-white">
              <RCDocumentTemplate data={rcData} side="front" id="rc-front-capture" />
              <RCDocumentTemplate data={rcData} side="back" id="rc-back-capture" />
            </div>
          </div>
        )}

      </div>
    </div>
  )
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <PaymentSuccessContent />
    </Suspense>
  )
}

"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, Copy, FileClock, FileImage, FileText, Gift, IdCard, LogOut, MessageCircle, Plus, Radio, Search, ShieldCheck, Smartphone, Sparkles, Wallet, WalletCards, Zap } from "lucide-react"


import { useAuth } from "@/lib/auth-context"
import { formatInr } from "@/lib/format"
import {
  REGISTERED_PAN_DETAILS_PRICE_INR,
  REGISTERED_RC_DOWNLOAD_PRICE_INR,
  REGISTERED_VIRTUAL_RC_PRICE_INR,
  REGISTERED_RC_OWNER_HISTORY_PRICE_INR,
  REGISTERED_RC_TO_MOBILE_PRICE_INR,
  REFERRAL_REWARD_INR,
  REFERRAL_SIGNUP_BONUS_INR,
  INSURANCE_CHECK_PRICE_INR,
  INSURANCE_PURCHASE_BONUS_INR,
} from "@/lib/pricing"
import { cn } from "@/lib/utils"
import { canvasToPdfImage, getClientPdfSettings } from "@/lib/pdf-client"
import dynamic from "next/dynamic"

const RCDocumentTemplate = dynamic(
  () => import("@/components/rc-document-template").then((mod) => mod.RCDocumentTemplate),
  { ssr: false },
)
const RCDocumentPairPreview = dynamic(
  () => import("@/components/rc-document-pair").then((mod) => mod.RCDocumentPairPreview),
  { ssr: false },
)
const VirtualRcTemplate = dynamic(() => import("@/components/virtual-rc"), { ssr: false })
import { downloadVirtualRcPng } from "@/lib/download-virtual-rc"
import { NewBadge } from "@/components/new-badge"
import { FastagResultTable } from "@/components/fastag-result-table"
import { InsuranceCheckPanel } from "@/components/insurance-check-panel"
import { RcApiProgressChecklist, type RcApiStepStatus } from "@/components/rc-api-progress-checklist"
import ServiceCatalog from "@/components/service-catalog"
import ReferralBanner, { referralShareText } from "@/components/referral-banner"
import GuestRefundClaim from "@/components/guest-refund-claim"
import ReferralMarquee from "@/components/referral-marquee"
import { RcFormatPicker, type RcFormat } from "@/components/rc-format-picker"
const NewRcStyleTemplate = dynamic(() => import("@/components/rc-new-style"), { ssr: false })
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

function normalizeRegistration(value: string) {
  return value.toUpperCase().replace(/\s/g, "")
}

const PDF_COMBINED_WIDTH_MM = 320

type DashboardServiceId = "rc_download" | "pan_details" | "rc_to_mobile" | "rc_owner_history" | "fastag_status" | "insurance_check"

// Insurance Check launched 2026-11-19.
const INSURANCE_CHECK_NEW_UNTIL = "2027-01-18"

// FASTag Status Check launched 2026-09-26; the "New" badge retires itself after 60 days.
const FASTAG_STATUS_NEW_UNTIL = "2026-11-25"

export default function DashboardPage() {
  const router = useRouter()
  const { user, isAuthenticated, logout, refreshUser } = useAuth()
  const waDigits = (process.env.NEXT_PUBLIC_HELPDESK_WHATSAPP_NUMBER || "9344759416").replace(/[^0-9]/g, "")
  const waNumber = waDigits.length === 10 ? `91${waDigits}` : waDigits
  const waText = process.env.NEXT_PUBLIC_HELPDESK_WHATSAPP_TEXT || "Hi, I need help with RC Download."
  const waUrl = waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(waText)}` : "/helpdesk"
  const [walletOpen, setWalletOpen] = useState(false)
  const [activeService, setActiveService] = useState<DashboardServiceId>("rc_download")
  const [mobileOpenServiceId, setMobileOpenServiceId] = useState<DashboardServiceId | null>("rc_download")
  const servicePanelRef = useRef<HTMLDivElement | null>(null)
  const [downloadRegistration, setDownloadRegistration] = useState("")
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [fetchingRc, setFetchingRc] = useState(false)
  const [downloadError, setDownloadError] = useState("")
  const [apiSteps, setApiSteps] = useState<RcApiStepStatus[] | null>(null)
  const [rcData, setRcData] = useState<any | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadType, setDownloadType] = useState<"png" | "pdf" | "mparivahan" | "newstyle" | null>(null)
  const [dashboardFormat, setDashboardFormat] = useState<RcFormat | null>(null)
  // Set when the wallet paid the cheaper Virtual RC price: only the mParivahan download is offered.
  const [virtualOnly, setVirtualOnly] = useState(false)
  const autoDownloadedRef = useRef(false)
  const [downloadFileError, setDownloadFileError] = useState("")
  // --- sessionStorage cache helpers (persist across SPA navigation, clear on refresh) ---
  const isRefresh = useRef(true)
  useEffect(() => {
    // On a real page refresh, window.__dashboardVisited won't exist yet
    // On SPA navigation back, it will already be set
    if (!(window as any).__dashboardVisited) {
      // First mount after refresh — clear cached data
      sessionStorage.removeItem("dash_panData")
      sessionStorage.removeItem("dash_panFetched")
      sessionStorage.removeItem("dash_rcToMobileData")
      sessionStorage.removeItem("dash_rcToMobileFetchedReg")
      sessionStorage.removeItem("dash_ownerHistoryData")
      sessionStorage.removeItem("dash_ownerHistoryFetchedReg")
      ;(window as any).__dashboardVisited = true
      isRefresh.current = true
    } else {
      isRefresh.current = false
    }
  }, [])

  const readCache = useCallback((key: string) => {
    if (isRefresh.current) return null
    try {
      const v = sessionStorage.getItem(key)
      return v ? JSON.parse(v) : null
    } catch { return null }
  }, [])

  const writeCache = useCallback((key: string, value: any) => {
    try {
      if (value == null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }, [])

  const [panLookup, setPanLookup] = useState("")
  const [panLoading, setPanLoading] = useState(false)
  const [panError, setPanError] = useState("")
  const [panData, setPanData] = useState<any | null>(null)
  const [panFetched, setPanFetched] = useState("")
  const [rcToMobileLookup, setRcToMobileLookup] = useState("")
  const [ownerHistoryLookup, setOwnerHistoryLookup] = useState("")
  const [rcToMobileLoading, setRcToMobileLoading] = useState(false)
  const [rcToMobileError, setRcToMobileError] = useState("")
  const [rcToMobileData, setRcToMobileData] = useState<any | null>(null)
  const [rcToMobileFetchedReg, setRcToMobileFetchedReg] = useState("")
  const [ownerHistoryLoading, setOwnerHistoryLoading] = useState(false)
  const [ownerHistoryError, setOwnerHistoryError] = useState("")
  const [ownerHistoryData, setOwnerHistoryData] = useState<any | null>(null)
  const [ownerHistoryFetchedReg, setOwnerHistoryFetchedReg] = useState("")
  const [fastagLookup, setFastagLookup] = useState("")
  const [fastagLoading, setFastagLoading] = useState(false)
  const [fastagError, setFastagError] = useState("")
  const [fastagData, setFastagData] = useState<any | null>(null)
  const [fastagFetchedReg, setFastagFetchedReg] = useState("")

  const [referralStats, setReferralStats] = useState<{
    referralCode: string | null
    totalReferrals: number
    totalEarned: number
    referralLink: string | null
  } | null>(null)
  const [referralCopied, setReferralCopied] = useState(false)

  // Restore cached data on SPA navigation (not on refresh)
  useEffect(() => {
    if (isRefresh.current) return
    const cachedPan = readCache("dash_panData")
    if (cachedPan) { setPanData(cachedPan); setPanFetched(readCache("dash_panFetched") || "") }
    const cachedRcMobile = readCache("dash_rcToMobileData")
    if (cachedRcMobile) { setRcToMobileData(cachedRcMobile); setRcToMobileFetchedReg(readCache("dash_rcToMobileFetchedReg") || "") }
    const cachedOwner = readCache("dash_ownerHistoryData")
    if (cachedOwner) { setOwnerHistoryData(cachedOwner); setOwnerHistoryFetchedReg(readCache("dash_ownerHistoryFetchedReg") || "") }
    const cachedFastag = readCache("dash_fastagData")
    if (cachedFastag) { setFastagData(cachedFastag); setFastagFetchedReg(readCache("dash_fastagFetchedReg") || "") }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    fetch("/api/referral/info")
      .then((r) => r.json())
      .then((d) => { if (d?.ok) setReferralStats(d) })
      .catch(() => {})
  }, [])

  const eventSourceRef = useRef<EventSource | null>(null)
  const isAdmin = user?.role === "admin"

  const resetDownloadCard = () => {
    setRcData(null)
    setApiSteps(null)
    setDownloadError("")
    setDownloadFileError("")
    setAcceptedTerms(false)
    setDownloadRegistration("")
    setFetchingRc(false)
    setDownloading(false)
    setDownloadType(null)
    setDashboardFormat(null)
    setVirtualOnly(false)
    autoDownloadedRef.current = false
  }

  const resetOwnerHistoryCard = () => {
    setOwnerHistoryLookup("")
    setOwnerHistoryError("")
    setOwnerHistoryData(null)
    setOwnerHistoryFetchedReg("")
    setOwnerHistoryLoading(false)
    writeCache("dash_ownerHistoryData", null)
    writeCache("dash_ownerHistoryFetchedReg", null)
  }

  const resetFastagCard = () => {
    setFastagLookup("")
    setFastagError("")
    setFastagData(null)
    setFastagFetchedReg("")
    setFastagLoading(false)
    writeCache("dash_fastagData", null)
    writeCache("dash_fastagFetchedReg", null)
  }

  const resetPanCard = () => {
    setPanLookup("")
    setPanError("")
    setPanData(null)
    setPanFetched("")
    setPanLoading(false)
    writeCache("dash_panData", null)
    writeCache("dash_panFetched", null)
  }

  const resetRcToMobileCard = () => {
    setRcToMobileLookup("")
    setRcToMobileError("")
    setRcToMobileData(null)
    setRcToMobileFetchedReg("")
    setRcToMobileLoading(false)
    writeCache("dash_rcToMobileData", null)
    writeCache("dash_rcToMobileFetchedReg", null)
  }

  const fetchRcToMobile = async () => {
    const reg = normalizeRegistration(rcToMobileLookup)
    if (!reg || rcToMobileLoading) return
    setRcToMobileError("")
    setRcToMobileData(null)
    setRcToMobileLoading(true)

    try {
      const res = await fetch(`/api/rc/to-mobile?registrationNumber=${encodeURIComponent(reg)}`, { method: "GET" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "RC-to-mobile lookup failed")
      }
      const mData = json?.data ?? null
      setRcToMobileData(mData)
      setRcToMobileFetchedReg(reg)
      setRcToMobileLookup(reg)
      writeCache("dash_rcToMobileData", mData)
      writeCache("dash_rcToMobileFetchedReg", reg)
      void refreshUser().catch(() => { })
    } catch (e: any) {
      setRcToMobileError(e?.message || "RC-to-mobile lookup failed")
    } finally {
      setRcToMobileLoading(false)
    }
  }

  const fetchPanDetails = async () => {
    const pan = normalizeRegistration(panLookup)
    if (!pan || panLoading) return
    setPanError("")
    setPanData(null)
    setPanLoading(true)

    try {
      const res = await fetch(`/api/pan/details?panNumber=${encodeURIComponent(pan)}`, { method: "GET" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "PAN lookup failed")
      }
      const pData = json?.data ?? null
      setPanData(pData)
      setPanFetched(pan)
      setPanLookup(pan)
      writeCache("dash_panData", pData)
      writeCache("dash_panFetched", pan)
      void refreshUser().catch(() => { })
    } catch (e: any) {
      setPanError(e?.message || "PAN lookup failed")
    } finally {
      setPanLoading(false)
    }
  }

  const fetchOwnerHistory = async () => {
    const reg = normalizeRegistration(ownerHistoryLookup)
    if (!reg || ownerHistoryLoading) return
    setOwnerHistoryError("")
    setOwnerHistoryData(null)
    setOwnerHistoryLoading(true)

    try {
      const res = await fetch(`/api/rc/owner-history?registrationNumber=${encodeURIComponent(reg)}`, { method: "GET" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Owner history lookup failed")
      }
      const oData = json?.data ?? null
      setOwnerHistoryData(oData)
      setOwnerHistoryFetchedReg(reg)
      setOwnerHistoryLookup(reg)
      writeCache("dash_ownerHistoryData", oData)
      writeCache("dash_ownerHistoryFetchedReg", reg)
      void refreshUser().catch(() => { })
    } catch (e: any) {
      setOwnerHistoryError(e?.message || "Owner history lookup failed")
    } finally {
      setOwnerHistoryLoading(false)
    }
  }


  const fetchFastagStatus = async () => {
    const reg = normalizeRegistration(fastagLookup)
    if (!reg || fastagLoading) return
    setFastagError("")
    setFastagData(null)
    setFastagLoading(true)

    try {
      const res = await fetch(`/api/fastag/status?registrationNumber=${encodeURIComponent(reg)}`, { method: "GET" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "FASTag status lookup failed")
      }
      const fData = json?.data ?? null
      setFastagData(fData)
      setFastagFetchedReg(reg)
      setFastagLookup(reg)
      writeCache("dash_fastagData", fData)
      writeCache("dash_fastagFetchedReg", reg)
    } catch (e: any) {
      setFastagError(e?.message || "FASTag status lookup failed")
    } finally {
      setFastagLoading(false)
    }
  }


  useEffect(() => {
    if (!isAuthenticated) {
      router.replace("/login")
      return
    }

    if (isAdmin) {
      router.replace("/admin/dashboard")
    }
  }, [isAuthenticated, isAdmin, router])

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close()
      eventSourceRef.current = null
    }
  }, [])

  // Deliver the format the user actually chose on the dashboard without an extra click.
  useEffect(() => {
    if (!rcData || autoDownloadedRef.current) return
    autoDownloadedRef.current = true
    if (dashboardFormat === "mparivahan") void handleDownloadMparivahan()
    else if (dashboardFormat === "newstyle") void handleDownloadNewStyle()
    else void handleDownloadPng()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rcData])


  if (!isAuthenticated || !user || isAdmin) return null

  const handleLogout = () => {
    void logout().catch(() => { })
    router.push("/")
  }

  const captureCombinedCanvas = async (scale = 2) => {
    const element = document.getElementById("rc-dashboard-capture")
    if (!element) throw new Error("RC capture element not found")
    setDownloadFileError("")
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
      const html2canvas = (await import("html2canvas")).default
      return await html2canvas(element, {
        scale,
        backgroundColor: "#ffffff",
        useCORS: true,
        scrollX: 0,
        scrollY: 0,
        onclone: (doc) => {
          const capture = doc.getElementById("rc-dashboard-capture") as HTMLElement | null
          const wrapper = capture?.parentElement as HTMLElement | null
          if (wrapper) {
            wrapper.style.visibility = "visible"
            wrapper.style.position = "fixed"
            wrapper.style.left = "0"
            wrapper.style.top = "0"
          }
          if (capture) {
            capture.style.visibility = "visible"
          }
        },
      })
    } finally {
      root.setAttribute("style", originalRootStyle)
      body.setAttribute("style", originalBodyStyle)
    }
  }

  const handleDownloadPng = async () => {
    if (!rcData || downloading) return
    setDownloading(true)
    setDownloadType("png")

    try {
      const canvas = await captureCombinedCanvas()
      const link = document.createElement("a")
      link.download = `RC_${normalizeRegistration(String(rcData?.registrationNumber || downloadRegistration || "Combined"))}_Combined.png`
      link.href = canvas.toDataURL("image/png")
      document.body.appendChild(link)
      link.click()
      link.remove()
    } catch (error) {
      setDownloadFileError(error instanceof Error ? error.message : "Failed to generate image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  const handleDownloadPdf = async () => {
    if (!rcData || downloading) return
    setDownloading(true)
    setDownloadType("pdf")

    try {
      const settings = getClientPdfSettings()
      const canvas = await captureCombinedCanvas(settings.captureScale)
      const { dataUrl, jsPdfFormat } = canvasToPdfImage(canvas, settings)
      const pdfHeightMm = Math.round((PDF_COMBINED_WIDTH_MM * canvas.height) / canvas.width * 10) / 10

      const jsPDF = (await import("jspdf")).default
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
      pdf.save(`RC_${normalizeRegistration(String(rcData?.registrationNumber || downloadRegistration || "Document"))}.pdf`)
    } catch (error) {
      setDownloadFileError(error instanceof Error ? error.message : "Failed to generate PDF")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  // mParivahan button: renders the Virtual RC off-screen and saves it straight away as a PNG.
  const handleDownloadMparivahan = async () => {
    if (!rcData || downloading) return
    setDownloading(true)
    setDownloadType("mparivahan")
    setDownloadFileError("")

    try {
      const reg = normalizeRegistration(String(rcData?.registrationNumber || downloadRegistration || "RC"))
      await downloadVirtualRcPng("rc-virtual-capture-dashboard", `RC_${reg}_mParivahan.png`)
    } catch (error) {
      setDownloadFileError(error instanceof Error ? error.message : "Failed to generate mParivahan image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  // New RC Style button: same canvas-ready contract as the mParivahan template.
  const handleDownloadNewStyle = async () => {
    if (!rcData || downloading) return
    setDownloading(true)
    setDownloadType("newstyle")
    setDownloadFileError("")

    try {
      const reg = normalizeRegistration(String(rcData?.registrationNumber || downloadRegistration || "RC"))
      await downloadVirtualRcPng("rc-newstyle-capture-dashboard", `RC_${reg}_NewStyle.png`)
    } catch (error) {
      setDownloadFileError(error instanceof Error ? error.message : "Failed to generate image")
    }

    setDownloading(false)
    setDownloadType(null)
  }

  const captureElementCanvas = async (elementId: string, scale = 2) => {
    const element = document.getElementById(elementId)
    if (!element) throw new Error("RC capture element not found")
    setDownloadFileError("")
    await document.fonts?.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const images = Array.from(element.querySelectorAll("img"))
    await Promise.race([
      Promise.all(
        images.map(
          (img) =>
            new Promise<void>((resolve) => {
              if ((img as HTMLImageElement).complete) return resolve()
              img.addEventListener("load", () => resolve(), { once: true })
              img.addEventListener("error", () => resolve(), { once: true })
            }),
        ),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ])

    const root = document.documentElement
    const body = document.body
    const originalRootStyle = root.getAttribute("style") || ""
    const originalBodyStyle = body.getAttribute("style") || ""

    root.style.setProperty("--background", "#ffffff")
    body.style.backgroundColor = "#ffffff"
    try {
      const html2canvas = (await import("html2canvas")).default
      return await html2canvas(element, { scale, backgroundColor: "#ffffff", useCORS: true, scrollX: 0, scrollY: 0 })
    } finally {
      root.setAttribute("style", originalRootStyle)
      body.setAttribute("style", originalBodyStyle)
    }
  }

  const startDownloadFlow = () => {
    const reg = normalizeRegistration(downloadRegistration)
    if (!reg || !acceptedTerms) return

    setDownloadRegistration(reg)
    setDownloadError("")
    setDownloadFileError("")
    setRcData(null)
    setVirtualOnly(false)
    setApiSteps(["active", "pending"])
    setFetchingRc(true)

    eventSourceRef.current?.close()
    const formatQs = dashboardFormat ? `&format=${encodeURIComponent(dashboardFormat)}` : ""
    const source = new EventSource(`/api/rc/lookup/stream?registrationNumber=${encodeURIComponent(reg)}&fresh=1${formatQs}`)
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
      source.close()
      setFetchingRc(false)

      if (!payload?.data) {
        setDownloadError(payload?.paymentRequired ? "Payment required to view RC." : "Lookup failed")
        return
      }

      if (payload.virtualOnly === true) {
        setVirtualOnly(true)
        setDashboardFormat("mparivahan")
      }
      setRcData(payload.data)
      void refreshUser().catch(() => { })
    })

    source.addEventListener("not_found", (event) => {
      const payload = JSON.parse((event as MessageEvent).data || "{}")
      setDownloadError(payload?.error || "Registration number not found")
      setFetchingRc(false)
      source.close()
    })

    source.addEventListener("server_error", (event) => {
      const payload = JSON.parse((event as MessageEvent).data || "{}")
      setDownloadError(payload?.error || "Lookup failed")
      setFetchingRc(false)
      source.close()
    })

    source.onerror = () => {
      setDownloadError("Lookup failed")
      setFetchingRc(false)
      source.close()
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-blue-50/30 to-background">
      <header className="border-b bg-white shadow-sm sticky top-0 z-50">
        <ReferralMarquee />
        <div className="container mx-auto px-3 sm:px-4 py-2.5 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3 cursor-pointer" onClick={() => router.push("/dashboard")}>
            <div className="shrink-0 p-1.5 sm:p-2 bg-primary rounded-lg">
              <FileText className="h-4 w-4 sm:h-5 sm:w-5 text-primary-foreground" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm sm:text-lg font-bold text-foreground">VehicleRCDownload.com</div>
              <div className="truncate text-[11px] sm:text-xs text-muted-foreground">Docx Solutions</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            <Dialog open={walletOpen} onOpenChange={setWalletOpen}>
              <DialogTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 sm:gap-2 rounded-md border bg-white/80 px-2 sm:px-3 py-1.5 sm:py-2 text-sm hover:bg-muted/40 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label="Wallet"
                >
                  <span className="relative">
                    <Wallet className="h-4 w-4" />
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Plus className="h-3 w-3" />
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums sm:hidden">
                    {formatInr(Math.floor(user.walletBalance), { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </span>
                  <span className="hidden sm:inline font-semibold tabular-nums">
                    {formatInr(user.walletBalance, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Wallet</DialogTitle>
                  <DialogDescription>Balance and quick actions</DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="rounded-lg border p-4 bg-muted/20">
                    <div className="text-sm text-muted-foreground">Available balance</div>
                    <div className="text-3xl font-bold tabular-nums">
                      {formatInr(user.walletBalance, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="mt-2 text-sm text-muted-foreground">
                      RC downloads at{" "}
                      <span className="font-semibold text-foreground">
                        {formatInr(REGISTERED_RC_DOWNLOAD_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}{" "}
                        each
                      </span>{" "}
                      (Virtual RC {formatInr(REGISTERED_VIRTUAL_RC_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })})
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Downloads available:{" "}
                      <span className="font-semibold text-foreground">
                        {Math.floor(user.walletBalance / REGISTERED_RC_DOWNLOAD_PRICE_INR)}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <Button onClick={() => router.push("/wallet/recharge")} className="w-full justify-start">
                      <Plus className="h-4 w-4 mr-2" />
                      Add Money
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => router.push("/transactions?type=recharge")}
                      className="w-full justify-start"
                    >
                      <WalletCards className="h-4 w-4 mr-2" />
                      Wallet Transactions
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => router.push("/transactions?type=download")}
                      className="w-full justify-start"
                    >
                      <FileClock className="h-4 w-4 mr-2" />
                      Downloaded History
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <div className="text-sm hidden sm:block">
              <span className="text-muted-foreground">Welcome, </span>
              <span className="font-semibold">{user.name}</span>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout} aria-label="Logout" className="px-2 sm:px-3">
              <LogOut className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-3 sm:px-4 py-6 sm:py-8">
        <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8">
          <div>
            <h1 className="text-2xl sm:text-4xl font-bold mb-2">Dashboard</h1>
            <p className="text-sm sm:text-lg text-muted-foreground">Manage your wallet and download RC documents</p>
          </div>

          <GuestRefundClaim />

          <ReferralBanner />

          <div className="lg:hidden">
            <ServiceCatalog
              rcRegistration={downloadRegistration}
              onRcRegistrationChange={setDownloadRegistration}
              onRcPay={startDownloadFlow}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="order-1 lg:order-1 border-primary/20 shadow-md hidden lg:block">
              <CardHeader>
                <CardTitle className="text-xl sm:text-2xl">Services</CardTitle>
                <CardDescription>Select a service to continue</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  {
                    id: "rc_download" as const,
                    title: "RC Download",
                    subtitle: `${formatInr(REGISTERED_RC_DOWNLOAD_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} via wallet`,
                    icon: Zap,
                    iconClassName: "bg-blue-50 text-primary",
                  },
                  {
                    id: "pan_details" as const,
                    title: "PAN Details",
                    subtitle: `${formatInr(REGISTERED_PAN_DETAILS_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} via wallet`,
                    icon: IdCard,
                    iconClassName: "bg-emerald-50 text-emerald-700",
                  },
                  {
                    id: "rc_to_mobile" as const,
                    title: "RC to Mobile Number",
                    subtitle: `${formatInr(REGISTERED_RC_TO_MOBILE_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} via wallet`,
                    icon: Smartphone,
                    iconClassName: "bg-emerald-50 text-emerald-700",
                  },
                  {
                    id: "rc_owner_history" as const,
                    title: "RC Owner History",
                    subtitle: `${formatInr(REGISTERED_RC_OWNER_HISTORY_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} via wallet`,
                    icon: FileClock,
                    iconClassName: "bg-purple-50 text-purple-700",
                  },
                  {
                    id: "fastag_status" as const,
                    title: "FASTag Status Check",
                    subtitle: "Free",
                    icon: Radio,
                    iconClassName: "bg-orange-50 text-orange-700",
                  },
                  {
                    id: "insurance_check" as const,
                    title: "Insurance Check & Quote",
                    subtitle: `₹${INSURANCE_CHECK_PRICE_INR} via wallet · ₹${INSURANCE_PURCHASE_BONUS_INR} cashback`,
                    icon: ShieldCheck,
                    iconClassName: "bg-teal-50 text-teal-700",
                  },
                ].map((service) => {
                  const Icon = service.icon
                  const active = activeService === service.id

                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => {
                        if (service.id === activeService) return
                        setActiveService(service.id)
                        resetDownloadCard()
                        resetPanCard()
                        resetRcToMobileCard()
                        resetOwnerHistoryCard()
                        resetFastagCard()
                      }}
                      className={cn(
                        "w-full rounded-lg border p-3 text-left transition hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active ? "border-primary/60 bg-blue-50/30" : "border-border bg-white",
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className={cn("relative p-2 rounded-lg shrink-0", service.iconClassName)}>
                          <Icon className="h-5 w-5" />
                          {service.id === "fastag_status" ? <NewBadge until={FASTAG_STATUS_NEW_UNTIL} /> : null}
                          {service.id === "insurance_check" ? <NewBadge until={INSURANCE_CHECK_NEW_UNTIL} /> : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold leading-tight break-words whitespace-normal">{service.title}</div>
                          <div className="text-xs text-muted-foreground break-words whitespace-normal">{service.subtitle}</div>
                        </div>
                      </div>
                    </button>
                  )
                })}

                <div className="pt-3">
                  <Button asChild className="w-full justify-start h-11 sm:h-12 text-sm sm:text-base" size="lg">
                    <a href={waUrl} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="h-5 w-5 mr-3" />
                      Helpdesk (WhatsApp)
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div
              ref={servicePanelRef}
              className="hidden lg:block lg:col-span-2 order-2 lg:order-2"
            >
              {activeService === "rc_download" ? (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-xl">Download RC</CardTitle>
                    <CardDescription>Fetch RC details and download instantly</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {downloadError ? <div className="text-sm text-destructive">{downloadError}</div> : null}

                    {rcData ? (
                      <div className="space-y-3">
                        <div className="rounded-xl border bg-white p-3">
                          <div className="w-full overflow-hidden">
                            {dashboardFormat === "mparivahan" ? (
                              <VirtualRcTemplate data={rcData} id="rc-virtual-preview-dashboard" />
                            ) : dashboardFormat === "newstyle" ? (
                              <NewRcStyleTemplate data={rcData} id="rc-newstyle-preview-dashboard" />
                            ) : (
                              <RCDocumentPairPreview data={rcData} />
                            )}
                          </div>
                        </div>

                        {downloadFileError ? <div className="text-sm text-destructive">{downloadFileError}</div> : null}

                        {virtualOnly ? (
                          <div className="text-xs text-muted-foreground">
                            Virtual RC order: only the mParivahan download is included. Chip Card and New Style are separate orders.
                          </div>
                        ) : null}
                        <div className={`grid gap-3 ${virtualOnly ? "sm:grid-cols-2" : "sm:grid-cols-5"}`}>
                          {!virtualOnly ? (
                          <>
                          <Button
                            type="button"
                            size="lg"
                            variant={dashboardFormat === "card" ? "default" : "outline"}
                            className={dashboardFormat === "card" ? "" : "bg-transparent"}
                            onClick={handleDownloadPng}
                            disabled={downloading}
                          >
                            <FileImage className="h-5 w-5 mr-2" />
                            {downloading && downloadType === "png" ? "Generating..." : "Download PNG"}
                          </Button>
                          <Button
                            type="button"
                            size="lg"
                            variant={dashboardFormat === "card" ? "default" : "outline"}
                            className={dashboardFormat === "card" ? "" : "bg-transparent"}
                            onClick={handleDownloadPdf}
                            disabled={downloading}
                          >
                            <FileText className="h-5 w-5 mr-2" />
                            {downloading && downloadType === "pdf" ? "Generating..." : "Download PDF"}
                          </Button>
                          </>
                          ) : null}
                          <Button
                            type="button"
                            variant={dashboardFormat === "mparivahan" ? "default" : "outline"}
                            className={dashboardFormat === "mparivahan" ? "relative mp-glow" : "relative bg-transparent mp-glow"}
                            size="lg"
                            onClick={handleDownloadMparivahan}
                            disabled={downloading}
                          >
                            <Smartphone className="h-5 w-5 mr-2" />
                            {downloading && downloadType === "mparivahan" ? "Generating..." : "mParivahan"}
                            <NewBadge />
                          </Button>
                          {!virtualOnly ? (
                          <Button
                            type="button"
                            variant={dashboardFormat === "newstyle" ? "default" : "outline"}
                            className="relative bg-transparent"
                            size="lg"
                            onClick={handleDownloadNewStyle}
                            disabled={downloading}
                          >
                            <Sparkles className="h-5 w-5 mr-2" />
                            {downloading && downloadType === "newstyle" ? "Generating..." : "New RC Style"}
                            <NewBadge />
                          </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            className="bg-transparent"
                            size="lg"
                            onClick={resetDownloadCard}
                            disabled={downloading}
                          >
                            New Search
                          </Button>
                        </div>

                        {/* Off-screen render of the mParivahan Virtual RC, read by handleDownloadMparivahan. */}
                        <div aria-hidden="true" className="pointer-events-none" style={{ position: "fixed", left: 0, top: 0, visibility: "hidden" }}>
                          <VirtualRcTemplate data={rcData} id="rc-virtual-capture-dashboard" />
                        </div>

                        {/* Off-screen render of the New RC Style, read by handleDownloadNewStyle. */}
                        <div aria-hidden="true" className="pointer-events-none" style={{ position: "fixed", left: 0, top: 0, visibility: "hidden" }}>
                          <NewRcStyleTemplate data={rcData} id="rc-newstyle-capture-dashboard" />
                        </div>

                        <div aria-hidden="true" className="pointer-events-none" style={{ position: "fixed", left: 0, top: 0, visibility: "hidden" }}>
                          <div id="rc-dashboard-capture" className="inline-flex bg-white">
                            <RCDocumentTemplate data={rcData} side="front" id="rc-front-dashboard-capture" />
                            <RCDocumentTemplate data={rcData} side="back" id="rc-back-dashboard-capture" />
                          </div>
                        </div>

                      </div>
                    ) : (
                      <>
                        <RcFormatPicker
                          registration={downloadRegistration}
                          onRegistrationChange={setDownloadRegistration}
                          format={dashboardFormat}
                          onFormatChange={setDashboardFormat}
                          prices={{
                            card: REGISTERED_RC_DOWNLOAD_PRICE_INR,
                            mparivahan: REGISTERED_VIRTUAL_RC_PRICE_INR,
                            newstyle: REGISTERED_RC_DOWNLOAD_PRICE_INR,
                          }}
                          onSubmit={startDownloadFlow}
                          submitLabel="Fetch RC Details"
                          loading={fetchingRc}
                          disabled={!acceptedTerms}
                        />

                        <div className="rounded-xl border bg-white p-3">
                          <div className="flex items-start gap-3">
                            <Checkbox
                              id="dashboard-terms"
                              checked={acceptedTerms}
                              onCheckedChange={(value) => setAcceptedTerms(value === true)}
                              disabled={fetchingRc}
                            />
                            <div className="space-y-1">
                              <Label htmlFor="dashboard-terms" className="font-normal leading-relaxed">
                                I agree to the Terms & Conditions.
                              </Label>
                              <p className="text-xs text-muted-foreground">This is virtual RC only for references not original.</p>
                              <Link href="/terms" className="text-xs underline text-muted-foreground">
                                View Terms
                              </Link>
                            </div>
                          </div>
                        </div>

                        {(fetchingRc || apiSteps) && <RcApiProgressChecklist active={fetchingRc} steps={apiSteps} />}

                        <div className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                          Wallet users are charged only after a successful RC fetch.
                        </div>
                      </>
                    )}

                  </CardContent>
                </Card>
              ) : activeService === "pan_details" ? (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-xl">PAN Details</CardTitle>
                    <CardDescription>Fetch PAN holder details</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="dashboard-pan" className="text-sm font-medium">
                        PAN Number
                      </Label>
                      <Input
                        id="dashboard-pan"
                        type="text"
                        placeholder="ABCDE1234F"
                        value={panLookup}
                        onChange={(e) => {
                          if (panData) return
                          setPanLookup(e.target.value.toUpperCase())
                        }}
                        className="h-11 text-center font-mono tracking-widest"
                        autoComplete="off"
                        inputMode="text"
                        disabled={panLoading || Boolean(panData)}
                      />
                    </div>

                    {panError ? <div className="text-sm text-destructive">{panError}</div> : null}

                    {panData ? (
                      <Button className="w-full h-11 sm:h-12" size="lg" variant="outline" onClick={resetPanCard}>
                        Clear
                      </Button>
                    ) : (
                      <Button
                        className="w-full h-11 sm:h-12"
                        size="lg"
                        onClick={fetchPanDetails}
                        disabled={!panLookup || panLoading || (Boolean(panFetched) && panFetched === normalizeRegistration(panLookup))}
                      >
                        {panLoading
                          ? "Fetching..."
                          : `Fetch PAN Details (${formatInr(REGISTERED_PAN_DETAILS_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })})`}
                      </Button>
                    )}

                    {panData ? (
                      <div className="rounded-lg border bg-muted/20 p-3">
                        <div className="text-sm font-semibold mb-2">Result</div>
                        {(() => {
                          const root = panData as any
                          const core = root?.data ?? root?.result ?? root?.response ?? root ?? {}
                          const formatValue = (value: unknown): string => {
                            if (value === null || value === undefined) return ""
                            if (typeof value === "string") return value.trim()
                            if (typeof value === "number" || typeof value === "boolean") return String(value)
                            if (Array.isArray(value)) return value.map(formatValue).filter(Boolean).join(", ")
                            if (typeof value === "object") {
                              const obj = value as Record<string, unknown>
                              const addressKeys = [
                                "house",
                                "house_no",
                                "houseNo",
                                "door_no",
                                "doorNo",
                                "building",
                                "street",
                                "locality",
                                "area",
                                "landmark",
                                "city",
                                "district",
                                "state",
                                "pincode",
                                "pin_code",
                                "postal_code",
                                "country",
                              ]
                              const parts = addressKeys.map((k) => formatValue(obj[k])).filter(Boolean)
                              if (parts.length) return parts.join(", ")
                              try {
                                return JSON.stringify(obj)
                              } catch {
                                return ""
                              }
                            }
                            return ""
                          }

                          const deepFindString = (value: unknown, keyMatchers: Array<(key: string) => boolean>): string => {
                            const seen = new Set<unknown>()
                            const walk = (node: unknown): string => {
                              if (!node || typeof node !== "object") return ""
                              if (seen.has(node)) return ""
                              seen.add(node)
                              if (Array.isArray(node)) {
                                for (const item of node) {
                                  const found = walk(item)
                                  if (found) return found
                                }
                                return ""
                              }
                              const obj = node as Record<string, unknown>
                              for (const [key, entry] of Object.entries(obj)) {
                                if (keyMatchers.some((m) => m(key))) {
                                  const val = formatValue(entry)
                                  if (val) return val
                                }
                              }
                              for (const entry of Object.values(obj)) {
                                const found = walk(entry)
                                if (found) return found
                              }
                              return ""
                            }
                            return walk(value)
                          }
                          const formatDate = (value: string) => {
                            const text = (value || "").trim()
                            if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
                              const [yyyy, mm, dd] = text.split("-")
                              return `${dd}-${mm}-${yyyy}`
                            }
                            return text
                          }

                          const nameProvided = ""
                          const pan = formatValue(core?.pan_number ?? core?.panNumber ?? core?.pan ?? panLookup)

                          const firstName = formatValue(core?.first_name ?? core?.firstName)
                          const lastName = formatValue(core?.last_name ?? core?.lastName)
                          const registeredName = formatValue(core?.registered_name ?? core?.registeredName ?? core?.full_name ?? core?.fullName)
                          const panType = formatValue(core?.pan_type ?? core?.panType ?? core?.type)
                          const gender = formatValue(core?.gender)
                          const dob = formatDate(formatValue(core?.date_of_birth ?? core?.dateOfBirth ?? core?.dob))
                          const maskedAadhaar =
                            formatValue(
                              core?.masked_aadhaar ??
                              core?.maskedAadhaar ??
                              core?.masked_aadhaar_number ??
                              core?.maskedAadhaarNumber ??
                              core?.masked_aadhar ??
                              core?.maskedAadhar ??
                              core?.masked_aadhar_number ??
                              core?.maskedAadharNumber ??
                              core?.aadhaar_masked ??
                              core?.aadhaarMasked ??
                              core?.aadhar_masked ??
                              core?.aadharMasked,
                            ) ||
                            deepFindString(core, [
                              (k) => k.toLowerCase().includes("masked_aadhaar"),
                              (k) => k.toLowerCase().includes("masked_aadhar"),
                              (k) => k.toLowerCase().includes("aadhaar") && k.toLowerCase().includes("masked"),
                              (k) => k.toLowerCase().includes("aadhar") && k.toLowerCase().includes("masked"),
                            ])
                          const email = formatValue(core?.email ?? core?.email_id ?? core?.emailId)
                          const mobile = formatValue(core?.mobile_number ?? core?.mobileNumber ?? core?.mobile ?? core?.phone ?? core?.phone_number ?? core?.phoneNumber)

                          const aadhaarLinkRaw = core?.aadhaar_link ?? core?.aadhaarLink ?? core?.aadhaar_linked ?? core?.aadhaarLinked
                          const aadhaarLink =
                            typeof aadhaarLinkRaw === "boolean"
                              ? aadhaarLinkRaw
                                ? "True"
                                : "False"
                              : formatValue(aadhaarLinkRaw)

                          const address = formatValue(core?.address ?? core?.full_address ?? core?.fullAddress)
                          const panRefId = formatValue(
                            core?.pan_ref_id ??
                            core?.panRefId ??
                            core?.reference_id ??
                            core?.referenceId ??
                            core?.verification_id ??
                            core?.verificationId,
                          )
                          const status = formatValue(core?.status ?? core?.pan_status ?? core?.panStatus ?? core?.message_code ?? core?.messageCode)
                          const message = formatValue(core?.message ?? core?.result_message ?? core?.resultMessage ?? core?.remarks)
                          const nameOnCard = formatValue(
                            core?.name_on_pan_card ?? core?.nameOnPanCard ?? core?.name_pan_card ?? core?.namePanCard,
                          )

                          const items: Array<{ label: string; value: string }> = [
                            { label: "Name Pan Card", value: nameOnCard || "-" },
                            { label: "PAN", value: pan || "-" },
                            { label: "First Name", value: firstName || "-" },
                            { label: "Last Name", value: lastName || "-" },
                            { label: "Registered Name", value: registeredName || "-" },
                            { label: "PAN Type", value: panType || "-" },
                            { label: "Gender", value: gender || "-" },
                            { label: "Date of Birth", value: dob || "-" },
                            { label: "Masked Aadhaar", value: maskedAadhaar || "-" },
                            { label: "Email", value: email || "-" },
                            { label: "Mobile number", value: mobile || "-" },
                            { label: "Aadhaar Link", value: aadhaarLink || "-" },
                            { label: "Address", value: address || "-" },
                            { label: "PAN Ref. ID", value: panRefId || "-" },
                            { label: "Status", value: status || "-" },
                            { label: "Message", value: message || "-" },
                          ]

                          return (
                            <div className="grid gap-x-10 gap-y-2 sm:grid-cols-2">
                              {items.map((item) => (
                                <div
                                  key={item.label}
                                  className="flex items-start justify-between gap-6 border-b border-border/60 py-2"
                                >
                                  <div className="text-sm text-muted-foreground shrink-0">{item.label}</div>
                                  <div className="text-sm font-semibold text-right break-words whitespace-normal min-w-0">
                                    {item.value}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ) : activeService === "rc_to_mobile" ? (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-xl">RC to Mobile Number</CardTitle>
                    <CardDescription>Find linked mobile number</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="dashboard-rc-to-mobile" className="text-sm font-medium">
                        Vehicle Registration Number
                      </Label>
                      <Input
                        id="dashboard-rc-to-mobile"
                        type="text"
                        placeholder="MH12AB1234"
                        value={rcToMobileLookup}
                        onChange={(e) => {
                          if (rcToMobileData) return
                          setRcToMobileLookup(e.target.value.toUpperCase())
                        }}
                        className="h-11 text-center font-mono tracking-widest"
                        autoComplete="off"
                        inputMode="text"
                        disabled={rcToMobileLoading || Boolean(rcToMobileData)}
                      />
                    </div>

                    {rcToMobileError ? <div className="text-sm text-destructive">{rcToMobileError}</div> : null}

                    {rcToMobileData ? (
                      <Button className="w-full h-11 sm:h-12" size="lg" variant="outline" onClick={resetRcToMobileCard}>
                        Clear
                      </Button>
                    ) : (
                      <Button
                        className="w-full h-11 sm:h-12"
                        size="lg"
                        onClick={fetchRcToMobile}
                        disabled={!rcToMobileLookup || rcToMobileLoading || (Boolean(rcToMobileFetchedReg) && rcToMobileFetchedReg === normalizeRegistration(rcToMobileLookup))}
                      >
                        {rcToMobileLoading
                          ? "Fetching..."
                          : `Fetch Mobile (${formatInr(REGISTERED_RC_TO_MOBILE_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })})`}
                      </Button>
                    )}

                    {rcToMobileData ? (
                      <div className="rounded-lg border bg-muted/20 p-3">
                        <div className="text-sm font-semibold mb-2">Result</div>
                        {(() => {
                          const root = rcToMobileData as any
                          const core = root?.data ?? root?.result ?? root?.response ?? root ?? {}
                          const rcNumber = String(core?.rc_number ?? core?.rcNumber ?? core?.registration_number ?? core?.registrationNumber ?? rcToMobileLookup ?? "")
                          const mobile =
                            String(
                              core?.mobile_number ??
                              core?.mobileNumber ??
                              core?.mobile ??
                              core?.phone ??
                              core?.phone_number ??
                              core?.phoneNumber ??
                              core?.linked_mobile ??
                              core?.linkedMobile ??
                              "",
                            ) || "-"

                          const items: Array<{ label: string; value: string }> = [
                            { label: "RC Number", value: rcNumber || "-" },
                            { label: "Mobile Number", value: mobile },
                          ]

                          return (
                            <div className="grid gap-3 sm:grid-cols-2">
                              {items.map((item) => (
                                <div key={item.label} className="rounded-md border bg-white p-3">
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    {item.label}
                                  </div>
                                  <div className="mt-1 text-sm font-semibold break-words whitespace-normal">{item.value}</div>
                                </div>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ) : activeService === "rc_owner_history" ? (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-xl">RC Owner History</CardTitle>
                    <CardDescription>Fetch owner transfer & history report</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="dashboard-owner-history" className="text-sm font-medium">
                        Vehicle Registration Number
                      </Label>
                      <Input
                        id="dashboard-owner-history"
                        type="text"
                        placeholder="MH12AB1234"
                        value={ownerHistoryLookup}
                        onChange={(e) => {
                          if (ownerHistoryData) return
                          setOwnerHistoryLookup(e.target.value.toUpperCase())
                        }}
                        className="h-11 text-center font-mono tracking-widest"
                        autoComplete="off"
                        inputMode="text"
                        disabled={ownerHistoryLoading || Boolean(ownerHistoryData)}
                      />
                    </div>

                    {ownerHistoryError ? <div className="text-sm text-destructive">{ownerHistoryError}</div> : null}

                    {ownerHistoryData ? (
                      <Button className="w-full h-11 sm:h-12" size="lg" variant="outline" onClick={resetOwnerHistoryCard}>
                        Clear
                      </Button>
                    ) : (
                      <Button
                        className="w-full h-11 sm:h-12"
                        size="lg"
                        onClick={fetchOwnerHistory}
                        disabled={!ownerHistoryLookup || ownerHistoryLoading || (Boolean(ownerHistoryFetchedReg) && ownerHistoryFetchedReg === normalizeRegistration(ownerHistoryLookup))}
                      >
                        {ownerHistoryLoading
                          ? "Fetching..."
                          : `Fetch Owner History (${formatInr(REGISTERED_RC_OWNER_HISTORY_PRICE_INR, { minimumFractionDigits: 0, maximumFractionDigits: 0 })})`}
                      </Button>
                    )}

                    {ownerHistoryData ? (
                      <div className="rounded-lg border bg-muted/20 p-3">
                        <div className="text-sm font-semibold mb-2">Result</div>
                        {(() => {
                          const root = ownerHistoryData as any
                          const core = root?.data ?? root?.result ?? root?.response ?? root ?? {}
                          const history = Array.isArray(core?.owner_history) ? core.owner_history : []
                          const firstHistory = history[0] ?? {}
                          const rcNumber = String(core?.rc_number ?? core?.rcNumber ?? core?.registration_number ?? core?.registrationNumber ?? "")
                          const currentOwnerName = String(core?.current_owner_name ?? core?.currentOwnerName ?? "")
                          const currentOwnerNumber = String(core?.current_owner_number ?? core?.currentOwnerNumber ?? "")
                          const ownerName = String(firstHistory?.owner_name ?? firstHistory?.ownerName ?? "")
                          const ownerNumber = String(firstHistory?.owner_number ?? firstHistory?.ownerNumber ?? "")

                          const items: Array<{ label: string; value: string }> = [
                            { label: "RC Number", value: rcNumber || "-" },
                            { label: "Current Owner Name", value: currentOwnerName || "-" },
                            { label: "Owner Name", value: ownerName || "-" },
                            { label: "Owner Number", value: ownerNumber || "-" },
                          ]

                          return (
                            <div className="grid gap-3 sm:grid-cols-2">
                              {items.map((item) => (
                                <div key={item.label} className="rounded-md border bg-white p-3">
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    {item.label}
                                  </div>
                                  <div className="mt-1 text-sm font-semibold break-words whitespace-normal">{item.value}</div>
                                </div>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ) : activeService === "insurance_check" ? (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader className="pb-0">
                    <CardTitle className="text-xl">Vehicle Insurance Check &amp; Quote</CardTitle>
                    <CardDescription>
                      Check insurance status for ₹{INSURANCE_CHECK_PRICE_INR} and get a renewal quote with ₹{INSURANCE_PURCHASE_BONUS_INR} wallet cashback
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="px-2 sm:px-2">
                    <InsuranceCheckPanel />
                  </CardContent>
                </Card>
              ) : (
                <Card className="order-2 lg:order-2 shadow-md lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-xl">FASTag Status Check</CardTitle>
                    <CardDescription>Check tag &amp; toll status — free for registered users</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="dashboard-fastag" className="text-sm font-medium">
                        Vehicle Registration Number
                      </Label>
                      <Input
                        id="dashboard-fastag"
                        type="text"
                        placeholder="MH12AB1234"
                        value={fastagLookup}
                        onChange={(e) => {
                          if (fastagData) return
                          setFastagLookup(e.target.value.toUpperCase())
                        }}
                        className="h-11 text-center font-mono tracking-widest"
                        autoComplete="off"
                        inputMode="text"
                        disabled={fastagLoading || Boolean(fastagData)}
                      />
                    </div>

                    {fastagError ? <div className="text-sm text-destructive">{fastagError}</div> : null}

                    {fastagData ? (
                      <Button className="w-full h-11 sm:h-12" size="lg" variant="outline" onClick={resetFastagCard}>
                        Clear
                      </Button>
                    ) : (
                      <Button
                        className="w-full h-11 sm:h-12"
                        size="lg"
                        onClick={fetchFastagStatus}
                        disabled={!fastagLookup || fastagLoading || (Boolean(fastagFetchedReg) && fastagFetchedReg === normalizeRegistration(fastagLookup))}
                      >
                        {fastagLoading ? "Checking..." : "Check FASTag Status (Free)"}
                      </Button>
                    )}

                    {fastagData ? (
                      <div className="space-y-2">
                        <div className="text-sm font-semibold">Result</div>
                        <FastagResultTable rows={Array.isArray(fastagData) ? fastagData : [fastagData]} />
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>

          <Card className="shadow-md">
            <CardHeader>
              <CardTitle className="text-xl sm:text-2xl">How to Use</CardTitle>
              <CardDescription className="text-sm sm:text-base">Follow these simple steps to download your RC documents</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid md:grid-cols-3 gap-6 sm:gap-8">
                <div className="space-y-3">
                  <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary text-primary-foreground font-bold text-lg">
                    1
                  </div>
                  <h3 className="font-bold text-lg">Add Money to Wallet</h3>
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                    Recharge your wallet to pay for downloads (payment integration is being upgraded)
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary text-primary-foreground font-bold text-lg">
                    2
                  </div>
                  <h3 className="font-bold text-lg">Enter Vehicle Details</h3>
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                    Provide your vehicle registration number to fetch RC details from the database
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary text-primary-foreground font-bold text-lg">
                    3
                  </div>
                  <h3 className="font-bold text-lg">Download Instantly</h3>
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                    Get your RC document as a PDF immediately after successful payment
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-md">
            <CardHeader>
              <CardTitle className="text-xl sm:text-2xl flex items-center gap-2">
                <Gift className="h-5 w-5 text-primary" />
                Refer & Earn
              </CardTitle>
              <CardDescription>
                Earn ₹{REFERRAL_REWARD_INR} for every friend who signs up and makes their first recharge. They get ₹
                {REFERRAL_SIGNUP_BONUS_INR} free on signup!
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-lg border bg-muted/20 p-4 text-center">
                  <div className="text-3xl font-bold tabular-nums text-primary">
                    {referralStats?.totalReferrals ?? "—"}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">Friends Referred</div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-4 text-center">
                  <div className="text-3xl font-bold tabular-nums text-primary">
                    {referralStats ? `₹${referralStats.totalEarned}` : "—"}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">Total Earned</div>
                </div>
              </div>

              {referralStats?.referralLink ? (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Your referral link</div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 rounded-md border bg-muted/30 px-3 py-2 text-sm font-mono truncate select-all">
                      {referralStats.referralLink}
                    </div>
                    <button
                      type="button"
                      className="shrink-0 rounded-md border bg-white px-3 py-2 text-sm hover:bg-muted/30 transition flex items-center gap-1"
                      onClick={() => {
                        navigator.clipboard.writeText(referralStats.referralLink!).then(() => {
                          setReferralCopied(true)
                          setTimeout(() => setReferralCopied(false), 2000)
                        }).catch(() => {})
                      }}
                    >
                      <Copy className="h-4 w-4" />
                      {referralCopied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(referralShareText(referralStats.referralLink))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-md bg-green-600 text-white px-4 py-2 text-sm font-medium hover:bg-green-700 transition"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Share on WhatsApp
                  </a>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </main >
    </div >
  )
}

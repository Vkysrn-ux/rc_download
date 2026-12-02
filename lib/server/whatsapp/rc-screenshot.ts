import type { NormalizedRCData } from "@/lib/server/rc-normalize"
import { storeRenderToken } from "./render-store"

// Lazy-load puppeteer so it doesn't slow down cold starts on other routes
async function getPuppeteer() {
  const puppeteer = await import("puppeteer")
  return puppeteer.default
}

// Singleton browser — stays alive between requests
const g = globalThis as any

async function getBrowser() {
  if (g.__rcPuppeteerBrowser?.connected) return g.__rcPuppeteerBrowser

  const puppeteer = await getPuppeteer()
  const isLinux = process.platform === "linux"
  g.__rcPuppeteerBrowser = await puppeteer.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      // --single-process is Linux-only; skip on Windows/Mac
      ...(isLinux ? ["--single-process"] : []),
    ],
  })
  return g.__rcPuppeteerBrowser
}

function getLocalUrl() {
  // Use internal URL so Puppeteer bypasses any external proxy/SSL
  const port = process.env.PORT || "3000"
  return `http://localhost:${port}`
}

/**
 * Renders the mParivahan-style Virtual RC (components/virtual-rc.tsx) and returns the PNG.
 * The component paints onto a canvas and sets data-ready="true" when done; we read the pixels
 * straight from that canvas (1200x3888) rather than screenshotting, so nothing gets rescaled.
 */
export async function renderMparivahanRc(data: NormalizedRCData): Promise<Buffer> {
  const token = storeRenderToken(data)
  const url = `${getLocalUrl()}/whatsapp/rc-render?token=${token}&style=mparivahan`

  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.setViewport({ width: 700, height: 1000 })
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 })
    await page.waitForSelector('#rc-virtual canvas[data-ready="true"]', { timeout: 20000 })

    const dataUrl: string = await page.evaluate(() => {
      const canvas = document.querySelector("#rc-virtual canvas") as HTMLCanvasElement | null
      return canvas ? canvas.toDataURL("image/png") : ""
    })
    if (!dataUrl.startsWith("data:image/png;base64,")) throw new Error("mParivahan canvas was empty")

    const buf = Buffer.from(dataUrl.split(",")[1], "base64")
    console.log(`[rc-screenshot] mParivahan PNG ${(buf.length / 1024).toFixed(0)} KB`)
    return buf
  } finally {
    await page.close().catch(() => {})
  }
}

/**
 * Renders the "New RC Style" smart card (components/rc-new-style.tsx) and returns a JPEG with the
 * front card stacked above the back card, which reads better on a phone than the template's
 * side-by-side layout. Pixels are taken straight from the component's canvas (2x resolution).
 */
export async function renderNewStyleRc(data: NormalizedRCData): Promise<Buffer> {
  const token = storeRenderToken(data)
  const url = `${getLocalUrl()}/whatsapp/rc-render?token=${token}&style=newstyle`

  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.setViewport({ width: 1240, height: 600 })
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 })
    await page.waitForSelector('#rc-newstyle canvas[data-ready="true"]', { timeout: 20000 })

    const dataUrl: string = await page.evaluate(() => {
      const src = document.querySelector("#rc-newstyle canvas") as HTMLCanvasElement | null
      if (!src) return ""
      // Card bounds in template px (1204x526 template; the canvas is drawn at k x that size).
      const k = src.width / 1204
      const front = [72, 52, 598, 386]
      const back = [612, 52, 1138, 386]
      const gap = 16
      const w = (front[2] - front[0]) * k
      const h = (front[3] - front[1]) * k
      const out = document.createElement("canvas")
      out.width = Math.round(w)
      out.height = Math.round(h * 2 + gap * k)
      const ctx = out.getContext("2d")!
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(src, front[0] * k, front[1] * k, w, h, 0, 0, w, h)
      ctx.drawImage(src, back[0] * k, back[1] * k, w, h, 0, h + gap * k, w, h)
      return out.toDataURL("image/jpeg", 0.92)
    })
    if (!dataUrl.startsWith("data:image/jpeg;base64,")) throw new Error("New RC style canvas was empty")

    const buf = Buffer.from(dataUrl.split(",")[1], "base64")
    console.log(`[rc-screenshot] new-style RC JPEG ${(buf.length / 1024).toFixed(0)} KB`)
    return buf
  } finally {
    await page.close().catch(() => {})
  }
}

export async function screenshotRcCard(data: NormalizedRCData): Promise<Buffer> {
  const token = storeRenderToken(data)
  const base = getLocalUrl()
  const url = `${base}/whatsapp/rc-render?token=${token}`

  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // 700px wide fits both 640px cards with 20px padding each side
    await page.setViewport({ width: 700, height: 1000 })

    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 })

    // Wait for RC component to signal it's fully rendered (QR code done)
    await page.waitForSelector("#rc-portrait-ready", { timeout: 15000 }).catch(() => {
      // If timeout, screenshot whatever is rendered
      console.warn("[rc-screenshot] Ready signal not received, screenshotting anyway")
    })

    const container = await page.$("#rc-portrait-container")
    if (!container) throw new Error("RC portrait container not found in page")

    const screenshot = await container.screenshot({ type: "jpeg", quality: 85 })
    const buf = Buffer.from(screenshot)
    console.log(`[rc-screenshot] captured ${(buf.length / 1024).toFixed(0)} KB`)
    return buf
  } finally {
    await page.close().catch(() => {})
  }
}

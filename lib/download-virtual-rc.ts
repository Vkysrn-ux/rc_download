/**
 * Saves the mParivahan-style Virtual RC (components/virtual-rc.tsx) as a PNG.
 *
 * The component paints itself onto a <canvas> and flags it with `data-ready="true"` when done, so we
 * read the pixels straight from that canvas — no html2canvas round-trip, full 1200px-wide output.
 * The element may be rendered off-screen/hidden; it only has to be mounted.
 */
export async function downloadVirtualRcPng(elementId: string, filename: string, timeoutMs = 10000): Promise<void> {
  const started = Date.now()
  let canvas: HTMLCanvasElement | null = null

  // The component is lazy-loaded and draws asynchronously (template image + QR), so poll until ready.
  while (Date.now() - started < timeoutMs) {
    canvas = document.getElementById(elementId)?.querySelector("canvas") ?? null
    if (canvas && canvas.dataset.ready === "true") break
    canvas = null
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (!canvas) throw new Error("The mParivahan image is still loading. Please try again in a moment.")

  const blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("Failed to generate the mParivahan image")

  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

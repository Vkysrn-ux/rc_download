import { ImageResponse } from "next/og"
import { REFERRAL_REWARD_INR, REGISTERED_VIRTUAL_RC_PRICE_INR } from "@/lib/pricing"

export const alt = "VehicleRCDownload.com — Download your vehicle RC online instantly"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// The bundled OG font has no ₹ glyph, so prices are written as "Rs".
/** Share preview shown on WhatsApp, Facebook, X and in Google results. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #0b3d91 0%, #0b61d6 60%, #1e88e5 100%)",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 36, fontWeight: 700 }}>
          <div
            style={{
              display: "flex",
              width: 64,
              height: 64,
              borderRadius: 14,
              background: "white",
              color: "#0b61d6",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 30,
              fontWeight: 800,
            }}
          >
            RC
          </div>
          VehicleRCDownload.com
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 78, fontWeight: 800, lineHeight: 1.05 }}>Download Vehicle RC</div>
          <div style={{ fontSize: 78, fontWeight: 800, lineHeight: 1.05, color: "#ffd54f" }}>Instantly as PDF</div>
          <div style={{ display: "flex", fontSize: 32, opacity: 0.9 }}>
            {`Chip Card · mParivahan Virtual RC · From Rs ${REGISTERED_VIRTUAL_RC_PRICE_INR}`}
          </div>
        </div>

        <div style={{ display: "flex" }}>
          <div
            style={{
              display: "flex",
              padding: "14px 28px",
              borderRadius: 999,
              background: "linear-gradient(90deg, #f59e0b, #f43f5e)",
              fontSize: 32,
              fontWeight: 800,
            }}
          >
            {`Refer a friend & earn Rs ${REFERRAL_REWARD_INR}`}
          </div>
        </div>
      </div>
    ),
    size,
  )
}

import type React from "react"
import type { Metadata } from "next"
import { Analytics } from "@vercel/analytics/next"
import { Open_Sans } from "next/font/google"
import Script from "next/script"
import { AuthProvider } from "@/lib/auth-context"
import WhatsAppSupportFab from "@/components/whatsapp-support-fab"
import "./globals.css"

const SITE_URL = "https://vehiclercdownload.com"
const DESCRIPTION =
  "Download your vehicle RC online instantly as a PDF. Enter the registration number, pick Chip Card or mParivahan Virtual RC format and get your RC copy in seconds. From ₹18."

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Vehicle RC Download Online — Get RC Copy PDF Instantly | VehicleRCDownload.com",
    template: "%s | VehicleRCDownload.com",
  },
  description: DESCRIPTION,
  keywords: [
    "RC download",
    "vehicle RC download",
    "RC download online",
    "RC copy download",
    "download RC PDF",
    "mParivahan RC download",
    "virtual RC",
    "smart card RC",
    "RC book download",
    "bike RC download",
    "car RC download",
    "RC details by number",
  ],
  applicationName: "VehicleRCDownload.com",
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "VehicleRCDownload.com",
    title: "Vehicle RC Download Online — RC Copy PDF in Seconds",
    description: DESCRIPTION,
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: "Vehicle RC Download Online — RC Copy PDF in Seconds",
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } }
    : {}),
}

const GA_ID = process.env.NEXT_PUBLIC_GA_ID || "G-3Q2MN08R14"

const openSans = Open_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className={`${openSans.variable} font-sans antialiased`}>
        <AuthProvider>{children}</AuthProvider>
        <WhatsAppSupportFab />
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
        <Script id="ga-setup" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
        </Script>
        <Analytics />
      </body>
    </html>
  )
}

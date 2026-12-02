import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import HomePageClient from "./home-page"
import { HOME_FAQ } from "@/lib/faq"
import { GUEST_RC_DOWNLOAD_PRICE_INR } from "@/lib/pricing"

const SESSION_COOKIE_NAME = "rc_app_session"
const SITE_URL = "https://vehiclercdownload.com"

export const metadata: Metadata = {
  alternates: { canonical: "/" },
}

// Structured data so Google can show the site name, the service with its price, and FAQ rich results.
const JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "VehicleRCDownload.com",
    url: SITE_URL,
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "VehicleRCDownload.com",
    url: SITE_URL,
    email: "support@vehiclercdownload.com",
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+91-9344759416",
      contactType: "customer support",
      areaServed: "IN",
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "Service",
    name: "Vehicle RC Download",
    serviceType: "Vehicle Registration Certificate (RC) copy download",
    areaServed: { "@type": "Country", name: "India" },
    provider: { "@type": "Organization", name: "VehicleRCDownload.com", url: SITE_URL },
    offers: {
      "@type": "Offer",
      price: String(GUEST_RC_DOWNLOAD_PRICE_INR),
      priceCurrency: "INR",
      url: SITE_URL,
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: HOME_FAQ.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  },
]

export default async function HomePage() {
  const cookieStore = await cookies()
  const hasSessionCookie = Boolean(cookieStore.get(SESSION_COOKIE_NAME)?.value)

  if (hasSessionCookie) {
    redirect("/dashboard")
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <HomePageClient />
    </>
  )
}

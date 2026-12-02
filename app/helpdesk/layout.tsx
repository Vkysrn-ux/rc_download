import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Help Center & Support",
  description: "Get help with RC downloads, payments and refunds. Contact VehicleRCDownload.com support on WhatsApp 9344759416 or by email.",
  alternates: { canonical: "/helpdesk" },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

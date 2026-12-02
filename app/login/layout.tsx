import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Login",
  description: "Log in to your VehicleRCDownload.com account.",
  alternates: { canonical: "/login" },
  robots: { index: false, follow: true },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

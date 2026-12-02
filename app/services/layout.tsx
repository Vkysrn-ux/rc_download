import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "RC, PAN, FASTag & Vehicle Services Online",
  description: "All vehicle services in one place: RC download, RC to mobile number, RC owner history, PAN details and FASTag status. Instant results, secure payment.",
  alternates: { canonical: "/services" },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

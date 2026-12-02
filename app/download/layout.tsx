import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Download RC Online by Vehicle Number",
  description: "Enter your vehicle registration number and download the RC copy as a PDF in seconds. Chip Card, mParivahan Virtual RC and new RC formats.",
  alternates: { canonical: "/download" },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

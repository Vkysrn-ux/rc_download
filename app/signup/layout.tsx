import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Register Free — Get ₹30 Wallet Bonus",
  description: "Create a free account to download RCs at a discount, get a ₹30 welcome bonus and earn ₹50 for every friend you refer.",
  alternates: { canonical: "/signup" },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

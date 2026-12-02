"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Gift, MessageCircle, Copy, Check } from "lucide-react"
import { useAuth } from "@/lib/auth-context"
import { REFERRAL_REWARD_INR, REFERRAL_SIGNUP_BONUS_INR } from "@/lib/pricing"

type ReferralInfo = {
  referralLink: string | null
  totalReferrals: number
  totalEarned: number
  pendingReferrals: number
}

export function referralShareText(link: string) {
  return `🚗 Download your Vehicle RC online in seconds at VehicleRCDownload.com!\n\nSign up with my link and get ₹${REFERRAL_SIGNUP_BONUS_INR} free in your wallet 🎁\n\n${link}`}

/** Highlighted "Refer & Earn ₹50" banner. Logged-in users share their own link on WhatsApp; guests are sent to sign up. */
export default function ReferralBanner({ className = "" }: { className?: string }) {
  const { isAuthenticated } = useAuth()
  const [info, setInfo] = useState<ReferralInfo | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isAuthenticated) return
    fetch("/api/referral/info")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) setInfo(d)
      })
      .catch(() => {})
  }, [isAuthenticated])

  const link = info?.referralLink ?? null

  return (
    <section
      id="refer"
      aria-label="Refer and earn"
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 p-[2px] shadow-lg ${className}`}
    >
      <div className="relative flex flex-col gap-4 rounded-[14px] bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-4">
          <div className="rc-pop shrink-0 rounded-2xl bg-gradient-to-br from-orange-500 to-rose-500 px-3 py-2 text-center text-white shadow-md">
            <Gift className="mx-auto h-5 w-5" />
            <div className="text-xl font-extrabold leading-tight">₹{REFERRAL_REWARD_INR}</div>
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-gray-900 sm:text-2xl">
              Refer &amp; Earn <span className="text-rose-600">₹{REFERRAL_REWARD_INR}</span> per friend
            </h2>
            <p className="mt-1 text-sm text-gray-700 sm:text-base">
              Your friend gets <b>₹{REFERRAL_SIGNUP_BONUS_INR}</b> free on signup. You get <b>₹{REFERRAL_REWARD_INR}</b> in
              your wallet when they make their first recharge.
            </p>
            {info && (info.totalReferrals > 0 || info.pendingReferrals > 0) ? (
              <p className="mt-1 text-xs font-medium text-gray-600">
                Earned ₹{info.totalEarned} from {info.totalReferrals} friend{info.totalReferrals === 1 ? "" : "s"}
                {info.pendingReferrals > 0 ? ` · ${info.pendingReferrals} waiting for first recharge` : ""}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:items-end">
          {isAuthenticated && link ? (
            <>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(referralShareText(link))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-3 text-base font-bold text-white shadow-md transition hover:bg-[#1ebe5a]"
              >
                <MessageCircle className="h-5 w-5" />
                Share on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    .writeText(link)
                    .then(() => {
                      setCopied(true)
                      setTimeout(() => setCopied(false), 2000)
                    })
                    .catch(() => {})
                }}
                className="inline-flex items-center justify-center gap-1 text-xs font-medium text-gray-700 underline-offset-2 hover:underline"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Link copied" : "Copy my referral link"}
              </button>
            </>
          ) : isAuthenticated ? null : (
            <Link
              href="/signup"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 py-3 text-base font-bold text-white shadow-md transition hover:bg-[#1ebe5a]"
            >
              <MessageCircle className="h-5 w-5" />
              Register &amp; Share on WhatsApp
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}

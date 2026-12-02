import { REFERRAL_REWARD_INR, REFERRAL_SIGNUP_BONUS_INR, REGISTERED_VIRTUAL_RC_PRICE_INR } from "@/lib/pricing"

const ITEMS = [
  `🎁 Refer a friend & earn ₹${REFERRAL_REWARD_INR} in your wallet`,
  `🆕 New users get ₹${REFERRAL_SIGNUP_BONUS_INR} free in their wallet on signup`,
  `📄 Vehicle RC download from just ₹${REGISTERED_VIRTUAL_RC_PRICE_INR}`,
  `💬 Share your referral link on WhatsApp — earn ₹${REFERRAL_REWARD_INR} for every friend who recharges`,
  `⚡ Instant PDF delivery · mParivahan & Chip Card RC formats`,
]

/** Thin scrolling offer strip shown above the site header. Links to the referral banner. */
export default function ReferralMarquee({ href = "#refer" }: { href?: string }) {
  const row = ITEMS.map((text, i) => (
    <span key={i} className="mx-6 inline-flex items-center whitespace-nowrap">
      {text}
      <span className="ml-6 text-white/60">•</span>
    </span>
  ))
  return (
    <a
      href={href}
      className="rc-marquee block overflow-hidden bg-gradient-to-r from-rose-600 via-orange-500 to-amber-500 py-1.5 text-xs font-semibold text-white sm:text-sm"
      aria-label={`Refer a friend and earn ₹${REFERRAL_REWARD_INR}`}
    >
      <div className="rc-marquee-track flex w-max">
        <div className="flex">{row}</div>
        <div className="flex" aria-hidden="true">
          {row}
        </div>
      </div>
    </a>
  )
}

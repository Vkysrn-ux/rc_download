import {
  GUEST_RC_DOWNLOAD_PRICE_INR,
  REFERRAL_REWARD_INR,
  REFERRAL_SIGNUP_BONUS_INR,
  REGISTERED_RC_DOWNLOAD_PRICE_INR,
  GUEST_VIRTUAL_RC_PRICE_INR,
  REGISTERED_VIRTUAL_RC_PRICE_INR,
} from "@/lib/pricing"

/** Homepage FAQ. Rendered on the page and also published as FAQPage structured data for Google. */
export const HOME_FAQ: Array<{ q: string; a: string }> = [
  {
    q: "How do I download my vehicle RC online?",
    a: "Enter your vehicle registration number (for example TN38CE0078), choose an RC format and pay. Your RC copy is generated instantly and downloads as a PDF. No app installation is needed.",
  },
  {
    q: "How much does an RC download cost?",
    a: `A Chip Card or New Style RC costs ₹${GUEST_RC_DOWNLOAD_PRICE_INR} without an account, or just ₹${REGISTERED_RC_DOWNLOAD_PRICE_INR} when you register and pay from your wallet. The mParivahan-style Virtual RC costs ₹${GUEST_VIRTUAL_RC_PRICE_INR} without an account, or ₹${REGISTERED_VIRTUAL_RC_PRICE_INR} from your wallet.`,
  },
  {
    q: "Which RC formats are available?",
    a: "You can download your RC as a Chip Card (front and back smart card layout), a Virtual RC in the mParivahan digital style, or the new RC certificate style.",
  },
  {
    q: "Can I download the RC of a bike, car or commercial vehicle?",
    a: "Yes. RC download works for two-wheelers, cars, autos, trucks and other vehicles registered with any RTO in India. You only need the registration number.",
  },
  {
    q: "How long does it take to get the RC PDF?",
    a: "Usually a few seconds. The RC details are fetched as soon as your payment is confirmed and the PDF downloads automatically.",
  },
  {
    q: "What happens if my payment succeeds but the RC is not delivered?",
    a: "Wallet users are refunded to their wallet automatically. Guest payments are flagged for a refund, and you can contact our WhatsApp helpdesk on 9344759416 with your order reference.",
  },
  {
    q: "How does Refer & Earn work?",
    a: `Share your referral link from your dashboard, for example on WhatsApp. Your friend gets ₹${REFERRAL_SIGNUP_BONUS_INR} free on signup, and you get ₹${REFERRAL_REWARD_INR} in your wallet when they make their first recharge.`,
  },
  {
    q: "Can I also get RC details on WhatsApp?",
    a: "Yes. Send \"Hi\" to 9344759416 on WhatsApp to get your RC and other vehicle services right in the chat.",
  },
  {
    q: "Is my payment and data secure?",
    a: "Yes. Payments are processed by a secure payment gateway with industry-standard encryption, and we never store your card or UPI details.",
  },
]

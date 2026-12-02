export const REGISTERED_RC_DOWNLOAD_PRICE_INR = 18
export const GUEST_RC_DOWNLOAD_PRICE_INR = 23

// mParivahan-style Virtual RC is cheaper than the Chip Card / New Style formats (website only).
export const REGISTERED_VIRTUAL_RC_PRICE_INR = 15
export const GUEST_VIRTUAL_RC_PRICE_INR = 18
// Marks a Virtual-RC-only purchase in transactions.description, so it can't unlock the other formats.
export const VIRTUAL_RC_DESCRIPTION_TAG = "(Virtual RC)"

export const REGISTERED_RC_TO_MOBILE_PRICE_INR = 20
export const GUEST_RC_TO_MOBILE_PRICE_INR = 25

export const REGISTERED_RC_OWNER_HISTORY_PRICE_INR = 12
export const GUEST_RC_OWNER_HISTORY_PRICE_INR = 15

export const REGISTERED_PAN_DETAILS_PRICE_INR = 18
export const GUEST_PAN_DETAILS_PRICE_INR = 20

// Free for registered users; guests are asked to register instead of being offered a paid option.
export const FASTAG_STATUS_PRICE_INR = 0

// Insurance Status Check: registered users, charged from the wallet only when insurance details are found.
export const INSURANCE_CHECK_PRICE_INR = 5
// Wallet cashback for a customer who buys their policy through us (credited once, when admin marks the lead "sold").
export const INSURANCE_PURCHASE_BONUS_INR = 100

export const MIN_WALLET_RECHARGE_INR = 50

// The new user gets the welcome bonus at signup; the referrer's reward is paid on the friend's first recharge.
export const REFERRAL_SIGNUP_BONUS_INR = 30
export const REFERRAL_REWARD_INR = 50

export function getRcDownloadPriceInr(isGuest: boolean) {
  return isGuest ? GUEST_RC_DOWNLOAD_PRICE_INR : REGISTERED_RC_DOWNLOAD_PRICE_INR
}

export function isVirtualRcFormat(format: string | null | undefined) {
  return String(format || "").trim().toLowerCase() === "mparivahan"
}

/** Price for an RC in the chosen format: Virtual RC (mparivahan) has its own price, every other format the standard one. */
export function getRcFormatPriceInr(format: string | null | undefined, isGuest: boolean) {
  if (isVirtualRcFormat(format)) return isGuest ? GUEST_VIRTUAL_RC_PRICE_INR : REGISTERED_VIRTUAL_RC_PRICE_INR
  return getRcDownloadPriceInr(isGuest)
}

export function rcDownloadDescription(format: string | null | undefined, ref: string) {
  return isVirtualRcFormat(format) ? `Vehicle RC Download ${VIRTUAL_RC_DESCRIPTION_TAG} - ${ref}` : `Vehicle RC Download - ${ref}`
}

export function getRcToMobilePriceInr(isGuest: boolean) {
  return isGuest ? GUEST_RC_TO_MOBILE_PRICE_INR : REGISTERED_RC_TO_MOBILE_PRICE_INR
}

export function getRcOwnerHistoryPriceInr(isGuest: boolean) {
  return isGuest ? GUEST_RC_OWNER_HISTORY_PRICE_INR : REGISTERED_RC_OWNER_HISTORY_PRICE_INR
}

export function getPanDetailsPriceInr(isGuest: boolean) {
  return isGuest ? GUEST_PAN_DETAILS_PRICE_INR : REGISTERED_PAN_DETAILS_PRICE_INR
}


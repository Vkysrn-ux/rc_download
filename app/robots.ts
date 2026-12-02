import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/admin/",
          "/dashboard",
          "/transactions",
          "/wallet/",
          "/payment/",
          "/pay/",
          "/whatsapp/",
          "/rc-style-preview",
          "/test-credentials",
          "/verify-email",
          "/forgot-password",
        ],
      },
    ],
    sitemap: "https://vehiclercdownload.com/sitemap.xml",
    host: "https://vehiclercdownload.com",
  }
}

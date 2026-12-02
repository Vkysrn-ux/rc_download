import { ChevronDown } from "lucide-react"
import { HOME_FAQ } from "@/lib/faq"

export default function HomeFaq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="max-w-4xl mx-auto">
      <h2 id="faq-heading" className="text-3xl md:text-4xl font-bold text-center mb-2">
        Vehicle RC Download — FAQs
      </h2>
      <p className="text-center text-muted-foreground mb-8">
        Everything you need to know about downloading your RC online
      </p>
      <div className="divide-y rounded-xl border bg-white">
        {HOME_FAQ.map((item) => (
          <details key={item.q} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-foreground sm:text-lg">
              <h3>{item.q}</h3>
              <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-3 leading-relaxed text-muted-foreground">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

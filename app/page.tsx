import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  ChefHat,
  CheckCircle2,
  CreditCard,
  LineChart,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";

// Hero phone-mockup menu items (real food photos from /public/demo).
const menuItems = [
  {
    name: "Butter Chicken",
    price: "₹420",
    image: "/demo/butter-chicken.webp",
    alt: "Butter Chicken",
  },
  {
    name: "Garlic Naan",
    price: "₹85",
    image: "/demo/garlic-naan.webp",
    alt: "Garlic Naan",
  },
  {
    name: "Mango Lassi",
    price: "₹140",
    image: "/demo/mango-lassi.webp",
    alt: "Mango Lassi",
  },
];

// Hero trust points (below the hero).
const trustPoints = [
  {
    icon: Smartphone,
    label: "No App Needed",
    copy: "Just Scan QR",
  },
  {
    icon: ChefHat,
    label: "Orders Go Straight",
    copy: "To Kitchen",
  },
  {
    icon: CreditCard,
    label: "Pay At Table",
    copy: "UPI / Card / Cash",
  },
];

// Section 2 — How it works (3 steps).
const steps = [
  {
    number: "1",
    icon: QrCode,
    title: "Customer Scans QR",
    copy: "Customer scans QR on their table and sees your full menu with photos & prices.",
  },
  {
    number: "2",
    icon: ChefHat,
    title: "Kitchen Gets Order Instantly",
    copy: "Order appears on Kitchen Screen with Table No. Chef taps Cooking → Ready.",
  },
  {
    number: "3",
    icon: CreditCard,
    title: "Serve, Bill & Get Paid",
    copy: "Waiter serves. Customer pays from phone. Bill prints + receipt on WhatsApp.",
  },
];

// Section 3 — What you get (4 cards).
const features = [
  {
    icon: QrCode,
    title: "Customer Menu",
    copy: "Customers scan QR, see your menu with photos, and order from their own phone. No app download needed.",
  },
  {
    icon: ChefHat,
    title: "Kitchen Screen",
    copy: "Kitchen sees every order clearly — Table No., items, and special notes. No more shouting, no more wrong orders.",
  },
  {
    icon: CreditCard,
    title: "Billing & Tables",
    copy: "See which tables are busy and which are free. Split bill, add discount, and print bill — all in one place.",
  },
  {
    icon: LineChart,
    title: "Owner Dashboard",
    copy: "See today's sales, your best-selling dishes, and which items are running low. All on your phone.",
  },
];

// Section 4 — Why restaurants switch (3 points).
const reasons = [
  "No More Waiting For Waiter — Customers order in 30 seconds.",
  "No Wrong Orders — Kitchen sees Table No. + Notes clearly.",
  "More Sales — Customers order more when menu has photos.",
];

// Section 5 — Dark green feature columns.
const darkFeatures = [
  {
    icon: WifiOff,
    title: "Kitchen Never Stops",
    copy: "Even if WiFi is slow, your kitchen keeps getting orders. Nothing gets lost, ever.",
  },
  {
    icon: Printer,
    title: "Bill Always Prints",
    copy: "Bill prints instantly at the counter. If printer has an issue, send the bill on WhatsApp in one tap.",
  },
  {
    icon: ShieldCheck,
    title: "No Money Leakage",
    copy: "Only you can approve big discounts. Every discount is recorded, so your money stays safe.",
  },
];

export default function LandingPage() {
  return (
    <div className="paper-noise overflow-hidden">
      {/* ============ HEADER ============ */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <div className="flex items-center gap-3">
          <BrandMark />
          <div>
            <p className="text-[15px] font-semibold leading-none">Smart Restaurant OS</p>
            <p className="mt-1 text-xs text-muted-foreground">Ordering • Kitchen • Billing</p>
          </div>
        </div>
        <nav className="flex items-center gap-2">
          <Button asChild variant="light" size="sm">
            <Link href="/m">View Demo Menu</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/login">Staff Sign-in</Link>
          </Button>
        </nav>
      </header>

      <main>
        {/* ============ HERO ============ */}
        <section className="landing-grid hero-glow border-b border-border/70">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-10 sm:px-8 sm:pb-20 sm:pt-16 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
            <div className="animate-fade-up">
              <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
                Your Restaurant, On Every Table.
              </h1>
              <p className="text-pretty mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                Customers scan, order from their phone, kitchen gets it instantly, and you get
                paid faster. No app download needed.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button asChild size="lg">
                  <Link href="#how-it-works">See How It Works</Link>
                </Button>
                <Button asChild size="lg" variant="light">
                  <Link href="/m">Open Demo Menu</Link>
                </Button>
              </div>
            </div>

            {/* Phone mockup — clean menu with 3 real food items */}
            <div className="animate-fade-up [animation-delay:120ms]">
              <div className="mx-auto w-full max-w-[300px] rounded-[2.5rem] border-[6px] border-forest-900 bg-card p-3 shadow-lift">
                {/* Phone status bar */}
                <div className="mx-auto mb-2 h-1.5 w-20 rounded-full bg-forest-900/20" />
                {/* Menu header */}
                <div className="flex items-center justify-between px-2 pb-3">
                  <div>
                    <p className="text-sm font-semibold">Spice Route Kitchen</p>
                    <p className="text-[11px] text-muted-foreground">Table 4 • Dine-in</p>
                  </div>
                  <UtensilsCrossed className="h-5 w-5 text-forest-600" />
                </div>
                {/* Menu items */}
                <ul className="space-y-2.5">
                  {menuItems.map((item) => (
                    <li
                      key={item.name}
                      className="flex items-center gap-3 rounded-2xl border border-border bg-cream/60 p-2.5"
                    >
                      <Image
                        src={item.image}
                        alt={item.alt}
                        width={56}
                        height={56}
                        className="h-14 w-14 rounded-xl object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold">{item.name}</p>
                        <p className="text-[12px] text-muted-foreground">{item.price}</p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-forest-700 px-3 py-1.5 text-[11px] font-semibold text-cream">
                        Add
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Trust points below hero */}
          <div className="border-t border-border/70 bg-card/60">
            <div className="mx-auto grid max-w-6xl gap-6 px-5 py-8 sm:grid-cols-3 sm:px-8">
              {trustPoints.map(({ icon: Icon, label, copy }) => (
                <div key={label} className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{label}</p>
                    <p className="text-xs text-muted-foreground">{copy}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ============ SECTION 2 — HOW IT WORKS ============ */}
        <section id="how-it-works" className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <h2 className="text-balance text-center text-3xl font-semibold sm:text-4xl">
            From Scan To Served in 3 Steps
          </h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {steps.map(({ number, icon: Icon, title, copy }) => (
              <div
                key={number}
                className="relative rounded-2xl border border-border bg-card p-6 shadow-card"
              >
                <span className="absolute -top-4 left-6 grid h-8 w-8 place-items-center rounded-full bg-forest-700 text-sm font-bold text-cream">
                  {number}
                </span>
                <div className="mt-3 grid h-11 w-11 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className="text-pretty mt-2 text-sm leading-relaxed text-muted-foreground">{copy}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ============ SECTION 3 — WHAT YOU GET ============ */}
        <section className="border-y border-border/70 bg-card/40">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-ember-600">
              One System For Your Whole Restaurant
            </p>
            <h2 className="text-balance mt-3 max-w-2xl text-3xl font-semibold sm:text-4xl">
              Built for how your restaurant actually runs.
            </h2>
            <div className="mt-10 grid gap-4 sm:grid-cols-2">
              {features.map(({ icon: Icon, title, copy }) => (
                <article
                  key={title}
                  className="group rounded-2xl border border-border bg-card p-6 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-forest-200 hover:shadow-lift"
                >
                  <div className="grid h-10 w-10 place-items-center rounded-xl bg-forest-50 text-forest-700 transition-colors group-hover:bg-ember-50 group-hover:text-ember-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                  <p className="text-pretty mt-2 text-sm leading-relaxed text-muted-foreground">{copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ============ SECTION 4 — WHY RESTAURANTS SWITCH ============ */}
        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <h2 className="text-balance text-center text-3xl font-semibold sm:text-4xl">
            Why Restaurants Switch To Us
          </h2>
          <div className="mx-auto mt-10 grid max-w-4xl gap-4 md:grid-cols-3">
            {reasons.map((reason) => (
              <div
                key={reason}
                className="flex items-start gap-3 rounded-2xl border border-border bg-card p-5 shadow-card"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-forest-600" />
                <p className="text-sm leading-relaxed text-foreground">{reason}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ============ SECTION 5 — DARK GREEN FEATURES ============ */}
        <section className="border-t border-border bg-forest-900 text-cream">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-8 md:grid-cols-3">
            {darkFeatures.map(({ icon: Icon, title, copy }) => (
              <div key={title}>
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-cream/10 text-cream">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-cream/70">{copy}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ============ SECTION 6 — FINAL CTA ============ */}
        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="rounded-3xl bg-forest-800 px-6 py-14 text-center text-cream shadow-lift sm:px-12">
            <h2 className="text-balance text-3xl font-semibold sm:text-4xl">Ready To Go Digital?</h2>
            <p className="text-pretty mx-auto mt-4 max-w-xl text-base text-cream/80 sm:text-lg">
              Set up your restaurant menu in 10 minutes.
            </p>
            <div className="mt-8">
              <Button asChild size="lg" variant="light">
                <Link href="/m">
                  Start With Demo Menu <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* ============ FOOTER ============ */}
      <footer className="border-t border-border bg-cream">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:px-8">
          <p className="flex items-center gap-2">
            <BrandMark className="h-7 w-7" />
            <span className="font-medium text-foreground">Smart Restaurant OS</span> • Made for
            Restaurants in India
          </p>
          <p>© {new Date().getFullYear()} Smart Restaurant OS</p>
        </div>
      </footer>
    </div>
  );
}
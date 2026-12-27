"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertsMenu, FavoritesMenu } from "./HeaderMenus";
import { StreamBadge } from "./StreamBadge";

const TABS = [
  { href: "/spot", label: "اسپات", en: "SPOT" },
  { href: "/futures", label: "فیوچرز", en: "FUTURES" },
] as const;

export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-white/5 bg-[#05070d] pt-[env(safe-area-inset-top)] md:bg-[#05070d]/80 md:backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6">
        <Link href="/spot" aria-label="Toobit TA" className="flex shrink-0 items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-violet-500 shadow-lg shadow-sky-500/20">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 18l5-6 4 3 7-9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="hidden leading-tight md:block">
            <span className="block text-sm font-bold text-white">Toobit TA</span>
            <span className="block text-[11px] text-slate-400">روند · حمایت و مقاومت</span>
          </span>
        </Link>

        <nav className="flex shrink-0 sm:mr-4 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {TABS.map((t) => {
            const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`rounded-lg px-3 py-1.5 text-sm sm:px-4 font-semibold transition ${
                  active
                    ? "bg-gradient-to-br from-sky-500/90 to-violet-500/90 text-white shadow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {t.label}
                <span className="mr-1.5 hidden text-[10px] font-medium opacity-70 md:inline">{t.en}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mr-auto flex items-center gap-1.5 sm:gap-2">
          <FavoritesMenu />
          <AlertsMenu />
          <StreamBadge />
        </div>
      </div>
    </header>
  );
}

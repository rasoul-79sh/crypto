import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Vazirmatn } from "next/font/google";
import { AlertWatcher } from "@/components/alerts/AlertWatcher";
import { AppHeader } from "@/components/ui/AppHeader";
import { BootCheck } from "@/components/ui/BootCheck";
import "./globals.css";

const vazir = Vazirmatn({ subsets: ["arabic", "latin"], variable: "--font-vazir", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-num", display: "swap" });

export const metadata: Metadata = {
  title: "Toobit TA — داشبورد تحلیل تکنیکال",
  description: "تحلیل خودکار روند و حمایت/مقاومت ۵۰۰ ارز برتر اسپات و فیوچرز Toobit",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#05070d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fa" dir="rtl" className={`${vazir.variable} ${mono.variable}`}>
      <body className="bg-grid min-h-screen antialiased">
        <BootCheck />
        <AppHeader />
        <main className="mx-auto w-full max-w-[1600px] px-3 pb-[calc(4rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6">{children}</main>
        <AlertWatcher />
      </body>
    </html>
  );
}

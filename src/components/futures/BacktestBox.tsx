import { MIN_RR } from "@/lib/futures/pullback";
import { SHORT_WINDOWS, WINDOWS, type BacktestComparison, type TradeRecord, type Windows } from "@/lib/futures/types";
import { RecordText } from "./bits";

const list = (w: Windows) => `روزانه ${w["1d"]}، ۴ ساعته ${w["4h"]}، ۱ ساعته ${w["1h"]}، ۱۵ دقیقه ${w["15m"]}`.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

/** The rule in one paragraph, and how it did on real past candles with both candle counts. */
export function BacktestBox({ backtest }: { backtest: BacktestComparison | null }) {
  const enough = !!backtest && backtest.current.trades >= 30 && backtest.short.trades >= 30;
  const avg = (r: TradeRecord) => r.sumR / r.trades;
  return (
    <section className="glass rounded-2xl p-3 text-xs leading-6 text-slate-400 sm:p-4">
      <p className="text-slate-300">
        <b className="text-white">استراتژی:</b> روند روزانه و ۴ ساعته هم‌جهت باشند، قیمت ۱۵ دقیقه به حمایت (در صعود) یا مقاومت (در نزول) برسد و کندل برگشتی بدهد. روند ۱ ساعته فقط قدرت سیگنال را کم و زیاد می‌کند.
      </p>
      <details className="mt-1">
        <summary className="cursor-pointer py-1 text-slate-300">بک‌تست: تعداد کندل فعلی بهتر است یا ۳۰ کندل؟</summary>
        {!backtest ? (
          <p>در حال محاسبه روی کندل‌های واقعی گذشته؛ یک تا چند دقیقه طول می‌کشد…</p>
        ) : backtest.coins === 0 ? (
          <p>کندل‌های گذشته دریافت نشد؛ چند دقیقه دیگر دوباره تلاش می‌شود.</p>
        ) : (
          <>
            <ul>
              <li>
                <b className="text-slate-200">تعداد فعلی</b> ({list(WINDOWS)}): <RecordText record={backtest.current} />
              </li>
              <li>
                <b className="text-slate-200">۳۰ کندل برای همه</b> ({list(SHORT_WINDOWS)}): <RecordText record={backtest.short} />
              </li>
            </ul>
            <p className="text-slate-300">
              {!enough
                ? "تعداد معامله‌ها برای مقایسه مطمئن کم است."
                : Math.abs(avg(backtest.current) - avg(backtest.short)) < 0.1
                  ? "تفاوت دو حالت کم است و می‌تواند اتفاقی باشد."
                  : `در این مدت ${avg(backtest.current) > avg(backtest.short) ? "تعداد فعلی" : "۳۰ کندل"} نتیجه بهتری داشته است.`}{" "}
              {backtest.current.trades > 0 && avg(backtest.current) <= 0 && <b className="text-rose-300">استراتژی با تنظیم فعلی در این مدت ضررده بوده است.</b>}
            </p>
          </>
        )}
        <p>
          {backtest && backtest.coins > 0 ? `${backtest.coins.toLocaleString("fa-IR")} ارز بزرگ، حدود ${backtest.days.toLocaleString("fa-IR")} روز گذشته. ` : ""}
          بدون دیدن آینده؛ حداقل سود به ضرر {MIN_RR.toLocaleString("fa-IR")}. فرض‌ها: کارمزد ۰٫۰۶٪ و لغزش قیمت ۰٫۰۵٪ در هر طرف. هزینه Funding حساب نشده است. گذشته تضمین آینده نیست.
        </p>
      </details>
    </section>
  );
}

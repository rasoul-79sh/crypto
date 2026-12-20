export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="glass flex flex-col items-center gap-3 rounded-2xl p-8 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-rose-500/15 text-rose-400">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" strokeLinecap="round" />
        </svg>
      </div>
      <h3 className="text-lg font-bold text-white">{title}</h3>
      <p className="max-w-lg text-sm text-slate-400">{message}</p>
      <p className="text-xs text-slate-500">هیچ داده جایگزین یا ساختگی نمایش داده نمی‌شود.</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-1 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/15"
        >
          تلاش دوباره
        </button>
      )}
    </div>
  );
}

"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    __appReady?: boolean;
  }
}

/**
 * Plain old JavaScript on purpose: it must run in a browser where the app itself does not.
 * If the app has not started after 15 s, the page says so and shows the browser's own error.
 */
const SCRIPT = `(function(){var errs=[];function add(m){if(m&&errs.length<3&&!window.__appReady)errs.push(String(m).slice(0,200))}
window.addEventListener('error',function(e){var t=e.target;add(e.message||(t&&(t.src||t.href)&&/^(SCRIPT|LINK)$/.test(t.tagName)?'load failed: '+(t.src||t.href):''))},true);
window.addEventListener('unhandledrejection',function(e){add(e.reason&&(e.reason.message||e.reason))});
setTimeout(function(){if(window.__appReady)return;var d=document.createElement('div');d.dir='rtl';
d.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:99;padding:12px;border-radius:12px;background:#7f1d1d;color:#fff;font:13px/1.8 sans-serif';
d.appendChild(document.createTextNode('برنامه در این مرورگر کامل اجرا نشد؛ قیمت‌های صفحه ثابت می‌مانند. یک بار صفحه را تازه کنید و اگر درست نشد، از این پیام عکس بگیرید.'));
var p=document.createElement('div');p.dir='ltr';p.style.cssText='margin-top:6px;font:11px/1.5 monospace;word-break:break-all';
p.appendChild(document.createTextNode((errs.join(' | ')||'no error reported')+' — '+navigator.userAgent));d.appendChild(p);document.body.appendChild(d)},15000)})()`;

export function BootCheck() {
  useEffect(() => {
    window.__appReady = true;
  }, []);
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}

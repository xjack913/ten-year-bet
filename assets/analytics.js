// 和 xjack.tw 共用 GA4。預覽站與本機不載入 Google tag。
(() => {
  "use strict";
  if (location.origin !== "https://bet.xjack.tw") return;
  const id = "G-5XDRZB704V";
  const queue = window.dataLayer = window.dataLayer || [];
  function gtag() { queue.push(arguments); }
  window.gtag = gtag;
  const page = new URL("/", location.origin);
  const params = new URLSearchParams(location.search);
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id"]) {
    const value = params.get(key);
    if (value && /^[\p{L}\p{N}_. -]{1,80}$/u.test(value)) page.searchParams.set(key, value);
  }
  let referrer = "";
  try { referrer = new URL(document.referrer).origin + "/"; } catch { /* 直接進站 */ }
  gtag("js", new Date());
  // 由 config 送一次 page_view。站內切換局次、導覽錨點不另送 page_view。
  gtag("config", id, {
    page_location: page.href,
    page_referrer: referrer,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  document.head.append(tag);
})();

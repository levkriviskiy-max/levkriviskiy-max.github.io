/* Счётчик заходов: только числа по дням (Abacus). Без cookies, без идентификаторов, адрес страницы и referrer наружу не уходят.
   Не считаются: поисковые роботы, автоматические браузеры, локальный просмотр и устройства, с которых входили в /admin/. */
(function () {
  if (location.hostname !== "levkriviskiy-max.github.io" || navigator.webdriver ||
      /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(navigator.userAgent)) return;
  try { if (localStorage.getItem("lk_nocount")) return; } catch (e) {}
  var sent = false;
  function run() {
    if (sent || document.visibilityState === "hidden") return;
    sent = true;
    var day = new Date().toISOString().slice(0, 10), ref = "", nav = (performance.getEntriesByType("navigation")[0] || {}).type;
    try { ref = new URL(document.referrer).hostname; } catch (e) {}
    function hit(key) {
      fetch("https://abacus.jasoncameron.dev/hit/levkriviskiy-max.github.io/" + key,
        {mode: "no-cors", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store"}).catch(function () {});
    }
    hit("p-" + day);
    hit("pg-" + (location.pathname.replace(/^\/|\/$|index\.html$/g, "").replace(/^\/+|\/+$/g, "").replace(/\//g, ".") || "home").slice(0, 58));
    if (ref === location.hostname || nav === "reload" || nav === "back_forward") return;   // тот же заход
    var src = !ref ? "direct" : /(^|\.)(t\.me|telegram\.org)$/.test(ref) ? "telegram" : /(^|\.)bsky\.app$/.test(ref) ? "bluesky" :
      /mastodon|(^|\.)mstdn\./.test(ref) ? "mastodon" : /(^|\.)google\./.test(ref) ? "google" :
      /(^|\.)(bing|duckduckgo|ecosia|yahoo|brave|startpage|qwant)\./.test(ref) ? "search" : /(^|\.)zenodo\.org$/.test(ref) ? "zenodo" :
      /(^|\.)archive\.org$/.test(ref) ? "archive" : /(^|\.)(wiki[a-z]+)\.org$/.test(ref) ? "wiki" : /(^|\.)github\.com$/.test(ref) ? "github" : "other";
    hit("v-" + day);
    hit("s-" + src + "-" + day);
  }
  run();
  document.addEventListener("visibilitychange", run);
})();

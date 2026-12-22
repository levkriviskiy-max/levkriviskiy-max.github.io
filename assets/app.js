(() => {
  "use strict";

  const DATA = window.LIBRARY;
  const LANGS = ["en", "de", "fr", "es", "it", "he"];
  const OTHER_WORKS = ["history-of-ancient-philosophy", "historical-jesus", "religion-of-communism", "modern-humanism", "path-of-meditation", "creation-of-health"];
  const PLATFORMS = [
    { key: "wordpress", name: "WordPress", desc: "levkrivickiy.wordpress.com", url: "https://levkrivickiy.wordpress.com" },
    { key: "zenodo", name: "Zenodo", desc: "CERN · DOI", url: "https://zenodo.org/search?q=Krivitsky" },
    { key: "archive", name: "Internet Archive", desc: "archive.org", url: "https://archive.org/search?query=Krivitsky" },
    { key: "figshare", name: "Figshare", desc: "Digital Science · DOI", url: "https://figshare.com/search?q=Krivitsky" },
    { key: "osf", name: "OSF", desc: "Center for Open Science", url: "https://osf.io/search?q=Krivitsky" },
    { key: "dataverse", name: "Harvard Dataverse", desc: "Harvard University · DOI", url: "https://dataverse.harvard.edu/dataverse/harvard?q=Krivitsky" },
    { key: "dans", name: "DANS Data Station", desc: "KNAW · NWO, Netherlands · DOI", url: "https://ssh.datastations.nl/dataverse/root?q=Krivitsky" },
  ];

  const I18N = window.LIBRARY.i18n;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const hasGsap = typeof window.gsap !== "undefined" && typeof window.ScrollTrigger !== "undefined";
  const animate = hasGsap && !reduce;

  let lang = pickLang();
  let ctx = null;      // gsap.context для всех scroll-анимаций текущего языка
  let lenis = null;
  const t = (k) => (I18N[lang] && I18N[lang][k]) ?? I18N.en[k] ?? "";

  function pickLang() {
    const q = new URLSearchParams(location.search).get("lang");
    if (LANGS.includes(q)) return q;
    try { const s = localStorage.getItem("lang"); if (LANGS.includes(s)) return s; } catch (e) { /* storage blocked */ }
    const nav = (navigator.language || "en").slice(0, 2).toLowerCase();
    return LANGS.includes(nav) ? nav : (nav === "iw" ? "he" : "en");
  }

  /* ---------------- data helpers ---------------- */
  const series = () => DATA.series[lang] || DATA.series.en;
  const seriesBooks = () => DATA.books.filter((b) => b.lang === lang && b.slug === "universal-evolutionism").sort((a, b) => a.volume - b.volume);
  function otherBooks() {
    return OTHER_WORKS.map((slug) => {
      const own = DATA.books.find((b) => b.lang === lang && b.slug === slug);
      if (own) return { book: own, fallback: false };
      const en = DATA.books.find((b) => b.lang === "en" && b.slug === slug);
      return en ? { book: en, fallback: true } : null;
    }).filter(Boolean);
  }
  function splitSeriesTitle() {
    const s = series();
    if (s.subtitle) return [s.title, s.subtitle];
    const i = s.title.indexOf(". ");
    return i > 0 ? [s.title.slice(0, i), s.title.slice(i + 2)] : [s.title, ""];
  }

  /* ---------------- rendering ---------------- */
  function coverHTML(b) {
    if (b.cover) return `<img src="${esc(b.cover)}" alt="" loading="lazy" decoding="async">`;
    const [main] = splitSeriesTitle();
    return `<div class="gen-cover">
      <span class="gen-cover__series">${esc(main)}</span>
      <span class="gen-cover__vol">${b.volume ?? ""}</span>
      <span class="gen-cover__title">${esc(b.subtitle || b.title)}</span>
      <span class="gen-cover__author">Lev Krivitsky</span></div>`;
  }

  function cardEl(b, { meta = "", title, num = false, fallback = false }) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "card";
    el.innerHTML = `
      <div class="card__cover">${coverHTML(b)}</div>
      ${num ? `<span class="card__big-num">${b.volume}</span>` : ""}
      <div class="card__meta">${meta ? `<span>${esc(meta)}</span>` : ""}${fallback ? `<span class="tag">${esc(t("fallback"))}</span>` : ""}</div>
      <h3 class="card__title">${esc(title)}</h3>`;
    el.addEventListener("click", () => openModal(b));
    if (finePointer && !reduce) addTilt(el);
    return el;
  }

  function splitWords(el, text) {
    el.innerHTML = text.split(/\s+/).map((w) => `<span class="word">${esc(w)}</span>`).join(" ");
  }

  function render() {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = lang === "he" ? "rtl" : "ltr";

    $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n).replace("{n}", DATA.books.length); });
    $$("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
    splitWords($(".statement__text"), t("statement"));
    splitWords($(".author__bio"), t("bio"));

    $$(".lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));

    // series
    const [main, sub] = splitSeriesTitle();
    $(".series__title").textContent = main;
    $(".series__subtitle").textContent = sub;
    $(".series__doi").href = series().doi;
    const track = $(".series__track");
    track.replaceChildren(...seriesBooks().map((b) =>
      cardEl(b, { meta: `${series().volume_word} ${b.volume}`, title: b.subtitle || b.title, num: true })));

    // other books
    $(".books__grid").replaceChildren(...otherBooks().map(({ book, fallback }) =>
      cardEl(book, { title: book.title, fallback })));

    // platforms
    const mine = DATA.books.filter((b) => b.lang === lang);
    $(".platforms__list").innerHTML = PLATFORMS.map((p) => `
      <li><a href="${p.url}" target="_blank" rel="noopener" data-hover>
        <span class="p-name">${esc(p.name)}</span>
        <span class="p-desc">${esc(p.desc)}</span>
        <span class="p-count">${mine.filter((b) => b.links[p.key]).length}/${mine.length}</span>
      </a></li>`).join("");

    $(".author__aff").textContent = DATA.author.affiliation || "";
    $(".author__orcid").href = `https://orcid.org/${DATA.author.orcid}`;
  }

  function renderStatic() {
    $(".lang").innerHTML = LANGS.map((l) => `<button type="button" data-lang="${l}" lang="${l}">${l.toUpperCase()}</button>`).join("");
    $(".lang").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-lang]");
      if (!b || b.dataset.lang === lang) return;
      lang = b.dataset.lang;
      try { localStorage.setItem("lang", lang); } catch (err) { /* ignore */ }
      history.replaceState(null, "", `?lang=${lang}${location.hash}`);
      if (ctx) ctx.revert();
      render();
      initScroll();
    });

    const names = PLATFORMS.map((p) => p.name).concat(["English", "Deutsch", "Français", "Español", "Italiano", "עברית"]);
    const line = names.map((n) => `<span>${esc(n)}</span>`).join("");
    $(".marquee__inner").innerHTML = line + line;

    $$(".hero__title .split").forEach((el) => {
      el.innerHTML = [...el.textContent].map((c) => `<span class="char">${esc(c)}</span>`).join("");
    });
  }

  /* ---------------- modal ---------------- */
  const modal = $(".modal");
  function openModal(b) {
    $(".modal__cover").innerHTML = coverHTML(b);
    const isVol = b.slug === "universal-evolutionism";
    const vw = (DATA.series[b.lang] || DATA.series.en).volume_word;
    $(".modal__kicker").textContent = isVol ? `${splitSeriesTitle()[0]} · ${vw} ${b.volume}` : "Lev Krivitsky";
    $(".modal__title").textContent = isVol ? (b.subtitle || b.title) : b.title;
    $(".modal__subtitle").textContent = "";
    $(".modal__desc").innerHTML = b.description; // аннотации из собственных метаданных автора (publisher/)
    const acts = [];
    if (b.links.wordpress) acts.push(`<a class="btn btn--gold" href="${esc(b.links.wordpress)}" target="_blank" rel="noopener"><span>${esc(t("read"))}</span><i>→</i></a>`);
    if (b.file) acts.push(`<a class="btn btn--ghost" href="${esc(b.file)}" target="_blank" rel="noopener" download><span>${esc(t("download"))}</span></a>`);
    if (b.url) acts.push(`<a class="btn btn--ghost" href="${esc(b.url)}"><span>${esc(t("page"))}</span></a>`);
    $(".modal__actions").innerHTML = acts.join("");
    $(".modal__also").innerHTML = PLATFORMS.filter((p) => p.key !== "wordpress" && b.links[p.key])
      .map((p) => `<a href="${esc(b.links[p.key])}" target="_blank" rel="noopener">${esc(p.name)} ↗</a>`).join("");
    modal.showModal();
    modal.scrollTop = 0;
    if (lenis) lenis.stop();
  }
  modal.addEventListener("close", () => { if (lenis) lenis.start(); });
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.close(); });
  $(".modal__close").addEventListener("click", () => modal.close());

  /* ---------------- interactions ---------------- */
  function addTilt(card) {
    const cover = $(".card__cover", card);
    // геометрия берётся один раз при входе, обновление — не чаще кадра
    let r = null, ex = 0, ey = 0, queued = false;
    const apply = () => {
      queued = false;
      if (!r) return;
      const px = (ex - r.left) / r.width, py = (ey - r.top) / r.height;
      cover.style.transform = `rotateY(${(px - .5) * 16}deg) rotateX(${(.5 - py) * 16}deg) translateZ(10px)`;
      cover.style.setProperty("--gx", `${px * 100}%`);
      cover.style.setProperty("--gy", `${py * 100}%`);
    };
    card.addEventListener("pointerenter", () => { r = cover.getBoundingClientRect(); cover.classList.add("is-tilting"); });
    card.addEventListener("pointermove", (e) => {
      ex = e.clientX; ey = e.clientY;
      if (!queued) { queued = true; requestAnimationFrame(apply); }
    }, { passive: true });
    card.addEventListener("pointerleave", () => { r = null; cover.classList.remove("is-tilting"); cover.style.transform = ""; });
  }

  function initCursor() {
    if (!finePointer || reduce) return;
    const cur = $(".cursor"), dot = $(".cursor__dot"), ring = $(".cursor__ring");
    let x = innerWidth / 2, y = innerHeight / 2, rx = x, ry = y;
    addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; dot.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; }, { passive: true });
    const loop = () => {
      rx += (x - rx) * .16; ry += (y - ry) * .16;
      ring.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%)`;
      requestAnimationFrame(loop);
    };
    loop();
    document.addEventListener("pointerover", (e) => cur.classList.toggle("is-hover", !!e.target.closest("a, button")));
  }

  function initMagnetic() {
    if (!finePointer || !animate) return;
    $$("[data-magnetic]").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        gsap.to(el, { x: (e.clientX - r.left - r.width / 2) * .3, y: (e.clientY - r.top - r.height / 2) * .4, duration: .5, ease: "power3.out" });
      });
      el.addEventListener("pointerleave", () => gsap.to(el, { x: 0, y: 0, duration: .9, ease: "elastic.out(1, .4)" }));
    });
  }

  function initNav() {
    const nav = $(".nav");
    const onScroll = () => nav.classList.toggle("is-scrolled", scrollY > 40);
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    $$('a[href^="#"]').forEach((a) => a.addEventListener("click", (e) => {
      const target = $(a.getAttribute("href"));
      if (!target) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(target, { duration: 1.6 });
      else target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    }));
  }

  /* ---------------- galaxy (hero canvas) ---------------- */
  function initGalaxy() {
    const canvas = $(".hero__galaxy");
    const c = canvas.getContext("2d");
    const state = { glow: animate ? 0 : 1, zoom: 1 };
    let w, h, dpr, R, buckets = [], bg = [], time = 0, mx = 0, my = 0, tx = 0, ty = 0, running = true;
    const BUCKETS = 14;

    function resize() {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
    }
    function build() {
      R = Math.max(w, h) * (w < 760 ? .62 : .46);
      const n = Math.round(Math.min(3200, Math.max(1400, w * h / 450)));
      buckets = Array.from({ length: BUCKETS }, (_, i) => {
        const k = i / (BUCKETS - 1);                       // 0 = ядро (золото) … 1 = край (синий)
        const hue = 38 + k * 182, light = 82 - k * 10, sat = 70 - k * 15;
        return { color: `hsla(${hue}, ${sat}%, ${light}%, ${.95 - k * .35})`, stars: [] };
      });
      for (let i = 0; i < n; i++) {
        const core = Math.random() < .18;
        const rn = core ? Math.abs(gauss()) * .12 : Math.pow(Math.random(), 1.25);
        const arm = i % 3;
        const spread = (Math.random() - .5) * (core ? 6.28 : .5 + rn * .3);
        const a = arm * (Math.PI * 2 / 3) + rn * 5.2 + spread;
        const k = Math.min(BUCKETS - 1, Math.max(0, Math.round((rn + (Math.random() - .5) * .25) * (BUCKETS - 1))));
        buckets[k].stars.push({
          r: rn * R, a,
          v: (.00055 + .0022 * (1 - rn)) * (Math.random() * .4 + .8),
          s: Math.random() < .04 ? 2.2 : Math.random() * 1.1 + .45,
          z: (Math.random() - .5) * (1 - rn) * 26,
        });
      }
      bg = Array.from({ length: Math.round(w * h / 5000) }, () => ({
        x: Math.random() * w, y: Math.random() * h, s: Math.random() * 1.2 + .3,
        p: Math.random() * 6.28, f: Math.random() * .002 + .0006,
      }));
    }
    function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.28318 * v); }

    function frame(dt) {
      time += dt;
      mx += (tx - mx) * .04; my += (ty - my) * .04;
      c.globalCompositeOperation = "source-over";
      c.fillStyle = "rgba(7, 8, 11, .32)";
      c.fillRect(0, 0, w, h);

      for (const s of bg) {
        c.globalAlpha = (.35 + .65 * Math.abs(Math.sin(time * s.f + s.p))) * .8;
        c.fillStyle = "#cfd8ff";
        c.fillRect(s.x - mx * 8, s.y - my * 8, s.s, s.s);
      }
      c.globalAlpha = 1;

      const cx = (w < 760 ? w * .5 : w * .66) + mx * 30;
      const cy = (w < 760 ? h * .36 : h * .5) + my * 22;
      const zoom = state.zoom, tilt = .42 + my * .05, rot = -.38;
      const cr = Math.cos(rot), sr = Math.sin(rot);

      const g = c.createRadialGradient(cx, cy, 0, cx, cy, R * .45 * zoom);
      g.addColorStop(0, `rgba(255, 214, 150, ${.34 * state.glow})`);
      g.addColorStop(.35, `rgba(231, 160, 90, ${.10 * state.glow})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);

      c.globalCompositeOperation = "lighter";
      for (const b of buckets) {
        c.fillStyle = b.color;
        for (const s of b.stars) {
          s.a += s.v * dt * .06;
          const x0 = Math.cos(s.a) * s.r * zoom, y0 = (Math.sin(s.a) * s.r * tilt + s.z) * zoom;
          const x = cx + x0 * cr - y0 * sr, y = cy + x0 * sr + y0 * cr;
          if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
          c.fillRect(x, y, s.s * state.glow, s.s * state.glow);
        }
      }
    }

    let last = performance.now();
    function loop(now) {
      const dt = Math.min(64, now - last); last = now;
      if (running) frame(dt);
      requestAnimationFrame(loop);
    }

    resize();
    addEventListener("resize", () => { clearTimeout(resize.t); resize.t = setTimeout(resize, 150); });
    addEventListener("pointermove", (e) => { tx = e.clientX / innerWidth - .5; ty = e.clientY / innerHeight - .5; }, { passive: true });
    new IntersectionObserver(([e]) => { running = e.isIntersecting; }).observe(canvas);

    if (reduce) {
      c.fillStyle = "#07080b"; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) frame(16);   // один статичный кадр
    } else {
      requestAnimationFrame(loop);
    }
    return state;
  }

  /* ---------------- scroll animations ---------------- */
  let galaxyState = null;
  function initScroll() {
    if (!animate) return;
    const rtl = lang === "he";
    ctx = gsap.context(() => {
      gsap.to(".hero__content", {
        yPercent: -22, opacity: 0, ease: "none",
        scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true },
      });
      if (galaxyState) {
        gsap.to(galaxyState, { zoom: 1.7, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });
      }

      gsap.to(".statement__text .word", {
        opacity: 1, stagger: .08, ease: "none",
        scrollTrigger: { trigger: ".statement", start: "top 75%", end: "bottom 55%", scrub: true },
      });
      gsap.to(".author__bio .word", {
        opacity: 1, stagger: .05, ease: "none",
        scrollTrigger: { trigger: ".author__bio", start: "top 80%", end: "bottom 50%", scrub: true },
      });

      const mm = gsap.matchMedia();
      mm.add("(min-width: 761px)", () => {
        const track = $(".series__track");
        const dist = () => Math.max(0, track.scrollWidth - innerWidth);
        gsap.to(track, {
          x: () => (rtl ? dist() : -dist()), ease: "none",
          scrollTrigger: {
            trigger: ".series", start: "top top", end: () => `+=${dist()}`,
            pin: ".series__pin", scrub: 1, invalidateOnRefresh: true, anticipatePin: 1,
            onUpdate: (self) => gsap.set(".series__progress b", { scaleX: self.progress }),
          },
        });
      });

      gsap.from(".series__head > *", {
        y: 50, opacity: 0, stagger: .08, duration: 1.1, ease: "expo.out",
        scrollTrigger: { trigger: ".series", start: "top 70%" },
      });
      gsap.from(".series__track .card", {
        y: 80, opacity: 0, stagger: .06, duration: 1.2, ease: "expo.out",
        scrollTrigger: { trigger: ".series", start: "top 55%" },
      });

      $$(".section-head").forEach((head) => gsap.from(head.children, {
        y: 60, opacity: 0, stagger: .1, duration: 1.2, ease: "expo.out",
        scrollTrigger: { trigger: head, start: "top 82%" },
      }));

      ScrollTrigger.batch(".books__grid .card", {
        start: "top 88%",
        onEnter: (els) => gsap.fromTo(els, { y: 90, opacity: 0, rotate: rtl ? -2 : 2 },
          { y: 0, opacity: 1, rotate: 0, stagger: .1, duration: 1.3, ease: "expo.out", overwrite: true }),
      });
      gsap.set(".books__grid .card", { opacity: 0 });

      gsap.from(".platforms__list li", {
        x: rtl ? 60 : -60, opacity: 0, stagger: .07, duration: 1, ease: "expo.out",
        scrollTrigger: { trigger: ".platforms__list", start: "top 80%" },
      });

      const values = { editions: DATA.books.length, languages: LANGS.length, platforms: PLATFORMS.length, volumes: 10 };
      $$("[data-count]").forEach((el) => {
        const obj = { v: 0 };
        el.textContent = "0";
        gsap.to(obj, {
          v: values[el.dataset.count], duration: 2, ease: "power3.out",
          scrollTrigger: { trigger: ".stats", start: "top 85%" },
          onUpdate: () => { el.textContent = Math.round(obj.v); },
        });
      });

      gsap.from(".footer__big", {
        yPercent: 60, opacity: 0, ease: "none",
        scrollTrigger: { trigger: ".footer", start: "top bottom", end: "bottom bottom", scrub: true },
      });
    });
    ScrollTrigger.refresh();
  }

  function setStaticCounts() {
    const values = { editions: DATA.books.length, languages: LANGS.length, platforms: PLATFORMS.length, volumes: 10 };
    $$("[data-count]").forEach((el) => { el.textContent = values[el.dataset.count]; });
  }

  /* ---------------- intro ---------------- */
  function intro() {
    const pre = $(".preloader");
    if (!animate) { pre.remove(); document.body.classList.remove("is-loading"); setStaticCounts(); return; }
    document.body.classList.add("is-loading");
    const count = { v: 0 };
    const tl = gsap.timeline();
    tl.from(".preloader__name > *", { yPercent: 110, duration: .9, stagger: .08, ease: "expo.out" })
      .to(count, { v: 100, duration: 1.1, ease: "power2.inOut", onUpdate: () => { $(".preloader__count").textContent = Math.round(count.v); } }, 0)
      .to(".preloader__name", { yPercent: -120, opacity: 0, duration: .7, ease: "expo.in" }, "+=.1")
      .to(pre, { yPercent: -100, duration: 1, ease: "expo.inOut", onComplete: () => { pre.remove(); document.body.classList.remove("is-loading"); } }, "-=.2")
      .from(".hero__title .char", { yPercent: 115, rotate: 6, duration: 1.3, stagger: .035, ease: "expo.out" }, "-=.5")
      .to(galaxyState, { glow: 1, duration: 2.4, ease: "power2.out" }, "<")
      .from([".hero__kicker", ".hero__sub", ".hero__cta", ".hero__bottom", ".nav"], { y: 30, opacity: 0, duration: 1.1, stagger: .08, ease: "expo.out" }, "-=1");
  }

  /* ---------------- boot ---------------- */
  renderStatic();
  render();
  galaxyState = initGalaxy();
  initNav();
  initCursor();

  if (animate) {
    gsap.registerPlugin(ScrollTrigger);
    if (window.Lenis) {
      lenis = new Lenis({ lerp: .14, smoothWheel: true });
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((time) => lenis.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);
    }
    initMagnetic();
    initScroll();
    document.fonts && document.fonts.ready.then(() => ScrollTrigger.refresh());
  }
  intro();
})();

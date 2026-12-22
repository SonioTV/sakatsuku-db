/* Prevent existing floating controls from covering manual ads. */
(() => {
  "use strict";
  const script = document.currentScript;
  const selector = script && script.dataset.toolAdsFixed;
  if (!selector) return;
  const controls = Array.from(document.querySelectorAll(selector));
  const ads = Array.from(document.querySelectorAll(".tool-ads"));
  if (!controls.length || !ads.length) return;
  let pending = false;
  function check() {
    pending = false;
    const rects = ads.map(ad => ad.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    for (const control of controls) {
      const r = control.getBoundingClientRect();
      const overlaps = r.width > 0 && r.height > 0 && rects.some(a =>
        r.left < a.right + 12 && r.right > a.left - 12 &&
        r.top < a.bottom + 12 && r.bottom > a.top - 12);
      control.classList.toggle("tool-ads-control-obscured", overlaps);
    }
  }
  function schedule() {
    if (!pending) { pending = true; requestAnimationFrame(check); }
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("load", schedule, { once: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", schedule, { passive: true });
    window.visualViewport.addEventListener("scroll", schedule, { passive: true });
  }
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(schedule);
    [...ads, ...controls, document.body].forEach(el => observer.observe(el));
  }
  schedule();
})();

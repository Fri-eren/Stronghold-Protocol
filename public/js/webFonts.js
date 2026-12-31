// Preserve asynchronous web fonts without an inline onload attribute (site CSP). The stylesheet starts unaddressed
// (data-href, media="print"): nothing of the Google-hosted CJK/display faces is requested while the app boots — on a
// throttled 4G profile that download (~500 KB of CSS and woff2) cost ~3 s and competed with the app's own JS, art and
// data. After the page has loaded it is fetched and switched on, the faces swapping in (display=swap); a first visit
// without them stays readable in the local fallback faces.
const links = [...document.querySelectorAll('link[data-web-fonts]')];
function enable() {
  for (const link of links) {
    const href = link.dataset.href;
    if (href && !link.getAttribute('href')) link.href = href;
    const apply = () => { link.media = 'all'; };
    if (link.sheet) apply();
    else link.addEventListener('load', apply, { once: true });
  }
}
function later() {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(enable, { timeout: 2500 });
  else setTimeout(enable, 400);
}
if (document.readyState === 'complete') later();
else window.addEventListener('load', later, { once: true });

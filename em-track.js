/* EM Tinting conversion tracking (Google Analytics 4, Google Ads, Meta Pixel).
 * IDs come from window.EM_TRACK (set in the page template). With no IDs set, nothing third-party loads;
 * events are still queued to window.dataLayer so they can be checked in the browser.
 * Visitors who send Global Privacy Control get analytics only, no ad pixels. */
(function () {
  'use strict';
  var C = window.EM_TRACK || {}, w = window, doc = document;
  var gpc = !!navigator.globalPrivacyControl;
  w.dataLayer = w.dataLayer || [];
  function gtag() { w.dataLayer.push(arguments); }
  w.gtag = w.gtag || gtag;
  function load(src) { var s = doc.createElement('script'); s.async = true; s.src = src; doc.head.appendChild(s); }
  var gId = C.ga4 || (!gpc && C.ads);
  if (gId) {
    load('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(gId));
    w.gtag('js', new Date());
    if (C.ga4) w.gtag('config', C.ga4);
    if (C.ads && !gpc) w.gtag('config', C.ads);
  }
  var meta = C.pixel && !gpc;
  if (meta) {
    /* standard Meta Pixel bootstrap */
    !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(w, doc, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    w.fbq('init', C.pixel); w.fbq('track', 'PageView');
  }
  var META = { generate_lead: 'Lead', booking_submitted: 'Schedule', contact_call: 'Contact', contact_text: 'Contact', quote_book_click: 'InitiateCheckout' };
  var ADS = { generate_lead: C.adsLead, booking_submitted: C.adsBook, contact_call: C.adsCall };
  w.emTrack = function (name, params) {
    params = params || {};
    w.gtag('event', name, params);
    if (C.ads && !gpc && ADS[name]) w.gtag('event', 'conversion', { send_to: C.ads + '/' + ADS[name], value: params.value || 0, currency: 'USD' });
    if (meta) { if (META[name]) w.fbq('track', META[name], params.value ? { value: params.value, currency: 'USD' } : {}); else w.fbq('trackCustom', name, params); }
  };
  // call / text taps anywhere on the site
  doc.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="tel:"],a[href^="sms:"]');
    if (a) w.emTrack(a.href.indexOf('tel:') === 0 ? 'contact_call' : 'contact_text', { link_location: (a.closest('nav,header,footer,section') || {}).id || '' });
  }, true);
  // booking form submitted successfully (existing booking page status message)
  function watchBooking() {
    var st = doc.getElementById('bookingStatus'), done = false;
    if (!st) return;
    new MutationObserver(function () {
      if (!done && /^Thanks!/.test((st.textContent || '').trim())) { done = true; w.emTrack('booking_submitted', {}); }
    }).observe(st, { childList: true, subtree: true, characterData: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', watchBooking); else watchBooking();
})();

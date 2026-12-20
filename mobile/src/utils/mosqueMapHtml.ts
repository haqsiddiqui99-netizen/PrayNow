/**
 * A whole page with an OpenStreetMap map (Leaflet) and a pin for each mosque. It needs no API key.
 * Tapping a pin sends `{ type: 'select', id }` to the app; the app sends the same back to mark one.
 */
export type MapPin = { id: string; name: string; lat: number; lng: number }

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist'

export function mosqueMapHtml(pins: MapPin[], user: { lat: number; lng: number } | null, centerLabel: string): string {
  // Kept out of the page's HTML: a name with "</script>" in it can't end the script early.
  const data = JSON.stringify({ pins, user, centerLabel }).replace(/</g, '\\u003c')
  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="${LEAFLET}/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>
html,body,#map{margin:0;height:100%;background:#E9EEF2;font-family:system-ui,sans-serif}
.pin{width:30px;height:38px}
.pin svg{display:block;width:100%;height:100%;filter:drop-shadow(0 1px 1px rgba(0,0,0,.3))}
.pin.on{width:38px;height:48px}
.me{width:14px;height:14px;border-radius:50%;background:#2F6FDB;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,111,219,.2)}
.find{width:34px;height:34px;display:flex;align-items:center;justify-content:center;background:#fff;cursor:pointer}
.leaflet-tooltip{font-weight:600;font-size:12px}
</style>
</head><body>
<div id="map"></div>
<script src="${LEAFLET}/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
(function () {
  var d = ${data};
  function send(msg) {
    var text = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent !== window) window.parent.postMessage(text, '*');
  }
  if (!window.L) { send({ type: 'failed' }); return; }
  var map = L.map('map', { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
  }).addTo(map);
  map.attributionControl.setPrefix(false);

  function pinIcon(on) {
    var fill = on ? '#D2331F' : '#0F6B4A';
    return L.divIcon({
      className: '',
      html: '<div class="pin' + (on ? ' on' : '') + '"><svg viewBox="0 0 30 38"><path d="M15 1C7.3 1 1 7.2 1 14.9 1 25.3 15 37 15 37s14-11.7 14-22.1C29 7.2 22.7 1 15 1z" fill="' + fill + '" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14.5" r="5" fill="#fff"/></svg></div>',
      iconSize: on ? [38, 48] : [30, 38],
      iconAnchor: on ? [19, 47] : [15, 37],
      tooltipAnchor: [0, on ? -44 : -34]
    });
  }

  var markers = {};
  var points = [];
  var selected = null;
  d.pins.forEach(function (p) {
    var m = L.marker([p.lat, p.lng], { icon: pinIcon(false), keyboard: true, title: p.name }).addTo(map);
    // An element, not HTML, so a mosque's name is always shown as plain text.
    var label = document.createElement('span');
    label.textContent = p.name;
    m.bindTooltip(label, { direction: 'top' });
    m.on('click', function () { mark(p.id, false); send({ type: 'select', id: p.id }); });
    markers[p.id] = m;
    points.push([p.lat, p.lng]);
  });

  if (d.user) {
    L.marker([d.user.lat, d.user.lng], {
      icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }),
      interactive: false, zIndexOffset: -100
    }).addTo(map);
    points.push([d.user.lat, d.user.lng]);
  }

  function fitAll() {
    if (points.length > 1) map.fitBounds(points, { padding: [36, 36], maxZoom: 16 });
    else if (points.length === 1) map.setView(points[0], 15);
    else map.setView([22.5, 79], 4);
  }
  fitAll();

  var Find = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function () {
      var el = L.DomUtil.create('a', 'leaflet-bar find');
      el.href = '#';
      el.title = d.centerLabel;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', d.centerLabel);
      el.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0F1F2E" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
      L.DomEvent.on(el, 'click', function (e) { L.DomEvent.preventDefault(e); fitAll(); });
      L.DomEvent.disableClickPropagation(el);
      return el;
    }
  });
  new Find().addTo(map);

  function mark(id, move) {
    if (selected && markers[selected]) { markers[selected].setIcon(pinIcon(false)); markers[selected].setZIndexOffset(0); }
    selected = id && markers[id] ? id : null;
    if (!selected) return;
    markers[selected].setIcon(pinIcon(true));
    markers[selected].setZIndexOffset(1000);
    if (move) map.panTo(markers[selected].getLatLng());
  }

  function receive(raw) {
    try {
      var msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (msg && msg.type === 'select') mark(msg.id, true);
    } catch (e) {}
  }
  // From the browser page that holds this map.
  window.addEventListener('message', function (e) { if (e.source === window.parent) receive(e.data); });
  // From the phone app.
  window.selectMosque = function (id) { mark(id, true); };
  send({ type: 'ready' });
})();
</script>
</body></html>`
}

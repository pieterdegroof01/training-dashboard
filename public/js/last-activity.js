// Tegel Laatste activiteit op Vandaag: pure hulpfuncties, ook in node te testen.
// decodePolyline volgt het Google encoded-polyline-algoritme (precisie 1e-5) dat
// Strava gebruikt voor map.summary_polyline. routeGeometry projecteert de punten
// equirectangulair (lengtegraad geschaald met cos van de middelste breedtegraad),
// wat op de schaal van één rit of loop vormgetrouw genoeg is voor een routelijn
// zonder kaart. pickLatest kiest de bovenste rijen van de tegel.
(function (root) {
  'use strict';

  function decodePolyline(str) {
    const pts = [];
    if (typeof str !== 'string' || !str) return pts;
    let i = 0, lat = 0, lng = 0;
    while (i < str.length) {
      const deltas = [];
      for (let k = 0; k < 2; k++) {
        let shift = 0, result = 0, b;
        do {
          if (i >= str.length) return pts; // afgebroken string: geef terug wat heel is
          b = str.charCodeAt(i++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (b >= 0x20);
        deltas.push(result & 1 ? ~(result >> 1) : result >> 1);
      }
      lat += deltas[0]; lng += deltas[1];
      pts.push([lat / 1e5, lng / 1e5]);
    }
    return pts;
  }

  // Geeft een SVG-pad in een vak van w × h (met marge pad) of null als er geen
  // tekenbare route is (indoor zonder kaart, of alles op één punt).
  function routeGeometry(polyline, w, h, pad) {
    const ll = decodePolyline(polyline);
    if (ll.length < 2) return null;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const [la, ln] of ll) {
      if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
      if (ln < minLng) minLng = ln; if (ln > maxLng) maxLng = ln;
    }
    const k = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const spanX = (maxLng - minLng) * k, spanY = maxLat - minLat;
    if (!(spanX > 0 || spanY > 0)) return null;
    const p = pad == null ? 8 : pad;
    const s = Math.min((w - 2 * p) / (spanX || Infinity), (h - 2 * p) / (spanY || Infinity));
    const ox = (w - spanX * s) / 2, oy = (h - spanY * s) / 2;
    const xy = ll.map(([la, ln]) => [ox + (ln - minLng) * k * s, oy + (maxLat - la) * s]);
    const r = v => Math.round(v * 10) / 10;
    let d = '', prev = null;
    for (const [x, y] of xy) {
      const q = r(x) + ' ' + r(y);
      if (q === prev) continue; // dubbele punten na afronding weglaten
      d += (d ? 'L' : 'M') + q;
      prev = q;
    }
    return { d, start: xy[0].map(r), end: xy[xy.length - 1].map(r), points: ll.length };
  }

  // feed: nieuwste eerst, items { kind: 'strava' | 'gym', ... } zoals _unifiedFeed.
  // Is het nieuwste item een krachtworkout, dan staat bovenaan de laatste
  // Strava-activiteit (met route) en daaronder de workout als eigen rij.
  function pickLatest(feed, compactN) {
    const items = Array.isArray(feed) ? feed : [];
    if (!items.length) return { featured: [], compact: [] };
    const featured = [];
    if (items[0].kind === 'gym') {
      const strava = items.find(i => i.kind === 'strava');
      if (strava) featured.push(strava);
      featured.push(items[0]);
    } else {
      featured.push(items[0]);
    }
    const compact = items.filter(i => !featured.includes(i)).slice(0, compactN == null ? 2 : compactN);
    return { featured, compact };
  }

  const api = { decodePolyline, routeGeometry, pickLatest };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLastActivity = api;
})(typeof window !== 'undefined' ? window : this);

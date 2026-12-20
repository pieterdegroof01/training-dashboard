// Tegel Laatste activiteit op Vandaag: pure hulpfuncties, ook in node te testen.
// decodePolyline volgt het Google encoded-polyline-algoritme (precisie 1e-5) dat
// Strava gebruikt voor map.summary_polyline. routeGeometry projecteert de punten
// equirectangulair (lengtegraad geschaald met cos van de middelste breedtegraad),
// wat op de schaal van één rit of loop vormgetrouw genoeg is voor een routelijn
// zonder kaart. smoothPath strijkt de grove lijn glad, fitLines projecteert ook
// de zonesegmenten van de server. pickLatest kiest de bovenste rijen van de tegel.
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

  // Projecteert een of meer reeksen [lat, lng] samen in een vak van w × h (met
  // marge pad), noorden boven. Geeft per reeks een lijst [x, y] of null als er
  // niets tekenbaars is (minder dan twee punten of alles op één punt).
  function fitLines(lines, w, h, pad) {
    const all = [].concat(...lines);
    if (all.length < 2) return null;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const [la, ln] of all) {
      if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
      if (ln < minLng) minLng = ln; if (ln > maxLng) maxLng = ln;
    }
    const k = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const spanX = (maxLng - minLng) * k, spanY = maxLat - minLat;
    if (!(spanX > 0 || spanY > 0)) return null;
    const p = pad == null ? 8 : pad;
    const s = Math.min((w - 2 * p) / (spanX || Infinity), (h - 2 * p) / (spanY || Infinity));
    const ox = (w - spanX * s) / 2, oy = (h - spanY * s) / 2;
    const r = v => Math.round(v * 10) / 10;
    return lines.map(ll => ll.map(([la, ln]) => [r(ox + (ln - minLng) * k * s), r(oy + (maxLat - la) * s)]));
  }

  // Polyline als SVG-pad; dubbele punten na afronding vallen weg.
  function linePath(xy) {
    let d = '', prev = null;
    for (const [x, y] of xy) {
      const q = x + ' ' + y;
      if (q === prev) continue;
      d += (d ? 'L' : 'M') + q;
      prev = q;
    }
    return d;
  }

  // Zelfde punten, gladgestreken met Catmull-Rom omgezet naar kubische Béziers.
  // summary_polyline is grof (enkele honderden punten), dus een rechte lijn per
  // stuk oogt hoekig; de kromme gaat wel door elk punt.
  function smoothPath(xy) {
    const p = xy.filter((q, i) => !i || q[0] !== xy[i - 1][0] || q[1] !== xy[i - 1][1]);
    if (p.length < 3) return linePath(p);
    const r = v => Math.round(v * 10) / 10;
    let d = 'M' + p[0][0] + ' ' + p[0][1];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += 'C' + r(b[0] + (c[0] - a[0]) / 6) + ' ' + r(b[1] + (c[1] - a[1]) / 6) + ' ' +
        r(c[0] - (e[0] - b[0]) / 6) + ' ' + r(c[1] - (e[1] - b[1]) / 6) + ' ' + c[0] + ' ' + c[1];
    }
    return d;
  }

  // Deelt een lijn [x, y] in n opeenvolgende stukken (met een gedeeld punt op de
  // naad) voor een kleurverloop van start naar finish.
  function splitLine(xy, n) {
    const out = [], len = Math.ceil(xy.length / n);
    for (let k = 0; k < n; k++) {
      const part = xy.slice(k * len, (k + 1) * len + 1);
      if (part.length >= 2) out.push(part);
    }
    return out;
  }

  // Geeft een SVG-pad in een vak van w × h (met marge pad) of null als er geen
  // tekenbare route is (indoor zonder kaart, of alles op één punt).
  function routeGeometry(polyline, w, h, pad) {
    const ll = decodePolyline(polyline);
    if (ll.length < 2) return null;
    const f = fitLines([ll], w, h, pad);
    if (!f) return null;
    const xy = f[0];
    return { d: linePath(xy), xy, start: xy[0], end: xy[xy.length - 1], points: ll.length };
  }

  // feed: nieuwste eerst, items { kind: 'strava' | 'gym', ... } zoals _unifiedFeed.
  // Geeft de rijen van de tegel in dezelfde volgorde (nieuwste bovenaan, ongeacht
  // sport): het nieuwste item groot, plus de eerste rit/loop groot (met route)
  // als die vóór de laatste compacte rij valt. Zo blijft de lijst chronologisch.
  function pickLatest(feed, compactN) {
    const items = Array.isArray(feed) ? feed : [];
    const max = compactN == null ? 2 : compactN;
    const rows = [];
    let compact = 0, stravaBig = false;
    for (let i = 0; i < items.length && compact < max; i++) {
      const it = items[i];
      const big = i === 0 || (it.kind === 'strava' && !stravaBig);
      if (big && it.kind === 'strava') stravaBig = true;
      if (!big) compact++;
      rows.push({ it, big });
    }
    return rows;
  }

  const api = { decodePolyline, fitLines, linePath, smoothPath, splitLine, routeGeometry, pickLatest };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLastActivity = api;
})(typeof window !== 'undefined' ? window : this);

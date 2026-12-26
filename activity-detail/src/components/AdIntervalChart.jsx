import { useState } from 'react'

// Grafiek onder een aangeklikte intervalrij. Verder inzoomen blijft binnen dit paneel,
// zodat de rij geselecteerd blijft; de cijfers van het blok zelf staan al in de rij.
export function AdIntervalChart({ selection, render }) {
  const [zoom, setZoom] = useState(null)
  return render({
    selection: zoom ?? selection,
    onSelect: setZoom,
    showInfo: !!zoom,
    resetLabel: 'Toon hele blok',
  })
}

// Rekor pemain per game (menggantikan localStorage pada versi HTML). Disimpan di data/gamescores.json.
import { collection } from '../db.js'

const col = collection('gamescores', {})
const store = () => (col.data ||= {})

export function getBest(game, user) {
  const v = store()[game]?.[user]?.best
  return typeof v === 'number' ? v : null
}

// lowerIsBetter: true untuk game yang makin kecil makin baik (Memory = jumlah langkah).
export function submitBest(game, user, name, value, lowerIsBetter = false) {
  if (!user || value == null || (!lowerIsBetter && value <= 0)) return false
  const g = (store()[game] ||= {})
  const cur = g[user]
  const better = !cur || typeof cur.best !== 'number' || (lowerIsBetter ? value < cur.best : value > cur.best)
  if (!better) return false
  g[user] = { name: name || cur?.name || 'Pemain', best: value, at: Date.now() }
  col.save()
  return true
}

export function top(game, n = 10, lowerIsBetter = false) {
  const g = store()[game] || {}
  return Object.entries(g)
    .filter(([, v]) => typeof v?.best === 'number')
    .sort((a, b) => (lowerIsBetter ? a[1].best - b[1].best : b[1].best - a[1].best))
    .slice(0, n)
    .map(([user, v]) => ({ user, name: v.name, best: v.best }))
}

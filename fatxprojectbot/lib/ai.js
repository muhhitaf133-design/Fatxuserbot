// AI tanpa token: memakai layanan gratis Pollinations (tanpa API key).
// Riwayat obrolan hanya disimpan di memori (maks 200 chat).
const OPENAI_URL = 'https://text.pollinations.ai/openai'
const TEXT_URL = 'https://text.pollinations.ai/'
const SYSTEM = 'Kamu adalah FATX, asisten WhatsApp yang ramah dan ringkas. Jawab dalam bahasa yang sama dengan pengguna. Gunakan format teks sederhana yang cocok untuk WhatsApp.'
const MAX = 8
const MAX_CHATS = 200
const history = new Map()

async function call(messages) {
  // Coba endpoint OpenAI dengan model yang valid terlebih dulu, lalu fallback ke endpoint teks polos.
  const attempts = [
    () =>
      fetch(OPENAI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'mistral', messages }),
        signal: AbortSignal.timeout(60000),
      }),
    () =>
      fetch(TEXT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
        signal: AbortSignal.timeout(60000),
      }),
  ]

  let lastErr = null
  for (const req of attempts) {
    try {
      const res = await req()
      if (res.status === 402 || res.status === 429) {
        throw new Error('Layanan AI gratis sedang dalam jeda batas pemakaian (~45 detik). Coba lagi sebentar.')
      }
      if (!res.ok) {
        lastErr = new Error(`Layanan AI sedang sibuk (HTTP ${res.status}). Coba lagi sebentar.`)
        continue
      }
      const raw = await res.text()
      let out = ''
      try {
        out = JSON.parse(raw).choices?.[0]?.message?.content?.trim() || ''
      } catch {
        out = raw.trim()
      }
      if (!out) {
        lastErr = new Error('AI tidak memberi jawaban.')
        continue
      }
      return out
    } catch (e) {
      if (/jeda batas pemakaian/i.test(e.message)) throw e
      lastErr = e
    }
  }
  throw lastErr || new Error('Layanan AI tidak merespons.')
}

export async function chat(chatId, text) {
  const h = history.get(chatId) ?? []
  h.push({ role: 'user', content: text })
  while (h.length > MAX * 2) h.shift()
  const out = await call([{ role: 'system', content: SYSTEM }, ...h])
  h.push({ role: 'assistant', content: out })
  history.set(chatId, h)
  if (history.size > MAX_CHATS) history.delete(history.keys().next().value)
  return out
}

export const resetChat = (chatId) => history.delete(chatId)

export const once = (system, text) =>
  call([
    { role: 'system', content: system },
    { role: 'user', content: text },
  ])

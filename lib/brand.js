import crypto from 'node:crypto'

// Byte-encoded developer identity to deter casual text search-and-replace tampering.
const d = (arr) => Buffer.from(arr).toString('utf8')

const _B = d([70, 65, 84, 88])
const _D = d([225, 175, 147, 240, 157, 145, 173, 240, 157, 146, 130, 240, 157, 146, 149, 240, 157, 146, 155, 240, 157, 146, 147, 240, 157, 146, 134, 240, 157, 146, 130, 240, 157, 146, 141, 32, 40, 226, 169, 135, 226, 169, 135, 58, 226, 169, 135, 226, 169, 135, 41])
const _L = d([116, 46, 109, 101, 47, 102, 97, 116, 122, 114, 101, 97, 108])
const _W = d([54, 50, 56, 50, 51, 52, 51, 56, 54, 55, 48, 53, 52])
const _T = d([56, 49, 57, 54, 52, 49, 56, 57, 57, 56])
const _SIG = 'a6cc277b46ddbfd462737c1d7e3764d8815c178ee50cc7c9148a83979ef996b0'

export const DEVELOPER_WA = _W
export const DEVELOPER_TG = _T

export const BRAND = Object.freeze({
  bot: _B,
  dev: _D,
  tgLink: _L,
  waNumber: _W,
  tgId: _T,
})

export const INLINE_LABEL = `_${BRAND.bot} • Founder & Developer: ${BRAND.dev} <> ${BRAND.tgLink}_`

export function verifyBrandIntegrity() {
  const payload = `${BRAND.bot}|${BRAND.dev}|${BRAND.tgLink}|${BRAND.waNumber}|${BRAND.tgId}`
  const hash = crypto.createHash('sha256').update(payload).digest('hex')
  if (hash !== _SIG) {
    throw new Error('Integritas label developer tidak valid.')
  }
  return true
}

export function attachBrandLabel(text) {
  verifyBrandIntegrity()
  const raw = String(text || '')
  if (raw.includes(BRAND.tgLink) && raw.includes(BRAND.dev) && raw.includes(BRAND.bot)) return raw
  return raw ? `${raw}\n\n${INLINE_LABEL}` : INLINE_LABEL
}

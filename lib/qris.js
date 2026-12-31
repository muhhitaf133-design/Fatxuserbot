import fs from 'node:fs'
import path from 'node:path'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import config from '../config.js'
import { collection } from './db.js'

const paymentStore = collection('payment', { payload: '', merchant: '', imagePath: '' })

export function crc16ccitt(str) {
  let crc = 0xffff
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
      crc &= 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

function parseEmvTlv(payload) {
  const tags = []
  let i = 0
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2)
    const len = parseInt(payload.slice(i + 2, i + 4), 10)
    if (Number.isNaN(len) || i + 4 + len > payload.length) return null
    tags.push({ tag, value: payload.slice(i + 4, i + 4 + len) })
    i += 4 + len
  }
  return i === payload.length ? tags : null
}

// Rewrites EMVCo TLV tags to convert static QRIS into dynamic nominal QRIS with valid CRC-16.
export function buildDynamicQrisPayload(staticPayload, nominal) {
  const cleanAmt = String(Math.floor(Number(nominal)))
  if (!/^\d+$/.test(cleanAmt) || Number(cleanAmt) <= 0) {
    throw new Error('Nominal harus berupa angka positif.')
  }
  const tags = parseEmvTlv(String(staticPayload || '').trim())
  if (!tags) throw new Error('Payload QRIS bukan format EMVCo yang valid.')

  const out = []
  let insertedAmount = false
  for (const t of tags) {
    if (t.tag === '63' || t.tag === '54') continue
    if (t.tag === '01') {
      out.push('010212')
      continue
    }
    if (!insertedAmount && Number(t.tag) > 54) {
      out.push(`54${String(cleanAmt.length).padStart(2, '0')}${cleanAmt}`)
      insertedAmount = true
    }
    out.push(`${t.tag}${String(t.value.length).padStart(2, '0')}${t.value}`)
  }
  if (!insertedAmount) {
    out.push(`54${String(cleanAmt.length).padStart(2, '0')}${cleanAmt}`)
  }
  const body = out.join('') + '6304'
  return body + crc16ccitt(body)
}

export async function decodeQrisFromImage(buffer) {
  const sharp = (await import('sharp')).default
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height)
  return code?.data || ''
}

export async function saveQrisPayment({ imageBuffer, rawPayload = '', merchant = '' } = {}) {
  let payload = String(rawPayload || '').trim()
  if (!payload && imageBuffer) {
    payload = await decodeQrisFromImage(imageBuffer).catch(() => '')
  }

  let imagePath = ''
  if (imageBuffer) {
    fs.mkdirSync(config.assetsDir, { recursive: true })
    imagePath = path.join(config.assetsDir, 'qris.jpg')
    const sharp = (await import('sharp')).default
    await sharp(imageBuffer).jpeg({ quality: 92 }).toFile(imagePath)
  }

  paymentStore.data.payload = payload
  paymentStore.data.merchant = merchant || paymentStore.data.merchant || config.sales.storeName
  if (imagePath) paymentStore.data.imagePath = imagePath
  paymentStore.save()
  return { payload, imagePath, hasEmv: Boolean(payload && parseEmvTlv(payload)) }
}

export function getPaymentConfig() {
  const fallbackImg = path.join(config.assetsDir, 'qris.jpg')
  return {
    payload: paymentStore.data.payload || '',
    merchant: paymentStore.data.merchant || config.sales.storeName,
    imagePath: paymentStore.data.imagePath || (fs.existsSync(fallbackImg) ? fallbackImg : ''),
  }
}

export async function renderDynamicPayImage(nominal) {
  const amt = Math.floor(Number(nominal))
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('Nominal tidak valid.')

  const cfg = getPaymentConfig()
  const sharp = (await import('sharp')).default
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])
  const fmtRp = `Rp ${amt.toLocaleString('id-ID')}`

  let qrPng = null
  let dynamicPayload = ''
  if (cfg.payload) {
    try {
      dynamicPayload = buildDynamicQrisPayload(cfg.payload, amt)
      qrPng = await QRCode.toBuffer(dynamicPayload, { width: 520, margin: 2, errorCorrectionLevel: 'M' })
    } catch {}
  }

  if (!qrPng && cfg.imagePath && fs.existsSync(cfg.imagePath)) {
    qrPng = await sharp(cfg.imagePath).resize(520, 520, { fit: 'contain', background: '#ffffff' }).png().toBuffer()
  }
  if (!qrPng) throw new Error('Payment QRIS belum diatur. Owner: kirim foto QRIS dengan .setpayment')

  const headerSvg = Buffer.from(
    `<svg width="600" height="720" xmlns="http://www.w3.org/2000/svg">
      <rect width="600" height="720" rx="28" fill="#ffffff"/>
      <rect x="0" y="0" width="600" height="96" rx="28" fill="#0f172a"/>
      <rect x="0" y="70" width="600" height="26" fill="#0f172a"/>
      <text x="300" y="46" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="800" font-size="24" fill="#ffffff">${esc(cfg.merchant || 'QRIS PAYMENT')}</text>
      <text x="300" y="78" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="600" font-size="16" fill="#38bdf8">QRIS NOMINAL OTOMATIS</text>
      <rect x="60" y="636" width="480" height="58" rx="14" fill="#0f172a"/>
      <text x="300" y="673" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="900" font-size="28" fill="#22c55e">${esc(fmtRp)}</text>
    </svg>`,
  )

  const buffer = await sharp(headerSvg).composite([{ input: qrPng, left: 40, top: 108 }]).jpeg({ quality: 92 }).toBuffer()
  return { buffer, amount: amt, formatted: fmtRp, dynamicPayload, isDynamicEmv: Boolean(dynamicPayload) }
}

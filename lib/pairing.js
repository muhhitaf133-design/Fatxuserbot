// Meminta kode pairing WhatsApp. Memakai kode kustom (config.pairingCode, mis. FATXAMAI)
// bila valid (tepat 8 karakter A-Z/0-9); selain itu memakai kode acak dari WhatsApp.
import config from '../config.js'

const custom = String(config.pairingCode || '').toUpperCase()
export const CUSTOM_PAIRING_CODE = /^[A-Z0-9]{8}$/.test(custom) ? custom : undefined

export async function requestPairing(sock, number) {
  const raw = String(await sock.requestPairingCode(number, CUSTOM_PAIRING_CODE))
  return raw.match(/.{1,4}/g)?.join('-') || raw
}

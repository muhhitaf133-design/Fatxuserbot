// Prefix terpisah: bot utama memakai settings.prefix miliknya; tiap jadibot memakai
// prefix dari pengaturan nomornya sendiri (default '.').
import { DEFAULT_SUBBOT_PREFIX, settingsFor } from './store.js'

export { DEFAULT_SUBBOT_PREFIX }
export const subbotNumberOf = (sock) => sock?.subbotNumber || null
export const prefixesFor = (sock) => settingsFor(sock).get('prefix')

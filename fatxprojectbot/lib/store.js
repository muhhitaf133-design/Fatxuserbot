// Penyimpanan pengaturan sederhana (JSON). Hanya berisi pengaturan bot,
// TIDAK menyimpan isi pesan siapa pun.
//
// Pengaturan dipisah per bot:
//  - Bot utama   : data/settings.json  (objek `settings`)
//  - Tiap jadibot: data/jadibot-settings.json -> { "<nomor>": {...pengaturan nomor itu...} }
//    Dibuat otomatis dari bawaan (prefix titik), tidak mewarisi nilai bot utama,
//    dan tidak pernah memengaruhi jadibot lain. Pengaturan grup (welcome, antilink,
//    rules, dll) juga tersimpan per bot.
import fs from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import config from '../config.js'
import { atomicWriteJson, readJsonSafe } from './healing.js'

fs.mkdirSync(config.dataDir, { recursive: true })

export const DEFAULT_SUBBOT_PREFIX = ['.']

const defaults = {
  prefix: [...config.prefix],
  mode: config.mode,
  ...config.behavior,
  banned: [],
  premUsers: [], // nomor yang boleh memakai bot ini (.addprem)
  premGroups: [], // grup yang seluruh anggotanya boleh memakai bot ini (.addpremgrup)
  groups: {},
}
const freshSubbot = () => ({ ...structuredClone(defaults), prefix: [...DEFAULT_SUBBOT_PREFIX] })

// Pembungkus API get/set/all + data grup di atas objek data apa pun.
function makeScope(getData, save, flush) {
  const groupData = (jid) => ((getData().groups ??= {})[jid] ??= {})
  return {
    get: (k) => getData()[k],
    set(k, v) {
      getData()[k] = v
      save()
    },
    all: () => getData(),
    groupData,
    groupSet(jid, k, v) {
      groupData(jid)[k] = v
      save()
    },
    flush,
  }
}

// ------------------------------------------------------------------ Bot utama
const mainFile = path.join(config.dataDir, 'settings.json')
const mainData = { ...defaults, ...readJsonSafe(mainFile, defaults) }
let mainTimer
const mainFlush = () => {
  try {
    atomicWriteJson(mainFile, mainData)
  } catch {}
}
const mainSave = () => {
  clearTimeout(mainTimer)
  mainTimer = setTimeout(mainFlush, 300)
}

// ------------------------------------------------------------------- Jadibot
const subFile = path.join(config.dataDir, 'jadibot-settings.json')
let subData = readJsonSafe(subFile, {})
let subTimer
const subFlush = () => {
  try {
    atomicWriteJson(subFile, subData)
  } catch {}
}
const subSave = () => {
  clearTimeout(subTimer)
  subTimer = setTimeout(subFlush, 300)
}
const subScopes = new Map()

export function subbotSettings(number) {
  const n = String(number)
  let s = subScopes.get(n)
  if (!s) {
    // Lengkapi kunci yang belum ada dengan bawaan, tanpa menyentuh nilai yang sudah diatur.
    subData[n] = { ...freshSubbot(), ...(subData[n] || {}) }
    s = makeScope(() => (subData[n] ??= freshSubbot()), subSave, subFlush)
    subScopes.set(n, s)
  }
  return s
}

export function deleteSubbotSettings(number) {
  const n = String(number)
  delete subData[n]
  subScopes.delete(n)
  subSave()
}

// ------------------------------------------------------------------- Publik
export const settings = {
  ...makeScope(() => mainData, mainSave, () => {
    mainFlush()
    subFlush()
  }),
  reload() {
    const fresh = { ...defaults, ...readJsonSafe(mainFile, defaults) }
    for (const k of Object.keys(mainData)) {
      if (!(k in fresh)) delete mainData[k]
    }
    Object.assign(mainData, fresh)
    const freshSub = readJsonSafe(subFile, {})
    subData = {}
    if (freshSub && typeof freshSub === 'object' && !Array.isArray(freshSub)) {
      for (const [k, v] of Object.entries(freshSub)) {
        subData[k] = { ...freshSubbot(), ...(v && typeof v === 'object' ? v : {}) }
      }
    }
    return mainData
  },
}
process.on('exit', () => settings.flush())

// Pengaturan yang berlaku untuk sebuah socket: milik jadibot itu, atau bot utama.
export const settingsFor = (sock) => (sock?.subbotNumber ? subbotSettings(sock.subbotNumber) : settings)

// Konteks perintah yang sedang berjalan (agar modul yang memakai `current()` otomatis
// membaca pengaturan bot yang menerima perintah, bukan bot lain).
const als = new AsyncLocalStorage()
export const runWithSettings = (scope, fn) => als.run(scope, fn)
export const currentSettings = () => als.getStore() || settings

// Pengaturan grup bot utama (kompatibilitas)
export const groupData = (jid) => settings.groupData(jid)
export const groupSet = (jid, k, v) => settings.groupSet(jid, k, v)

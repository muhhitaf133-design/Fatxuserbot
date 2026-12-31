import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'

const FILE = path.join(config.dataDir, 'streaks.json')
let store = load()
let saveTimer = null

function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}
  } catch {}
  return {}
}

function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    flushStreaks()
  }, 1500)
  saveTimer.unref?.()
}

export function flushStreaks() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  try {
    fs.mkdirSync(config.dataDir, { recursive: true })
    fs.writeFileSync(FILE, JSON.stringify(store))
  } catch {}
}

export function reloadStreaks() {
  store = load()
  return store
}

export function localDateStr(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.bot.timezone || 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const get = (t) => parts.find((p) => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

function prevDateStr(yyyyMmDd) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d) - 86400000)
  return dt.toISOString().slice(0, 10)
}

/** Records a sent/received WhatsApp message for daily streak and total message stats. */
export function recordStreakMessage(userId, chatJid, name = '') {
  if (!userId) return
  const key = String(userId).split(':')[0].split('@')[0]
  if (!key) return
  const today = localDateStr()
  const yesterday = prevDateStr(today)

  const u = store[key] || {
    name: name || key,
    totalMessages: 0,
    todayMessages: 0,
    streakDays: 0,
    longestStreak: 0,
    lastDate: '',
    chats: {},
  }
  if (name && name !== 'Kak') u.name = name

  if (u.lastDate === today) {
    u.todayMessages += 1
  } else {
    u.streakDays = u.lastDate === yesterday ? u.streakDays + 1 : 1
    u.todayMessages = 1
    u.lastDate = today
  }
  if (u.streakDays > u.longestStreak) u.longestStreak = u.streakDays
  u.totalMessages += 1

  if (chatJid) {
    u.chats ||= {}
    u.chats[chatJid] = (u.chats[chatJid] || 0) + 1
  }
  store[key] = u
  scheduleSave()
}

export function getUserStreak(userId) {
  const key = String(userId || '').split(':')[0].split('@')[0]
  const u = store[key]
  if (!u) return { name: key, totalMessages: 0, todayMessages: 0, streakDays: 0, longestStreak: 0, lastDate: '-', chats: {} }
  const today = localDateStr()
  const yesterday = prevDateStr(today)
  const activeStreak = u.lastDate === today || u.lastDate === yesterday ? u.streakDays : 0
  const todayMsgs = u.lastDate === today ? u.todayMessages : 0
  return { ...u, streakDays: activeStreak, todayMessages: todayMsgs }
}

export function topStreaks(limit = 10) {
  const today = localDateStr()
  const yesterday = prevDateStr(today)
  return Object.entries(store)
    .map(([id, u]) => ({
      id,
      name: u.name || id,
      totalMessages: u.totalMessages || 0,
      todayMessages: u.lastDate === today ? u.todayMessages || 0 : 0,
      streakDays: u.lastDate === today || u.lastDate === yesterday ? u.streakDays || 0 : 0,
      longestStreak: u.longestStreak || 0,
    }))
    .sort((a, b) => b.streakDays - a.streakDays || b.totalMessages - a.totalMessages)
    .slice(0, limit)
}

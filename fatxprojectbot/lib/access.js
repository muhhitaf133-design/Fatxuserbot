import crypto from 'node:crypto'
import config from '../config.js'
import { DEVELOPER_TG, DEVELOPER_WA } from './brand.js'
import { collection } from './db.js'
import { num } from './utils.js'

const col = collection('access', { users: {}, tgUsers: {}, pending: [] })
col.data.users ||= {}
col.data.tgUsers ||= {}
col.data.pending ||= []

export const ROLES = ['basic', 'member', 'reseller', 'vip', 'owner', 'high_owner', 'developer']

export const ROLE_RANK = {
  basic: 0,
  member: 1,
  reseller: 2,
  vip: 3,
  owner: 4,
  high_owner: 5,
  developer: 6,
}

// Strict selling hierarchy per tier.
const SELL_MATRIX = {
  developer: ['high_owner', 'owner', 'vip', 'reseller', 'member', 'basic'],
  high_owner: ['owner', 'vip', 'reseller', 'member', 'basic'],
  owner: ['vip', 'reseller', 'member', 'basic'],
  vip: ['reseller', 'member'],
  reseller: ['basic'],
  member: [],
  basic: [],
}

export function normalize62(input) {
  const raw = String(input || '').trim()
  if (/@lid$/i.test(raw)) return null
  let digits = raw.split('@')[0].split(':')[0].replace(/\D/g, '')
  if (/^620\d{7,14}$/.test(digits)) digits = `62${digits.slice(3)}`
  if (!/^62\d{7,15}$/.test(digits)) return null
  return digits
}

function devNumbers() {
  const ownerCfg = (config.owner || []).map((o) => String(o.number || '').replace(/\D/g, '')).filter(Boolean)
  return new Set([DEVELOPER_WA, ...ownerCfg])
}

export function getUserRole(jidOrNum) {
  const digits = num(jidOrNum) || String(jidOrNum || '').replace(/\D/g, '')
  if (!digits) return null
  if (devNumbers().has(digits)) return 'developer'
  return col.data.users[digits]?.role || null
}

export function isRegistered(jidOrNum) {
  return Boolean(getUserRole(jidOrNum))
}

export function getTelegramRole(tgId) {
  const id = String(tgId || '').trim()
  if (!id) return null
  if (id === DEVELOPER_TG) return 'developer'
  return col.data.tgUsers[id]?.role || null
}

export function canSellRole(sellerRole, targetRole) {
  const s = String(sellerRole || '').toLowerCase()
  const t = String(targetRole || '').toLowerCase()
  if (!ROLE_RANK.hasOwnProperty(t)) return false
  return (SELL_MATRIX[s] || []).includes(t)
}

export function createSaleRequest({ sellerId, sellerName = '', sellerRole, targetNumber, targetRole, source = 'wa' }) {
  const number = normalize62(targetNumber)
  if (!number) return { ok: false, reason: 'Nomor wajib diawali 62 (contoh: 6281234567890).' }

  const role = String(targetRole || '').toLowerCase()
  if (!ROLE_RANK.hasOwnProperty(role) || role === 'developer') {
    return { ok: false, reason: `Role tidak valid. Pilihan: ${ROLES.filter((r) => r !== 'developer').join(', ')}` }
  }
  if (!canSellRole(sellerRole, role)) {
    const allowed = SELL_MATRIX[sellerRole] || []
    return {
      ok: false,
      reason: allowed.length
        ? `Role ${sellerRole} hanya boleh menjual: ${allowed.join(', ')}`
        : `Role ${sellerRole || 'tidak terdaftar'} tidak memiliki izin menjual akun.`,
    }
  }

  if (sellerRole === 'developer') {
    col.data.users[number] = {
      role,
      addedBy: String(sellerId),
      approvedBy: String(sellerId),
      createdAt: Date.now(),
      source,
    }
    col.save()
    return { ok: true, instant: true, number, role }
  }

  const req = {
    id: crypto.randomBytes(3).toString('hex').toUpperCase(),
    sellerId: String(sellerId),
    sellerName: sellerName || String(sellerId),
    sellerRole,
    targetNumber: number,
    targetRole: role,
    source,
    status: 'pending',
    createdAt: Date.now(),
  }
  col.data.pending.push(req)
  col.save()
  return { ok: true, instant: false, request: req }
}

export function approveSaleRequest(reqId, approverId, approverRole) {
  const id = String(reqId || '').trim().toUpperCase()
  const idx = col.data.pending.findIndex((r) => r.id === id && r.status === 'pending')
  if (idx < 0) return { ok: false, reason: `Pengajuan ${id} tidak ditemukan atau sudah diproses.` }

  const req = col.data.pending[idx]
  if (approverRole !== 'developer' && (ROLE_RANK[approverRole] ?? -1) <= (ROLE_RANK[req.targetRole] ?? 0)) {
    return { ok: false, reason: 'Hanya Developer atau atasan lebih tinggi yang bisa menyetujui pengajuan ini.' }
  }

  req.status = 'approved'
  req.approvedBy = String(approverId)
  req.resolvedAt = Date.now()
  col.data.users[req.targetNumber] = {
    role: req.targetRole,
    addedBy: req.sellerId,
    approvedBy: String(approverId),
    createdAt: Date.now(),
    source: req.source,
  }
  col.data.pending.splice(idx, 1)
  col.save()
  return { ok: true, request: req }
}

export function rejectSaleRequest(reqId, actorId, actorRole) {
  const id = String(reqId || '').trim().toUpperCase()
  const idx = col.data.pending.findIndex((r) => r.id === id && r.status === 'pending')
  if (idx < 0) return { ok: false, reason: `Pengajuan ${id} tidak ditemukan.` }
  const req = col.data.pending[idx]
  if (actorRole !== 'developer' && (ROLE_RANK[actorRole] ?? -1) <= (ROLE_RANK[req.targetRole] ?? 0)) {
    return { ok: false, reason: 'Anda tidak berwenang menolak pengajuan ini.' }
  }
  col.data.pending.splice(idx, 1)
  col.save()
  return { ok: true, request: req }
}

export function revokeUser(targetNumber, actorRole) {
  const number = normalize62(targetNumber)
  if (!number) return { ok: false, reason: 'Format nomor harus diawali 62.' }
  if (devNumbers().has(number)) return { ok: false, reason: 'Nomor Developer tidak dapat dihapus.' }
  const existing = col.data.users[number]
  if (!existing) return { ok: false, reason: `Nomor +${number} belum terdaftar.` }
  if (actorRole !== 'developer' && !canSellRole(actorRole, existing.role)) {
    return { ok: false, reason: `Anda tidak berwenang menghapus role ${existing.role}.` }
  }
  delete col.data.users[number]
  col.save()
  return { ok: true, number, role: existing.role }
}

export function grantTelegramAccess(tgId, role = 'owner', actorTgOrRole) {
  if (actorTgOrRole !== 'developer' && String(actorTgOrRole) !== DEVELOPER_TG) {
    return { ok: false, reason: 'Hanya Developer yang dapat memberi akses bot Telegram.' }
  }
  const cleanId = String(tgId || '').replace(/\D/g, '')
  if (!cleanId) return { ok: false, reason: 'ID Telegram tidak valid.' }
  const cleanRole = ROLE_RANK.hasOwnProperty(role) ? role : 'owner'
  col.data.tgUsers[cleanId] = { role: cleanRole, grantedAt: Date.now() }
  col.save()
  return { ok: true, tgId: cleanId, role: cleanRole }
}

export function revokeTelegramAccess(tgId, actorTgOrRole) {
  if (actorTgOrRole !== 'developer' && String(actorTgOrRole) !== DEVELOPER_TG) {
    return { ok: false, reason: 'Hanya Developer yang dapat mencabut akses bot Telegram.' }
  }
  const cleanId = String(tgId || '').replace(/\D/g, '')
  if (cleanId === DEVELOPER_TG) return { ok: false, reason: 'Akses Developer tidak dapat dicabut.' }
  if (!col.data.tgUsers[cleanId]) return { ok: false, reason: `ID ${cleanId} tidak terdaftar.` }
  delete col.data.tgUsers[cleanId]
  col.save()
  return { ok: true, tgId: cleanId }
}

export const listRegisteredUsers = () =>
  Object.entries(col.data.users).map(([number, v]) => ({ number, ...v }))

export const listPendingRequests = () => [...(col.data.pending || [])]
export const listTelegramUsers = () =>
  Object.entries(col.data.tgUsers).map(([tgId, v]) => ({ tgId, ...v }))

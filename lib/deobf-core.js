// lib/deobf-core.js
// Mesin deobfuscate JavaScript, dipakai oleh plugins/deobfuscate.js.
// Alurnya 3 tahap, masing-masing boleh gagal sendiri-sendiri tanpa
// menjatuhkan tahap lain:
//   1) bersihkan karakter tak terlihat (zero-width, BOM, dsb.)
//   2) webcrack (unflatten control-flow, decode string-array, dll.)
//   3) pass Babel sendiri: rename identifier acak, lipat konstanta
//      sederhana, cetak ulang jadi kode yang terindentasi & terbaca.
//
// Tiap tahap dibatasi waktu (timeout) supaya input yang sangat besar
// atau sengaja dibuat berat tidak menggantung proses bot.

import { parse } from '@babel/parser'
import traverse from '@babel/traverse'
import generate from '@babel/generator'
import * as t from '@babel/types'

const DEFAULT_TIMEOUT_MS = 20_000

// Karakter "siluman" yang sering disisipkan di antara huruf nama
// variabel supaya deteksi/baca manual jadi susah (zero-width joiner,
// zero-width non-joiner, zero-width space, BOM, dst).
const INVISIBLE_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g

function withTimeout(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout (${label})`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function stripInvisibleChars(source) {
  return source.replace(INVISIBLE_CHARS, '')
}

// Pola nama yang umum dipakai obfuscator untuk identifier acak:
// _0x1a2b3c, satu/dua huruf + banyak digit, atau blok acak panjang
// tanpa vokal yang jelas (heuristik, bukan aturan mutlak).
function looksMangled(name) {
  if (/^_0x[0-9a-f]+$/i.test(name)) return true
  if (/^[a-zA-Z]{1,2}\d{3,}$/.test(name)) return true
  if (/^[a-zA-Z]{12,}$/.test(name) && !/[aeiou]{1}.*[aeiou]/i.test(name)) return true
  return false
}

// Rename semua binding yang "mangled" jadi v1, v2, ... atau fn1, fn2, ...
// Pakai scope.rename() dari Babel supaya SEMUA referensi ikut berubah
// secara konsisten (bukan cari-ganti teks biasa yang gampang salah).
function renameMangledIdentifiers(ast) {
  let n = 0
  const used = new Set()
  traverse.default ? traverse.default(ast, visitor()) : traverse(ast, visitor())

  function visitor() {
    return {
      Scopable(path) {
        for (const name of Object.keys(path.scope.bindings)) {
          if (!looksMangled(name)) continue
          const binding = path.scope.bindings[name]
          const isFn = binding.path.isFunctionDeclaration() || binding.path.isFunctionExpression()
          let next
          do {
            next = `${isFn ? 'fn' : 'v'}${++n}`
          } while (used.has(next))
          used.add(next)
          path.scope.rename(name, next)
        }
      },
    }
  }
}

// Lipat ekspresi konstan yang sederhana, misal `667 - 568` atau
// `"a" + "b"`, jadi nilai literalnya langsung. Hanya dilakukan kalau
// Babel yakin (`confident: true`) dan hasilnya kecil/aman dicetak,
// supaya tidak membengkakkan array besar jadi satu baris raksasa.
function foldSimpleConstants(ast) {
  const visitor = {
    'BinaryExpression|UnaryExpression'(path) {
      if (path.find((p) => p.isTemplateLiteral())) return
      const { confident, value } = path.evaluate()
      if (!confident) return
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return
      if (typeof value === 'string' && value.length > 500) return
      path.replaceWith(t.valueToNode(value))
    },
  }
  traverse.default ? traverse.default(ast, visitor) : traverse(ast, visitor)
}

async function babelCleanupPass(source) {
  const ast = parse(source, {
    sourceType: 'unambiguous',
    allowReturnOutsideFunction: true,
    errorRecovery: true,
    plugins: ['jsx', 'topLevelAwait', 'classProperties', 'optionalChaining', 'nullishCoalescingOperator'],
  })
  renameMangledIdentifiers(ast)
  foldSimpleConstants(ast)
  const gen = generate.default ? generate.default : generate
  const { code } = gen(ast, { comments: true, jsescOption: { minimal: true } })
  return code
}

/**
 * Deobfuscate satu sumber JavaScript.
 * @param {string} rawSource
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ code: string, steps: string[], warnings: string[] }>}
 */
export async function deobfuscateSource(rawSource, opts = {}) {
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS
  const steps = []
  const warnings = []

  let code = stripInvisibleChars(String(rawSource))
  steps.push('bersihkan-karakter-tak-terlihat')

  // Tahap webcrack: paling kuat untuk pola obfuscator populer
  // (javascript-obfuscator, obfuscator.io, dsb). Kalau modulnya
  // tidak terpasang atau gagal total di input ini, lanjut tanpa itu.
  try {
    const { webcrack } = await withTimeout(import('webcrack'), timeoutMs, 'import webcrack')
    const result = await withTimeout(webcrack(code), timeoutMs, 'webcrack')
    if (result?.code && typeof result.code === 'string' && result.code.trim()) {
      code = result.code
      steps.push('webcrack')
    } else {
      warnings.push('webcrack tidak menghasilkan kode (dilewati).')
    }
  } catch (e) {
    warnings.push(`webcrack dilewati: ${String(e.message || e).slice(0, 160)}`)
  }

  // Tahap pembersihan Babel: rename identifier acak + lipat konstanta
  // sederhana + cetak ulang supaya terindentasi rapi. Dijalankan di
  // atas hasil webcrack (kalau berhasil) atau source asli (kalau
  // webcrack dilewati), supaya command ini tetap menghasilkan sesuatu
  // bahkan untuk obfuscator yang tidak dikenali webcrack.
  try {
    code = await withTimeout(babelCleanupPass(code), timeoutMs, 'babel-cleanup')
    steps.push('rename-dan-rapikan')
  } catch (e) {
    warnings.push(`Tahap rapikan dilewati (kode mungkin tidak valid secara sintaks): ${String(e.message || e).slice(0, 160)}`)
  }

  if (steps.length <= 1) {
    throw new Error('Semua tahap deobfuscate gagal. File mungkin bukan JavaScript yang valid, atau pakai skema obfuscation yang belum didukung.')
  }

  return { code, steps, warnings }
}

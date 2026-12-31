#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const checkOnly = process.argv.includes('--check-only')

function listJsFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'session', 'bin', 'data', '.git'].includes(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listJsFiles(full))
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

const files = listJsFiles(ROOT)
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' })
console.log(`✅ Syntax check passed (${files.length} files)`)

if (!checkOnly) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const outZip = path.join(os.homedir(), 'Downloads', `fatxuserbot_v${pkg.version}.zip`)
  fs.mkdirSync(path.dirname(outZip), { recursive: true })
  fs.rmSync(outZip, { force: true })
  execFileSync(
    'zip',
    [
      '-rq',
      outZip,
      'fatxprojectbot',
      '-x',
      'fatxprojectbot/node_modules/*',
      'fatxprojectbot/session/*',
      'fatxprojectbot/rvo/*',
      'fatxprojectbot/bin/*',
      'fatxprojectbot/data/*.json',
      'fatxprojectbot/data/.*.json',
      'fatxprojectbot/*.log',
      'fatxprojectbot/*.zip',
      'fatxprojectbot/.git/*',
    ],
    { cwd: path.dirname(ROOT), stdio: 'inherit' },
  )
  const sizeKb = Math.round(fs.statSync(outZip).size / 1024)
  console.log(`📦 Packaged ${outZip} (${sizeKb} KB)`)
}

'use strict'
/**
 * Per-environment files (local profile).
 *
 * These files hold settings and state that belong to ONE installation: which Dagu institution,
 * which Dagu API, the mappings to that Dagu's IDs, order numbers and sync ledgers.
 *
 * If the folder emr-eAPTs/local/ exists, they are read from and written to that folder instead of
 * the shared copies in the repository. local/ is gitignored, so a developer machine (local EMR +
 * local Dagu) keeps its own values and the server's files can be merged without breaking it.
 * On the server there is no local/ folder, so nothing changes there.
 *
 * Use another folder with EAPTS_LOCAL_DIR (relative to emr-eAPTs/ or absolute).
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const LOCAL_DIR = process.env.EAPTS_LOCAL_DIR
  ? path.resolve(ROOT, process.env.EAPTS_LOCAL_DIR)
  : path.join(ROOT, 'local')

const ENV_FILES = new Set([
  'selected-institution.json',
  'location-mapping.json',
  'prescription-mapping.json',
  'sponsor-mapping.json',
  'item-unit-mapping.json',
  'dagu-config.json',
  'dagu-key-cache.json',
  'dagu-diagnosis-types.json',
  'dagu-mappings-pushed.json',
  'orderNumber.json',
  'sent-prescriptions.json',
  'sync-events.json'
])

function active () {
  try { return fs.statSync(LOCAL_DIR).isDirectory() } catch (e) { return false }
}

function isEnvFile (name) {
  return ENV_FILES.has(path.basename(String(name)))
}

/** Absolute path to use for a per-environment file (local/ copy when the local profile is active). */
function file (name) {
  const base = path.basename(String(name))
  return (ENV_FILES.has(base) && active()) ? path.join(LOCAL_DIR, base) : path.join(ROOT, base)
}

module.exports = { file, isEnvFile, active, LOCAL_DIR, ENV_FILES: [...ENV_FILES] }

if (require.main === module) {
  console.log('local profile:', active() ? 'ACTIVE (' + LOCAL_DIR + ')' : 'not active (shared files)')
  for (const f of ENV_FILES) console.log('  ' + f.padEnd(28) + ' -> ' + file(f) + (fs.existsSync(file(f)) ? '' : '   (missing)'))
}

'use strict'
/**
 * Remove duplicates that the old eAPTs retry loop created in Dagu.
 *
 *   node modules/cleanupDagu.js            DRY RUN (default): report only, changes nothing
 *   node modules/cleanupDagu.js --apply    back up the rows to a gzip file, then delete them
 *
 * Mapping tables (mapping.*): for every identical (emr_rowguid -> target id) pair keep the
 *   OLDEST row and delete the copies. Keys that point to different targets are reported, not touched.
 * Patients (du.patient): among patients created since --since (default 2026-11-25) that share
 *   card number + name, keep the oldest and every copy referenced anywhere (prescriptions,
 *   issues, child patients ...); delete only unreferenced copies.
 */
const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs')
const zlib = require('zlib')
const { Pool } = require('pg')

const APPLY = process.argv.includes('--apply')
const sinceArg = process.argv.find(a => a.startsWith('--since='))
const SINCE = sinceArg ? sinceArg.split('=')[1] : '2026-11-25'
const BATCH = 5000

const pool = new Pool({
  host: process.env.DAGU_DB_HOST || 'host.docker.internal',
  port: parseInt(process.env.DAGU_DB_PORT || '5432'),
  database: process.env.DAGU_DB_NAME || 'eapts_dev',
  user: process.env.DAGU_DB_USER || 'postgres',
  password: process.env.DAGU_DB_PASSWORD || '6h5Q4W4gPC',
  max: 2,
  statement_timeout: 0
})
const q = (s, a) => pool.query(s, a).then(r => r.rows)
const ident = s => '"' + String(s).replace(/"/g, '""') + '"'

let backup = null
function openBackup() {
  const file = `/tmp/dagu-cleanup-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl.gz`
  const gz = zlib.createGzip()
  gz.pipe(fs.createWriteStream(file))
  backup = { file, gz }
}
function writeBackup(table, rows) {
  for (const r of rows) backup.gz.write(JSON.stringify({ table, row: r }) + '\n')
}

async function fkRefs(schema, table) {
  // columns in other tables that reference schema.table(id)
  return q(`
    select n.nspname s, c.relname t, a.attname col
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
    where k.contype = 'f' and k.confrelid = (quote_ident($1)||'.'||quote_ident($2))::regclass`, [schema, table])
}

async function deleteIds(schema, table, ids) {
  let done = 0
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH)
    const client = await pool.connect()
    try {
      await client.query('begin')
      const rows = (await client.query(`select * from ${ident(schema)}.${ident(table)} where id = any($1::int[])`, [chunk])).rows
      writeBackup(schema + '.' + table, rows)
      const r = await client.query(`delete from ${ident(schema)}.${ident(table)} where id = any($1::int[])`, [chunk])
      await client.query('commit')
      done += r.rowCount
    } catch (e) {
      await client.query('rollback').catch(() => {})
      throw e
    } finally { client.release() }
    process.stdout.write(`\r   ${schema}.${table}: deleted ${done}/${ids.length}`)
  }
  if (ids.length) process.stdout.write('\n')
  return done
}

async function mappingTables() {
  const tables = await q(`select table_name t from information_schema.columns where table_schema='mapping' and column_name='emr_rowguid' order by 1`)
  const plan = []
  for (const { t } of tables) {
    const cols = (await q(`select column_name c from information_schema.columns where table_schema='mapping' and table_name=$1`, [t])).map(x => x.c)
    const target = cols.find(c => c === t + '_id') || cols.find(c => /_id$/.test(c) && !/^(created_by|modified_by)$/.test(c))
    const total = Number((await q(`select count(*) n from mapping.${ident(t)}`))[0].n)
    const refs = await fkRefs('mapping', t)
    const conflicts = (await q(`select count(*) n from (select lower(emr_rowguid::text) from mapping.${ident(t)} group by 1 having count(distinct ${ident(target)}) > 1) x`))[0].n
    const ids = refs.length ? [] : (await q(`
      select id from (
        select id, row_number() over (partition by lower(emr_rowguid::text), ${ident(target)} order by id) rn
        from mapping.${ident(t)}) x
      where rn > 1`)).map(r => r.id)
    plan.push({ schema: 'mapping', table: t, total, toDelete: ids.length, keep: total - ids.length, conflicts: Number(conflicts), blockedByFk: refs.length > 0, ids })
  }
  return plan
}

async function patients() {
  const refs = await fkRefs('du', 'patient')
  const notRef = refs.map(r => `not exists (select 1 from ${ident(r.s)}.${ident(r.t)} z where z.${ident(r.col)} = p.id)`).join(' and ') || 'true'
  const rows = await q(`
    with g as (
      select p.id, p.created_date,
             row_number() over (partition by p.card_number, lower(coalesce(p.first_name,'')), lower(coalesce(p.middle_name,'')), lower(coalesce(p.last_name,'')) order by p.id) rn,
             count(*) over (partition by p.card_number, lower(coalesce(p.first_name,'')), lower(coalesce(p.middle_name,'')), lower(coalesce(p.last_name,''))) cnt,
             (${notRef}) as unreferenced
      from du.patient p
      where p.card_number is not null and p.card_number <> ''
    )
    select id from g where cnt > 1 and rn > 1 and unreferenced and created_date >= $1::date`, [SINCE])
  const total = Number((await q('select count(*) n from du.patient'))[0].n)
  return { schema: 'du', table: 'patient', total, toDelete: rows.length, keep: total - rows.length, refs: refs.map(r => `${r.s}.${r.t}.${r.col}`), ids: rows.map(r => r.id) }
}

;(async () => {
  console.log(APPLY ? '=== APPLY: rows will be backed up, then deleted ===' : '=== DRY RUN: nothing will be changed ===')
  const plan = await mappingTables()
  const pat = await patients()
  console.log('\nMapping tables (keep oldest row per identical key -> value):')
  for (const p of plan) console.log(`  mapping.${p.table.padEnd(16)} total ${String(p.total).padStart(8)} | delete ${String(p.toDelete).padStart(8)} | keep ${String(p.keep).padStart(6)}${p.conflicts ? ' | ' + p.conflicts + ' keys point to different values (left as is)' : ''}${p.blockedByFk ? ' | SKIPPED: referenced by foreign keys' : ''}`)
  console.log('\nPatients created since ' + SINCE + ' (same card number + name, not referenced anywhere):')
  console.log(`  du.patient        total ${String(pat.total).padStart(8)} | delete ${String(pat.toDelete).padStart(8)} | keep ${pat.keep}`)
  console.log('  references checked: ' + (pat.refs.join(', ') || '(none found)'))
  if (!APPLY) { console.log('\nDry run only. Re-run with --apply to back up and delete.'); await pool.end(); return }

  openBackup()
  let deleted = 0
  for (const p of plan) deleted += await deleteIds('mapping', p.table, p.ids)
  deleted += await deleteIds('du', 'patient', pat.ids)
  await new Promise(r => { backup.gz.end(); backup.gz.on('finish', r) })
  await new Promise(r => setTimeout(r, 500))
  console.log(`\nDeleted ${deleted} rows. Backup of every deleted row: ${backup.file}`)
  await pool.end()
})().catch(e => { console.error('ERROR (nothing further deleted):', e.message); process.exit(1) })

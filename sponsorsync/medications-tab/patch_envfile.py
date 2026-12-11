"""drug-stock and the Dagu diagnosis cache follow the local profile (modules/envFile.js).
Usage: python patch_envfile.py <emr-eAPTs dir>"""
import os, sys
root = sys.argv[1]

def patch(rel, old, new):
    p = os.path.join(root, rel)
    raw = open(p, 'rb').read().decode('utf-8'); crlf = '\r\n' in raw
    s = raw.replace('\r\n', '\n')
    if new.split('\n')[0] in s and old not in s:
        print('already done', rel); return
    if s.count(old) != 1:
        raise SystemExit('%s: expected 1 match, found %d' % (rel, s.count(old)))
    s = s.replace(old, new)
    open(p, 'wb').write((s.replace('\n', '\r\n') if crlf else s).encode('utf-8'))
    print('patched', rel)

patch('routes/drugStock.js',
      "function readJson (file, fallback) {\n  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')) } catch (e) { return fallback }\n}",
      "// Per-installation files (local profile): emr-eAPTs/local/ when it exists, see modules/envFile.js.\n"
      "let envFile\n"
      "try { envFile = require('../modules/envFile') } catch (e) { envFile = { file: (n) => path.join(__dirname, '..', n) } }\n"
      "function readJson (file, fallback) {\n  try { return JSON.parse(fs.readFileSync(envFile.file(file), 'utf8')) } catch (e) { return fallback }\n}")

patch('modules/envFile.js',
      "  'dagu-key-cache.json',\n",
      "  'dagu-key-cache.json',\n  'dagu-diagnosis-types.json',\n")

gi = os.path.join(root, '.gitignore')
s = open(gi, encoding='utf-8').read()
if 'dagu-diagnosis-types.json' not in s:
    open(gi, 'a', encoding='utf-8').write(('' if s.endswith('\n') else '\n') + '# cache of the Dagu diagnosis list (modules/diagnoses.js)\ndagu-diagnosis-types.json\n')
    print('patched .gitignore')

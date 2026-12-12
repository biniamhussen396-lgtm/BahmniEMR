# Build appPrivilegeRequirements.json: for each app privilege, the system (non app:*) privileges its
# Bahmni bundle role holds, including inherited roles. Input: two TSV dumps (role_privilege, role_role).
import json, sys, collections
rp_file, rr_file, out = sys.argv[1], sys.argv[2], sys.argv[3]
# Optional 4th arg: dump of `SELECT privilege FROM privilege`. role_privilege can hold another letter case
# (MySQL compares names case-insensitively); the UI needs the spelling stored in the privilege table.
CANON = {}
if len(sys.argv) > 4:
    for line in open(sys.argv[4]):
        n = line.rstrip('\n')
        if n: CANON[n.lower()] = n
def canon(n): return CANON.get(n.lower(), n)
BUNDLES = collections.OrderedDict([
    ('app:homeTriage', 'Triage'), ('app:registration', 'Registration-App'), ('app:clinical', 'Clinical-App'),
    ('app:clinical-2', 'Programs-App'), ('app:adt', 'InPatient-App'), ('app:homeBedManagement', 'Bed_Management'),
    ('app:orders', 'OrderFulfillment-App'), ('app:appointments', 'Appointments:ManageAppointments'),
    ('app:register', 'Register-App'), ('app:reports', 'Reports-App'), ('app:patient-documents', 'PatientDocuments-App'),
    ('app:radiology-upload', 'Radiology-App'), ('app:prescription', 'Prescription-app'),
    ('app:implementer-interface', 'Implementer-Interface-App'), ('app:ot', 'OT: FullAccess'), ('app:admin', 'Admin-App'),
])
privs = collections.defaultdict(set); parents = collections.defaultdict(set)
for line in open(rp_file):
    r, p = line.rstrip('\n').split('\t')[:2]; privs[r].add(canon(p))
for line in open(rr_file):
    parent, child = line.rstrip('\n').split('\t')[:2]; parents[child].add(parent)   # child inherits parent
def effective(role, seen=None):
    seen = seen or set()
    if role in seen: return set()
    seen.add(role); out = set(privs.get(role, ()))
    for p in parents.get(role, ()): out |= effective(p, seen)
    return out
req = collections.OrderedDict()
req['_about'] = ('System privileges each app needs, taken from the Bahmni bundle role for that app (with its '
                 'inherited roles, app:* privileges left out). Used by Admin > Home Apps & Role Permissions: '
                 'switching an app on also grants these. Regenerate with scratch/admapp/mkreq.py.')
for app, role in BUNDLES.items():
    if role not in privs and role not in parents:
        print('skip', app, '(role', role, 'not found)'); continue
    s = sorted({p.lower(): p for p in effective(role) if not p.startswith('app:')}.values())
    if len(s) > 80:   # bundle role holds almost everything (e.g. OrderFulfillment-App): not a usable definition
        print('skip', app, '<-', role, len(s), '(too broad)'); continue
    req[app] = {'fromRole': role, 'privileges': s}
    print(app, '<-', role, len(s))
# Sub-action entries (app:x:y) are hand-written: keep them from the existing file.
try:
    old = json.load(open(out, encoding='utf-8'), object_pairs_hook=collections.OrderedDict)
    for k, v in old.items():
        if k.count(':') >= 2 and k not in req: req[k] = v
except (IOError, ValueError):
    pass
json.dump(req, open(out, 'w', encoding='utf-8'), indent=2, ensure_ascii=False)

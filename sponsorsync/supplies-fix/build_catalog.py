#!/usr/bin/env python3
"""Add every Dagu facility item that is missing from Bahmni's drug catalogue (drugCatalogConfig.json).

Input : /opt/emr/emr-eAPTs/supply_check.tmp.json (Dagu FacilityItemUnit vs OpenMRS, uuids are equal)
        ctype.json (Dagu item SN -> commodity type, from the Customized Items export)
Dry run by default; --apply writes the catalogue (after a backup). Existing catalogue entries are never changed.
"""
import json, re, sys, shutil, time, collections, datetime

CAT = '/opt/emr/config/openmrs/apps/drugCatalogConfig.json'
APPLY = '--apply' in sys.argv
here = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else '.'

cat = json.load(open(CAT, encoding='utf-8'))
chk = json.load(open('/opt/emr/emr-eAPTs/supply_check.tmp.json', encoding='utf-8'))
ctype = json.load(open(here + '/ctype.json'))
have = {u.lower() for u in cat['items']}

R = lambda *words: re.compile(r'(' + '|'.join(words) + r')', re.I)
MED = [
    ('Antiretroviral (ARV)', R('lamivud', 'zidovud', 'tenofov', 'efavir', 'nevirap', 'dolutegr', 'abacavir', 'lopinav', 'ritonav', 'atazanav', 'emtricit', r'\bTLD\b')),
    ('Antitubercular (TB)', R('rifamp', 'isoniaz', 'pyrazinam', 'ethambut', 'streptomycin', r'\bRHZE\b', r'\bRH\b', 'bedaquil', 'linezol')),
    ('Antimalarial', R('artemet', 'artesun', 'chloroquin', 'quinine', 'primaquin', 'lumefantr')),
    ('Antibiotic', R('amoxi', 'ampicil', 'penicil', r'\bcef', 'ciproflox', 'azithro', 'erythro', 'clarithro', 'doxycy', 'tetracyc', 'metronid', 'gentam', 'cloxac', 'cotrimox', 'sulfameth', 'nitrofur', 'vancomy', 'chloramphen', 'clindamy', 'norflox', 'levoflox', 'meropen', 'imipen', 'amikac', 'tinidaz', 'flucloxa', 'benzathine')),
    ('Opioid / Narcotic', R('morphin', 'pethidin', 'tramadol', 'fentanyl', 'codein', 'ketamin')),
    ('Analgesic / Antipyretic', R('paracetam', 'ibuprof', 'diclofen', 'aspirin', 'acetylsalic', 'indometh', 'naproxen', 'piroxicam')),
    ('Sedative / Anxiolytic / Hypnotic', R('diazepam', 'phenobarb', 'lorazepam', 'midazolam', 'chlorpromaz', 'haloperid', 'amitript', 'phenytoin', 'carbamaz')),
    ('Antihypertensive / Cardiovascular', R('amlodip', 'nifedip', 'enalapr', 'lisinopr', 'captopr', 'atenolol', 'propranol', 'metoprol', 'hydrochlorothia', 'furosem', 'spironol', 'methyldopa', 'hydralaz', 'digoxin', 'nitroglyc', 'atorvast', 'simvast', 'warfar', 'heparin', 'losartan', 'carvedil')),
    ('Antidiabetic / Endocrine', R('metformin', 'glibencl', 'insulin', 'gliclaz', 'glimep', 'levothyrox', 'prednis', 'dexameth', 'hydrocortis', 'carbimaz', 'oxytocin', 'medroxyprog', 'levonorg', 'estradiol')),
    ('Chemotherapy / Oncology', R('methotrex', 'cyclophosph', 'vincrist', 'doxorub', 'tamoxif', 'fluorouracil', 'cisplat', 'carboplat')),
]
SUP = [
    ('Gloves & PPE', R('glove', 'gown', 'apron', 'mask', 'goggle', 'face shield', r'\bboot', r'\bcap\b', 'coverall')),
    ('Syringes & Needles', R('syringe', 'needle', 'cannula', 'scalp vein', 'lancet', 'iv set', 'infusion set', 'giving set')),
    ('Catheters & Tubes', R('catheter', r'\btube', 'urine bag', 'drain', 'airway', 'suction')),
    ('Bandages, Gauze & Wound Care', R('bandage', 'gauze', 'plaster', 'cotton', 'dressing', 'crepe', r'\btape\b')),
    ('Surgical Supply & Blades', R('blade', 'suture', 'scalpel', 'surgical', 'catgut', 'vicryl', 'nylon', 'chromic')),
    ('Orthopedic Support', R('splint', 'support', r'\bcast\b', 'collar', 'crutch')),
]
REA = [
    ('Rapid Diagnostic Test Kit', R('test kit', r'\brdt\b', 'rapid', 'test strip', 'hcg', 'hiv 1', 'hbsag', 'hcv')),
    ('Blood Bank Reagent', R('blood group', 'anti-a', 'anti a', 'anti-b', 'anti-d', 'cross', 'coomb')),
    ('Urinalysis & Staining Reagent', R('urine', 'stain', 'giemsa', r'\bgram\b', 'ziehl', 'methylene', 'fuchsin', 'crystal violet')),
    ('Clinical Chemistry Reagent', R('glucose', 'creatin', 'urea', r'\balt\b', r'\bast\b', 'bilirub', 'cholest', 'triglyc', 'albumin', 'chemistry')),
]

def pick(rules, text, default):
    for name, rx in rules:
        if rx.search(text):
            return name
    return default

def clean(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()

added = []
for x in chk['direct'] + chk['directRetired']:
    g = x['g'].lower()
    if g in have:
        continue
    code = ctype.get(str(x['itemSn']))
    text = ' '.join(clean(v) for v in (x.get('generic'), x.get('name'), x.get('product')))
    if code == 'P' or (code is None and x.get('dosage')):
        category, sub = 'Medicine', pick(MED, text, 'General Medicine')
    elif code == 'S' or code is None:
        category, sub = 'Supply', pick(SUP, text, 'Consumable & Disposables')
    elif code == 'R':
        category, sub = 'Reagent', pick(REA, text, 'Other Reagent')
    else:  # Medical Equipments
        category, sub = 'Other', 'General'
    name = clean(x.get('generic')) or clean(x['name']).split('-')[0]
    strength = clean(x.get('strength'))
    if strength.lower() in ('none', 'null'):
        strength = ''
    added.append({'uuid': x['g'], 'name': name, 'strength': strength, 'category': category, 'subcategory': sub,
                  'isRestricted': False, 'restrictionTag': '', 'requiredPrivilege': '', 'restrictionNote': '', 'retired': False})

print('catalogue items now:', len(cat['items']), '| Dagu items missing from it:', len(added))
print('by category:', dict(collections.Counter(a['category'] for a in added)))
for c in ('Medicine', 'Supply', 'Reagent', 'Other'):
    print(' ', c, dict(collections.Counter(a['subcategory'] for a in added if a['category'] == c)))
for a in [a for a in added if 'glove' in a['name'].lower()][:6] + added[:4]:
    print('   e.g.', a['category'], '/', a['subcategory'], '|', a['name'], '|', a['strength'])

if APPLY:
    bak = CAT + '.bak_dagu_items_' + time.strftime('%Y%m%d-%H%M')
    shutil.copy(CAT, bak)
    for a in added:
        cat['items'][a['uuid']] = a
    cat['updatedAt'] = datetime.datetime.utcnow().isoformat() + 'Z'
    tmp = CAT + '.new'
    open(tmp, 'w', encoding='utf-8').write(json.dumps(cat, indent=2, ensure_ascii=False) + '\n')
    json.load(open(tmp, encoding='utf-8'))
    shutil.copymode(CAT, tmp)
    import os
    os.replace(tmp, CAT)
    print('APPLIED: catalogue now has', len(cat['items']), 'items; backup', bak)
else:
    print('DRY RUN (nothing written). Run with --apply to add them.')

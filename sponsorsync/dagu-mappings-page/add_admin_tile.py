import json, collections, shutil, time
f = '/opt/emr/config/openmrs/apps/admin/extension.json'
d = json.load(open(f), object_pairs_hook=collections.OrderedDict)
if 'daguMappings' in d:
    print('admin tile already present')
else:
    shutil.copy(f, f + '.bak_daguMappings_' + time.strftime('%Y%m%d-%H%M'))
    d['daguMappings'] = collections.OrderedDict([
        ('id', 'bahmni.admin.daguMappings'), ('extensionPointId', 'org.bahmni.admin.dashboard'), ('type', 'link'),
        ('extensionParams', {}), ('label', 'Dagu Mappings'), ('url', '/eapts/#!/dagu-mappings'), ('icon', 'fa-random'),
        ('order', 25), ('requiredPrivilege', 'app:admin')])
    open(f, 'w').write(json.dumps(d, indent=4) + '\n')
    json.load(open(f))
    print('admin tile added; tiles:', len(d))

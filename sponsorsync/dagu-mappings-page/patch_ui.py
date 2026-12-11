import sys, os, shutil
root = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
def rd(p): return open(os.path.join(root,p), encoding='utf-8').read()
def wr(p,s):
    f=os.path.join(root,p); t=f+'.new'
    open(t,'w',encoding='utf-8',newline='').write(s)
    try: shutil.copymode(f,t)
    except Exception: pass
    os.replace(t,f)
def put(rel):
    src=os.path.join(here,rel); dst=os.path.join(root,rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.exists(dst): wr(rel, open(src,encoding='utf-8').read())
    else: shutil.copy(src,dst)
for rel in ['modules/diagnoses.js','routes/daguMappings.js','eapts-ui/controllers/daguMappingsController.js','eapts-ui/views/daguMappings.html']: put(rel)
p='routes/index.js'; s=rd(p)
if 'daguMappings' not in s:
    a='module.exports = router;'
    assert s.count(a)==1, 'routes anchor'
    s=s.replace(a,"// ==================== Dagu Mappings (all mappings, one page) ====================\nrouter.use('/dagu-mappings', require('./daguMappings'));\n\n"+a)
    wr(p,s)
p='eapts-ui/app.js'; s=rd(p)
if 'daguMappings' not in s:
    a="""            .state('sponsorMappings', {"""
    assert a in s, 'app anchor'
    s=s.replace(a,"""            .state('daguMappings', {
                url: '/dagu-mappings?tab',
                templateUrl: 'views/daguMappings.html',
                controller: 'EaptsDaguMappingsController'
            })
"""+a)
    wr(p,s)
p='eapts-ui/index.html'; s=rd(p)
if 'daguMappings' not in s:
    a='<a ui-sref="prescriptionMappings" class="nav-link">Mappings</a>'
    assert a in s, 'nav anchor'
    s=s.replace(a,'<a ui-sref="daguMappings" class="nav-link"><strong>Dagu Mappings</strong></a>\n            '+a)
    a='<script src="controllers/sponsorMappingsController.js'
    assert a in s, 'script anchor'
    i=s.index(a); j=s.index('\n',i)
    s=s[:j+1]+'    <script src="controllers/daguMappingsController.js?v=1"></script>\n'+s[j+1:]
    wr(p,s)
print('ui patched', root)

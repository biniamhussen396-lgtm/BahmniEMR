import sys, os, shutil, re
root = sys.argv[1]
def rd(p): return open(os.path.join(root,p), encoding='utf-8').read()
def wr(p,s):
    f=os.path.join(root,p); t=f+'.new'
    open(t,'w',encoding='utf-8',newline='').write(s)
    try: shutil.copymode(f,t)
    except Exception: pass
    os.replace(t,f)
# daguClient: getDiagnosisTypes
p='modules/daguClient.js'; s=rd(p)
if 'getDiagnosisTypes' not in s:
    a="function getPatientSponsors() {\n  return requestWithRetry('GET', '/api/Patient/Sponsor');\n}\n"
    assert a in s, 'anchor daguClient fn'
    s=s.replace(a, a+"\nfunction getDiagnosisTypes() {\n  return requestWithRetry('GET', '/api/Lookup/DiagnosisType', null, { timeout: 60000 });\n}\n")
    s=re.sub(r"(\n\s*)getPatientSponsors,", r"\1getPatientSponsors,\1getDiagnosisTypes,", s, count=1)
    assert 'getDiagnosisTypes,' in s, 'export'
    wr(p,s)
# daguKeys: daguIdFor falls back to the Dagu diagnosis list
p='modules/daguKeys.js'; s=rd(p)
if 'daguIdForRowguid' not in s:
    a="  } catch (e) {}\n  return null\n}"
    assert s.count(a)==1, 'anchor daguKeys'
    s=s.replace(a, "  } catch (e) {}\n  if (cat === 'diagnosis') {\n    try { const id = await require('./diagnoses').daguIdForRowguid(daguRowguid); if (id) return Number(id) } catch (e) {}\n  }\n  return null\n}")
    wr(p,s)
# mapping.js
p='modules/mapping.js'; s=rd(p)
if "require('./diagnoses')" not in s:
    a="        prescriptionDate: head.prescriptionDate,\n        _meta: {\n"
    assert a in s, 'anchor meta'
    s=s.replace(a, a+"          encounterUuid: head.rowGuid,\n")
    old="""      for (const d of item.prescriptionDiagnosis || []) {
        if (d.diagnosisTypeId) d.diagnosisTypeId = await daguKeys.resolveKey('diagnosis', d.diagnosisTypeId);
      }"""
    new="""      // Diagnoses from the OpenMRS encounter (or visit): coded and free-text.
      await require('./diagnoses').applyToItem(item);
      const keptDx = [];
      const droppedDx = [];
      for (const d of item.prescriptionDiagnosis || []) {
        if (!d.diagnosisTypeId) continue;
        try { d.diagnosisTypeId = await daguKeys.resolveKey('diagnosis', d.diagnosisTypeId); keptDx.push(d); }
        catch (e) { droppedDx.push(d.diagnosisTypeId); winston.warn('[diagnosis] not sent as a diagnosis (' + e.message + ')'); }
      }
      item.prescriptionDiagnosis = keptDx;
      if (droppedDx.length && item._meta.diagnoses) item._meta.diagnoses.dropped = droppedDx;"""
    assert old in s, 'anchor dx loop'
    s=s.replace(old,new)
    wr(p,s)
wr('modules/diagnoses.js', open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'diagnoses.js'),encoding='utf-8').read()) if os.path.exists(os.path.join(root,'modules/diagnoses.js')) else shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)),'diagnoses.js'), os.path.join(root,'modules/diagnoses.js'))
print('patched', root)

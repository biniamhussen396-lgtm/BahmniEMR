// Merge new CreditCompany -> Dagu sponsor entries into eAPTs sponsor-mapping.json (keeps existing entries).
const fs=require('fs'); const {call}=require('/tmp/sp4tmp.js');
const FILE='/app/sponsor-mapping.json'; const add=JSON.parse(fs.readFileSync('/tmp/sponsor-entries.json','utf8'));
(async()=>{
 const g=await call('GET','/api/Patient/Sponsor'); if(g.status!==200) throw new Error('Dagu sponsor list failed '+g.status);
 const dagu=new Map(g.body.model.map(s=>[Number(s.id),s]));
 const bad=Object.values(add).filter(e=>{const s=dagu.get(Number(e.daguSponsorId));return !s||s.name.trim()!==e.daguSponsorName});
 if(bad.length){console.log('ABORT: these sponsors do not match Dagu:',JSON.stringify(bad.slice(0,10)));process.exit(1)}
 const map=JSON.parse(fs.readFileSync(FILE,'utf8')); let added=0,kept=0;
 for(const [k,v] of Object.entries(add)){ if(map[k]){kept++;continue} map[k]=v; added++; }
 fs.writeFileSync(FILE,JSON.stringify(map,null,2));
 console.log('mapping entries added',added,'already present (kept)',kept,'| total entries',Object.keys(map).length);
 delete require.cache[require.resolve('/app/modules/sponsorMapping')];
 const sm=require('/app/modules/sponsorMapping'); const k=Object.keys(add)[0];
 console.log('lookup test:',add[k].openmrsName,'->',JSON.stringify(sm.lookup(k)));
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});

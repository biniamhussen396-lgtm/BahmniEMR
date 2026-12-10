const {call}=require('/tmp/sp4tmp.js'); const fs=require('fs');
const list=JSON.parse(fs.readFileSync('/tmp/sponsors.json','utf8'));
const APPLY=process.argv.includes('--apply'); const LIMIT=+(process.argv.find(a=>a.startsWith('--limit='))||'--limit=99999').split('=')[1];
(async()=>{
 const g=await call('GET','/api/Patient/Sponsor'); if(g.status!==200) throw new Error('list failed '+g.status);
 const have=new Map(g.body.model.map(s=>[s.name.trim().toLowerCase(),s]));
 console.log('Dagu sponsors before:',have.size,'| mode',APPLY?'APPLY':'DRY RUN');
 const log=[]; let made=0,skip=0,err=0,tried=0;
 for(const x of list){
   if(have.has(x.name.toLowerCase())){skip++;log.push({name:x.name,result:'exists',id:have.get(x.name.toLowerCase()).id});continue}
   if(tried>=LIMIT) break; tried++;
   if(!APPLY){made++;continue}
   const r=await call('POST','/api/Patient/Sponsor',{name:x.name,isActive:true,phoneNumber:'+251 90 000 0000',createdBy:1,modifiedBy:1});
   if(r.status===200 && r.body && r.body.result===0){made++;log.push({name:x.name,result:'created',id:r.body.model&&r.body.model.id,openmrs_uuids:x.uuids})}
   else{err++;log.push({name:x.name,result:'error',status:r.status,body:JSON.stringify(r.body).slice(0,300)});console.log('ERR',x.name,r.status,JSON.stringify(r.body).slice(0,300))}
 }
 const g2=await call('GET','/api/Patient/Sponsor'); console.log('created',made,'already in Dagu',skip,'errors',err,'| Dagu sponsors after:',g2.body.model.length);
 fs.writeFileSync('/tmp/sponsor_sync_log.json',JSON.stringify(log,null,1));
 if(APPLY&&LIMIT<5) console.log('sample created:',JSON.stringify(g2.body.model.filter(s=>!have.has(s.name.trim().toLowerCase())).map(s=>({id:s.id,name:s.name,isActive:s.isActive}))));
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});

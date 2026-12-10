'use strict'
const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs')
const emr = require('./emr')
const mapping = require('./mapping')
const MASK = new Set(['firstName','middleName','lastName','phoneNumber','houseNumber','insuranceNumber','prescriber_firstName','prescriber_middleName','prescriber_lastName'])
function mask(o){ if(Array.isArray(o)) return o.map(mask); if(o&&typeof o==='object'){const r={}; for(const [k,v] of Object.entries(o)) r[k]=MASK.has(k)&&v?'***':mask(v); return r} return o }
async function main(){
  const wanted=process.argv[2]
  const cp=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../orderNumber.json'),'utf8'))
  const last=Number(cp.orderNumber)||0
  const res=await emr.get(process.env.API+'&orderNumber='+last)
  const rows=typeof res.body==='string'?JSON.parse(res.body):res.body
  const groups={}
  for(const r of rows){ if(Number(r.orderNumber)>last)(groups[r.rowGuid]=groups[r.rowGuid]||[]).push(r) }
  const keys=Object.keys(groups)
  console.log('checkpoint orderNumber:',last,'| pending encounters:',keys.length)
  const enc=wanted||keys[0]
  if(!enc||!groups[enc]){console.log('No pending encounter found');return}
  console.log('encounter:',enc,'| order rows:',groups[enc].length)
  const items=await mapping.mappingRequest({[enc]:groups[enc]})
  const p={...items[0]}; delete p._meta
  console.log(JSON.stringify(mask(p),null,2))
}
main().catch(e=>{console.error('ERROR:',e.message);process.exitCode=1})

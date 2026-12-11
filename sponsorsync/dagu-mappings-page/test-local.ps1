$base='http://localhost:3005/eapts/dagu-mappings'
foreach($t in 'types','dispensingUnits','loginRules','drugs','sponsors','paymentTypes','patientTypes','frequencyTypes','administrations','diagnosisTypes','diagnosisNames'){
  try { $r = Invoke-RestMethod -TimeoutSec 90 "$base/$t" } catch { "{0,-16} HTTP ERROR {1} {2}" -f $t, $_.Exception.Message, $_.ErrorDetails.Message; continue }
  if ($t -eq 'types') { 'tabs: ' + (($r.types | % { "$($_.key)=$($_.count)" }) -join ', '); continue }
  $rows=@($r.rows); $nm=@($rows | ? { -not $_.daguName }).Count
  $ex = if ($rows.Count) { "e.g. $($rows[0].emrName) -> $($rows[0].daguName)" } else { '' }
  "{0,-16} rows={1} noDaguName={2} options={3} omrsOptions={4} {5} {6}" -f $t,$rows.Count,$nm,(@($r.options).Count),(@($r.openmrsOptions).Count),$r.note,$ex
}
foreach($q in @(@('diagnosisNames','dagu','atopic'),@('drugs','dagu','ceftriax'),@('drugs','openmrs','ceftriax'),@('diagnosisTypes','openmrs','tinea'))){
  try { $r = Invoke-RestMethod -TimeoutSec 90 "$base/$($q[0])/search?side=$($q[1])&q=$($q[2])"; "search {0} {1} '{2}': {3}" -f $q[0],$q[1],$q[2],((@($r.results) | select -First 3 | % { $_.name }) -join ' | ') } catch { "search $q ERROR $($_.ErrorDetails.Message)" }
}
'view ' + (Invoke-WebRequest -UseBasicParsing http://localhost:3005/eapts/views/daguMappings.html).StatusCode

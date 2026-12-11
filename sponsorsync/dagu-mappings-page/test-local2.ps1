$base='http://localhost:3005/eapts/dagu-mappings'
foreach($q in 'amox','para','fever','malaria'){ foreach($t in 'drugs','diagnosisTypes'){
  try { $r = Invoke-RestMethod -TimeoutSec 60 "$base/$t/search?side=openmrs&q=$q"; "omrs {0} '{1}': {2}" -f $t,$q,((@($r.results) | select -First 3 | % { $_.name }) -join ' | ') } catch { "omrs $t $q ERROR $($_.ErrorDetails.Message)" } } }
# write test: add a typed-diagnosis alias, read it back, remove it
$dx = (Invoke-RestMethod "$base/diagnosisNames/search?side=dagu&q=atopic%20eczema").results[0]
"pick: $($dx.name) $($dx.rowguid)"
$body = @{ key='AD'; emrName='AD'; daguRowguid=$dx.rowguid } | ConvertTo-Json
try { (Invoke-RestMethod -Method Post -ContentType 'application/json' -Body $body "$base/diagnosisNames").message } catch { "save ERROR $($_.ErrorDetails.Message)" }
$rows = (Invoke-RestMethod "$base/diagnosisNames").rows; "after save: " + (($rows | % { "$($_.key)=$($_.emrName)->$($_.daguName)" }) -join '; ')
try { "remove: " + (Invoke-RestMethod -Method Post -ContentType 'application/json' -Body (@{key='ad'}|ConvertTo-Json) "$base/diagnosisNames/remove").removed } catch { "remove ERROR $($_.ErrorDetails.Message)" }
"after remove: " + @((Invoke-RestMethod "$base/diagnosisNames").rows).Count
# validation errors
try { Invoke-RestMethod -Method Post -ContentType 'application/json' -Body (@{key='x';daguRowguid='nope'}|ConvertTo-Json) "$base/paymentTypes" } catch { "bad input -> " + $_.ErrorDetails.Message }
try { Invoke-RestMethod -Method Post -ContentType 'application/json' -Body (@{key='__default__'}|ConvertTo-Json) "$base/sponsors/remove" } catch { "remove default -> " + $_.ErrorDetails.Message }
Get-ChildItem C:\Users\COMPUTER\Documents\emr\emr-eAPTs\local\mapping-backups, C:\Users\COMPUTER\Documents\emr\emr-eAPTs\mapping-backups -ErrorAction SilentlyContinue | select -ExpandProperty FullName

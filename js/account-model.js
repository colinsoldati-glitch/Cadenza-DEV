// Pure migration functions: stable historical IDs and idempotent exact duplicate handling.
export function mergeLegacyAbsences(canonical,legacy,ens,mid){
  const merged={...canonical};
  for(const [id,value] of Object.entries(legacy||{})){
    if(!value||typeof value!=='object')continue;
    const equal=u=>u.startDate===value.startDate&&u.endDate===value.endDate&&(u.reason||'')===(value.reason||'');
    if(Object.values(merged).some(equal))continue;
    let key=id;if(merged[key]){key=`legacy_${ens}_${mid}_${id}`;while(merged[key]&&!equal(merged[key]))key+='x';}
    merged[key]={...value,id:key};
  }return merged;
}
export function absenceWrites(uid,links,changes){
  const writes={};for(const [id,value] of Object.entries(changes)){
    writes[`accounts/${uid}/absences/${id}`]=value;
    for(const [ens,mid] of Object.entries(links))writes[`ensembles/${ens}/members/${mid}/unavailabilities/${id}`]=value;
  }return writes;
}

// Read-only, deterministic projections for the global dashboard.
export function projectHub(data,today){
 const sort=(a,b)=>`${a.date}${a.startTime||''}`.localeCompare(`${b.date}${b.startTime||''}`)||a.ens.localeCompare(b.ens)||String(a.id).localeCompare(String(b.id));
 return {
  events:data.flatMap(({id,d})=>Object.values(d?.rehearsals||{}).filter(r=>r?.date>=today).map(r=>({...r,ens:id,ensemble:d.name}))).sort(sort),
  pending:data.flatMap(({id,s,d})=>Object.values(d?.polls||{}).filter(p=>p?.date>=today&&!p.votes?.[s.memberId]).map(p=>({...p,ens:id,ensemble:d.name}))).sort(sort)
 };
}
// Keep group records and votes intact; delete private account data and personal
// availability replicas, turn off alerts, and release a departing manager role.
// An opaque marker prevents the historical profile being claimed by someone else.
export function accountDeletionWrites(uid,groups){
 const writes={[`accounts/${uid}`]:null};
 for(const {id,mid,d,owner} of groups){
  if(owner!==uid||!d?.members?.[mid])continue;
  const base=`ensembles/${id}/members/${mid}`;
  writes[`${base}/pushEnabled`]=false;
  writes[`${base}/fcmToken`]=null;
  writes[`${base}/unavailabilities`]=null;
  writes[`profileOwners/${id}/${mid}`]='__deleted__';
  if(d.memberManagerId===mid)writes[`ensembles/${id}/memberManagerId`]=null;
 }
 return writes;
}

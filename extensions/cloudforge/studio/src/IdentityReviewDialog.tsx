import { useEffect, useRef } from 'react';
import { identityIssues, identityReview } from './identityReview.ts';
import type { Architecture } from './model.ts';

export function IdentityReviewDialog({architecture,destroy,close}:{architecture:Architecture;destroy:boolean;close:(accept:boolean)=>void}) {
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
 const issues=identityIssues(architecture);
 return <dialog ref={ref} className="identity-review" aria-labelledby="identity-heading" onCancel={e=>{e.preventDefault();close(false);}}>
  <h2 id="identity-heading">Review identity scope</h2>
  <p>These items belong to this architecture. Review the actual changes in the saved plan before approving {destroy?'destruction':'deployment'}.</p>
  <ul>{identityReview(architecture).map(item=><li key={item.id}>{item.purpose} · {item.provider} · {item.type}
   {item.role && <div>Role · {item.role}</div>}
   {item.references.length>0 && <small>{item.references.join(' · ')}</small>}</li>)}</ul>
  {issues.map((issue,i)=><p key={i}>{issue.severity==='error'?'Blocked':'Review'} · {issue.message}</p>)}
  <button type="button" onClick={()=>close(false)}>Back to Studio</button>
  <button type="button" disabled={issues.some(i=>i.severity==='error')} onClick={()=>close(true)}>Continue to {destroy?'destroy ':''}plan</button>
 </dialog>;
}

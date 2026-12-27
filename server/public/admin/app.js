/* Customer UI keeps only its CSRF token in memory; the session cookie is HttpOnly. */
(()=>{
  let csrf='',account;const byId=id=>document.getElementById(id);
  const message=value=>{byId('notice').textContent=value;};
  async function request(path,{method='GET',body}={}){const response=await fetch('/api/v1/admin'+path,{method,credentials:'same-origin',cache:'no-store',headers:{...(body?{'content-type':'application/json'}:{}),...(method!=='GET'?{'x-csrf-token':csrf}:{})},body:body?JSON.stringify(body):undefined});const result=await response.json();if(!response.ok)throw new Error(result.error?.message||'Request failed');return result.data;}
  async function run(operation){message('');try{await operation();}catch(error){message(error.message);}}
  function node(tag,text){const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;}
  function action(label,operation){const button=node('button',label);button.type='button';button.onclick=()=>{if(button.disabled)return;button.disabled=true;run(operation).finally(()=>{button.disabled=false;});};return button;}
  function showKey(value){byId('new-key').textContent=value.key;byId('credential').hidden=false;byId('credential').scrollIntoView({behavior:'smooth'});}
  function session(value){csrf=value.csrfToken;account=value.admin;byId('identity').textContent=`${account.email} · ${account.role}`;byId('login').hidden=true;byId('dashboard').hidden=false;byId('logout').hidden=false;byId('application-form').hidden=account.role==='viewer';}
  async function load(){
    const data=await request('/applications');byId('applications').replaceChildren();
    for(const application of data.applications){
      const card=node('section');card.className='application';card.dataset.applicationId=application.id;card.append(node('h2',application.name),node('p','Application ID: '+application.id));
      const keyList=node('ul');async function refreshKeys(){const data=await request(`/applications/${application.id}/keys`);keyList.replaceChildren();for(const key of data.keys){const row=node('li',`${key.id} · expires ${key.expiresAt} · ${key.revokedAt?'revoked':'active'}`);if(!key.revokedAt&&account.role!=='viewer')row.append(action('Revoke key',async()=>{await request(`/applications/${application.id}/keys/${key.id}`,{method:'DELETE'});await refreshKeys();message('Key revoked. Existing user tokens require separate device/session revocation.');}));keyList.append(row);}}
      if(account.role!=='viewer')card.append(action('Generate 30-day API key',async()=>{showKey(await request(`/applications/${application.id}/keys`,{method:'POST',body:{expiresInDays:30}}));await refreshKeys();}));
      card.append(keyList);await refreshKeys();
      const label=node('label','Allowed user pairs (JSON array; empty denies calls)'),input=node('textarea');input.value=JSON.stringify(application.policy.allowedPairs||[]);input.setAttribute('aria-label','Allowed user pairs for '+application.name);input.disabled=account.role==='viewer';label.append(input);card.append(label);
      if(account.role!=='viewer')card.append(action('Save calling policy',async()=>{await request(`/applications/${application.id}/policy`,{method:'POST',body:{allowedPairs:JSON.parse(input.value)}});message('Application calling policy saved.');}));
      byId('applications').append(card);
    }
  }
  byId('login-form').onsubmit=event=>{event.preventDefault();run(async()=>{const password=byId('password').value;byId('password').value='';session(await request('/login',{method:'POST',body:{email:byId('email').value,password}}));await load();});};
  byId('application-form').onsubmit=event=>{event.preventDefault();run(async()=>{await request('/applications',{method:'POST',body:{name:byId('application-name').value}});byId('application-name').value='';await load();});};
  byId('dismiss-key').onclick=()=>{byId('new-key').textContent='';byId('credential').hidden=true;};
  byId('logout').onclick=()=>run(async()=>{await request('/logout',{method:'POST'});csrf='';account=null;byId('dashboard').hidden=true;byId('applications').replaceChildren();byId('login').hidden=false;byId('logout').hidden=true;byId('new-key').textContent='';byId('credential').hidden=true;});
  request('/session').then(async value=>{session(value);await load();}).catch(()=>{});
})();

const {test}=require('node:test');const assert=require('node:assert/strict');
const http=require('node:http'),{randomUUID,randomBytes}=require('node:crypto');
const {Pool}=require('pg'),{createClient}=require('redis'),jwt=require('jsonwebtoken');
const {createApp}=require('../app'),{createRuntime}=require('../config/runtime');
const {createCustomerAdmin}=require('../services/admin.service');
const {createExternalHost}=require('../../examples/external-host/server');
const {verifyWebhook}=require('../../packages/sdk-server');
test('C6 customer tenant onboarding, unrelated API-only host and durable signed webhook acceptance',{
  skip:!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL,timeout:60000
},async t=>{
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL}),redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});await redis.connect();
  const origin='http://127.0.0.1:5190',password=randomBytes(24).toString('base64url'),tenants=[],receipts=new Set(),sent=[];let failDelivery=true;
  const runtime=createRuntime(pool,redis,{signingKey:randomBytes(48),webhookEncryptionKey:randomBytes(32),namespace:'c6:'+randomUUID(),origins:[origin,'http://tenant-app.example'],adminOrigins:[origin],
    webhookResolve:async()=>{},webhookSend:async(url,body,headers)=>{sent.push({url,body,headers});if(failDelivery)throw new Error('Test retry');}});
  const server=http.createServer(createApp(pool,runtime));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;let external;
  async function request(path,{method='GET',body,cookie,csrf,key,sendOrigin=origin}={}){const response=await fetch(base+'/api/v1'+path,{method,headers:{origin:sendOrigin,...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...(csrf?{'x-csrf-token':csrf}:{}),...(key?{authorization:'Bearer '+key}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
  let owner,other,viewer,session,otherSession,app,key,subscription,rotated;
  try{
    for(const role of ['owner','owner','viewer']){const row=await createCustomerAdmin(pool,{email:randomUUID()+'@example.test',password,tenantId:role==='viewer'?owner.tenantId:undefined,role});if(role==='viewer')viewer=row;else if(!owner){owner=row;tenants.push(row.tenantId);}else{other=row;tenants.push(row.tenantId);}}
    await t.test('customer login, secure cookie contract, CSRF and default-deny application policy',async()=>{
      assert.equal((await request('/admin/login',{method:'POST',sendOrigin:'http://tenant-app.example',body:{email:owner.email,password}})).status,403);
      assert.equal((await request('/admin/login',{method:'POST',body:{email:owner.email,password:'wrong'}})).status,401);
      const login=await request('/admin/login',{method:'POST',body:{email:owner.email,password}});assert.equal(login.status,200);session={cookie:login.cookie,csrf:login.body.data.csrfToken};assert.ok(session.cookie.startsWith('calling_admin='));
      const next=await request('/admin/login',{method:'POST',body:{email:other.email,password}});otherSession={cookie:next.cookie,csrf:next.body.data.csrfToken};
      assert.equal((await request('/admin/applications',{method:'POST',cookie:session.cookie,body:{name:'forged'}})).status,403);
      const created=await request('/admin/applications',{...session,method:'POST',body:{name:'Inventory product'}});assert.equal(created.status,201);app=created.body.data;assert.deepEqual(app.policy,{});
      assert.equal((await request(`/admin/applications/${app.id}/keys`,otherSession)).status,404);
      const issued=await request(`/admin/applications/${app.id}/keys`,{...session,method:'POST',body:{expiresInDays:30}});assert.equal(issued.status,201);key=issued.body.data;
      const listed=await request(`/admin/applications/${app.id}/keys`,session);assert.equal(listed.status,200);assert.ok(!JSON.stringify(listed.body).includes(key.key));assert.ok(!JSON.stringify(listed.body).includes('secret_hash'));
      const view=await request('/admin/login',{method:'POST',body:{email:viewer.email,password}});assert.equal((await request('/admin/applications',{cookie:view.cookie,csrf:view.body.data.csrfToken,method:'POST',body:{name:'No rights'}})).status,403);
    });
    await t.test('unrelated inventory JWT identity exchanges scoped tokens through REST without a calling SDK',async()=>{
      const identityKey=randomBytes(48);external=createExternalHost({identityKey,callingApiUrl:base,callingApiKey:key.key,apiOnly:true});await new Promise(resolve=>external.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+external.address().port+'/calling/session';
      async function employee(userId,extra={}){const token=jwt.sign({callingEnabled:true},identityKey,{algorithm:'HS256',issuer:'inventory-identity',audience:'inventory-host',subject:userId,expiresIn:60});const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({deviceId:randomUUID(),platform:'web',...extra})});return {status:response.status,body:await response.json()};}
      const a=await employee('inventory:employee:42'),b=await employee('inventory:employee:77');assert.equal(a.status,200);assert.ok(!JSON.stringify(a.body).includes(key.key));assert.equal((await employee('inventory:employee:42',{userId:'forged'})).status,403);
      const create=async()=>{const response=await fetch(base+'/api/v1/calls',{method:'POST',headers:{authorization:'Bearer '+a.body.data.accessToken,'content-type':'application/json','idempotency-key':randomUUID()},body:JSON.stringify({peerIds:['inventory:employee:77'],kind:'audio',mode:'online'})});return {status:response.status,body:await response.json()};};
      assert.equal((await create()).status,403);
      assert.equal((await request(`/admin/applications/${app.id}/policy`,{...session,method:'POST',body:{allowedPairs:[['inventory:employee:42','inventory:employee:77']]}})).status,200);
      const sub=await request('/webhooks/subscriptions',{key:key.key,method:'POST',body:{url:'https://receiver.example/hook',events:['call:invite','call:cancel']}});assert.equal(sub.status,201);subscription=sub.body.data;
      const stored=(await pool.query('SELECT secret_encrypted FROM webhook_subscriptions WHERE tenant_id=$1 AND id=$2',[owner.tenantId,subscription.id])).rows[0];assert.ok(!stored.secret_encrypted.includes(Buffer.from(subscription.secret)));
      const call=await create();assert.equal(call.status,201);assert.equal((await pool.query('SELECT count(*)::int AS count FROM webhook_deliveries WHERE tenant_id=$1',[owner.tenantId])).rows[0].count,1);
    });
    await t.test('durable retry, secret rotation, exact raw verification, replay protection and app isolation',async()=>{
      await runtime.webhooks.dispatch();let delivery=(await pool.query('SELECT * FROM webhook_deliveries WHERE tenant_id=$1',[owner.tenantId])).rows[0];assert.equal(delivery.attempts,1);assert.equal(delivery.delivered_at,null);
      rotated=(await request(`/webhooks/subscriptions/${subscription.id}/rotate-secret`,{key:key.key,method:'POST'})).body.data;assert.notEqual(rotated.secret,subscription.secret);
      await pool.query('UPDATE webhook_deliveries SET next_attempt_at=now() WHERE tenant_id=$1',[owner.tenantId]);failDelivery=false;await runtime.webhooks.dispatch();delivery=(await pool.query('SELECT * FROM webhook_deliveries WHERE tenant_id=$1',[owner.tenantId])).rows[0];assert.equal(delivery.attempts,2);assert.ok(delivery.delivered_at);assert.equal(sent[0].body,sent[1].body);
      const message=sent[1],claimEvent=async({eventId})=>{if(receipts.has(eventId))return false;receipts.add(eventId);return true;};
      const event=await verifyWebhook({...message,secret:rotated.secret,claimEvent,applicationId:app.id,tenantId:owner.tenantId});assert.equal(event.type,'call:invite');await assert.rejects(verifyWebhook({...message,secret:rotated.secret,claimEvent}),{code:'WEBHOOK_REPLAY'});
      const foreign=await request('/admin/applications',{...otherSession,method:'POST',body:{name:'Other tenant'}});const otherKey=(await request(`/admin/applications/${foreign.body.data.id}/keys`,{...otherSession,method:'POST',body:{}})).body.data;
      assert.equal((await request(`/webhooks/subscriptions/${subscription.id}/rotate-secret`,{key:otherKey.key,method:'POST'})).status,404);assert.deepEqual((await request('/webhooks/subscriptions',{key:otherKey.key})).body.data.subscriptions,[]);
      const listing=(await request('/webhooks/subscriptions',{key:key.key})).body.data;assert.ok(!JSON.stringify(listing).includes(rotated.secret));assert.equal((await request('/webhooks/deliveries',{key:key.key})).body.data.deliveries[0].attempts,2);
      await pool.query('UPDATE webhook_deliveries SET delivered_at=NULL,attempts=7,next_attempt_at=now() WHERE tenant_id=$1',[owner.tenantId]);failDelivery=true;await runtime.webhooks.dispatch();assert.ok((await pool.query('SELECT failed_at FROM webhook_deliveries WHERE tenant_id=$1',[owner.tenantId])).rows[0].failed_at);const before=sent.length;await runtime.webhooks.dispatch();assert.equal(sent.length,before);
      assert.equal((await request(`/webhooks/subscriptions/${subscription.id}`,{key:key.key,method:'DELETE'})).status,200);
      assert.equal((await request(`/admin/applications/${app.id}/keys/${key.id}`,{...session,method:'DELETE'})).status,200);assert.equal((await request('/application',{key:key.key})).status,401);
      assert.equal((await request('/admin/logout',{...session,method:'POST'})).status,200);assert.equal((await request('/admin/session',session)).status,401);
    });
  }finally{
    if(external)await new Promise(resolve=>external.close(resolve));await new Promise(resolve=>server.close(resolve));
    for(const tenantId of tenants)for(const table of ['webhook_deliveries','calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','webhook_subscriptions','applications','tenants'])await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[tenantId]);
    await redis.quit();await pool.end();
  }
});

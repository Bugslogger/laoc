const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {publicAddress,resolveDestination,sendWebhook}=require('../services/webhook-destination');
test('webhook destinations reject private, mapped, reserved and mixed DNS addresses',async()=>{
  for(const address of ['127.0.0.1','0.0.0.0','10.0.0.1','172.16.0.1','192.168.1.1','169.254.169.254','100.64.0.1','198.18.0.1','192.0.0.8','192.0.2.1','::1','::ffff:127.0.0.1','::ffff:192.0.0.8','fc00::1','fe80::1','2001:db8::1','3fff::1','64:ff9b::7f00:1','2002:7f00:1::'])assert.equal(publicAddress(address),false,address);
  assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);
  for(const url of ['http://example.com/hook','https://user:pass@example.com/hook','https://example.com:444/hook','https://127.0.0.1/hook','https://[::1]/hook'])await assert.rejects(resolveDestination(url),error=>error.code==='WEBHOOK_DESTINATION_FORBIDDEN');
  await assert.rejects(resolveDestination('https://receiver.example/hook',{lookup:async()=>[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}]}),{code:'WEBHOOK_DESTINATION_FORBIDDEN'});
});
test('webhook DNS resolution has a bounded deadline',async()=>{await assert.rejects(resolveDestination('https://receiver.example/hook',{timeoutMs:10,lookup:()=>new Promise(()=>{})}),{code:'WEBHOOK_DESTINATION_UNRESOLVED'});});
test('every webhook attempt revalidates DNS, pins connection lookup and rejects redirects',async()=>{
  let resolutions=0,connections=0;
  const lookup=async()=>[{address:++resolutions===1?'8.8.8.8':'127.0.0.1',family:4}];
  const request=(url,options,callback)=>{connections++;assert.equal(url.hostname,'receiver.example');assert.equal(options.agent,false);options.lookup(url.hostname,{},(error,address)=>{assert.equal(error,null);assert.equal(address,'8.8.8.8');});const req=new EventEmitter();req.end=()=>queueMicrotask(()=>callback({statusCode:302,destroy(){}}));req.destroy=error=>req.emit('error',error);return req;};
  await assert.rejects(sendWebhook('https://receiver.example/hook','{}',{}, {lookup,request}),{code:'WEBHOOK_HTTP_FAILED'});
  await assert.rejects(sendWebhook('https://receiver.example/hook','{}',{}, {lookup,request}),{code:'WEBHOOK_DESTINATION_FORBIDDEN'});assert.equal(connections,1);assert.equal(resolutions,2);
});

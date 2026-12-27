const fs=require('node:fs');
const path=require('node:path');
const { z }=require('zod');
const v=require('../validators/control');
const integration=require('../validators/integration');
const { commandPayloads }=require('@calling-internal/protocol');
const schema=value=>{const result=z.toJSONSchema(value);delete result.$schema;return result;};
const error={type:'object',required:['error'],properties:{error:{type:'object',required:['code','message','requestId','retryable'],properties:{code:{type:'string'},message:{type:'string'},requestId:{type:'string',format:'uuid'},retryable:{type:'boolean'}}}}};
const call={type:'object',required:['id','kind','mode','topology','state','revision','participants'],properties:{
  id:{type:'string',format:'uuid'},kind:{enum:['audio','video']},mode:{const:'online'},topology:{const:'p2p'},
  state:{enum:require('@calling-internal/protocol').CALL_STATES},revision:{type:'integer',minimum:0},initiatorId:{type:'string'},
  createdAt:{type:'string',format:'date-time'},answeredAt:{type:['string','null'],format:'date-time'},endedAt:{type:['string','null'],format:'date-time'},deadlineAt:{type:['string','null'],format:'date-time'},endReason:{type:['string','null']},
  participants:{type:'array',items:{type:'object',required:['userId','deviceId','role','state'],properties:{userId:{type:'string'},deviceId:{type:['string','null'],format:'uuid'},role:{enum:['initiator','member']},state:{enum:['ringing','invited','joining','connected','left','declined']}}}}
}};
const response=value=>({type:'object',required:['data'],properties:{data:value}});
const ref=name=>({$ref:'#/components/schemas/'+name});
const paths={};
function endpoint(route,method,summary,security,input,output,status=200,parameters=[]) {
  const operation={summary,operationId:method+route.replace(/[^a-zA-Z0-9]/g,'_'),security:security?[{[security]:[]}]:[],parameters,
    responses:{[status]:{description:'Success',content:{'application/json':{schema:response(output)}}}}};
  for(const code of [400,401,403,404,409,413,429,501,503])operation.responses[code]={description:({400:'Invalid request, schema, cursor, JSON or TLS',401:'Invalid, expired or revoked credential',403:'Scope, origin or policy denied',404:'Resource unavailable to principal',409:'State, idempotency, device or call conflict',413:'Payload exceeds 64 KB',429:'Rate or tenant quota exceeded',501:'Unsupported release-gated capability',503:'Dependency or TURN unavailable'})[code],content:{'application/json':{schema:ref('Error')}}};
  if(input)operation.requestBody={required:true,content:{'application/json':{schema:input}}};
  (paths[route]??={})[method]=operation;
}
const id={in:'path',name:'id',required:true,schema:{type:'string',format:'uuid'}};
const key={in:'header',name:'Idempotency-Key',required:true,schema:{type:'string',format:'uuid'},description:'Durable request ID shared with socket requestId; reuse only for an identical operation and device.'};
endpoint('/health/live','get','Process liveness; does not prove calling or dependency availability',null,null,{type:'object',properties:{status:{const:'ok'}}});
endpoint('/health/ready','get','PostgreSQL schema and Redis readiness',null,null,{type:'object',properties:{status:{const:'ready'}}});
endpoint('/api/v1/application','get','Application identity from server-only credential','ApplicationKey',null,{type:'object',properties:{tenantId:{type:'string',format:'uuid'},applicationId:{type:'string',format:'uuid'},keyId:{type:'string',format:'uuid'}}});
endpoint('/api/v1/applications','post','Operator creates an application and returns a new credential once','OperatorKey',schema(v.application),{type:'object',properties:{tenantId:{type:'string',format:'uuid'},applicationId:{type:'string',format:'uuid'},id:{type:'string',format:'uuid'},key:{type:'string'},expiresAt:{type:'string',format:'date-time'}}},201);
endpoint('/api/v1/tokens','post','Host backend exchanges its authenticated user/device for a scoped token','ApplicationKey',schema(v.token),{type:'object',properties:{accessToken:{type:'string'},tokenType:{const:'Bearer'},expiresAt:{type:'string',format:'date-time'}}},201);
endpoint('/api/v1/devices/revoke','post','Host backend revokes a user device and its calling sessions','ApplicationKey',schema(v.revoke),{type:'object',properties:{revoked:{const:true}}});
endpoint('/api/v1/devices','post','Register/update the calling token device; requires devices:write','CallingToken',schema(v.device),{type:'object',properties:{deviceId:{type:'string',format:'uuid'},platform:{type:'string'}}});
endpoint('/api/v1/devices/{id}','delete','Revoke a device owned by the token user; requires devices:write','CallingToken',null,{type:'object',properties:{revoked:{const:true}}},200,[id]);
endpoint('/api/v1/calls','post','Create an authorized online P2P invitation; requires calls:write','CallingToken',schema(v.createCall),ref('Call'),201,[key]);
endpoint('/api/v1/calls','get','Member call history; requires calls:read','CallingToken',null,{type:'object',properties:{calls:{type:'array',items:ref('Call')},nextCursor:{type:['string','null']}}},200,[{in:'query',name:'cursor',schema:{type:'string',maxLength:512}},{in:'query',name:'limit',schema:{type:'integer',minimum:1,maximum:100,default:20}}]);
endpoint('/api/v1/calls/{id}','get','Authoritative member snapshot; requires calls:read','CallingToken',null,ref('Call'),200,[id]);
endpoint('/api/v1/calls/{id}/actions','post','Accept/reject/cancel/end/leave via shared transactional service; invite returns 501 until C4','CallingToken',schema(v.action),ref('Call'),200,[id,key]);
endpoint('/api/v1/ice-servers','get','Ephemeral Coturn REST credentials; requires ice:read; 503 when unconfigured','CallingToken',null,{type:'object',properties:{iceServers:{type:'array',items:{type:'object',properties:{urls:{type:'array',items:{type:'string'}},username:{type:'string'},credential:{type:'string'}}}},expiresAt:{type:'string',format:'date-time'}}});
const subscription={type:'object',properties:{id:{type:'string',format:'uuid'},url:{type:'string',format:'uri'},events:{type:'array',items:{type:'string'}},status:{enum:['active','disabled']},secretVersion:{type:'integer'},createdAt:{type:'string',format:'date-time'},secret:{type:'string',description:'Returned only on create/rotation. Store on the receiver backend.'}}};
endpoint('/api/v1/webhooks/subscriptions','post','Create a public HTTPS webhook; secret returned once; requires configured encryption key','ApplicationKey',schema(integration.webhook),subscription,201);
endpoint('/api/v1/webhooks/subscriptions','get','List own application subscriptions; no secrets','ApplicationKey',null,{type:'object',properties:{subscriptions:{type:'array',items:subscription}}});
endpoint('/api/v1/webhooks/subscriptions/{id}','delete','Disable own application subscription','ApplicationKey',null,{type:'object',properties:{disabled:{const:true}}},200,[id]);
endpoint('/api/v1/webhooks/subscriptions/{id}/rotate-secret','post','Rotate signing secret; future attempts use the new key','ApplicationKey',null,subscription,200,[id]);
endpoint('/api/v1/webhooks/deliveries','get','Last 100 own application delivery results; metadata only','ApplicationKey',null,{type:'object',properties:{deliveries:{type:'array',items:{type:'object'}}}});
const csrf={in:'header',name:'X-CSRF-Token',required:true,schema:{type:'string'},description:'Returned by customer login/session; writes also require an allowed Origin.'};
const appId={...id,name:'id'},keyId={...id,name:'keyId'};
endpoint('/api/v1/admin/login','post','Customer email/password login; allowed Origin required; sets HttpOnly SameSite=Strict cookie',null,schema(integration.login),{type:'object',properties:{admin:{type:'object'},csrfToken:{type:'string'}}});
endpoint('/api/v1/admin/session','get','Authenticated tenant/role and CSRF token','CustomerSession',null,{type:'object',properties:{admin:{type:'object'},csrfToken:{type:'string'}}});
endpoint('/api/v1/admin/logout','post','Revoke customer session and clear cookie','CustomerSession',null,{type:'object',properties:{loggedOut:{const:true}}},200,[csrf]);
endpoint('/api/v1/admin/applications','get','List applications in customer tenant','CustomerSession',null,{type:'object',properties:{applications:{type:'array',items:{type:'object'}}}});
endpoint('/api/v1/admin/applications','post','Create default-deny application; owner/admin only','CustomerSession',schema(integration.application),{type:'object'},201,[csrf]);
endpoint('/api/v1/admin/applications/{id}/policy','post','Set explicit allowed user pairs for this application; owner/admin only','CustomerSession',schema(integration.policy),{type:'object'},200,[appId,csrf]);
endpoint('/api/v1/admin/applications/{id}/keys','get','API key metadata without key material','CustomerSession',null,{type:'object',properties:{keys:{type:'array',items:{type:'object'}}}},200,[appId]);
endpoint('/api/v1/admin/applications/{id}/keys','post','Generate a backend key once; owner/admin only','CustomerSession',schema(integration.credential),{type:'object',properties:{id:{type:'string',format:'uuid'},key:{type:'string'},expiresAt:{type:'string',format:'date-time'}}},201,[appId,csrf]);
endpoint('/api/v1/admin/applications/{id}/keys/{keyId}','delete','Revoke an application key; existing user sessions require separate revocation','CustomerSession',null,{type:'object',properties:{revoked:{const:true}}},200,[appId,keyId,csrf]);
const openapi={openapi:'3.1.0',info:{title:'Independent Calling C1 control plane',version:'0.1.0',description:'Standalone online 1:1 signaling. No media service, group encryption, mobile or offline support is claimed. Local HTTP is development-only; production requires HTTPS/WSS.'},servers:[{url:'http://127.0.0.1:5100',description:'Loopback development'},{url:'https://calling.example.invalid',description:'Replace with your TLS deployment'}],paths,components:{securitySchemes:{ApplicationKey:{type:'http',scheme:'bearer',description:'Server-only ck_ application key; never ship to clients.'},CallingToken:{type:'http',scheme:'bearer',bearerFormat:'JWT',description:'HS256, aud=calling-system, issuer validated; scoped tenant/application/user/device session.'},OperatorKey:{type:'http',scheme:'bearer',description:'Operator secret loaded from OPERATOR_SECRET_PATH; not an application credential.'}},schemas:{Error:error,Call:call}}};
openapi.info.title='Independent Calling API';
openapi.components.securitySchemes.CustomerSession={type:'apiKey',in:'cookie',name:'calling_admin',description:'HttpOnly session from customer login. Mutations also require X-CSRF-Token and an allowed Origin. Never use this cookie as an application key or user calling token.'};
const command={type:'object',required:['v','eventId','requestId','callId','deviceId','epoch','seq','type','payload'],additionalProperties:false,properties:{v:{const:1},eventId:{type:'string',format:'uuid'},requestId:{type:'string',format:'uuid'},callId:{type:'string',format:'uuid'},deviceId:{type:'string',format:'uuid'},epoch:{type:'integer',minimum:0},seq:{type:'integer',minimum:0},type:{enum:Object.keys(commandPayloads)},payload:{type:'object'}},oneOf:Object.entries(commandPayloads).map(([type,payload])=>({properties:{type:{const:type},payload:schema(payload)}}))};
const message=(name,payload,description)=>({name,contentType:'application/json',payload,description});
const asyncapi={asyncapi:'3.0.0',info:{title:'Independent Calling Socket.IO C1',version:'0.1.0',description:'Socket.IO 4 namespace /calls over WebSocket only (not raw WebSocket). Authenticate handshake auth.token. Every command revalidates session/scopes and uses an acknowledgement callback. See docs/c1.md for delivery and reconnect semantics.'},servers:{local:{host:'127.0.0.1:5100',protocol:'ws',description:'Development loopback only; production WSS required'}},channels:{calls:{address:'/calls',messages:{command:{$ref:'#/components/messages/Command'},event:{$ref:'#/components/messages/Event'},session:{$ref:'#/components/messages/Session'},refresh:{$ref:'#/components/messages/Refresh'},ack:{$ref:'#/components/messages/Ack'}}}},operations:{command:{action:'receive',channel:{$ref:'#/channels/calls'},messages:[{$ref:'#/channels/calls/messages/command'}]},events:{action:'send',channel:{$ref:'#/channels/calls'},messages:[{$ref:'#/channels/calls/messages/event'},{$ref:'#/channels/calls/messages/session'}]},refresh:{action:'receive',channel:{$ref:'#/channels/calls'},messages:[{$ref:'#/channels/calls/messages/refresh'}]},ack:{action:'send',channel:{$ref:'#/channels/calls'},messages:[{$ref:'#/channels/calls/messages/ack'}]}},components:{messages:{
  Command:message('command',command,'Client command. Epoch is assigned by session event; seq strictly increases per connection. Request IDs deduplicate durable mutations across HTTP and sockets.'),
  Event:message('event',{type:'object',required:['v','eventId','requestId','callId','deviceId','epoch','seq','type','payload','revision'],properties:{...command.properties,type:{enum:['call:invite','call:state','call:participant','call:reject','call:cancel','call:end','rtc:offer','rtc:answer','rtc:ice','rtc:restart','call:quality']},payload:{type:'object',description:'Lifecycle: {call,answeredElsewhere?}; RTC: validated command payload plus fromUserId/fromDeviceId. Never persisted.'},revision:{type:'integer',minimum:0}}},'Metadata events are at least once and may arrive out of revision order. Ignore old revisions, dedupe eventId; fetch/resume authoritative snapshot. RTC/quality are ephemeral and targeted only to selected peer device.'),
  Session:message('session',{type:'object',required:['epoch','expiresAt','userId','deviceId'],properties:{epoch:{type:'integer'},userId:{type:'string'},deviceId:{type:'string',format:'uuid'},expiresAt:{type:'string',format:'date-time'}}},'Sent on connection with authenticated user/device identity. Reconnect creates a new epoch.'),
  Refresh:message('session:refresh',{type:'object',required:['token'],properties:{token:{type:'string'}}},'Refresh to a new token for exactly the same identity; callback {ok,expiresAt,error?}. No call restart.'),
  Ack:message('acknowledgement',{type:'object',required:['ok'],properties:{ok:{type:'boolean'},eventId:{type:'string',format:'uuid'},revision:{type:'integer'},error:error.properties.error}},'Socket.IO callback rather than a separate wire event. Failed commands return {ok:false,eventId,error}.')
}}};
for(const [name,document] of Object.entries({openapi,asyncapi})) {
  const target=path.resolve(__dirname,'../../docs/'+name+'.yaml'),serialized=JSON.stringify(document,null,2)+'\n';
  if(process.argv.includes('--check')) {
    if(fs.readFileSync(target,'utf8')!==serialized)throw new Error(name+' contract drift; run npm run docs:contracts');
  } else fs.writeFileSync(target,serialized);
}
console.log(process.argv.includes('--check')?'Contract generation matches checked files.':'OpenAPI and AsyncAPI generated as JSON-compatible YAML from runtime request schemas.');

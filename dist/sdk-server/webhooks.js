const {createHmac,timingSafeEqual}=require('node:crypto');
const EVENTS=Object.freeze(['call:invite','call:state','call:participant','call:reject','call:cancel','call:end']);
function signWebhook({secret,timestamp,eventId,body}) {
  if(typeof secret!=='string'||!/^whsec_[A-Za-z0-9_-]{43}$/.test(secret))throw new TypeError('A webhook signing secret is required');
  return 'v1='+createHmac('sha256',secret).update(timestamp+'.'+eventId+'.').update(body).digest('hex');
}
/** Verify the exact raw request body before parsing; claimEvent must be an atomic durable operation. */
async function verifyWebhook({body,headers,secret,secrets=secret?[secret]:[],claimEvent,now=Date.now(),toleranceSeconds=300,replayRetentionDays=7,applicationId,tenantId}={}) {
  const reject=code=>{throw Object.assign(new Error('Webhook verification failed'),{code});};
  if(typeof body!=='string'&&!Buffer.isBuffer(body)||Buffer.byteLength(body||'')>65536||typeof claimEvent!=='function'||!Array.isArray(secrets)||secrets.length<1||secrets.length>3||!Number.isInteger(toleranceSeconds)||toleranceSeconds<30||toleranceSeconds>600||!Number.isInteger(replayRetentionDays)||replayRetentionDays<7||replayRetentionDays>90)reject('INVALID_WEBHOOK_CONFIGURATION');
  const read=name=>typeof headers?.get==='function'?headers.get(name):headers?.[name];
  const timestamp=read('calling-timestamp'),eventId=read('calling-event-id'),signature=read('calling-signature');
  if(typeof timestamp!=='string'||!/^\d{10,12}$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>toleranceSeconds||typeof eventId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(eventId)||typeof signature!=='string'||!/^v1=[a-f0-9]{64}$/.test(signature))reject('INVALID_WEBHOOK_SIGNATURE');
  const provided=Buffer.from(signature.slice(3),'hex');
  if(!secrets.some(value=>{try{return timingSafeEqual(provided,Buffer.from(signWebhook({secret:value,timestamp,eventId,body}).slice(3),'hex'));}catch{return false;}}))reject('INVALID_WEBHOOK_SIGNATURE');
  let event;try{event=JSON.parse(body.toString());}catch{reject('INVALID_WEBHOOK_BODY');}
  if(event?.v!==1||event.eventId!==eventId||!EVENTS.includes(event.type)||typeof event.applicationId!=='string'||typeof event.tenantId!=='string'||applicationId&&event.applicationId!==applicationId||tenantId&&event.tenantId!==tenantId)reject('INVALID_WEBHOOK_BODY');
  if(!await claimEvent({eventId,applicationId:event.applicationId,expiresAt:new Date(now+replayRetentionDays*86400000).toISOString()}))reject('WEBHOOK_REPLAY');
  return event;
}
module.exports={EVENTS,signWebhook,verifyWebhook};

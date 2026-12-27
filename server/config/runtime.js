const fs=require('node:fs');
const path=require('node:path');
const { createTokenService }=require('../services/token.service');
const { createCallService }=require('../services/call.service');
const { createRedisServices }=require('../services/redis.service');
const { createIceService }=require('../services/ice.service');
const { createPushService }=require('../services/push.service');
const { createWebhookService }=require('../services/webhook.service');
const { createAdminService }=require('../services/admin.service');
const {createMetrics}=require('../services/metrics.service');
const {createLogger}=require('../services/logger.service');
const {createLifecycle}=require('../services/lifecycle.service');
const {readKeyring}=require('./keyring');
const proxyaddr=require('proxy-addr');
function readSecret(filename) { return filename?fs.readFileSync(path.resolve(__dirname,'../..',filename)):undefined; }
function createRuntime(pool,redisClient,config={}) {
  if(config.operatorSecret && config.operatorSecret.length<32)throw new Error('Operator secret requires at least 32 characters');
  const metrics=createMetrics(),logger=createLogger({enabled:!!config.logging,level:config.logLevel||'info'}),lifecycle=createLifecycle({drainTimeoutMs:config.drainTimeoutMs});
  const push=createPushService(config.pushDispatch);
  const trustProxy=config.trustProxyCidrs?.length?proxyaddr.compile(config.trustProxyCidrs):config.trustLoopbackProxy?proxyaddr.compile(['loopback']):()=>false;
  return {
    metrics,logger,lifecycle,trustProxy,metricsSecret:config.metricsSecret,turnConfigured:!!config.turnSecret&&!!config.turnUrls?.length,
    tokens:createTokenService(pool,{signingKey:config.signingKey,signingKeyring:config.signingKeyring,issuer:config.issuer}),
    calls:createCallService(pool,{...config,push,metrics,lifecycle}),push,redis:createRedisServices(redisClient,config.namespace),
    webhooks:createWebhookService(pool,{...config,metrics}),admins:createAdminService(pool),
    ice:createIceService(config),origins:[...new Set([...(config.origins||[]),...(config.adminOrigins||[])])],adminOrigins:config.adminOrigins||(config.production?[]:config.origins||[]),production:!!config.production,
    operatorSecret:config.operatorSecret,trustLoopbackProxy:!!config.trustLoopbackProxy
  };
}
function runtimeConfig() {
  for(const name of ['DATABASE_URL','REDIS_URL'])if(process.env[name+'_FILE'])process.env[name]=fs.readFileSync(process.env[name+'_FILE'],'utf8').trim();
  const production=process.env.NODE_ENV==='production';
  const origins=(process.env.ALLOWED_ORIGINS||'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5100,http://localhost:5100').split(',').filter(Boolean);
  const adminOrigins=(process.env.ADMIN_ALLOWED_ORIGINS||(production?'':`http://127.0.0.1:${process.env.PORT||5100},http://localhost:${process.env.PORT||5100}`)).split(',').filter(Boolean);
  if(production&&adminOrigins.some(origin=>!origin.startsWith('https://')))throw new Error('Production customer console requires HTTPS ADMIN_ALLOWED_ORIGINS');
  if (production && (!process.env.ALLOWED_ORIGINS || origins.some(origin=>!origin.startsWith('https://')))) throw new Error('Production requires explicit HTTPS ALLOWED_ORIGINS');
  const turnUrls=(process.env.TURN_URLS||'').split(',').filter(Boolean);
  if (turnUrls.some(url=>!/^turns?:[^\s]+$/.test(url))) throw new Error('Invalid TURN_URLS');
  for(const origin of [...origins,...adminOrigins]){const value=new URL(origin);if(value.origin!==origin||value.username||value.password||!['https:','http:'].includes(value.protocol))throw new Error('Origins must be exact HTTP/HTTPS origins');}
  const trustProxyCidrs=(process.env.TRUST_PROXY_CIDRS||'').split(',').filter(Boolean);
  if(trustProxyCidrs.some(value=>/\/(0|[1-9]|1[0-5])$/.test(value)||value==='0.0.0.0'||value==='::'))throw new Error('Trusted proxy ranges must be narrowly scoped');
  const metricsSecret=readSecret(process.env.METRICS_AUTH_TOKEN_PATH)?.toString().trim();
  if(metricsSecret&&metricsSecret.length<32)throw new Error('Metrics token requires at least 32 characters');
  if(production&&(!metricsSecret||!process.env.TURN_SHARED_SECRET_PATH||!turnUrls.length||!process.env.OPERATOR_SECRET_PATH))throw new Error('Production requires operations, metrics and authenticated TURN configuration');
  let pushDispatch;
  if(process.env.CALLING_PUSH_ADAPTER_MODULE){
    const adapterPath=path.resolve(process.env.CALLING_PUSH_ADAPTER_MODULE);
    const adapter=require(adapterPath);
    if(typeof adapter.dispatch!=='function')throw new Error('Calling push adapter must export dispatch(event)');
    pushDispatch=adapter.dispatch;
  }
  return {signingKey:readSecret(process.env.TOKEN_SIGNING_KEY_PATH),signingKeyring:readKeyring(process.env.TOKEN_SIGNING_KEYRING_PATH,'token'),operatorSecret:readSecret(process.env.OPERATOR_SECRET_PATH)?.toString().trim(),webhookEncryptionKey:readSecret(process.env.WEBHOOK_ENCRYPTION_KEY_PATH),webhookKeyring:readKeyring(process.env.WEBHOOK_ENCRYPTION_KEYRING_PATH,'webhook'),
    metricsSecret,trustProxyCidrs,logging:process.env.LOGGING_ENABLED!=='false',logLevel:process.env.LOG_LEVEL||'info',drainTimeoutMs:Number(process.env.DRAIN_TIMEOUT_MS||300000),
    turnSecret:readSecret(process.env.TURN_SHARED_SECRET_PATH)?.toString().trim(),turnUrls,
    pushDispatch,
    issuer:process.env.TOKEN_ISSUER||'independent-calling-system',origins,adminOrigins,production,namespace:process.env.REDIS_NAMESPACE||'calling-system',
    trustLoopbackProxy:process.env.TRUST_LOOPBACK_PROXY==='true'};
}
module.exports={createRuntime,runtimeConfig};

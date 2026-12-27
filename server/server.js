require('./config/load-env');
const http=require('node:http');
const { Pool }=require('pg');
const { createClient }=require('redis');
const { createApp }=require('./app');
const { createRuntime,runtimeConfig }=require('./config/runtime');
const { attachSignaling }=require('./websocket');
const { startControlWorker }=require('./workers/control.worker');
const {startWebhookWorker}=require('./workers/webhook.worker');
const {createOperationsServer}=require('./operations');

async function main() {
  const config=runtimeConfig();
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL) throw new Error('DATABASE_URL and REDIS_URL are required');
  const port=Number(process.env.PORT||5100);
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid PORT');
  const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,max:20,statement_timeout:10000,lock_timeout:5000,idleTimeoutMillis:30000});
  const redis=createClient({url:process.env.REDIS_URL,socket:{connectTimeout:5000,reconnectStrategy:retries=>retries<5?500:false}});
  redis.on('error',()=>{});
  let lease,databaseLease,io,server,operations,runtime,worker,webhookWorker,retentionWorker,renew,closing=false,stage='runtime';
  async function shutdown(code=0,{leaseLost=false}={}) {
    if (closing) return;
    closing=true;
    if(runtime&&server?.listening){
      runtime.lifecycle.begin();runtime.logger.event('drain_started',{source:'lifecycle',outcome:'started'});
      try{if(!leaseLost){const result=await runtime.lifecycle.wait(()=>runtime.calls.activeCount());if(result.forced){const count=await runtime.calls.terminateActive();runtime.metrics.increment('drain_forced_calls',{},count);runtime.logger.event('drain_forced',{source:'lifecycle',outcome:'forced',count});}await worker?.tick();}}catch{runtime.logger.event('operation_failed',{source:'lifecycle',outcome:'failed'});}
      runtime.lifecycle.closing();
    }
    clearInterval(renew);
    await worker?.stop();
    await webhookWorker?.stop();
    await retentionWorker?.stop();
    if (io) await new Promise(resolve=>io.close(resolve));
    else if(server?.listening) await new Promise(resolve=>server.close(resolve));
    if(operations?.listening)await new Promise(resolve=>operations.close(resolve));
    if (redis.isReady) await lease?.release().catch(()=>{});
    if (redis.isOpen) redis.destroy();
    if(databaseLease){databaseLease.removeAllListeners('error');await databaseLease.query('SELECT pg_advisory_unlock(193045187)').catch(()=>{});databaseLease.release();databaseLease=null;}
    await pool.end();if(runtime){runtime.logger.event('server_stopped',{source:'lifecycle',outcome:'completed'});await runtime.logger.close();}process.exitCode=code;
  }
  try {
    runtime=createRuntime(pool,redis,config);runtime.requestShutdown=()=>shutdown();
    stage='redis';await redis.connect();
    stage='schema';
    const schema=await pool.query("SELECT name FROM calling_schema_migrations WHERE name='005_operations.sql'");
    if (!schema.rowCount) throw new Error('Run npm run migrate before starting the C1 server');
    stage='database_lease';databaseLease=await pool.connect();if(!(await databaseLease.query('SELECT pg_try_advisory_lock(193045187) AS owned')).rows[0].owned)throw new Error('Another control plane owns this database');databaseLease.on('error',()=>shutdown(1,{leaseLost:true}));
    stage='lease';lease=await runtime.redis.acquireLease();
    stage='recovery';
    await runtime.calls.recover();await runtime.calls.expire();
    server=http.createServer({maxHeaderSize:16384},createApp(pool,runtime));server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.maxHeadersCount=100;io=attachSignaling(server,runtime);
    worker=startControlWorker(pool,runtime);
    webhookWorker=startWebhookWorker(runtime);
    if(process.env.RETENTION_ENABLED==='true')retentionWorker=require('./workers/retention.worker').startRetentionWorker(pool,runtime,{days:Number(process.env.HISTORY_RETENTION_DAYS)});
    renew=setInterval(()=>lease.renew().catch(()=>shutdown(1)),5000);renew.unref();
    stage='bind';await new Promise((resolve,reject)=> {server.once('error',reject);server.listen(port,process.env.BIND_HOST||'127.0.0.1',resolve);});
    if(process.env.OPS_PORT){const opsPort=Number(process.env.OPS_PORT);if(!Number.isInteger(opsPort)||opsPort<1||opsPort>65535)throw new Error('Invalid operations port');operations=createOperationsServer(pool,runtime);await new Promise((resolve,reject)=>{operations.once('error',reject);operations.listen(opsPort,process.env.OPS_BIND_HOST||'127.0.0.1',resolve);});}
    runtime.logger.event('server_started',{source:'lifecycle',outcome:'started',port});
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>shutdown());
  } catch(error) { console.error(JSON.stringify({event:'startup_failed',stage,code:['EADDRINUSE','ECONNREFUSED','NOAUTH','NOPERM','WRONGPASS','42501','42P01'].includes(error.code)?error.code:'DEPENDENCY_OR_CONFIGURATION'}));await shutdown(1); }
}
main().catch(()=>{console.error('Calling control plane configuration is incomplete');process.exitCode=1;});

const http=require('node:http');
const {DatabaseSync}=require('node:sqlite');
const {verifyWebhook}=require('@calling-internal/sdk-server');
/** Durably enqueue the exact authenticated event before returning HTTP acknowledgement. */
function createWebhookReceiver({databasePath,secret,applicationId,tenantId}) {
  if(!databasePath||!applicationId||!tenantId||!/^whsec_[A-Za-z0-9_-]{43}$/.test(secret||''))throw new Error('Persistent host inbox path, signing secret and application/tenant IDs are required');
  const database=new DatabaseSync(databasePath);database.exec('CREATE TABLE IF NOT EXISTS calling_inbox(application_id TEXT NOT NULL,event_id TEXT NOT NULL,body TEXT NOT NULL,received_at TEXT NOT NULL,PRIMARY KEY(application_id,event_id))');
  const server=http.createServer(async(req,res)=>{
    res.setHeader('cache-control','no-store');
    if(req.method!=='POST'||req.url!=='/calling/webhook'){res.writeHead(404);res.end();return;}
    try{
      const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw new Error('Too large');chunks.push(chunk);}const body=Buffer.concat(chunks);
      await verifyWebhook({body,headers:req.headers,secret,applicationId,tenantId,claimEvent:async({eventId})=>database.prepare('INSERT OR IGNORE INTO calling_inbox(application_id,event_id,body,received_at) VALUES(?,?,?,?)').run(applicationId,eventId,body.toString(),new Date().toISOString()).changes===1});
      // The host processes this durable inbox separately with its own idempotent worker.
      res.writeHead(204);res.end();
    }catch(error){res.writeHead(error.code==='WEBHOOK_REPLAY'?204:400);res.end();}
  });
  return {server,database,async close(){await new Promise(resolve=>server.close(resolve));database.close();}};
}
module.exports={createWebhookReceiver};
if(require.main===module){
  const fs=require('node:fs');
  try{const receiver=createWebhookReceiver({databasePath:process.env.HOST_WEBHOOK_DB_PATH,secret:fs.readFileSync(process.env.HOST_WEBHOOK_SECRET_PATH,'utf8').trim(),applicationId:process.env.CALLING_APPLICATION_ID,tenantId:process.env.CALLING_TENANT_ID});receiver.server.listen(Number(process.env.HOST_WEBHOOK_PORT||5201),'127.0.0.1',()=>console.log('Host durable webhook inbox listening on loopback. Public trusted HTTPS routing is required for delivery.'));for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>receiver.close().catch(()=>{}));}catch(error){console.error(error.message);process.exitCode=1;}
}

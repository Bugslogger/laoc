const { transaction } = require('../models/database');
function startControlWorker(pool,runtime,{intervalMs=100}={}) {
  let stopped=false,pending=null;
  async function dispatch() {
    return transaction(pool,async db=> {
      const rows=await db.query("SELECT * FROM outbox WHERE type=ANY($1) AND published_at IS NULL AND next_attempt_at<=now() ORDER BY next_attempt_at,id LIMIT 30 FOR UPDATE SKIP LOCKED",[['signal','push:invite']]);
      let cursor=0;const results=[];
      await Promise.all(Array.from({length:Math.min(8,rows.rows.length)},async()=>{while(cursor<rows.rows.length){const row=rows.rows[cursor++];
        try {
          let outcome='ok';
          if(row.type==='signal')await runtime.deliver(row.payload,row.tenant_id);
          else if(!await runtime.push.deliver(row.tenant_id,row.payload))outcome='skipped';
          results.push({row,success:true});
          runtime.metrics?.increment('worker_delivery',{worker:row.type==='signal'?'control':'push',outcome});
        } catch {
          runtime.metrics?.increment('worker_delivery',{worker:row.type==='signal'?'control':'push',outcome:'failed'});
          results.push({row,success:false});
        }
      }}));
      for(const {row,success}of results)if(success)await db.query('UPDATE outbox SET published_at=now(),last_error=NULL WHERE tenant_id=$1 AND id=$2',[row.tenant_id,row.id]);else await db.query("UPDATE outbox SET attempts=attempts+1,next_attempt_at=now()+$3*interval '1 second',last_error='delivery_failed' WHERE tenant_id=$1 AND id=$2",[row.tenant_id,row.id,Math.min(300,2**Math.min(row.attempts,8))]);
    });
  }
  function tick() {
    if(pending||stopped)return pending||Promise.resolve();
    pending=(async()=>{try{await runtime.calls.expire();await dispatch();}catch{runtime.logger?.event('dependency_error',{source:'worker',outcome:'failed'});}})().finally(()=>{pending=null;});return pending;
  }
  const timer=setInterval(tick,intervalMs);timer.unref();
  return { tick,async stop(){stopped=true;clearInterval(timer);await pending;} };
}
module.exports = { startControlWorker };

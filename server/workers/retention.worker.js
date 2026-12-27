const {createRetentionService}=require('../services/retention.service');
function startRetentionWorker(pool,runtime,{days,intervalMs=3600000}={}){
  const service=createRetentionService(pool,{days});let pending=null,stopped=false;
  function tick(){if(stopped||pending)return pending||Promise.resolve();pending=service.run({apply:true}).then(result=>runtime.logger.event('retention_completed',{source:'retention',outcome:'completed',count:result.calls})).catch(()=>runtime.logger.event('operation_failed',{source:'retention',outcome:'failed'})).finally(()=>{pending=null;});return pending;}
  const timer=setInterval(tick,intervalMs);timer.unref();return {tick,async stop(){stopped=true;clearInterval(timer);await pending;}};
}
module.exports={startRetentionWorker};

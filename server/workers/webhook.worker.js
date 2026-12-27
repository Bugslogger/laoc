function startWebhookWorker(runtime,{intervalMs=1000}={}) {
  let pending=null,stopped=false;
  const tick=()=>{if(stopped||pending)return pending;pending=runtime.webhooks.dispatch().catch(()=>{}).finally(()=>{pending=null;});return pending;};
  const timer=setInterval(tick,intervalMs);timer.unref();
  return {tick,async stop(){stopped=true;clearInterval(timer);await pending;}};
}
module.exports={startWebhookWorker};

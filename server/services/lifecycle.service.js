const {fail}=require('../utils/errors');
function createLifecycle({drainTimeoutMs=300000}={}) {
  if(!Number.isInteger(drainTimeoutMs)||drainTimeoutMs<0||drainTimeoutMs>1800000)throw new TypeError('Drain deadline must be 0..1800000 milliseconds');
  let phase='running',creating=0,startedAt=null;
  return {
    get phase(){return phase;},get draining(){return phase!=='running';},
    enterCreate(){if(phase!=='running')fail(503,'SERVER_DRAINING','Server is draining; retry on the next healthy instance',true);creating++;let released=false;return()=>{if(!released){released=true;creating--;}};},
    begin(){if(phase==='running'){phase='draining';startedAt=Date.now();}return {phase,startedAt};},
    closing(){phase='closing';},
    async wait(activeCount,{pollMs=100}={}){if(!startedAt)this.begin();while(Date.now()-startedAt<drainTimeoutMs){if(!creating&&await activeCount()===0)return {forced:false};await new Promise(resolve=>setTimeout(resolve,pollMs));}return {forced:true};}
  };
}
module.exports={createLifecycle};

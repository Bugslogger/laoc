/** Numeric worker/resource snapshots only; no room IDs, peer addresses or media. */
function createSfuMetrics(manager){
  return {async collect(){const worker=manager?.getWorker?.();if(!worker||worker.closed||typeof worker.getResourceUsage!=='function')return {available:false};const usage=await worker.getResourceUsage(),counts=manager.getResourceCounts();return {available:true,...counts,cpuUserMilliseconds:usage.ru_utime,cpuSystemMilliseconds:usage.ru_stime,maxResidentNativeUnits:usage.ru_maxrss};},
    async render(){const data=await this.collect();let result='calling_sfu_worker_available '+(data.available?1:0)+'\n';if(!data.available)return result;for(const [name,key]of Object.entries({rooms:'rooms',endpoints:'endpoints',transports:'transports',producers:'producers',consumers:'consumers',cpu_user_milliseconds:'cpuUserMilliseconds',cpu_system_milliseconds:'cpuSystemMilliseconds',max_resident_native_units:'maxResidentNativeUnits'}))if(Number.isFinite(data[key]))result+='calling_sfu_'+name+' '+data[key]+'\n';return result;}};
}
module.exports={createSfuMetrics};

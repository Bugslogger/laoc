// Fixed labels only: never include user IDs, call IDs, IP addresses or request paths.
function createMetrics() {
  const counts=new Map(),series=new Map();
  const allowed={http_seconds:['operation'],socket_seconds:['category','outcome'],call_seconds:['phase','kind'],reported_rtt_seconds:[],reported_jitter_seconds:[],reported_packet_loss:[]};
  const values={operation:['token','create','action','history','read','ice','admin','webhook','other'],category:['rtc','lifecycle','session','invalid'],outcome:['ok','rejected','failed','skipped'],phase:['setup','recovery'],kind:['audio','video'],type:['call:invite','call:state','call:participant','call:reject','call:cancel','call:end'],worker:['control','push','webhook','retention'],path:['direct','relay','unknown'],reason:['transport close','ping timeout','server namespace disconnect','client namespace disconnect','other'],component:['postgres','redis']};
  const buckets=[.005,.01,.025,.05,.1,.25,.5,1,2,5,10,30,60];
  function labels(input){const result={};for(const [key,value]of Object.entries(input)){if(!values[key]?.includes(value))throw new TypeError('Unbounded metric label');result[key]=value;}return result;}
  function metric(name,type,input={}){const selected=labels(input),key=name+JSON.stringify(selected);if(!series.has(key))series.set(key,{name,type,labels:selected,value:0,sum:0,count:0,buckets:buckets.map(()=>0)});return series.get(key);}
  function increment(name,input={},value=1){if(!['call_events','worker_delivery','socket_commands','media_path_reports','socket_disconnects','drain_forced_calls'].includes(name)||!Number.isFinite(value)||value<0)throw new TypeError('Invalid counter');metric(name,'counter',input).value+=value;}
  function observe(name,value,input={}){if(!allowed[name]||Object.keys(input).some(key=>!allowed[name].includes(key))||!Number.isFinite(value)||value<0)return;const item=metric(name,'histogram',input);item.sum+=value;item.count++;buckets.forEach((bound,index)=>{if(value<=bound)item.buckets[index]++;});}
  const gauges=new Map();
  function gauge(name,value){if(!['socket_connections','draining','active_calls','tenant_quota_saturated','outbox_pending','outbox_oldest_seconds','webhook_pending','webhook_failed','webhook_oldest_seconds','postgres_up','redis_up','rss_bytes','heap_bytes','cpu_seconds','uptime_seconds','event_loop_lag_seconds','sfu_available','push_configured','webhooks_configured','turn_configured'].includes(name)||!Number.isFinite(value))throw new TypeError('Invalid gauge');gauges.set(name,value);}
  function record(status) {
    const group=Number.isInteger(status)&&status>=100&&status<=599?`${Math.floor(status/100)}xx`:'other';
    counts.set(group,(counts.get(group)||0)+1);
  }
  function render() {
    let result='# HELP calling_http_responses_total HTTP responses by status class\n# TYPE calling_http_responses_total counter\n'+['1xx','2xx','3xx','4xx','5xx','other'].map(group=>`calling_http_responses_total{status_class="${group}"} ${counts.get(group)||0}`).join('\n')+'\n';
    const types=new Set();const format=input=>Object.keys(input).length?'{'+Object.entries(input).map(([key,value])=>`${key}="${value}"`).join(',')+'}':'';
    for(const item of series.values()){
      const name='calling_'+item.name+(item.type==='counter'?'_total':'');
      if(!types.has(name)){types.add(name);result+=`# TYPE ${name} ${item.type}\n`;}
      if(item.type==='counter')result+=name+format(item.labels)+' '+item.value+'\n';
      else {buckets.forEach((bound,index)=>{result+=name+'_bucket'+format({...item.labels,le:bound})+' '+item.buckets[index]+'\n';});result+=name+'_bucket'+format({...item.labels,le:'+Inf'})+' '+item.count+'\n'+name+'_sum'+format(item.labels)+' '+item.sum+'\n'+name+'_count'+format(item.labels)+' '+item.count+'\n';}
    }
    for(const [name,value]of gauges)result+=`# TYPE calling_${name} gauge\ncalling_${name} ${value}\n`;
    return result;
  }
  return Object.freeze({record,render,increment,observe,gauge});
}
module.exports={createMetrics};

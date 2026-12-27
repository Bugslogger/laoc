import {useEffect,useState} from 'react';

// Inspect permission state without requesting capture or a notification prompt.
export default function useBrowserStatus(){
  const [status,setStatus]=useState({online:navigator.onLine,visibility:document.visibilityState,microphone:'unknown',camera:'unknown'});
  useEffect(()=>{
    let disposed=false;
    const removers=[];
    const update=()=>setStatus(previous=>({...previous,online:navigator.onLine,visibility:document.visibilityState}));
    for(const event of ['online','offline']){globalThis.addEventListener(event,update);removers.push(()=>globalThis.removeEventListener(event,update));}
    document.addEventListener('visibilitychange',update);removers.push(()=>document.removeEventListener('visibilitychange',update));
    for(const name of ['microphone','camera']){
      navigator.permissions?.query({name}).then(permission=>{
        if(disposed)return;
        const changed=()=>setStatus(previous=>({...previous,[name]:permission.state}));
        changed();permission.addEventListener('change',changed);removers.push(()=>permission.removeEventListener('change',changed));
      }).catch(()=>{/* Permission introspection is optional; capture still requests permission explicitly. */});
    }
    return()=>{disposed=true;removers.forEach(remove=>remove());};
  },[]);
  return status;
}

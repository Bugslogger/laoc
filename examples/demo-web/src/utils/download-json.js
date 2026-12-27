export function downloadJson(name,value){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name;link.click();
  // Keep the object URL alive until the browser has handled the click.
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

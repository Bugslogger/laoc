const React=require('react');
function useCallingClient(client){
  const snapshot=()=>({connected:!!client?.connected,calls:client?.getCalls().map(call=>({call,state:call.getState()}))||[]});
  const [state,setState]=React.useState(snapshot);
  React.useEffect(()=>{setState(snapshot());if(!client)return;const update=()=>setState(snapshot());const remove=['stateChanged','incomingCall','connectionChanged','ended'].map(event=>client.on(event,update));return()=>remove.forEach(unsubscribe=>unsubscribe());},[client]);
  return state;
}
function CallingControls({call,state=call?.getState(),incoming=false,onError=()=>{}}){
  const [busy,setBusy]=React.useState(false);
  if(!call||!state||['ENDED','REJECTED','CANCELED','MISSED','FAILED'].includes(state.state))return null;
  const button=(label,operation)=>React.createElement('button',{key:label,type:'button',disabled:busy,onClick:async()=>{setBusy(true);try{await operation();}catch(error){onError(error);}finally{setBusy(false);}}},label);
  const controls=state.state==='RINGING'?(incoming?[button('Accept',()=>call.accept()),button('Reject',()=>call.reject())]:[button('Cancel',()=>call.cancel())]):[button('End',()=>call.end()),button('Toggle microphone',()=>call.setMicrophoneEnabled(!call.microphoneEnabled)),...(state.kind==='video'?[button('Toggle camera',()=>call.setCameraEnabled(!call.cameraEnabled))]:[])];
  return React.createElement('div',{role:'group','aria-label':'Call controls'},controls);
}
module.exports={useCallingClient,CallingControls};

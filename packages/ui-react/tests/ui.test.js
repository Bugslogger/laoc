const {test}=require('node:test');const assert=require('node:assert/strict');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {CallingControls}=require('..');
test('optional web controls show only valid controls for incoming, outgoing and terminal calls',()=>{
  const render=(state,incoming)=>renderToStaticMarkup(React.createElement(CallingControls,{call:{getState:()=>state},incoming}));
  assert.match(render({state:'RINGING'},true),/Accept/);assert.doesNotMatch(render({state:'RINGING'},true),/>Cancel</);assert.match(render({state:'RINGING'},false),/>Cancel</);assert.equal(render({state:'ENDED'},false),'');assert.match(render({state:'ACTIVE',kind:'video'},false),/Toggle camera/);
});

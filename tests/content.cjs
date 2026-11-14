global.DMShareDOM = null;
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const core=require('../core.js');
async function run(mode, version = 'v1.0.3') {
  let clickAt=0,now=1000,clicked=0,typed=0,authorized=0,inputListener,doneResolve,runtimeListener,completions=0,enters=0;
  const done=new Promise(r=>doneResolve=r);let newMessage=false,receiptCallback,transientCaptured=false;
  class Element {
    constructor(){this.isConnected=true;this.dataset={};this.style={};this.textContent='';}
    append(){} setAttribute(){} attachShadow(){return new Element();}
    getClientRects(){return [{}];} getBoundingClientRect(){return {left:0,right:500,width:500};}
    querySelectorAll(){return [];} querySelector(){return null;}
    addEventListener(){} removeEventListener(){} getAttribute(){return null;}
  }
  class TextArea extends Element {
    constructor(){super();this._value=mode==='draft'?'existing draft':'';}
    get value(){return this._value;} set value(v){this._value=v;typed++;}
    closest(){return composer;} focus(){} setSelectionRange(){} dispatchEvent(event){
      if(event.type==='keydown') {assert.equal(event.key,'Enter');assert.equal(event.keyCode,13);enters++;if(mode!=='enter-no-ack'){this._value='';newMessage=true;card=false;}}
      return true;
    }
  }
  let input=new TextArea();
  let card = mode === 'existing-card';
  const composer=new Element();
  if (mode.startsWith('enter-')) {composer.tagName='FORM';composer.matches=()=>true;composer.requestSubmit=()=>{throw Error('requestSubmit must never be called');};}
  composer.querySelectorAll=s=>s==='a[href]'&&card?[{href: mode==='wrong-card'?'https://x.com/u/status/456':'https://x.com/u/status/123',contains:()=>false}]:
    s.includes('dmComposerSendButton')&&typed&&!mode.startsWith('enter-')&&!(mode==='delayed-send'&&now<15000)&&!['label-send','submit-send','no-send','ambiguous-send'].includes(mode)?[button]:
    s==='button'&&typed&&['label-send','submit-send','ambiguous-send'].includes(mode)?(mode==='ambiguous-send'?[button,button]:[button]):[];
  let replaced=false;
  const replace = value => {input.isConnected=false;input=new TextArea();input._value=value;replaced=true;};
  const button=new Element();button.disabled=false;button.click=()=>{clickAt=now;clicked++;if(mode!=='no-clear'){input._value='';newMessage=mode!=='no-bubble';if(mode!=='card-retained')card=false;}};
  button.getAttribute=n=>n==='aria-label'&&['label-send','ambiguous-send'].includes(mode)?'送信':n==='type'&&mode==='submit-send'?'submit':null;
  const url='https://x.com/u/status/123';
  const bubble=new Element();bubble.textContent=url;bubble.getAttribute=n=>n==='data-testid'?`message-text-${clicked}`:null;
  if (['transient-sent','transient-pending'].includes(mode)) {
    bubble.getAttribute=n=>n==='data-testid'?'message-855757ef-0555-4e46-9277-f445253016eb':n==='data-send-status'?(mode==='transient-sent'?'sent':'pending'):null;
    bubble.classList={contains:c=>c==='justify-end'};bubble.matches=()=>true;
  }
  bubble.querySelector=()=>mode==='pending'&&clicked?new Element():null;
  if (['status-sent','status-pending','status-failed','status-other','sent-uncleared','unrelated-loading','old-row'].includes(mode)) {
    bubble.getAttribute=n=>n==='data-testid'?(mode==='old-row'?'message-text-old':`message-text-${clicked}`):n==='data-send-status'?(mode==='status-pending'?'pending':mode==='status-failed'?'failed':mode==='status-other'?'unknown':'sent'):null;
    if(mode==='old-row')newMessage=true;
  }
  if (['post-row','incoming-row'].includes(mode)) {
    bubble.textContent='Shared post card';
    bubble.getAttribute=n=>n==='data-testid'?'message-855757ef-0555-4e46-9277-f445253016eb':null;
    bubble.querySelectorAll=()=>[{href:url}];
    bubble.classList={contains:c=>c==='justify-end'&&mode==='post-row'};
  }
  bubble.getBoundingClientRect=()=>({left:250,right:480,width:230});
  const list=new Element();list.querySelectorAll=()=>newMessage && (mode!=='late-result'||now>=35000)?[bubble]:[];
  list.querySelector=()=>['pending','unrelated-loading'].includes(mode)&&clicked?new Element():null;
  const document={documentElement:new Element(),
    execCommand:(command, ui, value)=>{assert.equal(command,'insertText');if(mode==='edit-rejected')return false;input.value=value;return true;},
    querySelector:s=>s.includes('dm-message-list')?list:null,
    querySelectorAll:s=>s.startsWith('article')?[]:s.includes('dmComposerTextInput')?[input]:s.includes('dmComposerSendButton')?(typed?[button]:[]):[],
    createElement:()=>new Element(),addEventListener:(type,f)=>{if(type==='pointerdown')inputListener=f;},removeEventListener(){}};
  let job={id:'job',url,destination:'https://x.com/i/chat/12:34',label:'Test',at:1000};
  const chrome={runtime:{onMessage:{addListener(f){runtimeListener=f;}},sendMessage:async m=>{
    if(m.type==='claim')return {job};
    if(m.type==='authorize-send'){authorized++;if(mode==='cancel-before-send')inputListener({isTrusted:true});return {ok:mode!=='expired'};}
    if(m.type==='done'){
      completions++;
      if(mode==='reuse'&&completions===1){assert.equal(m.status,'confirmed');job={...job,id:'second',at:now,reused:true};runtimeListener({type:'wake'},{},r=>assert(r.ok));}
      else doneResolve(m);
      return {ok:true};
    }
  }},storage:{local:{get:async()=>({})},onChanged:{addListener(){}}}};
  const FakeDate={now:()=>now};
  vm.runInNewContext(fs.readFileSync(`dom.js`,'utf8') + fs.readFileSync(`payload.js`,'utf8') + fs.readFileSync(`content.js`,'utf8'),{
    document,chrome,DMShare:core,location:{href:job.destination},HTMLTextAreaElement:TextArea,Event:class{},KeyboardEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},Date:FakeDate,
    getComputedStyle:()=>({visibility:'visible'}),MutationObserver:class{constructor(f){this.f=f;}observe(el,opts){if(opts.attributeFilter)receiptCallback=this.f;}disconnect(){}},
    setTimeout:(f,ms)=>{queueMicrotask(()=>{
      now+=ms;
      if(mode.startsWith('transient-')&&clicked&&!transientCaptured){receiptCallback([{target:list,addedNodes:[bubble],removedNodes:[bubble]}]);newMessage=false;bubble.isConnected=false;transientCaptured=true;}
      if(mode==='remount'&&!replaced)replace('');
      if(mode==='late-draft'&&!replaced)replace('restored draft');
      if(mode==='remount-typed'&&typed&&!replaced)replace(url);
      if(mode==='remount-sent'&&clicked&&!replaced)replace('');
      if(mode==='unstable')replace('');
      if(mode==='sent-uncleared'&&clicked)input._value=url;
      if(['card','wrong-card','card-retained','missing-card','enter-card'].includes(mode)&&typed&&!replaced){input._value='';card=mode!=='missing-card';replaced=true;}
      f();
    });return 1;},clearTimeout(){},Error,Promise,Set,WeakMap
  });
  const outcome=await done;
  return {outcome,clicked,typed,authorized,enters,elapsed:now-1000,afterClick:now-clickAt};
}
(async()=>{
 for(const mode of ['success','no-bubble','status-sent','unrelated-loading']) {
  const r=await run(mode);assert.equal(r.outcome.status,'accepted',mode);assert.equal(r.clicked,1);assert(r.afterClick>=3000,mode);assert(r.afterClick<4000,mode);
 }
 for(const mode of ['no-clear','card-retained','sent-uncleared','status-failed']) {const r=await run(mode);assert.equal(r.outcome.status,'unknown',mode);assert.equal(r.clicked,1);}
 for(const mode of ['draft','expired','cancel-before-send']) {const r=await run(mode);assert.equal(r.clicked,0,mode);}
 console.log('PASS: empty composer for 3 seconds advances without a message row; retained/reappearing draft and failed status stop; no duplicate sends');
})().catch(e=>{console.error(e);process.exitCode=1;});


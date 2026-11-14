const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const core=require('../core.js');
function harness() {
 let listener,activate,removedEvent,alarm,uuid=0,tabId=100,now=1000;
 const destination='https://x.com/i/chat/12:34',local={destination,label:'test'},session={},tabs=new Map(),removed=[],sent=[];
 const storage=o=>({get:async()=>structuredClone(o),set:async v=>Object.assign(o,structuredClone(v)),remove:async k=>{delete o[k];}});
 const chrome={runtime:{onMessage:{addListener:f=>listener=f},openOptionsPage:async()=>{}},storage:{local:storage(local),session:storage(session)},alarms:{create:async()=>{},clear:async()=>{},onAlarm:{addListener:f=>alarm=f}},tabs:{
  create:async o=>{assert.equal(o.active,local.foregroundTest===true);assert.equal(o.url,local.destination);const t={...o,id:tabId++};tabs.set(t.id,t);return t;},
  update:async()=>{throw Error("Unexpected second navigation")},get:async id=>tabs.get(id),remove:async id=>{removed.push(id);tabs.delete(id);},
  sendMessage:async(id,m)=>{sent.push({id,...m});return {ok:true};},onActivated:{addListener:f=>activate=f},onRemoved:{addListener:f=>removedEvent=f}}};
 vm.runInNewContext(fs.readFileSync('queue-worker.js','utf8'),{chrome,DMShare:core,importScripts(){},Date:{now:()=>now},Error,crypto:{randomUUID:()=>String(++uuid)}});
 const source={tab:{id:1,windowId:5},frameId:0,url:'https://x.com/home'};
 const call=(m,s=source)=>new Promise(r=>listener(m,s,r));
 const share=n=>call({type:'share',url:`https://x.com/u/status/${n}`,destination:local.destination});
 const sender=()=>({tab:{id:session.activeJob.tabId},frameId:0,url:session.activeJob.destination});
 const complete=async(status='accepted')=>{const s=sender(),job=(await call({type:'claim'},s)).job;assert(job);assert((await call({type:'authorize-send',jobId:job.id},s)).ok);await call({type:'done',jobId:job.id,status},s);return job;};
 return {session,local,tabs,removed,sent,call,share,sender,complete,activate:()=>activate({tabId:session.activeJob.tabId}),timeout:async()=>{now+=151000;await alarm({name:'dmshare-timeout'});}};
}
(async()=>{
 let fg=harness();fg.local.foregroundTest=true;await fg.share(91);await fg.share(92);await fg.activate();assert(!fg.session.activeJob.touched);await fg.complete();assert(fg.session.activeJob.reused);assert.equal(fg.removed.length,0);await fg.complete();assert.equal(fg.removed.length,1);let h=harness();const accepted=await Promise.all([h.share(1),h.share(2),h.share(3)]);assert(accepted.every(r=>r.ok));assert.equal(h.tabs.size,1);assert.equal(h.session.pendingJobs.length,2);
 assert((await h.share(2)).error);const first=await h.complete();assert.equal(h.session.activeJob.url,'https://x.com/u/status/2');assert.equal(h.session.activeJob.tabId,first.tabId);assert(h.session.activeJob.reused);assert.equal(h.removed.length,0);
 await h.call({type:'done',jobId:first.id,status:'accepted'},h.sender());assert.equal(h.session.activeJob.url,'https://x.com/u/status/2');
 await h.complete();await h.complete();assert.equal(h.removed.length,1);assert(!h.session.activeJob);assert((await h.share(1)).error);
 h=harness();await h.share(1);await h.share(2);await h.complete('unknown');assert(!h.session.activeJob);assert.equal(h.session.pendingJobs.length,0);assert.equal(h.removed.length,0);assert(h.sent.some(m=>m.status==='cancelled'));
 h=harness();await h.share(1);await h.share(2);await h.activate();await h.timeout();assert(!h.session.activeJob);assert.equal(h.session.pendingJobs.length,0);assert.equal(h.removed.length,0);
 h=harness();await h.share(1);h.local.destination='https://x.com/i/chat/56:78';await h.share(2);await h.complete();assert.equal(h.removed.length,1);assert.equal(h.session.activeJob.destination,h.local.destination);assert(!h.session.activeJob.reused);
 h=harness();await h.share(1);for(let n=2;n<=51;n++)assert((await h.share(n)).ok);assert((await h.share(52)).error);
 console.log('PASS: FIFO concurrent enqueue, one worker tab, reuse, final close, duplicate history, stale completion, failure cancels pending, activation/timeout, destination switch, capacity');
})().catch(e=>{console.error(e);process.exitCode=1;});






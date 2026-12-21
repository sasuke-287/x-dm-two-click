const assert=require('node:assert/strict');
global.DMShare=require('../core.js');
const data={};
global.chrome={storage:{session:{set:async o=>Object.assign(data,o),get:async k=>({[k]:data[k]})}},runtime:{onMessage:{addListener(){}}}};
global.setInterval=()=>{};
global.getComputedStyle=()=>({filter:'none'});
require('../preview-worker.js');
require('../preview.js');
const url='https://x.com/u/status/123', sender={url:'https://x.com/i/chat/g123'};
const img='https://pbs.twimg.com/media/test?format=jpg&name=small';
const link=(id,n)=>({pathname:'/u/status/'+id+'/photo/'+n,querySelector:()=>({naturalWidth:0,src:img+n,getClientRects:()=>[1],closest:()=>null})});
(async()=>{
 const mock=label=>({innerText:'',querySelectorAll:()=>[{getAttribute:()=>label}]});
 assert.equal(DMPhotos.blocked('matched-advisory',mock('認証済みアカウント')),false);
 assert.equal(DMPhotos.blocked('matched-advisory',mock('表示する')),true);
 assert.equal(DMPhotos.blocked('visibility',mock('Verified account')),true);
 assert.deepEqual(DMPhotos.read({innerText:'センシティブな内容が含まれています',querySelectorAll:()=>[link(123,1)]},url),[]);
 const images=DMPhotos.read({querySelectorAll:()=>[link(123,1),link(456,2),link(123,3)]},url);
 assert.deepEqual(images,[img+1,img+3]);
 await DMPreview.remember(sender.url,url,[...images,'https://example.org/media/x']);
 assert.deepEqual((await DMPreview.lookup({url},sender)).images,images);
 assert.equal((await DMPreview.lookup({url},{url:'https://x.com/i/chat/g456'})).images,undefined);
 const other={url:'https://x.com/i/chat/g789',tab:{windowId:4}};
 chrome.tabs={
   query:async q=>{assert.equal(q.windowId,4);return [{id:1,url:url+'4'},{id:2,url}]},
   sendMessage:async id=>{assert.equal(id,2);return {images:[img]}}
 };
 assert.deepEqual(await DMPreview.lookup({url,open:false},other),{images:[img]});
 chrome.tabs.query=async()=>[];
 assert.deepEqual(await DMPreview.lookup({url,open:true},{...sender,tab:{windowId:4},url:'https://x.com/i/chat/g777'}),{});
 console.log('PASS: photos, quote exclusion, URL filtering, conversation isolation');
})();

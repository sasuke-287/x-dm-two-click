const assert=require('node:assert/strict');
global.window=global;
global.location=new URL('https://x.com/i/chat/g123');
global.document=new EventTarget();
global.XMLHttpRequest=class extends EventTarget {open(){}};
let data;
global.fetch=async()=>Response.json({data});
require('../received-photos.js');
require('../post-response.js');
const id='1000000000000000001';
const url=n=>'https://api.x.com/graphql/test/GetPostById?variables='+encodeURIComponent(JSON.stringify({postId:n}));
const img='https://pbs.twimg.com/media/FixturePhoto_01.jpg';
const photo=original_img_url=>({original_img_url,original_img_height:1205,original_img_width:1660});
const post=(rest_id,media,quote=null)=>({rest_id,legacy:{extended_entities:{media}},quoted_status_result:{result:quote}});
const get=DMReceivedPhotos.get;
function send(n,result){
 const x=new XMLHttpRequest();
 x.open('GET',url(n));
 x.status=200;
 x.responseText=JSON.stringify({data:{post:{result}}});
 x.dispatchEvent(new Event('load'));
}
(async()=>{
 data={post:{result:post(id,[photo(img)])}};
 const r=await fetch(url(id));
 assert.deepEqual(await r.json(),{data});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(get(id),[{id,images:[img]}]);
 const four=['a','b','c','d'].map(x=>img.replace('FixturePhoto_01',x));
 let nested=post('25',[photo(img)]);
 for(let n=24;n>5;n--) nested=post(String(n),[],nested);
 send('5',post('5',[...four.map(photo),photo(img)],nested));
 assert.deepEqual(get('5')[0].images,four);
 assert.equal(get('5').length,21);
 assert.deepEqual(get('5')[20].images,[img]);
 send('26',post('26',[],post('27',[photo(img)])));
 assert.deepEqual(get('26').map(g=>g.images),[[],[img]]);
 send('28',post('29',[photo(img)]));
 send('30',post('30',[photo('https://example.org/media/a.jpg')]));
 send('31',{...post('31',[photo(img)]),possibly_sensitive:true});
 for(const n of ['28','29','30'])assert.equal(get(n),undefined);
 send('32',{postId:'32',core:{photos:[photo(img)]}});
 assert.deepEqual(get('32')[0].images,[img]);
 assert.equal(DMReceivedPhotos.status('32'),'matched data.post.result.core.photos.0.original_img_url');
 assert.equal(DMReceivedPhotos.status('28').split(' ')[0],'mismatch');
 assert.match(DMReceivedPhotos.status('31'),/^matched-advisory /);
 assert.deepEqual(get('31')[0].images,[img]);
 const sample={rest_id:'33',possibly_sensitive:true,media_entities:[
   {media_results:{result:{media_info:photo(img),sensitive_media_warning:{adult_content:false,graphic_violence:false}}}}]};
 const otherPhoto='https://pbs.twimg.com/media/Fixture-Photo02.jpg';
 const media={sensitive_media_warning:{adult_content:true},media_results:{result:{media_info:photo(otherPhoto)}}};
 send('37',{rest_id:'37',media_entities:[media]});
 assert.deepEqual(get('37')[0].images,[otherPhoto]);
 assert.match(DMReceivedPhotos.status('37'),/^matched-advisory /);
 send('38',{rest_id:'38',media_entities:[{...media,interstitial:{}}]});
 assert.equal(get('38'),undefined);
 send('33',sample);
 assert.deepEqual(get('33')[0].images,[img]);
 for(const [n,flag,reason] of [
   ['34',{is_sensitive:true},'explicit-sensitive'],
   ['35',{sensitive_media_warning:{adult_content:true}},'media-warning'],
   ['36',{interstitial:{title:'warning'}},'visibility']
 ]) {
   send(n,{...sample,rest_id:n,...flag});
   assert.equal(get(n),undefined);
   assert.equal(DMReceivedPhotos.status(n).split(' ')[0],reason);
 }
 location.pathname='/i/chat/g456';
 assert.equal(get(id),undefined);
 console.log('PASS: fetch, XHR, response integrity, 4 photos, quote-only, 20 quotes, filtering and chat isolation');
})();
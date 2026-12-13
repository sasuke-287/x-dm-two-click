const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const core=require('../core.js');
class E {
 constructor(kind='',href=''){this.kind=kind;this.href=href;this.tagName=href?'A':'DIV';this.children=[];}
 add(...xs){for(const x of xs){this.children.push(x);x.parentElement=this;}return this;}
 contains(x){return this===x||this.children.some(c=>c.contains(x));}
 querySelectorAll(s){const all=this.children.flatMap(c=>[c,...c.querySelectorAll('*')]);return s==='*'?all:all.filter(c=>s==='a[href]'?!!c.href:s.includes('composer-post-chip')?c.kind==='chip':c.kind==='preview');}
}
const c={DMShare:core};vm.runInNewContext(fs.readFileSync('payload.js','utf8'),c);
const url=id=>`https://x.com/user/status/${id}`;
function fixture(depth){const composer=new E(),preview=new E('preview'),item=new E(),card=new E();composer.add(preview.add(item.add(card.add(new E('a',url(1))))));let inner=card;for(let i=0;i<depth;i++){const next=new E();inner.add(new E().add(next.add(new E('a',url(i+2)))));inner=next;}return {composer,preview,item,card,inner};}
for(const depth of [0,1,2,5,20]){const f=fixture(depth);const result=c.DMSharePayload.card(f.composer,url(1));assert(result.valid);assert.equal(result.root,f.card);if(depth)assert(!c.DMSharePayload.card(f.composer,url(2)).valid);}
let f=fixture(2);f.preview.add(new E().add(new E('a',url(99))));assert(!c.DMSharePayload.card(f.composer,url(1)).valid);
f=fixture(2);f.item.add(new E('a',url(99)));assert(!c.DMSharePayload.card(f.composer,url(1)).valid);
f=fixture(2);f.card.add(new E('a',url(99)));assert(!c.DMSharePayload.card(f.composer,url(1)).valid);
f=fixture(2);f.composer.add(new E('a',url(99)));assert(!c.DMSharePayload.card(f.composer,url(1)).valid);
assert(!c.DMSharePayload.card(new E(),url(1)).valid);
console.log('PASS: ordinary/1/2/5/20-level quotes; wrong outer post, multiple cards, ambiguous outer URLs, outside links and empty card rejected');

function chipFixture(){const composer=new E(),preview=new E('preview'),item=new E(),chip=new E('chip',url(1));composer.add(preview.add(item.add(chip)));return {composer,preview,item,chip};}
let fchip=chipFixture();assert(c.DMSharePayload.card(fchip.composer,url(1)).valid);assert.equal(c.DMSharePayload.card(fchip.composer,url(1)).root,fchip.chip);
assert(!c.DMSharePayload.card(fchip.composer,url(2)).valid);
fchip.chip.add(new E('a',url(2)));assert(c.DMSharePayload.card(fchip.composer,url(1)).valid);
fchip.item.add(new E('a',url(99)));assert(!c.DMSharePayload.card(fchip.composer,url(1)).valid);
fchip=chipFixture();fchip.item.add(new E('chip',url(1)));assert(!c.DMSharePayload.card(fchip.composer,url(1)).valid);
fchip=chipFixture();fchip.preview.add(new E());assert(!c.DMSharePayload.card(fchip.composer,url(1)).valid);
fchip=chipFixture();fchip.chip.tagName='DIV';assert(!c.DMSharePayload.card(fchip.composer,url(1)).valid);
console.log('PASS: new post chip, nested quote links, wrong target, extra card/link/chip and malformed chip');

const wrapped = chipFixture();
const inner = new E().add(wrapped.chip, new E('button'));
wrapped.item.children = [];
wrapped.item.add(inner);
assert(c.DMSharePayload.card(wrapped.composer,url(1)).valid);
assert(!c.DMSharePayload.card(wrapped.composer,url(2)).valid);
wrapped.item.add(new E('attachment'));
assert(!c.DMSharePayload.card(wrapped.composer,url(1)).valid);

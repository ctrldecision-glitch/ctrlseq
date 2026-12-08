import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Run against Wrangler Pages locally or the deployed site. This makes no
// payment requests and never creates a customer record.
const origin = process.argv[2] || 'http://127.0.0.1:4360';
const production = 'https://ctrlseq.com';
const headline = 'Your booking page rewritten in the order a $1,000–$3,000 buyer needs to decide.';
const title = headline + ' | CTRLSEQ';
const description = headline + ' For coaches and consultants with a live booking or application page.';
const imageURL = production + '/images/ctrlseq-social-cover.png';
async function get(path, userAgent = 'Mozilla/5.0 CTRLSEQ-Metadata-Verification') {
  const response = await fetch(origin + path, {headers:{'User-Agent':userAgent,'Cache-Control':'no-cache'}});
  assert.equal(response.status,200,path);
  return response;
}
function head(html) {
  const source = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  assert.ok(source,'Expected initial HTML head');
  const metadata = new Map();
  for (const tag of source.matchAll(/<(?:meta|link)\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...tag[0].matchAll(/([\w:-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
    const key = attrs.property || attrs.name || (attrs.rel==='canonical'?'canonical':null);
    if (!key) continue;
    assert.ok(!metadata.has(key),'Duplicate metadata: '+key);
    metadata.set(key,attrs.content || attrs.href);
  }
  return {source,metadata,title:source.match(/<title>([\s\S]*?)<\/title>/i)?.[1]};
}
const homepage = await get('/');
assert.match(homepage.headers.get('content-type'),/^text\/html/);
assert.equal(homepage.headers.get('x-robots-tag'),null);
const html = await homepage.text();
const home = head(html);
assert.equal(home.title,title);
assert.equal(home.metadata.get('description'),description);
assert.equal(home.metadata.get('canonical'),production+'/');
for (const prefix of ['og','twitter']) {
  assert.equal(home.metadata.get(prefix+':title'),title);
  assert.equal(home.metadata.get(prefix+':description'),description);
  assert.equal(home.metadata.get(prefix+':url'),production+'/');
  assert.equal(home.metadata.get(prefix+':image'),imageURL);
}
assert.equal(home.metadata.get('twitter:card'),'summary_large_image');
assert.equal(home.metadata.get('og:image:width'),'1200');
assert.equal(home.metadata.get('og:image:height'),'630');
assert.equal(home.metadata.get('og:image:type'),'image/png');
assert.ok(!/\$149|149\.00/.test(home.source),'Outdated service price in metadata');
assert.ok(description.length<=160,'Description is too long for the intended snippet');
const script = html.match(/src="([^\"]+\.js)"/)?.[1];
assert.ok(script?.startsWith('/assets/'));
assert.ok(script.startsWith('/assets/index-'),'Keep the original Vite entry filename');
for (const path of ['/intake','/intake/','/intake///',
  '/intake?paypal=return&token=METADATA-ROUTING-CHECK&PayerID=METADATA-ROUTING-CHECK',
  '/intake?paypal=cancel&token=METADATA-ROUTING-CHECK',
  '/intake/?paypal=return&token=METADATA-ROUTING-CHECK','/intake.html?paypal=cancel&token=METADATA-ROUTING-CHECK']) {
  const response = await get(path);
  assert.match(response.headers.get('content-type'),/^text\/html/);
  assert.equal(response.headers.get('x-robots-tag'),'noindex, follow',path);
  assert.equal(new URL(response.url).search,new URL(origin+path).search,'Callback query changed');
  const intake = await response.text();
  const data = head(intake);
  assert.equal(data.title,'CTRLSEQ | Decision Architecture',path);
  assert.ok(!data.metadata.has('canonical'),path);
  assert.ok(![...data.metadata.keys()].some(k=>k.startsWith('og:')||k.startsWith('twitter:')),path);
  assert.equal(intake.match(/src="([^\"]+\.js)"/)?.[1],script,'Intake must use the same React bundle');
}
const image = await get('/images/ctrlseq-social-cover.png');
assert.match(image.headers.get('content-type'),/^image\/png/);
const bytes = Buffer.from(await image.arrayBuffer());
assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
assert.equal(bytes.readUInt32BE(16),1200);
assert.equal(bytes.readUInt32BE(20),630);
assert.deepEqual(bytes,await readFile(new URL('../public/images/ctrlseq-social-cover.png',import.meta.url)));
for (const agent of ['facebookexternalhit/1.1','Twitterbot/1.0','LinkedInBot/1.0']) {
  const response = await get('/',agent);
  assert.equal(head(await response.text()).metadata.get('og:image'),imageURL);
  const cover = await get('/images/ctrlseq-social-cover.png',agent);
  assert.match(cover.headers.get('content-type'),/^image\/png/);
}
console.log('PASS: initial homepage metadata, isolated intake/callback metadata, noindex, shared React bundle, 1200×630 PNG and social-crawler user-agent requests.');

import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

// Post-process HTML only. Keep Vite's original entry, JavaScript filename,
// renderer, styles, images and body unchanged.
const file = new URL('../dist/index.html', import.meta.url);
const original = await readFile(file, 'utf8');
const originalTitle = '<title>CTRLSEQ | Decision Architecture</title>';
assert.equal(original.split(originalTitle).length, 2, 'Expected the original HTML shell');
assert.ok(!/rel="canonical"|property="og:|name="twitter:/.test(original), 'Intake shell must not inherit homepage metadata');

const headline = 'Your booking page rewritten in the order a $1,000–$3,000 buyer needs to decide.';
const title = headline + ' | CTRLSEQ';
const description = headline + ' For coaches and consultants with a live booking or application page.';
const homepage = 'https://ctrlseq.com/';
const image = homepage + 'images/ctrlseq-social-cover.png';
const alt = 'Someone is on your offer page right now. They read the headline. They scroll past the proof. They reach the price. They close the tab.';
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const meta = (attribute, name, content) => `<meta ${attribute}="${name}" content="${escape(content)}" />`;
const metadata = [
  `<title>${escape(title)}</title>`,
  meta('name', 'description', headline),
  `<link rel="canonical" href="${homepage}" />`,
  ...Object.entries({
    type:'website',site_name:'CTRLSEQ',url:homepage,title:headline,description,
    image,'image:secure_url':image,'image:type':'image/png','image:width':'1200','image:height':'630','image:alt':alt,
  }).map(([name,content]) => meta('property','og:'+name,content)),
  ...Object.entries({card:'summary_large_image',url:homepage,title:headline,description,image,'image:alt':alt})
    .map(([name,content]) => meta('name','twitter:'+name,content)),
].join('\n    ');
const updated = original.replace(originalTitle, metadata);
assert.equal(updated.match(/<body[\s\S]*$/)[0], original.match(/<body[\s\S]*$/)[0], 'Visible document must remain unchanged');
assert.deepEqual([...updated.matchAll(/<script\b[^>]*>/g)].map(m=>m[0]), [...original.matchAll(/<script\b[^>]*>/g)].map(m=>m[0]), 'Script loading must remain unchanged');

const cover = await readFile(new URL('../dist/images/ctrlseq-social-cover.png', import.meta.url));
assert.equal(cover.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
assert.equal(cover.readUInt32BE(16), 1200);
assert.equal(cover.readUInt32BE(20), 630);

// Intake receives the exact original document, not a second Vite entry.
await writeFile(new URL('../dist/intake.html', import.meta.url), original);
await writeFile(file, updated);
console.log('Static homepage metadata added; original body, script loading and intake shell preserved.');

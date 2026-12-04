import fs from 'node:fs/promises';
const urls=JSON.parse(await fs.readFile('tmp/presentation-build/thumbnail-urls.json','utf8'));
await fs.mkdir('tmp/presentation-build/native-renders',{recursive:true});
await Promise.all(urls.map(async(url,i)=>{const r=await fetch(url);if(!r.ok)throw Error('Thumbnail '+r.status);await fs.writeFile('tmp/presentation-build/native-renders/slide-'+String(i+1).padStart(2,'0')+'.png',new Uint8Array(await r.arrayBuffer()))}));
console.log('Downloaded 14 native slide previews for inspection.');

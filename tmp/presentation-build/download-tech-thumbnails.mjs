import fs from 'node:fs/promises';
const urls=JSON.parse(await fs.readFile('tmp/presentation-build/tech-thumbnail-urls.json','utf8'));
await fs.mkdir('tmp/presentation-build/tech-native-renders',{recursive:true});
const selected=process.argv.slice(2).map(Number);
await Promise.all(urls.map(async(url,i)=>{if(selected.length&&!selected.includes(i+1))return;const r=await fetch(url);if(!r.ok)throw Error('Thumbnail '+r.status);await fs.writeFile('tmp/presentation-build/tech-native-renders/slide-'+String(i+1).padStart(2,'0')+'.png',new Uint8Array(await r.arrayBuffer()))}));
console.log('Downloaded '+urls.length+' native slide previews for inspection.');

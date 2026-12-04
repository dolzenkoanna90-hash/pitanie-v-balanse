import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile} from 'node:fs/promises';
const root=new URL('../web/',import.meta.url);
const assets=(await readdir(new URL('assets/',root)))
  .filter(name=>/^(?:meal-\d+\.webp|mark\.svg|(?:comfortaa|manrope)-[\w-]+\.woff2|offline-\d+\.png)$/.test(name))
  .map(name=>'assets/'+name);
for (const n of [192,512]) if(!assets.includes('assets/offline-'+n+'.png')) throw new Error('Missing app icon '+n);
const core=[
  'index.html','styles.css?v=offline1','app.js?v=offline1','offline.js','app.webmanifest',
  'backup.js','cloud-config.js','cloud-panel.js','cloud-sync.js','catalog.js','food-lookup.js','icons.js','metrics.js','nutrition.js',
  'recipe-details.js','shopping.js','state.js','products.json',...assets
].sort();
const hash=createHash('sha256');
hash.update(await readFile(new URL('sw.js',root)));
for(const name of core){
  hash.update(name+'\0');
  hash.update(await readFile(new URL(name,root)));
}
const build={version:hash.digest('hex').slice(0,20),core};
await writeFile(new URL('offline-assets.js',root),'self.PITANIE_OFFLINE='+JSON.stringify(build)+';\n');
console.log('Offline pack:',build.version,core.length,'files.');

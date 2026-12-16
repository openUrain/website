import {accountAssets} from './account-assets.mjs';
import {staticHeaders} from './static-headers.mjs';
import {cp,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {paths} from './bridge.mjs';
import {authorityPaths} from './authority.mjs';

const root=new URL('../../',import.meta.url);
const built=new URL('dist/',root);
const bundleRequire=createRequire(import.meta.resolve('astro/package.json'));
const {rolldown}=bundleRequire('rolldown');
const bundle=await rolldown({input:fileURLToPath(new URL('composition.mjs',import.meta.url)),platform:'neutral'});
try{
  const builtJS=await bundle.generate({format:'es',codeSplitting:false});
  if(builtJS.output.length!==1||builtJS.output[0].imports.length)throw Error('Pages bundle not self-contained');
  await writeFile(new URL('_worker.js',built),builtJS.output[0].code);
}finally{await bundle.close();}
await writeFile(new URL('_routes.json',built),JSON.stringify({version:1,include:[...paths,...authorityPaths],exclude:[]})+'\n');
await mkdir(new URL('account/',built),{recursive:true});
for(const file of accountAssets)
  await cp(new URL('experiments/apex/web/'+file,root),new URL('account/'+file,built));

await staticHeaders(built);

import {accountAssets} from './account-assets.mjs';
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {staticHeaders} from './static-headers.mjs';
import {paths} from './bridge.mjs';
const root=new URL('../../',import.meta.url);
const built=new URL('dist/',root);
const route=process.argv[2]==='--route';
const assets=route?new URL('dist/account/',import.meta.url):new URL('account/',built);
await mkdir(assets,{recursive:true});
if(!route){
  // Pages accepts a self-contained Workerd module with a single exported handler.
  // The source's named helpers are for Node/the dedicated Worker's imported module.
  const source=await readFile(new URL('bridge.mjs',import.meta.url),'utf8');
  const pages=source.replace(/^export (?=(?:async )?function |const )/gm,'');
  if(pages.match(/^export /gm)?.length!==1||!pages.includes('export default {'))throw Error('invalid Pages entry');
  await writeFile(new URL('_worker.js',built),pages);
  await writeFile(new URL('_routes.json',built),JSON.stringify({version:1,include:paths,exclude:[]})+'\n');
}
const ui=new URL('experiments/apex/web/',root);
const presence=route
  ? '<script>'+await readFile(new URL('presence.js',ui),'utf8')+'</script>'
  : '<script src="/account/presence.js" defer></script>';
for(const file of accountAssets)
  await cp(new URL(file,ui),new URL(file,assets));

// Opt-in candidate only. The official default build and all independently deployed product sites are unchanged.
const rewrite=async dir=>{
  for(const entry of await readdir(dir,{withFileTypes:true})) {
    const destination=new URL(entry.name+(entry.isDirectory()?'/':''),dir);
    if(entry.isDirectory())await rewrite(destination);
    else if(entry.name.endsWith('.html')){
      const html=await readFile(destination,'utf8');
      const patched=html.replaceAll('href="https://account.openurain.com/account"','href="/account"')
        .replace('</body>',presence+'</body>');
      if(html===patched)throw Error('account candidate rewrite unexpectedly empty');
      await writeFile(destination,patched);
    }
  }
};
await rewrite(built);
if(route)await staticHeaders(built,{allowPresence:true});

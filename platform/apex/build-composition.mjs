import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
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
for(const file of ['coast.svg','ui.css','ui.js','presence.js'])
  await cp(new URL('experiments/apex/web/'+file,root),new URL('account/'+file,built));

// Pages _headers applies only to static assets, never Pages Functions decisions.
const scripts=new Set(),styles=new Set();
const digest=text=>"'sha256-"+createHash('sha256').update(text.replace(/\r\n?/g,'\n')).digest('base64')+"'";
const walk=async dir=>{
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const target=new URL(entry.name+(entry.isDirectory()?'/':''),dir);
    if(entry.isDirectory())await walk(target);
    else if(entry.name.endsWith('.html')){
      const html=await readFile(target,'utf8');
      for(const [,attrs,text] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
        if(/\bsrc\s*=/i.test(attrs))throw Error('Static CSP requires verified inline entry scripts');
        scripts.add(digest(text));
      }
      for(const [,text] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))styles.add(digest(text));
    }
  }
};
await walk(built);
const csp=[
  "default-src 'none'","base-uri 'none'","object-src 'none'","frame-ancestors 'none'",
  "form-action 'none'","worker-src 'none'","img-src 'self'","font-src 'self'","style-src 'self' "+[...styles].sort().join(' '),
  "script-src "+([...scripts].sort().join(' ')||"'none'"),"connect-src 'none'","media-src 'self'",
].join('; ');
await writeFile(new URL('_headers',built),'/*\n  Content-Security-Policy: '+csp+'\n  X-Content-Type-Options: nosniff\n');

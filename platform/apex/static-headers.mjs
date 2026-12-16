import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile} from 'node:fs/promises';

export async function staticHeaders(built,{allowPresence=false}={}){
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
    "script-src "+([...scripts].sort().join(' ')||"'none'"),allowPresence ? "connect-src 'self'" : "connect-src 'none'","media-src 'self'",
  ].join('; ');
  await writeFile(new URL('_headers',built),'/*\n  Content-Security-Policy: '+csp+'\n  X-Content-Type-Options: nosniff\n');
}

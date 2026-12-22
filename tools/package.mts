import { buildSync, transformSync } from 'esbuild';
import { unzipSync, zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';

export const root = resolve(import.meta.dirname,'..');
export type Target = {
  project: string;
  name: string;
  folder: string;
  entries: string[];
  assets: string[];
};
const shared = ['core/player','core/session','core/settings','core/preferences','core/scheduler','core/monitor','core/update',
  'ui/i18n','ui/appearance','ui/popup'];
const sharedAssets = ['icon16.png','icon32.png','icon48.png','icon128.png','popup.css'];
const baseAssets = ['manifest.json','popup.html','privacy.html','_locales/en/messages.json','_locales/ru/messages.json'];
export const universal: Target = {
  project:root, name:'vprok',folder:'universal',
  entries:['universal/access','universal/bootstrap','universal/disk','universal/embed','universal/worker'],assets:[]
};

export function policy(html:string) {
  const lines=['[Русский](#политика-конфиденциальности) · [English](#privacy-policy)'];
  const sections=[...html.matchAll(/<main lang="(\w+)">([\s\S]*?)<\/main>/g)];
  assert.deepEqual(sections.map(m=>m[1]),['ru','en']);
  for(const section of sections) for(const line of section[2].trim().split(/\r?\n/)) {
    const match=line.trim().match(/^<(h1|h2|p)>(.*)<\/\1>$/);
    assert(match,'Unsupported privacy markup');
    const text=match[2].replace(/<\/?b>/g,'**').replaceAll('&amp;','&');
    assert(!text.includes('<'),'Unsupported inline markup');
    lines.push((match[1]==='h1'?'# ':match[1]==='h2'?'## ':'')+text);
  }
  return lines.join('\n\n')+'\n';
}

function source(folder:string,name:string) {
  for(const part of name.split('/')) {
    assert(part && part!=='.' && part!=='..' && !part.includes('\\'),'Invalid path');
    folder=join(folder,part);
    assert(!lstatSync(folder).isSymbolicLink(),'Symlink in source: '+name);
  }
  return readFileSync(folder);
}
type Files = Record<string,Buffer>;
export function collect(target:Target): Files {
  const files:Files={};
  const add=(name:string,bytes:Buffer)=>{
    assert(!Object.hasOwn(files,name),'Duplicate runtime file: '+name);
    files[name]=bytes;
  };
  const {project}=target;
  const assets=[...baseAssets,...target.assets];
  const listed=readdirSync(join(project,'assets'),{recursive:true,withFileTypes:true})
    .filter(d=>!d.isDirectory() && d.name!=='.DS_Store')
    .map(d=>join(d.parentPath,d.name));
  const expected=project===root?[...assets,...sharedAssets]:assets;
  assert.deepEqual(listed.sort(),expected.map(n=>join(project,'assets',n)).sort(),'Unexpected or missing asset');
  for(const name of sharedAssets) add(name,source(root,'assets/'+name));
  for(const name of assets) add(name,source(project,'assets/'+name));
  for(const name of ['LICENSE','NOTICE']) add(name+'.txt',source(root,name));
  for(const entry of [...shared,...target.entries]) {
    const folder=shared.includes(entry)?root:project;
    const name=entry.split('/').at(-1)+'.js';
    const input=source(folder,'src/'+entry+'.ts');
    // Bundle the MAIN-world module in a closure. Classic isolated scripts
    // keep their globals across injections in the same extension context.
    const code=entry==='core/player' ? buildSync({
      absWorkingDir:root,entryPoints:['src/core/player.ts'],bundle:true,write:false,
      platform:'browser',format:'iife',target:'chrome111',legalComments:'none'
    }).outputFiles[0].text : transformSync(input,{loader:'ts',target:'chrome111',treeShaking:false}).code;
    new Script(code,{filename:name});
    add(name,Buffer.from(code));
  }
  const manifest=JSON.parse(files['manifest.json'].toString());
  const version=JSON.parse(source(project,'package.json').toString()).version;
  assert.match(version,/^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version_name,version);
  assert.equal(manifest.version,version);
  assert.equal(manifest.manifest_version,3);
  if(project===root) {
    assert.deepEqual(manifest.permissions,['storage','activeTab','scripting','alarms']);
    assert.deepEqual(manifest.optional_host_permissions,['https://*/*']);
    assert(!manifest.host_permissions && !manifest.content_scripts,'Universal access is opt-in');
  }
  const needs=[manifest.background.service_worker,manifest.action.default_popup,...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)];
  for(const item of manifest.content_scripts??[]) needs.push(...item.js,...(item.css??[]));
  for(const page of ['popup.html','privacy.html']) {
    const html=files[page].toString();
    for(const link of html.matchAll(/(?:src|href)="([^"]*)"/g)) needs.push(link[1]);
  }
  for(const n of needs) assert(typeof n==='string' && Object.hasOwn(files,n),'Missing local resource '+n);
  for(const lang of ['ru','en']) {
    const messages=JSON.parse(files['_locales/'+lang+'/messages.json'].toString());
    for(const key of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) assert(messages[key[1]]?.message,key[1]);
  }
  const html=files['privacy.html'].toString();
  assert(html.includes(' · '+version+'</span>'),'Privacy version mismatch');
  assert.equal(policy(html),source(project,'PRIVACY.md').toString(),'Privacy policy out of sync');
  // Fingerprint the unpatched package, then checksum the final runtime files.
  // Identical builds have identical IDs, independent of paths and timestamps.
  const checksums=()=>Object.fromEntries(Object.keys(files).sort().map(path=>
    [path,createHash('sha256').update(files[path]).digest('hex')]));
  const id=createHash('sha256').update(JSON.stringify(checksums())).digest('hex');
  const update=files['update.js'].toString().replace('__VPROK_BUILD__',id)
    .replace('__VPROK_EDITION__',target.name).replace('"__VPROK_NAME__"',()=>JSON.stringify(manifest.name));
  new Script(update,{filename:'update.js'});
  files['update.js']=Buffer.from(update);
  add('build.json',Buffer.from(JSON.stringify({edition:target.name,version,id,files:checksums()})));
  return files;
}

function directory(folder:string) {
  if(!existsSync(folder)) mkdirSync(folder);
  assert(lstatSync(folder).isDirectory(),'Invalid output path '+folder);
}
function write(folder:string,name:string,data:Uint8Array) {
  const parts=name.split('/');
  const file=parts.pop()!;
  assert(/^[\w.-]+$/.test(file) && file!=='.' && file!=='..');
  for(const part of parts) {
    assert(/^[\w-]+$/.test(part));
    folder=join(folder,part);
    directory(folder);
  }
  const output=join(folder,file);
  if(existsSync(output) && lstatSync(output).isFile() && readFileSync(output).equals(data)) return;
  const tmp=output+'.'+process.pid+'.tmp';
  writeFileSync(tmp,data,{flag:'wx'});
  renameSync(tmp,output);
}
export function unpack(folder:string,files:Files) {
  directory(folder);
  for(const [name,bytes] of Object.entries(files)) if(name!=='manifest.json' && name!=='build.json') write(folder,name,bytes);
  write(folder,'manifest.json',files['manifest.json']);
  write(folder,'build.json',files['build.json']);
}
export function build(target:Target) {
  const files=collect(target);
  const version=JSON.parse(files['manifest.json'].toString()).version;
  const name=target.name+'-'+version+'-chrome.zip';
  const sorted=Object.keys(files).sort();
  const zip=zipSync(Object.fromEntries(sorted.map(k=>[k,files[k]])),{level:9,mtime:new Date(1980,0,1)});
  const opened=unzipSync(zip);
  assert.deepEqual(Object.keys(opened).sort(),sorted);
  for(const key of sorted) assert(files[key].equals(opened[key]),key);
  const hash=createHash('sha256').update(zip).digest('hex');
  const dist=join(target.project,'dist');
  directory(dist);
  unpack(join(dist,target.folder),files);
  write(dist,name,zip);
  write(dist,name+'.sha256',Buffer.from(hash+'  '+name+'\n'));
  console.log(name+' · '+sorted.length+' files · '+hash);
  return files;
}
export function develop(projects:string[],compile:()=>void) {
  compile();
  if(!process.argv.includes('--watch')) return;
  // Poll only build inputs in dev mode. Recursive OS watchers may fail
  // asynchronously with EMFILE on macOS, even with just a few directories.
  function snapshot() {
    const entries:string[]=[];
    for(const project of new Set(projects)) {
      const paths=['package.json','PRIVACY.md','LICENSE','NOTICE'];
      for(const dir of ['src','assets']) {
        const names=readdirSync(join(project,dir),{recursive:true,encoding:'utf8'});
        for(const name of names) paths.push(join(dir,name));
      }
      for(const path of paths.sort()){
        const stat=statSync(join(project,path),{throwIfNoEntry:false});
        if(stat?.isFile()) entries.push(project,path,String(stat.mtimeMs),String(stat.size));
      }
    }
    return entries.join('\n');
  }
  let last=snapshot();
  setInterval(()=>{
    try {
      const next=snapshot();
      if(next===last) return;
      last=next;
      compile();
    } catch(error) { console.error(error); }
  },900);
  console.log('Watching source files. Press Ctrl+C to stop.');
}

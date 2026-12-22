const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {unzipSync}=require('fflate');
const {collect,policy,build,universal,root}=require('../tools/package.mts');
const version=require('../package.json').version;
const name='vprok-'+version+'-chrome.zip';
const read=file=>fs.readFileSync(path.join(root,'dist',file));
const archive=unzipSync(read(name));
function temp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vprok-pack-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const entry of ['assets/manifest.json','assets/_locales','assets/popup.html','assets/privacy.html','package.json','PRIVACY.md','src/universal'])
    fs.cpSync(path.join(root,entry),path.join(dir,entry),{recursive:true});
  return {...universal,project:dir};
}
test('archive and unpacked build match the runtime allowlist byte for byte',()=>{
  const files=collect(universal);
  assert.deepEqual(Object.keys(files).sort(),Object.keys(archive).sort());
  for(const key of Object.keys(files)){
    assert(files[key].equals(archive[key]),key);
    assert(files[key].equals(read('universal/'+key)),key);
  }
  assert.equal(JSON.parse(Buffer.from(archive['manifest.json'])).version,version);
  assert.match(Buffer.from(archive['NOTICE.txt']).toString(),/GPL-3.0-only/);
});
test('checksum names the inner Chrome ZIP',()=>{
  const digest=createHash('sha256').update(read(name)).digest('hex');
  assert.equal(read(name+'.sha256').toString(),digest+'  '+name+'\n');
});
test('a second build is deterministic and has no local paths',t=>{
  const target=temp(t);
  build(target);
  assert(read(name).equals(fs.readFileSync(path.join(target.project,'dist',name))));
  for(const bytes of Object.values(archive)) assert(!Buffer.from(bytes).includes(root));
});
test('unexpected assets fail the package check',t=>{
  const target=temp(t);
  fs.writeFileSync(path.join(target.project,'assets/debug.json'),'{}');
  assert.throws(()=>collect(target),/Unexpected or missing/);
});
test('missing packaged script is detected',t=>{
  const target=temp(t);
  target.entries=target.entries.filter(s=>s!=='universal/access');
  assert.throws(()=>collect(target),/access.js/);
});
test('invalid release versions fail the build',t=>{
  const target=temp(t);
  fs.writeFileSync(path.join(target.project,'package.json'),'{"version":"../bad"}');
  assert.throws(()=>collect(target),/match|input/i);
});
test('missing locale entries fail the build',t=>{
  const target=temp(t);
  fs.writeFileSync(path.join(target.project,'assets/_locales/en/messages.json'),'{}');
  assert.throws(()=>collect(target),/title|description/);
});
test('symlinks are excluded from the package',t=>{
  const target=temp(t);
  const file=path.join(target.project,'assets/popup.html');
  fs.unlinkSync(file);
  fs.symlinkSync(path.join(root,'assets/popup.html'),file);
  assert.throws(()=>collect(target),/Symlink/);
});
test('privacy page must carry both languages and the current version',t=>{
  assert.throws(()=>policy('<main lang="ru"><p>Text</p></main>'));
  const target=temp(t);
  const file=path.join(target.project,'assets/privacy.html');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(version,'0.0.0'));
  assert.throws(()=>collect(target),/Privacy version/);
});

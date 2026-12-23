const {test}=require('node:test');
const assert=require('node:assert/strict');
const {releaseNotes}=require('../tools/release-notes.mts');

test('selects only the exact release section, preserving Markdown and nested headings',()=>{
  const body='- Первый пункт\n\n### Chrome\n\n- `$HOME` and **Markdown**';
  const text='# Changelog\n\n## Unreleased\n\nNext\n\n## 2.4.0\n\n'+body+'\n\n## 2.3.0\n\nOld';
  assert.equal(releaseNotes(text,'2.4.0'),body+'\n');
  assert.equal(releaseNotes(text.replaceAll('\n','\r\n'),'2.4.0','v2.4.0'),body+'\n');
  assert.equal(releaseNotes(text,'2.3.0'),'Old\n');
});

test('rejects a mismatched tag, invalid version, missing, duplicate or empty notes',()=>{
  const text='## 2.4.0\nBody\n';
  for(const tag of ['','v2.4.1','v2.4.0-beta','2.4.0'])assert.throws(()=>releaseNotes(text,'2.4.0',tag));
  assert.throws(()=>releaseNotes(text,'2.4.0-beta'));
  for(const input of ['## 2.4.00\nText',text+text,'## 2.4.0\n  \n## 2.3.0\nOld']){
    assert.throws(()=>releaseNotes(input,'2.4.0'));
  }
});

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Read from the calling project so a pinned copy can serve another edition.
export function releaseNotes(markdown:string, version:string, tag?:string) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  if (tag !== undefined) assert.equal(tag, 'v'+version, 'Tag and package version must match');
  const sections=markdown.replace(/\r\n/g,'\n').split(/^##[ \t]+/m).slice(1);
  const matches=sections.filter(section=>section.split('\n',1)[0].trim()===version);
  assert.equal(matches.length,1,'Expected one CHANGELOG.md heading for '+version);
  const notes=matches[0].split('\n').slice(1).join('\n').trim();
  assert(notes,'Empty CHANGELOG.md section for '+version);
  return notes+'\n';
}

if (import.meta.main) {
  const {version}=JSON.parse(readFileSync('package.json','utf8'));
  const tag=process.env.GITHUB_REF_TYPE==='tag' ? process.env.GITHUB_REF_NAME || '' : undefined;
  process.stdout.write(releaseNotes(readFileSync('CHANGELOG.md','utf8'),version,tag));
}

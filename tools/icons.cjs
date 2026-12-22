// Rasterize the popup's 24-unit chevron mark at Chrome's toolbar sizes.
// Run with node tools/icons.cjs. No external font or build dependencies.
const {deflateSync} = require('node:zlib');
const {writeFileSync} = require('node:fs');
const path = require('node:path');

function uint(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n >>> 0);
  return bytes;
}
function chunk(name, data) {
  const content = Buffer.concat([Buffer.from(name), data]);
  let crc = -1;
  for (const byte of content) {
    crc ^= byte;
    for (let i=0; i<8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return Buffer.concat([uint(data.length), content, uint(~crc)]);
}
function stroke(x,y,left,width) {
  const dx = x-left, dy = 5-Math.abs(y-12);
  const t = Math.min(1,Math.max(0,(dx*width+dy*5)/(width*width+25)));
  return Math.hypot(dx-t*width,dy-t*5) <= 1.125;
}
function render(n) {
  const rows=Buffer.alloc(n*(4*n+1));
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    let alpha=0, ink=0;
    for (let i=0;i<64;i++) {
      const u=24*(x+(i%8+.5)/8)/n, v=24*(y+((i>>3)+.5)/8)/n;
      if (Math.hypot(Math.max(0,Math.abs(u-12)-5),Math.max(0,Math.abs(v-12)-5))>7) continue;
      alpha++;
      if (stroke(u,v,6,6)||stroke(u,v,13,5)) ink++;
    }
    const ratio=ink/(alpha||1);
    const off=y*(4*n+1)+1+4*x;
    rows.set([136-120*ratio,224-188*ratio,204-173*ratio,255*alpha/64].map(Math.round),off);
  }
  const header=Buffer.concat([uint(n),uint(n),Buffer.from([8,6,0,0,0])]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
for(const size of [16,32,48,128]) writeFileSync(path.join(__dirname,'../assets/icon'+size+'.png'),render(size));

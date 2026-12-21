// Refresh the pinned embedded engine from a local DD Platform checkout.
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if (!process.argv[2]) throw Error('Expected path to DD Platform');
const root = resolve(process.argv[2]);
const dest = resolve('vendor');
process.chdir(root);
execFileSync('bash',['crates/dd-embedded/build-wasm.sh'],{stdio:'inherit'});
const wasm = readFileSync('target/dd-embedded/dd_embedded.wasm');
for (const path of ['/Users/', '/private/var/', '/home/',root,process.env.HOME]) {
  if (path && path.length > 1 && wasm.includes(path)) throw Error('Local paths in Wasm');
}
writeFileSync(dest+'/sql.wasm.gz',gzipSync(wasm,{level:9}));
for (const file of ['connection.mjs','persistent.mjs']) copyFileSync('target/dd-embedded/'+file,dest+'/'+file);
const {notices} = await import(pathToFileURL(resolve('site/notices.mjs')));
writeFileSync(dest+'/notices.txt', notices(true,false,true).replace(/[ \t\r]+$/gm,'').trimEnd()+'\n');

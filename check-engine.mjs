import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {WASI} from 'node:wasi';
import {connect} from './vendor/connection.mjs';
import {verifyFlows} from './languages.test.mjs';

const module=new WebAssembly.Module(gunzipSync(readFileSync('vendor/sql.wasm.gz')));
await verifyFlows(()=>{
  const wasi=new WASI({version:'preview1',args:[],env:{},preopens:{}});
  const instance=new WebAssembly.Instance(module,wasi.getImportObject());
  wasi.initialize(instance);
  return connect(instance);
});

import {WASI} from '@bjorn3/browser_wasi_shim';
import {connect} from '../vendor/connection.mjs';

export async function load() {
  const response = await fetch('./sql.wasm.gz?v='+__WASM__);
  if (!response.ok) throw Error('Engine download failed ('+response.status+')');
  const raw = new Uint8Array(await response.arrayBuffer());
  const bytes = raw[0] === 31 && raw[1] === 139
    ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : raw;
  return WebAssembly.compile(bytes);
}

let module;
export async function open(compiled) {
  module ??= compiled ?? load();
  const wasi = new WASI([],[],[],{debug:false});
  const instance = await WebAssembly.instantiate(await module,{wasi_snapshot_preview1:wasi.wasiImport});
  wasi.initialize(instance);
  return connect(instance);
}

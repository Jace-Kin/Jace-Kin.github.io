// 把 src/lib/client/nebula/ 下的片段拼回单文件 constellation.js。
//
// 为什么要拼回单文件：BaseLayout 通过 ?raw 内联脚本，CSP 哈希直接对
// constellation.js 的字节计算；保持单文件入口，拆分只影响维护方式，
// 不影响加载路径、CSP 或运行时。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'src', 'lib', 'client', 'nebula');
const out = path.join(root, 'src', 'lib', 'client', 'constellation.js');

const header = fs.readFileSync(path.join(dir, '00-header.txt'), 'utf8').trimEnd();
const parts = ['00-state.js', '10-cloud.js', '20-stars.js', '30-runtime.js', '40-interactions.js', '50-boot.js'];

const body = parts
  .map((file) => {
    const code = fs.readFileSync(path.join(dir, file), 'utf8').trimEnd();
    return `  // ---- ${file} ----\n${code}`;
  })
  .join('\n\n');

const source = `${header}\n\n// AUTO-GENERATED from src/lib/client/nebula/*.js — edit the fragments, then run\n// npm run nebula (or npm run build).\n(() => {\n${body}\n})();\n`;

fs.writeFileSync(out, source, 'utf8');
console.log(`[nebula] wrote ${path.relative(root, out)} (${source.length} bytes)`);

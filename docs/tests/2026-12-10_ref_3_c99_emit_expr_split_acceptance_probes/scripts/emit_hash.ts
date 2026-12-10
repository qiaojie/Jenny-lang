// 验收线独立脚本：用 <编译器仓库根> 的编译器对文件清单逐个生成 C99 产物并输出内容哈希。
// 每个文件跑 5 种配置：main64、all_fns64、tests64、all_fns32、all_fns64 的 release+golden+audit+无行号变体。
// 入口文件请用与编译器仓库无关的同一份绝对路径（例如都取待验 worktree 的文件），使两侧输入一致。
// 产物 = cSource + 全部 headers + 全部 units + buildCfgHeader + lowerDump + tests 元信息；失败时记录 错误码+消息。
// 用法：node emit_hash.ts <编译器仓库根> <文件清单> > out.tsv
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
const [root, listFile] = process.argv.slice(2);
const { prepareCheckedCoreProgram } = await import(join(root, "compiler/src/check_file.ts"));
const { generateC99Program } = await import(join(root, "compiler/src/backend/c99/index.ts"));
const files = readFileSync(listFile, "utf8").split("\n").filter(Boolean);
const cfgs: [string, 4 | 8, any][] = [
  ["main64", 8, { entryMode: { kind: "main" } }],
  ["allfns64", 8, { entryMode: { kind: "all_fns", structuredValues: true } }],
  ["tests64", 8, { entryMode: { kind: "tests" } }],
  ["allfns32", 4, { entryMode: { kind: "all_fns" } }],
  ["allfns64rel", 8, { entryMode: { kind: "all_fns" }, release: true, goldenStream: true, auditAlloc: true, auditGc: true, lineDirectives: false, strictHandles: true }],
];
// 产物里的 #line 与模块键会嵌入标准库绝对路径（随编译器仓库根变化），哈希前把 <仓库根>/library/ 替换为 <LIB>/
const rootAbs = resolve(root);
const h = (s: string) => createHash("sha256").update(s.split(rootAbs + "/library/").join("<LIB>/")).digest("hex").slice(0, 16);
for (const f of files) {
  const preps = new Map<number, any>();
  for (const [name, pb, opts] of cfgs) {
    let out: string;
    try {
      let p = preps.get(pb);
      if (p === undefined) { p = prepareCheckedCoreProgram(f, { targetPtrBytes: pb }); preps.set(pb, p); }
      if (p.totalErrors > 0) { out = "CHECKFAIL"; }
      else {
        const g = generateC99Program({ files: p.coreFiles, blueprintFiles: p.blueprintFiles, entryBlueprintFiles: p.entryBlueprintFiles, entryFile: f, targetPtrBytes: pb }, opts);
        out = "OK:" + h(JSON.stringify([g.cSource, g.headers, g.units, g.buildCfgHeader, g.lowerDump, g.tests, g.buildCfgMacros]));
      }
    } catch (e: any) {
      out = "ERR:" + (e?.code ?? e?.name ?? "?") + ":" + h(String(e?.message ?? e));
    }
    console.log(`${f}\t${name}\t${out}`);
  }
}

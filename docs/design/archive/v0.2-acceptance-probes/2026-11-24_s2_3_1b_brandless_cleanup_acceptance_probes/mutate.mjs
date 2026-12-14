// 验收撤回变异（claude-acceptance，2026-11-24）：在 os.tmpdir() 副本上每次只改一处，跑对应单测与规范语料，测完删除副本
// 用法：node mutate.mjs <待验副本根> [变异名...]
import { spawnSync } from "node:child_process";
import { cpSync, symlinkSync, realpathSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const src = process.argv[2];
const only = new Set(process.argv.slice(3));
const MUTS = [
  { id: "A1", file: "compiler/src/frontend/lexer.ts", from: "if (this.atRemovedBrand()) this.rejectRemovedBrand();", to: "if (false) this.rejectRemovedBrand();", note: "撤回词法层迁移诊断（'a 回落为未闭合字符字面量）" },
  { id: "A2", file: "compiler/src/frontend/lexer.ts", from: "const tok: Token = this.sawRemovedBrand", to: "const tok: Token = false", note: "撤回解析器错误恢复标记 afterRemovedBrand（检验“每处品牌恰 1 条”是否锁住）" },
  { id: "A3", file: "compiler/src/sema/type_id.ts", from: "if (evalLayout(inner.elem, ctx, typeParams, seen) === null) return null;", to: "", note: "撤回 arena []T 元素布局递归校验" },
  { id: "A4", file: "compiler/src/backend/js/gen.ts", from: 'for (const v of ["Invalid"]) {', to: 'for (const v of ["Invalid", "BrandMismatch"]) {', note: "后端 ArenaError 变体表恢复 BrandMismatch（检验后端与内建真值源一致性是否被锁）" },
];
const TESTS = ["tests/lexer/run_tests.ts", "tests/parser/run_tests.ts", "tests/builtins/run_tests.ts", "tools/spec_corpus.ts"];

for (const m of MUTS) {
  if (only.size > 0 && !only.has(m.id)) continue;
  const dst = mkdtempSync(join(tmpdir(), `jenny_mut_${m.id}_`));
  try {
    cpSync(src, dst, { recursive: true, filter: (p) => !p.endsWith("node_modules") && !p.includes(".jenny-cache") });
    symlinkSync(realpathSync(join(src, "compiler/node_modules")), join(dst, "compiler/node_modules"));
    const f = join(dst, m.file);
    const s = readFileSync(f, "utf8");
    const n = s.split(m.from).length - 1;
    if (n !== 1) { console.log(`${m.id} 变异锚点出现 ${n} 次，跳过`); continue; }
    writeFileSync(f, s.replace(m.from, m.to));
    console.log(`== ${m.id} ${m.note}`);
    for (const t of TESTS) {
      const r = spawnSync("node", [t], { cwd: join(dst, "compiler"), encoding: "utf8", maxBuffer: 1 << 28 });
      const out = (r.stdout + r.stderr).split("\n");
      const fails = out.filter((l) => /✗|FAIL|失败|不符|❌/.test(l)).slice(0, 8);
      const tail = out.filter((l) => l.trim() !== "").slice(-2);
      console.log(`  ${t}: exit ${r.status}`);
      for (const l of fails) console.log(`    ! ${l.slice(0, 220)}`);
      for (const l of tail) console.log(`    = ${l.slice(0, 220)}`);
    }
  } finally {
    rmSync(dst, { recursive: true, force: true });
  }
}

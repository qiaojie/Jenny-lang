// 撤回变异驱动（S2.3-1a 验收，claude-acceptance）
// 用法：node mutate.mjs <导出副本根目录> <变异编号|all>
// 每刀：复制导出副本到 os.tmpdir()（跳过 node_modules 再建软链）→ 只改一处 → 跑 `tools/spec_corpus.ts --strict`
// → 记录退出码与失败条目 → 删除临时副本。不改导出副本本身。
import { cpSync, symlinkSync, realpathSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const [root, which = "all"] = process.argv.slice(2);
const MUTANTS = {
  A1: {
    desc: "arena_typing.ts noteArenaCompat：删去 arena(mut) []T → arena []T 隐式窄化的 W0306",
    file: "compiler/src/verify/arena/arena_typing.ts",
    from: "    diag(\n      dc,\n      W0306,\n      `${where}：将可写切片",
    to: "    if (false) diag(\n      dc,\n      W0306,\n      `${where}：将可写切片",
  },
  A2: {
    desc: "type_wellformed.ts：删去无品牌 arena? 冗余 E0331",
    file: "compiler/src/verify/type_wellformed.ts",
    from: "        diag(out, E0331, ",
    to: "        if (false) diag(out, E0331, ",
  },
  A3: {
    desc: "type_wellformed.ts：删去 arena(mut) str 的 E0323",
    file: "compiler/src/verify/type_wellformed.ts",
    from: "        diag(out, E0323, ",
    to: "        if (false) diag(out, E0323, ",
  },
  A4: {
    desc: "ownership_checker.ts：删去 drop 路径上的 arena 派生借用 E0202",
    file: "compiler/src/verify/ownership_checker.ts",
    from: "      if (arenaLockedBy !== null) {",
    to: "      if (false && arenaLockedBy !== null) {",
  },
  A5: {
    desc: "arena_typing.ts checkArenaComparison：arena 指针与值混写 == 不再报 E0345（直接放行）",
    file: "compiler/src/verify/arena/arena_typing.ts",
    from: "  const aTy = (lArena ? lt : rt)!;\n  const vTy = lArena ? rt : lt;",
    to: "  if (op === \"==\" || op === \"!=\") return true;\n  const aTy = (lArena ? lt : rt)!;\n  const vTy = lArena ? rt : lt;",
  },
  A6: {
    desc: "arena_typing.ts reportArenaDirectFor：for 直接迭代不再报 E0329（TEMP(T13) 分支之一）",
    file: "compiler/src/verify/arena/arena_typing.ts",
    from: "export function reportArenaDirectFor(dc: DeclCheckCtx, recv: ArenaRefType, span: SourceSpan): void {",
    to: "export function reportArenaDirectFor(dc: DeclCheckCtx, recv: ArenaRefType, span: SourceSpan): void {\n  if (dc) return;",
  },
  A7: {
    desc: "safe_attr.ts：语句级 @safe 不再作为消警作用域（enableStmt 恒假）",
    file: "compiler/src/verify/safe_attr.ts",
    from: "  const enableStmt = opts.enableStmt ?? true;",
    to: "  const enableStmt = false && (opts.enableStmt ?? true);",
  },
  // —— 返工复核（6a79e27b）新增 ——
  B1: {
    desc: "patterns.ts：无品牌 arena 壳上的结构 / 变体 / 字面量模式不再报 E0216（撤 F1 修法）",
    file: "compiler/src/verify/decl_check/patterns.ts",
    from: "    ty.kind === \"TypeRef\" &&\n    ty.ctor === \"arena\" &&\n    ty.brand === null &&\n    (p.kind",
    to: "    false &&\n    ty.kind === \"TypeRef\" &&\n    ty.ctor === \"arena\" &&\n    ty.brand === null &&\n    (p.kind",
  },
  B2: {
    desc: "ownership_checker.ts arenaDomainLockHit：前缀匹配退化为路径全等（撤 F2 的宿主前缀 kill）",
    file: "compiler/src/verify/ownership_checker.ts",
    from: "        if (fields.every((f, i) => lock.fields[i] === f)) return cand.name;",
    to: "        if (fields.length === lock.fields.length && fields.every((f, i) => lock.fields[i] === f)) return cand.name;",
  },
  B3: {
    desc: "arena_typing.ts：无品牌 narrow_to 在 MVP 门禁下不再报 E0109（撤 F3 修法）",
    file: "compiler/src/verify/arena/arena_typing.ts",
    from: "  if (methodName === \"narrow_to\") {\n    if (!dc.in.allowVnext) {",
    to: "  if (methodName === \"narrow_to\") {\n    if (false && !dc.in.allowVnext) {",
  },
  B4: {
    desc: "safe_attr.ts：test 块 / SpinFnDecl 不再收集语句级 @safe（撤 F5 修法）",
    file: "compiler/src/verify/safe_attr.ts",
    from: "      if (enableStmt) walkAstForStmtSafe(item.body, scopes);",
    to: "      if (false && enableStmt) walkAstForStmtSafe(item.body, scopes);",
  },
};

const ids = which === "all" ? Object.keys(MUTANTS) : which.split(",");
for (const id of ids) {
  const m = MUTANTS[id];
  const dst = mkdtempSync(join(tmpdir(), `s231a_mut_${id}_`));
  try {
    cpSync(root, dst, { recursive: true, filter: (p) => !p.endsWith("node_modules") });
    symlinkSync(realpathSync(join(root, "compiler/node_modules")), join(dst, "compiler/node_modules"));
    const f = join(dst, m.file);
    const src = readFileSync(f, "utf8");
    const n = src.split(m.from).length - 1;
    if (n !== 1) { console.log(`${id}  变异锚点匹配 ${n} 处，跳过`); continue; }
    writeFileSync(f, src.replace(m.from, m.to));
    const pi = process.argv.indexOf("--probe");
    if (pi > 0) {
      // 探针模式：在变异副本上对给定探针跑 check（探针路径为绝对路径，只读）
      const r = spawnSync("node", [join(dst, "compiler/src/jenny.ts"), "check", process.argv[pi + 1], "--ai-json"], { encoding: "utf8" });
      const j = JSON.parse(r.stdout);
      const ds = [...j.fenceDiagnostics, ...j.segments.flatMap((s) => s.diagnostics)];
      console.log(`${id}  probe  ${ds.map((d) => `${d.code.split("_")[0]}@${d.span?.startLine}`).filter((c) => !c.startsWith("E0311")).join(" ")}`);
      continue;
    }
    const r = spawnSync("node", ["tools/spec_corpus.ts", "--strict"], { cwd: join(dst, "compiler"), encoding: "utf8", maxBuffer: 1 << 28 });
    const out = (r.stdout || "") + (r.stderr || "");
    const fails = out.split("\n").filter((l) => /✗|FAIL|失败|误报|漏报/.test(l)).slice(0, 8);
    const summary = out.split("\n").filter((l) => /run\s|合计|通过/.test(l)).slice(-3);
    console.log(`${id}  exit=${r.status}  ${m.desc}`);
    for (const l of summary) console.log(`    · ${l.trim().slice(0, 200)}`);
    for (const l of fails) console.log(`    ✗ ${l.trim().slice(0, 200)}`);
  } finally {
    rmSync(dst, { recursive: true, force: true });
  }
}

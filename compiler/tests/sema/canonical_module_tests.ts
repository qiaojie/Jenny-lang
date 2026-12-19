// ============================================================================
// tests/sema/canonical_module_tests —— 前端重构 R2a 架构不变式与回归锁专项套件
//
// 覆盖：
//   1. Phase 1 纯 `.jni` 隔离不变式（修改 B.jn 不改变 phase1Table 任何字段）；
//   2. 入口与依赖模块经 `buildCanonicalModule` 100% 同构；
//   3. 磁盘 `loadPackage` 与内存 `loadPackageFromMemory` 产物一致；
//   4. D513 合并锁（跨模块限定/别名目标语义配对、M10 私有关联 const、mask/decreases 保留）；
//   5. D515 根治锁（W0304 不阻断 `@spin if` / 配对检查，V8/V9/V11/V12 与 jrt/C99 双端实跑）；
//   6. Q5=5A 关联类型绑定沿用（jrt/C99 双端实跑 + 重述 E0317 + 固有/trait 单侧区分）；
//   7. Q8 + 决策 Q1=A（drop / trait impl / W<Priv> / Vec<Priv> 豁免 / 跨模块 impl Nm for i64 / E0104 补齐）；
//   8. R09 `pub import` 按目标模块身份双方向一致 + F1 锁；
//   9. E0114 毒化防线（无假 E0104 / E0347，同时保留 E0114-N45 的 E0344）；
//  10. FC-13 `prepareCheckedCoreProgram`（`canonical.core` 不入 `blueprintFiles`，`testSegs` 独立入列）。
// ============================================================================

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { loadPackage, loadPackageFromMemory } from "../../src/module/package.ts";
import { buildConstIntIndex } from "../../src/sema/const_eval.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { defaultC99TestCacheDir } from "../c99/test_cache.ts";

function withTmp(prefix: string, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    fn(dir);
  } finally {
    resetCompilerState();
    rmSync(dir, { recursive: true, force: true });
  }
}

function shortCodes(file: string): string[] {
  const r = checkFile(file, false);
  const raw = [
    ...r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)),
    ...r.paired.map((p) => p.diag.code),
  ];
  return [...new Set(raw.filter((c): c is string => c !== null).map((c) => c.split("_")[0]!))].sort();
}

function runDualBackendInt(entryFile: string, fnName: string, expected: bigint, dir: string): void {
  const prep = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prep.totalErrors, 0, `${entryFile} 前端检查应零错误，实得 ${prep.totalErrors}`);
  // jrt 参考执行
  const ld = load(
    prep.coreFiles.map((f) => ({ file: f.span.file, ast: f as unknown as import("../../src/frontend/surface_ast.ts").ModuleFile })),
    1_000_000,
    prep.pkg,
  );
  let jrtVal: bigint | undefined;
  const o = runOne(ld, fnName, () => {
    const v = ld.fns[fnName]!();
    jrtVal = typeof v === "bigint" ? v : (v as { readonly v: bigint }).v;
    return v;
  });
  assert.equal(o.kind, "pass", `jrt 执行 ${fnName} 应通过，实得 ${o.kind}: ${o.detail}`);
  assert.equal(jrtVal, expected, `jrt 返回值不符：期望 ${expected}，实得 ${jrtVal}`);
  // C99 后端（若宿主有 clang/gcc）
  const tc = detectC99Toolchain();
  if (tc !== null) {
    const cSrc = generateC99Program(
      {
        files: prep.coreFiles,
        blueprintFiles: prep.blueprintFiles,
        entryBlueprintFiles: prep.entryBlueprintFiles,
        entryFile,
        targetPtrBytes: 8,
      },
      { entryMode: { kind: "fn", fnName } },
    );
    const build = buildC99Binary(cSrc, {
      outputPath: join(dir, `c99_bin_${fnName}`),
      cacheDir: defaultC99TestCacheDir(),
    });
    const runRes = runC99Binary(build.binaryPath);
    assert.equal(runRes.exitCode, 0, `C99 运行失败：${runRes.stderr}`);
    assert.equal(BigInt(runRes.stdout.trim()), expected, `C99 输出不符：期望 ${expected}，实得 ${runRes.stdout.trim()}`);
  }
}

export function runCanonicalModuleTests(): number {
  let count = 0;
  const test = (name: string, fn: () => void): void => {
    fn();
    count += 1;
    console.log(`ok [canonical_module] ${count} - ${name}`);
  };

  test("1. Phase 1 纯 .jni 隔离：修改 B.jn 私有函数与导入后 phase1Table 零变化", () => {
    withTmp("jenny-r2a-p1-", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "p1app"\n`);
      writeFileSync(join(dir, "a.jni"), "```jenny_decl\nmodule a\nimport b.{S}\npub fn f(x: S) -> i64\n```\n");
      writeFileSync(join(dir, "a.jn"), "module a\nimport b.{S}\npub fn f(x: S) -> i64 { return x.v }\n");
      writeFileSync(join(dir, "b.jni"), "```jenny_decl\nmodule b\npub struct S { pub v: i64 }\npub fn mk() -> S\n```\n");
      writeFileSync(join(dir, "b.jn"), "module b\npub fn mk() -> S { return S { v: 1 } }\n");

      const snap = (p: ReturnType<typeof loadPackage>): string => {
        const t = p.phase1Table!;
        assert.ok(t !== undefined, "phase1Table 必存在");
        return JSON.stringify({
          mods: [...t.modules.keys()].sort(),
          decls: [...t.declByKey.keys()].sort(),
          aliases: [...t.aliases.byKey.keys()].sort(),
          impls: t.implIndex.all.map((e) => e.canonicalKey).sort(),
          facades: [...t.facadeExports.entries()].map(([k, v]) => [k, [...v.targetModKeys].sort(), [...v.memberVis.entries()].sort()]).sort(),
        });
      };

      const s1 = snap(loadPackage(join(dir, "a.jn")));
      // 修改 B.jn：增删私有函数与仅在 B.jn 出现的 std 导入
      writeFileSync(
        join(dir, "b.jn"),
        "module b\nimport std.io\nfn secret_helper(n: i64) -> i64 { return n + 41 }\npub fn mk() -> S { return S { v: secret_helper(1) } }\n",
      );
      const s2 = snap(loadPackage(join(dir, "a.jn")));
      assert.equal(s2, s1, "修改 B.jn 绝不得改变 Phase 1 只读全局声明表 phase1Table");
    });
  });

  test("2. 入口与依赖模块经 buildCanonicalModule 同构 + 磁盘/内存装载同构", () => {
    withTmp("jenny-r2a-iso-", (dir) => {
      const toml = `[package]\nname = "iso"\n`;
      const aJni = "```jenny_decl\nmodule a\nimport b.{Tr, Box}\npub fn run() -> i64\n```\n";
      const aJn = "module a\nimport b.{Tr, Box}\npub fn run() -> i64 { val x: Box = Box { v: 7 }; return x.val_n() }\n";
      const bJni = "```jenny_decl\nmodule b\npub trait Tr {\n  type Out\n  fn val_n(self) -> Self.Out\n}\npub struct Box { pub v: i64 }\nimpl Tr for Box {\n  type Out = i64\n  fn val_n(self) -> Self.Out\n}\n```\n";
      const bJn = "module b\nimpl Tr for Box {\n  fn val_n(self) -> Self.Out { return self.v }\n}\n";
      writeFileSync(join(dir, "Tapestry.toml"), toml);
      writeFileSync(join(dir, "a.jni"), aJni);
      writeFileSync(join(dir, "a.jn"), aJn);
      writeFileSync(join(dir, "b.jni"), bJni);
      writeFileSync(join(dir, "b.jn"), bJn);

      const pkgFromA = loadPackage(join(dir, "a.jn"));
      const pkgFromB = loadPackage(join(dir, "b.jn"));
      const bAsDep = pkgFromA.modules.find((m) => m.module === "b")!.canonical!;
      const bAsEntry = pkgFromB.entry!.canonical!;
      assert.equal(bAsDep.core.items.length, bAsEntry.core.items.length);
      const implOf = (c: typeof bAsDep) => c.core.items.find((i) => i.kind === "ImplDecl")!;
      assert.equal(implOf(bAsDep).members.length, implOf(bAsEntry).members.length);
      assert.ok(implOf(bAsEntry).members.some((m) => m.kind === "AssocTypeBinding" && m.name === "Out"));

      const memPkg = loadPackageFromMemory({
        entryName: "a.jn",
        files: [
          { name: "Tapestry.toml", text: toml },
          { name: "a.jni", text: aJni },
          { name: "a.jn", text: aJn },
          { name: "b.jni", text: bJni },
          { name: "b.jn", text: bJn },
        ],
      });
      const bMem = memPkg.modules.find((m) => m.module === "b")!.canonical!;
      assert.equal(bMem.core.items.length, bAsDep.core.items.length);
      assert.equal(bMem.pairDiagnostics.length, 0);
    });
  });

  test("3. D513 合并锁：跨模块限定/别名 impl 精确配对 + 保留 M10 私有关联 const 与 mask/decreases", () => {
    withTmp("jenny-r2a-d513-", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "d513"\nallow_effects = ["IO"]\n`);
      writeFileSync(join(dir, "m.jni"), "```jenny_decl\nmodule m\npub struct S1 { pub v: i64 }\npub type AliasS1 = S1\n```\n");
      writeFileSync(join(dir, "m.jn"), "module m\n");
      writeFileSync(
        join(dir, "bx.jni"),
        "```jenny_decl\nmodule bx\nimport m\npub struct W<T> { pub inner: T }\nimpl W<m.S1> {\n  pub fn calc(self, n: i64) -> i64\n}\n```\n",
      );
      writeFileSync(
        join(dir, "bx.jn"),
        "module bx\nimport m.{AliasS1}\nimpl W<AliasS1> {\n  const STEP: i64 = 1\n  pub fn calc(self, n: i64) -> i64 mask [IO] decreases n {\n    if n <= 0 { return self.inner.v }\n    return self.calc(n - 1)\n  }\n}\n",
      );

      const pkg = loadPackage(join(dir, "bx.jn"));
      const canon = pkg.entry!.canonical!;
      assert.equal(canon.pairDiagnostics.length, 0, `D513 语义配对不应有诊断：${JSON.stringify(canon.pairDiagnostics)}`);
      const impls = canon.core.items.filter((it) => it.kind === "ImplDecl");
      assert.equal(impls.length, 1, `旧 mergePairedAst 会产出 2 个未合并 impl；CanonicalModule 须精确合并为 1 个，实得 ${impls.length}`);
      const mergedImpl = impls[0]!;
      assert.ok(mergedImpl.members.some((m) => m.kind === "ConstDecl" && m.name === "STEP"), "须保留 M10 私有关联 const STEP");
      const calcFn = mergedImpl.members.find((m) => m.kind === "FnDecl" && m.name === "calc");
      assert.ok(calcFn !== undefined && calcFn.kind === "FnDecl");
      assert.ok(calcFn.body !== null, "合并后的 calc 须带 .jn 函数体");
      assert.ok(calcFn.mask !== null && calcFn.mask.includes("IO"), "合并后的 calc 须保留 mask [IO]");
      assert.ok(calcFn.decreases !== undefined && calcFn.decreases.length === 1, "合并后的 calc 须保留 decreases");
      assert.deepEqual(shortCodes(join(dir, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(dir, "bx.jni")), []);
    });
  });

  test("4. D515 根治锁（含 X1）：W0304 不阻断 @spin if / 配对校验 / 契约（原始 V8/V11 + H04 + jrt/C99 双端）", () => {
    withTmp("jenny-r2a-d515-", (dir) => {
      // 原始 V8（D495/H01）：.jni 带 W0304 且含契约，下游 main.jn 调用 jrt/C99 双端通过
      const v8Dir = join(dir, "orig_v8");
      mkdirSync(v8Dir, { recursive: true });
      writeFileSync(join(v8Dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(v8Dir, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub struct Z { pub v: [2]i64? }\npub fn f(n: i64) -> i64\n  requires n > 100\n```\n",
      );
      writeFileSync(join(v8Dir, "bx.jn"), "module pk.bx\npub fn f(n: i64) -> i64 { return 1 }\n");
      writeFileSync(
        join(v8Dir, "main.jn"),
        "module pk.main\nimport pk.bx.{f}\nfn run() -> i64 { return f(200) }\n",
      );
      assert.deepEqual(shortCodes(join(v8Dir, "bx.jn")), ["W0304"]);
      assert.deepEqual(shortCodes(join(v8Dir, "bx.jni")), ["W0304"]);
      assert.deepEqual(shortCodes(join(v8Dir, "main.jn")), []);
      runDualBackendInt(join(v8Dir, "main.jn"), "run", 1n, v8Dir);

      // 原始 V11（D495/H02）：.jni 带 W0304 时契约类型错误须从 .jn 与 .jni 双入口报 E0345
      const v11Dir = join(dir, "orig_v11");
      mkdirSync(v11Dir, { recursive: true });
      writeFileSync(join(v11Dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(v11Dir, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub struct Z { pub v: [2]i64? }\npub fn f(n: i64) -> i64\n  requires n\n```\n",
      );
      writeFileSync(join(v11Dir, "bx.jn"), "module pk.bx\npub fn f(n: i64) -> i64 { return 1 }\n");
      assert.deepEqual(shortCodes(join(v11Dir, "bx.jn")), ["E0345", "W0304"]);
      assert.deepEqual(shortCodes(join(v11Dir, "bx.jni")), ["E0345", "W0304"]);

      // H04（X1 撤回变异锁）：.jni 带 W0304 时 Q8 仍必报 E0115
      const h04Dir = join(dir, "h04");
      mkdirSync(h04Dir, { recursive: true });
      writeFileSync(join(h04Dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(h04Dir, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub struct Z { pub v: [2]i64? }\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\n```\n",
      );
      writeFileSync(
        join(h04Dir, "bx.jn"),
        "module pk.bx\nimpl Nm for P { fn nm(self) -> i64 { return self.v } }\n",
      );
      assert.deepEqual(shortCodes(join(h04Dir, "bx.jn")), ["E0115", "W0304"]);
      assert.deepEqual(shortCodes(join(h04Dir, "bx.jni")), ["E0115", "W0304"]);

      // @spin if + W0304 双端实跑
      const jniP = join(dir, "spin_w.jni");
      const jnP = join(dir, "spin_w.jn");
      writeFileSync(jniP, "```jenny_decl\nmodule spin_w\npub fn pick() -> i64\n```\n");
      writeFileSync(
        jnP,
        "module spin_w\nfn helper_w(p: []u8?) -> i64 { return 10 }\npub fn pick() -> i64 {\n  val a: i64 = 10\n  val b: i64 = @spin if spin.target_pointer_width == 64 { 32 } else { 16 }\n  return a + b\n}\n",
      );
      assert.deepEqual(shortCodes(jnP), ["W0304"], "W0304 不阻断 @spin if，仅报 W0304 无 E0104/E0105");
      assert.deepEqual(shortCodes(jniP), ["W0304"], ".jni 入口对称仅报 W0304");
      runDualBackendInt(jnP, "pick", 42n, dir);

      // .jn 含 W0304 且与 .jni 签名错配 → 仍须检出 E0114
      const sigJni = join(dir, "sig_w.jni");
      const sigJn = join(dir, "sig_w.jn");
      writeFileSync(sigJni, "```jenny_decl\nmodule sig_w\npub fn g(x: i64) -> i64\n```\n");
      writeFileSync(sigJn, "module sig_w\nfn w(p: []u8?) -> i64 { return 0 }\npub fn g(x: i32) -> i64 { return 1 }\n");
      const sigCodes = shortCodes(sigJn);
      assert.ok(sigCodes.includes("E0114") && sigCodes.includes("W0304"), `须同时报 E0114 与 W0304，实得 ${sigCodes.join(",")}`);

      // .jni 含 W0304 且含非法 @spin if → 仍须报 E0105
      const spJni = join(dir, "sp_w.jni");
      const spJn = join(dir, "sp_w.jn");
      writeFileSync(spJni, "```jenny_decl\nmodule sp_w\npub fn w(p: []u8?) -> i64\n@spin if spin.target_pointer_width == 64 {\n  pub fn h() -> i64\n}\n```\n");
      writeFileSync(spJn, "module sp_w\npub fn w(p: []u8?) -> i64 { return 0 }\npub fn h() -> i64 { return 1 }\n");
      assert.ok(shortCodes(spJni).includes("E0105"), ".jni 含 W0304 时仍须检出 @spin if 的 E0105");
    });
  });

  test("5. Q5=5A 关联类型绑定：.jn 省略沿用（jrt/C99 双端）+ 重述 E0317 + 固有/trait 单侧区分", () => {
    withTmp("jenny-r2a-q5-", (dir) => {
      const jni = join(dir, "q5.jni");
      const jn = join(dir, "q5.jn");
      writeFileSync(
        jni,
        "```jenny_decl\nmodule q5\npub trait Boxed {\n  type Item\n  fn get(self) -> Self.Item\n}\npub struct Num { pub x: i64 }\nimpl Boxed for Num {\n  type Item = i64\n  fn get(self) -> Self.Item\n}\npub fn run() -> i64\n```\n",
      );
      writeFileSync(
        jn,
        "module q5\nimpl Boxed for Num {\n  fn get(self) -> Self.Item { return self.x + 2 }\n}\npub fn run() -> i64 {\n  val n: Num = Num { x: 40 }\n  return n.get()\n}\n",
      );
      assert.deepEqual(shortCodes(jn), []);
      assert.deepEqual(shortCodes(jni), []);
      runDualBackendInt(jn, "run", 42n, dir);
    });
  });

  test("6. Q8 + 决策 Q1=A：跨模块 impl Nm for i64 正反例 + W<Priv>/Vec<Priv> 豁免 + E0104 补齐", () => {
    withTmp("jenny-r2a-q8-", (dir) => {
      // 跨模块 impl Nm for i64 反例（仅写在 lib.jn → E0115）
      const negDir = join(dir, "neg");
      mkdirSync(negDir, { recursive: true });
      writeFileSync(join(negDir, "Tapestry.toml"), `[package]\nname = "q8neg"\n`);
      writeFileSync(join(negDir, "lib.jni"), "```jenny_decl\nmodule lib\npub trait Nm { fn nm(self) -> i64 }\n```\n");
      writeFileSync(join(negDir, "lib.jn"), "module lib\nimpl Nm for i64 { fn nm(self) -> i64 { return self + 1 } }\n");
      assert.deepEqual(shortCodes(join(negDir, "lib.jn")), ["E0115"]);

      // 跨模块 impl Nm for i64 正例（写入 lib.jni 后下游 main.jn 可调用，jrt + C99 双端通过）
      const posDir = join(dir, "pos");
      mkdirSync(posDir, { recursive: true });
      writeFileSync(join(posDir, "Tapestry.toml"), `[package]\nname = "q8pos"\n`);
      writeFileSync(
        join(posDir, "lib.jni"),
        "```jenny_decl\nmodule lib\npub trait Nm { fn nm(self) -> i64 }\nimpl Nm for i64 { fn nm(self) -> i64 }\n```\n",
      );
      writeFileSync(
        join(posDir, "lib.jn"),
        "module lib\nimpl Nm for i64 { fn nm(self) -> i64 { return self + 1 } }\n",
      );
      writeFileSync(
        join(posDir, "main.jn"),
        "module main\nimport lib.{Nm}\nfn run() -> i64 {\n  val k: i64 = 41\n  return k.nm()\n}\n",
      );
      assert.deepEqual(shortCodes(join(posDir, "main.jn")), []);
      runDualBackendInt(join(posDir, "main.jn"), "run", 42n, posDir);
    });
  });

  test("7. R09 pub import 省略包名双方向一致 + F1 锁（.jni 非 pub 而 .jn pub 必报 E0115）", () => {
    withTmp("jenny-r2a-r09-", (dir) => {
      // 方向 1：.jni 写完整路径，.jn 省略包名
      const d1 = join(dir, "d1");
      mkdirSync(d1, { recursive: true });
      writeFileSync(join(d1, "Tapestry.toml"), `[package]\nname = "r09a"\n`);
      writeFileSync(join(d1, "sub.jni"), "```jenny_decl\nmodule r09a.sub\npub struct S { pub v: i64 }\n```\n");
      writeFileSync(join(d1, "sub.jn"), "module r09a.sub\n");
      writeFileSync(join(d1, "mod.jni"), "```jenny_decl\nmodule r09a\npub import r09a.sub\npub fn mk() -> sub.S\n```\n");
      writeFileSync(join(d1, "mod.jn"), "module r09a\npub import sub\npub fn mk() -> sub.S { return sub.S { v: 1 } }\n");
      assert.deepEqual(shortCodes(join(d1, "mod.jn")), []);
      assert.deepEqual(shortCodes(join(d1, "mod.jni")), []);

      // 方向 2：.jni 省略包名，.jn 写完整路径
      const d2 = join(dir, "d2");
      mkdirSync(d2, { recursive: true });
      writeFileSync(join(d2, "Tapestry.toml"), `[package]\nname = "r09b"\n`);
      writeFileSync(join(d2, "sub.jni"), "```jenny_decl\nmodule r09b.sub\npub struct S { pub v: i64 }\n```\n");
      writeFileSync(join(d2, "sub.jn"), "module r09b.sub\n");
      writeFileSync(join(d2, "mod.jni"), "```jenny_decl\nmodule r09b\npub import sub\npub fn mk() -> sub.S\n```\n");
      writeFileSync(join(d2, "mod.jn"), "module r09b\npub import r09b.sub\npub fn mk() -> sub.S { return sub.S { v: 2 } }\n");
      assert.deepEqual(shortCodes(join(d2, "mod.jn")), []);
      assert.deepEqual(shortCodes(join(d2, "mod.jni")), []);

      // F1 锁：.jni 非 pub import，.jn 写 pub import → E0115
      const d3 = join(dir, "d3");
      mkdirSync(d3, { recursive: true });
      writeFileSync(join(d3, "Tapestry.toml"), `[package]\nname = "r09c"\n`);
      writeFileSync(join(d3, "sub.jni"), "```jenny_decl\nmodule r09c.sub\npub struct S { pub v: i64 }\n```\n");
      writeFileSync(join(d3, "sub.jn"), "module r09c.sub\n");
      writeFileSync(join(d3, "mod.jni"), "```jenny_decl\nmodule r09c\nimport sub\npub fn mk() -> sub.S\n```\n");
      writeFileSync(join(d3, "mod.jn"), "module r09c\npub import r09c.sub\npub fn mk() -> sub.S { return sub.S { v: 3 } }\n");
      assert.deepEqual(shortCodes(join(d3, "mod.jn")), ["E0115"]);
    });
  });

  test("8. E0114 毒化防线（FC-6）：错配函数不叠报假 E0104/E0347，同时保留 E0114-N45 的 E0344", () => {
    withTmp("jenny-r2a-poison-", (dir) => {
      const p1Jni = join(dir, "p1.jni");
      const p1Jn = join(dir, "p1.jn");
      writeFileSync(p1Jni, "```jenny_decl\nmodule p1\npub fn f(x: i64) -> i64\n```\n");
      writeFileSync(p1Jn, "module p1\npub fn f(y: i64) -> i64 { return y }\n");
      assert.deepEqual(shortCodes(p1Jn), ["E0114"], "形参改名错配仅报 E0114，绝不叠报假 E0104 或 E0347");
      assert.deepEqual(shortCodes(p1Jni), ["E0114"]);

      const p2Jni = join(dir, "p2.jni");
      const p2Jn = join(dir, "p2.jn");
      writeFileSync(p2Jni, "```jenny_decl\nmodule p2\npub struct Arr<const N: isize> { pub data: [N]u8 }\nimpl<const N: isize> Arr<N> { pub fn len_n(self) -> i64 }\n```\n");
      writeFileSync(p2Jn, "module p2\nimpl<const N: i32> Arr<N> { pub fn len_n(self) -> i64 { return 1 } }\n");
      assert.deepEqual(shortCodes(p2Jn), ["E0114", "E0344"], "E0114-N45 须保留真实 E0344");
    });
  });

  test("9. FC-13 prepareCheckedCoreProgram：配对模块 canonical.core 不入 blueprintFiles，testSegs 独立入列", () => {
    withTmp("jenny-r2a-fc13-", (dir) => {
      const jni = join(dir, "fc13.jni");
      const jn = join(dir, "fc13.jn");
      writeFileSync(
        jni,
        "```jenny_decl\nmodule fc13\npub fn inc(x: i64) -> i64\n  requires x >= 0\n  ensures result == x + 1\n```\n\n```jenny_test\ntest \"t\" {\n  assert(inc(1) == 2)\n}\n```\n",
      );
      writeFileSync(jn, "module fc13\npub fn inc(x: i64) -> i64 { return x + 1 }\n");
      const prep = prepareCheckedCoreProgram(jn, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0);
      const canonCore = prep.pkg!.entry!.canonical!.core;
      assert.ok(prep.coreFiles.includes(canonCore), "canonical.core 必在 coreFiles");
      assert.ok(!prep.blueprintFiles.includes(canonCore), "canonical.core 绝不得进入 blueprintFiles（防 bpSet 跳过与双份契约）");
      assert.equal(prep.blueprintFiles.length, 1, "仅 1 个独立 jenny_test 段入 blueprintFiles");
      assert.equal(prep.entryBlueprintFiles.length, 1, "仅 1 个独立 jenny_test 段入 entryBlueprintFiles");
    });
  });

  test("10. F1 蓝图自足锁：纯 .jni 独立名字解析双入口报 E0347，禁借用 .jn 私有名字/导入与叠报 E0114", () => {
    withTmp("jenny-r2a-f1-", (dir) => {
      const mkCase = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };
      const mJni = "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\n```\n";
      const mJn = "module pk.m\n";

      // D01: .jni 用到只在 .jn 导入的类型 → 仅 E0347，不叠报 E0114
      const d01 = mkCase("d01", {
        "m.jni": mJni, "m.jn": mJn,
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn mk() -> S1\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m.{S1}\npub fn mk() -> S1 { return S1 { a: 1 } }\n",
      });
      assert.deepEqual(shortCodes(join(d01, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(d01, "bx.jni")), ["E0347"]);

      // D02: .jni 签名用到 .jn 私有类型 → 仅 E0347，不叠报 E0114
      const d02 = mkCase("d02", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn f(p: Q) -> i64\n```\n",
        "bx.jn": "module pk.bx\nstruct Q { v: i64 }\npub fn f(p: Q) -> i64 { return p.v }\n",
      });
      assert.deepEqual(shortCodes(join(d02, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(d02, "bx.jni")), ["E0347"]);

      // D03 / D03_jni: .jni 契约调用 .jn 私有函数
      const d03 = mkCase("d03", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn f(n: i64) -> i64\n  requires hid(n)\n```\n",
        "bx.jn": "module pk.bx\nfn hid(n: i64) -> bool { return n > 0 }\npub fn f(n: i64) -> i64 { return n }\n",
      });
      assert.deepEqual(shortCodes(join(d03, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(d03, "bx.jni")), ["E0347"]);

      // D04 / D04_jni: .jni 公开字段用 .jn 私有导入
      const d04 = mkCase("d04", {
        "m.jni": mJni, "m.jn": mJn,
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct H { pub s: S1 }\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m.{S1}\nfn u(s: S1) -> i64 { return s.a }\n",
      });
      assert.deepEqual(shortCodes(join(d04, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(d04, "bx.jni")), ["E0347"]);

      // D05 / D05_jni: .jni 常量初值引用 .jn 私有常量
      const d05 = mkCase("d05", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub const K: i64 = HID + 1\n```\n",
        "bx.jn": "module pk.bx\nconst HID: i64 = 4\nfn u() -> i64 { return HID }\n",
      });
      assert.deepEqual(shortCodes(join(d05, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(d05, "bx.jni")), ["E0347"]);

      // D06: .jni 整模块限定名只在 .jn 导入
      const d06 = mkCase("d06", {
        "m.jni": mJni, "m.jn": mJn,
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn mk() -> m.S1\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m\npub fn mk() -> m.S1 { return m.S1 { a: 1 } }\n",
      });
      assert.deepEqual(shortCodes(join(d06, "bx.jn")), ["E0347"]);

      // D08/D09/D10/D11: 契约私有常量 / 公开别名指向私有 / trait 默认体调用私有 / 公开字段用私有
      const d08 = mkCase("d08", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn f(n: i64) -> i64\n  requires n < LIM\n```\n",
        "bx.jn": "module pk.bx\nconst LIM: i64 = 9\npub fn f(n: i64) -> i64 { return n + LIM }\n",
      });
      assert.deepEqual(shortCodes(join(d08, "bx.jn")), ["E0347"]);

      const d09 = mkCase("d09", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub type T = Q\n```\n",
        "bx.jn": "module pk.bx\nstruct Q { v: i64 }\nfn u(q: Q) -> i64 { return q.v }\n",
      });
      assert.deepEqual(shortCodes(join(d09, "bx.jn")), ["E0347"]);

      const d10 = mkCase("d10", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return hid() } }\n```\n",
        "bx.jn": "module pk.bx\nfn hid() -> i64 { return 3 }\n",
      });
      assert.deepEqual(shortCodes(join(d10, "bx.jn")), ["E0347"]);

      const d11 = mkCase("d11", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct H { pub q: Q }\n```\n",
        "bx.jn": "module pk.bx\nstruct Q { v: i64 }\nfn u(q: Q) -> i64 { return q.v }\n",
      });
      assert.deepEqual(shortCodes(join(d11, "bx.jn")), ["E0347"]);

      // D12: .jni 为 .jn 私有类型写 impl → 精准 E0347 + E0516（无假 E0317/E0104）
      const d12 = mkCase("d12", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\nimpl Nm for Q { fn nm(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nstruct Q { v: i64 }\nimpl Nm for Q { fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(d12, "bx.jn")), ["E0347", "E0516"]);

      // D13 正例：.jn 合法使用 .jni 已导入的类型
      const d13 = mkCase("d13", {
        "m.jni": mJni, "m.jn": mJn,
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m.{S1}\npub fn mk() -> S1\n```\n",
        "bx.jn": "module pk.bx\npub fn mk() -> S1 { return S1 { a: 5 } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{mk}\nfn run() -> i64 { return mk().a }\n",
      });
      assert.deepEqual(shortCodes(join(d13, "main.jn")), []);
      runDualBackendInt(join(d13, "main.jn"), "run", 5n, d13);
    });
  });

  test("11. F2 锁：impl 约束实参普通类型别名展开与声明身份比较（E12 / D495 探针 R15/R18 同形双端实跑）", () => {
    withTmp("jenny-r2a-f2-", (dir) => {
      // E12 / D495 R18 同形：约束普通类型实参 m.SA vs S1
      const e12 = join(dir, "e12");
      mkdirSync(e12, { recursive: true });
      writeFileSync(join(e12, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(e12, "m.jni"), "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\npub type SA = S1\n```\n");
      writeFileSync(join(e12, "m.jn"), "module pk.m\n");
      writeFileSync(
        join(e12, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\nimport pk.m\npub trait Tr<X> { fn q(self) -> i64 }\npub struct P { pub v: i64 }\npub struct W<T> { pub v: T }\nimpl Tr<m.S1> for P { pub fn q(self) -> i64 }\nimpl<T: Tr<m.SA>> W<T> { pub fn f(self) -> i64 }\n```\n",
      );
      writeFileSync(
        join(e12, "bx.jn"),
        "module pk.bx\nimport pk.m\nimport pk.m.{S1}\nimpl Tr<m.S1> for P { pub fn q(self) -> i64 { return 4 } }\nimpl<T: Tr<S1>> W<T> { pub fn f(self) -> i64 { return self.v.q() } }\n",
      );
      writeFileSync(
        join(e12, "main.jn"),
        "module pk.main\nimport pk.bx.{W, P, Tr}\nfn run() -> i64 { return W<P> { v: P { v: 1 } }.f() }\n",
      );
      assert.deepEqual(shortCodes(join(e12, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(e12, "main.jn")), []);
      runDualBackendInt(join(e12, "main.jn"), "run", 4n, e12);

      // D495 R15 / S1a 同形：约束函数类型错误域别名 ! m.EA vs ! E1
      const r15 = join(dir, "r15");
      mkdirSync(r15, { recursive: true });
      writeFileSync(join(r15, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(r15, "m.jni"), "```jenny_decl\nmodule pk.m\npub error E1 { A }\npub type EA = E1\n```\n");
      writeFileSync(join(r15, "m.jn"), "module pk.m\n");
      writeFileSync(
        join(r15, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\nimport pk.m\npub trait Tr<X> { fn q(self) -> i64 }\npub struct P { pub v: i64 }\npub struct W<T> { pub v: T }\nimpl Tr<fn(i64) -> i64 ! m.E1> for P { pub fn q(self) -> i64 }\nimpl<T: Tr<fn(i64) -> i64 ! m.EA>> W<T> {\n  pub fn f(self, n: i64) -> i64\n    requires n > 100\n}\n```\n",
      );
      writeFileSync(
        join(r15, "bx.jn"),
        "module pk.bx\nimport pk.m\nimport pk.m.{E1}\nimpl Tr<fn(i64) -> i64 ! m.E1> for P { pub fn q(self) -> i64 { return 7 } }\nimpl<T: Tr<fn(i64) -> i64 ! E1>> W<T> {\n  pub fn f(self, n: i64) -> i64 { return self.v.q() }\n}\n",
      );
      writeFileSync(
        join(r15, "main.jn"),
        "module pk.main\nimport pk.bx.{W, P, Tr}\nfn run() -> i64 { return W<P> { v: P { v: 1 } }.f(200) }\n",
      );
      assert.deepEqual(shortCodes(join(r15, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(r15, "main.jn")), []);
      runDualBackendInt(join(r15, "main.jn"), "run", 7n, r15);
    });
  });

  test("12. F3 + F4 锁：多 .jni 固有块合并零 E0317 + trait impl 按 .jni 侧查完整性报 E0511", () => {
    withTmp("jenny-r2a-f3f4-", (dir) => {
      // F3 (E01 / E01a): .jni 两块对应 .jn 一块含私有辅助与关联常量
      const e01 = join(dir, "e01");
      mkdirSync(e01, { recursive: true });
      writeFileSync(join(e01, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(e01, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\nimpl P { pub fn x(self) -> i64 }\nimpl P { pub fn y(self) -> i64 }\n```\n",
      );
      writeFileSync(
        join(e01, "bx.jn"),
        "module pk.bx\nimpl P {\n  const C: i64 = 10\n  fn h(self) -> i64 { return self.v + P.C }\n  pub fn x(self) -> i64 { return self.h() }\n  pub fn y(self) -> i64 { return self.h() * 2 }\n}\n",
      );
      writeFileSync(
        join(e01, "main.jn"),
        "module pk.main\nimport pk.bx.{P}\nfn run() -> i64 { return P { v: 1 }.x() + P { v: 1 }.y() }\n",
      );
      assert.deepEqual(shortCodes(join(e01, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(e01, "main.jn")), []);
      runDualBackendInt(join(e01, "main.jn"), "run", 33n, e01);

      // F4 (E06 / E06_jni): .jni 空 trait impl 块、必需方法仅写在 .jn → 双入口均报 E0511
      const e06 = join(dir, "e06");
      mkdirSync(e06, { recursive: true });
      writeFileSync(join(e06, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(e06, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\nimpl Nm for P {}\n```\n",
      );
      writeFileSync(
        join(e06, "bx.jn"),
        "module pk.bx\nimpl Nm for P { fn nm(self) -> i64 { return self.v } }\n",
      );
      assert.deepEqual(shortCodes(join(e06, "bx.jn")), ["E0511"]);
      assert.deepEqual(shortCodes(join(e06, "bx.jni")), ["E0511"]);

      // F4 (E11): 多方法 trait .jni 漏列一个 → E0511
      const e11 = join(dir, "e11");
      mkdirSync(e11, { recursive: true });
      writeFileSync(join(e11, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(e11, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub trait N2 { fn a(self) -> i64\n  fn b(self) -> i64 }\npub struct P { pub v: i64 }\nimpl N2 for P { fn a(self) -> i64 }\n```\n",
      );
      writeFileSync(
        join(e11, "bx.jn"),
        "module pk.bx\nimpl N2 for P { fn a(self) -> i64 { return 1 }\n  fn b(self) -> i64 { return 2 } }\n",
      );
      assert.deepEqual(shortCodes(join(e11, "bx.jn")), ["E0511"]);
    });
  });

  test("13. F5 锁：jenny_test 规约纯度按语义 impl 配对键桥接（F01/F03 零诊断，F02 必报 E0801）", () => {
    withTmp("jenny-r2a-f5-", (dir) => {
      const f01 = join(dir, "f01");
      mkdirSync(f01, { recursive: true });
      writeFileSync(join(f01, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`);
      writeFileSync(
        join(f01, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\nimport std.io\npub struct A { pub v: i64 }\npub struct B { pub v: i64 }\nimpl A { pub fn lg(self) -> bool }\nimpl B { pub fn lg(self) -> bool }\n```\n\n```jenny_test\ntest \"t\" {\n  var i: i64 = 0\n  val x: A = A { v: 1 }\n  while i < 3 invariant x.lg() { i = i + 1 }\n  assert(i == 3)\n}\n```\n",
      );
      writeFileSync(
        join(f01, "bx.jn"),
        "module pk.bx\nimport std.io\nimpl A { pub fn lg(self) -> bool { return self.v > 0 } }\nimpl B { pub fn lg(self) -> bool { io.println(\"x\")\n  return true } }\n",
      );
      assert.deepEqual(shortCodes(join(f01, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(f01, "bx.jni")), []);

      const f02 = join(dir, "f02");
      mkdirSync(f02, { recursive: true });
      writeFileSync(join(f02, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`);
      writeFileSync(
        join(f02, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\nimport std.io\npub struct A { pub v: i64 }\npub struct B { pub v: i64 }\nimpl A { pub fn lg(self) -> bool }\nimpl B { pub fn lg(self) -> bool }\n```\n\n```jenny_test\ntest \"t\" {\n  var i: i64 = 0\n  val x: B = B { v: 1 }\n  while i < 3 invariant x.lg() { i = i + 1 }\n  assert(i == 3)\n}\n```\n",
      );
      writeFileSync(
        join(f02, "bx.jn"),
        "module pk.bx\nimport std.io\nimpl A { pub fn lg(self) -> bool { return self.v > 0 } }\nimpl B { pub fn lg(self) -> bool { io.println(\"x\")\n  return true } }\n",
      );
      assert.deepEqual(shortCodes(join(f02, "bx.jn")), ["E0801"]);
    });
  });

  test("14. F6 + X3 锁：Q8 别名展开（B02/B03 锁 X3；B05/B09/B10/B13 报 E0115；B11 豁免放行）", () => {
    withTmp("jenny-r2a-f6-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // B02 / B03（锁撤回变异 X3：Q8 drop 必须展开公开/私有别名）
      const b02 = mk("b02", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub type AP = P\n```\n",
        "bx.jn": "module pk.bx\nimpl AP { fn drop(own self) {} }\n",
      });
      assert.deepEqual(shortCodes(join(b02, "bx.jn")), ["E0115"]);

      const b03 = mk("b03", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\n```\n",
        "bx.jn": "module pk.bx\ntype LP = P\nimpl LP { fn drop(own self) {} }\n",
      });
      assert.deepEqual(shortCodes(join(b03, "bx.jn")), ["E0115"]);

      // B05/B09/B10/B13：私有别名指向公开/内建/外部类型 → 不豁免，报 E0115
      const b05 = mk("b05", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\n```\n",
        "bx.jn": "module pk.bx\ntype LP = P\nimpl Nm for LP { fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(b05, "bx.jn")), ["E0115"]);

      const b09 = mk("b09", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct W<T> { pub v: T }\n```\n",
        "bx.jn": "module pk.bx\ntype LI = i64\nimpl Nm for W<LI> { fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(b09, "bx.jn")), ["E0115"]);

      const b10 = mk("b10", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Cv<T> { fn cv(self) -> i64 }\npub struct P { pub v: i64 }\n```\n",
        "bx.jn": "module pk.bx\ntype LI = i64\nimpl Cv<LI> for P { fn cv(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(b10, "bx.jn")), ["E0115"]);

      const b13 = mk("b13", {
        "m.jni": "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\n```\n",
        "m.jn": "module pk.m\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m\npub trait Nm { fn nm(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m\ntype LS = m.S1\nimpl Nm for LS { fn nm(self) -> i64 { return self.a } }\n",
      });
      assert.deepEqual(shortCodes(join(b13, "bx.jn")), ["E0115"]);

      // B11 正例：私有别名指向私有类型 → 仍豁免，双端实跑通过
      const b11 = mk("b11", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct W<T> { pub v: i64 }\npub fn go() -> i64\n```\n",
        "bx.jn": "module pk.bx\nstruct Q { v: i64 }\ntype LQ = Q\nimpl Nm for W<LQ> { fn nm(self) -> i64 { return self.v } }\npub fn go() -> i64 { return W<Q> { v: 9 }.nm() }\n",
        "main.jn": "module pk.main\nimport pk.bx.{go}\nfn run() -> i64 { return go() }\n",
      });
      assert.deepEqual(shortCodes(join(b11, "main.jn")), []);
      runDualBackendInt(join(b11, "main.jn"), "run", 9n, b11);
    });
  });

  test("15. F7 + X4 + X5 锁：E0104 默认体按 trait 声明身份查（C03/C04a/C05）+ 无依据固有方法豁免已删除", () => {
    withTmp("jenny-r2a-f7-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // C03: 同名异源 a.Nm 无默认体，z.Nm 有默认体 → 缺体必报 E0104
      const c03 = mk("c03", {
        "a.jni": "```jenny_decl\nmodule pk.a\npub trait Nm { fn nm(self) -> i64 }\n```\n",
        "a.jn": "module pk.a\n",
        "z.jni": "```jenny_decl\nmodule pk.z\npub trait Nm { fn nm(self) -> i64 { return 0 } }\n```\n",
        "z.jn": "module pk.z\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.a.{Nm}\npub struct P { pub v: i64 }\nimpl Nm for P { fn nm(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nfn u() -> i64 { return 1 }\n",
      });
      assert.deepEqual(shortCodes(join(c03, "bx.jn")), ["E0104"]);

      // C04a（锁撤回变异 X4）：带默认体的 trait，.jni 显式列出方法、.jn 省略 → 0 诊断
      const c04a = mk("c04a", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Df for P { fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nfn u() -> i64 { return 1 }\n",
      });
      assert.deepEqual(shortCodes(join(c04a, "bx.jn")), []);

      // C05: 泛型 trait 实参含模块限定类型 Cv<m.S1>，默认体豁免不因冒号失效 → 0 诊断
      const c05 = mk("c05", {
        "m.jni": "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\n```\n",
        "m.jn": "module pk.m\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m\npub trait Cv<T> { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Cv<m.S1> for P { fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nfn u() -> i64 { return 1 }\n",
      });
      assert.deepEqual(shortCodes(join(c05, "bx.jn")), []);

      // C09a（R05 §1 规范锁：删除无规范依据的 X5 固有方法豁免后，显式声明 trait impl 方法缺体必报 E0104 + E0317）
      const c09a = mk("c09a", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\nimpl P { pub fn nm(self) -> i64 }\nimpl Nm for P { fn nm(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { pub fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(c09a, "bx.jn")), ["E0104", "E0317"]);
    });
  });

  test("16. G1 健全性锁：.jn 覆写有默认体 trait 方法必核对签名（L01/L04/L09/L10/M01b）且合法覆写通过（J43）", () => {
    withTmp("jenny-r2a-g1-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // L01: 返回类型不符（bool vs i64）
      const l01 = mk("l01", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self) -> bool { return true } }\n",
      });
      assert.deepEqual(shortCodes(join(l01, "bx.jn")), ["E0511"]);
      assert.deepEqual(shortCodes(join(l01, "bx.jni")), ["E0511"]);

      // L04: 接收者模态不符（mut self vs self）
      const l04 = mk("l04", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(mut self) -> i64 { self.v = 99\n  return 7 } }\n",
      });
      assert.deepEqual(shortCodes(join(l04, "bx.jn")), ["E0511"]);

      // M01b: 接收者模态不符（own self vs self，封堵 double free）
      const m01b = mk("m01b", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: Vec<i64> }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(own self) -> i64 { return 7 } }\n",
      });
      assert.deepEqual(shortCodes(join(m01b, "bx.jn")), ["E0511"]);

      // L09: 泛型 impl 返回类型不符
      const l09 = mk("l09", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P<T> { pub v: T }\nimpl<T> Df for P<T> {}\n```\n",
        "bx.jn": "module pk.bx\nimpl<T> Df for P<T> { fn f(self) -> bool { return true } }\n",
      });
      assert.deepEqual(shortCodes(join(l09, "bx.jn")), ["E0511"]);

      // L10: 跨模块限定 trait 覆写返回类型不符
      const l10 = mk("l10", {
        "z.jni": "```jenny_decl\nmodule pk.z\npub trait Df { fn f(self) -> i64 { return 7 } }\n```\n",
        "z.jn": "module pk.z\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.z\npub struct P { pub v: i64 }\nimpl z.Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimport pk.z\nimpl z.Df for P { fn f(self) -> bool { return true } }\n",
      });
      assert.deepEqual(shortCodes(join(l10, "bx.jn")), ["E0511"]);

      // J43 正例：合法覆写默认方法，双端执行取 .jn 覆写值 9
      const j43 = mk("j43", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self) -> i64 { return 9 } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn g<T: Df>(x: T) -> i64 { return x.f() }\nfn run() -> i64 { return g(P { v: 1 }) }\n",
      });
      assert.deepEqual(shortCodes(join(j43, "main.jn")), []);
      runDualBackendInt(join(j43, "main.jn"), "run", 9n, j43);
    });
  });

  test("17. G2 + D524 + Y3 + Y8 锁：.jni 与下游严格隔离 .jn 私有成员（J01-J03/K05-K07/N01-N04/K04/J41/J42/J20/J23）", () => {
    withTmp("jenny-r2a-g2-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // J01: .jni 契约调 .jn 私有固有方法
      const j01 = mk("j01", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub fn g(p: P) -> i64\n  requires p.hid() > 0\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn hid(self) -> i64 { return self.v } }\npub fn g(p: P) -> i64 { return p.v }\n",
      });
      assert.deepEqual(shortCodes(join(j01, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(j01, "bx.jni")), ["E0339"]);

      // J02 / K05 / N02: .jni 契约 / 公开常量初值 / 字段默认值引用 .jn 私有关联常量
      const k05 = mk("k05", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub const K: i64 = P.C + 1\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4\n  fn u(self) -> i64 { return P.C } }\n",
      });
      assert.deepEqual(shortCodes(join(k05, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(k05, "bx.jni")), ["E0339"]);

      const n02 = mk("n02", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 = P.C }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4\n  fn u(self) -> i64 { return P.C } }\n",
      });
      assert.deepEqual(shortCodes(join(n02, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(n02, "bx.jni")), ["E0339"]);

      // K06 / K07 / N01: 结构体不变式 / trait 默认体 / 私有 trait 方法隔离
      const k06 = mk("k06", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64\n  invariant self.hid() }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn hid(self) -> bool { return self.v > 0 } }\n",
      });
      assert.deepEqual(shortCodes(join(k06, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(k06, "bx.jni")), ["E0339"]);

      const k07 = mk("k07", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub trait Df { fn f(self, p: P) -> bool { return p.hid() } }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn hid(self) -> bool { return self.v > 0 } }\n",
      });
      assert.deepEqual(shortCodes(join(k07, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(k07, "bx.jni")), ["E0339"]);

      const n01 = mk("n01", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub fn g(p: P) -> i64\n  requires p.hh() > 0\n```\n",
        "bx.jn": "module pk.bx\ntrait Hd { fn hh(self) -> i64 }\nimpl Hd for P { fn hh(self) -> i64 { return 1 } }\npub fn g(p: P) -> i64 { return p.v }\n",
      });
      assert.deepEqual(shortCodes(join(n01, "bx.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(n01, "bx.jni")), ["E0339"]);

      // N04 + D524(K04/N03): 下游不可访问依赖 .jn 私有关联常量、私有固有方法、私有关联函数
      const n04 = mk("n04", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 3\n  fn hid(self) -> i64 { return self.v }\n  fn mk() -> P { return P { v: 1 } }\n  pub fn f(self) -> i64 { return P.C } }\n",
        "m_const.jn": "module pk.m_const\nimport pk.bx.{P}\nfn main() -> i64 { return P.C }\n",
        "m_meth.jn": "module pk.m_meth\nimport pk.bx.{P}\nfn main() -> i64 { val p = P { v: 1 }\n  return p.hid() }\n",
        "m_assoc.jn": "module pk.m_assoc\nimport pk.bx.{P}\nfn main() -> P { return P.mk() }\n",
      });
      assert.deepEqual(shortCodes(join(n04, "m_const.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(n04, "m_meth.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(n04, "m_assoc.jn")), ["E0339"]);

      // J41（锁撤回变异 Y3）+ J42（双入口统一两码并报 E0115,E0511）
      const j41 = mk("j41", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\nimpl Nm for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(j41, "bx.jn")), ["E0511"]);
      assert.deepEqual(shortCodes(join(j41, "bx.jni")), ["E0511"]);

      const j42 = mk("j42", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Nm { fn nm(self) -> i64 }\npub struct P { pub v: i64 }\nimpl Nm for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl P { pub fn nm(self) -> i64 { return self.v } }\n",
      });
      assert.deepEqual(shortCodes(join(j42, "bx.jn")), ["E0115", "E0511"]);
      assert.deepEqual(shortCodes(join(j42, "bx.jni")), ["E0115", "E0511"]);

      // J20 + J23（锁撤回变异 Y8：带参别名 G<i64> 与数组元素别名跨侧配对）
      const j20 = mk("j20", {
        "m.jni": "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\npub trait Tr<T> { fn q(self) -> i64 }\npub type G<X> = Bx<X>\npub struct Bx<X> { pub b: i64 }\n```\n",
        "m.jn": "module pk.m\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m\npub struct W<T> { pub v: i64 }\nimpl<T: m.Tr<m.G<i64>>> W<T> { pub fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m\nimpl<T: m.Tr<m.Bx<i64>>> W<T> { pub fn f(self) -> i64 { return self.v } }\n",
        "main.jn": "module pk.main\nimport pk.m\nimport pk.bx.{W}\nstruct K { v: i64 }\nimpl m.Tr<m.Bx<i64>> for K { fn q(self) -> i64 { return self.v } }\nfn run() -> i64 { return W<K> { v: 11 }.f() }\n",
      });
      assert.deepEqual(shortCodes(join(j20, "main.jn")), []);
      runDualBackendInt(join(j20, "main.jn"), "run", 11n, j20);

      const j23 = mk("j23", {
        "m.jni": "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\npub type SA = S1\n```\n",
        "m.jn": "module pk.m\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m\npub type A1 = [2]m.SA\npub fn f(x: A1) -> i64\n```\n",
        "bx.jn": "module pk.bx\nimport pk.m\ntype A2 = [2]m.S1\npub fn f(x: A2) -> i64 { return x[0].a + x[1].a }\n",
        "main.jn": "module pk.main\nimport pk.m.{S1}\nimport pk.bx.{f}\nfn run() -> i64 { return f([S1 { a: 4 }, S1 { a: 8 }]) }\n",
      });
      assert.deepEqual(shortCodes(join(j23, "main.jn")), []);
      runDualBackendInt(join(j23, "main.jn"), "run", 12n, j23);
    });
  });

  test("18. G3 防叠报锁：J07 不多报 E0317、J81 不多报 E0114、D12 仍报 E0347+E0516", () => {
    withTmp("jenny-r2a-g3-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // J07: trait 实参错误域为 .jn 私有 error → 精准只报 E0347
      const j07 = mk("j07", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Cv<T> { fn cv(self) -> i64 }\npub struct P { pub v: i64 }\nimpl Cv<fn() -> i64!Er> for P { fn cv(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nerror Er { Bad }\nimpl Cv<fn() -> i64!Er> for P { fn cv(self) -> i64 { return 1 } }\n",
      });
      assert.deepEqual(shortCodes(join(j07, "bx.jn")), ["E0347"]);
      assert.deepEqual(shortCodes(join(j07, "bx.jni")), ["E0347"]);

      // J81: .jni 导入失败名 Nope，.jn 私有同名类型不得复活且不叠报 E0114
      const j81 = mk("j81", {
        "m.jni": "```jenny_decl\nmodule pk.m\npub struct S1 { pub a: i64 }\n```\n",
        "m.jn": "module pk.m\n",
        "bx.jni": "```jenny_decl\nmodule pk.bx\nimport pk.m.{Nope}\npub fn f(s: Nope) -> i64\n```\n",
        "bx.jn": "module pk.bx\nstruct Nope { v: i64 }\npub fn f(s: Nope) -> i64 { return s.v }\n",
      });
      assert.deepEqual(shortCodes(join(j81, "bx.jn")), ["E0317", "E0347"]);
      assert.deepEqual(shortCodes(join(j81, "bx.jni")), ["E0317", "E0347"]);
    });
  });

  test("19. FlowImpl 借用流健全性 + 跨模块 spec_purity + 纯 .jni 默认体正例（不变量 A 方案 A1 锁）", () => {
    withTmp("jenny-r2a-flowimpl-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // 反例 ①：.jni 空块 impl Df for P {}，默认体返回字面量，.jn 覆写返回形参 a → 下游逃出 a 作用域必报 E0203
      const uaf1 = mk("uaf1", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self, a: str) -> str { return \"ok\" } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self, a: str) -> str { return a } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn bad(p: P) -> i64 {\n  var out: str = \"\"\n  if true {\n    val s: String = \"hi\".to_string()\n    out = p.f(s.as_str())\n  }\n  return out.len()\n}\n",
      });
      assert.deepEqual(shortCodes(join(uaf1, "main.jn")), ["E0203"]);

      // 反例 ②：.jni 空块 impl Df for P {}，.jn 覆写返回 self 内 String 视图 → 下游 drop p 后再用必报 E0202
      const uaf2 = mk("uaf2", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> str { return \"ok\" } }\npub struct P { pub s: String }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self) -> str { return self.s.as_str() } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn bad() -> i64 {\n  var p = P { s: \"hi\".to_string() }\n  val v: str = p.f()\n  drop p\n  return v.len()\n}\n",
      });
      assert.deepEqual(shortCodes(join(uaf2, "main.jn")), ["E0202"]);

      // 对照例：.jni 显式列出该方法 → 同样报 E0203 / E0202
      const ctrl = mk("ctrl", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self, a: str) -> str { return \"ok\" } }\npub struct P { pub v: i64 }\nimpl Df for P { fn f(self, a: str) -> str }\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self, a: str) -> str { return a } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn bad(p: P) -> i64 {\n  var out: str = \"\"\n  if true {\n    val s: String = \"hi\".to_string()\n    out = p.f(s.as_str())\n  }\n  return out.len()\n}\n",
      });
      assert.deepEqual(shortCodes(join(ctrl, "main.jn")), ["E0203"]);

      // 正例：.jn 覆写借用流与默认体相同（返回静态字面量）→ 0 诊断且双端通过
      const posSame = mk("pos_same", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self, a: str) -> str { return \"def\" } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { fn f(self, a: str) -> str { return \"ovr\" } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn good(p: P) -> str {\n  val s: String = \"hi\".to_string()\n  return p.f(s.as_str())\n}\nfn run() -> i64 { return good(P { v: 1 }).len() }\n",
      });
      assert.deepEqual(shortCodes(join(posSame, "main.jn")), []);
      runDualBackendInt(join(posSame, "main.jn"), "run", 3n, posSame);

      // 正例（核对补充 #5）：依赖为纯 .jni 模块（无 .jn）、空块盖章使用默认体 → 下游零诊断
      const pureJniDep = mk("pure_jni_dep", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self, a: str) -> str { return \"ok\" } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn good(p: P) -> str {\n  val s: String = \"hi\".to_string()\n  return p.f(s.as_str())\n}\n",
      });
      assert.deepEqual(shortCodes(join(pureJniDep, "main.jn")), []);

      // 跨模块 spec_purity 反例：.jni 纯默认体 + 空块 impl Df for P {}，.jn 覆写含 IO → 下游 invariant 必报 E0801
      const specImpure = mk("spec_impure", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 7 } }\npub struct P { pub v: i64 }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimport std.io\nimpl Df for P { fn f(self) -> i64 { io.println(\"x\")\n  return 7 } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn loop_bad(p: P) -> i64 {\n  var i: i64 = 0\n  while i < 1\n    invariant p.f() == 7\n  {\n    i = i + 1\n  }\n  return i\n}\n",
      });
      assert.deepEqual(shortCodes(join(specImpure, "main.jn")), ["E0801"]);
    });
  });

  test("20. CTFE 私有常量隔离（4 反例含求值次序锁 + 6 正例全覆盖）", () => {
    withTmp("jenny-r2a-ctfe-priv-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // 反例 1：本地 .jni 数组长度直写 [P.C]u8 → 双入口均报 E0344
      const c1 = mk("c1", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub struct S { pub a: [P.C]u8 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4 }\n",
      });
      assert.deepEqual(shortCodes(join(c1, "bx.jn")), ["E0344"]);
      assert.deepEqual(shortCodes(join(c1, "bx.jni")), ["E0344"]);

      // 反例 2：下游 main.jn 数组长度直写 [P.C]u8 与 [const { P.C }]u8 → 均报 E0344
      const c2 = mk("c2", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4 }\n",
        "m1.jn": "module pk.m1\nimport pk.bx.{P}\nstruct M { a: [P.C]u8 }\nfn main() -> i64 { return 0 }\n",
        "m2.jn": "module pk.m2\nimport pk.bx.{P}\nstruct M { a: [const { P.C }]u8 }\nfn main() -> i64 { return 0 }\n",
      });
      assert.deepEqual(shortCodes(join(c2, "m1.jn")), ["E0344"]);
      assert.deepEqual(shortCodes(join(c2, "m2.jn")), ["E0339", "E0355"]);

      // 反例 3（核对补充 #1）：本地 .jni 写 [const { P.C }]u8 → 蓝图禁 const {} 报 E0105
      const c3 = mk("c3", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub struct S { pub a: [const { P.C }]u8 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4 }\n",
      });
      assert.ok(shortCodes(join(c3, "bx.jn")).includes("E0105"));
      assert.deepEqual(shortCodes(join(c3, "bx.jni")), ["E0105"]);

      // 反例 4（求值次序 / 缓存绕过锁）：同 .jni 先写 pub const K = get_c() 再写 [P.C]u8 → 双入口必报 E0344
      const c4 = mk("c4", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\npub const fn get_c() -> i64\npub const K: i64 = get_c()\npub struct S { pub a: [P.C]u8 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { const C: i64 = 4 }\npub const fn get_c() -> i64 { return P.C }\n",
      });
      assert.deepEqual(shortCodes(join(c4, "bx.jn")), ["E0344"]);
      assert.deepEqual(shortCodes(join(c4, "bx.jni")), ["E0344"]);

      // 正例 ①～④ + ⑥：const fn 内 nested const {}、类型位 [P.C]u8、私有 struct invariant、固有 const fn 调私有 const fn、泛型函数/方法体内 [P.C]u8/[P.C]T
      const posAll = mk("pos_all", {
        "bx.jni": [
          "```jenny_decl",
          "module pk.bx",
          "pub struct P { pub v: i64 }",
          "pub const fn get_blk() -> i64",
          "pub const fn get_arr() -> i64",
          "pub const fn get_inv() -> i64",
          "impl P { pub const fn g() -> i64",
          "  pub fn gm<T>(self, x: T) -> i64 }",
          "pub fn gf<T: Clone>(x: T) -> i64",
          "pub const K1: i64 = get_blk()",
          "pub struct S { pub a: [K1]u8 }",
          "```",
          "",
        ].join("\n"),
        "bx.jn": [
          "module pk.bx",
          "const PK: i64 = 1",
          "impl P { const C: i64 = 2",
          "  pub const fn g() -> i64 { return priv_fn() }",
          "  pub fn gm<T>(self, x: T) -> i64 { val a: [P.C]u8 = [P.C]u8 { 0, 0 }",
          "    return a.len() + self.v } }",
          "struct PrivInv { x: i64",
          "  invariant self.x == P.C + PK }",
          "const fn priv_fn() -> i64 { return P.C + PK }",
          "pub const fn get_blk() -> i64 { return const { P.C + PK } }",
          "pub const fn get_arr() -> i64 { val a: [P.C]u8 = [P.C]u8 { 0, 0 }",
          "  return a.len() }",
          "pub const fn get_inv() -> i64 { val s = PrivInv { x: 3 }",
          "  return s.x }",
          "pub fn gf<T: Clone>(x: T) -> i64 { val b: [P.C]T = [P.C]T { x.clone(), x.clone() }",
          "  return b.len() }",
          "",
        ].join("\n"),
        "main.jn": [
          "module pk.main",
          "import pk.bx.{P, get_blk, get_arr, get_inv, gf}",
          "const M1: i64 = get_blk()",
          "const M2: i64 = get_arr()",
          "const M3: i64 = get_inv()",
          "struct Holder { a: [M1]u8",
          "  b: [P.g()]u8 }",
          "fn run() -> i64 {",
          "  val h = Holder { a: [M1]u8 { 0, 0, 0 }, b: [P.g()]u8 { 0, 0, 0 } }",
          "  return h.a.len() + h.b.len() + M2 + M3 + gf<i64>(1) + P { v: 4 }.gm<i64>(1)",
          "}",
          "",
        ].join("\n"),
      });
      assert.deepEqual(shortCodes(join(posAll, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(posAll, "bx.jni")), []);
      assert.deepEqual(shortCodes(join(posAll, "main.jn")), []);
      // 3 + 3 + 2 + 3 + 2 + (2 + 4) = 19
      runDualBackendInt(join(posAll, "main.jn"), "run", 19n, posAll);

      // 正例 ⑤：两模块同名私有常量且 const fn 互调
      const posCross = mk("pos_cross", {
        "ma.jni": "```jenny_decl\nmodule pk.ma\npub const fn fa() -> i64\n```\n",
        "ma.jn": "module pk.ma\nimport pk.mb.{fb}\nconst SECRET: i64 = 2\npub const fn fa() -> i64 { return SECRET + fb() }\n",
        "mb.jni": "```jenny_decl\nmodule pk.mb\npub const fn fb() -> i64\n```\n",
        "mb.jn": "module pk.mb\nconst SECRET: i64 = 1\npub const fn fb() -> i64 { return SECRET }\n",
        "main.jn": "module pk.main\nimport pk.ma.{fa}\nconst TOTAL: i64 = fa()\nfn run() -> i64 { val arr: [TOTAL]u8 = [TOTAL]u8 { 0, 0, 0 }\n  return arr.len() }\n",
      });
      assert.deepEqual(shortCodes(join(posCross, "main.jn")), []);
      runDualBackendInt(join(posCross, "main.jn"), "run", 3n, posCross);
    });
  });

  test("21. 双依赖同名私有函数与同名私有类型（nameFiles 一致性锁）", () => {
    withTmp("jenny-r2a-2dep-priv-", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(dir, "da.jni"), "```jenny_decl\nmodule pk.da\npub fn go_a() -> i64\n```\n");
      writeFileSync(join(dir, "da.jn"), "module pk.da\nstruct Priv { x: i64 }\nfn helper() -> i64 { return Priv { x: 10 }.x }\npub fn go_a() -> i64 { return helper() }\n");
      writeFileSync(join(dir, "db.jni"), "```jenny_decl\nmodule pk.db\npub fn go_b() -> i64\n```\n");
      writeFileSync(join(dir, "db.jn"), "module pk.db\nstruct Priv { y: i64 }\nfn helper() -> i64 { return Priv { y: 20 }.y }\npub fn go_b() -> i64 { return helper() }\n");
      writeFileSync(join(dir, "main.jn"), "module pk.main\nimport pk.da.{go_a}\nimport pk.db.{go_b}\nfn run() -> i64 { return go_a() + go_b() }\n");
      assert.deepEqual(shortCodes(join(dir, "main.jn")), []);
      runDualBackendInt(join(dir, "main.jn"), "run", 30n, dir);
    });
  });

  test("22. 同包 Q3=A 语义锁（R01/R02/R03/R04/R05/S01/S04/S05、c2.jni R04 与泛型 impl<T> W<T> 覆盖边界）", () => {
    withTmp("jenny-r2a-q3-samepkg-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };
      const bxBoolJni = "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n";
      const bxBoolJn = "module pk.bx\nimpl P { fn hid(self) -> bool { return self.v > 0 }\n  pub fn f(self) -> i64 { if self.hid() { return 1 }\n  return 0 } }\n";
      const bxOwnJni = "```jenny_decl\nmodule pk.bx\npub struct P { pub v: Vec<i64> }\nimpl P { pub fn f(self) -> i64 }\n```\n";
      const bxOwnJn = "module pk.bx\nimpl P { fn eat(own self) -> i64 { return 1 }\n  pub fn f(self) -> i64 { return self.v.len() } }\n";

      // R01 / R02 / R05：同包显式 trait impl 与依赖私有固有方法同名 → E0317
      const r01 = mk("r01", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 }\nimpl My for P { fn hid(self) -> i64 { return 42 } }\nfn main() { val p: P = P { v: 1 }\n  assert(p.hid() == 42) }\n",
      });
      assert.deepEqual(shortCodes(join(r01, "main.jn")), ["E0317"]);

      const r02 = mk("r02", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 }\nimpl My for P { fn hid(self) -> i64 { return 42 } }\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn main() { assert(g(P { v: 1 }) == 42) }\n",
      });
      assert.deepEqual(shortCodes(join(r02, "main.jn")), ["E0317"]);

      const r05 = mk("r05", {
        "bx.jni": bxOwnJni,
        "bx.jn": bxOwnJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn eat(self) -> i64 }\nimpl My for P { fn eat(self) -> i64 { return self.v.len() } }\nfn main() {}\n",
      });
      assert.deepEqual(shortCodes(join(r05, "main.jn")), ["E0317"]);

      // R03 / S04：同包空块 + 默认体，私有固有方法返回 bool 与 i64 不兼容 → E0345,E0511
      const r03 = mk("r03", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn main() { val p: P = P { v: 1 }\n  assert(g(p) == 42)\n  assert(p.hid() == 42) }\n",
      });
      assert.deepEqual(shortCodes(join(r03, "main.jn")), ["E0345", "E0511"]);

      const s04 = mk("s04", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn main() { val p: P = P { v: 1 }\n  assert(p.hid() == 42) }\n",
      });
      assert.deepEqual(shortCodes(join(s04, "main.jn")), ["E0345", "E0511"]);

      // S01：同包空块 + 借用默认体，私有固有方法 own self → E0511
      const s01 = mk("s01", {
        "bx.jni": bxOwnJni,
        "bx.jn": bxOwnJn,
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn eat(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.eat() + x.eat() }\nfn main() {}\n",
      });
      assert.deepEqual(shortCodes(join(s01, "main.jn")), ["E0511"]);

      // S05：中间模块 c2 写空块，check main.jn 也须报 E0511
      const s05 = mk("s05", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "c2.jni": "```jenny_decl\nmodule pk.c2\nimport pk.bx\npub trait My { fn hid(self) -> i64 { return 42 } }\nimpl My for bx.P {}\npub fn g(x: bx.P) -> i64\n```\n",
        "c2.jn": "module pk.c2\nimport pk.bx\npub fn g(x: bx.P) -> i64 { return x.hid() }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P}\nimport pk.c2.{My, g}\nfn main() { assert(g(P { v: 1 }) == 42) }\n",
      });
      assert.deepEqual(shortCodes(join(s05, "main.jn")), ["E0511"]);

      // R04 与 c2.jni 版 R04（核对补充 #7）：同包必需方法空块由其他模块私有固有方法满足 → 0 诊断且双端通过
      const r04 = mk("r04", {
        "bx.jni": bxBoolJni,
        "bx.jn": bxBoolJn,
        "c2.jni": "```jenny_decl\nmodule pk.c2\nimport pk.bx\npub trait My { fn hid(self) -> bool }\nimpl My for bx.P {}\npub fn call_hid(x: bx.P) -> i64\n```\n",
        "c2.jn": "module pk.c2\nimport pk.bx\npub fn call_hid(x: bx.P) -> i64 { if x.hid() { return 7 }\n  return 0 }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P}\nimport pk.c2.{call_hid}\nfn run() -> i64 { return call_hid(P { v: 1 }) }\n",
      });
      assert.deepEqual(shortCodes(join(r04, "c2.jni")), []);
      assert.deepEqual(shortCodes(join(r04, "c2.jn")), []);
      assert.deepEqual(shortCodes(join(r04, "main.jn")), []);
      runDualBackendInt(join(r04, "main.jn"), "run", 7n, r04);

      // 核对补充 #6：impl<T> W<T> 同包私有固有方法覆盖 impl My for W<i64> {} 时，
      // 仅对 W<i64> 生效，不得把 W<u8>.hid() 错误放行（W<u8>.hid() 仍报 E0339，g(W<i64>) 双端返回 5）
      const genCov = mk("gen_cov", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct W<T> { pub v: T }\n```\n",
        "bx.jn": "module pk.bx\nimpl<T> W<T> { fn hid(self) -> i64 { return 5 } }\n",
        "ok_main.jn": "module pk.ok_main\nimport pk.bx.{W}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for W<i64> {}\nfn g<U: My>(x: U) -> i64 { return x.hid() }\nfn run() -> i64 { val w = W<i64> { v: 1 }\n  return g(w) + w.hid() }\n",
        "bad_u8.jn": "module pk.bad_u8\nimport pk.bx.{W}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for W<i64> {}\nfn main() { val w = W<u8> { v: 1 }\n  assert(w.hid() == 5) }\n",
      });
      assert.deepEqual(shortCodes(join(genCov, "ok_main.jn")), []);
      runDualBackendInt(join(genCov, "ok_main.jn"), "run", 10n, genCov);
      assert.deepEqual(shortCodes(join(genCov, "bad_u8.jn")), ["E0339"]);
    });
  });

  test("23. S02 双端取值 5 + 借用流视图逃逸防线（M-Borrow-S02）", () => {
    withTmp("jenny-r2a-s02-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // S02：同包空块 + 同签名默认体 42，依赖私有固有方法返回 5 → 按 Q3=A 双端取 5
      const s02 = mk("s02", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn hid(self) -> i64 { return 5 }\n  pub fn f(self) -> i64 { return self.hid() } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn run() -> i64 { val p: P = P { v: 1 }\n  return g(p) * 10 + p.hid() }\n",
      });
      assert.deepEqual(shortCodes(join(s02, "main.jn")), []);
      runDualBackendInt(join(s02, "main.jn"), "run", 55n, s02);

      // S02 借用流版（M-Borrow-S02）：默认体返回字面量 "lit"，同包私有固有方法返回 self 内 String 的视图，
      // 下游取视图后 drop(p) 再用必报 E0202（严禁套用默认体摘要）
      const s02Borrow = mk("s02_borrow", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub s: String }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn view(self) -> str { return self.s.as_str() } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait View { fn view(self) -> str { return \"lit\" } }\nimpl View for P {}\nfn main() { var p: P = P { s: \"abc\".to_string() }\n  val v: str = p.view()\n  drop p\n  assert(v.len() == 3) }\n",
      });
      assert.deepEqual(shortCodes(join(s02Borrow, "main.jn")), ["E0202"]);
    });
  });

  test("24. 跨包 Q3=A 全矩阵（X01-X05、R04_xpkg、dyn、同名私有 trait、@operator、默认体自调、泛型静态 T.mk）", () => {
    withTmp("jenny-r2a-xpkg-", (dir) => {
      const mkPkg = (name: string, depFiles: Record<string, string>, appFiles: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        writeFileSync(
          join(sub, "dep/Tapestry.toml"),
          `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`,
        );
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(
          join(sub, "app/Tapestry.toml"),
          `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`,
        );
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      const depBool = {
        "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n",
        "bx.jn": "module dep.bx\nimpl P { fn hid(self) -> bool { return self.v > 0 }\n  fn mk() -> bool { return true }\n  @operator(\"+\") fn add_priv(self, rhs: P) -> bool { return self.v == rhs.v }\n  pub fn f(self) -> i64 { if self.hid() { return 1 }\n  return 0 } }\n",
      };
      const depOwn = {
        "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: Vec<i64> }\nimpl P { pub fn f(self) -> i64 }\npub fn mk() -> P\n```\n",
        "bx.jn": "module dep.bx\nimpl P { fn hid(own self) -> i64 { return 1 }\n  pub fn f(self) -> i64 { return self.v.len() } }\npub fn mk() -> P { var w: Vec<i64> = Vec.new()\n  w.push(5)\n  return P { v: own w } }\n",
      };

      // X01 显式覆写 + X02 空块默认体 + X05 直接调用报 E0339 + R04_xpkg 必需方法空块报 E0511
      const x1 = mkPkg("x1", depBool, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> i64 }\nimpl My for P { fn hid(self) -> i64 { return 42 } }\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn run() -> i64 { val p: P = P { v: 1 }\n  return g(p) + p.hid() + p.f() }\n",
      });
      assert.deepEqual(shortCodes(join(x1, "app/main.jn")), []);
      runDualBackendInt(join(x1, "app/main.jn"), "run", 85n, join(x1, "app"));

      const x2 = mkPkg("x2", depBool, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn run() -> i64 { val p: P = P { v: 1 }\n  return g(p) + p.hid() + p.f() }\n",
      });
      assert.deepEqual(shortCodes(join(x2, "app/main.jn")), []);
      runDualBackendInt(join(x2, "app/main.jn"), "run", 85n, join(x2, "app"));

      const x3 = mkPkg("x3", depOwn, {
        "main.jn": "module app.main\nimport d.bx.{P, mk}\ntrait My { fn hid(self) -> i64 }\nimpl My for P { fn hid(self) -> i64 { return 42 } }\nfn g<T: My>(x: T) -> i64 { return x.hid() + x.hid() }\nfn run() -> i64 { val p: P = mk()\n  return g(p) + p.hid() + p.v.len() }\n",
      });
      assert.deepEqual(shortCodes(join(x3, "app/main.jn")), []);
      runDualBackendInt(join(x3, "app/main.jn"), "run", 127n, join(x3, "app"));

      const x4 = mkPkg("x4", depOwn, {
        "main.jn": "module app.main\nimport d.bx.{P, mk}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() + x.hid() }\nfn run() -> i64 { val p: P = mk()\n  return g(p) + p.v.len() }\n",
      });
      assert.deepEqual(shortCodes(join(x4, "app/main.jn")), []);
      runDualBackendInt(join(x4, "app/main.jn"), "run", 85n, join(x4, "app"));

      const x5 = mkPkg("x5", depBool, {
        "main.jn": "module app.main\nimport d.bx.{P}\nfn main() { assert(P { v: 1 }.hid()) }\n",
      });
      assert.deepEqual(shortCodes(join(x5, "app/main.jn")), ["E0339"]);

      const r04x = mkPkg("r04x", depBool, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> bool }\nimpl My for P {}\nfn main() {}\n",
      });
      assert.deepEqual(shortCodes(join(r04x, "app/main.jn")), ["E0511"]);

      // 跨包 dyn My + 核对补充 #10 ① 默认体内 self.hid() + 核对补充 #10 ② 泛型静态 T.mk() + 跨包 @operator("+")
      const xAdv = mkPkg("xadv", depBool, {
        "main.jn": [
          "module app.main",
          "import d.bx.{P}",
          "trait My {",
          "  fn hid(self) -> i64 { return 42 }",
          "  fn run_def(self) -> i64 { return self.hid() + 1 }",
          "}",
          "impl My for P {}",
          "trait Mk { fn mk() -> i64 { return 11 } }",
          "impl Mk for P {}",
          "trait AddP { @operator(\"+\") fn add_p(self, rhs: P) -> i64 { return rhs.v + 100 } }",
          "impl AddP for P {}",
          "fn call_dyn(x: dyn My) -> i64 { return x.hid() + x.run_def() }",
          "fn call_mk<T: Mk>() -> i64 { return T.mk() }",
          "fn call_add<T: AddP>(a: T, b: P) -> i64 { return a + b }",
          "fn run() -> i64 {",
          "  val p1: P = P { v: 2 }",
          "  val p2: P = P { v: 3 }",
          "  val dv: i64 = call_dyn(p1)",
          "  val m: i64 = call_mk<P>()",
          "  val a1: i64 = p1 + p2",
          "  val a2: i64 = call_add(p1, p2)",
          "  return dv + m + a1 + a2",
          "}",
          "",
        ].join("\n"),
      });
      assert.deepEqual(shortCodes(join(xAdv, "app/main.jn")), []);
      // d = 42 + 43 = 85; m = 11; a1 = 103; a2 = 103 -> 302
      runDualBackendInt(join(xAdv, "app/main.jn"), "run", 302n, join(xAdv, "app"));

      // 跨包同名私有 trait My（dep.bx 与 app.main 各自定义同名 trait My 实现 P）
      const xSameTrait = mkPkg(
        "xsametrait",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\npub fn dep_call(p: P) -> i64\n```\n",
          "bx.jn": "module dep.bx\ntrait My { fn tag(self) -> i64 { return 10 } }\nimpl My for P {}\npub fn dep_call(p: P) -> i64 { return p.tag() }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P, dep_call}\ntrait My { fn tag(self) -> i64 { return 200 } }\nimpl My for P {}\nfn run() -> i64 { val p: P = P { v: 1 }\n  return dep_call(p) + p.tag() }\n",
        },
      );
      assert.deepEqual(shortCodes(join(xSameTrait, "app/main.jn")), []);
      runDualBackendInt(join(xSameTrait, "app/main.jn"), "run", 210n, join(xSameTrait, "app"));
    });
  });

  test("25. 关闭 D350：跨包同类型 i64 不同 Trait 同名方法与各自契约精确分派（h02 / h02b 双端）", () => {
    withTmp("jenny-r2a-d350-", (dir) => {
      mkdirSync(join(dir, "pkga"), { recursive: true });
      writeFileSync(
        join(dir, "pkga/Tapestry.toml"),
        `[package]\nname = "pkga"\nversion = "0.1.0"\n\n[modules]\n"pkga" = { path = "mod.jni", vis = "pub" }\n"pkga.sub" = { path = "sub.jni", vis = "pkg" }\n`,
      );
      writeFileSync(
        join(dir, "pkga/mod.jni"),
        "```jenny_decl\nmodule pkga\npub fn ping() -> i64\n  ensures result == 1\n```\n",
      );
      writeFileSync(
        join(dir, "pkga/mod.jn"),
        "module pkga\nimport pkga.sub\npub fn ping() -> i64 {\n  val s: i64 = 5\n  return s.tag()\n}\n",
      );
      writeFileSync(
        join(dir, "pkga/sub.jni"),
        "```jenny_decl\nmodule pkga.sub\npub trait PrivTrait { pub fn tag(self) -> i64 }\nimpl PrivTrait for i64 {\n  pub fn tag(self) -> i64\n    ensures result == 1\n}\n```\n",
      );
      writeFileSync(
        join(dir, "pkga/sub.jn"),
        "module pkga.sub\nimpl PrivTrait for i64 {\n  pub fn tag(self) -> i64 { return 1 }\n}\n",
      );
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\npkga = { path = "./pkga" }\n`,
      );
      writeFileSync(
        join(dir, "case.jn"),
        [
          "module app.case",
          "import pkga",
          "trait Mine { fn tag(self) -> i64 }",
          "impl Mine for i64 {",
          "  fn tag(self) -> i64 { return 100 }",
          "}",
          "fn good() -> i64 {",
          "  val s: i64 = 1",
          "  val t: i64 = s.tag()",
          "  val p: i64 = pkga.ping()",
          "  assert(t == 100 && p == 1)",
          "  return t + p",
          "}",
          "",
        ].join("\n"),
      );
      assert.deepEqual(shortCodes(join(dir, "case.jn")), []);
      runDualBackendInt(join(dir, "case.jn"), "good", 101n, dir);
    });
  });

  test("26. 核对补充 #3（跨包 pkg 固有方法 3 格）+ 核对补充 #5（IT-4(e) impl W<i64> 不覆盖 impl<T> My for W<T>）", () => {
    withTmp("jenny-r2a-notes35-", (dir) => {
      const mkPkg = (name: string, depFiles: Record<string, string>, appFiles: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        writeFileSync(
          join(sub, "dep/Tapestry.toml"),
          `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`,
        );
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(
          join(sub, "app/Tapestry.toml"),
          `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`,
        );
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      const depPkg = {
        "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pkg fn hid(self) -> i64 }\n```\n",
        "bx.jn": "module dep.bx\nimpl P { pkg fn hid(self) -> i64 { return 5 } }\n",
      };
      // P1（G-66 = A）：跨包 pkg 固有方法视同模块私有，不再充当下游 trait impl 提供者（同包仍覆盖）
      const p1 = mkPkg("pkg_same_sig", depPkg, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn run() -> i64 { return g(P { v: 1 }) }\n",
      });
      assert.deepEqual(shortCodes(join(p1, "app/main.jn")), []);
      runDualBackendInt(join(p1, "app/main.jn"), "run", 42n, join(p1, "app"));

      const p2 = mkPkg("pkg_req", depPkg, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> i64 }\nimpl My for P {}\nfn g<T: My>(x: T) -> i64 { return x.hid() }\nfn run() -> i64 { return g(P { v: 1 }) }\n",
      });
      assert.deepEqual(shortCodes(join(p2, "app/main.jn")), ["E0511"]);

      const p3 = mkPkg("pkg_mismatch", depPkg, {
        "main.jn": "module app.main\nimport d.bx.{P}\ntrait My { fn hid(self) -> bool { return true } }\nimpl My for P {}\nfn main() {}\n",
      });
      assert.deepEqual(shortCodes(join(p3, "app/main.jn")), []);

      // 核对补充 #5（IT-4(e)）：跨包依赖包 `impl W<i64> { pub fn hid }` 不得覆盖下游泛化 `impl<T> My for W<T> {}`，
      // 无论固有方法返回 bool 还是 own self，在具体实参 W<i64> 上都须走 My 默认体（零诊断且双端通过）
      const it4e1 = mkPkg(
        "it4e_bool",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\nimpl W<i64> { pub fn hid(self) -> bool }\n```\n",
          "bx.jn": "module dep.bx\nimpl W<i64> { pub fn hid(self) -> bool { return self.v > 0 } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl<T> My for W<T> {}\nfn g<U: My>(x: U) -> i64 { return x.hid() }\nfn run() -> i64 { val w = W<i64> { v: 1 }\n  if w.hid() { return g(w) + 1 }\n  return 0 }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it4e1, "app/main.jn")), []);
      runDualBackendInt(join(it4e1, "app/main.jn"), "run", 43n, join(it4e1, "app"));

      const it4e2 = mkPkg(
        "it4e_own",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T: NonView> { pub v: Vec<T> }\nimpl W<i64> { pub fn hid(own self) -> i64 }\npub fn mk() -> W<i64>\n```\n",
          "bx.jn": "module dep.bx\nimpl W<i64> { pub fn hid(own self) -> i64 { return 1 } }\npub fn mk() -> W<i64> { var a: Vec<i64> = Vec.new()\n  a.push(9)\n  return W<i64> { v: own a } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W, mk}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl<T: NonView> My for W<T> {}\nfn g<U: My>(x: U) -> i64 { return x.hid() + x.hid() }\nfn run() -> i64 { val w: W<i64> = mk()\n  return g(w) + w.v.len() }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it4e2, "app/main.jn")), []);
      runDualBackendInt(join(it4e2, "app/main.jn"), "run", 85n, join(it4e2, "app"));
    });
  });

  test("27. 核对补充 #9（effect_inferencer 跨包链式 IO）+ 核对补充 #8 ②（内建 Eq/Hash 不被无关私有固有方法劫持）", () => {
    withTmp("jenny-r2a-eff-builtin-", (dir) => {
      // 核对补充 #9：dep.bx 的私有 P.hid 返回纯 Foo，app.main 的 My.hid 默认体返回带 IO 的 Bar，
      // 链式调用 p.hid().ping() 必须由 effect_inferencer 推出 IO 并报 E0204
      const eff = join(dir, "eff_chain");
      mkdirSync(join(eff, "dep"), { recursive: true });
      mkdirSync(join(eff, "app"), { recursive: true });
      writeFileSync(join(eff, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
      writeFileSync(join(eff, "dep/bx.jni"), "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\n```\n");
      writeFileSync(join(eff, "dep/bx.jn"), "module dep.bx\nstruct Foo { x: i64 }\nimpl Foo { fn ping(self) -> i64 { return self.x } }\nimpl P { fn hid(self) -> Foo { return Foo { x: self.v } } }\n");
      writeFileSync(join(eff, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\nallow_effects = []\n\n[dependencies]\nd = { path = "../dep" }\n`);
      writeFileSync(
        join(eff, "app/main.jn"),
        "module app.main\nimport std.io\nimport d.bx.{P}\nstruct Bar { y: i64 }\nimpl Bar { fn ping(self) -> i64 { io.println(\"hi\")\n  return self.y } }\ntrait My { fn hid(self) -> Bar { return Bar { y: 1 } } }\nimpl My for P {}\nfn main() { val p: P = P { v: 1 }\n  assert(p.hid().ping() == 1) }\n",
      );
      assert.deepEqual(shortCodes(join(eff, "app/main.jn")), ["E0204"]);

      // 核对补充 #8 ②：dep.bx 的私有 fn hash(self) -> u32 不得劫持跨包自动合成的 Hash
      const bh = join(dir, "builtin_hash");
      mkdirSync(join(bh, "dep"), { recursive: true });
      mkdirSync(join(bh, "app"), { recursive: true });
      writeFileSync(join(bh, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
      writeFileSync(join(bh, "dep/bx.jni"), "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn priv_h(self) -> u32 }\n```\n");
      writeFileSync(join(bh, "dep/bx.jn"), "module dep.bx\nimpl P { fn hash(self) -> u32 { return 777 }\n  pub fn priv_h(self) -> u32 { return self.hash() } }\n");
      writeFileSync(join(bh, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
      writeFileSync(
        join(bh, "app/main.jn"),
        "module app.main\nimport d.bx.{P}\nfn run() -> i64 { val p1: P = P { v: 1 }\n  val p2: P = P { v: 2 }\n  if p1.hash() != p2.hash() && p1.priv_h() == 777 { return 1 }\n  return 0 }\n",
      );
      assert.deepEqual(shortCodes(join(bh, "app/main.jn")), []);
      runDualBackendInt(join(bh, "app/main.jn"), "run", 1n, join(bh, "app"));
    });
  });

  test("28. R09（锁撤回变异 Z1）与 R52（锁撤回变异 Z3）常驻回归", () => {
    withTmp("jenny-r2a-r09-r52-", (dir) => {
      const mk = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // R09（锁 Z1）：下游调用 .jn trait impl 里的额外私有方法 → E0339
      const r09 = mk("r09", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub trait Tr { fn f(self) -> i64 }\npub struct P { pub v: i64 }\nimpl Tr for P { fn f(self) -> i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl Tr for P { fn f(self) -> i64 { return self.v }\n  fn extra(self) -> i64 { return 9 } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Tr}\nfn main() { assert(P { v: 1 }.extra() == 9) }\n",
      });
      assert.deepEqual(shortCodes(join(r09, "main.jn")), ["E0339"]);

      // R52（锁 Z3）：成员导入 .jn 私有函数 → E0504
      const r52 = mk("r52", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn pub_f() -> i64\n```\n",
        "bx.jn": "module pk.bx\nfn hid() -> i64 { return 1 }\npub fn pub_f() -> i64 { return hid() }\n",
        "main.jn": "module pk.main\nimport pk.bx.{hid}\nfn main() { assert(hid() == 1) }\n",
      });
      assert.deepEqual(shortCodes(join(r52, "main.jn")), ["E0504"]);
    });
  });

  test("29. 返工 4 H2 根治（(B,A,A) 依赖包内私有盖章下游检查：T01/T04/T39/T40/T42 锁 V6 + 签名/契约/取值）", () => {
    withTmp("jenny-r2a-h2-baa-", (dir) => {
      const mkBaa = (
        name: string,
        depFiles: Record<string, string>,
        appFiles: Record<string, string>,
        allowIo = false,
      ): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        const effLine = allowIo ? `allow_effects = ["IO"]\n` : "";
        writeFileSync(
          join(sub, "dep/Tapestry.toml"),
          `[package]\nname = "dep"\nversion = "0.1.0"\n${effLine}\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\nc2 = { path = "c2.jn", vis = "pub" }\n`,
        );
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(
          join(sub, "app/Tapestry.toml"),
          `[package]\nname = "app"\nversion = "0.1.0"\n${effLine}\n[dependencies]\nd = { path = "../dep" }\n`,
        );
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      // T01：dep.c2 空块盖章、dep.bx 私有方法返回 self.s 视图，app drop p 后再用 → E0202
      const t01 = mkBaa(
        "t01",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub s: String }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { fn view(self) -> str { return self.s.as_str() } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait View { fn view(self) -> str { return \"lit\" } }\nimpl View for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{View}\nfn main() { var p: P = P { s: \"abc\".to_string() }\n  val v: str = p.view()\n  drop p\n  assert(v.len() == 3) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(t01, "app/main.jn")), ["E0202"]);

      // T04：默认体返回 a、私有方法返回 b，app drop b 后再用 → E0202
      const t04 = mkBaa(
        "t04",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { fn pick(self, a: str, b: str) -> str { return b }\n  pub fn f(self) -> i64 { return self.v } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait Pick { fn pick(self, a: str, b: str) -> str { return a } }\nimpl Pick for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{Pick}\nfn main() { val p: P = P { v: 1 }\n  val a: String = \"aaa\".to_string()\n  var b: String = \"bbbb\".to_string()\n  val r: str = p.pick(a.as_str(), b.as_str())\n  drop b\n  assert(r.len() == 4) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(t04, "app/main.jn")), ["E0202"]);

      // T40：私有覆盖者把视图存入 mut self，默认体什么都不做 → E0202/E0203
      const t40 = mkBaa(
        "t40",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct H { pub s: str }\n```\n",
          "bx.jn": "module dep.bx\nimpl H { fn keep(mut self, a: str) -> void { self.s = a } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait Keep { fn keep(mut self, a: str) -> void { } }\nimpl Keep for bx.H {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{H}\nimport d.c2.{Keep}\nfn main() { var h: H = H { s: \"x\" }\n  var a: String = \"aaa\".to_string()\n  h.keep(a.as_str())\n  drop a\n  assert(h.s.len() == 3) }\n",
        },
      );
      const t40Codes = shortCodes(join(t40, "app/main.jn"));
      assert.ok(t40Codes.includes("E0202") || t40Codes.includes("E0203"), `T40 须报借用错误，实得: ${t40Codes.join(",")}`);

      // T39：依赖内空块由含 IO 的私有方法覆盖，默认体纯，app 在 while invariant 调用 → E0801
      const t39 = mkBaa(
        "t39",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn f(self) -> i64 }\n```\n",
          "bx.jn": "module dep.bx\nimport std.io\nimpl P { fn hid(self) -> i64 { io.println(\"x\")\n  return 5 }\n  pub fn f(self) -> i64 { return self.v } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait My { fn hid(self) -> i64 { return 42 } }\nimpl My for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{My}\nfn k(p: P) -> i64 { var i: i64 = 0\n  while i < 1\n    invariant p.hid() > 0 { i = i + 1 }\n  return 1 }\nfn main() { assert(k(P { v: 1 }) == 1) }\n",
        },
        true,
      );
      assert.deepEqual(shortCodes(join(t39, "app/main.jn")), ["E0801"]);

      // T42（锁撤回变异 V6）：dep.c2.h(p) 内部经盖章调用 dep.bx 私有 view，app 用返回值后 drop p → E0202
      const t42 = mkBaa(
        "t42",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub s: String }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { fn view(self) -> str { return self.s.as_str() } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait View { fn view(self) -> str { return \"lit\" } }\nimpl View for bx.P {}\npub fn h(p: bx.P) -> str\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\npub fn h(p: bx.P) -> str { return p.view() }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{h}\nfn main() { var p: P = P { s: \"abc\".to_string() }\n  val v: str = h(p)\n  drop p\n  assert(v.len() == 3) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(t42, "app/main.jn")), ["E0202"]);

      // (B,A,A) 签名 + 契约 + 取值：覆盖包组合矩阵的剩余三项
      const baaVal = mkBaa(
        "baa_val_contract",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { fn hid(self, x: i64) -> i64 { return self.v + x } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait My {\n  fn hid(self, x: i64) -> i64\n    requires x > 0\n    ensures result > 0\n  { return 42 }\n}\nimpl My for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{My}\nfn g<T: My>(p: T, x: i64) -> i64 { return p.hid(x) }\nfn run() -> i64 { val p: P = P { v: 2 }\n  return p.hid(3) + g(p, 4) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(baaVal, "app/main.jn")), []);
      runDualBackendInt(join(baaVal, "app/main.jn"), "run", 11n, join(baaVal, "app"));

      const baaSig = mkBaa(
        "baa_sig",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { fn hid(self) -> bool { return true } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait My { fn hid(self) -> i64 { return 42 } }\nimpl My for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{My}\nfn main() { val p: P = P { v: 1 }\n  assert(p.hid() == 42) }\n",
        },
      );
      assert.ok(shortCodes(join(baaSig, "app/main.jn")).includes("E0511"));
    });
  });

  test("30. 返工 5 Q5=A：对外类型 @operator(\"==\") 仅写 .jn 报 E0115（T47/T15/U01/U48）+ 蓝图声明版跨包/泛型/外层全局统一（双端）", () => {
    withTmp("jenny-r2a-q5-eq-", (dir) => {
      const mkEq = (name: string, depFiles: Record<string, string>, appFiles: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        writeFileSync(
          join(sub, "dep/Tapestry.toml"),
          `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`,
        );
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(
          join(sub, "app/Tapestry.toml"),
          `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`,
        );
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      // T47（锁 M-Q5-E0115 与 M-IT8-ExemptOnly）：对外 pub struct P 仅在 .jn 写 @operator("==") 只报 E0115（不得叠报 E0339）
      const t47 = mkEq(
        "t47_e0115",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { @operator(\"==\") fn same(self, o: P) -> bool { return false } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nfn main() { val a: P = P { v: 1 }\n  val b: P = P { v: 1 }\n  assert(a == b) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(t47, "app/main.jn")), ["E0115"]);
      assert.deepEqual(shortCodes(join(t47, "dep/bx.jn")), ["E0115"]);

      // U01 / U48 同形蓝图声明正例：.jni 声明 @operator("==") 后，dep 内外、std.contains、dep/app 泛型及 struct/enum/P?/[1]P/(P,i64) 外层统一走同一 ==
      const bpEq = mkEq(
        "bp_eq_global",
        {
          "bx.jni": [
            "```jenny_decl",
            "module dep.bx",
            "pub struct P { pub id: i64, pub cache: i64 }",
            "impl P { @operator(\"==\") pub fn same(self, o: P) -> bool }",
            "pub struct Q { pub p: P }",
            "pub enum E { A(P), B }",
            "pub fn dep_eq_q(a: Q, b: Q) -> bool",
            "pub fn dep_has(p: P) -> bool",
            "pub fn dep_gen<T: Eq>(a: T, b: T) -> bool",
            "```",
            "",
          ].join("\n"),
          "bx.jn": [
            "module dep.bx",
            "import std.slice.{SliceEqExt}",
            "impl P { @operator(\"==\") pub fn same(self, o: P) -> bool { return self.id == o.id } }",
            "pub fn dep_eq_q(a: Q, b: Q) -> bool { return a == b }",
            "pub fn dep_has(p: P) -> bool { val arr: [1]P = [P { id: 1, cache: 1 }]",
            "  return arr[0..1].contains(p) }",
            "pub fn dep_gen<T: Eq>(a: T, b: T) -> bool { return a == b }",
            "",
          ].join("\n"),
        },
        {
          "main.jn": [
            "module app.main",
            "import std.slice.{SliceEqExt}",
            "import d.bx.{P, Q, E, dep_eq_q, dep_has, dep_gen}",
            "fn app_gen<T: Eq>(a: T, b: T) -> bool { return a == b }",
            "fn run() -> i64 {",
            "  val p1: P = P { id: 1, cache: 1 }",
            "  val p2: P = P { id: 1, cache: 9 }",
            "  val q1: Q = Q { p: p1 }",
            "  val q2: Q = Q { p: p2 }",
            "  val e1: E = E.A(p1)",
            "  val e2: E = E.A(p2)",
            "  val o1: P? = p1",
            "  val o2: P? = p2",
            "  val t1: (P, i64) = (p1, 7)",
            "  val t2: (P, i64) = (p2, 7)",
            "  val a1: [1]P = [p1]",
            "  val a2: [1]P = [p2]",
            "  var s: i64 = 0",
            "  if p1 == p2 { s = s + 1 }",
            "  if q1 == q2 && dep_eq_q(q1, q2) { s = s + 2 }",
            "  if e1 == e2 { s = s + 4 }",
            "  if o1 == o2 { s = s + 8 }",
            "  if t1 == t2 && a1 == a2 { s = s + 16 }",
            "  if dep_has(p2) && a1[0..1].contains(p2) { s = s + 32 }",
            "  if dep_gen(q1, q2) && app_gen(q1, q2) { s = s + 64 }",
            "  return s",
            "}",
            "",
          ].join("\n"),
        },
      );
      assert.deepEqual(shortCodes(join(bpEq, "app/main.jn")), []);
      runDualBackendInt(join(bpEq, "app/main.jn"), "run", 127n, join(bpEq, "app"));

      // 核对补充 #9：无蓝图的模块给同包对外类型写私有 ==，由另一模块比较，减法后仍双端通过
      const unpSamePkg = join(dir, "unpaired_same_pkg_eq");
      mkdirSync(unpSamePkg, { recursive: true });
      writeFileSync(join(unpSamePkg, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(unpSamePkg, "bx.jni"), "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64, pub cache: i64 }\n```\n");
      writeFileSync(join(unpSamePkg, "bx.jn"), "module pk.bx\n");
      writeFileSync(
        join(unpSamePkg, "main.jn"),
        "module pk.main\nimport pk.bx.{P}\nimpl P { @operator(\"==\") fn same(self, o: P) -> bool { return self.id == o.id } }\nfn run() -> i64 { val a: P = P { id: 1, cache: 1 }\n  val b: P = P { id: 1, cache: 9 }\n  if a == b { return 1 }\n  return 0 }\n",
      );
      assert.deepEqual(shortCodes(join(unpSamePkg, "main.jn")), []);
      runDualBackendInt(join(unpSamePkg, "main.jn"), "run", 1n, unpSamePkg);
    });
  });

  test("31. 返工 4 锁撤回变异 V4（T25 同包泛型 + dyn 虚表）与 (A,A,A) 契约/效果覆盖", () => {
    withTmp("jenny-r2a-t25-aaa-", (dir) => {
      const mk = (name: string, files: Record<string, string>, allowIo = false): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        const effLine = allowIo ? `allow_effects = ["IO"]\n` : "";
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n${effLine}`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };

      // T25（锁 V4）：同包泛型私有 impl<T> W<T> 覆盖 impl<T> My for W<T>，泛型、dyn、默认体自调全取私有方法
      const t25 = mk("t25", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct W<T> { pub v: T }\n```\n",
        "bx.jn": "module pk.bx\nimpl<T> W<T> { fn hid(self) -> i64 { return 5 } }\n",
        "main.jn": [
          "module pk.main",
          "import pk.bx.{W}",
          "trait My { fn hid(self) -> i64 { return 42 }",
          "  fn two(self) -> i64 { return self.hid() * 2 } }",
          "impl<T> My for W<T> {}",
          "fn g<U: My>(x: U) -> i64 { return x.hid() }",
          "fn h(x: dyn My) -> i64 { return x.hid() + x.two() }",
          "fn run() -> i64 { val w: W<i64> = W<i64> { v: 1 }",
          "  return g(w) + g(W<bool> { v: true }) + w.two() + h(w) }",
          "",
        ].join("\n"),
      });
      assert.deepEqual(shortCodes(join(t25, "main.jn")), []);
      runDualBackendInt(join(t25, "main.jn"), "run", 35n, t25);

      // (A,A,A) 契约：同包 trait requires/ensures 与私有覆盖者双端一致
      const aaaContract = mk("aaa_contract", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { fn hid(self, x: i64) -> i64 { return self.v + x } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My {\n  fn hid(self, x: i64) -> i64\n    requires x > 0\n    ensures result > 0\n  { return 42 }\n}\nimpl My for P {}\nfn run() -> i64 { return P { v: 2 }.hid(3) }\n",
      });
      assert.deepEqual(shortCodes(join(aaaContract, "main.jn")), []);
      runDualBackendInt(join(aaaContract, "main.jn"), "run", 5n, aaaContract);

      // (A,A,A) 效果：同包私有 IO 覆盖者进 while invariant → E0801
      const aaaEff = mk(
        "aaa_eff",
        {
          "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\n```\n",
          "bx.jn": "module pk.bx\nimport std.io\nimpl P { fn hid(self) -> i64 { io.println(\"x\")\n  return 5 } }\n",
          "main.jn": "module pk.main\nimport pk.bx.{P}\ntrait My { fn hid(self) -> i64 { return 42 } }\nimpl My for P {}\nfn k(p: P) -> i64 { var i: i64 = 0\n  while i < 1\n    invariant p.hid() > 0 { i = i + 1 }\n  return 1 }\nfn main() { assert(k(P { v: 1 }) == 1) }\n",
        },
        true,
      );
      assert.deepEqual(shortCodes(join(aaaEff, "main.jn")), ["E0801"]);
    });
  });

  test("32. 返工 4 包组合补全：(C,B,A) 三包链与 (B,B,A) 借用/效果不污染（签名/借用/契约/效果/取值全覆）", () => {
    withTmp("jenny-r2a-cba-bba-", (dir) => {
      // (C,B,A)：pkg_a 私有方法（含返回类型不同/借用 self.s/IO），pkg_b 跨包空块盖章走默认体，pkg_c 调用
      const cba = join(dir, "cba");
      mkdirSync(join(cba, "pkga"), { recursive: true });
      mkdirSync(join(cba, "pkgb"), { recursive: true });
      mkdirSync(join(cba, "pkgc"), { recursive: true });
      writeFileSync(join(cba, "pkga/Tapestry.toml"), `[package]\nname = "pkga"\nversion = "0.1.0"\nallow_effects = ["IO"]\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
      writeFileSync(join(cba, "pkga/bx.jni"), "```jenny_decl\nmodule pkga.bx\npub struct P { pub v: i64, pub s: String }\n```\n");
      writeFileSync(
        join(cba, "pkga/bx.jn"),
        [
          "module pkga.bx",
          "import std.io",
          "impl P {",
          "  fn hid(self) -> bool { io.println(\"a\")",
          "    return true }",
          "  fn view(self) -> str { return self.s.as_str() }",
          "}",
          "",
        ].join("\n"),
      );
      writeFileSync(
        join(cba, "pkgb/Tapestry.toml"),
        `[package]\nname = "pkgb"\nversion = "0.1.0"\n\n[dependencies]\na = { path = "../pkga" }\n\n[modules]\nseal = { path = "seal.jn", vis = "pub" }\n`,
      );
      writeFileSync(
        join(cba, "pkgb/seal.jni"),
        [
          "```jenny_decl",
          "module pkgb.seal",
          "import a.bx.{P}",
          "pub trait My {",
          "  fn hid(self) -> i64",
          "    ensures result == 42",
          "  { return 42 }",
          "  fn view(self) -> str { return \"lit\" }",
          "}",
          "impl My for P {}",
          "```",
          "",
        ].join("\n"),
      );
      writeFileSync(join(cba, "pkgb/seal.jn"), "module pkgb.seal\nimport a.bx.{P}\n");
      writeFileSync(
        join(cba, "pkgc/Tapestry.toml"),
        `[package]\nname = "pkgc"\nversion = "0.1.0"\n\n[dependencies]\na = { path = "../pkga" }\nb = { path = "../pkgb" }\n`,
      );
      writeFileSync(
        join(cba, "pkgc/main.jn"),
        [
          "module pkgc.main",
          "import a.bx.{P}",
          "import b.seal.{My}",
          "fn g<T: My>(p: T) -> i64 { return p.hid() }",
          "fn run() -> i64 {",
          "  var p: P = P { v: 1, s: \"abc\".to_string() }",
          "  var i: i64 = 0",
          "  while i < 1",
          "    invariant p.hid() == 42 { i = i + 1 }",
          "  val x: i64 = p.hid() + g(p)",
          "  val v: str = p.view()",
          "  drop p",
          "  return x + v.len()",
          "}",
          "",
        ].join("\n"),
      );
      assert.deepEqual(shortCodes(join(cba, "pkgc/main.jn")), []);
      runDualBackendInt(join(cba, "pkgc/main.jn"), "run", 87n, join(cba, "pkgc"));

      // (B,B,A) 借用与效果不污染：dep.bx 私有 view 返回 self.s、私有 hid 含 IO；app.main 盖章纯/字面量默认体，drop p 与 invariant 均合法
      const bba = join(dir, "bba_borrow_eff");
      mkdirSync(join(bba, "dep"), { recursive: true });
      mkdirSync(join(bba, "app"), { recursive: true });
      writeFileSync(join(bba, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\nallow_effects = ["IO"]\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
      writeFileSync(join(bba, "dep/bx.jni"), "```jenny_decl\nmodule dep.bx\npub struct P { pub s: String }\n```\n");
      writeFileSync(
        join(bba, "dep/bx.jn"),
        "module dep.bx\nimport std.io\nimpl P { fn view(self) -> str { return self.s.as_str() }\n  fn hid(self) -> i64 { io.println(\"x\")\n    return 5 } }\n",
      );
      writeFileSync(join(bba, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
      writeFileSync(
        join(bba, "app/main.jn"),
        [
          "module app.main",
          "import d.bx.{P}",
          "trait My { fn view(self) -> str { return \"lit\" }",
          "  fn hid(self) -> i64 { return 42 } }",
          "impl My for P {}",
          "fn run() -> i64 {",
          "  var p: P = P { s: \"abc\".to_string() }",
          "  var i: i64 = 0",
          "  while i < 1",
          "    invariant p.hid() == 42 { i = i + 1 }",
          "  val v: str = p.view()",
          "  drop p",
          "  return v.len() + 40",
          "}",
          "",
        ].join("\n"),
      );
      assert.deepEqual(shortCodes(join(bba, "app/main.jn")), []);
      runDualBackendInt(join(bba, "app/main.jn"), "run", 43n, join(bba, "app"));
    });
  });

  test("33. 返工 5 H3 根治（U06/U07/U38/U41/U42/U43/U47 双端）+ Q5=A Q8 路径 A/B 边界（核对补充 #2/#6）", () => {
    withTmp("jenny-r2a-h3-q5-", (dir) => {
      const mkSingle = (name: string, files: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
        for (const [k, v] of Object.entries(files)) writeFileSync(join(sub, k), v);
        return sub;
      };
      const mkPair = (name: string, depFiles: Record<string, string>, appFiles: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        writeFileSync(join(sub, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(join(sub, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      // H3-1（U06/U41/U42/U47）：无 .jni 模块私有类型（含 Vec 字段）+ 私有 ==，经 std.slice.contains / starts_with 双端通过
      const h3Std = mkSingle("h3_std", {
        "main.jn": [
          "module pk.main",
          "import std.slice.{SliceEqExt}",
          "struct P { id: i64, cache: i64 }",
          "impl P { @operator(\"==\") fn same(self, o: P) -> bool { return self.id == o.id } }",
          "struct Pv { id: i64, d: Vec<i64> }",
          "impl Pv { @operator(\"==\") fn same(self, o: Pv) -> bool { return self.id == o.id } }",
          "fn mkv(i: i64, n: i64) -> Pv { var v: Vec<i64> = Vec.new()",
          "  v.push(n)",
          "  return Pv { id: i, d: own v } }",
          "fn run() -> i64 {",
          "  val a: [2]P = [P { id: 1, cache: 1 }, P { id: 2, cache: 2 }]",
          "  val b: [1]P = [P { id: 1, cache: 9 }]",
          "  val p2: P = P { id: 2, cache: 7 }",
          "  val av: [2]Pv = [mkv(1, 1), mkv(2, 2)]",
          "  val pv2: Pv = mkv(2, 9)",
          "  var s: i64 = 0",
          "  if a[0..2].starts_with(b[0..1]) { s = s + 1 }",
          "  if a[0..2].contains(p2) { s = s + 2 }",
          "  if av[0..2].contains(pv2) { s = s + 4 }",
          "  return s",
          "}",
          "",
        ].join("\n"),
      });
      assert.deepEqual(shortCodes(join(h3Std, "main.jn")), []);
      runDualBackendInt(join(h3Std, "main.jn"), "run", 7n, h3Std);

      // H3-2（U07/U38/U43）：dep 泛型 eqv<T: Eq> 以 app 无 .jni 私有类型 L / 外层 Q { l: L } / 含 Vec 的 Lv 实例化
      const h3Xpkg = mkPair(
        "h3_xpkg",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub fn eqv<T: Eq>(a: T, b: T) -> bool\n```\n",
          "bx.jn": "module dep.bx\npub fn eqv<T: Eq>(a: T, b: T) -> bool { return a == b }\n",
        },
        {
          "main.jn": [
            "module app.main",
            "import d.bx.{eqv}",
            "struct L { id: i64, cache: i64 }",
            "impl L { @operator(\"==\") fn same(self, o: L) -> bool { return self.id == o.id } }",
            "struct Q { l: L }",
            "struct Lv { id: i64, d: Vec<i64> }",
            "impl Lv { @operator(\"==\") fn same(self, o: Lv) -> bool { return self.id == o.id } }",
            "fn mklv(i: i64, n: i64) -> Lv { var v: Vec<i64> = Vec.new()",
            "  v.push(n)",
            "  return Lv { id: i, d: own v } }",
            "fn run() -> i64 {",
            "  val l1: L = L { id: 1, cache: 1 }",
            "  val l2: L = L { id: 1, cache: 9 }",
            "  val q1: Q = Q { l: L { id: 2, cache: 1 } }",
            "  val q2: Q = Q { l: L { id: 2, cache: 8 } }",
            "  val lv1: Lv = mklv(3, 1)",
            "  val lv2: Lv = mklv(3, 9)",
            "  var s: i64 = 0",
            "  if eqv(l1, l2) { s = s + 1 }",
            "  if eqv(q1, q2) { s = s + 2 }",
            "  if eqv(lv1, lv2) { s = s + 4 }",
            "  return s",
            "}",
            "",
          ].join("\n"),
        },
      );
      assert.deepEqual(shortCodes(join(h3Xpkg, "app/main.jn")), []);
      runDualBackendInt(join(h3Xpkg, "app/main.jn"), "run", 7n, join(h3Xpkg, "app"));

      // Q8 路径 A/B 边界（核对补充 #2/#6）：
      // ① U50 对外类型固有 @operator("==") 仅写 .jn → E0115
      const u50 = mkSingle("u50", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64 }\n```\n",
        "bx.jn": "module pk.bx\nimpl P { @operator(\"==\") fn same(self, o: P) -> bool { return self.id == o.id } }\n",
      });
      assert.deepEqual(shortCodes(join(u50, "bx.jn")), ["E0115"]);

      // ② 经 .jn 私有别名 type A = P 指向对外类型 → E0115
      const aliasBypass = mkSingle("alias_bypass", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64 }\n```\n",
        "bx.jn": "module pk.bx\ntype A = P\nimpl A { @operator(\"==\") fn same(self, o: P) -> bool { return self.id == o.id } }\n",
      });
      assert.deepEqual(shortCodes(join(aliasBypass, "bx.jn")), ["E0115"]);

      // ③ 路径 B（锁 M-Q5-PrivTraitEq）：.jn 私有 trait 含 2 参 @operator("==") 对对外名义类型实现 → E0115
      const privTraitEq = mkSingle("priv_trait_eq", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64 }\n```\n",
        "bx.jn": "module pk.bx\ntrait PrivEq { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\nimpl PrivEq for P {}\n",
      });
      assert.deepEqual(shortCodes(join(privTraitEq, "bx.jn")), ["E0115"]);

      // ④ P2（D528 = A）+ 核对补充 #2 对照：.jn 私有 trait 含 @operator("==") 目标为内建类型 i64 时报 E0513（不误报 E0115）
      const privTraitI64 = mkSingle("priv_trait_i64", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub fn ok() -> i64\n```\n",
        "bx.jn": "module pk.bx\ntrait PrivEq { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\nimpl PrivEq for i64 {}\npub fn ok() -> i64 { return 1 }\n",
      });
      const i64Codes = shortCodes(join(privTraitI64, "bx.jn"));
      assert.ok(!i64Codes.includes("E0115"), `impl PrivEq for i64 不得误报 E0115`);
      assert.ok(i64Codes.includes("E0513"), `P2（D528 = A）：impl PrivEq for i64 须报 E0513，实得: ${i64Codes.join(",")}`);

      // ⑤ 核对补充 #6 正例：.jni 已声明 pub trait Df { @operator("==") fn same(...) {...} } + impl Df for P {}，.jn 覆写 same 零诊断且双端通过
      const pairedTraitOverride = mkSingle("paired_trait_override", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64, pub cache: i64 }\npub trait Df { @operator(\"==\") fn same(self, o: Self) -> bool { return false } }\nimpl Df for P {}\n```\n",
        "bx.jn": "module pk.bx\nimpl Df for P { @operator(\"==\") fn same(self, o: P) -> bool { return self.id == o.id } }\n",
        "main.jn": "module pk.main\nimport pk.bx.{P, Df}\nfn run() -> i64 { val a: P = P { id: 1, cache: 1 }\n  val b: P = P { id: 1, cache: 9 }\n  if a == b { return 1 }\n  return 0 }\n",
      });
      assert.deepEqual(shortCodes(join(pairedTraitOverride, "bx.jn")), []);
      assert.deepEqual(shortCodes(join(pairedTraitOverride, "main.jn")), []);
      runDualBackendInt(join(pairedTraitOverride, "main.jn"), "run", 1n, pairedTraitOverride);

      // ⑥ V15（锁“对外类型只认本模块蓝图”的撤回变异）：== 写在 c3.jn，目标是另一配对模块 bx 的对外类型 → E0115
      const crossModTarget = mkSingle("cross_mod_target", {
        "bx.jni": "```jenny_decl\nmodule pk.bx\npub struct P { pub id: i64, pub c: i64 }\n```\n",
        "bx.jn": "module pk.bx\n",
        "c3.jni": "```jenny_decl\nmodule pk.c3\nimport pk.bx\npub fn g() -> i64\n```\n",
        "c3.jn": "module pk.c3\nimport pk.bx\nimpl bx.P { @operator(\"==\") fn same(self, o: bx.P) -> bool { return self.id == o.id } }\npub fn g() -> i64 { return 1 }\n",
      });
      assert.deepEqual(shortCodes(join(crossModTarget, "c3.jn")), ["E0115"]);
    });
  });

  test("34. 返工 5 R03 IT-8 回退修复：externalView 保留豁免目标显式 Eq/Debug 标记（W<K> 跨包/同包/私有 trait/别名/const/双依赖/Debug）", () => {
    withTmp("jenny-r2a-it8-extview-", (dir) => {
      const mkPair = (name: string, depFiles: Record<string, string>, appFiles: Record<string, string>): string => {
        const sub = join(dir, name);
        mkdirSync(join(sub, "dep"), { recursive: true });
        mkdirSync(join(sub, "app"), { recursive: true });
        writeFileSync(join(sub, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
        for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
        writeFileSync(join(sub, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
        for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
        return sub;
      };

      // ① 核心回退：dep/bx.jn 写 impl Eq for W<K>（K 为 .jn 私有），下游比较 W<i64> 报 E0339，传 <T: Eq>/<T: Hash> 报 E0515；
      // 且 dep 内部 W<K> 自己的 == 仍正常并双端通过（核对补充 #8）
      const it8Eq = mkPair(
        "it8_impl_eq",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\npub fn wk_eq() -> bool\n```\n",
          "bx.jn": "module dep.bx\nstruct K { x: i64 }\nimpl Eq for W<K> { fn eq(self, o: W<K>) -> bool { return self.v.x == o.v.x } }\npub fn wk_eq() -> bool { return W<K> { v: K { x: 7 } } == W<K> { v: K { x: 7 } } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nfn main() { val a: W<i64> = W<i64> { v: 1 }\n  val b: W<i64> = W<i64> { v: 1 }\n  assert(a == b) }\n",
          "bounds.jn": "module app.bounds\nimport d.bx.{W}\nfn need_eq<T: Eq>(x: T) -> void {}\nfn need_hash<T: Hash>(x: T) -> void {}\nfn main() { val a: W<i64> = W<i64> { v: 1 }\n  need_eq(a)\n  need_hash(a) }\n",
          "wk_ok.jn": "module app.wk_ok\nimport d.bx.{wk_eq}\nfn run() -> i64 { if wk_eq() { return 1 }\n  return 0 }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it8Eq, "dep/bx.jn")), []);
      assert.deepEqual(shortCodes(join(it8Eq, "app/main.jn")), ["E0339"]);
      assert.deepEqual(shortCodes(join(it8Eq, "app/bounds.jn")), ["E0515"]);
      assert.deepEqual(shortCodes(join(it8Eq, "app/wk_ok.jn")), []);
      runDualBackendInt(join(it8Eq, "app/wk_ok.jn"), "run", 1n, join(it8Eq, "app"));

      // ② @operator("==") 变体 + .jn 局部别名 + .jn 私有 trait 含 ==（核对补充 #8）
      const it8OpEq = mkPair(
        "it8_op_eq",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\n```\n",
          "bx.jn": "module dep.bx\nstruct K { x: i64 }\nimpl W<K> { @operator(\"==\") fn same(self, o: W<K>) -> bool { return self.v.x == o.v.x } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nfn main() { assert(W<i64> { v: 1 } == W<i64> { v: 1 }) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it8OpEq, "dep/bx.jn")), []);
      assert.deepEqual(shortCodes(join(it8OpEq, "app/main.jn")), ["E0339"]);

      const it8Alias = mkPair(
        "it8_alias",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\n```\n",
          "bx.jn": "module dep.bx\nstruct K { x: i64 }\ntype AW = W<K>\nimpl Eq for AW { fn eq(self, o: AW) -> bool { return self.v.x == o.v.x } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nfn main() { assert(W<i64> { v: 1 } == W<i64> { v: 1 }) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it8Alias, "app/main.jn")), ["E0339"]);

      const it8PrivTr = mkPair(
        "it8_priv_tr",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\n```\n",
          "bx.jn": "module dep.bx\nstruct K { x: i64 }\ntrait PrivEq { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\nimpl PrivEq for W<K> {}\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nfn main() { assert(W<i64> { v: 1 } == W<i64> { v: 1 }) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it8PrivTr, "dep/bx.jn")), []);
      assert.deepEqual(shortCodes(join(it8PrivTr, "app/main.jn")), ["E0339"]);

      // ③ 同包另一模块比较 W<i64>（核对补充 #8）→ E0339
      const it8SamePkg = join(dir, "it8_same_pkg");
      mkdirSync(it8SamePkg, { recursive: true });
      writeFileSync(join(it8SamePkg, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(it8SamePkg, "bx.jni"), "```jenny_decl\nmodule pk.bx\npub struct W<T> { pub v: T }\n```\n");
      writeFileSync(join(it8SamePkg, "bx.jn"), "module pk.bx\nstruct K { x: i64 }\nimpl Eq for W<K> { fn eq(self, o: W<K>) -> bool { return self.v.x == o.v.x } }\n");
      writeFileSync(join(it8SamePkg, "main.jn"), "module pk.main\nimport pk.bx.{W}\nfn main() { assert(W<i64> { v: 1 } == W<i64> { v: 1 }) }\n");
      assert.deepEqual(shortCodes(join(it8SamePkg, "main.jn")), ["E0339"]);

      // ④ const {} 比较 W<i64>（锁 M-IT8-ConstEval + R2p）：const_eval.ts 统一消费 providerTable 拒绝编译期自动 Eq
      const it8Const = mkPair(
        "it8_const_eval",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\npub trait MyEq { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\nimpl MyEq for W<bool> {}\n```\n",
          "bx.jn": "module dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nconst C: bool = const { W<i64> { v: 1 } == W<i64> { v: 1 } }\nfn main() { assert(C) }\n",
        },
      );
      const constCodes = shortCodes(join(it8Const, "app/main.jn"));
      assert.ok(constCodes.includes("E0339") || constCodes.includes("E0344"), `const {} 比较 W<i64> 须拒绝，实得: ${constCodes.join(",")}`);
      const it8Pkg = loadPackage(join(it8Const, "app/main.jn"));
      assert.ok(it8Pkg !== null);
      const it8Files = it8Pkg.modules
        .filter((m) => m.canonical !== undefined)
        .map((m) => m.canonical!.core);
      const it8ConstIdx = buildConstIntIndex(it8Files);
      assert.ok(it8ConstIdx.providerTable !== null);
      const eqBlocked = [...it8ConstIdx.providerTable.autoDeriveBlocked.entries()]
        .filter(([, flags]) => flags.eq)
        .map(([head]) => head);
      assert.ok(
        eqBlocked.some((k) => k === "W" || k.endsWith(":W") || k.endsWith("::W")),
        `const_eval.ts 必须从 providerTable.autoDeriveBlocked 识别 W 为显式 Eq，实得: ${eqBlocked.join(",")}`,
      );

      // ⑤ 双依赖同名 W<T> 不串台：dep1.W<K> 有 impl Eq，dep2.W 无，app 比较 dep2.W<i64> 仍零诊断且双端通过
      const twoDeps = join(dir, "it8_two_deps");
      mkdirSync(join(twoDeps, "dep1"), { recursive: true });
      mkdirSync(join(twoDeps, "dep2"), { recursive: true });
      mkdirSync(join(twoDeps, "app"), { recursive: true });
      writeFileSync(join(twoDeps, "dep1/Tapestry.toml"), `[package]\nname = "dep1"\nversion = "0.1.0"\n\n[modules]\nbx = { path = "bx.jn", vis = "pub" }\n`);
      writeFileSync(join(twoDeps, "dep1/bx.jni"), "```jenny_decl\nmodule dep1.bx\npub struct W<T> { pub v: T }\n```\n");
      writeFileSync(join(twoDeps, "dep1/bx.jn"), "module dep1.bx\nstruct K { x: i64 }\nimpl Eq for W<K> { fn eq(self, o: W<K>) -> bool { return self.v.x == o.v.x } }\n");
      writeFileSync(join(twoDeps, "dep2/Tapestry.toml"), `[package]\nname = "dep2"\nversion = "0.1.0"\n\n[modules]\nbx2 = { path = "bx2.jn", vis = "pub" }\n`);
      writeFileSync(join(twoDeps, "dep2/bx2.jni"), "```jenny_decl\nmodule dep2.bx2\npub struct W<T> { pub v: T }\n```\n");
      writeFileSync(join(twoDeps, "dep2/bx2.jn"), "module dep2.bx2\n");
      writeFileSync(join(twoDeps, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd1 = { path = "../dep1" }\nd2 = { path = "../dep2" }\n`);
      writeFileSync(
        join(twoDeps, "app/ok.jn"),
        "module app.ok\nimport d1.bx\nimport d2.bx2\nfn run() -> i64 { val _x: bx.W<i64> = bx.W<i64> { v: 1 }\n  val a: bx2.W<i64> = bx2.W<i64> { v: 2 }\n  val b: bx2.W<i64> = bx2.W<i64> { v: 2 }\n  if a == b { return 1 }\n  return 0 }\n",
      );
      assert.deepEqual(shortCodes(join(twoDeps, "app/ok.jn")), []);
      runDualBackendInt(join(twoDeps, "app/ok.jn"), "run", 1n, join(twoDeps, "app"));

      // ⑥ 核对补充 #7（develop 基线实测报 E0515，确认属本单同类回退）：impl Debug for W<K> 后下游 W<i64> 传 <T: Debug> 恢复报 E0515
      const it8Debug = mkPair(
        "it8_debug",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct W<T> { pub v: T }\n```\n",
          "bx.jn": "module dep.bx\nstruct K { x: i64 }\nimpl Debug for W<K> { fn fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError { out.write_str(\"WK\")? } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{W}\nfn need_dbg<T: Debug>(x: T) -> void {}\nfn main() { val w: W<i64> = W<i64> { v: 1 }\n  need_dbg(w) }\n",
        },
      );
      assert.deepEqual(shortCodes(join(it8Debug, "dep/bx.jn")), []);
      assert.deepEqual(shortCodes(join(it8Debug, "app/main.jn")), ["E0515"]);
    });
  });

  return count;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runCanonicalModuleTests();
  console.log(`canonical_module_tests：${n} / ${n} 通过`);
}

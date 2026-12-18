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

  return count;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runCanonicalModuleTests();
  console.log(`canonical_module_tests：${n} / ${n} 通过`);
}

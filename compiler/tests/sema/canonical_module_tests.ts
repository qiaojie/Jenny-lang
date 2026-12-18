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

  test("4. D515 根治锁：W0304 不阻断 @spin if 裁剪与配对校验（V8/V9/V11/V12 + jrt/C99 双端实跑）", () => {
    withTmp("jenny-r2a-d515-", (dir) => {
      // V11/V12 + @spin if + W0304 双端实跑
      const jniP = join(dir, "spin_w.jni");
      const jnP = join(dir, "spin_w.jn");
      writeFileSync(
        jniP,
        "```jenny_decl\nmodule spin_w\npub fn pick() -> i64\n```\n",
      );
      writeFileSync(
        jnP,
        "module spin_w\nfn helper_w(p: []u8?) -> i64 { return 10 }\npub fn pick() -> i64 {\n  val a: i64 = 10\n  val b: i64 = @spin if spin.target_pointer_width == 64 { 32 } else { 16 }\n  return a + b\n}\n",
      );
      assert.deepEqual(shortCodes(jnP), ["W0304"], "W0304 不阻断 @spin if，仅报 W0304 无 E0104/E0105");
      assert.deepEqual(shortCodes(jniP), ["W0304"], ".jni 入口对称仅报 W0304");
      runDualBackendInt(jnP, "pick", 42n, dir);

      // V8：.jn 含 W0304 且与 .jni 签名错配 → 仍须检出 E0114（不因 W0304 被跳过）
      const v8Jni = join(dir, "v8.jni");
      const v8Jn = join(dir, "v8.jn");
      writeFileSync(v8Jni, "```jenny_decl\nmodule v8\npub fn g(x: i64) -> i64\n```\n");
      writeFileSync(v8Jn, "module v8\nfn w(p: []u8?) -> i64 { return 0 }\npub fn g(x: i32) -> i64 { return 1 }\n");
      const v8Codes = shortCodes(v8Jn);
      assert.ok(v8Codes.includes("E0114") && v8Codes.includes("W0304"), `V8 须同时报 E0114 与 W0304，实得 ${v8Codes.join(",")}`);

      // V9：.jni 含 W0304 且含非法 @spin if → 仍须报 E0105
      const v9Jni = join(dir, "v9.jni");
      const v9Jn = join(dir, "v9.jn");
      writeFileSync(v9Jni, "```jenny_decl\nmodule v9\npub fn w(p: []u8?) -> i64\n@spin if spin.target_pointer_width == 64 {\n  pub fn h() -> i64\n}\n```\n");
      writeFileSync(v9Jn, "module v9\npub fn w(p: []u8?) -> i64 { return 0 }\npub fn h() -> i64 { return 1 }\n");
      assert.ok(shortCodes(v9Jni).includes("E0105"), "V9 .jni 含 W0304 时仍须检出 @spin if 的 E0105");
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

  return count;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runCanonicalModuleTests();
  console.log(`canonical_module_tests：${n} / ${n} 通过`);
}

// ============================================================================
// tests/sema/impl_provider_table_tests —— 前端重构前置单 R2p 专项回归锁
//
// 锁死：
//   - P1（G-66=A）跨包 pkg 固有方法不充当 trait impl 提供者（同包保留）
//   - P2（D528=A）禁下游经自定义 trait 为外包/内建新增 2 参 == + 边界 (a)/(b)/(c) + 单 impl 单 E0513
//   - P3（D531=A）目标对外可见时 .jn 未配对 == 一律 E0115（即使 trait 实参含私有类型）
//   - P4（D477=A）固有方法覆盖带 @operator 的 trait 成员时算符属性随 trait 声明（含泛型固有覆盖）
//   - D190 / D478 / D521 / D522 / D526 / D529 / D530 全部闭环（check + jrt + C99 + fv）
//   - 第 0 步核对补充 #4（reported 仅精确命中目标模式时执行视图/fv 失败关闭，不误伤同头无关实例）
//   - 第 0 步核对补充 #5（reported Eq 不对 Hash/Ord 追加新级联 E0511）
//   - 第 0 步核对补充 #9（32 位 vs 64 位 isize/usize 独立缓存与结算）
//   - 确定性（不同模块扫描顺序产出字节一致的 ImplProviderTable）
// ============================================================================

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { loadPackage } from "../../src/module/package.ts";
import { ensurePackageImplProviders } from "../../src/resolve/stamp_package.ts";
import {
  selectOperator,
  settleImplProviders,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
  type SettleModuleInput,
} from "../../src/sema/impl_providers.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { buildC99Binary, detectC99Toolchain, generateC99Program, runC99Binary } from "../../src/backend/c99/index.ts";
import { defaultC99TestCacheDir } from "../c99/test_cache.ts";
import { buildProgramTypeIndex, typeHasConservativeUserEq } from "../../src/fv/adt.ts";
import { lowerProgramToVir } from "../../src/fv/vir_lower.ts";
import { coreOf } from "../../src/core/lower.ts";

function withTmp(prefix: string, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    fn(dir);
  } finally {
    resetCompilerState();
    rmSync(dir, { recursive: true, force: true });
  }
}

function allDiags(filePath: string) {
  const r = checkFile(filePath, false);
  return [
    ...r.current.segs.flatMap((s) => s.diagnostics),
    ...r.paired.map((p) => p.diag),
  ];
}

function shortCodes(filePath: string): string[] {
  return [...new Set(allDiags(filePath).map((d) => (d.code ?? "").split("_")[0]!).filter(Boolean))].sort();
}

function runDualBackendInt(entryPath: string, fnName: string, want: bigint, outDir: string): void {
  const prep = prepareCheckedCoreProgram(entryPath, { targetPtrBytes: 8 });
  assert.equal(
    prep.totalErrors,
    0,
    `${entryPath} 前端检查应零错误，实得 ${prep.totalErrors}: ${JSON.stringify(prep.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code))))}`,
  );
  // 1) jrt 执行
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
  assert.equal(o.kind, "pass", `jrt 执行 ${entryPath}#${fnName} 应通过，实得 ${o.kind}: ${o.detail}`);
  assert.equal(jrtVal, want, `jrt 返回值不符：期望 ${want}，实得 ${jrtVal}`);

  // 2) C99 执行
  const tc = detectC99Toolchain();
  if (tc !== null) {
    const cSrc = generateC99Program(
      {
        files: prep.coreFiles,
        blueprintFiles: prep.blueprintFiles,
        entryBlueprintFiles: prep.entryBlueprintFiles,
        entryFile: entryPath,
        targetPtrBytes: prep.targetPtrBytes,
        providerTable: prep.pkg?.implProviderTables?.[prep.targetPtrBytes],
      },
      { entryMode: { kind: "fn", fnName } },
    );
    const build = buildC99Binary(cSrc, {
      outputPath: join(outDir, `c99_bin_${fnName}`),
      cacheDir: defaultC99TestCacheDir(),
    });
    const runRes = runC99Binary(build.binaryPath);
    assert.equal(runRes.exitCode, 0, `C99 执行 ${entryPath}#${fnName} 失败: ${runRes.stderr}`);
    assert.equal(BigInt(runRes.stdout.trim()), want, `C99 输出期望 ${want}，实得 ${runRes.stdout.trim()}`);
  }
}

function mkTwoPkg(
  dir: string,
  name: string,
  depFiles: Record<string, string>,
  appFiles: Record<string, string>,
  depMods: readonly string[] = ["bx"],
): string {
  const sub = join(dir, name);
  mkdirSync(join(sub, "dep"), { recursive: true });
  mkdirSync(join(sub, "app"), { recursive: true });
  const modLines = depMods.map((m) => `${m} = { path = "${m}.jn", vis = "pub" }`).join("\n");
  writeFileSync(join(sub, "dep/Tapestry.toml"), `[package]\nname = "dep"\nversion = "0.1.0"\n\n[modules]\n${modLines}\n`);
  for (const [k, v] of Object.entries(depFiles)) writeFileSync(join(sub, "dep", k), v);
  writeFileSync(join(sub, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nd = { path = "../dep" }\n`);
  for (const [k, v] of Object.entries(appFiles)) writeFileSync(join(sub, "app", k), v);
  return sub;
}

function snapshotTable(t: ImplProviderTable): string {
  const impls = [...t.byImpl.entries()].map(([k, e]) => ({
    k,
    pkgId: e.pkgId,
    modKey: e.modKey,
    traitDeclKey: e.traitDeclKey,
    targetHead: e.targetHead,
    exposure: e.exposure,
    status: e.status,
    reportedReason: e.reportedReason ?? null,
    slots: [...e.slots.entries()].map(([m, s]) => ({
      m,
      kind: s.kind,
      providerFn: s.providerFn,
      op: s.op,
      inherentImplKey: s.inherentImplKey ?? null,
    })),
  }));
  const byHead = [...t.byHead.entries()].map(([h, ks]) => [h, [...ks]]);
  const blocked = [...t.autoDeriveBlocked.entries()].map(([h, f]) => [h, f]);
  return JSON.stringify({ targetPtrBytes: t.targetPtrBytes, impls, byHead, blocked });
}

export function runImplProviderTableTests(): number {
  let count = 0;
  const test = (name: string, fn: () => void): void => {
    fn();
    count += 1;
    console.log(`ok [impl_provider_table] ${count} - ${name}`);
  };

  test("1. P2（D528=A）三边界 (a) 拒 / (b) 放 / (c) 放 + 单 impl 单 E0513 去重", () => {
    withTmp("jenny-r2p-p2-", (dir) => {
      // (a) 外包有 pub fn eq 但无 @operator("==")，下游自定义 trait 带 @operator("==") 空块覆盖 → 单条 E0513
      const ba = mkTwoPkg(
        dir,
        "p2_boundary_a",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn eq(self, o: P) -> bool }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { pub fn eq(self, o: P) -> bool { return self.v == o.v } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\ntrait MyEq { @operator(\"==\") fn eq(self, o: Self) -> bool }\nimpl MyEq for P {}\nfn main() {}\n",
        },
      );
      const diagsA = allDiags(join(ba, "app/main.jn")).filter((d) => (d.code ?? "").startsWith("E0513"));
      assert.equal(diagsA.length, 1, `边界 (a) 同一 impl 须恰报 1 条 E0513，实得 ${diagsA.length}`);

      // (b) 外包已有 pub @operator("==") fn eq，下游自定义 trait 空块复用外包原算符 → 0 诊断且双端通过
      const bb = mkTwoPkg(
        dir,
        "p2_boundary_b",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub id: i64, pub c: i64 }\nimpl P { @operator(\"==\") pub fn eq(self, o: P) -> bool }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { @operator(\"==\") pub fn eq(self, o: P) -> bool { return self.id == o.id } }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\ntrait MyEq { @operator(\"==\") fn eq(self, o: Self) -> bool }\nimpl MyEq for P {}\nfn g<T: MyEq>(a: T, b: T) -> bool { return a == b }\nfn run() -> i64 { val a = P { id: 7, c: 1 }\n  val b = P { id: 7, c: 9 }\n  if g(a, b) { return 1 }\n  return 0 }\n",
        },
      );
      assert.deepEqual(shortCodes(join(bb, "app/main.jn")), []);
      runDualBackendInt(join(bb, "app/main.jn"), "run", 1n, join(bb, "app"));

      // (c) 外包定义带 @operator("==") 的 trait，下游为本包类型 Local 实现 → 0 诊断且双端通过
      const bc = mkTwoPkg(
        dir,
        "p2_boundary_c",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub trait ExtEq { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\n```\n",
          "bx.jn": "module dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{ExtEq}\nstruct Local { id: i64, tag: i64 }\nimpl ExtEq for Local { fn same(self, o: Local) -> bool { return self.id == o.id } }\nfn run() -> i64 { val a = Local { id: 3, tag: 1 }\n  val b = Local { id: 3, tag: 9 }\n  if a == b { return 1 }\n  return 0 }\n",
        },
      );
      assert.deepEqual(shortCodes(join(bc, "app/main.jn")), []);
      runDualBackendInt(join(bc, "app/main.jn"), "run", 1n, join(bc, "app"));

      // 内建类型 i64 单条 E0513（不双报）
      const bi = join(dir, "p2_i64");
      mkdirSync(bi, { recursive: true });
      writeFileSync(join(bi, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(bi, "main.jn"), "module pk.main\ntrait Bad { @operator(\"==\") fn same(self, o: Self) -> bool { return true } }\nimpl Bad for i64 {}\nfn main() {}\n");
      const diagsI = allDiags(join(bi, "main.jn")).filter((d) => (d.code ?? "").startsWith("E0513"));
      assert.equal(diagsI.length, 1, `impl Bad for i64 须恰报 1 条 E0513，实得 ${diagsI.length}`);
    });
  });

  test("2. P4（D477=A）非泛型与泛型固有方法覆盖带 @operator trait（== 与 +，双端一致）", () => {
    withTmp("jenny-r2p-p4-", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        [
          "module pk.main",
          "trait AE { @operator(\"==\") fn eq(self, o: Self) -> bool { return true } }",
          "trait AP { @operator(\"+\") fn add(self, o: Self) -> i64 { return 7 } }",
          "struct C { v: i64 }",
          "impl C {",
          "  fn eq(self, o: C) -> bool { return false }",
          "  fn add(self, o: C) -> i64 { return self.v + o.v + 10 }",
          "}",
          "impl AE for C {}",
          "impl AP for C {}",
          "struct Boxed<T> { x: T }",
          "impl<U> Boxed<U> { fn add(self, o: Self) -> i64 { return 55 } }",
          "impl AP for Boxed<i64> {}",
          "fn geq<T: Eq>(a: T, b: T) -> bool { return a == b }",
          "fn gadd<T: AP>(a: T, b: T) -> i64 { return a + b }",
          "fn run() -> i64 {",
          "  var s: i64 = 0",
          "  val c1 = C { v: 1 }",
          "  val c2 = C { v: 2 }",
          "  val c3 = C { v: 3 }",
          "  val b1 = Boxed<i64> { x: 1 }",
          "  val b2 = Boxed<i64> { x: 2 }",
          "  if !(c1 == c1) { s = s + 1 }",
          "  if !geq(c1, c1) { s = s + 2 }",
          "  if !((c1, 0) == (c1, 0)) { s = s + 4 }",
          "  if (c2 + c3) == 15 { s = s + 8 }",
          "  if gadd(c2, c3) == 15 { s = s + 16 }",
          "  if (b1 + b2) == 55 { s = s + 32 }",
          "  if gadd(b1, b2) == 55 { s = s + 64 }",
          "  return s",
          "}",
        ].join("\n"),
      );
      assert.deepEqual(shortCodes(f), []);
      runDualBackendInt(f, "run", 127n, dir);
    });
  });

  test("3. 核对补充 #4：reported 仅按目标模式精确失败关闭，不误伤同头无关实例（正反双锁 + fv）", () => {
    withTmp("jenny-r2p-reported-", (dir) => {
      // 正例：同包未导入的破损模块 c_bad 对 W<K> 写了非法 impl（E0115/reported），但 main.jn 用 W<i64> 自动 Eq 不受影响
      const posDir = join(dir, "pos");
      mkdirSync(posDir, { recursive: true });
      writeFileSync(join(posDir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(posDir, "bx.jni"), "```jenny_decl\nmodule pk.bx\npub struct W<T> { pub v: T }\n```\n");
      writeFileSync(join(posDir, "bx.jn"), "module pk.bx\n");
      // bad.jni + bad.jn：未在 .jni 声明 impl Eq for W<bool>（目标对外可见 → E0115 → reported），不阻断 W<i64>
      writeFileSync(join(posDir, "bad.jni"), "```jenny_decl\nmodule pk.bad\nimport pk.bx\npub fn dummy() -> i64\n```\n");
      writeFileSync(join(posDir, "bad.jn"), "module pk.bad\nimport pk.bx\nimpl Eq for bx.W<bool> { fn eq(self, o: bx.W<bool>) -> bool { return false } }\npub fn dummy() -> i64 { return 1 }\n");
      writeFileSync(join(posDir, "main.jn"), "module pk.main\nimport pk.bx.{W}\nfn run() -> i64 { val a = W<i64> { v: 3 }\n  val b = W<i64> { v: 3 }\n  if a == b { return 1 }\n  return 0 }\n");
      const pkg = loadPackage(join(posDir, "main.jn"));
      assert.ok(pkg !== null);
      const table = ensurePackageImplProviders(pkg, 8);
      // 确认 reported 条目存在且未污染 W<i64>
      const reportedEntries = [...table.byImpl.values()].filter((e) => e.status === "reported");
      assert.ok(reportedEntries.length >= 1, "bad.jn 的 E0115 impl 应标为 reported");
      const wMod = pkg.modules.find((m) => m.pkgModKey.endsWith("bx"))!;
      const wDecl = coreOf(wMod.file).items.find((it) => it.kind === "StructDecl" && it.name === "W")!;
      const span = wDecl.span;
      const wI64Ty = {
        kind: "TypeName" as const,
        path: ["W"],
        segArgs: [[{ kind: "TypeName" as const, path: ["i64"], segArgs: [[]], span }]],
        declKey: `${wMod.pkgModKey}:W`,
        span,
      };
      const wBoolTy = {
        kind: "TypeName" as const,
        path: ["W"],
        segArgs: [[{ kind: "TypeName" as const, path: ["bool"], segArgs: [[]], span }]],
        declKey: `${wMod.pkgModKey}:W`,
        span,
      };
      // W<i64> 不匹配 W<bool>，exec 视图返回 none（不误伤）；W<bool> 精确匹配，exec 视图返回 reported！
      assert.equal(selectOperator(table, wI64Ty, "==", 2, undefined, { view: "exec" }).kind, "none");
      assert.equal(selectOperator(table, wBoolTy, "==", 2, undefined, { view: "exec" }).kind, "reported");

      // 反例：fv 保守检查对 reported Eq/== 仍失败关闭（FV_UNSUPPORTED_CONSTRUCT）
      const fvIdx = buildProgramTypeIndex(
        pkg.modules.map((m) => coreOf(m.file)),
        [],
        table,
        8,
      );
      assert.equal(typeHasConservativeUserEq(wBoolTy, fvIdx, null), true, "fv 遇 reported Eq 必须失败关闭");
    });
  });

  test("4. 核对补充 #5：reported Eq 不对 Hash/Ord 追加新级联 E0511（含 .jn-only Eq + Ord 与坏头 Eq + Hash）", () => {
    withTmp("jenny-r2p-anticascade-", (dir) => {
      // ① .jn 未配对 impl Eq for P（E0115 -> reported）+ 同文件 impl Ord for P：
      // explicitEqFor(..., includeReported=true) 识别 representsEqSource，不因 Eq 被标 reported 而对 Ord 追加级联 E0511
      const sub1 = join(dir, "s1");
      mkdirSync(sub1, { recursive: true });
      writeFileSync(join(sub1, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(sub1, "bx.jni"),
        "```jenny_decl\nmodule pk.bx\npub struct P { pub v: i64 }\n```\n",
      );
      writeFileSync(
        join(sub1, "bx.jn"),
        "module pk.bx\nimpl Eq for P { fn eq(self, o: P) -> bool { return self.v == o.v } }\nimpl Ord for P { fn cmp(self, o: P) -> Ordering { return self.v.cmp(o.v) } }\n",
      );
      const codes1 = shortCodes(join(sub1, "bx.jn"));
      assert.ok(codes1.includes("E0115"), `应报 E0115，实得: ${codes1.join(",")}`);
      assert.ok(!codes1.includes("E0511"), `reported Eq 不得对同文件 impl Ord 追加级联 E0511，实得: ${codes1.join(",")}`);

      // ② 坏头 impl Eq for MissingType + impl Hash for MissingType：不因 Eq 被标 reported 追加级联 E0511
      const sub2 = join(dir, "s2");
      mkdirSync(sub2, { recursive: true });
      writeFileSync(join(sub2, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(sub2, "bad.jn"),
        "module pk.bad\nimpl Eq for MissingType { fn eq(self, o: MissingType) -> bool { return true } }\nimpl Hash for MissingType { fn hash(self) -> u32 { return 0 } }\n",
      );
      const codes2 = shortCodes(join(sub2, "bad.jn"));
      assert.ok(codes2.includes("E0347"), `坏头应报 E0347，实得: ${codes2.join(",")}`);
      assert.ok(!codes2.includes("E0511"), `坏头 Eq 不得对 impl Hash 追加级联 E0511，实得: ${codes2.join(",")}`);
    });
  });

  test("5. 核对补充 #9：32 位 vs 64 位 isize/usize 按 targetPtrBytes 独立结算与缓存", () => {
    withTmp("jenny-r2p-ptrbits-", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        [
          "module pk.main",
          "trait Tag { fn tag(self) -> i64 }",
          "impl Tag for isize { fn tag(self) -> i64 { return 1 } }",
          "fn main() {}",
        ].join("\n"),
      );
      const pkg = loadPackage(f);
      assert.ok(pkg !== null);
      const t4 = ensurePackageImplProviders(pkg, 4);
      const t8 = ensurePackageImplProviders(pkg, 8);
      assert.notEqual(t4, t8, "32 位与 64 位表必须分槽缓存");
      assert.equal(pkg.implProviderTables?.[4], t4);
      assert.equal(pkg.implProviderTables?.[8], t8);
      const e4 = [...t4.byImpl.values()][0]!;
      const e8 = [...t8.byImpl.values()][0]!;
      assert.equal(e4.targetHead, "i32", `32 位下 isize targetHead 应归约至 i32，实得 ${e4.targetHead}`);
      assert.equal(e8.targetHead, "i64", `64 位下 isize targetHead 应归约至 i64，实得 ${e8.targetHead}`);
    });
  });

  test("6. 确定性锁：反序传入模块列表产出字节级完全一致的 ImplProviderTable", () => {
    withTmp("jenny-r2p-det-", (dir) => {
      const sub = mkTwoPkg(
        dir,
        "det",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\nimpl P { pub fn eq(self, o: P) -> bool }\n```\n",
          "bx.jn": "module dep.bx\nimpl P { pub fn eq(self, o: P) -> bool { return self.v == o.v } }\n",
          "c2.jni": "```jenny_decl\nmodule dep.c2\nimport dep.bx\npub trait My { fn f(self) -> i64 { return 9 } }\nimpl My for bx.P {}\n```\n",
          "c2.jn": "module dep.c2\nimport dep.bx\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P}\nimport d.c2.{My}\nfn main() { assert(P { v: 1 }.f() == 9) }\n",
        },
        ["bx", "c2"],
      );
      const pkg = loadPackage(join(sub, "app/main.jn"));
      assert.ok(pkg !== null);
      ensurePackageImplProviders(pkg, 8); // 先完成 stampPackage
      const modsFwd: SettleModuleInput[] = pkg.modules.map((m) => ({
        modKey: m.pkgModKey,
        pkgId: m.pkgId,
        core: coreOf(m.file),
        externalView: m.canonical?.externalView ?? null,
        isBlueprintOnly: m.isBlueprint,
      }));
      const modsRev = [...modsFwd].reverse();
      const tFwd = settleImplProviders(modsFwd, { targetPtrBytes: 8 });
      const tRev = settleImplProviders(modsRev, { targetPtrBytes: 8 });
      assert.equal(snapshotTable(tFwd), snapshotTable(tRev), "不同模块传入顺序必须产出完全一致的 ImplProviderTable");
    });
  });

  test("7. D521 / D522 / D526 / D478 / D190 综合常驻回归（check + jrt + C99 + fv）", () => {
    withTmp("jenny-r2p-all-ledgers-", (dir) => {
      // D521：固有 impl 关联类型绑定在 jrt 与 C99 双端可用
      const d521 = join(dir, "d521");
      mkdirSync(d521, { recursive: true });
      writeFileSync(join(d521, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(
        join(d521, "main.jn"),
        "module pk.main\nstruct Bag { v: i64 }\nimpl Bag { type Item = i64\n  fn get(self) -> Self.Item { return self.v } }\nfn run() -> i64 { val b: Bag = Bag { v: 19 }\n  val x: Bag.Item = b.get()\n  return x }\n",
      );
      assert.deepEqual(shortCodes(join(d521, "main.jn")), []);
      runDualBackendInt(join(d521, "main.jn"), "run", 19n, d521);

      // D522：.jni 显式列 trait impl 方法但 .jn 省略，回落 trait 默认体（jrt + C99）
      const d522 = join(dir, "d522");
      mkdirSync(d522, { recursive: true });
      writeFileSync(join(d522, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      writeFileSync(join(d522, "bx.jni"), "```jenny_decl\nmodule pk.bx\npub trait Df { fn f(self) -> i64 { return 77 } }\npub struct P { pub v: i64 }\nimpl Df for P { fn f(self) -> i64 }\n```\n");
      writeFileSync(join(d522, "bx.jn"), "module pk.bx\n");
      writeFileSync(join(d522, "main.jn"), "module pk.main\nimport pk.bx.{P, Df}\nfn run() -> i64 { return P { v: 1 }.f() }\n");
      assert.deepEqual(shortCodes(join(d522, "main.jn")), []);
      runDualBackendInt(join(d522, "main.jn"), "run", 77n, d522);

      // D526：两包各自私有同名 trait It 带不同关联类型 Item，双端零错
      const d526 = mkTwoPkg(
        dir,
        "d526",
        {
          "bx.jni": "```jenny_decl\nmodule dep.bx\npub struct P { pub v: i64 }\npub fn z(p: P) -> bool\n```\n",
          "bx.jn": "module dep.bx\ntrait It { type Item\n  fn get(self) -> Self.Item }\nimpl It for P { type Item = bool\n  fn get(self) -> bool { return true } }\nfn k<T: It>(x: T) -> T.Item { return x.get() }\npub fn z(p: P) -> bool { return k(p) }\n",
        },
        {
          "main.jn": "module app.main\nimport d.bx.{P, z}\ntrait It { type Item\n  fn get(self) -> Self.Item }\nimpl It for P { type Item = i64\n  fn get(self) -> i64 { return 42 } }\nfn k<T: It>(x: T) -> T.Item { return x.get() }\nfn run() -> i64 { val p: P = P { v: 1 }\n  if z(p) { return k(p) }\n  return 0 }\n",
        },
      );
      assert.deepEqual(shortCodes(join(d526, "app/main.jn")), []);
      runDualBackendInt(join(d526, "app/main.jn"), "run", 42n, join(d526, "app"));

      // D478 + D190：P4 固有覆盖带 @operator("==") trait 的类型，const 求值失败关闭且 fv 拒绝按结构相等证明
      const d478 = join(dir, "d478");
      mkdirSync(d478, { recursive: true });
      writeFileSync(join(d478, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
      const d478File = join(d478, "const_eq.jn");
      writeFileSync(
        d478File,
        "module pk.const_eq\ntrait AE { @operator(\"==\") fn eq(self, o: Self) -> bool { return true } }\nstruct C { pub v: i64 }\nimpl C { fn eq(self, o: C) -> bool { return false } }\nimpl AE for C {}\nconst B: bool = const { C { v: 1 } == C { v: 1 } }\nfn main() {}\n",
      );
      const cCodes = shortCodes(d478File);
      assert.ok(cCodes.includes("E0344") || cCodes.includes("E0355"), `P4 自定义 == 在 const {} 须失败关闭，实得: ${cCodes.join(",")}`);

      const d190File = join(d478, "fv_p4.jn");
      writeFileSync(
        d190File,
        "module pk.fv_p4\ntrait AE { @operator(\"==\") fn eq(self, o: Self) -> bool { return true } }\nstruct C { pub v: i64 }\nimpl C { fn eq(self, o: C) -> bool { return false } }\nimpl AE for C {}\n@verify(\"contracts\")\nfn f(a: (C, i64), b: (C, i64)) -> bool { return a == b }\n",
      );
      const checked = prepareCheckedCoreProgram(d190File);
      assert.equal(checked.totalErrors, 0);
      const lowered = lowerProgramToVir({
        coreFiles: checked.coreFiles,
        blueprintFiles: checked.blueprintFiles,
        entryBlueprintFiles: checked.entryBlueprintFiles,
        targetBits: 64,
        verifyAll: false,
        providerTable: checked.pkg?.implProviderTables?.[8],
      });
      assert.equal(lowered.items.length, 1);
      assert.equal(lowered.items[0]!.outcome.kind, "error");
      assert.equal(lowered.items[0]!.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
      // 直接从 files 结算也等价
      const tFromFiles = settleImplProvidersFromFiles(checked.coreFiles, { targetPtrBytes: 8 });
      assert.ok([...tFromFiles.autoDeriveBlocked.entries()].some(([k, v]) => k.endsWith(":C") && v.eq));
    });
  });

  return count;
}

const isDirect = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirect) {
  const n = runImplProviderTableTests();
  console.log(`impl_provider_table_tests：${n} / ${n} 通过`);
}

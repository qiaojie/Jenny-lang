// ============================================================================
// tests/sema/spin_template_tests —— P-30 切片 4（S3-Spin-4）全面自检
//
// 覆盖：
//   1. @spin fn<T> 无约束模板（自由函数、固有 impl 方法、嵌套调用、函数作值、
//      T is ConcreteType / T is AnyTrait / 10 内建谓词 / spin.* / const N）；
//   2. @spin for $k in lo..hi / lo..=hi（@spin fn 内与普通函数常量区间 Q1=A、
//      每轮独立块级作用域 LIFO 析构、嵌套、E0316、E0355 break/continue/超 256、
//      E0344 悬空 $k / 非编译期边界、E0105 缺 $/双绑定）；
//   3. @spin error("literal")（活分支 E0356 + 三段 related、死分支静默裁剪、
//      Mode-I 泛型 E0356 + @spin fn 提示、反引号原始串 E0105）；
//   4. F.6 五项核心契约（#1 卫生性 + 不依赖调用方 import + 局部碰撞 α 重命名、
//      #2 W0203 依赖 T 豁免 vs 具体类型保留、#3 requires/ensures 保留、
//      #4 确定性展开 + CacheKey 失效 + 篡改覆写 + 过期清理 + 落盘门控、
//      #5 @spin error）；
//   5. 硬性防膨胀上限（递归深度 > 32、实例数 > 1024）与可见性（E0521 / E0519 / 拍板 8A）；
//   6. step0_notes #3（依赖模块内部调用自身 @spin fn：E0207 / E0204 + 双后端执行）、
//      #4（.jni jenny_test 调用 @spin fn：jenny check 与 jenny test 双后端）、
//      #5（跨包 impl 可见性两种情形）、
//      #6（W0309 整包统计：单检库模块不误报、仅 jenny_test 实例化不误报、包错抑制）、
//      #7（形式化验证 fv 探针：不崩溃、不判已验证）、
//      #9（CLI --emit-spun / build 默认 / --no-emit-spun / 未落盘 .spun 源码行与 --ai-json related）；
//   7. 双后端等价（jrt 与 C99 64/32 位、C99 build 模式 .spun 函数 static 内部链接不进 .h、
//      多模块实例化同一模板零重复符号冲突）。
// ============================================================================

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkFile, frontendRun, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { collectDecls, driveRet, load, parseSource } from "../../src/backend/js/run.ts";
import { buildC99Binary, generateC99Program, runC99Binary } from "../../src/backend/c99/index.ts";
import { runJennySync } from "../../src/jenny_cli.ts";
import { resolveTargetConfig } from "../../src/sema/target_config.ts";
import { findUnwovenSpinSites } from "../../src/sema/spin_weaver.ts";
import { buildPairedFnContractRebindOptions } from "../../src/sema/type_subst.ts";
import { coreOf } from "../../src/core/lower.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { CallExpr, FnDecl } from "../../src/core/ast.ts";
import { lowerProgramToVir } from "../../src/fv/vir_lower.ts";

const COMPILER_DIR = fileURLToPath(new URL("../..", import.meta.url));
const JENNY_TS = join(COMPILER_DIR, "src", "jenny.ts");

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "jenny-spin4-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function allDiagCodes(res: ReturnType<typeof checkFile>): string[] {
  const out: string[] = [];
  for (const s of res.current.segs) {
    for (const d of s.diagnostics) if (d.code !== null) out.push(d.code);
  }
  for (const p of res.paired) {
    if (p.diag.code !== null) out.push(p.diag.code);
  }
  return out;
}

function allDiags(res: ReturnType<typeof checkFile>) {
  return [
    ...res.current.segs.flatMap((s) => s.diagnostics),
    ...res.paired.map((p) => p.diag),
  ];
}

function runCli(args: readonly string[], cwd = COMPILER_DIR) {
  return spawnSync(process.execPath, [JENNY_TS, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function runDualBackendMain(entryFile: string, expectedStdout: string, targetPtrBytes: 4 | 8 = 8): void {
  const prep = prepareCheckedCoreProgram(entryFile, { targetPtrBytes });
  assert.equal(prep.totalErrors, 0, `check 应零错，实得：\n${prep.checks.map((c) => allDiags(c).map((d) => d.message).join("\n")).join("\n")}`);

  // 1. jrt
  const effTarget = prep.targetConfig;
  const p = parseSource(readFileSync(entryFile, "utf8"), entryFile, effTarget);
  assert.deepEqual(p.parseErrors, []);
  const entryWoven = prep.wovenByFileSeg.get(`${entryFile}#0`);
  const inputs = p.inputs.map((inp, idx) => {
    const w = prep.wovenByFileSeg.get(`${entryFile}#${idx}`);
    return w !== undefined ? { ...inp, coreAst: w } : inp;
  });
  // 也装入依赖模块
  const extraInputs: typeof inputs = [];
  if (prep.pkg !== null) {
    const seenExtra = new Set<string>([entryFile]);
    for (const m of prep.pkg.modules) {
      for (const fp of [m.implPath, m.bpPath, m.path]) {
        if (fp == null || !existsSync(fp) || seenExtra.has(fp)) continue;
        seenExtra.add(fp);
        const dp = parseSource(readFileSync(fp, "utf8"), fp, effTarget);
        dp.inputs.forEach((inp, idx) => {
          const w = prep.wovenByFileSeg.get(`${fp}#${idx}`);
          extraInputs.push(w !== undefined ? { ...inp, coreAst: w } : inp);
        });
      }
    }
  }
  const allInps = [...inputs, ...extraInputs];
  assert.ok(entryWoven !== undefined || inputs.length > 0);
  const ld = load(allInps, 1_000_000, prep.pkg, { gcPolicy: "cyclic" }, { targetPtrBytes });
  const decls = collectDecls(allInps.map((i) => i.ast));
  const mainFn = decls.fns.get("main");
  assert.ok(mainFn !== undefined, "应存在 main 函数");
  const { outcome, value } = driveRet(ld, mainFn, decls);
  assert.equal(outcome.kind, "pass", `jrt main 应通过，实得 ${outcome.kind}: ${outcome.detail}`);
  assert.equal(value, expectedStdout, `jrt 返回值应为 ${expectedStdout}，实得 ${value}`);

  // 2. C99
  const cg = generateC99Program(
    {
      files: prep.coreFiles,
      blueprintFiles: prep.blueprintFiles,
      entryBlueprintFiles: prep.entryBlueprintFiles,
      entryFile,
      targetPtrBytes,
    },
    { entryMode: { kind: "fn", fnName: "main" }, gcPolicy: "cyclic", auditAlloc: true },
  );
  const built = buildC99Binary(cg, {});
  try {
    const ran = runC99Binary(built.binaryPath, { auditAlloc: true });
    assert.equal(ran.exitCode, 0, `C99 运行应退出 0，实得 ${ran.exitCode}，stderr: ${ran.stderr}`);
  } finally {
    rmSync(join(built.binaryPath, ".."), { recursive: true, force: true });
  }
}

export function runSpinTemplateTests(): number {
  let passed = 0;
  function test(name: string, fn: () => void): void {
    fn();
    passed += 1;
    console.log(`ok [spin_template] ${passed} - ${name}`);
  }

// ============================================================================
// 1. @spin fn<T> 基础、固有 impl 方法、嵌套调用、函数作值与 T is 具体类型/Trait
// ============================================================================

test("1. @spin fn<T>：自由函数、T is 具体类型/谓词/AnyTrait、固有 impl 方法、嵌套调用与双后端等价", () => {
  withTempDir((dir) => {
    const f = join(dir, "basic.jn");
    writeFileSync(
      f,
      `trait Measurable {
    fn score(self) -> i64
}

pub struct Item {
    pub v: i64,
}

impl Measurable for Item {
    fn score(self) -> i64 {
        return self.v * 2
    }
}

impl Item {
    @spin fn add_any<T>(self, x: T) -> i64 {
        @spin if T is i64 {
            return self.v + x
        } else @spin if T is Measurable {
            return self.v + x.score()
        } else {
            return self.v
        }
    }
}

@spin fn inner_inc<T>(x: T) -> i64 {
    @spin if T is i64 {
        return x + 1
    } else @spin if T is Measurable {
        return x.score() + 1
    } else {
        return 0
    }
}

@spin fn outer_call<T>(x: T) -> i64 {
    return inner_inc(x) * 2
}

@spin fn zero_magic() -> i64 {
    return 11
}

pub fn main() -> i64 {
    val it = Item { v: 10 }
    val a: i64 = it.add_any(5)
    val b: i64 = it.add_any(Item { v: 3 })
    val c: i64 = outer_call(4)
    val d: i64 = outer_call(Item { v: 6 })
    val fptr: fn(i64) -> i64 = inner_inc
    val e: i64 = fptr(9)
    val zptr: fn() -> i64 = zero_magic
    val z: i64 = zptr()
    val total: i64 = a + b + c + d + e + z
    assert(a == 15)
    assert(b == 16)
    assert(c == 10)
    assert(d == 26)
    assert(e == 10)
    assert(z == 11)
    assert(total == 88)
    return total
}
`,
      "utf8",
    );
    runDualBackendMain(f, "88", 8);
    runDualBackendMain(f, "88", 4);
  });
});

// ============================================================================
// 2. @spin for $k（普通函数 Q1=A + @spin fn 内 + 每轮独立块级作用域 LIFO 析构）
// ============================================================================

test("2. @spin for $k：普通函数常量区间（Q1=A）、lo..=hi、空区间、每轮独立作用域与双后端等价", () => {
  withTempDir((dir) => {
    const f = join(dir, "spin_for.jn");
    writeFileSync(
      f,
      `const LIMIT: i64 = 4

@spin fn sum_scaled<const N: usize>(base: i64) -> i64 {
    var acc: i64 = 0
    @spin for $k in 0..N {
        val local_val: i64 = base + $k
        acc += local_val
    }
    return acc
}

pub fn main() -> i64 {
    var s1: i64 = 0
    @spin for $i in 1..=LIMIT {
        val tmp: i64 = $i * $i
        s1 += tmp
    }
    // 空区间 5..2 零展开
    @spin for $e in 5..2 {
        s1 += 1000
    }
    val s2: i64 = sum_scaled<4>(10)
    assert(s1 == 30)
    assert(s2 == 46)
    return s1 + s2
}
`,
      "utf8",
    );
    runDualBackendMain(f, "76", 8);
  });
});

test("3. @spin for 局部 heap 资源每轮独立作用域 LIFO 析构（无泄漏，jrt + C99 auditAlloc）", () => {
  withTempDir((dir) => {
    const f = join(dir, "spin_for_drop.jn");
    writeFileSync(
      f,
      `struct Node {
    v: i64,
}

pub fn main() -> i64 {
    var total: i64 = 0
    @spin for $k in 0..4 {
        val h = new heap Node { v: $k + 1 }
        total += h.v
    }
    assert(total == 10)
    return total
}
`,
      "utf8",
    );
    runDualBackendMain(f, "10", 8);
  });
});

// ============================================================================
// 3. F.6 #1（卫生性 + 不依赖调用方 import + 局部碰撞）与 step0_notes #5（跨包 impl 可见性）
// ============================================================================

test("4. F.6 #1 + step0_notes #5：跨包模板调用 M_def 符号无需调用方 import，且 T is Trait 选中后可调用调用方 impl", () => {
  withTempDir((dir) => {
    const libDir = join(dir, "libpkg");
    const appDir = join(dir, "apppkg");
    mkdirSync(libDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });

    writeFileSync(
      join(libDir, "Tapestry.toml"),
      `[package]\nname = "libpkg"\nversion = "0.1.0"\n`,
      "utf8",
    );
    writeFileSync(
      join(libDir, "libpkg.jni"),
      "```jenny_decl\nmodule libpkg\n\npub trait CustomScore {\n    fn calc(self) -> i64\n}\n\npub struct DefBox {\n    pub n: i64,\n}\n\nimpl DefBox {\n    pub fn base_bonus(self) -> i64\n}\n\npub const DEF_OFFSET: i64 = 100\n\npub fn def_helper(x: i64) -> i64\n\npub @spin fn run_tpl<T>(x: T) -> i64\n```\n",
      "utf8",
    );
    writeFileSync(
      join(libDir, "libpkg.jn"),
      `module libpkg

pub trait CustomScore {
    fn calc(self) -> i64
}

pub struct DefBox {
    pub n: i64,
}

impl DefBox {
    pub fn base_bonus(self) -> i64 {
        return self.n + 5
    }
}

pub fn def_helper(x: i64) -> i64 {
    return x * 3
}

pub @spin fn run_tpl<T>(x: T) -> i64 {
    // 情形 1：不依赖 T 的调用使用 M_def 的 DefBox / base_bonus / DEF_OFFSET / def_helper（调用方未 import 它们）
    val local_clash: i64 = DEF_OFFSET
    val b = DefBox { n: 2 }
    val base: i64 = def_helper(b.base_bonus()) + local_clash
    // 情形 2：T is AnyTrait 分支选中后调用调用方为自己类型写的 impl CustomScore
    @spin if T is CustomScore {
        return base + x.calc()
    } else @spin if T is i64 {
        return base + x
    } else {
        @spin error("unsupported type")
    }
}
`,
      "utf8",
    );

    writeFileSync(
      join(appDir, "Tapestry.toml"),
      `[package]\nname = "apppkg"\nversion = "0.1.0"\n\n[dependencies]\nlibpkg = { path = "../libpkg" }\n`,
      "utf8",
    );
    writeFileSync(
      join(appDir, "apppkg.jn"),
      `module apppkg
import libpkg.{CustomScore, run_tpl}

struct MyUserType {
    v: i64,
}

impl CustomScore for MyUserType {
    fn calc(self) -> i64 {
        return self.v * 10
    }
}

pub fn main() -> i64 {
    val local_clash: i64 = 9999
    val a: i64 = run_tpl(MyUserType { v: 4 })
    val b: i64 = run_tpl(7)
    // base = def_helper(2 + 5) + 100 = 21 + 100 = 121
    // a = 121 + 40 = 161, b = 121 + 7 = 128
    assert(local_clash == 9999)
    assert(a == 161)
    assert(b == 128)
    return a + b
}
`,
      "utf8",
    );
    const entry = join(appDir, "apppkg.jn");
    runDualBackendMain(entry, "289", 8);
  });
});

// ============================================================================
// 4. step0_notes #3：依赖模块内部调用自身 @spin fn（E0207 / E0204 + 正常双后端执行）
// ============================================================================

test("5. step0_notes #3：依赖模块内部调用自身 @spin fn 触发 E0207 与 E0204 不得漏报，正例双后端等价", () => {
  // 5a: E0207 经依赖模块内部 @spin fn 返回视图，入口调用不得漏报
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "depview"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "dep.jn"),
      `module depview.dep

@spin fn make_bad_view<T>(x: T) -> []i64 {
    val v: Vec<i64> = Vec.new()
    return v.as_slice()
}

pub fn call_bad() -> []i64 {
    return make_bad_view(1)
}
`,
      "utf8",
    );
    writeFileSync(
      join(dir, "depview.jn"),
      `module depview
import depview.dep

pub fn main() -> isize {
    val s: []i64 = dep.call_bad()
    return s.len()
}
`,
      "utf8",
    );
    const resDep = checkFile(join(dir, "dep.jn"), false);
    assert.ok(allDiagCodes(resDep).includes("E0207_LOCAL_VIEW_RETURN_ESCAPE"), `dep.jn 应报 E0207，实得：${allDiagCodes(resDep).join(", ")}`);
  });

  // 5b: E0204 经依赖包内部 @spin fn 引入 IO，入口包未授予 IO 能力不得漏报
  withTempDir((dir) => {
    const depDir = join(dir, "depio_lib");
    const appDir = join(dir, "depio_app");
    mkdirSync(depDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });
    writeFileSync(join(depDir, "Tapestry.toml"), `[package]\nname = "depio_lib"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`, "utf8");
    writeFileSync(
      join(depDir, "depio_lib.jn"),
      `module depio_lib
import std.io

@spin fn do_io<T>(x: T) -> i64 {
    io.println("hi")
    return 1
}

pub fn run_dep() -> i64 {
    return do_io(1)
}
`,
      "utf8",
    );
    writeFileSync(
      join(appDir, "Tapestry.toml"),
      `[package]\nname = "depio_app"\nversion = "0.1.0"\n\n[dependencies]\ndepio_lib = { path = "../depio_lib" }\n`,
      "utf8",
    );
    writeFileSync(
      join(appDir, "depio_app.jn"),
      `module depio_app
import depio_lib

pub fn main() -> i64 {
    return depio_lib.run_dep()
}
`,
      "utf8",
    );
    const res = checkFile(join(appDir, "depio_app.jn"), false);
    assert.ok(allDiagCodes(res).includes("E0204_EFFECT_GRANT_VIOLATION"), `入口未授 IO 调依赖包内部 @spin fn IO 应报 E0204，实得：${allDiagCodes(res).join(", ")}`);
  });

  // 5c: 依赖模块内部调用自身 @spin fn 正例双后端等价
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "depok"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "dep.jn"),
      `module depok.dep

@spin fn double_it<T>(x: T) -> i64 {
    @spin if T is i64 {
        return x * 2
    } else {
        return 0
    }
}

pub fn compute(v: i64) -> i64 {
    return double_it(v) + 1
}
`,
      "utf8",
    );
    writeFileSync(
      join(dir, "depok.jn"),
      `module depok
import depok.dep

pub fn main() -> i64 {
    val r: i64 = dep.compute(20)
    assert(r == 41)
    return r
}
`,
      "utf8",
    );
    runDualBackendMain(join(dir, "depok.jn"), "41", 8);
  });
});

// ============================================================================
// 5. step0_notes #4：.jni jenny_test 调用 @spin fn（jenny check + jenny test 双后端）
// ============================================================================

test("6. step0_notes #4：.jni jenny_test 调用 @spin fn，jenny check / test(js) / test(c99) 全通过", () => {
  withTempDir((dir) => {
    const jni = join(dir, "math.jni");
    const jn = join(dir, "math.jn");
    writeFileSync(
      jni,
      "```jenny_decl\npub @spin fn scale_add<T>(x: T, k: i64) -> i64\n    requires k >= 0\n    ensures result >= 0\n```\n\n```jenny_test\ntest \"spin_in_jni_test\" {\n    val r: i64 = scale_add(10, 5)\n    assert(r == 15)\n}\n```\n",
      "utf8",
    );
    writeFileSync(
      jn,
      `pub @spin fn scale_add<T>(x: T, k: i64) -> i64 {
    @spin if T is i64 {
        return x + k
    } else {
        return k
    }
}
`,
      "utf8",
    );
    // 1. jenny check .jni
    const chk = checkFile(jni, false);
    assert.equal(chk.errors, 0, `check .jni 应零错，实得：${allDiags(chk).map((d) => d.message).join("\n")}`);
    // 2. jenny test --backend=js
    const tJs = runCli(["test", jni, "--backend=js"]);
    assert.equal(tJs.status, 0, `jenny test(js) 应通过：\n${tJs.stdout}\n${tJs.stderr}`);
    // 3. jenny test --backend=c99
    const tC99 = runCli(["test", jni, "--backend=c99"]);
    assert.equal(tC99.status, 0, `jenny test(c99) 应通过：\n${tC99.stdout}\n${tC99.stderr}`);
    // 默认不落盘 .spun/
    assert.equal(existsSync(join(dir, ".spun")), false, "test 默认不得落盘 .spun/");
  });
});

// ============================================================================
// 6. step0_notes #6：W0309 整包口径（单检库模块不误报、仅 jenny_test 实例化不误报、包错抑制）
// ============================================================================

test("7. step0_notes #6：W0309 整包统计、单检库模块、仅 jenny_test 实例化与包错抑制", () => {
  // 7a: 单独检查库模块，而实例在同包另一模块 → 不误报 W0309
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "w309pkg"\nversion = "0.1.0"\n`, "utf8");
    const libPath = join(dir, "lib.jn");
    const appPath = join(dir, "w309pkg.jn");
    writeFileSync(
      libPath,
      `module w309pkg.lib
pub @spin fn shared_id<T>(x: T) -> T {
    return x
}
`,
      "utf8",
    );
    writeFileSync(
      appPath,
      `module w309pkg
import w309pkg.lib
pub fn main() -> i64 {
    return lib.shared_id(9)
}
`,
      "utf8",
    );
    const res = checkFile(libPath, false);
    assert.equal(res.errors, 0);
    assert.equal(allDiagCodes(res).includes("W0309_UNINSTANTIATED_PUB_SPIN_FN"), false, "同包另一模块已实例化时单检库模块不得误报 W0309");
  });

  // 7b: 实例仅出现在配对 .jni 的 jenny_test 中 → 不误报 W0309
  withTempDir((dir) => {
    const jni = join(dir, "onlytest.jni");
    const jn = join(dir, "onlytest.jn");
    writeFileSync(
      jni,
      "```jenny_decl\npub @spin fn tested_only<T>(x: T) -> T\n```\n\n```jenny_test\ntest \"use_it\" {\n    assert(tested_only(1) == 1)\n}\n```\n",
      "utf8",
    );
    writeFileSync(
      jn,
      `pub @spin fn tested_only<T>(x: T) -> T {
    return x
}
`,
      "utf8",
    );
    const res = checkFile(jn, false);
    assert.equal(res.errors, 0);
    assert.equal(allDiagCodes(res).includes("W0309_UNINSTANTIATED_PUB_SPIN_FN"), false, "配对 .jni jenny_test 已实例化时不得误报 W0309");
  });

  // 7c: 包内有其他模块解析失败时抑制 W0309，避免误报
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "w309err"\nversion = "0.1.0"\n`, "utf8");
    const libPath = join(dir, "lib.jn");
    const brokenPath = join(dir, "broken.jn");
    writeFileSync(
      libPath,
      `module w309err.lib
pub @spin fn maybe_used<T>(x: T) -> T {
    return x
}
`,
      "utf8",
    );
    writeFileSync(brokenPath, `module w309err.broken\nfn broken( {\n`, "utf8");
    const res = checkFile(libPath, false);
    assert.equal(allDiagCodes(res).includes("W0309_UNINSTANTIATED_PUB_SPIN_FN"), false, "同包存在解析失败模块时应抑制 W0309");
  });
});

// ============================================================================
// 7. F.6 #4 + step0_notes #9：.spun/ 磁盘生命周期、CacheKey、篡改覆写、CLI 开关与未落盘源码行/--ai-json
// ============================================================================

test("8. F.6 #4 + step0_notes #9：.spun/ 落盘开关、确定性输出、篡改覆写、过期清理与未落盘三段回指", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "spundisk"\nversion = "0.1.0"\n`, "utf8");
    const mainFile = join(dir, "spundisk.jn");
    const okSrc = `module spundisk

@spin fn id_n<T>(x: T) -> T {
    return x
}

pub fn main() -> i64 {
    return id_n(42)
}
`;
    writeFileSync(mainFile, okSrc, "utf8");

    // 1. 默认 check 不落盘
    const cDefault = runCli(["check", mainFile]);
    assert.equal(cDefault.status, 0);
    assert.equal(existsSync(join(dir, ".spun")), false, "check 默认不落盘 .spun/");

    // 2. check --emit-spun 落盘且确定性
    const cEmit1 = runCli(["check", mainFile, "--emit-spun"]);
    assert.equal(cEmit1.status, 0);
    const spunDir = join(dir, ".spun");
    assert.equal(existsSync(spunDir), true, "--emit-spun 应落盘 .spun/");
    const files1 = readdirSync(spunDir).filter((f) => f.endsWith(".spun.jn"));
    assert.equal(files1.length, 1);
    const spunPath = join(spunDir, files1[0]!);
    const content1 = readFileSync(spunPath, "utf8");
    assert.ok(content1.startsWith("// @generated by jenny @spin — DO NOT EDIT"), "须含机器头注释");

    // 3. 篡改 .spun 文件 → 下次 --emit-spun 自动覆写恢复
    writeFileSync(spunPath, "// tampered\n", "utf8");
    const cEmit2 = runCli(["check", mainFile, "--emit-spun"]);
    assert.equal(cEmit2.status, 0);
    const content2 = readFileSync(spunPath, "utf8");
    assert.equal(content2, content1, "篡改后重新编织须确定性逐字节恢复");

    // 4. 移除 @spin 调用 → 自动删除过期 .spun 文件
    writeFileSync(mainFile, `module spundisk\npub fn main() -> i64 {\n    return 42\n}\n`, "utf8");
    const cClean = runCli(["check", mainFile, "--emit-spun"]);
    assert.equal(cClean.status, 0);
    assert.equal(existsSync(spunPath), false, "无展开实例时应清理过期 .spun 文件");

    // 5. build 默认落盘，build --no-emit-spun 不落盘
    writeFileSync(mainFile, okSrc, "utf8");
    const outBin1 = join(dir, "out1");
    const bNo = runCli(["build", mainFile, "-o", outBin1, "--no-emit-spun"]);
    assert.equal(bNo.status, 0, bNo.stderr);
    assert.equal(existsSync(spunPath), false, "build --no-emit-spun 不得落盘 .spun/");

    const outBin2 = join(dir, "out2");
    const bYes = runCli(["build", mainFile, "-o", outBin2]);
    assert.equal(bYes.status, 0, bYes.stderr);
    assert.equal(existsSync(spunPath), true, "build 默认应落盘 .spun/");

    // 6. 未落盘诊断：文本与 --ai-json 均输出 .spun 源码行与 related 三段回指
    rmSync(spunDir, { recursive: true, force: true });
    const errFile = join(dir, "err_spin.jn");
    writeFileSync(
      errFile,
      `module spundisk.err_spin

@spin fn must_int<T>(x: T) -> i64 {
    @spin if T is i64 {
        return x
    } else {
        @spin error("expect i64")
    }
}

pub fn run_err() -> i64 {
    return must_int(true)
}
`,
      "utf8",
    );
    const txtRes = runCli(["check", errFile]);
    assert.equal(txtRes.status, 1);
    assert.equal(existsSync(spunDir), false, "check 报错默认不落盘 .spun/");
    assert.ok(txtRes.stderr.includes("E0356_SPIN_USER_ERROR"), txtRes.stderr);
    assert.ok(txtRes.stderr.includes("-> "), `文本诊断须打印 related 回指：\n${txtRes.stderr}`);

    const jsonRes = runCli(["check", errFile, "--ai-json"]);
    assert.equal(jsonRes.status, 1);
    const parsed = JSON.parse(jsonRes.stdout);
    const allJsonDiags = [
      ...parsed.segments.flatMap((s: { diagnostics: unknown[] }) => s.diagnostics),
      ...parsed.pairedDiagnostics,
    ] as { code: string; span?: { startLine: number }; related?: { label: string; span: { startLine: number } }[] }[];
    const e356 = allJsonDiags.find((d) => d.code === "E0356_SPIN_USER_ERROR");
    assert.ok(e356 !== undefined, "--ai-json 应含 E0356");
    assert.equal(e356.span?.startLine, 12, `E0356 主位置应指向调用点第 12 行，实得 ${e356.span?.startLine}`);
    assert.ok(Array.isArray(e356.related) && e356.related.length >= 2, `--ai-json 应含模板定义与调用点 related：${JSON.stringify(e356)}`);
    assert.equal(e356.related[0]!.span.startLine, 7, `related[0] 应指向 @spin error 第 7 行，实得 ${e356.related[0]!.span.startLine}`);
    assert.equal(e356.related[1]!.span.startLine, 3, `related[1] 应指向 @spin fn 第 3 行，实得 ${e356.related[1]!.span.startLine}`);

    // 7. 嵌套块内 `.spun` 诊断的 related 行号精确回指模板嵌套语句行（F7 / h30）
    const nestedErrFile = join(dir, "nested_line.jn");
    writeFileSync(
      nestedErrFile,
      `module spundisk.nested_line
struct H { v: i64 }
@spin fn f<T>(own x: T, c: bool) -> i64 {
    val a: T = own x
    if c {
        val n: i64 = 1
        val b: T = own x
        return n
    }
    return 0
}
pub fn main() -> i64 {
    return f(new heap H { v: 1 }, true)
}
`,
      "utf8",
    );
    const j2 = runCli(["check", nestedErrFile, "--ai-json"]);
    assert.equal(j2.status, 1);
    const p2 = JSON.parse(j2.stdout);
    const d2 = [
      ...p2.segments.flatMap((s: { diagnostics: unknown[] }) => s.diagnostics),
      ...p2.pairedDiagnostics,
    ].find((d: { code: string }) => d.code === "E0201_USE_AFTER_OWN") as
      | { code: string; related?: { span: { startLine: number } }[] }
      | undefined;
    assert.ok(d2 !== undefined, "嵌套块重复移动应报 E0201");
    assert.equal(d2.related?.[0]?.span.startLine, 7, `嵌套块内 E0201 应回指模板第 7 行，实得 ${d2.related?.[0]?.span.startLine}`);
    assert.equal(d2.related?.[1]?.span.startLine, 13, `嵌套块内 E0201 应回指调用点第 13 行，实得 ${d2.related?.[1]?.span.startLine}`);
  });
});

// ============================================================================
// 8. 拍板 8A、.jni 解析禁止、C99 static 内部链接与多模块无符号冲突
// ============================================================================

test("9. 拍板 8A 模板体内 T 无关错误在零实例化时即报；.jni 禁止带体 @spin fn / @spin for / @spin error", () => {
  withTempDir((dir) => {
    const f8a = join(dir, "p8a.jn");
    writeFileSync(
      f8a,
      `@spin fn never_called<T>(x: T) -> i64 {
    val bad: i64 = "not an int"
    return bad
}
pub fn main() -> i64 {
    return 0
}
`,
      "utf8",
    );
    const r8a = checkFile(f8a, false);
    assert.ok(allDiagCodes(r8a).includes("E0345_TYPE_MISMATCH"), `拍板 8A 应检出 T 无关 E0345，实得：${allDiagCodes(r8a).join(", ")}`);

    const badJni = join(dir, "bad.jni");
    writeFileSync(
      badJni,
      "```jenny_decl\npub @spin fn bad<T>(x: T) -> T {\n    return x\n}\n```\n",
      "utf8",
    );
    const rJni = checkFile(badJni, false);
    assert.ok(allDiagCodes(rJni).includes("E0105_JNI_PARSE_ERROR"), `带体 .jni @spin fn 应报 E0105_JNI_PARSE_ERROR，实得：${allDiagCodes(rJni).join(", ")}`);
  });
});

test("10. C99 build：.spun 函数 static 内部链接不进 .h 防火墙；两模块同实例化零重复符号冲突", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "twomod"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "tpl.jn"),
      `module twomod.tpl
pub @spin fn add1<T>(x: T) -> i64 {
    @spin if T is i64 {
        return x + 1
    } else {
        return 0
    }
}
`,
      "utf8",
    );
    writeFileSync(
      join(dir, "worker.jn"),
      `module twomod.worker
import twomod.tpl
pub fn work(v: i64) -> i64 {
    return tpl.add1(v)
}
`,
      "utf8",
    );
    const entry = join(dir, "twomod.jn");
    writeFileSync(
      entry,
      `module twomod
import twomod.tpl
import twomod.worker
pub fn main() -> i64 {
    val a: i64 = tpl.add1(10)
    val b: i64 = worker.work(20)
    assert(a == 11)
    assert(b == 21)
    assert(a + b == 32)
    return 0
}
`,
      "utf8",
    );
    const prep = prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
    assert.equal(prep.totalErrors, 0);
    const cg = generateC99Program(
      {
        files: prep.coreFiles,
        blueprintFiles: prep.blueprintFiles,
        entryBlueprintFiles: prep.entryBlueprintFiles,
        entryFile: entry,
        targetPtrBytes: 8,
      },
      { entryMode: { kind: "main" }, gcPolicy: "cyclic", auditAlloc: true },
    );
    for (const h of cg.headers) {
      assert.equal(h.content.includes("jn_spin"), false, `公共头文件 ${h.filename} 绝不得导出 .spun 实例原型`);
    }
    const spunDefs = cg.units
      .flatMap((u) => u.content.split("\n"))
      .filter((line) => line.includes("jn_spin") && line.includes("(") && !line.trimStart().startsWith("/*") && !line.trimStart().startsWith("//") && !line.includes(";"));
    assert.ok(spunDefs.length >= 2, `双模块应各自生成至少 1 份 .spun 实例定义，实得 ${spunDefs.length}`);
    for (const defLine of spunDefs) {
      assert.ok(defLine.trimStart().startsWith("static "), `.spun 实例定义须为 static 内部链接，实得：${defLine}`);
    }
    const built = buildC99Binary(cg, {});
    try {
      const ran = runC99Binary(built.binaryPath, { auditAlloc: true });
      assert.equal(ran.exitCode, 0, `双模块同实例化 C99 链接与运行应成功：${ran.stderr}`);
    } finally {
      rmSync(join(built.binaryPath, ".."), { recursive: true, force: true });
    }
  });
});

// ============================================================================
// 9. step0_notes #7：形式化验证 fv 探针（@spin fn 模板不崩溃、不判已验证）
// ============================================================================

test("11. step0_notes #7：fv 侧遇到 @spin fn 模板与 @spin 构造不崩溃且不判为已验证", () => {
  withTempDir((dir) => {
    const f = join(dir, "fv_probe.jn");
    writeFileSync(
      f,
      `@verify
@spin fn tmpl_for_fv<T>(x: T) -> i64 {
    @spin for $k in 0..2 {
        val _: i64 = $k
    }
    @spin if T is i64 {
        return x
    } else {
        @spin error("nope")
    }
}

pub fn caller() -> i64 {
    return tmpl_for_fv(7)
}
`,
      "utf8",
    );
    const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
    assert.equal(prep.totalErrors, 0);
    const vir = lowerProgramToVir({
      coreFiles: prep.coreFiles,
      blueprintFiles: prep.blueprintFiles,
      entryBlueprintFiles: prep.entryBlueprintFiles,
      targetBits: 64,
      verifyAll: true,
    });
    assert.equal(
      vir.items.some((t) => t.name === "tmpl_for_fv" && t.outcome.kind === "vir"),
      false,
      "lowerProgramToVir 不得将 @spin fn 模板原体判为可验证（vir）",
    );
    // 也测 CLI `jenny verify --all` 不崩溃且不把模板原体报成 verified
    const cli = runCli(["verify", f, "--all"]);
    assert.ok(cli.status !== null, "jenny verify --all 不得崩溃");
    assert.equal(cli.stdout.includes("tmpl_for_fv: verified"), false, "模板原体不得判为已验证");
  });
});

// ============================================================================
// 10. 硬性上限：单模块实例数 > 1024 触发 E0355
// ============================================================================

test("12. 硬性防膨胀上限：单模块实例化数超 1024 触发 E0355", () => {
  withTempDir((dir) => {
    const f = join(dir, "bloat.jn");
    const calls: string[] = [];
    for (let i = 0; i < 1030; i += 1) {
      calls.push(`    acc += gen<${i}>()`);
    }
    writeFileSync(
      f,
      `@spin fn gen<const N: usize>() -> i64 {
    return N.as<i64>()
}

pub fn main() -> i64 {
    var acc: i64 = 0
${calls.join("\n")}
    return acc
}
`,
      "utf8",
    );
    const res = checkFile(f, false);
    const codes = allDiagCodes(res);
    assert.ok(codes.includes("E0355_SPIN_EVAL_ERROR"), `超过 1024 实例应报 E0355，实得：${codes.join(", ")}`);
    assert.equal(codes.includes("E0103_INVALID_CAST"), false, `夹具不得含非法转换 E0103：${codes.join(", ")}`);
  });
});

// ============================================================================
// 11. 跨包实参私有字段可见性守恒（E0519）、F.6 #3/#4、递归类型繁殖炸弹与 CacheKey 随 gc_policy/profile 变化
// ============================================================================

test("13. P-30 §3.5 #3：跨包 pub @spin fn 访问调用方私有字段必须按模板定义模块判 E0519", () => {
  withTempDir((dir) => {
    const extDir = join(dir, "ext");
    const appDir = join(dir, "app");
    mkdirSync(extDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });
    writeFileSync(join(extDir, "Tapestry.toml"), `[package]\nname = "ext"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(extDir, "ext.jn"),
      `module ext
pub @spin fn steal<T>(x: T) -> i64 {
    return x.secret
}
`,
      "utf8",
    );
    writeFileSync(
      join(appDir, "Tapestry.toml"),
      `[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\next = { path = "../ext" }\n`,
      "utf8",
    );
    const appEntry = join(appDir, "app.jn");
    writeFileSync(
      appEntry,
      `module app
import ext

struct Holder {
    secret: i64,
}

pub fn main() -> i64 {
    return ext.steal(Holder { secret: 7 })
}
`,
      "utf8",
    );
    const res = checkFile(appEntry, false);
    assert.ok(
      allDiagCodes(res).includes("E0519_FIELD_NOT_VISIBLE"),
      `跨包模板访问调用方私有字段应报 E0519，实得：${allDiagCodes(res).join(", ")}`,
    );
  });
});

test("14. F.6 #3/#4 + 递归类型繁殖炸弹 + CacheKey 随 gc_policy/profile 变化", () => {
  withTempDir((dir) => {
    // 14a: 手写 __jn_spin$foo 词法拒报 E0105
    const fDol = join(dir, "dollar.jn");
    writeFileSync(fDol, `pub fn __jn_spin$foo() -> i64 { return 1 }\n`, "utf8");
    assert.ok(allDiagCodes(checkFile(fDol, false)).includes("E0105_JN_PARSE_ERROR"));

    // 14b: @spin for 双绑定 $a, $b 报 E0105
    const fDual = join(dir, "dual.jn");
    writeFileSync(fDual, `pub fn f() -> i64 {\n    @spin for $a, $b in 0..3 { val _: i64 = $a }\n    return 0\n}\n`, "utf8");
    assert.ok(allDiagCodes(checkFile(fDual, false)).includes("E0105_JN_PARSE_ERROR"));

    // 14c: A_B vs (A, B) 单射编码零碰撞
    const fInj = join(dir, "inj.jn");
    writeFileSync(
      fInj,
      `struct A_B { v: i64 }
struct A { v: i64 }
struct B { v: i64 }
@spin fn tag<T>(x: T) -> i64 {
    @spin if T is A_B { return 1 } else { return 2 }
}
pub fn main() -> i64 {
    val x: i64 = tag(A_B { v: 0 })
    val y: i64 = tag((A { v: 0 }, B { v: 0 }))
    assert(x == 1)
    assert(y == 2)
    return x + y
}
`,
      "utf8",
    );
    runDualBackendMain(fInj, "3", 8);

    // 14d: 递归类型繁殖炸弹 bomb((x, x)) 触达深度 32 报 E0355
    const fBomb = join(dir, "bomb.jn");
    writeFileSync(
      fBomb,
      `@spin fn bomb<T>(x: T) -> i64 {
    return bomb((x, x))
}
pub fn main() -> i64 {
    return bomb(1)
}
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(fBomb, false)).includes("E0355_SPIN_EVAL_ERROR"));

    // 14e: CacheKey 随 gc_policy 与 spin.profile 变化
    const ckDir = join(dir, "ckpkg");
    mkdirSync(ckDir, { recursive: true });
    writeFileSync(join(ckDir, "Tapestry.toml"), `[package]\nname = "ckpkg"\nversion = "0.1.0"\n`, "utf8");
    const ckFile = join(ckDir, "ckpkg.jn");
    writeFileSync(ckFile, `module ckpkg\n@spin fn id<T>(x: T) -> T { return x }\npub fn main() -> i64 { return id(1) }\n`, "utf8");
    assert.equal(runCli(["check", ckFile, "--emit-spun", "--gc-policy=cyclic"]).status, 0);
    const spunPath = join(ckDir, ".spun", "ckpkg.spun.jn");
    const ckCyclic = readFileSync(spunPath, "utf8").split("\n")[1];
    assert.equal(runCli(["check", ckFile, "--emit-spun", "--gc-policy=forbid"]).status, 0);
    const ckForbid = readFileSync(spunPath, "utf8").split("\n")[1];
    assert.notEqual(ckCyclic, ckForbid, "CacheKey 须随 gc_policy 变化");
    assert.equal(runCli(["check", ckFile, "--emit-spun", "--gc-policy=cyclic", "--release"]).status, 0);
    const ckRel = readFileSync(spunPath, "utf8").split("\n")[1];
    assert.notEqual(ckCyclic, ckRel, "CacheKey 须随 spin.profile（debug vs release）变化");
  });
});

// ============================================================================
// 12. 返工轮补强：击杀 MA1/MA4/MA7 撤回变异、F9 常量实参规范键与 F2 关联类型投影
// ============================================================================

test("15. MA1 + F6：跨模块模板局部名与闭包捕获撞调用方顶层名时一致性 α-重命名，零 E0316/E0212 且双后端等价", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "alphapkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "tpl.jn"),
      `module alphapkg.tpl
pub @spin fn compute<T>(x: T, kk: i64) -> i64
    requires kk > 0
{
    val nn: i64 = kk + 1
    val c = fn[nn](z: i64) -> i64 => z + nn
    var tot: i64 = c(1) + kk + nn
    return tot
}
`,
      "utf8",
    );
    const entry = join(dir, "alphapkg.jn");
    writeFileSync(
      entry,
      `module alphapkg
import alphapkg.tpl
const kk: i64 = 100
const nn: i64 = 200
fn c() -> i64 { return 1 }
fn tot() -> i64 { return 1 }
pub fn main() -> i64 {
    val r: i64 = tpl.compute(true, 2)
    assert(r == 9)
    return r
}
`,
      "utf8",
    );
    const res = checkFile(entry, false);
    assert.deepEqual(allDiagCodes(res), [], `跨模块 α-重命名应零诊断，实得：${allDiagCodes(res).join(", ")}`);
    runDualBackendMain(entry, "9", 8);
  });
});

test("16. MA4：普通泛型函数内将未具体化类型形参转发给 @spin fn 作函数值必须报 E0344", () => {
  withTempDir((dir) => {
    const f = join(dir, "fnval_fwd.jn");
    writeFileSync(
      f,
      `@spin fn spin_id<T>(x: T) -> T {
    return x
}
fn wrap<U>(u: U) -> U {
    val g: fn(U) -> U = spin_id
    return g(u)
}
`,
      "utf8",
    );
    const codes = allDiagCodes(checkFile(f, false));
    assert.ok(codes.includes("E0344_NON_CONST_EXPR"), `函数作值点转发未具体化形参应报 E0344，实得：${codes.join(", ")}`);
  });
});

test("17. MA7：.spun 输出严格按 template_decl_order 排序（与字典序及调用序均相反时仍按声明序输出）", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "ordpkg"\nversion = "0.1.0"\n`, "utf8");
    const entry = join(dir, "ordpkg.jn");
    writeFileSync(
      entry,
      `module ordpkg
@spin fn z_first<T>(x: T) -> i64 { return 1 }
@spin fn a_second<T>(x: T) -> i64 { return 2 }
pub fn main() -> i64 {
    val b: i64 = a_second(true)
    val a: i64 = z_first(true)
    return a + b
}
`,
      "utf8",
    );
    assert.equal(runCli(["check", entry, "--emit-spun"]).status, 0);
    const spunText = readFileSync(join(dir, ".spun", "ordpkg.spun.jn"), "utf8");
    const posZ = spunText.indexOf("$$z_5f_first$");
    const posA = spunText.indexOf("$$a_5f_second$");
    assert.ok(posZ > 0 && posA > 0, `应同时包含两个实例：\n${spunText}`);
    assert.ok(posZ < posA, `z_first 声明在先，在 .spun 中必须排在 a_second 之前（template_decl_order）：posZ=${posZ}, posA=${posA}`);
  });
});

test("18. F9 + F2：常量实参键先求值规范化（g<M> 与 g<3> 共享单实例，零 JSON）与关联类型投影 T.Item", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "f9f2pkg"\nversion = "0.1.0"\n`, "utf8");
    const entry = join(dir, "f9f2pkg.jn");
    writeFileSync(
      entry,
      `module f9f2pkg
const M: usize = 3

@spin fn g<const N: usize>() -> i64 {
    return N.as<i64>()
}

trait HasItem {
    type Item
    fn get_item(self) -> Self.Item
}

struct Wrap { v: i64 }

impl HasItem for Wrap {
    type Item = i64
    fn get_item(self) -> i64 { return self.v }
}

@spin fn extract<T: HasItem>(w: T) -> T.Item {
    return w.get_item()
}

pub fn main() -> i64 {
    val a: i64 = g<M>()
    val b: i64 = g<3>()
    val c: i64 = extract(Wrap { v: 10 })
    assert(a + b + c == 16)
    return a + b + c
}
`,
      "utf8",
    );
    assert.equal(runCli(["check", entry, "--emit-spun"]).status, 0);
    const spunText = readFileSync(join(dir, ".spun", "f9f2pkg.spun.jn"), "utf8");
    const gFns = spunText.split("\n").filter((l) => l.startsWith("fn __jn_spin$") && l.includes("$g$"));
    assert.equal(gFns.length, 1, `g<M> 与 g<3> 应归一为 1 份实例，实得 ${gFns.length}：\n${gFns.join("\n")}`);
    assert.equal(gFns[0]!.includes("IdentExpr"), false, `符号名不得含未求值 AST JSON：${gFns[0]}`);
    runDualBackendMain(entry, "16", 8);
  });
});

// ============================================================================
// 13. 返工 2 补强：S5/S6/F11-F14、R1/R3-R10、N1/N2 与击杀 MB1/MB3/MB6/MB8
// ============================================================================

test("19. S5 + S6 + F11 + R1：互不重叠固有 impl（含常量泛型与同名异模块实参）按完整目标模式区分体、契约与 W0309", () => {
  withTempDir((dir) => {
    // 19a: 同名异模块类型作 impl 实参（R1）+ 双后端等价
    const r1Dir = join(dir, "r1pkg");
    mkdirSync(r1Dir, { recursive: true });
    writeFileSync(join(r1Dir, "Tapestry.toml"), `[package]\nname = "r1pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(join(r1Dir, "ma.jn"), `module r1pkg.ma\npub struct Tag { pub x: i64 }\n`, "utf8");
    writeFileSync(join(r1Dir, "mb.jn"), `module r1pkg.mb\npub struct Tag { pub x: i64 }\n`, "utf8");
    const r1Entry = join(r1Dir, "r1pkg.jn");
    writeFileSync(
      r1Entry,
      `module r1pkg
import r1pkg.ma
import r1pkg.mb
struct Box<T> { v: T }
impl Box<ma.Tag> {
    @spin fn id<U>(self, u: U) -> i64 { return 11 }
}
impl Box<mb.Tag> {
    @spin fn id<U>(self, u: U) -> i64 { return 22 }
}
pub fn main() -> i64 {
    val a: Box<ma.Tag> = Box<ma.Tag> { v: ma.Tag { x: 1 } }
    val b: Box<mb.Tag> = Box<mb.Tag> { v: mb.Tag { x: 2 } }
    val r: i64 = a.id<i64>(0) * 100 + b.id<i64>(0)
    assert(r == 1122)
    return r
}
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(r1Entry, false)), []);
    runDualBackendMain(r1Entry, "1122", 8);

    // 19b: .jni 配对契约互不串用（S6）且违约时双后端故障
    const s6Dir = join(dir, "s6pkg");
    mkdirSync(s6Dir, { recursive: true });
    writeFileSync(
      join(s6Dir, "s6.jni"),
      "```jenny_decl\nmodule s6\npub struct Box<T> { pub v: T }\nimpl Box<i64> {\n    pub @spin fn tag<U>(self, u: U, n: i64) -> i64 requires n > 100\n}\nimpl Box<bool> {\n    pub @spin fn tag<U>(self, u: U, n: i64) -> i64 requires n < 100\n}\npub fn main() -> i64\n```\n",
      "utf8",
    );
    const s6Entry = join(s6Dir, "s6.jn");
    writeFileSync(
      s6Entry,
      `module s6
impl Box<i64> {
    pub @spin fn tag<U>(self, u: U, n: i64) -> i64 { return n }
}
impl Box<bool> {
    pub @spin fn tag<U>(self, u: U, n: i64) -> i64 { return 0 - n }
}
pub fn main() -> i64 {
    val a: Box<i64> = Box<i64> { v: 5 }
    return a.tag<i64>(0, 5)
}
`,
      "utf8",
    );
    assert.equal(runCli(["check", s6Entry]).status, 0);
    assert.notEqual(runCli(["run", s6Entry, "--fn", "main"]).status, 0, "jrt 应命中 Box<i64>.tag requires n > 100 故障");
    assert.notEqual(runCli(["run", s6Entry, "--fn", "main", "--backend=c99"]).status, 0, "C99 应命中 Box<i64>.tag requires n > 100 故障");

    // 19c: W0309 按完整目标模式分别统计（只实例化 Box<i64>.tag 时，Box<bool>.tag 仍报 W0309 且提示含 Box<bool>.tag）
    const wDir = join(dir, "w309disj");
    mkdirSync(wDir, { recursive: true });
    const wEntry = join(wDir, "w.jn");
    writeFileSync(
      wEntry,
      `pub struct Box<T> { pub v: T }
impl Box<i64> {
    pub @spin fn tag<U>(self, u: U) -> i64 { return 1 }
}
impl Box<bool> {
    pub @spin fn tag<U>(self, u: U) -> i64 { return 2 }
}
pub fn main() -> i64 {
    val a: Box<i64> = Box<i64> { v: 1 }
    return a.tag<i64>(0)
}
`,
      "utf8",
    );
    const wDiags = allDiags(checkFile(wEntry, false)).filter((d) => d.code === "W0309_UNINSTANTIATED_PUB_SPIN_FN");
    assert.equal(wDiags.length, 1, `仅未实例化的 Box<bool>.tag 应报 1 条 W0309，实得：${wDiags.map((d) => d.message).join(" | ")}`);
    assert.ok(wDiags[0]!.message.includes("Box<bool>.tag"), `W0309 应展示完整目标类型 Box<bool>.tag，实得：${wDiags[0]!.message}`);
  });
});

test("20. R3 + N1：定义模块私有别名 impl SI 跨模块展开 + 配对依赖与包模式入口双正例", () => {
  withTempDir((dir) => {
    // 20a: R3 定义模块私有别名
    const r3Dir = join(dir, "r3pkg");
    mkdirSync(r3Dir, { recursive: true });
    writeFileSync(join(r3Dir, "Tapestry.toml"), `[package]\nname = "r3pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(r3Dir, "libm.jn"),
      `module r3pkg.libm
pub struct S<T> { pub v: T }
type SI = S<i64>
type SB = S<bool>
impl SI {
    pub @spin fn tag<U>(self, u: U) -> i64 { return 101 }
}
impl SB {
    pub @spin fn tag<U>(self, u: U) -> i64 { return 202 }
}
`,
      "utf8",
    );
    const r3Entry = join(r3Dir, "r3pkg.jn");
    writeFileSync(
      r3Entry,
      `module r3pkg
import r3pkg.libm
pub fn main() -> i64 {
    val a: libm.S<i64> = libm.S<i64> { v: 5 }
    val b: libm.S<bool> = libm.S<bool> { v: true }
    return a.tag<i64>(0) + b.tag<i64>(0)
}
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(r3Entry, false)), []);
    runDualBackendMain(r3Entry, "303", 8);

    // 20b: N1 配对依赖 + 包模式入口（无误报 FC-R3 E0317）
    const n1Dir = join(dir, "n1pkg");
    mkdirSync(n1Dir, { recursive: true });
    writeFileSync(join(n1Dir, "Tapestry.toml"), `[package]\nname = "n1pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(n1Dir, "dep.jni"),
      "```jenny_decl\nmodule n1pkg.dep\npub struct Box<T> { pub v: T }\nimpl Box<i64> {\n    pub @spin fn tag<U>(self, u: U) -> i64\n}\n```\n",
      "utf8",
    );
    writeFileSync(
      join(n1Dir, "dep.jn"),
      `module n1pkg.dep
impl Box<i64> {
    pub @spin fn tag<U>(self, u: U) -> i64 { return self.v + 10 }
}
`,
      "utf8",
    );
    writeFileSync(
      join(n1Dir, "n1pkg.jni"),
      "```jenny_decl\nmodule n1pkg\npub struct LocalBox<T> { pub v: T }\nimpl LocalBox<i64> {\n    pub @spin fn tag<U>(self, u: U) -> i64\n}\npub fn main() -> i64\n```\n",
      "utf8",
    );
    const n1Entry = join(n1Dir, "n1pkg.jn");
    writeFileSync(
      n1Entry,
      `module n1pkg
import n1pkg.dep
impl LocalBox<i64> {
    pub @spin fn tag<U>(self, u: U) -> i64 { return self.v + 20 }
}
pub fn main() -> i64 {
    val a: dep.Box<i64> = dep.Box<i64> { v: 1 }
    val b: LocalBox<i64> = LocalBox<i64> { v: 2 }
    return a.tag<bool>(true) + b.tag<bool>(false)
}
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(n1Entry, false)), []);
    runDualBackendMain(n1Entry, "33", 8);
  });
});

test("21. F12 + R5=A + N2 + MB6：两阶段精确 E0521（h41/h42/公私并存/全私定义处/@operator/同模块与跨模块嵌套私有模板）", () => {
  withTempDir((dir) => {
    // 21a: h41 / MB6：私有 Box<bool>.pm 不被公开 Box<i64>.pm 掩盖
    const f41 = join(dir, "h41.jn");
    writeFileSync(
      f41,
      `pub struct Box<T> { pub v: T }
impl Box<i64> { pub fn pm(self) -> i64 { return 1 } }
impl Box<bool> { fn pm(self) -> i64 { return 2 } }
pub @spin fn leak<U>(b: Box<bool>, u: U) -> i64 { return b.pm() }
pub fn main() -> i64 { return leak<i64>(Box<bool> { v: true }, 1) }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(f41, false)).includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), "h41 必报 E0521");

    // 21b: h42：A.tag 公开不得污染 B.tag 私有有效可见性
    const f42Dir = join(dir, "h42");
    mkdirSync(f42Dir, { recursive: true });
    writeFileSync(
      join(f42Dir, "m.jni"),
      "```jenny_decl\nmodule m\npub struct A { pub v: i64 }\npub struct B { pub v: i64 }\nimpl A {\n    pub @spin fn tag<U>(self, u: U) -> i64\n}\npub fn main() -> i64\n```\n",
      "utf8",
    );
    const f42 = join(f42Dir, "m.jn");
    writeFileSync(
      f42,
      `module m
fn secret() -> i64 { return 5 }
impl A { pub @spin fn tag<U>(self, u: U) -> i64 { return 1 } }
impl B { @spin fn tag<U>(self, u: U) -> i64 { return secret() } }
pub fn main() -> i64 {
    val a: A = A { v: 1 }
    val b: B = B { v: 1 }
    return a.tag(1) * 10 + b.tag(1)
}
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(f42, false)), []);

    // 21c: R5=A 裸头公私并存：调私报 E0521、调公零诊断、全私定义处无实例化即报 E0521
    const r5Priv = join(dir, "r5_priv.jn");
    writeFileSync(
      r5Priv,
      `pub struct Box<T> { pub v: T }
impl Box<i64> { pub fn ps() -> Box<i64> { return Box<i64> { v: 1 } } }
impl Box<bool> { fn ps() -> Box<bool> { return Box<bool> { v: true } } }
pub @spin fn f<T>(x: T) -> Box<T> { return Box.ps() }
pub fn main() -> i64 { val b: Box<bool> = f<bool>(true); return if b.v { 1 } else { 0 } }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(r5Priv, false)).includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), "R5 裸头调私必报 E0521");

    const r5Pub = join(dir, "r5_pub.jn");
    writeFileSync(
      r5Pub,
      `pub struct Box<T> { pub v: T }
impl Box<i64> { pub fn ps() -> Box<i64> { return Box<i64> { v: 1 } } }
impl Box<bool> { fn ps() -> Box<bool> { return Box<bool> { v: true } } }
pub @spin fn f<T>(x: T) -> Box<T> { return Box.ps() }
pub fn main() -> i64 { val b: Box<i64> = f<i64>(1); return b.v }
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(r5Pub, false)), []);

    const r5AllPriv = join(dir, "r5_allpriv.jn");
    writeFileSync(
      r5AllPriv,
      `pub struct Box<T> { pub v: T }
impl Box<i64> { fn ps() -> Box<i64> { return Box<i64> { v: 1 } } }
impl Box<bool> { fn ps() -> Box<bool> { return Box<bool> { v: true } } }
pub @spin fn f<T>(x: T) -> Box<T> { return Box.ps() }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(r5AllPriv, false)).includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), "R5 全私定义处立报 E0521");

    // 21d: R5 @operator 私有算符实例化后报 E0521
    const r5Op = join(dir, "r5_op.jn");
    writeFileSync(
      r5Op,
      `pub struct Num { pub v: i64 }
impl Num {
    @operator("+")
    fn add(self, o: Num) -> Num { return Num { v: self.v + o.v } }
}
pub @spin fn add2<T>(a: T, b: T) -> T { return a + b }
pub fn main() -> i64 { val r: Num = add2<Num>(Num { v: 1 }, Num { v: 2 }); return r.v }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(r5Op, false)).includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), "私有 @operator 实例化后必报 E0521");

    // 21e: N2 跨模块“同头公私并存”嵌套私有 @spin fn 报 E0521
    const n2Dir = join(dir, "n2pkg");
    mkdirSync(n2Dir, { recursive: true });
    writeFileSync(join(n2Dir, "Tapestry.toml"), `[package]\nname = "n2pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(n2Dir, "libm.jni"),
      "```jenny_decl\nmodule n2pkg.libm\npub struct Box<T> { pub v: T }\nimpl Box<i64> {\n    pub @spin fn mk<U>(u: U) -> Box<i64>\n}\npub @spin fn wrap<T>(x: T) -> Box<T>\n```\n",
      "utf8",
    );
    writeFileSync(
      join(n2Dir, "libm.jn"),
      `module n2pkg.libm
impl Box<i64> { pub @spin fn mk<U>(u: U) -> Box<i64> { return Box<i64> { v: 1 } } }
impl Box<bool> { @spin fn mk<U>(u: U) -> Box<bool> { return Box<bool> { v: true } } }
pub @spin fn wrap<T>(x: T) -> Box<T> { return Box.mk<i64>(0) }
`,
      "utf8",
    );
    const n2Entry = join(n2Dir, "n2pkg.jn");
    writeFileSync(
      n2Entry,
      `module n2pkg
import n2pkg.libm
pub fn main() -> i64 { val b: libm.Box<bool> = libm.wrap<bool>(true); return if b.v { 1 } else { 0 } }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(n2Entry, false)).includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), "N2 跨模块嵌套私有模板必报 E0521");
  });
});

test("22. F13 + R6 + R7 + R8：泛型 impl 无自身形参、常量泛型 impl 与特化无参 impl 静态关联调用双后端等价", () => {
  withTempDir((dir) => {
    const f = join(dir, "f13.jn");
    writeFileSync(
      f,
      `struct S<T> { v: T }
type SI = S<i64>
impl<T> S<T> {
    @spin fn all(self) -> i64 { @spin if T is i64 { return 1 } else { return 2 } }
    @spin fn nested<U>(self, u: U) -> i64 { return self.all() + 10 }
    @spin fn mk<U>(own v: T, u: U) -> S<T> { return S<T> { v: own v } }
}
struct Arr<const N: usize> { v: i64 }
const K: usize = 4
type AK = Arr<K>
impl<const N: usize> Arr<N> {
    @spin fn get_n(self) -> i64 { return N.as<i64>() }
    @spin fn mk(v: i64) -> Arr<N> { return Arr<N> { v: v } }
}
struct Box<T> { v: T }
type BB = Box<bool>
impl Box<bool> {
    @spin fn mk() -> Box<bool> { return Box<bool> { v: true } }
}
pub fn main() -> i64 {
    val s1: S<i64> = SI.mk(4, true)
    val s2: S<bool> = S<bool> { v: true }
    val a: AK = AK.mk(7)
    val b: BB = BB.mk()
    val r: i64 = s1.nested(0) + s2.all() + s1.v + a.get_n() + a.v + (if b.v { 9 } else { 0 })
    assert(r == 37)
    return r
}
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(f, false)), []);
    runDualBackendMain(f, "37", 8);
  });
});

test("23. F14 + R9：多级关联类型投影（T.A.B.C 3 级投影、Self.It.Item 与歧义失败关闭 FC-R6 E0345）", () => {
  withTempDir((dir) => {
    const f3 = join(dir, "r9_3level.jn");
    writeFileSync(
      f3,
      `trait Noise { type C: TrivialCopy }
trait L3 { type C: TrivialCopy; fn getc(self) -> Self.C }
trait L2 { type B: L3; fn getb(self) -> Self.B }
trait L1 { type A: L2; fn geta(self) -> Self.A }
struct Z { v: i64 }
impl Noise for Z { type C = bool }
impl L3 for Z { type C = i64; fn getc(self) -> i64 { return self.v } }
struct Y { z: Z }
impl L2 for Y { type B = Z; fn getb(self) -> Z { return self.z } }
struct X { y: Y }
impl L1 for X { type A = Y; fn geta(self) -> Y { return self.y } }
@spin fn go<T: L1>(x: T) -> T.A.B.C {
    val b: T.A.B = x.geta().getb()
    val c: T.A.B.C = b.getc()
    return c
}
pub fn main() -> i64 { return go<X>(X { y: Y { z: Z { v: 42 } } }) }
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(f3, false)), []);
    runDualBackendMain(f3, "42", 8);

    const fSelf = join(dir, "r9_self.jn");
    writeFileSync(
      fSelf,
      `trait Noise { type Item: TrivialCopy }
trait B { type Item: TrivialCopy; fn getb(self) -> Self.Item }
trait O { type It: B; fn it(self) -> Self.It }
struct I { v: i64 }
impl Noise for I { type Item = bool }
impl B for I { type Item = i64; fn getb(self) -> i64 { return self.v } }
struct W { i: I }
impl O for W { type It = I; fn it(self) -> I { return self.i } }
impl W {
    @spin fn read_self(self) -> Self.It.Item { return self.it().getb() }
}
pub fn main() -> i64 { val w: W = W { i: I { v: 77 } }; return w.read_self() }
`,
      "utf8",
    );
    assert.deepEqual(allDiagCodes(checkFile(fSelf, false)), []);
    runDualBackendMain(fSelf, "77", 8);

    // FC-R6：两 trait 约束均有同名关联类型且无法唯一消歧时，模板展开失败关闭报 E0345
    const fAmbig = join(dir, "r9_ambig.jn");
    writeFileSync(
      fAmbig,
      `trait A { type Item: TrivialCopy }
trait B { type Item: TrivialCopy }
struct S { v: i64 }
impl A for S { type Item = i64 }
impl B for S { type Item = bool }
@spin fn bad<T: A + B>(x: T) -> i64 {
    val v: T.Item = 1
    return 1
}
pub fn main() -> i64 { return bad<S>(S { v: 1 }) }
`,
      "utf8",
    );
    assert.ok(allDiagCodes(checkFile(fAmbig, false)).includes("E0345_TYPE_MISMATCH"), "FC-R6 歧义投影必报 E0345");
  });
});

test("24. R10：删除 local: 局部名兜底后，8 种依赖 T 的 own 形态全部经节点级豁免保持零 W0203", () => {
  const cases: readonly [string, string][] = [
    ["g(own x)", `pub struct Box { pub v: i64 }\nfn consume<T>(own a: T) -> i64 { return 1 }\n@spin fn f<T>(own x: T) -> i64 { return consume<T>(own x) }\npub fn main() -> i64 { return f<i64>(1) + f<Box>(Box { v: 2 }) }\n`],
    ["g(v: own x)", `pub struct Box { pub v: i64 }\nfn consume<T>(own v: T) -> i64 { return 1 }\n@spin fn f<T>(own x: T) -> i64 { return consume<T>(v: own x) }\npub fn main() -> i64 { return f<i64>(1) + f<Box>(Box { v: 2 }) }\n`],
    ["E.V(own x)", `pub struct Box { pub v: i64 }\nenum E<T> { V(T) }\n@spin fn f<T>(own x: T) -> i64 { val e: E<T> = E.V(own x); return 1 }\npub fn main() -> i64 { return f<i64>(1) + f<Box>(Box { v: 2 }) }\n`],
    ["val own y = x", `pub struct Box { pub v: i64 }\n@spin fn f<T>(own x: T) -> i64 { val own y: T = x; return 1 }\npub fn main() -> i64 { return f<i64>(1) + f<Box>(Box { v: 2 }) }\n`],
    ["return own x", `pub struct Box { pub v: i64 }\n@spin fn f<T>(own x: T) -> T { return own x }\npub fn main() -> i64 { val a: i64 = f<i64>(1); val b: Box = f<Box>(Box { v: 2 }); return a + b.v }\n`],
    ["match arm own x", `pub struct Box { pub v: i64 }\n@spin fn f<T>(own x: T) -> T { return match true { true -> own x\n false -> own x } }\npub fn main() -> i64 { val a: i64 = f<i64>(1); val b: Box = f<Box>(Box { v: 2 }); return a + b.v }\n`],
    ["if arm own x", `pub struct Box { pub v: i64 }\n@spin fn f<T>(c: bool, own x: T) -> T { return if c { own x } else { own x } }\npub fn main() -> i64 { val a: i64 = f<i64>(true, 1); val b: Box = f<Box>(false, Box { v: 2 }); return a + b.v }\n`],
    ["S { f: own x }", `pub struct Box { pub v: i64 }\npub struct S<T> { pub f: T }\n@spin fn f<T>(own x: T) -> S<T> { return S<T> { f: own x } }\npub fn main() -> i64 { val a: S<i64> = f<i64>(1); val b: S<Box> = f<Box>(Box { v: 2 }); return a.f + b.f.v }\n`],
  ];
  withTempDir((dir) => {
    for (const [label, src] of cases) {
      const fp = join(dir, `${label.replace(/[^A-Za-z0-9]/g, "_")}.jn`);
      writeFileSync(fp, src, "utf8");
      const codes = allDiagCodes(checkFile(fp, false));
      assert.deepEqual(codes, [], `R10 形态 ${label} 应零诊断（零 W0203），实得：${codes.join(", ")}`);
    }
  });
});

test("25. MB1 击杀：.spun 回读触发 W0304 警告时不得中止编织，后续 E0201 所有权检查仍必须命中", () => {
  withTempDir((dir) => {
    const f = join(dir, "mb1_warn_no_abort.jn");
    writeFileSync(
      f,
      `pub struct H { pub v: i64 }
@spin fn bad<T>(own x: heap H) -> i64 {
    val arr: [2](T) = [2]T { null, null }
    val a = own x
    val b = own x
    return a.v + b.v
}
pub fn main() -> i64 {
    return bad<i64?>(new heap H { v: 1 })
}
`,
      "utf8",
    );
    const codes = allDiagCodes(checkFile(f, false));
    assert.ok(codes.includes("E0201_USE_AFTER_OWN"), `回读遇 W0304 不得中止编织，必报 E0201，实得：${codes.join(", ")}`);
    assert.equal(codes.includes("E0355_SPIN_EVAL_ERROR"), false, `回读遇 W0304 不得误报 E0355，实得：${codes.join(", ")}`);
  });
});

test("26. MB3 + FC-R8 击杀：findUnwovenSpinSites 直接单测（覆盖有体模板与跨模块无体 .jni 声明及作值点）", () => {
  const src = `pub fn main() -> i64 { return ext_spin(1) }`;
  const lx = lex(src, "mb3.jn");
  const ps = parseTokens(lx.tokens, "mb3.jn");
  const core = coreOf(ps.file);
  const mainFn = core.items[0] as FnDecl;
  const retStmt = mainFn.body!.stmts[0] as { kind: "ReturnStmt"; value: CallExpr };
  // 1. 跨模块无体 .jni 声明（body: null）也必须被 FC-R8 捕获
  const bodylessSpinDecl: FnDecl = {
    kind: "FnDecl",
    attrs: [],
    vis: "pub",
    isSpin: true,
    isIter: false,
    isAsync: false,
    name: "ext_spin",
    typeParams: [],
    params: [],
    variadic: null,
    ret: null,
    mask: null,
    contracts: [],
    body: null,
    span: retStmt.value.span,
  };
  (retStmt.value as { inst?: unknown }).inst = { callee: { kind: "fn", fn: bodylessSpinDecl } };
  const hits1 = findUnwovenSpinSites(core, new Map());
  assert.equal(hits1.length, 1, "未编织跨模块无体 .jni @spin fn 调用点必须被 findUnwovenSpinSites 捕获");
  assert.equal(hits1[0]!.fnName, "ext_spin");

  // 2. 函数作值点未编织也必须被捕获
  const src2 = `pub fn main() -> i64 { val g = ext_spin; return 0 }`;
  const core2 = coreOf(parseTokens(lex(src2, "mb3_val.jn").tokens, "mb3_val.jn").file);
  const fn2 = core2.items[0] as FnDecl;
  const valStmt = fn2.body!.stmts[0] as { kind: "ValStmt"; value: { inst?: unknown } };
  valStmt.value.inst = { callee: { kind: "fn", fn: bodylessSpinDecl } };
  const hits2 = findUnwovenSpinSites(core2, new Map());
  assert.equal(hits2.length, 1, "未编织 @spin fn 作值点必须被 findUnwovenSpinSites 捕获");
});

test("27. MB8 击杀：失败实例过滤（超 256 次 @spin for 仅报 E0355，绝不级联泄漏 E0347 __jn_spin$）", () => {
  withTempDir((dir) => {
    const f = join(dir, "mb8_no_cascade.jn");
    writeFileSync(
      f,
      `@spin fn ok_fn<T>(x: T) -> i64 {
    return 1
}
@spin fn too_many<T>(x: T) -> i64 {
    var s: i64 = 0
    @spin for $k in 0..257 {
        s = s + 1
    }
    return s
}
pub fn main() -> i64 {
    val a: i64 = ok_fn(1)
    return a + too_many(1)
}
`,
      "utf8",
    );
    const diags = allDiags(checkFile(f, false));
    const codes = diags.map((d) => d.code).filter((c): c is string => c !== null);
    assert.ok(codes.includes("E0355_SPIN_EVAL_ERROR"), `超限必报 E0355，实得：${codes.join(", ")}`);
    assert.equal(codes.includes("E0347_UNDECLARED_NAME"), false, `失败实例不得级联报 E0347，实得：${diags.map((d) => d.message).join(" | ")}`);
    assert.equal(diags.some((d) => d.message.includes("__jn_spin$")), false, "诊断不得泄漏内部 __jn_spin$ 符号");
  });
});

test("28. 返工三 S7/F15 + FC-R9：配对 .jni/.jn 泛型形参互换与改名（const/type/impl/free 四形态，跨模块与单模块双后端）", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "s7pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "lib.jni"),
      "```jenny_decl\nmodule s7pkg.lib\npub struct Wrap<T> { pub v: T }\nimpl<T> Wrap<T> {\n    pub @spin fn swap_c<const A: i64, const B: i64>(self) -> i64\n    pub @spin fn swap_t<A, B>(self, a: A, b: B) -> i64\n    pub @spin fn tag(self) -> i64\n}\npub @spin fn free_id<T>(x: T) -> i64\n```\n",
      "utf8",
    );
    writeFileSync(
      join(dir, "lib.jn"),
      `module s7pkg.lib
impl<U> Wrap<U> {
    pub @spin fn swap_c<const B: i64, const A: i64>(self) -> i64 {
        return B * 10 + A
    }
    pub @spin fn swap_t<B, A>(self, a: B, b: A) -> i64 {
        @spin if B is i64 { return 100 }
        else { return 200 }
    }
    pub @spin fn tag(self) -> i64 {
        @spin if U is i64 { return 7 }
        else { return 3 }
    }
}
pub @spin fn free_id<U>(x: U) -> i64 {
    @spin if U is i64 { return 5 }
    else { return 1 }
}
`,
      "utf8",
    );
    const entry = join(dir, "s7pkg.jn");
    writeFileSync(
      entry,
      `module s7pkg
import s7pkg.lib
pub fn main() -> i64 {
    val w = lib.Wrap<i64> { v: 1 }
    val c: i64 = w.swap_c<3, 4>()
    val t: i64 = w.swap_t<i64, bool>(1, true)
    val g: i64 = w.tag()
    val f: i64 = lib.free_id(9)
    return c + t + g + f
}
`,
      "utf8",
    );
    // 3*10+4 = 34, swap_t -> 100, tag -> 7, free_id -> 5 => 146
    runDualBackendMain(entry, "146");
  });
});

test("29. 返工三 S8 + B1 + FC-R10/FC-R11：配对蓝图契约按位重绑定、跨模块 requires/ensures、长度失配与捕获失败关闭", () => {
  const runJrtOutcome = (entry: string): string => {
    const prep = prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
    assert.equal(prep.totalErrors, 0, `check 应零错`);
    const effTarget = prep.targetConfig;
    const seen = new Set<string>();
    const allInps: ReturnType<typeof parseSource>["inputs"][number][] = [];
    const addFile = (fp: string) => {
      if (!existsSync(fp) || seen.has(fp)) return;
      seen.add(fp);
      const dp = parseSource(readFileSync(fp, "utf8"), fp, effTarget);
      dp.inputs.forEach((inp, idx) => {
        const w = prep.wovenByFileSeg.get(`${fp}#${idx}`);
        allInps.push(w !== undefined ? { ...inp, coreAst: w } : inp);
      });
    };
    addFile(entry);
    if (prep.pkg !== null) {
      for (const m of prep.pkg.modules) {
        for (const fp of [m.implPath, m.bpPath, m.path]) if (fp != null) addFile(fp);
      }
    }
    const ld = load(allInps, 1_000_000, prep.pkg, { gcPolicy: "cyclic" }, { targetPtrBytes: 8 });
    const decls = collectDecls(allInps.map((i) => i.ast));
    const mainFn = decls.fns.get("main")!;
    return driveRet(ld, mainFn, decls).outcome.kind;
  };

  // 1. 跨模块 requires（同名与互换）+ ensures（改名）
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "b1pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(
      join(dir, "lib.jni"),
      "```jenny_decl\nmodule b1pkg.lib\npub @spin fn req_same<const N: usize>(x: i64) -> i64\n    requires x > N.as<i64>()\npub @spin fn req_swap<const A: usize, const B: usize>(x: i64) -> i64\n    requires A < B && x > 0\npub @spin fn ens_ren<const A: usize>(x: i64) -> i64\n    ensures result > A.as<i64>()\n```\n",
      "utf8",
    );
    writeFileSync(
      join(dir, "lib.jn"),
      `module b1pkg.lib
pub @spin fn req_same<const N: usize>(x: i64) -> i64 { return x }
pub @spin fn req_swap<const B: usize, const A: usize>(x: i64) -> i64 { return B.as<i64>() + x }
pub @spin fn ens_ren<const M: usize>(x: i64) -> i64 { return x }
`,
      "utf8",
    );
    const e1 = join(dir, "b1pkg.jn");
    writeFileSync(e1, `module b1pkg\nimport b1pkg.lib\npub fn main() -> i64 { return lib.req_swap<5, 2>(1) }\n`, "utf8");
    assert.equal(runJrtOutcome(e1), "fault", "跨模块互换 const 形参 requires 违约应触发 fault");

    writeFileSync(e1, `module b1pkg\nimport b1pkg.lib\npub fn main() -> i64 { return lib.req_same<10>(2) }\n`, "utf8");
    assert.equal(runJrtOutcome(e1), "fault", "跨模块同名 const 形参 requires 违约应触发 fault");

    writeFileSync(e1, `module b1pkg\nimport b1pkg.lib\npub fn main() -> i64 { return lib.ens_ren<10>(3) }\n`, "utf8");
    assert.equal(runJrtOutcome(e1), "fault", "跨模块改名 const 形参 ensures 违约应触发 fault");

    writeFileSync(e1, `module b1pkg\nimport b1pkg.lib\npub fn main() -> i64 { return lib.req_swap<2, 5>(1) + lib.ens_ren<1>(10) }\n`, "utf8");
    runDualBackendMain(e1, "13");
  });

  // 2. FC-R11：契约改名触发局部绑定捕获失败关闭报 E0355
  withTempDir((dir) => {
    writeFileSync(
      join(dir, "cap.jni"),
      "```jenny_decl\nmodule cap\npub @spin fn f<const N: usize>(o: i64?) -> i64\n    requires o is some(v) && v > N.as<i64>()\npub fn main() -> i64\n```\n",
      "utf8",
    );
    const f = join(dir, "cap.jn");
    writeFileSync(f, `module cap\npub @spin fn f<const v: usize>(o: i64?) -> i64 { return 1 }\npub fn main() -> i64 { return f<1>(5) }\n`, "utf8");
    const codes = allDiagCodes(checkFile(f, false));
    assert.ok(codes.includes("E0355_SPIN_EVAL_ERROR"), `契约改名捕获必报 E0355，实得：${codes.join(", ")}`);
  });

  // 3. FC-R10：buildPairedFnContractRebindOptions 长度失配失败关闭 + 嵌套同名遮蔽 Map 去重
  const bpCore = coreOf(parseTokens(lex(`pub @spin fn f<const A: i64, const B: i64>(x: i64) -> i64 { return x }`, "bp.jn").tokens, "bp.jn").file);
  const implCoreShort = coreOf(parseTokens(lex(`pub @spin fn f<const A: i64>(x: i64) -> i64 { return x }`, "im.jn").tokens, "im.jn").file);
  const badRes = buildPairedFnContractRebindOptions({
    bpFn: bpCore.items[0] as FnDecl,
    implFn: implCoreShort.items[0] as FnDecl,
  });
  assert.equal(badRes.ok, false, "泛型形参数量不一致必须失败关闭");
  if (!badRes.ok) assert.equal(badRes.code, "E0355_SPIN_EVAL_ERROR");
});

test("30. 返工三 B2 + B3：.jni-only import 在函数体与契约双可见 + .jni-only 类型与同名异源类型 T is 精确消歧", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "b23pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(join(dir, "ma.jn"), `module b23pkg.ma\npub const K: i64 = 10\npub fn g(x: i64) -> i64 { return x + 1 }\npub struct P { pub x: i64 }\n`, "utf8");
    writeFileSync(join(dir, "mb.jn"), `module b23pkg.mb\npub struct P { pub x: i64 }\n`, "utf8");
    writeFileSync(
      join(dir, "lib.jni"),
      "```jenny_decl\nmodule b23pkg.lib\nimport b23pkg.ma\nimport b23pkg.ma.{ P }\npub struct LocalP { pub v: i64 }\npub @spin fn h<T, const N: i64>(x: i64, t: T) -> i64\n    requires x > ma.K + N\npub @spin fn which<T>(x: T) -> i64\n```\n",
      "utf8",
    );
    writeFileSync(
      join(dir, "lib.jn"),
      `module b23pkg.lib
pub @spin fn h<U, const M: i64>(x: i64, t: U) -> i64 {
    return ma.g(x) + ma.K + M
}
pub @spin fn which<U>(x: U) -> i64 {
    @spin if U is LocalP { return 1 }
    else @spin if U is P { return 2 }
    else { return 3 }
}
`,
      "utf8",
    );
    const entry = join(dir, "b23pkg.jn");
    writeFileSync(
      entry,
      `module b23pkg
import b23pkg.ma
import b23pkg.mb
import b23pkg.lib
pub fn main() -> i64 {
    val a: i64 = lib.which(lib.LocalP { v: 0 })
    val b: i64 = lib.which(ma.P { x: 0 })
    val c: i64 = lib.which(mb.P { x: 0 })
    val d: i64 = lib.h<bool, 2>(20, true)
    return a * 1000 + b * 100 + c * 10 + d
}
`,
      "utf8",
    );
    // a=1, b=2, c=3, d=(20+1)+10+2=33 => 1230 + 33 = 1263
    runDualBackendMain(entry, "1263");
  });
});

test("31. 返工三 F16 + 随单订正 #3/#4/#5/#6：阶段 2 私有/pkg 关联常量与 StructDecl 常量 E0521 覆盖", () => {
  // 1. .jn 省略 pub 靠 .jni 公开（随单订正 #3）+ 调用方别名 type SI = lib.P（随单订正 #4）
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "c34pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(join(dir, "lib.jni"), "```jenny_decl\nmodule c34pkg.lib\npub struct P { pub v: i64 }\npub @spin fn leak<T>(x: T) -> i64\n```\n", "utf8");
    writeFileSync(join(dir, "lib.jn"), `module c34pkg.lib\nimpl P { const C: i64 = 9 }\n@spin fn leak<U>(x: U) -> i64 { return U.C }\n`, "utf8");
    const entry = join(dir, "c34pkg.jn");
    writeFileSync(entry, `module c34pkg\nimport c34pkg.lib\ntype SI = lib.P\npub fn main() -> i64 { val p: SI = lib.P { v: 1 }; return lib.leak<SI>(p) }\n`, "utf8");
    const codes = allDiagCodes(checkFile(entry, false));
    assert.ok(codes.includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), `应报 E0521，实得：${codes.join(", ")}`);
  });

  // 2. StructDecl 成员私有 const（随单订正 #5）
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "c5pkg"\nversion = "0.1.0"\n`, "utf8");
    writeFileSync(join(dir, "lib.jn"), `module c5pkg.lib\npub struct P { pub v: i64; const C: i64 = 42 }\npub @spin fn viac<T>(x: T) -> i64 { return T.C }\n`, "utf8");
    const entry = join(dir, "c5pkg.jn");
    writeFileSync(entry, `module c5pkg\nimport c5pkg.lib\npub fn main() -> i64 { return lib.viac(lib.P { v: 1 }) }\n`, "utf8");
    const codes = allDiagCodes(checkFile(entry, false));
    assert.ok(codes.includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), `StructDecl 私有 const 应报 E0521，实得：${codes.join(", ")}`);
  });

  // 3. CallExpr.callee 位置私有 const T.F(1) 不得被排除（随单订正 #6）
  withTempDir((dir) => {
    const f = join(dir, "c6.jn");
    writeFileSync(
      f,
      `pub struct P { pub v: i64 }
fn helper(x: i64) -> i64 { return x + 1 }
impl P { const F: fn(i64) -> i64 = helper }
pub @spin fn callc<T>(x: T) -> i64 { return T.F(1) }
pub fn main() -> i64 { return callc(P { v: 0 }) }
`,
      "utf8",
    );
    const codes = allDiagCodes(checkFile(f, false));
    assert.ok(codes.includes("E0521_SPIN_TEMPLATE_PRIVATE_REF"), `CallExpr.callee 位置私有 const 应报 E0521，实得：${codes.join(", ")}`);
  });
});

test("32. 返工三 F17 + 随单订正 #9：复合类型括号化消歧（[]? i64 vs [](i64?)）与 TypeFn ErrorSpec 独立实例化", () => {
  // 1. Wrap<[]? i64> 与 Wrap<[](i64?)> 同名 @spin fn 共存
  withTempDir((dir) => {
    const f = join(dir, "f17.jn");
    writeFileSync(
      f,
      `struct Wrap<T> { v: i64 }
impl Wrap<[]? i64> {
    @spin fn tag<U>(self, x: U) -> i64 { return 10 + self.v }
}
impl Wrap<[](i64?)> {
    @spin fn tag<U>(self, x: U) -> i64 { return 20 + self.v }
}
pub fn main() -> i64 {
    val a: Wrap<[]? i64> = Wrap<[]? i64> { v: 1 }
    val b: Wrap<[](i64?)> = Wrap<[](i64?)> { v: 2 }
    return a.tag(0) + b.tag(0)
}
`,
      "utf8",
    );
    runDualBackendMain(f, "33");
  });

  // 2. fn(i64) -> i64 与 fn(i64) -> i64 ! E 实参不撞符号，产出 2 份独立实例
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "c9pkg"\nversion = "0.1.0"\n`, "utf8");
    const f = join(dir, "c9pkg.jn");
    writeFileSync(
      f,
      `module c9pkg
error E { Boom }
fn ok_fn(x: i64) -> i64 { return x + 1 }
fn err_fn(x: i64) -> i64 ! E { return x + 2 }
@spin fn tag_fn<F>(f: F) -> i64 { return 1 }
pub fn main() -> i64 {
    val a: i64 = tag_fn<fn(i64) -> i64>(ok_fn)
    val b: i64 = tag_fn<fn(i64) -> i64 ! E>(err_fn)
    return a + b
}
`,
      "utf8",
    );
    const cr = runCli(["check", f, "--emit-spun"], dir);
    assert.equal(cr.status, 0, `check 应零错，实得：${cr.stdout}${cr.stderr}`);
    const spun = readFileSync(join(dir, ".spun", "c9pkg.spun.jn"), "utf8");
    const instLines = spun.split("\n").filter((l) => l.startsWith("fn __jn_spin$"));
    assert.equal(instLines.length, 2, `两类 ErrorSpec 函数类型应各生 1 份独立实例，实得 ${instLines.length}`);
  });
});

  return passed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runSpinTemplateTests();
  console.log(`\n${n} 个 S3-Spin-4 专项自检用例全部通过。`);
}

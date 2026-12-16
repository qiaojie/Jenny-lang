// ============================================================================
// tests/sema/spin_if_tests —— P-30 切片 1（S3-Spin-1）第一类静态/平台 @spin if 全面自检
//
// 覆盖：
//   1. 顶层声明位 TopSpinIf（import 死分支剪枝、const/fn/struct 显露、else @spin if、嵌套）；
//   2. 语句位与表达式位 SpinIfExpr（值位/语句位严格区分、非尾语句在值位块内免 else、
//      多语句值位块作用域隔离、单尾值位直接解包进 const / [N]T 数组长度、控制流壳正交矩阵）；
//   3. 全 AST 表达式承载位（requires/ensures 契约、const/static 初值、trait 默认方法、
//      impl 方法、struct 字段默认与 invariant、闭包体、[N]T 数组长度）+ 零残留断言；
//   4. 全部 9 类局部绑定遮蔽模块级 const → E0344（step0_notes #10）；
//   5. 短路求值跳过 deferred/未定义/除零 + 诊断分流（E0109/E0344/E0345/E0347/E0342/E0105）；
//   6. 配对 .jni/.jn（.jni 禁 @spin if、.jn 顶层 @spin if 满足 .jni 签名并折叠 .jni const）；
//   7. 单源 TargetConfig 与 CLI（全部 6 个 spin.* 覆盖、不支持 triple/host 失败关闭、
//      非 @spin 不受 --target=i686 影响、--build-profile > --release > test > debug、
//      run --profile 不受干扰、--target 与 --target-bits 冲突报错）。
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { astEquivalent, printModule } from "../../src/frontend/ast_printer.ts";
import { checkFile, frontendRun } from "../../src/check_file.ts";
import { loadPackage, reachableModules } from "../../src/module/package.ts";
import { checkModule } from "../../src/sema/check.ts";
import { assertNoUnprunedSpinIf } from "../../src/sema/spin_prune.ts";
import { resolveTargetConfig, type TargetConfigOverrides } from "../../src/sema/target_config.ts";
import { runJennySync } from "../../src/jenny_cli.ts";
import { collectDecls, driveRet, load, parseSource } from "../../src/backend/js/run.ts";

function parseJn(src: string, file = "t.jn") {
  const lx = lex(src, file);
  const pr = parseTokens(lx.tokens, file);
  return {
    ast: pr.file,
    lexDiags: lx.diagnostics,
    parseDiags: pr.diagnostics,
  };
}

function checkCodes(
  src: string,
  targetPtrBytes: 4 | 8 = 8,
  overrides?: TargetConfigOverrides,
  file = "t.jn",
): string[] {
  const { ast, lexDiags, parseDiags } = parseJn(src, file);
  assert.deepEqual(lexDiags, [], `词法应零错误：${lexDiags.map((d) => d.message).join("; ")}`);
  assert.deepEqual(parseDiags, [], `语法应零错误：${parseDiags.map((d) => d.message).join("; ")}`);
  return checkModule(ast, [], null, null, false, undefined, targetPtrBytes, overrides).map((d) => d.code);
}

function runFnRet(src: string, fnName: string, targetPtrBytes: 4 | 8 = 8, overrides?: TargetConfigOverrides): string {
  const target = resolveTargetConfig(targetPtrBytes, overrides, undefined, true);
  const p = parseSource(src, "t.jn", target);
  assert.deepEqual(p.parseErrors, [], p.parseErrors.join("; "));
  const ld = load(p.inputs);
  const decls = collectDecls(p.inputs.map((i) => i.ast));
  const fn = decls.fns.get(fnName);
  assert.ok(fn !== undefined, `未找到函数 ${fnName}`);
  const { outcome, value } = driveRet(ld, fn, decls);
  assert.equal(outcome.kind, "pass", `${fnName} 应通过，实得 ${outcome.kind}: ${outcome.detail}`);
  return value ?? "";
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny-spin1-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function captureCli(argv: readonly string[]): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a: unknown[]) => out.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => err.push(a.map(String).join(" "));
  try {
    const exitCode = runJennySync(argv);
    return { exitCode, stdout: out.join("\n"), stderr: err.join("\n") };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

export function runSpinIfTests(): number {
  let passed = 0;
  const test = (name: string, fn: () => void): void => {
    fn();
    passed += 1;
    console.log(`ok [spin_if] ${passed} - ${name}`);
  };

  // 1. 语法与打印往返（顶层、语句/表达式、else @spin if、pub @spin fn、const fn、const {}）
  test("往返恒等：TopSpinIf / SpinIfExpr / else @spin if / pub @spin fn / const fn / const {}", () => {
    const src = `module demo

pub @spin fn gen<T>(x: T) -> T {
    return x
}

const fn double(x: i64) -> i64 {
    return x + x
}

@spin if spin.target_os == "linux" {
    const TAG: i64 = 1
} else @spin if spin.target_os == "macos" {
    const TAG: i64 = 2
} else {
    const TAG: i64 = 3
}

pub fn f() -> i64 {
    val c: i64 = const {
        1 + 2
    }
    @spin for i in 0..4 {
        val _ = i
    }
    val x: i64 = @spin if spin.target_pointer_width == 64 {
        64
    } else @spin if spin.target_pointer_width == 32 {
        32
    } else {
        0
    }
    return c + x
}
`;
    const p1 = parseJn(src);
    assert.deepEqual(p1.lexDiags, []);
    assert.deepEqual(p1.parseDiags, []);
    // p14a：pub @spin fn 保留可见性 pub
    const spinFn = p1.ast.items.find((it) => it.kind === "SpinFnDecl");
    assert.ok(spinFn !== undefined && spinFn.kind === "SpinFnDecl");
    assert.equal(spinFn.vis, "pub");
    const printed = printModule(p1.ast);
    const p2 = parseJn(printed);
    assert.deepEqual(p2.lexDiags, []);
    assert.deepEqual(p2.parseDiags, []);
    assert.ok(astEquivalent(p1.ast, p2.ast), `往返打印不等价：\n${printed}`);
  });

  // 2. 顶层条件 import 剪枝（死分支导入不存在模块零报错）
  test("顶层 @spin if 在 scanEdges 前裁剪死分支 import nonexistent_win_mod", () => {
    withTempDir((dir) => {
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "spin_imp"\nversion = "0.1.0"\n`,
      );
      writeFileSync(
        join(dir, "linux_impl.jni"),
        "```jenny_decl\nmodule spin_imp.linux_impl\npub fn plat_code() -> i64\n```\n",
      );
      writeFileSync(
        join(dir, "linux_impl.jn"),
        `module spin_imp.linux_impl\npub fn plat_code() -> i64 { return 101 }\n`,
      );
      const mainPath = join(dir, "spin_imp.jn");
      writeFileSync(
        mainPath,
        `module spin_imp
@spin if spin.target_os == "linux" {
    import spin_imp.linux_impl
    fn pick() -> i64 {
        return linux_impl.plat_code()
    }
} else {
    import nonexistent_win_mod
    pub fn pick() -> i64 {
        return nonexistent_win_mod.missing_fn()
    }
}
`,
      );
      const res = checkFile(mainPath, false, undefined, 8, { targetOs: "linux" });
      assert.equal(res.errors, 0, `linux 下死分支 import 不应报错，实得 ${res.errors} 错`);
      // 验证 scanEdges 确实收到了裁剪后活分支的 import 边（若裁剪晚于 scanEdges 则此处必为空）
      const pkgLinux = loadPackage(mainPath, 8, { targetOs: "linux" });
      const reachLinux = reachableModules(pkgLinux).map((m) => m.module);
      assert.ok(
        reachLinux.includes("spin_imp.linux_impl"),
        `linux 下 reachableModules 应包含活分支导入 spin_imp.linux_impl，实得 [${reachLinux.join(", ")}]`,
      );
      // 端到端 jenny run --fn pick --target-os=linux 需通过 reachableModules 装载 linux_impl.jn
      const runLinux = captureCli(["run", mainPath, "--fn", "pick", "--target-os=linux"]);
      assert.equal(runLinux.exitCode, 0, `run --target-os=linux 失败：${runLinux.stdout}\n${runLinux.stderr}`);
      // 切到 windows 时，else 分支 import nonexistent_win_mod 存活并触发未解析模块错误
      const resWin = checkFile(mainPath, false, undefined, 8, { targetOs: "windows" });
      assert.ok(resWin.errors > 0, "windows 下存活的 import nonexistent_win_mod 必须报错");
    });
  });

  // 3. 配对 .jni / .jn：.jn 顶层 @spin if 满足 .jni 蓝图签名 + 折叠 .jni const
  test("配对 .jni/.jn：.jn 顶层 @spin if 满足 .jni 蓝图实现并折叠 .jni 常量", () => {
    withTempDir((dir) => {
      const jniPath = join(dir, "mod_a.jni");
      const jnPath = join(dir, "mod_a.jn");
      writeFileSync(
        jniPath,
        `\`\`\`jenny_decl
pub const USE_FAST: bool = true
pub fn compute(x: i64) -> i64
\`\`\`
`,
      );
      writeFileSync(
        jnPath,
        `@spin if USE_FAST {
    pub fn compute(x: i64) -> i64 {
        return x * 2
    }
} else {
    pub fn compute(x: i64) -> i64 {
        return x + 1
    }
}
`,
      );
      const r1 = checkFile(jnPath, false, undefined, 8, { targetOs: "linux" });
      assert.equal(r1.errors, 0, `配对 .jn 检查应 0 错，实得 ${r1.errors}`);
      const r2 = checkFile(jniPath, false, undefined, 8, { targetOs: "linux" });
      assert.equal(r2.errors, 0, `配对 .jni 检查应 0 错，实得 ${r2.errors}`);
    });
  });

  // 4. 全 AST 表达式承载位（契约 requires/ensures、const/static 初值、trait 默认方法、impl 方法、struct 默认与 invariant、闭包、[N]T 长度）
  test("全 AST 表达式承载位（契约 / const / static / trait 默认方法 / impl / struct / 闭包 / [N]T 长度）全部裁剪零残留", () => {
    const src = `
const LIM: i64 = @spin if spin.target_pointer_width == 64 { 8 } else { 4 }
const BASE: i64 = @spin if spin.profile == "release" { 100 } else { 10 }

struct Buf {
    arr: [@spin if spin.target_pointer_width == 64 { 4 } else { 2 }]i64
    tag: i64 = @spin if spin.target_endian == "little" { 1 } else { 2 }
    invariant self.tag > (@spin if spin.target_pointer_width == 64 { 0 } else { -1 })
}

trait Scorer {
    fn base_score(self) -> i64 {
        return @spin if spin.target_os == "linux" { 7 } else { 3 }
    }
}

impl Scorer for Buf {}

impl Buf {
    fn read_tag(self) -> i64
        requires self.tag >= (@spin if spin.target_pointer_width == 64 { 1 } else { 0 })
        ensures result >= (@spin if spin.target_pointer_width == 64 { 1 } else { 0 })
    {
        val f = fn(k: i64) -> i64 {
            return k + (@spin if spin.target_arch == "x86_64" { 10 } else { 20 })
        }
        return f(self.tag)
    }
}

pub fn run_all() -> i64 {
    val b = Buf { arr: [4]i64 { 1, 2, 3, 4 }, tag: 1 }
    return b.read_tag() + b.base_score() + LIM + BASE
}
`;
    const overrides: TargetConfigOverrides = {
      targetOs: "linux",
      targetArch: "x86_64",
      targetEndian: "little",
      buildProfile: "debug",
    };
    assert.deepEqual(checkCodes(src, 8, overrides), []);
    assert.equal(runFnRet(src, "run_all", 8, overrides), "36");
    // static 初值位置同样会被裁剪零残留（验证非 E0704 的零残留）
    const staticParsed = parseJn(`static S: i64 = @spin if spin.profile == "release" { 100 } else { 10 }`);
    const staticCodes = checkModule(staticParsed.ast, [], null, null, false, undefined, 8, overrides).map((d) => d.code);
    assert.deepEqual(staticCodes, ["E0704_CROSS_DOMAIN_SEND"]);
  });

  // 5. 零残留断言单元测试
  test("assertNoUnprunedSpinIf 对残留 SpinIfDecl 与 SpinExpr(if) 抛含位置内部错误", () => {
    const topParsed = parseJn(`@spin if true { const X: i64 = 1 }`);
    assert.throws(() => assertNoUnprunedSpinIf(topParsed.ast), /SpinIfDecl.*t\.jn:1:1/);
    const exprParsed = parseJn(`fn f() -> i64 { return @spin if true { 1 } else { 2 } }`);
    assert.throws(() => assertNoUnprunedSpinIf(exprParsed.ast), /SpinExpr.*t\.jn:1:/);
  });

  // 6. 全部 9 类局部绑定遮蔽模块 const → 必报 E0344（step0_notes #10）
  const shadowCases: readonly (readonly [string, string])[] = [
    [
      "1. FnDecl.params",
      `const FLAG: bool = true
pub fn f(FLAG: bool) -> i64 {
    return @spin if FLAG { 1 } else { 2 }
}`,
    ],
    [
      "2. ValStmt (模式绑定含元组)",
      `const FLAG: bool = true
pub fn f() -> i64 {
    val (FLAG, _) = (false, 1)
    return @spin if FLAG { 1 } else { 2 }
}`,
    ],
    [
      "3. VarStmt",
      `const FLAG: bool = true
pub fn f() -> i64 {
    var FLAG: bool = false
    return @spin if FLAG { 1 } else { 2 }
}`,
    ],
    [
      "4. MatchArm.pattern",
      `const FLAG: bool = true
pub fn f(x: bool?) -> i64 {
    return match x {
        some(FLAG) -> @spin if FLAG { 1 } else { 2 }
        null -> 0
    }
}`,
    ],
    [
      "5. IfExpr is 模式绑定",
      `const FLAG: bool = true
pub fn f(x: bool?) -> i64 {
    if x is some(FLAG) {
        return @spin if FLAG { 1 } else { 2 }
    }
    return 0
}`,
    ],
    [
      "6. GuardStmt is 模式绑定",
      `const FLAG: bool = true
pub fn f(x: bool?) -> i64 {
    guard x is some(FLAG) else {
        return 0
    }
    return @spin if FLAG { 1 } else { 2 }
}`,
    ],
    [
      "7. ForStmt 绑定（item / second / itemPattern）",
      `const FLAG: bool = true
pub fn f() -> i64 {
    var acc: i64 = 0
    for FLAG in 0..2 {
        acc += @spin if FLAG { 1 } else { 2 }
    }
    return acc
}`,
    ],
    [
      "8. CatchExpr.binder",
      `const FLAG: bool = true
error E { Fail }
fn may_fail() -> i64 ! E { raise E.Fail }
pub fn f() -> i64 {
    return may_fail() catch FLAG {
        @spin if FLAG { 1 } else { 2 }
    }
}`,
    ],
    [
      "9. ClosureExpr.params 与 captures",
      `const FLAG: bool = true
pub fn f() -> i64 {
    val g = fn(FLAG: bool) -> i64 {
        return @spin if FLAG { 1 } else { 2 }
    }
    return g(false)
}`,
    ],
    [
      "10. WhileStmt is 模式绑定",
      `const FLAG: bool = true
enum OptB { SomeB(bool), NoneB }
pub fn f(e: OptB) -> i64 {
    while e is OptB.SomeB(FLAG) {
        return @spin if FLAG { 1 } else { 2 }
    }
    return 0
}`,
    ],
    [
      "11. AnnotatedStmt 包裹的 ValStmt/VarStmt",
      `const FLAG: bool = true
pub fn f() -> i64 {
    @safe("probe") val FLAG: bool = false
    return @spin if FLAG { 1 } else { 2 }
}`,
    ],
  ];

  for (const [label, src] of shadowCases) {
    test(`局部遮蔽模块 const → E0344：${label}`, () => {
      const codes = checkCodes(src);
      assert.ok(
        codes.includes("E0344_NON_CONST_EXPR"),
        `${label} 应触发 E0344_NON_CONST_EXPR，实得：[${codes.join(", ")}]`,
      );
    });
  }

  test("局部遮蔽模块 const → E0344：9b. ClosureExpr.captures", () => {
    const src = `const FLAG: bool = true
pub fn f(x: bool) -> i64 {
    val g = fn[copy FLAG = x]() -> i64 {
        return @spin if FLAG { 1 } else { 2 }
    }
    return g()
}`;
    const codes = checkCodes(src);
    assert.ok(codes.includes("E0344_NON_CONST_EXPR"), `实得：[${codes.join(", ")}]`);
  });

  test("局部绑定无同名 const 亦精确报 E0344（非 E0347）：while-is 与 AnnotatedStmt val/var", () => {
    const whileIsSrc = `enum E { A(bool), B }
pub fn f(e: E) -> i64 {
    while e is E.A(v) {
        @spin if v {
            return 1
        }
        return 2
    }
    return 0
}`;
    const whileCodes = checkCodes(whileIsSrc);
    assert.ok(whileCodes.includes("E0344_NON_CONST_EXPR"), `while-is 应报 E0344，实得：[${whileCodes.join(", ")}]`);
    assert.ok(!whileCodes.includes("E0347_UNDECLARED_NAME"), `while-is 不得误报 E0347，实得：[${whileCodes.join(", ")}]`);

    const annotValSrc = `pub fn f() -> i64 {
    @safe("probe") val k: bool = false
    @spin if k {
        return 1
    }
    return 0
}`;
    const annotValCodes = checkCodes(annotValSrc);
    assert.ok(annotValCodes.includes("E0344_NON_CONST_EXPR"), `AnnotatedStmt val 应报 E0344，实得：[${annotValCodes.join(", ")}]`);
    assert.ok(!annotValCodes.includes("E0347_UNDECLARED_NAME"), `AnnotatedStmt val 不得误报 E0347，实得：[${annotValCodes.join(", ")}]`);

    const annotVarSrc = `pub fn f() -> i64 {
    @safe("probe") var m: bool = false
    @spin if m {
        return 1
    }
    return 0
}`;
    const annotVarCodes = checkCodes(annotVarSrc);
    assert.ok(annotVarCodes.includes("E0344_NON_CONST_EXPR"), `AnnotatedStmt var 应报 E0344，实得：[${annotVarCodes.join(", ")}]`);
    assert.ok(!annotVarCodes.includes("E0347_UNDECLARED_NAME"), `AnnotatedStmt var 不得误报 E0347，实得：[${annotVarCodes.join(", ")}]`);
  });

  // 7. 控制流壳正交核查（G2 ④：if / match / catch / ?? + 非尾免 else + 多语句隔离 + 期望类型下推）
  test("控制流壳正交矩阵：值位 if/match/catch/?? + 非尾语句免 else + 多语句作用域隔离 + 字面量定型下推", () => {
    const src = `
error E { Boom }
fn ok_fn() -> u8 ! E { return 5 }

pub fn matrix(flag: bool, opt: u8?) -> u8 {
    var side: u8 = 0
    val a: u8 = if flag {
        @spin if spin.target_pointer_width == 64 {
            val inner: u8 = 10
            side += inner
        }
        @spin if spin.target_pointer_width == 64 {
            val inner: u8 = 20
            inner
        } else {
            1
        }
    } else {
        @spin if spin.target_pointer_width == 32 {
            side += 99
        }
        2
    }
    val b: u8 = match flag {
        true -> {
            @spin if spin.target_os == "linux" {
                side += 1
            }
            @spin if spin.target_os == "linux" { 3 } else { 4 }
        }
        false -> 5
    }
    val c: u8 = ok_fn() catch _ {
        @spin if spin.target_os == "linux" { 6 } else { 7 }
    }
    val d: u8 = opt ?? (@spin if spin.target_os == "linux" { 8 } else { 9 })
    return a + b + c + d + side
}

pub fn check_matrix() -> u8 {
    return matrix(true, null)
}
`;
    const overrides: TargetConfigOverrides = { targetOs: "linux" };
    assert.deepEqual(checkCodes(src, 8, overrides), []);
    // a=20, side=10+1=11, b=3, c=5, d=8 => 47
    assert.equal(runFnRet(src, "check_matrix", 8, overrides), "47");
  });

  // 8. 精确诊断分流（E0109 / E0344 / E0345 / E0347 / E0342）与短路跳过
  test("诊断分流：循环 const → E0342，未声明名 → E0347，除零/溢出 → E0344，跨模块导入常量 → E0109，短路跳过除零与 deferred", () => {
    // E0342 循环 const
    const cyc = checkCodes(`
const A: bool = B
const B: bool = A
pub fn f() -> i64 { return @spin if A { 1 } else { 2 } }
`);
    assert.ok(cyc.includes("E0342_CYCLIC_TYPE_OR_CONST"), `循环 const 应报 E0342，实得 ${cyc}`);

    // E0347 纯未声明名
    const und = checkCodes(`pub fn f() -> i64 { return @spin if NO_SUCH_CONST { 1 } else { 2 } }`);
    assert.ok(und.includes("E0347_UNDECLARED_NAME"), `未声明名应报 E0347，实得 ${und}`);

    // E0344 除零
    const div0 = checkCodes(`pub fn f() -> i64 { return @spin if (1 / 0 == 0) { 1 } else { 2 } }`);
    assert.ok(div0.includes("E0344_NON_CONST_EXPR"), `除零应报 E0344，实得 ${div0}`);

    // E0344 调用非 const 运行期函数
    const rtCall = checkCodes(`
fn helper() -> bool { return true }
pub fn f() -> i64 { return @spin if helper() { 1 } else { 2 } }
`);
    assert.ok(rtCall.includes("E0344_NON_CONST_EXPR"), `非 const 函数调用应报 E0344，实得 ${rtCall}`);

    // E0109 跨模块导入常量
    const xmod = checkCodes(`
import dep.cfg.{ENABLE}
pub fn f() -> i64 { return @spin if ENABLE { 1 } else { 2 } }
`);
    assert.ok(xmod.includes("E0109_DEFERRED_FEATURE_NOT_IN_MVP"), `跨模块导入常量应报 E0109，实得 ${xmod}`);

    // 短路跳过除零与 deferred + 死分支跳过 deferred E0109
    const sc = checkCodes(`
pub fn f() -> i64 {
    val a: i64 = @spin if false && (1 / 0 == 0) && spin.feature("simd") {
        const { 999 }
    } else {
        42
    }
    val b: i64 = @spin if true || (sizeof<i64>() == 8) {
        1
    } else {
        0
    }
    return a + b
}
`);
    assert.deepEqual(sc, [], `短路与死分支 deferred 应零报错，实得 ${sc}`);
    assert.equal(runFnRet(`
pub fn f() -> i64 {
    val a: i64 = @spin if false && (1 / 0 == 0) && spin.feature("simd") {
        const { 999 }
    } else {
        42
    }
    return a
}
`, "f"), "42");
  });

  // 9. 单源 TargetConfig（G-65 闭环）：x86/arm/freebsd 进封闭集合且推 32/64 位；不支持的 triple（mips / solaris）对非 @spin 不报错，对 @spin if 失败关闭报 E0344
  test("G-65 封闭集合（x86/arm/freebsd）自动推导与未知 triple（mips/solaris）失败关闭报 E0344", () => {
    const plainSrc = `pub fn f() -> usize { return sizeof<usize>() }`;
    assert.deepEqual(checkCodes(plainSrc, 8, { targetTriple: "mips-unknown-linux-gnu" }), []);
    assert.deepEqual(checkCodes(plainSrc, 8, { targetTriple: "x86_64-unknown-solaris" }), []);

    const x86Src = `pub fn f() -> i64 { return @spin if spin.target_arch == "x86" && spin.target_pointer_width == 32 && spin.target_os == "windows" { 32 } else { 0 } }`;
    assert.deepEqual(checkCodes(x86Src, 8, { targetTriple: "i686-pc-windows-msvc" }), []);
    assert.equal(runFnRet(x86Src, "f", 8, { targetTriple: "i686-pc-windows-msvc" }), "32");

    const armSrc = `pub fn f() -> i64 { return @spin if spin.target_arch == "arm" && spin.target_pointer_width == 32 && spin.target_os == "linux" { 32 } else { 0 } }`;
    assert.deepEqual(checkCodes(armSrc, 8, { targetTriple: "armv7-unknown-linux-gnueabihf" }), []);
    assert.equal(runFnRet(armSrc, "f", 8, { targetTriple: "armv7-unknown-linux-gnueabihf" }), "32");

    const fbsdSrc = `pub fn f() -> i64 { return @spin if spin.target_os == "freebsd" && spin.target_arch == "x86_64" && spin.target_pointer_width == 64 { 64 } else { 0 } }`;
    assert.deepEqual(checkCodes(fbsdSrc, 8, { targetTriple: "x86_64-unknown-freebsd" }), []);
    assert.equal(runFnRet(fbsdSrc, "f", 8, { targetTriple: "x86_64-unknown-freebsd" }), "64");

    const archSpin = `pub fn f() -> i64 { return @spin if spin.target_arch == "x86_64" { 1 } else { 2 } }`;
    assert.ok(
      checkCodes(archSpin, 8, { targetTriple: "mips-unknown-linux-gnu" }).includes("E0344_NON_CONST_EXPR"),
      "mips 不得静默映射，求值 spin.target_arch 必须报 E0344",
    );

    const osSpin = `pub fn f() -> i64 { return @spin if spin.target_os == "linux" { 1 } else { 2 } }`;
    assert.ok(
      checkCodes(osSpin, 8, { targetTriple: "x86_64-unknown-solaris" }).includes("E0344_NON_CONST_EXPR"),
      "solaris 不得静默映射，求值 spin.target_os 必须报 E0344",
    );

    // wasm32-wasi 自动推导 32-bit 指针宽度，与 sizeof<usize>() 单源一致
    const wasmSrc = `
pub fn ptr_bits() -> i64 {
    return @spin if spin.target_pointer_width == 32 && spin.target_os == "wasi" && spin.target_arch == "wasm32" {
        32
    } else {
        64
    }
}
`;
    assert.deepEqual(checkCodes(wasmSrc, 8, { targetTriple: "wasm32-unknown-wasi" }), []);
    assert.equal(runFnRet(wasmSrc, "ptr_bits", 8, { targetTriple: "wasm32-unknown-wasi" }), "32");
  });

  // 10. gc_policy 单一真值源：Tapestry.toml [build].gc_policy 与 CLI --gc-policy 优先级，forbid 下裁剪 gc T 零报错
  test("spin.gc_policy 单一真值源：Tapestry.toml [build] 与 CLI --gc-policy 优先级 + forbid 下裁剪 gc 分支零 E0520", () => {
    withTempDir((dir) => {
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "spin_gc"\nversion = "0.1.0"\n\n[build]\ngc_policy = "forbid"\n`,
      );
      const mainPath = join(dir, "spin_gc.jn");
      writeFileSync(
        mainPath,
        `module spin_gc
struct Boxed { v: i64 }
fn mode_code() -> i64 {
    @spin if spin.gc_policy == "forbid" {
        val h: heap Boxed = new heap Boxed { v: 10 }
        return h.v
    } else {
        val g: gc Boxed = new gc Boxed { v: 20 }
        return g.v
    }
}
`,
      );
      // 根包 forbid：选 heap 分支，不触碰 gc 分支，零 E0520
      const rForbid = checkFile(mainPath, false);
      assert.equal(rForbid.errors, 0, `forbid 下应剪掉 gc 分支零报错，实得 ${rForbid.errors}`);
      // CLI --gc-policy=cyclic 覆写根包 forbid：选 gc 分支，同样零报错
      const rCyclic = checkFile(mainPath, false, { gcPolicy: "cyclic" });
      assert.equal(rCyclic.errors, 0, `CLI cyclic 覆写应零报错，实得 ${rCyclic.errors}`);
    });
  });

  // 11. CLI 优先级（--build-profile > --release > test > debug）、--target/--target-bits 冲突、run --profile 不受影响
  test("CLI：--build-profile > --release > jenny test 默认 test > debug；冲突拒绝；run --profile 保持 JrtProfiler", () => {
    withTempDir((dir) => {
      const jniPath = join(dir, "prof.jni");
      const jnPath = join(dir, "prof.jn");
      writeFileSync(
        jniPath,
        `\`\`\`jenny_decl
pub fn prof_id() -> i64
\`\`\`
\`\`\`jenny_test
prof_id() => 3
\`\`\`
`,
      );
      writeFileSync(
        jnPath,
        `pub fn prof_id() -> i64 {
    @spin if spin.profile == "test" {
        return 1
    } else @spin if spin.profile == "release" {
        return 2
    } else {
        return 3
    }
}
`,
      );

      // 冲突拒绝：--target=wasm32-wasi + --target-bits=64
      const conflict = captureCli(["check", jnPath, "--target=wasm32-wasi", "--target-bits=64"]);
      assert.equal(conflict.exitCode, 1);
      assert.ok(conflict.stderr.includes("参数冲突"), conflict.stderr);

      // run --profile 仍走 JrtProfiler，不与 --build-profile 冲突
      const profRun = captureCli(["run", jniPath, "--profile", "--json"]);
      assert.equal(profRun.exitCode, 0, profRun.stderr || profRun.stdout);
      const parsedProf = JSON.parse(profRun.stdout) as { outcomes: { profile?: unknown }[] };
      assert.ok(parsedProf.outcomes.some((o) => o.profile !== undefined), "run --profile 必须保留 JrtProfiler 输出");

      // test 默认 spin.profile == "test" -> 返回 1；加 --release -> 2；加 --release --build-profile=debug -> 3
      const checkVal = (extraArgs: string[], expected: number, subcmd: "run" | "test") => {
        const jnOnly = join(dir, `p_${expected}_${subcmd}.jn`);
        writeFileSync(
          jnOnly,
          `pub fn check_p() -> i64 {
    val v: i64 = @spin if spin.profile == "test" { 1 } else @spin if spin.profile == "release" { 2 } else { 3 }
    return v
}
`,
        );
        const jniOnly = join(dir, `p_${expected}_${subcmd}.jni`);
        writeFileSync(
          jniOnly,
          `\`\`\`jenny_decl
pub fn check_p() -> i64
\`\`\`
\`\`\`jenny_test
check_p() => ${expected}
\`\`\`
`,
        );
        const r = captureCli([subcmd, jniOnly, ...extraArgs]);
        assert.equal(r.exitCode, 0, `${subcmd} ${extraArgs.join(" ")} 期望 ${expected}：\n${r.stdout}\n${r.stderr}`);
      };
      checkVal([], 3, "run");
      checkVal(["--release"], 2, "run");
      checkVal(["--release", "--build-profile=debug"], 3, "run");
      checkVal([], 1, "test");
      checkVal(["--release"], 2, "test");
      checkVal(["--release", "--build-profile=debug"], 3, "test");
    });
  });

  // 12. frontendRun 校验 target_os / target_arch / target_endian 显式覆盖
  test("frontendRun：显式覆盖全部 6 个 spin.* 属性宿主无关", () => {
    withTempDir((dir) => {
      const f = join(dir, "all6.jn");
      writeFileSync(
        f,
        `pub fn ok6() -> i64 {
    @spin if spin.target_os == "macos" &&
        spin.target_arch == "aarch64" &&
        spin.target_pointer_width == 64 &&
        spin.target_endian == "big" &&
        spin.profile == "release" &&
        spin.gc_policy == "rc_only" {
        return 666
    } else {
        return nonexistent_dead_symbol
    }
}
`,
      );
      const r = frontendRun(f, true, false, { gcPolicy: "rc_only" }, undefined, 8, {
        targetOs: "macos",
        targetArch: "aarch64",
        targetEndian: "big",
        buildProfile: "release",
      });
      assert.equal(r.errors, 0, `全 6 属性匹配时死分支未定义名不应报错，实得 ${r.errors}`);
    });
  });

  // 13. spin.target_os 规范封闭值 freestanding / 拒绝 none / riscv64-unknown-none-elf 推导 / 全部 5 项封闭值逐值扫描
  test("target_os=freestanding 选中、none 报 E0344、riscv64-unknown-none-elf 推导与 5 项封闭值逐值扫描", () => {
    const freestandingSrc = `pub fn pick_os() -> i64 {
    @spin if spin.target_os == "freestanding" {
        return 111
    } else {
        return 222
    }
}`;
    // (a) --target-os=freestanding 选中 freestanding 分支
    assert.deepEqual(checkCodes(freestandingSrc, 8, { targetOs: "freestanding" }), []);
    assert.equal(runFnRet(freestandingSrc, "pick_os", 8, { targetOs: "freestanding" }), "111");
    assert.equal(runFnRet(freestandingSrc, "pick_os", 8, { targetOs: "linux" }), "222");

    withTempDir((dir) => {
      const f = join(dir, "fs_cli.jn");
      writeFileSync(f, freestandingSrc);
      const cliOk = captureCli(["check", f, "--target-os=freestanding"]);
      assert.equal(cliOk.exitCode, 0, `CLI --target-os=freestanding 应通过：${cliOk.stderr}`);
      const cliRun = captureCli(["run", f, "--fn", "pick_os", "--target-os=freestanding"]);
      assert.equal(cliRun.exitCode, 0, `CLI run --target-os=freestanding 应通过：${cliRun.stderr}\n${cliRun.stdout}`);
      const cliBad = captureCli(["check", f, "--target-os=none"]);
      assert.equal(cliBad.exitCode, 1, "CLI --target-os=none 应作为非法参数拒绝");
      assert.ok(cliBad.stderr.includes("freestanding"), `错误文案应列出 freestanding，实得：${cliBad.stderr}`);
    });

    // (b) spin.target_os == "none" 报 E0344
    const noneSrc = `pub fn bad_none() -> i64 {
    @spin if spin.target_os == "none" {
        return 1
    } else {
        return 2
    }
}`;
    const noneCodes = checkCodes(noneSrc, 8, { targetOs: "linux" });
    assert.ok(noneCodes.includes("E0344_NON_CONST_EXPR"), `spin.target_os == "none" 应报 E0344，实得：[${noneCodes.join(", ")}]`);

    // (c) --target=riscv64-unknown-none-elf 推导出 freestanding / riscv64 / 64
    const riscvSrc = `pub fn check_bare() -> i64 {
    @spin if spin.target_os == "freestanding" && spin.target_arch == "riscv64" && spin.target_pointer_width == 64 {
        return 77
    } else {
        return nonexistent_dead_fn()
    }
}`;
    assert.deepEqual(checkCodes(riscvSrc, 8, { targetTriple: "riscv64-unknown-none-elf" }), []);
    assert.equal(runFnRet(riscvSrc, "check_bare", 8, { targetTriple: "riscv64-unknown-none-elf" }), "77");
    const wasmBareSrc = `pub fn check_wasm_bare() -> i64 {
    @spin if spin.target_os == "freestanding" && spin.target_arch == "wasm32" && spin.target_pointer_width == 32 {
        return 33
    } else {
        return nonexistent_dead_fn()
    }
}`;
    assert.deepEqual(checkCodes(wasmBareSrc, 8, { targetTriple: "wasm32-unknown-unknown" }), []);
    assert.equal(runFnRet(wasmBareSrc, "check_wasm_bare", 8, { targetTriple: "wasm32-unknown-unknown" }), "33");

    // (d) 对 5 项字符串属性的每个封闭值各做一次合法比较不报错扫描（并验证对应覆盖时精确命中真分支）
    const closedSpecs: readonly {
      readonly prop: string;
      readonly values: readonly string[];
      readonly mkOverride: (v: string) => TargetConfigOverrides;
    }[] = [
      {
        prop: "target_os",
        values: ["linux", "macos", "windows", "wasi", "freestanding"],
        mkOverride: (v) => ({ targetOs: v as TargetConfigOverrides["targetOs"] }),
      },
      {
        prop: "target_arch",
        values: ["x86_64", "aarch64", "riscv64", "wasm32"],
        mkOverride: (v) => ({ targetArch: v as TargetConfigOverrides["targetArch"] }),
      },
      {
        prop: "target_endian",
        values: ["little", "big"],
        mkOverride: (v) => ({ targetEndian: v as TargetConfigOverrides["targetEndian"] }),
      },
      {
        prop: "profile",
        values: ["debug", "release", "test"],
        mkOverride: (v) => ({ buildProfile: v as TargetConfigOverrides["buildProfile"] }),
      },
      {
        prop: "gc_policy",
        values: ["cyclic", "rc_only", "forbid"],
        mkOverride: (v) => ({ gcPolicy: v as TargetConfigOverrides["gcPolicy"] }),
      },
    ];

    const baseOverrides: TargetConfigOverrides = {
      targetOs: "linux",
      targetArch: "x86_64",
      targetEndian: "little",
      buildProfile: "debug",
      gcPolicy: "cyclic",
    };

    for (const spec of closedSpecs) {
      for (const val of spec.values) {
        const probeSrc = `pub fn check_val() -> i64 {
    return @spin if spin.${spec.prop} == "${val}" { 1 } else { 0 }
}`;
        const eqBase = checkCodes(probeSrc, 8, baseOverrides);
        assert.deepEqual(eqBase, [], `封闭值 spin.${spec.prop} == "${val}" 合法比较不应报错，实得：[${eqBase.join(", ")}]`);
        const matchedOverrides: TargetConfigOverrides = { ...baseOverrides, ...spec.mkOverride(val) };
        assert.equal(
          runFnRet(probeSrc, "check_val", 8, matchedOverrides),
          "1",
          `覆盖 ${spec.prop}=${val} 时应命中真分支`,
        );
      }
    }
  });

  // =========================================================================
  // P-30 切片 2（S3-Spin-2）：普通泛型 10 项闭合内建谓词、分支所有权精化与 predMask
  // =========================================================================

  test("S3-Spin-2 #1：p05 语义——10 项闭合内建谓词正例与 jrt 字典 predMask 位掩码分流", () => {
    const src = `pub struct Box { pub v: i64 }

pub fn mask_of<T>(x: T) -> i64 {
    var m: i64 = 0
    @spin if T is TrivialCopy { m = m + 1 }
    @spin if T is UniqueMove { m = m + 2 }
    @spin if T is SharedValue { m = m + 4 }
    @spin if T is NeedsDrop { m = m + 8 }
    @spin if T is GcTrace { m = m + 16 }
    @spin if T is Send { m = m + 32 }
    @spin if T is Sync { m = m + 64 }
    @spin if T is ArenaStorable { m = m + 128 }
    @spin if T is TreeOnly { m = m + 256 }
    @spin if T is DomainBound { m = m + 512 }
    return m
}

pub fn run_i64() -> i64 {
    return mask_of<i64>(42)
}

pub fn run_string() -> i64 {
    val s: String = "hi"
    return mask_of<String>(s)
}

pub fn run_heap() -> i64 {
    val h: heap i64 = new heap 7
    return mask_of<heap i64>(h)
}

pub fn run_slice() -> i64 {
    val a: [2]i64 = [1, 2]
    val sl: []i64 = a.as_slice()
    return mask_of<[]i64>(sl)
}`;
    assert.deepEqual(checkCodes(src), []);
    assert.equal(runFnRet(src, "run_i64"), "225"); // 0x0E1 = 1 + 32 + 64 + 128
    assert.equal(runFnRet(src, "run_string"), "108"); // 0x06C = 4 + 8 + 32 + 64
    assert.equal(runFnRet(src, "run_heap"), "106"); // 0x06A = 2 + 8 + 32 + 64
    assert.equal(runFnRet(src, "run_slice"), "0"); // 0x000
  });

  test("S3-Spin-2 #2：混合条件左常量短路部分求值（false&&/true|| 裁剪，true&&/false|| 化简，右侧常量不裁剪死分支）", () => {
    const src = `pub fn mixed<T>(x: T) -> i64 {
    val a: i64 = @spin if spin.target_os == "windows" && T is TrivialCopy {
        10
    } else {
        20
    }
    val b: i64 = @spin if spin.target_os == "linux" || T is NeedsDrop {
        1
    } else {
        nonexistent_dead_branch_fn()
    }
    val c: i64 = @spin if T is TrivialCopy && false {
        100
    } else {
        3
    }
    return a + b + c
}

pub fn r_linux() -> i64 { return mixed<i64>(1) }
pub fn r_win_copy() -> i64 { return mixed<i64>(1) }
pub fn r_win_str() -> i64 { val s: String = "a"; return mixed<String>(s) }`;
    // Linux 目标下：a 被短路为 20，b 被短路为 1（死分支裁剪不报 E0347），c 保留双分支但求值为 false 得 3
    assert.deepEqual(checkCodes(src, 8, { targetOs: "linux" }), []);
    assert.equal(runFnRet(src, "r_linux", 8, { targetOs: "linux" }), "24");

    // 右侧 false 绝不吸收裁剪死分支：死分支含未声明名必须报 E0347
    const rhsNoPruneSrc = `pub fn bad_rhs<T>(x: T) -> i64 {
    @spin if T is TrivialCopy && false {
        return missing_on_rhs_false()
    } else {
        return 1
    }
}`;
    assert.ok(checkCodes(rhsNoPruneSrc).includes("E0347_UNDECLARED_NAME"), "pred && false 不得吸收裁剪死分支");

    // Windows 目标下：spin.target_os == "windows" && T is TrivialCopy 化简为 T is TrivialCopy
    const winSrc = `pub fn pick<T>(x: T) -> i64 {
    return @spin if spin.target_os == "windows" && T is TrivialCopy { 10 } else { 20 }
}
pub fn r_copy() -> i64 { return pick<i64>(1) }
pub fn r_str() -> i64 { val s: String = "a"; return pick<String>(s) }`;
    assert.deepEqual(checkCodes(winSrc, 8, { targetOs: "windows" }), []);
    assert.equal(runFnRet(winSrc, "r_copy", 8, { targetOs: "windows" }), "10");
    assert.equal(runFnRet(winSrc, "r_str", 8, { targetOs: "windows" }), "20");
  });

  test("S3-Spin-2 #3：非法谓词与非法左操作数拦截（E0344）及值位缺 else 仅报 1 次 E0345", () => {
    // (a) 具体类型 T is i32 → E0344
    const c1 = checkCodes(`pub fn f<T>(x: T) -> i64 { @spin if T is i32 { return 1 } else { return 0 } }`);
    assert.ok(c1.includes("E0344_NON_CONST_EXPR"), `T is i32 应报 E0344，实得 ${c1}`);

    // (b) 用户自定义 Trait T is MyTrait（p06 语义）→ E0344（且 x.tag() 报 E0339）
    const c2 = checkCodes(`pub trait MyTrait { fn tag(self) -> i64 }
pub fn bad<T>(x: T) -> i64 {
    @spin if T is MyTrait { return x.tag() } else { return 0 }
}`);
    assert.ok(c2.includes("E0344_NON_CONST_EXPR"), `T is MyTrait 应报 E0344，实得 ${c2}`);
    assert.ok(c2.includes("E0339_UNKNOWN_MEMBER_OR_METHOD"), `无约束 x.tag() 应报 E0339，实得 ${c2}`);

    // (c) Self is TrivialCopy 在只读解析器层已作为关键字拒之门外；self 与具体类型名 S 作为目标均精确报 E0344
    const selfRes = parseTokens(lex(`pub struct S { pub v: i64 }\nimpl S {\n    pub fn m(self) -> i64 { @spin if Self is TrivialCopy { return 1 } else { return 0 } }\n}`, "t.jn").tokens, "t.jn");
    assert.ok(selfRes.diagnostics.length > 0, "Self is TrivialCopy 应在只读解析器层即被拒绝");
    const c3a = checkCodes(`pub struct S { pub v: i64 }
impl S {
    pub fn m(self) -> i64 { @spin if self is TrivialCopy { return 1 } else { return 0 } }
}`);
    assert.ok(c3a.includes("E0344_NON_CONST_EXPR"), `self is TrivialCopy 应报 E0344，实得 ${c3a}`);
    const c3b = checkCodes(`pub struct S { pub v: i64 }
pub fn f<T>(x: T) -> i64 { @spin if S is TrivialCopy { return 1 } else { return 0 } }`);
    assert.ok(c3b.includes("E0344_NON_CONST_EXPR"), `具体类型名 S is TrivialCopy 应报 E0344，实得 ${c3b}`);

    // (d) 非类型形参普通值变量 x is TrivialCopy → E0344
    const c4 = checkCodes(`pub fn f(x: i64) -> i64 { @spin if x is TrivialCopy { return 1 } else { return 0 } }`);
    assert.ok(c4.includes("E0344_NON_CONST_EXPR"), `x is TrivialCopy 应报 E0344，实得 ${c4}`);

    // (e) 常量泛型形参 N is TrivialCopy → E0344
    const c5 = checkCodes(`pub fn f<T, const N: isize>(x: T) -> i64 { @spin if N is TrivialCopy { return 1 } else { return 0 } }`);
    assert.ok(c5.includes("E0344_NON_CONST_EXPR"), `const N is TrivialCopy 应报 E0344，实得 ${c5}`);

    // (f) 局部值绑定名为 T 遮蔽类型形参 T 时，在 T is TrivialCopy 应报 E0344（核对补充探针维度）
    const c6 = checkCodes(`pub fn f<T>(x: T) -> i64 {
    val T: i64 = 1
    @spin if T is TrivialCopy { return T } else { return 0 }
}`);
    assert.ok(c6.includes("E0344_NON_CONST_EXPR"), `局部值遮蔽 T 时应报 E0344，实得 ${c6}`);

    // (g) 顶层声明位写 T is TrivialCopy → E0344
    const c7 = checkCodes(`@spin if T is TrivialCopy { pub fn f() -> i64 { return 1 } }`);
    assert.ok(c7.includes("E0344_NON_CONST_EXPR"), `顶层 T is TrivialCopy 应报 E0344，实得 ${c7}`);

    // (h) 值位缺 else 仅报 1 次 E0345（核对补充 #9 ⑤：spin_prune 与 synthShell 不叠报）
    const c8 = checkCodes(`pub fn f<T>(x: T) -> i64 {
    val v: i64 = @spin if T is TrivialCopy { 1 }
    return v
}`);
    assert.equal(c8.filter((c) => c === "E0345_TYPE_MISMATCH").length, 1, `值位缺 else 应只报 1 次 E0345，实得 ${c8}`);
  });

  test("S3-Spin-2 #4：值位双分支定型、never 吸收与双分支全检反例（p03/p04 泛型语义）", () => {
    // 双分支类型不匹配 → E0345
    const badType = checkCodes(`pub fn f<T>(x: T) -> i64 {
    val v = @spin if T is TrivialCopy { 42 } else { "hello" }
    return 0
}`);
    assert.ok(badType.includes("E0345_TYPE_MISMATCH"), `泛型值位两分支不匹配应报 E0345，实得 ${badType}`);

    // 反分支含未声明名 → E0347（双分支全检）
    const badUndef = checkCodes(`pub fn f<T>(x: T) -> i64 {
    val v: i64 = @spin if T is TrivialCopy { 42 } else { undeclared_ident }
    return v
}`);
    assert.ok(badUndef.includes("E0347_UNDECLARED_NAME"), `泛型反分支未声明名应报 E0347，实得 ${badUndef}`);

    // never 底类型吸收兼容
    const neverOk = `pub fn f<T>(x: T) -> i64 {
    val v: i64 = @spin if T is TrivialCopy {
        42
    } else {
        return 99
    }
    return v
}
pub fn r_copy() -> i64 { return f<i64>(1) }
pub fn r_str() -> i64 { val s: String = "x"; return f<String>(s) }`;
    assert.deepEqual(checkCodes(neverOk), []);
    assert.equal(runFnRet(neverOk, "r_copy"), "42");
    assert.equal(runFnRet(neverOk, "r_str"), "99");
  });

  test("S3-Spin-2 #5：分支所有权精化正反例（TrivialCopy / SharedValue / 否定 / 合取 / 析取 / 汇合）", () => {
    // 正例：TrivialCopy then 分支、!(TrivialCopy) else 分支、合取 && then 分支、SharedValue 共享拷贝
    const okSrc = `pub fn dup_pair<T>(own x: T) -> i64 {
    @spin if T is TrivialCopy {
        val a: T = x
        val b: T = x
        return 1
    } else @spin if T is SharedValue {
        val a: T = x
        val b: T = x
        return 2
    } else {
        val a: T = own x
        return 3
    }
}

pub fn neg_copy<T>(own x: T) -> i64 {
    @spin if !(T is TrivialCopy) {
        val a: T = own x
        return 10
    } else {
        val a: T = x
        val b: T = x
        return 20
    }
}

pub fn conj_copy<T>(own x: T) -> i64 {
    @spin if T is Send && T is TrivialCopy {
        val a: T = x
        val b: T = x
        return 30
    } else {
        val a: T = own x
        return 40
    }
}

pub fn borrow_ret_copy<T>(x: T) -> T {
    @spin if T is TrivialCopy {
        return x
    } else {
        val dummy: i64 = 0
        return borrow_ret_copy<T>(x)
    }
}

pub fn r_all() -> i64 {
    val s: String = "ok"
    val h: heap i64 = new heap 9
    return dup_pair<i64>(5) + dup_pair<String>(own s) + dup_pair<heap i64>(own h) + neg_copy<i64>(7) + conj_copy<i64>(8) + borrow_ret_copy<i64>(11)
}`;
    assert.deepEqual(checkCodes(okSrc), []);
    assert.equal(runFnRet(okSrc, "r_all"), "67"); // 1 + 2 + 3 + 20 + 30 + 11

    // 反例 1：反分支绝不精化 → 二次 own 报 E0201，隐式复制报 E0211
    const badElse = checkCodes(`pub fn f<T>(own x: T) -> i64 {
    @spin if T is TrivialCopy {
        return 1
    } else {
        val a: T = own x
        val b: T = own x
        return 2
    }
}`);
    assert.ok(badElse.includes("E0201_USE_AFTER_OWN"), `反分支二次移交应报 E0201，实得 ${badElse}`);

    // 反例 2：析取 A || T is TrivialCopy 绝不精化 → 隐式复制报 E0211
    const badDisj = checkCodes(`pub fn f<T>(own x: T) -> i64 {
    @spin if T is Send || T is TrivialCopy {
        val a: T = x
        val b: T = x
        return 1
    } else {
        return 2
    }
}`);
    assert.ok(badDisj.includes("E0211_IMPLICIT_MOVE_FORBIDDEN"), `析取不应精化，应报 E0211，实得 ${badDisj}`);

    // 反例 3：单分支消费后汇合点外再访问 → E0201
    const badJoin = checkCodes(`pub fn f<T>(own x: T) -> i64 {
    @spin if T is TrivialCopy {
        val a: T = x
    } else {
        val a: T = own x
    }
    val z: T = own x
    return 0
}`);
    assert.ok(badJoin.includes("E0201_USE_AFTER_OWN"), `单分支消费汇合后使用应报 E0201，实得 ${badJoin}`);

    // 反例 4：SharedValue 分支内 own x 仍消费 x，再用报 E0201
    const badSharedOwn = checkCodes(`pub fn f<T>(own x: T) -> i64 {
    @spin if T is SharedValue {
        val a: T = own x
        val b: T = x
        return 1
    } else {
        return 2
    }
}`);
    assert.ok(badSharedOwn.includes("E0201_USE_AFTER_OWN"), `SharedValue 分支内 own 后再用应报 E0201，实得 ${badSharedOwn}`);

    // 反例 5：嵌套 else @spin if 链上 else 精化累积与弹出（!(T is TrivialCopy) 嵌在内层）
    const nestedRefOk = `pub fn f<T>(own x: T) -> i64 {
    @spin if T is GcTrace {
        val a: T = own x
        return 1
    } else @spin if !(T is TrivialCopy) {
        val a: T = own x
        return 2
    } else {
        val a: T = x
        val b: T = x
        return 3
    }
}
pub fn r() -> i64 { return f<i64>(5) }`;
    assert.deepEqual(checkCodes(nestedRefOk), []);
    assert.equal(runFnRet(nestedRefOk, "r"), "3");
  });

  test("S3-Spin-2 #6：泛型闭包、impl<T> 方法、trait 默认体与函数值间接调用（核对补充探针维度）", () => {
    const src = `pub struct Wrap<T> { pub v: T }

impl<T> Wrap<T> {
    pub fn tag(self) -> i64 {
        @spin if T is TrivialCopy {
            return 10
        } else {
            return 20
        }
    }
}

pub trait Inspector {
    fn inspect_with<U>(self, u: U) -> i64 {
        @spin if U is TrivialCopy {
            return 100
        } else {
            return 200
        }
    }
}

pub struct Checker { pub id: i64 }
impl Inspector for Checker {}

pub fn closure_pred<T>(x: T) -> i64 {
    val f: fn() -> i64 = fn[]() -> i64 {
        @spin if T is TrivialCopy {
            return 7
        } else {
            return 9
        }
    }
    return f()
}

pub fn indirect_fn<T>(x: T) -> i64 {
    @spin if T is TrivialCopy { return 3 } else { return 4 }
}

pub fn r_all() -> i64 {
    val w1: Wrap<i64> = Wrap { v: 1 }
    val w2: Wrap<String> = Wrap { v: "a" }
    val chk: Checker = Checker { id: 1 }
    val fp: fn(i64) -> i64 = indirect_fn
    val s: String = "b"
    return w1.tag() + w2.tag() + chk.inspect_with<i64>(1) + chk.inspect_with<String>(s) + closure_pred<i64>(1) + closure_pred<String>(s) + fp(5)
}`;
    assert.deepEqual(checkCodes(src), []);
    assert.equal(runFnRet(src, "r_all"), "349"); // 10 + 20 + 100 + 200 + 7 + 9 + 3
  });

  // S3-Spin-3：@spin if 条件调用本模块 const fn 与 const {} 块正例 + 跨模块 const fn 仍报 E0109 反例
  test("S3-Spin-3：@spin if 条件支持本模块 const fn 与 const {}；跨模块 const fn 仍报 E0109", () => {
    const posSrc = `
const fn is_big(n: i64) -> bool {
    var acc: i64 = 0
    var i: i64 = 1
    while i <= n {
        acc = acc + i
        i = i + 1
    }
    return acc > 10
}

@spin if is_big(5) {
    pub fn pick() -> i64 { return 100 }
} else {
    pub fn pick() -> i64 { return 200 }
}

pub fn run_inline() -> i64 {
    val a: i64 = @spin if const { is_big(4) } { 1 } else { 2 }
    val b: i64 = @spin if is_big(5) { 10 } else { 20 }
    return pick() + a + b
}
`;
    assert.deepEqual(checkCodes(posSrc), []);
    assert.equal(runFnRet(posSrc, "run_inline"), "112"); // 100 + 2 + 10

    const negCrossSrc = `
import other
pub fn f() -> i64 {
    return @spin if other.is_big(5) { 1 } else { 2 }
}
`;
    assert.ok(
      checkCodes(negCrossSrc).includes("E0109_DEFERRED_FEATURE_NOT_IN_MVP"),
      "跨模块 const fn 在 @spin if 条件中仍应报 E0109",
    );
  });

  return passed;
}

// 允许单独运行本测试文件
if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runSpinIfTests();
  console.log(`\n${n} 个 S3-Spin-1 / S3-Spin-2 专项自检用例全部通过。`);
}

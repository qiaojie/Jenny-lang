// ============================================================================
// tests/sema/const_fn_tests —— P-30 切片 3（S3-Spin-3）const fn / const {} 统一 ConstEval 引擎与 G-65 专项自检
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { printExpr, printType } from "../../src/frontend/ast_printer.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import { checkFile } from "../../src/check_file.ts";
import { collectDecls, driveRet, load, parseSource } from "../../src/backend/js/run.ts";
import { parseTargetTriple, resolveTargetConfig } from "../../src/sema/target_config.ts";
import type { Expr as SurfaceExpr, ModuleFile as SurfaceModuleFile } from "../../src/frontend/surface_ast.ts";

function checkDiags(src: string, targetPtrBytes: 4 | 8 = 8, allowVnext = false): { code: string; message: string }[] {
  const { tokens, diagnostics: lexD } = lex(src, "const_fn_case.jn");
  const { file, diagnostics: parseD } = parseTokens(tokens, "const_fn_case.jn");
  if (lexD.length > 0 || parseD.length > 0) {
    return [
      ...lexD.map((d) => ({ code: d.code ?? "E0105_JN_PARSE_ERROR", message: d.message })),
      ...parseD.map((d) => ({ code: d.code ?? "PARSE_ERR", message: d.message })),
    ];
  }
  const rep = checkModuleReport(file, [], null, null, allowVnext, undefined, targetPtrBytes);
  return rep.diagnostics.filter((d) => !d.code.startsWith("W")).map((d) => ({ code: d.code, message: d.message }));
}

function checkCodes(src: string, targetPtrBytes: 4 | 8 = 8, allowVnext = false): string[] {
  return checkDiags(src, targetPtrBytes, allowVnext).map((d) => d.code);
}

function runFnRet(src: string, fnName: string, targetPtrBytes: 4 | 8 = 8): string {
  const target = resolveTargetConfig(targetPtrBytes, undefined, undefined, true);
  const p = parseSource(src, "const_fn_run.jn", target);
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
  const dir = mkdtempSync(join(tmpdir(), "jenny-const-fn-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CONST_FN_TEST1_SRC = `
pub struct Duration {
    pub secs: i64
    pub nanos: u32
    invariant self.nanos < 1_000_000_000
}

impl Duration {
    pub const fn from_millis(ms: i64) -> Duration {
        return Duration { secs: ms / 1000, nanos: ((ms % 1000) * 1_000_000).as<u32>() }
    }
    const fn bump(mut self, s: i64) -> void {
        self.secs = self.secs + s
    }
}

pub enum Tag {
    Empty,
    Val(i64),
    Boxed { a: i64, b: i64 },
}

const fn fib(n: i32) -> i32 {
    if n <= 1 { return n }
    return fib(n - 1) + fib(n - 2)
}

const fn swap_halves(ms: mut []i64) -> void {
    val (l, r) = ms.split_at_mut(2)
    l.swap(0, 1)
    r.swap(0, 1)
}

const fn slice_work() -> i64 {
    var a: [4]i64 = [9, 3, 7, 1]
    swap_halves(a.as_mut_slice())
    return a[0] * 1000 + a[1] * 100 + a[2] * 10 + a[3]
}

const fn ilog2<T: UnsignedInt>(n: T) -> isize {
    return (sizeof<T>().as<isize>() * 8) - 1 - n.leading_zeros()
}

const fn eval_tag(t: Tag) -> i64 {
    return match t {
        Tag.Empty -> 0
        Tag.Val(v) -> v
        Tag.Boxed { a, b } -> a * b
    }
}

const fn compound_sum(n: i64) -> i64 {
    var acc: i64 = 10
    var i: i64 = 0
    while i < n {
        acc += i
        i += 1
    }
    acc -= 5
    return acc
}

const N: isize = fib(5).as<isize>()
const TAG_LIT: literal = "ok"

pub fn r1() -> i64 {
    val buf: [N]u8 = [5]u8 { fill: 2 }
    val d: Duration = const {
        var x: Duration = Duration.from_millis(2500)
        x.bump(4)
        x
    }
    val sw: i64 = const { slice_work() }
    val lg: isize = const { ilog2(u32 { 32 }) + ilog2(u64 { 256 }) }
    val tg: i64 = const { eval_tag(Tag.Empty) + eval_tag(Tag.Val(7)) + eval_tag(Tag.Boxed { a: 3, b: 5 }) }
    val cs: i64 = const { compound_sum(5) }
    return d.secs + sw + lg.as<i64>() + tg + buf.len().as<i64>() + TAG_LIT.len().as<i64>() + cs
}
`;

const CONST_FN_FLOAT_SRC = `
const fn f64_qnan_bits() -> u64 {
    val n: f64 = f64.INFINITY - f64.INFINITY
    return n.to_bits()
}
const fn f32_qnan_bits() -> u32 {
    val n: f32 = f32.INFINITY - f32.INFINITY
    return n.to_bits()
}
const fn neg_zero_sign() -> bool {
    val z: f64 = -0.0
    return z.is_sign_negative() && z.to_bits() == 0x8000_0000_0000_0000
}
const fn fma_exact() -> bool {
    val a: f64 = f64.from_bits(0x3ff0_0000_0000_0001)
    val r: f64 = a.mul_add(a, -1.0)
    return r.to_bits() == 0x3cc0_0000_0000_0000
}
pub fn check_all() -> i64 {
    val b64: u64 = const { f64_qnan_bits() }
    val b32: u32 = const { f32_qnan_bits() }
    val nz: bool = const { neg_zero_sign() }
    val fm: bool = const { fma_exact() }
    val fm_rt: bool = fma_exact()
    if b64 == 0x7ff8_0000_0000_0000 && b32 == 0x7fc0_0000 && nz && fm && fm_rt {
        return 1
    }
    return 0
}
`;

export interface SystematicParityProgram {
  readonly id: string;
  readonly src: string;
  readonly checkedCount: number;
}

const NAN_BIT_SKIP_FNS: ReadonlySet<string> = new Set(["f64_qnan_bits", "f32_qnan_bits"]);

function buildSystematicParityProgram(id: string, rawSrc: string): SystematicParityProgram {
  const { tokens, diagnostics: lexD } = lex(rawSrc, `${id}.jn`);
  const { file, diagnostics: parseD } = parseTokens(tokens, `${id}.jn`);
  assert.deepEqual([...lexD, ...parseD], [], `${id} 解析失败`);

  const pairs: { readonly ty: string; readonly expr: string }[] = [];
  const seenExprs = new Set<string>();
  const addPair = (ty: string, expr: string): void => {
    const key = `${ty}::${expr}`;
    if (seenExprs.has(key)) return;
    seenExprs.add(key);
    pairs.push({ ty, expr });
  };

  // 1. 自动收集全部无参非泛型 top-level const fn（跳过专门测规范 NaN 位模式的用例）
  for (const item of file.items) {
    if (
      item.kind === "FnDecl" &&
      item.isConst === true &&
      item.typeParams.length === 0 &&
      item.params.length === 0 &&
      item.ret !== null &&
      item.ret.error === null &&
      !NAN_BIT_SKIP_FNS.has(item.name)
    ) {
      const tyStr = printType(item.ret.type);
      if (tyStr !== "void") {
        addPair(tyStr, `${item.name}()`);
      }
    } else if (
      item.kind === "ConstDecl" &&
      item.type.kind !== "TypeArray" &&
      item.value.kind !== "LiteralExpr"
    ) {
      const tyStr = printType(item.type);
      const exprStr = printExpr(item.value);
      if (tyStr !== "literal" && ![...NAN_BIT_SKIP_FNS].some((n) => exprStr.includes(n))) {
        addPair(tyStr, exprStr);
      }
    }
  }

  // 2. 自动收集源码中全部带显式类型标注的 `val x: T = const { <单表达式> }`（覆盖带常量实参的 const fn 与泛型调用点）
  const walkValConsts = (node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const it of node) walkValConsts(it);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.kind === "ValStmt") {
      const ta = rec.typeAnn as Parameters<typeof printType>[0] | null;
      const valExpr = rec.value as SurfaceExpr | undefined;
      if (ta !== null && ta !== undefined && valExpr !== undefined && valExpr.kind === "ConstBlockExpr") {
        if (valExpr.body.stmts.length === 0 && valExpr.body.tail !== null) {
          const exprStr = printExpr(valExpr.body.tail);
          if (![...NAN_BIT_SKIP_FNS].some((n) => exprStr.includes(n))) {
            addPair(printType(ta), exprStr);
          }
        }
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k === "span") continue;
      walkValConsts(v);
    }
  };
  walkValConsts(file);

  assert.ok(pairs.length > 0, `${id} 未收集到任何 const fn / const {} 差分条目`);

  const lines: string[] = [
    "",
    "pub fn __const_parity_entry() -> i64 {",
  ];
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i]!;
    lines.push(`    val __ct_${i}: ${p.ty} = const { ${p.expr} }`);
    lines.push(`    val __rt_${i}: ${p.ty} = ${p.expr}`);
    lines.push(`    assert(__ct_${i} == __rt_${i})`);
  }
  lines.push(`    return ${pairs.length}`);
  lines.push("}");

  return {
    id,
    src: `${rawSrc.trimEnd()}\n${lines.join("\n")}\n`,
    checkedCount: pairs.length,
  };
}

/**
 * 系统性收集 `E0355-P*.jn` 全部单文件正例语料与 `const_fn_tests` 正例程序，
 * 为每个无参或常量实参 `const fn` 自动生成 `const { f(...) } == f(...)` 等价性验证程序（供 E9 jrt 与 E50 C99 64/32 共用）。
 */
export function collectSystematicConstParityPrograms(): SystematicParityProgram[] {
  const hereDir = dirname(fileURLToPath(import.meta.url));
  const corpusDir = join(hereDir, "..", "spec_corpus", "E0355");
  const out: SystematicParityProgram[] = [];

  for (const name of readdirSync(corpusDir).sort()) {
    if (!/^E0355-P\d+\.jn$/.test(name)) continue;
    const raw = readFileSync(join(corpusDir, name), "utf8");
    // S3-Spin-4 起 E0355 亦覆盖 @spin for / @spin fn 正例（不含 const fn / const {}），跳过非 const_fn 语料
    if (!raw.includes("const fn") && !raw.includes("const {")) continue;
    out.push(buildSystematicParityProgram(name.replace(/\.jn$/, ""), raw));
  }
  out.push(buildSystematicParityProgram("const_fn_tests_case1", CONST_FN_TEST1_SRC));
  out.push(buildSystematicParityProgram("const_fn_tests_float", CONST_FN_FLOAT_SRC));
  return out;
}

export function runConstFnTests(): number {
  let passed = 0;
  const test = (name: string, fn: () => void): void => {
    fn();
    passed += 1;
    console.log(`ok [const_fn] ${passed} - ${name}`);
  };

  test("1. const fn 递归、循环、局部可变切片、结构体 invariant、枚举与 [calc_len()]T 折叠", () => {
    assert.deepEqual(checkCodes(CONST_FN_TEST1_SRC), []);
    // d.secs=6, sw=3917, lg=5+8=13, tg=0+7+15=22, buf.len=5, TAG_LIT.len=2, cs=10+(0+1+2+3+4)-5=15 => 3980
    assert.equal(runFnRet(CONST_FN_TEST1_SRC, "r1"), "3980");
  });

  test("2. E0355 纯粹性拦截：非 const 调用、new heap、mask、uncheck、try_as、单一成因 ClosureExpr / 间接调用、非 const 内建、static、泛型 T: Eq 自定义 impl", () => {
    assert.ok(checkCodes(`fn rt() -> i64 { return 1 }\nconst fn f() -> i64 { return rt() }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn f() -> i64 { val p: heap i64 = new heap 1; return *p }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn f() -> i64 { mask [IO] { return 1 } }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn f() -> i64 { val a: [2]i64 = [1, 2]; uncheck(a) { return a[0] } }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn f(x: i64) -> i32 { val y: i32 = x.try_as<i32>() catch { 0 }; return y }`).includes("E0355_SPIN_EVAL_ERROR"));
    // 单一成因（撤回 MB 必红）：仅定义闭包字面量不调用，并钉住诊断文案
    const closureOnly = checkDiags(`const fn f() -> i64 { val g: fn() -> i64 = fn[]() -> i64 { return 1 }; return 1 }`);
    assert.ok(closureOnly.some((d) => d.code === "E0355_SPIN_EVAL_ERROR" && d.message.includes("禁止定义闭包表达式")), JSON.stringify(closureOnly));
    // 单一成因（撤回 MA 必红）：经 fn 形参间接调用、不含闭包字面量，并钉住诊断文案
    const indirectOnly = checkDiags(`const fn f(g: fn(i64) -> i64, x: i64) -> i64 { return g(x) }`);
    assert.ok(indirectOnly.some((d) => d.code === "E0355_SPIN_EVAL_ERROR" && d.message.includes("禁止间接函数值或闭包调用")), JSON.stringify(indirectOnly));
    assert.ok(checkCodes(`const fn f(x: f64) -> f64 { return x.sin() }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn f() -> i64 { val s: String = i64 { 1 }.to_string(); return s.len().as<i64>() }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`@tls static G: i64 = 1\nconst fn f() -> i64 { return G }`, 8, true).includes("E0355_SPIN_EVAL_ERROR"));
    // 泛型 T: Eq 分派到用户 impl Eq（struct / enum）失败关闭报 E0355，不得按结构比较折叠错值
    const eqStruct = checkDiags(`struct V { x: i64 }\nimpl Eq for V { pub fn eq(self, o: V) -> bool { return self.x != o.x } }\nconst fn same<T: Eq>(a: T, b: T) -> bool { return a == b }\npub fn r() -> bool { return const { same(V { x: 1 }, V { x: 1 }) } }`);
    assert.ok(eqStruct.some((d) => d.code === "E0355_SPIN_EVAL_ERROR"), JSON.stringify(eqStruct));
    const eqEnum = checkDiags(`enum E { A\n B }\nimpl Eq for E { pub fn eq(self, o: E) -> bool { return false } }\nconst fn same<T: Eq>(a: T, b: T) -> bool { return a == b }\npub fn r() -> bool { return const { same(E.A, E.A) } }`);
    assert.ok(eqEnum.some((d) => d.code === "E0355_SPIN_EVAL_ERROR"), JSON.stringify(eqEnum));
  });

  test("3. E0355 运行期故障拦截：步数上限、递归深度、invariant 违背、clamp 越界、下标越界、非可提升返回、const {} 内 return", () => {
    assert.ok(checkCodes(`const fn loop_inf() -> i64 { var i: i64 = 0; while true { i = i + 1 }; return i }\nconst X: i64 = loop_inf()`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn deep(n: i64) -> i64 { if n <= 0 { return 0 }; return deep(n - 1) + 1 }\nconst X: i64 = deep(200)`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`struct Pos { pub x: i64\n invariant self.x > 0 }\nconst fn mk(v: i64) -> Pos { return Pos { x: v } }\nconst P: Pos = mk(0)`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const X: f64 = const { f64 { 1.0 }.clamp(3.0, 1.0) }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const X: f32 = const { f32 { 1.0 }.clamp(f32.NAN, 2.0) }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn oob() -> i64 { val a: [2]i64 = [1, 2]; return a[5] }\nconst X: i64 = oob()`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`const fn bad_ret() -> String { return "hi" }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`pub fn f() -> isize { val s: []i32 = const { val a: [2]i32 = [1, 2]; a.as_slice() }; return s.len() }`).includes("E0355_SPIN_EVAL_ERROR"));
    assert.ok(checkCodes(`pub fn f() -> i64 { val x: i64 = const { return 1 }; return x }`).includes("E0355_SPIN_EVAL_ERROR"));
  });

  test("4. E0344 / E0355 / E0342 / E0340 边界精确分流", () => {
    // 直接非调用标量除零保持 E0344
    const divDirect = checkCodes(`const Z: i64 = 10 / 0`);
    assert.ok(divDirect.includes("E0344_NON_CONST_EXPR") && !divDirect.includes("E0355_SPIN_EVAL_ERROR"));
    // const fn 内部除零报 E0355
    const divFn = checkCodes(`const fn bad_div() -> i64 { return 10 / 0 }\nconst Z: i64 = bad_div()`);
    assert.ok(divFn.includes("E0355_SPIN_EVAL_ERROR"));
    // 顶层 const str 报 E0344
    const badStr = checkCodes(`const S: str = "abc"`);
    assert.ok(badStr.includes("E0344_NON_CONST_EXPR"));
    // const {} 捕获外层运行期形参报 E0344
    const cap = checkCodes(`const fn dbl(x: i32) -> i32 { return x * 2 }\npub fn f(rt: i32) -> i32 { return const { dbl(rt) } }`);
    assert.deepEqual(cap, ["E0344_NON_CONST_EXPR"]);
    // const <-> const fn 循环依赖报 E0342
    const cyc = checkCodes(`const A: i64 = get_a()\nconst fn get_a() -> i64 { return A }`);
    assert.ok(cyc.includes("E0342_CYCLIC_TYPE_OR_CONST"));
    // 泛型函数内 const { sizeof<T>() } 报 E0340
    const tq = checkCodes(`pub fn f<T>() -> usize { return const { sizeof<T>() } }`);
    assert.deepEqual(tq, ["E0340_INVALID_TYPE_QUERY_TARGET"]);
  });

  test("5. 浮点边界规范化（NaN 静默正 NaN、-0.0 符号保留、精确单次舍入 FMA）", () => {
    assert.deepEqual(checkCodes(CONST_FN_FLOAT_SRC), []);
    assert.equal(runFnRet(CONST_FN_FLOAT_SRC, "check_all"), "1");
  });

  test("6. 跨模块 .jni/.jn 配对：const 签名不匹配 E0114、.jni 禁体/禁 const {} 报 E0105、无体外部 const fn 报 E0355、跨模块 pub const = f(...) 正例", () => {
    withTempDir((dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "cm"\nversion = "0.1.0"\n`);
      writeFileSync(join(dir, "lib.jni"), `\`\`\`jenny_decl\nmodule lib\npub const fn calc(x: i64) -> i64\npub const PRE: i64 = calc(6)\n\`\`\`\n`);
      writeFileSync(join(dir, "lib.jn"), `module lib\nconst BASE: i64 = 4\nconst fn h(y: i64) -> i64 { return y * 3 + BASE }\npub const fn calc(x: i64) -> i64 { return h(x) }\n`);
      const mainP = join(dir, "main.jn");
      writeFileSync(mainP, `module main\nimport lib\npub fn r1() -> i64 { return lib.PRE + const { lib.calc(2) } }\n`);
      const rOk = checkFile(mainP, false);
      assert.equal(rOk.errors, 0, `跨模块 const fn 应零错，实得 ${rOk.errors}`);

      // 无体外部 const fn -> E0355
      writeFileSync(join(dir, "ext.jni"), `\`\`\`jenny_decl\nmodule ext\npub const fn ghost(x: i64) -> i64\n\`\`\`\n`);
      const mainBad = join(dir, "main_bad.jn");
      writeFileSync(mainBad, `module main_bad\nimport ext\nconst X: i64 = ext.ghost(1)\n`);
      const rBad = checkFile(mainBad, false);
      const badDiags = rBad.current.segs.flatMap((s) => s.diagnostics);
      assert.ok(badDiags.some((d) => d.code === "E0355_SPIN_EVAL_ERROR"), "无体外部 const fn 应报 E0355");
    });
  });

  test("7. G-65 TargetConfig 完整映射：x86 / arm / freebsd 推导与未知 triple 失败关闭", () => {
    const tX86 = resolveTargetConfig(8, { targetTriple: "i686-pc-windows-msvc" });
    assert.deepEqual(tX86.targetArch, { kind: "ok", value: "x86" });
    assert.equal(tX86.targetPointerWidth, 32);
    assert.deepEqual(tX86.targetOs, { kind: "ok", value: "windows" });

    const tArm = resolveTargetConfig(8, { targetTriple: "armv7-unknown-linux-gnueabihf" });
    assert.deepEqual(tArm.targetArch, { kind: "ok", value: "arm" });
    assert.equal(tArm.targetPointerWidth, 32);
    assert.deepEqual(tArm.targetOs, { kind: "ok", value: "linux" });

    const tFbsd = resolveTargetConfig(8, { targetTriple: "x86_64-unknown-freebsd" });
    assert.deepEqual(tFbsd.targetArch, { kind: "ok", value: "x86_64" });
    assert.equal(tFbsd.targetPointerWidth, 64);
    assert.deepEqual(tFbsd.targetOs, { kind: "ok", value: "freebsd" });

    const tMips = parseTargetTriple("mips-unknown-linux-gnu");
    assert.equal(tMips.arch?.kind, "unsupported");
    const cfg = resolveTargetConfig(8, { targetTriple: "x86_64-unknown-solaris" });
    assert.equal(cfg.targetOs.kind, "unsupported");
  });

  test("8. 系统性 const { f(...) } == f(...) 等价差分守卫（自动扫描 E0355-P* 正例语料与 const_fn_tests，含嵌套 fill 数组/复合赋值/.pN/OwnExpr，64/32 位 jrt）", () => {
    const progs = collectSystematicConstParityPrograms();
    assert.ok(progs.length >= 5, `至少应覆盖 5 个系统性差分程序，实得 ${progs.length}`);
    let totalChecks = 0;
    for (const p of progs) {
      assert.deepEqual(checkCodes(p.src, 8), [], `${p.id} (64-bit) 应零诊断`);
      assert.deepEqual(checkCodes(p.src, 4), [], `${p.id} (32-bit) 应零诊断`);
      assert.equal(runFnRet(p.src, "__const_parity_entry", 8), String(p.checkedCount), `${p.id} (64-bit) const==runtime 断言失败`);
      assert.equal(runFnRet(p.src, "__const_parity_entry", 4), String(p.checkedCount), `${p.id} (32-bit) const==runtime 断言失败`);
      totalChecks += p.checkedCount;
    }
    assert.ok(totalChecks >= 20, `系统性差分至少覆盖 20 条 const==runtime 对照，实得 ${totalChecks}`);
  });

  return passed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = runConstFnTests();
  console.log(`\n${n} 个 S3-Spin-3 const fn / const {} 专项自检用例全部通过。`);
}

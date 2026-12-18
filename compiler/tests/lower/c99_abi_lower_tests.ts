// ============================================================================
// tests/lower/c99_abi_lower_tests —— C99-0 物理 ABI 布局、调用约定、D343/清理与单态化回归套件（regress E49）
//
// 依据：docs/handoff/T-20261207-c99-0-abi-lower.md §3.5、§5；
//       docs/log/tasks/T-20261207-c99-0-abi-lower.md（设计卡 FC-1 ～ FC-16）。
// 零模块级可变状态（符合 E37 / tsconfig strict）。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { cConstPtr } from "../../src/backend/c99/context.ts";
import { runC99CoreTests } from "../c99/core_tests.ts";
import { runC99DomainsModulesTests } from "../c99/domains_modules_tests.ts";
import { runC99P0SafetyTests } from "../c99/p0_safety_tests.ts";
import { runC99P1aLowerTests } from "../c99/p1a_lower_tests.ts";
import { runC99P1bCodegenTests } from "../c99/p1b_codegen_tests.ts";
import { runStdFound2aTests } from "../c99/std_found_2a_tests.ts";
import { runStdFound2bTests } from "../c99/std_found_2b_tests.ts";
import { runStdBugfix1Tests } from "../c99/std_bugfix_1_tests.ts";
import { runStdBugfix2Tests } from "../c99/std_bugfix_2_tests.ts";
import { runP39InlineBufTests } from "../c99/p39_inline_buf_tests.ts";
import { runP23bP392IterFnTests } from "../c99/p23b_p39_2_iter_fn_tests.ts";
import { runP062FmtInterpTests } from "../c99/p06_2_fmt_interp_tests.ts";
import { runD487MonoIsizeHeadkeyTests } from "../c99/d487_mono_isize_headkey_tests.ts";
import { runD491ConstRecvMethodTests } from "../c99/d491_const_recv_method_tests.ts";
import { runD494AliasHeadArgsTests } from "../c99/d494_alias_head_args_tests.ts";
import { runD495FnTypeImplOverlapTests } from "../c99/d495_fn_type_impl_overlap_tests.ts";
import { runD496TraitConstParamRebindTests } from "../c99/d496_trait_const_param_rebind_tests.ts";
import { runD512JrtRpatSliceDynTests } from "../c99/d512_jrt_rpat_slice_dyn_tests.ts";
import { runD516TraitContractConstShadowTests } from "../c99/d516_trait_contract_const_shadow_tests.ts";
import type {
  EnumDecl,
  ErrorDecl,
  Expr,
  FnDecl,
  ModuleFile,
  Stmt,
  StructDecl,
  TraitDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
} from "../../src/core/ast.ts";
import { hostOfImpl, isDropHook } from "../../src/core/drop_hook.ts";
import { coreOf } from "../../src/core/lower.ts";
import type { CoreType } from "../../src/core/types.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import {
  analyzeBuildCfg,
  buildErrorRegistry,
  collectMonoProgram,
  createMangleTable,
  emitLayoutStaticAssertUnit,
  LayoutRegistry,
  lowerModuleCleanup,
  lowerParamAbi,
  lowerReturnAbi,
  lowerTypeLayout,
  LowerUnsupportedError,
  mangleSymbol,
  renderBuildCfgHeader,
  type CLayoutDesc,
} from "../../src/backend/lower/index.ts";
import {
  buildCoreDropEffEnv,
  buildLowerDropEffEnv,
  coreTypeToDropQuery,
  decomposeDropEff,
  queryDropFlags,
} from "../../src/sema/drop_eff.ts";
import { classifyTypeExprPlacement } from "../../src/sema/param_placement.ts";
import { baseIndex, type PredIndex } from "../../src/sema/predicates.ts";
import {
  evalLayout,
  evalNullableLayoutDetail,
  evalStructOffsets,
  evalTupleLayoutDetail,
  type TypeQueryContext,
} from "../../src/sema/type_id.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "../../src/sema/type_names.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
import { placeCanEscape } from "../../src/verify/borrow_cfg/types.ts";

const SP = { file: "<e49>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };

interface Toolchain {
  readonly cc: string;
  readonly kind: "clang" | "gcc";
  readonly isWin: boolean;
}

function runCmd(cmd: string, args: readonly string[]): { readonly ok: boolean; readonly code: number | null; readonly stdout: string; readonly stderr: string } {
  const r = spawnSync(cmd, [...args], { encoding: "utf8", windowsHide: true });
  return {
    ok: r.error === undefined && r.status === 0,
    code: r.status,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
  };
}

function detectCompiler(): Toolchain | null {
  const isWin = process.platform === "win32";
  const envCc = process.env["JENNY_CC"];
  const candidates: string[] = [];
  if (envCc !== undefined && envCc.trim() !== "") candidates.push(envCc.trim());
  if (isWin) {
    candidates.push("clang", "C:\\Tools\\LLVM\\bin\\clang.exe", "gcc", "C:\\msys2\\ucrt64\\bin\\gcc.exe");
  } else {
    candidates.push("clang", "gcc");
  }
  for (const cc of candidates) {
    if ((cc.includes("\\") || cc.includes("/")) && !existsSync(cc)) continue;
    const probe = runCmd(cc, ["--version"]);
    if (probe.ok) {
      const out = `${probe.stdout}\n${probe.stderr}`.toLowerCase();
      return { cc, kind: out.includes("clang") ? "clang" : "gcc", isWin };
    }
  }
  return null;
}

function probe32BitFlags(tc: Toolchain, tmp: string): readonly string[] | null {
  const flagSets: readonly (readonly string[])[] = tc.isWin
    ? [["--target=i686-pc-windows-msvc"]]
    : [["-m32"]];
  const probeC = join(tmp, "probe32.c");
  writeFileSync(probeC, "#include <stdint.h>\n_Static_assert(sizeof(void*) == 4, \"32\");\nint main(void) { return 0; }\n", "utf8");
  for (const flags of flagSets) {
    const outObj = join(tmp, "probe32.o");
    const r = runCmd(tc.cc, ["-c", "-std=c11", ...flags, probeC, "-o", outObj]);
    if (r.ok) return flags;
  }
  return null;
}

function checkZeroDiagSource(code: string, filename = "e49_fixture.jn"): {
  readonly file: ModuleFile;
  readonly query64: TypeQueryContext;
  readonly query32: TypeQueryContext;
  readonly predIndex: PredIndex;
  readonly typeAliases: Map<string, TypeAliasDecl>;
  readonly hasUserDrop: (name: string) => boolean;
} {
  const tmp = mkdtempSync(join(tmpdir(), "jenny_e49_src_"));
  try {
    const p = join(tmp, filename);
    writeFileSync(p, code, "utf8");
    const rep = checkFile(p, true);
    const allDiags = [
      ...rep.current.segs.flatMap((s) => s.diagnostics),
      ...rep.paired.map((m) => m.diag),
    ];
    const errs = allDiags.filter((d) => d.code === null || !d.code.startsWith("W"));
    assert.equal(
      rep.errors,
      0,
      `E49 夹具 ${filename} 前置 jenny check 必须零错误，实得：\n${errs.map((e) => `${e.code ?? "PARSE"}: ${e.message}`).join("\n")}`,
    );
    assert.ok(rep.current.segs.length > 0, `E49 夹具 ${filename} 无代码段`);
    const core = coreOf(rep.current.segs[0]!.ast);
    return buildContextsFromCore(core);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function buildContextsFromCore(core: ModuleFile): {
  readonly file: ModuleFile;
  readonly query64: TypeQueryContext;
  readonly query32: TypeQueryContext;
  readonly predIndex: PredIndex;
  readonly typeAliases: Map<string, TypeAliasDecl>;
  readonly hasUserDrop: (name: string) => boolean;
} {
  const mk = modKeyIn(core, "<main>");
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl>();
  const errors = new Map<string, ErrorDecl>();
  const allEnums = new Map<string, EnumDecl | ErrorDecl>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const traits = new Map<string, TraitDecl>();
  const methods = new Map<string, FnDecl>();
  const userDrops = new Set<string>();

  for (const it of core.items) {
    if (it.kind === "StructDecl") {
      const un = unameOfKey(declKeyOfDecl(mk, it.name));
      structs.set(un, it);
      structs.set(it.name, it);
    } else if (it.kind === "EnumDecl") {
      const un = unameOfKey(declKeyOfDecl(mk, it.name));
      enums.set(un, it);
      enums.set(it.name, it);
      allEnums.set(un, it);
      allEnums.set(it.name, it);
    } else if (it.kind === "ErrorDecl") {
      const un = unameOfKey(declKeyOfDecl(mk, it.name));
      errors.set(un, it);
      errors.set(it.name, it);
      allEnums.set(un, it);
      allEnums.set(it.name, it);
    } else if (it.kind === "TypeAliasDecl") {
      const un = unameOfKey(declKeyOfDecl(mk, it.name));
      typeAliases.set(un, it);
      typeAliases.set(it.name, it);
    } else if (it.kind === "TraitDecl") {
      const un = unameOfKey(declKeyOfDecl(mk, it.name));
      traits.set(un, it);
      traits.set(it.name, it);
    } else if (it.kind === "ImplDecl") {
      const host = hostOfImpl(it);
      const owner = it.forType !== null && it.forType.kind === "TypeName" ? nomName(it.forType) : nomName(it.target);
      for (const m of it.members) {
        if (m.kind === "FnDecl") {
          methods.set(`${owner}.${m.name}`, m);
          if (isDropHook(m, host)) userDrops.add(owner);
        }
      }
    }
  }

  const predIndex = baseIndex({ structs, enums: allEnums, typeAliases, traits, methods });
  const query64: TypeQueryContext = { targetPtrBytes: 8, structs, enums, errors };
  const query32: TypeQueryContext = { targetPtrBytes: 4, structs, enums, errors };
  return {
    file: core,
    query64,
    query32,
    predIndex,
    typeAliases,
    hasUserDrop: (n) => userDrops.has(n),
  };
}

function parseTypeText(srcType: string): TypeExpr {
  const { tokens, diagnostics: lexDiags } = lex(`fn _p(x: ${srcType}) -> void {}\n`, "<type>");
  assert.equal(lexDiags.length, 0, `类型文本词法失败：${srcType}`);
  const { file, diagnostics } = parseTokens(tokens, "<type>");
  assert.equal(diagnostics.length, 0, `类型文本解析失败：${srcType}`);
  const ast = coreOf(file);
  const fn = ast.items.find((i): i is FnDecl => i.kind === "FnDecl")!;
  return fn.params[0]!.type!;
}

function parseReturnSpec(retText: string) {
  const { tokens, diagnostics: lexDiags } = lex(`fn _r() -> ${retText} {}\n`, "<ret>");
  assert.equal(lexDiags.length, 0, `返回签名词法失败：${retText}`);
  const { file, diagnostics } = parseTokens(tokens, "<ret>");
  assert.equal(diagnostics.length, 0, `返回签名解析失败：${retText}`);
  const ast = coreOf(file);
  const fn = ast.items.find((i): i is FnDecl => i.kind === "FnDecl")!;
  return fn.ret!;
}

// ============================================================================
// 测试用例集
// ============================================================================

interface TestResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

function runAll(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..", "..", "..");
  const rtDir = join(repoRoot, "runtime", "c99");
  const tc = detectCompiler();
  if (tc === null) {
    // FC-16：宿主完全没有 C 编译器时必须失败退出 1
    console.error("E49 失败（FC-16）：未探测到可用 Clang 或 GCC 编译器（可通过 JENNY_CC 指定）");
    process.exit(1);
  }

  const tmp = mkdtempSync(join(tmpdir(), "jenny_e49_cc_"));
  const flags32 = probe32BitFlags(tc, tmp);
  if (flags32 === null) {
    // 核对补充 (d)：宿主不支持真 32 位目标时输出显式跳过日志行，绝不静默
    console.log(`[E49] 提示：宿主编译器 ${tc.cc} 不支持 32 位编译目标（-m32 / i686），跳过真 32 位 C _Static_assert 编译（32 位 TS 布局公式单测照常执行）`);
  } else {
    console.log(`[E49] 工具链就绪：${tc.cc} (${tc.kind})，64 位 + 真 32 位 (${flags32.join(" ")}) 双档编译验真`);
  }

  const results: TestResult[] = [];
  const runTest = (name: string, fn: () => void): void => {
    try {
      fn();
      results.push({ name, ok: true, detail: "ok" });
    } catch (err) {
      results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  // ---- 1. 真 C 编译器 64 位 + 真 32 位 _Static_assert 全量布局核验 ----
  runTest("T01 布局引擎：64/32 位真 C _Static_assert（runtime/c99 全部 13 公共结构体 + Jenny 复合类型全矩阵）", () => {
    const fixture = checkZeroDiagSource(`
pub trait Show {
  fn show(self) -> i64
}
pub error AppErr {
  NotFound,
  Msg(String),
}
pub struct Node {
  pub v: i64,
}
impl Show for Node {
  pub fn show(self) -> i64 { return self.v }
}
pub struct Empty {}
pub struct ReorderGc {
  pub a: u8,
  pub n: i64,
  pub g: gc Node,
  pub b: bool,
  pub c: u32,
  pub g2: gc? Node,
}
pub struct WithZst {
  pub a: i64,
  pub z: Empty,
}
pub struct WithZstArr {
  pub b: u8,
  pub z: [0]i64,
}
pub struct PlainStruct {
  pub x: i32,
  pub y: u8,
}
pub struct BigStruct {
  pub a: i64,
  pub b: i64,
  pub c: i64,
}
pub struct BoxPair<A, B> {
  pub first: A,
  pub second: B,
}
pub enum Color {
  Red,
  Green,
  Blue,
}
pub enum PayloadEnum {
  EmptyV,
  Num(i64),
  Rec { flag: bool, val_n: i64 },
}
pub enum ZstEnum {
  OnlyZst(Empty),
}
fn main() -> i64 { return 0 }
`);

    const typeTexts = [
      "bool", "u8", "i16", "u32", "f32", "char", "i64", "u64", "f64", "isize", "usize",
      "String", "str", "literal", "AnyError", "AppErr", "BumpArena",
      "Vec<i64>", "SlotBuf<u32>", "Range<i64>", "SlotPut<i64>",
      "InlineBuf<i64, 0>", "InlineBuf<u8, 0>", "InlineBuf<u8, 3>", "InlineBuf<Empty, 4>", "InlineBuf<i64, 4>",
      "heap Node", "gc Node", "gc(weak) Node", "handle Node", "handle(own) Node",
      "borrow Node", "arena PlainStruct", "arena []PlainStruct", "arena str",
      "heap dyn Show", "gc dyn Show",
      "fn(i64) -> i64", "heap fn(i64) -> i64", "gc fn(i64) -> i64",
      "[]i64", "mut []u8", "[4]u16", "[0]i64",
      "Empty", "ReorderGc", "WithZst", "WithZstArr", "PlainStruct", "BigStruct",
      "BoxPair<u8, i64>", "(u8, i64, gc Node, bool)",
      "Color", "PayloadEnum", "ZstEnum",
      // 全部空位优化 T?
      "heap? Node", "gc? Node", "String?", "str?", "literal?",
      "[]? i64", "mut []? u8", "(fn(i64) -> i64)?",
      "heap? dyn Show", "gc? dyn Show", "handle(own)? Node",
      "bool?", "char?", "Ordering?", "FaultCode?", "Color?",
      // 全部带外标签 T?
      "i64?", "u8?", "Empty?", "PlainStruct?", "PayloadEnum?",
    ];

    const resultSpecs = ["void ! AppErr", "i32 ! AppErr", "Empty ! AppErr", "BigStruct ! AppErr"];

    for (const ptrBytes of [8, 4] as const) {
      const q = ptrBytes === 8 ? fixture.query64 : fixture.query32;
      const reg = new LayoutRegistry({ query: q, typeAliases: fixture.typeAliases });
      const descs: CLayoutDesc[] = [];

      for (const tt of typeTexts) {
        const ty = parseTypeText(tt);
        const d = reg.lower(ty);
        const expected = evalLayout(ty, q)!;
        assert.ok(expected !== null, `evalLayout(${tt}, P=${ptrBytes}) 不应为 null`);
        assert.equal(d.logicalSize, expected.size, `logicalSize(${tt}, P=${ptrBytes})`);
        assert.equal(d.align, expected.align, `align(${tt}, P=${ptrBytes})`);
        descs.push(d);
      }

      for (const rs of resultSpecs) {
        const ret = parseReturnSpec(rs);
        const resTy: TypeExpr = { kind: "TypeResult", ok: ret.type, error: ret.error!, span: SP };
        const d = reg.lower(resTy);
        const expected = evalLayout(resTy, q)!;
        assert.equal(d.logicalSize, expected.size, `result logicalSize(${rs}, P=${ptrBytes})`);
        assert.equal(d.align, expected.align, `result align(${rs}, P=${ptrBytes})`);
        descs.push(d);
      }

      // P39-1：核验 InlineBuf<T, N> 在 64/32 位下的精确 (size, align) 与零长度/ZST 无 data[0] 策略
      const ibI64_0 = reg.lower(parseTypeText("InlineBuf<i64, 0>"));
      const ibU8_0 = reg.lower(parseTypeText("InlineBuf<u8, 0>"));
      const ibU8_3 = reg.lower(parseTypeText("InlineBuf<u8, 3>"));
      const ibZst_4 = reg.lower(parseTypeText("InlineBuf<Empty, 4>"));
      assert.equal(ibI64_0.cTypeDef?.includes("data["), false, "InlineBuf<i64, 0> 不得发 data[0]");
      assert.equal(ibU8_0.cTypeDef?.includes("data["), false, "InlineBuf<u8, 0> 不得发 data[0]");
      assert.equal(ibZst_4.cTypeDef?.includes("data["), false, "InlineBuf<Empty, 4> ZST 不得发 data 数组");
      if (ptrBytes === 8) {
        assert.deepEqual([ibI64_0.logicalSize, ibI64_0.align], [8, 8], "64 位 InlineBuf<i64, 0>");
        assert.deepEqual([ibU8_0.logicalSize, ibU8_0.align], [8, 8], "64 位 InlineBuf<u8, 0>");
        assert.deepEqual([ibU8_3.logicalSize, ibU8_3.align], [16, 8], "64 位 InlineBuf<u8, 3>");
        assert.deepEqual([ibZst_4.logicalSize, ibZst_4.align], [8, 8], "64 位 InlineBuf<Empty, 4>");
      } else {
        assert.deepEqual([ibI64_0.logicalSize, ibI64_0.align], [8, 8], "32 位 InlineBuf<i64, 0>");
        assert.deepEqual([ibU8_0.logicalSize, ibU8_0.align], [4, 4], "32 位 InlineBuf<u8, 0>");
        assert.deepEqual([ibU8_3.logicalSize, ibU8_3.align], [8, 4], "32 位 InlineBuf<u8, 3>");
        assert.deepEqual([ibZst_4.logicalSize, ibZst_4.align], [4, 4], "32 位 InlineBuf<Empty, 4>");
      }

      // 校验 R02 §4 字段重排 + is_direct_gc 同对齐分组（g, g2 须位于同对齐组 n 之前）
      const reorderDesc = reg.lower(parseTypeText("ReorderGc"));
      const physOrder = reorderDesc.fields!.map((f) => f.name);
      if (ptrBytes === 8) {
        // 64 位下 g(8,gc), g2(8,gc), n(8,non-gc), c(4), a(1), b(1)
        assert.deepEqual(physOrder, ["g", "g2", "n", "c", "a", "b"], "64 位 ReorderGc 物理字段顺序");
      } else {
        // 32 位下 n(8), g(4,gc), g2(4,gc), c(4,non-gc), a(1), b(1)
        assert.deepEqual(physOrder, ["n", "g", "g2", "c", "a", "b"], "32 位 ReorderGc 物理字段顺序");
      }

      // 校验空位优化精确分类
      assert.equal(reg.lower(parseTypeText("heap? Node")).niche, "ptr_null");
      assert.equal(reg.lower(parseTypeText("String?")).niche, "fat_ptr_null");
      assert.equal(reg.lower(parseTypeText("heap? dyn Show")).niche, "vtable_null");
      assert.equal(reg.lower(parseTypeText("handle(own)? Node")).niche, "handle_idx_max");
      assert.equal(reg.lower(parseTypeText("bool?")).niche, "bool_2");
      assert.equal(reg.lower(parseTypeText("char?")).niche, "char_0x110000");
      assert.equal(reg.lower(parseTypeText("Color?")).niche, "enum_tag_n");
      assert.equal(reg.lower(parseTypeText("i64?")).niche, null);
      assert.equal(reg.lower(parseTypeText("Empty?")).logicalSize, 1);
      assert.equal(reg.lower(parseTypeText("Empty")).isZst, true);
      assert.equal(reg.lower(parseTypeText("Empty")).cSize, 1);
      assert.equal(reg.lower(parseTypeText("WithZst")).logicalSize, 8);
      assert.equal(reg.lower(parseTypeText("WithZstArr")).logicalSize, 8);
      assert.equal(reg.lower(parseTypeText("WithZstArr")).align, 8);

      // 生成 C11 _Static_assert 源程序并交真 C 编译器编译（64 位必跑，32 位按宿主能力）
      const cSrc = emitLayoutStaticAssertUnit(reg.allInTopoOrder(), ptrBytes, { includeRuntimeAbiChecks: true, emitMain: true });
      const cFile = join(tmp, `layout_check_${ptrBytes}bit.c`);
      writeFileSync(cFile, cSrc, "utf8");

      if (ptrBytes === 8) {
        const bin = join(tmp, `layout_check_64${tc.isWin ? ".exe" : ""}`);
        const comp = runCmd(tc.cc, ["-std=c11", "-Wall", "-Wextra", "-Werror", `-I${rtDir}`, cFile, "-o", bin]);
        assert.ok(comp.ok, `64 位 C _Static_assert 编译失败：\n${comp.stderr || comp.stdout}`);
        const exec = runCmd(bin, []);
        assert.ok(exec.ok, `64 位 _Static_assert 可执行程序运行失败：code=${exec.code}`);
      } else if (flags32 !== null) {
        const obj32 = join(tmp, "layout_check_32.o");
        const comp32 = runCmd(tc.cc, ["-c", "-std=c11", "-Wall", "-Wextra", "-Werror", ...flags32, `-I${rtDir}`, cFile, "-o", obj32]);
        assert.ok(comp32.ok, `真 32 位 (${flags32.join(" ")}) C _Static_assert 编译失败：\n${comp32.stderr || comp32.stdout}`);
      }
    }
  });

  // ---- 2. 3 项 type_id.ts 连带修复 + FC-1/FC-3 失败关闭断言 ----
  runTest("T02 布局连带修复与失败关闭：BumpArena 16B/12B、同名异源枚举 nomName 空位、元组 gc 排序、FC-1/FC-3", () => {
    // 连带修复 1：未预装载内建时 BumpArena 精确为 16B (64位) / 12B (32位)
    const emptyCtx64: TypeQueryContext = { targetPtrBytes: 8, structs: new Map(), enums: new Map(), errors: new Map() };
    const emptyCtx32: TypeQueryContext = { targetPtrBytes: 4, structs: new Map(), enums: new Map(), errors: new Map() };
    const baTy = parseTypeText("BumpArena");
    assert.deepEqual(evalLayout(baTy, emptyCtx64), { size: 16, align: 8 });
    assert.deepEqual(evalLayout(baTy, emptyCtx32), { size: 12, align: 4 });

    // 连带修复 2：同名异源枚举经 nomName 在 evalNullableLayoutDetail 命中空位优化
    const enDecl: EnumDecl = {
      kind: "EnumDecl",
      attrs: [],
      vis: "pub",
      name: "Mode",
      typeParams: [],
      variants: [
        { kind: "VariantDecl", name: "A", tuplePayload: null, recordPayload: null, message: null, span: SP },
        { kind: "VariantDecl", name: "B", tuplePayload: null, recordPayload: null, message: null, span: SP },
      ],
      span: SP,
    };
    const enumUniqueName = "Mode~lib·m";
    const modCtx: TypeQueryContext = {
      targetPtrBytes: 8,
      structs: new Map(),
      enums: new Map([[enumUniqueName, enDecl]]),
      errors: new Map(),
    };
    const keyedType: TypeName = {
      kind: "TypeName",
      path: ["m", "Mode"],
      segArgs: [[], []],
      declKey: "lib.m:Mode",
      declSegs: 2,
      span: SP,
    };
    // 构造无冲突 nomName 场景：直接在 enums 注册 nomName(keyedType)
    const actualNom = nomName(keyedType);
    const modCtx2: TypeQueryContext = {
      targetPtrBytes: 8,
      structs: new Map(),
      enums: new Map([[actualNom, enDecl]]),
      errors: new Map(),
    };
    const nd = evalNullableLayoutDetail(keyedType, { size: 1, align: 1 }, modCtx2);
    assert.equal(nd.niche, "enum_tag_n");
    assert.equal(nd.size, 1);
    void modCtx;

    // 连带修复 3：元组按 is_direct_gc 重排（64 位下 p1: gc i64 排在 p0: i64 之前）
    const tupDetail = evalTupleLayoutDetail([parseTypeText("i64"), parseTypeText("gc i64")], emptyCtx64)!;
    assert.deepEqual(tupDetail.fields.map((f) => f.name), ["p1", "p0"]);
    assert.equal(tupDetail.fields[0]!.isDirectGc, true);

    // FC-1：void / never / 裸 dyn / 未实例化类型形参必须抛 LAYOUT_UNRESOLVED
    const reg = new LayoutRegistry({ query: emptyCtx64, typeParams: new Set(["T"]) });
    for (const bad of ["void", "never", "T"]) {
      assert.throws(
        () => reg.lower(parseTypeText(bad)),
        (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_UNRESOLVED",
        `期望 ${bad} 抛 LAYOUT_UNRESOLVED`,
      );
    }
    const bareDyn: TypeExpr = { kind: "TypeDyn", mode: null, target: { kind: "TypeName", path: ["Show"], segArgs: [[]], span: SP }, span: SP };
    assert.throws(
      () => reg.lower(bareDyn),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_UNRESOLVED",
    );

    // FC-3：直接值递归环 struct Bad { next: Bad } 必须抛 LAYOUT_CYCLIC_VALUE
    const badStruct: StructDecl = {
      kind: "StructDecl",
      attrs: [],
      vis: null,
      name: "Bad",
      typeParams: [],
      members: [
        { kind: "FieldDecl", vis: null, name: "next", type: parseTypeText("Bad"), default: null, span: SP },
      ],
      span: SP,
    };
    const cycCtx: TypeQueryContext = { targetPtrBytes: 8, structs: new Map([["Bad", badStruct]]), enums: new Map(), errors: new Map() };
    assert.throws(
      () => lowerTypeLayout(parseTypeText("Bad"), { query: cycCtx }),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_CYCLIC_VALUE",
    );
  });

  // ---- 3. ABI 映射 + 24 种形态与 placeCanEscape 1:1 双侧交叉对照 + Mangler ----
  runTest("T03 调用约定与 placeCanEscape 1:1 交叉对照（24 形态，含 AnyError/heap fn/unknown/视图+String/泛型 T）", () => {
    const fixture = checkZeroDiagSource(`
pub trait Show {
  fn show(self) -> i64
}
pub error TrivialErr {
  BadCode(i32),
}
pub error NodeErr {
  WithMsg(String),
}
pub struct Node {
  pub v: i64,
}
impl Show for Node {
  pub fn show(self) -> i64 { return self.v }
}
pub struct TrivSmall {
  pub a: i64,
  pub b: i64,
}
pub struct TrivLarge {
  pub a: i64,
  pub b: i64,
  pub c: i64,
}
pub struct NonTriv16 {
  pub buf: [8]u8,
  pub h: heap i64,
}
pub struct PureViewRec {
  pub s: []i64,
}
pub struct ViewWithStr {
  pub s: []i64,
  pub name: String,
}
fn main() -> i64 { return 0 }
`);

    const bc = buildBorrowCfg(fixture.file);
    const abiCtx64 = {
      layoutRegistry: new LayoutRegistry({ query: fixture.query64, typeAliases: fixture.typeAliases }),
      predIndex: fixture.predIndex,
      typeAliases: fixture.typeAliases,
    };
    const abiCtx32 = {
      layoutRegistry: new LayoutRegistry({ query: fixture.query32, typeAliases: fixture.typeAliases }),
      predIndex: fixture.predIndex,
      typeAliases: fixture.typeAliases,
    };

    interface CrossCase {
      readonly label: string;
      readonly mode: "mut" | "own" | null;
      readonly typeText: string;
      readonly coreType: CoreType;
      readonly declaredGeneric?: boolean;
      readonly expectCanEscape: boolean;
      readonly expectPass64: "by_value" | "by_const_ptr" | "by_mut_ptr";
      readonly expectPass32: "by_value" | "by_const_ptr" | "by_mut_ptr";
      readonly expectWidth64?: number;
      readonly expectWidth32?: number;
    }

    const cases: readonly CrossCase[] = [
      { label: "i64 read", mode: null, typeText: "i64", coreType: { kind: "name", name: "i64", args: [] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "i64 mut", mode: "mut", typeText: "i64", coreType: { kind: "name", name: "i64", args: [] }, expectCanEscape: true, expectPass64: "by_mut_ptr", expectPass32: "by_mut_ptr" },
      { label: "i64 own", mode: "own", typeText: "i64", coreType: { kind: "name", name: "i64", args: [] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "TrivSmall(16B) read", mode: null, typeText: "TrivSmall", coreType: { kind: "name", name: "TrivSmall", args: [] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_const_ptr" },
      { label: "TrivLarge(24B) read", mode: null, typeText: "TrivLarge", coreType: { kind: "name", name: "TrivLarge", args: [] }, expectCanEscape: false, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "[64]u8 read", mode: null, typeText: "[64]u8", coreType: { kind: "array", elem: { kind: "name", name: "u8", args: [] }, len: "64" }, expectCanEscape: false, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "NonTriv16(<=2P UniqueMove) read", mode: null, typeText: "NonTriv16", coreType: { kind: "name", name: "NonTriv16", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "Vec<i64> read", mode: null, typeText: "Vec<i64>", coreType: { kind: "name", name: "Vec", args: [{ kind: "name", name: "i64", args: [] }] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "BumpArena read", mode: null, typeText: "BumpArena", coreType: { kind: "name", name: "BumpArena", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "AnyError read（确认项 1）", mode: null, typeText: "AnyError", coreType: { kind: "name", name: "AnyError", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "NodeErr read（确认项 1）", mode: null, typeText: "NodeErr", coreType: { kind: "name", name: "NodeErr", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "TrivialErr read（确认项 1）", mode: null, typeText: "TrivialErr", coreType: { kind: "name", name: "TrivialErr", args: [] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_const_ptr" },
      { label: "String read（Q2=A/D425：caller_place 传 const jn_str_t* 防 dyn 悬垂）", mode: null, typeText: "String", coreType: { kind: "name", name: "String", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "heap Node read（三项例外）", mode: null, typeText: "heap Node", coreType: { kind: "star", inner: { kind: "name", name: "Node", args: [] } }, expectCanEscape: true, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "gc Node read（三项例外）", mode: null, typeText: "gc Node", coreType: { kind: "name", name: "<gc>", args: [{ kind: "name", name: "Node", args: [] }] }, expectCanEscape: true, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "heap dyn Show read（三项例外）", mode: null, typeText: "heap dyn Show", coreType: { kind: "star", inner: { kind: "name", name: "dyn", args: [{ kind: "name", name: "Show", args: [] }] } }, expectCanEscape: true, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "heap fn read（确认项 2：实测 3P 宽度 24B/12B）", mode: null, typeText: "heap fn(i64) -> i64", coreType: { kind: "star", inner: { kind: "closure", params: [{ kind: "name", name: "i64", args: [] }], modes: [null], ret: { kind: "name", name: "i64", args: [] } } }, expectCanEscape: true, expectPass64: "by_value", expectPass32: "by_value", expectWidth64: 24, expectWidth32: 12 },
      { label: "dyn Show read", mode: null, typeText: "dyn Show", coreType: { kind: "name", name: "dyn", args: [{ kind: "name", name: "Show", args: [] }] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "mut dyn Show read", mode: null, typeText: "mut dyn Show", coreType: { kind: "name", name: "mutdyn", args: [{ kind: "name", name: "Show", args: [] }] }, expectCanEscape: true, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "PureViewRec read（纯视图）", mode: null, typeText: "PureViewRec", coreType: { kind: "name", name: "PureViewRec", args: [] }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "ViewWithStr read（视图+String）", mode: null, typeText: "ViewWithStr", coreType: { kind: "name", name: "ViewWithStr", args: [] }, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "[]i64 read", mode: null, typeText: "[]i64", coreType: { kind: "slice", elem: { kind: "name", name: "i64", args: [] } }, expectCanEscape: false, expectPass64: "by_value", expectPass32: "by_value" },
      { label: "arena []TrivSmall(24B/16B) read", mode: null, typeText: "arena []TrivSmall", coreType: { kind: "name", name: "<arena_slice>", args: [{ kind: "name", name: "TrivSmall", args: [] }] }, expectCanEscape: false, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
      { label: "泛型声明位 T 单态化为 i64", mode: null, typeText: "i64", coreType: { kind: "name", name: "T", args: [] }, declaredGeneric: true, expectCanEscape: true, expectPass64: "by_const_ptr", expectPass32: "by_const_ptr" },
    ];

    const tpSet = new Set(["T"]);
    for (const c of cases) {
      const bcEscape = placeCanEscape(bc, { mode: c.mode, ty: c.coreType }, tpSet);
      assert.equal(bcEscape, c.expectCanEscape, `placeCanEscape(${c.label})`);

      const abi64 = lowerParamAbi(
        { name: "p", mode: c.mode, concreteType: parseTypeText(c.typeText), declaredAsTypeParamOrAssoc: c.declaredGeneric },
        abiCtx64,
      );
      const abi32 = lowerParamAbi(
        { name: "p", mode: c.mode, concreteType: parseTypeText(c.typeText), declaredAsTypeParamOrAssoc: c.declaredGeneric },
        abiCtx32,
      );

      assert.equal(abi64.placement === "caller_place", bcEscape, `64 位落点与 placeCanEscape 1:1 一致：${c.label}`);
      assert.equal(abi32.placement === "caller_place", bcEscape, `32 位落点与 placeCanEscape 1:1 一致：${c.label}`);
      assert.equal(abi64.passKind, c.expectPass64, `64 位传参方式：${c.label}`);
      assert.equal(abi32.passKind, c.expectPass32, `32 位传参方式：${c.label}`);
      if (c.expectWidth64 !== undefined) assert.equal(abi64.passByteWidth, c.expectWidth64, `64 位传值宽度：${c.label}`);
      if (c.expectWidth32 !== undefined) assert.equal(abi32.passByteWidth, c.expectWidth32, `32 位传值宽度：${c.label}`);
    }

    // 必守检查：unknown 在 placeCanEscape 中恒为 false（不放宽 E0207），而 abi.ts 显式抛 ABI_UNRESOLVED_TYPE
    assert.equal(placeCanEscape(bc, { mode: null, ty: { kind: "unknown" } }, tpSet), false);
    const unkTy: TypeExpr = { kind: "TypeName", path: ["<unknown>"], segArgs: [[]], span: SP };
    const unkPl = classifyTypeExprPlacement(unkTy, null, { predIndex: fixture.predIndex });
    assert.equal(unkPl.placement, "callee_copy");
    assert.equal(unkPl.unresolved, true);
    assert.throws(
      () => lowerParamAbi({ name: "u", mode: null, concreteType: unkTy }, abiCtx64),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "ABI_UNRESOLVED_TYPE",
    );

    // 关联类型投影在 placeCanEscape 恒为 true，在 abi.ts 遇到未归一抽象投影抛 ABI_UNRESOLVED_TYPE
    assert.equal(placeCanEscape(bc, { mode: null, ty: { kind: "name", name: "<assoc:T.Item>", args: [] } }, tpSet), true);
    const absProj: TypeExpr = { kind: "TypeName", path: ["T", "Item"], segArgs: [[], []], span: SP };
    assert.throws(
      () => lowerParamAbi({ name: "a", mode: null, concreteType: absProj }, abiCtx64),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "ABI_UNRESOLVED_TYPE",
    );

    // lowerReturnAbi 校验
    const retVoidErr = lowerReturnAbi(parseReturnSpec("void ! TrivialErr"), abiCtx64);
    assert.equal(retVoidErr.isResult, true);
    assert.equal(retVoidErr.cReturnType, "jn_error_t");
    const retBigErr = lowerReturnAbi(parseReturnSpec("TrivLarge ! TrivialErr"), abiCtx64);
    assert.equal(retBigErr.layout!.logicalSize, 32);

    // Mangler 合法性、Unicode、保留字规避、超长嵌套与碰撞失败关闭（FC-5）
    const mt = createMangleTable();
    const s1 = mt.mangle({ pkgModKey: "path:.::main", declKind: "fn", name: "int" });
    const s2 = mt.mangle({ pkgModKey: "path:.::main", declKind: "fn", name: "_Atomic" });
    const s3 = mt.mangle({ pkgModKey: "path:.::mod_a", declKind: "fn", name: "计算", monoTypeArgs: ["Vec<Pair<i64,String>>"] });
    const s4 = mt.mangle({ pkgModKey: "path:.::mod_b", declKind: "fn", name: "计算", monoTypeArgs: ["Vec<Pair<i64,String>>"] });
    for (const s of [s1, s2, s3, s4]) {
      assert.match(s, /^jn_[A-Za-z0-9_]+$/);
      assert.ok(s.length <= 64, `mangled 长度受控：${s}`);
    }
    assert.notEqual(s3, s4, "同名异源模块 mangled 必不同");
    assert.equal(s3, mangleSymbol({ pkgModKey: "path:.::mod_a", declKind: "fn", name: "计算", monoTypeArgs: ["Vec<Pair<i64,String>>"] }), "mangle 确定性");

    // 碰撞失败关闭
    const mtCol = createMangleTable();
    const targetIdent = mangleSymbol({ pkgModKey: "m", declKind: "fn", name: "foo" });
    mtCol.registerRawForTest(targetIdent, "fake_different_proto");
    assert.throws(
      () => mtCol.mangle({ pkgModKey: "m", declKind: "fn", name: "foo" }),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "MANGLE_COLLISION",
    );
  });

  // ---- 4. D343 统一入口回归 + ownership_checker 5 类语句临时值现状保持对照 ----
  runTest("T04 D343 单一 DropEff 入口与 ownership_checker 5 类语句临时值现状保持对照", () => {
    const fixture = checkZeroDiagSource(`
pub struct Res {
  pub fd: i64,
}
impl Res {
  pub fn drop(own self) -> void {}
}
pub struct Wrap<T> {
  pub inner: T,
}
pub struct Fo<T> {
  pub v: T,
}
pub struct W<T> {
  pub v: T,
}
pub struct DummyTag<T> {
  pub tag: i64,
}
pub struct RecNode {
  pub next: heap? RecNode,
  pub r: Res,
}
pub type ResAlias = Wrap<Res>
fn main() -> i64 { return 0 }
`);

    const lowerEnv = buildLowerDropEffEnv({
      structs: fixture.query64.structs,
      enums: fixture.query64.enums,
      rawTypeAliases: fixture.typeAliases,
      hasUserDrop: fixture.hasUserDrop,
    });

    // R04 §5.4 传递带用户 drop 钩子（必须为 true）
    for (const pos of ["Res", "heap Res", "handle(own) Res", "Vec<Res>", "SlotBuf<Res>", "Wrap<Res>", "ResAlias", "RecNode", "Res?", "[2]Res", "(i64, Res)"]) {
      const f = queryDropFlags(parseTypeText(pos), lowerEnv);
      assert.equal(f.hasUserDrop, true, `R04 §5.4 hasUserDrop(${pos}) 必须为 true`);
      assert.equal(f.structuralUserDrop, true, `structuralUserDrop(${pos}) 必须为 true`);
    }

    // 核对线必守 5 类语句临时值对照：R04 §5.4 hasUserDrop=false，但 structuralUserDrop=true（保持 E0202 触发集不变）
    const bc = buildBorrowCfg(fixture.file);
    const coreEnv = buildCoreDropEffEnv(bc);
    const fiveCases: readonly [string, TypeExpr, CoreType][] = [
      ["borrow Res", parseTypeText("borrow Res"), { kind: "name", name: "<borrow>", args: [{ kind: "name", name: "Res", args: [] }] }],
      ["handle Res", parseTypeText("handle Res"), { kind: "name", name: "<handle>", args: [{ kind: "name", name: "Res", args: [] }] }],
      ["[]Res", parseTypeText("[]Res"), { kind: "slice", elem: { kind: "name", name: "Res", args: [] } }],
      ["gc Res", parseTypeText("gc Res"), { kind: "name", name: "<gc>", args: [{ kind: "name", name: "Res", args: [] }] }],
      ["DummyTag<Res>", parseTypeText("DummyTag<Res>"), { kind: "name", name: "DummyTag", args: [{ kind: "name", name: "Res", args: [] }] }],
    ];

    for (const [label, tyExpr, coreTy] of fiveCases) {
      const fromExpr = queryDropFlags(tyExpr, lowerEnv);
      assert.equal(fromExpr.hasUserDrop, false, `R04 §5.4 DropEff(${label}) 必须为 false`);
      assert.equal(fromExpr.structuralUserDrop, true, `TypeExpr structuralUserDrop(${label}) 必须为 true`);

      const fromCore = decomposeDropEff(coreTypeToDropQuery(coreTy), coreEnv, {
        tps: new Set(),
        depth: 0,
        seen: [],
        via: [],
        includeStructural: true,
      });
      assert.equal(fromCore.hasUserDrop, false, `CoreType DropEff(${label}) 必须为 false`);
      assert.equal(fromCore.structuralUserDrop, true, `CoreType structuralUserDrop(${label}) 必须为 true（保持 E0202 现状）`);
    }

    // 递归类型断环（无 Res 的自递归不死循环且返回 false）
    const cycOnly: StructDecl = {
      kind: "StructDecl",
      attrs: [],
      vis: null,
      name: "PlainList",
      typeParams: [],
      members: [{ kind: "FieldDecl", vis: null, name: "next", type: parseTypeText("heap? PlainList"), default: null, span: SP }],
      span: SP,
    };
    const cycEnv = buildLowerDropEffEnv({
      structs: new Map([["PlainList", cycOnly]]),
      enums: new Map(),
      hasUserDrop: () => false,
    });
    const cycRes = queryDropFlags(parseTypeText("PlainList"), cycEnv);
    assert.equal(cycRes.hasUserDrop, false);
    assert.equal(cycRes.needsRuntimeRelease, true);

    // D397 回归锁（1）：structuralUserDrop 单元形态——同名泛型不同实参 (Fo<i64>, Fo<Res>) 与嵌套 W<W<Res>>
    // 含纯结构性穿透对照 (Fo<i64>, Fo<gc Res>)，验证防环键按实例区分且不跨兄弟污染
    const d397UnitCases: readonly {
      readonly label: string;
      readonly tyExpr: TypeExpr;
      readonly coreTy: CoreType;
      readonly expectDropEff: boolean;
    }[] = [
      {
        label: "(Fo<i64>, Fo<Res>)",
        tyExpr: parseTypeText("(Fo<i64>, Fo<Res>)"),
        coreTy: {
          kind: "tuple",
          items: [
            { kind: "name", name: "Fo", args: [{ kind: "name", name: "i64", args: [] }] },
            { kind: "name", name: "Fo", args: [{ kind: "name", name: "Res", args: [] }] },
          ],
        },
        expectDropEff: true,
      },
      {
        label: "W<W<Res>>",
        tyExpr: parseTypeText("W<W<Res>>"),
        coreTy: {
          kind: "name",
          name: "W",
          args: [{ kind: "name", name: "W", args: [{ kind: "name", name: "Res", args: [] }] }],
        },
        expectDropEff: true,
      },
      {
        label: "(Fo<i64>, Fo<gc Res>)",
        tyExpr: parseTypeText("(Fo<i64>, Fo<gc Res>)"),
        coreTy: {
          kind: "tuple",
          items: [
            { kind: "name", name: "Fo", args: [{ kind: "name", name: "i64", args: [] }] },
            { kind: "name", name: "Fo", args: [{ kind: "name", name: "<gc>", args: [{ kind: "name", name: "Res", args: [] }] }] },
          ],
        },
        expectDropEff: false,
      },
    ];
    for (const c of d397UnitCases) {
      const fromExpr = queryDropFlags(c.tyExpr, lowerEnv);
      assert.equal(fromExpr.hasUserDrop, c.expectDropEff, `D397 TypeExpr hasUserDrop(${c.label})`);
      assert.equal(fromExpr.structuralUserDrop, true, `D397 TypeExpr structuralUserDrop(${c.label}) 必须为 true`);

      const fromCore = decomposeDropEff(coreTypeToDropQuery(c.coreTy), coreEnv, {
        tps: new Set(),
        depth: 0,
        seen: [],
        via: [],
        includeStructural: true,
      });
      assert.equal(fromCore.hasUserDrop, c.expectDropEff, `D397 CoreType hasUserDrop(${c.label})`);
      assert.equal(fromCore.structuralUserDrop, true, `D397 CoreType structuralUserDrop(${c.label}) 必须为 true`);
    }

    // D397 回归锁（2）：端到端检查器验证 d397_tuple_same_generic.jn 与 d397_struct_same_generic.jn 均报 E0202
    // （2026-12-14 Q1=B：原探针随 v0.2 归档迁入只读归档目录，测试改为内置夹具源码，严守归档不作活跃夹具引用）
    const d397Probes: readonly [string, string][] = [
      [
        "d397_tuple_same_generic.jn",
        [
          "struct S { s: []i64 }",
          "trait Rd { fn r(self) -> i64 }",
          "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
          "struct W<T> { v: T }",
          "impl<T: Rd> W<T> { pub fn drop(own self) { assert(self.v.r() == 7) } }",
          "struct Fo<T> { v: T }",
          "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(own 7); return a }",
          "fn mk2(s: []i64) -> (Fo<i64>, Fo<W<S>>) { return (Fo<i64> { v: 1 }, Fo<W<S>> { v: W<S> { v: S { s: s } } }) }",
          "fn mk1(s: []i64) -> Fo<W<S>> { return Fo<W<S>> { v: W<S> { v: S { s: s } } } }",
          "fn u2(t: (Fo<i64>, Fo<W<S>>)) -> i64 { return 1 }",
          "fn kv(own v: Vec<i64>) -> i64 { return 1 }",
          "fn tk1(t: Fo<W<S>>, own v: Vec<i64>) -> i64 { return 1 }",
          "fn f() -> i64 {",
          "  var a: Vec<i64> = mkv7()",
          "  val k: i64 = u2(mk2(a.as_slice())) + kv(own a)",
          "  return k",
          "}",
          "fn main() -> void { val r: i64 = f() }",
        ].join("\n"),
      ],
      [
        "d397_struct_same_generic.jn",
        [
          "struct S { s: []i64 }",
          "trait Rd { fn r(self) -> i64 }",
          "impl Rd for S { fn r(self) -> i64 { return self.s[0] } }",
          "struct W<T> { v: T }",
          "impl<T: Rd> W<T> { pub fn drop(own self) { assert(self.v.r() == 7) } }",
          "struct Fo<T> { v: T }",
          "fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(own 7); return a }",
          "struct Pr { a: Fo<i64>, b: Fo<W<S>> }",
          "fn mk2(s: []i64) -> Pr { return Pr { a: Fo<i64> { v: 1 }, b: Fo<W<S>> { v: W<S> { v: S { s: s } } } } }",
          "fn mk1(s: []i64) -> Fo<W<S>> { return Fo<W<S>> { v: W<S> { v: S { s: s } } } }",
          "fn u2(t: Pr) -> i64 { return 1 }",
          "fn kv(own v: Vec<i64>) -> i64 { return 1 }",
          "fn tk1(t: Fo<W<S>>, own v: Vec<i64>) -> i64 { return 1 }",
          "fn f() -> i64 {",
          "  var a: Vec<i64> = mkv7()",
          "  val k: i64 = u2(mk2(a.as_slice())) + kv(own a)",
          "  return k",
          "}",
          "fn main() -> void { val r: i64 = f() }",
        ].join("\n"),
      ],
    ];
    const probeDir = mkdtempSync(join(tmpdir(), "jenny-d397-probes-"));
    try {
      for (const [probeName, probeSrc] of d397Probes) {
        const probePath = join(probeDir, probeName);
        writeFileSync(probePath, probeSrc, "utf8");
        const rep = checkFile(probePath, true);
        const codes = [
          ...rep.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code ?? "PARSE")),
          ...rep.paired.map((m) => m.diag.code ?? "PARSE"),
        ];
        assert.ok(
          codes.some((code) => code.startsWith("E0202")),
          `D397 端到端探针 ${probeName} 必须报 E0202，实得：[${codes.join(", ")}]`,
        );
      }
    } finally {
      rmSync(probeDir, { recursive: true, force: true });
    }
  });

  // ---- 5. cleanup.ts：词法 LIFO、跨层退出、drop/own 失活、φ-Join、三步覆写、构造事务与 FC-7/FC-10 ----
  runTest("T05 cleanup.ts：词法 LIFO、drop/own 失活、φ-Join、三步覆写、构造事务中途 ? 逆序回滚与 FC-7/FC-10", () => {
    const fixture = checkZeroDiagSource(`
pub error IoErr {
  Fail,
}
pub struct Res {
  pub id: i64,
}
impl Res {
  pub fn drop(own self) -> void {}
}
pub struct Pair {
  pub a: Res,
  pub b: Res,
}
fn mk_res(id: i64) -> Res {
  return Res { id: id }
}
fn may_fail(flag: bool) -> Res ! IoErr {
  if flag {
    raise IoErr.Fail
  }
  return Res { id: 9 }
}
fn test_lifo_and_return(flag: bool) -> Res ! IoErr {
  val r1: Res = mk_res(1)
  val r2: Res = mk_res(2)
  if flag {
    return r1
  }
  drop r2
  return r1
}
fn test_overwrite() -> void {
  var r: Res = mk_res(1)
  r = mk_res(2)
  drop r
  r = mk_res(3)
}
fn test_txn(flag: bool) -> Pair ! IoErr {
  return Pair { a: mk_res(1), b: may_fail(flag)? }
}
fn test_phi_join(flag: bool) -> void {
  val r: Res = mk_res(1)
  if flag {
    drop r
  }
}
fn main() -> i64 { return 0 }
`);

    const cleaned = lowerModuleCleanup({
      files: [fixture.file],
      structs: fixture.query64.structs,
      enums: fixture.query64.enums,
      rawTypeAliases: fixture.typeAliases,
      hasUserDrop: fixture.hasUserDrop,
    });

    const getPlan = (name: string) => {
      for (const p of cleaned.plans.values()) {
        if (p.name === name) return p;
      }
      throw new Error(`找不到清理计划 ${name}`);
    };

    // 1. LIFO + return r1 排除 r1 只析构 r2 + drop r2 失活
    const pLifo = getPlan("test_lifo_and_return");
    assert.equal(pLifo.earlyExits.length, 2);
    const firstRet = pLifo.earlyExits[0]!;
    assert.equal(firstRet.kind, "return");
    assert.ok(firstRet.movedReturnBindingId?.endsWith("_r1"));
    assert.equal(firstRet.drops.length, 1);
    assert.ok(firstRet.drops[0]!.endsWith("_r2"), "return r1 仅析构 r2 不析构被移交的 r1");
    assert.equal(pLifo.dropStmts.length, 1);
    assert.equal(pLifo.dropStmts[0]!.targetName, "r2");
    const secondRet = pLifo.earlyExits[1]!;
    assert.equal(secondRet.drops.length, 0, "drop r2 后再 return r1 零残留析构");

    // 2. 三步覆写协议（Alive 时析构旧值，drop 后 Moved 态重赋 skipOldDrop=true）
    const pOw = getPlan("test_overwrite");
    assert.equal(pOw.overwrites.length, 2);
    assert.equal(pOw.overwrites[0]!.skipOldDrop, false);
    assert.deepEqual(pOw.overwrites[0]!.steps, [
      "eval_rhs_to_tmp",
      "locate_lhs_place",
      "move_old_and_write_new",
      "release_lhs_guards",
      "drop_old_tmp",
    ]);
    assert.equal(pOw.overwrites[1]!.skipOldDrop, true, "drop r 之后重赋值跳过旧值析构");

    // 3. 聚合构造事务：a 需析构 + b 含 ? 可能失败 -> 生成顺序临时槽与第 1 步失败逆序回滚 [0]
    const pTxn = getPlan("test_txn");
    assert.equal(pTxn.constructTxns.length, 1);
    const txn = pTxn.constructTxns[0]!;
    assert.equal(txn.slots.length, 2);
    assert.equal(txn.slots[0]!.tmpName, "__init_0");
    assert.equal(txn.slots[1]!.tmpName, "__init_1");
    assert.deepEqual(txn.rollbackOnStepFail[0], []);
    assert.deepEqual(txn.rollbackOnStepFail[1], [0], "b 失败时必须逆序清理已初始化的 a (槽 0)");

    // 4. φ-Join：仅 then 分支 drop r，在未消费分支补 phiJoinDrops
    const pPhi = getPlan("test_phi_join");
    assert.equal(pPhi.phiJoinDrops.length, 1);
    assert.ok(pPhi.phiJoinDrops[0]!.bindingId.endsWith("_r"));

    // 5. P-23b 放开 YieldStmt 清理降级 + FC-7 / FC-10 失败关闭：AwaitExpr / SpinExpr 显式抛 CLEANUP_UNSUPPORTED_*
    const makeFakeFn = (stmt: Stmt): ModuleFile => ({
      kind: "ModuleFile",
      module: null,
      items: [{
        kind: "FnDecl",
        attrs: [],
        vis: null,
        isAsync: false,
        isIter: false,
        name: "bad",
        typeParams: [],
        params: [],
        variadic: null,
        ret: null,
        mask: null,
        contracts: [],
        body: { kind: "Block", stmts: [stmt], tail: null, span: SP },
        span: SP,
      }],
      span: SP,
    });
    const lit0: Expr = { kind: "LiteralExpr", litKind: "int", value: "0", span: SP };
    const yieldClean = lowerModuleCleanup({ files: [makeFakeFn({ kind: "YieldStmt", value: lit0, span: SP })], structs: new Map(), enums: new Map(), hasUserDrop: () => false });
    assert.equal(yieldClean.plans.size, 1);
    assert.throws(
      () => lowerModuleCleanup({ files: [makeFakeFn({ kind: "ExprStmt", expr: { kind: "AwaitExpr", inner: lit0, span: SP }, span: SP })], structs: new Map(), enums: new Map(), hasUserDrop: () => false }),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "CLEANUP_UNSUPPORTED_EXPR",
    );
    assert.throws(
      () => lowerModuleCleanup({
        files: [makeFakeFn({
          kind: "ExprStmt",
          expr: { kind: "SpinExpr", form: "for", cond: null, forVar: "x", forIter: lit0, then: { kind: "Block", stmts: [], tail: lit0, span: SP }, elseBranch: null, span: SP },
          span: SP,
        })],
        structs: new Map(),
        enums: new Map(),
        hasUserDrop: () => false,
      }),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "CLEANUP_UNSUPPORTED_EXPR",
    );
    // S3-Spin-2：保留的普通泛型 `@spin if` 跳过 cond，按 IfExpr 同构生成两臂清理计划（不再抛 CLEANUP_UNSUPPORTED_EXPR）
    const spinIfPlan = lowerModuleCleanup({
      files: [makeFakeFn({
        kind: "ExprStmt",
        expr: {
          kind: "SpinExpr",
          form: "if",
          cond: {
            kind: "IsTestExpr",
            target: { kind: "IdentExpr", name: "T", span: SP },
            pattern: { kind: "PatternBinding", mode: null, name: "TrivialCopy", span: SP },
            span: SP,
          },
          then: { kind: "Block", stmts: [], tail: lit0, span: SP },
          elseBranch: { kind: "Block", stmts: [], tail: lit0, span: SP },
          span: SP,
        },
        span: SP,
      })],
      structs: new Map(),
      enums: new Map(),
      hasUserDrop: () => false,
    });
    assert.equal(spinIfPlan.plans.size, 1);

    // 6. 超过 64 槽聚合构造事务的多字位掩码（maskWords === 2）
    const manyItems: Expr[] = [];
    for (let i = 0; i < 66; i++) {
      manyItems.push({ kind: "CallExpr", callee: { kind: "IdentExpr", name: "mk", span: SP }, args: [], ty: parseTypeText("Res"), span: SP });
    }
    const bigPlan = lowerModuleCleanup({
      files: [makeFakeFn({ kind: "ExprStmt", expr: { kind: "TupleExpr", items: manyItems, span: SP }, span: SP })],
      structs: fixture.query64.structs,
      enums: fixture.query64.enums,
      hasUserDrop: fixture.hasUserDrop,
    });
    const bigFnPlan = [...bigPlan.plans.values()][0]!;
    assert.equal(bigFnPlan.constructTxns.length, 1);
    assert.equal(bigFnPlan.constructTxns[0]!.slots.length, 66);
    assert.equal(bigFnPlan.constructTxns[0]!.maskWords, 2, "66 槽聚合构造必须使用 2 个 64 位位掩码字");

    // 7. PlaceCall 左值覆写守卫标记与复合赋值 op= 受控例外（先 locate_lhs_once 再求值 rhs）
    const resExpr: Expr = { kind: "CallExpr", callee: { kind: "IdentExpr", name: "mk", span: SP }, args: [], ty: parseTypeText("Res"), span: SP };
    const placeAssign: Stmt = {
      kind: "AssignStmt",
      target: { kind: "LValue", base: "h", path: [{ kind: "PlaceCall", name: "get_mut", span: SP }, { kind: "field", name: "r", span: SP }], span: SP },
      op: "=",
      value: resExpr,
      span: SP,
    };
    const compoundAssign: Stmt = {
      kind: "AssignStmt",
      target: { kind: "LValue", base: "arr", path: [{ kind: "index", index: lit0, span: SP }], span: SP },
      op: "+=",
      value: resExpr,
      span: SP,
    };
    const specialOwPlan = lowerModuleCleanup({
      files: [{
        kind: "ModuleFile",
        module: null,
        items: [{
          kind: "FnDecl",
          attrs: [],
          vis: null,
          isAsync: false,
          isIter: false,
          name: "ow_special",
          typeParams: [],
          params: [],
          variadic: null,
          ret: null,
          mask: null,
          contracts: [],
          body: { kind: "Block", stmts: [placeAssign, compoundAssign], tail: null, span: SP },
          span: SP,
        }],
        span: SP,
      }],
      structs: fixture.query64.structs,
      enums: fixture.query64.enums,
      hasUserDrop: fixture.hasUserDrop,
    });
    const spOw = [...specialOwPlan.plans.values()][0]!;
    assert.equal(spOw.overwrites.length, 2);
    assert.equal(spOw.overwrites[0]!.hasPlaceCallGuard, true, "PlaceCall 左值必须标 hasPlaceCallGuard=true");
    assert.equal(spOw.overwrites[0]!.steps[3], "release_lhs_guards");
    assert.equal(spOw.overwrites[1]!.isCompoundOp, true, "op= 复合赋值必须标 isCompoundOp=true");
    assert.equal(spOw.overwrites[1]!.steps[0], "locate_lhs_once", "复合赋值必须先单次定位左值");
  });

  // ---- 6. mono.ts 单态化收集器（泛型/常量泛型/类型集/Trait默认/dyn 6槽/错误注册表/无限递归失败关闭） ----
  runTest("T06 mono.ts：泛型/常量泛型/类型集/Trait默认/自动合成/dyn 虚表/错误注册表与无限递归失败关闭", () => {
    const fixture = checkZeroDiagSource(`
pub error NetErr {
  Timeout,
  Reset,
}
pub trait Greet {
  fn greet(self) -> i64
  fn greet_twice(self) -> i64 {
    return self.greet() + self.greet()
  }
}
pub trait Consumable {
  fn finish(own self) -> i64
}
pub struct Boxed<T> {
  pub val_x: T,
}
pub struct FixedArr<T, const N: i64> {
  pub data: [N]T,
}
pub struct User {
  pub id: i64,
}
impl Greet for User {
  pub fn greet(self) -> i64 { return self.id }
}
impl Consumable for User {
  pub fn finish(own self) -> i64 { return self.id }
}
fn id_num<T: i64 | u32>(x: T) -> T {
  return x
}
fn use_dyn(d: dyn Greet) -> i64 {
  return d.greet()
}
fn use_consume(own d: heap dyn Consumable) -> i64 {
  return d.finish()
}
fn main() -> i64 ! NetErr {
  val b: Boxed<i64> = Boxed { val_x: 7 }
  val fa: FixedArr<u8, 4> = FixedArr { data: [1, 2, 3, 4] }
  val a: i64 = id_num(b.val_x)
  val c: u32 = id_num(3)
  val u: User = User { id: a + fa.data[0].as<i64>() + c.as<i64>() }
  val eq_ok: bool = u == u
  val h: u32 = u.hash()
  val d1: i64 = use_dyn(u)
  val t2: i64 = u.greet_twice()
  val hd: heap dyn Consumable = new heap User { id: 5 }
  val fin: i64 = use_consume(own hd)
  if !eq_ok { raise NetErr.Timeout }
  return d1 + t2 + fin + h.as<i64>()
}
`);

    const mono = collectMonoProgram({
      files: [fixture.file],
      query: fixture.query64,
      predIndex: fixture.predIndex,
      typeAliases: fixture.typeAliases,
    });

    // 泛型 struct + 常量泛型 struct 实例化
    assert.ok(mono.structs.some((s) => s.key === "Boxed<i64>"), "收集 Boxed<i64>");
    assert.ok(mono.structs.some((s) => s.key === "FixedArr<u8,#4>"), "收集常量泛型 FixedArr<u8,#4>");

    // 类型集 <T: i64 | u32> 两个具体单态化实例
    const idNumInsts = mono.fns.filter((f) => f.decl.name === "id_num");
    assert.equal(idNumInsts.length, 2, "id_num<i64> 与 id_num<u32> 双实例");

    // Trait 默认方法 greet_twice
    assert.ok(mono.fns.some((f) => f.decl.name === "greet_twice" && f.kind === "trait_default"), "收集 Trait 默认方法");

    // 自动合成 Eq 与 Hash（P-40 32 位契约；concreteTypeKey 携带模块身份前缀 "<main>:User"）
    assert.ok(mono.derivedTraits.some((d) => d.traitName === "Eq" && d.concreteTypeKey === "<main>:User"));
    const hashDerived = mono.derivedTraits.find((d) => d.traitName === "Hash" && d.concreteTypeKey === "<main>:User");
    assert.ok(hashDerived !== undefined && hashDerived.hashContractBits === 32);

    // 6 槽 dyn 虚表收集（含 own self consume thunk）
    const vtGreet = mono.vtables.find((v) => v.traitKey === "Greet" && v.concreteTypeKey === "<main>:User");
    assert.ok(vtGreet !== undefined);
    assert.equal(vtGreet.needsTraceFn, vtGreet.needsDetachFn);
    assert.equal(vtGreet.needsTraceFn, false);
    const vtCons = mono.vtables.find((v) => v.traitKey === "Consumable" && v.concreteTypeKey === "<main>:User");
    assert.ok(vtCons !== undefined);
    assert.equal(vtCons.methods[0]!.needsConsumeThunk, true);

    // __jn_error_registry 严格 u64 升序
    assert.ok(mono.errorRegistry.length >= 2);
    for (let i = 1; i < mono.errorRegistry.length; i++) {
      assert.ok(mono.errorRegistry[i - 1]!.code < mono.errorRegistry[i]!.code, "错误注册表严格升序");
    }

    // FC-12：无界递归单态化失败关闭（fn inf<T>() { inf<Vec<T>>() }）
    const infCode = `
fn inf<T>(x: i64) -> i64 {
  if x == 0 { return 0 }
  val v: Vec<T> = Vec.new()
  drop v
  return inf(x - 1)
}
fn main() -> i64 { return inf(1) }
`;
    // 构造显式递归实例化 AST（直接模拟 fn loop_t<T>() { loop_t<Vec<T>>() } 的 inst.call.dictArgs）
    const infSrc = `fn loop_t<T>() -> i64 { return loop_t() }\nfn main() -> i64 { return loop_t() }\n`;
    const parsedInf = parseTokens(lex(infSrc, "<inf>").tokens, "<inf>");
    const infCore = coreOf(parsedInf.file);
    const loopFn = infCore.items[0] as FnDecl;
    const mainFn = infCore.items[1] as FnDecl;
    const retInLoop = loopFn.body!.stmts[0]!;
    assert.equal(retInLoop.kind, "ReturnStmt");
    const callInLoop = retInLoop.value!;
    (callInLoop as { inst?: unknown }).inst = {
      call: {
        recvTy: null,
        implArgs: [],
        dictArgs: [parseTypeText("Vec<T>")],
        recvDicts: false,
      },
    };
    const retInMain = mainFn.body!.stmts[0]!;
    assert.equal(retInMain.kind, "ReturnStmt");
    (retInMain.value! as { inst?: unknown }).inst = {
      call: {
        recvTy: null,
        implArgs: [],
        dictArgs: [parseTypeText("i64")],
        recvDicts: false,
      },
    };
    const infCtx = buildContextsFromCore(infCore);
    assert.throws(
      () =>
        collectMonoProgram({
          files: [infCore],
          query: infCtx.query64,
          predIndex: infCtx.predIndex,
          limits: { maxDepth: 8 },
        }),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "MONO_RECURSION_LIMIT",
    );

    // FC-13：错误码碰撞失败关闭测试（注入同码哈希函数，验证两不同变体必抛 ERROR_CODE_COLLISION）
    const e1: ErrorDecl = {
      kind: "ErrorDecl",
      attrs: [],
      vis: "pub",
      name: "ErrA",
      variants: [{ kind: "VariantDecl", name: "V", tuplePayload: null, recordPayload: null, message: null, span: SP }],
      span: SP,
    };
    const e2: ErrorDecl = {
      kind: "ErrorDecl",
      attrs: [],
      vis: "pub",
      name: "ErrB",
      variants: [{ kind: "VariantDecl", name: "V", tuplePayload: null, recordPayload: null, message: null, span: SP }],
      span: SP,
    };
    const regOk = buildErrorRegistry(new Set(["NetErr", "BoundsError"]), new Map([["NetErr", { modKey: "<main>", decl: fixture.query64.errors.get("NetErr")! }]]));
    assert.ok(regOk.length >= 3);
    assert.throws(
      () =>
        buildErrorRegistry(
          new Set(["ErrA", "ErrB"]),
          new Map([
            ["ErrA", { modKey: "<main>", decl: e1 }],
            ["ErrB", { modKey: "<main>", decl: e2 }],
          ]),
          undefined,
          () => 0x123456789abcdef0n,
        ),
      (err: unknown) => err instanceof LowerUnsupportedError && err.code === "ERROR_CODE_COLLISION",
      "不同错误变体算出相同 64 位错误码时必须抛出 ERROR_CODE_COLLISION",
    );
  });

  // ---- 7. jenny_build_cfg.h 7 项裁剪宏全组合矩阵 + 真 C 编译器包含验证 ----
  runTest("T07 jenny_build_cfg.h：7 项裁剪宏全矩阵 + R-2=A 单线程失败关闭 + 真 C 编译包含 rt_config.h", () => {
    const emptyUsage = {
      usesFrameStack: false,
      usesArena: false,
      usesHandle: false,
      usesGc: false,
      hasExportC: false,
      hasImportC: false,
      hasThreadEnter: false,
      hasAsyncOrConcurrency: false,
      hasTlsOrShared: false,
    };

    // 纯同步无高级域程序
    const cfgMin = analyzeBuildCfg(emptyUsage);
    assert.equal(cfgMin.JENNY_RT_SINGLE_THREADED, 1);
    assert.equal(cfgMin.JENNY_RT_ENABLE_FIBER, 0);
    assert.equal(cfgMin.JENNY_RT_ENABLE_FRAME_STACK, 0);
    assert.equal(cfgMin.JENNY_RT_ENABLE_ARENA, 0);
    assert.equal(cfgMin.JENNY_RT_ENABLE_HANDLE, 0);
    assert.equal(cfgMin.JENNY_RT_GC_MODE, 0);

    // R-2=A 全部多线程触发源均强制 SINGLE_THREADED = 0
    assert.equal(analyzeBuildCfg(emptyUsage, { buildTarget: "staticlib" }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg(emptyUsage, { buildTarget: "cdylib" }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg(emptyUsage, { forceSingleThreaded: false }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg({ ...emptyUsage, hasExportC: true }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg({ ...emptyUsage, hasImportC: true }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg({ ...emptyUsage, hasThreadEnter: true }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg({ ...emptyUsage, hasAsyncOrConcurrency: true }).JENNY_RT_SINGLE_THREADED, 0);
    assert.equal(analyzeBuildCfg({ ...emptyUsage, hasTlsOrShared: true }).JENNY_RT_SINGLE_THREADED, 0);

    // GC 4 档映射
    const gcUsage = { ...emptyUsage, usesGc: true, usesFrameStack: true, usesArena: true, usesHandle: true };
    assert.equal(analyzeBuildCfg(gcUsage, { gcPolicy: "forbid" }).JENNY_RT_GC_MODE, 0);
    assert.equal(analyzeBuildCfg(gcUsage, { gcPolicy: "rc_only", release: true }).JENNY_RT_GC_MODE, 1);
    assert.equal(analyzeBuildCfg(gcUsage, { gcPolicy: "rc_only", release: false }).JENNY_RT_GC_MODE, 2);
    assert.equal(analyzeBuildCfg(gcUsage, { gcPolicy: "cyclic", auditGc: true, goldenStream: true, auditAlloc: true }).JENNY_RT_GC_MODE, 3);
    const fullCfg = analyzeBuildCfg(gcUsage, { gcPolicy: "cyclic", auditGc: true, goldenStream: true, auditAlloc: true });
    assert.equal(fullCfg.JENNY_RT_AUDIT_GC, 1);
    assert.equal(fullCfg.JENNY_RT_GOLDEN_STREAM, 1);
    assert.equal(fullCfg.JENNY_RT_AUDIT_ALLOC, 1);

    // 将 renderBuildCfgHeader 输出写为 jenny_build_cfg.h 并经 rt_config.h JENNY_RT_USE_BUILD_CFG 真 C 编译验真
    const cfgDir = join(tmp, "cfg_inc");
    const cfgHeaderPath = join(tmp, "jenny_build_cfg.h");
    writeFileSync(cfgHeaderPath, renderBuildCfgHeader(fullCfg), "utf8");
    const useCfgC = join(tmp, "test_build_cfg.c");
    writeFileSync(
      useCfgC,
      [
        `#define JENNY_RT_USE_BUILD_CFG 1`,
        `#include "jn_rt.h"`,
        `_Static_assert(JENNY_RT_SINGLE_THREADED == 1, "st");`,
        `_Static_assert(JENNY_RT_ENABLE_FIBER == 0, "fiber");`,
        `_Static_assert(JENNY_RT_ENABLE_FRAME_STACK == 1, "stack");`,
        `_Static_assert(JENNY_RT_ENABLE_ARENA == 1, "arena");`,
        `_Static_assert(JENNY_RT_ENABLE_HANDLE == 1, "handle");`,
        `_Static_assert(JENNY_RT_GC_MODE == 3, "gc");`,
        `_Static_assert(JENNY_RT_AUDIT_GC == 1, "audit_gc");`,
        `_Static_assert(JENNY_RT_GOLDEN_STREAM == 1, "golden");`,
        `_Static_assert(JENNY_RT_AUDIT_ALLOC == 1, "audit_alloc");`,
        `int main(void) { return 0; }`,
      ].join("\n"),
      "utf8",
    );
    const obj = join(tmp, "test_build_cfg.o");
    const comp = runCmd(tc.cc, ["-c", "-std=c11", "-Wall", "-Wextra", "-Werror", `-I${tmp}`, `-I${rtDir}`, useCfgC, "-o", obj]);
    assert.ok(comp.ok, `renderBuildCfgHeader 真 C 包含编译失败：\n${comp.stderr || comp.stdout}`);
    void cfgDir;
  });

  // ---- 8. D398 回归锁：跨包同名异源结构体与枚举布局 + 真 C _Static_assert + 32 位前端贯通 ----
  runTest("T08 D398 回归锁：跨包同名异源 struct/enum 布局 + 真 C _Static_assert + 32 位前端检查", () => {
    const d398Dir = join(tmp, "d398_pkg");
    const pbDir = join(d398Dir, "pb");
    mkdirSync(pbDir, { recursive: true });
    writeFileSync(
      join(d398Dir, "Tapestry.toml"),
      `[package]\nname = "case"\n\n[dependencies]\npb = { path = "pb" }\n`,
      "utf8",
    );
    writeFileSync(join(pbDir, "Tapestry.toml"), `[package]\nname = "pb"\n`, "utf8");
    writeFileSync(
      join(pbDir, "pkg.jni"),
      [
        "```jenny_decl",
        "module pb",
        "",
        "pub struct Node { pub v: i64, pub w: i64 }",
        "pub struct Wrap { pub n: Node }",
        "pub enum Msg { Pair(i64, i64), Tag }",
        "pub struct Holder { pub m: Msg }",
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    const mainPath = join(d398Dir, "case.jn");
    writeFileSync(
      mainPath,
      [
        "module case",
        "import pb",
        "",
        "struct Node { inner: pb.Wrap, k: u8 }",
        "enum Msg { Wrapped(pb.Holder), Empty }",
        "",
        "fn check_sizes() -> i64 {",
        "  val s_node: i64 = sizeof<Node>().as<i64>()",
        "  val s_wrap: i64 = sizeof<pb.Wrap>().as<i64>()",
        "  val s_msg: i64 = sizeof<Msg>().as<i64>()",
        "  val s_holder: i64 = sizeof<pb.Holder>().as<i64>()",
        "  return s_node + s_wrap + s_msg + s_holder",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const prep = prepareCheckedCoreProgram(mainPath, { targetPtrBytes: 8 });
    const d398Diags = prep.checks.flatMap((c) => [
      ...c.current.segs.flatMap((s) => s.diagnostics),
      ...c.paired.map((p) => p.diag),
    ]);
    assert.equal(prep.totalErrors, 0, `D398 双包夹具前置 check 必须零错误，实得：${d398Diags.map((d) => `${d.code}:${d.message}`).join("; ")}`);

    const structs = new Map<string, StructDecl>();
    const enums = new Map<string, EnumDecl>();
    const errors = new Map<string, ErrorDecl>();
    for (const f of prep.coreFiles) {
      const mk = modKeyIn(f, "<main>");
      for (const it of f.items) {
        if (it.kind === "StructDecl") {
          const un = unameOfKey(declKeyOfDecl(mk, it.name));
          structs.set(un, it);
        } else if (it.kind === "EnumDecl") {
          const un = unameOfKey(declKeyOfDecl(mk, it.name));
          enums.set(un, it);
        } else if (it.kind === "ErrorDecl") {
          const un = unameOfKey(declKeyOfDecl(mk, it.name));
          errors.set(un, it);
        }
      }
    }

    const entryCore = prep.coreFiles[0]!;
    const entryMk = modKeyIn(entryCore, "<main>");
    const mainNodeTy: TypeName = {
      kind: "TypeName",
      path: ["Node"],
      segArgs: [[]],
      declKey: declKeyOfDecl(entryMk, "Node"),
      declSegs: 1,
      span: SP,
    };
    const mainMsgTy: TypeName = {
      kind: "TypeName",
      path: ["Msg"],
      segArgs: [[]],
      declKey: declKeyOfDecl(entryMk, "Msg"),
      declSegs: 1,
      span: SP,
    };
    const pbCore = prep.coreFiles.find((f) => f !== entryCore)!;
    const pbMk = modKeyIn(pbCore, "<main>");
    const pbWrapTy: TypeName = {
      kind: "TypeName",
      path: ["pb", "Wrap"],
      segArgs: [[], []],
      declKey: declKeyOfDecl(pbMk, "Wrap"),
      declSegs: 2,
      span: SP,
    };
    const pbHolderTy: TypeName = {
      kind: "TypeName",
      path: ["pb", "Holder"],
      segArgs: [[], []],
      declKey: declKeyOfDecl(pbMk, "Holder"),
      declSegs: 2,
      span: SP,
    };

    const q64: TypeQueryContext = { targetPtrBytes: 8, structs, enums, errors };
    const lNode = evalLayout(mainNodeTy, q64);
    const lWrap = evalLayout(pbWrapTy, q64);
    const lHolder = evalLayout(pbHolderTy, q64);
    const lMsg = evalLayout(mainMsgTy, q64);
    assert.deepEqual(lWrap, { size: 16, align: 8 }, "pb.Wrap 应为 16B/a8");
    assert.deepEqual(lNode, { size: 24, align: 8 }, "D398 结构体：主包 Node 必须为 24B/a8，绝非误判递归得 16B");
    assert.deepEqual(lHolder, { size: 24, align: 8 }, "pb.Holder 应为 24B/a8");
    assert.deepEqual(lMsg, { size: 32, align: 8 }, "D398 枚举：主包 Msg 必须为 32B/a8，绝非误判递归得 16B");

    // 64 位与真 32 位 _Static_assert 双档编译验真
    const reg64 = new LayoutRegistry({ query: q64 });
    const dNode64 = reg64.lower(mainNodeTy);
    const dMsg64 = reg64.lower(mainMsgTy);
    assert.equal(dNode64.logicalSize, 24);
    assert.equal(dMsg64.logicalSize, 32);
    const sa64C = join(tmp, "d398_sa64.c");
    writeFileSync(sa64C, emitLayoutStaticAssertUnit(reg64.allInTopoOrder(), 8, { includeRuntimeAbiChecks: false }), "utf8");
    const comp64 = runCmd(tc.cc, ["-c", "-std=c11", "-Wall", "-Wextra", "-Werror", `-I${rtDir}`, sa64C, "-o", join(tmp, "d398_sa64.o")]);
    assert.ok(comp64.ok, `D398 64 位 _Static_assert 编译失败：\n${comp64.stderr || comp64.stdout}`);

    if (flags32 !== null) {
      const q32: TypeQueryContext = { targetPtrBytes: 4, structs, enums, errors };
      const reg32 = new LayoutRegistry({ query: q32 });
      assert.equal(reg32.lower(mainNodeTy).logicalSize, 24);
      assert.equal(reg32.lower(mainMsgTy).logicalSize, 32);
      const sa32C = join(tmp, "d398_sa32.c");
      writeFileSync(sa32C, emitLayoutStaticAssertUnit(reg32.allInTopoOrder(), 4, { includeRuntimeAbiChecks: false }), "utf8");
      const comp32 = runCmd(tc.cc, ["-c", "-std=c11", ...flags32, "-Wall", "-Wextra", "-Werror", `-I${rtDir}`, sa32C, "-o", join(tmp, "d398_sa32.o")]);
      assert.ok(comp32.ok, `D398 32 位 _Static_assert 编译失败：\n${comp32.stderr || comp32.stdout}`);
    }

    // 32 位前端贯通正反例（核对补充确认项 2：isize.BITS == 32、isize.MAX、val x: i32 = some_isize、val x: isize = some_i64 → E0345）
    const p32Ok = join(tmp, "t32_ok.jn");
    writeFileSync(
      p32Ok,
      [
        "const B: usize = isize.BITS",
        "const M: isize = isize.MAX",
        "const A: [isize.BITS]u8 = [32]u8 { fill: 0 }",
        "fn ok32(n: isize) -> i32 {",
        "  val x: i32 = n",
        "  val y: isize = x",
        "  return y",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    const r32Ok = checkFile(p32Ok, false, undefined, 4);
    assert.equal(r32Ok.errors, 0, `32 位透明别名正例必须零错误，实得：${JSON.stringify(r32Ok.current.segs.flatMap((s) => s.diagnostics))}`);

    const p32Narrow = join(tmp, "t32_narrow.jn");
    writeFileSync(
      p32Narrow,
      [
        "fn narrow(n: i64) -> isize {",
        "  val x: isize = n",
        "  return x",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    const r64Wide = checkFile(p32Narrow, false, undefined, 8);
    assert.equal(r64Wide.errors, 0, "64 位下 val x: isize = i64 必须零错误");
    const r32Narrow = checkFile(p32Narrow, false, undefined, 4);
    const r32Codes = r32Narrow.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(
      r32Codes.some((c) => c !== null && c.startsWith("E0345")),
      `32 位下 val x: isize = i64 必须报 E0345，实得：${JSON.stringify(r32Codes)}`,
    );
  });

  // -------------------------------------------------------------------------
  // T09：C99-2a 核心同步代码生成器、原生编译驱动与 CLI 端到端回归（C01–C13）
  // -------------------------------------------------------------------------
  runTest("T09 C99-2a 核心同步代码生成器、原生编译驱动与 CLI 端到端套件（13 项全绿）", () => {
    const summary = runC99CoreTests(true);
    assert.equal(summary.failed, 0, `C99-2a core_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T10：C99-2b 四类高级同步存储域、多模块 .h 防火墙与 D79/D138 端到端回归（D01–D10）
  // -------------------------------------------------------------------------
  runTest("T10 C99-2b 四类高级同步存储域、多模块 .h 防火墙与 D79/D138 端到端套件（10 项全绿）", () => {
    const summary = runC99DomainsModulesTests(true);
    assert.equal(summary.failed, 0, `C99-2b domains_modules_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T11：C99-P0 运行期内存安全与静默错码全清零端到端回归矩阵（P0_01–P0_10）
  // -------------------------------------------------------------------------
  runTest("T11 C99-P0 运行期内存安全与静默错码全清零端到端套件（9 组全绿）", () => {
    const summary = runC99P0SafetyTests(true);
    assert.equal(summary.failed, 0, `C99-P0 p0_safety_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T12：C99-P1a 中立层与 lower 单态化 / 布局闭环端到端回归矩阵（46 项 + 回归锁 + Q1/Ref-1b 探针）
  // -------------------------------------------------------------------------
  runTest("T12 C99-P1a 中立层与 lower 单态化/布局闭环端到端套件（61 项全绿）", () => {
    const summary = runC99P1aLowerTests(true);
    assert.equal(summary.failed, 0, `C99-P1a p1a_lower_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T13：C99-P1b backend/c99 代码生成收口、关闭 D411 与 REM-Q2 端到端回归矩阵
  // -------------------------------------------------------------------------
  runTest("T13 C99-P1b backend/c99 代码生成收口与 D411 关闭端到端套件（45 项全绿）", () => {
    const summary = runC99P1bCodegenTests(true);
    assert.equal(summary.failed, 0, `C99-P1b p1b_codegen_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T14：D436 只读指针唯一拼写入口与 -Werror=incompatible-pointer-types 守卫
  // -------------------------------------------------------------------------
  runTest("T14 D436 只读指针经 cConstPtr 唯一入口拼写，驱动把不兼容指针升级为错误", () => {
    assert.equal(cConstPtr("void*"), "void* const*", "指针类型的只读指针必须是 void* const*（不是 const void**）");
    assert.equal(cConstPtr("int64_t"), "int64_t const*");
    const c99Dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/backend/c99");
    const lowerDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/backend/lower");
    const scanFiles = [c99Dir, lowerDir].flatMap((d) => readdirSync(d).filter((n) => n.endsWith(".ts")).sort().map((n) => join(d, n)));
    const offenders: string[] = [];
    for (const path of scanFiles) {
      const normPath = path.replaceAll("\\", "/");
      const name = normPath.slice(normPath.indexOf("backend/"));
      const lines = readFileSync(path, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (name === "backend/lower/layout.ts" && line.includes("return `${cTypeName} const*`;")) return;
        if (/const \$\{[^{}]+\}\s*\*/.test(line) || /\$\{[^{}]+\}\s*const\s*\*/.test(line)) offenders.push(`${name}:${i + 1}: ${line.trim()}`);
      });
    }
    assert.deepEqual(offenders, [], "backend/c99、backend/lower 出现按字符串拼的只读指针（应改用 cConstPtr）：\n" + offenders.join("\n"));
    // 也不许从生成的 C 类型字符串反推语义（原 emit_stmt 用 cFieldType.startsWith("const ") 判指针捕获，换拼写即静默错码）
    const reparse: string[] = [];
    for (const path of scanFiles) {
      const normPath = path.replaceAll("\\", "/");
      const name = normPath.slice(normPath.indexOf("backend/"));
      readFileSync(path, "utf8").split("\n").forEach((line, i) => {
        if (/(?:TypeName|FieldType|cType)\.(?:startsWith|endsWith|includes)\("const/.test(line)) reparse.push(`${name}:${i + 1}: ${line.trim()}`);
      });
    }
    assert.deepEqual(reparse, [], "backend/c99 不得按 const 拼写反推 C 类型语义：\n" + reparse.join("\n"));
    const driverSrc = readFileSync(join(c99Dir, "driver.ts"), "utf8");
    assert.ok(driverSrc.includes('"-Werror=incompatible-pointer-types"'), "driver.ts 公共编译标志须含 -Werror=incompatible-pointer-types（Clang 默认只警告）");
  });

  // -------------------------------------------------------------------------
  // T15：Std-Found-2a 泛型、结构体不变式与类型集清障 8 项根治双端端到端套件（17 项全绿）
  // -------------------------------------------------------------------------
  runTest("T15 Std-Found-2a 八项根治双端端到端套件（D414~D418/D421/D440~D442，17 项全绿）", () => {
    const summary = runStdFound2aTests(true);
    assert.equal(summary.failed, 0, `Std-Found-2a std_found_2a_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T16：Std-Found-2b（P-42 v1.1）硬件内建真化 + 4 组 76 原语双端端到端套件（6 项全绿）
  // -------------------------------------------------------------------------
  runTest("T16 Std-Found-2b（P-42 v1.1）硬件内建真化与标量算术原语双端套件（6 项全绿）", () => {
    const summary = runStdFound2bTests(true);
    assert.equal(summary.failed, 0, `Std-Found-2b std_found_2b_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T17：标准库清障包 1（D429/D351/D443/D446/D449）双端端到端套件（13 项全绿）
  // -------------------------------------------------------------------------
  runTest("T17 标准库清障包 1（D429/D351/D443/D446/D449）双端回归套件（13 项全绿）", () => {
    const summary = runStdBugfix1Tests(true);
    assert.equal(summary.failed, 0, `std_bugfix_1_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T18：标准库清障包 2（D463/D464/h05_inv_pub）双端端到端套件（9 项全绿）
  // -------------------------------------------------------------------------
  runTest("T18 标准库清障包 2（D463/D464/h05_inv_pub）双端回归套件（9 项全绿）", () => {
    const summary = runStdBugfix2Tests(true);
    assert.equal(summary.failed, 0, `std_bugfix_2_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T19：P39-1 InlineBuf 边界/故障与 D394 标签分支双端端到端套件（9 项全绿）
  // -------------------------------------------------------------------------
  runTest("T19 P39-1 InlineBuf 故障/边界与 D394 标签分支双端回归套件（9 项全绿）", () => {
    const summary = runP39InlineBufTests(true);
    assert.equal(summary.failed, 0, `p39_inline_buf_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T20：P-23b v1.2 用户 iter fn / yield 与 P39-2 into_iterate 双端端到端套件（8 项全绿）
  // -------------------------------------------------------------------------
  runTest("T20 P-23b v1.2 用户 iter fn / yield 与 P39-2 into_iterate 双端回归套件（8 项全绿）", () => {
    const summary = runP23bP392IterFnTests(true);
    assert.equal(summary.failed, 0, `p23b_p39_2_iter_fn_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T21：P06-2 StringBuf / FmtWrite / Display / pub-only Debug / @std_fmt_sink / 插值双端回归套件（6 项全绿）
  // -------------------------------------------------------------------------
  runTest("T21 P06-2 StringBuf 收缩冻结 / FmtWrite·Display·pub-only Debug / @std_fmt_sink / 插值双端回归套件（6 项全绿）", () => {
    const summary = runP062FmtInterpTests(true);
    assert.equal(summary.failed, 0, `p06_2_fmt_interp_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T22：D487 isize/usize 宿主头键按 ptrBytes 规范化（64+32 位双档与双端全矩阵，7 项全绿）
  // -------------------------------------------------------------------------
  runTest("T22 D487 isize/usize 宿主头键规范化（64+32 位单态化/C99/jrt 全矩阵，7 项全绿）", () => {
    const summary = runD487MonoIsizeHeadkeyTests(true);
    assert.equal(summary.failed, 0, `d487_mono_isize_headkey_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T23：D491 C99 常量与无载变体接收者方法分派、实参单次求值与常量字段访问（9 项全绿）
  // -------------------------------------------------------------------------
  runTest("T23 D491 C99 常量/无载变体接收者方法分派与实参单次求值（64+32 位全矩阵，9 项全绿）", () => {
    const summary = runD491ConstRecvMethodTests(true);
    assert.equal(summary.failed, 0, `d491_const_recv_method_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T24：D494（含同根 D454 / 返工 F1-F4 / D502 / D504 / D506 / D507）指向已实例化泛型的别名作类型头保留类型实参（11 项全绿）
  // -------------------------------------------------------------------------
  runTest("T24 D494/D454 指向已实例化泛型的别名作类型头保留类型实参（双端 + 跨模块 + 32 位，11 项全绿）", () => {
    const summary = runD494AliasHeadArgsTests(true);
    assert.equal(summary.failed, 0, `d494_alias_head_args_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T25：D495 / D514 impl 目标重叠判定、契约查键、诊断打印与双端分派计入函数类型形参模态与错误域（11 项全绿）
  // -------------------------------------------------------------------------
  runTest("T25 D495 / D514 impl 目标重叠判定与契约查键计入函数类型形参模态与错误域（双端 + 跨模块 + 32 位，11 项全绿）", () => {
    const summary = runD495FnTypeImplOverlapTests(true);
    assert.equal(summary.failed, 0, `d495_fn_type_impl_overlap_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T26：D496 Trait 继承契约补齐方法级与 Trait 级常量泛型形参按位置重绑定（10 项全绿）
  // -------------------------------------------------------------------------
  runTest("T26 D496 Trait 继承契约补齐常量泛型形参按位置重绑定（改名/互换/Trait 级多引/捕获规避/保型，双端 + 32 位，10 项全绿）", () => {
    const summary = runD496TraitConstParamRebindTests(true);
    assert.equal(summary.failed, 0, `d496_trait_const_param_rebind_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T27：D512 jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性、dyn 目标及剩余 any 审计（10 项全绿）
  // -------------------------------------------------------------------------
  runTest("T27 D512 jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性、dyn 目标及剩余 any/oth 审计（正逆序/跨模块/泛型/契约，双端 10 项全绿）", () => {
    const summary = runD512JrtRpatSliceDynTests(true);
    assert.equal(summary.failed, 0, `d512_jrt_rpat_slice_dyn_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  // -------------------------------------------------------------------------
  // T28：D516 双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量（9 项全绿）
  // -------------------------------------------------------------------------
  runTest("T28 D516 双后端带 declKey 的 IdentExpr 优先按声明身份求值（F01-F04/B01/ensures/同根函数与关联常量/反向遮蔽锁，双端 9 项全绿）", () => {
    const summary = runD516TraitContractConstShadowTests(true);
    assert.equal(summary.failed, 0, `d516_trait_contract_const_shadow_tests 存在 ${summary.failed}/${summary.total} 失败`);
    assert.equal(summary.passed, summary.total);
  });

  rmSync(tmp, { recursive: true, force: true });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
  }
  console.log(`c99_abi_lower_tests：${passed} / ${results.length} 通过${failed.length > 0 ? `（失败 ${failed.length}）` : ""}`);
  if (failed.length > 0) process.exit(1);
}

runAll();

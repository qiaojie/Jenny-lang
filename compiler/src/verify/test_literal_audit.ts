// ============================================================================
// test_literal_audit —— surface/02 §6 蓝图测试字面量过拟合审计（E0905，S1.4）
//
// 规范判定（2026-10-30 验收 B4 裁定：(a) 按规范实现）：.jn 的条件或返回值中
// 出现 jenny_test 专用字面量即报，两个位置各自独立判定——
//   条件位：比较运算（==/!=/</<=/>/>=）操作数内的字面量；
//   返回位：return 值表达式与块尾值表达式内的字面量。
// 字面量集分采：argLits（调用实参）与 expectedLits（=>右式 / assert 系参数）。
// 「通用常数」排除口径（写全，防 seed_10 误报）：
//   1. 平凡字面量：-1/0/1/2/true/false/null/""；
//   2. jenny_decl / jenny 蓝图段声明的常量字面量（契约与常量初始化器中的值）；
//   3. 枚举分派：实现函数内同一操作数被比较（==/!=）</>等）≥2 个不同字面量
//      ——该操作数是按枚举域分派而非判住测试输入（条件位排除）；
//   4. 整数类型边界值：±127/±128/255/±32767/±32768/65535/±2147483647/
//      -2147483648/±9223372036854775807/-9223372036854775808/4294967295/
//      18446744073709551615（限幅/掩码域常量，两个位置同排除）。
// ============================================================================

import type { Block, Expr, FnDecl, ModuleFile, Stmt } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0905 = "E0905_TEST_LITERAL_OVERFITTING";
const FIX = "实现不应复刻 jenny_test 断言里的字面量；写通用逻辑，或若确属正常常量重叠请改用已命名常量并加注释。";

export interface AuditDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

const TRIVIAL = new Set(["-1", "0", "1", "2", "true", "false", "null", "\"\""]);

/** 整数类型边界值（i8/u8/i16/u16/i32/u32/i64/u64 的 min/max 与邻值） */
const BOUNDS = new Set([
  "-128", "127", "255", "-32768", "32767", "65535",
  "-2147483648", "2147483647", "4294967295",
  "-9223372036854775808", "9223372036854775807", "18446744073709551615",
]);

const COMMON_EXCLUDE = new Set([...TRIVIAL, ...BOUNDS]);

// ---------------------------------------------------------------------------
// 字面量采集
// ---------------------------------------------------------------------------

const lit = (x: Expr | null, out: Set<string>): void => {
  if (x === null) return;
  if (x.kind === "LiteralExpr") {
    out.add(x.value);
    return;
  }
  for (const v of Object.values(x)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) lit(v as Expr, out);
      else if (k === "Block") litBlock(v as Block, out);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") lit((it as { value: Expr }).value, out);
          else if (k.endsWith("Expr")) lit(it as Expr, out);
        }
      }
    }
  }
};

function litBlock(b: Block, out: Set<string>): void {
  for (const s of b.stmts) litStmt(s, out);
  if (b.tail !== null) lit(b.tail, out);
}

function litStmt(s: Stmt, out: Set<string>): void {
  for (const v of Object.values(s)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) lit(v as Expr, out);
      else if (k === "Block") litBlock(v as Block, out);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "Block") litBlock(it as Block, out);
          else if (k.endsWith("Expr")) lit(it as Expr, out);
        }
      }
    }
  }
}

/** `assert(...)` / `assert_eq(...)` / `expect(...)` 调用里的字面量按期望侧采 */
const EXPECT_CALLS = new Set(["assert", "assert_eq", "expect", "assertEq"]);

/** 调用名（自由函数名或方法名） */
function calleeName(x: Expr): string | null {
  if (x.kind !== "CallExpr") return null;
  const c = x.callee;
  if (c.kind === "IdentExpr") return c.name;
  if (c.kind === "FieldExpr") return c.name;
  return null;
}

/** 记录调用实参位的字面量位置（供枚举输入判定）：key = 调用名:argIdx */
function argPositions(x: Expr | null, out: Map<string, Set<string>>): void {
  if (x === null) return;
  if (x.kind === "CallExpr") {
    const name = calleeName(x);
    if (name !== null) {
      x.args.forEach((a, i) => {
        const s = new Set<string>();
        lit(a.value, s);
        const key = `${name}:${i}`;
        const cur = out.get(key) ?? new Set<string>();
        for (const v of s) cur.add(v);
        out.set(key, cur);
      });
    }
  }
  for (const v of Object.values(x)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) argPositions(v as Expr, out);
      else if (k === "Block") {
        const b = v as Block;
        for (const st of b.stmts) for (const vv of Object.values(st)) {
          if (vv !== null && typeof vv === "object" && "kind" in vv) {
            const kk = (vv as { kind: string }).kind;
            if (kk.endsWith("Expr")) argPositions(vv as Expr, out);
          }
        }
      }
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") argPositions((it as { value: Expr }).value, out);
          else if (k.endsWith("Expr")) argPositions(it as Expr, out);
        }
      }
    }
  }
}

interface LitSets {
  readonly args: Set<string>;
  readonly expected: Set<string>;
  readonly declConsts: Set<string>; // 蓝图段声明的常量字面量
}

/** 蓝图 jenny_test 段 → { 输入字面量, 期望字面量, 枚举输入, 声明常量 } */
export function testLiterals(testAsts: readonly ModuleFile[], blueprintAsts: readonly ModuleFile[] = []): LitSets {
  const args = new Set<string>();
  const expected = new Set<string>();
  const positions = new Map<string, Set<string>>();
  // assert 系参数内部：调用实参仍归输入位（assert(f(4,…)) 的 4 是测试输入），
  // 断言式自身的字面量归期望位
  const callArgsOf = (x: Expr | null): void => {
    if (x === null) return;
    if (x.kind === "CallExpr") {
      argPositions(x, positions);
      for (const a of x.args) lit(a.value, args);
    }
    for (const v of Object.values(x)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) callArgsOf(v as Expr);
        else if (k === "Block") for (const st of (v as Block).stmts) litStmt(st, new Set()); // 块内不采输入位
      } else if (Array.isArray(v)) {
        for (const it of v) {
          if (it !== null && typeof it === "object" && "kind" in it) {
            const k = (it as { kind: string }).kind;
            if (k === "CallArg") callArgsOf((it as { value: Expr }).value);
            else if (k.endsWith("Expr")) callArgsOf(it as Expr);
          }
        }
      }
    }
  };
  const walkExpr = (x: Expr | null): void => {
    if (x === null) return;
    if (x.kind === "CallExpr" && EXPECT_CALLS.has(calleeName(x) ?? "")) {
      for (const a of x.args) {
        lit(a.value, expected);
        callArgsOf(a.value);
      }
      return;
    }
    argPositions(x, positions);
    lit(x, args);
  };
  const walkStmt = (s: Stmt): void => {
    for (const v of Object.values(s)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) walkExpr(v as Expr);
        else if (k === "Block") for (const st of (v as Block).stmts) walkStmt(st);
      }
    }
  };
  for (const ast of testAsts) {
    for (const it of ast.items) {
      if (it.kind === "BlueprintAssert") {
        argPositions(it.expr, positions);
        lit(it.expr, args); // `answer(7) => 42`：左式调用实参是输入
        lit(it.expected, expected);
      } else if (it.kind === "BlueprintTestBlock") {
        for (const s of it.body.stmts) walkStmt(s);
      } else if (it.kind === "FnDecl" && it.body !== null) {
        for (const s of it.body.stmts) walkStmt(s);
      }
    }
  }
  // 注：同一字面量可在两侧共现（assert(f(4,…)) 的 4 既是输入也随整个断言式入期望集）——
  // 两集合独立消费，不做相减。

  // argPositions 仍记录实参位分布（供调试与未来口径演进）
  void positions;

  // 蓝图声明常量：jenny_decl/jenny 段里的全部字面量（契约/初始化器值）——声明域常量非过拟合
  const declConsts = new Set<string>();
  for (const ast of blueprintAsts) {
    for (const it of ast.items) {
      for (const v of Object.values(it)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) lit(v as Expr, declConsts);
          else if (k === "Block") litBlock(v as Block, declConsts);
        } else if (Array.isArray(v)) {
          for (const x of v) {
            if (x !== null && typeof x === "object" && "kind" in x) {
              const k = (x as { kind: string }).kind;
              if (k.endsWith("Expr")) lit(x as Expr, declConsts);
              else if (k === "Block") litBlock(x as Block, declConsts);
            }
          }
        }
      }
    }
  }
  return { args, expected, declConsts };
}

// ---------------------------------------------------------------------------
// 实现侧命中位
// ---------------------------------------------------------------------------

const COND_OPS = new Set(["==", "!=", "<", "<=", ">", ">="]);

interface Hit {
  readonly cond: SourceSpan[]; // 条件位：比较操作数内的 argLit
  readonly ret: SourceSpan[]; // 返回位：return/块尾值内的 expectedLit
}

/** 比较另一边的操作数键（枚举分派按此分组） */
function operandKey(x: Expr): string {
  if (x.kind === "IdentExpr") return `v:${x.name}`;
  if (x.kind === "FieldExpr") return `f:${operandKey(x.target)}.${x.name}`;
  return "";
}

function fnHits(f: FnDecl, sets: LitSets): Hit {
  const hit: Hit = { cond: [], ret: [] };
  if (f.body === null) return hit;
  const condLit = (v: string): boolean => sets.args.has(v) && !COMMON_EXCLUDE.has(v) && !sets.declConsts.has(v);
  // 返回位只审数值字面量：字符串字面量按域常量豁免（协议名/枚举输出本就回显期望值），
  // 数值写死是过拟合的典型向量
  const retLit = (v: string): boolean =>
    /^-?\d/.test(v) && sets.expected.has(v) && !COMMON_EXCLUDE.has(v) && !sets.declConsts.has(v);
  // 枚举分派：同一操作数被比较 ≥2 个不同字面量 → 该位是枚举域分派（条件位豁免）。
  // 组内计全部字面量（含平凡/边界——分派域包含它们）；只报测试专用命中。
  const compared = new Map<string, { lits: Set<string>; spans: Map<string, SourceSpan[]> }>();
  const retSpans: SourceSpan[] = [];

  const walkExpr = (x: Expr | null, inCond: boolean, inRet: boolean): void => {
    if (x === null) return;
    if (x.kind === "LiteralExpr") {
      if (inRet && retLit(x.value)) retSpans.push(x.span);
      return;
    }
    if (x.kind === "BinaryExpr" && COND_OPS.has(x.op)) {
      for (const [litSide, other] of [[x.left, x.right], [x.right, x.left]] as const) {
        if (litSide.kind === "LiteralExpr") {
          const key = operandKey(other);
          const e = compared.get(key) ?? { lits: new Set(), spans: new Map() };
          e.lits.add(litSide.value);
          const arr = e.spans.get(litSide.value) ?? [];
          arr.push(litSide.span);
          e.spans.set(litSide.value, arr);
          compared.set(key, e);
        }
      }
    }
    for (const v of Object.values(x)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) walkExpr(v as Expr, inCond, inRet);
        else if (k === "Block") walkBlock(v as Block, inRet);
      } else if (Array.isArray(v)) {
        for (const it of v) {
          if (it !== null && typeof it === "object" && "kind" in it) {
            const k = (it as { kind: string }).kind;
            if (k === "CallArg") walkExpr((it as { value: Expr }).value, inCond, inRet);
            else if (k.endsWith("Expr")) walkExpr(it as Expr, inCond, inRet);
          }
        }
      }
    }
  };
  const walkBlock = (b: Block, inRet: boolean): void => {
    for (const s of b.stmts) {
      if (s.kind === "ReturnStmt" || s.kind === "RaiseStmt") {
        walkExpr(s.value, false, true);
        continue;
      }
      for (const v of Object.values(s)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) walkExpr(v as Expr, false, inRet);
          else if (k === "Block") walkBlock(v as Block, inRet);
        }
      }
    }
    if (b.tail !== null) walkExpr(b.tail, false, true); // 块尾值 = 产出位
  };
  walkBlock(f.body, false);
  for (const g of compared.values()) {
    if (g.lits.size < 2) {
      for (const [v, arr] of g.spans) if (condLit(v)) hit.cond.push(...arr); // 单值比较 = 判住输入
    }
  }
  hit.ret.push(...retSpans);
  return hit;
}

/** 实现 AST：fn 条件位命中专用输入字面量或返回位命中期望字面量（各自独立判定）→ 每处报 E0905 */
export function auditTestLiterals(
  implAsts: readonly ModuleFile[],
  testAsts: readonly ModuleFile[],
  blueprintAsts: readonly ModuleFile[] = [],
): AuditDiag[] {
  const sets = testLiterals(testAsts, blueprintAsts);
  if (sets.args.size === 0 && sets.expected.size === 0) return [];
  const diags: AuditDiag[] = [];
  const checkFn = (f: FnDecl): void => {
    const hit = fnHits(f, sets);
    for (const span of [...hit.cond, ...hit.ret]) {
      diags.push({
        code: E0905,
        message: `fn ${f.name} 的条件或返回值中出现 jenny_test 专用字面量——疑似字面量过拟合（surface/02 §6）`,
        fixRecipe: FIX,
        span,
      });
    }
  };
  for (const ast of implAsts) {
    for (const it of ast.items) {
      if (it.kind === "FnDecl") checkFn(it);
      else if (it.kind === "ImplDecl") {
        for (const m of it.members) if (m.kind === "FnDecl") checkFn(m);
      }
    }
  }
  return diags;
}

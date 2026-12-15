// ============================================================================
// ast_printer —— Surface AST → Jenny 源码打印器（C1.4）
// 表驱动：中缀/后缀优先级查 §1.5 生成表（tableBp），不手写优先级副本。
// 风格：4 空格缩进、K&R 花括号、每语句一行（ASI 友好：行首仅以
// 规则③续行词 requires/ensures/mask/else 开头）。打印结果保证可被
// 自身 lexer+parser 无损回读（round-trip 恒等由 tests/c1_gate 强制）。
//
// 关键不变式（仅对 parser 产出的 AST 负责）：
// - 块尾 ExprStmt 若源中被显式 `;` 贬为语句（tail=null），打印时必须补 `;`，
//   否则回读会被 §3.2 尾值规则吸收（parseBlock 的 tail 判定）。
// - 条件位置（if/while/guard/for-in/match  scrutinee/契约）解析时抑制
//   构造表达式：parser 产不出"cond 内嵌 ConstructExpr"的 AST；防御性起见
//   顶层 ConstructExpr / 带构造操作数的 NewExpr 在 cond 位仍加括号。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import { encodeInterpStaticPart } from "../core/string_lit.ts";
import { tableBp } from "../syntax/feature.ts";
import type {
  Attribute,
  Block,
  CallArg,
  ConstructHead,
  InitList,
  NewHead,
  CaptureItem,
  ContractClause,
  ErrorSpec,
  Expr,
  FieldDecl,
  FieldInit,
  FieldPattern,
  LValue,
  MatchArm,
  ModuleFile,
  Param,
  Pattern,
  PipeArg,
  ReturnSpec,
  Stmt,
  StructMember,
  TopDecl,
  TraitMember,
  TypeExpr,
  TypeName,
  TypeRef,
  TypeParam,
  VariantDecl,
  VariadicParam,
  ImplMember,
} from "./surface_ast.ts";

// ---------------------------------------------------------------------------
// 优先级语境（bp 语义与 rd_parser Pratt 一致：数值越大绑得越紧）
// ---------------------------------------------------------------------------

const BP_CATCH = 5; // errors_propagation 显式登记（表外 token）
const BP_UNARY = 130; // §1.5 第 2 级
const BP_POSTFIX = 140; // §1.5 第 1 级
const BP_PRIMARY = 150; // 原子（不存在的更高级，仅作语境）

/** 节点自身结合强度（非中缀/后缀节点 = 原子级） */
function bpOf(e: Expr): number {
  switch (e.kind) {
    case "CatchExpr":
      return BP_CATCH;
    case "PipeExpr":
      return tableBp("|>")!;
    case "BinaryExpr":
      return tableBp(e.op)!;
    case "IsTestExpr":
      return tableBp("is")!;
    case "UnaryExpr":
    case "OwnExpr":
    case "NewExpr":
      return BP_UNARY;
    case "CallExpr":
    case "IndexExpr":
    case "FieldExpr":
    case "OptChainExpr":
    case "PropagateExpr":
    case "AwaitExpr":
    case "CastExpr":
      return BP_POSTFIX;
    default:
      return BP_PRIMARY;
  }
}

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

function printTypeName(t: TypeName): string {
  return t.path.map((seg, i) => (t.segArgs[i].length > 0 ? `${seg}<${t.segArgs[i].map(printType).join(", ")}>` : seg)).join(".");
}

/**
 * 切片 / 数组元素的打印（P-27 NS-7）：元素是可空、且打印出来以后缀 `?` 结尾时加一层分组括号（`[](i64?)`、`[]((fn(i64) -> i64)?)`），
 * 否则重新解析会把 `?` 当成元素的后缀产出而报 W0304；`heap? T`、`[]? T` 这类前缀形元素不加（`[]heap? Node`、`[][]? u8`）。
 */
function printElem(e: TypeExpr): string {
  const s = printType(e);
  return e.kind === "TypeNullable" && s.endsWith("?") ? `(${s})` : s;
}

export function printType(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName":
      return printTypeName(t);
    case "TypeNullable":
      // ? 挂紧邻的完整引用构造器（P3）：heap? T；可空切片 / 数组同构，写前缀形 []? T / [N]? T（P-27 NS-1 / NS-2 / NS-7）。
      // 函数类型的返回类型贪婪吸收后面的 `?`，整体可空须加括号；`T??` 解析不出来，写 `(T?)?`（台账 D26）
      if (t.inner.kind === "TypeRef") {
        const innerStr = t.inner.ctor === "raw" ? printElem(t.inner.inner) : printType(t.inner.inner);
        return `${printRefHead(t.inner)}? ${innerStr}`;
      }
      if (t.inner.kind === "TypeSlice") return `${t.inner.mutable ? "mut " : ""}[]? ${printElem(t.inner.elem)}`;
      if (t.inner.kind === "TypeArray") return `[${t.inner.lenExpr !== undefined ? printExpr(t.inner.lenExpr, 0, "") : t.inner.len}]? ${printElem(t.inner.elem)}`;
      if (t.inner.kind === "TypeFn" || t.inner.kind === "TypeNullable") {
        return `(${printType(t.inner)})?`;
      }
      return `${printType(t.inner)}?`;
    case "TypeRef":
      return `${printRefHead(t)} ${t.ctor === "raw" ? printElem(t.inner) : printType(t.inner)}`;
    case "TypeConstArg":
      return t.expr.kind === "LiteralExpr" ? t.expr.value : `(${printExpr(t.expr, 0, "")})`;
    case "TypeArray":
      return `[${t.lenExpr !== undefined ? printExpr(t.lenExpr, 0, "") : t.len}]${printElem(t.elem)}`;
    case "TypeSlice":
      return `${t.mutable ? "mut " : ""}[]${printElem(t.elem)}`;
    case "TypeDyn":
      return `${t.mode !== null ? "mut " : ""}dyn ${printTypeName(t.target)}`;
    case "TypeTuple":
      return `(${t.items.map(printType).join(", ")})`;
    case "TypeFn":
      return `fn(${t.params.map((p, i) => `${t.paramModes[i] !== null ? `${t.paramModes[i]} ` : ""}${printType(p)}`).join(", ")}) -> ${printReturnSpec(t.ret)}`;
    case "TypeResult":
      return `${printType(t.ok)} ${printErrorSpec(t.error)}`;
  }
}

/** 属性列表（next/09）：每个属性后接一个空格，与其后的声明同行 */
function printAttrs(attrs?: readonly Attribute[]): string {
  if (!attrs || attrs.length === 0) return "";
  return attrs
    .map((a) => `@${a.name}${a.hasParens ? `(${a.args.map((x) => (x.key !== undefined ? `${x.key} = ${x.text}` : x.text)).join(", ")})` : ""} `)
    .join("");
}

/** 构造器头：heap / gc(weak) / arena(mut) / handle(own) / borrow(mut) / shared(mutex, weak)；readonly 是默认，规范形省略 */
function printRefHead(t: TypeRef): string {
  const params = t.params.filter((p) => p !== "readonly");
  return params.length > 0 ? `${t.ctor}(${params.join(", ")})` : t.ctor;
}

function printErrorSpec(e: ErrorSpec): string {
  switch (e.kind) {
    case "ErrorAny":
      return "!";
    case "ErrorSingle":
      return `! ${printTypeName(e.target)}`;
    case "ErrorUnion":
      return `! (${e.targets.map(printTypeName).join(" | ")})`;
  }
}

function printReturnSpec(r: ReturnSpec): string {
  return r.error === null ? printType(r.type) : `${printType(r.type)} ${printErrorSpec(r.error)}`;
}

// ---------------------------------------------------------------------------
// 模式
// ---------------------------------------------------------------------------

function printFieldPattern(f: FieldPattern): string {
  const mode = f.mode !== null ? `${f.mode} ` : "";
  if (f.pattern === null) return `${mode}${f.name}`;
  return `${f.name}: ${printPattern(f.pattern)}`;
}

function printPattern(p: Pattern): string {
  switch (p.kind) {
    case "PatternWildcard":
      return "_";
    case "PatternLiteral":
      return p.value;
    case "PatternBinding":
      return `${p.mode !== null ? `${p.mode} ` : ""}${p.name}`;
    case "PatternVariant": {
      let s = printTypeName(p.type);
      if (p.tuple !== null) s += `(${p.tuple.map(printPattern).join(", ")})`;
      if (p.record !== null) s += ` { ${p.record.map(printFieldPattern).join(", ")} }`;
      return s;
    }
    case "PatternSome":
      return `some(${printPattern(p.inner)})`;
    case "PatternOk":
      return `ok(${printPattern(p.inner)})`;
    case "PatternErr":
      return `err(${printPattern(p.inner)})`;
    case "PatternTuple":
      return `(${p.items.map(printPattern).join(", ")})`;
  }
}

// ---------------------------------------------------------------------------
// 表达式（ctx = 语境要求的最小结合强度；不足则加括号）
// ---------------------------------------------------------------------------

function printFieldInit(f: FieldInit, ind: string, inline = false): string {
  return f.value === null ? f.name : `${f.name}: ${printExpr(f.value, 0, ind, inline)}`;
}

function printCallArgs(args: readonly CallArg[], ind: string, inline = false): string {
  return args
    .map((a) => {
      const name = a.name !== null ? `${a.name}: ` : "";
      const mode = a.mode !== null ? `${a.mode} ` : "";
      return `${name}${mode}${printExpr(a.value, 0, ind, inline)}`;
    })
    .join(", ");
}

function printCapture(c: CaptureItem, ind: string, inline = false): string {
  let s = c.mode !== null ? `${c.mode} ${c.name}` : c.name;
  if (c.init !== null) s += ` = ${printExpr(c.init, 0, ind, inline)}`;
  return s;
}

function printParams(params: readonly Param[], variadic: VariadicParam | null, ind: string, inline = false): string {
  const parts = params.map((pa) => {
    let s = pa.mode !== null ? `${pa.mode} ` : "";
    s += pa.name;
    if (pa.type !== null) s += `: ${printType(pa.type)}`;
    if (pa.default !== null) s += ` = ${printExpr(pa.default, 0, ind, inline)}`;
    return s;
  });
  if (variadic !== null) parts.push(`...${variadic.name}: ${printType(variadic.type)}`);
  return parts.join(", ");
}

function printMatchArm(arm: MatchArm, ind: string, inline = false): string {
  let s = `${inline ? "" : ind}${printPattern(arm.pattern)}`;
  if (arm.guard !== null) s += ` if ${printExpr(arm.guard, 0, ind, inline)}`;
  s += " -> ";
  s += arm.body.kind === "Block" ? printBlock(arm.body, ind, inline) : printExpr(arm.body, 0, ind, inline);
  return s;
}

/** 条件位置打印（抑制构造表达式的语境；顶层构造防御性加括号） */
function printCond(e: Expr, ind: string, inline = false): string {
  const s = printExpr(e, 0, ind, inline);
  return e.kind === "ConstructExpr" || (e.kind === "NewExpr" && e.operand.kind === "ConstructExpr") ? `(${s})` : s;
}

function printConstructHead(h: ConstructHead, ind: string, inline = false): string {
  switch (h.kind) {
    case "RecordHead":
      return printTypeName(h.type);
    case "ScalarHead":
      return h.name;
    case "ArrayHead":
      return `[${printExpr(h.len, 0, ind, inline)}]${printType(h.elem)}`;
  }
}

function printInitList(init: InitList, ind: string, inline = false): string {
  switch (init.kind) {
    case "FieldInits":
      return init.items.map((f) => printFieldInit(f, ind, inline)).join(", ");
    case "PosInits":
      return init.items.map((x) => printExpr(x, 0, ind, inline)).join(", ");
    case "FillInit":
      return `fill: ${printExpr(init.value, 0, ind, inline)}`;
  }
}

function printNewHead(h: NewHead): string {
  if (h.ctor === "arena") return `arena(${h.arena})`;
  return h.params.length > 0 ? `${h.ctor}(${h.params.join(", ")})` : h.ctor;
}

export function printExpr(e: Expr, ctx = 0, ind = "", inline = false): string {
  let s: string;
  switch (e.kind) {
    case "LiteralExpr":
      s = e.value;
      break;
    case "InterpStringExpr": {
      let out = 'f"';
      for (let i = 0; i < e.parts.length; i += 1) {
        out += encodeInterpStaticPart(e.parts[i]!);
        if (i < e.slots.length) {
          // 插值槽 `{...}` 严禁物理换行（lexer 规则），块表达式一律单行打印
          out += `{${printExpr(e.slots[i]!, 0, "", true)}}`;
        }
      }
      out += '"';
      s = out;
      break;
    }
    case "IdentExpr":
      s = e.name;
      break;
    case "MetaIdentExpr":
      s = `$${e.name}`;
      break;
    case "SelfExpr":
      s = "self";
      break;
    case "ResultExpr":
      s = "result";
      break;
    case "NullExpr":
      s = "null";
      break;
    case "OldExpr":
      s = `old(${printExpr(e.inner, 0, ind, inline)})`;
      break;
    case "UnaryExpr":
      s = `${e.op}${printExpr(e.operand, BP_UNARY, ind, inline)}`;
      break;
    case "OwnExpr":
      s = `own ${printExpr(e.inner, BP_UNARY, ind, inline)}`;
      break;
    case "BinaryExpr": {
      const bp = tableBp(e.op)!;
      // 左结合/无结合：左操作数同 bp 可裸写，右操作数须 bp+1（保持树形）
      s = `${printExpr(e.left, bp, ind, inline)} ${e.op} ${printExpr(e.right, bp + 1, ind, inline)}`;
      break;
    }
    case "IsTestExpr": {
      const bp = tableBp("is")!;
      s = `${printExpr(e.target, bp, ind, inline)} is ${printPattern(e.pattern)}`;
      break;
    }
    case "DivergeExpr": {
      s = e.form;
      if (e.label !== null) s += ` :${e.label}`;
      if (e.value !== null) s += ` ${printExpr(e.value, 0, ind, inline)}`;
      break;
    }
    case "CallExpr":
      s = `${printExpr(e.callee, BP_POSTFIX, ind, inline)}${e.typeArgs && e.typeArgs.length > 0 ? `<${e.typeArgs.map(printType).join(", ")}>` : ""}(${printCallArgs(e.args, ind, inline)})`;
      break;
    case "IndexExpr":
      s = `${printExpr(e.target, BP_POSTFIX, ind, inline)}[${printExpr(e.index, 0, ind, inline)}]`;
      break;
    case "FieldExpr":
      // Core AST 剥离括号或去糖后若 target 为 PropagateExpr，须补括号避免 `?` 与 `.` 粘连成可选链 `?.`
      s = e.target.kind === "PropagateExpr"
        ? `(${printExpr(e.target, 0, ind, inline)}).${e.name}`
        : `${printExpr(e.target, BP_POSTFIX, ind, inline)}.${e.name}`;
      break;
    case "OptChainExpr":
      // 若 target 为 PropagateExpr，须补括号避免 `?` 与 `?.` 粘连成空合并算符 `??` 加 `.`
      s = e.target.kind === "PropagateExpr"
        ? `(${printExpr(e.target, 0, ind, inline)})?.${e.name}`
        : `${printExpr(e.target, BP_POSTFIX, ind, inline)}?.${e.name}`;
      break;
    case "PropagateExpr":
      s = e.inner.kind === "PropagateExpr"
        ? `(${printExpr(e.inner, 0, ind, inline)})?`
        : `${printExpr(e.inner, BP_POSTFIX, ind, inline)}?`;
      break;
    case "AwaitExpr":
      s = `${printExpr(e.inner, BP_POSTFIX, ind, inline)}.await`;
      break;
    case "CastExpr":
      s = `${printExpr(e.target, BP_POSTFIX, ind, inline)}.${e.checked ? "try_as" : "as"}<${printType(e.toType)}>()`;
      break;
    case "TypeQueryExpr":
      s = `${e.op}<${printType(e.targetType)}>()`;
      break;
    case "PipeExpr": {
      const args = e.args
        .map((a: PipeArg) => {
          const name = a.name !== null ? `${a.name}: ` : "";
          return a.value === null ? `${name}_` : `${name}${printExpr(a.value, 0, ind, inline)}`;
        })
        .join(", ");
      s = `${printExpr(e.left, tableBp("|>")!, ind, inline)} |> ${printExpr(e.callee, BP_PRIMARY, ind, inline)}(${args})`;
      break;
    }
    case "CatchExpr": {
      s = printExpr(e.inner, BP_CATCH, ind, inline);
      s += " catch";
      if (e.binder !== null) s += ` ${e.binder}`;
      s += e.body.kind === "Block" ? ` ${printBlock(e.body, ind, inline)}` : ` ${printExpr(e.body, BP_CATCH + 1, ind, inline)}`;
      break;
    }
    case "IfExpr": {
      s = `if ${printCond(e.cond, ind, inline)} ${printBlock(e.then, ind, inline)}`;
      if (e.elseBranch !== null) {
        s += e.elseBranch.kind === "Block"
          ? ` else ${printBlock(e.elseBranch, ind, inline)}`
          : ` else ${printExpr(e.elseBranch, 0, ind, inline)}`;
      }
      break;
    }
    case "MatchExpr": {
      if (inline) {
        const arms = e.arms.map((a) => printMatchArm(a, "", true)).join("; ");
        s = `match ${printCond(e.scrutinee, ind, true)} { ${arms} }`;
      } else {
        const inner = `${ind}    `;
        const arms = e.arms.map((a) => printMatchArm(a, inner)).join("\n");
        s = `match ${printCond(e.scrutinee, ind)} {\n${arms}\n${ind}}`;
      }
      break;
    }
    case "ClosureExpr": {
      let head = "fn";
      if (e.captures.length > 0) head += `[${e.captures.map((c) => printCapture(c, ind, inline)).join(", ")}]`;
      head += `(${printParams(e.params, e.variadic, ind, inline)})`;
      if (e.ret !== null) head += ` -> ${printReturnSpec(e.ret)}`;
      s = e.body.kind === "Block" ? `${head} ${printBlock(e.body, ind, inline)}` : `${head} => ${printExpr(e.body, 0, ind, inline)}`;
      break;
    }
    case "ConstructExpr": {
      const body = printInitList(e.init, ind, inline);
      s = `${printConstructHead(e.head, ind, inline)} {${body === "" ? "" : ` ${body} `}}`;
      break;
    }
    case "NewExpr": {
      const opts = e.options.length > 0 ? `(${e.options.map((o) => `${o.name}: ${printExpr(o.value, 0, ind, inline)}`).join(", ")})` : "";
      s = `new${opts} ${printNewHead(e.head)} ${printExpr(e.operand, BP_UNARY, ind, inline)}`;
      break;
    }
    case "ArrayLitExpr":
      s = `[${e.items.map((i) => printExpr(i, 0, ind, inline)).join(", ")}]`;
      break;
    case "GroupExpr":
      s = `(${printExpr(e.inner, 0, ind, inline)})`;
      break;
    case "TupleExpr":
      s = `(${e.items.map((i) => printExpr(i, 0, ind, inline)).join(", ")})`;
      break;
    case "SpinExpr": {
      if (e.form === "if") {
        s = `@spin if ${printCond(e.cond!, ind, inline)} ${printBlock(e.then, ind, inline)}`;
        if (e.elseBranch !== null) {
          s += e.elseBranch.kind === "Block"
            ? ` else ${printBlock(e.elseBranch, ind, inline)}`
            : ` else ${printExpr(e.elseBranch, 0, ind, inline)}`;
        }
      } else {
        s = `@spin for $${e.forVar ?? "_"} in ${printCond(e.forIter!, ind, inline)} ${printBlock(e.then, ind, inline)}`;
      }
      break;
    }
    case "ConstBlockExpr":
      s = `const ${printBlock(e.body, ind, inline)}`;
      break;
    case "ErrorExpr":
      s = "/* <parse error> */ null";
      break;
  }
  return bpOf(e) < ctx ? `(${s})` : s;
}

// ---------------------------------------------------------------------------
// 块与语句（多行，ind = 当前行首缩进）
// ---------------------------------------------------------------------------

/** 打印块：`{` 起、内部 ind+4、闭合 `}` 与 ind 对齐；inline=true 时单行打印供插值槽无换行回读 */
function printBlock(b: Block, ind: string, inline = false): string {
  if (b.stmts.length === 0 && b.tail === null) return "{}";
  if (inline) {
    const parts: string[] = [];
    b.stmts.forEach((stmt, i) => {
      let s = printStmt(stmt, "", true);
      if (i === b.stmts.length - 1 && b.tail === null && stmt.kind === "ExprStmt") s += ";";
      parts.push(s);
    });
    if (b.tail !== null) parts.push(printExpr(b.tail, 0, "", true));
    return `{ ${parts.join("; ")} }`;
  }
  const inner = `${ind}    `;
  const lines: string[] = ["{"];
  b.stmts.forEach((stmt, i) => {
    let s = printStmt(stmt, inner);
    // §3.2 交互铁律：块尾 ExprStmt 若无尾值（源中被显式 `;` 贬为语句），
    // 必须补 `;`，否则回读时被尾值规则吸收，往返不等价
    if (i === b.stmts.length - 1 && b.tail === null && stmt.kind === "ExprStmt") s += ";";
    lines.push(s);
  });
  if (b.tail !== null) lines.push(`${inner}${printExpr(b.tail, 0, inner)}`);
  lines.push(`${ind}}`);
  return lines.join("\n");
}

function printLValue(lv: LValue, ind: string, inline = false): string {
  let s = lv.base;
  // 前缀 `*` 的结果再接后缀段（`.` `[]` `?`）要加括号：`(*p).f`；`*p.next` 是对 `p.next` 解引用（后缀先于前缀）
  let prefixed = false;
  const post = (): void => {
    if (prefixed) { s = `(${s})`; prefixed = false; }
  };
  for (const seg of lv.path) {
    if (seg.kind === "deref") { s = `*${s}`; prefixed = true; continue; }
    post();
    if (seg.kind === "field") s += `.${seg.name}`;
    else if (seg.kind === "PlaceCall") s += `.${seg.name}()?`;
    else s += `[${printExpr(seg.index, 0, ind, inline)}]`;
  }
  return s;
}

function printStmt(stmt: Stmt, ind: string, inline = false): string {
  const pInd = inline ? "" : ind;
  switch (stmt.kind) {
    case "ValStmt": {
      let s = `${pInd}val ${printPattern(stmt.pattern)}`;
      if (stmt.typeAnn !== null) s += `: ${printType(stmt.typeAnn)}`;
      return `${s} = ${printExpr(stmt.value, 0, pInd, inline)}`;
    }
    case "VarStmt": {
      let s = `${pInd}var ${stmt.name}`;
      if (stmt.typeAnn !== null) s += `: ${printType(stmt.typeAnn)}`;
      return `${s} = ${printExpr(stmt.value, 0, pInd, inline)}`;
    }
    case "AssignStmt":
      return `${pInd}${printLValue(stmt.target, pInd, inline)} ${stmt.op} ${printExpr(stmt.value, 0, pInd, inline)}`;
    case "DropStmt":
      return `${pInd}drop ${printExpr(stmt.target, BP_POSTFIX, pInd, inline)}`;
    case "SpinErrorStmt":
      return `${pInd}@spin error(${stmt.message})`;
    case "AnnotatedStmt":
      return inline
        ? `${printAttrs([stmt.attr])}${printStmt(stmt.stmt, "", true)}`
        : `${ind}${printAttrs([stmt.attr]).trimEnd()}\n${printStmt(stmt.stmt, ind)}`;
    case "GuardStmt":
      return `${pInd}guard ${printCond(stmt.cond, pInd, inline)} else ${printBlock(stmt.elseBlock, pInd, inline)}`;
    case "ForStmt": {
      let s = pInd;
      if (stmt.label !== null) s += `:${stmt.label} `;
      s += "for ";
      if (stmt.itemMode !== null) s += `${stmt.itemMode} `;
      if (stmt.itemPattern !== null) {
        s += printPattern(stmt.itemPattern);
      } else {
        s += stmt.item ?? "_";
        if (stmt.itemType !== null) s += `: ${printType(stmt.itemType)}`;
        if (stmt.second !== null) {
          s += `, ${stmt.secondMode !== null ? `${stmt.secondMode} ` : ""}${stmt.second}`;
          if (stmt.secondType !== null) s += `: ${printType(stmt.secondType)}`;
        }
      }
      s += " in ";
      if (stmt.iterMode !== null) s += `${stmt.iterMode} `;
      s += printCond(stmt.iter, pInd, inline);
      const clauses = printLoopClauses(stmt.invariants, stmt.decreases, inline ? "" : `${ind}    `, inline);
      return clauses.length === 0
        ? `${s} ${printBlock(stmt.body, pInd, inline)}`
        : inline
          ? `${s} ${clauses.join(" ")} ${printBlock(stmt.body, "", true)}`
          : `${s}\n${clauses.join("\n")}\n${ind}${printBlock(stmt.body, ind)}`;
    }
    case "WhileStmt": {
      const label = stmt.label !== null ? `:${stmt.label} ` : "";
      const head = `${pInd}${label}while ${printCond(stmt.cond, pInd, inline)}`;
      const clauses = printLoopClauses(stmt.invariants, stmt.decreases, inline ? "" : `${ind}    `, inline);
      return clauses.length === 0
        ? `${head} ${printBlock(stmt.body, pInd, inline)}`
        : inline
          ? `${head} ${clauses.join(" ")} ${printBlock(stmt.body, "", true)}`
          : `${head}\n${clauses.join("\n")}\n${ind}${printBlock(stmt.body, ind)}`;
    }
    case "ReturnStmt":
      return stmt.value === null ? `${pInd}return` : `${pInd}return ${printExpr(stmt.value, 0, pInd, inline)}`;
    case "RaiseStmt":
      return `${pInd}raise ${printExpr(stmt.value, 0, pInd, inline)}`;
    case "YieldStmt":
      return `${pInd}yield ${printExpr(stmt.value, 0, pInd, inline)}`;
    case "BreakStmt":
      return `${pInd}break${stmt.label !== null ? ` :${stmt.label}` : ""}`;
    case "ContinueStmt":
      return `${pInd}continue${stmt.label !== null ? ` :${stmt.label}` : ""}`;
    case "MaskStmt":
      return `${pInd}mask [${stmt.capabilities.join(", ")}] ${printBlock(stmt.body, pInd, inline)}`;
    case "UncheckStmt":
      return `${pInd}uncheck (${stmt.names.join(", ")}) ${printBlock(stmt.body, pInd, inline)}`;
    case "RcheckStmt":
      return `${pInd}rcheck (${stmt.names.join(", ")}) ${printBlock(stmt.body, pInd, inline)}`;
    case "ExprStmt":
      return `${pInd}${printExpr(stmt.expr, 0, pInd, inline)}`;
  }
}

// ---------------------------------------------------------------------------
// 顶层声明
// ---------------------------------------------------------------------------

function printVis(vis: "pub" | "pkg" | null): string {
  return vis !== null ? `${vis} ` : "";
}

function printTypeParams(tps: readonly TypeParam[]): string {
  if (tps.length === 0) return "";
  return `<${tps
    .map((tp) => {
      if (tp.isPack) return `...${tp.name}`;
      if (tp.isConst && tp.constType) return `const ${tp.name}: ${printTypeName(tp.constType)}`;
      if (tp.unionBounds && tp.unionBounds.length > 0) {
        const u = tp.unionBounds.map(printType).join(" | ");
        const b = tp.bounds && tp.bounds.length > 0 ? ` + ${tp.bounds.map(printTypeName).join(" + ")}` : "";
        return `${tp.name}: ${u}${b}`;
      }
      return `${tp.name}${tp.bounds !== null ? `: ${tp.bounds.map(printTypeName).join(" + ")}` : ""}`;
    })
    .join(", ")}>`;
}

function printVariant(v: VariantDecl, ind: string): string {
  let s = `${ind}${v.name}`;
  if (v.tuplePayload !== null) s += `(${v.tuplePayload.map(printType).join(", ")})`;
  if (v.recordPayload !== null) s += ` { ${v.recordPayload.map((f) => printFieldDeclInline(f, ind)).join(", ")} }`;
  if (v.message !== null) s += ` = ${v.message}`;
  return s;
}

function printFieldDeclInline(f: FieldDecl, ind: string): string {
  let s = `${printVis(f.vis)}${f.isPack ? "..." : ""}${f.name}: ${printType(f.type)}`;
  if (f.default !== null) s += ` = ${printExpr(f.default, 0, ind)}`;
  return s;
}

function printStructMember(m: StructMember, ind: string): string {
  switch (m.kind) {
    case "ConstDecl":
      return `${ind}${printAttrs(m.attrs)}${printVis(m.vis)}const ${m.name}: ${printType(m.type)} = ${printExpr(m.value, 0, ind)}`;
    case "FieldDecl":
      return `${ind}${printFieldDeclInline(m, ind)}`;
    case "InvariantClause":
      return `${ind}invariant ${printExpr(m.expr, 0, ind)}`;
    case "InvariantBlock": {
      const inner = `${ind}    `;
      const exprs = m.exprs.map((e) => `${inner}${printExpr(e, 0, inner)}`).join("\n");
      return `${ind}invariant {\n${exprs}\n${ind}}`;
    }
    case "DelegateClause":
      return `${ind}delegate ${printTypeName(m.target)} to self.${m.member}`;
  }
}

function printContract(c: ContractClause, ind: string): string {
  if (c.kind === "RequiresClause") {
    let s = `${ind}requires ${printCond(c.expr, ind)}`;
    if (c.elseExpr !== null) s += ` else ${printExpr(c.elseExpr, 0, ind)}`;
    return s;
  }
  return `${ind}ensures ${printCond(c.expr, ind)}`;
}

/** 打印循环头 invariant / decreases 子句行（空 = 无子句） */
function printLoopClauses(
  invariants: readonly Expr[] | undefined,
  decreases: readonly Expr[] | undefined,
  ind: string,
  inline = false,
): string[] {
  const lines: string[] = [];
  for (const inv of invariants ?? []) lines.push(`${ind}invariant ${printCond(inv, ind, inline)}`);
  if (decreases !== undefined && decreases.length > 0) {
    lines.push(`${ind}decreases ${decreases.map((e) => printCond(e, ind, inline)).join(", ")}`);
  }
  return lines;
}

/** FnHeader（含契约与 decreases 换行布局）+ 可选块体；trait 方法无块 = 纯签名 */
function printFnDecl(d: Extract<TopDecl, { kind: "FnDecl" }>, ind: string): string {
  let head = `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}${d.isSpin ? "@spin " : ""}${d.isConst ? "const " : ""}${d.isIter ? "iter " : ""}${d.isAsync ? "async " : ""}fn ${d.name}${printTypeParams(d.typeParams)}`;
  head += `(${printParams(d.params, d.variadic, ind)})`;
  if (d.ret !== null) head += ` -> ${printReturnSpec(d.ret)}`;
  if (d.mask !== null) head += ` mask [${d.mask.join(", ")}]`;
  const lines = [head, ...d.contracts.map((c) => printContract(c, `${ind}    `))];
  if (d.decreases !== undefined && d.decreases.length > 0) {
    lines.push(`${ind}    decreases ${d.decreases.map((e) => printCond(e, `${ind}    `)).join(", ")}`);
  }
  if (d.body !== null) lines[lines.length - 1] += ` ${printBlock(d.body, lines.length > 1 ? `${ind}    ` : ind)}`;
  return lines.join("\n");
}

function printTraitMember(m: TraitMember, ind: string): string {
  if (m.kind === "AssocTypeDecl") {
    return `${ind}type ${m.name}${m.bounds !== null ? `: ${m.bounds.map(printTypeName).join(" + ")}` : ""}`;
  }
  return printFnDecl(m, ind);
}

function printImplMember(m: ImplMember, ind: string): string {
  if (m.kind === "DelegateClause" || m.kind === "ConstDecl") return printStructMember(m, ind);
  if (m.kind === "AssocTypeBinding") return `${ind}type ${m.name} = ${printType(m.bound)}`;
  return printFnDecl(m, ind);
}

/** 顶层声明块 `{ ... }`（TopSpinIf 分支用） */
function printTopDeclBlock(items: readonly TopDecl[], ind: string): string {
  if (items.length === 0) return "{}";
  const inner = `${ind}    `;
  const body = items.map((x) => printTopDecl(x, inner)).join("\n\n");
  return `{\n${body}\n${ind}}`;
}

function printSpinIfDecl(d: Extract<TopDecl, { kind: "SpinIfDecl" }>, ind: string): string {
  let s = `${ind}@spin if ${printCond(d.cond, ind)} ${printTopDeclBlock(d.thenItems, ind)}`;
  if (d.elseBranch !== null) {
    if (Array.isArray(d.elseBranch)) {
      s += ` else ${printTopDeclBlock(d.elseBranch, ind)}`;
    } else {
      s += ` else ${printSpinIfDecl(d.elseBranch as Extract<TopDecl, { kind: "SpinIfDecl" }>, ind).trimStart()}`;
    }
  }
  return s;
}

/** 顶层声明 → 行组（声明间空行由 printModule 负责） */
export function printTopDecl(d: TopDecl, ind = ""): string {
  const inner = `${ind}    `;
  switch (d.kind) {
    case "ModuleDecl":
      return `${ind}module ${d.path.join(".")}`;
    case "ImportDecl": {
      let s = `${ind}${d.isPub ? "pub " : ""}import ${d.path.join(".")}`;
      if (d.names !== null) s += `.{${d.names.join(", ")}}`;
      return s;
    }
    case "ImportCDecl":
      return `${ind}import c ${d.target} as ${d.alias}`;
    case "ErrorDecl":
    case "EnumDecl": {
      const kw = d.kind === "ErrorDecl" ? "error" : "enum";
      const variants = d.variants.map((v) => printVariant(v, inner)).join("\n");
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}${kw} ${d.name}${d.kind === "EnumDecl" ? printTypeParams(d.typeParams) : ""} {\n${variants}\n${ind}}`;
    }
    case "StructDecl": {
      if (d.members.length === 0) return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}struct ${d.name}${printTypeParams(d.typeParams)} {}`;
      const members = d.members.map((m) => printStructMember(m, inner)).join("\n");
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}struct ${d.name}${printTypeParams(d.typeParams)} {\n${members}\n${ind}}`;
    }
    case "TraitDecl": {
      const supers = d.supertraits && d.supertraits.length > 0 ? `: ${d.supertraits.map(printTypeName).join(" + ")}` : "";
      const members = d.members.map((m) => printTraitMember(m, inner)).join("\n");
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}trait ${d.name}${printTypeParams(d.typeParams)}${supers} {\n${members}\n${ind}}`;
    }
    case "ImplDecl": {
      let head = `${ind}impl${printTypeParams(d.typeParams)} ${printTypeName(d.target)}`;
      if (d.forType !== null) head += ` for ${printType(d.forType)}`;
      const members = d.members.map((m) => printImplMember(m, inner)).join("\n");
      return `${head} {\n${members}\n${ind}}`;
    }
    case "FnDecl":
      return printFnDecl(d, ind);
    case "ConstDecl":
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}const ${d.name}: ${printType(d.type)} = ${printExpr(d.value, 0, ind)}`;
    case "TypeAliasDecl": {
      const parts: string[] = [];
      if (d.targets.length > 0) parts.push(d.targets.map(printType).join(" | "));
      if (d.boundTargets && d.boundTargets.length > 0) parts.push(d.boundTargets.map(printTypeName).join(" + "));
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}type ${d.name}${printTypeParams(d.typeParams)} = ${parts.join(" + ")}`;
    }
    case "StaticDecl":
      return `${ind}${printAttrs(d.attrs)}${printVis(d.vis)}static ${d.name}: ${printType(d.type)} = ${printExpr(d.value, 0, ind)}`;
    case "SpinIfDecl":
      return printSpinIfDecl(d, ind);
    case "BlueprintAssert": {
      const lhs = printExpr(d.expr, 0, ind);
      if (d.errorType !== null) return `${ind}${lhs} => err(${printTypeName(d.errorType)})`;
      return `${ind}${lhs} => ${printExpr(d.expected!, 0, ind)}`;
    }
    case "BlueprintTestBlock":
      return `${ind}test ${d.desc} ${printBlock(d.body, ind)}`;
  }
}

/** 模块文件 → 源码（声明间空行；末尾单换行） */
export function printModule(file: ModuleFile): string {
  const parts: string[] = [];
  if (file.module !== null) parts.push(printTopDecl(file.module, ""));
  for (const item of file.items) parts.push(printTopDecl(item, ""));
  return `${parts.join("\n\n")}\n`;
}

// ---------------------------------------------------------------------------
// 结构等价比较（往返恒等判定）：忽略 span；数字字面量归一（1_000 ≡ 1000）
// ---------------------------------------------------------------------------

/** 数字字面量归一：去 `_` 视觉分隔符（§A.8 允许各进制任意插 `_`） */
function normalizeNumericRaw(raw: string): string {
  return raw.replaceAll("_", "");
}

/** 结构化归一：剥离 span；LiteralExpr/PatternLiteral 数字原文与 TypeArray.len 归一 */
function canonicalize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalize);
  if (v !== null && typeof v === "object") {
    const rec = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      if (
        k === "value" &&
        (rec.kind === "LiteralExpr" || rec.kind === "PatternLiteral") &&
        (rec.litKind === "int" || rec.litKind === "float") &&
        typeof val === "string"
      ) {
        out[k] = normalizeNumericRaw(val);
        continue;
      }
      if (k === "len" && rec.kind === "TypeArray" && typeof val === "string") {
        out[k] = normalizeNumericRaw(val);
        continue;
      }
      out[k] = canonicalize(val);
    }
    return out;
  }
  return v;
}

/** 结构等价：忽略 span 与数字字面量 `_` 差异（两棵 AST 均须为 parser 直系产出，
 *  字段插入序一致，故规范形 JSON 序稳定） */
export function astEquivalent(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}

// ============================================================================
// resolver —— 名字解析（语言表面统一 S4；规则见 surface/02 §7、路径提案 §3）
//
// 在 desugar 之前运行，输出侧表而不改写 AST：
//   kinds：点分链（FieldExpr）→ 分类；desugar 把非字段类去糖为 opaque 引用；
//   diagnostics：E0316（内层名字与可见外层名字冲突）/ E0317（同一作用域内
//     模块、类型、值声明同名）/ E0318（泛型实参附着于模块段）/ E0111（drop(x)）。
// 名字四类：值绑定 / 值声明（自由函数、常量、成员导入）/ 类型 / 模块。蓝图不可用
// 的外部成员登记为 external（种类未知，迁移计划 Q2）：唯一性照常检查，以它为首段
// 的路径按 opaque 处理。值位置的名字在可见作用域里找不到时报 E0347（S1.6，surface/02
// §7 第 7 条）；类型 / 构造位置的未声明裸名同样报 E0347（台账 D29，2026-11-09 用户裁定：外部不透明类型须经已导入模块
// 限定，`m.Foo`）；desugar 仍按字段链处理，不连带其他诊断。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { Block, Expr, FnDecl, ModuleFile, Pattern, Stmt, TopDecl, TypeExpr, TypeName, TypeParam } from "../core/ast.ts";
import { E0111, FIX_E0111 } from "../frontend/forbid.ts";
import { BUILTIN_ERRORS, BUILTIN_FUNCS, PRELUDE_BUILTIN_NAMES } from "../sema/builtins.ts";
import { DEFERRED_HOSTS } from "../verify/predicates.ts";

export type PathKind = "module-member" | "variant" | "assoc" | "value-decl" | "external" | "field-chain" | "unresolved";

/** 首段名字的种类 */
type NameKind = "value" | "value-decl" | "type" | "module" | "external";

export interface ResolveDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

export interface ResolveResult {
  /** 每条点分链最外层 FieldExpr → 首段决定的路径分类（surface_terms 投影用） */
  readonly chains: Map<object, PathKind>;
  /** desugar 应按 opaque 引用处理的 FieldExpr 节点 */
  readonly opaque: Set<object>;
  readonly diagnostics: ResolveDiagnostic[];
}

export const E0316 = "E0316_NAME_SHADOWS_OUTER_NAME";
export const E0317 = "E0317_DUPLICATE_NAME";
export const E0318 = "E0318_GENERIC_ARGS_ON_MODULE";
export const E0347 = "E0347_UNDECLARED_NAME";
/** 末段相同、路径不同的两个模块同时导入后，只写末段的引用有歧义（台账 D43，2026-11-10 用户裁定；surface/02 §7 第 7 条） */
export const E0350 = "E0350_AMBIGUOUS_MODULE_NAME";
const FIX_E0347 = "名字未声明或未导入：检查拼写；局部绑定只在其声明语句之后可见；其他模块的成员先 import。";

/**
 * prelude：现行内建名（core/01 标量与字符串、surface/03 Vec / SlotBuf / SlotPut、next/04 BumpArena、
 * core/04 AnyError）与包根 std。
 */
const PRELUDE_TYPES = [
  "i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16", "u32", "u64", "u128", "usize",
  "f16", "f32", "f64", "bool", "char", "str", "String", "literal",
  "Vec", "SlotBuf", "SlotPut", "BumpArena", "AnyError",
  ...PRELUDE_BUILTIN_NAMES,
];
const PRELUDE_MODULES = ["std"];
/**
 * 类型位置的内建名：不是 prelude 的"声明"，但不能报未声明——`void` / `never`；写了 Rust 式 `Option` / `Result` 的另有专码
 * （E0107）；特性未放开的延迟域属主名（类型位出现归 E0109）
 */
const TYPE_POSITION_BUILTINS: ReadonlySet<string> = new Set(["void", "never", "Option", "Result", ...DEFERRED_HOSTS]);
/** 值位置的内建名：不进作用域（不参与唯一性），只用于 E0347 放行。 */
const VALUE_BUILTINS: ReadonlySet<string> = new Set([
  "assert",
  // vnext 域局部槽宿主（next/02 §7），尚未进 next/10 与 prelude
  "ThreadLocal",
  "FiberLocal",
  ...[...BUILTIN_FUNCS.keys()].filter((k) => !k.includes(".")),
]);

interface Scope {
  readonly names: Map<string, NameKind>;
}

const KIND_TEXT: Record<NameKind, string> = {
  value: "值绑定",
  "value-decl": "值声明",
  type: "类型",
  module: "模块",
  external: "导入成员",
};

export function resolveModule(file: ModuleFile, blueprints: readonly ModuleFile[] = [], loaded: readonly ModuleFile[] = []): ResolveResult {
  const chains = new Map<object, PathKind>();
  const opaque = new Set<object>();
  const diagnostics: ResolveDiagnostic[] = [];
  const variants = new Map<string, Set<string>>(); // 枚举 / 错误类型 → 变体名
  for (const err of BUILTIN_ERRORS) {
    variants.set(err.name, new Set(err.variants));
  }
  variants.set("Ordering", new Set(["Less", "Equal", "Greater"]));
  variants.set("SlotPut", new Set(["Placed", "Full"]));

  const diag = (code: string, message: string, fixRecipe: string, span: SourceSpan): void => {
    diagnostics.push({ code, message, fixRecipe, span });
  };

  // ---------------- 作用域 ----------------
  const prelude: Scope = { names: new Map() };
  for (const t of PRELUDE_TYPES) prelude.names.set(t, "type");
  for (const m of PRELUDE_MODULES) prelude.names.set(m, "module");
  for (const fn of ["__jn_mem_swap", "__jn_mem_replace", "__jn_mem_take"]) prelude.names.set(fn, "value-decl");
  const moduleScope: Scope = { names: new Map() };
  /** 当前文件的模块级声明（名字 → 种类与来源）：同层重名判定用；来源只有导入有（完整路径），声明为 undefined */
  const fileDecls = new Map<string, { readonly kind: NameKind; readonly origin: string | undefined }>();
  const declareModuleLevel = (name: string, kind: NameKind, span: SourceSpan, isCurrentFile = false, origin?: string): void => {
    if (isCurrentFile && kind === "type" && PRELUDE_BUILTIN_NAMES.has(name) && !span.file.replace(/\\/g, "/").includes("library/builtin/")) {
      diag(
        E0317,
        `顶层声明 \`${name}\` 与全局内建类型/契约/错误重名（builtin 层符号全局预置，禁止重定义）`,
        `将该声明改名，避免与内建符号 \`${name}\` 冲突`,
        span,
      );
      return;
    }
    const prev = moduleScope.names.get(name);
    if (prev !== undefined && prev !== kind) {
      diag(E0317, `\`${name}\` 在同一作用域内既是${KIND_TEXT[prev]}又是${KIND_TEXT[kind]}`, "改名，使模块、类型与值声明互不同名", span);
      return;
    }
    if (isCurrentFile && (kind === "external" || kind === "type" || kind === "value-decl")) {
      // 同层（surface/02 §7 第 3 条，台账 D43、D49 ②）：同一模块内类型、函数、常量不得同名，成员导入引入的名字也在内，报 E0317；
      // 同一路径重复成员导入是同一个成员，不算冲突。末段相同而路径不同的两个模块可同时导入（kind=module，不在此列）。
      // 只比当前文件的声明：配对的 `.jni` 蓝图与 `.jn` 实现里的同名声明是同一个实体的两侧，不算冲突
      const seen = fileDecls.get(name);
      if (seen === undefined) fileDecls.set(name, { kind, origin });
      else if (origin === undefined || seen.origin !== origin) {
        diag(E0317, `\`${name}\` 在同一作用域内重复声明${seen.origin !== undefined ? `（成员导入 ${seen.origin}）` : ""}`, "改名，或删去重复的声明 / 导入；成员导入的同名项可改用模块限定（`import a.b` 后写 `b.P`）", span);
        return;
      }
    }
    moduleScope.names.set(name, kind);
  };
  /** 已导入模块的完整路径（`import foo.bar.{X}` 与 `import foo.bar` 都是 [foo, bar]），类型位置的多段路径用它限定 */
  const importPaths: (readonly string[])[] = [];
  /** 模块导入的末段 → 路径集合（`import a.b` 以末段 `b` 为名）；多于一个路径的末段，只写末段的引用有歧义（E0350） */
  const moduleImports = new Map<string, Set<string>>();
  for (const f of [...blueprints, file]) {
    for (const d of f.items) {
      if (d.kind !== "ImportDecl" || d.path.length === 0) continue;
      importPaths.push(d.path);
      if (d.names === null) {
        const last = d.path[d.path.length - 1]!;
        const set = moduleImports.get(last) ?? new Set<string>();
        set.add(d.path.join("."));
        moduleImports.set(last, set);
      }
    }
  }
  const ambiguousModule = (name: string): boolean => (moduleImports.get(name)?.size ?? 0) > 1;
  /** 点分路径的各段以某个导入路径为真前缀：导入路径的完整限定（`import geo.shapes` 之后的 `geo.shapes.area`，台账 D43） */
  const qualifiedByImportPath = (segs: readonly string[]): boolean =>
    importPaths.some((p) => p.length < segs.length && p.every((x, i) => segs[i] === x));
  /** `import c "…" as m` 的别名：外部 C 库，成员不在蓝图里 */
  const cAliases = new Set<string>();
  for (const f of [...blueprints, file]) for (const d of f.items) if (d.kind === "ImportCDecl") cAliases.add(d.alias);
  /**
   * 台账 D48：模块根名之后的点分路径必须是合法的限定——根是导入的末段（`io.println`）、`import c` 别名，或者导入路径是它的前缀
   * （`std.io.println`）。其余（`import std.io` 之后的 `std.nope.println`）是没导入的路径，报 E0347。
   * 返回 null 表示合法；否则返回出错的前缀文字
   */
  const modulePathProblem = (segs: readonly string[]): string | null => {
    const root = segs[0]!;
    if (moduleImports.has(root) || cAliases.has(root) || qualifiedByImportPath(segs)) return null;
    // 只管蓝图可用的包：根名下没有任何已装载模块时（`std.codec.Foo` 在无包上下文里），仍按外部成员放行（surface/02 §7 第 7 条）
    if (![...loadedByPath.keys()].some((k) => k === root || k.startsWith(`${root}.`))) return null;
    return segs.slice(0, 2).join(".");
  };
  /** 已装载模块（蓝图可用，surface/02 §7 第 7 条的外部成员只适用于蓝图不可用的模块）：按模块路径取文件 */
  const loadedByPath = new Map<string, ModuleFile>();
  for (const f of [...loaded, ...blueprints]) {
    const mp = f.module !== null && f.module !== undefined ? f.module.path.join(".") : "";
    if (mp !== "" && !loadedByPath.has(mp)) loadedByPath.set(mp, f);
  }
  /** 点分路径的模块前缀：首段走导入别名（末段）或已装载模块路径，再逐段接子模块；返回模块路径与后续成员的下标 */
  const loadedModulePrefix = (segs: readonly string[]): { readonly mod: ModuleFile; readonly modPath: string; readonly next: number } | null => {
    const aliasPaths = moduleImports.get(segs[0]!);
    let modPath: string | null = aliasPaths !== undefined && aliasPaths.size === 1 ? [...aliasPaths][0]! : loadedByPath.has(segs[0]!) ? segs[0]! : null;
    let i = 1;
    if (modPath === null) {
      for (let j = segs.length - 1; j >= 1 && modPath === null; j--) {
        const p = segs.slice(0, j).join(".");
        if (loadedByPath.has(p)) { modPath = p; i = j; }
      }
    }
    if (modPath === null) return null;
    while (i < segs.length && loadedByPath.has(`${modPath}.${segs[i]}`)) { modPath = `${modPath}.${segs[i]}`; i += 1; }
    const mod = loadedByPath.get(modPath);
    return mod === undefined ? null : { mod, modPath, next: i };
  };
  /** 已装载模块上的未知成员（值位置与类型位置同判）：返回缺的成员名与模块路径，查得到或模块未装载返回 null */
  const missingLoadedMember = (segs: readonly string[]): { readonly member: string; readonly modPath: string } | null => {
    const pre = loadedModulePrefix(segs);
    if (pre === null || pre.next >= segs.length) return null;
    const name = segs[pre.next]!;
    const has = pre.mod.items.some((it) => "name" in it && (it as { name: string }).name === name &&
      ((it as { vis?: string | null }).vis === "pub" || (it as { vis?: string | null }).vis === "pkg"));
    return has ? null : { member: name, modPath: pre.modPath };
  };
  for (const f of blueprints) {
    for (const d of f.items) collectTop(d, (n, k, s, o) => declareModuleLevel(n, k, s, false, o), variants);
  }
  for (const d of file.items) collectTop(d, (n, k, s, o) => declareModuleLevel(n, k, s, true, o), variants);

  const lookup = (stack: readonly Scope[], name: string): NameKind | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const k = stack[i].names.get(name);
      if (k !== undefined) return k;
    }
    return undefined;
  };

  /** 内层名字（值绑定 / 泛型形参 / 嵌套类型）与可见外层名字的冲突（E0316） */
  const bind = (stack: Scope[], name: string, kind: "value" | "type", span: SourceSpan): void => {
    if (name === "self" || name === "_") {
      stack[stack.length - 1].names.set(name, kind);
      return;
    }
    // 同一作用域内值绑定不得重名（surface/02 §7 第 3 条同层，台账 D49 ①，2026-11-10 用户裁定）；跨作用域的遮蔽（内层块、
    // 函数体对形参、`for` 绑定、不同 match 臂）不受限，函数形参与函数体是两层作用域
    if (kind === "value" && stack[stack.length - 1].names.get(name) === "value") {
      diag(E0317, `\`${name}\` 在同一作用域内重复声明`, "改名，或把后一个绑定放进内层块（跨作用域的遮蔽不受限）", span);
      return;
    }
    const outer = lookup(stack, name);
    const conflicts =
      outer !== undefined &&
      (kind === "value" ? outer !== "value" : outer === "type" || outer === "module" || outer === "external");
    if (conflicts) {
      diag(E0316, `\`${name}\` 与可见的${KIND_TEXT[outer!]}同名：内层名字不得改变外层路径的含义`, `把这个${kind === "value" ? "绑定" : "类型形参"}改名`, span);
    }
    stack[stack.length - 1].names.set(name, kind);
  };

  // ---------------- 类型 ----------------
  const checkTypeName = (stack: readonly Scope[], t: TypeName): void => {
    // 台账 D29：类型 / 构造位置的首段必须在可见作用域里（本模块或蓝图的声明、泛型形参、`Self`、prelude、成员导入、
    // 已导入的模块）。不再有"未声明的裸名算外部成员"的特例
    // 多段路径可以用已导入模块的完整路径限定：`import foo.bar.{Channel}` 之后的 `foo.bar.Channel`
    const head = t.path[0]!;
    const qualifiedByImport = t.path.length > 1 && qualifiedByImportPath(t.path);
    if (lookup(stack, head) === undefined && !TYPE_POSITION_BUILTINS.has(head) && !qualifiedByImport) undeclared(head, t.span);
    if (t.path.length > 1 && lookup(stack, head) === "module" && !ambiguousModule(head)) {
      const bad = modulePathProblem(t.path);
      if (bad !== null) diag(E0347, `路径 \`${bad}\` 没有导入`, FIX_E0347, t.span);
      else {
        const miss = missingLoadedMember(t.path);
        if (miss !== null) diag(E0347, `模块 \`${miss.modPath}\` 没有可见成员 \`${miss.member}\``, "检查成员名；成员须是 pub 声明", t.span);
      }
    }
    // 末段同名的两个模块同时导入：只写末段的限定有歧义（台账 D43）；完整路径的首段不是这个末段，不走这里
    if (t.path.length > 1 && lookup(stack, head) === "module" && ambiguousModule(head)) {
      diag(E0350, `模块名 \`${head}\` 有歧义：${[...moduleImports.get(head)!].join("、")} 都以它结尾`, "写到能区分为止，如完整路径 `" + [...moduleImports.get(head)!][0] + "." + t.path.slice(1).join(".") + "`", t.span);
    }
    // 首段为模块时，模块段携带泛型实参报 E0318（后续段的模块 / 类型边界待蓝图可用后精确化）
    if (lookup(stack, t.path[0]) === "module" && t.segArgs[0].length > 0) {
      diag(E0318, `模块段 \`${t.path[0]}\` 不能带泛型实参`, "把泛型实参写在类型段上，如 `std.codec.Foo<i64>`", t.span);
    }
    for (const args of t.segArgs) for (const a of args) walkType(stack, a);
  };
  const walkType = (stack: readonly Scope[], t: TypeExpr | null): void => {
    if (t === null) return;
    switch (t.kind) {
      case "TypeName":
        checkTypeName(stack, t);
        return;
      case "TypeNullable":
      case "TypeRef":
        walkType(stack, t.inner);
        return;
      case "TypeArray":
        if (t.lenExpr !== undefined) walkExpr(stack as Scope[], t.lenExpr);
        walkType(stack, t.elem);
        return;
      case "TypeSlice":
        walkType(stack, t.elem);
        return;
      case "TypeDyn":
        checkTypeName(stack, t.target);
        return;
      case "TypeTuple":
        for (const i of t.items) walkType(stack, i);
        return;
      case "TypeFn":
        for (const p of t.params) walkType(stack, p);
        walkType(stack, t.ret.type);
        return;
      case "TypeResult":
        walkType(stack, t.ok);
        if (t.error.kind === "ErrorSingle") checkTypeName(stack, t.error.target);
        else if (t.error.kind === "ErrorUnion") for (const e of t.error.targets) checkTypeName(stack, e);
        return;
      case "TypeBrand":
        return;
      case "TypeConstArg":
        walkExpr(stack as Scope[], t.expr);
        return;
    }
  };

  // ---------------- 未声明名字（E0347） ----------------
  const undeclared = (name: string, span: SourceSpan): void => {
    // 管道右侧顶层实参位的 `_` 在去糖时已换成左端值（next/00 §8.1），还留在 Core 里的 `_` 都在非占位位置（台账 D34 ②）
    if (name === "_") {
      diag(E0347, "`_` 只能作管道 `|>` 右侧调用的顶层实参占位，其他位置它不是值", "`_` 要放在 `x |> f(a, _)` 这样的右侧调用实参位；其他位置写具名绑定", span);
      return;
    }
    diag(E0347, `名字 \`${name}\` 未声明`, FIX_E0347, span);
  };
  const checkValueName = (stack: readonly Scope[], name: string, span: SourceSpan): void => {
    if (lookup(stack, name) === undefined && !VALUE_BUILTINS.has(name)) undeclared(name, span);
  };

  // ---------------- 点分链分类 ----------------
  const classify = (stack: readonly Scope[], outer: Expr & { kind: "FieldExpr" }): void => {
    const links: (Expr & { kind: "FieldExpr" })[] = [];
    let cur: Expr = outer;
    while (cur.kind === "FieldExpr") {
      links.unshift(cur);
      cur = cur.target;
    }
    const root = cur.kind === "IdentExpr" ? cur.name : cur.kind === "SelfExpr" ? "self" : null;
    if (root === null) return; // 非纯链（调用结果等）：首段不是名字，交给普通遍历
    handled.add(cur);
    const kind = lookup(stack, root);
    const first = links[0];
    let pathKind: PathKind;
    switch (kind) {
      case "value":
        pathKind = "field-chain";
        break;
      case "value-decl":
        pathKind = "value-decl";
        break;
      case "type":
        pathKind = variants.get(root)?.has(first.name) ? "variant" : "assoc";
        opaque.add(first);
        break;
      case "external":
        pathKind = "external";
        opaque.add(first);
        break;
      case "module":
        pathKind = "module-member";
        for (const l of links) opaque.add(l);
        {
          const segs = [root, ...links.map((l) => l.name)];
          // 整条路径恰好是导入路径（或它的前缀）：是模块名，不是值（台账 D47 后首段也是模块名，`return geo.shapes` 不能悄悄放行）
          if (importPaths.some((p) => segs.length <= p.length && segs.every((x, i) => p[i] === x))) {
            diag(E0347, `\`${segs.join(".")}\` 是模块路径，不是值`, FIX_E0347, outer.span);
          }
          const bad = ambiguousModule(root) ? null : modulePathProblem(segs);
          if (bad !== null) diag(E0347, `路径 \`${bad}\` 没有导入`, FIX_E0347, cur.span);
          else {
            const miss = missingLoadedMember(segs);
            if (miss !== null) diag(E0347, `模块 \`${miss.modPath}\` 没有可见成员 \`${miss.member}\``, "检查成员名；成员须是 pub 声明", cur.span);
          }
        }
        if (ambiguousModule(root)) {
          diag(E0350, `模块名 \`${root}\` 有歧义：${[...moduleImports.get(root)!].join("、")} 都以它结尾`, "写到能区分为止，如完整路径 `" + [...moduleImports.get(root)!][0] + "." + links.map((l) => l.name).join(".") + "`", cur.span);
        }
        break;
      default:
        // 导入路径的完整限定（台账 D43）：`import geo.shapes` 之后的 `geo.shapes.area()`，首段不是可见名字，但导入路径是它的前缀
        if (lookup(stack, root) === undefined && !VALUE_BUILTINS.has(root) && qualifiedByImportPath([root, ...links.map((l) => l.name)])) {
          pathKind = "module-member";
          for (const l of links) opaque.add(l);
          const miss = missingLoadedMember([root, ...links.map((l) => l.name)]);
          if (miss !== null) diag(E0347, `模块 \`${miss.modPath}\` 没有可见成员 \`${miss.member}\``, "检查成员名；成员须是 pub 声明", cur.span);
          break;
        }
        pathKind = "unresolved";
        checkValueName(stack, root, cur.span);
    }
    chains.set(outer, pathKind);
    for (const l of links) handled.add(l);
  };

  // ---------------- 遍历 ----------------
  const handled = new Set<object>();

  const walkExpr = (stack: Scope[], e: Expr | null): void => {
    if (e === null) return;
    switch (e.kind) {
      case "IdentExpr":
        // 点分链首段由 classify 负责，这里不重报
        if (!handled.has(e)) {
          checkValueName(stack, e.name, e.span);
          // 单独的模块名不是值（`return shapes`）：此前整条路径靠“类型未知放行”漏过，D47 把导入路径首段也登记成模块名后更要守住
          if (lookup(stack, e.name) === "module") diag(E0347, `\`${e.name}\` 是模块名，不是值`, FIX_E0347, e.span);
        }
        return;
      case "SelfExpr":
        if (!handled.has(e)) checkValueName(stack, "self", e.span);
        return;
      case "FieldExpr":
        if (!handled.has(e)) classify(stack, e);
        walkExpr(stack, e.target);
        return;
      case "BinaryExpr": {
        walkExpr(stack, e.left);
        // `x is P(v) && v > 0`：左侧模式绑定在右侧可见（next/00 §1.5 第 10 级）
        if (e.op === "&&") {
          const inner: Scope[] = [...stack, { names: new Map() }];
          for (const p of isPatterns(e.left)) bindPatternQuiet(inner, p);
          walkExpr(inner, e.right);
        } else walkExpr(stack, e.right);
        return;
      }
      case "CallExpr":
        if (e.callee.kind === "IdentExpr" && e.callee.name === "drop") {
          const k = lookup(stack, "drop");
          if (k !== "value" && k !== "value-decl" && k !== "external") {
            diag(E0111, "`drop(x)` 不是释放写法。", FIX_E0111, e.span);
            for (const a of e.args) walkExpr(stack, a.value); // 已报 E0111，不再把 drop 报成未声明
            return;
          }
        }
        walkExpr(stack, e.callee);
        for (const a of e.args) walkExpr(stack, a.value);
        return;
      case "ClosureExpr": {
        const inner: Scope[] = [...stack, { names: new Map() }];
        for (const c of e.captures) {
          if (c.init !== null) walkExpr(stack, c.init);
          else checkValueName(stack, c.name, c.span);
          inner[inner.length - 1].names.set(c.name, "value");
        }
        for (const p of e.params) {
          walkType(inner, p.type);
          bind(inner, p.name, "value", p.span);
        }
        if (e.variadic !== null) bind(inner, e.variadic.name, "value", e.variadic.span);
        if (e.ret !== null) walkType(inner, e.ret.type);
        if (e.body.kind === "Block") walkBlock(inner, e.body);
        else walkExpr(inner, e.body);
        return;
      }
      case "MatchExpr":
        walkExpr(stack, e.scrutinee);
        for (const arm of e.arms) {
          const inner: Scope[] = [...stack, { names: new Map() }];
          bindPattern(inner, arm.pattern);
          walkExpr(inner, arm.guard);
          if (arm.body.kind === "Block") walkBlock(inner, arm.body);
          else walkExpr(inner, arm.body);
        }
        return;
      case "IfExpr": {
        walkExpr(stack, e.cond);
        const inner: Scope[] = [...stack, { names: new Map() }];
        for (const p of isPatterns(e.cond)) bindPattern(inner, p);
        walkBlock(inner, e.then);
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") walkBlock(stack, e.elseBranch);
          else walkExpr(stack, e.elseBranch);
        }
        return;
      }
      case "CatchExpr": {
        walkExpr(stack, e.inner);
        const inner: Scope[] = [...stack, { names: new Map() }];
        if (e.binder !== null) bind(inner, e.binder, "value", e.span);
        if (e.body.kind === "Block") walkBlock(inner, e.body);
        else walkExpr(inner, e.body);
        return;
      }
      case "ConstructExpr":
        if (e.head.kind === "RecordHead") checkTypeName(stack, e.head.type);
        if (e.head.kind === "ArrayHead") {
          walkExpr(stack, e.head.len);
          walkType(stack, e.head.elem);
        }
        if (e.init.kind === "FieldInits") for (const f of e.init.items) walkExpr(stack, f.value);
        else if (e.init.kind === "PosInits") for (const x of e.init.items) walkExpr(stack, x);
        else walkExpr(stack, e.init.value);
        return;
      case "CastExpr":
        walkExpr(stack, e.target);
        walkType(stack, e.toType);
        return;
      case "TypeQueryExpr":
        walkType(stack, e.targetType);
        return;
      default:
        walkChildren(stack, e);
    }
  };

  /** 其余表达式：按字段遍历子表达式 / 块 */
  const walkChildren = (stack: Scope[], node: object): void => {
    for (const [k, v] of Object.entries(node)) {
      if (NON_CHILD_KEYS.has(k) || v === null || typeof v !== "object") continue;
      for (const item of Array.isArray(v) ? v : [v]) {
        if (item === null || typeof item !== "object" || typeof (item as { kind?: unknown }).kind !== "string") continue;
        const kind = (item as { kind: string }).kind;
        if (kind === "FnDecl") walkFn(stack, item as FnDecl); // trait 成员：形参进作用域
        else if (kind === "Block") walkBlock(stack, item as Block);
        else if (kind.startsWith("Type")) walkType(stack, item as TypeExpr);
        else if (kind === "CallArg") walkExpr(stack, (item as { value: Expr }).value);
        else if (kind.endsWith("Expr") || kind === "DivergeExpr") walkExpr(stack, item as Expr);
        else walkChildren(stack, item);
      }
    }
  };

  /** 同一模式第二次进入作用域（`&&` 右侧、循环体）：只登记，不重复查 E0316 / E0318。 */
  const bindPatternQuiet = (stack: Scope[], p: Pattern): void => {
    switch (p.kind) {
      case "PatternBinding":
        stack[stack.length - 1].names.set(p.name, "value");
        return;
      case "PatternVariant":
        for (const sub of p.tuple ?? []) bindPatternQuiet(stack, sub);
        for (const f of p.record ?? []) {
          if (f.pattern === null) stack[stack.length - 1].names.set(f.name, "value");
          else bindPatternQuiet(stack, f.pattern);
        }
        return;
      case "PatternSome":
      case "PatternOk":
      case "PatternErr":
        bindPatternQuiet(stack, p.inner);
        return;
      default:
        return;
    }
  };

  const bindPattern = (stack: Scope[], p: Pattern): void => {
    switch (p.kind) {
      case "PatternBinding":
        bind(stack, p.name, "value", p.span);
        return;
      case "PatternVariant":
        checkTypeName(stack, p.type);
        for (const sub of p.tuple ?? []) bindPattern(stack, sub);
        for (const f of p.record ?? []) {
          if (f.pattern === null) bind(stack, f.name, "value", f.span);
          else bindPattern(stack, f.pattern);
        }
        return;
      case "PatternSome":
      case "PatternOk":
      case "PatternErr":
        bindPattern(stack, p.inner);
        return;
      default:
        return;
    }
  };

  const walkStmt = (stack: Scope[], s: Stmt): void => {
    switch (s.kind) {
      case "ValStmt":
        walkType(stack, s.typeAnn);
        walkExpr(stack, s.value);
        bindPattern(stack, s.pattern);
        return;
      case "VarStmt":
        walkType(stack, s.typeAnn);
        walkExpr(stack, s.value);
        bind(stack, s.name, "value", s.span);
        return;
      case "ForStmt": {
        walkExpr(stack, s.iter);
        const inner: Scope[] = [...stack, { names: new Map() }];
        walkType(inner, s.itemType);
        bind(inner, s.item, "value", s.span);
        if (s.second !== null) {
          walkType(inner, s.secondType);
          bind(inner, s.second, "value", s.span);
        }
        walkBlock(inner, s.body);
        return;
      }
      case "WhileStmt": {
        walkExpr(stack, s.cond);
        const inner: Scope[] = [...stack, { names: new Map() }];
        for (const p of isPatterns(s.cond)) bindPattern(inner, p);
        walkBlock(inner, s.body);
        return;
      }
      case "AssignStmt":
        checkValueName(stack, s.target.base, s.target.span);
        walkChildren(stack, s.target);
        walkExpr(stack, s.value);
        return;
      case "GuardStmt":
        walkExpr(stack, s.cond);
        walkBlock(stack, s.elseBlock);
        for (const p of isPatterns(s.cond)) bindPattern(stack, p); // guard 绑定延续到剩余作用域
        return;
      default:
        walkChildren(stack, s);
    }
  };

  const walkBlock = (stack: Scope[], b: Block): void => {
    const inner: Scope[] = [...stack, { names: new Map() }];
    for (const s of b.stmts) walkStmt(inner, s);
    walkExpr(inner, b.tail);
  };

  const bindTypeParams = (stack: Scope[], params: readonly TypeParam[]): void => {
    for (const tp of params) {
      if (tp.isConst) {
        if (tp.constType) checkTypeName(stack, tp.constType);
        bind(stack, tp.name, "value", tp.span);
      } else {
        bind(stack, tp.name, "type", tp.span);
        for (const b of tp.bounds ?? []) checkTypeName(stack, b);
        for (const ub of tp.unionBounds ?? []) walkType(stack, ub);
      }
    }
  };

  const walkFn = (stack: Scope[], fn: FnDecl): void => {
    const inner: Scope[] = [...stack, { names: new Map() }];
    bindTypeParams(inner, fn.typeParams);
    for (const p of fn.params) {
      walkType(inner, p.type);
      bind(inner, p.name, "value", p.span);
      walkExpr(inner, p.default);
    }
    if (fn.variadic !== null) {
      walkType(inner, fn.variadic.type);
      bind(inner, fn.variadic.name, "value", fn.variadic.span);
    }
    if (fn.ret !== null) walkType(inner, fn.ret.type);
    for (const c of fn.contracts) {
      walkExpr(inner, c.expr);
      if (c.kind === "RequiresClause") walkExpr(inner, c.elseExpr);
    }
    if (fn.body !== null) walkBlock(inner, fn.body);
  };

  const walkTop = (stack: Scope[], d: TopDecl): void => {
    switch (d.kind) {
      case "FnDecl":
        walkFn(stack, d);
        return;
      case "ImplDecl": {
        const inner: Scope[] = [...stack, { names: new Map([["Self", "type" as NameKind]]) }];
        bindTypeParams(inner, d.typeParams);
        checkTypeName(inner, d.target);
        walkType(inner, d.forType);
        for (const m of d.members) if (m.kind === "FnDecl") walkFn(inner, m);
        return;
      }
      case "StructDecl":
      case "EnumDecl":
      case "TraitDecl": {
        // struct 的 invariant / delegate 子句以 self 指代实例
        const inner: Scope[] = [...stack, { names: new Map([["Self", "type" as NameKind], ["self", "value" as NameKind]]) }];
        bindTypeParams(inner, d.typeParams);
        walkChildren(inner, d);
        return;
      }
      case "TypeAliasDecl": {
        const inner: Scope[] = [...stack, { names: new Map() }];
        bindTypeParams(inner, d.typeParams);
        for (const t of d.targets) walkType(inner, t);
        return;
      }
      default:
        walkChildren(stack, d);
    }
  };

  const top: Scope[] = [prelude, moduleScope];
  for (const d of file.items) walkTop(top, d);
  return { chains, opaque, diagnostics };
}

/** 模块级声明登记（类型 / 值声明 / 模块 / 外部成员）与变体表 */
function collectTop(
  d: TopDecl,
  declare: (name: string, kind: NameKind, span: SourceSpan, origin?: string) => void,
  variants: Map<string, Set<string>>,
): void {
  switch (d.kind) {
    case "StructDecl":
    case "TraitDecl":
    case "TypeAliasDecl":
      declare(d.name, "type", d.span);
      return;
    case "EnumDecl":
    case "ErrorDecl":
      declare(d.name, "type", d.span);
      variants.set(d.name, new Set(d.variants.map((v) => v.name)));
      return;
    case "FnDecl":
    case "ConstDecl":
    case "StaticDecl":
      declare(d.name, "value-decl", d.span);
      return;
    case "ImportDecl":
      // 台账 D47（用户 2026-11-10 裁定）：导入路径的首段也是限定路径的前缀（`import geo.shapes` 之后的 `geo.shapes.area()`），
      // 也按模块名登记——同名的值绑定报 E0316、同层的类型 / 值声明报 E0317，首段含义不随内层声明改变（surface/02 §7 第 3 条）
      if (d.path.length > 1) declare(d.path[0]!, "module", d.span, `prefix:${d.path[0]}`);
      if (d.names === null) declare(d.path[d.path.length - 1], "module", d.span, d.path.join("."));
      else for (const n of d.names) declare(n, "external", d.span, d.path.join("."));
      return;
    case "ImportCDecl":
      declare(d.alias, "module", d.span, `c:${d.alias}`);
      return;
    default:
      return;
  }
}

/** 条件中的 `x is P` 模式（含 `&&` 链左侧向右传递的绑定，§1.5 第 10 级） */
function isPatterns(e: Expr): Pattern[] {
  if (e.kind === "IsTestExpr") return [e.pattern];
  if (e.kind === "BinaryExpr" && e.op === "&&") return [...isPatterns(e.left), ...isPatterns(e.right)];
  return [];
}

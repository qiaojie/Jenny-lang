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

import { declKeyOf, keyOf, moduleKeyIn, moduleKeyOf, NON_CHILD_KEYS, SPUN_MOD_PREFIX, stampDeclKey, stampFieldKey, stampIdentKey, STD_PKG_ID, stdMemIntrinsicName } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { Block, Expr, FnDecl, IdentExpr, ImportDecl, ModuleFile, Pattern, ReturnSpec, Stmt, TopDecl, TypeAliasDecl, TypeExpr, TypeName, TypeParam } from "../core/ast.ts";
import { E0111, FIX_E0111 } from "../frontend/forbid.ts";
import { BUILTIN_CONST_MAP, BUILTIN_ERRORS_ACTIVE, BUILTIN_FUNCS, PRELUDE_BUILTIN_NAMES, STAGE2_OPENED_ERRORS } from "../sema/builtins.ts";
import { DEFERRED_ERRORS, DEFERRED_HOSTS, SPIN_GENERIC_PREDICATE_BIT } from "../sema/predicates.ts";
import { expandAliasWithMap, resolveImplTargetType } from "../sema/type_subst.ts";
import { ModulePaths, type MemberKind, type DeclRef, type PackageScope } from "./module_paths.ts";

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
  /** 蓝图可用的模块限定路径的解析结果（D48）：成员那一段起的每个链节点 → 声明 + 种类 + 成员之后的段；decl_check 只消费它 */
  readonly declRefs: Map<object, DeclRef>;
  readonly diagnostics: ResolveDiagnostic[];
  /** 类型身份覆盖（S2.1b-4 D56）：没写 `declKey` 又不是内建名 / 泛型形参 / `Self` / 已报错位置的 `TypeName`；应为空，非空是内部错误（`assertTypeKeys`） */
  readonly unstamped: readonly TypeName[];
}

/** 类型身份没写全：名字解析之后，仍有用户类型的 `TypeName` 没有 `declKey`（设计 §4.4 覆盖断言） */
export class TypeKeyCoverageError extends Error {}

export function assertTypeKeys(unstamped: readonly TypeName[], where: string): void {
  if (unstamped.length === 0) return;
  const at = unstamped.slice(0, 5).map((t) => `${t.path.join(".")}@${t.span.file}:${t.span.startLine}:${t.span.startCol}`).join("、");
  throw new TypeKeyCoverageError(`内部错误：类型身份覆盖不成立——${where}有 ${unstamped.length} 个类型名没有 declKey（${at}）`);
}

/** 只写类型身份、不报诊断：给索引范围内的其余模块（装载进来的依赖与同包模块）用，视角是该模块自己的导入（设计 §4.4） */
export function stampTypes(file: ModuleFile, loaded: readonly ModuleFile[], scope?: PackageScope): readonly TypeName[] {
  return resolveModule(file, [], loaded, scope, true).unstamped;
}

export const E0316 = "E0316_NAME_SHADOWS_OUTER_NAME";
export const E0317 = "E0317_DUPLICATE_NAME";
export const E0318 = "E0318_GENERIC_ARGS_ON_MODULE";
export const E0344 = "E0344_NON_CONST_EXPR";
export const E0347 = "E0347_UNDECLARED_NAME";
const E0339 = "E0339_UNKNOWN_MEMBER_OR_METHOD";
const MEMBER_TEXT: Record<MemberKind, string> = { fn: "函数", const: "常量", static: "静态变量", type: "类型", module: "模块" };
/** 末段相同、路径不同的两个模块同时导入后，只写末段的引用有歧义（台账 D43，2026-11-10 用户裁定；surface/02 §7 第 7 条） */
export const E0350 = "E0350_AMBIGUOUS_MODULE_NAME";
export const FIX_E0347 = "名字未声明或未导入：检查拼写；局部绑定只在其声明语句之后可见；其他模块的成员先 import。";

/**
 * prelude：现行内建名（core/01 标量与字符串、surface/03 Vec / SlotBuf / SlotPut、next/04 BumpArena、
 * core/04 AnyError）与包根 std。
 */
const PRELUDE_TYPES = [
  "i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16", "u32", "u64", "u128", "usize",
  "f16", "f32", "f64", "bool", "char", "str", "String", "literal",
  "Vec", "SlotBuf", "SlotPut", "InlineBuf", "BumpArena", "AnyError",
  ...PRELUDE_BUILTIN_NAMES,
  ...STAGE2_OPENED_ERRORS, // 阶段 2 登记、已放开的内建名（S2.2-1：HandleError）
];
const PRELUDE_MODULES = ["std"];
/**
 * 类型位置的内建名：不是 prelude 的"声明"，但不能报未声明——`void` / `never`；写了 Rust 式 `Option` / `Result` 的另有专码
 * （E0107）；特性未放开的延迟域属主名与内建错误名（类型位出现归 E0109；错误名随各卷回归进 next/10）
 */
const TYPE_POSITION_BUILTINS: ReadonlySet<string> = new Set(["void", "never", "Option", "Result", ...DEFERRED_HOSTS, ...DEFERRED_ERRORS]);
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

export function resolveModule(file: ModuleFile, blueprints: readonly ModuleFile[] = [], loaded: readonly ModuleFile[] = [], scope?: PackageScope, quiet = false): ResolveResult {
  let chains = new Map<object, PathKind>();
  let opaque = new Set<object>();
  const diagnostics: ResolveDiagnostic[] = [];
  /** 静默：不记诊断（给只写类型身份的遍历用）；`diagCount` 照数，用来判断某个类型名处有没有报错 */
  let muted = quiet;
  let diagCount = 0;
  const unstamped: TypeName[] = [];
  const visitedTypes = new Set<object>();
  let activeSpunDefModKey: string | null = null;
  let inSpinFn = false;
  const metaVarStack: string[] = [];
  const variants = new Map<string, Set<string>>(); // 枚举 / 错误类型 → 变体名
  for (const err of BUILTIN_ERRORS_ACTIVE) {
    variants.set(err.name, new Set(err.variants));
  }
  variants.set("Ordering", new Set(["Less", "Equal", "Greater"]));
  variants.set("SlotPut", new Set(["Placed", "Full"]));

  const diag = (code: string, message: string, fixRecipe: string, span: SourceSpan): void => {
    diagCount += 1;
    if (!muted) diagnostics.push({ code, message, fixRecipe, span });
  };

  // ---------------- 作用域 ----------------
  const prelude: Scope = { names: new Map() };
  for (const t of PRELUDE_TYPES) prelude.names.set(t, "type");
  for (const m of PRELUDE_MODULES) prelude.names.set(m, "module");
  if (file.pkgId === STD_PKG_ID) {
    for (const fn of ["__jn_mem_swap", "__jn_mem_replace", "__jn_mem_take"]) prelude.names.set(fn, "value-decl");
  }
  const moduleScope: Scope = { names: new Map() };
  /** 模块级声明与成员导入（名字 → 种类、导入来源、是否来自配对蓝图）：同层重名判定用，单文件与配对共用同一规则 */
  const modDecls = new Map<string, { readonly kind: NameKind; readonly origin: string | undefined; readonly fromBlueprint: boolean }>();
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
    if (kind === "external" || kind === "type" || kind === "value-decl") {
      // 同层（surface/02 §7 第 3 条，台账 D43、D49 ②、D210）：同一模块内（含配对的 `.jni` 与 `.jn` 两侧）类型、函数、常量不得同名，
      // 成员导入引入的名字也在内，报 E0317；单文件与配对共用这一处判定。
      // 允许的两种例外：(1) 同一路径的重复成员导入；(2) 配对蓝图与当前实现文件里的同名本地声明（同一实体的声明与实现 / 重述，由配对一致性检查核对）。
      const seen = modDecls.get(name);
      if (seen === undefined) {
        modDecls.set(name, { kind, origin, fromBlueprint: !isCurrentFile });
      } else if (isCurrentFile) {
        const sameImport = origin !== undefined && seen.origin === origin;
        const pairedLocal = seen.fromBlueprint && seen.origin === undefined && origin === undefined;
        if (pairedLocal) {
          modDecls.set(name, { kind, origin, fromBlueprint: false });
        } else if (!sameImport) {
          const detail = seen.origin !== undefined
            ? `（成员导入 ${seen.origin}）`
            : origin !== undefined && seen.fromBlueprint
              ? `（与配对蓝图的本地声明冲突，成员导入 ${origin}）`
              : "";
          diag(E0317, `\`${name}\` 在同一作用域内重复声明${detail}`, "改名，或删去重复的声明 / 导入；成员导入的同名项可改用模块限定（`import a.b` 后写 `b.P`）", span);
          return;
        }
      }
    }
    moduleScope.names.set(name, kind);
  };
  // 模块路径的单一解析入口（S2.1b-4 D48 结构修复）：引用处、类型位置、导入处、成员导入都走 ModulePaths；
  // 蓝图可用的模块按蓝图逐段解析，蓝图不可用才是外部成员（surface/02 §7 第 7 条）
  const paths = new ModulePaths(file, blueprints, loaded, scope);
  let declRefs = new Map<object, DeclRef>();
  const importKinds = new Map<ImportDecl, ReadonlyMap<string, MemberKind>>();
  /** 模块类型作用域（设计 §4.2）：本模块（当前文件与配对蓝图）声明的类型、成员导入的类型 → 类型身份键。泛型形参、`Self` 不在其中 */
  const typeKeys = new Map<string, string>();
  const badImports = new Set<string>();
  const thisModKey = moduleKeyOf(file);
  for (const f of [...blueprints, file]) {
    const modKey = moduleKeyIn(f, thisModKey);
    for (const d of f.items) {
      if ((d.kind === "StructDecl" || d.kind === "EnumDecl" || d.kind === "ErrorDecl" || d.kind === "TraitDecl" || d.kind === "TypeAliasDecl") && !PRELUDE_BUILTIN_NAMES.has(d.name) && !typeKeys.has(d.name)) {
        typeKeys.set(d.name, declKeyOf(modKey, d.name));
      }
    }
  }
  /** 模块级值声明（函数、常量、静态变量）的身份键：本模块声明、成员导入的值；`IdentExpr.declKey` 的来源（裁定 2：函数同样按声明区分） */
  const valueKeys = new Map<string, string>();
  /** 台账 D214 / D217（N1 单一判定点）：本模块、成员导入的编译期常量名，以及本模块与已装载依赖模块类型的关联常量（按属主类型 declKey 索引） */
  const constNames = new Set<string>();
  const assocConstByKey = new Map<string, Set<string>>();
  const addAssocConst = (ownerKey: string, member: string): void => {
    let s = assocConstByKey.get(ownerKey);
    if (s === undefined) { s = new Set(); assocConstByKey.set(ownerKey, s); }
    s.add(member);
  };
  const staticMembers = new Map<string, DeclRef["member"]>();
  for (const f of [...blueprints, file]) {
    const modKey = moduleKeyIn(f, thisModKey);
    for (const d of f.items) {
      if ((d.kind === "FnDecl" || d.kind === "ConstDecl" || d.kind === "StaticDecl") && !valueKeys.has(d.name)) valueKeys.set(d.name, declKeyOf(modKey, d.name));
      if (d.kind === "StaticDecl" && !staticMembers.has(d.name)) staticMembers.set(d.name, { name: d.name, kind: "static", modKey, decl: d });
      if (d.kind === "ConstDecl") constNames.add(d.name);
    }
  }
  for (const f of [...blueprints, file]) {
    for (const d of f.items) {
      if (d.kind !== "ImportDecl" || d.path.length === 0) continue;
      const r = paths.checkImport(d);
      importKinds.set(d, r.kinds);
      for (const n of d.names ?? []) {
        const m = r.members.get(n);
        if (!valueKeys.has(n) && m !== undefined && (m.kind === "fn" || m.kind === "const" || m.kind === "static")) valueKeys.set(n, paths.keyOfMember(m));
        if (m !== undefined && m.kind === "static" && !staticMembers.has(n)) staticMembers.set(n, m);
        if (m !== undefined && m.kind === "const") constNames.add(n);
      }
      for (const n of d.names ?? []) {
        if (typeKeys.has(n)) continue;
        if (r.problems.length > 0 || (r.modKey !== null && !r.members.has(n))) badImports.add(n); // 导入处已报（E0347 / E0504），用到它的类型位置不再有身份
        const m = r.members.get(n);
        if (m !== undefined) {
          if (m.kind === "type") typeKeys.set(n, paths.keyOfMember(m));
        } else if (r.modKey === null && !paths.packageLoaded(d.path[0]!)) typeKeys.set(n, paths.unloadedMemberKey(d.path, n)); // 蓝图不可用：外部成员（设计 §3.4）
      }
      // 导入处查不到同样报 E0347（用户 2026-11-10 裁定：沿用 E0347，文案区分模块 / 成员）
      for (const msg of r.problems) diag(E0347, msg, "检查导入路径和成员名；成员须是 pub 声明", d.span);
    }
  }
  // D396 / FC-20：在 typeKeys 就绪后构造适配 TypeAliasDecl 映射，经唯一入口 resolveImplTargetType / expandAliasWithMap 展开别名关联常量键
  const keyForResolverTypeName = (tn: TypeName, modKey: string, isLocal: boolean): TypeName => {
    if (tn.declKey !== undefined) return tn;
    let dk: string | undefined;
    if (tn.path.length === 1) {
      dk = isLocal ? (typeKeys.get(tn.path[0]!) ?? declKeyOf(modKey, tn.path[0]!)) : declKeyOf(modKey, tn.path[0]!);
    } else if (isLocal && !paths.ambiguous(tn.path)) {
      const pr = paths.resolve(tn.path);
      if (pr.kind === "member" && pr.member.kind === "type" && pr.rest.length === 0) {
        dk = paths.keyOfMember(pr.member);
      }
    }
    if (dk === undefined) return tn;
    return { ...tn, declKey: dk, declSegs: tn.path.length };
  };
  const resolverAliases = new Map<string, TypeAliasDecl>();
  const registerResolverAliases = (f: ModuleFile, modKey: string, isLocal: boolean): void => {
    for (const d of f.items) {
      if (d.kind !== "TypeAliasDecl" || d.targets.length !== 1) continue;
      const t0 = d.targets[0]!;
      const adaptedTarget: TypeExpr = t0.kind === "TypeName" ? keyForResolverTypeName(t0, modKey, isLocal) : t0;
      const adapted: TypeAliasDecl = adaptedTarget === t0 ? d : { ...d, targets: [adaptedTarget] };
      const dk = declKeyOf(modKey, d.name);
      resolverAliases.set(dk, adapted);
    }
  };
  for (const f of [...blueprints, file]) registerResolverAliases(f, moduleKeyIn(f, thisModKey), true);
  for (const f of loaded) registerResolverAliases(f, moduleKeyOf(f), false);
  const expandResolverOwnerKey = (ownerKey: string, span: SourceSpan): string => {
    if (resolverAliases.size === 0) return ownerKey;
    const probe: TypeName = { kind: "TypeName", path: [ownerKey], segArgs: [[]], declKey: ownerKey, declSegs: 1, span };
    const exp = expandAliasWithMap(probe, resolverAliases, new Set(), keyOf);
    return exp.kind === "TypeName" && exp.declKey !== undefined ? exp.declKey : ownerKey;
  };
  const collectAssocConsts = (f: ModuleFile, modKey: string, isLocal: boolean): void => {
    const canSeeConst = (vis: string | null): boolean =>
      isLocal || scope?.sharedPackage === true || vis === "pub" || (vis === "pub(pkg)" && (f.pkgId ?? "") === (file.pkgId ?? ""));
    for (const d of f.items) {
      if (d.kind === "StructDecl") {
        const ownerKey = declKeyOf(modKey, d.name);
        for (const m of d.members) {
          if (m.kind === "ConstDecl" && canSeeConst(m.vis)) addAssocConst(ownerKey, m.name);
        }
      } else if (
        d.kind === "ImplDecl" &&
        d.forType === null &&
        d.typeParams.length === 0 &&
        d.target.segArgs.every((sa) => sa.length === 0)
      ) {
        const keyedTarget = keyForResolverTypeName(d.target, modKey, isLocal);
        const expanded = resolveImplTargetType({ target: keyedTarget, forType: null }, resolverAliases, keyOf);
        const ownerKey =
          expanded.kind === "TypeName"
            ? (expanded.declKey ?? (expanded.path.length === 1 ? declKeyOf(modKey, expanded.path[0]!) : null))
            : null;
        if (ownerKey !== null) {
          for (const m of d.members) {
            if (m.kind === "ConstDecl" && canSeeConst(m.vis)) addAssocConst(ownerKey, m.name);
          }
        }
      }
    }
  };
  for (const f of [...blueprints, file]) collectAssocConsts(f, moduleKeyIn(f, thisModKey), true);
  for (const f of loaded) collectAssocConsts(f, moduleKeyOf(f), false);
  const memberKindOf = (d: ImportDecl, n: string): NameKind => {
    const k = importKinds.get(d)?.get(n);
    return k === undefined ? "external" : k === "type" ? "type" : k === "module" ? "module" : "value-decl";
  };
  const ambiguityFix = (root: string, rest: readonly string[]): string => {
    const first = [...paths.interpretations(root)][0] ?? root;
    return `写到能区分为止，如完整路径 \`${[first, ...rest].join(".")}\``;
  };
  const ambiguityMsg = (root: string): string => `名字 \`${root}\` 有歧义：${[...paths.interpretations(root)].join("、")} 都可能是它`;
  for (const f of blueprints) {
    for (const d of f.items) collectTop(d, (n, k, s, o) => declareModuleLevel(n, k, s, false, o), variants, memberKindOf);
  }
  for (const d of file.items) collectTop(d, (n, k, s, o) => declareModuleLevel(n, k, s, true, o), variants, memberKindOf);

  const lookup = (stack: readonly Scope[], name: string): NameKind | undefined => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const k = stack[i].names.get(name);
      if (k !== undefined) return k;
    }
    return undefined;
  };
  const lookupWithOwner = (stack: readonly Scope[], name: string): { owner: Scope; kind: NameKind } | null => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const k = stack[i].names.get(name);
      if (k !== undefined) return { owner: stack[i], kind: k };
    }
    return null;
  };
  /**
   * 台账 D214（N1 单一判定点）：类型实参位的 `TypeName` 若在当前作用域解析为编译期常量
   * （模块常量、成员导入常量、内建/关联点分常量 `i8.MAX` / `Limits.MAX`、模块限定常量 `a.K`），
   * 转为对应的常量表达式供构造 `TypeConstArg`。内层类型形参或常量形参（`owner !== moduleScope`）返回 null，保持符号。
   */
  const resolveTypeArgAsConstExpr = (stack: readonly Scope[], a: TypeName): Expr | null => {
    const head = a.path[0]!;
    const hit = lookupWithOwner(stack, head);
    if (hit === null) return null;
    if (a.path.length === 1) {
      if (hit.owner === moduleScope && hit.kind === "value-decl" && constNames.has(head)) {
        return { kind: "IdentExpr", name: head, span: a.span };
      }
      return null;
    }
    if (a.path.length === 2 && hit.kind === "type" && (hit.owner === prelude || hit.owner === moduleScope)) {
      const member = a.path[1]!;
      const rawOwnerKey = typeKeys.get(head);
      const ownerKey = rawOwnerKey !== undefined ? expandResolverOwnerKey(rawOwnerKey, a.span) : undefined;
      if (BUILTIN_CONST_MAP[`${head}.${member}`] !== undefined || (ownerKey !== undefined && assocConstByKey.get(ownerKey)?.has(member))) {
        return { kind: "FieldExpr", target: { kind: "IdentExpr", name: head, span: a.span }, name: member, span: a.span };
      }
      return null;
    }
    if (hit.kind === "module" && !paths.ambiguous(a.path)) {
      const r = paths.resolve(a.path);
      const isModConst = r.kind === "member" && r.member.kind === "const" && r.rest.length === 0;
      const isModTypeAssocConst =
        r.kind === "member" &&
        r.member.kind === "type" &&
        r.rest.length === 1 &&
        (assocConstByKey.get(expandResolverOwnerKey(paths.keyOfMember(r.member), a.span))?.has(r.rest[0]!) ?? false);
      if (isModConst || isModTypeAssocConst) {
        let cur: Expr = { kind: "IdentExpr", name: a.path[0]!, span: a.span };
        for (let k = 1; k < a.path.length; k++) {
          cur = { kind: "FieldExpr", target: cur, name: a.path[k]!, span: a.span };
        }
        return cur;
      }
    }
    return null;
  };
  const walkTypeArgList = (stack: readonly Scope[], args: TypeExpr[]): void => {
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (a.kind === "TypeName" && a.segArgs.every((sa) => sa.length === 0)) {
        const constExpr = resolveTypeArgAsConstExpr(stack, a);
        if (constExpr !== null) {
          args[i] = { kind: "TypeConstArg", expr: constExpr, span: a.span };
          walkExpr(stack as Scope[], constExpr);
          continue;
        }
      }
      if (a.kind === "TypeName") {
        checkTypeName(stack, a, true);
      } else {
        walkType(stack, a);
      }
    }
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
  /**
   * 类型身份写入（设计 §4.2）。报过错的位置不写（未声明、查不到、不是类型、歧义）；内建名（prelude）、泛型形参、`Self`、常量形参没有键
   * （`keyOf` 取末段名）。已经写了的不重写——幂等：同一个节点被不同视角的遍历写出的是同一个值（键只取决于声明所在模块）
   */
  const stampTypeName = (stack: readonly Scope[], t: TypeName): void => {
    const head = t.path[0]!;
    if (head.startsWith(SPUN_MOD_PREFIX) && t.path.length > 1) {
      const r = paths.resolveSpunAbsolute(t.path, activeSpunDefModKey);
      if (r.kind === "member" && r.member.kind === "type") {
        stampDeclKey(t, paths.keyOfMember(r.member), t.path.length - r.rest.length);
      }
      return;
    }
    let owner: Scope | undefined;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].names.has(head)) { owner = stack[i]; break; }
    }
    if (owner === undefined || (owner !== prelude && owner !== moduleScope)) return; // TYPE_POSITION_BUILTINS、泛型形参、`Self`
    const kind = owner.names.get(head);
    if (kind === "module" && t.path.length > 1) {
      if (paths.ambiguous(t.path)) return;
      const r = paths.resolve(t.path);
      if (r.kind === "member" && r.member.kind === "type") stampDeclKey(t, paths.keyOfMember(r.member), t.path.length - r.rest.length);
      else if (r.kind === "unloaded") stampDeclKey(t, paths.unloadedKey(t.path), t.path.length); // 外部成员不知道哪一段是类型，整条当类型名
      return;
    }
    if (owner !== moduleScope || (kind !== "type" && kind !== "external")) return; // prelude 的内建类型
    const key = typeKeys.get(head);
    if (key !== undefined) stampDeclKey(t, key, 1);
    else if (badImports.has(head)) return;
    else if (!PRELUDE_BUILTIN_NAMES.has(head)) unstamped.push(t); // 内建名在库自己的蓝图里声明时（`std.io` 的 `IoError`）键就是裸名（设计 §3.1）
  };
  /** 点分链首段 / 单独的标识符：名字落在模块作用域里（不是局部绑定、泛型形参、prelude）时写身份——类型写类型键，值声明写值键 */
  const stampIdent = (stack: readonly Scope[], e: IdentExpr): void => {
    let owner: Scope | undefined;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].names.has(e.name)) { owner = stack[i]; break; }
    }
    if (owner !== moduleScope) return;
    const kind = moduleScope.names.get(e.name);
    const key = kind === "type" ? typeKeys.get(e.name) : kind === "value-decl" || kind === "external" ? valueKeys.get(e.name) ?? typeKeys.get(e.name) : undefined;
    if (key !== undefined) stampIdentKey(e, key);
  };
  const checkTypeName = (stack: readonly Scope[], t: TypeName, inTypeArg = false): void => {
    const d0 = diagCount;
    visitedTypes.add(t);
    const head = t.path[0]!;
    if (head.startsWith(SPUN_MOD_PREFIX)) {
      const r = paths.resolveSpunAbsolute(t.path, activeSpunDefModKey);
      if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, t.span);
      else if (r.kind === "module") diag(E0347, `\`${t.path.join(".")}\` 是模块路径，不是类型`, FIX_E0347, t.span);
      else if (r.kind === "member" && r.member.kind !== "type") {
        diag(E0347, `\`${t.path.slice(0, t.path.length - r.rest.length).join(".")}\` 是${MEMBER_TEXT[r.member.kind]}，不是类型`, FIX_E0347, t.span);
      }
      if (diagCount === d0) stampTypeName(stack, t);
      for (const args of t.segArgs) walkTypeArgList(stack, args as TypeExpr[]);
      return;
    }
    // 台账 D29：类型 / 构造位置的首段必须在可见作用域里（本模块或蓝图的声明、泛型形参、`Self`、prelude、成员导入、
    // 已导入的模块和导入路径的首段，台账 D47）。不再有"未声明的裸名算外部成员"的特例
    const hit = lookupWithOwner(stack, head);
    if (hit === null && !TYPE_POSITION_BUILTINS.has(head)) undeclared(head, t.span);
    if (t.path.length > 1 && hit?.kind === "module") {
      if (paths.ambiguous(t.path)) diag(E0350, ambiguityMsg(head), ambiguityFix(head, t.path.slice(1)), t.span);
      else {
        const r = paths.resolve(t.path);
        if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, t.span);
        else if (r.kind === "module") diag(E0347, `\`${t.path.join(".")}\` 是模块路径，不是类型`, FIX_E0347, t.span);
        else if (r.kind === "member" && r.member.kind !== "type") diag(E0347, `\`${t.path.slice(0, t.path.length - r.rest.length).join(".")}\` 是${MEMBER_TEXT[r.member.kind]}，不是类型`, FIX_E0347, t.span);
        else if (inTypeArg && r.kind === "member" && r.member.kind === "type" && r.rest.length > 0) {
          diag(E0347, `\`${t.path.join(".")}\` 既不是类型也不是已知的关联常量`, FIX_E0347, t.span);
        }
      }
    } else if (inTypeArg && t.path.length > 1 && hit !== null) {
      // 台账 D217 返工：类型实参位两段及以上 TypeName 未能解析为关联常量时失败关闭，不落回当属主类型路径
      if ((hit.kind === "type" && (hit.owner === moduleScope || hit.owner === prelude)) || hit.kind === "value" || hit.kind === "value-decl") {
        diag(E0347, `\`${t.path.join(".")}\` 既不是类型也不是已知的关联常量`, FIX_E0347, t.span);
      }
    }
    if (diagCount === d0) stampTypeName(stack, t);
    // 首段为模块时，模块段携带泛型实参报 E0318（后续段的模块 / 类型边界待蓝图可用后精确化）
    if (hit?.kind === "module" && t.segArgs[0].length > 0) {
      diag(E0318, `模块段 \`${t.path[0]}\` 不能带泛型实参`, "把泛型实参写在类型段上，如 `std.codec.Foo<i64>`", t.span);
    }
    for (const args of t.segArgs) walkTypeArgList(stack, args as TypeExpr[]);
  };
  /**
   * 返回类型：`T ! E` 的错误类型名与 `T` 一样逐个检查，未声明的名字报 `E0347`（台账 D63；此前静默，只写身份）。
   */
  const walkReturn = (stack: readonly Scope[], ret: ReturnSpec): void => {
    walkType(stack, ret.type);
    const err = ret.error;
    if (err === null) return;
    if (err.kind === "ErrorSingle") checkTypeName(stack, err.target);
    else if (err.kind === "ErrorUnion") for (const x of err.targets) checkTypeName(stack, x);
  };
  /**
   * 不是函数签名也不是语句表达式的类型位置（`f<A>(x)` 的显式实参、`impl` 里的关联类型绑定与常量类型）：在子树里找类型表达式交给
   * `walkType`，名字问题与其他类型位置同样报 `E0347`（台账 D63；此前静默，只写身份）。函数体 / 初值表达式由各自的遍历入口负责，这里不进。
   */
  const walkLooseTypes = (stack: readonly Scope[], v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v) walkLooseTypes(stack, x); return; }
    const o = v as { kind?: unknown };
    if (typeof o.kind === "string" && o.kind.startsWith("Type")) {
      walkType(stack, o as TypeExpr);
      return;
    }
    for (const [k, x] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k) && k !== "body" && k !== "value") walkLooseTypes(stack, x);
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
        walkReturn(stack, t.ret);
        return;
      case "TypeResult":
        walkType(stack, t.ok);
        if (t.error.kind === "ErrorSingle") checkTypeName(stack, t.error.target);
        else if (t.error.kind === "ErrorUnion") for (const e of t.error.targets) checkTypeName(stack, e);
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
    const stdMem = stdMemIntrinsicName(name);
    if (stdMem !== null) {
      diag(
        E0347,
        `内部原语 \`${name}\` 仅限官方标准库 \`std\` 内部使用（在当前作用域不可见）`,
        `请导入标准库公开模块 \`import std.mem\` 并改用 \`mem.${stdMem}(...)\`（或 \`std.mem.${stdMem}(...)\`）。`,
        span,
      );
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
    if (root.startsWith(SPUN_MOD_PREFIX)) {
      const segs = [root, ...links.map((l) => l.name)];
      for (const l of links) opaque.add(l);
      const r = paths.resolveSpunAbsolute(segs, activeSpunDefModKey);
      if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, outer.span);
      else if (r.kind === "module") diag(E0347, `\`${segs.join(".")}\` 是模块路径，不是值`, FIX_E0347, outer.span);
      else if (r.kind === "member") {
        if (r.member.kind === "fn" && r.rest.length > 0) diag(E0339, `函数 \`${r.member.name}\` 没有成员 \`${r.rest[0]}\``, "函数不是带成员的值", outer.span);
        else if (r.member.kind === "type" && r.rest.length === 0) diag(E0347, `\`${segs.join(".")}\` 是类型，不是值`, FIX_E0347, outer.span);
        const memberIdx = segs.length - 1 - r.rest.length;
        for (let j = memberIdx; j < segs.length; j++) declRefs.set(links[j - 1]!, { member: r.member, rest: r.rest.slice(0, j - memberIdx) });
        if (r.member.kind === "fn" || r.member.kind === "const" || r.member.kind === "static" || (r.member.kind === "type" && r.rest.length > 0)) {
          stampFieldKey(links[memberIdx - 1]!, paths.keyOfMember(r.member));
        }
        for (let j = 1; j < memberIdx; j++) {
          const pr = paths.resolveSpunAbsolute(segs.slice(0, j + 1), activeSpunDefModKey);
          declRefs.set(links[j - 1]!, { member: { name: segs[j]!, kind: "module", modKey: pr.kind === "module" && pr.modKey !== null ? pr.modKey : segs.slice(0, j + 1).join("."), decl: null }, rest: [] });
        }
      }
      chains.set(outer, "module-member");
      for (const l of links) handled.add(l);
      return;
    }
    if (cur.kind === "IdentExpr") stampIdent(stack, cur);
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
      case "module": {
        pathKind = "module-member";
        for (const l of links) opaque.add(l);
        const segs = [root, ...links.map((l) => l.name)];
        if (paths.ambiguous(segs)) {
          diag(E0350, ambiguityMsg(root), ambiguityFix(root, segs.slice(1)), cur.span);
          break;
        }
        const r = paths.resolve(segs);
        if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, outer.span);
        else if (r.kind === "module") diag(E0347, `\`${segs.join(".")}\` 是模块路径，不是值`, FIX_E0347, outer.span);
        else if (r.kind === "member") {
          // 成员之后的段：函数没有成员；类型、常量的成员交给 decl_check 里本地类型已经在用的那条判定（E0339）
          if (r.member.kind === "fn" && r.rest.length > 0) diag(E0339, `函数 \`${r.member.name}\` 没有成员 \`${r.rest[0]}\``, "函数不是带成员的值", outer.span);
          // 类型当值用（surface/02 §7 第 7 条第 2 款，台账 D58）：链恰好停在类型上，不是值
          else if (r.member.kind === "type" && r.rest.length === 0) diag(E0347, `\`${segs.join(".")}\` 是类型，不是值`, FIX_E0347, outer.span);
          // 解析结果挂在成员那一段起的每个链节点上，decl_check 只消费它
          const memberIdx = segs.length - 1 - r.rest.length; // 成员在 segs 里的下标
          for (let j = memberIdx; j < segs.length; j++) declRefs.set(links[j - 1]!, { member: r.member, rest: r.rest.slice(0, j - memberIdx) });
          // 值成员（函数、常量、静态变量）：成员那一节点上写声明身份，生成按它找声明（两个模块各有同名函数时 `a.mk()` 与 `b.mk()` 是两个）
          // 类型成员之后还有段（`a.Box.make(3)`、`a.E.V(x)`）：类型那一节点同样写身份，关联函数 / 变体的生成按它找声明（台账 D66）
          if (r.member.kind === "fn" || r.member.kind === "const" || r.member.kind === "static" || (r.member.kind === "type" && r.rest.length > 0)) {
            stampFieldKey(links[memberIdx - 1]!, paths.keyOfMember(r.member));
          }
          // 成员之前的模块前缀节点（`std.io.println` 里的 `std.io`）同样登记成“模块”，decl_check 不把它当字段访问再判一遍
          for (let j = 1; j < memberIdx; j++) {
            const pr = paths.resolve(segs.slice(0, j + 1));
            declRefs.set(links[j - 1]!, { member: { name: segs[j]!, kind: "module", modKey: pr.kind === "module" && pr.modKey !== null ? pr.modKey : segs.slice(0, j + 1).join("."), decl: null }, rest: [] });
          }
        }
        break;
      }
      default:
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
          stampIdent(stack, e);
          checkValueName(stack, e.name, e.span);
          // 单独的模块名不是值（`return shapes`）：此前整条路径靠“类型未知放行”漏过，D47 把导入路径首段也登记成模块名后更要守住
          if (lookup(stack, e.name) === "module") diag(E0347, `\`${e.name}\` 是模块名，不是值`, FIX_E0347, e.span);
          // 类型名当值用（成员导入的 `IoError` 之类，台账 D58）；合法的值位置用法（`T.V`、`T.f()`、`T { … }`、`typeid<T>()`）都不是独立的 IdentExpr
          else if (lookup(stack, e.name) === "type") diag(E0347, `\`${e.name}\` 是类型，不是值`, FIX_E0347, e.span);
        }
        return;
      case "MetaIdentExpr":
        if (!metaVarStack.includes(e.name)) {
          diag(
            E0344,
            `编译期元变量 \`$${e.name}\` 未在任何外层 \`@spin for\` 中绑定（R19 §5.2）`,
            `请在 \`@spin for $${e.name} in lo..hi { ... }\` 体内使用 \`$${e.name}\`。`,
            e.span,
          );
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
        if (e.typeArgs !== undefined && e.typeArgs.length > 0) walkTypeArgList(stack, e.typeArgs as TypeExpr[]);
        for (const a of e.args) walkExpr(stack, a.value);
        return;
      case "ClosureExpr": {
        const inner: Scope[] = [...stack, { names: new Map() }];
        for (const c of e.captures) {
          if (c.init !== null) walkExpr(stack, c.init);
          else {
            checkValueName(stack, c.name, c.span);
            if (lookup(stack, c.name) === "value-decl") {
              const sm = staticMembers.get(c.name);
              if (sm !== undefined) declRefs.set(c, { member: sm, rest: [] });
            }
          }
          inner[inner.length - 1].names.set(c.name, "value");
        }
        for (const p of e.params) {
          walkType(inner, p.type);
          bind(inner, p.name, "value", p.span);
        }
        if (e.variadic !== null) bind(inner, e.variadic.name, "value", e.variadic.span);
        if (e.ret !== null) walkReturn(inner, e.ret);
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
      case "SpinExpr": {
        if (e.form === "if") {
          const walkSpinPredCond = (c: Expr | null): void => {
            if (c === null) return;
            if (c.kind === "UnaryExpr" && (c.op === "!" || c.op === "-" || c.op === "~")) {
              walkSpinPredCond(c.operand);
              return;
            }
            if (c.kind === "BinaryExpr") {
              walkSpinPredCond(c.left);
              walkSpinPredCond(c.right);
              return;
            }
            if (c.kind === "FieldExpr" && c.target.kind === "IdentExpr" && c.target.name === "spin" && lookup(stack, "spin") === undefined) {
              // `@spin fn` 模板体内的 `spin.*` 平台/配置属性保留至展开期求值，不报 E0347
              handled.add(c);
              handled.add(c.target);
              return;
            }
            if (c.kind === "IsTestExpr") {
              // 泛型类型谓词 `T is <Pred>` / `@spin fn` 中的 `T is ConcreteType | AnyTrait`：
              // 左操作数若为已声明标识符（类型形参/类型/值）放行由 decl_check 精检 E0344；未声明名照常报 E0347。
              if (c.target.kind === "IdentExpr") {
                if (lookup(stack, c.target.name) === undefined) {
                  undeclared(c.target.name, c.target.span);
                }
              } else {
                walkExpr(stack, c.target);
              }
              const markPatternTypesVisited = (node: unknown): void => {
                if (node === null || typeof node !== "object") return;
                if (Array.isArray(node)) { for (const x of node) markPatternTypesVisited(x); return; }
                const rec = node as Record<string, unknown>;
                if (rec.kind === "TypeName") visitedTypes.add(rec);
                for (const k of Object.keys(rec)) if (!NON_CHILD_KEYS.has(k)) markPatternTypesVisited(rec[k]);
              };
              if (inSpinFn) {
                // `@spin fn` 模板支持 `T is ConcreteType` 与 `T is AnyTrait`（R19 §5.1）：非内建 10 谓词的类型/trait 正常盖 declKey，未声明名报 E0347
                if (c.pattern.kind === "PatternVariant") {
                  const tn = c.pattern.type;
                  const isSinglePred = tn.path.length === 1 && (tn.segArgs[0]?.length ?? 0) === 0 && SPIN_GENERIC_PREDICATE_BIT.has(tn.path[0]!);
                  if (isSinglePred) {
                    visitedTypes.add(tn);
                  } else {
                    checkTypeName(stack, tn);
                  }
                } else if (c.pattern.kind === "PatternBinding") {
                  if (
                    !SPIN_GENERIC_PREDICATE_BIT.has(c.pattern.name) &&
                    lookup(stack, c.pattern.name) === undefined &&
                    !TYPE_POSITION_BUILTINS.has(c.pattern.name)
                  ) {
                    undeclared(c.pattern.name, c.pattern.span);
                  }
                } else {
                  markPatternTypesVisited(c.pattern);
                }
              } else {
                markPatternTypesVisited(c.pattern);
              }
              return;
            }
            walkExpr(stack, c);
          };
          walkSpinPredCond(e.cond);
          // 严禁对 SpinExpr.cond 调用 isPatterns：防止 `T is TrivialCopy` 将谓词名泄露为分支内局部绑定（FC-5）
          walkBlock(stack, e.then);
          if (e.elseBranch !== null) {
            if (e.elseBranch.kind === "Block") walkBlock(stack, e.elseBranch);
            else walkExpr(stack, e.elseBranch);
          }
          return;
        }
        // `@spin for $k in iter { ... }`（R19 §5.2）：检查同名嵌套遮蔽（E0316）并推入 metaVarStack
        if (e.forIter !== undefined) walkExpr(stack, e.forIter);
        const mv = e.forVar;
        const shadowed = mv !== undefined && metaVarStack.includes(mv);
        if (shadowed) {
          diag(
            E0316,
            `编译期元变量 \`$${mv}\` 与外层 \`@spin for\` 同名（R19 §5.2）`,
            `请为内层 \`@spin for\` 更换不同的元变量名（例如 \`$${mv}2\`）。`,
            e.span,
          );
        }
        if (mv !== undefined) metaVarStack.push(mv);
        try {
          walkBlock(stack, e.then);
        } finally {
          if (mv !== undefined) metaVarStack.pop();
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
      case "ConstBlockExpr":
        walkBlock(stack, e.body);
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
        else if (kind === "TypeQueryExpr") {
          // 类型查询（`sizeof<T>()`）以 Type 开头的名字走到这里，是表达式不是类型表达式：交给 walkExpr，目标类型的未声明名字报 E0347（台账 D63）
          walkExpr(stack as Scope[], item as Expr);
        } else if (kind.startsWith("Type")) walkType(stack, item as TypeExpr);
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
      case "PatternTuple":
        for (const sub of p.items) bindPatternQuiet(stack, sub);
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
      case "PatternTuple":
        for (const sub of p.items) bindPattern(stack, sub);
        return;
      default:
        return;
    }
  };

  const walkStmt = (stack: Scope[], s: Stmt): void => {
    switch (s.kind) {
      case "AnnotatedStmt":
        walkStmt(stack, s.stmt);
        return;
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
        if (s.itemPattern !== null) {
          bindPattern(inner, s.itemPattern);
        } else {
          walkType(inner, s.itemType);
          if (s.item !== null) bind(inner, s.item, "value", s.span);
          if (s.second !== null) {
            walkType(inner, s.secondType);
            bind(inner, s.second, "value", s.span);
          }
        }
        for (const inv of s.invariants ?? []) walkExpr(inner, inv);
        for (const dec of s.decreases ?? []) walkExpr(inner, dec);
        walkBlock(inner, s.body);
        return;
      }
      case "WhileStmt": {
        walkExpr(stack, s.cond);
        const inner: Scope[] = [...stack, { names: new Map() }];
        for (const p of isPatterns(s.cond)) bindPattern(inner, p);
        for (const inv of s.invariants ?? []) walkExpr(inner, inv);
        for (const dec of s.decreases ?? []) walkExpr(inner, dec);
        walkBlock(inner, s.body);
        return;
      }
      case "AssignStmt": {
        const leadFields: string[] = [];
        for (const seg of s.target.path) {
          if (seg.kind !== "field") break;
          leadFields.push(seg.name);
        }
        if (s.target.base.startsWith(SPUN_MOD_PREFIX)) {
          const segs = [s.target.base, ...leadFields];
          const r = paths.resolveSpunAbsolute(segs, activeSpunDefModKey);
          if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, s.target.span);
          else if (r.kind === "module") diag(E0347, `\`${segs.join(".")}\` 是模块路径，不是值`, FIX_E0347, s.target.span);
          else if (r.kind === "member") {
            declRefs.set(s.target, { member: r.member, rest: r.rest });
          }
          walkChildren(stack, s.target);
          walkExpr(stack, s.value);
          return;
        }
        checkValueName(stack, s.target.base, s.target.span);
        const baseKind = lookup(stack, s.target.base);
        // 台账 D245 ② 返工 F1（设计卡 FC-7）：赋值目标经同一 paths / declRefs 按声明身份解析模块限定与顶层/导入静态根
        if (baseKind === "module") {
          const segs = [s.target.base, ...leadFields];
          if (paths.ambiguous(segs)) {
            diag(E0350, ambiguityMsg(s.target.base), ambiguityFix(s.target.base, leadFields), s.target.span);
          } else {
            const r = paths.resolve(segs);
            if (r.kind === "missing") diag(E0347, r.message, FIX_E0347, s.target.span);
            else if (r.kind === "module") diag(E0347, `\`${segs.join(".")}\` 是模块路径，不是值`, FIX_E0347, s.target.span);
            else if (r.kind === "member") {
              declRefs.set(s.target, { member: r.member, rest: r.rest });
            }
          }
        } else if (baseKind === "value-decl") {
          const sm = staticMembers.get(s.target.base);
          if (sm !== undefined) declRefs.set(s.target, { member: sm, rest: leadFields });
        }
        walkChildren(stack, s.target);
        walkExpr(stack, s.value);
        return;
      }
      case "GuardStmt":
        walkExpr(stack, s.cond);
        walkBlock(stack, s.elseBlock);
        for (const p of isPatterns(s.cond)) bindPattern(stack, p); // guard 绑定延续到剩余作用域
        return;
      case "YieldStmt":
        walkExpr(stack, s.value);
        return;
      case "SpinErrorStmt":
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
    const prevSpin = inSpinFn;
    const prevDefMod = activeSpunDefModKey;
    inSpinFn = fn.isSpin === true;
    activeSpunDefModKey = fn.spunOrigin?.defModKey ?? null;
    try {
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
      if (fn.ret !== null) walkReturn(inner, fn.ret);
      for (const c of fn.contracts) {
        walkExpr(inner, c.expr);
        if (c.kind === "RequiresClause") walkExpr(inner, c.elseExpr);
      }
      for (const dec of fn.decreases ?? []) walkExpr(inner, dec);
      if (fn.body !== null) walkBlock(inner, fn.body);
    } finally {
      inSpinFn = prevSpin;
      activeSpunDefModKey = prevDefMod;
    }
  };

  const walkTop = (stack: Scope[], d: TopDecl): void => {
    switch (d.kind) {
      case "FnDecl":
        walkFn(stack, d);
        return;
      case "ImplDecl": {
        const spunContainerDefMod =
          d.members.length > 0 && d.members.every((m) => m.kind === "FnDecl" && m.spunOrigin !== undefined)
            ? (d.members[0] as FnDecl).spunOrigin!.defModKey
            : null;
        const prevDefMod = activeSpunDefModKey;
        if (spunContainerDefMod !== null) activeSpunDefModKey = spunContainerDefMod;
        try {
          const inner: Scope[] = [...stack, { names: new Map([["Self", "type" as NameKind]]) }];
          bindTypeParams(inner, d.typeParams);
          checkTypeName(inner, d.target);
          walkType(inner, d.forType);
          for (const m of d.members) {
            if (m.kind === "FnDecl") walkFn(inner, m);
            else if (m.kind === "ConstDecl") {
              // D419 / FC-10：impl 关联常量初值与顶层/struct 常量同口径走 walkExpr，写入 DeclKey 与 declRefs
              walkType(inner, m.type);
              walkExpr(inner, m.value);
            } else walkLooseTypes(inner, m);
          }
        } finally {
          activeSpunDefModKey = prevDefMod;
        }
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
        for (const bt of d.boundTargets ?? []) checkTypeName(inner, bt);
        return;
      }
      default:
        walkChildren(stack, d);
    }
  };

  const top: Scope[] = [prelude, moduleScope];
  for (const d of file.items) walkTop(top, d);
  // 配对蓝图里的类型名同样要有身份（decl_check 的索引包含蓝图的声明）。蓝图自己的名字问题由蓝图那一侧的检查报，这里静默，
  // 侧表也不写（链分类、opaque、解析结果只对被检的文件有意义）
  if (blueprints.length > 0) {
    const saved = { chains, opaque, declRefs, muted };
    chains = new Map();
    opaque = new Set();
    declRefs = new Map();
    muted = true;
    for (const f of blueprints) for (const d of f.items) walkTop(top, d);
    ({ chains, opaque, declRefs, muted } = saved);
  }
  // 覆盖：语法子树里没被 checkTypeName 走到的 TypeName（遍历漏了一类位置）也算没写身份
  const missed: TypeName[] = [];
  const scan = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v) scan(x); return; }
    const o = v as Record<string, unknown>;
    if (o.kind === "TypeName" && !visitedTypes.has(o)) missed.push(o as unknown as TypeName);
    // 防线 FC-5：有包的单元里，已装载声明的类型键必须是 `<pkg_id>::<mod_path>:<名>`；漏回裸 `<mod_path>:<名>` 会让跨包同名模块的类型串台
    const dk = o.kind === "TypeName" ? (o as { declKey?: string }).declKey : undefined;
    if (dk !== undefined && !dk.startsWith("?") && dk.includes(":") && file.pkgId !== undefined && file.pkgId !== "" && !dk.includes("::")) {
      throw new TypeKeyCoverageError(`内部错误：类型身份键缺少 pkg_id——有包的单元里类型键应是 <pkg_id>::<mod_path>:<名>，实际是 ${dk}`);
    }
    for (const k of Object.keys(o)) if (!NON_CHILD_KEYS.has(k)) scan(o[k]);
  };
  scan(file.items);
  for (const f of blueprints) scan(f.items);
  return { chains, opaque, declRefs, diagnostics, unstamped: [...unstamped, ...missed] };
}

/** 模块级声明登记（类型 / 值声明 / 模块 / 外部成员）与变体表 */
function collectTop(
  d: TopDecl,
  declare: (name: string, kind: NameKind, span: SourceSpan, origin?: string) => void,
  variants: Map<string, Set<string>>,
  memberKindOf: (d: ImportDecl, n: string) => NameKind,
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
      else for (const n of d.names) declare(n, memberKindOf(d, n), d.span, d.path.join("."));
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

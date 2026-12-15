// ============================================================================
// backend/js/arena_elide —— Arena 两类后端检查消除判定器（next/04 §4.5、§9.2；P35-R2）
//
// 职责：
//   - 在已定型的 Core AST 上做过程内基本块直线段分析，保守判定：
//     1) 第 ① 类（elideDomainCheck）：前导支配校验已证且区间内无 kill 点 / 无未知用户调用（含析构钩子）/ 无 .await；
//     2) 第 ② 类（elideBorrowEntry）：在第 ① 类前提之上，存活区间内无可能别名的 Arena / []T 写检查点（cx03 约束），
//        且局部借用绑定仅用于自身读写字段/下标、不逃出扫描区间。
//   - 提供 3 个显式故障注入变异策略（E-M1 / E-M2 / E-M3），供差分测试证明测试有牙。
//
// 依赖边界：只 import `core/`、`frontend/span.ts` 与 `./arena_emit.ts`，严禁 import `verify/`；
//          零 JS 文本依赖、零模块级可变状态（E37 清洁），未来 S2.6 可直接平移至 `backend/lower/`。
// ============================================================================

import { parseTupleFieldIndex } from "../../core/ast.ts";
import type {
  AssignStmt,
  Block,
  CallExpr,
  ClosureExpr,
  EnumDecl,
  ErrorDecl,
  Expr,
  FnDecl,
  ForStmt,
  ImplDecl,
  LValue,
  ModuleFile as CoreModuleFile,
  Pattern,
  Stmt,
  StructDecl,
  TypeAliasDecl,
  TypeExpr,
  ValStmt,
  VarStmt,
} from "../../core/ast.ts";
import {
  classifyArenaGetRole,
  isArenaRef,
  isArenaSliceType,
  isArenaStrType,
  lastArenaIndirectionInExpr,
  type ArenaGetParent,
  type ArenaOpKind,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import { isBuiltinAssertCall } from "../../core/builtin_assert.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  arenaSiteKey,
  type ArenaAccessRequest,
  type ArenaElidePolicy,
} from "./arena_emit.ts";

export type ArenaElideMutantKind =
  | "none"
  | "ignore_alias_write"
  | "ignore_unknown_call"
  | "ignore_mut_arg_and_rebind"
  | "ignore_cf_merge_and_loop_clear";

export interface ArenaElideOptions {
  readonly mutant?: ArenaElideMutantKind;
}

interface ElideDecision {
  readonly astNode: Expr | Stmt;
  elideDomain: boolean;
  elideBorrow: boolean;
}

interface BindingEntry {
  readonly id: string;
  readonly name: string;
  readonly type: TypeExpr | null;
  readonly isLocalMutClosure: boolean;
}

type BorrowUsageKind = "obj_read" | "obj_mut" | "slice_read" | "slice_mut";

// ---------------------------------------------------------------------------
// 封闭纯内建白名单（全部只读 ReadonlySet，E37 零模块级可变状态）
// ---------------------------------------------------------------------------

const PURE_PRIMITIVE_TYPES: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "isize",
  "u8", "u16", "u32", "u64", "usize",
  "f32", "f64", "bool", "char", "void", "never", "null",
  "str", "literal", "String", "StringBuf",
  "ArenaError", "HandleError", "BoundsError", "CastError", "StrError", "FmtError", "AnyError", "FaultCode",
]);

const CONTAINER_TYPE_NAMES: ReadonlySet<string> = new Set([
  "Vec", "SlotBuf", "SlotPut", "InlineBuf", "Range", "RangeInclusive",
]);

const ARENA_META_METHODS: ReadonlySet<string> = new Set([
  "len", "at", "eq", "clone",
]);

const ARENA_ACCESS_METHODS: ReadonlySet<string> = new Set([
  "get", "get_opt", "get_mut", "set",
]);

const BUMP_ARENA_ALLOC_METHODS: ReadonlySet<string> = new Set([
  "alloc_str", "alloc_slice", "alloc_slice_mut", "alloc_slice_fill", "empty_slice",
]);

const PURE_BUILTIN_OBSERVE_METHODS: ReadonlySet<string> = new Set([
  "len", "is_empty", "as_slice", "as_str",
]);

// ---------------------------------------------------------------------------
// 辅助纯函数
// ---------------------------------------------------------------------------

function isRangeExpr(e: Expr): boolean {
  return e.kind === "BinaryExpr" && (e.op === ".." || e.op === "..=");
}

function lastSeg(path: readonly string[]): string {
  return path[path.length - 1] ?? "";
}

function bareIdentName(e: Expr): string | null {
  return e.kind === "IdentExpr" ? e.name : null;
}

function typeNameKey(t: Extract<TypeExpr, { kind: "TypeName" }>): string {
  return t.declKey ?? lastSeg(t.path);
}

function isSliceViewType(t: TypeExpr | null, expand: (x: TypeExpr | null) => TypeExpr | null): boolean {
  const r = expand(t);
  return r !== null && r.kind === "TypeSlice";
}

function isArenaView(ty: ArenaRefType, expand: (x: TypeExpr | null) => TypeExpr | null): boolean {
  return isArenaSliceType(ty, expand) || isArenaStrType(ty, expand);
}

// ---------------------------------------------------------------------------
// 主分析器：ArenaElideAnalyzer
// ---------------------------------------------------------------------------

export class ArenaElideAnalyzer implements ArenaElidePolicy {
  private readonly mutant: ArenaElideMutantKind;
  private readonly decisions = new Map<string, ElideDecision>();
  private readonly collidedKeys = new Set<string>();
  private collisionCount = 0;

  // 以下表仅在单次 prepare() 内构建并在本次编译中只读消费
  private readonly structsByKey = new Map<string, StructDecl>();
  private readonly structsByBare = new Map<string, StructDecl | "ambiguous">();
  private readonly enumsByKey = new Map<string, EnumDecl | ErrorDecl>();
  private readonly enumsByBare = new Map<string, EnumDecl | ErrorDecl | "ambiguous">();
  private readonly aliasesByKey = new Map<string, TypeAliasDecl>();
  private readonly aliasesByBare = new Map<string, TypeAliasDecl | "ambiguous">();
  private readonly dropHookKeys = new Set<string>();
  private readonly dropHookBares = new Set<string>();
  private readonly mutSelfMethods = new Map<string, Set<string>>();
  /** D396 / FC-19：若存在无法解析宿主名的 drop / mut self impl，保守回退为不可省略检查 */
  private hasUnresolvedDropImpl = false;
  private readonly unresolvedMutSelfMethods = new Set<string>();
  private expandAlias: (t: TypeExpr | null) => TypeExpr | null = (t) => t;

  // 当前分析函数的词法作用域栈与绑定计数器
  private scopeStack: Map<string, BindingEntry>[] = [];
  private nextBindId = 0;
  private curSelfType: TypeExpr | null = null;
  private inCatchDepth = 0;

  constructor(opts: ArenaElideOptions = {}) {
    this.mutant = opts.mutant ?? "none";
  }

  get siteCollisions(): number {
    return this.collisionCount;
  }

  prepare(
    files: readonly CoreModuleFile[],
    expandAlias: (t: TypeExpr | null) => TypeExpr | null,
  ): void {
    this.decisions.clear();
    this.collidedKeys.clear();
    this.collisionCount = 0;
    this.structsByKey.clear();
    this.structsByBare.clear();
    this.enumsByKey.clear();
    this.enumsByBare.clear();
    this.aliasesByKey.clear();
    this.aliasesByBare.clear();
    this.dropHookKeys.clear();
    this.dropHookBares.clear();
    this.mutSelfMethods.clear();
    this.hasUnresolvedDropImpl = false;
    this.unresolvedMutSelfMethods.clear();
    this.expandAlias = expandAlias;

    // 1) 收集全编译单元的类型声明（零 verify/sema/ 导入；ImplDecl 延后到 1b 步以先就绪全部别名表）
    const pendingImpls: ImplDecl[] = [];
    for (const f of files) {
      const modKey = f.pkgModKey ?? (f.module !== null ? f.module.path.join(".") : "<main>");
      for (const it of f.items) {
        if (it.kind === "StructDecl") {
          const dk = `${modKey}::${it.name}`;
          const alreadySame = this.structsByKey.has(dk);
          this.structsByKey.set(dk, it);
          if (!alreadySame) {
            this.structsByBare.set(it.name, this.structsByBare.has(it.name) ? "ambiguous" : it);
          } else if (this.structsByBare.get(it.name) !== "ambiguous") {
            this.structsByBare.set(it.name, it);
          }
        } else if (it.kind === "EnumDecl" || it.kind === "ErrorDecl") {
          const dk = `${modKey}::${it.name}`;
          const alreadySame = this.enumsByKey.has(dk);
          this.enumsByKey.set(dk, it);
          if (!alreadySame) {
            this.enumsByBare.set(it.name, this.enumsByBare.has(it.name) ? "ambiguous" : it);
          } else if (this.enumsByBare.get(it.name) !== "ambiguous") {
            this.enumsByBare.set(it.name, it);
          }
        } else if (it.kind === "TypeAliasDecl") {
          const dk = `${modKey}::${it.name}`;
          const alreadySame = this.aliasesByKey.has(dk);
          this.aliasesByKey.set(dk, it);
          if (!alreadySame) {
            this.aliasesByBare.set(it.name, this.aliasesByBare.has(it.name) ? "ambiguous" : it);
          } else if (this.aliasesByBare.get(it.name) !== "ambiguous") {
            this.aliasesByBare.set(it.name, it);
          }
        } else if (it.kind === "ImplDecl") {
          pendingImpls.push(it);
        }
      }
    }

    // 1b) D396 / FC-19：在全部别名登记后展开 ImplDecl 宿主，登记 drop 钩子与 mut self 方法表
    for (const it of pendingImpls) {
      const rawHostTy: TypeExpr = it.forType ?? it.target;
      const hostTy = this.expandType(rawHostTy) ?? rawHostTy;
      const hostBare = hostTy.kind === "TypeName" ? lastSeg(hostTy.path) : null;
      const hostKey = hostTy.kind === "TypeName" ? (hostTy.declKey ?? hostBare) : null;
      for (const m of it.members) {
        if (m.kind !== "FnDecl" || m.isSpin === true) continue;
        if (m.name === "drop") {
          if (hostKey !== null) this.dropHookKeys.add(hostKey);
          if (hostBare !== null) this.dropHookBares.add(hostBare);
          if (hostKey === null || hostBare === null) this.hasUnresolvedDropImpl = true;
        }
        const selfP = m.params.find((p) => p.isSelf);
        if (selfP?.mode === "mut") {
          if (hostBare !== null) {
            let ms = this.mutSelfMethods.get(hostBare);
            if (ms === undefined) {
              ms = new Set<string>();
              this.mutSelfMethods.set(hostBare, ms);
            }
            ms.add(m.name);
          } else {
            this.unresolvedMutSelfMethods.add(m.name);
          }
        }
      }
    }

    // 2) 逐函数、impl 方法、测试块独立做过程内直线段分析
    for (const f of files) {
      for (const it of f.items) {
        if (it.kind === "FnDecl" && it.body !== null && it.isSpin !== true) {
          this.analyzeFn(it, null);
        } else if (it.kind === "ImplDecl") {
          const rawSelfTy: TypeExpr = it.forType ?? it.target;
          const selfTy: TypeExpr = this.expandType(rawSelfTy) ?? rawSelfTy;
          for (const m of it.members) {
            if (m.kind === "FnDecl" && m.body !== null && m.isSpin !== true) {
              this.analyzeFn(m, selfTy);
            }
          }
        } else if (it.kind === "BlueprintTestBlock") {
          this.analyzeBlockBody(it.body, [], null);
        }
      }
    }
  }

  elideDomainCheck(req: ArenaAccessRequest): boolean {
    const key = arenaSiteKey(req.span, req.op);
    if (this.collidedKeys.has(key)) return false;
    return this.decisions.get(key)?.elideDomain === true;
  }

  elideBorrowEntry(req: ArenaAccessRequest): boolean {
    // FC2-2：写检查点与非登记原语永不消除
    if (req.op === "write_single" || req.op === "read_copy" || req.op === "read_field") {
      return false;
    }
    const key = arenaSiteKey(req.span, req.op);
    if (this.collidedKeys.has(key)) return false;
    return this.decisions.get(key)?.elideBorrow === true;
  }

  /** FC2-1 / 步骤 0 补充 #2：记录决策并检测站点键碰撞（碰撞一律退回不消除并计入统计） */
  private recordDecision(
    span: SourceSpan,
    op: ArenaOpKind,
    astNode: Expr | Stmt,
    elideDomain: boolean,
    elideBorrow: boolean,
  ): void {
    const safeBorrow =
      op === "write_single" || op === "read_copy" || op === "read_field" ? false : elideBorrow;
    const key = arenaSiteKey(span, op);
    if (this.collidedKeys.has(key)) {
      this.collisionCount++;
      return;
    }
    const prev = this.decisions.get(key);
    if (prev !== undefined) {
      if (prev.astNode !== astNode || prev.elideDomain !== elideDomain || prev.elideBorrow !== safeBorrow) {
        this.collidedKeys.add(key);
        this.collisionCount++;
        prev.elideDomain = false;
        prev.elideBorrow = false;
      }
      return;
    }
    this.decisions.set(key, { astNode, elideDomain, elideBorrow: safeBorrow });
  }

  // -------------------------------------------------------------------------
  // 类型谓词：mayContainBumpArena & mayHaveUserDropHook（FC2-4 / 补充 #1，默认 Fail-Closed = true）
  // -------------------------------------------------------------------------

  private resolveStruct(t: Extract<TypeExpr, { kind: "TypeName" }>): StructDecl | null {
    if (t.declKey !== undefined) {
      const hit = this.structsByKey.get(t.declKey);
      if (hit !== undefined) return hit;
    }
    const bare = lastSeg(t.path);
    const byBare = this.structsByBare.get(bare);
    return byBare !== undefined && byBare !== "ambiguous" ? byBare : null;
  }

  private resolveEnum(t: Extract<TypeExpr, { kind: "TypeName" }>): EnumDecl | ErrorDecl | null {
    if (t.declKey !== undefined) {
      const hit = this.enumsByKey.get(t.declKey);
      if (hit !== undefined) return hit;
    }
    const bare = lastSeg(t.path);
    const byBare = this.enumsByBare.get(bare);
    return byBare !== undefined && byBare !== "ambiguous" ? byBare : null;
  }

  private resolveLocalAlias(t: Extract<TypeExpr, { kind: "TypeName" }>): TypeAliasDecl | null {
    if (t.declKey !== undefined) {
      const hit = this.aliasesByKey.get(t.declKey);
      if (hit !== undefined) return hit;
    }
    const bare = lastSeg(t.path);
    const byBare = this.aliasesByBare.get(bare);
    return byBare !== undefined && byBare !== "ambiguous" ? byBare : null;
  }

  private expandType(t: TypeExpr | null, seen: ReadonlySet<string> = new Set()): TypeExpr | null {
    if (t === null) return null;
    const ext = this.expandAlias(t);
    const cur = ext ?? t;
    if (cur.kind === "TypeName") {
      const k = typeNameKey(cur);
      if (seen.has(k)) return cur;
      const al = this.resolveLocalAlias(cur);
      if (al !== null && al.targets.length === 1) {
        const args = cur.segArgs[cur.segArgs.length - 1] ?? [];
        if (al.typeParams.length === args.length) {
          const next = new Set(seen);
          next.add(k);
          let body = al.targets[0]!;
          if (al.typeParams.length > 0) {
            const env = new Map<string, TypeExpr>();
            for (let i = 0; i < al.typeParams.length; i++) env.set(al.typeParams[i]!.name, args[i]!);
            body = this.substTypeParams(body, env);
          }
          return this.expandType(body, next);
        }
      }
    }
    return cur;
  }

  private substTypeParams(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
    if (env.size === 0) return t;
    switch (t.kind) {
      case "TypeName": {
        if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
          const hit = env.get(t.path[0]!);
          if (hit !== undefined) return hit;
        }
        if (t.segArgs.some((a) => a.length > 0)) {
          return { ...t, segArgs: t.segArgs.map((a) => a.map((x) => this.substTypeParams(x, env))) };
        }
        return t;
      }
      case "TypeArray":
        return { ...t, elem: this.substTypeParams(t.elem, env) };
      case "TypeSlice":
        return { ...t, elem: this.substTypeParams(t.elem, env) };
      case "TypeTuple":
        return { ...t, items: t.items.map((x) => this.substTypeParams(x, env)) };
      case "TypeNullable":
        return { ...t, inner: this.substTypeParams(t.inner, env) };
      case "TypeRef":
        return { ...t, inner: this.substTypeParams(t.inner, env) };
      case "TypeResult":
        return { ...t, ok: this.substTypeParams(t.ok, env) };
      default:
        return t;
    }
  }

  /** FC2-4：判断类型值是否可能含 `BumpArena`（任何不确定情况一律返回 true） */
  private mayContainBumpArena(t: TypeExpr | null, seen: ReadonlySet<string> = new Set()): boolean {
    if (t === null) return true;
    const r = this.expandType(t);
    if (r === null) return true;
    switch (r.kind) {
      case "TypeName": {
        const bare = lastSeg(r.path);
        if (bare === "BumpArena") return true;
        if (PURE_PRIMITIVE_TYPES.has(bare)) return false;
        const args = r.segArgs[r.segArgs.length - 1] ?? [];
        if (CONTAINER_TYPE_NAMES.has(bare)) {
          if (args.length === 0) return true;
          return args.some((a) => this.mayContainBumpArena(a, seen));
        }
        const key = typeNameKey(r);
        if (seen.has(key)) return true; // 循环保守为真
        const next = new Set(seen);
        next.add(key);

        const st = this.resolveStruct(r);
        if (st !== null) {
          if (st.typeParams.length > 0 && args.length !== st.typeParams.length) return true;
          const env = new Map<string, TypeExpr>();
          for (let i = 0; i < st.typeParams.length; i++) env.set(st.typeParams[i]!.name, args[i]!);
          for (const m of st.members) {
            if (m.kind === "FieldDecl") {
              if (this.mayContainBumpArena(this.substTypeParams(m.type, env), next)) return true;
            }
          }
          return false;
        }

        const en = this.resolveEnum(r);
        if (en !== null) {
          if (en.kind === "ErrorDecl") return false; // 错误载荷恒为平凡值（core/04 §2.2）
          if (en.typeParams.length > 0 && args.length !== en.typeParams.length) return true;
          const env = new Map<string, TypeExpr>();
          for (let i = 0; i < en.typeParams.length; i++) env.set(en.typeParams[i]!.name, args[i]!);
          for (const v of en.variants) {
            if (v.tuplePayload !== null) {
              for (const p of v.tuplePayload) {
                if (this.mayContainBumpArena(this.substTypeParams(p, env), next)) return true;
              }
            }
            if (v.recordPayload !== null) {
              for (const f of v.recordPayload) {
                if (this.mayContainBumpArena(this.substTypeParams(f.type, env), next)) return true;
              }
            }
          }
          return false;
        }
        // 未解析 / 外部不透明 / 未具化泛型形参 T / Self：Fail-Closed
        return true;
      }
      case "TypeRef":
        if (r.ctor === "arena" || r.ctor === "borrow" || r.ctor === "raw") return false;
        if (r.ctor === "handle" && !r.params.includes("own")) return false;
        return this.mayContainBumpArena(r.inner, seen);
      case "TypeTuple":
        return r.items.some((x) => this.mayContainBumpArena(x, seen));
      case "TypeArray":
        return this.mayContainBumpArena(r.elem, seen);
      case "TypeSlice":
        return this.mayContainBumpArena(r.elem, seen);
      case "TypeNullable":
        return this.mayContainBumpArena(r.inner, seen);
      case "TypeResult":
        return this.mayContainBumpArena(r.ok, seen);
      default:
        // TypeDyn / TypeFn / TypeUnion / 未知：Fail-Closed
        return true;
    }
  }

  /** 步骤 0 补充 #1：判断类型值在析构时是否可能触发用户 fn drop 钩子（默认 Fail-Closed = true） */
  private mayHaveUserDropHook(t: TypeExpr | null, seen: ReadonlySet<string> = new Set()): boolean {
    if (t === null) return true;
    const r = this.expandType(t);
    if (r === null) return true;
    switch (r.kind) {
      case "TypeName": {
        const bare = lastSeg(r.path);
        if (bare === "BumpArena" || PURE_PRIMITIVE_TYPES.has(bare)) return false;
        const args = r.segArgs[r.segArgs.length - 1] ?? [];
        if (CONTAINER_TYPE_NAMES.has(bare)) {
          if (args.length === 0) return true;
          return args.some((a) => this.mayHaveUserDropHook(a, seen));
        }
        const key = typeNameKey(r);
        if (this.hasUnresolvedDropImpl || this.dropHookKeys.has(key) || this.dropHookBares.has(bare)) return true;
        if (seen.has(key)) return true;
        const next = new Set(seen);
        next.add(key);

        const st = this.resolveStruct(r);
        if (st !== null) {
          if (st.typeParams.length > 0 && args.length !== st.typeParams.length) return true;
          const env = new Map<string, TypeExpr>();
          for (let i = 0; i < st.typeParams.length; i++) env.set(st.typeParams[i]!.name, args[i]!);
          for (const m of st.members) {
            if (m.kind === "FieldDecl") {
              if (this.mayHaveUserDropHook(this.substTypeParams(m.type, env), next)) return true;
            }
          }
          return false;
        }

        const en = this.resolveEnum(r);
        if (en !== null) {
          if (en.kind === "ErrorDecl") return false;
          if (en.typeParams.length > 0 && args.length !== en.typeParams.length) return true;
          const env = new Map<string, TypeExpr>();
          for (let i = 0; i < en.typeParams.length; i++) env.set(en.typeParams[i]!.name, args[i]!);
          for (const v of en.variants) {
            if (v.tuplePayload !== null) {
              for (const p of v.tuplePayload) {
                if (this.mayHaveUserDropHook(this.substTypeParams(p, env), next)) return true;
              }
            }
            if (v.recordPayload !== null) {
              for (const f of v.recordPayload) {
                if (this.mayHaveUserDropHook(this.substTypeParams(f.type, env), next)) return true;
              }
            }
          }
          return false;
        }
        // 未解析 / 外部不透明 / 未具化泛型形参 T / Self：Fail-Closed
        return true;
      }
      case "TypeRef":
        if (r.ctor === "arena" || r.ctor === "borrow" || r.ctor === "raw") return false;
        if (r.ctor === "handle" && !r.params.includes("own")) return false;
        return this.mayHaveUserDropHook(r.inner, seen);
      case "TypeTuple":
        return r.items.some((x) => this.mayHaveUserDropHook(x, seen));
      case "TypeArray":
        return this.mayHaveUserDropHook(r.elem, seen);
      case "TypeSlice":
        return false; // 切片视图本身不拥有元素，析构不调元素钩子
      case "TypeNullable":
        return this.mayHaveUserDropHook(r.inner, seen);
      case "TypeResult":
        return this.mayHaveUserDropHook(r.ok, seen);
      default:
        // TypeDyn / TypeFn / TypeUnion / 未知：Fail-Closed
        return true;
    }
  }

  // -------------------------------------------------------------------------
  // 作用域与表达式类型查询（只读 Core AST 注解 e.ty 与声明类型，零 verify/ 依赖）
  // -------------------------------------------------------------------------

  private pushScope(): void {
    this.scopeStack.push(new Map());
  }

  private popScope(): void {
    this.scopeStack.pop();
  }

  private bind(name: string, type: TypeExpr | null, isLocalMutClosure = false): BindingEntry {
    const id = `b${this.nextBindId++}:${name}`;
    const entry: BindingEntry = { id, name, type, isLocalMutClosure };
    this.scopeStack[this.scopeStack.length - 1]!.set(name, entry);
    return entry;
  }

  private lookup(name: string): BindingEntry | null {
    for (let i = this.scopeStack.length - 1; i >= 0; i--) {
      const hit = this.scopeStack[i]!.get(name);
      if (hit !== undefined) return hit;
    }
    return null;
  }

  private readonly exprType = (e: Expr): TypeExpr | null => {
    if (e.ty !== undefined && e.ty !== null) {
      return this.expandType(e.ty);
    }
    if (e.kind === "IdentExpr") {
      const b = this.lookup(e.name);
      return b !== null ? this.expandType(b.type) : null;
    }
    if (e.kind === "SelfExpr") {
      return this.expandType(this.curSelfType);
    }
    return null;
  };

  private patternBindNames(p: Pattern): string[] {
    switch (p.kind) {
      case "PatternBinding": return [p.name];
      case "PatternTuple": return p.items.flatMap((it) => this.patternBindNames(it));
      case "PatternSome":
      case "PatternOk":
      case "PatternErr":
        return this.patternBindNames(p.inner);
      case "PatternVariant": {
        const out: string[] = [];
        for (const sub of p.tuple ?? []) out.push(...this.patternBindNames(sub));
        for (const f of p.record ?? []) {
          if (f.pattern === null) out.push(f.name);
          else out.push(...this.patternBindNames(f.pattern));
        }
        return out;
      }
      default:
        return [];
    }
  }

  private fieldTypeOf(hostTy: TypeExpr | null, fieldName: string): TypeExpr | null {
    const r = this.expandType(hostTy);
    if (r === null) return null;
    const inner = r.kind === "TypeRef" ? this.expandType(r.inner) : r;
    if (inner === null) return null;
    if (inner.kind === "TypeTuple") {
      const idx = parseTupleFieldIndex(fieldName);
      return idx !== null && idx < inner.items.length ? this.expandType(inner.items[idx]!) : null;
    }
    if (inner.kind !== "TypeName") return null;
    const st = this.resolveStruct(inner);
    if (st === null) return null;
    const args = inner.segArgs[inner.segArgs.length - 1] ?? [];
    const env = new Map<string, TypeExpr>();
    if (st.typeParams.length === args.length) {
      for (let i = 0; i < st.typeParams.length; i++) env.set(st.typeParams[i]!.name, args[i]!);
    }
    for (const m of st.members) {
      if (m.kind === "FieldDecl" && m.name === fieldName) {
        return this.expandType(this.substTypeParams(m.type, env));
      }
    }
    return null;
  }

  private isTargetMethodMutSelf(recvInnerTy: TypeExpr | null, methodName: string): boolean {
    if (this.unresolvedMutSelfMethods.has(methodName)) return true;
    const r = this.expandType(recvInnerTy);
    if (r === null || r.kind !== "TypeName") return false;
    return this.mutSelfMethods.get(lastSeg(r.path))?.has(methodName) === true;
  }

  private isArenaAllocExpr(e: Expr): boolean {
    if (e.kind === "NewExpr" && e.head.ctor === "arena") return true;
    if (e.kind === "CallExpr" && e.callee.kind === "FieldExpr") {
      const tt = this.exprType(e.callee.target);
      if (tt !== null && tt.kind === "TypeName" && lastSeg(tt.path) === "BumpArena") {
        return BUMP_ARENA_ALLOC_METHODS.has(e.callee.name);
      }
    }
    return false;
  }

  private isPureWhitelistedCall(e: CallExpr): boolean {
    const c = e.callee;
    if (c.kind === "IdentExpr") {
      return isBuiltinAssertCall(e, this.lookup(c.name) !== null);
    }
    if (c.kind === "FieldExpr") {
      // BumpArena.new(cap)
      if (c.target.kind === "IdentExpr" && c.target.name === "BumpArena" && c.name === "new") {
        return true;
      }
      const rt = this.exprType(c.target);
      if (rt !== null && isArenaRef(rt)) {
        return ARENA_META_METHODS.has(c.name) || ARENA_ACCESS_METHODS.has(c.name);
      }
      if (rt !== null && rt.kind === "TypeName" && lastSeg(rt.path) === "BumpArena") {
        return BUMP_ARENA_ALLOC_METHODS.has(c.name);
      }
      if (rt !== null && PURE_BUILTIN_OBSERVE_METHODS.has(c.name)) {
        if (rt.kind === "TypeSlice" || rt.kind === "TypeArray") return true;
        if (rt.kind === "TypeName") {
          const bn = lastSeg(rt.path);
          if (bn === "str" || bn === "literal" || bn === "String" || bn === "Vec") return true;
        }
      }
    }
    return false;
  }

  private isUserOpCall(e: Expr): boolean {
    return e.inst?.call !== undefined;
  }

  private killOnUnknownCall(provenValid: Set<string>): void {
    if (this.mutant === "ignore_unknown_call") return;
    provenValid.clear();
  }

  private killOnUserDropHook(provenValid: Set<string>): void {
    // 析构钩子按 P35-R2 第一类第 1 条归类为用户调用（步骤 0 补充 #1）
    if (this.mutant === "ignore_unknown_call") return;
    provenValid.clear();
  }

  private killOnArenaHostMutation(provenValid: Set<string>): void {
    if (this.mutant === "ignore_mut_arg_and_rebind") return;
    provenValid.clear();
  }

  private callIsLocalMutClosureOrMutArg(e: CallExpr): boolean {
    if (e.args.some((a) => a.mode === "mut")) return true;
    if (e.callee.kind === "IdentExpr") {
      const b = this.lookup(e.callee.name);
      if (b !== null && b.isLocalMutClosure) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // 函数与块主遍历（第 ① 类支配证明 + 第 ② 类存活区间扫描）
  // -------------------------------------------------------------------------

  private analyzeFn(fn: FnDecl, selfTy: TypeExpr | null): void {
    const params: { name: string; type: TypeExpr | null }[] = [];
    for (const p of fn.params) {
      if (p.isSelf) {
        params.push({ name: "self", type: selfTy });
      } else {
        params.push({ name: p.name, type: p.type });
      }
    }
    this.analyzeBlockBody(fn.body!, params, selfTy);
  }

  private analyzeBlockBody(
    body: Block,
    params: readonly { name: string; type: TypeExpr | null }[],
    selfTy: TypeExpr | null,
  ): void {
    const savedStack = this.scopeStack;
    const savedSelf = this.curSelfType;
    const savedCatch = this.inCatchDepth;
    this.scopeStack = [];
    this.curSelfType = selfTy;
    this.inCatchDepth = 0;
    this.pushScope();
    for (const p of params) this.bind(p.name, p.type);
    const provenValid = new Set<string>();
    this.walkBlock(body, provenValid, false);
    this.popScope();
    this.scopeStack = savedStack;
    this.curSelfType = savedSelf;
    this.inCatchDepth = savedCatch;
  }

  private walkBlock(b: Block, provenValid: Set<string>, isInnerBlock: boolean): void {
    this.pushScope();
    let blockDeclaresArenaOrDropHook = false;
    let blockDeclaresDropHook = false;

    for (let i = 0; i < b.stmts.length; i++) {
      const s = b.stmts[i]!;
      const restStmts = b.stmts.slice(i + 1);
      const declInfo = this.walkStmt(s, restStmts, b.tail, provenValid);
      if (declInfo.hasBumpArena) blockDeclaresArenaOrDropHook = true;
      if (declInfo.hasDropHook) blockDeclaresDropHook = true;
    }

    if (b.tail !== null) {
      this.walkExpr(b.tail, provenValid, false);
    }

    this.popScope();

    // FC2-8 / 步骤 0 补充 #1：内层块退出时析构局部声明
    if (isInnerBlock) {
      if (blockDeclaresArenaOrDropHook) this.killOnArenaHostMutation(provenValid);
      if (blockDeclaresDropHook) this.killOnUserDropHook(provenValid);
    }
  }

  private walkStmt(
    s: Stmt,
    restStmts: readonly Stmt[],
    blockTail: Expr | null,
    provenValid: Set<string>,
  ): { readonly hasBumpArena: boolean; readonly hasDropHook: boolean } {
    switch (s.kind) {
      case "AnnotatedStmt":
        return this.walkStmt(s.stmt, restStmts, blockTail, provenValid);

      case "ValStmt":
        return this.walkValOrVarStmt(s, restStmts, blockTail, provenValid);

      case "VarStmt":
        return this.walkValOrVarStmt(s, restStmts, blockTail, provenValid);

      case "AssignStmt": {
        this.walkAssignStmt(s, provenValid);
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "ExprStmt": {
        this.walkExpr(s.expr, provenValid, false);
        // 语句末丢弃的临时值析构（补充 #1）
        const et = this.exprType(s.expr);
        if (this.mayContainBumpArena(et)) this.killOnArenaHostMutation(provenValid);
        if (this.mayHaveUserDropHook(et)) this.killOnUserDropHook(provenValid);
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "ReturnStmt": {
        if (s.value !== null) this.walkExpr(s.value, provenValid, false);
        provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "RaiseStmt": {
        this.walkExpr(s.value, provenValid, false, true);
        provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "YieldStmt": {
        this.walkExpr(s.value, provenValid, false, true);
        provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "BreakStmt":
      case "ContinueStmt":
        provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };

      case "DropStmt": {
        this.walkExpr(s.target, provenValid, false);
        const bn = bareIdentName(s.target);
        if (bn !== null) {
          const b = this.lookup(bn);
          if (b !== null) provenValid.delete(b.id);
        }
        const tt = this.exprType(s.target);
        if (this.mayContainBumpArena(tt)) this.killOnArenaHostMutation(provenValid);
        if (this.mayHaveUserDropHook(tt)) this.killOnUserDropHook(provenValid);
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "WhileStmt": {
        // FC2-8：循环头与出口清空 provenValid
        const skipClear = this.mutant === "ignore_cf_merge_and_loop_clear";
        if (!skipClear) provenValid.clear();
        const condState = skipClear ? new Set(provenValid) : new Set<string>();
        this.walkExpr(s.cond, condState, false);
        const bodyState = skipClear ? new Set(provenValid) : new Set<string>();
        this.walkBlock(s.body, bodyState, true);
        if (!skipClear) provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "ForStmt": {
        this.walkForStmt(s, provenValid);
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "GuardStmt": {
        this.walkExpr(s.cond, provenValid, false);
        const elseState = new Set(provenValid);
        this.walkBlock(s.elseBlock, elseState, true);
        // else 必须发散，但保守在条件含分支时清空
        if (s.cond.kind === "IsTestExpr") {
          // 保持保守：模式测试可能引入临时
        }
        return { hasBumpArena: false, hasDropHook: false };
      }

      case "UncheckStmt":
      case "MaskStmt":
      case "RcheckStmt": {
        this.walkBlock(s.body, provenValid, true);
        return { hasBumpArena: false, hasDropHook: false };
      }

      default:
        // FC2-12：未知语句保守清空
        provenValid.clear();
        return { hasBumpArena: false, hasDropHook: false };
    }
  }

  private walkValOrVarStmt(
    s: ValStmt | VarStmt,
    restStmts: readonly Stmt[],
    blockTail: Expr | null,
    provenValid: Set<string>,
  ): { readonly hasBumpArena: boolean; readonly hasDropHook: boolean } {
    const parent: ArenaGetParent =
      s.kind === "ValStmt" ? { kind: "ValStmt", stmt: s } : { kind: "VarStmt", stmt: s };
    const bindName =
      s.kind === "ValStmt"
        ? s.pattern.kind === "PatternBinding"
          ? s.pattern.name
          : null
        : s.name;
    const isSimpleBind = bindName !== null;

    // 检查初始化式是否是 get()/get_opt()/get_mut() 局部借用入口（与 gen.ts:2061/2100 同口径）
    const cls = classifyArenaGetRole(parent, s.value, this.exprType, (t) => this.expandType(t));
    if (cls !== null) {
      const { call, role } = cls;
      this.walkExpr(call.recv, provenValid, false);
      const op = this.arenaOpForRole(call.method, role, call.recvTy);
      const recvBind = bareIdentName(call.recv) !== null ? this.lookup(bareIdentName(call.recv)!) : null;
      const elideDom = recvBind !== null && provenValid.has(recvBind.id);

      // 先登记绑定，以便后续扫描区间时精确识别该局部借用绑定（步骤 0 补充 #3）
      const initTy = this.expandType(s.typeAnn ?? this.exprType(s.value));
      const newBind = isSimpleBind ? this.bind(bindName, initTy) : null;

      let elideBor = false;
      if (
        isSimpleBind &&
        newBind !== null &&
        (op === "borrow_read_obj" || op === "borrow_read_slice" || op === "borrow_mut_obj" || op === "borrow_mut_slice") &&
        (call.unwrapped || call.method === "get_opt")
      ) {
        const usageKind: BorrowUsageKind =
          op === "borrow_read_obj"
            ? "obj_read"
            : op === "borrow_mut_obj"
              ? "obj_mut"
              : op === "borrow_read_slice"
                ? "slice_read"
                : "slice_mut";
        elideBor = this.canElideBorrowOverInterval(
          op,
          restStmts,
          blockTail,
          newBind.id,
          newBind.name,
          usageKind,
        );
      }

      this.recordDecision(s.value.span, op, s.value, elideDom, elideBor);

      // FC2-9：仅直接 ? 传播且不在 CatchExpr 内才建立支配证明
      if (recvBind !== null && call.unwrapped && this.inCatchDepth === 0) {
        provenValid.add(recvBind.id);
      }
      return {
        hasBumpArena: this.mayContainBumpArena(initTy),
        hasDropHook: this.mayHaveUserDropHook(initTy),
      };
    }

    // 检查是否为 `@safe` 局部切片/字符串视图借用 `val v = *s`
    if (
      s.value.kind === "UnaryExpr" &&
      s.value.op === "*" &&
      isSimpleBind
    ) {
      const opTy = this.exprType(s.value.operand);
      if (opTy !== null && isArenaRef(opTy) && isArenaView(opTy, (t) => this.expandType(t))) {
        this.walkExpr(s.value.operand, provenValid, false);
        const recvBind = bareIdentName(s.value.operand) !== null ? this.lookup(bareIdentName(s.value.operand)!) : null;
        const elideDom = recvBind !== null && provenValid.has(recvBind.id);
        const initTy = this.expandType(s.typeAnn ?? this.exprType(s.value));
        const newBind = this.bind(bindName, initTy);
        const elideBor = this.canElideBorrowOverInterval(
          "borrow_read_slice",
          restStmts,
          blockTail,
          newBind.id,
          newBind.name,
          "slice_read",
        );
        this.recordDecision(s.value.span, "borrow_read_slice", s.value, elideDom, elideBor);
        if (recvBind !== null) provenValid.add(recvBind.id);
        return { hasBumpArena: false, hasDropHook: false };
      }
    }

    // 普通初始化式
    const isAlloc = this.isArenaAllocExpr(s.value);
    const rhsIdent = bareIdentName(s.value);
    const rhsBind = rhsIdent !== null ? this.lookup(rhsIdent) : null;
    const rhsWasProven = rhsBind !== null && provenValid.has(rhsBind.id);
    const isLocalMutClosure =
      s.value.kind === "ClosureExpr" && s.value.captures.some((cap) => cap.mode === "mut");

    this.walkExpr(s.value, provenValid, false, true);

    const initTy = this.expandType(s.typeAnn ?? this.exprType(s.value));
    const newBind = isSimpleBind ? this.bind(bindName, initTy, isLocalMutClosure) : null;
    if (!isSimpleBind && s.kind === "ValStmt") {
      for (const nm of this.patternBindNames(s.pattern)) this.bind(nm, null);
    }

    if (newBind !== null && initTy !== null && isArenaRef(initTy)) {
      if (isAlloc) {
        provenValid.add(newBind.id);
      } else if (rhsWasProven && rhsBind !== null && provenValid.has(rhsBind.id)) {
        // 直接复制已证有效的 arena 胖指针：`val q = p`
        provenValid.add(newBind.id);
      }
    }

    return {
      hasBumpArena: this.mayContainBumpArena(initTy),
      hasDropHook: this.mayHaveUserDropHook(initTy),
    };
  }

  private walkForStmt(s: ForStmt, provenValid: Set<string>): void {
    const it = s.iter;
    const iterTy = this.exprType(it);
    if (iterTy !== null && isArenaRef(iterTy)) {
      this.walkExpr(it, provenValid, false);
      const recvBind = bareIdentName(it) !== null ? this.lookup(bareIdentName(it)!) : null;
      const elideDom = recvBind !== null && provenValid.has(recvBind.id);
      const elideBor = this.canElideBorrowOverInterval(
        "borrow_read_slice",
        s.body.stmts,
        s.body.tail,
        null,
        null,
        "slice_read",
      );
      this.recordDecision(s.span, "borrow_read_slice", s, elideDom, elideBor);
      if (recvBind !== null) provenValid.add(recvBind.id);
    } else {
      this.walkExpr(it, provenValid, false);
    }
    // FC2-8：循环体与循环出口清空 provenValid
    const skipClear = this.mutant === "ignore_cf_merge_and_loop_clear";
    if (!skipClear) provenValid.clear();
    this.pushScope();
    if (s.itemPattern !== null) {
      for (const nm of this.patternBindNames(s.itemPattern)) this.bind(nm, null);
    } else {
      if (s.item !== null) this.bind(s.item, s.itemType ?? s.itemTy ?? null);
      if (s.second !== null) {
        this.bind(s.second, s.secondType ?? s.secondTy ?? null);
      }
    }
    const bodyState = skipClear ? new Set(provenValid) : new Set<string>();
    this.walkBlock(s.body, bodyState, true);
    this.popScope();
    if (!skipClear) provenValid.clear();
  }

  private walkAssignStmt(s: AssignStmt, provenValid: Set<string>): void {
    const t = s.target;
    const baseBind = this.lookup(t.base);
    const baseTy = baseBind !== null ? this.expandType(baseBind.type) : null;

    // 查找 LValue 路径中的最后一个 arena 间接（对齐 gen.ts:4535 tryEmitArenaDirectAssign）
    let ty: TypeExpr | null = baseTy;
    let lastArenaIdx = -1;
    let hasPlaceCallAfter = false;
    let hasNonArenaIndexAfter = false;
    const segTypes: (TypeExpr | null)[] = [];
    for (let i = 0; i < t.path.length; i++) {
      const seg = t.path[i]!;
      const rty = this.expandType(ty);
      segTypes.push(rty);
      if (seg.kind === "PlaceCall") {
        if (lastArenaIdx >= 0) hasPlaceCallAfter = true;
        ty = rty !== null && rty.kind === "TypeRef" ? this.expandType(rty.inner) : null;
        continue;
      }
      if (rty !== null && isArenaRef(rty)) {
        lastArenaIdx = i;
        hasPlaceCallAfter = false;
        hasNonArenaIndexAfter = false;
        if (seg.kind === "field") ty = this.fieldTypeOf(rty, seg.name);
        else if (seg.kind === "deref") ty = this.expandType(rty.inner);
        else if (seg.kind === "index") {
          const inner = this.expandType(rty.inner);
          ty = inner !== null && inner.kind === "TypeSlice" ? inner.elem : null;
        }
        continue;
      }
      if (lastArenaIdx >= 0 && seg.kind === "index") hasNonArenaIndexAfter = true;
      if (ty === null) continue;
      if (seg.kind === "field") ty = this.fieldTypeOf(ty, seg.name);
      else if (seg.kind === "index") {
        const r = this.expandType(ty);
        ty =
          r === null
            ? null
            : r.kind === "TypeArray" || r.kind === "TypeSlice"
              ? r.elem
              : r.kind === "TypeName" && lastSeg(r.path) === "Vec"
                ? (r.segArgs[r.segArgs.length - 1]?.[0] ?? null)
                : null;
      } else if (seg.kind === "deref") {
        const r = this.expandType(ty);
        ty = r !== null && r.kind === "TypeRef" ? this.expandType(r.inner) : null;
      }
    }
    const targetLeafTy = this.expandType(ty);

    // FC2-11：严格按 core/02 §3.1 第 7 条求值序
    if (s.op === "=") {
      this.walkExpr(s.value, provenValid, false, true);
    }

    const isDirectArenaAssign = t.path.length > 0 && lastArenaIdx >= 0 && !hasPlaceCallAfter;
    if (isDirectArenaAssign) {
      // 处理前缀段（与 gen.ts:2218 lvaluePath 对齐）
      for (let i = 0; i < lastArenaIdx; i++) {
        const seg = t.path[i]!;
        const rty = segTypes[i] ?? null;
        if (seg.kind === "index") this.walkExpr(seg.index, provenValid, false);
        if (rty !== null && isArenaRef(rty) && seg.kind !== "PlaceCall") {
          const segOp: ArenaOpKind = seg.kind === "field" ? "read_field" : "read_copy";
          const elideDom = i === 0 && baseBind !== null && provenValid.has(baseBind.id);
          this.recordDecision(seg.span, segOp, t as unknown as Stmt, elideDom, false);
          if (i === 0 && baseBind !== null) provenValid.add(baseBind.id);
        } else if (rty !== null && isArenaRef(rty) && seg.kind === "PlaceCall" && seg.name === "get_mut") {
          const pcOp: ArenaOpKind = isArenaView(rty, (x) => this.expandType(x)) ? "borrow_mut_slice" : "borrow_mut_obj";
          const elideDom = i === 0 && baseBind !== null && provenValid.has(baseBind.id);
          this.recordDecision(seg.span, pcOp, seg as unknown as Stmt, elideDom, false);
          if (i === 0 && baseBind !== null && this.inCatchDepth === 0) provenValid.add(baseBind.id);
        }
      }

      const arenaSeg = t.path[lastArenaIdx]!;
      if (arenaSeg.kind === "index") this.walkExpr(arenaSeg.index, provenValid, false);

      if (hasNonArenaIndexAfter) {
        // gen.ts:4592：经 borrow_mut_obj 临时守卫写入
        const elideDom = lastArenaIdx === 0 && baseBind !== null && provenValid.has(baseBind.id);
        this.recordDecision(s.span, "borrow_mut_obj", s.value, elideDom, false);
        if (lastArenaIdx === 0 && baseBind !== null) provenValid.add(baseBind.id);
        for (const sg of t.path.slice(lastArenaIdx + 1)) {
          if (sg.kind === "index") this.walkExpr(sg.index, provenValid, false);
        }
        if (s.op !== "=") this.walkExpr(s.value, provenValid, false);
      } else {
        if (s.op !== "=") this.walkExpr(s.value, provenValid, false);
        const elideDom = lastArenaIdx === 0 && baseBind !== null && provenValid.has(baseBind.id);
        // FC2-2：write_single 的 elideBorrow 恒 false
        this.recordDecision(s.span, "write_single", s.value, elideDom, false);
        if (lastArenaIdx === 0 && baseBind !== null) provenValid.add(baseBind.id);
      }
      return;
    }

    // 非直接 arena 赋值：逐段处理 PlaceCall / index
    for (let i = 0; i < t.path.length; i++) {
      const seg = t.path[i]!;
      const rty = segTypes[i] ?? null;
      if (seg.kind === "index") this.walkExpr(seg.index, provenValid, false);
      if (rty !== null && isArenaRef(rty) && seg.kind === "PlaceCall" && seg.name === "get_mut") {
        const pcOp: ArenaOpKind = isArenaView(rty, (x) => this.expandType(x)) ? "borrow_mut_slice" : "borrow_mut_obj";
        const elideDom = i === 0 && baseBind !== null && provenValid.has(baseBind.id);
        // PlaceCall 的存活区间 = 后续左值段（+ 若 op !== "=" 含右值）
        const tailSegs = t.path.slice(i + 1);
        const tailExprs: Expr[] = [];
        for (const sg of tailSegs) {
          if (sg.kind === "index") tailExprs.push(sg.index);
        }
        if (s.op !== "=") tailExprs.push(s.value);
        const elideBor = this.canElidePlaceCallBorrow(pcOp, tailExprs);
        this.recordDecision(seg.span, pcOp, seg as unknown as Stmt, elideDom, elideBor);
        if (i === 0 && baseBind !== null && this.inCatchDepth === 0) provenValid.add(baseBind.id);
      }
    }

    if (s.op !== "=") {
      this.walkExpr(s.value, provenValid, false, true);
    }

    // FC2-7 / 补充 #1：赋值覆写目标（重绑胖指针自身 / 覆写含 BumpArena 或用户 drop 钩子的旧值）
    if (t.path.length === 0 && baseBind !== null) {
      provenValid.delete(baseBind.id);
    }
    if (this.mayContainBumpArena(targetLeafTy) || (t.path.length === 0 && this.mayContainBumpArena(baseTy))) {
      this.killOnArenaHostMutation(provenValid);
    }
    if (this.mayHaveUserDropHook(targetLeafTy) || (t.path.length === 0 && this.mayHaveUserDropHook(baseTy))) {
      this.killOnUserDropHook(provenValid);
    }
  }

  private arenaOpForRole(
    method: "get" | "get_opt" | "get_mut",
    role: string,
    recvTy: ArenaRefType,
  ): ArenaOpKind {
    switch (role) {
      case "view_borrow":
        return "borrow_read_slice";
      case "local_bind_mut":
        return isArenaView(recvTy, (t) => this.expandType(t)) ? "borrow_mut_slice" : "borrow_mut_obj";
      case "local_bind_read":
      case "ro_arg":
        return "borrow_read_obj";
      case "method_recv":
        return method === "get_mut" ? "borrow_mut_obj" : "borrow_read_obj";
      default:
        return "read_copy";
    }
  }

  private walkExpr(e: Expr, provenValid: Set<string>, propagated: boolean, ownedByParent = false): void {
    switch (e.kind) {
      case "LiteralExpr":
      case "IdentExpr":
      case "SelfExpr":
      case "NullExpr":
      case "ResultExpr":
      case "TypeQueryExpr":
      case "OldExpr":
      case "ErrorExpr":
        return;

      case "InterpStringExpr": {
        for (const slot of e.slots) {
          this.walkExpr(slot, provenValid, false);
        }
        if (e.slots.length > 0) this.killOnUnknownCall(provenValid);
        return;
      }

      case "OwnExpr": {
        this.walkExpr(e.inner, provenValid, false);
        const it = this.exprType(e.inner);
        if (this.mayContainBumpArena(it)) this.killOnArenaHostMutation(provenValid);
        return;
      }

      case "UnaryExpr": {
        if (e.op === "*") {
          const opTy = this.exprType(e.operand);
          if (opTy !== null && isArenaRef(opTy)) {
            this.walkExpr(e.operand, provenValid, false);
            const recvBind = bareIdentName(e.operand) !== null ? this.lookup(bareIdentName(e.operand)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            const op: ArenaOpKind = isArenaView(opTy, (t) => this.expandType(t)) ? "borrow_read_slice" : "read_copy";
            this.recordDecision(e.span, op, e, elideDom, false);
            if (recvBind !== null) provenValid.add(recvBind.id);
            return;
          }
        }
        this.walkExpr(e.operand, provenValid, false);
        if (this.isUserOpCall(e)) this.killOnUnknownCall(provenValid);
        return;
      }

      case "FieldExpr": {
        const tgtTy = this.exprType(e.target);
        if (tgtTy !== null && isArenaRef(tgtTy)) {
          this.walkExpr(e.target, provenValid, false);
          const recvBind = bareIdentName(e.target) !== null ? this.lookup(bareIdentName(e.target)!) : null;
          const elideDom = recvBind !== null && provenValid.has(recvBind.id);
          this.recordDecision(e.span, "read_field", e, elideDom, false);
          if (recvBind !== null) provenValid.add(recvBind.id);
          return;
        }
        if (e.target.kind === "IndexExpr") {
          const idxTgtTy = this.exprType(e.target.target);
          if (idxTgtTy !== null && isArenaRef(idxTgtTy) && !isRangeExpr(e.target.index)) {
            this.walkExpr(e.target.target, provenValid, false);
            this.walkExpr(e.target.index, provenValid, false);
            const recvBind =
              bareIdentName(e.target.target) !== null ? this.lookup(bareIdentName(e.target.target)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            this.recordDecision(e.span, "read_field", e, elideDom, false);
            if (recvBind !== null) provenValid.add(recvBind.id);
            return;
          }
        }
        this.walkExpr(e.target, provenValid, false);
        return;
      }

      case "OptChainExpr":
        this.walkExpr(e.target, provenValid, false);
        return;

      case "IndexExpr": {
        const idxTgtTy = this.exprType(e.target);
        if (idxTgtTy !== null && isArenaRef(idxTgtTy)) {
          this.walkExpr(e.target, provenValid, false);
          if (isRangeExpr(e.index)) {
            const range = e.index as Extract<Expr, { kind: "BinaryExpr" }>;
            this.walkExpr(range.left, provenValid, false);
            this.walkExpr(range.right, provenValid, false);
            return;
          }
          this.walkExpr(e.index, provenValid, false);
          const recvBind = bareIdentName(e.target) !== null ? this.lookup(bareIdentName(e.target)!) : null;
          const elideDom = recvBind !== null && provenValid.has(recvBind.id);
          this.recordDecision(e.span, "read_copy", e, elideDom, false);
          if (recvBind !== null) provenValid.add(recvBind.id);
          return;
        }
        this.walkExpr(e.target, provenValid, false);
        this.walkExpr(e.index, provenValid, false);
        if (this.isUserOpCall(e)) this.killOnUnknownCall(provenValid);
        return;
      }

      case "BinaryExpr": {
        this.walkExpr(e.left, provenValid, false);
        if (e.op === "&&" || e.op === "||" || e.op === "??") {
          const rhsState = new Set(provenValid);
          this.walkExpr(e.right, rhsState, false);
          // FC2-8：短路合流点清空 provenValid（仅右侧可能执行）
          provenValid.clear();
          return;
        }
        this.walkExpr(e.right, provenValid, false);
        if (this.isUserOpCall(e)) this.killOnUnknownCall(provenValid);
        return;
      }

      case "PropagateExpr": {
        this.walkExpr(e.inner, provenValid, this.inCatchDepth === 0);
        return;
      }

      case "AwaitExpr": {
        this.walkExpr(e.inner, provenValid, false);
        // FC2-6：.await 无条件清空 provenValid
        provenValid.clear();
        return;
      }

      case "CastExpr": {
        this.walkExpr(e.target, provenValid, false);
        return;
      }

      case "IsTestExpr": {
        this.walkExpr(e.target, provenValid, false);
        return;
      }

      case "DivergeExpr": {
        if (e.value !== null) this.walkExpr(e.value, provenValid, false);
        provenValid.clear();
        return;
      }

      case "CatchExpr": {
        this.inCatchDepth++;
        const innerState = new Set(provenValid);
        this.walkExpr(e.inner, innerState, false);
        this.inCatchDepth--;
        const bodyState = new Set<string>();
        this.pushScope();
        if (e.binder !== null) {
          this.bind(e.binder, e.binderTy ?? null);
        }
        if (e.body.kind === "Block") {
          this.walkBlock(e.body, bodyState, true);
        } else {
          this.walkExpr(e.body, bodyState, false);
        }
        this.popScope();
        // FC2-8：catch 汇合清空
        provenValid.clear();
        return;
      }

      case "SpinExpr": {
        if (e.form !== "if" && e.cond !== null) this.walkExpr(e.cond, provenValid, false);
        const thenState = new Set(provenValid);
        this.walkBlock(e.then, thenState, true);
        if (e.elseBranch !== null) {
          const elseState = new Set(provenValid);
          if (e.elseBranch.kind === "Block") {
            this.walkBlock(e.elseBranch, elseState, true);
          } else {
            this.walkExpr(e.elseBranch, elseState, false);
          }
        }
        // FC2-8：分支汇合清空
        if (this.mutant !== "ignore_cf_merge_and_loop_clear") {
          provenValid.clear();
        }
        return;
      }

      case "ConstBlockExpr":
        // S3-Spin-3：已折叠编译期常量块不破坏外层 arena 有效性证明
        return;

      case "IfExpr": {
        this.walkExpr(e.cond, provenValid, false);
        const thenState = new Set(provenValid);
        this.walkBlock(e.then, thenState, true);
        if (e.elseBranch !== null) {
          const elseState = new Set(provenValid);
          if (e.elseBranch.kind === "Block") {
            this.walkBlock(e.elseBranch, elseState, true);
          } else {
            this.walkExpr(e.elseBranch, elseState, false);
          }
        }
        // FC2-8：分支汇合清空
        if (this.mutant !== "ignore_cf_merge_and_loop_clear") {
          provenValid.clear();
        }
        return;
      }

      case "MatchExpr": {
        this.walkExpr(e.scrutinee, provenValid, false);
        for (const arm of e.arms) {
          const armState = new Set(provenValid);
          this.pushScope();
          if (arm.guard !== null) this.walkExpr(arm.guard, armState, false);
          if (arm.body.kind === "Block") {
            this.walkBlock(arm.body, armState, true);
          } else {
            this.walkExpr(arm.body, armState, false);
          }
          this.popScope();
        }
        provenValid.clear();
        return;
      }

      case "ClosureExpr": {
        for (const cap of e.captures) {
          const initExpr: Expr = cap.init ?? { kind: "IdentExpr", name: cap.name, span: cap.span };
          if (cap.mode === "mut") {
            const arenaInd = lastArenaIndirectionInExpr(initExpr, this.exprType);
            if (arenaInd !== null) {
              const ptrExpr = this.peelArenaPtrExpr(initExpr);
              if (ptrExpr !== null) {
                this.walkExpr(ptrExpr, provenValid, false);
                const recvBind = bareIdentName(ptrExpr) !== null ? this.lookup(bareIdentName(ptrExpr)!) : null;
                const elideDom = recvBind !== null && provenValid.has(recvBind.id);
                this.recordDecision(initExpr.span, "borrow_mut_obj", initExpr, elideDom, false);
                if (recvBind !== null) provenValid.add(recvBind.id);
              }
            } else {
              this.walkExpr(initExpr, provenValid, false);
              const bn = bareIdentName(initExpr);
              if (bn !== null) {
                const b = this.lookup(bn);
                if (b !== null) provenValid.delete(b.id);
              }
              if (this.mayContainBumpArena(this.exprType(initExpr))) {
                this.killOnArenaHostMutation(provenValid);
              }
            }
          } else {
            this.walkExpr(initExpr, provenValid, false);
            if (cap.mode === "own" && this.mayContainBumpArena(this.exprType(initExpr))) {
              this.killOnArenaHostMutation(provenValid);
            }
          }
        }
        // FC2-8：闭包体延迟执行，以空 provenValid 独立分析
        const bodyParams: { name: string; type: TypeExpr | null }[] = [];
        for (const cap of e.captures) {
          const capTy = cap.init !== null ? this.exprType(cap.init) : (this.lookup(cap.name)?.type ?? null);
          bodyParams.push({ name: cap.name, type: capTy });
        }
        for (const p of e.params) bodyParams.push({ name: p.name, type: p.type });
        if (e.body.kind === "Block") {
          this.analyzeBlockBody(e.body, bodyParams, null);
        } else {
          const savedStack = this.scopeStack;
          const savedSelf = this.curSelfType;
          const savedCatch = this.inCatchDepth;
          this.scopeStack = [];
          this.curSelfType = null;
          this.inCatchDepth = 0;
          this.pushScope();
          for (const p of bodyParams) this.bind(p.name, p.type);
          this.walkExpr(e.body, new Set<string>(), false);
          this.popScope();
          this.scopeStack = savedStack;
          this.curSelfType = savedSelf;
          this.inCatchDepth = savedCatch;
        }
        return;
      }

      case "ConstructExpr": {
        if (e.head.kind === "ArrayHead") this.walkExpr(e.head.len, provenValid, false);
        if (e.init.kind === "FieldInits") {
          for (const f of e.init.items) this.walkExpr(f.value, provenValid, false, true);
        } else if (e.init.kind === "PosInits") {
          for (const x of e.init.items) this.walkExpr(x, provenValid, false, true);
        } else {
          this.walkExpr(e.init.value, provenValid, false, true);
        }
        if (!ownedByParent) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et)) this.killOnArenaHostMutation(provenValid);
          if (this.mayHaveUserDropHook(et)) this.killOnUserDropHook(provenValid);
        }
        return;
      }

      case "NewExpr": {
        for (const o of e.options) this.walkExpr(o.value, provenValid, false);
        this.walkExpr(e.operand, provenValid, false, true);
        if (!ownedByParent) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et)) this.killOnArenaHostMutation(provenValid);
          if (this.mayHaveUserDropHook(et)) this.killOnUserDropHook(provenValid);
        }
        return;
      }

      case "ArrayLitExpr":
      case "TupleExpr": {
        for (const x of e.items) this.walkExpr(x, provenValid, false, true);
        if (!ownedByParent) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et)) this.killOnArenaHostMutation(provenValid);
          if (this.mayHaveUserDropHook(et)) this.killOnUserDropHook(provenValid);
        }
        return;
      }

      case "CallExpr":
        this.walkCallExpr(e, provenValid, propagated);
        return;

      default:
        // FC2-12：未知表达式保守清空
        provenValid.clear();
        return;
    }
  }

  private peelArenaPtrExpr(e: Expr): Expr | null {
    let cur: Expr = e;
    for (;;) {
      if (cur.kind === "UnaryExpr" && cur.op === "*") {
        const ot = this.exprType(cur.operand);
        if (isArenaRef(ot)) return cur.operand;
        cur = cur.operand;
        continue;
      }
      if (cur.kind === "FieldExpr") {
        const tt = this.exprType(cur.target);
        if (isArenaRef(tt)) return cur.target;
        cur = cur.target;
        continue;
      }
      if (cur.kind === "IndexExpr") {
        const tt = this.exprType(cur.target);
        if (isArenaRef(tt) && !isRangeExpr(cur.index)) return cur.target;
        return null;
      }
      return null;
    }
  }

  private walkCallExpr(e: CallExpr, provenValid: Set<string>, propagated: boolean): void {
    const c = e.callee;
    if (c.kind === "FieldExpr") {
      const recvTy = this.exprType(c.target);
      // 1) Arena 内建闭集方法
      if (recvTy !== null && isArenaRef(recvTy)) {
        if (c.name === "set" && e.args.length === 1) {
          this.walkExpr(c.target, provenValid, false);
          this.walkExpr(e.args[0]!.value, provenValid, false);
          const recvBind = bareIdentName(c.target) !== null ? this.lookup(bareIdentName(c.target)!) : null;
          const elideDom = recvBind !== null && provenValid.has(recvBind.id);
          // FC2-2：write_single 的 elideBorrow 恒 false
          this.recordDecision(e.span, "write_single", e, elideDom, false);
          if (recvBind !== null && propagated && this.inCatchDepth === 0) provenValid.add(recvBind.id);
          return;
        }
        if ((c.name === "get" || c.name === "get_opt" || c.name === "get_mut") && e.args.length === 0) {
          this.walkExpr(c.target, provenValid, false);
          const cls = classifyArenaGetRole({ kind: "Other" }, e, this.exprType, (t) => this.expandType(t));
          if (cls !== null) {
            const op = this.arenaOpForRole(cls.call.method, cls.role, cls.call.recvTy);
            const recvBind = bareIdentName(c.target) !== null ? this.lookup(bareIdentName(c.target)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            this.recordDecision(e.span, op, e, elideDom, false);
            if (recvBind !== null && propagated && c.name !== "get_opt" && this.inCatchDepth === 0) {
              provenValid.add(recvBind.id);
            }
          }
          return;
        }
        if (ARENA_META_METHODS.has(c.name)) {
          this.walkExpr(c.target, provenValid, false);
          for (const a of e.args) this.walkExpr(a.value, provenValid, false);
          return;
        }

        // 2) `@safe` 目标类型方法穿透 `p.m(...)`（gen.ts:4052）
        this.walkExpr(c.target, provenValid, false);
        const isMutSelf = this.isTargetMethodMutSelf(recvTy.inner, c.name);
        const op: ArenaOpKind = isMutSelf ? "borrow_mut_obj" : "borrow_read_obj";
        const recvBind = bareIdentName(c.target) !== null ? this.lookup(bareIdentName(c.target)!) : null;
        const elideDom = recvBind !== null && provenValid.has(recvBind.id);
        // E-M2 变异点：忽略未知用户调用时，允许误消调用级借用登记（cx01/T12b 必红！）
        const elideBor = this.mutant === "ignore_unknown_call";
        this.recordDecision(e.span, op, e, elideDom, elideBor);
        if (recvBind !== null) provenValid.add(recvBind.id);
        this.walkCallArgs(e, provenValid);
        this.finishUserCallKills(e, provenValid);
        return;
      }

      // 3) 默认轨 `p.get()?.m(...)` / `p.get_mut()?.m(...)`（gen.ts:4039）
      const recvGet = classifyArenaGetRole({ kind: "MethodRecv" }, c.target, this.exprType, (t) => this.expandType(t));
      if (recvGet !== null) {
        this.walkExpr(recvGet.call.recv, provenValid, false);
        const op = this.arenaOpForRole(recvGet.call.method, recvGet.role, recvGet.call.recvTy);
        const recvBind =
          bareIdentName(recvGet.call.recv) !== null ? this.lookup(bareIdentName(recvGet.call.recv)!) : null;
        const elideDom = recvBind !== null && provenValid.has(recvBind.id);
        const elideBor =
          this.mutant === "ignore_unknown_call" &&
          (op === "borrow_read_obj" || op === "borrow_mut_obj");
        this.recordDecision(c.target.span, op, c.target, elideDom, elideBor);
        if (recvBind !== null && recvGet.call.unwrapped && this.inCatchDepth === 0) provenValid.add(recvBind.id);
        this.walkCallArgs(e, provenValid);
        this.finishUserCallKills(e, provenValid);
        return;
      }

      // 4) `@safe` 间接接收者 `(*p).m(...)` / `s[i].m(...)` / `p.f.m(...)`（gen.ts:4066）
      const arenaInd = lastArenaIndirectionInExpr(c.target, this.exprType);
      if (arenaInd !== null) {
        const ptrExpr = this.peelArenaPtrExpr(c.target);
        if (ptrExpr !== null) {
          this.walkExpr(ptrExpr, provenValid, false);
          const isMutSelf = this.isTargetMethodMutSelf(this.exprType(c.target), c.name);
          const op: ArenaOpKind = isMutSelf ? "borrow_mut_obj" : "borrow_read_obj";
          const recvBind = bareIdentName(ptrExpr) !== null ? this.lookup(bareIdentName(ptrExpr)!) : null;
          const elideDom = recvBind !== null && provenValid.has(recvBind.id);
          const elideBor = this.mutant === "ignore_unknown_call";
          this.recordDecision(e.span, op, e, elideDom, elideBor);
          if (recvBind !== null) provenValid.add(recvBind.id);
        }
        this.walkCallArgs(e, provenValid);
        this.finishUserCallKills(e, provenValid);
        return;
      }

      // 普通方法调用或纯白名单方法调用
      this.walkExpr(c.target, provenValid, false);
      this.walkCallArgs(e, provenValid);
      if (!this.isPureWhitelistedCall(e)) {
        this.finishUserCallKills(e, provenValid);
      }
      return;
    }

    // 自由函数或函数值 / 闭包调用
    this.walkExpr(c, provenValid, false);
    this.walkCallArgs(e, provenValid);
    if (!this.isPureWhitelistedCall(e)) {
      this.finishUserCallKills(e, provenValid);
    }
  }

  private walkCallArgs(e: CallExpr, provenValid: Set<string>): void {
    for (const a of e.args) {
      if (a.mode === null) {
        const argGet = classifyArenaGetRole({ kind: "CallArg", mode: null }, a.value, this.exprType, (t) => this.expandType(t));
        if (argGet !== null) {
          this.walkExpr(argGet.call.recv, provenValid, false);
          const op = this.arenaOpForRole(argGet.call.method, argGet.role, argGet.call.recvTy);
          const recvBind =
            bareIdentName(argGet.call.recv) !== null ? this.lookup(bareIdentName(argGet.call.recv)!) : null;
          const elideDom = recvBind !== null && provenValid.has(recvBind.id);
          const elideBor =
            this.mutant === "ignore_unknown_call" &&
            (op === "borrow_read_obj" || op === "borrow_read_slice" || op === "borrow_mut_obj" || op === "borrow_mut_slice");
          this.recordDecision(a.value.span, op, a.value, elideDom, elideBor);
          if (recvBind !== null && argGet.call.unwrapped && this.inCatchDepth === 0) provenValid.add(recvBind.id);
          continue;
        }
        if (a.value.kind === "UnaryExpr" && a.value.op === "*") {
          const opTy = this.exprType(a.value.operand);
          if (opTy !== null && isArenaRef(opTy)) {
            this.walkExpr(a.value.operand, provenValid, false);
            const op: ArenaOpKind = isArenaView(opTy, (t) => this.expandType(t)) ? "borrow_read_slice" : "borrow_read_obj";
            const recvBind = bareIdentName(a.value.operand) !== null ? this.lookup(bareIdentName(a.value.operand)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            const elideBor = this.mutant === "ignore_unknown_call";
            this.recordDecision(a.value.span, op, a.value, elideDom, elideBor);
            if (recvBind !== null) provenValid.add(recvBind.id);
            continue;
          }
        }
        if (a.value.kind === "IndexExpr" && !isRangeExpr(a.value.index)) {
          const idxTy = this.exprType(a.value.target);
          if (idxTy !== null && isArenaRef(idxTy)) {
            this.walkExpr(a.value.target, provenValid, false);
            this.walkExpr(a.value.index, provenValid, false);
            const recvBind = bareIdentName(a.value.target) !== null ? this.lookup(bareIdentName(a.value.target)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            const elideBor = this.mutant === "ignore_unknown_call";
            this.recordDecision(a.value.span, "borrow_read_obj", a.value, elideDom, elideBor);
            if (recvBind !== null) provenValid.add(recvBind.id);
            continue;
          }
        }
      } else if (a.mode === "mut") {
        const arenaInd = lastArenaIndirectionInExpr(a.value, this.exprType);
        if (arenaInd !== null) {
          const ptrExpr = this.peelArenaPtrExpr(a.value);
          if (ptrExpr !== null) {
            this.walkExpr(ptrExpr, provenValid, false);
            const recvBind = bareIdentName(ptrExpr) !== null ? this.lookup(bareIdentName(ptrExpr)!) : null;
            const elideDom = recvBind !== null && provenValid.has(recvBind.id);
            const elideBor = this.mutant === "ignore_unknown_call";
            this.recordDecision(a.value.span, "borrow_mut_obj", a.value, elideDom, elideBor);
            if (recvBind !== null) provenValid.add(recvBind.id);
            continue;
          }
        }
      }

      this.walkExpr(a.value, provenValid, false);
      if (a.mode === "mut") {
        const bn = bareIdentName(a.value);
        if (bn !== null) {
          const b = this.lookup(bn);
          if (b !== null) provenValid.delete(b.id);
        }
        if (this.mayContainBumpArena(this.exprType(a.value))) {
          this.killOnArenaHostMutation(provenValid);
        }
      } else if (a.mode === "own") {
        if (this.mayContainBumpArena(this.exprType(a.value))) {
          this.killOnArenaHostMutation(provenValid);
        }
      }
    }
  }

  private finishUserCallKills(e: CallExpr, provenValid: Set<string>): void {
    if (this.mutant === "ignore_unknown_call") return;
    // E-M3：把 mut 实参调用（如 T1 replace<Doc>(mut d, ...)）与局部 fn[mut ...] 闭包调用（如 T3 f()）视为不销毁域
    if (this.mutant === "ignore_mut_arg_and_rebind" && this.callIsLocalMutClosureOrMutArg(e)) {
      return;
    }
    provenValid.clear();
  }

  // -------------------------------------------------------------------------
  // 第 ② 类存活区间扫描（前提 1～4 + 补充 #1 析构钩子 + 补充 #3 绑定逃逸限制）
  // -------------------------------------------------------------------------

  private canElidePlaceCallBorrow(op: ArenaOpKind, tailExprs: readonly Expr[]): boolean {
    const isMut = op === "borrow_mut_obj" || op === "borrow_mut_slice";
    for (const ex of tailExprs) {
      if (!this.exprSafeForBorrowInterval(ex, isMut, null, null, "obj_mut", false)) return false;
    }
    return true;
  }

  private canElideBorrowOverInterval(
    op: ArenaOpKind,
    stmts: readonly Stmt[],
    tail: Expr | null,
    borrowBindId: string | null,
    borrowBindName: string | null,
    usageKind: BorrowUsageKind,
  ): boolean {
    // 变异锚点 M4b（P-38 arena_elide slice_mut 冲突防线）：
    // `borrow_mut_slice` 需维护 `active_slice_muts` 与 `KR`；当其存活区间内存在任何其他 arena 读写或未知调用时绝不消除
    const isMut = op === "borrow_mut_obj" || op === "borrow_mut_slice";
    const localShadows = new Set<string>();
    for (const st of stmts) {
      if (!this.stmtSafeForBorrowInterval(st, isMut, borrowBindId, borrowBindName, usageKind, localShadows)) {
        return false;
      }
    }
    if (tail !== null) {
      const shadowed = borrowBindName !== null && localShadows.has(borrowBindName);
      if (!this.exprSafeForBorrowInterval(tail, isMut, shadowed ? null : borrowBindId, shadowed ? null : borrowBindName, usageKind, false)) {
        return false;
      }
    }
    return true;
  }

  private blockSafeForBorrowInterval(
    b: Block,
    isMut: boolean,
    borrowBindId: string | null,
    borrowBindName: string | null,
    usageKind: BorrowUsageKind,
    outerShadowed: boolean,
  ): boolean {
    const localShadows = new Set<string>();
    let innerDeclaresArena = false;
    let innerDeclaresDropHook = false;
    for (const st of b.stmts) {
      const innerId = outerShadowed ? null : borrowBindId;
      const innerName = outerShadowed ? null : borrowBindName;
      if (!this.stmtSafeForBorrowInterval(st, isMut, innerId, innerName, usageKind, localShadows)) {
        return false;
      }
      const unwrapped = st.kind === "AnnotatedStmt" ? st.stmt : st;
      if (unwrapped.kind === "ValStmt" || unwrapped.kind === "VarStmt") {
        const dt = this.expandType(unwrapped.typeAnn ?? this.exprType(unwrapped.value));
        if (this.mayContainBumpArena(dt)) innerDeclaresArena = true;
        if (this.mayHaveUserDropHook(dt)) innerDeclaresDropHook = true;
      }
    }
    if (b.tail !== null) {
      const shadowed = outerShadowed || (borrowBindName !== null && localShadows.has(borrowBindName));
      if (
        !this.exprSafeForBorrowInterval(
          b.tail,
          isMut,
          shadowed ? null : borrowBindId,
          shadowed ? null : borrowBindName,
          usageKind,
          false,
        )
      ) {
        return false;
      }
    }
    // 内层块出口析构局部 BumpArena 或带用户 fn drop 钩子的对象（补充 #1）
    if (innerDeclaresArena && this.mutant !== "ignore_mut_arg_and_rebind") return false;
    if (innerDeclaresDropHook && this.mutant !== "ignore_unknown_call") return false;
    return true;
  }

  private stmtSafeForBorrowInterval(
    s: Stmt,
    isMut: boolean,
    borrowBindId: string | null,
    borrowBindName: string | null,
    usageKind: BorrowUsageKind,
    localShadows: Set<string>,
  ): boolean {
    const shadowed = borrowBindName !== null && localShadows.has(borrowBindName);
    const activeId = shadowed ? null : borrowBindId;
    const activeName = shadowed ? null : borrowBindName;

    switch (s.kind) {
      case "AnnotatedStmt":
        return this.stmtSafeForBorrowInterval(s.stmt, isMut, borrowBindId, borrowBindName, usageKind, localShadows);

      case "ValStmt": {
        if (!this.exprSafeForBorrowInterval(s.value, isMut, activeId, activeName, usageKind, false, true)) return false;
        // LIFO 析构顺序（core/02 §3.3）：借用绑定之后声明的局部变量会在借用守卫之前析构，
        // 若其含 BumpArena 或用户 fn drop 钩子，则会在借用存活区间内运行析构（补充 #1）
        const dt = this.expandType(s.typeAnn ?? this.exprType(s.value));
        if (this.mayContainBumpArena(dt) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
        if (this.mayHaveUserDropHook(dt) && this.mutant !== "ignore_unknown_call") return false;
        for (const nm of this.patternBindNames(s.pattern)) localShadows.add(nm);
        return true;
      }

      case "VarStmt": {
        if (!this.exprSafeForBorrowInterval(s.value, isMut, activeId, activeName, usageKind, false, true)) return false;
        const dt = this.expandType(s.typeAnn ?? this.exprType(s.value));
        if (this.mayContainBumpArena(dt) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
        if (this.mayHaveUserDropHook(dt) && this.mutant !== "ignore_unknown_call") return false;
        localShadows.add(s.name);
        return true;
      }

      case "AssignStmt": {
        if (!this.exprSafeForBorrowInterval(s.value, isMut, activeId, activeName, usageKind, false, true)) return false;
        return this.lvalueSafeForBorrowInterval(s.target, isMut, activeId, activeName, usageKind);
      }

      case "ExprStmt": {
        if (!this.exprSafeForBorrowInterval(s.expr, isMut, activeId, activeName, usageKind, false)) return false;
        // 补充 #1：语句末临时值析构
        const et = this.exprType(s.expr);
        if (this.mayContainBumpArena(et) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
        if (this.mayHaveUserDropHook(et) && this.mutant !== "ignore_unknown_call") return false;
        return true;
      }

      case "ReturnStmt":
        return s.value === null
          ? true
          : this.exprSafeForBorrowInterval(s.value, isMut, activeId, activeName, usageKind, false);

      case "RaiseStmt":
        return this.exprSafeForBorrowInterval(s.value, isMut, activeId, activeName, usageKind, false);

      case "BreakStmt":
      case "ContinueStmt":
        return true;

      case "DropStmt": {
        // 补充 #3：对借用绑定自身 drop 改变其存活区间，保守禁消
        if (activeName !== null && bareIdentName(s.target) === activeName) return false;
        if (!this.exprSafeForBorrowInterval(s.target, isMut, activeId, activeName, usageKind, false)) return false;
        const tt = this.exprType(s.target);
        if (this.mayContainBumpArena(tt) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
        if (this.mayHaveUserDropHook(tt) && this.mutant !== "ignore_unknown_call") return false;
        return true;
      }

      case "WhileStmt": {
        if (!this.exprSafeForBorrowInterval(s.cond, isMut, activeId, activeName, usageKind, false)) return false;
        return this.blockSafeForBorrowInterval(s.body, isMut, activeId, activeName, usageKind, shadowed);
      }

      case "ForStmt": {
        if (!this.exprSafeForBorrowInterval(s.iter, isMut, activeId, activeName, usageKind, false)) return false;
        const itTy = this.exprType(s.iter);
        // `for x in q` 对可写借用会查 active_muts
        if (isMut && itTy !== null && isArenaRef(itTy) && this.mutant !== "ignore_alias_write") return false;
        const patShadowed =
          s.itemPattern !== null && activeName !== null && this.patternBindNames(s.itemPattern).includes(activeName);
        const bodyShadowed = shadowed || patShadowed || s.item === activeName || s.second === activeName;
        return this.blockSafeForBorrowInterval(s.body, isMut, activeId, activeName, usageKind, bodyShadowed);
      }

      case "GuardStmt": {
        if (!this.exprSafeForBorrowInterval(s.cond, isMut, activeId, activeName, usageKind, false)) return false;
        return this.blockSafeForBorrowInterval(s.elseBlock, isMut, activeId, activeName, usageKind, shadowed);
      }

      case "UncheckStmt":
      case "MaskStmt":
      case "RcheckStmt":
        return this.blockSafeForBorrowInterval(s.body, isMut, activeId, activeName, usageKind, shadowed);

      default:
        // FC2-12：未知语句保守禁消
        return false;
    }
  }

  private lvalueSafeForBorrowInterval(
    t: LValue,
    isMut: boolean,
    activeId: string | null,
    activeName: string | null,
    usageKind: BorrowUsageKind,
  ): boolean {
    // 检查下标子表达式
    for (const seg of t.path) {
      if (seg.kind === "index") {
        if (!this.exprSafeForBorrowInterval(seg.index, isMut, activeId, activeName, usageKind, false)) return false;
      }
    }

    const baseBind = this.lookup(t.base);
    const baseTy = baseBind !== null ? this.expandType(baseBind.type) : null;

    // 补充 #3：对借用绑定自身的写用法白名单（且路径中不得再穿过嵌套 arena 指针，覆写旧值仍查 drop 钩子/BumpArena）
    if (activeName !== null && t.base === activeName) {
      if (usageKind === "obj_mut") {
        // 仅允许 g.f = v / g.a.b = v（非空字段路径，非重绑 g = v）
        if (t.path.length === 0 || !t.path.every((sg) => sg.kind === "field")) return false;
      } else if (usageKind === "slice_mut") {
        // 仅允许 m[i] = v / m[i].f = v（首段 index，其余 field；设计卡 R4 动态检查仍常开）
        if (t.path.length === 0 || t.path[0]!.kind !== "index") return false;
        if (!t.path.slice(1).every((sg) => sg.kind === "field")) return false;
      } else {
        return false;
      }
      // 沿自身路径检查是否有嵌套 arena 字段（如 g.next.kind = 5 可能别名 p）或覆写含 drop 钩子的字段
      let curTy: TypeExpr | null = baseTy;
      for (let i = 0; i < t.path.length; i++) {
        const sg = t.path[i]!;
        const rty = this.expandType(curTy);
        if (i > 0 && rty !== null && isArenaRef(rty)) {
          if (this.mutant !== "ignore_alias_write") return false;
        }
        if (curTy === null) continue;
        if (sg.kind === "field") curTy = this.fieldTypeOf(curTy, sg.name);
        else if (sg.kind === "index") {
          const r = this.expandType(curTy);
          curTy = r !== null && (r.kind === "TypeArray" || r.kind === "TypeSlice") ? r.elem : null;
        }
      }
      const selfLeafTy = this.expandType(curTy);
      if (this.mayContainBumpArena(selfLeafTy) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
      if (this.mayHaveUserDropHook(selfLeafTy) && this.mutant !== "ignore_unknown_call") return false;
      return true;
    }

    // 沿路径检查是否穿过 arena 胖指针、PlaceCall 或 []T 切片视图（FC2-3 / 前提 4）
    let ty: TypeExpr | null = baseTy;
    for (const seg of t.path) {
      const rty = this.expandType(ty);
      if (seg.kind === "PlaceCall") {
        if (this.mutant !== "ignore_alias_write") return false;
      }
      if (rty !== null && isArenaRef(rty)) {
        if (this.mutant !== "ignore_alias_write") return false;
      }
      if (seg.kind === "index" && isSliceViewType(rty, (x) => this.expandType(x))) {
        // FC2-3：任意 []T 下标写都可能经设计卡 R4 Loc.arenaSliceElem 写入同对象
        if (this.mutant !== "ignore_alias_write") return false;
      }
      if (ty === null) continue;
      if (seg.kind === "field") ty = this.fieldTypeOf(ty, seg.name);
      else if (seg.kind === "index") {
        const r = this.expandType(ty);
        ty = r !== null && (r.kind === "TypeArray" || r.kind === "TypeSlice") ? r.elem : null;
      } else if (seg.kind === "deref") {
        const r = this.expandType(ty);
        ty = r !== null && r.kind === "TypeRef" ? this.expandType(r.inner) : null;
      }
    }

    // 检查覆写旧值是否销毁 BumpArena 或触发用户 drop 钩子（补充 #1）
    const leafTy = this.expandType(ty);
    if ((this.mayContainBumpArena(leafTy) || (t.path.length === 0 && this.mayContainBumpArena(baseTy))) && this.mutant !== "ignore_mut_arg_and_rebind") {
      return false;
    }
    if ((this.mayHaveUserDropHook(leafTy) || (t.path.length === 0 && this.mayHaveUserDropHook(baseTy))) && this.mutant !== "ignore_unknown_call") {
      return false;
    }
    return true;
  }

  private exprSafeForBorrowInterval(
    e: Expr,
    isMut: boolean,
    activeId: string | null,
    activeName: string | null,
    usageKind: BorrowUsageKind,
    allowBareBorrowIdent: boolean,
    allowOwnedResult = false,
  ): boolean {
    switch (e.kind) {
      case "LiteralExpr":
      case "SelfExpr":
      case "NullExpr":
      case "ResultExpr":
      case "TypeQueryExpr":
      case "OldExpr":
        return true;

      case "InterpStringExpr":
        return e.slots.length === 0;

      case "IdentExpr":
        // 补充 #3：裸借用绑定不得在非白名单位置出现（防逃逸/复制/传参/捕获/返回）
        if (activeName !== null && e.name === activeName && !allowBareBorrowIdent) {
          return false;
        }
        return true;

      case "FieldExpr": {
        // 允许经自身读字段（r.f / r.a.b / g.f / g.a.b），且中间段不得穿过嵌套 arena 指针
        const isSelfFieldRead =
          activeName !== null &&
          (usageKind === "obj_read" || usageKind === "obj_mut") &&
          this.isNonArenaFieldChainOnIdent(e, activeName);
        if (isSelfFieldRead) return true;
        const tgtTy = this.exprType(e.target);
        // 对可写借用，`@safe` 经另一 arena 胖指针直接读字段（read_field）会查 active_muts
        if (isMut && tgtTy !== null && isArenaRef(tgtTy) && this.mutant !== "ignore_alias_write") {
          return false;
        }
        return this.exprSafeForBorrowInterval(e.target, isMut, activeId, activeName, usageKind, false);
      }

      case "OptChainExpr":
        return this.exprSafeForBorrowInterval(e.target, isMut, activeId, activeName, usageKind, false);

      case "IndexExpr": {
        const idxTgtTy = this.exprType(e.target);
        // 允许经自身切片绑定做单点下标读 v[i] / m[i]（禁止 v[i..j] 子切片逃逸）
        const isSelfSliceIndex =
          activeName !== null &&
          (usageKind === "slice_read" || usageKind === "slice_mut") &&
          !isRangeExpr(e.index) &&
          bareIdentName(e.target) === activeName;
        // 对可写借用，其他 arena 切片或 []T 视图的下标读会查 active_muts（前提 4）
        if (
          isMut &&
          !isSelfSliceIndex &&
          !isRangeExpr(e.index) &&
          idxTgtTy !== null &&
          (isArenaRef(idxTgtTy) || isSliceViewType(idxTgtTy, (x) => this.expandType(x))) &&
          this.mutant !== "ignore_alias_write"
        ) {
          return false;
        }
        if (!this.exprSafeForBorrowInterval(e.target, isMut, activeId, activeName, usageKind, isSelfSliceIndex)) {
          return false;
        }
        if (!this.exprSafeForBorrowInterval(e.index, isMut, activeId, activeName, usageKind, false)) {
          return false;
        }
        if (this.isUserOpCall(e) && this.mutant !== "ignore_unknown_call") return false;
        return true;
      }

      case "UnaryExpr": {
        if (e.op === "*") {
          const opTy = this.exprType(e.operand);
          // 对可写借用，`*q` 会查 active_muts（前提 4）
          if (isMut && opTy !== null && isArenaRef(opTy) && this.mutant !== "ignore_alias_write") {
            return false;
          }
        }
        if (!this.exprSafeForBorrowInterval(e.operand, isMut, activeId, activeName, usageKind, false)) return false;
        if (this.isUserOpCall(e) && this.mutant !== "ignore_unknown_call") return false;
        return true;
      }

      case "BinaryExpr": {
        if (!this.exprSafeForBorrowInterval(e.left, isMut, activeId, activeName, usageKind, false)) return false;
        if (!this.exprSafeForBorrowInterval(e.right, isMut, activeId, activeName, usageKind, false)) return false;
        if (this.isUserOpCall(e) && this.mutant !== "ignore_unknown_call") return false;
        return true;
      }

      case "PropagateExpr":
        return this.exprSafeForBorrowInterval(e.inner, isMut, activeId, activeName, usageKind, false);

      case "CastExpr":
        return this.exprSafeForBorrowInterval(e.target, isMut, activeId, activeName, usageKind, false);

      case "IsTestExpr":
        return this.exprSafeForBorrowInterval(e.target, isMut, activeId, activeName, usageKind, false);

      case "DivergeExpr":
        return e.value === null
          ? true
          : this.exprSafeForBorrowInterval(e.value, isMut, activeId, activeName, usageKind, false);

      case "OwnExpr": {
        if (activeName !== null && bareIdentName(e.inner) === activeName) return false;
        if (!this.exprSafeForBorrowInterval(e.inner, isMut, activeId, activeName, usageKind, false)) return false;
        if (this.mayContainBumpArena(this.exprType(e.inner)) && this.mutant !== "ignore_mut_arg_and_rebind") {
          return false;
        }
        return true;
      }

      case "AwaitExpr":
        // 前提 2 / FC2-6：永不跨 .await
        return false;

      case "CallExpr": {
        const c = e.callee;
        // 放行自身切片绑定的 v.len() / m.len()
        if (
          c.kind === "FieldExpr" &&
          c.name === "len" &&
          e.args.length === 0 &&
          activeName !== null &&
          (usageKind === "slice_read" || usageKind === "slice_mut") &&
          bareIdentName(c.target) === activeName
        ) {
          return true;
        }

        // 检查实参（含 mut / own 实参）
        for (const a of e.args) {
          if (!this.exprSafeForBorrowInterval(a.value, isMut, activeId, activeName, usageKind, false)) return false;
          if (a.mode === "mut") {
            const at = this.exprType(a.value);
            if (this.mayContainBumpArena(at) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
            if (
              (lastArenaIndirectionInExpr(a.value, this.exprType) !== null || isSliceViewType(at, (x) => this.expandType(x))) &&
              this.mutant !== "ignore_alias_write"
            ) {
              return false;
            }
          }
          if (a.mode === "own" && this.mayContainBumpArena(this.exprType(a.value)) && this.mutant !== "ignore_mut_arg_and_rebind") {
            return false;
          }
        }

        if (c.kind === "FieldExpr") {
          if (!this.exprSafeForBorrowInterval(c.target, isMut, activeId, activeName, usageKind, false)) return false;
          const rt = this.exprType(c.target);
          if (rt !== null && isArenaRef(rt)) {
            // 前提 4（cx03 约束 + P-38 M4b）：set() / get_mut() 是可能别名的写检查点 / 写入口（含 borrow_mut_slice 创建）
            if ((c.name === "set" || c.name === "get_mut") && this.mutant !== "ignore_alias_write") {
              return false;
            }
            // 对可写借用（含 `slice_mut`），其他指针的 get() / get_opt() 会反向查 active_muts / active_slice_muts
            if (isMut && (c.name === "get" || c.name === "get_opt") && this.mutant !== "ignore_alias_write") {
              return false;
            }
            if (ARENA_META_METHODS.has(c.name) || ARENA_ACCESS_METHODS.has(c.name)) {
              return true;
            }
          }
        } else {
          if (!this.exprSafeForBorrowInterval(c, isMut, activeId, activeName, usageKind, false)) return false;
        }

        if (!this.isPureWhitelistedCall(e)) {
          // 前提 1：未知用户调用
          if (this.mutant === "ignore_unknown_call") return true;
          if (this.mutant === "ignore_mut_arg_and_rebind" && this.callIsLocalMutClosureOrMutArg(e)) return true;
          return false;
        }
        return true;
      }

      case "SpinExpr": {
        if (e.form !== "if" && e.cond !== null && !this.exprSafeForBorrowInterval(e.cond, isMut, activeId, activeName, usageKind, false)) {
          return false;
        }
        if (!this.blockSafeForBorrowInterval(e.then, isMut, activeId, activeName, usageKind, false)) return false;
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") {
            if (!this.blockSafeForBorrowInterval(e.elseBranch, isMut, activeId, activeName, usageKind, false)) return false;
          } else {
            if (!this.exprSafeForBorrowInterval(e.elseBranch, isMut, activeId, activeName, usageKind, false)) return false;
          }
        }
        return true;
      }

      case "ConstBlockExpr":
        // S3-Spin-3：已折叠编译期常量块为纯常量，在借用区间内恒安全
        return true;

      case "IfExpr": {
        if (!this.exprSafeForBorrowInterval(e.cond, isMut, activeId, activeName, usageKind, false)) return false;
        if (!this.blockSafeForBorrowInterval(e.then, isMut, activeId, activeName, usageKind, false)) return false;
        if (e.elseBranch !== null) {
          if (e.elseBranch.kind === "Block") {
            if (!this.blockSafeForBorrowInterval(e.elseBranch, isMut, activeId, activeName, usageKind, false)) return false;
          } else {
            if (!this.exprSafeForBorrowInterval(e.elseBranch, isMut, activeId, activeName, usageKind, false)) return false;
          }
        }
        return true;
      }

      case "MatchExpr": {
        if (!this.exprSafeForBorrowInterval(e.scrutinee, isMut, activeId, activeName, usageKind, false)) return false;
        for (const arm of e.arms) {
          if (arm.guard !== null && !this.exprSafeForBorrowInterval(arm.guard, isMut, activeId, activeName, usageKind, false)) {
            return false;
          }
          if (arm.body.kind === "Block") {
            if (!this.blockSafeForBorrowInterval(arm.body, isMut, activeId, activeName, usageKind, false)) return false;
          } else {
            if (!this.exprSafeForBorrowInterval(arm.body, isMut, activeId, activeName, usageKind, false)) return false;
          }
        }
        return true;
      }

      case "CatchExpr": {
        if (!this.exprSafeForBorrowInterval(e.inner, isMut, activeId, activeName, usageKind, false)) return false;
        const shadowed = activeName !== null && e.binder === activeName;
        if (e.body.kind === "Block") {
          return this.blockSafeForBorrowInterval(e.body, isMut, activeId, activeName, usageKind, shadowed);
        }
        return this.exprSafeForBorrowInterval(e.body, isMut, shadowed ? null : activeId, shadowed ? null : activeName, usageKind, false);
      }

      case "ClosureExpr": {
        for (const cap of e.captures) {
          // 补充 #3：借用绑定不得被闭包捕获
          if (activeName !== null && cap.name === activeName && cap.init === null) return false;
          const initExpr: Expr = cap.init ?? { kind: "IdentExpr", name: cap.name, span: cap.span };
          if (!this.exprSafeForBorrowInterval(initExpr, isMut, activeId, activeName, usageKind, false)) return false;
          if (cap.mode === "mut") {
            if (lastArenaIndirectionInExpr(initExpr, this.exprType) !== null && this.mutant !== "ignore_alias_write") {
              return false;
            }
            if (this.mayContainBumpArena(this.exprType(initExpr)) && this.mutant !== "ignore_mut_arg_and_rebind") {
              return false;
            }
          }
        }
        return true;
      }

      case "ConstructExpr": {
        if (e.head.kind === "ArrayHead" && !this.exprSafeForBorrowInterval(e.head.len, isMut, activeId, activeName, usageKind, false)) {
          return false;
        }
        if (e.init.kind === "FieldInits") {
          for (const f of e.init.items) {
            if (!this.exprSafeForBorrowInterval(f.value, isMut, activeId, activeName, usageKind, false, true)) return false;
          }
        } else if (e.init.kind === "PosInits") {
          for (const x of e.init.items) {
            if (!this.exprSafeForBorrowInterval(x, isMut, activeId, activeName, usageKind, false, true)) return false;
          }
        } else {
          if (!this.exprSafeForBorrowInterval(e.init.value, isMut, activeId, activeName, usageKind, false, true)) return false;
        }
        // 补充 #1：未被外层所有权位置接管的结构体/枚举临时值在语句末析构
        if (!allowOwnedResult) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
          if (this.mayHaveUserDropHook(et) && this.mutant !== "ignore_unknown_call") return false;
        }
        return true;
      }

      case "NewExpr": {
        for (const o of e.options) {
          if (!this.exprSafeForBorrowInterval(o.value, isMut, activeId, activeName, usageKind, false)) return false;
        }
        if (!this.exprSafeForBorrowInterval(e.operand, isMut, activeId, activeName, usageKind, false, true)) return false;
        if (!allowOwnedResult) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
          if (this.mayHaveUserDropHook(et) && this.mutant !== "ignore_unknown_call") return false;
        }
        return true;
      }

      case "ArrayLitExpr":
      case "TupleExpr": {
        for (const x of e.items) {
          if (!this.exprSafeForBorrowInterval(x, isMut, activeId, activeName, usageKind, false, true)) return false;
        }
        if (!allowOwnedResult) {
          const et = this.exprType(e);
          if (this.mayContainBumpArena(et) && this.mutant !== "ignore_mut_arg_and_rebind") return false;
          if (this.mayHaveUserDropHook(et) && this.mutant !== "ignore_unknown_call") return false;
        }
        return true;
      }

      default:
        // FC2-12：未知表达式保守禁消
        return false;
    }
  }

  private isNonArenaFieldChainOnIdent(e: Expr, name: string): boolean {
    let cur: Expr = e;
    while (cur.kind === "FieldExpr") {
      const tt = this.exprType(cur.target);
      if (tt !== null && isArenaRef(tt)) return false;
      cur = cur.target;
    }
    return cur.kind === "IdentExpr" && cur.name === name;
  }
}

export function createArenaElidePolicy(opts?: ArenaElideOptions): ArenaElideAnalyzer {
  return new ArenaElideAnalyzer(opts);
}

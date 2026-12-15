// ============================================================================
// borrow_cfg/ir —— 借用控制流表示（原 hir/core_ast.ts，C2.1 的 Core 子集；S4 改名迁入）
// ownership_checker 的内部输入，由 build.ts 构造。核心类型 CoreType、签名见 core/types.ts。
// 控制流收成 branch / loop。branch 的 fallthrough 表示
// 还有一条不进入任何臂的路径（无 else 的 if、guard、catch）。
// 块语句（`mask` / `uncheck` 是 block，`rcheck` 是 fence）都在当前栈上检查，块内的移交、`break` / `continue`、`return` 照常生效（台账 D111）。
// 本文件不 import 语法注册表，避免和 syntax/feature.ts 成环。
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { CoreType, EnumInfo, FnSig, MethodSig, ParamMode, StructInfo } from "../../core/types.ts";
import type { Block as CoreBlock, Expr as CoreExpr, TypeAliasDecl as CoreTypeAliasDecl, TypeExpr as CoreTypeExpr, ValStmt as CoreValStmt, VarStmt as CoreVarStmt } from "../../core/ast.ts";
import type { DeclIndex } from "../decl_check/decl_index.ts";

export interface BcArg {
  readonly mode: ParamMode;
  readonly expr: BcExpr;
  readonly span: SourceSpan;
}

/**
 * S5d-1（S5 设计 §5.3）：每个 BcExpr 带上产出它的 Core 节点（`src`）。类型一律读 `src.ty`、转换一律读 `src.coerce`，
 * ownership_checker 不再自己推类型。build 合成的节点（模式解构、临时）可能没有 `src`。
 */
export type BcExpr = BcExprNode & { readonly src?: CoreExpr };
type BcExprNode =
  | { readonly kind: "ident"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "self"; readonly span: SourceSpan }
  | { readonly kind: "literal"; readonly lit: "int" | "float" | "string" | "char" | "bool" | "null" | "other"; readonly span: SourceSpan }
  /** P-06 v2.2：插值字符串（0 槽退化为 static literal；≥1 槽且期望 str 时 isTempStr=true 产出 Temp_stmt） */
  | { readonly kind: "interp"; readonly slots: readonly BcExpr[]; readonly isTempStr: boolean; readonly span: SourceSpan }
  /**
   * `drop x` 脱糖为带 drop 标记的 own：E0221 依此与显式 own 区分。
   * `keep`：消费型模式的宿主语句（`ownHostStmt`）才有——本模式里 `own` 绑定拿走的选择路径；宿主其余部分在这里析构（core/04 §5.4，D133 设计卡 §10.6）
   */
  | { readonly kind: "own"; readonly inner: BcExpr; readonly drop?: boolean; readonly keep?: readonly (readonly BindSel[])[]; readonly span: SourceSpan }
  /**
   * P-28：显式顶层解引用 `*e`（core/02 §2.3、§3.5）。位置语义与 `e` 相同（根、冻结、来源都沿用 `e` 的），类型是 `e` 的内层 `T`
   * （取自节点的 `src` 类型）；`own *e` 是消费式拆盒。与 `unwrap` 一样对路径透明，但没有错误传播边。
   */
  | { readonly kind: "deref"; readonly inner: BcExpr; readonly span: SourceSpan }
  /**
   * 台账 D159（core/02 §4.3）：`is` 的模式带 `own` 绑定，却不在有作用域的位置（`||` 的操作数、`!` 下面、值位置、match 臂守卫……：
   * 只有 if / while / guard 语句条件的顶层或 && 链上的 `is` 才由 `isBindStmts` 产生绑定）。检查器报 E0211；`inner` 是被测值，照常按读取求值。`span` 是第一个 own 绑定。
   */
  | { readonly kind: "unscopedOwn"; readonly inner: BcExpr; readonly span: SourceSpan }
  | {
      readonly kind: "call"; readonly callee: BcExpr; readonly args: readonly BcArg[]; readonly span: SourceSpan; readonly implId?: string;
      /** S5d（台账 D11）：管道去糖后的调用，左端在实参表中的下标。只用于 next/00 §8.1 的 `mut` 合成（形参是 `mut` 时由检查器合成） */
      readonly pipeAt?: number;
    }
  | { readonly kind: "field"; readonly target: BcExpr; readonly name: string; readonly optional: boolean; readonly span: SourceSpan }
  | { readonly kind: "index"; readonly target: BcExpr; readonly index: BcExpr; readonly span: SourceSpan }
  /** `expr?`：T!E / T? 解包为 T（PropagateExpr） */
  | { readonly kind: "unwrap"; readonly inner: BcExpr; readonly span: SourceSpan; /** `x.await`：对来源、借用与所有权的影响与 `expr?` 一样透明，只多一个“挂起点”标记（跨 `.await` 存活的 guard 报 W0201） */ readonly await?: boolean }
  /** 栈闭包字面量 fn[...](...)：捕获表随节点携带（零捕获豁免在构造点判定） */
  | {
      readonly kind: "closure";
      readonly captures: readonly BcCapture[];
      readonly params: readonly BcParam[];
      readonly ret: CoreType | null;
      readonly body: readonly BcStmt[];
      readonly span: SourceSpan;
    }
  /** S3-Spin-3：内联编译期求值块 `const { ... }`（在隔离作用域内检查内部借用，不污染外层状态，空 Origin） */
  | {
      readonly kind: "const_block";
      readonly body: readonly BcStmt[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "seq"; readonly exprs: readonly BcExpr[]; readonly op?: string; readonly span: SourceSpan }
  /**
   * 结构 / 记录变体字面量。`fields` 按书写顺序（即求值顺序）；记录变体的 `typeName` 是枚举名。
   * S5e（退役临时措施 T2）：字段位型不再按名字查——擦除边读字段叶子上的 `coerce`，`fieldNames`、`variant` 删除。
   */
  | { readonly kind: "struct"; readonly typeName: string; readonly typeArgs?: readonly CoreType[]; readonly fields: readonly BcExpr[]; readonly span: SourceSpan }
  | { readonly kind: "alloc"; readonly typeName: string; readonly typeArgs?: readonly CoreType[]; readonly fields: readonly BcExpr[]; readonly span: SourceSpan }
  /** `new stack [n]T { fill: v }`（S2.1，next/07）：帧栈动态分配，类型为 []T 视图，Origin = {LocalFrame} */
  | {
      readonly kind: "stackalloc";
      readonly len: BcExpr;
      readonly fill: BcExpr;
      readonly elem: CoreType;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "branch";
      readonly cond: BcExpr;
      readonly arms: readonly (readonly BcStmt[])[];
      /** 真：还有一条保持进入时状态的落空路径 */
      readonly fallthrough: boolean;
      /** `catch` 降级的分支：成功路径的值就是 `cond` 的值（语句级临时值认领时连 `cond` 一并认领，D133 设计卡 §10.6） */
      readonly valueFromCond?: true;
      /** S3-Spin-2（设计卡 FC-4）：普通泛型 `@spin if` 各臂的所有权层临时精化界表（`arms[i]` 对应 `spinRefinements[i]`） */
      readonly spinRefinements?: readonly (Readonly<Record<string, readonly string[]>> | null)[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "loop";
      readonly cond: BcExpr | null;
      readonly body: readonly BcStmt[];
      readonly label: string | null;
      /** `for` 的宿主容器表达式（迭代冻结的锚点，core/02 §4.4）；while 为 null */
      readonly iter: BcExpr | null;
      /** P-23b v1.2：用户 `iter fn` 调用时的附加只读实参（全量参与冻结锁与 gc 读保护） */
      readonly iterArgs?: readonly BcExpr[];
      /** P-23b v1.2：用户 `iter fn` 对应的 FlowImpl 键（供 Tarjan 拓扑序与 YieldOrigin 查表） */
      readonly iterFlowKey?: string;
      /** P-23b v1.2：当前 `for` 是否调用用户 `iter fn`（区分内建容器 `for x in g.vec` 与用户借用 `iter fn` 整对象冻结） */
      readonly isUserIter?: boolean;
      /** P-23b v1.2 / P39-2：当前 `for` 是否消费式迭代（`own self` / `into_iterate`） */
      readonly iterConsuming?: boolean;
      readonly span: SourceSpan;
    }
  | {
      /** `left ?? return/break/continue`：失败边投递到目标，成功边还原现场 */
      readonly kind: "coalesce";
      readonly left: BcExpr;
      readonly form: "return" | "break" | "continue";
      readonly value: BcExpr | null;
      readonly label: string | null;
      readonly span: SourceSpan;
    }
  | {
      /** 数组构造（S2.1b-2 N1）：`[a, b, …]` 与 `[n]T { fill: v }` / `[n]T { a, b }` */
      readonly kind: "arrlit";
      readonly len: BcExpr | null;
      readonly elem: CoreType | null;
      readonly fill: BcExpr | null;
      readonly items: readonly BcExpr[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "opaque"; readonly path: readonly string[] | null; readonly span: SourceSpan };

export interface BcCapture {
  readonly name: string;
  /** 简写捕获命中顶层/导入静态时的声明身份键（与作用域表中的静态绑定名一致，避免按裸名查找） */
  readonly srcName?: string;
  readonly mode: "mut" | "own" | "copy" | null;
  readonly init: BcExpr | null;
  readonly span: SourceSpan;
}

/** 借用/消费绑定的选择路径：从宿主类型下钻到被绑定部分（core/02 §4.1、§4.3） */
export type BindSel =
  | { readonly kind: "whole" }
  | { readonly kind: "elem" }                                        // for 元素
  | { readonly kind: "index" }                                       // for 下标（for i, x 的 i）
  | { readonly kind: "variantIndex"; readonly variant: string; readonly index: number; readonly owner?: string }
  | { readonly kind: "variantField"; readonly variant: string; readonly field: string; readonly owner?: string }
  | { readonly kind: "tupleIndex"; readonly index: number }
  | { readonly kind: "some" } | { readonly kind: "ok" } | { readonly kind: "err" };

export type BcStmt =
  | {
      readonly kind: "bind";
      readonly name: string;
      readonly mutable: boolean;
      /** 模式上的 own（`val own x = ...`），与 init 里的 OwnExpr 一样是移交 */
      readonly consuming: boolean;
      /**
       * 借用绑定产生点标记（core/02 §4.3）："borrow" = 候选借用绑定
       * （载荷是否真借用由类型判定），"consume" = 消费型模式 / for own 元素。
       * 普通 val/var 为 null。
       */
      readonly borrow: "borrow" | "consume" | null;
      /** 台账 D156 / D158：这是 own 绑定“移出之前”的借用阶段（match 臂守卫 / && 右侧求值期间，core/02 §4.3）；只用于诊断文案 */
      readonly deferredOwn?: boolean;
      /** P-29 / Q1=B（core/02 §4.3）：同模式已有 own 绑定将宿主整体置 Moved；其余非 own 的 UniqueMove 兄弟分量统一报 E0201 */
      readonly hostConsumed?: true;
      /** D361（设计卡 FC-7）：val 解构 / guard is 绑定存活超出当前语句进入外层块，禁从 Temp_stmt 借用（E0207） */
      readonly outlivesStmt?: true;
      /** 借用绑定的宿主表达式（scrutinee / 容器）；普通绑定为 null */
      readonly host: BcExpr | null;
      /** 从宿主类型下钻到绑定类型的选择路径（普通绑定为 null） */
      readonly sel: readonly BindSel[] | null;
      readonly ty: CoreType | null;
      /** P39-2 / P-23b：`for` 元组/解构模式的元素核心类型（由 `borrowTy` 按 `sel.slice(1)` 投影子分量类型） */
      readonly itemTy?: CoreType | null;
      readonly init: BcExpr;
      /** S2.3-2 R3 方案 (a)：源 Core `ValStmt`/`VarStmt` 供 `ownership_checker` 经中立层 `classifyArenaGetRole` 统一判定 */
      readonly srcStmt?: CoreValStmt | CoreVarStmt;
      /**
       * 绑定值的 Core 类型来源（析构点计入 `DropEff` 用，D133）：build 直接知道类型时给出（向下转型、`for` 元素、`catch` 绑定），
       * `sel` 是从 `ty` 再往下选的路径；缺省时检查器按注解 / 初值到达类型 / 宿主类型加 `sel` 推出
       */
      readonly dropSrc?: { readonly ty: CoreTypeExpr | null; readonly sel: readonly BindSel[] };
      /** P-23b v1.2：用户 `iter fn` 产出元素绑定的 YieldOrigin 映射上下文 */
      readonly iterYield?: {
        readonly flowKey?: string;
        readonly recv: BcExpr | null;
        readonly args: readonly BcExpr[];
        readonly consuming: boolean;
        readonly paramNames: readonly string[];
      };
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "assign";
      readonly base: string;
      readonly fields: readonly string[];
      readonly indexed: boolean;
      readonly indexes: readonly BcExpr[];
      readonly op?: string;
      readonly value: BcExpr;
      /**
       * 位置调用前缀（PlaceCall，core/02 §3.5）：`a.p.get_mut()?.f[i] = v` 的写入落在 guard 临时根覆盖的位置上，不写 `a`。
       * `recv` 是调用的接收者（`a.p`，默认只读形式）；此时 `base` / `fields` 只描述接收者路径，`indexes` 只含调用之后的下标。
       */
      readonly placeCall?: {
        readonly recv: BcExpr;
        /** 第一个 PlaceCall 之后的有序路径段（如 `h.get_mut()?.s[0] = v` 的 `[field("s"), index]`），供位置可写性查视图字段（FC-6） */
        readonly afterPath: readonly ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[];
      };
      /**
       * 左值路径的有序段（第一个 PlaceCall 之前）：`fields` 是扁平的字段名（`a[i].g` 记成 `fields: ["g"]`、`indexed: true`），丢了段的次序；
       * “围栏外的位置”判定要逐段看前缀是不是引用（结构设计卡 §2.6 第 2 行条件 ③），所以另记一份有序路径
       */
      readonly path: readonly ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[];
      /** P-28：左值路径里出现前缀 `*`（`*p = v`、`*p.next = v`、`(*p).f = v`）：写穿 `heap` 盒 / guard，不是重绑绑定本身；`*` 在路径上透明，不进 fields / path */
      readonly deref?: boolean;
      readonly span: SourceSpan;
    }
  | { readonly kind: "return"; readonly value: BcExpr | null; readonly span: SourceSpan }
  | { readonly kind: "yield"; readonly value: BcExpr; readonly span: SourceSpan }
  | { readonly kind: "raise"; readonly value: BcExpr | null; readonly span: SourceSpan }
  | { readonly kind: "break"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "expr"; readonly expr: BcExpr; readonly produced?: true; readonly span: SourceSpan }
  | { readonly kind: "block"; readonly stmts: readonly BcStmt[]; readonly span: SourceSpan }
  /**
   * `rcheck(names) { body }` 运行期借用围栏（next/05 §5.1）：与 block 一样在当前栈上检查（围栏是词法块，next/00 §2.2 第 5 条）；
   * 单列一种语句是为了让所有权检查器看得见围栏边界（`names` 是清单里的根对象，围栏帧在结构设计卡 Batch 3 接入）
   */
  | { readonly kind: "fence"; readonly names: readonly string[]; readonly body: readonly BcStmt[]; readonly span: SourceSpan };

/** 值位置臂的产出表达式：末条 expr 语句；块形态臂（`{ … }`）递归取其块尾（S2.1 验收 B2）。 */
export function armTailExpr(stmts: readonly BcStmt[]): BcExpr | null {
  const last = stmts[stmts.length - 1];
  if (last === undefined) return null;
  if (last.kind === "expr") return last.expr;
  if (last.kind === "block") return armTailExpr(last.stmts);
  return null;
}

export interface BcParam {
  readonly name: string;
  readonly isSelf: boolean;
  readonly mode: ParamMode;
  readonly ty: CoreType | null;
  /** 形参的 Core 类型（`self` 取 impl 目标，trait 默认体取 `Self`）；析构点计入 `DropEff` 用（D133） */
  readonly srcTy?: CoreTypeExpr | null;
  readonly span: SourceSpan;
}

export interface BcFn {
  readonly name: string;
  readonly owner: string | null;
  /** impl 实体方法的 FlowImpl 键 `${implId}#${name}`；自由函数/trait 成员为 null（回退 owner.name/name） */
  readonly implKey: string | null;
  readonly isDrop: boolean;
  /** P-23b v1.2：当前函数是否为 `iter fn`（及其消费/二元标志） */
  readonly isIter?: boolean;
  readonly iterConsuming?: boolean;
  readonly iterBinary?: boolean;
  /** 带非空申明文字的 `@safe("…")`（next/05 §5.2）：消 W0201 逃逸警告；空串不消警，`@safe` 不豁免 E0202 / E0227 / E0335 */
  readonly safe?: boolean;
  readonly typeParams: readonly string[];
  readonly typeParamBounds?: Readonly<Record<string, readonly string[]>>;
  readonly params: readonly BcParam[];
  readonly ret: CoreType | null;
  readonly body: BcStmt;
  /** 源 Core 函数体：析构点事实按它的对象身份交给效果推导器（D133 设计卡 §10.2）；测试块等合成函数没有 */
  readonly srcBody?: CoreBlock;
  readonly span: SourceSpan;
}

/** impl 块内的关联类型绑定（用于具体实例化后 `<assoc:C.Item>` 的借用层归一，与 MethodSig 同构，仅限借用检查内部 IR） */
export interface AssocBindingInfo {
  readonly traitKey: string | null;
  readonly target: CoreType;
  readonly implTps: readonly string[];
  readonly assocName: string;
  readonly bound: CoreType;
}

/** 本模块构造期收集的类型别名与声明索引只读视图（纯只读元数据，供 ownership_checker 调用 toCoreType / expandSurfaceTypeAlias，消除 build.ts 模块级全局变量） */
export interface BcTypeEnv {
  readonly typeAliases: ReadonlyMap<string, CoreTypeAliasDecl>;
  readonly declIdx: DeclIndex | null;
}

export interface BcModule {
  readonly structs: ReadonlyMap<string, StructInfo>;
  /** enum / error 名 → 变体表（名、负载类型、record 字段名） */
  readonly enums: ReadonlyMap<string, EnumInfo>;
  readonly sigs: ReadonlyMap<string, FnSig>;
  /** 方法候选：`${bucket}.${member}` → 各 impl 提供的方法签名 */
  readonly methodSigs: ReadonlyMap<string, readonly MethodSig[]>;
  readonly operators?: ReadonlyMap<string, readonly MethodSig[]>;
  /** 自定义 drop：`owner bucket` → 提供 drop 的 impl 目标模式列表 */
  readonly userDrop: ReadonlyMap<string, readonly MethodSig[]>;
  /** 关联类型声明经 expandAssocTypeBounds 展开后的规范约束列表："${traitUniqueName}.${assocName}" → 约束名列表 */
  readonly assocBounds?: ReadonlyMap<string, readonly string[]>;
  /** impl 关联类型绑定表：`${bucket}.${assocName}` → 候选绑定（供具体投影 `<assoc:C.Item>` 按 next/01 §1.1 第 3 条归一） */
  readonly assocBindings?: ReadonlyMap<string, readonly AssocBindingInfo[]>;
  /** 顶层 static / @tls static 声明表：声明身份键 → 核心类型（由 ownership_checker 登记为只读、非拥有绑定，设计卡 FC-7） */
  readonly statics?: ReadonlyMap<string, CoreType | null>;
  /** 当前被检模块所属包的身份（透传自 CoreModuleFile.pkgId，供内部原语包边界判定） */
  readonly pkgId?: string;
  /** 当前被检模块的包级模块键（供无 resolver 单测限定仅查本模块签名，绝不跨模块回退裸名，设计卡 FC-9） */
  readonly headKey?: string;
  /** 目标指针字长（4 | 8，默认 8；透传自 declIdx.typeQueryContext.targetPtrBytes） */
  readonly targetPtrBytes?: 4 | 8;
  /** 本模块构造期收集的只读类型别名与声明索引视图（不改变 IR 语义结构） */
  readonly typeEnv?: BcTypeEnv;
  readonly fns: readonly BcFn[];
}

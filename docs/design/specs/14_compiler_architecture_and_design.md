# 模块十四：Spinning Jenny (`jennyc`) 编译器架构、模块设计与演进路线图
# (`Compiler Architecture, Modular Design & Evolution Roadmap`)

> **规范状态**：`v2.0-arch`（编译器工程蓝图与架构真值源）  
> **关联文档**：[`JENNY_FORMAL_SPEC_v2.0.md`](./JENNY_FORMAL_SPEC_v2.0.md) · [`00_index_and_overview.md`](./00_index_and_overview.md) · [`../../../compiler/README.md`](../../../compiler/README.md)  
> **设计使命**：构建一个**表驱动（Table-Driven）、表面语法与核心语义解耦（Surface/Core IR Split）、天然支持双平面契约验证（`.jni` $\leftrightarrow$ `.jn`）、且能在语法频繁演进时保持秒级同步与全仓自动迁移**的工业级 AI 原生编译器。

---

## 1. 背景诊断与四大核心架构诉求 (`Problem Statement & Architectural Pillars`)

### 1.1 现状诊断：为什么 `Phase C0`（声明级结构化 + 行级正则转译）必须升级？

在 `v0.1` 至 `v1.0-std` 早期阶段，为了以最快速度验证语言哲学并织造出 21 个子域、64 个模块、1,176 个标准库 API，现有 TypeScript 编译器（`compiler/src/flow/`）采用了 **“顶层声明结构化 + 函数体/表达式按行正则替换”** 的混合原型架构（`Phase C0`）：

| 模块 | 当前 `Phase C0` 原型实现方式 | 暴露出的结构性瓶颈 |
| :--- | :--- | :--- |
| **`blueprint.ts` & `parser.ts`** | `.jni` 与 `.jn` 分别维护两套按行切分逻辑；函数体仅保存为 `body_lines: string[]`，契约仅保存为 `requires: string[]`，**没有 `StmtNode` 与 `ExprNode` 语法树** | 1. `.jni` 与 `.jn` 语法解析逻辑重复，改一处语法需同步改两处；<br>2. 无法自然处理任意跨行嵌套表达式、复杂括号嵌套与块级作用域嵌套。 |
| **`checker.ts`** | 在 `body_lines: string[]` 字符串上通过正则扫描变量借用、移动与 `QF_LIA` 边界条件，缺少词法作用域符号表（`ScopeTree`）与子表达式类型推导（`Expr.resolvedType`） | 遇到链式调用或复合表达式时，正则难以精确获知中间子表达式的类型与所有权状态。 |
| **`codegen_expr.ts` & `codegen_c99.ts`** | `translateExpr` 依赖 14 步顺序正则替换将 Jenny 表达式字符串直接替换为 C99 字符串 | 1. 深度嵌套括号（如 `f(a, b | ((x >> 6) & 63))`）或链式调用顺序极易击穿正则；<br>2. 复杂正则易引发回溯性能悬崖；<br>3. 语法规则微调时，需在几十条正则中人工排查副作用。 |

---

### 1.2 面向高频语法演进的四大架构法则 (`Four Architectural Laws`)

作为一门与大语言模型联合演进（PL-LLM Co-Design）的语言，Jenny 的表面语法（关键字、运算符、契约简写、测试断言形式）会根据实证测得的 Token 压缩比（`TCR`）和模型一次通过率（`Pass@1`）持续迭代。为彻底解决“语法一改、全编译器瘫痪”的痛点，`jennyc` 确立以下四大架构法则：

1. **法则一：语法真值表驱动（`Spec-as-Code / Table-Driven Grammar`）**
   * 全语言的所有保留字、标点符号、12 级算符优先级与结合性、废除语法报错映射（`E0101`–`E0103`），**唯一集中定义在声明式语法规格表 `compiler/src/grammar/jenny_grammar.spec.ts` 中**。
   * 词法器（`Lexer`）、Pratt 表达式解析器（`PrattParser`）、AST 格式化打印器（`AstPrinter`）和形式化规范文档校验器（`spec-check`）全部读取同一张表。调整算符优先级或替换关键字只需修改 **1 行配置**。
2. **法则二：表面语法树（`Surface CST`）与核心语法树（`Core AST`）双层隔离**
   * 解析器产出的 `Surface CST` 紧接着通过一层极薄的 **去糖化器（`desugar.ts`）**，坍缩为仅有 **15 种核心表达式节点与 12 种核心语句节点** 的 **`Core AST`（`Jenny-Core HIR`）**。
   * **90% 的语法演进属于表面语法变化**（如管道 `a |> f(b)`、`x.as<T>()` vs `x as T`、`guard` 语法糖、单行测试 `a => b`）。只要去糖化为相同的 `Core AST`，后端的**双向类型检查器、所有权自动机、`QF_LIA` 边界证明器、C99 代码生成器 0 行代码需要修改**。
3. **法则三：`.jni` 与 `.jn` 统一解析 + `Parser <-> Printer` 双向可逆同构**
   * `.jni`（`jenny_decl` + `jenny_test`）与 `.jn` 共享同一个递归下降 + Pratt 解析器（彻底合并 `blueprint.ts` 与 `parser.ts` 的语法解析逻辑），将 `requires`、`ensures`、`invariant`、`jenny_test` 与函数体全部解析为同构的强类型 AST。
   * 配套由同一语法表驱动的 **`ast_printer.ts`**：当修改某条语法规则时，运行 `node compiler/src/jenny.ts migrate-syntax` 即可将全仓 89 个模块（178 个 `.jni`/`.jn` 源文件）**在 1 秒内从旧语法 AST 自动格式化重写为新语法源码**。
4. **法则四：TypeScript 判别联合类型 + `assertNever` 编译期穷尽锁**
   * 所有 `CoreExpr`、`CoreStmt`、`JennyType` 均采用严格的 TypeScript 判别联合类型（Discriminated Unions），并在所有 Pass 的 `switch (node.kind)` 尾部放置 `assertNever(node)`。一旦新增核心语义节点，TypeScript 编译器会在 0.1 秒内精确标出所有需要补充分支的编译 Pass。

---

## 2. 编译器端到端七层流水线总架构 (`7-Layer Pipeline Architecture`)

```mermaid
flowchart TB
    subgraph L0 ["Layer 0: 声明式语法真值源 (compiler/src/grammar/)"]
        GSpec["jenny_grammar.spec.ts\n• 42 保留字 & 禁用旧语法映射表 (E0101-E0103)\n• 12 级 Pratt 算符优先级/结合性/C99 映射表\n• ASI 自动分号插入词法规则表"]
    end

    subgraph L1 ["Layer 1: 统一词法与表面语法前端 (compiler/src/frontend/)"]
        Fence["fence_extractor.ts\n提取 .jni (jenny_decl / jenny_test) 与 .jn 代码段 + 行号偏移映射"]
        Lexer["lexer.ts\n表驱动分词器 + 源码行列 Span + §1.3 ASI 自动分号插入"]
        Parser["rd_parser.ts\n统一递归下降声明/语句解析 + 表驱动 Pratt 表达式解析 (.jni & .jn 共用)"]
        S_AST["surface_ast.ts\n保留表面语法糖的完整具体语法树 (Surface AST)"]
        Printer["ast_printer.ts\n双向可逆源码还原器 (支撑 decompile 与 jenny migrate-syntax 全仓语法自动迁移)"]
    end

    subgraph L2 ["Layer 2: 白盒元编程与去糖化层 (compiler/src/hir/)"]
        Spin["spin_expander.ts\n@spin fn / @spin dsl / @spin if 白盒展开 (.spun/ 落盘)"]
        Desugar["desugar.ts\n将管道 |>、单行断言 =>、契约守卫等坍缩为极简核心树"]
        C_AST["core_ast.ts (Jenny-Core HIR)\n仅 15 种 CoreExpr + 12 种 CoreStmt (对表面语法变化 100% 免疫)"]
    end

    subgraph L3 ["Layer 3: 双向类型系统与符号消解 (compiler/src/sema/)"]
        SymTab["symbol_table.ts\n跨模块 import 符号穿透、Struct/Enum/Trait/Fn 签名注册表与词法 Scope 树"]
        TypeChk["typecheck.ts\n双向类型推导与检查 (inferExpr / checkExpr) + §3.1 同符号无损拓宽格 + 为每个节点挂载 resolvedType"]
    end

    subgraph L4 ["Layer 4: AI 原生安全与形式化证明引擎 (compiler/src/verify/)"]
        OwnChk["ownership_checker.ts\n三态参数 (Borrow/Mut/Own) 与词法所有权四态自动机 (E0201-E0206)"]
        EffChk["effect_checker.ts\n11 维代数副作用推导、Tapestry 能力沙箱与 mask [...] 逃逸检查 (E0501-E0505, E0709-E0710)"]
        LockChk["deadlock_checker.ts\n四道防死锁静态公理检查 (.await 持锁 E0705 / TLS E0706 / 重入 E0707)"]
        LiskovChk["liskov_checker.ts\nTrait 实现与 SemVer 霍尔契约子类型验证 (E0506-E0508)"]
        BoundsPrv["bounds_prover.ts (Jenny-BoundsProver)\n基于 AST 的 QF_LIA 线性整数区间传播与反例生成 (E0711)"]
        CheatChk["anti_overfit_checker.ts\n零信任盲测字面量防过拟合静态审计 (E0905)"]
    end

    subgraph L5 ["Layer 5: 中端变换 Pass (compiler/src/mir/)"]
        Mono["monomorphize.ts\n<T: Trait> 泛型单态化与 dyn Trait 16B 胖指针 VTable 合成"]
        Raii["raii_weaver.ts\n词法作用域退出、return 与 ? 提前返回路径自动逆序织入 drop(own x)"]
        StateMach["state_machine.ts\niter fn 生成器与免 Pin async 延续体状态机降级"]
    end

    subgraph L6 ["Layer 6: 多目标代码生成与沙盒后端 (compiler/src/backend/)"]
        C99Gen["c99_codegen.ts\n纯 AST 后序遍历 C99 生成器 (零正则替换！)"]
        HdrGen["header_firewall.ts\n生成 .jenny-cache/c99/<mod>.h ABI 防火墙头文件"]
        HarnessGen["harness_codegen.ts\n从 CoreAST 测试树合成 @example 沙盒与 --fuzz v2 驱动"]
    end

    GSpec ==> Lexer & Parser & Printer
    Fence --> Lexer --> Parser --> S_AST
    S_AST <==>|"无损往返 / 语法自动迁移"| Printer
    S_AST --> Spin --> Desugar ==> C_AST
    C_AST --> SymTab --> TypeChk
    TypeChk --> OwnChk & EffChk & LockChk & LiskovChk & BoundsPrv & CheatChk
    OwnChk & EffChk & LockChk & LiskovChk & BoundsPrv & CheatChk --> Mono --> Raii --> StateMach
    StateMach --> C99Gen & HdrGen & HarnessGen
```

---

## 3. 核心目录结构与模块职责划分 (`Modular Directory Layout`)

升级后的 `compiler/src/` 采用职责高度正交的七大子包结构，彻底取代原有的大杂烩文件与字符串替换器：

```text
compiler/src/
├── jenny.ts                         # 统一 CLI 入口 (flow 编译器轨 + spindle 包管理轨)
├── grammar/                         # 【Layer 0】声明式语法真值源 (改语法只改这里)
│   ├── jenny_grammar.spec.ts        # 关键字表、12级算符优先级表、语法定界符、禁用旧语法表
│   └── spec_sync.ts                 # 校验/同步 JENNY_FORMAL_SPEC_v2.0.md 与语法表一致性
├── frontend/                        # 【Layer 1】统一词法、解析与源码还原前端
│   ├── span.ts                      # SourceSpan (file, startLine, startCol, endLine, endCol) 与诊断定位
│   ├── fence_extractor.ts           # 提取 .jni (jenny_decl / jenny_test) 代码块并保持真实物理行号
│   ├── lexer.ts                     # 表驱动 DFA 词法器 + §1.3 ASI 自动分号插入状态机
│   ├── surface_ast.ts               # Surface AST 节点类型定义 (含语法糖节点)
│   ├── rd_parser.ts                 # 统一递归下降 + 表驱动 Pratt 解析器 (同时解析 .jni 与 .jn)
│   └── ast_printer.ts               # 表驱动 AST -> Jenny 源码打印器 (支撑 decompile 与 migrate-syntax)
├── hir/                             # 【Layer 2】白盒元编程展开与核心树去糖化
│   ├── core_ast.ts                  # Jenny-Core HIR 强类型节点定义 (15 CoreExpr + 12 CoreStmt + JennyType)
│   ├── spin_expander.ts             # @spin dsl / @spin fn / @spin if 编译期 AST 展开与 .spun/ 落盘
│   └── desugar.ts                   # Surface AST -> Core AST 标准化去糖转换器
├── sema/                            # 【Layer 3】符号表与双向类型检查器
│   ├── symbol_table.ts              # 模块级导入导出消解、Struct/Enum/Trait/Fn 符号表与词法 Scope
│   └── typecheck.ts                 # 双向类型推导 (infer/check)、无损拓宽格与方法/字段绑定
├── verify/                          # 【Layer 4】AI 原生契约、所有权、并发与边界形式化验证器
│   ├── ownership_checker.ts         # 存储三态 x 参数三态矩阵与词法所有权自动机 (E0201-E0206)
│   ├── effect_checker.ts            # 11 维代数副作用、Tapestry 沙箱与 mask [...] 阻断检查 (E0501-E0710)
│   ├── deadlock_checker.ts          # 四道防死锁公理静态验证器 (E0705-E0708)
│   ├── liskov_checker.ts            # Trait 实现与 SemVer 里氏契约子类型验证器 (E0506-E0508)
│   ├── bounds_prover.ts             # 基于 AST 的 QF_LIA 线性整数边界证明器 (Jenny-BoundsProver, E0711)
│   └── anti_overfit_checker.ts      # 零信任盲测字面量防作弊审计器 (E0905)
├── mir/                             # 【Layer 5】中端 AST/MIR 变换 Pass
│   ├── monomorphize.ts              # 泛型函数/结构体单态化与 dyn Trait VTable 生成
│   ├── raii_weaver.ts               # 词法作用域确定性逆序 drop(own x) 自动织入 Pass
│   └── state_machine.ts             # iter fn 与 async 免 Pin 帧结构体降级 Pass
├── backend/                         # 【Layer 6】基于类型化 Core AST 的代码生成后端
│   ├── c99_types.ts                 # JennyType -> C99 类型与 Result/Option/Tuple/Slice 结构体映射
│   ├── c99_codegen.ts               # 纯 AST 访问者模式 C99 代码生成器 (彻底废除正则替换)
│   ├── header_firewall.ts           # .jenny-cache/c99/<mod>.h ABI 防火墙生成器
│   └── harness_codegen.ts           # 从 CoreTestAST 生成 C99 @example 与 --fuzz v2 沙盒驱动
└── spindle/                         # 【Layer 7】Spindle 白盒包管理器与工具链命令
    ├── cli.ts                       # audit, std-check, semver-check, lock, pack, decompile, context
    ├── audit_and_context.ts         # 供应链副作用审计与按需拓扑裁剪
    ├── semver_and_synth.ts          # 契约 SemVer 升级检查与接口合成
    ├── bindgen_and_pack.ts          # C 头文件绑定生成与 std.jnast 归档/反编译
    └── std_check.ts                 # 21 子域四阶段 CHECKLIST.md 自动对齐核验
```

---

## 4. 关键模块详细设计 (`Detailed Component Specifications`)

### 4.1 Layer 0：声明式语法真值表 (`compiler/src/grammar/jenny_grammar.spec.ts`)

为了让语法演进只需改一处配置，`jenny_grammar.spec.ts` 以强类型常量表定义全部词法与算符规则：

```ts
export interface OperatorSpec {
  readonly token: string;           // 表面算符字面量，如 "|>", "??", "&&", "+"
  readonly prec: number;            // 1..12 优先级（对应形式化规范 §1.4）
  readonly assoc: "left" | "right"; // 结合性
  readonly coreKind: CoreBinaryOp | "pipe" | "coalesce";
  readonly c99Op?: string;          // 对应的 C99 二元算符（特殊算符由 AST 节点专责生成）
}

export const OPERATOR_TABLE: readonly OperatorSpec[] = [
  { token: "|>", prec: 1,  assoc: "left",  coreKind: "pipe" },
  { token: "??", prec: 2,  assoc: "right", coreKind: "coalesce" },
  { token: "||", prec: 3,  assoc: "left",  coreKind: "LogicalOr",  c99Op: "||" },
  { token: "&&", prec: 4,  assoc: "left",  coreKind: "LogicalAnd", c99Op: "&&" },
  { token: "==", prec: 5,  assoc: "left",  coreKind: "Eq",         c99Op: "==" },
  { token: "!=", prec: 5,  assoc: "left",  coreKind: "Ne",         c99Op: "!=" },
  { token: "<",  prec: 5,  assoc: "left",  coreKind: "Lt",         c99Op: "<"  },
  { token: "<=", prec: 5,  assoc: "left",  coreKind: "Le",         c99Op: "<=" },
  { token: ">",  prec: 5,  assoc: "left",  coreKind: "Gt",         c99Op: ">"  },
  { token: ">=", prec: 5,  assoc: "left",  coreKind: "Ge",         c99Op: ">=" },
  { token: "|",  prec: 6,  assoc: "left",  coreKind: "BitOr",      c99Op: "|"  },
  { token: "^",  prec: 7,  assoc: "left",  coreKind: "BitXor",     c99Op: "^"  },
  { token: "&",  prec: 8,  assoc: "left",  coreKind: "BitAnd",     c99Op: "&"  },
  { token: "<<", prec: 9,  assoc: "left",  coreKind: "Shl",        c99Op: "<<" },
  { token: ">>", prec: 9,  assoc: "left",  coreKind: "Shr",        c99Op: ">>" },
  { token: "+",  prec: 10, assoc: "left",  coreKind: "Add",        c99Op: "+"  },
  { token: "-",  prec: 10, assoc: "left",  coreKind: "Sub",        c99Op: "-"  },
  { token: "*",  prec: 11, assoc: "left",  coreKind: "Mul",        c99Op: "*"  },
  { token: "/",  prec: 11, assoc: "left",  coreKind: "Div",        c99Op: "/"  },
  { token: "%",  prec: 11, assoc: "left",  coreKind: "Rem",        c99Op: "%"  },
];

export interface ForbiddenSyntaxSpec {
  readonly id: string;              // 如 "E0101_FORBIDDEN_REF_SYNTAX"
  readonly patternDesc: string;     // 如 "&T / &mut T / &self"
  readonly message: string;
  readonly rewriteHint: string;
}
```

---

### 4.2 Layer 1：词法分析器 (`lexer.ts`) 与统一递归下降 + Pratt 解析器 (`rd_parser.ts`)

1. **词法分析与 ASI 自动分号插入（`lexer.ts`）**：
   * 输入源码字符串与起始行偏移（支持从 `.jni` 的 ```` ```jenny_decl ```` 和 ```` ```jenny_test ```` 中提取代码段并保留原文件真实行号）；
   * 严格执行 [`JENNY_FORMAL_SPEC_v2.0.md`](./JENNY_FORMAL_SPEC_v2.0.md) §1.3 的 **自动分号插入（ASI）状态机**：当换行符 `\n` 前一个 Token 属于可终结表达式的集合（标识符、字面量、`return`、`break`、`continue`、`?`、`!`、`)`、`]`、`}`），且小括号 `()` / 中括号 `[]` 嵌套深度为 0 时，自动在 Token 流中注入虚拟的 `TokenKind.Semi`（`;`）。
2. **统一 `.jni` / `.jn` 解析器（`rd_parser.ts`）**：
   * **声明解析（Recursive Descent）**：统一解析 `module`、`import`、`pub error`、`pub enum`、`pub struct`（含字段默认值与 `invariant` 表达式树）、`pub trait`、`impl Trait for Type`、`impl Type` 与 `fn` 签名（含 `<T: Bound>`、三态参数模式 `borrow | mut | own | variadic`、`effects [...]`、`mask [...]`、`requires <Expr> [else <Expr>]`、`ensures <Expr>`）；
   * **语句解析（Statement Parser）**：将 `{ ... }` 函数体或 `test "..." { ... }` 块解析为结构化语句列表（不再保留任何 `body_lines: string[]` 原始文本行）；
   * **表驱动 Pratt 表达式解析（`parseExpr(minPrec: number)`）**：
     * **前缀（Nud）**：字面量、标识符、`prefix ! / - / ~ / * / ^ / *in(arena)`、括号/元组 `(e1, e2)`、数组/切片字面量 `[e1, e2]` / `[v; N]`、`if c { a } else { b }` 值表达式、`match e { ... }`、闭包 `fn(p) -> R => body`、`old(e)`；
     * **中缀与后缀（Led）**：查询 `OPERATOR_TABLE` 驱动二元运算，并统一处理后缀链式调用：`e.field`、`e.method(args)`、`e(args)`、`e[idx]`、`e.as<T>()`、`e as T`、`e?`、`e!`、`e is Pattern`、`e.await`。
     * 因为采用递归语法树，像 `self.buf.write_at(self.len + 1, b80 | ((cp >> 6) & 63))?` 或 `s.sub_str(cur, plen).eq_str(pat)` 这类任意深度的嵌套与链式调用，都会自然生成精确嵌套的 `CoreTryExpr -> CoreMethodCallExpr -> CoreBinaryExpr` 节点树！

---

### 4.3 Layer 2：`Core AST`（`Jenny-Core HIR`）节点设计与去糖化 (`core_ast.ts` & `desugar.ts`)

`Core AST` 是整个编译器中后端的**唯一契约接口**。无论表面语法未来如何变化，都由 `desugar.ts` 归一化为以下 **15 种 `CoreExpr`** 和 **12 种 `CoreStmt`**：

```ts
// ── 结构化类型表示 (取代字符串拼接类型判断) ──
export type JennyType =
  | { kind: "PrimType"; name: ScalarTypeName | "str" | "String" | "void" | "never" }
  | { kind: "StructType"; name: string; typeArgs: JennyType[] }
  | { kind: "EnumType"; name: string }
  | { kind: "ErrorType"; name: string }
  | { kind: "PtrType"; storage: "native" | "arena" | "gc"; arenaVar?: string; inner: JennyType }
  | { kind: "SliceType"; elem: JennyType }
  | { kind: "ArrayType"; len: number; elem: JennyType }
  | { kind: "TupleType"; elems: JennyType[] }
  | { kind: "OptionType"; inner: JennyType }
  | { kind: "ResultType"; ok: JennyType; err: JennyType }
  | { kind: "DynTraitType"; traitName: string }
  | { kind: "FnType"; storage: "stack" | "native" | "arena" | "gc"; arenaVar?: string; params: JennyType[]; ret: JennyType }
  | { kind: "TypeParam"; name: string; bounds: string[] };

export interface CoreCaptureItem {
  readonly mode: "borrow" | "mut" | "own" | "copy";
  readonly name: string;
  readonly initExpr?: CoreExpr; // 支持 [copy limit = self.limit] 字段捕获初始化器
}

// ── 15 种正交核心表达式节点 (CoreExpr) ──
export type CoreExpr =
  | { kind: "LitExpr"; litKind: "int" | "float" | "bool" | "char" | "str" | "none"; value: string | number | boolean; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "VarExpr"; name: string; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "UnaryExpr"; op: "Not" | "Neg" | "BitNot" | "Deref"; expr: CoreExpr; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "BinaryExpr"; op: CoreBinaryOp | "Coalesce"; lhs: CoreExpr; rhs: CoreExpr; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "FieldExpr"; receiver: CoreExpr; field: string; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "IndexExpr"; receiver: CoreExpr; index: CoreExpr; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "CallExpr"; callee: string; structOwner: string | null; receiver: CoreExpr | null; args: CoreCallArg[]; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "ClosureCallExpr"; closureVar: CoreExpr; args: CoreExpr[]; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "CastExpr"; expr: CoreExpr; targetType: JennyType; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "ConstructExpr"; constructKind: "struct" | "tuple" | "array" | "slice" | "some" | "enum_variant"; typeName?: string; variant?: string; allocMode?: "stack" | "native" | "arena" | "gc"; arenaVar?: string; fields: { name?: string; value: CoreExpr }[]; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "ClosureExpr"; storage: "stack" | "native" | "arena" | "gc"; arenaVar?: string; captures: CoreCaptureItem[]; params: { name: string; ty: JennyType }[]; retType: JennyType; body: CoreExpr | CoreStmt[]; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "IfExpr"; cond: CoreExpr; thenBranch: CoreExpr; elseBranch: CoreExpr; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "IsPatternExpr"; expr: CoreExpr; patternKind: "some" | "none" | "ok" | "err" | "enum_variant" | "dyn_struct"; targetName?: string; bindVar?: string; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "TryExpr"; expr: CoreExpr; mode: "propagate" | "unwrap"; span: SourceSpan; resolvedType?: JennyType }
  | { kind: "OldExpr"; expr: CoreExpr; span: SourceSpan; resolvedType?: JennyType };

// ── 12 种正交核心语句节点 (CoreStmt) ──
export type CoreStmt =
  | { kind: "VarDeclStmt"; mutable: boolean; name: string; explicitType: JennyType | null; init: CoreExpr; span: SourceSpan }
  | { kind: "TupleDestructStmt"; names: string[]; init: CoreExpr; span: SourceSpan }
  | { kind: "AssignStmt"; target: CoreExpr; op: "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "|=" | "&=" | "^="; value: CoreExpr; span: SourceSpan }
  | { kind: "IfStmt"; cond: CoreExpr; thenBody: CoreStmt[]; elseBody: CoreStmt[]; span: SourceSpan }
  | { kind: "GuardStmt"; cond: CoreExpr; elseBody: CoreStmt[]; span: SourceSpan }
  | { kind: "WhileStmt"; cond: CoreExpr; body: CoreStmt[]; span: SourceSpan }
  | { kind: "ForRangeStmt"; loopVar: string; start: CoreExpr; end: CoreExpr; inclusive: boolean; body: CoreStmt[]; span: SourceSpan }
  | { kind: "MatchStmt"; scrutinee: CoreExpr; arms: { pattern: CoreMatchPattern; body: CoreStmt[] }[]; span: SourceSpan }
  | { kind: "ReturnStmt"; value: CoreExpr | null; span: SourceSpan }
  | { kind: "RaiseStmt"; errExpr: CoreExpr; span: SourceSpan }
  | { kind: "MaskBlockStmt"; maskedEffects: string[]; body: CoreStmt[]; span: SourceSpan }
  | { kind: "ExprStmt"; expr: CoreExpr; span: SourceSpan };
```

**典型去糖化映射表（`desugar.ts`）**：
* **管道调用**：`x |> f(a, b)` $\xrightarrow{\text{desugar}}$ `CallExpr(f, args: [x, a, b])`；
* **双形态类型转换**：`x.as<i64>()` 与 `x as i64` $\xrightarrow{\text{desugar}}$ `CastExpr(x, PrimType("i64"))`；
* **单行测试断言**：`jenny_test` 中的 `f(1) => 2` $\xrightarrow{\text{desugar}}$ `TestDecl { body: [AssertStmt(BinaryExpr("Eq", CallExpr(f, [1]), LitExpr(2)))] }`；
* **单行错误断言**：`f(-1) => err(MyErr.Bad)` $\xrightarrow{\text{desugar}}$ `TestDecl { body: [AssertStmt(IsPatternExpr(CallExpr(f, [-1]), "err", "MyErr.Bad"))] }`；
* **简写 `guard` 抛出**：`guard x > 0 else MyErr.Bad` $\xrightarrow{\text{desugar}}$ `GuardStmt(x > 0, [RaiseStmt(MyErr.Bad)])`。

---

### 4.4 Layer 3 & Layer 4：基于 AST 的双向类型检查与验证引擎 (`sema/` & `verify/`)

当所有代码（含 `.jni` 中的 `requires`、`ensures`、`invariant`、`jenny_test` 以及 `.jn` 中的函数体）全部转化为 `CoreAST` 后：

1. **双向类型推导（`sema/typecheck.ts`）**：
   * 自顶向下维护词法作用域栈 `ScopeStack`（记录局部变量类型、可变性 `mutable`、存储形态 `*T` / `^T` / 栈值）；
   * 自底向上为每一个 `CoreExpr` 节点精确填入 `expr.resolvedType: JennyType`；
   * 在方法调用节点 `receiver.method(args)` 处，直接根据 `receiver.resolvedType`（如 `StructType("RawBuf")`、`PrimType("str")`、`DynTraitType("StorageEngine")`、`SliceType(i64)`）把调用解析为对应的静态目标（固有方法、内建原语分发表 `builtin_dispatch.json`、或 `dyn Trait` VTable 槽位），**彻底告别在 `codegen_expr.ts` 里靠变量名字典猜类型的历史**。
2. **AST 级验证器集群（`verify/`）与 MIR 自动织入（`mir/`）**：
   * **`ownership_checker.ts`**：在 `CoreStmt[]` 控制流图上运行五态自动机（`Alive` / `Borrowed(k)` / `FrozenByView(s)` / `MutBorrowed` / `Moved`）与反向活跃区间分析 $\text{Live}(s)$：
     1. **过程内视图与 Arena 源冻结（`E0202_VIEW_INVALIDATION` / `E0202_ARENA_INVALIDATION`）**：对局部视图变量或 `*in(arena) T` 指针 $s$，在其首次定义至最后一次读取区间 $\text{Live}(s)$ 内冻结所有根源变量 $v \in \text{Origin}(s)$（拦截容器扩容或 `arena.reset()` 导致的悬垂）；
     2. **返回视图与双轨 Arena 溯源（`E0207` / `E0209_LOCAL_ARENA_ESCAPE` / `E0209_ARENA_PTR_ESCAPE`）**：验证返回视图的 $\text{Origin}(e) \subseteq \text{Params}(f) \cup \{\texttt{Static}\}$；严禁隐式帧栈指针 `*in(local) T` 从函数返回、跨 `.await` 或在循环内无界分配；确保显式 `*in(arena) T` 严格受限于 `arena` 词法作用域；
     3. **AI 引导式非逃逸审计警告（`W0210_PREFER_LOCAL_ARENA`）**：不做黑盒隐式逃逸改写，对未逃逸、非循环、非跨 `.await` 的局部 `*T` 输出 `W0210_PREFER_LOCAL_ARENA` 提示 AI 显式优化为 `*in(local) T`（支持 `@allow(heap_box)` 显式抑制）；
     4. **跨堆所有权隔离（`E0208_MOVE_OUT_OF_SHARED_GC`）**：禁止通过 `own gc_obj.unique_field` 从共享托管对象 `^T` 中移出独占字段；
   * **`mir/raii_weaver.ts`**：
     1. 若函数内使用了 `*in(local) T`，在函数入口自动织入 `size_t __mark = jn_local_arena_save()`，并在所有 `return` 及 `?` 出口织入 `jn_local_arena_restore(__mark)`；
     2. 在词法基本块退出、`return` 及 `?` 错误传播边处，对所有存活的 `*T` 指针、满足 $\text{UniqueMove}$ 的栈值结构体（如 `RawBuf`、`Vec`、`StringBuf`、`HashMap`、`File`）按声明逆序（LIFO）自动织入 `drop(own self)`，对外部 `^T` 根句柄自动织入 `jn_gc_handle_release(h)`（维护全局句柄池 `JnGcHandlePool` 的 `root_rc`），并为每个含 `^T` 分配的类型合成 `JnGcTypeDesc { trace_fn, finalize_fn }` 供 Immix GC 执行零栈扫描精确追踪与跨堆级联终结；
   * **`bounds_prover.ts` (`Jenny-BoundsProver`)**：直接提取 `GuardStmt`、`IfStmt` 与 `requires` 的 `CoreExpr` 比较树（`BinaryExpr("Ge" | "Lt" | ...)`），维护变量线性区间约束库 $\Gamma$，验证所有 `IndexExpr` 与 `mask [Unsafe]` 块内的边界完备性（`E0711`）。

---

### 4.5 Layer 6：零正则的纯 AST C99 代码生成器 (`backend/c99_codegen.ts`)

在 `c99_codegen.ts` 中，每个 `CoreExpr` 的每个子节点都已经拥有了确定的 `resolvedType: JennyType`：
* 生成表达式只需一个纯粹的递归函数 `emitExpr(expr: CoreExpr): string`（约 180 行清晰的 `switch (expr.kind)` 分支）；
* 例如：
  * 当 `expr.kind === "BinaryExpr" && expr.op === "Eq"` 且 `expr.lhs.resolvedType` 为 `PrimType("str")` 时，直接输出 `jn_str_eq(${emitExpr(expr.lhs)}, ${emitExpr(expr.rhs)})`；
  * 当 `expr.kind === "CallExpr"` 且接收者是结构体值类型时，自动根据形参模式传 `&${emitExpr(receiver)}`；
  * 当 `expr.kind === "TryExpr"` 时，在语句层预先发射临时结果变量 `_try_N` 并生成错误传播与资源释放分支。
* **原本 922 行充满复杂正则表达式的 `codegen_expr.ts` 将被彻底退役清零！**

---

## 5. 当语法规则频繁修改时，编译器如何实现秒级同步？（三大实战剧本）

| 语法变更场景 | 开发者需要修改的文件 | 自动化同步机制 | 中后端改动量 |
| :--- | :--- | :--- | :---: |
| **场景 A：修改运算符优先级、符号或保留字**<br>*(例如调整 `??` 优先级，或将某个关键字改名)* | 仅修改 [`compiler/src/grammar/jenny_grammar.spec.ts`](../../../compiler/src/grammar/) 中对应的 **1 行表项** | 1. `lexer.ts` 与 `rd_parser.ts` 自动按新表解析；<br>2. 运行 `jenny migrate-syntax` 自动将全仓 89 个模块源码重写为新关键字/符号；<br>3. 运行 `jenny spec-sync` 同步更新规范文档表格。 | **0 行** |
| **场景 B：新增或修改表面语法糖**<br>*(例如修改类型转换写法、修改单行测试语法、新增 `unless` 守卫糖)* | 仅修改 `rd_parser.ts`（解析该表面语法）+ `desugar.ts`（映射为现有的 `CoreAST` 节点） | 由于落入相同的 `CoreAST` 节点，类型推导、借用检查、`QF_LIA` 证明器与 C99 生成器完全无感。 | **0 行** |
| **场景 C：新增全新的底层语义原语**<br>*(例如新增内联汇编或新控制流原语)* | 在 `core_ast.ts` 的 `CoreExpr` / `CoreStmt` 联合类型中新增 1 个 `kind` | TypeScript 的 `assertNever(node)` 会在编译期立即标出 `typecheck.ts`、`ast_printer.ts` 和 `c99_codegen.ts` 中需要添加 `case` 的精确行号，绝无遗漏。 | 编译器引导式精准补齐 |

---

## 6. 编译器正规化演进路线图 (`Phase C0` $\rightarrow$ `Phase C5`)

我们在已完成 **89 个真实模块（25 微基准 + 64 标准库模块，共 1,176 个 API、456 个契约示例、48,679 步 Fuzz 压测）** 的坚实底座上，按以下 **5 个渐进式工程阶段（`Phase C1` ~ `Phase C5`）** 完成编译器从“正则原型”到“自举工业级编译器”的蜕变。每完成一个 Phase，全仓 89 个模块必须 100% 零退化通过：

```mermaid
flowchart LR
    C0["🟡 Phase C0 (当前基线)\n声明级 AST + 行级正则转译\n(89 模块 / 1,176 API 已跑通)"]
    C1["🟢 Phase C1: 表驱动词法与统一 AST 前端\njenny_grammar.spec.ts + lexer.ts\n+ rd_parser.ts + ast_printer.ts"]
    C2["🟢 Phase C2: 去糖化 Core AST 与双向类型检查\ndesugar.ts + core_ast.ts\n+ symbol_table.ts + typecheck.ts"]
    C3["🟢 Phase C3: 纯 AST C99 后端与正则清零\nc99_codegen.ts + harness_codegen.ts\n(彻底删除 codegen_expr.ts 正则)"]
    C4["🟢 Phase C4: AST 级形式化验证与 MIR 变换\nverify/* 迁移至 CoreAST +\n自动 RAII drop 织入 + 泛型单态化"]
    C5["🏁 Phase C5: 编译器自举 (jennyc-self)\n用 Jenny 语言自身重写\nLayer 0 ~ Layer 6 核心编译器"]

    C0 ==> C1 ==> C2 ==> C3 ==> C4 ==> C5
```

### 各阶段里程碑拆解与准出红线 (`Gate Criteria`)

| 阶段 | 阶段代号与核心目标 | 具体交付模块 (`compiler/src/`) | 量化准出红线 (`Exit Gate`) |
| :---: | :--- | :--- | :--- |
| **`Phase C1`** | **表驱动词法、统一 Parser 与双向 Printer** | • `grammar/jenny_grammar.spec.ts` + `spec_sync.ts`<br>• `frontend/lexer.ts`（含 ASI 状态机与精确行列 `Span`）<br>• `frontend/surface_ast.ts` + `rd_parser.ts`（统一解析 `.jni` 与 `.jn` 的所有声明、契约、函数体与测试块为完整 AST）<br>• `frontend/ast_printer.ts`（支持 `jenny migrate-syntax`） | 1. 全仓 **89 / 89** 模块的 `.jni` 与 `.jn`（含全部 1,647 条契约与 456 个测试）100% 解析为完整 `SurfaceAST` 零报错；<br>2. `parse(print(ast)) === ast` 在全仓 89 模块上 100% 恒等（100% 无损语法树往返）。 |
| **`Phase C2`** | **`Core AST` 去糖化与双向类型检查器** | • `hir/core_ast.ts` + `hir/desugar.ts`<br>• `sema/symbol_table.ts` + `sema/typecheck.ts` | 全仓 89 模块的所有函数体、契约与测试表达式 100% 转化为 `CoreAST`，且每个 `CoreExpr` 节点 100% 获得确定的 `resolvedType: JennyType`。 |
| **`Phase C3`** | **纯 AST C99 代码生成后端（彻底废除正则替换）** | • `backend/c99_types.ts` + `backend/c99_codegen.ts`<br>• `backend/harness_codegen.ts`<br>• **彻底删除 `codegen_expr.ts` 中的正则替换流水线** | 全仓 **89 / 89** 模块通过新的纯 AST C99 后端编译，**456 / 456** 示例、**48,679 步 `--fuzz`** 与 **24 项 `--mutate` 故障注入** 100% 通过，编译耗时保持亚秒级。 |
| **`Phase C4`** | **AST 级形式化验证器与 MIR 自动变换 Pass** | • `verify/{ownership,effect,deadlock,liskov,bounds_prover}.ts` 全部基于 `CoreAST` 运行<br>• `mir/monomorphize.ts` + `mir/raii_weaver.ts` + `mir/state_machine.ts` | 1. 所有静态检查器彻底脱离 `body_lines` 字符串扫描；<br>2. 支持词法作用域退出时自动逆序织入 `drop(own x)` 与多类型实参 `<T>` 单态化。 |
| **`Phase C5`** | **`jennyc-self` 编译器自举与 WasmGC 后端** | • 基于已建成的 `std::{prim,core,mem,collections,str,io,fs,spin}`，用 Jenny 编写 `jennyc-self` | `jennyc-self` 成功编译全仓 89 模块及自身（Fixed-Point Self-Compilation），产出二进制逐字节一致。 |

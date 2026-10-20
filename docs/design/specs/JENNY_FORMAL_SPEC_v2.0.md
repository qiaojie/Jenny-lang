# 《Spinning Jenny (`Jenny`) 语言形式化规范参考手册 v2.0》
# (The Spinning Jenny Formal Language Specification — Edition 2.0)

> **规范性质**：规范性权威真值源（Normative Reference Specification, `v2.0-spec`）  
> **配套分卷**：设计背景与跨语言对比详见 [`00_index_and_overview.md`](./00_index_and_overview.md) 及 `01` ~ `13` 分卷  
> **约定记号**：文法采用 ISO/IEC 14977 扩展巴科斯范式（EBNF）；类型与副作用推导采用自然演绎法则 $\Gamma \vdash e : \tau \!\mid\! \varepsilon$；子类型与可转换关系记作 $\tau_1 <: \tau_2$。

---

## 1. 词法结构与双平面文件公理 (Lexical Structure & Dual-Plane File Axioms)

### 1.1 源文件编码与双平面模块同构公理 (Dual-Plane Module Isomorphism)
每个 Jenny 逻辑模块 $\mathcal{M}$ 由同目录下的两个 UTF-8 源文件正交构成：
$$\mathcal{M} = \langle \mathcal{B}_{\text{blueprint}}(\texttt{<mod>.jni}),\; \mathcal{I}_{\text{impl}}(\texttt{<mod>.jn}) \rangle$$

1. **蓝图文件 $\mathcal{B}_{\text{blueprint}}$（`.jni`）**：
   * 顶层为标准 CommonMark Markdown 文本（**严禁使用 `///` 文档注释符号**）；
   * 形式化代码划分为两个正交围栏块（向下兼容单一 ```` ```jenny ```` 块）：
     * **声明与契约区（```` ```jenny_decl ````）**：仅允许包含 `module`、`import`、`pub import`、`pub error`、`pub enum`、`pub struct`（含 `invariant` 与 `delegate`）、`pub trait`、`impl` 契约头，以及无函数体的 `pub fn` / `pkg fn` 签名（含 `effects`、`requires`、`ensures`）。
     * **验收与测试区（```` ```jenny_test ````）**：仅允许包含单行断言 `<expr> => <expected>`、错误断言 `<expr> => err(<ErrorVariant>)` 与多行有状态测试块 `test "<name>" { ... }`。
2. **实现文件 $\mathcal{I}_{\text{impl}}$（`.jn`）**：
   * 包含对 `.jni` 中所有非外部 `pub fn` / `pkg fn` 的具体函数体实现、模块内私有辅助函数（无可见性修饰符的 `fn`）、以及 `@spin` 编译期代码生成逻辑。
   * **模块私有函数隔离铁律**：无修饰符的私有函数 `fn` **仅允许出现在 `.jn` 中**，严禁出现在 `.jni` 的 `jenny_decl` 中。
3. **编译防火墙哈希不变量（ABI Firewall Hash Invariant）**：
   $$\text{ABI\_Hash}(\mathcal{M}) = \text{SHA256}_{16}\big(\text{CanonicalTokens}(\text{ExtractDecl}(\mathcal{B}_{\text{blueprint}}))\big)$$
   修改 `.jni` 的 Markdown 正文、修改 ```` ```jenny_test ```` 测试区、或修改 `.jn` 的实现体，均保证 $\text{ABI\_Hash}(\mathcal{M})$ 恒等不变，下游依赖模块**零重新编译**。
4. **零信任盲测剥离公理（Zero-Trust Blind-Test Stripping）**：
   向编码模型（Code Agent）提供生成上下文时，编译器必须执行映射 $\text{StripTest}(\mathcal{B}_{\text{blueprint}}) = \mathcal{B}_{\text{blueprint}} \setminus \texttt{jenny\_test}$，并通过静态字面量审计（`E0905_TEST_LITERAL_OVERFITTING`）拦截针对私有测试常量的硬编码分支。

### 1.2 保留关键字全集 (Reserved Keywords)
Jenny v2.0 共有 **42 个保留关键字**（严禁作为普通标识符）：

| 类别 | 关键字列表 |
| :--- | :--- |
| **模块与可见性** | `module`, `import`, `pub`, `pkg`, `as`, `c` |
| **类型与契约声明** | `struct`, `enum`, `error`, `trait`, `impl`, `type`, `delegate`, `dyn` |
| **函数与霍尔契约** | `fn`, `iter`, `effects`, `mask`, `requires`, `ensures`, `invariant`, `old`, `result` |
| **三态参数与绑定** | `val`, `var`, `mut`, `own`, `self`, `Self`, `in`, `move` |
| **控制流与错误处理** | `if`, `else`, `match`, `is`, `guard`, `for`, `while`, `return`, `raise`, `try`, `yield`, `break`, `continue`, `test` |
| **字面量与内建名** | `true`, `false`, `none`, `some`, `ok`, `err`, `void`, `never` |

> **v2.0 禁用语法（静态报错 `E0101`–`E0107`）**：严禁出现 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T`、`view struct`、`<'a>` 生命周期标注、`let`、`if let`、`loop`、`defer`、`? :` 三元运算符、`++`/`--`、以及 Rust 风格的 `Option<T>` / `Result<T, E>` 显式枚举名。

### 1.3 自动分号插入 (ASI) 形式化规则
源码中语句默认以换行符 `\n` 终结（单行多语句可用 `;` 分隔）。当且仅当满足以下任一条件时，换行符 `\n` **不触发**语句终结（作为多行续行处理）：
1. 当前行最后一个有效词法 Token 为二元中缀运算符（`+`, `-`, `*`, `/`, `%`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `&`, `|`, `^`, `<<`, `>>`）、管道符 `|>`、逗号 `,`、冒号 `:` 或箭头 `->` / `=>`；
2. 当前行处于未闭合的圆括号 `(...)`、方括号 `[...]` 或类型参数 `<...>` 内部；
3. 下一行第一个有效词法 Token 为成员访问点号 `.`、管道符 `|>`、或契约子句关键字（`effects`, `mask`, `requires`, `ensures`, `else`）。

### 1.4 运算符优先级与结合律全表 (Operator Precedence Table)
由高（Level 1）至低（Level 12）排列：

| 优先级 | 运算符类别 | 运算符符号 | 结合律 | 语义说明 |
| :---: | :--- | :--- | :---: | :--- |
| **1** | 后缀访问与传播 | `.` `()` `[]` `?` `.await` | 左结合 | 字段/方法调用、下标、错误/可空提前返回、异步挂起 |
| **2** | 一元前缀 | `!` `-` `~` `*` `^` `try` | 右结合 | 逻辑非、取负、按位取反、原生堆构造 `*T{}`、托管堆构造 `^T{}` |
| **3** | 乘除模 | `*` `/` `%` | 左结合 | 算术乘、除、取余（整数溢出 Debug 下默认 Trap） |
| **4** | 加减 | `+` `-` | 左结合 | 算术加、减、字符串/切片拼接 |
| **5** | 位移 | `<<` `>>` | 左结合 | 按位左移、算术/逻辑右移 |
| **6** | 按位与 | `&` | 左结合 | 仅用于整数按位与（**严禁作为一元取地址运算符**） |
| **7** | 按位异或 / 或 | `^` `\|` | 左结合 | 整数按位异或、按位或 |
| **8** | 区间构造 | `..` `..=` | 无结合 | 左闭右开区间 `a..b`、闭区间 `a..=b` |
| **9** | 比较与模式测试 | `==` `!=` `<` `<=` `>` `>=` `is` | 无结合 | 值相等/大小比较、**`x is Pattern` 代数解构与动态类型窄化** |
| **10** | 逻辑与 / 逻辑或 | `&&` `\|\|` | 左结合 | 短路逻辑与（支持左侧 `x is P(v)` 向右侧传递绑定 `v`）、短路逻辑或 |
| **11** | 空值合并与管道 | `??` `\|>` | 左结合 | 可空默认值 `opt ?? def`、数据流管道 `x \|> f(a, _)` |
| **12** | 赋值语句 | `=` `+=` `-=` `*=` `/=` `%=` | 无结合 | 赋值仅可作为独立语句（Statement），不可嵌套于值表达式内 |

---

## 2. 上下文无关形式文法 (Complete Context-Free Grammar in EBNF)

```ebnf
(* ==================== 2.1 模块与导入 (Modules & Imports) ==================== *)
ModuleFile      = [ ModuleDecl ] , { ImportDecl | TopLevelDecl | BlueprintTest } ;
ModuleDecl      = "module" , ModulePath ;
ModulePath      = Ident , { "::" , Ident } ;

ImportDecl      = [ "pub" ] , "import" , ModulePath , [ "::" , "{" , IdentList , "}" ]
                | "import" , "c" , StringLit , "as" , Ident ;
IdentList       = Ident , { "," , Ident } ;

TopLevelDecl    = ErrorDecl | EnumDecl | StructDecl | TraitDecl | ImplDecl
                | FnDecl | SpinDecl ;

(* ==================== 2.2 类型与契约声明 (Type & Contract Decls) ==================== *)
Visibility      = "pub" | "pkg" ;

ErrorDecl       = [ Visibility ] , "error" , Ident , "{" , ErrorVariant , { ("," | "\n") , ErrorVariant } , "}" ;
ErrorVariant    = Ident , [ "(" , TypeList , ")" ] ;

EnumDecl        = [ Visibility ] , "enum" , Ident , [ TypeParams ] , "{" , EnumVariant , { ("," | "\n") , EnumVariant } , "}" ;
EnumVariant     = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] ;

StructDecl      = [ AttributeList ] , [ Visibility ] , "struct" , Ident , [ TypeParams ] , "{" ,
                  { FieldDecl | InvariantClause | DelegateClause } , "}" ;
FieldDecl       = [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ] ;
InvariantClause = "invariant" , Expr ;
DelegateClause  = "delegate" , TypePath , "to" , "self" , "." , Ident ;

TraitDecl       = [ Visibility ] , "trait" , Ident , [ TypeParams ] , "{" ,
                  { AssocTypeDecl | TraitMethodDecl } , "}" ;
AssocTypeDecl   = "type" , Ident , [ ":" , TraitBounds ] ;
TraitMethodDecl = FnHeader , [ Block ] ;

ImplDecl        = "impl" , [ TypeParams ] , TypePath , [ "for" , TypeExpr ] , "{" ,
                  { DelegateClause | FnDecl } , "}" ;

(* ==================== 2.3 函数、副作用与霍尔契约 (Functions & Contracts) ==================== *)
FnDecl          = [ AttributeList ] , FnHeader , [ Block ] ;
FnHeader        = [ Visibility ] , [ "iter" ] , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] ,
                  [ EffectClause ] , [ MaskClause ] , { ContractClause } ;

ParamList       = Param , { "," , Param } , [ "," , VariadicParam ] | VariadicParam ;
Param           = [ ParamMode ] , [ "*" | "^" ] , "self"
                | [ ParamMode ] , Ident , ":" , TypeExpr , [ "=" , Expr ] ;
ParamMode       = "mut" | "own" ;
VariadicParam   = "..." , Ident , ":" , TypeExpr ;

ReturnSpec      = TypeExpr , [ "!" , ErrorSpec ] ;
ErrorSpec       = TypePath | "(" , TypePath , { "|" , TypePath } , ")" | "" (* 简写 T! 等价于 T ! AnyError *) ;

EffectClause    = "effects" , "[" , [ IdentList ] , "]" ;
MaskClause      = "mask" , "[" , IdentList , "]" ;
ContractClause  = "requires" , Expr , [ "else" , Expr ]
                | "ensures" , Expr ;

(* ==================== 2.4 类型表达式 (Type Expressions) ==================== *)
TypeParams      = "<" , TypeParam , { "," , TypeParam } , ">" ;
TypeParam       = Ident , [ ":" , TraitBounds ] ;
TraitBounds     = TypePath , { "+" , TypePath } ;

TypeExpr        = BaseType , [ "?" ] ;
BaseType        = ScalarType
                | "*" , [ "in" , "(" , Ident , ")" ] , BaseType      (* Native 唯一所有权堆 / Arena 分配 *)
                | [ "weak" ] , "^" , BaseType                         (* Immix 托管共享强引用 ^T 与 8B 代际弱引用 weak ^T *)
                | "[" , IntLit , "]" , TypeExpr                       (* 编译期定长栈内联值数组 [N]T *)
                | "[" , "]" , TypeExpr                                (* 16B 栈绑定非拥有借用切片 []T *)
                | [ "*" | "^" | "mut" ] , "dyn" , TypePath            (* 三态 16B 动态多态胖指针 *)
                | "(" , [ TypeExpr , { "," , TypeExpr } ] , ")"       (* 元组类型 *)
                | [ "*" | "^" ] , "fn" , "(" , [ TypeList ] , ")" , "->" , ReturnSpec
                | TypePath , [ "." , Ident ] ;                        (* 具名类型或关联类型投影 T.Item *)

ScalarType      = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char" | "literal" | "str" | "String" | "void" | "never" ;

(* ==================== 2.5 语句与控制流 (Statements & Control Flow) ==================== *)
Block           = "{" , { Stmt } , "}" ;
Stmt            = ValStmt | VarStmt | AssignStmt | GuardStmt
                | ForStmt | WhileStmt | ReturnStmt | RaiseStmt | YieldStmt
                | BreakStmt | ContinueStmt | ExprStmt ;

ValStmt         = "val" , Pattern , [ ":" , TypeExpr ] , "=" , Expr ;
VarStmt         = "var" , Ident , [ ":" , TypeExpr ] , "=" , Expr ;
AssignStmt      = LValue , ( "=" | "+=" | "-=" | "*=" | "/=" | "%=" ) , Expr ;
GuardStmt       = "guard" , Expr , "else" , Block ;                   (* else 块必须以 return/raise/break/continue 终结 *)
ForStmt         = [ Label ] , "for" , Ident , [ "," , Ident ] , "in" , Expr , Block ;
WhileStmt       = [ Label ] , "while" , Expr , Block ;
ReturnStmt      = "return" , [ Expr ] ;
RaiseStmt       = "raise" , Expr ;
YieldStmt       = "yield" , Expr ;
BreakStmt       = "break" , [ ":" , Ident ] ;
ContinueStmt    = "continue" , [ ":" , Ident ] ;

(* ==================== 2.6 表达式、模式与闭包 (Expressions, Patterns & Closures) ==================== *)
Expr            = PipeExpr ;
PipeExpr        = NullCoalesceExpr , { "|>" , CallExpr } ;
NullCoalesceExpr= LogicOrExpr , { "??" , LogicOrExpr } ;
LogicOrExpr     = LogicAndExpr , { "||" , LogicAndExpr } ;
LogicAndExpr    = CompareExpr , { "&&" , CompareExpr } ;
CompareExpr     = RangeExpr , [ ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) , RangeExpr
                              | "is" , Pattern ] ;
RangeExpr       = BitOrExpr , [ ( ".." | "..=" ) , BitOrExpr ] ;
PrimaryExpr     = Literal | Ident | "self" | "result"
                | "old" , "(" , Expr , ")"
                | IfExpr | MatchExpr | ClosureExpr | StructInitExpr | SpinExpr
                | "(" , Expr , { "," , Expr } , ")" ;

IfExpr          = "if" , Expr , Block , [ "else" , ( IfExpr | Block ) ] ;
MatchExpr       = "match" , Expr , "{" , MatchArm , { MatchArm } , "}" ;
MatchArm        = Pattern , [ "if" , Expr ] , "=>" , ( Expr | Block ) ;

ClosureExpr     = [ "*" , [ "in" , "(" , ( "local" | Ident ) , ")" ] | "^" ] ,
                  "fn" , [ "[" , CaptureItem , { "," , CaptureItem } , "]" ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] ,
                  ( "=>" , Expr | Block ) ;
CaptureItem     = [ "mut" | "own" | "copy" ] , Ident , [ "=" , Expr ] ;

Pattern         = "_" | Literal | Ident
                | TypePath , [ "(" , PatternList , ")" | "{" , FieldPatternList , "}" ]
                | "some" , "(" , Pattern , ")" | "none"
                | "ok" , "(" , Pattern , ")"   | "err" , "(" , Pattern , ")" ;

(* ==================== 2.7 @spin 元编程与 .jni 验收测试 (Metaprogramming & Tests) ==================== *)
SpinDecl        = "@spin" , "fn" , Ident , "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block
                | "@spin" , "dsl" , Ident , "{" , { DslRule } , "}" ;
SpinExpr        = "@spin" , "if" , Expr , Block , [ "else" , Block ]
                | "@spin" , "expr" , Block ;

BlueprintTest   = Expr , "=>" , ( "err" , "(" , TypePath , ")" | Expr )
                | "test" , StringLit , Block ;
```

---

## 3. 类型系统、无损拓宽与子类型公理 (Type System, Widening & Subtyping $\tau_1 <: \tau_2$)

### 3.1 基础标量与同符号无损拓宽格 (Lossless Widening Lattice $\prec_{\text{widen}}$)
编译器自动放行 **100% 零精度损失的同符号拓宽转换**，严禁隐式窄化或跨符号隐式转换：

$$\begin{aligned}
\texttt{i8} &\prec_{\text{widen}} \texttt{i16} \prec_{\text{widen}} \texttt{i32} \prec_{\text{widen}} \texttt{i64} \prec_{\text{widen}} \texttt{i128} \\
\texttt{u8} &\prec_{\text{widen}} \texttt{u16} \prec_{\text{widen}} \texttt{u32} \prec_{\text{widen}} \texttt{u64} \prec_{\text{widen}} \texttt{u128} \\
\texttt{f16} &\prec_{\text{widen}} \texttt{f32} \prec_{\text{widen}} \texttt{f64}
\end{aligned}$$

* **窄化与跨符号转换公理**：任何 $\tau_1 \not\prec_{\text{widen}} \tau_2$ 的数值转换（如 `i64 -> u8`、`u64 -> i64`、`f64 -> i64`）必须调用 `std::prim::cast` 中的显式契约函数（`try_i64_to_u8`、`sat_i64_to_u8`、`trunc_i64_to_u8`），严禁使用 C 风格 `(u8)x` 或 Rust 风格截断 `x as u8`（触发 `E0103_FORBIDDEN_RUST_CAST_AS`）。

### 3.2 四级连续序列正交体系与借用投影 (Sequence Hierarchy)

| 序列类型 | 物理表示与字节大小 (64-bit) | 所有权与可变性特征 | 自动借用退化规则 ($\tau <: \texttt{[]T}$) |
| :--- | :--- | :--- | :--- |
| **`[N]T`** | `N * sizeof(T)`（栈或结构体内联） | 编译期定长純值类型，零堆分配 | 传参给 `xs: []T` 时零拷贝退化为 `{ &arr[0], N }` |
| **`[]T`** | `16 Bytes` (`{ ptr: *T, len: usize }`) | **二等公民栈绑定非拥有视图** | 自身即为借用切片视图 |
| **`Array<T>`** | `16 Bytes` (`{ ptr: *T, len: usize }`) | 运行期定长分配（分配后 `len` 不可变） | 传参给 `xs: []T` 时零拷贝退化为 `[]T` |
| **`Vec<T>`** | `24 Bytes` (`{ ptr: *T, len: usize, cap: usize }`) | 动态倍增扩容容器 | 传参给 `xs: []T` 时零拷贝截取 `[0..len]` 退化为 `[]T` |

### 3.3 形式化子类型与隐式提升推导法则 (Subtyping & Coercion Rules)

1. **可空提升法则 ($\text{T-OptLift}$)**：任意非空类型 $\tau$ 是其可空类型 $\tau?$ 的子类型：
   $$\frac{\Gamma \vdash e : \tau}{\Gamma \vdash e : \tau?} \quad (\tau <: \tau?)$$
2. **错误格向上擦除法则 ($\text{T-ErrUp}$)**：任意 `pub error` 声明的具体错误类型 $E_i$ 满足：
   $$E_i <: (E_1 \mid \dots \mid E_k) <: (E_1 \mid \dots \mid \text{AnyError}) <: \text{AnyError}$$
   由于所有错误值共享同构的 16 字节 `[error_id: u64, payload: u64]` 物理表示，后缀 `?` 在上述错误格上的向上传播为 **零机器指令（Zero-Instruction No-op）**。
3. **显式名义 Trait 盖章与单所有者多态向上擦除 ($\text{T-DynUp}$)**：
   * **拒绝隐式鸭子类型（No Structural Duck Typing）**：类型 $T$ 成为 `Trait` $I$ 的子类型，当且仅当存在显式声明 `impl I for T`（若 $T$ 已有同名同签名方法，允许书写零样板空块盖章 `impl I for T {}`）。
   * **调用处隐式零装箱擦除**：当存在 `impl I for T` 时，栈值 $T$ 与原生独占指针 $*T$ 在传参给 `elem: dyn I` 时自动隐式擦除为 16 字节栈借用胖指针 `{ data_ptr, &VTable_I_for_T }`，**100% 零堆分配（Zero-Boxing）**（注：托管共享对象 $\hat{}T$ 因禁止创建栈借用视图 `dyn I`，统一使用托管多态句柄 $\hat{}\texttt{dyn } I$）：
     $$\frac{\Gamma \vdash \texttt{impl } I \texttt{ for } T \quad \Gamma \vdash v : T \lor *T}{\Gamma \vdash v \hookrightarrow \texttt{dyn } I : \{ \text{addr}(v), \text{vtable}_{I,T} \}}$$
4. **安全动态向下窄化法则 ($\text{T-DynDown}$)**：
   对 `elem: dyn I`（或 `val: Any`）执行 `if elem is ConcreteType(x) { S }` 时，编译器生成比较指令 `elem.vtable->type_id == TYPE_ID(ConcreteType)`；在真分支 $S$ 的类型环境 $\Gamma'$ 中，$x$ 自动绑定为 `ConcreteType` 的只读借用视图：
   $$\frac{\Gamma \vdash e : \texttt{dyn } I \quad \Gamma \vdash \texttt{impl } I \texttt{ for } T}{\Gamma,\; x : T \vdash S_{\text{then}} \text{ under guard } (e.\text{vtable}.\text{type\_id} == \text{Hash64}(T))}$$
5. **字符串三态零成本子类型格 ($\text{T-StrSub}$) 与动态库字面量驻留重定位**：
   $$\texttt{literal} \;<:\; \texttt{String} \;<:\; \texttt{str}$$
   * `literal`（全局字面量池唯一驻留字面量，`tag = 0b00`）与 16 字节四态 `String` 的 `literal_mode` (`0b00`)、以及 `str { ptr, len }` 二进制位模式 100% 同构，`literal -> String` 与 `literal -> str` 均为 **0 机器指令转换**；
   * **默认纯静态无锁 + 动态池运行期显式开启 + `Jenny-Dylib` 加载期重定位**：默认仅启用编译期 `.rodata` 静态字面量池（100% 只读无锁，无需任何多线程同步开销）；反向提升通过调用 **`s.get_literal() -> literal?`**（只读探测，不存在返回 `null`，0 分配）或 **`s.create_literal() -> literal ! StrError`**（需先显式调用 `literal::enable_dynamic_pool()` 开启运行期动态池，否则未命中静态池时直接报错 `StrError.DynamicLiteralPoolDisabled` / `panic`）完成；当模块编译为可热卸载原生动态库（`Jenny-Dylib`）时，其内部字面量槽表 `__jn_dylib_lit_table` 在 `dylib::load` 阶段由 `jenny_rt.dll` 统一驻留并原地重定位至主程序/`jenny_rt` 的常驻字面量池（`JnProcessLiteralPool`），确保跨 DLL 的 `lit1 == lit2` 恒为单条指针比较指令且 DLL 卸载 `.rodata` 时宿主侧 100% 零悬垂；而外部异构 C FFI 裸指针 `*u8` 转为 `String` / `literal` 时强制深拷贝字节（严禁生成指向外部 DLL `.rodata` 的 `0b00` 态），且 `CStr.from_ptr_checked(p: *u8, ...)` 赋予局部临时溯源 $\text{Origin} = \{\texttt{Temp}_{\text{ffi}}\} \subseteq \text{Locals}(f)$（禁止跨函数返回逃逸 `E0207`）。

### 3.4 编译器内建内存五态合成特征 (Intrinsic Memory Traits)
编译器对每个类型 $\tau$ 自动递归推导以下五个正交或完备划分的内建特征（无需手写 `#[derive]`）：
1. $\text{TrivialCopy}(\tau)$ $\iff$ $\tau$ 为基础标量、全局字面量 `literal`、8 字节代际弱引用 **`weak ^U`**（`{ handle_idx: u32, gen: u32 }`）、二等视图（`str`、`[]T`、`dyn Trait`），或所有字段均满足 $\text{TrivialCopy}$ 且未定义自定义 `fn drop(own self)`（按位拷贝，零析构开销，无需 `trace_fn` 扫描；注：`weak ^U` 索引当前 `JnGcHeapDomain` 句柄池，故与 `^U` 一样属于 `!Send` 域绑定类型）；
2. $\text{SharedValue}(\tau)$ $\iff$ $\tau \in \{\texttt{String}, \texttt{Shared<U, M>}, \texttt{WeakShared<U, M>}, \hat{}U\}$，或 $\tau$ 未定义自定义 `drop`、不含 $\text{UniqueMove}$ 字段且至少含有一个 $\text{SharedValue}$ 字段：
   * **共享值赋值与传参语义**：允许无 `own` 直接赋值 `val y = x`（编译器自动织入轻量引用计数递增：`jn_str_retain`、`jn_shared_retain` 或 `jn_gc_retain_root`，**绝不触发 `E0211_IMPLICIT_MOVE_FORBIDDEN`**）；若显式书写 `own x`，则执行 **0 引用计数波动的零成本所有权移交**（原变量置为 `Moved`）；默认只读借用传参 `foo(x)` 为 **0 引用计数波动**；
   * **跨线程四态同步共享句柄（`Shared<U, M = ReadOnly>`）**：由满足 $\neg\text{ContainsManaged}(U)$ 的独占指针通过 `Shared.new(own box_ptr)`（默认 `ReadOnly`）、`Shared.new_rw(own box_ptr)`（`RwLock`）、`Shared.new_mutex(own box_ptr)`（`Mutex`）或 `Shared.new_atomic(val)`（`Atomic`）单次紧凑分配于原生堆 `[strong_rc: u32 | weak_rc: u32 | sync_word | payload: U]`（100% 脱离 Immix GC，满足 $\text{Send}(\texttt{Shared<U, M>}) \land \text{Sync}(\texttt{Shared<U, M>})$；`Shared<U, ReadOnly>` 点号 `.` 仅透传 $U$ 的只读字段与只读 `self` 方法，含内嵌 `Atomic<F>`/`RwLock<F>`/`Mutex<F>` 同步字段）；
   * **跨线程/跨通道发布序公理（Retain-Before-Publish Invariant）**：当将满足 $\text{SharedValue}(\tau) \land \text{Send}(\tau)$ 的值（如 `String` 或 `Shared<U, M>`）按拷贝方式跨线程或向并发通道发布时，发送方必须**先在本地持有活跃所有权期间完成 `jn_str_retain` / `jn_shared_retain`（`rc++`），随后以 `release` 语义将描述符整份写入通道**（或通过 `own` 零 RC 整份移交），接收方以 `acquire` 语义读取，严禁“先发布指针、对端取出后再补 `rc++`”；
3. $\text{UniqueMove}(\tau)$ $\iff$ $\tau = *U$，或 $\tau$ 定义了自定义 `fn drop(own self)`，或 $\tau$ 内部含有 $\text{UniqueMove}$ 字段（严格唯一所有权，无 `own` 隐式拷贝静态触发 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；
4. $\text{NeedsDrop}(\tau) \iff \text{SharedValue}(\tau) \lor \text{UniqueMove}(\tau)$：凡满足 $\text{NeedsDrop}(\tau)$ 的局部绑定、结构体字段、容器元素或 Arena 分配对象，在离开作用域、被覆写或容器销毁时均由编译器 `raii_weaver` 自动织入确定性释放（`jn_str_release` / 直接词法栈根 `jn_gc_handle_release` / `__T_destroy`；注：任何结构体字段 `^A`、`*B`、`*in(arena) B` 与容器 `Vec<^U>`、`HashMap<K, ^U>` 内部持有的 `^U` 统一存储零 `root_rc` 的 8B 裸指针并推进 2-bit `HEAP_STATE`：`HEAP_NONE (0) -> HEAP_UNIQUE (1) -> HEAP_SHARED (2)`；当父节点或容器销毁/覆写时，处于 `HEAP_UNIQUE` 且 `root_rc == 0` 的单父子节点当场 $O(1)$ 确定性级联释放，仅 `HEAP_SHARED` 多父/成环节点留待 Immix GC 批量回收）；
5. $\text{GcTrace}(\tau)$ $\iff$ $\tau = \hat{}U$，或 $\tau$ 内部（含穿透 `*B`、`*in(arena) B`、`Vec<^U>`、`HashMap<K, ^U>`）含有 $\text{GcTrace}$ 字段（注：纯弱引用 `weak ^U` 及仅含 `weak ^U` 的容器如 `Vec<weak ^U>` 满足 $\neg\text{GcTrace}(\tau)$，**无需登记复合根亦无需扫描**）：触发编译期生成跨堆穿透追踪函数 `trace_fn`（其中 `*B` 与嵌套容器通过 `jn_gc_mark_stack_push_custom` 压入显式堆工作栈 `MarkStack` 以保证 $O(1)$ C 栈深度）与写屏障，并在四类词法复合宿主（同步调用栈局部复合变量、`<Fn>_Frame` 异步协程帧、`BumpArena.gc_trace_head` 区域分配器、`@tls static` 堆域级静态复合变量）中自动挂接双向链表节点 `JnGcCompositeRoot { var_addr, trace_fn, prev, next }` 至当前 `JnGcHeapDomain` 的 `composite_roots`，彻底破除 `^A <-> *B` 与 `^A <-> Vec<^A>` 跨堆环死锁；同时所有满足 $\text{GcTrace}(\tau)$ 或包含 `weak ^U` 的类型（统称 $\text{ContainsManaged}(\tau)$）一律推导为 `!Send` 且 `!Sync`，严禁跨线程发送或声明为无 `@tls` 的全局 `static`（全局 `static` 强制仅允许常量或 `Shared<T, Mode>`，违者报 `E0704`；注：`String` 的堆块位于原生 RC 堆而非 Immix 可移动块，故 $\neg\text{GcTrace}(\texttt{String})$）。

---

## 4. 三态所有权、借用与词法区域演算 (Tri-Modal Ownership & Region Calculus)

### 4.1 存储三态 $\times$ 参数三态正交矩阵与显式存储类型铁律 (`E0216`)
Jenny 废除引用类型构造器 `&T`，将**物理存储位置（`T` vs `*T` vs `^T`）**与**函数调用传递权限（默认只读 / `mut` / `own`）**完全正交解耦：

| 参数传递模式 \ 物理存储类型 | **栈内联值与视图 (`T`)** | **原生独占堆 (`*T` / `*in(a) T`)** | **托管共享堆 (`^T`)** |
| :--- | :--- | :--- | :--- |
| **1. 默认只读借用**<br>(`x: T` / `x: *T` / `x: ^T` 或 `self` / `*self` / `^self`) | $\le 16\text{B}$ 纯值传寄存器；$> 16\text{B}$ 栈结构体/`String` 自动传栈槽只读地址 `const T*`（`0` RC 开销）；**函数内禁止修改字段**（违者报 `E0106`） | 传递 8B 堆块地址 `const T*` 只读访问（兼容 `*in(local) T` 与 `*in(arena) T`），**不转移所有权、不 `free`**，调用后原 `*T` 保持 `Alive` | 三级传参 ABI（无 `AllocGC` 直接调用传 8B `const T*`，含 `AllocGC` 直接调用或间接函数指针/`dyn Trait`/热更新边界传 4B `JnGcHandle`），`0` 引用计数/屏障开销，调用后原 `^T` 保持 `Alive` |
| **2. 独占原地修改**<br>(`mut x: T` / `mut x: *T` / `mut x: ^T` 或 `mut self` / `mut *self` / `mut ^self`) | 自动传入栈变量可变地址 `T*`（原地修改栈变量，无需装箱为 `*T`）；调用处必须显式写 `f(mut v)`（并发借用冲突报 `E0202`） | 传入可变指针原地修改堆对象字段或重指向新堆块（兼容 Arena 指针字段修改），**不夺走所有权** | 与只读模式共享同一套三级 ABI（无 `AllocGC` 直接调用传 8B `T*`，含 `AllocGC` 或间接调用传 4B `JnGcHandle`，`0` RC 开销），原地修改字段触发 Immix 写屏障（跨安全点严禁驻留裸槽位地址） |
| **3. 所有权转移**<br>(`own x: T` / `own x: *T` / `own x: ^T` 或 `own self` / `own *self` / `own ^self`) | 按值搬移 `sizeof(T)` 字节并消费（退出时仅析构内部字段，不 `free` 外壳） | **仅传 8B 地址（0 内存拷贝）正式移交唯一所有权**（退出时析构字段并调用 `jn_free_box` 释放堆块；禁止传入 Arena 指针 `E0209`） | 零 RC 增减移交根句柄绑定（原变量置为 `Moved`） |

* **显式参数存储类型与零跨存储域擦除公理（`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`）**：
  1. **严禁跨存储域隐式脱壳传参**：函数形参声明为 `T`、`*T` 还是 `^T`（以及方法接收者声明为 `self`、`*self` 还是 `^self`），调用方实参必须严格匹配对应存储域（仅 `*in(local) T` 与 `*in(arena) T` 可作为原生线性指针传给非消费借用形参 `x: *T` / `mut x: *T`）；**严禁将 `*T` 或 `^T` 隐式脱壳擦除传给 `: T` 形参**（违者静态报错 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**），确保任意多层调用链中的每一层函数仅凭自身 `.jni` 签名即可 $O(1)$ 静态获知实参存储拓扑（零 $3^N$ 隐式模板膨胀、100% 死守 `.jni` 编译防火墙）。
  2. **严禁借用 `^T` 内部子字段脱壳传给外部函数，但允许直接调用内嵌容器原地方法**：对托管对象 `gc_obj: ^T` 的内部字段 `gc_obj.field` 传给值形参 `x: Field` 时，仅当 `Field` 满足 `TrivialCopy` 或 `SharedValue`（如标量、`String`、`^U`）时合法（语义为先按值拷贝到当前栈帧/寄存器再传参，与 `gc_obj` 物理脱钩）；**静态禁止对 `^T` 的内部字段发起 `mut gc_obj.field` 可变借用传给通用外部函数或将内部 `UniqueMove` 字段移出/借出为跨语句绑定**（违者同样报 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**）；但**直接对 `^T` 内嵌标准库容器字段调用原地方法（如 `gc_obj.kids.push(own n)`、`insert`、`remove`、`clear`）完全合法**（底层按 `(self_handle, offsetof)` 传递，并在内部任何 `AllocGC` 安全点后从句柄重新计算容器头地址）。
  3. **默认非空与 `?` 空位优化（Niche Optimization）**：所有不带 `?` 的 `T`、`*T`、`^T` 编译期强制非空（严禁赋 `null`）；可空指针/句柄 `*T?`、`^T?`、`literal?` 直接以全零位模式 `0x0` 表示 `null`（`sizeof(*T?) == sizeof(*T) == 8B`，0 额外标签字节）。

### 4.2 变量生命期状态自动机与全量值结构体 RAII (Ownership State Automaton & Universal RAII)
对任意满足 $\text{NeedsDrop}(\tau)$ 的局部绑定 $x$（包括 $\text{UniqueMove}(\tau)$ 独占资源与 $\text{SharedValue}(\tau)$ 共享值如 `String`、`^T`），编译器在控制流图（CFG）每个程序点维护状态 $\sigma(x) \in \{\texttt{Alive}, \texttt{Borrowed}(k), \texttt{FrozenByView}(s), \texttt{MutBorrowed}, \texttt{Moved}\}$：
1. **初始化**：`val x = *T{...}`、`val v = Vec.new()` 或 `val s: String = ...` $\implies \sigma(x) := \texttt{Alive}$；
2. **只读借用传参 `f(x)`**：要求 $\sigma(x) \in \{\texttt{Alive}, \texttt{Borrowed}(k), \texttt{FrozenByView}(s)\}$，调用期间不可与 `mut x` 重叠（`0` RC 增减），调用返回后恢复原只读状态；
3. **可变借用传参 `f(mut x)`**：要求 $\sigma(x) == \texttt{Alive}$（即当前无任何指向 $x$ 的活跃视图 $s$ 使得 $x \in \text{Origin}(s)$），调用返回后恢复 $\texttt{Alive}$；
4. **所有权消费 `f(own x)`、赋值 `val y = x`、向上返回 `return x` 与可变变量覆写**：
   * 要求 $\sigma(x) == \texttt{Alive}$，执行 `own x` 或 `return x` 后 **$\sigma(x) := \texttt{Moved}$**（责任零成本移交新宿主或上层调用方，本作用域出口不再释放 $x$）；
   * **独占移动与共享拷贝分流（`E0211_IMPLICIT_MOVE_FORBIDDEN`）**：对满足 $\text{UniqueMove}(\tau)$ 的变量 $x$，无 `own` 赋值 `val y = x` 静态拒绝并报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；对满足 $\text{SharedValue}(\tau)$ 的变量 $x$，无 `own` 赋值 `val y = x` 自动织入 `retain` 拷贝并保持 $\sigma(x) = \texttt{Alive}$；
   * **可变绑定覆写三步自赋值安全协议与 `GcTrace` 复合根全程驻留法则**：对满足 $\text{NeedsDrop}(\tau)$ 的 `var x` 执行覆写赋值 `x = rhs_expr` 且进入前 $\sigma(x) == \texttt{Alive}$ 时，为同时防范 `s = s.sub_string(...)`（右值借用左值）提前销毁母块导致 UAF 以及 `s = identity(own s)` / `s = own s`（右值消费左值）导致二次释放，编译器严格按三步展开：（1）`val __rhs_tmp = rhs_expr`（先完成右值求值；若右值中借用了 `x` 则已完成 `rc++`/字节拷贝，若右值中通过 `own x` 消费了 `x` 则已将 $\sigma(x)$ 置为 `Moved`——**且当 `GcTrace(Type(x))` 为真时，`own x` 绝不从 `composite_roots` 摘除 `&__root_x`，仅将 `x` 内部缓冲指针原地置零 `x.buf.ptr = NULL; x.len = 0`**）；（2）**仅当第 1 步完成后仍满足 $\sigma(x) == \texttt{Alive}$ 时**，织入 `drop(own x_old)`（若 $\sigma(x) == \texttt{Moved}$ 则跳过第 2 步）；（3）`x = __rhs_tmp` 并置 $\sigma(x) := \texttt{Alive}$（此时全程链在 `composite_roots` 中的 `__root_x` 自动恢复对新写入缓冲区的 GC 追踪保护！）；
   * **跨堆所有权隔离公理（`E0208_MOVE_OUT_OF_SHARED_GC`）**：若左值路径 `e` 穿透了托管共享句柄 `^T`（如 `gc_node.unique_buf`），则严禁对其执行 `own e` 移出操作（因为 `^T` 可能存在其他共享别名，移出内部 `*U` 会破坏唯一所有权不变量）；`^T` 内部的 `*U` 字段仅允许借用访问、原地修改或随宿主 `^T` 在 GC 终结器 `finalize_fn` 中统一释放。
5. **分支汇合（$\phi$-Join）、显式定制 `drop(own self)` 与两阶段级联析构（Two-Phase LIFO Cascading RAII）**：
   * **显式定制钩子与字段状态感知兜底（`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`）**：类型 $T$ 可显式定义 `pub fn drop(own self) -> void` 定制外部资源清理；编译器合成的底层析构器 `__T_destroy(self)` 严格分两阶段执行：（1）先执行用户定制的 `drop(own self)` 函数体（**仅允许在 `drop(own self)` 体内**通过 `own self.f` 提前移交特定字段所有权，在 `drop` 之外的任何方法或外部函数中拆解移动含自定义 `drop` 类型的字段静态报错 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**）；（2）在 `drop` 末尾对所有仍处于 $\sigma(\text{self.}f_k) == \texttt{Alive}$ 的 $\text{NeedsDrop}$ 成员字段按声明逆序（LIFO）自动追加调用 `f_k.drop()` / `release`，最后对 `*T` 调用 `jn_free_box`；而对无自定义 `drop` 的纯组合结构体，则按字段向量 $\vec{\sigma}(x)$ 支持 `PartiallyMoved` 状态的字段级覆写与汇合析构；
   * **显式提前销毁与自动作用域销毁统一**：支持在作用域中途显式调用 `x.drop()`（调用后 $\sigma(x) := \texttt{Moved}$），词法块退出 `}`、`return` 及 `?` 分支处仅对 $\sigma(x) == \texttt{Alive}$ 的变量自动织入析构；
   * **禁止阻塞或 `AllocGC` 副作用 `drop` 驻留 GC 堆、Arena 或 `static`（`E0213_SCOPED_RESOURCE_IN_GC_HEAP`）**：若 $T$ 的 `drop(own self)` 含宿主阻塞或托管分配副作用 `effects [IO | FileSystem | Net | Process | Sync | AllocGC]`，自动推导为 `@scoped` 线性资源，严禁分配为 `^T`、存入 `^T` 字段、分配在 Arena 或声明为模块级 `static`（防止终结期阻塞死锁或 `AllocGC` 重入导致半销毁子树双释放）；
   * **不对称分支静态尾块补偿、循环守恒律与动态 Drop Flag**：若在某分支 $\sigma_{\text{then}}(x) == \texttt{Moved}$ 而在另一分支 $\sigma_{\text{else}}(x) == \texttt{Alive}$，则在分支汇合点自动在未移动分支末尾补齐 `drop(own x)`（零运行期开销），汇合后状态统一为 $\texttt{Moved}$；循环回边上若消费了循环外声明的 $x$ 且未在回边前重赋值为 `Alive` 则报 **`E0201_USE_AFTER_OWN`**（仅对循环 `break` 出边条件消费或显式 `@allow(dynamic_drop)` 合成 1 字节栈上 `bool __drop_flag_x`）。

### 4.3 二等公民栈视图零逃逸定理与 $\text{Origin}(e)$ 溯源演算 (View Non-Escaping & Origin Calculus)
定义谓词 $\text{IsView}(\tau)$：
$$\text{IsView}(\tau) \iff \tau \in \{\texttt{str}, \texttt{[]T}, \texttt{dyn Trait}, \texttt{fn(A)->B}\} \;\lor\; \exists f \in \text{Fields}(\tau),\; \text{IsView}(\text{Type}(f))$$

对任意满足 $\text{IsView}(\tau)$ 的表达式 $e$，编译器静态推导其数据源根变量集合 $\text{Origin}(e) \subseteq \text{Vars} \cup \{\texttt{Static}\}$（注：对非视图类型变量绑定 `val x: Tau = ...` 且 $\neg\text{IsView}(\text{Tau})$，其自身作为独立数据根满足 $\text{Origin}(x) = \{x\}$，即使初始化右值借用了其他变量如 `val sub: String = s.sub_string(...)`，也不会将母变量 $s$ 污染带入 $\text{Origin}(\text{sub})$），并强制执行以下五条静态封锁公理（违者报 **`E0202_VIEW_INVALIDATION`**、**`E0203_VIEW_STRUCT_ESCAPE`**、**`E0205_STACK_CLOSURE_ESCAPE`**、**`E0207_LOCAL_VIEW_RETURN_ESCAPE`** 或 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**）：
1. **禁止堆驻留**：严禁构造 `*Tau` 或 `^Tau`（视图不可分配到原生堆或 GC 堆，但允许分配在词法受限的 `*in(arena) Tau` 且受 `arena` 作用域包裹）；
2. **禁止写入长生命周期容器或错误载荷**：严禁将 $\text{IsView}(\tau)$ 存入非视图结构体字段、`pub error` 变体载荷、跨纤程通道或全局静态变量；
3. **返回值形参溯源包含律与临时对象禁令（Return Parameter Provenance — `E0207`）**：若函数 $f(p_1, \dots, p_n)$ 返回满足 $\text{IsView}(\tau_{\text{ret}})$ 的视图，设合法形参集为 $\text{AllowedParams}(f) = \{ p_i \mid \text{Mode}(p_i) \in \{\texttt{Borrow}, \texttt{MutBorrow}\} \lor \text{IsView}(\text{Type}(p_i)) \}$，则每个 `return e` 必须满足：
   $$\text{Origin}(e) \;\subseteq\; \text{AllowedParams}(f) \cup \{\texttt{Static}\}$$
   **严禁返回指向函数局部栈变量、局部 `String`、未绑定局部变量的非视图临时表达式（如 `return s.sub_string(0, 5)!.as_str()`，其临时非视图返回值拥有语句级局部溯源 $\text{Origin} = \{\texttt{Temp}_{\text{stmt}}\} \subseteq \text{Locals}(f)$）、局部定长数组 `[N]T`、局部容器 `Vec<T>` 或将在函数退出时销毁底座的 `own` 非视图形参（$\text{Mode}(p_i)=\texttt{Own} \land \neg\text{IsView}(\tau_i)$，包括 `own buf: StringBuf` 与 `own s: String`）的视图**（违者报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**）；在调用处 `val r = f(a_1, ..., a_n)`（当 $\text{IsView}(\tau_{\text{ret}})$ 为真时），编译器自动令 $\text{Origin}(r) = \bigcup_{i:\,\text{CanProvideView}(\tau_i, \tau_{\text{ret}})} \text{Origin}(a_i)$，且若被借用的实参或接收者 $a_i$ 为未绑定局部变量的非视图右值临时对象（如 `val r = get_name().as_str()`、`val r = s.sub_string(0, 5)!.as_str()` 或 `make_buf().as_slice()`）且 $\text{Live}(r)$ 超出当前语句，同样报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
4. **过程内活跃区间源变量冻结律（Liveness-Based Source Freezing — `E0202`）**：设局部视图变量 `val v = ...` 在 CFG 上的反向活跃区间为 $\text{Live}(v)$。在任意程序点 $p \in \text{Live}(v)$ 处，所有根源变量 $s \in \text{Origin}(v)$ 均处于 $\texttt{FrozenByView}(v)$ 状态，**严禁在 $p$ 处对 $s$ 执行 `mut s` 扩容/修改、`own s` 转移或重新赋值**（违者报 **`E0202_CONFLICTING_MUT_BORROW` / `E0202_VIEW_INVALIDATION`**）；
5. **托管共享对象 `^T` 静态禁止创建任何视图（`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`）**：对任意满足 $\text{IsView}(\tau)$ 的表达式 $v$（含 `str`、`[]T`、`dyn Trait`、栈闭包及流式迭代视图），强制要求其所有数据源根变量均不含托管堆追踪对象：
   $$\forall u \in \text{Origin}(v),\quad \neg\text{GcTrace}(\text{Type}(u))$$
   **严禁从任何托管共享对象 `^T`（或内部含 `^U` 的结构体路径，如 `gc_obj.items.as_slice()`、`gc_obj.title.as_str()`）直接创建或借出任何视图**（违者静态报错 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**）。该公理同时保证：（a）所有可创建视图的源变量 $u \in \text{Origin}(v)$ 均为唯一所有者的栈值 `T` 或独占指针 `*T`（绝不存在多别名 `b = a` 绕过规则 4 的静态冻结检查）；（b）绝不存在指向 Immix 可移动托管堆内部的裸视图指针跨越 GC 安全点（注 1：独立局部 `String` 变量满足 $\neg\text{GcTrace}(\texttt{String})$，故先执行 `val local_s: String = gc_obj.title` 栈拷贝后再取 `local_s.as_str()` 完全合法；注 2：对含 `GcTrace` 的容器或 `^T` 内部容器执行 `for` 循环时，编译器统一执行**无 `!` 错误通道的槽位索引脱糖**——线性容器脱糖为 `var __idx = 0; while __idx < c.len() { val child = c.__get_unchecked(__idx); ...; __idx += 1 }`，关联容器 `HashMap`/`LruCache` 脱糖为底层桶槽位 `[0..__slot_cap())` 扫描，不产生任何 `IsView` 切片借用，完全合法且天然免疫循环体内扩容或 GC 搬移）。

### 4.4 双轨 Arena 区域演算 (`*in(local) T` vs `*in(arena) T`) 与 AI 非逃逸诊断 (`W0210`)
1. **轨道一：隐式线程帧栈分配 (`*in(local) T`) —— 编译器全自动帧回拨与循环迭代折叠**：
   * 溯源集合绑定为当前函数帧：$\text{Origin}(\texttt{*in(local) } T\{...\}) = \{\texttt{LocalFrame}\}$；
   * 编译器检测到函数包含 `*in(local) T` 时，在函数入口自动织入 `size_t __mark = jn_local_arena_save()`；在所有 `return` 与 `?` 出口处，若 `T` 含外部资源（`NeedsDrop(T)`）则先织入 `T_drop_fields(x)`，随后统一织入 `jn_local_arena_restore(__mark)`；若 `*in(local) T` 严格闭合于循环体内部（未赋给循环外变量），编译器自动在单次迭代入口织入嵌套 `__loop_mark` 并在 `continue`/`break`/`return`/`?` 全部出边回拨；
   * **静态封锁规则（`E0209_LOCAL_ARENA_ESCAPE`）**：任何 `*in(local) T` 指针严禁出现在 `return` 语句中、严禁赋值给外层/循环外局部变量、严禁通过 `own` 移交外部容器、严禁跨越 `.await` 挂起点。
2. **轨道二：显式传递区域分配 (`*in(arena) T`) —— 编译器全自动区域清理与 GC 追踪双链解耦**：
   * 溯源集合绑定为显式变量或形参 `arena`：$\text{Origin}(\texttt{*in(arena) } T\{...\}) = \{\texttt{arena}\}$；
   * 允许子函数签名显式声明 `fn build(mut a: BumpArena) -> *in(a) Node` 并向上 `return`；调用点 `val n = build(mut my_arena)` 自动完成形参-实参代换 $\text{Origin}(n) = \{\texttt{my\_arena}\}$；
   * **跨区域指针写入先序律（`E0209_ARENA_PTR_ESCAPE`）**：将 $\text{Origin}=\{b\}$ 的指针写入 $\text{Origin}=\{a\}$ 的对象字段，合法当且仅当 $a \equiv b$ 或 $b$ 为严格先于 $a$ 声明的局部 `BumpArena`（$b \prec_{\text{decl}} a$，按 LIFO $a$ 先于 $b$ 销毁）；同级后声明兄弟 Arena、不同 Arena 形参互写或伪装转为 `own *T` 一律报 **`E0209_ARENA_PTR_ESCAPE`**；
   * **零手写释放、`cleanup_head` 析构链与 `gc_trace_head` 追踪链正交解耦与严格三步释放序**：纯数据对象（`TrivialCopy(T)`）分配时仅碰撞指针（0 析构开销）；若 `T` 含非平凡析构资源（`*U` / `String` / 自定义 `drop`），分配时自动将清理节点挂入 `arena.cleanup_head`；若 `T` 含托管引用（$\text{GcTrace}(T)$，如含 `^U` 字段的 `*in(arena) Node` 或 `Vec<^Widget>`），分配时自动将零堆分配追踪节点 `JnArenaGcTraceNode` 挂入 `arena.gc_trace_head`（`arena` 自身在首次挂载时向 `composite_roots` 双链表注册一次）；当外层 `my_arena` 离开作用域或调用 `my_arena.reset()` 时，严格按三步执行：**① 先从 `composite_roots` 摘除 `my_arena` 并置 `gc_trace_head = NULL` $\to$ ② 逆序执行 `cleanup_head` $\to$ ③ 回拨/释放 Arena 内存块**；
   * **Arena 变长容器尾端原地扩容与元素析构/GC 追踪解耦（Spill-on-Conflict & Element Drop Decoupling）**：分配在 Arena 中的变长容器（如 `Vec<T>`，底层 `RawBuf`），初始在 Arena 内分配并在处于 Arena 尾端且空间充足时执行**原地零拷贝推指针扩容**；若元素类型含非平凡析构（如 `Vec<String>`、`Vec<*Node>`），容器在初始创建时即在 `arena.cleanup_head` 注册 `JnArenaCleanupNode`，销毁时对 `[0..len)` 存活元素逐一执行 `T_drop(&elem[i])`；若元素类型为托管引用（如 `Vec<^Widget>`，底层存储零 `root_rc` 的 8B 裸指针），则无需逐元素 `T_drop`，而是挂入 `arena.gc_trace_head` 供 GC 精确扫描 `[0..len)` 槽位；而对底层数组缓冲区则仅当发生过尾端受阻降级（`is_spilled == true`）时才在 `cleanup_head` 中调用 `free(heap_data_ptr)`（纯标量 `Vec<i64>` 仅在首次 Spill 时才挂入清理节点，未 Spill 时 100% 零清理节点开销）；
   * 在 $\text{Live}(n)$ 活跃区间内静态冻结 `my_arena.reset()` / `own my_arena`（报 **`E0202_ARENA_INVALIDATION`**）。
3. **拒绝隐式逃逸改写与 AI 引导式警告（`W0210_PREFER_LOCAL_ARENA` & `@allow(heap_box)`）**：
   * 编译器绝不暗中将 `*T` 静默改写为 `*in(local) T`；若静态检测到局部 `*T` 未逃逸出当前函数、不在循环体内、不跨 `.await` 且不含 `@scoped` 句柄，则输出警告 **`W0210_PREFER_LOCAL_ARENA`** 引导 AI 显式改写为 `*in(local) T`（若确需独立堆生命周期，标注 **`@allow(heap_box)`** 显式抑制）。

### 4.5 显式闭包捕获、多级嵌套传递与胖指针类型擦除演算 (Explicit Closure Capture & Type Erasure)
1. **零隐式捕获公理（`E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN`）**：
   * 闭包表达式体内引用的任何外层词法作用域变量 $v$，**必须 100% 显式声明在 `fn[...]` 捕获列表中**；未书写 `[...]` 的 `fn(...)` 强制为零捕获纯函数（$\text{Origin}(c) = \varnothing$）。
2. **四态捕获项与三轨闭包生命期自包含公理（`E0205` / `E0206`）**：
   * **栈借用闭包 `fn[v, mut w, copy k](A) -> B`**：当捕获列表含只读借用 `v` 或可变借用 `mut w` 时，闭包为二等公民栈视图，其溯源集合 $\text{Origin}(c) = \{v, w, \dots\}$，在 $\text{Live}(c)$ 内冻结外层对应变量，且**严禁逃逸出当前函数或赋给 `*fn` / `^fn`**（报 `E0205_STACK_CLOSURE_ESCAPE`）；
   * **独占堆/区域闭包 `*fn[own p, copy k](A) -> B` / `*in(a) fn[...]`**：允许包含 `own p`（将 $\text{NeedsDrop}$ 所有权零拷贝移入闭包环境，外层 `p` 立即置为 `Moved`）与 `copy k`（按值拷贝 $\text{TrivialCopy}$ 变量或织入 `retain` 拷贝 `String`），对创建栈帧 100% 零依赖，允许 `return` 逃逸或跨线程移交；
   * **托管共享闭包 `^fn[copy k, gc_node](A) -> B`**：仅允许包含 `copy k`（$\text{TrivialCopy}$ 或 `String`）与 `^T` 托管句柄。
3. **多级嵌套捕获四公理（`outer_fn` $\to L_1 \to L_2$）**：
   * **逐层显式接力（Hop-by-Hop Relay）**：若内层 $L_2$ 需捕获 `outer_fn` 的变量 $x$，中间层 $L_1$ 必须在自身 `[...]` 中显式接力声明持有 $x$；
   * **权限单调递减（Permission Monotonicity）**：$\text{Perm}(L_2, x) \le \text{Perm}(L_1, x)$（`[x] -> [x]`，`[mut x] -> [mut x]` 栈上重借用并临时冻结 $L_1$）；
   * **`[own p]` 宿主成员绑定（消灭 `FnOnce` 分裂）**：`[own p]` 移入 $L_1$ 后绑定于 $L_1$ 对象生命周期（随 $L_1$ 销毁而 `drop`），在 $L_1$ 体内视为 `self.p` 成员字段，允许被 $L_2$ 按 `[p]` 或 `[mut p]` 借用，但禁止在 $L_1$ 体内直接 `own p` 二次拆出（单次消费通过捕获 `(*T)?` 并调用 `.take()` 实现）；
   * **字段捕获初始化器**：支持 `[copy alias = self.field]` 仅捕获结构体單一字段而不冻结整个 `self`。
4. **接收方函数签名类型擦除（Fat-Pointer Signature Decoupling）**：
   * 捕获列表 `[...]` 仅属于闭包**值构造表达式**，接收方高阶函数形参签名永远只写 `f: fn(A) -> B`（或 `own f: *fn(A) -> B`、`f: ^fn(A) -> B`）；
   * 单所有者不可移动的栈闭包与独占堆闭包在传参给借用形参 `f: fn(A) -> B` 时均零堆分配擦除为统一 16 字节胖指针 `{ env_ptr, call_fn }`（满足子类型关系 `*fn(A)->B <: fn(A)->B`；注：托管共享闭包 `^fn(A)->B` 作为 GC 托管对象严格遵循 `E0215`/`E0216`，保持 `^fn(A)->B` 句柄类型传递，禁止隐式脱壳擦除为栈裸指针视图 `fn(A)->B`）。

---

## 5. 代数副作用与受控阻断演算 (Algebraic Effects & Controlled Masking)

### 5.1 十一维标准副作用能力集 ($\mathcal{E}_{\text{std}}$)
$$\mathcal{E}_{\text{std}} = \{ \texttt{IO},\; \texttt{Net},\; \texttt{FileSystem},\; \texttt{Env},\; \texttt{Process},\; \texttt{Sync},\; \texttt{Async},\; \texttt{Parallel},\; \texttt{AllocNative},\; \texttt{AllocGC},\; \texttt{Unsafe} \}$$
* 函数未书写 `effects [...]` 子句时，默认 $\varepsilon_{\text{decl}}(f) = \varnothing$（纯确定性函数，允许局部栈分配与纯计算）。

### 5.2 副作用传播与 `mask [...]` 受控阻断公理
设函数 $f$ 声明的对外副作用集为 $\varepsilon_{\text{decl}}(f)$，声明的受控阻断集为 $\mu_{\text{mask}}(f)$，函数体内所有语句与被调函数产生的原始副作用并集为 $\varepsilon_{\text{body}}(f)$。则类型检查器强制验证：
$$\varepsilon_{\text{body}}(f) \setminus \mu_{\text{mask}}(f) \;\subseteq\; \varepsilon_{\text{decl}}(f)$$
若差集非空，静态报错 **`E0204_UNDECLARED_EFFECT`**。

同时，任何出现在 $\mu_{\text{mask}}(f)$ 中的被阻断副作用必须通过编译器静态完备性证明，否则拒绝阻断：
1. **`mask [Sync]` 合法性条件**：函数体内部获取的所有锁守卫（`MutexGuard` / `RwLockGuard`）必须在函数返回前 100% 释放，**严禁通过返回值或参数逃逸出函数边界**（违者报 **`E0709_MASKED_LOCK_ESCAPE`**）；若在持锁期间调用了未知的外部接口/闭包，发出审计警告 **`W0710_EXTERNAL_CALL_UNDER_MASKED_SYNC`**。
2. **`mask [Unsafe]` 合法性条件**：函数内所有底层免检下标访问或裸指针偏移，必须由 `Jenny-BoundsProver` 基于前置条件 `requires` 与局部 `guard` 证明 **100% 落入有效内存边界内**（证明失败报 **`E0711_UNPROVEN_BOUNDS_CONTAINMENT`** 并输出具体反例赋值）。
3. **包级供应链沙箱公理**：对于非根依赖包 $P$，其任意模块中出现的敏感宿主副作用必须满足：
   $$\big(\varepsilon_{\text{decl}}(f) \cup \varepsilon_{\text{body}}(f)\big) \cap \{\texttt{IO}, \texttt{Net}, \texttt{FileSystem}, \texttt{Env}, \texttt{Process}, \texttt{Unsafe}\} \;\subseteq\; \text{allow\_effects}(P)$$
   违者静态报错 **`E0503_CAPABILITY_VIOLATION`**。

---

## 6. 一等公民霍尔契约、里氏子类型与 `QF_LIA` 边界证明 (Hoare Contracts & Verification)

### 6.1 霍尔三元组语义与自动织入规则
对于所属结构体具有不变量 $I(\text{self}) = \bigwedge_k \text{inv}_k(\text{self})$、前置契约 $P(\vec{x}) = \bigwedge_i \text{req}_i(\vec{x})$、后置契约 $Q(\vec{x}, \text{old}(\vec{x}), \text{result}) = \bigwedge_j \text{ens}_j$ 的函数 $f$：
1. **前置契约双模降低（`requires C else E.Variant`）**：
   * 当带有 `else E.Variant` 时，编译器在函数入口第 0 行自动织入确定性守卫：`if !(C) { return err(E.Variant) }`（Release 模式下永久生效，零未定义行为）；
   * 当省略 `else` 时，作为调用方静态证明义务与契约 Fuzzing 断言织入。
2. **快照捕获与后置保证（`old(expr)` & `ensures`）**：
   * 在函数入口执行任何语句前，自动对 `ensures` 中引用的所有 `old(e_m)` 求值并保存至只读栈槽 `__old_m`；
   * 在函数每一个正常 `return val` 出口处，自动织入 `Q(x, __old, result)` 断言；若函数接收 `mut self` 或为构造器，同时自动织入结构体不变量断言 $I(\text{self})$。
3. **原地修改后置契约完备性（`E0108_MISSING_ENSURES_FIELD_MUTATION`）**：
   * 任何修改了结构体字段的 `pub fn (mut self)`，其 `ensures` 必须显式刻画受影响字段或状态变迁关系。

### 6.2 里氏契约子类型公理 (`impl Trait for T` & `spindle semver-check`)
当类型 $T$ 实现 `Trait` $I$ 的方法 $m$，或包版本升级（$m_{\text{old}} \to m_{\text{new}}$）时，必须满足以下三条里氏替换公理：
1. **副作用不扩张（Effect Containment）**：$\varepsilon(m_{\text{impl}}) \setminus \mu(m_{\text{impl}}) \subseteq \varepsilon(m_{\text{trait}})$（破坏报 **`E0506_SEMVER_EFFECT_EXPANSION`**）；
2. **前置条件不加严（Precondition Contravariance）**：$P_{\text{trait}}(\vec{x}) \implies P_{\text{impl}}(\vec{x})$（即实现不得要求调用方满足额外的未声明前置条件；破坏报 **`E0507_SEMVER_STRENGTHENED_REQUIRES`**）；
3. **后置条件不削弱（Postcondition Covariance）**：$P_{\text{trait}}(\vec{x}) \wedge Q_{\text{impl}}(\vec{x}, r) \implies Q_{\text{trait}}(\vec{x}, r)$（破坏报 **`E0508_SEMVER_WEAKENED_ENSURES`**）。

### 6.3 编译期 `QF_LIA` 数组边界完备性证明器 (`Jenny-BoundsProver`)
对于函数体内任意序列访问 `buf[idx]`（访问跨度为 $w \ge 1$ 字节/元素），设到达该语句路径上的前置契约 `requires`、循环边界 `for i in a..b` 与 `if`/`guard` 分支条件构成的线性整数算术合取范式为 $\Phi_{\text{path}}$。编译器构造无量词线性整数算术（`QF_LIA`）反例查询公式：
$$\Psi_{\text{unsafe}} \;\equiv\; \Phi_{\text{path}} \;\wedge\; \big(\text{idx} < 0 \;\lor\; \text{idx} + w > \text{buf.len}\big)$$
* 若 $\Psi_{\text{unsafe}}$ **不可满足（UNSAT）**：编译期 100% 证明越界不可能发生，自动消除运行期边界检查指令；
* 若 $\Psi_{\text{unsafe}}$ **可满足（SAT）** 且函数标有 `mask [Unsafe]`：拒绝编译，抛出 **`E0711_UNPROVEN_BOUNDS_CONTAINMENT`** 并输出满足 $\Psi_{\text{unsafe}}$ 的最小整数反例赋值（如 `buf.len = 4, offset = 1 => offset + 4 = 5 > 4`）。

---

## 7. 免 `Pin` 异步状态机与四道防死锁公理 (Concurrency & Deadlock-Freedom Axioms)

### 7.1 位置无关延续体状态机降级 (Relocatable Continuation Lowering)
得益于第 4 节禁止局部栈变量取址 `&x` 的公理，任何标有 `effects [Async]` 的函数 $f$ 其挂起栈帧 `<f>_Frame` 内部**不包含任何自引用指针（100% 位置无关）**，无需 Rust 的 `Pin<&mut Self>`：
* 每个 `.await` 点分配唯一状态编号 `state_idx = 1..K`；若 `<f>_Frame` 包含满足 $\text{GcTrace}$ 的复合字段，帧内联持有双链表节点 `__frame_gc_root: JnGcCompositeRoot`（帧在内存间按值搬移至 `new_frame` 时调用 `jn_gc_relocate_composite_root(&new_frame->__frame_gc_root, new_frame)` $O(1)$ 同步修补双链表邻接指针 `prev->next`、`next->prev` 及 `var_addr`）；
* 当 `FiberScope` 取消或提前析构未完成协程时，直接以 `action = ACTION_CANCEL` 跳入当前 `state_idx`，首先将 `frame.__frame_gc_root` 从 `composite_roots` 摘除并释放活跃直接 `^T` 句柄，随后逆序精确调用活跃局部 `*T` 变量的 `drop(own self)`，保证 **100% 零内存泄漏且零 GC 悬垂根**。

### 7.2 四道防死锁静态与运行期公理
1. **跨 `.await` 持锁静态拦截（`E0705_OS_LOCK_HELD_ACROSS_AWAIT`）**：底层 OS 锁守卫标记为 `@non_suspendable`；若在其活跃作用域内出现 `.await` 挂起点，编译器直接报错拒绝编译；
2. **跨 `.await` 借用线程局部存储拦截（`E0706_TLS_BORROW_ACROSS_AWAIT`）**：Fiber 恢复时可能迁移至其他 OS 工作线程，严禁局部 TLS 借用跨越 `.await`；
3. **同线程重入死锁静态拦截（`E0707_SELF_REENTRANT_LOCK_DEADLOCK`）**：在同一调用链或同一作用域内对同一非重入锁对象二次加锁，静态报错；
4. **双锁地址全序与等待图环路检测**：同时获取两把同类型锁必须使用按锁对象内存地址全序加锁的 `sync::lock_pair(mut a, mut b)`；慢路径争用时运行期执行 $O(D)$（深度上限 $D \le 16$）等待图环路扫描，发现环路立即返回 `SyncError.DeadlockCycleDetected` 而非永久挂起。

---

## 8. 物理内存布局与二进制 ABI 规范 (Physical Memory Layout & Binary ABI)

以下为 64 位原生目标（`x86_64` / `aarch64`）下的规范性字节布局（所有多字段结构遵循确定性自然对齐）：

| 语言类型 | 总字节数 | 对齐 | 字节偏移与物理字段布局 (`Offset: Field`) | ABI 不变量说明 |
| :--- | :---: | :---: | :--- | :--- |
| **`literal`** | `16 B` | `8 B` | `0..8`: `ro_ptr: *const u8`<br>`8..16`: `len:62`, `tag:2 (0b00)` | 全局字面量池唯一驻留字面量（只增不删），`ro_ptr - 4` 恒存 32-bit Hash，`ro_ptr - 8` 为 `0xFFFFFFFF`；`lit1 == lit2` 为单指令指针比较，`lit.hash()` 为单指令读取 `*(ro_ptr - 4)`；`literal?` 以 `ro_ptr == NULL` 空位优化保持 16B；提供 `s.get_literal() -> literal?`（只读探测）与 `s.create_literal() -> literal`（动态注册） |
| **`str`** | `16 B` | `8 B` | `0..8`: `ptr: *const u8`<br>`8..16`: `len: usize` | 只读 UTF-8 字节切片视图，无需以 `\0` 结尾，零堆分配 |
| **`String`** | `16 B` | `8 B` | **四态位域联合体 (`tag:2` 对齐于 Bits `126..127`)**：<br>• **`literal_mode (0b00)`**：`ro_ptr:64`, `len:62`, `tag:2`（全局字面量池条目，与 `literal` / `str` 二进制 100% 同构，`ro_ptr-4` 恒存 32-bit Hash）<br>• **`heap_full_mode (0b01)`**：`ptr:64`, `len:62`, `tag:2`（完整母串，`hdr` 恒在 `ptr-8`，独享 `JnStrHeapHdr{rc,hash_cache}` $O(1)$ 哈希缓存）<br>• **`sso_mode (0b10)`**：`inline_bytes[15]:120`, `len:4`, `reserved:2`, `tag:2`<br>• **`heap_slice_mode (0b11)`**：`ptr:64`, `len:31`, `hdr_offset:31`, `tag:2`（零拷贝共享子串，`hdr_offset >= 8` 时定位母块 `hdr` 维护 `rc`，`hdr_offset == 0` 表示母串为永生字面量免 `rc`，求哈希时不使用 `ptr-4` 或母串 `hash_cache`） | 精确 **16 字节（每 64B 缓存行对齐存放 4 个）**；**参数传递 ABI**：（1）默认只读借用 `s: String` 传 `const JnString*`，可变借用 `mut s: String` 传 `JnString*`（保证 SSO 栈内地址在调用期与返回期指向调用方原栈槽）；（2）所有权移交 `own s: String` 与函数返回值 `-> String` 按 16B 双寄存器值传递 |
| **`[]T`** | `16 B` | `8 B` | `0..8`: `ptr: *T`<br>`8..16`: `len: usize` | 栈绑定非拥有连续切片视图 |
| **`Vec<T>`** | `24 B` | `8 B` | `0..8`: `ptr: *T`<br>`8..16`: `len: usize`<br>`16..24`: `cap: usize` | 连续可扩展缓冲区，满足 `0 <= len <= cap` |
| **`dyn Trait` / `*dyn` / `^dyn`** | `16 B` | `8 B` | `0..8`: `data_ptr: *void`<br>`8..16`: `vtable_ptr: *const VTable` | `VTable` 前 32 字节固定为：`[0..8] type_id: u64`（`[PkgHash32\|TypeHash32]`）、`[8..16] drop_fn`、`[16..24] size`、`[24..32] align`，其后为方法函数指针表 |
| **`fn(A)->B` / `^fn`**<br> **`*fn(A)->B`** | `16 B`<br>`24 B` | `8 B` | `0..8`: `env_ptr: *void`<br>`8..16`: `call_fn: *code`<br>*(`*fn` 附加 `16..24`: `drop_fn: *code`)* | 捕获列表 `[...]` 在调用方栈（`fn`）或堆（`*fn`/`^fn`）构造环境实例并擦除为统一 `env_ptr`，接收方函数签名 100% 与捕获列表解耦 |
| **`T?` (`Option<T>`)** | `8 B` 或 `sizeof(T)+align` | 对齐 `T` | **空位优化（Niche）**：当 `T` 为 `*U` / `^U` 时，以 `0x0` 表示 `none`（总大小 **8 字节**）；当 `T` 为 `bool` 时以 `0x2` 表示 `none`（**1 字节**）；满位宽 `i64` 为 `{ has_val: bool, val: i64 }`（16 字节） | 编译期自动选择最优空位表示，零堆装箱 |
| **`T ! E` (`Result<T, E>`)** | `16 B` *(标量)* | `8 B` | **Ok 态 (`is_ok == 1`)**：`0..8`: `val: T`, `8..16`: `tag_and_meta`<br>**Err 态 (`is_ok == 0`)**：`0..8`: `error_id: u64` (`[TypeHash32\|VariantHash32]`), `8..16`: `payload_slot: u64` | **三阶小载荷优化（3-Tier SPO）**：载荷 $\le 8\text{B}$ 直接装入 `payload_slot`；$9\sim 64\text{B}$ 拷入纤程预置 256B `ErrorPayloadScratch` 槽（零 `malloc`）；$>64\text{B}$ 溢出至托管块 |
| **`Any` (`std::core::any`)** | `16 B` | `8 B` | `0..4`: `kind: u32` (`Null/Bool/Int/Float/Str/Ptr/Extern`)<br>`4..8`: `type_hash: u32`<br>`8..16`: `payload: u64` | 标量 `bool`/`i64`/`f64` 100% 栈内联存储在 `payload` 中，**零堆装箱（Zero-Boxing）** |
| **`TraceFrame`** | `8 B` | `8 B` | 单一 `u64` 位域：`[63..32] fn_sym_id: u32` \| `[31..30] frame_kind: u2` \| `[29..20] await_state: u10` \| `[19..0] line_no: u20` | 16 槽位纤程局部环形缓冲 `ErrorTrace` 仅占 **128 字节**，$O(1)$ 零堆分配异常回溯 |
| **`Shared<T, Mode>`**<br>*(跨线程四态共享句柄)* | `8 B` | `8 B` | `0..8`: `ptr: *T`（指向原生堆块载荷，头部前置 `[strong_rc: u32 \| weak_rc: u32]` 及可选 `RwLock`/`Mutex` 同步字；`Shared<T, M>?` 以 `0x0` 空位优化保持 8B） | 由满足 $\neg\text{ContainsManaged}(T)$ 的 `own *T` 单次紧凑分配（0 二次装箱，100% 脱离 Immix GC）；支持四态策略 `ReadOnly`（默认 `Shared<T>`）、`RwLock`、`Mutex`、`Atomic` 及 `WeakShared<T, Mode>`；满足 `SharedValue + Send + Sync` |
| **`weak ^T`**<br>*(托管代际弱引用)* | `8 B` | `4 B` | `0..4`: `handle_idx: u32` (`JnGcHandlePool` 槽位索引，空值为 `0xFFFFFFFF`)<br>`4..8`: `gen: u32` (创建弱引用时捕获的 `slot->gen` 代际号) | 满足 `TrivialCopy`（拷贝/销毁 0 指令开销，无需 `trace_fn` 扫描，**不推进目标对象 `HEAP_STATE`**）；`x.weak()` 置位 `HasWeak`；目标销毁时 `slot->gen++`；`w.upgrade() -> ^T?` 通过 `slot->gen == w.gen` 执行 $O(1)$ ABA 校验；GC 搬迁目标对象时 0 弱表扫描自动同步新址 |
| **`JnGcHeader`**<br>*(Immix 托管对象头)* | `8 B` | `8 B` | `0..4`: `handle_idx: u32` (`JnGcHandlePool` 槽位索引)<br>`4..6`: `type_idx: u16`<br>`6..7`: `line_span: u8` (`0xFF` 为 LOS 大对象)<br>`7..8`: `flags: u8` (`Marked\|HeapState(2b)\|Forwarded\|HasWeak`) | 直接词法根持有 4B `JnGcHandle`（**0% 盲目栈扫描**）；结构体字段与容器内部统一存 8B 裸地址 `U*` 并维护 2-bit `HeapState`（`HEAP_NONE(0) -> HEAP_UNIQUE(1) -> HEAP_SHARED(2)`），使单父树与 `weak ^T` 双向树 100% 当场 $O(1)$ 级联释放，仅 `HEAP_SHARED` 多父/成环节点由 Immix GC 追踪回收 |

---

## 9. 规范性编译器诊断码全集 (Normative Compiler Diagnostics Catalog)

编译器在 `--ai-json` 模式下输出的诊断对象严格遵循 schema `{ code, line, token, message, fix_recipe }`：

| 诊断码段 | 规范性错误/警告码 ID | 触发条件与形式化判定规则 |
| :---: | :--- | :--- |
| **Stage 1**<br>*(语法与契约核)* | `E0101_FORBIDDEN_REF_SYNTAX` | 源码中出现 v2.0 禁用的 `&T`、`&mut T`、`&self`、`&mut self` 或取地址 `&expr` |
| | `E0102_FORBIDDEN_LET_BINDING` | 使用了 `let` 或 `if let`（必须统一使用 `val` / `var` 与 `if x is Pattern`） |
| | `E0103_FORBIDDEN_RUST_CAST_AS` | 使用了不安全截断转换 `x as T`（必须使用无损拓宽或 `std::prim::cast`） |
| | `E0104_MISSING_FUNCTION_IMPLEMENTATION` | `.jni` 的 `jenny_decl` 中声明的 `pub fn` / `pkg fn` 在 `.jn` 中缺失实现体 |
| | `E0105_JNI_PARSE_ERROR` / `E0105_JN_PARSE_ERROR` | 违反第 2 节上下文无关文法（如缺少显式 `return`、括号不匹配、非法声明） |
| | `E0106_READONLY_PARAM_MUTATION` | 对默认只读借用参数 `x: T` 或 `self` 执行了字段修改或传给 `mut` 形参 |
| | `E0106_MISSING_TRY_OPERATOR` | 调用返回 `T ! E` 的函数时未书写 `?` 传播、未 `match` 处理或调用方无错误签名 |
| | `E0107_FORBIDDEN_RUST_OPTION_RESULT` | 使用了 `Option<T>` / `Result<T, E>`（必须统一写 `T?` 与 `T ! E`） |
| | `E0108_MISSING_ENSURES_FIELD_MUTATION` | 修改了结构体状态的 `pub fn (mut self)` 缺少刻画状态变迁的 `ensures` 后置契约 |
| **Stage 2**<br>*(内存与借用核)* | `E0201_USE_AFTER_OWN` | 变量在通过 `own` 移交所有权或 `drop` 销毁后，后续控制流路径上仍被读取或二次释放 |
| | `E0202_CONFLICTING_MUT_BORROW` / `E0202_VIEW_INVALIDATION` | 在局部视图 `v` 的活跃区间 $\text{Live}(v)$ 内对源容器 $s \in \text{Origin}(v)$ 执行 `mut` 变更/`own` 转移，或同调用并发传递重名 `mut` 参数 |
| | `E0203_VIEW_STRUCT_ESCAPE` | 包含 `str` / `[]T` / `dyn Trait` 的二等公民栈视图逃逸出源数据词法作用域或被装箱至堆 |
| | `E0204_UNDECLARED_EFFECT` | 函数体实际产生的副作用集 $\varepsilon_{\text{body}} \setminus \mu_{\text{mask}}$ 超出函数签名声明的 `effects [...]` |
| | `E0205_STACK_CLOSURE_ESCAPE` | 含栈借用捕获项 `[v]` / `[mut v]` 的栈闭包 `fn(...)` 被作为返回值逃逸或赋给 `*fn` / `^fn` |
| | `E0206_CLOSURE_MISSING_OWN_CAPTURE` | 逃逸闭包 `*fn` / `^fn` 捕获了外部变量但未显式标注 `[own ptr]` 或 `[copy val]` |
| | `E0207_LOCAL_VIEW_RETURN_ESCAPE` | 函数返回满足 $\text{IsView}(\tau_{\text{ret}})$ 的视图，但其数据源 $\text{Origin}(e)$ 包含函数内部局部变量、局部 `String`、未绑定局部变量的非视图临时对象（如 `s.sub_string(...)`）、局部定长数组 `[N]T`、局部容器或将在函数出口销毁底座的 `own` 非视图形参（如 `own s: String`、`own buf: StringBuf`） |
| | `E0208_MOVE_OUT_OF_SHARED_GC` | 试图通过 `own gc_obj.field` 从共享托管对象 `^T` 中单独移出满足 $\text{UniqueMove}$ 的独占字段 |
| | `E0209_LOCAL_ARENA_ESCAPE` / `E0209_ARENA_PTR_ESCAPE` | 试图将隐式帧栈指针 `*in(local) T` 从函数返回/跨 `.await`/在循环内无界分配，或使显式 `*in(arena) T` 逃逸出 `arena` 词法作用域 |
| | `W0210_PREFER_LOCAL_ARENA` | 局部 `*T` 堆分配未逃逸出当前函数、不在循环体内且不跨 `.await`，提示 AI 显式改写为 `*in(local) T`（或标注 `@allow(heap_box)` 抑制） |
| | `E0211_IMPLICIT_MOVE_FORBIDDEN` | 对满足 $\text{UniqueMove}(\tau)$ 的变量（`*T` 或含 `*U` 的值结构体）执行无 `own` 修饰的隐式拷贝赋值 `val y = x` |
| | `E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN` | 闭包函数体内引用了未在 `fn[...]` 捕获列表中显式声明的外层变量，或嵌套闭包未按逐层显式接力律（Hop-by-Hop Relay）声明捕获 |
| | `E0213_SCOPED_RESOURCE_IN_GC_HEAP` | 将标注 `@scoped` 或 `drop(own self)` 带有宿主阻塞或托管分配副作用（`IO/FileSystem/Net/Process/Sync/AllocGC`）的线性资源类型分配为 `^T`、存入 `^T` 字段、分配在 Arena 或声明为 `static` |
| | `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` | 在自定义 `pub fn drop(own self)` 函数体之外拆解移动（`own x.field`）该类型的成员字段 |
| | `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN` | 试图从满足 $\text{GcTrace}(\tau)$ 的托管共享对象 `^T`（或含 `^U` 的结构体路径，如 `gc_obj.items.as_slice()`、`gc_obj.title.as_str()`）直接创建或借出任何满足 $\text{IsView}$ 的二等公民视图（彻底阻断多别名修改悬垂与 GC 压缩移动悬垂；注：先将 `String` 拷入栈局部变量 `val s = gc_obj.title` 后再取 `s.as_str()` 满足 $\neg\text{GcTrace}(\texttt{String})$，完全合法） |
| | `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` | 试图将 `*T` 或 `^T` 隐式脱壳擦除传给值形参 `: T`，或对托管对象内部字段发起 `mut gc_obj.field` 可变借用传给通用外部函数 / 移出借出 `UniqueMove` 子字段（注：直接对 `^T` 内嵌标准库容器字段调用原地方法如 `gc_obj.kids.push(own n)` 完全合法，按 `(self_handle, offsetof)` 降级） |
| | `W0215_SUBOPTIMAL_CAPACITY_RESERVATION` | `@spin` AOP 容量画像（`--profile-cap`）检测到容器或 `BumpArena` 预留容量与实测 $P_{99}$ 峰值严重偏离（引发频繁扩容或 Arena Spill 降级），提示 AI 或 `jenny tune-cap --apply` 自动回填最优预留尺寸 |
| **Stage 3**<br>*(元编程与多态)* | `E0305_SPIN_GC_IN_BINARY_CODEC` | 对含 `^T` 托管指针的结构体应用二进制线速编解码 `@spin` 宏 |
| | `E0306_SPIN_MUTATE_EXISTING_FIELD` | `@spin` 元程序试图篡改或删除原结构体已在 `.jni` 中声明的字段（违反纯增量原则） |
| | `E0307_INVALID_DELEGATE_TARGET` | `delegate Trait to self.field` 指向的字段不存在或未实现目标 `Trait` |
| | `E0308_UNKNOWN_STRUCT_FIELD` | 结构体字面量初始化或字段访问引用了未声明的字段名 |
| | `E0309_VARIADIC_TRAIT_BOUND_UNSATISFIED` | 传入受限变参 `...args: Trait` 的实参类型未实现目标 `Trait` |
| **Stage 4**<br>*(FFI 与边界)* | `E0401_FFI_IMPLICIT_RAW_PTR` | 将 Jenny 指针 `*T` 传给 C FFI 函数时未显式调用 `.as_raw_ptr()` |
| | `E0402_FFI_MISSING_UNSAFE_EFFECT` | 调用外部 C FFI 函数但未声明 `effects [Unsafe]`（且未通过受检契约 `mask [Unsafe]`） |
| | `E0403_FFI_GC_PTR_TO_C` | 试图将可被 Immix GC 移动的托管对象句柄 `^T` 直接传递给外部 C 函数 |
| **Stage 5**<br>*(包管理与热替)* | `E0501_WILDCARD_IMPORT_FORBIDDEN` | 使用了通配符导入 `import pkg::*` 或模块缺少配对的 `.jni`/`.jn` 文件 |
| | `E0502_CIRCULAR_DEPENDENCY` | 模块导入依赖图存在有向环（违反 DAG 分层约束） |
| | `E0503_CAPABILITY_VIOLATION` | 模块使用了 `Tapestry.toml` 中 `allow_effects` 未授权的敏感宿主副作用 |
| | `E0505_UNDECLARED_FFI_IMPORT` | 在未获 `allow_effects = ["Unsafe"]` 授权的业务模块中直接书写黑盒 `import c` |
| | `E0506` / `E0507` / `E0508` / `E0509` | 违反第 6.2 节里氏契约语义版本法则（副作用扩张 / `requires` 加严 / `ensures` 削弱 / 行为退化） |
| | `E0510_UNDECLARED_RT_INTRINSIC` | 调用了未在 `std::rt::intrinsics` 白盒蓝图中登记的编译器内建符号 |
| | `E0511` / `E0512` / `E0513` / `E0514` | `Jenny-Dylib` 动态链接契约不兼容、结构体内存布局漂移、符号缺失或裸函数指针逃逸 |
| **Stage 7**<br>*(并发与证明器)* | `E0704_MANAGED_HEAP_CROSS_THREAD_SEND` | 试图将 `^T`、`weak ^T` 或满足 `ContainsManaged(T)` 的复合类型跨 `WorkStealing` 线程发送，或在无 `@tls` 的全局 `static` 中声明非 `Shared<T, Mode>` / 非编译期常量的可变或托管类型（托管静态变量必须显式标为 `@tls static`） |
| | `E0705_OS_LOCK_HELD_ACROSS_AWAIT` | `@non_suspendable` 同步锁守卫跨越 `.await` 挂起点 |
| | `E0706_TLS_BORROW_ACROSS_AWAIT` | 线程局部存储（TLS）借用视图跨越 `.await` 挂起点 |
| | `E0707_SELF_REENTRANT_LOCK_DEADLOCK` | 同一执行流对同一非重入互斥锁重复加锁 |
| | `E0709_MASKED_LOCK_ESCAPE` | 在标有 `mask [Sync]` 的函数中，内部获取的锁守卫逃逸出函数边界 |
| | `W0710_EXTERNAL_CALL_UNDER_MASKED_SYNC` | 在 `mask [Sync]` 持锁区间内调用了外部高延迟或未知接口（安全审计信标） |
| | `E0711_UNPROVEN_BOUNDS_CONTAINMENT` | 标有 `mask [Unsafe]` 的函数内存在无法被 `QF_LIA` 证明器证伪越界的下标访问（附具体反例） |
| **Stage 9**<br>*(盲测反作弊)* | `E0905_TEST_LITERAL_OVERFITTING` | `.jn` 实现代码中检测到针对 `jenny_test` 私有测试输入/输出字面量的硬编码走捷径 |

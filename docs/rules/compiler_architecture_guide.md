# 编译器架构图纸与 Agent 检索避坑指南

> **何时读**：定位编译器 bug、实施语义/后端切片、审查跨阶段影响面时。
> **目标**：让 Agent 在 **1.7 MB（约 4.5 万行）** 编译器源码中，每次只加载 **1%～3%（200～800 行）** 上下文即可精准定位，并避免重复踩入历史高频陷阱。

---

## 1. 编译器全链路流水线（Pipeline & Data Flow）

```mermaid
flowchart TD
  subgraph Frontend["1. 前端解析与门禁 (check_file.ts)"]
    A[".jn / .jni 源码"] --> B["fence_extractor.ts<br/>提取代码段"]
    B --> C["lexer.ts → rd_parser.ts<br/>生成 Surface ModuleFile"]
    C --> D["feature_gate.ts<br/>延迟特性门禁 (E0109)"]
    C --> E["syntax_checker.ts (Surface)<br/>禁用类型 E0107/E0108、缺 ensures E0104"]
  end

  subgraph CoreIR["2. Core 去糖与名字解析 (sema/check.ts)"]
    C --> F["core/lower.ts: coreOf(file)<br/>剥 GroupExpr(记 grouped)、降 PipeExpr(记 pipe)、展字段简写"]
    F --> G["resolve/resolver.ts: resolveModule<br/>词法作用域、点分路径分类、未声明名 E0347、遮蔽 E0111"]
  end

  subgraph SemaVerify["3. 类型、所有权与证明 (sema/check.ts)"]
    G --> H["verify/type_wellformed.ts<br/>引用构造器良构 E0301-E0303 / W0301-W0302"]
    G --> I["verify/decl_check.ts: checkDeclRules<br/>双向定型、类型兼容、Trait/Impl 匹配、CTFE、契约核对"]
    I --> J["verify/borrow_cfg/build.ts → ownership_checker.ts<br/>借用/移动状态机、视图 Origin 逃逸 E02xx"]
    I --> K["verify/bounds_prover.ts & effect_inferencer.ts<br/>下标越界证明 E0711、包级依赖/孤儿规则/效果推导"]
  end

  subgraph Backend["4. 参考后端执行 (backend/js/)"]
    I --> L["backend/js/gen.ts: generateJs<br/>从 Core AST + 定型注解生成 JS"]
    L --> M["backend/js/run.ts (jrt)<br/>运行期盒/视图代际校验与契约断言"]
  end
```

### 关键调度入口
- **CLI 总入口：** [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)
- **单文件前端 + 配对 `.jni`/`.jn` 调度：** [`compiler/src/check_file.ts`](../../compiler/src/check_file.ts)（`loadFile` `:88`、`frontendRun` `:123`）
- **模块语义主干（必读，仅 120 行）：** [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)（`checkModuleReport` `:48`）
- **包与多模块依赖装载：** [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)（`loadPackage`、`checkModuleGraph`、`checkOrphanImpls`）

---

## 2. 核心文件与大文件内部行号地标（禁止整篇读取大文件）

> **铁律：** 超过 1,000 行的文件（特别是 `decl_check.ts`、`ownership_checker.ts`、`gen.ts`、`rd_parser.ts`、`borrow_cfg/build.ts`），**严禁整篇读入上下文**。先按下表行号地标或 `grep` 定位，再用 `read_file` 读取目标上下 100～200 行。

### 2.1 数据结构与单一真值源（优先读）

| 文件 | 行数 | 核心职责与行号地标 |
| :--- | ---: | :--- |
| [`core/ast.ts`](../../compiler/src/core/ast.ts) | 839 | **语义与后端唯一消费的 AST 定义**：`TypeExpr` (`:31–185`)、`implEntityKey` (`:71`)、`Expr` (`:191–520`)、`Pattern` (`:525–610`)、`TopDecl` (`:616–812`) |
| [`core/lower.ts`](../../compiler/src/core/lower.ts) | 100 | `Surface → Core` 去糖：`coreOf(file)` (`:98`，按 WeakMap 记忆化，保证各通道拿到同一批 Core 节点引用) |
| 节点字段 `ty` / `coerce` / `inst` / `iterFn` / `ext`（定义在 `core/ast.ts` 的 `Expr`） | — | 检查器写、下游只读的标注。原跨通道旁注表 `sema/sema_notes.ts` 在 S5c-3 删除，`types.ts` 的推导（`inferType`）在 S5e 删除 |
| [`diagnostics/registry.gen.ts`](../../compiler/src/diagnostics/registry.gen.ts) | 生成物 | 全部诊断码真值源（由 `next/08` 经 `registry_sync.ts` 生成，**禁手改**） |
| [`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts) | 生成物 | 内建类型、方法、关联常量真值源（由 `next/10` 经 `builtin_sync.ts` 生成，**禁手改**） |

### 2.2 [`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)（1,622 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:264–355` | 顶层声明 `ModuleFile`、`import`、`struct`、`enum`、`error`、`trait`、`impl`、`const`、`type`、`static` |
| `:356–498` | 语句解析 `parseStmt` 与块尾值判定 `parseBlock`（`:480` ASI 分号与尾表达式消歧） |
| `:499–620` | Pratt 表达式解析 `parseExpr`（`:541` `f<T>(x)` 显式泛型调用试解析消歧） |
| `:621–910` | **类型表达式 `parseTypeExpr`**：`:680–696` 元组與单元素分组 `(T)`；`:706` 点分 `TypePath`；`:825` `RefCtor`（`heap`/`heap?` 等） |
| `:1006–1213` | 函数头 `FnHeader`、参数三态、返回错误域 `ReturnSpec`、契约 `requires`/`ensures`、属性 `@attr` |
| `:1214–1419` | 模式 `parsePattern` 与构造/调用实参列表 `FieldInit` / `ArgList` |

### 2.3 [`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts)（574 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:78–192` | `resolveModule` 入口、词法作用域栈、局部变量遮蔽检查（`E0111`） |
| `:193–241` | 未声明名字（`E0347`）与点分路径分类（`module-member` / `variant` / `assoc` / `value-decl` / `external`）：区分模块前缀、类型关联成员与值字段（`E0316`–`E0318`） |

### 2.4 [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)（8,036 行，S5 重点重构对象）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:204–790` | **声明索引 `buildIndex`**：收集 `struct`/`enum`/`error`/`trait`/`impl`/运算符/别名，构建查找表 |
| `:791–1184` | **`impl` 实体模式匹配与派发（P-24）**：`patOfType` (`:864`)、`matchPat` (`:956`)、`unifyPat` (`:1031`)、`selectMemberProvider` (`:1096`)、`traitImplMatch` (`:1144`) |
| `:1185–1375` | 类型小工具：`substSelf` (`:1203`)、`nestedRefAfterSubst` (`:1286`)、整数字面量精度 `intLitValue` (`:1365`) |
| `:1383–1427` | 包级 `impl` 重叠检查 `checkPackageImplOverlap`（`E0514`） |
| `:1550–2035` | **别名环与 CTFE 编译期常量求值**：`hasAliasCycle` (`:1582`, `E0342`)、`evalConstVal` (`:1711`, `E0344`) |
| `:2036–2092` | 动态擦除检查 `checkErasure`（`E0203` 视图擦除、`E0512` 未实现 Trait） |
| `:2120–2643` | **泛型约束与类型树良构**：`satisfiesTrait` (`:2158`)、`implBoundsOk` (`:2434`)、`walkTypes` (`:2501`, `E0304`/`E0305`/`E0515`) |
| `:2710–4055` | **调用与成员签名推导**：`instantiateSig` (`:2922`)、`sigOf` (`:3030`)、`checkMethodOrAssocCall` (`:3634`)、`checkFieldAccess` (`:3767`)、`iterCallInfo` (`:3913`) |
| `:4057–4473` | 自底向上定型 `typeOf`（S5 将与 `assertCompat`/`checkLit` 合并为 `synth` + `check`） |
| `:4474–4906` | 模式形状 `checkPatternShape` (`:4565`, `E0319`)、穷尽性 `checkExhaustive` (`:4658`, `E0337`)、构造核查 `checkConstruct` (`:4716`, `E0314`/`E0315`)、返回出口终止性 `checkReturnExits` (`:4895`, `E0336`) |
| `:4907–6065` | 名义构造判定 `isNominal` (`:4908`, `E0311`)、类型兼容 `compat`/`typeSame` (`:5036–5273`)、`assertCompat` (`:5638`, `E0345`/`E0348`) |
| `:6066–7685` | 字面量与语句逐点检查 `checkLit` (`:6070`)、`stmtCheck` (`:6953`)、`visitFn` (`:7362`) |
| `:7687–8036` | **Trait 实现契约核对與错误声明检查**：`keyOf` (`:7692`)、`checkTraitImpl` (`:7854`, `E0507`/`E0508`/`E0511`)、`checkErrorDecl` (`:7936`, `E0701`) |

### 2.5 [`verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)（1,272 行）与 [`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（3,000 行）

| 文件与行号区间 | 负责内容 |
| :--- | :--- |
| `borrow_cfg/build.ts:245–428` | 模式解构绑定生成、`if x != null` / `guard` 窄化锁绑定提取 |
| `borrow_cfg/build.ts:429–927` | `buildBcExpr` (`:429`) 与 `desugarStmt` (`:707`)：将 Core AST 降为借用检查 CFG IR (`BcModule`) |
| `ownership_checker.ts:197–470` | 视图 `Origin` 收集 (`destViewOrigin` `:282`, `collectOriginIn` `:299`)、存储分类 `classify` (`:361`: `TrivialCopy` / `SharedValue` / `UniqueMove`) |
| `ownership_checker.ts:472–1214` | 函数/分支/循环/绑定/赋值/返回主检查：`checkFn` (`:472`)、`checkBind` (`:815`)、`checkAssign` (`:908`)、`checkReturn` (`:1136`, `E0207` 视图逃逸) |
| `ownership_checker.ts:1516–1884` | 视图冻结锁与同根写入冲突：`frozenPlace` (`:1562`, `E0202`)、`rejectSameRootValue` (`:1786`)、`containsUserDrop` (`:1800`) |
| `ownership_checker.ts:1889–2730` | 调用预约与消费移动：`callApply` (`:2041`)、`applyCallAbsorb` (`:2180`)、`ownPlace` (`:2288`, `E0201`/`E0211`/`E0214`)、`checkCall` (`:2581`) |

### 2.6 [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)（3,359 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:263–490` | `JsGen` 入口、模块前导与运行期辅助函数注入、RAII 作用域帧管理 |
| `:491–1593` | 类型字典模板 `dictTmpl`、结构体/枚举合成 `Eq`/`Ord`/`Hash`/`clone`/`drop`、函数体生成 |
| `:1667–2243` | 语句代码生成（`val`/`var`、赋值覆写三步、`for`/`while`、`guard`、`match` 模式解构、`drop`） |
| `:2244–3356` | 表达式代码生成（算术溢出检查、调用三态传参、`new heap`/`new stack`、`dyn` 胖指针装箱） |

---

## 3. 诊断码前缀 → 源码定位速查表

看到诊断码时，无需全仓搜索，直接按下表跳转：

| 诊断码段 | 所属领域 | 唯一发射文件 |
| :--- | :--- | :--- |
| `E0101`–`E0103`, `E0105`, `E0110`, `E0112` | 禁用语法（`&`、`as`、`::`）、语法错误、未知属性 | [`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)、[`frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts) |
| `E0104`, `E0107`, `E0108` | 蓝图缺 `ensures`、禁用 `Option`/`Result`/`Box`/`Arc` 名 | [`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts) |
| `E0109` | Deferred 特性门禁（`gc`/`arena`/`shared`/`async` 等） | [`frontend/feature_gate.ts`](../../compiler/src/frontend/feature_gate.ts)、[`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) |
| `E0111`, `E0316`–`E0318` | 变量遮蔽、模块/类型/值路径段混用 | [`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) |
| `E0106`, `E0201`–`E0226` | 可变性、所有权移动、借用冻结、视图逃逸、`drop` 规则 | [`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（注：`E0203`/`E0205` 在 `decl_check.ts` 亦有構造期拦截） |
| `E0301`–`E0303`, `W0301`–`W0302` | 引用构造器可空/品牌良构与 `heap T?` 告警 | [`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) |
| `E0304`–`E0315`, `E0319`–`E0349`, `W0303` | 类型嵌套、名义可见性 `E0311`、字面量 `E0312`/`E0313`、兼容 `E0345`、可证性 `E0348` | [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) |
| `E0501`–`E0504`, `E0513` | 模块配对、循环依赖、包外孤儿 `impl` | [`module/package.ts`](../../compiler/src/module/package.ts)、[`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts) |
| `E0505`–`E0512`, `E0514`–`E0517` | 契约强化/弱化、Trait 实现匹配、泛型约束 `E0515`、`impl` 重叠 | [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) |
| `E0701`–`E0710`, `W0708`–`W0710` | 错误声明、未声明错误传播、`mask`/效果推导 | [`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) |
| `E0711` | `uncheck` 围栏内下标边界证明失败 | [`verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts) |

---

## 4. Agent 高效检索四步法

1. **先查生成物与接口，不盲扫实现：**
   - 查内建签名读 [`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts)；查 AST 字段读 [`core/ast.ts`](../../compiler/src/core/ast.ts) 前 250 行。
2. **用精准符号检索代替宽泛搜索：**
   - 搜索诊断码常量（如 `E0345`）或 AST `kind` 字符串（如 `"ConstructExpr"`、`"TypeNullable"`），拿到行号后只用 `read_file` 读该处上下 100 行。
3. **修改规则前必查“同类路径全集”（[实施 SOP](./implementation_sop.md) §3）：**
   - 语言里的“调用”有 **6 条代码路径**：① 自由函数 `f(x)`、② 实例方法 `x.m()`、③ 类型关联函数 `T.f()`、④ 枚举/错误变体构造 `E.V(x)`、⑤ 运算符重载 `@operator`（二元/一元/下标）、⑥ 管道 `x |> f()`。改任何调用/泛型/模态规则时，必须用 `grep` 核对这 6 条路径是否已收敛到同一函数。
4. **全局统计靠导出副本跑脚本，不靠肉眼通读：**
   - 需要回答“全仓有多少处某种模式”或验证重构零 diff 时，在 `git archive HEAD` 导出的临时副本上写 20 行 Node/Python 脚本实测，跑完即删副本。

---

## 5. 历史高频踩坑与防复发铁律（必看）

### 坑 1：在零拷贝 AST 上写 `Object.keys / entries / values` 反射遍历
- **现象：** `core/lower.ts` 对未去糖子树是零拷贝复用的，且 `CoreExpr` 上带有元数据属性（`span`、`grouped`、`pipe`，以及 S5 挂载的 `ty`、`coerce`、`inst`）。编译器内有 10 处通用反射遍历（如 `decl_check.ts` 的 `keyOf`、`type_wellformed.ts`、`feature_gate.ts`、`bounds_prover.ts`）。若只跳过 `k === "span"`，会把 `ty: TypeExpr` 当成语法子树遍历（误报 `W0301`）或把 `ty`/`grouped` 拼进契约比较键（误报 `E0507`）。
- **铁律：** 任何通用 AST 反射遍历或序列化函数，**必须统一跳过非语法子节点集合 `NON_CHILD_KEYS = new Set(["span", "ty", "coerce", "inst", "grouped", "pipe"])`**。

### 坑 2：在消费者处打局部特判补丁，而非在唯一生产者处规范化
- **现象：** S2.1b-3 曾经历 8 轮验收不收敛（`R7`～`R14`），根因是每次发现“某个位置没剥括号 / 没展开别名 / 没代入泛型形参”，就在那个消费点加一行 `if` 特判，结果换个嵌套位置（如元组内层、数组元素、分支尾）立刻复发。
- **铁律：**
  1. **括号透明：** S4 起 `GroupExpr` 已在 `core/lower.ts` 统一剥除，下游禁止再写剥括号逻辑（仅 S4/S5 明确列出的语法位置读取 `e.grouped`）；
  2. **类型规范化：** 类型别名展开（含 `TypeFn.ret.error`）、`isize`/`usize` 展开、`[N]T` 常量长度十进制归一、`Self` 代换，必须在类型产生处（`normalize`）一次性完成，禁止在 `compat`/`typeSame` 的消费分支里散落修补。

### 坑 3：探测求值（Probe）污染全局状态或发射重复诊断
- **现象：** 在二元运算联合定型、分支合流或泛型实参试推导时，需要先试探子表达式的类型。如果直接调用带副作用的定型函数，会在试探失败的分支上误发 `diag`、污染 `callGraph`（`noteCall`）或写入 `assocAmbig`。
- **铁律：** 探测模式（`probeType` / `probing = true`）必须**严格无副作用**（不写 `e.ty`/`e.coerce`/`e.inst`、不发诊断、不记调用图）；每个 AST 节点全生命周期只执行唯一一次 `commit` 模式的定型。

### 坑 4：`.jni` 蓝图与 `.jn` 实现双侧 AST 的遍历不对称
- **现象：** `checkDeclRules` 的主循环只遍历当前 `.jn` 的 `file.items`，而配对 `.jni` 中的 `TraitDecl` / `StructDecl` 是作为只读外部声明（`allExternalDecls`）传入的，未经过 `.jn` 的函数体/表达式定型遍历。
- **铁律：** 在比对 `.jni` 与 `.jn` 的契约（`requires`/`ensures`）或签名时，比较函数必须对定型元数据免疫，不可假设 `.jni` 侧的表达式节点已被挂载 `e.ty`。

### 坑 5：控制流壳（`if` / `match` / `catch` / `??`）与叶子节点的转换挂点错位
- **现象：** 把 `ToDyn`（动态擦除）或 `ArrayToSlice` 挂在 `if` / `match` / `??` 外层壳上，会导致后端先把分支值拷进语句临时槽再做擦除/切片，制造悬垂指针（`UAF`）或二次析构（`DOUBLE_DROP`，见 R15 台账 `D8`、`D9`）。
- **铁律：** 控制流壳本身不产生运行期转换；期望类型 `want` 必须下推到各分支尾，隐式转换链 `e.coerce` 只挂在真正产生值的各分支尾叶子节点上。

### 坑 6：把“发散（Diverges）”等同于“表达式值类型为 `never`”
- **现象：** `x catch err { return 0 }` 的 handler 块发散，因此当它位于函数体末尾时整条语句不落出（无需再写 `return`）；但该 `CatchExpr` 本身的值类型是成功路径解包出的 `T`（非 `never`）。反之，非穷尽的 `match` 即使已有分支全为 `never`，整体仍可能落出。
- **铁律：** `MatchExpr` 只有满足 **`matchExhaustive` 且全分支为 `never`** 时才能定型为 `never`；`CatchExpr` 的值类型恒为成功路径类型，控制流出口检查需单独识别其 handler 发散。

### 坑 7：推不出类型时静默 `return`（Fail-Open 漏报）或下游重写“影子类型推导”
- **现象：** 早期代码遇到 `typeOf(e) === null` 就调 `skip()` 放行，或由 `ownership_checker.ts` / `gen.ts` 自己写简化版 `inferType` 猜类型，导致泛型字段移动、视图逃逸、算符重载大量漏检。
- **铁律：**
  1. 遵循 `core/01 §1.4` 第 5 条 **Fail-Closed**：除外部模块未解析成员（`surface/02 §7` 第 7 条）与延迟门禁特性外，定型推不出一律报 `E0348` 并填显式哨兵 `OPAQUE`；
  2. 下游（`ownership_checker`、`bounds_prover`、`gen`）**只读前端产出的 `e.ty` / `e.coerce` / `e.inst`**，严禁在下游新建第二套类型推导逻辑。

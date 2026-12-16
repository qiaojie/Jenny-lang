# 编译器前端声明统一与两阶段解析重构计划（草案 · 待评审）

> **日期**：2026-12-16
> **状态**：草案（待用户与独立评审确认 §3 全部待拍板项后再按 `spec_change_sop.md` 与 `implementation_sop.md` 立项实施）
> **关联背景**：`B-20261215-s3-spin-4`（`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 暂停复盘）、基线缺陷 `D493`–`D497`、`library/std/math/mod.jn` 现网漏检缺陷
> **定位**：通过小幅精准收紧 `.jni` / `.jn` 配对规范（`R05 §1`），并将前端重构为“**Phase 1 全量 `.jni` 全局声明表 → Phase 2 逐个 `.jn` 独立解析校验与权威合并 → Phase 3 DAG 拓扑序语义分析与派生表**”，从根源消灭多套 AST 并存、跨文件契约重绑定/合取、入口与依赖管线分裂，以及 `spin_weaver.ts` 重复造轮子引发的连环回归。

---

## 1. 背景与问题根源

在 `S3-Spin-4`（`@spin fn` / `@spin for` / `.spun/` 管线）历经 4 轮验收返工后，复盘定位到问题并非局部修补遗漏，而是**规范与编译器前端存在四处结构性债**：

1. **规范允许配对 `.jni` / `.jn` 的模板形参改名（`R05 §1`）**：值形参禁止改名以供契约按名织入，但类型形参、`const` 形参与 `impl` 形参却允许改名（按位置归一）。这直接导致 `.jni` 的契约/声明头无法与 `.jn` 函数体直接共享作用域，被迫在多处做 AST 级 alpha 重绑定——既引发了 `S3-Spin-4` 的 `S7`、`S8`、`F15`，也在 `develop` 主干普通函数中暴露出 **🔴 Major 基线缺陷 `D493`**。
2. **函数 `requires` / `ensures` 契约缺少 `E0114` 校验且后端做双侧合取**：
   - `struct invariant` 已由 `blueprint_signature.ts` 严格执行“`.jn` 可省略，若写须一致，禁单方面新增（`E0114`）”；
   - 但函数契约完全没有纳入 `blueprint_signature.ts` 检查，后端 `resolveEffectiveFnContracts` 直接拼合 `[...bp.contracts, ...fn.contracts]`。
   - **现网实锤缺陷**：`library/std/math/mod.jni:12-13` 声明 `max_i64` 为 `ensures result >= a && result >= b`，而配对的 `library/std/math/mod.jn:23-24` 误写为 `ensures result >= a && result <= b`——编译器静默放行并将其合取，导致 `max_i64(9, 3)` 运行期契约崩溃。
3. **前端没有在入口处产出唯一一份权威合并 AST，且入口模块与依赖模块管线分裂**：
   - 依赖模块在 `module/package.ts#mergePairedAst` 中于**名字解析之前**做了一次粗糙拼接（丢 `.jn` 侧泛型名、丢 `.jn` 侧 `mask`），同时在 `LoadedModule` 上保留 `bpFile` / `implFile` / `file` 三份 AST；
   - 入口模块从未合并，在 `sema/check.ts` 里始终以分离的 `core`（原始 `.jn`）+ `coreBps`（原始 `.jni`）穿行全管线；
   - `sema/check.ts` 被迫反复对依赖模块重跑解析与定型，并用 `withStampRollback` 写补齐遍避免污染入口 `declKey`。
4. **`@spin fn` 放大了上述分裂**：`spin_weaver.ts` 需要把跨模块模板展开、改名（`__jn_spin$...`）并落盘 `.spun/` 源码文本；在缺乏唯一权威合并声明的前提下，它不得不自建模板合并逻辑，Rework 3 刚修完 `S7`（改用原始 `.jn` 体）就立刻回归丢失 `.jni` 的 `@unsafe_api`（`S10`）、丢 `.jni` 契约（`S9`）与丢失可见性导致跳过 `invariant`（`S11`）。

---

## 2. 核心设计原则：两阶段解析与 `.jn` 隔离模型

### 2.1 规范回答：`.jn` 文件之间互相可见吗？

**答案：在声明与符号解析层面，`.jn` 文件之间完全互相不可见。**

依据 `R05 §1` 与 `R05 §3.4`（三平面契约：`.jni` + `.jn` + `.jnsum`）：
- 每个配对模块对外暴露的全部公开/包内接口（`pub` / `pkg` 类型、Trait、签名、声明属性、霍尔契约）**全部定义在 `.jni`**；
- `.jn` 只承载私有辅助定义与函数实现体；
- 模块 `A` 的 `a.jn` 只能看到：① 自身配对的 `a.jni`；② 其 `import` 的其他模块的 **`.jni`**；绝看不到 `b.jn` 的任何私有声明或函数体；
- `.jni` 蓝图永久禁止 `@spin if`（`R19 §2.1`），因此所有 `.jni` 的对外声明在**解析阶段 100% 静态确定**；
- `.jn` 顶层的第一类 `@spin if`（`R19 §2.3`）条件仅允许引用本模块常量（含本模块配对 `.jni` 顶层 `const`）与本模块 `const fn`，不允许跨模块——因此每个 `.jn` 的解析、裁剪、配对检查都可以**完全独立进行，彼此零依赖（天然支持并行）**。

### 2.2 唯一需要跨模块实现信息的 3 类派生工件（沿 DAG 拓扑序单向传递）

虽然**声明解析与配对校验阶段**各 `.jn` 完全独立，但在随后的**语义分析与编译期展开阶段**，规范存在 3 类需要读取被依赖模块 `.jn` 派生结果的能力：

| 派生工件 | 规范出处 | 为什么需要 | 隔离解法（绝不让 `caller.jn` 直接读 `dep.jn`） |
| :--- | :--- | :--- | :--- |
| **`ModuleSummaryTable`（`.jnsum` 平面）** | `R05 §3.4`、`R04 §5.1`、`R09 §4.1` | 跨模块借用流 `FlowImpl` 与效果摘要 `EffectSummary` 不写在 `.jni`，由被依赖 `.jn` 函数体自动推导 | 模块依赖图严格为 DAG（`E0502`）；按拓扑序分析完 `dep` 后写入只读 `ModuleSummaryTable`，`caller` 只读摘要表。**注（落盘现状）**：目前主干 `FlowImpl` 仅有测试态 JSON 序列化（`flow_summary.ts` v2），`EffectSummary` 尚无 Schema，**均未落盘**；本重构顺手把二者统一收口为 `.jnsum` v3 Schema（`FlowImpl` + `EffectSummary` + `(gc_policy, build_profile)` + `sig_key`），并补齐磁盘读写与校验通道 |
| **`ComptimeFnTable`** | `R19 §3` | 跨模块调用 `pub`/`pkg const fn`（含 `.jni` 顶层 `pub const X = dep.f(3)`）需运行其常量体 | `dep` 通过权威合并与检查后，仅将其 `pub`/`pkg const fn` 的合并后函数体注册到只读 `ComptimeFnTable` |
| **`SpinTemplateTable`** | `R19 §5` | 跨模块调用 `@spin fn` 需在调用点实例化并落盘 `.spun/` | `dep` 完成配对检查与权威合并后，将其 `pub`/`pkg @spin fn` 的**已合并规范模板**（声明头来自 `.jni`，体来自 `.jn`）注册到只读 `SpinTemplateTable` |

> **关键不变量**：上述 3 张表全部在 `dep` 完成权威合并之后产出，且全部只包含已通过 `E0114`/`E0115`/`E0317` 的规范声明——**没有任何下游 Pass 会同时面对未合并的 `dep.jni` 与 `dep.jn`**。

### 2.3 目标编译管线总览（Phase 0 → Phase 4）

```mermaid
flowchart TD
    P0["Phase 0: 包清单与模块发现\n读 Tapestry.toml / 扫描模块目录 / 铸造 pkgId 与 vis"]
    P1["Phase 1: 全量 .jni 解析 -> 只读 GlobalDeclTable\n1. 100% 仅解析 .jni（不打开任何 .jn 文件）\n2. 赋予唯一 declKey 身份戳\n3. 构建 ImportScope 与 .jni 侧导入边"]
    P2["Phase 2: 逐个 .jn 完全独立解析与权威合并 (可并行)\n对每个模块 m:\n1. 词法/语法解析 m.jn\n2. 仅查 m.jni 顶层 const 执行第一类 @spin if 裁剪\n3. 补充 m.jn 私有 import 并校验全图 DAG (E0502)\n4. 查 GlobalDeclTable 做名字解析与 E0114/E0115/E0317\n5. buildCanonicalModule(m.jni, m.jn) -> 唯一 CanonicalModule"]
    P3["Phase 3: 按模块 DAG 拓扑序自底向上语义分析与纺纱\n对拓扑序中每个模块 m:\n1. spin_weaver 消费 m + 依赖 SpinTemplateTable -> 落盘 .spun/ -> SpunCanonicalModule\n2. decl_check + ConstEval (消费依赖 ComptimeFnTable)\n3. borrow_cfg + ownership + effect_inferencer (消费依赖 ModuleSummaryTable)\n4. 登记本模块 ModuleSummary / ComptimeFnTable / SpinTemplateTable"]
    P4["Phase 4: 后端与形式化验证\nmono / jrt / C99 / fv / unsafe_boundary\n全部只消费唯一 SpunCanonicalModule (零二次查 .jni)"]

    P0 --> P1 --> P2 --> P3 --> P4
```

**与现行管线的本质区别**：
- **现行**：解析期仓促 `mergePairedAst` → 保留 `bpFile`/`implFile`/`file` 三份 AST → `entry` 不合并、`dep` 半合并 → `check.ts` 循环补齐 + `withStampRollback` → `spin_weaver` / `jrt` / `C99` / `fv` 各自查 `.jni` 拼契约与属性。
- **重构后**：`GlobalDeclTable`（唯一声明真值源）→ `CanonicalModule`（入口与依赖完全同构的唯一合并 AST）→ 拓扑序单向产出 3 张只读派生表（含 `.jnsum` 落盘）→ 后端零查表。

### 2.4 前向调用、递归与嵌套展开的顺序保证

两阶段架构不会因为“先调用、后定义”或嵌套调用而卡壳，原因如下：

1. **调用目标尚未算出 `FlowImpl` 时（现行机制完全沿用）**：
   - **跨模块**：模块依赖图严格为 DAG（`E0502`），Phase 3 按依赖拓扑逆序自底向上分析，被依赖模块已先产出 `FlowImpl`（若已命中有效 `.jnsum` 缓存则直接加载）；无函数体的纯蓝图/未装载外部声明自动回退到**仅由 `.jni` 签名决定的保守 `FlowContract(sig)`**（失败关闭，声音不漏报）。
   - **同模块前向调用**：`verify/ownership/flow.ts#runOwnership` 先构建模块内调用图并跑 **Tarjan SCC**，按逆拓扑序分析（被调函数优先），与源码书写先后无关。
   - **同模块自递归 / 互递归（含环 SCC）**：从格底 $\bot$（`botFlowImpl()`）单调迭代至最小不动点（上限 `cap <= 256` 轮）；若触顶未收敛则**失败关闭**，清除本 SCC 的 `FlowImpl` 并回退保守 `FlowContract(sig)`。`dyn Trait` / 函数值 / 泛型约束调用同样走 `FlowContract(sig)`。
2. **调用 `@spin fn` 时目标是否可能尚未解析**：
   - **不会**。`@spin fn` 绝不在语法解析阶段边读边展开；必须等 **Phase 2 完成全包（及依赖）所有模块的独立解析、配对校验与权威合并**、生成全部 `CanonicalModule` 之后，才在 **Phase 3** 进入 `weaveSpinModule`。
   - 进入 `weaveSpinModule` 时一次性从各依赖与本模块的 `CanonicalModule` 收集全部规范模板存入 `SpinTemplateTable`（无论定义在调用点之前、之后还是跨模块均已就绪）。
   - 若 `@spin fn` 内部**嵌套调用或递归调用**其他 `@spin fn`，采用 **BFS 工作表 + `(defModKey, owner, fnName, canonicalTypeArgs)` 去重表**迭代展开直至不动点，并受 `MAX_SPIN_INST_DEPTH = 32` 与单模块实例数硬上限保护（超限报 `E0355`）。
   - 全部展开结果统一打印落盘 `.spun/<mod>.spun.jn`，随后进入本模块的完整定型、所有权与效果检查。

---

## 3. 待评审拍板的规范收紧清单（`R05 §1`）

> **铁律提示**：以下涉及现行规范 `R05 §1` 的条款在评审拍板前**不修改现行规范**；拍板后按 `spec_change_sop.md` 同步规范、检查器、语料与标准库。

### 3.1 决策矩阵（Q1–Q6）

| 编号 | 议题 | 现状问题 | 候选方案 | 推荐 | 影响面评估 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Q1** | **模板形参名严格一致** | 值形参禁改名，但类型形参、`const` 形参与 `impl` 形参允许改名，被迫引入 AST alpha 重绑定，直接导致 `D493`/`S7`/`S8`/`F15` | **A（收紧）**：所有配对声明（`fn`/`impl`/`struct`/`enum`/`trait`/`type`）的泛型类型形参、常量形参、`...T` 包形参须逐位**同名**，改名报 `E0114`<br>**B（维持）**：继续允许改名，由编译器做统一 alpha 重命名 | **A** | 仅影响 4～5 个专测“改名合法”的旧 `E0114-P*` 正例（改为反例）；`library/std/` 零影响 |
| **Q2** | **函数 `requires`/`ensures` 契约口径** | `blueprint_signature.ts` 漏检，后端直接合取双侧契约；已导致 `std/math/mod.jn` 现网漏检 Bug 与 `S9` | **2A（对齐 `struct invariant`）**：`.jn` 可省略以沿用 `.jni`；若写须与 `.jni` 逐条一致，禁单方面新增（`E0114`）。合并后永远只取 `.jni` 契约<br>**2B（彻底单源，对齐 `const`/`static`）**：已在 `.jni` 声明的函数，其 `requires`/`ensures` **仅允许写在 `.jni`**，`.jn` 重复写直接报 `E0114`（私有函数留在 `.jn` 照常可写） | **2B**（若优先极致简洁与零重复）或 **2A**（若希望兼容双写并验错） | 2A：仅需修 `std/math/mod.jn:24` Bug；<br>2B：另需删除 `std/{math,mem,net}/mod.jn` 共 6 处重复契约，且省去表达式比对代码 |
| **Q3** | **`FnDecl` 遗漏字段收口** | `blueprint_signature.ts` 漏查 `variadic.name`、`mask [...]`、`async`；`mergePairedAst` 还会丢失 `.jn` 的 `mask` | **A（补齐收口）**：<br>① `variadic.name`（`...args: T`）对齐值形参，名字须一致；<br>② 明确 `mask [...]` 为**实现侧子句**（同 `decreases`/`@safe`，仅允许写于 `.jn`，写 `.jni` 报 `E0105`，合并保留 `.jn` 的 `mask`）；<br>③ `async` 对齐 `const`/`iter`，两侧须一致 | **A** | 极小，纯补漏，无破坏性影响 |
| **Q4** | **`.jn` 重述无体声明（`struct`/`enum`/`error`/`trait`/`type`）** | `const`/`static` 已禁重述（`E0317`）；但这 5 类纯声明仍允许重述，导致 `blueprint_signature.ts` 多出 ~240 行比对与省略特例，且合并时 `.jn` 重述直接丢弃 | **4A（统一禁重述，报 `E0317`）**：与 `const`/`static` 完全统一，已在 `.jni` 声明的类型/特征/别名不得在 `.jn` 重写<br>**4B（保留允许重述）**：保留 `.jn` 重述以方便单文件阅读，仅按 Q1 收紧其模板形参名 | **待评审拍板**（工程最简选 4A，阅读便利选 4B） | 4A：砍掉 ~240 行代码；需清理 `std/{fs,io,net,process}` 共 5 处重述与 `E0114-P7/P8/P21` 等少量语料 |
| **Q5** | **`impl` 关联类型绑定 `type Item = T`** | `.jni` 写了 `type Item = str` 后，`.jn` 省略反而报 `E0511`，逼出 `blueprint_signature.ts#buildImAssocView` 回退视图 | **5A（允许省略 / 禁重述）**：`.jn` 可省略已写在 `.jni` 的 `type Item = ...`（合并自动沿用 `.jni`），不再报 `E0511`；若写须一致（或随 4A 一并禁重述）<br>**5B（维持两头写）**：保持现状 | **5A** | 消除样板代码，直接删除 `buildImAssocView` 与 `E0511-N7` 特殊豁免 |
| **Q6** | **无 `.jni` 的纯 `.jn` 文件对外导出** | 编译器当前在 `bpFile === null` 时跳过 `E0115`，放行无 `.jni` 的 `.jn` 导出 `pub`/`pkg`；全仓实测：`library/`（78 配对 / **0** 无蓝图导出）、`benchmarks/`（25 配对 / **0** 无蓝图导出）、包内测试夹具 **659** 个、无清单单文件测试 **343** 个 | **6A（推荐，包内全面禁止无 `.jni` 导出）**：凡包模式下无配对 `.jni` 的 `.jn`，一律禁止声明 `pub`/`pkg`（报 `E0115`）且不可被其他模块 `import`（报 `E0501`）；入口脚本直接写私有 `fn main()`（Jenny 的 `fn main()` 本身无需 `pub`，2026-11-19 已确认），无需 `.jni`。Phase 1 由此做到 **100% 纯 `.jni` 解析**。<br>*(子选项：无清单单文件模式本就无法被 `import`、不进全局表——**6A-1** 同步禁止单文件写 `pub`/`pkg`，规则零特例；**6A-2** 允许无清单单文件孤立测试脚本写 `pub` 以便测试 `pub fn`/`invariant` 等特性，省去 343 个单文件改写)*<br>**6B（折中）**：同 6A，额外豁免无 `.jni` 入口文件写 `pub fn main`<br>**6C（兼容现状）**：Phase 1 为无 `.jni` 模块抽取 `pub`/`pkg` 声明头 | **6A**（待定 6A-1 / 6A-2） | 正式代码（`library/`、`benchmarks/`）零影响；包内 659 个多文件夹具可用脚本自动从 `.jn` 抽签名批量补齐 `.jni` 存根 |

### 3.2 明确**不收紧**的边界（保护表达力与存量语料）

1. **可见性（`pub`/`pkg`）与声明属性（`@unsafe_api`/`@operator`/`@verify` 等）在 `.jn` 可省略**：继续允许省略以沿用 `.jni`，合并时确定性取 `.jni`（零复杂度负担）。
2. **类型别名 / 约束别名 / `Self.Item` 的语义等价展开**：保留“按展开后的声明身份与规范约束集合比较”，不要求字面字符完全一致，保护现有 20+ 条 `E0114-P*` 语料与正常工程便利性。
3. **`trait` 与 `impl Trait for T` 之间的形参改名**：跨接口与实现者的重命名属于正常多态继承机制，保留 `rebindTraitContractExpr`，仅顺手修复主干 `D496`（补齐 const 形参映射）。

---

## 4. 编译器重构架构设计

### 4.1 核心数据结构

#### 1. `GlobalDeclTable`（Phase 1 产出，全程只读）
```ts
export interface GlobalDeclTable {
  readonly scope: ImportScope;                       // 包与导入路径路由
  readonly modules: ReadonlyMap<PkgModKey, BlueprintModuleDecl>;
  readonly declByKey: ReadonlyMap<DeclKey, TopDecl>; // <pkgId>::<mod>:<name> -> 权威声明 AST
  readonly aliases: AliasIndex;                      // 全局类型/约束别名表
}

export interface BlueprintModuleDecl {
  readonly pkgModKey: PkgModKey;
  readonly pkgId: PkgId;
  readonly vis: "pub" | "pkg";
  readonly bpFile: CoreModuleFile;                   // 100% 来自 .jni，已完成 declKey 身份戳的权威声明 AST
  readonly topConsts: ReadonlyMap<string, ConstDecl>;// 供 Phase 2 同模块 @spin if 条件读取
}
```

#### 2. `CanonicalModule`（Phase 2 产出，唯一真值源，入口与依赖完全同构）
- 每个模块（无论入口模块还是依赖模块）在 Phase 2 结束后，**只保留一份 `CanonicalModule`**，彻底废除 `LoadedModule` 上 `bpFile` / `implFile` / `file` 三套 AST 混用。
- 合并由**唯一函数** `compiler/src/module/canonical_merge.ts#buildCanonicalModule(bpDecl, implCore, resolved)` 完成，严格按以下**字段归属真值表**构建（**在 `blueprint_signature` 校验通过之后**运行，而不是在名字解析之前）：

| 声明 / 字段 | 权威来源 | 说明 |
| :--- | :---: | :--- |
| `FnDecl.vis` | `.jni`（私有项取 `.jn`） | 根治 `S11`（`vis` 永不丢失） |
| `FnDecl.attrs`（声明属性） | `.jni`（私有项取 `.jn`） | 根治 `S10①`（`@unsafe_api` / `@operator` / `@verify` 永不丢失） |
| `FnDecl.attrs`（实现属性） | `.jn` | 保留 `@safe` / `@trusted` |
| `FnDecl.isConst` / `isIter` / `isAsync` | `.jni`（已校验一致） | 一致性由 `E0114` 兜底 |
| `FnDecl.typeParams` | `.jni`（Q1 保证与 `.jn` 同名） | 彻底消除 `.jni`/`.jn` 泛型重命名与 `D493`/`S7`/`S8` |
| `FnDecl.params` / `variadic` / `ret` | `.jni`（已校验同名同型） | 含 `declKey` 身份戳 |
| `FnDecl.contracts` | **`.jni`（唯一来源）** | 彻底消除双侧合取、消除 `S9`、消除 `std.math` 漂移 |
| `FnDecl.mask` / `decreases` / `body` | `.jn` | 实现侧专属，合并完整保留 |
| `StructDecl` / `EnumDecl` / `ErrorDecl` / `TraitDecl` / `TypeAliasDecl` | `.jni`（私有项取 `.jn`） | 含完整 `vis` / 字段默认 / `invariant` |
| `ImplDecl`（配对块） | `.jni` 块头 + 关联类型绑定 + 配对方法合并体 + `.jn` 私有辅助方法 | 名字解析之后按规范 `implKey` 精确配对，彻底废除旧 `mergePairedAst` 的“规则 B 盲目兜底” |
| `ConstDecl` / `StaticDecl` | `.jni`（私有项取 `.jn`） | 保持 `E0317` 禁重述 |

### 4.2 关键子系统瘦身与改动点

| 模块 / 文件 | 现状问题 | 重构后改动 |
| :--- | :--- | :--- |
| `compiler/src/module/package.ts` | 解析 `.jni`/`.jn` 时立即运行解析前 `mergePairedAst`；三份 AST 挂在 `LoadedModule` | 拆分为 Phase 0/1 发现与 `.jni` 解析（建 `GlobalDeclTable`）+ Phase 2 按模块独立加载 `.jn`；**删除旧 `mergePairedAst`** |
| `compiler/src/module/canonical_merge.ts`（新增） | 无统一合并点 | **唯一真值源** `buildCanonicalModule`，入口与依赖共用 |
| `compiler/src/frontend/blueprint_signature.ts` | 维护 `?i`/`!j` 位置归一；漏检函数契约、`variadic.name`、`mask`、`async`；存在 `D497` 括号缺陷 | ① 按 Q1–Q5 收紧规则并删减对应冗余代码（若 Q1=A 删位置归一；若 Q4=A 删 ~240 行类型体重述检查；若 Q5=A 删 `buildImAssocView`）；② 顺手修复 `D497`（`ser` 中 `TypeNullable`/`TypeSlice` 括号消歧） |
| `compiler/src/sema/check.ts` | 入口不合并、依赖多次重跑解析 + `withStampRollback` 补齐遍；向各层传递 `allExternalDecls` + `coreBps` + `constFnImplFiles` | 切换为 Phase 2（全模块生成 `CanonicalModule`）→ Phase 3（按 DAG 拓扑序单遍跑完 `spin_weaver` → `decl_check` → `ownership`/`effect` → 写 3 张只读派生表）；**彻底删除 `withStampRollback` 补齐遍** |
| `compiler/src/sema/type_subst.ts` | `resolveEffectiveFnContracts` 拼接 `[...bp.contracts, ...fn.contracts]`；`lookupFnBlueprintDecl` 被多处反复调用 | 合并后 `fnDecl.contracts` 即已含 `.jni` 权威契约，`resolveEffectiveFnContracts` 仅需处理 `trait` 继承契约（并顺手修 `D496` const 形参重绑） |
| `compiler/src/sema/spin_weaver.ts`（`S3-Spin-4`） | 3,713 行中自建 `.jni`/`.jn` 模板合并、自建契约/属性合并、手写 `vis: null`、重复维护 4 处与主干同构逻辑 | ① 删除全部 `.jni`/`.jn` 自拼逻辑，直接消费 `SpinTemplateTable` 中已合并的规范 `FnDecl`（自然根治 **S9 / S10① / S11**）；② 复用主干公共 helper（`tyEquals`/属性过滤/约束匹配/跨模块安全边界校验）；③ 修复剩余 S10②（`@unsafe_api` 跨模块绑定）与 F18–F21 |
| `compiler/src/verify/flow_summary.ts` | 仅含 `FlowImpl` v2 JSON（未含 `EffectSummary`），仅测试调用，主编译器未落盘读写 `.jnsum` | 升级为统一 `ModuleSummary`（`.jnsum` v3：合入 `FlowImpl` + `EffectSummary` + `sig_key` + `jni_abi_hash` + `(gc_policy, build_profile)` + 依赖 Trait 包 `allow_effects` 指纹），补齐落盘写/读/失效校验与 `W0202` 相邻构建差分接入 |
| `compiler/src/backend/{js,c99,lower}` & `compiler/src/fv/` | 多处回头查 `lookupFnBlueprintDecl` 补属性/契约/可见性 | 全部直接读取 `SpunCanonicalModule` 上的权威字段 |

### 4.3 顺带消灭的主干基线缺陷一览

| 台账号 | 级别 | 问题描述 | 本重构如何根治 |
| :--- | :---: | :--- | :--- |
| **`D493`** | 🔴 Major | 普通配对函数 `.jni` 契约因 `const` 形参改名绑定错位 | Q1 禁止配对模板形参改名 + `CanonicalModule` 唯一声明直接从根源消灭 |
| **`D496`** | 🟡 Minor | `trait` 继承契约未重绑 `const` 形参 | 在 `rebindTraitContractExpr` 补 5 行 const 形参映射 |
| **`D497`** | 🔴 Major | `blueprint_signature.ts#ser` 中 `[]? i64` 与 `[](i64?)` 序列化碰撞 | 给 `TypeNullable` 内层复合类型加括号归一（3 行） |
| **`D494`** | 🔴 Major | 泛型类型别名头丢弃实参（`type Pair<T> = ...`） | 独立单点修复（与本重构同期入 `develop`，为 `S3-Spin-4` 清障碍） |
| **`D495`** | 🟡 Minor | `impl` 重叠检查忽略函数参数模态与错误域 | 独立单点修复（同期入 `develop`） |
| **现网 `std.math`** | 🔴 隐藏 Bug | `library/std/math/mod.jn:24` `max_i64` 写错 `ensures result <= b` | Q2 落地立即检出并修复，补齐 `max_i64(9, 3)` 回归断言 |

---

## 5. 分阶段实施路线图与验收门槛

本重构拆分为 **4 个独立可验收的阶段（R1 → R4）**，每阶段独立走 `plan → log → tests → 独立验收` 并合入本地 `develop`，避免大爆炸式改造：

### R1：规范裁定与 `R05 §1` 同步（前置闸门）
- **输入**：用户对 §3 Q1–Q6 的拍板结论。
- **动作**：
  1. 按 `spec_change_sop.md` 撰写轻量提案并同步 `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`（`R05 §1`）；
  2. 更新 `blueprint_signature.ts`（落实 Q1–Q5 + 修复 `D497`）与 `forbid.ts`（如 Q3 禁止 `.jni` 写 `mask`）；
  3. 修复 `library/std/math/mod.jn:24`（并按 Q2/Q4 结论清理 `library/std/` 少量重复声明）；
  4. 同步受影响的 `E0114` / `E0115` / `E0317` / `E0501` / `E0511` 语料并补充正反例（若 Q6 选 6A/6B，用一次性工具脚本为 `compiler/tests/` 中 659 个无 `.jni` 多文件测试夹具自动补齐 `.jni` 蓝图存根）；
  5. 顺手收口 `D494` / `D495` / `D496`。
- **准出门禁**：`regress.ts` 全绿、`c99_diff` 全绿、`tsc` 零错、独立验收通过。

### R2：前端两阶段解析与 `CanonicalModule` 统一重构（核心架构）
- **动作**：
  1. 在 `compiler/src/module/` 实现 Phase 1 `GlobalDeclTable` 与 `canonical_merge.ts#buildCanonicalModule`；
  2. 改造 `module/package.ts` 与 `sema/check.ts`：入口与依赖统一走 Phase 1 → Phase 2（独立 `.jn` 解析 + 校验 + `CanonicalModule`）→ Phase 3（DAG 拓扑序单遍分析 + 产出 `ModuleSummaryTable` / `ComptimeFnTable`）；
  3. 升级 `verify/flow_summary.ts` 为统一 `.jnsum` v3（合入 `FlowImpl` + `EffectSummary` + 缓存失效指纹），并按评审决定接通磁盘 `.jnsum` 落盘与缓存验真（`R05 §3.4`）；
  4. 删除旧 `mergePairedAst`、删除 `sema/check.ts` 的 `withStampRollback` 补齐遍；
  5. 清理 `resolveEffectiveFnContracts` 中的双侧契约合取以及后端/FV 冗余的 `lookupFnBlueprintDecl` 回查。
- **准出门禁**：
  - 全部编译期与运行期测试（`regress`、`c99_diff`、`fv`、`ffi`、全量语料）100% 通过；
  - 新增架构不变量自检测试：验证“修改模块 B 的 `.jn` 私有函数或未导出体不触发模块 A 的 Phase 1/2 声明表变化”、“入口模块与依赖模块经由同一 `buildCanonicalModule` 产出同构 `FnDecl`”；
  - 独立验收通过（重点做 `E0114` / 跨模块 / 多 `impl` / `const fn` / `@verify` / `@unsafe_api` 留出探针）。

### R3：`S3-Spin-4` 重置基线与 `spin_weaver.ts` 瘦身收尾
- **动作**：
  1. 将 `develop`（含 R1 + R2）合入 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`；
  2. 删除 `spin_weaver.ts` 中全部手写 `.jni`/`.jn` 模板合并逻辑，改为直接接入 Phase 3 的 `SpinTemplateTable`（消费 `CanonicalModule` 规范声明）；
  3. 将 `spin_weaver.ts` 与主干重复的 4 处逻辑收口到共享 helper；
  4. 修复 S10②（`@unsafe_api` 跨模块解析）、F18（`is` 模式 `alphaStack`）、F19（`import c` 别名限定）、F20/F21（效果推导）、D9 变异单测缺口；
  5. 开启**全新 `agy-code` 会话**（不复用原 10-turn 臃肿上下文），并以多文件蜕变器 `meta_spin_pkg.ts` 纳入自检门禁。
- **准出门禁**：122/122 留出探针全绿、单文件 + 多文件蜕变器全绿、独立验收 `PASS`。

### R4：验收与收口
- 合入本地 `develop`，登记并关闭台账 `D493`–`D497`，更新 `plan.md` 与 `MEMORY.md`（推送仍等待用户指令）。

---

## 6. 风险、兼容性与回滚策略

1. **最大风险点 — 入口模块 `.jni` 与 `.jn` 的 `span` 坐标定位**：
   - 合并成 `CanonicalModule` 后，函数签名来自 `.jni`（`span` 在 `.jni`），函数体来自 `.jn`（`span` 在 `.jn`）。
   - **对策**：`FnDecl` 本身已分别承载声明头 `span` 与 `body.span`（且每个语句/表达式自带精确 `span`）；对依赖模块 `E0114` 诊断落点已在 Phase 2 合并**之前**报在 `.jn` 上，合并后报错定位只增不减；若个别后端/诊断按 `fn.span.file` 判断所属文件，显式改读 `fn.declFile` / `fn.body?.span.file`（并在 R2 加单测覆盖）。
2. **风险点 — `@spin if` 顶层引入的新 `import` 依赖边**：
   - `.jn` 顶层 `@spin if` 选中分支里可能包含额外的 `import`（只存在于 `.jn`，不存在于 `.jni`）。
   - **对策**：Phase 1 先加载全部 `.jni` 及其 `import` 闭包；Phase 2 解析并裁剪 `.jn` 后，若发现新的包内/已声明依赖 `import`，触发增量补载该目标的 `.jni` 到 `GlobalDeclTable`，并在进入 Phase 3 之前对完整依赖图做一次 DAG 环检测（`E0502`）。
3. **风险点 — 无清单单文件模式与内存中差分测试（`corpus.ts`）**：
   - 单文件内存编译（直接传 `source` + `blueprint` 字符串，无磁盘路径）必须走同一套 Phase 1 → Phase 2 → Phase 3 入口，不能另起炉灶。
   - **对策**：`GlobalDeclTable` 与 `buildCanonicalModule` 均以纯内存 `ModuleFile` 为输入，物理文件装载仅作为外层适配器。
4. **回滚策略**：
   - R1 与 R2 严格分批提交，各自保持测试全绿；若 R2 发现意外边界问题，不影响 R1 已落地的规范收紧与缺陷修复。

---

## 7. 评审清单（请用户与评审方逐项确认）

请对以下 6 项给出裁定意见（或在评审中补充修改意见）：

1. **Q1（模板形参名严格一致）**：是否同意收紧为全部配对声明（`fn`/`impl`/`struct`/`enum`/`trait`/`type`）的类型形参、常量形参、`...T` 包形参逐位同名？
2. **Q2（函数 `requires`/`ensures` 契约）**：选 **2A**（对齐 `struct invariant`：`.jn` 可省略，写则须一致，禁新增）还是 **2B**（彻底单源：配对函数契约只能写在 `.jni`，`.jn` 禁重复写）？
3. **Q3（`FnDecl` 遗漏字段）**：是否同意 `variadic.name` 须同名、`mask [...]` 明确归属 `.jn` 实现侧（禁写 `.jni`）、`async` 两侧一致？
4. **Q4（`.jn` 重述 `struct`/`enum`/`error`/`trait`/`type`）**：选 **4A**（对齐 `const`/`static` 统一禁重述，报 `E0317`，砍掉 ~240 行代码）还是 **4B**（保留允许重述，仅收紧模板形参名）？
5. **Q5（`impl` 关联类型绑定 `type Item = T`）**：选 **5A**（允许 `.jn` 省略以沿用 `.jni`，不再报 `E0511`）还是 **5B**（维持两侧都写）？
6. **Q6（无 `.jni` 的纯 `.jn` 对外导出）**：选 **6A**（全面禁止无 `.jni` 写 `pub`/`pkg` 与被 `import`，入口脚本直接用私有 `fn main()`，Phase 1 实现 100% 纯 `.jni` 解析）、**6B**（同 6A 但额外豁免 `pub fn main`）还是 **6C**（维持兼容抽声明头）？
7. **Q7（`.jnsum` 落盘范围与节奏）**：是否在 **R2** 中同步升级 `.jnsum` v3（`FlowImpl` + `EffectSummary`）并接通构建期磁盘落盘/缓存验真，还是拆成 **R2a（内存 `ModuleSummaryTable` + v3 Schema）+ R2b（磁盘 `.jnsum` 缓存读写与增量失效测试）**？
8. **两阶段架构（Phase 0–4）与实施顺序（R1 → R2 → R3 → R4）**：是否有遗漏的语言特性或需要调整的边界？

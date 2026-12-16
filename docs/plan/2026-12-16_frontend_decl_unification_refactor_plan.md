# 编译器前端声明统一与两阶段解析重构计划（v2 · 已评审拍板）

> **日期**：2026-12-16
> **状态**：**已评审拍板**（2026-12-16 经独立只读评审 `claude-acceptance` Opus High 评审，用户按评审推荐完成 Q1–Q8 全部拍板并修订为 v2；后续按 `R0 → R1a/R1b → R2a/R2b/R2c → R3 → R2d` 分批立项实施，规范正文随 `R1a` 依 `spec_change_sop.md` 同批切换）
> **关联背景**：`B-20261215-s3-spin-4`（`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 暂停复盘）、基线缺陷 `D493`–`D497`、`library/std/math/mod.jn` 现网漏检缺陷
> **定位**：基于已拍板的 `.jni` / `.jn` 配对规范收紧（Q1–Q8），将前端重构为“**Phase 1 纯 `.jni` 全局声明表 → Phase 2 三段式 `.jn` 解析、全局依赖屏障、配对校验与唯一权威合并（`CanonicalModule`）→ Phase 3 全部已装载模块按 DAG 拓扑序单向语义分析、纺纱与派生表**”，从根源消灭多套 AST 并存、跨文件契约重绑定/合取、入口与依赖管线分裂，以及 `spin_weaver.ts` 重复造轮子引发的连环回归。

---

## 1. 背景与问题根源

在 `S3-Spin-4`（`@spin fn` / `@spin for` / `.spun/` 管线）历经 4 轮验收返工后，复盘定位到问题并非局部修补遗漏，而是**规范与编译器前端存在四处结构性债**：

1. **现行规范允许配对 `.jni` / `.jn` 的模板形参改名（`R05 §1`）**：值形参禁止改名以供契约按名织入，但类型形参、`const` 形参与 `impl` 形参却允许改名（按位置归一）。这直接导致 `.jni` 的契约/声明头无法与 `.jn` 函数体直接共享作用域，被迫在多处做 AST 级 alpha 重绑定——既引发了 `S3-Spin-4` 的 `S7`、`S8`、`F15`，也在 `develop` 主干普通函数中暴露出 **🔴 Major 基线缺陷 `D493`**。
2. **函数 `requires` / `ensures` 契约缺少 `E0114` 校验且后端做双侧合取**：
   - `struct invariant` 已由 `blueprint_signature.ts` 严格执行“`.jn` 可省略，若写须一致，禁单方面新增（`E0114`）”；
   - 但函数契约完全没有纳入 `blueprint_signature.ts` 检查，后端 `resolveEffectiveFnContracts` 直接拼合 `[...bp.contracts, ...fn.contracts]`。
   - **现网实锤缺陷**（已双线核实）：`library/std/math/mod.jni:12-13` 声明 `max_i64` 为 `ensures result >= a && result >= b`，而配对的 `library/std/math/mod.jn:23-24` 误写为 `ensures result >= a && result <= b`——编译器静默放行并将其合取，导致 `max_i64(9, 3)` 运行期契约崩溃。
3. **前端没有在入口处产出唯一一份权威合并 AST，且入口模块与依赖模块管线分裂**：
   - 依赖模块在 `module/package.ts#mergePairedAst` 中于**名字解析之前**做了一次粗糙拼接（丢 `.jn` 侧泛型名、丢 `.jn` 侧 `mask` 与 `decreases`、丢精确配对块里的 `.jn` 私有关联 `const`），同时在 `LoadedModule` 上保留 `bpFile` / `implFile` / `file` 三份 AST；
   - 入口模块从未合并，且被 `check_file.ts:102-107` 按段重解析、被 `check.ts:341-373` 靠位置对齐两棵树、被 `backend/js/run.ts:1163-1167` 运行时再次解析依赖；
   - `sema/check.ts` 被迫反复对依赖模块重跑解析与定型，并用 `withStampRollback` 写补齐遍避免污染入口 `declKey`。
4. **`@spin fn` 放大了上述分裂**：`spin_weaver.ts` 需要把跨模块模板展开、改名（`__jn_spin$...`）并生成 `.spun/`（内存产物，仅 `build` 默认落盘）源码文本再重解析；在缺乏唯一权威合并声明的前提下，它不得不自建模板合并逻辑，Rework 3 刚修完 `S7`（改用原始 `.jn` 体）就立刻回归丢失 `.jni` 的 `@unsafe_api`（`S10`）、丢 `.jni` 契约（`S9`）与丢失可见性导致跳过 `invariant`（`S11`）。

---

## 2. 核心设计原则：两阶段解析与 `.jn` 隔离模型

### 2.1 规范前提：`.jn` 文件之间互相不可见

依据 `R05 §1`、`R05 §3.4`（三平面契约：`.jni` + `.jn` + `.jnsum`）以及本计划已拍板的 **Q6 / Q8**：
- 在包模式下，每个对外导出或被 `import` 的模块**必须具备配对 `.jni`**，其全部公开/包内接口（`pub` / `pkg` 类型、Trait、对外可见类型的 `fn drop` 与对外 `impl Trait`、签名、声明属性、霍尔契约）**100% 定义在 `.jni`**；
- `.jn` 只承载函数体、实现属性（`@safe`/`@trusted`）、`mask`、`decreases` 与模块私有辅助定义；
- 模块 `A` 的 `a.jn` 在名字解析层面只能看到：① 自身配对的 `a.jni`；② 其 `import` 的其他模块的 **`.jni`**；绝看不到 `b.jn` 的任何私有声明或函数体；
- `.jni` 蓝图永久禁止 `@spin if`（`R19 §2.1`），因此 **Phase 1 可以 100% 纯读 `.jni`**，不打开任何 `.jn` 文件即可构建全局声明表；
- `.jn` 顶层的第一类 `@spin if`（`R19 §2.3`）仅引用本模块声明视图（本模块 `.jni` + 本模块 `.jn` 顺序前序已显露的 `const` / `const fn` / `struct` / `enum` / 别名 / 固有 const 方法，引用跨模块常量时失败关闭），因此各 `.jn` 的解析与裁剪（Phase 2a）完全彼此独立、天然支持并行。

### 2.2 跨模块实现信息的 3 类只读派生表（沿 DAG 拓扑序单向传递）

虽然在名字解析与配对校验阶段各 `.jn` 互相隔离，但语义分析与编译期展开阶段需要 3 类跨模块派生工件，均在被依赖模块完成 Phase 3 后写入只读派生表，**绝不让调用方直接裸读未合并的 `dep.jni`/`dep.jn`**：

| 派生表 | 规范出处 | 为什么需要 | 结构与隔离口径 |
| :--- | :--- | :--- | :--- |
| **`ModuleSummaryTable`（`.jnsum` 平面）** | `R05 §3.4`、`R04 §5.1`、`R09 §4.1` | 跨模块借用流 `FlowImpl` 与效果摘要 `EffectSummary` 不写在 `.jni`，由被依赖 `.jn` 自动推导 | 按依赖 DAG 拓扑序产出并写入只读表；采用 `.jnsum` v3 统一 Schema（含 `FlowImpl` + `EffectSummary` + 稳定键 + 完整失效指纹）；**本机构建缓存可直接加载，外来发布包摘要按 `R05 §3.4` 必须重推比对**。先在 `R2b` 落地内存表与 v3 Schema，磁盘落盘读写放 `R2d` |
| **`ComptimeFnTable`** | `R19 §3` | 跨模块调用 `pub`/`pkg const fn`（含 `.jni` 顶层 `pub const X = dep.f(3)`）需运行其常量体 | **分两层**：`exports`（`pub`/`pkg` 条目供下游按名查找）+ `closure`（内部可达的私有传递闭包：私有 helper、`const`、`struct`、`enum`、显式 `Eq` 与 const 方法）；`closure` 仅给 `ConstEval` 使用，**不进入下游名字解析** |
| **`SpinTemplateTable`** | `R19 §5`（随 `S3-Spin-4` 落地） | 跨模块调用 `@spin fn` 需在调用点实例化并生成 `.spun/` 内存产物（仅 `build` 默认落盘） | **分两层**：`exports`（已合并规范模板 `CanonicalModule` 声明头 + 体）+ `closure`（内部可达私有传递闭包，含定义模块 `declRefs` 与别名视图）；`closure` 仅给 `spin_weaver` 使用，**不进入下游名字解析** |

### 2.3 目标编译管线总览（Phase 0 → Phase 4）

```mermaid
flowchart TD
    P0["Phase 0: 包清单与模块发现（磁盘与内存适配器统一）\n读 Tapestry.toml / 扫描模块目录 / 铸造 pkgId、vis、allow_effects 与 [ffi]"]
    P1["Phase 1: 100% 纯 .jni 解析 -> 只读 GlobalDeclTable\n1a. 仅解析全部 .jni（不打开任何 .jn）\n1b. 统一写 declKey 身份戳，建立 facadeExports、implIndex 与 implFilterFor\n    .jni 顶层 const 初值标为未求值（推迟至 Phase 3）"]
    P2A["Phase 2a: 逐个 .jn 独立并行解析与裁剪\n仅传本模块 .jni 声明视图 + 本 .jn 增量视图，执行第一类 @spin if 裁剪"]
    P2B["Phase 2b: 全局依赖屏障\n1. 将裁剪后新露出的 .jn 私有 import 补载目标 .jni 到不动点（含 std 挂载）\n2. 统一构建全图依赖边并校验 E0502（禁环）/ E0504 / E0505"]
    P2C["Phase 2c: 逐个模块并行名字解析、配对校验与权威合并\n1. 查 GlobalDeclTable 做 resolveModule 与 E0114 / E0115 / E0317\n2. buildCanonicalModule(m.jni, m.jn) -> 唯一 CanonicalModule\n3. 并入 .jni trait 默认方法体；jenny_test 挂为独立 TestUnit"]
    P3["Phase 3: 全部已装载模块按 DAG 拓扑序自底向上语义分析与纺纱\n对每个模块 m（毒化模块直接填保守摘要）:\n1. 名字解析 + decl_check 第 1 轮（含依赖 const fn 的 ConstEval 与 .jni const 求值）\n2. 纺纱工作表（消费 SpinTemplateTable；无模板调用点跳过；实例试定型发现嵌套调用）\n3. 有展开时对新模块重跑 resolve + decl_check 第 2 轮（两轮诊断去重合并）\n4. 所有权与效果分析（消费 ModuleSummaryTable；trait 默认体与主模块统一处理）\n5. 登记本模块 ModuleSummary / ComptimeFnTable / SpinTemplateTable（含私有闭包）"]
    P4["Phase 4: 后端与形式化验证\nmono / jrt / C99 / fv / unsafe_boundary / jenny_test\n全部只消费唯一 SpunCanonicalModule（零二次查 .jni、零重解析）"]

    P0 --> P1 --> P2A --> P2B --> P2C --> P3 --> P4
```

**与现行管线的本质区别**：
- **现行**：解析期仓促 `mergePairedAst` → 保留 `bpFile`/`implFile`/`file` 三份 AST → 入口被重解析多份且不合并 → `check.ts` 补齐遍 + `withStampRollback` → `spin_weaver` / `jrt` / `C99` / `fv` 各自回查 `.jni` 拼契约与属性。
- **重构后**：`GlobalDeclTable`（100% 纯 `.jni`）→ 全局屏障后产出唯一同构 `CanonicalModule` → Phase 3 正确五步顺序（先 `decl_check` 第 1 轮再纺纱）覆盖全部已装载模块 → 拓扑序单向产出 3 张只读派生表 → 后端零回查。

### 2.4 前向调用、递归、毒化模块与嵌套展开保证

1. **调用目标尚未算出 `FlowImpl` 时（沿用现行成熟引擎）**：
   - **跨模块**：模块依赖图严格无环（`E0502`），Phase 3 按拓扑逆序自底向上计算；无体外部纯蓝图或未装载外部依赖回退仅由 `.jni` 签名决定的保守 **`FlowContract(sig)`**（失败关闭）。
   - **同模块前向调用**：`verify/ownership/flow.ts#runOwnership` 先建调用图跑 **Tarjan SCC**，按逆拓扑序分析（被调优先），与书写先后无关。
   - **同模块自递归 / 互递归（含环 SCC）**：从格底 $\bot$ 单调迭代至最小不动点（`cap <= 256` 轮），触顶未收敛则**失败关闭**回退 `FlowContract(sig)`；`dyn Trait` / 函数值 / 泛型约束调用同样走 `FlowContract(sig)`。
2. **调用 `@spin fn` 时目标是否可能尚未解析**：
   - **不会**。`@spin fn` 绝不在语法解析期展开；Phase 2 已把全包及依赖的全部模块合并为 `CanonicalModule`，Phase 3 在 `decl_check` 第 1 轮推出调用点具体实参类型（`inst`/`callee`）后，才进入 `weaveSpinModule`。
   - 嵌套/递归 `@spin fn` 通过 **BFS 工作表 + 实例试定型 + `(defModKey, owner, fnName, canonicalTypeArgs)` 去重表**迭代至不动点，受 `MAX_SPIN_INST_DEPTH = 32` 与单模块实例数硬上限保护（超限报 `E0355`）。依赖模块自身的 `@spin fn` 调用在依赖模块那一轮展开，跨模块实例化归调用方 `.spun`（`impl` 可见性取“调用方 ∪ 模板定义模块”）。
3. **非导入闭包模块与“毒化”模块处理（取代旧补齐遍）**：
   - Phase 3 遍历**全部已装载模块**（不只是导入闭包），确保析构事实与 `W0309` 统计不遗漏；
   - 对 4 类异常模块定义明确的**毒化状态**：① 解析失败、② `E0114`/`E0115`/`E0317` 失败、③ 命中 `E0109` 门禁、④ 处于 `E0502` 依赖环中——毒化模块登记保守摘要（`FlowContract` + 开放效果标记 + `status = "reported" | "gated"`），阻断级联伪报错，彻底废除旧 `withStampRollback` 补齐遍。
4. **`.jni` 中的 `trait` 默认方法体与 `jenny_test`**：
   - `trait` 默认方法体随 `TraitDecl` 直接并入定义模块的 `CanonicalModule`，在定义模块的 Phase 3 统一完成定型、纺纱与摘要产出（修复现行单独跑一遍且未纺纱的割裂）；
   - `jenny_test` 围栏作为独立的 **`TestUnit`** 挂载在模块上，使用合并后的模块作用域（天然可见同模块私有项，`R05 §2.1`）在测试模式检查与执行，**不进入 `GlobalDeclTable` 与 `.jnsum`**。

---

## 3. 已拍板的规范收紧裁定汇总（2026-12-16 用户确认）

> **执行纪律**：以下 Q1–Q8 已由用户按独立评审推荐全部拍板；现行规范文本（`R03` / `R04` / `R05` / `R08` / `R15` / `R19`）在 **R1a / R2a** 实施时按 `spec_change_sop.md` 与编译器及语料同批切换，不在计划提交中抢改现行规范。

### 3.1 决策矩阵（Q1–Q8 全量拍板）

| 编号 | 议题 | 拍板结论 | 核心口径与关键实现约束 | 影响面与落地阶段 |
| :--- | :--- | :---: | :--- | :--- |
| **Q1** | **模板形参名严格一致** | **A（严格同名）** | 所有配对声明（`fn`/`impl`/`struct`/`enum`/`trait`/`type`）的类型形参、常量形参、`...T` 包形参须逐位**同名**，改名报 `E0114`（修改 `R05` L20/L23/L31）。**注意**：`impl` 配对键仍保留位置归一（`blueprint_signature.ts:267`），确保改名精确报在形参上而非误报“找不到配对 `impl`” | 4～5 个专测改名的 `E0114-P*` 转为反例；`library/` 零影响。**落地：R1a** |
| **Q2** | **函数 `requires` / `ensures` 契约** | **2B（仅 `.jni` 写，与 Q4=4A 联动）** | 已在 `.jni` 声明的公开/包内函数，其 `requires`/`ensures` **仅允许写在 `.jni`**，`.jn` 重复写报 `E0114`（例外：仅存于 `.jn` 的私有函数、trait 继承契约规则不变）。合并后契约 100% 唯一取自 `.jni`，取消双侧合取；`E0108` 与 `@verify` / FV 统一读合并后契约 | 清理 `std/{math,mem,net}/mod.jn` 共 6 个函数的重复契约（`std/math/mod.jn:24` Bug 在 **R0** 立即先修）。**落地：R1a** |
| **Q3** | **`FnDecl` 遗漏字段收口** | **A（补齐收口 + `decreases`）** | ① `variadic.name`（`...args: T`）须同名；② `mask [...]` 明确归属 `.jn` 实现侧（写 `.jni` 报 `E0105`，合并保留 `.jn` 的 `mask`；函数头写 `mask [Unsafe]` 时明确 `E0611` 与 `E0105` 优先级不双报）；③ `async` 与 `isSpin` 对齐 `const`/`iter` 两侧一致；④ 合并补齐 `.jn` 的 `decreases` | 全仓未搜到 `.jni` 函数头写 `mask`，破坏面极小。**落地：R1a（检查）+ R2a（合并）** |
| **Q4** | **`.jn` 重述无体声明（`struct`/`enum`/`error`/`trait`/`type`）** | **4A（统一禁重述，报 `E0317`）** | 对齐 `const`/`static`，禁止 `.jn` 重述 `.jni` 已声明的类型/特征/别名，统一报 `E0317`；**规范明文写明取代既有 `D196`/`D197`/`D211` 裁定**（`R05` L23–L26）。删掉 `blueprint_signature.ts` ~240 行重述比对逻辑 | 清理 `std/{fs,io,net,process}` 5 处重述；逐条清点并更新 `E0114-P7/P8/P21` 及测“重述不一致”改报 `E0317` 的 `E0114-N*` 语料（单文件 `invariant` 教学示例不受影响）。**落地：R1a** |
| **Q5** | **`impl` 关联类型绑定 `type Item = T`** | **5A（禁重述、自动沿用 `.jni`，与 Q4=4A 联动）** | 已在 `.jni` `impl` 声明的 `type Name = T`，`.jn` 不再重复写（重述报 `E0317`），合并自动沿用 `.jni` 绑定且不报 `E0511`（更新 `R05` L27 与 `R03` L15），并删除 `blueprint_signature.ts#buildImAssocView` | 依赖入口合并，**落地：R2a**（不在 R1 写临时补丁） |
| **Q6** | **无 `.jni` 的纯 `.jn` 对外导出** | **6A + 6A-2** | **包模式**：无配对 `.jni` 的 `.jn` 禁止声明 `pub`/`pkg`（报 `E0115`，扩展 `E0115` 登记文字到无配对模块）且禁止被其他模块 `import`（报 `E0501`）；入口脚本直接写私有 `fn main()`（无需 `.jni`）。由此 **Phase 1 实现 100% 纯 `.jni` 解析**。<br>**无清单单文件模式**：本就不可被 `import`、不进全局表，允许写 `pub` 以保留单文件 `invariant` / 规范示例（`R05` / `R19`） | `library/`（78/0）与 `benchmarks/`（25/0）零影响；包内 659 个多文件测试夹具在 **R1b** 用脚本机械补 `.jni` 并逐例比对诊断（含 `E0519` 语料）。**落地：R1a + R1b** |
| **Q7** | **`.jnsum` v3 落盘节奏** | **拆分推进（R2b 内存 + R2d 磁盘）** | 先在 `R2b` 完成内存 `ModuleSummaryTable`、`.jnsum` v3 Schema（`FlowImpl` + `EffectSummary`）与稳定键改造；磁盘 `.jnsum` 读写、失效验证与增量缓存排在 **R2d**（`R3` `S3-Spin-4` 之后），不阻塞主线 | 风险可控，不拖慢 `S3-Spin-4` 收尾。**落地：R2b + R2d** |
| **Q8** | **仅写在 `.jn` 里的 `impl` 与析构钩子 `fn drop`** | **对外可见类型必须在 `.jni` 声明** | 对 `.jni` 中声明的对外可见类型：其 `fn drop(own self)` 析构钩子、以及实现对外可见 Trait（含内建 Trait）的 `impl Trait for T`，**必须在 `.jni` 声明**，只在 `.jn` 出现即报错（`R0` 确定具体诊断码 `E0115`/`E0114`）；私有辅助方法与实现 `.jn` 私有 Trait 的 `impl` 仍留在 `.jn` | 全仓实测影响极小：`drop` 仅在 `.jn` **0 处**，对外 `impl Trait` 仅在 `.jn` **仅 2 个测试文件**（`E0203-N36`、`E0207-P27`）。**落地：R2a** |

### 3.2 明确**不收紧**的边界（保护表达力与存量语料）

1. **可见性（`pub`/`pkg`）与声明属性（`@unsafe_api`/`@operator`/`@verify` 等）在 `.jn` 可省略**：继续允许省略以沿用 `.jni`，合并时确定性取 `.jni`。
2. **类型别名 / 约束别名 / `Self.Item` 的语义等价展开**：保留“按展开后的声明身份与规范约束集合比较”，保护现有 20+ 条 `E0114-P*` 语料。
3. **`trait` 与 `impl Trait for T` 之间的形参改名**：属于接口与实现者的正常多态继承，保留 `rebindTraitContractExpr`，仅在独立单中修复 `D496`（补 const 形参映射）。

---

## 4. 编译器重构架构设计

### 4.1 核心数据结构与字段归属真值表

#### 1. `GlobalDeclTable`（Phase 1 产出，100% 纯 `.jni`，全程只读）
```ts
export interface GlobalDeclTable {
  readonly scope: ImportScope;                                     // 包与导入路径路由
  readonly modules: ReadonlyMap<PkgModKey, BlueprintModuleDecl>;   // 100% 来自 .jni
  readonly declByKey: ReadonlyMap<DeclKey, TopDecl>;               // <pkgId>::<mod>:<name> -> 权威声明
  readonly aliases: AliasIndex;                                    // 全局类型/约束别名表
  readonly edges: ReadonlyMap<PkgModKey, readonly TypedImportEdge[]>;// 区分 source: "jni" | "jn"（Phase 2b 补全）
  readonly facadeExports: ReadonlyMap<PkgModKey, FacadeExportMap>; // pub import 门面重导出索引
  readonly implIndex: GlobalImplIndex;                             // 跨包/包内 impl 索引
  readonly implFilterFor: (modKey: PkgModKey) => ImplVisibilityFilter;
  readonly pkgGrants: ReadonlyMap<PkgId, PkgGrantInfo>;            // allow_effects / [dependencies] 配额 / [ffi]
}

export interface BlueprintModuleDecl {
  readonly pkgModKey: PkgModKey;
  readonly pkgId: PkgId;
  readonly vis: "pub" | "pkg";
  readonly bpPath: string;
  readonly bpFile: CoreModuleFile;                                 // 100% 来自 .jni，已完成 declKey 戳
  readonly constEvalStatus: "unevaluated";                         // .jni 顶层 const 推迟至 Phase 3 求值
}
```
> **说明**：Phase 2a 做 `@spin if` 裁剪时，不再仅传 `topConsts`，而是传入完整的本模块 `.jni` 声明视图 + 本 `.jn` 顺序前序的增量视图（支持本模块 `const fn`、`struct`、`enum`、别名与固有 const 方法，引用跨模块常量时失败关闭）。

#### 2. `CanonicalModule`（Phase 2c 产出，唯一真值源，入口与依赖完全同构）
由唯一函数 `compiler/src/module/canonical_merge.ts#buildCanonicalModule(bpDecl, implCore, resolved)` 在 `blueprint_signature` 校验通过之后构建，严格按以下**完整字段归属真值表**：

| 声明 / 字段 | 权威来源 | 说明 |
| :--- | :---: | :--- |
| 模块身份（`pkgId` / `pkgModKey`）与两侧文件路径（`bpPath` / `implPath`） | 装载器 | 供跨文件 `span` 与诊断归属判定 |
| `import` / `import c` | 两侧并集（去重并保留来源） | 区分 `.jni` / `.jn` 来源以支持 `E0504`/`E0505` 与 `spin_weaver` |
| `pub import` | `.jni` | 门面重导出只认蓝图 |
| `FnDecl.vis` / 声明属性 / `isConst` / `isIter` / `isAsync` / `isSpin` | `.jni`（私有项取 `.jn`） | 根治 `S10①`、`S11` |
| `FnDecl.typeParams` / `params` / `variadic` / `ret` | `.jni`（Q1/Q3 保证逐位同名） | 含 `declKey` 戳，根治 `D493`/`S7`/`S8` |
| `FnDecl.contracts` | **`.jni`（唯一来源，Q2=2B）** | 私有函数取 `.jn`；彻底消除双侧合取与 `S9` |
| `FnDecl.attrs`（实现属性 `@safe`/`@trusted`）/ `mask` / `decreases` / `body` | `.jn` | 实现侧专属，合并完整保留（修复旧合并丢 `mask`/`decreases`） |
| `StructDecl`（含私有字段布局 / 默认值 / `invariant`）/ `EnumDecl` / `ErrorDecl`（含变体文案）/ `TypeAliasDecl` | `.jni`（私有项取 `.jn`） | Q4=4A 禁 `.jn` 重述 |
| `TraitDecl`（含 `trait` 默认方法体） | `.jni`（私有 trait 取 `.jn`） | 默认体随定义模块进入 Phase 3 统一检查与纺纱 |
| `ImplDecl`（配对块）：属性、约束、`delegate`、关联类型绑定、公开关联常量 | `.jni` | Q5=5A 关联类型绑定自动沿用 `.jni`；名字解析后按规范键精确配对，废除旧“规则 B 兜底” |
| `ImplDecl`（配对块）：私有关联常量与私有辅助方法 | `.jn` | 修复旧合并遗漏私有关联 `const`（M10） |
| 仅 `.jn` 有的 `impl` | 按 Q8 | 对外可见类型的 `fn drop` 与对外 `impl Trait` 必在 `.jni`；私有类型或私有 Trait 的 `impl` 保留 `.jn` |
| `ConstDecl` / `StaticDecl` | `.jni`（私有项取 `.jn`） | 保持 `E0317` 禁重述 |
| `jenny_test` 围栏 | 独立 `TestUnit` | 挂在模块上，共享合并作用域（可见私有项），不进 `GlobalDeclTable` 与 `.jnsum` |

### 4.2 `.jnsum` v3 规范（R2b 内存与 Schema，R2d 磁盘落盘）

1. **封闭失效指纹清单**（缺一不可；损坏或字段非法一律按未命中处理，修复现行 `flow_summary.ts:157-158` 静默取缺省值）：
   - `schemaVersion = 3`、`compilerVersion`；
   - 本模块 `.jni` 内容哈希 + 经 `@spin if` 裁剪后的 `.jn` 内容哈希；
   - 全部直接依赖模块的 `.jnsum` 摘要哈希；
   - 目标配置（`target_os` / `target_arch` / `target_endian` / `targetPtrBytes`）；
   - `gc_policy` 与 `build_profile`（覆盖 `debug` / `release` / `test`，对齐 `R19 §4`）；
   - 关联 Trait 定义包的 `allow_effects` 授权指纹。
2. **`FlowImpl` 稳定化**：
   - 键从“依赖入口的唯一名表”改为 **`declKey` + 规范 `impl` 键**（换入口不变，修复 M15）；
   - 摘要令牌从形参名改为 **形参序号**（解决 `sigKey` 不含形参名导致的令牌失配，修复 M14）。
3. **`EffectSummary` 序列化字段清单**（打破全包闭世界假设，改用稳定键）：
   - 能力标签集合与域局部标签；
   - `boundCalls`、`setCalls`（类型形参按序号记录）；
   - `dropCalls`、`typeDropEff` 及泛型钩子条件（原始 σ `dropFacts` 以 `Block` 身份为键，仅限模块内使用，不跨模块序列化）；
   - 析构提供包、标准库标签来源、`mask [Unsafe]` 授权点；
   - 诊断引入点、显式“开放 / 未知”标记（未知接收者/未知实例化/`any` 析构由调用方按开放标记展开，或取 Trait 定义包 `allow_effects` 上界）；
   - 闭包效果已并入外层函数，不单列；
   - 顺手修复 `effect_inferencer.ts:1872, 1929` 的 16/64 轮硬上限未收敛不报错隐患（改为收敛或触顶失败关闭，先写探针登记台账）。
4. **缓存校验口径（对齐 `R05 §3.4`）**：
   - 本机构建缓存命中有效指纹可直接加载；
   - 外来发布包携带的 `.jnsum` 在消费/入库时必须重推并比对一致。

### 4.3 全仓模块改造与清理清单

| 模块 / 文件 | 现状问题 | 重构后改动 |
| :--- | :--- | :--- |
| `compiler/src/module/package.ts` | 解析期运行不成熟的 `mergePairedAst`；三份 AST 并存；仅支持磁盘装载 | 拆分为 Phase 0/1 装载器 + Phase 2a/2b/2c；提供纯内存装载适配器（替代 `corpus.ts:115-158` 自解析与 `check.ts` `pkg === null` 分支）；**删除旧 `mergePairedAst`** |
| `compiler/src/module/canonical_merge.ts`（新增） | 无统一合并点 | 唯一真值源 `buildCanonicalModule`，入口与依赖同构 |
| `compiler/src/frontend/blueprint_signature.ts` | 漏检函数契约、`variadic.name`、`mask`、`async`；~240 行类型体重述逻辑；`buildImAssocView`；`D497` | 落实 Q1–Q6、Q8 规则，删除重述比对与 `buildImAssocView`（保留 `impl` 配对键位置归一）；修复 `D497` |
| `compiler/src/sema/check.ts` & `check_file.ts` | 入口被 `check_file.ts:102-107` 按段重解析、`check.ts:341-373` 位置对齐两棵树；`withStampRollback` 补齐遍 | 切换至 Phase 1 → 2a/2b/2c → 3（五步顺序，覆盖全已装载模块 + 毒化状态）；**删除重解析、位置对齐与 `withStampRollback` 补齐遍** |
| `compiler/src/sema/type_subst.ts` | `resolveEffectiveFnContracts` 做双侧契约合取；多处反复 `lookupFnBlueprintDecl` | 删除双侧契约合取（仅保留 trait 继承契约）；独立单修复 `D496` |
| `compiler/src/verify/flow_summary.ts` & `effect_inferencer.ts` | 仅 `FlowImpl` v2 JSON（未含 `EffectSummary`）；静默取缺省值；闭世界 `FnDecl` 对象键；16/64 轮不报错 | 升级 `.jnsum` v3 稳定键与显式开放标记（`R2b`），磁盘读写与失效验真（`R2d`）；修 16/64 轮失败关闭 |
| `compiler/src/verify/ffi/unsafe_boundary.ts` | 依赖 `pairedBlueprints` 查 `.jni` 授权属性，仅对主文件查 `E0112`/函数头 `mask` | 改读 `CanonicalModule`，保证每类诊断唯一不双报且落点仍在书写处 |
| `compiler/src/backend/c99/{context,emit_domains}.ts` | `@safe` 按 `ModuleFile.span.file` 建索引但按节点 `span.file` 查（合并后跨文件查不到，M11） | 改按每个作用域自身 `coverSpan.file` 建索引 |
| `compiler/src/backend/js/run.ts` | 运行时再解析依赖（L1163-1167）及按文件身份查（L1081） | 删除运行时重解析，改消费统一 `SpunCanonicalModule` 与 `declKey` |
| 其他文件/对象身份消费点（M12） | `verify/spec_purity.ts`、`verify/gc/{gc_cycle_graph,gc_policy}.ts`、`resolve/stamp_package.ts`、`fv/call_graph.ts`、`frontend/module_scope.ts`、`jenny_cli.ts`、`tools/solver_diff.ts` | 统一迁移至 `declKey` / 各自节点 `span.file`，消除对未合并 `bpFile`/`implFile` 分离的隐含假设 |
| `compiler/src/sema/spin_weaver.ts`（`R3`） | 3,713 行自拼 `.jni`/`.jn` 模板、重复实现 4 处主干逻辑 | 接入 Phase 3 `SpinTemplateTable`（含私有闭包），删除自拼逻辑，复用主干公共 helper，修复 S10② 与 F18–F21 |

### 4.4 关联基线缺陷精准台账（与工作树台账核齐）

| 台账号 | 级别 | 准确问题描述 | 解决路径与关闭时机 |
| :--- | :---: | :--- | :--- |
| **`D493`** | 🔴 Major | 普通配对函数 `.jni` 契约因 `const` 形参改名绑定错位 | `R1a`（Q1 消除触发条件）→ `R2c`（删除双侧合取彻底关闭） |
| **`D494`** | 🔴 Major | 指向已实例化泛型的类型别名（如 `type B = Bx<bool>`）丢失泛型实参 | 独立单按台账关闭条件修复（可与 R1 并行） |
| **`D495`** | 🟡 Minor | `impl` 重叠检查忽略函数参数模态与错误域 | 独立单按台账关闭条件修复（可与 R1 并行） |
| **`D496`** | 🟡 Minor | `trait` 继承契约未重绑 `const` 形参 | 独立单在 `rebindTraitContractExpr` 补 const 形参映射 |
| **`D497`** | 🔴 Major | `blueprint_signature.ts#ser` 对全部复合类型内层序列化缺括号消歧（不限于 `[]? i64` vs `[](i64?)`） | `R1a` 按台账关闭条件完整修复 |
| **现网 `std.math`** | 🔴 隐藏 Bug | `library/std/math/mod.jn:24` `max_i64` 误写 `ensures result <= b` | **`R0` 立即修复**并补 `max_i64(9, 3)` 回归断言 |

---

## 5. 分阶段实施路线图与验收门槛

每阶段均走完整 `plan → log → tests → 独立验收` 并合入本地 `develop`，台账随对应单验收即关闭（不积压到最后）：

| 阶段 | 内容 | 关键准出门禁 |
| :--- | :--- | :--- |
| **R0（前置清障）** | 1. 将 S3-Spin-4 工作树中的 `D493`–`D497` 台账与复现探针迁回 `develop`；<br>2. 立即修复 `library/std/math/mod.jn:24` Bug 并补断言；<br>3. 核定 Q8 诊断码归属（`E0115` 或 `E0114`）与 Q3 函数头 `mask [Unsafe]` 的 `E0611`/`E0105` 优先级 | `regress` 全绿、台账同步完成 |
| **R1-1（测试夹具机械迁移，前置 R1-2）** | 用一次性脚本为包内 659 个无 `.jni` 多文件测试夹具自动补齐 `.jni` 存根（单独提交，不与逻辑改动混杂；**必须先于 R1-2 合入**，确保 R1-2 开启 Q6 检查器时全量回归直接绿） | 逐例比对迁移前后诊断码与落点（重点核查 `E0519` 语料），全量回归 100% 一致 |
| **R1-2（规范与检查器）** | 按 `spec_change_sop.md` 同步 `R05`/`R15`/`R04` 规范，落实 **Q1–Q4、Q6** 检查器逻辑，修复 **`D497`**，清理 `library/std/` 5 处类型重述与 6 处重复契约，同步受影响的 `E0114`/`E0317` 语料 | `regress --full`、`c99_diff`、`formal_check` 全绿；独立验收通过；关闭 `D497` |
| **并行独立单** | 独立修复 **`D494`**、**`D495`**、**`D496`**（按各自台账关闭条件），可与 R1a/R1b 并行 | 各自复现探针与回归全绿，验收即关闭对应台账 |
| **R2a（统一装载与 `CanonicalModule`）** | 落地 Phase 1（100% 纯 `.jni` `GlobalDeclTable`）、Phase 2a/2b/2c、`canonical_merge.ts#buildCanonicalModule`、纯内存装载适配器、**Q5（关联类型绑定沿用）** 与 **Q8（对外类型 `drop`/`impl Trait` 须在 `.jni` 声明）**；删除旧 `mergePairedAst`、`check_file.ts` 重解析与 `buildImAssocView` | **新旧管线影子对拍**（诊断、`FlowImpl`、效果集逐项比对，差异全解释）；独立验收通过 |
| **R2b（Phase 3 新顺序与内存派生表）** | 落地 Phase 3 正确五步顺序（先 `decl_check` 第 1 轮再纺纱）、全部已装载模块遍历 + 毒化状态（删 `withStampRollback` 补齐遍）、`trait` 默认体合并、`jenny_test` `TestUnit`、内存 `ModuleSummaryTable`（`.jnsum` v3 Schema + 稳定键 + `EffectSummary` 显式开放标记 + 16/64 轮修复）、`ComptimeFnTable`（含私有闭包） | `regress --full`、`formal_check`、新种子 fuzz、`patch_census`；**换入口 / 换模块顺序 / 换并行度结果确定性一致**；**3 GB 内存机器实测耗时与峰值内存**；独立验收通过 |
| **R2c（后端与 FV 清理回查）** | 清理 `resolveEffectiveFnContracts` 双侧契约合取、后端/FV/C99 `@safe`（`coverSpan.file`）/`unsafe_boundary`/`run.ts` 重解析与 `.jni` 回查与 M12 文件身份消费点 | 全量门禁 + 跨文件 `@safe`/`@unsafe_api`/`@verify` 专项回归；独立验收通过；**彻底关闭 `D493`** |
| **R3（`S3-Spin-4` 新分支移植收尾）** | 从 R2c 后的 `develop` **新开干净分支**移植 `S3-Spin-4`（不把大改后的 `develop` 反向合进旧分支）；删除 `spin_weaver.ts` 自拼 `.jni`/`.jn` 逻辑并接入 `SpinTemplateTable`（含私有闭包），抽共享 helper，修复 S10② 与 F18–F21；开启全新 `agy-code` 会话并以 `meta_spin_pkg.ts` 纳入自检 | 122/122 留出探针全绿、单文件 + 多文件蜕变器全绿、独立验收 `PASS` |
| **R2d（磁盘 `.jnsum` 缓存）** | 接通 `.jnsum` v3 磁盘落盘、封闭指纹失效校验、本机构建缓存直接加载、外来包重推验真与 `W0202` 差分（排在 R3 之后，不阻塞 `S3-Spin-4`） | 缓存命中/失效/篡改/跨目标/跨 `gc_policy` 专项矩阵 + 独立验收通过 |

---

## 6. 风险与防线

1. **合并模块含两个文件的节点（跨文件 `span` 与行号身份陷阱）**：
   - 合并后的 `CanonicalModule` 中，声明头 `span.file` 在 `.jni`，函数体 `span.file` 在 `.jn`。任何按 `ModuleFile.span.file` 建表、按节点 `span.file` 查表或按单文件行号去重的逻辑（如 C99 `@safe`、`spec_purity`、`gc_policy`、`unsafe_boundary`）都必须改造为按 `declKey` 或各自作用域 `coverSpan.file` 索引。
   - **防线**：R2a/R2c 强制加“配对 `.jni` + `.jn` 跨文件 `@safe` / `@unsafe_api` / `@verify` / `E0112`”端到端回归 + 新旧管线影子对拍。
2. **Phase 2 裁剪新露出 `import` 的不动点收敛**：
   - Phase 2a 裁剪可能引入原本不在 `.jni` 导入图中的新依赖模块（含 `std`）。
   - **防线**：Phase 2b 全局屏障循环补载新露出目标的 `.jni`（若该目标还有未裁剪 `.jn` 私有依赖，仅需该目标 `.jni` 即可供当前模块做 Phase 2c 名字解析，待其自身进入 Phase 2a/2b 再补全全图），在进入 Phase 2c 前统一判 `E0502`/`E0504`/`E0505`。
3. **无清单单文件与内存测试适配器**：
   - 严禁为单文件或 `corpus.ts` 保留平行代码路径；Phase 0 提供统一内存适配器，使磁盘包、无清单单文件、内存差分测试走同一条 Phase 1 → 4 主干。
4. **回滚策略**：
   - `R0`、`R1a`、`R1b`、`R2a`、`R2b`、`R2c`、`R3`、`R2d` 严格分单独立验收合入，任何阶段发现意外边界均可单点回退，不影响前置已验收成果。

---

## 7. 评审与拍板记录

- **2026-12-16 独立架构评审（`claude-acceptance` Opus High，只读）**：初稿结论 `REVISE_BEFORE_RULING`，提出 B1–B5、M1–M20、S1–S4 与 Q1–Q8 推荐方案。
- **2026-12-16 全仓 Q8 实测核查**：对外可见类型 `fn drop` 仅在 `.jn` 为 **0** 处；对外 `impl Trait` 仅在 `.jn` 全仓仅 **2** 处测试文件（`E0203-N36`、`E0207-P27`）。
- **2026-12-16 用户拍板**：全部采纳评审推荐（**Q1=A、Q2=2B、Q3=A、Q4=4A、Q5=5A、Q6=6A+6A-2、Q7=拆 R2b/R2d、Q8=对外类型 `drop`/`impl Trait` 必在 `.jni` 声明**），并按全部 12 条修订项更新本计划为 **v2**。

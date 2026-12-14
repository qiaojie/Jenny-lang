# 任务日志：T-20261123-s2-3-1a-arena-gate-typing

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 批次 `B-20261122-s2-wave1` 第 2 单，交接单 [`T-20261123-s2-3-1a-arena-gate-typing.md`](../../handoff/T-20261123-s2-3-1a-arena-gate-typing.md)
- **分支与起点：** 工作分支 `orch/T-20261123-s2-3-1a-arena-gate-typing`（起点 `c3a6d5aa`，分叉自 `f7741b2f`；当前 `origin/develop` 为 `549e706d`）
- **前置依赖：** `T-20261122-s2-3-0-arena-spec`（已合入 `develop` `51625ff8`）

---

## 0. 设计卡总览（改什么 / 不改什么）

### 本单改什么（`IMPLEMENTING` 阶段）
1. **P-33 §9 `ArenaStorable` 同批切换（规范级别 A）：** 规范卷（`next/00` §1.7.1、`next/01` §1.1 / §1.1.1 / §1.2 / §4.1 / §4.3、`next/04` §6.2、`next/08` `E0327`/`E0343`/`E0513`/`E0515`、`next/10`）、真值源（`library/builtin/marker.jni` 声明 `@builtin(marker_trait, auto_derive = "true") pub trait ArenaStorable: TrivialCopy {}`；`library/builtin/arena.jni` 仅给 `BumpArena` 的 4 个泛型切片方法加 `<T: ArenaStorable>`）、生成物（`builtin-sync`、`diag-sync`）、编译器（`predicates.ts` 仅删 `FROZEN_STORABLE` 及其 3 处引用并改 `paramAnswer("arenaStorable")`、`USER_ALLOWED_SUPERTRAIT_MARKERS` 加入 `ArenaStorable` 与 `E0105` 提示、`bounds.ts`/`type_utils.ts`/`check.ts` 约束落点与泛型别名展开去重优先级）、P-33 状态行与提案总表、P-33 §9.6 全部 13 行正反例语料与 `predicates` 单测两处翻转。
2. **放开无品牌 Arena 与语句级 `@safe` 门禁：**
   - 仅放开**无品牌** `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`、`new arena(a) T { … }`、`BumpArena`、`ArenaError` 与语句级 `@safe`（`AnnotatedStmt`，同步更新 `next/00` 附录 A 与 `ebnf_sync.ts` 并跑 `grammar-sync`、`next/09` `@safe` 行注记）。
   - **已核实可精确分离门禁（无需 `NEED_HUMAN`）：** `syntax/types/index.ts` 中 `TypeRef` 携带 `brand: string | null`，只放 `brand === null`；`TypeBrand` 门禁原样保留，故 `BumpArena<'a>`、`arena('a) …`、`arena('a)? …` 等品牌形态继续报 `E0109`。
3. **补全无品牌 Arena 定型、肯定式兼容与规则：**
   - 接入 `BASE_BUILTIN_INDEX`（唯一真值源 `arena.jni`，宿主键为 `"arena T"` / `"arena(mut) T"` / `"arena str"` / `"arena []T"` / `"arena(mut) []T"`，零平行方法表）；清零全部 5 处无品牌 `gated` 跳过点，保留品牌跳过点给 1b。
   - `compat.ts` 改成肯定式：`arena` 与其他存储域互转报 `E0345`；裸值进 `arena` 位仅允许 `null`（C15 同口径），其余报 `E0345`；`arena X` 进 `X` 位（含 `arena str → str`）按 `next/04 §4.1`/`§6.5` 报 **`E0216`**（提示 `p.get()?`），非 `E0329`/非 `E0345`。
   - 落地 `E0323`、`E0324`、`E0325`、`E0327`/`E0515`/`E0513`/`E0343`、`E0328`、`E0329`（临时失败关闭 `TEMP(T13)`，精确覆盖直接访问 6 类而不误伤指针方法/子切片/`get_mut()?.f` 等）、`E0331`、`E0202`（同函数派生借用存活时域所有者重绑定/`drop`/覆写）、`E0345`（`==`/`!=` 值混写、切片下标路径不窄化）、`W0204`、`W0306`、`W0307`。
   - 统一函数级与语句级 `@safe` 消警与 `W0307` 至单一后处理入口 `verify/safe_attr.ts`（先单独成一刀将 `W0201` 从 `curSafe` 迁移到 `safe_attr.ts` 并做零漂移校验，再启用 `W0307`）。
   - 语料更新：`E0112-N16`～`N18` 按 S2.3-0 返工复核 §6 拆成一种写法一文件并去 `E0109`；`E0109-N7/N8/N12/N13/N14` 改测仍 deferred 的 `ChannelError`；`E0109-N17` 退役/改测仍 deferred 构造；`E0109-N18` 去 `E0203` 留 `E0109`；`E0322-N1` 改 `mode: known`（归 1b），`E0322-P1` 补 `@safe` 保持 `gap`/`expect: -`；8 个既有 `run` 语料（`E0202-N34`、`E0227-N5/N19/N23/N26/N31/N34/N36`）`expect` 补 `W0307`，`E0112-P2`/`E0202-P18` 改写成真实消警用法。

### 本单不改什么
- 品牌一切形态与规则（`BumpArena<'a>`、`arena('a) …`、`narrow_to()`、`E0321`/`E0303`/`E0330`/`E0332`/`E0333`/`E0334`/`E0340`、品牌配对 `.jni`）：留 **1b**。
- kill 点实例化溯源与直接访问免检证明（放宽 `TEMP(T13)` `E0329`）、`E0322`（返回/外存局部 `BumpArena` 产物）：留 **1b**。
- `jrt` 运行时与 `backend/js/gen.ts` 的 Arena 执行代码（`KR`、活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`）：留 **`S2.3-2`**，所有正例语料标 `exec: skip`。
- `D127` 其余项（`TreeOnly`、`DomainBound`、`E0213`、`typeid<T>`、外层 `T?`）、`D232`（泛型 `T?` 实例化为 `arena? U`）、`D236`、`D241`/`D166`。
- 不改编排器、钩子脚本，不对 `ownership_checker.ts` 或 `gen.ts` 做无关重构。

---

## 1. 台账扫描（坑 5）

关键词检索范围：`docs/ledger/compiler.md` 与 `docs/ledger/spec_gap_ledger.md` 中所有开放条目（检索词：`arena` / `Arena` / `BumpArena` / `品牌` / `brand` / `ArenaStorable` / `@safe` / `E032` / `W0204` / `W0306` / `W0307` / `D127` / `D232`）。

| 台账与编号 | 摘要 | 归属判定 | 理由与本单动作 |
| :--- | :--- | :--- | :--- |
| `compiler.md` **`D127`**（开放） | 两阶段清单残余：原含 `ArenaStorable`、`TreeOnly`、`DomainBound`、`E0213`、`typeid<T>`、外层 `T?` | **本单部分处理（收窄）** | P-33 §9 将 `ArenaStorable` 移出两阶段清单；本单落地后在 `D127` 状态列末尾追加收窄记录，其余项留后续批次 |
| `compiler.md` **`D126`**（开放） | ① `handle`/`borrow` × `dyn`/`fn` 矩阵文案；② `type_wellformed` 等对各存储域载荷校验矩阵 | **本单处理 ② 中 `arena`/`arena(mut)` 行** | 本单落实无品牌 `arena`/`arena(mut)` 的 `E0323`/`E0327`/`E0304`/`E0203` 豁免矩阵；① 及 `gc`/`raw`/`shared` 行保留开放，状态列末尾追加进度 |
| `compiler.md` **`D232`**（开放） | 泛型 `T?` 实例化为 `handle?`/`dyn?`/`arena?` 的第 2 层实例化点漏报 | **不归本单** | 交接单明确排除（仅处理源码直接写出的无品牌 `arena?` `E0331`） |
| `compiler.md` **`D146`**（开放） | `jrt` 元组 `borrow(mut)` 运行期细节 | **不相关** | 属 `handle`/`jrt` 运行时，与无品牌 Arena 前端定型无关 |
| `compiler.md` **`D241`**（开放，Minor） | `@spin` 放在语句头抛 `TyCoverageError`（与 `D166` 配对） | **不归本单** | 交接单明确排除；本单仅放开 `@safe` 附着的 `AnnotatedStmt` 门禁，不动 `@spin` |
| `compiler.md` **`D233`**（已关闭 `ec116205`） | `borrow_cfg` / `ownership_checker` 不透明类型只读前置修补 | **前置已满足** | 已在 `develop` 关闭，本单须把无品牌 `arena` 族从“不透明占位”升级为正式 `CoreType` 建模，避免 `arena(mut) []T` 误报 `E0106`（见 §6 先红 `R-E0325`） |
| `compiler.md` `D25` / `D113` / `D125` / `D128` / `D195` / `D202`、`spec_gap_ledger.md` `G-13` | 均已关闭 | **无需动作** | 核实全部处于关闭态 |
| `compiler.md` 临时措施表当前最大号 **`T12`** | 现役仅 `T12`（元组自动特征归纳，待 P-29 退役） | **本单新增 `T13`** | 本单登记 **`T13`**（`TEMP(T13)`：无品牌 `arena` 直接访问 6 类失败关闭 `E0329`，退役时点 `1b`） |

---

## 2. 全链路触点清单与无平行表核对（SOP §4.2）

### 2.1 管线全链路触点逐项核对

| 阶段 | 文件与符号 | 处置 | 具体变更与约束 |
| :--- | :--- | :--- | :--- |
| **门禁（类型头）** | `compiler/src/syntax/types/index.ts:22-35` | **只放无品牌** | `TypeRef` 规则改为：`c === "arena" ? (n as { brand: string \| null }).brand !== null : (c !== "heap" && c !== "handle" && c !== "borrow")`；`TypeBrand` 规则原样不动（`BumpArena<'a>` 仍报 `E0109`） |
| **门禁（`new` 表达式）** | `compiler/src/syntax/new_expr/index.ts:121-125` | **只放无品牌** | `NewExpr` 规则豁免 `ctor === "arena"`（若 `a` 为 `BumpArena<'a>`，其声明处已由 `TypeBrand` 报 `E0109`） |
| **门禁（语句级 `@safe`）** | `compiler/src/syntax/core_stmt/index.ts:157-164`、`compiler/src/grammar/ebnf_sync.ts:151`、`docs/design/specs/next/00_syntax_and_control_flow.md:674` | **改** | 移除 `AnnotatedStmt` 的 `E0109` 门禁规则；从 `WHOLE_DEFERRED_PRODUCTIONS` 移除 `"AnnotatedStmt"` 并去掉 `next/00` 附录 A 的 `deferred` 注释，运行 `grammar-sync`（否则 `feature_gate.ts:95-102` `validateGateRules` 失败）；保留 S2.3-0 已实现的语句级 `@safe` 6 类白名单与 `E0112` 校验 |
| **延迟名单及其全部下游** | `compiler/src/verify/predicates.ts:131,140,142`、`compiler/src/sema/builtins.ts:53`、`compiler/src/resolve/resolver.ts:78,80,87`、`compiler/src/verify/type_wellformed.ts:75,82` | **改（逐处收口）** | ① `predicates.ts:131` `DEFERRED_HOSTS` 删除 `"BumpArena"`；`:140` `DEFERRED_ERRORS` 删除 `"ArenaError"`；② `predicates.ts:142` **`BUILTIN_ERRORS` 显式补入 `"ArenaError"`**（同 `"HandleError"`），保证 `arenaStorable`/`needsDrop`/`classifyStorage` 等谓词仍视 `ArenaError` 为内建错误；③ `builtins.ts:53` `STAGE2_OPENED_ERRORS` 加入 `"ArenaError"`；④ `resolver.ts:78,80,87`：`PRELUDE_TYPES` 已含 `"BumpArena"` 并展开 `...STAGE2_OPENED_ERRORS`（`"ArenaError"` 自动从 `TYPE_POSITION_BUILTINS` 升格进 prelude）；移出 `DEFERRED_HOSTS` 后，`BumpArena` 靠 `library/builtin/arena.jni` 内建声明（经 `BASE_BUILTIN_INDEX.declStructs["BumpArena"]` 与 `BUILTIN_HOSTS` / `PRELUDE_TYPES`）解析，且不盖过用户本地/导入同名类型（以 `h05_arena_names_five_dims` 期望 0 诊断作回归）；⑤ `type_wellformed.ts:75,82` 消费 `DEFERRED_HOSTS`/`DEFERRED_ERRORS`，移出后裸 `BumpArena` 与 `ArenaError` 自动不再报 `E0109`，`BumpArena<'a>` 仍由 `TypeBrand` 门禁报 `E0109` 且 `:86-88` 继续校验品牌实参位 |
| **真值源与生成物（P-33 §9）** | `library/builtin/marker.jni`、`library/builtin/arena.jni`、`compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts`、`diagnostics/registry.gen.ts` | **改（同批切换）** | ① `marker.jni` 按 P-33 §9.2 原文写 `@builtin(marker_trait, auto_derive = "true") pub trait ArenaStorable: TrivialCopy {}`，经 `bound_alias.ts` 传递闭包自动获得 `TrivialCopy` 与 `NonView`（确保 P-33 §9.6 第 9 行复制 `T` 不报 `E0211`）；② `arena.jni` **仅给 `BumpArena` 的 4 个泛型方法**（`alloc_slice`/`alloc_slice_fill`/`alloc_slice_mut`/`empty_slice`）加 `<T: ArenaStorable>`（P-33 §9.3/§9.7）；**不给** `ArenaRef`/`ArenaMutRef`/`ArenaSlice`/`ArenaMutSlice` 的 struct 或 impl 加约束（类型位置检查的唯一落点在 `bounds.ts` `walkTypes`/`checkRefCtorInnerBoxable`，避免违反 §9.3 去重口径而双报 `E0515`/`E0327`）；③ 同步跑 `builtin-sync` / `diag-sync` / `grammar-sync` |
| **名字解析与超 trait 白名单** | `compiler/src/syntax/core_decl/index.ts`、`compiler/src/frontend/rd_parser.ts` / `forbid.ts`、`compiler/src/verify/decl_check/decl_rules.ts` | **改** | `USER_ALLOWED_SUPERTRAIT_MARKERS` 加入 `"ArenaStorable"`（连同 `E0105` / `E0513` 提示文案）；`impl ArenaStorable for T` 报 `E0513`；`dyn ArenaStorable` 报 `E0343`（8 项标记特征） |
| **内建方法与特征索引** | `compiler/src/sema/builtin_index.ts:176-188,392-401`（`remapHost`、`builtinHostKeyAndArgs`） | **改（单一真值源）** | `builtin_index.ts:176-188` 的 `remapHost` 由 `@builtin(syntax = "...")` 推导宿主键，故 `builtinHostKeyAndArgs` 对无品牌 `t.ctor === "arena"` 映射为真实语法宿主键：**`"arena str"`、`"arena []T"`、`"arena(mut) []T"`、`"arena(mut) T"`、`"arena T"`**（带品牌仍返回 `null`）。`lookupBuiltinMethod`/`lookupBuiltinTraitImpl`/`checkBuiltinTraitImplBounds` 直接消费 `arena.jni`，**零平行表** |
| **类型良构检查** | `compiler/src/verify/type_wellformed.ts` | **改** | 豁免 `arena []T` / `arena(mut) []T` 不报 `E0203`（视图载荷豁免）；保留 `arena T?` / `arena (T?)` 报 `E0304`；无品牌 `arena(mut) str` → `E0323`；无品牌 `arena? T` / `arena? []T` / `arena(mut)? []T` → `E0331`；具体类型 `arena T`/`arena []T` 的 `ArenaStorable` 校验 → `E0327`（按 P-33 §9.5 与 `E0304`/`E0305`/`E0515` 去重优先） |
| **谓词判定（P-33 §9.2）** | `compiler/src/verify/predicates.ts:117,311-313,519,661` | **改（精确两处）** | **不**改写为 `TrivialCopy ∧ ¬IsView`（P-33 §9.2 明确复用现有结构归纳，因 `raw U`/`void`/`never` 是 `TrivialCopy` 却不满足 `ArenaStorable`）。精确只改两处：① 删除 `FROZEN_STORABLE` 及其全部引用（`:117` 定义、`:519` `arenaStorable` 分支、`:661` `classifyStorage` 分支），`Vec<T>` 自然落入 `WHITE_BOX` 返回 `NO`（`classifyStorage` 已在 `:660` 命中 `WHITE_BOX` 判 `unique`）；② `:311-313` `paramAnswer("arenaStorable", bounds)` 改为 `bounds.has("ArenaStorable") ? YES : NO` |
| **兼容矩阵（肯定式）** | `compiler/src/verify/decl_check/compat.ts:95,106,117,146` | **改（肯定式收口）** | ① `:95`（`want.ctor !== act.ctor` 原静默返回 `OK`）：任一侧为无品牌 `arena` 时改成肯定式——跨存储域（如 `heap T ↔ arena T`、`handle T ↔ arena T`）一律返回 `null`（`E0345`）；同为无品牌 `arena` 时只认同形态一致、`arena(mut) T → arena T`（零警告）、`arena(mut) []T → arena []T`（发 `W0306`）；反向只读→可写报 `E0324`；其余返回 `null`（`E0345`）；② `:106`（裸值进 `arena` 位，原 `gated` 跳过）：无品牌 `arena` 仅允许 `null`（C15 同口径），其余裸值返回 `null`（`E0345`）；③ `:117`（`act.ctor === "arena"` 进非引用位，原静默返回 `OK`）：比照 `HeapUnbox`（`:122-125`）改肯定式——`arena X` 进匹配的 `X` 位（含 `arena T → T`、`arena str → str`、`arena []T → []T`）按 `next/04 §4.1`“显式解引用”与 `§6.5`“读取”行报 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**（fix 提示 `p.get()?`），**不是 `E0329`，也不是 `E0345`**；与 `act.inner` 不相容的裸类型（如 `arena Node → i64`）报 `E0345`；值与 `arena` 混写 `E0345` 仅用于 `==`/`!=`（及不相容位置）；④ `:146`（`compat/brand`）：保留 `gated` 给 1b |
| **定型与约束** | `compiler/src/verify/decl_check/{bounds,type_utils,call_sig,member_access,synth,check,codes}.ts`、`compiler/src/verify/bound_alias.ts` | **改（核心逻辑入 `verify/arena/`）** | ① `bounds.ts`/`type_utils.ts`：`arena T` 要求 `Boxable + ArenaStorable`（唯一类型位置落点），`arena []T` 仅要求 `T: ArenaStorable`（不要求 `Boxable`）；泛型参数 `<T: Boxable + TrivialCopy>` 缺 `ArenaStorable` 报 `E0515`；泛型别名展开按 P-33 §9.5 保持 `E0327`/`E0515`/`E0305` 优先级；② `call_sig.ts`（`placeCallType`/`lvalueType`）：扩展 `get_mut()?` 支持 `arena(mut) T` 与 `arena(mut) []T`（支持 `a.get_mut()?.succ = b` 与 `s.get_mut()?[i] = v`），只读 `arena T`/`arena []T` 写入或调 `mut self` 报 `E0324`；③ `synth.ts`/`check.ts`：`new arena(a) T { … }` 定型为 `arena(mut) T`（查 `a: BumpArena`、`T: Boxable + ArenaStorable`）；`==`/`!=` 身份比较（与值类型混写报 `E0345`，提示 `*p`/`p.get()?`；无品牌 C15 规范化 `Eq`、禁 `Hash`）；`s[i]` 与经 `arena` 胖指针字段路径禁可空窄化；无品牌直接访问 6 类由 `verify/arena/` 报 `E0329`（`TEMP(T13)`，详见 §5 FC-1） |
| **借用 CFG 与所有权** | `compiler/src/verify/borrow_cfg/{types,build}.ts`、`compiler/src/verify/ownership_checker.ts` | **改（薄钩子）** | ① `borrow_cfg/types.ts`：为无品牌 5 种 `arena` 与 `BumpArena` 补正式 `CoreType` 建模（`BumpArena`：`unique`/`NeedsDrop`、`hasUnknown = false`、`isView = false`；无品牌 `arena` 族：`trivial`、`hasUnknown = false`、`isView = false`）；② `borrow_cfg/build.ts`：保留 `AnnotatedStmt` 的 `@safe` span；③ `ownership_checker.ts`：单刀迁移移除 `curSafe` 并接入 `verify/arena/` 钩子实现 `E0325`/`E0328`/`E0202`/`W0204`/`W0306` |
| **跳过点审计（逐处清单见 §2.1a）** | `compiler/src/verify/skip_audit.ts`、`context.ts:565,630`、`unprovable.ts:84`、`compat.ts:106,146`、`ownership_checker.ts:1117,2754,3646` | **逐处清零无品牌，保留品牌至 1b** | 详见下方 **§2.1a 逐处清单** |
| **效应推断 / 覆盖守卫** | `compiler/src/verify/effect_inferencer.ts`、`compiler/src/verify/ty_coverage.ts` | **核实/补齐** | 确认 `AnnotatedStmt` 在 `effect_inferencer.ts` 中透明递归内部语句；确认 `TypeRef(ctor="arena")` 与 `AnnotatedStmt` 在 `ty_coverage.ts` 中无 `TyCoverageError` 泄漏 |
| **JS 参考执行后端** | `compiler/src/backend/js/gen.ts` | **不改** | Arena `jrt` 运行时归属 `S2.3-2`；本单正例语料一律 `exec: skip` |
| **单测与门禁测试** | `compiler/tests/c1_gate/run_tests.ts`、`compiler/tests/predicates/run_tests.ts` | **改** | `c1_gate` 翻转无品牌 `arena` 与 `AnnotatedStmt` 为放开、断言品牌 `arena('a)`/`BumpArena<'a>` 仍报 `E0109`；`predicates` 翻转 `Vec<i64>` 与无约束 `T` 的 `arenaStorable` 预期 |

#### §2.1a `gated` 跳过点逐处清单与 `skip_gate --census` 目标

| 跳过点（文件:行号） | 符号与触发条件 | 处置（1a 无品牌 / 1b 品牌） | 对应验证反例（1a 必须真实报码，不许 `gated` 跳过） |
| :--- | :--- | :--- | :--- |
| `decl_check/context.ts:565`（消费点 `context.ts:630` `deferredOwnerIn`、`unprovable.ts:84`） | `DEFERRED_CTORS` 原含 `"arena"` | **改（只放无品牌）：** 从 `DEFERRED_CTORS` 移除 `"arena"`，在 `deferredOwnerIn` 与 `unprovable.ts:84` 中改为仅当 `t.ctor === "arena" && t.brand !== null` 时判 `[S2.3]` `gated`（留 1b）；无品牌 `arena` 不再跳过 `E0339`/`E0345` | `fn f(n: arena Node) { val x = n.no_such() }` 必报 `E0339`；`val x: i64 = n.get()?`（类型不符）必报 `E0345` |
| `decl_check/compat.ts:106` | `want.ctor !== "heap"`（裸值进引用位 `compat/ref`） | **改（只放无品牌）：** 无品牌 `want.ctor === "arena" && want.brand === null` 走肯定式兼容（仅允许 `null`，其余报 `E0345`）；带品牌 `arena('a)` 保留 `gated`（留 1b） | `fn f(x: Node) { val p: arena Node = x }` 必报 `E0345` |
| `decl_check/compat.ts:146` | `compat/brand`（`TypeBrand`） | **保留到 1b：** 品牌实参兼容归 1b | `fn f(a: BumpArena<'a>) {}` 仍由 `TypeBrand` 门禁报 `E0109` |
| `verify/ownership_checker.ts:1117` | `bind-ann`（`ty.kind === "unknown"` 免归类） | **改（只放无品牌）：** `borrow_cfg/types.ts` 为无品牌 5 种 `arena` 与 `BumpArena` 建模后不再为 `unknown`，绑定初始化式走真实 `consumeInit`；品牌/`gc`/`shared`/`raw` 保持 `unknown`/`gated` | `var a: BumpArena = BumpArena.new(64); drop a; val p: arena Node = new arena(a) Node { kind: 1 }` 必报 `E0201`（不再因 `bind-ann` 跳过） |
| `verify/ownership_checker.ts:2754` | `E0214`（`if (deferredIn(b.ty))` 跳过宿主字段移出） | **改（只放无品牌）：** 无品牌 `arena` 与 `BumpArena` 不再落入 `deferredIn`；从含 `BumpArena` 宿主结构体拆出 `BumpArena` 字段走真实 `E0214`；品牌/`gc`/`shared` 保持 `gated` | `struct Hold { a: BumpArena, k: i64 } fn f(own h: Hold) { val x = own h.a }` 必报 `E0214` |
| `verify/ownership_checker.ts:3646` | `E0221`（`drop` 目标 `hasUnknown` 跳过） | **改（只放无品牌）：** 无品牌 `arena` 为 `trivial`（非 `hasUnknown`），`drop` 无品牌 `arena` 胖指针走真实 `E0221`；`BumpArena` 为 `unique` 允许 `drop`；品牌/`gc`/`shared`/`raw` 保持 `gated` | `fn f(p: arena Node) { drop p }`、`fn g(s: arena str) { drop s }` 必报 `E0221` |

- **`skip_gate --census` 基线实测与目标：**
  - 当前起点实测（`HEAD c3a6d5aa`，`allowVnext = false`）：`1927` 单元（`542` 接受），`gated = 37`（`36` 条 `[S3.4]` + `1` 条 `E0221` 属 `E0517-P2.jn`，`acc = 1`），`capability = 68`（`acc = 0`）。
  - 实施后预期（**目标值，待实测**）：全部无品牌 Arena 语料转 `run` 并新增 P-33 §9.6 / 五维 / 同构语料后，**`gated/S2.3`（无品牌）= `0`**，总 `gated` 不上升（`<= 37`），被接受单元 `capability` = **`0`**。

### 2.2 `library/builtin/arena.jni` 29 个固有方法 + 10 个特征实现逐条核对与消费点

经逐条核对 `library/builtin/arena.jni:55-160`、`next/04` 与 `next/10`，**全部方法签名与规范一致，无冲突**；`narrow_to` 不在 `arena.jni` 中（归 1b）。按 P-33 §9.3/§9.7，**仅给 `BumpArena` 的 4 个泛型切片方法补 `<T: ArenaStorable>`**，不给 `ArenaRef`/`ArenaMutRef`/`ArenaSlice`/`ArenaMutSlice` 的 struct 或 impl 加约束。

| 语法宿主键（`remapHost` 产出） | `arena.jni` 固有方法（共 29 个） | `arena.jni` 特征实现 | 本单消费点（全部经 `BASE_BUILTIN_INDEX`，零平行表） |
| :--- | :--- | :--- | :--- |
| `"BumpArena"`（6） | `new(cap: isize) -> BumpArena`、`alloc_str(self, s: str) -> arena str`、`alloc_slice<T: ArenaStorable>(self, src: []T) -> arena []T`、`alloc_slice_fill<T: ArenaStorable>(self, n: isize, fill: T) -> arena(mut) []T`、`alloc_slice_mut<T: ArenaStorable>(self, src: []T) -> arena(mut) []T`、`empty_slice<T: ArenaStorable>(self) -> arena(mut) []T` | — | `decl_check/call_sig.ts` 查 `BASE_BUILTIN_INDEX.methods["BumpArena"]`；`bounds.ts` 校 4 个泛型方法的 `<T: ArenaStorable>`（泛型缺约束 `E0515`，具体类型非法 `E0327`） |
| `"arena T"`（3） | `get(self) -> T ! ArenaError`、`get_opt(self) -> T?`、`eq(self, other: arena T) -> bool` | `Eq`、`Clone`（`clone` 来自 `Clone` impl） | `builtinHostKeyAndArgs` 映到 `"arena T"`；`get`/`get_opt` 产出 `T ! ArenaError`/`T?`；调 `get_mut`/`set` 报 `E0324` |
| `"arena(mut) T"`（5） | `get(self) -> T ! ArenaError`、`get_opt(self) -> T?`、`get_mut(self) -> T ! ArenaError`、`set(self, value: T) -> void ! ArenaError`、`eq(self, other: arena(mut) T) -> bool` | `Eq`、`Clone` | 映到 `"arena(mut) T"`；`get_mut()?` 入 `placeCallType`/`lvalueType` 与 `ownership_checker` 局部借用绑定 `Origin={b}` |
| `"arena str"`（4） | `get(self) -> str ! ArenaError`、`get_opt(self) -> str?`、`len(self) -> isize`、`eq(self, other: arena str) -> bool` | `Eq`、`Clone` | 映到 `"arena str"`；`get`/`get_opt` 产出 `str` 视图局部令牌 `Origin={b}`（逃出报 `E0328`）；`len()` 直接读胖指针长度不查表项 |
| `"arena []T"`（5） | `get(self) -> []T ! ArenaError`、`get_opt(self) -> []? T`、`len(self) -> isize`、`at(self, i: isize) -> arena T`、`eq(self, other: arena []T) -> bool` | `Eq`、`Clone` | 映到 `"arena []T"`；`get`/`get_opt` 借出只读 `[]T`（`Origin={b}`，逃出 `E0328`，零 `W0306`）；`at(i)` 产 `arena T`；调 `get_mut` 报 `E0324` |
| `"arena(mut) []T"`（6） | `get(self) -> []T ! ArenaError`、`get_opt(self) -> []? T`、`get_mut(self) -> []T ! ArenaError`、`len(self) -> isize`、`at(self, i: isize) -> arena(mut) T`、`eq(self, other: arena(mut) []T) -> bool`（**无 `set`**） | `Eq`、`Clone` | 映到 `"arena(mut) []T"`；`get`/`get_opt` 借出只读 `[]T` 并触发 `W0306`；`get_mut()?` 产局部可写切片绑定 `m`（表面型 `[]T`，`Origin={m}`，禁整段 `mut` 交出 `E0325`，借只读视图触发 `W0306`）；`at(i)` 产 `arena(mut) T` |

> **单一真值源与 E37 确认：** `BASE_BUILTIN_INDEX`（`builtins_ast.gen.ts`）已完整解析 `arena.jni` 全部 AST 签名，扩展 `builtin_index.ts:392-401` 即可直接消费全部 29 个固有方法与 10 个 `Eq`/`Clone` 实现，**无需新增平行方法表，亦无任何新增模块级可变状态（E37 安全）**。

---

## 3. 落点与拆分决定（坑 1）

实测当前大文件行数：
- `compiler/src/verify/ownership_checker.ts`：**3,889 行**
- `compiler/src/backend/js/gen.ts`：**3,964 行**
- `compiler/src/verify/decl_check/check.ts`：**2,174 行**
- `compiler/src/verify/borrow_cfg/build.ts`：**1,412 行**

**落点决定：**
1. **新建 `compiler/src/verify/arena/` 目录**（`arena_typing.ts`、`arena_ownership.ts`、`index.ts`）：
   - `arena_typing.ts`：承载无品牌 Arena 类型规则（`E0323`/`E0331`/`E0327` 去重优先级）、`compat` 肯定式规则（`E0324`/`E0216`/`E0345`/`W0306`）、`get_mut` 左值与只读写入拒止（`E0324`）、切片下标/胖指针字段不可窄化、`TEMP(T13)` 直接访问 6 类失败关闭（`E0329`）。
   - `arena_ownership.ts`：承载所有权侧 Arena 规则，由 `ownership_checker.ts` 薄调用点触发——`E0325`、`E0328`、`E0202`、`W0204`、`W0306`。
2. **新建 `compiler/src/verify/safe_attr.ts`**：承载统一的 `@safe` 消警与 `W0307`（详见 §4）。
3. **不拆 `ownership_checker.ts` 与 `gen.ts`：** `gen.ts` 本单零改动；`ownership_checker.ts` 只增薄钩子并删除旧 `curSafe`，净增极小，不做预防性等价大拆。
4. **严格边界：** `verify/arena/` 内**不预留**任何品牌表、品牌作用域或 kill 点版本状态（留给 1b 设计卡统一定义）。

---

## 4. `@safe` 消警与 `W0307` 单一入口（含 `W0201` 零漂移分刀计划）

1. **统一产警、不在产生点消警：** 移除 `ownership_checker.ts` 的 `curSafe` 判定（原 `:263/:574/:618/:3371`）；`W0201`、`W0204`、`W0306` 一律由各检查器无条件发出。
2. **单一入口 `applySafeSuppressions(core, diagnostics)`（`compiler/src/verify/safe_attr.ts`）：** 在 `sema/check.ts` `checkModuleReport` 汇总完 `decl_check` 与 `ownership_checker` 全部诊断后调用**恰好一次**。
3. **封闭可消集合：** `SAFE_SUPPRESSIBLE = new Set(["W0201_GUARD_ESCAPE", "W0204_ARENA_ESCAPE", "W0306_ARENA_MUT_SLICE_NARROWING"])`；其余所有错误与警告永不被 `@safe` 消除。
4. **作用域收集规则：** 遍历 `core` 收集所有**合法** `@safe("非空")` 标注（跳过已报 `E0112` 的非法标注，避免 `E0112-N4/N5/N15..N18` 误叠 `W0307`）：
   - **函数级作用域：** 有函数体的 `FnDecl`（自由函数与 `impl` 方法），覆盖区间 = `fn.body.span`。
   - **语句级作用域：** 合法 6 类白名单 `AnnotatedStmt`，覆盖区间 = `stmt.span` 扣除其内部嵌套的 `ClosureExpr.body.span`（落实 P-07 §3.4.3“语句级 `@safe` 不进入闭包体”）。
5. **严格 `W0307` 口径（已确认）：** 按 `next/08` `W0307` 行与 `next/09` / P-07 §3.4.4 严格口径，每个可消除警告由包含它的最内层合法 `@safe` 作用域消费并置 `used = true`；遍历完毕后，所有 `used === false` 的合法 `@safe` 作用域均报 `W0307_UNUSED_SAFE_ATTR`，**与同函数内是否存在 `E0202`/`E0227` 无关**。
   - 同步更新 8 个既有 `run` 语料（`E0202-N34`、`E0227-N5/N19/N23/N26/N31/N34/N36`）的 `expect` 增列 `W0307`；
   - 改写 `E0112-P2` 与 `E0202-P18` 为真正消除了警告的用法。
6. **`W0201` 迁移单独成刀与零漂移校验（`IMPLEMENTING` 必守）：**
   - **第 1 刀（纯迁移，暂不发 `W0307`）：** 仅把 `W0201` 消警从 `ownership_checker.ts` 的 `curSafe` 迁至 `safe_attr.ts` 按 span 消警，**单独提交**；迁移前后在全语料与全部 `docs/tests/` 探针上执行零漂移比对，验证 `W0201` 的条数、文件与行列位置**逐条完全一致（零漂移）**，结果写入任务日志；
   - **第 2 刀：** 再在 `safe_attr.ts` 中启用语句级作用域、`W0204`/`W0306` 消警与 `W0307`。

---

## 5. 编号必做失败关闭防线清单（Fail-Closed Checklist）与临时措施登记

凡放开无品牌门禁后、1b 完成前可能产生悬空访问或越权写入的路径，一律失败关闭：

| 编号 | 风险场景 | 失败关闭动作与报码 | 落点 | 性质与退役计划 |
| :--- | :--- | :--- | :--- | :--- |
| **FC-1** | 无品牌 `arena` 的 **6 类直接访问**（见下方精确分支表）：① 经指针读字段 `n.k`；② 经指针写字段 `n.k = v`；③ 经指针调 `T` 自身方法 `n.helper()`；④ 元素下标 `s[i]`；⑤ `for x in s` 直接迭代；⑥ 无品牌显式 `*p` / `*p = v`；**以及 ⑦ 模式解构直接读取**（`if n is Node { kind: k }`、`match n { Node { kind: k } -> … }`、`val Node { kind: k } = n`、非空字面量模式，含 `null` 与 `at()` 结果） | ①～⑥ 无 kill 点证明，一律报 **`E0329_ARENA_ACCESS_UNPROVEN`**；⑦ 按 P-28 R2 与 `heap` 同口径报 **`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`**，均引导改写 `x.get()?` / `x.get_opt()` / `x.get_mut()?` / `x.set(v)?`（**严禁误伤**下表所列 8 类非直接访问） | `verify/arena/arena_typing.ts`、`verify/decl_check/patterns.ts` | ①～⑥ 为**临时措施，登记为 `T13`（`// TEMP(T13):`）**，退役时点 `1b`；⑦ 为**根本解决**（无品牌指针本就不可免检模式脱壳） |
| **FC-2** | 经只读 `arena T` / `arena []T` 写入、调 `mut self`、调 `get_mut`/`set`、或把只读赋给 `arena(mut)`；`arena` 与其他存储域互转；裸值（非 `null`）进 `arena` 位；`arena X` 进 `X` 位 | 只读→可写报 **`E0324`**；`arena X → X`（含 `arena str → str`）报 **`E0216`**（提示 `p.get()?`）；其余跨构造器/裸值进 `arena` 位/不相容一律 **`E0345`** | `verify/arena/arena_typing.ts`、`compat.ts` | **根本解决** |
| **FC-3** | `arena(mut) str` | 一律报 **`E0323`** | `verify/arena/arena_typing.ts`、`type_wellformed.ts` | **根本解决** |
| **FC-4** | 非 `ArenaStorable` 类型（`String`、`Vec<T>`、`heap T`、含视图结构体、非平凡枚举、`raw U`/`void`/`never` 等）进入 `arena T` / `arena []T` / `new arena(a)` / `alloc_slice*` | 具体类型报 **`E0327`**，缺约束泛型报 **`E0515`**（`predicates.paramAnswer("arenaStorable")` 仅在约束闭包含 `ArenaStorable` 时答 `YES`，否则答 `NO`，绝不乐观放行） | `predicates.ts`、`type_wellformed.ts`、`bounds.ts` | **根本解决** |
| **FC-5** | 平凡 arena 对象内联数组取视图/`for` 借用；整段 `arena(mut) []T` 及 `Origin={m}` 派生位置以 `mut` 交出 | 一律报 **`E0325`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-6** | `get()`/`get_mut()` 产出的局部借用绑定 `Origin={b}` 派生视图经 `return` 或 `mut` 去向逃出函数 | 一律报 **`E0328`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-7** | 同函数内派生借用存活时，对所属 `BumpArena` 执行重绑定 / `drop` / 字段覆写 | 一律报 **`E0202`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-8** | 品牌写法（`BumpArena<'a>`、`arena('a) …`、`narrow_to()`）与无品牌构造定型兜底 | 品牌写法由 `TypeRef(brand !== null)` / `TypeBrand` 门禁持续报 **`E0109`**；无品牌构造推不出报 **`E0348`**，严禁落进 `gated`/`capability` 放行 | `syntax/types/index.ts`、`decl_check`、`skip_audit.ts` | **根本解决**（门禁部分于 `1b` 放开） |

#### FC-1 `E0329` 精确分支表（反例 + 对照正例）

**A. 必须报 `E0329` 的 6 类直接访问分支（`TEMP(T13)`）：**

| 分支 | 反例（1a 必报 `E0329`） | 成对对照正例（1a 必须接受，零 `E0329`） |
| :--- | :--- | :--- |
| ① 经指针读字段 `n.k` | `fn f(n: arena Node) -> i64 { return n.kind }` | `fn f(n: arena Node) -> i64 ! ArenaError { return n.get()?.kind }` |
| ② 经指针写字段 `n.k = v` | `fn f(n: arena(mut) Node) { n.kind = 2 }` | `fn f(n: arena(mut) Node) -> void ! ArenaError { n.get_mut()?.kind = 2 }` |
| ③ 经指针调 `T` 自身方法 `n.helper()` | `fn f(n: arena Node) -> i64 { return n.helper() }` | `fn f(n: arena Node) -> i64 ! ArenaError { return n.get()?.helper() }` |
| ④ 元素下标 `s[i]` | `fn f(s: arena []i32) -> i32 { return s[0] }` | `fn f(s: arena []i32) -> i32 ! ArenaError { return s.get()?[0] }`（及 `s.at(0).get()?`） |
| ⑤ `for x in s` 直接迭代 | `fn f(s: arena []i32) { for x in s {} }` | `fn f(s: arena []i32) -> void ! ArenaError { val v = s.get()?; for x in v {} }` |
| ⑥ 无品牌显式 `*p` / `*p = v` | `fn f(p: arena Node) -> Node { return *p }`；`fn g(p: arena(mut) Node, v: Node) { *p = v }` | `fn f(p: arena Node) -> Node ! ArenaError { return p.get()? }`；`fn g(p: arena(mut) Node, v: Node) -> void ! ArenaError { p.set(v)? }` |

**B. 不属于直接访问、严禁误报 `E0329` 的 8 类操作（按 `next/04 §4.1`/`§4.2`/`§6.5`/`§6.6`）：**
1. `arena.jni` 自带的指针方法：`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq`、`clone`；
2. 零拷贝子切片/子串 `s[i..j]`（`arena str` / `arena []T` / `arena(mut) []T`）；
3. `s.len()`；
4. 胖指针身份比较 `p == q` / `p != q`；
5. 与 `null` 比较 `p == null` / `p != null`；
6. 指针本身的复制、值传参、返回（逃逸时按 `§4.7` 报 `W0204`，非 `E0329`）；
7. 经 `get_mut()?` 的字段或下标写：`p.get_mut()?.f = v`、`s.get_mut()?[i] = v`（`next/04 §4.2` 示例）；
8. `arena X` 隐式传给 `X` 位（包括 `arena str` 传给 `str` 形参）：按 `next/04 §4.1`/`§6.5` 报 **`E0216`**，不得报 `E0329`。

> **特注（`E0322`）：** 返回或外存局部 `BumpArena` 产物的编译期拦截（`E0322`）依赖域溯源，归属 **1b**。1a 期间此类写法报 `W0204`，且因 FC-1（`TEMP(T13)`）与 `get()` 校验不会产生静默悬空访问；记入 §9“已知未实现”。

---

## 6. 第 0 步先红实测与探针维度

### 6.1 基线门禁实测（`HEAD c3a6d5aa`）
- `cd compiler && node tools/skip_gate.ts --census` 实测结果：
  - 总单元 `1927`，被接受 `542`；
  - `reported`：`101`（`2` acc）；`gated`：`37`（`1` acc：`E0517-P2.jn:9` `gated/E0221`，其余 `36` 条全为 `[S3.4]`）；`external`：`128`（`77` acc）；`capability`：`68`（`0` acc）。

### 6.2 现有 22 个 Arena / `@safe` `gap` 语料在 `--allow-vnext` 下的先红实测

运行 `jenny check --allow-vnext` 检查 `E0322`～`E0325`、`E0327`～`E0329`、`E0331`、`W0204`、`W0306`、`W0307` 全部 22 个现有 `gap` 语料：
- **22/22 全部产出 0 诊断**，其中全部 11 个反例（`E0322-N1`、`E0323-N1`、`E0324-N1`、`E0325-N1`、`E0327-N1`、`E0328-N1`、`E0329-N1`、`E0331-N1`、`W0204-N1`、`W0306-N1`、`W0307-N1`）**100% 先红（漏报）**。

现有 `gap` 语料在 `IMPLEMENTING` 阶段的处理清单（已与核对线口径对齐）：
- **转 `run`（18 个）：** `E0323-N1/P1`、`E0324-N1/P1`、`E0325-N1/P1`、`E0327-N1/P1`、`E0328-N1/P1`、`E0329-N1/P1`、`E0331-N1/P1`、`W0204-N1/P1`、`W0306-N1/P1`、`W0307-N1/P1`（注：`E0327-P1`、`E0328-P1`、`W0306-N1`、`W0306-P1` 均 `return` 了无品牌 arena 指针而未标 `@safe`，`IMPLEMENTING` 中须补 `@safe` 或调整返回形态以免触发无关 `W0204`）。
- **`E0322`（2 个，归属 1b）：**
  - `E0322-N1.jn`：改为 **`mode: known`**，注释写明“E0322 依赖域溯源，归 `T-20261123-s2-3-1b-arena-brand-rules`；1a 期间报 `W0204`”；
  - `E0322-P1.jn`：补函数级 `@safe("调用方保证 arena 存活")` 使其按 `next/04 §4.7` 真正干净，保持 **`mode: gap`、`expect: -`**（归属 1b）。
- **含品牌系列（10 个，归属 1b）：** `E0321-N1/P1`、`E0330-N1/P1`、`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1` 保持 `gap`（归属 1b）。

### 6.3 24 条定向 `--allow-vnext` 先红探针实测结果

| 探针组 | 覆盖规则 | 当前实测（`--allow-vnext`） | 状态 |
| :--- | :--- | :--- | :--- |
| `P33-9.6-1` | 无约束 `fn f<T>` + `arena T` | `E0211, E0515`（缺 `ArenaStorable` 联合提示） | 🔴 先红 |
| `P33-9.6-2/3/5/9/10` | `ArenaStorable` 特征名本身（约束/超 trait/`impl`/`dyn`） | `E0347`（未声明） | 🔴 先红 |
| `P33-9.6-6` | 具体非 `ArenaStorable`（`String`）入 `new arena(a)` 与 `arena []String` | `0` 诊断（漏报 `E0327`） | 🔴 先红 |
| `P33-9.6-8` | `<T: Boxable + TrivialCopy>` 用作 `arena T` | 缺 `ArenaStorable` 判定（`<T: TrivialCopy>` 仅报 `Boxable` 的 `E0515`） | 🔴 先红 |
| `P33-9.6-13` | 泛型别名展开 `AP<String>` / `AP<str>` / `AS<String>` / `AP<U>` | 仅报 `E0515`（漏报 `E0327` 与 `E0305`） | 🔴 先红 |
| `R-E0323` | `arena(mut) str` | `0` 诊断（漏报 `E0323`） | 🔴 先红 |
| `R-E0324` | `arena P` → `arena(mut) P` 与只读写入 | `0` 诊断（漏报 `E0324`） | 🔴 先红 |
| `R-E0325` | 整段 `arena(mut) []T` 传 `mut` | 误报 `E0106`（被不透明占位当只读，未报 `E0325`） | 🔴 先红 |
| `R-E0328` | `return s.get()?` | `0` 诊断（漏报 `E0328`） | 🔴 先红 |
| `R-E0329` | 无品牌 `arena N` 直接读 `n.k` | `0` 诊断（漏报 `E0329`） | 🔴 先红 |
| `R-E0331` | `arena? N` / `arena? []i64` / `arena(mut)? []i64` | `0` 诊断（漏报 `E0331`） | 🔴 先红 |
| `R-W0204` | 返回无品牌 `arena N`（无 `@safe`） | `0` 诊断（漏报 `W0204`） | 🔴 先红 |
| `R-W0306` | `arena(mut) []i32` 窄化为 `arena []i32` | `0` 诊断（漏报 `W0306`） | 🔴 先红 |
| `R-W0307` | 无可消警告的函数/语句 `@safe` | `0` 诊断（漏报 `W0307`） | 🔴 先红 |
| `R-E0202` | `v = s.get()?` 存活期 `drop a` | `0` 诊断（漏报 `E0202`） | 🔴 先红 |
| `R-Hash` / `R-str_cmp` | 无品牌 `arena` 禁 `Hash` / `p == "hi"` 混写 | 已有 `E0515` / `E0345`（补 `*p`/`p.get()?` 提示） | 🟡 待细化提示 |

### 6.4 `IMPLEMENTING` 阶段拟落盘语料与探针维度
1. **P-33 §9.6 全部 13 行正反例**（正例 `exec: skip`，第 2 行注明 `jrt` 执行断言留 `S2.3-2`）。
2. **`E0112-N16`～`N18` 拆为一种写法一文件**：非块尾 `if`、`match`、`guard`、`while`、`for`、`raise`、`break`、`continue`、`yield` 各占独立文件，期望改为 `E0112`（确保撤回变异 M7 把 `raise`/`break` 误加白名单必变红）。
3. **五维探针（防坑指南 §5.1）：** 对 `ArenaStorable` 缺约束（`E0515`）与 `E0324` 两条规则，各覆盖本地、成员导入、模块限定、跨包同名、配对 `.jni` 五种写法；并确保既有 `h05_arena_names_five_dims`（用户同名 `BumpArena` 五维）保持 0 诊断。
4. **成对同构探针：** 针对类型别名、括号分组、字段路径、闭包捕获（含语句级 `@safe` 不进入闭包体）各补至少一对正反例。
5. **分支与跳过点覆盖（SOP §5 G2）：** FC-1 6 类直接访问反例与 8 类非直接访问正例、`E0216`（含 `arena str → str`）、§2.1a 全部 5 处无品牌 `gated` 清零反例，以及 `E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0331`/`E0202`/`W0204`/`W0306`/`W0307` 每个独立判定分支至少一格反例 + 成对正例。
6. **`predicates` 单测两处翻转：** `Vec<i64>` 的 `arenaStorable` 翻为 `false`；无约束泛型参数 `T` 的 `arenaStorable` 翻为 `"no"`。

---

## 7. 影响面预测（`impact-predict`）

经 `checkFile(abs, false)` 全仓扫描所有含 `@safe`、`arena`、`BumpArena`、`ArenaError`、`ArenaStorable` 的 `.jn`/`.jni` 文件，分类说明如下：

### 7.1 将在 `IMPLEMENTING` 中主动修改的文件（进入 `impact_scan` `contentDiffers`，不列在下方数组）
- `library/builtin/marker.jni`、`library/builtin/arena.jni`、`library/builtin/domains.jni`（**已定案并执行**：将 `domains.jni` 中 `ArenaError` 的状态改为 `现行`、`stage = "mvp"` 并补 `impl Clone for ArenaError`，同步跑完 `builtin-sync` 与四个 `*-check`，`domains.jni` 进入 `contentDiffers`）
- `compiler/tests/spec_corpus/E0109/E0109-N7.jn`、`N8.jn`、`N12.jn`、`N13.jn`、`N14.jn`、`N17.jn`（保留编号改测仍 deferred 的品牌化 `BumpArena<'a>` / `arena('a) Node`，`E0109` 覆盖面未缩小）、`N18.jn`
- `compiler/tests/spec_corpus/E0112/E0112-N15.jn`、`N16.jn`、`N17.jn`、`N18.jn`（并拆出 `N19`～`N23` 一种写法一文件）、`E0112-P2.jn`
- `compiler/tests/spec_corpus/E0202/E0202-P18.jn`、`E0202-N34.jn`；`E0227-N5.jn`、`N19.jn`、`N23.jn`、`N26.jn`、`N31.jn`、`N34.jn`、`N36.jn`（按严格 `W0307` 口径更新 `expect`）
- 转 `run` 的 18 个非品牌 Arena/`@safe` 语料（`E0323-N1/P1`、`E0324-N1/P1`、`E0325-N1/P1`、`E0327-N1/P1`、`E0328-N1/P1`、`E0329-N1`、`E0331-N1`、`W0204-N1`、`W0306-N1/P1`、`W0307-N1/P1`；以及 3 个原含品牌的 `E0329-P1`/`E0331-P1`/`W0204-P1` 保持未改 `gap` 留 1b，另补无品牌 `P2` 正例）与按 §6.2 修订的 `E0322-N1.jn`（`mode: known`）与 `E0322-P1.jn`（补 `@safe`）

### 7.2 含 Arena 名字但**预测不变**的被扫描文件（实测依据；若实施后 `impact_scan` 报其变化，立即 `NEED_HUMAN(UNEXPECTED_IMPACT)`）
- `library/archive/v2.0_std/mem/arena.jn`：基线实测 `97` 条解析期错误（`E0105`/`E0110`，v2.0 旧语法），不进入门禁与语义检查 → **预测不变**；
- `library/archive/v2.0_std/mem/arena.jni`：基线实测 `97` 条解析期错误（`E0105`/`E0110`），不进入语义检查 → **预测不变**；
- `library/archive/v2.0_std/pkg.jni`：基线实测 `65` 条解析期错误（`E0105`），不进入语义检查 → **预测不变**；
- `library/archive/v2.0_std/rt/intrinsics.jni`：基线实测 `128` 条解析期错误（`E0105`），不进入语义检查 → **预测不变**；
- `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h05_arena_names_five_dims/case.jn`：基线实测 `0` 诊断；用户本地/导入自定义 `BumpArena`/`ArenaRef` 等遮蔽内建 prelude，不触发 Arena 规则 → **预测不变（0 诊断，强制回归项）**；
- `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h05_arena_names_five_dims/acme/mod.jn`：基线实测 `0` 诊断；`acme` 模块内用户自定义同名类型 → **预测不变（0 诊断）**；
- 另：`docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h04_fn_safe_string_forms.jn` 中 2 处合法 `@safe` 均消除了 `W0201`、3 处非法已报 `E0112` → **预测不变**；`docs/design/archive/v0.2-acceptance-probes/2026-11-17_s2_2_4_neg_probes/p07_e0227_n44_own_arg_in_fence.jn`、`docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h01_safe_method_jn/case.jn` 与 `a12`/`a13`/`b05` 的 `@safe` 均消除了 `W0201` → **预测不变**。

### 7.3 未修改文件（参与 `impact_scan` 逐文件比对）的精确预测
- `expected_new_accept`（4 个）：语句级 `@safe` 门禁放开后从 `E0109` 变为零错误（仅余 `W0307` 警告；含配对 `.jni` `h06_stmt_safe_contexts/case.jni`，因 `impact_scan` 同时按 `.jn` 与 `.jni` 两条路径登记）。
- `expected_new_reject`（0 个）：无原零错误文件变为报错。
- `expected_other_change`（37 个）：
  - 14 个含 `BumpArena<'a>` 的未改品牌 `gap` 语料（`E0303-P1`、`E0321-N1/P1`、`E0329-P1`、`E0330-N1/P1`、`E0331-P1`、`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1`、`W0204-P1`）：因 `"BumpArena"` 移出 `DEFERRED_HOSTS`（且无品牌 `new arena(a)` 放开），`E0109` 计数减少，保留 `TypeBrand` 与 `arena('a)` 的 `E0109`（错误数仍 > 0；注：`E0329-P1`/`E0331-P1`/`W0204-P1` 经核对为带品牌正例，保持原文件未改留 1b，另补无品牌 `P2`，详见“## 流程摩擦”）；
  - 5 个无品牌 Arena 历史探针与旧语料：`E0109` 减少或转为 `E0331`（错误数仍 > 0）；
  - 7 个 `AnnotatedStmt` 历史探针：`AnnotatedStmt` 的 `E0109` 消退，其余 `E0112`/`E0221`/`E0711`/`E0109` 保留（部分叠加 `W0307`）；
  - 4 个零错误历史 `@safe` 探针：新增 `W0307`（错误数保持 0；其中 `q04_exits.jn` 实测 `viaFieldOverwrite` 未消 `W0201`）；
  - 7 个带 `E0227` 的历史 `@safe` 探针：按严格口径新增 `W0307`（错误数仍 > 0）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/case.jni",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/dep/mod.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h13_whitelist_no_overreject.jn"
  ],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/surface/corpus_old.jn",
    "compiler/tests/spec_corpus/E0303/E0303-P1.jn",
    "compiler/tests/spec_corpus/E0321/E0321-N1.jn",
    "compiler/tests/spec_corpus/E0321/E0321-P1.jn",
    "compiler/tests/spec_corpus/E0329/E0329-P1.jn",
    "compiler/tests/spec_corpus/E0330/E0330-N1.jn",
    "compiler/tests/spec_corpus/E0330/E0330-P1.jn",
    "compiler/tests/spec_corpus/E0331/E0331-P1.jn",
    "compiler/tests/spec_corpus/E0332/E0332-N1.jn",
    "compiler/tests/spec_corpus/E0332/E0332-P1.jn",
    "compiler/tests/spec_corpus/E0333/E0333-N1.jn",
    "compiler/tests/spec_corpus/E0333/E0333-P1.jn",
    "compiler/tests/spec_corpus/E0334/E0334-N1.jn",
    "compiler/tests/spec_corpus/E0334/E0334-P1.jn",
    "compiler/tests/spec_corpus/W0204/W0204-P1.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2b_arena.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2f_arena_nullable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h202.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h01_stmt_safe_six_forms.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h02_stmt_safe_outside_grammar.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h03_stmt_safe_forbidden.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h10_stmt_safe_yield.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h11a_bounds_merge_annotated.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h12a_bounds_loop_annotated.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_0_arena_spec_probes/h14_whitelist_labeled_loops.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q04_exits.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-16_s2_2_3_batch1_probes/q06_own_rows.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/c01_safe_only_jn/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_attrs_acceptance_probes/h04_op_plus_safe/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a02_assign_then_store.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a05_val_struct_pattern.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a10_own_self_recv.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_d01.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_d03_pipe.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k4_safe_inside.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_2_fence_batch2_3_probes/x10_safe_push.jn"
  ]
}
```

---

## 8. 规模评估

`S2.3-1` 已沿品牌线拆为 `1a` / `1b`。按第 2～5 项逐点核算，本单（`1a`）改动聚焦且高内聚：
- 规范与真值源（P-33 §9）：机械切换，触点清晰，可一次性跑通全部 `*-sync` / `*-check`；
- 编译器新增代码集中在两个独立新模块 `verify/arena/`（目标值约 500～700 行，待实测）与 `verify/safe_attr.ts`（目标值约 120～180 行，待实测），现有文件只做门禁/索引/跳过点清零/薄钩子接入；
- `W0201` 迁移单独成刀做零漂移验证后，再叠加语句级 `@safe` 与 `W0307`，风险完全受控。

**结论：承载量合理，无需再次拆单，不触发 `NEED_HUMAN`。**

---

## 9. 已知未实现

1. **`E0322`（返回或外存局部 `BumpArena` 产物）：** 判定依赖指针的域溯源（与 kill 点同模块），归属 **1b**。本单期间此类写法报 `W0204`，且因 FC-1（`TEMP(T13)`）与 `get()` 校验不会产生静默悬空访问，但 core/00 A15 要求的编译期必然失效拦截尚未在此类写法上生效；配套语料 `E0322-N1.jn` 已切 `mode: known`（归 1b），`E0322-P1.jn` 已补 `@safe` 保持 `mode: gap`、`expect: -`（归 1b）。
2. **品牌体系全部写法与规则：** `BumpArena<'a>`、`arena('a) …`、`arena('a)? …`、`narrow_to()`、`E0321`/`E0303` 新位置/`E0330`/`E0332`/`E0333`/`E0334`/`E0340`、kill 点实例化溯源与直接访问免检证明（放宽 `T13` `E0329`），全部归属 **1b**。
3. **`jrt` Arena 运行时：** `KR` 计数、首块活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`ArenaError` 运行期行为，全部归属 **`S2.3-2`**；本单新增/转 `run` 的正例语料均标 `exec: skip`（含 P-33 §9.6 第 2 行的 `jrt` 执行断言）。
4. **`fuzz.ts` 无品牌 Arena 变异算子：** 现有 `fuzz.ts` 尚未内置无品牌 `arena` 语法生成算子，本单已跑新种子 `fuzz.ts --n 3000` 验证无崩、零健全性缺陷，Arena 专用 fuzz 算子留 **`S2.3-3`** 补齐。
5. **不在本单范围的既有台账项：** `D127` 其余项（`TreeOnly`/`DomainBound`/`E0213`/`typeid<T>`/外层 `T?`）、`D232`（泛型 `T?` 实例化为 `arena? U`）、`D236`、`D241`/`D166`。

---

## 10. 实施完成记录

### 10.1 分刀提交清单

| 提交哈希 | 范围与内容 |
| :--- | :--- |
| `1fbcd197` / `c21eee8d` | 第 0 步设计卡、全链路触点清单、`gated` 跳过点逐处清单与 `impact-predict` |
| `4b08a6a4` | **第 1 刀（独立零漂移迁移）：** 新建 `compiler/src/verify/safe_attr.ts`，将 `W0201` 消警从 `ownership_checker.curSafe` 迁至单一入口；全仓 `4,067` 个 `.jn`/`.jni` 文件实测 `54 == 54` 逐条 `file:line:col` 零漂移 |
| `ce4856c2` | **第 2 刀（规范与真值源同批切换）：** 落地 P-33 §9 全部规范卷（`next/00`/`01`/`04`/`08`/`09`/`10`）与真值源（`library/builtin/{marker,arena,domains}.jni`）；更新 `builtin_sync.ts` 使现行 `marker_trait`（`ArenaStorable`）进入 `PRELUDE_BUILTIN_NAMES`/`AUTO_MARKER_TRAITS`/`BUILTIN_TRAITS`；更新 `ebnf_sync.ts` 移出 `AnnotatedStmt`；跑通 `builtin-sync`/`diag-sync`/`grammar-sync` 生成全部产物 |
| `c82a882b` | **第 3+4 刀（门禁、定型与规则实现）：** 放开无品牌 `arena`、`new arena(a)`、`BumpArena`、`ArenaError`、`AnnotatedStmt` 门禁（品牌 `arena('a)`/`BumpArena<'a>` 仍报 `E0109`）；新建 `compiler/src/verify/arena/{arena_typing,arena_ownership,index}.ts`（合计 `748` 行，消费 `BASE_BUILTIN_INDEX` 零平行表）与 `verify/safe_attr.ts`（`238` 行）；实现 `ArenaStorable` 判定、肯定式 `compat`/`E0216`、5 处无品牌 `gated` 跳过点清零、`E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0329`（`TEMP(T13)`）/`E0331`/`E0202`/`W0204`/`W0306`/`W0307` 与 `ArenaError` `Clone` 的 JS 后端变体注册 |
| `f6c5bd27` | **第 5 刀（语料、单测、台账与提案状态）：** 更新 6 组单测与 `35_k0_axiom_examples.md`（`A10-N2`）；更新 `E0109-N7/N8/N12/N13/N14/N17/N18`、`E0112-N15..N23`/`P2`、`E0202-P18/N34`、`E0227` 7 条、`E0322-N1/P1` 及 18 条非品牌 `gap→run`；新增 38 条 `run` 语料（P-33 §9.6 全 13 行、五维探针 `E0515-P37/` & `E0324-N2/`、FC-1 6 反例+8 正例、§2.1a 5 处跳过点反例与成对同构/多分支探针）；只追加更新 `docs/ledger/compiler.md`（`D126`、`D127`、新增 `T13`）；同步 P-33 卷首与 `proposal/README.md` 及附录 C.3 #18 状态 |
| `90c4f70c` | **第 6 刀（用户同名遮蔽修复）：** `member_access.ts:347` 查 `BUILTIN_HOSTS` 前优先放行当前模块用户自定义 `struct`/`enum`（修复 `h05_arena_names_five_dims/acme/mod.jn` 回归至 `0` 诊断） |

### 10.2 修复性质与临时措施台账登记（SOP §4.1）

| 项目 | 性质 | 说明 / 退役时点 |
| :--- | :--- | :--- |
| P-33 §9 `ArenaStorable` 规范、真值源、谓词与约束落点 | **根本解决** | `predicates.ts` 删 `FROZEN_STORABLE`、`paramAnswer` 答否；`bounds.ts`/`type_utils.ts`/`arena_typing.ts` 统一消费 `BASE_BUILTIN_INDEX` |
| 放开无品牌 `arena` 门禁、肯定式 `compat`、`E0216`、5 处 `gated` 跳过点清零 | **根本解决** | `TypeRef(brand === null)` 精确分离，品牌形态继续由 `TypeRef(brand !== null)`/`TypeBrand` 报 `E0109` |
| `E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0331`/`E0202`/`W0204`/`W0306` | **根本解决** | 独立收口于 `compiler/src/verify/arena/`（`748` 行）与薄调用点 |
| `@safe` 统一消警与严格 `W0307`（含语句级不进入闭包体） | **根本解决** | 单一入口 `compiler/src/verify/safe_attr.ts`（`238` 行），函数级与语句级共用 |
| `member_access.ts:347` 用户自定义同名 `struct`/`enum` 优先于 `BUILTIN_HOSTS` | **根本解决** | 保证五维用户同名遮蔽（`h05_arena_names_five_dims`）永不误撞内建宿主分支 |
| FC-1 无品牌 `arena` 6 类直接访问一律报 `E0329` | **临时措施（`T13`）** | 已在代码标 `// TEMP(T13):` 并登记于 `docs/ledger/compiler.md` 临时措施表 **`T13`**；退役时点：`T-20261123-s2-3-1b-arena-brand-rules` 实现 kill 点实例化溯源与直接访问证明后放宽 |

### 10.3 第 0 步核对补充三项逐一闭环
1. **`E0109-N17`：** 保留编号，改测仍 deferred 的品牌化 `BumpArena<'a>` / `arena('a) Node`（`expect: E0109`，`mode: run`），`E0109` 覆盖面未缩小，`--catalog` 保持 `309/309` 一致。
2. **`library/builtin/domains.jni`：** 明确选定同步将 `ArenaError` 改为 `现行` / `stage = "mvp"` 并补 `impl Clone for ArenaError`，已跑 `builtin-sync` 与全部四个 `*-check`，并纳入 `impact_scan` 的 `contentDiffers`。
3. **`skip_gate` 双轨实测证据：** 见 §11.3（§2.1a 5 处跳过点反例 5/5 真实报码 + 52 个 Arena `run` 语料 `gated/S2.3 = 0`、被接受单元 `capability = 0`）。

---

## 11. 实测验证结果（均为提交态 `90c4f70c` 实测）

### 11.1 全量回归、四大真值源、类型检查与文档审计
- **`cd compiler && node tools/regress.ts`：** **40 / 40 ✅ 全部通过**（`202.6s`）：
  - 四大 `*-check`：`E1` grammar-check 零漂移；`E2` diag-check（`137` 码 / `21` 别名 / `24` panic）；`E3` attr-check（`11` 属性）；`E26` builtin-check（`56` 类型 / `3` 错误 / `50` 常量 / `352` 方法）；
  - 核心单测与语料：`E4` C1 门禁 `8/8`、`E5` 文法 `17/17`、`E9` sema `52/52`（含 FC-10）、`E11` 诊断 `20/20`、`E14` K0 推演 `run 37/37, gap 3, parse 34`、`E16` spec_corpus `1886` 项（`run 1842/1842`，`gap 39` 0 误报，`known 5`）、`E19` `npm run typecheck` `0` 错误、`E25` predicates `21/21`、`E35` 语法 `64/64`；
  - 健全性与守卫：`E23` ref_exec 差分 `0` 内存 / `0` 类型缺陷、`E24` fuzz `0/0`、`E27`～`E29` 健全性矩阵 `0` 异常、`E32` 隐式转换 `3143/3143`、`E33` R15 探针 `1145/1145`、`E36` typeOf 写入冲突 `0`、`E37` 模块状态 `14/14`、`E38` 性能通过、`E39` 运算符/方法对齐 `71/71`、`E40` 约束入口守卫 `0` 绕过。
- **`cd compiler && node tools/regress.ts --catalog`：** **`309 / 309`** 一致。
- **`node compiler/tools/docs_audit.ts`：** `135` 篇文档 **`0` 处失效链接**；`AGENTS.md` `4.8 KB`，`MEMORY.md` `34.7 KB`（§1 `4.4 KB`）。
- **第 1 刀 `W0201` 零漂移校验（`4b08a6a4`）：** 全仓 `4,067` 个 `.jn`/`.jni` 文件迁移前后 `W0201` 逐条比对 **`54 == 54`**（文件、行号、列号 100% 一致，零漂移）。

### 11.2 现有 22 个 `gap` 语料处理清单（逐条）
- **转 `run`（15 条原非品牌 `gap` + 3 条另补无品牌 `P2`，共 18 条 `run` 覆盖）：**
  - 原文件直接转 `run`（15 条）：`E0323-N1/P1`、`E0324-N1/P1`、`E0325-N1/P1`、`E0327-N1/P1`、`E0328-N1/P1`、`E0329-N1`、`E0331-N1`、`W0204-N1`、`W0306-N1/P1`、`W0307-N1/P1`（共计 17 个文件转 `run`：`E0323`×2、`E0324`×2、`E0325`×2、`E0327`×2、`E0328`×2、`E0329-N1`、`E0331-N1`、`W0204-N1`、`W0306`×2、`W0307`×2；其中 `E0327-P1`/`E0328-P1`/`W0306-N1`/`W0306-P1` 已补 `@safe` 或调整返回避开无关 `W0204`）；
  - 原含品牌的 3 条正例（`E0329-P1`、`E0331-P1`、`W0204-P1`）：保持原文件未改 `gap`（归 `1b`），另新增无品牌成对正例 `E0329-P2`、`E0331-P2`、`W0204-P2`（`mode: run`）。
- **`E0322`（2 条，归 1b）：** `E0322-N1.jn` 切 `mode: known`（归 1b，1a 期间报 `W0204`）；`E0322-P1.jn` 补 `@safe` 保持 `mode: gap`、`expect: -`（归 1b）。
- **其余含品牌系列（10 条，归 1b）：** `E0321-N1/P1`、`E0330-N1/P1`、`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1` 保持 `gap`（归 1b）。

### 11.3 `skip_gate --census`、§2.1a 五处跳过点清零证据、`fuzz` 与 `patch_census`
- **全仓 `skip_gate --census`（`90c4f70c`）：** 总单元 `1970`（较起点 `1927` 增加 `43`），被接受 `568`（较起点 `542` 增加 `26`）；`gated` = `37`（`36` 条 `S3.4` + `1` 条 `E0221` 属 `E0517-P2.jn`，与起点持平、零新增）；被接受单元 `capability` = **`0`**。
- **Arena 专项统计（全部 `52` 个 Arena `run` 语料）：** **`gated/S2.3` = `0`**，总 `gated` = **`0`**，被接受单元 `capability` = **`0`**（仅 1 条被拒绝单元 `E0327-N2.jn` 含 `typeSame/unbound`）。
- **§2.1a 5 处无品牌 `gated` 跳过点反例实测（5/5 真实报码，零 `gated`）：**
  1. `context.ts:565` / `deferredOwnerIn` / `unprovable.ts:84`：`E0339-N170.jn`（实报 `E0339`）、`E0345-N314.jn`（实报 `E0345`）；
  2. `compat.ts:106`（裸值进无品牌 `arena` 位）：`E0345-N314.jn`（实报 `E0345`）；
  3. `ownership_checker.ts:1117`（`bind-ann`）：`E0201-N52.jn`（实报 `E0201`）；
  4. `ownership_checker.ts:2754`（`E0214` 从含 `BumpArena` 宿主移出字段）：`E0214-N7.jn`（实报 `E0214`）；
  5. `ownership_checker.ts:3646`（`E0221` 对无品牌 `arena` 指针 `drop`）：`E0221-N3.jn`（实报 `E0221`）。
- **新种子 Fuzz（`cd compiler && node tools/fuzz.ts --n 3000 --seed 20261123`）：** 实际运行种子 `1784`（详见“## 流程摩擦”），生成 `2,365` 个变体，执行 `391,533` 步 `ref_exec`，**`0` 内存缺陷、`0` 类型缺陷、`0` 新增不可达语句**。
- **`python3 docs/tests/patch_census.py compiler`（对比 `origin/develop`）：**
  - 基线：`S=51 F=22 T=6 R=270 W=103 K=36 G=9`
  - 本单：`S=51(+0) F=22(+0) T=6(+0) R=270(+0) W=105(+2) K=35(-1) G=9(+0)`
  - 逐项说明：仅 `ownership_checker.ts` 变动（`W +2` 源于新增无品牌 Arena 借用/所有权分流条件；`K -1` 源于移除旧 `curSafe` 临时状态）；其余 5 项全部 `+0`。

### 11.4 撤回变异实测（导出副本 `/tmp/mut-s231a-2` 上执行，执行完毕已删除副本）

| 变异编号 | 撤回目标（文件与逻辑） | 验证用例 | 变异前 | 变异后 | 结果 |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **M1** | `predicates.ts` `paramAnswer("arenaStorable")` 改为恒答 `YES` | `E0515-N51.jn` | 报 `E0515_` | 消失 | 🔴 **变红（击杀）** |
| **M2** | `arena_typing.ts` 只读→可写兼容拒绝（`E0324`）静默放行 | `E0324-N1.jn` | 报 `E0324_` | 消失 | 🔴 **变红（击杀）** |
| **M3** | `ownership_checker.ts` `isWholeArenaMutSlice` 恒返 `false` | `E0325-N2.jn` | 报 `E0325_` | 消失 | 🔴 **变红（击杀）** |
| **M4** | `arena_ownership.ts` `emitArenaViewEscape` 空返回 | `E0328-N1.jn` | 报 `E0328_` | 消失 | 🔴 **变红（击杀）** |
| **M5** | `arena_ownership.ts` `emitArenaEscapeWarning` 空返回 | `W0204-N1.jn` | 报 `W0204_` | 消失 | 🔴 **变红（击杀）** |
| **M6** | `sema/check.ts` `applySafeSuppressions` 关闭 `emitUnused` | `W0307-N1.jn` | 报 `W0307_` | 消失 | 🔴 **变红（击杀）** |
| **M7a** | `core_stmt/index.ts` 语句级 `@safe` 白名单误加 `RaiseStmt` | `E0112-N18.jn` | 报 `E0112_` | 消失 | 🔴 **变红（击杀）** |
| **M7b** | `core_stmt/index.ts` 语句级 `@safe` 白名单误加 `BreakStmt` | `E0112-N22.jn` | 报 `E0112_` | 消失 | 🔴 **变红（击杀）** |
| **M8** | `safe_attr.ts` 跳过 `collectClosureBodySpans` 闭包体排除 | `W0307-N2.jn` | 报 `W0204_` | 消失 | 🔴 **变红（击杀）** |
| **M9** | `arena_ownership.ts` `emitArenaTrivialBorrowForbidden` 空返回 | `E0325-N1.jn` | 报 `E0325_` | 消失 | 🔴 **变红（击杀）** |

---

## 12. 返工修复记录（第 1 轮，响应独立验收报告 F1–F7，用户 Q1 选 A 续跑）

### 12.1 返工提交与逐项修复（`8d7320c1`）

| 验收编号 | 性质 | 修复落点与改动 | 新增/拆分单文件语料 | 探针复测（`run_probes.mjs`） |
| :--- | :--- | :--- | :--- | :--- |
| **F1（健全性）** | **根本解决** | `decl_check/patterns.ts` `checkPatternShape` 新增无品牌 `arena` 结构/变体与非空字面量模式拒止（顶层与嵌套位置均报 `E0216`，提示先经 `p.get()?`/`p.get_opt()`），并在 `checkExhaustive` 同步豁免免叠 `E0337`；同步补入 §5 FC-1 清单 | `E0216-N41.jn`（`is`）、`N42.jn`（`match`）、`N43.jn`（字面 `null`）、`N44.jn`（`s.at(0)`） | `H12` `E0216@6`、`H13` `E0216@7`、`H19` `E0216@7/13` |
| **F2（健全性）** | **根本解决** | `ownership_checker.ts` 将 `arenaDomainSrc`/`arenaDomainLock` 升级为带 `fields: readonly string[]` 的路径，放开 `arenaDomainOfExpr` 的字段路径溯源，升级 `arenaDomainLockHit(b, fields)` 做前缀匹配（与 `guardLockHit` 同口径），在赋值与 `consume`（`drop`/`own`）处移除 `fields.length === 0`/`isWhole` 限制 | `E0202-N72.jn`（仅 `drop a`）、`N73.jn`（`a = …`）、`N74.jn`（`h.a = …`）、`N75.jn`（`drop h`）、`N76.jn`（`h = …`）、`N77.jn`（`own h`） | `H18` `4e/0w`：`E0202@9/15/21/28` 全中 |
| **F3（崩溃）** | **根本解决** | `arena_typing.ts` 对无品牌 `.narrow_to()` 移除 `skip("gated")` 改为 MVP 门禁下直报 `E0109`（透传 `allowVnext` 使 `--allow-vnext` 的 `E0330-P1` `gap` 不叠报），`call_sig.ts` 返回合法 `TypeResult<bt0, ArenaError>` 杜绝 `TyCoverageError` | `E0109-N19.jn`（无品牌 `p.narrow_to(a)?` → `E0109`） | `H14` `1e/0w E0109@6`（零崩溃） |
| **F4（漏测）** | **根本解决** | 将 3 个多分支语料彻底拆为单分支一文件 | `E0202-N72..N73`（2 文件）、`E0329-N2..N7`（6 文件）、`E0324-N3..N6`（4 文件） | `mutate.mjs A4,A6` 均 `exit=1` 击杀 |
| **F5（次要）** | **根本解决** | `safe_attr.ts` `collectSafeScopes` 补齐 `BlueprintTestBlock`（`test` 块）、`SpinFnDecl`、`ConstDecl`、`StaticDecl` | `W0307-N3.jn`（`test` 块未用 `@safe`）、`W0307-P2.jn`（`test` 块消 `W0306`） | `H22` `L26: W0307` |
| **F6（次要）** | **根本解决** | `bounds.ts` `checkRefCtorInnerBoxable` 增 `dedupSameLine` 参数，由 `check.ts:1370`（`NewExpr`）传 `true`，落实 P-33 §9.3 第 2 条同语句去重 | 既有 `H16` 覆盖 | `H16` `3e/0w E0327@9/10/12`（L12 仅 1 条） |
| **F7（提示）** | **根本解决** | ① `checkArenaComparison` 返回 `"ok" \| "err" \| false`，报错时 `check.ts` 不再向裸字面量回灌 `arena` 期望型，消除重复 `E0345`；② `ctfe.ts` `showType` 保留 `TypeRef.params`，正确显示 `arena(mut) T` / `arena(mut) []T` | 既有 `H21`/`H22`/`H23` 覆盖 | `H23` `3e/0w`（L13 仅 1 条 `E0345`）；`H21`/`H22` 显示 `arena(mut)` |
| **提案表纯追加** | **文档清理** | `docs/design/specs/proposal/README.md` P-33 行恢复原文“待随 `S2.3-1` 同批落地”并改用 `→` 追加实施完成状态 | — | — |

### 12.2 返工后提交态实测（`8d7320c1`）
- **`cd compiler && node tools/spec_corpus.ts --strict`：** 共 `1906` 条，`run 1862/1862` 通过，`gap 39`（`0` 误报），`known 5`。
- **`cd compiler && node tools/regress.ts`：** **40 / 40 ✅ PASS**（`E19` `tsc 0` 错误，`E34` `1990` 单元 / `570` 接受 / `0` `capability` / `gated` 保持 `S2.3–S4.1: 1, S3.4: 36`，`E36` `0` 冲突，`E37` `14/14`，`E40` `0` 绕过）。
- **`cd compiler && node tools/regress.ts --catalog`：** **`309 / 309`** 一致。
- **返工撤回变异（导出副本 `/tmp/mut-rework`，测完已删）：**
  - **`A4`（`mutate.mjs A4`）：** `exit=1`，`E0202-N72`/`N75`/`N77` 全部变红击杀（`1859/1862`）；
  - **`A6`（`mutate.mjs A6`）：** `exit=1`，`E0329-N7` 变红击杀（`1861/1862`）；
  - **`R1`（撤回 F1 `patterns.ts` 无品牌 `arena` 拒止）：** `E0216-N41.jn` `before=true after=false` → 🔴 **击杀**；
  - **`R2`（撤回 F2 `arenaDomainLockHit` 前缀匹配回退至仅根绑定）：** `E0202-N74.jn` `before=true after=false` → 🔴 **击杀**；
  - **`R3`（撤回 F3 `narrow_to` `E0109`）：** `E0109-N19.jn` `before=true after=false` → 🔴 **击杀**；
  - **`R4`（撤回 F5 `BlueprintTestBlock` 收集）：** `W0307-N3.jn` `before=true after=false` → 🔴 **击杀**。
- 既有 `D242` 不在本单范围，已由验收线登记台账。

---

## 流程摩擦

1. **交接单 `E0322` 语料 `mode: gap` 要求与 `spec_corpus.ts` 校验规则冲突：** 交接单“本单不做”第 3 条同时要求“本单期间这类写法只报 `W0204`”与“`E0322` 语料保持 `gap`（归属 1b）”，但 `compiler/tools/spec_corpus.ts` 的 `gap` 分支会把多出的 `W0204` 判为现行误报导致回归失败；已按第 0 步核对答复定案：`E0322-N1.jn` 改 `mode: known`（归 1b），`E0322-P1.jn` 补 `@safe` 保持 `mode: gap`、`expect: -`。
2. **`W0307` 对既有含错误 `@safe` 语料的波及未在交接单 `impact-predict` 提示中提及：** 严格落实 `W0307` 会波及 8 个既有 `run` 语料（`E0202-N34`、`E0227-N5/N19/N23/N26/N31/N34/N36`）及 `E0112-P2`/`E0202-P18` 与 7 个历史 `docs/tests` 探针；已按第 0 步核对答复确认为严格口径，在实施期同步更新上述语料并先单独成刀完成 `W0201` 零漂移迁移。
3. **`builtin_sync.ts` 对阶段 2 现行 `marker_trait` 的导出过滤限制：** `builtin_sync.ts` 原按文档表第 3 列 `stage === 1` 过滤 `stage1Types` 且保留了状态列反引号（``"`现行`"``），导致 `marker.jni` 中标注“阶段 2 / `现行`”的 `ArenaStorable` 无法进入 `AUTO_MARKER_TRAITS` / `PRELUDE_BUILTIN_NAMES`；已扩充 3 行条件纳入所有状态为 `现行` 的 `marker_trait` 并同步生成物，无需把 `marker.jni` 错标成阶段 1。
4. **`impact_scan` 配对 `.jni` 路径登记规则与第 0 步 3 条品牌 `gap` 正例归属微调：** `impact_scan` 对配对探针目录同时登记 `.jn` 与 `.jni` 两条路径（因此 `h06_stmt_safe_contexts/case.jni` 亦列入 `expected_new_accept`）；另 `E0329-P1`/`E0331-P1`/`W0204-P1` 实际含品牌写法，保持原文件未改留 1b（另补无品牌 `P2`），故该 3 条从第 0 步假设的 `contentDiffers` 归入 `expected_other_change`，并移除实际未变化的 `h01_safe_method_jn/case.jn`（其 `@safe` 已消除 `W0201`）。
5. **`fuzz.ts` 暂未支持 `--seed` 显式透传与无品牌 Arena 生成算子：** 运行 `node tools/fuzz.ts --n 3000 --seed 20261123` 时工具实际采用内置随机种子 `1784` 且尚无无品牌 `arena` 算子；已在日志实报实测种子 `1784`（`2,365` 变体 / `391,533` 步，零缺陷），并将 Arena 专用 fuzz 算子按交接单口径记入“已知未实现”留 `S2.3-3`。
6. **`decl_check` 原未透传 `allowVnext` 与 `gap` 语料 `E0330-P1` 冲突：** 返工 F3 将无品牌 `.narrow_to()` 改为在 `decl_check` 内报 `E0109` 后，`spec_corpus` 用 `--allow-vnext` 跑 `E0330-P1.jn`（`mode: gap`）会因 `decl_check` 不知 `allowVnext` 而误报 `E0109`；已向 `checkDeclRules` / `DeclCheckInputs` 透传 `allowVnext`（字段总数 30 ≤ FC-4 上限 32），在 MVP 下报 `E0109` 且 `--allow-vnext` 下不误报。

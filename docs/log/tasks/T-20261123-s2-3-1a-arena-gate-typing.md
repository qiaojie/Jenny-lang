# 任务日志：T-20261123-s2-3-1a-arena-gate-typing

- **Agent：** `agy-code`
- **状态：** 🚧 进行中（第 0 步设计卡完成，待独立核对）
- **来源：** 批次 `B-20261122-s2-wave1` 第 2 单，交接单 [`T-20261123-s2-3-1a-arena-gate-typing.md`](../../handoff/T-20261123-s2-3-1a-arena-gate-typing.md)
- **分支与起点：** 工作分支 `orch/T-20261123-s2-3-1a-arena-gate-typing`（起点 `c3a6d5aa`，分叉自 `f7741b2f`；当前 `origin/develop` 为 `549e706d`）
- **前置依赖：** `T-20261122-s2-3-0-arena-spec`（已合入 `develop` `51625ff8`）

---

## 0. 设计卡总览（改什么 / 不改什么）

### 本单改什么（`IMPLEMENTING` 阶段）
1. **P-33 §9 `ArenaStorable` 同批切换（规范级别 A）：** 规范卷（`next/00` §1.7.1、`next/01` §1.1 / §1.1.1 / §1.2 / §4.1 / §4.3、`next/04` §6.2、`next/08` `E0327`/`E0343`/`E0513`/`E0515`、`next/10`）、真值源（`library/builtin/marker.jni`、`library/builtin/arena.jni`）、生成物（`builtin-sync`、`diag-sync`）、编译器（`predicates.ts` 删 `FROZEN_STORABLE` 且 `paramAnswer` 答 `"no"`、`USER_ALLOWED_SUPERTRAIT_MARKERS` 加入 `ArenaStorable` 与 `E0105` 提示、`bounds.ts`/`type_utils.ts`/`check.ts` 约束落点与泛型别名展开去重优先级）、P-33 状态行与提案总表、P-33 §9.6 全部 13 行正反例语料与 `predicates` 单测两处翻转。
2. **放开无品牌 Arena 与语句级 `@safe` 门禁：**
   - 仅放开**无品牌** `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`、`new arena(a) T { … }`、`BumpArena`、`ArenaError` 与语句级 `@safe`（`AnnotatedStmt`，同步更新 `next/00` 附录 A 与 `ebnf_sync.ts` 并跑 `grammar-sync`、`next/09` `@safe` 行注记）。
   - **已核实可精确分离门禁（无需 `NEED_HUMAN`）：** `syntax/types/index.ts` 中 `TypeRef` 携带 `brand: string | null`，只放 `brand === null`；`TypeBrand` 门禁原样保留，故 `BumpArena<'a>`、`arena('a) …`、`arena('a)? …` 等品牌形态继续报 `E0109`。
3. **补全无品牌 Arena 定型与规则：**
   - 接入 `BASE_BUILTIN_INDEX`（唯一真值源 `arena.jni`，零平行方法表），补全 5 种无品牌 `arena` 形态与 `BumpArena` 的方法、内建 `Eq`/`Clone`、`get_mut()?` 左值位置、`null` 兼容（无品牌可空，C15 同口径）、`compat` 肯定式匹配、`borrow_cfg` `CoreType` 哨兵与 `BumpArena` 独占所有权建模。
   - 落地 `E0323`、`E0324`、`E0325`、`E0327`/`E0515`/`E0513`/`E0343`、`E0328`、`E0329`（临时失败关闭 `TEMP(T13)`）、`E0331`、`E0202`（同函数派生借用存活时域所有者重绑定/`drop`/覆写）、`E0345`（身份比较与值混写、切片下标路径不窄化）、`W0204`、`W0306`、`W0307`。
   - 统一函数级与语句级 `@safe` 消警与 `W0307` 至单一后处理入口 `verify/safe_attr.ts`。
   - `E0112-N16`～`N18` 按 S2.3-0 返工复核 §6 拆成一种写法一个文件并去掉 `E0109` 期望；`E0109-N7/N8/N12/N13/N14` 改测仍 deferred 的 `ChannelError`；`E0109-N17` 退役/转为测试其他仍 deferred 构造；`E0109-N18` 去掉 `E0203` 保留 `E0109`。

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
| `compiler.md` **`D233`**（已关闭 `ec116205`） | `borrow_cfg` / `ownership_checker` 不透明类型只读前置修补 | **前置已满足** | 已在 `develop` 关闭，但需注意本单须把无品牌 `arena` 族从“不透明占位”升级为正式 `CoreType` 建模，以免 `arena(mut) []T` 误报 `E0106`（见 §6 先红 `R-E0325`） |
| `compiler.md` `D25` / `D113` / `D125` / `D128` / `D195` / `D202`、`spec_gap_ledger.md` `G-13` | 均已关闭 | **无需动作** | 核实全部处于关闭态 |
| `compiler.md` 临时措施表当前最大号 **`T12`** | 现役仅 `T12`（元组自动特征归纳，待 P-29 退役） | **本单新增 `T13`** | 本单登记 **`T13`**（`TEMP(T13)`：无品牌 `arena` 直接访问失败关闭 `E0329`，退役时点 `1b`） |

---

## 2. 全链路触点清单与无平行表核对（SOP §4.2）

### 2.1 管线全链路触点逐项核对

| 阶段 | 文件与符号 | 处置 | 具体变更与约束 |
| :--- | :--- | :--- | :--- |
| **门禁（类型头）** | `compiler/src/syntax/types/index.ts:22-35` | **只放无品牌** | `TypeRef` 规则改为：`c === "arena" ? (n as { brand: string \| null }).brand !== null : (c !== "heap" && c !== "handle" && c !== "borrow")`；`TypeBrand` 规则原样不动（`BumpArena<'a>` 仍报 `E0109`） |
| **门禁（`new` 表达式）** | `compiler/src/syntax/new_expr/index.ts:121-125` | **只放无品牌** | `NewExpr` 规则豁免 `ctor === "arena"`（若 `a` 为 `BumpArena<'a>`，其声明处已由 `TypeBrand` 报 `E0109`） |
| **门禁（语句级 `@safe`）** | `compiler/src/syntax/core_stmt/index.ts:157-164`、`compiler/src/grammar/ebnf_sync.ts:151`、`docs/design/specs/next/00_syntax_and_control_flow.md:674` | **改** | 移除 `AnnotatedStmt` 的 `E0109` 门禁规则；从 `WHOLE_DEFERRED_PRODUCTIONS` 移除 `"AnnotatedStmt"` 并去掉 `next/00` 附录 A 的 `deferred` 注释，运行 `grammar-sync`（否则 `feature_gate.ts:95-102` `validateGateRules` 失败）；保留 S2.3-0 已实现的语句级 `@safe` 6 类白名单与 `E0112` 校验 |
| **门禁（延迟属主/错误名）** | `compiler/src/verify/predicates.ts:131,140`、`compiler/src/sema/builtins.ts:53` | **改** | `DEFERRED_HOSTS` 删除 `"BumpArena"`；`DEFERRED_ERRORS` 删除 `"ArenaError"`；`STAGE2_OPENED_ERRORS` 新增 `"ArenaError"` |
| **真值源与生成物** | `library/builtin/marker.jni`、`library/builtin/arena.jni`、`compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts`、`diagnostics/registry.gen.ts` | **改（同批切换）** | `marker.jni` 增 `pub trait ArenaStorable {}`；`arena.jni` 4 个泛型方法（`alloc_slice`/`alloc_slice_fill`/`alloc_slice_mut`/`empty_slice`）增 `<T: ArenaStorable>` 约束，`ArenaRef`/`ArenaMutRef` 与 `ArenaSlice`/`ArenaMutSlice` 对齐 `Boxable`/`ArenaStorable` 约束；同步跑 `builtin-sync` / `diag-sync` / `grammar-sync` |
| **名字解析与超 trait 白名单** | `compiler/src/syntax/core_decl/index.ts`、`compiler/src/frontend/rd_parser.ts` / `forbid.ts`、`compiler/src/verify/decl_check/decl_rules.ts` | **改** | `USER_ALLOWED_SUPERTRAIT_MARKERS` 加入 `"ArenaStorable"`（连同 `E0105` / `E0513` 提示文案）；`impl ArenaStorable for T` 报 `E0513`；`dyn ArenaStorable` 报 `E0343`（标注 8 项标记特征） |
| **内建方法与特征索引** | `compiler/src/sema/builtin_index.ts:392-401`（`builtinHostKeyAndArgs`） | **改（单一真值源）** | 为 `t.ctor === "arena"` 补 5 种无品牌宿主键映射：`arena str` → `"ArenaStr"`、`arena []T` → `"ArenaSlice"`、`arena(mut) []T` → `"ArenaMutSlice"`、`arena(mut) T` → `"ArenaMutRef"`、`arena T` → `"ArenaRef"`（带品牌仍返回 `null`）。`lookupBuiltinMethod` / `lookupBuiltinTraitImpl` / `checkBuiltinTraitImplBounds` 自动消费 `arena.jni`，**零平行方法表** |
| **类型良构检查** | `compiler/src/verify/type_wellformed.ts` | **改** | 豁免 `arena []T` / `arena(mut) []T` 不报 `E0203`（视图载荷豁免）；保留 `arena T?` / `arena (T?)` 报 `E0304`；接入无品牌 `arena(mut) str` → `E0323`、无品牌 `arena? T` / `arena? []T` / `arena(mut)? []T` → `E0331`；具体类型 `arena T` / `arena []T` 的 `ArenaStorable` 检查 → `E0327`（按 P-33 §9.5 与 `E0304`/`E0305`/`E0515` 去重优先） |
| **谓词判定** | `compiler/src/verify/predicates.ts` | **改** | 删 `FROZEN_STORABLE`；`arenaStorable` 改为严格 `TrivialCopy(T) ∧ ¬IsView(T)`（`Vec<i64>` 翻转为 `no`）；`paramAnswer` 对无约束泛型参数 `T` 答 `"no"`（需显式 `: ArenaStorable` 约束）；`BumpArena` 为 `unique` / `NeedsDrop` / `Send = false` / `ArenaStorable = false`；无品牌 `arena` 族为 `TrivialCopy` / `ArenaStorable = true` / `Send = false` |
| **定型与约束** | `compiler/src/verify/decl_check/{bounds,type_utils,compat,call_sig,member_access,synth,check,codes}.ts`、`compiler/src/verify/bound_alias.ts` | **改（核心逻辑入 `verify/arena/`）** | ① `bounds.ts`/`type_utils.ts`：`ArenaStorable` 满足性判定（泛型参数看声明约束 + `TrivialCopy` 仍须显式 `ArenaStorable` 或按 P-33 §9.2 `ArenaStorable` 独立判定，核对 P-33 §9.6 行 8：`<T: Boxable + TrivialCopy>` 缺 `ArenaStorable` 报 `E0515`，`<T: ArenaStorable>` 隐含 `TrivialCopy` 且在 `arena T` 时还需 `Boxable`；`arena []T` 只要求 `T: ArenaStorable` 不要求 `Boxable`；泛型别名展开按 P-33 §9.5 保留 `E0327`/`E0515`/`E0305` 优先级）；② `compat.ts`：肯定式 `arena` 兼容规则——同形态一致、`null` 可赋给全部 5 种无品牌 `arena`（C15 同口径）、`arena(mut) T → arena T` 隐式降级允许、`arena(mut) []T → arena []T` 允许并产出 `W0306`、反向降级（`arena → arena(mut)`）报 `E0324`、值与 `arena` 混写报 `E0345`（提示 `*p`/`p.get()?`）；③ `call_sig.ts`（`placeCallType`/`lvalueType`）：扩展 `get_mut()?` 支持 `arena(mut) T` 与 `arena(mut) []T`，只读 `arena T`/`arena []T` 写入或调 `mut self` 报 `E0324`；④ `synth.ts`/`check.ts`：`new arena(a) T { … }` 定型为 `arena(mut) T`（检查 `a: BumpArena`、`T: Boxable + ArenaStorable`），`==`/`!=` 身份比较（无品牌 C15 规范化 `Eq`、禁 `Hash`），`s[i]` 与经 `arena` 字段路径禁止可空窄化，无品牌直接字段/方法/下标/`for`/`str` 访问由 `verify/arena/` 报 `E0329`（`TEMP(T13)`） |
| **借用 CFG 与所有权** | `compiler/src/verify/borrow_cfg/{types,build}.ts`、`compiler/src/verify/ownership_checker.ts` | **改（薄钩子）** | ① `borrow_cfg/types.ts`：`CoreType` 扩展 `arena` 5 种哨兵与 `BumpArena` 属主（`storageClass = unique`、`hasUnknown = false`、`isView = false`）；② `borrow_cfg/build.ts`：保留 `AnnotatedStmt` 里的语句级 `@safe` span 元数据供 `safe_attr.ts` 使用，移除 `BcFn.safe` 对 `W0201` 的就地消警；③ `ownership_checker.ts`：删 `curSafe` 就地消警，接 `verify/arena/` 钩子检查 `E0325`（平凡 arena 对象内联数组视图/`for` 借用、整段 `arena(mut) []T` 及 `Origin={m}` 派生位置 `mut` 交出）、`E0328`（`get()`/`get_mut()` 局部令牌 `Origin={b}` 派生视图逃出函数）、`E0202`（同函数派生借用存活时域所有者重绑定/`drop`/覆写）、`W0204`（无品牌指针逃逸：`return`/存更长寿位置/逃逸闭包捕获）、`W0306`（`m = s.get_mut()?` 借出只读 `[]T` 视图） |
| **效应推断** | `compiler/src/verify/effect_inferencer.ts` | **核实，小改/不改** | `new arena(a) …`、`BumpArena.new` 等不涉及新效应（仅 `OOM` 属故障非效应；`ArenaError` 走标准 `! ArenaError` 报错通道）。需确认 `AnnotatedStmt` 遍历透明透传内部语句的效应（核对递归分支） |
| **跳过审计** | `compiler/src/verify/skip_audit.ts` | **改（只清无品牌）** | 归属 `S2.3` 的无品牌 `arena`/`BumpArena` 跳过点全部改为真实检查；品牌形态跳过点保留给 `1b`（确保 `skip_gate --census` 中 `S2.3` 无品牌 `gated` 清零、`capability` 保持 `0`） |
| **覆盖守卫** | `compiler/src/verify/ty_coverage.ts` | **核实/补齐** | 确认 `TypeRef(ctor="arena")` 与 `AnnotatedStmt` 在穷尽遍历中已覆盖、无 `TyCoverageError` 泄漏 |
| **JS 参考执行后端** | `compiler/src/backend/js/gen.ts` | **不改** | Arena `jrt` 运行时归属 `S2.3-2`；本单正例语料一律 `exec: skip` |
| **单测与门禁测试** | `compiler/tests/c1_gate/run_tests.ts`、`compiler/tests/predicates/run_tests.ts` | **改** | `c1_gate` 翻转无品牌 `arena` 与 `AnnotatedStmt` 为放开、断言品牌 `arena('a)`/`BumpArena<'a>` 仍报 `E0109`；`predicates` 翻转 `Vec<i64>` 与无约束 `T` 的 `arenaStorable` 预期 |

### 2.2 `library/builtin/arena.jni` 29 个方法逐条核对与消费点

经逐条比对 `library/builtin/arena.jni`、`next/04` 与 `next/10`，**全部 29 个方法签名与规范完全一致，无冲突**。按 P-33 §9.3 / §9.7，仅需为 `BumpArena` 的 4 个泛型切片分配方法补 `<T: ArenaStorable>`（并对齐 `ArenaRef`/`ArenaMutRef`/`ArenaSlice`/`ArenaMutSlice` 类型参数约束）。

| 宿主 | 方法列表（共 29 个） | 品牌相关？ | 本单消费点（全部经 `BASE_BUILTIN_INDEX`） |
| :--- | :--- | :--- | :--- |
| `BumpArena`（6） | `new(cap: isize)`、`alloc_str(s: str)`、`alloc_slice<T: ArenaStorable>(src: []T)`、`alloc_slice_fill<T: ArenaStorable>(len: isize, init: T)`、`alloc_slice_mut<T: ArenaStorable>(len: isize, init: T)`、`empty_slice<T: ArenaStorable>()` | 否（无品牌形态全开；品牌重载 `BumpArena<'a>` 留 1b） | `decl_check/call_sig.ts` 查 `BASE_BUILTIN_INDEX` 解析静态/实例调用；`bounds.ts` 校 `<T: ArenaStorable>`（缺约束报 `E0515`，具体类型非法报 `E0327`） |
| `ArenaRef<T>` / `arena T`（4） | `get`、`get_opt`、`eq`、`clone`（另 `narrow_to` 属品牌方法） | `narrow_to` 留 **1b**（仍由未注册品牌/门禁拦或显式拒） | `builtinHostKeyAndArgs` 映到 `"ArenaRef"`；`get()`/`get_opt()` 产出 `T ! ArenaError` / `T?`；`eq`/`clone` 走内建 trait impl |
| `ArenaMutRef<T>` / `arena(mut) T`（6） | `get`、`get_opt`、`get_mut`、`set`、`eq`、`clone` | `narrow_to` 留 **1b** | 映到 `"ArenaMutRef"`；`get_mut()?` 入 `placeCallType`/`lvalueType` 与 `ownership_checker` 局部借用绑定 `Origin={b}` |
| `ArenaStr` / `arena str`（4） | `get`、`get_opt`、`len`、`eq`、`clone`（核对共 4/5 项，以 `arena.jni` 为准） | 否 | 映到 `"ArenaStr"`；`get()`/`get_opt()` 产出 `str ! ArenaError` / `str?`（局部令牌 `Origin={b}`，逃出报 `E0328`）；`len()` 直接返回 `isize` 不查表项；切片下标 `s[i..j]` 产出 `arena str` |
| `ArenaSlice<T>` / `arena []T`（4） | `get`、`get_opt`、`len`、`at`、`eq`、`clone` | 否 | 映到 `"ArenaSlice"`；`get()`/`get_opt()` 产出 `[]T ! ArenaError` / `[]? T`（`Origin={b}`，`E0328`）；`at(i)` 产出 `arena T`；`len()` 返回 `isize`；只读切片调 `get_mut`/`set` 报 `E0324`（或方法不存在统一收口为 `E0324`） |
| `ArenaMutSlice<T>` / `arena(mut) []T`（5） | `get`、`get_opt`、`get_mut`、`len`、`at`、`set`、`eq`、`clone` | 否 | 映到 `"ArenaMutSlice"`；`get()`/`get_opt()` 产出只读 `[]T` 且触发 `W0306`；`get_mut()?` 产出局部可写切片绑定 `m`（表面型 `[]T`，`Origin={m}`，禁整段 `mut` 交出 `E0325`，借出只读 `[]T` 视图触发 `W0306`）；`at(i)` 产出 `arena(mut) T` |

> **重要实现确认：** `sema/builtins.ts:104-143` 的 `parseCoreTypeStr` 不能解析 `"arena str"` / `"arena []T"` / `"arena(mut) []T"` / `"[]? T"`，但 **`BASE_BUILTIN_INDEX`（由 `builtins_ast.gen.ts` 驱动）已经持有完整的 Surface AST 签名**；因此直接扩展 `builtin_index.ts:392-401` 的 `builtinHostKeyAndArgs` 即可完整消费 `arena.jni`，**不需要任何平行表或手写签名字符串**，且全程无新增模块级可变状态（E37 安全）。

---

## 3. 落点与拆分决定（坑 1）

实测当前大文件行数：
- `compiler/src/verify/ownership_checker.ts`：**3,889 行**
- `compiler/src/backend/js/gen.ts`：**3,964 行**
- `compiler/src/verify/decl_check/check.ts`：**2,174 行**
- `compiler/src/verify/borrow_cfg/build.ts`：**1,412 行**

**落点决定：**
1. **新建 `compiler/src/verify/arena/` 目录**（模块拆分为 `arena_typing.ts` 与 `arena_ownership.ts`，经 `index.ts` 导出）：
   - `arena_typing.ts`：承载无品牌 Arena 的类型规则（`E0323`/`E0331`/`E0327` 去重优先级）、`compat` 肯定式规则（`E0324`/`E0345`/`W0306`）、`get_mut` 左值与只读写入拒止（`E0324`）、切片下标/胖指针字段不可窄化判定、`TEMP(T13)` 直接访问失败关闭（`E0329`）。
   - `arena_ownership.ts`：承载所有权侧 Arena 规则，由 `ownership_checker.ts` 通过薄调用点触发——`E0325`（平凡 arena 对象内联数组视图/`for` 借用、整段 `arena(mut) []T` 及 `Origin={m}` 派生位置 `mut` 交出）、`E0328`（`get()`/`get_mut()` 局部令牌 `Origin={b}` 逃出）、`E0202`（同函数派生借用存活时域所有者 kill）、`W0204`（无品牌指针逃逸）、`W0306`（`m = s.get_mut()?` 借出只读 `[]T` 视图）。
2. **新建 `compiler/src/verify/safe_attr.ts`**：承载统一的 `@safe` 消警与 `W0307`（详见 §4）。
3. **不拆 `ownership_checker.ts` 与 `gen.ts`：** `gen.ts` 本单零改动；`ownership_checker.ts` 只增约 30～50 行薄钩子并删除旧 `curSafe` 逻辑，净增极小，不做预防性等价大拆。
4. **严格边界：** `verify/arena/` 内**不预留**任何品牌表、品牌作用域或 kill 点版本状态（留给 1b 设计卡统一定义）。

---

## 4. `@safe` 消警与 `W0307` 单一入口

为杜绝函数级/语句级各写一套，以及避免 `W0306`（产自 `decl_check` 与 `ownership_checker`）与 `W0201`/`W0204`（产自 `ownership_checker`）分散消警，采用**唯一汇总后处理**：

1. **统一产警、不在产生点消警：** 移除 `ownership_checker.ts` 的 `curSafe` 判定（原第 263/574/618/3371 行）；`W0201`、`W0204`、`W0306` 一律由各检查器无条件发出。
2. **单一入口 `applySafeSuppressions(core, diagnostics)`（`compiler/src/verify/safe_attr.ts`）：** 在 `sema/check.ts` `checkModuleReport` 汇总完 `decl_check` 与 `ownership_checker` 全部诊断后调用**恰好一次**。
3. **封闭可消集合：** `SAFE_SUPPRESSIBLE = new Set(["W0201_GUARD_ESCAPE", "W0204_ARENA_ESCAPE", "W0306_ARENA_MUT_SLICE_NARROWING"])`；其余所有错误与警告（含 `W0304`/`W0307`/`E0202`/`E0227` 等）永不被 `@safe` 消除。
4. **作用域收集规则：** 遍历 `core` 收集所有**合法** `@safe("非空")` 标注（对已在前端/语义检查报 `E0112` 的非法标注——如空标注、空串、`.jni` 上、白名单外语句——**跳过收集**，避免 `E0112-N4/N5/N15..N18` 叠加误报 `W0307`）：
   - **函数级作用域：** 有函数体的 `FnDecl`（自由函数与 `impl` 方法），覆盖区间 = `fn.body.span`。
   - **语句级作用域：** 合法 6 类白名单 `AnnotatedStmt`，覆盖区间 = `stmt.span` 扣除其内部嵌套的 `ClosureExpr.body.span`（落实 P-07 §3.4.3“语句级 `@safe` 不进入闭包体”）。
5. **匹配与 `W0307` 判定：** 对每条可消除警告，按源码 span 查找包含它的**最内层**合法 `@safe` 作用域；命中则消除该警告并将该作用域记为 `used = true`。遍历完毕后，所有 `used === false` 的合法 `@safe` 作用域在其属性 span 处报 `W0307_UNUSED_SAFE_ATTR`。

### 需第 0 步核对确认的两项语料口径边界
- **边界 A（报错函数内既有 `@safe` 标注是否报 `W0307`）：** 实测全仓有 8 个既有 `mode: run` 语料（`E0202-N34`、`E0227-N5/N19/N23/N26/N31/N34/N36`）以及 7 个 `docs/tests` 历史探针在测试“`@safe` 不豁免 `E0202`/`E0227`”时，函数体里**没有** `W0201` 被消除（`w0201Sup = 0`）。
  - 按 `next/09` 与 P-07 §3.4.4 严格字面口径（“覆盖范围内无任何可消除警告时报 `W0307`”），上述标注确实未消除任何可消除警告，会产出 `W0307`；若走此严格口径，需同步更新这 8 个语料的 `expect` 增列 `W0307`（另 `E0112-P2` 和 `E0202-P18` 属零错误文件但确有未消警 `@safe`，无论如何均需在 `IMPLEMENTING` 更新用例使其消除真实警告或改写）。
  - 本设计卡默认按**规范严格口径**实现（同时在 §7 `impact-predict` 列出那 7 个 `docs/tests` 探针为 `expected_other_change`）；若第 0 步核对认为“函数内存在错误时跳过 `W0307`”更符合预期，请在 `step0_notes` 明确指示。
- **边界 B（`E0322-N1` 语料在 1a 期间的 `mode`）：** 见下方 `## 流程摩擦`。

---

## 5. 编号必做失败关闭防线清单（Fail-Closed Checklist）与临时措施登记

凡放开无品牌门禁后、1b 完成前可能产生悬空访问或越权写入的路径，一律失败关闭：

| 编号 | 风险场景 | 失败关闭动作与报码 | 落点 | 性质与退役计划 |
| :--- | :--- | :--- | :--- | :--- |
| **FC-1** | 无品牌 `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 的直接字段读写、方法调用、下标、`for`、`*p` 解引用、把 `arena str` 当 `str` 用 | 无 kill 点证明，一律报 **`E0329_ARENA_ACCESS_UNPROVEN`**，fix_recipe 引导改写 `x.get()?` / `x.get_opt()` | `verify/arena/arena_typing.ts` | **临时措施，登记为 `T13`（`// TEMP(T13):`）**；退役时点：`1b` 实现 kill 点实例化溯源与直接访问证明后放宽 |
| **FC-2** | 经只读 `arena T` / `arena []T` 写入、调 `mut self`、调 `get_mut`/`set`、或把只读赋给 `arena(mut)` | 一律报 **`E0324`**；`compat` 对 `arena` 族采用肯定式白名单，未命中一律 **`E0345`** | `verify/arena/arena_typing.ts`、`compat.ts` | **根本解决** |
| **FC-3** | `arena(mut) str` | 一律报 **`E0323`** | `verify/arena/arena_typing.ts`、`type_wellformed.ts` | **根本解决** |
| **FC-4** | 非 `ArenaStorable` 类型（`String`、`Vec<T>`、`heap T`、含视图结构体、非平凡枚举等）进入 `arena T` / `arena []T` / `new arena(a)` / `alloc_slice*` | 具体类型报 **`E0327`**，缺约束泛型报 **`E0515`**（`predicates.paramAnswer` 对无约束 `T` 答 `"no"`，绝不乐观放行） | `predicates.ts`、`type_wellformed.ts`、`bounds.ts` | **根本解决** |
| **FC-5** | 平凡 arena 对象内联数组取视图/`for` 借用；整段 `arena(mut) []T` 及 `Origin={m}` 派生位置以 `mut` 交出 | 一律报 **`E0325`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-6** | `get()`/`get_mut()` 产出的局部借用绑定 `Origin={b}` 派生视图经 `return` 或 `mut` 去向逃出函数 | 一律报 **`E0328`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-7** | 同函数内派生借用存活时，对所属 `BumpArena` 执行重绑定 / `drop` / 字段覆写 | 一律报 **`E0202`** | `verify/arena/arena_ownership.ts` | **根本解决** |
| **FC-8** | 品牌写法（`BumpArena<'a>`、`arena('a) …`、`narrow_to()`）与未知无品牌 Arena 表达式定型 | 品牌写法由 `TypeRef(brand !== null)` / `TypeBrand` 门禁持续拦截报 **`E0109`**；放开的构造若无法定型报 **`E0348`**，严禁落进 `gated`/`capability` 放行 | `syntax/types/index.ts`、`decl_check`、`skip_audit.ts` | **根本解决**（门禁部分于 `1b` 正式放开） |

> **特注（`E0322`）：** 返回或外存局部 `BumpArena` 产物的编译期拦截（`E0322`）依赖域溯源，归属 **1b**。1a 期间这类写法触发 `W0204`，且因无品牌访问均走 `get()` 校验与 FC-1 `E0329` 拦截，不会产生静默悬空访问；按交接单要求记入 §9“已知未实现”。

---

## 6. 第 0 步先红实测与探针维度

### 6.1 基线门禁实测（`HEAD c3a6d5aa`）
- `cd compiler && node tools/skip_gate.ts --census` 实测结果：
  - 总单元 `1927`，被接受 `542`；
  - `reported`：`101`（`2` acc）；`gated`：`37`（`1` acc：`gated/E0221`）；`external`：`128`（`77` acc）；`capability`：`68`（`0` acc）。

### 6.2 现有 22 个 Arena / `@safe` `gap` 语料在 `--allow-vnext` 下的先红实测

运行 `jenny check --allow-vnext` 检查 `E0322`～`E0325`、`E0327`～`E0329`、`E0331`、`W0204`、`W0306`、`W0307` 全部 22 个现有 `gap` 语料：
- **22/22 全部产出 0 诊断**，其中全部 11 个反例（`E0322-N1`、`E0323-N1`、`E0324-N1`、`E0325-N1`、`E0327-N1`、`E0328-N1`、`E0329-N1`、`E0331-N1`、`W0204-N1`、`W0306-N1`、`W0307-N1`）**100% 先红（漏报）**。

现有 `gap` 语料在 `IMPLEMENTING` 阶段的处理清单：
- **转 `run`（18 个）：** `E0323-N1/P1`、`E0324-N1/P1`、`E0325-N1/P1`、`E0327-N1/P1`、`E0328-N1/P1`、`E0329-N1/P1`、`E0331-N1/P1`、`W0204-N1/P1`、`W0306-N1/P1`、`W0307-N1/P1`（注：`E0327-P1`、`E0328-P1`、`W0306-N1`、`W0306-P1` 均 `return` 了无品牌 arena 指针而未标 `@safe`，`IMPLEMENTING` 中须调整返回形态或按意图加 `@safe` 以免触发无关 `W0204`）。
- **保持归属 1b（4 个及品牌系列）：** `E0322-N1/P1`（见“流程摩擦”，建议 `E0322-N1` 暂切 `mode: known`、`E0322-P1` 补 `@safe` 或同标 `known` 归 1b）；含品牌的 `E0321-*`、`E0330-*`、`E0332-*`、`E0333-*`、`E0334-*` 保持 `gap`（归属 1b）。

### 6.3 24 条定向 `--allow-vnext` 先红探针实测结果

| 探针组 | 覆盖规则 | 当前实测（`--allow-vnext`） | 状态 |
| :--- | :--- | :--- | :--- |
| `P33-9.6-1` | 无约束 `fn f<T>` + `arena T` | `E0211, E0515`（缺 `ArenaStorable` 联合提示） | 🔴 先红 |
| `P33-9.6-2/3/5/9/10` | `ArenaStorable` 特征名本身（约束/超 trait/`impl`/`dyn`） | `E0347`（未声明） | 🔴 先红 |
| `P33-9.6-6` | 具体非 `ArenaStorable`（`String`）入 `new arena(a)` 与 `arena []String` | `0` 诊断（漏报 `E0327`） | 🔴 先红 |
| `P33-9.6-8` | `<T: Boxable + TrivialCopy>` 用作 `arena T` | 缺 `ArenaStorable` 判定（原测试 `<T: TrivialCopy>` 仅报 `Boxable` 的 `E0515`） | 🔴 先红 |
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
3. **五维探针（防坑指南 §5.1）：** 对 `ArenaStorable` 缺约束（`E0515`）与 `E0324` 两条规则，各覆盖本地、成员导入、模块限定、跨包同名、配对 `.jni` 五种写法。
4. **成对同构探针：** 针对类型别名、括号分组、字段路径、闭包捕获（含语句级 `@safe` 不进入闭包体）各补至少一对正反例。
5. **分支覆盖（SOP §5 G2）：** `E0323`/`E0324`/`E0325`/`E0327`/`E0328`/`E0329`/`E0331`/`E0202`/`W0204`/`W0306`/`W0307` 每个独立判定分支至少一格反例 + 成对正例。
6. **`predicates` 单测两处翻转：** `Vec<i64>` 的 `arenaStorable` 翻为 `false`；无约束泛型参数 `T` 的 `arenaStorable` 翻为 `"no"`。

---

## 7. 影响面预测（`impact-predict`）

经 `checkFile(abs, false)` 全仓扫描所有含 `@safe`、`arena`、`BumpArena`、`ArenaError`、`ArenaStorable` 的 `.jn`/`.jni` 文件（共 62 个 `@safe` 文件与全部 Arena 语料/探针），预测结果如下：

- **将在 `IMPLEMENTING` 中主动修改的文件（进入 `impact_scan` `contentDiffers`，不列在下述未改文件数组）：**
  - `library/builtin/marker.jni`、`library/builtin/arena.jni`
  - `compiler/tests/spec_corpus/E0109/E0109-N7.jn`、`N8.jn`、`N12.jn`、`N13.jn`、`N14.jn`、`N17.jn`、`N18.jn`
  - `compiler/tests/spec_corpus/E0112/E0112-N15.jn`、`N16.jn`、`N17.jn`、`N18.jn`、`E0112-P2.jn`
  - `compiler/tests/spec_corpus/E0202/E0202-P18.jn`；以及（按 §4 严格口径更新 `expect` 增列 `W0307` 时）`E0202-N34.jn`、`E0227-N5.jn`、`N19.jn`、`N23.jn`、`N26.jn`、`N31.jn`、`N34.jn`、`N36.jn`
  - 转 `run` 的 18 个 Arena/`@safe` 语料（`E0323`～`E0325`、`E0327`～`E0329`、`E0331`、`W0204`、`W0306`、`W0307`）与 `E0322-N1/P1`（若切 `known`）
- **未修改文件（参与 `impact_scan` 逐文件比对）的精确预测：**
  - `expected_new_accept`（3 个）：语句级 `@safe` 门禁放开后从 `E0109` 变为零错误（仅余 `W0307` 警告）。
  - `expected_new_reject`（0 个）：无原零错误文件变为报错。
  - `expected_other_change`（35 个）：
    - 11 个含 `BumpArena<'a>` 的未改品牌 `gap` 语料（`E0303-P1`、`E0321-N1/P1`、`E0330-N1/P1`、`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1`）：因 `"BumpArena"` 移出 `DEFERRED_HOSTS`，每处 `BumpArena<'a>` 少 1 条 `BumpArena` `E0109`（含 `E0330-N1`/`E0332-P1` 里的无品牌 `arena`/`BumpArena` 亦消退 `E0109`），但保留 `TypeBrand` 与 `arena('a)` 的 `E0109`（错误数仍 > 0）；
    - 5 个无品牌 Arena 历史探针与旧语料：`E0109` 减少或转为 `E0331`（错误数仍 > 0）；
    - 7 个 `AnnotatedStmt` 历史探针：`AnnotatedStmt` 的 `E0109` 消退，其余 `E0112`/`E0221`/`E0711`/`E0109` 保留（部分叠加 `W0307`）；
    - 5 个零错误历史 `@safe` 探针：新增 `W0307`（错误数保持 0）；
    - 7 个带 `E0227` 的历史 `@safe` 探针：按严格口径新增 `W0307`（错误数仍 > 0）。（注：`docs/tests/2026-11-16_s2_2_3_batch1_probes/q04_exits.jn` 实测 `viaFieldOverwrite` 未消 `W0201`，会增 1 条 `W0307`；`h04_fn_safe_string_forms.jn` 中 2 处合法 `@safe` 均消除了 `W0201`，3 处非法已报 `E0112`，保持不变。）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/case.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h06_stmt_safe_contexts/dep/mod.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h13_whitelist_no_overreject.jn"
  ],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/surface/corpus_old.jn",
    "compiler/tests/spec_corpus/E0303/E0303-P1.jn",
    "compiler/tests/spec_corpus/E0321/E0321-N1.jn",
    "compiler/tests/spec_corpus/E0321/E0321-P1.jn",
    "compiler/tests/spec_corpus/E0330/E0330-N1.jn",
    "compiler/tests/spec_corpus/E0330/E0330-P1.jn",
    "compiler/tests/spec_corpus/E0332/E0332-N1.jn",
    "compiler/tests/spec_corpus/E0332/E0332-P1.jn",
    "compiler/tests/spec_corpus/E0333/E0333-N1.jn",
    "compiler/tests/spec_corpus/E0333/E0333-P1.jn",
    "compiler/tests/spec_corpus/E0334/E0334-N1.jn",
    "compiler/tests/spec_corpus/E0334/E0334-P1.jn",
    "docs/tests/2026-11-11_nullable_slice_probes/m2/m2b_arena.jn",
    "docs/tests/2026-11-11_nullable_slice_probes/m2/m2f_arena_nullable.jn",
    "docs/tests/2026-11-19_checker_minors_acceptance_probes/h202.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h01_stmt_safe_six_forms.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h02_stmt_safe_outside_grammar.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h03_stmt_safe_forbidden.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h10_stmt_safe_yield.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h11a_bounds_merge_annotated.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h12a_bounds_loop_annotated.jn",
    "docs/tests/2026-11-23_s2_3_0_arena_spec_probes/h14_whitelist_labeled_loops.jn",
    "docs/tests/2026-11-16_s2_2_3_batch1_probes/q04_exits.jn",
    "docs/tests/2026-11-16_s2_2_3_batch1_probes/q06_own_rows.jn",
    "docs/tests/2026-11-19_paired_acceptance_probes/c01_safe_only_jn/case.jn",
    "docs/tests/2026-11-19_paired_attrs_acceptance_probes/h01_safe_method_jn/case.jn",
    "docs/tests/2026-11-19_paired_attrs_acceptance_probes/h04_op_plus_safe/case.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_a02_assign_then_store.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_a05_val_struct_pattern.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_a10_own_self_recv.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_d01.jn",
    "docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_d03_pipe.jn",
    "docs/tests/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k4_safe_inside.jn",
    "docs/tests/2026-11-15_s2_2_2_fence_batch2_3_probes/x10_safe_push.jn"
  ]
}
```

---

## 8. 规模评估

`S2.3-1` 已沿品牌线拆为 `1a` / `1b`。按第 2～5 项逐点核算，本单（`1a`）改动聚焦且高内聚：
- 规范与真值源（P-33 §9）：机械切换，触点清晰，可一次性跑通全部 `*-sync` / `*-check`；
- 编译器新增代码集中在两个独立新模块 `verify/arena/`（目标值约 500～700 行，待实测）与 `verify/safe_attr.ts`（目标值约 120～180 行，待实测），现有文件只做门禁/索引/薄钩子接入；
- 不涉及品牌溯源、kill 点版本化或 `jrt` 运行时。

**结论：承载量合理，无需再次拆单，不触发 `NEED_HUMAN`。**

---

## 9. 已知未实现

1. **`E0322`（返回或外存局部 `BumpArena` 产物）：** 判定依赖指针的域溯源（与 kill 点同模块），归属 **1b**。本单期间此类写法触发 `W0204`，且因 FC-1（`TEMP(T13)`）与 `get()` 校验不会产生静默悬空访问，但 core/00 A15 要求的编译期必然失效拦截尚未在此类写法上生效。
2. **品牌体系全部写法与规则：** `BumpArena<'a>`、`arena('a) …`、`arena('a)? …`、`narrow_to()`、`E0321`/`E0303` 新位置/`E0330`/`E0332`/`E0333`/`E0334`/`E0340`、kill 点实例化溯源与直接访问免检证明（放宽 `T13` `E0329`），全部归属 **1b**。
3. **`jrt` Arena 运行时：** `KR` 计数、首块活跃 `mut` 集合、`RUNTIME_BORROW_VIOLATION`、`ARENA_SLICE_BAD_LENGTH`、`ArenaError` 运行期行为，全部归属 **`S2.3-2`**；本单新增/转 `run` 的正例语料均标 `exec: skip`。
4. **不在本单范围的既有台账项：** `D127` 其余项（`TreeOnly`/`DomainBound`/`E0213`/`typeid<T>`/外层 `T?`）、`D232`（泛型 `T?` 实例化为 `arena? U`）、`D236`、`D241`/`D166`。

---

## 流程摩擦

1. **交接单 `E0322` 语料 `mode: gap` 要求与 `spec_corpus.ts` 校验规则冲突：** 交接单“本单不做”第 3 条同时要求“本单期间这类写法只报 `W0204`”与“`E0322` 语料保持 `gap`（归属 1b）”，但 `compiler/tools/spec_corpus.ts:103` 规定 `mode: gap` 下若编译器报出不在 `expect` 中的码（`E0322-N1.jn` 的 `expect` 为 `E0322`，放开门禁后会报 `W0204`）会直接判为 `❌ 现行误报` 导致回归失败。第 0 步未动代码，已在设计卡 §4/§6 显式标出，提请第 0 步核对确认在 `IMPLEMENTING` 期间将 `E0322-N1.jn` 暂切为 `mode: known`（并注明归属 1b）。
2. **`W0307` 在已有错误（`E0202`/`E0227`）的既有 `@safe` 语料上的口径未明文约定：** `next/09` 与 P-07 §3.4.4 只规定“覆盖范围内无任何可消除警告时报 `W0307`”，未说明当函数内存在 `E0202`/`E0227` 且未消除任何警告时是否仍报 `W0307`，实测波及 8 个既有 `run` 语料（`E0202-N34`、`E0227-N5/N19/N23/N26/N31/N34/N36`）和 7 个历史 `docs/tests` 探针。第 0 步暂按规范严格字面口径写入设计卡与 `impact-predict`，提请第 0 步核对在 `step0_notes` 确认是否维持严格口径（并更新那 8 个语料的 `expect`）。

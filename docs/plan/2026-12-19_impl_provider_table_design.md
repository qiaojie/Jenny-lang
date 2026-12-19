# 提供者单次结算：`ImplProviderTable` 设计

> **任务：** [`T-20261219-front-r2a-post-provider-debt-design`](../handoff/T-20261219-front-r2a-post-provider-debt-design.md)
> **状态：** **已拍板**（2026-12-19 用户按推荐完成 **P1–P5 全部选 A** 拍板；实施单 [`T-20261219-front-r2p-impl-provider-table`](../handoff/T-20261219-front-r2p-impl-provider-table.md) 独立成批 [`B-20261219-front-r2p-impl-provider-table`](../orchestrator/batches/B-20261219-front-r2p-impl-provider-table/plan.md) 已起草就绪；`R2b` 开跑前门禁保持至 `R2p` 验收合入）
> **代码基准：** `develop` @ `2dc06308e`
> **证据：** [`2026-12-19_impl_provider_table_probes/`](../tests/2026-12-19_impl_provider_table_probes/cases.jnp)，复跑命令见 §7

“提供者”指某个 `impl Trait for τ` 里，方法 `m` 最终由哪个函数体提供。`R03 §1.5 IT-4` 的次序是：① `impl` 写出的方法体 → ② 涵盖 `τ` 的固有方法 → ③ trait 默认体。

## 1. 拍板结论（2026-12-19 用户确认：P1–P5 全部按推荐选 A）

| 编号 | 问题 | 选项 | 结论 |
| :-- | :-- | :-- | :-: |
| **P1**（`G-66`） | 依赖包的 `pkg` 固有方法，能否充当下游包 `impl` 的提供者 | **A** 不能，与模块私有方法一致；**B** 维持现状，能 | **✅ 选 A** |
| **P2**（`D528`） | 下游能否经自己的 trait，给外部类型或内建类型提供 `==` | **A** 禁止，与直接写 `impl Eq` 一样报 `E0513`；**B** 允许，但只在下游生效 | **✅ 选 A** |
| **P3**（`D531`） | 目标类型对外可见、只有 trait 实参含私有类型时，`==` 能否只写在 `.jn` | **A** 不能，报 `E0115`；**B** 维持 `R05 §1` 现文，豁免 | **✅ 选 A** |
| **P4**（`D477`） | trait 方法带 `@operator`，实际由不带 `@operator` 的固有方法提供时，算符调用谁 | **A** 调用这个固有方法，算符属性随 trait 声明；**B** 该 `impl` 不提供算符；**C** 算符单独取 trait 默认体 | **✅ 选 A** |
| **P5**（实施归属） | 谁来实施这张表 | **A** 在 `R2b` 之前单独立一单，生产与消费同批切换；**B** `R2b` 生产、`R2c` 消费 | **✅ 选 A** |

### P1 的依据

- 现状下，依赖包内部的 `pkg` 方法会影响下游：签名相同就替换下游 trait 的默认体（`GA2`，得 5 而不是 42），签名不同就让下游报 `E0511`（`GA3`）。依赖包增删一个包内方法，下游的结果或能否编译会跟着变。
- 已拍板的 Q3=A 规定跨包的模块私有方法不算提供者，`pkg` 对下游同样不可见，理由相同。
- 影响面：`library/`、`benchmarks/` 没有 `impl` 内的 `pkg fn`。副本上只改 `core/ast.ts#inherentMethodCoversTraitImpl` 一行后，`GA3` 通过、`GA2` 得 42；专项套件停在第 26 项，该项锁的正是现状，改判后要同步更新。后面几项因此没有跑到。
- **A 不含算符调用点的可见性。** 下游今天能直接调用依赖的 `pkg` 方法、`pkg` 算符和 `pkg` 关联函数（`GA1`、`GA7`、`GA9`），这是 `D76`，所以 `GA8` 只靠 A 不会变。`D76` 影响所有方法调用，建议另立一单。

### P2 的依据

- `R03 §1.2` 写明任意类型全程序至多一个 `==` 提供者。直接写 `impl Eq for P` 报 `E0513`（`BA3`、`BA10`），换成自己的 trait 就能绕过。
- **下游可以推翻依赖包已经证明的契约。** 依赖包函数 `eqs` 经 `jenny verify` 为 `verified`，下游加一个恒真的 `==` 后 `check` 零诊断，运行时 `eqs` 的 `ensures` 不成立（[`fv_h2/`](../tests/2026-12-19_impl_provider_table_probes/fv_h2/app/h2.jn)）。
- 给 `i64` 经 trait 加 `==` 时双端结果不同：`jrt` 用自定义实现，C99 用内建比较（`BA4`）。两个包各给第三个包的类型加不同的 `==` 也是零诊断（`BA6b`）。
- B 会让同一类型在不同包里有两种相等，与唯一提供者的规定冲突，泛型和容器也无法确定用哪一种。
- A 只限制 2 参 `==`。下游给外部类型经 trait 加 `+` 等算符不受影响（`BA7`）。现有测试里只有 `canonical_module_tests.ts` 第 33 项④的 `impl PrivEq for i64` 用到这种写法，需改为期望 `E0513`。

### P3 的依据

决策 Q5=A 只豁免目标含私有类型，`R05 §1` 却写成“目标类型或 Trait 实参”含私有类型都豁免，两处不一致。按现文，下游检查器认为是逐字段相等，后端却执行藏起来的 `==`：`V35` 漏报 `E0801`，`V36` 两个相同的值比较为假。选 A 要同步 `R05 §1` 和 `R15` 的 `E0115` 行。验收线的试改结果见 `D530`。

### P4 的依据

三处现在各不相同。示例：trait 默认体 `==` 恒真，固有 `fn eq` 恒假且不带 `@operator`，`impl` 是空块。

| 位置 | 现状 |
| :-- | :-- |
| 检查器 | 认为该 `impl` 没有提供 `==`，按自动合成处理；换成 `+` 则报 `E0339`（`CA7`） |
| C99 | 执行 trait 默认体，得真（`CA1`～`CA4`、`CA6`） |
| `jrt` | 报 `unrunnable: coverInh bridge`。**这是 `R2a` 引入的回归**：`dbb629e5` 基线副本上这五格双端都通过 |
| 点调用 `.eq()` | 双端都执行固有方法，得假（`CA5`） |

- 必需方法没有默认体时更明显：`T: Q` 泛型里写 `a + b`，`check` 零诊断，双端都不能执行（`OA4`，基线也不能执行）。
- `R03 §1.2` 已规定 `impl` 写出的方法不必重写 `@operator`，属性随 trait 声明（`OA1`、`OA2` 双端通过）。A 把同一规则用到第 ② 类提供者上，`==` 与 `.eq()` 结果一致，`OA3`～`OA5` 也能执行。
- B 下，`impl Q for P {}` 满足 `T: Q`，但 `T: Q` 承诺的 `+` 却没有实现。C 违反 `IT-4` 的次序。

### P5 的依据

- `R2b` 已含五步顺序、毒化模块、`TestUnit`、`.jnsum` v3 和 `D500`；再加本项，一旦返工很难分清是哪部分引起的。
- B 会出现“表已建好、后端仍自行推算”的阶段，与 `R2a` 反复返工时的状态相同。
- 代价是 `R2b` 要等这一单验收合入后才能开跑。

## 2. 现状触点

覆盖判定函数（`inherentMethodCoversTraitImpl`、`inherentImplCoversTraitImpl` 及其包装）现在出现在 14 个文件里。

| 侧 | 位置 | 自行推算的内容 |
| :-- | :-- | :-- |
| 已有的公共部分 | `sema/user_eq.ts#enumerateImplProviders` | 逐 `impl` 枚举提供者，`decl_index` 与 `fv` 共用；固有覆盖靠可选回调传入，`fv` 不传 |
| 检查器 | `verify/decl_check/decl_index.ts`（`buildIndex`、`pickProvider`、`inherentProviderFor`、`explicitEqFor`） | 覆盖、算符候选、显式 `Eq`；`constPrivateExplicitEq` 又算一遍 |
| 检查器 | `decl_rules.ts`、`bounds.ts#satisfiesTrait`、`operators.ts#opCallOf` | 签名核对、自动合成、算符选择 |
| 透传 | `sema/check.ts#samePkgInherentFilesFor`（4 处）、`decl_check/context.ts` | 把同包其他模块的完整 Core 传给 `buildIndex` |
| 对外视图 | `module/canonical_merge.ts#recordHiddenExplicitImpl` | 隐藏的显式 `Eq`、`Debug` 标记（`D530`、`D531`） |
| 蓝图校验 | `frontend/blueprint_signature.ts` | `E0115` 的 `==` 判定，并自建一份 `buildIndex` |
| 常量求值 | `sema/const_eval.ts#buildConstIntIndex` | 第三份 `explicitEqTypes`（`D478`） |
| 效果 | `verify/effect_inferencer.ts`（默认体补齐、`selectImplNodes`） | 覆盖、默认体；筛空时退回全部候选 |
| 借用 | `verify/borrow_cfg/build.ts`、`borrow_cfg/types.ts` | 覆盖、默认体织入、`viaDefault` 选择 |
| GC | `verify/gc/gc_cycle_graph.ts` | 自建 `buildIndex`，**没有传入同包固有方法** |
| 降级 | `backend/lower/index.ts`、`gc_guards.ts` | 默认体登记、按可见性再选一次 |
| C99 | `backend/lower/mono.ts`、`backend/c99/emit_call.ts`、`emit_decl.ts` | 覆盖、算符入队与读取、虚表、内建 trait 方法 |
| `jrt` | `backend/js/gen.ts`（`findCoveringInherent`、`samePkgInherents`、`emitImplBody`）、`runtime/jrt.ts`（`selectDef`、`derefCover`） | 覆盖、桥接占位、运行期选择 |
| 验证 | `fv/call_graph.ts`、`fv/adt.ts`、`fv/vir_lower.ts` | 保守的显式 `Eq` 集合 |

`verify/ownership/origin.ts` 没有覆盖推算，只消费借用一侧的结果，不单独切换。

**为什么后端必须重算：** `CallInst` 只记 `implId`、`implModKey`、`traitDeclKey`、`viaDefault`，不记最终执行的函数。固有方法覆盖空块时，后端只能再推一遍；算符调用连 `implId` 都没有（`D190`）。

## 3. 设计

### 3.1 一个前提

`IT-4(e)` 要求固有 `impl` 的目标涵盖整个 `τ`，所以**提供者由 `impl` 与方法名决定，与具体实例无关**。一个 `impl` 的每个方法只需结算一次；实例化之后要做的只有“这个类型匹配哪个 `impl`”。

### 3.2 数据结构

```ts
// compiler/src/sema/impl_providers.ts（新，中立层；由 user_eq.ts 扩充而来）
type ImplKey = string; // pkgModKey + canonicalImplPairKey + canonImplBoundsSuffix，与 GlobalImplEntry.canonicalKey、.jnsum v3 同一算法
type FnKey = string;   // 写在 impl 内：ImplKey#方法名；trait 默认体：trait declKey#方法名

interface ImplEntry {
  implKey: ImplKey;
  pkgId: string;
  modKey: string;
  traitDeclKey: string | null;            // null = 固有 impl
  targetHead: string;                     // 展开别名后的类型头
  exposure: "external" | "hidden";        // hidden = 不在对外视图里
  status: "ok" | "reported";              // reported = 模块或头部已报错，不给结论
  slots: ReadonlyMap<string, ProviderSlot>;
  assoc: ReadonlyMap<string, TypeExpr>;   // 关联类型绑定，固有与 trait impl 都收
}

interface ProviderSlot {
  kind: "own" | "inherent" | "default" | "missing";
  providerFn: FnKey | null;               // missing 时为 null
  op: { symbol: string; arity: number } | null; // 按 P4 的结论填
}

interface ImplProviderTable {
  byImpl: ReadonlyMap<ImplKey, ImplEntry>;
  byHead: ReadonlyMap<string, readonly ImplKey[]>;
  autoDeriveBlocked: ReadonlyMap<string, { eq: boolean; debug: boolean }>;
}
```

- 表里只有键，没有 AST 引用，可以直接写进 `.jnsum` v3。内存里另配 `FnKey → FnDecl` 的对照，不落盘。
- 无函数体的 `impl` 方法不算 `own`，继续看 ②、③（关闭 `D522`）。

### 3.3 下游看不见的 `impl`

隐藏的 `impl` 照常入表，标为 `hidden`。查询分两个入口：

| 入口 | 使用者 | 能看到什么 |
| :-- | :-- | :-- |
| 检查入口（带查询方的包与模块） | 检查器、蓝图校验、常量求值 | `external` 条目、查询方本就可见的条目，以及 `autoDeriveBlocked` 的布尔值。诊断里不出现私有名字 |
| 执行入口 | 效果、借用、GC、`mono`、C99、`jrt`、`fv` | 全部条目 |

装载器已经装载依赖包的全部模块，不论下游是否导入，所以整包结算就能关闭 `D529`。

### 3.4 结算时机

1. 在 `sema/check.ts` 调用 `stampPackage(pkg)` 之后、第一个模块进入 `decl_check` 之前，对全部已装载模块结算一次；输入是各模块的 `CanonicalModule.core`。
2. 结果挂在 `LoadedPackage` 上，`prepareCheckedCoreProgram`、`inferEffects` 等独立入口取同一份。无包模式对单个文件集合结算。
3. `R3` 纺纱会新增 `impl`：在 `R2b` 五步顺序的第 ③ 步之后、第 ④ 步之前重新结算，④ 之后只读。
4. 头部名字解析不出来，或模块属毒化状态时，条目标 `reported`：检查侧不再追加诊断，执行侧失败关闭。

**实施单第 0 步须先核实：** 结算点上所有 `impl` 头部都已带 `declKey`。`canonical_merge.ts` 现在有 `declKey` 缺失时按短名比较的分支，说明合并阶段并不保证这一点；`stampPackage` 之后是否全部补齐，本设计没有实测。

### 3.5 查询函数

| 函数 | 说明 |
| :-- | :-- |
| `providerOf(implKey, method)` | 直接读槽位 |
| `selectImpl(τ, traitDeclKey)` | 在 `byHead` 里按 `IT-2` 匹配；`IT-4(b)` 保证同一个包内至多一个 |
| `selectOperator(τ, op, arity, from)` | 2 参 `==` 不看 `from`，全程序唯一；其余算符保留 Q3=A 按调用方过滤的规则 |
| `autoDeriveBlocked(head, "Eq" \| "Debug")` | `IT-8` |

`CallInst` 与算符节点增加 `providerFn`：检查时能确定的直接写入；依赖类型形参的留空，单态化或运行期代入具体类型后用同一组函数查。

### 3.6 消费切换与删除

| 步 | 切换 | 删除 |
| :-: | :-- | :-- |
| 1 | `decl_index`、`decl_rules`、`bounds`、`operators`、`blueprint_signature`、`const_eval` | `samePkgInherentFilesFor` 及其透传参数、`constPrivateExplicitEq`、`const_eval` 的 `explicitEqTypes`、`hiddenExplicitEqDeclKeys` 与 `hiddenExplicitDebugDeclKeys` |
| 2 | `effect_inferencer`、`borrow_cfg`、`gc_cycle_graph` | 各自的默认体补齐与覆盖判定、`selectImplNodes` 退回全部候选的分支 |
| 3 | `lower/index`、`gc_guards`、`mono`、`c99/*` | `findCoveringInherentInMono`、`\|inh\|` 等键槽的重复推导 |
| 4 | `js/gen`、`runtime/jrt` | `findCoveringInherent`、`samePkgInherents`、`coverInh` 占位、`derefCover` |
| 5 | `fv/*` | `buildConservativeUserEqHeads` 的保守口径 |

**删除是否完成用守卫判断：** 在 `E43` 增加一条规则，`inherentMethodCoversTraitImpl`、`inherentImplCoversTraitImpl` 只许在 `impl_providers.ts` 中出现。现在是 14 个文件。

## 4. 其余能力的边界

| 能力 | 结论 | 证据 |
| :-- | :-- | :-- |
| `Hash`、`Ord`、`Clone` | 给对外类型写在 `.jn` 里，一律报 `E0115`，没有缺口 | `HB1`、`HB2`、`HB3` |
| `Ord`、`Clone` 的 `IT-8` 标记 | 不需要。用户结构体不自动合成这两项，有没有隐藏的 `impl`，下游都报 `E0515` | `HB2k`/`HB2n`、`HB3k`/`HB3n` |
| `Hash` 的 `IT-8` 标记 | 不需要单设。手写 `Hash` 必须同时有显式 `Eq`，由 `Eq` 标记覆盖 | `HB1n`、`R03 §1.2` 规则 2 |
| `Debug` | 会自动合成，标记保留 | `canonical_module_tests` 第 34 项⑥ |
| 其余 13 个算符 | 不需要纳入 `E0115`。它们不自动合成，藏在 `.jn` 时下游报 `E0339`，不会出现检查与执行不一致 | `HA1`～`HA3`（实测 `+`、`<`，其余按同一规则推断） |

## 5. 台账归属

| 台账 | 归属 | 说明 |
| :-- | :-- | :-- |
| `D521`、`D526` | 本表实施单 | 关联类型绑定按 `implKey` 入表，固有 `impl` 和不同包的同名 trait 都能区分 |
| `D522` | 本表实施单 | 现状已变：C99 已通过，只剩 `jrt` 报 `illtyped` |
| `D529`、`D530` | 本表实施单 | 整包结算；`autoDeriveBlocked` 由提供者结果推出，不再靠识别写法 |
| `D528`、`D531`、`D477`、`G-66` | 本表实施单 | 规则按 §1 拍板，规范、检查器、双后端同批切换 |
| `D478`、`D190` | 本表实施单 | 常量求值读表；算符节点带 `providerFn`。`D478` 的四格都已拒绝，没有放行错误值 |
| `D523`（🔴 Major）、`D527` | 另立小单 | 同在 `sigCompat`，是签名比较问题，与选谁当提供者无关。建议排在本表实施单之后，避免同时改 `decl_rules.ts` |
| `D525` | `R2c` | `fv/call_graph.ts` 按对象身份建表；`R2c` 本就要改成 `declKey`。与 `D481` 现象相同，修复时一并核对能否合并关闭 |
| `D76` | 另立一单 | 跨包方法可见性，影响所有方法调用，须先扫描存量 |
| `D223`、`D518` | 维持原排期 | 也在 `sigCompat`，`D518` 已在 `B-20261218-const-generic-and-jrt32` |

## 6. 实施单范围（P5 选 A 时）

- **建议 ID：** `T-20261219-front-r2p-impl-provider-table`，单独成批；`R2b` 的门禁保持到它验收合入。
- **做什么：** §3 全部，§5 中归本单的 11 条，`R03 §1.2`、`§1.5 IT-4`、`R05 §1`、`R15` 的同步。
- **不做什么：** 磁盘 `.jnsum`、`D76`、`sigCompat`、`R2b` 的五步顺序。
- **完成标准：**
  1. 本目录探针与 `R2a` 的 328 格全部符合更新后的期望，双端都有结果；
  2. `E43` 新规则生效，覆盖判定只剩 1 个文件；
  3. 撤回变异：任一消费方改回自行推算，常驻回归须变红；
  4. 换入口、换模块扫描顺序，表内容完全一致；
  5. 全量 `regress`、`formal_check` 全绿，`patch_census` 净减。
- **拆分条件：** 第 0 步若判断一单放不下，先报用户，不自行拆成“先建表、后切换”。
- **核验补充的 4 条工程约束（已写入 `R2p` 实施单）：**
  1. **中立层与 `E43` 合规**：`sema/impl_providers.ts` 所需的 `ImplPat`/`patOfType`/`matchPat` 须从 `verify/decl_check/impl_pat.ts` 下沉至 `sema/impl_pat.ts`（并同步登记进 `lower_import_guard.ts` 的 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`，顺手退役 `BACKEND_JS_WHITELIST` 第 2 条）；`runtime/jrt.ts` 不直接导入 `sema/impl_providers.ts`，由 `backend/js/gen.ts` 查表下发解析好的槽位；
  2. **`E43` 覆盖判定单文件守卫**：将 `inherentMethodCoversTraitImpl` 与 `inherentImplCoversTraitImpl` 定义直接从 `core/ast.ts` 迁入 `sema/impl_providers.ts` 并删除旧导出，`E43` 新规则仅放行这 1 个文件；
  3. **`ImplEntry.assoc` 泛型代换**：查询关联类型绑定时同步应用 `matchPat` 产出的类型实参代换表；
  4. **范围控瘦底线**：若第 0 步确认 `D521`/`D526` 牵涉 C99 `assoc_proj` 独立深改，允许向用户报批拆出这两条给独立小单，优先保住 `R2p` 聚焦“单次结算表 + 5 层全切换 + P1–P4 闭环”一次稳过。

## 7. 复跑

```bash
node docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_probes/run_probes.mjs compiler \
  --file=docs/tests/2026-12-19_impl_provider_table_probes/cases.jnp --verbose
(cd docs/tests/2026-12-19_impl_provider_table_probes/fv_h2 && node ../../../../compiler/src/jenny.ts verify dep/by.jn && node ../../../../compiler/src/jenny.ts run app/h2.jn --fn main)
```

基线对照用 `dbb629e5`（`R2a` 之前）的 `git archive` 副本，加 `--base=<副本>/compiler`。

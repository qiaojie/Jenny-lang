# T-20261128-s2-4-1-gc-gate-static：S2.4-1 放开 `gc` 族门禁，补全定型与静态规则（Q1～Q6、Q10、Q11，`E0208` / `E0213` / `E0215` / `E0335` / `E0353`，`D297`、`G-43`、`G-44`）

- **来自 / 交给：** claude-acceptance（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261128-s2-4-1-gc-gate-static`，一单，无依赖。
- **所属波次：** [`s2_closure_execution_plan.md`](../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.4` 第 1 单（拆单见 §0）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261128-s2-4-1-gc-gate-static`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 必需（新建 `compiler/src/verify/gc/`，Q9；实施 SOP §4.2）。
- **规范变更级别：** 只有一处 A 级（已拍板）改动：`G-43` 方案 A 回填 next/03 §8.6 与 next/08 `E0215`（§2.4）；其余规则以 `S2.4-0` 落卷后的现行规范卷为准，不改规范。
- **落地的提案：** P-04 第 1 步的一部分。本单不改 P-04 状态行，等 `S2.4-2`（`gc_policy`）收尾时一并改。

## 开跑前待用户确认

- [x] **S2.4 拆成三单（§0）：** `S2.4-1`（本单：门禁、定型、静态规则）→ `S2.4-2`（`gc_policy` 与强环图）与 `S2.4-3`（`jrt` 托管堆运行时）并行。确认后把本项勾成 `[x]`，结论写进“用户已定”。

## 用户已定

- **S2.4 拆成三单**（用户 2026-11-28 确认）：`S2.4-1`（本单）→ `S2.4-2`（`gc_policy`）与 `S2.4-3`（`jrt` 托管堆运行时）并行，三单合起来覆盖实施计划 `S2.4` 行全部内容；后两单的交接单在本单第 0 步通过后起草。
- **Wave 2 排雷两批拍板**（[排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) §6 与 §9.2，用户 2026-11-27）：W2-1～W2-11、Q1～Q11，规范部分已随 `S2.4-0`（`af98bc8b`，已验收）落卷。本单只实现，不重新讨论口径。
- **P-04 `v4` 附录 C**（2026-11-23）：本单不涉及 `gc_policy`，留给 `S2.4-2`。
- **`G-43` 方案 A**（用户 2026-11-28，[台账](../ledger/spec_gap_ledger.md) `G-43` 行）：经 `gc` 路径到达的**任何位置**，包括字段位置（如 `use_dyn(g.btn)`，`btn: Button`），都不得擦除为栈 `dyn` / `mut dyn`，统一报 `E0215`；删掉 next/03 §8.6 第 1 条“适用的借用”里的“擦除为栈 `dyn`”。本单同批改规范、补语料。

## 0. 为什么拆单

收官计划原写一单 `S2.4`。起草时清点（[实施计划](../plan/next_full_implementation_plan.md) `S2.4` 行、排雷文档 §9.3、P-04 §4.4 第 1 步、[`formal/tla/README.md`](../../formal/tla/README.md) `GC-D1`～`GC-D5`）：放开 `gc` 族门禁和定型；Q1～Q6、Q10、Q11 八组静态规则；`E0208` / `E0213` / `E0215`（三处检查点）/ `E0335` / `E0353` 五个码，加上 `E0211` / `E0205` / `E0515` / `E0304` / `E0305` / `E0339` 的 `gc` 变体；`Tapestry.toml [build]`、`--gc-policy`、`E0514` / `E0520` / `W0308` 与强引用类型图 $G_S$ 的 Tarjan SCC；`jrt` 新建 `gc_rt.ts`，包括统一 `rc`、`REFCOUNT_OVERFLOW` 原子回滚、按需弱侧表、`gc fn` / `gc dyn` 与向下转型 retain、§8.4 槽位索引 `for` 脱糖、10 条形式化轨迹回放。体量与 `S2.3` 相当，`S2.3` 拆了 6 单。按 `S2.3-1a` 先例（门禁与定型先行，运行时后续，正例先 `exec: skip`）拆成三单：

| 单 | 内容 | 依赖 |
| :-- | :-- | :-- |
| **`S2.4-1`（本单）** | 放开门禁、定型、静态规则；35 号 `A9-N1`、`A10-N1` 转 `run` | 无 |
| `S2.4-2` | `gc_policy`：`package.ts` 解析 `[build]`、CLI 覆盖、`E0514`、`E0520`（`forbid` 全目标传染）、$G_S$ SCC 与 `W0308`；P-04 §4.4 第 1 步其余部分与状态行 | `S2.4-1` |
| `S2.4-3` | `jrt` `gc_rt.ts`（`JnGcHeapDomain` 原型、统一 `rc`、`REFCOUNT_OVERFLOW`、弱侧表、`*g = rhs` 原位覆写、`gc fn` / `gc dyn`）、§8.4 复制型元素 `for` 脱糖（Q7）、`gc_rc_guard_traces.json` 中 `targetSlice = S2.4` 的 10 条轨迹回放；35 号 `A16-P1`、`A16-N1` 转 `run`；本单正例去 `exec: skip` | `S2.4-1`；与 `S2.4-2` 并行 |

三单合起来覆盖实施计划 `S2.4` 行的全部内容，不缩范围。`S2.4-2`、`S2.4-3` 的交接单在本单第 0 步通过后起草。

## 1. 本单放开门禁的构造

next/03 §1 与 `library/builtin/domains.jni`（`GcRef<T>`、`gc(weak) T`）登记的 `gc` 族全部类型头：`gc T`、`gc? T`、`gc(weak) T`、`gc dyn Trait`、`gc fn(...)`，以及 `new gc …` 表达式（含 `new gc fn[...]`）。`skip_audit.ts` 的 `GATED_CTOR_OWNER` 里 `gc: "S2.4"` 的门禁内跳过点全部改成真实判定。

门禁规则在 `compiler/src/syntax/*/index.ts` 的 `gate` 数组里（`feature_gate.ts` 只是通用遍历）。第 0 步列出命中 `gc` 的全部规则。若做不到整族放开（例如某个子形态必须留在门禁内），停下问。

## 2. 要做什么

### 2.1 结构（Q9）

- 新建 `compiler/src/verify/gc/`，`gc` 专属判定集中在这里，不再往 `ownership_checker.ts`、`decl_check` 大文件里堆。照 `verify/arena/` 的做法：
  - 内建方法、构造器类别、所有权分类一律读 `BASE_BUILTIN_INDEX` / `domains.jni` 登记，不另建平行表；
  - 实例化后复查（`E0213`、`gc` 的 `E0335`）只往 `verify/decl_check/post_inst.ts` 的规则表（`POST_INST_TYPE_RULES` / `POST_INST_EXPR_RULES` / `POST_INST_DECL_RULES`）追加行，不改入口和遍历（`S2.4` 前清障单已为此留口）；
  - 不新增模块级可变状态（`E37`）；读类型形参约束走 `expandTypeParamConstraints`（`E40`）。
- 第 0 步结构设计卡写明：`verify/gc/` 的文件划分、对外接口、调用方（`decl_check` 成员解析、`ownership_checker`、`post_inst` 等），以及导入方向（`verify/gc/` 不得反向依赖 `backend/`）。

### 2.2 定型

- 放开的每个构造都要有完整类型，推不出就报 `E0348`，不许落进 `gated` / `capability` 放行。
- `compat` 对 `gc` 族的放行写成肯定式（未命中即 `E0345`）。
- `gc? T` 的窄化与 `T?` 同一套机制；`gc(weak) T` 内建 `null`、`Default` 为 `null`（Q5，next/03 §5.1）。

### 2.3 静态规则（规则依据一律以 `S2.4-0` 落卷后的现行条文为准）

| 组 | 规则 | 依据 |
| :-- | :-- | :-- |
| **Q1** | 内部可变权限跨 `gc` 共享边：`val g: gc T`、默认只读形参 `g: gc T`、`@tls static G: gc T`、只读容器元素持有的 `gc T`，都可以写对象字段、调 `mut self`、传 `bar(mut *g)`，**不报 `E0106`**；`var` / `mut` 只约束重指向（`g = other`）。`@tls static` 的 `E0106` 只拦静态绑定自身及其全所有权子路径 | core/02 §2.5、§3.1 第 9 条、§3.5 |
| **Q2** | `*g` 矩阵：`foo(*g)` / `bar(mut *g)` 合法，被调摘要从该形参流出视图时报 `E0215`；`match *g` / `if *g is Pat` 合法，载荷标 `own` 报 `E0208`；`own *g`（含 `for own x in own *g`）与经 `*g` 按值读出 `UniqueMove` 报 `E0208`（`TrivialCopy` 按位复制，`SharedValue` retain）；`*g = rhs` / `*g op= rhs` 合法 | core/02 §2.3.1 |
| **Q3 + `G-43`** | `gc T` 值、`gc dyn`、`*g`，以及经 `gc` 路径到达的任何位置（含字段）擦除为栈 `dyn` / `mut dyn` 报 `E0215`；`*gc_fn` 借出栈 `fn` 报 `E0215`；`*gc_dyn` 同 `heap dyn` 报 `E0345`；`gc T` 只能向上擦除为 `gc dyn Trait` | next/01 §2.1、§2.2；core/02 §2.3.1；`G-43`（§2.4 改后的 next/03 §8.6） |
| **Q4** | `gc T` / `gc? T` / `gc dyn` / `gc fn` 按指针身份满足 `Eq + Hash`，禁 `Ord`；与值 `T` 混写 `==` / `!=` 报 `E0345` 并提示 `*a == *b`；`gc(weak) T` 开放 C15 规范化 `Eq`，禁 `Hash` / `Ord` | next/01 §1.2 |
| **Q5** | `gc(weak)? T` 源码与单目标非泛型别名展开报 `E0353`，无约束泛型外层 `T?` 代入后报 `E0305`；`gc(weak) dyn` / `gc(weak) fn` / `gc(weak) T?` 报 `E0304`（泛型别名展开报 `E0305`）；`w == null` / `w != null` 按 C15 判空、不窄化；`w is null` 报 `E0345`（`G-40` 口径） | next/03 §5.1；next/00 §1.7、§1.7.1；next/08 `E0353` / `E0304` / `E0305` |
| **Q6 + `D297`** | `g.m(...)` 先查 `gc T` 内建闭集（`weak`、`clone`、`eq`、`hash`；`g.clone()` 只 retain），未命中脱壳一层解析 `T` 的方法；同名冲突报 `E0345` / `E0346` 时附 `(*g).m(...)` 提示；两层都找不到报 `E0339`（关 `D297`）；经 `g: gc T`（含 `gc dyn`）调 `own self` 报 `E0211`；下标 `g[i]` / `g[i] = v` 同 `heap` 穿透一层 | core/02 §2.5、§3.5；next/03 §5.2；台账 `D297` |
| **Q10** | `new gc fn[...]` 只收 `[copy x]`（`TrivialCopy ∨ SharedValue`；不满足时按 `fn[copy k]` 的通用规则报 `E0225`，依据 next/00 第 434 行脚注“与 `new heap fn` 完全对齐”）与 `[own v]`（`¬TreeOnly(v)`，否则 `E0335`）；裸写 `[x]` 按栈借用捕获报 `E0205` | next/00 §6.1、§6.3；next/01 §4.3；next/08 `E0205` |
| **Q11** | `new <域头> own p`（`p: heap T`）不再隐式解壳，必须写 `own *p`；不写 `*` 按 `Boxable` 报 `E0515` 并提示。对 `gc` 头沿用 `handle` / `arena` 的同一条路径 | core/02 §2.2.1 第 3 条 |
| **`E0208`** | `own` 的操作数路径经过 `gc` 引用时，不得单独移出任何字段（宿主独占归 `E0214`） | next/03 §9 第 5 条；next/08 `E0208` |
| **`E0213`** | 满足 `MayContainStrongGc(T)` 或 `TreeOnly(T)` 的类型定义用户 `drop` 钩子报 `E0213`；用户泛型类型实例化后满足谓词同报（经 `post_inst` 规则表）；擦除类型（`heap fn` / `heap dyn`）保守为真，除非构造点能证明不含 `gc` | next/03 §11 第 1～3 条 |
| **`E0215`** | 三处检查点全部落地（Q7）：① 从 `gc T` 托管对象直接取视图（如 35 号 `A9-N1` 的 `d.title.as_str()`）；② 擦除为栈 `dyn`（见 Q3 行）；③ core/03 §3.7 调用点变体（`Place(p) -> d`）。next/03 §8.4 槽位索引 `for` 遍历 `gc` 路径上的 `GcTrace` 容器在**静态层**不报 `E0215`（降级与运行时归 `S2.4-3`，`UniqueMove` 元素的 `KB` 读登记归 `S2.5`） | next/03 §8.1、§8.4；next/01 §2.1；core/03 §3.7 |
| **`E0335`** | `TreeOnly` 值进入 `gc` 对象（core/00 A12 非树宿主）报 `E0335`，如 35 号 `A10-N1` 的 `new gc Cache { g: own g }` | next/08 `E0335`；next/05 §5.3；core/00 A12 |
| **`G-44`** | `gc T.weak()` 只对满足 `Boxable` 的具体 `T` 成立，`gc dyn` / `gc fn` 不可派生弱引用。按台账建议二选一：`builtin_sync` 支持同一宿主多个带约束的 inherent `impl` 块时，把 `weak` 拆到 `impl<T: Boxable> GcRef<T>`；不支持就在 `verify/gc/` 的方法解析里显式拒绝。用哪个码由第 0 步给出规范依据（见“需要停下来问”） | next/03 §5.2；`domains.jni`；台账 `G-44` |

### 2.4 规范回填（`G-43`，按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步）

1. next/03 §8.6 第 1 条“适用的借用”删去“擦除为栈 `dyn`”，并在同条或 §8.1 加一句来源注（`G-43` 方案 A，用户 2026-11-28：经 `gc` 路径到达的任何位置含字段位置均不得擦除为栈 `dyn` / `mut dyn`，报 `E0215`）。
2. next/08 `E0215` 判定补“经 `gc` 路径到达的位置（含字段，如 `use_dyn(g.btn)`）擦除为栈 `dyn` / `mut dyn`（`G-43`，2026-11-28）”；跑 `diag-sync`。
3. next/01 §2.1 第 297 行一带若需要同步一句“含经 `gc` 路径到达的字段位置”，一并写；core/02 §2.3.1 已有 `*g` 的口径，核对一致即可。
4. next/08 状态列：`E0353` 由“已分配”改为 `vnext`；`E0208` / `E0213` / `E0215` / `E0335` 的判定列按 next/08 惯例标“已实现”。`E0520` / `W0308` 留给 `S2.4-2`，不改。
5. 台账 `G-43` 状态列末尾追加 `→ **已回填并实现，待独立验收**`。

### 2.5 形式化差分

`S2.4` 放开 `gc` 后，删掉 `compiler/tools/formal_diff.gaps.json` 里 `owner: "S2.4"` 的两条 `compiler_lags`（`mat.opt.gcWeak`、`mat.alias.opt.gcWeak`，均为 `E0353`）；`E42` 保持全绿，`compiler_lags` 计数相应减 2。若放开后出现新的 `E42` 不一致，按[形式化协同设计](../design/tools/formal_pipeline_integration_design.md) §3.3 三向分诊，不得为了变绿去改向量。

### 2.6 语料

- 每条规则：反例逐格一条（期望码）、正例至少一条（零诊断）。正例凡需执行的一律 `exec: skip`，在语料头注明“运行期断言随 `S2.4-3`”。
- **五维留出覆盖**（[验收 SOP](../rules/acceptance_sop.md) §3）：本作用域直接声明 / 成员导入与 `type` 别名 / 模块限定路径 / 同名遮蔽成对同构 / `.jni` 蓝图 + `.jn` 配对与泛型实例化。第 0 步把规则 × 维度做成矩阵，一格一个文件（实施 SOP §5 G2）。
- `G-43`：字段位置擦除 `E0215` 反例至少覆盖 `use_dyn(g.btn)`、`mut dyn` 变体、多跳路径 `g.a.b`、经可空窄化后的字段；同形的 `heap` / 独占宿主字段擦除仍零诊断（成对对照）。
- 35 号：`A9-N1`（`E0215`）、`A10-N1`（`E0335`）由 `mode=parse` 改 `mode=run`，期望码不变，同步 35 号覆盖矩阵与第 1213、1222 行一带的实测表；`A16-P1`、`A16-N1` 留给 `S2.4-3`。
- 现有 `E0208` / `E0213` / `E0215` / `E0335` / `E0339` 语料里 `mode: gap` 或因 `E0109` 带门禁码的条目，全部改为真实期望（第 0 步列清单写进 `impact-predict`）。

### 2.7 失败关闭（本单到 `S2.4-3` 之间）

`check` 放行 `gc` 程序后，`jenny run` / `jrt` 在 `S2.4-3` 之前没有托管堆运行时。要求：

1. `backend/js/gen.ts` 与 `jrt` 遇到 `gc` 构造时**显式失败**（报明确的“未实现，随 `S2.4-3`”内部错误），不得静默生成错误代码或按普通对象执行；
2. 这条按临时措施登记：`node tools/ledger_seq.ts alloc T 1 --task T-20261128-s2-4-1-gc-gate-static` 领号，在 R15 台账“临时措施”表写退役切片 `S2.4-3` 与锁死用例，代码处标 `// TEMP(Txx)`；
3. 第 0 步失败关闭清单里列出：放开门禁后、`S2.4-3` / `S2.5` 之前，`check` 会接受但运行期需要守卫的写法（经 `gc` 路径的借用，next/03 §8.6），写明本单靠第 1 条挡住执行，`KA` / `KB` 随 `S2.5`。

## 3. 测试先行（实施 SOP §5 G2）

顺序：**先红 → 结构与定型 → 规则 → 规范回填（`G-43`）→ 语料与回测清单**。实现前先把 §2.6 的反例跑红，红格数写进日志。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md` 交：

1. **结构设计卡**（§2.1）：`verify/gc/` 文件划分与接口；`post_inst` 规则表追加哪几行；导入方向；必做防线清单。
2. **触点清单**：用 grep 列出放开构造会经过的全部触点：门禁规则、名字解析、`typeOf` / 定型、`compat`、`walkTypes` / `bounds`、`predicates`、`ownership_checker` 的 `Origin` 与借用、`effect_inferencer`、`skip_audit`、`dyn_downcast`、`type_id`、`backend/js/gen.ts`、`ty_coverage`，以及 `domains.jni` 里 `GcRef` / `GcWeak` 每个方法在定型中的消费点。逐处写“改 / 不改 / 归 `S2.4-2` / 归 `S2.4-3` / 归 `S2.5`”，写明检索目录与关键词。`decl_check` 里注明“`gc` 宿主由 `E0109` 拦，放开时补规则”的注释（`compat.ts`、`literals.ts`、`unprovable.ts` 等）逐条列出。
3. **规则 × 位置 × 五维矩阵**（§2.3、§2.6）与起点实测。
4. **失败关闭清单**（§2.7）。
5. **`G-44` 方案与报码依据**：写明选拆 `impl` 还是显式拒绝，调用点报哪个码、依据哪一条现行规范。
6. **`impact-predict`**：`impact_scan` 门禁与 `--allow-vnext` 各一遍的预测。全仓 `.jn` / `.jni`（含 `docs/tests/` 与提案探针目录）凡写了 `gc` 的文件，放开后诊断都会变，逐个列出。
7. **示例可解析核对**（[`lessons.md`](../rules/lessons.md) 第 9 条）：§2.4 回填若写新示例，用现行编译器逐个解析。
8. **规模评估**：若明显超出一单承载量，提出再拆方案（例如把 Q4 / Q5 / Q6 方法与判等另拆一单），用 `NEED_HUMAN` 请用户定，不自行拆单。
9. **确认项分两节写**（[实施 SOP](../rules/implementation_sop.md) §4.2）：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- [排雷文档](../plan/archive/2026-11-26_wave2_gc_readiness.md) §2、§6、§9（口径以 §6、§9.2 为准）；[`S2.4-0` 验收报告](../tests/2026-11-26_s2_4_0_gc_spec_acceptance.md)（`G-43`、`G-44`）；[`S2.4` 前清障单验收报告](../tests/2026-11-27_s2_4_prep_cleanup_acceptance.md)（`post_inst` 规则表、`D299`～`D303`）；
- 规范：next/03 §1、§5、§8、§9、§11；core/02 §2.2.1、§2.3.1、§2.5、§3.1、§3.5；core/03 §3.7；core/00 A12；next/00 §1.7、§1.7.1、§6.1、§6.3；next/01 §1.2、§2.1、§2.2、§4.3；next/05 §5.3；next/08（上表各码）；next/10 `gc` 方法表；
- 台账：`D297`、`G-43`、`G-44`；参考 `D301`（只读，见“需要停下来问”）；
- 先例：[`T-20261123-s2-3-1a-arena-gate-typing`](./T-20261123-s2-3-1a-arena-gate-typing.md)（门禁 + 定型 + 失败关闭清单的写法）；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5；[规范变更 SOP](../rules/spec_change_sop.md) §3。

## 不做什么

- `gc_policy`、`[build]`、`--gc-policy`、`E0514` 的 `[build]` 部分、`E0520`、`W0308`（`S2.4-2`）。
- `jrt` 托管堆运行时、`rc` / `REFCOUNT_OVERFLOW` / 弱侧表运行期行为、§8.4 脱糖降级、形式化轨迹回放、35 号 `A16-P1` / `A16-N1`（`S2.4-3`）。
- `KA` / `KB` 守卫织入与 `RUNTIME_BORROW_VIOLATION`（`S2.5`）；根枚举、`trace_fn`、后备追踪、域结束（`S2.6` / `S2.7`）。
- 除 §2.4 外不改规范；不改解析器与文法；不重新讨论 §9.2 与 `G-43` 已拍板的口径。
- 不碰 `D300`（元组分量闭包调用）、`D302`、`D303`；扫描中发现根因不同的问题按实施 SOP §4.3 分流（同触点小改可纳入，否则登记台账）。

## 需要停下来问（`NEED_HUMAN`）

- 门禁做不到整族放开 `gc`；
- 某条规则在现行规范卷里找不到明确条文，或两卷说法冲突（铁律 1）；
- `G-44` 的调用点报码没有现行规范依据；
- `E0335` 在 `gc` 宿主上撞到 `D301` 的“类型位置还是只管构造点”问题（例如 `struct S { c: gc Cache }` 这类类型位置是否要报），不得自行择一；
- `impact_scan` 门禁一遍出现任何变化，或 `--allow-vnext` 一遍、`library/`、`benchmarks/` 出现预测之外的变化；
- 第 0 步规模评估认为需要再拆。

## 完成标准

1. 四个 `*-check` 通过（`diag-sync` 后零漂移）。
2. §2.3 每条规则都有反例与正例，五维矩阵逐格有结论；先红记录写进日志。
3. 撤回变异：每组规则至少一刀，必须变红，至少包括：`G-43` 字段位置 `E0215`、`D297` 的 `E0339`、Q1 不报 `E0106`（撤回后正例误报）、`E0208`、`E0213` 实例化后复查、`E0353`、Q10 裸捕获 `E0205`、§2.7 失败关闭（撤回后 `gc` 程序被静默执行）。
4. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致（`E42` 全绿、`compiler_lags` 减 2；`E23` / `E24` 健全性缺陷 0）；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261128-s2-4-1-gc-gate-static --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。
5. `impact_scan` 符合第 0 步预测，逐条说明；`patch_census` 对起点的增减逐项说明；修法性质逐项标“根本 / 补丁 / 临时措施”。
6. 台账：`D297` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行改“待验收”；`G-43`、`G-44` 状态列追加对应状态；§2.7 的临时措施已登记；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
7. 文档闭环：回测清单 `regression_catalog.md` 相关行（E2、E11 等）按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261128-s2-4-1-gc-gate-static`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261128-s2-4-1-gc-gate-static` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 交接单勘误（2026-11-28）

用户 2026-11-28 裁定 `D301` 方案 A（[裁定单](../plan/archive/2026-11-28_d301_tree_only_host_ruling.md)），并定本单范围：

- **`E0335` 的 `gc` 宿主与现行 `handle` 严格对齐**：具体类型只在 `new gc T` 构造点（含 `new gc fn[own v]` 捕获）报 `E0335`；泛型实例化后按现行 `handle` 的同一规则处理（`post_inst` 规则表照 `handle` 行加 `gc` 行）。具体类型位置（如 `struct S { c: gc Cache }`）**本单不报**，统一留给 `D301` 收口单与 `handle` 一并改。
- 据此，“需要停下来问”里“`E0335` 在 `gc` 宿主上撞到 `D301`”一条撤销，不再停单；第 0 步若已就此提问，按本勘误答复。
- 语料：`gc` 宿主类型位置的 `E0335` 反例本单不加；如需锁住现状，写成零诊断正例并在语料头注明“随 `D301` 收口单改为 `E0335`”，同时在任务日志“需留意事项”列出。

---

## 人工决策记录（Q1：完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并）

- **选择：** A（（推荐）gc 与现行 handle 严格对齐，统一留待 D301 收口）；动作：resume（→ STEP0_IMPL）
- **说明：** gc 与现行 handle 严格对齐
- **拍板人与时间：** human，2026-11-28 15:48:13 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-28）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- Q2 补正例，防 E0208 报宽：经 *g 按值读出时，TrivialCopy 内层（如 g: gc i64 上 val n = *g）按位复制，SharedValue 内层（如 g: gc String 上 val s = *g）retain，两者都应零诊断；普通字段读 val x = g.n（TrivialCopy）也应零诊断（core/02 §2.3.1 第 4 条）。每种内层类别一个文件，并把“撤回 UniqueMove 判定分支”列为 E0208 的撤回变异点之一。
- 五维矩阵 Q4 第 ④ 格的“自定义局部 trait Eq 遮蔽内建 Eq”：先用现行编译器确认用户能否声明与内建 trait 同名的 trait。若这本身就报错，改用合法的成对同构探针（如局部类型名与模块内 Item 同名，对照改名版），并在日志写明替换理由。
- 矩阵注释称“10 行 × 5 维全部适用，无 N/A 格”。实施中若发现某格的构造在现行文法下不合法或与另一格等价，改标 N/A 并写明理由，不要为凑格子写度量不到东西的语料。E0215 第 ③ 检查点的 async 跳过分支要留一个正例格，锁住 async 调用不误报。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收（2026-11-28，`agy-code`，分支 `orch/T-20261128-s2-4-1-gc-gate-static`）
- **核心交付**：
  1. **门禁放开与真值源同步**：整族放开 `gc` / `gc?` / `gc(weak)` / `gc dyn` / `gc fn` / `new gc` / `new gc fn`（保留 `new gc(weak)` `NewHeadRecovery` 拦截）；按 `G-44` 拆分 `library/builtin/domains.jni` 中 `impl<T: Boxable> GcRef<T> { weak }` 与 `impl<T> GcRef<T> { clone, eq, hash }`；按 `G-43` 方案 A 回填 `next/03 §8.6`、`next/01 §2.1`、`next/08`（`E0353` 转 `vnext`，`E0208`/`E0213`/`E0215`/`E0335` 标已实现）；四个 `*-sync` / `*-check` 全部零漂移。
  2. **独立模块与全套静态规则**：新建 `compiler/src/verify/gc/`（4 文件 843 行，零平行表、零模块级可变状态、零 `backend/` 导入），落地 Q1～Q6、Q10、Q11（含 SOP §4.3 连带根本修复 `new handle own p` 报 `E0515`）、`E0208`、`E0213`（具体 + `post_inst`）、`E0215` 三检查点 + `G-43`（含 `mut dyn` 实参、区间切片、模式借用绑定、`async` 跳过）、`E0335`（遵循用户 Q1 裁定 A 与 `handle` 对齐）、`E0353`、`D297`、`G-44`；`formal_diff.gaps.json` 删去 4 条 `compiler_lags`（`S2.4` 2 条 + `D126` 2 条），`E42` 保持 `120/120` 谓词、`198/198` 矩阵全绿。
  3. **§2.7 失败关闭临时措施**：`compiler/src/backend/js/gen.ts` 接入 `// TEMP(T15)` 复用既有 `Unsupported` 通道拦截运行期 `gc` 用法（含跨模块 `dependencyInputs`），显式豁免编译期 `TypeQueryExpr`（`sizeof<gc fn>`）；已于 `docs/ledger/compiler.md` 登记 `T15`（随 `S2.4-3` 退役），由 `compiler/tests/runtime/exec_tests.ts` #108 锁死。
  4. **语料、台账与文档闭环**：新增 74 条五维规则与控制流壳语料（含 11 个跨包/配对 `.jni` 目录用例），7 条既有 `gap` 升 `run`，7 条门禁/未知占位用例及 `type_identity_tests.ts` `T4-M4` 迁 `shared`，35 号 `A9-N1`/`A10-N1` 翻 `run`；已更新 `spec_gap_ledger.md`（`G-43`/`G-44`）、`compiler.md`（`D297`/`D126`/`T15`）、`regression_catalog.md` 与任务日志。
- **实测证据**：
  - `npm run typecheck`：0 错误；四个 `*-check` 全部通过。
  - `node tools/regress.ts`：42 / 42 全部通过（`E16` `run 2646/2646`、`E14` `run 43/43`、`E20` `108 passed`、`E23`/`E24` 健全性缺陷 `0/0`、`E36` 冲突 `0`、`E37` `15/15`、`E38` `3/3`、`E40` 绕过 `0`、`E42` `120/120, 198/198 (compiler_lags=16)`）；`--catalog` `309/309` 一致。
  - 撤回变异（`/tmp` 导出副本）：9 / 9 必红全杀（`M1`～`M8`，含 `M4b` `UniqueMove` 分支）。
  - 批次模糊测试（种子 `420293000`，`n=3000`）：健全性缺陷 `0/0`，`R5b 0`，已登记至批次 `fuzz_seeds.json`。
  - `preflight.ts`（vs `origin/develop`）：经用户决策 Q2 选 A 将 `S2.4-0` 两份仅解析探针（`01_gc_weak_dom_node.jn`、`03_a16_dom_node.jn`，第 12 行 `parent.children.push(child)` 符合 `core/02 §2.1` 报 `E0211`）由 `expected_new_accept` 移入 `expected_other_change` 后，1～8 项全部 `PASS`（退出码 0）；`impact_scan` 默认模式可比 6095 项（新增拒绝 0、新增接受 11、其他变化 25），**预测外影响 0**。
  - `patch_census.py compiler`：`S=54 / F=22 / T=7 / R=282 (-1) / W=113 / K=39 (+1) / G=9`；`docs_audit` 失效链接 0。
- **留给后续切片**：`gc_policy` / `E0520` / `W0308` 归 `S2.4-2`；`jrt` 托管堆运行时、`T15` 退役与 35 号 `A16-P1`/`A16-N1` 归 `S2.4-3`；`KA/KB` 守卫织入归 `S2.5`；具体非泛型类型标注位 `E0335` 统一留待 `D301`。

---

## 人工决策记录（Q2：已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7 ）

- **选择：** A（（推荐）确认两处 E0211 符合规范，授权将这两份 S2.4-0 探针在任务日志 impact-predict 中由 expected_new_accept 移至 expected_other_change，不改历史探针与编译器行为，续跑 preflight 进入验收）；动作：resume（→ IMPLEMENTING）
- **说明：** 确认两处 E0211 符合规范
- **拍板人与时间：** human，2026-11-28 17:08:40 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md`

---

## 验收结论

- **结论：** 退回返工
- **验收线与对象：** `claude-acceptance`，2026-11-28；`1b202661`（已合入 `origin/develop` `324684f8`），报告 [`2026-11-28_s2_4_1_gc_gate_static_acceptance.md`](../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md)
- **`gc` 主体合格：** 主控 `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `420293001` 健全性缺陷 0 / 0；验收线五维留出探针 `check` / `pkg` 66/66、运行期 5/5 全部符合（基线 49/66 不符），另做 6 刀撤回变异全杀；`T15` 失败关闭经间接调用、trait 默认方法、闭包包裹、依赖包四条绕路实测都挡住。
- **退回原因：** 三处超出 `gc` 范围的非 `gc` 行为改动未在日志声明、撤回后没有测试变红——`return *p` 在 `heap` 上的读出口径（顺带修掉基线 `[UAF]`，新登记 `D315`）、`typeSame` 区分 `handle(own)` / `borrow(mut)` / `arena(mut)`（新登记 `D316`）、Q11 对 `arena` 头的 `E0515`。改动方向都符合规范，**返工只需补语料锁死与日志声明，不需要改实现**。
- **必改清单：** 见报告 §8（R1～R4）。
- **另登记：** `D317`（`(*p).m(...)` 同名提示只覆盖实参不符，`arena` 基线既有），不阻塞本单。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收（2026-11-28，`agy-code`，分支 `orch/T-20261128-s2-4-1-gc-gate-static`）
- **返工处置（零编译器源码改动，逐项收口 R1～R4）**：
  1. **R1（`D315`）**：在任务日志 §9.1 / §10 按实施 SOP §4.3 补登 `ownership_checker.ts` 返回值检查对 `deref` 的分流改动（`core/02 §2.3.1` 第 4 条，标**根本**）；新增 `E0211-P17.jn`（只读 `heap i64` / `heap String` 形参 `return *p` 零诊断且 `jrt` 断言实值）与 `E0211-N94.jn`（`own p: heap U` `return *p` 报 `E0211`）锁死；`docs/ledger/compiler.md` `D315` 总览改「待验收」并追加轨迹「`→ 已修，待独立验收`」。
  2. **R2（`D316`，选择方案 (a)）**：按 SOP §4.3 补登 `compat.ts` `typeSame` `TypeRef` 分支对 `handle(own)`/`handle` 与 `borrow(mut)`/`arena(mut)` 的参数区分（标**根本**）；按一分支一文件新增 5 条独立语料 `E0345-N411.jn`～`N415.jn` 逐格锁死；`docs/ledger/compiler.md` `D316` 总览改「待验收」并追加轨迹「`→ 已修，待独立验收`」。
  3. **R3（Q11 `arena` 头）**：在任务日志补记 `checkNewRefOwnPayloadBoxable` 同步修正基线 `new arena(a) own p` 放行，新增 `E0515-N71.jn` 锁死 `new arena(a) own p`（`p: heap Node`）报 `E0515`。
  4. **R4（日志、回测清单与回归复核）**：已同步任务日志 §9.1/§10/`impact-predict` 说明与 `regression_catalog.md` `E16` 行（`2676` 条，`run 2654/2654`）。
- **返工实测证据**：
  - 撤回变异（`/tmp` 副本）：4 / 4 必红全杀（`M-R1` 杀 `E0211-P17`/`N94`，`M-R2a` 杀 `E0345-N411`/`N412`，`M-R2b` 杀 `E0345-N413`/`N414`/`N415`，`M-R3` 杀 `E0515-N71`）。
  - `cd compiler && node tools/regress.ts && node tools/regress.ts --catalog`：**42 / 42 全部通过**（`E16` `run 2654/2654`、`E23` 接受且干净 `502` / 缺陷 `0/0`、`E24` 种子 1 缺陷 `0/0`、`E34` `capability 0`、`E36` 冲突 `0`、`E42` `120/120, 198/198 (compiler_lags=16)`）；`--catalog` `309/309` 一致。
  - `node tools/preflight.ts --task T-20261128-s2-4-1-gc-gate-static --base origin/develop`：见提交后实跑校验。

---

## 复核结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-28（由编排器按回执补写）
- **依据：** 主控实测事实不达标：impact_scan 出现预测清单之外的变化 1 处：[otherChange] docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn

---

## 人工决策记录（Q3：第 2 轮验收仍要求返工，未满足自动续返工条件）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 确认 l10_generic_alias_inst.jn为并行单新合入探针，且 handle_tree_only 去除与 E0305 叠报的冗余 E0335 符合预期；请仅将其补入 impact-predict 的    expected_other_change 并在任务日志补记该行去叠报说明后重过 preflight 进入复核
- **拍板人与时间：** human，2026-11-28 18:12:55 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md`

---

## 完成情况汇总（返工 2）

- **状态**：🔎 自检通过，待独立验收（2026-11-28，`agy-code`，分支 `orch/T-20261128-s2-4-1-gc-gate-static`）
- **返工处置（按用户决策 Q3 选 A，零编译器源码改动）**：
  1. 将并行单 `next00-matrix-sync` 新合入探针 `docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l10_generic_alias_inst.jn` 补入任务日志 §7 `impact-predict` 的 `expected_other_change`（25 → 26）；
  2. 在任务日志 §9.1 / §10 / 需留意事项补记 `post_inst.ts` `handle_tree_only` 跳过 `TypeDyn`/`TypeFn` 去除与 `E0305` 叠报冗余 `E0335` 的同源去重说明；
  3. 同步提交并重跑 `preflight.ts`（预期全 8 项 PASS、预测外影响 0）与全量 `regress.ts` + `--catalog` 复核。

---

## 复核结论

- **结论：** 已验收
- **验收线与对象：** `claude-acceptance`，2026-11-28；`261e110d`（已合入 `origin/develop` `1b2269c1`，合并提交 `8775b838`），报告 [`2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md`](../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md)
- **依据：** 主控 `regress --full --with-cli` 42/42、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `420293003` 健全性缺陷 0 / 0；编译器实现与首轮验收对象逐字节一致；首轮必改 R1～R4 全部落实，新增 8 条锁死语料在基线上全红、本树全绿，撤回变异 4/4 抓红；首轮留出探针 71 项在合并后本树重放失败 0 项；用户决策 Q3 的补登已落实。
- **台账收尾：** `D297`、`D315`、`D316` 已验收（根本）；`D126` ② 中 `gc(weak) dyn` / `fn` 两格已验收；`T15` 已验收（临时措施，随 `S2.4-3` 退役）；`G-43`、`G-44` 已验收。`D317` 仍开放，不属本单。

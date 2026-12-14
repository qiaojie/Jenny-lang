# S2.4-1 放开 `gc` 族门禁、定型与静态规则——独立验收报告

- **任务**：`T-20261128-s2-4-1-gc-gate-static`（批次 `B-20261128-s2-4-1-gc-gate-static`）
- **交接单**：[`docs/handoff/T-20261128-s2-4-1-gc-gate-static.md`](../handoff/T-20261128-s2-4-1-gc-gate-static.md)；任务日志：[`docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md`](../log/tasks/T-20261128-s2-4-1-gc-gate-static.md)
- **验收线**：`claude-acceptance`，2026-11-28
- **验收对象**：`1b202661`（本单分支合并 `origin/develop` `324684f8` 后的提交；`edbf0495` 只追加了 fuzz 种子登记）；基线对照：merge-base `324684f8` 只读导出副本
- **结论**：**退回返工**（`gc` 主体实现合格；三处超出 `gc` 范围、未声明的非 `gc` 行为改动缺语料锁死，其中一处顺带修掉了基线 `[UAF]` 健全性漏洞。返工只需补语料与日志声明，不需要改实现，见 §8）

---

## 1. 合并解冲突清单

本轮验收前由验收线在验收 worktree 以唯一一笔 Merge commit `1b202661` 合入最新基准 `324684f8`。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `docs/handoff/T-20261128-s2-4-1-gc-gate-static.md` | 双方都在“## 完成后”之后追加：基准追加“## 交接单勘误（2026-11-28）”（`D301` 裁定 A，`gc` 宿主 `E0335` 与现行 `handle` 严格对齐）；本分支追加 Q1 / Q2 人工决策记录、第 0 步核对补充、完成情况汇总 | 两段都是纯追加、内容不矛盾（勘误与 Q1 选 A 说的是同一口径），按并集保留：勘误在前，本分支各节在后，双方文字零删改 |
| `docs/ledger/compiler.md`（自动合并，无冲突标记） | 基准只把 `D301` 总览与卡片改为“已裁定 A，收口单排在 `S2.4-1` 合入后” | 与本分支新增 `T15`、`D297` / `D126` 状态追加不重叠，无撞号 |

合并后实测：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 零漂移；`compiler` `tsc` 与 `tools` `tsc` 0 错误；工作树干净。

## 2. 门禁实测（主控在 `1b202661` 导出副本上确定性实测，原样采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42 / 42（`E16` run 2646/2646、gap 18、known 4；`E23` 健全性缺陷 0 / 0；`E24` 0 / 0；`E27` / `E29` 异常 0；`E36` 冲突 0；`E37` 15 项一致；`E38` 3/3；`E40` 绕过 0；`E42` predicate 120/120、matrix 198/198（compiler_lags=16、formal_lags=10）；`E16x` 2668 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 54 / F 22 / T 7 / R 282（-1）/ W 113 / K 39（+1）/ G 9` |
| `impact_scan` | 可比文件 6095 个；预测清单之外的变化 0 处（预测来源：任务日志 `impact-predict`，已按用户决策 Q2 选 A 修订） |
| 新种子 `fuzz` | 种子 `420293001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |

### 2.1 实施方自报数字核对

| 实施方自报 | 核对 |
| :-- | :-- |
| `regress` 42/42、`E16` 2646/2646、`E42` 120/120 + 198/198（compiler_lags=16） | 与主控实测一致 |
| `patch_census` `R 282（-1）`、`K 39（+1）`，其余零增 | 与主控实测一致；`K +1` 即 `gen.ts` `TEMP(T15)` |
| `impact_scan` 6095 项、预测外 0 | 与主控实测一致 |
| fuzz 种子 `420293000` 0 / 0 | 实施阶段种子，主控另跑新种子 `420293001` 0 / 0 |
| `formal_diff.gaps.json` 删 4 条 `compiler_lags`（`S2.4` 2 条 + `D126` 2 条） | 逐条核对 diff：删的正是 `mat.opt.gcWeak`、`mat.alias.opt.gcWeak`、`mat.gcWeak.dyn`、`mat.gcWeak.fn`，未改向量；`E42` 全绿 |
| 撤回变异 9/9 | 未逐刀复跑；验收线另做 6 刀（§4），全杀 |

## 3. 五维留出探针

探针目录：[`2026-11-28_s2_4_1_gc_gate_static_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/)，回放 `bash run_probes.sh <仓库根>`。每个文件首个 `// expect:` 行给期望码（`-` 为零诊断，警告不计）。

**实测**：待验提交 `check` / `pkg` 66 / 66 符合、`run` 5 / 5 符合（失败 0 项）；同一批探针在基线（`--allow-vnext`）上 49 / 66 不符，说明探针测到的是本单新增规则。

| 编号 | 维度 | 构造 | 期望 | 待验 | 基线 |
| :-- | :-: | :-- | :-: | :-: | :-: |
| H01 | ① | `use_dyn(g.btns[0])`：经 `gc` 的 Vec 元素擦除为栈 `dyn` | E0215 | ✅ | 零诊断 |
| H02 | ① | `val d: dyn Show = g.btn`（绑定位擦除） | E0215 | ✅ | 零诊断 |
| H03 | ⑥ | `use_dyn(o.g.btn)`：普通结构体字段里装 `gc`，路径中段跨 `gc` 边 | E0215 | ✅ | 零诊断 |
| H04 | ⑥ | `use_dyn(xs[0].btn)`，`xs: Vec<gc Holder>` | E0215 | ✅ | 零诊断 |
| H05 | ⑥ | `use_dyn(get(g).btn)`：调用返回的 `gc` 临时值 | E0215 | ✅ | 零诊断 |
| H06 | ⑥ | 栈闭包体 `fn[copy g]() => use_dyn(g.btn)` | E0215 | ✅ | 零诊断 |
| H07 | ① | `use_mut(mut g.inner.btn)`：`mut dyn` 多跳 | E0215 | ✅ | E0106 |
| H08 | ④ | 对照：同形 `heap` 宿主字段 / 普通值字段擦除 | 零诊断 | ✅ | 零诊断 |
| H09 | ③点 | `g.title()`：用户方法摘要 `self(Place)→ret` 流出视图 | E0215 | ✅ | 零诊断 |
| H10 | ③点 | 对照：方法不流出视图、`g.name.len()` | 零诊断 | ✅ | 零诊断 |
| H11 | ①点 | `(*g).name.as_str()` | E0215 | ✅ | E0345 |
| H12 | ①点 | `g.xs[0..1]` 区间切片 | E0215 | ✅ | 零诊断 |
| H13 | ⑥ | `gc? Node` 收窄后 `own g.u` | E0208 | ✅ | E0211 |
| H14 | ⑥ | `own xs[0].u`，`xs: Vec<gc Node>` | E0208 | ✅ | E0211 |
| H15 | ① | `own xs[0]`，`xs: gc Vec<Unique>` | E0208 | ✅ | E0211 |
| H16 | ① | `return g.u`（`UniqueMove` 字段隐式读出） | E0208 | ✅ | E0211 |
| H17 | ① | 对照：`g.u.take()`、`SharedValue` 字段读出、`gc` 复制 / `clone` | 零诊断 | ✅ | E0106 |
| H18 | Q1 | 只读外层 `o.g = g2`（重指向） | E0106 | ✅ | E0106 |
| H19 | Q1 | 只读外层 `o.g.x = 1`、`xs[0].x = 2`（`Vec<gc Node>`） | 零诊断 | ✅ | E0106 E0348 |
| H20 | Q1 | 只读外层普通字段 `o.n = 1`（`gc` 豁免不外溢） | E0106 | ✅ | E0106 |
| H21 / H22 | Q1 | 只读形参 `g = g2`；`bar(mut g)` | E0106 | ✅ | E0106 |
| H23 / H24 | Q1 | `gc(weak)` 写字段；未收窄 `gc?` 写字段 | 非零 | ✅ | 非零 |
| H25 / H26 | E0213 | `Vec<gc? Node>` 字段 + `drop`；经别名 + 元组嵌套 | E0213 | ✅ | 零诊断 |
| H27 | E0213 | 仅含 `gc(weak)` 可定义 `drop` | 零诊断 | ✅ | 零诊断 |
| H28 | ⑤ | 泛型 `Box<T>` + `drop` 只在另一结构体字段处实例化 `Box<gc Node>` | E0213 | ✅ | 零诊断 |
| H29 | ⑤ | 两层泛型转发 `outer → box_it` 实例化 `TreeOnly` 进 `gc` | E0335 | ✅ | 无 E0335 |
| H30 / H31 / H32 | Q10 | `[mut n]` 借用捕获；`[copy v]`（`Vec`）；`[copy s, copy g, own v]` | E0205 / E0225 / 零诊断 | ✅ | 零诊断 / E0225 / 零诊断 |
| H33 / H34 | Q5 | 两级非泛型别名 `W2?`；`Vec<gc(weak)? Node>` | E0353 | ✅ | 零诊断 |
| H35 / H36 / H37 / H38 | Q4 | `a < b`；`gc Node == Node`；`gc(weak)` 作 `Hash` 实参；正例判等 + `Eq + Hash` | E0339 / E0345 / E0515 / 零诊断 | ✅ | 零诊断 / 零诊断 / E0515 / E0515 |
| H39 / H40 | G-44 | `gc dyn` / `gc fn` 调 `.weak()` | E0515 | ✅ | 无 E0515 |
| H41 / H42 / H43 | Q6 + D297 | 未知方法；`gc(weak)` 内层有方法也不脱壳；`gc dyn` 调 `own self` | E0339 / E0339 / E0211 | ✅ | 零诊断 |
| H44 | Q6 | 正例：脱壳 `self` / `mut self`、`gc dyn` 虚表、`weak` / `upgrade` / `hash` | 零诊断 | ✅ | E0311 E0339 |
| H45 | ④ | 用户类型名就叫 `GcRef`，`.weak()` 不得误命中内建闭集 | E0339 | ✅ | E0339 |
| H46 / H47 / H48 | Q11 | `new gc own p`（`p: heap`）；`new gc own *p`；`new arena(a) own p` | E0515 / 零诊断 / E0515 | ✅ | 零诊断 / 零诊断 / **零诊断** |
| H49 / H50 | E0335 裁定 A | 具体类型位 `gc Cache` / `handle Cache` 都不报；泛型实例化后 `gc` / `handle` 都报 | 零诊断 / E0335 | ✅ | 零诊断 / 无 E0335 |
| H51 / H52 | D315 | `return *p`：只读 `heap i64` / `heap String`；`own p: heap U` | 零诊断 / E0211 | ✅ | **E0211 / 零诊断** |
| H53 | D316 | `Vec<handle(own) N>` ↔ `Vec<handle N>` | E0345 | ✅ | **零诊断** |
| H54 | D317 | 同名冲突经返回值不符报 E0345（不附 `(*g)` 提示） | E0345 | ✅ | — |
| K01 | ② | `import lib.{Widget, Holder}` + `type GH = gc Holder`，`use_w(g.btn)` | E0215 | ✅ | 零诊断 |
| K02 | ② | `import lib.{Pair}`，`own g.u` | E0208 | ✅ | E0211 |
| K03 | ③ | `struct H { f: gc a.Btn }` + `drop` | E0213 | ✅ | 零诊断 |
| K04 | ③ | `gc a.Holder` 未知方法；`gc dyn a.Widget` `.weak()` | E0339 E0515 | ✅ | 零诊断 |
| K05 / K06 | ③⑤ | 跨模块函数摘要 `a.view(*g)` 流出视图；对照 `a.size(*g)` | E0215 / 零诊断 | ✅ | E0345 / E0345 |
| K07 / K08 | ④ | 内层 `a.Node.weak(self) -> i64` 与内建 `weak` 同名：`val i: i64 = g.weak()`；对照 `(*g).weak()` | E0345 / 零诊断 | ✅ | 零诊断 / E0345 |
| K09 | ④ | 本地 `struct Holder` 与 `lib` 的 `Holder` 同名：`a.Holder` 普通值擦除合法，本地 `gc Holder` 字段擦除报（只报 1 处） | E0215 | ✅ | 零诊断 |
| J01 | ⑤ | `.jni` 声明只读 `gc` 形参，`.jn` 写字段合法、重指向报（只报 1 处） | E0106 | ✅ | E0106 E0348 |
| J02 | ⑤ | `.jni` 签名 `gc(weak)? Node` | E0353 | ✅ | 零诊断 |
| J03 | ⑤ | `.jni` 泛型签名 `gc Wrap<T>`，`.jn` 体内 `g.v` 擦除为 `dyn Show` | E0215 | ✅ | 无 E0215 |
| R1 | §2.7 | `jenny run --fn entry`：经 `helper` 间接构造 `gc`；`--fn size_ok`：`sizeof<gc fn>` | unrunnable / pass | ✅ | — |
| R2 | §2.7 | `gc` 只出现在 trait 默认方法体里，经 `s.mk()` 调到 | unrunnable | ✅ | — |
| R3 | §2.7 | `gc fn` 在 impl 方法里，经栈闭包包一层再调 | unrunnable | ✅ | — |
| R4 | §2.7 | `gc` 只在依赖包 `lib.a`（含 `gc` 字段的结构体、调用方不写任何 `gc` 类型名） | unrunnable | ✅ | — |

说明：J03 / H29 / H39 等带出的 `E0512`、`E0515`（`Boxable` 约束）、`E0311` 是基线既有规则（泛型 `T` 不能擦除为 `dyn`、`gc T` 要求 `T: Boxable`、无标注绑定须结果类型可见），用 `heap` 同形对照在基线上同样出现，与本单无关。

## 4. 撤回变异（验收线在 `/tmp` 完整副本上执行，每刀只动一处，测完已删除）

实施方已做 9 刀（`M1`～`M8`），验收线避开这些点另做 6 刀：

| 编号 | 撤回点 | 跑什么 | 结果 |
| :-- | :-- | :-- | :-: |
| MA | `gc_ownership.ts` `exprCrossesGcEdge`：删去 `fromGc` 绑定直接判真（模式借用绑定的 `gc` 来源） | `spec_corpus --only=E0215,E0208,E0211` | ✅ 变红：`E0215-N17` 缺 E0215 |
| MB | `gc_typing.ts` `checkGcComparison`：有序比较分支改成永不进入 | `--only=E0339,E0345` | ✅ 变红：`E0339-N192` 缺 E0339 |
| MC | `ownership_checker.ts` 调用 `apply` 的 `E0215` 检查点 ① / ③（`place` 边）整段关闭 | `--only=E0215` | ✅ 变红：`E0215-N1` / `N2` / `N12` / `N16` 缺 E0215 |
| MD | `post_inst.ts` `gc_tree_only` 规则直接返回 `null` | `--only=E0335,E0305` | ✅ 变红：`E0335-N18` 缺 E0335 |
| ME | `check.ts` 跳过 `checkNewRefOwnPayloadBoxable`（Q11） | `--only=E0515,E0216` | ✅ 变红：`E0515-N67`～`N70` 缺 E0515 |
| MF | `gc_runtime_guard.ts` `collectGcNominalDecls` 返回空集（跨模块含 `gc` 名义型不再拦） | `tests/runtime/exec_tests.ts` | ✅ 变红：`S2.4-1 TEMP(T15)` 用例断言“含 gc 名义型声明须记入 unsupported”失败 |

另做 2 刀**非 `gc` 改动**的撤回（用于判定 §6 的 D315 / D316，不计入上表）：

| 撤回点 | 跑什么 | 结果 |
| :-- | :-- | :-- |
| `ownership_checker.ts` 返回值检查里两处 `value.kind === "deref"` 分流（还原基线） | 全量 `spec_corpus`、`ownership_tests`、`exec_tests` | 只有 `E0208-P3`（`gc String` 按值读出）多报 E0211；`heap` 半边（H51 / H52）**无任何测试变红** |
| `compat.ts` `typeSame` 中 `handle` 的 `own`、`borrow` / `arena` 的 `mut` 两行区分 | 全量 `spec_corpus`、`type_identity_tests` | **全绿**（2646 / 2646） |

## 5. 修法性质独立结论

| 改动 | 规则唯一定义处 | 验收结论 |
| :-- | :-- | :-- |
| 整族放开 `gc` 门禁（保留 `new gc(weak)`） | `syntax/types/index.ts`、`syntax/new_expr/index.ts` 的 `gate` 规则 + `skip_audit.ts` | **根本** |
| `verify/gc/` 独立模块（定型、内建闭集、比较、解引用、`new gc` / 捕获、`gc` 边判定） | `verify/gc/gc_typing.ts`、`gc_ownership.ts`；内建方法与 `Boxable` 约束只读 `BASE_BUILTIN_INDEX`（`domains.jni` 拆 `impl<T: Boxable> GcRef<T> { weak }`） | **根本**（未见平行表；`gcViewReported` 是 `Checker` 实例字段，非模块级状态，`E37` 通过） |
| `post_inst` 规则表追加 `drop_hook_gc_or_tree_only`、`gc_tree_only`、`new_expr_gc_tree_only`、`new_gc_fn_capture_tree_only` | `verify/decl_check/post_inst.ts` 规则表 | **根本**（只加行，未改遍历）；`handle_tree_only` 行加了“`dyn` / `fn` 已报 `E0305` 不叠报 `E0335`”的去重，仍拒绝，不改语义 |
| Q1 穿透可写、Q2 / `E0208`、`E0215` 三检查点 + `G-43` | `ownership_checker.ts` 的 `placeWriteError` / `ownPlace` / `copyPlace` / 调用 `apply` / `checkExpr` 薄钩子，判定集中在 `gc_ownership.ts` | **根本** |
| Q11 + 连带 `new handle own p` | `gc_typing.ts` `checkNewRefOwnPayloadBoxable`（对 `gc` / `handle` / `arena` 三个头） | **根本**；`arena` 头同样被修正（基线 `new arena(a) own p` 放行），属 core/02 §2.2.1 第 3 条“非 `heap` 头”范围，但日志只声明了 `handle`、`arena` 无语料锁（必改 R3） |
| §2.7 运行期失败关闭 | `backend/js/gen.ts` `// TEMP(T15)` + `gc_runtime_guard.ts` | **临时措施**（`T15` 已登记，退役 `S2.4-3`，`exec_tests` 锁死；R1～R4 与 MF 确认有效） |
| `return *p` 改走 `copyPlace`（为 `return *g` 服务，顺带改了 `heap`） | `ownership_checker.ts` 返回值检查 | 修法方向**根本**且符合 core/02 §2.3.1 第 4 条，**但未声明、`heap` 半边未锁死**（D315，必改 R1） |
| `typeSame` 加 `handle(own)` / `borrow(mut)` / `arena(mut)` 区分 | `compat.ts` `typeSame` | 符合 P-20 类型身份口径，**但超出 `gc` 范围、未声明、撤回后全绿**（D316，必改 R2） |

## 6. 验收中发现的问题与台账

| 台账 | 问题 | 与本单关系 | 处置 |
| :-- | :-- | :-- | :-- |
| **D315**（🔴 Major，新登记） | `return *p`（`p: heap T`）走了整绑定分支：只读 `heap i64` / `heap String` 误报 E0211；`own p: heap U` 放行，基线 `jrt` 报 `[UAF]`（`run/R5_baseline_uaf.jn`） | 基线既有；本单分支已改对，但未声明为连带修复，`heap` 半边撤回后无测试变红 | 退回补锁（R1） |
| **D316**（🟡 Minor，新登记） | `typeSame` 只比构造器名：`Vec<handle(own) N>` 与 `Vec<handle N>` 等被当成同一类型（基线零诊断） | 基线既有；本单分支顺带改对，未声明，撤回后全绿 | 退回补锁或撤回（R2） |
| **D317**（⚪ 诊断提示，新登记） | `(*p).m(...)` 同名冲突提示只附在实参不符上，返回值进错位置的 E0345 不附（`arena` 基线同样） | 基线 `arena` 既有，本单 `gc` 复用同一注入点 | 不阻塞本单，待排期 |

三条均经 `node tools/ledger_seq.ts alloc D 3` 领号，已在 [`compiler.md`](../ledger/compiler.md) 补总览行与详情卡片。本轮结论为退回，`D297`、`G-43`、`G-44`、`T15` 不追加“已验收”。

## 7. 规范、交接单要求逐项核对

- **`G-43` 回填**：next/03 §8.6 第 1 条已删“擦除为栈 `dyn`”并加来源注；next/08 `E0215` 判定列补“经 `gc` 路径到达的位置（含字段，如 `use_dyn(g.btn)`）擦除为栈 `dyn` / `mut dyn`（`G-43`，2026-11-28）”；next/01 §2.1 同步一句。✅
- **next/08 状态**：`E0353` 改 `vnext`；`E0208` / `E0213` / `E0215` / `E0335` 判定列标“已实现”；`E0520` / `W0308` 未动。✅
- **`D301` 勘误（裁定 A）**：H49 / H50 实测 `gc` 与 `handle` 对齐——具体类型位都不报，泛型实例化后都报；本单未加类型位“锁现状”正例（勘误写的是“如需”），无需头注。✅
- **台账只追加**：`D297` 总览改“待验收”、卡片追加“已修，待独立验收”；`G-43` / `G-44` 状态列追加；`D126` 卡片追加推进记录；新增 `T15`。逐行核对 diff 无删除改写。✅
- **§2.7 失败关闭**：`T15` 守卫在 `gen.ts` 生成期按 `gc` 类型、`new gc` 与跨全部输入（含依赖包）收集的含 `gc` 名义型拦截，豁免 `TypeQueryExpr`；R1～R4 覆盖间接调用、trait 默认方法、闭包包裹、依赖包四条绕路，全部 `unrunnable`。✅
- **运行期对抗夹具前置校验（SOP §5 第 5 条）**：本单新增正例一律 `exec: skip`，未新增运行期对抗正例夹具；`exec_tests` T15 用例断言的是生成期 `unsupported`。不适用。

## 8. 必改清单（退回返工）

只需补语料与日志声明，不需要改实现：

- **R1（D315）**：按实施 SOP §4.3 在任务日志设计卡与修法性质表补登 `ownership_checker.ts` 返回值检查对 `deref` 的分流改动（同触点、core/02 §2.3.1 第 4 条明文、改动约 6 行），标“根本”；补 `heap` 正反例语料锁死——正例：只读形参 `heap i64` / `heap String` 上 `return *p` 零诊断；反例：`own p: heap U`（`UniqueMove`）上 `return *p` 报 E0211（可直接采用本报告 `H51` / `H52`）；在 `D315` 状态轨迹追加“已修，待独立验收”并改总览。
- **R2（D316）**：二选一并写进日志：(a) 按 §4.3 声明为连带修复，补语料锁死（`Vec<handle(own) N>` 与 `Vec<handle N>` 双向互进报 E0345，`arena(mut)` / `arena` 嵌套位置至少一格），在 `D316` 追加“已修，待独立验收”；(b) 若认为超出本单，撤回 `handle` / `borrow` / `arena` 两行，只保留 `gc(weak)` 区分，`D316` 留待后续单。
- **R3（Q11 `arena` 头）**：补 `new arena(a) own p`（`p: heap T`）报 E0515 的语料（可用 `H48`），在日志 Q11 / 连带修复处写明 `arena` 头同样由本单修正（基线放行）。
- **R4**：任务日志修法性质表、`impact-predict` 说明与回测清单按上述补登同步；返工后重跑 `regress` 与 `--catalog`。

## 需留意事项（告知）

- 新登记台账 **D315**（🔴 Major）：`return *p` 在 `heap` 上的读出口径错误，基线 `own p: heap U` 上 `return *p` 被放行、`jrt` 报 `[UAF]`；本单分支已顺带改对，返工补锁后可随本单关闭。
- 新登记台账 **D316**（🟡 Minor）：类型同一性不区分 `handle(own)` / `handle`、`borrow(mut)` / `borrow`、`arena(mut)` / `arena`；本单分支已顺带改对，返工时补锁或撤回。
- 新登记台账 **D317**（⚪ 诊断提示）：`(*p).m(...)` 同名冲突提示只覆盖实参不符，`arena` 基线既有，`gc` 复用同一注入点，留 Minor 清债池。
- Q11 的 `Boxable` 载荷检查同时修正了 `arena` 头（基线 `new arena(a) own p` 放行），日志只声明了 `handle`。
- 实施方报的 `next/08` `E0213` 判定列漏写 `TreeOnly`（以 next/03 §11 第 2 条为准实现）仍未回填规范，留规范清债。
- `gc` 主体：66 条留出探针 + 5 条运行期探针全过，6 刀撤回变异全杀；返工不涉及 `gc` 实现本身。

## 流程摩擦

无

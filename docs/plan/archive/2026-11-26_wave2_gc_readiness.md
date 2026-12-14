# Wave 2（`S2.4`～`S2.7`）GC 现状与开工前排雷

> **用途：** Wave 2 开工前，把单线程 GC 涉及的规范、真值源、编译器与 `jrt` 现状摆在一处，列出会挡路的缺口，供用户逐项拍板后起草 `S2.4` 起的交接单。本文只做盘点与建议，不改规范。
> **基线：** `develop` @ `d757770c`（2026-11-26，Wave 1 尚余 `P-29`、`G-41` 两单）。实测探针见 [`2026-11-26_wave2_gc_probes`](../../design/archive/v0.2-acceptance-probes/2026-11-26_wave2_gc_probes/README.md)。
> **作者 / 状态：** `claude-code`，2026-11-26 起草，**待用户讨论**。拍板结论追加在文末，正文不改写。

---

## 0. 结论摘要

1. **语义大框架已定，文字没跟上。** 回收策略（统一引用计数 + 整堆后备追踪回收环，GC-1～GC-26）、访问独占（`KA` / `KB`，§8.6）、域结束协议（§12）、`rc_only` 编译选项（P-04 `v4`，2026-11-23 拍板）都已裁定；但 P-04 还没落进规范卷，next/03 仍是“候选”，运行期草案 runtime/04 与实施计划的 S2.4～S2.7 四行还停在旧口径。
2. **有 4 处语义要先拍板**（§3.1）：v0.2 的域结束由什么触发、`KA` 零计数在 v0.2 做不做、经 `gc` 路径的可空窄化是否已定、影子帧根布局的两条“待定”。
3. **有 3 处真值源 / 编译器前置**（§3.2）：`gc` 构造器与 `weak` / `upgrade` / `is_alive` 根本没进内建真值源；P-04 的配置项、3 个新诊断与 `FaultCode` 未登记；放开 vNext 后检查器对 `gc` 接收者的方法调用完全不检查。
4. **`jrt` 没有任何 `gc` 运行时**，`run` 对 `new gc` 仍报 `E0109`。S2.4 是从零起步的运行时工作。
5. **建议先立一张 `S2.4-0` 规范前置单**（照 `S2.3-0` 的做法，只改规范与真值源、不放开门禁），把 §3.1 的拍板结果、§3.2 前两项和 §3.3 的口径统一一次做完，再开 `S2.4`。

## 1. 规范现状

| 文档 | 现状 | 与 Wave 2 的关系 |
| :-- | :-- | :-- |
| [next/03 GC 与托管堆](../../design/specs/reference/13_gc_and_managed_heap.md) | **候选**卷；回收策略 2026-10-26 已裁定（语义 D、首版 D-a，附录 C）；根枚举 R1～R7、终结规则 §11、域结束 §12、访问独占 §8.6 均已成文；升现行前须完成全量纸面推演（Wave 3 `S2.8`） | S2.4～S2.7 的主依据 |
| [core/05 托管堆卡片](../../design/specs/reference/07_storage_classes.md) | 第 6、7 行定义 `KA`（保活）/ `KB`（访问登记）；第 16 行“未决”仍列 M-K3-06（窄化）为候选、D-a 待实测、本类别处于 G1 / G4 预警区 | S2.5 的语义依据 |
| [P-04 `rc_only` 编译选项](../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) `v4` | 2026-11-23 拍板（附录 C：Q1～Q7 按推荐，Q8 跨界环所有档位都警告）；**正文未按 Q8 改写，规范卷未落卷**；落地分三步：S2.4、S2.7、`M0.2.3` | S2.4 第 1 步、S2.7 第 2 步 |
| [runtime/04 双模式 GC 引擎](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) | 草案 v1（2026-10-30），口径落后（§3.3 第 1 条） | S2.6 `jrt` 审计模式、C99 原型的参照 |
| [实施计划](../next_full_implementation_plan.md) S2.4～S2.7 四行 | 切片范围、护栏 G1（`jrt` 审计独立真值）、G2（v0.2 不做 GC 静态消除）有效；措辞多处落后（§3.3 第 2 条） | 交接单起草依据 |
| [存储域成熟化计划](./vnext_domain_maturation_plan.md) §8 | “2a gc”一行仍写“回收策略候选 A–E 待裁定” | 只是记录滞后 |
| [规范缺口台账](../../ledger/spec_gap_ledger.md) | 没有开放的 GC 条目 | 本文 §3 的新缺口需要登记 |

## 2. 真值源、编译器与 `jrt` 现状（实测）

### 2.1 实测结果

| 写法 | `check` | `check --allow-vnext` | 说明 |
| :-- | :-- | :-- | :-- |
| 形参 `gc i64`、`new gc N { … }` 读字段 | `E0109` | 零诊断 | 门禁在 `RefCtor` / `NewHead` 两处 |
| `g.weak()`、`w.is_alive()` | `E0109` | 零诊断 | 两个方法都**没有内建登记**，却通过 |
| `g.nonexistent(1, 2)`（`g: gc N`） | `E0109` | **零诊断** | `gc` 接收者的方法调用不做任何检查 |
| `return g.v` 到 `str` 位置 | `E0109` + `E0207` + `E0345` | `E0207` + `E0345` | 字段读取的自动脱壳与定型已有 |
| `run --allow-vnext`：`new gc` 后读字段 | — | — | `run` 仍报 `E0109`：`jrt`（`compiler/runtime/jrt.ts`）里没有任何 `gc` 实现 |

### 2.2 已有的编译器部件

- 谓词：`verify/predicates.ts` 已有 `GcTrace`、`MayContainStrongGc`；`E0213`（含 `gc` 的类型不得有用户 `drop` 钩子）、`E0215`（托管对象禁创视图）、`E0208`（不得经 `gc` 路径单独移出字段）已有语料。
- `sema/type_id.ts`、`dyn_downcast.ts`、`effect_inferencer.ts` 认得 `gc`；`decl_check` 多处注释写明“`gc` 宿主由 `E0109` 拦，放开时补规则”（`compat.ts`、`literals.ts`、`unprovable.ts`），这些就是 S2.4 要补的点。
- 内建真值源：[`library/builtin/domains.jni`](../../../library/builtin/domains.jni) 与 [next/10](../../design/specs/reference/17_builtins_registry.md) 登记了 `handle T`、`WeakHandle<T>`，**没有 `gc T`、`gc(weak) T`**；next/10 只在 `dyn_type_id` 一行提到 `gc dyn Trait`。

### 2.3 语料与 K0 公理用例

- `spec_corpus` 里含 `gc` 类型或 `new gc` 的文件 20 个：10 个是 `E0109` 门禁反例；另 10 个标 `vnext: true`（`E0207-N65`、`E0208-N1`、`E0213-N1`、`E0215-N1` / `P1`、`E0307-N1` / `P1`、`E0335-N6`、`E0704-N5`、`E0713-P2`）。门禁放开后这 10 个要按真实语义复核，`E0109` 反例要换成别的门禁写法。
- [35 号 K0 公理用例](../../design/specs/tests/35_k0_axiom_examples.md) 中只依赖 `gc`、不依赖并发的 4 条：`A9-N1`（`E0215`）、`A10-N1`（`E0335`）、`A16-P1`、`A16-N1`（`REFCOUNT_OVERFLOW`），现在都是“解析通过（门禁 `E0109`）”，Wave 2 应转 `run`。含 `async` / `@tls` 的 `A9-N4`、`A9-N5`、`A9-P3`、`A14-N2` 等留到 v0.4。

## 3. 缺口清单

### 3.1 需要拍板的语义（4 项）

| # | 缺口 | 影响 | 建议 |
| :-: | :-- | :-- | :-- |
| **W2-1** | **v0.2 的“域结束”由什么触发。** next/03 §12 写“线程 / Strand 结束”，第 1 步是终止纤程；实施计划又把第 1 步与第 2.3 步（`@tls static`）随并发门控到 v0.4。单线程、无纤程的 v0.2 里，域何时结束、第 1 步怎么退化，没有写 | S2.7（同步域结束第 2～7 步、最终清扫、环回收的可测时点），S2.4 起的运行级语料 | 把“`main` 返回 / 进程正常退出”定为 v0.2 唯一的域结束点，第 1 步退化为主帧 LIFO 析构；`jrt` 每个 `test` 用例各自一个域，环回收与弱引用失效能逐例断言 |
| **W2-2** | **`KA` 零计数在 v0.2 做不做。** next/03 §2.2 第 3 条与 core/05 第 6 行把“源是直接具名 owning 局部时零计数”写成基本语义；§8.6 第 4 条又把它列为静态消除 E-3；实施计划护栏 G2 说“v0.2 守卫一律登记、计数一律执行” | S2.5；可观察差异只在 `REFCOUNT_OVERFLOW` 的边界（多一次 `rc++`） | 明写“v0.2 一律 retain，零计数属 E-3，随静态消除推后”，并写明这一可观察差异；next/03 §2.2 第 3 条加注 |
| **W2-3** | **经 `gc` 路径的可空窄化是否登记 `KB`（M-K3-06）。** next/03 §8.6 已把它列为适用 `KB` 的借用；core/05 第 16 行仍写“候选” | S2.5 | 确认为已定，删掉卡片里的“候选” |
| **W2-4** | **影子帧根布局两条“待定”。** next/03 附录 B 第 5 条（死槽置 NULL 的边界）与第 6 条（借用形参免登记影子槽的具体规则）正文仍待定；附录 B 页首说由全量纸面推演核验，但没有回写条文 | S2.6 的 `gc_roots` 布局与 `jrt` 审计真值（判漏根 / 悬根要有依据） | S2.6 开工前回填为条文；可放进 `S2.4-0`，也可单独在 S2.5 期间做 |

### 3.2 真值源与编译器前置（3 项）

| # | 缺口 | 建议 |
| :-: | :-- | :-- |
| **W2-5** | **`gc` 不在内建真值源里。** `gc T`、`gc(weak) T` 的构造器类别、所有权分类、布局，以及 `obj.weak() -> gc(weak) T`、`w.upgrade() -> gc? T`、`w.is_alive() -> bool`（next/03 §5.2）都没有登记；`gc? T` / `gc(weak)? T` 的可空口径也要定 | `S2.4-0` 在 `domains.jni` 登记，跑 `builtin-sync` 回填 next/10；做法同 P-29 先登记 `Tuple<...T>` |
| **W2-6** | **P-04 未落卷。** surface/02 §4.3 缺 `[build]` 表（`gc_policy`、`warn_gc_self_cycles`，非法键值报 `E0514`）；next/08 缺 `W_GC_POTENTIAL_STRONG_CYCLE`、`E_GC_FORBIDDEN_BY_POLICY`、`GC_CYCLE_LEAK_DETECTED`（取当时空号）；`marker.jni` `FaultCode` 缺 `GcCycleLeakDetected`；next/03 §3.3 与三档矩阵未按 Q8 改写 | `S2.4-0` 落卷（P-04 附录 C 原定“随 S2.4 落卷”） |
| **W2-7** | **放开 vNext 后 `gc` 接收者的方法调用零检查**（`g.nonexistent(1, 2)` 零诊断） | S2.4 放开门禁时同批补：`gc` 接收者的方法解析走与 `heap` 自动脱壳同一入口，未知方法报 `E0339`；登记一条台账，S2.4 交接单列为必修 |

### 3.3 口径滞后（文字修订，不改语义）

| # | 位置 | 问题 | 建议 |
| :-: | :-- | :-- | :-- |
| **W2-8** | runtime/04 草案 v1 | 三档名写 `tracing`（P-04 已定 `cyclic`）；对象头计数叫 `strong_rc`，并注“含 `KB` 借用保活计数”，与 next/03 的统一 `rc` 和“`KA` 保活 / `KB` 访问登记”的分工不符；对象头标志写 `mark_bit` | 照 `G-35`（runtime/03 滞后）登记一条 G 项；建议 `S2.4-0` 同步改，因为 S2.6 的 `jrt` 审计与 C99 原型以它为参照 |
| **W2-9** | 实施计划 S2.4～S2.7 四行 | 写 `strong_rc`、`W_RT_GC_CYCLE`（已改名 `GC_CYCLE_LEAK_DETECTED`）；`KA` / `KB` 写成“托管根锚定 / 宿主存活守卫”；S2.4 要求“35 号 `A11-N1` / `A11-P1` 转 run”，但 `A11` 是 Arena / 句柄用例、`S2.3-3` 已转过，应改为 `A9-N1`、`A10-N1`、`A16-P1`、`A16-N1` | 直接修订 |
| **W2-10** | 存储域成熟化计划 §8 | “2a gc”仍写“回收策略候选 A–E 待裁定” | 直接修订为“2026-10-26 已裁定（D 语义 + D-a 首版）” |
| **W2-11** | P-04 正文 | 附录 C 要求的两处改写（Q8、§6 标题加“历史记录”注）未写 | `S2.4-0` 一并改 |

### 3.4 移入实测档、不挡 v0.2

next/03 附录 B 第 2、3、4、7、9、10、11 条（弱表反向定位、分配器拓扑、空闲洞复用、异步帧槽存放、`gc(weak)? T` 空位编码、水位线、碎片率）都是表示、布局与性能项，`jrt` 原型用不上，随 `M0.2.3` C99 后端实测再定。建议在附录 B 页首写明“v0.2 不依赖”。

## 4. 建议的开工顺序

```text
（现在）用户拍板 W2-1～W2-4
   → S2.4-0 规范前置单：W2-1～W2-3 写入 next/03 §12、§2.2、§8.6 与 core/05；W2-5、W2-6 真值源与 P-04 落卷；W2-8～W2-11 口径统一
     （W2-4 视工作量放进本单或留到 S2.6 前）；只改规范与真值源，不放开门禁；四个 *-check 零漂移
   → S2.4：放开 gc / gc(weak) / new gc 门禁（含 W2-7），jrt 单线程托管堆域、统一 rc、弱表、gc_policy 三档；A9-N1、A10-N1、A16-P1、A16-N1 转 run
   → S2.5：KA / KB 隐式守卫（按 W2-2、W2-3 的口径），jrt 守卫栈，撤回守卫即 UAF 的反例
   → S2.6：结构设计卡先行 + backend/lower/（gc_roots、gc_typeinfo）+ jrt 审计四项零偏差（依赖 W2-4）
   → S2.7：后备追踪、两遍清扫、同步域结束第 2～7 步（依赖 W2-1）、rc_only 调试期环检出
```

- `S2.4-0` 是纯文档单，可以和 `P-29` / `G-41` 并行，不碰编译器代码；Wave 1 出口一过即可接 S2.4。
- S2.6 的结构设计卡建议在 S2.5 实施期间起草。

## 5. 待用户拍板

1. W2-1：v0.2 域结束触发点（建议：`main` 返回 / 进程正常退出；`jrt` 每个 `test` 用例各一个域）。
2. W2-2：`KA` 零计数在 v0.2 不做（建议：一律 retain，归 E-3 推后）。
3. W2-3：M-K3-06 确认为已定（建议：确认）。
4. W2-4：影子帧两条待定何时回填（建议：放进 `S2.4-0`）。
5. 是否按 §4 立 `S2.4-0` 规范前置单，以及 W2-8 runtime/04 是否随它同步改（建议：是）。

---

## 6. 第一批拍板结论（2026-11-27，用户确认）

**2026-11-27 用户裁定：** §5 所列可快速解决的事项全部按建议（含核查细化）拍板，统一纳入 `S2.4-0` 规范前置单落地：

| # | 事项 | 拍板结论 |
| :-: | :--- | :--- |
| **1** | **W2-1：v0.2 域结束触发点** | 单线程 v0.2 下，`main` 正常返回与错误返回（`! E`）走正常域结束（第 1 步退化为主帧 LIFO 析构），顶层未捕获的可恢复级故障按 [next/03 §12](../../design/specs/reference/13_gc_and_managed_heap.md) 转入同一域的故障拆除；`jrt` 每个 `test` 用例各自独立创建并销毁一个 `JnGcHeapDomain`。 |
| **2** | **W2-2：`KA` 零计数与静态消除延后** | 严格对齐实施计划护栏 G2：v0.2 一律执行 `KA` retain/release 与 `KB` 访问登记（不做 `E-2` / `E-3` 静态消除，随静态消除推后至 v0.3）；在 [next/03 §2.2](../../design/specs/reference/13_gc_and_managed_heap.md) 第 3 条加注说明 `REFCOUNT_OVERFLOW` 边界差 1 次 `rc++` 的可观察差异。 |
| **3** | **W2-3：M-K3-06 可空窄化确认** | 确认经 `gc` 路径的可空窄化登记 `KB` 为已定规则，删除 [core/05 §7](../../design/specs/reference/07_storage_classes.md) 第 16 行的“候选”字样。 |
| **4** | **W2-4：影子帧两条待定回填** | 放进 `S2.4-0` 一次收口：① [next/03](../../design/specs/reference/13_gc_and_managed_heap.md) 附录 B 第 5 条（死槽置 `NULL` 边界）定 L0 语义下界为“`Moved` 死槽与离开词法生命期的槽位不晚于其后首个分配安全点置 `NULL`”；② 附录 B 第 6 条（借用形参免登记影子槽）写明属可选优化，v0.2（`S2.6` 首版）一律进本帧影子槽、不做豁免，消除 `jrt` 独立审计判漏根 / 悬根的歧义。 |
| **5** | **立 `S2.4-0` 规范前置单 + 同步滞后文本** | 在 `S2.4` 前单立纯规范与真值源前置单 **`S2.4-0`**（只改规范与真值源、不放开 `E0109` 门禁，四个 `*-check` 零漂移）。`W2-6`（[P-04](../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) 落卷）、`W2-8`～`W2-11` 与 §3.4（附录 B 页首注明实测档条目 v0.2 不依赖）一并随 `S2.4-0` 处理；其中 **`W2-8` [runtime/04](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) 同步修订**，除统一 `tracing → cyclic`、`strong_rc → rc`、`W_RT_GC_CYCLE → GC_CYCLE_LEAK_DETECTED` 外，一并修正其 §1 / §2 将 `KA` 与 `KB` 职责写反的错误（统一对齐 [core/05 §7](../../design/specs/reference/07_storage_classes.md) 的“`KA` 保活、`KB` 访问登记”）。 |

---

## 7. 补充排雷与待重点讨论事项（2026-11-27，`agy-design` 交叉核查）

结合 Wave 0～Wave 1 最新落地的规则（`P-07 B.6`、`P-28`、`P-33`、`P-35`、`D242`、`D245`）横向核查规范卷、内建真值源、台账与编译器源码后，另有 **6 组跨卷冲突、规范空白与工程切分问题（`W2-12`～`W2-17`）** 须在起草 `S2.4-0` / `S2.4` 交接单前重点讨论拍板。

### 7.1 核心语言语义议题（`W2-12`～`W2-14`）

#### `W2-12`：`gc T` 的“共享内部可变” vs `core/02` 根绑定写权限继承规则

- **冲突现场**：
  1. [next/03 §2.2](../../design/specs/reference/13_gc_and_managed_heap.md) 与 §8.3 将 `gc T` 定义为**可变共享引用**，且 [next/00 §1.7](../../design/specs/reference/02_type_system.md) 禁止书写 `gc(mut) T`（报 `E0105`）。
  2. 规范与提案中的核心正例均直接经 **`val` 绑定**或**默认只读形参**修改 `gc` 对象内容：例如 [35 号](../../design/specs/tests/35_k0_axiom_examples.md) `A16-P1`（`val root = new gc DomNode ...; root.children.push(own child)`）以及 [P-04 §3.3.3](../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)（只读形参 `c: gc Controller` 写 `c.on_event = ...`、`val n: gc Node` 写 `n.owned = ...`）。
  3. 但 [core/02 §2.5](../../design/specs/reference/08_ownership_and_borrowing.md) 第 3 条（`P-28 Q2` / `D99`）与 §3.5 位置表只规定了 `heap T` 要求根绑定为 `var` / `mut` / `own`（否则报 `E0106`），未列 `gc T` 行；更直接的碰撞在刚随 `D245 Q5` 更新的 [core/02 §3.1](../../design/specs/reference/08_ownership_and_borrowing.md) 第 9 条：前文写 `@tls static` 字段赋值与调 `mut self` 报 `E0106`，末句却写“可变全局状态只经**内部可变的** `shared(mode) T`、**`gc` 对象**或 `FiberLocal` / `ThreadLocal` 槽表达”。
- **讨论选项（对应 `Q1`）**：
  - **方案 A（推荐：跨越 `gc` 共享边即获内部可变权限，由运行期 `KB` 把关）**：`val g: gc T`、默认只读形参 `g: gc T`、`@tls static G: gc T` 及只读容器元素持有的 `gc T`，均允许修改所指托管对象的字段（`g.f = v`）、调用 `mut self` 方法（`g.mut_m()`）与可变解引用（`bar(mut *g)`），动态别名冲突由 `KB` 检出 `RUNTIME_BORROW_VIOLATION`；`var g` / `mut g: gc T` 只约束重指向指针槽位自身（`g = other_gc`）。`S2.4-0` 同步回填 `core/02` §2.5、§3.1 第 9 条（明确 `@tls static` 的 `E0106` 仅拦静态绑定自身及其全所有权子路径，穿过 `gc` 共享边后按 `gc` 规则放行）与 §3.5 位置表。
  - **方案 B（沿用 `heap T` 的根绑定写权限继承）**：要求根绑定为 `var` / `mut` / `own` 才允许经 `gc T` 修改对象内容，`@tls static G: gc T` 完全只读。代价：须推翻并改写 `A16-P1`、`next/03 §5.4`、`P-04 §3.3.3` 示例及 `core/02 §3.1` 第 9 条末句，且函数参数若想改对象内容却不改调用方指针槽位将缺乏 `gc(mut) T` 语法表达。

#### `W2-13`：显式解引用 `*g`（`P-28 §3.6` 遗留落卷）与 `gc dyn` / `gc fn` 借用边界

- **缺口现场**：
  - [core/02 §2.3.1](../../design/specs/reference/08_ownership_and_borrowing.md) 第 2 条明确 `*e` 现行规范范围只含 `heap` 与 `borrow`（“`arena` / `gc` / `raw` 随各自切片复核”）；同时 `D242 Q1`（`core/02 §2.3.1` 第 5 条）已定 `gc` 壳不自动脱壳匹配结构 / 变体模式（直接写 `if g is Pat` 报 `E0345`）。[P-28 §3.6](../../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) 仅有两行非规范方向注记（且残留已废止的“代际写屏障”表述）。
  - [next/01 §2.1](../../design/specs/reference/03_traits_and_generics.md) 已规定具体 `gc T` 禁止擦除为栈借用 `dyn Trait`（报 `E0215`），但未明写已是胖指针的 `gc dyn Trait` 传给 `dyn Trait` 以及 `gc fn(...)` 写 `*f` 借出栈 `fn(...)` 的规则。
- **讨论选项**：
  - **`Q2`（非空 `g: gc T` 及窄化后 `gc? T` 的顶层 `*g` 矩阵）**：
    - **方案 A（推荐：完整对齐 `P-28` 六位置，支持原位整值覆写）**：`S2.4-0` 将 `gc T` 并入 `core/02 §2.3.1` 与 §3.5：① `foo(*g)` / `bar(mut *g)` 合法（织入 `KA + KB`，若被调摘要从该形参流出视图报 `E0215`）；② 受控模式匹配 `match *g` / `if *g is Pat` 合法（`UniqueMove` 载荷产受 `KA + KB` 保护的借用绑定，载荷标 `own` 报 `E0208`）；③ 消费拆盒 `own *g`（含 `for own x in own *g`）报 **`E0208`**，一般右值 `val x: T = *g` 中 `TrivialCopy` 按位复制、`SharedValue` retain、`UniqueMove` 报 **`E0208`**（与经 `gc` 路径移出字段同源）；④ **允许 `*g = rhs` / `*g op= rhs` 原位整值覆写**（保持托管对象地址、`rc` 与弱表项不变，按 `core/02 §3.1` 第 7 条先写后析构 + `KB` 写检查点执行，无写屏障）。
    - **方案 B**：①～③ 同 A，但禁止 `*g = rhs` 原位整值覆写（报 `E0345` 或 `E0208`，只允许逐字段改写或重绑指针）。
  - **`Q3`（`gc dyn Trait` 与 `gc fn(...)` 的栈借用转换边界）**：
    - **方案 A（推荐：统一禁止跨 `gc` 产出栈视图载体）**：`gc dyn Trait` 进入栈 `dyn Trait` / `mut dyn Trait` 同 `gc T` 一律报 **`E0215`**（`*d` 同 `heap dyn` 报 `E0345`）；`gc fn(...)` 直接调用写 `f(args)`，对其写 `*f` 试图借出栈闭包视图 `fn(...)` 报 **`E0215`**（避免栈 `fn` 视图的 `Origin` 无法静态锚定多别名 `gc` 宿主；高阶传参可收 `gc fn` 或显式包一层 `fn[f](x) => f(x)`）。
    - **方案 B**：`gc dyn` 同 A，但允许在实参位写 `call(*f)`（`f: gc fn`）向 `fn(...)` 形参临时借出（同 `heap fn`，调用期由 `KA` 保活，存入局部绑定仍由 `E0205` 拦截）。

#### `W2-14`：`W2-5` 与 `W2-7` 展开后的 3 项具体语义冲突与遮蔽边界

`W2-5`（内建真值源登记）与 `W2-7`（`gc` 接收者方法解析）背后有 3 处必须先敲定的规则：

1. **`gc` 族与 `gc(weak)` 的 `Eq` / `Hash`（对应 `Q4`）**：
   - **跨卷冲突**：现行 [next/01 §1.2](../../design/specs/reference/03_traits_and_generics.md) 第 99 行仍将 `gc T` 列在**“严禁自动合成 `Eq`、`Ord` 或 `Hash`”**中（并注“`gc dyn` 随 `S2.4` 另行处理”）；而 2026-11-17 用户在 [P-07 附录 B.6](../../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 已确认总原则：**`gc T`（非移动回收，身份稳定）按指针身份满足 `Eq + Hash`**；同处第 100 行与 `P-07 B.6` 均将 **`gc(weak) T` 是否开放 `Eq`** 留至 `S2.4` 再定。
   - **选项**：
     - 强引用侧（推荐确认）：按 `P-07 B.6` 改写 `next/01 §1.2`——`gc T`（及对应 `gc? T`）、`gc dyn Trait`、`gc fn(...)` 统一按底层托管对象指针身份满足 **`Eq + Hash`**（禁 `Ord`；与值类型 `T` 混写 `==` / `!=` 报 `E0345`，提示写 `*a == *b`）。
     - 弱引用 `gc(weak) T` 侧二选一：
       - **子方案 A1（不开放 `Eq`，推荐）**：维持 `next/01 §1.2` 现文 `gc(weak) T` **不实现 `Eq` / `Ord` / `Hash`**——需判等时写 `w1.upgrade() == w2.upgrade()`（经强指针身份判等），优点是不再往 `Eq` 数学契约里增加第三类“失效后变相等”的单调跳变受控例外，也不与外层 `gc(weak)? T` 的 `null` 语义纠缠；
       - **子方案 A2（开放 C15 规范化 `Eq`）**：对齐弱柄 `handle T` 与 `arena T`，`gc(weak) T` 满足 C15 规范化 `Eq`（已死弱引用互判相等，禁 `Hash` / `Ord`），并并入 `next/01 §1.2` 单调跳变例外。
2. **`gc(weak)` 的可空模型与内建声明约束（对应 `Q5`）**：
   - 弱柄 `handle T` 与 `arena T` 采用“内建 `null`，外加 `?` 报 `E0301` / `E0331`”；而 [next/03 §5.1](../../design/specs/reference/13_gc_and_managed_heap.md)、§5.4 与 `A16-P1` 采用 **`gc(weak) T` 本身非空（仅 `.weak()` 产出），可空写 `gc(weak)? T`**（8B 空位优化）。
   - **方案 A（推荐：维持 `next/03` 与 `A16-P1` 现稿）**：`gc(weak) T` 非空（不可赋 `null`、不可 `== null`，探活走 `w.is_alive()` / `w.upgrade()`），`gc(weak)? T` 为标准可空类型 `U?`（支持 `== null` / `is null` / `is some(w)`，不受 `G-40` 内建可空限制；在 [core/01 §6](../../design/specs/reference/02_type_system.md) 第 5 条、[next/00 §1.7.1](../../design/specs/reference/02_type_system.md) 与 [bounds.ts](../../../compiler/src/verify/decl_check/bounds.ts) 外层 `?` 白名单中明文包含 `gc(weak)? T`）。[domains.jni](../../../library/builtin/domains.jni) 中 `GcRef<T>` 参照 [scalars.jni](../../../library/builtin/scalars.jni) `HeapBox<T>` 声明以兼容 `gc dyn` / `gc fn`；`gc(weak) dyn` / `gc(weak) fn` 按组合矩阵（台账 `D126`）报 **`E0304`**（泛型别名展开报 `E0305`）。
   - **方案 B（改为同 `handle T` 内建 `null`）**：`gc(weak) T` 内建 `null`、`gc(weak)? T` 报冗余可空错误，须改写 `next/03` 全卷与 `A16-P1`。
3. **`W2-7` 方法遮蔽优先级、`own self` 诊断码与下标脱壳（对应 `Q6`）**：
   - `gc T` 同时具备内建方法（`weak`、`clone` 及 `eq` / `hash`）与对内层 `T` 方法的无 `@safe` 自动脱壳（注意：`g.clone()` 返回 `gc T` 仅递增 `rc`，`(*g).clone()` 才深拷贝内层 `T`）。
   - **推荐规则**：① 对齐 `P-35`（`core/02 §2.3`），`g.m(...)` **优先匹配 `gc T` 内建方法闭集**，未命中时脱壳一层解析 `T` 的 `self` / `mut self` 方法，同名冲突报 `E0345` / `E0346` 时附 `(*g).m(...)` 改写提示；② 经 `g: gc T` 调用 `T` 的 **`own self` 消费方法**报 **`E0211`**（对齐 [next/01 §2.2](../../design/specs/reference/03_traits_and_generics.md) 第 359 行“`gc dyn` 上调用 `own self` 报 `E0211`”及 guard 规则；或改报 `E0208`，需统一一码）；③ 下标 `g[i]` / `g[i] = v`（[check.ts](../../../compiler/src/verify/decl_check/check.ts) 现仅脱 `heap`）同 `heap` 自动穿透一层并织入 `KA + KB`。

---

### 7.2 编译器防线、开放台账与切片切分议题（`W2-15`～`W2-17`）

#### `W2-15`：`E0208` / `E0213` / `E0215` 零实现现状与 `for x in gc_obj.items` 脱糖（`next/03 §8.4`）排期

- **核查事实**：`compiler/src/verify/` 中 `E0208`、`E0213`、`E0215` 目前均为 **0 行实现**（§2.2 所提语料均为 `mode: gap`）。其中 `E0215` 包含三处检查点（直接取视图、擦除进栈 `dyn`、[core/03 §3.7](../../design/specs/reference/09_views_and_origin.md) 同步调用 `Place(p) -> d` 调用点变体）。一旦 `S2.4` 实装 `E0215` 封死切片视图，若没有 [next/03 §8.4](../../design/specs/reference/13_gc_and_managed_heap.md) 的免视图槽位索引 `for` 脱糖，`for child in gc_obj.items` 将无法遍历。
- **讨论选项（对应 `Q7`）**：
  - **方案 A（推荐）**：`E0208`、`E0213`、`E0215`（全部三处）在 `S2.4` 放开门禁时同批完整落地；`next/03 §8.4` 槽位索引 `for` 脱糖在 `S2.4` 先落地 `TrivialCopy` / `SharedValue`（含 `gc U`）复制型元素遍历，在 `S2.5` 随 `KB` 补齐 `UniqueMove` 元素遍历的每轮 `KB` 读访问登记。
  - **方案 B**：`E0208`、`E0213`、`E0215` 放 `S2.4`，整条 `next/03 §8.4` `for` 脱糖统一放 `S2.5`（`S2.4` 语料先用 `while` 下标遍历）。

#### `W2-16`：开放台账 `D127` / `D232`（泛型体实例化复查）与 `D289` / `D291`（闭包调用）排期

- **碰撞现场**：
  1. [next/03 §11](../../design/specs/reference/13_gc_and_managed_heap.md) 第 3 条（定义了 `drop` 钩子的泛型类型实例化后含 `gc` 报 `E0213`）、`E0335`（`TreeOnly` 进 `gc` 对象）、`E0305`（泛型嵌套引用构造器）在函数体局部类型上的拦截，直接依赖开放 Major 台账 [**`D127`** / **`D232`**](../../ledger/compiler.md)（泛型实例化后不复查函数体内类型；[防坑指南](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md) §4 坑 5 原标“必须在 `S2.4` 前关闭”）。
  2. `S2.4` 落地 `P-04` 第 1 步需覆盖 `new gc fn[c]` 捕获边与 `gc dyn` 擦除边，而 `P-04` 头号示例 `Controller { pub on_event: gc? fn() -> void }` 在 `jrt` 调用字段闭包时直接撞上台账 [**`D289`**](../../ledger/compiler.md)（结构体字段上的闭包调用在 `jrt` 报未定义方法，另有同类 `D291`）。
- **讨论选项（对应 `Q8`）**：
  - **方案 A（推荐：前置一张轻量编译器清障单）**：在 `S2.4` 开工前（可与纯文档单 `S2.4-0` 在 Wave 1 出口后紧接或并行准备）单立一张清障单收掉 **`D127` + `D232` + `D289` + `D291`**；`S2.4` 本体专注 `gc` 静态规则、`gc_policy` 与 `jrt` 托管堆（含 `gc fn` / `gc dyn` 运行期及向下转型 retain）。
  - **方案 B**：不单立清障单，将 `D127` / `D232` 与 `D289` 并入 `S2.4` 同批处理（单张任务触点较重）。

#### `W2-17`：单体拆分护栏、`S2.5` 变异探针拆分与 `S2.7` `A13-R` 精确范围

- **核查要点与建议（对应 `Q9`）**：
  1. **新域独立成模块**：当前 `ownership_checker.ts` 已超 4,550 行、`gen.ts` 超 4,000 行，`S2.4` 第 0 步须照 `S2.3` 范式拆出独立的 `compiler/src/verify/gc/` 与 `compiler/runtime/gc_rt.ts`，禁止直接往大单体堆叠逻辑；
  2. **`S2.5` 撤回变异按 `KA` / `KB` 拆开**：[实施计划](../next_full_implementation_plan.md) 笼统写“撤回守卫即稳定触发 UAF”，交接单应拆为两条独立变异——撤回 `KA`（保活计数）触发 **UAF（读到 `DEAD` 对象）**，撤回 `KB`（访问独占）漏报 **`RUNTIME_BORROW_VIOLATION`** 并击穿可空窄化 / 容器借用；
  3. **`S2.7` 的 `A13-R` 精确锁定 `M5` 8 条**：核对 [35 号](../../design/specs/tests/35_k0_axiom_examples.md) `A13-R1`～`R13`，其中 `R1, R4, R8, R12, R13` 归 `M6`（依赖纤程、`FiberLocal` 或 `jrt` 尚未实现的 `@tls static` `D274`），`S2.7` 应精确锁定归属 `M5` 的 **8 条同步第 2–7 步场景（`A13-R2, R3, R5, R6, R7, R9, R10, R11`）**，以 `jrt` 故障注入单测承载（`S2.4-0` 修订实施计划 S2.7 行时一并写准）。

---

### 7.3 待讨论决策汇总表（`Q1`～`Q9`）

| 编号 | 议题 | 推荐方案 | 备选方案 | 落点切片 |
| :-: | :--- | :--- | :--- | :-: |
| **Q1** | `gc T` 内部可变性边界（`W2-12`） | **A**：跨越 `gc` 边即具内部写权限（`val` / 默认形参 / `@tls static` 可改对象内容，由运行期 `KB` 把关；`var`/`mut` 只管重指向指针本身），回填 `core/02` | **B**：同 `heap T` 要求根绑定 `var`/`mut`，改写 `A16-P1` 与 `P-04` 示例 | `S2.4-0` / `S2.4` |
| **Q2** | 顶层显式解引用 `*g` 矩阵（`W2-13`） | **A**：开放 `foo(*g)` / `bar(mut *g)` / `match *g`、`own *g` 报 `E0208`，并**允许 `*g = rhs` 原位整值覆写**（先写后析构 + `KB` 检查，保地址与 `rc`） | **B**：同 A 但禁止 `*g = rhs` 原位整值覆写 | `S2.4-0` / `S2.4` / `S2.5` |
| **Q3** | `gc dyn` / `gc fn` 借出栈视图边界（`W2-13`） | **A**：`gc dyn → dyn` 与 `*gc_fn → fn` 统一报 `E0215`（禁跨 `gc` 产出栈视图载体；`*gc_dyn` 报 `E0345`） | **B**：`gc dyn` 报 `E0215`，但允许实参位 `call(*gc_fn)` 临时借出（`KA` 保活） | `S2.4-0` / `S2.4` |
| **Q4** | `gc` 族与 `gc(weak)` 的 `Eq` / `Hash`（`W2-14`） | **强 `gc`**：按 `P-07 B.6` 开放 `gc T` / `gc dyn` / `gc fn` 指针身份 `Eq + Hash`；**`gc(weak) T`**：**A1（推荐）** 不开放 `Eq`（判等经 `upgrade()`），免增单调跳变例外 | **`gc(weak) T` 取 A2**：对齐 `handle T` 开放 C15 规范化 `Eq`（禁 `Hash`） | `S2.4-0` / `S2.4` |
| **Q5** | `gc(weak)` 可空模型与构造约束（`W2-14`） | **A**：维持 `gc(weak) T` 非空 + `gc(weak)? T` 标准可空 `U?`；`GcRef<T>` 兼容 `dyn`/`fn`，`gc(weak) dyn/fn` 报 `E0304` | **B**：改 `gc(weak) T` 为内建 `null`、禁 `gc(weak)? T`，改写 `next/03` 与 `A16-P1` | `S2.4-0` / `S2.4` |
| **Q6** | `g.m()` 遮蔽优先级、`own self` 码与下标（`W2-14`） | **A**：内建闭集优先（冲突提示 `(*g).m()`）；`g` 调 `own self` 统一报 `E0211`（对齐 `gc dyn`）；下标 `g[i]` 同 `heap` 穿透一层 | `g` 调 `own self` 改报 `E0208`（则须同步评估 `gc dyn` 是否改码） | `S2.4-0` / `S2.4` |
| **Q7** | `next/03 §8.4` `for` 槽位索引脱糖归属（`W2-15`） | **A**：`S2.4` 先落地复制型元素（含 `gc U`）遍历，`S2.5` 补 `UniqueMove` 元素的 `KB` 读登记 | **B**：整条 `§8.4` 脱糖统一放 `S2.5` | `S2.4` / `S2.5` |
| **Q8** | `D127` / `D232` 与 `D289` / `D291` 排期（`W2-16`） | **A**：`S2.4` 前单立轻量编译器清障单关闭四项，与 `S2.4` 主逻辑解耦 | **B**：全部并入 `S2.4` | `S2.4` 前 |
| **Q9** | 模块拆分、`S2.5` 变异拆分与 `A13-R` 范围（`W2-17`） | **确认三项工程护栏**：`S2.4` 拆出 `verify/gc/` + `gc_rt.ts`；`S2.5` 分别验证 `KA`→UAF 与 `KB`→漏报冲突；`S2.7` 锁定 `A13-R` 的 `M5` 8 条 | — | `S2.4`～`S2.7` |

---

## 8. `claude-code` 复核 §7（2026-11-27）

逐条回到规范、提案、台账与源码核对 `agy-design` 的引用与实测说法：

| # | 核对结果 | 依据 |
| :-: | :-- | :-- |
| W2-12 | **属实** | next/00 §1.7（第 158 行，`gc(mut) T` 报 `E0105`）；35 号 `A16-P1` 经 `val root` 调 `root.children.push(…)`；P-04 §3.3.3 `c.on_event = …`、`val n: gc Node` 后 `n.owned = own h`；core/02 §2.5 第 3 条与 §3.5 只给 `heap` 写权限行，无 `gc` 行；§3.1 第 9 条末句写“可变全局状态只经内部可变的 … `gc` 对象” |
| W2-13 | **属实** | core/02 §2.3.1 第 2 条“`arena` / `gc` / `raw` 随各自切片复核”、第 5 条 `gc` 壳不自动脱壳；P-28 §3.6（第 304 行）仍有“写屏障”残留；next/01 §2.1 第 295 行 `gc T` 禁擦除为栈 `dyn`（`E0215`），`gc dyn` / `gc fn` 借出栈载体未写 |
| W2-14 | **属实** | next/01 §1.2 把 `gc T` 列在“严禁自动合成 `Eq` / `Ord` / `Hash`”里并注“`gc dyn` 随 `S2.4` 另行处理”；P-07 附录 B.6 用户 2026-11-17 确认的评估写“身份稳定的 … `gc T` 满足 `Eq` + `Hash`；`gc(weak) T` 随 `S2.4` 再定”——两卷确有冲突；next/01 第 359 行 `gc dyn` 调 `own self` 报 `E0211` |
| W2-15 | **属实，需更正本文 §2.2 的表述** | `E0213`、`E0215` 在 `compiler/src/verify` 中零引用；`E0208` 只在 `ownership_checker.ts` 第 3186 行的注释里出现（“未放开前按 gated 免报”），没有检查实现。四条相关语料 `E0208-N1`、`E0213-N1`、`E0215-N1` / `P1` 均为 `mode: gap`。**更正：** 本文 §2.2 把这三码列在“已有的编译器部件”下不准确，应读作“只有 `gap` 语料，检查器未实现” |
| W2-16 | **属实** | `D127`（🔴 Major，部分关闭）、`D232`（🔴 Major，开放）；[防坑指南](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 第 6 行写“必须在 `S2.3 Arena` 与 `S2.4 GC` 放开前关闭”——`S2.3` 已放开而未关闭，`S2.4` 不宜再越过；`D289` 正是 P-04 头号示例 `c.on_event` 字段闭包调用会撞上的 `jrt` 缺陷 |
| W2-17 | **属实** | `ownership_checker.ts` 4,564 行、`gen.ts` 4,680 行；35 号 `A13-R1` / `R4` / `R8` / `R12` / `R13` 归 `M6`，其余 8 条（`R2`、`R3`、`R5`、`R6`、`R7`、`R9`、`R10`、`R11`）归 `M5`；runtime/04 第 17、36、38 行确把 `KA` 写成“访问锁”、`KB` 写成“借用保活”，与 core/05 相反 |

**对 §6 的说明：** §6 记为“2026-11-27 用户确认”，其中 W2-1、W2-4 的结论比 §5 的建议多出了具体条文（W2-1 补了错误返回与顶层未捕获故障的走向；W2-4 ① 定了“不晚于其后首个分配安全点置 `NULL`”、② 定了“v0.2 一律进本帧影子槽、不做豁免”）。这些细化需用户确认属实后再作为 `S2.4-0` 的拍板依据。

- **2026-11-27 用户确认：** §6 全部（含上述细化）是用户本人确认的结论，作为 `S2.4-0` 的拍板依据。

---

## 9. 补充尾项（`W2-18`～`W2-19`）与第二批拍板结论（2026-11-27，用户拍板收口）

### 9.1 最后两项补充核查（`agy-design`，2026-11-27）

1. **`W2-18`（对应 `Q10`）：`new gc fn[...]` 捕获写法与 `new heap fn` 对齐**
   - **冲突现场**：现行编译器（[check.ts](../../../compiler/src/verify/decl_check/check.ts) `E0205`）对 `new heap fn` 强制要求捕获项只许写 `[own x]` 或 `[copy x]`（裸写 `[s]` 即使 `s: String` 也按栈借用捕获报 `E0205`）；而 [next/00 §6.3](../../design/specs/reference/01_declarations_expressions_and_control_flow.md) 写了 `new gc fn[copy k, h]`、[next/01 §4.3](../../design/specs/reference/03_traits_and_generics.md) 写了“只收零捕获、`copy`、`gc` 引用捕获”、[P-04 §3.3.3](../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md) 示例写了裸 `new gc fn[c]()`，且漏列 `[own v]`。
   - **另核实**：`next/00 §6.3` 第 447 行已明文规定“`gc fn(A) -> B` 保持托管类型传递，禁止脱壳擦除为栈接口”，直接印证 `Q3` 方案 A。
2. **`W2-19`（对应 `Q11`）：`new <非 heap 头> own p`（`p: heap T`）旧“隐式消费式解壳”与 `P-28` / `P-33` 对齐**
   - **冲突现场**：[core/02 §2.2.1](../../design/specs/reference/08_ownership_and_borrowing.md) 第 3 条（写于 `P-28` `*p` 诞生前）规定 `new gc own p` / `new handle own p`（`p: heap T`）隐式剥离一层 `heap`；而现行编译器（[synth.ts](../../../compiler/src/verify/decl_check/synth.ts)、[check.ts](../../../compiler/src/verify/decl_check/check.ts)）在 `S2.2`（Handle）与 `S2.3`（Arena）中均未做隐式剥壳，直接由 `P-33` 报 `E0515`（`heap T` 不满足 `Boxable`），显式跨壳移入统一写 `new <域头> own *p`。

---

### 9.2 第二批全部拍板结论（`Q1`～`Q11`，2026-11-27 用户确认，排雷正式收口）

**2026-11-27 用户裁定：** `Q5` 改取**方案 B（对齐 `handle T` 内建 `null`）** 并配专用冗余可空码，`Q4` 中 `gc(weak) T` 联动取 **A2（开放 C15 规范化 `Eq`）**，其余 `Q1`～`Q3`、`Q6`～`Q11` 全部按推荐方案拍板：

| 编号 | 事项 | 最终拍板结论 | 落地切片 |
| :-: | :--- | :--- | :-: |
| **Q1** | `gc T` 内部可变性边界（`W2-12`） | **取 A**：跨越 `gc` 共享边即具内部写权限——`val g: gc T`、默认形参 `g: gc T`、`@tls static G: gc T` 及只读容器元素均可写对象字段、调 `mut self`、传 `bar(mut *g)`，动态别名冲突由运行期 `KB` 检出 `RUNTIME_BORROW_VIOLATION`；`var g` / `mut g: gc T` 只约束重指向指针槽位自身（`g = other`）。`S2.4-0` 回填 [core/02](../../design/specs/reference/08_ownership_and_borrowing.md) §2.5、§3.1 第 9 条、§3.5。 | `S2.4-0` / `S2.4` |
| **Q2** | 顶层显式解引用 `*g` 矩阵（`W2-13`） | **取 A**：非空 `g: gc T`（及窄化后 `gc? T`）正式并入 `core/02 §2.3.1` / `§3.5`：① `foo(*g)` / `bar(mut *g)` 合法（织入 `KA + KB`，若被调摘要流出视图报 `E0215`）；② `match *g` / `if *g is Pat` 合法（借用绑定持 `KA + KB`，载荷标 `own` 报 `E0208`）；③ `own *g`（含 `for own x in own *g`）与一般右值读取 `UniqueMove` 统一报 **`E0208`**（`TrivialCopy` 按位复制、`SharedValue` retain）；④ **允许 `*g = rhs` / `*g op= rhs` 原位整值覆写**（保对象地址、`rc` 与弱表项，走先写后析构 + `KB` 写检查点，无写屏障）。 | `S2.4-0` / `S2.4` / `S2.5` |
| **Q3** | `gc dyn` / `gc fn` 栈借用边界（`W2-13`） | **取 A**（与 `next/00 §6.3` 一致）：禁止跨 `gc` 产出栈视图载体——`gc dyn → dyn / mut dyn` 与 `*gc_fn → fn` 统一报 **`E0215`**；`*gc_dyn` 同 `heap dyn` 报 `E0345`。 | `S2.4-0` / `S2.4` |
| **Q4** | `gc` 族与 `gc(weak)` 的 `Eq` / `Hash`（`W2-14`） | **强 `gc` 取推荐、`gc(weak) T` 联动 `Q5` 取 A2**：① 按 `P-07 B.6` 修订 [next/01 §1.2](../../design/specs/reference/03_traits_and_generics.md)，`gc T`（及 `gc? T`）、`gc dyn Trait`、`gc fn(...)` 按底层托管对象指针身份满足 **`Eq + Hash`**（禁 `Ord`；与值 `T` 混写 `==`/`!=` 报 `E0345` 提示 `*a == *b`）；② **`gc(weak) T` 对齐 `handle T` / `arena` 族开放 C15 规范化 `Eq`**（未绑定 `null` 与已失效弱引用互判相等，禁 `Hash` / `Ord`，并入 `next/01 §1.2` 单调跳变受控例外）。 | `S2.4-0` / `S2.4` |
| **Q5** | `gc(weak)` 可空模型与构造约束（`W2-14`） | **取 B（与 `handle T` 一致）+ 专用冗余可空码**：① **`gc(weak) T` 内建 `null`（`entry_idx = u32::MAX`）**，满足 `Default`（默认 `null`），`w == null` / `w != null` 按 C15 规范化判空（不窄化，`w is null` 模式按 `G-40` 报 `E0345`），`w.upgrade() -> gc? T` 与 `w.is_alive() -> bool` 直接在 `gc(weak) T` 上调用；② **禁止外层可空 `gc(weak)? T`**：在 [next/08 §2](../../design/specs/reference/15_diagnostics_registry.md) 分配专用冗余可空码 **`E_REDUNDANT_GC_WEAK_NULLABLE`**（对齐 `E0301` / `E0331`，源码与单目标别名展开报该码，无约束泛型代入后报 `E0305`）；`S2.4-0` 同步改写 `next/03 §5`（关闭附录 B 第 9 条）、`35 号 A16-P1`、`P-04 §3.3` 示例与 `next/00 §1.7`；③ [domains.jni](../../../library/builtin/domains.jni) 中 `GcRef<T>` 对齐 `HeapBox<T>` 兼容 `dyn`/`fn`，`gc(weak) dyn` / `gc(weak) fn` 按组合矩阵报 **`E0304`**（泛型别名展开报 `E0305`）。 | `S2.4-0` / `S2.4` |
| **Q6** | `g.m()` 遮蔽优先级、`own self` 码与下标（`W2-14`） | **取 A**：`g.m(...)` 优先命中 `gc T` 内建闭集（`weak`、`clone`、`eq`、`hash`；`g.clone()` 返回 `gc T` 仅 `retain`，`(*g).clone()` 深拷贝内层 `T`），未命中时脱壳一层解析 `T` 的 `self` / `mut self` 方法，同名冲突报 `E0345` / `E0346` 时附 `(*g).m(...)` 提示；调 `own self` 统一报 **`E0211`**；下标 `g[i]` / `g[i] = v` 同 `heap` 穿透一层并织入 `KA + KB`。 | `S2.4-0` / `S2.4` |
| **Q7** | `next/03 §8.4` `for` 槽位索引脱糖归属（`W2-15`） | **取 A**：`E0208`、`E0213`、`E0215`（全部三处检查点）随 `S2.4` 落地；`§8.4` 槽位索引 `for` 脱糖在 `S2.4` 先落地 `TrivialCopy` / `SharedValue`（含 `gc U`）复制型元素遍历，`S2.5` 补齐 `UniqueMove` 元素遍历的每轮 `KB` 读访问登记。 | `S2.4` / `S2.5` |
| **Q8** | `D127` / `D232` 与 `D289` / `D291` 排期（`W2-16`） | **取 A**：在 `S2.4` 开工前单立一张轻量编译器清障单关闭 **`D127` + `D232` + `D289` + `D291`**，与 `S2.4` 主逻辑解耦；`S2.4` 完整支持 `gc fn` / `gc dyn`（含向下转型 retain）。 | `S2.4` 前 |
| **Q9** | 模块拆分、`S2.5` 变异拆分与 `A13-R` 范围（`W2-17`） | **确认三项工程护栏**：① `S2.4` 第 0 步拆出 `compiler/src/verify/gc/` 与 `compiler/runtime/gc_rt.ts`；② `S2.5` 拆为 `KA`（撤回触发 UAF）与 `KB`（撤回漏报 `RUNTIME_BORROW_VIOLATION`）两条独立变异；③ `S2.7` 精确锁定 `35 号` `A13-R` 归属 `M5` 的 8 条（`R2, R3, R5, R6, R7, R9, R10, R11`）故障注入单测。 | `S2.4`～`S2.7` |
| **Q10** | `new gc fn[...]` 捕获模式（`W2-18`） | **对齐 `new heap fn`**：裸写 `[x]` 一律按栈借用捕获报 `E0205`；`new gc fn` 仅收 **`[copy x]`**（`TrivialCopy ∨ SharedValue`，如 `new gc fn[copy c]()`）与 **`[own v]`**（`¬TreeOnly(v)`，违者 `E0335`，随闭包环境销毁合成析构、体内视同成员禁再次移出）；`S2.4-0` 同步修正 `next/00 §6.3`、`next/01 §4.3` 与 `P-04 §3.3.3` 三处表述 / 示例。 | `S2.4-0` / `S2.4` |
| **Q11** | `new <非 heap 头> own p`（`p: heap T`）解壳规则（`W2-19`） | **废止隐式消费式解壳，统一写显式 `own *p`**：`S2.4-0` 修订 `core/02 §2.2.1` 第 3 条（及关联示例），跨壳移入新域对象统一写 **`new <域头> own *p`**（不写 `*` 按 `Boxable` 报 `E0515` 并提示写 `own *p`），与现行 `handle` / `arena` 编译器行为完全一致。 | `S2.4-0` / `S2.4` |

### 9.3 收口后的 Wave 2 最终执行顺序

```text
Wave 1 出口前后（可并行准备）：
  ├─ S2.4-0 规范与真值源前置单（纯文档 + 真值源，不放开 E0109 门禁，四个 *-check 零漂移）：
  │    落实 §6（W2-1～W2-11）+ §9.2（Q1～Q6、Q10、Q11）全部规范、domains.jni / marker.jni 与 next/08 登记（含 E_REDUNDANT_GC_WEAK_NULLABLE）
  └─ S2.4 前置编译器清障小单（Q8）：
       关闭 D127 + D232（泛型函数体实例化复查）+ D289 + D291（结构体字段闭包调用与返回闭包临时析构）
  ↓
S2.4：放开 gc / gc(weak) / new gc 门禁（拆出 verify/gc/ + runtime/gc_rt.ts，Q9）；
      落地 Q1～Q6/Q10/Q11 静态检查、E0208/E0213/E0215、§8.4 复制元素 for 脱糖（Q7）、gc_policy 三档与强环图 G_S；
      jrt 单线程托管堆域、统一 rc、C15 弱表、gc fn / gc dyn；35 号 A9-N1、A10-N1、A16-P1、A16-N1 转 run
  ↓
S2.5：KA / KB 隐式守卫（v0.2 不做静态消除）+ §8.4 UniqueMove 元素 for 遍历 KB 读登记；
      jrt 守卫栈与侧表；KA→UAF 与 KB→漏报冲突两条独立撤回变异验证（Q9）
  ↓
S2.6：结构设计卡先行 + backend/lower/（gc_roots 影子帧全量进槽 + gc_typeinfo）+ 导入方向常驻守卫 + jrt 四项独立审计零偏差
  ↓
S2.7：后备追踪、两遍清扫、同步域结束第 2～7 步（main 正常/错误返回与故障拆除，W2-1）、rc_only 调试期第 5 步环检出；
      35 号 A13-R 的 M5 8 条故障注入单测全绿（Q9）
```


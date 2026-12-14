# `S2.2-3` 结构设计卡：`jrt` 句柄表与运行期借用

> **状态：** v2，`claude-code` 按第 1 轮评审（附录 A）修订（2026-11-15），**自检通过，待第 2 轮评审**（`claude-acceptance`）。评审通过、用户确认后才能编码。v1 → v2 的对照见附录 B。
> **用户裁定（2026-11-15）：** §10 的 `J1`～`J8` 全部按建议：J1 A、J2 A、J3 A、J4 A、J5 A、**J6 B**、J7 A、J8 A（见附录 D）。正文里写成“取 A / 取 B”两支的地方，按这里的裁定执行。
> **任务：** [`T-20261115-s2-2-3-jrt-design`](../../handoff/T-20261115-s2-2-3-jrt-design.md)
> **所属：** [S2.2 计划](./s2_2_handle_runtime_borrow_plan.md) §3 `S2.2-3`；准出见同卷 §4。
> **规范：** [`next/05`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)（候选卷）、[P-20 v3.1 附录 F](../../design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)、[`core/04` §7](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`next/08` §4](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)。
> **探针：** [`docs/design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_3_jrt_design_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_3_jrt_design_probes)（`p01`～`p08`，只用来记录起点行为，不进语料）。
> **本卷不记录任何用户裁定。** 需要用户定的事一律在 §10 列为待裁定，每项给建议。

---

## 0. 一页结论

1. **运行期状态只在 `jrt` 一处。** 句柄表、guard 计数、`rcheck` 根对象计数都是 `Runtime` 实例的状态；`gen.ts` 只发调用，不维护任何运行期表；检查器的结论（`guardSrc`、`E0202` 锁）不进运行期（§4）。
2. **出口解锁只挂在 `dropValue` 上。** guard 是一种新的值（`GuardV`），自带一个 `Res`。解锁就是这个值的析构动作。`jrt` 现有的全部出口（作用域出口 `exit`、`return` / `?` / `raise` / `break` / `continue` 的 `unwindTo`、语句级临时 `tend`、`drop`、覆写、宿主析构、容器清空）本来就都汇到 `dropValue`，新出口形态只要去糖到这些原语就自动覆盖。“恰好一次”由 `Res` 的既有判定兜底：解两次是 `DOUBLE_DROP`，漏解是 `LEAK`（§2.6）。
3. **`own` 易主不需要新机制。** guard 的身份是这个值本身；谁持有它，由哪个单元处于 `alive ∧ owned` 决定。`move` / `take` 把旧单元置 `moved`，旧单元在出口跳过，新单元析构一次（§2.6.2）。
4. **句柄通道失败返回 `HandleError`，普通对象通道冲突抛可恢复级故障。** 句柄操作“先校验、后改状态”。`rcheck` 根对象的析构、移交、`mut` 改写在一个统一的写入关口 `writeGate` 里查计数（§2.7）。
5. **改动只在后端与运行期。** 不改检查器、规范、生成物。`impact_scan` 预期零差异；`patch_census` 各项按正则计数预期为 0。新增的运行期状态（句柄表、计数、轻微事件）都在 `Runtime` 实例上，§9 逐批列出（§9）。
6. **分三批：** Batch 1 句柄通道；Batch 2 `rcheck` 普通对象通道；Batch 3 销毁期协议、代际退役与故障注入。41 条 `exec: skip` 中 25 条随 Batch 1、2 改成真跑，另有 2 条在起点就已跑通、标注陈旧，直接删除（§8）。

---

## 1. 基准与现状（SOP §4.2 第 1 项）

### 1.1 基准

- **基准 `HEAD`：`15aa486d`**（分支 `S2.2`，worktree `.worktrees/jenny/S2.2`）。下文 `文件:行号` 都在这个提交上实测。
- 路径约定：`gen.ts` = `compiler/src/backend/js/gen.ts`，`run.ts` = `compiler/src/backend/js/run.ts`，`corpus.ts` = `compiler/src/backend/js/corpus.ts`，`jrt.ts` = `compiler/runtime/jrt.ts`。

### 1.2 规范摘录（逐字）

| 编号 | 出处 | 摘录 |
| :- | :--- | :--- |
| S-1 | `next/05` §2.1 表项 | “`ptr` \| 指向单独分配的对象”；“`gen: u32` \| 代际号”；“`type_id: u32` \| 载荷类型序号（链接期常量，唯一性见 §2.1.1）”；“`borrow` \| 读写借用计数：正数 = 读者数，`-1` = 写者，`0` = 无借用” |
| S-2 | `next/05` §2.1 | “**表项状态**（P-20）：`Free`（freelist 上）→ `Live`（有主柄）→ `Deferred`（主柄已析构、存活 guard 未归还，§2.2）→ 释放后回到 `Free`” |
| S-3 | `next/05` §2.1 | “**地址稳定**：对象单独分配、从不移动，活 guard 与析构中的 `self` 指向对象本身；表可以扩容搬移——guard 解锁时经 `idx` 重新定位表项，不缓存表项地址” |
| S-4 | `next/05` §2.2 第 2 条 | “**有存活 guard（`borrow != 0`，2026-11-02 用户裁定）**：1. `gen++`：所有句柄此后得 `Invalid`，不会再产生新 guard；2. 记录**轻微级**诊断事件 **`HANDLE_DESTROY_WITH_LIVE_GUARD`** ……；3. 表项进入 **`Deferred`** 状态：对象保留，表项不入 freelist；4. 已有 guard 继续有效，读写的是完好的对象” |
| S-5 | `next/05` §2.2 第 3、4 条 | “**最后一个 guard 归还**（计数归零）：在该归还点同步执行合成析构、释放对象、归还表项。**每个对象恰好析构一次**”；“**严格模式**：core/04 §7 的‘可选严格模式’按可恢复级处理，供 CI 把这类错误拦下来” |
| S-6 | `next/05` §2.2 末段 | “**代际号饱和即退役** ……：表项的 `gen` 到上限后不再进 freelist、永不复用，陈旧句柄永远不会解析到另一个对象” |
| S-7 | `next/05` §1.2 第 1、4、7 条 | “**观测规范化**：观测原语发现 gen 或类型失配时，将当前弱柄规范化为 null（`idx = u32::MAX`），本次及后续观测均按 null 处理”；“**逐槽位规范化**：写回只作用于当前被观测的弱柄槽位或编译器物化的临时槽位”；“**语义不依赖写回时机**：无论从值传递副本、只读绑定还是临时值观测，合法程序的返回结果与诊断都必须一致” |
| S-8 | `next/05` §2.3 | “**空弱柄、gen 失配或 `type_id` 失配** → `HandleError.Invalid`”；“**借用冲突**（读借用遇写者；写借用遇任何非零计数）→ `HandleError.Borrowed`”；“失败时不加计数、不产生 guard” |
| S-9 | `next/05` §2.3 错误面 | “主柄存活且域未封闭时，`owner.get()` / `get_mut()` 不会得到 `Invalid`，只可能得到 `Borrowed`” |
| S-10 | `next/05` §3.1 第 1 条 | “计数物理为 32 位，写者哨兵占用全 1 编码（即 `u32::MAX`），最大读者数为 `u32::MAX - 1`；取读借用时先判借用冲突（遇写者得 `Borrowed`），再判溢出——读者数已达上限再递增为可恢复级故障（`BORROW_COUNT_OVERFLOW`，core/04 §7），不回绕” |
| S-11 | `next/05` §3.1 第 3 条 | “guard 存活（含逃逸后）期间，被借根对象经析构、`own` 移交或 `mut` 改写与之冲突（§7）。`rcheck` 只产生读借用 …… 围栏内取 guard 本身不会失败” |
| S-12 | `next/05` §4.2 | “guard 是普通 `NeedsDrop`/`UniqueMove` 绑定，σ 五态 …… **全够用，零扩展**；解锁挂在其合成析构上，与自定义 `drop` 类型同一条织入通道（core/02 §3.2）” |
| S-13 | `next/05` §4.2 | “**出口完备性**（04 推演 §2.6）：`return`、`?` 提前传播、`??`、`break`/`continue`/`raise`、分支汇合——**全部词法块出口由 core/04 §4 明文承接的 LIFO 级联析构解锁**，恰好一次” |
| S-14 | `next/05` §4.2 | “**无双解**：`own g` 移交净零（core/02 §2.2 易主公理），旧主 Moved 出口跳过、新主析构一次”；“**故障路径**（2026-10-26）：开发配置下进程终止，无需解锁” |
| S-15 | `next/05` §5.2 | “`rcheck` 产出的普通对象 guard（以及任何装着它的值 ……）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数 ……、被围栏外存活的闭包捕获，报 **`E0227_RCHECK_GUARD_ESCAPES_FENCE`**，`@safe` 不豁免——普通对象的计数槽是函数内的编译期槽位（§7）” |
| S-16 | `next/05` §6 条件 4、5 | “**锁粒度 = 根对象**——借字段锁整对象”；“**层间相干性** ……——静态知识存在处不许 fallback …… 该条件同时是免误报条件（§3.2）” |
| S-17 | `next/05` §7 | “**栈绑定** \| **编译期槽位**：函数内部分配决策加隐式计数槽，无跨模块可见性”；“检查义务只落在可能被运行期借用的对象上：**各模块编译产物记录本模块对哪些类型执行运行期借用**（推导诊断事实，core/04 §5.1），跨模块汇总得到‘运行期借用类型集’；集合外类型的析构、移交、`mut` 改写不做检查，不收全民税” |
| S-18 | `next/05` §2.2.1 第 1～6 条 | “此后 `new handle` 为致命级故障（`HANDLE_POOL_DESTROYING`）”；“进入时所有占用表项（含 `Live` 与 `Deferred` ……）构成工作集，按**表项序号升序**逐项处理”；“**进入 `Destroying` 后 guard 归还只减计数，不触发析构**”；“工作集清空后表进入 `Drained`，此后一切句柄操作 …… 安全返回结果” |
| S-19 | `core/04` §7.2 表 | “**轻微** \| 只损失资源 …… 或使资源释放延后 …… \| 记录诊断事件，继续执行；可选严格模式按可恢复处理” |
| S-20 | `core/04` §5.1 | “‘运行期借用类型集’（本模块对哪些类型执行 `rcheck` 运行期借用，跨模块汇总后决定哪些类型的析构、移交、`mut` 改写需要运行期检查，next/05 §7）……以上同属推导诊断事实，不进签名” |
| S-21 | `next/08` §4 | `RUNTIME_BORROW_VIOLATION` 可恢复；`BORROW_COUNT_OVERFLOW` 可恢复；`HANDLE_POOL_DESTROYING` 致命；`HANDLE_DESTROY_WITH_LIVE_GUARD` 轻微 |

### 1.3 现状断言（附 `文件:行号`，输出原样粘贴）

**A. 运行时只有故障名，没有句柄表、guard、计数。**
- `jrt.ts:421`～`:441`：`FaultCode` 变体表里有 `"RuntimeBorrowViolation"`、`"BorrowCountOverflow"`、`"HandlePoolDestroying"`、`"HandleDestroyWithLiveGuard"`；`jrt.ts:3589`～`:3593` 是 `FaultCode.name()` 的映射。除此之外 `jrt.ts` 没有 `handle`、`guard`、`rcheck` 字样（`grep -n "handle\b\|rcheck\|guard" runtime/jrt.ts` 只命中这两处）。
- 值的种类 `jrt.ts:235`～`:254` 没有句柄与 guard；资源种类 `jrt.ts:75` 是 `"box" | "buf" | "strbuf" | "inst" | "node" | "stackbuf"`。
- `HandleError` 只在内建登记表生成物里（`compiler/src/sema/builtins.gen.ts:473`，变体 `Invalid`、`Borrowed`），`jrt.ts:462` 起的构造函数只登记了 `BoundsError`、`CastError`、`StrError`。

**B. `gen.ts` 遇到句柄与 `rcheck` 一律 `Unsupported`（归“不可执行”）。**
- `gen.ts:2593`：`if (e.head.ctor !== "heap") throw new Unsupported(\`new ${e.head.ctor}（vnext）\`, e.span);`
- `gen.ts:1932`：语句分派的 `default` 抛 `Unsupported(\`语句 ${s.kind}\`)`，`RcheckStmt` 落在这里（`UncheckStmt` `:1906`、`MaskStmt` `:1915` 有分支，`RcheckStmt` 没有）。
- `gen.ts:1967`、`:1981`、`:1997`：赋值左值里的位置调用段抛 `Unsupported("左值中的内建位置调用")`。
- `run.ts:317`：自动驱动 `if (t.ctor !== "heap") throw new NoDriver(\`${t.ctor} 类型（vnext）\`);`，形参是 `handle` / `borrow` 的函数构造不出实参。
- 实测（`node src/jenny.ts run <探针> --all`，探针目录前缀已删）：

```
== p01_rcheck_read (run --all)
◇ 不可执行：read_id：语句 RcheckStmt（p01_rcheck_read.jn:3）
✗ read_id：unrunnable  read_id：语句 RcheckStmt（p01_rcheck_read.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
== p02_new_handle (run --all)
◇ 不可执行：mk：new handle（vnext）（p02_new_handle.jn:3）
✗ mk：unrunnable  mk：new handle（vnext）（p02_new_handle.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
== p03_handle_param (run --all)
✗ f：unrunnable  构造不出实参：handle 类型（vnext）
run：1 项，通过 0，未通过 1（unrunnable 1）。
```

- `p07_weak_two_get_mut`（两个弱柄副本先后 `get_mut()`）与 `p08_vec_owner_clear_live_guard`（`v[0].get()?` 之后 `v.clear()`）都通过检查（`run` 先跑 check，输出里没有诊断），只在运行期有区别，今天同样 `unrunnable`：

```
== p07_weak_two_get_mut (run --all)
◇ 不可执行：f：new handle（vnext）（p07_weak_two_get_mut.jn:3）
✗ f：unrunnable  f：new handle（vnext）（p07_weak_two_get_mut.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
== p08_vec_owner_clear_live_guard (run --all)
◇ 不可执行：f：new handle（vnext）（p08_vec_owner_clear_live_guard.jn:3）
✗ f：unrunnable  构造不出实参：handle 类型（vnext）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个。
```

**C. 反例绕过检查器送进 `jrt` 也看不到后果。** `p05`（围栏 guard 存活期内 `v.clear()`）与 `p06`（主柄 guard 存活期内 `drop o`）检查器各报 `E0202`；`--unchecked` 送进 `jrt` 都停在“不可执行”：

```
== p05_bypass_fence_root_clear (check)
  |     ^ [E0202_VIEW_INVALIDATION] 位置 v 被 `rcheck` 围栏 guard g 锁定，guard 存活期间禁 mut self 借用（next/05 §4.2、§6 A-12）
check：共 1 条诊断（1 错误，0 警告）。
== p05_bypass_fence_root_clear (run --all --unchecked)
◇ 不可执行：f：语句 RcheckStmt（p05_bypass_fence_root_clear.jn:3）
✗ f：unrunnable  f：语句 RcheckStmt（p05_bypass_fence_root_clear.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个；未经 check（--unchecked）。
== p06_bypass_owner_drop_live_guard (check)
  |        ^ [E0202_VIEW_INVALIDATION] 位置 o 被存活的 guard g 锁定（主柄位置锁 / rcheck 围栏锁），guard 存活期间禁 own 移交 / drop（
check：共 1 条诊断（1 错误，0 警告）。
== p06_bypass_owner_drop_live_guard (run --all --unchecked)
◇ 不可执行：f：new handle（vnext）（p06_bypass_owner_drop_live_guard.jn:3）
✗ f：unrunnable  f：new handle（vnext）（p06_bypass_owner_drop_live_guard.jn:3）
run：1 项，通过 0，未通过 1（unrunnable 1）；不可执行的声明 1 个；未经 check（--unchecked）。
```

语料面：`E0202`、`E0227` 下含 `rcheck` / `handle` / `borrow` 的反例共 83 条，逐条 `run --all --unchecked --allow-vnext`，按 `run：` 汇总行归并：

```
     41 通过 0，未通过 1（unrunnable 1）
     23 通过 0，未通过 2（unrunnable 2）
     19 通过 1，未通过 1（unrunnable 1）
```

83 条每条都至少有一个函数不可执行，**没有一条能观察到运行期后果**。另外几个码下含这些写法的反例条数：`E0201` 23、`E0345` 19、`E0106` 12、`E0339` 11、`W0201` 11、`E0211` 5、`E0335` 3、`E0326` 2。

**D. 语料的 `exec: skip`。** `grep -rh "^// exec: skip" compiler/tests/spec_corpus | grep -c S2.2-3` 得 **41**（正例 30、反例 11）。在导出副本上删掉这 41 行再跑 `spec_corpus --verbose`，30 条正例的结果见 §8 表的“起点”一列（汇总行 `共 1149 条：run 1065/1093 通过`，即 28 条正例跑不通）。`tools/spec_corpus.ts:285` 的 `execLabel` 只执行正例（`if (c.kind !== "P") return null;`），**11 条反例上的 `exec: skip` 今天不起作用**。

**E. 现有析构与出口机制（本设计要复用的部分）。**
- `jrt.ts:577` `exit`：作用域出口，拥有且 `alive` 的单元按声明逆序 `dropValue`；`:592` `unwindTo`：`return` / `?` / `raise` 逐层退到指定深度。
- `jrt.ts:1715` `tend`：语句级临时逆序析构；`:1727` `tmp`：右值当位置用时放进拥有的临时单元。
- `jrt.ts:662` `move`、`:1786` `take`：`own` 移出，源单元置 `moved`、`gen++`；`:671` `dropCell`：`drop x`；`:681` `assign`：覆写三步（先写新值再析构旧值）。
- `jrt.ts:1259` `dropValue`：记录（含钩子两阶段）、枚举、堆块、Vec、SlotBuf、字符串、`Result`、堆闭包环境逐类析构；`:1345` 的 `default` 对“视图、位置引用、闭包、类型字典”直接返回。
- `jrt.ts:543` `release`：资源已释放再释放即 `DOUBLE_DROP`；`:550` `leaks`：结束时仍存活的资源即 `LEAK`。`run.ts:153` 每次驱动结束都查泄漏。
- `gen.ts:2431` `PropagateExpr`：失败时 `rt.unwindTo(d0)` 后 `return`；`gen.ts:1889` 起 `break` / `continue`（含标号）`rt.unwindTo(lp.outer / lp.inner)`；`gen.ts:1873` `raise` 同样 `unwindTo`；`gen.ts:2441` `CatchExpr` 的处理体自开作用域。
- `gen.ts:3414`：方法调用发 `rt.call(<接收者位置>, "<名>", [...])`，接收者经 `gplace`（`gen.ts:2749`）取位置；内建方法由 `jrt.ts:3075` `builtin` 按值种类分派。
- `gen.ts:3466` `arg`：`own` 实参移出，`mut` 与只读实参都经 `gplace` 传位置，两者在这里分得开。
- `gen.ts:1549`：栈闭包遇到 `own` 捕获抛 `Unsupported("own 捕获（heap fn 以外）")`，栈闭包只按位置借用捕获。

**F. 检查器给后端的标注。** `decl_check.ts:6842` 在清单对象路径进 `borrow T` 位时写转换 `{ kind: "RcheckGuard", to, root, fields }`（定义 `core/ast.ts:63`）；写成 `borrow(mut) T` 时在 `:6835` 报 `E0326` 后 `return`，**不写这一步转换**。`gen.ts` 文件头第 6 行写明“不使用检查器的任何结论”；`RcheckGuard` 与 `gen.ts` 已在消费的 `ToDyn`（`gen.ts:2637`）同属定型转换标注，不是所有权结论。

---

## 2. 设计

### 2.1 总原则

1. **抽象机语义。** `jrt` 只按 `next/05` 规定的运行期语义判违例与故障，不依赖物理布局或 ABI；凡借用了“表示事实”的地方都标 `RF-n`（§2.2 末），并写理由。
2. **不复判静态规则。** `jrt.ts` 文件头第 12 行：“只判真实的内存错误（R0 §0 第 1 条），不复判静态规则”。静态反例送进 `jrt` 后，后果从**运行期计数与存储的语义**里自然得出，不为某条静态码专写分支。例如：
   - 围栏根对象被清空 → `RUNTIME_BORROW_VIOLATION`；
   - 经只读围栏 guard 写元素 → 同样是 `RUNTIME_BORROW_VIOLATION`：这是“根对象计数非 0 时被 `mut` 改写”（S-11），不是在复判 `E0106`；同一写法在句柄通道上没有内存后果（§3.1）；
   - guard 被复制两份 → 第二次解锁 `DOUBLE_DROP`。

   唯一例外是 §10 J4 提议的 `FENCE_ESCAPE`，它照搬 `UNCHECKED_OOB`（`jrt.ts:26`）的先例：编译期证明与运行期观测不一致，记为健全性违例。
3. **单一真值源。** 运行期状态（句柄表、两条通道的计数、轻微事件）只在 `Runtime` 实例里；`gen.ts` 只维护编译期的围栏清单栈，用作失败关闭（FC-5）。
4. **没跑完的单元不算干净。** 沿用 `corpus.ts:175` `unitOutcome`：故障、不可执行、超时都是“未验证”，不是 `clean`。

### 2.2 值表示

| 值 | `jrt` 形态 | 存储类别（`storage()`） | 说明 |
| :--- | :--- | :--- | :--- |
| 主柄 `handle(own) T` | `{ k: "handle", own: true, idx, gen }` | `unique` | 析构走 §2.5 协议 |
| 弱柄 `handle T`（非空） | `{ k: "handle", own: false, idx, gen }` | `trivial` | `copy` 按位复制，`dropValue` 无动作 |
| 空弱柄 / 空的 `handle(own)? T` | JS `null` | `trivial` | 与 `T?` 的 `null` 同一表示（RF-2） |
| guard `borrow T` / `borrow(mut) T` | `{ k: "guard", chan, mode, res, at, ... }` | `unique` | `chan` 为 `"handle"` 或 `"fence"`；`res` 是这个 guard 的资源（`ResKind` 新增 `"guard"`）；`at` 是指向对象的位置引用 |

guard 的通道字段：
- **句柄通道：** `{ chan: "handle", idx, gen0 }`，`gen0` 是取 guard 时的代际快照，只用于内部自校验（FC-1）。
- **围栏通道：** `{ chan: "fence", root }`，`root` 是被借根对象所在的单元（§2.7）。

**guard 的透明投射。** `deref` 遇到 guard 返回 `lread(g.at)`（`jrt.ts:860` 增加一支），所以字段读取 `field`、方法调用 `call` 取接收者值、`lwrite` 的宿主下钻都自动穿过 guard。`place(c)`（`jrt.ts:3678`）对存着 guard 的单元**不**下钻：整体覆写 guard 绑定（`k = own p`）换掉的是 guard 本身，旧 guard 按覆写三步析构、解锁；只有带字段路径的写（`g.v = 3`）在 `lwrite` 里经 `deref` 写到对象上。`call` 以 `self` / `mut self` 调方法时，接收者位置取 `g.at`，与 `heap T` 的自动脱壳同一处（`jrt.ts:2988`）。

**表示事实（RF）。** 规范不规定、`jrt` 必须选定的地方：

| 号 | 表示事实 | 规范口径 | 理由 |
| :- | :--- | :--- | :--- |
| RF-1 | 句柄值带 `own` 标志 | §1.1：两种句柄同布局 8B `{ idx, gen }`，由静态类型区分 | `dropValue` 按值种类析构，不看静态类型；`own` 把静态类型携带到运行期，不改变任何可观察结果 |
| RF-2 | 空弱柄用 JS `null`，不用 `idx = u32::MAX` | C15：空值与失效值对用户不可区分 | `handle(own)? T` 的空值规则（作用域出口、`drop`、覆写、`.take()` 都是空操作，P20-R3）直接复用 `T?` 已有的 `null` 处理，零新增分支 |
| RF-3 | `type_id` 取 `next/01` 的 64 位类型指纹（`typeQuery.typeId`，与 `typeid` 同一函数） | §2.1.1：链接期分配的 `u32`，同一实例唯一 | 单次运行内唯一即可满足“陈旧句柄不会把新对象当作旧类型”；`jrt` 没有链接期 |
| RF-4 | guard 内部存对象位置引用 `at` | §4.3：guard 布局不进规范 | 对象单独分配、不移动（S-3），位置引用在 guard 存活期内有效 |
| RF-5 | 围栏计数记在**被借对象所在的单元**上，不记在本函数的形参绑定上 | §7：栈绑定通道为“函数内部分配决策加隐式计数槽” | 形参只读借入时，绑定里存的是调用方单元的位置引用；记在对象上与记在“本函数的槽”上，在合法程序里观察不到区别（只读形参期间对象不可能被改写），而对别名不确定的情形更保守 |
| RF-6 | 位置引用 `Loc` 增加 `root` 回指 | 无对应条文 | 下标位置 `index()` 返回的是元素单元，丢了根对象；写入关口要靠它找到被借的根（§2.7.2） |
| RF-7 | 一个 `Runtime` 实例就是一个域 | §2.1：每个堆域一张表 | `jrt` 只有根域；多域随 `next/02` 的参考执行落地 |
| RF-8 | `gen` 上限、读者上限可在构造 `Runtime` 时调小（只给 `jrt` 单元测试用） | §3.1 第 1 条、§2.2：`u32` | 让饱和退役与 `BORROW_COUNT_OVERFLOW` 在测试里可达；默认值严格按规范（§10 J3） |

### 2.3 句柄表 `HandleTable`

`Runtime` 新增一个只读成员 `private readonly htab = new HandleTable()`。表项：

| 字段 | 内容 |
| :--- | :--- |
| `cell` | 对象的存储单元（`Cell`，`owned = true`），对象单独分配、不移动 |
| `obj` | 对象的资源（`Res`，`ResKind` 新增 `"hobj"`），对象未析构即 `LEAK` |
| `gen` | 代际号，`number`，上限 `genCap`（默认 `2^32 − 1`） |
| `typeId` | RF-3 |
| `borrow` | `0` 无借用，`> 0` 读者数，`-1` 写者 |
| `state` | `Free` / `Live` / `Deferred` / `Retired`（饱和退役，永不复用） |
| `lockSites` | 存活 guard 的取得点位（诊断事件用，C9：逻辑点位，不用地址） |

- **懒创建：** 第一次 `new handle` 才分配表（S-17“无全民税”，句柄表随第一次 `new handle` 创建）。
- **分配顺序确定：** freelist 按表项序号升序复用（§3.2 确定性）。
- **表状态：** `Open` → `Destroying` → `Drained`（§2.8）。

### 2.4 `new handle`、`get` / `get_mut`、`.weak()`、`is_borrowed()`、`==`，C15

| 原语 | 行为 |
| :--- | :--- |
| `rt.newHandle(typeId, typeName, v, site)` | 表 `Destroying` / `Drained` → `Fault("HANDLE_POOL_DESTROYING")`（致命）；否则取空闲表项，`cell` 装入 `v`，`gen` 沿用表项原值，`state = Live`，返回主柄 |
| `get` / `get_mut`（`builtin` 按值种类分派，收到接收者**位置**） | 先校验：`null` → `Invalid`；`idx` 越界、`gen` 失配、`typeId` 失配 → 弱柄经 `normalizeWeakSlot` 把接收者槽位写回 `null`（C15，S-7，见下文），返回 `Invalid`；主柄校验失败且表为 `Open` → `Violation("UAF")`（FC-7，S-9；台账 D120 ③：绕过 `E0211` 复制主柄后其中一份先析构，另一份观测就是经已析构对象访问，是内存违例，不是 jrt 的内部断言）。再判冲突：读遇 `-1`、写遇非 0 → `Borrowed`。读者数已达 `borrowCap` → `Fault("BORROW_COUNT_OVERFLOW")`。全部通过后才改计数、记 `lockSites`、新建 guard 资源，返回 `ok(guard)`。失败不改任何状态（S-8，§6 条件 1） |
| `.weak()` | 只复制 `{ idx, gen }`，不访问表（§1.4 第 1 条） |
| `is_borrowed()` | 主柄：`borrow != 0`；弱柄：有效且 `borrow != 0` 为真，空或失效先经 `normalizeWeakSlot` 规范化再返回假（§2.2 查询） |
| `==` / `!=`（弱柄） | `rt.eq` 增加一支：两边各自先判有效（失效按空），再比 `{ idx, gen }`。`eq` 收到的是值，不是槽位，所以不写回；按 S-7 第 7 条，写回与否不改变结果（RF-2 下“失效”与“空”同为 `null` 语义） |

`HandleError` 在 `Runtime` 构造函数里与 `BoundsError` 同处登记（`jrt.ts:462` 起），变体文案取 `next/05` §2.3 的声明文案。

**C15 写回只在拿到槽位时做。** `rt.call` 传给 `builtin` 的接收者是 `gplace` 取得的位置（§1.3 E），命名槽位、字段、下标元素都能写回；右值接收者在语句级临时里，写回落在临时上（S-7 第 4 条“编译器物化的临时槽位”）。

**C15 写回走专用的内部原语 `normalizeWeakSlot(loc)`，不经过任何用户写入路径。** `get`、`get_mut`、`is_borrowed()` 三处观测发现弱柄失效时都调它，只做一件事：把位置末端的值换成 `null`。它不调 `store` / `lwrite` / `assign`，不过 `writeGate`（§2.7.2），不析构旧值（弱柄是 `trivial`），不 `gen++`（否则指向同一槽位、仍然合法的位置引用会被误判 `STALE_REF`）。理由：
- S-7 第 5 条：写回“不要求 `get(mut self)`、不改变 `val` 的绑定语义”，它不是用户的 `mut` 改写；
- S-7 第 7 条：写回不改变任何可观察结果，所以对写入关口不可见才对。否则，围栏根对象里的失效弱柄在围栏内被只读观测时，会在合法程序里误报 `RUNTIME_BORROW_VIOLATION`（评审探针 `r1`：`rcheck(s)` 里 guard 取自 `s.f[i]`，同时观测 `s.h.is_borrowed()`）。

Batch 1 用成对探针锁住“经命名槽位观测”与“经临时值观测”的**结果一致**（S-7 第 7 条）。这对探针锁的是结果，不是写回本身；写回是否发生只能用 `jrt` 内部状态断言检查（§9 B1-M7）。

### 2.5 主柄析构、`Deferred`、轻微事件与严格模式

`dropValue` 增加 `case "handle"`：弱柄直接返回；主柄执行：

1. 表项 `gen` 与主柄的 `gen` 不符 → `Violation("DOUBLE_DROP")`（主柄被复制后析构两次，只有绕过 `E0211` 才可能）；
2. 表 `Destroying` / `Drained` 且该项已处理 → 静默忽略（S-18 第 4 条）；
3. `borrow == 0` → `gen++`（到 `genCap` 则 `state = Retired`，否则 `Free` 入 freelist）→ 对 `cell.value` 做 `dropValue`（合成析构，含钩子、`handle(own)` 字段级联）→ `release(obj)`；
4. `borrow != 0` → `gen++`；记轻微事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（析构点位、`{ idx, gen }`、各 `lockSites`）；`state = Deferred`。严格模式下改抛 `Fault("HANDLE_DESTROY_WITH_LIVE_GUARD")`（按可恢复级处置，S-5、S-19）。

**轻微事件** 进 `rt.minorEvents`（新增只读数组），不改变驱动结果的 `pass` 判定；`run.ts` 把条数附在结果里（§10 J2）。**严格模式** 是 `Runtime` 的构造选项（§10 J1）。

**最后一个 guard 归还**（§2.6 的解锁动作把计数降到 0）且表项 `Deferred`：表为 `Open` 时在归还点执行上面第 3 步的析构与释放（S-5，每个对象恰好析构一次，由 `obj` 资源的 `release` 兜底）；表 `Destroying` 时只减计数（S-18 第 3 条）。

### 2.6 出口解锁：单一机制

**机制：** `dropValue` 增加 `case "guard"`：`release(g.res)`（解两次即 `DOUBLE_DROP`）→ 按通道解锁：
- 句柄通道：经 `idx` 重新定位表项（S-3，不缓存表项）；读 guard `borrow--`，写 guard `borrow = 0`；降到 0 且 `Deferred` → §2.5 归还点析构；
- 围栏通道：`g.root.rbc--`（§2.7）。

计数下溢（解锁前计数已为 0，或写 guard 解锁时计数不是 `-1`）→ 内部断言（FC-1）。

**为什么这是唯一的落点：** 下表每一种出口最后都调到 `dropValue`；新增出口形态只要去糖到这些原语就自动覆盖，`gen.ts` 不需要为 guard 写任何出口代码。漏掉的出口会让 guard 资源在驱动结束时仍然存活，由 `run.ts:153` 的泄漏检查报 `LEAK`（失败关闭，FC-13）。

#### 2.6.1 出口形态与落点

| 出口 | `gen.ts` 去糖 | `jrt` 原语 | 到 `dropValue` |
| :--- | :--- | :--- | :--- |
| 块尾（含 `if` / `match` 臂、循环体每趟、`rcheck` / `mask` / `uncheck` 体） | `rt.enter()` … `rt.exit()` | `exit` `:577` | 拥有且 `alive` 的单元逆序析构 |
| `return` | `rt.unwindTo(d0)` | `unwindTo` `:592` → `exit` | 同上；返回值先经 `retBinding` 移出，返回的 guard 不在本帧析构 |
| `?` 提前传播 | `gen.ts:2431`：失败分支 `rt.unwindTo(d0)` 后 `return` | 同上 | 同上 |
| `raise` | `gen.ts:1873` | 同上 | 同上 |
| `catch` 处理体 | `gen.ts:2441`：处理体自开作用域 | `exit` | 失败时 guard 没有产生（S-8），处理体里取的 guard 按块尾 |
| `??` 的发散右侧（`x ?? return 0`） | 右侧的 `return` / `break` 照常去糖 | `unwindTo` | 同上 |
| `break` / `continue`（含标号） | `gen.ts:1889` 起：`rt.unwindTo(lp.outer / lp.inner)` | 同上 | 同上 |
| 分支汇合（φ-join） | 没有运行期动作 | — | 各路径各自把 guard 移走或留下，σ 在运行期就是单元状态 |
| 语句级临时（`h.get()?.v`、`rd(v[i])`、位置调用前缀） | 右值进 `rt.tmp`（`gen.ts:2749` `gplace`） | `tend` `:1715` | 语句出口逆序析构 |
| 表达式语句丢弃（`h.get()?` 单独成句） | `rt.discard`（`gen.ts:1941`） | `discard` | 立即析构 |
| `drop g` | `rt.dropCell` | `dropCell` `:671` | 提前执行出口动作，单元置 `moved`（S-14 的 `drop g`） |
| 覆写（`k = own p`、`s.slot = …`） | `rt.store` / `rt.lwrite` | `assign` `:681` / `lwrite` `:720` | 先写新值再析构旧值 |
| 宿主析构（结构体、元组、定长数组、枚举、`Vec`、`heap`、`Result`） | — | `dropValue` 递归 | 记录第 2 阶段、枚举载荷、Vec 元素、堆块内容、`Result` 的值 |
| 闭包 | 栈闭包只按位置借用捕获（`gen.ts:1549`）；`heap fn` 不能装 guard（`E0335`） | — | 由原绑定在它的出口解锁；绕过 `E0335` 时 `hfn` 环境析构照样解锁 |
| `for own x in own c` 提前退出 | 剩余元素随容器析构 | `dropValue(vec)` | 只析构仍 `alive` 的元素 |
| 故障路径 | 开发配置：故障是 JS 异常，不展开 | — | 不解锁（S-14）；`run.ts` 归“故障”，不查泄漏 |

#### 2.6.2 `own` 易主：谁负责解锁

- guard 的身份是 `GuardV` 这个值本身，解锁义务跟着值走。**持有者就是唯一一个 `alive ∧ owned` 且装着它的单元**（或装着它的宿主值）。
- `own g` 去糖为 `move` / `take`：旧单元置 `moved`、`gen++`，出口跳过；值进入新单元（局部绑定、形参、临时、宿主字段），由新单元析构一次。
- 不会双解：若绕过 `E0211` 把 guard 复制成两份（`copy` 对 `guard` 返回同一对象，`jrt.ts:1240` 的 `default`），第二次 `release` 即 `DOUBLE_DROP`。不会漏解：没有任何单元析构它，资源在结束时存活即 `LEAK`。

#### 2.6.3 guard 装在载体里

解锁义务归载体的析构：结构体、元组、定长数组走 `rec` 第 2 阶段，枚举走载荷，`Vec` 走元素，`heap` 走堆块内容，`Result` 走 `v`（`jrt.ts:1262`～`:1332`）。从载体里 `own` 移出字段（`moveField`，`jrt.ts:845`）后，该字段记入 `mv`，载体析构时跳过。栈闭包不拥有 guard（只借用捕获），由被捕获的原绑定解锁。

### 2.7 `rcheck`：普通对象通道

#### 2.7.1 取 guard 与计数位置

- **围栏帧：** `RcheckStmt` 去糖为普通块，入口发 `rt.fenceEnter([<各清单根的位置>], site)`，返回的令牌（各清单根的根单元，和这一层围栏发出、尚未释放的 guard 数 `outstanding`；台账 D140，原写“与入口时的 `rbc`”）挂在 `jrt` 当前作用域上（作用域记录增加可选字段 `fence`）。块的任何出口（块尾、`return`、`?`、`break` …）都经 `exit` 弹出这一层，`exit` 在这里统一做围栏出口审计（§10 J4）。
- **审计在本层析构之后：** `exit` 的顺序是：① `tend` 析构本层的语句临时；② 本层单元按声明逆序析构（围栏内局部 guard 在这里解锁）；③ **然后**才审计——**这一层围栏发出的 guard 是否都已释放**（`outstanding`，台账 D140；原写“比较各根单元的 `rbc` 与入口值”，会把“内层围栏里结束外层 guard”误判成逃逸，也会漏掉净变化为 0 的逃逸，见附录 F）。经 `unwindTo` 穿过围栏（`return`、`?`、`raise`、`break`、`continue`）时，`unwindTo` 逐层调 `exit`：围栏内更深的块先退出，到围栏这一层时同样先析构、后审计。所以围栏里持有局部 guard 时 `return g.v`、`break` 都不会被误判 `FENCE_ESCAPE`：`g.v` 在退栈前已求值成标量，`g` 在第 ② 步解锁。只有 guard 真被带出（`return g`、存进围栏外的位置）时，计数才回不到入口值。
- **取 guard：** `gen.ts` 在**唯一的取值入口 `gp`**（`gen.ts:2349`）开头判断：表达式的 `coerce` 链里有 `RcheckGuard` 时，发 `rt.fenceBorrow(<表达式位置>, <根绑定的位置>, site)`，结果作为右值（`isPlace: false`）返回。所以绑定初值、实参、结构体字段、返回值等去向全部经过这一处，不按去向分别特判。根绑定按 `RcheckGuard.root` 在 `gen.ts` 的作用域表里查，查不到或不在当前围栏清单里 → `Unsupported`（FC-5）。
- **计数位置（RF-5）：** `fenceBorrow` 把根绑定的位置解析到对象所在的单元 `root`，`root.rbc++`（`Cell` 新增字段，默认 0）。读者数达到 `borrowCap` → `Fault("BORROW_COUNT_OVERFLOW")`（S-10）。围栏只产生读借用，读者之间不冲突，取 guard 本身不会失败（S-11）。

#### 2.7.2 冲突检查：统一写入关口 `writeGate`

规范要求根对象的**析构、`own` 移交、`mut` 改写**在计数非 0 时抛 `RUNTIME_BORROW_VIOLATION`（S-11），并且“检查先于破坏”（`core/04` §7.2 可恢复级判据）。设计是**一个**关口：

```
writeGate(target: Cell | Loc, op: "drop" | "move" | "write", site)
  root = target 是 Loc ? (target.root ?? target.cell) : target
  if root.rbc > 0 → Fault("RUNTIME_BORROW_VIOLATION", <op、根单元名、各 guard 的取得点位>, site)
```

接入点按“改变存储的原语”而不是按语法形状列出。`jrt.ts` 里改写存储的函数（`grep` 写 `.value =`、`cells.splice/push/pop`、`.f[…] =`、`state = "moved"`、`.buf =` 的所在函数）：

| 类别 | 函数（`jrt.ts`） | 关口 |
| :--- | :--- | :--- |
| 析构 | `exit` `:577`、`dropCell` `:671`、`tend` `:1715` | `drop`（对拥有且 `alive` 的单元） |
| 移交 | `move` `:662`、`take` `:1786`、`drainAt` `:1752`、`use` 的右值临时分支 `:1769` | `move` |
| 覆写 | `assign` `:681`、`store` `:3684`、`lwrite` `:720`、`swapWriteLoc` `:762`、`indexSet` `:2455`、`compoundAssign` `:2479` | `write` |
| 容器改写 | `push` `:1428`、`pop` `:1442`、`clearVec` `:1453`、`reserveVec` `:1467`、`truncateVec` `:1482`、`insertVec` `:1498`、`removeVec` `:1517`、`builtin` 里的 `T?.take()`（`:3093`）与 `SlotBuf` 的 `put` / `take`（`:3128`～`:3146`） | `write` |
| 不接入 | `decl`、`allocStack`、`stackRestore`、`dropValue` 内部递归、`unbox`、`dynOf`、`index` | 新建存储、帧栈恢复或只读定位，不改写已有根对象；`dropValue` 的递归由外层原语已查过 |
| 不接入 | `normalizeWeakSlot`（新增，C15 写回，§2.4） | 内部规范化，不是用户的 `mut` 改写（S-7 第 5 条），对程序不可观察（S-7 第 7 条）；过关口会让围栏根对象里的失效弱柄被只读观测时误报 `RBV` |

- **`mut` 实参与 `mut self`：** `gen.ts:3466` `arg` 对 `mode === "mut"` 的实参改发 `rt.mutPlace(<位置>)`（= `gplace` + `writeGate(…, "write")`）；`jrt.ts:2976` `call` 在 `m.self === "mut"` / `"own"` 时对接收者位置过关口。被调方经别名改写同一对象时，别名里的位置引用解析到同一个 `root`，同样被拦。
- **位置引用的根（RF-6）：** `loc` / `subLoc` 原样带 `root`；`index` / `elemLoc` / `boxLoc` 产出的元素或堆内容位置把 `root` 设为宿主位置的 `root ?? cell`。
- **防漏：** `jrt_tests` 加一条结构测试，枚举上表“接入”一列的函数，逐个构造“根已被围栏借用 → 调用该原语”，断言抛 `RUNTIME_BORROW_VIOLATION`；另加一条源码扫描测试，凡出现上述写存储语句的 `Runtime` 方法必须在“接入”或“不接入”清单之一（与围栏来源设计卡 FC-10 同法），新增写存储的函数不登记即红（FC-16）。`normalizeWeakSlot` 登记在“不接入”一栏；另有一条反向测试：在围栏根对象里观测失效弱柄，断言得到 `Invalid` / `false` 且没有 `RBV`，防止有人把写回改成经 `lwrite` 走（§9 B2-M8）。

#### 2.7.3 合法程序里的可达性

D110 取 A 之后，围栏 guard 存活期内同函数对根对象的 `own` / `drop` / 覆写 / `mut` 出借静态报 `E0202`，guard 又不得出围栏（`E0227`），所以**在被接受的程序里，普通对象通道的运行期冲突目前不可达**。§3 的对照表逐行写出。这一通道的运行期检查今天的用途是：① 反例运行级验证（§7.3）；② 静态规则的健全性兜底（检查器漏报时 `jrt` 抓得到）；③ 以后放开的别名形态（`gc` 域、闭包 `mut` 捕获的更多写法）。

### 2.8 销毁期协议 `Destroying`

`rt.destroyHandleTable(site)` 按 S-18 实现：表置 `Destroying`；工作集 = 全部 `Live` 与 `Deferred` 表项，按序号升序；计数为 0 → `gen++`（`Deferred` 已递增不重复）→ 析构 → 释放；计数非 0 → `gen++`，不析构，记轻微事件；钩子里 `new handle` → `HANDLE_POOL_DESTROYING`；钩子里级联析构已处理的表项 → 静默忽略；工作集清空 → `Drained`，之后 `get` / `get_mut` 得 `Invalid`、`==` 视全部弱柄相等、`is_borrowed` 为假、`.weak()` 只复制。

**谁调用：** `jrt` 今天没有域结束（`next/03` §12）的模型，`run.ts` 每次驱动后只查泄漏。本片只在 `jrt_tests` 里直接调用、做故障注入测试，`run.ts` 不调用（§10 J5）。合法程序在域结束时计数必为 0（`next/05` §5.3“结果”段），所以计数非 0 分支只是防御分支。

### 2.9 `gen.ts` 与 `jrt.ts` 的分工

| `gen.ts` 发出（新增） | 对应 `jrt` 原语 |
| :--- | :--- |
| `NewExpr` 的 `ctor === "handle"`（`gen.ts:2593` 改为分支）：`rt.newHandle(<type_id>, <类型名>, <值>, site)`，结果进临时 | `newHandle` |
| 方法调用不变：`rt.call(<接收者位置>, "get" / "get_mut" / "weak" / "is_borrowed" / "eq", …)`；名字不在 `STAGE2_HANDLE_METHODS`（`builtins.gen.ts:492`）里 → `Unsupported`（FC-6） | `builtin` 按值种类 `handle` 分派 |
| `RcheckStmt`：`rt.enter()`；`rt.fenceEnter([...])`；体；`rt.exit()`。编译期把清单压进围栏栈 | `fenceEnter`；`exit` 审计 |
| `gp` 开头：`coerce` 有 `RcheckGuard` → `rt.fenceBorrow(...)` | `fenceBorrow` |
| 赋值左值的位置调用段（`gen.ts:1967` / `:1981` / `:1997`）：前缀求值成 guard，放进语句级临时，再 `subLoc` | 无新原语（`tmp` + `deref`） |
| `arg` 的 `mut` 实参：`rt.mutPlace(...)` | `mutPlace` → `writeGate` |
| 声明类型是 `borrow T` / `borrow(mut) T` 的绑定与形参：`rt.coerce(v, "guard")`（`gen.coerce` `gen.ts:772` 增加 `TypeRef` 引用构造器一支） | `coerce` 断言值是 guard（FC-9） |

不新增按语法形状分派的特判：句柄方法按**值种类**在 `jrt` 分派；围栏取值按**检查器写的定型转换**在唯一取值入口处理；出口不发任何代码。

### 2.10 自动驱动（`run.ts`）

`run.ts:317` 的 `TypeRef` 分支扩为：
- `handle T`：组 1 给 `null`，其余组在驱动作用域里 `newHandle` 一个样本对象，驱动持有主柄，传 `.weak()`；
- `handle(own) T`：`own` 形参移交给被调方，只读形参由驱动持有并在调用后析构；
- `borrow T` / `borrow(mut) T`：先建主柄，再取读 / 写 guard 传入；`own` 形参移交，其余调用后由驱动析构，最后析构主柄；
- `Vec<handle(own) T>` 等容器元素按上面递归。

驱动建出的主柄、guard 都放在驱动作用域的拥有单元里，调用结束随作用域析构，泄漏检查照常覆盖。

### 2.11 运行期借用类型集

**汇总方式（S-17、S-20）：** 每个模块的 `effect_inferencer` 在 `RcheckStmt` 的 `RcheckGuard` 转换处记下被借根对象的**类型**（按 `DeclKey` 唯一名与类型实参，规则同 `next/05` §2.1.1），作为推导诊断事实，与 `AllocHandle`（`effect_inferencer.ts:847`、`:1003`）同一机制；包级按模块图取并集，得到“运行期借用类型集”。集合外类型的析构、移交、`mut` 改写不收检查税，这是**编译后端**的织入决策（`next/05` §7 实现说明：每个类型一个链接期标志）。

**`jrt` 不消费它。** `jrt` 是抽象机：对所有单元都过 `writeGate`，计数为 0 时没有可观察效果，所以“查不查”不改变语义。要验证这个集合没有漏项，可以在工具层（不在 `runtime/`，守住独立性）比较：`jrt` 记录本次运行实际借用过的类型（动态集）⊆ 静态集。是否在本片实现这项事实与对比，见 §10 J6。

### 2.12 结果数据与反例运行级验证的衔接

- `run.ts` 的 `TestOutcome` 增加两项只读数据：`fault`（故障名，`kind === "fault"` 时）与 `minor`（本次运行的轻微事件条数）。`pass` 判定不变。
- 反例运行级验证的**归类口径**（`RUNTIME_BORROW_VIOLATION`、`HandleError.Invalid` 等算“`jrt` 独立捕获了后果”）属 `S2.2-4` 第 4 项；本片只提供数据，并在 §7.3 写出每格的期望后果，供 `S2.2-4` 直接使用。

---

## 3. 静态与运行期一致（条件 5）

### 3.1 静态已拒：运行期在合法程序里走不到，绕过检查器的后果

| 静态规则 | 写法 | 绕过检查器送进 `jrt` 的后果 | 依据 |
| :--- | :--- | :--- | :--- |
| `E0202` 主柄位置锁 | 主柄 guard 存活期内 `drop o` / `own o` / 覆写（`p06`） | `Deferred` + 轻微事件；guard 读到完好对象；guard 析构时补做析构。无内存错误 | §2.2 第 2 条：句柄通道“没有失败” |
| `E0202` P20-R5 | 局部主柄的 guard 经 `return` / 块尾带出 | 主柄在出口先析构 → `Deferred`；调用方析构 guard 时补做析构 | 同上 |
| `E0202` 窄化锁 | `handle(own)? T` 窄化区内 `own o` / 重赋值 | 与 `T?` 同：值被移走或覆写，无句柄层后果 | P20-R3 |
| `E0202` 围栏根锁（D110） | guard 存活期内对根 `own` / `drop` / 覆写 / `mut`（含 `v.clear()`，`p05`） | **`RUNTIME_BORROW_VIOLATION`**，在冲突操作处，先于破坏 | S-11 |
| `E0227` | 围栏 guard 经 `return`、存入围栏外、`own` 交出、闭包带出 | 围栏出口审计 `FENCE_ESCAPE`（§10 J4 取 A 时）；之后对根的析构 / 移交 / 改写抛 `RUNTIME_BORROW_VIOLATION` | S-15；`UNCHECKED_OOB` 先例 |
| `E0326` | 围栏里写成 `borrow(mut) T` | 检查器不写 `RcheckGuard`（§1.3 F），值按普通值复制进 guard 位 → `rt.coerce(v, "guard")` 抛类型混淆（`illtyped`） | FC-9 |
| `E0211` | guard 复制 | 两份同一 guard，第二次解锁 `DOUBLE_DROP` | §2.6.2 |
| `E0211` | 经 guard 调 `own self` | 接收者 guard 被移给方法，方法结束时解锁；方法若移出字段则表内对象该字段记为已移出，主柄析构时跳过、之后再读得 `READ_MOVED` | 不另写分支 |
| `E0201` | guard 移交后再用 | `READ_MOVED` | 既有 |
| `E0106`（围栏通道） | 经只读围栏 guard 写（`g.v = 3`，`g` 取自 `v[i]`） | **`RUNTIME_BORROW_VIOLATION`**，在写入处：`lwrite` 经 `deref` 写到 guard 的 `at`（`v[i]` 的元素位置），其 `root` 回指 `v` 的单元（RF-6），`writeGate` 看到 `rbc > 0`。这是“根对象计数非 0 时被 `mut` 改写” | S-11；来自运行期计数的语义，不是复判 `E0106`（§2.1 第 2 条） |
| `E0106`（句柄通道） | 经只读句柄 guard 写 | **没有内存后果**：guard 的 `at` 指向表项的对象单元，那个单元的 `rbc` 为 0，写入不触发任何检查；单线程下读者看到新值，不是内存错误 | 记为“静态规则无对应内存后果” |
| `E0335` | guard 进句柄载荷 / `heap fn` | 载体析构照样解锁；进句柄载荷时计数可能到域结束仍非 0，由 §2.8 防御分支记轻微事件 | `next/05` §5.3 |

### 3.2 静态放行、留给运行期：由哪条检查兜住

| 情形（A-12 别名不确定 / 逃逸） | 例 | 运行期检查 | 结果 |
| :--- | :--- | :--- | :--- |
| 弱柄副本同时写借用 | `p07`：`a.get_mut()?` 后 `b.get_mut()?` | 表项计数 `-1` | `HandleError.Borrowed` |
| 读写冲突 | 写 guard 存活时另一副本 `get()` | 同上 | `Borrowed` |
| 动态下标 + 容器方法 | `p08`：`v[0].get()?` 后 `v.clear()` | 主柄析构撞计数 | `Deferred` + 轻微事件；严格模式 `HANDLE_DESTROY_WITH_LIVE_GUARD` 故障 |
| 动态下标同元素双写 | `v[i].get_mut()?`、`v[j].get_mut()?`，`i == j` | 表项计数 | `Borrowed` |
| `mut` 传递 | guard 存活时 `reset(mut h)`，被调方覆写 `h.owner` | 主柄析构撞计数 | `Deferred` |
| 经弱柄取的 guard | `w.get()?` 之后主柄被析构 | 同上 | `Deferred` |
| 经函数返回 / `@safe` 逃逸的句柄 guard | `W0201-N2`、`W0201-P1` | 同上 | `Deferred`（主柄先析构时）；否则正常解锁 |
| 陈旧弱柄 | 主柄析构后经弱柄 `get()` | `gen` 失配 | `Invalid`，槽位规范化为 `null` |
| 读者计数溢出 | 读者数达上限再取 | 读者上限 | `BORROW_COUNT_OVERFLOW`（可恢复级故障） |
| 被调方原样返回围栏 guard | `b05`：`val h = pass(own v[i])` 后 `v.clear()` | —— | 检查器已在 `own` 实参处报 `E0227`，并保守地报根锁 `E0202`（Batch 2-3 验收报告 §3 第 1 条）。程序已被拒；绕过时按上一表 `E0227` 行 |
| 围栏里的动态下标 | `rcheck(v) { val g = v[i] … }` | 根对象计数 | 读者之间不冲突，不报 |

“无误报面”（`next/05` §3.2）：上表每一行只在程序真的撞锁、用陈旧句柄或计数溢出时才出结果；正确程序零 `Borrowed`、零 `Invalid`、零故障。Batch 1、2 的正例语料都断言能区分对错的返回值（SOP §5 G2）。

### 3.3 计数位置三通道的落点

| 通道（`next/05` §7） | `jrt` 载体 | 锁粒度 |
| :--- | :--- | :--- |
| 栈绑定（`rcheck`） | 被借对象所在单元的 `rbc`（RF-5） | 根对象（D110 取 A）：借 `v[i]`、`v.f` 都记在 `v` 的单元上 |
| Handle 对象 | 句柄表项的 `borrow` | 表项 |
| 堆对象侧（`heap T` 堆壳） | `rcheck(x)` 里 `x` 是 `heap T` 时，`x` 的单元就是根（堆块内容的位置经 RF-6 回指到 `x`），不另设侧表 | 根对象 |

---

## 4. 消费方核对（SOP §4.2 第 2 项）

按 `compiler_architecture_guide.md` §1 的流水线逐阶段列出谁读写句柄、guard、计数状态：

| 阶段 | 读 / 写 | 本片改动 |
| :--- | :--- | :--- |
| 前端解析、门禁 | 解析 `RcheckStmt`、`new handle`；门禁已于 `S2.2-1` 放开 | 无 |
| `core/lower`、名字解析 | 无运行期状态 | 无 |
| `decl_check` | 写定型标注：`RcheckGuard`（`:6842`）、句柄方法签名；`Fence.roots` 只用于产生点 | 无 |
| `borrow_cfg` / 所有权检查器 | 静态锁与来源（`Binding.guardSrc`），不产生运行期状态 | 无 |
| `effect_inferencer` | `AllocHandle` 推导事实 | J6 取 A 时增加“运行期借用类型集”事实；取 B 时无 |
| `bounds_prover` | 只遍历 `RcheckStmt` 体 | 无 |
| `gen.ts` | 读 `ty`、`coerce`；编译期维护围栏清单栈（仅用于 FC-5，不是运行期状态） | §2.9 |
| `jrt.ts` | **唯一**持有句柄表、两通道计数、轻微事件 | §2.3～§2.8 |
| `run.ts` / `corpus.ts` / 工具 | 驱动、结果归类 | §2.10、§2.12 |

结论：运行期状态只有 `Runtime` 一份；`gen.ts` 的围栏栈是编译期的词法信息，与检查器的 `Fence` 不同源、也不进运行期，不构成平行表。没有新增按 AST 节点为键的表，也没有按裸名索引的表（`RcheckGuard.root` 在 `gen.ts` 的作用域表里按词法查，与 `gen.ts` 对其他绑定名的查法相同）。

---

## 5. 触点清单（SOP §4.2 第 3 项）

### 5.1 `jrt.ts`

| 触点 | 位置 | 保留策略 |
| :--- | :--- | :--- |
| 值种类联合 `Value` | `:235` | 增加 `HandleV`、`GuardV` |
| `ResKind` | `:75` | 增加 `"guard"`、`"hobj"` |
| `Cell` | `:97` | 增加 `rbc = 0` |
| `Loc` | `:197` | 增加可选 `root`（RF-6） |
| `release` / `leaks` | `:543` / `:550` | 不改；guard 与对象的“恰好一次”靠它们 |
| `exit` / `unwindTo` / `tend` | `:577` / `:592` / `:1715` | 加 `writeGate("drop")`；`exit` 加围栏出口审计 |
| `move` / `take` / `drainAt` / `use` | `:662` / `:1786` / `:1752` / `:1769` | 加 `writeGate("move")` |
| `dropCell` | `:671` | 加 `writeGate("drop")`；现有“`TrivialCopy` 不生效”分支保留（弱柄 `drop w` 无效果） |
| `assign` / `store` / `lwrite` / `swapWriteLoc` / `indexSet` / `compoundAssign` | `:681` / `:3684` / `:720` / `:762` / `:2455` / `:2479` | 加 `writeGate("write")` |
| Vec / SlotBuf / `T?.take` 改写 | §2.7.2 表 | 加 `writeGate("write")` |
| `loc` / `subLoc` / `index` / `elemLoc` / `boxLoc` | `:693` / `:699` / `:2358` / `:1632` / `:872` | 传递 `root` |
| `place` | `:3678` | 不改：guard 单元不下钻（§2.2） |
| `deref` | `:860` | 增加 `guard` 一支 |
| `field` / `recOf` | `:836` / `:823` | 不改：经 `deref` 穿过 guard |
| `call` | `:2976` | 接收者是 guard 时位置取 `g.at`（与 `heap` 脱壳同处）；`mut` / `own` 接收者过关口 |
| `builtin` | `:3075` | 增加 `handle` 值种类的方法分派 |
| `copy` | `:1240` | 不改：`guard` / 主柄走 `default` 返回同一对象（绕过 `E0211` 时由 `DOUBLE_DROP` 暴露）；弱柄是 `trivial` |
| `storage` | `:3691` | 增加 `handle`（按 `own` 分 `unique` / `trivial`）、`guard`（`unique`）；`default` 改为对已知的非拥有种类显式返回 `trivial`、其余抛内部断言（FC-3） |
| `dropValue` | `:1259` | 增加 `handle`、`guard` 两支；`:1345` 的 `default` 改为显式列出非拥有种类、其余抛内部断言（FC-2） |
| `eq` | `:2150` | 增加弱柄判等 |
| `coerce` | `:1919` | 增加 `"guard"` 断言（FC-9） |
| 构造函数错误登记 | `:462` 起 | 登记 `HandleError` |
| `describe` / `J.typeName` / `dictOf` | 同文件 | 句柄与 guard 的名字与字典（guard 的字典取所指对象的字典，供 `self` 方法分派） |
| 新增 | — | `HandleTable`、`newHandle`、`normalizeWeakSlot`（C15 写回，不过 `writeGate`）、`fenceEnter`、`fenceBorrow`、`mutPlace`、`writeGate`、`destroyHandleTable`、`minorEvents`、构造选项 `strict` / `genCap` / `borrowCap` |

### 5.2 `gen.ts`

| 触点 | 位置 | 保留策略 |
| :--- | :--- | :--- |
| 语句分派 | `:1788`～`:1932` | 增加 `RcheckStmt` 分支；`default` 的 `Unsupported` 保留 |
| `NewExpr` | `:2582`～`:2608` | `handle` 分支；其余 `ctor` 仍 `Unsupported` |
| 赋值左值 | `:1944`～`:2000` | 位置调用段改为可执行 |
| `gp` | `:2349` | 开头处理 `RcheckGuard` |
| `arg` | `:3466` | `mut` 实参发 `mutPlace` |
| `coerce` | `:772` | 引用构造器 `borrow` 一支 |
| `closure` | `:1525` | 不改：栈闭包仍只借用捕获 |
| `PropagateExpr` / `CatchExpr` / 循环与跳转 / `ReturnStmt` / `RaiseStmt` / `DropStmt` | `:2431` / `:2441` / `:1880`～`:1905` / `:1870` / `:1873` / `:1918` | 不改：出口靠 `jrt` 原语 |

### 5.3 `run.ts`、`corpus.ts` 与工具

| 触点 | 位置 | 保留策略 |
| :--- | :--- | :--- |
| `runOne` 的异常归类 | `run.ts:133`～`:150` | `Fault` 归类不变，结果附 `fault` 名 |
| 泄漏检查 | `run.ts:153` | 不改（FC-13 依赖它） |
| 自动驱动 `TypeRef` | `run.ts:317` | §2.10 |
| `load` | `run.ts:108` | 接受 `Runtime` 构造选项（严格模式） |
| `unitOutcome` / `BAD` | `corpus.ts:175` / `:167` | 不改 |
| `spec_corpus` 执行门禁 | `tools/spec_corpus.ts:255`、`:285` | 不改 |
| `ref_exec` / `fuzz` | `tools/ref_exec.ts`、`tools/fuzz.ts` | 不改归类；`S2.2-4` 扩算子与反例归类 |
| `jrt` 单元测试 | `tests/runtime/jrt_tests.ts`、`exec_tests.ts` | 新增 §9 各批测试 |

---

## 6. 失败关闭防线清单（SOP §4.2 第 4 项）

| 号 | 未识别 / 越界情形 | 处理 | 不允许 |
| :- | :--- | :--- | :--- |
| FC-1 | 解锁时计数下溢（读 guard 解锁前 `borrow <= 0`、写 guard 解锁时不是 `-1`、围栏 `rbc <= 0`），或句柄 guard 的 `gen0` 与表项代际关系不可能成立 | 抛内部断言（`Error("jrt 内部断言：…")`，`run.ts` 不归类、直接中止工具） | 静默把计数夹到 0 |
| FC-2 | `dropValue` 遇到未知值种类 | 抛内部断言；`default` 只显式列出非拥有种类（视图、位置引用、闭包、类型字典、句柄弱柄） | 现状的 `default: return` 吞掉新种类 |
| FC-3 | `storage` 遇到未知值种类 | 同上 | 默认按 `trivial` |
| FC-4 | 句柄原语收到的不是句柄值（`get` 的接收者是记录等） | `TypeConfusion`（`illtyped`） | 当作空句柄 |
| FC-5 | `gen.ts` 遇到 `RcheckGuard`，但根名不在编译期围栏栈里 | `Unsupported`（归“不可执行”） | 按普通值复制 |
| FC-6 | 句柄方法名不在 `STAGE2_HANDLE_METHODS` | `Unsupported` | 落进通用 `builtin` 兜底 |
| FC-7 | 主柄 `get` / `get_mut` / `is_borrowed` 校验失败而表为 `Open`（S-9 说合法程序里不可能） | `Violation("UAF")`（台账 D120 ③，`6e56b3d4` 起；原写“内部断言”） | 返回 `Invalid` |
| FC-8 | 表 `Destroying` / `Drained` 期间：`new handle` | `Fault("HANDLE_POOL_DESTROYING")`（致命） | 照常分配 |
| FC-9 | 声明为 `borrow T` / `borrow(mut) T` 的绑定或形参收到的不是 guard（`E0326` 绕过、`gen` 漏处理 `RcheckGuard`） | `rt.coerce(v, "guard")` 抛 `TypeConfusion` | 把普通值当 guard 用 |
| FC-10 | `type_id` 失配 | `HandleError.Invalid` 并规范化（S-8） | 跳过类型校验 |
| FC-11 | 弱柄 `idx` 越出表长（伪造或表已 `Drained`） | 按失效处理：`Invalid` | 越界读表 |
| FC-12 | 读者数已达上限再取 | `Fault("BORROW_COUNT_OVERFLOW")`，计数不变 | 回绕或夹住 |
| FC-13 | 认不出的出口形态（`gen.ts` 某条控制转移没有经 `exit` / `unwindTo` / `tend`） | guard 资源在驱动结束时存活 → `run.ts:153` 报 `LEAK`（`BAD`） | —— |
| FC-14 | `Deferred` 表项被补做析构两次 | 对象资源第二次 `release` → `DOUBLE_DROP` | —— |
| FC-15 | 主柄析构时表项代际与主柄不符 | `Violation("DOUBLE_DROP")` | 静默忽略 |
| FC-16 | 新增了改写存储的 `Runtime` 方法却没登记到 `writeGate` 接入 / 不接入清单 | `jrt_tests` 源码扫描测试变红；扫描认得 `normalizeWeakSlot`（登记在“不接入”） | —— |
| FC-17 | 围栏出口时根对象计数没有回到入口值（guard 被带出了围栏） | §10 J4 取 A：`Violation("FENCE_ESCAPE")`；取 B：不判，之后对根的冲突操作报 `RUNTIME_BORROW_VIOLATION`。审计在本层语句临时与单元全部析构之后进行（§2.7.1），穿过围栏的 `unwindTo` 同样如此 | 在析构前审计（会把围栏内局部 guard 的正常出口误判为逃逸） |
| FC-18 | `fenceBorrow` 的根绑定解析不到单元（位置引用失效） | 照 `checkLoc` 抛 `UAF` / `STALE_REF` | 跳过加计数 |

---

## 7. 矩阵

记号：✓ 合法且结果确定；`Inv` = `HandleError.Invalid`；`Bor` = `HandleError.Borrowed`；`Def` = 进入 `Deferred` 并记轻微事件；`RBV` = `RUNTIME_BORROW_VIOLATION`；`BCO` = `BORROW_COUNT_OVERFLOW`；`E…` = 静态拒绝（括号里是绕过检查器的后果）。

### 7.1 句柄形态 × 操作 × guard 状态

| 形态 \ 操作 | `get` | `get_mut` | `.weak()` | `drop` | `own` 移交 | 作用域出口析构 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 主柄，无 guard | ✓ 读计数 +1 | ✓ 置 `-1` | ✓ | ✓ 立即析构 | ✓ | ✓ 立即析构 |
| 主柄，有读 guard | ✓ | `Bor` | ✓ | 同函数可判：`E0202`（绕过 `Def`）；不可判：`Def` | 同左 | `Def`（guard 声明在主柄之前，§3.5 第 4 条：赋值时 `E0202`） |
| 主柄，有写 guard | `Bor` | `Bor` | ✓ | 同上 | 同上 | 同上 |
| 主柄，`Deferred` 后 | ——（主柄已析构） | —— | —— | —— | —— | —— |
| 弱柄，有效 | ✓ | ✓ | —— | `E0221`（绕过无效果） | 按位复制 | 无动作 |
| 弱柄，主柄已析构 | `Inv` + 规范化 | `Inv` + 规范化 | —— | 同上 | 同上 | 同上 |
| 弱柄，表项 `Deferred` | `Inv`（`gen` 已递增） | `Inv` | —— | 同上 | 同上 | 同上 |
| 弱柄，空 | `Inv` | `Inv` | —— | 同上 | 同上 | 同上 |
| 可空主柄 `null` | 静态类型错误（须先窄化） | 同左 | 同左 | ✓ 空操作 | ✓ | ✓ 空操作 |
| 可空主柄非空 | 窄化后同主柄 | 同左 | 同左 | 同主柄 | 窄化区内 `E0202` | 同主柄 |
| 销毁期 `Destroying`，未处理项 | ✓ | ✓ | ✓ | 立即析构并移出工作集 | —— | —— |
| 销毁期，已处理项 / `Drained` | `Inv` | `Inv` | ✓ 只复制 | 静默忽略 | —— | —— |

### 7.2 guard 出口 × 持有形态（每格期望：解锁恰好一次，结束时计数回到 0）

| 出口 \ 持有 | 局部绑定 | 形参（`own`） | 语句临时 | 结构体字段 | 枚举载荷 | 数组 / 元组 | `Vec` 元素 | 闭包借用捕获 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 块尾 | ✓ | ✓ | —— | ✓ | ✓ | ✓ | ✓ | ✓（原绑定） |
| `return` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `?` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `raise` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `break` / `continue`（含标号） | ✓ | —— | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `catch` 处理体 | ✓ | —— | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `drop g` / 覆写 | ✓ | ✓ | —— | 字段覆写 ✓ | —— | 元素覆写 ✓ | `remove` / `clear` ✓ | —— |
| `own` 易主 | 新主一次 | 新主一次 | 新主一次 | 移出字段后宿主跳过 | 消费解包后新主一次 | 同结构体 | `pop` 后新主一次 | —— |

每格对应一条 `jrt` 测试或语料，断言两件事：结束时表项 / 根对象计数为 0；之后的 `get_mut()` 成功（能区分“解了”与“没解”）。另设三出口计数归零断言格（35 号 `A10-P1`，属 `S2.2-4` 第 3 项；本片的 `jrt` 测试先覆盖同一断言）。

### 7.3 `rcheck` 清单根 × 冲突操作 × 计数状态

| 根的形态 \ 冲突操作 | `drop` | `own` 移交 | 整体覆写 | 字段 / 下标写 | `mut` 实参 | `mut self` 方法 | 作用域出口 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 拥有的局部，计数 > 0，同函数 | `E0202`（绕过 `RBV`） | 同左 | 同左 | 同左 | 同左 | 同左 | 不可达（guard 先析构） |
| 拥有的局部，计数 = 0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `mut` 形参，计数 > 0，经别名在被调方改写 | —— | —— | —— | `RBV` | `RBV` | `RBV` | —— |
| 只读形参 | 静态不能改写 | —— | —— | —— | —— | —— | —— |
| `heap T` 根，计数 > 0 | `E0202`（绕过 `RBV`） | 同左 | 同左 | 同左（经 RF-6 回指） | 同左 | 同左 | —— |
| 两个根 `rcheck(v, w)` | 只锁各自的根：改写 `w` 不影响 `v` 的 guard | | | | | | |
| 读者计数达上限 | 再取 `BCO` | | | | | | |

另加三格（v2）：

| 格 | 写法 | 期望 |
| :--- | :--- | :--- |
| `F-C15` | 围栏根对象里装着已失效的弱柄，围栏内 guard 存活期间对它做只读观测（`s.h.is_borrowed()`、`s.h.get()`，评审探针 `r1` 形态；正例自带失效：先 `s.h = o.weak()`、`drop o`，再进 `rcheck(s)`） | `is_borrowed()` 得 `false`，`get()` 得 `Inv`，**没有 `RBV`**；`s.h` 被规范化为 `null` |
| `F-EXIT-1` | 围栏里持有局部 guard，`return g.v` | 正常返回 `g.v`，**没有 `FENCE_ESCAPE`**，出口后根对象计数回到入口值 |
| `F-EXIT-2` | 循环体里的围栏持有局部 guard，`break` / `continue` 穿过围栏 | 同上，没有 `FENCE_ESCAPE`；下一趟的 `v.clear()`（围栏外）不报 `RBV` |

### 7.4 反例运行级验证格（总计划 §3.1 第 4 条）

静态反例经 `run --unchecked` 送进 `jrt`，记录后果。下表是本片要求有结论的最小集合，期望后果按 §3.1：

| 格 | 来源 | 期望后果 |
| :--- | :--- | :--- |
| `NV-1` | `p05`：围栏 guard 存活期内 `v.clear()`（`E0202`） | `RBV`，在 `clear` 处 |
| `NV-2` | 围栏 guard 存活期内 `drop v` / `own v` / `v = …`（`E0202-N39`～`N44` 一族） | `RBV` |
| `NV-3` | 围栏 guard 经 `return` 带出（`E0227-N1`） | J4 取 A：`FENCE_ESCAPE`；取 B：调用方析构实参时 `RBV`（实参是调用方的拥有局部时） |
| `NV-4` | 围栏 guard 经 `own` 实参交出并被存起来（`E0227-N11`） | 同 `NV-3` |
| `NV-5` | `p06`：主柄 guard 存活期内 `drop o`（`E0202`） | `Def` + 轻微事件，无违例 |
| `NV-6` | P20-R5：局部主柄 guard 经 `return` 带出（`E0202-N29` 一族） | `Def`，调用方析构 guard 时补做析构，无违例 |
| `NV-7` | guard 复制（`E0211` 一族） | `DOUBLE_DROP` |
| `NV-8` | guard 移交后再用（`E0201` 一族） | `READ_MOVED` |
| `NV-9` | 围栏里写成 `borrow(mut) T`（`E0326-N1`） | `illtyped`（FC-9） |
| `NV-10a` | 经只读**围栏** guard 写元素（`E0106` 一族） | `RBV`，在写入处（S-11） |
| `NV-10b` | 经只读**句柄** guard 写字段（`E0106` 一族） | 无后果，记“静态规则无对应内存后果” |
| `NV-11` | `E0202-N63`：闭包体里 `drop h`，`h` 装着被锁的主柄 | `Def` + 轻微事件 |

`NV-*` 的归类与全量执行属 `S2.2-4` 第 4 项；本片的 `jrt` 测试直接以这些程序为输入，断言上列后果，作为 Batch 2 / Batch 1 的撤回变异区分格（§9）。

---

## 8. 41 条 `exec: skip` 的去向

“起点”一列是在 `15aa486d` 的导出副本上删掉该行后的 `spec_corpus --verbose` 结果（路径前缀已删）。

| 语料 | 起点（删掉 `skip` 后） | 去向 | 批次 / 理由 |
| :--- | :--- | :--- | :--- |
| `E0106-P4` | 驱动合成不出实参：`handle` 类型 | 真跑 | B1（§2.10） |
| `E0106-P6` | `viaVec`：左值中的内建位置调用 | 真跑 | B1（位置调用左值、驱动） |
| `E0106-P7` | 驱动合成不出实参：`borrow` 类型 | 真跑 | B1（驱动造 guard） |
| `E0201-P13`～`P19`（7 条） | `RcheckStmt` 不可执行 | 真跑 | B2 |
| `E0202-N63` | 反例，不执行 | 删掉标注（不起作用，§1.3 D）；`NV-11` 覆盖其运行期后果 | B1 |
| `E0202-P11` | `new handle（vnext）` | 真跑 | B1 |
| `E0202-P12` | **已经跑通**（标注陈旧） | 删掉标注 | B1 |
| `E0202-P13`、`P14` | `RcheckStmt` 不可执行 | 真跑 | B2 |
| `E0227-P1`～`P4` | `RcheckStmt` 不可执行 | 真跑 | B2 |
| `E0227-P5` | 驱动合成不出实参（泛型函数） | 改标 `// exec: driver 泛型函数` | B2（`rcheck` 可执行后剩下的只是驱动限制） |
| `E0301-P1` | 驱动合成不出实参：`handle` 类型 | 真跑 | B1 |
| `E0301-P2` | **已经跑通**（标注陈旧） | 删掉标注 | B1 |
| `E0326-P1` | `RcheckStmt` 不可执行 | 真跑 | B2 |
| `E0326-P2` | 驱动合成不出实参：`handle` 类型（另有 `rcheck`） | 真跑 | B2（要句柄与围栏都可执行） |
| `E0335-P1` | 驱动合成不出实参：`handle` 类型 | 真跑 | B1 |
| `E0345-P60` | `new handle（vnext）` | 真跑 | B1 |
| `E0345-P61` | `viaVec`：`INDEX_OUT_OF_BOUNDS`（驱动给的 `Vec` 为空） | 真跑 | B1（驱动造出句柄元素后各组有非空输入） |
| `E0351-P4` | 驱动合成不出实参：`handle` 类型 | 真跑 | B1 |
| `W0201-N2`～`N5`、`N7`～`N11`（9 条） | 反例，不执行 | 删掉标注（不起作用）。这些程序只有警告、会被接受，`ref_exec` / `fuzz` 照常执行 | B1 |
| `W0201-N6` | 反例，不执行；程序用 `async` | 理由改为“`async` 未进参考执行（`gen.ts` 没有 `AwaitExpr`）” | B1 |
| `W0201-P1` | 驱动合成不出实参：`handle` 类型 | 真跑 | B1 |
| `W0201-P2`、`P3` | 驱动合成不出实参；另含 `async` 函数 | 继续 `skip`，理由改为 `async`；非 `async` 部分拆成新格真跑（§10 J7） | B1 |

合计按类别：
- 真跑：B1 10 条（`E0106-P4`、`P6`、`P7`、`E0202-P11`、`E0301-P1`、`E0335-P1`、`E0345-P60`、`P61`、`E0351-P4`、`W0201-P1`），B2 15 条（`E0201-P13`～`P19`、`E0202-P13`、`P14`、`E0227-P1`～`P4`、`E0326-P1`、`P2`），共 25 条；
- 删掉陈旧标注（起点已跑通）：`E0202-P12`、`E0301-P2`，2 条；
- 改标 `exec: driver`：`E0227-P5`，1 条；
- 反例上不起作用的标注删掉：`E0202-N63`、`W0201-N2`～`N5`、`N7`～`N11`，10 条；
- 继续 `skip`（理由改为 `async`）：`W0201-N6`、`P2`、`P3`，3 条。

25 + 2 + 1 + 10 + 3 = 41。

---

## 9. 分批

三批各一次 `feat` + 一次 `docs`。每批先在起点上把先红格跑红再实现。G4 在导出副本上跑：`regress`、`--catalog`、四个 `*-check`、新种子 `fuzz --n 3000`、`patch_census`、`impact_scan`、撤回变异。

### Batch 1：句柄通道

- **改动：** §2.2～§2.6、§2.9 的句柄部分与位置调用左值、§2.10 驱动、§2.12 结果数据、FC-1～FC-4、FC-6、FC-7、FC-9～FC-15；`HandleError` 登记；`minorEvents`、严格模式选项（J1、J2 取 A 时）。
- **先红（起点 `15aa486d` 实测）：** §8 B1 的 10 条正例删掉 `skip` 后全部跑不通（§1.3 D）。另新增：
  - 语料正例：`p07` 形态（两副本写借用，`catch` 返回区分值）、`p08` 形态（容器清空撞 guard → `Deferred`，guard 仍读到原值）、陈旧弱柄得 `Invalid`、`drop g` 后 `get_mut` 成功、guard 在结构体 / 枚举 / 数组 / `Vec` 里随宿主析构后 `get_mut` 成功，以及成对探针“命名槽位观测 vs 临时值观测”；
  - `jrt` 测试：§7.1 每格、§7.2 每格、`NV-5`～`NV-8`、`NV-10b`、`NV-11`、严格模式开 / 关两组。

  起点上这些新格一律因 `new handle` / 驱动不可执行而红，具体条数在实现前于起点实测后写进日志。
- **撤回变异（每个新机制至少一刀，各配区分格）：**

  | 刀 | 撤回 | 应变红的格 |
  | :- | :--- | :--- |
  | B1-M1 | `dropValue(guard)` 不改计数（只 `release`） | “`drop g` 后 `get_mut` 成功”格得 `Borrowed` |
  | B1-M2 | 主柄析构不看计数，立即析构 | `p08` 形态格：guard 读到已释放对象 → `UAF` |
  | B1-M3 | `get` 不校验 `gen` | 陈旧弱柄格：拿到 guard 并读到已释放对象 → `UAF` |
  | B1-M4 | `get_mut` 不判冲突 | `p07` 形态格返回值不对 |
  | B1-M5 | `Deferred` 表项最后归还时不补做析构 | `p08` 形态格：对象资源结束时存活 → `LEAK` |
  | B1-M6 | 位置调用左值的 guard 不进语句临时 | `E0106-P6`：guard 资源存活 → `LEAK` |
  | B1-M7 | C15 不写回 | 规范化写回格：`jrt` 测试直接断言观测后槽位里的值是 `null`。写回按 S-7 第 7 条对程序不可观察，语料格区分不出，只能靠这条内部状态断言；成对探针“命名槽位观测 vs 临时值观测”锁的是结果一致，不锁写回本身 |
  | B1-M8 | 不校验 `type_id` | `jrt` 测试伪造跨类型句柄 → 应得 `Invalid` |
  | B1-M9 | `gen` 饱和不退役 | `jrt` 测试（`genCap` 调小）：退役表项被复用 |

- **`patch_census` 预期：** 各项按正则计数为 0：不写 `switch (x.kind)`（`W`），不出现 `SHAPE` 正则命中的形状（`S`），不写轮次注释（`R`）；`K` 按 `patch_census.py:26` 的 `FIELD` 正则不计 `private readonly` 成员。**这不是“没有新增状态”的证据**：本批确实新增运行期状态 `htab`（句柄表）、`minorEvents`（轻微事件）与构造选项 `strict` / `genCap` / `borrowCap`。它们都是 `Runtime` 实例的成员，随单元装载新建，是规范要求的运行期模型本身，不是跨调用传信息的侧信道。有出入逐项说明。
- **`impact_scan` 预期：** 检查器未改，可比文件**零差异**（新增接受 0、新增拒绝 0、其他变化 0）。
- **`regress` 预期变化：** `spec_corpus` 的 run 正例数随删除的 `skip` 增加；`ref_exec` / `fuzz` 的“未验证”里句柄程序转为可验证。基线变化逐项写进日志并更新回测清单 §1、`regression_catalog.md`。

### Batch 2：`rcheck` 普通对象通道

- **改动：** §2.7 全部、FC-5、FC-8（与 B3 共用）、FC-16～FC-18；`gen.ts` 的 `RcheckStmt`、`gp` 的 `RcheckGuard`、`arg` 的 `mutPlace`。
- **先红：** §8 B2 的 15 条正例（起点删掉 `skip` 后全部跑不通，§1.3 D）；语料正例 `F-C15`、`F-EXIT-1`、`F-EXIT-2`（§7.3）；`jrt` 测试 `NV-1`～`NV-4`、`NV-9`、`NV-10a`、§7.3 每格、`writeGate` 接入清单逐项测试（FC-16）。
- **撤回变异：**

  | 刀 | 撤回 | 应变红的格 |
  | :- | :--- | :--- |
  | B2-M1 | `fenceBorrow` 不加计数 | `NV-1`：`clear` 不再报 `RBV` |
  | B2-M2 | guard 解锁不减围栏计数 | `E0202-P13` `afterDrop`、`E0202-P14` `afterDrop`：`drop g` 后 `v.clear()` 误报 `RBV`，正例跑不通 |
  | B2-M3 | `arg` 的 `mut` 实参不过关口 | §7.3 “`mut` 形参经别名在被调方改写”格 |
  | B2-M4 | `index` 不传 `root` | §7.3 字段 / 下标写格：元素写不再报 `RBV` |
  | B2-M5 | `gp` 不处理 `RcheckGuard`（按值复制） | FC-9：`borrow T` 绑定收到普通值 → 正例 `illtyped` |
  | B2-M6 | 围栏出口不审计（J4 取 A 时） | `NV-3` 不再报 `FENCE_ESCAPE` |
  | B2-M7 | 读者上限不判 | `jrt` 测试（`borrowCap` 调小）：应得 `BCO` |
  | B2-M8 | C15 写回改走 `lwrite`（经过 `writeGate`） | `F-C15`：围栏内只读观测失效弱柄误报 `RBV`，正例跑不通 |
  | B2-M9 | 围栏出口审计挪到本层析构之前（J4 取 A 时） | `F-EXIT-1`、`F-EXIT-2`：正常出口误报 `FENCE_ESCAPE` |

- **`patch_census` / `impact_scan` 预期：** 各项按正则计数为 0，口径同 Batch 1；本批新增的运行期状态是 `Cell.rbc`、`Loc.root` 与作用域记录上的 `fence` 令牌，都在 `jrt` 的运行期数据结构上，不是侧信道。`impact_scan` 零差异。

### Batch 3：销毁期协议、代际退役与故障注入

- **改动：** §2.8；FC-8 的销毁期部分；J6 取 A 时加运行期借用类型集事实与工具层对比。
- **先红：** `jrt` 测试：`Destroying` 工作集按序号升序、计数非 0 跳过并记事件、钩子里 `new handle` 致命、钩子里级联析构已处理项静默忽略、`Drained` 后四种操作的结果。
- **撤回变异：** 工作集不排序（顺序断言格）；计数非 0 照样析构（`UAF` 格）；钩子 `new handle` 不拦（致命故障格）；`Drained` 后 `get` 访问已释放对象（`UAF` 格）。
- **`patch_census` 预期：** 各项按正则计数为 0，口径同 Batch 1；本批新增的状态是句柄表的 `Open` / `Destroying` / `Drained` 状态字段，在 `htab` 上（J6 取 A 时 `effect_inferencer.ts` 可能 `+0`～`+1` 个 `W`，届时说明）。**`impact_scan` 预期：** 零差异。

### 依赖

- `S2.2-4`（矩阵、`fuzz` 句柄算子、35 号 `A9-P1` / `A10-P1` / `A10-N2` / `A11-N2` / `A15-P1`、反例运行级验证的全量归类）依赖本片三批。本片不碰 `fuzz.ts` 算子与三个矩阵。

---

## 10. 待裁定

| 号 | 事项 | 选项 | 建议 |
| :- | :--- | :--- | :--- |
| **J1** | 严格模式怎么开 | A. `Runtime` 构造选项，`jenny run --strict-handles` 透传；语料、`fuzz` 默认关，`jrt` 测试开关两组都跑。B. 等项目配置（`next/02` §11.6 的 `panic` 配置）落地再做，本片只实现默认模式 | **A**：规范把严格模式写成 CI 用的开关（S-5），今天没有项目配置可挂；CLI 开关不进语言表面 |
| **J2** | 轻微级事件怎么观测 | A. 进 `rt.minorEvents`；`TestOutcome` 附条数，`run` 的文本与 `--json` 输出列出；不改 `pass` 判定，`fuzz` / `ref_exec` 单列计数。B. 当作故障，归“未验证” | **A**：轻微级按 `core/04` §7.2 是“记录、继续执行”，归成故障会把合法程序（`p08`）判成未验证 |
| **J3** | 计数宽度与测试可达性 | 宽度规范已定（读者上限 `u32::MAX − 1`、`gen` 为 `u32`）。待定的是：A. 允许 `Runtime` 构造选项把 `borrowCap` / `genCap` 调小，**只给 `jrt` 单元测试用**，语料与工具不暴露。B. 不设选项，溢出与退役只做代码审查 | **A**：否则 `BORROW_COUNT_OVERFLOW` 与饱和退役在测试里不可达，撤回变异 B1-M9、B2-M7 没有区分格 |
| **J4** | 围栏出口审计 | A. 新增 `ViolationKind` `FENCE_ESCAPE`：围栏出口时根对象计数没回到入口值即违例，按 `UNCHECKED_OOB` 先例记为“编译期证明与运行期观测不一致”，计入 `BAD`。B. 不审计，只靠之后对根对象的冲突操作报 `RUNTIME_BORROW_VIOLATION`（guard 逃出后若根对象再无冲突操作，则看不到） | **A**：`E0227` 是 L0 规则，B 下逃逸的 guard 可能一直观察不到，检查器漏报就无从发现。`FENCE_ESCAPE` 与 `UNCHECKED_OOB` 一样只是 `jrt` 内部的违例种类（`UNCHECKED_OOB` 只在 `jrt.ts:26` 定义，规范没有登记），**不改规范** |
| **J5** | 域结束是否进 `run.ts` | A. 本片只在 `jrt_tests` 里调用 `destroyHandleTable`，`run.ts` 不模拟域结束。B. `run.ts` 每个单元结束时调用 | **A**：域结束的完整顺序在 `next/03` §12，涉及 `@tls static`、`FiberLocal`，不在本段；合法程序在域结束时计数必为 0，B 只会多出一个永远走不到的分支 |
| **J6** | 运行期借用类型集何时实现 | A. Batch 3 实现推导事实（`effect_inferencer`）与工具层“动态集 ⊆ 静态集”对比。B. 本片只写设计（§2.11），事实随阶段 4 的 C 后端实现 | **B**：`jrt` 不消费它、今天没有消费方；A 产出一个无人使用的事实。若用户希望 L0 的这条现在就有校验，取 A |
| **J7** | `async` 语料 | A. `W0201-N6`、`P2`、`P3` 继续 `skip`，理由改为 `async`；Batch 1 把 `P2`、`P3` 的非 `async` 函数拆成新正例真跑。B. 三条原样继续 `skip`，只改理由 | **A**：`P2`、`P3` 的 `ret`、`cap`、`store`、`local` 等函数不依赖 `async`，拆出来就能执行 |
| **J8** | 反例运行级验证的归类口径放在哪一片 | A. 本片只提供数据（§2.12）与期望后果（§7.4），归类与全量执行在 `S2.2-4` 第 4 项。B. 本片一并改 `ref_exec` 的归类 | **A**：与 S2.2 计划 §3 的分片一致；交接单要求不碰 `S2.2-4` |

---

## 附录：探针

| 探针 | 内容 | 起点结果 |
| :--- | :--- | :--- |
| `p01_rcheck_read.jn` | 围栏里取 guard 读字段 | `RcheckStmt` 不可执行 |
| `p02_new_handle.jn` | `new handle` 后取 guard | `new handle（vnext）` 不可执行 |
| `p03_handle_param.jn` | 形参弱柄 `h.get()?.v` | 驱动构造不出实参 |
| `p04_placecall_lvalue.jn` | `o.get_mut()?.v = 3` | `new handle（vnext）` 不可执行 |
| `p05_bypass_fence_root_clear.jn` | 围栏 guard 存活期内 `v.clear()` | 检查器 `E0202`；绕过后 `RcheckStmt` 不可执行 |
| `p06_bypass_owner_drop_live_guard.jn` | 主柄 guard 存活期内 `drop o` | 检查器 `E0202`；绕过后 `new handle` 不可执行 |
| `p07_weak_two_get_mut.jn` | 两个弱柄副本先后 `get_mut()` | 检查器接受；`new handle` 不可执行 |
| `p08_vec_owner_clear_live_guard.jn` | `v[0].get()?` 后 `v.clear()` | 检查器接受；`new handle` 不可执行 |

---

## 附录 A：claude-acceptance 评审（第 1 轮，对 `c3c7ce4c`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-15
- **结论**：❌ **需小修**（2 项 Major、4 项 Minor）。总体结构成立，评审线认可：
  - 解锁只挂在 `dropValue`，靠 `DOUBLE_DROP` / `LEAK` 兜住“恰好一次”；
  - 普通对象通道的冲突检查按“改写存储的原语”接到统一写入关口 `writeGate`；
  - 运行期状态只在 `Runtime` 一处；
  - 表示事实 `RF-1`～`RF-8` 逐条写了理由；
  - 41 条 `exec: skip` 的去向逐条列出。

  修完下列各项后交第 2 轮评审。§10 的 `J1`～`J8` 等 v2 一起交用户裁定。
- **评审探针**：[`2026-11-15_s2_2_3_jrt_design_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_3_jrt_design_review_probes)。

### A.1 已核实

| 项 | 核实方式 | 结果 |
| :--- | :--- | :--- |
| §1.3 的实测输出 | 在当前提交上重跑 `p01`、`p02`、`p03`、`p05`、`p06`、`p07`、`p08` | 一致 |
| `文件:行号` | 抽查 `jrt.ts:577`、`:592`、`:1259`、`:1345`、`:543`、`:550`、`:860`、`:3678`，`gen.ts:2593`、`:1932`、`:2349`、`:3466`、`:772`，`run.ts:317`，`spec_corpus.ts:285` | 全部对得上 |
| 41 条 `exec: skip` | 正例 30、反例 11；§8 的分类加总 25 + 2 + 1 + 10 + 3 = 41；B1 / B2 的正例清单加起来正好 30 | 成立 |
| `FENCE_ESCAPE`（J4）是否要改规范 | 先例 `UNCHECKED_OOB` 只在 `jrt.ts:26` 定义，规范里没有登记 | 属于 `jrt` 内部的违例种类，不改规范；J4 里可以写明这一点 |
| `patch_census` 的 `K` | `patch_census.py:26` 的 `FIELD` 正则排除了 `private readonly` | 见 A.3 m2 |

### A.2 Major

**M1. C15 规范化写回经过 `writeGate`，合法程序会误报 `RUNTIME_BORROW_VIOLATION`。**

- **现象：** §2.4 规定，弱柄观测失效时要把接收者槽位写回 `null`（`get`、`get_mut`、`is_borrowed` 都会这样做）；§2.7.2 又让 `store`、`lwrite`、`assign` 等改写存储的原语一律经过 `writeGate`。设计没有说写回走哪条路。如果写回落在这些原语上，就会出问题。
- **反例：** [`r1_stale_weak_in_fenced_root.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-15_s2_2_3_jrt_design_review_probes/r1_stale_weak_in_fenced_root.jn)。在 `rcheck(s)` 里，guard 取自 `s.f[i]`，存活期间对同一根对象的弱柄字段 `s.h` 做只读观测，例如 `s.h.is_borrowed()`。检查器接受这个程序：只读使用不受根锁影响。如果 `s.h` 已经失效，写回 `s.h = null` 的位置的 `root` 是 `s` 的单元（RF-6），而这时 `rbc > 0`，于是触发 `RUNTIME_BORROW_VIOLATION`。
- **为什么不应报：** 按 S-7 第 7 条，写回不改变任何可观察结果，它是内部规范化，不是用户的 `mut` 改写。
- **要求：**
  - 写明 C15 写回走一条**不经过 `writeGate`** 的内部写原语，并把它列进 §2.7.2 的“不接入”一栏，写清理由；
  - FC-16 的源码扫描测试要认得这条原语；
  - 矩阵加一格“围栏根对象里的失效弱柄在围栏内被观测”：期望 `Inv` 或 `false`，没有 `RBV`；
  - 加一刀撤回变异：写回改走 `lwrite`，这一格必须变红。

**M2. §3.1 的 `E0106` 一行和 §7.4 `NV-10`（经只读 guard 写“无后果”）与 `writeGate` 自相矛盾。**

- **矛盾在哪里：** 按 §2.7.1，围栏 guard 的 `at` 是 `fenceBorrow` 收到的表达式位置，例如 `v[i]` 的元素位置；按 RF-6，它的 `root` 回指 `v` 的单元。绕过检查器经只读围栏 guard 写（`g.v = 3`）时，`lwrite` 经 `deref` 写到这个位置，`writeGate` 看到 `root.rbc > 0`，结果是 **`RUNTIME_BORROW_VIOLATION`**，并不是“无后果”。
- **句柄通道没有这个问题：** 句柄通道的只读 guard 指向表项单元，表项单元的 `rbc` 为 0，写入确实不会触发任何检查。
- **哪个才对：** 按 S-11（guard 存活期间对根对象的 `mut` 改写是冲突），围栏通道报 `RBV` 才是对的；“无后果”只对句柄通道成立。
- **不改的后果：** 照现在的表写 `jrt` 测试，`NV-10` 会和实现打架，实施方很可能为了让它“无后果”去特判。
- **要求：** 把这一行和 `NV-10` 按通道拆成两格：
  - **围栏通道：** `RBV`，在写入处报，并写明依据 S-11；
  - **句柄通道：** 无内存后果，记“静态规则无对应内存后果”。

  §2.1 第 2 条“不复判静态规则”的说法同步改准：这里的 `RBV` 来自运行期计数的语义，不是在复判 `E0106`。

### A.3 Minor

| # | 位置 | 问题 | 要求 |
| :- | :--- | :--- | :--- |
| m1 | §2.7.1、FC-17 | 围栏出口审计与 `exit` 析构的先后没有写明。审计必须在本层单元全部析构、解锁**之后**进行，否则围栏内局部 guard 的正常出口会被误判成 `FENCE_ESCAPE`。经 `unwindTo` 穿过围栏（`return`、`?`、`break`）时同理 | 写明顺序；矩阵加一格：围栏里持有局部 guard 时 `return g.v` 或 `break`，期望没有 `FENCE_ESCAPE` |
| m2 | §9 各批的 `patch_census` 预期 | “新增成员一律 `private readonly`，`K` 不计”只是正则的口径。`htab`、`minorEvents` 确实是新增的运行期状态，只是放在 `Runtime` 里，这是合理的 | 改成如实写：`K` 按正则不计；新增的运行期状态有 `htab`、`minorEvents`、构造选项，都在 `Runtime` 实例上，不是跨调用的侧信道。不要把“全 0”写成没有新增状态的证据 |
| m3 | §9 B1-M7 | C15 写回按 S-7 第 7 条对程序不可观察，所以这一刀只能靠 `jrt` 内部状态断言来区分 | 写明这一点，可以接受；另外写明成对探针“命名槽位观测 vs 临时值观测”锁的是结果一致，不是写回本身 |
| m4 | §2.4 / §2.7.2 | `is_borrowed()` 同样会规范化写回，它也是 M1 的入口之一 | 并入 M1 一起写 |

---

## 附录 B：v2 修订对照（`claude-code`，2026-11-15）

- **基准：** `29bf4823`（`compiler/` 与 v1 基准 `15aa486d` 相同）。正文直接改写为 v2，附录 A 原样保留。
- **前提核实：** 评审探针 `r1_stale_weak_in_fenced_root.jn` 在 `29bf4823` 上 `jenny check` 零诊断通过（检查器接受，M1 的反例成立）；`jrt.ts:577` `exit` 的顺序是先 `tend` 后逆序析构本层单元（m1 的审计顺序据此写）。

### B.1 Major

| 项 | 改了什么 | 在哪里 |
| :- | :--- | :--- |
| **M1** | C15 写回改走新增的内部原语 `normalizeWeakSlot`：只把位置末端换成 `null`，不过 `writeGate`，不析构旧值，不 `gen++`；`get`、`get_mut`、`is_borrowed()` 三个入口都用它（并入 m4）。登记在 §2.7.2 “不接入”一栏并写理由（S-7 第 5、7 条）；FC-16 的源码扫描认得它，另加反向测试；矩阵加格 `F-C15`（围栏根对象里的失效弱柄被只读观测：`false` / `Inv`，没有 `RBV`）；加撤回变异 B2-M8（写回改走 `lwrite`，`F-C15` 变红） | §2.4（表与“C15 写回走专用的内部原语”段）、§2.7.2 表与“防漏”段、§5.1 新增行、§6 FC-16、§7.3 补充格、§9 Batch 2 先红与 B2-M8 |
| **M2** | §3.1 的 `E0106` 一行按通道拆成两行：围栏通道 `RBV`（在写入处，依据 S-11，经 RF-6 的 `root` 回指与 `writeGate` 得出）；句柄通道无内存后果（guard 的 `at` 指向表项对象单元，`rbc` 为 0）。`NV-10` 拆成 `NV-10a`（围栏，归 Batch 2）与 `NV-10b`（句柄，归 Batch 1）。§2.1 第 2 条改写：这里的 `RBV` 来自运行期计数的语义，不是复判 `E0106` | §2.1 第 2 条、§3.1、§7.4、§9 两批的先红 |

### B.2 Minor

| 项 | 改了什么 | 在哪里 |
| :- | :--- | :--- |
| **m1** | 写明 `exit` 的顺序：① `tend` 本层临时；② 本层单元逆序析构（围栏内局部 guard 解锁）；③ 然后才审计根对象计数。穿过围栏的 `unwindTo` 逐层 `exit`，同一顺序。矩阵加 `F-EXIT-1`（`return g.v`）、`F-EXIT-2`（`break` / `continue` 穿过围栏），期望没有 `FENCE_ESCAPE`；加撤回变异 B2-M9（审计挪到析构前，两格变红）；FC-17 写明“不允许在析构前审计” | §2.7.1“审计在本层析构之后”、§6 FC-17、§7.3 补充格、§9 B2-M9 |
| **m2** | 三批的 `patch_census` 预期都改成如实写：各项按正则计数为 0，`K` 不计 `private readonly` 只是正则口径；逐批列出新增的运行期状态（B1：`htab`、`minorEvents`、构造选项；B2：`Cell.rbc`、`Loc.root`、作用域上的 `fence` 令牌；B3：表的销毁期状态），都在 `Runtime` 的运行期模型上，不是跨调用侧信道。§0 第 5 条同步改写 | §0 第 5 条、§9 三批 |
| **m3** | B1-M7 写明只能靠 `jrt` 内部状态断言（观测后槽位里是 `null`）区分；成对探针锁的是结果一致，不锁写回本身 | §2.4 末段、§9 B1-M7 |
| **m4** | 并入 M1：`is_borrowed()` 与 `get` / `get_mut` 一样经 `normalizeWeakSlot` 写回 | §2.4 表、M1 的各处 |

### B.3 其他

- §10 J4 补一句：`FENCE_ESCAPE` 与 `UNCHECKED_OOB` 同为 `jrt` 内部的违例种类，不改规范（评审 A.1 的核实结论）。
- 没有采纳或有偏差的地方：无。范围没有缩小，§8 的 41 条去向、§10 的 J1～J8 不变，等 v2 一起交用户裁定。

---

## 附录 C：claude-acceptance 评审（第 2 轮，对 `ec6577a8`，rebase 前为 `4f1829c8`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-15
- **结论**：✅ **评审通过**。下一步由用户裁定 §10 的 `J1`～`J8`，确认后派 Batch 1 实现。
- **核对：**
  - **M1：** C15 写回改走 `normalizeWeakSlot`，登记在“不接入”一栏；`get`、`get_mut`、`is_borrowed()` 三个入口共用它；有反向测试、矩阵格 `F-C15` 和撤回变异 B2-M8。“不 `gen++`”的理由（指向同一槽位、仍然合法的位置引用不能被误判成 `STALE_REF`）站得住。
  - **M2：** 已按通道拆成 `NV-10a`（围栏通道 `RBV`，依据 S-11）和 `NV-10b`（句柄通道无后果）；§2.1 第 2 条的说法也改准了。
  - **m1：** 审计放在本层析构之后，与 `jrt.ts:577` `exit` 的实际顺序一致（先 `tend`，再逆序析构）；有 `F-EXIT-1` / `F-EXIT-2` 和撤回变异 B2-M9。
  - **m2～m4：** 都已处理；`patch_census` 的口径改成如实写。
  - 附录 A 与 `29bf4823` 逐字一致；本次修订没有改动代码、规范和语料。

---

## 附录 D：用户裁定（2026-11-15）

用户对 §10 的 8 项全部按建议裁定，由验收线当面记录：

| 号 | 裁定 | 落到哪一批 |
| :- | :--- | :--- |
| J1 | A：严格模式是 `Runtime` 的构造选项，`jenny run --strict-handles` 透传；语料与 `fuzz` 默认关闭，`jrt` 测试开、关两组都跑 | Batch 1 |
| J2 | A：轻微级事件进 `rt.minorEvents`，`TestOutcome` 附条数，`run` 的文本与 `--json` 输出列出，不改 `pass` 判定 | Batch 1 |
| J3 | A：`borrowCap` / `genCap` 可在构造时调小，**只给 `jrt` 单元测试用** | Batch 1（`genCap`）、Batch 2（`borrowCap`） |
| J4 | A：新增 `jrt` 内部违例 `FENCE_ESCAPE`，计入 `BAD`，不改规范 | Batch 2 |
| J5 | A：`destroyHandleTable` 只在 `jrt_tests` 里调用，`run.ts` 不模拟域结束 | Batch 3 |
| J6 | **B**：本片只写设计（§2.11），运行期借用类型集的推导事实随阶段 4 的 C 后端实现；Batch 3 不做 | —— |
| J7 | A：`W0201-N6`、`P2`、`P3` 继续 `skip`，理由改为 `async`；`P2`、`P3` 的非 `async` 函数拆成新正例真跑 | Batch 1 |
| J8 | A：本片只提供数据（§2.12）与期望后果（§7.4），归类与全量执行在 `S2.2-4` 第 4 项 | —— |

---

## 附录 E：Batch 2 实施记录（`claude-code`，2026-11-16；`T-20261116-s2-2-3-batch2`）

只记设计卡正文需要对照实现读的口径；逐项证据在[任务日志](../../log/tasks/T-20261116-s2-2-3-batch2.md)。

| 项 | 实现口径 | 与正文的关系 |
| :- | :--- | :--- |
| **D120 ③** | §2.4 与 FC-7 的“内部断言”已改成 `Violation("UAF")`（正文同批改，`84d1dd88`）；`handleGet` 与 `handleIsBorrowed` 的主柄校验失败路径都是 `UAF`，有测试 | 设计卡口径与 `6e56b3d4` 之后的实现一致 |
| 写入关口的根 | `gateRoot(target)`：位置取 `root ?? cell` 再沿引用绑定穿到对象所在的单元；**单元**目标（析构 / 移交 / 覆写绑定本身）槽里存的是位置引用时没有根（引用绑定不拥有对象，析构它不碰被借对象）；位置带字段路径且落在 guard 绑定上（`g.v = 3`）时根是 guard 的 `at` 的根 | 细化 §2.7.2 的 `root = target.root ?? target.cell`：补了“引用绑定”与“经 guard 写”两条，否则引用形参在出口被误判析构根对象、`NV-10a` 得不到 `RBV` |
| 清单根解析 | `objectCellOf(binding)`：只读 / `mut` 形参的槽里是调用方位置的引用，沿它走到对象所在的单元（RF-5）；`fenceEnter` 与 `fenceBorrow` 共用 | 同 RF-5 |
| `Loc.root` | `index` / `uindex` 经 `withRoot` 回指宿主根（`indexAt` / `uindexAt` 是原函数体）；`boxLoc(b, site, host?)` 可带宿主；命名绑定与字段路径位置省略 `root`（根就是 `cell`） | §5.1“传递 `root`”；`elemLoc` 没有宿主位置，不带 |
| 防漏扫描 | 写存储的方法按正则扫描：接入 20 个（`exit`、`move`、`dropCell`、`assign`、`lwrite`、`swapWriteLoc`、`push`、`pop`、`clearVec`、`reserveVec`、`truncateVec`、`insertVec`、`removeVec`、`tend`、`drainAt`、`use`、`take`、`compoundAssign`、`slotPut`、`slotTake`），不接入 11 个并各写理由（`normalizeWeakSlot`、`fenceEnter`、`finishHandleDestroy`、`decl`、`allocStack`、`stackRestore`、`moveField`、`dropValue`、`dynOf`、`indexAt`、`unbox`）；`store` / `indexSet` / `lwriteDyn` 没有直接写，经 `lwrite` / `assign` 过关口 | §2.7.2 表的实际落点；`SlotBuf.put` / `take` 从 `builtin` 里拆成 `slotPut` / `slotTake` 以便登记 |
| 围栏入口 | `rt.fenceEnter` 不另开作用域，令牌挂在紧随其前的 `rt.enter()` 那一层（`gen` 的 `block(b, null, roots)`）；出口审计在 `exit` 的单元析构循环之后 | §2.7.1 |
| `FENCE_ESCAPE` | `ViolationKind` 新增，走 `corpus.ts` 的 `BAD`（`violation` 一类），不改规范（J4） | §10 J4 |
| 编译期围栏栈 | `gen.ts` 的 `fenceStack`（`Set<string>[]`，`RcheckStmt` 入栈出栈，`finally` 弹出）；`gp` 改名 `gpPlain`，新的 `gp` 先处理 `RcheckGuard`；根名不在栈里 → `Unsupported`（FC-5） | §2.9 |

---

## 附录 F：Batch 3 实施记录（`claude-code`，2026-11-16；`T-20261116-s2-2-3-batch3`）

| 项 | 实现口径 | 与正文的关系 |
| :-- | :--- | :--- |
| **D140 围栏归属** | 每个围栏帧的令牌 `FenceToken` 记 `roots`（根单元）与 `outstanding`（这一层发出、尚未释放的 guard 数）；`fenceBorrow` 由内向外找作用域栈上第一个把该根单元列在清单里的围栏，guard 记 `token`，`dropGuard` 从同一令牌减；`exit` 在本层析构之后查 `outstanding !== 0`。口径与检查器 `E0227` 的“所属围栏”（`ownership_checker.ts` 的 `fences` 由内向外找第一个清单含该根的围栏）一致。`Cell.rbc` 只给 `writeGate` 用，不参与审计。找不到令牌（闭包体在围栏外被调用等）时 guard 的 `token` 为 null，不参与审计 | 修订 §2.7.1 第三步与 FC-17 |
| **D141 补漏** | `pushStr` / `clearStr` 过 `writeGate`；FC-16 源码扫描的正则补 `\.sb = `；`gateRoot` 里“单元目标存引用就没有根”只是防御（引用绑定的单元上 `rbc` 恒为 0） | 补 §2.7.2 接入表 |
| **句柄表状态** | `HandleTable.state`：`Open` → `Destroying` → `Drained`；`pending`：销毁期工作集（尚未处理的表项序号，只减不增） | §2.3 “表状态”、§2.8 |
| **`destroyHandleTable`** | 进入时把全部 `Live` 与 `Deferred` 表项放进工作集，按序号升序逐项 `destroyEntry`（先移出工作集再动手）；计数为 0 → `gen++`（`Deferred` 不重复）、合成析构、释放；计数非 0 → 记轻微事件（严格模式抛 `HANDLE_DESTROY_WITH_LIVE_GUARD`）、`gen++`、不析构，状态保持 `Deferred`，之后不补做；工作集清空后 `Drained`。只在 `jrt_tests` 里调用（J5） | §2.8 |
| **销毁期其余规则** | `newHandle` 在非 `Open` 抛 `HANDLE_POOL_DESTROYING`（FC-8）；`dropGuard` 在非 `Open` 只减计数；`dropMainHandle` 在非 `Open`：目标仍在工作集 → `destroyEntry`，否则静默忽略；`get` / `get_mut` / `is_borrowed` 对已失效的**主柄**在非 `Open` 得 `Invalid` / `false`（`Open` 时仍是 `UAF`，FC-7）；`==` 因表项状态不再 `Live` 自然全相等 | §2.5、§2.8 |
| **D142 `null` 哈希** | `valHash` 的 `null`（JS `null`，可空类型的空值）返回 `0xffffffff`；`undefined`（`void`）保持 FNV 基值，两者不混；非空值的哈希本来就是内层哈希，不加标签 | next/01 §1.2 第 2 条“可空类型 `T?`” |


---

## 附录 G：S2.2-4 实施记录（`claude-code`，2026-11-17；`T-20261116-s2-2-4-matrix-fuzz-corpus`）

### G.1 `NV-1`～`NV-11` 逐格结论

“测试”列是设计卡 §7.4 要求的 `jrt` 层断言（Batch 1 / 2 已落在 `exec_tests.ts`）；“全量执行”列是 `S2.2-4` 第 4 项：语料里同规则族的反例经 `ref_exec --neg` 绕过检查器送进 `jrt`（规则族的捕获 / 未捕获数见任务日志 §5）。数字都是终态提交上的实测。

| 格 | 期望后果 | 测试（`exec_tests.ts`） | 全量执行与零参数探针 | 结论 |
| :--- | :--- | :--- | :--- | :--- |
| `NV-1` | `RBV`，在 `clear` 处 | `NV-1 / NV-2` | `E0202` 围栏根锁族捕获 `RUNTIME_BORROW_VIOLATION` 17 个；`E0202-N56`（循环里 `clear` 撞上一轮 guard）驱动合成的下标先越界，零参数探针 `p03` 得 `RBV` | 与期望一致 |
| `NV-2` | `RBV` | 同上 | 同上；`E0202-N52`、`N58`（经 `val` 解构 / `own` 捕获携带 guard）`jrt` 不支持该构造，不可执行，登记 `D147` | 与期望一致；3 个反例待 `D147` |
| `NV-3` | `FENCE_ESCAPE`（J4 取 A） | `NV-3 / NV-4` | `E0227` 族 `FENCE_ESCAPE` 28 个；`E0227-N3`（闭包带出）零参数探针 `p04` 得 `UAF`，也算捕获 | 与期望一致 |
| `NV-4` | 同 `NV-3` | 同上 | `E0227-N11` 全量得 `FENCE_ESCAPE`；`E0227-N20`、`N30`（驱动合成的下标越界先于后果）的零参数探针 `p02`、`p08` 得 `FENCE_ESCAPE` | 与期望一致 |
| `NV-5` | `Deferred` + 轻微事件，无违例 | `NV-5 / NV-6 / …` | `E0202-N24`～`N34`、`N38`、`N45`、`N46` 共 14 个只得轻微事件（`TestOutcome.minor`） | 与期望一致；轻微事件单列，不算捕获也不算干净 |
| `NV-6` | `Deferred`，调用方析构 guard 时补做析构，无违例 | 同上 | 同上族 | 与期望一致 |
| `NV-7` | `DOUBLE_DROP` | 同上 | `E0211` 族 `DOUBLE_DROP` 等 2 个；`E0211-N21`～`N23`（经 guard 调 `own self`）示例里没有后续读，无后果；零参数探针 `p01` 加后续读得 `READ_MOVED` | 与期望一致；反例写法没有触发点 |
| `NV-8` | `READ_MOVED` | 同上 | `E0201` 族 `READ_MOVED` 23 个 | 与期望一致 |
| `NV-9` | `illtyped`（FC-9） | `NV-9` | `E0326-N1` 得 `illtyped`；**元组位 `(i64, borrow(mut) T)`（`E0326-N3`，探针 `p05`）跑通无后果**，裸位 `p05b`、结构体字段位 `p05c` 都得 `illtyped` | 裸位 / 字段位与期望一致；元组位是 `jrt` 缺口，登记 `D146` |
| `NV-10a` | `RBV`，在写入处 | `NV-10a` | 新增语料反例 `E0106-N25`（围栏通道只读 guard 写字段），绕过检查器得 `RBV`（`--neg` 里归捕获） | 与期望一致 |
| `NV-10b` | 无内存后果 | `NV-10b` | `E0106-N5`～`N12`、`N21`～`N24` 共 12 个（句柄通道 / 形参 `mut` 授权）均无后果 | 记“静态规则无对应内存后果”，不是缺口 |
| `NV-11` | `Deferred` + 轻微事件 | `NV-11`（用 `heap fn`） | `E0202-N63`（栈闭包 `own` 捕获）`jrt` 不支持，不可执行，登记 `D147` | 测试用 `heap fn` 覆盖；语料反例待 `D147` |

### G.2 未捕获反例的归类（总计划 §5 口径）

`ref_exec --neg` 的 202 个反例里：捕获 103、轻微事件 14、别的故障（驱动合成的下标越界先于后果）8、无后果 56（含 `A11-N2`：检查器接受、期望的就是运行期 `HandleError.Invalid`，由 35 号 `rt=A11-N2` 断言）、不可执行 21，门禁拦下未执行 7。未捕获的逐类判断见任务日志 §5：**没有一类是“规则过严”**；归为“静态规则无对应内存后果”（类型层 / 形态层规则、告警、句柄通道只读 guard 写）的是主体；“反例写法没有触发点”的 `E0211-N21`～`N23`、`E0202-N56` 等用零参数探针核实 `jrt` 能捕获；“`jrt` 缺口”只有 `D146`（元组载体）和 `D147`（`val` 解构、栈闭包 `own` 捕获不可执行）两项，已登记，没有改规则也没有改 `jrt` 语义。

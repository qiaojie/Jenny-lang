# 阶段 0–3 独立评审处置计划

> **状态**：进行中（2026-10-26）。§2 的无需拍板项随本计划执行；§3 的裁定单**等用户拍板**，拍板前不改相关规范条文。
> **来源**：[阶段报告独立评审](../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md)（`54c0f4a`），主线逐条对照规范原文复核（2026-10-26 会话）。
> **计划上级**：[vNext 存储域成熟化计划](./vnext_domain_maturation_plan.md)。阶段 1、2b、3 的口径改为“主体工作完成，独立验收未通过”；本计划的 §3 全部关闭并做全卷复审之前，不推进阶段 4，不升任何候选卷为现行。

---

## 1. 复核结论

| 评审项 | 复核 | 去向 |
| :--- | :--- | :--- |
| B1 非结构化分离任务的借用 / `mut` 写回悬垂 | 成立，根因更基础：`Fiber` 值没有 Origin，判定表第 10 行只看帧是否 `Send`；`fiber.spawn_local` 不做任何检查，传入调用方局部 `String` 的 `str` 视图即可构造反例 | §3 |
| B2 GC 两遍清扫中原生字段悬垂 | 成立（next/03 §6.4 第一遍同时执行用户钩子与 `finalize_fn` 的原生释放） | §3 |
| B3 句柄表销毁后泄漏 guard 解锁 | 成立（next/05 §2.2.1 第 2 条承认 guard 存活，第 5 条仍释放表） | §3 |
| B4 arena 多来源直通返回 | 成立，属条文写漏（单数“实参的域”） | §3 |
| M1 arena 读者计数溢出 | 成立；next/05 对同一问题写为“不可达，已接受边界”，两卷须同一口径 | §3 |
| M2 `ArenaStorable` 等式与冻结 `Vec` 矛盾 | 成立；§6.4 结构归纳已是正确定义，只需改等式表述 | §2 |
| M3 `arena str` 24B 未同步到通用 ABI 条文 | 成立；`arena str` 布局已拍板（第十轮），属同步 | §2 |
| M4 “完成 / 门禁 ✅”过强 | 成立 | §2 |
| M5 `type_id` 唯一性 | 成立 | §3 |
| M6 sim 与 `ctx.spawn` 推导集规则冲突 | 成立 | §3 |
| M7 Send/Sync 判定表缺 `arena(mut)` 与 `shared(atomic, weak)` 行 | 成立；结论已由现有条文确定（`arena(mut)` 同属域绑定；§6.5 已写 weak 为 `Send + Sync`），属补行 | §2 |
| M8 ErrorTrace 原样再抛判定 | 成立；只影响轨迹质量，不涉内存安全 | §3 |
| M9 `mut` 写回在取消状态机中的位置 | 成立；写回位置是 L0 次序选择 | §3 |
| M10 diagnostics 测试 88 !== 25 | 现象成立、诊断不成立：Linux 下 13/13 通过；88 = 未排除 `registry.gen.ts` 时的计数。根因是 `relative()` 在 Windows 返回反斜杠，与正斜杠常量比较失败 | §2 |
| N1 文档债务 | 成立 | §2 |
| N2 隐含设计边界 | 是否“接受”须用户裁定 | §3 |
| N3 core/04 残留旧文 | 成立 | §2 |
| N4 next/02 更名与汇总不一致 | 成立 | §2 |
| N5 / N6 `spec_audit` 与证据层级的读法 | 成立 | §2（阶段报告勘误） |

---

## 2. 无需拍板项（本计划执行）

判据：只做路径 bug 修复、台账与口径更正，或把**已拍板**的结论同步到遗漏的条文，不新增、不改变语言规则。

| # | 事项 | 落点 |
| :-: | :--- | :--- |
| F1 | 诊断 / 属性登记扫描的相对路径统一为正斜杠；测试补断言“路径无反斜杠、生成物不参与扫描” | `compiler/src/{diagnostics,attributes}/registry_sync.ts`、`compiler/tests/diagnostics/` |
| F2 | N3：`raise` 表“载荷 own 移动”改为按载荷特征（平凡值按位、节点 `own` 移交）；附录 A 删除的 F4 残留；`ErrorTrace` 约束句“16B 平凡值”与节点错误 `UniqueMove` 对齐 | core/04 |
| F3 | N4：§0 新增标签 `Sync` → `Lock`；§5.1 第 4 点补 `FiberScope.spawn_parallel` 只读借用捕获；§9 `TaskError` 补 `ContextClosed` / `NoContext` | next/02 |
| F4 | M7：判定表第 3 行补 `arena(mut) U` / `arena(mut, 'a) U`，第 7″ 行补 `shared(atomic, weak) U` | next/02 §5.1 |
| F5 | M2：`ArenaStorable` 改为“存储形态”谓词，以 §6.4 结构归纳为准，冻结 `Vec<U>` 按搬入后的形态判定 | next/04 |
| F6 | M3：通用条文区分普通 `arena T`（边界 16B、品牌字段 8B）与 `arena str`（边界 24B、品牌字段 16B），附录 D.9 补一档 | next/04 |
| F7 | N1：页首“验证状态：全卷草案”与“成熟度：候选”并存（next/04、05、07）改为一致口径；core/00、next/03 §10 等陈旧叙述按现行结论改写或标注；成熟化计划页首阶段 | 各卷页首、core/00、next/03、成熟化计划 |
| F8 | 台账登记：B1–B4、M1–M10、N1–N4 新增条目；重开 GC-R6、08/D-2；修正 13 号推演“全部已修”的小节标题口径 | `defect_ledger.md` |
| F9 | 阶段报告勘误：完成口径、测试平台限定、`spec_audit` 读法（N5/N6）；MEMORY 同步 | 阶段报告、`MEMORY.md` |

提交：F1 一条 `feat(compiler)`；F2–F8 一条 `docs(spec)`；F9 与落地日志一条 `docs:`。

---

## 3. 裁定单（等用户拍板）

| # | 事项 | 建议 | 理由 / 代价 |
| :-: | :--- | :--- | :--- |
| D-1（B1） | 非结构化任务的借用生命期 | **`Fiber` 值携带其借用实参的 Origin**：调用 `async fn` 时，默认只读形参与 `mut` 形参的实参并入所得 `Fiber` 值的 Origin，`IsView(Fiber)` 随之为真；直接 `.await` 不受影响（Origin 在同一语句内用完）；交给 `fiber.spawn_local` / `ctx.spawn` / `pool.spawn_parallel` 等同存储，借用实参的 `Fiber` 报 `E0205`，提示改 `own` 传参或用 `fiber.scope`；`fiber.scope` 维持现有受控例外 | 复用 core/03 Origin 演算，不新增机制；分离、`cancel()`、上下文关闭与 `mut` 写回目标的悬垂一并消除。代价：非结构化任务只能接收 `own` 或平凡值参数；判定表第 10 行改为 `IsView` 优先 |
| D-2（B2） | GC 终结次序 | **三遍**：全部用户钩子 → 全部原生资源释放（`finalize_fn`）→ 托管内存回收 | 维持“同轮白对象钩子期间完整可读”的承诺；备选“静态禁止钩子跨白对象读字段”无法静态判定（白对象集合是运行期的） |
| D-3（B3） | 句柄表销毁遇存活 guard | **abort**（读者 / 写者计数非零即 abort，定名待登记），删除“泄漏 + 诊断”分支 | 与 arena 销毁遇读者计数非零即 abort（`ARENA_BORROW_VIOLATION`）同一口径；备选“表与泄漏 guard 同寿”要给表加引用计数，扩大机制 |
| D-4（B4） | arena 直通返回的计数交接 | 返回 Origin 并集中**每个** arena 形参的实参域都按 §4.2 协议取 / 放计数；非 arena 来源的路径保守持有全部 arena 来源，误 abort 面登记为已接受边界 | 条文从单数推广为并集，协议本身不变 |
| D-5（M1） | 读者计数上限 | **到上限再递增即 abort**，arena 与 handle 两卷同一规则；删除 next/05“不可达，已接受边界”的表述 | 一次比较的成本；“不可达”不是证明，计数回绕到 0 会让销毁检查放过存活视图 |
| D-6（M5） | `type_id` 唯一性 | 规定为**全程序唯一序号**，由链接期统一分配；分离编译 / 动态库边界在阶段 4 FFI 专章补，期间登记为前提 | 句柄跨类型复用的安全论证以此为前提，不能留成隐含 |
| D-7（M6） | sim 上下文的 `ctx.spawn` | `ctx.spawn` 的“不限推导集”限定为非 sim 目标；目标模式是运行期值，故投到 sim 上下文时**运行期检查帧的推导集标记**，违者返回 `TaskError`（新增变体，定名待登记） | 静态无法区分目标模式；备选“sim 只接受 `fiber.spawn_local`”更简单，但会禁止仿真测试中的跨上下文投递 |
| D-8（M8） | ErrorTrace 原样再抛 | 改为按**到达定义**追踪：`catch` 绑定的值经 `own` 移交或 `TrivialCopy` 复制得到、中途未被覆写的局部，均视为同一错误；覆写与分支合流按常规数据流杀死 / 合并 | 只影响诊断质量；也可接受为边界，但当前规则对平凡错误的常见写法误判 |
| D-9（M9） | 取消路径上 `mut` 写回的位置 | 写在 (b) 局部析构**之后**、(c) 释放帧之前；正常 / 错误出口同理（全部局部析构后、返回前） | 局部的析构钩子可能仍借用该形参，写回须在其后。若 D-1 采纳，非结构化任务不再有 `mut` 实参，此条只剩 `.await` 与 `fiber.scope` 路径 |
| D-10（N2） | 四条隐含边界 | 建议逐条列为“已接受 / 待实测”：① 不挂起不检查取消的子任务使等待方无限等待；② arena 非 arena 路径持实参域的误 abort；③ 平凡 arena 对象只读传参按值复制（快照语义，`O(sizeof(T))`）；④ 无线程池宿主上 `default_pool()` 的行为（建议改返回 `WorkPool ! TaskError`） | ①②③ 是有意取舍的代价，应写明；④ 是签名缺口，建议改签名 |


## 4. 裁定单复审意见

### 4.1. 总体结论

**不建议将 §3 原样整单拍板**。各项处置的大方向基本正确，但 D-1、D-2、D-4 尚未形成完整的安全闭环；D-6 必须限定当前结论的适用范围。其余各项可在补全本文所列规则后采纳。

| 裁定 | 复核结论 | 处置建议 |
| :--- | :--- | :--- |
| D-1 非结构化任务的借用生命期 | **需修订** | 能堵住 B1 原反例，但 `Fiber` 的视图 / Origin 判定不完整；另有异步返回视图缺口 |
| D-2 GC 三遍终结 | **需修订** | 三遍是正确骨架，但用户钩子及嵌套字段析构仍可提前释放原生资源 |
| D-3 句柄表销毁遇存活 guard | **可采纳** | 补销毁期间新增 guard 的复查位置 |
| D-4 arena 多来源直通返回 | **需改方案** | Origin 变量根集合不等于实际 arena 域集合，仅改成实参域并集仍会漏持计数 |
| D-5 读者计数上限 | **可采纳** | 补 handle 写者哨兵、最大读者数及失败通道规则 |
| D-6 `type_id` 唯一性 | **限定范围后可采纳** | 静态整程序可由链接期分配；分离编译与动态库不能不加区分地全部推迟 |
| D-7 sim 的 `ctx.spawn` | **可采纳** | 补运行期推导集元数据、接纳点检查及拒绝后的所有权语义 |
| D-8 ErrorTrace 到达定义 | **可采纳** | 把“合并”精确定义为当前 `catch` 实例的保守 must 规则 |
| D-9 取消路径 `mut` 写回 | **可采纳** | 写回次序正确，补正常 / 错误路径的完成发布顺序 |
| D-10 隐含边界 | **部分采纳** | ①③④可采纳；②随 D-4 一并修订 |

---

### 4.2. 需要修订后再拍板的裁定

#### 4.2.1 D-1：`Fiber` 携带 Origin 的方向可行，但规则尚未闭合

原建议见 `docs/plan/stage_report_review_followup.md:59`。禁止带外部借用的 `Fiber` 进入非结构化投递，能够关闭 B1 中“调用方帧或堆对象先死亡”的反例，也无需给 `CompletionFuture` 再增加一套实参借用 Origin。但目前还有两层缺口。

#### A. `IsView(Fiber)` 的类型层 / 值层含义未定义

现行 `IsView` 是类型谓词，Origin 主要为视图表达式计算：

- `docs/design/specs/core/03_views_and_origin.md:18-26`：`fn` 类型保守视为视图，零捕获豁免只在构造点判定；
- `docs/design/specs/core/03_views_and_origin.md:40-51`：Origin 的根变量集合及字段传播；
- `docs/design/specs/next/02_concurrency_and_fiber.md:39`：`Fiber` 当前是 `UniqueMove` owning 句柄。

落地时必须明确：

1. 是由具体帧类型静态携带“含借用参数”标记，还是由 `Fiber` 值携带值级 Origin；
2. 经函数形参、返回值、泛型或分离编译擦除后，无法证明无借用时如何保守拒绝；
3. `self`、默认只读形参和所有 `mut` 形参均纳入；`mut` 即使是平凡值也纳入，因为存在写回目标；
4. 默认平凡值复制不产生外部借用，仅为 `{Static}` 的来源不阻止投递；
5. `Send(Fiber)` 的静态类型检查与该值的非静态 Origin 检查如何叠加，不能相互替代；
6. `fiber.scope` 的既有受控例外保持不变，不被新禁令误伤。

#### B. 新发现：异步函数返回按值进帧形参的视图会悬垂

通用 Origin 规则允许返回借自形参的视图，见 `docs/design/specs/core/03_views_and_origin.md:74-80`；但 `String`、大值形参以及所有 `mut` 形参会按值搬入被调帧，见 `docs/design/specs/next/02_concurrency_and_fiber.md:58-60`。

```jenny fragment
async fn first(mut s: String) -> str {
    return s.as_str()
}

val v = first(mut text).await
// v 可能指向已释放子帧中的 String / SSO 副本，而非 text
```

`E0712` 只覆盖视图跨 `.await`，不覆盖该出口路径。因此，D-1 中“直接 `.await` 不受影响”只能用于描述 B1 的借用实参生命期，不能作为普遍结论。

**建议**：另立台账项；禁止异步函数返回指向按值进帧形参的视图，或另行规定能够保证返回视图重指向调用方最终位置的机制。默认 `String`、大值形参和 `mut` 形参均须覆盖。

#### 4.2.2 D-2：三遍次序不足以保证“同轮白对象完整可读”

原建议见 `docs/plan/stage_report_review_followup.md:60`。将自动原生释放推迟到全部用户钩子之后，是修复 B2 的必要方向；但按现行析构规则，仍有两条路径会打穿三遍协议。

#### A. 用户钩子可以在第一遍主动释放原生字段

现行规则允许：

- 在 `drop` 内 `own self.f` 或 `drop self.f`；
- 经 `mut self` 方法间接整体覆写 `self`，从而析构旧字段；
- 对 `heap?` / `Option` 使用 `.take()`，以及对 owning 容器执行破坏性修改。

依据见 `docs/design/specs/core/02_ownership_and_borrowing.md:137-142`、`docs/design/specs/core/02_ownership_and_borrowing.md:148-150`、`docs/design/specs/core/02_ownership_and_borrowing.md:174-178`。

```jenny fragment
impl A {
    pub fn drop(own self) -> void {
        drop self.native
    }
}
```

若 A、B 是同轮白对象死环，先执行 A 的钩子后，`A.native` 已经释放；随后 B 的钩子读取 `self.a.native.value`，仍会发生 B2 的同类 UAF。第二遍跳过已移出字段无法追溯修复。

#### B. 第二遍若复用普通合成析构，仍会运行用户代码

core/02 的合成析构是“用户钩子 → 逆序析构剩余字段”，字段自身也可定义用户 `drop`。因此，白对象的独占原生子对象、容器元素若仍带用户钩子，第二遍执行其完整析构时仍可能读取其他已做原生释放的白对象。

现行快路径与清扫中的 `finalize_fn` 描述见 `docs/design/specs/next/03_gc_and_managed_heap.md:313-345`、`docs/design/specs/next/03_gc_and_managed_heap.md:486-493`，尚未把“纯原生释放”与“完整用户析构”严格区分。

**建议将 D-2 扩成完整终结协议，而不只修改遍数：**

1. 标记结束后、任何钩子运行前冻结白集合 W；三遍始终操作同一个 W，不重新标记、不复活；
2. 明确第一遍覆盖的“终结闭包用户钩子”范围，包括顶层白对象及其独占原生子图 / 容器元素；
3. 若保留“完整可读”承诺，静态禁止这些钩子释放、覆写或破坏性修改 owning 字段，并覆盖经方法调用间接实施的路径；
4. 第二遍使用**不执行任何用户代码的纯原生 teardown**，不得复用会调用字段用户钩子的普通完整析构；
5. 快路径与清扫路径拆分并统一“用户钩子 / 原生 teardown”职责，二者互斥，钩子和原生释放均 exactly-once；
6. 终结期重入、宿主释放失败或 panic 的语义明确为违约 / abort，不留半终结对象到下一轮重试；
7. 在任何用户钩子前统一失效 W 的全部弱项，保证对 W 的弱升级恒为 `null`，消除逐对象失效与既有推演结论的冲突。

#### 4.2.3 D-4：Origin 并集不等于实际 arena 域并集

原建议见 `docs/plan/stage_report_review_followup.md:62`。当前 Origin 传播的是**变量根**：

- `Origin(x.field) = Origin(x)`，见 `docs/design/specs/core/03_views_and_origin.md:45-49`；
- arena 的实际来源由沿途胖指针 `(idx, gen)` 决定；
- arena 对象允许保存同域或他域的 `arena U`，见 `docs/design/specs/next/04_arena.md:473-485`。

```jenny fragment
fn second_name(x: arena Node) -> str {
    return x.child.name
    // x 属于域 A，x.child 可以属于域 B；返回的 str 实际来自 B
}
```

D-4 只会持有实参 `x` 的域 A，域 B 仍可销毁，返回的普通 `str` 随后失去保护。经 `NodeRef { n: arena Node }`、容器或泛型参数间接取得 arena 时，问题更明显。

条件分支本身反而不是根本问题：若所有可能来源都能静态映射到直接实参，调用方可以保守持有全部候选域，无需知道实际走了哪条分支。

**建议二选一写全：**

1. 在实际经 arena 解引用产生视图时，按该次解引用的 `(idx, gen)` 取计数，并规定计数义务随返回视图隐藏交接；或
2. 保留调用方并集协议，但限制返回路径：每个可能返回的 arena 派生视图必须能静态映射到直接实参域；跨越不受同品牌约束的 arena 指针、间接参数等情形必须拒绝或另走动态交接通道。

若保留现协议，还须补充：实参只求值一次并保存 `(idx, gen)`；同一域重复出现时的计数 / 去重规则；覆盖 `arena str → str`；仅成功返回视图时接手，错误出口不接手。现行单域交接条文见 `docs/design/specs/next/04_arena.md:302-317`。

---

### 4.3. 可采纳但须补全的裁定

#### 4.3.1 D-3：句柄表销毁遇存活 guard abort

abort 与 arena 的销毁冲突口径一致，也避免给句柄表新增引用计数和同寿机制，方向合理。成功 `get()` / `get_mut()` 产生的 guard 均由表项计数覆盖，guard 藏入字段、容器或闭包不会脱离该计数。

但销毁钩子仍可对未处理表项调用 `get()` / `get_mut()`，所以不能只检查入口快照。建议：

1. 进入 `Destroying` 时先扫描全部占用表项；已有非零计数则立即 abort，避免先运行部分用户钩子；
2. 每个表项执行 `gen++` 前再次检查计数，捕获前面钩子新产生且仍存活的 guard；
3. 非零即终止进程，不再执行释放句柄表；abort 路径无需解锁；
4. 同步改写“泄漏表项”总结及相关推演。

依据见 `docs/design/specs/next/05_handle_and_runtime_borrow.md:131-142`。

#### 4.3.2 D-5：读者计数溢出 abort

防止计数回绕到 0 的方向合理，但 arena 与 handle 不能只写成字面相同的一条规则：

- arena 可规定当前值为 `u32::MAX` 时再递增即 abort，明确 MAX 本身是否可用；
- handle 的 `-1` 表示写者。若物理编码为 `u32::MAX`，该值已是指哨兵，最大读者数只能是 `u32::MAX-1`；借用冲突检查应先于溢出判断；
- next/05 当前规定 handle 通道“一切失败”返回 `HandleError`，见 `docs/design/specs/next/05_handle_and_runtime_borrow.md:179-187`。须明确计数溢出是该总则的 abort 例外并登记 panic，或为 handle 增加溢出错误变体；
- 规则覆盖所有取计数点，包括普通 `get()`、arena 派生视图和参数返回交接。

#### 4.3.3 D-6：`type_id` 全程序唯一序号

对静态链接的整程序，链接期统一分配可以成立，但至少须立即定义：

1. 唯一单位是每个具体载荷类型 / 泛型单态化实例，而不是泛型定义；
2. 不同模块中的同一实例合并为同一个 ID，不同实例必须不同；
3. `type_id` 是链接期常量 / 重定位值，不再笼统称为“编译期常量”；
4. 可分配数量超过 `u32` 时构建失败，不得回绕；
5. GC 若按同一 ID 检索 `trace_fn`，类型描述符也须遵守相同合并规则。

动态库各自链接、各自分配时，不能天然获得全程序唯一性。即使句柄值不跨 FFI，只要动态库共享当前域的句柄表，分别分配的 ID 仍可能碰撞。

**建议**：本切片关闭跨模块、泛型实例和静态分离编译规则；动态库则二选一：

- 明确规定阶段 4 前动态库不得共享 Jenny 句柄表 / 运行时域，并将其列为范围限制；或
- 现在定义跨动态库的全局注册、保留段或碰撞检测协议。

若动态库协议留到阶段 4，M5 应标为“静态整程序部分闭合，动态库前提未闭合”，不能整体销项。相关安全依赖见 `docs/design/specs/next/05_handle_and_runtime_borrow.md:99-129`。

#### 4.3.4 D-7：sim 上下文的运行期推导集检查

运行期检查方案合理，`ctx.spawn` 已有 `! TaskError` 通道，无需改变结果类型。落地时须明确：

1. 检查执行于 `SyncContext.spawn` 的入队接纳点，读取目标上下文的实际模式，并在入队及任务体首次步进前完成；
2. 冷 `Fiber` 携带可运行期读取的完整传递推导集标记；模块编译产物中的静态推导元数据不自动等于运行时可读；
3. 拒绝时不入队、不执行任务体、不产生 `CompletionFuture` 或未观察错误事件；被消费的冷 Fiber 按普通所有权规则销毁；
4. sim 检查清单是 `IO / Net / FileSystem / Env / Process / Unsafe`，不是 WorkStealing 的 `AllocGC / AllocHandle / AccessDomainLocal` 清单；
5. 新 `TaskError` 变体同步加入定义与汇总。

现有入口和 sim 约束见 `docs/design/specs/next/02_concurrency_and_fiber.md:91-100`、`docs/design/specs/next/02_concurrency_and_fiber.md:121-149`。

#### 4.3.5 D-8：ErrorTrace 按到达定义追踪

该方案能同时修复“平凡错误复制被误判”和“覆写后仍沿旧名字链误判”，方向合理。建议把“同一错误”定义为**当前 `catch` 动态实例的局部来源关系**，而不是值相等、变量名相同或错误值携带轨迹：

1. 来源种子是当前 `catch` 动态实例；
2. `TrivialCopy` 复制让原绑定与新绑定都保留同一来源，不复制轨迹、不新建层；
3. `own` 移交将来源从旧绑定杀死并赋给新绑定；`parent: own err` 仍按既有 `WRAP` 规则处理；
4. 覆写先杀死旧到达定义，再采用 RHS 的来源；若 RHS 仍来自同一 `catch`，可重新获得来源；
5. phi 采用保守 must 规则：所有到达定义均属于同一个当前 `catch` 实例才记 `RERAISE`；任一路径不是该来源，或混合不同 `catch` 来源，统一记 `RERAISE_STORED`。不合并运行期轨迹帧序列；
6. 分析限定为过程内、局部绑定之间。普通函数实参 / 返回、字段、容器元素和手工 `Result` 存储默认断开来源；语言内建错误返回、`?`、`.await?` 仍按原规则处理；
7. `catch` 正常结束清空该层后，即使局部副本仍存活，再抛也只能是 `RERAISE_STORED`；嵌套 `catch` 不得绕过层栈续接外层轨迹；
8. 若不准备扩大 `format_with_trace()` 的读取范围，明确该来源分析只用于再抛分类，不改变现有读取 API。

现行规则见 `docs/design/specs/core/04_errors_and_effects.md:100-122`。

#### 4.3.6 D-9：取消路径上的 `mut` 写回

“局部析构之后、帧释放之前”是正确次序，因为局部析构钩子仍可能读取或借用该形参。建议具体化为：

- 取消：`a′ 等待子帧终止 → b 局部析构 → b′ mut 写回 → c 置取消态、摘根、释放帧`；
- 正常 / 错误：先物化并保活结果或错误值，再析构局部、写回，最后才发布完成 / 恢复等待方并释放帧；
- 写回是把当前形参值移回已移出的调用方槽位，不是对旧值再做普通覆写或析构；
- 规定多个 `mut` 形参的写回顺序；嵌套取消按内层到外层逐帧写回；
- 对抗例覆盖正常、错误、主动 `cancel()`、上下文关闭、首步前取消、嵌套取消，以及注销 CAS 失败后按正常完成恢复一次的路径，验证写回不重复、不遗漏。

现有取消步骤见 `docs/design/specs/next/02_concurrency_and_fiber.md:64-74`。

#### 4.3.7 D-10：隐含边界

1. **① 可列为已接受的活性边界**：取消是协作式的；不挂起且不调用 `check_alive` 的任务可令父取消、scope、`block_on`、`future.cancel()` 后的终止等待和上下文关闭无限等待。
2. **② 随 D-4 修订**：建议明确为“返回视图在该路径上不来自任何 arena 实参时，调用方仍保守持有全部候选域，直到返回视图死亡；其间销毁这些域可能误 abort”。关键是整个返回视图存活区间持计数，而非只在调用时取一次。
3. **③ 可列为已接受边界**：明确为调用入口的浅层按位复制，不是深拷贝对象图；内联字段成为快照，`arena U` / `handle U` 仍只是复制引用值。未消除时复制时间与临时栈空间均为 `O(sizeof(T))`，实际消除率及大对象成本归待实测。现行快照语义见 `docs/design/specs/next/04_arena.md:278-285`。
4. **④ 改签名合理**：`default_pool() -> WorkPool ! TaskError` 可由已经返回 `! TaskError` 的 `FiberScope.spawn_parallel` 直接传播。新增语义准确的变体，不要复用表示“无堆域上下文”的 `NoContext`；sim 的替代 `WorkPool` 仍应成功返回。现有签名见 `docs/design/specs/next/02_concurrency_and_fiber.md:121-143`。

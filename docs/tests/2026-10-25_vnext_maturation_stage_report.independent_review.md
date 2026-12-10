# vNext 存储域成熟化阶段报告 · 独立评审（2026-10-25）

> **评审对象**：[`2026-10-25_vnext_maturation_stage_report.md`](./2026-10-25_vnext_maturation_stage_report.md) 所列阶段 0–3 工作。
>
> **评审基线**：报告提交 `ab00a80`；对照[成熟化计划](../plan/archive/vnext_domain_maturation_plan.md)的准出门禁、[缺陷台账](../design/specs/tests/defect_ledger.md)、[14 号收敛回顾](../design/specs/tests/archive/14_vnext_convergence_review.md)及现行规范。
>
> **方法**：分域只读审查、构造对抗场景、核对台账与门禁，并独立复跑编译器测试、三项一致性检查、seed_10 与 `spec_audit`。未修改规范、编译器或阶段报告。
>
> **总体结论**：**工作量与多数账面记录真实，但不能据此确认阶段 0–3 整体验收完成。**阶段 0 基本完成；阶段 1、2b、3 更准确的口径是“裁定与文档切片已执行，纸面成熟验收未通过”。阶段 2a 标“部分”是正确的。独立复审新发现 **4 组阻塞级安全反例、10 组重要问题、6 组文档/边界问题**。

---

## 1. 完成状况判定

| 工作项 | 报告状态 | 独立判定 | 理由 |
| :--- | :--- | :--- | :--- |
| 阶段 0：台账与清障 | 完成 | **基本完成** | 台账与审计回写存在；但本次及 14 号回顾的新债务仍未全部入台账 |
| 阶段 1：基础层 | 完成 | **主体已执行，验收不通过** | P1 条目仍有未修/部分；Send/Sync 表缺新构造；标准测试套件有一项失败 |
| 阶段 2a：gc | 部分 | **状态准确，但 R6 不能核销** | 回收路线未定的披露准确；两遍清扫仍有原生资源 UAF，见 B2 |
| 阶段 2b：handle | 完成 | **主体完成，未达门禁** | A-14 仍待 GC；域销毁 guard 生命周期和 `type_id` 前提未闭合 |
| 阶段 3A：arena / new stack | 完成 | **裁定已执行，未达纸面成熟** | 多源计数、冻结 `Vec` 谓词、ABI、矩阵和多品牌未决；next/07 最接近门禁 |
| 阶段 3B–3D：并发与 ErrorTrace | 完成 | **规则已落地，0 🔴 结论不成立** | 非结构化分离引入借用与写回目标生命期漏洞；另有 sim 和轨迹判定缺口 |
| 阶段 4 / 5 | 未开始 | **准确** | 跨域/FFI 与跨卷收口确未开始 |

**对 14 号回顾的修正**：

- next/07 可视为最接近升级条件的卷，但升级前仍应清理页首并做全卷独立复审；
- next/05 不是“小修后可升”，A-14 与本次 B3 均是实质阻塞；
- next/04 的“跨卷矩阵无 🔬 ✅”和“实质成熟”不符合原文；
- next/02 的“修订后 0 🔴”和 next/03 的“R1–R7 复推 0 🔴”均需重开相应条目。

---

## 2. 阻塞级安全反例

### 🔴 B1. 非结构化任务分离后，借用参数和 `mut` 写回目标可先死亡

**涉及阶段**：3B / 3C；这是新增“丢弃 future 即分离”与既有 async 借用模型的交叉缺口。

冷 `Fiber` 在创建时打包参数：[`next/02:39`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。默认形参是只读借用，`heap T` 直接传指针：[`core/02:39-45`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)。但非结构化入口允许丢弃 future 分离任务，`cancel()` 也采用“取消并分离”：[`next/02:121-149`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

```jenny fragment
async fn read(p: heap Node) -> i64 {
    io.tick().await
    return p.value
}

async fn detach() -> void ! TaskError {
    val p = new heap Node { value: 1 }
    val done = fiber.spawn_local(own read(p))?
    drop done
    return                         // p 死亡，任务仍可能运行
}
```

`own f` 只移交 Fiber，不会把 `p` 变成子任务所有。`Send(heap Node)` 只证明跨域类型许可，不证明调用方与堆对象活得足够久。`fiber.spawn_local` 不查 `Send`，而 `SyncContext.spawn` / `WorkPool.spawn_parallel` 即使查 `Send` 也不能修复生命期问题。

同一根因击穿 `mut` 全出口写回：被调帧在出口向调用方位置写回，但分离后该位置可随调用方帧先销毁。帧固定只覆盖 `fiber.scope`，不覆盖自由投递：[`next/02:54-74`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

**必须裁定并补推演**：非结构化任务是否必须完全自包含、禁止借用参数与 `mut` 写回；或者分离操作是否必须等待任务终止。不能仅靠 `Send`、帧固定或错误钩子承接。直接 `.await` 与结构化 `fiber.scope` 可保留现有借用规则。

### 🔴 B2. GC 两遍清扫仍允许后续钩子读取已释放的原生字段

**涉及阶段**：2a，重开 GC-R6。

第一遍不仅执行用户钩子，还立即执行 `finalize_fn` 释放 `heap`、容器缓冲区、`String` 的部分；第二遍只延迟托管行/块回收：[`next/03:486-493`](../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)。

```jenny fragment
struct A {
    b: gc B
    native: heap Native
}
struct B {
    a: gc A
}
impl B {
    pub fn drop(own self) -> void {
        print(self.a.native.value)
    }
}
```

若 `A ↔ B` 是同轮白对象死环，先终结 A 后 `A.native` 已释放，再执行 B 的钩子仍可读 A 的托管载荷，却会经 `native` 触及已释放原生盒。`E0213` 不禁止这种读取。

06 号 S8 只验证“托管内存未回收”：[`06_gc_root_enumeration_dry_run.md:194-218`](../design/specs/tests/06_gc_root_enumeration_dry_run.md)，没有覆盖原生资源。

**修复方向**：若承诺“同轮白对象仍可读”，所有原生字段资源也必须延后到全部钩子结束后释放；可拆成“全部用户钩子 → 原生资源清理 → 托管内存回收”。否则必须明确禁止并静态拒绝跨白对象字段访问，不能保留当前两句相互矛盾的承诺。

### 🔴 B3. 句柄表销毁释放表本体后，泄漏 guard 仍会经 `idx` 解锁

**涉及阶段**：2b。

协议对非零借用计数的表项只 `gen++`、不析构对象并给泄漏诊断，但工作集清空后仍释放句柄表：[`next/05:131-142`](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)。guard 解锁依赖经 `idx` 重新定位表项：[`next/05:113`](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)。

因此，规范自己允许的“guard 被存入另一个对象或外部容器”场景中：

1. 域销毁保留对象并报告泄漏；
2. 表本体被释放；
3. guard 随后读取或析构解锁，经 `idx` 访问已释放表。

07 号 S8 只检查“对象不释放、有诊断”：[`07_handle_decisions_delta_dry_run.md:20`](../design/specs/tests/07_handle_decisions_delta_dry_run.md)，未推演表释放后的 guard 行为。

**修复方向**：有存活 guard 时域销毁直接 abort，或让表与泄漏 guard 同寿并保留可解锁表项；仅给泄漏诊断不足以保证内存安全。

### 🔴 B4. arena 参数直通返回只写了单域交接，多来源返回可能漏持计数

**涉及阶段**：3A；重开 08/D-2 的完整性。

`next/04` 只以单参数 `name_of(n)` 为例，反复使用单数“实参的域”：[`next/04:302-317`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)。通用 Origin 规则却允许多源并集：[`core/03:69-80`](../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)。

```jenny fragment
fn pick(x: arena A, y: arena B, use_y: bool) -> str {
    if use_y { return y.text }
    return x.text
}
```

若调用方只对 x 的域接计数，随后 y 域销毁便可能通过检查，而返回的普通 `str` 不再经代际号校验。静态可判的同函数情形应由 Origin 并集冻结拦截；本缺口针对需要运行期接管的通用交接路径。

**修复方向**：明确返回 Origin 并集中的**每个 arena 实参域**都按同一协议取/放计数，非 arena 路径可保守持有全部来源并登记误报边界；补条件分支、多域和 `arena str → str` 的对抗例。

---

## 3. 重要问题

### 🟠 M1. arena 读者计数 `u32` 没有溢出规则

表项读者数为 `u32`：[`next/04:232-244`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)，但递增没有 MAX 处置。回绕到 0 后，域销毁检查可通过，存活视图即失去保护。`gen` 已有“饱和即退役”，读者计数也应在 MAX 前拒绝递增并 abort，或采用等效防回绕规则。

### 🟠 M2. `ArenaStorable` 的形式定义与冻结 `Vec` 直接矛盾

规范同时写：

- `ArenaStorable(T) = ¬NeedsDrop(T) ∧ ¬GcTrace(T)`；
- 元素满足条件的冻结 `Vec<U>` 可存储。

见 [`next/04:92-97,491,549-553`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)。现行 `Vec<T>` 是 `UniqueMove`，因而必属 `NeedsDrop`：[`core/02:19-24`](../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)。按等式它必然被否定。

应区分“原值类型”与“冻结后的 arena 存储形态”：冻结搬入元素并释放原堆缓冲区后，域内形态才无析构义务。不能用一个原值谓词同时证明两种形态。

### 🟠 M3. `arena str` 的 24B/16B 布局未同步到通用 ABI 条文

`arena str` 自身定义为 24B、品牌字段 16B：[`next/04:493-516`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)，但通用条文仍写：

- 未品牌 `new arena` 一概为 16B：[`next/04:176-180`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)；
- “边界 ABI 恒 16B”：[`next/04:320-325,350-357`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)；
- 附录 D.9 仍只给 16B/8B 两档：[`next/04:721-736`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)。

应按普通 `arena T` 与 `arena str` 分别列边界和字段布局，不能保留全称 16B。

### 🟠 M4. 多个“完成/门禁 ✅”与原计划和原文不符

1. **2b**：计划明确 A-14 待 2a 后收口，且只允许 L2 项移实测档：[`vnext_domain_maturation_plan.md:17-23,81-84`](../plan/archive/vnext_domain_maturation_plan.md)。含 `gc` 字段析构是 L0 语义，不能用 deferred 豁免后给门禁① ✅。
2. **3A / next/04**：next/00 的 `arena dyn`、`arena T?`、`arena(mut) T?` 仍为 🔬：[`next/00:124-144`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)；多品牌仍明确未裁定：[`next/04:705-711,779`](../design/archive/v0.2-working-specs/specs/next/04_arena.md)。这些项未完整进入台账。
3. **阶段 1**：`01/🟠-4` 仍为 P1 未修，`SI-14` 为 P1/T 部分：[`defect_ledger.md:44,144`](../design/specs/tests/defect_ledger.md)。若决定转 T 阶段，应先改归属与完成口径，而不是保留 P1 同时宣称完成。

候选成熟度本身没有冒称“现行”；问题在于阶段“完成”和门禁评估比实际更强。

### 🟠 M5. 统一句柄表的 `type_id` 安全性依赖未规定的唯一性

`type_id: u32` 只被描述为“编译期常量”，但跨类型复用与 gen 回绕安全论证要求不同载荷类型绝不相撞：[`next/05:100-129`](../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)。07 号 S4 直接把“type_id 不等”当前提，没有证明它。

应规定全图唯一序号分配，或构建期碰撞检测；覆盖跨模块、泛型实例、分离编译和动态库边界。next/01 的 vtable `type_id` 唯一性仍是已知未决，不能拿来当已成立前提。

### 🟠 M6. `DeterministicSim` 与 `SyncContext.spawn` 的推导集规则冲突

- sim 禁止含 `IO/Net/FileSystem/Env/Process/Unsafe` 的函数，入口包括 `ctx.spawn`：[`next/02:91-100`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)；
- `ctx.spawn` 又写“目标有堆域，不限推导集”：[`next/02:129-142`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

同一个含 `Net` 且 `Send` 的帧投到 sim 上下文，按两条规则分别必须拒绝和接受。需要把“不限推导集”限定为非 sim，或定义运行期目标模式的检查/拒绝协议。

### 🟠 M7. Send/Sync“封闭判定表”仍缺新增形态

- 第 3 行只有 `arena U` / `arena('a) U`，没有 `arena(mut) U` / `arena(mut, 'a) U`；
- 第 7″行只有 `shared(atomic) U`，没有 `shared(atomic, weak) U`，而 §6.5 宣称所有模式的 weak 均为 `Send + Sync`。

见 [`next/02:305-327,435-448`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。按封闭原则，遇到这些构造应报内部错误而非默认放行，因此“封闭判定完成”不成立。

### 🟠 M8. ErrorTrace 原样再抛未覆盖平凡错误复制与绑定版本

规则只沿 `own` 名字链判断：[`core/04:100-122`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)。

- 无节点具名错误已是 `TrivialCopy`，`val e2 = err; raise e2` 是同一错误复制，却会被误判为 `RERAISE_STORED`；
- `var e2 = own err; e2 = make_other_error(); raise own e2` 中，名字在链上但当前值已更换，可能误保留旧轨迹。

应按绑定版本/到达定义追踪来源，并区分 `TrivialCopy` 的同值复制与 UniqueMove 移交；覆写、分支合流须杀死或合并来源。

### 🟠 M9. `mut` 写回没有进入取消状态机的明确步骤

§1.3 说每个出口写回，但取消算法只有递归取消、等待、析构、置取消态与释放帧：[`next/02:54-74`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。即使 B1 另行禁止借用分离，也仍需写明写回位于 `(a′)` 之后、局部析构和帧释放之前的哪一步，并覆盖正常、错误与取消三种 CFG 出口。

### 🟠 M10. 报告“编译器测试 8 套件全部通过”在独立复跑中不成立

`diagnostics` 第 4 项失败：

```text
AssertionError: 88 !== 25
compiler/tests/diagnostics/run_tests.ts:61
```

测试硬编码“现有 25 个名字”，当前实际为 88：[`compiler/tests/diagnostics/run_tests.ts:57-62`](../../compiler/tests/diagnostics/run_tests.ts)。`scanCompilerSources(files, reg) == []` 与 `diag-check` 均通过，说明这是**测试计数断言失修**，不是注册表引用失控；但标准套件仍为红色，报告不能写全部通过。

---

## 4. 文档与已接受边界

### 🟡 N1. 台账与文档债务未形成闭环

- 多品牌、next/00 arena 矩阵 🔬、页首验证状态、core/00 A-8 陈旧标记等未全部入台账；
- next/04、05、07 页首都同时存在“成熟度：候选”和“全卷草案”，报告只列了 05/07，漏了 04；
- core/00 仍有旧“四类复合根”叙述，next/03 §10 仍有“未启动 dry-run”和已作废的 `gc` 错误载荷场景；
- 07 号 S14 仍推演 `rcheck` 写借用，现行 `rcheck` 已只读；
- 成熟化计划页首仍写“当前阶段：阶段 1”。

这些不是全部新语义缺陷，但会直接影响门禁与后续实现者读法。

### 🟡 N2. 若干设计边界应正式列为“已接受/待实测”，而非留作隐含行为

1. 不挂起且不调用 `check_alive` 的子任务会让父帧取消、scope、`block_on` 和上下文关闭无限等待；
2. arena 非 arena 路径仍持实参域，可能产生可观察的误 abort；
3. 平凡 arena 对象只读传参按值复制，语义是快照而非普通借用，成本为 `O(sizeof(T))`；
4. `default_pool() -> WorkPool` 没有无线程池宿主的失败通道；
5. K/N 截断、同类型 gen 回绕串台、WorkStealing 首错不确定已披露，本评审不重复计为缺陷。

### 🟡 N3. core/04 有阶段 1 后的残留旧文

- `raise` 表仍写“载荷 own 移动”，与平凡值按位装入冲突：[`core/04:166-175`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)；
- 附录 A 仍有已删除的载荷槽清零 F4；
- ErrorTrace 仍称“16B 平凡值”，但 `AnyError`/节点错误已归为 `UniqueMove`：[`core/04:82-87,100-103`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)。

### 🟡 N4. next/02 的更名、使用点与错误汇总不一致

- §0 仍写新增 effect 标签 `Sync`，应随已拍板改为 `Lock`：[`next/02:18-24`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)；
- §5.1 说 `Sync` 只用于 shared 载荷和全局常量，但 `spawn_parallel` 只读借用也要求 `Sync`：[`next/02:258-261,303,330`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)；
- §9 `TaskError` 汇总漏 `ContextClosed` / `NoContext`：[`next/02:545-556`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)。

### 🟡 N5. `spec_audit` 数字不能被解释成成熟证明

本次数字与报告一致：D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 107。正确读法：

- D3 同时跑解析与语义/良构检查；next/04 `link` 是语义失败，不只是“文法缺口”；
- D3f 24 是 24 个带诊断的片段，不是 24 个片段通过；
- D4/D5 是关键词原始命中，D5 还包含已解决文字，不能当作真实未决项数；
- D2 0 只证明诊断注册与引用一致。

### 🟡 N6. 报告数字口径可确认，但证据层级需区分

- `33eaba2` 至 `6874973` **含首尾**确为 55 个提交；常规双点区间为 54；
- `docs/design/specs` + `compiler` 变更文件确为 81；
- 报告自身的测试汇总仍是实现者自报，本次独立复跑才发现 diagnostics 失败。

---

## 5. 独立复验记录

| 项目 | 独立结果 |
| :--- | :--- |
| c1_gate | 6/6 通过 |
| grammar | 12/12 通过 |
| lexer | 28/28 通过 |
| naming | 6/6 通过 |
| parser | 30/30 通过 |
| sema | 50/50 通过 |
| surface | 24/24 通过 |
| diagnostics | **第 4 项失败（88 !== 25）** |
| `grammar-check` | 通过，132 产生式 |
| `diag-check` | 通过，89 码 / 8 别名 / 8 panic 名 |
| `attr-check` | 通过，10 属性 |
| seed_10 | 20/20 通过 |
| `spec_audit` | 数字与报告一致；解释见 N5 |

这些结果证明当前语法、生成物、诊断注册表及已有检查器大体稳定，**不能覆盖 B1–B4 的规范级生命期反例**。本次没有运行 GC/handle/arena 的 C99 原型，因为相应路线与语义尚未达到可实现闭环。

---

## 6. 建议处置顺序

### P0：先停止“完成/升现行”认定

1. 将阶段 1、2b、3 改为“主体工作完成，独立复审未通过”；保留 2a“部分”。
2. 暂停 next/04、05、07 升现行及 next/02/03 的 0 🔴 宣称。
3. 把 B1–B4、M1–M10 和文档债务登记台账，重开 GC-R6、08/D-2 等相关项。

### P1：关闭四组安全反例

1. 裁定非结构化任务的自包含/分离生命期规则，补借用参数、`mut` 写回、future 丢弃与 cancel 的对抗例。
2. 重排 GC 终结顺序，覆盖“白对象死环 + 原生字段 + 后续钩子读取”。
3. 明确句柄表与泄漏 guard 的同寿或 abort 协议，补表释放后的读/写/解锁。
4. 将 arena 计数交接扩展为 Origin 并集，并补计数溢出规则。

### P2：再处理一致性与验收

1. 修复冻结 `Vec` 谓词、arena ABI、sim 入口、Send/Sync 缺行、ErrorTrace 绑定版本和取消写回步骤。
2. 明确 `type_id` 全图唯一性；关闭 A-14、矩阵、多品牌及 P1 归属。
3. 修复 diagnostics 测试后重新跑全量八套件；不能用更新硬编码数字代替对扫描有效性的断言。
4. 对候选卷做全卷独立复审，再决定是否升现行。

---

## 7. 最终意见

**阶段工作确有实质进展，缺陷台账、根枚举、句柄协议、arena 简化、并发与 ErrorTrace 都比此前完整；但当前不能以“阶段 0–3 完成”作为纸面成熟结论。**

最准确的总结是：

- **阶段 0 基本完成；**
- **阶段 1、2b、3 的主体工作已执行，但独立验收未通过；**
- **阶段 2a 仍部分完成，GC 回收路线和 R6 都未关闭；**
- **next/07 最接近升级条件，其余候选卷应按本报告补洞后重新进行全卷复审。**

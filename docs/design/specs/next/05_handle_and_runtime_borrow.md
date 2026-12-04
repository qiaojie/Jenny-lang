# Jenny vNext 规范 · 05：Handle 与运行期借用（主柄 `handle(own) T` / 弱柄 `handle T` + `borrow T` 运行期借用 fallback）

> **成熟度**：**现行（v0.2 S2.8 升格）**（同步条款已闭环并随 `S2.8` 升格现行；2026-10-25 附录 A 全部拍板、07 号增量推演 0 🔴 后由草案升候选；目录不代表成熟度，汇总见[总索引](../README.md) §2）
> **层级**：现行（v0.2 `S2.8` 升格，同步条款已随 `S2.2-1`～`S2.2-3`、`D301` 与 `S2.8-2` 放开门禁并落地实现），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。
> **验证状态**：阶段 3 推演（04 号、07 号、W2/W6/W7、K0 公理化）、`S2.2` 实现与 `S2.8` 复验均已闭环，随 `S2.8` 升格现行；2026-10-26 [阶段报告独立评审](../../../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md)重开条目均已关闭（`IR-M5` 静态整程序域关闭，跨动态库留阶段 4）。已落锤裁定（标注 ✅ 落锤）忠实固化自权威方案文本与后续用户拍板；L2 性能措辞一律为**目标值（待实测）**；每章附本节验证状态行。
> **2026-10-24 用户拍板**：`handle T` 内建空值与观测规范化（C15）——空值与失效值对用户不可区分，观测发现 gen 失效时当前槽位规范化为 null；运行时内部写回不向用户暴露 `unsafe`、不要求 `get(mut self)`。本条取代原“恒非空”与 `handle? T` 空位候选，实施计划见 [`../../../plan/archive/handle_observation_collapse_plan.md`](../../../plan/archive/handle_observation_collapse_plan.md)。
> **权威方案来源（已落锤部分写死）**：[`docs/plan/archive/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §7（`handle T`，含 §7.1 借用锁机制，下称"方案 §7"）与 §8（运行期借用 fallback，含 §8.1–§8.6，下称"方案 §8"）——2026-10-22 评估完毕、已落锤 vNext。
> **推演出处**（建议部分已于 2026-10-25 拍板）：[`docs/design/specs/tests/04_handle_runtime_borrow_dry_run.md`](../tests/04_handle_runtime_borrow_dry_run.md)（下称"04 推演"；结论：有条件通过，0 🔴 / 4 🟠 / 7 🟡）。
> **内存模型定位来源**：[`mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md) §6（动态借用轨道五条定位）、§2.3（静态/动态边界）、§3.2（表示矩阵 Handle/BorrowGuard 行）、附录 B 第 4 条（对象元信息三通道）与第 8 条（Handle 裁定记录，已于 2026-10-25 关闭）。
> **旧卷先例（只读证据，非选材）**：旧 `JnGcHandlePool` 被拒的记录见 [`archive/v2.0/specs/16_immix_gc_and_managed_heap_architecture.md`](../../archive/v2.0/specs/16_immix_gc_and_managed_heap_architecture.md) 与 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §0.1（放弃句柄/裸指针双表示）；`handle T` 是用户显式选择的独立类型，与旧"普遍表示"问题无关（方案 §7）。
> **2026-10-25 批量裁定**（[handle 批量裁定单](../../../plan/archive/handle_batch_decisions.md)）：附录 A 全部拍板；池结构改为**每域一张统一句柄表**（方案二，用户提出）；handle 通道的失败改为**返回 `HandleError`**（用户提出），普通对象通道的隐式冲突仍为 abort；普通对象 guard 可经 `return` / 容器 / 闭包 / `.await` 逃逸，冲突由根对象的操作在运行期检查（H-3）；堆对象侧计数载体 (a) / (b) 并列为实现候选，源码层不要求类型标记。
> **回归前置条件**：① 附录 A 全部项已于 2026-10-25 拍板关闭；② [`mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md) §6 与附录 B 第 8 条已于 2026-10-25 关闭；③ 持证据回写定稿：已随 `S2.8` 升格现行收口。
> **MVP 边界衔接**：MVP 无 `handle T`/`borrow T`；本卷引用 MVP 公理层条文（σ 状态机、级联析构、特征四分法）而不复制，凡冲突以 MVP 裁定为准。
> **记号约定**：命名统一提案（[`docs/plan/backlog/naming_unification_proposal.md`](../../../plan/backlog/naming_unification_proposal.md)）已于 2026-10-24 拍板并完成 N2 迁移：本卷记号为 `heap T`、`gc T`、`handle T`、`borrow T` / `borrow(mut) T`（旧写法 `*T` / `^T` / `Handle<T>` / `BorrowGuard<T>` / `MutBorrowGuard<T>` 仅见于历史记录）。

> **2026-11-12 门禁放开（`S2.2-1`）**：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 类型头、`new handle`、`rcheck` 围栏、`PlaceCall` 位置调用前缀不再被 E0109 门禁拦下，检查器给出完整类型：`new handle T { … }` 是 `handle(own) T`，`.weak()` / `get()` / `get_mut()` / `is_borrowed()` 的签名按 [next/10](./10_builtins_registry.md) 表 4（检查器的闭集表与登记逐项对照，`tests/builtins`），句柄不自动脱壳（`E0339`），`borrow T` 透明投射成员，主柄与弱柄、只读与写 guard 之间没有隐式转换（`E0345`），guard 拷贝 `E0211`、二次 `own` 移交 `E0201`，含 guard 的类型擦除为 `heap dyn` 或作句柄载荷报 `E0335`，载荷是视图报 `E0203`。guard 的接收者权限（经 guard 调 `mut self` / `own self`、写字段）在 `S2.2-1` 返工里补齐：只读 guard `borrow T` 不可写（`E0106`），写 guard 随绑定（`val` / 默认只读形参不可写，`var` / `mut` / `own` 可写），经任何 guard 调 `own self` 报 `E0211`，字段写入与方法调用共用同一处判定。**`rcheck` 与 `PlaceCall` 的检查规则（`E0326`、`E0227`、`W0201`、`@safe`、位置调用白名单）2026-11-14 随 `S2.2-2` 落地（`rcheck` 围栏体与 `h.get_mut()?.f = v` 不再失败关闭），主柄位置锁与 `P20-R5` 的 `E0202`、形参 `mut g: borrow T` 的 `E0106`（`P20-R8`）同批落地；`@safe` 属性转现行（next/09）；`jrt` 属 `S2.2-3`。** 2026-12-02 拍板收口两处边界（`G-49` / `G-50`）：`rcheck` 隐式取读 guard 限清单对象的下标与字段访问路径（§5.1 第 2 条，只读方法调用不自动包装为 guard）；非白名单 `PlaceCall` 左值前缀（句柄上的 `weak` / `is_borrowed`，或非句柄且非 Arena 接收者的 `.name()?`）统一报 `E0348_TYPE_NOT_PROVABLE`（core/02 §3.5）。
>
> **2026-11-12 P-20 已合入（`S2.2-0`）**：主柄 `handle(own) T` / 弱柄 `handle T` 双轨取代“无主 `handle T` + `invalidate()` 方法”；`invalidate()` 整体删除，销毁只经主柄析构（作用域出口、覆写、容器移除）或 `drop`；新增主柄位置锁、`Deferred` 延迟析构、`.weak()`、`is_borrowed()`、弱柄 `Eq`、可空主柄 `handle(own)? T`。依据 [P-20 v3.1](../../archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) 正文与附录 F（两者不一致以附录 F 为准，裁定全文见[终检报告](../../../tests/2026-11-11_p20_precheck_report.md) §7）。当时只改规范；门禁已于 `S2.2-1` 放开（见上条），本卷已随 `S2.8` 升格现行。下文凡标注“（P-20）”的条文来自该合入；旧条文中与之冲突者已改写。
>
> **公理层落地**（2026-10-28，[落地批次](../../../plan/archive/k5_landing_batches_plan.md) B6c）：§2.2 代际号饱和即退役；§2.2.1 句柄表 `Destroying` → `Drained`，表头保留到域结束第 7 步；§5.1 显式声明制改为“存储类别即声明”；§5.2 逃逸警告定码 `W0201`、`rcheck` guard 不得逃逸出围栏块（`E0227`）；§5.3 `ContainsGuard` 并入 `TreeOnly`，`E0335` 改名；§6 引用判定分层。公理见 [core/00](../core/00_memory_model.md) §11（A9、A10、A11、A13、A15），句柄卡片见 [core/05](../core/05_storage_classes.md) §8。
---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：誊写自方案 §7/§8 落锤结论与 core/00 §6；C2、C3、C4、C7、C8、C14、C15 于 2026-10-25 按批量裁定改写，C16–C18 为同日新增。

### 0.1 已落锤裁定（✅ 落锤，写死）

| # | 裁定 | 出处 |
| :- | :--- | :--- |
| C1 | 句柄填补"指出不了唯一绑定"场景空档（缓存 / 会话表 / 实体表）；**唯一所有权主柄 `handle(own) T` 的 RAII 析构 + 代际失效检测**（P-20，取代原“显式释放”的手动池化），不动 L0 所有权公理；归 vNext，不进 MVP | 方案 §7 评估结论；P-20 |
| C2 | 句柄物理形态 **8B `{ idx: u32, gen: u32 }`**（主柄 `handle(own) T` 与弱柄 `handle T` 同布局）。**弱柄 `handle T`**：`TrivialCopy ∧ ¬NeedsDrop`，可自由拷贝共享，无 retain、无 `E0211`，内建 null（`idx = u32::MAX`，2026-10-25 A-7 由 `-1` 改）与 Handle 特有的内建内部可变性（C15）；**主柄 `handle(own) T`**：`UniqueMove ∧ NeedsDrop`，句柄表项与对象的唯一所有者（P-20，§1.1） | 方案 §7；2026-10-24 / 10-25 用户拍板；P-20；core/00 §3.2 |
| C3 | 借用锁机制：句柄表项（原池槽位）设**借用计数**；借出 guard 加锁、guard 死亡解锁；主柄析构撞存活 guard 时延迟析构（`Deferred`，§2.2，P-20；原为锁定期 `invalidate` 返回 `HandleError.Borrowed`）；插桩由编译器完成，非用户手动 | 方案 §7.1；§2.2 |
| C4 | 锁**必须分读写**：读共享、写独占（RefCell 式计数：正数 = 读者数，-1 = 写者），冲突即失败（handle 通道返回 `HandleError.Borrowed`；普通对象通道 2026-10-25 起只有读借用，与根对象操作的冲突为可恢复级故障，§3.1 第 3 条）——句柄可拷贝 ⟹ mut-mut 词法盲区只能由运行期互斥收口，**不是可选项** | 方案 §7.1 推论 2 |
| C5 | 锁与 gen **互补缺一不可**：锁管"当下有活视图"，gen 检出"释放后的失效句柄"并规范化为 null，两个时间窗不重叠（04 推演 §2.4 验证闭环） | 方案 §7.1 推论 3；C15 |
| C6 | 所有退出路径都要解锁，含 `?` 提前传播——解锁义务视同合成析构，挂 core/02 §3.2 LIFO 级联析构同一条出口机制 | 方案 §7.1 推论 4 |
| C7 | ~~锁违约 = panic（abort 级）、不可 catch、不走 `T!`~~ **2026-10-25 改写**：handle 通道的失败（无效句柄、借用冲突）**返回 `HandleError`**——所有句柄操作“先校验、后改状态”，失败不留半改状态，故可安全交给错误系统；普通对象通道中无法拒绝执行的隐式冲突（根对象的析构、`own` 移交、`mut` 改写撞上逃逸 guard）为可恢复级故障 `RUNTIME_BORROW_VIOLATION`（2026-10-26 故障分级，原为 abort，§3.1 第 3 条） | 方案 §7.1 / §8.2-1 / §8.5；用户 2026-10-25 |
| C8 | 运行期借用层定位为**须 `@safe` 申明的逃生机制**：handle 通道的失败是可处理的错误，普通对象通道的隐式冲突是可恢复级故障（2026-10-26，原为 abort）；两者都要求可复现、可定位（§3） | 方案 §8.5；2026-10-25 改写 |
| C9 | 诊断确定性约束：消息使用**逻辑点位与句柄逻辑值（idx/gen），不用裸地址**；池的分配与复用顺序须确定 | 方案 §8.5 |
| C10 | **误报不可接受**（假失败惩罚正确程序）；漏报 = 静默损坏；§8.2 五条件不因"仅诊断"定位而放松 | 方案 §8.5 |
| C11 | `borrow T`：运行期借用的首等值形态，**`UniqueMove`、`!Copy`、`!Send`**；`handle(own) T` 与 `handle T` 同理 **`!Send`**；跨线程共享一律走 `shared(mode) T` 通道 | 方案 §8.4-3 |
| C12 | **显式声明制**：运行期借用必须显式标记、源码可见、可产出审计信号；guard 逃逸默认警告 + `@safe("安全性申明")` 必填消除；**编译器不做任何静默运行期借用**（§8.3 隐式 fallback 方案随之废弃）。**解释条**（2026-10-26 全量推演 G1，用户拍板）：`gc` 域的访问独占（[next/03 §8.6](./03_gc_and_managed_heap.md)）是 `gc` 存储域自身的定义语义，写出类型 `gc T` 即是声明，不属于本条所禁止的静默运行期借用；本条约束的是普通对象——其运行期借用仍须用 `rcheck` 显式声明 | 方案 §8.6（2026-10-28 改为“存储类别即声明”，§5.1 第 3 条，M-K3-02） |
| C13 | fallback 的实质 = **把「`T` 的借用不确定性」转化为「guard 的所有权确定性」**——σ 自动机零扩展（04 推演 §2.6 验证成立） | 方案 §8.1 |
| C14 | `h.get()`/`get_mut()` 成功时的返回即 `borrow T` / `borrow(mut) T`——Handle 与普通对象运行期借用**同一 guard 类型族、同一计数原语**；失败面不同：handle 通道返回错误，普通对象通道为可恢复级故障（§3） | 方案 §8.3；2026-10-25 改写 |
| C15 | **Handle 内建空值与观测规范化**：弱柄 `handle T` 含 null（`idx = u32::MAX`，原为 `-1`），空值与 gen 失效值对用户不可区分；观测发现失效时将当前槽位规范化为 null。内部写回是 Handle 特有例外，不要求 `mut`、不暴露用户级 `unsafe`；副本独立规范化但观测结果一致；空值与失效值的 `get()` / `get_mut()` 同得 `HandleError.Invalid`（2026-10-25 由“同 panic”改）。**观测规范化只作用于弱柄**，主柄不写回 `null`（P-20；主柄存活期内表项不会失效，见 §2.3 错误面） | 2026-10-24 用户拍板，§1.2 |
| C16 | **每域一张统一句柄表**：表项 `{ ptr, gen, type_id, borrow }`，对象单独分配；`get()` 校验 `gen` 与 `type_id`；主柄析构无存活 guard 时立即释放对象、表项跨类型复用（§2.1–§2.2） | 2026-10-25 用户拍板（方案二） |
| C17 | **普通对象 guard 可逃逸**（`return`、容器 / 字段、闭包捕获、跨 `.await`），须 `@safe` 申明；**但不得进入非树存储**（句柄载荷、`gc` 对象、`shared` 载荷、`@tls static`），按 `ContainsGuard` 结构禁令报 `E0335`，`@safe` 不豁免（§5.3，2026-10-26 全量推演 G6）；逃逸后根对象的析构、`own` 移交、`mut` 改写在运行期检查计数（§7）；**只允许读借用**（2026-10-25 用户裁定），普通对象的修改走静态 `mut` | 2026-10-25 用户裁定（2026-10-28 收窄，M-K3-08：`rcheck` 产出的普通对象 guard 不得逃逸出围栏块，需要逃逸时改用 `handle T`；句柄 guard 照旧可带 `@safe` 逃逸，§5.2） |
| C18 | **堆对象侧计数载体**：(a) 域级侧表 / (b) 类型级头部计数字并列为实现候选；**源码层不要求类型标记**，检查范围由跨模块推导事实确定（§7） | 2026-10-25 用户裁定 |

| C19 | **主柄 / 弱柄分离**（P-20，2026-11-02 v3.1；2026-11-11 整案拍板含附录 F）：`handle(own) T` 为唯一所有权主柄，`handle T` 为可拷贝弱柄；弱柄只经主柄显式 `.weak()` 派生，**无隐式退化**（互入报 `E0345`）；`invalidate()` 方法 删除，销毁只经主柄析构或 `drop`；主柄析构撞存活 guard 时延迟析构（`Deferred`）并记轻微级事件；弱柄开放 C15 规范化 `Eq`，`Ord` / `Hash` 仍禁；可空主柄 `handle(own)? T` 与 `heap? T` 同构 | P-20 v3.1 + 附录 F；§1–§3 |

### 0.2 历史裁定收口

附录 A 全部条目已于 2026-10-25 拍板（[handle 批量裁定单](../../../plan/archive/handle_batch_decisions.md)），附录 A 改为拍板记录。

### 0.3 与 core/00 §6 五条定位的对应

core/00 §6 确立的动态借用轨道五条定位（Handle 语义、guard 首等值、失败语义与确定性诊断、显式声明制、健全性五条件）分别由本卷 §1–§2、§4、§3、§5、§6 展开；本卷不重复其论证，只固化细则。

---

## 1. 句柄值语义：主柄 `handle(own) T` 与弱柄 `handle T`（L0 表示公理 / L1 表面）

> **本节验证状态**：C1/C2 为落锤裁定；**C15 内建空值与观测规范化为 2026-10-24 用户拍板**，取代原恒非空条款与 A-6 可空句柄候选；三合一同构经 04 推演 §2.10 核验闭环。**主柄 / 弱柄分离为 P-20（C19，2026-11-11 整案拍板）**。

### 1.1 表示公理与双轨对照（P-20）

两种句柄**同布局**：**8B `{ idx: u32, gen: u32 }`**（64-bit 与 32-bit 目标同布局），索引**当前域的统一句柄表**（§2.1）。它们是两个不同的类型，所有权语义不同：

| 维度 | `handle(own) T`（唯一所有权主柄） | `handle T`（默认弱语义观察柄） |
| :--- | :--- | :--- |
| 角色 | 句柄表项与对象 `T` 的**唯一生命周期所有者** | 指向表项的**可拷贝世代弱引用** |
| 谓词 | **`UniqueMove ∧ NeedsDrop`**（`¬TrivialCopy`，转移须写 `own`） | **`TrivialCopy ∧ ¬NeedsDrop`** |
| 产生方式 | `new handle T { ... }` / `new handle own v` 返回 `handle(own) T`；`new handle(own) ...` 报 `E0308`（提示直接写 `new handle`） | 主柄 `owner.weak() -> handle T`，**唯一途径**（§1.4） |
| 空值 | 主柄本身非空；可空形式写 **`handle(own)? T`**（§1.5） | 内建 `null`（`idx = u32::MAX`，C15）；`handle? T` 报 `E0301` |
| 自动清理 | 作用域出口、被覆写、从容器移除、宿主析构、`drop h` 时自动析构：`gen++`；无存活 guard 时立即完整析构对象并释放，否则延迟（§2.2） | 离开作用域无动作；所属主柄析构后，存量弱柄在下次观测时检出 `gen` 失配，规范化为 `null` 并得 `HandleError.Invalid`（C15） |
| 销毁权限 | 有（自动 RAII 或 `drop h`） | **无**；`drop w` 报 `E0221`（提示销毁对应的主柄） |
| `Eq` | 不实现；主柄与弱柄判等写 `owner.weak() == w` | 内建 C15 规范化 `Eq`（§1.2 第 8 条） |
| `Ord` / `Hash` | 不实现 | 不实现 |
| 自动脱壳 | 无（§4.1） | 无（§4.1） |
| `Send` / `Sync` / 域绑定 | `¬Send ∧ ¬Sync`，`DomainBound`（§8） | 同左 |

句柄值本身：

- **弱柄 `TrivialCopy`**：`val h2 = w` 合法，无 retain、无 `E0211`；副本间无任何词法关联——这是借用锁（§3）存在的根本原因（方案 §7.1 推论 2）。`TrivialCopy` 只规定按位复制，不承诺位模式永久不变或可被常量折叠（§1.2 的内部可变性例外）。
- **弱柄内建空值**：`idx = u32::MAX` 表示 null（2026-10-25 A-7），`gen` 在空值中无意义。弱柄自身包含空值，**不再另设 `handle? T` 作为弱柄空值形式**；空值初始化显式写 `var w: handle Session = null`，不引入无初始化声明。判空统一写 `w == null` / `w != null`（C15 布尔判等，不窄化）；`null` / `some(...)` 模式仅限 `T?`，写 `w is null` 或 `match w { null -> ... }` 报 `E0345_TYPE_MISMATCH`（`G-40`，2026-11-26 拍板）。
- **主柄拥有表项与对象**：主柄的死亡触发析构（§2.2）；弱柄不拥有表项与对象，弱柄绑定的死亡不触发任何动作。
- **不可入错误载荷**（2026-10-25 错误载荷提案）：句柄（含弱柄）虽为 8B，但域绑定、`¬Send`，不满足 core/04 §2.2 的载荷限定 `TrivialCopy ∧ Send`（`E0217`）；主柄另为 `UniqueMove`。错误里放业务标识（如会话号），句柄留在调用方。
- **嵌套与可空的拒绝（P20-R1、R2、R6）**：引用构造器的直接内层不得为 `T?`——`handle T?`、`handle(own) T?`（含括号分组 `handle (T?)`、`handle(own) (T?)` 与类型别名展开）报 **`E0304`**，泛型实参代入后出现报 **`E0305`**（next/00 §1.7.1 第 1、3 条）；不使用已退役的 boxed-option 警告（见 next/08 退役记录）。`handle? T` 报 `E0301`；`handle(own)? T` 合法（§1.5）。`borrow? T`、`borrow(mut)? T`（含分组 `(borrow T)?` 与别名展开）一律不合法，报 `E0304` / `E0305`（§4.1）；引用构造器外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw` 合法（next/00 §1.7.1 第 1 条；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除 `arena('a)`）。
- **`impl` 目标（P20-R9）**：引用构造器（`heap` / `handle` / `handle(own)` / `borrow` 等）作固有 `impl` 与 trait `impl` 的目标，统一报已登记的 `E0516_IMPL_TARGET_MALFORMED`；`impl` 目标须为名义类型（`struct` / `enum` / `error` / 内建名义类型）或其实例。

### 1.2 空值与失效值的观测等价、规范化与内部写回（C15）

**用户可观察状态只有“有效弱柄”与 null。** gen 失配但尚未规范化的弱柄只是中间态；空值与失效值对用户不可区分。本节规则作用于弱柄 `handle T`；**主柄不写回 `null`**（主柄存活期内表项不会失效，§2.3 错误面）。

1. **观测规范化**：观测原语发现 gen 或类型失配时，将当前弱柄规范化为 null（`idx = u32::MAX`），本次及后续观测均按 null 处理。未规范化的副本仍必须先做 gen 校验，不能凭位模式假定有效。
2. **观测操作覆盖**：`get()` / `get_mut()`、`is_borrowed()`、空值比较（`w != null` / `w == null`）、弱柄间相等（第 8 条）与 `.weak()`（主柄侧，不规范化），以及将来若开放的调试输出，都必须先执行相同的规范化逻辑；不得直接比较或输出原始 `{idx, gen}` 让用户区分空值与失效值。普通拷贝、赋值、传参和存储只是值搬运，不要求立即规范化。**`w != null` / `w == null` 仅是普通布尔判等**（弱柄自身含 `null`）：不改变 `w` 的静态类型、不引入窄化、不加窄化锁（P20-R10）；判空后仍须经 `w.get()?` 取 guard，且 `get()` 照常可能返回 `Invalid`。Handle 作为哈希键 / 有序键的规则不开放：`Hash`、`Ord` 仍禁止。
3. **空值与失效值同结果**：`get()` / `get_mut()` 对二者都返回 `HandleError.Invalid`（§2.3；2026-10-25 起，原为“`get()` 得 null”），不静默吞掉。
4. **逐槽位规范化**：写回只作用于当前被观测的弱柄槽位或编译器物化的临时槽位；其他副本在各自首次观测时同样得到 null。**不承诺全局同步所有副本，也不要求副本同步才可保证观测一致。**
5. **Handle 特有的内建内部可变性**：运行时可在发现失效时对当前槽位写回 `idx = u32::MAX`。该写回由编译器/运行时的受控原语实现，**不要求 `get(mut self)`、不改变 `val` 的绑定语义、不向用户暴露 `unsafe`，也不构成普通类型绕过只读规则的先例**。
6. **编译器与优化器义务**：需要写回时，命名变量/字段必须具有合法可写地址，临时值可物化到隐藏槽位；不得把弱柄放入只读内存、对其原始位模式做常量折叠，或假定同一槽位多次读取的原始位模式不变。`!Send` 继续成立，写回不产生跨线程数据竞争。
7. **语义不依赖写回时机**：无论从值传递副本、只读绑定还是临时值观测，合法程序的返回结果与诊断都必须一致；内部写回只是规范化实现，不得成为新的行为分叉。
8. **弱柄 `Eq`（P-20 §6.2，用户 2026-11-02 裁定接受稳定性例外）**：
   1. `handle T` 实现内建 `Eq`（`==`、`!=`、`.eq()`，可参与外层 `struct` / `enum` 的自动 `Eq` 合成）；`handle(own) T` 不实现 `Eq`；
   2. **判等语义**：`w1 == w2` 先按 C15 分别校验并规范化两个操作数，再比较 `{ idx, gen }`：空弱柄与已失效弱柄之间恒得 `true`；两个有效弱柄当且仅当 `idx`、`gen` 都相同时得 `true`；主柄与弱柄判等写 `owner.weak() == w`；
   3. **稳定性**：`Eq` 的等价关系只在同一时刻成立——两个不等的有效弱柄都失效后变为相等，跳变单调，只从 `false` 变为 `true`；next/01 §1.2 的三大数学契约第 ① 条写明这一例外，自动合成的 `Eq` 继承它；依赖“元素两两不等”的线性结构不得假设它长期成立；
   4. 域结束：`Drained` 后全部弱柄都相等（§2.2.1 第 6 条）；
   5. `Hash` 与 `Ord` 仍然禁止；`gc(weak) T` 不随之开放 `Eq`，其语义由 next/03 规定（§1.3 表写明差异）。

### 1.3 与 `gc(weak) T` / `SlotBuf<T>` 的三合一同构

| 性质 | `gc(weak) T`（next/03 §5） | `handle T`（弱柄，本卷） | `handle(own) T`（主柄，本卷） |
| :--- | :--- | :--- | :--- |
| 表示 | 8B `{ entry_idx: u32, gen: u32 }`，TrivialCopy | 8B `{ idx: u32, gen: u32 }`，TrivialCopy | 同左，`UniqueMove ∧ NeedsDrop` |
| ABA 校验 | `entry.gen == w.gen && obj_ptr != NULL` | `entry.gen == h.gen && entry.type_id == T`（§2.3） | 主柄存活期内表项有效，校验必然通过（§2.3 错误面） |
| 失效 | 对象销毁 gen++、O(1) | 主柄析构 gen++、O(1)（§2.2） | 自身析构触发 gen++ |
| 域私有 | 域弱侧表、`!Send` | 域统一句柄表、`!Send` | 同左 |
| `Eq` | 不开放 | 内建 C15 规范化 `Eq`（第 1.2 节第 8 条） | 不实现 |
| 差异 | 需强根持有者；弱引用由强根 `.weak()` 派生 | 弱观察者；由主柄 `.weak()` 派生 | 唯一所有者，对应 `gc T` 的强根角色但不共享所有权 |

收敛方向（方案 §7）：weak 侧表与句柄表同为“域级、按索引寻址、代际校验”的间接表，实现可共用底座；合并属实现期决策，本卷只裁定语义同构。

### 1.4 主柄派生弱柄：只有显式 `.weak()`（P-20 §2.3）

1. **显式派生**：`handle(own) T` 提供内建实例方法 `h.weak(self) -> handle T`（与 `gc T` 的 `.weak()` 对称）；只复制 `8B { idx, gen }`，不访问句柄表，没有运行期失败分支，也不移动 `h` 的所有权。
2. **没有隐式退化**（2026-11-02 用户裁定）：`handle(own) T` 与 `handle T` 是两个类型，主柄值进入弱柄位置报 `E0345`，修复建议提示写 `.weak()`；反向同样不成立（`handle T` 不能进入 `handle(own) T` 位置）。理由：隐式退化会让 `val h: handle S = new handle S { ... }`（临时主柄立即析构）、`return o`（局部主柄退出即析构）、`g(mut owner)`（经弱柄改写主柄）静默通过；也与 `heap T` 不隐式转 `T`（`E0216`）的立场一致。

```jenny
struct Node {
    id: i64
    parent: handle Node              // 默认弱柄（内建 null，TrivialCopy）
    children: Vec<handle(own) Node>  // 树形父子所有权：父节点析构时自动级联销毁全部子节点
}

fn inspect_node(w: handle Node) -> i64 ! HandleError {
    val g: borrow Node = w.get()?
    return g.id
}

fn example() -> void ! HandleError {
    val root: handle(own) Node = new handle Node { id: 1, parent: null, children: Vec.new() }
    val w: handle Node = root.weak()          // 显式派生 8B 弱柄
    val id1: i64 = inspect_node(w)?
    val id2: i64 = inspect_node(root.weak())? // 主柄传给弱柄形参必须写 .weak()
}                                             // root 出作用域：自动析构，gen++，释放 Node 及 children
```

### 1.5 可空主柄 `handle(own)? T`（P20-R3，与 `heap? T` 同构）

`handle(own)? T` 复用 `idx = u32::MAX` 空位优化（8B 零膨胀）。规则：

1. **`null` 上的动作为空操作**：作用域出口析构、`drop o`（`handle(own)? T` 为 `UniqueMove ∧ NeedsDrop`）、`o = ...` 覆写旧值、`.take()` 留下的空槽，值为 `null` 时均不触碰句柄表（`gen` 不变）；非空时走主柄的即时 / `Deferred` 回收协议（§2.2）。
2. **无 `?.` 方法调用**：`o?.weak()` 不合法；对 `o: handle(own)? T` 直接调用 `.weak()` / `.get()` / `.get_mut()` / `.is_borrowed()` 报类型错误。经 `if o != null { ... }` 或 `guard o != null else { ... }` 窄化为 `handle(own) T` 后才可调用；**窄化区内受 core/02 §4.3 窄化锁约束：禁止 `own o`、`mut o` 或对 `o` 重新赋值，违者报 `E0202`**。
3. **槽位腾空与消费解包**：可变槽位（结构体字段 `s.slot` 或 `var o`）腾空直接复用 [next/10](./10_builtins_registry.md) §4 既有泛型内建 `T?.take(mut self) -> T?`（原地留 `null` 并返回 `handle(own)? T`，不在 next/10 重复登记专行）；剥离可空层得到非空 `handle(own) T` 走 [core/01 §6](../core/01_types.md) 第 4 条与 core/02 §4.3 的消费解包三通道：`if o is some(own h)` / `match o { some(own h) -> ... }`（字段写 `if s.slot.take() is some(own h)`）、`o ?? fallback`、`o?`（局部空位变量解包后置 `null` / `Moved`）。

```jenny
struct Session { id: i64 }
struct Slot { cur: handle(own)? Session }

fn release_current(mut s: Slot) -> void {
    if s.cur.take() is some(own h) {   // 腾空 + 消费解包：h 为 handle(own) Session，出作用域析构
        // ...
    }
}
```

---

## 2. 句柄表与 `new handle` / 主柄析构 / `get` / `get_mut` 语义（L0）

> **本节验证状态**：2026-10-25 按[批量裁定单](../../../plan/archive/handle_batch_decisions.md) §1.2（方案二）与 §1.3（失败返回错误）改写；增量推演见 [07 号](../tests/07_handle_decisions_delta_dry_run.md)。2026-11-12 按 P-20 将 `invalidate()` 改为主柄析构（§2.2）。

### 2.1 句柄表：每域一张，表项间接指向对象（C16）

每个堆域（`JnGcHeapDomain`：`ThreadPinned` 线程或 `StrandSerial` 逻辑串行域，随 Strand 迁移）持有**一张统一句柄表**，所有载荷类型共用。表项：

| 字段 | 内容 | 职责 |
| :--- | :--- | :--- |
| `ptr` | 指向单独分配的对象 | 访问对象 |
| `gen: u32` | 代际号 | ABA 校验：陈旧句柄不可达新对象 |
| `type_id: u32` | 载荷类型序号（链接期常量，唯一性见 §2.1.1） | 类型校验：表项跨类型复用时，陈旧句柄即使 gen 回绕匹配也不会把新对象当作旧类型 |
| `borrow` | 读写借用计数：正数 = 读者数，`-1` = 写者，`0` = 无借用；上限见 §3.1 第 1 条 | 借用冲突的确定性拦截（§3） |

- 表项空闲与否由占用位（或 `ptr` 为空）判定；空闲表项入 freelist，按确定顺序复用（诊断确定性前提）；
- **计数为单线程普通增减**（非原子）——域私有前提下的成本裁定（方案 §7.1 推论 5）；跨线程触及由 `!Send` 静态封死（§8）；
- **无全民税**：句柄表在域内第一次 `new handle` 时创建；无 `handle T` 的程序零成本（健全性条件 3，§6）；
- **地址稳定**：对象单独分配、从不移动，活 guard 与析构中的 `self` 指向对象本身；表可以扩容搬移——guard 解锁时经 `idx` 重新定位表项，不缓存表项地址；
- **创建**：`new handle own v`（`v` 为 `TrivialCopy` 时可省 `own`，临时值直接移入；`new handle V { ... }` 同理）为 `v` 分配对象、占用一个空闲表项（`gen` 沿用该表项原值，`type_id` 写入 `V` 的序号），结果 **`handle(own) V`**（P-20：返回主柄）；**主柄是表项与对象的唯一所有者**，表只是存放处；
- **表项状态**（P-20）：`Free`（freelist 上）→ `Live`（有主柄）→ `Deferred`（主柄已析构、存活 guard 未归还，§2.2）→ 释放后回到 `Free`；
- **隐式上下文**：`new handle` 与一切句柄操作以**当前域**为隐式上下文；句柄值不含表或类型标识，句柄跨域流动已被 `!Send` 封死，不存在“拿着句柄找不到表”的合法程序态；`WorkStealing` 任务没有堆域，不得创建句柄（§8 第 3 条）。

#### 2.1.1 `type_id` 的唯一性（2026-10-26 裁定 D-6，台账 IR-M5）

跨类型复用表项的安全（§2.2）以“不同载荷类型的 `type_id` 绝不相等”为前提：

1. **唯一单位**是具体载荷类型，泛型按单态化实例计：`Vec<i64>` 与 `Vec<u8>` 不同，泛型定义本身不占号；
2. 不同模块中出现的**同一实例合并为同一个 ID**，不同实例必须不同；**同一实例 = 含 `pkg_id` 的声明键与类型实参相同**（P20-R13，与[包身份键设计](../../../plan/archive/s2_1c_t3_pkg_identity_design.md)一致）：不同包中同名同路径的类型是不同实例；
3. `type_id` 由**链接期**统一分配，在代码中是链接期常量（重定位值），不是单个编译单元内的编译期常量；分离编译的各单元只引用符号，不自行分配；
4. 可分配的数量超过 `u32` 时构建失败，不回绕；
5. 运行时其他按类型序号检索的表（如 next/03 的类型描述符 `trace_fn`）若与本 ID 共用，遵守同样的合并规则。

**范围限制**：阶段 4（跨域迁移 / FFI，[next/06](./06_domain_boundary.md)）之前，**动态库不得共享 Jenny 句柄表或运行时域**——各自链接的动态库各自分配 ID，共享同一张表即可能碰撞。跨动态库的全局注册或碰撞检测协议随阶段 4 定义。

### 2.2 主柄析构：逻辑失效 + 对象回收，撞存活 guard 时延迟（A-1，P-20）

**`invalidate()` 方法 已随 P-20 删除**（原 `invalidate() -> void ! HandleError` 及其 `Borrowed` 失败面不再存在）：销毁一个句柄对象的唯一途径是**主柄 `handle(own) T` 的析构**——作用域出口、被覆写、从容器移除（`Vec.clear()` / `remove` 等）、宿主析构（合成析构级联），或显式 `drop h`（core/02 §3.4）。析构不能返回错误，也不需要打断程序，因此借用冲突不再是错误，而是延迟：

1. **无存活 guard（`borrow == 0`）**：`gen++`（饱和则表项永久退役，见下）→ **完整合成析构对象**（执行钩子与字段析构；含 `heap` 字段时随之释放；含 `gc` 字段时按 next/03 统一引用计数 `release`；含 `handle(own)` 字段时级联析构）→ 释放对象内存，表项归还 freelist；表项可被**任何类型**复用（安全由 `get()` 的 `type_id` 校验保证，§2.3）；
2. **有存活 guard（`borrow != 0`，2026-11-02 用户裁定）**：
   1. `gen++`：所有句柄此后得 `Invalid`，不会再产生新 guard；
   2. 记录**轻微级**诊断事件 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（沿用现行故障名，不新增 `FaultCode`）：主柄析构的源码位置、句柄逻辑值 `{ idx, gen }`、各存活 guard 的加锁位置及 `@safe` 申明——这就是定位错误析构点的依据；
   3. 表项进入 **`Deferred`** 状态：对象保留，表项不入 freelist；
   4. 已有 guard 继续有效，读写的是完好的对象；
3. **最后一个 guard 归还**（计数归零）：在该归还点同步执行合成析构、释放对象、归还表项。**每个对象恰好析构一次**；
4. **严格模式**：core/04 §7 的“可选严格模式”按可恢复级处理，供 CI 把这类错误拦下来；
5. **延迟析构中的故障**：钩子故障按普通析构处理，处于拆除过程时按 core/04 §7.6 升格；
6. **与 C7 的关系**：这条路径没有失败，不返回错误也不拆隔离单元，C7“handle 通道失败返回 `HandleError`”不受影响；`RUNTIME_BORROW_VIOLATION` 仍只用于普通对象通道；
7. **推论**：析构钩子内经弱柄副本访问本对象时 `gen` 已递增，得 `Invalid`；对象正在析构，不会再被任何路径销毁第二次。

**需要接受的代价**：析构点后移（钩子里释放文件、连接等外部资源的时机晚于源码写的位置，内存也多占到 guard 归还；core/04 §7 轻微级定义相应补入“资源释放延后”）；钩子在 guard 归还点运行，可能位于另一个包的函数里，**能力标签按主柄析构点计入推导集，归还点不重复计入**（`DropEff`，core/04 §5）；生产配置下只记录（同类合并、限频），需要靠严格模式或诊断审计发现；延迟析构在归还 guard 的纤程上运行，钩子不应依赖 `FiberLocal`。

**查询**：`h.is_borrowed(self) -> bool`（主柄与弱柄都提供，P-20 §3.3）。主柄返回 `table[idx].borrow != 0`；弱柄在句柄有效且 `borrow != 0` 时返回 `true`，为空或已失效（触发 C15 规范化）返回 `false`。需要在析构前主动避开延迟的代码写 `if !owner.is_borrowed() { drop owner }`；句柄表域私有、单线程串行，两步之间没有交错。

**为什么对象可以即时回收**：陈旧弱柄只能先过表项校验，永远不会直接触及对象内存；有活 guard 时对象进入 `Deferred`、不被释放，所以不会在借用期间被释放。**代际号饱和即退役**（2026-10-28 落地，M-V4-02、M-AX-04，取代原“gen 回绕为已接受边界”；core/00 A11）：表项的 `gen` 到上限后不再进 freelist、永不复用，陈旧句柄永远不会解析到另一个对象；检出所读的表项元数据在检出时有效（保留到域结束第 7 步，§2.2.1）。

#### 2.2.1 句柄表销毁期协议（`Destroying`）

域销毁时句柄表进入 `Destroying` 状态：

1. 此后 `new handle` 为致命级故障（`HANDLE_POOL_DESTROYING`，[core/04 §7](../core/04_errors_and_effects.md)）：`new` 表达式不可失败，且只会发生在域销毁中运行的析构钩子里；工作集只减不增，扫描必然终止；
2. **借用计数非零的表项跳过**（2026-10-26 故障分级，轻微级；取代同日 D-3 的 abort）：进入时所有占用表项（含 `Live` 与 `Deferred`，**`Deferred` 表项计入工作集**，P-20 §3.2）构成工作集，按**表项序号升序**逐项处理。处理每一项时检查其借用计数（前面运行的钩子可能对未处理表项 `get()` 并让 guard 存活）：
   - 计数为 0：`gen++`（`Deferred` 表项已递增，不重复）→ 移出工作集 → 完整合成析构对象 → 释放对象、清空表项；
   - 计数非零（2026-10-26 起，按 §5.3，合法程序中不可达；保留作防御分支，覆盖运行时缺陷与阶段 4 的 FFI 路径）：`gen++` → 移出工作集，**不析构、不释放对象**，记录轻微级诊断事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（句柄逻辑值 + 加锁点位）；跳过即定局：持有 guard 的对象稍后在本次销毁中被析构、计数归零，被跳过的表项也不再补做析构（**沿用“不做延后析构”**）；
3. 顺序固定，析构可复现。**进入 `Destroying` 后 guard 归还只减计数，不触发析构**（P-20 §3.2）：析构一律由工作集推进，保证顺序可复现；
4. 钩子内级联触发某 `handle(own)` 的合成析构（如 `handle(own)` 循环持有）：目标仍在工作集中 → 按 §2.2 普通协议立即析构并移出工作集；目标已在前序步骤处理（`gen` 已递增或表已 `Drained`）→ 合成析构**静默忽略**，保证每个表项至多析构一次；
5. 钩子内 `get()` / `get_mut()`：已处理表项得 `Invalid`，未处理表项照常返回；
6. **两阶段**（2026-10-28 落地，M-K7-03）：工作集清空后表进入 `Drained`，此后一切句柄操作（`get` / `get_mut` / `==` / `is_borrowed` / `.weak()`）安全返回结果，不访问已释放的存储：`get` / `get_mut` 返回 `HandleError.Invalid`，`==` 把全部弱柄视为相等（弱柄 `Eq`，§1.2 第 8 条），`is_borrowed` 返回 `false`，`.weak()` 只复制 `{ idx, gen }`；没有被跳过的表项时，**表头保留到域结束第 7 步**才释放（[next/03 §12](./03_gc_and_managed_heap.md)）；有被跳过的表项时，表与这些对象一起保留到进程结束。处理按表项与当前对象字段两级续点推进（next/03 §12 三层续点）。

每个对象至多被析构一次，未被析构的必有诊断事件；句柄表只在没有存活 guard 时释放，guard 解锁经 `idx` 访问的始终是有效内存（[阶段报告独立评审](../../../tests/2026-10-25_vnext_maturation_stage_report.independent_review.md) B3 不会出现）。代价是内存泄漏，按 [core/04 §7](../core/04_errors_and_effects.md) 属轻微级：只损失内存，不影响任何存活值的语义。
**`gc ↔ handle(own)` 跨界强环的域结束兜底与泄漏边界（2026-11-27 `P-04 §3.3.3` / 附录 C `Q8` 落卷）**：当 `gc` 对象持有主柄 `handle(own) T`、而句柄载荷 `T` 反向持有该 `gc` 对象的强引用（`gc O → handle(own) T → T → gc O`）时，在**域存续期间**因整张句柄表作为复合根（next/03 §3.2 第 5 类），无论 `gc_policy = "cyclic"` 还是 `"rc_only"`，后备追踪均视 `T` 为根而无法打破该环，导致环对象在域存续期持续泄漏；直至本节域结束第 2.1 步句柄表进入 `Destroying` 析构 `T` 并释放其 `gc` 强边，该环才被动解开（且因第 2.1 步已解开，`rc_only` Debug 第 5 步不会捕获该环）。因此编译期强引用类型图 $G_S$ 已将 `handle(own) U` / `handle(own)? U` 纳入强拥有穿透边 $E_{\text{own}}$，在**全部 `gc_policy` 档位**均提前报 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（详见 [next/03 §13.3](./03_gc_and_managed_heap.md) 与 §5.3）。
> 演进：2026-10-25 原文为“跳过并泄漏对象、照常释放表”（B3 由此产生）；2026-10-26 D-3 改为 abort；同日按故障分级改为本条。2026-10-26 起 §5.3 的非树存储禁令使计数非零在合法程序中不可达，本条降为防御分支（附录 A 风险项 RISK-1 已关闭）。2026-11-12 P-20 并入：`Deferred` 表项计入工作集、`invalidate` 相关条文随之删除。

**`drop w` 与 `drop h`**：弱柄 `w: handle T` 是 `TrivialCopy ∧ ¬NeedsDrop`，对它写 `drop w` 报 `E0221`，诊断提示销毁对应的主柄 `drop owner`（core/02 §3.4 第 6 条）；对主柄 `drop owner` **合法**，立即执行本节第 1 / 2 条的析构（有存活 guard 时延迟）。已不存在 `invalidate()` 这一写法。

### 2.3 `get()` / `get_mut()`：返回 guard 或错误（2026-10-25 改写）

```text
pub error HandleError {
    Invalid = "句柄无效（空句柄或已失效）"
    Borrowed = "句柄所指对象正被借用，与本次操作冲突"
}

h.get()     -> borrow Session ! HandleError        // 读借用：校验 + 读锁（计数 +1）
h.get_mut() -> borrow(mut) Session ! HandleError   // 写借用：校验 + 写锁（计数 := -1）
```

`get()` / `get_mut()` 对主柄 `handle(own) T` 与弱柄 `handle T` 签名相同（P-20，见 [next/10](./10_builtins_registry.md) 表 4）；主柄另有 `weak(self) -> handle T`（§1.4），主柄与弱柄都有 `is_borrowed(self) -> bool`（§2.2）。

- **空弱柄、gen 失配或 `type_id` 失配** → `HandleError.Invalid`；gen 失配时先把当前弱柄规范化为 null（C15，§1.2）；
- **借用冲突**（读借用遇写者；写借用遇任何非零计数）→ `HandleError.Borrowed`；
- **错误面**（P-20 §3.1）：主柄存活且域未封闭时，`owner.get()` / `get_mut()` 不会得到 `Invalid`，只可能得到 `Borrowed`；域结束第 4 步封闭后（next/03 §12）以及 `Destroying` 中已处理的表项仍返回 `Invalid`，因此签名保留 `! HandleError`；
- 失败时不加计数、不产生 guard；成功时返回 owning 的 guard（§4），guard 析构时解锁；
- 用法：`val g: borrow Session = h.get()?` 传播，或 `h.get() catch e { return 0 }` 就地处理；
- **不自动脱壳**（P20-R4，§4.1；2026-11-26 台账 `D242` Q1）：对 `h` 直接写 `h.id`、`h.touch()` 报 `E0339`，提示先 `h.get()?` 或 `h.get_mut()?`；模式被测位置同样不自动脱壳，对 `handle(own) T` / `handle T` 直接匹配结构或变体模式报 `E0345_TYPE_MISMATCH`（提示先取 guard 再写 `*g` 匹配，语料 `E0345-N338`、`E0345-N339`；[core/02 §2.3.1](../core/02_ownership_and_borrowing.md) 第 5 条）；
- 句柄副本间无词法关联 ⟹ 任何静态规则都无法阻止两个弱柄副本同时 `get_mut()`，读写计数是唯一收口（C4）。`get()` / `get_mut()` 的接收者为默认只读形式（主柄也是，P-20 §6.1：只读宿主不传递到句柄对象，`.weak().get_mut()` 本来就能绕过，要求 `mut` 没有意义）；失效规范化的内部写回是 C15 的 Handle 特有例外；
- **容器内的主柄：多元素借用不冻结容器**（P-20 §6.1）：`handle(own) T.get()` 与 `get_mut()` 的 `retView` 统一为 `—`，不产生 `Origin` 视图冻结边，所以 `entities[i].get_mut()?` 之后紧接 `entities[j].get_mut()?` 不误报 `E0202`；`i == j` 且含写借用时，由表项 `borrow` 在运行期确定性返回 `HandleError.Borrowed`。guard 指向句柄表项而不指向容器缓冲区，容器扩容、移除都不会使它悬垂，提前销毁由 §2.2 的 `Deferred` 兜底。静态拦截的范围由 §3.1 的主柄位置锁规定（动态下标不算路径）。

### 2.4 双窗口互补（L0 不变式）

对象生命周期被主柄析构点切成两段，两机制各管一段、**时间窗严格不重叠**：

- **窗口 A（锁管活 guard）**：有主期内 gen 不变；活 guard 存在 ⟹ 计数 ≠ 0 ⟹ 主柄析构走 `Deferred`（§2.2 第 2 条）、对象不释放。不存在“释放与活 guard 并存”的第三态；
- **窗口 B（gen 与类型检出失效句柄）**：对象已回收、表项可能已被复用；陈旧弱柄的操作经 gen / `type_id` 校验得 `Invalid`，绝不可达新对象的内存（gen 饱和的表项永久退役，§2.2）。

只有锁则陈旧弱柄会拿到新对象；只有 gen 则活 guard 期间的析构无法拦截——**缺一不可**。

---

## 3. 读写借用锁与失败语义（L0）

> **本节验证状态**：2026-10-25 按批量裁定单 §1.3 改写：handle 通道失败返回错误；普通对象通道的隐式冲突 2026-10-26 按故障分级改为可恢复级故障。C3–C6、C9、C10 的计数与确定性部分不变。

### 3.1 锁规则与失败语义

1. **计数语义**：正数 = 读者数（读锁共享），`-1` = 写者（写锁独占），`0` = 无借用；单线程普通增减，取 guard 与 guard 析构各一次（开销为目标值（待实测）：非零但可预测，且只由显式使用运行期借用的代码承担）。**上限**（2026-10-26 裁定 D-5，台账 IR-M1）：计数物理为 32 位，写者哨兵占用全 1 编码（即 `u32::MAX`），最大读者数为 `u32::MAX - 1`；取读借用时先判借用冲突（遇写者得 `Borrowed`），再判溢出——读者数已达上限再递增为可恢复级故障（`BORROW_COUNT_OVERFLOW`，core/04 §7），不回绕。规则覆盖 handle 通道与普通对象通道（§7）的全部取计数点。
2. **handle 通道：返回错误**（C7）——`get()` / `get_mut()` 的一切失败（无效句柄、借用冲突）返回 `HandleError`；**登记的例外**是读者计数溢出（第 1 条，可恢复级故障）与域销毁期间 `new handle`（§2.2.1，致命级）；**主柄析构撞存活 guard 与域销毁遇存活 guard 都不是失败**：前者延迟析构并记轻微级事件（§2.2 第 2 条），后者按轻微级记录（§2.2.1）。**安全前提**：每个操作“先校验、后改状态”，失败不留下任何半改状态（§2.3），因此错误被捕获后继续执行不会出现悬垂 guard。原“不可 catch”的理由（catch 后 guard 存活而槽位已失效）只在“先改后查”时成立，已不适用。
3. **普通对象通道：可恢复级故障**——以下冲突无法以错误返回，为可恢复级故障（`RUNTIME_BORROW_VIOLATION`，core/04 §7；开发配置终止进程，生产配置拆除所在的隔离单元，next/02 §11）：
   - guard 存活（含逃逸后）期间，被借根对象经析构、`own` 移交或 `mut` 改写与之冲突（§7）。
   `rcheck` 只产生读借用（2026-10-25 第 5.1 节），读者之间不冲突，围栏内取 guard 本身不会失败。
   词法可判的冲突一律是编译错误（§6、A-12），只有别名不确定或 guard 逃逸的情形到运行期。
4. **域销毁期间 `new handle`**：致命级故障（`HANDLE_POOL_DESTROYING`，§2.2.1）。

### 3.2 确定性与可追踪（L0）

- 诊断与错误信息**不得依赖地址 / 分配序**等不可复现因素：使用**逻辑点位（源码位置）与句柄逻辑值 `{ idx, gen }`**，不用裸地址；
- 句柄表的分配与复用顺序确定（§2.1）；单域内无调度交错 ⟹ 同一程序同一输入恒得同一结果；与 next/02 §8.3 `DeterministicSim` 可回放性兼容；
- **诊断事件**（2026-10-25，批量裁定单 Q-H2）：调试构建中，每次句柄操作失败与每次普通对象通道故障都记录一条确定性诊断事件——源码位置、句柄逻辑值、相关 guard 的加锁点位、最近关联的 `@safe` 申明。即使调用方吞掉 `HandleError`，失败也能事后查到；发布构建可关闭；
- **无误报面**：正确程序（不撞锁、不用陈旧句柄）不会得到 `Borrowed` / `Invalid`，也不会触发故障——层间相干性（§6 条件 5）同时是免误报条件。

### 3.3 定位：须申明的逃生机制（L0）

运行期借用不是语言推荐的常规写法：逃逸的 guard 必须带 `@safe` 申明（§5.2），可被审计报告完整列出。handle 通道的失败是可处理的错误，由调用方决定恢复方式；普通对象通道的隐式冲突是程序缺陷，以可恢复级故障确定性兑现“申明被违反”（开发配置终止进程，生产配置拆除隔离单元）。

### 3.4 诊断可裁剪性（A-4）

两通道的检查都**常开、不可裁剪**：handle 通道的失败已是程序可观察的返回值，裁剪会改变程序行为；普通对象通道裁剪即摘掉唯一的 UAF 防线。`uncheck` 不豁免运行期借用检查。

### 3.5 主柄位置锁：词法可判的冲突是编译错误（A15 层间相干性，P-20 §3.1 + P20-R5）

引入主柄后，主柄所在的位置可以静态命名，§6 条件 5（静态知识存在处不许 fallback）对它生效。原“Handle 通道的对象无词法根”只对弱柄成立。**主柄位置锁**（机制同 core/02 §4.3 窄化锁的路径规则）：

1. **何时加锁**：经主柄取 guard 并绑定时（`val g: borrow T = <路径>.get()?`，`get_mut()` 同），`g` 持有该路径的锁，直到 `g` 死亡。`borrow T` 不是视图，不走 `Origin` 追踪，这是新增规则，不是 `retView` 的推论；
2. **什么是路径**：局部绑定、形参及其字段路径，不经动态下标、不经解引用。判定范围是**同一函数**，与块的嵌套无关；
3. **拦截**：锁存活期间，对该路径或其**持有前缀**做 `drop`、`own` 移交、覆写，报 **`E0202_VIEW_INVALIDATION`**——这三种操作必然销毁或移走主柄；
4. **作用域出口无冲突**：`g` 声明在主柄之后时，按 core/02 §3.2 的 LIFO 次序 `g` 先析构；声明在主柄之前的 guard 槽（`var g: borrow T? = null` 后赋值）比主柄长寿，赋值报 `E0202`（条件赋值按“可能持有”处理）；
5. **局部主柄的 guard 经块尾或 `return` 逃出（P20-R5）**：同函数内词法可判的局部主柄 `o: handle(own) T`（或窄化后的局部 `handle(own)? T`）所派生的 guard（含同块 `o.weak().get()?` 链式可判情形），经词法块尾表达式或 `return` 逃出 `o` 所在词法作用域、导致 `o` 在块 / 函数出口先析构的，静态报 **`E0202`**；形参、容器动态元素、结构体字段或 `heap` 间接持有的主柄仍按 §2.2 `Deferred` 协议兜底；
6. **不拦截，走 §2.2**：动态下标与容器方法（`v[i].get()?` 不加锁，所以 `v.push`、`v[j].get_mut()`、`v.clear()` 都不报静态错误，P-20 §6.1）；`mut` 传递（`reset(mut s)`、`self.touch()`：被调方是否销毁主柄不可判，且 guard 指向句柄表项不会悬垂，这与普通对象通道 A-12 的 `mut` 规则不同，那里 `mut` 可能搬移缓冲区）；没有绑定的 guard（临时 guard、经弱柄取的 guard、`@safe` 逃逸的 guard、经函数返回的 guard、已移交出本函数的 guard）。

正例（动态下标不加锁，冲突走 §2.2 `Deferred`）：

```jenny
struct T { v: i64 }

fn dynamic_index_ok(mut v: Vec<handle(own) T>, i: isize) -> i64 ! HandleError {
    val k: borrow T = v[i].get()?
    v.clear()                            // 合法：动态下标不加锁，撞 guard 时走 §2.2 Deferred
    return k.v
}
```

反例 1（覆写被锁路径，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }
struct Holder { owner: handle(own) T }

impl Holder {
    fn overwrite_locked(mut self) -> i64 ! HandleError {
        val g: borrow T = self.owner.get()?
        self.owner = new handle T { v: 1 }   // E0202：覆写被锁路径
        return g.v
    }
}
```

反例 2（移走持有前缀，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }
struct Pair { owner: handle(own) T }
fn consume(own p: Pair) -> void {}

fn move_locked_prefix(own pair: Pair) -> i64 ! HandleError {
    val h: borrow T = pair.owner.get()?
    consume(own pair)                        // E0202：移走持有前缀
    return h.v
}
```

反例 3（局部主柄的 guard 经 `return` 逃出，报 `E0202`）：

```jenny expect=E0202
struct T { v: i64 }

fn escape() -> borrow T ! HandleError {
    val o: handle(own) T = new handle T { v: 1 }
    return o.get()?                          // E0202：局部主柄的 guard 经 return 逃出，o 先析构
}
```

---

## 4. `borrow T`：运行期借用的首等值（L0）

> **本节验证状态**：C11/C13/C14 落锤；σ 零扩展与全出口解锁经 04 推演 §2.6 核验闭环；A-5 措辞与 A-8 布局于 2026-10-25 拍板。

### 4.1 类型谓词与定位

- **`UniqueMove`、`!Copy`、`!Send`**（方案 §8.4-3 落锤）：guard 拷贝由 core/02 §3.1 第 5 条 `E0211` 拦截；`own g` 易主由 σ 照常跟踪。
- **存在理由**（方案 §8.1 关键分岔）：「静态证明不了」分两种——**别名不确定**（句柄副本、擦除载荷、运行期下标 `v[i]`）借用区间仍词法可知，运行期锁直接有效；**区间不确定**（借用要逃逸出词法作用域：`return`、存容器）连何时解锁都不知道 ⟹ 必须把借用**具现为首等值**。fallback 的实质 = 把「`T` 的借用不确定性」转化为「guard 的所有权确定性」——这是它能并入现有体系而不破坏状态机的根本原因（04 推演 §2.6 验证成立）。
- **写权限随 guard 绑定权限（2026-10-24 命名提案 §9 第 4 条拍板，候选 A）**：经 `borrow(mut) T` 写 `T` 须对 guard 持有 `mut` 或 `own` 权限——`mut g: borrow(mut) T`、`own g: borrow(mut) T` 形参可写，局部绑定按 core/02 现行 `val`/`var` 规则（与 `heap T` 局部绑定同口径）；默认只读借入的 `g: borrow(mut) T` 只能读 `T`，与 core/02 参数默认只读借用总则一致，不设例外。
- **只读 guard 不接受 `mut` 授权（P20-R8）**：`borrow T` 不可经 `mut` 授权写，形参写 `mut g: borrow T` 无意义，报 **`E0106`**（guard 变体）；`borrow T` 形参只允许默认只读借入或 `own` 易主（`borrow(mut) T` 形参的 `mut` / `own` 授权照上条）。
- **句柄不自动脱壳，guard 透明投射成员（P20-R4）**：
  - `handle(own) T` 与 `handle T` **不参与** core/02 §2.5 的接收者自动脱壳：对句柄直接访问 `T` 的字段或方法（`h.id`、`h.m()`）报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，修复建议提示先 `h.get()?` 或 `h.get_mut()?`；
  - `borrow T` 透明支持 `T` 的字段读取与 `self` 方法调用（调 `mut self` 方法报可变性错误 `E0106`）；`borrow(mut) T` 在绑定自身具 `mut` 或 `own` 权限（上条）时透明支持字段读写及 `self` / `mut self` 方法调用；临时链式 `h.get_mut()?.m(...)`（含后置字段 `h.get_mut()?.f.m(...)`；`G-39`，2026-11-26 拍板）产出语句/调用作用域可写 `borrow(mut) T` 临时卫兵，允许调用 `mut self` 方法并在语句出口析构解锁（按 §3.5 第 6 条与 core/02 §4.3 第 1 条不加静态主柄位置锁，销毁冲突走运行期 `Deferred`；经 `h.get()?.m(...)` 调 `mut self` 报 `E0106`，后置路径穿过只读 guard 或复合视图字段报 `E0106`）；
  - 经两种 guard 调用 **`own self` 消费方法一律报 `E0211`**：guard 仅持表项借用锁，不得移出表内对象。规则写入 core/02 §2.5。
- **整值位置写 `*g`（P-28，core/02 §2.3.1）**：`*g` 是 guard 覆盖位置上的 `T`：`foo(*g)` 只读借出（派生视图的来源是局部卫兵，内联 `*(h.get()?)` 的来源是语句级临时，存入局部绑定或返回报 `E0207`）；`mut *g` 与 `*g = rhs` 要求 `borrow(mut) T` 且 guard 绑定具 `mut` / `own` 权限（同上条），`*g = rhs` 对表项槽原位先写后析构，写完归还卫兵；`borrow T` 只读卫兵上写报 `E0106`，`own *g` 报 **`E0211`**（guard 不拥有表项对象）；`*h.get_mut()? = rhs` 的临时可变卫兵保活到新值写入之后、旧值析构之前释放。模式匹配 `borrow T` / `borrow(mut) T` 内层结构或变体（含嵌套在 `some(...)` / 变体载荷内）同样必须显式写 `*g`，不写 `*` 报 `E0345`（`E0345-N340`；core/02 §2.3.1 第 5 条）。guard 的 `==` / `<` 报 `E0339`，内容比较写 `*g == *h`（台账 `D168`，指针 `==` 总则）。
- **禁止可空 guard（P20-R6）**：`borrow? T`、`borrow(mut)? T`（含括号分组 `(borrow T)?`、`(borrow(mut) T)?` 与别名展开 `G?`）一律不合法，源码写出报 **`E0304`**、泛型实参代入后出现报 **`E0305`**（next/00 §1.7.1 第 1 条：引用构造器外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw` 合法；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除 `arena('a)`）。Jenny 禁用显式 `Option<...>`（`E0107`），`(borrow T)?` 字段同禁；确需栈帧局部条件持锁，可由用户自定义 `TreeOnly` 枚举表达。
- **统一形态**：`h.get()`/`get_mut()` 与普通对象 `rcheck` 围栏内的借用返回**同一 guard 类型族**（`borrow T` / `borrow(mut) T`；`rcheck` 只产生 `borrow T`，2026-10-25），同一运行期原语、同一计数（方案 §8.3）。

### 4.2 σ 自动机零扩展与全出口解锁（L0）

guard 是普通 `NeedsDrop`/`UniqueMove` 绑定，σ 五态（Alive/Borrowed/MutBorrowed/FrozenByView/Moved）**全够用，零扩展**；解锁挂在其合成析构上，与自定义 `drop` 类型同一条织入通道（core/02 §3.2）。

**出口完备性**（04 推演 §2.6）：`return`、`?` 提前传播、`??`、`break`/`continue`/`raise`、分支汇合——**全部词法块出口由 core/04 §4 明文承接的 LIFO 级联析构解锁**，恰好一次：

```jenny
struct Session { user_id: i64, quota: i64 }
struct Quota { limit: i64 }
error DbError { Fail }
fn load_quota(g: borrow Session) -> Quota ! DbError { return Quota { limit: g.quota } }

fn all_exits(h: handle Session, flag: bool) -> i64 ! DbError {
    val g: borrow Session = h.get() catch e { return 0 }   // 出口 1：失败就地返回，g 未诞生
    if flag {
        return g.user_id                                   // 出口 2：return —— LIFO 析构 g → 解锁
    }
    val q: Quota = load_quota(g)?                          // 出口 3：? 传播 —— 词法块出口同样触发级联析构
    val g2: borrow Session = own g                         // own 易主：σ(g) := Moved，解锁义务随 g2
    return g2.quota + q.limit                              // 出口 4：g2 析构 → 解锁（恰好一次）
}
```

- **`drop g` 提前解锁**（2026-10-25 表面统一 S5）：guard 是普通 `UniqueMove` 绑定，`drop g` 即提前执行其出口动作（读计数 −1 / 写锁复位），σ(g) = Moved，出口不再解锁。
- **围栏 guard 存活期内对清单根对象的冲突操作（2026-11-14 用户裁定，依据本条与 §6 A-12）**：`rcheck` 取出的 guard 存活期间，同函数内对它的根对象（或持有前缀、内部，锁粒度是根对象，§6 条件 4）做 `own` 移交、`drop`、整体 / 内部覆写、`mut` 出借（含 `mut self` 方法，如 `v.clear()`、`v.push(…)`）静态报 `E0202`。这里 `mut` 也拦，与主柄位置锁（§3.5 第 6 条：不拦 `mut`）不同——普通对象通道的 `mut` 可能搬移缓冲区使 guard 悬垂；guard 死亡（作用域出口、`drop g`、易主）后解除，只读使用不受影响。
- **借出期间对根对象写 `drop`**：guard 的 Live 词法可判时（同函数内对同源绑定 `drop`；经主柄取的 guard 见 §3.5 主柄位置锁）为编译错误（σ 上为 `Borrowed`，`E0202`）；guard 经 `@safe` 申明逃逸后别名不可词法判定，销毁时计数 ≠ 0 按 §7 运行期检查，为可恢复级故障——作用域出口与 `drop x` 同一检查（A-12）。
- **无双解**：`own g` 移交净零（core/02 §2.2 易主公理），旧主 Moved 出口跳过、新主析构一次；分支汇合由 core/02 §3.1 第 6 条 φ-join 统一为 Moved。
- **故障路径**（2026-10-26）：开发配置下进程终止，无需解锁；生产配置下隔离拆除按 LIFO 析构 guard，照常解锁（next/02 §11.3）——guard 所在的单元被整体丢弃，解锁只为保持计数一致，供同域销毁协议使用。
- **先例**：next/02 §6.3「闭包以错误退出时同样织入解锁」是同一义务在锁守卫上的既有先例。

**锁区间的确定性**（A-5，2026-10-25）：**解锁点 = guard 的析构点，由 σ 跟踪与 LIFO 织入静态确定；逃逸不改变确定性（容器 / 宿主 / 闭包环境 / 续体帧析构即解锁），只改变区间长度。**

### 4.3 物理布局（A-8）

**不进规范**：规范只承诺 guard 解锁恰好一次、出口确定（§4.2），布局属实现选择，移入实测档。guard 是 `UniqueMove`，不能进错误载荷（core/04 §2.3），原 8B 方案“可入 Tier-1 载荷”的理由不再适用；诊断构建可在 guard 中附 gen 快照做自校验。

### 4.4 计数访问路径

guard 经 `idx` 寻址句柄表项（Handle 通道）或编译期槽位 / 堆对象侧载体（普通对象通道，§7），**计数位置编译期可知**（健全性条件 3）——guard 类型本身即声明，其计数目标在类型层面可检索。

---

## 5. 显式声明制（L1 表面 / L0 裁定）

> **本节验证状态**：C12 落锤（显式声明 + 逃逸警告 + 强制申明）；04 推演 §2.8 核验闭环；`rcheck` 定名（A-11）与 `@safe` 接入诊断（A-10）于 2026-10-25 拍板；逃逸警告码已定为 `W0201_GUARD_ESCAPE`（2026-10-28 B6c 落地）。

### 5.1 两种声明形态

1. **声明即类型**：`h.get()` 等返回 `borrow T`——guard 类型本身即声明，源码可检索、可入审计报告（方案 §8.6-1）。
2. **普通对象的运行期借用须显式围栏标记**（A-11，2026-10-25 拍板）：`rcheck(x, ...) { ... }`，括号内列出被借的根对象：
   - `rcheck` 为**上下文关键字**，只在语句开头、其后紧跟 `(` 时生效（保留字仍为 49 个），文法 `RcheckStmt`（next/00 附录 A，已随 `S2.2-1` / `S2.2-2` 放开门禁并落地）；
   - 与 `uncheck(seq1, ..., seqN)` 的“列出集合 = 义务全集”（core/04 §5.3）反向对偶；计数在被借对象上，围栏列出的正是被借对象集合；
   - **围栏内取 guard 的路径（`G-49`，2026-12-02 拍板）**：对清单内对象的**下标与字段访问路径**（`v[i]`、`v.f`、`v.f[i].g`），在围栏内进入 `borrow T` 绑定位置时产生运行期**读**借用，绑定须写明 `borrow T`（声明处类型可见本就要求标注）；清单对象上的只读方法调用不自动包装为 guard，传入 `borrow T` 位置按普通类型兼容判定报 `E0345`；
   - **只允许读借用**（2026-10-25 用户裁定：运行期借用是逃生手段，不宜添加过多特性）：`rcheck` 内不产生 `borrow(mut) T`（绑定写成 `borrow(mut) T` 报 `E0326`），普通对象的修改走静态 `mut`；因此本通道计数只有读者，读者之间不冲突，只剩根对象的析构、`own` 移交、`mut` 改写与存活 guard 的冲突（§3.1 第 3 条、§7）。`borrow(mut) T` 只由 handle 的 `get_mut()` 产生——handle 是规范指定的可变图机制。

```jenny
struct Session { user_id: i64 }
fn print(x: i64) -> void {}

fn coherence(v: Vec<Session>, i: i64) -> void {
    rcheck(v) {                              // 显式对象清单 = 被借对象集合
        val g: borrow Session = v[i]         // 动态下标：静态知识缺席，运行期借用启用
        print(g.user_id)
    }                                        // 围栏出口：guard 级联析构 → 解锁
}
```

3. **存储类别即声明**（2026-10-28 落地，M-K3-02，取代“编译器不做任何静默运行期借用”；[core/00](../core/00_memory_model.md) §6 第 4 条）：静态类别（栈、异步帧、原生堆）上编译器不生成运行期借用，需要时用户以 `rcheck` 或 `borrow T` 显式开启；共享类别（托管堆、Arena）的见证是该类别定义语义的一部分，写出 `gc T`、`arena T` 即声明；句柄的见证始终显式。调试构建的审计报告列出全部隐式守卫点位与显式 guard、`@safe` 申明。原文（方案 §8.6 落锤）：运行期借用付出运行期代价并携带失败风险，必须在源码中可见、可被静态分析产出审计信号；§8.3 的隐式 fallback 方案随之废弃。

### 5.2 逃逸警告 + `@safe` 强制申明协议（L0 落锤）

- **逃逸即默认警告**：guard 被 `return` / 存入堆或更长寿的树形结构（非树存储直接拒绝，§5.3）/ **被闭包捕获 / 跨越 `.await` 存活于续体帧**（后两种 2026-10-25 补明，用户：“闭包和 continuation 中 borrow 也会跨越围栏”）即触发默认警告 **`W0201_GUARD_ESCAPE`**（2026-10-28 定码）——这是有意的表达力红利（方案 §8.3）：现行 `E0203`/`E0207` 的硬拒绝变为「运行期检查 + 可观测成本」，非词法借用首次可表示。
- **`rcheck` guard 不得逃逸出围栏块**（2026-10-28 落地，M-K3-08；core/00 A9、A10）：`rcheck` 产出的普通对象 guard（以及任何装着它的值：结构体、元组、枚举、数组、捕获它的闭包）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（自由函数、方法、内建容器方法；被调方把它存到哪里调用方看不到，2026-11-14 用户裁定；只读传参不算）、被围栏外存活的闭包捕获，报 **`E0227_RCHECK_GUARD_ESCAPES_FENCE`**，`@safe` 不豁免——普通对象的计数槽是函数内的编译期槽位（§7），guard 离开围栏后调用方的析构、`own`、`mut` 看不到它。需要跨函数或入容器持有时改用 `handle T`。上面的逃逸警告只适用于句柄 guard；
- **消警须标注 + 必填申明文字（统一协议见 [`next/09`](./09_attributes_registry.md) 与 [`next/00` 附录 A `AnnotatedStmt`](./00_syntax_and_control_flow.md)，`P-07 §3.4` 2026-11-22 合入）**：`@safe("guard 寿命受 session 表约束：析构主柄前全部归还")`——**申明文字为必填非空字符串，空标注 `@safe` 或空串 `@safe("")` 均报 `E0112`**；可消除警告为封闭集合（`W0201` / `W0306`；原 Arena 逃逸警告 `W0204` 已随 `P-35` 退役），覆盖范围内无任何可消除警告时报 `W0307_UNUSED_SAFE_ATTR`；支持函数级（`FnDecl` 现行）与语句级（`Stmt`，仅覆盖紧跟的一条简单语句，不进入闭包体、禁附着 `if`/`match`/`while`/`for`/`guard` 与块尾表达式，违者报 `E0112`；语句级已随 `S2.3` 放开）。警告可压、责任不可隐。
- **审计聚合**：全部 guard 点位 + 逃逸点位 + 各自安全性申明汇入诊断/审计报告，供两阶段迭代的评审环节消费（方案 §8.6-4）。

正例（带必填非空申明文字消除 `W0201`）：

```jenny
struct Session { id: i64 }

@safe("guard 寿命受 session 表约束：连接关闭时先归还全部 guard 再析构主柄")
fn checkout_ok(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?                                // 标注带必填申明文字 → 消警
}
```

反例（空 `@safe` 缺少必填申明文字，报 `E0112`，且 `W0201` 不被消除）：

```jenny expect=E0112,W0201
struct Session { id: i64 }

@safe                                            // ❌ 空标注：缺少必填申明文字，报 E0112，且 W0201 不被消除（next/09 参数形态不符）
fn checkout_bad(h: handle Session) -> borrow Session ! HandleError {
    return h.get()?
}
```

### 5.3 非树存储禁令：`TreeOnly`（L0，2026-10-26 全量推演 G6，用户拍板方案 A；2026-10-28 `ContainsGuard` 并入 `TreeOnly`，M-K4-02、M-K4-03）

**谓词** $\text{TreeOnly}(T)$（值必须留在树形存储中），按结构归纳：

- `borrow T` / `borrow(mut) T` 与冷 `Fiber<T ! E>` 为真（原 `ContainsGuard` 是其中 guard 的部分）；
- **`handle(own) T` 与 `handle T` 为假**（P20-R7，P-20 §4）：主柄不是 `TreeOnly`，所以句柄载荷（如父节点 `Node`）与 `gc` 对象可以持有 `handle(own) Child`——外层析构时合成析构自动级联析构主柄；GC 追踪覆盖不变（整张句柄表是 next/03 §3.2 第 5 类复合根，按表项 `type_id` 取 `trace_fn`，无需经 `handle(own) T` 索引二次追踪）；域结束兜底不变（§2.2.1 第 4 条）；`borrow T` / `borrow(mut) T` 保持 `TreeOnly`；
- struct、enum、元组、定长数组、`T?` 按成员归纳；
- 一切带类型实参的类型按类型实参归纳，例如 `heap U`、`Vec<U>`、`SlotBuf<U>`、`HashMap<K, V>`、`LocalChannel<U>`、`CompletionFuture<U, E>` / `CompletionSender<U, E>`；
- 泛型在定义处推迟，实例化后检查（类型良构谓词，next/01 §4.1 K1 第 4 条）。

**擦除点拒绝**：从 $\text{TreeOnly}$ 为真的具体类型构造 `heap dyn` / `gc dyn`，或以 `own` / `copy` 捕获 `TreeOnly` 值构造 `heap fn` / `gc fn`，在擦除点报 `E0335`。于是四种擦除类型的 $\text{TreeOnly}$ 恒为假，持有擦除类型的宿主不必保守处理。

**非树宿主**（以 [core/00](../core/00_memory_model.md) A12 受限宿主表与 §10.1“树形存储”定义为准，M-K5-03）：以下位置的完整类型须满足 $\neg\text{TreeOnly}$，违者报 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`，`@safe` 不豁免：

- 句柄载荷（`handle T` / `handle(own) T` 的 `T`，含 `new handle T`）；
- `gc` 对象类型（`gc T` / `gc(weak) T` 的 `T`，含 `new gc T`）；
- `shared` 载荷——本已被 `Send` 排除，这里只是重申；
- `@tls static` 的类型；
- `LocalChannel<T>` 的 `T`、`CompletionFuture<T, E>` / `CompletionSender<T, E>` 的 `T`、`E`（计数共享状态，next/02 §3、§7.1，M-K4-05）。

句柄载荷与 `gc` 对象类型这两类宿主按类型位置判，字段、形参、返回、局部、类型实参、别名展开与构造点同一口径，具体类型与泛型实例化一致（`D301`，用户 2026-11-28）。

**实现归属（2026-11-28 `D301` 收口刷新）**：句柄载荷（`S2.2-1` 起，`E0335-N1`）与 `gc` 对象类型（`S2.4-1` 起，`E0335-N6`）均已实现，并随 `D301` 统一按类型位置（含 `handle` / `handle(own)` / `gc` / `gc(weak)` 及可空形态）与泛型实例化同源检查；其余宿主仍在门禁之内，随各自特性放开时补判定：`shared` 载荷（`S3.3`，本已被 `Send` 排除）、`@tls static`（`@tls` 属性仍是 vnext，随 `S3.4`）、`LocalChannel<T>` / `CompletionFuture` / `CompletionSender`（`std.sync` 尚无，`S3.3`）。

全局 `static` 与 arena 对象本已禁止（`E0704`、`E0327`）。`FiberLocal` 不在其中：它在域结束第 1 步随纤程析构，早于句柄表（next/03 §12）。

**仍然允许**：返回值、帧内局部、帧所拥有的独占 `heap` 树、栈闭包捕获、跨 `.await`（留在帧内）——C17 的其余表达力不变。需要长期持有时，存 `handle T` 本身，用时再 `get()`（与 next/04 对长期持有 `arena T` 的建议相同）。

**结果**：域结束时（next/03 §12 第 2 步）句柄表项的计数必为 0。§2.2.1 第 2 条的“计数非零”分支改为防御性分支；无环顺序依赖泄漏（27/D-1）与 `gc ↔ borrow` 跨存储借用环（独立推演 W7 S6）都在构造点被截断。另需注意：`handle(own) T` 不属 `TreeOnly`，因此 `gc O → handle(own) T → T → gc O` 属于合法但会在域存续期持续泄漏的跨界强环（后备追踪无法打断，仅在域结束第 2.1 步句柄表销毁时顺手解开，见 §2.2.1）；编译期在**全部 `gc_policy` 档位**均报 **`W0308_GC_POTENTIAL_STRONG_CYCLE`** 提示改用 `gc(weak)` 或弱柄 `handle T`（`P-04 §3.3.3` / `Q8`，[next/03 §13.3](./03_gc_and_managed_heap.md)）。

**`@safe` 文字接入诊断**（A-10，2026-10-25）：写入诊断事件（§3.2）与审计报告的 guard 条目——“最近关联的 `@safe` 申明”一栏，使失败现场直接呈现“谁承诺了什么、哪条被打破”。

---

## 6. 健全性五条件（L0：缺一即内存不安全）

> **本节验证状态**：方案 §8.2 固化；条件 1、2 于 2026-10-25 随失败语义改写；A-12 边界规则同日拍板。

1. **失败不留半改状态**（2026-10-25 改写）——handle 通道每个操作先校验、后改状态，失败返回 `HandleError`；无法拒绝执行的冲突（普通对象通道）为可恢复级故障、不可 catch（§3.1，core/04 §7）。原条文“一律 abort、不可 catch”的前提（先改后查）已由“先校验、后改状态”消除。
2. **读写分离**——读共享、写独占；冲突在 handle 通道返回 `Borrowed`，在普通对象通道为可恢复级故障（§3.1；与方案 §7.1 同源）。
3. **计数位置编译期可知**——fallback 本身是编译期决策 → 只有被运行期借用过的绑定/类型才付计数成本，**无全民税**（三通道载体见 §7）。
4. **锁粒度 = 根对象**——借字段锁整对象（保守但简单）；锁定期禁销毁、禁 `own` 移动（移动使 guard 指针悬垂）、禁 `mut` 改写。
5. **层间相干性**（[core/00](../core/00_memory_model.md) A15 判定分层的实例，2026-10-28 M-AX-03）——静态知识存在处不许 fallback：对处于静态 `Frozen`/`MutBorrowed` 的对象申请冲突的运行期借用仍是**编译错误**；运行期借用只在静态知识缺席处启用（动态下标、擦除载荷、词法外逃逸）。该条件同时是免误报条件（§3.2）。

**编译错误与运行期检查的边界**（A-12，2026-10-25）：**guard 的 Live 词法可判的冲突（同函数内对同源绑定 `own` / `mut` / `drop`）一律编译错误；仅别名不确定或 guard 逃逸出词法可判范围的冲突归运行期。** 两通道分别书写：Handle 通道：**弱柄**的对象无词法根（访问全经 guard），条件 5 对它永不触发，冲突全部在运行期（返回错误）；**主柄**的位置可静态命名（P-20），条件 5 对它生效——词法可判的 `drop` / `own` 移交 / 覆写 / guard 逃出主柄作用域是编译错误（`E0202`，§3.5），其余别名不确定的情形走 §2.2 `Deferred`。普通对象通道（`rcheck`）才存在静态 / 运行期的分野，条件 5 同样适用于它。

---

## 7. 计数位置三通道（L0）

> **本节验证状态**：栈绑定通道落锤（方案 §8.2-3）；Handle 通道随 C16 改为句柄表项；堆对象侧 2026-10-25 拍板（C18），core/00 附录 B 第 4 条同批关闭。

健全性条件 3 的载体按绑定位置分三通道：

| 通道 | 计数载体 | 状态 |
| :--- | :--- | :--- |
| **栈绑定** | **编译期槽位**：函数内部分配决策加隐式计数槽，无跨模块可见性 | ✅ 落锤（方案 §8.2-3；04 推演 §2.5 成立） |
| **Handle 对象** | **句柄表项**：计数是表项字段（§2.1），句柄表随第一次 `new handle` 创建 | ✅（2026-10-25 C16） |
| **堆对象侧（`heap T` 堆壳）** | **两种实现候选，均符合本节规则**（C18）：(a) **域级侧表**——对象地址 → 计数，只为此刻正被运行期借用的对象存条目，计数回到 0 即删除，布局不变；(b) **类型级头部计数字**——需要检查的类型，其堆盒头部带一个计数字。(a) 可视为 (b) 的稀疏化优化。**源码层不要求类型标记**：分离编译下用 (a)；(b) 需要在类型布局确定时知道该类型是否被运行期借用，只在整程序构建中可用 | ✅（2026-10-25） |

`gc` 对象的访问登记（next/03 §8.6）复用 (a) 域级侧表，以对象头标志位作快速路径（2026-10-26）。

**WorkStealing 与跨线程只读共享**（2026-10-26 全量推演 C-34）：

- WorkStealing worker 没有堆域，每个 worker 一张运行期借用侧表（与 next/04 §3.2 每 worker 一张 arena 表相同）；
- guard 为 `¬Send`，不能跨 `.await` 留在任务帧中，所以任务内 `rcheck` 的全部借用都落在一次连续执行内；任务结束或故障拆除时，该任务在侧表中的条目必为空；
- 对 WorkStealing 上的对象，以及经 `spawn_parallel` 跨线程只读共享的对象，固定采用 (a) 侧表，不用 (b) 头部计数字——(b) 是非原子的，多个 worker 同时对同一只读共享对象 `rcheck` 会发生数据竞争。

**冲突操作的运行期检查**（2026-10-25，台账 H-3，L0）：guard 存活期间，被借根对象的**销毁、`own` 移交、`mut` 改写**均为冲突（健全性条件 4）。
- 词法可判的冲突（guard 与这些操作在同一词法范围内）是编译错误（A-12）；
- 别名不确定时（2026-10-28 起 `rcheck` guard 不得逃逸出围栏块，§5.2，原“guard 逃逸后”的情形不再出现），类型（无生命期参数）不记录 guard 借的是哪个对象，调用方的静态检查看不见冲突——此时由这些操作**在运行期检查根对象的计数**，冲突为可恢复级故障 `RUNTIME_BORROW_VIOLATION`（析构、移交与普通 `mut` 调用都没有错误返回的位置；2026-10-26 故障分级，原为 abort）；
- 检查义务只落在可能被运行期借用的对象上：**各模块编译产物记录本模块对哪些类型执行运行期借用**（推导诊断事实，core/04 §5.1），跨模块汇总得到“运行期借用类型集”；集合外类型的析构、移交、`mut` 改写不做检查，不收全民税。
- **实现说明**（07 号推演 D-1）：分离编译时，先编译的模块不知道后编译的模块会对哪些类型执行运行期借用；检查点以“按类型的链接期常量”织入——每个类型一个链接期标志，默认为假，任一模块对该类型执行运行期借用即置真；链接期优化下对假标志的检查整段消去，否则剩一次可预测的分支。

**历史**：方案 §8.2-3 原文“堆壳头加一字”使 `heap T` 的布局依赖全程序知识（04 推演 F-2）；2026-10-25 以“不要求类型标记 + 跨模块推导事实 + (a) 侧表”解决，(b) 保留为整程序构建下的选项。core/00 附录 B 第 4 条（对象元信息三通道、堆全域统一头 vs 域级侧表）随之关闭：不做堆全域统一头。

---

## 8. 线程规则：`!Send` 与跨线程出路（L0）

> **本节验证状态**：C11 落锤；04 推演 §2.7 核验闭环（与 next/02 §5.1 结构归纳、next/03 §2.4 域亲和先例逐字同构）；`Send` 归纳基例缺口（02 卷推演 F-02）已于 2026-10-25 关闭（next/02 §5.1 判定表第 3 行）。

1. **`handle(own) T`、`handle T` 与 `borrow T` 均 `!Send`（且 `¬Sync`）**：借用计数非原子 + 池索引绑定私有域 ⟹ 跨线程发送即跨域 UAF（方案 §8.4-3 落锤）。已列入 next/02 §5.1 判定表第 3 行（域绑定，2026-10-25；P20-R7 补入 `handle(own) U`，同表 `ThreadLocal` 行报 `E0713`）。
2. **跨域投递静态拦截**：`spawn_parallel` 的 Send 约束在入口报 `E0704`；全局 `static` 仅允许常量或 `shared(mode) T`（next/02 §5.2 分流），持有 `handle T` / `handle(own) T` 的全局 static 同样 `E0704`。
3. **StrandSerial 迁移一致性**：`@tls static` 域局部、随域迁移（next/02 §2.1）；句柄表同为域级 ⟹ 域随 Strand 迁移时一并走，挂起帧内的 Handle / guard 不失效。**`WorkStealing` 任务没有堆域**：句柄分配作为推导诊断事实（`AllocHandle`，core/04 §5.1）出现在推导集中，`spawn_parallel` 投递入口与 `AllocGC` 同样拦截（2026-10-25，台账 H-1）；句柄值与 guard 本身 `!Send`，入口同时拦截。
4. **跨线程共享的唯一合法出路**：`shared(mode) T`（原子 RC / 锁，按 Mode 裁定）通道——见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md) §5 与 next/03 §2.4「跨线程唯一合法路径」清单（04 推演 §2.7-4 兼容确认）。

反例 1（跨线程借用 guard，`E0704`；依赖 M6 `async fn` / `fiber.scope`，当前处于 `E0109` 门禁内）：

```jenny skip=m6
// ❌ 反例 1：跨线程借用 guard（E0704；2026-10-25 改写：原示例把 heap fn 传给接收 Fiber 的 SyncContext.spawn_parallel）
async fn leak(h: handle Session) -> void ! AnyError {
    val g: borrow Session = h.get()?
    fiber.scope(fn[g](mut s: FiberScope) -> void ! AnyError {
        s.spawn_parallel(fn[g]() -> void ! AnyError { print(g.user_id) })?   // 拒：只读借用捕获要求 Sync，borrow Session 为 ¬Sync
    }).await?
    return
}
```

反例 2（全局 `static` 持有 Handle，报 `E0704`）：

```jenny expect=E0704
struct Session { id: i64 }

// ❌ 反例 2：全局 static 持有 Handle（E0704 static 分流）
static SESSION: handle Session = null   // 拒：全局 static 仅允许常量或 shared(mode) T
```

---

## 9. L2 性能目标（目标值，待实测）

> **本节验证状态**：全部为 L2 目标值，未经任何实测；与"零开销/100%"旧措辞的降级对齐。

- 借用计数开销：单线程普通增减，get 点与 guard 析构点各一次——**目标值（待实测）**：可预测的常数级开销，且仅由显式 opt-in 的运行期借用承担，不动其他类型的零成本承诺（方案 §7.1 推论 5）。
- gen 校验与失效：主柄析构的失效步骤与 `get` 均 O(1)、0% 扫描（与 weak ABA 同构，方案 §7）——**目标值（待实测）**。
- 计数位宽与回绕边界（A-7）：gen 与读者计数为 u32；gen 到上限的表项退役、永不回绕（§2.2，2026-10-28 M-V4-02）；读者计数达到上限再递增为可恢复级故障 `BORROW_COUNT_OVERFLOW`（§3.1 第 1 条，2026-10-26 取代原“上限不可达，属已接受边界”）。
- 句柄表间接访问：`get()` 比就地存放多一次指针追随；每次 `new handle` 一次对象分配——**目标值（待实测）**。

---

## 附录 A：拍板记录（2026-10-25）

> 全部条目于 2026-10-25 按 [handle 批量裁定单](../../../plan/archive/handle_batch_decisions.md) 拍板；落点为本卷正文。原 A-6 由 2026-10-24 C15 解决。

| # | 事项 | 结论 | 落点 |
| :- | :--- | :--- | :--- |
| A-1 | 销毁语义基石 | 逻辑失效（gen++）+ **对象即时回收** + 表项跨类型复用 + `type_id` 校验（随方案二改写）；2026-11-12 起触发点由 `invalidate()` 改为主柄析构（P-20，`invalidate()` 已删除） | §2.2 |
| A-2 | 池粒度 | **每域一张统一句柄表**（方案二，用户提出） | §2.1 |
| A-3 | 校验次序与失败定名 | 先空值 / gen / 类型、后锁，失败不改状态；`get()` / `get_mut()` 失败返回 `HandleError.Invalid` / `Borrowed`；`HANDLE_STALE_INVALIDATE` 退役 | §2.3 |
| A-4 | 诊断可裁剪性 | 两通道均常开、不可裁剪；`uncheck` 不豁免 | §3.4 |
| A-5 | 推论 1 措辞 | 解锁点 = guard 析构点；逃逸只改变区间长度 | §4.2 |
| A-7 | 位宽 | gen 与计数 u32；null 编码 `idx = u32::MAX` | §1.1、§9 |
| A-8 | guard 布局 | 不进规范，移入实测档 | §4.3 |
| A-9 | 销毁协议 | 句柄表 `Destroying` 协议；借用计数非零的表项跳过、此时不释放句柄表，记录轻微级诊断（2026-10-26 故障分级，取代同日 D-3 的 abort） | §2.2.1 |
| A-10 | `@safe` 接入诊断 | 写入诊断事件与审计报告 | §3.2、§5.2 |
| A-11 | 围栏定名 | `rcheck(x, ...) { ... }`，上下文关键字，`RcheckStmt`；围栏内取 guard 须标注 `borrow T`；只允许读借用（同日用户裁定） | §5.1 |
| A-12 | 编译错误与运行期检查边界 | 词法可判一律编译错误；两通道分节 | §6 |
| A-13 | 堆对象侧计数载体 | (a) 侧表 / (b) 头部计数字并列；不要求类型标记；检查范围由跨模块推导事实确定；WorkStealing 与跨线程只读共享对象固定用 (a)，每 worker 一张（2026-10-26） | §7 |
| A-14 | 载荷含 `gc` 的根登记 | 整张句柄表作为复合根（next/03 §3.2 第 5 类），按表项 `type_id` 取 `trace_fn` 供后备追踪；载荷中的 `gc` 字段与其他持有位置一样计数（2026-10-26 统一引用计数，next/03 §2.2）；域结束时句柄表在 next/03 §12 协议中的位置为第 2 步 | §2.2、next/03 §3.2 / §12 |
| A-15 | 地址稳定的实现形态 | 关闭：对象单独分配不移动，表可搬移 | §2.1 |

**风险项 RISK-1：已关闭**（2026-10-26 全量推演 G6，用户拍板方案 A）。§5.3 非树存储禁令使合法程序中的 guard 只能位于树形存储（帧、帧拥有的独占 `heap` 树、栈闭包环境、`FiberLocal`）。它们都在域结束协议处理句柄表之前析构，所以域结束时句柄表项的计数必为 0。推演结论（[27 号](../tests/27_w7_risk1_guard_cycles_dry_run.md)、[独立推演 W7](../tests/independent/W7_risk1_guard_cycles.independent.md)）记录在案：
- 原登记中的“直接自环、互环”在 API 层面不可构造：读 guard 与写 guard 互斥；
- `shared` 载荷本已被 `Send` 排除；
- 真实的泄漏路径是无环的顺序依赖，以及 `gc ↔ handle` 跨存储环，两者都被 §5.3 截断。

> 原登记（存档）：**风险项 RISK-1（2026-10-26 登记，用户裁定暂缓推演）：逃逸 guard 造成的计数环与域销毁泄漏。** guard 是计数引用，C17 允许它带 `@safe` 逃逸到字段 / 容器，规范没有限制它进入句柄对象、`gc` 对象、`shared` 载荷或 `@tls static`。由此可构造自环（句柄对象持有指向自身的 guard）、互环与跨存储环（`gc` ↔ 句柄），线程结束时计数无法归零，§2.2.1 的销毁协议只能泄漏（2026-10-26 按故障分级定为轻微级）。另有两处相关缺口（2026-10-26 已由 [next/03 §12](./03_gc_and_managed_heap.md) 域结束协议关闭：`@tls static` 按初始化逆序析构，各存储的销毁顺序已定义）。内存泄漏不致命，**待对象模型设计全部敲定后统一推演**。候选结构性修复（未裁定）：guard 不得进入非树存储（按结构归纳判定，同 next/04 `ArenaStorable` 已禁止 `borrow T`）+ 定义域销毁顺序，使销毁时计数非零成为不可能状态。出处：[abort 盘点提案](../../../plan/archive/abort_inventory_and_alternatives.md) §2.5 R13′；台账 RISK-1。

**A-6 已解决（2026-10-24，C15）**：弱柄 `handle T` 直接内建 null，8B 零膨胀；不再引入 `handle? T`（报 `E0301`）。可空主柄写 `handle(own)? T`（§1.5）。

### 附录 A.2：P-20 合入记录（2026-11-12，`S2.2-0`）

| 来源 | 事项 | 落点 |
| :-- | :--- | :--- |
| P-20 §2–§3、§6 | 主柄 / 弱柄分离、`.weak()`、主柄位置锁、`Deferred`、`is_borrowed()`、容器多元素借用、弱柄 `Eq`；`invalidate()` 删除 | §1.1、§1.2、§1.4、§2.2、§2.3、§3.5 |
| `P20-R1` | `handle T?` / `handle(own) T?` → `E0304`（实例化 `E0305`），不用已退役的警告码；`handle? T` → `E0301` | §1.1 |
| `P20-R2` | `next/00` §1.7.1 矩阵增 `handle(own)` / `handle(own)?` 行 | next/00 §1.7.1（本卷引用） |
| `P20-R3` | 可空主柄：空操作、窄化锁、`.take()`、消费解包 | §1.5 |
| `P20-R4` | 句柄不自动脱壳（`E0339`）、guard 透明投射、`own self` 经 guard `E0211` | §2.3、§4.1 |
| `P20-R5` | 局部主柄的 guard 经块尾 / `return` 带出 `E0202` | §3.5 第 5 条 |
| `P20-R6` | `borrow? T` / `borrow(mut)? T` 不合法 | §1.1、§4.1 |
| `P20-R7` | `TreeOnly` / `DomainBound` / `!Send` 落点 | §5.3、§8 第 1 条 |
| `P20-R8`～`R11` | `mut g: borrow T` → `E0106`；引用构造器作 `impl` 目标 `E0516`；弱柄判空不是窄化；别名展开同查 `E0301`、`E0304`、`E0331` | §4.1、§1.1、§1.2 第 2 条 |
| `P20-R13` | `type_id` 的“同一实例”含 `pkg_id` | §2.1.1 第 2 条 |
| `P20-R12`、`R14` | 随 P-26 / `S2.2-1` 承接，本次不落卷 | — |

## 附录 B：引用关系

- 上游公理层（引用不复制）：[`../../mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md)（§2.3 静态/动态边界、§3.2 表示矩阵、§6 五条定位、附录 B 第 4/8 条）、[`../../mvp/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md)（σ 状态机、易主公理、φ-join、LIFO 级联析构）、[`../../mvp/specs/core/04_errors_and_effects.md`](../core/04_errors_and_effects.md)（`catch`/`?` 出口析构、Tier-1 载荷、`uncheck` 围栏）。
- 平级 vNext 卷：[`./00_syntax_and_control_flow.md`](./00_syntax_and_control_flow.md)（关键字表、`dyn` 占用）、[`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)（`Send`/`Sync`、`E0704`、static 分流、`DeterministicSim`）、[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md)（`JnGcHeapDomain`、weak 侧表 ABA、`GcTrace` 白盒清单）。
- 方案与推演：[`../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md) §7/§8（权威落锤文本）、[`../tests/04_handle_runtime_borrow_dry_run.md`](../tests/04_handle_runtime_borrow_dry_run.md)（纸面推演，全部建议已于 2026-10-25 拍板并落地）。

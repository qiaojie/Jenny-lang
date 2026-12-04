# Jenny vNext 规范 · 04：Arena（`arena T`：运行期校验胖指针 + 单所有者批量分配域）

> **成熟度**：**现行（v0.2 S2.8 升格）**（同步条款已闭环并随 `S2.8` 升格现行；2026-10-25 第七轮批量裁定、08 号增量推演 0 🔴 后由草案升候选；目录不代表成熟度，汇总见[总索引](../README.md) §2；2026-11-22 `S2.3-0` 合入 `P-07 §3.3`/`§3.4` 与 `P-21 乙`；2026-11-24 `S2.3-1b`/`S2.3-1d` 合入 `P-35` 全量落地）
> **2026-11-24 `S2.3-1b` / `S2.3-1d` 提案合入（`P-35`，2026-11-24 拍板并全量落地）**：① **整体移除 Arena 品牌系统**（`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`、`narrow_to()`、`ContainsBrand`、`ArenaError.BrandMismatch`），词法层遇到 `'ident` 直接报 `E0105` 并提示删去品牌；② **退役 6 个品牌诊断码与 `W0204`**：`E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334` 及 `W0204`（全名移入 `next/08 §3` 退役名）；③ **统一为无品牌胖指针与双轨直访模型**：`BumpArena` 与 `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 均为内建可空胖指针，经 C15 规范化满足指针级 `Eq`（禁 `Hash`/`Ord`），允许 `typeid<BumpArena>()` 与含 `BumpArena` 宿主的 `typeid`（修复 `D243`）；`S2.3-1d` 同批落地 `@safe("非空理由")` 放行 `E0329` 启用运行期校验直访（失效报 `ARENA_STALE_ACCESS`，冲突报 `RUNTIME_BORROW_VIOLATION`）、默认轨借用冲突返回 `ArenaError.Borrowed` 及 R4 封闭局部域溯源（`E0322`）。下文历史条文凡与此冲突者，以本批合入条文为准。
> **2026-11-22 `S2.3-0` 提案合入（`P-07 §3.3`/`§3.4` + `P-21 乙`）**：① 裁撤冻结 `Vec` 与非平凡 Arena 对象，`ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`，以 `arena []T` / `arena(mut) []T`（24B，§6.6）取代冻结 `Vec`；② `arena(mut)` 保留单对象/单切片元素 `mut self` / `mut` 实参 / `mut` 捕获 / 局部单对象 `get_mut()`，在首块头部 `JnArenaHeader` 维护按条目删除的活跃 `mut` 根对象首地址小多重集（冲突报 `RUNTIME_BORROW_VIOLATION`，§3.1、§4.2），整段可写切片及 `Origin = {m}` 派生禁 `mut` 交出（`E0325`）；③ `arena` 全族 `==` 统一按胖指针身份比较（`arena str` 不开特例，§4.2、§6.5、§6.6）；④ 采纳 `P-21 乙` 进程级全局分段 `ArenaTable`（含 64 位 `owner_domain` 与载体活跃链表，§3.2、§4.1），S2 规范层保持 `!Send`、单线程下 `owner_domain == current_domain` 恒成立（跨线程 `Send` 留 S3.x `P-21 丙`）；⑤ 可写切片窄化/取视图警告定码 `W0306_ARENA_MUT_SLICE_NARROWING`，引用统一语句级/函数级 `@safe` 协议（`next/09`、`P-07 §3.4`；原 `W0204_ARENA_ESCAPE` 已随 2026-11-24 `P-35` `S2.3-1d` 退役）。下文历史条文凡与此冲突者，以本批合入条文为准。
> **2026-10-30 内存简化 M-S2**（[提案](../../../plan/archive/arena_branded_pointer_uniform_layout_proposal.md)，用户拍板；**2026-11-24 第十三轮 `P-35` 废止品牌部分**：`arena('a) T`、`arena('a)? T` 与 `narrow_to()` / `E0330` 已随 `S2.3-1b` 废止，见 §0.1 第十三轮，全语境 16B / 24B 统一布局保留）：`arena('a) T` 在一切存储语境（局部、参数、返回、结构体字段、容器元素、切片）统一为 16B `{ idx, gen, obj }`，`arena('a) str` 统一为 24B；可空 `arena('a)? T` / `arena('a)? str` 以 `idx = u32::MAX` 编码 `null`，品牌擦除 `arena('a)? T <: arena T` 在 `null` 与非空值上均位恒等。**废止**附录 D.9 字段 8B 瘦存储、第 26 条“表示 =（类型 × 存储语境）二元函数”、`F-06` 瘦元素容器禁离品牌宿主与 `to_fat()`；附录 B 第 23 条（展宽 / 收窄点完备枚举）随之关闭。**保留**品牌染色（附录 D.10、第 20–25 条）与 `narrow_to()`（`E0330`，规则移至 §4.1）。内存占用变化为目标值（待实测，阶段 4）；如需压缩，另立提案。下文凡与此冲突的历史条文，以本条为准。
> **2026-10-26 第十一轮（[abort 盘点](../../../plan/archive/abort_inventory_and_alternatives.md) Q1、Q8、Q9，用户“按建议落地”；**2026-11-24 第十三轮 `P-35` 废止品牌部分**：品牌收窄与 `narrow_to()` 已随 `S2.3-1b` 废止，见 §0.1 第十三轮；`@safe` 运行期直访与 `ARENA_STALE_ACCESS` 恢复已随 `S2.3-1d` 落地）**：`arena T` 改为可空、可能失效的引用，访问前须 `get()` / `get_opt()` 显式检查，静态可证存活且非空时可直接访问（§4.1）；域销毁遇存活读者时延迟释放块，`ARENA_BORROW_VIOLATION` 与 `ARENA_STALE_ACCESS` 退役（§2）；品牌收窄静态证明不了时须显式 `narrow_to()`（附录 D.9）。
> **2026-10-25 第七轮批量裁定**（[arena 与 `new stack` 批量裁定单](../../../plan/archive/arena_stack_batch_decisions.md)，§0.1 第 27–33 条；**2026-11-24 第十三轮 `P-35` 修订**：品牌部分已由 `P-35` 2026-11-24 拍板、`S2.3-1b` 废止，不再区分带品牌/不带品牌，见 §0.1 第十三轮；`W0204` 已随 `S2.3-1d` 退役）：取消单独的控制块，元数据放首块头部，域销毁后只留可复用的 8B 表项；从 arena 对象派生的借用按普通对象运行期借用（next/05 §7）处理，根对象 = 整个域；不带品牌的 `arena T` 逃逸须 `@safe` 申明；附录 B 的阶段 3 条目全部收口（第 1 条随 next/03 回收路线）。**同日第八轮**（§0.1 第 34–38 条）：非平凡 arena 对象创建后只读；平凡对象经 `arena(mut) T` 可写、不可取视图；容器冻结进 arena，取消扩容 / Spill 协议；域级计数只剩读者。**同日第九轮**（§0.1 第 39–42 条）：arena 对象类型须满足 `ArenaStorable`（不需要析构、不含 `gc` 内容），域销毁不执行任何析构，清理链、`gc` 追踪链与复合根整体删除。**第十轮**（§0.1 第 43–44 条）：arena 文本用 `arena str`（24B arena 切片，创建时复制一次，之后子串零拷贝），不采用 `String` `0b11` 共享子串。
> **层级**：现行（v0.2 `S2.8` 升格，同步条款已随 `S2.3-0`～`S2.3-3` 与 `S2.8-3` 放开门禁并落地实现），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。
> **验证状态**：**同步条款已闭环并随 `S2.8` 升格现行**——阶段 2b / W1–W8 全量推演、36–37 号 / 39 号增量推演、`P-07 §3.3` / `P-21 乙` / `P-35` 拍板与 `S2.3-0`～`S2.3-3` 实现、以及 `ANV-1`～`ANV-10` 绕检与 `E41` 消除对拍均已独立验收。历史演进摘要（详见 §0.1）：第一轮借用重建模、第二轮 local 轨迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 与定名 `arena T`、第三轮 16B 运行期校验胖指针（离开 `IsView` 家族）、第四轮静态分析降级为消除优化、第五轮移除 `reset()`（域唯一死亡触发 = 值析构，§2）与非空拥有字段同寿、第六轮品牌参数与瘦指针（2026-10-30 M-S2 恢复全语境 16B/24B；2026-11-24 第十三轮 `P-35` 废止品牌体系）、第七–十二轮表项代际号 / 只读化 / `ArenaStorable` / `arena str` / 延迟释放与显式检查、2026-11-22 `P-07 §3.3`（全体对象平凡可写、`arena []T` / `arena(mut) []T`、首块头部活跃 `mut` 集合写独占）与 `P-21 乙`（全局分段 `ArenaTable`）、2026-11-24 `P-35`（无品牌双轨访问、`@safe` 放行 `E0329`、`W0204` 退役）。L2 性能数字一律为**目标值（待实测）**；每章附本节验证状态行。
> **机制权威出处**：
> - 拍板裁定：2026-10-23/24 六轮共二十六条（§0.1）；
> - 原保留机制出处：[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §3.2 第 3 条（`gc_trace_head` 追踪链、三步严格析构序；第九轮起 arena 不含 `gc` 内容，二者删除）；
> - 运行期校验与诊断纪律：[`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md)（故障分级见 core/04 §7、逻辑点位不用裸地址、诊断机制非安全网、逻辑正确性归用户；失效检测的“表项 + 代际号”与 next/05 句柄表同构，第七轮第 28 条）；
> - 内存模型定位：[`mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md) §1 域表 Arena 行、§2.2 析构两阶段、§7.1 域亲和落锤（2026-10-22）——**§1/§3.2/§4.1 的对端条文（域表 Arena 行、表示矩阵、引用矩阵）由主线按第三/四轮措辞同步修订**；
> - 视图公理与 `from` 逃生舱：[`mvp/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3（五条静态封锁公理）、§3.3（签名级 Origin 标注 `-> str from x` deferred 逃生舱）——第四轮 L1 `from` 标注与其同源同族（§4.6）；`E0203` 同域豁免条款的动机已被第三轮吸收，对端标注由主线承载（§6）。
> **旧卷出处映射**（只读证据存档）：[`archive/v2.0/specs/01_memory_and_ownership.md`](../../archive/v2.0/specs/01_memory_and_ownership.md) §5.2 与 [`archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md) §4.4——"双轨"轨道 1 已蒸发（第二轮），混血建模与否静态立法已被第一轮否弃，静态生命期约束路径已被第三轮降级为优化、第四轮补完标注通道，旧卷仅作机制史证。
> **回归前置条件**：① ~~next/03 页首三阶段验证通过~~（第九轮起 arena 不含 `gc` 内容，不再依赖 next/03）；② 本卷附录裁定清单已全部拍板并落地（余 L2 实测档第 5/22 条）；③ core/00 / core/03 对端条文同步修订（已随第七轮及 `S2.8-3` 完成）。
> **命名纪律**：记号 `arena T` 保留（命名提案 [`../../../plan/naming_unification_proposal.md`](../../../plan/backlog/naming_unification_proposal.md) P1 局部先行落地，2026-10-24 随提案拍板追认）；标注家族分工已定（第六轮：arena 场景 = 品牌参数 `BumpArena<'a>`，视图场景 = `from`，§4.6；**2026-11-24 第十三轮 `P-35` 废止品牌部分**：arena 场景品牌参数已随 `S2.3-1b` 废止，视图场景 `from` 独立维持 deferred，见 §0.1 第十三轮）；库类型名 `BumpArena` 不动。
> **第五轮第 18/19 条已拍板**：arena 不可 reset（`reset()` API 移除，域唯一死亡触发 = `BumpArena` 值析构，§2）；非空拥有字段同寿（`BumpArena` 作 struct 非空拥有字段则宿主活 = arena 活，§4.5）。**第六轮第 20–26 条已拍板**：品牌参数提案采纳——token 式类型染色 `BumpArena<'a>`（候选 C，附录 D.10；`<'a>` 为品牌染色位受控例外，struct 级 `<'a>` 维持否决）；F-01–F-05 修复落地（每求值新鲜铸造、写一次三件套、参数品牌声明、kill 点实例化溯源、禁止部分解构）；D.9 品牌瘦指针同批采纳（品牌字段 8B 存储、加载展宽，边界 ABI 恒 16B）——dry-run [`../tests/04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md)"补规则后可拍板"落地。`recycle` 底层块复用逃逸舱已由第七轮第 32 条关闭（不加 API，附录 B 第 21 条）。§4.4–§4.6 已按拍板修订为现行文本。（**2026-11-24 第十三轮 `P-35` 废止品牌部分**：第六轮第 20–24、26 条品牌体系与第五轮第 19 条品牌联动已随 `S2.3-1b` 废止，见 §0.1 第十三轮；`reset()` 移除、非空拥有字段同寿事实本身与第 25 条无品牌 kill 点溯源保留。）
> **MVP 边界衔接**：MVP 无 Arena；本卷与 MVP 不一致处以 MVP 裁定为准。

> **公理层落地**（2026-10-28，[落地批次](../../../plan/archive/k5_landing_batches_plan.md) B6b）：§4.1 借用绑定是自己的来源根；§4.2 读者计数即隐式守卫的 KR 能力，删除参数直通返回的计数交接（D6-a′），派生视图逃出调用报 `E0328`（改义）；§4.5 补 `mut` 传参的 kill 点与判定分层；§6.2 arena 对象不承载视图（`literal` 除外）。分配走只读借用的写法已于 B4 落地。公理见 [core/00](../core/00_memory_model.md) §11（A4、A5、A9、A11、A15），Arena 卡片见 [core/05](../core/05_storage_classes.md) §6。
---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：§0.1 为各轮用户拍板原文固化（早期原文不动，仅加后续轮 supersede/解决注记）；§0.2/§0.3 誊写既有出处（已核验）。

### 0.1 2026-10-23/24 用户拍板裁定（六轮，全卷冻结依据）

**第一轮：借用模型重建模（五条）**

1. **显式 arena = 单所有者 + 批量分配域**：`arena` 绑定是域内存的唯一所有者；对象无个体析构权与个体所有权，死亡 = 域复位批量析构；删除旧卷"存储适配版 `heap T`、禁 `own`"混血建模。（分配产物的语义经第三轮第 8 条修订为运行期校验胖指针，见下。）（第五轮第 18 条："域复位"措辞改"域销毁"，`reset()` 已移除。）
2. **`E0203` 精化**：视图禁令改为寿命比较禁令 + 同域豁免。（第三轮第 13 条：同域豁免动机消失——`arena T` 离开 `IsView` 家族后 arena 内互指天然合法；豁免原则保留，对端条文主线标注。）
3. **变异别名 (a)+(c) 组合**：普通借用纪律 + 变异密集导向 [`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `handle T` 池。（第三轮第 12 条：可拷贝性使词法互斥失效，运行期域级计数接管，见下。）
4. **先序律降级为推论**。（第三轮后进一步降级：静态禁令废止，仅存于检查消除优化，§0.3。）
5. **`reset()`/域销毁需独占访问（冻结公理推论）**。（第三轮后修订：静态独占废止，存活标志即时失效 + 解引用 panic 接管，§2。）（第五轮第 18 条：`reset()` 已移除，本条款消亡——域销毁只剩值析构，由所有权规则天然独占。）

**第二轮：概念收敛（三条）**

6. **local arena 蒸发为零新类型构造器**：`new stack [n]T { fill: v }` → `[]T`（[`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)；定名 2026-10-24 见 `new` 提案 §4.1）；本卷为纯显式 arena 单域专卷。
7. **记号定 `arena T`（关键字轨）**：命名提案 P1 局部先行，2026-10-24 随提案拍板追认。
8. ~~`arena T` 归 `IsView` 家族~~——**已被第三轮第 8 条 supersede**（登记备查）。

**第三轮：运行期校验胖指针（六条，本卷现行语义基座）**

8. **`arena T` = 16B 胖指针 `{ ctrl: *ArenaControl, obj: *T }`**（第七轮第 28 条改为 `{ idx, gen, obj }`，仍 16B）：`TrivialCopy` 可自由拷贝；**离开 `IsView` 家族**——可存入 struct 字段、堆对象、容器，自引用 Document 模式零标注合法（§5）。背景：静态生命期约束难以表达自引用结构（`IsView` 传染误杀自包含 struct、Origin 根坍缩冻结过度），运行期约束相对容易，故运行期检查作为初步方案。
9. **控制块堆置**（**已被第七轮第 28 条修订**：取消单独的控制块，元数据放首块头部，存活校验改读表项代际号）：`BumpArena` 句柄可自由移动/拷贝语义不变；控制块（bump 状态、`cleanup_head`、`gc_trace_head`、存活标志、借用计数）地址稳定。存活校验 = 解引用时读控制块存活标志/代际；失效 = **abort 级 panic**（**第十一轮第 46 条改为 `get()` 返回 `ArenaError.Invalid`**）；诊断纪律全套继承 next/05（消息携逻辑点位与句柄逻辑值、不用裸地址、诊断机制非安全网、逻辑正确性归用户）。
10. **控制块物理回收延迟到域/进程拆解，逻辑失效即时**（**已被第七轮第 28 条取代**：控制块不复存在，销毁后只留可复用的 8B 表项）（翻存活标志）——与 Handle 裁定点 1（next/05 附录 A-1）同构先例：staleness 检测永不读已释放内存（§3.2）。
11. **静态 Origin 分析降级为检查消除优化**：能静态证明词法不逃逸的解引用免插校验；**ABI 恒 16B 不分叉**，消除仅发生在使用点。（第四轮补完：标注证据通道与三级体系，§4.3–§4.6。）（曾被第六轮第 26 条修订为“边界 ABI 恒 16B；字段存储语境品牌类 8B”；**2026-10-30 M-S2 恢复为全语境恒 16B 不分叉**。）
12. **变异别名运行期轨**（第七轮第 27 条写全计数区间，计数移入表项；**写者协议已被第八轮第 36 条废止**）：控制块内置**域级借用计数**（RefCell 式：正数读者 / -1 写者；粒度 = 整个 arena 域，粗粒度换取确定性），冲突 panic；静态可证处免除。（原粒度议题已由第七轮第 27/32 条及第八轮第 36 条关闭，附录 B 第 6 条。）
13. **`E0203` 同域豁免动机消失**：`arena T` 非视图，arena 内互指天然合法；core/03 §3.1 豁免条款由主线标注"动机已被第三轮吸收，原则保留"（§6）。
14. **线程规则不变**：域私有 `!Send`（core/00 §7.1，§7）。

**第四轮：静态标注作为检查消除的优化通道（三条）**

15. **总原则：运行期校验是 L0 安全兜底（不可旁路）；静态标注只是给编译器的消除证据，是纯优化通道、零安全义务**（§4.3）。配套子原则：(a) **标注必须被校验，不是信任（verified, not trusted）**——标注的从属关系由编译器在定义处/构造点流分析验证真实性；**虚假标注 = 编译错误，绝不静默放行**（否则消除变 UB 通道）；(b) **回退是安全的默认姿态，不是失败**——证明不了就留运行期检查，不报警不报错；消除率统计进 `--ai-json` 诊断报告（两阶段迭代纪律：先跑代码看消除率，不理想再加标注）。
16. **三级溯源标注体系**（§4.4）：L0 局部推导（零标注，复用 core/03 Origin 流分析）/ L1 签名级 `from` / L2 字段级锚定 `arena(self.arena)`；消除规则表见 §4.5。（第六轮第 20/23 条修订：体系改为 L0 局部推导 / **品牌参数 token 式染色** / L1 `from` 留视图场景；L2 字段锚定被品牌参数吸收废止，§4.4。）（**2026-11-24 第十三轮 `P-35` 修订**：品牌参数部分已随第 49 条废止，仅留 L0 局部推导与视图场景 `from` deferred，见 §4.4。）
17. **标注家族统一性**（§4.6）：`from`（视图签名溯源，core/03 §3.3 逃生舱）与字段锚定是**同一标注家族**，语法统一设计、禁止长成两套；原 `arena(a)` 候选（第三轮已消解）与此合流——**`from` 获第二独立动机：原动机是静态安全性表达（M4 误拒率判据），新动机是消除标注（安全兜底后不再安全关键，启用门槛降低）**。（第六轮第 20/23 条修订：统一性问题处置 = **家族分工而非语法合并**——arena 场景 = 品牌参数，视图场景 = `from` deferred 维持，§4.6。）（**2026-11-24 第十三轮 `P-35` 修订**：arena 场景品牌参数已随第 49 条废止，视图场景 `from` 独立维持 deferred，见 §4.6。）

**第五轮：reset 移除与品牌联动（两条）**

18. **arena 不可 reset，`reset()` API 从规范移除**：域唯一死亡触发 = `BumpArena` 值析构（词法作用域出口织入 `BumpArena_drop` / 显式 `drop` / `own` 移交终点）。"想要 reset"的写法 = 销毁旧 arena 并重新绑定新值（`a = BumpArena.new(cap)` 或字段覆写）；重绑定即旧品牌死亡、新品牌铸造——生成性由重绑定自动获得。动机：简化类型推导/消除分析——移除 reset 后 arena 生命期 = 其所有者生命期（词法可知）。**历史本源**（用户补充）：`reset()` 原本是给 local arena 弹栈复用帧内存用的；local arena 已蒸发为 `stack.alloc`（第二轮第 6 条），显式 arena 若保留 reset，同一品牌下会混入多代对象、对象生命期与 arena 绑定脱钩，溯源分析复杂度爆炸——移除是语义归位而非功能损失。`E0202_ARENA_INVALIDATION` 条款随之消亡（§0.3）；第一步/第五步历史条款加 supersede 注记。（**2026-11-24 第十三轮 `P-35` 修订**：`reset()` 移除与域生命期等于所有者生命期的结论保留，文中品牌铸造与分代措辞随品牌系统整体废止，见第 49 条。）
19. **非空拥有字段同寿规则**（**2026-11-24 第十三轮 `P-35` 废止品牌联动部分**：非空拥有字段与宿主同寿的事实本身保留，该宿主品牌下全部 `arena('a)` 字段/派生指针的自动免检证明与品牌宿主写一次三件套均随第 49–50 条废止，`E0333` 退役；以下为历史原文）：`BumpArena` 作为 struct 非空拥有字段（如 `Document.arena`）时与宿主同寿（字段不可置空、不可单独销毁，宿主活 = arena 活）；该宿主品牌下全部 `arena('a)` 字段/派生指针的**存活证明自动获得**——宿主存活即免校验（§4.5）。这把附录 D 品牌提案从"只证同源性"升级为"同源性 + 存活完整静态证明"（对 Document 主导模式闭合 D.4 的短板）。字段覆写/变量重绑定 = kill 点（旧域即时失效，残存胖指针由运行期存活标志兜底 panic，kill-on-assign 普通流分析追踪）。注：本条的品牌联动部分是推论（品牌提案本身仍未拍板），同寿事实本身（非空拥有字段与宿主同寿）是裁定。**dry-run F-02 注记（2026-10-24）**：本条内部存在措辞矛盾——"宿主活 = arena 活"以"字段不可置空、不可单独销毁"为据，却又承认字段覆写是合法 kill 点；覆写品牌宿主的 `arena` 字段会使全部品牌/瘦字段瞬间陈旧且绕过运行期检测（🔴）。**已被第六轮第 22 条解决**：写一次规则落地——品牌宿主 arena 字段三件套 = **不可置空、不可单独销毁、不可单独覆写**（构造后写一次；变更只能整体重建宿主），本条矛盾消解（[`../tests/04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md) §3.4）。（第六轮第 20 条：品牌参数提案已拍板采纳，本条品牌联动部分由推论转正。）

配套候选（**第七轮第 32 条：不加 API**，块复用由实现透明完成；**2026-11-24 第十三轮 `P-35` 备注**：文中品牌措辞随第 49 条废止，不加 `recycle` API 的结论不变；以下为史证）：**底层块复用逃逸舱** `fn recycle(own self) -> BumpArena`——消费旧域（旧品牌死）返回新域（新品牌生），内部可复用底层块内存；类型系统只见死亡 + 新生，暖循环内存重用收益保留在运行层。

**第六轮：品牌参数与瘦指针拍板落地（七条，2026-10-24；dry-run [`../tests/04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md) 结论"补规则后可拍板"后的拍板；2026-11-24 第十三轮 `P-35` 废止第 20–24、26 条品牌体系，仅留第 25 条无品牌 kill 点溯源）**

20. ~~**品牌参数提案采纳——token 式类型染色（候选 C，附录 D.10）**~~（**2026-11-24 第十三轮 `P-35` 废止**：品牌参数体系整体移除，`<'a>` 受控例外取消，见第 49 条；以下为历史原文）：品牌挂 `BumpArena<'a>` 类型（GhostCell token 式）；`<'a>` 此处为**品牌染色位**（纯名义标签、无型变、无 outlives、无子类型），是 v2.0"严禁 `<'a>`"铁律的**受控例外**（仅限品牌染色位，Rust 式生命周期参数仍禁）；struct 级 `<'a>` 形态维持否决。struct 体内品牌作用域由 `BumpArena<'a>` 字段隐式张开；struct 类型对外携带隐式存在性品牌参数（每返回新鲜）。表达力代价知情接受：独立实例不可同容器共处（GhostCell 固有边界），逃生舱 = 未品牌 `arena T`（16B + 运行期校验）恒在场。**元数据义务（dry-run F-07）**：品牌作为类型实例成分进入泛型单态化元数据与 `.jni` 分离编译元数据（含 `jni_abi_hash`）。
21. ~~**F-01 铸造规则（健全性阻塞项修复）**~~（**2026-11-24 第十三轮 `P-35` 废止**：品牌铸造规则随品牌系统整体移除，见第 49 条；以下为历史原文）：品牌身份 = **每求值新鲜名义常量**（铸造点位 × 实例版本/SSA 到达定义）；词法绑定名降级为诊断显示名；签名品牌参数按**每次调用新鲜实例化**（全称量化语义，`fn parse() -> Document` 读作"返回某个全新 'a"）；CFG 汇合/循环回边处实例不同即保守判不等（误判等 = UB 通道）。dry-run 证伪的"词法铸造（品牌名=绑定名）"措辞正式废止（附录 D.4 第 2 条）。
22. ~~**F-02 写一次规则并入第 19 条**~~（**2026-11-24 第十三轮 `P-35` 废止**：品牌宿主写一次三件套取消，`E0333_BRAND_HOST_ARENA_FIELD_WRITE` 退役，见第 49–50 条；以下为历史原文）：品牌宿主的 arena 字段三件套——**不可置空、不可单独销毁、不可单独覆写**（构造后写一次；变更只能整体重建宿主），违者报 `E0333_BRAND_HOST_ARENA_FIELD_WRITE`（2026-10-26 全量推演 C-29 登记）。第 19 条内部矛盾（覆写合法 vs 同寿前提）消解。
23. ~~**F-03 参数品牌声明**~~（**2026-11-24 第十三轮 `P-35` 废止**：参数品牌声明整体移除，视图场景 `from` 仍维持 deferred，见第 49 条；以下为历史原文）：`a: BumpArena<'a>` 即参数品牌声明（2026-10-28 M-F2-01 起不写 `mut`；带品牌的形参不得写 `mut`，M-F2-02）（调用处 'a 实例化为实参实例品牌；函数体内 `new arena(a) T { … }` 产物得品牌 'a（原写作 `a.alloc`，2026-10-25 S4 改为 `new` 表达式）；返回值可署 `arena('a) T`）；D.6"品牌取代 arena 场景 L1 from"承诺由此兑现；视图场景 `from` 不动（core/03 §3.3 deferred 维持）。
24. ~~**F-05 解构切断同寿证明**~~（**2026-11-24 第十三轮 `P-35` 废止**：品牌宿主禁止部分解构取消，`E0334_BRAND_HOST_PARTIAL_DESTRUCTURE` 退役，见第 49–50 条；以下为历史原文）：品牌宿主**禁止部分解构**（违者报 `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE`，2026-10-26 全量推演 C-29 登记）——只能整体 `own` 移交（品牌跟随值，首块头部地址稳定（第七轮第 28 条，原为控制块），移动合法）；提取 arena 字段即宿主重建（写一次规则的推论）。
25. **F-04 kill 点实例化溯源（现行地面补丁，不依赖品牌提案）**（**2026-11-24 第十三轮 `P-35` 修订**：无品牌 `BumpArena` 的 kill 点实例化溯源与 `mut` 传参 kill 点保留，末句“带品牌的形参不得写 `mut`”随品牌系统废止，见第 49、51 条）：§4.5 消除规则表补 kill 点条款——溯源单位 = （绑定， 实例版本）而非绑定名；kill 点（重绑定/字段覆写/显式 drop）使被 kill 实例的全部派生消除证明即时失效；CFG 汇合/循环回边保守判不等。2026-10-28 补（M-F2-02）：不带品牌的 `BumpArena` 以 `mut` 传给被调方，在调用方按 kill 点处理；带品牌的形参不得写 `mut`。
26. ~~**D.9 瘦指针采纳（随品牌同批）**~~（**2026-10-30 M-S2 废止**：品牌指针全语境 16B，无瘦存储、无 `F-06`、无 `to_fat()`；`narrow_to()` 保留，见第 47 条与 §4.1；**2026-11-24 第十三轮 `P-35` 进一步废止**：品牌系统与 `narrow_to()` 均已整体移除，见第 49–50 条。以下为历史原文）：品牌字段 8B 存储、加载展宽；第三轮第 11 条修订为"**边界 ABI 恒 16B**；字段存储语境品牌类 8B"——表示 = （类型 × 存储语境） 二元函数（F-08 措辞修复）；瘦元素容器立法（F-06）：**瘦元素容器禁离品牌宿主**（类型级规则：`Vec<arena('a) T>` 等不得作为返回/`own` 出宿主的值类型），显式 `to_fat()` O(n) 转换为逃生舱；"展宽零成本"降格为标量级承诺；收窄 panic 入诊断纪律（F-09，与 arena debug id 联动）；瘦指针一切使用（解引用/比较/哈希/打印）逻辑上先展宽，相等 = obj 地址比较、哈希 = obj 地址哈希（胖瘦一致，F-10）。

**第七轮：批量裁定（七条，2026-10-25，[裁定单](../../../plan/archive/arena_stack_batch_decisions.md)；增量推演 [08 号](../tests/08_arena_stack_decisions_delta_dry_run.md)）**

27. **AR-1 派生借用 = 普通对象运行期借用的特例，根对象 = 整个域**（销毁冲突的 abort 已由第十一轮第 45 条改为延迟释放）：从 arena 对象派生的借用（视图、借用绑定、借用实参）在存活区间内持有域级读计数，`mut` 借用持写计数；`BumpArena` 析构先检查计数，不为 0 则 abort（`ARENA_BORROW_VIOLATION`）；词法可判者报 `E0202`；无需 `rcheck` 围栏（`arena T` 类型即声明）、无可逃逸 guard；经参数直通返回的视图由调用方接手计数（§4.2；2026-10-28 删除，M-K1-09：arena 派生来源不流出函数，计数不跨函数移交）。
28. **AR-2 取消单独的控制块**：bump 状态、清理链、`gc` 追踪链、内嵌复合根放 arena 首块头部；每个执行载体一张 arena 表，表项 `{gen: u32, borrow: u32}`；`arena T` = 16B `{ idx: u32, gen: u32, obj }`，存活校验 `table[idx].gen == gen`；域销毁后只留表项、进 freelist 复用；**gen 饱和即退役**，回绕不可能发生（§1.2、§3）。
29. **AR-3 arena 表挂执行载体**：`ThreadPinned` / `StrandSerial` 挂堆域（随 Strand 迁移），`WorkStealing` 每个 worker 一张；不拦截 `WorkStealing` 任务内创建 arena（§7）。
30. **不带品牌的 `arena T` 逃逸须 `@safe` 申明**（**2026-11-24 第十三轮 `P-35` 修订**：文中“带品牌的指针无法逃出品牌作用域，展宽为不带品牌即逃逸点”随品牌系统废止，见第 49 条；`W0204` 退役与 `E0322` R4 局部溯源已随 `S2.3-1d` 落地）：`return`、存入比当前函数长寿的位置、被会逃逸的闭包捕获即默认警告，`@safe("…")` 消警（next/05 §5.2 同一协议）；带品牌的指针无法逃出品牌作用域，展宽为不带品牌即逃逸点；域所有者为局部且在出口必然销毁时，返回或外存其产物报 `E0322`（§4.7）。
31. **失败面维持 abort，panic 名登记**（**第十一轮第 45、46 条作废**：失效改为 `get()` 返回错误，销毁冲突改为延迟释放）：解引用已销毁的域 `ARENA_STALE_ACCESS`，借用冲突（含第 27 条销毁检查）`ARENA_BORROW_VIOLATION`；arena 访问都是隐式解引用，没有错误返回的位置（与 handle 通道 `get()` 返回 `HandleError` 不同）。
32. **附录 B 收口**（**2026-11-24 第十三轮 `P-35` 修订**：第 14 条 `E0321` 已退役，第 15 条泛型/dyn 品牌携带与展宽随品牌系统废止，其余收口条目不变，见第 49–50 条）：第 2、7、10、20 条关闭；第 6 条维持域级粒度并写全计数区间；第 9 条首块容量 + 可增长、OOM abort；第 14 条登记 `E0321`；第 15 条泛型实参携带品牌、擦除为 `dyn` 时展宽；第 16 条 debug id = `(idx, gen)`；第 21 条不加 `recycle` API；第 1 条随 next/03 附录 C 回收路线收口。
33. **错误载荷不能含 `arena T`**：`arena T` 为 16B，超出错误载荷 ≤ 8B 平凡值上限（core/04 §2.2，2026-10-25），由 `E0217` 拦截（§6.1 更正）。

**第八轮：运行期借用只读化（五条，2026-10-25，用户裁定；[裁定单](../../../plan/archive/arena_stack_batch_decisions.md) §5；增量推演 [09 号](../tests/09_arena_readonly_delta_dry_run.md)）**

34. ~~**非平凡 arena 对象创建后只读**~~（**2026-11-22 `P-07 §3.3.3` 废止**：裁撤冻结 `Vec` 与非平凡对象类别，全体 Arena 对象均满足 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`；动态列表统一用 `arena []T` / `arena(mut) []T`，§6.6；**2026-11-24 第十三轮 `P-35` 备注**：历史原文中的“（含带品牌的）”已随品牌系统废止，见第 49 条）。历史原文：非平凡 arena 对象创建后只读（含带品牌的）：字段在 `new arena(a) T { … }` 初始化时写定；“修改”= 在 arena 中新申请对象并改写 arena **外**的绑定 / 字段（普通静态可变），arena 内对象中的指针不可改，深层替换沿路径重建；旧对象内存到域销毁才回收。理由：运行期借用是逃生手段，写入会带来扩容、元素删除、视图失效等大量边界情形（用户）。
35. **平凡对象可写**（**2026-11-22 `P-07 §3.3.1` 修订**：原“struct”列举以公式 `TrivialCopy(T) ∧ ¬IsView(T)` 为准，`enum` 可写；单对象/单切片元素 `mut self`/`mut` 实参/`mut` 捕获/局部 `get_mut()` 改由首块头部活跃 `mut` 集合保写独占，同对象冲突报 `RUNTIME_BORROW_VIOLATION`，整段可写切片禁 `mut` 交出报 `E0325`，见 §4.2；**2026-11-24 第十三轮 `P-35` 修订**：`arena(mut, 'a) T` 品牌形态已随第 49 条移除，无品牌 `arena(mut) T` 规则不变）：`T` 满足 `TrivialCopy(T) ∧ ¬IsView(T)` 时，经 `arena(mut) T` / `arena(mut, 'a) T` 可写；`E0323` 收窄为 `arena(mut) str`；经 `arena T` / `arena []T` 写入报 `E0324`；平凡对象不可取内联视图（`E0325`），读字段一律复制；`new arena(a) T` 产出 `arena(mut) T`（品牌化时 `arena(mut, 'a) T`），可降级为 `arena T`、反向不可。
36. **域级计数只剩读者**：表项 `borrow` 为读者数；读者之间不冲突，唯一用途是第 27 条的销毁检查（参数直通返回的交接已于 2026-10-28 删除，M-K1-09）；第三轮第 12 条的写者协议废止。
37. ~~**容器冻结进 arena**~~（**2026-11-22 `P-07 §3.3.3` 废止**：`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`，由 `arena []T` / `arena(mut) []T` 取代，见 §6.6、§8.2）。历史原文：`Vec` 值进入 arena（作为对象 `new arena(a) own v`，或作为 arena 对象的字段）时，元素整体搬进 arena 内新分配的缓冲区，此后只读。
38. **收口**：08 号推演 D-3（域级粒度误报面）随第 34–36 条消失；第七轮复查中的 AR-5 原案（所有类型可 `arena(mut)`）被第 35 条取代；附录第 6、11 条关闭，第 20 条按第 37 条改写。

**第九轮：arena 对象不需要析构（四条，2026-10-25，用户裁定；[裁定单](../../../plan/archive/arena_stack_batch_decisions.md) §6；增量推演 [10 号](../tests/10_arena_storable_delta_dry_run.md)）**

39. **`ArenaStorable(T) ⟹ ¬NeedsDrop(T) ∧ ¬GcTrace(T)`**（2026-11-22 `P-07 §3.3.3` 修订：裁撤冻结 `Vec<U>` 并引入 `arena []U` / `arena(mut) []U` 基例后，推论收紧为 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`，形式定义以 §6.2 末段的结构归纳为准）：arena 对象及其字段只能是不需要析构、不含 `gc` 内容且非视图的平凡类型——标量、`literal`、定长数组、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U`、弱柄 `handle U`、`gc(weak) U` 及只含这些的 `struct`/`enum`/元组/`T?`。禁止 `Vec<U>`、`String`、`heap U`、主柄 `handle(own) U`、`borrow T`、`shared(m) T`、视图、自定义 `drop` 的类型与含 `gc U` 的类型；违者在 `new arena(a) T` 与 `arena T` 类型出现处报 `E0327`。理由：域整体回收若还要逐对象析构，arena 的批量回收价值即失（用户）。
40. **域销毁不执行任何析构**：销毁序缩为“检查读者计数 → `gen++` → 释放全部块”，成本只与块数有关；清理链 `cleanup_head`、清理节点、销毁期 `in_finalizer` 守卫与 `E0213` 的 arena 投影删除——域销毁时不运行用户代码。
41. **arena 与 gc 解耦**：arena 内无 `gc` 内容，`gc_trace_head` 追踪链与首块头部内嵌的复合根删除，arena 不再是 next/03 §3.2 的复合根宿主（第 3 类移除）；反方向（`gc` 对象字段持 `arena T`）不变（§6.1）；附录第 1 条（销毁跳过逐对象级联的完备性）随之关闭，不再依赖 next/03 回收路线。
42. **取代**：第八轮第 37 条中“元素需要析构时登记清理链”“`String` 字段维持堆缓冲区 + RC”两句作废；需要拥有资源的数据放在 arena 外，以弱柄 `handle T`（主柄 `handle(own) T` 留在 arena 外管理寿命）或侧表关联；文本优先用指向源缓冲区的 `str` 视图或驻留表 ID。

**第十轮：arena 字符串（两条，2026-10-25，用户裁定；[裁定单](../../../plan/archive/arena_stack_batch_decisions.md) §7）**

43. **`arena str`：arena 内的字符串**（§6.5；2026-11-22 `P-07 §3.3.2` 修订：相等/哈希改为按胖指针身份比较，不开特例，按内容比较写 `*p == *t` / `p.get()? == t.get()?`；**2026-11-24 第十三轮 `P-35` 修订**：`arena('a) str` 及“带品牌 `*s`”分支已随第 49 条废止，仅留无品牌 24B `arena str`）：`arena str` / `arena('a) str` 为 24B（32 位 16B，core/01 §1.5）`{ idx: u32, gen: u32, ptr, len }`，`TrivialCopy`、`ArenaStorable`、不是视图（有效性由代际号校验，与 `arena T` 同）；`a.alloc_str(s)` 把 `s`（`str` / `literal` / `String` 借用为 `str`）的字节复制进 arena 一次（不走 `new arena(a) str { ... }` 构造语法，后者被 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 拦截）；`s[i..j]` 产出同域的 `arena str`，**零拷贝、O(1)**；读取时经显式 `*s`（带品牌）或 `s.get()?`（无品牌）解引用为 `str` 视图，按 §4.2 持读者计数（静态可证所有者存活时消除）；只读，`arena(mut) str` 报 `E0323`；一切存储语境均为 24B（原“品牌字段存储为 16B `{ ptr, len }`”随 2026-10-30 M-S2 废止）。
44. **不采用 `String` `0b11` 共享子串**：`String` 是可自由复制、可跨线程（`Send`）的拥有型值；指向 arena 内存的 `String` 一旦被复制出 arena 对象就会比域长寿，要么对域计数（`String` 的释放要触及 arena 表，析构不再平凡，与第 39 条冲突，且 arena 为 `!Send`），要么复制出 arena 时深拷贝（复制语义随内部状态变化）；`0b11` 本身也是 core/01 附录 A 登记的高复杂度区，再加 arena 变体即第五种 `String` 状态（AGENTS.md §4 第 3 条 R-B）。`arena str` 承接全部需求：创建时复制一次，之后共享与取子串零成本。

**第十一轮：去掉 arena 的 abort（三条，2026-10-26，用户裁定；[abort 盘点提案](../../../plan/archive/abort_inventory_and_alternatives.md) P1、R8、R10；增量推演 [16 号](../tests/16_abort_inventory_delta_dry_run.md)）**

45. **域延迟释放**（P1）：`BumpArena` 析构时读者计数非零不再 abort——`gen++` 照常，块延迟到最后一个读者释放计数时再释放（§2）；`ARENA_BORROW_VIOLATION` 退役。依据：第九轮起域销毁不运行用户代码，推迟释放块在语义上不可观察；派生借用受视图公理约束，推迟时长有词法上界。
46. **`arena T` 可空，访问前显式检查**（R8，用户提出；**2026-11-24 第十三轮 `P-35` 修订**：末句“同日补充（用户）”中带品牌 `arena('a) T` 非空与 `arena('a)? T` 规则已随第 49、51 条废止，全部 `arena` 族指针统一为内建可空；`@safe` 运行期直访与 `ARENA_STALE_ACCESS` 恢复已随 `S2.3-1d` 落地）：`arena T` 是可空、可能失效的引用；`x.get()` / `x.get_opt()` / `x.get_mut()` 检查后得到借用绑定，失败返回 `ArenaError.Invalid`；编译器能证明存活且非空时允许直接访问，证明不了报 `E0329`（§4.1）；`ARENA_STALE_ACCESS` 退役，第 31 条的“失效 abort”作废。**同日补充（用户）**：可空只针对不带品牌的胖指针；带品牌的 `arena('a) T` 非空，可空的品牌指针写 `arena('a)? T`——品牌证明存活、类型保证非空，`Document` 内的遍历直接访问，不需要判空（[16 号推演](../tests/16_abort_inventory_delta_dry_run.md) 16/D-2）。
47. ~~**品牌收窄显式化**~~（R10，用户提出；**2026-11-24 第十三轮 `P-35` 废止**：品牌收窄、`narrow_to()`、`ArenaError.BrandMismatch` 与 `E0330` 整体移除/退役，见第 49–50 条；以下为历史原文）：存入品牌字段时品牌静态匹配仍隐式收窄；证明不了时须写 `x.narrow_to(host)?`，失配返回 `ArenaError.BrandMismatch`，不写报 `E0330`（规则见 §4.1；原出处附录 D.9 随 2026-10-30 M-S2 废止）。

**第十二轮：单品牌宿主（一条，2026-10-26，用户裁定；[收口裁定单](../../../plan/archive/memory_closure_decisions.md) K3；已被第十三轮 `P-35` 废止）**

48. ~~**struct 至多一个 `BumpArena<'x>` 字段**~~（**2026-11-24 第十三轮 `P-35` 废止**：品牌系统整体移除，`E0332` 退役，struct 可自由持有任意数量 `BumpArena` 字段）：历史原文——多于一个报 `E0332_MULTIPLE_BRAND_FIELDS`；需要多个 arena 的宿主，把其余 arena 作为不带品牌的 `BumpArena` 字段，其对象经不带品牌的 `arena T` 访问（§4.1 显式检查）。**函数形参可以声明多个品牌**（`a: BumpArena<'a>, b: BumpArena<'b>`）：各品牌是互不相等的名义常量（第 21 条），跨品牌赋值照常报 `E0321`。附录 D.7 / D.10 的多品牌议题已随第十二轮关闭（后随第十三轮 `P-35` 整体废止）。

**第十三轮：整体移除 Arena 品牌系统（三条，`P-35`，2026-11-24 拍板，`S2.3-1b` 落地）**

49. **删除品牌语法、类型与语义**：整体移除 `BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a) str`、`arena('a) []T`、`arena(mut, 'a) []T`、词法 `Brand` 产生式与 `ArenaArgs` 产生式，废止第六轮第 20–24 条与第十二轮第 48 条（以及第十一轮第 47 条 `narrow_to()`）；Jenny 重回“无例外严禁 `<'a>`”铁律，词法层遇到 `'ident` 直接报 `E0105` 并提示删去品牌；`ArenaError.BrandMismatch` 删除，只留 `ArenaError.Invalid`。
50. **退役 6 个品牌诊断码**：`E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334` 退役（码号不复用，全名归入 `next/08 §3`）；`ContainsBrand` 谓词删除，`typeid<BumpArena>()` 及含 `BumpArena` 宿主类型合法。
51. **统一为无品牌胖指针与双轨直访模型**：全部 `arena` 族指针（16B `arena T` / `arena(mut) T`、24B `arena str` / `arena []T` / `arena(mut) []T`）均内建 `null`（`arena? T` 报 `E0331`），满足 C15 规范化指针级 `Eq`（禁 `Hash`/`Ord`）；`S2.3-1d` 已完成取消前端 L0 免检（无 `@safe` 直接访问一律 `E0329`）、`@safe("非空理由")` 放行直访（失效报 `ARENA_STALE_ACCESS`）与退役 `W0204`，后端消除保留第 25 条 kill 点实例化溯源前提（§4.5、§9.2）。

### 0.2 保留不动的已核验机制（六轮裁定均不触及）

- ~~**三步严格析构序**（next/03 §3.2 第 3 条）~~：第九轮第 40 条缩为“检查计数 → `gen++` → 释放全部块”（§2）；
- **域级元数据**：第九轮后只剩 bump 状态与块链表，放首块头部（§3）；`cleanup_head`、`gc_trace_head`、内嵌 `JnGcCompositeRoot` 删除；
- **域私有 `!Send`**（§7）；
- ~~**与托管堆的衔接**（`gc_trace_head` 追踪链 + 内嵌复合根，§8）~~：第九轮第 41 条删除；
- **批量死亡与逐对象零计数**：域内对象无对象头、无引用计数、无逐对象标记位（§3.3）。

### 0.3 旧静态规则的最终地位（六轮收敛后）

| 旧独立规则 | 最终地位 | 机制承接 |
| :--- | :--- | :--- |
| `E0209_ARENA_PTR_ESCAPE`（先序律 `b ≺_decl a`） | **静态禁令废止** | 跨 arena 存储合法（胖指针自带域定位 `(idx, gen)`）；失效访问由运行期存活校验兜底；声明序仅存于检查消除优化（§4.3–§4.5） |
| `E0202_ARENA_INVALIDATION`（冻结 `reset()`） | **静态禁令废止** | `reset()` 已移除（第五轮第 18 条）；失效触发只剩值析构/重绑定，表项代际号即时失效，此后 `get()` 得 `ArenaError.Invalid`（第十一轮，§2/§4.1） |
| "禁 `own` arena 指针" | **范畴事实**（不变） | 胖指针是 `TrivialCopy` 借用句柄，`own` 无意义 |
| ~~`E0209_LOCAL_ARENA_ESCAPE`~~ | **已迁出**（不变） | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) §5（视图公理推论） |
| 第二轮"静态借用纪律为主、词法互斥" | **降级为优化** | 运行期域级计数为主（§4.2），静态可证处免插校验（§4.3–§4.5） |

### 0.4 与旧卷 §5.2 的实质性差异

| # | 旧设计（archive v2.0） | 本卷（2026-10-23/24 六轮裁定） | 理由 |
| :---: | :--- | :--- | :--- |
| 1 | 双轨：`*in(local) T` + `*in(arena) T` | 单域专卷；local 蒸发为 `stack.alloc`（07 卷） | 第二轮第 6 条 |
| 2 | arena 指针 = 存储适配版 `heap T`（8B 所有权指针混血） | `arena T` = **16B 胖指针**（`TrivialCopy` 借用句柄），运行期校验兜底 | 第三轮第 8 条；自引用结构困境 |
| 3 | 逃逸/先序/冻结静态单独立法（`E0209`/`E0202` 族） | 静态禁令全部废止；运行期校验 + 域级计数接管正确性；静态层 = L0 局部推导与 kill 点实例化溯源（品牌参数与 `E0303`/`E0321`/`E0330`/`E0332`–`E0334` 已随 `P-35` 2026-11-24 拍板、`S2.3-1b` 移除；`from` 留视图场景） | 第三轮第 9/11/12 条 + 第四轮第 15–17 条 + 第十三轮第 49–51 条 |
| 4 | 记号 `arena T` | 记号 `arena T`（2026-10-24 命名提案拍板追认） | 第二轮第 7 条 |
| 5 | arena 内 `gc U` 槽位走句柄池 | arena 内不含 `gc` 内容（第九轮第 39–41 条，`E0327`） | 第九轮[^handles] |
| 6 | `E0215` 含 GC 搬迁悬垂条款 | 不搬运 | 托管对象地址稳定（next/03 §2.3） |

---

## 1. 域定义、分配 API 与物理表示（L1 表面 / L0 机制）

> **本节验证状态**：物理表示为第三轮第 8 条落地、第七轮第 28 条改为 `{ idx, gen, obj }`；分配 API 已关闭（附录第 4 条）。

### 1.1 定位：单所有者 + 批量分配域

1. **唯一所有者**：`var arena = BumpArena.new(cap)` 绑定是域内存的唯一所有者（`UniqueMove` 句柄，§3.1）；域内对象无个体所有权、无个体析构权，死亡统一发生在域销毁点（§2）；
2. **分配产物 = 16B 胖指针借用句柄**：`new arena(a) T { ... }` 产出 `arena(mut) T` = `{ idx, gen, obj }`（§1.2，可隐式降级为 `arena T`，§4.2），`TrivialCopy`，自由拷贝；可自由跨函数返回与存储（`W0204` 已随 `P-35` 退役；局部必死域逃逸报 `E0322`，§4.7）；
2a. **全体对象平凡可写 + 动态切片 `arena []T` / `arena(mut) []T`**（`P-07 §3.3`，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）：裁撤冻结 `Vec` 与非平凡对象后，`new arena(a) T { ... }` 一律产出 `arena(mut) T`，可隐式降级为只读 `arena T`；字符串用只读 `arena str`（§6.5），动态列表用 `arena []T` / `arena(mut) []T`（§6.6）；
2b. **对象不需要析构**（第九轮）：对象类型须满足 `ArenaStorable`（§6.2），域销毁不逐对象析构；
3. **有效性 = 运行期校验兜底**：胖指针的安全性由解引用时的表项代际号校验担保（§4.1，L0 安全兜底不可旁路）；后端消除纯属优化（§4.3、§9.2）；
4. **批量死亡**：内存峰值 = 域存活期累计分配量；域内对象无法单独提前释放；
5. **显式传递**（`P-35`，2026-11-24 拍板，`S2.3-1b`/`S2.3-1d` 落地）：arena 经 `a: BumpArena`（只读借用）或 `mut a: BumpArena` 形参显式传递，分配产物为 `arena(mut) T`（可降级为 `arena T`），可自由向上返回（`W0204` 已退役，局部必死域逃逸报 `E0322`，§4.7）。

### 1.2 物理表示（L0，第三轮第 8 条）

```c
typedef struct JnArenaRef {
    uint32_t idx;           /* 全局 arena 表项序号（§3.2，P-21 乙） */
    uint32_t gen;           /* 代际号：与表项 gen 相等即域存活 */
    void*    obj;           /* 指向域内对象载荷 */
} JnArenaRef;               /* 16B（32 位 12B），TrivialCopy；一切存储语境均为 16B（2026-10-30 M-S2；P-35 移除品牌） */

typedef struct JnArenaSliceRef {
    uint32_t idx;           /* 全局 arena 表项序号（§3.2） */
    uint32_t gen;           /* 代际号 */
    void*    ptr;           /* 指向切片首元素或字符串首字节 */
    size_t   len;           /* 元素数（arena []T）或字节数（arena str） */
} JnArenaSliceRef;          /* 24B（32 位 16B，core/01 §1.5），TrivialCopy；arena str / arena []T / arena(mut) []T 共用（P-07 §3.3，2026-11-22 合入） */
```

### 1.3 分配 API 与示例

```jenny
pub struct AstNode { kind: i64 }
pub error ParseError { Bad }
fn count_nodes(root: arena AstNode) -> i64 { return 1 }

pub fn parse_expr(arena: BumpArena, src: str) -> arena AstNode ! ParseError {
    val node: arena AstNode = new arena(arena) AstNode { kind: 1 }
    return node
}

fn compile_unit(src: str) -> i64 ! ParseError {
    var arena: BumpArena = BumpArena.new(4096)       // 句柄 = 域内存唯一所有者
    val root: arena AstNode = parse_expr(arena, src)?
    return count_nodes(root)                         // 只读共享：自由拷贝传参
} // arena 词法作用域结束：gen++ → 读者计数为 0 即释放全部块，否则延迟释放（§2）
```

**API 形态（附录第 4 条，已关闭）**：写作 `new arena(a) T { ... }`（[`new` 提案](../../../plan/archive/new_expression_proposal.md) §3.3，2026-10-24 拍板、2026-10-25 S4 落地）：arena 参数只接受命名绑定 `a: BumpArena`。**2026-10-28 改为只读借用**（M-F2-01，推翻 `new` 提案 §3.3 的“须写 `mut`”）：分配只写从未分配过的字节与分配器游标，不改任何已有的值，按 [core/05](../core/05_storage_classes.md) §6 第 3 行的追加型内部状态处理，所以对 `a` 只需只读借用；原写法 `new arena(mut a)` 报 `E0105` 并提示删去 `mut`。原候选方法形态 `arena.alloc(T{...})` 仅作史证。

**结果类型与可见性**（2026-10-25 表面统一 S5；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌）：
- `new arena(a) V`（`a: BumpArena`）一律产出 16B 胖指针 `arena(mut) V`（可隐式降级为 `arena V`）；结果类型本行可见，名义构造 `val x = new arena(a) Node { … }` 可免标注（[next/00 §2.1](./00_syntax_and_control_flow.md)）；
- 求值次序：类型头参数 `a` 先于操作数，各求值一次；arena 参数只接受命名绑定，临时值（`new arena(BumpArena.new(4096)) …`）被文法拒绝。

---

## 2. 域销毁语义（L0）

> **本节验证状态**：第五轮第 18 条：`reset()` 移除，域唯一死亡触发 = 值析构；第七轮第 27/28 条：销毁前检查计数，失效改为表项 `gen++`；**第九轮第 40 条**：不执行任何析构，原三步序中的摘根与清理链步骤删除。

**域销毁（Domain Destruction）**是 arena 域唯一的死亡触发（第五轮第 18 条）：`BumpArena` 值析构——词法作用域出口织入 `BumpArena_drop(&arena)`、显式 `drop arena`（语句，= 提前执行出口动作，[core/02 §3.4](../core/02_ownership_and_borrowing.md)）、或 `own` 移交终点（字段覆写/变量重绑定即旧值析构）。**`reset()` API 已从规范移除**——移除后 arena 生命期 = 其所有者生命期（词法可知），类型推导/消除分析大幅简化。

**销毁前提**（第七轮第 27/28 条，第十一轮第 45 条改写）：不需要静态独占访问；`gen++` 使全部残存胖指针失效（逻辑失效即时），此后对它们的 `get()` 得 `ArenaError.Invalid`（§4.1）。

**销毁序**（第九轮第 40 条，第十一轮第 45 条改写）：

1. **逻辑失效**：表项 `gen++`（1 条写指令，O(1)）；gen 到上限的表项标记退役（§3.2）；
2. **读者计数为 0**：释放全部底层块（含首块，元数据随之消失）；表项未退役则进 freelist。O(块数)，无逐对象访问，不运行用户代码；
3. **读者计数非 0**（派生借用仍存活）：表项记下首块位置并置“待释放”，块暂不释放、表项暂不进 freelist；最后一个读者释放计数时（§4.2）见“待释放”即执行第 2 步。延迟期间新访问一律得 `Invalid`（`gen` 已变），存活的派生借用照常读到有效内存。词法可判的情形（同一函数内派生借用存活时销毁所有者）仍在编译期以 `E0202` 拒绝。

对象类型满足 `ArenaStorable`（§6.2），没有需要析构的内容，也没有 `gc` 内容需要摘根；原三步序（摘 GC 根 → 逆序清理链 → 释放块）中的前两步与其次序论证随第九轮删除。

**重新使用模式（第五轮第 18 条；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌）**：想要"reset"语义 = 销毁旧 arena 并重新绑定新值——`a = BumpArena.new(cap)`（变量重绑定）或字段覆写；重绑定即旧域值析构（旧代际失效）、新域创建（新表项或复用表项）。底层块复用不设 API（第七轮第 32 条）：实现可在执行载体上缓存释放的块，供后续 `BumpArena.new` 取用，移入实测档。

**提前 `drop` 幂等摘除**：第八轮第 37 条删除——arena 内容器只读、不能单独 `drop`。

---

## 3. 域级元数据：句柄、首块头部与 arena 表（L0 布局）

> **本节验证状态**：2026-10-25 第七轮第 28/29 条改写：取消单独的控制块；字段集保留；块管理语义见 §3.4。

### 3.1 `BumpArena` 句柄（可移动）与首块头部（地址稳定）

```c
/* 用户侧句柄：UniqueMove，可自由移动/入 struct 字段 */
typedef struct BumpArena {
    struct JnArenaHeader* head;   /* 首块头部，地址稳定 */
    uint32_t              idx;    /* arena 表项序号 */
    uint32_t              gen;    /* 本域的代际号 */
} BumpArena;

typedef struct JnArenaHeader {                /* 位于首块起始处，随首块释放 */
    uint8_t*             bump_ptr;
    uint8_t*             bump_limit;
    uint32_t             mut_count;           /* 活跃 mut 根对象/单切片元素首地址计数（P-07 §3.3.1，2026-11-22 合入） */
    void*                mut_inline[4];       /* 内联活跃 mut 首地址小多重集（按条目值匹配删除，超 4 项扩小数组） */
    uint32_t             read_count;          /* 活跃只读借用根对象首地址计数（P-35，2026-11-24 拍板，S2.3-1d 落地） */
    void*                active_reads[16];    /* 内联非原子活跃只读借用侧表（超阈值如 32 项切小哈希表，零对象头） */
    uint32_t             slice_read_count;    /* 活跃切片只读视图区间计数（0 时零开销，P-35，2026-11-24 拍板，S2.3-1d 落地） */
    /* active_slice_reads: (ptr, byte_len) 极小活跃切片只读区间表，防止写检查点与活跃切片只读视图冲突 */
    uint32_t             slice_mut_count;     /* 活跃切片独占可变视图区间计数（0 时零开销，P-38 Q13，2026-12-04） */
    /* active_slice_muts: (ptr, byte_len) 活跃独占可变切片区间表；所有读写与 @safe 入口按字节区间反向求交 */
    /* ... 底层块链表（布局属实现，§3.4） ... */
} JnArenaHeader;                              /* 第九轮：清理链、gc 追踪链与内嵌复合根删除；P-07 §3.3.1 补 active_muts；P-35 补 active_reads / active_slice_reads；P-38 Q13 补 active_slice_muts */
```

设计要点：

- **句柄可移动、头部不动**：`BumpArena` 句柄可自由移动（入 `Document` 字段、`own` 移交、随 struct 整体搬迁）；头部在首块内，地址终身稳定；**已发出的胖指针不引用句柄也不引用头部**，只引用表项与对象；
- **派生借用存活期间禁止移动句柄？** 不禁止：计数在表项（§3.2），句柄移动不改变表项，移交合法；

### 3.2 进程级全局分段 arena 表：销毁后唯一留存的元数据（`P-21 乙`，2026-11-22 合入）

> **来源与范围**：采纳 [`P-21 §2.1`](../proposal/arena_cross_thread_transfer_and_global_table_proposal.md)“第二步（乙）”的表项结构与 `owner_domain` 单线程形态；**S2 规范层保持 `BumpArena` 与 `arena` 族 `Send = false`（§7），单线程下 `owner_domain == current_domain` 恒成立**；跨线程两阶段握手与 `Send = true` 放开留给阶段 3 `S3.x`（`P-21 丙`）。

```c
#define JN_DOMAIN_UNBOUND  0ull  /* 跨线程移交在途（S3.x），或表项已销毁空闲 */
#define JN_IDX_NONE        0xFFFFFFFFu

typedef struct JnArenaEntry {
    uint64_t owner_domain;       /* 当前独占拥有该 Arena 的并发域 ID（64 位单调不回绕、终身不复用） */
    uint32_t gen;                /* 代际号：域销毁时 gen++，饱和 (u32::MAX) 即永久退役 */
    uint32_t borrow;             /* 活跃读者/可写借用计数 KR（仅在 owner_domain == current_domain 的载体上非原子增减） */
    uint32_t pending;            /* 延迟释放标记（1 = 销毁时 borrow > 0，待最后一个借用退出时释放块） */
    uint32_t prev_owned;         /* 当前属主载体活跃 Arena 侵入式双向链表前驱 idx（JN_IDX_NONE 表示无） */
    uint32_t next_owned;         /* 当前属主载体活跃 Arena 侵入式双向链表后继 idx（供域退出 O(本域残留数) 清理） */
    uint32_t _pad;
    void*    pending_head;       /* 待释放的首块头部指针 JnArenaHeader* */
} JnArenaEntry;
```

- **两级分段全局表与确定性复用**：全局唯一分段页数组 `JnArenaEntry* pages[MAX_PAGES]`（已分配页终身不搬移、不释放，`pages[idx >> 12][idx & 0xFFF]` 寻址无锁）；每个执行载体维护本地确定性空闲 `idx` 栈（local LIFO freelist）与本载体活跃 Arena 双向链表头 `owned_arena_head: u32`，保证单域及 `DeterministicSim` 下表项复用顺序确定，域退出（next/03 §12 第 7 步）仅遍历本载体链表 $O(\text{本域残留数})$ 清理；
- **并发域身份 `current_domain_id: u64`**：进程维护全局单调递增计数器（从 `1` 起），每个新建堆域或 worker 领取唯一非零 `domain_id: u64`，终身不复用、64 位永不回绕；`StrandSerial` 随堆域迁移时 `domain_id` 不变；
- **gen 饱和即退役**：胖指针的 `obj` 不经表项取得，gen 回绕会直接访问已释放内存——因此 `gen == u32::MAX` 的表项永久退役（不归还 freelist），回绕不可能发生；
- **无全民税**：第一次 `BumpArena.new` 时按需分配首页；不用 arena 的程序零成本。

### 3.3 逐对象零计数与谱系定位

- **域内对象无逐对象元数据**：无对象头、无引用计数、无标记位；存活单元是整个域；死亡触发 = 值析构（词法作用域出口织入 `BumpArena_drop` / 显式 `drop` / 字段覆写 / 重绑定，静态可定位），销毁成本与对象数无关（目标值，待实测）；
- **无活性追踪**（第九轮）：对象类型不需要析构、不含 `gc` 内容，域销毁直接释放块，运行期不做逐对象处理；
- **谱系定位**：域内存的**回收**仍居死亡确定性谱系最左端词法确定性档（core/00 §1）；**引用的有效性判定**为运行期校验（表项代际号 + 借用计数），与 `handle T` 同属"显式失效"右端的机制族。

### 3.4 底层块管理（附录第 9 条）

- `BumpArena.new(cap: isize)` 的 `cap` 是**首块容量**（`requires cap >= 0`）；`cap < 0` 或超过单次分配上限（含溢出）触发统一可恢复级故障 **`BAD_LENGTH`**（始终检查，Release 不关；静态可证在合法范围内时可省去；2026-11-26 `G-37`）；合法 `cap` 用尽时追加块（可增长），已分配对象不移动；
- 内存不足为致命级故障 `OUT_OF_MEMORY`，与原生堆同类（[surface/03 §1.1](../surface/03_stdlib_surface.md)、[core/04 §7](../core/04_errors_and_effects.md)）；
- 块大小增长策略、块缓存与复用移入实测档。

---

## 4. 借用纪律：运行期轨兜底 + 静态标注消除通道（L0）

> **本节验证状态**：§4.1/§4.2 为第三轮第 9/12 条落地、第七轮第 27/28 条改写，并合入 `P-07 §3.3` 与 `P-35`；**§4.3–§4.6 为第四轮第 15–17 条落地，经第六轮第 20–26 条修订（2026-11-24 第十三轮 `P-35` `S2.3-1b`/`S2.3-1d` 废止品牌参数与前端 L0 免检，仅留后端消除前提与第 25 条无品牌 kill 点实例化溯源，见 §0.1 第十三轮）**；§4.7 按 `P-35` 退役 `W0204` 并定型 R4 局部必死域拒绝。原“头号对抗场景（`mut` 词法互斥边界）”议题已由第三轮裁定解决（附录 A）。

### 4.1 访问与检查（第十一轮第 46 条，2026-10-26 改写；2026-11-22 合入 `P-07 §3.3` 与 `P-21 乙`）

**可空与非空**（2026-10-26；2026-11-22 补 `arena []T` / `arena(mut) []T`；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌）：

- **全部** `arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 均是**内建可空、可能失效**的胖指针——值可以是 `null`（`idx = u32::MAX`），也可能在所属域销毁后失效；对用户二者不可区分（与 next/05 C15 同口径）。判空统一写 `p == null` / `p != null`（布尔判等，不窄化）；`null` / `some(...)` 模式仅限 `T?`，写 `p is null` 或 `match p { null -> ... }` 报 `E0345_TYPE_MISMATCH`（`G-40`，2026-11-26 拍板）。`arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T` 冗余，报 `E0331_REDUNDANT_ARENA_NULLABLE`；
- 原带品牌形态 `arena('a) T`、`arena('a)? T` 与 `narrow_to()`、`ArenaError.BrandMismatch`、`E0330` 均已随 `P-35`（2026-11-24 拍板，`S2.3-1b`）移除；
- `arena T?`（含分组 `arena (T?)`）禁止，报 `E0304`（next/00 §1.7.1 第 1 条，2026-11-09 R15 台账 D25）；指向可空值经具名 struct 字段表达。

**显式检查**：

```jenny_decl
pub error ArenaError {
    Invalid,          // null、归属域不匹配或所属域已销毁
    Borrowed,         // 目标对象/切片已处于冲突的活跃读/写借用中（默认轨零隐式故障；P-35，2026-11-24 拍板，S2.3-1d 落地）
}
```

| 调用 | 结果 | 说明 |
| :--- | :--- | :--- |
| `x.get()` | `T ! ArenaError` / `[]T ! ArenaError` / `str ! ArenaError` | 单对象在借用位置（直接局部绑定 `val r = p.get()?`、只读实参 `foo(p.get()?)`、方法接收者 `p.get()?.m(...)`）原地只读借用并登记 `active_reads` + `KR`，在复制位置（`return p.get()?`、`S { f: p.get()? }` 等）按位复制得 `T`；`arena str` / `arena []T` / `arena(mut) []T` 得只读视图并登记 `active_slice_reads` + `KR`（可写切片触发 `W0306`）；失效返 `ArenaError.Invalid`，冲突返 `ArenaError.Borrowed`（`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） |
| `x.get_opt()` | `T?` / `[]? T` / `str?` | 同上，失效或借用冲突均返回 `null`（零故障，Q11；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） |
| `x.get_mut()` | `T ! ArenaError`（单对象可写借用绑定） / `mut []T ! ArenaError` | 单对象 `arena(mut) T` 登记入首块头部 `active_muts` 并持 `KR`；整段切片 `arena(mut) []T` 校验四表（`active_muts` / `active_reads` / `active_slice_reads` / `active_slice_muts`）无字节区间重叠后整段登记入 `active_slice_muts` 并持 `KR`，返回一等独占可变切片 `mut []T`（`Origin = {arena_local:m@seq}`，原整段 `E0325` 禁令已随 `P-38` Q13 退役，§4.2、§6.6）；失效返 `ArenaError.Invalid`，与活跃读/写冲突返 `ArenaError.Borrowed` |

```jenny
struct Node {
    kind: i64
    next: arena Node
}

fn title_of(node: arena Node) -> i64 ! ArenaError {
    val n: Node = node.get()?            // n 非空且已校验
    if n.next.get_opt() is some(m) {     // 不想传播错误时
        return m.kind
    }
    return n.kind
}
```

- **校验条件（`P-21 乙`，2026-11-22 合入）**：先判 `x.idx != u32::MAX`，再查全局表项 **`entry.owner_domain == current_domain && entry.gen == x.gen`**（S2 单线程下 `owner_domain == current_domain` 恒成立），失配返回 `ArenaError.Invalid`（`get_opt()` 返回 `null`）；
- `get()`（含单对象借用位置与切片/字符串）与 `get_mut()` 产出的局部借用绑定（core/02 §4.1）**是自己的来源根**：`Origin = {b}`，局部令牌，从它派生的视图不能离开所在函数（逃出报 `E0328`）；存活期间持域读者计数 `KR`（§4.2），检查后、绑定死亡前块不会被释放；
- **显式解引用（对齐 `P-25` / `P-28`；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）**：`arena T` / `arena []T` / `arena str` 传给 `: T` / `: []T` / `: str` 位置不得隐式脱壳，必须显式写 `p.get()?`（或合法 `@safe` 覆盖下写 `*p`），不写报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（`@safe` 永不豁免 `E0216`）；子串/子切片 `s[i..j]` 与 `s.len()` 只读胖指针，不查表项。

**直接访问双轨门控（`P-35` R3 / Q1～Q4 / Q8 / Q10 / Q13，2026-11-24 拍板，`S2.3-1d` 落地）**：

- **无前端 L0 局部静态免检（Q3）**：全部 6 类直接访问——① 字段读/写（`p.f`、`p.f = v`）、② 非同名方法穿透（`p.m(...)` / `(*p).m(...)`）、③ 显式解引用读/写（`*p`、`*s`、`*p = v`）、④ 切片单元素下标与 `for` 迭代（`s[i]`、`s[i] = v`、`for x in s`）、⑤ `mut` 实参（`f(mut *p)`、`f(mut p.f)`、`f(mut s[i])`）、⑥ 闭包 `mut` 捕获（`fn[mut p.f]`、`fn[mut s[i]]`）——在无合法 `@safe("非空理由")` 覆盖时**一律报 `E0329_ARENA_ACCESS_UNPROVEN`**，提示改写为 `get()?` / `get_opt()` / `get_mut()?` / `set(v)?` 或加 `@safe("理由")`；
- **接收者同名解析（Q13，用户 Q1 裁定 A）**：`p.m(...)` 优先解析为 `arena` 胖指针内建闭集方法（`get`、`get_opt`、`get_mut`、`set`、`len`、`at`、`eq`、`clone`），非闭集方法在 `@safe` 下透明穿透至目标类型 `T`；当 `p.m(...)` 命中内建闭集且实参个数不符报 `E0346` 或实参类型不符报 `E0345` 时，若目标类型 `T` 存在同名方法，诊断附提示“当前解析为 `arena` 内建方法，若需调用目标类型同名方法请写 `(*p).m(...)`”；
- **`@safe("非空理由")` 放行与闭包边界（Q10）**：函数级 `@safe("…")`（仅 `.jn` 有体实现，写 `.jni` 报 `E0112`）覆盖函数体但**不进入内部嵌套闭包体 `ClosureExpr.body`**；语句级 `@safe("…")` 仅覆盖 6 类简单语句且不进入嵌套闭包体；空串 `@safe("")` 报 `E0112`；覆盖范围内既未放行 `E0329` 也未消除 `W0201`/`W0306` 时报 `W0307_UNUSED_SAFE_ATTR`；
- **运行期兜底与诊断（Q4）**：`@safe` 放行的每次直访均先校验 `x.idx != u32::MAX && entry.owner_domain == current_domain && entry.gen == x.gen`，失配触发可恢复级运行期故障 **`ARENA_STALE_ACCESS`**（纳入 `FaultCode.ArenaStaleAccess`，MVP 下按 `core/04 §7.4` 终止进程；诊断事件携带逻辑点位、`(idx, gen)` 与所处 `@safe` 申明位置/理由）。默认轨 `get()`/`get_mut()`/`set()` 失效与冲突均走错误通道（`ArenaError.Invalid` / `ArenaError.Borrowed`），零隐式故障。

### 4.2 写入、活跃 `mut` 借用写独占与派生借用（`P-07 §3.3.1`，2026-11-22 合入；推演见 [39 号 §7](../tests/39_arena_alias_write_rederivation.md#7-2026-11-17-增量推演运行期活跃-mut-借用集合与-arena-x-指针身份判等)）

**全体 Arena 对象均为平凡可写类型**（`P-07 §3.3.3` 裁撤冻结 `Vec` 与非平凡对象后，`ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`；`E0323` 仅剩 `arena(mut) str`）：

- `new arena(a) T { … }` 一律产出 `arena(mut) T`（`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）；`arena(mut) T` 可隐式降级为 `arena T`，反向为类型错误（`E0324`）；
- 写权限由类型承载（`TrivialCopy`，不按 `val`/`var` 区分）；**四类只读借用入口与复制位置界线（`P-35` Q8 / Q11 / Q12 / Q14 / 附录 F E-m1，2026-11-24 拍板，`S2.3-1d` 落地）**：
  - **四类只读借用入口（零拷贝原地借用，登记 `active_reads` / `active_slice_reads` + `KR`，与活跃 `active_muts` 及 `active_slice_muts` 互斥；读-读不冲突）**：① 只读 `self` 方法调用 `p.m(...)` / `(*p).m(...)`（`@safe` 放行）；② 只读实参 `foo(*p)` 与默认轨 `foo(p.get()?)`、`p.get()?.m(...)`（Q14）；③ 显式局部只读借用绑定 `val r = p.get()?`（`val r: T = p.get()?`，Q12）；④ 视图借用 `*s` / `for x in s` / `s.get()?`（`arena str` / `arena []T` / `arena(mut) []T` 登记切片区间入 `active_slice_reads` 并持 `KR`，派生视图逃出报 `E0328`）；
  - **复制位置与冲突检查界线（附录 F E-m1；`P-38` Q13 全入口反向求交）**：`return p.get()?`、`val v: T = *p`、`return *p`、`S { f: p.get()? }` 等不形成借用绑定的整值复制槽位，校验并查 `active_muts` 与 `active_slice_muts` 冲突后按位复制 `T` 并立即结束临时借用（不留存 `active_reads`）；`p.get_opt()` 遇失效或与 `active_muts`/`active_slice_muts` 冲突统一返回 `null`（Q11）；**单字段读取 `p.f` / `s[i].f` 的不对称规则（依据 `P-38` Q13“全部入口”）**：单字段读取不入 `active_reads`、不持 `KR`、不查单对象 `active_muts`（保持 `P-35` 既有口径），**但必须按对象/元素字节区间反向求交 `active_slice_muts`**（命中则报 `RUNTIME_BORROW_VIOLATION`），确保一等 `mut []T` 活跃期间经任意 `arena` 入口的并发读均被拦住（`E0325` 仍禁平凡对象内联数组取视图）；隐式脱壳报 `E0216`；
- **逐对象活跃读写借用侧表写独占（L0，零对象头）**：在首块头部 `JnArenaHeader`（§3.1）维护 `active_muts`（活跃 `mut` 根对象/单切片元素首地址）、`active_reads`、`active_slice_reads` 与 `active_slice_muts`（活跃一等 `mut []T` 字节区间表，`P-38` Q13）。全语言从 `arena(mut)` 产生可写访问的 6 类封闭入口：
  1. 单对象或单切片元素的 **`mut self` 方法接收者**（`@safe` 直访 `p.m(...)` / `s[i].m(...)`，以及默认轨临时链式 `p.get_mut()?.m(...)` / `p.get_mut()?.f.m(...)` / `s.get_mut()?[i].m(...)`；`G-39`，2026-11-26 拍板，默认轨与活跃借用冲突返回 `ArenaError.Borrowed`，调用返回释放计数与侧表项；只读 `p.get()?.m(...)` 调 `mut self` 报 `E0106`） → 校验四表（含 `active_slice_muts` 反向求交）后登记 `p.obj` / `&s.ptr[i]` 入 `active_muts` 并持 `KR`，允许 `self.o` 可空窄化；
  2. 单对象或单切片元素的 **`mut` 实参**（含字段路径 `f(mut p.f)` / `f(mut s[i].f)` 登记根首地址，含 `async fn` 原地借用） → 校验四表后入 `active_muts` 并持 `KR`，允许 `param.o` 窄化；
  3. 单对象或单切片元素的 **闭包 `mut` 捕获** → 校验四表后入 `active_muts` 并持 `KR`，允许 `g.o` 窄化；
  4. 单对象局部 **`val g = p.get_mut()?`**（含 `s.at(i).get_mut()?`） → 校验四表后入 `active_muts` 并持 `KR`，允许 `g.o` 窄化（S2 已确认）；
  5. 整段切片局部 **`val m: mut []T = s.get_mut()?`**（`P-38` Q13，2026-12-04 升级） → 进入前校验 `active_muts`、`active_reads`、`active_slice_reads`、`active_slice_muts` 四表无字节区间重叠（任一重叠返 `ArenaError.Borrowed`），随后整段登记 `(s.ptr, s.len * sizeof(T))` 入 `active_slice_muts` 并持 `KR`，产出**一等独占可变切片 `mut []T`**（`Origin = {arena_local:m@seq}`，仅排除在普通绑定锁外、照常参与 `E0203`/`E0207` 块寿命与 `E0328` 函数逃逸判定）；原整段 `E0325` 禁令、S4a 视图字段只读化与多 Arena 合流写检查同步退役——`m` 可直接传给 `mut []T` 形参、调 `swap`/`slice_mut`/`split_at_mut`，且 `m` 自身单元素写免逐元素检查点（排他性由静态双轨 `Origin`+`Loan` 锁与运行期 `active_slice_muts` 共同保证）；下标路径仍不窄化（`E0345`）；
  6. **单次写入临时左值**（`n.f = v`、`s[i].f = v`、`p.get_mut()?.x = v`、`*x = v`、`x.set(v)`） → **不入 `active_muts`**，右值与下标求值后、按位写入前必过 `active_muts`、`active_reads`、`active_slice_reads` 与 `active_slice_muts` 写检查点（计数为 0 快路径零侧表查找；**冲突分流**：默认轨 `p.get_mut()?.x = v` / `x.set(v)?` 先于写入返回 **`ArenaError.Borrowed`**，`@safe` 直访 `n.f = v` / `s[i].f = v` / `*x = v` 先于写入报可恢复故障 **`RUNTIME_BORROW_VIOLATION`**；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地；`P-38` Q13 补全 `active_slice_muts`）。
- **进入/退出保序与内部子路径**：第 1～5 类写借用进入时先校验 `owner_domain` 与 `gen`、检查 `borrow < u32::MAX`、再按字节区间查四表 `active_muts` / `active_reads` / `active_slice_reads` / `active_slice_muts`（命中冲突时：默认轨 `get_mut()` 返回 **`ArenaError.Borrowed`**，`@safe` 直访 `mut self`/`mut` 实参/`mut` 捕获先于修改报 **`RUNTIME_BORROW_VIOLATION`**），未命中再 `borrow++` 并入集；只读借用与单字段读进入时按字节区间查 `active_muts`（单字段读不查 `active_muts`）与 `active_slice_muts`（默认轨 `get()` 返回 `ArenaError.Borrowed`、`get_opt()` 返回 `null`，`@safe` 直访报 `RUNTIME_BORROW_VIOLATION`），未命中再 `borrow++` 并入 `active_reads`/`active_slice_reads`（单字段读与整值复制不留存侧表）；退出严格逆序（先移出侧表项，再 `borrow--`）。已跨入的 `self`/`param`/`g`/`r`/`m` 内部子操作走普通全所有权路径或双轨 `Origin`+`Loan` 锁由 `A3` 把关，不重复入集。
- **可空窄化三类对齐**：① 经 `arena` 胖指针字段路径（`if n.next != null`）永不窄化，按未窄化 `T?` 报 **`E0345`**（`@safe` 不可豁免；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）；② 切片下标路径（`s[i]`、`m[i].o`）永不窄化（`E0345`）；③ 已入集的单对象只读/可写借用路径（`self.o`、`param.o`、`r.o`、`g.o`）照常窄化。
- **相等 / 哈希总原则**（`next/01 §1.2`；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）：`p == t` 统一按 C15 规范化比较胖指针身份（满足 `Eq`，禁 `Hash`/`Ord`），与值类型混写报 `E0345`，按内容比较写 `p.get()? == t.get()?` / `*p == *t`。
- **已知边界**：无活跃 `mut` 借用时的多副本单次交错写只影响读到的值，按 core/00 §10.4 登记为已接受边界；存在同对象活跃 `mut` 借用时则由上述集合拦截。
- **示例**：

```jenny
struct Block {                         // 平凡：只含 arena 指针与标量
    succ: arena Block                  // arena T 本身可空（§4.1），缺省为 null
    pred: arena Block
    id: i64
}

fn link(a: arena(mut) Block, b: arena(mut) Block) -> void ! ArenaError {
    a.get_mut()?.succ = b              // 平凡对象经 arena(mut) 写入：校验归属域与代际，过 mut_count 写检查点
    b.get_mut()?.pred = a
}
```

**派生借用：域级读者计数**（第七轮第 27 条；第八轮第 36 条起只剩读者；2026-10-28 起即隐式守卫的 **KR** 能力，M-K3-01，core/02 §3.2、next/03 §8.6）

本节是**普通对象运行期借用（next/05 §7）的特例，根对象 = 整个 arena 域**：读者计数由借用点生成的隐式守卫持有，在守卫的每个运行析构的出口恰好释放一次（core/02 §4.7）；守卫只是本函数的局部，**读者计数不跨函数移交**。

- **读者**：从 `arena` 胖指针派生的借用——四类只读借用入口（只读 `self` 方法 `p.m(...)`/`(*p).m(...)`、只读实参 `foo(*p)`/`foo(p.get()?)`/`p.get()?.m(...)`、局部只读借用绑定 `val r: T = p.get()?`、以及 `arena str`/`arena []T`/`arena(mut) []T` 经 `*s`/`for x in s`/`s.get()?` 派生的只读视图）与 `get_mut()` 产出的局部可写借用——在其**存活区间**内持有域读者计数 `KR`；单次字段读取与整值复制槽位不持续持有；读者之间不冲突；
- **延迟释放**：`BumpArena` 析构（作用域出口、重绑定、字段覆写、`drop`）时计数非零，块延迟到计数归零再释放（§2 第 3 步）；读者释放计数的点检查“待释放”标记（第十一轮第 45 条）；
- **计数上限**（2026-10-26 裁定 D-5，台账 IR-M1）：读者数可取到 `u32::MAX`；已为 `u32::MAX` 时再递增为可恢复级故障（`BORROW_COUNT_OVERFLOW`），不回绕——回绕到 0 会让延迟释放提前释放存活视图所在的块。覆盖全部取计数点：派生视图与借用绑定、只读方法调用；
- **词法可判者编译期拒绝**：同一函数内派生借用存活时对域所有者重绑定 / `drop` / 覆写，报 `E0202`（next/05 A-12 边界规则）；
- **解锁点**：派生借用存活区间的终点，由 σ 跟踪与 LIFO 织入静态确定（next/05 §4.2）；
- ~~**经参数直通返回时计数交接**（08 号推演 D-2；2026-10-26 裁定 D-4、C-10）~~——2026-10-28 删除（M-K1-09，D6-a′）：从 arena 派生的来源（借用绑定 `{b}`、直接访问的域所有者位置）一律是局部令牌，派生视图经返回或 `mut` 去向逃出所在函数报 **`E0328_ARENA_VIEW_ESCAPES_CALL`**（core/03 §3.3 / §3.3a 的混入点规则），读者计数也就不需要随返回值移交。需要把 arena 中的内容交给调用方时，返回 `arena T` / `arena str` 胖指针（非视图，由代际号校验），或复制成拥有值；
- **分配不涉及计数**（08 号推演 D-1）：`new arena(a) …` 只推进 bump 游标或追加块，已分配对象不移动；
- **与 next/05 普通对象通道的差异**：无需 `rcheck` 围栏（`arena T` 类型即声明）；派生借用保持普通视图、受视图公理约束，无可逃逸 guard，需要长期持有时存 `arena T` 本身；检查常开，不需要运行期借用类型集（检查只在 `BumpArena` 析构时发生，每个域一次）；
- **静态免除**：计数区间内域所有者不可能被 kill（同一函数内未重绑定 / 覆写）时，计数操作整段消去（§4.5）；
- **变异密集场景**：用 [`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `handle T`。

### 4.3 双轨总原则：运行期兜底不可旁路，后端消除纯优化（`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）

1. **运行期校验是 L0 安全兜底，不可旁路**：默认轨（`get()?`/`get_opt()`/`get_mut()?`/`set()?`）与审计直访轨（`@safe` 放行 `E0329`）在运行期均执行空值、归属域与代际号校验（§4.1）及活跃读写侧表与域级读者计数 `KR`（§4.2）；区别仅在于异常处理通道（默认轨走 `ArenaError.Invalid`/`ArenaError.Borrowed`，直访轨走 `ARENA_STALE_ACCESS`/`RUNTIME_BORROW_VIOLATION`）；
2. **无前端 L0 静态免检（Q3）**：不提供绕过 `E0329` 的单函数自动免检；后端仅按 §9.2 两类前提在编译优化层消除冗余检查指令，表示、传参、签名语义零变化——**ABI 恒 16B**（`arena str` / `arena []T` 恒 24B，§6.5–§6.6）；
3. **默认显式，直访留痕**：无 `@safe` 直接访问一律报 `E0329`，由用户选择 `get()?` 显式检查或以 `@safe("理由")` 显式申明直访并入审计。

### 4.4 溯源体系（`P-35` Q3，2026-11-24 拍板，`S2.3-1d` 落地取消 L0 前端免检）

| 级别 | 形态 | 作用 | 状态 |
| :--- | :--- | :--- | :--- |
| ~~**L0 前端局部免检（第四轮）**~~ | ~~同作用域无标注免 `E0329`~~ | ~~放行直接访问~~ | **已随 `P-35` Q3（2026-11-24 拍板，`S2.3-1d`）取消**；无 `@safe` 一律报 `E0329` |
| **R4 封闭局部域溯源（lint 级）** | 单函数内局部 `val`/`var` `BumpArena` 产物沿绑定复制/赋值与局部结构体/元组/数组字面量传播 | 出口必然销毁报 `E0322`（§4.7）；同函数派生借用存活期销毁域报 `E0202`（§4.2） | 现行（`S2.3-1d` 落地） |
| ~~**品牌参数（第六轮第 20 条）**~~ | ~~`BumpArena<'a>` / `arena('a) T`~~ | — | **已随 `P-35`（2026-11-24 拍板，`S2.3-1b`）整体移除**；历史档案见附录 D |
| **L1 签名级 `from`** | 留视图场景（core/03 §3.3 deferred 维持） | 视图签名溯源，与 Arena 无关（§4.6） | deferred |
| ~~**L2 字段级锚定**~~ | ~~`root: arena(self.arena) Node`~~ | — | **已废止** |

### 4.5 后端检查消除前提表（纯优化，不改变语言可见语义；`P-35` Q3，2026-11-24 拍板，`S2.3-1d` 落地）

判定分层按 [core/00](../core/00_memory_model.md) A15：编译期可判必然失效的（R4 局部必死域逃逸，`E0322`）必须拒绝；前端不做免检放行，后端优化消除严格服从以下两类前提（详见 §9.2）：

| 运行期检查 | 后端消除前提（纯优化，语义零变化） | 回退 |
| :--- | :--- | :--- |
| 表项代际号与空值校验 | 证明同一区间内前导校验已支配当前访问且区间内无 `BumpArena` kill 点（重绑定/覆写/`drop`/`mut BumpArena` 传参/未知用户调用） | 保留运行期校验 |
| 借用侧表登记项与 `KR`（`active_reads` / `active_muts`） | 除上述无 kill 点/无调用/无 `.await` 外，**必须额外证明区间内无任何可能别名的写检查点**（如 `q.set(z)?`、`q.f = v`，`cx03` 约束） | 保留侧表登记与 `KR` |
| 表示与 ABI | **全语境恒 16B**（`arena str` / `arena []T` 恒 24B，§1.2）；消除仅发生在使用点指令 | — |

### 4.6 视图 `from` 边界与诊断增强（`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌相关条款）

- **与视图 `from` 脱钩**：Arena 品牌参数已随 `P-35` 整体移除，Arena 不设签名级域标注；视图场景的 `from`（core/03 §3.3 deferred 逃生舱）维持不动；
- **诊断增强**：`ArenaError.Invalid` 的诊断事件带 arena 逻辑身份 `(idx, gen)`（附录第 16 条，第七轮第 28 条）；原品牌失配码 `E0321_BRAND_MISMATCH` 与 `ArenaError.BrandMismatch` 已退役/删除；
- **泛型 / `dyn` 边界**：`arena T` / `arena []T` / `arena str` 均为普通 16B/24B 无品牌胖指针，泛型实例化与 `dyn` 擦除零额外变换。

### 4.7 向上返回与自由存储：退役逃逸告警与 R4 必然失效拒绝（`P-35` R4 / Q5，2026-11-24 拍板，`S2.3-1d` 落地）

**`W0204_ARENA_ESCAPE` 已退役**：无品牌 `arena` 胖指针可自由随返回值、`Document` 结构体、堆对象或容器跨函数传递与存储，不再要求在返回/存储处贴 `@safe`（安全性由默认轨 `get()?` 校验与 `@safe` 直访轨 `ARENA_STALE_ACCESS` 运行期兜底保证）。

**必然失效的情形编译期拒绝（R4 封闭局部溯源，`@safe` 不可豁免）**：

- **来源（封闭）**：仅限当前函数局部 `val` / `var` 绑定的 `BumpArena`（非形参；`own` 形参与宿主字段不纳入）；
- **传播（封闭）**：直接产物（`new arena(a) ...`、`a.alloc_str(...)`、`a.alloc_slice*`、`a.empty_slice()`）仅沿局部绑定复制/重赋值与局部 `struct`/元组/数组字面量字段传播（不跨 `at()`/子切片/函数调用/`Vec.push`）；
- **移出豁免**：只要该局部 `BumpArena` 在当前函数体内存在任意 `own` 移出（例如先外存 `r` 再 `return Document { arena: own a, root: r }`、`sink(own a)` 或存入外部字段），则 `a` 在出口不必然销毁，豁免 `E0322`；仅当 `a` 全程从未被 `own` 移出且其产物经 `return` 或存入更长寿位置（`mut` 形参、`heap`/`handle`、外部容器、逃逸闭包）逃出时，报 **`E0322_ARENA_REF_OUTLIVES_DOMAIN`**，`@safe` 不可豁免：

```jenny expect=E0322
struct Node { kind: i64 }

fn make() -> arena Node {
    var a: BumpArena = BumpArena.new(4096)
    return new arena(a) Node { kind: 1 }   // ❌ E0322：a 在出口必然销毁，返回的指针必然失效
}
```

---

## 5. 自引用结构：Document 模式（L0，第三轮动因案例）

> **本节验证状态**：第三轮第 8 条动因的落地示例；第六轮品牌形态拍板落地（§4.4；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止品牌形态**，本节仅留无品牌 `Document` 唯一标准形态，见 §0.1 第十三轮；已在 `S2.3` 实现验收中覆验）。

**困境（第三轮背景）**：struct 拥有 `BumpArena` 且大量字段持有从该 arena 分配的引用（`Document` 拥有 arena + `root`/`index` 引用）。静态路径下：`IsView` 传染使含 `arena T` 字段的 struct 整体变视图（自包含 struct 被误杀）；Origin 根坍缩使 `arena` 字段被自身其他字段永久冻结（`own arena` 入字段即冲突）。运行期胖指针路径下此困境整类消失：

```jenny
pub struct AstNode { kind: i64 }
impl AstNode {
    pub fn title(self) -> str { return "node" }
}
pub error ParseError { Bad }
pub struct HashMap<K: NonView, V: NonView> {
    keys: Vec<K>
    vals: Vec<V>
}
impl<K: NonView, V: NonView> HashMap<K, V> {
    pub fn new() -> HashMap<K, V> {
        return HashMap<K, V> { keys: Vec.new(), vals: Vec.new() }
    }
    pub fn insert(mut self, k: K, v: V) -> void {}
}

pub struct Document {
    arena: BumpArena                     // 拥有域（UniqueMove 字段，句柄可移动，首块头部不动）
    root: arena AstNode                  // 自引用：字段持有从自身 arena 分配的胖指针
    index: HashMap<String, arena AstNode>
}

pub fn parse_document(src: str) -> Document ! ParseError {
    var arena: BumpArena = BumpArena.new(4096)
    val root: arena AstNode = new arena(arena) AstNode { kind: 1 }
    var index: HashMap<String, arena AstNode> = HashMap.new()
    index.insert(String.from_str("root"), root)   // TrivialCopy 16B：自由拷贝入容器
    return Document { arena: own arena, root: root, index: own index }  // W0204 已退役，own arena 同返豁免 E0322，无需 @safe（P-35，2026-11-24 拍板，S2.3-1d 落地）
}

pub fn serve(doc: heap Document) -> String ! ArenaError {
    return String.from_str(doc.root.get()?.title())   // 显式检查（§4.1）；返回副本——经字段里的 arena 指针派生的视图不能返回（§4.2 第 1 条）
}
```

**`Document` 模式成立的理由**（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌形态后，本形态为唯一标准写法）：

1. 胖指针自带域定位 `(idx, gen)`——有效性判定**不需要**知道引用与 arena 的词法关系，句柄（`arena` 字段）随 `Document` 任意移动、返回、堆驻留均不影响已发出指针；
2. `Document` 不是视图（不含 `IsView` 字段——`arena T` 已离开视图家族），可自由 `own` 移交、`return`、存入 `heap Document`；
3. 析构安全：`Document` 析构按声明逆序——`index`/`root` 是 `TrivialCopy` 16B 值（无析构体、无隐式解引用），`arena` 字段最后析构触发域销毁（§2）；销毁后残存的胖指针副本经 `get()` 得 `ArenaError.Invalid`（§4.1）——**内存安全不依赖字段析构序的正确使用**；
4. 访问与检查：默认轨每次访问写 `get()?` / `get_opt()`（§4.1），无 `@safe` 直接访问报 `E0329`；在已确认域存活的内部遍历函数上以 `@safe("非空理由")` 放行 6 类直接访问并保留运行期校验（`ARENA_STALE_ACCESS`，`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）。

---

## 6. 引用规则（按第三轮重写）（L0）

> **本节验证状态**：按第三轮第 13 条重写；第七轮第 30/32/33 条：逃逸申明、`gc U` 字段与 `handle T` 交互关闭、错误载荷更正。

### 6.1 `arena T` 的被持有（谁可存 arena 胖指针）

第三轮后一律**合法**（`TrivialCopy` 16B 值），有效性统一由运行期校验兜底；指针存入比当前函数长寿的位置按 §4.7 处理：

| 引用者 | 裁定 | 语义 |
| :--- | :-: | :--- |
| 栈绑定 / struct 字段 / 容器元素 | ✅ | 解引用走 §4.1 校验；长寿宿主按 §4.7 |
| `heap U` 原生堆对象字段 | ✅ | 同上；宿主可能比域长寿——失效后 `get()` 得 `Invalid` |
| **`gc U` 托管对象字段** | ✅ | 不进 `trace_fn`（`idx` / `gen` / `obj` 均非托管指针）；`gc` 对象比域长寿时访问按 §4.1 得 `Invalid`（第七轮第 32 条，附录第 7 条关闭） |
| 错误载荷 | ❌ | 16B 超出错误载荷 ≤ 8B 平凡值上限，`E0217`（core/04 §2.2；第七轮第 33 条更正） |
| 同一/其他 arena 的对象字段 | ✅ | arena 内互指天然合法（第三轮第 13 条：同域豁免**动机消失**——`arena T` 非视图，`E0203` 不适用于它；core/03 §3.1 豁免条款原则保留、对端由主线标注） |
| 全局 `static` | ❌ | `E0704` 分流不变：域私有 `!Send`（§7），全局 `static` 限常量或 `shared(mode) T` |
| `@tls static` | ✅ | 2026-10-26 全量推演 C-30 放行：`@tls static` 是堆域局部，`ThreadPinned` / `StrandSerial` 的 arena 表也挂在堆域上（§3.2），二者随 Strand 一起迁移；WorkStealing 上没有 `@tls`。`arena T` 存入 `@tls` 按长寿宿主处理（§4.7）；`@tls static` 也可直接持 `BumpArena`（线程级临时 arena）。域结束时 `@tls` 在第 2 步析构，arena 表在第 7 步释放（next/03 §12） |

### 6.2 arena 对象字段的持有（存入域内对象的内容）

| 被引用者 | 裁定 | 机制与理由 |
| :--- | :-: | :--- |
| 栈值 `T`（内联字段） | ✅ 仅 `ArenaStorable` | 不需要析构、不含 `gc` 内容（第九轮第 39 条）；否则 `E0327` |
| `heap U` | ❌ `E0327` | 需要析构（第九轮） |
| `String` | ❌ `E0327` | 需要析构（RC 母串）；文本用 `arena str`（§6.5）或指向源缓冲区的 `str` 视图 |
| `arena str` | ✅ | 24B arena 字符串，无析构（第十轮第 43 条，§6.5） |
| `arena []U` / `arena(mut) []U` | ✅ `U` 须 `ArenaStorable` | 24B arena 动态切片，无析构，取代冻结 `Vec`（`P-07 §3.3`，2026-11-22 合入，§6.6） |
| `Vec<U>` | ❌ `E0327` | 2026-11-22 `P-07 §3.3.3` 裁撤冻结 `Vec`：`Vec<U>` 统一按 `NeedsDrop` 拒收，动态列表改用 `arena []U` / `arena(mut) []U` |
| `arena U`（同域或他域） | ✅ | 胖指针值存储；失效由解引用校验兜底（跨域先序律静态禁令已废止，§0.3） |
| 视图（`str` / `[]T`） | ❌ `E0327`（`literal` 除外） | 2026-10-28 改（M-K1-12；core/00 A12）：`ArenaStorable ⟹ ¬IsView`。arena 对象不逐个析构，承载视图会使视图的寿命脱离 `Origin` 约束；文本用 `arena str`、动态序列用 `arena []T` |
| `gc U` | ❌ `E0327` | arena 与 gc 解耦（第九轮第 41 条） |
| 弱柄 `handle T` | ✅ | `TrivialCopy`、无析构，域销毁不触及句柄表（附录第 2 条关闭） |
| 主柄 `handle(own) T` | ❌ `E0327` | `UniqueMove ∧ NeedsDrop`（P-20 `P20-R7`）：arena 整块释放不逐个析构，主柄放进 arena 会使句柄表中的对象泄漏；主柄留在外部容器或栈帧管理寿命，arena 节点只存弱柄 |
| `borrow T` / `shared(m) T` | ❌ `E0327` | 需要析构（解锁 / RC） |

**`ArenaStorable(T)` 的判定**按结构归纳（`P-07 §3.3.3` 2026-11-22 修订，裁撤 `Vec<U>` 并加入 `arena []U` / `arena(mut) []U` 后恒有 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`）：标量、`literal`、`arena U`、`arena(mut) U`、`arena str`、`arena []U`、`arena(mut) []U`（`U` 须 `ArenaStorable`）、弱柄 `handle U`、`gc(weak) U` 为基例；`Vec<U>`、主柄 `handle(own) U`、视图（`literal` 除外）、`raw U`（阶段 4）不在基例中；struct / enum / 元组 / 定长数组 / `T?` / `T ! E` / `Range<T>` / `RangeInclusive<T>` / `SlotPut<T>` 当且仅当全部成员满足；其余类型构造与自定义 `drop` 的类型不满足。检查点：`new arena(a) T` 的 `T`、`arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` 中的 `T`（`arena str` 与 `arena []T` / `arena(mut) []T` 本身是检查点例外，不因内层是 `str`/`[]T` 报 `E0327`）；源码写出的具体类型（含 `BumpArena` 泛型方法的具体实参）维持报 `E0327`，泛型形参经 `ArenaStorable` 自动标记约束在定义处检查（`P-33 §9`，2026-11-23 拍板，`S2.3-1a` 落地），缺约束与泛型实参违例报 `E0515`。

### 6.3 视图元素容器承载（core/03 §1.3 联动不变）

`arena T` 离开 `IsView` 家族**不影响**视图元素容器的回归路径：core/03 §1.3 的“元素为视图 → 容器整体传染为视图 + Origin 并集传播”规则照常适用。arena 不承载可增长容器的缓冲区（原第八轮冻结 `Vec` 已随 `P-07 §3.3.3` 裁撤，`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`，§6.2/§8.2；arena 内动态列表改用 `arena []T` / `arena(mut) []T`，§6.6）；`Vec<str>` 等视图元素容器在堆上分配。`new stack` 切片的补充场景见 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。

### 6.4 范畴事实（不变）

`arena T` 无 `own` 形态（`TrivialCopy` 值，`own` 无意义）；跨域迁移须显式构造（新分配 + 逐字段拷贝，API 归 [`./06_domain_boundary.md`](./06_domain_boundary.md)）。

### 6.5 `arena str`：arena 字符串（第十轮；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）

```jenny
struct Ident {
    name: arena str              // 24B {idx, gen, ptr, len}
    line: i64
}

fn intern_ident(a: BumpArena, raw: str) -> arena str {
    val s: arena str = a.alloc_str(raw)               // 字节复制进 arena 一次
    return s[0..raw.len()]                            // 子串：同域、零拷贝、O(1)
}
```

| 性质 | 规则 |
| :--- | :--- |
| 表示 | 24B `{ idx: u32, gen: u32, ptr, len }`（32 位 16B），一切存储语境相同 |
| 类型谓词 | `TrivialCopy`、`ArenaStorable`、`¬IsView`、`!Send`（同 `arena T`） |
| 创建 | `a.alloc_str(s)`（`BumpArena.alloc_str(self, s: str) -> arena str`），`s` 为 `str`（字面量或 `String` 自动借用为 `str`），复制字节；空串不分配。`new arena(a) str { ... }` 仍按 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 禁止 |
| 子串 | `s[i..j]` → 同域 `arena str`，零拷贝、O(1)，只用 `len` 不访问字节，无需检查；越界为 `INDEX_OUT_OF_BOUNDS`（同 `str`，core/01 §2） |
| 读取 | 写 `s.get()?`（失效得 `ArenaError.Invalid`；或满足直接访问条件时写 `*s`），得到的 `str` 视图按 §4.2 持读者计数 `KR`；隐式脱壳报 `E0216` |
| 可写性 | 只读；`arena(mut) str` 报 `E0323` |
| 相等 / 哈希 | **按 C15 规范化胖指针身份比较**（`P-07 §3.3.2`，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）：比较 `{ idx, gen, ptr, len }`，不读块内存；满足 `Eq`、禁 `Hash`/`Ord`；与 `str`/字面量混写 `==`/`!=` 报 `E0345`；按内容比较写 `p.get()? == t.get()?` / `*p == *t` |
| 逃逸 | 同 `arena T`（§4.7） |

### 6.6 `arena []T` 与 `arena(mut) []T`：arena 动态切片（`P-07 §3.3.2`，2026-11-22 合入；`P-35`，2026-11-24 拍板，`S2.3-1b` 移除品牌）

取代原冻结 `Vec`（§8.2），物理表示与 `arena str` 同构（24B `{ idx, gen, ptr, len }`，32 位 16B，§1.2）：

| 性质 | 规则 |
| :--- | :--- |
| 类型谓词 | `TrivialCopy`、`ArenaStorable`、`¬IsView`、`DomainBound`、`¬Send`、`¬Sync`；元素 `T` 须 `ArenaStorable`（`E0327`） |
| 创建（只读） | `a.alloc_slice(src: []T)` → `arena []T`，按位复制；空切片不分配块内存但保留 `{ idx: a.idx, gen: a.gen }`，结果非空 |
| 创建（可写） | `a.alloc_slice_fill(n: isize, fill: T)`（`requires n >= 0`；`n < 0` 或超单次上限/溢出触发统一可恢复级故障 **`BAD_LENGTH`**，始终检查，2026-11-26 `G-37`）、`a.empty_slice()`（元素类型 `T` 由绑定标注或字段类型给出，消除递归节点构造循环依赖）、`a.alloc_slice_mut(src: []T)` → `arena(mut) []T`；`new arena(a) []T { ... }` 报 `E0315` |
| 空值 / 子切片 / 长度 | 本身内建可空（`arena? []T` / `arena(mut)? []T` 报 `E0331`）；`s[i..j]` 零拷贝同域同可变性子切片（越界 `INDEX_OUT_OF_BOUNDS`）；`s.len()` 只读胖指针，空值得 `0` |
| 元素读写与 `s.at(i)` | 直接对 `arena []T` / `arena(mut) []T` 执行 `s[i]`、`for x in s`、`s[i] = v`、`s[i].f = v` 及单元素 `mut` 借用均属 §4.1 第 ④ 类直接访问，须在合法 `@safe("非空理由")` 覆盖下（否则报 `E0329`，无前端 L0 免检；`P-35` Q3 / Q8）：`s[i]` 校验并反向查 `active_slice_muts` 后按位复制元素，`for x in s` 反向查 `active_muts`/`active_slice_muts` 后登记 `active_slice_reads` 并持 `KR`、每趟按位复制元素，`s[i] = v` / `s[i].f = v` 过 `&s.ptr[i]` 四表写检查点（冲突报 `RUNTIME_BORROW_VIOLATION`），单元素 `mut self`/`mut` 实参/`mut` 捕获校验四表后入 `active_muts`；经 `val m: mut []T = s.get_mut()?` 得到的一等独占切片 `m` 上执行 `m[i] = v`、`m[i].f = v`、`m.swap`、`m.slice_mut`、`m.split_at_mut` 及传给 `mut []T` 形参均走默认轨且**免逐元素检查点**；`s.at(i: isize)` 校验 `0 <= i < s.len()`（越界 `INDEX_OUT_OF_BOUNDS`）返回指向第 `i` 个元素的单对象胖指针 `arena(mut) T` / `arena T` |
| 一等 `mut []T` 与 `active_slice_muts`（`P-38` Q13） | `s.get_mut()?` 正向检查四表无字节区间重叠并整段登记 `(s.ptr, s.len * sizeof(T))` 入 `active_slice_muts` + `KR`，产出 `mut []T`（`Origin = {arena_local:m@seq}`，仅排除在普通绑定锁外、照常参与 `E0203`/`E0207` 块寿命与 `E0328` 函数逃逸判定）；原整段 `E0325` 禁令退役（`E0325` 仅保留平凡 arena 对象内联数组取视图）；全部 §4.2 既有读写与 `@safe` 入口按字节区间反向求交 `active_slice_muts`（默认轨返 `ArenaError.Borrowed`、`get_opt()` 返 `null`、`@safe` 报 `RUNTIME_BORROW_VIOLATION`） |
| 窄化警告与全语言约束 | `arena []T` 经 `s.get()?` / `*s` 借出 `[]T` 持 `KR` 且**零警告**；`arena(mut) []T` 隐式窄化为 `arena []T` 或借出只读 `[]T` 发默认警告 **`W0306_ARENA_MUT_SLICE_NARROWING`**（可用语句级/函数级 `@safe("...")` 消除）。配套两项全语言实现约束：① 原生/C99 后端不得对只读 `[]T` 形参标 `restrict`/`noalias`；② 切片下标路径 `v[i]` / `v[i].field` 永不开放可空窄化（`E0345`） |
| 相等 / 哈希 / 逃逸 | 与 `arena str` 同：按 C15 规范化胖指针身份比较（`next/01 §1.2`），按内容比较写 `p.get()? == t.get()?` / `*p == *t`；逃逸按 §4.7 |

```jenny
struct AstNode {
    kind: i64
    inferred: i64
    text: arena str
    parent: arena(mut) AstNode
    children: arena(mut) []AstNode
}

fn make_group(a: BumpArena, src: str, count: isize) -> arena(mut) AstNode {
    val leaf: AstNode = AstNode {
        kind: 1,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.empty_slice()
    }
    return new arena(a) AstNode {
        kind: 2,
        inferred: 0,
        text: a.alloc_str(src),
        parent: null,
        children: a.alloc_slice_fill(count, leaf)
    }
}

fn set_parents(a: BumpArena, p: arena(mut) AstNode) -> void ! ArenaError {
    val node: AstNode = p.get()?
    val kids: arena(mut) []AstNode = node.children
    var i: isize = 0
    while i < kids.len() {
        val child: arena(mut) AstNode = kids.at(i)
        child.get_mut()?.parent = p
        child.get_mut()?.inferred = node.kind
        set_parents(a, child)?
        i = i + 1
    }
}
```

语句级 `@safe` 消除 `W0306` 正例：

```jenny
fn demo_stmt_safe_ok(a: BumpArena, levels: isize) -> void {
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
    @safe("填充已完成，此后没有 arena(mut) 副本写入")
    val ro: arena []i32 = curve
}
```

未贴 `@safe` 的窄化告警反例（`W0306`）：

```jenny expect=W0306
fn demo_stmt_safe_warn(a: BumpArena, levels: isize) -> void {
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
    val other: arena []i32 = curve
}
```

---

## 7. 线程亲和：域私有 `!Send`（L0，六轮不变）

> **本节验证状态**：誊写自 core/00 §7.1；纤程迁移与 `WorkStealing` 于第七轮第 29/32 条关闭。

- **落锤条款（core/00 §7.1）**：托管堆域、`handle(own) T` / `handle T` 句柄表、**Arena 均 `!Send`**——计数非原子、表绑定执行载体；`arena T` 胖指针（`(idx, gen)` 指向本载体的 arena 表）、`BumpArena` 句柄一律不得跨线程；判定见 [next/02 §5.1](./02_concurrency_and_fiber.md) 判定表第 3 行（`¬Send ∧ ¬Sync`，2026-10-25）；
- **非原子性依据（第三轮后加强）**：表项读者计数 `borrow` 为普通非原子指令（§3.2、§4.2），与托管 `rc` 同款前提——跨线程发送即踩穿线程私有不变量；
- **跨 `.await` 与纤程迁移**（第七轮第 29/32 条；2026-11-22 `P-07 §3.3.6 S3` 补明）：`StrandSerial` 迁移时整个堆域（含本载体活跃 Arena 链表与不变的 `domain_id`）随行，挂起帧中的胖指针与 `BumpArena` 仍有效；单串行载体 `async fn` 中跨 `.await` 持有的 Arena `mut` 借用（如局部 `val g = p.get_mut()?` 或异步 `mut` 实参），其隐式守卫驻留异步帧字段，挂起期间 `obj` 持续留在首块头部活跃 `mut` 集合并持 `KR`，完成/取消/展开时按条目值移除；
- **`P-21 丙`（阶段 3 `S3.x` 预留前置条件）**：S2 规范层保持 `BumpArena` 与 `arena` 族 `Send = false`；未来 `S3.x` 放开跨线程移交时，发送端除 `borrow == 0` 外，所属 Arena 活跃 `mut` 集合亦须为空（`mut_count == 0`）；
- **`WorkStealing`**：不拦截任务内创建 arena。任务推导集不含 `AllocGC`、`gc T` 为 `!Send`，任务内 arena 不可能含 `gc` 内容；`BumpArena` / `arena T` 跨 `.await` 使任务帧 `!Send` 而被投递入口拒绝，任务结果要求 `Send` 也带不出 `arena T`——任务内 arena 只在一次连续执行内创建、使用、销毁，使用该 worker 的 arena 表（§3.2）。

---

## 8. 与托管堆的关系与容器冻结（L0）

> **本节验证状态**：第九轮第 41 条：arena 内无 `gc` 内容，原 §8.1 追踪链与 §8.3 `in_finalizer` 守卫删除；§8.2 容器冻结按第九轮限定元素类型。

### 8.1 arena 与 gc 解耦（第九轮第 41 条）

arena 对象不含 `gc` 内容（§6.2），不登记追踪节点、不内嵌复合根，域销毁不与 GC 交互；arena 不是 next/03 §3.2 的复合根宿主。反方向不变：`gc` 对象字段可持 `arena T`，不进 `trace_fn`（§6.1）。原 `gc_trace_head` 追踪链、跨堆环 `MarkStack` 穿透条款随之删除。

### 8.2 ~~容器冻结~~（2026-11-22 `P-07 §3.3.3` 废止）

原第八轮第 37 条的冻结 `Vec` 机制已废止：`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`，动态列表全面改由 `arena []T` / `arena(mut) []T`（§6.6）承担。

### 8.3 `in_finalizer` 守卫

第九轮第 40 条删除：域销毁不运行用户代码。

---

## 9. 防线汇总：运行期轨 + 静态轨（L0）

> **本节验证状态**：第三轮重排为运行期轨（主）与静态轨（优化 + 誊写保留条款）；第四轮补完静态轨的标注通道。

### 9.1 运行期轨（正确性承接，L0 安全兜底不可旁路；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）

| 机制 | 内容 | 诊断纪律 |
| :--- | :--- | :--- |
| 访问检查 | `get()` / `get_opt()` / `get_mut()` / `set()` 比较空值、全局表项 `owner_domain` 与代际号，失败返回 `ArenaError.Invalid`（`get_opt()` 返回 `null`）；无 `@safe` 直接访问一律报 `E0329`；`@safe` 放行的直访保留完整运行期校验，失配触发可恢复级故障 **`ARENA_STALE_ACCESS`**（`FaultCode.ArenaStaleAccess`，MVP 终止进程） | 继承 next/05：逻辑点位、arena 身份 `(idx, gen)`、不用裸地址；默认轨走错误通道零隐式故障；直访故障事件携带对应 `@safe` 申明位置与理由 |
| 域级读者计数与活跃读写侧表 | 派生借用、四类只读借用入口与活跃 `mut` 借用存活期间持 `KR`（销毁时不为 0 则延迟释放块）；首块头部维护 `active_muts` 与 `active_reads`/`active_slice_reads` 侧表，默认轨（`get()`/`get_mut()`/`set()`）冲突返回 **`ArenaError.Borrowed`**（`get_opt()` 返回 `null`），`@safe` 直访冲突先于访问报可恢复故障 **`RUNTIME_BORROW_VIOLATION`**（`P-07 §3.3.1`；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地） | 同上；计数为 0 快路径零侧表查找 |
| 写入限定与切片协议 | 全体对象均平凡可写；`arena(mut) str` 报 `E0323`，经只读写入报 `E0324`，平凡 arena 对象内联数组取视图报 `E0325`（原整段可写切片 `mut` 外发禁令已随 `P-38` 退役，由一等 `mut []T` + `active_slice_muts` 承载）；可写切片窄化/借视图（含 `*s`/`for x in s`）报 `W0306`（`@safe` 消警）；`BumpArena.new` 与 `alloc_slice_fill` 非法长度报 `BAD_LENGTH`（`P-07 §3.3`；2026-11-26 `G-37`） | 编译期 + 运行期 |
| 全局表项留存 | 全局分段 `ArenaTable`（`P-21 乙`），gen 饱和即永久退役；失效检测永不读已释放内存 | 结构性质（§3.2） |

### 9.2 静态轨（纯优化通道 + 保留条款；`P-35`，2026-11-24 拍板，`S2.3-1d` 落地）

| 规则 | 地位 | 出处 |
| :--- | :--- | :--- |
| 两类后端检查消除前提 | **纯优化，正确性零承担**（前端已取消 L0 免检，Q3）：① 代际/空值校验消除须前导校验支配且区间内无 kill 点/调用；② 借用侧表登记项消除须额外证明区间内无任何可能别名写检查点（`cx03` 约束）；后端消除无误性已由 `E41`（`arena_elide_diff.ts`）覆验，消除率属 L2 目标值（待实测） | §4.3–§4.5、`P-35` R2 / Q3 |
| `ArenaStorable` 与 `E0327` | arena 对象不需要析构、不含 `gc` 内容；原 `E0213` arena 投影随之删除 | 第九轮第 39–41 条（§6.2） |
| 域私有 `!Send`（`E0704` 同族） | 保留：`arena T`、`BumpArena` 禁跨线程 | core/00 §7.1 + 第三轮第 14 条 |
| 视图公理（`E0203`/`E0207`/`E0202`） | 对视图本身不变；**不适用于 `arena T`**（非视图）；从 arena 对象派生的视图照常受约束，另持域级计数（§4.2） | core/03 §3；第三轮第 13 条；第七轮第 27 条 |
| R4 局部必死域拒绝 `E0322` | `W0204` 已退役；局部 `val`/`var` `BumpArena` 全程未 `own` 移出时产物逃逸报 `E0322`（`@safe` 不可豁免） | §4.7、`P-35` R4 / Q5 |

---

## 附录：拍板与存续条目清单（2026-10-26 复审：B 表仅余第 3 条阶段 4 指针、第 5 与 22 条实测档）

> 全部条目指回 [`mvp/specs/core/00_memory_model.md`](../core/00_memory_model.md) 附录 B **第 3 条**。**2026-10-25 第七轮**：阶段 3 条目全部收口（§0.1 第 27–33 条）；第 1 条随第九轮关闭；第 3 条归 next/06（阶段 4）；第 5 条为实测项；第 11 条随第八轮关闭。

### A. 已由 2026-10-23/24 四轮/五轮/六轮裁定解决（历史归档）

| 旧条目 | 解决方式 |
| :--- | :--- |
| **头号对抗场景：引用可拷贝时 `mut` 借用词法互斥判定边界**（第二轮登记） | **第三轮第 12 条解决**：词法互斥失效由运行期域级借用计数接管（§4.2）；静态互斥仅存于检查消除优化（§4.3–§4.5） |
| 第二轮第 8 条"`arena T` 归 `IsView` 家族" | 第三轮第 8 条 supersede：16B 胖指针，离开视图家族（§0.1） |
| 先序律 / `E0209_ARENA_PTR_ESCAPE` / `E0202_ARENA_INVALIDATION` 的立法必要性 | 第三轮：静态禁令整体废止，运行期校验接管（§0.3）；消解 |
| `arena(a)` 签名溯源标注形态（第二轮议题） | 第三轮后 `arena T` 是值非视图，无需溯源标注（§4.7）；**第四轮其语法候选与 `from` 标注家族合流**（§4.6） |
| 自引用 struct 的 `IsView` 传染误杀 / Origin 根坍缩冻结过度 | 第三轮动因本身：胖指针路径下整类消失（§5） |
| core/00 §4.1 矩阵"视图 ❌"格与同域豁免的表述边界 | 第三轮第 13 条：豁免动机消失，对端标注为文书工作（主线） |
| 旧稿：反向持有关系（`gc T` 字段/错误载荷持 arena 引用） | 第三轮后 `gc T` 字段 ✅ + 运行期校验（§6.1，附录 B 第 7 条已关闭）；错误载荷第七轮第 33 条改为 ❌（`E0217`） |
| 旧稿：local 轨双轨、`E0209_LOCAL_ARENA_ESCAPE` 立法 | 第二轮第 6 条：随概念蒸发消解；机制在 07 卷 |
| reset 失效区间流分析负担（附录 D.8 对抗场景 2） | **第五轮第 18 条解决**：`reset()` 移除，失效触发只剩值析构/重绑定（kill-on-assign 普通流分析）；品牌同源性 + 非空拥有字段同寿 = Document 模式完整静态证明（§4.5、附录 D.4；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止品牌同源性静态证明部分**，见 §0.1 第十三轮） |
| 标注语法统一定形（原 B 第 13 条） | **第六轮第 20/23 条解决**：处置 = **家族分工而非语法合并**——arena 场景 = 品牌参数（token 式 `BumpArena<'a>`，候选 C 拍板）；视图场景 = `from`（core/03 §3.3 deferred 维持）；L2 字段锚定写法废止（§4.4/§4.6；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止 arena 品牌参数部分**，视图 `from` 独立维持 deferred，见 §0.1 第十三轮） |
| 品牌参数提案整体拍板（原 B 第 17 条） | **2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止**（见 §0.1 第十三轮第 49 条）。历史：**第六轮第 20 条解决**：**采纳**——token 式类型染色（候选 C，附录 D.10）；struct 体品牌作用域由 `BumpArena<'a>` 字段隐式张开；元数据义务入裁定（品牌进泛型单态化元数据与 `.jni` 分离编译元数据含 `jni_abi_hash`，dry-run F-07） |
| 品牌语法形态（原 B 第 18 条） | **2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止**（`<'a>` 受控例外取消，见 §0.1 第十三轮第 49 条）。历史：**第六轮第 20 条解决**：候选 C `BumpArena<'a>` 拍板；`<'a>` 为**品牌染色位**（纯名义、无型变、无 outlives）——v2.0 铁律受控例外（仅限品牌染色位）；struct 级 `<'a>` 形态维持否决 |
| 生成性（generativity）铸造规则（原 B 第 19 条） | **2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止**（见 §0.1 第十三轮第 49 条）。历史：**第六轮第 21 条解决**：品牌身份 = 每求值新鲜名义常量（铸造点位 × 实例版本/SSA 到达定义）；词法绑定名降级为诊断显示名；签名品牌参数每次调用新鲜实例化；CFG 汇合/回边保守判不等。dry-run F-01 证伪的"词法铸造"措辞正式废止（附录 D.4 第 2 条） |
| 品牌瘦指针存储优化（原 B 第 22 条） | **2026-10-30 M-S2 废止**（全语境 16B）；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止品牌体系**（见 §0.1 第十三轮）。历史：**第六轮第 26 条解决**：**采纳**——品牌字段 8B 存储、加载展宽；第三轮第 11 条修订为"边界 ABI 恒 16B；字段存储语境品牌类 8B"（表示 = （类型 × 存储语境） 二元函数，F-08 措辞修复，附录 D.9） |
| 展宽/收窄点完备枚举（原 B 第 23 条） | **2026-10-30 M-S2 关闭**：表示不再随存储语境变化，无展宽 / 收窄点可枚举，`F-06` 与 `to_fat()` 删除；品牌擦除位恒等，收窄只剩 `narrow_to()`（§4.1）；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 进一步废止**：品牌系统与 `narrow_to()` 均已移除（见 §0.1 第十三轮）。历史：**第六轮第 26 条解决**：瘦元素容器禁离品牌宿主（类型级规则）+ `to_fat()` O(n) 逃生舱（F-06）；"展宽零成本"降格为标量级承诺；收窄 panic 入诊断纪律、与 debug id 联动（F-09）；胖瘦相等/哈希一致（F-10）；规则入附录 D.9 |

### B. 历史议题与 L2 实测档清单（同步条款已全部关闭，编号稳定不重排）

| # | 位置 | 议题与收口状态 |
| :---: | :--- | :--- |
| 1 | §8.1 | **已关闭**（第九轮第 41 条：arena 内无 `gc` 内容，天然成立）。原文：逐对象计数豁免的完备性论证：域销毁跳过逐元素 `HEAP_UNIQUE` 级联的完备性——"摘根后域内 `gc U` 槽位不再被任何存活路径读取"（含 `gc(weak) U` 升级窗口），指向 core/00 附录 B 第 3 条 |
| 2 | §6.2 | **已关闭**（第七轮第 32 条，§6.2）。原文：**与 `handle T` 借用计数通道的交互**：`handle T` 字段入域时域销毁与未决借用的处置；arena 域级计数与 `handle T` 池计数双通道并存时的嵌套使用纪律，指向 core/00 附录 B 第 3/8 条 |
| 3 | §6.4 | **跨域迁移 API 形态**（存续）：归 [`./06_domain_boundary.md`](./06_domain_boundary.md)，指向 core/00 附录 B 第 1/3 条 |
| 4 | §1.3 | ~~**分配 API 表面形态**~~ **已关闭（2026-10-24 `new` 提案拍板，2026-10-25 S4 落地）**：`new arena(mut a) T { ... }`；原候选 `arena.alloc(T{...})` 方法形态废止（溯源标注子项此前已消解）；2026-10-28 M-F2-01 改为 `new arena(a) T { ... }` |
| 5 | §4.3–§4.5 | **检查消除实测与门禁（L2 实测档）**：(a) **消除率门禁指标**——`seed_10`/真实代码基线的后端自动消除率属 L2 目标值（待实测）；(b) **无误消除覆验**——前端品牌标注体系已随 `P-35` 移除，两类后端消除前提（§4.5、§9.2）的无误性已由 `E41`（`arena_elide_diff.ts`）对拍覆验，指向 core/00 附录 B 第 3 条 |
| 6 | §4.2 | **已关闭**（第七轮第 27/32 条；第八轮第 36 条起只剩读者计数，粒度问题消失）。原文：**借用计数粒度**（第三轮新增）：域级（建议起步）vs 逐对象侧表；粗粒度误伤率（无关对象读写互相排斥）的 dry-run 评估，指向 core/00 附录 B 第 3 条 |
| 7 | §6.1 | **已关闭**（第七轮第 32 条：不进 `trace_fn`，§6.1）。原文：**`arena T` 存入 `gc U` 托管对象字段的评审点**（第三轮新增）：`arena T` 字段是否进 `trace_fn`（预判不进——`ctrl`/`obj` 均非托管指针）；域销毁早于 GC 对象死亡时失效窗口的语义与 dry-run 场景，指向 core/00 附录 B 第 3 条 |
| 8 | §3.2 | **已关闭**（第七轮第 28 条：取消控制块，只留可复用 8B 表项，§3.2）。原文：**控制块回收时机边界**（第三轮新增）：域/进程拆解的精确时点；长驻进程（反复创建销毁 arena 的服务）控制块残留上界与是否需代际复用表，指向 core/00 附录 B 第 3 条 |
| 9 | §3.1 | **语义部分已关闭**（第七轮第 32 条，§3.4：首块容量 + 可增长、OOM 为致命级 `OUT_OF_MEMORY`）；增长策略入实测档。原文：**`BumpArena` 底层块管理细节**：块链表增长策略、固定容量 vs 可增长、OOM 处置，指向 core/00 附录 B 第 3 条 |
| 10 | §7 | **已关闭**（第七轮第 29/32 条，§7）。原文：**跨 `.await` 纤程迁移处置**：胖指针/`mut arena` 借用与 `E0706` 族条款覆盖关系，指向 core/00 附录 B 第 3 条 |
| 11 | §8.2 | **已关闭**（第八轮第 37 条：扩容 / Spill 协议删除）。原文：**Spill 触发判定精确形态**：尾端判定误 Spill 率与 `is_spilled` 粘性，待原型实测，指向 core/00 附录 B 第 3 条 |
| 12 | 页首 / §0.1 第 7 条 | ~~**记号更名 `arena T` 批量拍板追认**~~ **已关闭（2026-10-24）**：随命名提案整体拍板追认，指向 [`../../../plan/naming_unification_proposal.md`](../../../plan/backlog/naming_unification_proposal.md) |
| 14 | §4.3 | **已关闭**（第七轮第 32 条：`E0321_BRAND_MISMATCH`，§4.6；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 退役 `E0321`**，见 §0.1 第十三轮）。原文：**虚假标注诊断码**（第四轮新增）：定义处/构造点校验失败的 `E` 编号与 fix_recipe 形态（引导删除标注或修正从属关系），指向 core/00 附录 B 第 3 条 |
| 15 | §4.4 | **已关闭**（第七轮第 32 条，§4.6；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止品牌标注传播部分**，见 §0.1 第十三轮）。原文：**泛型/`dyn` 边界处标注传播规则**（第四轮新增）：泛型实例化与 `dyn` 虚调用边界的 `from`/品牌标注是否/如何穿透；不可穿透处的回退语义（留运行期检查，不报警），指向 core/00 附录 B 第 3 条 |
| 16 | §4.6 | **已关闭**（第七轮第 28 条：`(idx, gen)`；**2026-11-24 第十三轮 `P-35` `S2.3-1b` 废止收窄联动**，`(idx, gen)` 诊断身份保留，见 §0.1 第十三轮）。原文：**诊断 debug id**（第四轮登记）：控制块 debug id 的生成与确定性编码（禁止裸地址前提下的 arena 逻辑身份）；收窄 panic 联动（第六轮第 26 条 F-09），指向 core/00 附录 B 第 3 条 |
| 20 | 附录 D.1 / D.7 | **已关闭**（第七轮第 32 条；第八轮第 37 条；**2026-11-22 `P-07 §3.3.3` 裁撤冻结 `Vec`**，动态列表改由 §6.6 `arena []T` / `arena(mut) []T` 承担）。原文：**arena 分配容器语义** |
| 21 | §2 / 附录 D | **已关闭**（第七轮第 32 条：不加 API，块复用由实现透明完成）。原文：**底层块复用逃逸舱 `recycle` 候选**（第五轮登记）：`fn recycle(own self) -> BumpArena` 消费旧域返回新域、内部复用底层块；原提案涉及 API 形态与内部复用策略（已关闭），指向 core/00 附录 B 第 3 条 |
| 22 | §6.5 / §6.6 | **已关闭（2026-11-22 `P-07 §3.3` 合入 §6.6）**：`arena []T` 与 `arena(mut) []T` 正式取代冻结 `Vec`，AST 节点复制成本为 L2 目标值（待实测） |

### C. 迁至 07 卷的历史议题（本卷留指针，不变）

| 条目 | 去向 |
| :--- | :--- |
| 帧容量预算数值 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 2 条 |
| `NeedsDrop` 元素帧出口逆序逐元素析构织入义务 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 4 条 |
| `new stack` 错误通道 / 跨 `.await` 论证（定名已关闭） | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 1/3/5 条 |

### D. ~~品牌参数（brand parameter）提案~~（2026-10-23 第五轮提案、2026-10-24 第六轮拍板；**已随 `P-35` 2026-11-24 拍板、`S2.3-1b` 整体废止，仅作历史档案**）

> **地位**：**已废止**（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除全部品牌语法、类型、6 个品牌码与 `narrow_to()`，见 §0.1 第十三轮第 49–51 条）。本附录仅保留为历史设计理据档案，不是现行规范，所有示例已改为 `text` 围栏块。
> **第七轮注记（2026-10-25）**：本附录中的 `ctrl`（控制块指针）在第 28 条后读作域定位 `(idx, gen)`；“控制块地址稳定”读作“首块头部地址稳定、表项不随句柄移动”。瘦指针加载时从宿主 `BumpArena` 补全 `(idx, gen)`，结论不变。
> **提案动机**（用户）：给带 arena 字段的 struct 添加一个标注，使编译器能静态推导出 struct 内 fields 的 arena 同源性——同 Rust 的接口染色思路。

#### D.1 提案形态（用户示例，经类型修正；历史档案）

```text
// 候选语法 A：brand 关键字轨（未取——第六轮第 20 条拍板候选 C，见 D.5/D.10；本示例为史证形态，现行形态见 §4.4）
struct Node brand 'a {
    name: String
    parent: arena('a) Node
    childs: arena('a) Vec<arena('a) Node>   // 容器缓冲区归属：已由 §8.2 容器冻结规定（附录 B 第 20 条）
}

struct Document brand 'a {
    arena: BumpArena brand 'a
    root: arena('a) Node

    fn find(self, name: str) -> arena('a) Node ! StrError {
        for node in self.root.childs {
            if node.name == name {
                return node                 // 返回 arena('a) Node——品牌随类型自动传播给调用方
            }
        }
        raise StrError.NotFound             // 修正：原示例缺未命中路径
    }
}
```

**对用户原示例的三处类型修正**：① 返回类型 `Node<'a>` → `arena('a) Node`——迭代产物是 arena 指针而非值，`Node` 含 `String` 非 Copy 不能按值返回；② `name` 参数补类型标注 `str`（显式参数类型铁律）；③ 补未命中路径。

#### D.2 本质定位

Rust 社区 generativity branding（GhostCell 模式）的**窄化版**——品牌参数语义远窄于 Rust `'a`：纯名义相等，**无型变、无 outlives、无子类型**。本质是 §4.4 L2 字段锚定的**类型级提升**：把逐字段的构造点流分析校验，提升为类型层面的名义匹配。

#### D.3 收益（相对 L1/L2）

1. **标注密度 O(字段数) → O(1)**：一个品牌参数覆盖 struct 全部字段与所有方法签名；
2. **分离编译闭合**：品牌住在类型里，跨模块签名自带从属信息，调用方零推导（`-> arena('a) Node` 即完整契约）；
3. **校验退化为名义匹配**：同源性检查从"构造点流分析证明 `root.ctrl == self.arena.ctrl`"退化为品牌变量相等判断，编译器实现大幅简化；
4. **返回值从属自动传播**：L1 `from` 要逐函数手写的事，品牌随类型自动完成。

#### D.4 边界声明（诚实点）

1. **品牌证同源性（ctrl 身份）+ 非空拥有字段同寿闭合存活证明（第五轮第 18/19 条联动）**：`reset()` 已移除（第五轮第 18 条）——`doc.arena.reset()` 式中途失效路径不复存在；对"非空拥有字段"主导模式（`Document.arena`），宿主活 = arena 活（字段不可置空、不可单独销毁，第五轮第 19 条裁定），该宿主品牌下全部 `arena('a)` 字段/派生指针的存活证明自动获得（宿主存活即免校验，§4.5）——品牌提案由此从"只证同源性"升级为"同源性 + 存活完整静态证明"，D.4 原短板对 Document 模式闭合。**注：品牌联动部分原为推论，已由第六轮第 20 条拍板转正；同寿事实本身（非空拥有字段与宿主同寿）是第五轮第 19 条裁定。** 仍存的流分析负担 = 重绑定/字段覆写 kill 点追踪（kill-on-assign 普通流分析，无 reset 中途失效特例）：kill 点后旧域即时失效，残存胖指针由表项代际号兜底（第十一轮起 `get()` 得 `Invalid`，§4.1）。运行期校验兜底不变；**虚假品牌 = 编译错误**，verified-not-trusted 原则（§4.3 子原则 1）原样适用；
2. **生成性（generativity）是健全性前提**：每个 `BumpArena` 实例必须铸造**全新品牌**，禁止两个 arena 共享品牌——否则 `a1` 销毁/重绑定污染品牌下 a2 的对象，消除即沦为 UB 通道。~~候选铸造规则 = 词法铸造（品牌名 = `val arena = BumpArena.new()` 的绑定名）~~——**已被 dry-run F-01 证伪**（同名绑定多次求值产生同名不同实例品牌，名义相等放行跨实例互换 → UB 无兜底；[`../tests/04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md) §2.5）：**已由第六轮第 21 条替换落地**——品牌身份 = **每求值新鲜名义常量**（铸造点位 × 实例版本/SSA 到达定义），词法绑定名降级为诊断显示名，签名品牌参数按每次调用新鲜实例化（全称量化语义），CFG 汇合/循环回边保守判不等。

#### D.5 语法候选（原议题第 18 条，**第六轮第 20 条拍板候选 C，已随第十三轮 `P-35` 废止**）

| 候选 | 形态 | 评估 |
| :--- | :--- | :--- |
| **A：brand 关键字轨** | `struct Node brand 'a { ... }` | 与命名提案 P1 关键字轨同向；语义自明 |
| **B：from 家族并入** | `struct Node from 'a { ... }` | **额外收益**（未取）：品牌参数成为 `from` 的语义底座（`from x` = 匿名品牌绑定到 x），§4.6"标注家族统一"问题直接消解——候选 C 拍板后处置改为家族分工（§4.6） |
| **C：token 式类型染色（✅ 第六轮第 20 条拍板，D.10）** | `val arena = BumpArena<'a>.new()`；struct 内 `arena: BumpArena<'a>` 字段隐式张开品牌作用域 | 品牌挂在 arena **类型**上（GhostCell token 式）：局部变量/参数/多 struct 共享均可染色；F-03 参数品牌声明自然闭合（第 23 条）；`<'a>` 铁律张力已由第 20 条裁定——**品牌染色位受控例外** |
| ~~`<'a>` struct 形态~~ | `struct Node<'a>` | **已否（第六轮第 20 条重申维持否决）**：v2.0 铁律明禁 struct 级 `<'a>`；与泛型 `<T>` 视觉混淆；诱发"这是 Rust 生命周期"的错误心智暗示（语义窄得多）。注：候选 C 的 `BumpArena<'a>` 是品牌染色位不是 struct 生命周期参数——受控例外已开（仅限品牌染色位，第 20 条） |

#### D.6 与 L1/L2 的关系（第六轮已采纳，落地完毕）

- **吸收 L2**：L2 字段锚定退化为品牌参数的单字段无参特例，`arena(self.arena) Node` 写法废止（§4.4）；
- **取代 arena 场景的 L1**：`-> arena('a) Node` 内嵌从属信息，无需 `from a`——参数品牌声明（第六轮第 23 条）使本承诺兑现；视图场景的 `from`（core/03 §3.3 R2 逃生舱）**不动**；
- §4.4 体系已修订为"L0 局部推导 / 品牌参数 / （L1 `from` 留视图场景）"，§4.5 消除规则表已增加品牌名义匹配行与 kill 点实例化溯源条款（第 21/25 条）。

#### D.7 规则清单（拍板前置 → 第六轮后状态注记）

- 多品牌（`brand 'a, 'b` / 多 `BumpArena<'x>` 字段）允许否——**2026-10-26 第十二轮第 48 条裁定**：struct 限单品牌字段（`E0332`），函数形参可多品牌；
- 品牌不变性：精确匹配、无协变（保持简单）——**已由第六轮第 20 条确认**（纯名义标签、无型变、无 outlives、无子类型）；
- `own`/移动品牌宿主：品牌跟随值；控制块堆置地址稳定（第三轮第 9 条），移动天然合法——**已由第六轮第 24 条立法**（禁止部分解构，只能整体 `own` 移交）；
- 品牌 × 泛型容器：`Vec<arena('a) Node>` 品牌骑在元素类型上、容器自身无品牌参数（预判）；arena 分配容器（`arena('a) Vec<...>`）缓冲区归属——**已由第八轮第 37 条、§8.2 容器冻结规定**（缓冲区在 arena 内）；~~元素瘦化（瘦元素容器禁离品牌宿主 + `to_fat()`）~~ 随 2026-10-30 M-S2 废止：元素为完整 16B，`Vec<arena('a) T>` 擦除为 `Vec<arena T>` 位恒等；
- 品牌 × `Send`/`dyn`：域私有 `!Send` 不变；`dyn` 擦除后品牌不可穿透，按展宽规则变为 `arena T`（附录 B 第 15 条已关闭，§4.6）。

#### D.8 决策路径（已完成，拍板落地）

专项 dry-run **已完成**（2026-10-24，[`../tests/04_arena_brand_dry_run.md`](../tests/04_arena_brand_dry_run.md)）：19 场景 + 8 项核验通过，🔴 2 / 🟠 4 / 🟡 4，两提案均判**补规则后可拍板**。**拍板已完成（第六轮，2026-10-24）**：阻塞项 F-01 铸造规则替换 = 第 21 条（每求值新鲜名义 + 调用级实例化，D.4 证伪注记已更新）；F-02 写一次规则 = 第 22 条（并入第 19 条三件套）。补齐项：F-03 参数品牌声明 = 第 23 条（候选 C token 式染色下自然闭合，D.10）、F-04 kill 点实例化溯源 = 第 25 条（**现行地面补丁**，已补入 §4.5）、F-05 解构切断同寿证明 = 第 24 条。§4.4/§4.5/§4.6 已按拍板修订为现行文本。

#### D.9 品牌瘦指针存储优化（2026-10-23 第五轮用户提案，第六轮第 26 条拍板；**2026-10-30 M-S2 废止**）

> **已废止**（2026-10-30 内存简化 M-S2，[提案](../../../plan/archive/arena_branded_pointer_uniform_layout_proposal.md)）：表示随存储语境分叉需完备枚举展宽 / 收窄点，容器与切片元素没有基指针可借而催生 `F-06` 与 O(n) `to_fat()`，属 R-A / R-B 代价；改为全语境 16B / 24B。品牌收窄 `narrow_to()` 移至 §4.1。本节以下保留为历史记录，不是现行规则。

> **提案动机**（用户）：struct 内的 arena 字段若品牌已知，胖指针的 `ctrl` 半字是冗余的——只有传递出去、变成没有品牌的 arena 对象时才需要坍缩成胖指针。

**表示规则（已拍板，第六轮第 26 条）**：

| 类型形态 | 存储表示 | 说明 |
| :--- | :--- | :--- |
| 未品牌化 `arena T` | 16B `{ctrl, obj}`（现状不变；第七轮第 28 条起为 `{idx, gen, obj}`） | 运行期校验能力完整，self-contained |
| 品牌化 `arena('a) T`（字段存储） | **8B `obj`**（瘦指针） | `ctrl` 从宿主 `self.arena.ctrl` 静态可得；宿主非空拥有字段同寿三件套（第 19/22 条）→ 解引用校验整体免除 |
| 未品牌化 `arena str`（第十轮第 43 条，2026-10-26 补行） | 24B `{idx, gen, ptr, len}` | 同未品牌化 `arena T` |
| 品牌化 `arena('a) str`（字段存储） | 16B `{ptr, len}` | `(idx, gen)` 由宿主给出，同品牌化 `arena('a) T` |

**核心原则：表示 = （类型 × 存储语境） 二元函数，不是值的函数**（F-08 措辞修复，第六轮第 26 条）——布局分叉按类型实例静态确定（与单态化纪律兼容），无逐值 ABI 分叉。第三轮第 11 条已修订为"**边界 ABI 恒 16B**；字段存储语境品牌类 8B"（随品牌提案同批拍板落地）。

**展宽/收窄点（已立法，第六轮第 26 条）**：

- **展宽（瘦 8B → 胖 16B，标量级零成本）**：从品牌字段加载到局部绑定 / 签名边界传递时，`ctrl = self.arena.ctrl` 静态填入；品牌瘦指针逃逸入无品牌结构（堆对象、未品牌化容器、另一宿主的字段）**强制展宽**——瘦指针离开宿主存储即失去 ctrl 来源，这是硬性规则。"展宽零成本"为**标量级承诺**（F-06）：容器级无逐元素免费展宽，`to_fat()` 为 O(n) 显式转换逃生舱；
- **收窄（胖 16B → 瘦 8B）**：存入品牌字段时须证明 `ctrl == self.arena.ctrl`——品牌静态匹配则免费、隐式完成；证明不了时须显式写 `host.f = x.narrow_to(host)?`，运行期比较，`x` 为 `null` 或已失效返回 `ArenaError.Invalid`，不属于宿主的域返回 `ArenaError.BrandMismatch`；成功结果是非空的品牌值；不写报 `E0330_ARENA_NARROW_REQUIRES_CALL`（第十一轮第 47 条，取代原“运行期比较、不等即 panic”）；
- **瘦元素容器立法（F-06，类型级规则）**：**瘦元素容器禁离品牌宿主**——`Vec<arena('a) T>` 等不得作为返回/`own` 出宿主的值类型；显式 `to_fat()` O(n) 转换为逃生舱；
- **胖瘦一致（F-10）**：瘦指针一切使用（解引用/比较/哈希/打印）逻辑上先展宽——相等 = obj 地址比较、哈希 = obj 地址哈希，与胖指针语义一致；
- **运行期校验无损**：一切解引用都发生在展宽后的胖值或宿主存活语境上，瘦指针自身从不直接解引用。

**真实收益场景**：AST/IR 节点——`Node` 内全是 arena 指针，16B → 8B 直接砍半指针开销，兑现 arena 紧凑布局的最初动机（第一轮定位）。与 §4.5 检查消除正交叠加：检查消除省指令，瘦指针省存储。

**风险与边界**（F-06/F-08/F-09/F-10 修复已立法，第六轮第 26 条）：

- `childs: arena('a) Vec<arena('a) Node>` 的元素瘦化——**已立法（F-06）**：瘦元素容器禁离品牌宿主（类型级规则），`to_fat()` O(n) 逃生舱；缓冲区归属已由 §8.2 容器冻结规定（2026-10-26 清理）（第 20 条）；
- 品牌字段所属宿主被 `own`/移动：瘦字段随宿主整体搬迁，`ctrl` 来源不变（控制块地址稳定，第三轮第 9 条），合法——禁止部分解构（第六轮第 24 条）保证此路径唯一；
- 宿主析构后瘦字段不可达（同寿三件套，第 19/22 条），无悬垂瘦指针路径；
- **与消除体系的关系**：瘦指针 = 品牌提案采纳后的存储层红利，与 §4.5 检查消除正交叠加（检查消除省指令，瘦指针省存储）——两者已同批拍板（第六轮第 20/26 条）。

#### D.10 候选 C：token 式类型染色（2026-10-24 用户倾向方向，**第六轮第 20 条已拍板**）

> **提案动机**（用户）：struct 级 `brand 'a` 染色表达力不足；改为对 arena 类型本身染色——`val arena = BumpArena<'a>.new()`。

**形态**（已随 `P-35` 2026-11-24 废止，历史档案）：品牌参数挂在 **`BumpArena` 类型**上（GhostCell token 式），而非 struct 上：

```text
// 局部变量直接染色——无需包 struct
var arena: BumpArena<'a> = BumpArena.new()   // 每次求值铸造新鲜 'a（F-01 修复语义）
val p: arena('a) Node = new arena(arena) Node { ... }

// struct 内：品牌作用域由 BumpArena<'a> 字段隐式张开（第六轮第 20 条拍板）
struct Document {
    arena: BumpArena<'a>               // 'a 由此引入本 struct 体作用域
    root: arena('a) Node
    index: HashMap<String, arena('a) Node>
}

// 参数品牌声明 = 普通类型标注——F-03 自然闭合
fn visit(a: BumpArena<'a>, src: str) -> arena('a) Node { ... }

// 返回类型的隐式品牌 = 存在性新鲜：每次调用返回全新 'a
fn parse(src: str) -> Document ! ParseError { ... }
```

**相对 struct 级染色（候选 A/B）的表达力收益**：

1. **局部变量可直接染色**——品牌不再以 struct 为载体；
2. **参数品牌声明就是普通类型标注**——dry-run F-03 缺口（参数传入 arena 的产物品牌来源无规则）自然闭合，无需另立"参数品牌声明规则"；
3. **多 struct 可共享同一品牌**——同一 arena 的对象可在多个结构间互持（struct 级染色做不到）；
4. **与 GhostCell 文献形态对齐**——token 类型携带品牌是该模式的教科书形态，语义有据可依。

**struct 品牌绑定规则（第六轮第 20 条拍板）**：`BumpArena<'a>` 字段隐式为本 struct 体张开品牌作用域；struct 类型对外携带**隐式品牌参数**（存在性新鲜——`parse()` 每次调用返回新 `'a`，与 F-01 修复同一语义，第 21 条）。一个 struct 有多个不同品牌的 arena 字段：2026-10-26 第十二轮第 48 条裁定禁止（`E0332`，见 D.7）。

**不变的部分**：F-01 修复（每求值新鲜 + 调用级实例化）与 F-02（写一次规则）是语义层规则，与品牌挂在哪无关——已分别以第 21/22 条落地；D.9 瘦指针不受影响（品牌仍在类型里，字段瘦存储的 ctrl 来源论证不变），已随第 26 条同批拍板（D.9 于 2026-10-30 M-S2 废止）。

**语法张力（已由第六轮第 20 条裁定）**：`BumpArena<'a>` 形态与 v2.0 铁律"严禁 `<'a>`"的张力已裁定——此处 `'a` 是**品牌染色位**（纯名义标签、无型变无 outlives），不是生命周期参数；铁律开**受控例外**（仅限品牌染色位），struct 级 `<'a>` 形态维持否决，Rust 式生命周期参数仍禁。

---

[^handles]: **原设计**：旧卷 §5.2"词法栈/Arena/`static` 直接持有 `gc B` 时持有全局托管句柄池根句柄"。**改写理由**：用户已裁定放弃句柄/裸指针双表示（next/03 §0.1 第 2 条），第九轮起 arena 对象不含 `gc` 内容（`ArenaStorable`），本条不再涉及。

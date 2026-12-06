# T-20261205-spec-clean-3-domains：`Spec-Clean-3`——第三篇动态存储域与托管堆正式章（`R10`–`R13`）净版誊写

- **来自 / 交给：** agy-acceptance（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261205-spec-clean-rewrite`](../orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md) **第 4 单（收官单）**（依赖 `T-20261205-spec-clean-1-foundation` 合入后启动，届时 `R01`–`R09`、`R14`–`R17`、`C01`–`C02` 均已落盘，全部 17 正式章 + 2 候选卷将在本单合拢齐备），**不跑第 0 步（`step0_required: false`）**。
- **所属方案：** [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.14–§3.16、§3.18、§4、§5.1、§7（2026-12-05 用户拍板 `SC0-Q1`～`SC0-Q7` 全选 A）。
- **分支和起点：** 编排器从最新 `origin/develop`（含 `Spec-Clean-4`/`2`/`1`）创建 `orch/T-20261205-spec-clean-3-domains`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不适用（共用已验收并拍板的 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)；任务日志须放双向链接与空 `impact-predict` 清单）。
- **规范变更级别：** 纯重排誊写 + `G-55` 纯措辞冲突顺手更正（仅新建 `docs/design/specs/reference/10`～`13_*.md` 4 份文档；旧目录、`archive/`、编译器源码、生成物、台账、`library/` 均严格零改动）。
- **落地的提案：** 无。
- **台账：** 在 `R10 §2` 落实 `G-55` 措辞更正（本单不修改台账，留第 4 单 `Spec-Clean-Cutover` 切流后统一关闭 `G-05` 与 `G-55`）。

## 用户已定（已拍板约束，勿重复列为待裁定）

1. **`SC0-Q3 = A`**：`next/03` 同步单线程主体 100% 迁入 **`R13`**；`§3.3` 异步续体帧根枚举协议已由第 1 单迁入 `[C01 §1.6](../candidate/01_concurrency_and_fiber.md)`，`R13 §3.3` 保留 1 段简明接口锚点指回 `C01 §1.6`；`§2.3` 精简为 L0 分配器契约边界并指回 `[runtime/04](../runtime/04_gc_dual_mode_engine_rt.md)`；剥离 `§0`、`§8.2`、`§10` 与历史路线附录 `A`–`D`。
2. **`SC0-Q5 = A`**：源四卷（`next/07`/`04`/`05`/`03`）原本即处于 `ZERO_DEBT_VOLUMES`，新建 `R10`–`R13` 必须保持 100% 零债（`D1=D3=D3f=D5=0`），所有零债可编译 `jenny` / `jenny expect=CODE` / `jenny skip=m6` 代码块完整保留。
3. **两项必落实细则（含验收补记）**：
   - **`G-55` 顺手修正（`R10 §2` 第 4 条）**：将原 `next/07 §2` 第 4 条（L76）“结果 `[]T` 定长，需要变长用堆上 `Vec` 或 arena 内 `Vec`（next/04 §8.2）”更正为“结果 `mut []T` 定长，需要变长用堆上 `Vec<T>` 或 Arena 切片 `arena []T` / `arena(mut) []T`（`[R11 §6](./11_arena_domain.md)`）”；
   - **`next/04 §8.3 in_finalizer 守卫` 口径校正**：原文 L685 已于第九轮废止（仅一行“第九轮第 40 条删除：域销毁不运行用户代码”），`R11 §7.2` 仅正面陈述“域销毁不运行用户代码，不触碰托管堆析构与 `in_finalizer`”即可，严禁误写为 Arena 现行守卫。
4. **全部 17 正式章 + 2 候选卷链接齐备**：本单落地时 `R01`–`R17` 与 `C01`–`C02` 全部存在，`R10`–`R13` 中全部跨章引用均可直接使用标准相对链接（如 `[R06 §6](./06_memory_model_and_axioms.md)`、`[C01 §1.6](../candidate/01_concurrency_and_fiber.md)`）；正文不得回链 `archive/`；所有 L2 性能数字**严禁删除“目标值（待实测）”标注**。

## 1. 必读

- 权威蓝图与体例卡：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)（§2.2、§3.14–§3.16、§3.18、§4、§5.1、§7）
- 本单对应源卷（只读参照，严禁修改）：
  - `docs/design/specs/next/07_stack_dynamic_alloc.md`（全卷）
  - `docs/design/specs/next/04_arena.md`（全卷）
  - `docs/design/specs/next/05_handle_and_runtime_borrow.md`（全卷）
  - `docs/design/specs/next/03_gc_and_managed_heap.md`（全卷）

## 2. 要做什么

严格按 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3 映射表与 §4 体例卡，新建以下 **4 份正式章**：

1. **`docs/design/specs/reference/10_stack_dynamic_alloc.md`（`R10`：栈动态分配 `new stack`）**：
   - 承接 `next/07` §1–§6（剥离 `§0` 与历史关闭记录附录，将 `§0` 核心原则浓缩 2 句入卷首）：§1 定位与 `process_request` 零债示例；§2 `new stack [n]T { fill: v } -> mut []T` 契约（**落实 `G-55` 修正**，保留 `n: isize`、`Origin={LocalFrame}`、`BAD_LENGTH`/`OUT_OF_MEMORY`、`TrivialCopy ∧ ¬IsView`、`E0309`/`E0310`/`W0303`/`E0221`、分组括号透明与 `mut []T` 变异纪律）；§3 帧级 save/restore 织入与可扩容帧栈（`§3.1` 第 4 条标明随 `v0.4` `C01` 生效，`§3.2` 精简为 1 条正面结论）；§4 循环迭代级折叠；§5 `Origin={LocalFrame}` 覆盖论证与跨 `.await` 直接规则（标明随 `v0.4` 生效，去旧 `E0209` 对比语）；§6 线程亲和。
2. **`docs/design/specs/reference/11_arena_domain.md`（`R11`：Arena 批量分配域 `BumpArena` 与 `arena T`）**：
   - 承接 `next/04` §1–§7、§8.1、§9（剥离 `§0`、已废止的 `§8.2` 容器冻结与 `§8.3` 废止注记、以及历史附录 A–D）：§1 域定义、分配 API 与 16B/24B 物理表示；§2 域销毁与延迟释放语义；§3 `BumpArena`、首块头部与进程级全局分段 `ArenaTable`（`P-21 乙`、`G-37` `BAD_LENGTH`/`OUT_OF_MEMORY`）；§4 双轨借用纪律（默认轨 `get`/`get_mut`/`get_opt`/`set` 返回 `ArenaError`、`@safe` 放行 `E0329` 启用运行期校验直访及 `ARENA_STALE_ACCESS`、`G-39` 链式调用、`G-40` `== null`、活跃读写侧表与 `KR` 隐式守卫 + `BORROW_COUNT_OVERFLOW`、后端消除纯优化边界、`from` 边界、`E0322`）；§5 自引用 Document 模式与全部零债正反例；§6 引用规则、`ArenaStorable`（`E0327`）、`arena str`、`arena []T`/`arena(mut) []T`（含 `G-36` `for` 迭代与 `W0306`）；§7 线程亲和 `!Send`、与托管堆完全解耦（正面陈述域销毁不运行用户代码，不触碰托管堆析构与 `in_finalizer`）及防线汇总表。确保**零品牌残语与零删除线**。
3. **`docs/design/specs/reference/12_handle_and_runtime_borrow.md`（`R12`：句柄域与运行期借用 `handle` / `borrow` / `rcheck`）**：
   - 承接 `next/05` §1–§9（剥离 `§0`、附录 A/B）：§1 主柄 `handle(own) T` 与弱柄 `handle T`、C15 规范化、`G-40`、`.weak()`、`handle(own)? T`、`E0339`/`E0304`；§2 每域统一句柄表与 `Live`/`Deferred`/`Destroying`/`Drained`、`get`/`get_mut`、双窗口互补；§3 读写借用锁、主柄位置锁 `A15` 与失败语义；§4 `borrow T`/`borrow(mut) T` 守卫（`E0211`/`E0106`/`G-39`、全出口解锁，确认 `G-51` 已撤出的未编号警告不回流）；§5 `rcheck` 显式声明制（`G-49`/`E0326`/`E0227`）、`@safe` 逃逸告警 `W0201`（退役 `W0204` 不回流）、`TreeOnly` `E0335` 与全部零债正反例；§6 健全性五条件、计数三通道、`!Send` 线程规则与 **L2 性能目标（保留“目标值（待实测）”）**。
4. **`docs/design/specs/reference/13_gc_and_managed_heap.md`（`R13`：托管堆与单线程 GC）**：
   - 按 `SC0-Q3 = A` 承接 `next/03` 同步单线程主体（剥离 `§0`、`§8.2`、`§10`、附录 A–D，将 `§0.1` 五项核心原则浓缩 1 段入卷首）：§1 统一 8B 裸指针与传参 ABI；§2 `JnGcHeader`、`rc` 不变式（`A16` + `REFCOUNT_OVERFLOW`）、§2.3 L0 分配器契约边界指回 `runtime/04`、§2.4 `JnGcHeapDomain`/`!Send`/`E0704`；§3 精确根枚举（影子帧 `JnGcShadowFrame`、5 类复合根去 `BumpArena` 删除线、§3.3 简明接口锚点指回 `[C01 §1.6](../candidate/01_concurrency_and_fiber.md)`、§3.4 根种子化）；§4 立即析构、尸体状态与待归还队列；§5 `gc(weak) T` 按需侧表（含 `G-44` `T: Boxable`、双向树可编译正例）；§6 Mark-Sweep 两遍清扫（含 `G-48` 提交态）与 **L2 目标值（保留“目标值（待实测）”）**；§7 `trace_fn` 全类型合成法则；§8 `E0215` 禁创视图、槽位索引 `for` 脱糖、首版不放宽、`KA`/`KB` 访问独占（含 `G-43` 已删栈 `dyn` 闭合口径）；§9 终结规则（`MayContainStrongGc`/`E0213`）；§10 **域结束协议 7 步序与三层续点（`A13`）零漏条**；§11 `gc_policy` 三档矩阵、`E0520`、$G_S$ Tarjan SCC `W0308`、`GC_CYCLE_LEAK_DETECTED` 与 `A10` 受控例外；§12 编译期与运行时协同总结。

## 3. 不做什么

- **严禁修改**任何旧规范卷（`core/`、`surface/`、`next/`、`specs/README.md`）、`archive/`、已落地的 `R01`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、台账或 `library/`；
- 不执行第 4 单的脚本切流或删除旧目录。

## 4. 完成标准

1. **单章零债机检（本单 4 章 + 全部 17 正式章全量复核）**：
   - 对本单 `R10`–`R13` 逐章运行 `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/<章>.md --zero-debt`，每章退出码均为 `0`（`D1=D3=D3f=D5=0`）；
   - 顺带对全部 17 份已齐备正式章（`R01`–`R17`）批量跑一遍 `--check-file --zero-debt`，确认整套新版正式语言参考 17/17 全部零债绿灯！
2. **诊断码与 `@属性` 补盲扫检**：用只读 Node 命令调用 `scanSpecDocs` / `scanSpecAttributes` 扫检 `R10`–`R13`（以及顺检全 19 份新文档），确认 0 未登记诊断码、0 错全名、0 未登记 `@属性`。
3. **文档链接与编排预检**：
   - 任务日志含与 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) 双向链接及空 `impact-predict` 代码块；
   - `node compiler/tools/docs_audit.ts --all` 退出码 `0`（0 新增失效链接）；
   - `node tools/preflight.ts --task T-20261205-spec-clean-3-domains --base origin/develop` 退出码 `0`（`impact_scan` 0 变化）；
   - `cd compiler && node tools/regress.ts` 与 `--catalog` 全部通过。
4. **闭环**：补齐任务日志（含逐节勾单、`## 需留意事项（告知）`、`## 流程摩擦`）并在文末追加 `## 完成情况汇总`。

## 验收线核查要点（给独立验收）

- **1:1 防漏与红线核查**：逐行对照 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3.14–§3.16、§3.18，重点核查：`G-55` 修正、`R11` 无品牌无冻结 `Vec` 且 `§7.2` 仅正面陈述不触碰 `in_finalizer`、`R12` `P-20`/`G-49`–`G-51`/`A15`/`C15` 与 L2“目标值（待实测）”保留、`R13` `G-43`/`G-48`/域结束 7 步序/`gc_policy` 与 L2 标注保留、`§3.3` 锚定 `C01 §1.6`；
- **17 章全套收拢抽检**：在导出副本对 `R10`–`R13`（及抽检全套 `R01`–`R17`）跑 `--check-file --zero-debt` 与诊断/属性扫检，确认第 3 批正式规范主体 100% 达标，可直接解锁第 4 单 `Spec-Clean-Cutover`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **提交**：`7e7db795`（新建 `R10`–`R13` 共 4 份第三篇正式章，1,707 行 / 180,136 字节）；任务日志与本汇总见紧随 `docs(tasks)` 提交
- **产出**：新建 [`docs/design/specs/reference/10_stack_dynamic_alloc.md`](../design/specs/reference/10_stack_dynamic_alloc.md)（110 行 / 11,830 B，落实 `G-55` 修正）、[`11_arena_domain.md`](../design/specs/reference/11_arena_domain.md)（521 行 / 52,568 B，零品牌、零冻结 `Vec`、`§7.2` 正面陈述不触碰 `in_finalizer`）、[`12_handle_and_runtime_borrow.md`](../design/specs/reference/12_handle_and_runtime_borrow.md)（486 行 / 51,801 B，对齐 `gc(weak) T` C15 `Eq` 并保留 L2“目标值（待实测）”）与 [`13_gc_and_managed_heap.md`](../design/specs/reference/13_gc_and_managed_heap.md)（590 行 / 63,937 B，`§2.3` 锚定 `runtime/04`、`§3.3` 锚定 `C01 §1.6`、域结束 7 步序与 `gc_policy` 齐全、保留 L2“目标值（待实测）”）；旧目录、`archive/`、既有 `R01`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账严格零改动。
- **实测验证**：
  - `R10`–`R13` 单章 `spec_audit.ts --check-file --zero-debt`：4 / 4 退出码 `0`（均 `D1=D2=D3=D3f=D4=D5=0`）；
  - 全套 17 章收拢复核：`R01`–`R16`（16 / 16）`--check-file --zero-debt` 退出码全 `0`；`R17` 按决策 `Q1 = A` 复核 `D2=D3=D3f=D5=0` 且标记外 `D1=0`（805 条标记内旧卷引用留第 4 单按 `SC0-Q7 = A` 刷新）；
  - 跨章 `§` 节号存在性扫描：`R10`–`R13` 389 处 0 失效，全套 `R01`–`R17` 1,492 处 0 失效；`scanSpecDocs` / `scanSpecAttributes` 对 `R10`–`R13` 及全套 18 份新规范均 0 违规；
  - `docs_audit.ts --all` 退出码 `0`（核心文档 228 文件 0 失效链接）；`regress.ts` `46 / 46` 通过（441.1s）；`regress.ts --catalog` `314 / 314` 一致；`preflight.ts --task T-20261205-spec-clean-3-domains --base develop` 于日志提交后干净提交态复验通过。
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-3-domains.md`](../log/tasks/T-20261205-spec-clean-3-domains.md)

---

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`；**验收对象**：`2ccf27b5`；**报告**：[`docs/tests/2026-12-05_spec_clean_3_domains_acceptance.md`](../tests/2026-12-05_spec_clean_3_domains_acceptance.md)
- **门禁**：主控 `regress --full --with-cli` 46/46、`--catalog` 一致、`impact_scan` 预测外变化 0；验收侧复跑 `R10`–`R13` `--check-file --zero-debt` 4/4 全 0，`R01`–`R16` 16/16 退出码 0，`R17` 按 `Q1 = A` 留 805 条标记内 D1；跨章 / 章内 `§` 引用 422 处 0 失效；`docs_audit --all` 核心文档 0 失效链接。
- **核查**：四卷诊断码 / 故障名集合差逐项定位均属正当剥离；`jenny` 示例围栏数与围栏头完全一致、代码本体零改动；`G-55` 修正、`R11 §7.2` 正面陈述、`R12` `A15` / `G-49`–`G-51` / L2、`R13` `G-43` / `G-48` / 7 步序 / `gc_policy` / L2 / `§3.3` 锚定 `C01 §1.6` 全部到位；撤回变异 4 刀中 3 刀被 `spec_audit` 精准抓红，1 刀（删被引标题）只被留出探针抓到（门禁覆盖面提醒，第 4 单 D1 适配后补齐）。
- **修法性质**：根本（纯重排誊写 + 获准措辞修正，无编译器 / 真值源改动）。
- **台账**：按本单口径不追加 `G-55` / `G-05` 状态轨迹，留第 4 单 `Spec-Clean-Cutover` 关闭时引用本报告。
- **告知**：`R12` 已把 `gc(weak) T` `Eq` 同步为已拍板现行口径（旧卷 `next/05` 陈旧句随第 4 单删除）；`R13 §10` 第 2.2 步有一句不改义的措辞压缩，建议后续顺手补回。

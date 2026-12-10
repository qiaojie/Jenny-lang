# 任务日志：T-20261202-s2-8-4-next03-sync-closeout

- **任务**：`S2.8` 第 4 片 —— `next/03` 同步单线程主体文书闭环、全四卷 `G-05` 清零与 `E0208`/`E0213`/`E0215` 绕检验证
- **批次**：`B-20261202-s2-8-prep`（第 4 单 / 本批收官单，依赖 `T-20261202-s2-8-3-next04-cross-sync`，带第 0 步）
- **执行者**：`agy-code`（实施线）
- **日期**：2026-12-03
- **工作分支**：`orch/T-20261202-s2-8-4-next03-sync-closeout`
- **对照基准 `HEAD`**：`343a48c9`（基于 `develop` `4895bf34`，干净工作树）
- **交接单**：[`docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md`](../../handoff/T-20261202-s2-8-4-next03-sync-closeout.md)
- **所属计划**：[`docs/plan/archive/s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) §2.4、§3.2 `S2.8-4` 与 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-05`
- **规范变更级别**：C 级同步主体文书闭环与绕检测试补齐（不将 `next/03` 升格为“现行”，成熟度维持“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4）”）
- **状态**：🔎 自检通过，待独立验收（实现提交 `e5138a05`）

---

## 0. 第 0 步设计卡

### 0.1 基准 `HEAD` 与实测现状（`343a48c9`）

1. **四大真值源检查与门禁基线实测**：
   - `grammar-check`：通过（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物四方一致，零漂移）；
   - `diag-check`：通过（`144 码 / 28 别名 / 26 panic 名`，零漂移）；
   - `attr-check`：通过（`11 个属性`，零漂移）；
   - `builtin-check`：通过（`56 类 / 3 错误 / 50 常量 / 511 方法`，零漂移）；
   - `E12`（`tests/surface/run_tests.ts`）：`31` 个自检用例全部通过；
   - `E20`（`tests/runtime/exec_tests.ts`）：`167 passed`；
   - `E23`（`tools/ref_exec.ts`）：退出码 `0`；单元 `3024`（`vnext 98`、解析拒绝 `63`）；接受且干净 `617`、接受但未验证 `246`、健全性缺陷 `0`（内存）/ `0`（类型）、审计缺陷 `0`、已知缺口 `0`、拒绝且违例 `295`、拒绝且 `illtyped` `332`、疑似误拒 `192`、内存规则拒绝但未验证 `105`、非内存规则拒绝 `1076`。

2. **`spec_audit.ts --json` 基线实测与目标文件明细**：
   - 全库退出码 `0`，共 **183 条**（`D1=20, D2=0, D3=13, D3f=27, D4=68, D5=55`）；当前受控卷 `ZERO_DEBT_VOLUMES`（`next/07`、`next/05`、`next/04`）受控五维全 `0`。
   - **`docs/design/specs/next/03_gc_and_managed_heap.md` 现状**：
     - **`D1=0, D2=0, D3=0, D3f=1, D5=5`**（另 `D4=9` 史证行，位于 L7/L25/L44/L57/L139/L747/L748/L853/L854，属历史对照与改写脚注，不在 `ZERO_DEBT_DIMS` 硬门禁内，保留）；
     - `D3f = 1`：`L545`（段#1 `jenny fragment`：§8.4 顶层脱糖伪代码，使用编译器内部降级原语 `__get_unchecked` / `__slot_cap` / `__is_slot_occupied` / `__slot_key_unchecked` / `__slot_val_unchecked`，报 11 条解析诊断）；段#0（L411–L425 `jenny` `DomNode` 双向树正例）已 0 诊断；
     - `D5 = 5`（均由 `S2.8-1` 扩口正则 `/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定/` 命中）：
       - `L7`：卷首语义骨架来源行含 `【待 dry-run 裁定】`；
       - `L170`：§3 本节验证状态含 `【待 dry-run 裁定】`（影子帧与寄存器分配冲突已于 `W2-4` 关闭；异步帧根节点存储位置属 M6 / 实现实测档）；
       - `L348`：§5 本节验证状态含 `【待 dry-run 裁定】`（空位编码已于 `Q5` 关闭；对象→表项反向定位属 L2 实现实测档）；
       - `L763`：附录 B 标题 `## 附录 B：【待 dry-run 裁定】 清单（汇总）`；
       - `L765`：附录 B 状态导语含“正文中对应的‘待 dry-run 裁定’字样”。
     - 其余同步滞后文字（不触发 `D5` 正则但属明确滞后）：
       - 卷首 `L3`（成熟度仍写“升现行前须完成全量纸面推演”）、`L5`（“MVP 准出前编译器不实现本卷任何特性”）、`L6`（“全卷草案”）、`L12`（“本卷在此之前仅为评审与推演对象”）；
       - 各章验证状态 `L20`/`L53`/`L431`/`L490`/`L619`（仍写“待阶段 1 场景 X 复核”，实际 W2/W6 纸面推演与 Wave 2 同步单线程实现均已验收）；
       - `L219`（§3.2 第 1 类“仅将 `v` 内部缓冲原地清零”，对应 `03/F-6` 第 3 子项易误读措辞）；
       - `L643`（§10 场景 4 仍写“转型绑定借用锚定 / MVP core/02 §4.6 借用绑定”，与 §8.6 第 7 条 `L600` 及 `next/01 §2.3`“retain 出的独立 `gc Button`”矛盾，31 号 `C-89` 点名）；
       - `L768`（附录 B 表头 `待定项`）、`L782`（#13 `E0215` 只读放宽缺行内已关闭注记）、`L783`（#14 `SlotBuf<gc U>` `trace_fn` 缺行内已关闭注记）。
   - **`docs/design/specs/README.md` 现状**：
     - `L53`（§2 `next/03` 行）仍写 `非移动 mark-sweep、影子帧根、对象头 root_rc、写屏障 | 候选（推演结论“不通过”，见台账）`，严重滞后于 2026-10-26 统一引用计数路线与 Wave 2 `S2.4`–`S2.7` + `D332` 闭环验收现状；
     - 该文件原有 `D4=1`（`L81` `P-16` `@meta`）与 `D5=1`（`L14` 成熟度定义行示例说明 `🔬`）与本单无关，不触动。
   - **`docs/design/specs/tests/defect_ledger.md` 现状（逐项对照 `03_gc_dry_run.md` L285–L315 核实）**：
     - §A.4 `L86` `03/F-6`（标“未修”）：§4.1 织入点表已于 2026-10-26 路线 D 重写纳入“覆写”与“持有位置销毁”（§2.2 覆盖无名临时值），仅 §3.2 `L219` 残留“内部缓冲原地清零”易误读措辞；随本单在 `next/03` `L219` 澄清为“栈槽控制块清零（`buf = NULL, len = 0`）”后可完整闭环标“已修”；
     - §A.4 `L87` `03/F-7`（标“部分”）：`next/03 §7` 规则 5（`L506`）已明确列入 `SlotBuf<T>`，实际已闭环，同步标“已修”；
     - §A.4 `L88` `03/F-8`（标“未修”）：原 §2.2.6 已并入 §3.1 第 1/4 条（`L193`/`L196`），`2026-11-27 W2-4` 已明文固化死槽置 `NULL` 上界（“不晚于其后首个分配安全点”），同步标“已修”；
     - §A.4 `L89` `03/F-9`（标“未修”）：`next/03 §8.4`（`L565`，`2026-10-28 M-K3-04`）已明文两轨语义（复制型元素不登记访问、允许别名结构修改；`UniqueMove` 元素每轮在 `gc` 对象上登记读访问；非 `gc` 栈容器仍走 `core/02 §4.4` 冻结公理），同步标“已修”；
     - §C.1 `L423` `#6 = 03/F-1～F-3`（标“未修”）：§A.4 与 `core/00` 附录 B #6 均已于 2026-10-26 关闭，同步标“已修（2026-10-26，统一引用计数落地）”；
     - §C.5 `L468–L477`（`next/03 附录 B` 指针表）：#5/#6（`W2-4` 已修）、#8（`M-S1` 作废）、#9（`Q5` 已修）、#13（`K4` 已关闭）、#14（§7 规则 5 已修）指针状态滞后，顺手同步以保台账内部一致（§D `RISK-1` 已由 `S2.8-2` 标“已修”）。
   - **全库其余旧卷 `D3/D3f` 现状（供 `G-05` 准确落态）**：
     - 除目标四卷（`next/07`/`05`/`04`/`03`）外，全库其余旧卷仍存 **`D3=13, D3f=26`**（分布于 `core/01–04`、`surface/01,03`、`next/00–02,06`）。故 `G-05` 应明确标注阶段 2 `S2.8` 四卷子项已全清零并由 `ZERO_DEBT_VOLUMES` 锁死（`S2.8-4` 自检通过，待独立验收），同时如实保留其余旧卷残留状态。

3. **`E0208`、`E0213`、`E0215` 绕检运行期后果 `jrt` 实测表（基线 `343a48c9`）**：

| 码与场景 | 静态实测诊断码 | `jrt` 运行配置 | 实测运行期精确结果 |
| :--- | :--- | :--- | :--- |
| **`E0208` 场景 1**：共享别名读已移出 `heap i64` 字段（`take_p(own g1.p)` 后 `*g2.p`） | `[E0208_MOVE_OUT_OF_SHARED_GC]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[READ_MOVED] 字段 Box.p 已移出` |
| **`E0208` 场景 2**：共享别名读已移出 `String` 字段（`take_s(own g1.s)` 后 `g2.s.len()`） | `[E0208_MOVE_OUT_OF_SHARED_GC]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[READ_MOVED] 字段 Doc.s 已移出` |
| **`E0208` 场景 3**：按值解盒 `*g1`（含 `heap i64`）并 `drop u`，共享别名读 `*g2.p` | `[E0208_MOVE_OUT_OF_SHARED_GC]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[UAF] 堆块 i64 已释放` |
| **`E0208` 近邻正例**：`g1.slot.take()` 取出 `heap? i64` 可空槽并验证 `g2.slot == null` | `[]`（零诊断） | `gcAuditMode: "normal"` & `"stress"` | `kind=pass`，`value="42"`（`31 + 11`），`minorKinds=[]` |
| **`E0213` 场景 1**：成环 `gc Node` 自身定义 `drop(own self)` 读非空强引用 `self.leaf.v`（覆盖域结束清扫与运行中途后备追踪两触发点） | `[E0213_DROP_HOOK_ON_GC_TYPE]`（精确单码） | `cyclic` (`normal`/`stress`, `gcCollectThreshold: 2`)；`rc_only` (`normal`/`stress`, `strictGcCycles: true`) | 两遍清扫第 4 步 `detach_fn` 拆空强 `gc` 槽后，第 5 步调 `Node.drop` 触发 `kind=illtyped`（`jrt：期望记录，得到 null`，即空槽解引用）；`rc_only` 同时记 `minorKinds=["GC_CYCLE_LEAK_DETECTED"]` |
| **`E0213` 场景 2**：成环 `gc Node` 嵌套含 `gc Leaf` 的包装结构体 `Wrap` 定义 `drop(own self)` 读 `self.target.v` | `[E0213_DROP_HOOK_ON_GC_TYPE]`（精确单码） | `cyclic` & `rc_only`（`normal`/`stress`） | `kind=illtyped`（`jrt：期望记录，得到 null`）；`rc_only` 同记 `GC_CYCLE_LEAK_DETECTED` |
| **`E0213` 场景 3**：成环 `gc Node` 的 `drop(own self)` 写非空强引用字段 `self.leaf.v = 99` | `[E0213_DROP_HOOK_ON_GC_TYPE]`（精确单码） | `cyclic` & `rc_only`（`normal`/`stress`） | `kind=illtyped`（`jrt：gcRefVal 期望 gc 引用，得到 null`）；`rc_only` 同记 `GC_CYCLE_LEAK_DETECTED` |
| **`E0213` 场景 4**：成环 `gc Node` 的 `drop(own self)` 仅在 `self.next != null` 时读邻居 `heap i64` | `[E0213_DROP_HOOK_ON_GC_TYPE]`（精确单码） | `rc_only` 默认与 `strictGcCycles: true`（`normal`/`stress`） | 默认模式记 `minorKinds=["GC_CYCLE_LEAK_DETECTED"]`；严格模式 `kind=fail`（`GC_CYCLE_LEAK_DETECTED: rc_only 域结束检出残余强引用环（--strict-gc-cycles）`） |
| **`E0213` 近邻正例**：按 `next/03 §11` 第 4 条将清理放进不含 `gc` 的 `Res` 字段，`Node` 不写 `drop` | `[]`（零诊断） | `cyclic`（`normal`/`stress`, `gcCollectThreshold: 2`） | `kind=pass`，`value="42"`（`19 + 23`），`minorKinds=[]` |
| **`E0215` 场景 1**：`g1.items.as_slice()` 派生 `[]i64` 视图，经别名 `g2.items.clear()` 清空后再读 `s[0]` | `[E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[STALE_REF] 切片视图的缓冲区...已重新分配或释放` |
| **`E0215` 场景 2**：`g1.items.as_slice()` 派生 `[]i64` 视图，经别名 `g2.items.push(20)` 扩容后再读 `s[0]` | `[E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[STALE_REF] 切片视图的缓冲区...已重新分配或释放` |
| **`E0215` 场景 3**：`g1.title.as_str()` 派生 `str` 视图，经别名 `g2.title = String.from_str("world")` 覆写后再读 `s.len()` | `[E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=violation`，`[UAF] 字符串缓冲...已释放` |
| **`E0215` 场景 4**：经 `gc` 路径 `*g1.it` 擦除为栈 `dyn Show` 传入 `use_dyn(*g1.it, g2)`，函数内经别名 `g2.it = ...` 覆写 | `[E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN]`（精确单码） | `gcAuditMode: "normal"` & `"stress"` | `kind=fault`，`RUNTIME_BORROW_VIOLATION` |
| **`E0215` 近邻正例**：按 `next/03 §8.4` 槽位索引 `for x in g1.items` 遍历无视图 + `String` 按值复制后别名覆写 | `[]`（零诊断） | `gcAuditMode: "normal"` & `"stress"` | `kind=pass`，`value="42"`（`15 + 22 + 5`），`minorKinds=[]` |

4. **`MEMORY_CODES`（实际路径 `compiler/src/backend/js/corpus.ts:167`）核查实测**：
   - `MEMORY_CODES` 当前含 13 码（`E0106/E0201/E0202/E0203/E0205/E0207/E0211/E0214/E0219/E0220/E0225/E0226/E0310`），仅用于 `classifyRefExecUnit`（`corpus.ts:269`）与 `fuzz.ts:1186` 将“检查器拒绝 ∧ 运行 `clean`/`unverified`”分流到 `suspectedFalseReject` / `rejectedUnverified`；而 `auditDefect`、`soundness`、`rejectedBad`、`rejectedIlltyped` 的判定（`corpus.ts:258–268`）均不依赖 `MEMORY_CODES`。
   - 实测全量 `spec_corpus/{E0208,E0213,E0215}/*-N*`（36 条反例）在 `jrt`（`normal` & `stress`）下单函数驱动结果：
     - `E0208`（10 条）：`bad=3`（N3/N4/N10，已在 `rejectedBad`）、`clean=5`（N1/N2/N5/N6/N8，无双别名二次访问）、`unverified=2`（N7/N9）；
     - `E0213`（9 条）：`unverified=8`（纯声明无入口）、`clean=1`（N7 无环/无拆边后访问）；
     - `E0215`（17 条）：`clean=7`（单函数无别名并发写容器）、`unverified=10`（含 `TypeDyn` 形参）。
   - 结论：**维持 `MEMORY_CODES` 不变**。注（按第 0 步核对补充 #1 写准）：`E0310` 同为 `S2.8` 绕检码却已在 `MEMORY_CODES` 中，可见 `MEMORY_CODES` 并不以“是否为绕检码”划分——`E0310` 单函数即必触发 `LEAK`/`UAF`，而 `E0208`/`E0213`/`E0215`（以及 `E0335`/`E0227`/`E0322`–`E0329`）在单函数无双别名/成环刺激的静态反例上多跑 `clean`，纳入只会把 13+ 条合理的静态反例误划进 `suspectedFalseReject`（污染 `E23` 误拒指标）而不增强任何安全检测；三码的运行期后果统一由 `s2_8_bypass_tests.ts` 的双别名/成环绕检用例闭环锁定。

---

### 0.2 触点扫描与全仓核查（确认零平行状态表）

实际检索目录、文件与关键词/正则（供验收线同口径复核）：
- 检索目标文档：
  - `docs/design/specs/next/03_gc_and_managed_heap.md`
  - `docs/design/specs/README.md`
  - `docs/design/specs/tests/defect_ledger.md`
  - `docs/design/specs/tests/03_gc_dry_run.md`
  - `docs/design/specs/tests/regression_catalog.md`
  - `docs/ledger/spec_gap_ledger.md`
- 检索正则：
  - `spec_audit` `D5` 扩口正则：`/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定/`
  - 滞后与旧措辞扩展扫描：`/待定|MVP 准出前|全卷草案|待阶段\s*1|转型绑定借用|待做|未定|仅为评审|root_rc|推演结论|不通过/`
  - 代码与工具检索目录：`compiler/tools/spec_audit.ts`、`compiler/tests/surface/spec_audit_tests.ts`、`compiler/tests/runtime/s2_8_bypass_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、`compiler/src/backend/js/corpus.ts`、`compiler/tools/ref_exec.ts`、`compiler/tools/fuzz.ts`、`compiler/tests/spec_corpus/{E0208,E0213,E0215}/`，检索词 `MEMORY_CODES`、`ZERO_DEBT_VOLUMES`、`runS28BypassTests`、`gcAuditMode`。
- **确认零平行状态表 / 零模块级可变状态新增**：本单不修改任何编译器前端检查器或 `jrt` 运行时源码（`compiler/src/`、`compiler/runtime/` 零改动），不新增任何模块级缓存或状态表（`E37` `state_guard.ts` 零增量），不改动四大真值源（`next/00`/`08`/`09`/`10` 与 `library/builtin/` 零改动，四项 `*-check` 零漂移）。

| 文件 | 角色与改动概要 |
| :--- | :--- |
| [`docs/design/specs/next/03_gc_and_managed_heap.md`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) | 清理全部 5 处 `D5` 触发行（L7/L170/L348/L763/L765）与卷首/章节滞后注记（L3/L5/L6/L12/L20/L53/L431/L490/L619）、L219 澄清 `03/F-6` 控制块清零措辞、L643 修正 §10 场景 4 `gc dyn` retain 措辞、L768/L782/L783 补齐附录 B #13/#14 行内已关闭注记；将 §8.4 段#1（L544–L563）脱糖伪代码由 `jenny fragment` 改为 `text` 块，达成 **`D1=D2=D3=D3f=D5=0`**（成熟度维持“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4）”）。 |
| [`docs/design/specs/README.md`](../../design/archive/v0.2-working-specs/specs/README.md) | 仅更新 §2 `next/03` 行（L53）：去掉废止的“对象头 `root_rc`、写屏障 / 推演结论‘不通过’”，准确描述为“统一 RC + 影子帧/复合根后备追踪、隐式守卫 `KA`/`KB`、两遍清扫与 `gc_policy`”及“候选（同步单线程主体已完成，完整升格留 `v0.4`）”。 |
| [`docs/design/specs/tests/defect_ledger.md`](../../design/specs/tests/defect_ledger.md) | 同步更新 §A.4（`03/F-6`–`F-9` → 已修）、§C.1（`#6` → 已修）及 §C.5（`next/03 附录 B` #5/#6/#8/#9/#13/#14 指针状态与 `next/03` 附录 B 对齐）。 |
| [`compiler/tools/spec_audit.ts`](../../../compiler/tools/spec_audit.ts) | `ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/03_gc_and_managed_heap.md"`，四卷（`next/07`/`05`/`04`/`03`）全部纳入硬门禁锁死。 |
| [`compiler/tests/surface/spec_audit_tests.ts`](../../../compiler/tests/surface/spec_audit_tests.ts) | 真实仓库零债自检用例追加断言 `next/03` 受控五维全 `0`（与 `next/07`/`05`/`04` 并列四卷全检）。 |
| [`compiler/tests/runtime/s2_8_bypass_tests.ts`](../../../compiler/tests/runtime/s2_8_bypass_tests.ts) | 扩展 `runBypass` 支持传入 `RuntimeOptions`（兼容既有调用），追加 `E0208`、`E0213`、`E0215` 三组绕检运行期后果测试及各自近邻正例（全部双档 `gcAuditMode: "normal" | "stress"`，`E0213` 覆 `cyclic` 与 `rc_only` 双策略）。 |
| [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) | 更新 `G-05`：记录 `S2.8-4` 清零 `next/03` 并纳入 `ZERO_DEBT_VOLUMES`，明确阶段 2 `S2.8` 目标四卷子项已全清（已修，待验收），并如实写明其余旧卷仍存 `D3=13, D3f=26` 残留留后续专题清理。 |
| [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) | §1 同步 `E12`、`E15`、`E20` 提交态实测基线。 |

---

### 0.3 改什么 / 不改什么

#### 改什么（逐文件清理清单）

1. **`docs/design/specs/next/03_gc_and_managed_heap.md`**：
   - **L3（成熟度）**：更新为“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4；2026-10-26 统一引用计数路线落地，18 号推演 0 🔴；W1–W8 全量纸面推演与 S2.4–S2.7 + D332 同步实现已独立验收，M6 异步帧/并发耦合与阶段 2 C99 原型实测留 v0.4）”（保留原 `18 号推演` 与 `总索引 §2` 相对链接）；
   - **L5（层级）**：删去“**MVP 准出前编译器不实现本卷任何特性。**”，改为同步单线程主体已随 `S2.4`–`S2.7` 放开门禁并落地参考实现（M6 并发耦合与完整升格留 `v0.4`）；
   - **L6（验证状态）**：删去“**全卷草案**”，写明阶段 1 纸面推演与同步单线程参考实现已完成验收，阶段 2 C99 原型实测（附录 C.5）与 M6 并发耦合留待 `v0.4` 完整升格前完成，L2 性能数字一律为**目标值（待实测）**；
   - **L7（`D5` #1）**：去掉触发词 `【待 dry-run 裁定】`，改写为历史记录说明（早期骨架未覆盖细节统一收口于附录 B，同步语义项已全部关闭，仅实现与 L2 实测档留待阶段 2 / `v0.4`，本卷不发明具体数值承诺）；
   - **L12（回归前置条件）**：注明阶段 1 纸面推演与同步单线程参考实现已闭环，完整升格须待阶段 2 C99 原型三指标实测与 M6 异步帧就绪（`v0.4`），去掉“本卷在此之前仅为评审与推演对象”；
   - **L20 / L53 / L431 / L490 / L619（各章验证状态）**：去掉过时的“待阶段 1 场景 X 复核”，改为同步单线程条款已随 W2/W6 纸面推演及 Wave 2 `S2.4`–`S2.7` 实现验收闭环（保留 L431 阶段 2 指标 3 碎片率实测档说明）；
   - **L170（`D5` #2，§3 验证状态）**：去掉 `【待 dry-run 裁定】` 与“待阶段 1 场景 2 复核”，写明影子帧与寄存器分配冲突（死槽置 `NULL` 边界）及借用形参登记已于 `W2-4` 关闭（§3.1 第 1、4、5 条，附录 B #5/#6），异步帧根节点存储位置属 M6 / 实现实测档（附录 B #7，`v0.4`），同步路径已随 `S2.6` 验收；
   - **L219（§3.2 第 1 类，`03/F-6` 澄清）**：将“仅将 `v` 内部缓冲原地清零”改为“仅将 `v` 源栈槽的控制块原地清零（`buf = NULL, len = 0`，不释放已移交的缓冲区）”；
   - **L348（`D5` #3，§5 验证状态）**：去掉 `【待 dry-run 裁定】` 与“待阶段 1 场景 1 复核”，写明空位编码已于 `Q5` 关闭（`gc(weak) T` 内建 `null`、`entry_idx = u32::MAX`，禁 `gc(weak)? T` 报 `E0353`，附录 B #9），对象→表项反向定位属实现与实测档（附录 B #2，`v0.2` 不依赖），同步路径已随 `S2.4` 验收；
   - **L544–L563（§8.4 段#1，`D3f` #1）**：将围栏头由 ```` ```jenny fragment ```` 改为 ```` ```text ````（编译器内部降级脱糖伪代码，含 `__get_unchecked` / `__slot_cap` 等内部原语），保留全部注释与伪代码语义；段#0（L411–L425 `jenny`）维持正式可检块不变；
   - **L643（§10 场景 4）**：将 `转型绑定借用锚定` 与 `MVP core/02 §4.6 借用绑定` 修正为 `retain 独立强引用绑定` 与 `§8.6 第 7 条（gc dyn 向下转型为 retain 独立 gc T，非借用绑定，对接 ./01_traits_and_generics.md §2.3）`；
   - **L763 / L765 / L768（`D5` #4、#5，附录 B）**：标题改为 `## 附录 B：历史议题与实现 / L2 实测档清单（同步条款已全部关闭，编号稳定不重排）`；导语 L765 去掉“待 dry-run 裁定”字样（改为“原正文历史未决标记已按此收口”）；表头 L768 `待定项` → `议题与收口状态`；
   - **L782 / L783（附录 B #13、#14）**：行内补齐删除线与已关闭注记——#13 `**已关闭（2026-10-26 收口裁定 K4）**：首版不放宽，维持 §8.1 全禁（§8.5）`；#14 `**已关闭（§7 规则 5）**：SlotBuf<gc U> 按白盒容器规则 5 遍历占用槽位并配 detach_fn（§7）`；保留 #1–#4/#7/#10/#11 的 L2 实测档与 M6 边界说明。
2. **`docs/design/specs/README.md`**：
   - 仅改 L53 `next/03` 行：`非移动托管堆：统一 RC + 影子帧/复合根后备追踪、隐式守卫 KA/KB、两遍清扫与 gc_policy` | `候选（同步单线程主体已完成，完整升格留 v0.4）`。
3. **`docs/design/specs/tests/defect_ledger.md`**：
   - §A.4 `L86–L89`：`03/F-6`–`F-9` 均更新为 `已修` 并附精确现行章节与裁定证据；
   - §C.1 `L423`：`#6` 由 `未修` 更新为 `已修（2026-10-26，统一引用计数落地）`；
   - §C.5 `L468–L477`：同步 #5/#6/#8/#9/#13/#14 状态与 `next/03` 附录 B 一致。
4. **`compiler/tools/spec_audit.ts` & `compiler/tests/surface/spec_audit_tests.ts`**：
   - `ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/03_gc_and_managed_heap.md"`，更新文件头与注释；
   - `spec_audit_tests.ts` 真实仓库自检用例加入 `next/03` 断言四卷受控五维全 `0`。
5. **`compiler/tests/runtime/s2_8_bypass_tests.ts`**：
   - 扩展 `runBypass` 兼容 `RuntimeOptions`（如 `{ strict, gcAuditMode, gcPolicy, gcCollectThreshold, strictGcCycles }`），保持既有 `S2.8-1` / `S2.8-2` 调用签名兼容；
   - 追加 `S2.8-4` 6 个测试用例（3 组绕检反例 + 3 组近邻正例，见 §0.1 实测表）：
     - `E0208` 绕检（`heap i64` 字段移出 `[READ_MOVED]`、`String` 字段移出 `[READ_MOVED]`、`*g1` 解盒释放 `[UAF]`）+ 近邻正例（`g1.slot.take()` 返回 `42`）；
     - `E0213` 绕检（成环 `Node.drop` 域结束与运行中途两遍清扫读/写已拆空非空 `gc` 槽触发 `illtyped`、嵌套 `Wrap.drop` 触发 `illtyped`、`rc_only` 默认记 `GC_CYCLE_LEAK_DETECTED` / `strictGcCycles` 触发 `fail`）+ 近邻正例（无 `gc` 字段 `Res` 钩子包装返回 `42`）；
     - `E0215` 绕检（`as_slice()` + 别名 `clear()` / `push()` 扩容触发 `[STALE_REF]`、`as_str()` + 别名覆写触发 `[UAF]`、`*g1.it` 擦除栈 `dyn` + 别名覆写触发 `RUNTIME_BORROW_VIOLATION`）+ 近邻正例（§8.4 槽位索引 `for` + `String` 复制返回 `42`）。
6. **`docs/ledger/spec_gap_ledger.md` & `docs/design/specs/tests/regression_catalog.md`**：
   - 更新 `G-05` 与 §1 `E12` / `E15` / `E20` 实测基线。

#### 不改什么

- 不将 `next/03` 升格为“现行”（按路线图留 `v0.4`）；
- 不翻转 `next/08` 诊断码状态列，不将 `next/07`/`05`/`04` 卷首翻为“现行”（统一留 `S2.8-Z`）；
- 不修改编译器前端检查器（`compiler/src/frontend/`、`sema/`、`verify/`、`core/`）及 `jrt` 运行时源码（`compiler/runtime/`），不修改 `MEMORY_CODES`（`compiler/src/backend/js/corpus.ts`）；
- 不触碰四大真值源（`next/00`/`08`/`09`/`10`、`library/builtin/`）及其生成物；
- 不改 `docs/design/specs/README.md` 除 L53 外的其他行（如 L14 `D5`、L81 `D4`）；不改非目标旧卷的 `D3/D3f`；
- 不新增新种子 fuzz（本单未改动检查器与 `jrt` 运行时，仅增文档与绕检单测，未占用 `fuzz_seeds.json` 号段）。

---

### 0.4 失败关闭防线清单（Fail-Closed Checklist）

按工具与测试消费点系统清点：

| 编号 | 消费点 / 入口 | 必做失败关闭防线 | 违例时的确定性信号 |
| :-: | :--- | :--- | :--- |
| **FC-1** | `spec_audit.ts` `ZERO_DEBT_VOLUMES`（无参与 `--json` 双入口） | 纳入全部四卷（`next/07`/`05`/`04`/`03`）；任一卷出现 `D1`/`D2`/`D3`/`D3f`/`D5` 发现或文件缺失时硬失败 | stderr 输出 `[ZERO_DEBT]`（不以 `- ` 开头），退出码 `1` |
| **FC-2** | `next/03` 成熟度与 L2/M6 边界 | 成熟度维持“候选（同步单线程主体已于 Wave 2 闭环验收，完整升格留 v0.4）”；保留附录 B #1–#4/#7/#10/#11 的 L2 实测档与 M6 边界说明且不带 `D5` 触发词；保留 9 条史证 `D4` | 人工与 `spec_audit --json` 核验 `next/03` 受控五维全 `0` 且无误升格 |
| **FC-3** | `next/03` 全部代码块（`fence_extractor` + `spec_audit` `d3`） | 段#0 维持正式 `jenny` 0 诊断；段#1 改为 `text` 脱糖伪代码块，不留 `fragment`、不虚构内部原语桩 | `spec_audit` 对 `next/03` `D3=0, D3f=0` |
| **FC-4** | `s2_8_bypass_tests.ts` 反例静态前置校验 | 每条 `E0208`/`E0213`/`E0215` 绕检反例均先断言 `assert.deepEqual(checkCodes(...), [目标单码])`，防止夹带语法错或被其他诊断码掩盖 | 静检码集合偏离即 `AssertionError` 令 `E20` 变红 |
| **FC-5** | `s2_8_bypass_tests.ts` 近邻正例前置零诊断 + 实值可区分校验（SOP §5 G2 ③） | `E0208`/`E0213`/`E0215` 各自近邻正例均断言 `checkCodes === []`、`outcome.kind === "pass"`、`value === "42"`（非参数直通的运算结果）、`minorKinds === []` | 任一静态诊断或运行偏差即令 `E20` 变红 |
| **FC-6** | `s2_8_bypass_tests.ts` GC 审计双档与策略双轨 | 全部 `S2.8-4` 用例在 `gcAuditMode: "normal"` 与 `"stress"` 双档下实跑（`E0213` 另覆盖 `gcPolicy: "cyclic"` 与 `"rc_only"` + `strictGcCycles`），防止在 `stress` 审计下出现未预期 `GC_AUDIT_*` 或静默漏检 | 任一档位结果与预期违例/故障/通过不符即令 `E20` 变红 |
| **FC-7** | 跨卷链接与四大真值源零漂移 | 不改 `next/00`/`08`/`09`/`10` 与 `library/builtin/`；修订 `next/03`、`README.md`、`defect_ledger.md` 时保证全部相对链接与 `§` 章节引用有效 | `grammar-check`/`diag-check`/`attr-check`/`builtin-check`、`spec_audit` `D1`、`docs_links` 全过 |

---

### 0.5 探针维度与撤回变异计划

- **探针维度**：
  1. `spec_audit` 零债门禁维度：`next/03` 受控五维（`D1`/`D2`/`D3`/`D3f`/`D5`）清零验证，四卷（`next/07`/`05`/`04`/`03`）统一受控；
  2. `E0208` 绕检维度：`heap` 字段移出读（`[READ_MOVED]`）、`String` 字段移出读（`[READ_MOVED]`）、`*g` 解盒释后别名读（`[UAF]`）、`heap?.take()` 近邻正例（`42`）；
  3. `E0213` 绕检维度：成环自身 `drop` 读/写拆空非空 `gc` 槽（`illtyped`；域结束 + 运行中途双触发）、嵌套含 `gc` 字段结构体 `Wrap.drop`（`illtyped`）、成环 `rc_only` 默认与 `--strict-gc-cycles` 环检出（`GC_CYCLE_LEAK_DETECTED`）、无 `gc` 字段 `Res` 包装钩子近邻正例（`42`）；
  4. `E0215` 绕检维度：`as_slice()` + 别名 `clear()` / `push()` 扩容（`[STALE_REF]`）、`as_str()` + 别名覆写（`[UAF]`）、经 `gc` 字段擦除栈 `dyn` + 别名覆写（`RUNTIME_BORROW_VIOLATION`）、§8.4 槽位索引 `for` + `String` 复制近邻正例（`42`）。
- **G4 撤回变异计划（在导出副本上执行，共 4 刀）**：
  - **M1**：向导出副本 `next/03` 注入 `【待 dry-run 裁定】` → 确认 `E15`（`spec_audit.ts` 无参与 `--json`）必红（退出码 `1`，stderr 含 `[ZERO_DEBT]`）；
  - **M2**：将导出副本 `next/03` §8.4 段#1 撤回为 `jenny fragment` → 确认 `E15` 必红（退出码 `1`，`D3f=1`）；
  - **M3**：撤回 `s2_8_bypass_tests.ts` 中 `E0208` / `E0213` / `E0215` 的违例/故障断言（改为断言 `pass`）→ 确认 `E20`（`exec_tests.ts`）必红；
  - **M4**：从 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 移除 `next/03` 并在副本向 `next/03` 注入 `D5` → 确认 `E12`（`spec_audit_tests.ts`）必红。

---

### 0.6 `impact-predict`

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

（本单不修改编译器前端检查器、真值源与 `spec_corpus` 语料，全仓 `.jn`/`.jni` 静态诊断零变化。）

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **维持 `compiler/src/backend/js/corpus.ts` `MEMORY_CODES` 不变，不纳入 `E0208`/`E0213`/`E0215`**：
   - **依据**：`corpus.ts:258–271` 中 `auditDefect` / `soundness` / `rejectedBad` / `rejectedIlltyped` 均不依赖 `MEMORY_CODES`；`MEMORY_CODES` 仅影响 `clean`/`unverified` 被拒单元归类为 `suspectedFalseReject` / `rejectedUnverified`。基线实测 `spec_corpus/{E0208,E0213,E0215}/*-N*` 中 13 条单函数静态反例在无双别名/成环刺激下跑 `clean`（与 Handle/Arena 安全码 `E0335`/`E0227`/`E0322`–`E0329` 同类，后者全部不在 `MEMORY_CODES` 中）；纳入只会虚增 `E23` 疑似误拒数而不增强任何安全检测。三码运行期后果由 `s2_8_bypass_tests.ts` 专门的双别名/成环用例完整锁定。请核对线确认该口径。
2. **`next/03` §8.4 段#1（L544–L563）改为 `text` 伪代码块而非包入虚构函数骨架**：
   - **依据**：交接单 §用户已定 第 2 条明确允许“改为 `text` 伪代码块或包入合法函数骨架”；段#1 内容为编译器降级内部伪代码（含 `__get_unchecked` / `__slot_cap` / `__is_slot_occupied` / `__slot_key_unchecked` / `__slot_val_unchecked` 等非用户态原语），改 `text` 与 `S2.8-2` `next/05` 段#2 处理口径一致，零虚构桩。请核对线确认。
3. **顺手在 `next/03` `L219` 澄清 `03/F-6` 控制块清零措辞，并在 `defect_ledger.md` §C.5 同步已关闭指针行**：
   - **依据**：`03_gc_dry_run.md` L289 `03/F-6` 包含 3 项，前 2 项已随路线 D 重写 §4.1 表关闭，第 3 项指 `next/03 §3.2` L219“仅将 `v` 内部缓冲原地清零”易误读为释放缓冲区内容；改写为“仅将 `v` 源栈槽的控制块原地清零（`buf = NULL, len = 0`，不释放已移交的缓冲区）”属零语义变动的纯文书澄清，使 §A.4 `03/F-6` 标“已修”完全名副其实；§C.5 同步 #5/#6/#8/#9/#13/#14 状态与 `next/03` 附录 B 保持单一文档自洽。请核对线确认。
4. **`spec_gap_ledger.md` `G-05` 状态如实写明“阶段 2 `S2.8` 四卷全清、其余旧卷仍存残留”**：
   - **依据**：交接单 §用户已定 第 2 条明文规定“若 `G-05` 还覆盖其他旧卷残留则写清阶段 2 四卷子项已全清并附准确状态”；基线 `spec_audit --json` 实测除目标四卷外其余旧卷仍存 `D3=13, D3f=26`，故不将整条 `G-05` 虚标为全库关闭，而是写清四卷子项已全清并锁死于 `ZERO_DEBT_VOLUMES`（自检通过，待独立验收），其余旧卷留后续专题清债。请核对线确认。

---

## 需留意事项（告知）

1. **`MEMORY_CODES` 核查与口径**：实际定义位于 `compiler/src/backend/js/corpus.ts:167`（非 `tools/corpus.ts`）；`MEMORY_CODES` 不以“是否为绕检码”划分（`E0310` 已在其中），而是看单函数无双别名/成环刺激下是否容易误拉入 `suspectedFalseReject`。经在 36 条 `E0208`/`E0213`/`E0215` 语料反例上实测并获第 0 步核对线确认，维持 `MEMORY_CODES` 不变，三码运行期后果由 `s2_8_bypass_tests.ts` 独立闭环。
2. **`G-05` 全库残留提醒**：本单完成后 `S2.8` 目标四卷（`next/07`/`05`/`04`/`03`）全部清零并纳入 `ZERO_DEBT_VOLUMES` 硬门禁锁死，但全库其余旧卷实测仍存 **6 处 `✅`/`❌` 混写块**（`core/02`、`core/03`、`core/04`、`next/00`、`next/02`、`next/06` 各 1 处）及 `spec_audit` **`D3=13, D3f=26`** 残留，已如实区分计量写入 `G-05`，留待后续专题盘点清收。
3. **`03/F-6` 措辞连带澄清与 `defect_ledger.md` §C.5 同步**：按第 0 步核对补充 #3（`implementation_sop.md` §4.3 连带修复），已将 `next/03 §3.2` L219 澄清为“仅将 `v` 源栈槽的控制块原地清零（`buf = NULL, len = 0`，不释放已移交的缓冲区）”，同步关闭 `defect_ledger.md` §A.4 `03/F-6`–`F-9`、§C.1 `#6` 并同步 §C.5 `next/03 附录 B` #5/#6/#8/#9/#13/#14 状态格。

---

## 流程摩擦

- **第 0 步已报**：交接单 `docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md` §用户已定 第 3 条要求核查 `tools/corpus.ts` 中的 `MEMORY_CODES`，但仓库中不存在 `compiler/tools/corpus.ts`，实际路径为 `compiler/src/backend/js/corpus.ts`；已通过全仓检索定位真实文件并完成实测核查。
- **编码阶段新增**：无。

---

## 1. 实施记录（G2 先红 → G3 实现 → G4 导出副本自检）

### 1.1 第 0 步核对补充 8 项逐条落地对照

| 核对补充项 | 落地位置与结果 |
| :--- | :--- |
| 1. `MEMORY_CODES` 维持不变并修正口径表述 | 维持 `compiler/src/backend/js/corpus.ts:167` 不变；已在本文 §0.1 第 4 点与“需留意事项”写明 `E0310` 已在 `MEMORY_CODES` 中、`MEMORY_CODES` 不以“是否为绕检码”划分。 |
| 2. `next/03` §8.4 段#1 仅写 `text` + 块前加半句说明；段#0 不动 | [`next/03` L542–L563](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md#L542-L563)：块前加“（以下为编译器内部降级伪代码，`__` 前缀原语非用户可写）”，围栏头改 ```` ```text ````；段#0（L411 `DomNode`）保持 ```` ```jenny ```` 不动。 |
| 3. `next/03` L219 措辞澄清 + `defect_ledger.md` §C.5 只同步状态格 | [`next/03` L219](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md#L219) 澄清控制块清零；[`defect_ledger.md` L468–L477](../../design/specs/tests/defect_ledger.md#L468-L477) 保留编号与优先级前缀，第 13 条写 `L（已关闭：K4，首版不放宽，§8.5）`，第 14 条写 `P2a（已关闭：§7 规则 5 与 L515）`。 |
| 4. `G-05` 区分“14 混写块”与 `D3/D3f` 两种计量如实落态 | [`spec_gap_ledger.md` L29](../../ledger/spec_gap_ledger.md#L29)：只追加状态列，写明 `S2.8` 四卷全清由 `ZERO_DEBT_VOLUMES` 锁死（已修，待验收），并单列四卷外实测 6 处 `✅`/`❌` 混写块（`core/02`、`03`、`04`、`next/00`、`02`、`06` 各 1 处）及 `spec_audit` `D3=13, D3f=26` 残留。 |
| 5. `defect_ledger.md` §A.4 `F-6` / `F-9` 精确引现行原文、不为 `F-9` 增规范句 | [`defect_ledger.md` L86–L89](../../design/specs/tests/defect_ledger.md#L86-L89)：`F-6` 第 (ii) 项精准引 §2.2 L106/L108 与 §4.1“持有位置销毁”；`F-9` 精准引 §8.3 第 2 条、§8.4 `M-K3-04` 段及“双重安全收益”段，未向 `next/03` 新增规范语句。 |
| 6. 绕检断言锁定错误细节与 `drop` 钩子内坐标 | [`s2_8_bypass_tests.ts` L361–L645](../../../compiler/tests/runtime/s2_8_bypass_tests.ts#L361-L645)：`E0213` `illtyped` 均用正则锁定 `期望记录，得到 null` / `gcRefVal 期望 gc 引用，得到 null` + `@<file>:5:` 钩子体内行号；`E0208`/`E0215` 均锁 `[READ_MOVED]`/`[UAF]`/`[STALE_REF]` + 字段/类型名；`E0215` 栈 `dyn` 锁 `RUNTIME_BORROW_VIOLATION` + `Holder#` + 写点行号 `@...:6:`。 |
| 7. `next/03` 全卷零 `D5` 触发词 + L5 仅陈述已验收事实 | 全卷正则 `/🔬\|待拍板\|待裁定\|待\s*dry-run\|待用户裁定/` 实测 `0` 命中；L5 仅陈述 `S2.4`–`S2.7` 与 `D332` 同步单线程主体已验收，明确 M6 异步帧/并发耦合留 `v0.4`。 |
| 8. 撤回变异拆解 M4a / M4b 并记实测退出码与首行 | 见 §1.3 实测表（M1、M2、M3×3、M4a、M4b 全部在 `e5138a05` 导出副本实跑并记录精确退出码与报错首行）。 |

### 1.2 G2 先红实测

在尚未修订 `next/03` 前，先将 `docs/design/specs/next/03_gc_and_managed_heap.md` 纳入 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 与 `spec_audit_tests.ts` 断言并运行：
- `cd compiler && node tools/spec_audit.ts`：退出码 **`1`**，stderr 精确报 **6 条 `[ZERO_DEBT]`**（`L545 [D3f]` 段#1 解析诊断 11 + `L7/L170/L348/L763/L765 [D5]` 5 条）；
- `cd compiler && node tests/surface/run_tests.ts`：退出码 **`1`**（第 31 个真实仓库零债自检用例失败）。

### 1.3 G4 提交态导出副本验证（提交 `e5138a05`）

在独立 `git archive HEAD` 导出副本上执行全量自检：
- **全量回归与清单校验**：`cd "$D/compiler" && node tools/regress.ts && node tools/regress.ts --catalog` → **45 / 45 项通过**（总耗时 280.5s），`--catalog` **310 / 310 ID 一致**；
  - `E1` `grammar-check`、`E2` `diag-check`（144 码 / 28 别名 / 26 panic 名）、`E3` `attr-check`（11 属性）、`E26` `builtin-check`（56 类 / 3 错误 / 50 常量 / 511 方法）：**四项全部零漂移**；
  - `E12` `tests/surface/run_tests.ts`：**31 通过**（含 `next/03` 违例副本与四卷真实仓库零债自检）；
  - `E15` `tools/spec_audit.ts`：退出码 **`0`**，**177 条**（`D1=20, D2=0, D3=13, D3f=26, D4=68, D5=50`），目标四卷 `next/07`/`05`/`04`/`03` 受控五维全部 **`0`**（`next/03` 仅保留 9 条史证 `D4`）；
  - `E19` `typecheck`：**tsc 0 错误**；
  - `E20` `tests/runtime/exec_tests.ts`：**173 passed**（含 `s2_8_bypass_tests.ts` 全部 13 组，其中本单新增 #168–#173 共 6 组，覆盖 `E0208`/`E0213`/`E0215` 全部绕检与近邻正例）；
  - `E23` `ref_exec.ts`：健全性缺陷 **0（内存）/ 0（类型）**、审计缺陷 **0**；`E24` `fuzz.ts --n 1000 --seed 1`：健全性缺陷 **0 / 0**、审计缺陷 **0**；
  - `E37` `state_guard.ts`：src 16/16、runtime 0/0 一致（零新增模块级状态）。
- **导出副本撤回变异实测（共 7 次运行，覆盖 M1 / M2 / M3×3 / M4a / M4b）**：

| 变异编号 | 注入/撤回内容 | 验证项与实测退出码 | 实测报错首行 |
| :-: | :--- | :--- | :--- |
| **M1** | 仅向 `next/03` 末尾注入 `【待 dry-run 裁定】` | `E15` 无参 **exit 1**；`E15 --json` **exit 1**；`E12` **exit 1** | `[ZERO_DEBT] 受控零债卷存在 1 条违例，门禁失败（退出码 1）： \| [ZERO_DEBT] docs/design/specs/next/03_gc_and_managed_heap.md:861 [D5] 未决项未指明登记处` |
| **M2** | 仅将 `next/03` §8.4 段#1 由 `text` 撤回为 `jenny fragment` | `E15` 无参 **exit 1**；`E15 --json` **exit 1** | `[ZERO_DEBT] 受控零债卷存在 1 条违例，门禁失败（退出码 1）： \| [ZERO_DEBT] docs/design/specs/next/03_gc_and_managed_heap.md:545 [D3f] 段#1 解析诊断 11` |
| **M3 (`E0208`)** | 撤回 `s2_8_bypass_tests.ts` `E0208` 违例细节正则匹配 | `E20` **exit 1** | `AssertionError [ERR_ASSERTION]: heap字段移出后别名读 [gcAuditMode=normal] 违例细节不符：[READ_MOVED] 字段 Box.p 已移出 @s28_e0208_heap字段移出后别名读.jn:7:14` |
| **M3 (`E0213`)** | 撤回 `s2_8_bypass_tests.ts` `E0213` `cyc.outcome.kind` 断言（`"illtyped"` → `"pass"`） | `E20` **exit 1** | `AssertionError [ERR_ASSERTION]: 成环Node自身drop读已拆空非空gc字段 [cyclic/normal] 应报 illtyped，实得 illtyped: jrt：期望记录，得到 null @s28_e0213_成环Node自身drop读已拆空非空gc字段.jn:5:18` |
| **M3 (`E0215`)** | 撤回 `s2_8_bypass_tests.ts` `E0215` 栈 `dyn` 故障断言（`"fault"` → `"pass"`） | `E20` **exit 1** | `AssertionError [ERR_ASSERTION]: 栈 dyn 绕检 [normal] 应报 fault，实得 fault: RUNTIME_BORROW_VIOLATION: 写入托管对象 Holder#1 与活跃借用（s28_e0215_dyn_alias_write.jn:12:18，reads=1, write=false）冲突 @s28_e0215_dyn_alias_write.jn:6:3` |
| **M4a** | 仅从 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 移除 `next/03`（不注入 D5） | `E15` **exit 0**（文档干净）；`E12` **exit 1**（第 30 项违例副本自检拦下） | `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /\[ZERO_DEBT\].*03_gc_and_managed_heap\.md.*\[D5\]/.` |
| **M4b** | 从 `ZERO_DEBT_VOLUMES` 移除 `next/03` + 向 `next/03` 注入 `【待 dry-run 裁定】` | `E15` **exit 0**（反证移除后 `E15` 失守）；`E12` **exit 1**（兜底拦截） | `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /\[ZERO_DEBT\].*03_gc_and_managed_heap\.md.*\[D5\]/.` |

---

## 2. 失败关闭防线逐号落点（FC-1 ～ FC-7）

| 编号 | 落点（`文件:行号`） | 核验状态 |
| :-: | :--- | :---: |
| **FC-1** | `compiler/tools/spec_audit.ts:30-35`（`ZERO_DEBT_VOLUMES` 纳入全四卷）、`compiler/tests/surface/spec_audit_tests.ts:246-277`（违例副本双入口 + 真实仓库四卷五维断言） | ✅（M1/M2/M4a/M4b 实测） |
| **FC-2** | `docs/design/specs/next/03_gc_and_managed_heap.md:3-12`（维持候选成熟度、只陈述已验收事实）、`L763-L785`（保留 L2/M6 边界说明，零 D5 触发词） | ✅（全文正则 0 命中） |
| **FC-3** | `docs/design/specs/next/03_gc_and_managed_heap.md:411-425`（段#0 `jenny` 0 诊断）、`L542-L563`（段#1 `text` + 块前非用户原语说明） | ✅（`next/03` `D3=0, D3f=0`） |
| **FC-4** | `compiler/tests/runtime/s2_8_bypass_tests.ts:403-407`（`E0208`）、`L518-L522` & `L566-L570`（`E0213`）、`L641-L645` & `L671-L675`（`E0215`）全部 `assert.deepEqual(checkCodes(...), [目标单码])` | ✅（`E20` 实跑） |
| **FC-5** | `compiler/tests/runtime/s2_8_bypass_tests.ts:424-441`（`E0208` 正例）、`L587-L603`（`E0213` 正例）、`L691-L712`（`E0215` 正例）全部零诊断 + `value === "42"` + `minorKinds === []` | ✅（`E20` 实跑） |
| **FC-6** | `compiler/tests/runtime/s2_8_bypass_tests.ts:409-711` 全部覆盖 `gcAuditMode: "normal" \| "stress"`，`E0213` 覆 `gcPolicy: "cyclic" \| "rc_only"` + `strictGcCycles` | ✅（`E20` 实跑） |
| **FC-7** | `docs/design/specs/next/03_gc_and_managed_heap.md`、`README.md`、`defect_ledger.md` 相对链接 0 断链；四大 `*-check` 零漂移 | ✅（`E1`/`E2`/`E3`/`E26`/`E15` 全过） |

---

## 3. 提交与交付清单

- **第 0 步设计卡**：`79b70911`（`docs/log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md`）
- **实现提交**：`e5138a05`（8 文件，`+437 / -48`）：
  - `docs/design/specs/next/03_gc_and_managed_heap.md`
  - `docs/design/specs/README.md`
  - `docs/design/specs/tests/defect_ledger.md`
  - `compiler/tools/spec_audit.ts`
  - `compiler/tests/surface/spec_audit_tests.ts`
  - `compiler/tests/runtime/s2_8_bypass_tests.ts`
  - `docs/ledger/spec_gap_ledger.md`
  - `docs/design/specs/tests/regression_catalog.md`
- **落地日志与完成汇总提交**：本提交（更新 `docs/log/tasks/T-20261202-s2-8-4-next03-sync-closeout.md` 与 `docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md`）。

---

## 4. 没做 / 交接

- **实现提交号**：`e5138a05`（第 0 步：`79b70911`）；
- **声称达成的验收项**：① `next/03` 同步主体全部滞后清理（`README.md` L53、`next/03` L3/L5/L6/L7/L12/L20/L53/L170/L219/L348/L431/L490/L619/L643/L763/L765/L768/L782/L783、`defect_ledger.md` §A.4 `03/F-6`–`F-9` / §C.1 `#6` / §C.5 同步）；② `next/03` §8.4 段#1 改 `text` 且目标四卷（`next/07`/`05`/`04`/`03`）全部清零并锁入 `ZERO_DEBT_VOLUMES`（`G-05` 四卷子项标“已修，待验收”）；③ `s2_8_bypass_tests.ts` 补齐 `E0208`/`E0213`/`E0215` 6 组绕检与近邻正例（`S2.8-0` 盘点的 5 个绕检缺口全部闭环）；
- **G2 / G4 实测**：G2 先红 `E15` exit 1（6 条 `[ZERO_DEBT]`）、`E12` exit 1；G4 导出副本 `regress` **45/45** 通过、`--catalog` **310/310** 一致、四项 `*-check` 零漂移、M1/M2/M3(×3)/M4a/M4b 撤回变异全部符合预期；
- **修法性质汇总**：**根本解决 3 项**（`next/03` 与跨卷文书同步、`ZERO_DEBT_VOLUMES` 四卷硬门禁收口、`E0208`/`E0213`/`E0215` 绕检测试闭环）、**补丁 0 项**、**临时措施 0 项**（未改 `compiler/src/` 语义/降级/后端，无需跑 `patch_census.py`；无新登记或退役临时措施）；
- **已知未做的内容（有意留后续切片）**：
  - 不将 `next/03` 升格“现行”（留 `v0.4`）；
  - 不翻转 `next/08` 状态列或 `next/07`/`05`/`04` 卷首“现行”（留 `S2.8-Z`）；
  - `G-05` 其余旧卷（6 处混写块与 `D3=13, D3f=26`）留后续专题清收。
- **状态**：🔎 **自检通过，待独立验收**。

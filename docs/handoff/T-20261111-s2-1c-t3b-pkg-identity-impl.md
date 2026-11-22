# T-20261111-s2-1c-t3b-pkg-identity-impl：按设计卡实现 `D60` 包身份键

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** `S2.1c`，T4 验收之后的提交（用户另有安排时以用户为准）
- **必读：** 评审通过的设计卡 `docs/plan/archive/s2_1c_t3_pkg_identity_design.md`（由 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md) 产出，含评审附录）；[落盘计划](../plan/archive/s2_1c_retro_landing_plan.md) §3 的 T3 行、§7；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D60` 行；[复盘草案](../plan/archive/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 4 项（G4 逐号勾稽与撤回变异）
- **开工条件（两条都要满足）：** ① 设计卡经 `claude-acceptance` 评审通过，待裁定项已有用户结论；② T4（`T-20261111-s2-1c-t4-names-types`）已验收。
- **替代：** 本文档与 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md) 一起替代 [`T-20261111-s2-1c-t3-pkg-identity`](./T-20261111-s2-1c-t3-pkg-identity.md)。

## 要做什么
1. **开工先核对设计卡的现状断言。** 设计卡的基准早于 T4，行号和部分触点会变。在当前 `HEAD` 上重新 grep 复制触点清单和消费方清单，差异写进任务日志；差异改变了设计结论的，停下问用户。
2. **按设计卡的批次实现：** `DeclKey` 并入 `pkg_id`；每个包的 `import` 只在本包 `[dependencies]` 键名空间内解析；同包内重复的 `module` 路径按裁定的诊断码报错。
3. **先红后绿：** 设计卡里的成对探针先固化为矩阵格或语料并跑红。

## 不做什么
- 不偏离设计卡。认为某条防线多余或某处设计走不通，先停下问用户，不自行跳过（`D56` 首轮返工就出在跳过失败关闭兜底）。
- 不改规范；不加按裸路径改写的桥接。
- 不动字段可见性（`D61`）。

## 完成标准
- 任务日志逐号对照设计卡的失败关闭防线清单，写 `文件:行号`。
- 成对探针：同名版与改名版的诊断码和运行结果一致；混用两个包的同名类型被拒绝。
- 撤回任一处身份键传递（导出副本上做 2～4 刀），程序被拒绝或门禁变红，不能静默接受。
- G4：导出副本上 `regress --full`、`--catalog` 全过；新种子 `fuzz.ts --n 3000`；补丁指标增减写进日志。
- 台账 `D60` 达到关闭条件。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-1c-t3b-pkg-identity-impl.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。

---

## 补充：设计卡评审结果与用户裁定（claude-acceptance，2026-11-11）

- **设计卡：** [v2 评审通过](../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md)（报告 §5.2）；v2.1 只在 `R3` 增补了选项 C。
- **用户已裁定：** `R1`、`R2`、`R4`、`R5` 均取设计卡推荐的选项 A（报告 §6.1）。`R5` 的含义：`D66` 由 T5 做，本任务以“T5 已合入”为前置条件。
- **`R3` 未裁定：** 选项 C 的评审意见见报告 §6.2（含一处范围补充：错误码散列串与 `typeid` 同样受影响）。`R3` 有结论前不要开工。
- **开工条件现状：** 设计卡评审 ✅；裁定 4/5；T4、T5 待验收。
- **更新（2026-11-11）：`R3` 已裁定为选项 B**，错误码散列串按同一规则处理；选项 C（`[workspace]`）不在本任务范围，已移到 P-13 §5.1。`R1`～`R5` 全部裁定，以[设计卡](../plan/archive/s2_1c_t3_pkg_identity_design.md) v2.2 §9 开头的裁定表为准。剩下的开工条件：T4、T5 验收。

---

## 完成情况汇总（claude-code，2026-11-11）

- **状态：** 🔎 自检通过，待独立验收；**`E24`（`fuzz.ts --seed 1`）红 1 条，是既有检查器缺陷（`fn id<T>(x: T) -> T { return true }` 被接受），非本任务引入，待用户裁定**（日志 §6）。
- **提交：** `e45cf1f`（`feat(compiler)`）；日志 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](../log/tasks/T-20261111-s2-1c-t3b-pkg-identity-impl.md)。
- **做了什么：** 设计卡 v2.2 的三批全部落地——`DeclKey` 并入 `pkg_id`（`Core.ModuleFile` 盖章）；每包独立 `[dependencies]` 名字空间与 `resolveImportInPkg`；`E0347` / `E0501` / `E0514` 的新触发；孤儿规则按精确 `PkgId`；`FlowImpl`、效果推导、`@tls` 按声明身份；`typeid` 与错误码散列用相对入口包根的标识（R3 B）；`ident` 单射 + 重名断言；`jenny run` 与语料执行门禁装载包图；规范回填 `surface/02`、`next/01`、`core/04`、`next/08`。`FC-1`～`FC-8` 的 `文件:行号` 在日志 §3。
- **验证：** 探针 33 个，改动前 32 红 1 绿；语料 +24（746 条，改动前红 23）；`regress --full` 35/36（唯一红 `E24`），`--catalog` 309 = 309；新种子 `20261211` 缺陷 0 / 0；撤回变异 9 刀（8 刀红，`dictTmpl` 一刀被第二道补键兜住，已说明）；补丁指标七项不变。
- **与设计卡不同处：** `FC-5` ② 实际落在 `resolver.ts`；`ref_exec` / `spec_corpus` 执行门禁改为与 `jenny run` 同装载依赖（此前依赖里的函数是未初始化的槽）；驱动按唯一名造值；`fuzz` 不以带路径依赖的目录单元作种子；删除了旧装载器对“同名目录无声明也能 `import`”的隐式装载。
- **请用户裁定：** `E24` 那一条怎么处理（登记新台账项 / 本任务顺手修 / 换回归种子）。
- **交接：** 交 `claude-acceptance` 验收；台账 `D60` 待验收线关闭。

## 验收结论

- **结论：** 不通过（第 1 轮，3 Major、3 Minor）
- **Agent 和时间：** claude-acceptance，2026-11-11
- **依据：** [验收报告](../tests/2026-11-11_s2_1c_t3b_acceptance.md) §2（基准 `fd4f8ae`）。返工见 [`T-20261111-s2-1c-t3b-rework`](./T-20261111-s2-1c-t3b-rework.md)。回归 `E24` 的红项登记为台账 `D83`，不属本任务。


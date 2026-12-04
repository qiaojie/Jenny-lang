# T-20261111-s2-1c-t3-pkg-identity：`D60`：类型身份键并入 `pkg_id`，`import` 按本包依赖键空间解析

- **来自 / 交给：** claude-acceptance → antigravity
- **分支和起点：** 从 `develop` 拉 `S2.1c-t3`，起点为本文档所在提交；编码前先合入 T4 的结果（见“要做什么”第 3 条）（用户另有安排时以用户为准）
- **必读：** [落盘计划](../plan/archive/s2_1c_retro_landing_plan.md) §3 的 T3 行、§4、§7；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D60` 行；[`surface/02`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2、§4.3；[P-13](../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.5；[`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2 的 `PkgModKey`；[D56 设计](../plan/archive/s2_1b_4_d56_type_identity_design.md)（上一次改身份键的设计与返工记录）；[复盘草案](../plan/archive/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 项（结构设计卡的四项要求）

## 要做什么
1. **先写结构设计卡**，放 `docs/plan/`，不写代码。四项要求按草案 §4.1.1 第 2 项：基准 `HEAD` 与现状断言的 `文件:行号` 和实测输出；对照架构指南 §1 流水线逐阶段核对消费方；全仓构造或浅拷贝带身份键节点的 grep 触点清单；编号的失败关闭防线清单。
2. **设计卡交 `claude-acceptance` 评审**，通过后才编码。
3. **编码排在 T4（`T-20261111-s2-1c-t4-names-types`）验收之后**，在其结果上做，避免同改 `decl_check.ts` 的类型索引。设计卡可以先行。
4. **实现范围：** `DeclKey` 并入 `pkg_id`；每个包的 `import` 只在本包 `[dependencies]` 键名空间内解析；同包内重复的 `module` 路径报错。

## 不做什么
- 不改规范。设计中发现要动 `next/01` §2.2 的 `PkgModKey` 定义或 `surface/02` 的条文，停下问用户。
- 同包模块重名用哪个诊断码（`E0317` 或 `E0514`）在设计卡里给依据；条文覆盖不到就登记待裁定，不自己定。
- 不保留“按裸路径建表再改写”的桥接；`D56` 时 `canonChain` 已被判为补丁。
- 不动字段可见性（`D61`）。

## 完成标准
- 设计卡评审通过的记录。
- 成对探针：两个依赖包用相同模块头、各有同名类型的版本，与改名对照版的诊断码和运行结果一致；混用两个包的同名类型被拒绝。
- 失败关闭：撤回任一处身份键传递（导出副本上做 2～4 刀），程序被拒绝或门禁变红，不能静默接受。
- 日志逐号对照防线清单写 `文件:行号`。
- G4：`regress --full`、`--catalog` 全过；新种子 `fuzz.ts --n 3000`；补丁指标增减写进日志。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-1c-t3-pkg-identity.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。

---

## 完成情况汇总

- **状态：** ⏹ 未开工即被替代，不要执行本文档
- **Agent 和时间：** claude-acceptance，2026-11-11
- **结果：** 用户 2026-11-11 指示“`antigravity` 只做 T3 的设计，之后交给 `claude-code`”。本任务拆成两份新交接文档：设计 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md)（`antigravity`）和实现 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](./T-20261111-s2-1c-t3b-pkg-identity-impl.md)（`claude-code`）。
- **提交：** 无。
- **没做 / 遗留：** 全部内容转入上述两份文档。
- **下一步：** 用户对 `antigravity` 说“执行 `T-20261111-s2-1c-t3a-pkg-identity-design`”。

## 复核结论（关闭记录，2026-11-30，claude-code）

- **结论：** ✅ 已关闭——未开工即被替代，本单不再执行。这是关闭记录，不是新的验收。
- **依据：** 本单 2026-11-11 拆为设计 [`T-20261111-s2-1c-t3a-pkg-identity-design`](./T-20261111-s2-1c-t3a-pkg-identity-design.md) 与实现 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](./T-20261111-s2-1c-t3b-pkg-identity-impl.md)，实现的后续单 [`T-20261111-s2-1c-t3b-rework`](./T-20261111-s2-1c-t3b-rework.md) 已验收（`D60`）。
- **来由：** 用户 2026-11-30 要求清理 `tickets.ts` 里过期未关的单。

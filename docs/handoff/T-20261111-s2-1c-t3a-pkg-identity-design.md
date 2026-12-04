# T-20261111-s2-1c-t3a-pkg-identity-design：`D60` 包身份键的结构设计卡（只做设计）

- **来自 / 交给：** claude-acceptance → antigravity
- **分支和起点：** `develop`，本文档所在提交（用户另有安排时以用户为准）
- **必读：** [落盘计划](../plan/archive/s2_1c_retro_landing_plan.md) §3 的 T3 行、§4、§7；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D60` 行；[`surface/02`](../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2、§4.3；[P-13](../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.5；[`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §2.2 的 `PkgModKey`；[D56 设计](../plan/archive/s2_1b_4_d56_type_identity_design.md)（上一次改身份键的设计、三轮评审与返工记录）；[复盘草案](../plan/archive/s2_1_retrospective_and_improvement_draft.md) §4.1.1 第 2 项（结构设计卡的四项要求）
- **替代：** 本文档与 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](./T-20261111-s2-1c-t3b-pkg-identity-impl.md) 一起替代 [`T-20261111-s2-1c-t3-pkg-identity`](./T-20261111-s2-1c-t3-pkg-identity.md)。用户 2026-11-11 指示：`antigravity` 只做 T3 的设计，之后交 `claude-code` 实现。

## 要做什么
写一份结构设计卡，放 `docs/plan/archive/s2_1c_t3_pkg_identity_design.md`。设计目标是三件事：`DeclKey` 并入 `pkg_id`；每个包的 `import` 只在本包 `[dependencies]` 键名空间内解析；同包内重复的 `module` 路径报错。

设计卡的四项要求（草案 §4.1.1 第 2 项）：

1. **基准与现状：** 卷首写基准 `HEAD` 短哈希。每条现状断言附该提交下的 `文件:行号` 和实测输出（`jenny check` / `run` 的命令与结果），不凭记忆描述。`D56` 设计 v1 就是因为现状描述与代码不符被退回的。
2. **消费方核对：** 对照 [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1 的流水线逐阶段列出读写身份键的位置，确认没有平行表或按裸路径建的第二张表。
3. **复制触点清单：** grep 全仓构造或浅拷贝带身份键节点的位置，逐处写保留策略。
4. **失败关闭防线清单：** 逐条编号，写明缺键或认不出的分支报什么诊断或抛什么断言，不能落进 `external` 放行。

另外要写：

- 分几批提交，每批改什么、怎么验证；
- 验收用的成对探针设计（两个依赖包用相同模块头、各有同名类型的版本，与改名对照版）；
- 待裁定项，一次列完，每项给建议。同包模块重名用哪个诊断码（`E0317` 或 `E0514`）在这里给依据；条文覆盖不到就列为待裁定。

## 不做什么
- **不写编译器代码**，不改规范、语料。实现由 `claude-code` 按 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](./T-20261111-s2-1c-t3b-pkg-identity-impl.md) 做。
- 不替用户裁定。设计中发现要动 `next/01` §2.2 的 `PkgModKey` 定义或 `surface/02` 的条文，写进待裁定项。
- 不设计“按裸路径建表再改写”的桥接方案；`D56` 时 `canonChain` 已被判为补丁。
- 不涉及字段可见性（`D61`）。

## 完成标准
- 设计卡四项齐全，现状断言都能在基准提交上复现。
- T4（`T-20261111-s2-1c-t4-names-types`）会改 `decl_check.ts` 和 `resolver.ts`。设计卡写明它依赖的行号在 T4 之后需要实施方重新核对的部分。
- 交 `claude-acceptance` 评审；评审意见附在设计卡后面，修订到通过为止。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261111-s2-1c-t3a-pkg-identity-design.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立评审”。告诉用户结果，下一步交 `claude-acceptance` 评审设计卡。


---

## 完成情况汇总

- **状态**：v2 已获 `claude-acceptance` 第 2 轮评审通过（`d4aaeac6`）；v2.1 已按用户指示增补 §9 `R3` 选项 C，待用户对 `R1`～`R5` 裁定
- **基线提交 / 设计卡提交**：`develop` @ `d1bc7799` → v1 `217540e5` → 第 1 轮评审 `fecfb76c` → v2 `f322d0fd` → 第 2 轮评审通过 `d4aaeac6`（[`2026-11-11_s2_1c_t1_t2_t3a_acceptance.md`](../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md) §5.2）→ **v2.1 `ef91e9ac`**
- **交付物**：
  1. 结构设计卡 v2：[`docs/plan/archive/s2_1c_t3_pkg_identity_design.md`](../plan/archive/s2_1c_t3_pkg_identity_design.md)（完整覆盖 [`implementation_sop.md`](../rules/implementation_sop.md) §4.2 四项要求，并逐项闭环第 1 轮独立评审 4 项 Major `T3a-M1`～`M4` 与 4 项 Minor `T3a-m1`～`m4`：修正 `C2`/`C3`/`C6` 源码逐字引文与改法、`gen.ts` `ident` 改为逐字符可逆单射转义 + `FC-8` 重名断言、显式排他校验依赖别名冲突 `E0514`、补齐同源菱形汇聚 / `error` / `dyn` 三组验收探针、防泄漏渲染 `?` 未装载键、补 `stampModuleIdentity` 同值幂等断言、扩充 §7 为 `T2`/`T4`/`T5` 漂移与交集全表、将待裁定项由 `R1`～`R3` 扩充至 `R1`～`R5`，文末附 `附录 R` 处置对照表）。
  2. 任务日志：[`docs/log/tasks/T-20261111-s2-1c-t3a-pkg-identity-design.md`](../log/tasks/T-20261111-s2-1c-t3a-pkg-identity-design.md)。
- **范围确认**：严格遵守“只做设计”边界，未修改任何编译器源码、现行规范、生成物或测试语料。
- **下一步建议**：交 `claude-acceptance` 复评 [`docs/plan/archive/s2_1c_t3_pkg_identity_design.md`](../plan/archive/s2_1c_t3_pkg_identity_design.md) v2（`f322d0fd`），并请用户对 §9 的 5 项待裁定项 `R1`～`R5` 一次拍板后，交 `claude-code` 执行 [`T-20261111-s2-1c-t3b-pkg-identity-impl`](./T-20261111-s2-1c-t3b-pkg-identity-impl.md)。

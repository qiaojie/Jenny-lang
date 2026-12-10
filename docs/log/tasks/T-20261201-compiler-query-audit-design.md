# T-20261201-compiler-query-audit-design：起草编译器内建语义查询、安全/性能审计与模块级增量缓存架构设计

- **Agent：** agy-design
- **状态：** ✅ 已完成（架构设计 `v1` 待评审论证）
- **来源：** 用户对话直接指派（统一收敛 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §5、[`baml_agent_toolchain_and_compiler_engineering.md`](../../research/baml_agent_toolchain_and_compiler_engineering.md) 与 [`static_dynamic_program_analysis_and_convergence_survey.md`](../../research/static_dynamic_program_analysis_and_convergence_survey.md)）
- **分支和起点：** `develop`，`355adc6e`（先行解决 `ef362225` 变基中 `MEMORY.md` 与 `todo.md` 冲突并完成 autostash 恢复）

## 做了什么

1. **解决 `develop` 变基冲突**：合并主线 `S2.6-2a`/`2b`/`S2.6-3`（`ef362225`）与 `P-36`、`Orch-Std-2b`/`3` 在 [`MEMORY.md`](../../../MEMORY.md) §1 及 [`todo.md`](../../plan/todo.md) 上的更新，更新变基后提交短哈希并无损恢复工作区 autostash。
2. **起草 [`compiler_query_and_audit_design.md`](../../design/tools/compiler_query_and_audit_design.md)（`v1` 初稿）并同步 [`todo.md`](../../plan/todo.md) §4.5**：
   - 确立 `QuerySession`“一核四镜”功能架构（`contract` 契约/Crosswalk/谓词预言机/去噪 AST、`structure` 调用图/死 `pub`/认知复杂度/PDG 最小割、`safety` TCB 用户担保区/`@safe` 故障面/能力因果链、`perf` 守卫与边界消检 `SiteReport`/隐式成本/Padding 布局/静动态联合降域顾问），承接规范长期挂账 [`AX-L-7`](../../design/specs/tests/32_axiom_round1_consolidation.md)、`core/00` §2.3 与编译器台账 [`D130`](../../ledger/compiler.md#d130)；
   - 针对超大规模代码库设计 **Tier 0～Tier 3 四级按需延迟计算金字塔**（单模块深层查询复杂度恒为 $O(|M|)$，与全仓模块总数脱钩）、`.jenny-cache/` 分片布局、**两级 Merkle 键 + 无 Span 接口语义哈希（Early Cutoff）**、`builtin + std` 冻结基底快照及 `regress.ts` 常驻**缓存诚实预言机**；
   - 规划 Phase A / B / C 三步渐进实施路线与 `Q1`～`Q7` 待评审论证决策表。

## 提交

- `863e24bb`：`[agy-design] docs(plan): 起草编译器内建语义查询、安全/性能审计与模块级增量缓存架构设计（compiler_query_and_audit_design v1：一核四镜、四级延迟计算金字塔与无 Span .jnsum 分片缓存）并同步 todo §4`

## 验证

- **变基与工作区完整性**：`git rebase --continue` 9/9 提交全量干净落定，`jenny.code-workspace` 保持原样未暂存。
- **相对路径链接检查**：校验 `compiler_query_and_audit_design.md`、`todo.md`、`MEMORY.md` 与本任务日志的全部相对链接目标存在且零 `file://` 绝对路径。
- **门禁钩子校验**：`git commit` 触发 `pre-commit` / `commit-msg` 钩子全过。

## 没做 / 交接

- 按“定案前不改现行规范与编译器”原则，未修改任何 `compiler/` 源码或现行规范卷。
- 下一步待对 [`compiler_query_and_audit_design.md`](../../design/tools/compiler_query_and_audit_design.md) §7 `Q1`～`Q7`（及关联提案 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)）进行评审与拍板后，优先拆出 Phase A（Tier 0 倒排索引 + `contract` 视角）实施单。

## 需留意事项（告知）

- Phase C 消检 `SiteReport` 建议待主线 `S2.6-3`（共用降级层全量接入 `gen.ts`/`run.ts`）与轨 B `JrtProfiler` 合入后统一挂接在中立/降级层，确保 `jrt` 与后续 C99 后端共用同一套消检审计 Schema。

## 流程摩擦

- 无。

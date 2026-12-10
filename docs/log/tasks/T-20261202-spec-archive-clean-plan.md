# T-20261202-spec-archive-clean-plan：盘点全仓待裁定事项与 37 份提案状态，拍板 `v0.2-working-specs` 四步归档重排方案及 Wave 3 决策包

- **Agent：** agy-code
- **状态：** ✅ 方案、交接单与全部拍板结论已落盘校验（待用户指示提交）
- **来源：** 用户对话直接指派
- **分支和起点：** `develop`，`b6bd34cf`

## 做了什么

1. **确立 `v0.2-working-specs` 归档与正式规范章节重排誊清四步路线（[`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) + [`T-20261202-spec-archive-v02.md`](../../handoff/T-20261202-spec-archive-v02.md)）**：
   - 实测全仓外部规范引用分布（约 850+ 处位于历史记录目录 vs 约 70 处位于现行活入口与编译器脚本），确立**“历史记录链接一次性全部改指 `archive/v0.2-working-specs/specs/` + 新正式规范摆脱 `core/surface/next` 自由重排章节 + 旧目录原位托底保门禁全绿 + 最后活入口切流删旧目录”**四步路线；
   - 落盘用户 2026-12-02 拍板的 `SC-Q1=A`（`docs/design/archive/` 已入库文件永久禁改删，仅对 `docs(archive)` 放行新增子目录与 `--into-archive` 改链）、`SC-Q2=A`（剥离 `P-03`/`P-05` 小尾巴后连同 18 份完结/撤回提案共 **20 份**整批归档）、`SC-Q3=B`（涵盖现行 15 卷 + `next/03` 同步主体）；
   - 论证最佳排期窗口：**紧接 `S2.8-Z` 与 `Builtin-Prep-3` 双双合入之后启动**，以纯文档轨与代码轨的 `Slice C` / `Orch-Std-4` 零冲突并行推进，**在 `M0.2.3` C99 原生后端主体铺开前完成切流收官**。
2. **同步落盘同批拍板的 Wave 3 全部待决策项**：
   - [`s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) §4.1：`Q1=A, Q2=A, Q3=A, Q4=A, Q5=A, Q6=B, Q7=A(含 ARENA_STALE_ACCESS), Q8=A(含已升格卷硬门槛), Q9=B(5 条红牌在 S2.8-Z 前清零)` 及 §3 拆单顺序确认；
   - [`compiler.md`](../../ledger/compiler.md) `#d342`：拍板方案 A（消费位壳臂尾缺 `own` 报 `E0211`，`return` 壳臂尾对齐 `return r1` 免写 `own` 置 `Moved` 并走 $\phi$-Join）；
   - [`T-20261202-fuzz-gc-fault-ops.md`](../../handoff/T-20261202-fuzz-gc-fault-ops.md)：确认开跑前 3 项开关并移除未确认拦截标记；
   - [`todo.md`](../../plan/todo.md)：同步 §1、§3（含切片 C 四单拆法确认）、§4.4（轨 B `A1` 已合入 `9d8ca16d`）、§5（`G-46` 追认与 `E16x` 验收降频确认）。

## 验证

- 运行相对链接核验脚本检查全部 6 份新增/修改文档：`broken = 0, nonPortable = 0`。
- 核验 `compiler.md` diff 仅在 `D342` 卡片末尾追加 1 行状态轨迹（严守只追加铁律）。
- 运行 `node tools/tickets.ts --active-only` 确认活跃工单列表正常。

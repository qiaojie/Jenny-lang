# T-20261114-s2-2-2-fence-provenance-design：`rcheck` 围栏 guard 来源（`D108` / `D110`）结构设计卡

- **日期**：2026-11-14
- **执行 Agent**：`antigravity`
- **分支与基准**：`S2.2`（基线 `HEAD = 067ddf4f`，`compiler/` 与 `docs/design/` 同 `264bebb0`）
- **交接单**：[`docs/handoff/T-20261114-s2-2-2-fence-provenance-design.md`](../../handoff/T-20261114-s2-2-2-fence-provenance-design.md)
- **产物**：[`docs/plan/archive/s2_2_2_fence_provenance_design.md`](../../plan/archive/s2_2_2_fence_provenance_design.md)
- **状态**：🔎 自检通过，待独立评审

## 1. 做了什么

1. **基线核查与活体探针复现（`HEAD = 067ddf4f`）**：
   - 逐字核对 [`next/05`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §3.5、§4.2、§5.1、§5.2、§6（条件 4、5 与 A-12）、§7 与 [`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0202`/`E0227`/`E0326`/`W0201` 条文，并在设计卡 §1.1 附原文摘录。
   - 逐行定位 `sema/check.ts`、`core/ast.ts`、`core/lower.ts`、`verify/decl_check.ts`、`verify/borrow_cfg/{ir,build,types}.ts`、`verify/ownership_checker.ts` 的现状行号，用 `node compiler/src/jenny.ts check <探针>` 实测复现第 2 轮验收报告 §2 各类漏判、叠加 `W0201` 与 `D110` 路径锁现状，用 `python docs/tests/patch_census.py compiler` 实测记录补丁指标基线（`S=49, F=21, T=6, R=262, W=102, K=35, G=9`）。
2. **完成交接单五项前置可行性核查与隐藏盲区挖掘**：
   - 证实 `coreOf(file)` `WeakMap` + `sema/check.ts:133 → 148` 执行次序保证 `RcheckGuard` 在 `ownership_checker` 运行前必已写入 `BcExpr.src.coerce`；
   - 揪出当前 `borrow_cfg/build.ts:964–970` 把 `RcheckStmt` 混入 `island` 的双重隐患（丢失围栏边界 + `island` 克隆还原外层栈吞掉围栏内对外层绑定的移动与来源修改），设计 `BcStmt.fence` 直接在现场栈走 `checkBlock` + 单调水位 `fenceSeq`，给出围栏外位置充要条件 `(dst.isParam && dst.mode === "mut") || dst.seq < src.fenceSeq`；
   - 查清管道 `|>`（已降为 `call + own`）、载体 `own self` 接收者（`checkReceiver` `mode === "own"` 漏调 `noteGuardOwnArg`）、全模式与 `for` 绑定（统一汇聚于 `checkBind` 的 `borrow` 分支）以及 `E0227` 诊断 `span`/文案一致性；
   - 额外补齐 `effTyOf`（兼容 `ResultLift` 叠在 `RcheckGuard` 之后的情形）、`guardSources` 19 种 `BcExpr` 静态穷尽分派（补 `closure`、`field`、`index`、`coalesce`、`seq("??")`、`branch` `fallthrough`、`arrlit.fill`）、`cloneOf`/`phiMoved`、循环跨迭代回边不动点、闭包一等载体锁保持及 `[mut box]` 内岛回写、闭包 `return`/`mut` 形参洗白封堵。
3. **按 SOP §4.2 完成结构设计卡全部必含章节（[`s2_2_2_fence_provenance_design.md`](../../plan/archive/s2_2_2_fence_provenance_design.md) §1～§9）**：
   - §1 基准哈希、规范逐字摘录、精确 `文件:行号` 与 CLI 实测输出；
   - §2 单一来源 + `borrow_cfg` 状态流转完整设计；
   - §3 对照 `compiler_architecture_guide.md` §1 四阶段逐模块消费方核对（确认零平行表、零裸名副表、零新增模块级可变状态）；
   - §4 全仓 `coerce`、`BcExpr`、`Binding` 构造与 `{ ... }` 浅拷贝触点清单及保留策略；
   - §5 编号的失败关闭防线清单 `FC-1`～`FC-8`；
   - §6 四维验收矩阵，将报告 §2 全部 15 行与 `results.tsv` 全部 22 个 `❌`、3 个 `待裁定`（`b01`～`b03`）及 `d06` 多叠警告逐一映射到矩阵格；
   - §7 `D110` 锁粒度单点决策及选项 A / B 各自的精确代码、语料（`E0202-P13.jn` `fn sibling`）与规范（`next/05` §4.2、§6 条件 4、§7）改动点；
   - §8 分批实施（Batch 0 G2 先红 → Batch 1 统一状态机落地与 `decl_check` 平行判定同批退役）、`impact_scan.ts` 零丢格硬判据、`patch_census` 预期净减（`W -1`）与 4 刀撤回变异；
   - §9 待用户裁定项汇总（`R1`/`D110`、`R2`、`R3`）及建议。

## 2. 自检验证

- **范围与工作区边界检查**：未改动任何编译器代码（`compiler/`）、规范（`docs/design/specs/`）或语料；未触碰工作区原有的未暂存文件 `jenny.code-workspace`。
- **文档链接检查**：对本任务 3 份文档执行全量 Markdown 相对链接解析校验，全部目标文件均存在（0 断链、0 仓内 `file://` 链接）。

## 3. 没做 / 交接

- 按交接单要求，本任务只做结构设计卡，未编写编译器或测试用例代码，未替用户裁定 `D110`（`R1`）及 `R2`、`R3`。
- **下一步**：交 `claude-acceptance` 对照基准 `HEAD` 独立评审 [`docs/plan/archive/s2_2_2_fence_provenance_design.md`](../../plan/archive/s2_2_2_fence_provenance_design.md)，并请用户裁定设计卡 §9 的 `R1`～`R3`；评审通过且用户确认后另派实现（默认 `claude-code`）。

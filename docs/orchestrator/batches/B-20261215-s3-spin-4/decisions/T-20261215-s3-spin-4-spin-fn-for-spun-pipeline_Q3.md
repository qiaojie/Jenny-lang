# T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 决策单 Q3：预测外影响 · 排查确认 PREFLIGHT 的 E50 唯一失败项为最新合并进来的 origin/develop（172c6f66f）

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-s3-spin-4
- 任务：T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 排查确认 PREFLIGHT 的 E50 唯一失败项为最新合并进来的 origin/develop（172c6f66f）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline @ f2c3e77c

## 2. 完整背景与具体现象

本单（S3-Spin-4）返工轮已完成并在 `6b0548fd7` 上 52/52 自检全绿后进入 PREFLIGHT；但 PREFLIGHT 自动合并最新 `develop`（`172c6f66f`，含刚合入的 `d04848f0c` = `T-20261215-d487-mono-isize-headkey`）后，`E50`（`c99_diff.ts`）在 clang 与 GCC 两档均出现 1 项失败（其余 51/52 项回归及 `E50` 其余 87+4 项用例全绿）。排查确认唯一失败项为 `D487` 新增的 `G5:D487-isize-usize-headkey`，在纯 `origin/develop`（`172c6f66f`）导出副本上 1:1 复现失败，与本单 `S3-Spin-4` 无关。原因是 `D487` 在 `aarch64` 宿主（`has32 === false`）验收通过，未触发 `compiler/tools/c99_diff.ts:3331` 的 `alsoBits32Native: has32` 32 位双端分支；而当前 `x86_64` 宿主支持 32 位原生编链（`bits32_native=NATIVE_OK`），触发了 32 位 `jrt` 运行，直接命中 `D487` 验收报告 §5 #4 与 `docs/ledger/compiler.md` 已登记的开放台账 `D488`（32 位 `jrt` 将 `isize`/`usize` 写死为 64 位）。因修改 `G5:D487` 门禁或修复 `D488` 均超出本单范围，按规则停下请项目负责人拍板。

## 3. 实测证据与影响面

1. 宿主架构 `x86_64`（`bits32_native=NATIVE_OK`），对 `origin/develop`（`172c6f66f`）执行 `git archive` 只读导出并运行 `cd compiler && node tools/c99_diff.ts --filter D487`：退出码 `1`，报错 `FAIL [G5:D487-isize-usize-headkey] jrt 运行 g5_d487_isize_usize_headkey.jn::main 异常状态 kind=illtyped: jrt：整数 isize 不能隐式进入 i32 @:50:29`（与本分支合并后 PREFLIGHT 报错完全一致）。2. 对应源码：`compiler/tools/c99_diff.ts:3235-3331`（由 `d04848f0c` 合入），第 3331 行设置 `alsoBits32Native: has32`；对应台账与历史证据：`docs/ledger/compiler.md` `### D488` 与 `docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance.md` 第 73、81 行明确记载 `D487` 在 `aarch64` 宿主跳过 32 位原生实跑，且 32 位 `jrt` 存在开放缺陷 `D488`（`isize` 传 `i32` 形参必报 `illtyped`）。3. 本单范围实测：合并后 PREFLIGHT 中 `E5`–`E49`（含 `E49` 22/22、`E23`/`E24` 健全性缺陷 0/0、`E40` 0 违规）、`E51`（30/30）、`E52`（75/75）及 `E50` 其余 87+4 项（含本单 `G8:spin_template:all_features` 64/32 位）均全绿，本单 42 格留出探针 42/42 通过、`spec_corpus --cross-check` 3588×5 差异 0。

## 4. 备选方案详细对比

- **暂停本单，先在 develop 上单独修复 G5:D487 的 32 位开关（或修完 D488）再恢复本单重跑预检（推荐）**（选项 A）：优点：严守 S3-Spin-4 范围零越界，且同步修复 develop 在 x86_64 宿主的 E50 基线红灯，不阻塞后续其他批次；缺点：需先在 develop 落地一个小修复提交再恢复本单。
- **授权本单在 compiler/tools/c99_diff.ts:3331 顺手将 G5:D487 的 alsoBits32Native 改为 false（注明受 D488 阻塞）后重跑 verify 进验收**（选项 B）：优点：1 行改动最快让 S3-Spin-4 通过 PREFLIGHT 进入独立验收；缺点：越出本单原范围顺手改动 D487 测试开关（需作为关联 D488 的临时门禁调整登记，待 D488 修复后恢复为 has32）。
- **扩大本单范围，同批根治开放台账 D488（为 32 位 jrt 补齐 isize/usize 字长建模）**（选项 C）：优点：一步根治 D488，使 G5:D487 在 x86_64 32 位原生双端全绿；缺点：大幅扩大 S3-Spin-4 范围并触碰 compiler/runtime/jrt.ts，显著拉长周期并延迟 P-16 / P-29b 起跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-s3-spin-4/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-s3-spin-4-spin-fn-for-spun-pipeline --choice A --note "简短说明"

## 拍板记录

- 选择：retry（resume）
- 说明：人工 retry
- 拍板人：human，2026-12-16 02:34:33 +09:00

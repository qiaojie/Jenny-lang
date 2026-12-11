# T-20261211-s0-slice-ops · 决策单 Q2：规范裁定 · 编码器上报 CONTEXT_GAP，请裁定

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261211-s0-slice
- 任务：T-20261211-s0-slice-ops · 编码器上报 CONTEXT_GAP，请裁定
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261211-s0-slice-ops @ 700410c9

## 2. 完整背景与具体现象

std_factory 编码环主编码器（primary-claude-sonnet-high-rework1）诚实中止并上报上下文/契约问题：[CONTEXT_GAP] 缺少上一版 library/std/slice/ops.jn 源码，无法满足“其余 17 个函数保持不变”的返工要求 — 本次打包上下文只有语言参考和 ops.jni，没有上一版 .jn。请二选一：(1) 在现有文件上直接打补丁：删除 chunks_mut 中的 assert(chunk_size > 0)，在函数体开头（任何对 s 的重绑定或可变借用之前）加入以下三行：
if chunk_size <= 0 {
  val _: mut []T = s.slice_mut(0, -1)
}
其余内容不动。(2) 把上一版 .jn 全文附在下一轮消息中，由我返回只改动 chunks_mut 的完整文件。另外，我看不到其余 17 个函数，无法确认文件中没有别的 assert，请在打补丁后全文搜索一次。复验仍按原判据进行：契约擦除态 F07/F08 在 jrt 与 C99 上都报 BAD_LENGTH 或 INDEX_OUT_OF_BOUNDS，std_test accepting 双字长与留出探针全绿。

## 3. 实测证据与影响面

目标模块：library/std/slice/ops
[CONTEXT_GAP] 缺少上一版 library/std/slice/ops.jn 源码，无法满足“其余 17 个函数保持不变”的返工要求 — 本次打包上下文只有语言参考和 ops.jni，没有上一版 .jn。请二选一：(1) 在现有文件上直接打补丁：删除 chunks_mut 中的 assert(chunk_size > 0)，在函数体开头（任何对 s 的重绑定或可变借用之前）加入以下三行：
if chunk_size <= 0 {
  val _: mut []T = s.slice_mut(0, -1)
}
其余内容不动。(2) 把上一版 .jn 全文附在下一轮消息中，由我返回只改动 chunks_mut 的完整文件。另外，我看不到其余 17 个函数，无法确认文件中没有别的 assert，请在打补丁后全文搜索一次。复验仍按原判据进行：契约擦除态 F07/F08 在 jrt 与 C99 上都报 BAD_LENGTH 或 INDEX_OUT_OF_BOUNDS，std_test accepting 双字长与留出探针全绿。

## 4. 备选方案详细对比

- **A（推荐）：暂停，人工交互修订并重新冻结 .jni 后处理**（选项 A）：本单处于 frozen 模式，禁止自动 DESIGNING；保持现场交人工修订冻结蓝图。
- **B：保持冻结蓝图不变，退回 IMPLEMENTING 重试**（选项 B）：带着你的补充说明重新运行打包编码环。
- **C：终止本单**（选项 C）：终止本单，待重新冻结蓝图入库后重开批次。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-ops_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261211-s0-slice/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261211-s0-slice-ops --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：已修复 compiler_loop 返工轮附带当前 .jn 源码，请仅按验收意见替换 chunks_mut 的 assert 为不可擦除切片越界故障
- 拍板人：human，2026-12-11 16:34:39 +09:00

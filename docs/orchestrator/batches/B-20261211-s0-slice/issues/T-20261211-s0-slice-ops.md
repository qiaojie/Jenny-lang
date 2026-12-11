# T-20261211-s0-slice-ops 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：std 预检失败

- 发现于：PREFLIGHT，2026-12-11 14:02:00 +09:00
- 现象：preflight=0，FC-5=ok，check(err=0,warn=0)，run=4/4，std_test_cmd=1(11s)

## P2：编码器上报问题

- 发现于：IMPLEMENTING，2026-12-11 14:02:23 +09:00
- 现象：[CONTEXT_GAP] C4 反向依赖失败指向 `library/std/slice/mod.jni` 的扩展方法 `[].contains` 无实现体。本次上下文没有提供 `mod.jni` 和 `mod.jn`，而且该方法体不属于目标模块 `std.slice.ops` 的可实现范围。 — 1) 预检日志显示 C1、C2（blueprint 4/4）、C3、C6（64/32 位及 ASan/UBSan）和 R-Std-7 均通过，唯一的失败项是 C4：下游测试 "facade re-exports and dot-call extension traits on []T and mut []T" 为 unrunnable，原因是外部蓝图方法 `[].contains` 没有实现体。2) `ops.jni` 只声明了自由函数 `contains<T: Eq>(s: []T, target: T) -> bool`，没有声明任何 trait 或 `impl`。点调用 `[].contains` 对应的是门面层的扩展声明。我据此推断实现体应位于配对的 `slice/mod.jn`，该文件可能尚未生成或尚未覆盖此方法；由于看不到这两个文件，这一点未经核实。3) 仅修改 `ops.jn` 预计无法消除此错误。在 `ops.jn` 中擅自为 `[]T` 补写门面的 `impl`，会超出 `ops.jni` 的声明范围，还需要猜测 trait 名称与签名，并可能与 `mod` 形成循环依赖。因此本轮不重复提交代码，以免用同一错误耗掉最后一次重试。4) 建议任选其一：(a) 先补齐 `slice/mod.jn`，或将 `ops` 与 `mod` 作为同一批次生成并预检；(b) 在 `mod.jn` 就绪前，将该门面测试的 C4 检查延后；(c) 若应由本次任务实现门面，请在上下文中提供 `slice/mod.jni`（以及现有的 `mod.jn`），并将 `mod.jn` 列为目标文件。5) 附注：日志中的 `PERF_CLONE_IN_LOOP` 仅列在 perf_notes 中，C5 为 PASS。`fill` 和 `copy_from_slice` 的契约本身要求逐元素 `clone()`，不需要为此返工。

## P3：规范裁定

- 发现于：IMPLEMENTING，2026-12-11 14:02:23 +09:00
- 现象：编码器上报 CONTEXT_GAP，请裁定：std_factory 编码环主编码器（primary-claude-sonnet-high-pfretry1）诚实中止并上报上下文/契约问题：[CONTEXT_GAP] C4 反向依赖失败指向 `library/std/slice/mod

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-11 16:06:09 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §2 第 2 条要求实测“--unchecked 下非法输入必触发故障”，但 jenny run/test --unchecked 只跳过检查器、不擦除 requires，工具链也没有其他擦除模式；改为在 /tmp 副本删掉 ops.jni 的 requires 行来模拟擦除（run_faults.sh erase）。

## P5：验收返工

- 发现于：ACCEPTING，2026-12-11 16:06:10 +09:00
- 现象：验收线退回：chunks_mut：删除 assert(chunk_size > 0)，改用内建、不可擦除的切片操作在 chunk_size <= 0 时无条件故障（例如 if chunk_size <= 0 { val _: mut []T = s.slice_mut(0, -1) }，触发 BAD_LENGTH）；.jn 任何位置都不得使用 assert（R05 §2.1：assert 仅测试区可用）。；其余 17 个函数保持不变；复验判据：契约擦除态 F07/F08 在 jrt 与 C99 上都报 BAD_LENGTH 或 INDEX_OUT_OF_BOUNDS，std_test accepting 双字长与留出探针仍全绿。

## P6：编码器上报问题

- 发现于：IMPLEMENTING，2026-12-11 16:06:40 +09:00
- 现象：[CONTEXT_GAP] 缺少上一版 library/std/slice/ops.jn 源码，无法满足“其余 17 个函数保持不变”的返工要求 — 本次打包上下文只有语言参考和 ops.jni，没有上一版 .jn。请二选一：(1) 在现有文件上直接打补丁：删除 chunks_mut 中的 assert(chunk_size > 0)，在函数体开头（任何对 s 的重绑定或可变借用之前）加入以下三行：
  if chunk_size <= 0 {
    val _: mut []T = s.slice_mut(0, -1)
  }
  其余内容不动。(2) 把上一版 .jn 全文附在下一轮消息中，由我返回只改动 chunks_mut 的完整文件。另外，我看不到其余 17 个函数，无法确认文件中没有别的 assert，请在打补丁后全文搜索一次。复验仍按原判据进行：契约擦除态 F07/F08 在 jrt 与 C99 上都报 BAD_LENGTH 或 INDEX_OUT_OF_BOUNDS，std_test accepting 双字长与留出探针全绿。

## P7：规范裁定

- 发现于：IMPLEMENTING，2026-12-11 16:06:40 +09:00
- 现象：编码器上报 CONTEXT_GAP，请裁定：std_factory 编码环主编码器（primary-claude-sonnet-high-rework1）诚实中止并上报上下文/契约问题：[CONTEXT_GAP] 缺少上一版 library/std/slice/ops.jn 源码，无


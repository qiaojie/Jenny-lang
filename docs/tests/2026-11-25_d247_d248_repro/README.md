# D247 / D248 复现探针（2026-11-25，claude-acceptance）

派单前在 `develop` @ `1d0d8506` 上复现，供 [`T-20261125-d247-d248-trait-flow-origin`](../../handoff/T-20261125-d247-d248-trait-flow-origin.md) 第 0 步使用。

| 探针 | 台账 | 命令 | 规范期望 | `1d0d8506` 实测 |
| :--- | :--- | :--- | :--- | :--- |
| `d247_default_body_bad_mut/case.jn` | `D247` | `node compiler/src/jenny.ts check <文件>`；`node compiler/src/jenny.ts run --unchecked --fn f <文件>` | 定义处报 `E0203`（core/03 §3.3a，K1-I0） | `check` 零诊断；`run` 报 `[UAF] 字符串缓冲已释放` |
| `H21_assoc_proj_ret_gen` | `D248` | `node docs/tests/2026-11-24_d236_acceptance_probes/run_probes.mjs --only=H2` | `E0207, E0202` | `check` 零诊断；`run` 报 UAF |
| `H26_assoc_proj_named_outer` | `D248` | 同上 | `E0203, E0202` | `check` 零诊断；`run` 报 UAF |
| `H22`、`H27`、`H28`、`H29` | 对照 / 近邻正例 | 同上 | 见脚本期望列 | 与期望一致 |

`d247_default_body_bad_mut/case.jn` 按台账 `D247` 描述写成：trait 默认方法 `leak` 在体内经 `self.get()` 取得视图并写进 `mut dst`；`impl` 的 `get` 返回 `self.buf.as_str()`；调用方在内层块建 `OwnedBuf` 并调用 `ob.leak(mut dst)`，出块后读 `dst.s`。

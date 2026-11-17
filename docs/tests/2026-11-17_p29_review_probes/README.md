# P-29 `v1` 独立评审探针（claude-acceptance，2026-11-17）

基线：`develop` / `S2.2` `24ab2f28`（与提案实测基线 `5ca82b00` 之间没有编译器改动）。

- `rerun_author_probes.txt`：作者 85 个探针在本基线上的重跑输出（命令同作者 README）。前 105 行与作者的 `results_current.txt` 逐行一致；作者文件缺最后 13 个探针（`j03`、`k01`、`s1`～`s11`）的输出，重跑结果与提案正文引用的结论一致。
- `cases/r1_struct_val_destructure_borrow_or_move.jn`：结构体 `val H { v, n } = h`（不带 `own`）之后再读 `h.n`——检查器接受（按借用处理，宿主仍可用）；`jrt` 不支持 `val` 解构（`D147`）。
- `cases/r2_struct_val_own_destructure_host_not_moved.jn`：`val H { own v, n } = h` 之后 `h.v.len()`，检查器零诊断（宿主没有置 Moved，台账 `D167`）；同文件 `g` 里的 `own h.v` 只报了 `E0214`（结构性位置），不是“使用已移交的值”。
- `cases/r3_array_dot_index.jn`：`a.0`（`a: [2]i64`）今天报 `E0105`；按提案 §3.3，落地后会报 `E0114`“元组分量写 `t.p0`”。

结果：

```text
r1:
CHECK accepted  
UNSUPPORTED ["s_val_no_own：val 解构模式（t.jn:8）","s_val_own：val 解构模式（t.jn:12）"]
t1 unrunnable = ? s_val_no_own：val 解构模式（t.jn:8） 
t2 unrunnable = ? s_val_own：val 解构模式（t.jn:12）
r2:
|                         ^^^ [E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP] 不能单独移出 h 的结构性位置：移出后留下类型层面不可表示的空洞。请整体 own 宿主，或改用 T? 字段配合 .take()
check：共 1 条诊断（1 错误，0 警告）。
r3:
|                                   ^ [E0105_JN_PARSE_ERROR] `.` 后期望字段/方法名，得到 `0`
```

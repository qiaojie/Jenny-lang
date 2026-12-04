# P-37 内建底座补缺提案基线实测探针存档（2026-12-02）

- **基线提交**：`develop` @ `cfec213f`（基于 `61ea5234`）
- **关联提案与台账**：
  - 提案 [`P-37`](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)（内建底座补缺提案：`BG1`～`BG6` + `D170`/`D335`/`D336`）
  - 内建缺口台账 [`builtin_gaps.md`](../../ledger/builtin_gaps.md)
  - 编译器已知问题台账 [`compiler.md`](../../ledger/compiler.md)（新登 `D335`、`D336`，既有 `D170`）

## 实测矩阵汇总

| 探针文件 | 覆盖议题 | `jenny check` 实测 | `jenny run` 实测 | 结论与指向 |
| :--- | :--- | :--- | :--- | :--- |
| [`p1a_arr_slice_writeback.jn`](./p1a_arr_slice_writeback.jn) | `BG1` / `D336`：`var a: [2]i64 = [1, 2]; var s = a.as_slice(); write_slice(mut s)` | 0 诊断通过 | ❌ `fail`（`assert(a[0] == 42)` 失败，`a[0]` 仍为 `1`） | 登记 [`D336`](../../ledger/compiler.md#d336)：`jrt` `demote` 为 `[N]T` 切片创建了脱钩 `Cell` |
| [`p1d_arr_range_slice_writeback.jn`](./p1d_arr_range_slice_writeback.jn) | `BG1` / `D336`：`write_slice(mut a[0..2])` | 0 诊断通过 | ❌ `fail`（`assert(a[0] == 42)` 失败） | 同 `D336`：定长数组区间切片同样未共享原槽存储 |
| [`p1e_direct_mut_as_slice.jn`](./p1e_direct_mut_as_slice.jn) | `BG1`：`write_slice(mut v.as_slice())` | ❌ 报 `E0106`（`mut 实参必须是 var 或 mut 形参`） | — | `v.as_slice()` 为只读 `self` 方法调用，直传 `mut` 被拒；对比下条 `p1h` |
| [`p1h_direct_range_mut_slice.jn`](./p1h_direct_range_mut_slice.jn) | `BG1`：`write_slice(mut v[0..v.len()])` | ✅ 0 诊断通过 | ✅ `1/1 pass` | `D233 Q1=A` 对区间切片 `mut v[0..n]` 已回溯原根 `v`；`P-37` 补齐 `as_mut_slice(mut self) -> []T`（或对 `as_slice` 统一位置回溯）消除调用点摩擦 |
| [`p1i_range_mut_alias_rejected.jn`](./p1i_range_mut_alias_rejected.jn) | `BG1` 对照：存活兄弟视图 `elem_view` 下直调 `replace_elem(mut outer[0..1])` | ✅ 准确报 `E0202_VIEW_INVALIDATION`（`位置 outer 被绑定 elem_view 冻结`） | — | 直接在 `outer` 上发起 `mut` 切片出借时，冻结检查正常 |
| [`p1g_vec_slice_alias_uaf.jn`](./p1g_vec_slice_alias_uaf.jn) | **`D335`（L0 健全性缺陷 · `local` 根）**：存活 `elem_view` 下经 `var s: []Vec<i64> = outer.as_slice()` 调 `replace_elem(mut s)` 覆写 `s[0]` | ❌ **0 诊断漏放行**（无 `@safe`/`@unsafe`） | ❌ **`violation [STALE_REF]`**（`elem_view` 指向已释放内层 `Vec`） | 登记 [`D335`](../../ledger/compiler.md#d335)：经可变切片绑定写元素或 `mut` 出借时漏检 `Origin(s)` 源根上的元素子借用冻结冲突 |
| [`p1k_callee_rebind_uaf.jn`](./p1k_callee_rebind_uaf.jn) | **`D335`（L0 健全性缺陷 · `in:xs` 根）**：`fn(mut xs: []Vec<i64>)` 内先取 `elem_view = xs[0].as_slice()`，再经 `var b = xs; b[0] = own empty` 绕过 `xs` 冻结 | ❌ **0 诊断漏放行** | ❌ **`violation [STALE_REF]`** | 同 `D335`：直接写 `xs[0] = ...` 能报 `E0202`，转存一层 `var b = xs` 后即漏检 `in:xs` 上的元素级冻结冲突（修复时须同时兼容 `D233` `H03` 纯切片描述符两跳转存） |
| [`p2_arena_subslice.jn`](./p2_arena_subslice.jn) | `BG6`：`arena str` / `arena []i64` / `arena(mut) []i64` 区间切片 `[1..k]` | ✅ 0 诊断通过 | ✅ `1/1 pass` | 检查器与 `jrt` 均已实装 `next/04 §6.5–§6.6` 子切片语义，仅 `arena.jni` 漏写 `builtin_op(slice_range)` 真值声明 |
| [`p3_utf8_d170.jn`](./p3_utf8_d170.jn) | `BG2` / `D170`：`"éa".len() == 3` | ✅ 0 诊断通过 | ❌ `fail`（`jrt` 误得 `2`） | 复现既有 [`D170`](../../ledger/compiler.md#d170)，须与 `as_bytes` 同批关闭 |
| [`p4_slotbuf_index.jn`](./p4_slotbuf_index.jn) | `BG3`：`sb[0]` 只读下标读取 `SlotBuf<i64>` | ❌ 报 `E0339`（`未实现下标读取运算符`） | — | 复现 `BG3`：`SlotBuf<T>` 缺 `index_place` 与定点 `set(idx, own item)` |

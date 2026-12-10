# P-36 与 P-37 独立红队评审对抗探针存档（2026-12-02）

- **评审基线**：`develop` @ `63bfac16`
- **关联提案**：
  - [`P-36`（标准库四层架构、Rust/C++ 平滑迁移总则与 `jenny query`）](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 附录 A / B
  - [`P-37`（面向标准库自举的内建底座补缺提案）](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) 附录 A / B
- **新登记编译器已知问题台账（[`compiler.md`](../../ledger/compiler.md)）**：`D337`、`D338`、`D339`、`D340`、`D341`

## 1. `p37/` —— `P-37` 独立红队对抗探针（`D337`、`D338` 与冻结语义验证）

| 探针路径 | 覆盖缺陷 / 议题 | 现行 `check` / `run` 实测 |
| :--- | :--- | :--- |
| [`p37/r01a_pat_borrow_two_slices.jn`](./p37/r01a_pat_borrow_two_slices.jn) | `D337`：`if r[0] is Hold(v)` 模式借用后经可变切片 `s` 覆写变体 | `check` 0 诊断漏放，`run` 报 `illtyped`（载荷类型混淆） |
| [`p37/r01b_pat_borrow_param_and_temp.jn`](./p37/r01b_pat_borrow_param_and_temp.jn) | `D337`：`in:xs` 根模式借用漏锁 `Origin(r)` + 内联临时 `outer.as_slice()[0]` 得空锁 `{}` | `check` 0 诊断漏放，`run` 报 `[STALE_REF]` / `illtyped` |
| [`p37/r01c_narrow_and_val_item.jn`](./p37/r01c_narrow_and_val_item.jn) | `D337`：`if r[0] is some(p)` 窄化借用与 `val item = outer.as_slice()[0]` 位置借用 | `check` 0 诊断漏放，`run` 报 `[UAF]` / `illtyped` |
| [`p37/r02_dyn_erasure_slice_elem.jn`](./p37/r02_dyn_erasure_slice_elem.jn) | `D337`：`val d: dyn Peek = r[0]` 栈 `dyn` 擦除漏穿透 `Origin(r)` | `check` 0 诊断漏放，`run` 报 `[STALE_REF]` |
| [`p37/r03_closure_and_struct_wrap.jn`](./p37/r03_closure_and_struct_wrap.jn) | `D337`：闭包捕获初值 `fn[ev = r[0].as_slice()]` 与结构体/元组包裹切片 | `check` 0 诊断漏放，`run` 报 `[UAF]` / `[STALE_REF]` |
| [`p37/r04_handle_and_arena_slice.jn`](./p37/r04_handle_and_arena_slice.jn) | `D337`：`handle` 写守卫 `borrow(mut)` 与 `ArenaMutSlice.get_mut()` 元素借用穿透 | `check` 0 诊断漏放，`run` 报 `[STALE_REF]` / 变体篡改 |
| [`p37/r05_freeze_state_var_slice.jn`](./p37/r05_freeze_state_var_slice.jn) | `P-37` `M1`：验证局部 `var s = v[0..2]` 存活期宿主 `v` 为 `FrozenByView`（可读禁写） | `check` 0 诊断，`run` `pass` |
| [`p37/r06_inherent_impl_bounds_hole.jn`](./p37/r06_inherent_impl_bounds_hole.jn) & [`r06b_pipe_range_char.jn`](./p37/r06b_pipe_range_char.jn) | `D338`：验证 `decl_check` 缺少通用 `BuiltinSig.typeParamBounds` 检查入口 | 值位报 `E0349`，`for` 仅靠硬编码补丁报 `E0515` |
| [`p37/r07_readonly_idx_mut_borrow.jn`](./p37/r07_readonly_idx_mut_borrow.jn) | `D338`：只读 `@operator("[]")`（无 `[]=`）作 `bump(mut s[0])` 实参漏检 `index_mut_place` | `check` 0 诊断漏放，`run` 断言失败 |

## 2. `p36/` —— `P-36` + `BI1` 独立红队多模块对抗探针（`D339`、`D340`、`D341`）

| 探针目录 / 脚本 | 覆盖缺陷 / 议题 | 现行 `check` / `run` 实测 |
| :--- | :--- | :--- |
| [`p36/r11b_lru_clean/`](./p36/r11b_lru_clean/) | `D339`：含 `handle(own)` 字段的 `struct LruCache` 命中 `WHITE_BOX` 误判 `Send = yes` | `require_send(own lru)` 0 诊断漏放 |
| [`p36/r17_effect_std_probe.mjs`](./p36/r17_effect_std_probe.mjs) | `D339`：`effect_inferencer.ts` 丢弃非 `STD_TAGS` 的 `std.*` 模块调用边 | `IO` 与 `AllocHandle` 跨模块 100% 漏传导 |
| [`p36/r09c_dual_inherent_final/`](./p36/r09c_dual_inherent_final/) | `D340`：配对 `.jni`+`.jn` 双固有 `impl`（`V: NonView` vs `V: NonView + Clone`） | `mergePairedAst` 交叉合并导致 `TyCoverageError` ICE |
| [`p36/r01c_private_import_leak/`](./p36/r01c_private_import_leak/) | `D340`：门面 `.jn` 私有 `import` 子模块将内部 `Trait impl` 泄漏至外部包 | 外部包未导入子模块仍 `0` 诊断调通内部扩展方法 |
| [`p36/r11c_lru_take_run/`](./p36/r11c_lru_take_run/) | `D340`：下游模块 `import std.mem` 触发存量 `std/mem/mod.jni` 测试段 `unrunnable` | 自身测试 `pass`，`std.mem` 测试段抛缺 `e.inst` 致退出码 `1` |
| [`p36/r10_slotbuf_modify_deadlock/`](./p36/r10_slotbuf_modify_deadlock/) | `P-36 B3` / `P-37 M3`：无 `index_mut_place` 时 `f(mut buf[0].value)` 原地修改死锁 | `check` 报 `E0106` |
| [`p36/r03_slice_ext_slice/`](./p36/r03_slice_ext_slice/) & [`p36/r04_slice_ext_array/`](./p36/r04_slice_ext_array/) | `D341`：`[]T` 与 `[N]T` 实现扩展 Trait 后的跨模块点调用 | `check` 报 `E0339`，`--unchecked run` 报 `illtyped` |

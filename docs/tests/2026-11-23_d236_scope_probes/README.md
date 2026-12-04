# D236 范围复测探针（2026-11-23）

- **作者：** `claude-acceptance`；**基线：** `develop` = `7739792a`
- **用途：** 交接单 [`T-20261123-d236-temp-arg-view-origin`](../../handoff/T-20261123-d236-temp-arg-view-origin.md) 的现状实测与期望；台账 [`D236`](../../ledger/compiler.md)
- **运行：** `node docs/tests/2026-11-23_d236_scope_probes/run_probes.mjs`（每个探针写进临时目录，跑 `jenny check`；三个探针另跑 `run --unchecked --fn f`）

公共前缀：`Holder { s: str }` 与 `enum E { A(str) }` 都实现 `trait Tr { fn name(self) -> str }`（返回内含的 `str`）；`via_dyn(t: dyn Tr) -> str { return t.name() }`；`via_val(t: Holder) -> str { return t.s }`；`mk(s: str) -> Holder`。每个探针的 `f` 里，`buf` 是 `var buf: String`；带“改 buf”的探针在拿到 `v` 之后执行 `buf = String.from_str("x")`，再读 `v.len()`。完整源码见 `run_probes.mjs`。

## 实测（`7739792a`）与规范期望

期望按 [core/03](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) §3.1 第 2 条（栈 `dyn` 来源 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$，非位置右值临时值取 `Temp_stmt`）、§3.4、§3.6（调用点选用 `FlowImpl` / `FlowContract`）、§3.7（令牌映射与吸收；`Temp_stmt` 混入寿命超出本语句的位置报 `E0207`）推出。

| 探针 | 写法 | 现状 | 期望 |
| :--- | :--- | :--- | :--- |
| `k01_temp_literal` | `via_dyn(Holder { s: buf.as_str() })`，改 buf | 零诊断；`run --unchecked` **UAF** | 拒绝：`E0207`（`Origin(v) ∋ Temp_stmt`），改 buf 处 `E0202` |
| `temp_call_result` | `via_dyn(mk(buf.as_str()))`，改 buf | 零诊断；**UAF** | 同上 |
| `temp_enum` | `via_dyn(E.A(buf.as_str()))`，改 buf | 零诊断 | 同上 |
| `temp_paren` | `via_dyn((Holder { … }))`，改 buf | 零诊断 | 同上 |
| `temp_if_arm` | `via_dyn(if true { Holder { … } } else { Holder { s: "a" } })`，改 buf | 零诊断 | 同上 |
| `temp_no_mutation` | `via_dyn(Holder { s: buf.as_str() })`，不改 buf | 零诊断 | `E0207` |
| `temp_static_field` | `via_dyn(Holder { s: "lit" })` | 零诊断 | `E0207`（`PlaceRoot` 取 `Temp_stmt`） |
| `temp_nonview_struct` | `via_dyn(Own { n: 1 })`（`Own` 不含视图） | 零诊断 | `E0207`（`Origin(dyn(x)) = {Temp_stmt}`） |
| `generic_temp` | `via_gen<T: Tr>(t: T) -> str { return t.name() }`，`via_gen(Holder { s: buf.as_str() })`，改 buf | 零诊断；**UAF** | 至少 `E0202`（与对照组 `generic_named` 一致）；是否同时报 `E0207` 取决于 `FlowContract` 中 `Place(self) → ret` 边，按 §3.6 / §3.7 判定 |
| **对照组（现状正确，修复后不得放宽）** | | | |
| `named_local` | `val h = Holder { … }; via_dyn(h)`，改 buf | `E0202` | 不变 |
| `no_dyn` | `via_val(Holder { … })`，改 buf | `E0202` | 不变 |
| `direct_method_dyn_local` | `val d: dyn Tr = Holder { … }; d.name()`，改 buf | `E0207`、`E0202` | 不变 |
| `temp_dyn_method_direct` | `(Holder { … }).name()`，改 buf | `E0202` | 不变（静态解析用 `FlowImpl`） |
| `fnvalue_temp` | `val g: fn(Holder) -> str = via_val; g(Holder { … })`，改 buf | `E0202` | 不得放宽（core/03 §4 反例 1：经函数值调用 `Origin ∋ Temp_stmt` 时拒） |
| `generic_named` | `val h = Holder { … }; via_gen(h)`，改 buf | `E0202` | 不变 |

## 结论

D236 原登记的是“临时值 + 实参位 `ToDyn` 擦除 + 被调经 `dyn` 返回视图”。复测发现范围更宽：

1. 不只是结构体字面量。调用结果、枚举字面量、括号、`if` 分支产出的临时值作 `dyn` 实参，都漏报；
2. **不经 `dyn` 擦除也会漏**：`generic_temp` 里被调方是泛型（`T: Tr`），实参没有 `ToDyn`，仍然零诊断，运行期 UAF；
3. 共同点：实参是临时值，并且被调方返回的视图是在体内经 `dyn` 方法或类型形参约束调用（按 `FlowContract`）得到的。同样的临时值，被调方直接读字段返回（`no_dyn`）就能正确报码；换成具名局部（`named_local`、`generic_named`）也正确。

根因未定位。`placeRoots` 对非位置表达式返回 `temp`，所以不是“映射时把临时值丢了”这么简单，留给实施方第 0 步查。

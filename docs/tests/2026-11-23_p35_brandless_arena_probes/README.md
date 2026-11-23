# P-35 现状探针：无品牌 Arena 与 `@safe` 运行期校验直访

- **用途：** 给 [P-35](../../design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md) §1.3、§5 与附录 C 提供现状实测
- **运行：**
  - 作者探针（19 个）：`node docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs`
  - 独立评审探针（14 个）：`node docs/tests/2026-11-23_p35_brandless_arena_probes/review/run_review_probes.mjs`
- **基线：** `develop` = `701eb079`（含 `S2.3-1a`），2026-11-23 `v2` 修订重跑（相对 `5d45eb40` / `c20c9d41` 全部 33 行 0 变化）

## 1. 作者探针结果（19 个）

```text
p01_get_explicit               默认=零诊断  --allow-vnext=零诊断
p02_safe_fn_direct_read        默认=E0329,W0307  --allow-vnext=E0329,W0307
p03_safe_fn_direct_mut         默认=E0106,E0329,W0307  --allow-vnext=E0106,E0329,W0307
p04_safe_stmt_direct           默认=E0329,W0307  --allow-vnext=E0329,W0307
p05_doc_return_no_w0204        默认=W0204  --allow-vnext=W0204
p06_dyn_closure_typeid         默认=W0204,E0329,E0340,W0307  --allow-vnext=W0204,E0329,E0340,W0307
p07_get_opt_null_check         默认=零诊断  --allow-vnext=零诊断
n01_direct_without_safe        默认=E0329  --allow-vnext=E0329
n02_safe_stmt_closure_escape   默认=E0329,W0307  --allow-vnext=E0329,W0307
n03_safe_empty_reason          默认=E0112,E0329  --allow-vnext=E0112,E0329
n04_unused_safe                默认=W0307  --allow-vnext=W0307
n05_local_arena_escape         默认=零诊断  --allow-vnext=零诊断
n06_safe_readonly_write        默认=E0324,W0307  --allow-vnext=E0324,W0307
n07_safe_view_escape           默认=E0207,E0329,W0307  --allow-vnext=E0207,E0329,W0307
n08_brand_bumparena_removed    默认=E0109  --allow-vnext=零诊断
n09_brand_ref_removed          默认=E0109  --allow-vnext=零诊断
n10_safe_implicit_deref        默认=E0216,E0329,W0307  --allow-vnext=E0216,E0329,W0307
n11_safe_narrowing_forbidden   默认=E0329,E0345,W0307  --allow-vnext=E0329,E0345,W0307
n12_local_no_l0_bypass         默认=E0329  --allow-vnext=E0329  run=◇ 不可执行：f：未定义的名字 BumpArena（local.jn:4） ✗ f：unrunnable f：未定义的名字 BumpArena（local.jn:4） run：1
```

## 2. 独立评审探针结果（14 个，`--allow-vnext`）

```text
cx01_ro_method_kill                    W0204,E0329
cx02_get_borrow_default_track          零诊断
cx03_elide_borrow_entry_alias_write    零诊断
v01_ro_param_field_write               E0329,W0307
v02_slice_elem_write_via_field         E0106,E0329,W0307
v03_slice_param_elem_write             E0106,E0329,W0307
v03b_slice_mut_param_elem_write        E0106,E0329,W0307
v03c_slice_var_local_elem_write        E0106,E0329,W0307
v04_get_mut_write                      零诊断
v05_ro_method_direct                   E0329,W0307
v06_ro_method_deref                    E0329,W0307
v07_lexer_unterminated_char            E0105
v08_hash_unbranded                     E0515
v09_hash_branded                       E0515
v10_e0202_local_owner_drop             E0202
v11_branded_slice_ro_binding_write     E0106
```

## 3. 读法

- `p01`、`p07`：无品牌 `get()?` / `get_opt()` 在 `S2.3-1a` 后已经零诊断通过。
- `p02`、`p03`、`p04`：当前 `@safe` 只消除警告、不放行 `E0329`，因而同时报 `E0329` 与 `W0307`。`p03` 额外报的 `E0106` 经 `review/v01`～`v03c` 核实：**与 `val` / `var` 无关**（`v01` 只读形参单字段写不报 `E0106`，`v03b` `mut s` 与 `v03c` `var s` 写切片元素照样报 `E0106`），根因是可变性检查在 arena 切片下标路径中间段推不出类型、按保守只读失败关闭，已登记编译器台账 [`D246`](../../ledger/compiler.md)（计划并入第 1 步修复）。`v11`（带品牌只读绑定写切片元素报只读绑定错误）随品牌删除自然消失。
- `p05`：返回 `Document` 与 `arena(mut) AstNode` 当前报 `W0204`。
- `p06`：`typeid<Doc>()` 当前被 `type_id.ts` 误报 `E0340`（对应台账 `D243`）；捕获 `arena Node` 的闭包返回报 `W0204`。
- `n05`：当前 `S2.3-1a` 尚未实现 `E0322`，且 `@safe` 消除了 `W0204`，导致必然失效返回零诊断——落地时必须按 R4 局部域产物溯源实现 `E0322` 且确保 `@safe` 不豁免。
- `n07`：当前 `*p.text` 返回报 `E0207` + `E0329`，落地后 `@safe` 放行 `E0329`，视图逃出函数由 `E0328` 拦截。
- `n08`、`n09`、`v07`：当前文法仍接受 `BumpArena<'a>` / `arena('a) T`（`--allow-vnext` 零诊断），落地后在文法层移除 `Brand` 报 `E0105` 并附 P-35 迁移提示。
- `n12`：当前 `develop` 上局部 `new arena(a)` 直访已报 `E0329`（未实现 L0 局部免检）；`jrt` 尚无 `BumpArena`（随 `S2.3-2`），全部运行期用例当前不可执行。
- `cx01`、`v05`、`v06`、`v08`、`v09`、`v10`：分别验证只读方法调用需明确运行期副本调用语义（R3 / Q8）、无品牌与带品牌当前均报 `Hash` `E0515`（Q9），以及现行已存在单函数局部域产物溯源的 `E0202` 检查（R4）。
- `cx02`、`cx03`（2026-11-24 `v2` 定点复核补充，提案附录 D）：两者都是现行默认轨的合法程序，现状零诊断。`cx02` 说明，Q8 (a) 把 `get()` 改成原地借用后，默认轨会新增 `RUNTIME_BORROW_VIOLATION`（D-B1）；`cx03` 说明，后端消除借用登记项时，若缺“无别名写”前提会击穿窄化（D-M1）。`jrt` 尚无 `BumpArena`，两者的运行期后果均为纸面推演。

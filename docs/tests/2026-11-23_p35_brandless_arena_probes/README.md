# P-35 现状探针：无品牌 Arena 与 `@safe` 运行期校验直访

- **用途：** 给 [P-35](../../design/specs/proposal/brandless_arena_and_safe_direct_access_proposal.md) §1.3 与 §5 提供现状实测
- **运行：** `node docs/tests/2026-11-23_p35_brandless_arena_probes/run_probes.mjs`
- **基线：** `develop` = `5d45eb40`（含 `S2.3-1a`），2026-11-23 实跑

## 结果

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

## 独立评审探针（2026-11-23，`review/`）

P-35 `v1` 独立评审（提案附录 A）自写的 14 个探针，用 `node docs/tests/2026-11-23_p35_brandless_arena_probes/review/run_review_probes.mjs` 复跑（`--allow-vnext`，基线 `develop` = `c20c9d41`）：

- `v01`～`v03c`：`p03` 的 `E0106` 来自 arena 切片下标路径中间段推不出类型（失败关闭），与 `val` / `var` 无关（附录 A-M5）；
- `v05`、`v06`：`p.k()` 与 `(*p).k()` 现均报 `E0329`，与 next/04 §4.2 的 `E0216` 口径不一致（A-M1）；`cx01` 为只读方法调用期间宿主被闭包重建的纸面反例；
- `v07`：词法层未闭合字符字面量报 `E0105`，删去 `Brand` 后 `'a` 走同一路径（A-m3）；
- `v08`、`v09`：arena 指针作 `Hash` 约束实参报 `E0515`（A-M4）；
- `v10`：现行检查器已做局部域产物溯源，`drop a` 时派生视图存活报 `E0202`（A-M2）；
- `v11`：带品牌只读形参切片元素写报“不能给只读绑定赋值”（A-M5 附带发现）。

## 读法

- `p01`、`p07`：无品牌 `get()?` / `get_opt()` 在 `S2.3-1a` 后已经零诊断通过。
- `p02`、`p03`、`p04`：当前 `@safe` 只消除警告、不放行 `E0329`，因而同时报 `E0329` 与 `W0307`；此外 `p03` 在 `p: arena(mut) AstNode` 写 `p.children[i].parent = p` 时还多报了 `E0106`（违反 `next/04 §4.2`“写权限由类型承载，不按 `val`/`var` 区分”），落地时一并修正。
- `p05`：返回 `Document` 与 `arena(mut) AstNode` 当前报 `W0204`。
- `p06`：`typeid<Doc>()` 当前被 `type_id.ts` 误报 `E0340`（对应台账 `D243`）；捕获 `arena Node` 的闭包返回报 `W0204`。
- `n05`：当前 `S2.3-1a` 尚未实现 `E0322`，且 `@safe` 消除了 `W0204`，导致必然失效返回零诊断——落地时必须实现 `E0322` 且确保 `@safe` 不豁免。
- `n07`：当前 `*p.text` 返回报 `E0207` + `E0329`，落地后 `@safe` 放行 `E0329`，视图逃出函数由 `E0328` 拦截。
- `n08`、`n09`：当前文法仍接受 `BumpArena<'a>` / `arena('a) T`（`--allow-vnext` 零诊断），落地后在文法层移除 `Brand` 报 `E0105`。
- `n12`：当前 `develop` 上局部 `new arena(a)` 直访已报 `E0329`（未实现 L0 局部免检）；`jrt` 尚无 `BumpArena`（随 `S2.3-2`），全部运行期用例当前不可执行。

# `T-20261208-pre-c99-3-red-majors` 独立验收留出探针

报告：[`../2026-12-07_pre_c99_3_red_majors_acceptance.md`](../2026-12-07_pre_c99_3_red_majors_acceptance.md)

运行：在本目录执行 `./run_probes.sh <树根> <探针.jn ...>`，对每个探针依次跑 `check`、jrt `--gc-audit=stress`、C99 默认档 `--rt-audit=alloc`、C99 `--gc-audit=stress`、C99 `--sanitize=address,undefined --rt-audit=alloc`（下称“四档”，加上 `check`）。包探针（含 `Tapestry.toml`）传 `<目录>/src/main.jn`。

| 编号 | 位置 | 维度 | 待验 `e46f59e5`（与 `9caba548` 同树） | merge-base `484c2a53` 基线 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | `d404/a01_reassign_after_move.jn` | D404：`own` 移出后重赋值再移出、末尾重赋值未移出 | 四档全过，`live_allocs=0` | C99 ASan `heap-use-after-free` |
| H02 | `d404/a02_struct_lit_field.jn` | D404：`if` 分支 `return` 结构体字面量、`val` 绑定后返回、元组返回（`String` 隐式） | 四档全过 | ASan `heap-use-after-free` |
| H03 | `d404/a03_cond_move_loop.jn` | D404：循环内条件 `own` 移出 + 用户 `drop`；`return t` 包成 `T?` | 四档全过 | ASan `heap-use-after-free` |
| H04 | `d404/a04_match_arm_tail.jn` | D404：`match` 臂块尾返回 `var Vec<gc T>`；`var heap` 局部返回 | 四档全过 | ASan `heap-use-after-free` |
| H05 | `d404/a05_generic_loop_return.jn` | D404：泛型方法 / 泛型自由函数，`while` / `for` 循环内早退返回，外层另有活局部 | 四档全过（jrt 对泛型自由函数报 unrunnable 属既有口径，`main` 通过） | ASan `heap-use-after-free` |
| H06 | `d405/b01_trait_default_op.jn` | D405/D406：trait 默认体 `@operator("==")`、一元 `-` 经 `impl Keyed for P` 织入（impl 不写算符方法），`==` 体内分配 `gc` | 四档全过 | — |
| H07 | `d405/b02_generic_bounds.jn` | D405：泛型 struct 多实例 `P<i64>`/`P<bool>` 的 `==`/`+`；`<T: Eq>`/`<T: Ord>` 用户实现实例化；结构体字段 / 枚举载荷 / 可空自动 `Eq` 含手写 `Eq` | 四档全过 | — |
| H08 | `d405/b03_own_compound_index.jn` | D405：`own self` + `own` 实参 `+`、`own self` 一元 `~`；`op=` 落在字段与 `Vec` 下标位；`[]=` 写 `String`；`[]` 读 `String` | 四档全过 | — |
| H09 | `d405/b04_xmod/` | D405 同名异源：`m1.V`、`m2.V`（`.jni`/`.jn` 配对）、本地 `V` 各有 `+`；`m3` 经成员导入 `{V}` 用 `m2.V` 的 `+`/`==`/`[]` | 四档全过 | — |
| H10 | `d406/c01_op_safepoint_matrix.jn` | D406：经别名 `type KA = Key; impl KA` 写的 `==`/`-`/`*`、`!=`、`impl Ord` 的 `<`、`Key?`、枚举载荷、`<T: Eq>`、`[]=`、`+=` | 四档全过 | 检查器报 `E0112`（别名 impl 的 `@operator` 签名，D396 基线） |
| H11 | `d406/c02_op_safepoint_matrix_noalias.jn` | H10 去别名对照版 | 四档全过 | jrt 压力档 7 处 `GC_AUDIT_MISSED_ROOT`（`s_eq`/`s_ne`/`s_nullable`/`s_enum`/`s_assign_index`/`s_compound`/`main`） |
| H12 | `d406/c03_xmod/` | D406 跨模块：`.jni` 配对模块 `km` 的 `Key` 带 `==`/`[]`；成员导入与模块限定两写法；本模块 `Outer` 字段嵌 `km.Key` 走自动 `Eq` | 四档全过 | jrt 压力档 4 处 `GC_AUDIT_MISSED_ROOT` |
| H13 | `d396/n01`～`n05` | D396 反例：`Ordering`、`Range<i64>`、`gc S`、两级别名到 `Vec<i64>`、`S?` | 各报单条 `E0513` / `E0516`（`n03`） | `n01`/`n02`/`n04`/`n05` 零诊断（D396 基线）；`n03` 基线已报 `E0516` |
| H14 | `d396/n06_string_trait_builtin.jn` | `impl Eq for 别名(String)`，形参写 `String` | `E0513` + `E0511`（`E0511` 为 `D408`，基线既有根因） | 仅 `E0511` |
| H15 | `d396/p01` / `p01b` | 遮蔽：impl 泛型形参与顶层别名同名 | `p01` 报 `E0316` 等 5 条（规范禁止形参遮蔽外层类型名），与基线报码集合一致；`p01b` 改名版通过 | 同待验 |
| H16 | `d396/p02` / `p02b` | 别名到用户泛型具体实例 `Box<i64>` vs 直接写 | 两者均零诊断、jrt 与 C99 通过 | — |
| H17 | `d396/p03` / `p03b` | `enum` 别名的关联函数 / 关联常量 | jrt 通过；C99 经别名名 `C.N` 报 `UNRESOLVED_IDENT`（`D407`，直接写 `impl Color` 的 `p03b` 在基线同样失败） | 同待验 |
| H18 | `d396/p04_xmod_jni/` | 成员导入 `{S}` + `pub type A = S`，`.jni`/`.jn` 配对写 `impl A`（含 `@operator("+")`），`main` 用模块限定 `m1.S` 与 `m2.A` | 四档全过 | jrt `illtyped` |
| X01 | `baseline/x01_c99_alias_path_head.jn` | `D407` 最小复现 | C99 `UNRESOLVED_IDENT`，jrt 通过 | 同待验 |
| X02 | `baseline/x02_trait_impl_alias_sig_e0511.jn` | `D408` 最小复现 | `E0511` | 同待验 |

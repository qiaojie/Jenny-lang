# P-29 第一步（`T-20261126-p29-tuple-step1`）独立验收留出探针

验收报告：[`../2026-11-26_p29_tuple_step1_acceptance_rework.md`](../2026-11-26_p29_tuple_step1_acceptance_rework.md)。

运行方式（单文件在本目录，跨模块探针进对应子目录后对 `case.jn` 运行）：

```bash
node <副本>/compiler/src/jenny.ts check <探针>.jn [--allow-vnext]   # 看诊断
node <副本>/compiler/src/jenny.ts run <探针>.jn --fn good           # 正例：内含 assert，断言计算值
node <副本>/compiler/src/jenny.ts run <探针>.jn --fn bad --unchecked # 反例：绕过检查器看运行期后果
```

“基线”指 merge-base `d757770c` 的导出副本；“本单”指待验提交 `9fabfb51`（编译器与 `6a375062` 相同）。

| 编号 | 文件 | 维度 | 内容 | 本单 | 基线 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| H01 | `h01_local_pos.jn` | 1 本地 | 三元组 `.p2`、9 元组 `==`、嵌套写 `t.p1.p0 = …`、`val` / `match` 嵌套元组模式、`own` 解构、`for (a, b) in v`、用户结构体字段名 `p0`，断言数值 | 零诊断，`good` pass | 9 条诊断 |
| H02a | `h02a_own_then_read.jn` | 1 | 元组 `val (own v, n) = t` 后读 `t.p1` | `E0201`；`--unchecked` 出 `READ_MOVED` | `E0105` |
| H02b | `h02b_own_mixed_sibling.jn` | 1 | `val (own a, b) = t`，`b` 是 `UniqueMove`（Q1=B） | `E0201`；`--unchecked` 出 `STALE_REF` | `E0105` |
| H02c | `h02c_own_from_ro.jn` | 1 | 只读形参宿主 `own` 解构 | `E0211` | `E0105` |
| H02d | `h02d_nested_own_reuse.jn` | 1 | 嵌套 `((own v, n), m)` 后再解构宿主 | `E0201` | `E0105` |
| H02e | `h02e_field_path_own.jn` | 1 | 字段路径 `w.t` 宿主 `own` 解构 | `E0214` | `E0105` |
| H02f | `h02f_match_own_reuse.jn` | 1 | `match` 元组 `own` 绑定后读宿主 | `E0201`；`--unchecked` 出 `READ_MOVED` | `E0105` |
| H02g | `h02g_borrow_then_mutate.jn` | 1 | 非 `own` `UniqueMove` 分量借用存活期写宿主 | `E0202` | `E0105` |
| H02h | `h02h_oob.jn` | 1 | 越界 `t.p2`、前导零 `t.p01` | `E0339` ×2 | `E0348` ×2 |
| H02i | `h02i_arity.jn` | 1 | 三元组配二元模式 | `E0319` | `E0105` |
| H02j | `h02j_for_own_mixed.jn` | 1 | 借用遍历内嵌 `own` 子绑定 | `E0211` | `E0105` |
| H02k | `h02k_for_own_reuse.jn` | 1 | `for own (a, b) in own v` 后用 `v` | `E0201`；`--unchecked` 出 `READ_MOVED` | `E0105` |
| H02l | `h02l_is_own_mixed.jn` | 1 | `if t is some((own a, b))`（Q1=B） | `E0201` | `E0105` |
| H02m～p | `h02m_unit.jn` 等 | 1 | `()` 类型、`t.0` / `a.0`、用户 `<...T>`、用户写 `Tuple<…>` | `E0105` / `E0116`×2 / `E0117` / `E0339` | 零诊断 / `E0105` / `E0105` / `E0347` |
| H03 | `h03_mod/` | 2 成员导入 / 3 模块限定 / 5 配对 `.jni`+`.jn` | `import pkga.{mk, Pair, Wrap}` + 本地别名 `type P2 = Pair`、`pkga.mk(…)`、`pkga.Pair`、`pkga.Wrap { t: … }`；蓝图声明元组字段与返回，实现里解构；断言 `252344` | 零诊断，`good` pass（无 `E0519` / `E0118`） | — |
| H04a | `h04_a_alias_reuse/` | 2 | 成员导入元组别名宿主 `own` 解构后读宿主 | `E0201` | `E0105` |
| H04b | `h04_b_qual_static/` | 3 | 模块限定 `static` 元组宿主 `own` 解构（`--allow-vnext`） | `E0211` | `E0105` |
| H04c | `h04_c_member_static/` | 2 | 成员导入 `static` 元组宿主 `own` 解构（`--allow-vnext`） | `E0211` | `E0105` |
| H04d | `h04_d_qual_alias_mixed/` | 3 | 模块限定别名嵌套模式 + 非 `own` `UniqueMove` 兄弟 | `E0201` | `E0105` |
| H05 | `h05_shadow.jn` | 4 同名异源 | 遮蔽版 / 改名版成对（结论一致，均 108）、绑定名叫 `p0` / `p1`、用户结构体字段 `p0` / `p1`、泛型 `(T, T)` | 零诊断，`good` pass | — |
| H05b | `h05b_shadow_neg.jn` | 4 | 用户结构体字段名 `p0` / `p1` 的 `own` + 非 `own` `UniqueMove` 兄弟（与 H02b 同构） | `E0201` | 零诊断（Q1=B 收紧前的行为） |
| H06 | `h06_entry.jn` | 5 多入口 | `invariant self.b.p0 <= self.b.p1`、`impl` 方法里解构与写分量、闭包体解构 | 零诊断，`good` pass | — |
| H06b | `h06b_entry_neg.jn` | 5 | 只读 `self` 字段 `own` 解构；闭包体 `own` 解构后读宿主 | `E0211` / `E0201` | — |
| H06c | `h06c_typeset_tuple.jn` | 5 | `<T: (i64, i64) \| (i64, bool)>` 上读 `t.p0` | `E0339`（保守拒绝） | `E0339` |
| H07a | `h07a_d296_alias_same.jn` | D296 × 2/4 | 候选形参同型异写（`K` / `type KA = K`、元组别名） | 零诊断，`good` pass | `E0348` ×2 |
| H07b | `h07b_d296_own_mode.jn` | D296 | 候选形参 `own` / 只读不一致 | `E0345` | 零诊断 |
| H07c / H07d | `h07c_…`、`h07d_…` | D296 × P-29 | 候选同名字段为不同元组类型 / 同一元组类型 | `E0345` / 零诊断且 `good` pass | `E0348` / `E0105` |
| H07e | `h07e_d296_mut_self.jn` | D296 | 候选 `mut self` / `self`，以 `mut` 实参调用 | `E0345` | 零诊断，`good` pass |
| **H07f** | `h07f_d296_param_lit.jn` | D296 | **候选形参 `i64` / `i32`、实参整数字面量，各候选下都合法、返回类型相同** | **`E0345`** | **零诊断，`good` pass** |
| H07g | `h07g_d296_param_name.jn` | D296 | 候选形参为各自的 `Self` 类型、实参为 `T` | 零诊断，`good` pass | 零诊断，`good` pass |
| H08a | `h08a_wild_drop.jn` | 1 运行期 | `val (own a, _, n) = t`，`_` 丢掉一个 `UniqueMove` | `good` pass（无泄漏、无双析构） | — |
| H08b～f | `h08b_…`～`h08f_…` | 1 | `own t.p0` 部分移出、嵌套兄弟、`while is` 反复消费、`for` 借用期 `push`、`guard is` 后读宿主 | `E0214` / `E0201` / `E0201` / `E0202` / `E0201`；后四者 `--unchecked` 均出运行期违例 | — |

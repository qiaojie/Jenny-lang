# 规范“编译器待补 / 待实施”标记清点

- **任务：** [`T-20261115-spec-pending-markers-census`](../handoff/T-20261115-spec-pending-markers-census.md)（`claude-acceptance` → `claude-code`，用户 2026-11-15 指定）
- **起点：** `S2.2` 的 `1bd9343d`；探针在这个提交上跑，`node compiler/src/jenny.ts check`（涉及运行期的跑 `run --fn`），输出原样存在 [`2026-11-15_spec_pending_markers_census_probes/results.txt`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/results.txt)。
- **状态：** 自检通过，待独立验收。

## 1. 清单与口径

### 1.1 grep 口径

起点上分三层检索 `docs/design/specs/`（`archive/` 不在其中）：

| 层 | 检索词 | 命中 |
| :-- | :-- | :-- |
| ① 任务书指定 | `编译器待实施`、`编译器待补`、`待实施（独立切片）` | 规范正文 8 处（`core/01` 3、`core/02` 2、`core/04` 1、`next/00` 1、`next/01` 1）；`next/08` 登记表 17 行；`待实施（独立切片）` 0 处 |
| ② 近义写法 | `尚未实现`、`尚未实施`、`尚未收口`、`尚未落地`、`未接入`、`检查器仍`、`现行检查器`、`编译器仍`、`MVP 编译器`、`不在 MVP`、`独立切片`、`后续切片`、`随 S<n>` 等 | `core/04` §5.4 一处落地状态说明（“`DropEff` 计入点尚未实现”）；其余命中见 §1.3 |
| ③ 其他卷的未决标记 | `🔬`、`待拍板`、`待裁定` | 不属“编译器待补”，不清点（`tests/reverify/M/W0_open_markers.md` 已按“规范未决”口径处理过） |

起点和任务书写的“28 处”口径一致吗：任务书的 grep 按**文件内含该词的行数**数，`core/02` 当时有 5 行；`D114`、`D115` 落地后 `core/02` 的 3 处已在对应任务里删掉，现在只剩 2 行。所以现在的总数是 8 + 17 + 1 = **26 处**。`D114`（§2.1 `own` 调用点）、`D115`（§3.4 第 4 条钩子认定）已登记、已关闭，不再核对。

### 1.2 清单与结论总览

| # | 位置 | 结论 | 处理 | 台账 |
| :-: | :-- | :-: | :-- | :-- |
| 1 | `core/02` §2.2.1 `new` 接管操作数 | 已实现 | 删标记 | —— |
| 2 | `core/02` §3.4 `drop x` 与析构钩子 | 部分实现（仅 `E0222`） | 标记收窄到第 7 条 | `D131` |
| 3 | `core/01` §1.2 类型构造 `T { v }` | 部分实现 | 保留，加台账号 | `D123` |
| 4 | `core/01` §2.1 数组构造 | 部分实现 | 保留，加台账号 | `D123`、`D124` |
| 5 | `core/01` §6 第 6 条 引用构造器不得直接嵌套 | 已实现 | 删标记 | —— |
| 6 | `core/04` §5.1 派生约束事实 | 未实现 | 保留，加台账号 | `D125` |
| 7 | `next/00` §1.7.1 构造器组合矩阵 | 部分实现 | 保留，加台账号 | `D126` |
| 8 | `next/01` §3.1 第 4 条 实例化后检查 | 部分实现 | 保留，加台账号 | `D127`、`D128` |
| 9 | `next/08` `E0211`（绑定变体、`for` 两处 `own`） | 已实现 | 删标记 | —— |
| 10 | `next/08` `E0217`（扩义、字符串字段进节点） | 已实现 | 删标记 | —— |
| 11 | `next/08` `E0219` | 已实现 | 删标记 | —— |
| 12 | `next/08` `E0220` | 已实现 | 删标记 | —— |
| 13 | `next/08` `E0221` | 已实现 | 删标记 | —— |
| 14 | `next/08` `E0222` | 未实现 | 保留，加台账号 | `D131` |
| 15 | `next/08` `E0224` | 未实现 | 保留，加台账号 | `D132` |
| 16 | `next/08` `E0225` | 已实现 | 删标记 | —— |
| 17 | `next/08` `E0306` | 已实现 | 删标记 | —— |
| 18 | `next/08` `E0307` | 已实现 | 删标记 | —— |
| 19 | `next/08` `E0311` | 已实现 | 删标记 | —— |
| 20 | `next/08` `E0312` | 已实现 | 删标记 | —— |
| 21 | `next/08` `E0313` | 部分实现 | 保留，加台账号 | `D129` |
| 22 | `next/08` `E0314` | 部分实现 | 保留，加台账号 | `D123`、`D124` |
| 23 | `next/08` `E0315` | 部分实现 | 保留，加台账号 | `D123` |
| 24 | `next/08` `E0320` | 已实现 | 删标记 | —— |
| 25 | `next/08` `W0202` | 部分实现 | 保留，加台账号 | `D130` |
| 26 | `core/04` §5.4 `DropEff` 落地状态 | 未实现 | 保留，加台账号 | `D133` |

合计：**已实现 13 处**（标记已删），**部分 / 未实现 13 处**（全部登记）。另有一条顺带发现：`D134`（元组解构 `val (a, b)` 文法与正文不一致，不是“待补”标记）。没有“拿不准怎么判”的项；`D123`（`void` / `never` 口径）、`D124`（码）、`D128`、`D134` 是**登记后待用户裁定**的规范问题，见 §4。

### 1.3 近义检索的其余命中（不清点，说明原因）

| 命中 | 位置 | 为什么不清点 |
| :-- | :-- | :-- |
| “MVP 编译器不实现 / 不在 MVP 编译器实现范围”（并发、栈动态分配、`next/02`、`next/07` 卷首、`core/04` 子任务错误） | `core/04` §3 附近、`next/02`、`next/07`、`next/00` §1（deferred 关键字） | vNext 候选卷的设计状态，编译器按 `E0109` 门禁整体挡住，不是“规范已落、编译器漏做” |
| `VecDeque` 行“待按同一口径补” | `core/05` 第 326 行 | 规范内容待补，不是编译器 |
| “实现待定”“尚未推演” | `tests/`、`tests/independent/`、`tests/axiom_r1/` | 历史推演报告，不是现行规范条文 |
| 提案状态行“待实施”“尚未落地” | `proposal/checker_fail_closed_soundness_proposal.md` 第 5 行、`proposal/builtin_iteration_declaration_proposal.md` 第 526 行、`proposal/handle_unique_ownership_and_weak_split_proposal.md` 第 372 行 | 提案文档的状态，口径不同；没有逐条核对（任务书的范围是规范里的标注） |
| `next/08` 状态说明里的 `已分配` | 第 30 行 | 状态定义；现表中没有 `已分配` 行 |

## 2. 逐处核对

下面每处都写：规范要求什么、怎么测的、实测结果、结论。探针文件都在 [`2026-11-15_spec_pending_markers_census_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/)，逐文件诊断码汇总在 `results.txt`。

### 2.1 `core/02` §2.2.1 `new` 接管操作数 —— 已实现

规范五条：① `TrivialCopy` 按位复制；② 其余值须为临时值或 `own`，不隐式 retain；③ 消费式解壳（`new shared own raw`）；④ `new heap own p`（`p: heap T`）报 `E0306`；⑤ 泛型 `T` 不解壳。

| 探针 | 实测 |
| :-- | :-- |
| `a1_new_trivial`（`new heap i64 { 42 }`、`new heap n`） | 零诊断 |
| `a1_new_temp`（记录字面量临时值） | 零诊断 |
| `a1_new_unique_noown`（`UniqueMove` 不写 `own`） | `E0211` |
| `a1_new_drop_type_noown`（有钩子的类型不写 `own`） | `E0211` |
| `a1_new_own_ok` + `run --fn main` | 零诊断；`✓ main：pass` |
| `a1_new_own_then_use2`（`new heap own p` 后再读 `p`） | `E0201` |
| `a1_new_shared_noown`（`p: heap P`，`new heap p`） | `E0211`、`E0306` |
| `a1_new_generic_ok` | 泛型 `new heap own x` 结果按 `heap T` 过检查（噪声 `E0311` 是探针没写绑定类型） |

第 3 条只对 `gc` / `shared` 类型头成立，是 vNext：`a1_new_unwrap_shared` 在 `--allow-vnext` 下零诊断，`a1_unwrap_run --unchecked` 报 `不可执行：new gc（vnext）`。vNext 的类型本身不被类型检查（`new gc A { … }` 可以赋给 `heap A`，`a1_mis2` 零诊断），属于 vNext 回归的整体状态，不在本节“编译器待补”的口径内。

**结论：已实现**（MVP 范围；第 3 条随 vNext 存储类回归）。依据：语料 `E0306-N1/P1`、`E0307-N1/P1`、`E0211-N*` 与上表探针。标记改写为“第 3 条的 `gc` / `shared` 类型头随 vNext 回归”。

### 2.2 `core/02` §3.4 `drop x` 语句与析构钩子 —— 部分实现（只差第 7 条 `E0222`）

| 规则 | 探针与实测 |
| :-- | :-- |
| 定义：`drop x` 提前执行出口动作；之后 `Moved` | `a2_ok_basic` 零诊断；`a2_use_after` `E0201`；`a2_run_timing`：`early`（`drop r` 处）与 `notdropped`（出口）都在钩子行 `assert 失败 @…:4:5`，钩子在 `drop r` 处执行 |
| φ-Join | `a2_phi_join` 零诊断；`a2_run_cnt` 的 `t`（`c = true`）、`f`（`c = false`）两条路径钩子都执行（`INDEX_OUT_OF_BOUNDS @…:6:18`）；`a2_run_phi` 的 `t`、`f` 在 `Vec` 字段上无 `DOUBLE_DROP` / 泄漏 |
| 循环内 `drop` 循环外绑定 | `a2_loop2` `E0201` |
| `drop` 后重新初始化 `var` | `a2_reinit_var` 零诊断；`run --fn reinit` pass |
| 类型表：栈值 / `Vec` / `heap T` / `String` | `a2_run_phi` 的 `loopdrop`、`heapdrop`、`strdrop` 都 pass；`a2_string`、`a2_vec`、`a2_heap` 零诊断 |
| 第 2 条：字段单独释放 `E0214`、函数调用形态 `E0111` | `a2_field` `E0214`；`a2_call_form` `E0111` |
| 第 3 条：只读 / `mut` 形参 | `a2_readonly_param`、`a2_mut_param` 都 `E0211` |
| 第 4 条：直接调用钩子 `E0220`；钩子认定 `E0228` | `a2_direct_hook` `E0220`；`E0228` 语料见 `D115` |
| 第 5 条：钩子体内 `self` | `a2_h_consume`、`a2_h_ownself_arg`、`a2_h_overwrite`、`a2_h_valown` 都 `E0219`；`a2_h_field_ok` 零诊断（`drop self.f`、`own self.f` 豁免）；`a2_h_field_then_whole` `E0201`；`a2_h_self_method_ok` 零诊断 |
| 第 6 条：`E0221` | `a2_trivial`、`a2_view`、`a2_weak`（弱柄）都 `E0221`；`a2_gen_drop`（泛型 `drop x`）零诊断，与规范一致 |
| 第 7 条：`E0222`（`async` 钩子、钩子体内 `.await`） | **`a2_async`、`a2_await_in_hook` 在 `--allow-vnext` 下零诊断**（MVP 下是 `E0109`） |
| 第 9 条：`E0226`、第 10 条：`E0517` | `a2_view_hook` `E0226`；`a2_spec_hook` `E0517` |

**结论：部分实现。** 只有第 7 条 `E0222` 未实现，登记 `D131`（随 `async fn` / 并发卷回归）。小节标题的标记收窄为“第 7 条 `E0222` 编译器待补，台账 `D131`”。钩子认定另有 `D121` 两处缺口，是缺陷，不是待补标记。

### 2.3 `core/01` §1.2 类型构造 `T { v }` —— 部分实现

| 探针 | 实测 |
| :-- | :-- |
| `a3_ok2`（`i64 { 42 }`、`i64 { s }`（`s: i16` 拓宽）、`bool { true }`、`f64 { 1.5 }`） | 零诊断 |
| `a3_narrow`（`i32 { x }`，`x: i64` 窄化） | `E0345` |
| `a3_two`（`i64 { 1, 2 }`）、`a3_zero`（`i64 { }`）、`a3_i_fill`（`i64 { fill: 1 }`） | `E0314` |
| `a3_str`（`str { t }`）、`a3_s_ident`（`String { t }`）、`a3_lit2`（`literal { t }`） | `E0315` |
| `a3_nodecl`（`val a = i64 { 42 }` 免标注） | 零诊断 |
| `a3_s_lit`（`String { 1 }`）、`a3_st_lit`（`B { 1 }`）、`a3_i_field`（`i64 { x: 1 }`）、`a3_void2`（`void { t }`）、`a3_never`（`never { t }`） | **`E0105` 解析错误**，规范要求语义层的 `E0315` / `E0314` |

**结论：部分实现。** 规范的核心规则都在；只有几种拼写在解析层以 `E0105` 拒绝（拒绝本身没错，码不同），登记 `D123`。

### 2.4 `core/01` §2.1 数组构造 —— 部分实现

| 探针 | 实测 |
| :-- | :-- |
| `a4_ok`、`a4_nodecl`、`a4_fill_once`（`[3]i64 { fill: 7 }`） | 零诊断 |
| `a4_few`、`a4_many`（元素个数不符） | `E0314` |
| `a4_fill_nonarr`（`i64 { fill: 2 }`） | `E0314` |
| `a4_n_runtime`（`[n]u8 { fill: 0 }`，运行期 `n`） | `E0344` |
| `a4_struct_fill`（`Brush { fill: 1 }` 按字段解释） | 零诊断 |
| `a4_mix`（`{ 1, fill: 2 }`）、`a4_arr_field`（`[3]i64 { x: 1 }`）、`a4_oldsyntax`（`[0; 256]`） | `E0105` 解析错误（文法本就不收混用；`[0; 256]` 符合“已删除”） |
| **`a4_fill_run`：`[2]Vec<i64> { fill: Vec.new() }`** | **`check` 零诊断；`run --fn f` → `✗ f：violation [DOUBLE_DROP] Vec 缓冲区被重复释放`** |

**结论：部分实现。** ① `fill` 不检查 `TrivialCopy(T)`，检查通过后运行报 `DOUBLE_DROP`，登记 `D124`（运行违例，规范没写违反时的码，待裁定）；② 混用 / 字段写法的 `E0105` 并入 `D123`。

### 2.5 `core/01` §6 第 6 条 引用构造器不得直接嵌套 —— 已实现

规范：MVP 只有 `heap`，直接内层只能是值类型；`heap heap T` 报 `E0304`；`heap str` / `heap []T` 仍 `E0203`。`matrix_result.txt` 第一、二行：`heap` / `heap?` × {`Node`、`Vec<i64>`、`dyn`、`fn`} 零诊断，× `str` `E0203`，× `heap Node`、`i64?` `E0304`，与规范一致。语料 `E0304-N1…N11/P1…P3` 全 `run`。

**结论：已实现。** 删标记。

### 2.6 `core/04` §5.1 派生约束事实 —— 未实现

规范：类型形参直接出现在引用构造器之下时，派生事实“`T` 不得为引用构造器类型”进蓝图摘要与 `--ai-json`，在调用图上求最小不动点。实测 `check --ai-json a8_nonheap_ok.jn`：输出里只有 `fenceDiagnostics`、`segments`（`nodeKinds`、`diagnostics`）、`pairedDiagnostics` 与计数，没有任何派生事实字段；`compiler/src` 里没有对应实现（`grep` “派生约束”“derived”无命中）。

**结论：未实现。** 登记 `D125`。

### 2.7 `next/00` §1.7.1 构造器组合矩阵 —— 部分实现

用脚本 [`matrix.sh`](../design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/matrix.sh) 生成 14 个外层 × 7 个内层的形参类型 `fn bad(p: 外层 内层)`，`--allow-vnext`，结果在 `matrix_result.txt`：

| 行 | 与规范矩阵 |
| :-- | :-- |
| `heap` / `heap?` | 全部一致 |
| `handle` / `handle(own)` / `borrow` / `borrow(mut)` | `Node`、`Vec`、`str`（`E0203`）、`heap Node` / `i64?`（`E0304`）一致；**`dyn Tq`、`fn() -> void` 内层报 `E0203`，矩阵写 `E0304`** |
| `gc` / `gc?` | `str` 零诊断（矩阵 `E0203`） |
| `gc(weak)` | `dyn`、`fn` 零诊断（矩阵 `E0304`），`str` 同上 |
| `raw` | `str`、`dyn` 零诊断（矩阵 `E0203`、`E0304`） |
| `arena` | `dyn`、`fn` 零诊断（矩阵 `E0304`） |
| `arena(mut)` | `Vec`、`str`（矩阵 `E0323`）、`dyn`、`fn`（`E0304`）零诊断 |
| `shared(mutex)` / `shared(mutex, weak)` | `str`（矩阵 `E0704`）、`dyn`、`fn`（`E0304`）零诊断 |

`gc` / `raw` / `arena` / `shared` 都是 vNext 存储类，MVP 下被 `E0109` 整体挡住，所以矩阵这几行在 `--allow-vnext` 下才可见。现行的 `heap`、`handle`、`borrow` 行除 `dyn` / `fn` 两列的码外一致。

**结论：部分实现。** 登记 `D126`：① 现行行的码（两种拒绝，码不同）；② vNext 行随各卷回归。

### 2.8 `next/01` §3.1 第 4 条 实例化后检查 —— 部分实现

规范：类型实参代入后，实例化签名、函数体中出现的每个类型（含 `new` 结果类型、局部绑定类型）及泛型类型实例的字段类型都再过一次矩阵，违者在实例化点报 `E0305`。

| 探针 | 实测 |
| :-- | :-- |
| `a8_field_inst`（`Box<heap U>` 作形参，字段 `heap T`） | `E0305` |
| `a8_boxed_ret`（签名位 `-> heap T`，`T := heap U`） | `E0305`（另有 `E0203`、`E0311` 噪声） |
| `a8_explicit`（显式 `mk<heap U>(…)`） | `E0305`（另有 `E0203`） |
| 语料 `E0305-N1…N14`（别名、显式 / 推断实参、方法实参） | 全 `run` |
| **`a8_body_only`：`fn boxed<T>(own x: T) -> i64 { val h: heap T = new heap own x … }`，以 `heap U` 调用** | **零诊断**（体内 `heap T` 代入后是 `heap heap U`，应报 `E0305`） |
| `a8_body_opt`（同形，`S` 为 `heap S` 实参） | 零诊断 |
| **`a8_spec_ex`：规范例子 `fn boxed<T>(own x: T) -> heap T { return new heap own x }`** | **`E0203`“视图不得驻留堆上”**；`a8_bound`（`T: Eq`）同样 `E0203`，没有找到能通过的写法 |

**结论：部分实现。** ① 体内类型不复查，登记 `D127`；② 规范自己的例子被 `E0203` 拒绝，登记 `D128`（待裁定：改例子还是改编译器）。

### 2.9 `next/08` 登记表各行

| 码 | 要求 | 探针 / 语料 | 实测 | 结论 |
| :-- | :-- | :-- | :-- | :-: |
| `E0211` 绑定变体 | 借用绑定交出所有权；`for` 两处 `own` 不配对 | `e211_for2`（`for own x in v`）、`e211_for3`（`for x in own v`）、`e211_for5`、`e211_srcmove`（`val e = v[0]`）、`e211_borrowbind`；语料 `E0211-N10…N17` | 都 `E0211`；`e211_for4`（两处都写 `own`）零诊断 | 已实现 |
| `E0217` | 载荷 > 8B 或字段非 `TrivialCopy ∧ Send`；`String` / `literal` / `parent` 进节点 | `e217_str_ok`（`Msg(String)`、`Lit(literal)`、`Mixed(i64, String)`）零诊断；`e217_vec` `E0217`；`e217_struct_big`（16B）`E0217`；`e217_str`（`Wide(i64, i64)` 同在）`E0217`；`e217_run` 运行 pass；语料 `E0217-N1…N3/P1` | 与规范一致（`e217_view` 的 `str` 载荷先 `E0203`） | 已实现 |
| `E0219` | 钩子体整体消费 `self` | 语料 `E0219-N1/P1`；`a2_h_*` | `E0219` | 已实现 |
| `E0220` | 直接调用钩子 | 语料 `E0220-N1/P1`；`a2_direct_hook` | `E0220` | 已实现 |
| `E0221` | `TrivialCopy` / 视图 `drop` | 语料 `E0221-N1/N2/P1`；`a2_trivial`、`a2_view`、`a2_weak` | `E0221` | 已实现 |
| `E0222` | `async` 钩子 / `.await` | `a2_async`、`a2_await_in_hook`、语料 `E0222-N1/P1`（`gap`） | `--allow-vnext` 下零诊断 | 未实现 → `D131` |
| `E0224` | `spawn_local` 非闭包字面量 | 语料 `E0224-N1/P1`（`known`） | 用例要 `import std.fiber`，先报 `E0347`；规则本身未实现 | 未实现 → `D132` |
| `E0225` | `fn[copy k]` 要求可拷贝 | `e225_a`（`Vec`）、`e225_b`（视图）`E0225`；`e225_ok` 零诊断；语料 `E0225-N1/N2/P1` | 与规范一致 | 已实现 |
| `E0306` | `new heap own p`，`p: heap T` | 语料 `E0306-N1/P1`；`a1_new_shared_noown` | `E0306` | 已实现 |
| `E0307` | `new` 作用于弱引用 / `borrow` / `raw` 头 | `e307_b`、`e307_r`、`e307_gw2`（`--allow-vnext`）；语料 `E0307-N1/P1` | `E0307` | 已实现 |
| `E0311` | 声明的结果类型本行不可见 | `e311_a`（`val a = g()`）、`e311_b`（数组字面量）`E0311`；`e311_c`（六种名义构造）、`e311_d`（变体）零诊断；语料 `E0311-N*/P*` | 与规范一致 | 已实现 |
| `E0312` | 字面量无任何类型约束 | `e312_a`（`val a = 5`）、`e312_b`（`1 + 2`）、`e312_d`；`e312_c` 零诊断；语料 `E0312-N1/P*` | 与规范一致 | 已实现 |
| `E0313` | 字面量超范围 / 不能精确表示 | `e313_i8`、`e313_u8neg`、`e313_big`、`e313_f_int`、`f1`（`f32 = 16777217`）、`f6` 报 `E0313`；`e313_min`、`e313_ok`、`f2`、`f7` 零诊断。**`f3`（`f32 = 1e39`）、`f4`（`1e-50`）、`f8`（`f64 = 1e400`）、`f9`（`1e-400`）、`f10`（`3.5e38`）零诊断** | 整数与精确表示已实现；浮点舍入后溢出 / 下溢不报 | 部分实现 → `D129` |
| `E0314` | 初始化项与构造头种类不符 | 见 §2.3、§2.4；语料 `E0314-N1/N2/P1/P2` | 主体已实现；部分拼写 `E0105`；`fill` 不查 `TrivialCopy` | 部分实现 → `D123`、`D124` |
| `E0315` | 构造头不可构造 | 见 §2.3；语料 `E0315-N1/N2/P1/P2` | 标识符初始化项已实现；字面量初始化项与 `void` / `never` 头是 `E0105` | 部分实现 → `D123` |
| `E0320` | `val` 中的可反驳模式 | `e320_b`（`val E.A(x) = e`）、`e320_e`（`val 3 = n`）`E0320`；`e320_d`（结构体字段模式，不可反驳）零诊断；语料 `E0320-N1/P1` | 与规范一致（`e320_a` 元组模式是 `D134`） | 已实现 |
| `W0202` | 相邻构建 `FlowImpl` 边集扩大 | `verify/flow_summary.ts` 的 `diffSummaries`；单测 `tests/sema/flow_summary_tests.ts` T3；`grep -rn diffSummaries compiler/src compiler/tools` 除定义处无调用；语料 `W0202-N1` 是 `gap`（“单文件检查无法给出”） | 差分函数有、有单测，没有命令行驱动 | 部分实现 → `D130` |

### 2.10 `core/04` §5.4 `DropEff` —— 未实现（已有交接单）

规范落地状态说明自己写明“计入点尚未实现”。实测（`de/` 包：`lib` 授予 `IO`，根包授予 `[]`，`lib.Res` 的钩子里 `io.println("x")`，根函数只写 `val r: Res = mk()`）：

- `de/case.jn`：**零诊断**（应报 `E0204`，钩子确实执行 `IO`）；
- 对照 `de/ctl.jn`（根包直接 `io.println("y")`）：报 `E0204`。

交接单 [`T-20261112-dropeff-inference`](../handoff/T-20261112-dropeff-inference.md) 已经存在（计划 §7 表 2″，先交结构设计卡），但台账里没有对应条目，容易重蹈 `D114` / `D115` 的覆辙。**结论：未实现，已有交接单，补登 `D133`。**

### 2.11 顺带发现：元组解构（`D134`）

`e320_a`（`val (a, b) = t`）和 `t1`（`val t: (i64, i64) = (1, 2)` 再解构）报 `E0105`“期望类型名，得到 `(`”。core/01 §7、next/00 §2.1 第 204 行把 `val (a, b) = pair` 当作合法写法，而附录 A 的 `Pattern` 没有元组模式产生式，全库语料也没有一处用到。这是规范内部（正文与文法）不一致，不是“待补”标记，登记 `D134` 待裁定。

## 3. 对规范的修改

只改状态标注文字，不改语义；`diag-sync`、`diag-check` 通过（129 码）。

- **删标记（已实现）：** `core/02` §2.2.1（改为“第 3 条的 `gc` / `shared` 类型头随 vNext 回归”）；`core/01` §6 第 6 条；`next/08` 的 `E0211`、`E0217`、`E0219`、`E0220`、`E0221`、`E0225`、`E0306`、`E0307`、`E0311`、`E0312`、`E0320` 改成“已实现”（与表里其他行的写法一致）。
- **加台账号（部分 / 未实现）：** `core/02` §3.4（收窄到第 7 条，`D131`）；`core/01` §1.2（`D123`）、§2.1（`D123`、`D124`）；`core/04` §5.1 派生约束事实（`D125`）、§5.4 落地状态（`D133`）；`next/00` §1.7.1（`D126`）；`next/01` §3.1 第 4 条（`D127`、`D128`）；`next/08` 的 `E0222`（`D131`）、`E0224`（`D132`）、`E0313`（`D129`）、`E0314`（`D123`、`D124`）、`E0315`（`D123`）、`W0202`（`D130`）。

没有补语料：已实现的 13 处都有现成的 `run` 语料覆盖（表中已列编号）；`D123`、`D124`、`D129` 等新缺陷的语料随修复补。

## 4. 归属建议与总表

| 台账 | 内容 | 建议归属 | 理由 | 优先 |
| :-- | :-- | :-- | :-- | :-: |
| `D124` | `[N]T { fill: v }` 不查 `TrivialCopy(T)`，`run` 报 `DOUBLE_DROP` | **构造 / 字面量小单**（先裁定违反时的码） | 唯一一项“检查通过、运行违例”；改动点在 `decl_check` 数组构造 | 高 |
| `D123` | 构造表达式部分拼写在解析层 `E0105` | 同上小单；`void` / `never` 先裁定口径 | 改动点是 `rd_parser` 的构造表达式试探解析与 `decl_check` | 中 |
| `D129` | `E0313` 浮点溢出 / 下溢不报 | 同上小单 | 都在字面量定型处，同文件同批最省 | 中 |
| `D126` ① | 现行行 `handle` / `borrow` × `dyn` / `fn` 码 `E0203` vs `E0304` | 同上小单（先确认矩阵与 `E0203` 哪边对） | 一两处码的统一，量很小 | 低 |
| `D125`、`D127` | 派生约束事实、实例化后体内类型复查 | **泛型实例化检查切片**（独立小切片），先清 `D128` | 改动点在 `decl_check` 实例化与 `--ai-json` / `.jnsum`，与 `jrt` 无交集，不并进 `S2.2-3`、`S2.2-4`（后者是句柄 / 借用的矩阵与模糊测试） | 中 |
| `D128` | 规范例子被 `E0203` 拒绝 | **待用户裁定**（改规范例子，或未约束 `T` 的 `heap T` 在实例化点判视图） | 两边都说得通，不自行择一 | 先于 `D127` |
| `D133` | `DropEff` | 已有交接单 `T-20261112-dropeff-inference`，等用户派发 | 计划 §7 表 2″，`S2.2` 已合回 `develop` | 中 |
| `D130` | `W0202` 差分无驱动 | 增量构建 / `spindle` 驱动切片（现无排期） | 差分函数已有；缺的是读上次构建摘要的入口 | 低，不挡别的 |
| `D126` ②、`D131`、`D132` | vNext 矩阵各行、`E0222`、`E0224` | 随对应 vNext 卷回归（next/02–04、06；并发库 `std.fiber`） | MVP 下被 `E0109` 整体挡住，不是漏做 | 随 vNext |
| `D134` | 元组解构文法与正文不一致 | **待用户裁定** | 补文法并实现，还是改正文 | 低 |

建议顺序：先用户裁定 `D124`（码）、`D128`、`D134`、`D123` 的 `void` / `never` 口径；再派“构造 / 字面量小单”（`D124`、`D123`、`D129`、`D126` ①）；`DropEff` 与“泛型实例化检查切片”按用户排期。

## 5. 不做的与局限

- 没有改编译器，没有修任何缺陷。
- 探针只覆盖规范明写的规则；规则之间的交互（例如泛型体内实例化与 `own` 的组合）没有穷举。
- vNext 各行（`gc`、`raw`、`arena`、`shared`）在 `--allow-vnext` 下的“零诊断”是检查器对 vNext 类型整体不检查的反映，不是逐条登记的失败；它们归 vNext 回归。
- `docs/design/archive/` 没有动；提案文档里的状态行没有核对。

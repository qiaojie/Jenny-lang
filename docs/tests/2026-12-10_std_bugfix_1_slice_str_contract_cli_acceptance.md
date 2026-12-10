# 验收报告：T-20261211-std-bugfix-1-slice-str-contract-cli（标准库清障包 1：`D429`、`D351`、`D443`、`D446`、`D449`）

- **验收线**：`claude-acceptance`（独立验收，编排批次 `B-20261211-std-bugfix-1`）
- **验收对象**：`ecbc5fb5`（最终代码提交 `a84abc62b`，相对 merge-base `c3fb906e` 改动 24 个文件）
- **基线对照**：merge-base 只读导出副本 `/tmp/jenny_orch_export_HkHN9e`
- **交接单**：[`T-20261211-std-bugfix-1-slice-str-contract-cli.md`](../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md)；**任务日志**：[`T-20261211-std-bugfix-1-slice-str-contract-cli.md`](../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md)
- **留出探针**：[`2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/`](./2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/)（`bash run_probes.sh <compilerRoot>` 一键对拍）
- **报告文件名**：按编排提示词写作 `2026-12-10_…`（验收实际日期 2026-12-11）

## 结论

**已验收**（`PASS_WITH_NOTES`）。5 项缺陷全部为根本修复，留出探针 `h01`～`h07` 共 58 格加 `D449` 5 个 CLI 场景全部符合预期（运行类格双后端 1:1），撤回变异 7 刀中 5 刀精准转红、2 刀被同单另一道防线或语言规则掩盖（已逐一说明，不构成漏测）。另有 1 处**实施日志没有申报的 C99 行为变更**（属正向修复，见“需留意事项”第 1 条）和 1 条新登记的基线既有缺陷 [`D453`](../ledger/compiler.md#d453)（检查器侧，与本单根因独立）。

## 1. 门禁实测（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 50 / 50 通过（复用 PREFLIGHT 在 `a84abc62` 上的实测；`E16x --full` 本次实跑 3238 条 × 5 遍 + CLI 壳 16 条，差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `98 / 41 / 5 / 214 / 161 / 32 / 13`，与 `develop` 基准 7 项增减全为 0（与实施日志一致） |
| `impact_scan` | 可比文件 9057 个，预测外变化 0 处（预测为三类全空） |
| 新种子 `fuzz` | `331177001`：健全性缺陷 0 / 0，GC 审计 0，R5b 0；`331177002`（`--gc-fault`）：同为 0 |
| `formal_check` | 未触发（未改 `formal/` 触发路径） |
| 健全性相关分项 | `E23` 健全性缺陷 0 / 0；`E24` 0 / 0；`E27` / `E29` 异常 0；`E34` 被接受单元能力跳过 0 |

验收线本地补跑（验收 worktree 导出副本 `/tmp/acc_mut`，未改代码时）：`node tests/c99/std_bugfix_1_tests.ts` **13 / 13 通过**，与实施日志一致。

## 2. 实测核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `std_bugfix_1_tests` 13 / 13 | 本地复跑 13 / 13 ✅ |
| `regress` 50 / 50、`--catalog` 一致、`impact_scan` 0、`patch_census` 增减 0 | 与主控事实块一致 ✅ |
| `spec_corpus --cross-check` 3238 × 5 + CLI 16 差异 0 | 与主控 `E16x` 实跑一致 ✅ |
| fuzz `331177000`（变异体 2090、缺陷 0） | 主控不再重跑该种子；主控新种子 `331177001` / `331177002` 均为 0，批次 `fuzz_seeds.json` 已登记 `331177000` ✅ |
| 撤回变异 8 / 8 转红 | 未逐刀复跑（另做 7 刀独立变异，见 §4） |
| 台账 5 条推进 `待验收` | 总览表状态列与排期列更新、详情卡片状态轨迹只追加；`D450` 新增行与卡片齐全 ✅ |

## 3. 五维留出探针

全部探针在验收提交与基线副本上各跑一遍（`dual.ts`：`check` → `jrt` → C99 对拍）。下表“基线”列只列与验收提交不同的格。

### 3.1 `D351`（`h01_str_generic.jn`，17 格）

| 格 | 构造 | 验收提交 jrt / C99 | 基线 jrt / C99 |
| :--- | :--- | :---: | :---: |
| `h01_id_str_direct` | `id<str>("hi").loud()`（泛型返回不落绑定直接分派） | 10 / 10 | **20** / 10 |
| `h01_id_string_direct` | `id<String>("hi").loud()` | 20 / 20 | 同 |
| `h01_generic_bound_str` / `_string` / `_lit` | `pick<S: Shout>` 显式 `str` / `String` / 推断 `literal` | 10/10、20/20、30/30 | **20**/10、同、**20**/30 |
| `h01_vec_str` / `h01_vec_str_lit_get` | `Vec<literal>` 取元素直接分派 / 落 `str` 绑定后分派（`Vec<str>` 被 `E0203` 拒绝，改测 `Vec<literal>`） | 30/30、10/10 | **20**/30、**20**/10 |
| `h01_opt_str` / `h01_opt_string_lit` / `h01_opt_lit_to_str` | `str?` / `String?` / `literal?` 绑字面量 | 10/10、20/20、30/30 | **20**/10、同、**20**/30 |
| `h01_tuple_str` / `h01_arr_elem_str` | 元组分量 `str`、`[2]str` 下标取元素 | 10/10、10/10 | **20**/10、**20**/10 |
| `h01_struct_field_str_view` | `String.as_str()` 得 `str` | 10 / 10 | 同 |
| `h01_vec_string_push_lit` | `Vec<String>.push("hi")` | 20 / 20 | 同 |
| `h01_id_infer_lit` | `give("hi").loud()`（推断 `literal`） | 30 / 30 | **20** / 30 |
| `h01_match_shell_str` | `match` 壳产出 `str` | 10 / 10 | **20** / 10 |
| `h01_assign_field` | 元组字段覆写 `t.p0 = "zz"`（`str`）+ `t.p1 = "yy"`（`String`） | 30 / 30 | **40** / 30 |

第 0 步核对补充要求的四个泛型 / 内建边界场景（`id<str>("hi").loud()`、容器元素分派、泛型负载 `T=str`、`str?` 绑字面量）全部双端一致；其中“泛型结构体 / 枚举负载 `T=str`”在语言上不成立（`str` 是视图，不满足 `NonView`；`Vec<str>` 报 `E0203`），实施方改测 `Box<literal>` / `Wrap<String>`，本报告另补 `Vec<literal>`。

### 3.2 `D429`（`h02_arr_slice.jn`，20 格）

构造来源维度全扫：结构体字段、泛型结构体字段、函数返回、泛型函数返回 `[2]T`、`val b = a` 复制、元组分量、嵌套数组内层 `m[1]`、`const` 数组、`Vec<[2]i64>` 取元素、`mut` 形参 `as_mut_slice()`、泛型 `T.default()` 产出 `[3]i64`、覆写赋值、两级 `split_at_mut`、泛型 `idg([…])`、`([2]i64)?`、`! E` 返回、`if` 壳、`[2]Pt` 字面量与 `[3]Pt { fill: … }`。

- 验收提交：**20 / 20 双端一致**（C99 值与 jrt 值逐格相等）；
- 基线：除 `h02_arr_impl_d341`（`impl … for [3]i64` 直接分派，`D341` 已修）外 **19 格 jrt 均 `illtyped：未定义的方法 view.*`**，C99 均正确——确认全部落在 `D429` 根因上，且修复覆盖了实施方测试没有直接写到的 13 种来源（字段、返回、复制、常量、默认值、可空、可失败等）。

### 3.3 `D443`（`h03_solo_pair/`、`h04_pkg/`、`h07_two_traits_same_target/`）

| 格 | 维度 | 构造 | 验收提交 | 基线 |
| :--- | :--- | :--- | :---: | :---: |
| `h03_local_abs_no_leak` | 同名异源（本地 vs `std`） | 无清单单文件 `import std.math` + 本地 `fn abs_i64(x) { return x }`，`abs_i64(-5)` | -5 / -5 | 单独复现：jrt -5，**C99 误报 `CONTRACT_VIOLATION`**（串挂 `std.math.abs_i64` 的 `ensures result >= 0`） |
| `h03_std_abs_ok` | 模块限定 | `math.abs_i64(-6)` | 6 / 6 | （基线本文件被 `D446` 误报 `E0513` 拦住） |
| `h03_method_generic_bad` | `.jni` / `.jn` 配对 | `.jni` `impl<T> Box<T>`、`.jn` `impl<U> Box<U>`（形参改名）方法 `ensures` 违例 | 双端 `CONTRACT_VIOLATION` | 同上 |
| `h03_trait_method_bad` | 配对 + trait | `impl Getter for Box<i64>` 方法 `ensures` 违例 | 双端 `CONTRACT_VIOLATION` | 同上 |
| `h03_first_bad` | 配对自由函数 | `first` 自身 `ensures` 违例（同时 `import std.slice`） | 双端 `CONTRACT_VIOLATION` | 同上 |
| `h03_std_take_ok` | 模块限定 | `mem.take(mut s)` 后 `s == null` | 4 / 4 | 同上 |
| `h04_a_ok` | 同名异源（两个包内模块同名 `Bag` / `mk`） | `a.mk()` 满足 `a` 自己的 `ensures result == 1` | 2 / 2 | **C99 误报 `CONTRACT_VIOLATION`**（裸名 `mk` 串到 `b.mk` 的 `ensures result == 2`） |
| `h04_a_bad` / `h04_b_bad` | 模块限定 | `a.Bag` / `b.Bag` 方法各自 `ensures` 违例 | 双端 `CONTRACT_VIOLATION` | 同 |
| `h04_member_import_bad` | 成员导入 | `import h04.a.{Bag}` 后 `Bag.get` 违例 | 双端 `CONTRACT_VIOLATION` | 同 |
| `h04_alias_bad` / `h04_alias_ok` | 类型别名 | `type BB = b.Bag` | 违例双端报 / 2 / 2 | 同 |
| `h07_a_ok` | 第 0 步补充“两个 trait 在同一 `[]T` 上各有同名方法” | `impl TA for []i64` + `impl TB for []i64` 同名 `cv` | `check` 报 `E0317_DUPLICATE_NAME`（P-24 不相交） | 同 |

`h07` 说明第 0 步核对补充里要求的“同一目标类型上两个 trait 同名方法”在现行语言里被 `E0317` 拒绝，不可能写成合法程序；实施方 `D443_2` 改用 `[]i64` / `[]u8` / `mut []i64` 三个不同目标，是在语言约束下能写出的最接近形态，判定合理（见“需留意事项”第 4 条）。

### 3.4 `D446`（`h06_orphan/`）

| 格 | 维度 | 验收提交 `check` / `run` | 基线 |
| :--- | :--- | :--- | :--- |
| `solo_shadow/s.jn` | 同名异源：本地 `struct Reverse` + `import std.cmp`（模块导入），对本地 `Reverse` 写固有 `impl`，同时用 `cmp.Reverse` | 0 诊断；jrt 43 / C99 43 | `run` 误报 `E0513` |
| `solo_pair/p.jn` | 配对：无清单单文件 `.jni` 声明 `Pt` 与 `pub fn get`、`.jn` 写 `impl Pt`，`import std.mem` | 0 诊断；8 / 8 | `run` 误报 `E0513` |
| `pkg_nohdr/main.jn` | 有清单包、入口无 `module` 头 | 0 诊断；9 / 9 | 同 |
| `solo_bad_qual/q.jn` | 模块限定：`impl cmp.Reverse<i64> { … }` | `check` 与 `run` 均 `E0513` | 同 |
| `solo_bad_alias/a.jn` | 别名：`type R = cmp.Reverse<i64>; impl R { … }` | `check` 与 `run` 均 `E0513` | 同 |

成员导入反例（`import std.cmp.{Reverse}` + `impl Reverse<i64>`）与有清单无 `module` 头反例已在实施方 `D446_2` 覆盖，本报告未重复。

### 3.5 `D449`

| 场景 | 验收提交 | 基线 |
| :--- | :--- | :--- |
| 台账原始探针 `H03_member_import/h03.jn`（`import std.cmp.{min}`）`run --all` | 1 项，通过 1 | 24 项，fail 1、unrunnable 12 |
| 同上 `--backend=c99 --all` | `SUMMARY pass=1 fail=0 total=1` | C 编译失败（台账原始现象） |
| 包内非根模块文件直接跑：`run h04_pkg/a/mod.jn --all`（js / c99） | 两端都只跑 `mk` 1 项，且不跑根模块函数 | — |
| 包根模块 `run h04_pkg/mod.jn --all`（js / c99） | 两端都只跑根模块 7 个函数，pass 3 / fault 4，逐项一致 | — |
| 以 `.jni` 为入口：`run h06_orphan/solo_pair/p.jni --all` | 只跑 `main_check` 1 项 | 被 `D446` 拦住 |

### 3.6 五维映射小结

| 维度 | 覆盖格 |
| :--- | :--- |
| 1. 本作用域直接声明 | `h01`、`h02` 全部；`h03_local_abs_no_leak`；`h06` 三个正例 |
| 2. 成员导入与别名 | `h04_member_import_bad`、`h04_alias_*`、`h06 solo_bad_alias`；实施方 `D446_1/2` 成员导入 |
| 3. 模块限定路径 | `h03_std_*`、`h04_a_*` / `h04_b_*`、`h06 solo_bad_qual` |
| 4. 同名异源与局部遮蔽 | `h03_local_abs_no_leak`（本地 vs `std.math`）、`h04` 两模块同名 `Bag` / `mk`、`h06 solo_shadow`（本地 `Reverse` vs `std.cmp.Reverse`）、`h08`（由此发现 `D453`） |
| 5. `.jni` / `.jn` 配对 | `h03_solo_pair`（`impl<T>` vs `impl<U>` 形参改名）、`h05_inv_pub`、`h06 solo_pair`、`p.jni` 入口 `--all` |

所有正例夹具都经 `dual.ts` 先跑 `prepareCheckedCoreProgram` 且只在 `check=0` 时进运行期；实施方新增套件 `std_bugfix_1_tests.ts` 的 `runDualInt` / `runDualFault` 同样内置 `check` 0 诊断前置断言（SOP §5 第 5 条 ✅）。

## 4. 撤回变异（在 `/tmp/acc_mut` 副本上逐刀进行，每刀只动一处，测完还原）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| A1 | `jrt.ts` `recvNode`：`StrV` 一律返回 `head: "String"`（去掉 `lit` 区分） | 转红：`D351_1`、`D351_2`；留出 `h01_vec_str` / `h01_generic_bound_lit` / `h01_opt_lit_to_str` jrt 退回 20、C99 30 ✅ |
| A2 | `jrt.ts` `arrayElemDicts`：整数组字典不再解包为元素字典 | 转红：`D429_1`、`D429_2`、`D443_2`；留出 `h02_field` / `h02_const` / `h02_default` / `h02_struct_fill` 退回 `illtyped` ✅ |
| A3 | `c99/context.ts`：去掉 `|| m.vis === "pub"`（不再登记无契约的 `pub` 蓝图方法） | **套件 13 / 13 仍绿**；留出 `h05_inv_bad` C99 退回静默返回 `-5`。该改动不在实施日志申报范围，见“需留意事项”第 1 条 |
| A4 | `c99/emit_stmt.ts` `emitAllFnsEntry`：撤回入口模块 / 入口声明过滤 | 转红：`D449_1`、`D449_2`、`D449_3` ✅ |
| A5 | `c99/context.ts` `all_fns` 种子：撤回蓝图文件与入口模块过滤 | 套件仍绿——被 A4 的发射侧过滤兜住（双防线中靠后一道是实际锁点）。种子过滤只减少多余单态化，撤回不改变可观察行为，不判漏测 |
| A6 | `js/gen.ts` `emitFn`：方法契约查找不传 `implDecl`（只按 `selfType` 建键） | 转红：`D443_2`；留出 `h03_method_generic_bad` / `h03_trait_method_bad` jrt 退回 pass（漏织 `ensures`），C99 仍报 ✅ |
| A7 | `module/package.ts` `declOwner`：删掉 `<main>` 回退 `pkg.entry` | 套件仍绿；`h06 solo_bad_*` 仍报 `E0513`；`spec_corpus --only=E0513` 19 / 19 通过。该回退是第 0 步核对要求保留的原行为兜底，本单所有探针路径上 `moduleByKey` 都能命中，回退分支在已知路径上不可达，保留不构成风险 |

另：曾尝试“方法键去掉 `traitKey#` 前缀”一刀，但同一目标类型上两个 trait 同名方法被语言以 `E0317` 拒绝（`h07`），合法程序里 `traitKey` 只在不同目标间区分，变异不可观测，不计入。

## 5. 修法性质独立判定

| 台账 | 判定 | 唯一定义处与依据 |
| :--- | :--- | :--- |
| `D429` | **根本** | 元素字典只由构造方下发：`backend/js/gen.ts` 四个构造 / 定型点（`ArrayLitExpr`、`ConstructExpr ArrayHead`、`coerce TypeArray`、`NewExpr stack`）统一调 `dictCode` 生成，`jrt.ts` `arr()` 统一包成整数组字典 `dictOfArr`，`arrayElemDicts` 是唯一解包入口；启发式首元素 / `elemTy` 兜底已删（A2 能精准打红，说明没有兜底遮蔽）。连带修复 `allocStack`、`as_bytes`、`to_le_bytes` / `to_be_bytes` 在第 0 步已批准 |
| `D351` | **根本** | 三态区分落在值表示（`StrV.lit`），边界转换走既有单一通道 `slotTyCode → normalizeSlotTy → Runtime.coerce`，`recvNode` / `valueTypeName` 按同一标志分派；没有按语法形状特判。`recvNode` 对裸 JS `string` 的分支是防御分支（第 0 步已放行） |
| `D443` | **根本** | 中立层 `sema/type_subst.ts` `blueprintContractKey` / `lookupFnBlueprintDecl` 为唯一建键 / 查找入口，C99 登记与查找、单态化扫描、JS 登记与查找全部改走它；旧 `lookupMethodBlueprintDecl` 已删，裸名键已删，没有留第二套键格式 |
| `D446` | **根本** | `declOwner` 先按模块键查真实属主，`<main>` 回退保留原行为（第 0 步要求），孤儿判定逻辑本身未动 |
| `D449` | **根本** | `--all` 枚举集合在 JS 侧按入口文件集合 + 非 `jenny_test` 围栏取，C99 侧在种子与发射两处按入口模块 + 非蓝图文件取；`jenny test <file.jni>` 与 `entryOnly: false` 未动 |

`patch_census` 7 项增减全 0；本单无新增 `TEMP`。

## 6. 台账核对

- `D351`、`D429`、`D443`、`D446`、`D449`：实施方只改了总览行“状态”“排期”两列、在详情卡片状态轨迹末尾追加子项，无删改历史 ✅；本报告已在 5 张卡片状态轨迹末尾追加“→ **已验收（根本，报告 本文件）**”，总览状态改为“已验收”。
- `D450`（实施方第 0 步新登记）：总览行与详情卡片齐全，仍开放 ✅。
- 新登记 [`D453`](../ledger/compiler.md#d453)（本报告，经 `tools/ledger_seq.ts alloc` 领号）。

## 需留意事项（告知）

1. **实施日志未申报的 C99 行为变更（正向）**：`backend/c99/context.ts` 蓝图方法登记条件由“带契约”放宽为“带契约或 `pub`”，用来与 JS 后端（登记全部无体蓝图方法）对齐键集合。实际效果是修好了一个基线既有分叉：`.jni` 里写 `pub fn`、`.jn` 重述时省略 `pub`（`E0114-P21` 允许的写法）的 `mut self` 方法，基线 C99 不织入结构体 `invariant`，违例时静默返回（`h05_inv_bad` 基线 C99 返回 `-5`，jrt 报 `CONTRACT_VIOLATION`），本单后两端一致。属 `D418`（已归档）的残余，修法是根本的；但它不在实施日志与台账里，且撤回后本单套件与回归都不会变红（A3），目前只有本报告的留出探针 `h05_inv_pub` 锁住。已在待办总表新增一条“把它补进回归”的后续项。
2. **新登记 [`D453`](../ledger/compiler.md#d453)（基线既有，不计入本单）**：所有权检查器按裸函数名取调用签名——本模块只读形参的 `take(dest: i64)` 与导入模块的 `take(mut dest: …)` 并存时，非限定调用被误报 `E0106`（`h08_d453_sig_bare_name`，无清单单文件与有清单包两种形态，merge-base 基线与验收提交输出一致）。它与 `D443` 同属“按裸名查表”一族，但在检查器侧，不在本单交接单范围；保守误拒、无运行违例。对 `std.slice` S0 的影响：用户在导入 `std.mem` 的文件里自定义同名只读函数会被误拒，限定调用或改名可绕开。
3. **`std.slice` 目前只有蓝图**：`library/std/slice/` 只有 `.jni`，`import std.slice` 后调用 `split_at` 等方法 `check` 零诊断、jrt 报 `illtyped`、C99 报 `BUILTIN_METHOD_UNSUPPORTED`，基线一致，`Vec` 派生切片同样如此，与 `D429` 无关。属 S0 待实现范围，未登记台账。
4. **第 0 步核对补充中“同一 `[]T` 上两个 trait 同名方法”的探针要求在语言上写不出**（`E0317_DUPLICATE_NAME`，P-24 不相交，`h07`）；实施方 `D443_2` 用三个不同切片目标替代，`traitKey` 区分在合法程序中不可观测，判定替代合理。
5. **双防线说明**：C99 `all_fns` 的种子过滤（`context.ts`）撤回后被发射侧过滤兜住（A5）；`declOwner` 的 `<main>` 回退在所有已知路径上不可达（A7）。两者都是保守冗余，不影响结论。

## 流程摩擦

无。

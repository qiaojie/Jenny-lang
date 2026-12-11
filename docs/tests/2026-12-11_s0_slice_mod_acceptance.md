# T-20261211-s0-slice-mod 独立验收报告（`std.slice` 门面与 8 组扩展 Trait，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线），2026-12-11
- **验收对象：** 提交 `8b144245`（分支 `orch/T-20261211-s0-slice-mod`；merge-base `4ef7d073`）；实现 `library/std/slice/mod.jn`（174 行，编码器 `primary-claude-sonnet-high` 首轮产出，`-pfretry1` 轮按用户裁定 Q1 原样保留）
- **基线副本：** `/tmp/jenny_orch_export_GmN2aX`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。冻结蓝图合格，没有不可满足的条款。`mod.jn` 只写了 8 个 `impl` 块，38 个方法全部一行转发给同名自由函数，参数次序与蓝图一致，没有复制算法、没有分配、没有 `unsafe`，注释全英文。11 条留出用例在 `jrt`、C99 64 位、C99 32 位（ASan+UBSan）全部通过，`live=0`；15 刀撤回变异全部击杀，其中 12 刀只有留出探针能杀。附注三条：交接单要求的 `E0504` 封装隔离没能验真（既有 `D458`，与本实现无关）；新登记两条既有编译器缺陷 `D463`、`D464`。
- **主控事实复用：** FC-5 范围守卫、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（1/1）、`std_test_cmd`（accepting 10s）、preflight / patch_census / impact_scan / fuzz / formal_check 均采用主控实测，未重跑。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --stat 4ef7d073 8b144245 -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md '**/CHECKLIST.md'` | 空 | ✅ 0 字节改动（含 `slice/mod.jni`、`std/mod.jni` 与仓内全部 `.jni`） |
| `diff -rq <基线>/library ./library` | 只多出 `library/std/slice/mod.jn` | ✅ |
| `diff -rq <基线>/compiler/src ./compiler/src`、`diff -rq <基线>/docs/design/specs ./docs/design/specs` | 均一致 | ✅ |
| 全部改动文件（7 个） | `mod.jn` + 交接单 / 任务日志 / 编排批次文件（decisions、issues、plan、runs） | ✅ 无越界 |

**蓝图契约审阅：** 8 个 Trait、38 个方法签名与 `ops` / `search` / `sort` 三个子模块的 38 个自由函数逐一对照，形参名、次序、泛型约束都一致（Trait 的 `T` 约束对应自由函数的约束，`binary_search_by_key` / `is_sorted_by_key` / `sort*_by_key` 的 `K: Ord` 落在方法上）。`mut []T` 接收者对只读族的回退（`R03 §1.1` #5）实测可用（H04）。没有不可满足的条款，不需要 `SPEC_RULING`。

- 文档小瑕疵（不影响契约）：`mod.jni` 说明段列 `MutSliceExt` 时漏了 `dedup_by_in_place`（声明区实际有 10 个方法，交接单写的也是 10 个）。冻结蓝图只读，留给下次人工修订时顺手补。
- 蓝图 Trait 上的 `requires` / `ensures` 在运行期不起作用（见 §6 `D464`）。对本门面没有实际影响：38 个转发目标在 `ops.jni` / `search.jni` / `sort.jni` 上自带同样的 `requires`，违例照样报 `CONTRACT_VIOLATION`（§4.3）。

## 2. `mod.jn` 代码审查

| 部分 | 审查结论 |
| :-- | :-- |
| 结构 | ✅ 只有 `module std.slice`、一段英文说明注释和 8 个 `impl` 块；没有重声明 Trait，没有 `pub import`，没有私有助手 |
| 转发 | ✅ 38 个方法体都是 `return f(self, …)` 或 `f(self, …)`，函数名与方法名相同，实参与形参一一对应；方法体内的裸名 `split_at(...)` 解析到重导出的自由函数，不是递归调用自身（撤回变异证实转发目标决定行为，§5） |
| 资源 | ✅ 不分配、不拷贝元素；`self` 视图原样传给子模块，`mut []T` 的独占权限随之传递 |
| 风格 | ✅ 零 CJK（`std_test` R-Std-7 `mode=on` hits=0），零警告 |

- 没有硬编码过测，没有 `assert`、`unsafe`、`heap`。
- 修法性质：本单是新写的门面实现，没有修复项，属**根本实现**，没有临时写法；不改 `compiler/`，补丁普查无增量。

## 3. `std_test` 正式验收（双后端双字长）

命令（`<x>` 依次为 `a b c d`）：

`node tools/std_test.ts library/std/slice/mod --stage accepting --c99 --c99-bits32 on --c99-sanitize on --english-only on --holdout docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/holdout_slice_mod_<x>.jni`

| 文件 | 总体 | 耗时 | `jrt` 留出 | C99 64 位留出（live） | C99 32 位留出（live） |
| :-- | :-- | --: | :-- | :-- | :-- |
| `a` | PASS | 19 s | 4/4 | 4/4（0） | 4/4（0） |
| `b` | PASS | 19 s | 3/3 | 3/3（0） | 3/3（0） |
| `c` | PASS | 22 s | 3/3 | 3/3（0） | 3/3（0） |
| `d` | PASS | 17 s | 1/1 | 1/1（0） | 1/1（0） |

4 次运行的公共项一致：C1 errors=0、warnings=0、gc_forbid=true、effects=[]、unsafe=0；蓝图 1/1（`jrt`、C99 64 位、C99 32 位）；C3 leaks=0、violations=0、faults=0、timeouts=0；C6 ASan+UBSan 启用；R-Std-7 hits=0。合计**留出 11/11**。C4 反向依赖 checked=0（`std.slice` 尚未挂进 `std/mod.jni`，包内没有反向依赖）。

- 4 个留出 `.jni` 都单独过了 `jenny check --gc-policy=forbid`（零诊断）。
- C5 记录 steps=376、allocs=2：两次分配都是蓝图测试自己的 `Vec`，门面不分配。

## 4. 留出探针

目录：[`2026-12-11_s0_slice_mod_acceptance_probes/`](./2026-12-11_s0_slice_mod_acceptance_probes/)。所有期望值都是手算常量或探针内的循环公式，不拿被测模块当判据。输入专门挑成“相邻函数转发错位就会改变结果”的形状（`first`/`last`、`starts_with`/`ends_with`、`strip_prefix`/`strip_suffix`、`position`/`rposition`、`lower_bound`/`upper_bound`、稳定 / 不稳定排序）。

### 4.1 正向留出（`std_test --holdout`，另有一个有清单外部包）

| ID | 文件 | 覆盖 | 结果 |
| :-- | :-- | :-- | :-- |
| `H01` | `a` | `SliceExt` 8 方法点调用：`split_at` 全部切点、`position_by`/`rposition_by` 首尾差异与缺失、`partition_point`、`binary_search_by`（重复与缺失）、`binary_search_by_key`（降序数组 + 取负键，含两端越界目标）、`is_sorted_by*` 正反例、空切片、`[]str` | ✅ |
| `H02` | `a` | `SliceCloneExt` + `SliceEqExt` 11 方法：首尾非对称、空切片、`mismatch` 双向与短边界、`strip_*` 命中 / 不命中 / 全剥、`position`/`rposition`/`count_eq` 重复值、`String` 元素 | ✅ |
| `H03` | `a` | `SliceOrdExt` 4 方法：重复段的 `lower_bound`/`upper_bound`、两端外目标、`binary_search` 缺失位置 | ✅ |
| `H04` | `a` | 经 `mut []i64` 接收者调用全部 23 个只读方法（只读回退），调用后同一视图仍可写 | ✅ |
| `H05` | `b` | `MutSliceExt`：`n` = 0～7、`k` = 0～n 的 `rotate_left` / `rotate_right` 按下标公式核对（结果非对称）、`reverse`、`split_first_mut` 写穿与空切片、`chunks_mut` 调用次数 / 块长 / 写穿 / 空切片、`dedup_by_in_place` | ✅ |
| `H06` | `b` | `fill`、`copy_from_slice`（含 `Vec` 窗口只写窗口内）、`String` 元素 `fill`、`dedup_in_place` 返回值与保留前缀 | ✅ |
| `H07` | `b` | 三个不稳定排序入口（`i64`）；48 条按键比较的 `Ord` 记录（3 个键）经 `sort` / `sort_by` / `sort_by_key` 检查稳定性。对照实测：同样输入经 3 个不稳定入口都会打乱同键次序，所以稳定性断言能区分 | ✅ |
| `H08` | `c` | `UniqueMove` 元素（`heap` 负载，无 `Clone`/`Eq`/`Ord`）经 `SliceExt` 8 方法与 `MutSliceExt` 10 方法：负载跟随记录、`seq` 是排列、`dedup_by_in_place` 每键留首条 | ✅ |
| `H09` | `c` | `[N]T.as_slice().contains/position/rposition/first/last`、`[N]T.as_mut_slice().sort_unstable/rotate_left/sort`（`D429` 已关闭，双端全绿） | ✅ |
| `H10` | `c` | `import std.slice` 后经 `slice.<名>` 调用全部 38 个重导出自由函数与 `slice.SearchResult`（`is_found`/`index`/`clone`） | ✅ |
| `H11` | `d` | 花括号导入 `import std.slice.{…38 个函数…, SearchResult}`，自由函数与点调用同时可用 | ✅ |
| `PKG` | `pkg_facade_ok/` | 有清单外部包 `probe` 只写 `import std.slice`，点调用 + `slice.binary_search` + `slice.SearchResult`；`main` 自校验（结果不是 10212 就越界故障） | ✅ `jrt` pass；C99 64 / 32 位均输出 10212；改期望值的反向对照在两端都报 `INDEX_OUT_OF_BOUNDS` |

### 4.2 反向探针（`jenny check` 必须拒绝）

| ID | 内容 | 实得 | 结论 |
| :-- | :-- | :-- | :-- |
| `N01` / `N02` | 只读 `[]i64` 调可写族方法（`reverse`、`sort`） | `E0339` | ✅ |
| `N03`～`N06` | `UniqueMove` 切片调 `sort`（需 `Ord`）、`contains`（需 `Eq`）、`first`（需 `Clone`）、`fill`（需 `Clone`） | `E0515` | ✅ |
| `N07` | 只 `import std.mem`，对切片点调用 `contains` | `E0339` | ✅ |
| `N08` | `a.as_mut_slice().copy_from_slice(a.as_slice())` 自别名 | `E0106` | ✅ |
| `N09` | `strip_prefix` 返回的视图存活期间 `v.push` | `E0202` | ✅ |
| `N10` | `split_first_mut` 拆出的视图存活期间对原 `mut []T` 调 `reverse` | `E0202` | ✅ |
| `N14` | `chunks_mut` 回调闭包只读捕获正被独占借用的宿主 | `E0106` | ✅ |
| `N11`～`N13` | 无清单单文件 `import std.slice.ops.{first}` / `search.{position}` / `sort.{sort}` | **零诊断** | ❌ 期望 `E0504`，既有 `D458` |
| `pkg_e0504_{ops,search,sort}` | 有清单外部包直接导入三个 `pkg` 子模块 | **零诊断** | ❌ 同上，`D458` |

交接单要求的“`import std.slice.ops` / `search` / `sort` 在外部包中报 `E0504`”**未能验真**：`D458`（`checkModuleGraph` 对 `std` 边整体跳过 `E0504`）仍开放，编译器侧问题，`mod.jn` 改不了。探针已入库，`D458` 修好后可直接转为回归锁（已在 `todo.md` 新增待办）。

### 4.3 契约故障探针（`faults/`，经门面点调用，测试体不含 `assert`）

| 探针 | `jrt` | C99 |
| :-- | :-- | :-- |
| `F01` / `F02` `split_at(-1 / 6)` | `CONTRACT_VIOLATION`（`ops.jni:52`） | `CONTRACT_VIOLATION` |
| `F03` `rotate_left(6)` | `CONTRACT_VIOLATION`（`ops.jni:63`） | `CONTRACT_VIOLATION` |
| `F04` `rotate_right(-1)` | `CONTRACT_VIOLATION`（`ops.jni:66`） | `CONTRACT_VIOLATION` |
| `F05` `chunks_mut(0, …)` | `CONTRACT_VIOLATION`（`ops.jni:58`） | `CONTRACT_VIOLATION` |
| `F06` `copy_from_slice` 长度不等 | `CONTRACT_VIOLATION`（`ops.jni:71`） | `CONTRACT_VIOLATION` |

6/6 在两端都故障、不静默通过。故障位置都在子模块自由函数的 `requires`，不在 `mod.jni` 的 Trait `requires`，由此查出 `D464`。

## 5. 撤回变异（`/tmp` 副本，逐刀恢复）

脚本：`run_mutations.py <worktree>`。复制到 `/tmp/jenny_mod_mut_*`（排除 `.git` 与 `node_modules`，软链 `compiler/node_modules`），每刀改 `mod.jn` 一处，跑蓝图测试和 4 个留出文件（`jrt`），恢复后跑下一刀，结束删除临时目录。

| 变异 | 内容 | 蓝图 | 留出 | 失败用例 | 结果 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| M1 | `strip_prefix` 转发成 `strip_suffix` | 1/1 | 9/11 | H02、H04 | ✅ 击杀（仅留出） |
| M2 | `rotate_left` 转发成 `rotate_right` | 0/1 | 8/11 | H05、H08、H09 | ✅ 击杀 |
| M3 | `lower_bound` 转发成 `upper_bound` | 1/1 | 8/11 | H03、H04、H09 | ✅ 击杀（仅留出） |
| M4 | `sort` 转发成 `sort_unstable` | 1/1 | 10/11 | H07 | ✅ 击杀（仅留出） |
| M5 | `chunks_mut` 转发时块长 +1 | 1/1 | 9/11 | H05、H08 | ✅ 击杀（仅留出） |
| M6 | `position` 转发成 `rposition` | 1/1 | 8/11 | H02、H04、H09 | ✅ 击杀（仅留出） |
| M7 | `first` 转发成 `last` | 0/1 | 8/11 | H02、H04、H09 | ✅ 击杀 |
| M8 | `sort_by` 转发成 `sort_unstable_by` | 1/1 | 10/11 | H07 | ✅ 击杀（仅留出） |
| M9 | `sort_by_key` 转发成 `sort_unstable_by_key` | 1/1 | 10/11 | H07 | ✅ 击杀（仅留出） |
| M10 | `starts_with` 转发成 `ends_with` | 1/1 | 9/11 | H02、H04 | ✅ 击杀（仅留出） |
| M11 | `rposition_by` 转发成 `position_by` | 1/1 | 8/11 | H01、H04、H08 | ✅ 击杀（仅留出） |
| M12 | `dedup_by_in_place` 不转发、直接返回长度 | 1/1 | 9/11 | H05、H08 | ✅ 击杀（仅留出） |
| M13 | `reverse` 变空操作 | 0/1 | 9/11 | H05、H08 | ✅ 击杀 |
| M14 | `copy_from_slice` 变空操作 | 1/1 | 10/11 | H06 | ✅ 击杀（仅留出） |
| M15 | `split_first_mut` 恒返回 `null` | 1/1 | 9/11 | H05、H08 | ✅ 击杀（仅留出） |

15/15 击杀（交接单要求 ≥5，点名的 5 类对应 M1、M2、M3、M4、M5）。蓝图自带的 1 条测试只能杀 M2、M7、M13，其余 12 刀都只靠留出探针识别。

## 6. 过程中查出的既有缺陷（均与本单无关，基线 1:1 复现）

- **`D463`（新登记，🟡 Minor）：** `jrt` 里，本地顶层函数**作为函数值**传递时，若与已加载的 `std` 模块树中任一函数同名（私有函数如 `sort.jn` 的 `heapsort_range`，或蓝图测试块助手如 `sort.jni` 的 `cmp_desc`、`ops.jni` 的 `same_mod10`），报 `unrunnable`“未定义的名字”；直接调用不受影响，`check` 零诊断，C99 结果正确。探针初稿的比较器正好叫 `cmp_desc`，因此触发。留出探针的助手全部改用 `p_` 前缀避让。复现：`x_d463_jrt_fn_value_name_collision/probe.jn`。
- **`D464`（新登记，🟡 Minor）：** Trait 方法声明上的 `requires` / `ensures` 不作用于实现方法。`R03 §1.4` 写明实现方法默认继承 Trait 的 `requires`、Trait 的 `ensures` 织入实现返回路径；实测 `jrt` 与 C99 对直接点调用、泛型约束调用都不检查，违例实参和违例返回值都静默通过。复现：`x_d464_trait_contract_not_woven/probe.jn`。
- 探针初稿还写错过两处 `binary_search_by_key` 期望值（降序数组的键序），C99 把失败的 `assert` 报成 `CONTRACT_VIOLATION`、`jrt` 报 `assert 失败`，核对后是探针自身错误，已改正，不涉及实现。

## 7. 五向 AI 编码摩擦归因

- 两轮编码器（`primary-claude-sonnet-high` 与 `-pfretry1`）都是 Static / Functional Pass@1 ✅，编译自愈 0、揭盲自愈 0、SHR 0；实现没有任何编码摩擦。
- 唯一的 `report_issue`（`-pfretry1`，自报 `SPEC_FRICTION`）实际不是语言规范问题：预检第 2 项把交接单里作为排期依赖提到的 `D429` 当成本单须闭环的台账，`frozen` 编码器只能写 `.jn`，无法处理。根因是工具 `tools/preflight.ts`，已由 `claude-code` 登记 `D461`（点名过宽）与 `D462`（豁免误放行），用户裁定 Q1 选 B 解套。编码器诚实停单、没有乱改代码，处理得当。归因：自报类别 `SPEC_FRICTION` 不准确，实为工具缺陷，已有台账覆盖，不新增 `AF` 条目。
- `D463` 可能在今后的盲写 / 揭盲中咬到编码器（测试助手恰好与 `std` 内部函数同名就会 `unrunnable`），本单编码器没有遇到，暂不立 `AF`。

## 需留意事项（告知）

- **`R-Std-5` 封装隔离未验真：** 外部包与无清单单文件直接导入 `std.slice.ops` / `search` / `sort` 仍零诊断（既有 `D458`），交接单这一项没达到；探针 `neg/N11`～`N13`、`pkg_e0504_*` 已入库，`todo.md` 新增待办，`D458` 修后转回归锁。`std.slice` 升格 `Production` 前应先关 `D458`。
- **新登记 `D463`：** `jrt` 函数值与已加载 `std` 模块树中同名函数冲突，报“未定义的名字”（C99 正确）。今后 std 留出探针和蓝图测试的助手名要避开 `std` 内部函数名，否则 `jrt` 会 `unrunnable`。
- **新登记 `D464`：** Trait 方法的 `requires` / `ensures` 不作用于实现方法（两端）。本门面靠子模块自由函数的同条 `requires` 兜底，没有实际影响；但 `mod.jni` 上 Trait 契约目前只是文档，`ensures`（如 `mismatch`、`partition_point` 的结果范围）在门面层不检查。
- **台账合并提醒：** 本分支在 `compiler.md` 的 `D462` 之后插入 `D463`、`D464`（总览行与详情卡片两处），号码由 `ledger_seq.ts` 领取，不会撞号，但如 `develop` 同位置另有插入，合入时需按编号顺序手工合并。
- **蓝图文档小瑕疵：** `mod.jni` 说明段的 `MutSliceExt` 方法清单漏列 `dedup_by_in_place`，声明区正确；下次人工修订冻结蓝图时顺手补。
- **门禁覆盖面：** 蓝图自带 1 条测试只能杀 15 刀变异中的 3 刀；转发错位类缺陷几乎全靠验收线留出探针识别。升格 `Production` 时可考虑把 `H05`（旋转公式）与 `H07`（稳定性）类用例纳入蓝图测试。
- **异构性提醒：** 交接单写的编码方是 `agy-code`，实际编码器是 `primary-claude-sonnet-high`（Claude 系），与本验收线同一模型家族，“异构双审”只做到同家族不同模型。
- **C4 反向依赖为 0：** `std.slice` 还没挂进 `std/mod.jni`，按交接单由人工在本批全部验收后统一挂入，届时需补跑一次 `std` 根门面的 `std_test`。

## 流程摩擦

- `C99` 后端把失败的测试 `assert` 也报成 `CONTRACT_VIOLATION`，和 `requires` 违例同名，`jenny test --backend=c99` 的输出（含 `--json`）不给出位置；探针初稿出错时只能回到 `jrt` 才看到“assert 失败 @行号”。契约故障探针只好约定“测试体不写 `assert`”来区分两种来源。
- 交接单要求验真 `E0504` 封装隔离，但该项被既有开放台账 `D458` 卡住，交接单没写 `D458` 未修时的口径；本报告按“既有缺陷、不归咎实现、记为未验真并挂待办”处理。

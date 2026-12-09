# Ref-1b 独立验收报告：按 `REF-Q1 = A` 统一聚合内栈 `dyn` 2P 布局，关闭 `D413`、退役 `T20`

- **任务：** `T-20261209-ref-1b-d413-t20-agg-dyn-layout`（批次 `B-20261209-ref-wave0` 第 3 单）
- **验收线：** `claude-acceptance`（2026-12-10）
- **验收对象：** `a7831e69`（相对 merge-base `fc4ffa2e` 改动 18 个文件；验收 worktree 起点 `b48c52af` 只多一个主控登记 fuzz 种子的文档提交）
- **交接单：** [`T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`](../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)；任务日志：[`T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`](../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)
- **留出探针：** [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/`](./2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/README.md)
- **结论：** **退回返工**（`REWORK`，`test_gap`）——主修复正确、门禁全绿、五维探针与反例全部符合规范；但实施方声明一并统一的 `backend/lower/layout.ts` `TypeSlice` 元素 `inAggregate = true` 没有任何常驻锁，撤回后全部门禁仍绿（§4 刀 `A4`），按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §4 第 3 条判漏测，退回补锁。

---

## 1. 门禁实测（主控在导出副本上确定性实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT 在 `0efe49f8` 的实测，其后改动不在回归输入范围；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `97 / 38 / 6 / 215 / 163 / 53 / 13`（与实施方所报 `S=97 F=38 T=6 R=215 W=163 K=53 G=13` 一致） |
| `impact_scan` | 可比文件 8879 个，预测外变化 **0**（预测为全空清单） |
| 新种子 `fuzz` | 种子 `847416006`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `847416007`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

验收线补充实测（验收 worktree，`b48c52af`）：

| 项目 | 结果 |
| :--- | :--- |
| `git grep "TEMP(T20)\|allowStackDynInAggregate" -- compiler/ library/` | **0 命中** |
| `node tests/c99/p1a_lower_tests.ts` | **60 / 60 通过**（42.9 s，`sanitize=true`；经 `c99_abi_lower_tests` T12 进入 `E49`） |
| `node tests/c99/p1b_codegen_tests.ts` | **47 / 47 通过**（19.9 s，`sanitize=true`） |
| `E0340-P6.jn` 三端 | `check` 零诊断；`run --all`（jrt）1 / 1 通过；`run --all --backend=c99` 返回 240 |

## 2. 改动审阅与修法性质（独立判定）

| 改动 | 位置 | 验收线判定 | 依据 |
| :--- | :--- | :--- | :--- |
| 聚合内 `TypeDyn` 恒按 `2P` 布局，顶层裸 `dyn` / `mut dyn` 返回 `null` | `sema/type_id.ts` `evalLayout` `case "TypeDyn"` | **根本** | `evalLayout` 是 `verify`（`E0340`）、`jrt`（`sizeof` 求值）与后端共用的唯一布局入口；删开关后只凭既有 `inAggregate` 形参区分顶层与成员，与 `R03 §2.2`“仅禁裸 `dyn Trait` / `mut dyn Trait`”逐字对齐，不是特判 |
| `TypeResult` ok 载荷传 `inAggregate = true` | `sema/type_id.ts`、`backend/lower/layout.ts` `case "TypeResult"` | **根本** | `T ! E` 的物理表示是带标签的聚合（`evalResultLayout`），ok 载荷就是聚合成员；两处同改，消除 `check`/`jrt` 通过而 C99 `LAYOUT_UNRESOLVED` 的分叉（探针 `H06` 实测） |
| 切片元素校验传 `inAggregate = true` | `backend/lower/layout.ts` `case "TypeSlice"` | **根本**（但无锁，见 §4 `A4`） | 切片元素是 `data` 指针所指的连续存储成员；`evalLayout` 的 `TypeSlice` 本就不看元素，`check`/`jrt` 一直接受 `[]dyn Show`，此改动让 C99 与之一致（基线 C99 失败关闭 `LAYOUT_UNRESOLVED`，新树三端一致，`H06`=43543） |
| 删除 `allowStackDynInAggregate` 与全部 `TEMP(T20)` | `type_id.ts`、`layout.ts`、`c99/context.ts`、`p1b_codegen_tests.ts` | **根本**（退役临时措施 `T20`） | 0 命中；后端不再有私有布局口径 |
| `TypeNullable` 内层仍传 `inAggregate = false` | `type_id.ts`（未改） | 合理 | 守住 `(dyn Show)?` 的 `E0302` + `E0340`（`N1`，新旧树一致），`Pair?` 因 `Pair` 自身是结构体照常放行 |

`verify/decl_check/post_inst.ts` 对泛型实参裸 `dyn` 的实例化期 `E0340` 独立守卫未改，构成纵深防线（§4 `A2` 中 `E0340-N7`、`N8` 仍红）。

交接单示例 `struct MutPair { d: mut dyn Show, k: i64 }` 新旧树均报 `E0203_VIEW_STRUCT_ESCAPE`（P-38 Q4：首版只有元组可持独占视图），实施方改用 `(mut dyn Show, i64)` 与 `mut dyn Show ! QueryErr` 覆盖 `mut dyn`，处理正确。

## 3. 五维留出探针

全部探针由验收线在实施完成后独立编写，在验收 worktree 与 merge-base 基线副本 `/tmp/jenny_orch_export_vv8jCa` 上对照实跑。正例在 `jrt` 与 C99（`--sanitize=asan,ubsan,lsan --rt-audit=alloc`）上取返回值对拍。

### 3.1 正例

| 编号 | 维度 | 新树 jrt | 新树 C99（活块） | 基线 |
| :-- | :-- | :-- | :-- | :-- |
| H01 `h01_layout` / `h01_values` | 本作用域（别名字段、嵌套聚合、元组数组、多变体 enum、泛型实例化、`const`、真实缓冲区与真实取值） | pass / pass | 184 / 5245（0 / 0） | `check` 报 13 条 `E0340` + 1 条 `E0345` |
| H01b | 32 位 | `check --target-bits=32` 零诊断 | C99 32 位发射常数 `Pair`=8、`Outer`=12、`[3](dyn,u8)`=36、`Hb`=16、`sz<Wrap<dyn>>`=8（本机缺 32 位 C 头文件，未原生实跑） | 11 条 `E0340` + 7 条 `E0345` |
| H02 `member_import` / `qualified` | 成员导入 / 模块限定 | pass / pass | 7204 / 6410（0 / 0） | 拒绝（`E0340`） |
| H04 `same_name` | 同名异源（三个 `Pair`） | pass | 162443（0） | 拒绝 |
| H05 `paired` + `test lib.jni` | `.jni` / `.jn` 配对、蓝图 `const = sizeof<Slot>()`、`jenny_test` | pass；蓝图测试 1 / 1 | 27242（0）；蓝图测试 c99 1 / 1 | 拒绝 |
| H06 `h06` | 同源顺手路径（`[]dyn Show` 切片、`dyn Show ! QErr`） | pass | 43543（0） | 去掉 `sizeof` 断言后基线 jrt 通过、C99 `LAYOUT_UNRESOLVED`（切片元素） |

### 3.2 反例（新旧树诊断码完全一致）

| 编号 | 内容 | 诊断 |
| :-- | :-- | :-- |
| N1 | `sizeof<(dyn Show)?>()` | `E0302` + `E0340` |
| N2 / N3 | `typeid<(dyn Show, i64)>()` / `typeid<Ed>()` | `E0340` |
| N4 | `tid<Pair>()`（泛型体内 `typeid<T>`） | `E0340` |
| N5 / N10 | `sizeof<heap Pair>()` / `sizeof<Vec<dyn Show>>()` | `E0203` |
| N6 | `sz<Wrap<mut dyn Show>>()` | `E0515`（`¬IsExclusiveView`） |
| N7 | 别名链 `A2 = A1 = mut dyn Show` 的 `alignof` | `E0340` |
| N8 | `sz<DA>()`，`DA = dyn Show` | `E0340` |
| N9 | 数组长度位 `alignof<mut dyn Show>()` | `E0340` + `E0345` |

## 4. 撤回变异（`/tmp` 副本，每刀只动一处，测完已删除）

| 刀 | 撤回内容 | 定位语料（`--only` 8 条） | `p1a_lower_tests`（`E49`） | `c99_diff --full --filter E0340-P6` | 留出探针 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| A1 | `type_id.ts` `TypeDyn`：`if (inAggregate)` → `if (false)` | 7 / 8（`E0340-P6` 红） | 56 / 60（两项 Ref-1b + `E0512-P2` + `W0203-P6`） | failed=1 | H01～H06 全部 `check` 拒绝 | ✅ 精准变红 |
| A2 | 同处 → `if (true)` | 5 / 8（`N10`～`N12` 红；`N7` 由 `post_inst` 守住） | 58 / 60 | 通过 | `N7`、`N9` 变为零诊断，`N8` 仍由 `post_inst` 守住 | ✅ 精准变红 |
| A3 | `layout.ts` `lowerInternal` `TypeDyn`：`if (inAggregate)` → `if (false)` | 8 / 8（前端不受影响） | 56 / 60 | failed=1 | H01～H06 C99 全部 `LAYOUT_UNRESOLVED` | ✅ 精准变红 |
| A4 | `layout.ts` `TypeSlice` 元素去掉 `inAggregate = true` | 8 / 8 | **60 / 60** | 通过 | 仅 **H06** C99 报 `LAYOUT_UNRESOLVED` | ❌ **常驻门禁全绿——漏测** |
| A5 | `layout.ts` `TypeResult` ok 载荷去掉 `true` | 8 / 8 | 59 / 60（`ret_dyn`） | 通过 | H06 C99 红 | ✅ 变红 |
| A6 | `type_id.ts` `TypeResult` ok 载荷去掉 `true` | 7 / 8 | 59 / 60 | failed=1 | H06 `check` 拒绝 | ✅ 变红 |

`A4` 撤回后，`spec_corpus`、`p1a_lower_tests`（`E49`）、`c99_diff` 均全绿；全仓语料与 C99 单测中没有任何 `[]dyn Trait` 切片走 C99 降级的用例，默认档 `E50` 也不跑 `E0340-P6`。实施方在修复表、任务日志与台账 `D413` 状态轨迹里都把“同步覆盖 `layout.ts` `TypeSlice` 元素”列为本单交付，却没有锁住。

## 5. 实测核对（铁律 7）

- `patch_census`、`regress` 50 / 50、`impact_scan` 0、`p1a` 60 / 60、`p1b` 47 / 47：与事实块或验收线复跑一致；
- G2 先红（`E0340-P6` 基线 24 错误）：验收线用基线副本实跑 `check E0340-P6.jn`，得 23 条 `E0340` + 1 条 `E0345`，与实施方所报一致；
- 实施方撤回变异 M1～M3：与本报告 A1、A2、A6 的变红面一致；
- fuzz 种子 `847416005` 已登记在批次 `fuzz_seeds.json`。

## 6. 台账

- `D413` 总览改“待验收”并在状态轨迹末尾追加“已修，待独立验收”；`T20` 状态列末尾追加“已退役，待独立验收”——只追加，合规；
- 结论为退回返工，验收线**不追加**“已验收”；未新增台账条目（未发现范围外缺陷）。

## 7. 结论与返工清单

**退回返工**（`REWORK`，`kind = test_gap`，`auto_rework_ok = true`）。实现本身经审阅、探针与 5 / 6 刀变异核对正确，`metrics.soundness_defects = 0`。返工只需补锁：

1. **为 `backend/lower/layout.ts` `case "TypeSlice"` 元素 `inAggregate = true` 补常驻锁**：在 `compiler/tests/c99/p1a_lower_tests.ts`（经 `c99_abi_lower_tests` T12 进入 `E49`）新增一项双后端对拍用例（可直接借用留出探针 `h06_slice_result.jn` 的写法：`fn total(xs: []dyn Show) -> i64` 遍历切片、`[2]dyn Show` 取 `arr[0..2]` 传入，并断言 `sizeof<[]dyn Show>() == 16`），用 `assertDualPassInt` 走 `check` / `jrt` / C99（ASan+UBSan）三端；
2. **自证**：在 `/tmp` 副本撤回该 `true`（即本报告 `A4`），确认新用例变红（C99 `LAYOUT_UNRESOLVED`），把结果写进任务日志的撤回变异节；
3. 在交接单末尾追加 `## 完成情况汇总（返工）`。

## 需留意事项（告知）

- **C99 新接受（`impact_scan` 看不到）**：本单让 C99 后端开始接受两类基线失败关闭的程序——`[]dyn Trait` 切片（基线 `LAYOUT_UNRESOLVED`“切片元素类型无确定物理布局”）与 `dyn Trait ! E` 返回值；`check` / `jrt` 在基线就接受，属于后端向前端看齐。`impact_scan` 只比对检查器诊断，看不到这类后端行为变化。
- **32 位只核到发射常数**：本机缺 32 位 C 头文件（`bits/wordsize.h`），32 位 C99 无法原生编译运行（`E48` 同样跳过 32 位档）；32 位一致性目前靠前端定长数组核验与 C99 发射常数比对，实施方的 `agg32` 用例同样如此。
- **默认档 `E50` 不含 `E0340-P6`**：三端对拍锁实际落在 `E49`（`p1a_lower_tests`）；`c99_diff --full` 才覆盖该语料。

## 流程摩擦

无。

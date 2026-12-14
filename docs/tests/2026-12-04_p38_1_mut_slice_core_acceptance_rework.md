# 复核报告：`T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步 `P38-1`，返工复核第 1 轮）

- **验收线：** `claude-acceptance`（编排批次 `B-20261204-p38-mut-slice` 第 1 单，`ACCEPTING` 返工复核）
- **验收对象：** `c30dcfcd`（相对 merge-base `4e7a94e6` 改动 266 个文件；相对上一轮验收对象 `e7eae5f1`，编译器侧只改了 `compiler/src/backend/js/gen.ts`、`compiler/src/backend/lower/gc_typeinfo.ts`、`compiler/src/backend/lower/index.ts` 与 `compiler/tests/runtime/exec_tests.ts`）
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_Se9OR1`
- **上一轮报告：** [`2026-12-04_p38_1_mut_slice_core_acceptance.md`](./2026-12-04_p38_1_mut_slice_core_acceptance.md)
- **留出探针：** [`2026-12-04_p38_1_mut_slice_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/)（本轮新增 `rework/H70`～`H73`，`run.sh` 默认目标已并入）
- **结论：** **退回返工（只缺回归锁，`test_gap`）**——上一轮的健全性缺陷已根本修复，本单健全性缺陷清零；但验收线撤回变异 **MR2** 证明：D371 台账原始场景（**非 gc 程序**里 arena 守卫得到的 `mut []T` 做 `own` 后再用）没有被任何回归锁住，撤回本轮修复的核心一行后全部门禁仍绿、探针 `H70` 运行期报 `READ_MOVED`。按 `acceptance_sop.md` §4 第 3 条（撤回后测试仍全绿判漏测）退回补锁。

---

## 1. 门禁实测（主控事实块，验收线未重跑，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 46/46（42 项复用 `PREFLIGHT` `566c0764` 实测，`E16x` 本次实跑 3071 条 × 6 遍差异 0）；E16 `3049/3049`、E20 **186 passed**（比上一轮多 1 项，即返工新增回归）、E23 健全性缺陷 `0/0`、E24 `0/0`、E41 79 例分歧 0、E42 `120/120`、`198/198`（`formal_lags=0`） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78（+6）/ F 27 / T 9 / R 264（-8）/ W 128（+3）/ K 42（+1）/ G 11`（`K` 比上一轮多 1，对应返工新增的 `createPredIndex` 共用出口） |
| `impact_scan` | 可比 7795 个文件，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `180747006`：退出码 0，健全性缺陷 `0/0`，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |

**实施方数字核对：** 返工记录所报 46/46、E20 `186 passed`、`--catalog` 一致与事实块一致；实施方撤回变异 M6b 的翻红输出（`check_h61_tuple_own_param 应 0 违例通过，实际：violation [DOUBLE_DROP] …`）经验收线 MR1 逐字复现。

---

## 2. 上一轮返工清单逐条核对

| 条目 | 要求 | 核对结果 |
| :--- | :--- | :--- |
| 1 | 删去 `isViewExprType` 手写回退，非 gc 程序也只用检查器同一谓词 | ✅ **根本修复**。`gen.ts` 不论程序是否含 `gc` 语法都调用 `buildLowerGcInput` + 新导出的 `createPredIndex` 构建 `PredIndex`（含 gc 时改用降级层同一实例）；`isViewExprType` 只剩 `isViewType(...) === "yes" && needsDropType(...) === "no"`，并补了 `substSelfType`（`impl` 内 `Self`）与 `withTypeParams`（泛型形参）作用域化。`gc_typeinfo.ts` 原先内联的 `PredIndex` 构造改为复用 `createPredIndex`，无重复代码、无模块级状态（E37 一致） |
| 2 | 把 H61 / H63 / H65 固化为非 gc 运行期回归，补非 gc 纯视图结构体 `own` 正例 | ✅ 基本落实。`exec_tests.ts` #186：先 `checkerVerdict` 断言过检，再断言 `ld.gcLower === undefined`（确属非 gc 程序），5 个函数逐一断言 0 违例、精确返回值（42 / 42 / 57 / 57 / 53）与 0 泄漏，另含 `for own`。**但缺 arena 守卫 `mut []T` 形态，见 §3 MR2** |
| 3 | 补一刀撤回变异 | ✅ 实施方 M6b；验收线 MR1 复现变红 |
| 4 | 复核 `for own` 与 `own` 形参实参路径 | ✅ 返工记录逐点列出 `for own`、`arg` / `argPlace` / `argOwned` / `shouldDeferCallArg` 全部经 `OwnExpr` → `isViewExprType`；#186 的 `check_for_own_tuple_and_pure_view` 实测覆盖 |

上一轮 74 项留出探针在 `c30dcfcd` 上 **全部符合**，其中 `H61` / `H63` / `H65` 已由 `DOUBLE_DROP` 转为通过。

---

## 3. 撤回变异（本轮，`/tmp` 独立副本，每刀只改一处，测完已删除）

| 刀 | 撤回内容 | 执行 | 结果 |
| :--- | :--- | :--- | :--- |
| **MR1**（= 实施方 M6b） | 非 gc 程序恢复上一轮的手写形状判定（`TypeTuple.some` 等） | `node tests/runtime/exec_tests.ts` + 探针 `d371/` | ✅ 变红：`check_h61_tuple_own_param 应 0 违例通过，实际：violation [DOUBLE_DROP] Vec 缓冲区（分配于 d371_non_gc.jn:23:3）被重复释放`；`H61` / `H63` / `H65` 同时变红 |
| **MR2** | 删去 `gen.ts` 中“非 gc 程序也构建 `PredIndex`”那一行（`this.predIndex = createPredIndex(lowerInput)`），非 gc 程序的视图 `own` 全部退回 `rt.take` | `exec_tests.ts`（E20）、`spec_corpus --only=W0203,E0106,E0202,E0203,E0325`、全部留出探针 | ❌ **仍全绿**：E20 `186 passed`、语料 393/393；只有验收线本轮新探针 `H70`（`[READ_MOVED] 槽 m 已移交`）与 `H71` 的 `check_arena_guard_own` 变红 |

**MR2 为何仍绿（已逐形态实测定位）：** 把 #185 的程序去掉 `gc` 部分做成非 gc 版本（探针 `H71`）逐函数对比，在 MR2 副本上只有 `check_arena_guard_own`（arena 守卫 `mut []T` 做 `own` 后外层再写读 `m`）报违例；`Vec.as_mut_slice()` 的 `own` 形参、`[]T` / `str` / 纯视图结构体的 `own`、`for own` 视图数组在 `rt.take` 下运行期都不暴露（参考执行对这些视图的 take 不留可观察痕迹）。而 E20 里唯一含 arena 守卫 `own` 的 #185 程序带 `struct ViewGc { …, g: gc Node }` 与 `new gc`，永远走 gc 降级层的谓词实例，碰不到非 gc 路径；#186 只有元组、纯视图结构体与 `for own`，没有 arena 守卫。**所以“非 gc 程序视图 `own` 走 `rt.use`”这一侧——恰是 D371 台账原始复现形态（`arena(mut) []i64.get_mut()?` 派生的守卫视图 `own` 后再用，原复现程序不含 gc）——目前没有回归锁。** 实现本身正确（候选树上 `H70` / `H71` 通过），属漏测。

---

## 4. 本轮新增留出探针（`rework/`，候选树全部符合）

| 编号 | 构造（均为非 gc，除注明） | 期望 | 候选 `c30dcfcd` | MR2 副本 |
| :--- | :--- | :--- | :--- | :--- |
| H70 | D371 原始形态：`arena(mut) []i64` 的 `get_mut()?` 守卫 `m`，内层 `val k = own m; k[0] = 55`，外层 `m[0] = 99` 再读，`test` 断言 253 | `W0203,W0306` + pass | ✅ | ❌ `READ_MOVED` |
| H71 | #185 去 gc 版：arena 守卫 / `as_mut_slice` `own` 形参 / `[]T`、`str`、纯视图结构体 / `for own` 视图数组 | `W0203,W0306` + 4 个函数 pass | ✅ | ❌ 仅 `check_arena_guard_own` |
| H72 | 新谓词路径作用域化：泛型 `gid<T>(own x: T)` 分别吃 `Vec` 与 `[]i64`、类型别名元组 `type Pair = (Vec<i64>, []i64)`、视图 + 拥有字段结构体、含 `Vec` 载荷的枚举、`impl` 方法，`test` 断言 315 | `-` + pass | ✅ | ✅ |
| H73 | 跨模块类型（成员导入 `lib.{PV}` + 模块限定 `lib.MX`）：纯视图结构体 `own` 后照常用、视图 + 拥有字段结构体 `own` 真移动，`test` 断言 51 | `W0203` + pass | ✅ | ✅ |

全部探针（上一轮 74 项 + 本轮 11 项，共 85 项检查）在候选树上 `run.sh` 退出码 0。

---

## 5. 修法性质独立判定（本轮增量）

| 修复项 | 判定 | 依据 / 唯一定义处 |
| :--- | :--- | :--- |
| `gen.ts` `isViewExprType` 统一走 `PredIndex` | **根本** | 唯一谓词 `sema/predicates.ts` `isViewType` / `needsDropType`；`PredIndex` 唯一构造处 `backend/lower/gc_typeinfo.ts` `createPredIndex`（降级层与非 gc 后端共用）；已无任何按语法形状的判定 |

上一轮其余各项修法性质判定（双轨令牌、保守重借、摘要 v2、`E0515`、`active_slice_muts`、`arena_elide`、`!ro`/`!ef` 拆除均为根本）不变。

---

## 6. 退回返工清单（只补测试，不改实现）

1. **【回归锁·必补】** 在 `exec_tests.ts` #186（`d371_non_gc.jn`，严格不含 `gc` 语法、断言 `ld.gcLower === undefined` 的那段程序）里补 D371 原始形态：`arena(mut) []i64` 经 `get_mut()?` 得到守卫 `m: mut []i64`，内层块 `val k = own m` 并写 `k`，内层块结束后外层再写读 `m`，断言 0 违例与精确返回值（可直接照搬留出探针 `rework/H70_d371_arena_nongc.jn` 或 `rework/H71_d371_185_nongc.jn` 的 `check_arena_guard_own`）。
2. **【撤回变异】** 任务日志补一刀：删去 `gen.ts` 中非 gc 程序构建 `PredIndex` 的那一行（`this.predIndex = createPredIndex(lowerInput)`）后，第 1 条新增断言须报 `READ_MOVED` 变红，逐字记输出行。

实现不需要任何改动；这两条完成后本单即可收尾。

---

## 7. 结论

- **结论：退回返工。** 本单健全性缺陷 **0**（上一轮的 1 个已根本修复）；退回原因是 D371 非 gc 原始形态缺回归锁（MR2 撤回后全绿），`test_gap`，与上一轮“实现判定错误”的根因不同。
- 因结论为退回返工，`D367` / `D369` / `D370` / `D371` / `AF1` 台账与 `P-38` 提案状态**仍不追加“已验收”**。

---

## 需留意事项（告知）

1. **上一轮健全性缺陷已根本修复**：非 gc 程序中“拥有值 + 视图”混合元组 / 可空元组上的 `own` 不再 `DOUBLE_DROP`（`H61` / `H63` / `H65` 转为通过，回归 #186 锁住，MR1 证实）。
2. **D371 非 gc 原始形态缺回归锁（本轮退回原因）**：E20 里唯一含 arena 守卫 `own` 的 #185 带 `gc` 语法，永远走降级层谓词；非 gc 路径的“视图 `own` → `rt.use`”在运行期只有 arena 守卫 `mut []T` 这一形态可观察，目前无回归覆盖（MR2，§3）。
3. **门禁覆盖面提醒**：参考执行对 `Vec` 派生的 `mut []T`、`[]T`、`str`、纯视图结构体做 `rt.take` 不留可观察痕迹，这类形态的 `own` 回归即使通过也锁不住 `gen.ts` 的判定；后续涉及视图 `own` 生成的改动需要用 arena 守卫形态做锁。
4. 改动现在对**所有**程序都调用 `buildLowerGcInput` 构建 `PredIndex`（原先只有含 gc 语法的程序才调用）；E38 检查耗时守卫与 E16x 六遍交叉校验均通过，未见性能或稳定性影响。
5. 上一轮告知项（`arena_access.ts` / `post_inst.ts` 的防御性 `!mutable` 无独立锁、依赖包按包检查口径、成员导入无 `as` 重命名）不变；实施期登记的 `D376`、`D377`、`FM2` 仍开放，本轮不重复计入。

## 流程摩擦

无。

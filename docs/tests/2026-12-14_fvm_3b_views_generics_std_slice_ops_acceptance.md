# 验收报告：`T-20261214-fvm-3b-views-generics-std-slice-ops`（`FVM-3b`）

- **验收方**：`claude-acceptance`（独立验收线）
- **日期**：2026-12-14
- **验收对象提交**：`d5dc1c65`（相对 merge-base `5986b05e`，改动 20 个文件；代码只在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`）
- **交接单**：[`docs/handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md`](../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md)
- **留出探针与脚本**：[`2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/`](./2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/README.md)
- **结论**：**退回返工**（漏测：实现经留出探针核对正确，但 `compiler/tests/fv/` 套件没锁住“非零父偏移”与“BitVec 档 `start + count` 数学求和”，5 刀撤回变异后套件仍全绿，其中 4 刀会造成假证毕）

## 一句话结论

视图别名、默认模式 `mut []T` 写回、`Elem_T`、373 键封闭内建表和 F1/F3 修复本身都对：40 格留出探针全部符合预期，`P-42` 建模表与独立 BigInt 参考实现差分 10064/10064 一致。问题是实施方的回归套件只在“偏移为 0 的根视图”上测了写穿：把子视图的偏移累加、下标读偏移、`swap` 偏移、子视图上 `split_at_mut` 的尾偏移、BitVec 档 `start + count` 的数学求和中任一处撤掉，`run_tests.ts` 仍是 19/19 + 57/57 全绿。按验收 SOP §4 第 3 条，这是漏测，退回补锁。

## 1. 门禁实测（主控事实块 + 验收线补跑）

| 项目 | 结果 | 来源 |
| :--- | :--- | :--- |
| `regress --only E8,E19,E37,E38,E43` | ✅ 5/5（E8 35 个自检用例；E19 tsc 0 错误；E37 src 扫描 9 项 / 登记 9 项；E38 5 个探针在阈值内；E43 扫描 157 文件、0 处违规） | 主控事实块 |
| `regress --catalog` | ✅ 一致 | 主控事实块 |
| `patch_census` | 合计 `108 / 45 / 7 / 214 / 171 / 39 / 13`，与实施日志一致 | 主控事实块 |
| `impact_scan` | 可比文件 6063 个，预测外变化 0 处 | 主控事实块 |
| 新种子 `fuzz` | 种子 `1049648000`，退出码 0，健全性缺陷 0 / 0，GC 审计 0，R5b 0 | 主控事实块 |
| `fuzz --gc-fault` / `formal_check` | 未跑（未触及触发路径） | 主控事实块 |
| `node compiler/tools/docs_audit.ts` | 退出码 0 | 验收线实跑 |
| `cd compiler && node tests/fv/run_tests.ts`（Z3 `5.4.1`） | 纯 Node 19/19；Z3 57/57；非线性乘除 5 目标（证毕 4、证伪 1、unknown 0） | 验收线实跑（`d5dc1c65` 验收 worktree） |
| `std.slice.ops` 副本逐函数耗时（本机实测） | 64 位：`chunks_mut` 16ms、`reverse` 11ms、`rotate_left` 10ms、`rotate_right` 10ms、`split_at` 7ms、`split_first_mut` 7ms；32 位：17 / 10 / 10 / 9 / 7 / 8ms，全部证毕 | 验收线实跑 |

实施日志 §8.4 报的耗时（64 位 22–70ms、32 位 16–79ms）比本机测得的高，属不同时刻机器负载差异；“全部证毕、无 unknown”这一事实一致，不视为不实。

## 2. 五维留出探针（`H01`～`H32`，40 格全部符合预期）

运行：`node run_probes.ts compiler/src/jenny.ts probes` → **通过 40，失败 0**。merge-base 基线上同一批探针只过 2 格（`H16`/`H17` 失败关闭），其余全部因 `TypeSlice` 等未支持而 `unsupported`，说明这些格都是本单新能力。

| 维度 | 探针 | 覆盖内容 | 结果 |
| :--- | :--- | :--- | :--- |
| 1 本地 | `H01` | `split_at_mut` 头视图写穿回根；尾视图写不影响头 | ✅ 64/32 |
| 1 | `H02` | 子视图的子视图偏移累加（2+1+1=4） | ✅ 64/32 |
| 1 | `H03` | 符号化 `x19`：`slice(0, k-1)` 报 `slice_bad_length`；`slice(st, 2)` 越界与 `split_at_mut(len+1)` 报 `slice_index_bounds` | ✅ |
| 1 | `H04` | `x15`：默认模式 `mut []T` 模块化调用后 havoc；只读 `[]T` 调用不 havoc；私有内联精确；长度保留 | ✅ |
| 1 | `H05` | 循环内写元素：有不变式可证、无不变式必证伪、坏不变式必证伪；循环内对子视图调用 | ✅ |
| 1 | `H06` | `[N]T` 值拷贝隔离、`as_mut_slice` 写穿、`len` 常量、越界 | ✅ |
| 4 同名异源 | `H07` | 私有内联助手把两个根交换后返回 `(b, a)`，写 `x` 必须落 `b` 根；模块化返回两根失败关闭 | ✅ |
| 1/4 | `H08` | `Elem_T`：内联/模块化泛型以 `i8` 实例化后不漏溢出、值域保留；`a == a` 不得证毕；`!=` 严格脱糖；双类型形参；泛型子视图 `swap` 越界 | ✅ 64/32 |
| 4 | `H09` | 跨根视图经 `if` 表达式、`if` 重绑、循环重绑、内联多 `return`、`??` 合并一律 `unsupported`；同根合并放行 | ✅ |
| 1 | `H10` | `@trusted` 回调：`mut []T` 实参整根 havoc（含子视图实参）、保长度；非 `@trusted` 调用 fn 值与 fn 值赋值失败关闭 | ✅（见告知 3） |
| 1 | `H11` | F3：分支内模块化调用返回视图的 `off + 5 <= len` 不泄漏到分支外 | ✅ |
| 1 | `H12` | `S6`：`u8`/`i8` 元素值域（含循环 havoc 后）保留且不漏溢出；`s.len() >= 0`；`s.len() + 1` 溢出必报 | ✅ 64/32 |
| 1 | `H13` | `split_first_mut` 经 `T?` 返回双描述符，`if o is some((h, t))` 写穿（模块化 / 内联） | ✅ |
| 1 | `H14` | 视图重绑循环写 `head[0]`（内联 / 模块化），`tail[0]` 越界必报 | ✅ |
| 1 | `H15` | 自递归在子视图上调用 + `decreases s.len()` | ✅ |
| 2 成员导入 | `H16` | `import pkg.mod.{fn}` 跨模块调用 `mut []T` 函数与返回视图函数：失败关闭 | ✅（基线既有限制，见告知 2） |
| 3 模块限定 | `H17` | `import pkg.mod` 后 `mod.fn(...)`：失败关闭 | ✅（同上） |
| 4 | `H18` | 互斥分支各自声明同名视图 `r`（不同根）与改名版 `r1/r2` 成对：正例都证毕、反例都证伪，结论一致 | ✅ |
| 5 配对 | `H19` | `.jni` 蓝图契约（含泛型 `rev2<T>`）+ `.jn` 实现；调用方按契约使用，契约外宣称证伪、`requires` 不满足证伪 | ✅ |
| 1 | `H20` | 模块化调用把子视图（off=1）实参的 `ensures s[i] == 0` 平移落根；返回视图偏移不得假定为 0 | ✅ 64/32 |
| 1 | `H21` | 私有内联助手形参绑定子视图（off=2）后写落根；子视图 `swap` 偏移 | ✅ 64/32 |
| 1 | `H22` | `[N]T` 经 `as_mut_slice` 传模块化被调方后 havoc；循环写 `[N]T`；`get_opt` 越界得 `null` | ✅ |
| 1 | `H23`～`H25` | BitVec 档（函数含位运算）与 Int 档下，强制 `start + count` 数学溢出（`cnt > ISIZE_MAX - st`）必报 `slice_index_bounds`（64 / 32 位分开） | ✅ |
| 1 | `H26` | F1 留出变体：条件经内联助手偷改度量必报 `decreases_strict`；合法前进型条件副作用证毕（基线上两格结论正好相反） | ✅ |
| 1 | `H27` | `T: Ord` 零公理：混用 `==` 与 `cmp` 的三分律、反对称性不得证毕；`<=` 与 `!(>)` 一致 | ✅ |
| 1 | `H28` | 未入表内建 `reverse_bits` / `swap_bytes` / `to_le_bytes` / `encode_utf8` 失败关闭；`count_ones` 放行 | ✅ |
| 1/5 | `H29` | 元组字段路径写视图、返回 `[N]T` 的调用、结构体字段 `[N]T` 写：失败关闭；`match` 解构 `T?` 视图写穿 | ✅ |
| 1 | `H30` | `[N]T` 以 `mut` 模式传 `@trusted` 回调 / 模块化 / 内联后不得假定未变；内联精确 | ✅ |
| 1 | `H31` | 循环外建的子视图别名在 `while`/`for` 体内写，循环后经原根读必须 havoc；有不变式可证 | ✅ |
| 1 | `H32` | 在 off=1 的子视图上 `split_at_mut`，尾视图偏移须为 2 | ✅ 64/32 |

**`P-42` 差分（`gen_p42.ts` / `check_p42.ts`）**：覆盖 `i8/u8/i32/u32/i64/u64/isize/usize` × 封闭表全部 39 个整数原语（含 `carrying_add`/`borrowing_sub`/`unsigned_abs`/位计数），取 MIN/MAX/−1/0 及移位量 0、3、BITS−1、BITS、BITS+3、`u32::MAX` 等边界，每例生成“精确 `ensures` 须证毕”和“取反须证伪”一对。64 位 5032/5032、32 位 5032/5032 全部一致。

## 3. 撤回变异（在 `/tmp` 临时副本上做，测完已删）

| 刀 | 撤回内容 | 实施方 `run_tests.ts` | 验收线留出探针 | 判定 |
| :-: | :--- | :--- | :--- | :--- |
| V1 | `views.ts#lowerViewSliceOp`：新描述符偏移不再加父视图偏移（`addOffset(seq.off, start)` → `start`） | **19/19 + 57/57 全绿** | `H02` 击杀（另可构造 `s[2] == 9` 类假证毕） | ❌ **漏测** |
| V2 | `views.ts#unifyViewRootTrees`：撤回跨根合并失败关闭 | 单元 #16 击杀 | `H09` 击杀（5 个函数变成假证毕） | ✅ |
| V3 | `vir_lower.ts#collectTrustedTopLevelCallWrites`：撤回 `mut []T` 实参根 `elemsVar` havoc | “cs01/cs02 + 循环视图重绑”击杀 | `H10` 击杀 | ✅ |
| V4 | `views.ts#lowerViewSliceOp`：`start + count` 去掉 `mathOnly`（BitVec 档回绕） | **全绿** | `H24`/`H25` 击杀（BitVec 档假证毕） | ❌ **漏测** |
| V5 | `vir_call.ts`：撤回默认模式 `mut []T` 实参根 havoc（交接单必做 ②） | `x15/S3` 击杀 | `H04`/`H05`/`H14`/`H15`/`H19`/`H22` 击杀 | ✅ |
| V6 | `loop_cut.ts#cutLoop`：`d0` 采样移回 `condStmts` 之后（交接单必做 ⑥） | 单元 F1 锁 + `cs03` 击杀 | `H26` 击杀 | ✅ |
| V7 | `views.ts#lowerIndexExpr`：下标读不再加视图偏移 | **全绿** | `H20` 击杀（`h20_mapped_wrong`、`h20_ret_off_unknown` 变成假证毕） | ❌ **漏测** |
| V8 | `views.ts#lowerViewSplitAtMut`：尾视图偏移不再加父偏移 | **全绿** | 首轮探针也没击杀，补 `H32` 后击杀（`h32_wrong` 变成假证毕） | ❌ **漏测** |
| V9 | `views.ts#lowerViewSwap`：`swap` 两下标不再加视图偏移 | **全绿** | `H21` 击杀（`h21_swap_sub_wrong` 变成假证毕） | ❌ **漏测** |

实施日志报的 10 刀自证里，我复现了对应必做 ②（V5）、⑤（V2）、⑥（V6）和 `@trusted` havoc（V3），结果一致。漏掉的 5 刀根因相同：套件里所有写穿 / 读 / `swap` / `split_at_mut` 用例的父视图偏移都是 0（根视图或直接从根切出的子视图），`addOffset(0, x)` 恒等于 `x`，所以撤掉偏移累加看不出来；BitVec 档切片用例没有让 `start + count` 真正溢出。

## 4. 修法性质独立判定

| 交付项 | 唯一定义处 | 实施方自报 | 验收线判定 |
| :--- | :--- | :--- | :--- |
| 视图别名描述符、立即写穿、故障双目标分账 | `views.ts`（`lowerViewSliceOp` / `lowerIndexExpr` / `lowerIndexAssign` / `lowerViewSplitAtMut` / `lowerViewSwap`） | 根本 | **根本**（按 `ViewSlice` 值 + `ViewRootTree` 统一建模，不按语法形状特判） |
| 默认模式 `mut []T` 写回与 `call_graph` 覆盖 | `vir_call.ts` havoc 段、`call_graph.ts#pubOutputsS` | 根本 | **根本** |
| F3 路径局部门控与循环 havoc 重注入 | `loop_cut.ts` / `vir_call.ts` 发 `assume` 走 `curReach` | 根本 | **根本**（`H11` 实测不泄漏） |
| F1 `d0` 采样前移 | `loop_cut.ts#cutLoop` | 根本 | **根本**（基线 `H26` 两格结论相反，本单两格都对） |
| `Elem_T` 与零公理协议 UF | `adt.ts` / `smt_emit.ts` / `vir_call.ts` | 根本 | **根本**（`H08`/`H27` 无假证毕） |
| 373 键封闭内建表 | `builtins_model.ts#CLOSED_BUILTIN_MODEL_KEYS` | 根本 | **根本**（差分 10064/10064） |
| 语句级 `@trusted` 顶层回调 | `vir_lower.ts#collectTrustedTopLevelCallWrites` | 根本 | **根本**（保守 havoc，见告知 3） |

新增代码无 `TEMP(` 标记；`D474` 返回点遮蔽失败关闭防线保留（`vir_lower.ts` 相关行与基线一致，仅注释补充）。

## 5. 结论与返工清单

**结论：退回返工**（`test_gap`，实现本身经核对正确，不计健全性缺陷）。

返工方在 `compiler/tests/fv/z3_soundness_tests.ts`（或 `unit_tests.ts`）补锁，不需要改 `compiler/src/fv/**` 的逻辑：

1. **非零父偏移锁（成对：正确落点证毕、错误落点宣称证伪）**，父视图偏移必须非 0：
   - 子视图的子视图 `slice_mut` 后写（参考 `H02`）——撤回 V1 须变红；
   - 子视图上读下标 `v[i]` 与模块化调用摘要对子视图实参的 `ensures` 平移（参考 `H20`）——撤回 V7 须变红；
   - 子视图上 `swap`（参考 `H21`）——撤回 V9 须变红；
   - 非零偏移子视图上 `split_at_mut` 的尾视图写（参考 `H32`）——撤回 V8 须变红。
2. **BitVec 档 `start + count` 数学求和锁**：函数含位运算、在 64 位与 `--target-bits=32` 下以 `cnt > ISIZE_MAX - st` 强制数学溢出，必须报 `slice_index_bounds`（参考 `H24`/`H25`）——撤回 V4 须变红。
3. 在导出副本上实测上述 5 刀（V1/V4/V7/V8/V9，脚本见 `mutate.py`）全部被 `node tests/fv/run_tests.ts` 击杀，把结果记入任务日志，并在交接单文末追加 `## 完成情况汇总（返工）`。

## 需留意事项（告知）

1. **`P-42` 建模表差分全一致**：10 种整数宿主中 8 种 × 39 个原语，64/32 位共 10064 个函数，与独立 BigInt 参考实现 100% 一致（含有符号 `>>` 算术右移、移位量按 `BITS-1` 掩码、`checked_rem(MIN, -1) == null`、无符号 `checked_neg`）。
2. **跨模块调用仍一律失败关闭**（`H16`/`H17`，报“找不到被调函数的模块索引记录”）：merge-base 基线同样如此，`FVM-3a` 验收报告已告知；设计 §1 MVP 能力表写了“跨模块纯函数调用”，但未划给 `FVM-3b`，需在 `FVM-4` 或后续切片排期，本单不计。
3. **`@trusted` 回调保守 havoc**：`mut []T` 变量经只读形参 `fn([]T)` 传给 `@trusted` 回调时，实现仍 havoc 整根（`H10` `h10_readonly_kept` 证伪）。这是安全侧的不完备，不是健全性问题；如后续要放宽，应按形参模式判定。
4. **门禁覆盖面提醒**：本批 `regress --only` 不跑 `fv` 的 Z3 套件（`E51`/`E52` 留待 `FVM-4`），本报告的 `run_tests.ts`、留出探针、差分与变异都是验收线手动实跑。
5. **耗时数字差异**：实施日志的逐函数耗时比本机实测高 2～6 倍，属机器负载波动，“全部证毕、无 unknown”一致。
6. **台账与提案**：结论为退回返工，本轮不追加台账状态、不改提案状态行、不勾待办；未发现需新登记的范围外缺陷。

## 流程摩擦

无。

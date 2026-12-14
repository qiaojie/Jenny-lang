# T-20261126-builtin-size-index-faults 返工复核报告

- **验收方：** `claude-acceptance`（手动单，2026-11-26）
- **验收对象：** 分支 `T-20261126-builtin-size-index-faults` @ `4a6014fb`（返工提交 `53b6c2f6` + 日志 `4a6014fb`），基线 `develop` @ `59a0b130`
- **首轮报告：** [`2026-11-26_builtin_size_index_faults_acceptance.md`](./2026-11-26_builtin_size_index_faults_acceptance.md)（退回 R1～R3）
- **留出探针：** 首轮目录 [`2026-11-26_builtin_size_index_faults_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/README.md)，本轮追加 R01、R02
- **结论：** **已验收**（PASS_WITH_NOTES；新登记 `D283`，见“需留意事项”）

## 1. 门禁实测（导出副本 `git archive 4a6014fb`）

| 项 | 实测 |
| :-- | :-- |
| `regress.ts --full` | **41 / 41 通过** + E16x 2213 条 × 5 遍差异 0（196.8 秒）；E18 95 passed（+1 守卫）、E19 `tsc` 0 错、E20 96 passed、E23 / E24 健全性缺陷 0/0、E41 分歧 0 |
| `regress.ts --catalog` | 309 / 309 一致 |
| `preflight.ts --task … --base develop` | 全部通过（含第 2 项三件套、第 7 项台账只追加） |
| `patch_census` | `S=51 F=21 T=6 R=300(-1) W=108(+1) K=38 G=9`，与首轮相同（返工只动运行时与生成器） |
| `impact_scan` | 新增拒绝 1（同首轮，预测内历史探针 `h08_faultcode_and_spin.jn`），新增接受 0，其他 0 |
| 新种子 fuzz `--n 3000 --seed 20280029` | 变异体 2239，健全性缺陷 **0 / 0**，R5b 0；已登记 |

## 2. 退回项逐条复核

| 项 | 返工内容 | 复核 |
| :-- | :-- | :-- |
| R1 | `Runtime.builtin()` 入口经 `builtinHostOf` / `builtinLenForPrecond` / `checkInstanceBuiltinPrecond` 只调一次 `checkBuiltinPreconditions`；7 处手写调用、`arenaNew` 重复调用全部删除；直调路径 `Runtime.arenaAt` 复用同一函数，`Runtime.arenaNew` 转 `callStatic`；`builtin-sync` 由 `.jni` 形参模态生成 `ownArgs`，入口故障时统一释放 `own` 实参（`insert` 不再特判）；`jrt_tests` 新增守卫：表键清单与探针清单相等、每键驱动违例并断言故障名与零泄漏 | ✅ 代码与日志 0.3 节一致（`grep checkBuiltinPreconditions`：定义 1 处，调用只在 `callStatic` 与 `checkInstanceBuiltinPrecond` 两处）。M7 复做：给 `Vec.get_opt` 加 `requires` 后零改 `jrt.ts` 运行期自动报 `INDEX_OUT_OF_BOUNDS`，守卫变红。M8 新发现见 §4 |
| R2 | `exec_tests` 补 `pos_vec_reserve_exact` / `neg_vec_reserve_over_cum` | ✅ M2（删 `baseLen + n` 子句）复做：`exec_tests` 变红，期望 `BAD_LENGTH` |
| R3 | 日志 0.3 节与“做了什么”第 2 项按实际代码与行号改写；`fuzz_seeds.json` 补登 `2026112601`、自检种子 `20280028`；`new stack` 文案去重 | ✅ 文案实测为“`new stack` 长度 4194305 超过单次分配上限”；守卫内另有文案断言 |

首轮建议“`reserve` 去方法名特判”已采纳（`builtin_sync.ts` 只靠 `ensures` 识别 `size_add_cap`）；`truncate` 仍按方法名，蓝图里没有可区分的契约，维持首轮“以后用 `.jni` 显式写明”的建议。

## 3. 留出探针重跑

首轮 H01～H06（55 格）在 `4a6014fb` 上原样重跑，全部符合，与首轮待验结果逐格一致（唯一差别是 `new stack` 文案去重）。

## 4. 撤回变异（本轮）

| 刀 | 内容 | 结果 |
| :-: | :-- | :-- |
| M2 | 删 `checkBuiltinSize` 的 `baseLen + n > 上限` 子句 | ✅ `exec_tests` 变红 |
| M7 | `vec.jni` 给 `Vec.get_opt` 加 `requires` → `builtin-sync` → 跑 R01 | ✅ 自动报 `INDEX_OUT_OF_BOUNDS`；`jrt_tests` R1 守卫变红（键清单不一致） |
| M8 | `scalars.jni` 给 `[N]T.get_opt` 加同样 `requires` → `builtin-sync` → 跑 R02 | ⚠️ 生成键 `"[N]T.get_opt"`，运行期宿主名是 `Array`，**不生效**（静默返回 `null`）；`jrt_tests` R1 守卫变红，所以不会悄悄合入 |

## 5. 修法性质独立结论

| 项 | 判定 | 唯一定义处 |
| :-- | :-- | :-- |
| 1. 规范与真值源同批切换 | **根本** | next/08 §4、`library/builtin/*.jni` |
| 2. `jrt` 单一入口（`D278`，退役 `T14`） | **根本**（规则定义一处；静态与实例方法各在分派入口执行一次；守卫测试失败关闭） | `BUILTIN_PRECONDITIONS`（`.jni` 生成）+ `checkBuiltinPreconditions`；分派入口 `callStatic`、`checkInstanceBuiltinPrecond` |
| 3. `[]T.slice`（`D279`） | **根本** | 同上 |
| 4. `SlotBuf.take` 越界返回 `null` | **根本** | surface/03 §3 |

## 台账收尾（本轮已追加）

- `D278`、`D279`：总览改“已验收”，轨迹追加“已验收（根本，报告 本文件）”。
- `T14`：状态末尾追加“已验收（退役）”。
- `G-37`：状态末尾追加“已验收”。
- 新登记 `D283`（见下）；首轮登记的 `D282` 仍开放。

## 需留意事项（告知）

- **新登记 `D283`（Minor，本单引入的潜在缺口，当前无行为影响）：** 前置条件表的宿主名取自 next/10 表 4 宿主列，`normalizePrecondHost` 只映射了 `[]T` 和两种 arena 切片。`[N]T`、`arena T`、`arena(mut) T`、`arena str`、`literal` 这 5 类和运行期 `builtinHostOf` 的名字对不上，给它们加 `requires` 不会自动生效（M8 实测）。现有 11 个键都对得上，这 5 类目前没有 `requires`；守卫测试会在有人加键时变红，不会静默合入。修法是宿主名映射只定义一处，约 10 行。**如果希望合入前就关掉，可以让实施方顺手修，再交我做一次定点复核**；否则按台账排期。
- 同一触点另记：`builtinLenForPrecond` 对 `String/str` 按码点计长度，与字节口径不同（同 `D170`），这类宿主以后加 `requires` 时一并对齐（已写进 `D283` 卡片）。
- 行为细节：实例方法的前置条件现在在 `writeGate` 之前检查。Vec 同时“被借用冻结”且“下标越界”时，先报 `INDEX_OUT_OF_BOUNDS`，以前先报借用冲突。两者都是故障，规范没规定先后，不影响健全性。
- `D282`（`new heap Vec.new()` 检查器崩溃，基线既有）仍开放。
- **合并顺序：** 本单与 `P-26` 都改 next/08，后合入的一方手工解冲突并重跑 `diag-sync`。按交接单，三单串行合入。规范回填小单已合入；本单与 `P-26` 谁先合都可以，后合的负责解冲突。

## 流程摩擦

- 首轮退回项 R1 的守卫写成“表键清单 = 探针清单”。它能拦住“加了键没接上”，但拦住之后实施方还得手写一个探针，才会发现宿主名对不上（M8）。“免手写”类原则的守卫，最好再加一条静态核对：表里每个宿主名都必须是运行期认识的宿主名。已写进 `D283` 的关闭条件。

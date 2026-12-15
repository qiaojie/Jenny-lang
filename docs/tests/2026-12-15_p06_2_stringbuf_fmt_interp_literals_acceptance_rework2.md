# `P06-2` 第 2 轮返工复核报告（补测试锁：`@std_fmt_sink` 两阶段放行 / `D480` 块内赋值）

- **任务**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（批次 `B-20261215-p06-2`）
- **验收线**：`claude-acceptance`，2026-12-15
- **验收对象**：`dad9c9d8`。返工 2 提交为 `204e27d59`（测试）和 `391c3799c`（日志、台账、交接）。相对 merge-base `498ef641` 共改动 223 个文件。基线副本 `/tmp/jenny_orch_export_ieuljm`（只读）。
- **前两轮报告**：
  - [首轮](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md)：退回，R1～R3。
  - [第 1 轮复核](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md)：退回，RW-1～RW-4，原因是 2 刀撤回变异存活。
- **交接单**：[`docs/handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **留出探针**：[`2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/`](./2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/)。本轮新增 `rework/r05_block_compound_index_assign.jn`。
- **上位口径**：用户决策 Q1 = A，以 `P-06 v2.2` 为唯一口径，并放行 `fv/` 6 行最小失败关闭补齐。
- **结论**：**已验收**，回执为 `PASS_WITH_NOTES`。
  - RW-1～RW-4 全部闭环。上轮存活的两刀撤回变异 V2、V4，本轮都被新增测试精准击杀。
  - 本单健全性缺陷为 0。
  - 本单顺手修复的基线既有缺陷 `D480` 已有测试锁住，随本单关闭。
  - `G-62` 已验收；`P-06` 标为部分已验收（`P06-3` 未落地）。

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 门禁 | 结果 |
| :--- | :--- |
| `regress --full --fast` | **52 / 52**。复用 PREFLIGHT `21a06862` 的实测结果；`E16x` 本次实跑通过 |
| `regress --catalog` | 一致 |
| `E16` `spec_corpus` | 共 3553 条，run 3531 / 3531 |
| `E23` 差分 | 健全性缺陷 0（内存）/ 0（类型） |
| `E48` | 13 / 13（32 位档跳过） |
| `E49` | 21 / 21 |
| `E50` | `runtimeDiffPassed=86, failed=0`，GCC 常驻档通过 |
| `E42` | 149 / 149 + 258 / 258 |
| `patch_census` | `108|45|7|214|173(+2)|39|13` |
| `impact_scan` | 可比文件 6175 个，预测外变化 **0** |
| 新种子 fuzz | 种子 `783879005` 与 `783879006`（`--gc-fault`）：健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑。改动未触及 `formal/` 触发路径，复用 PREFLIGHT 判定 |

### 1.1 实施方自报核对（铁律 7）

- **增量范围**：`git diff 49590246 dad9c9d8 -- compiler/src library` 为空，本轮编译器源码与 `library/` 零改动，与事实块一致。代码侧只改了测试：
  - `compiler/tests/c99/p06_2_fmt_interp_tests.ts`：T6 正例增加 `fmt.write(mut sb, f",n={count(sb)}")`，期望串改为 `"x=1,len=3,n=9,end=13\n"`；另增加普通函数对照反例。
  - `spec_corpus/E0106/E0106-N111`～`N116` 共 6 个文件。
- **新语料逐个核对**，每个文件只测一个分支：

  | 语料 | 内容 |
  | :--- | :--- |
  | `N111` | 普通函数 `plain_write(mut sb, f"n={count(sb)}")` |
  | `N112` | 变量赋值 |
  | `N113` | 字段赋值 |
  | `N114` | 整体重绑 |
  | `N115` | `match` 臂块内赋值 |
  | `N116` | 插值槽内单行块赋值 |

- **`impact-predict`**：日志已补列 `sound/s04`（`expected_new_reject`）以及 `rework/r01`、`r02`、`r03`、`r04_const_c3`、`r04_const_c5`（`expected_other_change`）。主控实测预测外变化为 0。
- **自报撤回变异**：自报 V2、V4 撤回后“退出码 1 立即击杀”。本轮验收线独立复做，结果一致（§3）。
- **数字一致**：自报 52 / 52、`patch_census` 与事实块一致。

## 2. 修法性质

本轮没有代码改动，修法性质沿用第 1 轮复核的判定：

- R1～R3 均为根本修法。
- `bind.ts#checkAssign` 外层调用预约检查是同源扩展的根本修法，规则仍由 `reserveConflict` 唯一判定。

本轮新增的都是测试锁，没有临时措施，也没有新的 `TEMP`。

## 3. 撤回变异（`/tmp/p062rw2` 整树副本，每刀只动一处，测后还原并删除）

| 刀 | 撤回内容 | 运行 | 结果 |
| :--- | :--- | :--- | :--- |
| V2 | `call.ts` 两处 `isStdFmtSinkInterp` 恒为 `false`（`@std_fmt_sink` 第 0 实参改按普通 `mut` 预约） | `p06_2_fmt_interp_tests` | **击杀**：5 / 6，T6 失败，报“配对 `.jni`/`.jn` `@std_fmt_sink` 检查失败：`E0106`”，位置第 24 行，即新增的 `count(sb)` 正例 |
| V4 | `bind.ts#checkAssign` 的 `callReserve` 冲突检查恒不进入 | `spec_corpus --only=E0106,E0201` | **击杀**：241 / 246，`E0106-N112`～`N116` 共 5 条报“缺 `E0106`”，其余全过 |

V1（插值槽剥离预约）和 V3（不读配对 `.jni` 属性）在第 1 轮复核已被击杀。本轮没有删改对应测试，未重做。

## 4. 留出探针

### 4.1 既有探针在当前树复跑

| 探针 | 当前结果 |
| :--- | :--- |
| `sound/s01` | `E0106` |
| `sound/s02` | `E0106` + `E0201` |
| `sound/s03` | 6 × `E0106` |
| `sound/s04` | 4 × `E0106` + 1 × `E0201` |
| `rework/r01` | 6 × `E0106` |
| `rework/r02` | 2 × `E0106` |
| `rework/r03` | 2 × `E0106` |
| `rework/r04_const_c1`～`c4`、`c6` | `E0105` |
| `rework/r04_const_c5` | `E0344`（告知项） |
| `neg/lex_n9` | `E0105` |

`sink_mock`（K1～K10 与 K8 执行）与第 1 轮复核结果逐条相同：

- K3、K8 零诊断，其余按期望拒绝。
- K8 执行：`jrt` 返回 8；C99 64 位审计输出 8，`live=0`。

### 4.2 本轮新增：`rework/r05_block_compound_index_assign.jn`（`D480` 变体维度）

| 函数 | 形态 | 基线 `ieuljm` | 当前 |
| :--- | :--- | :--- | :--- |
| `t_compound` | `f(mut n, if c { n += 1; 1 } else { 0 })`，复合赋值 | 零诊断 | `E0106` ✅ |
| `t_index` | `g(v.as_mut_slice(), if c { v[0] = 5; 1 } else { 0 })`，下标赋值 | 零诊断 | `E0106` ✅ |
| `t_ok` | 同调用块内给无关变量 `m` 赋值 | 零诊断 | 零诊断 ✅ |

结论：

- `checkAssign` 的修复覆盖了复合赋值与下标写，同时不误伤无关变量。
- 基线对这两种变体同样漏检，属 `D480` 的同一根因，不另登记。
- 这两种变体没有对应的门禁语料，但 `checkAssign` 走同一入口：V4 撤回后 `N112`～`N116` 已经变红，这条代码路径已锁住。

## 5. 台账与提案收尾

- **`G-62`**（`spec_gap_ledger.md`）：总览状态由“待验收”改为“已验收”，状态轨迹追加 `→ **已验收（根本，报告 2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md）**`。`StringBuf.into_string` 收缩冻结在首轮已通过探针（`pos/h05` 的 `--rt-audit=alloc`）与撤回变异核验，此后实现未改。
- **`D480`**（`compiler.md`）：总览状态由“待验收”改为“已验收”，状态轨迹追加 `→ **已验收（根本，报告 …rework2.md）**`。
  - 本条是验收线上一轮登记的，并写明“待补锁后随本单验收关闭”。
  - 实施方在返工 2 中，除把总览短状态改为“待验收”外，还改写了末列处置文字。新文字是对旧文字的延续和补充，详情卡状态轨迹按追加写法写入，可以追溯，不影响收尾。
- **`P-06` 提案**：卷首 `P06-2` 状态行与 `proposal/README.md` 中 `P-06` 一行的状态栏末尾，追加 ` → **本单部分已验收（报告 2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md）**`。`P06-3` 未落地，所以写“部分”。
- **`docs/plan/todo.md`**：没有本单专属的 `- [ ]` 待办。唯一相关的是第 40 行“Wave 2B & Wave 3 后续主线”，那是总线条目，不勾选、不改动。

## 6. 需留意事项（告知）

1. **`D480` 随本单关闭**：基线既有的健全性缺陷，不计入 `soundness_defects`。表现为调用实参块内对同一调用已借出的位置赋值时漏检，基线下 C99 ASan 报 heap-use-after-free。本单 `bind.ts#checkAssign` 是根本修法，`E0106-N112`～`N116` 锁住。复合赋值与下标赋值变体也已修复（探针 `r05`），但没有单独的门禁语料。
2. **门禁盲区**：fuzz 不生成插值串，也不生成“实参块内赋值”形态。本单相关路径目前只靠 `spec_corpus` 与 T6 锁住。是否扩充 fuzz 变异算子留后续排期。
3. **32 位 C99 未覆盖**：本机缺 32 位 C 头文件。验收探针的 32 位档改跑 `jrt --target-bits=32`，主控 `E48` 的 32 位档同样跳过。
4. **既有保守误拒（不属本单问题）**：
   - 字段不敏感：`mut hd.sb` 与读兄弟字段 `hd.n` 出现在同一调用时报 `E0106`，插值版与普通版同判。
   - `rework/r04_const_c5`：数组长度位写插值串报 `E0344`，没有报 `E0105`。规范未点名此位置，两码都失败关闭。
5. **台账末列改写**：`D480` 总览行的末列处置文字被实施方改写过，内容延续、轨迹完整。提醒后续只更新短状态。

## 7. 流程摩擦

无。

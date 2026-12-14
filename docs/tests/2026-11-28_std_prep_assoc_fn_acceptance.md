# T-20261129-std-prep-assoc-fn 独立验收报告（`D290` + `D320`）

- **验收方**：`claude-acceptance`（2026-11-29）
- **验收对象**：`b4109c8e`（实现提交 `5044797a`），相对 merge-base `395aa38a` 改动 74 个文件
- **交接单**：[`T-20261129-std-prep-assoc-fn.md`](../handoff/T-20261129-std-prep-assoc-fn.md)；**任务日志**：[`T-20261129-std-prep-assoc-fn.md`](../log/tasks/T-20261129-std-prep-assoc-fn.md)
- **留出探针**：[`2026-11-28_std_prep_assoc_fn_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md)
- **结论**：**退回返工**（缺测试锁 `test_gap`；未发现健全性缺陷）

## 1. 门禁实测（主控在导出副本上代跑，验收线直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 42/42 通过（E16 run 2772/2772、gap 18、known 4；E20 124/124；E23 健全性缺陷 0/0；E24 0/0；E34 capability 跳过 0；E36 冲突 0；E16x 交叉校验 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S 57 / F 23 / T 7 / R 280（-1）/ W 114 / K 39 / G 9 |
| `impact_scan` | 可比文件 6617 个，预测清单外变化 0 处 |
| 新种子 fuzz | 种子 `825644001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check` | 未跑（改动未触及 `formal/` 触发路径，复用 PREFLIGHT 同提交判定） |

**实测核对（SOP §5-1）**：实施方报的 regress 42/42、E16 2772/2772、E20 124/124、E23/E24 缺陷 0/0、`patch_census` R −1，都与主控事实块一致；fuzz `825644000` 已登记在批次 `fuzz_seeds.json`。`impact_scan` 唯一的预期内变化（`p3_paired_assoc_fn/case.jn`：`TyCoverageError` → `E0305`）与 `impact-predict` 一致。

## 2. 改动审阅与修法性质（独立判定）

| 改动 | 判定 | 依据 |
| :-- | :-- | :-- |
| `decl_index.ts:buildIndex`：按 `(modKey, implEntityKey)` 收敛配对 `.jni` 无体桩（L418 `continue`） | **根本** | 根因是同模块配对的两份 `ImplEntity` 在唯一的提供者生产处被重复登记，`call_sig` 因此误判为多候选，返回 `null`，定型结果和 `inst.call` 都没有回写。修复点就在生产处；配对键复用唯一键函数 `surface_ast.implEntityKey`（与 `mergePairedAst`、`syntax_checker` 同源），没有新增平行表，也没有在消费端补特判，`gen.ts` 零改动 |
| `findImplEntityForMethod`（`post_inst.ts`、`gc_cycle_graph.ts` 共用） | **根本** | 两处同源触点改为共用一个选取函数，`.jni` 排在前面时不再静默落到无体桩上 |
| `opOfProv` U1 回退（L398–405） | 根本（属于同一收敛的必要配套） | 无体桩被跳过之后，`.jn` 省略的 `@operator` 只能从配对桩上读回；但**没有语料锁住这一点**，见 §3 M-C |
| trait `impl` 的 `viaDefault` 跳过（L421，FC-7） | 防御性分支 | 插桩确认运行时会走到（`E0345-P116`、`H12`），但撤回后全量语料和留出探针都没有可观测差异，见 §3 M-B |

`ConstDecl` / `AssocTypeBinding` 的登记保持原样（`E0114-N35` 零漂移由 regress 覆盖）。`D318` 第 0 步定为不同根、不并入：核对线已确认，台账没动，符合交接单。

## 3. 撤回变异（`/tmp` 副本，每刀只动一处，测完已删除）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| M-A | 注释 `decl_index.ts:418`（跳过 `.jni` 无体桩） | **变红**：`H03`、`H11` 报 `E0348`，`H08`、`H01` 报 `TyCoverageError`，`run H08 .jni` 0/2（`unrunnable`） |
| M-B | 删掉 `decl_index.ts:421` 的 `!(isBp && jnImplKeys.has(pk))` | **存活**：`spec_corpus` 全量 2772/2772 通过；`H12`（配对 trait `impl`，带 `self` 默认方法 + 默认体 `@operator("==")`）`check`/`run` 也都通过 |
| M-C | 去掉 `decl_index.ts:403` 的 U1 回退 `return ownOperatorOf(bpFn)` | **实施方语料存活**：`E0345-P115` 仍然通过（它用的是 `==`，`==` 在没有用户提供者时也能走结构相等，掩盖了缺失）；`H13`（`eq` 恒返回 `false`）同样存活。**只有留出探针 `H14`（`@operator("+")`）变红**：`check .jn` 报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（“类型 `V` 未实现二元运算符 `@operator("+")`”）。也就是说，这个分支一旦被误删，修复本身就会引入新的误拒 |
| M-D | `findImplEntityForMethod` 退回取首个匹配（L702） | **变红**：`gc_policy_tests` `GC-P11` FAIL |
| M-E | 配对键从 `implEntityKey` 退回 `implIdOf`（L376） | **变红**：`H08`（`T → U` 改名）报 `TyCoverageError`，`run` 0/2（`unrunnable`） |

按验收 SOP §4 第 3 条，撤回某个分支后测试仍全绿即判漏测、退回补锁。M-C 是**承重分支却没有锁**；M-B 没有锁，可观测作用也未经证实。

## 4. 五维留出探针

明细见[探针 README](../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/README.md)。

| 维度 | 探针 | 结果 |
| :-- | :-- | :-- |
| 本地单文件 | `H10` | 与基线一致（trait 默认体当关联函数调用报 `E0348`，next/01 §1.5 IT-5 明文） |
| 成员导入 / 模块限定 | `H01`（`m.Lim.get()`、`m.Boxy.new()`） | 零诊断，`run` 通过，值能区分来源（7 / 100，4 / 1004） |
| 同名异源 | `H01`（本模块和依赖模块各有配对的同名 `Lim`/`Boxy`） | 不串源；基线 `TyCoverageError` / `unrunnable` |
| 配对 `.jni`/`.jn` | `H02`～`H09`、`H11`～`H14` | 正例全部零诊断且 `run` 通过；守卫反例 `E0114`、`E0104`、`E0317` 保留；无期望类型对照统一为 `E0345` |

没有发现健全性缺陷；也没有发现新的、范围外的基线既有缺陷（`H05`/`H07`/`H10` 的 `E0348` 是规范明文行为）。

## 5. 必改清单（退回返工）

1. **为 U1 `@operator` 回退补锁死用例**：新增一条一分支一文件的配对语料，`.jni` 写**非 `==`** 的 `@operator`（例如 `"+"`），`.jn` 省略属性，在 `.jn` 函数体和 `jenny_test` 里使用该算符，并断言能区分对错的运行结果（可直接参照留出探针 `h14_u1_operator_add/`）；同时把它列入 `exec_tests` #124 或同等的 `jrt` 运行断言。在日志里实测：撤回 `decl_index.ts` 的 `return ownOperatorOf(bpFn)` 后，这条用例变红（`E0339`）。
2. **处理 FC-7 `viaDefault` 跳过分支**（`decl_index.ts:421`）：二选一。(a) 构造一条撤回后会变红的锁死用例；(b) 如果实测确实没有可观测差异，在任务日志写明撤回实测与理由，由实施线决定删除该分支或保留并注明“防御性、无可观测差异”。无论哪种，都在撤回变异表补一刀记录。
3. 返工后更新任务日志的撤回变异表与回测清单，重跑 `regress` / `--catalog` 和 preflight。

## 需留意事项（告知）

- `E0345-P115` 声称锁住 U1 `@operator("==")`，实际锁不住：`==` 在没有用户算符提供者时会走结构相等兜底，所以撤回 U1 回退后它仍然通过；只有非 `==` 算符才能观测到。
- 没有新登记台账；台账 `D290`、`D320` 本轮不追加“已验收”，复核通过后再追加。
- 留出探针 `H05`/`H07`/`H10`：trait 默认体当无 `self` 关联函数调用报 `E0348`，与 next/01 §1.5 IT-5 明文一致，不是缺陷。

## 流程摩擦

- 无。

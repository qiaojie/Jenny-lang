# 验收报告：T-20261125-d247-d248-trait-flow-origin（D247 + D248）返工复核

- **验收线**：`claude-acceptance`（2026-11-25，编排批次 `B-20261122-s2-wave1`）
- **验收对象**：`f540305f`（相对 merge-base `60697b92` 共改动 107 个文件；相对首轮验收对象 `3b64a037` 的增量触及编译器源码 35 个文件）
- **首轮报告**：[`2026-11-25_d247_d248_trait_flow_origin_acceptance.md`](./2026-11-25_d247_d248_trait_flow_origin_acceptance.md)（退回返工，返工项 R1～R3）
- **留出探针**：[`2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs)。首轮 50 格，本轮追加 `C01`～`C14` 共 15 格，合计 65 格。
- **结论**：**已验收**（`PASS_WITH_NOTES`）。本单健全性缺陷 0。另登记 1 条基线既有、根因独立的类型健全缺陷 **`D258`**。

## 1. 主控实测事实（编排器代跑，原样采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=51, F=21, T=6, R=282, W=104, K=36, G=9`（相对起点 7 列都是 `+0`） |
| `impact_scan` | 可比文件 4552 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `20280022`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

## 2. 实施方数字核对（铁律 7）

- 实施方报“50 格留出探针 50/50”：验收线复跑首轮 50 格，**50/50** 与期望一致。
- 实施方报“`D236` `--only=H2` 10/10”：验收线复跑，**10/10**（脚本统计行显示的是“10/32”，分母是全表 32 格，`--only` 只跑了 10 格）。
- `patch_census`、`impact_scan`（预期外 0）、`regress` 40/40、`--catalog` 一致：与主控事实一致。实施方自跑的 fuzz 种子 `2026112502` 报 0/0，主控新种子 `20280022` 也是 0/0。
- R3 文档项核对：日志 §11.1 的基线提交说明、§6.1 与 §3.2 的 `state_reset` 15 项口径、§6.2(a) 的 `<assoc:…>` 哨兵说明都已改正；`decl_index.ts` 里 `inherentProviderFor` 的文档注释已挪回原处 ✅。

## 3. 返工修法性质（独立判定）

| 返工项 | 位置 | 判定 | 依据 |
| :--- | :--- | :--- | :--- |
| R1-a：投影代换保留所属 trait | `core/ast.ts` `TypeName.projTrait`（元信息字段，列入 `NON_CHILD_KEYS`，不进遍历、序列化和结构比较）；`decl_index.ts#assocTraitOfParam` 经唯一约束展开入口 `expandTypeParamConstraints` 求形参上声明该关联类型的唯一 trait；`type_utils.ts` 的 `replaceProjHead` / `substTypeParamsStatic` / `substSelf` 传播 | **根本** | 投影归属取自被调方约束，按 next/01 §1.1 第 3 条按 `impl` 绑定归一；没有平行表。`projTrait` 只是 AST 元信息，`FlowImpl`、`FlowContract` 和摘要格式都没改，不触发交接单“改公共结构”的停问条件 |
| R1-b：配对 `.jni`/`.jn` 重复登记合并 | `decl_index.ts#resolveAssocBinding` 按 `(模块键, trait, 绑定类型键)` 去重 | **根本** | 只合并同模块、同 trait、同绑定类型的重复项。不同 trait（`Gt`/`Gn`）或两边绑定不一致时不合并，仍按歧义失败关闭（`C10` 实测报 `E0345`） |
| R2：未归一具体投影失败关闭 | `compat.ts#compatCo` / `typeSame`、`context.ts#unknownTypeName`、`impl_pat.ts#matchPat` / `recvBucketOf`、`call_sig.ts`、`ctfe.ts#showType` | **根本** | 解不出的具体投影不再按宿主名义类型参与比较、方法与字段解析；`D257` 已知形态（`B27`、`B28`、模块限定 `C08`）都报 `E0345` |

新增 `// TEMP` 0 处；`patch_census` 7 列都是 `+0`。

## 4. 留出探针

### 4.1 首轮 50 格回归

验收对象 **50/50**。首轮不一致的 6 格（`B01`、`B21`、`B24`～`B27`）都已转为符合期望：`B01`、`B24`、`B26` 零诊断，jrt 实跑通过；`B21`、`B25` 只报期望码；`B27`、`B28` 报 `E0345`。D247 的 20 格保持 20/20。

### 4.2 复核追加 15 格（双 trait 同名关联类型 `Item` 的五维变体与配对边界）

验收对象 **15/15**；merge-base 基线 6/15（另外 9 格在基线都是零诊断通过、run 出 `UAF` 或 `illtyped`，正好是本单修掉的面）。

| 维度 | 探针 | 期望 | 验收对象 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| 1 本地 | `C01` 双 trait，`via_gt` 临时值后改源 | `E0207,E0202` | 一致 | `-`（UAF） |
| 1 本地正例 | `C02` 同一宿主经 `via_gn` 取 `i64` 后改源 | `-` | 一致，jrt 通过 | 一致 |
| 1 本地 | `C03` `Gt` 默认体 `-> Self.Item`，宿主另有 `Gn.Item = i64`，静态临时接收者 | `E0207,E0202` | 一致 | `-`（UAF） |
| 1 本地 | `C04` 具体投影 `Holder.Item` 在双 trait 下真歧义 | `E0345`（失败关闭） | 一致 | 一致 |
| 2 成员导入 | `C05` / `C06` `import case.dep.{via_gt, Holder}`，反例 / `{via_gn, HS}` 正例 | `E0207,E0202` / `-` | 一致 | `C05` 漏报 |
| 3 模块限定 | `C07` `T: dep.Gt -> T.Item`；`C08` `dep.via_gt(h)` 结果当 `dep.Holder` 用 | `E0207,E0202` / `E0345` | 一致 | 都漏报（`C08` run `illtyped`） |
| 4 同名 | `C09a` / `C09b` 类型形参名 `X` 与 `T` 成对同构（正例） | `-` / `-` | 一致 | 一致 |
| 5 配对 | `C10` 同模块配对，`.jni` 写 `Item = str`、`.jn` 写 `Item = i64` | 有错误（去重不得掩盖不一致） | `E0345` | 零诊断 |
| 5 配对 | `C11` 同模块配对 + 双 trait，`via_gt(OwnedBuf 临时值)` | `E0207` | 一致 | `-`（UAF） |
| 5 配对 | `C12` 依赖配对 `dep.jni`/`dep.jn` + 双 trait | `E0207,E0202` | 一致 | `-`（UAF） |
| 对抗 | `C13` 类型别名 + 括号接收者，双 trait | `E0207,E0202` | 一致 | `-`（UAF） |
| 对抗精度 | `C14` `mut out: T.Item`，`T: Gn` 且 `Gn.Item: NonView`，宿主另有 `Gt.Item = str` | `-` | 一致，jrt 通过 | 一致 |

### 4.3 范围外新发现：`D258`（基线既有，根因独立）

`C10` 的跨模块变体：`dep.jni` 写 `impl Gt for Holder { type Item = str; fn get(self) -> Self.Item }`，`dep.jn` 写 `impl Gt for Holder { type Item = i64; fn get(self) -> i64 { return 42 } }`，`case.jn` 按蓝图把 `dep.via_gt(h)` 当 `str` 用。实测结果：

| 副本 | `check dep.jn` | `check case.jn` | `run case.jn --fn f` |
| :--- | :--- | :--- | :--- |
| 验收对象 `f540305f` | 零诊断 | 零诊断 | `illtyped` |
| merge-base 基线 | 零诊断 | 零诊断 | `illtyped` |

根因在蓝图一致性检查（`frontend/blueprint_signature.ts`）：它没比较 `impl` 的关联类型绑定，也没把 `Self.Item` 按绑定展开后和 `.jn` 的具体返回类型比较。这和本单的视图来源追踪、调用点投影代换都是不同的根因，也不在本单交接单范围内。按 SOP §5 第 4 条登记台账 **`D258`**（Major，类型健全），不计入本单 `soundness_defects`，不中断本单。本单的去重逻辑对“绑定不一致”不合并、失败关闭，没有让这个缺口变大。

## 5. 撤回变异（`/tmp` 临时副本，每次只改一处，测完已删除）

| 刀 | 撤回位置 | 结果 |
| :--- | :--- | :--- |
| N1 | `type_utils.ts#replaceProjHead` 不写 `projTrait` | 红：14 格不一致（`B01`、`B26`、`C01`～`C03`、`C05`～`C07`、`C09a`、`C09b`、`C11`～`C14`；正例报 `E0345`，反例多 `E0345`） |
| N2 | `decl_index.ts#resolveAssocBinding` 撤掉配对去重 | 红：`B21`、`B24`、`B25`、`C11` 4 格 |
| N3 | `compat.ts#compatCo` 整个撤掉“未归一具体投影失败关闭”分支 | 红：`E0345-N320` 缺 `E0345`（留出探针 65 格仍全绿，`C04` 由 `typeSame` 等其他失败关闭点兜住，说明这一处失败关闭有多点保护；锁定由语料 `N320` 承担） |

返工新增的三个判定分支都被语料或探针锁住。首轮 4 刀（`calleeKey` 复用、`Self` 约束注入、调用点投影代换、投影“可能是视图”判定）对应的代码本轮没有回退，首轮语料仍在门禁内。

## 6. 台账核对

- 实施方对 `D247`、`D248`、`D257` 状态列的改动都是在末尾追加，原文保留 ✅。
- 验收线本轮：`D247`、`D248`、`D257` 状态列末尾追加“ → **已验收（根本，报告 2026-11-25_d247_d248_trait_flow_origin_acceptance_rework.md）**”。`D257` 由首轮验收登记，本单返工已修，留出探针 `B27`、`B28`、`C08` 实测确认关闭。
- 新增 **`D258`**（Major，类型健全，基线既有，开放待另开单），日志节追加一行复核记录。
- 范围外既有的 `D254`、`D255`、`D256`（健全性 Major）仍开放，不重复计入。
- 本单不涉及提案状态。

## 7. 给后续的提醒（不阻塞本单）

1. `D258` 是跨模块就能触发的类型混淆（`check` 全过、run `illtyped`），建议和 `D256` 一起尽快排单。
2. `D236` 留出探针脚本的统计行在 `--only` 时仍用全表做分母（显示 `10/32`），读数时要注意。

## 流程摩擦

- 首轮验收结论是“退回返工”，按规则不在台账追加“已验收”；首轮登记的 `D257` 在返工里修好了，但编排提示只要求给“交接单点名的台账条目”追加已验收，没提验收线自己登记、随本单修复的条目。验收线判断 `D257` 已实测关闭，同口径追加了“已验收”，在此注明。

# 返工复核报告（裁定后收尾）：T-20261125-assoc-proj-category（D256 + D255 + D254）

- **验收线：** `claude-acceptance`（编排批次 `B-20261125-s2-wave1b` 第 1 单，用户 Q2 裁定后的收尾复核）
- **验收对象：** 提交 `eb8423b1`（相对 merge-base `858c2d49`，改动 142 个文件）。相对上一轮验收提交，源码、语料、库、规范都没有改动（主控实测，只动了交接单、编排记录与验收报告 / 探针）
- **前序报告：** [首轮](./2026-11-25_assoc_proj_category_acceptance.md)（退回 R1～R4）、[第 2 轮](./2026-11-25_assoc_proj_category_acceptance_rework.md)（R1～R4 已修，挂起 Q2）
- **用户裁定：** Q1 选 A（2026-11-25 18:30，规范口径与语料更新）；Q2 选 A（2026-11-25 20:25，把 R07 / R07d 保守误拒登记新台账留后续单，本单按“已验收（根本）”收尾）
- **日期：** 2026-11-25
- **结论：** **已验收**（修法性质：根本）

---

## 1. 门禁实测（主控事实块，代码与上一轮相同，直接沿用）

| 项目 | 实测 |
| :-- | :-- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `S=51, F=21, T=6, R=289 (+7), W=106 (+2), K=36, G=9`（增量已在第 2 轮核实：`W+2` 是两个结构化辅助 `switch`，`R+7` 是注释标签，`T+0`） |
| `impact_scan` | 可比文件 4625 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `20280024`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

## 2. 本轮核对

1. **代码未变：** 主控确认相对 `eb8423b1` 前一轮验收对象，源码、语料、库、规范零改动。第 2 轮的撤回变异（10 刀）与 39 个留出探针结论继续有效。
2. **复跑关键探针（本轮实测，`check --allow-vnext`，基线为 merge-base 副本）：**

   | 探针 | 基线 | 本单 | 说明 |
   | :-- | :-- | :-- | :-- |
   | `h19_concrete_inst_enum_copy.jn` | OK | `E0201` | D256 具体实例化路径（首轮 R2）仍拦住 |
   | `h23b_concrete_view_vec_leak_read.jn` | `E0203` | `E0203` | 首轮 R1 视图容器回归仍已修好 |
   | `r06_two_traits_host.jn` | OK | `E0201` | 双 trait 宿主的 `String` 版本，健全 |
   | `r07_two_traits_host_tc_ok.jn` | OK | `E0211` | 保守误拒，按 Q2 登记 `D259` |
   | `r07d_dup_two_traits_bound_A_B.jn` | OK | `E0211` | 同上 |

3. **Q1 落地：** 第 2 轮已核对（`E0203-N43` 改写与 `E0203-P14` 正例、`d254.jn` 改报 `E0207` 及 `E0207-N80` / `P35`、`Bx<T>` / `T?` 同源修复 `E0211-N59` / `N60`），本轮不变。
4. **Q2 落地：** 已按选项 A 在 `docs/ledger/compiler.md` 新增 **`D259`**（Minor，误拒）：借用层泛型类型字段投影没记所属 trait，双 trait 同名关联类型时复制误报 `E0211`。来源为第 2 轮报告 §4 与探针 `r07`、`r07d`，状态“开放（…待排期）”。编号取当前最大号 `D258` +1；全仓 `docs/` 检索确认 `D259` 没被其他单占用。

## 3. 修法性质（汇总三轮）

| 台账 | 修法 | 判定 |
| :-- | :-- | :-- |
| `D256`（Major，健全性） | `ownership_checker.classify` 委托带作用域的 `storageClass`；抽象投影走唯一入口 `resolveCoreAssocBounds`，具体投影走 `resolveConcreteCoreAssoc`（`BcModule.assocBindings`），归一不了就失败关闭 | **根本** |
| `D255`（Minor） | `predicates.ts` 的 `abstractParamBounds` / `resolveConcreteAssoc` 统一 8 个谓词；`satisfiesTrait` 删除手写单级特判；`showType` / `typeHeadName` 渲染完整投影路径；`check.ts` 结构体字面量只对裸形参字段查约束 | **根本** |
| `D254`（Minor） | `decl_check` 的方法、字段、算符查找统一用 `abstractBoundsOf`；`resolveBoundMethodSig` 支持多级投影 | **根本** |
| `TEMP(` | 0 | 无临时措施 |

`D259` 是本单唯一入口在“两个 trait 同名关联类型”上的精度缺口，失败关闭方向，不影响上述根本判定。用户已按 Q2 定留后续单。

## 4. 台账收尾

- `D254` / `D255` / `D256`：状态列末尾追加“ → **已验收（根本，报告 2026-11-25_assoc_proj_category_acceptance_rework2.md）**”。逐行比对确认原文完整保留，只追加。
- 新增 **`D259`**（见 §2 第 4 条）。
- 本单没有落地提案，不改提案状态。

## 5. 结论

**已验收**。`soundness_defects = 0`；交接单完成标准 1～6 已由三轮验收逐项核对。残留的精度问题 `D259` 已按用户裁定登记留后续单。

## 流程摩擦

无。

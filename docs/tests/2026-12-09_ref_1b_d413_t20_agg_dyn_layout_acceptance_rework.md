# Ref-1b 返工复核报告：`[]dyn` 切片元素路径补锁，关闭 `D413`、退役 `T20`

- **任务：** `T-20261209-ref-1b-d413-t20-agg-dyn-layout`（批次 `B-20261209-ref-wave0` 第 3 单，返工第 1 轮复核）
- **验收线：** `claude-acceptance`（2026-12-10）
- **验收对象：** `b96b6466`（相对 merge-base `8ff7ca4d` 改动 44 个文件；验收 worktree 起点 `050572c2` 只多一个主控登记 fuzz 种子的文档提交）。相对上一轮验收对象 `a7831e69`：`compiler/src` 与 `library/` **零改动**，编译器侧只改了 `compiler/tests/c99/p1a_lower_tests.ts`（新增 1 项）与 `compiler/tests/lower/c99_abi_lower_tests.ts`（T12 标题 60 → 61 项）；期间合入的基准改动来自已合入的 `Std-Found-4`，与本单无关。
- **首轮报告：** [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md`](./2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md)（退回返工，漏测刀 `A4`）
- **留出探针：** 沿用首轮 [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/`](./2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/README.md)
- **结论：** **已验收**（`PASS`）

---

## 1. 门禁实测（主控在导出副本上确定性实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（`E49` `c99_abi_lower_tests` 14 / 14；`E16` 3199 / 3199） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `97 / 38 / 6 / 215 / 163 / 53 / 13`（与实施方所报一致，相对基准 7 列差分 0） |
| `impact_scan` | 可比文件 8879 个，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `847416008`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `847416009`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

## 2. 返工清单逐项核对

| 返工项 | 实施方交付 | 验收线实测 | 判定 |
| :--- | :--- | :--- | :--- |
| 1. 为 `layout.ts` `TypeSlice` 元素 `inAggregate = true` 补常驻锁 | `p1a_lower_tests.ts` 新增“Ref-1b（返工补锁）”项：`fn total(xs: []dyn Show)` 遍历 `[2]dyn Show` 的 `arr[0..2]`、`dyn Show ! QErr` 正常 / 失败两路、断言 `sizeof<[]dyn Show>() == 16`、`alignof == 8`、`sizeof<dyn Show ! QErr>() == 24`，经 `assertDualPassInt` 走 `check` / `jrt` / C99（ASan+UBSan）对拍 43543 | 验收 worktree 实跑 `node tests/c99/p1a_lower_tests.ts`：**61 / 61 通过**（15.0 s，`sanitize=true`）；该项经 `c99_abi_lower_tests` T12 进入 `E49` | ✅ |
| 2. 撤回自证 | 任务日志 `M4`：撤回后 `p1a` 60 / 61 | 见 §3 复刀 `A4'` | ✅ 与实施方所报一致 |
| 3. 交接单 `## 完成情况汇总（返工）` | 已追加，只写到“自检通过，待独立验收” | — | ✅ |

## 3. 撤回变异复刀（`/tmp` 副本，测完已删除）

| 刀 | 撤回内容 | `p1a_lower_tests` | `c99_abi_lower_tests`（`E49`） | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| `A4'` | `backend/lower/layout.ts` `case "TypeSlice"` 元素校验去掉 `inAggregate = true` | **60 / 61**：仅新增返工项失败，原因“切片元素类型无确定物理布局”（C99 降级 `LAYOUT_UNRESOLVED`） | **13 / 14**（T12 失败） | ✅ 常驻门禁精准变红（首轮同刀全绿） |

首轮其余 5 刀（`A1`～`A3`、`A5`、`A6`）针对的源码本轮未变、对应锁未删，结论沿用首轮报告 §4（全部精准变红）。

## 4. 留出探针复跑（合并基准后的新树）

| 编号 | jrt | C99（`--sanitize=asan,ubsan,lsan --rt-audit=alloc`） |
| :-- | :-- | :-- |
| H01 `h01_layout` / `h01_values` | pass / pass | 184 / 5245，活块 0 |
| H01b（32 位） | `check --target-bits=32` 零诊断 | — |
| H02 `member_import` / `qualified` | pass / pass | 7204 / 6410，活块 0 |
| H04 `same_name` | pass | 162443，活块 0 |
| H05 `paired` / `test lib.jni` | pass | 27242，活块 0；蓝图测试 c99 1 / 1 |
| H06 `h06` | pass | 43543，活块 0 |
| N1～N10 | 诊断码与首轮一致（`E0302`+`E0340`、`E0340`、`E0203`、`E0515`、`E0340`+`E0345`），全部拒绝 | — |

`git grep "TEMP(T20)\|allowStackDynInAggregate" -- compiler library`：0 命中。

## 5. 修法性质（独立结论，沿用首轮并确认）

| 修复 | 判定 |
| :--- | :--- |
| `sema/type_id.ts` `evalLayout`：顶层裸 `dyn` / `mut dyn` 返回 `null`，聚合成员恒 `2P` | **根本**（`verify` / `jrt` / 后端共用的唯一布局入口，与 `R03 §2.2` 逐字对齐） |
| `type_id.ts` 与 `layout.ts` 的 `TypeResult` ok 载荷、`layout.ts` `TypeSlice` 元素传 `inAggregate = true` | **根本**（同源路径一并统一，现已全部有常驻锁） |
| 删除 `allowStackDynInAggregate` 与全部 `TEMP(T20)` | **根本**，临时措施 `T20` 退役 |
| 返工新增测试 | 测试锁，不涉实现 |

## 6. 台账与收尾

- `D413`：总览表状态“待验收”→“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md）**”；
- `T20`：临时措施表状态列末尾追加同一句；
- 交接单写明“落地的提案：无”，不改提案状态；`docs/plan/todo.md` 中没有本单独立的待办行（第 27 行是批 A 五单合并的一条，仍有后续单未完成），不勾选；
- 未发现范围外缺陷，未新增台账条目。

## 7. 结论

**已验收。** 返工补上了首轮唯一的漏测（`[]dyn` 切片元素降级路径），撤回该改动后常驻门禁 `E49` 精准变红；编译器实现相对首轮零改动，首轮核定的根本修法、五维探针与反例在合并基准后的新树上复跑全部一致。`D413` → 已验收（根本），`T20` → 已验收（根本，已退役）。

## 需留意事项（告知）

- 首轮已告知、本轮仍成立：本单让 C99 后端开始接受 `[]dyn Trait` 切片与 `dyn Trait ! E` 返回值（基线失败关闭，前端早已接受），`impact_scan` 只比对检查器诊断，看不到这类后端变化；
- 32 位一致性仍只核到前端定长数组与 C99 发射常数（本机缺 32 位 C 头文件，`E48` 同样跳过 32 位档）；
- `docs/plan/todo.md` 第 27 行批 A 合并待办未勾选，留给批次最后一单或波次出口处理。

## 流程摩擦

无。

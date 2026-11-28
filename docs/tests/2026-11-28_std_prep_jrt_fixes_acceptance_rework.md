# `T-20261129-std-prep-jrt-fixes` 返工复核报告

- **验收线：** `claude-acceptance`（2026-11-29）
- **验收对象：** `74c1f149`（返工提交 `44d9f4b6` 测试补锁、`30fb1d90` 文档收口；相对 merge-base `395aa38a` 改动 27 个文件）
- **首轮报告：** [`2026-11-28_std_prep_jrt_fixes_acceptance.md`](./2026-11-28_std_prep_jrt_fixes_acceptance.md)（退回原因：撤回 `D321` 的 `!v.res.live → UAF` 防线后测试全绿）
- **结论：** **已验收**

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42/42（`E18` 110 passed、`E20` 126 passed、`E23` / `E24` 健全性缺陷 0/0、`E16x` 2780 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `57 / 23 / 7 / 281 / 114 / 39 / 9`（与基准相同，净增减 0） |
| `impact_scan` | 可比文件 6617 个，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `1018516002`，健全性缺陷 0/0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`，复用 `PREFLIGHT` `b785bd39`） |

实施日志所报 `E18` 110、`E20` 126 与事实块一致。

## 2. 返工增量审阅

- 相对首轮对象 `3b80b5bd`，`compiler/runtime`、`compiler/src`、`library/` **零改动**（`git diff` 实测 0 行），三处修法性质维持首轮判定：**均为根本**。
- `jrt_tests.ts` 新增 #109：arena 保持存活（`entry.pending === false`、`arenaChunk.freed === false` 已显式断言）、仅让守卫退出作用域，视图守卫（`arena str`）与单对象守卫（`arena Node`）各一条，断言 `rt.eq` 抛 `Violation` 且 `kind === "UAF"`、消息含“读/写守卫”——正好排除首轮“由底层块释放校验代为触发”的问题。
- `exec_tests.ts` `D323` 跨模块段补 `checkFile(mainJn)` 与 `checkFile(sub.jn)` 零诊断前置校验。
- 任务日志 FC-2 行已更正，补 M6 撤回变异记录。

## 3. 撤回变异复核（`/tmp` 导出副本，测完已删）

| 刀 | 撤回内容 | 结果 |
| :-: | :-- | :-- |
| MB（= 实施方 M6） | `unwrapArenaGuard` 中 `if (!v.res.live)` 改 `if (false)` | `jrt_tests` **变红**（exit 1）：`Missing expected exception: 视图守卫释放后调 rt.eq 须由 !v.res.live 抛 Violation(UAF) 且消息含“读/写守卫”`；未变异副本 `110 passed` |

首轮 MA / MC / MD / ME / MF 所撤回的代码在本轮未改，相关测试也未删改，结论沿用（均变红）。

## 4. 留出探针复跑（首轮 H01～H07，`bash run.sh <待验副本>`）

| 编号 | 结果 |
| :-: | :-- |
| H01 | 2 项：`:12 pass`、`:13 fail`，符合预期 |
| H02 | 17 项：10 pass / 7 fail，fail 正好是 7 条反例，符合预期 |
| H03 | 2/2 pass |
| H06 | `Violation UAF [UAF] Arena 读/写守卫…已释放` |
| H07 | 仍复现 `D324`（`check mv.jn` 报 `E0201`，`check mv.jni` 零诊断，`run mv.jni` 报 `violation`）——基线既有、范围外，仍开放 |

## 5. 五项强制核查

1. 实测核对：实施方数字与事实块一致；M6 变红经本轮独立复现。
2. 修法性质：三处均为根本，零 `TEMP`。
3. 台账只追加：返工轮在 `D321`、`D323` 状态轨迹末尾各追加一条，无删改；`D324` 原样保留。本轮按“已验收”在 `D321`～`D323` 状态轨迹末尾追加并更新总览状态。
4. 健全性：本单健全性缺陷 0；`D324` 为首轮已登记的基线既有缺陷，不重复计入。
5. 运行期夹具前置校验：#124～#126 前置校验齐全，#126 跨模块段已覆盖 `.jn` 实现体。

## 需留意事项（告知）

1. [`D324`](../ledger/compiler.md#d324)（🔴 Major，基线既有、范围外，首轮已登记）仍开放：以 `.jni` 为入口的 `check` / `run` 不检查配对 `.jn` 的函数体，待排期。
2. `D323` 修复纠正了基线上 `=> err(E.其他变体)` 的假阳性，历史上误 pass 的同类断言在新口径下会变 fail。
3. [`G-47`](../ledger/spec_gap_ledger.md)（`err(...)` 操作数静态校验规则未定）仍开放。

## 流程摩擦

无

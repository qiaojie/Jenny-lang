# T-20261122-workflow-tools-relocate：研发流程与编排工具迁入顶层 `tools/`（单 2b）

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接单](../../handoff/T-20261122-workflow-tools-relocate.md)；背景见 [编排系统设计](../../design/tools/agent_orchestrator_design.md) 文首迁移注记
- **分支和起点：** `workflow-tools-relocate`（独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/workflow-tools-relocate`），起点 `develop` `698bdba2`；交接单为该分支第一个提交 `4831e193`
- **性质：** 纯仓库目录重构与路径同步，零语义逻辑变更（唯一新增行为是下文的 tools 类型检查守卫）。没有改 `compiler/src/`、`library/`、规范卷、语料、生成物，也没有改任何 git 配置；**无需更新台账**（R15 台账不需要改，本单无缺陷登记、无临时措施）。没有补丁式修复。

## 做了什么

### 1. `git mv` 迁移（保留历史）

| 原路径 | 新路径 |
| :-- | :-- |
| `compiler/tools/preflight.ts`、`tickets.ts`、`orchestrator.ts` | `tools/preflight.ts`、`tools/tickets.ts`、`tools/orchestrator.ts` |
| `compiler/tools/orchestrator/*.ts`（9 个子模块） | `tools/orchestrator/*.ts` |
| `compiler/tests/tools/preflight_hooks_tickets_test.ts`、`orchestrator_v1_test.ts` | `tools/tests/preflight_hooks_tickets_test.ts`、`tools/tests/orchestrator_v1_test.ts` |

编译器自身的工具（`regress / spec_corpus / fuzz / impact_scan / docs_links / docs_audit …`）原位不动；`compiler/tests/tools/` 目录随之清空消失。

### 2. 顶层 `tools/` 的 TypeScript 配置与类型检查守卫

- 新增 `tools/package.json`（只有 `typecheck` 脚本，无依赖，不在 `tools/` 下装包）与 `tools/tsconfig.json`：继承 `../compiler/tsconfig.json`（strict、noEmit、erasableSyntaxOnly、allowImportingTsExtensions 等原样继承），`typeRoots` 指向 `../compiler/node_modules/@types`，`include` 为 `./*.ts`、`./orchestrator/**/*.ts`、`./tests/**/*.ts`，`exclude` 排除 `vscode-jenny/**` 与 `node_modules`。
- **自动守卫放在 `tools/preflight.ts` 与 `tools/githooks/pre-commit`，没有放进 `compiler/tools/regress.ts`**（`E19` 继续只检查 `compiler/`，不让 `compiler/` 反向耦合顶层 `tools/`）：新增导出 `isToolsTs`、`runToolsTypecheck`；preflight 第 1 项在 `mb..HEAD` 触及 `tools/**/*.ts`（不含 `tools/vscode-jenny/`）时追加跑 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json`，非零退出判失败；pre-commit 钩子在暂存区触及这类文件时同样执行。
- Git 钩子主路径改成 `tools/preflight.ts`，找不到时回退旧位置 `compiler/tools/preflight.ts`（切到旧提交时平滑过渡）。

### 3. 路径与导入同步

- 单测：相对导入 `../../tools/…` → `../…`；脚本自定位仓库根 `../../..` → `../..`；子进程调用的 `tools/{preflight,tickets,orchestrator}.ts` 改新路径，`compiler/tools/{regress,impact_scan,fuzz}.ts` 保持不变。
- 工具内部的用法帮助、提示词（`prompts.ts`）、决策单里可复制的命令（`plan_sync.ts`）、完成卡下一步命令（`notifier_lark.ts`）、编排器调 preflight 的命令（`gates.ts`）全部改新路径；基于仓库根拼接的编译器路径（`compiler/src/jenny.ts`、`compiler/tools/impact_scan.ts`、`compiler/node_modules`、`docs/tests/patch_census.py`）逐处核对过，没有变动。
- 现行规范与设计同步：协作规范 §3、验收 SOP §2.3、编排系统设计正文（§2～§7）；设计文首加一条迁移注记，附录 A（历史评审原文）与附录 B 保持原文不改。

### 自行定的口径（请验收线核对）

1. **类型检查守卫作为 preflight 第 1 项的子步骤，不单列第 9 项：** 保持“8 项检查”口径、退出码语义与设计 §3.1 一致。
2. **没有 `compiler/node_modules/typescript`（或没有 `tools/tsconfig.json`）时跳过并给提示，不算失败：** 例如 `git archive` 导出目录；有依赖时才拦截。
3. **单测第 11 组：** 有 `compiler/node_modules` 时用软链接进临时仓库（前面用例留下过空目录，先清掉），断言类型错误被 preflight 与钩子拦、修好放行、`vscode-jenny` 豁免、无关改动不触发；没有依赖时只断言“跳过且退出码 0”。因此无依赖的导出目录姿态是 100 条断言，有依赖是 103 条。
4. **历史记录不改写，唯一例外是失效的链接目标：**  已关闭任务的交接单、任务日志、验收报告，以及 `docs/plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md`（阶段回顾）里的旧路径保留原样，作为当时的证据。

### 根本解决还是临时补丁

纯迁移，无修复项，无补丁、无退役计划。

## 提交

查询：`git log --grep='^Task: T-20261122-workflow-tools-relocate'`。

- `b6c5458b` `refactor(tools)`：迁移、配置、守卫、路径与规范同步、单测第 11 组
- 本节之后的文档提交：任务日志、交接单“完成情况汇总”与实测输出

## 验证

提交态实测（代码提交 `b6c5458b`；耗时受并行跑多项影响）：

| 项 | 命令 | 实测 |
| :-- | :-- | :-- |
| 零残留核查 | `grep -rnE "compiler/(tools\|tests/tools)/(preflight\|tickets\|orchestrator)" tools/ compiler/ docs/rules/` | 只剩 `tools/githooks/{pre-commit,commit-msg}` 里 4 行旧分支兼容回退（交接单允许），其余为空 |
| tools 类型检查 | `cd tools && npm run typecheck` | 零错误 |
| compiler 类型检查 | `cd compiler && npm run typecheck` | 零错误 |
| 单测 1（工作树） | `node tools/tests/preflight_hooks_tickets_test.ts` | **103 条断言，失败 0**（229 秒，并行；独立跑 87 秒）：比迁移前多 5 条（第 11 组：tools 类型检查守卫） |
| 单测 1（纯导出目录） | `git archive HEAD` 解压到无 `.git` 目录裸跑 | **100 条断言，失败 0，退出码 0**（导出目录没有 `compiler/node_modules`，第 11 组改为断言“跳过不失败”） |
| 单测 2（工作树） | `node tools/tests/orchestrator_v1_test.ts` | **141 条断言，失败 0**（115 秒，并行；独立跑 18 秒），与迁移前相同 |
| 单测 2（纯导出目录） | 同上，无 `.git` 目录裸跑 | **141 条断言，失败 0，退出码 0**（117 秒，并行） |
| 回归 | `cd compiler && node tools/regress.ts` | **40 / 40**（287 秒，并行；项数不变） |
| 回归目录 | `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| 文档断链 | `node tools/docs_links.ts` | 本单新增 / 修改的文档断链 **0**（迁移曾使 `docs/handoff/T-20261121-orchestrator-v1.md` 里 3 个链接目标失效，已按口径 4 只修链接目标）；全仓既有 27 个可自动修复、2 个多候选、110 个找不到目标，与本单开工前一致 |
| 按交接单未要求 | `--full`、`--with-cli` | 没跑（门禁分档：实施方只跑全量 regress + catalog） |

### 撤回变异（有 `compiler/node_modules` 的导出副本上各注入一刀，并行跑，跑完删除）

| 变异 | 测试结果 |
| :-- | :-- |
| 撤回 preflight 的 tools 类型检查触发 | 第 11 组两条变红（101/2）：类型错误被拦、修好后输出“类型检查通过” |
| 撤回 pre-commit 钩子的 tools 类型检查触发 | 钩子拦截断言变红（102/1） |
| 去掉对 `tools/vscode-jenny/` 的豁免 | “只改 vscode-jenny 不触发”变红（102/1） |
| 未注入（对照） | 103 / 103 全过 |

### 自举检查本单自身（新路径）

代码提交（`b6c5458b`）与文档提交（任务日志与汇总，回填本输出之前的版本，之后 amend 成下面提交列表里的最后一个文档提交）之后，在本工作树上跑新路径：

```text
$ node tools/preflight.ts --task T-20261122-workflow-tools-relocate --base develop
preflight：任务 T-20261122-workflow-tools-relocate；基准 develop（merge-base 698bdba2）→ HEAD ef9524b9；改动 38 个文件

[PASS] 1 四大真值源零漂移
      tools 类型检查通过（tsc -p tools/tsconfig.json）
[PASS] 2 三件套闭环核对
[PASS] 3 工作区洁净与防越界
[PASS] 4 临时措施标记登记
[PASS] 5 提交标记格式
[SKIP] 6 impact_scan 预测比对
      没有预测清单，且改动未触及 compiler/src/、library/、docs/design/specs/：跳过 impact_scan
[SKIP] 7 R15 台账状态列只追加
      台账未改动
[PASS] 8 patch_census 自动实跑
      实测输出（当前树 vs 基准树，合计）：S=51 F=22 T=6 R=271 W=103 K=36 G=9
        | 文件 | S | F | T | R | W | K | G |
        | :-- | --: | --: | --: | --: | --: | --: | --: |
        | `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
        | `backend/js/gen.ts` | 9 | 4 | 0 | 54 | 13 | 10 | 1 |
        | `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
        | `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
        | `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
        | `verify/borrow_cfg/build.ts` | 12 | 2 | 1 | 2 | 14 | 0 | 1 |
        | `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 9 | 0 | 0 |
        | `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
        | `verify/decl_check.ts` | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
        | `verify/decl_check/bounds.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 |
        | `verify/decl_check/call_sig.ts` | 0 | 0 | 0 | 24 | 1 | 0 | 0 |
        | `verify/decl_check/check.ts` | 0 | 0 | 0 | 42 | 2 | 0 | 5 |
        | `verify/decl_check/codes.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/compat.ts` | 0 | 0 | 0 | 9 | 1 | 0 | 0 |
        | `verify/decl_check/context.ts` | 0 | 0 | 4 | 7 | 1 | 0 | 0 |
        | `verify/decl_check/ctfe.ts` | 0 | 0 | 0 | 2 | 6 | 0 | 0 |
        | `verify/decl_check/decl_index.ts` | 0 | 0 | 0 | 4 | 0 | 0 | 0 |
        | `verify/decl_check/decl_rules.ts` | 0 | 0 | 0 | 10 | 0 | 0 | 1 |
        | `verify/decl_check/impl_pat.ts` | 0 | 0 | 0 | 1 | 2 | 0 | 0 |
        | `verify/decl_check/literals.ts` | 1 | 1 | 0 | 5 | 3 | 0 | 0 |
        | `verify/decl_check/member_access.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/operators.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0 |
        | `verify/decl_check/patterns.ts` | 0 | 0 | 0 | 3 | 3 | 0 | 0 |
        | `verify/decl_check/probe_guard.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
        | `verify/decl_check/synth.ts` | 3 | 1 | 0 | 12 | 3 | 0 | 0 |
        | `verify/decl_check/type_utils.ts` | 1 | 1 | 0 | 4 | 6 | 0 | 0 |
        | `verify/decl_check/unprovable.ts` | 0 | 0 | 0 | 8 | 2 | 0 | 0 |
        | `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
        | `verify/ownership_checker.ts` | 14 | 6 | 1 | 12 | 11 | 22 | 0 |
        | **合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9 |

preflight 结果：全部通过
```

退出码 **0**。第 1 项里多了一行“tools 类型检查通过”：改动触及 `tools/**/*.ts`，新守卫在真实仓库里跑过一次；第 8 项 `patch_census` 合计与此前各单自举时完全一致（迁移不涉及 `compiler/src/`）。

终态提交（回填本输出之后的最后一个提交）上重跑同一命令：退出码 0，输出与上面一致，仅 HEAD 哈希不同。


### `tickets.ts` 新路径实跑

`node tools/tickets.ts status --active-only`：退出 0，无解析报错；共 108 张交接单（实施中 0，待验收 2，已验收待合入 0，退回返工 13，暂停 0，待指派 2，已验收/已关闭 91）；待验收的是本单自己与历史单 `T-20261111-s2-1c-t3-pkg-identity`。

## 没做 / 交接

- **没有改写历史文档：** 交接单、任务日志、验收报告与阶段回顾里的旧路径保留原样（口径 4）；现行文档以新路径为准。
- **对编排器的影响：** 编排器的门禁命令已改成 `node tools/preflight.ts`（在任务 worktree 里执行）。编排器从 `origin/develop` 建的 worktree 必须已经包含这次迁移——**本单合入 `develop` 之后**再启动编排批次（`D209` 试跑也是），否则 worktree 里找不到 `tools/preflight.ts`。
- **下一步：** 交验收线独立验收（导出副本上裸跑两套单测、对类型检查守卫再做撤回变异、核对零残留）；验收通过合入 `develop` 后启动 `D209` 真实端到端试跑。

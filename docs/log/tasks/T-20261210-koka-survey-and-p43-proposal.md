# T-20261210-koka-survey-and-p43-proposal：Koka 语言全景调研与 `P-43` 优化提案起草

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** [`docs/handoff/T-20261210-koka-survey-and-p43-proposal.md`](../../handoff/T-20261210-koka-survey-and-p43-proposal.md)
- **分支和起点：** `develop`，`38c682b1`

## 做了什么

1. **Koka 全景调研入库**：基于本地仓库 `v3.2.9-143-ga73c1c10` 源码拆解无 Typeclass 语法隐式参数与双向重载、行多态代数效应与广义证据传递纯 C 编译、Perceus 逆向末次使用 RC / `fip` / `cctx` TRMC / ICFP'25 首阶惰性、`kklib` 8B 对象头 + 有符号单分支 RC + 无栈指针反转析构及五大工程短板，写入 [`docs/research/koka_language_survey.md`](../../research/koka_language_survey.md) 并更新 [`docs/research/README.md`](../../research/README.md)。
2. **基线实测与 `P-43` 优化提案起草**：在暂存沙箱对 `runtime/c99/` 与 `compiler/src/backend/c99/` 完成四组探针实测（`String` 隐式拷贝末次使用冗余 `retain+release`、`push_str` 唯一持有重分配、64/32 位 `jn_gc_hdr_t` 40B/32B 静态尺寸冗余、`driver.ts` 重复构建全量覆写且无 `.o` 缓存），起草 [`P-43` `v1` 草案](../../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md) 并登记至 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)。

## 提交

- `22108b06`：`[agy-design] docs(plan): 新增 Koka 语言全景调研报告与 P-43 引用计数/原地复用/C99 运行时与构建优化提案草案——四真值源校验与 docs_audit 0 断链`

## 验证

- `node compiler/src/jenny.ts {grammar,diag,attr,builtin}-check`：4 项全部零漂移通过（退出码 `0`）；
- `node compiler/tools/spec_audit.ts`：退出码 `0`（`ZERO_DEBT_VOLUMES` `R01`–`R17` 五维全 `0`）；
- `node compiler/tools/docs_audit.ts` & `--all`：核心文档失效链接 `0` 个（272 个文件），本次新增/修改文件 `0` 断链；
- `node tools/handoff_check.ts docs/handoff/T-20261210-koka-survey-and-p43-proposal.md`：通过。

## 没做 / 交接

- `P-43` 处于 `v1` 草案态，拍板前未触碰任何现行规范卷、编译器与运行时源码；后续可先评估将零规范改动的 **Phase A（`C99-Opt-1`：`.o` 原子缓存 + `String` 末次使用移交）** 排入 `v0.3`。

## 需留意事项（告知）

- 无。

## 流程摩擦

- 无。

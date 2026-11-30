# T-20261130-xcheck-compile-cache：E16x 逐条起进程那一遍默认继承 Node 编译缓存

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 确认“这个编译缓存优化一下”。起因是 `B-20261129-s2-6-lower-design` 第 1 轮验收，主控运行日志实测 `E16x 交叉校验（--full --with-cli）：耗时 26m7s`。

## 问题

- `regress.ts` 拉起的子进程一律带 `NODE_COMPILE_CACHE=compiler/.jenny-cache/node-compile`，`spec_corpus.ts` 逐条起进程那一遍的子进程却没有带。
- 经 `regress --full --with-cli` 跑时，`spec_corpus` 进程继承了 regress 的环境变量，所以没有问题。
- 直接跑 `node tools/spec_corpus.ts --cross-check --with-cli` 时，约 2800 个 CLI 子进程每个都要重新编译 TS 源。
- [`T-20261130-regress-speedup`](./T-20261130-regress-speedup.md) 让编排器在复用预检 42 项时直接调 `spec_corpus` 补跑 E16x，正好走到了这条没有缓存的路径。

## 做了什么

- `compiler/tools/spec_corpus.ts` 新增导出函数 `cliEnv(base)`：默认设 `NODE_COMPILE_CACHE`，目录与 `regress.ts` 相同；调用方已设置（含空串，即显式关闭）时用调用方的值。
- `runCli` 改为 `spawn(..., { env: cliEnv(process.env) })`。
- `--self-test` 加 2 条断言：默认会设置；不覆盖调用方的值。

**修法性质：** 根本解决（在脚本里给逐条起的子进程设缓存，任何入口直接跑都生效），不改判定口径。

## 验证

- **先红：** 先加 self-test 断言，`node tools/spec_corpus.ts --self-test` 因 `cliEnv` 未定义而报错退出。
- **后绿：** `--self-test` 20 项全部通过。
- **单进程实测**（`node src/jenny.ts check tests/spec_corpus/E0101/E0101-N1.jn --ai-json` 连跑 10 次取平均）：没有缓存约 773ms，有缓存约 312ms（缓存已预热）。
- **整轮实测：** `node tools/spec_corpus.ts --cross-check --with-cli` 在工作区直接跑，2795 条 × 6 遍差异 0，耗时 555.4 秒（墙钟 556.2 秒），并发 2。
  - 对照：本单之前，编排器 s2-6 那次是 26m7s。那次的机器负载不明。
  - 没有在同一棵树上补跑无缓存的对照。按单进程差值估算，无缓存约慢 10 分钟，这个数是估算，不是实测。
- `compiler` 类型检查 `tsc -p .`：0 错误。

## 没做 / 交接

- E16x 仍是验收阶段最慢的一步（约 9 分钟）。降频方案已登记在 `docs/plan/todo.md` §4，待用户拍板。

## 流程摩擦

无。

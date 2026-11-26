# T-20261126-orch-acceptance-self-commit 验收留出探针

- `repro_hook_tla.sh`：B1 复现脚本（钩子 CLI 入口死锁，退出码 13）。
- 真实 `git commit` 探针 p01～p15 与收单探针 q01～q03 在临时克隆里跑，过程与结果见[验收报告](../2026-11-26_orch_acceptance_self_commit_acceptance.md) §4；规则判定用“去掉循环后的入口”重跑（`entry.mjs` 以 import 方式调用 `hookPreCommit`），用来区分“规则错”与“入口错”。

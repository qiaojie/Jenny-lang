# 任务交接：T-20261213-setup-z3-script（新增 Z3 环境安装脚本）

- **任务 ID**：`T-20261213-setup-z3-script`
- **类型**：用户当面派发手动单（工具辅助脚本）
- **执行方**：`agy-code`

## 1. 来源与用户原话

为下个切片 [`T-20261213-fvm-2-scalar-loop-smt-z3`](./T-20261213-fvm-2-scalar-loop-smt-z3.md) 预装 `z3 >= 4.12.0` 环境，用户原话：“下个任务切片需要安装z3，帮我看看怎么装” → “好的，帮我写个安装脚本” → “好的，提交”。

## 2. 要做什么

1. 对齐 [`tools/setup_tla.sh`](../../tools/setup_tla.sh) 与 [`tools/setup_lean.sh`](../../tools/setup_lean.sh) 风格，新增 [`tools/setup_z3.sh`](../../tools/setup_z3.sh)（默认官方 `z3-5.4.1`，校验 SHA-256，预检 Linux glibc，支持用户级与 `--system` 系统级安装及幂等自检）。
2. 在 [`tools/README.md`](../../tools/README.md) 目录总览登记该脚本，并在本机实测跑通安装与自检。

## 3. 不做什么

- 不把任何 Z3 二进制或压缩包入库；
- 不修改编译器源码、规范卷或现有回归门禁。

## 4. 完成标准

- `bash -n tools/setup_z3.sh` 与 `bash tools/setup_z3.sh --help` 通过；
- 本机实测 `bash tools/setup_z3.sh --system` 安装与自检（`z3 --version >= 4.12.0` + 增量栈 `push`/`pop` + `unsat`/`sat`/`get-model`）通过，二次运行幂等跳过下载；
- `node compiler/tools/docs_audit.ts` 退出码 `0`。

---

## 完成情况汇总

- **状态**：自检通过，已完成本机部署与提交（`9272fcd83`）。
- **交付**：[`tools/setup_z3.sh`](../../tools/setup_z3.sh)、[`tools/README.md`](../../tools/README.md)，任务日志见 [`T-20261213-setup-z3-script.md`](../log/tasks/T-20261213-setup-z3-script.md)。
- **修复性质**：根本解决（固定版本 + SHA-256 校验 + glibc 预检 + 幂等双路径安装与 SMT-LIB2 自检，无临时补丁）。

# 任务日志：T-20261213-setup-z3-script

- **任务 ID**：`T-20261213-setup-z3-script`
- **交接单**：[`T-20261213-setup-z3-script.md`](../../handoff/T-20261213-setup-z3-script.md)
- **执行方**：`agy-code`
- **实现提交**：`9272fcd83`

## 1. 背景与环境核查

- `FVM-2`（[`T-20261213-fvm-2-scalar-loop-smt-z3`](../../handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md)）要求实施与独立验收机预装原生 `z3 >= 4.12.0`；
- 本机（Ubuntu 24.04.5 LTS `x86_64`，`glibc 2.39`）实测 `apt` 源版本仅 `4.8.12`，而 Z3 官方 `5.5.0`/`5.4.2` Linux x64 预编译包要求 `glibc 2.43`；
- 经 GitHub `Z3Prover/z3` Release API 核对，`z3-5.4.1` 提供兼容 `glibc 2.39`（x64）与 `glibc 2.38`（arm64）及 macOS 双架构官方资产，并附官方 SHA-256 digest。

## 2. 交付与性质标注

- [`tools/setup_z3.sh`](../../../tools/setup_z3.sh)（根本解决，无临时补丁）：
  - 默认安装 `z3-5.4.1`，内置四平台 SHA-256 校验表；
  - Linux 下预检 `ldd --version` glibc 版本；
  - 支持 `unzip` / `python3 -m zipfile` 双解压路径与权限修复；
  - 支持默认用户目录安装（`~/.local/share/z3` + `~/.local/bin/z3` + `~/.config/jenny/z3_env.sh`）、`--system` 系统级安装（`/opt/z3` + `/usr/local/bin/z3`）与 `--repo-cache` 软链；
  - 内置版本号 `>= 4.12.0` 与 SMT-LIB2 增量栈（`push`/`pop`、`:random-seed`、`:timeout`、`:rlimit`、`unsat` 正例 + `sat`/`get-model` 反例）自检。
- [`tools/README.md`](../../../tools/README.md)（根本解决）：目录总览补登 `setup_z3.sh`。

## 3. 实测记录

1. `bash -n tools/setup_z3.sh && bash tools/setup_z3.sh --help`：退出码 `0`。
2. `bash tools/setup_z3.sh --system`（首次）：
   - 下载 `z3-5.4.1-x64-glibc-2.39.zip`，SHA-256 实测匹配 `b548bac48ef2452b4e09ea2945cf4b011d5f43fcf39e4799df268ee7e0769d85`；
   - 解压至 `/opt/z3/z3-5.4.1-x64-glibc-2.39`，软链 `/usr/local/bin/z3`；
   - 自检通过：`Z3 version 5.4.1 - 64 bit - build hashcode 145c0c51570a357cc558ce898ce77573ba9d4fbf`，增量栈 `unsat`/`sat`/`get-model` 全过。
3. `bash tools/setup_z3.sh --system`（二次幂等）：检测到已有 `/opt/z3/z3-5.4.1-x64-glibc-2.39/bin/z3`（Z3 5.4.1）跳过下载，自检通过。
4. 用户级路径 `/home/ubuntu/.local/bin/z3 -> /home/ubuntu/.local/share/z3/z3-5.4.1-x64-glibc-2.39/bin/z3` 亦实测版本一致（`5.4.1`）。
5. `node compiler/tools/docs_audit.ts`（0 失效链接，293 文件）与 `node tools/handoff_check.ts docs/handoff/T-20261213-setup-z3-script.md`（发现 0 条）：均退出码 `0`。

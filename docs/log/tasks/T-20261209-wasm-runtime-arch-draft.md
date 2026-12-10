# T-20261209-wasm-runtime-arch-draft：实测 `wasi-sdk 34.0` Wasm 运行时兼容性并起草 Jenny Wasm 托管运行时（`jenny-rt`）架构设计草案 `v0.1`

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** 用户会话交代——调研 Wasm `setjmp`/`longjmp` 兼容边界、实测 `wasi-sdk-34.0` 运行 `runtime/c99/` 全套单测，并落盘类似 Node.js/Deno 形态的 Jenny Wasm 托管运行时架构草案
- **分支和起点：** `develop`，`8e6ed9aa`

## 做了什么

1. **Wasm 工具链与 `runtime/c99/` 全套单测实测（临时 scratch 目录，未修改仓库源码）**：
   - 使用 `C:\SDK\wasi-sdk-34.0-x86_64-windows`（Clang `23.1.0-rc3` + `wasi-libc` + `libsetjmp.a`）与本机 Node `v24.15.0`（`node:wasi` Preview 1），以 `-fwasm-exceptions -mllvm -wasm-enable-sjlj -D_WASI_EMULATED_MMAN -DJENNY_RT_SINGLE_THREADED=1 -lsetjmp`（未链 `-lwasi-emulated-mman`）编译并实跑全部 `runtime/c99/` 套件：
     - `test_rt_core`（`4 passed, 0 failed`，221 KB）、`test_rt_stack`（`3 passed, 0 failed`，181 KB）、`test_rt_arena`（`3 passed, 0 failed`，210 KB）、`test_rt_handle`（`6 passed, 0 failed`，207 KB）；
     - `test_rt_gc` 三档：`MODE=3` cyclic（`10 passed, 0 failed`，294 KB；`--emit-golden` 产出 44 行 `schema_version: 1` NDJSON）、`MODE=2` rc_only Debug（`8 passed, 0 failed`，254 KB）、`MODE=1` rc_only Release（`6 passed, 0 failed`，224 KB）；
     - `test_rt_prune`（`-Oz` 全裁剪空壳，`test_rt_prune: ok`，177 KB）；
     - 追加 `-mllvm -wasm-use-legacy-eh=false` 后反汇编确认发射 Wasm 3.0 标准 `try_table` / `catch_all_ref`，同样在 Node `v24.15.0` 跑通 `test_rt_core`（`4 passed, 0 failed`）。
   - 定位到现行 `runtime/c99/` 面向 `wasm32-wasip1` 的唯一源码小兼容点：[`runtime/c99/rt_stack.c`](../../../runtime/c99/rt_stack.c) L17 非 `_WIN32` 分支无条件 `#include <sys/mman.h>`（32 位实际未用 `mmap`）。
2. **落盘架构设计草案 [`docs/design/tools/wasm_runtime_architecture_design.md`](../../design/tools/wasm_runtime_architecture_design.md)**（提交 `992ee33d`）：
   - 确立原生后端与 `jenny-rt` Wasm 托管运行时双轨互补边界与 A/B/C 取舍；
   - 设计 `jenny.meta.v1` 自定义段 + Effect 物理级能力门控层（`deny-by-default`）+ 嵌入式 Wasm 引擎 + 宿主异步反应器四层架构；
   - 明确 Wasm 3.0 `try_table` EH / 可选 `JENNY_RT_NO_SETJMP` 双档故障策略、线性内存五大存储域落位（不依赖 WasmGC，保持与原生 100% 语义同构）、Effect 到 WASI/Host Import 映射、无栈 `Fiber` 事件循环协同、`Phase W0`～`W3` 四阶段演进与 `WR-Q1`～`WR-Q6` 待裁定议题。

## 提交

- `992ee33d`：`[agy-design] docs(plan): 新增 Jenny Wasm 托管运行时（jenny-rt）架构设计草案 v0.1——含 wasi-sdk 34.0 全套 runtime/c99 单测与 try_table EH 实测基线；docs_audit 0 断链`
- 见 `git log --grep='^Task: T-20261209-wasm-runtime-arch-draft$'`。

## 验证

- `wasi-sdk-34.0` + Node `v24.15.0` `node:wasi` 实测 9 组 `runtime/c99/` Wasm 套件 + `try_table` 新版 EH 套件全部退出码 `0`；
- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）。

## 没做 / 交接

- 按铁律 3，拍板前未修改现行规范、编译器、`rt_stack.c` 或主线排期；待用户对 `WR-Q1`～`WR-Q6` 评审拍板后按 `Phase W0`～`W3` 立项实施。
- 本次未推送远端（按铁律 10 由用户执行推送）。

## 流程摩擦

- 无。

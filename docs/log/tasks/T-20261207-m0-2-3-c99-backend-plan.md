# 任务日志：T-20261207-m0-2-3-c99-backend-plan

> **任务**：在 `P-12 v2.1`（`019fed60`）与 `P-40 v1.1`（`e5a752f3`）均已整案拍板后，起草 **`M0.2.3` 第一版 C99 原生后端与单线程同步运行时（`libjenny_rt v1`）详细开发计划**
> **分支与提交**：`develop`（`v1` 初稿 `92e00418`，`v1.1` 拍板定案与增补 `7633a8c6`）
> **状态**：✅ **已拍板定案（`v1.1`，2026-12-07）**——用户确认 `C99-Q1`～`Q4` 全选推荐方案 `A`，已增补 §5.2 四层联动诊断排障模式与 §5.3 32 位原生程序支持口径（纯规划文档，未修改现行规范卷或编译器代码）

---

## 1. 交付清单与核心设计摘要

| 文件 | 变更性质 | 核心内容 |
| :--- | :--- | :--- |
| [`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) | 新建（`v1`） | 1. 确立三车道零文件冲突并行拓扑：车道 1 前端收口（`Slice C-3/C-4` → `T-20261207-pre-c99-red-majors` → `T-20261207-p40-u32-hash`）、车道 2 纯 C 运行时（`C99-1a` Core+Stack/Arena/Handle → `C99-1b` 双模式 GC + 黄金事件流，只写 `compiler/runtime/c99/` 可立即并行启动）、车道 3 `std` Wave 1A，随后汇合主线推进 `C99-0` → `C99-2a` → `C99-2b` → `C99-3`；<br>2. 提前核出 [`RT-Vol.2`](../../design/specs/runtime/02_error_fault_and_telemetry_rt.md#L94-L100) §3.1 `jn_vtable_hdr_t` 较现行 [`R03` §2.2](../../design/specs/reference/03_traits_and_generics.md#L397-L405) 漏列 `trace_fn`/`detach_fn` 槽位，明确以 `R03 §2.2` 6 槽为准并在 `C99-1a`/`C99-0` 同批对齐；<br>3. 给出 7 个切片详细交付规格、新增回归门禁 **`E48`～`E50`** 与 `E43` 守卫扩至 `src/backend/c99/**`、7 项工程防坑硬规、关联台账收口地图（`D381`/`D386`/`D387`/`D143`/`D343`/`D79`/`D138`）及 4 项集中待裁定项 `C99-Q1`～`Q4`。 |
| [`docs/plan/todo.md`](../../plan/todo.md) | 修改 | 在 §1 并行代码轨新增 `M0.2.3` C99 详细开发计划待拍板项 |
| [`docs/plan/next_full_implementation_plan.md`](../../plan/next_full_implementation_plan.md) | 修改 | 在 §4.2 与 §6.2 挂接本专项开发计划链接并同步前置 `P-40` 切流单说明 |

---

## 2. 实测核查与门禁结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| Windows 主机 C 工具链核验（64/32 位） | `Get-Command clang, gcc` + `clang --target=i686-pc-windows-msvc -std=c11` 编链运行实测 | 64 位 `clang 18.1.8` + `ucrt64 gcc` 就绪；**32 位 `i686-pc-windows-msvc` 实测直接编译、链接并运行真 32 位 `.exe` 退出码 `0`**，`i686-unknown-linux-gnu` `sizeof(void*)==4` 语法核验退出码 `0` |
| 现有降级层与运行时清点 | `Get-ChildItem compiler/src/backend, compiler/runtime` | `backend/lower/` 共 4 文件约 179 KB（已过 `E43`/`E44`），`golden_stream.ts` 13 类封闭事件已冻结 |
| 核心文档链接与体积审计 | `node compiler/tools/docs_audit.ts` | 退出码 `0`（核心文档 240 个文件失效链接 `0` 个） |

*注：计划中列出的 `50/50` 回归目标、双后端 `0` 差异、ASan/UBSan/LSan `0` 报错与 L2 性能/体积基线均为**目标值（待实测）**。*

---

## 3. 下一步

- 计划已拍板定案（`C99-Q1`～`Q4` 全选 `A`），下一步按三车道拓扑起草首批交接单与编排批次：
  1. 车道 1 前置 C：`T-20261207-p40-u32-hash`（单一切片落地 `P-40 v1.1` 并关闭 `D143`）；
  2. 车道 2 并行纯 C 运行时：`T-20261207-c99-1a-rt-core` 与 `T-20261207-c99-1b-rt-gc`（本地 `develop` 提交未推送远端）。

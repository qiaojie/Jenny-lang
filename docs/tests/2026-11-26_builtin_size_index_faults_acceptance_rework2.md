# T-20261126-builtin-size-index-faults 定点复核报告（`D283`）

- **验收方：** `claude-acceptance`（手动单，2026-11-26）
- **验收对象：** 分支 `T-20261126-builtin-size-index-faults` @ `667d3643`（修复提交 `67621d2e` + 日志 `667d3643`），基线 `develop` @ `59a0b130`
- **前序报告：** [首轮](./2026-11-26_builtin_size_index_faults_acceptance.md)（退回）→ [返工复核](./2026-11-26_builtin_size_index_faults_acceptance_rework.md)（已验收，新登 `D283`）→ 本报告（用户 2026-11-26 定合入前修 `D283`）
- **结论：** **已验收**（PASS_WITH_NOTES；fuzz 新种子撞出 1 例**基线既有**健全性缺陷，已登记 `D287`，与本单无关）

## 1. 门禁实测（导出副本 `git archive 667d3643`）

| 项 | 实测 |
| :-- | :-- |
| `regress.ts --full` | **41 / 41 通过** + E16x 差异 0（135.1 秒）；E18 96 passed（+1 `D283` 守卫）、E19 `tsc` 0 错、E26 `builtin-check` 一致、E23 / E24 健全性缺陷 0/0 |
| `regress.ts --catalog` | 309 / 309 一致 |
| `preflight.ts --task … --base develop` | 1～7 项全部通过（第 8 项 `patch_census` 跳过：本轮未动 `verify/`） |
| `impact_scan` | 新增拒绝 1（同前，预测内历史探针），新增接受 0，其他 0 |
| 新种子 fuzz `--n 3000 --seed 20280030` | **健全性缺陷 1（内存）/ 0（类型）**；基线 `59a0b130` 同种子同样 1（内存）/ 0 → 基线既有，见 §4 |

## 2. `D283` 修法核对

- **唯一定义处：** 新叶子模块 `compiler/src/core/builtin_precond_hosts.ts`（零导入），包含规范宿主名常量 `BUILTIN_PRECOND_HOST`、闭集 `BUILTIN_PRECOND_HOSTS`、next/10 宿主列写法映射 `NEXT10_HOST_TO_PRECOND_HOST`（13 类）。`builtin_sync.ts` 生成键时只查这张表（`normalizePrecondHost` 已删），`jrt.ts` `builtinHostOf` 只返回这组常量。`runtime/` 导入 `src/core/` 与既有 `arena_access.ts` 同一层，未导入 `verify/`。
- **失败关闭：**
  - 生成侧：带 `requires` 的宿主不在映射里，`builtin-sync` 报错。
  - 运行期：规则需要 `self.len()` 而宿主给不出对齐长度（`String / str / literal` 待 `D170`，以及 `BumpArena`、单对象 arena 引用）时，抛内部错误，不按码点或 0 静默检查，故障路径仍释放 `own` 实参。
- **守卫测试**（`jrt_tests.ts` “D283 守卫”）：
  - 表键宿主都在闭集内。
  - 13 类宿主各取一个运行期样例值，`builtinHostOf` 结果与映射一一相等，实测集合等于闭集。
  - 生成侧和运行期侧的失败关闭各有断言。
- **修法性质：** **根本**。宿主名只在一处定义，两侧共用，失配会让测试变红。

## 3. 撤回变异与程序侧实测

| 刀 | 内容 | 结果 |
| :-: | :-- | :-- |
| M8（复做） | `scalars.jni` 给 `[N]T.get_opt` 加 `requires` → `builtin-sync` → 跑 R02 | ✅ 零改 `jrt.ts` 自动报 `INDEX_OUT_OF_BOUNDS`（上一轮静默返回 `null`） |
| M9 | `string.jni` 给 `String.slice` 加 `requires` → 跑 R03 | ✅ 抛“`jrt 内部错误：… 宿主 String 尚未提供对齐的运行期长度（… D170 …）`”，失败关闭 |
| M10 | 映射表 `"[N]T"` 改指 `Slice` | ✅ `jrt_tests` 变红：“宿主 [N]T：映射得 Slice，但 builtinHostOf(样例值) 得 Array” |
| M11 | `builtinHostOf` 不区分 `literal`，一律判 `String` | ✅ `jrt_tests` 变红：“宿主 literal：映射得 literal，但 builtinHostOf(样例值) 得 String” |

留出探针 H01～H06 原样重跑，与上一轮逐格一致。

## 4. 范围外新发现：`D287`（🔴 Major，健全性，基线既有）

- **fuzz 种子 `20280030` 最小化结果：** `val cb: heap fn() -> void ! PropErr = new heap fn[copy k]() ... ; drop cb; cb()?`，`check` 零诊断，运行期 `[READ_MOVED] 槽 cb 已移交`。
- **手写复现件：** 普通调用 `drop cb; return cb()` 同样零诊断、同样 `READ_MOVED`。
- **基线对照：** 基线 `59a0b130` 同种子同样报 1 例内存缺陷，复现件同样零诊断。本单只改 `jrt` 前置条件入口与内建表生成器，不碰所有权检查，根因独立。按验收 SOP §5 第 4 条登记台账、不中断本单，不计入本单 `soundness_defects`。
- 这是“释放后调用闭包”的漏报，属健全性 Major，建议尽快排期（可并入下一张所有权检查单）。

## 台账收尾（本轮已追加）

- `D283`：总览改“已验收”，轨迹追加“已验收（根本，报告 本文件）”。
- 新登记 `D287`（🔴 Major，开放）。
- 前两轮登记的 `D282` 仍开放。`D278`、`D279`、`T14`、`G-37` 上一轮已验收。

## 需留意事项（告知）

- **`D287` 是健全性缺陷**（基线既有），请排期。
- 台账号码跳到 `D287`：中间 `D284`～`D286` 已被其他并行工作通过发号器领走，不是空号。
- 合并：本单与 `P-26` 都改 next/08，后合入的一方手工解冲突并重跑 `diag-sync`。合入 `develop` 前按门禁分档在预演合并副本上跑一次 `regress --full --with-cli`。

## 流程摩擦

无。

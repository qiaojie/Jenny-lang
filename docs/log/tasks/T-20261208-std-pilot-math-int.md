# T-20261208-std-pilot-math-int：Orch-Std-4 试水第 2 单——`std.math.int` 蓝图与隐藏验收测试设计

- **Agent：** agy-design（`DESIGNING` 阶段）
- **状态：** 🔎 蓝图设计自检通过，待 `IMPLEMENTING` 盲写编码与后续独立验收
- **来源：** [交接单](../../handoff/T-20261208-std-pilot-math-int.md)、[标准库接口规划清单 §3.3](../../plan/2026-12-01_std_modules_and_interfaces_plan.md)
- **分支和起点：** `orch/T-20261208-std-pilot-math-int`，`a154c049`（对照基准 `origin/develop` @ `ddfd9151`）

## 做了什么

按 `std_factory` `DESIGNING` 阶段写范围规则与交接单规格，新建纯计算模块蓝图 [`library/std/math/int.jni`](../../../library/std/math/int.jni)（540 行，UTF-8 无 BOM，LF 换行；未创建或修改任何 `.jn` 文件，未触碰存量 `library/std/math/mod.{jni,jn}`、`library/std/mod.jni`、`library/std/Tapestry.toml` 与 `library/std/CHECKLIST.md`）：

1. **`jenny_decl` 契约声明段**（19 个公开函数，`module std.math.int`，零能力域 $\varepsilon = \emptyset$，9 条 `requires` 前置契约 + 15 条 `ensures` 后置契约）：
   - **基础与安全绝对值（5 个）**：`abs_i64`（`requires x > i64.MIN`、`ensures result >= 0`）、`checked_abs_i64`（`i64.MIN` 返回 `null`）、`min_i64`、`max_i64`、`clamp_i64`（`requires lo <= hi`、`ensures result >= lo && result <= hi`）；
   - **欧几里得除余（4 个）**：`div_euclid_i64`、`rem_euclid_i64`（`ensures result >= 0 && result.as<u64>() < b.unsigned_abs()`）、`div_euclid_isize`、`rem_euclid_isize`（`ensures result >= 0 && result.as<usize>() < b.unsigned_abs()`），均附 `requires b != 0`；
   - **数论与无溢出下整中点（5 个）**：`gcd_u64`、`gcd_i64`（基于 `unsigned_abs()` 安全支持 `i64.MIN`）、`lcm_u64`（含零返回 `0`，先除后乘并受检返回 `u64?`）、`midpoint_i64`、`midpoint_isize`（无溢出向下取整中点 $\lfloor (a + b) / 2 \rfloor$）；
   - **整数受检幂与底 2 对数（3 个）**：`checked_pow_i64`、`checked_pow_u64`（`requires exp >= 0`）、`ilog2_u64`（`requires n > 0`、`ensures 0 <= result && result < 64`）；
   - **2 的幂次（2 个）**：`is_power_of_two`、`next_power_of_two`（兼容 32/64 位 `isize.BITS`）。
   - Markdown 规范正文逐项明确全部数学定义与暗礁边界（`i64.MIN` 二补数不对称、`rem_euclid(MIN, -1) == 0`、`b == MIN` 零假溢出、`midpoint` 向下取整交换律、快速幂尾轮不误判溢出与 `isize.BITS` 可移植上限），不含语法卡绕路提示以保留 2×2 消融自然梯度。
2. **`jenny_test` 隐藏验收测试段**（4 个辅助断言函数 + 12 条单行断言 + 7 个多行 `test` 块）：
   - 覆盖 `abs_i64` / `checked_abs_i64(i64.MIN) == null` / `min_i64` / `max_i64` / `clamp_i64`（含单点退化区间与极值）；
   - 覆盖 `div_euclid_*` / `rem_euclid_*` 四象限显式例与双重网格循环恒等式（`a == q * b + r`）、`rem_euclid_*(MIN, -1) == 0`、`b == MIN` 且 `a < 0`（含 `(-7, MIN)`、`(-1, MIN)`、`(MIN + 1, MIN)`）、`(MIN, 3)` / `(MIN, -3)` / `(MIN, MAX)` 等二补数边界；
   - 覆盖 `gcd_u64`、`gcd_i64(i64.MIN, ...)`、`lcm_u64` 含零返 `0`、先除后乘命中 `u64.MAX`（`u64.MAX / 3` 与 `u64.MAX / 5`、`4294967295` 与 `4294967297`）及溢出返 `null`；
   - 覆盖 `midpoint_i64` / `midpoint_isize` 奇偶差、负数对、交换律、极值对及双层小网格 $2m \le a + b \le 2m + 1$ 校验；
   - 覆盖 `checked_pow_i64(-2, 63) == i64.MIN`、`(-2097152, 3) == i64.MIN`、`(2, 63) == null`、大指数 `0`/`1`/`-1`/`2` 配 `isize.MAX`、`checked_pow_u64(3, 40)` 合法而 `(3, 41) == null`，以及 `ilog2_u64` 全 64 位幂次及邻域遍历；
   - 覆盖 `is_power_of_two` 与 `next_power_of_two` 在 `isize.MIN` / 负数 / `0` / 全合法幂次邻域及 32/64 位可移植最大有符号 2 的幂 `(1).as<isize>() << (isize.BITS - 2)` 与 `+ 1 -> null` 边界。

## 提交

- `26705b3a`：`[agy-design] feat(std): 设计 std.math.int 蓝图（19 个整数算术/欧几里得除余/数论/2 的幂次原语 + 隐藏验收测试）——jenny check --gc-policy=forbid 0 错误 0 警告`
- 本任务日志提交（紧随其后落盘）

## 验证

在提交态 `26705b3a` 实测：

- `node compiler/src/jenny.ts check library/std/math/int.jni --gc-policy=forbid --ai-json`：退出码 `0`，`fenceDiagnostics: []`，`diagnosticCount: 0`，`errorCount: 0`，`warningCount: 0`（`jenny_decl` 19 项顶层声明、`jenny_test` 23 项顶层条目）；
- FC-1 / FC-2 校验（`tools/orchestrator/context_packer.ts` `validateBlueprintFile` + `stripJennyTestPreserveLines`）：`{"ok":true,"declSegments":1,"testSegments":1}`，剥离 `jenny_test` 后总行数严格保持 `541 -> 541`（`hasTestFence: false`）；
- 确认 `library/std/math/int.jn` 不存在（`test ! -e library/std/math/int.jn` 通过）；
- `node compiler/tools/docs_audit.ts`：退出码 `0`，失效链接 `0` 个（253 个文件）。

## 没做 / 交接

- 按阶段分工与交接单“不做什么”条款，未创建 `library/std/math/int.jn`，未修改 `library/std/math/mod.{jni,jn}`、`library/std/mod.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md` 或交接单；
- 下一步交由编排器执行蓝图出口门禁、原位脱敏 `jenny_test` 后进入 `IMPLEMENTING` 阶段，由主编码器与 3 路影子编码器盲写 `library/std/math/int.jn`。

## 需留意事项（告知）

- 无。

## 流程摩擦

- 无。

## 打包编码实测记录

- **主编码器**：`primary-claude-haiku-low`（`claude` / `haiku-low`）
- **编译自愈轮次**：0；**揭盲自愈轮次**：0
- **编码器指标汇总**：primary-claude-haiku-low(primary): Static@1=❌, Func@1=❌, Heal=1c/1b, SHR=0；claude-haiku-card(shadow): Static@1=✅, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-full(shadow): Static@1=✅, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-card(shadow): Static@1=❌, Func@1=❌, Heal=2c/0b, SHR=0
- **产物路径**：`library/std/math/int.jn`（SHA-256 `cc6772f709a01bb2`）

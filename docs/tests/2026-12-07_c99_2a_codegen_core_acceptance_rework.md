# C99-2a 核心同步代码生成器 —— 返工复核报告（第 1 轮返工）

- **任务**：`T-20261207-c99-2a-codegen-core`（批次 `B-20261207-c99-2a-codegen-core`）
- **验收线**：`claude-acceptance`，2026-12-07
- **复核对象**：`92d2c3f5`（返工代码提交 `041c5a6c`；相对 merge-base `caaf8126` 改动 61 个文件）
- **首轮报告**：[`2026-12-07_c99_2a_codegen_core_acceptance.md`](./2026-12-07_c99_2a_codegen_core_acceptance.md)（F1–F12）
- **留出探针**：沿用 [`2026-12-07_c99_2a_codegen_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_c99_2a_codegen_core_acceptance_probes/README.md)，复核轮新增 `local/h13`–`h18`
- **结论**：**不通过（待用户裁定）**。首轮 F1–F12 全部修复且有效，但复核轮新发现 1 个本单代码引入的类型健全性缺陷（R1：`bool?`）。按规则，复核轮仍有本单健全性缺陷必须红线交用户裁定

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 49 / 49（复用 PREFLIGHT `041c5a6c`；E16x `--full` 实跑：3193 × 5 + CLI 16，差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `78 / 29 / 5 / 243（+1）/ 121 / 47 / 12`（与首轮相同，没有新增补丁标记） |
| `impact_scan` | 可比文件 8512 个，预测外变化 **0** |
| 新种子 fuzz | `423328003`、`423328004`（`--gc-fault`）：健全性缺陷 0 / 0，审计缺陷 0，R5b 0 |

验收线复跑：`core_tests.ts` **12 / 12（11167ms）**。

---

## 2. 首轮 F1–F12 复核（原探针逐函数与 jrt 对拍）

| 首轮项 | 复核实测 | 结论 |
| :-: | :--- | :--- |
| F1 最小值字面量误报故障 | `h11` 4/4 一致（64 位、32 位、`--release` 三档）；`h13` `-(127)` / `-(-127)` 正确，`-(-128)` 两侧都报 `INTEGER_OVERFLOW` | ✅ 已修 |
| F2 栈闭包 `own` 捕获泄漏 | `h03`/`h04` 三例值正确且 `live_allocs=0`；`h13` 新增循环内、`continue`、提前 return、闭包体内故障拆栈、捕获 `Vec<String>` 四例：值手算正确，`--all` 汇总 `live_allocs=0`（jrt 对这种写法报 unrunnable，没有预言机） | ✅ 已修 |
| F3 用户关联函数 | `h04` `Cnt.new()` / `Cnt.with()`、`h03` `Acc.new()`、`h13` 泛型 `W.make(...)` 与 trait 静态函数 `T.mk()` 全部一致 | ✅ 已修 |
| F4 泛型 impl / 常量泛型 | `h05`、`h06` 全部一致；`h13` 不相交特化 `impl W<i64>` / `impl W<String>`、`h18` 方法级泛型两次实例化与关联常量全部一致 | ✅ 已修 |
| F5 `Ordering` 模式 | `h02` `p_str_cmp`、`h13` 三分支穷尽 `match` 一致 | ✅ 已修 |
| F6 `__slen` 重名 | `h02` `p_str_range_idx`、`h13` 循环内两次区间下标一致 | ✅ 已修 |
| F7 `i64?` 包装 | `h02` `p_hash_nullable`、`h03` `p_match_tuple_nested`、`h13` `(String?, bool?, char?)` 混合元组数组与可空哈希一致 | ✅ 已修（但另见 R1） |
| F8 `Vec<heap fn>` | `h03` `p_heap_fn_vec` 一致且零泄漏 | ✅ 已修 |
| F9 未捕获 `LowerUnsupportedError` | `h03` `p_dyn_vec`、`h06` 三例全部跑通；CLI 三个入口都已捕获 | ✅ 已修 |
| F10 浮点 `to_string` | `h09`、`h12` 一致；新增 `h14` 100 个位模式（种子 20261207 随机 70 个 + 次正规、最大值、`0x1p-1074`、NaN、±inf、-0、`1e21` 边界、`1e-6` 边界、20 个 f32）：64 位和 32 位都 **100/100 逐字一致**（比较 `hash` 与长度） | ✅ 已修 |
| F11 `--all` 中止 | `h13` `--all`：16 项逐项隔离，2 项故障，打印 `SUMMARY pass=14 fail=2 total=16`，`live_allocs=0`，退出码 1 | ✅ 已修 |
| F12 `MIN/-1` 漏锁 | 复刻首轮 MB 刀后 core_tests 变红（`FAIL C01`） | ✅ 已修 |

`h01`、`h02`、`h03`、`h05`、`h06`、`h09`、`h11`、`h12`、`h13`、`h18` 共 10 个探针在 `--release`（clang -O2）下复跑，除 jrt 不支持的 `own` 捕获外全部一致；`h01`、`h11` 在 `--target-bits=32` 下一致；蓝图配对 `blueprint/calc` 9 项两后端一致。

---

## 3. 复核轮新发现

### R1 🔴 `bool?` 空值在 C 里是未定义行为，clang -O2 下静默算错（类型健全性）

- **现象**：
  - `--sanitize=undefined` 下，所有用到 `bool?` 空值的程序都报 `runtime error: load of value 2, which is not a valid value for type 'bool'`（`h15` 4/4、`h16`、`h17`、`h13 p_nullable_mix`）。
  - `--release` 用 clang（默认编译器）时，结果与 jrt 不一致：`val a: bool? = null; if a is some(x)` 判为真（`h15 p_boolopt_local` 得 11，应为 10）；`(1, null)` 元组里的 `bool?` 被当成 `some`（`p_boolopt_tuple` 得 5，应为 7）；`Vec<bool?>` 遍历判空出错（得 22，应为 12）；`bool?` 空值的哈希值错误（得 2872998923，应为 4294967295）；结构体 `bool?` 字段判 null 失败（`h17 p_struct_niche_fields` 得 101，应为 111）；`take()` 之后判 null 失败（`p_boolopt_take` 得 10，应为 11）。
  - gcc -O2 与 debug 档（-O0）碰巧算对；`char?`（哨兵 `0x110000`，存在 `uint32_t` 里）、`enum?`（标签哨兵）在 -O2 和 UBSan 下都正常。
- **根因**：C99-0 冻结的物理布局规定 `bool?` 占 1 字节、空值取 `0x02`（P-01 v2.2 §2，`sema/type_id.ts:311` 的 `niche: "bool_2"`），这本身没有问题。问题出在本单代码生成器沿用了 C 类型 `bool`，再用 `__jn_bool_null()`（`emit_decl.ts`，`memcpy` 把 2 写进一个 `bool` 对象）构造空值。C11 规定 `_Bool` 对象里只能是 0 或 1，读出 2 属于未定义行为，clang 会据此把“是否为空”的判断优化掉。这违反交接单 §2.4“C99/C11 零 UB 硬规”。
- **是否本单引入**：是。首轮验收对象 `92b7df22` 的 `emit_decl.ts` 里已有同一个 `__jn_bool_null`，基线 merge-base 没有 C99 后端。首轮探针 `h03 p_nullable_chain` 只覆盖了 `String?`，没有在 UBSan / -O2 下测 `bool?`，所以首轮漏报。这次属于新发现，与 F1–F12 的根因都不同，不是同类问题复发。
- **修复方向（建议，供裁定后实施）**：`bool?` 的存储用 `uint8_t`（0 / 1 / 2），解包时转成 `bool`，包装时从 `bool` 写入 0 或 1。物理布局（1B、哨兵 2）保持不变，只改 C 侧的承载类型（`lower/layout.ts` 中 `bool?` 的 `cTypeName`，或代码生成器对 `bool_2` 空位的读写模板）。另外 core_tests 要补 `bool?` 在 `--release` 与 UBSan 下的回归锁。

**健全性计数**：R1 计 `soundness_defects = 1`（本单引入，类型健全性：空值被当作 `true` 读出）。

---

## 4. 撤回变异（`/tmp/acc_c99/mut` 导出副本，测完已删除）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| MR1 | F2：栈闭包环境析构函数 `__jn_sclenv_drop_<id>` 里不再释放任何捕获字段 | ✅ 变红：`FAIL C12_rework_f1_to_f12_parity_and_cli_isolation`（11/12） |
| MR2 | F1：负整数字面量常量折叠分支整体禁用 | ✅ 变红：`FAIL C01_scalars_arith_overflow_float_char_cast`（11/12） |
| MR3 | F10：浮点 `NaN` 拼写改为 `nan` | ✅ 变红：`FAIL C12`（11/12） |
| MB（首轮复刻） | 有符号 `div` 的 `MIN/-1` 检查改为空操作 | ✅ 变红：`FAIL C01`（11/12），首轮漏锁已补上 |

---

## 5. 修法性质独立判定

| 修复项 | 判定 | 说明 |
| :--- | :--- | :--- |
| F1 负字面量折叠 | **根本** | 在一元负号发射处统一折叠（括号包裹的不折叠，仍走带检查的取负，与 jrt 一致）；常量输出用 `INT*_MIN` 宏 |
| F2 闭包捕获托管进清理帧 | **根本** | 复用既有 `jn_cleanup_frame_t` 机制（新增 `customDropFn`），正常出口、早退、故障拆栈共用同一条路径 |
| F3 / F4 `mono.ts` 结构合一 | **根本** | `unifyTypePattern` / `bindImplTypeParams` / `pickMatchingImpl` 统一了 5 处 impl 绑定；E44 / E49 旧断言没有改 |
| F5–F9 | **根本** | 各自在唯一发射点修复；F8 对 `heap fn` / `heap dyn` 的 `Clone` 改为显式失败关闭 |
| F10 浮点格式化 | **根本** | C 侧实现最短往返，`h14` 100/100 对拍通过 |
| F11 / F12 | **根本** | `--all` 复用测试驱动的单层 trap；算术检查收口到 `emit_decl.ts` 单一真值源 |
| 残留提醒 | — | `tryFindMonoMethod` 在候选唯一或找不到精确匹配时仍回落到 `cands[0]`，属于启发式选择；本轮探针没有触发错配，建议后续收紧 |

实施方自报“全部根本、零临时补丁”，与验收判定一致；patch_census 没有增长。

---

## 6. 实测数字核对

实施日志返工节的数字（core_tests 12/12、E49 9/9、`h01..h12` 对拍）与验收线复跑一致。

---

## 需留意事项（告知）

1. **R1（`bool?` 未定义行为）是本单健全性缺陷，复核轮触发红线，交用户裁定**（详见 §3）。
2. 多模块调用（`dep.sum(...)`、两模块同名私有函数）仍以内部错误码失败关闭（`MONO_FN_NOT_FOUND`），按计划属 C99-2b 范围，与首轮告知相同。
3. 栈闭包 `own` 捕获仍然没有 jrt 预言机（jrt 报 unrunnable）。C99 侧的正确性靠手算值加 `live_allocs` 审计，C99-3 做差分时需要知情。
4. 首轮探针脚本 `harness/diff.sh` 写死了 `/tmp` 路径，复核轮已改为按脚本所在目录定位（只改了探针目录）。

## 流程摩擦

无（首轮已报的“缺 C99 对 jrt 逐函数差分工具”这一摩擦，本轮不重复上报）。

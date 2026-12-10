# `Orch-Std-4` 标准库试水批问题复盘、编译器缺陷拆解与“原型态 → 正式版”差距评估报告

- **日期**：2026-12-08
- **关联批次 / 任务**：[`B-20261208-orch-std-4-pilot`](../orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md)（[`T-20261208-std-pilot-cmp`](../handoff/T-20261208-std-pilot-cmp.md)、[`T-20261208-std-pilot-math-int`](../handoff/T-20261208-std-pilot-math-int.md)）
- **核查基线**：`develop` @ `9ae96ed6`（含两份独立验收报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](./2026-12-08_std_pilot_cmp_acceptance.md)、[`2026-12-08_std_pilot_math_int_acceptance.md`](./2026-12-08_std_pilot_math_int_acceptance.md)、语料导出金集 [`batch_ai_metrics.md`](../../benchmarks/corpus/B-20261208-orch-std-4-pilot/batch_ai_metrics.md)，以及本次针对 `verify` × `jrt` × `C99 (64-bit / 32-bit)` 的补充交叉实测）
- **起草 Agent**：`agy-design`
- **核心结论**：
  1. **生产线验证结论**：`std_factory` 三角色异构编排流水线（蓝图设计 → 原位脱敏打包盲写 + 2×2 影子消融 → 轻量门禁 → 独立验收 + 语料导出）端到端闭环成立，且高灵敏度逼出了多处隐藏基线缺陷。
  2. **质量与成熟度结论**：试水同时暴露了**编译器跨模块泛型/关联投影/双后端一致性短板**（`D415`、`D416`、`D417`、`D418`、`D421` + `G-60`），并揭示出当前 `library/std/` 整体仍停留在**原型阶段（Prototype / Stub 混杂态）**，在宿主真实能力、API 泛型化与正交性、指令级性能复杂度、跨模块核心协议、C99/32 位双后端验证以及 `--unchecked` 安全边界六个维度上均未达到**正式生产版标准库（Production-grade `std`）**准出标准。
  3. **推进建议**：**暂缓按原型口径盲目铺开 `Wave 1A`（31 个批量单元）**；先完成一轮编译器前置清障与 `std_test` 双后端门禁升级，确立《`library/std` 正式版工程准出规范》并将 `std.cmp` + `std.math` 打磨为正式版样板间，再启动规模化量产，避免批量沉淀需推倒重来的过渡 API 与次优训练语料。

---

## 1. Pilot 试水批问题总账：已闭环项 vs 待根治/待评估项

### 1.1 试水期间已当场修正闭环的问题（4 项 ✅）

| 序号 | 问题归属 | 具体现象 | 修复提交与当前状态 |
| :-: | :--- | :--- | :--- |
| 1 | `compiler/runtime/jrt.ts` | 整数标量关联常量 `.BITS` 在 `scalars.jni` 声明为 `u32`，`jrt` 运行期却按 `i64` 返回，导致 `std.math.int` 位宽运算类型失配 | `c6348346` 根本修复并补 `exec_tests` 回归 ✅ |
| 2 | `compiler/src/backend/js/gen.ts` | `.jni` `jenny_test` 单行断言 `expr => null` 误将 `Result.err` 分支混同判错，导致 `checked_abs_i64(i64.MIN) => null` 等单行断言假失败 | `c6348346` 根本修复 ✅ |
| 3 | `.agents/skills/jenny-coding/`（[`AF2`](../ledger/ai_friction.md#af2)） | `SKILL.md` §3.4 L140 残留过时的“`jrt` 缺零参数泛型关联函数实例化字典”警告且缺 `T.default()` 正例，误导 `haiku-low` 首轮诚实中止上报 `SPEC_FRICTION` | `52e5d948` 已清理过时警告并补正例（待验收线关闭台账）✅ |
| 4 | `tools/orchestrator/std_telemetry.ts` | `BLOCKED_HUMAN` 合入基线编译器修复后续跑时，将旧 epoch（被编译器 bug 污染）与新 epoch 混算 `Pass@1`/`Heal` 并可能引入假 DPO 负样本 | `52e5d948` + `9ae96ed6` 收紧至最新有效 epoch，14/14 集成测试通过 ✅ |

### 1.2 仍待根治或架构裁定的问题全景分级表

| 维度 | 编号 / 条目 | 严重度 | 当前状态 | 对正式版 `std` 的阻塞性质 |
| :--- | :--- | :-: | :-: | :--- |
| **编译器缺陷** | [`D415`](../ledger/compiler.md#d415)：多段模块限定路径泛型调用 `std.cmp.min(...)` 在 `jrt` 报 `unrunnable` | 🔴 高优 | 开放 | **直接破坏外部用户全路径调用标准库泛型函数** |
| **编译器缺陷** | [`D418`](../ledger/compiler.md#d418)：`jrt` 完全不执行结构体 `invariant` 运行期断言（与 C99 分叉） | 🔴 高优 | 开放 | **架空 `std_test` 对容器/值类型结构体不变式的验证能力** |
| **编译器 + 规范** | [`D421`](../ledger/compiler.md#d421)（**本次实测确认 `jrt` 与 `C99` 双端皆败**）+ [`G-60`](../ledger/spec_gap_ledger.md#g-60) | 🟠 中高优 | 开放 / 待裁定 | **阻断跨符号/跨宽度数值泛型，迫使 `std.math.int` 退化为 C 式类型后缀重复代码** |
| **编译器缺陷** | [`D416`](../ledger/compiler.md#d416)（附 `jrt` `jenny run` 混跑被导入模块蓝图测试分叉） | 🟠 中优 | 开放 | 阻塞 `.jni` 含辅助 `struct` 时的模块限定路径测试 |
| **编译器缺陷** | C99 表达式多段 `&&` 链 `is` 模式绑定丢失作用域（撞 [`holdout_math_int.jni:285`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni)） | 🟠 中优 | 已排入 [`C99-P1b`](../handoff/T-20261208-c99-p1b-codegen.md) | 阻断含复合 `is some(v) && ...` 断言的蓝图/探针在 C99 原生后端编译 |
| **编译器缺陷** | [`D417`](../ledger/compiler.md#d417)：泛型类型别名作路径头调关联函数 `Rev.default()` 报 `E0348` | 🟡 低优 | 开放 | 限制标准库泛型别名重导出后的静态方法调用体验 |
| **标准库架构** | 6 道“原型态 → 正式版”结构性差距（宿主空桩 `BG7`、C 式后缀 API、$O(\log n)$ 教学循环、三大协议缺位、单后端测试、`--unchecked` 边界未立规） | 🔴 架构级 | 待定标重构 | **决定 `library/std/` 是停留在玩具验证集还是成为生产级底座** |

---

## 2. 编译器与语言表达力缺陷深度拆解（`verify` × `jrt` × `C99` 三端实测矩阵）

为摸清上述缺陷的真实爆炸半径，本次在 `develop` @ `9ae96ed6` 上对全部相关缺陷补做了 **`jenny check`（前端）× `jrt`（JS 参考机）× `--backend=c99`（原生后端）** 三端对拍实测：

| 探针 / 缺陷项 | `jenny check` | `jrt`（默认后端） | `--backend=c99` | 真实根因归属（纠偏与精确化） |
| :--- | :-: | :-: | :-: | :--- |
| **`D415`**：`import std.cmp` 后调 `std.cmp.min(10, 20)` | ✅ 0 诊断 | ❌ `unrunnable: 泛型函数 min 缺检查器实例化注解` | ✅ **通过** | **纯 `jrt` 侧 / 多段 `FieldExpr` 实例化读取遗漏**：单态化器 `mono.ts` 已能解析多段路径，唯独 `gen.ts` `genericFnLead` 与多段 `FieldExpr` 的 `e.inst.call` 挂接不对称（此前 `std.mem.swap` 仅靠 `gen.ts:5881` 硬编码放行掩盖） |
| **`D416`**：`.jni` `jenny_decl` `import std.cmp` + `jenny_test` 含 `struct S` + `cmp.Reverse` | ✅ 0 诊断 | ❌ `unrunnable: 未知的记录变体 cmp.Reverse`（且混跑 `std/cmp` 12 条测试） | ✅ **通过（仅跑本模块 1 条测试）** | **纯 `backend/js/gen.ts` 作用域与测试收集偏差**：① `.jni` 双段合并进 `gen.ts` 时 `jenny_test` 顶层类型声明冲掉了 `jenny_decl` 导入表；② `jrt` 入口未像 `std_test` / `C99` 那样按入口文件过滤被导入包的 `BlueprintTestBlock` |
| **`D417`**：`pub type Rev<T> = Reverse<T>` 后调 `val d: Rev<i64> = Rev.default()` | ❌ `E0348` | —（前端拦截） | —（前端拦截） | **前端 `verify/decl_check/` 能力缺口**：关联调用路径头 `Alias.assoc()` 未先展开泛型类型别名再与期望类型合一 |
| **`D418`**：结构体 `invariant` 违例运行期触发 | ✅ 0 诊断 | ❌ **静默误判 `pass`（零织入）** | ✅ 精准报 `CONTRACT_VIOLATION` | **`backend/js/` 严重漏织**：`backend/js/` 全目录未处理 `InvariantClause`/`InvariantBlock`；导致只跑 `jrt` 的 `std_test` 对任何数据结构 `invariant` 零校验 |
| **`D421`**：原语标量实现关联类型 `impl HasUnsigned for i64 { type Unsigned = u64 }` 后在泛型体内将 `T.Unsigned` 传给 `<U: UnsignedInt>` | ✅ 0 诊断 | ❌ `unrunnable: 字典名 Unsigned 不在候选 [u16, u32, u64, u8] 中` | ❌ **`[ASSOC_PROJ_UNRESOLVED] 单态化实参残留未归约关联类型投影 i64.Unsigned`** | **双后端 + 中立层共同缺陷（新发现纠偏）**：台账原仅归因于 `backend/js/gen.ts`；实测 C99 单态化同样失败关闭——中立层/单态化的关联类型归约器只覆盖了名义 `TypeName` 宿主上的 `impl`，**漏掉了原语标量宿主（`TypeInt` 等）上的 `impl Trait for i64` 投影归约**！修 `D421` 必须中立层、`jrt`、`C99` 三处同修 |
| **留出探针 C99 兼容性**：[`holdout_math_int.jni:285`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) `assert(p1 is some(v1) && p2 is some(v2) && ...)` | ✅ 0 诊断 | ✅ 5/5 通过 | ❌ `[UNRESOLVED_IDENT] 未解析标识符 v1` | **`backend/c99/emit_expr.ts` `&&` 链作用域缺口**：已纳入在途单 [`C99-P1b`](../handoff/T-20261208-c99-p1b-codegen.md) §3.6 #3（`flattenAndConjuncts` 延续绑定作用域） |

### 2.1 对 `G-60` + `D421`（数值泛型表达力瓶颈）的专项评估

在 Pilot 第 2 单 `std.math.int` 中，之所以不得不写出 `div_euclid_i64` / `div_euclid_isize`、`midpoint_i64` / `midpoint_isize`、`gcd_i64` / `gcd_u64` 等带类型后缀的单态函数，根源在于两层叠加限制：
1. **同型运算其实已经可以泛型化，只是当前接口清单没用**：像 `div_euclid<T: SignedInt>(a: T, b: T) -> T`、`midpoint<T: Int>(a: T, b: T) -> T`、`is_power_of_two<T: Int>(n: T) -> bool`，输入输出同为 `T`，现行类型集规则下无需新语法即可覆盖全部有符号/无符号整数；
2. **跨符号/跨宽度运算被 `G-60` + `D421` 卡住**：例如 `gcd_signed<T: SignedInt>(a: T, b: T) -> ???` 内部调 `a.unsigned_abs()` 时，`i8` 返 `u8`、`i64` 返 `u64`，因 `SignedInt` 无 `Self.Unsigned` 投影直接报 `E0345`；若用标准库 Trait `SignedIntExt { type Unsigned: UnsignedInt }` 桥接，又一头撞上双端皆败的 **`D421`**。
3. **结论**：先把 **`D421`**（含中立层原语标量宿主关联投影归约 + `jrt` 字典解引 + `C99` 单态化）修通，即可在不改任何语言文法的前提下，用零成本协议 Trait 打通跨符号数值泛型；至于是否进一步在语言层为类型集加内建关联投影（`G-60` 方案 B），可留 `v0.3` 从容评估。

---

## 3. 标准库为何仍停留在“原型阶段”——离正式生产版的 6 道本质差距

即使 `T-20261208-std-pilot-cmp` 与 `T-20261208-std-pilot-math-int` 均通过了当前验收门禁，站在**正式发行版标准库（Production Standard Library）**的标尺审视，现行 `library/std/` 仍存在 6 道不可回避的结构性差距：

### 3.1 差距一：存量 5 个宿主能力域模块 100% 是“假桩（Mock Stubs）”，且清单真假混标

当前 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 勾选为 `✅` 的 8 个模块中，**5 个系统模块完全没有任何真实宿主功能**（仅为早期验证前端 `E0204` 效果推导而设的空壳，阻塞于 [`BG7`](../ledger/builtin_gaps.md#bg7)）：
- [`library/std/io/mod.jn`](../../library/std/io/mod.jn)（L9–L23）：`print`、`println`、`eprintln` 体内仅写 `val _n: i64 = s.len()`，**不向 `stdout`/`stderr` 输出任何字节**；`read_line()` 恒返空串 `""`；
- [`library/std/fs/mod.jn`](../../library/std/fs/mod.jn)（L10–L26）：`read_to_string(path)` **直接执行 `return path.to_string()` 把路径名当文件内容返回**；`exists(path)` 仅判 `!path.is_empty()`；
- [`library/std/net/mod.jn`](../../library/std/net/mod.jn)（L13–L43）：`connect_timeout` 恒返假 `{ fd: 1 }`，`read_line` 恒返硬编码 `"PONG"`；
- [`library/std/env/mod.jn`](../../library/std/env/mod.jn)（L3–L14）：`get_var(key)` 直接返回参数 `key` 本身；`args()` 恒返单元素 `["jenny"]`；
- [`library/std/process/mod.jn`](../../library/std/process/mod.jn)（L8–L18）：`exit(code) -> never` 体内竟用 **`while true {}` 死循环**凑 `never` 返回类型！
- **附带安全边界隐患**：`library/std/mem/mod.jn` 所依赖的底层原语 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 目前挂在编译器全局 `prelude` 中，尚未按 `BG7` 收紧为仅 `STD_PKG_ID === "std"` 可见。

### 3.2 差距二：API 表面呈“C 式类型后缀拼凑态”，调用体验割裂且门面未收口

以刚落地的 [`library/std/math/int.jni`](../../library/std/math/int.jni) 与 [`library/std/math/mod.jni`](../../library/std/math/mod.jni) 为典型：
1. **单态后缀泛滥与类型覆盖残缺**：`abs_i64`、`min_i64`、`div_euclid_i64`、`div_euclid_isize`、`midpoint_i64`、`midpoint_isize`、`checked_pow_i64`、`checked_pow_u64`、`ilog2_u64` 只挑了 `i64`/`u64`/`isize` 三个类型开小灶，`i8`/`i16`/`i32`/`u8`/`u16`/`u32`/`usize` 全部缺席，且同一算法在 [`int.jn`](../../library/std/math/int.jn) 中靠复制粘贴维护多份；
2. **点号方法与模块自由函数割裂**：内建标量已有 `x.checked_abs()`、`x.unsigned_abs()`、`x.leading_zeros()` 点号固有方法，但紧邻的 `div_euclid`、`rem_euclid`、`midpoint`、`ilog2`、`is_power_of_two`、`next_power_of_two`、`checked_pow` 却变成自由函数 `std.math.int.ilog2_u64(x)`，违背直觉且增大 AI 记忆负担（在 Rust 中上述操作全都是整数标量自身的固有方法）；
3. **包门面与可见性处于临时过渡态**：
   - `std.math`（`math/mod.jni`）与 `std.math.int`（`math/int.jni`）同时定义了两套重复的 `abs_i64`/`min_i64`/`max_i64`/`clamp_i64`；
   - [`library/std/mod.jni`](../../library/std/mod.jni) 尚未重导出 `std.cmp`；
   - [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 临时将内部子模块 `"std.math.int"` 标为 `vis = "pub"`，对外暴露了本应由 `std.math` 门面统一收口的三级内部拆分路径。

### 3.3 差距三：算法实现停留在“能过断言的教学写法”，缺指令级性能复杂度红线

审查 [`library/std/math/int.jn`](../../library/std/math/int.jn) L178–L205 可见：
- `ilog2_u64(n: u64)` 使用了最多 **63 次迭代**的 `while v > 1 { v = v >> 1; r += 1 }` 逐位右移循环；
- `next_power_of_two(n: isize)` 使用了最多 **62 次迭代**的 `while p < n { p = p * 2 }` 逐次倍增循环；
- 而我们在 `Builtin-Prep-1` 中专门为所有整数打通了硬件单指令级的 `.leading_zeros()`（C99 后端映射为 `__builtin_clzll` / 位扫描指令）：`ilog2_u64` 本应是 **1 行 $O(1)$ 无分支实现 `return 63 - n.leading_zeros()`**，`next_power_of_two` 同样可通过 `(n - 1).leading_zeros()` 在 $O(1)$ 常数步内完成！
- **深层机制原因**：① `.jni` 蓝图只描述了输入输出数学关系，未声明时间复杂度或内建原语使用约束；② `tools/std_test.ts` 的 `C5`（`JrtProfiler`）目前被设为“纯记录零拦截”，廉价编码模型写出慢 30～60 倍的循环不仅畅通无阻过门禁，还会直接进入 `sft_blueprint_impl.jsonl` 成为误导未来微调模型的次优示范样本。

### 3.4 差距四：贯通全库的三大核心组合协议缺位（`Iterator` / `Format` / `Read`·`Write`）

正式版标准库不是孤立工具函数的堆砌，而是靠核心协议把所有模块粘合成有机整体。当前三大基础协议均未就位：
1. **容器迭代协议缺位（待 `P-23`）**：用户定义类型与标准库容器尚不支持自定义 `for x in container` 迭代协议，导致接口清单中 `FlatMap`、`Env`、`Path` 等被迫设计 `keys_to_vec()`、`vars_to_vec()`、`components_to_vec()` 等强制触发 `Vec` 堆分配拷贝的过渡 API；
2. **统一格式化协议缺位（待 `P-06` `Format`）**：`Reverse<T>`、未来的 `Duration`、全体集合容器与具名 `error` 均无统一文本格式化/调试输出协议；
3. **流式字节读写协议缺位（待 `BG7` + `std.io.{Read, Write}`）**：后续 `std.codec`（`hex`/`base64`/`varint`）只能做全内存缓冲区一次性编解码，无法与文件流、网络流、内存游标正交组合。

### 3.5 差距五：`std_test` 验证门禁仅覆盖“64 位 `jrt` 单后端”，缺原生 C99 与 32 位门禁

- 本次我们对 Pilot 两单做补充实测的结果如下：
  - `node compiler/src/jenny.ts run library/std/cmp/mod.jni --backend=c99 [--target-bits=32] --strict-handles`：**64 位与 32 位均 12/12 通过**；
  - `node compiler/src/jenny.ts run library/std/math/int.jni --backend=c99 [--target-bits=32] --strict-handles`：**64 位与 32 位均 19/19 通过**；
  - 但外部留出探针 [`holdout_math_int.jni`](./2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni) 在 `std_test`（仅跑 64 位 `jrt`）中拿了 `PASS`，切到 `--backend=c99` 却在 L285 当场编译报错失败！
- 同时叠加上文 **`D418`（`jrt` 不跑 `invariant`）**，说明只要 `tools/std_test.ts` 不把 `--backend=c99`（64 位 + `--target-bits=32` + ASan/UBSan）纳入验收硬门禁，标准库就永远存在“解释器能跑、原生编译报错或 32 位截断溢出”的失真风险。

### 3.6 差距六：缺乏成文的《标准库正式版工程准出规范》（尤其是 `--unchecked` 安全边界）

目前标准库缺少一套硬性的生产级设计红线：
1. **`requires`（可擦除契约）vs Release 硬检查的安全铁律尚未立规**：Jenny 在 `--unchecked`（Release）构建下会擦除 `requires`/`ensures`/`invariant`。对于纯数学定义域前置（如 `clamp` 的 `min_val <= max_val`），用 `requires` 合理；但对于后续 `std.slice` / `std.str` / `std.collections` 中任何一旦违反就会在 C99 原生后端引发**内存越界、UTF-8 非法码点边界切分或槽位状态破坏**的条件，**绝对禁止仅依赖可被 `--unchecked` 擦除的 `requires`**，必须在函数体内做无条件硬校验或返回 `! Error` / `T?`；
2. **错误分级规范未固化**：何时返回可空 `T?`（无歧义单原因缺失/算术溢出）、何时返回具名错误 `! DomainError`（多原因可恢复失败）、何时触发不可恢复 `Fault`（调用方逻辑违约），需在全库层面严格统一；
3. **代码卫生细节**：`packed_loop` 落盘的 [`cmp/mod.jn`](../../library/std/cmp/mod.jn) 与 [`math/int.jn`](../../library/std/math/int.jn) 均缺失文件末尾换行符（LF），尚未在编码落盘器中统一归一化。

---

## 4. `std_factory` 流水线与知识包消融暴露的流程问题

1. **`jenny_syntax_card.md` 的消融定位抉择（[`AF3`](../ledger/ai_friction.md#af3) / [`AF4`](../ledger/ai_friction.md#af4)）**：
   - 31 行语法卡因未列 `Ordering`/五大协议 Trait 签名与标量常量/受检算术精确签名，在两单中均使 `claude-haiku-card` 触发 `CONTEXT_GAP` 诚实中止、使 `agy-flash-card` 在 `math.int` 上多走 2 轮编译自愈（`E0348 → E0345`），清晰验证了 `full_skill` 知识包的净增益；
   - 后续进入正式生产期后，`syntax_card` 仅保留作基准评测对照组即可，日常量产统一固定 `full_skill` 无需为迁就 31 行卡片而稀释蓝图。
2. **编排配置与交接单一致性摩擦**：
   - `tools/std_test/cli.ts` 阶段枚举名为 `coding | preflight | accepting`，首单交接单误写为 `--stage accept`（第 2 单已于 `a14b631f` 修正）；
   - Pilot 实跑前因手工调整模型（`7c404899`），导致 `batch.json` 中验收线实际运行在 `agy-acceptance`（与 `agy-design` 同模型族）而交接单文本仍写 `claude-acceptance`——尽管 `store.ts` 已有 `S6` 同模型族 `[WARN]` 预警，后续正式批次需严格保持设计与验收异构模型族，杜绝同族盲点重合。

---

## 5. 从“原型”迈向“正式版”的分步治理路线与待拍板决策（`STD-Q1`～`STD-Q4`）

建议**暂停直接按现行清单盲跑 `Wave 1A`**，按以下三阶段有序升维，并请负责人对 4 项关键取舍拍板：

### 阶段一：编译器前置清障与 `std_test` 双后端门禁升级
1. 排一张独立的**标准库前置编译器清障单**，一次性根本解决：
   - **`D415`**（多段限定路径跨模块泛型调用 `std.cmp.min`）；
   - **`D416`**（`.jni` `jenny_test` 含 `struct` 限定路径作用域 + `jrt` `jenny run` 仅执行入口文件自身测试）；
   - **`D418`**（`jrt` 织入结构体构造与 `pub fn` 进出 `invariant` 运行期断言，对齐 C99）；
   - **`D421`**（中立层原语标量宿主 `impl` 关联类型投影归约 + `jrt` 字典解引 + `C99` 单态化三端闭环，顺带可根据成本一并收掉 `D417`）。
2. 待在途的 [`C99-P1b`](../handoff/T-20261208-c99-p1b-codegen.md) 合入后，升级 [`tools/std_test.ts`](../../tools/std_test.ts)：
   - 在 `--stage accepting`（或新增 `--c99` 默认开启档）中强制要求通过 **`--backend=c99`（64 位 + `--target-bits=32`）** 原生编译运行校验；
   - 在 `compiler_loop.ts` 写盘 `.jn` 时自动归一化 UTF-8 LF 尾随换行。

### 阶段二：确立《`library/std` 正式版工程准出规范》并重构 `cmp` + `math` 样板间
1. 刷新 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)，引入诚实的三级成熟度标签：**`Stub（效果空桩，待 BG7）` / `Prototype（单态或过渡原型）` / `Production（双后端+32/64位+复杂度达标正式版）`**，将 `io`/`fs`/`net`/`env`/`process` 明确降级标注为 `Stub`，并收紧 `__jn_mem_*` 仅 `STD_PKG_ID` 可见；
2. 制定《`library/std` 正式版准出红线》（写入 `docs/rules/` 或 `surface` 规范配套准则）：锁死 `--unchecked` 擦除安全边界、$O(1)$ 内建位指令优先要求（并在 `std_test` 支持蓝图级步数/分配上限断言 `max_steps` / `max_allocs`）、门面 `pub import` 封装纪律；
3. 按下方 `STD-Q1` 拍板结论将 `std.cmp` 与 `std.math`（含 `int` + `float` + `mod` 门面收口、替换 `ilog2`/`next_power_of_two` 为 `leading_zeros` $O(1)$ 实现、收紧 `Tapestry.toml` 子模块 `vis = "pkg"`）升级为首批 **`Production` 级样板模块**，重导出洁净 SFT 金集。

### 阶段三：按正式版标尺分波次推进
- **纯计算与安全容器层（升级版 `Wave 1A`）**：在样板间与双后端门禁就绪后推进 `std.slice`、`std.str`、`std.hash`、`std.time/duration`、`std.codec`、`std.collections`；
- **协议与宿主系统层（`v0.3` 协同 `Wave 1B`）**：优先立项落地 **`BG7`（`STD_PKG_ID` 专属宿主原语双端实现：Node `jrt` + C99 POSIX/Win32 运行时）**、**`P-06`（`Format`）** 与 **`P-23`（容器迭代）**，彻底拔除 5 个系统模块的假桩代码。

---

### 待负责人拍板的 4 个关键决策点

1. **`STD-Q1`（整数算术 API 架构去 C 后缀路线）**：针对 `div_euclid`、`rem_euclid`、`midpoint`、`ilog2`、`is_power_of_two`、`next_power_of_two`、`checked_pow` 这组通用整数原语，正式版倾向哪条路线？
   - **选项 A（推荐 · 对齐 Rust 标量固有方法体验）**：将这 7 个零分配纯标量算术原语同 `checked_abs`/`leading_zeros` 一样下沉入 [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)，一次性覆盖全体 10 个整数类型（`x.div_euclid(y)`、`n.ilog2()`、`n.next_power_of_two()`，`jrt` + `C99` 直接映射硬件位指令），`std.math` 仅保留跨类型数论与浮点初等数学（如泛型 `gcd`/`lcm` 与 `f64`/`f32` 超越函数）；
   - **选项 B（纯 `std.math` 泛型化）**：不扩 `scalars.jni`，修通 `D421` 后在 `std.math` 中用 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>`（配合扩展 Trait）统一重写，废弃 `_i64` / `_isize` 单态后缀（仅在 `math/mod` 保留旧名兼容别名或同批迁移测试）。
2. **`STD-Q2`（`std_test` 正式版门禁升档）**：是否确认在 `C99-P1b` 合入后，将 **`--backend=c99`（含 64 位与 `--target-bits=32`）** 以及 **`C5` 零意外堆分配 / 步数复杂度守卫** 纳入 `std_test --stage accepting` 的正式版硬门禁？
3. **`STD-Q3`（前置编译器缺陷清障单范围）**：是否先行派发一张编译器清障单集中收掉 **`D415` + `D416` + `D418` + `D421`（含 `D417`）**，与当前 `C99-P1b` / `C99-3` 错峰衔接？
4. **`STD-Q4`（5 个宿主空桩模块处置）**：在 `BG7` 落地前，是否先刷新 `library/std/CHECKLIST.md` 将 `io`/`fs`/`net`/`env`/`process` 诚实降级标注为 `Stub（仅效果门禁桩，非正式实现）`，并将 `BG7` 提上 `C99-3` 收官后的第一批系统底座议程？

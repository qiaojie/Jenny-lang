# S2.1 测试与验收记录：栈动态分配与 `new` 选项（2026-11-02）

> **切片**：`new stack [n]T { fill: v }` + `new(...)` 选项（next/07 §2、§3.1 同步部分、§4、§5 静态规则）
> **计划 / 日志**：[`../plan/s2_1_stack_dynamic_alloc_plan.md`](../plan/archive/s2_1_stack_dynamic_alloc_plan.md) / [`../log/2026-11-02_s2_1_stack_dynamic_alloc.md`](../log/2026-11-02_s2_1_stack_dynamic_alloc.md)
> **结论**：**验收修复已提交、待复验**——实现者侧验证全绿（regress 26/26）；2026-11-02 独立验收判**不通过**（5 Blocker / 1 Major / 5 Minor，[验收报告](./2026-11-02_s2_1_acceptance.md)），全部发现项已清零修复（见[实施日志](../log/2026-11-02_s2_1_stack_dynamic_alloc.md)「验收修复」节），修复后 regress 26/26、语料 364 条 run 302/302、jrt 35 组

## 1. 用例矩阵

### 静态诊断（spec_corpus，`mode: run`）

| 用例 | 码 | 断言 | 结果 |
| :--- | :--- | :--- | :--- |
| E0308-N1 | `E0308` | `new(level:3) heap`：heap 头不接受选项 | 通过 |
| E0308-N2 | `E0308` | `new(prio:3) shared`：未知选项名（`vnext` 越门禁） | 通过 |
| E0308-N3 | `E0308` | `new(foo:1) stack`：stack 头不接受任何选项 | 通过 |
| E0308-P1 | — | `new(level:3) shared`：白名单内（`vnext` 越门禁） | 通过 |
| E0309-N1 | `E0309` | `new stack [n]u8 {1,2}` 逐元素列表 | 通过 |
| E0309-P1 | — | `new stack [n]u8 {fill:0}` | 通过 |
| E0310-N1 | `E0310` | 元素 `String` 需析构 | 通过 |
| E0310-P1 | — | 元素 `i64` 平凡可复制 | 通过 |
| W0303-N1 | `W0303` | `new stack [256]u8` 定长 → 栈数组更省 | 通过 |
| W0303-P1 | — | `var buf = [256]u8 {fill:0}` | 通过 |
| E0207-N14 | `E0207` | `return s`（s 为 `new stack` 视图，Origin `local:<stack>@0` 不在 Legal(ret)） | 通过 |
| E0203-N6 | `E0203` | 迭代级分配赋给循环外 `hold`（低水位绑定） | 通过 |

### jrt 运行时（tests/runtime/jrt_tests.ts，+5 组 → 34 通过）

- `allocStack` 定长切片：`len`、下标读写、fill 逐元素复制（含 Rec 深复制）。
- `STACK_ALLOC_BAD_LENGTH`：`n < 0` 与 `n > 2^22` 各一条（可恢复级故障）。
- `stackRestore` 后：视图访问 `STALE_REF`、元素 `Loc` 访问 `UAF`。
- 水位语义：内层恢复不动外层缓冲；重复恢复幂等；`leaks()` 归零。

### 端到端（tests/runtime/exec_tests.ts，+4 组 → 39 通过）

- 运行期长度分配 + `while` 下标写 + `for x in s` 求和（`total(5) = 10`），帧出口恢复无泄漏。
- `neg()` / `huge()` 两路 `STACK_ALLOC_BAD_LENGTH`。
- 迭代级分配死于回边：`while` 内逐轮 `new stack`，末轮数据正确且无泄漏。
- 跨调用独立：`make(3) + make(5) = 16`，同名视图互不串扰。

## 2. 逃逸与失效的两侧证据

- **静态侧**（`jenny.ts check`）：`return s` → `E0207`；循环内赋外层绑定 → `E0203`；`new stack [1]` → `W0303`；正例函数零诊断。
- **运行侧**（jrt 直接）：`stackRestore` 后 `rt.len(view)` → `STALE_REF`；`rt.lread(elemLoc)` → `UAF`；`leaks()` 为空。

## 3. 全量回归

`node compiler/tools/regress.ts`：**26 / 26 通过**。

- E16 spec_corpus：351 条，run 289/289；gap 62；覆盖 112/112 码。
- E18 jrt 34、E20 exec 39、E21 所有权 15、E22 视图 17。
- E23 / E24 差分：内存与类型健全性缺陷均 0（数值已回填回测清单 §1 基线，§2 增 next/07 行）。
- E4 / E5 / E11 / E12 的门禁与计数断言已随 S2.1 同步改写。

## 4. 未覆盖与遗留

- `async` / `.await` 交互：规范层面禁止 `LocalFrame` 视图跨 `.await`，检查属 S3.1；本片静态只产出 Origin 令牌。
- `shared` / `gc` / `handle` / `arena` 头的分配语义：门禁维持，`E0308` 只白名单 `shared` 的 `level`。
- `OUT_OF_MEMORY`（致命级）：参考执行靠 JS 宿主表现，无独立断言路径。
- 单次分配上限按元素数 2^22 近似（规范按 `n×size(T)` 字节计；jrt 无字节布局）。

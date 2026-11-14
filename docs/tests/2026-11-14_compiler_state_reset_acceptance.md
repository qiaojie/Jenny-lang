# 编译器模块级状态统一复位独立验收

- **验收线：** claude-acceptance，2026-11-14
- **对象：** [`T-20261114-compiler-state-reset`](../handoff/T-20261114-compiler-state-reset.md)（`b21b43f0`、`f91497f8`、`63193dcb`，分支 `S2.2`）

## 结论

**✅ 已验收，3 个 Minor（不挡）。**

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli`（`63193dcb` 导出副本） | 37 / 37；E16x 991 条 × 6 遍（顺序、倒序、3 个固定种子随机排列、逐条起进程）差异 0，48.6 秒；E37 登记守卫一致（扫描 15 项：复位 12、豁免 3），3.4 秒；总耗时 124.8 秒 |
| 平常的 `regress --full`（不含逐条起进程） | 采信实施方实测：总耗时 80.5 秒，E16x 5.2 秒（改前 143 秒、72 秒） |
| 复位入口 | `state_reset.ts` 一张登记表，`frontendRun` 每次检查开头调用 `resetCompilerState()`；复位后的初值与声明处一致；三个以 AST / 包对象为键的弱引用表豁免，理由成立 |
| 撤回变异 | 采信实施方 M1～M8：人为种残留、删复位调用后进程内随机顺序校验报 829 条差异；复位函数漏写、新加未登记状态、扫描器停用一种形态都使 E37 变红 |
| 规则同步 | 实施 SOP、回测清单、架构指南已改为新口径：平常验收跑 `--full`，合入 `develop` 前与里程碑复验跑 `--full --with-cli` |

## 守卫的留出探针（12 种写法，注入 `verify/predicates.ts` 后跑 `state_guard`）

拦住的：顶层 `let`、`Map.set`、数组 `push`、下标写、对象字段 `++`、容器传给会改它的函数（逃逸）、`return` 出去（逃逸）、类的非只读静态字段、立即调用闭包里的 `let`、**另一个模块**对导出容器的写入（按符号跨文件认）。

## Minor

- **m1：声明成只读类型、再强转回可写类型写入，扫不到。** `const m: ReadonlyMap<string, number> = new Map()` 加 `(m as Map<string, number>).set(...)`，守卫一致通过。扫描规则对声明为只读类型的容器整体跳过；建议只读声明也照查写入（含经 `as` 的写入），或把这种形态写进扫描器文件头“扫不到的形态”一节。
- **m2：顶层别名后经别名写入，扫不到。** `const a = new Set(); const b = a;` 之后在函数里 `b.add(...)`。顶层的别名不在“运行期上下文”里，不算逃逸，`b` 的初值又不是容器。同上，补规则或写进“扫不到的形态”。
- **m3：工具走的检查入口没有复位。** `fuzz`、`skip_gate`、`soundness_matrix`、`ty_audit`、`ref_exec` 经 `backend/js/corpus.ts` 的 `checkerVerdict` 直接调 `sema/check.ts` 的 `checkModule`，不经 `frontendRun`，所以不调 `resetCompilerState()`；它们一个进程里连跑上千次检查。交接单只要求 `checkFile` 复位，不算未完成；建议把复位放到这条共同入口上（注意 `skip_gate` 每次检查后读 `skip()` 事件，复位要放在检查开头）。

m1、m2 是守卫的覆盖面，m3 是复位的覆盖面；三项可以一张小单一起做。

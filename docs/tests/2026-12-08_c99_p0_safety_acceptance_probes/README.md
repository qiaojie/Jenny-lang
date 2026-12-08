# T-20261208-c99-p0-safety 独立验收留出探针

报告：首轮 [`../2026-12-08_c99_p0_safety_acceptance.md`](../2026-12-08_c99_p0_safety_acceptance.md)；复核轮 [`../2026-12-08_c99_p0_safety_acceptance_rework.md`](../2026-12-08_c99_p0_safety_acceptance_rework.md)

## 运行

```bash
# 用法：run_probes.sh <树根> <探针.jn> <函数...>
# 每个函数跑：jrt（检查器前置）+ C99（--sanitize=address,undefined,leak --rt-audit=alloc）
cd docs/tests/2026-12-08_c99_p0_safety_acceptance_probes
./run_probes.sh <树根> h01_prop.jn h01_all
./run_probes.sh <树根> h02_discard.jn h02_all
(cd h03 && ../run_probes.sh <树根> main.jn h03_all)
./run_probes.sh <树根> h04_fnval.jn h04_all
./run_probes.sh <树根> h05_ord_def.jn h05_all
./run_probes.sh <树根> h06_arena.jn h06_all
./run_probes.sh <树根> h07_shadow.jn h07_all
(cd r01 && ../run_probes.sh <树根> r01_view_guard_promote.jn r01_cond r01_body r01_stmt r01_arg r01_leak)
(cd d410 && ../run_probes.sh <树根> x01_view_guard_lifetime.jn t3_20 t3_110 t4_20 t4_110)
# 复核轮新增
(cd r02 && ../run_probes.sh <树根> r02_view_bind_adopt.jn ra rc rd re)
(cd d411 && ../run_probes.sh <树根> x02_outer_view_rebind.jn rb rf)
# P0-10：32 位帧栈
node <树根>/compiler/src/jenny.ts run h08_stack32.jn --all --backend=c99 --target-bits=32 --rt-audit=alloc
```

`*_all` 入口用 `assert` 锁定可区分对错的计算值；期望值均与 `jrt` 一致。

## 清单

| 探针 | 覆盖 | 维度 |
| :-- | :-- | :-- |
| `h01_prop.jn` | P0-2：可空字段 `null` 路径、局部错误路径（错误载荷含 `String`）、数组元素 / `heap` 宿主字段 / `Vec` 元素 / 嵌套字段 `?` 投影、`(own o)?` 交 `own` 形参、`SharedValue` 字段 `?` 绑定 | 本地；字段 / 元素 / 解引用基址 |
| `h02_discard.jn` | P0-3：丢弃位臂尾新建拥有型临时值（LSan 零泄漏）、`match` 套 `if` / `if` 套 `if`、`if is` 模式分支、`catch` 丢弃、`while` / `for` 体内丢弃 | 本地；嵌套控制流 |
| `h03/` | P0-1 成员导入 `sink_u(own *p)`、模块限定 `lib.sink_u(own *p)`、实例方法 / 静态关联函数 / 泛型 `own` 形参 / `heap` 形参再拆箱；P0-4/7 成员导入与模块限定泛型函数值（`i64`/`String`/`i32`/`u8`）；P0-9 模块限定 `lib.assert` / `lib.ok` | 成员导入；模块限定；`.jni`/`.jn` 配对 |
| `h04_fnval.jn` | P0-4/7：结构体字段里的函数值、非泛型 `const_ptr` 形参函数值、双形参泛型 `Big`/`String`/`i64` 三单态、高阶传参、`mut` / `own` 形参泛型函数值 | 本地 |
| `h05_ord_def.jn` | P0-5：`[2]String`、`[2][2]i64`、含数组元组、切片前缀比较、`Range` `==`；P0-6：枚举 / 错误记录变体 `String` 默认值、泛型枚举默认值、`raise` 路径默认值 | 本地 |
| `h06_arena.jn` | P0-8：只读实参链 + 同句写调用、循环内链式调用、嵌套 `if` 壳逃逸视图 | 本地 |
| `h07_shadow.jn` | P0-9：用户 `println` / `print` / `unreachable` / `panic` | 同名异源 |
| `h08_stack32.jn` | P0-10：32 位 `new stack` 多尺寸分块，`--all` 与单入口 | 32 位 |
| `r01/` | **本单引入回归**：`promoteEscapingArenaViewGuards` 对不进绑定的控制流壳也提升守卫（`while` 条件 / 语句内下标 / 实参） | 本地 |
| `d410/` | 基线既有分歧 `D410`（区间下标 / 视图返回调用的守卫寿命，`jrt` 与 C99 不一致） | 本地 |
| `r02/`（复核轮新增） | P0-8 返工的视图绑定接管边界：条件位无关 arena 借用不被接管（`ra`）、`else` 分支只锁 `s2`（`rc`）、循环体 `match` 绑定逐轮释放（`rd`）、非视图绑定与非视图赋值句末释放（`re`） | 本地 |
| `d411/`（复核轮新增） | 基线既有 `D411`：内层块给外层视图变量重绑后守卫提前释放（经控制流壳 `rb` / 直接 `rf`） | 本地 |

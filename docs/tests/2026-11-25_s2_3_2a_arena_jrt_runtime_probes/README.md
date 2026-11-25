# `S2.3-2a` 留出探针（返工复核，2026-11-25，验收对象 `1cfce95a`）

验收线 `claude-acceptance` 为 [`T-20261125-s2-3-2a-arena-jrt-runtime`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md) 独立构造，实施方事先不知道。报告：[`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md`](../2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md)。

## 运行

在导出副本根目录（含 `compiler/node_modules`）：

```bash
P=docs/tests/2026-11-25_s2_3_2a_arena_jrt_runtime_probes
node $P/run_probes.ts compiler $P/d1 $P/d2_member $P/d3_qualified $P/d4_shadow $P/d5_paired $P/adv $P/adv2
RT_OPTS='{"arenaBorrowCap":1}' node $P/run_probes.ts compiler $P/adv/h07_caps.jn   # 只看 h07a
RT_OPTS='{"arenaGenCap":2}'    node $P/run_probes.ts compiler $P/adv/h07_caps.jn   # 只看 h07b
# D260 留出（检查器结论，对照基线副本）：
for f in $P/d260/*.jn; do node compiler/src/jenny.ts check $f; done
```

`run_probes.ts` 对每个文件先跑 `jenny check --allow-vnext` 取诊断码，再逐个运行名字以 `h` 开头的零参函数，打印结果种类和返回值（`ok(..)` 表示可失败函数成功返回）。包目录（含 `case.jn`）按 `jenny run` 同口径装载依赖包与配对 `.jni`。实测输出见 [`results_current.txt`](./results_current.txt)。

## 维度与期望

| 目录 | 维度 | 内容 |
| :-- | :-- | :-- |
| `d1/` | 1 本地直接声明 | 单对象默认轨、跨函数延迟释放、`break`/`continue`/`?` 出口释放 `KR`、`@safe` 冲突写/复制位、单字段读不查侧表；切片区间求交、子切片身份、可写整段借用 `m` 与子切片 `m[2..4]` 的单元素检查点、`arena str` 与对象槽不假碰撞、空切片越界、切片视图延迟释放 |
| `d2_member/` | 2 成员导入 + 类型别名 | 依赖包 `pa`（`.jni` 门面 + `.jn` 实现）的 `import pa.m.{Node, mk, read}`、`type NP = arena(mut) PN`；跨包借用绑定返回后不残留 `KR`、跨包默认轨冲突得 `Borrowed`、别名类型 `@safe` 方法穿透与失效直访 |
| `d3_qualified/` | 3 模块限定路径 | `arena(mut) m.Node`、`new arena(a) m.Node {..}`、`[]m.Node` 切片 `for` / 单元素写 / `mut self`、`m.mk` / `m.read` 跨包延迟释放 |
| `d4_shadow/` | 4 同名异源与局部遮蔽 | 局部名 `get` / `set` 与改名版成对同构（结论一致 1135）；`(*p).get(d)` / `(*p).set(d)` 走目标类型方法；形参名 `a` / `get` 遮蔽 |
| `d5_paired/` | 5 配对 `.jni`/`.jn` | 配对模块 `pub fn` + `impl Score for Node`、`impl Score for Holder` 里 `@safe` 直访（`dyn` 擦除后失效报 `ARENA_STALE_ACCESS`）、闭包 `mut` 捕获存活期间 `get_opt()` 为 `null`、泛型类型集 `T: Node \| i64` 的 `p.get()?` 复制位、函数级 `@safe` 不进闭包体（`E0329`） |
| `adv/` | 对抗 | 借用绑定值经 `if` 表达式 / 结构体两次 / `own` 实参 / 链式复制 / 数组字面量 / `match` 离开作用域不泄漏 `KR`；`Pending` 表项不被新域复用；嵌套 `arena` 指针；`var r = p.get()?` 运行期复制位；`@safe` 复合赋值冲突；`@safe` 写失效指针；`KR` 上限与 `gen` 饱和（测试钩子） |
| `adv2/` | 对抗（撤回变异区分格） | `*s` / `*t` 视图借用持 `KR`（入口 ④）；**`h09` 复制位界线**（`@safe val v: T = *p`、`return *p`、`S { f: p.get()? }`、`o ?? p.get()?` 之后同对象写必须成功）；**`h10` 调用级守卫调用返回即释放**（同一语句先只读调用后可写调用）；`h11` C15 `is null`（检查器报 `E0345`，仅 `--unchecked` 语义） |
| `d260/` | `D260` 留出 | 类型集形参 `T: A \| B` 收 `null` 的 5 种写法（`val` 绑定、自由函数 `return`、实参、标量候选 `i64 \| str`、trait 默认方法）现报 `E0345`、基线零诊断；`T?` 包装、全可空候选、整数字面量正例零诊断 |

`check` 列非零的格是有意的静态反例（`h3c` `E0202`、`h5c` `E0322`、`h5e` `E0329`、`h10c` `E0106`、`h11a` `E0345`），运行结果记录运行期在绕过静态拦截时的后果。

## 第 3 次复核新增（2026-11-25，验收对象 `2fd2ba6e`，`D262` 测试块进借用层）

| 目录 | 维度 | 内容 | 现 / 基线 `45565179` |
| :-- | :-- | :-- | :-- |
| `d262/t1_local.jn` | 1 本地 | 测试块内 `own` 实参进 `mut` 形参（`E0211`）、移交后再读（`E0201`）、`for` 冻结期 `push`（`E0202`）、移交后闭包捕获（`E0201`×2）；另含 `?` 合法格 | 5 错误 / 零诊断 |
| `d262/t2_ok.jn` | 1 本地正例 | 移交后重绑定、测试块内 `?`、同名描述的两个测试块 | 零诊断、`run` 4/4 通过 / 零诊断 |
| `d262/t3_arena.jn` | 1 本地（Arena） | 测试块内 `val r = p.get()?` 存活时重绑定 `a`（`E0202`）与正例 | 1 错误 / 零诊断 |
| `d262/t4_paired/` | 5 配对 `.jni`/`.jn` | `.jni` 的 `jenny_test` 围栏里移交后再读 | `case.jni` 报 `E0201` / 零诊断 |
| `d262/t5_q/` | 2 成员导入、3 模块限定、4 遮蔽 | 依赖包 `pa.m` 的 `m.eat(own ov)` 后再读、`import pa.m.{eat}` 且局部名 `take` 遮蔽 | 2 错误 / 零诊断 |

命令：`node compiler/src/jenny.ts check $P/d262/<文件> --allow-vnext`（包目录对 `case.jn` / `case.jni` 跑）。

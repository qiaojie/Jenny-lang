# S2.3-3 Arena 收口独立验收留出探针

验收报告：[`../2026-11-26_s2_3_3_arena_closeout_acceptance.md`](../2026-11-26_s2_3_3_arena_closeout_acceptance.md)。

运行方式（在导出副本 `compiler/` 外任意目录）：

```bash
node <副本>/compiler/src/jenny.ts check <探针>.jn          # 看诊断
node <副本>/compiler/src/jenny.ts run <探针>.jn --all       # 接受格跑 jrt
node <副本>/compiler/src/jenny.ts run <探针>.jn --all --unchecked   # 被拒格绕过检查器看运行期后果
```

| 编号 | 文件 | 维度 | 内容 |
| :-: | :--- | :--- | :--- |
| H01 | `h01_local.jn`（`h01a`） | 1 本地 | 临时链式 `p.get_mut()?.bump(5) + p.get_mut()?.sub.bump(2)`，断言 20 与写回 15 |
| H02 | `h02_*.jn` | 1 本地 | 临时接收者实参 `own a` / `mut a`（字段后置、切片单元素、只读 `get()`）共 6 份 |
| H03 | `h03_bind_*.jn` | 1 本地 | H02 的绑定形态对照 |
| H04 | `h04_misc.jn` | 1 本地 | 嵌套实参 `consume(own a)` / `relock(mut a)` |
| H05 | `h05_getfield.jn`、`h05b.jn` | 1 本地 | `p.get()?.sub.reat(own a)`（复制位）与 `p.get_mut()?.sub.reat(own a)` |
| H06 | `h06_handle.jn`、`h06b.jn` | 1 本地 | 句柄临时接收者：弱柄 `h.get_mut()?.eat(own o)`、主柄只读 `o.get()?.reat(own o)`、正例取值 5 |
| H07 | `h07_handle_bind.jn` | 1 本地 | 弱柄绑定 guard + `own o` 对照 |
| H08 | `h08_reat.jn` | 1 本地 | Arena 只读临时接收者 `p.get()?.reat(own a)` |
| H09 | `h09_null.jn`、`h09_ok.jn` | 1/4 本地、别名 | G-40：别名 `type AN = arena Node`、弱柄 `match`、切片、串、`some` 模式；`== null` 正例取值 110 |
| H10 | `h10/`、`h10b/` | 2 成员导入 / 3 模块限定 / 5 `.jni`+`.jn` 配对 | `a.Node`、`import case.a.{Node}`、`type N = a.Node`，蓝图声明 `mut self` 方法 |
| H11 | `h11_shadow.jn` | 4 同名异源 | 用户类型自带 `get_mut()` 仍按 E0106；形参名叫 `get_mut` 的 arena 合法 |
| H12 | `h12_d261.jn`、`h12_neg.jn` | 1 本地、闭包体 | D261：`var r: Node = p.get()?; drop a` 接受且 jrt 干净；`val` / `get_mut` / 切片仍 E0202 |
| H13 | `h13_mutarg.jn` | 1 本地 | 绑定形态 `val g = p.get_mut()?` / `p.get()?` 存活期间 `relock(mut a)` |
| H14 | `h14_view_mutarg.jn` | 1 本地 | 切片视图存活期间 `relock(mut a)` |

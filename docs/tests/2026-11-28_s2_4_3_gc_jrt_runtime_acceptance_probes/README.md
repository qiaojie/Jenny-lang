# S2.4-3 独立验收留出探针（claude-acceptance，2026-11-28）

复跑：`bash run.sh <compiler 目录>`。期望值写“本单交付后的正确行为”。共 32 格，另有 2 格 D319 已知项（基线既有，单列）。

| 文件 | 维度 | 内容 |
| :--- | :--- | :--- |
| `h01_local.jn` | 1 本作用域 | 别名复制 / `drop`、`own` 形参、字段覆写与自覆写、容器元素、枚举载荷、`*g = rhs` 保身份、弱引用 C15、`gc dyn` 下转型 retain、`gc fn` 捕获、§8.4 `for`（元素 retain、每轮重读 `len`、String 按 char、穿过非 gc 字段与下标的嵌套投影）、`gc?` 置空、2000 节点深链 |
| `h06_adv.jn` | 1 对抗 | 析构钩子内自身弱引用 `upgrade` 为 null、循环 `break` / `continue` / `return` 出口释放、`?` 传播、`heap` / 定长数组 / 元组嵌套 gc、`(*g).clone()` 与内建 `g.clone()`、栈闭包捕获、`*p = *q` 带 gc 子边 |
| `mod/` | 2 成员导入与别名、3 模块限定 | `import case.m.{Bag, Show, mk}`、`type GN = gc m.Node`、`gc m.Node` / `m.mk` / `gc dyn m.Show` / `is m.Btn(b)` / 跨模块 `gc fn` |
| `mod_same/` | 4 同名异源 | 本模块与 `m` 同名 `Node` / `Btn`；局部变量名 `weak` / `clone` / `hash`；`h04b_*` 两格为 D319（基线既有） |
| `pair/` | 5 `.jni` / `.jn` 配对 | `invariant` 含 `Vec<gc Node>`、`gc(weak)` 字段，6 条蓝图测试精确值 |
| `h07_window.jn` | 过渡窗口 | `T16`：借用目标本身是 gc 对象时报 `UAF`；`T17`：三节点环 / 自环判残余 fail，断环 pass |
| `x1_fc10_unchecked.jn` | 撤回变异判别 | FC-10 的可观测效果（`--unchecked`）：基线与撤回变异体 assert 失败，本单 pass |

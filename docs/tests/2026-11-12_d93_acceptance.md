# `D93` 与 `D92` 保留项独立验收

- **验收线：** claude-acceptance，2026-11-12
- **对象：** [`T-20261112-d93-heap-dyn-param`](../handoff/T-20261112-d93-heap-dyn-param.md)（`968cded8`、`0e3ea4fa`，分支 `D93`，起点 `238e0e4`）

## 结论

**✅ 已验收。** 台账 `D92`、`D93` 关闭。

| 项 | 实测（`0e3ea4fa` 导出副本） |
| :-- | :-- |
| `regress --full` | 36 / 36，含 `cross-check`；169.4 秒 |
| `regress --catalog` | 309 = 309 |
| `fuzz --n 3000 --seed 20261306`（验收线新种子） | 变异体 2399，接受 491，健全性缺陷 0 / 0 |
| 补丁指标（对 `238e0e4`） | 七项不变 |

**修法：** `D93` 的根因与交接文档里的初步判断一致：`rejectHeapViewErasure` 把外层 `heap` / `gc` 剥掉后看到 `dyn`，而栈 `dyn` 是视图。修法在同一个判定点识别“外层是盒、内层是 `dyn`”，值本身已经是盒，不是擦除入口。`D92` 保留项把向下转型的 trait 判定放宽到能解析为已声明或内建的类型，仍复用 `satisfiesTrait`。两项都是根本解法。

**留出探针（10 个）：**

| 写法 | 结果 |
| :-- | :-- |
| `heap dyn` 局部变量按只读、`mut`、`own` 传给 `heap dyn` 形参；作返回值；进结构体字段；经两层函数转传 | 都接受，`run` 断言取到正确值 |
| 把 `str` 装进 `heap dyn`；先擦成栈 `dyn` 再赋给 `heap dyn` | 仍报 `E0203`（反例没被放过） |
| `heap dyn Show` 上 `is bool(b)`（`bool` 没实现 `Show`） | `E0345` |
| 同上 `is i64(x)`，且写了 `impl Show for i64` | 接受，`run` 通过 |

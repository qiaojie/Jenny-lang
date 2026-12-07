# T-20261207-c99-0-abi-lower 验收留出探针（claude-acceptance，2026-12-07）

均用 `node compiler/src/jenny.ts run <文件> --fn f` 运行，分别在 merge-base 基线副本与待验提交 `2f953796` 上对照。

| 文件 | 基线 `280bfdbd` | 待验 `2f953796` | 说明 |
| :--- | :--- | :--- | :--- |
| `d397_tuple_same_generic.jn` | 接受，运行 `STALE_REF` | 拒绝 `E0202` | 语句临时值类型 `(Fo<i64>, Fo<W<S>>)`：旧 `containsUserDrop` 的 `seen` 按裸名共享，第二个 `Fo` 被跳过，漏登记语句临时值（台账 D397） |
| `d397_struct_same_generic.jn` | 接受，运行 `STALE_REF` | 拒绝 `E0202` | 同上，同名泛型出现在结构体两个字段 |
| `d397_tuple_swapped_control.jn` | 拒绝 `E0202` | 拒绝 `E0202` | 对照：元组项顺序互换后基线也能报，证明基线漏报依赖顺序 |
| `gcroots_generic_gc_field.jn` | 通过 | 通过 | `V<R>{ g: gc R }`：`gc_roots` 不再把它视作 `user_drop_hook` 安全点（新旧插桩对比 old=T new=F），`cyclic` / `rc_only` 两档运行均通过 |

## 返工复核轮补充（2026-12-07）

| 文件 | 基线 `280bfdbd` / 首轮 `2f953796` | 返工 `b22ab8e5` | 说明 |
| :--- | :--- | :--- | :--- |
| `samename_sizeof/`（`cd` 进目录后 `run case.jn --fn f`） | `assert 失败`（`sizeof<Node>` 得 16） | 通过（24） | 同名异源：主包 `Node` 含 `pb.Wrap`，`pb.Wrap` 含 `pb` 自己的 `Node`；旧防环键按书写路径拼接导致碰撞（台账 D398） |

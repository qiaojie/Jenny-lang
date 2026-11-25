# `S2.3-2` 基线探针（2026-11-25，`develop` @ `858c2d49`）

验收线为 [`T-20261125-s2-3-2a-arena-jrt-runtime`](../../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md) 准备，记录 `jrt` 在 Arena 运行时落地前的行为。

命令（仓库根目录）：

```bash
node compiler/src/jenny.ts check docs/tests/2026-11-25_s2_3_2_baseline/<名>.jn --allow-vnext
node compiler/src/jenny.ts run   docs/tests/2026-11-25_s2_3_2_baseline/<名>.jn --fn main --allow-vnext
```

| 探针 | 写法 | 起点 `check` | 起点 `run` | 修复后期望（依据） |
| :-- | :-- | :-- | :-- | :-- |
| `b01_default_get` | 默认轨 `val n: Node = p.get()?` 后读 `n.kind` | 零诊断 | `unrunnable`：未定义的名字 `BumpArena` | 返回 `7`（next/04 §4.1） |
| `b02_safe_stale` | `@safe` 函数里重绑定 `a` 后直访旧指针 `p.kind` | 零诊断 | `unrunnable`：`mk` 报 `new arena（vnext）`，`main` 报未定义的名字 `BumpArena` | 故障 `ARENA_STALE_ACCESS`，事件带 `(idx, gen)` 与 `@safe` 申明位置、理由（next/04 §4.1“运行期兜底与诊断”，next/08 §4） |
| `b03_default_conflict` | 默认轨 `val r: Leaf = p.get()?` 存活时 `p.set(...)?` | 零诊断 | `unrunnable`：未定义的名字 `BumpArena` | 返回 `Err(ArenaError.Borrowed)`，对象未被覆写，不触发故障（next/04 §4.2 第 6 类与“进入 / 退出保序”；P-35 D.5、§5 P10） |
| `b04_slice_bad_len` | `a.alloc_slice_fill(-1, 0)` | 零诊断 | `unrunnable`：未定义的名字 `BumpArena` | 故障 `ARENA_SLICE_BAD_LENGTH`（next/04 §6.6，next/08 §4） |

**结论：** 检查器已接受这些程序，`jrt` 一律拒绝执行，失败关闭成立，没有静默放行。

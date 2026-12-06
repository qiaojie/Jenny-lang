# Wave 2 GC 现状实测探针（2026-11-26，`claude-code`）

供 [Wave 2 GC 现状与开工前排雷](../../plan/archive/2026-11-26_wave2_gc_readiness.md) 引用。基线 `develop` @ `d757770c`，逐个跑 `node compiler/src/jenny.ts check [--allow-vnext] <文件>`；`gc_run` 另跑 `run --allow-vnext`。

| 文件 | 写法 | `check` | `check --allow-vnext` | `run --allow-vnext` |
| :-- | :-- | :-- | :-- | :-- |
| `gc_sig.jn` | 形参类型 `gc i64` | `E0109` | 零诊断 | — |
| `gc_new.jn` | `new gc N { v: 1 }` 并读字段 | `E0109` | 零诊断 | — |
| `gc_weak.jn` | `g.weak()`、`w.is_alive()`（两个方法都没有内建登记） | `E0109` | 零诊断 | — |
| `gc_bogus.jn` | `gc N` 接收者调不存在的方法 `g.nonexistent(1, 2)` | `E0109` | 零诊断 | — |
| `gc_mismatch.jn` | `gc N` 自动脱壳读字段 `g.v`（`i64`）返回到 `str` | `E0109` + `E0207` + `E0345` | `E0207` + `E0345` | — |
| `gc_run.jn` | `run`：`new gc` 后读字段 | `E0109` | 零诊断 | `E0109` |

**要点：** 门禁下 `gc` 一律 `E0109`；放开 vNext 后检查器对 `gc` 宿主的字段读取会定型（`gc_mismatch` 能报出类型不符），但对 `gc` 接收者的方法调用完全不检查（`gc_bogus` 零诊断，`gc_weak` 调用的两个方法也没有登记）；`jrt` 没有任何 `gc` 运行时，`run` 对 `new gc` 仍报 `E0109`。

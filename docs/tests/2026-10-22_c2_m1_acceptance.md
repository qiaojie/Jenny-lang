# C2 / M1 准出验收（2026-10-22）

> **实现**：`d805c60`
> **日志**：[`../log/2026-10-22_c2_4_m1_gate.md`](../log/2026-10-22_c2_4_m1_gate.md)
> **门禁**：`compiler/tests/sema/m1_gate.ts`，4/4

准出红线：E0101–E0108、E0201、E0211、E0214 正反例 100% 拦截 / 0 误报。E0105 按路径分成 `E0105_JN_PARSE_ERROR` 与 `E0105_JNI_PARSE_ERROR`，两条都进门禁。

## 正反例

每个码的反例含该码，近邻正例不含该码。

| 码 | 反例 | 正例 |
| :--- | :--- | :--- |
| E0101 | `x: &i64` | `a & b` 与 `a && b` |
| E0102 | `let n = 1` | `val n = 1` |
| E0103 | `x as i64` | `x.as<i64>()` |
| E0104 | 蓝图 `pub fn` 在 `.jn` 无体 | 同键函数体在 `.jn` |
| E0105_JN | `fn {` | `fn good() {}` |
| E0105_JNI | 残缺 `jenny_decl` | 合法 `pub fn good()` |
| E0106 | 只读形参赋值 | `mut` 形参赋值 |
| E0107 | `Option<i64>` | `i64?` |
| E0108 | `pub fn (mut self)` 改字段且无 `ensures` | 同一形态带 `ensures` |
| E0201 | `take(own p)` 之后再使用 | `take(own p)` 之后不再使用 |
| E0211 | `*Node` 的 `val q = p` | `take(own p)` |
| E0214 | `drop` 体外 `own b.ptr` | `fn drop(own self)` 内 `own self.ptr` |

另两条锁成不报 E0108：有 `ensures` 但只有一个分支赋值；只经 `self.method()` 改字段。

## seed_10

20 个文件、30 段。`node src/jenny.ts check` 每个文件退出码 0。配对后的 E0104、E0107、E0108 与所有权诊断都是 0。不带蓝图时 E0108 = 12，契约写在 `.jni` 上，不计入误报。

## 不在本准出

E0216、E0202、E0203、E0207、视图溯源、§4 借用绑定、效果推导、C99。下一步是 C3。

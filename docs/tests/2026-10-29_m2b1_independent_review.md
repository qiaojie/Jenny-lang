# M2b-1 独立复验（2026-10-29）

依据：[M2b-1 计划](../plan/archive/m2b_reference_execution_plan.md) §7 指标 6、[R0 执行语义](../plan/archive/m2b_reference_execution_semantics.md)及[准出报告](./2026-10-28_m2b1_exit_report.md)。本轮只读审查实现并独立运行测试；不修改编译器、运行时或规范。结论：**暂不通过独立复验**，1 项 Blocker、1 项 Major，待修复和复测后再决定准出。

## 1. 发现

### B1（Blocker）：失效的切片视图可通过 `len()` 读取，运行时漏报 V1

- 位置：`compiler/runtime/jrt.ts` 的 `len()`（约第 699 行）对 `View` 直接返回 `d.cells.length`，没有走 `viewCells()` 的 `buf.res.live` 检查；内建 `[]T.len()` 也走此路径（约第 1180 行）。
- R0 §1、§6 要求经失效视图访问报 V1。最小运行时探针：`rt.vec("i64", "probe")` → `rt.asSlice(v, "probe")` → `rt.dropValue(v, "probe")` → `rt.len(slice, "probe")`，实际返回 `0n`，而非 `STALE_REF`。
- Jenny 端到端探针（检查器正确报 `E0202_VIEW_INVALIDATION`，但参考执行返回 `pass`）：

```jenny
fn bad() -> i64 {
  var v: Vec<i64> = Vec.new()
  val s: []i64 = v.as_slice()
  drop v
  return s.len()
}
```

  `parseSource` 无解析错误，生成器无 unsupported，`drive` 输出 `{ kind: "pass" }`。此处 `s.len()` 是失效后对视图的读操作，参考执行漏掉违规路径，直接影响“拒绝且违例”与疑似误拒统计。应让切片的 `len()` 与 `text()` / `index()` 一样校验底层缓冲区，并补空切片和非空切片两组运行时及端到端回归。

### M1（Major）：未执行成功的单元被统计为“接受且干净”

- 位置：`compiler/tools/ref_exec.ts` 约第 66–85 行仅把 `violation` / `leak` 计为 bad，其余结果（包括 `unrunnable`、`illtyped`、`timeout`、`fault`，乃至空 outcomes）均计入 `acceptedClean`；`compiler/tools/fuzz.ts` 约第 189–224、310–335 行也只以同一 BAD 集合判断，并在 `unrunnable` 后中断该函数的其他驱动。
- `ref_exec.ts --details` 独立复跑显示 **11 个 accepted 单元的结果为 `unrunnable`，另 1 个为 `fault`**（如 `E0204-P1` 未定义名字 `m`、`E0320-N1` 的 `val` 解构不支持、`E0313-N1` 整数溢出）。这些均被包含在 E23 的“接受且干净 122”里，故“检查器接受且执行的 122 个”并不成立；至少 12 个没有干净完成执行。若一个单元多个函数，只要存在未执行成功的函数，也不能把整个单元当作已验证。
- 建议将 `pass` 与 `violation` / `leak` 之外的结果单列为“未验证”，从接受且干净、拒绝但未见违例、误拒率分母中剔除；空 outcomes 也须单列。相应更新 E23、E24 基线和准出报告的有效执行数量。

## 2. 独立复跑

| 项 | 结果 |
| :--- | :--- |
| `node compiler/tools/regress.ts`（Node v24） | **24/24**，E18 28、E19 类型检查 0 错误、E20 19、E21 14、E22 17、E23/E24 门禁均通过 |
| `node compiler/tools/ref_exec.ts` | 299 单元；函数/测试结果：pass 187、violation 18、unrunnable 13、leak 1、fault 1；输出“接受且干净 122”，但包含上述 11 + 1 非通过单元 |
| `node compiler/tools/fuzz.ts --n 5000 --seed 20261029 --show 2` | 新种子 3751 个有效变异体、1249 跳过、累计 80,207 步；接受 1785、健全性缺陷 0；拒绝 1966，疑似误拒 1195/1668（71.6%）。这些数字沿用待修的归类口径 |
| 独立性护栏 | `runtime/jrt.ts`、`backend/js/gen.ts`、`backend/js/run.ts` 均未 import `verify/` 或 `sema/`；仅差分编排 `backend/js/corpus.ts` import `sema/check.ts`，符合计划 §2 |
| 对抗探针 | 失效空切片的 `len()` 漏报已在直接 `jrt` 与 Jenny 端到端两层复现 |

## 3. 结论与范围

门禁全绿和另一随机种子的 0 缺陷是有限路径上的结果，不能抵消 B1 的具体漏报；M1 还使“接受且执行的 122 个”及疑似误拒率的证据口径不成立。**指标 6 保持未通过；M2b-1 计划状态不改为已准出。**本次没有复核 M2b-2 C99 后端或 vNext A9–A16。修复 B1、M1 并补回归、重算指标后应再次独立复验。

---

# 第二次复验（2026-10-29，R8 修复 `78ce38f` 之后）

只读核对修复 diff，复跑门禁，并重跑首轮探针与相邻路径探针。结论：**两项发现均已正确修复，M2b-1 独立复验通过（指标 6 达成）**。

## B1 复核：通过

- 修复方式：`jrt` 的 `len()` 对 `[]T` 视图改经 `viewCells()`（`compiler/runtime/jrt.ts`），与 `str` 视图走 `text()` → `liveText()` 同构；`viewCells` 同时是 `elemLoc`、`subSlice`、`probe` 的共用守卫，读长度、下标、子视图、驱动探查四条路径一致校验 `buf.res.live`，无其他绕过点（`push`/`pop`/`cap` 走 `vecOf`，亦校验）。
- 复跑首轮端到端探针：`drop v; s.len()` → `[STALE_REF]`（原 `pass`）；`s[0]` → `[STALE_REF]`；`for x in s` 体内 `v.pop()` → `[UAF]`；`s.push_str` 后 `str` 视图 `w.len()` → `[UAF]`。
- 回归锁定：`jrt_tests.ts` 新增“空 / 非空切片释放与重分配后读长度”（E18：28 → 29 通过）；`exec_tests.ts` 新增端到端三组（E20：19 → 20 通过）。

## M1 复核：通过

- `corpus.ts` 新增 `unitOutcome`：任一 `violation`/`leak` 为 `bad`；否则每个函数与测试至少一次 `pass` 才为 `clean`；其余（`unrunnable`/`illtyped`/`fault`/`timeout`/`fail`/无运行）为 `unverified`。
- `ref_exec.ts`：接受侧拆为“干净 93 / 未验证 29”，拒绝侧拆为“违例 19 / 疑似误拒 23 / 内存规则拒绝但未验证 2”，未验证单元在 `--verbose` 单列。账目闭合：93+29+19+23+2+10=176 可判单元，+vnext 113+解析拒绝 10=299，与复跑输出一致；首轮指出的 11 个 `unrunnable` + 1 个 `fault` 单元现均在未验证清单。
- `fuzz.ts`：同样三分类，`unrunnable` 后不再中断其余输入组；误拒率分母剔除未验证（本轮实测 `1141/1612=70.8%`）；`why` 原因计数输出（unrunnable 537、无运行 154、fault 47、illtyped 46、fail 12、timeout 2）。

## 复跑与文档一致性

| 项 | 结果 |
| :--- | :--- |
| `node compiler/tools/regress.ts` | **24/24**（E18 29、E20 20、E23/E24 按新口径基线） |
| `node compiler/tools/ref_exec.ts --verbose` | 干净 93、未验证 29、健全性缺陷 0、疑似误拒 23、拒绝未验证 2 |
| `node compiler/tools/fuzz.ts --n 5000 --seed 20261030` | 3796 个有效变异体、131,049 步；接受 1755（干净 1131、未验证 624）；**健全性缺陷 0** |
| 独立性护栏 | `runtime/`、`backend/js/` 执行路径无 `verify/`、`sema/` 导入；仅 `corpus.ts` 按差分用途引用 `sema/check.ts`（R8 未改） |
| 文档 | 准出报告标注原数字作废并按新口径重算；未验证占比与 `E0205` 覆盖局限写入 §6 局限；回测清单 E18/E20/E23/E24 基线同步 |

## 残留项（Informational，不阻塞准出）

- 接受的语料单元 29/122 与变异体约三分之一“未验证”（驱动构造不出函数值/泛型实参、参考执行未支持的构造）：口径修正后已从结论中剔除并在准出报告 §6 公开，属覆盖缺口而非缺陷，提高可执行覆盖留给后续切片。
- `as_str()` 作用于已失效 `str` 视图时返回失效视图本身、在使用处才校验：视图是描述符，不存在绕过校验的访问路径，符合 R0 惰性校验模型。
- `E0205` 在模糊中违例数仍为 0（驱动不调用返回的闭包），属已登记覆盖局限；定向用例 E22 已覆盖其后果。

## 结论

B1、M1 修复正确且带回归锁定；24/24 门禁、E23 新口径与新鲜种子（20261030）复跑均无健全性缺陷。**M2b-1 §7 指标 6 达成，M2b-1 准出**；后续阶段可按 `next_full_implementation_plan.md` 依赖参考执行底座。R6-F1、R6-F2 维持既有挂账（属规则缺口而非本次范围缺陷）。

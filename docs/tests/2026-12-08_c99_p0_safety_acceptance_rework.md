# T-20261208-c99-p0-safety 返工复核验收报告

- **任务**：`T-20261208-c99-p0-safety`（批次 `B-20261208-c99-p0-safety`）——C99-P0：运行期内存安全与静默错码全清零
- **验收线**：`claude-acceptance`，2026-12-08（返工复核轮）
- **验收对象**：`fcfae797`（返工实现 `4a7a5d0a`；相对上一轮验收对象 `f34033da`，编译器侧只改了 `context.ts`、`emit_stmt.ts`、`p0_safety_tests.ts` 三个文件；相对 merge-base `be03cdd7` 共改 37 个文件）
- **基线对照**：merge-base 只读副本 `/tmp/jenny_orch_export_md72Kf`
- **首轮报告**：[`2026-12-08_c99_p0_safety_acceptance.md`](./2026-12-08_c99_p0_safety_acceptance.md)（退回原因：P0-8 `promoteEscapingArenaViewGuards` 过度提升）
- **留出探针**：[`2026-12-08_c99_p0_safety_acceptance_probes/`](./2026-12-08_c99_p0_safety_acceptance_probes/README.md)（本轮新增 `r02/`、`d411/`）
- **结论**：**已验收**（带告知项：新登记基线既有 `D411`；fuzz GC 审计缺陷为已登记的基线既有 `D384`）

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 49 / 49 通过（复用 PREFLIGHT `4a7a5d0a` 实测；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=79 F=29 T=5 R=243 W=123 K=47 G=12`（与首轮相同，7 项 +0） |
| `impact_scan` | 可比文件 8742 个，预测外变化 0 |
| 新种子 fuzz | `401483003`：退出码 1，健全性缺陷 0 / 0，**GC 审计缺陷 1**，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | `401483004`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发 |

**fuzz `401483003` 的 GC 审计缺陷**：种子单元 `E0345/E0345-P105.jn`，变异“去掉类型标注”后检查器已拒绝（`rejected/audit`），`fuzz.ts` 绕过检查器强跑时报 `[GC_AUDIT_MISSED_ROOT] … scope[3].o`。主控基线重放判为**基线既有**（两侧都复现）。查台账，与 **`D384`** 是同一缺陷（同一种子单元、同一变异、同一未定型槽 `o` 接住 `own g`），已登记，这里只引用，不重复登记，不计入 `soundness_defects`。

## 2. 实施方数字核对

| 实施方自报（任务日志 §7.8） | 验收线核对 |
| :-- | :-- |
| `p0_safety_tests` 9 / 9（`sanitize=true bits32=true`） | `/tmp` 副本复跑：**9 / 9 通过，16.8 秒** |
| E49 11 / 11、tsc 0、`lower_import_guard` 37 / 37、regress 49 / 49、`impact_scan` 0、`patch_census` +0 | 与主控事实块一致 |
| `E0106-P17::good_arena_chain_mut_self` C99 ASan + 审计通过 | 复跑：返回 150，`LIVE_ALLOCS=0` |
| `h06_arena.jn` 3 / 3、`r01/` 5 / 5 | 复跑一致（见 §3） |

## 3. 留出探针复跑

C99 均以 `--sanitize=address,undefined,leak --rt-audit=alloc` 运行。

### 3.1 首轮探针（本轮提交）

| 探针 | 结果 |
| :-- | :-- |
| H01～H07 汇总入口（`h01_all` … `h07_all`，含 `h03/` 成员导入 / 模块限定 / `.jni` 配对） | `jrt` 与 C99 全部通过，0 活块、0 消毒器报错 |
| H08 `h08_stack32.jn`（`--target-bits=32 --all`） | `SUMMARY pass=2`，`LIVE_ALLOCS=0` |
| **R01** `r01/`（首轮退回的五格） | **5 / 5 通过，0 活块**（首轮：`r01_cond` / `r01_stmt` / `r01_arg` 误报 `Borrowed`，`r01_leak` `LIVE_ALLOCS=3`） |
| X01 `d410/` | 与基线、首轮一致（`D410` 仍开放，本单未涉及） |

### 3.2 本轮新增探针

| 编号 | 探针 | 本轮提交 | 基线 |
| :-- | :-- | :-- | :-- |
| R02a | `r02/` `ra`：视图绑定 `val v: []i64 = if p.get()?.kind > 0 { s1.get()? } else { s2.get()? }`，条件位对另一对象 `p` 的读借用**不应**被视图绑定接管（之后 `p.get_mut()` 应成功） | ✓（与 `jrt` 一致） | ✗ |
| R02c | `rc`：走 `else` 分支只锁 `s2`，`s1` 可写 | ✓ | ✗ |
| R02d | `rd`：循环体内 `match` 视图绑定，体内锁定、逐轮释放、循环后可写 | ✓ | ✗ |
| R02e | `re`：非视图绑定 `val n: i64 = (if …)[0]` 与非视图赋值 `m = (if …)[1]` 句末释放 | ✓ | ✓ |
| X02 | `d411/` `rb` / `rf`：内层块给**外层声明**的视图变量重绑（经控制流壳 / 直接 `v = s1.get()?`） | ✗（C99 提前释放，`jrt` 报 `Borrowed`） | ✗（同） |

X02 判断：不经控制流壳的直接重绑 `rf` 同样失败，而且基线 1:1 复现，所以根因是“赋值语句的守卫挂在赋值所在作用域，而不是被赋值变量的声明作用域”。这与本单 P0-8 的控制流壳提升不是同一根因，也不是本单引入。返工新增的赋值侧 `adoptViewBindingArenaGuards` 默认取当前深度，没有改变这一既有行为（同层重绑由 `r01_var_view_rebind` 锁住，正确）。已登记 **`D411`**（🔴 Major，开放），不计入本单 `soundness_defects`。

## 4. 撤回变异（`/tmp/acc_mut2` 副本，已删除）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| W1 | `adoptViewBindingArenaGuards` 置空（视图绑定不接管） | `P0_08` 变红（期望 730，实得 160）：原有 L0 视图保护格失效，说明接管机制被锁住 |
| W2 | `promoteEscapingArenaViewGuards` 不把守卫转为临时槽（去掉 `isTemp = true`） | `P0_08` 变红（`r01_cond_only` 退出码 99，`LIVE_ALLOCS=3`）：首轮回归被新格锁住 |

首轮 6 刀撤回变异覆盖的分支本轮未改，不重复。

## 5. 修法性质独立判定（本轮增量）

| 改动 | 判定 | 依据 |
| :-- | :-- | :-- |
| `promoteEscapingArenaViewGuards` 改为提升成外层**临时**守卫槽，且只匹配 `scopeDepth === fromDepth` | 根本 | 守卫寿命跟随值的去向：不进绑定就是语句级临时值，由 `emitTempDropsSince` 或循环条件每轮释放。没有按语法形状特判，4 个调用点共用同一函数 |
| `adoptViewBindingArenaGuards`（`ValStmt` / `VarStmt` / `=` 赋值，三值 `isViewType !== "no"` 才接管） | 根本 | 唯一入口在绑定点，deferred 按视图保守处理；R02a 证明无关借用不被误接管 |
| `emitBlock` 尾临时清理跳过 `scopeDepth < depth` 的已提升守卫 | 根本 | 嵌套壳逐层透传的必要条件，首轮探针 H06 嵌套 `if` 与 `r01_nested_if_bind` 佐证 |
| `FrameSlotRecord.isTemp` 改为可变 | 结构调整（可接受） | 槽位生命周期由 `scopeDepth` + `isTemp` 共同描述，与已有可变 `scopeDepth` 一致，没有新增平行表 |

首轮其余 9 项的判定不变（见首轮报告 §5），P0-8 现判为根本解决。`patch_census` 7 项 +0，没有新增 `TEMP(Txx)`。

## 6. 运行期夹具前置校验

新增的 `P0_08` r01 八格走 `assertDualPassInt`，其中 `buildAndRunC99Fn` 和 `runJrtFn` 都先断言 `prepareCheckedCoreProgram(...).totalErrors === 0`，经 `T11` 挂入 E49。

## 7. 台账、提案与待办收尾

- 交接单未点名需由本单关闭的台账条目（文中 `D96` / `D359` / `D142` / `D268` 都是规范裁定引用），不追加“已验收”轨迹。
- 本单不落地提案（交接单写“落地的提案：无”）。
- `docs/plan/todo.md` 中没有本单对应的 `- [ ]` 待办行，不改动。
- 台账只追加：本轮新增 `D411` 总览行与详情卡片；首轮新增的 `D410` 保持开放，未改动。

## 需留意事项（告知）

- **新登记 `D411`**（🔴 Major，开放）：C99 中，在内层块里给外层声明的视图变量重绑 arena 视图时，读守卫在内层块出口就释放，外层视图仍存活时同一切片 `get_mut()` 被放行，`jrt` 则报 `Borrowed`。基线 1:1 复现，非本单引入，与本单 P0-8 不同根因，建议在 `C99-3` 全量差分前排期。
- **`D410` 仍开放**（首轮登记）：`s.get()?[0..2]` / `head(s.get()?)` 派生视图守卫寿命在 `jrt` 与 C99 之间不一致，本轮复跑与基线一致。
- **fuzz `401483003` 的 GC 审计缺陷是已登记的 `D384`**（基线既有，检查器已拒的变异体绕过检查器强跑时未定型槽漏登记根），只引用，不重复登记。
- 首轮告知项仍有效：`(h.f)(4)` 的 `GC_EXPR_DUPLICATE_EMIT` 属 P1-G，已排入 `C99-P1b`；`inferFnValueTypeArgs` 是后端重推函数值类型实参的唯一定义，建议后续由前端记录实例化。

## 流程摩擦

无。

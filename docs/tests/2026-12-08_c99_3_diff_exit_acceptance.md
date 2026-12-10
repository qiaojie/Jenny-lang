# `T-20261209-c99-3-diff-exit` 独立验收报告（C99-3 双后端黄金差分 `E50`、v0.2 准出、关闭 `D407` / `D425`）

- **验收线**：`claude-acceptance`（编排批次 `B-20261209-c99-3-diff-exit`，`ACCEPTING`，2026-12-09）
- **验收对象**：`orch/T-20261209-c99-3-diff-exit` @ `75849a53`（实现提交 `150f9b2f`；验收 worktree 起点 `28ebd331`，其后仅批次 fuzz 种子登记）；对照 merge-base `144dde9a`（只读基线副本 `/tmp/jenny_orch_export_WPI4iO`）
- **文件名说明**：按编排提示词要求命名为 `2026-12-08_…`（实际验收日期 2026-12-09）。
- **宿主**：Linux `aarch64`（2 vCPU），`clang 21.1.8`；按用户裁定 `Q1 = A`，真 32 位原生运行与 Windows 全量差分不在本机范围。
- **结论**：**退回返工**（无健全性缺陷；核心修复合格，但新门禁 `c99_diff.ts` 有两处与交接单硬要求不符的放行口子，另有测试锁空转与台账 / 日志事实错误，见 §7 返工清单）

---

## 1. 主控门禁事实（直接采用编排事实块，未重跑）

| 项目 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 **50 / 50**（复用 PREFLIGHT `d2e83a1b` 分项；`E16x --full` 本次实跑通过；`E49` `c99_abi_lower_tests` 13/13，其 T10 串联 `tests/c99/domains_modules_tests.ts`，本单新增的 `D18`–`D21` 随之进常驻门禁；`E50` 通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=79 F=29 T=5 R=243 W=122 K=47 G=12`（与实施日志一致） |
| `impact_scan` | 可比 8814 个文件，预测外变化 **0**（预测：零诊断变化） |
| 新种子 `fuzz` | `1031843002`：健全性 0 / 0，GC 审计 0，R5b 0；`--gc-fault` `1031843003`：0 / 0，审计 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

## 2. 验收线补充实测（`/tmp` 副本，待验提交 `28ebd331`）

| 命令 | 结果 |
| :-- | :-- |
| `node tools/c99_diff.ts`（E50 默认档） | **exit 0**，`runtimeDiffPassed=75`、`compileOnlyDriverLimitPassed=4`、`exempt=0`、`failed=0`，30.71 s（`bits32_native=SKIP(arm64, codegen32_ok)`） |
| `node tools/c99_diff.ts --bits32` | **exit 1**，“显式指定了 --bits32，但当前宿主（linux/arm64）不支持 32 位原生编链”——符合 `Q1 = A` 失败关闭口径 |
| `--bogus` / `--fuzz-samples abc` | 均 **exit 2** |
| `node tests/c99/domains_modules_tests.ts`（E49） | **21 / 21** 通过（20.4 s） |
| `c99_diff.ts --full --fuzz-samples 100 --seed 1031843001`（无 `--sanitize`；跑在 2c 分支打了“命中即抛错”桩的副本上，桩全程未命中，等价于原代码） | **exit 0**，`759 / 92 / 8 / 0`，179.3 s——独立复现实施方的全量计数（实施方带 `--sanitize` 为 223 s） |
| `--full` 不带 fuzz（V9 / V10 两次变异副本） | `659 / 92 / 8 / 0`（= 759 − 100 个 fuzz 样本） |
| L2 抽测：空程序 `fn main() -> void {}` 非 Release 构建 | `size` 的 text 列 **2,392 B**、ELF 99,320 B（报告写 2,392 / 99,376）；`.text` 段本身 436 B，见 §7 R5 |

32 位：本机只能核对 `--bits32` 的失败关闭与 E50 的 `codegen32_ok` 标注；真 32 位原生运行、32 位 `P-40` 哈希微基准与 Windows 全量差分**未验**，按 `Q1 = A` 留待支持 32 位 / Windows 的宿主补跑补记。

## 3. 撤回 / 注入变异（`/tmp` 副本，测完复原；脚本见探针目录）

| 编号 | 变异 | 验证命令 | 结果 |
| :-- | :-- | :-- | :-- |
| V2 | 撤回 `emitFieldExpr` 窄化字段解包 | E49 | ✅ 变红：`D19` C 编译失败 |
| V3 | 撤回 `resolveLValueFrom` 可空左值解包 | E49 | ✅ 变红：`D21` `LVALUE_BAD_FIELD .x` |
| V4 | 撤回闭包显式捕获 `consumeValOwnership`（`E0345-P63` UAF） | E49 | ✅ 变红：`D21` ASan 报错 |
| V6b | `emit_pat.ts` 整文件换回基线 | E49 | ✅ 变红：`D18` `PAT_VARIANT_UNRESOLVED` |
| V8 | `mono.ts` 整文件换回基线 | E49 + `--full --filter E0345-P123` | ✅ 双变红：`D18` `UNKNOWN_STATIC_CALL S.mk`；`E0345-P123` “无法解析具体关联类型投影 `Holder.Full`” |
| V7 | 删 `marshalAndHandoffCallArgs` 两阶段 `__jn_gc_guard_upgrade` | `c99_diff --filter G4:03` + E49 | ✅ 变红：首个分叉 `kind=gc_guard jrt.seq=21 (03_guard_ka_kb.jn:32:17)`，`jrt=8 vs c99=6`；`D20` 变红 |
| V12b | `rt_gc.c` 漏存影子槽 0（真漏根） | `c99_diff --filter G4` | ✅ 变红：`04_cyclic_stress` `GC_AUDIT_MISSED_ROOT`（由运行期审计拦下） |
| V1 | 撤回 `emitCallExprInner` 2c 窄化接收者解包 | E49、`--full`（含 100 fuzz）、G4:01、`h06` | ⚠ 全绿；改成“命中即抛错”的桩后 E49、全量差分、`h06` 都**从未命中**——这是不可达的防御分支，不是 01 夹具的实际修复点（实际由 `emitIdentExpr` 解包） |
| V5 | 把 `for_unique_iter` 守卫强制成 `RESERVE` | E49 | ⚠ 全绿：`D20-3` 用 `[2]String`，中立层判定无需守卫，`bagGuards` 为空，`every(...)` 空真。基线旧代码对已登记守卫本就给 `READ`（`h07` 在基线上也是 `Read`），所以本单这处改动行为中性，但声明的回归锁是空的 |
| V10 | 删 `C99CodegenCtx` 构造里的 `installNameTable` | `--filter E0114-P16`、`--full` | ⚠ 全绿（`--full` 659/92/8/0）；基线 CLI 跑 `E0114-P16` 本来就通过，污染只在 `c99_diff` 同进程先跑 `jrt` 时出现，真正起作用的是工具侧补载配对 `.jni` |
| V9 | 撤回 `sema/type_subst.ts` `tryResolveConcreteAssocProj` 配对 impl 去重（任务日志未记载） | `--full` + E49 | ⚠ 全绿，无锁、无记录 |
| **V11** | 在 `C99CodegenCtx` 对 `E0207-P1`（E50 常驻抽样用例）注入 `C99UnsupportedError("…", "v0.3", …)` | `c99_diff --filter E0207-P1` | ❌ **exit 0**，`exempt=1 failed=0`，JSON 记 `exempt: "v0.3: INJECTED inject"`；`--full` 下 `E0207-P1/P10/P11/P15` 4 条 DRIVER_LIMIT 用例全部记为 exempt。真实的 C99 生成失败被门禁放行 |
| **V12a** | `rt_gc.c` 不再向黄金流发射非空 `gc_shadow set`（只保留清槽） | `c99_diff --filter G4` | ❌ **18 / 18 全绿**：规则表第 7 类写的“安全点活根覆盖”没有实现，`gc_shadow` 只比了 `push/pop` 与 `fnName`，`set` 事件不做跨后端比对 |

## 4. 五维留出探针（`docs/tests/2026-12-08_c99_3_diff_exit_acceptance_probes/`）

| 编号 | 维度与写法 | 待验 | 基线 |
| :-- | :-- | :-- | :-- |
| H01 | 本地别名：`A.mk()`、`A { v: … }`，在 `impl S` 体内 `A.mk().v + A.K` | ✅ | — |
| H02 | 成员导入 `import hp.m1.{AliasS}` + 本地 `type AZ = AliasS` / `type L = m1.Item` 改名后 `AZ.mk(1)`、`L.TAG`（规范 `R14` 无 `import … as`，以本地别名代替改名） | ✅ | ❌ `UNRESOLVED_IDENT AZ` |
| H03 | 模块限定 / 别名链：`Z2.mk(8)`（`Z2 = Z = m1.AliasS`）、`m1.ColA.Val(9)`、`match … { m1.ColA.Rec { x } -> x }`、`raise m1.ErA.Code(5)` 与 `match e { m1.ErA.Code(k) -> k }` | ✅ | ❌ |
| H03b | **别名记录变体构造** `C.Rec { x: 9 }`、`raise EA.Rec { code: 7 }`、`m1.ColA.Rec { x: 12 }` | 检查器误拒（`E0345` / `E0203`） | 同码同位置 → **基线既有，登记 `D435`** |
| H04 | 同名异源：本地 `struct Item`（`mk` 加 1000、`TAG = 99`）与 `m1.Item` 并存 → `Item.mk(1).v == 1001`、`AZ.TAG == 11`；局部绑定遮蔽类型名按 `E0316` 拒绝（规范既定） | ✅ | ❌ |
| H05 | 泛型函数体内别名路径头 `fn gen<T: TrivialCopy>(t: T) -> i64 { return Z2.mk(4).v + L.TAG }` | ✅ | ❌ |
| — | 合计：C99 返回 `1092`（= 1 + 8 + 77 + 5 + 1001，手算一致），ASan / UBSan / LSan 零报错，`live_allocs = 0` | ✅ | ❌ |
| H06 | 窄化可空只读访问 11 个函数（`String?` 作实参、`i64?` 算术、嵌套字段、元组 `t.p0`、`bool?` 小生境、`char?`、`enum?`、`heap? S` / `gc? S` 自动解引用调方法、`null` 分支、`String?.clone()` 返回） | ✅ 全部与手算一致，消毒器零报错 | 8 个失败关闭（`opt<…>.get` / `.len` 不支持、C 编译失败、`PAT_VARIANT_UNRESOLVED`） |
| H07 | `for x in bag.items`（`Vec<heap Node>`，真正登记守卫） | 双侧仅 `Read`（C99 1 次，`jrt` 2 次，粒度差异即 `D434`） | 基线 C99 同为 `Read` |

另：检查器把窄化后的位置整体冻结（写入 / `own` / 重赋值报 `E0202`），所以“窄化后原位修改再读回”只能经 `gc?` / `handle(own)?` 间接做，E49 `D19` / `D21` 已覆盖；本节探针只覆盖只读形态。

## 5. 修法性质独立判定

| 项 | 判定 | 依据 |
| :-- | :-- | :-- |
| `D407` 别名路径头 | **根本** | 中立层 `sema/type_subst.ts` 单一入口 `extractStaticTypePathWithKey` / `resolveStaticTypePathHead`，`mono.ts`、`emit_expr.ts`、`emit_pat.ts` 共用，无平行表；V6b / V8 精准变红；H01–H05 通过 |
| 窄化可空解包（`emitIdentExpr` / `emitFieldExpr` / `resolveLValueFrom`） | **根本** | 按 `e.ty` 是否已窄化统一解包、保留原位地址；V2 / V3 变红；H06 通过 |
| 2c 接收者解包 | 防御性死分支（无锁） | V1 打桩全程未命中；日志把它写成 01 夹具修复点，与事实不符 |
| 两阶段 `__jn_gc_guard_upgrade` | **根本** | 四类入口在实参求值后、调用前按进入序升级；V7 在 G4 与 E49 双变红 |
| `for_unique_iter` 按 capabilities 推导模式 | 行为中性重构 | 基线已发 `Read`；`D20-3` 断言空转（V5） |
| 闭包显式捕获 `consumeValOwnership`（`E0345-P63`） | **根本** | V4 ASan 变红 |
| `installNameTable` / 配对 impl 去重 | 未证实的防御措施 | V10 / V9 撤回后全量仍全绿；去重改动任务日志未记载 |
| `mono.ts` 枚举记录变体头（`E0345-P123`） | **根本** | V8 变红 |
| `R03` / `R08 §2.6` / `P-01 §4.1` 回填 | 与已拍板 `REM-Q1 = A`、`D425 Q2 = A` 一致 | `R03` 的上限 64 与 `mono.ts` `maxDepth ?? 64` 一致；未改四大真值源 |
| `TEMP(` | 无新增 | — |

## 6. 台账、提案与种子核对

- `D407` / `D425`：总览短状态更新为“已修，待独立验收”，详情卡片只在状态轨迹末尾追加，未改写既有内容 ✅。因结论为退回返工，**本轮不追加“已验收”**。
- 新登 `D431`–`D434`：号来自 `ledger_seq`，总览与卡片一一对应 ✅；但 `D431` 复现写的 `compiler/tests/gc/golden/01_rc_immediate_and_copy.jn` 与 `D433` 复现写的 `02_weak_upgrade_and_drop.jn` **在仓库中不存在**；`D434` 写“已由 `E49 D20` 回归锁死”，复现指向的 `extra.jn` 实际不登记 `for_unique_iter` 守卫（V5 / H07）。
- 提案 `P-12` / `P-04` / `P-01` 卷首与总表改为“实施完成，待独立验收”✅；本轮不追加“已验收”。
- `D428` / `D429`：全量差分与 100 个 fuzz 样本未撞出分歧，按交接单不强制改动 ✅。
- `EXPLICIT_EXEMPTIONS`：6 条显式（`import c` 3 条、`E0305-P3`、`E0318-P1`、`E0345-P12`）+ 2 条按前端 `E0109` 自动豁免（`E0112-P1`、`W0302-P1`，两者用例头均为 `expect: E0109`）。`E0318-P1` / `E0345-P12` 不在交接单 §2.2 #4 列举的清单里，但它们引用磁盘上不存在的外部模块类型，两个后端都不可能执行或编译，判为合理排除（告知项）。真正的问题是代码里另有**两条隐式豁免路径**（V11）。
- 新登记：**`D435`**（检查器对别名记录变体构造误拒，🟡 Minor，基线既有、范围外，不计 `soundness_defects`）。

## 7. 返工清单（退回返工）

1. **R1（`c99_diff.ts` 豁免必须失败关闭，交接单 §2.2 #4 / FC-11）**：G5 DRIVER_LIMIT 分支捕获 `C99UnsupportedError` 且 `phase ∈ {v0.3, v0.4}` 时自动记 `exempt`，前端报 `E0109*` 时也自动记 `exempt`。改为：只有用例 ID 在 `EXPLICIT_EXEMPTIONS` 里才可豁免；`E0109` 自动豁免限定为用例头 `// expect:` 含 `E0109` 的用例（或把 `E0112-P1`、`W0302-P1` 显式列入白名单）；其余一律 `fail`。在汇总里断言“实际 exempt 集合 ⊆ 显式白名单 ∪ expect-E0109 集合”。用 V11（向 `E0207-P1` 注入 `C99UnsupportedError(v0.3)`）自证 E50 默认档变红（exit 1）。
2. **R2（`gc_shadow` 跨后端比对按规则表落实，交接单 §1 #1“13 类逐条比对”）**：规则表第 7 类写了“安全点活根覆盖”，代码没有实现，非空 `set` 事件不做跨后端比对（V12a 全绿）。补上：在双方共同落点（如共同 `gc_safepoint_audit` 或帧 `pop`）按 objId 双射比较 `jrt` 非空槽集合 ⊆ C99 非空槽集合，或逐帧比较非空 `set` 的 objId 多重集；被过滤的条数照常计入 `filterCounts`。用 V12a 自证 G4 变红。确实做不到时，不得在规则表里写成已实现，改为如实写明只比 push/pop 并说明理由。
3. **R3（`E49 D20-3` 测试锁空转）**：把 `for_unique_iter` 子用例改成会登记守卫的形态（如 `h07`：`struct Bag { pub items: Vec<heap Node> }`，`items: own v`），断言 `bagGuards.length >= 1`、全部 `mode === "Read"` 且没有 `upgrade`；用 V5（强制 `RESERVE`）自证变红。
4. **R4（台账事实订正；`D431`–`D434` 为本单新增卡片，合入前可直接订正）**：`D431` 复现改为真实夹具（如 `compiler/tests/golden_events/gc/02_composite_drop_hook.jn` / `04_fallback_sweep_cycle.jn` 的 `inst` 析构）；`D433` 复现改为真实夹具（`04_fallback_sweep_cycle.jn` 第 42 行 `w.upgrade()` / `01_lifecycle_shadow_weak.jn`）；`D434` 的“已由 `E49 D20` 回归锁死”与复现在 R3 完成后按实际锁订正。
5. **R5（任务日志与 L2 报告如实订正）**：
   - §10.1 第 2 项：2c 接收者解包分支不可达（V1 打桩未命中），删除该分支，或改记“防御性、无锁”，不得写成 01 夹具的修复点；
   - 第 5 项：`installNameTable` 撤回后全量仍绿（V10），基线 CLI 本就通过 `E0114-P16`，如实写明污染只发生在 `c99_diff` 同进程、实际修复是工具侧补载配对 `.jni`；补记未登记的 `sema/type_subst.ts` `tryResolveConcreteAssocProj` 配对 impl 去重（说明动机并加锁，或撤回）；
   - L2 报告把“`.text` 代码段”改为“`size` text 列（含 `.text` / `.rodata` 等只读段）”，或改报 `size -A` 的 `.text` 段（空程序为 436 B），百分比按新口径重算。

**返工判断**：`kind = local_fix`（R1 / R2 在 `c99_diff.ts` 内局部修复，R3 补锁，R4 / R5 文字订正），非同一根因（首轮），清单可照做 → `auto_rework_ok = true`。

## 需留意事项（告知）

1. **新登记 `D435`**（🟡 Minor，基线既有、范围外）：检查器把别名记录变体构造 `C.Rec { x: 9 }` 误报为 `E0345`，把 `raise EA.Rec { code: 7 }` 误报为 `E0203`；模块限定别名同样误拒。元组 / 无载荷变体与模式头经别名均正常。不计入本单 `soundness_defects`。
2. **32 位与 Windows 未验**（`Q1 = A`）：本机只核对了 `--bits32` 失败关闭（exit 1）与 E50 `codegen32_ok` 标注；真 32 位原生运行、32 位 `P-40` 哈希微基准与 Windows 全量差分须在对应宿主补跑补记，之前不得宣布双平台准出。
3. **白名单口径**：`E0318-P1`、`E0345-P12`（引用不存在的外部模块类型）不在交接单 §2.2 #4 列举的清单里，判为合理排除；`vnext: true` 的 5 条历史用例都已直接跑通，没进白名单。
4. **`for_unique_iter` 改动行为中性**：基线已发 `Read`，本单只是改成按中立层 capabilities 推导，不改变产物。

## 流程摩擦

无。

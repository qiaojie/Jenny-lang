# T-20261202-builtin-prep-1 独立验收报告（Builtin-Prep-1）

- **验收线：** `claude-acceptance`，2026-12-03
- **验收对象：** 合并提交 `86b9ba94`（`orch/T-20261202-builtin-prep-1` 合入 `develop` `788c23af`）；验收 worktree 起点 `a030b7ab` 比它只多一笔主控 fuzz 种子登记
- **基线：** merge-base `788c23af`（只读导出副本 `/tmp/jenny_orch_export_qmDm8V`）
- **交接单：** [`T-20261202-builtin-prep-1.md`](../handoff/T-20261202-builtin-prep-1.md)；**任务日志：** [`T-20261202-builtin-prep-1.md`](../log/tasks/T-20261202-builtin-prep-1.md)
- **留出探针：** [`2026-12-02_builtin_prep_1_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_builtin_prep_1_probes/README.md)
- **结论：已验收**（回执 `PASS_WITH_NOTES`：本单修复合格；另登记 1 条范围外、基线既有的测试工具假阳性 `D364`）

## 1. 本单做了什么（摘要）

1. **整数位操作与安全 `abs`（关 `BG4`）**：8 个定宽整数新增 6 个位计数方法（返回 `isize`）和 `rotate_left` / `rotate_right(n: u32)`；4 个有符号定宽整数新增 `checked_abs` / `wrapping_abs` / `saturating_abs` / `unsigned_abs`。`isize` / `usize` 通过 `@builtin(target_alias)` 自动继承，新文件 `sema/builtin_target_alias.ts` 是伴随类型映射的单一定义处：`isize.unsigned_abs()` 返回 `usize`，32 位展开时 `usize` 的移位 / 旋转参数仍保持 `u32`。
2. **浮点 IEEE 754 数学原语（关 `BG5`，Q1 = A）**：`f32` / `f64` 共 29 个方法（不含 `signum`）。`jrt` 修了三处旧偏差：`round` 改为 `roundTiesToAway`，`min` / `max` 改为 `minNum` / `maxNum`，`clamp` 在 `!(min_val <= max_val)` 时报 `CONTRACT_VIOLATION`；`f32` 结果统一用 `Math.fround` 窄化。`clamp` 的前置条件经 `builtin_precond_hosts.ts` + `builtinPreconditionEntries` 新增的 `float_le` 规则从真值源生成，只对 `f32` / `f64` 宿主识别（失败关闭）。连带修了 `gen.ts` 对字段、下标、链式接收者的 `f32` `scalarHint` 透传。
3. **`Vec.extend_from_slice` 与 `D338` 前半（推进 `BG6` 后半、`D338` 前半）**：`vec.jni` 新增 `impl<T: NonView + Clone> Vec<T> { extend_from_slice }`。`decl_check/bounds.ts` 新增唯一入口 `checkBuiltinSigBounds`，接入 `call_sig.ts` 的 5 个内建调用出口（自由内建函数、实例方法、关联函数、类型集方法、类型集关联函数），并替换 `check.ts` 里 `Range` `INT_SET` 的两处硬编码。`jrt` 的 `extendVecFromSlice` 先逐个克隆到暂存区（带 GC 暂态根），全部成功后才原子切换缓冲；克隆中途故障时，按逆序析构已克隆的副本，原 `Vec` 不变。
4. 规范 `core/01 §1.3`、`surface/03 §2`、`next/10` 与 `builtins*.gen.ts` 同批切换；清理了 `gc_rt.ts` 里 `VecDeque` / `HashMap` / `LruCache` 的死分支。

## 2. 门禁实测（主控在合并后导出副本上实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | **45 / 45 通过**；`E16x` 2901 条 × 6 遍差异 0 |
| `regress --catalog` | 一致 |
| 关键分项 | `E1`/`E2`/`E3`/`E26` 零漂移（内建 56 类 / 3 错误 / 50 常量 / 511 方法）；`E16` 2901 条 run 2879/2879；`E18` 138 passed；`E19` tsc 0；`E20` 163 passed；`E23` 接受且干净 608、健全性缺陷 0/0；`E24` 接受 120、缺陷 0/0；`E40` 63 文件 0 绕过；`E42` 120/120、198/198 |
| `patch_census` | 合计 `67 / 27 / 9 / 277 / 125 / 41 / 10`。验收线另在基线副本单独实测，合计相同，**差量全 0**，与实施日志一致 |
| `impact_scan` | 可比 7380 个文件，**预测外变化 0 处** |
| 新种子 fuzz | 种子 `598707001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（改动未触及 `formal/` 触发路径） |

**实施方数字核对**：任务日志报告的 `E16` 2901 / 2879、`E18` 138、`E23` 干净 608 / illtyped 331 / 非内存 1073，与主控合并后实测一致。实施方的 `E20` 160 与 `E23` “拒绝且违例 282”是合并前的数字；合并后分别为 163（并入 `S2.8-1` 的 3 组）和 283（`S2.8-1` 新增 `A6-N4`），差值都来自基线新带入的内容。`impact_scan` 0、`patch_census` 差量 0 与主控结果一致。未发现把未跑项写成实测的情况。

## 3. 撤回变异（`/tmp/bp1_acc` 副本，每刀单独做、做完恢复）

验收线自己做了 5 刀，与实施方 M1～M4 的位置不同。

| 编号 | 撤回内容 | 跑什么 | 结果 |
| :-- | :-- | :-- | :-- |
| V1 | 注释掉 `call_sig.ts:517` 实例方法出口的 `checkBuiltinSigBounds` 调用 | `spec_corpus --only=E0515` | **红**：run 123/127，`E0515-N74`～`N77` 均“缺 E0515” |
| V2 | `floatMinNum` 遇左侧 `NaN` 改为返回 `a`（即退回返回 `NaN`） | `exec_tests.ts` | **红**：`exec_tests.ts:9675`（#159 BG5 用例）`'fail' !== 'pass'` |
| V3 | `extendVecFromSlice` 故障路径不再调用 `dropDetachedCells` | `exec_tests.ts` | **红**：“克隆故障回滚后必须 0 泄漏（M3）”，报 `LEAK inst Ordered` / `LEAK box i64` |
| V4 | `builtin_target_alias.ts:53` 关闭伴随映射（`allowCompanion` 恒假） | `jrt_tests.ts`、`builtin-check` | **红**：“BASE_BUILTIN_INDEX isize.unsigned_abs decl 返回类型必须为 usize”；`builtin-check` 报 `builtins.gen.ts` 与真值源不一致 |
| V5 | `rotate_left` 去掉 `& (bits - 1n)` 取模 | `exec_tests.ts` | **红**：`assert 失败 @builtin_prep1_int_bits.jn:25:3` |

`clamp` 的 `CONTRACT_VIOLATION` 有两道独立防线：真值源生成的 `float_le` 前置检查，以及 `jrt` 方法体里的 `!(lo <= hi)`。所以单撤其中一处不会变红。这是设计上的纵深防御，不是漏测；实施方的 M2（`round`）已锁住方法体。

## 4. 五维留出探针

跑法：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-02_builtin_prep_1_probes/run_probes.sh <仓库根>`。待验副本 **37 / 37 符合**；基线副本 7 / 37 符合（其余是新功能在基线不存在，报 `E0339` 未知方法等，属预期）。

| 编号 | 维度 | 内容 | 期望 | 待验实测 | 基线实测 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | 本地 | `Vec<S<UniqueNoClone>>`，`S<T>` 只有 `impl<T: Clone> Clone`（交接单核查要点，按第 0 步补充改用 `UniqueNoClone`） | `E0515` ×1 | ✅ | `E0339` |
| H01p | 本地正例 | `Vec<S<Point>>`（用户 `Clone` 让 x×10，可区分）、`Vec<S<i64>>`、`Vec<String>` 深拷贝后清空源、空切片追加 | 0 诊断；run pass；`--gc-audit=stress` pass | ✅ | — |
| H02 / H02p | 成员导入 + 别名 | `import pkga.{NoClone}` + 本地 `type NV = Vec<NoClone>`；正例 `import pkga.{Pt}` + `type PV`，跨包 `Clone` 为 x+1 | `E0515` ×1 / run pass | ✅ / ✅ | `E0339` / — |
| H03 / H03b / H03p | 模块限定 | `Vec<pkga.NoClone>`；跨包别名 `pkga.NcVec`；正例 `Vec<pkga.Pt>` | H03、H03b 各 `E0515` ×1；H03p run pass | ✅ | `E0339` |
| H04a | 同名异源 | 用户结构体自有方法 `extend_from_slice(mut self, src: []UniqueNoClone)` | 0 诊断，run pass（不受内建约束影响） | ✅ | ✅ |
| H04b / H04c | 遮蔽成对 | 泛型形参 `NoClone` 遮蔽外层同名结构体 / 改名 `T` | H04b 只报 `E0316`（规范禁止遮蔽），不得叠报 `E0515`；H04c 0 诊断 | ✅ / ✅ | H04b 多报 `E0339` |
| H04d | 泛型形参 | `fn ext<T: NonView>` 体内 `extend_from_slice` | `E0515` ×1 | ✅ | `E0339` |
| H05 / H05n | `.jni` / `.jn` 配对 | 蓝图 `T: NonView + Clone` 的实现体 / 蓝图只有 `T: NonView` 的实现体 | 0 诊断 + run pass / `E0515` ×1 | ✅ | — / `E0339` |
| H06a / H06b | FC-4 去叠报 | `Range<char>` 的 `for _ in r.iterate()` / `for _ in r` | 各**只报 1 个** `E0515`；行列与基线相同（5:13） | ✅ | ✅（同位置） |
| H06c | 宿主约束正例 | `Range<u8>` 迭代、`0..=2`、`Range<char>.contains`（`Ord` 是宿主约束，不是方法层额外约束） | 0 诊断，run 计数 33 | ✅ | ✅ |
| H07 | 闭包体 + 字段接收者 | `h.items.extend_from_slice`；闭包体内 `Vec<UniqueNoClone>` 追加 | `E0515` ×2 | ✅ | `E0339` ×2 |
| H08 | 整数运行 | `(-1i8).count_ones()==8`、`leading_zeros()==0`；`i8.MIN` 的 4 个 abs；`u8 0x81` 旋转 1 / 8 / 17 位；`u64` 旋转 65 位；`i64.MIN.unsigned_abs()`；`isize.MIN.unsigned_abs() == isize.MAX.as<usize>() + 1`；`usize.rotate_left(u32)` | run pass | ✅ | — |
| H09 | 浮点运行 | `±0.0` 的 `min` / `max` 双向顺序、`is_sign_*`；`(-2.5).round()==-3.0`；`(-0.2).round()` 保留负零；`0.49999999999999994.round()==0`；`NaN.min / max`；`NaN.clamp` 返回 `NaN`；`(-0.0).clamp(0,1)` 保留负零；`copysign` / `fract` / `powi` / `exp2`；`f32` 经字段 / 下标 / 函数返回链式接收者调用 `sqrt().to_bits()==0x3FB504F3` | run pass | ✅ | — |
| H09c | `clamp` 违约 | `f64` 反序区间、`f64` `NaN` 下界、`f32` `NaN` 上界、`f32` 字段接收者反序 | 4 个函数都报 `CONTRACT_VIOLATION` | ✅ | — |
| H10a～d | 签名 | `isize.unsigned_abs()` 赋给 `isize`；`usize.rotate_left` 传 `usize`；`u8.checked_abs()`；`u64.count_ones()` 赋给 `u32` | `E0345` / `E0345` / `E0339` / `E0345` | ✅ | — |
| H11 | 自别名 | `v.extend_from_slice(v.as_slice())` | 记录现行结论：`E0106`（同一调用中已被 `mut` 借用，不能再只读借用），静态拒绝 | `E0106` | — |

没有发现本单引入的漏报、误报或健全性缺陷。

## 5. 修法性质（独立判定）

| 修复项 | 判定 | 依据 / 规则唯一定义处 |
| :-- | :-- | :-- |
| `D338` 前半：内建泛型约束校验 | **根本** | `bounds.ts` `checkBuiltinSigBounds` 是唯一定义处；它从 `BASE_BUILTIN_INDEX.decls` 读取宿主自身约束并做差，只查方法层额外约束（第 0 步补充 3），约束展开走 `extractBounds`（`E40` 守卫 0 绕过）。`check.ts` 的两处 `Range` `INT_SET` 硬编码已删，改走同一入口，没有按语法形状特判，也没有平行表 |
| `isize.unsigned_abs -> usize` | **根本** | `builtin_target_alias.ts` 是唯一定义处，`builtin_sync.ts`（生成物）和 `builtin_index.ts`（decl）共用；伴随别名从 `target_alias` 表按“同字长、异符号”查找，没有按方法名特判；替换位置以 64 位源声明为锚，满足第 0 步补充 FC-5 |
| 浮点 `round` / `min` / `max` / `clamp` / `f32` 窄化 | **根本** | `jrt.ts` 的 `floatRoundTiesToAway` / `floatMinNum` / `floatMaxNum` / `floatCopysign` / `floatSignBit`；`clamp` 的前置条件由 `.jni` `requires` 经 `float_le` 规则生成 |
| `gen.ts` `f32` `scalarHint` 透传 | **根本**（同源连带） | 改为优先读检查器定型 `tyOf(c.target)`，旧的语法推断只作兜底 |
| `Vec.extend_from_slice` 异常安全 | **根本** | `jrt.ts` `extendVecFromSlice`：先暂存再提交，故障时逆序析构；V3 撤回后泄漏审计变红 |
| `gc_rt.ts` 死分支清理 | 清理（交接单授权） | 前端已无这三个白盒容器，删除后 `E44` / `E18` 全绿 |

全单没有新增 `TEMP(`。

## 6. 台账与提案收尾

- `builtin_gaps.md`：`BG4`、`BG5` 总览改为“已验收”，详情卡片状态轨迹追加“已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance.md）”。`BG6` 只追加“后半已验收”，前半 `arena` `slice_range` 归 `Builtin-Prep-3`，条目保持开放。
- `compiler.md`：`D338` 追加“前半已验收”，后半可变下标归 `Builtin-Prep-3`，条目保持开放。新登记 `D364`（见 §8）。
- 实施方对台账的改动都只是追加，或更新总览短状态。
- 提案 `P-37`：本单只是 3 步中的第 1 步，交接单写明全案状态翻转留到第 3 单，本单不改提案状态行。

## 7. 合并解冲突清单

验收前，验收线把 `develop` `788c23af`（含 `T-20261202-s2-8-1-audit-next07` / `S2.8-1`）合入本单分支，生成合并提交 `86b9ba94`。

| 文件 | 冲突原因 | 取舍 |
| :-- | :-- | :-- |
| `compiler/tests/runtime/exec_tests.ts` | 两边都在文件末尾、`console.log` 之前追加：本单追加 #158～#160 三个 `test(...)`，`S2.8-1` 追加 `import { runS28BypassTests }` 与挂载调用 | 取并集：本单 3 个用例在前，`S2.8-1` 的挂载在后（`import` 在 ES 模块中会提升，位置不影响）。合并后实测 163 passed |
| `docs/design/specs/tests/regression_catalog.md` | 两边都改了 `E14`～`E24` 相邻行，git 把它们并成两个冲突块 | 逐行比较三方：`E14` / `E15` 只有基准改，取基准；`E16` 只有本单改，取本单；`E21` / `E22` 两边相同；`E20` / `E23` / `E24` 两边各加了一条实测记录，两条都保留，本单那条标为“合入 develop 前的任务分支实测”，`E20` 另补合并后实测“163 通过” |

合并后四项 `*-check` 一致、`tsc` 0 错误；主控在合并提交上跑的 `regress --full --with-cli` 与 `--catalog` 全部通过。

## 8. 需留意事项（告知）

1. **新登记 `D364`（基线既有、范围外、不计入本单 `soundness_defects`）**：实施方用批次种子 `598707000` 跑 fuzz 时报了 1 例类型缺陷（`E0339-P54` 变异后变成 `replace(mut a)`）。验收线核实：把该变异写成真实包程序，用真实 `jenny check` 检查，基线与待验副本都报 `E0346_ARG_COUNT_MISMATCH`。所以这是 fuzz 包装丢了包上下文、`std.mem` 导入被当作未装载外部导入放行造成的**测试工具假阳性**，与 `D253` / `D270` 同族，已领号登记。主控种子 `598707001` 未命中。
2. **回归目录的合并后数字**：`regression_catalog.md` 的 `E23` / `E24` 现在并列着两单各自在合并前的实测。合并后主控实测为：`E23` 接受且干净 608、拒绝且违例 283、illtyped 331、非内存 1073；`E24` 接受 120（干净 89 / 未验证 31）、拒绝 577。验收线可写范围不含规范目录，所以未改目录行；建议下次碰 `regression_catalog.md` 的任务或波次出口时更新。
3. **自别名 `v.extend_from_slice(v.as_slice())` 被静态拒绝（`E0106`）**：现行借用规则下属于保守拒绝；`jrt` 侧的自别名安全只在 `--unchecked` 路径上有意义（`jrt_tests` FC-9 已覆盖）。如果以后希望放行这种写法，要单独提出。
4. **`checkBuiltinSigBounds` 的类型实参定位**：方法层类型形参找不到时，会退回按 `typeParamBounds` 键的顺序取实参。现在所有带约束的内建签名都只有单个 `T`，结果正确；以后如果内建方法出现多个带约束的类型形参（例如 `HashMap<K, V>` 的方法层约束），需要复核这个对应关系。
5. **位计数返回类型从 `i64` 改为 `isize`**：这是按 `P-37` 的统一签名。64 位下 `i64` 与 `isize` 互相兼容，`impact_scan` 0 变化；32 位目标落地时需要关注。

## 9. 流程摩擦

无。

## 10. 结论

**已验收。** 交接单完成标准逐项满足：`impact_scan` 预测外 0、四项 `*-check` 零漂移、`regress --full --with-cli` 45/45、`--catalog` 一致、fuzz 0/0。验收线 5 刀撤回变异全部变红，37 个留出探针全部符合。本单没有健全性缺陷。范围外的 `D364` 已登记，不阻塞本单。

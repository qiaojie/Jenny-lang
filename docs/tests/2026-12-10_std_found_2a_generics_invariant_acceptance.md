# `T-20261210-std-found-2a-generics-invariant` 独立验收报告（`Std-Found-2a` 泛型、结构体不变式与类型集清障 8 项）

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-2`，`ACCEPTING`）
- **验收对象**：`004608ad`（相对 merge-base `93d8445c` 改动 47 个文件；代码提交 `2961248a`、`a38d3ed0`，预检前合并基准 `ef3346c0`）；验收 worktree 起点 `b5f7712a` = `004608ad` + 主控登记 fuzz 种子
- **交接单**：[`docs/handoff/T-20261210-std-found-2a-generics-invariant.md`](../handoff/T-20261210-std-found-2a-generics-invariant.md)；**任务日志**：[`docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md`](../log/tasks/T-20261210-std-found-2a-generics-invariant.md)
- **用户裁定**：`Q1 = A`（`jrt` 与 C99 默认只跑入口模块自身蓝图测试，保留全依赖开关），[决策单](../orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md)
- **留出探针**：[`2026-12-10_std_found_2a_generics_invariant_probes/`](./2026-12-10_std_found_2a_generics_invariant_probes/)（`run_probes.sh [<compiler 根>]` 一键复跑；`dual.ts` 在进程内跑 `check` → `jrt` 取返回值 → C99 编译运行取标准输出，三者同屏对拍）
- **结论**：**退回返工**（8 项主体修复经五维探针与撤回变异核实正确；但 `D418` 的 C99 连带织入引入 1 处 `jrt` ↔ C99 分叉回归，见 §5.1，根因清晰、一行可修）

---

## 1. 门禁事实（主控在导出副本上的确定性实测，照录不重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | ✅ 50 / 50（复用 `PREFLIGHT` 在 `ef3346c0` 的实测；其后改动均在回归不读路径；`E16x --full` 本次实跑通过：3230 条 × 5 遍 + CLI 壳 16 条差异 0，50.6 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 98 / F 41 / T 5 / R 214 / W 161 / K 32（+1） / G 13` |
| `impact_scan` | 可比文件 8943 个；预测清单之外的变化 **0** 处（预测为空清单） |
| 新种子 `fuzz` | 种子 `855662001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `855662002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| 关键分项 | `E2` 144 码；`E16` run 3208/3208；`E19` tsc 0 错误；`E23` / `E24` 健全性 0/0；`E37` 9 项一致；`E43` 0 违规；`E49` 15/15；`E50` runtime 75 + GCC 通过 |

### 1.1 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :-- | :-- |
| `regress` 50/50、`--catalog` 一致、`impact_scan` 预期外 0 | 与主控事实一致 |
| `patch_census` `S=98 F=38 T=6 R=215 W=161 K=54(+1) G=13` | 实施方是在合并基准前对当时的 `develop` 测的，主控是合并后对 merge-base 测的，两边基数不同；两次都只有 `K +1`，其余列零增，口径一致。`K +1` 是 `JsGen` 新增的实例字段 `assocReduceCtx`（每次 `generate()` 重建的生成器实例状态，不是模块级状态），可接受 |
| `std_found_2a_tests` 15/15 | 验收副本实跑 **15 / 15**（7958ms，ASan+UBSan） |
| `TEMP(T` 为 0、`declSegs!` 为 0 | 验收副本 `grep -rn "TEMP(T" compiler/` 为 0；`grep -rn "declSegs!" compiler/src/` 为 0 |
| 7 刀撤回变异 7/7 KILLED | 未逐刀复现实施方的 7 刀；验收线另做 5 刀（§3），全部变红 |
| fuzz `855662000` 0/0 | 主控另跑的 `855662001` / `855662002` 均 0/0，与之相符 |

---

## 2. 代码审阅与修法性质（逐项独立判定）

| 项 | 规则唯一定义处 | 验收线判定 | 依据 |
| :-- | :-- | :-- | :-- |
| `D415` 多段模块路径泛型调用 | `backend/js/gen.ts#call`：`c.kind === "FieldExpr" && c.declKey !== undefined` 时查 `this.fns` 走 `emitGenericFnCall` | **根本** | 直接用解析器写好的 `declKey`，任意段数一条路径；`std::std.mem` 与 `"std"`/`"mem"` 字面串已全部删除。剩下的单文件未装载兜底只看 `declKey` 为空、`this.fns` 没有该名、根是导入名这几个结构条件，没有包名字面串；实施方已在日志按 §4.1 标为既有测试夹具兼容并写明移除条件 |
| `D416` `jenny_test` 辅助声明 + `Q1=A` | `resolve/stamp_package.ts#stampInputs` 按 `fenceKind === "jenny_test"` 判测试段；入口集合 `entryFilePathsOf`；`gen.ts` `testEntryOnly` 默认 `true`，C99 `entryOnly !== false` | **根本**（附 §6 第 3 条提醒） | 去掉了“段里全是测试项才算测试段”的启发式；双端默认口径一致。`entryFilePathsOf` 与 `check_file.ts` 的 `entryBlueprintFiles` 形式上仍是两处计算，探针实测（入口与包内非入口模块）两端条数一致 |
| `D417` 泛型别名作路径头 | `verify/decl_check/context.ts#resolveNominalHost`、`gen.ts#resolveOwnerName`、`gc_guards.ts#resolveOwnerNameInCtx`、`sema/type_subst.ts#resolveStaticTypePathHead` | **根本** | 单目标值别名循环展开（带 `seen` 防环），类型集与约束别名不展开，仍报 `E0343`；部分特化别名实参对齐在中立层一处处理 |
| `D418` 结构体 `invariant` | 中立层 `sema/type_subst.ts#structInvariantWeavePolicy`（jrt 与 C99 共用）；`gen.ts` `INV_<struct>` 辅助函数 | jrt 侧 **根本**；C99 连带织入有 **1 处回归**（§5.1） | 编织判定只有一个函数，满足第 0 步补充 1；但 C99 调用方在取“蓝图声明”时照搬了既有的裸名回退（`emit_stmt.ts` `bpDeclForInv`），jrt 只按 `Owner.name` 取，两端判定输入不同 |
| `D414` + `T21` 退役 + `D421` | 中立层 `sema/type_subst.ts`：`BUILTIN_CONCRETE_ASSOC_HOSTS`（由内建登记表派生，零手写名单）、`concreteAssocProjDeclSegs`、`tryResolveConcreteAssocProj`（`isize`/`usize` 按 `targetPtrBytes` 归一）；`decl_index.ts` / `gen.ts#resolveTypeFull` 接入 `reduceTypeWithAssoc`；`jrt.ts#defineAssoc`/`dictOfAssoc` 复用 `selectDef`/`implDictsOf` | **根本** | 全仓读取改走同一个函数，`declSegs!` 清零；`TEMP(T21)` 删除后 `evalLayout` 对未归约投影仍返回 `null`（失败关闭）。闭集含 `Range`、`String`、`Array` 等名字，验收线用类型形参同名探针确认这些名字作类型形参已先被 `E0316` 拒绝，闭集误判不会放行错误程序 |
| `D440` | `gen.ts#exprTypeSetParam` 先读检查器标注 `e.ty` | **根本** | 去掉了按 AST 形状猜类型的影子推断；未定型回退只在内建表确认返回固定非 `Self` 类型时才不归入类型集形参 |
| `D441` | `c99/emit_expr.ts`（2 处）与 `mono.ts` 静态路径头改用 `substType` / `subTy` | **根本** | 单态化后先代换类型形参再查常量；32 位生成的 C 代码里 `isize.MAX` 为 `INT32_MAX`、`BITS` 为 `32u`（验收线查看生成代码确认）。试探性静态头用 `strictAssoc=false` 只用于判断“它是不是类型头”，真实类型位仍严格失败关闭 |
| `D442` | `member_access.ts` 与 `call_sig.ts#typeSetAssocFuncSig` 用 `satisfiesTrait(…, "Default")` 判全体候选；`gen.ts` 经 `__td` 动态分派；`mono.ts` 登记派生 `Default` | **根本** | 每个候选都满足才放行，`E0339-N219`（含不满足候选）仍报错 |

---

## 3. 撤回变异（验收线自选 5 刀，`/tmp/mut2a` 副本，每刀单独施加、测完还原并 `diff -r` 确认一致）

| 刀 | 撤回内容 | 变红实测 |
| :-- | :-- | :-- |
| MA1 | `c99/emit_stmt.ts#emitRaiseStmt` 删掉 `emitActiveFnStructInvariantCheck(ctx, "raise")` | `std_found_2a_tests` **14/15**，`D418_pub_fn_entry_exit_drop_trait_nested_and_jni_merge` 变红 |
| MA2 | `c99/emit_expr.ts` 字段静态路径头把 `ctx.substType(…)` 改回 `ctx.resolveType(…)`（`D441`） | `std_found_2a_tests` **13/15**（`D440_*`、`D441_*` 变红）；留出探针 `h44x` `p3`/`p4` C99 报 `[UNRESOLVED_IDENT] 未解析标识符 T` |
| MA3 | `member_access.ts` 删掉类型集 `default` 的 `satisfiesTrait(…, "Default")` 条件（`D442`） | `std_found_2a_tests` **14/15**（`D442_*` 变红）；`spec_corpus --only=E0339-P64` ❌ 多报 `E0339` |
| MA4 | `gen.ts#dictCode` 抽象关联投影分支短路（`if (false && isAbstractAssocProj(r))`，`D421`） | `std_found_2a_tests` **13/15**（两条 `D421_*` 变红）；留出探针 `h421b` jrt 回到基线症状 `unrunnable：字典名 U 不在候选中` |
| MA5 | C99 `context.ts` 与 `emit_stmt.ts` 的 `entryOnly !== false` 改回 `=== true`（`Q1=A` C99 侧） | `std_found_2a_tests` **13/15**（两条 `D416_*` 变红）；`p1b_codegen_tests` **46/47**（`P2B_E0339-P54` 默认实得 2 条）；留出探针 `pkg6` C99 混编 `std.cmp` 测试编译失败 |

5 / 5 精准变红，断言锁住了各刀对应的规则。

---

## 4. 五维留出探针（实施前未公开，`run_probes.sh` 复跑；“基线”指 merge-base 副本 `/tmp/jenny_orch_export_kSewKB`）

| 编号 | 维度 | 探针 | 新树实测（jrt / C99） | 基线实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | ① 本地 + ④ 同名 | `h01_d415_local_shadow.jn`：本地自定义 `fn min` 与 `std.cmp.min`、`cmp.max` 并存 | 1091002 / 1091002 | jrt `unrunnable`（缺实例化注解） | ✅ |
| H01b | ① / ③ `std.mem` | `pkg2_d415_std_mem_paths`（包内）与 `h02_d415_std_mem_single.jn`（单文件）：`std.mem.swap` 与 `mem.swap` | 21 / 21（四格一致） | 21 / 21 | ✅ 删除 `std.mem` 特判后双向不回归 |
| H02 | ② 成员导入 + ③ 三段限定 | `pkg1_five_dims` `d415`：用户包内 `demo.util.pick`、`util.pick`、成员导入 `pick`，用户模块自带同名 `swap`/`take`，外加 `std.mem.swap` | jrt 2101116；C99 因 `util.take` 撞上 `D443`（基线既有）失败关闭 | 检查不过（`E0348` 等） | ✅（C99 失败归 `D443`；`std.mem` 路径见 H01b） |
| H03 | ② / ③ 别名 | `pkg1` `d417`：`GW.default()`、`geo.GW.make(5)`、`demo.shapes.geo.GW.make(7)` | 750 / 750 | `E0348` × 3 | ✅ |
| H04 | ① 别名形态 | `h417_d417_alias_heads.jn`：泛型枚举别名 `MO.wrap`/`MO.none_of`、两级别名、`type BXI = Box2<i64>` 零参别名 | 40122 / 40122 | `E0348` × 4 | ✅ |
| H05 | 反例 | `h417n_d417_negatives.jn`：类型集别名作宿主、无注解推不出、成员不存在 | `E0343`、`E0311`、`E0339` | 同码另叠 `E0348` | ✅ 拒绝保持 |
| H06 | ③ 限定宿主 | `pkg1` `d414`：`sizeof<Holder.Item>`、`sizeof<geo.Holder.Item>`、`alignof<demo.shapes.geo.Holder.Item>`、`typeid` 判等 | 1222 / 1222 | `E0340` × 3 + `E0344` | ✅ |
| H07 | ① 原语宿主 | `h421_d421_d414_scalar_proj.jn` `sz_i8`：`sizeof<i8.U>`/`<i64.U>`/`<isize.U>` | 188 / 188 | `E0340` × 3 | ✅ |
| H08 | ⑤ 泛型体内投影字典 | `h421` `main_check`：`T.U` 传给 `<V: UnsignedInt>`，`Vec<T.U>` 直接 `push(x.to_u())` | jrt 18867102200；C99 撞 `D445`（基线既有、用户宿主同样复现） | jrt `unrunnable`（字典名 `U`）、C99 残留投影 | ✅（C99 归 `D445`） |
| H09 | ① 标注位 | `h421e_d421_val_annot.jn`：`val x: i64.U`、泛型内 `val u: T.U` | 3 / 1 / 5，双端一致 | C99 `无法解析类型 U 的物理布局` | ✅ |
| H10 | ④ 闭集名作类型形参 | `htp_*`：类型形参取名 `Range`/`String`/`Array`/`Tuple`/`literal` 等 10 个闭集名 | 全部先报 `E0316` 拒绝 | 同样 `E0316` | ✅ 闭集误判不会放行 |
| H11 | ⑤ 泛型结构体方法 + 类型集 | `h44x_d440_d441_d442.jn` `p1`～`p5`：`impl<T: Int> Acc<T>` 内 `T.default()`、`leading_zeros` 绑定、`count_ones`/`trailing_zeros`/`leading_ones` 混合运算、`T.MAX`/`T.MIN`/`T.BITS`（`i8`/`i16`/`isize`）、`Float` 常量 | 15 / 26029 / 39008207 / 2305843009213694015 / 30，双端一致 | `E0339`（`T.default()`） | ✅ |
| H12 | 32 位 | `h44x` `p3`/`p4` 与 `h441_32bit_isize_consts.jn` 在 `--target-bits=32` 生成 C 代码 | 生成成功；`isize.MAX` 发射为 `INT32_MAX`、`BITS` 为 `32u`，单态化为 `<i32>` | — | ✅（本机 arm64 无 32 位 C 头文件，只能核生成代码，未实跑） |
| H13 | ⑤ `invariant` 跨模块 | `pkg1` `d418_*`：别的模块的 `Pos` 构造违例、`pub fn bump` 出口违例、`pub fn` 内调私有方法临时破坏再恢复 | 违例两端均 `CONTRACT_VIOLATION`；正例 7908 / 7908 | jrt 判 pass（未织入） | ✅ |
| H14 | ⑤ `invariant` 各出口 | `pkg7_d418_exits`：`InvariantBlock` 多子句、`?` 失败出口、循环中提前 `return`、`own self` 消费、嵌套字段构造、C99 `--release` | 全部两端一致（`--release` 下照常检查，与 `requires` 口径一致） | jrt 未织入 | ✅ |
| **H15** | **④ 同名异源** | **`pkg5_d418_c99_private_method_regression`：别的模块 `.jni` 有带契约的 `pub fn shift`，入口结构体 `Pt2`（带 `invariant`）的私有方法也叫 `shift`，`pub fn dip` 里先调它破坏不变式再调回来** | **jrt −9496（正确：私有方法不检查）；C99 退出码 1，`CONTRACT_VIOLATION invariant`** | **jrt −9496 / C99 −9496** | ❌ **本单引入的分叉回归**（§5.1） |
| H16 | ⑤ `.jni` 测试段 + 入口口径 | `pkg6_d416_entry_only`：`jenny_test` 内辅助 `struct`/`enum`/`impl`/`fn`，`cmp.Reverse`、`cmp.min`、`std.cmp.max`、依赖模块 `sub` 自带测试 | 入口 jrt 2 项 / C99 2 项全过；`test sub/mod.jni` 两端各 1 项 | jrt 混跑 15 项（1 项 unrunnable），C99 编译失败 | ✅ |

运行期正例的前置 `jenny check` 零诊断均由 `dual.ts` 先行核对（`check=0` 才执行）。

---

## 5. 发现的问题

### 5.1 本单引入：C99 把 `invariant` 织进了私有方法（`jrt` ↔ C99 分叉）

- **位置**：`compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef`，新增的 `bpDeclForInv` 先查 `Owner.name`，查不到就回退裸名 `ctx.blueprintContracts.get(inst.decl.name)`，再把这个声明当“蓝图声明”传给 `structInvariantWeavePolicy` 判断是不是 `pub`。
- **后果**：只要任何已装载 `.jni` 里有一个带契约、同名的 `pub fn`（哪怕是别的模块的自由函数），C99 就把结构体的私有方法当成 `pub`，在它的入口和出口检查 `invariant`。R05 §2.2 只要求 `pub fn` 前后成立，私有方法中途破坏不变式是合法写法。`jrt` 侧 `gen.ts` 只按 `Owner.name` 取蓝图声明，所以两端结果不同。
- **实测**：H15 新树 jrt 返回 −9496，C99 退出码 1（`CONTRACT_VIOLATION`）；merge-base 基线两端都是 −9496。验收线在 `/tmp` 副本把这处回退去掉（只按 `Owner.name` 取）后，H15 两端都是 −9496，`std_found_2a_tests` 仍 15/15。
- **性质**：程序本身合法，C99 误中止，不是内存 / 类型健全性缺陷（不计入 `soundness_defects`），但它违反了本单 `D418` 要求的“双后端 1:1 对齐”，而且是本单新增代码引入的，按退回处理。
- **根因关系**：裸名回退本身是基线就有的 C99 契约查找写法（同根问题另登记为 `D443`，见 §5.2）；本单把它照搬进了新的 `invariant` 判定，扩大了影响面。返工只需让 `invariant` 判定不走裸名回退，`D443` 留给后续单。

### 5.2 基线既有、与本单根因独立（已登记台账，不计入本单）

均已在 merge-base 基线副本实测复现，不在本单 8 项范围内，不阻塞本单目标：

| 新台账 | 摘要 | 探针 | 基线实测 |
| :-- | :-- | :-- | :-- |
| [`D443`](../ledger/compiler.md#d443) | C99 按裸函数名回退查找蓝图契约，用户模块 `take` 被挂上 `std.mem.take` 的 `ensures dest == null`，代码生成报 `UNRESOLVED_IDENT dest` | `x_d443_pkg_contract_bare_name` | 同样报错 |
| [`D444`](../ledger/compiler.md#d444) | `Vec<Holder.Item>` / `Vec<i64.U>` 在泛型类型实参位被误拒 `E0347` | `x_d444_vec_concrete_proj_typearg.jn` | 同样 `E0347` |
| [`D445`](../ledger/compiler.md#d445) | C99 对 `Vec<T.U>` 直接 `push(x.to_u())` 报 `EXT_OPAQUE_UNSUPPORTED`，先绑定再 `push` 正常 | `x_d445_c99_vec_assoc_push.jn` | 用户宿主同样报错 |
| [`D446`](../ledger/compiler.md#d446) | 单文件 `import std.mem` 后自声明结构体的固有 `impl` 被误报 `E0513`“类型属包 std” | `x_d446_solo/orphan.jn` | 同样 `E0513` |

编号经 `node tools/ledger_seq.ts alloc D 4 --task T-20261210-std-found-2a-generics-invariant` 领取。

---

## 6. 结论与返工清单

**结论：退回返工。**

必改：

1. **（本单回归，必改）** `compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef` 的 `bpDeclForInv` 不再回退裸名 `ctx.blueprintContracts.get(inst.decl.name)`：实例方法只按 `${ownerKey}.${name}` 取蓝图声明，与 `jrt` `gen.ts`（`this.contracts.get(\`${owner}.${d.name}\`)`）口径一致；最好把“按什么键取蓝图声明”也收进中立层，两端调用同一个函数。补一条常驻双端回归进 `compiler/tests/c99/std_found_2a_tests.ts`，形态同探针 `pkg5_d418_c99_private_method_regression`：另一模块 `.jni` 有带契约的 `pub fn shift`，入口结构体带 `invariant`，私有方法 `shift` 中途破坏不变式、`pub fn` 收尾恢复，断言 `jrt` 与 C99 都返回 −9496。
2. **（回归锁）** 为 `Q1=A` 补一条包内**非入口模块**的双端条数断言（形态同探针 `pkg6_d416_entry_only` 的 `jenny test sub/mod.jni`：两端都只跑该模块自己的 1 条），锁住 `entryFilePathsOf` 与 `check_file.ts` `entryBlueprintFiles` 两处入口判定的等价性；如能顺手让其中一处直接由另一处派生更好，不强制。
3. 返工后在交接单末尾追加 `## 完成情况汇总（返工）`，任务日志补返工记录与实测数字；`D418` 台账卡片在状态轨迹末尾追加返工说明。

不需要改动的：其余 7 项与 `D418` 的 `jrt` 侧、C99 构造点 / `raise` / `?` / `--release` 口径均已核实正确。

---

## 需留意事项（告知）

1. **新登记台账 4 条（基线既有、范围外，不计入本单）**：`D443`（C99 契约裸名串挂）、`D444`（类型实参位具体投影误拒 `E0347`）、`D445`（C99 `Vec<T.U>.push(x.to_u())` 报 `EXT_OPAQUE_UNSUPPORTED`）、`D446`（单文件 `import std.*` 后固有 `impl` 误报 `E0513`）。其中 `D443` 与本单返工第 1 条同源（裸名回退），返工只修 `invariant` 判定，`D443` 本体留后续单。
2. **32 位覆盖面**：本机为 arm64，没有 32 位 C 头文件，`--target-bits=32` 只能核前端检查、`jrt`（恒按 64 位）和 C99 生成代码（已确认 `isize.MAX` → `INT32_MAX`、`BITS` → `32u`），没有实跑 32 位二进制；实施方日志同样写明。
3. **`jrt` 入口过滤的默认行为**：`GenOptions.testEntryOnly` 默认 `true`，但只有调用方传入 `testEntryFiles` 时才真正过滤；不传时退回全依赖收集（C99 不传 `entryBlueprintFiles` 时同样退回 `blueprintFiles`），两端对称。现有 CLI、`c99_diff.ts`、`std_test/runner.ts` 都已传入。
4. **`patch_census` 口径**：实施方与主控两组数字基数不同（合并前 / 后），增量都只有 `K +1`（`JsGen.assocReduceCtx` 实例字段）。
5. **`D415` 单文件兜底**：`gen.ts#call` 保留了“`declKey` 为空、`this.fns` 无该名、根是导入名”时退回 `rt.mem*` 的兜底，只服务未装载 `std.mem` 的单文件内联测试；实施方已按 SOP §4.1 写明，待这些测试改走 `loadPackage` 后可删。

## 流程摩擦

1. **`jenny run` 看不到函数返回值**：验收 SOP §3 维度 1 要求执行类正例断言“可区分对错的计算值”，但 `jenny run --fn <名>`（含 `--json`）只输出 pass / fault，不输出返回值；验收线只能自写进程内对拍脚本 `dual.ts`（`check` → `load`/`runOne` 取返回值 → C99 编译运行取 stdout）绕路，已随探针入库供复用。

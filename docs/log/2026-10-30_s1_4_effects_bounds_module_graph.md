# S1.4 开发日志——Effect 推导、边界证明与模块图（M3 后半 + M4）

计划行：[`docs/plan/next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) S1.4。
规范依据：core/04 §5（效果推导 + 边界授予 + `uncheck` 围栏 + `mask`）、surface/02 §4（模块图 / 门面 / 可见性）、surface/02 §6（jenny_test 字面量过拟合审计）、next/01 §1.4（impl 效果子集律 E0506）。

## §1 落地清单

| 组件 | 文件 | 内容 |
| :--- | :--- | :--- |
| 包/模块图装载器 | `src/module/package.ts`（新） | 以入口文件为锚：`Tapestry.toml` `[dependencies] name={path,allow_effects}` 解析为授予表；同目录 `*.jn`/`*.jni` 按 `module` 声明寻址入索引；`import a.b` 本地索引未命中且存在 `a/pkg.jni|mod.jni` 时转外部包目录 BFS 装载；产出模块图 + `import c` 别名集 + `reachableModules`（import 闭包） |
| 模块图诊断 | 同上 `checkModuleGraph` | E0502：Tarjan SCC 环检测，入口模块在环上 → 环内导入声明逐条报；E0504：跨包成员须 `pub`，目标模块须为门面本身或被门面 `pub import` 覆盖；门面根可导入名 = 声明 pub 成员 ∪ `pub import` 重导出名；同包私有成员导入亦拦 |
| 效果推导 | `src/verify/effect_inferencer.ts`（新） | 全函数图推导：局部事实（`import c` 别名外部调用 → `Unsafe`；`import std.X` 别名按名映射 net/fs/env/proc/io；`new gc`→`AllocGC`、`new handle`→`AllocHandle`、`@tls static` → `AccessDomainLocal`）；调用边最小不动点传播；M-K5-06：ident 引用函数名（fn 值转换/闭包构造）并入被转换体推导集；`val x: dyn T` 擦除边按 impl 成员并入**域局部事实**（能力标签走声明上界不并入）；`mask [Unsafe]`/fn 级 `mask` 内 Unsafe 引入不计入 |
| 边界证明 | `src/verify/bounds_prover.ts`（新） | core/04 §5.3 朴素证明器：surface AST 级；`guard`/`if`/循环条件比较谓词作支配事实（约束边 `a<=b+c`，Bellman-Ford 最小偏移闭包）+ `for i in a..b` 循环变量区间公理 + i64 常量区间传播；`uncheck(seq)` 内 `seq[i]` 需证 `0<=i<len`，失败报 E0711；围栏规则 3：列出序列结构冻结——`push/remove/clear/insert` 结构方法、`own`/`mut` 实参、`drop`、整绑定覆写报 E0202 围栏变体（`s[i]=v` 不改 len 不在禁令） |
| 字面量过拟合审计 | `src/verify/test_literal_audit.ts`（新） | jenny_test 字面量分采：argLits（`expr=>expected` 左式调用实参、test 块调用实参）vs expectedLits（`=>` 右式、`assert`/`expect` 参数）。过拟合签名 = impl 某 fn **判别位**（比较运算操作数）命中 argLit 且 **产出位**（非比较内字面量）命中 expectedLit（零参测试只查产出位）；逐字面量报 E0905，落 impl 侧 span |
| 孤儿规则 | `src/module/package.ts` `checkOrphanImpls` | next/01 §1.4 包级孤儿规则：`impl T for U` 的 impl 包须等于 trait 声明包或 type 声明包（`E0513_ORPHAN_IMPL` 新登记，S1-11 清零） |
| 接线 | `src/sema/check.ts`、`src/jenny.ts` | `checkModule/checkModuleReport` 增 `pkg` 形参；`cmdCheck` 以入口锚 `loadPackage` 一次、每段注入；诊断按 (code,file,line,col) 去重；E0905 走 `pairedDiagnostics` 通道；`cmdRun` 把 import 闭包可达的非蓝图 `.jn` 并入同一 VM |
| 诊断登记 | `next/08` + `registry.gen.ts` | `E0506` vnext→**现行**（S1-12 落地），描述对齐为"trait 声明包 allow_effects 上限"（effects 签名子句已于 2026-10-21 裁定删除） |

## §2 关键裁定与修正

1. **effects 签名子句不存在**——next/00 §190 脚注：2026-10-21 裁定全量推导制，签名不再携带 `effects [...]`。E0506 的上界来源因此是 **trait 声明包的 `allow_effects`**（surface/02 §4.5 原文口径），不是签名子句。语料 `E0506-N1` 本就无该子句，无需改语法。
2. **包推导集 = 包内全部函数 + 依赖闭包的效果并**（core/04 §5.2）：跨包调用的效果沿调用边并入调用方包——`import lib.{touch}` 调 `touch()`（lib 内 `io.println`）把 `IO` 并入 case 推导集，授予需按传递闭包给（E0204-N2 语料）。
3. **门面重导出名参与成员解析**：`import lib.{run}` 的 `run` 是 `pub import lib.api.{run}` 的重导出名——`memberOf` 沿 pub import 链递归（深度上限 8）。
4. **E0905 初版误伤 seed_10**：按"任意测试字面量出现在 impl"判 → 状态机 `self.state = 3` 与日志级别 `level == 2` 被误报。收紧为**判别位 argLit ∧ 产出位 expectedLit** 双位签名后 B03/B05/B06/B07/B09 全净，N1（`if x==7{return 42}`）仍精确命中（报 2 处：`x==7` 判别位、`return 42` 产出位）。
5. **E0506-N1 与 E0204 同报**：impl 推导集 {Net} 既超 impl 所在包授予 {FileSystem}（E0204）也超 trait 包上限（E0506）——语料 expect 修为 `E0204,E0506`。
6. **跨文件 span 行文本**：E0204-N2 落点正确指向 `lib/io.jn:5` 的 `io.println`，但行文本渲染用入口文件行——跨文件 span 的显示限制，登记备查。
7. **uncheck 冻结 vs 覆写**：`s[i]=v`/`s.f=v` 不改 len 不在冻结禁令；整绑定覆写 `s = other` 改变所指序列 → 禁。

## §3 验证

- `E0204`：N1（grant {} + `m.sqrt` → Unsafe ✓）、P1（grant {Unsafe} 净 ✓）、P2（`mask [Unsafe]` 消解净 ✓）、N2（跨包 IO 传播 ✓）。
- `E0502`：N1（case↔other 环 ✓）、P1（单向导入净 ✓）。
- `E0504`：N1（`import lib.internal.{helper}`——门面未导出模块且成员 pkg ✓）、P1（`import lib.{run}` 重导出穿透净 ✓）。
- `E0506`：N1（{Net}⊄{FileSystem} ✓ 与 E0204 同报）、P1 净。
- `E0711`：P1（`guard n<=buf.len()` + `while i<n` + `i=i+1` 区间证过 ✓）、N1（无守卫下标拦 ✓）；35 号 A8-P1/N1/P2 同形态转正。
- `E0905`：N1 命中、P1 与全部 seed_10 净。
- 多模块运行：`jenny run /tmp/modrun/case.jn --fn f` 经 `import other.{g}` 跨文件调用通过。
- 全量回归 **25/25**；E16 271 条 run 196/196、E14 74 条 run 32/32；E23 355 单元健全性缺陷 0/0；E24 健全性缺陷 0/0、误拒率 67.3%。

## §4 已知边界（登记备查）

- 方法调用 `x.m()` 按全包同名方法并集传播（保守近似，可能并入无关 impl 的事实）；
- `dyn` 擦除边只传播域局部事实（能力标签以 trait 声明包上界为准，符合 surface/02 §4.5）；
- E0504 只查入口文件 import 声明（跨文件内部违规不在检查范围）；
- E0204/E0506 跨文件 span 的行文本渲染取入口文件行（显示限制）；
- E0905 是启发式审计：argLit/expectedLit 分类按 `assert`/`expect` 调用与 `=>` 位置，覆盖断言即期望语义；`@tls` 为 vnext 属性，AccessDomainLocal 目前无 MVP 触发点；
- `Lock` 标签已入推导宇宙，MVP 语法面无引入点。

---

## §5 验收修复（2026-10-30 首轮验收：B1–B4 / M1–M4 / m1–m3）

裁定（计划 §8.6）：E0905 按规范两位独立判定；包 = 清单/门面目录树；E0513 码位认可、E0506/E0513 回 vnext；dep 推导事实并入调用方保留、登记规范缺口 G-14。

### §5.1 B1 BoundsProver 事实失效（序号戳模型）

`Env.killed` 由 `Set<string>` 改 `Map<string, number>`（墓碑序号），事实（边 / 下界项）打建立序号 `seq`：墓碑晚于事实 = 死，事实晚于墓碑 = 活（**先杀后建**——循环头杀 `i` 不妨碍体内条件边 `i<n` 重建）。失效点：整绑定赋值（`applyAssign` 先杀再按 RHS 重算下界）、分支合流 / `match` 臂 / 闭包捕获回写（`collectAssigned` 名单）、循环体回写（入口即杀——迭代间保守）、结构修改 `push/clear/remove/insert` 与 `mut`/`own` 实参 / `drop`（`killLen` 仅作废 `l:name`）。验收探针 b1–b6 全拦，b7/b8 与 m1（`buf[0]`/`buf[1]` 经 `len>0`/`len>=2` 证得）放行；P1 `while i<n` 体内下标证过。

### §5.2 B2 F7 授予落地

- 清单解析：`[package] allow_effects`（根包自授予，缺省空集）+ `[dependencies] name = { path, allow_effects }`（dep 条目，`path` 可省——`std` 等虚拟条目）；
- `std` 别名标签计入调用方推导集（B2 并入裁定）且同时按 `depGrants["std"]` 逐点核对（E0204-N4：根包授予 IO ∧ std 条目 {} → 拦）；
- 非根包清单写 `[package]` 报 `E0514`（新登记，vnext）；
- 旧「`[dependencies] case={path="."}` 自授予」写法弃用，语料 6 份清单全部转 `[package]`。

### §5.3 B3 传播补齐 + M2 目录树包

- `treeIndex` 递归索引包树（跳过自带清单 / `pkg.jni`/`mod.jni` 的子目录根）——`import sub.io` 同包子树模块解析、`io.println` 跨文件调用边 Unsafe 并入（E0204-N3）；
- 值位限定名（`apply(m.sqrt, x)`）C 别名成员 → Unsafe（E0204 fnv 探针）；方法调用按全装载闭包同名并集；
- `packageOf` = `pkgDir`（目录树根），grants / E0504 / E0513 同边界；
- E0504-P2 正例：同包子树模块无门面孔位互见。

### §5.4 B4 E0905 规范口径

条件位（比较运算内字面量命中 argLit）与返回位（return/块尾字面量命中 expectedLit）**独立判定**。排除口径（已入计划 §8.6）：平凡字面量集、类型边界值、`jenny_decl` 声明常量、同一操作数 ≥2 字面量比较的枚举分派域（组内计全部字面量含平凡值——`level==2`/`==3` 成组后双豁免）、返回位字符串域常量。`assert(f(4,…))` 嵌套调用实参归输入位（`callArgsOf`）；双侧同名不抵消（`args.delete(expected)` 已除）。seed_10 十例全净，N1 双位命中，新增 N2（纯返回位）/N3（纯条件位）/N4（双位）。

### §5.5 M1/M3/m3 + M4 运行时侧

- E0506/E0513 状态回 vnext（随 next/01 升格）；E0513 语料改 `lib/` 依赖包布局（同树即同包，孤儿须跨包）；
- `checkModuleGraph` Tarjan SCC 覆盖装载闭包全部模块——非入口环 a↔b 逐边报 E0502（E0502-N2）；
- 诊断去重键 `resolve(span.file)` 归一（同一 impl 跨相对/绝对路径不再双报）；跨文件诊断经 paired 通道用目标文件行渲染（m3）；
- `rt.uindex`：`uncheck` 列出序列下标越界抛 `Violation("UNCHECKED_OOB")`——编译期证明与运行期观测不一致即健全性缺陷（E23/E24 BAD 集覆盖）；fuzz 增两个算子（围栏前绑定改写、围栏后列出序列覆写）。

### §5.6 终态基线

`tsc` 0、`diag-check` 109 码、E16 **292 条 run 217/217**（覆盖 102/102 含 E0514）、E14 74 条 run 32/32、E23 **372 单元缺陷 0/0**（uncheck 越界归 UNCHECKED_OOB）、E24 缺陷 0/0 误拒率 63.1%、E13 seed_10 全净。

### §5.7 已知边界（更新）

- `E0502` 环上每条导入边各报一条（同环多边=多条，属逐边标注口径）；
- `import std.X` 中 X 非能力标签（如 `math`）时无标签引入点——std 方法效果走 dep 包推导集并入面；
- 未知方法（`Vec.clear` 类）静态检查静默放行——保守未解析方法策略已登记验收范围外观察项。

## 6. 第二轮验收修复（2026-10-30 夜）

第二轮验收结论：B2/B4/M1–M4 关闭；遗留 **B1′**（循环条件路径入口下界复活）、**B3′**（跨包方法调用不传播）、新 **M5**（E0905 枚举分派豁免可被哑分支绕过）+ m4–m7 文档小项。

### §6.1 B1′——全链墓碑 + 定向失效

- 根因一：`loOf` 按层取 `Math.max(层内 kill, parent.lo)`——父层杀后、子层 `lo` 复制的旧下界事实被当活（b3：`while i < buf.len()` 体内 `i = i - 1` 后入口 `i >= 0` 借子层复制复活）。修：先算**环境链全程最大 kill 序**，再比对事实建立 seq——任何层级的墓碑对所有可见事实生效；
- 根因二：若简单把循环变量全杀，`i = i + 1` 单调增（E0711-P1）会被误杀。修：**按更新方向定向失效**——`x = x + 正常量` / `x += 正常量` 只杀上界边（下界迭代间仍有效），其余赋值全杀。循环条件边可重建上界约束但不复活下界；
- 结果：b3 `i = i - 1` 报 E0711、c6 体内 `guard i >= 0` 放行、P1/P2 保住。语料：E0711-N8。

### §6.2 B3′——`allMethods` 并集填充

- 根因：`effect_inferencer` 建了 `allMethods` 空表从未填充，跨包方法 `l.log()` 无从解析（同包方法/跨包自由函数原已通——控制组定位）；
- 修：`collectNodes` 后把各模块 `ctx.methods` 并入 `allMethods`；p3 报 `E0204`，落点 lib/io.jn 引入点（paired 跨文件渲染）。语料：E0204-N5。

### §6.3 M5——E0905 输出延后（用户裁定）

- 用户原文：「`E0905_TEST_LITERAL_OVERFITTING` 规则过于复杂，可能造成误判，建议编译器暂时不输出错误信息，该特性延后留待后续论证」；四项排除口径答「需调整」未批准现清单；
- 落地：`jenny.ts` 门控 `E0905_DEFERRED = true`（实现保留在 `test_literal_audit.ts` 备论证）；E0905-N1/P1/N2/N3/N4 五例转 `mode: gap`（留证）；`next/08` 描述列与 `surface/02 §6` 登记延后注记；代拟排除清单不回填规范。

### §6.4 文档小项

- m4：`E0514` 状态 `vnext` → `现行`（定义卷 surface/02 为现行卷）；m5：`surface/02 §4` 改「口径待论证」不再引计划编号 G-14；m6：本日志 §5.6 E24 误拒率 70.5% → 63.1% 更正；m7：计划 §8.6 补贴两轮用户裁定原文，代拟清单标注失效。

### §6.5 终态基线

`tsc` 0、`diag-check` 109 码、`regress.ts` **25/25**：E16 **294 条 run 214/214、gap 80**（覆盖 102/102）、E23 **378 单元缺陷 0/0**（违例 29、illtyped 5）、E24 缺陷 0/0 误拒率 65.8%（152/231）、E13 seed_10 全净。

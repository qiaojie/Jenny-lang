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

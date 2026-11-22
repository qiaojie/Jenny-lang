# T-20261118-user-op-call-impl：用户算符调用统一判定——编码（设计卡 v2 + 附录 C）——任务日志

- **执行：** `claude-code`。分支 `D180-impl`，起点 `5d5f06fe`（`origin/develop`，已含附录 C `599dfa48` 与本单 `457d6d8f`）。第 0 步核对通过后（验收线 `eedf40c9`）快进到 `7436614a`（只多了文档）。
- **交接单：** [`T-20261118-user-op-call-impl`](../../handoff/T-20261118-user-op-call-impl.md)；设计卡 [`user_op_call_unification_design.md`](../../plan/archive/user_op_call_unification_design.md)。
- **提交：**
  - 第 0 步 `f57dc8f4`；
  - 第 1 段 `8015caeb`；
  - 第 2 段 `a23e3879`，另有 `4c3dbcf4` 把算符实参位并入 `checkArgs`，补设计卡 §3.9，行为不变；
  - 第 3 段 `b121f047`，矩阵补“形参名交叉”两组格在本提交；
  - 日志与汇总在本提交。
- **状态：** 自检通过，待独立验收。台账 `D179`、`D180`、`D181`、`D184`、`D185`、`D186`、`D188` 已改为“已修，待独立验收”。
- **修法性质：** 根本。唯一定义处有五个：统一登记、`pickProvider`、`opCallOf`、`memberCallSig`、`operatorShapeError`。

## 1. 第 0 步：补写设计卡（`f57dc8f4`，只改文档）

按附录 C 在正文补写 `C-M1`、`C-m1`、`C-m2`，补写处都标了“附录 C”出处，附录 A、B、C 原文未改。验收线定点核对通过（`docs/tests/2026-11-18_user_op_call_step0_check.md`）。

## 2. 第 1 段：抽取与换表示，行为不变（`8015caeb`）

- **内容：**
  - `pickProvider`：合并 `selectMemberProvider` 与 `selectOpProvider`；
  - `memberCallSig`：接收者标签改由 `recvKeyOf` 生成；`argTys` 惰性求值；带 `report` 参数；
  - `boundMemberSig`、`checkArgs`；
  - 签名形态谓词 `operatorShapeError`；
  - 候选集改为 `CandSet`，名字视图 `candHeads` / `candHeadsOpt`。
- **门禁：**
  - `regress` 38 / 38；
  - `impact_scan`：3202 个文件全部相同，四类都为 0；
  - `patch_census`：逐列与起点相同。

## 3. 第 2 段：算符统一（`a23e3879`，`4c3dbcf4`）

### 3.1 先红（G2）

新增语料 25 条，第 3 段又补 1 条：
- `E0515-N14`～`N20`、`P5`；
- `E0339-N144`～`N153`、`P32`～`P35`；
- `E0112-N6`；
- `E0317-N17`、`N18`；
- 第 3 段补的 `E0515-N21`（方法版 `E0515`，供撤回变异第 1 刀用）。

在第 1 段提交的工作区上实测：
- **红 22 条：** 全部 N 条，以及 `E0339-P32`～`P34`；
- **绿 3 条（守卫）：** `E0339-N153`（`[]T + []T` 仍报 `E0339`）、`E0339-P35`（`r08d` / `v07` 形态，驱动豁免）、`E0515-P5`（约束满足时照常可用）。

本段完成后 26 条全绿，语料共 1526 条：run 1470 / 1470、gap 52、known 4。

### 3.2 实现

全部在 `compiler/src/verify/decl_check.ts`（`4c3dbcf4` 的行号）：

| 项 | 位置 |
| :--- | :--- |
| 统一登记：同一个提供者列表写成员表与算符表，默认体进 `opCands`（`R6`）；`explicitEq` 写入含默认体的 `==`；删 `idx.operators`、`OperatorInfo` 与只写不读的 `idx.impls["Eq"]` | `:873`、`:878`、`:890` |
| `pickProvider` | `:1229` |
| 候选集 `CandSet` | `:1205` |
| `memberCallSig`：`report = false` 时只判不报 | `:3361`、`:3381`、`:3385` |
| `opCallOf`（分类 `user` / `declBad` / `missing` / `tpOk` / `builtin` / `opaque`） | `:7049`～`:7088` |
| `candOk`（probe 调 `opCallOf`） | `:7091`～`:7092` |
| `unaryOp`（一元 synth 与报码共用） | `:7118` |
| `checkArgs`（`CallExpr` 与 4 个算符实参位共用） | `:7612` |
| 签名形态谓词 `operatorShapeError`；`R5` 一条；声明处调用 | `:9158`、`:9202`、`:9226` |
| `R9`：`(算符, 元数)` 提供者重叠 `E0317` | 模块内 `:9471`，跨模块 `:1564` |

**规范同批切换（`R6`）：**
- next/01：第 90 行按设计卡 §3.8 草案改；第 82 行（相等比较桥接）、第 83 行（规则 1）补织入的默认体；
- next/09：第 28 行说明改为“`impl` 或 `trait` 中的方法”。

改完跑了以下命令，全部通过：
- `attr-sync`：生成物已是最新，无写入；
- `attr-check`、`diag-check`、`grammar-check`、`builtin-check`。

诊断码没有新增，登记也没有改。新正例 `E0515-P5` 第一次给 `TraitBounds` 等产生式提供了在 `jrt` 上跑通的证据，所以按 `grammar-check` 的提示跑了 `grammar-sync`，更新 `compiler/GRAMMAR_CHECKLIST.md` 的证据列（2 行）。

### 3.3 防线清单 §6 逐号对照（`4c3dbcf4`）

| 防线 | 实现位置 |
| :--- | :--- |
| 1 用户名义类型无提供者 → `missing`：站点报 `E0339`，synth 给 `null` | 判定在 `:7079`；二元 synth `:5117`、报码 `:7845`；一元 synth `:5094`、报码 `:7744`、回填 `:7753`（`missing` 不回填）；下标读 synth `:5234`、报码 `:8433`（只报 `E0339` 并返回，不再按内建 `isize` 叠报）；`[]=` `:8843`；`op=` `:8887` |
| 2 接收者不是 `TypeName` → `builtin` | `:7054`；二元 `TEMP(D169 / D172)` `:7850` |
| 3 约束不满足在 `memberCallSig` 报 `E0515`，签名照常定型 | `:3385` |
| 4 签名形态非法 → `declBad`；带类型形参而谓词放行 → 内部断言 | `:7057`、`:7059`；谓词 `R5` 一条 `:9202` |
| 5 类型形参只在 `opCallOf` 判；比较交 `judge`；未解析约束不报 | `:7065`～`:7075`（约束算符 `:7066`、比较 `:7072`、`[]` / `[]=` `:7073`、候选 `:7075`） |
| 6 `op=`：`own self` → `E0211`；返回 `!compat` 或带 `! E` → `E0339` | `:8860`、`:8869` |
| 7 删表与单入口 | 见下方 `grep` 原样输出 |
| 8 用户算符先于内建拦截；命中的 `BinaryExpr` 不写 `binop` | `opCallOf` `:7808`、用户分支返回 `:7814` 之后才有 `checkBinaryCompat` `:7823` 与切片拦截；`binop` 只在 `:7928`、`:7955`、`:7983` 写，均在用户分支返回之后 |
| 9 候选只经 `candOk` 用完整类型判 | `:7075`、`:7092`；比较的 `typeSetOk` 同样改调 `candOk` |
| 10 两张表由同一提供者列表写入，默认体 `viaDefault: true` | `:873`、`:890`；`pickProvider` 非默认优先 |

**防线 7 的 `grep`（`4c3dbcf4` 工作区，原样输出）：**

```text
$ grep -rn -E "idx\.operators|OperatorInfo" compiler/src
(无输出)

$ grep -rn -E "userOpFor|userBinaryOp|UserOp\b|selectOpProvider|selectMemberProvider" compiler/src
(无输出)

$ grep -rn -E "findTraitBoundOperator\(" compiler/src
compiler/src/verify/decl_check.ts:7066:      const bound = findTraitBoundOperator(name, lop, arity);

$ grep -rn -E "idx\.opCands" compiler/src
compiler/src/verify/decl_check.ts:890:        if (op !== null) pushP(idx.opCands, `${e.head}.${op}.${p.fn.params.length}`, p);
compiler/src/verify/decl_check.ts:1235:  const table = key.kind === "member" ? idx.memberCands : idx.opCands;
compiler/src/verify/decl_check.ts:1566:  for (const [key, provs] of idx.opCands) {
compiler/src/verify/decl_check.ts:7081:      const anyImpl = (b !== null && (idx.opCands.get(`${b}.${lop}.${arity}`)?.length ?? 0) > 0) || (idx.opCands.get(`*.${lop}.${arity}`)?.length ?? 0) > 0;
compiler/src/verify/decl_check.ts:9473:          for (const [key, provs] of idx.opCands) {
compiler/src/verify/decl_check.ts:9477:              for (const [key2, provs2] of idx.opCands) {

$ grep -rn -E "pickProvider\(" compiler/src
compiler/src/verify/decl_check.ts:1229:function pickProvider(
compiler/src/verify/decl_check.ts:1313:  return traitImplMatch(idx, "Eq", ty, null) !== null || pickProvider(idx, { kind: "op", op: "==", arity: 2 }, ty) !== null;
compiler/src/verify/decl_check.ts:2379:        if (traitName === "Eq" && pickProvider(idx, { kind: "op", op: "==", arity: 2 }, t) !== null) return true;
compiler/src/verify/decl_check.ts:3649:        const sel = recvTySel !== null && recvTySel !== undefined ? pickProvider(idx, { kind: "member", name: c.name }, recvTySel) : null;
compiler/src/verify/decl_check.ts:4104:        if (!memberVisible(host, c.name) && pickProvider(idx, { kind: "member", name: c.name }, hostTy) === null) {
compiler/src/verify/decl_check.ts:4218:          pickProvider(idx, { kind: "member", name: c.name }, bt) === null
compiler/src/verify/decl_check.ts:4320:        if (!memberVisible(tname, e.name) && pickProvider(idx, { kind: "member", name: e.name }, bt) === null) {
compiler/src/verify/decl_check.ts:7055:    const sel = pickProvider(idx, { kind: "op", op: lop, arity }, recv);

$ grep -rn -E "explicitEq\.add" compiler/src
compiler/src/verify/decl_check.ts:711:          if (key === "Eq") idx.explicitEq.add(owner);
compiler/src/verify/decl_check.ts:878:      for (const p of provs) if (opOf(p.fn) === "==" && p.fn.params.length === 2) idx.explicitEq.add(owner);

$ grep -rn -E "path: \[(c|cand|typeHeadName\(t\))\], segArgs: \[\[\]\]" compiler/src
compiler/src/backend/js/gen.ts:2719:                const candType: TypeExpr = { kind: "TypeName", path: [cand], segArgs: [[]], span: e.span };
compiler/src/verify/decl_check.ts:2346:                { kind: "TypeName", path: [c], segArgs: [[]], span: t.span },
compiler/src/verify/decl_check.ts:2551:            satisfiesTrait({ kind: "TypeName", path: [typeHeadName(t)], segArgs: [[]], span: tp.span }, tr, new Map()),
compiler/src/verify/decl_check.ts:4059:    const candTy: TypeExpr = { kind: "TypeName", path: [cand], segArgs: [[]], span };
compiler/src/verify/decl_check.ts:6551:      if (literalCompatCo({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, fam) === null) return c;
compiler/src/verify/decl_check.ts:6594:        satisfiesTrait({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, trait, ctx.typeParams));
compiler/src/verify/decl_check.ts:6604:        if (literalCompatCo({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, fam) === null) return null;

$ grep -rn "TEMP(D189)" compiler/src
compiler/src/verify/decl_check.ts:2343:            // TEMP(D189)：按候选名重建不带实参的类型判 trait，丢实例实参（台账 D189 改按候选的完整类型判）
compiler/src/verify/decl_check.ts:2550:            // TEMP(D189)：按候选名重建不带实参的类型判 trait，丢实例实参（台账 D189 改按完整类型 t 判）
compiler/src/verify/decl_check.ts:4058:    // TEMP(D189)：按候选名查裸名方法表、重建不带实参的类型，丢实例实参（台账 D189 改按候选的完整类型判）
compiler/src/verify/decl_check.ts:6549:    // TEMP(D189)：字面量逐候选判定按候选名重建类型（用户名义候选对字面量恒不兼容，结论不受实参影响；台账 D189 统一改按完整类型）
compiler/src/verify/decl_check.ts:6602:      // TEMP(D189)：同上，按候选名重建类型
```

与防线 7 判据的出入：
- **`idx.opCands` 的读处：** 除登记处（`:890`）与 `pickProvider`（`:1235`）外，还有三处：
  - `opCallOf` 判 `missing` 文案时查该桶有没有候选（`:7081`），用来区分“已有 impl 目标不覆盖本实例”与“未定义”，口径与方法路径的 `memberCands` 读处相同；
  - `R9` 的两处重叠判定（模块内、跨模块），这是设计卡 §3.1 末段写明的做法。
- **按名重建 `TypeName`：** 检查器内有 5 处，都标了 `TEMP(D189)`，比设计卡写的 3 处多 2 处，都在字面量逐候选判定（台账 `D86`）里，用户名义候选对字面量恒不兼容，结论不受实参影响。`:6594` 那处构造的是字面量族的内建标量名，不是候选集，不属于 `D189`。`gen.ts:2719` 在后端，已补记进 `D189`。

### 3.4 门禁

- **`regress`：** 38 / 38。第一次跑时 E1、E4、E5 红，原因是生成物 `GRAMMAR_CHECKLIST.md` 漂移（见 §3.2）；跑 `grammar-sync` 后全绿。
- **`impact_scan`（相对第 1 段 `8015caeb` 的导出副本）：** 可比 3202 个文件，相同 3176，新增拒绝 16、新增接受 5、其他诊断变化 5。全部是本卡探针文件，逐条对上设计卡 §5：
  - **新增拒绝：**
    - `D180`：`h1`、`b2`～`b4`；
    - `D181`：`a1`、`r05`、`r08b`、`r08c`、`v05`；
    - `D184`：`r03`；
    - `D185`：`r04`、`v09`；
    - `C-M1`：`q1`；
    - `R9`：`v16`、`v16c`、`v17`。
  - **新增接受：**
    - `D179`：`k1`；
    - `D186`：`r01`、`v14`、`v15`；
    - `D185` 反方向：`v11`。
  - **其他诊断变化：**
    - `C-m1`：`q2`；
    - `D186` + `D180`：`v13`；
    - `R9`：`v16b`；
    - `D181`：`v19`；
    - `v06` 多出一条 `E0339`。`v06` 是类型集候选上的 `op=` 错实例，原先只被无关的 `E0211` 拒绝，与 `r08c`、`v05` 同属“类型集候选的错实例”一行。
  - `library/`、`benchmarks/`、既有语料、历次验收探针没有变化。
  - 导出副本只取了 `compiler`、`library`、`benchmarks` 和 `docs` 下的 `.jn` / `.jni` / `.toml`（临时目录配额不够放整仓）。第一次漏了 `Tapestry.toml`，多模块包探针出现假差异，补上后与上面的结果一致。
- **守卫不变：** `r08`、`r08d`、`v07`、`v10`、`v12`、`v18`、`c1`～`c3`、`r06`、`r10`、`r12` 都不在 `impact_scan` 的变化列表里。
- **E23 / E24：** 健全性缺陷 0 / 0。
- **`fuzz --n 1000 --seed 20261118`（新种子）：** 变异体 769，健全性缺陷 0（内存）/ 0（类型）。

### 3.5 撤回变异（设计卡 §7.3）

做法：在 `a23e3879` 的导出副本上逐刀改 `decl_check.ts`，跑 `spec_corpus`，每刀之间恢复原文件。基线全绿。

| 刀 | 改法 | 变红的语料 |
| :--- | :--- | :--- |
| ① | `memberCallSig` 去掉 `implBoundFailures` | 7 条：E0339-N152 E0515-N14 E0515-N15 E0515-N16 E0515-N17 E0515-N18 E0515-N19；补 `E0515-N21` 后再跑多红 `E0515-N21`（方法版）。探针 `h1m`（方法调用）同时由 `E0515` 变为接受，证明两者共用一处 |
| ②a | 一元 `missing` 既不报也回退成操作数类型 | 5 条：E0339-N144 E0339-N145 E0339-N146 E0339-N147 E0339-N149 |
| ②b | 只让 synth 回退（照报 `E0339`） | 1 条：E0339-N149（多出 `E0345`） |
| ③ | 切片拼接拦截移回 `opCallOf` 之前 | 1 条：E0339-P32 |
| ④ | `memberCallSig` 不代入 impl 形参 | 17 条：E0345-N250 E0345-N251 E0345-N252 E0345-N253 E0345-N254 E0345-N255 E0345-N256 E0345-N257 E0345-N258 E0345-N259 E0345-N260 E0345-N261 E0345-N262 E0345-N263 E0345-N264 E0345-N265 E0345-N266 |
| ⑤a | `candOk` 按候选名重建 `TypeName` | 1 条：E0339-P35（`r08d` 守卫误拒） |
| ⑤b | `candOk` 先查头名表 | 3 条：E0339-N147 E0339-N148 E0339-N152 |
| ⑥ | `op=` 返回改回头名比较 | 3 条：E0339-N150 E0339-N151 E0339-P33 |
| ⑦ | `opCallOf` 不展开别名 | **0 条**。别名在 synth 阶段就已展开，`opCallOf` 收到的接收者都是展开后的；`r05` 原先漏过的根因是裸名表，不是别名。设计卡说这一刀会让 `r05` 变红，实测不成立。`opCallOf` 里的展开是冗余防线，在语料层造不出变红用例 |
| ⑧ | 用户算符命中后不返回、落进内建路径 | 6 条：E0339-P29 E0339-P32 E0345-P72 E0345-P73 E0345-P74 E0345-P77 |
| ⑨ | 统一登记不收默认体 | 3 条：E0317-N18 E0339-P34 E0515-N19 |

## 4. 第 3 段：常驻成对同构矩阵（`b121f047`）

`compiler/tools/op_method_parity.ts` 已加入 `regress`，编号 E39；回测清单 §1 已加 E39 一行，E16 基线也已更新。

- **格数：** 69 格，其中同构 66、预期分歧 3。预期分歧 3 格是 `own self` 不写 `own`、`heap` 接收者、`borrow` 接收者，各引 core/02 条文。
- **同构格的期望由规范推出：** 不只比两版是否一致。第 1 刀会让两版一起丢 `E0515`，靠期望码才抓得到。
- **“仅比结论”格：** `op=` 返回错实例一格。规范没有指定这里的码：算符写法报 `E0339`，方法写法 `a = a.m(b)` 报 `E0345`。
- **矩阵发现的问题：**
  1. 下标读在 `missing` 后又按内建 `isize` 规则判下标，多报一条 `E0345`。已改为只报 `E0339`，相对第 1 段的 `impact_scan` 结果不变。
  2. 方法调用无匹配 impl 时，`E0339` 之后会级联报 `E0346`，这是方法路径既有的问题。已登记 `D191`，矩阵里 13 格列为已登记差异。
  3. 我写的生成模板有错：`op=` 在非泛型 impl 里写了 `W<T>`。已改。
- **补格：** 补了设计卡列出的“形参名交叉”维度（`impl<A, B> P<B, A>`）的两组格。
- **实测：**
  - 在第 1 段提交 `8015caeb` 的导出副本上：不符 23 格，`D180`、`D181`、`D185`、`D186` 各维度都红；
  - 在本分支上：不符 0；
  - 撤回变异第 1、9 刀在矩阵上分别红 6、3 格。
- **门禁：** `regress` 39 / 39，`--catalog` 一致。

## 5. 补丁指标（`patch_census`，相对起点 `5d5f06fe`）

| 列 | 增减 | 说明 |
| :--- | :--- | :--- |
| S、F、T、W、K、G | 0 | `decl_check.ts` 仍为 S 5、F 3、T 4、W 33、K 0、G 6 |
| R | **+6**（`decl_check.ts` 133 → 139；合计 260 → 266） | 新增注释引用了用户裁定编号 `R5`、`R6`、`R9`，工具把它们算成轮次标记。这不是轮次补丁标记；`TEMP(D189)` 注释不计入 |

两个选择函数合一、删掉 `idx.operators` 都没有体现在 `F`、`T` 上，因为这两列不按这类函数和表计数。

## 6. 与设计卡的出入（不改设计）

1. **签名形态谓词：** 命名为单数 `operatorShapeError`，返回第一条违例。原因是声明处原本就是报一条就返回。
2. **一元内建接收者：** `unaryOp` 对内建接收者沿用现有规则：类型取操作数类型，`BUILTIN_HOSTS` 与非 `TypeName` 报 `E0339`。设计卡的 `unaryOpType` 对内建不支持的情形也给 `null`；这里没这样做，避免出现 §5 表外的变化。用户名义类型严格按设计卡处理，给 `null`。
3. **`TEMP(D189)`：** 5 处，不是设计卡写的 3 处，见 §3.3。
4. **撤回变异：** 第 ⑦ 刀造不出变红用例，第 ⑧ 刀按 v2 改写的形态做，见 §3.5。
5. **矩阵：** 方法侧 `E0346` 级联按 `D191` 列为已登记差异。

## 7. 新登记与补记

- **`D190`（Minor，跟踪项）：** 算符调用没有 `implId` 注解，这是 `R2` 取 A 的下游登记，附 (a)、(c) 两处口径差异。
- **`D191`（Minor）：** 方法调用无匹配 impl 时，`E0339` 后级联 `E0346`。
- **`D189` 补记：** `TEMP(D189)` 的位置，以及后端 `gen.ts` 里的同类构造。

## 8. 没有做的

- 交接单列明不做的 `D183`、`D187`、`D189`、`D182`、`D178` 都没有动。
- 本单不改 AST、后端、`jrt`、所有权检查（`R2` 取 A）。

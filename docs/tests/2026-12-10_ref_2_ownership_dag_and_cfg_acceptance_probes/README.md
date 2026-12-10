# Ref-2（`verify/ownership/` DAG 拆层 + `borrow_cfg/build.ts` 去全局变量）独立验收留出探针

报告：[`../2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md`](../2026-12-10_ref_2_ownership_dag_and_cfg_acceptance.md)

本单是纯结构重构，探针的判定口径是**与 merge-base 基线逐字节一致**（`jenny check --ai-json` 完整输出，含诊断码、位置与文案），而不是给出新的期望码。

| 文件 | 维度 | 内容 |
| :--- | :--- | :--- |
| `H01_local.jn` | 1 本作用域 | 本模块 `type V = []i64` / `MB = mut []u8` / `AR = arena Node` / `S = String` 别名；`Self.Item` 投影（`selfAlias` + `declIdx`）；`is some(s)` 窄化（`narrowSeq`）；循环冻结、`own` 后使用、同一调用两次 `mut` 实参（`callReserve`） |
| `H02_pkg/` | 2 成员导入 + 3 模块限定 | 依赖包 `libv` 导出同组别名与 `via_gt` / `first`；`import libv.{V, MB, S, Holder, via_gt, first}` 与 `libv.V`、`libv.MB`、`libv.via_gt(libv.Holder{..})`、`libv.AR` 两种写法成对 |
| `H03_samename/` | 4 同名异源 | 本模块 `type V = i64` / `S = i64` / `MB = []u8` 与 `libv.V` / `libv.S` / `libv.MB` 同名不同义（核对按模块挂的 `BcModule.typeEnv` 不串表） |
| `H04_pair/` | 5 `.jni`/`.jn` 配对 | 蓝图声明别名、trait 与函数签名，实现侧 `impl Gt for Box2` 的 `Self.Item`、签名契约路径的 `E0207`、`own` 后使用 |
| `H05_adv_erase_contract.jn` | 对抗 | `dyn` 擦除（`erasedOrigin` / 原 `erasing` 字段）× 前向引用函数的签名契约（原 `contractAccum` 累积、诊断后缀“此处使用签名契约”）× 循环不动点回滚 × 嵌套调用预约 |

## 复现

```bash
# 基线与待验各跑一遍，逐字节比较
for c in H01_local.jn H02_pkg/case.jn H03_samename/case.jn H04_pair/case.jn H05_adv_erase_contract.jn; do
  (cd <基线副本>/compiler && node src/jenny.ts check --ai-json <本目录>/$c) > /tmp/b.json
  (cd <待验副本>/compiler && node src/jenny.ts check --ai-json <本目录>/$c) > /tmp/c.json
  cmp /tmp/b.json /tmp/c.json && echo "$c SAME"
done
```

## `scripts/`（验收线一次性审计脚本，存证用，内含 `/tmp/acc_ref2/...` 绝对路径，复跑前按需改路径）

| 脚本 | 用途 |
| :--- | :--- |
| `norm.py` | 把基线 `class Checker` 178 个方法与拆后 `verify/ownership/*.ts` 顶层函数按规则归一（`ctx.state/fn/ledger/in.` → `this.`、`f(ctx, …)` → `this.f(…)`、`evalExpr(` → `this.checkExpr(`），逐函数比较，输出不一致函数的差异 |
| `reach.py` | 求 `originSet` / `erasedOrigin` 可达函数集，列出集合内调用 `originOf` / `loanOf` / `callApply` / `placeRoots*` / `originSet` 时没有透传 `walk` 的调用点 |
| `mut.py` | 在待验副本的 `/tmp` 拷贝上逐刀撤回变异（W1–W8）并跑 `spec_corpus` |
| `mutprobe.py` | 同一批变异下跑本目录 5 组探针（完整 JSON 对比）与 `tests/sema/run_tests.ts`、`type_tests.ts` |
| `basemut.py` / `basemut2.py` | 在基线副本的 `/tmp` 拷贝上做与 W1/W2/W3/W8 等价的变异（BW1/BW2/BW3/BW8），判定存活变异是否属基线既有覆盖缺口 |

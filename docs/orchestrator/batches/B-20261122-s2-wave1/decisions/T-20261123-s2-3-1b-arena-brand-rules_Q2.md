# T-20261123-s2-3-1b-arena-brand-rules · 决策单 Q2：规范裁定 · 按 Q1–Q3 裁定更新 S2.3-1b 第 0 步设计卡（品牌表示按任意具名类型通用化），实测追加核对两项均确认存在宿

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 待拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261123-s2-3-1b-arena-brand-rules · 按 Q1–Q3 裁定更新 S2.3-1b 第 0 步设计卡（品牌表示按任意具名类型通用化），实测追加核对两项均确认存在宿
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261123-s2-3-1b-arena-brand-rules @ 1fff0605

## 2. 完整背景与具体现象

本轮已按 2026-11-23 用户裁定（9dde69fb）完成 Q1–Q3 的第 0 步设计卡更新（含任意具名类型可带品牌实参的通用表示，及先登记 D243），并按交接单 L128–133 对两项宿主侧问题做了全量实测，两项均确认存在健全性缺口或规范空白，需用户拍板处置方式（Q4a/Q4b）：(1) Q4a（宿主 mut 传参整体重绑，已登台账 D244）：next/04 §4.5（L430）与 core/05 §6（L140）只把无品牌 mut BumpArena 传参列入调用方 kill 点（M-F2-02），只禁 mut BumpArena<'a>（E0106）与字段覆写 d.arena = ...（E0333），未覆盖品牌宿主以 mut 传参（如 f(mut d)、d.mut_method() 或泛型 fn replace<T>(mut dst: T, own src: T)）。即便在语法层禁止具名 mut d: Doc 上的 d = ...，泛型函数 replace<T> 在类型系统下无须任何约束即可合法接收 mut d 并整值替换、析构旧 d.arena；若调用方不将 mut 宿主传参作为调用方 kill 点，调用方此前取出的 d.root 会在旧域释放后继续免检直访，构成直接 UAF。(2) Q4b（static / @tls static / FiberLocal / shared 宿主路径，已登台账 D245）：next/04 §4.5（L434–437）仅规定经 gc 路径读出品牌字段一律展宽为无品牌 arena T，未规定经 @tls static 宿主读出品牌字段是否展宽。虽然 core/02 §2（L206）规定 @tls static 绑定只读（E0106），但它是非局部模块级静态项，在域结束第 2.3 步按初始化逆序封闭析构（core/05 §9 L210、next/03 §12），没有词法栈锚点；若不展宽，跨函数或在域拆除期其他 @tls 析构钩子中直访已封闭的静态宿主指针将构成悬垂访问。同时实测发现两处编译器基线偏差：verify/decl_check/decl_rules.ts:702-710 误把 @tls static 与 ThreadLocal<T> 一并报 E0713（违背 next/04 §6.1 L555 与 next/00 L247），且 static shared(mutex) Doc 在 mvp 与 --allow-vnext 均漏报 !Send E0704（0 错误通过）。

## 3. 实测证据与影响面

实测结果（分支 orch/T-20261123-s2-3-1b-arena-brand-rules，HEAD 1fff0605 / 本轮提交 6549d082，任务日志 docs/log/tasks/T-20261123-s2-3-1b-arena-brand-rules.md §6.4）：(1) 核对项 1：探针 t1_generic_replace_host（泛型 fn replace<T>(mut dst: T, own src: T) 传入 mut d1, own d2，Doc 含 BumpArena）实测 mvp 0 错误、--allow-vnext 0 错误（完全接受）；探针 t6_mut_host_rebind_valid_syntax（具名 fn replace_doc(mut d: Doc) 内整值重绑 d = Doc { ... }）无任何重绑拦截（仅无品牌构造报 W0204）。(2) 核对项 2：探针 h2a_global_static_host（全局 static Doc）正确报 E0704；探针 t2_shared_mutex_host（static G_DOC: shared(mutex) Doc = new shared(mutex) Doc { ... }）实测 mvp 0 错误、--allow-vnext 0 错误（decl_rules.ts:692 漏查 Send，而 BumpArena 为 !Send，违背 next/02 §5.2 L379）；探针 h2b/h2d/h2h（@tls static Doc / BumpArena）实测全报 E0713（decl_rules.ts:702 误合并 hasTls || isThreadLocal，违背 next/04 §6.1 L555、core/00 L118、next/00 L247）；探针 t5/tls_read_doc_method_mut_self 报 E0106（确认 @tls 绑定只读），tls_read_doc_readonly_method 报 E0348；探针 h2j_fiberlocal_host（static FiberLocal<Doc>）实测 0 错误，fl_escape_unbranded 经 read/write 闭包局部参数 d 访问（按 1b 规则 d 为闭包局部形参，存在品牌逃出闭包会被 E0322/展宽拦住）。(3) 台账已登记：docs/ledger/compiler.md D243（type_id.ts 两处偏差）、D244（mut 宿主重绑 UAF 缺口）、D245（static/@tls/shared 宿主路径）。

## 4. 备选方案详细对比

- **（推荐）1A + 2A 打包拍板并直接推进 1b：品牌宿主（及含品牌宿主的复合值）作为 mut 实参/接收者传参一律纳入调用方 kill 点（与 M-F2-02 同构）；经 static / @tls static 宿主读出的品牌字段一律展宽为无品牌 arena T（对齐 §4.5 gc 路径，方法内 self 仍免检）；D245 中 decl_rules.ts:702 的 @tls 误报 E0713 与 shared(mutex) 漏报 E0704 留另单修复，不扩 1b 范围**（选项 A）：优点：对具名函数、mut self 方法与泛型 replace<T>/swap<T> 均 100% 封闭健全，零新类型系统约束、无需拆单，立即进入 1b 编码；static/@tls 宿主与 gc 路径规则完全统一，杜绝域拆除期悬垂。缺点：调用 d.mut_method() 前缓存的 val r = d.root 跨调用后需重读 d.root 或改写 get()?；D245 的两处基线非品牌缺陷（@tls 误报 E0713、shared 漏报 E0704）留后续独立修。
- **同 A（1A + 2A），但要求本单顺手补上 decl_rules.ts 中 static shared(mutex) T 的 Send 校验（拦住 t2 漏报 E0704），@tls static 的 E0713 误报留另单**（选项 B）：优点：在 1b 内顺带封堵 static shared(mutex) Doc 跨线程携带 !Send BumpArena 的明显漏报，改动极小（decl_rules.ts 单点）；缺点：略微触及 shared 域检查范围，可能触发既有 shared 语料中非 Send 载荷的新拒（需先小范围实测回归）。
- **采用替代方案（例如 1B 禁止品牌宿主整值重绑并新增泛型 mut T 限制，或 2B 视 @tls static 为只读长寿宿主保留品牌免检）**（选项 C）：优点：若选 1B，d.mut_method() 可不杀调用方先前缓存的 d.root；若选 2B，@tls static 宿主读出字段可免 get()?。缺点：1B 破坏 swap<T>/replace<T>/Option<Doc>.take() 等通用泛型并需新增全语言特征约束，远超 1b 规模须拆单立提案；2B 需额外规定域拆除第 2.3 步 drop 钩子禁止访问已封闭 @tls 宿主的静态防线，否则存在析构期悬垂风险。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1b-arena-brand-rules_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261123-s2-3-1b-arena-brand-rules --choice A --note "简短说明"

## 拍板记录

（待拍板）
// ============================================================================
// prompts —— 各阶段提示词模板与结构化回执契约注入（设计 §4.3；协作规范“编排模式”条文）
//
// 提示词只写“做什么、边界、怎么交回执”。数字类事实（regress、patch_census、impact_scan、fuzz、probes）由主控实测后以事实块注入，
// 验收线不必重跑、也不得改写这些数字。回执 JSON 的字段与 AGENT_RECEIPT_SCHEMA 一致，由 CLI 的 --json-schema 约束。
// ============================================================================

import type { BlueprintMode, TaskSpec } from "./types.ts";
import { renderAcceptWriteRules, renderStdDesignWriteRules } from "./accept_rules.ts";
import { batchSeedRange } from "./seed_range.ts";

export interface PromptCtx {
  batchId: string;
  task: TaskSpec;
  /** 交接单与任务日志的仓库内相对路径 */
  handoffPath: string;
  logPath: string;
  branch: string;
  baseRef: string;
  /** 执行本阶段的 Agent 标识（提交前缀与 Agent: 尾标） */
  agentId: string;
  /** 本阶段要特别注意的补充（返工清单、预检失败日志尾部、用户决策说明等） */
  notes?: readonly string[];
}

const RECEIPT = [
  "完成后只输出一个 JSON 对象（不要 Markdown、不要多余文字），字段：",
  '  verdict：PASS | PASS_WITH_NOTES | MINOR_FIX | REWORK | NEED_HUMAN',
  "  commit：本轮最后一个提交的短哈希（没有提交填 null）",
  "  summary：一句话总结本轮产出",
  "  human_note（必填）：用 2～4 句通俗大白话写给项目负责人看，讲清这一步改了什么、查出什么、为什么退回或通过，禁止堆机器代码路径和模板套话",
  "  unexpected_notes：任务告知 / 需留意项数组（没有就是空数组 []；只写合并与后续排期需知情的技术/业务事实——如新登记台账、顺手根治的同源小问题、允许的已知漏报、门禁覆盖面提醒、范围/口径补记；每条 1 句提炼摘要，详细技术说明放在任务日志或验收报告“## 需留意事项（告知）”一节）",
  "  process_friction（必填，没有就填 []）：流程摩擦数组——仅限规则、SOP、交接单模板、提示词、编排器或工具本身互相冲突、缺口径、权限或能力受阻、不得不绕路的地方；每条 1 句写清“哪条规则或工具 / 要求什么 / 实际遇到什么 / 怎么处理的”，与任务日志或验收报告“## 流程摩擦”一节一致。技术分歧、门禁覆盖面提醒、新登记台账等属任务告知项，写进 unexpected_notes，不要写进这里",
  "  可选：step0_notes（PASS_WITH_NOTES 时要追加进交接单的补充要求）、rework_items（退回时的明确返工条目）、",
  "        metrics{regress, fuzz_seed, soundness_defects, impact_scan_unexpected}、",
  "        rework_assessment{auto_rework_ok, kind, same_root_cause, reason}（验收线 verdict 为 REWORK / MINOR_FIX 时必填，口径见验收提示词）、",
  "        friction_items[{category, summary, diag_codes?, root_cause?, action_taken?, ledger_id?}]（std_factory 验收线可选：AI 编码五向摩擦归因条目，category 取 SKILL_GAP | DIAG_RECIPE_WEAK | COMPILER_DEFECT | SPEC_FRICTION | MODEL_FLOOR）、",
  "        rework_target（std_factory 验收退回可选：DESIGNING | IMPLEMENTING，默认 IMPLEMENTING；design 模式蓝图契约/测试缺陷填 DESIGNING，实现缺陷填 IMPLEMENTING；frozen 模式严禁填 DESIGNING，蓝图缺陷须改报 NEED_HUMAN(SPEC_RULING)）",
  "  verdict 为 NEED_HUMAN 时必须带 human_gate{gate_type, background, evidence, options[{key,label,pros_cons,next_stage?}]}，",
  "  gate_type 取 SPEC_RULING | SCOPE_CHANGE | UNEXPECTED_IMPACT | REWORK_LIMIT | SOUNDNESS_REDLINE | MERGE_APPROVAL | RUNTIME_ERROR。",
  "  options[] 可选填 next_stage（DESIGNING | BLUEPRINT_REVIEW | STEP0_IMPL | IMPLEMENTING | ACCEPTING | HOLD | ABORT），按每个选项的真实去向填写：普通编译器单“先出结构方案/重写第 0 步设计卡”填 STEP0_IMPL（DESIGNING 与 BLUEPRINT_REVIEW 仅限 std_factory 蓝图流水线，普通单严禁填 DESIGNING），“直接退回编码修改/扩大范围”填 IMPLEMENTING，“确认放行/直接按已验收收尾”填 ACCEPTING，“暂停”填 HOLD，“终止”填 ABORT，避免选放行或选设计卡被路由到错误阶段。",
  "  background / evidence / options 写成能让用户直接拍板的完整文字：精确到规范条款、文件与符号、报错码和实测数字；不要贴源码片段或 diff。",
].join("\n");

const COMMON_RULES = [
  "通用规则（协作规范“编排模式”）：",
  "- 先读 AGENTS.md，再读交接单；语言规则只以规范为准，规范没写的不臆造，矛盾时用 NEED_HUMAN 停下，不自行择一。",
  "- 只改本单范围内的文件；遇到规范未定、范围要变、预测外影响时用 NEED_HUMAN 停下，不自行处理。",
  "- 只在本单分支上提交；不要 git push，不要切换或改写其他分支，不要碰主工作区（/home/ubuntu/workspace/jenny）。",
  "- 提交主题以 [<你的 Agent 标识>] 开头，结尾带 Agent:、Task: 尾标（格式见 docs/rules/git_commit.md 与协作规范 §3）。",
  "- 只报实测：日志里的数字必须是你实际跑出来的；没有实测的写成“目标值（待实测）”。",
  "- 不要用后台任务、定时续跑（ScheduleWakeup / Cron / Monitor）或子智能体：长命令直接前台等它跑完；交完 JSON 回执本轮即结束，交回执之后不要再继续做任何事。",
  "- 长命令显式传超时：可能超过 2 分钟的命令（regress --full、spec_corpus、fuzz、impact_scan、jrt_tests 等）在 Bash 工具里显式传超时参数（毫秒，如 1200000）前台等它跑完；万一仍被工具转入后台，用工具自带的读取输出等它结束，不要重跑同一条命令，也不要手动停掉再跑；超时上限仍不够才拆小。",
  "- 区分“任务告知项”与“流程摩擦”（两类事件分节记录，勿混写）：",
  "  1) 任务告知项（写进任务日志 / 验收报告的“## 需留意事项（告知）”与回执 unexpected_notes）：合并或后续排期需要知情的技术/业务事实——例如新登记台账、顺手同源修复、允许的已知漏报、门禁覆盖面提醒、业务裁定补记；没有写“无”。",
  "  2) 流程摩擦（写进任务日志 / 验收报告的“## 流程摩擦”与回执 process_friction，只读核对写进回执即可）：仅限规则、交接单模板、提示词、SOP、编排器或工具本身互相冲突、缺口径、做不到或不得不绕路的地方（最后做成了也要报；返工轮或后续阶段不重复上报前序阶段已报过的同一摩擦）；没有写“无”。纯技术分歧或覆盖面提醒不属于流程摩擦，请放进第 1 类。",
].join("\n");

/** 第 0 步核对（只读导出副本，不回写任何文件） */
const NO_GIT_STEP0_REVIEW_NOTE = [
  "导出副本说明（只读核对）：当前工作目录没有 .git 目录，不要执行 git add / git commit / git push 等任何 git 写操作；",
  "本阶段为只读核对，不要在导出副本里写任何文件（不要用 Write / Edit 创建或修改验收报告、交接单或任何文档——导出副本在结束后直接销毁，不会回写）；核对结论、补充点（step0_notes）、返工条目（rework_items）与流程摩擦（process_friction）全部写在最终 JSON 回执里即可。",
  "需要实测时可以在 /tmp 自建临时目录写临时探针（.jn / .jni / 小脚本），用导出副本的编译器跑（如 node <导出副本>/compiler/src/jenny.ts check /tmp/<目录>/case.jn），抽样复核设计卡里的关键判断或实施方提交的原型探针；用完删除该临时目录。",
  "你可以自由使用 Read / Glob / Grep 与 Bash 只读命令（如 grep、diff、node、管道等）核查代码与规范（严禁修改导出副本外的任何路径，尤其不要碰主工作区）。",
].join("\n");

/** 正式验收：验收专用 git worktree，验收线自己提交；可写范围由 accept_rules.ts 唯一定义生成（T-20261126-orch-acceptance-self-commit） */
function acceptWorktreeNote(c: PromptCtx, o: { workDir: string; accBranch: string; accTip: string }): string {
  return [
    "工作目录说明：当前工作目录是验收专用 git worktree（" + o.workDir + "，分支 " + o.accBranch + "，起点 " + o.accTip.slice(0, 8) + " 即待验提交，已挂载 compiler/node_modules）。你可以直接使用 Read / Glob / Grep / Bash / Edit / Write（已放开 diff、grep、管道、重定向与 /tmp 临时目录）。",
    "写完产出后自己提交：git add 具体文件，再 git commit；可以分多次提交。提交主题以 [" + c.agentId + "] 开头，结尾带 Agent: " + c.agentId + "、Task: " + c.task.id + " 与 Co-Authored-By 行（commit-msg 钩子会检查）。不许 git push、rebase、reset、commit --amend，也不许合并别的分支；回执返回前把工作区提交干净（运行缓存已被 .gitignore 忽略）。",
    "验收线可写范围（pre-commit 钩子与编排器收单都按这份规则检查，越界的提交会被当场拒绝；收单时仍不合规会续接本会话要求你追加修正提交，再不合规则整单熔断交用户）：",
    renderAcceptWriteRules(c.handoffPath),
    "编排模式下，docs/rules/acceptance_sop.md §2.1（导出待验与基线副本）与 §2.3（preflight / patch_census / impact_scan / fuzz / formal_check（X1–X6，PREFLIGHT 同提交结果直接复用））均已由主控代跑并填入下方“主控实测事实”，直接采用事实块数字即可，不要重跑。",
    "审阅改动可直接用 `diff -ru <baseDir>/compiler/src ./compiler/src` 等命令对照只读基线副本；做 §4 撤回变异或批量跑探针时，在 /tmp 建临时副本操作（复制整个验收 worktree，只排除 .git 与 node_modules 软链，保留 docs/——spec_corpus 与 regress 的 E28、E32、E33、E36 要读 docs/design/ 规范与 docs/tests/ 探针，去掉 docs/ 会 ENOENT；compiler/ 依赖 library/ 等同级目录，只复制 compiler/ 会让 spec_corpus 误报；再把 compiler/node_modules 软链进临时副本，测完删除临时目录；单个变异可用 `node compiler/tools/spec_corpus.ts --only=<码或ID列表>` 加速定位），不要在验收 worktree 里改 compiler/。",
  ].join("\n");
}

/** 本批次 fuzz 号段与登记表格式：号段数字由 batchSeedRange 算出直接写进提示词，实施方不必反查 store.ts（T-20261127-orch-prompt-friction） */
function seedRangeNote(c: PromptCtx): string {
  const [lo, hi] = batchSeedRange(c.batchId);
  return "本批次 fuzz 号段为 [" + lo + ", " + hi + ")（store.ts batchSeedRange 按批次 ID 算出，同批恒定），从 " + lo + " 起顺序取第一个未用的号，不许越段；" +
    "取号前与全局 docs/tests/fuzz_seeds.json 的 historical_used_seeds、allocations 以及本批次表已有 allocations 去重。" +
    "本批次登记表格式：{\"schema_version\": 1, \"batch_id\": \"" + c.batchId + "\", \"seed_range\": [" + lo + ", " + hi + "], \"allocations\": [{\"seed\": <号>, \"task_id\": \"" + c.task.id + "\", \"phase\": \"IMPLEMENTING\", \"allocated_at\": \"<ISO 8601 时间>\"}]}；" +
    "表不存在时按此格式新建，已存在时只往 allocations 末尾追加；";
}

/** 返工轮铁律 5 刹车（AGENTS.md §3 铁律 5、implementation_sop.md §4 第 4 条；T-20261127-orch-prompt-friction） */
const REWORK_BRAKE = (c: PromptCtx): string =>
  "铁律 5 刹车（AGENTS.md §3 铁律 5、docs/rules/implementation_sop.md §4 第 4 条）：同一根因类连续两轮复发，或上一轮修复引入了新缺陷（修一破一）时，立即停止改代码，不得继续打补丁；" +
  "在任务日志 " + c.logPath + " 写出完整真值表 / 结构方案（结构方案按 implementation_sop.md §4.1 第 7 条与 §4.2 结构设计卡），提交后返回 verdict = \"NEED_HUMAN\"（gate_type REWORK_LIMIT）并附完整 human_gate，等用户确认后再动手。";

const head = (c: PromptCtx, role: string): string =>
  ["你是 " + c.agentId + "（" + role + "），正在执行编排批次 " + c.batchId + " 里的任务 " + c.task.id + "：" + c.task.title + "。",
   "交接单：" + c.handoffPath + "；任务日志：" + c.logPath + "；工作分支：" + c.branch + "；对照基准：" + c.baseRef + "。"].join("\n");

const notes = (c: PromptCtx): string => (c.notes === undefined || c.notes.length === 0 ? "" : "\n本轮补充（务必处理）：\n" + c.notes.map((n, i) => (i + 1) + ". " + n).join("\n") + "\n");

/** 开工前只读智能体检（脚本快速分支/提交预检未通过时触发） */
export function promptPrestartCheck(c: PromptCtx, o: { planStatus: string; anomalies: readonly string[] }): string {
  return [
    head(c, "开工预检智能体检，只读"), "",
    "重要约束：本阶段为【严格只读】开工预检，严禁修改任何文件，严禁执行任何 git 写命令（add / commit / push / checkout / branch -D 等）。",
    "背景：plan.md 记录本任务执行状态为“" + o.planStatus + "”，但编排器快速分支/提交预检发现了以下疑点：",
    ...o.anomalies.map((a, i) => (i + 1) + ". " + a), "",
    "请你用只读工具（Read / git log / git show --stat / git branch / git status）核查交接单（" + c.handoffPath + "）、任务日志（" + c.logPath + "）和上述疑点对应的提交/分支，然后判断本任务现在能否安全从 " + c.baseRef + " 开工：",
    "- 可以安全开工（例如疑点提交只是批前起草交接单并顺带同步复核探针/台账/规划文档，尚未真正实施）：输出 verdict = \"PASS\"，commit = null，并在 human_note 用 2～3 句人话说明核查事实与放行理由；",
    "- 不能安全开工（例如任务其实已经实施合入、残留工作分支里有未合入代码、排他锁属于其他正在运行的任务，或交接单与仓库现状存在实质矛盾）：输出 verdict = \"NEED_HUMAN\"，commit = null，必须填写完整的 human_gate（gate_type 用 RUNTIME_ERROR 或 SCOPE_CHANGE，在 background/evidence 中说清具体问题点，并给出供用户直接拍板的选项，例如 A 强行开工 / B 标为已完成 / C 暂停人工处理）。",
    "", RECEIPT,
  ].join("\n");
}

/** 第 0 步：扫描触点，写设计卡与 impact-predict 预测清单 */
export function promptStep0Impl(c: PromptCtx): string {
  return [
    head(c, "实施线，第 0 步"), "", COMMON_RULES, "",
    "本阶段只做第 0 步，不写实现代码：",
    "1. 扫描本单的触点（涉及的规范条款、编译器模块、生成物、语料、库），确认没有需要新增的平行状态表；凡涉及“逐文件清理清单”，须写明实际检索目录与关键词/正则，方便验收线同口径复核；",
    "2. 在任务日志 " + c.logPath + " 里写设计卡（改什么、不改什么、失败关闭防线、探针维度；若交接单另指定共用设计卡路径如 docs/plan/*.md，则将完整设计卡写到指定路径，并在任务日志保留核心摘要、双向链接与 impact-predict）；失败关闭（FC）清单须按 AST 消费点系统清点（例如所有消费该类型/值的表达式、语句、模式解构与下游分析），不只按表面写法枚举；",
    "3. 同一份任务日志里写 ```json impact-predict 代码块，字段 expected_new_reject / expected_new_accept / expected_other_change（文件路径数组，默认都是空数组），列出你预期会变化的语料文件；",
    "3b. 设计卡里需要确认的事项分两节写（docs/rules/implementation_sop.md §4.2）：① “## 待用户裁定项”（必写，没有就写“无”）：只放规范空白 / 矛盾、范围或方案取舍、交接单要求开跑前由用户确认但交接单里还没有记录确认结果的事项，非空一律停单交用户；② “## 请验收线确认项”（可选）：现行规范或交接单已有明确依据、仅请核对线确认理解或工程口径的事项，逐条写明依据，由核对线直接答复，不为此停单；拿不准归哪一节的放“## 待用户裁定项”；",
    "3c. 若在导出副本上做过原型或探针实测，把探针源文件提交到 docs/tests/<日期>_<任务短名>_step0/，并在设计卡里写原型改动摘要（改了哪些文件、函数，各自改什么），供核对线复核；原型代码本身不提交；",
    "4. 减少不必要停单与连带修复分流（见 docs/rules/implementation_sop.md §4.3）：扫描中发现基线既有的小问题时，若同时满足【同触点（同文件/同入口）、规范明文（零待裁定）、小改动（约 ≤ 30 行 + 2～3 条正反例）、边界可控（可写进 impact-predict 与 FC 清单）】4 项门槛，可在设计卡“改什么”单列为连带修复项一并纳入，不必为此发 NEED_HUMAN 停单；不满足门槛且属不同根因的既有问题，直接登记台账（新增 D/T/G 编号统一先运行 node tools/ledger_seq.ts alloc <D|T|G> <数量> --task " + c.task.id + " 从远端孤儿分支取号，严禁凭本地最大号手编防撞号）、在设计卡“不改什么”和回执 unexpected_notes 中写明后继续提交（仅在是否同根因存疑、超出 4 项门槛需扩大范围、规范未决或出现预期外误拒时停下问用户）；",
    "4b. 若交接单要求实施方自跑新种子 fuzz，编排模式下须从本批次 docs/orchestrator/batches/" + c.batchId + "/fuzz_seeds.json 的号段顺序取未用种子并规划追加进该表 allocations（phase: \"IMPLEMENTING\"），严禁修改全局 docs/tests/fuzz_seeds.json（避免并行批次合并冲突与主控撞号）；" + seedRangeNote(c),
    "5. 提交（含任务日志）。", notes(c), RECEIPT,
  ].join("\n");
}

/** 第 0 步核对（验收线，在导出副本上只读核对，评审意见写进回执） */
export function promptStep0Review(c: PromptCtx, o: { exportDir: string }): string {
  return [
    head(c, "验收线，第 0 步核对"), "", COMMON_RULES, "",
    "你的工作目录是 git archive 导出的只读副本（" + o.exportDir + "，没有 .git）；不要改 compiler/、library/、规范。", NO_GIT_STEP0_REVIEW_NOTE,
    "核对实施方在任务日志里写的设计卡与 impact-predict 清单，按 docs/rules/acceptance_sop.md §6.1 给结论：",
    "- 只读核对边界：只审设计卡结构、触点完整性与 impact-predict 是否明显遗漏（基于现行代码与规范），不要求复现实施方在导出副本上跑出的原型实测数字或审阅原型 diff；数字实测统一留待 PREFLIGHT / ACCEPTING 由主控验证；实施方按 implementation_sop.md §4.3 纳入满足 4 项门槛（同触点、规范明文、小改动、边界可控）的连带修复项时，核对无误可直接 PASS / PASS_WITH_NOTES 放行，不必为此发 NEED_HUMAN；",
    "- PASS：触点完整、无平行状态表、失败关闭防线齐全、预测清单合理；",
    "- PASS_WITH_NOTES：方向与结构正确，仅有少量明确补充点——把补充点写进 step0_notes（编排器会追加进交接单并直接进入编码）；step0_notes 仅限工程/验证/流程类补充（如补探针维度、补撤回变异点、对齐已有规范条款、修种子登记位置），严禁借 step0_notes 新增规范未明写的语言语义或扩大报错范围——凡拟要求新增静态报错/限制的，须先逐字核对现行规范与基线，规范未写明或存疑的一律改给 NEED_HUMAN 交用户拍板；",
    "- MINOR_FIX：缺关键触点或预测清单格式有误——把必改条目写进 rework_items（只允许退回重写 1 次）；若同时需要答复实施方提出的口径问题，可一并填进 step0_notes，编排器会合并传回实施方；",
    "- NEED_HUMAN：方案实质为平行表补丁、触及规范未决问题或范围存疑——附 human_gate（各选项标明 next_stage）；",
    "- 两类确认项分开处理（docs/rules/acceptance_sop.md §6.1）：仅“## 待用户裁定项”非空（或交接单要求开跑前确认、确认结果没有记录）时，不论结构是否合格，一律给 NEED_HUMAN，把全部待用户裁定项汇总进同一张 human_gate（每项写清选项与推荐），结构上的补充点一并写进 rework_items / step0_notes，避免进入编码后再停单；",
    "- “## 请验收线确认项”（可选节）里的事项，直接在 step0_notes 逐条答复放行（verdict 用 PASS_WITH_NOTES），不为此给 NEED_HUMAN；若判断某项实际涉及规范未决、范围取舍或扩大报错范围，仍转 NEED_HUMAN；",
    "- 发现交接单引用规范有误或内部条款自相矛盾时，按“铁律 1（现行规范） > 更具体条文 > 泛泛概括”裁断，把裁断写进 step0_notes 落盘并放行；仅涉及规范空白 / 新语义或需改动范围时才给 NEED_HUMAN（规范卷之间、规范与编译器的矛盾不属交接单错漏，仍按铁律 1 交用户裁定）；",
    "- 设计卡缺“## 待用户裁定项”一节时按 MINOR_FIX 退回补写（“## 请验收线确认项”可省略）。", notes(c), RECEIPT,
  ].join("\n");
}

/** 编码 / 返工 */
export function promptImplementing(c: PromptCtx, o: { rework: boolean }): string {
  return [
    head(c, o.rework ? "实施线，返工" : "实施线，编码"), "", COMMON_RULES, "",
    o.rework ? "这是返工轮：先处理下面的返工清单，再按原交接单收尾。若返工清单或主控 fuzz 报告的问题根因清晰且属本单范围可修，直接修复并自检提交；若排查后确认属规范空白/矛盾、既有缺陷或需改动架构，不要硬打补丁，直接返回 NEED_HUMAN 并附完整 human_gate 交用户裁定。" : "按交接单实现，流程 plan → log → tests：先写用例跑红，再实现。",
    ...(o.rework ? [REWORK_BRAKE(c)] : []),
    "改动涉及控制流壳或类型推导（如字面量定型、期望类型下推）时，按 docs/rules/implementation_sop.md §5 G2 ④ 的控制流壳正交核查清单逐格核对并落成矩阵或语料，不只测出问题的那一格。",
    "收尾必做：",
    "1. 任务日志 " + c.logPath + " 写全（做了什么、提交、验证、没做 / 交接；日志只写提交态实测数字）；新增反例语料一个分支一个文件（spec_corpus 按文件比较诊断码集合，合写会让撤回变异查不出漏测）；代码注释引用设计卡条款号写成“设计卡 R3”，不要写裸 R3（patch_census 会把裸 R<数字> 计为轮次补丁标记）；",
    "2. 在交接单 " + c.handoffPath + " **全文最末尾**追加“" + (o.rework ? "## 完成情况汇总（返工）" : "## 完成情况汇总") + "”" + (o.rework ? "（必须位于既有“## 验收结论”之后，严禁插在验收结论之前，否则 preflight 第 2 项会退回）" : "") + "，状态只写到“🔎 自检通过，待独立验收”；",
    "3. 交接单点名了台账编号时更新对应台账（卡片式台账如 compiler.md：在总览表更新短状态/排期，并在详情卡片的“- **状态轨迹**：”末尾追加新子项，不删改既有轨迹；表格台账：状态列只追加；新增 D/T/G 条目须先运行 node tools/ledger_seq.ts alloc <D|T|G> <数量> --task " + c.task.id + " 从远端孤儿分支取号，严禁手编防撞号；返工拆语料时可同步更新本单新增条目的用例说明），否则在任务日志里写“无需更新台账”；",
    "   交接单点名了提案（docs/design/specs/proposal/ 下的文档）并由本单落地时，同步两处状态：提案卷首在原“> **状态**”行之上新增一行“> **状态（<日期> 实施完成）**：……实施单 " + c.task.id + " 自检通过，待独立验收”（卷首用“- **状态”列表格式的提案沿用列表格式），提案总表 README.md 中该提案一行的状态栏按最新阶段更新为同样口径（总表不强求像 R15 台账那样保留每段历史）；默认只改状态、不改提案正文；仅当交接单或用户决策明确要求在指定条款补充修订/更正注记时，在对应位置追加注记并保留原拍板原句；",
    "4. 优先用主控自检命令 `node tools/orchestrator.ts verify` 完成提交态回归与预检（代码与局部单测提交干净后直接运行，默认跳过第 2 项三件套闭环、由主控在重型门禁锁下统一跑 preflight + 实施期回归 + --catalog 并把结果入账；`verify` 需跑约 5～10 分钟，务必显式传足够长的 shell 超时〔≥ 15 分钟〕前台等待完成、不要后台化，且返回前不要改动或提交工作区，否则本次自检会因工作区/HEAD 漂移作废不入账；失败就在当前回合原地修复提交再重跑 `verify`，无需走预检返工；通过后把 `verify` 回传的实测数字写入任务日志与交接单完成情况汇总、仅提交文档改动，PREFLIGHT 将秒级复用本次实测结果；按实施 SOP §5 默认不跑 --full，除非改动触及 state_reset.ts / check_file.ts / jenny.ts / jenny_cli.ts / spec_corpus.ts / regress.ts / corpus_bundle.ts / corpus_bundle_lib.ts / state_scan.ts / state_guard.ts〔见 gates.ts E16X_FULL_TRIGGERS〕或新增模块级可变状态等例外，此时可另跑 `cd compiler && node tools/spec_corpus.ts --cross-check`）；若不在编排会话内无法调 `verify`，退回手动跑 node tools/preflight.ts --task " + c.task.id + " --base " + c.baseRef + " 与 cd compiler && node tools/regress.ts && node tools/regress.ts --catalog；若本单自跑新种子 fuzz，种子须取自并追加登记到本批次 docs/orchestrator/batches/" + c.batchId + "/fuzz_seeds.json（phase: \"IMPLEMENTING\"），不得改写全局 docs/tests/fuzz_seeds.json；" + seedRangeNote(c),
    "   改动触及 formal/（Lean 源、formal/tla/、formal/vectors/）时，preflight 第 9 项会跑 node tools/formal_check.ts（--mode lean 需要 lake，--mode tla 需要 TLC），缺工具即判失败；不许手改 formal/vectors/*.json——登记差异豁免改 compiler/tools/formal_diff.gaps.json，改了生成源就运行 node tools/formal_check.ts sync 并与生成源同批提交；",
    "5. 全部提交完毕（工作树干净、没有未追踪文件）。", notes(c), RECEIPT,
  ].join("\n");
}

/** 验收前合并解冲突：任务分支与最新基准合并有冲突时，由验收线在验收 worktree 里解冲突并提交为一笔单独 Merge commit */
export function promptAcceptMergeConflict(
  c: PromptCtx,
  o: { workDir: string; accBranch: string; accTip: string; baseRef: string; mergeTarget: string; conflictFiles: readonly string[] },
): string {
  return [
    head(c, "验收线，验收前合并基准并解冲突"), "", COMMON_RULES, "",
    "工作目录说明：当前工作目录是验收专用 git worktree（" + o.workDir + "，分支 " + o.accBranch + "，起点 " + o.accTip.slice(0, 8) + "，已挂载 compiler/node_modules）。",
    "背景：进入独立验收前，编排器尝试把最新基准 " + o.baseRef + "（" + o.mergeTarget.slice(0, 8) + "）合并进任务分支 " + c.branch + " 时出现冲突，涉及文件：",
    ...o.conflictFiles.map((f) => "- " + f),
    "",
    "本步只做合并解冲突（先不写验收报告、不写验收结论；解完合并提交后，主控会在合并后的提交上实测全量回归与 E16x（--full --fast / 敏感入口 --full）、--catalog、patch_census、impact_scan、fuzz，再续接本会话由你完成正式独立验收）：",
    "1. 在当前目录执行 `git merge --no-ff " + o.mergeTarget + "`（不要 rebase、不要 reset、不要 push，不要碰主工作区）；",
    "2. 逐个解决上述全部冲突：",
    "   - 生成物（`*.gen.ts`、`GRAMMAR_CHECKLIST.md`、`reference/17_builtins_registry.md` 等）按真值源重跑对应 `*-sync` 生成，禁止手改；带冲突标记的文件会让 `*-sync` 直接 SyntaxError，所以先清冲突标记（生成物用 `git checkout --theirs <生成物>` 取基准版本，或手工删掉 <<<<<<< / ======= / >>>>>>> 标记段；真值源本身冲突时先按代码冲突规则合好真值源），再重跑对应 `*-sync` 并 git add 生成结果，不要带着冲突标记直接跑；",
    "   - 本批次 `plan.md`（docs/orchestrator/batches/" + c.batchId + "/plan.md）冲突：保留双方任务行的并集即可，ORCH 锚点块（<!-- ORCH:BEGIN:… --> … <!-- ORCH:END:… -->）之内由编排器 plan_sync 重写，不必逐字调和；",
    "   - 台账/语料/种子编号撞号时，保留基准条目并把本单新增条目顺延或用 `node tools/ledger_seq.ts alloc` 领新号；",
    "   - 代码或规范冲突时，合并保留双方语义；若存在无法自行取舍的规范矛盾或实质范围冲突，执行 `git merge --abort` 保持工作树干净并返回 `verdict = \"NEED_HUMAN\"` + 完整 `human_gate` 交用户裁定；",
    "3. 解完后运行四大一致性检查 `cd compiler && node src/jenny.ts grammar-check && node src/jenny.ts diag-check && node src/jenny.ts attr-check && node src/jenny.ts builtin-check` 与类型检查 / 关键测试确认无破坏（冲突涉及 tools/ 时，类型检查用 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`——worktree 里 tools/ 没有自己的 node_modules，只能借 compiler/node_modules 的 tsc），将所有解冲突结果提交为**唯一一笔 Merge commit**（pre-commit 钩子已对本笔授权合并放行文件范围，但仍拦截禁改路径、密钥、真值源漂移与 tools 类型错误；提交主题写 `[" + c.agentId + "] Merge " + o.baseRef + " into " + c.branch + "` 或以 `Merge ` 开头，带 `Agent:` / `Task:` 尾标）；",
    "4. 提交后确认工作树干净，返回 `verdict = \"PASS\"`，`commit` 填该 Merge commit 短哈希，在 `summary` 与 `human_note` 简述每个冲突文件的取舍（主控会传入正式验收步，供你在验收报告单列 `## 合并解冲突清单`）。",
    notes(c), RECEIPT,
  ].join("\n");
}

/** 正式验收（第二阶段：主控已算好事实，验收线专注判断与对抗探针） */
export function promptAccepting(
  c: PromptCtx,
  o: {
    workDir: string;
    accBranch: string;
    accTip: string;
    baseDir?: string;
    facts: string;
    rework: boolean;
    reportName: string;
    mergeResolution?: { target: string; mergeCommit: string; files: readonly string[]; summary: string };
  },
): string {
  const sect = o.rework ? "## 复核结论" : "## 验收结论";
  const baseLine = o.baseDir !== undefined && o.baseDir !== ""
    ? ["基线对照副本（只读，merge-base）：" + o.baseDir + "（已挂载 compiler/node_modules）。如需判断验收中发现的问题是否为本单引入，可直接读取该目录或运行 node " + o.baseDir + "/compiler/src/jenny.ts ... 做真实基线对照，严禁修改基线副本。"]
    : [];
  const mergeLine = o.mergeResolution === undefined
    ? []
    : [
        "合并解冲突记录：本轮验收前已由你合并最新基准 " + o.mergeResolution.target.slice(0, 8) + "（Merge commit `" + o.mergeResolution.mergeCommit + "`，涉及：" + o.mergeResolution.files.join("、") + "；摘要：" + o.mergeResolution.summary + "），主控已在合并后提交上跑完下述全量实测。请在验收报告 `docs/tests/" + o.reportName + "` 中单列 `## 合并解冲突清单` 一节，逐文件记录冲突原因与取舍依据。",
      ];
  return [
    head(c, o.rework ? "验收线，返工复核" : "验收线，独立验收"), "", COMMON_RULES, "",
    "按 docs/rules/acceptance_sop.md 验收：", ...baseLine, ...mergeLine, acceptWorktreeNote(c, o),
    "- 只做判断与对抗：五维留出探针（本地、成员导入、模块限定、同名异源、配对 .jni/.jn）、撤回变异、核对实施方报的数字是否实测、台账状态是否只追加、每项修复的修法性质；",
    "- 不要改 compiler/、library/ 与规范；只写上面“验收线可写范围”列出的文件；",
    "- 台账收尾由验收线负责（合入后没有别的环节补）：结论为“已验收”时，交接单写明由本单关闭的台账条目在状态轨迹末尾追加“→ **已验收（根本，报告 " + o.reportName + "）**”（修法是临时措施时写“已验收（临时措施，报告 …）”），卡片式台账同时将总览表对应行“状态”更新为“已验收”；交接单写明本单只推进、不关闭的条目，只在状态轨迹末尾追加“→ 本单范围已验收（报告 " + o.reportName + "），条目仍开放”，不改总览表状态；结论为退回返工或不通过时不追加；",
    "- 提案状态收尾：交接单点名的提案由本单落地、且结论为“已验收”时，在提案卷首最新一条状态行（以“> **状态”或“- **状态”开头）末尾和提案总表该提案一行的状态栏末尾追加“ → **已验收（报告 " + o.reportName + "）**”；提案只被本单部分落地（交接单写明只落地其中某步 / 某几节）时改为追加“ → **本单部分已验收（报告 " + o.reportName + "）**”；只许改这两类状态行（proposal/README.md 里的批次对账表等汇总表不动，留波次出口核对）；",
    "- 待办总表收尾：结论为“已验收”时，若 `docs/plan/todo.md` 中存在本单对应的 `- [ ]` 待办行，顺手将其勾选为 `- [x]` 并在原条目末尾追加“ ✅ <日期> · 已验收（报告 `" + o.reportName + "`）”（仅改该待办行，严禁删改其他条目、标题或顶部 `> **最后更新：**` 行，避免并行批次合并冲突）；",
    "- 验收中发现的、不是本单引入的问题，在对应台账新增条目：新编号直接运行 node tools/ledger_seq.ts alloc <D|T|G> <数量> --task " + c.task.id + " 从远端孤儿分支领正式号（严禁凭本地最大号手编）；领号失败时才退回填占位号 D_NEW_1 / T_NEW_1 / G_NEW_1，由主控收单后领号替换（会记一条流程摩擦）；卡片式台账须同时补总览行与详情卡片（来源写本报告名与探针名，状态轨迹写“开放（…）”），并在报告与 unexpected_notes 里醒目列出；若经 merge-base 基线副本实测确认属基线既有且与本单根因独立（范围外、不阻塞本单目标），不计入 metrics.soundness_defects，不为此中断本单（本单合格时直接给 PASS_WITH_NOTES 放行）；上一轮已登记留后续单的既有缺陷同理，复核轮注明仍开放即可，不重复计入；",
    "- 验收报告写入 docs/tests/" + o.reportName + "（文件名以本提示词为准；交接单另写了报告名的，照本提示词写并在报告里注明）；",
    "- 在交接单 " + c.handoffPath + " 末尾追加“" + sect + "”，第一行固定写“- **结论：** 已验收”（或“退回返工”“待用户裁定”“不通过（待用户裁定）”；本单修复合格、仅因外部/范围裁定挂起时优先写“待用户裁定”）；",
    "- 下面的事实块是主控在导出副本上确定性实测的数字，不要重跑、不要改写、不要自己编数字；主控不再在进验收前硬拦截异常项，全部交由你结合代码与基线副本判断：",
    "  · 若事实块标出 `impact_scan` 预测外变化、`catalog`、`probes` 或 `fuzz` R5b 等异常项：请逐项核查原因——若属并行单新合入探针、合理去叠报等非本单回归，在验收报告说明依据并记入 `unexpected_notes` 后可直接给 `PASS_WITH_NOTES` 放行；`impact_scan` 只有预测外变化才算异常——实施方的预测写在合并基准之前，合并后由基准新带入的文件（merge-base 之后基准侧新增或改动的语料）受本单预期改动影响而变化的，核实与设计卡意图一致后在验收报告补记预测、按 `PASS_WITH_NOTES` 放行，不按退回处理；若属本单回归或遗漏，给 `REWORK`（附清晰返工清单与 `rework_assessment`）或 `NEED_HUMAN`；",
    "  · 若事实块标出【硬红线】（`regress --full` 失败、`formal_check` 失败、或 `fuzz` 存在未确认基线既有的健全性缺陷）：严禁直接给 `PASS / PASS_WITH_NOTES`（收单会被硬底线拦截），须结合基线副本判断根因后给 `REWORK`（本单健全性缺陷须照实填 `metrics.soundness_defects` 与 `rework_assessment`）或 `NEED_HUMAN`（附完整 `human_gate`）；",
    "- 健全性缺陷分层处理（metrics.soundness_defects 只计本单引入或本单范围内的新发现缺陷，不含经基线确认既有且根因独立的范围外缺陷，也不含上轮已登记的既有缺陷）：",
    "  · 绝不允许带本单健全性缺陷给 PASS / PASS_WITH_NOTES（若 soundness_defects > 0 仍给 PASS，编排器会强制红色熔断）；",
    "  · 首轮发现本单引入、根因清晰的局部漏路径/健全性缺陷：可自主给 REWORK 并写明 rework_items（同时照实填 soundness_defects 留档），编排器自动退回实施线修复（第 2 轮仍未清零才会强制熔断）；",
    "  · 经基线对照确认属基线既有、与本单根因独立且不在本单范围内的缺陷：新增台账条目 + 在报告与 unexpected_notes 醒目列出，不计入 soundness_defects；若本单自身修复合格，直接给 PASS_WITH_NOTES 放行，不必停单；",
    "  · 事实块里“主控基线重放”判为基线既有的 fuzz 缺陷：这就是主控在 merge-base 基线副本上实测的基线证据（逐条缺陷程序在两侧各用自己树的检查器与参考执行重放、判定口径同 fuzz），主控因此未退回返工、未计返工轮次；按上一条处理——先查台账是否已登记同一缺陷（已登记只在报告引用、不重复登记），未登记的领号登记，与本单是否同根因存疑时发轻量 NEED_HUMAN；不必重跑 fuzz 复现；",
    "  · 若属规范空白/矛盾、需变更范围/方案、结构性补丁，或无法确认是否本单引入/是否同根因存疑需用户定夺：给 NEED_HUMAN 并附完整 human_gate，且为每个选项标明 next_stage（如“本单直接收尾”填 ACCEPTING、“退回修改”填 IMPLEMENTING、“暂停”填 HOLD）。",
    "- 退回（REWORK / MINOR_FIX）时必须填 rework_assessment，判断这次返工能否不经用户、由编排器直接交回实施线：",
    "  · kind：test_gap（只缺测试锁 / 探针，实现已核对正确）| doc_fix（文档、台账、提案状态等文字修正）| local_fix（根因清晰、在本单范围内的局部实现修复）| structural（要改结构 / 架构，或修法是平行表、按语法形状特判这类补丁）| spec_gap（规范空白或矛盾）| scope_change（要扩大或缩小已确认范围）；",
    "  · same_root_cause：本次问题与此前任一轮返工是否同一根因（同类问题连续复发属铁律 5，须停下写结构方案）；",
    "  · auto_rework_ok：只有 kind 属前三类、不是同一根因、rework_items 明确到实施线照做即可时才填 true；reason 用一句话写依据；",
    "  · 编排器在基础额度（默认 1 轮）内照常自动返工；超出后只按这份判断决定自动续返工（返工总上限默认 3 轮）还是熔断交用户。照实判断，不要为少打扰用户而放宽；复核轮仍有本单健全性缺陷时不论判断如何都会熔断；",
    "  · 复核轮若认为更合适的处置是登记新台账、本单直接收尾（等于缩小已确认范围，须用户同意），改给 NEED_HUMAN（gate_type REWORK_LIMIT），选项 A 直达收尾填 next_stage ACCEPTING，选项 B 退回修改填 IMPLEMENTING。",
    "- 结论映射：已验收 → verdict PASS（发现范围外既有缺陷已登记台账或有小提醒时用 PASS_WITH_NOTES，并把摘要写进 unexpected_notes）；可修的机械 / 漏测 / 根因清晰局部漏路径 → REWORK 并写明 rework_items 与 rework_assessment；",
    "  规范冲突或需要用户裁定 → NEED_HUMAN 并附 human_gate。", "",
    "主控实测事实：", o.facts, notes(c), RECEIPT,
  ].join("\n");
}

/** 收单检查不通过时续接验收会话（同一 sessionId）：列出违规与可写范围，要求在 acc 分支上追加修正提交后重交回执 */
export function promptAcceptWriteFix(c: PromptCtx, o: { problems: readonly string[]; accBranch: string; accTip: string }): string {
  return [
    "编排器收单时发现你在 " + o.accBranch + "（起点 " + o.accTip.slice(0, 8) + "）上的提交不符合验收线写入规则，任务分支没有采用其中任何改动：",
    ...o.problems.map((p, i) => (i + 1) + ". " + p),
    "",
    "验收线可写范围：",
    renderAcceptWriteRules(c.handoffPath),
    "",
    "请在当前验收 worktree 里追加修正提交（例如 git rm 越界文件、把台账 / 交接单改回只追加的形式），提交主题以 [" + c.agentId + "] 开头并带 Agent / Task 尾标；不许 rebase、reset、commit --amend 改写历史，也不许合并别的分支（若问题就是历史被改写，请回到起点之上重新追加提交）。",
    "修正完、工作区提交干净后，重新输出完整的 JSON 回执（验收结论不变就照原样再给一次）。这是唯一一次修正机会，仍不合规整单会熔断交用户。",
    "", RECEIPT,
  ].join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// std_factory 专用提示词（DESIGNING / ACCEPTING）
// ---------------------------------------------------------------------------

/** std_factory DESIGNING 阶段提示词：只允许编写 .jni 蓝图（含非空 jenny_decl 与 jenny_test），严禁触碰 .jn */
export function promptStdDesigning(
  c: PromptCtx,
  o: { readonly targetModule: string; readonly rework?: boolean },
): string {
  const targetJni = o.targetModule + ".jni";
  const targetJn = o.targetModule + ".jn";
  return [
    head(c, o.rework ? "std_factory 蓝图设计线（返工修订）" : "std_factory 蓝图设计线（DESIGNING）"),
    "",
    COMMON_RULES,
    "",
    "本阶段任务（标准库流水线 `std_factory` · 蓝图与隐藏验收测试设计）：",
    "- 目标模块：`target_module = " + o.targetModule + "`（仅编写蓝图文件 `" + targetJni + "`，**绝对禁止创建、修改或删除 `" + targetJn + "` 或任何 `.jn` 实现文件**；pre-commit 钩子与蓝图门禁会当场拦截）。",
    "- 可写范围（唯一定义自 `tools/orchestrator/accept_rules.ts` `STD_DESIGN_WRITE_RULES`）：",
    renderStdDesignWriteRules({ targetModule: o.targetModule, taskId: c.task.id }),
    "- **FC-1 非空双区硬要求**：`" + targetJni + "` 必须同时包含至少 1 个非空 ```` ```jenny_decl ````（或 ```` ```jenny ````）契约声明段与至少 1 个非空 ```` ```jenny_test ```` 隐藏验收测试段，严禁空壳蓝图或只写注释占位。",
    "- **标准库契约密度与内存域铁律**：",
    "  · 标准库必须满足 `--gc-policy=forbid`（严禁引入 GC 托管类型）；",
    "  · 注意 `E0108` 规则：凡修改结构体字段的 `pub fn (mut self)` 方法必须配齐 `ensures` 后置契约，并在声明段写清前置 `requires`、不变式 `invariant` 与完整错误返回类型 `! ErrorSpec`；",
    "  · 隐藏测试段 `jenny_test` 应覆盖正常路径、边界输入、错误返回与所有权/句柄生命周期（后续将由编码阶段在脱敏 `.jni` 上盲写 `.jn` 后原位揭盲运行 `jenny run --strict-handles --json`）。",
    "- 提交前在本 worktree 内自检：`node compiler/src/jenny.ts check " + targetJni + " --gc-policy=forbid --ai-json` 须达到 `0` 错误；确认工作树中不存在 `" + targetJn + "`，提交蓝图改动并输出结构化 JSON 回执（遇到规范空白或上位设计冲突时返回 `NEED_HUMAN`）。",
    notes(c),
    RECEIPT,
  ].join("\n");
}

/** std_factory ACCEPTING 阶段提示词：异构双向审查 + 五向摩擦归因 + rework_target 精确路由 */
export function promptStdAccepting(
  c: PromptCtx,
  o: {
    readonly targetModule: string;
    readonly facts: string;
    readonly reportName: string;
    readonly rework?: boolean;
    readonly workDir: string;
    readonly accBranch: string;
    readonly accTip: string;
    readonly baseDir?: string;
    readonly mergeResolution?: { target: string; mergeCommit: string; files: string[]; summary: string };
    readonly blueprintMode?: BlueprintMode;
  },
): string {
  const isFrozen = o.blueprintMode === "frozen";
  const sect = o.rework ? "## 复核结论" : "## 验收结论";
  const baseLine = o.baseDir !== undefined && o.baseDir !== ""
    ? ["基线对照副本（只读，merge-base）：" + o.baseDir + "（严禁修改基线副本）。"]
    : [];
  const mergeLine = o.mergeResolution === undefined
    ? []
    : [
        "合并解冲突记录：本轮验收前已合并最新基准 " + o.mergeResolution.target.slice(0, 8) + "（Merge commit `" + o.mergeResolution.mergeCommit + "`，涉及：" + o.mergeResolution.files.join("、") + "；摘要：" + o.mergeResolution.summary + "），请在验收报告 `docs/tests/" + o.reportName + "` 中单列 `## 合并解冲突清单`。",
      ];
  return [
    head(c, o.rework ? "std_factory 验收线，返工复核" : "std_factory 验收线，异构独立验收"),
    "",
    COMMON_RULES,
    "",
    "本单属于标准库流水线 `std_factory`（目标模块 `" + o.targetModule + "`" + (isFrozen ? "，蓝图模式：`frozen`——冻结蓝图只读，仅盲写 `.jn` 实现" : "，蓝图模式：`design`") + "），按 docs/rules/acceptance_sop.md 与 std_factory 异构双审规则验收：",
    ...baseLine,
    ...mergeLine,
    acceptWorktreeNote(c, o),
    "- **异构双向审查（蓝图 + 实现 + 独立留出探针）**：",
    ...(isFrozen
      ? [
          "  1) 核验冻结蓝图只读铁锁：确认 `" + o.targetModule + ".jni`、`library/std/Tapestry.toml`、`library/std/mod.jni`、仓内任意其他 `.jni` 与 `CHECKLIST.md` 相对 merge-base 均保持 **0 字节改动**，并审阅冻结蓝图契约与隐藏测试是否存在不可满足的规格缺陷；",
        ]
      : [
          "  1) 审查 `" + o.targetModule + ".jni`：检查签名合理性、前置/后置契约密度（`requires`/`ensures`/`invariant` 与 `E0108`）、`--gc-policy=forbid` 内存域选择、以及 `jenny_test` 是否存在弱断言或偷懒放水；",
        ]),
    "  2) 审查 `" + o.targetModule + ".jn`：检查实现是否正确、有无绕过契约/硬编码过测试/内存或句柄隐患；",
    "  3) 编写独立留出探针并放入 `docs/tests/`，验证边界条件、配对调用、别名/所有权场景；",
    "  4) 不修改 `compiler/`、`library/` 与 `docs/design/specs/`；只写上面“验收线可写范围”列出的文件。",
    "- **五向 AI 编码摩擦归因（`friction_items` 与 `docs/ledger/ai_friction.md`）**：",
    "  · 审阅下方事实块中的编码器 Pass@1、自愈轮次、SHR、诊断转移与 `report_issue` 记录；",
    "  · 对发现的摩擦按 5 类归因填入回执 `friction_items[]`：`SKILL_GAP`（文档/Skill 表达不清）| `DIAG_RECIPE_WEAK`（编译器诊断缺修复配方）| `COMPILER_DEFECT`（编译器本身缺陷）| `SPEC_FRICTION`（语言规范摩擦）| `MODEL_FLOOR`（纯模型能力上限）；",
    "  · 确需立项登记的新摩擦条目，按只追加规则写入 `docs/ledger/ai_friction.md`：优先运行 `node tools/ledger_seq.ts alloc AF <数量> --task " + c.task.id + "` 领正式号，领号失败退回填占位号 `AF_NEW_1`（主控收单时自动领号替换），并把对应 `AF<N>` / `AF_NEW_1` 填入 `friction_items[].ledger_id`。",
    "- **精确返工路由（`rework_target`）**：",
    ...(isFrozen
      ? [
          "  · **本单处于 `frozen` 模式，严禁填写 `rework_target: \"DESIGNING\"`**（主控会失败关闭拦截，绝不自动进入 `DESIGNING` 篡改已冻结蓝图）；",
          "  · 若你认定已冻结的 `.jni` 蓝图自身存在契约、签名或隐藏测试缺陷，**必须返回 `verdict: \"NEED_HUMAN\"` 且 `human_gate.gate_type: \"SPEC_RULING\"`**，写明精确证据与修订建议，停单交人工交互会话修订并重新冻结蓝图（选项 `next_stage` 严禁填 `DESIGNING`/`BLUEPRINT_REVIEW`，建议提供 `HOLD` / `ABORT`）；",
          "  · 若 `.jni` 蓝图合格、仅 `.jn` 实现存在缺陷/漏边界 → 返回 `verdict: \"REWORK\"` 或 `\"MINOR_FIX\"` 并填写 `rework_target: \"IMPLEMENTING\"`（连同 `rework_items` 与 `rework_assessment`，退回编码环重跑并自动带 `-rework<N>` 标签）。",
        ]
      : [
          "  · 当 `verdict` 为 `REWORK` 或 `MINOR_FIX` 时，除必填 `rework_items` 与 `rework_assessment` 外，必须显式填写 `rework_target`：",
          "    - 若根因在 `.jni` 蓝图设计、签名契约或隐藏测试缺陷 → 填 `rework_target: \"DESIGNING\"`（退回蓝图设计线修订）；",
          "    - 若 `.jni` 蓝图合格、仅 `.jn` 实现存在缺陷/漏边界 → 填 `rework_target: \"IMPLEMENTING\"`（退回编码环重跑，自动带 `-rework<N>` 标签不覆盖首轮快照）。",
        ]),
    "- **验收报告与交接单收尾**：",
    "  · 验收报告写入 `docs/tests/" + o.reportName + "`（文件名以本提示词为准；交接单另写了报告名的，照本提示词写并在报告里注明）；",
    "  · 在交接单 `" + c.handoffPath + "` 末尾追加 `" + sect + "`，第一行固定写 `- **结论：** 已验收`（或 `退回返工` / `待用户裁定`）；",
    "  · 结论为“已验收”时，若 `docs/plan/todo.md` 中存在本单对应的 `- [ ]` 待办行，顺手勾选为 `- [x]` 并在原条目末尾追加验收日期与报告名（不动标题与顶部 `> **最后更新：**` 行）；",
    "  · 下方事实块标出【硬红线】者严禁直接给 `PASS` / `PASS_WITH_NOTES`。",
    "",
    "主控实测事实：",
    o.facts,
    notes(c),
    RECEIPT,
  ].join("\n");
}

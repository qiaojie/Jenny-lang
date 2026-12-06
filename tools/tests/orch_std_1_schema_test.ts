// ============================================================================
// orch_std_1_schema_test —— Orch-Std-1（std_factory Schema、外发白名单、异构预警、
// DESIGNING 写规则、ai_friction.md 台账与 api-code 登记）单元测试
// 用法：node tools/tests/orch_std_1_schema_test.ts
// ============================================================================

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findLedgerPlaceholders, scanLocalMaxIds } from "../ledger_seq.ts";
import { checkLedgerAppendOnly, checkLedgerStructure } from "../lib/ledger_rules.ts";
import {
  STD_DESIGN_WRITE_RULES,
  checkAcceptanceChange,
  checkStdDesignChange,
  classifyStdDesignPath,
  renderStdDesignWriteRules,
  type StdDesignCheckCtx,
} from "../orchestrator/accept_rules.ts";
import { modelFamilyOf, validateBatchDir, validateBatchWarnings } from "../orchestrator/store.ts";
import {
  FLOW_STATES,
  OPTION_NEXT_STAGES,
  effectiveDefaults,
  normalizeReceipt,
  resolveModelEffort,
  validateBatchSpec,
} from "../orchestrator/types.ts";
import { loadAgentIds, validateCommitMessage } from "../preflight.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let pass = 0;
let fail = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    pass++;
    console.log("  ok   ", name);
  } else {
    fail++;
    failures.push(name + (detail ? " :: " + detail : ""));
    console.log("  FAIL ", name, detail ? "\n       " + detail : "");
  }
}

function put(root: string, rel: string, content: string): void {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, "utf8");
}

function baseCompilerBatch(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    batch_id: "B-20261201-compiler-compat",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      impl_cli: "agy",
      impl_agent_id: "agy-code",
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      max_preflight_retries: 2,
      max_auto_rework: 1,
      impl_timeout_sec: 1800,
      accept_timeout_sec: 1500,
    },
    tasks: [
      {
        id: "T-20261201-compat-a",
        title: "既有 compiler 任务",
        handoff_path: "docs/handoff/T-20261201-compat-a.md",
        step0_required: false,
        depends_on: [],
      },
    ],
    ...extra,
  };
}

function baseStdBatch(extra: {
  defaults?: Record<string, unknown>;
  task?: Record<string, unknown>;
  top?: Record<string, unknown>;
} = {}): Record<string, unknown> {
  return {
    batch_id: "B-20261201-std-pilot",
    workflow: "std_factory",
    base_branch: "origin/develop",
    mode: "serial",
    auto_push_work_branch: true,
    auto_merge_develop: false,
    auto_push_develop: false,
    defaults: {
      design_cli: "agy",
      design_agent_id: "agy-design",
      design_model: "gemini-4-neon-high",
      impl_cli: "openai-chat",
      impl_agent_id: "api-code",
      impl_model: "qwen2.5-coder:3b",
      impl_api_base_url: "http://127.0.0.1:11434/v1",
      impl_temperature: 0,
      impl_max_tokens: 4096,
      accept_cli: "claude",
      accept_agent_id: "claude-acceptance",
      accept_model: "opus-5.5-high",
      allowed_api_hosts: ["API.DeepSeek.com"],
      max_batch_cost_usd: 15.5,
      std_test_cmd: "node compiler/tools/std_test.ts",
      impl_matrix: [
        {
          label: "ollama-qwen2.5-3b-card",
          cli: "openai-chat",
          model: "qwen2.5-coder:3b",
          prefix_tier: "syntax_card",
          api_base_url: "http://localhost:11434/v1",
          temperature: 0,
          seed: 42,
          max_tokens: 4096,
          max_compile_heal_rounds: 3,
          max_blind_heal_rounds: 1,
          timeout_sec: 120,
        },
        {
          label: "deepseek-chat-full",
          cli: "openai-chat",
          model: "deepseek-chat",
          prefix_tier: "full_skill",
          api_base_url: "https://api.deepseek.com/v1",
          api_key_env: "DEEPSEEK_API_KEY",
          temperature: 0.2,
          max_tokens: 8192,
        },
      ],
      ...(extra.defaults ?? {}),
    },
    tasks: [
      {
        id: "T-20261201-std-cmp",
        title: "标准库 cmp 模块",
        handoff_path: "docs/handoff/T-20261201-std-cmp.md",
        target_module: "library/std/cmp/mod",
        confirm_blueprint: true,
        step0_required: false,
        depends_on: [],
        ...(extra.task ?? {}),
      },
    ],
    ...(extra.top ?? {}),
  };
}

function main(): void {
  const tmp = mkdtempSync(join(tmpdir(), "jenny_orch_std_1_test_"));
  try {
    console.log("\n[1] 状态枚举、回执扩展与既有 compiler 零变化");
    {
      const idxPrep = FLOW_STATES.indexOf("PREPARE");
      const idxDes = FLOW_STATES.indexOf("DESIGNING");
      const idxRev = FLOW_STATES.indexOf("BLUEPRINT_REVIEW");
      const idxStep0 = FLOW_STATES.indexOf("STEP0_IMPL");
      expect(
        "FLOW_STATES 含 DESIGNING / BLUEPRINT_REVIEW 且位于 PREPARE 之后、STEP0_IMPL 之前",
        idxPrep >= 0 && idxDes === idxPrep + 1 && idxRev === idxDes + 1 && idxStep0 === idxRev + 1,
        JSON.stringify(FLOW_STATES),
      );
      expect(
        "OPTION_NEXT_STAGES 含 DESIGNING 与 BLUEPRINT_REVIEW",
        OPTION_NEXT_STAGES.includes("DESIGNING") && OPTION_NEXT_STAGES.includes("BLUEPRINT_REVIEW"),
      );

      const compat = validateBatchSpec(baseCompilerBatch());
      expect(
        "既有 compiler 缺省 workflow 通过校验且规整为 compiler、不注入 std_factory 默认字段",
        compat.errors.length === 0 &&
          compat.spec?.workflow === "compiler" &&
          compat.spec?.defaults.design_cli === undefined &&
          compat.spec?.defaults.max_compile_heal_rounds === undefined,
        JSON.stringify([compat.errors, compat.spec?.defaults]),
      );

      const agyAcceptOk = validateBatchSpec(
        baseCompilerBatch({
          defaults: { accept_cli: "agy", accept_model: "gemini-4-neon-high" },
        }),
      );
      expect(
        "compiler 模式允许 defaults.accept_cli=agy 并默认补全 accept_agent_id=agy-acceptance",
        agyAcceptOk.errors.length === 0 &&
          agyAcceptOk.spec?.defaults.accept_cli === "agy" &&
          agyAcceptOk.spec?.defaults.accept_agent_id === "agy-acceptance",
        JSON.stringify([agyAcceptOk.errors, agyAcceptOk.spec?.defaults]),
      );

      const agyOverrideBatch = baseCompilerBatch();
      (agyOverrideBatch["tasks"] as Record<string, unknown>[])[0]!["override"] = {
        accept_cli: "agy",
        accept_model: "gemini-4-neon-high",
      };
      const agyOverrideOk = validateBatchSpec(agyOverrideBatch);
      const agyOverrideEff = agyOverrideOk.spec
        ? effectiveDefaults(agyOverrideOk.spec, agyOverrideOk.spec.tasks[0]!)
        : undefined;
      expect(
        "compiler 模式允许 task.override.accept_cli=agy 并自动切换默认 accept_agent_id=agy-acceptance",
        agyOverrideOk.errors.length === 0 &&
          agyOverrideEff?.accept_cli === "agy" &&
          agyOverrideEff?.accept_agent_id === "agy-acceptance",
        JSON.stringify([agyOverrideOk.errors, agyOverrideEff]),
      );

      const badCompilerCli = validateBatchSpec(
        baseCompilerBatch({
          defaults: { impl_cli: "openai-chat", accept_cli: "openai-chat" },
        }),
      );
      expect(
        "compiler 模式下 impl_cli 仍只允许 agy、accept_cli 仅允许 claude | agy",
        badCompilerCli.errors.some((e) => e.includes('defaults.impl_cli V1 只能是 "agy"')) &&
          badCompilerCli.errors.some((e) => e.includes('defaults.accept_cli 必须为 "claude" | "agy"')),
        JSON.stringify(badCompilerCli.errors),
      );

      const rChat = resolveModelEffort("openai-chat", "  qwen2.5-coder:3b-high  ", "  HIGH ");
      expect(
        "resolveModelEffort 支持 openai-chat（保留 model 原样与小写 effort，不按 claude 拆后缀）",
        rChat.model === "qwen2.5-coder:3b-high" && rChat.effort === "high",
        JSON.stringify(rChat),
      );

      const recOk = normalizeReceipt({
        verdict: "REWORK",
        commit: "abc1234",
        summary: "需要修改蓝图",
        unexpected_notes: [],
        rework_target: "DESIGNING",
        friction_items: [
          { category: "SKILL_GAP", summary: "缺少 arena 示例", diag_codes: ["E0327"] },
          { category: "SPEC_FRICTION", summary: "切片转换摩擦", ledger_id: "AF1" },
        ],
      });
      expect(
        "normalizeReceipt 支持 friction_items 与 rework_target",
        recOk.errors.length === 0 &&
          recOk.receipt?.rework_target === "DESIGNING" &&
          recOk.receipt?.friction_items?.length === 2,
        JSON.stringify(recOk),
      );

      const recBad = normalizeReceipt({
        verdict: "REWORK",
        commit: null,
        summary: "bad",
        unexpected_notes: [],
        rework_target: "PREFLIGHT",
        friction_items: [{ category: "UNKNOWN_CAT", summary: "x" }],
      });
      expect(
        "normalizeReceipt 拒绝非法 rework_target 与 friction_items.category",
        recBad.errors.some((e) => e.includes("rework_target")) &&
          recBad.errors.some((e) => e.includes("friction_items[0]")),
        JSON.stringify(recBad.errors),
      );
    }

    console.log("\n[2] std_factory 合法批次、默认参数补全与 IPv6 回环/白名单放行");
    {
      const ok = validateBatchSpec(baseStdBatch());
      expect(
        "std_factory 合法批次（Ollama 127.0.0.1/localhost + 白名单 DeepSeek + ShadowCoderSpec）通过",
        ok.errors.length === 0 &&
          ok.spec?.workflow === "std_factory" &&
          ok.spec?.defaults.design_timeout_sec === 1800 &&
          ok.spec?.defaults.prefix_tier === "full_skill" &&
          ok.spec?.defaults.max_compile_heal_rounds === 3 &&
          ok.spec?.defaults.max_blind_heal_rounds === 1 &&
          ok.spec?.defaults.impl_matrix?.length === 2,
        JSON.stringify([ok.errors, ok.spec?.defaults]),
      );

      const ipv6Ok = validateBatchSpec(
        baseStdBatch({
          defaults: { impl_api_base_url: "http://[::1]:11434/v1", impl_matrix: [] },
          task: {
            prefix_tier: "syntax_card",
            design_cli: "claude",
            design_model: "sonnet-5.5",
            override: { accept_cli: "agy", accept_model: "gemini-4-carbon" },
          },
        }),
      );
      const eff = ipv6Ok.spec ? effectiveDefaults(ipv6Ok.spec, ipv6Ok.spec.tasks[0]!) : undefined;
      expect(
        "std_factory 支持 [::1] 本机回环免白名单、任务级字段与 override 覆盖生效",
        ipv6Ok.errors.length === 0 &&
          eff?.prefix_tier === "syntax_card" &&
          eff?.design_cli === "claude" &&
          eff?.accept_cli === "agy",
        JSON.stringify([ipv6Ok.errors, eff]),
      );
    }

    console.log("\n[3] std_factory 失败关闭：pkg_factory、target_module、明文密钥、外发白名单与数值边界");
    {
      const pkg = validateBatchSpec(baseStdBatch({ top: { workflow: "pkg_factory" } }));
      expect(
        "显式 workflow: pkg_factory 被明确拒绝（提示二期 Orch-Pkg-5）",
        pkg.errors.some((e) => e.includes("pkg_factory") && e.includes("Orch-Pkg-5")),
        JSON.stringify(pkg.errors),
      );

      const unknownWf = validateBatchSpec(baseStdBatch({ top: { workflow: "other_wf" } }));
      expect(
        "未知 workflow 值被拒绝",
        unknownWf.errors.some((e) => e.includes("workflow")),
        JSON.stringify(unknownWf.errors),
      );

      const badModules = [
        undefined,
        "",
        "library/std/",
        "library/std/cmp/mod.jni",
        "library/std/cmp/mod.jn",
        "library/std/../compiler/x",
        "library\\std\\cmp\\mod",
        " library/std/cmp/mod",
        "compiler/src/ast",
      ];
      for (const badMod of badModules) {
        const res = validateBatchSpec(baseStdBatch({ task: { target_module: badMod } }));
        expect(
          "非法 target_module 拦截：" + JSON.stringify(badMod),
          res.errors.some((e) => e.includes("target_module")),
          JSON.stringify(res.errors),
        );
      }

      const secretInDefaults = validateBatchSpec(
        baseStdBatch({ defaults: { api_key: "plain-secret-value" } }),
      );
      const secretInTaskOverride = validateBatchSpec(
        baseStdBatch({ task: { override: { impl_api_key: "sk-1234567890abcdef123456" } } }),
      );
      const secretInMatrix = validateBatchSpec(
        baseStdBatch({
          defaults: {
            impl_matrix: [
              {
                label: "bad-secret",
                cli: "openai-chat",
                model: "deepseek-chat",
                api_base_url: "https://api.deepseek.com/v1",
                authorization: "Bearer sk-1234567890abcdef123456",
              },
            ],
          },
        }),
      );
      const badEnvName = validateBatchSpec(
        baseStdBatch({ defaults: { impl_api_key_env: "sk-1234567890abcdef123456" } }),
      );
      expect(
        "明文密钥键名与疑似密钥字面量在 defaults / override / impl_matrix / *_api_key_env 全部拦截",
        secretInDefaults.errors.some((e) => e.includes("明文密钥")) &&
          secretInTaskOverride.errors.some((e) => e.includes("明文密钥")) &&
          secretInMatrix.errors.some((e) => e.includes("明文密钥")) &&
          badEnvName.errors.some((e) => e.includes("impl_api_key_env")),
        JSON.stringify([secretInDefaults.errors, secretInTaskOverride.errors, secretInMatrix.errors, badEnvName.errors]),
      );

      const unauthDefaultUrl = validateBatchSpec(
        baseStdBatch({ defaults: { impl_api_base_url: "https://api.openai.com/v1" } }),
      );
      const unauthMatrixUrl = validateBatchSpec(
        baseStdBatch({
          defaults: {
            impl_matrix: [
              {
                label: "unauth-cloud",
                cli: "openai-chat",
                model: "gpt-4o-mini",
                api_base_url: "https://openrouter.ai/api/v1",
              },
            ],
          },
        }),
      );
      const unauthTaskUrl = validateBatchSpec(
        baseStdBatch({ task: { impl_api_base_url: "https://evil.example.com/v1" } }),
      );
      const urlWithCreds = validateBatchSpec(
        baseStdBatch({ defaults: { impl_api_base_url: "http://user:pass@127.0.0.1:11434/v1" } }),
      );
      expect(
        "未列白名单的外部 api_base_url（defaults / matrix / task）与含内嵌凭证 URL 全部拒绝",
        unauthDefaultUrl.errors.some((e) => e.includes("allowed_api_hosts")) &&
          unauthMatrixUrl.errors.some((e) => e.includes("allowed_api_hosts")) &&
          unauthTaskUrl.errors.some((e) => e.includes("allowed_api_hosts")) &&
          urlWithCreds.errors.some((e) => e.includes("凭证")),
        JSON.stringify([unauthDefaultUrl.errors, unauthMatrixUrl.errors, unauthTaskUrl.errors, urlWithCreds.errors]),
      );

      const badBounds = validateBatchSpec(
        baseStdBatch({
          defaults: {
            max_compile_heal_rounds: -1,
            max_blind_heal_rounds: 1.5,
            impl_temperature: 2.5,
            impl_max_tokens: 0,
            max_batch_cost_usd: -5,
            impl_matrix: [
              { label: "m1", cli: "openai-chat", model: "qwen", temperature: -0.1, max_tokens: -10 },
              { label: "m1", cli: "openai-chat", model: "qwen" },
            ],
          },
        }),
      );
      expect(
        "数值边界（rounds / temperature / max_tokens / max_batch_cost_usd / 重复 label）全部拦截",
        badBounds.errors.some((e) => e.includes("max_compile_heal_rounds")) &&
          badBounds.errors.some((e) => e.includes("max_blind_heal_rounds")) &&
          badBounds.errors.some((e) => e.includes("impl_temperature")) &&
          badBounds.errors.some((e) => e.includes("impl_max_tokens")) &&
          badBounds.errors.some((e) => e.includes("max_batch_cost_usd")) &&
          badBounds.errors.some((e) => e.includes("label 重复")),
        JSON.stringify(badBounds.errors),
      );
    }

    console.log("\n[4] 设计线与验收线异构模型预警（validateBatchWarnings）");
    {
      expect(
        "modelFamilyOf 准确识别 claude / gemini / openai / qwen / deepseek 与 CLI 回退",
        modelFamilyOf("claude", "opus-5.5-high") === "claude" &&
          modelFamilyOf("agy", "claude-sonnet-5-5") === "claude" &&
          modelFamilyOf("agy", "gemini-4-neon-high") === "gemini" &&
          modelFamilyOf("agy", undefined) === "gemini" &&
          modelFamilyOf("claude", undefined) === "claude",
      );

      const setupBatch = (batchId: string, specObj: Record<string, unknown>): void => {
        const bdir = "docs/orchestrator/batches/" + batchId;
        put(tmp, bdir + "/batch.json", JSON.stringify(specObj, null, 2));
        put(tmp, bdir + "/plan.md", "## 2. 任务\n| T-20261201-std-cmp | 待开工 |\n");
        put(tmp, "docs/handoff/T-20261201-std-cmp.md", "# T-20261201-std-cmp\n\n## 完成标准\n- 自检通过\n");
      };

      // 异构：design=agy/gemini, accept=claude/opus -> 0 告警
      const heteroId = "B-20261201-std-hetero";
      setupBatch(heteroId, baseStdBatch({ top: { batch_id: heteroId } }));
      const heteroErrs = validateBatchDir(tmp, heteroId);
      const heteroWarns = validateBatchWarnings(tmp, heteroId);
      expect(
        "std_factory 异构模型族（agy/gemini vs claude/opus）validate 通过且零告警",
        heteroErrs.length === 0 && heteroWarns.length === 0,
        JSON.stringify([heteroErrs, heteroWarns]),
      );

      // 同族 1：design=claude/sonnet, accept=claude/opus -> 触发告警但不阻断 validateBatchDir
      const sameClaudeId = "B-20261201-std-same-claude";
      setupBatch(
        sameClaudeId,
        baseStdBatch({
          top: { batch_id: sameClaudeId },
          defaults: { design_cli: "claude", design_model: "sonnet-5.5", accept_cli: "claude", accept_model: "opus-5.5-high" },
        }),
      );
      const sameClaudeErrs = validateBatchDir(tmp, sameClaudeId);
      const sameClaudeWarns = validateBatchWarnings(tmp, sameClaudeId);
      expect(
        "std_factory 同模型族（claude 族）触发非阻断告警",
        sameClaudeErrs.length === 0 && sameClaudeWarns.some((w) => w.includes("同一模型族（claude）")),
        JSON.stringify([sameClaudeErrs, sameClaudeWarns]),
      );

      // 同族 2：design=agy/gemini, accept=agy/gemini -> 触发告警
      const sameGeminiId = "B-20261201-std-same-gemini";
      setupBatch(
        sameGeminiId,
        baseStdBatch({
          top: { batch_id: sameGeminiId },
          defaults: { design_cli: "agy", design_model: "gemini-4-neon-high", accept_cli: "agy", accept_model: "gemini-4-carbon" },
        }),
      );
      const sameGeminiWarns = validateBatchWarnings(tmp, sameGeminiId);
      expect(
        "std_factory 同模型族（gemini 族）触发非阻断告警",
        sameGeminiWarns.some((w) => w.includes("同一模型族（gemini）")),
        JSON.stringify(sameGeminiWarns),
      );
    }

    console.log("\n[5] accept_rules.ts DESIGNING 写范围单一真值源");
    {
      const ctx: StdDesignCheckCtx = {
        handoffRel: "docs/handoff/T-20261201-std-cmp.md",
        taskId: "T-20261201-std-cmp",
        targetModule: "library/std/cmp/mod",
      };
      expect("STD_DESIGN_WRITE_RULES 含 4 条规则", STD_DESIGN_WRITE_RULES.length === 4);

      expect(
        "放行目标 .jni 新建与修改",
        classifyStdDesignPath("library/std/cmp/mod.jni", ctx) === "target-jni" &&
          checkStdDesignChange("library/std/cmp/mod.jni", null, "# cmp", ctx) === null &&
          checkStdDesignChange("library/std/cmp/mod.jni", "# old", "# new", ctx) === null,
      );
      expect(
        "放行 library/std/Tapestry.toml 修改，拦截删除与新建",
        checkStdDesignChange("library/std/Tapestry.toml", "[modules]", "[modules]\ncmp = \"cmp/mod\"", ctx) === null &&
          checkStdDesignChange("library/std/Tapestry.toml", "[modules]", null, ctx) !== null &&
          checkStdDesignChange("library/std/Tapestry.toml", null, "[modules]", ctx) !== null,
      );
      expect(
        "放行 library/std/CHECKLIST.md 与子目录 CHECKLIST.md 新建/修改",
        checkStdDesignChange("library/std/CHECKLIST.md", null, "# checklist", ctx) === null &&
          checkStdDesignChange("library/std/cmp/CHECKLIST.md", "# old", "# new", ctx) === null,
      );
      expect(
        "放行本单任务日志 docs/log/tasks/<taskId>.md 新建/修改",
        checkStdDesignChange("docs/log/tasks/T-20261201-std-cmp.md", null, "# log", ctx) === null &&
          checkStdDesignChange("docs/log/tasks/T-20261201-std-cmp.md", "# old", "# new", ctx) === null,
      );

      expect(
        "拦截删除 4 类允许文件",
        checkStdDesignChange("library/std/cmp/mod.jni", "# old", null, ctx) !== null &&
          checkStdDesignChange("library/std/CHECKLIST.md", "# old", null, ctx) !== null &&
          checkStdDesignChange("docs/log/tasks/T-20261201-std-cmp.md", "# old", null, ctx) !== null,
      );

      const forbiddenPaths = [
        "library/std/cmp/mod.jn",
        "library/std/math/mod.jni",
        "compiler/src/ast.ts",
        "formal/JennyCore/Predicates.lean",
        "docs/design/specs/reference/02_type_system.md",
        "docs/log/tasks/T-20261201-other.md",
        "library/std/../compiler/x.jni",
      ];
      for (const fp of forbiddenPaths) {
        const why = checkStdDesignChange(fp, null, "x", ctx);
        expect("DESIGNING 拦截越界路径：" + fp, why !== null && why.length > 0, String(why));
      }

      const rendered = renderStdDesignWriteRules(ctx);
      expect(
        "renderStdDesignWriteRules 非空且替换 {targetModule} 与 {taskId}",
        rendered.includes("library/std/cmp/mod.jni") &&
          rendered.includes("docs/log/tasks/T-20261201-std-cmp.md") &&
          !rendered.includes("{targetModule}") &&
          !rendered.includes("{taskId}"),
        rendered,
      );
    }

    console.log("\n[6] docs/ledger/ai_friction.md 结构校验与 checkAcceptanceChange 追加/占位干跑");
    {
      const afText = readFileSync(join(REPO_ROOT, "docs/ledger/ai_friction.md"), "utf8");
      const structErrs = checkLedgerStructure(afText, "docs/ledger/ai_friction.md");
      const phInInit = findLedgerPlaceholders([afText]);
      const localMax = scanLocalMaxIds(REPO_ROOT);
      const afMax = localMax["AF"] ?? 0;
      expect(
        "docs/ledger/ai_friction.md 结构 0 错误、卷首无占位符误匹配、AF 计数非负",
        structErrs.length === 0 && phInInit.size === 0 && afMax >= 0,
        JSON.stringify({ structErrs, phInInit: [...phInInit.entries()], afMax }),
      );

      const accCtx = { handoffRel: "docs/handoff/T-20261201-std-cmp.md" };
      const nextAfId = `AF${afMax + 1}`;
      const nextAfAnchor = nextAfId.toLowerCase();
      const withNextAf = afText
        .replace(
          "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n",
          `| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n| [**${nextAfId}**](#${nextAfAnchor}) | 切片转换语法直觉摩擦 | \`T-20261201-std-cmp\` | \`SKILL.md\` | 🟡 Minor | 开放 | 待收敛 |\n`,
        ) +
        `\n### ${nextAfId}\n\n- **来源**：\`T-20261201-std-cmp\`\n- **状态轨迹**：\n  - 开放（2026-12-01，验收登记）\n`;

      expect(
        `模拟追加 ${nextAfId} 通过 checkLedgerStructure、checkLedgerAppendOnly 与 checkAcceptanceChange`,
        checkLedgerStructure(withNextAf).length === 0 &&
          checkLedgerAppendOnly(afText, withNextAf).length === 0 &&
          checkAcceptanceChange("docs/ledger/ai_friction.md", afText, withNextAf, accCtx) === null,
        String(checkAcceptanceChange("docs/ledger/ai_friction.md", afText, withNextAf, accCtx)),
      );

      const withPlaceholder = afText
        .replace(
          "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n",
          "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |\n| [**AF_NEW_1**](#af_new_1) | 占位摩擦测试 | `T-20261201-std-cmp` | `SKILL.md` | 🟡 Minor | 开放 | 待收敛 |\n",
        ) +
        "\n### AF_NEW_1\n\n- **来源**：`T-20261201-std-cmp`\n- **状态轨迹**：\n  - 开放（2026-12-01，验收占位登记）\n";

      expect(
        "模拟追加 AF_NEW_1 占位干跑通过 checkAcceptanceChange",
        checkAcceptanceChange("docs/ledger/ai_friction.md", afText, withPlaceholder, accCtx) === null,
        String(checkAcceptanceChange("docs/ledger/ai_friction.md", afText, withPlaceholder, accCtx)),
      );

      const mutatedNextAf = withNextAf.replace("开放（2026-12-01，验收登记）", "已改写历史");
      expect(
        `改写既有 ${nextAfId} 状态轨迹被 checkAcceptanceChange 拦截`,
        checkAcceptanceChange("docs/ledger/ai_friction.md", withNextAf, mutatedNextAf, accCtx) !== null,
      );
    }

    console.log("\n[7] agent_collaboration.md 登记 api-code 与 validateCommitMessage 放行");
    {
      const collabText = readFileSync(join(REPO_ROOT, "docs/rules/agent_collaboration.md"), "utf8");
      const agentIds = loadAgentIds(collabText);
      expect("loadAgentIds 读取到已登记的 api-code", agentIds.includes("api-code"), JSON.stringify(agentIds));

      const msg = "[api-code] feat(std): 实现 library/std/cmp/mod.jn\n\nAgent: api-code\nTask: T-20261201-std-cmp\n";
      const verdict = validateCommitMessage(msg, agentIds, "T-20261201-std-cmp");
      expect(
        "validateCommitMessage 放行 [api-code] 提交消息",
        verdict.errors.length === 0 && !verdict.skipped,
        JSON.stringify(verdict),
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${fail === 0 ? "全部通过" : "存在失败"}：通过 ${pass} 条断言，失败 ${fail} 条`);
  if (fail > 0) {
    console.error("失败详情：\n  - " + failures.join("\n  - "));
    process.exit(1);
  }
}

main();

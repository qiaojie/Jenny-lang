const vscode = require("vscode");
const cp = require("child_process");
const path = require("path");
const fs = require("fs");

const JENNY_HOVER_DOCS = {
  requires:
    "**`requires <cond> [else <ErrVariant>]`** — *First-Class Precondition Contract*\n\n" +
    "Checked automatically at function entry before executing `.jn` body. If violated, raises `<ErrVariant>` (or triggers `CONTRACT_REQUIRES_FAILED` fault in infallible functions).",
  ensures:
    "**`ensures <cond>`** — *First-Class Postcondition Contract*\n\n" +
    "Verified automatically at every `return` site. Can reference `result` (return value) and `old(expr)` (entry snapshot).",
  invariant:
    "**`invariant <cond>` / `invariant { ... }`** — *Struct Data Invariant*\n\n" +
    "Checked after struct construction and after every `mut self` method invocation (`CONTRACT_INVARIANT_FAILED`).",
  old:
    "**`old(<expr>)`** — *Pre-State Snapshot*\n\n" +
    "Captures the value of `<expr>` at function entry so `ensures` postconditions can verify state transitions (e.g. `ensures self.count == old(self.count) + 1`).",
  result:
    "**`result`** — *Return Value Binding in `ensures`*\n\n" +
    "Refers to the normal return value of the current function inside an `ensures` contract clause.",
  mut:
    "**`mut`** — *In-Place Mutable Borrow Mode (`core/02`)*\n\n" +
    "Jenny abolishes `&T` and `&mut T`. Parameters are read-only borrows by default (`x: T`, `self`); write `mut x: T` or `mut self` for in-place mutation.",
  own:
    "**`own`** — *Ownership Transfer Mode (`core/02`)*\n\n" +
    "Explicitly transfers and consumes ownership of a `UniqueMove` argument, receiver, or local (`own x: heap T`, `fn drop(own self)`, `own p`).",
  val:
    "**`val <pattern> [: T] = <expr>`** — *Immutable Binding (`next/00`)*\n\n" +
    "Declares an immutable local binding. Explicit type annotation or nominal constructor head is required for non-obvious expressions (`E0311`).",
  var:
    "**`var <ident> [: T] = <expr>`** — *Mutable Binding (`next/00`)*\n\n" +
    "Declares a mutable local binding that can be reassigned or passed to `mut` parameters.",
  const:
    "**`const <NAME>: <T> = <ConstExpr>`** — *Compile-Time Constant (`P-17`)*\n\n" +
    "Evaluated by CTFE at compile time (`E0344`). Allowed at top-level, inside `struct`, and inside `impl` blocks.",
  type:
    "**`type <Name>[<Params>] = <TypeExpr> [| <TypeExpr> ...]`** — *Type Alias & Type Set (`P-17`)*\n\n" +
    "Defines a value type alias (`ValueTypeAlias`) or a union type-set constraint (`TypeSetAlias`, e.g. `type Numeric = Int | Float` for `<T: Numeric>`).",
  isize:
    "**`isize`** — *Signed Pointer-Width Integer (`next/10`, `P-17`)*\n\n" +
    "Target-transparent alias (`i64` on 64-bit, `i32` on 32-bit). Standard type for `.len()`, `.cap()`, and sequence indexing.",
  usize:
    "**`usize`** — *Unsigned Pointer-Width Integer (`next/10`, `P-17`)*\n\n" +
    "Target-transparent alias (`u64` on 64-bit, `u32` on 32-bit). Used for raw memory sizes (`sizeof<T>()`, `alignof<T>()`) and addresses.",
  guard:
    "**`guard <cond> else { <diverging-block> }`** — *Linear Early-Exit Guard (`next/00`)*\n\n" +
    "Asserts a condition (or `is` pattern); the `else` block must diverge (`return`, `raise`, `break`, or `continue`, `E0338`).",
  new:
    "**`new <domain> <ConstructExpr>`** — *Unified Domain Allocation (`surface/03`)*\n\n" +
    "Allocates in the specified storage domain: `new heap T { ... }`, `new gc T { ... }`, `new arena(a) T { ... }`, `new handle(pool) T { ... }`, `new shared(mutex) T { ... }`, or `new stack [n]T { fill: v }`.",
  drop:
    "**`drop <binding>`** — *Explicit Early Destruction (`core/02 §3.2`)*\n\n" +
    "Immediately runs the scope-exit destructor of `<binding>` and transitions its ownership state `σ` to `Moved`.",
  heap:
    "**`heap T` / `heap? T`** — *Unique Ownership Heap Box (`core/05`)*\n\n" +
    "`UniqueMove` single-owner tree pointer (`1P`, null-niche optimized `heap? T`). Automatically freed at lexical scope exit.",
  gc:
    "**`gc T` / `gc(weak) T`** — *Managed Heap Reference (`next/03`)*\n\n" +
    "Domain-local non-moving reference-counted + cycle-collected pointer with implicit `KA`/`KB` liveness guards.",
  arena:
    "**`arena T` / `arena('a) T`** — *Region Arena Pointer (`next/04`)*\n\n" +
    "Bulk-allocated region reference (`ArenaStorable`: `¬NeedsDrop ∧ ¬MayContainStrongGc ∧ ¬IsView`) with `KR` reader guard or compile-time brand `'a`.",
  handle:
    "**`handle T`** — *Generational Pool Handle (`next/05`)*\n\n" +
    "64-bit `{ index: u32, gen: u32 }` handle into a `HandlePool<T>`. Protects against ABA / use-after-free via non-wrapping generation numbers.",
  borrow:
    "**`borrow T` / `borrow(mut) T`** — *Runtime Borrow Guard (`next/05`)*\n\n" +
    "`TreeOnly` runtime borrow guard acquired inside `rcheck(pool) { ... }` blocks.",
  shared:
    "**`shared(readonly|mutex|rwlock|atomic) T`** — *Cross-Thread Shared Container (`next/02`)*\n\n" +
    "Thread-safe shared carrier enforcing `Send` / `Sync` boundaries across fibers and OS threads.",
  raw:
    "**`raw T` / `raw(mut) T` / `raw? T`** — *Foreign C Pointer (`next/06`, `P-02`)*\n\n" +
    "Untracked C FFI pointer (`TrivialCopy`, `¬Send`, `¬Sync`). Dereferencing requires `uncheck(ffi) { ... }`.",
  uncheck:
    "**`uncheck(<seq1>, ...) { ... }`** — *Statically Proven Bounds-Check Elimination Fence (`core/04 §5.3`)*\n\n" +
    "Requires `BoundsProver` to statically prove all indexing on listed sequences is in-bounds (`E0711` on proof failure).",
  rcheck:
    "**`rcheck(<pool>) { ... }`** — *Runtime Borrow Fence (`next/05`)*\n\n" +
    "Lexical fence for acquiring `borrow T` / `borrow(mut) T` guards; guards cannot escape the fence (`E0227`).",
  mask:
    "**`mask [Unsafe]`** — *Effect Encapsulation Clause (`core/04 §5.3`)*\n\n" +
    "Encapsulates `Unsafe` implementation effects after discharging safety obligations inside a module granted `allow_effects = [\"Unsafe\"]`.",
  sizeof:
    "**`sizeof<T>() -> usize`** — *Compile-Time Byte Size Query (`P-15`, `P-17`)*\n\n" +
    "Evaluates the ABI size of `T` (or `T ! E`). Forbidden on unsized/view types (`E0340`).",
  alignof:
    "**`alignof<T>() -> usize`** — *Compile-Time Byte Alignment Query (`P-15`, `P-17`)*\n\n" +
    "Evaluates the ABI alignment of `T` (or `T ! E`).",
  typeid:
    "**`typeid<T>() -> u64`** — *Compile-Time 64-bit FNV-1a Nominal Type ID (`P-15`)*\n\n" +
    "Computes a deterministic 64-bit type fingerprint for non-view type `T`.",
  AnyError:
    "**`AnyError`** — *16-Byte Type-Erased Error Carrier (`core/04`, `next/10`)*\n\n" +
    "`UniqueMove ∧ NeedsDrop` root error carrier for `T ! AnyError` (`T!`), supporting `.code()`, `.message()`, and `.parent()`.",
  FaultCode:
    "**`FaultCode`** — *Built-in Runtime Fault Code Enum (`core/04 §7.5`, `next/10`, `P17-5`)*\n\n" +
    "1-byte `enum` with 14 variants (`IntegerOverflow` .. `GcHandleExhausted`) matching `next/08 §4` runtime faults 1:1. Supports `code.name() -> str`.",
  "@operator":
    "**`@operator(\"<op>\")`** — *Controlled Operator Overloading (`next/01 §1.7`, `P-15`)*\n\n" +
    "Binds an `impl` method to one of the 14 whitelisted operators (`+`, `-`, `*`, `/`, `%`, `<<`, `>>`, `&`, `|`, `^`, `~`, unary `-`, `[]`, `[]=`).",
  "@builtin":
    "**`@builtin(<kind>, ...)`** — *Compiler Built-in Semantic Descriptor (`next/09`, `next/10`, `P-17`)*\n\n" +
    "Restricted to `library/builtin/*.jni` (`ownerPkg === \"<builtin>\"`). Using `@builtin` in user code triggers `E0112`.",
  "@repr":
    "**`@repr(C[, packed | pack(K) | align(N)])`** — *C ABI Layout Contract (`next/09`, `P-02`)*\n\n" +
    "Enforces C11-compatible POD layout (`FfiSafe` trivial fields, implicit `pub` fields, bitfields `: width`, and `union` support).",
  "@tls":
    "**`@tls static`** — *Domain/Thread-Local Static (`next/02`, `next/09`)*\n\n" +
    "Declares a thread/domain-local static variable (`¬DomainBound` required for OS thread-local).",
  "@safe":
    "**`@safe(\"reason\")`** — *Audited Safety Justification (`next/05`, `next/09`)*\n\n" +
    "Documents the safety invariant for runtime guard / low-level operations.",
  "@non_suspendable":
    "**`@non_suspendable`** — *Non-Suspendable Guard Marker (`next/02 §8.1`, `next/09`)*\n\n" +
    "Marks a guard struct whose live range cannot cross an `.await` suspension point (`E0705`).",
  "@dynamic":
    "**`@dynamic`** — *Dictionary-Passing Generic Function (`next/01 §3`, `next/09`)*\n\n" +
    "Preserves a single compiled function body using runtime witness dictionaries (`JnTypeDict`) even in Release builds.",
  "@spin":
    "**`@spin`** — *White-Box Compile-Time Metaprogramming (`next/00 §3.6`)*\n\n" +
    "Compile-time conditional and pure evaluation (`@spin if`, `@spin fn`, `@spin expr`)."
};

function findCompilerCli(filePath) {
  let dir = path.dirname(filePath);
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(dir, "compiler", "src", "jenny.ts");
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (vscode.workspace.workspaceFolders) {
    for (const wf of vscode.workspace.workspaceFolders) {
      const candidate = path.join(wf.uri.fsPath, "compiler", "src", "jenny.ts");
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function isJennyRelatedDocument(doc) {
  if (!doc || !doc.fileName) return false;
  const ext = path.extname(doc.fileName).toLowerCase();
  return ext === ".jni" || ext === ".jn";
}

function isBlueprintFenceStart(trimmed) {
  return (
    trimmed.startsWith("```jenny_decl") ||
    trimmed.startsWith("```jenny_test") ||
    trimmed.startsWith("```jenny") ||
    trimmed.startsWith("```jn")
  );
}

function spanToRange(doc, span) {
  if (!span) {
    return new vscode.Range(0, 0, 0, 1);
  }
  const startLine = Math.max(0, Math.min((span.startLine || 1) - 1, Math.max(0, doc.lineCount - 1)));
  const endLine = Math.max(startLine, Math.min((span.endLine || span.startLine || 1) - 1, Math.max(0, doc.lineCount - 1)));
  const startLineLen = startLine < doc.lineCount ? doc.lineAt(startLine).text.length : 1;
  const endLineLen = endLine < doc.lineCount ? doc.lineAt(endLine).text.length : 1;
  const startCol = Math.max(0, Math.min((span.startCol || 1) - 1, startLineLen));
  const rawEndCol = span.endCol ? span.endCol - 1 : startCol + 1;
  const endCol = Math.max(startCol === endLine ? startCol + 1 : 0, Math.min(rawEndCol, endLineLen));
  return new vscode.Range(startLine, startCol, endLine, endCol);
}

function generateJnSkeletonFromJni(jniText) {
  const lines = jniText.split(/\r?\n/);
  let inDeclFence = false;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (trimmed.startsWith("```jenny_decl") || trimmed === "```jenny" || trimmed === "```jn") {
      inDeclFence = true;
      continue;
    }
    if (inDeclFence && trimmed.startsWith("```")) {
      inDeclFence = false;
      continue;
    }
    if (!inDeclFence) continue;
    if (/^(?:pub\s+|pkg\s+)?(?:async\s+|iter\s+)?fn\s+[A-Za-z_][A-Za-z0-9_]*/.test(trimmed) && !trimmed.endsWith("{") && !trimmed.endsWith("}")) {
      out.push(`${raw} {`);
      out.push(`    // TODO: implement`);
      out.push(`}`);
    } else if (/^\s*(requires|ensures)\b/.test(trimmed)) {
      // Contracts stay in .jni blueprint; skip in .jn skeleton
      continue;
    } else {
      out.push(raw);
    }
  }
  return out.join("\n").trim() + "\n";
}

function activate(context) {
  const diagCollection = vscode.languages.createDiagnosticCollection("jenny");
  const outputChannel = vscode.window.createOutputChannel("Spinning Jenny");
  context.subscriptions.push(diagCollection, outputChannel);

  function runFastEditorDiagnostics(doc) {
    if (!isJennyRelatedDocument(doc)) return;
    const ext = path.extname(doc.fileName).toLowerCase();
    const text = doc.getText();
    const lines = text.split(/\r?\n/);
    const diags = [];

    let inFence = ext === ".jn";
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      if (ext === ".jni") {
        if (isBlueprintFenceStart(trimmed)) {
          inFence = true;
          continue;
        }
        if (inFence && trimmed.startsWith("```")) {
          inFence = false;
          continue;
        }
      }
      if (!inFence) continue;
      const codePart = rawLine.split("//")[0];
      if (!codePart.trim()) continue;

      const refMatch = codePart.match(/&\s*(mut\b|self\b)/);
      if (refMatch) {
        const col = codePart.indexOf(refMatch[0]);
        const range = new vscode.Range(i, Math.max(0, col), i, Math.max(0, col + refMatch[0].length));
        const d = new vscode.Diagnostic(
          range,
          "[E0101_FORBIDDEN_REF_SYNTAX] Jenny abolishes `&T`, `&mut T`, and `&self`! Parameters default to read-only borrow (`x: T`, `self`); use `mut` or `own`.",
          vscode.DiagnosticSeverity.Error
        );
        d.source = "jenny";
        d.code = "E0101";
        diags.push(d);
      }

      const letMatch = codePart.match(/^\s*(let)\s+[A-Za-z0-9_]+/);
      if (letMatch) {
        const col = codePart.indexOf("let");
        const range = new vscode.Range(i, col, i, col + 3);
        const d = new vscode.Diagnostic(
          range,
          "[E0102_FORBIDDEN_LET_BINDING] Jenny uses `val` (immutable), `var` (mutable), or `const` (compile-time constant), never `let`.",
          vscode.DiagnosticSeverity.Error
        );
        d.source = "jenny";
        d.code = "E0102";
        diags.push(d);
      }

      const optMatch = codePart.match(/\bOption\s*</);
      if (optMatch) {
        const col = codePart.indexOf(optMatch[0]);
        const range = new vscode.Range(i, col, i, col + 6);
        const d = new vscode.Diagnostic(
          range,
          "[E0107_FORBIDDEN_OPTION_RESULT] Explicit `Option<T>` is forbidden; use built-in nullable syntax `T?`.",
          vscode.DiagnosticSeverity.Error
        );
        d.source = "jenny";
        d.code = "E0107";
        diags.push(d);
      }

      const colonColonIdx = codePart.indexOf("::");
      if (colonColonIdx >= 0) {
        const range = new vscode.Range(i, colonColonIdx, i, colonColonIdx + 2);
        const d = new vscode.Diagnostic(
          range,
          "[E0110_FORBIDDEN_DOUBLE_COLON] Path separator `::` is abolished; use `.` uniformly.",
          vscode.DiagnosticSeverity.Error
        );
        d.source = "jenny";
        d.code = "E0110";
        diags.push(d);
      }
    }

    diagCollection.set(doc.uri, diags);
  }

  function runCompilerCheckOnDisk(doc) {
    if (!isJennyRelatedDocument(doc)) return;
    const compilerCli = findCompilerCli(doc.fileName);
    if (!compilerCli) {
      runFastEditorDiagnostics(doc);
      return;
    }

    const compilerDir = path.dirname(path.dirname(compilerCli)); // <repo>/compiler
    cp.execFile(
      "node",
      [compilerCli, "check", doc.fileName, "--ai-json", "--allow-vnext"],
      { cwd: compilerDir, timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err && !stdout) {
          runFastEditorDiagnostics(doc);
          return;
        }
        try {
          const report = JSON.parse(stdout);
          const diags = [];

          for (const fd of report.fenceDiagnostics || []) {
            const lineIdx = Math.max(0, (fd.line || 1) - 1);
            const range = new vscode.Range(lineIdx, 0, lineIdx, 20);
            const d = new vscode.Diagnostic(range, `[围栏] ${fd.message}`, vscode.DiagnosticSeverity.Error);
            d.source = "jenny";
            diags.push(d);
          }

          const pushCliDiag = (item) => {
            const code = item.code || "E0105";
            const isWarn = typeof code === "string" && code.startsWith("W");
            const sev = isWarn ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
            const range = spanToRange(doc, item.span);
            const msg = item.fixRecipe
              ? `${item.message}\n💡 修复建议：${item.fixRecipe}`
              : item.message;
            const d = new vscode.Diagnostic(range, msg, sev);
            d.source = "jenny";
            d.code = code;
            diags.push(d);
          };

          for (const seg of report.segments || []) {
            for (const item of seg.diagnostics || []) {
              pushCliDiag(item);
            }
          }

          for (const item of report.pairedDiagnostics || []) {
            if (!item.span || !item.span.file || path.resolve(item.span.file) === path.resolve(doc.fileName)) {
              pushCliDiag(item);
            }
          }

          diagCollection.set(doc.uri, diags);
        } catch (_) {
          runFastEditorDiagnostics(doc);
        }
      }
    );
  }

  // Register Commands
  context.subscriptions.push(
    vscode.commands.registerCommand("jenny.runExamples", async (uriArg) => {
      const targetUri =
        uriArg || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
      if (!targetUri) return;
      const filePath = targetUri.fsPath;
      const compilerCli = findCompilerCli(filePath);
      if (!compilerCli) {
        vscode.window.showErrorMessage("Could not locate compiler/src/jenny.ts in workspace.");
        return;
      }

      const compilerDir = path.dirname(path.dirname(compilerCli));
      outputChannel.show(true);
      outputChannel.appendLine(`\n[Jenny] Running reference execution (jenny run) for: ${filePath} ...`);

      cp.execFile(
        "node",
        [compilerCli, "run", filePath, "--json"],
        { cwd: compilerDir, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (stderr) outputChannel.appendLine(stderr);
          try {
            const res = JSON.parse(stdout);
            const outcomes = res.outcomes || [];
            for (const u of res.unsupported || []) {
              outputChannel.appendLine(`  ◇ Unsupported: ${u}`);
            }
            for (const o of outcomes) {
              const mark = o.kind === "pass" ? "✓" : "✗";
              outputChannel.appendLine(`  ${mark} ${o.name}: ${o.kind}${o.detail ? ` (${o.detail})` : ""}`);
            }
            const passed = outcomes.filter((o) => o.kind === "pass").length;
            const bad = outcomes.filter((o) => o.kind === "violation" || o.kind === "leak" || o.kind === "fail");
            if (bad.length === 0) {
              vscode.window.showInformationMessage(
                `✅ Jenny Run: ${passed}/${outcomes.length} tests passed (0 violations / 0 leaks).`
              );
            } else {
              vscode.window.showErrorMessage(
                `❌ Jenny Run: ${bad.length} failed/violated out of ${outcomes.length}. Check 'Spinning Jenny' output panel.`
              );
            }
          } catch (_) {
            outputChannel.appendLine(stdout || String(err));
            vscode.window.showErrorMessage("Failed to run Jenny tests. Check 'Spinning Jenny' output panel.");
          }
        }
      );
    }),

    vscode.commands.registerCommand("jenny.generateSkeleton", async (uriArg) => {
      const targetUri =
        uriArg || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
      if (!targetUri) return;
      const filePath = targetUri.fsPath;
      try {
        const src = fs.readFileSync(filePath, "utf8");
        const skeleton = generateJnSkeletonFromJni(src);
        const doc = await vscode.workspace.openTextDocument({
          language: "jenny",
          content: skeleton
        });
        await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: true });
      } catch (e) {
        vscode.window.showErrorMessage(`Failed to generate .jn skeleton: ${e.message}`);
      }
    }),

    vscode.commands.registerCommand("jenny.previewBlueprint", async (uriArg) => {
      const targetUri =
        uriArg || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
      if (!targetUri) return;
      await vscode.commands.executeCommand("markdown.showPreviewToSide", targetUri);
    }),

    vscode.commands.registerCommand("jenny.checkFile", async () => {
      if (vscode.window.activeTextEditor) {
        runCompilerCheckOnDisk(vscode.window.activeTextEditor.document);
        vscode.window.showInformationMessage("Jenny compiler check (jenny check) completed.");
      }
    })
  );

  // CodeLens Provider for .jni (markdown) and .jn (jenny)
  const codeLensProvider = {
    provideCodeLenses(document) {
      if (!isJennyRelatedDocument(document)) return [];
      const ext = path.extname(document.fileName).toLowerCase();
      const lenses = [];
      const lines = document.getText().split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (ext === ".jni" && isBlueprintFenceStart(trimmed)) {
          const range = new vscode.Range(i, 0, i, trimmed.length);
          lenses.push(
            new vscode.CodeLens(range, {
              title: "▶ Run Blueprint Tests",
              command: "jenny.runExamples",
              arguments: [document.uri]
            }),
            new vscode.CodeLens(range, {
              title: "🔍 Check Blueprint",
              command: "jenny.checkFile"
            }),
            new vscode.CodeLens(range, {
              title: "🦴 Generate .jn Skeleton",
              command: "jenny.generateSkeleton",
              arguments: [document.uri]
            }),
            new vscode.CodeLens(range, {
              title: "👁️ Preview .jni",
              command: "jenny.previewBlueprint",
              arguments: [document.uri]
            })
          );
        } else if (/^test\s+"[^"]+"/.test(trimmed)) {
          const range = new vscode.Range(i, 0, i, trimmed.length);
          lenses.push(
            new vscode.CodeLens(range, {
              title: "▶ Run Jenny Test",
              command: "jenny.runExamples",
              arguments: [document.uri]
            })
          );
        } else if (ext === ".jn" && trimmed.startsWith("module ")) {
          const range = new vscode.Range(i, 0, i, trimmed.length);
          lenses.push(
            new vscode.CodeLens(range, {
              title: "▶ Run Module Tests (jenny run)",
              command: "jenny.runExamples",
              arguments: [document.uri]
            }),
            new vscode.CodeLens(range, {
              title: "🔍 Check Module (jenny check)",
              command: "jenny.checkFile"
            })
          );
        }
      }
      return lenses;
    }
  };

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(
      [
        { language: "jenny" },
        { language: "markdown", pattern: "**/*.jni" }
      ],
      codeLensProvider
    )
  );

  // Hover Provider
  const hoverProvider = {
    provideHover(document, position) {
      if (!isJennyRelatedDocument(document)) return null;
      const wordRange = document.getWordRangeAtPosition(position, /@[a-zA-Z_]+|[a-zA-Z_][a-zA-Z0-9_]*/);
      if (!wordRange) return null;
      const word = document.getText(wordRange);
      if (JENNY_HOVER_DOCS[word]) {
        return new vscode.Hover(new vscode.MarkdownString(JENNY_HOVER_DOCS[word]), wordRange);
      }
      return null;
    }
  };

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(
      [
        { language: "jenny" },
        { language: "markdown", pattern: "**/*.jni" }
      ],
      hoverProvider
    )
  );

  // Document Symbol Provider for .jn and .jni files
  const symbolProvider = {
    provideDocumentSymbols(document) {
      const symbols = [];
      const lines = document.getText().split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        let m = line.match(/^(?:pub\s+|pkg\s+)?(struct|union|enum|error|trait|impl|type|const|static)\s+([A-Za-z0-9_]+)/);
        if (m) {
          const kindMap = {
            struct: vscode.SymbolKind.Struct,
            union: vscode.SymbolKind.Struct,
            enum: vscode.SymbolKind.Enum,
            error: vscode.SymbolKind.Enum,
            trait: vscode.SymbolKind.Interface,
            impl: vscode.SymbolKind.Class,
            type: vscode.SymbolKind.TypeParameter,
            const: vscode.SymbolKind.Constant,
            static: vscode.SymbolKind.Variable
          };
          const range = new vscode.Range(i, 0, i, lines[i].length);
          symbols.push(new vscode.DocumentSymbol(m[2], m[1], kindMap[m[1]] || vscode.SymbolKind.Struct, range, range));
          continue;
        }
        m = line.match(/^(?:pub\s+|pkg\s+)?(?:async\s+|iter\s+)?fn\s+([A-Za-z0-9_]+)\s*(?:<[^>]*>)?\s*\(/);
        if (m) {
          const range = new vscode.Range(i, 0, i, lines[i].length);
          symbols.push(new vscode.DocumentSymbol(m[1], "fn", vscode.SymbolKind.Function, range, range));
          continue;
        }
        m = line.match(/^test\s+"([^"]+)"/);
        if (m) {
          const range = new vscode.Range(i, 0, i, lines[i].length);
          symbols.push(new vscode.DocumentSymbol(m[1], "test", vscode.SymbolKind.Event, range, range));
        }
      }
      return symbols;
    }
  };

  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      [
        { language: "jenny" },
        { language: "markdown", pattern: "**/*.jni" }
      ],
      symbolProvider
    )
  );

  // Document Lifecycle Listeners
  let debounceTimer = null;
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => runCompilerCheckOnDisk(doc)),
    vscode.workspace.onDidSaveTextDocument((doc) => runCompilerCheckOnDisk(doc)),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!isJennyRelatedDocument(e.document)) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => runFastEditorDiagnostics(e.document), 300);
    })
  );

  for (const doc of vscode.workspace.textDocuments) {
    if (isJennyRelatedDocument(doc)) {
      runCompilerCheckOnDisk(doc);
    }
  }
}

function deactivate() {}

module.exports = { activate, deactivate };

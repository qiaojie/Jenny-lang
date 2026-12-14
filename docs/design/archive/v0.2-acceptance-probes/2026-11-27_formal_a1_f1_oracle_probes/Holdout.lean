import JennyCore.Predicates
open JennyCore.Predicates

def i64T : STy := .scalar .i64
def viewS : STy := .struct [] .str
def plainS (f : STy) : STy := .struct [] f
def dropS (f : STy) : STy := .struct [.io] f
def plainE (f : STy) : STy := .enum [] f

def ds : PDiag → String
  | .E0203 => "E0203" | .E0302 => "E0302" | .E0304 => "E0304" | .E0305 => "E0305"
  | .E0323 => "E0323" | .E0327 => "E0327" | .E0331 => "E0331" | .E0301 => "E0301"
  | .E0353 => "E0353" | .E0515 => "E0515" | .E0704 => "E0704" | _ => "OTHER"

def matCells : List (String × CheckPhase × STy) := [
  ("H.arena.prod.str_i64", .source, .arena (.prod .str i64T)),
  ("H.arena.array.str", .source, .arena (.array .str)),
  ("H.arena.plainS.str", .source, .arena (plainS .str)),
  ("H.arenaMut.plainE.str", .source, .arenaMut (plainE .str)),
  ("H.arena.plainS.string", .source, .arena (plainS .string)),
  ("H.arena.prod.i64_string", .source, .arena (.prod i64T .string)),
  ("H.arena.array.i64", .source, .arena (.array i64T)),
  ("H.arena.plainE.i64", .source, .arena (plainE i64T)),
  ("H.arenaMut.dropS.i64", .source, .arenaMut (dropS i64T)),
  ("H.arena.slice.prodView", .source, .arena (.slice (.prod i64T .str))),
  ("H.arenaMut.slice.plainS.str", .source, .arenaMut (.slice (plainS .str))),
  ("H.arena.slice.dropS", .source, .arena (.slice (dropS i64T))),
  ("H.heap.plainS.str", .source, .heap (plainS .str)),
  ("H.heap.prod.str_i64", .source, .heap (.prod .str i64T)),
  ("H.gcWeak.plainS.str", .source, .gcWeak (plainS .str)),
  ("H.handle.array.str", .source, .handle (.array .str)),
  ("H.borrow.prod.i64_str", .source, .borrow (.prod i64T .str)),
  ("H.handleOwn.viewS", .source, .handleOwn viewS),
  ("H.heapOpt.viewS", .source, .heapOpt viewS),
  ("H.gc.prod.view", .source, .gc (.prod i64T .str)),
  ("H.arena.unit", .source, .arena .unit),
  ("H.inst.arena1.plainS.str", .inst, .alias1 3 (plainS .str)),
  ("H.inst.arena1.array.str", .inst, .alias1 3 (.array .str)),
  ("H.inst.arenaMut1.prod.view", .inst, .alias1 4 (.prod i64T .str)),
  ("H.inst.arenaSlice1.prod.view", .inst, .alias1 5 (.prod i64T .str)),
  ("H.inst.heap.plainS.str", .inst, .alias1 1 (plainS .str)),
  ("H.inst.arena1.plain2", .inst, .alias1 3 (.struct [] (.prod i64T (.scalar .bool)))),
  ("H.inst.arena1.dropS", .inst, .alias1 3 (dropS i64T)),
  ("H.inst.arenaMut1.string", .inst, .alias1 4 .string),
  ("H.inst.wrap.prod.view", .inst, .alias1 0 (.prod i64T .str)),
  ("H.inst.gcWeak1.plainS.str", .inst, .alias1 7 (plainS .str))
]

def p3 : Pred3 → String | .yes => "yes" | .no => "no" | .deferred => "deferred"

def slots : List (String × SlotName) := [
  ("isView", .isView), ("treeOnly", .treeOnly), ("domainBound", .domainBound),
  ("arenaStorable", .arenaStorable), ("mayContainStrongGc", .mayContainStrongGc),
  ("needsDrop", .needsDrop), ("send", .send), ("sync", .sync),
  ("trivialCopy", .trivialCopy), ("uniqueMove", .uniqueMove), ("sharedValue", .sharedValue),
  ("nonView", .nonView), ("nonViewStrict", .nonViewStrict), ("boxable", .boxable),
  ("boxableStrict", .boxableStrict)]

def env (bs : List ParamBound) : ParamEnv := fun i => bs[i]?.getD .bare
def tp (n : String) : ParamBound → String
  | .bare => n | .nonView => s!"{n}: NonView" | .boxable => s!"{n}: Boxable"
  | .trivialCopy => s!"{n}: TrivialCopy" | .arenaStorable => s!"{n}: ArenaStorable"
  | .boxableArena => s!"{n}: Boxable + ArenaStorable" | .sharedValue => s!"{n}: SharedValue"
  | .uniqueMove => s!"{n}: UniqueMove" | .send => s!"{n}: Send" | .sync => s!"{n}: Sync"
  | .sendSync => s!"{n}: Send + Sync"

def predCells : List (String × List ParamBound × STy) := [
  ("H.p.plainS.prod.string_str", [], plainS (.prod .string .str)),
  ("H.p.array.heap", [], .array (.heap i64T)),
  ("H.p.plainE.str", [], plainE .str),
  ("H.p.dropE.string", [], .enum [.io] .string),
  ("H.p.prod.T_string.send", [.send], .prod (.param 0) .string),
  ("H.p.plainS.T.sync", [.sync], plainS (.param 0)),
  ("H.p.prod.TU.tc_sv", [.trivialCopy, .sharedValue], .prod (.param 0) (.param 1)),
  ("H.p.prod.TU.um_tc", [.uniqueMove, .trivialCopy], .prod (.param 0) (.param 1)),
  ("H.p.array.T.arenaStorable", [.arenaStorable], .array (.param 0)),
  ("H.p.opt.T.boxable", [.boxable], .opt (.param 0)),
  ("H.p.plainE.T.uniqueMove", [.uniqueMove], plainE (.param 0)),
  ("H.p.prod.T_str.nonView", [.nonView], .prod (.param 0) .str),
  ("H.p.prod.T_U.sendSync_bare", [.sendSync, .bare], .prod (.param 0) (.param 1)),
  ("H.p.vec.T.send", [.send], .vec (.param 0)),
  ("H.p.heap.T.boxableArena", [.boxableArena], .heap (.param 0)),
  ("H.p.gc.prod", [], .gc (.prod i64T .string)),
  ("H.p.shared.rwlock.string", [], .shared .rwlock .string),
  ("H.p.sharedWeak.readonly.i64", [], .sharedWeak .readonly i64T),
  ("H.p.prod.fiber_i64", [], .prod .fiber i64T),
  ("H.p.opt.T.sv", [.sharedValue], .opt (.param 0))
]

def main : IO Unit := do
  for (id, ph, t) in matCells do
    let jt := (renderJennyType t).getD "RENDER_FAIL"
    let nf := unfold fixtureAliasEnv t
    let d := match checkNF ph nf with | some d => ds d | none => ""
    IO.println s!"M\t{id}\t{jt}\t{d}"
  for (id, bs, t) in predCells do
    let jt := (renderJennyType t).getD "RENDER_FAIL"
    let tps := match bs with | [] => "" | [b] => tp "T" b | b0 :: b1 :: _ => s!"{tp "T" b0}, {tp "U" b1}"
    let nf := unfold fixtureAliasEnv t
    let vals := slots.map (fun (k, s) => s!"{k}={p3 (evalSlot3 (env bs) s nf)}")
    IO.println s!"P\t{id}\t{jt}\t{tps}\t{String.intercalate "," vals}"

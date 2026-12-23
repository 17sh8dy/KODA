export const CORE_VERSION = "0.1.0";

export type { Effect, SlotType, InputSpec, OperationDescriptor } from "./operations/types.js";
export { OperationRegistry } from "./operations/registry.js";
export { CATALOG, createCatalogRegistry } from "./operations/catalog.js";

export type { Binding, PlanStep, Plan } from "./plan/types.js";
export { validatePlan } from "./plan/validate.js";
export type { PlanError, PlanErrorCode, PlanValidation } from "./plan/validate.js";

export { decide, DEFAULT_POLICY_CONFIG } from "./policy/policy.js";
export type { Assessment, Decision, Disposition, PolicyConfig, Reason, ReasonCode } from "./policy/policy.js";

export type {
  Clarification,
  Correction,
  EditorContext,
  InterpretedStep,
  Interpretation,
  SlotValue,
  SymbolCandidate,
  SymbolEntry,
  SymbolKind,
  Vocabulary,
} from "./nlu/types.js";
export { createInterpreter } from "./nlu/interpret.js";
export type { Interpreter, InterpreterOptions } from "./nlu/interpret.js";
export { APPROACHES, DEFAULT_PIPELINE } from "./nlu/config.js";
export type { PipelineConfig } from "./nlu/config.js";
export { DEFAULT_LEXICON_DATA, extendLexicon } from "./nlu/lexicon/index.js";
export type { LexiconData } from "./nlu/lexicon/index.js";
export type { ConceptDefinition } from "./nlu/lexicon/concepts.js";
export type { OperationSignature, SignaturePattern } from "./nlu/lexicon/signatures.js";
export { normalize, tokenize, splitIdentifier, stem } from "./nlu/text.js";
export { createSpellingCorrector } from "./nlu/spell/corrector.js";
export type { SpellingCorrector, SpellingOptions } from "./nlu/spell/corrector.js";
export { GENERAL_WORDS } from "./nlu/lexicon/words.js";
export { vocabularyWords } from "./nlu/interpret.js";
export { lexiconWordsFor } from "./nlu/lexicon/index.js";

export type {
  Conventions,
  DiagnosticInfo,
  Location,
  ParameterInfo,
  ProjectModel,
  SymbolFacts,
} from "./project/types.js";
export { executeReadOnly } from "./project/execute.js";
export type { CursorContext, StepResult } from "./project/execute.js";
export { explainSymbol } from "./project/explain.js";
export type { Explanation } from "./project/explain.js";
export { ERROR_CATALOG, explainDiagnostic } from "./project/errors.js";
export type { CatalogEntry, DiagnosticExplanation } from "./project/errors.js";
export type { Token } from "./nlu/text.js";

export type {
  Changeset,
  CreateFile,
  DeleteFile,
  EditFile,
  FileChange,
  FileOperation,
  FileSet,
  MoveFile,
  TextEdit,
} from "./changeset/types.js";
export { sha256Hex } from "./changeset/hash.js";
export { checkPath, pathKey, DEFAULT_CHANGESET_POLICY } from "./changeset/paths.js";
export type { ChangesetPolicy, PathProblem } from "./changeset/paths.js";
export { validateChangeset } from "./changeset/validate.js";
export type { ChangesetError, ChangesetErrorCode, ChangesetSummary, ChangesetValidation } from "./changeset/validate.js";
export { applyChangeset, invertChangeset, editFile } from "./changeset/apply.js";
export type { ApplyError, ApplyErrorCode, ApplyResult, InvertResult } from "./changeset/apply.js";
export { fixRequestText, readFix, type FixScope } from "./generate/fix.js";
export { parseSnippets, readSnippetRequest, snippetNameProblem, writeSnippets, type Snippet, type SnippetImport, type SnippetRequest } from "./generate/snippet.js";
export { readRecipes, type RecipeRequest } from "./generate/recipe.js";
export { prepareRequest, prepareRequests } from "./generate/request.js";
export type { CreationDetails, PreparedRequest } from "./generate/request.js";
export { proposeChange, proposeProduced, proposeSequence } from "./project/propose.js";
export type {
  CreateRequest,
  FixRequest,
  FixResult,
  ModifiableProject,
  ProducerResult,
  Proposal,
  ProposalOption,
  SaveRequest,
  SaveResult,
  Verification,
} from "./project/propose.js";

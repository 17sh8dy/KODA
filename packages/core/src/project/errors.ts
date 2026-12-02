/**
 * Plain-language explanations for common TypeScript diagnostics (authored knowledge, ADR 0001).
 * The compiler's own message is always shown alongside; these entries add the "why" and a typical fix.
 */
import type { DiagnosticInfo, Location } from "./types.js";

export interface CatalogEntry {
  readonly title: string;
  readonly explanation: string;
  readonly fix: string;
}

export const ERROR_CATALOG: Readonly<Record<number, CatalogEntry>> = {
  1005: { title: "Syntax: missing token", explanation: "The parser expected a specific character (often ';', ')' or '}') at this point.", fix: "Check the line and the one before it for an unclosed bracket, missing comma or stray character." },
  1109: { title: "Syntax: expression expected", explanation: "Something like an operator or keyword appears where a value was expected.", fix: "Look for a dangling operator, an extra comma, or an incomplete statement." },
  1128: { title: "Syntax: declaration or statement expected", explanation: "The parser found code it cannot place, usually after an extra closing brace.", fix: "Check that braces are balanced above this line." },
  1308: { title: "'await' outside an async function", explanation: "`await` can only be used inside a function marked `async` (or at the top level of a module).", fix: "Mark the enclosing function `async`, or use `.then()`." },
  2300: { title: "Duplicate identifier", explanation: "The same name is declared twice in the same scope.", fix: "Rename or remove one of the declarations." },
  2304: { title: "Cannot find name", explanation: "The name is not declared in this scope and is not imported.", fix: "Check the spelling, declare it, or import it from the module that defines it." },
  2305: { title: "Module has no such export", explanation: "The import names something the module does not export.", fix: "Check the exported names of that module, or export the symbol there." },
  2307: { title: "Cannot find module", explanation: "The import path does not resolve to a file or installed package.", fix: "Check the path (relative paths start with ./ or ../) or install the package." },
  2322: { title: "Type is not assignable", explanation: "A value of one type is being stored where a different, incompatible type is required.", fix: "Convert the value, fix the declared type, or handle the missing cases (e.g. undefined)." },
  2339: { title: "Property does not exist on type", explanation: "The type has no property with this name, so TypeScript cannot guarantee it exists at runtime.", fix: "Check the spelling, add the property to the type, or narrow the type first." },
  2341: { title: "Property is private", explanation: "A private member is accessed from outside its class.", fix: "Use a public method, or change the member's visibility if that is intended." },
  2345: { title: "Argument type is not assignable", explanation: "A function is called with an argument whose type does not match the parameter.", fix: "Pass a value of the expected type, or convert it first." },
  2349: { title: "Expression is not callable", explanation: "Something that is not a function is being called.", fix: "Check that the value is a function (or a method) and not a property or object." },
  2351: { title: "Expression is not constructable", explanation: "`new` is used on something that is not a class or constructor.", fix: "Use `new` only with classes; call functions without `new`." },
  2353: { title: "Unknown property in object literal", explanation: "An object literal has a property the target type does not declare.", fix: "Remove or rename the property, or add it to the type." },
  2355: { title: "Function must return a value", explanation: "The declared return type is not void, but some path through the function returns nothing.", fix: "Return a value on every path, or change the return type." },
  2362: { title: "Left side of arithmetic must be a number", explanation: "Arithmetic is applied to a value that is not a number, bigint or enum.", fix: "Convert the value with Number(...) or fix its type." },
  2365: { title: "Operator cannot be applied to these types", explanation: "The two operands' types cannot be combined with this operator.", fix: "Convert one operand so both have compatible types." },
  2367: { title: "Comparison is always false", explanation: "The two values' types never overlap, so this comparison can never be true.", fix: "Check that you are comparing the right values; one may need converting." },
  2377: { title: "Missing super() call", explanation: "A constructor of a derived class must call `super(...)` before using `this`.", fix: "Add `super(...)` at the start of the constructor." },
  2390: { title: "Constructor implementation is missing", explanation: "A constructor overload is declared without an implementation.", fix: "Add the constructor body." },
  2391: { title: "Function implementation is missing", explanation: "A function overload signature is declared without an implementation following it.", fix: "Add the implementation directly after the overloads." },
  2393: { title: "Duplicate function implementation", explanation: "Two bodies are given for the same function.", fix: "Remove or rename one of them." },
  2403: { title: "Conflicting variable declarations", explanation: "The same variable is declared again with a different type.", fix: "Use one declaration, or a different name." },
  2420: { title: "Class does not implement the interface", explanation: "The class claims to implement an interface but is missing or mistyping some of its members.", fix: "Add the missing members with the interface's types." },
  2448: { title: "Variable used before its declaration", explanation: "A `let`/`const` variable is used above the line that declares it.", fix: "Move the declaration above its first use." },
  2451: { title: "Cannot redeclare block-scoped variable", explanation: "A `let`/`const` name is declared twice in the same scope.", fix: "Rename one of them or remove the duplicate." },
  2454: { title: "Variable used before being assigned", explanation: "The variable may be read before any value has been assigned to it.", fix: "Initialize it when declaring it, or assign it on every path before use." },
  2531: { title: "Object is possibly null", explanation: "The value can be `null` here, so accessing it could fail at runtime.", fix: "Check for null first, or use optional chaining (`?.`)." },
  2532: { title: "Object is possibly undefined", explanation: "The value can be `undefined` here, so accessing it could fail at runtime.", fix: "Check for undefined first, provide a default (`??`), or use optional chaining (`?.`)." },
  2540: { title: "Cannot assign to read-only property", explanation: "The property is declared `readonly` (or is a getter without a setter).", fix: "Create a new object instead of mutating, or remove `readonly` if mutation is intended." },
  2551: { title: "Property does not exist (did you mean...?)", explanation: "No property with this name exists, but a similarly named one does.", fix: "Use the suggested name if that is what you meant." },
  2552: { title: "Cannot find name (did you mean...?)", explanation: "The name is not declared, but a similar name is in scope.", fix: "Use the suggested name, or declare/import the one you meant." },
  2554: { title: "Wrong number of arguments", explanation: "The call passes a different number of arguments than the function accepts.", fix: "Pass exactly the parameters the function declares (optional ones may be left out)." },
  2555: { title: "Too few arguments", explanation: "The call passes fewer arguments than the function requires.", fix: "Add the missing required arguments." },
  2564: { title: "Property not initialized", explanation: "A class property has no initializer and is not assigned in the constructor (strict mode).", fix: "Initialize it, assign it in the constructor, or mark it optional." },
  2571: { title: "Object is of type 'unknown'", explanation: "A value typed `unknown` must be narrowed before it can be used.", fix: "Check its type first (typeof, instanceof or a type guard)." },
  2588: { title: "Cannot assign to a constant", explanation: "A `const` variable is assigned a new value.", fix: "Use `let` if the value must change, or create a new variable." },
  2614: { title: "Module has no such export (default import?)", explanation: "The import names something the module does not export by that name.", fix: "Use the module's actual export name, or a default import if it has one." },
  2683: { title: "'this' has an implicit any type", explanation: "`this` is used where its type cannot be determined, often in a plain function used as a callback.", fix: "Use an arrow function, or declare the `this` parameter's type." },
  2693: { title: "Type used as a value", explanation: "A name that only exists as a type (interface or type alias) is used as a runtime value.", fix: "Use a class or object at runtime, or keep the name in type positions only." },
  2739: { title: "Type is missing properties", explanation: "An object is missing several properties that the target type requires.", fix: "Add the missing properties, or make them optional in the type." },
  2741: { title: "Property is missing", explanation: "An object lacks a property that the target type requires.", fix: "Add the property, or make it optional in the type." },
  2769: { title: "No overload matches this call", explanation: "None of the function's overload signatures accept these argument types.", fix: "Check the argument types against the overloads listed by the compiler." },
  7006: { title: "Parameter has an implicit any type", explanation: "A parameter has no type annotation and none can be inferred (noImplicitAny).", fix: "Add a type annotation to the parameter." },
  7053: { title: "Element implicitly has an any type", explanation: "An object is indexed with a key the type does not declare.", fix: "Give the object an index signature or Record type, or narrow the key type." },
  18046: { title: "Value is of type 'unknown'", explanation: "A value typed `unknown` must be narrowed before it can be used.", fix: "Check its type first (typeof, instanceof or a type guard)." },
  18047: { title: "Value is possibly null", explanation: "The value can be `null` here.", fix: "Check for null first, or use optional chaining (`?.`)." },
  18048: { title: "Value is possibly undefined", explanation: "The value can be `undefined` here.", fix: "Check for undefined first, or provide a default with `??`." },
};

export interface DiagnosticExplanation {
  readonly code: number;
  readonly location: Location;
  /** The compiler's own message, always shown. */
  readonly compilerMessage: string;
  readonly title: string;
  readonly explanation?: string;
  readonly fix?: string;
  /** True when Koda has a hand-written explanation for this code. */
  readonly curated: boolean;
}

export function explainDiagnostic(d: DiagnosticInfo): DiagnosticExplanation {
  const entry = ERROR_CATALOG[d.code];
  return {
    code: d.code,
    location: d.location,
    compilerMessage: d.message,
    title: entry ? `TS${d.code}: ${entry.title}` : `TS${d.code}`,
    ...(entry ? { explanation: entry.explanation, fix: entry.fix } : {}),
    curated: entry !== undefined,
  };
}

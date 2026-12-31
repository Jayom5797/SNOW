/**
 * Runs AI-written drawing code safely. The source is parsed, limited to a small subset of
 * JavaScript, and rewritten so that
 *  - every name it uses is a local variable (no window, document, fetch, ...),
 *  - every computed property access is checked (no constructor / prototype / __proto__),
 *  - every loop and function call spends from a step budget.
 * Never run scene code any other way: it is untrusted and plays in other people's browsers.
 */
import { parse } from 'acorn';
import { generate } from 'astring';

type Node = { type: string; [key: string]: unknown };

const ALLOWED = new Set([
  'Program', 'VariableDeclaration', 'VariableDeclarator', 'FunctionDeclaration', 'FunctionExpression',
  'ArrowFunctionExpression', 'BlockStatement', 'ExpressionStatement', 'IfStatement', 'ForStatement',
  'ForOfStatement', 'WhileStatement', 'ReturnStatement', 'BreakStatement', 'ContinueStatement',
  'SwitchStatement', 'SwitchCase', 'EmptyStatement', 'Identifier', 'Literal', 'TemplateLiteral',
  'TemplateElement', 'ArrayExpression', 'ObjectExpression', 'Property', 'SpreadElement',
  'UnaryExpression', 'UpdateExpression', 'BinaryExpression', 'LogicalExpression', 'AssignmentExpression',
  'ConditionalExpression', 'CallExpression', 'MemberExpression', 'ChainExpression', 'AssignmentPattern',
  'ArrayPattern', 'ObjectPattern', 'RestElement',
]);

const BANNED_KEYS = new Set(['constructor', 'prototype', 'caller', 'callee', 'arguments', 'repeat', 'padStart', 'padEnd']);
const BANNED_NAMES = new Set(['eval', 'arguments']);
const PARAMS = ['ctx', 's', 'Math'];
const MAX_SOURCE = 8000;
const MAX_STEPS = 60_000;

const badKey = (key: string) => key.startsWith('__') || BANNED_KEYS.has(key);
const id = (name: string): Node => ({ type: 'Identifier', name });
const call = (name: string, args: Node[]): Node => ({ type: 'CallExpression', callee: id(name), arguments: args, optional: false });
const step = (): Node => ({ type: 'ExpressionStatement', expression: call('__step', []) });

function fail(message: string): never {
  throw new Error(`Unsupported code: ${message}`);
}

function transform(node: Node, names: Set<string>): void {
  if (!ALLOWED.has(node.type)) fail(node.type);
  if (node.async || node.generator) fail('async functions and generators');

  if (node.type === 'Identifier') {
    const name = node.name as string;
    if (name.startsWith('__') || BANNED_NAMES.has(name)) fail(`name "${name}"`);
  }
  if (node.type === 'Literal' && (node.regex || node.bigint)) fail('regular expressions and bigints');
  if (node.type === 'UnaryExpression' && node.operator === 'delete') fail('delete');
  if (node.type === 'BinaryExpression' && (node.operator === 'instanceof' || node.operator === 'in')) fail(String(node.operator));
  if (node.type === 'Property') {
    if (node.computed || node.kind !== 'init') fail('computed keys, getters and setters');
    const key = node.key as Node;
    const name = String(key.type === 'Identifier' ? key.name : key.value);
    if (badKey(name)) fail(`property "${name}"`);
  }

  for (const [field, value] of Object.entries(node)) {
    // Non-computed member names and object keys are not variable references.
    if (field === 'property' && node.type === 'MemberExpression' && !node.computed) continue;
    if (field === 'key' && node.type === 'Property') continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child === 'object' && typeof (child as Node).type === 'string') transform(child as Node, names);
    }
  }

  if (node.type === 'Identifier') names.add(node.name as string);

  if (node.type === 'MemberExpression') {
    const property = node.property as Node;
    if (node.computed) node.property = call('__key', [property]);
    else if (property.type !== 'Identifier' || badKey(property.name as string)) fail(`property "${String(property.name)}"`);
  }

  if (node.type === 'ForStatement' || node.type === 'ForOfStatement' || node.type === 'WhileStatement') {
    const body = node.body as Node;
    node.body = { type: 'BlockStatement', body: body.type === 'BlockStatement' ? [step(), ...(body.body as Node[])] : [step(), body] };
  }
  if (/Function(Declaration|Expression)$/.test(node.type)) {
    const body = node.body as Node;
    if (body.type === 'BlockStatement') (body.body as Node[]).unshift(step());
    else {
      node.body = { type: 'BlockStatement', body: [step(), { type: 'ReturnStatement', argument: body }] };
      node.expression = false;
    }
  }
}

const safeMath = Object.freeze(
  Object.fromEntries(Object.getOwnPropertyNames(Math).map((k) => [k, (Math as unknown as Record<string, unknown>)[k]]))
);

export type Draw = (ctx: unknown, s: unknown) => void;

/** Compiles the body of `function (ctx, s) { ... }`. Throws if it uses anything outside the subset. */
export function compileDraw(source: string): Draw {
  if (source.length > MAX_SOURCE) fail('component is too long');
  const program = parse(source, { ecmaVersion: 2022, allowReturnOutsideFunction: true }) as unknown as Node;
  const names = new Set<string>();
  transform(program, names);

  // Declaring every referenced name locally guarantees nothing can resolve to a global.
  const locals = [...names].filter((n) => !PARAMS.includes(n) && !['undefined', 'NaN', 'Infinity'].includes(n));
  const body = (program.body as Node[]).map((n) => generate(n as never)).join('\n');
  const factory = new Function(
    '__key',
    '__step',
    ...PARAMS,
    `"use strict";\n${locals.length ? `var ${locals.join(', ')};\n` : ''}return (function () {\n${body}\n})();`
  ) as (...args: unknown[]) => void;

  return (ctx, s) => {
    let steps = 0;
    const spend = () => {
      if (++steps > MAX_STEPS) throw new Error('Drawing code ran too long.');
    };
    const key = (value: unknown) => {
      if (typeof value === 'number') return value;
      const name = String(value);
      if (badKey(name)) fail(`property "${name}"`);
      return name;
    };
    factory(key, spend, ctx, s, safeMath);
  };
}

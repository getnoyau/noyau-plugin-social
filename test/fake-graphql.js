// Enough of GraphQL for the fake Buffer: it runs a query against resolvers, and refuses a field, an argument type or a variable that does not exist.
const TOKEN = /"(?:[^"\\]|\\.)*"|\.\.\.|[A-Za-z_]\w*|\$[A-Za-z_]\w*|-?\d+(?:\.\d+)?|[{}()[\]:!=]/g;

export function parse(text) {
  const tokens = text.match(TOKEN);
  let at = 0;
  const peek = () => tokens[at];
  const next = (wanted) => { const token = tokens[at++]; if (token === undefined || (wanted && token !== wanted)) throw new Error(`Syntax error near ${token}`); return token; };
  const value = () => {
    const token = next();
    if (token === "{") { const object = {}; while (peek() !== "}") { const name = next(); next(":"); object[name] = value(); } next("}"); return { object }; }
    if (token === "[") { const list = []; while (peek() !== "]") list.push(value()); next("]"); return { list }; }
    if (token[0] === "$") return { variable: token.slice(1) };
    if (token[0] === '"') return { constant: JSON.parse(token) };
    return { constant: /^-?\d/.test(token) ? Number(token) : { true: true, false: false, null: null }[token] ?? token };
  };
  const set = () => {
    const fields = [];
    next("{");
    while (peek() !== "}") {
      if (peek() === "...") { next(); next("on"); fields.push({ on: next(), fields: set() }); continue; }
      let name = next();
      let alias = name;
      if (peek() === ":") { next(); alias = name; name = next(); }
      const args = {};
      if (peek() === "(") { next(); while (peek() !== ")") { const key = next(); next(":"); args[key] = value(); } next(")"); }
      fields.push({ alias, name, args, fields: peek() === "{" ? set() : null });
    }
    next("}");
    if (!fields.length) throw new Error("Empty selection");
    return fields;
  };
  const variables = {};
  let kind = "query";
  if (peek() !== "{") {
    kind = next();
    if (peek() === "(") { next(); while (peek() !== ")") { const name = next().slice(1); next(":"); let type = next(); if (peek() === "!") type += next(); variables[name] = type; } next(")"); if (!Object.keys(variables).length) throw new Error("Empty variables"); }
  }
  const fields = set();
  if (at !== tokens.length) throw new Error("Text after the query");
  return { kind, variables, fields };
}

const valueOf = (input, given) => ("variable" in input ? given[input.variable] : input.list ? input.list.map((item) => valueOf(item, given)) : input.object ? Object.fromEntries(Object.entries(input.object).map(([name, item]) => [name, valueOf(item, given)])) : input.constant);

// Only the asked fields, and only those that exist.
function pick(value, fields) {
  if (!fields || value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map((item) => pick(item, fields));
  return Object.assign({}, ...fields.map((field) => {
    if (field.on) return value.__typename === field.on || value.__implements === field.on ? pick(value, field.fields) : {};
    if (!(field.name in value)) throw new Error(`Cannot query field ${field.name}`);
    return { [field.alias]: pick(value[field.name], field.fields) };
  }));
}

// `roots`: { query: { name: { input, args, run } }, mutation }. A resolver throws { code, message } for an error of GraphQL itself.
export function execute({ query, variables = {} }, roots) {
  let parsed;
  const errors = [];
  const data = {};
  try { parsed = parse(query); } catch (failure) { return { errors: [{ message: failure.message, extensions: { code: "GRAPHQL_PARSE_FAILED" } }] }; }
  for (const { alias, name, args, fields } of parsed.fields) {
    const root = roots[parsed.kind]?.[name];
    try {
      if (!root) throw new Error(`Cannot query field ${name}`);
      for (const [key, input] of Object.entries(args)) {
        const type = root.args?.[key];
        if (!type) throw new Error(`Unknown argument ${key}`);
        if ("variable" in input && parsed.variables[input.variable]?.replace("!", "") !== type) throw new Error(`Variable ${input.variable} is not a ${type}`);
      }
      data[alias] = pick(root.run(Object.fromEntries(Object.entries(args).map(([key, input]) => [key, valueOf(input, variables)]))), fields);
    } catch (failure) {
      errors.push({ message: failure.message, path: [alias], extensions: { code: failure.code || "GRAPHQL_VALIDATION_FAILED" } });
    }
  }
  // Every root field is never null in Buffer: one error empties the whole answer.
  return errors.length ? { data: null, errors } : { data };
}

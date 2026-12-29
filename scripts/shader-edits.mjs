// Edits of a shader's text, for the variants of composite-parts.mjs.
/** Replaces the body of `name` by `stub` at run time, the original kept behind a test that never holds. */
export const cut = (name, stub) => (source) => {
  const signature = new RegExp(`fn ${name}\\(([^)]*)\\)( -> [^{]+)? \\{`);
  const found = source.match(signature);
  if (!found) throw new Error(`no function ${name}`);
  const names = found[1]
    .split(",")
    .map((parameter) => parameter.split(":")[0].trim())
    .filter(Boolean);
  const whole = `fn ${name}Whole(${found[1]})${found[2] ?? ""} {`;
  const wrapper = `fn ${name}(${found[1]})${found[2] ?? ""} {\n  if (F.viewport.x < 0.0) { return ${name}Whole(${names.join(", ")}); }\n  return ${stub};\n}\n`;
  return source.replace(signature, () => wrapper + whole);
};
/** Replaces a text that must be there. */
export const swap = (before, after) => (source) => {
  if (!source.includes(before))
    throw new Error(`not in the shader: ${before.slice(0, 80)}`);
  return source.replace(before, () => after);
};
export const all =
  (...changes) =>
  (source) =>
    changes.reduce((text, change) => change(text), source);

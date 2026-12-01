/**
 * `{{name}}` substitution (SPEC §5). For now only plain variables; request
 * references and built-ins arrive in later issues.
 */

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * Replace every `{{name}}` whose name exists in `vars`, textually. Unknown
 * names are left unchanged so later layers can fill built-ins and request
 * references.
 */
export function renderTemplate(
  text: string,
  vars: Record<string, string>,
): string {
  return text.replace(PLACEHOLDER, (placeholder, rawName: string) => {
    const name = rawName.trim();
    return Object.prototype.hasOwnProperty.call(vars, name)
      ? (vars[name] ?? "")
      : placeholder;
  });
}

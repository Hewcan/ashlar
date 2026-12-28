/** Files that must never reach the remote, whatever the task says. Matched by their name. */
const FORBIDDEN = [
  // .env, .env.production, prod.env… Only the example is public.
  /(^|\/)\.env$|(^|\/)\.env\.(?!example$)[^/]*$|\.env$/,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/,
  /\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)$/,
  /(^|\/)(\.netrc|_netrc|\.git-credentials|\.npmrc|\.pypirc|\.htpasswd)$/,
  /(^|\/)\.(aws|ssh|gnupg)\//,
  /(^|\/)(credentials?|secrets?)(\.(json|ya?ml|toml|ini|xml|txt|properties))?$/,
  /(^|\/)service[-_]?account[^/]*\.json$/,
  // They configure the agent: its hooks and servers would run commands.
  /(^|\/)\.claude(\/|$)/,
  /(^|\/)\.mcp\.json$/,
];

export const isForbidden = (path: string) =>
  FORBIDDEN.some((pattern) => pattern.test(path.toLowerCase()));

const MAX_LISTED = 20;

/** Reason to block the task: names only, never the contents. Null if there is nothing wrong. */
export function forbiddenReason(paths: string[]): string | null {
  const found = [...new Set(paths.filter(isForbidden))].sort();
  if (!found.length) return null;
  // The agent chose the names: they must not break the comment.
  const lines = found
    .slice(0, MAX_LISTED)
    .map((path) => `- \`${path.replace(/[`\p{Cc}]/gu, '?').slice(0, 300)}\``);
  if (found.length > MAX_LISTED) lines.push(`- y ${found.length - MAX_LISTED} más`);
  return (
    `La rama contiene ficheros que no se pueden publicar:\n\n${lines.join('\n')}\n\n` +
    'No se ha subido nada. Quítalos también de los commits de la rama antes de reintentarlo: ' +
    'borrarlos en un commit nuevo no basta.'
  );
}

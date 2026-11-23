/** Returns a list of problems with a response's security headers (empty list = all good). */
export function checkSecurityHeaders(headers: Headers, opts: { https: boolean }): string[] {
  const problems: string[] = [];
  const expectIncludes = (name: string, ...parts: string[]) => {
    const value = headers.get(name);
    if (!value) return void problems.push(`missing ${name}`);
    for (const part of parts) {
      if (!value.includes(part)) problems.push(`${name} should contain "${part}"`);
    }
  };

  expectIncludes(
    "content-security-policy",
    "default-src 'self'",
    "script-src 'self' 'nonce-",
    "'strict-dynamic'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  );
  const csp = headers.get("content-security-policy") ?? "";
  const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? "";
  if (scriptSrc.includes("'unsafe-inline'"))
    problems.push("script-src must not allow 'unsafe-inline'");
  if (opts.https && scriptSrc.includes("'unsafe-eval'")) {
    problems.push("script-src must not allow 'unsafe-eval' in production");
  }
  expectIncludes("strict-transport-security", "max-age=63072000", "includeSubDomains");
  expectIncludes("x-content-type-options", "nosniff");
  expectIncludes("referrer-policy", "no-referrer");
  expectIncludes("x-robots-tag", "noindex", "nofollow", "noarchive");
  expectIncludes("cross-origin-opener-policy", "same-origin");
  expectIncludes("cross-origin-resource-policy", "same-origin");
  expectIncludes("permissions-policy", "geolocation=()", "microphone=()");
  if (headers.get("x-powered-by")) problems.push("x-powered-by must not be sent");
  return problems;
}

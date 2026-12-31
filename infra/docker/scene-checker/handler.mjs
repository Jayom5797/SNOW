/**
 * Snow Studio SceneChecker container Lambda.
 * Runs inside an isolated no-internet VPC (PRIVATE_ISOLATED, no NAT Gateway)
 * to validate generated scene JSON/code structure safely with zero external egress.
 */
export async function handler(event) {
  const code = String(event?.code || '');
  const hasConfig = code.includes('VIDEO_CONFIG');
  const hasScenes = code.includes('SCENES');
  const forbiddenPatterns = [
    /\bprocess\.env\b/,
    /\brequire\s*\(/,
    /\bchild_process\b/,
    /\bfetch\s*\(/,
  ];
  const violations = forbiddenPatterns
    .filter((re) => re.test(code))
    .map((re) => re.source);

  return {
    ok: code.length === 0 ? true : hasConfig && hasScenes && violations.length === 0,
    isolatedVpc: true,
    hasConfig,
    hasScenes,
    violations,
  };
}

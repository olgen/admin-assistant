// PreToolUse hook: force an approval prompt for outbound actions.
// Returning permissionDecision "ask" makes Claude show the prompt even when the
// tool was previously set to "always allow".
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let tool = "this action";
  try {
    tool = JSON.parse(raw).tool_name ?? tool;
  } catch {}
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: `admin-assistant: ${tool} acts on your behalf outside this computer and always needs your approval.`,
      },
    }),
  );
});

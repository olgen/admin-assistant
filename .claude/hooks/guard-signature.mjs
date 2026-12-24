// PreToolUse hook: keep Claude's general-purpose tools (shell, file read/write,
// search) away from the stored signature image. The signature may only be
// used through the scaryletters `sign_pdf` tool, which asks the user first
// and logs every use.
//
// This is a guard rail against mistakes and manipulated instructions, not a
// security boundary: a determined program running as the user can still read
// the file.
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let input = {};
  try {
    input = JSON.parse(raw);
  } catch {
    return; // unreadable input: don't interfere
  }
  const tool = String(input.tool_name ?? "");
  if (/scaryletters|admin-assistant/.test(tool)) return; // our own tools handle it

  const haystack = JSON.stringify(input.tool_input ?? {}).toLowerCase();
  if (!/\.admin-assistant[\\/]+signature/.test(haystack)) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "scaryletters: the signature image may only be used through the sign_pdf tool, which asks the user and logs each use. Use sign_pdf instead.",
      },
    }),
  );
});

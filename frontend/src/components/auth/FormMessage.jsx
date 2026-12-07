// A status line for a form. Errors use role="alert" so a screen reader announces
// them at once; success and info messages use role="status".
export default function FormMessage({ kind = "error", children }) {
  if (!children) return null;
  return (
    <p className={`auth-message auth-message--${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

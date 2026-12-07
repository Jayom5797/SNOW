import { useCallback, useEffect, useState } from "react";
import { backend } from "../lib/backend.js";

// status: "unavailable" (no backend), "loading", "signed-out", "signed-in", "error"
export default function useSession() {
  const [state, setState] = useState(() => ({
    status: backend ? "loading" : "unavailable",
    user: null,
    error: "",
  }));

  const refresh = useCallback(async () => {
    if (!backend) return;
    const { data, error } = await backend.auth.getSession();
    if (error) {
      setState({
        status: "error",
        user: null,
        error: error.status === 0 ? "Can't reach the server." : "Couldn't check your sign-in.",
      });
      return;
    }
    const user = data?.session?.user ?? null;
    setState({ status: user ? "signed-in" : "signed-out", user, error: "" });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    if (!backend) return;
    setState((current) => ({ ...current, status: "loading", error: "" }));
    await backend.auth.signOut();
    await refresh();
  }, [refresh]);

  return { ...state, signOut, retry: refresh };
}

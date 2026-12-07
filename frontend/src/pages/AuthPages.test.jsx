import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import ForgotPasswordPage from "./ForgotPasswordPage.jsx";
import ResetPasswordPage from "./ResetPasswordPage.jsx";
import SignInPage from "./SignInPage.jsx";
import SignUpPage from "./SignUpPage.jsx";
import VerifyEmailPage from "./VerifyEmailPage.jsx";

// The test environment has no backend address, so every page must show the same
// honest "not available" message instead of a form that cannot work.
function render(element, path = "/") {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

describe("auth pages without a backend", () => {
  it.each([
    ["sign in", <SignInPage />],
    ["create account", <SignUpPage />],
    ["forgot password", <ForgotPasswordPage />],
    ["reset password", <ResetPasswordPage />],
    ["verify email", <VerifyEmailPage />],
  ])("%s explains that sign-in is unavailable", (_name, page) => {
    const html = render(page, "/?token=abc");
    expect(html).toContain("Sign-in isn&#x27;t available here");
    expect(html).not.toContain("<form");
    expect(html).toContain('href="/"');
  });
});

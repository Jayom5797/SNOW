import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import DocsSection from "../components/DocsSection.jsx";
import DashboardPage from "./DashboardPage.jsx";
import HelpPage from "./HelpPage.jsx";
import ProfilePage from "./ProfilePage.jsx";
import SettingsPage from "./SettingsPage.jsx";
import TourEditorPage from "./TourEditorPage.jsx";
import ToursPage from "./ToursPage.jsx";

function render(element) {
  return renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);
}

describe("account pages without a backend", () => {
  it.each([
    ["dashboard", <DashboardPage />],
    ["profile", <ProfilePage />],
    ["settings", <SettingsPage />],
    ["tours", <ToursPage />],
    ["tour editor", <TourEditorPage />],
  ])("%s says sign-in is unavailable instead of showing empty data", (_name, page) => {
    const html = render(page);
    expect(html).toContain("Sign-in isn&#x27;t available here");
    expect(html).not.toContain("<form");
  });
});

describe("help page", () => {
  it("lists real questions and links to places that exist", () => {
    const html = render(<HelpPage />);
    expect(html).toContain("The confirmation email didn&#x27;t arrive.");
    expect(html).toContain('href="/forgot-password"');
    expect(html).toContain('href="/settings"');
    expect(html).not.toContain("\u2014");
  });
});

describe("docs section", () => {
  it("has every index target as a real section", () => {
    const html = render(<DocsSection />);
    for (const id of ["docs-tours", "docs-languages", "docs-agents", "docs-status"]) {
      expect(html).toContain(`href="#${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).not.toContain("\u2014");
  });
});

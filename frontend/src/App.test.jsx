import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import HeroActions from "./components/HeroActions.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

describe("CodeTrail shell", () => {
  it("renders the real project links below the hero", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <HeroActions />
      </MemoryRouter>
    );

    expect(html).toContain("View the repository");
    expect(html).toContain("https://github.com/Utsav-Singh-35/CodeTrail");
    expect(html).toContain('href="/404"');
  });

  it("embeds the sinking 404 experience", () => {
    const html = renderToStaticMarkup(<NotFoundPage />);

    expect(html).toContain('src="/404.html"');
    expect(html).toContain("404: This page sank");
  });
});
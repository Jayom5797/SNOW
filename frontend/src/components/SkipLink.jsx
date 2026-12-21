// The first thing a keyboard user reaches on every page: a link past the navigation to the page's own content. It is invisible until it has
// focus. The target is the page's <main id="main">; on a page without one (a screen that is still loading) it simply does nothing.
export default function SkipLink() {
  function skip(event) {
    const main = document.getElementById("main");
    if (!main) return;
    event.preventDefault();
    main.focus({ preventScroll: false });
  }
  return (
    <a href="#main" className="skip-link" onClick={skip}>
      Skip to main content
    </a>
  );
}

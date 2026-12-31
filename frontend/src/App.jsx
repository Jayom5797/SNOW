import { useEffect, useRef } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import TourGuide from "./components/onboarding/TourGuide.jsx";
import SkipLink from "./components/SkipLink.jsx";
import { pageKey } from "./lib/appNav.js";
import DashboardPage from "./pages/DashboardPage.jsx";
import DiagramEditorPage from "./pages/DiagramEditorPage.jsx";
import AgentRunPage from "./pages/AgentRunPage.jsx";
import DiagramsPage from "./pages/DiagramsPage.jsx";
import CreatePage from "./pages/CreatePage.jsx";
import DescribePage from "./pages/DescribePage.jsx";
import StoryPage from "./pages/StoryPage.jsx";
import MakeVideoPage from "./pages/MakeVideoPage.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import HealthPage from "./pages/HealthPage.jsx";
import HelpPage from "./pages/HelpPage.jsx";
import PrivacyPage from "./pages/PrivacyPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import LibraryPage from "./pages/LibraryPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import RepositoryPage from "./pages/RepositoryPage.jsx";
import ResetPasswordPage from "./pages/ResetPasswordPage.jsx";
import StudioPage from "./pages/StudioPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import SignInPage from "./pages/SignInPage.jsx";
import SignUpPage from "./pages/SignUpPage.jsx";

import PublicTourPage from "./pages/PublicTourPage.jsx";
import TourPreviewPage from "./pages/TourPreviewPage.jsx";
import ToursPage from "./pages/ToursPage.jsx";
import VerifyEmailPage from "./pages/VerifyEmailPage.jsx";

// Moves to the top on a page change, or to the element named by the #hash.
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) {
      target.scrollIntoView();
      return;
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

// After a page change, keyboard and screen reader users start at the new page's content, not on the link they pressed (which is gone).
// Choosing a scene of the same tour, or a step of the same video, is not a page change, and a control the person already put focus in
// is left alone.
function RouteFocus() {
  const { pathname } = useLocation();
  const previous = useRef(pageKey(pathname));
  useEffect(() => {
    const key = pageKey(pathname);
    if (key === previous.current) return undefined;
    previous.current = key;
    const frame = requestAnimationFrame(() => {
      const main = document.getElementById("main");
      if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}
export default function App() {
  return (
    <>
      <SkipLink />
      <ScrollToTop />
      <RouteFocus />
      <TourGuide />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/repositories/:id" element={<RepositoryPage />} />
        <Route path="/t/:slug" element={<PublicTourPage />} />
        <Route path="/agent-runs/:jobId" element={<AgentRunPage />} />
        <Route path="/create" element={<CreatePage />} />
        <Route path="/create/:jobId" element={<CreatePage />} />
<Route path="/story" element={<StoryPage />} />
<Route path="/describe" element={<DescribePage />} />
<Route path="/describe/:jobId" element={<DescribePage />} />
        <Route path="/make" element={<MakeVideoPage />} />
        <Route path="/make/:jobId" element={<MakeVideoPage />} />
        <Route path="/library" element={<LibraryPage />} />
          <Route path="/diagrams" element={<DiagramsPage />} />
        <Route path="/diagrams/:id" element={<DiagramEditorPage />} />
        <Route path="/tours" element={<ToursPage />} />
        <Route path="/tours/:id" element={<StudioPage />} />
        <Route path="/tours/:id/preview" element={<TourPreviewPage />} />
        <Route path="/tours/:id/scenes/:key" element={<StudioPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/health" element={<HealthPage />} />
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/404" element={<NotFoundPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}

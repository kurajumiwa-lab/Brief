import { Outlet, useLocation } from "react-router-dom";
import { useCallback, useEffect, Suspense } from "react";
import AppHeader from "./AppHeader";
import MobileTabBar from "./MobileTabBar";
import { SidebarContent } from "./Sidebar";
import { DesktopRail } from "@/components/desktop/WindowsNav";
import Footer from "./Footer";
import Drawer from "@/components/ui/Drawer";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import ErrorBoundary from "@/components/system/ErrorBoundary";
import { PageSpinner } from "@/components/ui/Spinner";
import { useUIStore } from "@/stores/uiStore";

/**
 * The app frame: a sticky network header, a scrolling document body, a
 * thumb-reachable primary tabs on phones, one secondary drawer carrying the
 * long tail of the information architecture — and, on wide screens, the
 * standing WindowsRail that keeps the eight windows one click away, the way a
 * desktop keeps its icons beside the work.
 *
 * Rendered once as a layout route so navigation never remounts the chrome.
 */
export default function Shell() {
  const sectionsOpen = useUIStore((s) => s.mobileSidebarOpen);
  const setSections = useUIStore((s) => s.setMobileSidebar);
  const { pathname } = useLocation();
  const fullBleed = pathname.startsWith("/chat");
  // Stable so the Drawer does not re-run its focus effect on a parent render.
  const closeSections = useCallback(() => setSections(false), [setSections]);

  // Close the sections drawer and return to the top on every navigation.
  useEffect(() => {
    setSections(false);
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }, [pathname, setSections]);

  return (
    <div className="min-h-screen flex bg-surface-1 text-ink-2">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      {/* The desktop's standing rail. Below xl the drawer and the home grid
          carry the windows, so the rail simply does not render its width. */}
      <DesktopRail />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />

        <main
          id="main"
          tabIndex={-1}
          // The tab bar is 64px plus whatever the device reserves for its own
          // navigation gestures. The page padding has to know both, or the last
          // row of content sits under the bar on a phone with a home indicator.
          className={
            fullBleed
              ? "flex-1 min-h-0 pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0"
              : "flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-16"
          }
        >
          <div className={fullBleed ? "h-full" : "container-app py-6"}>
            <ErrorBoundary key={pathname}>
              <Suspense fallback={<PageSpinner />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>

        {!fullBleed && <Footer />}
      </div>

      <MobileTabBar />

      {/* The drawer's own title bar is suppressed: the panel names the
          business in the identity row, and "More" was a heading for a list that
          is already grouped. One title, one close button, both in the content. */}
      <Drawer
        open={sectionsOpen}
        onClose={closeSections}
        side="left"
        width="max-w-xs"
        className="!p-0"
        hideHeader
        // The content draws the bar, so the sheet has to be *named* here — a
        // dialog announced as "Panel" tells a screen-reader user nothing.
        label="Workspace menu"
      >
        <div className="h-full">
          <SidebarContent onNavigate={closeSections} />
        </div>
      </Drawer>

      {/* `OnboardingFlow` used to render here on every screen, opening itself
          until a *business profile* was complete. Joining now ends at /start,
          outside this shell, where a person states why they came and what they
          do today. Nothing about the app is gated on a shop. */}
      <ConfirmDialog />
    </div>
  );
}

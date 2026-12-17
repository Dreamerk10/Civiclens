import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { LogoMark } from "@/components/Logo";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ThemeProvider, useTheme } from "@/lib/theme";
import { isStaff } from "@/lib/utils";
import { AuthPage } from "@/pages/Auth";
import { HomePage } from "@/pages/Home";
import { ReportPage } from "@/pages/Report";
import { ReportsPage } from "@/pages/Reports";
import { ReportDetailPage } from "@/pages/ReportDetail";
import { ProfilePage } from "@/pages/Profile";
import { RewardsPage } from "@/pages/Rewards";

const ConsolePage = lazy(() => import("@/pages/Console").then((m) => ({ default: m.ConsolePage })));

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <LogoMark className="size-14 animate-pulse" />
    </div>
  );
}

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function StaffOnly() {
  const { user } = useAuth();
  return isStaff(user?.role) ? <Outlet /> : <Navigate to="/" replace />;
}

function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster theme={theme} position="top-center" offset={{ top: "calc(env(safe-area-inset-top) + 12px)" }} toastOptions={{ style: { borderRadius: 20, fontFamily: "var(--font-sans)", fontWeight: 600, background: "var(--card)", color: "var(--foreground)", border: "1px solid var(--border)" } }} />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
            <Route element={<Protected />}>
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                <Route path="report" element={<ReportPage />} />
                <Route path="reports" element={<ReportsPage />} />
                <Route path="reports/:id" element={<ReportDetailPage />} />
                <Route path="rewards" element={<RewardsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route element={<StaffOnly />}>
                  <Route path="console" element={<Suspense fallback={<Splash />}><ConsolePage /></Suspense>} />
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <ThemedToaster />
      </AuthProvider>
    </ThemeProvider>
  );
}

import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, LayoutDashboard, ListChecks, Moon, ShieldCheck, Sun, UserRound, type LucideIcon } from "lucide-react";
import { Logo, LogoMark } from "../Logo";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { cn, initials, isStaff } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  staffOnly?: boolean;
  end?: boolean;
}

const ITEMS: NavItem[] = [
  { to: "/", label: "Home", icon: LayoutDashboard, end: true },
  { to: "/reports", label: "Reports", icon: ListChecks },
  { to: "/console", label: "Console", icon: ShieldCheck, staffOnly: true },
  { to: "/profile", label: "Profile", icon: UserRound },
];

function useNavItems() {
  const { user } = useAuth();
  return ITEMS.filter((i) => !i.staffOnly || isStaff(user?.role));
}

function Sidebar() {
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
  const items = useNavItems();
  const navigate = useNavigate();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-card/60 p-4 backdrop-blur lg:flex">
      <Logo className="px-2 pb-6 pt-2" />
      <button
        onClick={() => navigate("/report")}
        className="mb-5 flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-semibold text-primary-foreground transition hover:bg-primary/90 active:scale-[0.98]"
      >
        <Camera className="size-[18px]" /> Report an issue
      </button>
      <nav className="space-y-1">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                "flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                isActive ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )
            }
          >
            <Icon className="size-[18px]" /> {label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto space-y-2">
        <button
          onClick={toggle}
          className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
        {user && (
          <NavLink to="/profile" className="flex items-center gap-3 rounded-xl border p-2.5 transition-colors hover:bg-muted">
            <span className="grid size-9 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">{initials(user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium leading-tight">{user.name}</span>
              <span className="block truncate text-xs capitalize text-muted-foreground">{user.role}</span>
            </span>
          </NavLink>
        )}
      </div>
    </aside>
  );
}

function BottomNav() {
  const items = useNavItems();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const left = items.slice(0, 2);
  const right = items.slice(2);
  const tab = ({ to, label, icon: Icon, end }: NavItem) => (
    <NavLink key={to} to={to} end={end} className="relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium">
      {({ isActive }) => (
        <>
          {isActive && <motion.span layoutId="tab-dot" className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />}
          <Icon className={cn("size-[22px] transition-colors", isActive ? "text-primary" : "text-muted-foreground")} strokeWidth={isActive ? 2.3 : 1.9} />
          <span className={isActive ? "text-primary" : "text-muted-foreground"}>{label}</span>
        </>
      )}
    </NavLink>
  );
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/90 pb-safe backdrop-blur-xl lg:hidden" aria-label="Primary">
      <div className="mx-auto flex max-w-xl items-end px-2">
        {left.map(tab)}
        <div className="flex flex-1 justify-center">
          <motion.button
            whileTap={{ scale: 0.92 }}
            onClick={() => navigate("/report")}
            aria-label="Report an issue"
            className={cn(
              "-mt-5 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25 ring-4 ring-background",
              pathname === "/report" && "opacity-0",
            )}
          >
            <Camera className="size-6" />
          </motion.button>
        </div>
        {right.map(tab)}
      </div>
    </nav>
  );
}

function TopBar() {
  const { theme, toggle } = useTheme();
  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 pt-safe backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-8" />
          <span className="font-display text-[17px] font-bold tracking-tight">CivicLens</span>
        </div>
        <button onClick={toggle} aria-label="Toggle theme" className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-muted">
          {theme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
      </div>
    </header>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  // The capture flow is full-screen on phones: hide chrome so the camera step has room.
  const immersive = pathname === "/report";
  return (
    <div className="min-h-dvh">
      <Sidebar />
      {!immersive && <TopBar />}
      <main className={cn("lg:pl-64", !immersive && "pb-28 lg:pb-10", immersive && "pt-safe")}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="mx-auto w-full max-w-xl px-4 py-5 lg:max-w-6xl lg:px-8 lg:py-8"
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
      {!immersive && <BottomNav />}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-[26px] font-bold leading-tight lg:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

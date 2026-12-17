import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Award, Camera, LayoutDashboard, ListChecks, Moon, ShieldCheck, Sun, UserRound, type LucideIcon } from "lucide-react";
import { Logo, LogoMark, Wordmark } from "../Logo";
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
  { to: "/rewards", label: "Rewards", icon: Award },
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
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r bg-background/80 p-5 backdrop-blur-xl lg:flex">
      <Logo className="px-1 pb-8 pt-1" />
      <button
        onClick={() => navigate("/report")}
        className="bg-hero group relative mb-7 flex h-14 items-center justify-between overflow-hidden rounded-full pl-6 pr-2 text-[15px] font-bold text-white shadow-lg shadow-teal-700/30 transition active:scale-[0.98]"
      >
        <span>Report an issue</span>
        <span className="glass grid size-10 place-items-center rounded-full transition-transform group-hover:rotate-12">
          <Camera className="size-[18px]" />
        </span>
      </button>

      <p className="eyebrow mb-2 px-3">Menu</p>
      <nav className="space-y-1">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                "relative flex h-11 items-center gap-3 rounded-2xl px-3.5 text-sm font-semibold transition-colors",
                isActive ? "text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="side-active" className="absolute inset-0 rounded-2xl bg-primary-soft" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                {isActive && <motion.span layoutId="side-bar" className="absolute -left-5 h-5 w-1 rounded-r-full bg-signal" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                <Icon className={cn("relative size-[18px]", isActive && "text-primary")} strokeWidth={isActive ? 2.4 : 2} />
                <span className="relative">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto space-y-2">
        <button
          onClick={toggle}
          className="flex h-11 w-full items-center gap-3 rounded-2xl px-3.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
        {user && (
          <NavLink to="/profile" className="flex items-center gap-3 rounded-3xl border bg-card p-3 transition-colors hover:border-foreground/30">
            <span className="grid size-10 place-items-center rounded-full bg-gradient-to-br from-teal-400 to-teal-700 font-display text-sm font-extrabold text-white">{initials(user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold leading-tight">{user.name}</span>
              <span className="eyebrow block truncate !text-[10px]">{user.role}</span>
            </span>
          </NavLink>
        )}
      </div>
    </aside>
  );
}

function Dock() {
  const items = useNavItems();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const left = items.slice(0, 2);
  const right = items.slice(2);
  const tab = ({ to, label, icon: Icon, end }: NavItem) => (
    <NavLink key={to} to={to} end={end} className="relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1">
      {({ isActive }) => (
        <>
          {isActive && <motion.span layoutId="dock-pill" className="absolute inset-x-0.5 inset-y-1 rounded-full bg-primary-soft" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
          <Icon className={cn("relative size-[20px] transition-colors", isActive ? "text-primary" : "text-muted-foreground")} strokeWidth={isActive ? 2.4 : 1.9} />
          <span className={cn("relative truncate text-[10px] font-semibold tracking-wide", isActive ? "text-primary" : "text-muted-foreground")}>{label}</span>
        </>
      )}
    </NavLink>
  );
  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-safe lg:hidden" aria-label="Primary">
      <div className="pointer-events-auto mx-auto mb-3 flex max-w-sm items-center rounded-full border border-white/10 bg-card/75 px-1.5 py-1.5 shadow-2xl shadow-teal-950/40 backdrop-blur-2xl">
        {left.map(tab)}
        <div className="flex w-[76px] justify-center">
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate("/report")}
            aria-label="Report an issue"
            className={cn("bg-hero grid size-14 place-items-center rounded-full text-white shadow-lg shadow-teal-500/40 ring-4 ring-background transition-opacity", pathname === "/report" && "opacity-0")}
          >
            <Camera className="size-6" strokeWidth={2.3} />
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
    <header className="sticky top-0 z-30 bg-background/75 pt-safe backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-5">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-8" />
          <Wordmark />
        </div>
        <button onClick={toggle} aria-label="Toggle theme" className="grid size-10 place-items-center rounded-full border bg-card text-muted-foreground transition-colors hover:text-foreground">
          {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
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
      <main className={cn("lg:pl-72", !immersive && "pb-32 lg:pb-10", immersive && "pt-safe")}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto w-full max-w-xl px-5 py-5 lg:max-w-6xl lg:px-10 lg:py-10"
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
      {!immersive && <Dock />}
    </div>
  );
}

export function PageHeader({ title, subtitle, eyebrow, action }: { title: string; subtitle?: string; eyebrow?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow mb-2 flex items-center gap-2"><span className="size-1.5 rounded-full bg-primary shadow-[0_0_10px_rgb(var(--glow))]" />{eyebrow}</p>}
        <h1 className="font-display text-[38px] font-extrabold leading-[0.98] tracking-tight lg:text-5xl">{title}</h1>
        {subtitle && <p className="mt-2.5 text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

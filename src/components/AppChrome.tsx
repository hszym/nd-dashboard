"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { setViewAs } from "@/app/actions/view-as";
import { roleLabel } from "@/lib/auth";
import { useViewer } from "@/lib/viewer";
import SettingsMenu from "./SettingsMenu";
import TasksLink from "./TasksLink";
import LogoutButton from "./LogoutButton";
import ViewAsPicker from "./ViewAsPicker";

/**
 * Phones: home ("/") and a deal page have no top bar, just a small floating glass pill;
 * other pages get a slim bar with a way back home. Desktop (lg): a left sidebar instead.
 */
export default function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { caps, role } = useViewer();
  const isHome = pathname === "/";
  // A single deal page (/cases/<slug>) shares home's dark glass look; the
  // create/track forms stay on the light layout.
  const isDeal = /^\/cases\/[^/]+\/?$/.test(pathname) && pathname !== "/cases/new";
  const immersive = isHome || isDeal;

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden lg:flex-row">
      <Sidebar pathname={pathname} />

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <ViewAsBanner />

        {/* Phone / tablet chrome */}
        {immersive ? (
          <div className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 flex items-center gap-3 rounded-full glass py-1 pl-4 pr-1.5 text-xs text-slate-800 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.35)] lg:hidden">
            {isDeal && (
              <Link href="/" className="font-medium hover:text-slate-500">
                ← All deals
              </Link>
            )}
            {caps.seesTasks && <TasksLink />}
            <Link href="/meetings" className="font-medium hover:text-slate-500">
              Meetings
            </Link>
            {role === "sales" && (
              <Link href="/investors" className="font-medium hover:text-slate-500">
                My investors
              </Link>
            )}
            <SettingsMenu />
          </div>
        ) : (
          <header className="relative z-10 border-b border-slate-200/60 bg-white/75 pt-[env(safe-area-inset-top)] backdrop-blur-xl lg:hidden">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
              <Link
                href="/"
                className="flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900"
              >
                <span aria-hidden>←</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-[10px] font-semibold text-white">
                  ND
                </span>
              </Link>
              <nav className="flex items-center gap-4 text-sm">
                {caps.seesTasks && <TasksLink className="text-slate-700" />}
                <SettingsMenu />
              </nav>
            </div>
          </header>
        )}

        <main
          className={`mx-auto w-full flex-1 ${
            isHome
              ? "flex flex-col justify-center px-0 pb-16 pt-[max(3rem,calc(env(safe-area-inset-top)+2rem))] lg:justify-start lg:py-10"
              : isDeal
                ? "px-0 pb-16 pt-[max(4.75rem,calc(env(safe-area-inset-top)+3.75rem))] lg:pt-8"
                : "max-w-6xl px-6 py-8 lg:px-10"
          }`}
        >
          {children}
        </main>

        {!immersive && (
          <footer className="relative z-10 border-t border-slate-200/60 bg-white/60 py-4 text-center text-xs text-slate-500 backdrop-blur-xl">
            Internal tool — not for external distribution
          </footer>
        )}
      </div>
    </div>
  );
}

/** Desktop navigation: always visible on wide screens, hidden on phones. */
function Sidebar({ pathname }: { pathname: string }) {
  const { caps, role, realRole, viewingAs } = useViewer();
  const item = (href: string, label: React.ReactNode, active: boolean) => (
    <Link
      href={href}
      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
        active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-white/70"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <aside className="sticky top-0 z-20 hidden h-screen w-56 shrink-0 flex-col gap-1 border-r border-white/40 bg-white/40 p-4 backdrop-blur-2xl lg:flex">
      <Link href="/" className="mb-6 flex items-center gap-2 px-2 text-sm font-semibold text-slate-900">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-[11px] font-semibold text-white">
          ND
        </span>
        Deal dashboard
      </Link>
      {item("/", "Deals", pathname === "/" || pathname.startsWith("/cases/"))}
      {item("/investors", role === "sales" ? "My investors" : "Investors", pathname.startsWith("/investors"))}
      {item("/meetings", "Meetings", pathname.startsWith("/meetings") || pathname.startsWith("/followups"))}
      {caps.seesTasks && (
        <div className={pathname.startsWith("/tasks") ? "rounded-xl bg-slate-900 px-3 py-2 text-sm text-white" : "rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-white/70"}>
          <TasksLink />
        </div>
      )}
      {caps.canManageUsers && item("/users", "Users", pathname.startsWith("/users"))}

      <div className="mt-auto space-y-1 border-t border-slate-900/10 pt-4">
        <p className="px-3 text-[11px] font-medium uppercase tracking-wide text-slate-400">
          {viewingAs ? `Viewing as ${roleLabel(role)}` : roleLabel(realRole)}
        </p>
        {item("/account", "Account", pathname.startsWith("/account"))}
        {caps.seesTasks && item("/tokens", "API tokens", pathname.startsWith("/tokens"))}
        <ViewAsPicker className="px-1 py-1" />
        <LogoutButton className="block w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-white/70" />
      </div>
    </aside>
  );
}

/** While previewing another role: a strip on every page with a way out. */
function ViewAsBanner() {
  const { viewingAs, role, realRole } = useViewer();
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!viewingAs) return null;
  return (
    <div className="relative z-30 flex items-center justify-center gap-3 bg-amber-400 px-4 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] text-xs font-medium text-amber-950">
      Viewing as {roleLabel(role)}: a preview. Your own {roleLabel(realRole)} access still applies to changes.
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await setViewAs(null);
            router.refresh();
          })
        }
        className="rounded-full bg-amber-950 px-3 py-0.5 text-amber-50 hover:bg-amber-900 disabled:opacity-50"
      >
        {pending ? "…" : "Exit"}
      </button>
    </div>
  );
}

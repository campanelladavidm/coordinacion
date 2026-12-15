"use client";

import { Suspense, ViewTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";

function ActiveWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isCalendar = pathname === "/";

  return (
    <div className={`workspace${isCalendar ? " is-calendar-workspace" : ""}`}>
      <ViewTransition key={pathname} name="app-page" share="auto" enter="auto" default="none">
        <main className="main-content">{children}</main>
      </ViewTransition>
    </div>
  );
}

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="workspace"><main className="main-content">{children}</main></div>}>
      <ActiveWorkspace>{children}</ActiveWorkspace>
    </Suspense>
  );
}

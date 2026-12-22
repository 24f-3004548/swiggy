"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, EyeOff, Repeat, UsersRound } from "lucide-react";
import { RequireHub } from "@/components/marketplace/require-hub";
import { ConfirmDialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/social/confirm-dialog";
import { formatDateTime, memberLabel } from "@/components/social/format";
import { ReportButton, ReportDialog, type ReportTarget } from "@/components/social/report-dialog";
import { accessPanel, SocialGate, SocialHeader } from "@/components/social/social-gate";
import { errorText, SocialProvider, useSocial } from "@/components/social/social-provider";
import { useSocialResource } from "@/components/social/use-social-resource";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { newRequestId } from "@/lib/client/social-api";
import type { RelatedLink } from "@/lib/client/social-types";

function CircleSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading circle" className="motion-safe:animate-pulse">
      <div className="h-5 w-24 rounded bg-surface" />
      <div className="mt-4 h-10 w-64 max-w-full rounded-lg bg-surface" />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <div className="h-40 rounded-2xl bg-surface" />
        <div className="h-40 rounded-2xl bg-surface" />
        <div className="h-40 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}

const backLink = (
  <Link href="/circles" className="mb-3 inline-flex h-11 items-center gap-1 text-[15px] font-medium text-secondary hover:text-foreground">
    <ChevronLeft aria-hidden="true" className="size-4" />
    All circles
  </Link>
);

export function CircleDetailView({ id }: { id: string }) {
  return (
    <SocialProvider>
      <RequireHub fallback={<CircleSkeleton />}>
        {() => (
          <SocialGate feature="Food Circles" headingLevel={1} skeleton={<CircleSkeleton />}>
            {() => <CircleDetail id={id} />}
          </SocialGate>
        )}
      </RequireHub>
    </SocialProvider>
  );
}

type Action = "join" | "leave" | "hide" | "unhide";

function CircleDetail({ id }: { id: string }) {
  const { adapter, scope } = useSocial();
  const { state, reload, set } = useSocialResource(adapter, scope, `circle:${id}`, (a) => a.getCircle(id));
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const busyRef = useRef(false);
  const requestRef = useRef<{ action: Action; id: string } | null>(null);

  if (state.status === "loading") return <CircleSkeleton />;
  if (state.status === "error") {
    const access = accessPanel(state, "Food Circles", 1);
    if (access) return access;
    return state.code === 404 ? (
      <StatePanel
        headingLevel={1}
        title="This circle isn't available"
        body="It may belong to another hub."
        action={{ label: "See all circles", href: "/circles" }}
      />
    ) : (
      <StatePanel
        tone="error"
        headingLevel={1}
        title="Couldn't load this circle"
        body={state.message}
        action={{ label: "Try again", onClick: reload }}
        secondary={{ label: "All circles", href: "/circles" }}
      />
    );
  }

  const { circle, related } = state.data;

  const run = async (action: Action) => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusy(action);
    setError(null);
    if (requestRef.current?.action !== action) requestRef.current = { action, id: newRequestId() };
    const requestId = requestRef.current.id;
    try {
      const next =
        action === "join"
          ? await adapter.joinCircle(circle.id, { requestId })
          : action === "leave"
            ? await adapter.leaveCircle(circle.id, { requestId })
            : await adapter.hideCircle(circle.id, { hidden: action === "hide", requestId });
      requestRef.current = null;
      set(next);
      setConfirmLeave(false);
      setAnnouncement(
        action === "join"
          ? `You joined ${circle.name}.`
          : action === "leave"
            ? `You left ${circle.name}.`
            : action === "hide"
              ? `${circle.name} is hidden from discovery.`
              : `${circle.name} is visible again.`,
      );
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 403)) requestRef.current = null;
      setError(errorText(err, "Couldn't update. Try again."));
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) reload();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const sections: { id: string; title: string; icon: typeof Repeat; links: RelatedLink[] }[] = [
    { id: "circle-events", title: "Meals and events", icon: CalendarClock, links: related.events },
    { id: "circle-pools", title: "Pools", icon: UsersRound, links: related.pools },
    { id: "circle-routines", title: "Routines and places", icon: Repeat, links: related.routines },
  ];
  const nonEmpty = sections.filter((s) => s.links.length > 0);

  return (
    <div className="space-y-8 pb-10">
      <SocialHeader back={backLink} title={circle.name} intro={circle.description} />
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <section aria-labelledby="circle-membership" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border p-5">
        <div>
          <h2 id="circle-membership" className="text-lg font-semibold">
            {circle.hidden ? "Hidden from discovery" : circle.joined ? "You're a member" : "Membership is optional"}
          </h2>
          <p className="mt-1 text-[15px] text-secondary">
            {memberLabel(circle.memberCount)}. Members are never listed by name.
          </p>
          {error && !confirmLeave ? (
            <p role="alert" className="mt-2 text-sm font-medium text-error">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {circle.joined ? (
            <button type="button" onClick={() => setConfirmLeave(true)} disabled={busy !== null} className={SECONDARY_BUTTON}>
              Leave circle
            </button>
          ) : (
            <button type="button" onClick={() => void run("join")} disabled={busy !== null} aria-busy={busy === "join"} className={PRIMARY_BUTTON}>
              {busy === "join" ? "Joining…" : "Join circle"}
            </button>
          )}
          {circle.hidden ? (
            <button type="button" onClick={() => void run("unhide")} disabled={busy !== null} className={SECONDARY_BUTTON}>
              Show in discovery
            </button>
          ) : (
            <button type="button" onClick={() => void run("hide")} disabled={busy !== null} className={SECONDARY_BUTTON}>
              <EyeOff aria-hidden="true" className="size-4" />
              Hide circle
            </button>
          )}
          <ReportButton target={{ type: "circle", id: circle.id, label: circle.name }} onOpen={setReportTarget} />
        </div>
      </section>

      {nonEmpty.length === 0 ? (
        <StatePanel title="Nothing suggested yet" body="This circle has no meals, pools or routines at your hub right now." action={{ label: "Explore food", href: "/explore" }} />
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          {nonEmpty.map((s) => (
            <section key={s.id} aria-labelledby={s.id}>
              <h2 id={s.id} className="flex items-center gap-2 text-xl font-semibold tracking-tight">
                <s.icon aria-hidden="true" className="size-5 text-secondary" />
                {s.title}
              </h2>
              <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
                {s.links.map((link) => (
                  <li key={link.id}>
                    <Link href={link.href} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-elevated">
                      <span className="min-w-0">
                        <span className="block text-[15px] font-medium">{link.title}</span>
                        {link.detail || link.startsAt ? (
                          <span className="block text-sm text-secondary">
                            {[link.detail, link.startsAt ? formatDateTime(link.startsAt) : null].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="text-sm text-secondary">Suggestions are optional. Ordering works the same whether or not you join.</p>

      <ConfirmDialog
        open={confirmLeave}
        title={`Leave ${circle.name}?`}
        body="You'll stop seeing its suggestions highlighted. You can join again any time."
        confirmLabel="Leave circle"
        cancelLabel="Stay"
        destructive
        busy={busy === "leave"}
        error={confirmLeave ? error : null}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => void run("leave")}
      />
      <ReportDialog target={reportTarget} adapter={adapter} onClose={() => setReportTarget(null)} />
    </div>
  );
}

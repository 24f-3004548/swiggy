"use client";

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { buttonClass } from "@/components/ops/ops-dialog";
import { OpsFrame } from "@/components/ops/ops-frame";
import { AdminOpsNav } from "./ops-nav";

/**
 * Admins don't review reports here. Moderation is its own tool at /moderation
 * with its own role checks, so this page explains the boundary and links out
 * instead of showing private report contents.
 */
export function ModerationLinkView() {
  return (
    <OpsFrame
      area="moderation"
      defaultRole="admin"
      demoRoles={["admin", "moderator", "ambassador", "student"]}
      allowedRoles={["admin", "moderator"]}
      title="Moderation"
      description="Reports about meetups, Open Seat and Food Circles go to trained moderators."
      path="/admin/moderation-link"
      nav={<AdminOpsNav />}
    >
      {() => (
          <section aria-labelledby="mod-title" className="max-w-2xl rounded-2xl border border-border p-6">
            <ShieldCheck aria-hidden="true" className="size-6" />
            <h2 id="mod-title" className="mt-3 text-xl font-semibold tracking-tight">
              Reports are reviewed in the moderation queue
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-secondary">
              Report details stay in the moderation queue, where access is limited to moderators and campus admins. The
              queue checks your role itself; this page only points you there.
            </p>
            <Link href="/moderation" className={`${buttonClass.primary} mt-4`}>
              Open safety reports
            </Link>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-[15px]">
              <li>Moderator roles are assigned by the platform team, not from this dashboard.</li>
              <li>
                Escalate operational issues at a hub through{" "}
                <Link href="/admin/incidents" className="underline underline-offset-4">
                  Incidents
                </Link>
                .
              </li>
            </ul>
          </section>
      )}
    </OpsFrame>
  );
}

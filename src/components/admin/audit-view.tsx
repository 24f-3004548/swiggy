"use client";

import { useCallback } from "react";
import { OpsFrame } from "@/components/ops/ops-frame";
import { OpsTable } from "@/components/ops/ops-table";
import type { OpsAdapter } from "@/lib/client/ops-api";
import type { AuditRow, ListQuery } from "@/lib/client/ops-types";
import { ADMIN_DEMO_ROLES } from "./admin-resource-view";
import { formatWhen } from "./admin-resources";
import { describeChange } from "./change-history";
import { AdminOpsNav } from "./ops-nav";

const ENTITIES = [
  { value: "campuses", label: "Campuses" },
  { value: "hubs", label: "Hubs" },
  { value: "restaurants", label: "Restaurants" },
  { value: "fee-rules", label: "Fee rules" },
  { value: "flags", label: "Feature flags" },
  { value: "capacity", label: "Capacity" },
  { value: "incidents", label: "Incidents" },
  { value: "bag", label: "Hub bags" },
  { value: "vendor_menu", label: "Vendor menu" },
  { value: "vendor_order", label: "Vendor batches" },
  { value: "onboarding", label: "Onboarding" },
];

export function AuditView() {
  return (
    <OpsFrame
      area="admin"
      defaultRole="admin"
      demoRoles={[...ADMIN_DEMO_ROLES]}
      allowedRoles={["admin"]}
      title="Audit log"
      description="Every operational change, recorded by role. No names, emails or pickup codes."
      path="/admin/audit"
      nav={<AdminOpsNav />}
    >
      {(ops) => <AuditTable adapter={ops.adapter} sourceKey={ops.key} />}
    </OpsFrame>
  );
}

type Row = AuditRow & { version: number };

function AuditTable({ adapter, sourceKey }: { adapter: OpsAdapter; sourceKey: string }) {
  const fetchPage = useCallback(
    async (q: ListQuery) => {
      const page = await adapter.admin.audit(q);
      return { ...page, items: page.items.map((r) => ({ ...r, version: 0 })) as Row[] };
    },
    [adapter],
  );
  return (
    <OpsTable<Row>
      caption="Audit log"
      sourceKey={sourceKey}
      fetchPage={fetchPage}
      rowName={(r) => formatWhen(r.at)}
      rowHeaderLabel="When"
      rowHeaderKey="at"
      columns={[
        { key: "actor", label: "Role", sortable: true },
        { key: "action", label: "Action", sortable: true },
        { key: "entity", label: "Record", sortable: true, render: (r) => `${ENTITIES.find((e) => e.value === r.entity)?.label ?? r.entity} · ${r.entityId}` },
        { key: "change", label: "Change", render: (r) => <span className="text-secondary">{describeChange(r)}</span> },
      ]}
      statuses={ENTITIES}
      statusLabel="Record type"
      searchLabel="Search the log"
      emptyTitle="No changes recorded yet"
      emptyBody="Edits to campuses, hubs, fees, flags, capacity and incidents appear here."
      path="/admin/audit"
      what="the audit log"
      pageSize={15}
    />
  );
}

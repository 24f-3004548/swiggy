import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { callRpc } from "./rpc";
import type { OpsRole, OpsScope } from "./types";

const OPERATOR_ROLES: readonly OpsRole[] = ["admin", "moderator", "ambassador", "vendor", "staff"];

const myRolesSchema = z.object({
  roles: z.array(z.enum(["admin", "ambassador", "staff", "vendor", "moderator"])),
  campusIds: z.array(z.string()),
  hubIds: z.array(z.string()),
  restaurantIds: z.array(z.string()),
});

type MyRoles = z.infer<typeof myRolesSchema>;

const NO_ROLES: MyRoles = { roles: [], campusIds: [], hubIds: [], restaurantIds: [] };

export type Access = { role: OpsRole; roles: OpsRole[]; scope: OpsScope | null };

/**
 * Roles and scope for the session. Operator roles come only from
 * server-controlled assignments (public.my_roles). app_metadata.role = "admin"
 * (also server-controlled) marks a platform analytics administrator.
 * user_metadata is never read.
 */
export async function fetchAccess(supabase: QuadSupabaseClient, user: User): Promise<Access> {
  const parsed = myRolesSchema.safeParse(await callRpc<unknown>(supabase, "my_roles", {}));
  // An unexpected shape grants nothing beyond the student role.
  return accessFrom(parsed.success ? parsed.data : NO_ROLES, user.app_metadata?.role === "admin");
}

export function accessFrom(assigned: MyRoles, platformAdmin: boolean): Access {
  const held = new Set<OpsRole>(assigned.roles.filter((role) => OPERATOR_ROLES.includes(role)));
  if (platformAdmin) held.add("admin");
  const roles = OPERATOR_ROLES.filter((role) => held.has(role));
  return {
    role: roles[0] ?? "student",
    roles: ["student", ...roles],
    scope:
      roles.length === 0
        ? null
        : { campusIds: assigned.campusIds, hubIds: assigned.hubIds, restaurantIds: assigned.restaurantIds },
  };
}

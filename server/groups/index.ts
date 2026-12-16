import { courseGroups, groupMembers } from "@db/schema";
import { hasDatabaseError, isUniqueViolation } from "@server/errors";
import type { CourseGroup, GroupDirectory } from "@shared/courseGroups";
import { and, db, eq, sql } from "void/db";

import { userTable } from "../../.void/better-auth-schema";

export const rosterStudent = sql`${userTable.deleted} = 0 AND COALESCE(${userTable.role}, 'user') != 'admin'`;

function isGroupConflict(error: unknown) {
  return isUniqueViolation(error) || hasDatabaseError(error, "group_name_conflict");
}

export function membershipGroup(userId: string | typeof userTable.id) {
  return sql`(SELECT ${groupMembers.groupId} FROM ${groupMembers} WHERE ${groupMembers.userId} = ${userId})`;
}

export async function memberGroupId(userId: string) {
  const row = await db.get<{ id: string | null }>(sql`SELECT ${membershipGroup(userId)} AS id`);
  return row?.id ?? null;
}

export async function listGroups(actorId: string, isAdmin: boolean): Promise<GroupDirectory> {
  const [rows, [totals]] = await db.batch([
    db
      .select({
        id: courseGroups.id,
        name: courseGroups.name,
        // D1 batch results are keyed by column name. Keep both pairs of id/name distinct.
        memberId: sql<string | null>`${userTable.id}`.as("member_id"),
        memberName: sql<string | null>`${userTable.name}`.as("member_name"),
      })
      .from(courseGroups)
      .leftJoin(groupMembers, eq(groupMembers.groupId, courseGroups.id))
      .leftJoin(userTable, and(eq(groupMembers.userId, userTable.id), rosterStudent))
      .where(isAdmin ? undefined : sql`${userTable.id} IS NOT NULL`)
      .orderBy(courseGroups.name, courseGroups.id, userTable.name, userTable.id),
    db
      .select({ studentCount: sql<number>`COUNT(*)` })
      .from(userTable)
      .where(rosterStudent),
  ]);
  const groups = new Map<string, CourseGroup>();
  let myGroupId: string | null = null;
  for (const row of rows) {
    const group = groups.get(row.id) ?? { id: row.id, name: row.name, members: [] };
    if (row.memberId && row.memberName !== null)
      group.members.push({ id: row.memberId, name: row.memberName });
    if (row.memberId === actorId) myGroupId = row.id;
    groups.set(row.id, group);
  }
  return { groups: [...groups.values()], myGroupId, studentCount: totals.studentCount };
}

export async function enterGroup(userId: string, target: { name: string } | { groupId: string }) {
  try {
    if ("name" in target) {
      const id = "group-" + crypto.randomUUID();
      await db.batch([
        db.insert(courseGroups).values({ id, name: target.name }),
        db.insert(groupMembers).values({ userId, groupId: id }),
      ]);
    } else {
      // Check and join in one statement so a stale request cannot revive a disbanded group.
      const joined = await db
        .insert(groupMembers)
        .select(sql`SELECT ${userId}, id FROM active_course_group WHERE id = ${target.groupId}`)
        .returning({ userId: groupMembers.userId });
      if (!joined.length) return "missing";
    }
    return "ok";
  } catch (error) {
    if (isGroupConflict(error)) return "conflict";
    throw error;
  }
}

export async function renameGroup(
  groupId: string,
  name: string,
): Promise<"ok" | "missing" | "conflict"> {
  try {
    const updated = await db
      .update(courseGroups)
      .set({ name })
      .where(eq(courseGroups.id, groupId))
      .returning({ id: courseGroups.id });
    return updated.length > 0 ? "ok" : "missing";
  } catch (error) {
    if (isGroupConflict(error)) return "conflict";
    throw error;
  }
}

export async function deleteGroup(groupId: string): Promise<boolean> {
  const deleted = await db
    .delete(courseGroups)
    .where(eq(courseGroups.id, groupId))
    .returning({ id: courseGroups.id });
  return deleted.length > 0;
}

export function leaveGroup(userId: string, groupId: string) {
  return db
    .delete(groupMembers)
    .where(and(eq(groupMembers.userId, userId), eq(groupMembers.groupId, groupId)));
}

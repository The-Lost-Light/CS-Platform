import { courseGroups, groupMembers } from "@db/schema";
import { isUniqueViolation } from "@server/errors";
import type { CourseGroup, GroupDirectory } from "@shared/courseGroups";
import { and, db, eq, sql } from "void/db";

import { userTable } from "../../.void/better-auth-schema";

export function membershipGroup(userId: string | typeof userTable.id) {
  return sql`(SELECT ${groupMembers.groupId} FROM ${groupMembers} WHERE ${groupMembers.userId} = ${userId})`;
}

export async function memberGroupId(userId: string) {
  const row = await db.get<{ id: string | null }>(sql`SELECT ${membershipGroup(userId)} AS id`);
  return row?.id ?? null;
}

export async function listGroups(actorId: string): Promise<GroupDirectory> {
  const rows = await db
    .select({
      id: courseGroups.id,
      name: courseGroups.name,
      memberId: userTable.id,
      memberName: userTable.name,
    })
    .from(courseGroups)
    .leftJoin(groupMembers, eq(groupMembers.groupId, courseGroups.id))
    .leftJoin(
      userTable,
      and(
        eq(groupMembers.userId, userTable.id),
        eq(userTable.deleted, false),
        sql`COALESCE(${userTable.role}, 'user') != 'admin'`,
      ),
    )
    .orderBy(courseGroups.name, userTable.name, userTable.id);
  const groups = new Map<string, CourseGroup>();
  let myGroupId: string | null = null;
  for (const row of rows) {
    const group = groups.get(row.id) ?? { id: row.id, name: row.name, members: [] };
    if (row.memberId && row.memberName !== null)
      group.members.push({ id: row.memberId, name: row.memberName });
    if (row.memberId === actorId) myGroupId = row.id;
    groups.set(row.id, group);
  }
  return { groups: [...groups.values()], myGroupId };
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
      const found = await db.get(
        sql`SELECT 1 FROM ${courseGroups} WHERE ${courseGroups.id} = ${target.groupId}`,
      );
      if (!found) return "missing";
      await db.insert(groupMembers).values({ userId, groupId: target.groupId });
    }
    return "ok";
  } catch (error) {
    if (isUniqueViolation(error)) return "conflict";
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
    if (isUniqueViolation(error)) return "conflict";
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

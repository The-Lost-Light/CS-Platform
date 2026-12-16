export const GROUP_NAME_LIMIT = 60;

export interface CourseGroup {
  id: string;
  name: string;
  members: { id: string; name: string }[];
}

export interface GroupDirectory {
  myGroupId: string | null;
  groups: CourseGroup[];
  studentCount: number;
}

export interface GroupSummary {
  groupCount: number;
  memberCount: number;
  myGroup: CourseGroup | null;
}

export const EMPTY_GROUP_SUMMARY: GroupSummary = {
  groupCount: 0,
  memberCount: 0,
  myGroup: null,
};

export function summarizeGroupDirectory(directory: GroupDirectory): GroupSummary {
  let memberCount = 0;
  let myGroup: CourseGroup | null = null;
  for (const group of directory.groups) {
    memberCount += group.members.length;
    if (directory.myGroupId && group.id === directory.myGroupId) {
      myGroup = group;
    }
  }
  return {
    groupCount: directory.groups.length,
    memberCount,
    myGroup,
  };
}

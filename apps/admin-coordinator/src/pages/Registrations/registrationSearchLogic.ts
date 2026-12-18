export interface RegistrationMatchParams {
  searchQuery?: string;
  eventFilter?: string;
  subEventFilter?: string;
  statusFilter?: string;
  typeFilter?: string;
  attendanceFilter?: string;
  dateFilter?: string;
  sectionFilter?: string;
}

export interface RegistrationMatchHelpers {
  resolveTeamData: (reg: any) => { team: any; members: any[] };
  resolveMemberDetails: (member: any, reg: any) => {
    name: string;
    rollNumber: string;
    department: string;
    section?: string | null;
    year?: number | string;
    college: string;
    manualToken: string;
    phone?: string;
    email?: string;
  };
  hasRegistrationAttended: (reg: any) => boolean;
  getLocalDayTimestampBounds: (dateStr: string) => { localStart: Date; localNext: Date };
  events?: Array<{ id: string; name: string }>;
}

export function matchRegistration(
  reg: any,
  params: RegistrationMatchParams,
  helpers: RegistrationMatchHelpers
): boolean {
  const {
    searchQuery = '',
    eventFilter = 'ALL',
    subEventFilter = 'ALL',
    statusFilter = 'ALL',
    typeFilter = 'ALL',
    attendanceFilter = 'ALL',
    dateFilter = '',
    sectionFilter = 'ALL',
  } = params;

  const {
    resolveTeamData,
    resolveMemberDetails,
    hasRegistrationAttended,
    getLocalDayTimestampBounds,
    events = [],
  } = helpers;

  const sub = reg.sub_events;
  const { team, members } = resolveTeamData(reg);
  const leaderMember = members.find((m: any) => m.is_leader) || members[0];
  const leaderDetails = resolveMemberDetails(leaderMember, reg);
  const isTeam =
    members.length > 1 ||
    (team?.team_name && team.team_name.trim().length > 0 && team.team_name !== 'Solo Participant');

  // 1. Date Filter
  if (dateFilter) {
    const { localStart, localNext } = getLocalDayTimestampBounds(dateFilter);
    const createdDate = new Date(reg.created_at);
    if (createdDate < localStart || createdDate >= localNext) return false;
  }

  // 2. Event Filter
  if (eventFilter && eventFilter !== 'ALL') {
    const parentEventId = sub?.event_id || sub?.categories?.event_id || sub?.categories?.events?.id;
    if (parentEventId !== eventFilter) return false;
  }

  // 3. Sub-event Filter
  if (subEventFilter && subEventFilter !== 'ALL') {
    if (reg.sub_event_id !== subEventFilter) return false;
  }

  // 4. Status Filter
  if (statusFilter && statusFilter !== 'ALL') {
    if (reg.status !== statusFilter) return false;
  }

  // 5. Type Filter (Solo vs Team)
  if (typeFilter && typeFilter !== 'ALL') {
    if (typeFilter === 'SOLO' && isTeam) return false;
    if (typeFilter === 'TEAM' && !isTeam) return false;
  }

  // 6. Attendance Filter
  if (attendanceFilter === 'ATTENDED' && !hasRegistrationAttended(reg)) return false;
  if (attendanceFilter === 'NOT_ATTENDED' && hasRegistrationAttended(reg)) return false;

  // 7. Section Filter (match any team member's section)
  if (sectionFilter && sectionFilter !== 'ALL') {
    const allMemberSections = (members.length > 0 ? members : [leaderMember]).map(
      (m: any) => resolveMemberDetails(m, reg).section || ''
    );
    if (sectionFilter === 'UNASSIGNED') {
      if (!allMemberSections.some((sec) => !sec)) return false;
    } else if (sectionFilter === 'OTHER') {
      if (
        !allMemberSections.some(
          (sec) => sec && !['A', 'B', 'C', 'D', 'E', 'F'].includes(sec.toUpperCase())
        )
      ) {
        return false;
      }
    } else {
      if (!allMemberSections.some((sec) => sec.toUpperCase() === sectionFilter.toUpperCase())) return false;
    }
  }

  // 8. Search Query (Case-insensitive, whitespace trimmed, supports # prefix for ID)
  if (searchQuery.trim()) {
    const q = searchQuery.trim().toLowerCase();
    const cleanQ = q.startsWith('#') ? q.slice(1).trim() : q;

    const idMatch = cleanQ.length > 0 && (reg.id || '').toLowerCase().includes(cleanQ);
    const subNameMatch = (sub?.name || '').toLowerCase().includes(q);
    const eventNameMatch = (
      sub?.events?.name ||
      sub?.categories?.events?.name ||
      sub?.categories?.name ||
      events.find((e) => e.id === sub?.event_id)?.name ||
      ''
    )
      .toLowerCase()
      .includes(q);
    const teamNameMatch = (team?.team_name || '').toLowerCase().includes(q);

    const leaderNameMatch = (leaderDetails.name || '').toLowerCase().includes(q);
    const rollMatch = (leaderDetails.rollNumber || '').toLowerCase().includes(q);
    const deptMatch = (leaderDetails.department || '').toLowerCase().includes(q);
    const collegeMatch = (leaderDetails.college || '').toLowerCase().includes(q);
    const emailMatch = (leaderDetails.email || '').toLowerCase().includes(q);
    const phoneMatch = leaderDetails.phone ? leaderDetails.phone.toLowerCase().includes(q) : false;
    const tokenMatch = leaderDetails.manualToken
      ? leaderDetails.manualToken.toLowerCase().includes(q)
      : false;

    // Check all members in team
    const anyMemberMatch = members.some((m: any) => {
      const mDetails = resolveMemberDetails(m, reg);
      return (
        (mDetails.name || '').toLowerCase().includes(q) ||
        (mDetails.rollNumber || '').toLowerCase().includes(q) ||
        (mDetails.email || '').toLowerCase().includes(q) ||
        (mDetails.phone ? mDetails.phone.toLowerCase().includes(q) : false) ||
        (mDetails.department || '').toLowerCase().includes(q) ||
        (mDetails.section ? mDetails.section.toLowerCase().includes(q) : false) ||
        (mDetails.college || '').toLowerCase().includes(q) ||
        (mDetails.manualToken || '').toLowerCase().includes(q)
      );
    });

    if (
      !idMatch &&
      !subNameMatch &&
      !eventNameMatch &&
      !teamNameMatch &&
      !leaderNameMatch &&
      !rollMatch &&
      !deptMatch &&
      !collegeMatch &&
      !emailMatch &&
      !phoneMatch &&
      !tokenMatch &&
      !anyMemberMatch
    ) {
      return false;
    }
  }

  return true;
}

export function paginateRecords<T>(records: T[], currentPage: number, pageSize = 25): T[] {
  const safePage = Math.max(1, currentPage);
  const startIndex = (safePage - 1) * pageSize;
  return records.slice(startIndex, startIndex + pageSize);
}

import { useEffect, useState, useMemo, useCallback } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import type { ParticipantDirectoryRecord } from '@kits-eos/shared/src/types/models';
import {
  DEPARTMENTS,
  VALID_SECTION_LETTERS,
  exportToExcel,
  exportToCSV,
  COMPLETE_TEAM_MEMBER_HEADERS,
  TEAM_REGISTRATION_SUMMARY_HEADERS,
  sortParticipantsCollegeAndAlphabetical,
  formatInstitutionalDateTime,
} from '@kits-eos/shared';
import { DownloadButton } from '../ui/DownloadButton';
import { LoadingState } from '../ui/LoadingState';
import { EmptyState } from '../ui/EmptyState';
import {
  Search,
  Users,
  Eye,
  X,
  CheckCircle2,
  Clock,
  Pencil,
  Save,
  Download,
  FileSpreadsheet,
  AlertCircle,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';

interface ParticipantsDirectoryViewProps {
  mode: 'ADMIN' | 'COORDINATOR';
  coordinatorToken?: string | null;
  subEventId?: string | null;
  eventId?: string | null;
}

export function ParticipantsDirectoryView({
  mode,
  coordinatorToken,
  subEventId = null,
  eventId = null,
}: ParticipantsDirectoryViewProps) {
  const [participants, setParticipants] = useState<ParticipantDirectoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [collegeFilter, setCollegeFilter] = useState('ALL');
  const [subEventFilter, setSubEventFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'LEADER' | 'MEMBER' | 'SOLO'>('ALL');

  const [inspectRegistrationId, setInspectRegistrationId] = useState<string | null>(null);
  const [editingMember, setEditingMember] = useState<ParticipantDirectoryRecord | null>(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    roll_number: '',
    department: '',
    year_of_study: 3,
    section: '',
    email: '',
    phone: '',
    college: '',
    reason: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editMessage, setEditMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchParticipants = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      if (mode === 'ADMIN') {
        const { data, error: rpcErr } = await supabase.rpc('admin_get_all_participants', {
          p_event_id: eventId || null,
          p_sub_event_id: subEventId || null,
        });
        if (rpcErr) throw rpcErr;
        if (!data?.success) throw new Error(data?.error || 'Failed to load participants.');
        setParticipants((data.participants || []) as ParticipantDirectoryRecord[]);
      } else {
        if (!coordinatorToken) {
          setParticipants([]);
          setIsLoading(false);
          return;
        }
        const { data, error: rpcErr } = await supabase.rpc('get_coordinator_participants', {
          p_token: coordinatorToken,
          p_sub_event_id: subEventId || null,
        });
        if (rpcErr) throw rpcErr;
        if (!data?.success) throw new Error(data?.error || 'Failed to load scoped participants.');
        setParticipants((data.participants || []) as ParticipantDirectoryRecord[]);
      }
    } catch (err: any) {
      console.error('Failed to load participants directory:', err);
      setError(err?.message || 'Unable to load participant records.');
    } finally {
      setIsLoading(false);
    }
  }, [mode, coordinatorToken, eventId, subEventId]);

  useEffect(() => {
    fetchParticipants();
  }, [fetchParticipants]);

  const distinctColleges = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (p.college?.trim()) set.add(p.college.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [participants]);

  const distinctSubEvents = useMemo(() => {
    const map = new Map<string, string>();
    participants.forEach((p) => {
      if (p.sub_event_id && p.sub_event_name) map.set(p.sub_event_id, p.sub_event_name);
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [participants]);

  const filteredParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return participants.filter((p) => {
      if (deptFilter !== 'ALL' && (p.department || '').trim() !== deptFilter) return false;
      if (yearFilter !== 'ALL' && String(p.year_of_study) !== yearFilter) return false;
      if (sectionFilter !== 'ALL') {
        const sec = (p.section || '').trim().toUpperCase();
        if (sectionFilter === 'UNASSIGNED' && sec) return false;
        else if (sectionFilter === 'OTHER' && (!sec || (VALID_SECTION_LETTERS as readonly string[]).includes(sec))) return false;
        else if (sectionFilter !== 'UNASSIGNED' && sectionFilter !== 'OTHER' && sec !== sectionFilter.toUpperCase()) return false;
      }
      if (collegeFilter !== 'ALL' && (p.college || '').trim() !== collegeFilter) return false;
      if (subEventFilter !== 'ALL' && p.sub_event_id !== subEventFilter) return false;
      if (roleFilter === 'LEADER' && !(p.is_team && p.is_leader)) return false;
      if (roleFilter === 'MEMBER' && !(p.is_team && !p.is_leader)) return false;
      if (roleFilter === 'SOLO' && p.is_team) return false;

      if (q) {
        const hay = [
          p.full_name,
          p.roll_number,
          p.email,
          p.phone,
          p.department,
          p.section,
          p.college,
          p.team_name,
          p.sub_event_name,
          p.event_name,
          p.registration_id,
          p.leader_name,
          p.leader_roll_number,
          p.manual_token,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [participants, searchQuery, deptFilter, yearFilter, sectionFilter, collegeFilter, subEventFilter, roleFilter]);

  const inspectedTeamMembers = useMemo(() => {
    if (!inspectRegistrationId) return [];
    return participants
      .filter((p) => p.registration_id === inspectRegistrationId)
      .sort((a, b) => Number(b.is_leader) - Number(a.is_leader) || a.full_name.localeCompare(b.full_name));
  }, [participants, inspectRegistrationId]);

  const handleOpenEdit = (p: ParticipantDirectoryRecord) => {
    setEditingMember(p);
    setEditMessage(null);
    setEditForm({
      full_name: p.full_name || '',
      roll_number: p.roll_number || '',
      department: p.department || '',
      year_of_study: Number(p.year_of_study || 3),
      section: p.section || '',
      email: p.email || '',
      phone: p.phone || '',
      college: p.college || '',
      reason: '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || mode !== 'ADMIN') return;
    setIsSavingEdit(true);
    setEditMessage(null);

    try {
      const { data, error: rpcErr } = await supabase.rpc('admin_update_team_member_details', {
        p_member_id: editingMember.member_id,
        p_full_name: editForm.full_name,
        p_roll_number: editForm.roll_number,
        p_department: editForm.department,
        p_year: Number(editForm.year_of_study),
        p_section: editForm.section,
        p_email: editForm.email,
        p_phone: editForm.phone,
        p_college: editForm.college,
        p_reason: editForm.reason || 'Administrative participant record update',
      });
      if (rpcErr) throw rpcErr;
      if (!data?.success) {
        setEditMessage({ type: 'error', text: data?.message || 'Unable to update participant details.' });
        return;
      }
      setEditMessage({ type: 'success', text: 'Participant record updated and audit-logged.' });
      await fetchParticipants();
      setTimeout(() => setEditingMember(null), 900);
    } catch (err: any) {
      setEditMessage({ type: 'error', text: err?.message || 'Update failed.' });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleExportCompleteMembers = async (format: 'excel' | 'csv') => {
    if (filteredParticipants.length === 0) {
      alert('No participant records match the current filters.');
      return;
    }
    const sorted = sortParticipantsCollegeAndAlphabetical(
      filteredParticipants.map((p) => ({
        ...p,
        name: p.full_name,
        rollNumber: p.roll_number,
      }))
    );

    const rows = sorted.map((p, idx) => [
      idx + 1,
      p.event_name || '—',
      p.sub_event_name || '—',
      p.is_team ? p.team_name : 'Solo Participant',
      p.is_team ? (p.is_leader ? 'Yes (Team Leader)' : 'No (Member)') : 'Individual',
      p.full_name || '—',
      p.roll_number || '—',
      p.department || '—',
      p.year_of_study ? `Year ${p.year_of_study}` : '—',
      p.section || '—',
      p.email || '—',
      p.phone || '—',
      p.college || '—',
      p.is_attended ? 'ATTENDED' : 'NOT ATTENDED',
      p.registration_status || '—',
      p.payment_status || '—',
      p.registration_id,
    ]);

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `KITS-EOS_${mode === 'ADMIN' ? 'Admin' : 'Coordinator'}_Complete_Participants_${dateTag}.${format === 'csv' ? 'csv' : 'xlsx'}`;

    if (format === 'csv') {
      exportToCSV({ filename, headers: COMPLETE_TEAM_MEMBER_HEADERS, rows });
    } else {
      await exportToExcel({
        filename,
        title: 'KITS-EOS COMPLETE PARTICIPANT ROSTER (EXPORT B)',
        subtitle: `Total Participants: ${rows.length} (Includes Solo & Every Team Member)`,
        headers: COMPLETE_TEAM_MEMBER_HEADERS,
        rows,
      });
    }
  };

  const handleExportTeamSummary = async (format: 'excel' | 'csv') => {
    if (filteredParticipants.length === 0) {
      alert('No records match the current filters.');
      return;
    }
    const regMap = new Map<string, ParticipantDirectoryRecord[]>();
    filteredParticipants.forEach((p) => {
      const list = regMap.get(p.registration_id) || [];
      list.push(p);
      regMap.set(p.registration_id, list);
    });

    const rows = Array.from(regMap.values()).map((members, idx) => {
      const first = members[0];
      const leader = members.find((m) => m.is_leader) || first;
      return [
        idx + 1,
        first.event_name || '—',
        first.sub_event_name || '—',
        first.is_team ? first.team_name : 'Solo Participant',
        first.leader_name || leader.full_name || '—',
        first.leader_roll_number || leader.roll_number || '—',
        first.team_size || members.length,
        first.registration_status || '—',
        first.payment_status || '—',
        formatInstitutionalDateTime(first.created_at),
        first.registration_id,
      ];
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `KITS-EOS_${mode === 'ADMIN' ? 'Admin' : 'Coordinator'}_Team_Summary_${dateTag}.${format === 'csv' ? 'csv' : 'xlsx'}`;

    if (format === 'csv') {
      exportToCSV({ filename, headers: TEAM_REGISTRATION_SUMMARY_HEADERS, rows });
    } else {
      await exportToExcel({
        filename,
        title: 'KITS-EOS TEAM REGISTRATION SUMMARY (EXPORT A)',
        subtitle: `Total Registrations: ${rows.length} (1 Row per Registration / Team)`,
        headers: TEAM_REGISTRATION_SUMMARY_HEADERS,
        rows,
      });
    }
  };

  const summaryCounts = useMemo(() => {
    const regSet = new Map<string, boolean>();
    let soloParticipants = 0;
    let teamParticipants = 0;
    filteredParticipants.forEach((p) => {
      regSet.set(p.registration_id, p.is_team);
      if (p.is_team) teamParticipants++;
      else soloParticipants++;
    });
    let soloRegs = 0;
    let teamRegs = 0;
    regSet.forEach((isTeam) => {
      if (isTeam) teamRegs++;
      else soloRegs++;
    });
    return {
      totalRegs: regSet.size,
      soloRegs,
      teamRegs,
      totalParticipants: filteredParticipants.length,
      soloParticipants,
      teamParticipants,
    };
  }, [filteredParticipants]);

  if (isLoading) {
    return <LoadingState message="Loading complete participant roster across teams & solo entries..." />;
  }

  if (error) {
    return (
      <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 font-bold flex items-center gap-2">
        <AlertCircle className="h-4 w-4 text-kits-red shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI & Export Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
            <div className="px-3 py-2 rounded-xl bg-gray-50 border border-gray-200">
              <div className="text-[10px] font-black uppercase text-gray-400">Total Participants</div>
              <div className="text-lg font-black text-gray-900">{summaryCounts.totalParticipants}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-blue-50/60 border border-blue-200">
              <div className="text-[10px] font-black uppercase text-kits-blue">Team Members</div>
              <div className="text-lg font-black text-kits-blue">{summaryCounts.teamParticipants}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-black uppercase text-slate-500">Solo Participants</div>
              <div className="text-lg font-black text-slate-800">{summaryCounts.soloParticipants}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50/60 border border-emerald-200">
              <div className="text-[10px] font-black uppercase text-emerald-700">Unique Teams / Regs</div>
              <div className="text-lg font-black text-emerald-800">
                {summaryCounts.totalRegs} <span className="text-[10px] font-bold">({summaryCounts.teamRegs}T / {summaryCounts.soloRegs}S)</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <DownloadButton
              onDownload={() => handleExportTeamSummary('excel')}
              label="Team Summary (.xlsx)"
              preparingLabel="Preparing..."
              downloadingLabel="Exporting..."
              completedLabel="Done"
              variant="secondary"
              size="sm"
              icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            />
            <DownloadButton
              onDownload={() => handleExportTeamSummary('csv')}
              label="Summary (.csv)"
              preparingLabel="Preparing..."
              downloadingLabel="Exporting..."
              completedLabel="Done"
              variant="secondary"
              size="sm"
              icon={<Download className="h-3.5 w-3.5" />}
            />
            <DownloadButton
              onDownload={() => handleExportCompleteMembers('excel')}
              label="Complete Roster (.xlsx)"
              preparingLabel="Preparing..."
              downloadingLabel="Exporting..."
              completedLabel="Done"
              variant="success"
              size="sm"
              icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            />
            <DownloadButton
              onDownload={() => handleExportCompleteMembers('csv')}
              label="Roster (.csv)"
              preparingLabel="Preparing..."
              downloadingLabel="Exporting..."
              completedLabel="Done"
              variant="primary"
              size="sm"
              icon={<Download className="h-3.5 w-3.5" />}
            />
          </div>
        </div>

        {/* Search & Multi-Facet Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 pt-2 border-t border-gray-100">
          <div className="relative sm:col-span-2">
            <Search className="h-3.5 w-3.5 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, roll no, email, phone, team, reg ID..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:border-kits-blue"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value="ALL">All Departments</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value="ALL">All Years</option>
            <option value="1">1st Year</option>
            <option value="2">2nd Year</option>
            <option value="3">3rd Year</option>
            <option value="4">4th Year</option>
          </select>

          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value="ALL">All Sections</option>
            {VALID_SECTION_LETTERS.map((s) => (
              <option key={s} value={s}>Section {s}</option>
            ))}
            <option value="OTHER">Other / Custom</option>
            <option value="UNASSIGNED">Section N/A</option>
          </select>

          <select
            value={collegeFilter}
            onChange={(e) => setCollegeFilter(e.target.value)}
            className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value="ALL">All Colleges ({distinctColleges.length})</option>
            {distinctColleges.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value="ALL">All Roles</option>
            <option value="LEADER">Team Leaders</option>
            <option value="MEMBER">Team Members</option>
            <option value="SOLO">Individual (Solo)</option>
          </select>
        </div>

        {!subEventId && distinctSubEvents.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-gray-500 uppercase">Sub-Event Filter:</span>
            <select
              value={subEventFilter}
              onChange={(e) => setSubEventFilter(e.target.value)}
              className="text-xs font-semibold bg-white border border-gray-200 rounded-xl px-3 py-1.5"
            >
              <option value="ALL">All Sub-Events</option>
              {distinctSubEvents.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Table */}
      {filteredParticipants.length === 0 ? (
        <EmptyState
          title="No Participants Match Filters"
          description="No team members or individual participants match your current search and filter criteria."
          icon={<Users className="h-10 w-10 text-gray-300" />}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-[1050px] w-full divide-y divide-gray-200 text-left text-xs">
              <thead className="bg-gray-50 text-[10px] font-extrabold uppercase tracking-wider text-gray-500">
                <tr>
                  <th className="px-3.5 py-3">Participant</th>
                  <th className="px-3.5 py-3">Academic Details</th>
                  <th className="px-3.5 py-3">Email & Mobile</th>
                  <th className="px-3.5 py-3">College / Institution</th>
                  <th className="px-3.5 py-3">Event & Team Role</th>
                  <th className="px-3.5 py-3">Status</th>
                  <th className="px-3.5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {filteredParticipants.map((p) => (
                  <tr key={p.member_id} className="hover:bg-gray-50/80 transition">
                    <td className="px-3.5 py-3">
                      <div className="font-bold text-gray-900">{p.full_name}</div>
                      <div className="font-mono text-[11px] font-bold text-gray-600">{p.roll_number}</div>
                    </td>
                    <td className="px-3.5 py-3 text-gray-700">
                      <div className="font-semibold">{p.department}</div>
                      <div className="text-[11px] text-gray-500">
                        Year {p.year_of_study} • {p.section ? `Sec ${p.section}` : 'Sec N/A'}
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-[11px] font-mono text-gray-600">
                      <div>{p.email || '—'}</div>
                      <div>{p.phone || '—'}</div>
                    </td>
                    <td className="px-3.5 py-3 text-[11px] text-gray-700 max-w-[200px] truncate" title={p.college}>
                      {p.college}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-bold text-gray-900">{p.sub_event_name}</div>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                          p.is_team
                            ? p.is_leader
                              ? 'bg-blue-50 text-kits-blue border-blue-200'
                              : 'bg-gray-50 text-gray-700 border-gray-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                          {p.is_team ? (p.is_leader ? 'Leader' : 'Member') : 'Solo'}
                        </span>
                        {p.is_team && (
                          <span className="text-[11px] font-bold text-kits-blue">{p.team_name}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-3 space-y-1">
                      <div className="flex items-center gap-1">
                        {p.is_attended ? (
                          <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                            <CheckCircle2 className="h-2.5 w-2.5" /> Attended
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-gray-500 bg-gray-50 border border-gray-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                            <Clock className="h-2.5 w-2.5" /> Pending
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-500 font-semibold">
                        {p.registration_status} • {p.payment_status}
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectRegistrationId(p.registration_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-kits-blue border border-blue-200 text-[11px] font-bold hover:bg-blue-100 cursor-pointer"
                          title="Inspect full team registration & leader"
                        >
                          <Eye className="h-3 w-3" />
                          <span>Team</span>
                        </button>
                        {mode === 'ADMIN' && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-50 text-gray-700 border border-gray-200 text-[11px] font-bold hover:bg-gray-100 cursor-pointer"
                            title="Edit participant details (Audit Logged)"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Associated Team Registration Inspection Modal */}
      {inspectRegistrationId && inspectedTeamMembers.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-gray-200 max-w-3xl w-full max-h-[85vh] overflow-y-auto shadow-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-kits-blue">
                  Associated Registration & Complete Roster
                </span>
                <h3 className="text-lg font-black text-gray-900">
                  {inspectedTeamMembers[0].is_team ? inspectedTeamMembers[0].team_name : 'Individual Registration'}
                </h3>
                <p className="text-xs text-gray-500">
                  {inspectedTeamMembers[0].event_name} › {inspectedTeamMembers[0].sub_event_name} • Reg ID: <span className="font-mono">{inspectRegistrationId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectRegistrationId(null)}
                className="p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {inspectedTeamMembers.map((m) => (
                <div
                  key={m.member_id}
                  className={`p-4 rounded-2xl border space-y-1.5 ${
                    m.is_leader ? 'bg-blue-50/40 border-blue-200' : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-kits-blue" />
                      <span className="font-black text-sm text-gray-900">{m.full_name}</span>
                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${
                        m.is_leader ? 'bg-kits-blue text-white border-kits-blue' : 'bg-white text-gray-700 border-gray-300'
                      }`}>
                        {m.is_team ? (m.is_leader ? 'Team Leader' : 'Member') : 'Individual'}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-gray-700">{m.roll_number}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-gray-600 pt-1">
                    <div><strong>Department / Year / Section:</strong> {m.department} • Yr {m.year_of_study} • Sec {m.section || 'N/A'}</div>
                    <div><strong>College:</strong> {m.college}</div>
                    <div><strong>Email:</strong> {m.email || 'Not provided'}</div>
                    <div><strong>Mobile:</strong> {m.phone || 'Not provided'}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Admin Edit Participant Modal (Audited) */}
      {editingMember && mode === 'ADMIN' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-3xl border border-gray-200 max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-black text-gray-900 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-kits-blue" />
                  Edit Participant Record
                </h3>
                <p className="text-[11px] text-gray-500">All updates are validated and recorded in audit logs.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editMessage && (
              <div className={`p-3 rounded-xl text-xs font-bold ${
                editMessage.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
              }`}>
                {editMessage.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-gray-700 block mb-1">Full Name *</label>
                <input
                  required
                  value={editForm.full_name}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">Roll Number *</label>
                <input
                  required
                  value={editForm.roll_number}
                  onChange={(e) => setEditForm({ ...editForm, roll_number: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">Department *</label>
                <input
                  required
                  value={editForm.department}
                  onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Year *</label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    required
                    value={editForm.year_of_study}
                    onChange={(e) => setEditForm({ ...editForm, year_of_study: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Section *</label>
                  <input
                    required
                    value={editForm.section}
                    onChange={(e) => setEditForm({ ...editForm, section: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-gray-700 block mb-1">Mobile *</label>
                <input
                  type="tel"
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-gray-700 block mb-1">College / Institution *</label>
                <input
                  required
                  value={editForm.college}
                  onChange={(e) => setEditForm({ ...editForm, college: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-gray-700 block mb-1">Audit Reason</label>
                <input
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  placeholder="Optional reason logged in audit trail"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-kits-blue text-white text-xs font-black rounded-xl hover:bg-blue-900 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{isSavingEdit ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

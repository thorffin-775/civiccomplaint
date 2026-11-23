/* global bootstrap */
(function () {
  const token = localStorage.getItem('pt_token');
  const myRole = localStorage.getItem('pt_role') || 'admin';
  if (!token) window.location = '/admin/login';

  let currentPage = 1;
  let currentFilters = {};
  let pendingDeleteId = null;
  let pendingResolveId = null;
  let pendingRejectId = null;
  let pendingForward = { reportId: null, toRole: null };
  let pendingNoteReportId = null;
  let pendingPriorityReportId = null;
  let pendingStatus = { id: null, status: null };

  const authHeaders = () => ({ Authorization: 'Bearer ' + token });
  const jsonHeaders = () => ({ ...authHeaders(), 'Content-Type': 'application/json' });

  const el = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const showToast = (msg, isError) => {
    const t = el('toastArea');
    if (!t) return alert(msg);
    t.innerHTML = `<div class="alert alert-${isError ? 'danger' : 'success'} shadow-sm mb-0 py-2">${msg}</div>`;
    setTimeout(() => { t.innerHTML = ''; }, 5000);
  };

  function priorityBadge(p) {
    const v = p || 'Normal';
    const map = {
      'Very High': 'bg-danger',
      High: 'bg-warning text-dark',
      Normal: 'bg-secondary',
      Low: 'bg-info text-dark'
    };
    return `<span class="badge ${map[v] || 'bg-secondary'}">${escapeHtml(v)}</span>`;
  }

  function statusBadge(s) {
    const v = s || '';
    const ok = ['Resolved', 'fixed'].includes(v);
    return `<span class="badge ${ok ? 'bg-success' : 'bg-warning text-dark'}">${v}</span>`;
  }

  function officerCell(r) {
    const bits = [];
    if (r.assignedPwdOfficerName || (r.assignedPwdOfficer && r.assignedPwdOfficer.name)) {
      bits.push(`PWD: ${escapeHtml(r.assignedPwdOfficerName || r.assignedPwdOfficer.name)}`);
    } else if (r.assignedPwd) bits.push(`PWD: ${escapeHtml(r.assignedPwd)}`);
    if (r.assignedMunicipalOfficerName || (r.assignedMunicipalOfficer && r.assignedMunicipalOfficer.name)) {
      bits.push(`MC: ${escapeHtml(r.assignedMunicipalOfficerName || r.assignedMunicipalOfficer.name)}`);
    } else if (r.assignedMunicipality) bits.push(`MC: ${escapeHtml(r.assignedMunicipality)}`);
    if (r.assignedContractorName || (r.assignedContractor && r.assignedContractor.name)) {
      bits.push(`Ctr: ${escapeHtml(r.assignedContractorName || r.assignedContractor.name)}`);
    }
    return bits.length ? bits.join('<br>') : '<span class="text-muted">—</span>';
  }

  const canMutate = ['admin', 'pwd', 'municipal', 'contractor'].includes(myRole);
  const isAdmin = myRole === 'admin';
  const isRevenue = myRole === 'revenue';

  document.getElementById('logout')?.addEventListener('click', () => {
    localStorage.removeItem('pt_token');
    localStorage.removeItem('pt_role');
    window.location = '/';
  });

  document.getElementById('refresh')?.addEventListener('click', () => loadDashboard());

  document.querySelectorAll('.ss-app-sidebar .nav-link[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!href || href === '#analytics' || href === '#settings') return;
      e.preventDefault();
      navigateToView(href);
    });
  });
  window.addEventListener('hashchange', () => loadDashboard());
  document.getElementById('applyFilters')?.addEventListener('click', () => {
    currentFilters = {
      status: document.getElementById('statusFilter').value,
      search: document.getElementById('searchInput').value,
      state: document.getElementById('stateFilter').value,
      department: document.getElementById('departmentFilter').value,
      from: document.getElementById('fromDate').value,
      to: document.getElementById('toDate').value
    };
    currentPage = 1;
    loadReports();
  });

  document.getElementById('exportCsv')?.addEventListener('click', exportToCsv);

  function getViewFromHash() {
    const hash = (location.hash || '#dashboard').replace('#', '');
    return hash === 'reports' ? 'reports' : 'dashboard';
  }

  function applyView(view) {
    const isReports = view === 'reports';
    const statsSection = el('statsSection');
    if (statsSection) statsSection.classList.toggle('d-none', isReports);

    const title = el('pageTitle');
    const subtitle = el('pageSubtitle');
    if (title) {
      title.innerHTML = isReports
        ? '<i class="bi bi-list-ul"></i> All Reports'
        : '<i class="bi bi-speedometer2"></i> Dashboard';
    }
    if (subtitle) {
      subtitle.textContent = isReports
        ? 'View and manage all complaint reports'
        : 'Monitor and manage pothole reports';
    }

    document.querySelectorAll('.ss-app-sidebar .nav-link[href^="#"]').forEach((link) => {
      const linkView = (link.getAttribute('href') || '').replace('#', '') || 'dashboard';
      const active = (isReports && linkView === 'reports') || (!isReports && linkView === 'dashboard');
      link.classList.toggle('active', active);
    });
  }

  async function loadDashboard() {
    const view = getViewFromHash();
    applyView(view);
    if (view === 'reports') {
      await loadReports(currentPage);
    } else {
      await Promise.all([loadStats(), loadReports(currentPage)]);
    }
  }

  function navigateToView(hash) {
    const target = hash || '#dashboard';
    if (location.hash !== target) location.hash = target;
    else loadDashboard();
  }

  async function loadStats() {
    try {
      const [allRes, pendingRes, fixedRes, monthRes] = await Promise.all([
        fetch('/api/reports?limit=1', { headers: authHeaders() }),
        fetch('/api/reports?status=pending&limit=1', { headers: authHeaders() }),
        fetch('/api/reports?status=Resolved&limit=1', { headers: authHeaders() }),
        fetch('/api/reports?from=' + new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0] + '&limit=1', { headers: authHeaders() })
      ]);
      const [all, pending, fixed, month] = await Promise.all([
        allRes.json(), pendingRes.json(), fixedRes.json(), monthRes.json()
      ]);
      el('totalReports').textContent = all.total || 0;
      el('pendingReports').textContent = pending.total || 0;
      el('fixedReports').textContent = fixed.total || 0;
      el('thisMonth').textContent = month.total || 0;
    } catch (err) {
      console.error(err);
    }
  }

  async function loadReports(page = 1) {
    try {
      const params = new URLSearchParams({ page, limit: 10, ...currentFilters });
      const res = await fetch('/api/reports?' + params, { headers: authHeaders() });
      if (res.status === 401) return (window.location = '/admin/login');
      const data = await res.json();
      renderReports(data.items || []);
      renderPagination(data.total, data.page, data.limit);
    } catch (err) {
      console.error(err);
    }
  }

  function renderReports(reports) {
    const tbody = el('reportsTable');
    const imgFallback = "this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2260%22 height=%2240%22><rect fill=%22%23eee%22 width=%22100%25%22 height=%22100%25%22/><text x=%2250%25%22 y=%2250%25%22 dominant-baseline=middle text-anchor=middle fill=%22%23999%22 font-size=%2210%22>No img</text></svg>'";
    tbody.innerHTML = reports.map((r) => {
      const resolved = ['Resolved', 'fixed'].includes(r.currentStatus || r.status);
      const actions = [];
      actions.push(`<button type="button" class="btn btn-outline-primary btn-sm" title="Details" onclick="window.__dash.viewDetail('${r._id}')"><i class="bi bi-eye"></i></button>`);
      if (isAdmin) {
        actions.push(`<button type="button" class="btn btn-outline-secondary btn-sm" title="Edit" onclick="window.__dash.editReport('${r._id}')"><i class="bi bi-pencil"></i></button>`);
      }
      if (!isRevenue && canMutate) {
        actions.push(`<button type="button" class="btn btn-outline-dark btn-sm" title="Priority" onclick="window.__dash.openPriorityModal('${r._id}','${(r.priority || 'Normal').replace(/'/g, "\\'")}')"><i class="bi bi-flag"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-primary btn-sm" title="Note" onclick="window.__dash.openNoteModal('${r._id}')"><i class="bi bi-chat-left-text"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-secondary btn-sm" title="Review" onclick="window.__dash.openStatusModal('${r._id}','Under Review')"><i class="bi bi-search"></i></button>`);
      }
      if (isAdmin) {
        actions.push(`<button type="button" class="btn btn-outline-warning btn-sm" title="Forward PWD" onclick="window.__dash.openForwardModal('${r._id}','pwd')"><i class="bi bi-building"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-info btn-sm" title="Forward Municipal" onclick="window.__dash.openForwardModal('${r._id}','municipal')"><i class="bi bi-bank"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-secondary btn-sm" title="Forward Revenue" onclick="window.__dash.openForwardModal('${r._id}','revenue')"><i class="bi bi-journal-text"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-warning btn-sm" title="Forward Contractor" onclick="window.__dash.openForwardModal('${r._id}','contractor')"><i class="bi bi-hammer"></i></button>`);
      }
      if ((myRole === 'pwd' || myRole === 'municipal') && !isRevenue) {
        actions.push(`<button type="button" class="btn btn-outline-warning btn-sm" title="Assign contractor" onclick="window.__dash.openForwardModal('${r._id}','contractor')"><i class="bi bi-hammer"></i></button>`);
      }
      if (!isRevenue && canMutate && !resolved) {
        actions.push(`<button type="button" class="btn btn-success btn-sm text-white" title="Mark resolved" onclick="window.__dash.openResolveModal('${r._id}')"><i class="bi bi-check-lg"></i></button>`);
        actions.push(`<button type="button" class="btn btn-outline-danger btn-sm" title="Reject" onclick="window.__dash.openRejectModal('${r._id}')"><i class="bi bi-x-lg"></i></button>`);
      }
      if (isAdmin) {
        actions.push(`<button type="button" class="btn btn-outline-danger btn-sm" title="Delete" onclick="window.__dash.openDeleteModal('${r._id}')"><i class="bi bi-trash"></i></button>`);
      }
      return `
    <tr>
      <td><img src="${r.imageUrl || ''}" style="width:60px;height:40px;object-fit:cover;" class="rounded" onerror="${imgFallback}"></td>
      <td>${r.name}</td>
      <td>${r.mobile}</td>
      <td>${r.landmark || r.address || 'N/A'}</td>
      <td>${r.state || 'N/A'}</td>
      <td>${officerCell(r)}</td>
      <td>${(r.description || 'N/A').slice(0, 80)}${(r.description || '').length > 80 ? '…' : ''}</td>
      <td>${statusBadge(r.currentStatus || r.status)}</td>
      <td>${priorityBadge(r.priority)}</td>
      <td>${new Date(r.createdAt).toLocaleDateString()}</td>
      <td><div class="d-flex flex-wrap gap-1">${actions.join('')}</div></td>
    </tr>`;
    }).join('');
  }

  function renderPagination(total, page, limit) {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    el('paginationInfo').textContent = `Page ${page} of ${totalPages} (${total} total)`;
    let html = '';
    for (let i = 1; i <= totalPages; i++) {
      html += `<li class="page-item ${i === page ? 'active' : ''}"><a class="page-link" href="#" data-page="${i}">${i}</a></li>`;
    }
    const pag = el('pagination');
    pag.innerHTML = html;
    pag.querySelectorAll('a.page-link').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        currentPage = parseInt(a.getAttribute('data-page'), 10);
        loadReports(currentPage);
      });
    });
  }

  async function openResolveModal(id) {
    pendingResolveId = id;
    el('resolveRemarks').value = '';
    new bootstrap.Modal(el('resolveModal')).show();
  }

  async function submitResolve() {
    const notes = el('resolveRemarks').value.trim();
    const res = await fetch(`/api/reports/${pendingResolveId}/fix`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ notes, resolutionRemarks: notes })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Could not resolve', true);
    bootstrap.Modal.getInstance(el('resolveModal'))?.hide();
    showToast('Marked resolved');
    loadDashboard();
  }

  async function openRejectModal(id) {
    pendingRejectId = id;
    el('rejectReason').value = '';
    new bootstrap.Modal(el('rejectModal')).show();
  }

  async function submitReject() {
    const notes = el('rejectReason').value.trim();
    if (!notes) return showToast('Rejection reason required', true);
    const res = await fetch(`/api/reports/${pendingRejectId}/status`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ status: 'Rejected', rejectionReason: notes, notes })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Reject failed', true);
    bootstrap.Modal.getInstance(el('rejectModal'))?.hide();
    showToast('Complaint rejected');
    loadDashboard();
  }

  async function openForwardModal(reportId, toRole) {
    pendingForward = { reportId, toRole };
    el('forwardNotes').value = '';
    el('forwardAssignee').innerHTML = '<option value="">Loading…</option>';
    const modal = new bootstrap.Modal(el('forwardModal'));
    modal.show();
    try {
      const res = await fetch(`/api/auth/officers/assignable?target=${encodeURIComponent(toRole)}`, { headers: authHeaders() });
      const list = await res.json();
      if (!res.ok) throw new Error(list.message || 'Failed to load officers');
      el('forwardAssignee').innerHTML = '<option value="">Select officer…</option>' +
        list.map((o) => `<option value="${o._id}">${o.name} (${o.email})</option>`).join('');
    } catch (e) {
      el('forwardAssignee').innerHTML = `<option value="">${e.message}</option>`;
    }
  }

  async function submitForward() {
    const assigneeId = el('forwardAssignee').value;
    const notes = el('forwardNotes').value.trim();
    if (!assigneeId) return showToast('Select an officer', true);
    const res = await fetch(`/api/reports/${pendingForward.reportId}/forward`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ toRole: pendingForward.toRole, assigneeId, notes })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Forward failed', true);
    bootstrap.Modal.getInstance(el('forwardModal'))?.hide();
    showToast('Forwarded successfully');
    loadDashboard();
  }

  function openNoteModal(reportId) {
    pendingNoteReportId = reportId;
    el('noteBody').value = '';
    el('notePublic').checked = false;
    new bootstrap.Modal(el('noteModal')).show();
  }

  async function submitNote() {
    const note = el('noteBody').value.trim();
    if (!note) return showToast('Enter a note', true);
    const visibility = el('notePublic').checked ? 'public' : 'internal';
    const res = await fetch(`/api/reports/${pendingNoteReportId}/notes`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ note, visibility })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Note failed', true);
    bootstrap.Modal.getInstance(el('noteModal'))?.hide();
    showToast('Note saved');
    loadDashboard();
  }

  function openPriorityModal(reportId, current) {
    pendingPriorityReportId = reportId;
    el('prioritySelect').value = ['Very High', 'High', 'Normal', 'Low'].includes(current) ? current : 'Normal';
    new bootstrap.Modal(el('priorityModal')).show();
  }

  async function submitPriority() {
    const priority = el('prioritySelect').value;
    const res = await fetch(`/api/reports/${pendingPriorityReportId}/priority`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ priority })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Priority update failed', true);
    bootstrap.Modal.getInstance(el('priorityModal'))?.hide();
    showToast('Priority updated');
    loadDashboard();
  }

  function openStatusModal(id, status) {
    pendingStatus = { id, status };
    el('statusNote').value = '';
    el('statusModalLabel').textContent = `Set status: ${status}`;
    new bootstrap.Modal(el('statusModal')).show();
  }

  async function submitStatus() {
    const notes = el('statusNote').value.trim();
    const res = await fetch(`/api/reports/${pendingStatus.id}/status`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ status: pendingStatus.status, notes })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Status update failed', true);
    bootstrap.Modal.getInstance(el('statusModal'))?.hide();
    showToast('Status updated');
    loadDashboard();
  }

  function openDeleteModal(id) {
    pendingDeleteId = id;
    new bootstrap.Modal(el('deleteModal')).show();
  }

  async function confirmDelete() {
    const res = await fetch('/api/reports/' + pendingDeleteId, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      return showToast(j.message || 'Delete failed', true);
    }
    bootstrap.Modal.getInstance(el('deleteModal'))?.hide();
    showToast('Report deleted');
    loadDashboard();
  }

  async function viewDetail(id) {
    try {
      const res = await fetch('/api/reports/' + id, { headers: authHeaders() });
      if (!res.ok) throw new Error('Failed to load');
      const report = await res.json();
      el('detailComplaintId').textContent = report.complaintId || 'N/A';
      el('detailType').textContent = report.type || 'N/A';
      el('detailName').textContent = report.name || 'N/A';
      el('detailMobile').textContent = report.mobile || 'N/A';
      el('detailDescription').textContent = report.description || 'N/A';
      el('detailLandmark').textContent = report.landmark || 'N/A';
      el('detailAddress').textContent = report.address || 'N/A';
      el('detailState').textContent = report.state || 'N/A';
      el('detailPriority').innerHTML = priorityBadge(report.priority);
      el('detailOfficers').innerHTML = officerCell(report);
      el('detailStatus').textContent = report.currentStatus || report.status || 'N/A';
      el('detailCreated').textContent = report.createdAt ? new Date(report.createdAt).toLocaleString() : 'N/A';
      el('detailFixed').textContent = report.fixedAt ? new Date(report.fixedAt).toLocaleString() : 'Not fixed yet';
      el('detailLocationCoords').textContent = report.location?.coordinates
        ? `${report.location.coordinates[1]}, ${report.location.coordinates[0]}`
        : 'N/A';

      const img = el('detailImage');
      const imgWrapper = el('detailImageWrapper');
      if (report.imageUrl) {
        img.src = report.imageUrl;
        img.alt = `Report image ${report.complaintId || ''}`;
        imgWrapper.classList.remove('d-none');
        el('detailImageLink').href = report.imageUrl;
      } else {
        imgWrapper.classList.add('d-none');
        img.src = '';
      }

      const actRes = await fetch(`/api/reports/${id}/activity`, { headers: authHeaders() });
      const act = await actRes.json().catch(() => ({ logs: [], assignments: [] }));
      const timeline = el('detailTimeline');
      const logs = act.logs || [];
      const assigns = act.assignments || [];
      timeline.innerHTML = `
        <h6 class="mt-3">Assignments</h6>
        <ul class="list-group list-group-flush small">${assigns.map((a) =>
    `<li class="list-group-item">${escapeHtml(new Date(a.assignedAt).toLocaleString())} — ${escapeHtml(a.fromRole)} → ${escapeHtml(a.toRole)}: ${escapeHtml(a.assigneeLabel || a.assigneeId?.name || '')}</li>`
  ).join('') || '<li class="list-group-item text-muted">None</li>'}</ul>
        <h6 class="mt-3">Activity</h6>
        <ul class="list-group list-group-flush small">${logs.map((l) =>
    `<li class="list-group-item"><strong>${escapeHtml(l.actionTaken)}</strong> (${escapeHtml(l.actorName)}, ${escapeHtml(l.role)}) ${l.notes ? '— ' + escapeHtml(l.notes) : ''}<br><span class="text-muted">${escapeHtml(new Date(l.timestamp).toLocaleString())}</span></li>`
  ).join('') || '<li class="list-group-item text-muted">None</li>'}</ul>
      `;

      new bootstrap.Modal(el('detailModal')).show();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function editReport(id) {
    try {
      const res = await fetch('/api/reports/' + id, { headers: authHeaders() });
      const report = await res.json();
      el('editName').value = report.name;
      el('editMobile').value = report.mobile;
      el('editDescription').value = report.description || '';
      el('editLandmark').value = report.landmark || '';
      el('editAddress').value = report.address || '';
      el('editStatus').value = ['pending', 'fixed'].includes(report.status) ? report.status : 'pending';
      const modal = new bootstrap.Modal(el('editModal'));
      modal.show();
      el('saveEdit').onclick = async () => {
        const updated = {
          name: el('editName').value,
          mobile: el('editMobile').value,
          description: el('editDescription').value,
          landmark: el('editLandmark').value,
          address: el('editAddress').value,
          status: el('editStatus').value
        };
        const saveRes = await fetch('/api/reports/' + id, {
          method: 'PUT',
          headers: jsonHeaders(),
          body: JSON.stringify(updated)
        });
        if (!saveRes.ok) return showToast('Update failed', true);
        modal.hide();
        loadDashboard();
      };
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function exportToCsv() {
    try {
      const res = await fetch('/api/reports?limit=1000', { headers: authHeaders() });
      const data = await res.json();
      const reports = data.items || [];
      const csv = [
        ['Name', 'Mobile', 'State', 'Priority', 'Status', 'PWD Officer', 'Municipal', 'Contractor', 'Created'],
        ...reports.map((r) => [
          r.name,
          r.mobile,
          r.state || '',
          r.priority || 'Normal',
          r.currentStatus || r.status,
          r.assignedPwdOfficerName || r.assignedPwd || '',
          r.assignedMunicipalOfficerName || r.assignedMunicipality || '',
          r.assignedContractorName || '',
          new Date(r.createdAt).toLocaleDateString()
        ])
      ].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pothole-reports.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  /* Officer management */
  async function loadOfficersTable() {
    const q = el('officerSearch').value.trim();
    const url = '/api/auth/officers' + (q ? `?search=${encodeURIComponent(q)}` : '');
    const res = await fetch(url, { headers: authHeaders() });
    const rows = await res.json();
    if (!res.ok) return showToast(rows.message || 'Failed to load officers', true);
    el('officersTableBody').innerHTML = rows.map((o) => `
      <tr>
        <td>${escapeHtml(o.name)}</td>
        <td>${escapeHtml(o.email)}</td>
        <td>${escapeHtml(o.role)}</td>
        <td>${escapeHtml(o.departmentType || '—')}</td>
        <td>${escapeHtml(o.state || '')} / ${escapeHtml(o.district || '')}</td>
        <td><button type="button" class="btn btn-sm btn-outline-primary" onclick="window.__dash.viewOfficer('${o._id}')">View</button></td>
      </tr>`).join('') || '<tr><td colspan="6" class="text-muted">No officers</td></tr>';
  }

  async function viewOfficer(id) {
    const res = await fetch('/api/auth/officers/' + id, { headers: authHeaders() });
    const o = await res.json();
    if (!res.ok) return showToast(o.message || 'Failed', true);
    el('officerDetailBody').innerHTML = `
      <p><strong>Name:</strong> ${escapeHtml(o.name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(o.email)}</p>
      <p><strong>User ID:</strong> ${escapeHtml(o.username || '—')}</p>
      <p><strong>Role:</strong> ${escapeHtml(o.role)}</p>
      <p><strong>Department type:</strong> ${escapeHtml(o.departmentType || '—')}</p>
      <p><strong>Department:</strong> ${escapeHtml(o.department || '—')}</p>
      <p><strong>State / District:</strong> ${escapeHtml(o.state || '')} / ${escapeHtml(o.district || '')}</p>
      <p><strong>Mobile:</strong> ${escapeHtml(o.mobile || '—')}</p>
      <p><strong>Address:</strong> ${escapeHtml(o.address || '—')}</p>
      <p><strong>Created by:</strong> ${escapeHtml(o.createdByName || '—')}</p>
      <p><strong>Assigned complaints:</strong> ${o.assignedComplaints ?? 0}</p>
      <p><strong>Active:</strong> ${o.isActive !== false ? 'Yes' : 'No'}</p>
    `;
    new bootstrap.Modal(el('officerDetailModal')).show();
  }

  async function submitCreateOfficer() {
    const body = {
      name: el('officerName').value.trim(),
      departmentType: el('officerDeptType').value,
      state: el('officerState').value.trim(),
      district: el('officerDistrict').value.trim(),
      email: el('officerEmail').value.trim(),
      username: el('officerUsername').value.trim(),
      password: el('officerPassword').value,
      mobile: el('officerMobile').value.trim(),
      address: el('officerAddress').value.trim(),
      department: el('officerDeptCode').value.trim()
    };
    if (!body.name || !body.email || !body.password || !body.departmentType) {
      return showToast('Fill required fields', true);
    }
    const res = await fetch('/api/auth/officers', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(j.message || 'Create failed', true);
    bootstrap.Modal.getInstance(el('officerCreateModal'))?.hide();
    showToast('Officer created');
    loadOfficersTable();
  }

  function setupOfficerFormOptions() {
    const sel = el('officerDeptType');
    let opts = [];
    if (myRole === 'admin') {
      opts = [
        ['pwd_state', 'PWD State'],
        ['pwd_district', 'PWD District'],
        ['municipal', 'Municipal Corporation'],
        ['revenue', 'Revenue Office'],
        ['contractor', 'Contractor']
      ];
    } else if (myRole === 'municipal') {
      opts = [['revenue', 'Revenue Office'], ['contractor', 'Contractor']];
    } else if (myRole === 'pwd') {
      opts = [['contractor', 'Contractor']];
    }
    sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  }

  /* Wire modals */
  el('btnSaveResolve')?.addEventListener('click', submitResolve);
  el('btnSaveReject')?.addEventListener('click', submitReject);
  el('btnSaveForward')?.addEventListener('click', submitForward);
  el('btnSaveNote')?.addEventListener('click', submitNote);
  el('btnSavePriority')?.addEventListener('click', submitPriority);
  el('btnSaveStatus')?.addEventListener('click', submitStatus);
  el('btnConfirmDelete')?.addEventListener('click', confirmDelete);
  el('btnCreateOfficerSave')?.addEventListener('click', submitCreateOfficer);
  el('btnOfficerSearch')?.addEventListener('click', loadOfficersTable);
  el('navCreateOfficer')?.addEventListener('click', (e) => {
    e.preventDefault();
    setupOfficerFormOptions();
    new bootstrap.Modal(el('officerCreateModal')).show();
  });
  el('navManageOfficers')?.addEventListener('click', (e) => {
    e.preventDefault();
    new bootstrap.Modal(el('officersListModal')).show();
  });
  el('officersListModal')?.addEventListener('shown.bs.modal', () => loadOfficersTable());

  /* Sidebar title */
  const roleTitle = {
    admin: 'Admin',
    pwd: 'PWD',
    municipal: 'Municipal',
    contractor: 'Contractor',
    revenue: 'Revenue (read-only)'
  };
  const st = el('sidebarTitle');
  if (st) st.textContent = `${roleTitle[myRole] || 'Officer'} Panel`;

  /* Hide management for contractor */
  if (myRole === 'contractor') {
    el('navCreateOfficer')?.classList.add('d-none');
    el('navManageOfficers')?.classList.add('d-none');
  }
  if (myRole === 'revenue') {
    el('navCreateOfficer')?.classList.add('d-none');
  }

  /* Mobile sidebar */
  document.getElementById('sidebarToggle')?.addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('show');
  });
  document.getElementById('closeSidebar')?.addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('show');
  });
  document.addEventListener('click', (e) => {
    const sidebar = document.getElementById('sidebar');
    const toggle = document.getElementById('sidebarToggle');
    if (!sidebar || !toggle) return;
    if (window.innerWidth <= 768 && !sidebar.contains(e.target) && !toggle.contains(e.target)) {
      sidebar.classList.remove('show');
    }
  });

  window.__dash = {
    viewDetail,
    editReport,
    openResolveModal,
    openRejectModal,
    openForwardModal,
    openNoteModal,
    openPriorityModal,
    openStatusModal,
    openDeleteModal,
    viewOfficer
  };

  if (!location.hash) location.hash = '#dashboard';
  loadDashboard();
})();

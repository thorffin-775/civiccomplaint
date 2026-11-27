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
  let currentOfficer = null;

  const authHeaders = () => ({ Authorization: 'Bearer ' + token });
  const jsonHeaders = () => ({ ...authHeaders(), 'Content-Type': 'application/json' });

  const el = (id) => document.getElementById(id);
  const roleLabel = (role) => ({
    admin: 'Admin',
    municipal_admin: 'Municipal Admin',
    xen_se: 'XEN / SE',
    ae_sdo: 'AE / SDO',
    je: 'Junior Engineer (JE)',
    contractor: 'Contractor'
  }[role] || role || '—');

  const showToast = (msg, isError) => {
    const t = el('toastArea');
    if (!t) return alert(msg);
    const alertElement = document.createElement('div');
    alertElement.className = `alert alert-${isError ? 'danger' : 'success'} shadow-sm mb-0 py-2`;
    alertElement.textContent = String(msg ?? '');
    t.replaceChildren(alertElement);
    setTimeout(() => t.replaceChildren(), 5000);
  };

  function priorityBadge(p) {
    const v = p || 'Normal';
    const map = {
      'Very High': 'bg-danger',
      High: 'bg-warning text-dark',
      Normal: 'bg-secondary',
      Low: 'bg-info text-dark'
    };
    const badge = document.createElement('span');
    badge.className = `badge ${map[v] || 'bg-secondary'}`;
    badge.textContent = String(v);
    return badge;
  }

  function statusBadge(s) {
    const v = s || '';
    const ok = ['Resolved', 'fixed'].includes(v);
    const badge = document.createElement('span');
    badge.className = `badge ${ok ? 'bg-success' : 'bg-warning text-dark'}`;
    badge.textContent = String(v);
    return badge;
  }

  function officerCell(r) {
    const container = document.createElement('div');
    const bits = [];
    if (r.assignedPwdOfficerName || (r.assignedPwdOfficer && r.assignedPwdOfficer.name)) {
      bits.push(`Engineering: ${r.assignedPwdOfficerName || r.assignedPwdOfficer.name}`);
    } else if (r.assignedPwd) bits.push(`Engineering: ${r.assignedPwd}`);
    if (r.assignedMunicipalOfficerName || (r.assignedMunicipalOfficer && r.assignedMunicipalOfficer.name)) {
      bits.push(`Municipal: ${r.assignedMunicipalOfficerName || r.assignedMunicipalOfficer.name}`);
    } else if (r.assignedMunicipality) bits.push(`Municipal: ${r.assignedMunicipality}`);
    if (r.assignedContractorName || (r.assignedContractor && r.assignedContractor.name)) {
      bits.push(`Ctr: ${r.assignedContractorName || r.assignedContractor.name}`);
    }
    if (!bits.length) {
      container.className = 'text-muted';
      container.textContent = '—';
      return container;
    }
    bits.forEach((bit, index) => {
      if (index) container.appendChild(document.createElement('br'));
      container.appendChild(document.createTextNode(String(bit)));
    });
    return container;
  }

  function safeUploadUrl(value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/uploads/')) return '';
      return url.pathname;
    } catch (_) {
      return '';
    }
  }

  function appendTextCell(row, value, className) {
    const cell = document.createElement('td');
    if (className) cell.className = className;
    cell.textContent = String(value ?? '');
    row.appendChild(cell);
    return cell;
  }

  function addActionButton(container, title, iconClass, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.title = title;
    button.setAttribute('aria-label', title);
    const icon = document.createElement('i');
    icon.className = iconClass;
    button.appendChild(icon);
    button.addEventListener('click', onClick);
    container.appendChild(button);
    return button;
  }

  const canMutate = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je'].includes(myRole);
  const canSetPriority = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo'].includes(myRole);
  const canAddNotes = ['admin', 'municipal_admin', 'xen_se', 'ae_sdo', 'je', 'contractor'].includes(myRole);
  const canCreateOfficers = ['admin', 'municipal_admin'].includes(myRole);
  const isContractor = myRole === 'contractor';
  const isAdmin = myRole === 'admin';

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
      const icon = document.createElement('i');
      icon.className = isReports ? 'bi bi-list-ul' : 'bi bi-speedometer2';
      title.replaceChildren(icon, document.createTextNode(isReports ? ' All Reports' : ' Dashboard'));
    }
    if (subtitle) {
      subtitle.textContent = isReports
        ? 'View and manage road and infrastructure complaints'
        : 'Monitor and manage citizen reports';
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
    tbody.replaceChildren();
    reports.forEach((r) => {
      const resolved = ['Resolved', 'fixed'].includes(r.currentStatus || r.status);
      const reportId = String(r._id ?? '');
      const row = document.createElement('tr');

      const imageCell = document.createElement('td');
      const imageUrl = safeUploadUrl(r.imageUrl);
      if (imageUrl) {
        const image = document.createElement('img');
        image.src = imageUrl;
        image.alt = 'Complaint evidence';
        image.className = 'rounded';
        image.style.cssText = 'width:60px;height:40px;object-fit:cover;';
        image.addEventListener('error', () => {
          image.replaceWith(document.createTextNode('No img'));
        }, { once: true });
        imageCell.appendChild(image);
      } else {
        imageCell.textContent = 'No img';
      }
      row.appendChild(imageCell);

      appendTextCell(row, r.name);
      appendTextCell(row, r.mobile);
      appendTextCell(row, r.landmark || r.address || 'N/A');
      appendTextCell(row, r.state || 'N/A');
      const officers = document.createElement('td');
      officers.appendChild(officerCell(r));
      row.appendChild(officers);
      const description = String(r.description || 'N/A');
      appendTextCell(row, `${description.slice(0, 80)}${description.length > 80 ? '…' : ''}`);

      const status = document.createElement('td');
      status.appendChild(statusBadge(r.currentStatus || r.status));
      row.appendChild(status);
      const priority = document.createElement('td');
      priority.appendChild(priorityBadge(r.priority));
      row.appendChild(priority);
      appendTextCell(row, new Date(r.createdAt).toLocaleDateString());

      const actionsCell = document.createElement('td');
      const actions = document.createElement('div');
      actions.className = 'd-flex flex-wrap gap-1';
      addActionButton(actions, 'Details', 'bi bi-eye', 'btn btn-outline-primary btn-sm', () => viewDetail(reportId));
      if (isAdmin) {
        addActionButton(actions, 'Edit', 'bi bi-pencil', 'btn btn-outline-secondary btn-sm', () => editReport(reportId));
      }
      if (canMutate) {
        addActionButton(actions, 'Review', 'bi bi-search', 'btn btn-outline-secondary btn-sm', () => openStatusModal(reportId, 'Under Review'));
      }
      if (canSetPriority) addActionButton(actions, 'Priority', 'bi bi-flag', 'btn btn-outline-dark btn-sm', () => openPriorityModal(reportId, r.priority));
      if (canAddNotes) addActionButton(actions, 'Note', 'bi bi-chat-left-text', 'btn btn-outline-primary btn-sm', () => openNoteModal(reportId));
      if (isAdmin) {
        addActionButton(actions, 'Forward XEN / SE', 'bi bi-building', 'btn btn-outline-warning btn-sm', () => openForwardModal(reportId, 'xen_se'));
        addActionButton(actions, 'Forward Municipal Admin', 'bi bi-bank', 'btn btn-outline-info btn-sm', () => openForwardModal(reportId, 'municipal_admin'));
        addActionButton(actions, 'Forward XEN / SE', 'bi bi-building', 'btn btn-outline-secondary btn-sm', () => openForwardModal(reportId, 'xen_se'));
        addActionButton(actions, 'Forward AE / SDO', 'bi bi-building', 'btn btn-outline-secondary btn-sm', () => openForwardModal(reportId, 'ae_sdo'));
        addActionButton(actions, 'Forward JE', 'bi bi-person-workspace', 'btn btn-outline-secondary btn-sm', () => openForwardModal(reportId, 'je'));
        addActionButton(actions, 'Forward Contractor', 'bi bi-hammer', 'btn btn-outline-warning btn-sm', () => openForwardModal(reportId, 'contractor'));
      }
      const nextRole = { municipal_admin: 'xen_se', xen_se: 'ae_sdo', ae_sdo: 'je', je: 'contractor' }[myRole];
      if (nextRole) addActionButton(actions, `Assign ${nextRole.replace('_', ' ').toUpperCase()}`, 'bi bi-arrow-right-circle', 'btn btn-outline-warning btn-sm', () => openForwardModal(reportId, nextRole));
      if ((canMutate || isContractor) && !resolved) {
        addActionButton(actions, 'Mark resolved', 'bi bi-check-lg', 'btn btn-success btn-sm text-white', () => openResolveModal(reportId));
      }
      if (canMutate && !resolved) {
        addActionButton(actions, 'Reject', 'bi bi-x-lg', 'btn btn-outline-danger btn-sm', () => openRejectModal(reportId));
      }
      if (isAdmin) {
        addActionButton(actions, 'Delete', 'bi bi-trash', 'btn btn-outline-danger btn-sm', () => openDeleteModal(reportId));
      }
      actionsCell.appendChild(actions);
      row.appendChild(actionsCell);
      tbody.appendChild(row);
    });
  }

  function renderPagination(total, page, limit) {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    el('paginationInfo').textContent = `Page ${page} of ${totalPages} (${total} total)`;
    const pag = el('pagination');
    pag.replaceChildren();
    for (let i = 1; i <= totalPages; i++) {
      const item = document.createElement('li');
      item.className = `page-item ${i === page ? 'active' : ''}`;
      const link = document.createElement('a');
      link.className = 'page-link';
      link.href = '#';
      link.dataset.page = String(i);
      link.textContent = String(i);
      item.appendChild(link);
      pag.appendChild(item);
    }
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
    const assigneeSelect = el('forwardAssignee');
    const loadingOption = document.createElement('option');
    loadingOption.value = '';
    loadingOption.textContent = 'Loading…';
    assigneeSelect.replaceChildren(loadingOption);
    const modal = new bootstrap.Modal(el('forwardModal'));
    modal.show();
    try {
      const res = await fetch(`/api/auth/officers/assignable?target=${encodeURIComponent(toRole)}`, { headers: authHeaders() });
      const list = await res.json();
      if (!res.ok) throw new Error(list.message || 'Failed to load officers');
      const options = [document.createElement('option')];
      options[0].value = '';
      options[0].textContent = 'Select officer…';
      list.forEach((officer) => {
        const option = document.createElement('option');
        option.value = String(officer._id ?? '');
        option.textContent = `${officer.name || ''} (${officer.email || ''})`;
        options.push(option);
      });
      assigneeSelect.replaceChildren(...options);
    } catch (e) {
      const errorOption = document.createElement('option');
      errorOption.value = '';
      errorOption.textContent = String(e.message || 'Failed to load officers');
      assigneeSelect.replaceChildren(errorOption);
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
      el('detailPriority').replaceChildren(priorityBadge(report.priority));
      el('detailOfficers').replaceChildren(officerCell(report));
      el('detailStatus').textContent = report.currentStatus || report.status || 'N/A';
      el('detailCreated').textContent = report.createdAt ? new Date(report.createdAt).toLocaleString() : 'N/A';
      el('detailFixed').textContent = report.fixedAt ? new Date(report.fixedAt).toLocaleString() : 'Not fixed yet';
      el('detailLocationCoords').textContent = report.location?.coordinates
        ? `${report.location.coordinates[1]}, ${report.location.coordinates[0]}`
        : 'N/A';

      const img = el('detailImage');
      const imgWrapper = el('detailImageWrapper');
      const imageUrl = safeUploadUrl(report.imageUrl);
      if (imageUrl) {
        img.src = imageUrl;
        img.alt = `Report image ${report.complaintId || ''}`;
        imgWrapper.classList.remove('d-none');
        el('detailImageLink').href = imageUrl;
      } else {
        imgWrapper.classList.add('d-none');
        img.src = '';
        el('detailImageLink').removeAttribute('href');
      }

      const actRes = await fetch(`/api/reports/${id}/activity`, { headers: authHeaders() });
      const act = await actRes.json().catch(() => ({ logs: [], assignments: [] }));
      const timeline = el('detailTimeline');
      const logs = act.logs || [];
      const assigns = act.assignments || [];
      timeline.replaceChildren();
      const addTimelineSection = (heading, entries, renderEntry) => {
        const title = document.createElement('h6');
        title.className = 'mt-3';
        title.textContent = heading;
        timeline.appendChild(title);
        const list = document.createElement('ul');
        list.className = 'list-group list-group-flush small';
        if (entries.length) entries.forEach((entry) => list.appendChild(renderEntry(entry)));
        else {
          const empty = document.createElement('li');
          empty.className = 'list-group-item text-muted';
          empty.textContent = 'None';
          list.appendChild(empty);
        }
        timeline.appendChild(list);
      };
      addTimelineSection('Assignments', assigns, (assignment) => {
        const item = document.createElement('li');
        item.className = 'list-group-item';
        item.textContent = `${new Date(assignment.assignedAt).toLocaleString()} — ${assignment.fromRole || ''} → ${assignment.toRole || ''}: ${assignment.assigneeLabel || assignment.assigneeId?.name || ''}`;
        return item;
      });
      addTimelineSection('Activity', logs, (activity) => {
        const item = document.createElement('li');
        item.className = 'list-group-item';
        const summary = document.createElement('strong');
        summary.textContent = String(activity.actionTaken || '');
        const timestamp = document.createElement('span');
        timestamp.className = 'text-muted';
        timestamp.textContent = new Date(activity.timestamp).toLocaleString();
        item.append(summary, document.createTextNode(` (${activity.actorName || ''}, ${activity.role || ''})${activity.notes ? ` — ${activity.notes}` : ''}`), document.createElement('br'), timestamp);
        return item;
      });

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
        ['Name', 'Mobile', 'State', 'Priority', 'Status', 'Engineering Officer', 'Municipal', 'Contractor', 'Created'],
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
    const tbody = el('officersTableBody');
    tbody.replaceChildren();
    if (!rows.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 6;
      cell.className = 'text-muted';
      cell.textContent = 'No officers';
      row.appendChild(cell);
      tbody.appendChild(row);
      return;
    }
    rows.forEach((officer) => {
      const row = document.createElement('tr');
      appendTextCell(row, officer.name);
      appendTextCell(row, officer.email);
      appendTextCell(row, roleLabel(officer.role));
      appendTextCell(row, roleLabel(officer.departmentType));
      appendTextCell(row, `${officer.state || ''} / ${officer.district || ''}`);
      const actionCell = document.createElement('td');
      const viewButton = document.createElement('button');
      viewButton.type = 'button';
      viewButton.className = 'btn btn-sm btn-outline-primary';
      viewButton.textContent = 'View';
      viewButton.addEventListener('click', () => viewOfficer(String(officer._id ?? '')));
      actionCell.appendChild(viewButton);
      row.appendChild(actionCell);
      tbody.appendChild(row);
    });
  }

  async function viewOfficer(id) {
    const res = await fetch('/api/auth/officers/' + id, { headers: authHeaders() });
    const o = await res.json();
    if (!res.ok) return showToast(o.message || 'Failed', true);
    currentOfficer = o;
    const details = el('officerDetailBody');
    details.replaceChildren();
    const addDetail = (label, value) => {
      const paragraph = document.createElement('p');
      const strong = document.createElement('strong');
      strong.textContent = `${label}: `;
      paragraph.append(strong, document.createTextNode(String(value ?? '')));
      details.appendChild(paragraph);
    };
    addDetail('Name', o.name);
    addDetail('Email', o.email);
    addDetail('User ID', o.username || '—');
    addDetail('Role', roleLabel(o.role));
    addDetail('Department type', roleLabel(o.departmentType));
    addDetail('Department', o.department || '—');
    addDetail('State / District', `${o.state || ''} / ${o.district || ''}`);
    addDetail('Mobile', o.mobile || '—');
    addDetail('Address', o.address || '—');
    addDetail('Created by', o.createdByName || '—');
    addDetail('Assigned complaints', o.assignedComplaints ?? 0);
    addDetail('Active', o.isActive !== false ? 'Yes' : 'No');
    el('btnEditOfficer').hidden = !o.canEdit;
    new bootstrap.Modal(el('officerDetailModal')).show();
  }

  function openOfficerEdit() {
    if (!currentOfficer?.canEdit) return;
    el('editOfficerName').value = currentOfficer.name || '';
    el('editOfficerEmail').value = currentOfficer.email || '';
    el('editOfficerUsername').value = currentOfficer.username || '';
    el('editOfficerMobile').value = currentOfficer.mobile || '';
    el('editOfficerAddress').value = currentOfficer.address || '';
    el('editOfficerPassword').value = '';
    const detailModal = el('officerDetailModal');
    detailModal.addEventListener('hidden.bs.modal', () => new bootstrap.Modal(el('officerEditModal')).show(), { once: true });
    bootstrap.Modal.getInstance(detailModal)?.hide();
  }

  async function submitOfficerEdit() {
    if (!currentOfficer?._id || !currentOfficer.canEdit) return;
    const body = {
      name: el('editOfficerName').value.trim(),
      email: el('editOfficerEmail').value.trim(),
      username: el('editOfficerUsername').value.trim(),
      mobile: el('editOfficerMobile').value.trim(),
      address: el('editOfficerAddress').value.trim(),
      password: el('editOfficerPassword').value
    };
    if (!body.name || !body.email) return showToast('Name and email are required', true);
    const button = el('btnSaveOfficerEdit');
    button.disabled = true;
    try {
      const res = await fetch(`/api/auth/officers/${currentOfficer._id}`, {
        method: 'PATCH', headers: jsonHeaders(), body: JSON.stringify(body)
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) return showToast(result.message || 'Officer update failed', true);
      currentOfficer = { ...currentOfficer, ...result.user };
      bootstrap.Modal.getInstance(el('officerEditModal'))?.hide();
      showToast('Officer details updated');
      loadOfficersTable();
    } catch (err) {
      showToast(err.message || 'Officer update failed', true);
    } finally {
      button.disabled = false;
    }
  }

  document.querySelectorAll('[data-password-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const input = el(toggle.dataset.passwordToggle);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      toggle.querySelector('i')?.classList.toggle('bi-eye', !show);
      toggle.querySelector('i')?.classList.toggle('bi-eye-slash', show);
    });
  });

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
        ['municipal_admin', 'Municipal Admin'],
        ['xen_se', 'XEN / SE'],
        ['ae_sdo', 'AE / SDO'],
        ['je', 'Junior Engineer (JE)'],
        ['contractor', 'Contractor']
      ];
    } else if (myRole === 'municipal_admin') {
      opts = [
        ['xen_se', 'XEN / SE'],
        ['ae_sdo', 'AE / SDO'],
        ['je', 'Junior Engineer (JE)'],
        ['contractor', 'Contractor']
      ];
    }
    sel.replaceChildren(...opts.map(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }));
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
  el('btnEditOfficer')?.addEventListener('click', openOfficerEdit);
  el('btnSaveOfficerEdit')?.addEventListener('click', submitOfficerEdit);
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
  const st = el('sidebarTitle');
  if (st) st.textContent = `${roleLabel(myRole)} Panel`;

  /* Admin and Municipal Admin can create accounts; lower engineering roles can view subordinates. */
  if (!canCreateOfficers) el('navCreateOfficer')?.classList.add('d-none');
  if (isContractor) {
    el('navManageOfficers')?.classList.add('d-none');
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

const state = {
  admin: null,
  residents: [],
  households: [],
  visits: [],
  activities: [],
  requests: [],
  careTasks: [],
  stats: null
};

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));

const els = {
  loginView: $("#loginView"),
  appView: $("#appView"),
  loginForm: $("#loginForm"),
  pageTitle: $("#pageTitle"),
  adminName: $("#adminName"),
  toast: $("#toast"),
  residentDialog: $("#residentDialog"),
  residentForm: $("#residentForm"),
  residentDialogTitle: $("#residentDialogTitle"),
  visitDialog: $("#visitDialog"),
  visitForm: $("#visitForm"),
  requestDialog: $("#requestDialog"),
  requestForm: $("#requestForm"),
  careDialog: $("#careDialog"),
  careForm: $("#careForm"),
  residentNames: $("#residentNames"),
  residentTable: $("#residentTable"),
  householdList: $("#householdList"),
  visitList: $("#visitList"),
  requestList: $("#requestList"),
  careTaskList: $("#careTaskList"),
  activityList: $("#activityList"),
  gridBars: $("#gridBars"),
  ageSummary: $("#ageSummary"),
  focusList: $("#focusList"),
  sideAdmin: $("#sideAdmin"),
  sideResidents: $("#sideResidents"),
  sidePending: $("#sidePending"),
  overviewCommunity: $("#overviewCommunity"),
  overviewCommunityMeta: $("#overviewCommunityMeta"),
  overviewTodo: $("#overviewTodo"),
  overviewTodoMeta: $("#overviewTodoMeta"),
  overviewRisk: $("#overviewRisk"),
  overviewRiskMeta: $("#overviewRiskMeta"),
  overviewProgress: $("#overviewProgress"),
  overviewProgressMeta: $("#overviewProgressMeta"),
  serviceProgress: $("#serviceProgress"),
  activityPulse: $("#activityPulse")
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) showLogin();
    throw new Error(data.error || "请求失败");
  }
  return data;
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  window.setTimeout(() => els.toast.classList.remove("show"), 1800);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formToObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function percent(value, total) {
  if (!total) return 0;
  return Math.round((Number(value) / Number(total)) * 100);
}

function badge(text) {
  const value = String(text || "");
  let tone = "";
  if (["紧急", "待跟进", "待受理"].includes(value)) tone = "red";
  if (["处理中", "进行中", "待执行"].includes(value)) tone = "amber";
  if (["已完成", "已办结"].includes(value)) tone = "blue";
  return `<span class="badge ${tone}">${escapeHtml(value)}</span>`;
}

function getFilters() {
  const params = new URLSearchParams();
  const keyword = $("#keywordInput").value.trim();
  const grid = $("#gridFilter").value;
  const status = $("#statusFilter").value;
  const tag = $("#tagFilter").value;
  if (keyword) params.set("keyword", keyword);
  if (grid) params.set("grid", grid);
  if (status) params.set("status", status);
  if (tag) params.set("tag", tag);
  return params;
}

function showLogin() {
  state.admin = null;
  els.loginView.hidden = false;
  els.appView.hidden = true;
}

function showApp(admin) {
  state.admin = admin;
  els.adminName.textContent = `${admin.name} · ${admin.role}`;
  els.sideAdmin.textContent = admin.name;
  els.loginView.hidden = true;
  els.appView.hidden = false;
}

async function checkSession() {
  try {
    const data = await api("/api/auth/me");
    showApp(data.admin);
    await loadAll();
  } catch (error) {
    showLogin();
  }
}

async function login(event) {
  event.preventDefault();
  const payload = formToObject(els.loginForm);
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    showApp(data.admin);
    showToast("登录成功");
    await loadAll();
  } catch (error) {
    showToast(error.message);
  }
}

async function logout() {
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  showLogin();
  showToast("已退出登录");
}

async function loadAll() {
  const params = getFilters();
  const [stats, residents, households, visits, activities, requests, careTasks] =
    await Promise.all([
      api("/api/stats"),
      api(`/api/residents?${params}`),
      api("/api/households"),
      api("/api/visits"),
      api("/api/activities"),
      api("/api/requests"),
      api("/api/care-tasks")
    ]);

  state.stats = stats;
  state.residents = residents;
  state.households = households;
  state.visits = visits;
  state.activities = activities;
  state.requests = requests;
  state.careTasks = careTasks;

  renderAll();
}

function renderAll() {
  renderOverview();
  renderStats();
  renderResidents();
  renderHouseholds();
  renderVisits();
  renderRequests();
  renderCareTasks();
  renderActivities();
  renderResidentNames();
}

function renderOverview() {
  const stats = state.stats;
  const pendingRequests = state.requests.filter(item => item.status !== "已办结");
  const pendingCareTasks = state.careTasks.filter(item => item.status !== "已完成");
  const pendingVisits = state.visits.filter(item => item.status === "待跟进");
  const urgentRequests = state.requests.filter(item => item.priority === "紧急" && item.status !== "已办结");
  const completedTasks = state.careTasks.filter(item => item.status === "已完成").length;
  const closedRequests = state.requests.filter(item => item.status === "已办结").length;
  const serviceTotal = state.careTasks.length + state.requests.length;
  const serviceDone = completedTasks + closedRequests;
  const serviceRate = percent(serviceDone, serviceTotal);
  const enrolledRate = percent(
    state.activities.reduce((sum, item) => sum + Number(item.enrolled || 0), 0),
    state.activities.reduce((sum, item) => sum + Number(item.capacity || 0), 0)
  );
  const gridNames = Object.keys(stats.gridCounts || {});
  const todoTotal = pendingRequests.length + pendingCareTasks.length + pendingVisits.length;
  const riskTotal = urgentRequests.length + pendingVisits.length;

  els.sideResidents.textContent = stats.residents;
  els.sidePending.textContent = todoTotal;
  els.overviewCommunity.textContent = `${stats.households} 户 / ${stats.residents} 人`;
  els.overviewCommunityMeta.textContent = `${gridNames.length || 0} 个网格，${stats.careResidents} 名重点服务对象`;
  els.overviewTodo.textContent = todoTotal;
  els.overviewTodoMeta.textContent = `${pendingRequests.length} 条诉求、${pendingVisits.length} 条走访、${pendingCareTasks.length} 个关怀任务`;
  els.overviewRisk.textContent = riskTotal;
  els.overviewRiskMeta.textContent = `${urgentRequests.length} 条紧急诉求，${pendingVisits.length} 条走访待跟进`;
  els.overviewProgress.textContent = `${serviceRate}%`;
  els.overviewProgressMeta.textContent = `服务闭环 ${serviceDone}/${serviceTotal || 0}，活动报名率 ${enrolledRate}%`;

  const serviceRows = [
    { label: "关怀任务完成率", value: completedTasks, total: state.careTasks.length },
    { label: "民生诉求办结率", value: closedRequests, total: state.requests.length },
    { label: "活动报名饱和度", value: stats.enrolled, total: state.activities.reduce((sum, item) => sum + Number(item.capacity || 0), 0) }
  ];

  els.serviceProgress.innerHTML = serviceRows
    .map(item => {
      const rate = percent(item.value, item.total);
      return `
        <div class="progress-item">
          <header><strong>${escapeHtml(item.label)}</strong><span>${item.value}/${item.total || 0}</span></header>
          <div class="bar-track"><div class="bar-fill" style="width: ${Math.max(rate, item.total ? 5 : 0)}%"></div></div>
          <span>${rate}% 已完成</span>
        </div>
      `;
    })
    .join("");

  els.activityPulse.innerHTML =
    state.activities
      .slice(0, 4)
      .map(item => {
        const rate = Math.min(percent(item.enrolled, item.capacity), 100);
        return `
          <div class="compact-item">
            <header><strong>${escapeHtml(item.title)}</strong>${badge(item.status)}</header>
            <div class="bar-track"><div class="bar-fill" style="width: ${rate}%"></div></div>
            <p>${escapeHtml(item.date)} · ${escapeHtml(item.place)} · ${rate}% 容量</p>
          </div>
        `;
      })
      .join("") || `<div class="compact-item"><p>暂无活动安排</p></div>`;
}

function renderStats() {
  const stats = state.stats;
  $("#statResidents").textContent = stats.residents;
  $("#statCare").textContent = stats.careResidents;
  $("#statVisits").textContent = stats.pendingVisits;
  $("#statRequests").textContent = stats.openRequests;
  $("#statTasks").textContent = stats.openCareTasks;
  $("#statEnrolled").textContent = stats.enrolled;
  $("#statResidentsMeta").textContent = `${Object.keys(stats.gridCounts).length} 个网格已建档`;
  $("#statCareMeta").textContent = `${percent(stats.careResidents, stats.residents)}% 居民纳入重点服务`;
  $("#statVisitsMeta").textContent = stats.pendingVisits ? "请安排本周跟进" : "走访记录已闭环";
  $("#statRequestsMeta").textContent = `${percent(stats.openRequests, stats.requests)}% 诉求仍在办理`;
  $("#statTasksMeta").textContent = `${stats.careTasks - stats.openCareTasks}/${stats.careTasks} 已完成`;
  $("#statEnrolledMeta").textContent = `${stats.activities} 场活动正在维护`;

  const max = Math.max(...Object.values(stats.gridCounts), 1);
  els.gridBars.innerHTML = Object.entries(stats.gridCounts)
    .map(([name, count]) => {
      const width = Math.max((count / max) * 100, 8);
      return `
        <div class="bar-row">
          <span>${escapeHtml(name)}</span>
          <div class="bar-track"><div class="bar-fill" style="width: ${width}%"></div></div>
          <strong>${count}</strong>
        </div>
      `;
    })
    .join("");

  els.ageSummary.innerHTML = `
    <div><strong>${stats.ageGroups.children}</strong><span>儿童</span></div>
    <div><strong>${stats.ageGroups.adults}</strong><span>成人</span></div>
    <div><strong>${stats.ageGroups.seniors}</strong><span>老年</span></div>
  `;

  const focusItems = [
    ...state.requests
      .filter(item => item.status !== "已办结")
      .map(item => ({ type: "诉求", title: item.residentName, meta: item.category, text: item.content, status: item.status })),
    ...state.careTasks
      .filter(item => item.status !== "已完成")
      .map(item => ({ type: "任务", title: item.residentName, meta: item.type, text: item.note, status: item.status }))
  ].slice(0, 6);

  els.focusList.innerHTML =
    focusItems
      .map(item => `
        <div class="compact-item">
          <header><strong>${escapeHtml(item.type)} · ${escapeHtml(item.title)}</strong>${badge(item.status)}</header>
          <p>${escapeHtml(item.meta)}：${escapeHtml(item.text || "暂无备注")}</p>
        </div>
      `)
      .join("") || `<div class="compact-item"><p>暂无待处理事项</p></div>`;
}

function renderResidentNames() {
  els.residentNames.innerHTML = state.residents
    .map(item => `<option value="${escapeHtml(item.name)}"></option>`)
    .join("");
}

function renderResidents() {
  if (!state.residents.length) {
    els.residentTable.innerHTML = `<tr><td colspan="6">暂无符合条件的居民档案</td></tr>`;
    return;
  }

  els.residentTable.innerHTML = state.residents
    .map(item => {
      const tags = item.tags.map(tag => badge(tag)).join("");
      return `
        <tr>
          <td><strong>${escapeHtml(item.name)}</strong>${escapeHtml(item.gender)} · ${item.age} 岁 · ${escapeHtml(item.status)}</td>
          <td>${escapeHtml(item.phone)}<br>${escapeHtml(item.idCard || "未录入身份证")}</td>
          <td>${escapeHtml(item.address)}<br>${escapeHtml(item.grid)}</td>
          <td><div class="badge-row">${tags || badge("普通居民")}</div></td>
          <td>${escapeHtml(item.health)}<br>${escapeHtml(item.lastVisit || "未记录走访")}</td>
          <td>
            <div class="item-actions">
              <button class="text-btn" type="button" data-edit="${item.id}">编辑</button>
              <button class="text-btn danger" type="button" data-delete="${item.id}">删除</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderHouseholds() {
  els.householdList.innerHTML = state.households
    .map(item => `
      <div class="compact-item">
        <header><strong>${escapeHtml(item.building)} ${escapeHtml(item.unit)} ${escapeHtml(item.room)}</strong>${badge(item.type)}</header>
        <p>户主：${escapeHtml(item.head)} · ${item.members} 人 · ${escapeHtml(item.grid)}</p>
      </div>
    `)
    .join("");
}

function renderVisits() {
  els.visitList.innerHTML = state.visits
    .map(item => `
      <div class="compact-item ${item.status === "待跟进" ? "pending" : ""}">
        <header><strong>${escapeHtml(item.residentName)} · ${escapeHtml(item.method)}</strong>${badge(item.status)}</header>
        <p>${escapeHtml(item.date)} · ${escapeHtml(item.worker)}${item.followUp ? ` · 跟进 ${escapeHtml(item.followUp)}` : ""}</p>
        <p>${escapeHtml(item.result || "暂无详细记录")}</p>
        <div class="item-actions">
          ${item.status === "待跟进" ? `<button class="text-btn" type="button" data-visit-done="${item.id}">标记完成</button>` : ""}
        </div>
      </div>
    `)
    .join("");
}

function nextRequestStatus(status) {
  if (status === "待受理") return "处理中";
  if (status === "处理中") return "已办结";
  return "已办结";
}

function renderRequests() {
  els.requestList.innerHTML = state.requests
    .map(item => {
      const nextStatus = nextRequestStatus(item.status);
      return `
        <div class="compact-item">
          <header><strong>${escapeHtml(item.residentName)} · ${escapeHtml(item.category)}</strong>${badge(item.status)}</header>
          <p>${escapeHtml(item.date)} · ${escapeHtml(item.phone || "未留电话")} · ${escapeHtml(item.handler || "未分派")}</p>
          <p>${escapeHtml(item.content)}</p>
          <div class="item-actions">
            ${item.status !== "已办结" ? `<button class="text-btn" type="button" data-request-status="${item.id}" data-status="${nextStatus}">推进到${nextStatus}</button>` : ""}
            ${badge(item.priority)}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderCareTasks() {
  els.careTaskList.innerHTML = state.careTasks
    .map(item => `
      <article class="task-card">
        <header><strong>${escapeHtml(item.residentName)}</strong>${badge(item.status)}</header>
        <p>${escapeHtml(item.type)} · ${escapeHtml(item.dueDate)}</p>
        <p>责任人：${escapeHtml(item.worker || "未分派")}</p>
        <p>${escapeHtml(item.note || "暂无备注")}</p>
        <div class="item-actions">
          ${item.status !== "已完成" ? `<button class="text-btn" type="button" data-task-done="${item.id}">完成任务</button>` : ""}
        </div>
      </article>
    `)
    .join("");
}

function renderActivities() {
  els.activityList.innerHTML = state.activities
    .map(item => {
      const percent = Math.min((Number(item.enrolled) / Number(item.capacity)) * 100, 100);
      return `
        <div class="compact-item">
          <header><strong>${escapeHtml(item.title)}</strong>${badge(item.status)}</header>
          <p>${escapeHtml(item.date)} · ${escapeHtml(item.place)}</p>
          <div class="bar-track"><div class="bar-fill" style="width: ${percent}%"></div></div>
          <p>${escapeHtml(item.organizer)} · ${item.enrolled}/${item.capacity} 人</p>
          <div class="item-actions">
            <button class="text-btn" type="button" data-enroll="${item.id}">报名 +1</button>
            <button class="text-btn danger" type="button" data-cancel-enroll="${item.id}">取消 -1</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function switchView(view) {
  const titles = {
    dashboard: "工作看板",
    residents: "居民档案",
    operations: "走访诉求",
    care: "关怀任务",
    assets: "住户活动"
  };
  els.pageTitle.textContent = titles[view] || "工作看板";
  $$(".tabs button").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  $$(".view").forEach(panel => panel.classList.toggle("active", panel.id === `view${view[0].toUpperCase()}${view.slice(1)}`));
}

function openResidentDialog(resident) {
  els.residentForm.reset();
  els.residentDialogTitle.textContent = resident ? "编辑居民档案" : "新增居民档案";
  if (resident) {
    Object.entries(resident).forEach(([key, value]) => {
      const field = els.residentForm.elements[key];
      if (!field) return;
      field.value = Array.isArray(value) ? value.join(",") : value;
    });
  }
  els.residentDialog.showModal();
}

async function saveResident(event) {
  event.preventDefault();
  const payload = formToObject(els.residentForm);
  payload.tags = payload.tags
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);

  const id = payload.id;
  delete payload.id;

  if (id) {
    await api(`/api/residents/${id}`, { method: "PUT", body: JSON.stringify(payload) });
    showToast("居民档案已更新");
  } else {
    await api("/api/residents", { method: "POST", body: JSON.stringify(payload) });
    showToast("居民档案已新增");
  }
  els.residentDialog.close();
  await loadAll();
}

async function deleteResident(id) {
  const resident = state.residents.find(item => item.id === id);
  if (!resident || !confirm(`确定删除 ${resident.name} 的居民档案吗？`)) return;
  await api(`/api/residents/${id}`, { method: "DELETE" });
  showToast("居民档案已删除");
  await loadAll();
}

async function saveVisit(event) {
  event.preventDefault();
  const payload = formToObject(els.visitForm);
  await api("/api/visits", { method: "POST", body: JSON.stringify(payload) });
  els.visitDialog.close();
  els.visitForm.reset();
  showToast("走访记录已保存");
  await loadAll();
}

async function saveRequest(event) {
  event.preventDefault();
  const payload = formToObject(els.requestForm);
  if (!payload.date) payload.date = today();
  await api("/api/requests", { method: "POST", body: JSON.stringify(payload) });
  els.requestDialog.close();
  els.requestForm.reset();
  showToast("民生诉求已登记");
  await loadAll();
}

async function saveCareTask(event) {
  event.preventDefault();
  const payload = formToObject(els.careForm);
  await api("/api/care-tasks", { method: "POST", body: JSON.stringify(payload) });
  els.careDialog.close();
  els.careForm.reset();
  showToast("关怀任务已创建");
  await loadAll();
}

async function updateVisitStatus(id) {
  await api(`/api/visits/${id}`, { method: "PUT", body: JSON.stringify({ status: "已完成" }) });
  showToast("走访已完成");
  await loadAll();
}

async function updateRequestStatus(id, status) {
  await api(`/api/requests/${id}`, { method: "PUT", body: JSON.stringify({ status }) });
  showToast("诉求状态已更新");
  await loadAll();
}

async function completeCareTask(id) {
  await api(`/api/care-tasks/${id}`, { method: "PUT", body: JSON.stringify({ status: "已完成" }) });
  showToast("关怀任务已完成");
  await loadAll();
}

async function changeActivityEnrollment(id, action) {
  await api(`/api/activities/${id}/${action}`, { method: "POST" });
  showToast("活动人数已更新");
  await loadAll();
}

function exportResidents() {
  const blob = new Blob([JSON.stringify(state.residents, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "community-residents.json";
  link.click();
  URL.revokeObjectURL(url);
}

function openDialog(type) {
  if (type === "resident") openResidentDialog();
  if (type === "visit") {
    els.visitForm.reset();
    els.visitForm.elements.date.value = today();
    els.visitDialog.showModal();
  }
  if (type === "request") {
    els.requestForm.reset();
    els.requestForm.elements.date.value = today();
    els.requestDialog.showModal();
  }
  if (type === "care") {
    els.careForm.reset();
    els.careForm.elements.dueDate.value = today();
    els.careDialog.showModal();
  }
}

function closeDialog(type) {
  if (type === "resident") els.residentDialog.close();
  if (type === "visit") els.visitDialog.close();
  if (type === "request") els.requestDialog.close();
  if (type === "care") els.careDialog.close();
}

els.loginForm.addEventListener("submit", login);
$("#logoutBtn").addEventListener("click", logout);
$("#newResidentBtn").addEventListener("click", () => openResidentDialog());
$("#newVisitBtn").addEventListener("click", () => openDialog("visit"));
$("#newRequestBtn").addEventListener("click", () => openDialog("request"));
$("#newCareTaskBtn").addEventListener("click", () => openDialog("care"));
$("#exportBtn").addEventListener("click", exportResidents);

els.residentForm.addEventListener("submit", event => {
  saveResident(event).catch(error => showToast(error.message));
});
els.visitForm.addEventListener("submit", event => {
  saveVisit(event).catch(error => showToast(error.message));
});
els.requestForm.addEventListener("submit", event => {
  saveRequest(event).catch(error => showToast(error.message));
});
els.careForm.addEventListener("submit", event => {
  saveCareTask(event).catch(error => showToast(error.message));
});

$$("[data-close]").forEach(button => {
  button.addEventListener("click", () => closeDialog(button.dataset.close));
});

$$("[data-open]").forEach(button => {
  button.addEventListener("click", () => openDialog(button.dataset.open));
});

$$(".tabs button").forEach(button => {
  button.addEventListener("click", () => switchView(button.dataset.view));
});

$$("#keywordInput, #gridFilter, #statusFilter, #tagFilter").forEach(input => {
  input.addEventListener("input", () => loadAll().catch(error => showToast(error.message)));
});

document.addEventListener("click", event => {
  const editId = event.target.dataset.edit;
  const deleteId = event.target.dataset.delete;
  const visitDoneId = event.target.dataset.visitDone;
  const requestId = event.target.dataset.requestStatus;
  const taskDoneId = event.target.dataset.taskDone;
  const enrollId = event.target.dataset.enroll;
  const cancelEnrollId = event.target.dataset.cancelEnroll;

  if (editId) openResidentDialog(state.residents.find(item => item.id === editId));
  if (deleteId) deleteResident(deleteId).catch(error => showToast(error.message));
  if (visitDoneId) updateVisitStatus(visitDoneId).catch(error => showToast(error.message));
  if (requestId) updateRequestStatus(requestId, event.target.dataset.status).catch(error => showToast(error.message));
  if (taskDoneId) completeCareTask(taskDoneId).catch(error => showToast(error.message));
  if (enrollId) changeActivityEnrollment(enrollId, "enroll").catch(error => showToast(error.message));
  if (cancelEnrollId) changeActivityEnrollment(cancelEnrollId, "cancel").catch(error => showToast(error.message));
});

checkSession();

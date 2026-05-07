import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_FILE = path.join(process.cwd(), "data", "db.json");
const SESSION_COOKIE = "community_sid";
const SESSION_TTL = 1000 * 60 * 60 * 2;
const sessions = globalThis.__communitySessions || new Map();

globalThis.__communitySessions = sessions;

function readDb() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), "utf8");
}

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function error(status, message) {
  return json({ error: message }, status);
}

async function readBody(request) {
  const text = await request.text();
  if (!text) return {};
  if (text.length > 1024 * 1024) throw new Error("请求体过大");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("JSON 格式不正确");
  }
}

function parseCookies(request) {
  return String(request.headers.get("cookie") || "")
    .split(";")
    .map(item => item.trim())
    .filter(Boolean)
    .reduce((result, item) => {
      const index = item.indexOf("=");
      if (index === -1) return result;
      result[item.slice(0, index)] = decodeURIComponent(item.slice(index + 1));
      return result;
    }, {});
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 120000, 32, "sha256").toString("hex");
}

function safeAdmin(admin) {
  return {
    username: admin.username,
    name: admin.name,
    role: admin.role,
    grid: admin.grid
  };
}

function findSession(request) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function createSession(admin) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, {
    admin: safeAdmin(admin),
    expiresAt: Date.now() + SESSION_TTL
  });
  return token;
}

function clearSession(token) {
  if (token) sessions.delete(token);
}

function sessionCookie(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`;
}

function expiredSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function requireLogin(request, resource) {
  if (resource === "auth") return true;
  return Boolean(findSession(request));
}

function nextId(items, prefix) {
  const max = items.reduce((value, item) => {
    const number = Number(String(item.id || "").replace(prefix, ""));
    return Number.isFinite(number) ? Math.max(value, number) : value;
  }, 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

function normalizeTags(value) {
  if (Array.isArray(value)) {
    return value.map(tag => String(tag).trim()).filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map(tag => tag.trim())
    .filter(Boolean);
}

function normalizeResident(payload, existing = {}) {
  return {
    ...existing,
    name: String(payload.name || existing.name || "").trim(),
    gender: payload.gender || existing.gender || "男",
    age: Number(payload.age || existing.age || 0),
    phone: String(payload.phone || existing.phone || "").trim(),
    idCard: String(payload.idCard || existing.idCard || "").trim(),
    address: String(payload.address || existing.address || "").trim(),
    householdId: String(payload.householdId || existing.householdId || "").trim(),
    grid: payload.grid || existing.grid || "第一网格",
    politicalStatus: payload.politicalStatus || existing.politicalStatus || "群众",
    occupation: String(payload.occupation || existing.occupation || "").trim(),
    health: String(payload.health || existing.health || "良好").trim(),
    tags: normalizeTags(payload.tags ?? existing.tags),
    status: payload.status || existing.status || "常住",
    lastVisit: payload.lastVisit || existing.lastVisit || "",
    remark: String(payload.remark || existing.remark || "").trim()
  };
}

function validateResident(resident) {
  if (!resident.name) return "姓名不能为空";
  if (!resident.phone) return "联系电话不能为空";
  if (!resident.address) return "居住地址不能为空";
  if (!Number.isInteger(resident.age) || resident.age < 0 || resident.age > 120) {
    return "年龄需为 0-120 的整数";
  }
  return "";
}

function buildStats(db) {
  const careTags = ["独居老人", "残障人士", "低保家庭", "慢病随访"];
  const careResidents = db.residents.filter(item =>
    item.tags.some(tag => careTags.includes(tag))
  );
  const gridCounts = db.residents.reduce((result, item) => {
    result[item.grid] = (result[item.grid] || 0) + 1;
    return result;
  }, {});
  const ageGroups = db.residents.reduce(
    (result, item) => {
      if (item.age < 18) result.children += 1;
      else if (item.age < 60) result.adults += 1;
      else result.seniors += 1;
      return result;
    },
    { children: 0, adults: 0, seniors: 0 }
  );
  const openRequests = db.requests.filter(item => item.status !== "已办结");
  const openCareTasks = db.careTasks.filter(item => item.status !== "已完成");

  return {
    residents: db.residents.length,
    households: db.households.length,
    careResidents: careResidents.length,
    pendingVisits: db.visits.filter(item => item.status === "待跟进").length,
    activities: db.activities.length,
    enrolled: db.activities.reduce((sum, item) => sum + Number(item.enrolled || 0), 0),
    requests: db.requests.length,
    openRequests: openRequests.length,
    careTasks: db.careTasks.length,
    openCareTasks: openCareTasks.length,
    gridCounts,
    ageGroups
  };
}

function filterResidents(residents, query) {
  const keyword = (query.get("keyword") || "").trim().toLowerCase();
  const grid = query.get("grid") || "";
  const status = query.get("status") || "";
  const tag = query.get("tag") || "";

  return residents.filter(item => {
    const matchedKeyword =
      !keyword ||
      [item.name, item.phone, item.address, item.occupation, item.remark]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    const matchedGrid = !grid || item.grid === grid;
    const matchedStatus = !status || item.status === status;
    const matchedTag = !tag || item.tags.includes(tag);
    return matchedKeyword && matchedGrid && matchedStatus && matchedTag;
  });
}

function sortByDate(items, field = "date") {
  return [...items].sort((a, b) => String(b[field] || "").localeCompare(String(a[field] || "")));
}

function updateById(items, id, patch) {
  const index = items.findIndex(item => item.id === id);
  if (index === -1) return null;
  const cleanPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined)
  );
  items[index] = { ...items[index], ...cleanPatch };
  return items[index];
}

async function handleAuth(request, action) {
  const db = readDb();

  if (request.method === "POST" && action === "login") {
    const payload = await readBody(request);
    const username = String(payload.username || "").trim();
    const password = String(payload.password || "");
    const admin = db.admins.find(item => item.username === username && item.enabled);
    if (!admin || admin.passwordHash !== hashPassword(password, admin.salt)) {
      return error(401, "管理员账号或密码不正确");
    }
    admin.lastLoginAt = new Date().toISOString();
    writeDb(db);
    const token = createSession(admin);
    return json({ admin: safeAdmin(admin) }, 200, { "Set-Cookie": sessionCookie(token) });
  }

  if (request.method === "GET" && action === "me") {
    const session = findSession(request);
    if (!session) return error(401, "未登录");
    return json({ admin: session.admin });
  }

  if (request.method === "POST" && action === "logout") {
    const session = findSession(request);
    clearSession(session && session.token);
    return json({ ok: true }, 200, { "Set-Cookie": expiredSessionCookie() });
  }

  return error(404, "认证接口不存在");
}

async function handleResidents(request, db, url, id) {
  if (request.method === "GET") return json(filterResidents(db.residents, url.searchParams));

  if (request.method === "POST") {
    const resident = normalizeResident(await readBody(request));
    const validationError = validateResident(resident);
    if (validationError) return error(400, validationError);
    resident.id = nextId(db.residents, "R");
    db.residents.unshift(resident);
    writeDb(db);
    return json(resident, 201);
  }

  if (request.method === "PUT" && id) {
    const index = db.residents.findIndex(item => item.id === id);
    if (index === -1) return error(404, "居民档案不存在");
    const resident = normalizeResident(await readBody(request), db.residents[index]);
    resident.id = id;
    const validationError = validateResident(resident);
    if (validationError) return error(400, validationError);
    db.residents[index] = resident;
    writeDb(db);
    return json(resident);
  }

  if (request.method === "DELETE" && id) {
    const before = db.residents.length;
    db.residents = db.residents.filter(item => item.id !== id);
    if (db.residents.length === before) return error(404, "居民档案不存在");
    writeDb(db);
    return json({ ok: true });
  }

  return error(405, "不支持的居民档案操作");
}

async function handleVisits(request, db, id) {
  if (request.method === "GET") return json(sortByDate(db.visits));

  if (request.method === "POST") {
    const payload = await readBody(request);
    if (!payload.residentName || !payload.worker || !payload.date) {
      return error(400, "走访对象、网格员和日期不能为空");
    }
    const visit = {
      id: nextId(db.visits, "V"),
      residentId: payload.residentId || "",
      residentName: String(payload.residentName).trim(),
      worker: String(payload.worker).trim(),
      date: payload.date,
      method: payload.method || "入户走访",
      result: String(payload.result || "").trim(),
      followUp: payload.followUp || "",
      status: payload.status || "待跟进"
    };
    db.visits.unshift(visit);
    writeDb(db);
    return json(visit, 201);
  }

  if (request.method === "PUT" && id) {
    const payload = await readBody(request);
    const visit = updateById(db.visits, id, {
      worker: payload.worker,
      method: payload.method,
      result: payload.result,
      followUp: payload.followUp,
      status: payload.status
    });
    if (!visit) return error(404, "走访记录不存在");
    writeDb(db);
    return json(visit);
  }

  return error(405, "不支持的走访操作");
}

async function handleRequests(request, db, id) {
  if (request.method === "GET") return json(sortByDate(db.requests));

  if (request.method === "POST") {
    const payload = await readBody(request);
    if (!payload.residentName || !payload.category || !payload.content) {
      return error(400, "诉求人、类型和内容不能为空");
    }
    const serviceRequest = {
      id: nextId(db.requests, "Q"),
      residentName: String(payload.residentName).trim(),
      phone: String(payload.phone || "").trim(),
      category: payload.category,
      content: String(payload.content).trim(),
      priority: payload.priority || "普通",
      date: payload.date || new Date().toISOString().slice(0, 10),
      handler: String(payload.handler || "").trim(),
      status: payload.status || "待受理"
    };
    db.requests.unshift(serviceRequest);
    writeDb(db);
    return json(serviceRequest, 201);
  }

  if (request.method === "PUT" && id) {
    const payload = await readBody(request);
    const serviceRequest = updateById(db.requests, id, {
      handler: payload.handler,
      priority: payload.priority,
      status: payload.status,
      content: payload.content
    });
    if (!serviceRequest) return error(404, "诉求记录不存在");
    writeDb(db);
    return json(serviceRequest);
  }

  if (request.method === "DELETE" && id) {
    db.requests = db.requests.filter(item => item.id !== id);
    writeDb(db);
    return json({ ok: true });
  }

  return error(405, "不支持的诉求操作");
}

async function handleCareTasks(request, db, id) {
  if (request.method === "GET") return json(sortByDate(db.careTasks, "dueDate"));

  if (request.method === "POST") {
    const payload = await readBody(request);
    if (!payload.residentName || !payload.type || !payload.dueDate) {
      return error(400, "服务对象、任务类型和计划日期不能为空");
    }
    const task = {
      id: nextId(db.careTasks, "T"),
      residentId: payload.residentId || "",
      residentName: String(payload.residentName).trim(),
      type: payload.type,
      dueDate: payload.dueDate,
      worker: String(payload.worker || "").trim(),
      status: payload.status || "待执行",
      note: String(payload.note || "").trim()
    };
    db.careTasks.unshift(task);
    writeDb(db);
    return json(task, 201);
  }

  if (request.method === "PUT" && id) {
    const payload = await readBody(request);
    const task = updateById(db.careTasks, id, {
      worker: payload.worker,
      status: payload.status,
      note: payload.note
    });
    if (!task) return error(404, "关怀任务不存在");
    writeDb(db);
    return json(task);
  }

  if (request.method === "DELETE" && id) {
    db.careTasks = db.careTasks.filter(item => item.id !== id);
    writeDb(db);
    return json({ ok: true });
  }

  return error(405, "不支持的关怀任务操作");
}

async function handleActivities(request, db, id, action) {
  if (request.method === "GET") return json(sortByDate(db.activities));

  if (request.method === "POST" && id && ["enroll", "cancel"].includes(action)) {
    const activity = db.activities.find(item => item.id === id);
    if (!activity) return error(404, "活动不存在");
    if (action === "enroll") {
      if (activity.enrolled >= activity.capacity) return error(400, "活动名额已满");
      activity.enrolled += 1;
    } else {
      activity.enrolled = Math.max(0, activity.enrolled - 1);
    }
    writeDb(db);
    return json(activity);
  }

  return error(405, "不支持的活动操作");
}

export async function handleApi(request, segments) {
  const [resource, id, action] = segments;
  const url = new URL(request.url);

  try {
    if (resource === "auth") return handleAuth(request, id);
    if (!requireLogin(request, resource)) return error(401, "请先登录管理员账号");

    const db = readDb();

    if (request.method === "GET" && resource === "stats") return json(buildStats(db));
    if (resource === "residents") return handleResidents(request, db, url, id);
    if (resource === "visits") return handleVisits(request, db, id);
    if (resource === "requests") return handleRequests(request, db, id);
    if (resource === "care-tasks") return handleCareTasks(request, db, id);
    if (resource === "activities") return handleActivities(request, db, id, action);
    if (request.method === "GET" && resource === "households") return json(db.households);

    return error(404, "接口不存在");
  } catch (caught) {
    return error(500, caught.message || "服务器内部错误");
  }
}

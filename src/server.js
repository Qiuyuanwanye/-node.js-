const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_FILE = path.join(ROOT, "data", "db.json");
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = "community_sid";
const SESSION_TTL = 1000 * 60 * 60 * 2;
const sessions = new Map();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

function readDb() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), "utf8");
}

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data));
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        req.destroy();
        reject(new Error("请求体过大"));
      }
    });
    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("JSON 格式不正确"));
      }
    });
  });
}

function parseCookies(req) {
  return String(req.headers.cookie || "")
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

function findSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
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

function requireLogin(req, res, resource) {
  if (resource === "auth") return true;
  const session = findSession(req);
  if (!session) {
    sendError(res, 401, "请先登录管理员账号");
    return false;
  }
  req.admin = session.admin;
  return true;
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

async function handleAuth(req, res, action) {
  const db = readDb();

  if (req.method === "POST" && action === "login") {
    const payload = await readBody(req);
    const username = String(payload.username || "").trim();
    const password = String(payload.password || "");
    const admin = db.admins.find(item => item.username === username && item.enabled);
    if (!admin || admin.passwordHash !== hashPassword(password, admin.salt)) {
      sendError(res, 401, "管理员账号或密码不正确");
      return;
    }
    admin.lastLoginAt = new Date().toISOString();
    writeDb(db);
    const token = createSession(admin);
    sendJson(res, 200, { admin: safeAdmin(admin) }, { "Set-Cookie": sessionCookie(token) });
    return;
  }

  if (req.method === "GET" && action === "me") {
    const session = findSession(req);
    if (!session) {
      sendError(res, 401, "未登录");
      return;
    }
    sendJson(res, 200, { admin: session.admin });
    return;
  }

  if (req.method === "POST" && action === "logout") {
    const session = findSession(req);
    clearSession(session && session.token);
    sendJson(res, 200, { ok: true }, { "Set-Cookie": expiredSessionCookie() });
    return;
  }

  sendError(res, 404, "认证接口不存在");
}

async function handleResidents(req, res, db, url, id) {
  if (req.method === "GET") {
    sendJson(res, 200, filterResidents(db.residents, url.searchParams));
    return;
  }

  if (req.method === "POST") {
    const payload = await readBody(req);
    const resident = normalizeResident(payload);
    const error = validateResident(resident);
    if (error) {
      sendError(res, 400, error);
      return;
    }
    resident.id = nextId(db.residents, "R");
    db.residents.unshift(resident);
    writeDb(db);
    sendJson(res, 201, resident);
    return;
  }

  if (req.method === "PUT" && id) {
    const index = db.residents.findIndex(item => item.id === id);
    if (index === -1) {
      sendError(res, 404, "居民档案不存在");
      return;
    }
    const payload = await readBody(req);
    const resident = normalizeResident(payload, db.residents[index]);
    resident.id = id;
    const error = validateResident(resident);
    if (error) {
      sendError(res, 400, error);
      return;
    }
    db.residents[index] = resident;
    writeDb(db);
    sendJson(res, 200, resident);
    return;
  }

  if (req.method === "DELETE" && id) {
    const before = db.residents.length;
    db.residents = db.residents.filter(item => item.id !== id);
    if (db.residents.length === before) {
      sendError(res, 404, "居民档案不存在");
      return;
    }
    writeDb(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendError(res, 405, "不支持的居民档案操作");
}

async function handleVisits(req, res, db, id) {
  if (req.method === "GET") {
    sendJson(res, 200, sortByDate(db.visits));
    return;
  }

  if (req.method === "POST") {
    const payload = await readBody(req);
    if (!payload.residentName || !payload.worker || !payload.date) {
      sendError(res, 400, "走访对象、网格员和日期不能为空");
      return;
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
    sendJson(res, 201, visit);
    return;
  }

  if (req.method === "PUT" && id) {
    const payload = await readBody(req);
    const visit = updateById(db.visits, id, {
      worker: payload.worker,
      method: payload.method,
      result: payload.result,
      followUp: payload.followUp,
      status: payload.status
    });
    if (!visit) {
      sendError(res, 404, "走访记录不存在");
      return;
    }
    writeDb(db);
    sendJson(res, 200, visit);
    return;
  }

  sendError(res, 405, "不支持的走访操作");
}

async function handleRequests(req, res, db, id) {
  if (req.method === "GET") {
    sendJson(res, 200, sortByDate(db.requests));
    return;
  }

  if (req.method === "POST") {
    const payload = await readBody(req);
    if (!payload.residentName || !payload.category || !payload.content) {
      sendError(res, 400, "诉求人、类型和内容不能为空");
      return;
    }
    const request = {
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
    db.requests.unshift(request);
    writeDb(db);
    sendJson(res, 201, request);
    return;
  }

  if (req.method === "PUT" && id) {
    const payload = await readBody(req);
    const request = updateById(db.requests, id, {
      handler: payload.handler,
      priority: payload.priority,
      status: payload.status,
      content: payload.content
    });
    if (!request) {
      sendError(res, 404, "诉求记录不存在");
      return;
    }
    writeDb(db);
    sendJson(res, 200, request);
    return;
  }

  if (req.method === "DELETE" && id) {
    db.requests = db.requests.filter(item => item.id !== id);
    writeDb(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendError(res, 405, "不支持的诉求操作");
}

async function handleCareTasks(req, res, db, id) {
  if (req.method === "GET") {
    sendJson(res, 200, sortByDate(db.careTasks, "dueDate"));
    return;
  }

  if (req.method === "POST") {
    const payload = await readBody(req);
    if (!payload.residentName || !payload.type || !payload.dueDate) {
      sendError(res, 400, "服务对象、任务类型和计划日期不能为空");
      return;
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
    sendJson(res, 201, task);
    return;
  }

  if (req.method === "PUT" && id) {
    const payload = await readBody(req);
    const task = updateById(db.careTasks, id, {
      worker: payload.worker,
      status: payload.status,
      note: payload.note
    });
    if (!task) {
      sendError(res, 404, "关怀任务不存在");
      return;
    }
    writeDb(db);
    sendJson(res, 200, task);
    return;
  }

  if (req.method === "DELETE" && id) {
    db.careTasks = db.careTasks.filter(item => item.id !== id);
    writeDb(db);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendError(res, 405, "不支持的关怀任务操作");
}

async function handleActivities(req, res, db, id, action) {
  if (req.method === "GET") {
    sendJson(res, 200, sortByDate(db.activities));
    return;
  }

  if (req.method === "POST" && id && ["enroll", "cancel"].includes(action)) {
    const activity = db.activities.find(item => item.id === id);
    if (!activity) {
      sendError(res, 404, "活动不存在");
      return;
    }
    if (action === "enroll") {
      if (activity.enrolled >= activity.capacity) {
        sendError(res, 400, "活动名额已满");
        return;
      }
      activity.enrolled += 1;
    } else {
      activity.enrolled = Math.max(0, activity.enrolled - 1);
    }
    writeDb(db);
    sendJson(res, 200, activity);
    return;
  }

  sendError(res, 405, "不支持的活动操作");
}

async function handleApi(req, res, url) {
  const segments = url.pathname.split("/").filter(Boolean);
  const resource = segments[1];
  const id = segments[2];
  const action = segments[3];

  if (resource === "auth") {
    await handleAuth(req, res, id);
    return;
  }

  if (!requireLogin(req, res, resource)) return;

  const db = readDb();

  if (req.method === "GET" && resource === "stats") {
    sendJson(res, 200, buildStats(db));
    return;
  }

  if (resource === "residents") {
    await handleResidents(req, res, db, url, id);
    return;
  }

  if (resource === "visits") {
    await handleVisits(req, res, db, id);
    return;
  }

  if (resource === "requests") {
    await handleRequests(req, res, db, id);
    return;
  }

  if (resource === "care-tasks") {
    await handleCareTasks(req, res, db, id);
    return;
  }

  if (resource === "activities") {
    await handleActivities(req, res, db, id, action);
    return;
  }

  if (req.method === "GET" && resource === "households") {
    sendJson(res, 200, db.households);
    return;
  }

  sendError(res, 404, "接口不存在");
}

function serveStatic(req, res, url) {
  const requestPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requestPath));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendError(res, 403, "无权访问该资源");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendError(res, 404, "页面不存在");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  } catch (error) {
    sendError(res, 500, error.message || "服务器内部错误");
  }
});

server.listen(PORT, () => {
  console.log(`社区人员信息管理系统已启动：http://localhost:${PORT}`);
});

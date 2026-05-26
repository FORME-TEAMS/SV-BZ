function requiredString(value, field) {
  const v = String(value || '').trim();
  if (!v) return `${field} обязателен`;
  return '';
}

function validateScheduleWorkerPayload(body = {}) {
  const errors = [requiredString(body.fullname, 'fullname')].filter(Boolean);
  const roleType = String(body.roleType || '').trim();
  if (roleType && !['engineer', 'courier'].includes(roleType)) errors.push('roleType некорректен');
  return { valid: errors.length === 0, errors };
}

function normalizeCityScopeInput(cityScope) {
  if (Array.isArray(cityScope)) return cityScope.map((city) => String(city || "").trim()).filter(Boolean);
  if (typeof cityScope === "string") {
    try {
      const parsed = JSON.parse(cityScope);
      if (Array.isArray(parsed)) return parsed.map((city) => String(city || "").trim()).filter(Boolean);
    } catch (_) {
      return cityScope.split(",").map((city) => String(city || "").trim()).filter(Boolean);
    }
  }
  return [];
}

function validateUserPayload(body = {}, isCreate = true) {
  const errors = [];
  if (isCreate) {
    const e1 = requiredString(body.login, 'login');
    const e2 = requiredString(body.password, 'password');
    if (e1) errors.push(e1);
    if (e2) errors.push(e2);
  }
  if (body.role && !['admin', 'manager', 'viewer'].includes(String(body.role))) errors.push('role некорректен');
  if (body.cityScope !== undefined && !Array.isArray(body.cityScope) && typeof body.cityScope !== 'string') errors.push('cityScope некорректен');

  const role = String(body.role || '');
  const scope = normalizeCityScopeInput(body.cityScope);
  if (role === 'manager' && scope.length !== 1) errors.push('Для менеджера должен быть выбран ровно один город');
  return { valid: errors.length === 0, errors };
}

module.exports = { validateScheduleWorkerPayload, validateUserPayload };

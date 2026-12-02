(function (global) {
  const TOKEN_KEY = 'sp_token';
  const CACHE_KEY = 'sp_cache_v1';

  class ApiClient {
    getToken() {
      return localStorage.getItem(TOKEN_KEY);
    }

    setToken(token) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    }

    getCache(key, fallback = null) {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return key in parsed ? parsed[key] : fallback;
      } catch {
        return fallback;
      }
    }

    setCache(key, value) {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        parsed[key] = value;
        localStorage.setItem(CACHE_KEY, JSON.stringify(parsed));
      } catch {
        // ignore quota errors
      }
    }

    clearCache() {
      localStorage.removeItem(CACHE_KEY);
    }

    async request(method, path, body = undefined) {
      const headers = { 'Content-Type': 'application/json' };
      const token = this.getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'Ошибка сервера');
        err.status = res.status;
        err.field = data.field || null;
        err.details = data.details || null;
        if (res.status === 401 && !path.startsWith('/api/auth/login')) {
          this.setToken(null);
          global.dispatchEvent(new CustomEvent('sp:unauthorized'));
        }
        throw err;
      }
      return data;
    }

    // Auth & settings
    register(data) { return this.request('POST', '/api/auth/register', data); }
    login(data) { return this.request('POST', '/api/auth/login', data); }
    loginDemo() { return this.request('POST', '/api/auth/demo'); }
    logout() { return this.request('POST', '/api/auth/logout'); }
    me() { return this.request('GET', '/api/auth/me'); }
    updateProfile(data) { return this.request('PUT', '/api/auth/profile', data); }
    changePassword(data) { return this.request('POST', '/api/auth/change-password', data); }
    getSettings() { return this.request('GET', '/api/settings'); }
    updateSettings(data) { return this.request('PUT', '/api/settings', data); }

    // Subjects & Categories
    getSubjects() { return this.request('GET', '/api/subjects'); }
    createSubject(data) { return this.request('POST', '/api/subjects', data); }
    updateSubject(id, data) { return this.request('PUT', `/api/subjects/${encodeURIComponent(id)}`, data); }
    deleteSubject(id, confirm = false) {
      return this.request('DELETE', `/api/subjects/${encodeURIComponent(id)}${confirm ? '?confirm=true' : ''}`);
    }

    getCategories() { return this.request('GET', '/api/categories'); }
    createCategory(data) { return this.request('POST', '/api/categories', data); }
    updateCategory(id, data) { return this.request('PUT', `/api/categories/${encodeURIComponent(id)}`, data); }
    deleteCategory(id) { return this.request('DELETE', `/api/categories/${encodeURIComponent(id)}`); }

    // Tasks & Reminders
    getTasks(params = {}) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, v);
      }
      const query = qs.toString();
      return this.request('GET', `/api/tasks${query ? '?' + query : ''}`);
    }
    getTask(id) { return this.request('GET', `/api/tasks/${encodeURIComponent(id)}`); }
    createTask(data) { return this.request('POST', '/api/tasks', data); }
    updateTask(id, data) { return this.request('PUT', `/api/tasks/${encodeURIComponent(id)}`, data); }
    deleteTask(id) { return this.request('DELETE', `/api/tasks/${encodeURIComponent(id)}`); }
    markTaskDone(id) { return this.request('POST', `/api/tasks/${encodeURIComponent(id)}/done`); }
    reopenTask(id) { return this.request('POST', `/api/tasks/${encodeURIComponent(id)}/reopen`); }
    addReminder(taskId, data) { return this.request('POST', `/api/tasks/${encodeURIComponent(taskId)}/reminders`, data); }
    deleteReminder(id) { return this.request('DELETE', `/api/reminders/${encodeURIComponent(id)}`); }

    // Schedule
    getDaySchedule(date) { return this.request('GET', `/api/schedule?date=${encodeURIComponent(date)}`); }
    getWeekSchedule(weekStart) {
      return this.request('GET', `/api/schedule${weekStart ? '?week=' + encodeURIComponent(weekStart) : ''}`);
    }
    addScheduleItem(data) { return this.request('POST', '/api/schedule', data); }
    updateScheduleItem(id, data) { return this.request('PUT', `/api/schedule/${encodeURIComponent(id)}`, data); }
    deleteScheduleItem(id) { return this.request('DELETE', `/api/schedule/${encodeURIComponent(id)}`); }

    // Stats & Notifications
    getStats(from, to) {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const q = qs.toString();
      return this.request('GET', `/api/stats${q ? '?' + q : ''}`);
    }
    getNotifications() { return this.request('GET', '/api/notifications'); }
    markNotificationsRead() { return this.request('POST', '/api/notifications'); }
  }

  global.spApi = new ApiClient();
})(window);

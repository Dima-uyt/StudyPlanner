const { TaskStatus } = require('../models/entities');
const { addDays, getStartOfWeek, parseLocalDate, toDateOnly } = require('../utils/dateUtils');

class StatisticsService {
  constructor(store, taskService = null) {
    this.store = store;
    this.taskService = taskService;
  }

  _resolveRange(fromInput, toInput) {
    const now = new Date();
    const fromDate = fromInput ? parseLocalDate(fromInput) : getStartOfWeek(now);
    fromDate.setHours(0, 0, 0, 0);
    const toDate = toInput ? parseLocalDate(toInput) : addDays(fromDate, 6);
    toDate.setHours(23, 59, 59, 999);
    return { fromDate, toDate };
  }

  _getPeriodTasks(userId, fromDate, toDate) {
    if (this.taskService) {
      this.taskService.updateOverdueStatuses();
    }
    const fromMs = fromDate.getTime();
    const toMs = toDate.getTime();
    return this.store.data.tasks.filter((t) => {
      if (t.userId !== userId) return false;
      const dl = new Date(t.deadline).getTime();
      return dl >= fromMs && dl <= toMs;
    });
  }

  getSummary(userId, fromInput, toInput) {
    const { fromDate, toDate } = this._resolveRange(fromInput, toInput);
    const tasks = this._getPeriodTasks(userId, fromDate, toDate);

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === TaskStatus.DONE).length;
    const overdueTasks = tasks.filter((t) => t.status === TaskStatus.OVERDUE).length;
    const inProgressTasks = tasks.filter(
      (t) => t.status === TaskStatus.NEW || t.status === TaskStatus.IN_PROGRESS
    ).length;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      periodFrom: toDateOnly(fromDate),
      periodTo: toDateOnly(toDate),
      totalTasks,
      completedTasks,
      overdueTasks,
      inProgressTasks,
      completionRate,
      completedByDay: this.getCompletedByDay(userId, fromInput, toInput),
      bySubject: this.getBySubject(userId, fromInput, toInput),
    };
  }

  getCompletedByDay(userId, fromInput, toInput) {
    const { fromDate, toDate } = this._resolveRange(fromInput, toInput);
    const userTasks = this.store.data.tasks.filter(
      (t) => t.userId === userId && t.status === TaskStatus.DONE && t.completedAt
    );

    const dayMap = new Map();
    const daysDiff = Math.min(31, Math.max(1, Math.round((toDate - fromDate) / 86400000) + 1));
    for (let i = 0; i < daysDiff; i++) {
      const d = addDays(fromDate, i);
      dayMap.set(toDateOnly(d), 0);
    }

    for (const t of userTasks) {
      const completedDay = toDateOnly(t.completedAt);
      if (dayMap.has(completedDay)) {
        dayMap.set(completedDay, dayMap.get(completedDay) + 1);
      }
    }

    return Array.from(dayMap.entries()).map(([date, count]) => ({ date, count }));
  }

  getBySubject(userId, fromInput, toInput) {
    const { fromDate, toDate } = this._resolveRange(fromInput, toInput);
    const tasks = this._getPeriodTasks(userId, fromDate, toDate);
    const subjects = this.store.data.subjects.filter((s) => s.userId === userId);

    return subjects
      .map((s) => {
        const subTasks = tasks.filter((t) => t.subjectId === s.id);
        const completed = subTasks.filter((t) => t.status === TaskStatus.DONE).length;
        const active = subTasks.length - completed;
        return {
          subjectId: s.id,
          title: s.title,
          color: s.color,
          total: subTasks.length,
          completed,
          active,
          rate: subTasks.length > 0 ? Math.round((completed / subTasks.length) * 100) : 0,
        };
      })
      .filter((item) => item.total > 0 || subjects.length <= 8);
  }

  getProductivity(userId, fromInput, toInput) {
    const { fromDate, toDate } = this._resolveRange(fromInput, toInput);
    const tasks = this._getPeriodTasks(userId, fromDate, toDate);
    if (tasks.length === 0) return 0;
    const completed = tasks.filter((t) => t.status === TaskStatus.DONE).length;
    return Math.round((completed / tasks.length) * 100);
  }
}

module.exports = { StatisticsService };

const { AppError, ScheduleItem, RepeatType } = require('../models/entities');
const {
  addDays,
  getIsoDayOfWeek,
  getStartOfWeek,
  getWeekParity,
  normalizeTimeHHMM,
  parseLocalDate,
  parseTimeToMinutes,
  toDateOnly,
} = require('../utils/dateUtils');

class ScheduleService {
  constructor(store) {
    this.store = store;
  }

  _validateItem(userId, item, ignoreId = null) {
    const subject = this.store.data.subjects.find((s) => s.id === item.subjectId && s.userId === userId);
    if (!subject) {
      throw new AppError('Выберите существующий предмет', 400, 'subjectId');
    }
    if (!Number.isInteger(item.dayOfWeek) || item.dayOfWeek < 1 || item.dayOfWeek > 7) {
      throw new AppError('День недели должен быть от 1 до 7', 400, 'dayOfWeek');
    }
    const startMin = parseTimeToMinutes(item.startTime);
    const endMin = parseTimeToMinutes(item.endTime);
    if (Number.isNaN(startMin) || Number.isNaN(endMin)) {
      throw new AppError('Укажите время в формате ЧЧ:ММ', 400, 'startTime');
    }
    if (endMin <= startMin) {
      throw new AppError('Время окончания должно быть позже времени начала', 400, 'endTime');
    }

    const existing = this.store.data.scheduleItems.filter(
      (s) => s.userId === userId && s.id !== ignoreId
    );
    for (const otherData of existing) {
      const other = new ScheduleItem(otherData);
      if (item.overlapsWith(other)) {
        const otherSub = this.store.data.subjects.find((s) => s.id === other.subjectId);
        throw new AppError(
          `Пересечение с занятием «${otherSub ? otherSub.title : 'Предмет'}» (${other.startTime}–${other.endTime})`,
          409,
          'startTime'
        );
      }
    }
  }

  _enrichItem(item) {
    const subject = this.store.data.subjects.find((s) => s.id === item.subjectId) || null;
    const entity = new ScheduleItem(item);
    return {
      ...item,
      durationMin: entity.getDuration(),
      subject,
    };
  }

  addScheduleItem(userId, data) {
    const item = new ScheduleItem({
      userId,
      subjectId: data.subjectId,
      dayOfWeek: Number(data.dayOfWeek),
      startTime: normalizeTimeHHMM(data.startTime),
      endTime: normalizeTimeHHMM(data.endTime),
      room: data.room || '',
      repeatType: data.repeatType || RepeatType.WEEKLY,
    });
    this._validateItem(userId, item);
    this.store.data.scheduleItems.push(item);
    this.store.save();
    return this._enrichItem(item);
  }

  updateScheduleItem(userId, id, data) {
    const idx = this.store.data.scheduleItems.findIndex((s) => s.id === id && s.userId === userId);
    if (idx === -1) throw new AppError('Занятие не найдено', 404);

    const item = new ScheduleItem(this.store.data.scheduleItems[idx]);
    item.update({
      subjectId: data.subjectId,
      dayOfWeek: data.dayOfWeek,
      startTime: data.startTime !== undefined ? normalizeTimeHHMM(data.startTime) : undefined,
      endTime: data.endTime !== undefined ? normalizeTimeHHMM(data.endTime) : undefined,
      room: data.room,
      repeatType: data.repeatType,
    });
    this._validateItem(userId, item, id);
    this.store.data.scheduleItems[idx] = item;
    this.store.save();
    return this._enrichItem(item);
  }

  deleteScheduleItem(userId, id) {
    const idx = this.store.data.scheduleItems.findIndex((s) => s.id === id && s.userId === userId);
    if (idx === -1) throw new AppError('Занятие не найдено', 404);
    this.store.data.scheduleItems.splice(idx, 1);
    this.store.save();
  }

  getDaySchedule(userId, dateInput) {
    const date = parseLocalDate(dateInput);
    const dayOfWeek = getIsoDayOfWeek(date);
    const parity = getWeekParity(date);
    const dateStr = toDateOnly(date);

    const classes = this.store.data.scheduleItems
      .filter((s) => {
        if (s.userId !== userId || s.dayOfWeek !== dayOfWeek) return false;
        return s.repeatType === RepeatType.WEEKLY || s.repeatType === parity;
      })
      .sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime))
      .map((s) => this._enrichItem(s));

    const tasks = this.store.data.tasks
      .filter((t) => t.userId === userId && toDateOnly(t.deadline) === dateStr)
      .sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime())
      .map((t) => ({
        ...t,
        subject: this.store.data.subjects.find((s) => s.id === t.subjectId) || null,
        category: t.categoryId
          ? this.store.data.categories.find((c) => c.id === t.categoryId) || null
          : null,
      }));

    return {
      date: dateStr,
      dayOfWeek,
      weekParity: parity,
      classes,
      tasks,
    };
  }

  getWeekSchedule(userId, weekStartInput) {
    const start = getStartOfWeek(weekStartInput ? parseLocalDate(weekStartInput) : new Date());
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      days.push(this.getDaySchedule(userId, toDateOnly(d)));
    }
    return {
      weekStart: toDateOnly(start),
      weekEnd: toDateOnly(addDays(start, 6)),
      weekParity: getWeekParity(start),
      days,
    };
  }
}

module.exports = { ScheduleService };

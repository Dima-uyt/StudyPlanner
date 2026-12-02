class ReminderScheduler {
  constructor(reminderService, taskService) {
    this.reminderService = reminderService;
    this.taskService = taskService;
    this.clients = new Map(); // userId -> Set<res>
    this.timer = null;
  }

  addClient(userId, res) {
    if (!this.clients.has(userId)) {
      this.clients.set(userId, new Set());
    }
    this.clients.get(userId).add(res);
  }

  removeClient(userId, res) {
    const set = this.clients.get(userId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) {
      this.clients.delete(userId);
    }
  }

  pushNotification(notification) {
    const set = this.clients.get(notification.userId);
    if (!set) return;
    const payload = `event: reminder\ndata: ${JSON.stringify(notification)}\n\n`;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        set.delete(res);
      }
    }
  }

  tick() {
    try {
      this.taskService.updateOverdueStatuses();
      this.reminderService.sendDueReminders();
    } catch (err) {
      console.error('[Scheduler] Error during tick:', err);
    }
  }

  start(intervalMs = 30000) {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), intervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const set of this.clients.values()) {
      for (const res of set) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
    }
    this.clients.clear();
  }
}

module.exports = { ReminderScheduler };

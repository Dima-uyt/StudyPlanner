const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DATA = () => ({
  users: [],
  sessions: [],
  settings: [],
  subjects: [],
  categories: [],
  tasks: [],
  scheduleItems: [],
  reminders: [],
  notifications: [],
});

class DataStore {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.dir = path.dirname(dbPath);
    this._ensureLoaded();
  }

  _ensureLoaded() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (!fs.existsSync(this.dbPath)) {
      this.data = DEFAULT_DATA();
      this.save();
      return;
    }
    try {
      const raw = fs.readFileSync(this.dbPath, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = { ...DEFAULT_DATA(), ...parsed };
    } catch {
      this.data = DEFAULT_DATA();
      this.save();
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  reset() {
    this.data = DEFAULT_DATA();
    this.save();
  }
}

module.exports = { DataStore };

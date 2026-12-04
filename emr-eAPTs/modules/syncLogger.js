const fs = require('fs');
const path = require('path');

const LOG_FILE = path.resolve(__dirname, '../sync-events.json');
const MAX_EVENTS = 200;
let events = null;

function loadEvents() {
  if (events !== null) return events;
  try {
    if (fs.existsSync(LOG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        events = parsed.slice(0, MAX_EVENTS);
        return events;
      }
    }
  } catch (e) {}
  events = [];
  return events;
}

function addEvent(category, level, message, details = null) {
  const list = loadEvents();
  const entry = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    time: new Date().toISOString(),
    category: category || 'system',
    level: level || 'info', // 'info' | 'success' | 'warning' | 'error'
    message: String(message || ''),
    details: details || undefined
  };
  list.unshift(entry);
  if (list.length > MAX_EVENTS) list.length = MAX_EVENTS;
  try {
    fs.writeFileSync(LOG_FILE, JSON.stringify(list, null, 2));
  } catch (e) {}
  return entry;
}

function getEvents(category = null, limit = 100) {
  const list = loadEvents();
  const filtered = category && category !== 'all'
    ? list.filter(e => e.category === category || e.level === category)
    : list;
  return filtered.slice(0, limit);
}

function clearEvents() {
  events = [];
  try {
    fs.writeFileSync(LOG_FILE, '[]');
  } catch (e) {}
}

module.exports = { addEvent, getEvents, clearEvents };

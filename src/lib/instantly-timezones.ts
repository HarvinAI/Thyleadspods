export const INSTANTLY_TIMEZONES: string[] = [
  "Etc/GMT+12", "Etc/GMT+11", "Etc/GMT+10", "America/Anchorage", "America/Dawson", "America/Creston", "America/Chihuahua", "America/Boise",
  "America/Belize", "America/Chicago", "America/Bahia_Banderas", "America/Regina", "America/Bogota", "America/Detroit", "America/Indiana/Marengo",
  "America/Caracas", "America/Asuncion", "America/Glace_Bay", "America/Campo_Grande", "America/Anguilla", "America/Santiago", "America/St_Johns",
  "America/Sao_Paulo", "America/Argentina/La_Rioja", "America/Araguaina", "America/Godthab", "America/Montevideo", "America/Bahia", "America/Noronha",
  "America/Scoresbysund", "Atlantic/Cape_Verde", "Africa/Casablanca", "America/Danmarkshavn", "Europe/Isle_of_Man", "Atlantic/Canary", "Africa/Abidjan",
  "Arctic/Longyearbyen", "Europe/Belgrade", "Africa/Ceuta", "Europe/Sarajevo", "Africa/Algiers", "Africa/Windhoek", "Asia/Nicosia", "Asia/Beirut",
  "Africa/Cairo", "Asia/Damascus", "Europe/Bucharest", "Africa/Blantyre", "Europe/Helsinki", "Europe/Istanbul", "Asia/Jerusalem", "Africa/Tripoli",
  "Asia/Amman", "Asia/Baghdad", "Europe/Kaliningrad", "Asia/Aden", "Africa/Addis_Ababa", "Europe/Kirov", "Europe/Astrakhan", "Asia/Tehran",
  "Asia/Dubai", "Asia/Baku", "Indian/Mahe", "Asia/Tbilisi", "Asia/Yerevan", "Asia/Kabul", "Antarctica/Mawson", "Asia/Yekaterinburg", "Asia/Karachi",
  "Asia/Kolkata", "Asia/Colombo", "Asia/Kathmandu", "Antarctica/Vostok", "Asia/Dhaka", "Asia/Rangoon", "Antarctica/Davis", "Asia/Novokuznetsk",
  "Asia/Hong_Kong", "Asia/Krasnoyarsk", "Asia/Brunei", "Australia/Perth", "Asia/Taipei", "Asia/Choibalsan", "Asia/Irkutsk", "Asia/Dili",
  "Asia/Pyongyang", "Australia/Adelaide", "Australia/Darwin", "Australia/Brisbane", "Australia/Melbourne", "Antarctica/DumontDUrville",
  "Australia/Currie", "Asia/Chita", "Antarctica/Macquarie", "Asia/Sakhalin", "Pacific/Auckland", "Etc/GMT-12", "Pacific/Fiji", "Asia/Anadyr",
  "Asia/Kamchatka", "Etc/GMT-13", "Pacific/Apia",
];

const TO_INSTANTLY: Record<string, string> = {
  "UTC": "Africa/Abidjan",
  "Etc/UTC": "Africa/Abidjan",
  "America/New_York": "America/Detroit",
  "America/Toronto": "America/Detroit",
  "America/Los_Angeles": "America/Dawson",
  "America/Vancouver": "America/Dawson",
  "America/Denver": "America/Boise",
  "America/Phoenix": "America/Creston",
  "Europe/London": "Europe/Isle_of_Man",
  "Europe/Dublin": "Europe/Isle_of_Man",
  "Europe/Lisbon": "Atlantic/Canary",
  "Europe/Berlin": "Europe/Belgrade",
  "Europe/Paris": "Europe/Belgrade",
  "Europe/Amsterdam": "Europe/Belgrade",
  "Europe/Madrid": "Europe/Belgrade",
  "Europe/Rome": "Europe/Belgrade",
  "Europe/Stockholm": "Europe/Belgrade",
  "Europe/Zurich": "Europe/Belgrade",
  "Europe/Athens": "Europe/Bucharest",
  "Europe/Moscow": "Europe/Kirov",
  "Asia/Riyadh": "Asia/Aden",
  "Asia/Qatar": "Asia/Aden",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Singapore": "Asia/Brunei",
  "Asia/Kuala_Lumpur": "Asia/Brunei",
  "Asia/Manila": "Asia/Brunei",
  "Asia/Shanghai": "Asia/Hong_Kong",
  "Asia/Jakarta": "Asia/Novokuznetsk",
  "Asia/Bangkok": "Asia/Novokuznetsk",
  "Asia/Tokyo": "Asia/Dili",
  "Asia/Seoul": "Asia/Pyongyang",
  "Australia/Sydney": "Australia/Melbourne",
  "Australia/Hobart": "Australia/Currie",
};

const FROM_INSTANTLY: Record<string, string> = {
  "Africa/Abidjan": "UTC",
  "America/Detroit": "America/New_York",
  "America/Dawson": "America/Los_Angeles",
  "America/Boise": "America/Denver",
  "Europe/Isle_of_Man": "Europe/London",
  "Europe/Belgrade": "Europe/Berlin",
  "Asia/Brunei": "Asia/Singapore",
  "Asia/Dili": "Asia/Tokyo",
  "Australia/Melbourne": "Australia/Sydney",
};

const ALLOWED = new Set(INSTANTLY_TIMEZONES);

function offsetAt(tz: string, at: Date): number | null {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value || "";
    if (name === "GMT") return 0;
    const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!m) return null;
    const v = Number(m[2]) * 60 + Number(m[3] || 0);
    return m[1] === "-" ? -v : v;
  } catch {
    return null;
  }
}

export function toInstantlyTimezone(tz: string): string {
  const t = String(tz || "").trim();
  if (!t) return "Asia/Kolkata";
  if (ALLOWED.has(t)) return t;
  if (TO_INSTANTLY[t]) return TO_INSTANTLY[t];
  const y = new Date().getUTCFullYear();
  const jan = new Date(Date.UTC(y, 0, 15, 12)), jul = new Date(Date.UTC(y, 6, 15, 12));
  const a = offsetAt(t, jan), b = offsetAt(t, jul);
  if (a !== null && b !== null) {
    const hit = INSTANTLY_TIMEZONES.find((z) => offsetAt(z, jan) === a && offsetAt(z, jul) === b);
    if (hit) return hit;
    const near = INSTANTLY_TIMEZONES.find((z) => offsetAt(z, new Date()) === offsetAt(t, new Date()));
    if (near) return near;
  }
  return "Asia/Kolkata";
}

export function fromInstantlyTimezone(tz: string): string {
  const t = String(tz || "").trim();
  return FROM_INSTANTLY[t] || t;
}

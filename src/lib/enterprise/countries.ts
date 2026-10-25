export const COUNTRIES: Array<{ name: string; code: string }> = [
  ["India", "IN"], ["United States", "US"], ["United Kingdom", "GB"], ["Canada", "CA"], ["Australia", "AU"], ["Singapore", "SG"],
  ["United Arab Emirates", "AE"], ["Saudi Arabia", "SA"], ["Qatar", "QA"], ["Kuwait", "KW"], ["Bahrain", "BH"], ["Oman", "OM"],
  ["Germany", "DE"], ["France", "FR"], ["Netherlands", "NL"], ["Ireland", "IE"], ["Spain", "ES"], ["Italy", "IT"], ["Portugal", "PT"],
  ["Belgium", "BE"], ["Switzerland", "CH"], ["Austria", "AT"], ["Sweden", "SE"], ["Norway", "NO"], ["Denmark", "DK"], ["Finland", "FI"],
  ["Poland", "PL"], ["Czech Republic", "CZ"], ["Romania", "RO"], ["Greece", "GR"], ["Turkey", "TR"], ["Israel", "IL"], ["Egypt", "EG"],
  ["South Africa", "ZA"], ["Nigeria", "NG"], ["Kenya", "KE"], ["Morocco", "MA"], ["Brazil", "BR"], ["Mexico", "MX"], ["Argentina", "AR"],
  ["Chile", "CL"], ["Colombia", "CO"], ["Peru", "PE"], ["Japan", "JP"], ["South Korea", "KR"], ["China", "CN"], ["Hong Kong", "HK"],
  ["Taiwan", "TW"], ["Indonesia", "ID"], ["Malaysia", "MY"], ["Thailand", "TH"], ["Vietnam", "VN"], ["Philippines", "PH"],
  ["Bangladesh", "BD"], ["Sri Lanka", "LK"], ["Pakistan", "PK"], ["Nepal", "NP"], ["New Zealand", "NZ"],
].map(([name, code]) => ({ name, code }));

export const countryCode = (name: string) => COUNTRIES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.code || (/^[A-Za-z]{2}$/.test(name.trim()) ? name.trim().toUpperCase() : "");
export const countryName = (code: string) => COUNTRIES.find((c) => c.code === code.toUpperCase())?.name || code;
